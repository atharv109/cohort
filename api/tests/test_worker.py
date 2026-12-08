"""Worker tests: pure helpers (no DB) + DB scenarios (skipped when the local Timescale is unreachable)."""
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import checks  # noqa: E402
import worker  # noqa: E402

UTC = timezone.utc
NOW = datetime(2026, 10, 24, 15, 0, tzinfo=UTC)


def P(**kw):
    base = {"id": uuid.uuid4(), "label": "P01", "study_group": "A", "status": "active", "is_seeded": False,
            "stopped_at": None, "consented_at": None, "last_reading": None}
    base.update(kw)
    return base


# ----------------------------------------------------------------------------- pure helpers

def test_is_live():
    assert worker.is_live(P())
    assert not worker.is_live(P(is_seeded=True))
    assert not worker.is_live(P(status="withdrawn"))
    assert not worker.is_live(P(stopped_at=NOW))


def test_clock_for_freezes_seeded_only():
    last = NOW - timedelta(days=3)
    assert worker.clock_for(P(is_seeded=True, last_reading=last), NOW) == last
    assert worker.clock_for(P(is_seeded=False, last_reading=last), NOW) == NOW
    assert worker.clock_for(P(is_seeded=True), NOW) == NOW


def test_replay_clock_caps_seeded_only():
    until = NOW - timedelta(days=2)
    assert worker.clock_for(P(is_seeded=True, last_reading=NOW), NOW, until) == until
    older = until - timedelta(days=1)
    assert worker.clock_for(P(is_seeded=True, last_reading=older), NOW, until) == older
    assert worker.clock_for(P(last_reading=NOW), NOW, until) == NOW


def test_valid_days_count_diff_ignores_participant_detail_changes():
    aid, pid = uuid.uuid4(), uuid.uuid4()
    existing = {(aid, None): "warning", (aid, pid): "warning"}
    summary = {"pid": None, "state": "warning", "detail": {"n_warning": 3, "n_evaluated": 20}}
    participant = {"pid": pid, "state": "warning", "detail": {"cannot_reach": True}}
    rows = worker.diff_results(aid, [summary, participant], existing, {(aid, None): {"n_warning": 2}})
    assert [r["changed"] for r in rows] == [True, False]
    assert not worker.diff_results(aid, [summary], existing, {(aid, None): {"n_warning": 3}})[0]["changed"]


def test_dropped_out_rules():
    old = NOW - timedelta(hours=25)
    recent = NOW - timedelta(hours=1)
    assert worker.is_dropped_out(P(status="withdrawn"), NOW)
    assert worker.is_dropped_out(P(stopped_at=recent), NOW)
    assert worker.is_dropped_out(P(last_reading=old), NOW)
    assert not worker.is_dropped_out(P(last_reading=recent), NOW)
    # seeded: frozen clock, wall-clock silence never counts
    assert not worker.is_dropped_out(P(is_seeded=True, last_reading=NOW - timedelta(days=9)), NOW)
    assert worker.is_dropped_out(P(is_seeded=True, stopped_at=recent), NOW)
    # never streamed: judged by consent time; unknown -> not dropped
    assert worker.is_dropped_out(P(consented_at=old), NOW)
    assert not worker.is_dropped_out(P(consented_at=recent), NOW)
    assert not worker.is_dropped_out(P(), NOW)


def test_minutes_elapsed_and_valid_minutes():
    assert worker.minutes_elapsed(datetime(2026, 10, 24, 20, 0, tzinfo=UTC)) == 1200
    assert worker.minutes_elapsed(datetime(2026, 10, 24, 0, 0, tzinfo=UTC)) == 0
    counts = {date(2026, 10, 24): 480, date(2026, 10, 23): 5}
    assert worker.valid_minutes_on(counts, NOW) == 480
    assert worker.valid_minutes_on(counts, NOW - timedelta(days=1)) == 5
    assert worker.valid_minutes_on(None, NOW) == 0


def _demo_participants(stopped_b=0):
    ps = [P(label=f"P{i:02d}", study_group="A" if i <= 15 else "B", is_seeded=True,
            last_reading=NOW - timedelta(days=1)) for i in range(1, 31)]
    for p in [p for p in ps if p["study_group"] == "B"][:stopped_b]:
        p["stopped_at"] = NOW
    return ps


