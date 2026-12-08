"""Pure check functions. No DB, no clock reads: `now` is always passed in.

Every check returns (state, detail); detail is JSON-serialisable and has "applicable".
"""
from datetime import timedelta

CHECK_TYPES = ["band_contact", "non_wear_motion", "data_gap", "sampling_rate", "wear_time",
               "group_balance", "dropout_projection", "test_validity", "valid_days"]
PARTICIPANT_LEVEL = set(CHECK_TYPES[:5]) | {"valid_days"}
STUDY_LEVEL = set(CHECK_TYPES[5:-1])

DEFAULT_PARAMS = {
    "band_contact": {"min_seconds": 5},
    "non_wear_motion": {"threshold": 0.006, "window_s": 60, "min_coverage": 0.8},
    "data_gap": {"max_gap_s": 30},
    "sampling_rate": {"expected_hz": 50, "tolerance": 0.25},
    "wear_time": {"min_hours": 10},
    "group_balance": {"max_gap_points": 20, "ratio_min": 0.67, "ratio_max": 1.5},
    "dropout_projection": {},  # target_n is required, comes from the assumption
    "test_validity": {"min_n_per_group": 12},
    "actigraphy_day": {"day_cut_hour": 12, "max_offwrist_min": 240,
                       "edge_offwrist_min": 60, "edge_window_min": 10,
                       "malfunction_const_min": 60, "wake_count": 10,
                       "quiet_epochs": 5, "min_sleep_h": 3},
    "valid_days": {"protocol_days": 7, "min_valid_days": 5, "day_cut_hour": 12,
                   "max_offwrist_min": 240, "edge_offwrist_min": 60,
                   "edge_window_min": 10, "malfunction_const_min": 60,
                   "wake_count": 10, "quiet_epochs": 5, "min_sleep_h": 3},
}


def _p(check, params):
    return {**DEFAULT_PARAMS[check], **(params or {})}


def _na():
    return "ok", {"applicable": False}


def _day_start(time, hour):
    start = time.replace(hour=hour, minute=0, second=0, microsecond=0)
    return start if time >= start else start - timedelta(days=1)


def cut_days(epochs, params):
    """Group datetime epochs by the date on which their noon-to-noon day starts."""
    hour = _p("actigraphy_day", params)["day_cut_hour"]
    days = {}
    for epoch in sorted(epochs, key=lambda e: e["time"]):
        date = _day_start(epoch["time"], hour).date().isoformat()
        days.setdefault(date, []).append(epoch)
    return days


def _sleep_interval(ordered, p):
    """Merge quiet epochs across short active gaps; never bridge missing/off-wrist data."""
    step = timedelta(seconds=30)
    intervals = []
    start = end = previous = None
    active = 0
    for epoch in ordered:
        time = epoch["time"]
        if (previous is not None and time != previous + step) or not epoch["on_wrist"]:
            if start is not None:
                intervals.append((start, end))
            start = end = None
            active = 0
        if epoch["on_wrist"]:
            if epoch["activity"] <= p["wake_count"]:
                if start is None:
                    start = time
                end = time + step
                active = 0
            elif start is not None:
                active += 1
                if active > p["quiet_epochs"]:
                    intervals.append((start, end))
                    start = end = None
                    active = 0
        previous = time
    if start is not None:
        intervals.append((start, end))
    candidates = [(start, end) for start, end in intervals
                  if (start.hour >= 18 or start.hour < 6)
                  and end - start >= timedelta(hours=p["min_sleep_h"])]
    return max(candidates, key=lambda pair: pair[1] - pair[0], default=(None, None))


