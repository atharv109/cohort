"""Cohort worker: runs the assumption checks and records state changes as events.

`python worker.py` loops every settings.worker_interval_s; `run_once(now)` is one pass.
Most logic lives in small pure helpers (no DB, no clock reads) so it can be unit-tested.
"""
from __future__ import annotations

import json as _json
import logging
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb

import checks
import gemini
from config import settings
from db import close_pool, conn, execute, fetch_all

log = logging.getLogger("cohort.worker")

VALID_WEAR_STD = 0.006          # a readings_1m bucket with mag_std >= this (or on_skin_any) is a wear minute
DROPOUT_SILENCE = timedelta(hours=24)
BROKEN_FRACTION = 0.25          # participant-level assumption is broken at >= 25% of evaluated participants
DEFAULT_WINDOW_S = 60
CHECKIN_TRIGGERS = {"non_wear_motion": "still_60s", "band_contact": "band_off"}
GROUPS = ("A", "B")

_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="explain")


def _submit(fn, *args):
    """Run fn off the loop. Tests monkeypatch this to run inline."""
    return _executor.submit(fn, *args)


# --------------------------------------------------------------------------- pure helpers

def utc(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc)


def is_live(p: dict) -> bool:
    """Real-time participant-level checks only run for these."""
    return not p.get("is_seeded") and p.get("status") == "active" and p.get("stopped_at") is None


def clock_for(p: dict, now: datetime, replay_until: datetime | None = None) -> datetime:
    """Seeded participants freeze at their last reading, capped by an optional replay clock."""
    if p.get("is_seeded") and p.get("last_reading") is not None:
        return min(p["last_reading"], replay_until) if replay_until else p["last_reading"]
    return now


def is_dropped_out(p: dict, now: datetime) -> bool:
    if p.get("status") == "withdrawn" or p.get("stopped_at") is not None:
        return True
    if p.get("is_seeded"):
        return False  # frozen clock: silence in wall-clock time never counts
    # No reading ever: fall back to consent time so a fresh enrolment is not instantly "dropped".
    ref = p.get("last_reading") or p.get("consented_at")
    return ref is not None and now - ref > DROPOUT_SILENCE


def minutes_elapsed(clock: datetime) -> float:
    c = utc(clock)
    midnight = c.replace(hour=0, minute=0, second=0, microsecond=0)
    return (c - midnight).total_seconds() / 60.0


def valid_minutes_on(day_counts: dict | None, clock: datetime) -> int:
    """day_counts: {date: valid wear minutes}. Returns the count for the clock's UTC date."""
    return int((day_counts or {}).get(utc(clock).date(), 0))


def group_counts(participants: list[dict], now: datetime, not_compliant: set) -> dict:
    """{"A": {"enrolled","active","compliant"}, "B": {...}}. Compliant = active and not in not_compliant."""
    out = {g: {"enrolled": 0, "active": 0, "compliant": 0} for g in GROUPS}
    for p in participants:
        g = out.get(p.get("study_group"))
        if g is None:
            continue
        g["enrolled"] += 1
        if not is_dropped_out(p, now):
            g["active"] += 1
            if p["id"] not in not_compliant:
                g["compliant"] += 1
    return out


def study_days(study: dict, now: datetime) -> tuple[int, int]:
    """(days_elapsed, days_total) from study dates; elapsed clamped to [1, total]."""
    total = max((study["end_date"] - study["start_date"]).days, 1)
    elapsed = (utc(now).date() - study["start_date"]).days
    return max(1, min(elapsed, total)), total


def aggregate_state(n_warning: int, n_evaluated: int) -> str:
    """Participant-level assumption state: ok / warning / broken when >= 25% of evaluated are warning."""
    if n_warning <= 0:
        return "ok"
    if n_evaluated > 0 and n_warning / n_evaluated >= BROKEN_FRACTION:
        return "broken"
    return "warning"


def severity_for(state: str) -> str:
    return "info" if state == "ok" else state


def group_by_pid(rows: list[dict]) -> dict:
    out = defaultdict(list)
    for r in rows:
        out[r["participant_id"]].append(r)
    return out


def within(rows: list[dict], now: datetime, seconds: float) -> list[dict]:
    cutoff = now - timedelta(seconds=seconds)
    return [r for r in rows if r["time"] > cutoff]