def test_group_counts_all_green():
    g = worker.group_counts(_demo_participants(), NOW, set())
    assert g == {"A": {"enrolled": 15, "active": 15, "compliant": 15},
                 "B": {"enrolled": 15, "active": 15, "compliant": 15}}


def test_group_counts_noncompliant_and_stopped():
    ps = _demo_participants(stopped_b=6)
    bad = {ps[0]["id"]}
    g = worker.group_counts(ps, NOW, bad)
    assert g["A"] == {"enrolled": 15, "active": 15, "compliant": 14}
    assert g["B"] == {"enrolled": 15, "active": 9, "compliant": 9}


def test_study_days_clamping():
    study = {"start_date": date(2026, 10, 17), "end_date": date(2026, 10, 31)}
    assert worker.study_days(study, NOW) == (7, 14)
    assert worker.study_days(study, NOW - timedelta(days=30)) == (1, 14)      # before start
    assert worker.study_days(study, NOW + timedelta(days=30)) == (14, 14)     # after end
    assert worker.study_days({"start_date": date(2026, 10, 24), "end_date": date(2026, 10, 24)}, NOW) == (1, 1)


def test_aggregate_state_25_percent_rule():
    assert worker.aggregate_state(0, 10) == "ok"
    assert worker.aggregate_state(1, 10) == "warning"
    assert worker.aggregate_state(2, 10) == "warning"
    assert worker.aggregate_state(3, 10) == "broken"    # 30%
    assert worker.aggregate_state(1, 4) == "broken"     # exactly 25%
    assert worker.aggregate_state(1, 1) == "broken"
    assert worker.aggregate_state(0, 0) == "ok"


def test_severity_for():
    assert worker.severity_for("ok") == "info"
    assert worker.severity_for("warning") == "warning"
    assert worker.severity_for("broken") == "broken"


def test_diff_results_writes_only_on_change():
    a, p1, p2, p3 = "a1", uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    existing = {("a1", p1): "ok", ("a1", p2): "warning"}
    res = [{"pid": p1, "label": "P1", "state": "ok", "detail": {}},
           {"pid": p2, "label": "P2", "state": "ok", "detail": {}},        # recovery
           {"pid": p3, "label": "P3", "state": "ok", "detail": {}},        # first-ever ok: row, no event
           {"pid": None, "label": None, "state": "broken", "detail": {}}]  # first-ever broken: event
    out = worker.diff_results(a, res, existing)
    assert [r["changed"] for r in out] == [False, True, False, True]
    assert [r["is_new"] for r in out] == [False, False, True, True]


def test_stale_participants_recover():
    p1, p2 = uuid.uuid4(), uuid.uuid4()
    existing = {("a", p1): "warning", ("a", p2): "ok", ("b", p1): "warning", ("a", None): "broken"}
    out = worker.with_stale_resets([], existing, "a")
    assert [(r["pid"], r["state"]) for r in out] == [(p1, "ok")]
    assert worker.with_stale_resets([{"pid": p1, "label": "x", "state": "warning", "detail": {}}], existing, "a")[1:] == []


def test_event_detail_adds_label_for_participants_only():
    assert worker.event_detail({"pid": 1, "label": "P07", "detail": {"x": 1}}) == {"x": 1, "label": "P07"}
    assert worker.event_detail({"pid": None, "label": None, "detail": {"x": 1}}) == {"x": 1}


def test_within_filters_by_age():
    rows = [{"time": NOW - timedelta(seconds=s)} for s in (5, 59, 61, 300)]
    assert len(worker.within(rows, NOW, 60)) == 2


def test_demo_arithmetic_through_helpers():
    """Seeded demo: green before the inject, three study checks broken after 6 of group B stop."""
    study = {"start_date": (NOW - timedelta(days=7)).date(), "end_date": (NOW + timedelta(days=7)).date()}
    elapsed, total = worker.study_days(study, NOW)

    def run(stopped):
        g = worker.group_counts(_demo_participants(stopped), NOW, set())
        enrolled = sum(x["enrolled"] for x in g.values())
        active = sum(x["active"] for x in g.values())
        return (checks.group_balance(g, {}, NOW)[0],
                checks.dropout_projection(enrolled, active, elapsed, total, {"target_n": 26}, NOW)[0],
                checks.test_validity({k: g[k]["enrolled"] for k in "AB"}, {k: g[k]["active"] for k in "AB"},
                                     elapsed, total, {}, NOW)[0])

    assert run(0) == ("ok", "ok", "ok")
    assert run(6) == ("broken", "broken", "broken")