def actigraphy_day(epochs, params, now):
    """Evaluate one already-cut day of datetime epochs, each covering 30 seconds."""
    p = _p("actigraphy_day", params)
    ordered = sorted(epochs, key=lambda e: e["time"])
    onset, offset = _sleep_interval(ordered, p)
    offwrist_min = sum(not e["on_wrist"] for e in ordered) / 2
    reasons = []
    notes = []
    if not ordered:
        reasons.append("no data")
        notes.append("No data")
    if offwrist_min >= p["max_offwrist_min"]:
        reasons.append("total off-wrist time exceeds limit")
        notes.append(f"Watch off {_duration(offwrist_min)}")

    step = timedelta(seconds=30)
    off_runs = []
    off_start = previous = last_count = None
    constant_epochs = 0
    malfunction = False
    longest_constant_min = 0
    for epoch in ordered:
        time = epoch["time"]
        contiguous = previous is not None and time == previous + step
        if off_start is not None and (epoch["on_wrist"] or not contiguous):
            off_runs.append((off_start, previous + step))
            off_start = None
        if not epoch["on_wrist"] and off_start is None:
            off_start = time
        if epoch["on_wrist"] and epoch["activity"] != 0:
            constant_epochs = (constant_epochs + 1 if contiguous
                               and epoch["activity"] == last_count else 1)
            malfunction |= constant_epochs / 2 >= p["malfunction_const_min"]
            longest_constant_min = max(longest_constant_min, constant_epochs / 2)
            last_count = epoch["activity"]
        else:
            constant_epochs = 0
            last_count = None
        previous = time
    if off_start is not None:
        off_runs.append((off_start, previous + step))
    window = timedelta(minutes=p["edge_window_min"])
    if onset is not None and any(
            end - start >= timedelta(minutes=p["edge_offwrist_min"])
            and any(start <= edge + window and end > edge - window
                    for edge in (onset, offset))
            for start, end in off_runs):
        reasons.append("long off-wrist run near sleep onset or offset")
        for edge, name in ((onset, "onset"), (offset, "offset")):
            runs = [(end - start).total_seconds() / 60 for start, end in off_runs
                    if end - start >= timedelta(minutes=p["edge_offwrist_min"])
                    and start <= edge + window and end > edge - window]
            if runs:
                notes.append(f"{max(runs):g} min off-wrist at sleep {name}")
    if malfunction:
        reasons.append("constant nonzero activity while on-wrist")
        notes.append(f"Same reading repeated {_duration(longest_constant_min)}")
    detail = {"applicable": True, "valid": not reasons, "reasons": reasons,
              "onset": onset.isoformat() if onset is not None else None,
              "offset": offset.isoformat() if offset is not None else None,
              "offwrist_min": offwrist_min, "note": "; ".join(notes)}
    return ("warning" if reasons else "ok"), detail


def _duration(minutes):
    hours, rest = divmod(minutes, 60)
    return " ".join(part for part in (f"{hours:g} h" if hours else "",
                                     f"{rest:g} min" if rest else "") if part) or "0 min"


def valid_days(epochs, params, now):
    p = _p("valid_days", params)
    if not epochs:
        return _na()
    grouped = cut_days(epochs, p)
    start = _day_start(min(e["time"] for e in epochs), p["day_cut_hour"])
    days = []
    while start + timedelta(days=1) <= now:
        date = start.date().isoformat()
        _, detail = actigraphy_day(grouped.get(date, []), p, now)
        days.append({"date": date, **{k: v for k, v in detail.items() if k != "applicable"}})
        start += timedelta(days=1)
    valid_so_far = sum(day["valid"] for day in days)
    completed = len(days)
    remaining = max(p["protocol_days"] - completed, 0)
    max_possible = valid_so_far + remaining
    projected = valid_so_far + (valid_so_far / completed) * remaining if completed else valid_so_far
    cannot_reach = max_possible < p["min_valid_days"]
    state = "warning" if projected < p["min_valid_days"] or cannot_reach else "ok"
    problems = {}
    for number, day in enumerate(days, 1):
        for note in filter(None, day["note"].split("; ")):
            problems.setdefault(note, []).append(str(number))
    sentences = []
    for note, numbers in problems.items():
        which = " and ".join(numbers) if len(numbers) < 3 else ", ".join(numbers[:-1]) + " and " + numbers[-1]
        sentences.append(f"{note} on {'day' if len(numbers) == 1 else 'days'} {which}.")
    pace = str(int(projected)) if float(projected).is_integer() else f"{projected:.1f}"
    alert = None
    if state != "ok":
        sentences.append(f"{valid_so_far} of {completed} days valid so far, needs {p['min_valid_days']}.")
        sentences.append(f"Cannot reach {p['min_valid_days']} valid days even if every remaining day is worn."
                         if cannot_reach else f"On pace for {pace}. Contact today.")
        alert = " ".join(sentences)
    detail = {"applicable": True, "days": days, "valid_so_far": valid_so_far,
              "days_completed": completed, "remaining": remaining, "projected": projected,
              "max_possible": max_possible, "min_valid_days": p["min_valid_days"],
              "cannot_reach": cannot_reach, "alert": alert}
    return state, detail


