"""Pure check functions. No DB, no clock reads: `now` is always passed in.

Every check returns (state, detail); detail is JSON-serialisable and has "applicable".
"""
from datetime import timedelta

CHECK_TYPES = ["band_contact", "non_wear_motion", "data_gap", "sampling_rate", "wear_time",
               "group_balance", "dropout_projection", "test_validity"]
PARTICIPANT_LEVEL = set(CHECK_TYPES[:5])
STUDY_LEVEL = set(CHECK_TYPES[5:])

DEFAULT_PARAMS = {
    "band_contact": {"min_seconds": 5},
    "non_wear_motion": {"threshold": 0.006, "window_s": 60, "min_coverage": 0.8},
    "data_gap": {"max_gap_s": 30},
    "sampling_rate": {"expected_hz": 50, "tolerance": 0.25},
    "wear_time": {"min_hours": 10},
    "group_balance": {"max_gap_points": 20, "ratio_min": 0.67, "ratio_max": 1.5},
    "dropout_projection": {},  # target_n is required, comes from the assumption
    "test_validity": {"min_n_per_group": 12},
}


def _p(check, params):
    return {**DEFAULT_PARAMS[check], **(params or {})}


def _na():
    return "ok", {"applicable": False}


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