# ----------------------------------------------------------------------------- DB scenarios

@pytest.fixture(scope="session")
def db():
    import psycopg
    from config import settings
    try:
        with psycopg.connect(settings.database_url, connect_timeout=3):
            pass
    except psycopg.OperationalError as e:
        pytest.skip(f"database unreachable: {e}")
    import init_db
    init_db.main()
    yield


@pytest.fixture
def explain_inline(monkeypatch):
    calls = []
    monkeypatch.setattr(worker, "_submit", lambda fn, *a: fn(*a))
    monkeypatch.setattr(worker.gemini, "explain_event_with_source",
                        lambda text, detail, planned, groups_line="": calls.append(text) or ("Because of the test.", "gemini"))
    monkeypatch.setattr(worker.gemini, "checkin_question", lambda trigger: f"question for {trigger}")
    return calls


@pytest.fixture
def make_study(db):
    from db import conn, json
    created = []

    def make(check_types, n_live=0, n_seeded=0, params=None):
        today = datetime.now(UTC).date()
        with conn() as c:
            sid = c.execute(
                "INSERT INTO studies (name, join_code, start_date, end_date, target_n, owner_sub, planned_analysis) "
                "VALUES (%s, %s, %s, %s, 26, 'test', 'two-sample t-test') RETURNING id",
                ("worker-test", uuid.uuid4().hex[:10], today - timedelta(days=7), today + timedelta(days=7)),
            ).fetchone()["id"]
            aids = {}
            for ct in check_types:
                p = {**checks.DEFAULT_PARAMS.get(ct, {}), **(params or {}).get(ct, {})}
                aids[ct] = c.execute(
                    "INSERT INTO assumptions (study_id, text, check_type, params, status) "
                    "VALUES (%s, %s, %s, %s, 'approved') RETURNING id", (sid, f"assumption {ct}", ct, json(p)),
                ).fetchone()["id"]
            pids = []
            for i in range(n_live + n_seeded):
                seeded = i >= n_live
                pids.append(c.execute(
                    "INSERT INTO participants (study_id, label, study_group, device_token, consented_at, is_seeded) "
                    "VALUES (%s, %s, %s, %s, now(), %s) RETURNING id",
                    (sid, f"P{i + 1:02d}", "A" if i % 2 == 0 else "B", uuid.uuid4().hex, seeded),
                ).fetchone()["id"])
        created.append((sid, pids))
        study = {"id": sid, "start_date": today - timedelta(days=7), "end_date": today + timedelta(days=7),
                 "target_n": 26, "planned_analysis": "two-sample t-test"}
        return study, aids, pids

    yield make

    from db import execute
    for sid, pids in created:
        execute("DELETE FROM readings WHERE participant_id = ANY(%s)", (pids,))
        execute("DELETE FROM checkins WHERE participant_id = ANY(%s)", (pids,))
        execute("DELETE FROM events WHERE study_id = %s", (sid,))
        execute("DELETE FROM studies WHERE id = %s", (sid,))  # cascades participants/assumptions/check_states


def _events(study_id, kind=None):
    from db import fetch_all
    return fetch_all("SELECT * FROM events WHERE study_id = %s AND (%s::text IS NULL OR kind = %s) ORDER BY id",
                     (study_id, kind, kind))


def test_valid_days_study_warning_and_recovery(make_study, explain_inline, monkeypatch):
    from db import fetch_all
    study, aids, pids = make_study(["valid_days"], n_live=5)
    warned = {pids[0]}
    monkeypatch.setattr(worker, "_participant_results", lambda a, ctx, now: [
        {"pid": pid, "label": f"P{i + 1:02d}", "state": "warning" if pid in warned else "ok",
         "detail": {"applicable": True, "days_completed": 3 if warned else 4}}
        for i, pid in enumerate(pids)])
    assert worker.process_study(study, NOW) == 2
    summary = [e for e in _events(study["id"]) if e["participant_id"] is None]
    assert len(summary) == 1 and summary[0]["severity"] == "warning"
    assert summary[0]["detail"] == {
        "state": "warning", "n_warning": 1, "n_evaluated": 5, "below": ["P01"], "min_valid_days": 5,
        "explanation_inputs": {
            "assumption_text": "assumption valid_days", "planned_analysis": "two-sample t-test",
            "groups_line": "Projected completers: Group A 2 of 3, Group B 2 of 2, against a minimum of 12 per group."}}
    from db import fetch_one
    assert fetch_one("SELECT explained_by FROM events WHERE id = %s", (summary[0]["id"],))["explained_by"] == "gemini"
    assert summary[0]["explanation"] == "Because of the test."
    assert worker.process_study(study, NOW) == 0
    warned.clear()
    assert worker.process_study(study, NOW + timedelta(days=1)) == 2
    summary = [e for e in _events(study["id"]) if e["participant_id"] is None]
    assert summary[-1]["severity"] == "info" and summary[-1]["detail"]["state"] == "ok"
    assert summary[-1]["detail"]["below"] == [] and len(explain_inline) == 2
    details = fetch_all("SELECT detail FROM check_states WHERE assumption_id = %s AND participant_id IS NOT NULL",
                        (aids["valid_days"],))
    assert all(row["detail"]["days_completed"] == 4 for row in details)