def with_stale_resets(results: list[dict], existing: dict, a_id) -> list[dict]:
    """Participants with a stored non-ok state that are no longer evaluated (stopped, withdrawn, ...)
    recover to ok, so assumption state and the events feed do not stay stuck."""
    seen = {r["pid"] for r in results}
    extra = [
        {"pid": pid, "label": None, "state": "ok",
         "detail": {"applicable": False, "reason": "no longer evaluated"}}
        for (aid, pid), state in existing.items()
        if aid == a_id and pid is not None and pid not in seen and state != "ok"
    ]
    return results + extra


def diff_results(a_id, results: list[dict], existing: dict, existing_details: dict | None = None) -> list[dict]:
    """Annotate each result with prev state and whether it changed. A missing prior row counts as ok,
    so a first-ever ok evaluation stores a row but writes no event."""
    out = []
    for r in results:
        prev = existing.get((a_id, r["pid"]))
        changed = (prev or "ok") != r["state"]
        # Only valid_days aggregate rows carry n_warning. Participant detail changes stay silent.
        if r["pid"] is None and "n_warning" in r["detail"] and prev is not None:
            old_detail = (existing_details or {}).get((a_id, None), {})
            changed |= old_detail.get("n_warning") != r["detail"]["n_warning"]
        out.append({**r, "prev": prev, "changed": changed, "is_new": prev is None})
    return out


def event_detail(r: dict) -> dict:
    d = dict(r["detail"])
    if r["pid"] is not None:
        d["label"] = r["label"]
    return d


def _jsonb(value) -> Jsonb:
    return Jsonb(value, dumps=lambda o: _json.dumps(o, default=str))


# --------------------------------------------------------------------------- reads (bulk, per study)

def _fetch_series(pids: list, source: str, cols: str, since: datetime,
                  until: datetime | None = None) -> dict:
    if not pids:
        return {}
    rows = fetch_all(
        f"SELECT participant_id, time, {cols} FROM readings "
        "WHERE participant_id = ANY(%s) AND source = %s AND time > %s "
        + ("AND time <= %s " if until is not None else "") + "ORDER BY time",
        (pids, source, since, until) if until is not None else (pids, source, since),
    )
    return group_by_pid(rows)


def _fetch_participants(study_id) -> list[dict]:
    return fetch_all(
        "SELECT p.id, p.label, p.study_group, p.status, p.is_seeded, p.stopped_at, p.consented_at, "
        "       (SELECT max(r.time) FROM readings r WHERE r.participant_id = p.id) AS last_reading "
        "FROM participants p WHERE p.study_id = %s ORDER BY p.label",
        (study_id,),
    )


def _fetch_trailing_minutes(pids: list) -> dict:
    """{pid: valid wear minutes in the 24 h ending at the participant's latest bucket}.

    Seeded participants are judged on this full trailing day, not the partial UTC day,
    so seeding early in the UTC day cannot make them look under-worn.
    """
    if not pids:
        return {}
    rows = fetch_all(
        "SELECT r.participant_id, count(DISTINCT r.bucket) AS minutes "
        "FROM readings_1m r JOIN ("
        "  SELECT participant_id, max(bucket) AS mb FROM readings_1m "
        "  WHERE participant_id = ANY(%s) GROUP BY participant_id"
        ") m USING (participant_id) "
        "WHERE r.bucket > m.mb - interval '24 hours' AND (r.mag_std >= %s OR r.on_skin_any) "
        "GROUP BY r.participant_id",
        (pids, VALID_WEAR_STD),
    )
    return {r["participant_id"]: r["minutes"] for r in rows}


def _fetch_valid_minutes(pids: list, since: datetime) -> dict:
    """{pid: {date: valid wear minutes}} from readings_1m since `since` (UTC midnight)."""
    if not pids:
        return {}
    rows = fetch_all(
        "SELECT participant_id, (bucket AT TIME ZONE 'UTC')::date AS day, count(DISTINCT bucket) AS minutes "
        "FROM readings_1m WHERE participant_id = ANY(%s) AND bucket >= %s "
        "  AND (mag_std >= %s OR on_skin_any) GROUP BY participant_id, day",
        (pids, since, VALID_WEAR_STD),
    )
    out: dict = defaultdict(dict)
    for r in rows:
        out[r["participant_id"]][r["day"]] = r["minutes"]
    return out


# --------------------------------------------------------------------------- evaluation

def _res(p: dict | None, out: tuple[str, dict]) -> dict:
    state, detail = out
    return {"pid": p["id"] if p else None, "label": p["label"] if p else None, "state": state, "detail": detail}