def band_contact(readings, params, now):
    p = _p("band_contact", params)
    if not readings:
        return _na()
    ordered = sorted(readings, key=lambda r: r["time"])
    if ordered[-1]["on_skin"]:
        return "ok", {"applicable": True}
    first_off = ordered[-1]["time"]
    for r in reversed(ordered):
        if r["on_skin"]:
            break
        first_off = r["time"]
    seconds_off = (now - first_off).total_seconds()
    detail = {"applicable": True, "off_since": first_off.isoformat(), "seconds_off": seconds_off}
    return ("warning" if seconds_off >= p["min_seconds"] else "ok"), detail


def non_wear_motion(readings, params, now):
    p = _p("non_wear_motion", params)
    if not readings:
        return _na()
    earliest = min(r["time"] for r in readings)
    max_std = max(r["mag_std"] for r in readings)
    still = (len(readings) / p["window_s"] >= p["min_coverage"]
             and earliest <= now - timedelta(seconds=p["window_s"] - 5)
             and max_std < p["threshold"])
    detail = {"applicable": True, "still_since": earliest.isoformat(),
              "max_std": max_std, "n_readings": len(readings)}
    return ("warning" if still else "ok"), detail


def data_gap(last_reading_time, status, params, now):
    p = _p("data_gap", params)
    if status != "active" or last_reading_time is None:
        return _na()
    gap_s = (now - last_reading_time).total_seconds()
    detail = {"applicable": True, "last_seen": last_reading_time.isoformat(), "gap_s": gap_s}
    return ("warning" if gap_s >= p["max_gap_s"] else "ok"), detail


def sampling_rate(n_values, params, now):
    p = _p("sampling_rate", params)
    if not n_values:
        return _na()
    mean_n = sum(n_values) / len(n_values)
    lo = p["expected_hz"] * (1 - p["tolerance"])
    hi = p["expected_hz"] * (1 + p["tolerance"])
    detail = {"applicable": True, "mean_n": mean_n, "expected": p["expected_hz"]}
    return ("warning" if not lo <= mean_n <= hi else "ok"), detail


def wear_time(valid_minutes, minutes_elapsed, params, now):
    p = _p("wear_time", params)
    required = p["min_hours"] * 60 * (minutes_elapsed / 1440)
    detail = {"applicable": True, "valid_minutes": valid_minutes, "required_minutes": required}
    return ("ok" if required < 1 or valid_minutes >= required else "warning"), detail


def group_balance(groups, params, now):
    p = _p("group_balance", params)
    a, b = groups["A"], groups["B"]
    share = {k: (g["compliant"] / g["enrolled"] if g["enrolled"] else 0) for k, g in groups.items()}
    active = {k: g["active"] for k, g in groups.items()}
    gap = round(abs(share["A"] - share["B"]) * 100, 9)
    reason = None
    if gap > p["max_gap_points"]:
        reason = f"compliance share gap {gap:.0f} points"
    elif a["active"] > 0 and b["active"] > 0:
        ratio = a["active"] / b["active"]
        if not p["ratio_min"] <= ratio <= p["ratio_max"]:
            reason = f"active ratio A/B {ratio:.2f}"
    elif (a["active"] > 0) != (b["active"] > 0):
        reason = "one group has no active participants"
    detail = {"applicable": True, "shares": share, "active": active, "reason": reason}
    return ("broken" if reason else "ok"), detail


def _project(enrolled, active_now, days_elapsed, days_total):
    loss_rate = (enrolled - active_now) / max(days_elapsed, 1)
    return max(active_now - loss_rate * (days_total - days_elapsed), 0), loss_rate


def _grade(projected, minimum):
    if projected < minimum:
        return "broken"
    return "warning" if projected < minimum * 1.1 else "ok"


def dropout_projection(enrolled, active_now, days_elapsed, days_total, params, now):
    target_n = _p("dropout_projection", params)["target_n"]
    projected, loss_rate = _project(enrolled, active_now, days_elapsed, days_total)
    detail = {"applicable": True, "projected_completers": projected,
              "target_n": target_n, "loss_per_day": loss_rate}
    return _grade(projected, target_n), detail


def test_validity(per_group_enrolled, per_group_active, days_elapsed, days_total, params, now):
    minimum = _p("test_validity", params)["min_n_per_group"]
    proj = {g: _project(per_group_enrolled[g], per_group_active[g], days_elapsed, days_total)[0]
            for g in ("A", "B")}
    threatened = min(proj, key=proj.get)
    detail = {"applicable": True, "projected_A": proj["A"], "projected_B": proj["B"],
              "min_n_per_group": minimum, "threatened_group": threatened}
    return _grade(proj[threatened], minimum), detail