def test_replay_api_day_by_day_and_reset(make_study, explain_inline, monkeypatch):
    import auth
    import db as database
    import main
    import seed_actigraphy
    from fastapi.testclient import TestClient

    monkeypatch.setattr(auth.settings, "auth_disabled", True)
    study, aids, pids = make_study(["valid_days"], n_seeded=20)
    sid = study["id"]
    start = seed_actigraphy.first_noon(NOW)
    with database.conn() as c:
        with c.cursor().copy("COPY readings (time, participant_id, source, n, mag_mean, mag_std, "
                             "ir_mean, on_skin, bpm, activity) FROM STDIN") as copy:
            for row in seed_actigraphy.generate_readings(pids, NOW):
                copy.write_row(row)
    client = TestClient(main.app)
    assert client.get(f"/studies/{sid}/overview").json()["day"] == 3
    assert database.fetch_one("SELECT replay_until FROM studies WHERE id = %s", (sid,))["replay_until"] is None

    expected_warned = [{"P09", "P17"}, {"P04", "P09", "P17"}, {"P04", "P09", "P13", "P17"}]
    previous = set()
    for day, (action, warned) in enumerate(zip(["reset", "next", "next"], expected_warned), 1):
        before = {e["id"] for e in _events(sid)}
        response = client.post(f"/studies/{sid}/replay/{action}")
        assert response.status_code == 200, response.text
        result = response.json()
        assert result["day"] == day and result["events_written"] == (3 if day == 1 else 2)
        assert datetime.fromisoformat(result["replay_until"]) == start + timedelta(days=day)
        ov = client.get(f"/studies/{sid}/overview").json()
        assert ov["day"] == day and ov["replay_until"] == result["replay_until"]
        # Chart windows share the overview clock and exclude the next noon marker.
        p04 = next(p for p in ov["participants"] if p["label"] == "P04")
        trace = client.get(f"/studies/{sid}/epochs", params={"participant": p04["id"]})
        assert trace.status_code == 200
        trace = trace.json()
        assert datetime.fromisoformat(trace["start"]) == start
        assert trace["end"] == ov["replay_until"]
        assert len(trace["epochs"]) == day * 2880
        assert set(trace["epochs"][0]) == {"time", "activity", "on_skin"}
        off = [e for e in trace["epochs"] if e["on_skin"] is False]
        assert len(off) == max(0, day - 1) * 600
        assert all(12 <= datetime.fromisoformat(e["time"]).hour < 17 for e in off)
        if day in (2, 3):
            counts = {g: sum(p["group"] == g and p["valid_days"]["applicable"]
                             and p["valid_days"]["projected"] >= p["valid_days"]["min_valid_days"]
                             for p in ov["participants"]) for g in ("A", "B")}
            # This fixture alternates groups; the seed groups P01-P10 / P11-P20.
            assert sum(counts.values()) == (17 if day == 2 else 16)
        if day == 3:
            p13 = next(p for p in ov["participants"] if p["label"] == "P13")
            flat = client.get(f"/studies/{sid}/epochs", params={"participant": p13["id"]}).json()
            flat_start = start + timedelta(days=2, hours=2)
            flat_end = flat_start + timedelta(hours=3)
            flat = [e for e in flat["epochs"] if flat_start <= datetime.fromisoformat(e["time"]) < flat_end]
            assert len(flat) == 360 and all(e["activity"] == 37 and e["on_skin"] for e in flat)
        assert {p["label"] for p in ov["participants"] if p["state"] == "warning"} == warned
        assert ov["assumptions"][0]["state"] == "warning"
        fresh = [e for e in _events(sid) if e["id"] not in before]
        assert {e["detail"]["label"] for e in fresh if e["participant_id"]} == warned - previous
        summary = [e for e in fresh if e["participant_id"] is None]
        assert len(summary) == 1 and summary[0]["explanation"] == "Because of the test."
        assert summary[0]["detail"]["n_warning"] == len(warned)
        assert summary[0]["detail"]["n_evaluated"] == 20
        p17 = next(p for p in ov["participants"] if p["label"] == "P17")["valid_days"]
        assert p17["cannot_reach"] == (day == 3) and p17["max_possible"] == 7 - day
        assert worker.run_once(study_ids=[sid])["events_written"] == 0
        previous = warned

    old_events = _events(sid)
    database.execute("INSERT INTO deviations (study_id, event_id, action_taken) VALUES (%s, %s, 'test')",
                     (sid, old_events[-1]["id"]))
    assert client.post(f"/studies/{sid}/replay/reset").json()["events_written"] == 3
    events = _events(sid)
    assert len(events) == 3 and not {e["id"] for e in events} & {e["id"] for e in old_events}
    assert {e["detail"]["label"] for e in events if e["participant_id"]} == expected_warned[0]
    assert not database.fetch_all("SELECT id FROM deviations WHERE study_id = %s", (sid,))

    # First next without a replay clock starts at end of day 2, as specified.
    database.execute("UPDATE studies SET replay_until = NULL WHERE id = %s", (sid,))
    assert client.post(f"/studies/{sid}/replay/next").json()["day"] == 2
    database.execute("UPDATE assumptions SET status = 'rejected' WHERE id = %s", (aids["valid_days"],))
    assert client.get(f"/studies/{sid}/epochs", params={"participant": pids[0]}).status_code == 409
    assert client.get(f"/studies/{sid}/epochs", params={"participant": uuid.uuid4()}).status_code == 404
    assert client.post(f"/studies/{sid}/replay/reset").status_code == 409
    assert client.post(f"/studies/{uuid.uuid4()}/replay/next").status_code == 404