def _participant_results(a: dict, ctx: dict, now: datetime) -> list[dict]:
    ct, params = a["check_type"], a["params"] or {}
    results = []
    if ct == "valid_days":
        for p in ctx["active"]:
            clock = clock_for(p, now, ctx.get("replay_until"))
            epochs = [{"time": row["time"], "activity": row["activity"], "on_wrist": row["on_skin"]}
                      for row in ctx["actigraph"].get(p["id"], []) if row["time"] <= clock]
            out = checks.valid_days(epochs, params, clock)
            results.append(_res(p, out))
        return results
    if ct == "wear_time":
        for p in ctx["active"]:
            clock = clock_for(p, now)
            if p["id"] in ctx["trailing"]:
                vm, elapsed = ctx["trailing"][p["id"]], 1440.0  # seeded: one full trailing day
            else:
                vm, elapsed = valid_minutes_on(ctx["valid_minutes"].get(p["id"]), clock), minutes_elapsed(clock)
                if p.get("consented_at") is not None:  # a fresh joiner is owed wear only since joining
                    elapsed = min(elapsed, (clock - p["consented_at"]).total_seconds() / 60.0)
            results.append(_res(p, checks.wear_time(vm, elapsed, params, clock)))
        return results
    for p in ctx["live"]:
        pid = p["id"]
        if ct == "band_contact":
            rows = within(ctx["band"].get(pid, []), now, DEFAULT_WINDOW_S)
            out = checks.band_contact(rows, params, now)
        elif ct == "non_wear_motion":
            rows = [r for r in within(ctx["phone"].get(pid, []), now, params.get("window_s", DEFAULT_WINDOW_S))
                    if r["mag_std"] is not None]
            out = checks.non_wear_motion(rows, params, now)
        elif ct == "data_gap":
            out = checks.data_gap(p["last_reading"], p["status"], params, now)
        else:  # sampling_rate
            ns = [r["n"] for r in within(ctx["phone"].get(pid, []), now, DEFAULT_WINDOW_S) if r["n"] is not None]
            out = checks.sampling_rate(ns, params, now)
        results.append(_res(p, out))
    return results


def _study_result(a: dict, study: dict, ctx: dict, now: datetime) -> dict:
    ct, params = a["check_type"], a["params"] or {}
    groups = group_counts(ctx["participants"], now, ctx["not_compliant"])
    elapsed, total = study_days(study, now)
    if ct == "group_balance":
        out = checks.group_balance(groups, params, now)
    elif ct == "dropout_projection":
        params = {"target_n": study["target_n"], **params}
        enrolled = sum(g["enrolled"] for g in groups.values())
        active = sum(g["active"] for g in groups.values())
        out = checks.dropout_projection(enrolled, active, elapsed, total, params, now)
    else:  # test_validity
        out = checks.test_validity({g: groups[g]["enrolled"] for g in GROUPS},
                                   {g: groups[g]["active"] for g in GROUPS}, elapsed, total, params, now)
    return _res(None, out)


# --------------------------------------------------------------------------- one study