def _insert_readings(pid, source, secs_ago, **cols):
    from db import execute
    now = datetime.now(UTC)
    execute(
        "INSERT INTO readings (time, participant_id, source, n, mag_std, on_skin) "
        "SELECT %s - make_interval(secs => s), %s, %s, %s, %s, %s FROM unnest(%s::int[]) s",
        (now, pid, source, cols.get("n", 50), cols.get("mag_std"), cols.get("on_skin"), list(secs_ago)),
    )


def test_non_wear_fires_then_recovers(make_study, explain_inline):
    from db import fetch_all
    study, aids, (pid,) = make_study(["non_wear_motion"], n_live=1)
    _insert_readings(pid, "phone", range(1, 63), mag_std=0.001)

    assert worker.process_study(study, datetime.now(UTC)) == 1
    ev = _events(study["id"], "non_wear_motion")
    assert [e["severity"] for e in ev] == ["warning"]
    assert ev[0]["detail"]["label"] == "P01" and ev[0]["participant_id"] == pid
    ck = fetch_all("SELECT * FROM checkins WHERE participant_id = %s", (pid,))
    assert [(c["trigger"], c["question"]) for c in ck] == [("still_60s", "question for still_60s")]

    # unchanged state -> no second event, no second checkin
    assert worker.process_study(study, datetime.now(UTC)) == 0
    assert len(fetch_all("SELECT 1 FROM checkins WHERE participant_id = %s", (pid,))) == 1

    # movement -> recovery (info)
    _insert_readings(pid, "phone", [0], mag_std=0.5)
    assert worker.process_study(study, datetime.now(UTC)) == 1
    assert [e["severity"] for e in _events(study["id"])] == ["warning", "info"]
    assert worker.process_study(study, datetime.now(UTC)) == 0


def test_band_off_event_and_checkin(make_study, explain_inline):
    from db import fetch_all, fetch_one
    study, aids, (pid,) = make_study(["band_contact"], n_live=1)
    _insert_readings(pid, "band", range(0, 20), on_skin=False)

    assert worker.run_once(study_ids=[study["id"]]) == {"events_written": 1}
    ev = _events(study["id"], "band_contact")
    assert ev[0]["severity"] == "warning"
    assert [c["trigger"] for c in fetch_all("SELECT * FROM checkins WHERE participant_id = %s", (pid,))] == ["band_off"]
    row = fetch_one("SELECT state FROM assumptions WHERE id = %s", (aids["band_contact"],))
    assert row["state"] == "broken"   # 1 of 1 live participant in warning -> >= 25%
    cs = fetch_one("SELECT state FROM check_states WHERE assumption_id = %s AND participant_id = %s",
                   (aids["band_contact"], pid))
    assert cs["state"] == "warning"

    assert worker.run_once(study_ids=[study["id"]]) == {"events_written": 0}
    assert len(fetch_all("SELECT 1 FROM checkins WHERE participant_id = %s", (pid,))) == 1

    # band back on skin
    from db import execute
    execute("INSERT INTO readings (time, participant_id, source, on_skin) VALUES (now(), %s, 'band', true)", (pid,))
    assert worker.run_once(study_ids=[study["id"]]) == {"events_written": 1}
    assert [e["severity"] for e in _events(study["id"])] == ["warning", "info"]
    assert fetch_one("SELECT state FROM assumptions WHERE id = %s", (aids["band_contact"],))["state"] == "ok"


def test_seeded_green_then_inject_breaks_study_checks(make_study, explain_inline, db):
    import psycopg
    from config import settings
    from db import execute, fetch_all
    types = ["wear_time", "group_balance", "dropout_projection", "test_validity"]
    study, aids, pids = make_study(types, n_seeded=30, params={"dropout_projection": {"target_n": 26}})

    # Seeded history ends yesterday 20:00 UTC; frozen clock => 1200 min elapsed, needs 500 wear minutes.
    day = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=1)
    start, end = day, day + timedelta(hours=20)
    execute(
        "INSERT INTO readings (time, participant_id, source, n, mag_std) "
        "SELECT t, p, 'phone', 55, 0.05 FROM unnest(%s::uuid[]) p, "
        "generate_series(%s::timestamptz, %s::timestamptz, interval '1 minute') t",
        (pids, start, end),
    )
    with psycopg.connect(settings.database_url, autocommit=True) as c:
        c.execute("CALL refresh_continuous_aggregate('readings_1m', %s, %s)", (start, end + timedelta(minutes=1)))

    now = datetime.now(UTC)
    assert worker.process_study(study, now) == 0           # frozen clock: all green, no events
    assert {r["state"] for r in fetch_all("SELECT state FROM assumptions WHERE study_id = %s", (study["id"],))} == {"ok"}

    # inject-style: 6 of group B stop
    group_b = [r["id"] for r in fetch_all(
        "SELECT id FROM participants WHERE study_id = %s AND study_group = 'B' ORDER BY label", (study["id"],))][:6]
    execute("UPDATE participants SET stopped_at = now(), stop_reason = 'demo_inject' WHERE id = ANY(%s)", (group_b,))

    assert worker.process_study(study, now) == 3
    ev = _events(study["id"])
    assert {(e["kind"], e["severity"]) for e in ev} == {
        ("group_balance", "broken"), ("dropout_projection", "broken"), ("test_validity", "broken")}
    assert all(e["participant_id"] is None for e in ev)
    assert all(e["explanation"] == "Because of the test." for e in ev)   # explanation written off-loop (inline here)
    states = {r["check_type"]: r["state"] for r in fetch_all(
        "SELECT check_type, state FROM assumptions WHERE study_id = %s", (study["id"],))}
    assert states == {"wear_time": "ok", "group_balance": "broken", "dropout_projection": "broken",
                      "test_validity": "broken"}
    assert worker.process_study(study, now) == 0           # no repeat events
    assert len(explain_inline) == 3


def test_fresh_joiner_is_not_owed_wear_since_midnight():
    from datetime import datetime, timedelta, timezone
    now = datetime(2026, 10, 24, 17, 46, tzinfo=timezone.utc)
    p = {"id": "p1", "label": "P31", "is_seeded": False, "status": "active",
         "last_reading": now, "consented_at": now - timedelta(minutes=1)}
    ctx = {"active": [p], "trailing": {}, "valid_minutes": {}}
    a = {"check_type": "wear_time", "params": {"min_hours": 10}}
    [res] = worker._participant_results(a, ctx, now)
    assert res["state"] == "ok"