def process_study(study: dict, now: datetime) -> int:
    """Run all approved checks for one study; returns number of events written."""
    assumptions = fetch_all(
        "SELECT id, text, check_type, params, state FROM assumptions "
        "WHERE study_id = %s AND status = 'approved' AND check_type = ANY(%s) ORDER BY check_type, id",
        (study["id"], list(checks.CHECK_TYPES)),
    )
    if not assumptions:
        return 0
    types = {a["check_type"] for a in assumptions}

    participants = _fetch_participants(study["id"])
    live = [p for p in participants if is_live(p)]
    active = [p for p in participants if p["status"] == "active"]
    live_ids = [p["id"] for p in live]

    ctx: dict = {"participants": participants, "live": live, "active": active,
                 "band": {}, "phone": {}, "valid_minutes": {}, "trailing": {}, "not_compliant": set()}
    if "valid_days" in types:
        ctx["replay_until"] = study.get("replay_until")
        # Protocol history has no wall-clock window, including future-dated seeded epochs.
        ctx["actigraph"] = _fetch_series(
            [p["id"] for p in participants], "actigraph", "activity, on_skin",
            datetime.min.replace(tzinfo=timezone.utc), until=ctx["replay_until"])
    if "band_contact" in types:
        ctx["band"] = _fetch_series(live_ids, "band", "on_skin", now - timedelta(seconds=DEFAULT_WINDOW_S))
    if types & {"non_wear_motion", "sampling_rate"}:
        window = max([DEFAULT_WINDOW_S] + [(a["params"] or {}).get("window_s", DEFAULT_WINDOW_S)
                                           for a in assumptions if a["check_type"] == "non_wear_motion"])
        ctx["phone"] = _fetch_series(live_ids, "phone", "mag_std, n", now - timedelta(seconds=window))
    if "wear_time" in types:
        since = min(utc(clock_for(p, now)).replace(hour=0, minute=0, second=0, microsecond=0) for p in active) \
            if active else now
        ctx["valid_minutes"] = _fetch_valid_minutes([p["id"] for p in active], since)
        ctx["trailing"] = _fetch_trailing_minutes(
            [p["id"] for p in active if p.get("is_seeded") and p.get("last_reading") is not None])

    stored = fetch_all("SELECT assumption_id, participant_id, state, detail FROM check_states "
                       "WHERE assumption_id = ANY(%s)", ([a["id"] for a in assumptions],))
    existing_details = {(r["assumption_id"], r["participant_id"]): r["detail"] for r in stored}
    existing = {
        (r["assumption_id"], r["participant_id"]): r["state"]
        for r in stored
    }

    # Participant-level first (wear_time / data_gap feed compliance), then study-level.
    plan = []
    warn_by_check: dict[str, set] = defaultdict(set)
    ordered = sorted(assumptions, key=lambda a: a["check_type"] in checks.STUDY_LEVEL)
    for a in ordered:
        if a["check_type"] in checks.STUDY_LEVEL:
            ctx["not_compliant"] = warn_by_check["wear_time"] | warn_by_check["data_gap"]
            results = [_study_result(a, study, ctx, now)]
            new_state = results[0]["state"]
        else:
            results = _participant_results(a, ctx, now)
            warn = {r["pid"] for r in results if r["state"] != "ok"}
            warn_by_check[a["check_type"]] |= warn
            new_state = aggregate_state(len(warn), len(results))
            results = with_stale_resets(results, existing, a["id"])
            if a["check_type"] == "valid_days":
                evaluated = [r for r in results if r["detail"].get("applicable")]
                below = sorted(r["label"] for r in evaluated if r["state"] != "ok")
                results.append(_res(None, (new_state, {
                    "state": new_state, "n_warning": len(below),
                    "n_evaluated": len(evaluated), "below": below})))
        plan.append({"a": a, "new_state": new_state, "results": results,
                     "rows": diff_results(a["id"], results, existing, existing_details)})

    # Check-in side effects: decided before the write transaction so Gemini latency stays outside it.
    wanted = []
    for item in plan:
        trigger = CHECKIN_TRIGGERS.get(item["a"]["check_type"])
        for r in item["rows"]:
            if trigger and r["changed"] and r["state"] == "warning" and r["pid"] is not None:
                wanted.append((r["pid"], trigger))
    checkins = []
    if wanted:
        open_pids = {r["participant_id"] for r in fetch_all(
            "SELECT DISTINCT participant_id FROM checkins WHERE participant_id = ANY(%s) AND answered_at IS NULL",
            ([pid for pid, _ in wanted],))}
        for pid, trigger in wanted:
            if pid not in open_pids:
                open_pids.add(pid)  # at most one new open check-in per participant per pass
                checkins.append((pid, trigger, gemini.checkin_question(trigger)))

    # Preserve the original explanation inputs for later regeneration.
    planned_analysis = study.get("planned_analysis") or ""
    min_n = next(((a["params"] or {}).get("min_n_per_group", checks.DEFAULT_PARAMS["test_validity"]["min_n_per_group"])
                  for a in assumptions if a["check_type"] == "test_validity"),
                 checks.DEFAULT_PARAMS["test_validity"]["min_n_per_group"])
    explain_events = []
    events_written = 0
    with conn() as c:
        for item in plan:
            a = item["a"]
            groups_line = ""
            if a["check_type"] == "valid_days":
                eligible = {r["pid"] for r in item["results"] if r["pid"] is not None
                            and r["detail"].get("applicable") and r["state"] == "ok"}
                counts = {g: sum(p["study_group"] == g and p["id"] in eligible
                                 and not is_dropped_out(p, now) for p in participants) for g in GROUPS}
                enrolled = {g: sum(p["study_group"] == g for p in participants) for g in GROUPS}
                groups_line = (f"Projected completers: Group A {counts['A']} of {enrolled['A']}, "
                               f"Group B {counts['B']} of {enrolled['B']}, "
                               f"against a minimum of {min_n} per group.")
            for r in item["rows"]:
                if r["changed"]:
                    detail = event_detail(r)
                    needs_explanation = (r["state"] == "broken"
                                         or (a["check_type"] == "valid_days" and r["pid"] is None))
                    if needs_explanation:
                        detail["explanation_inputs"] = {
                            "assumption_text": a["text"], "planned_analysis": planned_analysis,
                            "groups_line": groups_line}
                        if a["check_type"] == "valid_days" and r["pid"] is None:
                            detail["min_valid_days"] = (a["params"] or {}).get(
                                "min_valid_days", checks.DEFAULT_PARAMS["valid_days"]["min_valid_days"])
                    ev = c.execute(
                        "INSERT INTO events (time, study_id, assumption_id, participant_id, kind, severity, detail) "
                        "VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING id",
                        (now, study["id"], a["id"], r["pid"], a["check_type"], severity_for(r["state"]),
                         _jsonb(detail)),
                    ).fetchone()
                    events_written += 1
                    if needs_explanation:
                        explain_events.append((ev["id"], a["text"], detail, groups_line))
            # Refresh completed-day detail even while a valid_days participant stays ok.
            upserts = [r for r in item["rows"] if a["check_type"] == "valid_days"
                       or r["changed"] or r["is_new"] or r["state"] != "ok"]
            if upserts:
                c.cursor().executemany(
                    "INSERT INTO check_states (assumption_id, participant_id, state, since, detail) "
                    "VALUES (%s, %s, %s, %s, %s) "
                    "ON CONFLICT (assumption_id, (COALESCE(participant_id, '00000000-0000-0000-0000-000000000000'::uuid))) "
                    "DO UPDATE SET state = EXCLUDED.state, detail = EXCLUDED.detail, "
                    "  since = CASE WHEN check_states.state = EXCLUDED.state THEN check_states.since "
                    "               ELSE EXCLUDED.since END",
                    [(a["id"], r["pid"], r["state"], now, _jsonb(r["detail"])) for r in upserts],
                )
            if item["new_state"] != a["state"]:
                c.execute("UPDATE assumptions SET state = %s, state_since = %s WHERE id = %s",
                          (item["new_state"], now, a["id"]))
        for pid, trigger, question in checkins:
            c.execute("INSERT INTO checkins (participant_id, asked_at, trigger, question) VALUES (%s, %s, %s, %s)",
                      (pid, now, trigger, question))

    for event_id, text, detail, groups_line in explain_events:
        _submit(_explain_and_store, event_id, text, detail, planned_analysis, groups_line)
    return events_written


def _explain_and_store(event_id: int, assumption_text: str, detail: dict, planned_analysis: str,
                       groups_line: str = "") -> None:
    try:
        explanation, source = gemini.explain_event_with_source(assumption_text, detail, planned_analysis, groups_line)
        execute("UPDATE events SET explanation = %s, explained_by = %s WHERE id = %s",
                (explanation, source, event_id))
    except Exception:
        log.exception("explanation failed for event %s", event_id)


# --------------------------------------------------------------------------- passes + loop

def run_once(now: datetime | None = None, study_ids: list | None = None) -> dict:
    """One pass over every study that has approved assumptions. study_ids optionally restricts it."""
    now = now or datetime.now(timezone.utc)
    sql = ("SELECT s.* FROM studies s WHERE EXISTS "
           "(SELECT 1 FROM assumptions a WHERE a.study_id = s.id AND a.status = 'approved')")
    params = None
    if study_ids is not None:
        sql += " AND s.id = ANY(%s)"
        params = (list(study_ids),)
    written = 0
    for study in fetch_all(sql + " ORDER BY s.created_at", params):
        try:
            written += process_study(study, now)
        except Exception:
            log.exception("worker pass failed for study %s", study["id"])
    return {"events_written": written}


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    log.info("worker started, interval %ss", settings.worker_interval_s)
    try:
        while True:
            try:
                run_once()
            except Exception:
                log.exception("worker pass failed")
            time.sleep(settings.worker_interval_s)
    except KeyboardInterrupt:
        pass
    finally:
        _executor.shutdown(wait=True)
        close_pool()


if __name__ == "__main__":
    main()
