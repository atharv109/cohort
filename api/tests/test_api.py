"""API tests. No-DB tests (validation, auth wiring, health) always run; DB tests skip if unreachable."""
import csv
import importlib
import io
import sys
import types
from datetime import date, timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

import auth


def _import_main():
    """Import main; stub gemini/inject only if the real modules are not importable yet.

    Stubs are removed from sys.modules afterwards so other test files see the real ones.
    """
    stubbed = []
    for name, funcs in {
        "gemini": ["extract_assumptions", "extract_planned_analysis", "pdf_to_text"],
        "inject": ["inject", "reset_inject"],
    }.items():
        try:
            importlib.import_module(name)
        except ImportError:
            m = types.ModuleType(name)
            for f in funcs:
                setattr(m, f, lambda *a, **k: None)
            sys.modules[name] = m
            stubbed.append(name)
    try:
        return importlib.import_module("main")
    finally:
        for name in stubbed:
            sys.modules.pop(name, None)


main = _import_main()
import db  # noqa: E402

ADMIN = {"sub": "dev-user", "roles": ["researcher"]}


def _settings(**over):
    base = dict(
        auth0_domain="x.test", auth0_audience="https://cohort-api",
        roles_claim="https://cohort-api/roles", auth_disabled=True,
    )
    base.update(over)
    return SimpleNamespace(**base)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(auth, "settings", _settings())
    main.app.dependency_overrides.clear()
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


FAKE_ME = {"id": uuid4(), "status": "active", "study_id": uuid4()}


@pytest.fixture
def fake_device(client):
    main.app.dependency_overrides[auth.device] = lambda: FAKE_ME
    return client


# ------------------------------------------------------------------ no-DB tests

TODAY = date.today()
GOOD_STUDY = {"name": "S", "start_date": str(TODAY), "end_date": str(TODAY + timedelta(days=7)), "target_n": 10}


@pytest.mark.parametrize("patch", [
    {"name": ""}, {"name": "   "}, {"target_n": 0}, {"target_n": "x"},
    {"end_date": str(TODAY - timedelta(days=1))}, {"start_date": "not-a-date"},
])
def test_create_study_validation(client, patch):
    assert client.post("/studies", json={**GOOD_STUDY, **patch}).status_code == 422


def test_create_study_missing_fields(client):
    assert client.post("/studies", json={"name": "S"}).status_code == 422


@pytest.mark.parametrize("body", [None, {}, {"consent": False}, {"consent": "no"}])
def test_join_requires_consent(client, body):
    r = client.post("/join/ABC123", **({"json": body} if body is not None else {}))
    assert r.status_code == 422


@pytest.mark.parametrize("payload", [
    {"source": "watch", "n": 1, "mag_mean": 1, "mag_std": 1},
    {"source": "phone", "n": -1, "mag_mean": 1, "mag_std": 1},
    {"source": "phone", "n": 50, "mag_mean": 1},                      # missing mag_std
    {"source": "phone", "n": 50, "mag_mean": 1, "mag_std": -0.1},
    {"source": "phone", "n": 50, "mag_mean": 1, "mag_std": "NaN"},
    {"source": "band", "device_id": "d", "on_skin": True},              # missing ir_mean
    {"source": "band", "device_id": "d", "ir_mean": 100},               # missing on_skin
    {"source": "band", "ir_mean": 100, "on_skin": True, "bpm": 900},
    {"source": "band", "ir_mean": -5, "on_skin": True},
    {},
])
def test_ingest_validation(fake_device, payload):
    assert fake_device.post("/ingest", json=payload).status_code == 422


def test_patch_assumption_validation(client):
    aid = uuid4()
    assert client.patch(f"/assumptions/{aid}", json={}).status_code == 422
    assert client.patch(f"/assumptions/{aid}", json={"status": "maybe"}).status_code == 422
    assert client.patch("/assumptions/not-a-uuid", json={"status": "approved"}).status_code == 422


def test_inject_validation(client):
    sid = uuid4()
    assert client.post(f"/studies/{sid}/inject", json={"type": "dropout_spike"}).status_code == 422
    assert client.post(f"/studies/{sid}/inject", json={"type": "dropout_spike", "group": "C"}).status_code == 422
    assert client.post(f"/studies/{sid}/inject", json={"type": "boom"}).status_code == 422


def test_checkin_answer_validation(fake_device):
    assert fake_device.post("/me/checkin/1", json={"answer": ""}).status_code == 422
    assert fake_device.post("/me/checkin/abc", json={"answer": "x"}).status_code == 422


def test_protocol_requires_input(client):
    assert client.post(f"/studies/{uuid4()}/protocol").status_code == 422
    assert client.post(f"/studies/{uuid4()}/protocol", data={"text": "   "}).status_code == 422


def test_bad_uuid_and_params_422(client):
    assert client.get("/studies/not-a-uuid/overview").status_code == 422
    assert client.get(f"/studies/{uuid4()}/series").status_code == 422  # participant required
    assert client.get(f"/studies/{uuid4()}/events?since=-1").status_code == 422


def test_auth_wiring_requires_token(monkeypatch):
    monkeypatch.setattr(auth, "settings", _settings(auth_disabled=False))
    c = TestClient(main.app)
    for method, path in [
        ("get", "/studies"), ("post", "/studies"), ("get", f"/studies/{uuid4()}/overview"),
        ("get", "/me/checkin"), ("post", "/ingest"), ("get", "/me/data"), ("post", "/me/withdraw"),
    ]:
        assert getattr(c, method)(path).status_code == 401, path


def test_auth_wiring_roles(client, monkeypatch):
    monkeypatch.setattr(main.db, "fetch_all", lambda *a, **k: [])
    main.app.dependency_overrides[auth.current_user] = lambda: {"sub": "s", "roles": ["staff"]}
    assert client.get("/studies").status_code == 200                       # staff ok
    assert client.post("/studies", json=GOOD_STUDY).status_code == 403     # researcher only
    assert client.patch(f"/assumptions/{uuid4()}", json={"status": "approved"}).status_code == 403
    assert client.post(f"/studies/{uuid4()}/inject", json={"type": "reset"}).status_code == 403
    assert client.get(f"/studies/{uuid4()}/export.csv").status_code == 403
    main.app.dependency_overrides[auth.current_user] = lambda: {"sub": "s", "roles": []}
    assert client.get("/studies").status_code == 403


def test_health_fails_gracefully(client, monkeypatch):
    def boom():
        raise RuntimeError("no db")
    monkeypatch.setattr(main, "_ping", boom)
    r = client.get("/health")
    assert r.status_code == 503 and r.json()["ok"] is False


def test_health_ok(client, monkeypatch):
    monkeypatch.setattr(main, "_ping", lambda: None)
    assert client.get("/health").json() == {"ok": True}


def test_csv_formula_injection_neutralised():
    assert main._csv_cell("=1+1") == "'=1+1"
    assert main._csv_cell("fine") == "fine"
    assert main._csv_cell(None) == ""


# ------------------------------------------------------------------ DB tests

@pytest.fixture(scope="session")
def db_ready():
    import psycopg
    import init_db
    from config import settings
    try:
        with psycopg.connect(settings.database_url, connect_timeout=3):
            pass
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"database unreachable: {e}")
    init_db.main()
    yield
    db.close_pool()


def _refresh_aggregate() -> bool:
    import psycopg
    from config import settings
    try:
        with psycopg.connect(settings.database_url, autocommit=True) as c:
            c.execute("CALL refresh_continuous_aggregate('readings_1m', NULL, NULL)")
        return True
    except Exception:  # noqa: BLE001
        return False


def _cleanup(study_id):
    pids = [r["id"] for r in db.fetch_all("SELECT id FROM participants WHERE study_id = %s", (study_id,))]
    if pids:
        db.execute("DELETE FROM readings WHERE participant_id = ANY(%s)", (pids,))
        db.execute("DELETE FROM checkins WHERE participant_id = ANY(%s)", (pids,))
    db.execute("DELETE FROM deviations WHERE study_id = %s", (study_id,))
    db.execute("DELETE FROM events WHERE study_id = %s", (study_id,))
    db.execute("DELETE FROM studies WHERE id = %s", (study_id,))  # cascades participants/assumptions/check_states


@pytest.fixture
def api(db_ready, client):
    """TestClient plus a list collecting study ids to clean up."""
    created = []
    client.created = created
    yield client
    for sid in created:
        _cleanup(sid)


def _new_study(api, **over):
    body = {**GOOD_STUDY, "start_date": str(TODAY - timedelta(days=7)), "target_n": 26, **over}
    r = api.post("/studies", json=body)
    assert r.status_code == 200, r.text
    api.created.append(r.json()["id"])
    return r.json()


def _join(api, code):
    r = api.post(f"/join/{code}", json={"consent": True})
    assert r.status_code == 200, r.text
    return r.json()


def _hdr(tok):
    return {"Authorization": f"Bearer {tok['device_token']}"}


FAKE_ASSUMPTIONS = [
    {"text": "Participants wear the band", "source_quote": "wear daily", "why": "adherence",
     "check_type": "band_contact", "params": {"min_seconds": 5}},
    {"text": "Phone samples at 50 Hz", "source_quote": None, "why": "implied",
     "check_type": "sampling_rate", "params": {}},
]


def test_demo_path(api, monkeypatch):
    monkeypatch.setattr(main.gemini, "extract_assumptions", lambda t: FAKE_ASSUMPTIONS)
    monkeypatch.setattr(main.gemini, "extract_planned_analysis", lambda t: "Two-sample t-test.")

    study = _new_study(api)
    sid, code = study["id"], study["join_code"]
    assert len(code) == 6

    # protocol -> proposed assumptions (re-upload replaces proposed ones)
    for _ in range(2):
        r = api.post(f"/studies/{sid}/protocol", data={"text": "Sleep study protocol."})
        assert r.status_code == 200, r.text
        proposed = r.json()
        assert len(proposed) == 2 and all(a["status"] == "proposed" for a in proposed)
    assert len(api.get(f"/studies/{sid}/assumptions").json()) == 2
    assert api.get(f"/studies/{sid}").json()["planned_analysis"] == "Two-sample t-test."
    assert any(s["id"] == sid for s in api.get("/studies").json())

    # approve one, reject the other
    r = api.patch(f"/assumptions/{proposed[0]['id']}", json={"status": "approved", "params": {"min_seconds": 8}})
    assert r.status_code == 200 and r.json()["status"] == "approved" and r.json()["params"] == {"min_seconds": 8}
    assert api.patch(f"/assumptions/{proposed[1]['id']}", json={"status": "rejected"}).json()["status"] == "rejected"
    assert api.patch(f"/assumptions/{uuid4()}", json={"status": "approved"}).status_code == 404

    # join: alternate groups, sequential labels
    assert api.get(f"/join/{code.lower()}").json() == {"name": GOOD_STUDY["name"]}
    assert api.get("/join/NOPE00").status_code == 404
    assert api.post("/join/NOPE00", json={"consent": True}).status_code == 404
    t1, t2 = _join(api, code), _join(api, code)
    assert (t1["label"], t1["group"]) == ("P01", "A")
    assert (t2["label"], t2["group"]) == ("P02", "B")

    # ingest
    r = api.post("/ingest", json={"source": "phone", "n": 50, "mag_mean": 1.0, "mag_std": 0.5}, headers=_hdr(t1))
    assert r.json() == {"ok": True, "checkin_pending": False}
    r = api.post("/ingest", json={"source": "band", "device_id": "b1", "ir_mean": 5000, "on_skin": True, "bpm": 70},
                 headers=_hdr(t1))
    assert r.status_code == 200
    # participant 2: still, never on skin -> flagged non-wear minute, excluded from export
    api.post("/ingest", json={"source": "phone", "n": 50, "mag_mean": 1.0, "mag_std": 0.0}, headers=_hdr(t2))
    assert api.post("/ingest", json={"source": "phone", "n": 1, "mag_mean": 1, "mag_std": 1}).status_code == 401
    assert api.post("/ingest", json={"source": "phone", "n": 1, "mag_mean": 1, "mag_std": 1},
                    headers={"Authorization": "Bearer nope"}).status_code == 401

    # check-in flow (the worker normally creates the row)
    p1 = db.fetch_one("SELECT id FROM participants WHERE device_token = %s", (t1["device_token"],))["id"]
    cid = db.fetch_one(
        "INSERT INTO checkins (participant_id, trigger, question) VALUES (%s, 'still_60s', 'Everything ok?') RETURNING id",
        (p1,),
    )["id"]
    assert api.post("/ingest", json={"source": "band", "ir_mean": 1, "on_skin": True}, headers=_hdr(t1)).json()[
        "checkin_pending"] is True
    q = api.get("/me/checkin", headers=_hdr(t1)).json()
    assert q["id"] == cid and q["question"] == "Everything ok?"
    assert api.get("/me/checkin", headers=_hdr(t2)).json() is None
    assert api.post(f"/me/checkin/{cid}", json={"answer": "yes"}, headers=_hdr(t2)).status_code == 404
    assert api.post(f"/me/checkin/{cid}", json={"answer": "yes"}, headers=_hdr(t1)).json() == {"ok": True}
    assert api.post(f"/me/checkin/{cid}", json={"answer": "again"}, headers=_hdr(t1)).status_code == 409
    assert api.get("/me/checkin", headers=_hdr(t1)).json() is None

    # own data only
    mine = api.get("/me/data", headers=_hdr(t1)).json()
    assert len(mine) == 3 and {r["source"] for r in mine} == {"phone", "band"}
    assert len(api.get("/me/data", headers=_hdr(t2)).json()) == 1

    # series + exports (need the continuous aggregate refreshed)
    refreshed = _refresh_aggregate()
    r = api.get(f"/studies/{sid}/series", params={"participant": p1, "minutes": 60})
    assert r.status_code == 200 and isinstance(r.json(), list)
    if refreshed:
        pts = r.json()
        assert pts and set(pts[0]) == {"bucket", "mag_std", "on_skin_any", "bpm", "n"}
        assert [p["bucket"] for p in pts] == sorted(p["bucket"] for p in pts)
    assert api.get(f"/studies/{sid}/series", params={"participant": uuid4()}).status_code == 404

    # events feed: ascending, since filter, explanation included
    e_ids = [
        db.fetch_one(
            "INSERT INTO events (study_id, participant_id, kind, severity, detail, explanation) "
            "VALUES (%s, %s, 'band_contact', %s, %s, %s) RETURNING id",
            (sid, p1, sev, db.json({"label": "P01"}), expl),
        )["id"]
        for sev, expl in (("warning", None), ("broken", "Band was off."))
    ]
    feed = api.get(f"/studies/{sid}/events").json()
    assert [e["id"] for e in feed] == e_ids and feed[1]["explanation"] == "Band was off."
    assert [e["id"] for e in api.get(f"/studies/{sid}/events", params={"since": e_ids[0]}).json()] == e_ids[1:]

    # deviations
    r = api.post(f"/studies/{sid}/deviations", json={"event_id": e_ids[1], "action_taken": "=Replaced band"})
    assert r.status_code == 200 and r.json()["noted_by"] == "dev-user"
    assert api.post(f"/studies/{sid}/deviations", json={"event_id": 10**12, "action_taken": "x"}).status_code == 404
    assert len(api.get(f"/studies/{sid}/deviations").json()) == 1
    # CSV uses invalid days, not the manual deviation above or other check types.
    detail = {"days": [
        {"date": "2026-10-20", "valid": True, "note": ""},
        {"date": "2026-10-21", "valid": False, "note": "Watch off 4 h"},
        {"date": "2026-10-22", "valid": False, "note": '=Device issue, "flat" readings'},
    ], "alert": "Two invalid days. Contact today."}
    aid = db.fetch_one(
        "INSERT INTO assumptions (study_id, text, check_type, status) "
        "VALUES (%s, 'Valid days', 'valid_days', 'approved') RETURNING id", (sid,),
    )["id"]
    db.execute(
        "INSERT INTO check_states (assumption_id, participant_id, state, detail) VALUES (%s, %s, 'warning', %s)",
        (aid, p1, db.json(detail)),
    )
    db.execute(
        "INSERT INTO check_states (assumption_id, participant_id, state, detail) VALUES (%s, %s, 'warning', %s)",
        (proposed[0]["id"], p1, db.json(detail)),
    )
    p2 = db.fetch_one("SELECT id FROM participants WHERE device_token = %s", (t2["device_token"],))["id"]
    db.execute(
        "INSERT INTO check_states (assumption_id, participant_id, state, detail) VALUES (%s, %s, 'ok', %s)",
        (aid, p2, db.json({"applicable": False})),
    )
    dev_csv = api.get(f"/studies/{sid}/deviations.csv")
    assert dev_csv.status_code == 200 and dev_csv.headers["content-type"].startswith("text/csv")
    rows = list(csv.DictReader(io.StringIO(dev_csv.text)))
    assert dev_csv.text.splitlines()[0] == "label,group,day,date,reason,alert_text"
    assert rows == [
        {"label": "P01", "group": "A", "day": "2", "date": "2026-10-21",
         "reason": "Watch off 4 h", "alert_text": detail["alert"]},
        {"label": "P01", "group": "A", "day": "3", "date": "2026-10-22",
         "reason": '\'=Device issue, "flat" readings', "alert_text": detail["alert"]},
    ]

    exp = api.get(f"/studies/{sid}/export.csv")
    assert exp.status_code == 200
    erows = list(csv.DictReader(io.StringIO(exp.text)))
    assert "flag" in exp.text.splitlines()[0]
    if refreshed:
        assert {r["label"] for r in erows} == {"P01"}  # P02's only minute is non-wear
        assert all(r["flag"] == "valid" for r in erows)

    # overview
    ov = api.get(f"/studies/{sid}/overview").json()
    assert {p["label"] for p in ov["participants"]} == {"P01", "P02"}
    assert ov["groups"]["A"]["enrolled"] == 1 and ov["groups"]["B"]["active"] == 1
    assert {a["status"] for a in ov["assumptions"]} == {"approved", "rejected"}
    p1row = next(p for p in ov["participants"] if p["label"] == "P01")
    assert p1row["last_seen"] is not None and p1row["stopped"] is False and p1row["group"] == "A"

    # inject (study has no seeded participants, so effect is a no-op but the route must work)
    assert api.post(f"/studies/{sid}/inject", json={"type": "dropout_spike", "group": "B"}).status_code == 200
    assert api.post(f"/studies/{sid}/inject", json={"type": "reset"}).status_code == 200
    assert api.post(f"/studies/{uuid4()}/inject", json={"type": "reset"}).status_code == 404

    # withdraw -> ingest rejected, counts updated
    assert api.post("/me/withdraw", headers=_hdr(t1)).json()["status"] == "withdrawn"
    r = api.post("/ingest", json={"source": "phone", "n": 1, "mag_mean": 1, "mag_std": 1}, headers=_hdr(t1))
    assert r.status_code == 403
    g = api.get(f"/studies/{sid}/overview").json()["groups"]["A"]
    assert g["withdrawn"] == 1 and g["active"] == 0
    if refreshed:
        flags = {r["flag"] for r in csv.DictReader(io.StringIO(api.get(f"/studies/{sid}/export.csv").text))}
        assert flags == {"withdrawn"}


def test_join_sequence_continues_after_gap(api):
    study = _new_study(api)
    toks = [_join(api, study["join_code"]) for _ in range(4)]
    assert [(t["label"], t["group"]) for t in toks] == [("P01", "A"), ("P02", "B"), ("P03", "A"), ("P04", "B")]
    db.execute("DELETE FROM participants WHERE study_id = %s AND label = 'P02'", (study["id"],))
    nxt = _join(api, study["join_code"])
    assert nxt["label"] == "P05"  # continues max sequence, not count+1
    assert len({t["device_token"] for t in toks + [nxt]}) == 5


def test_unknown_study_404s(api):
    sid = uuid4()
    for path in ("overview", "assumptions", "events", "deviations"):
        assert api.get(f"/studies/{sid}/{path}").status_code == 404, path
    assert api.get(f"/studies/{sid}").status_code == 404
    assert api.get(f"/studies/{sid}/export.csv").status_code == 404
    assert api.post(f"/studies/{sid}/protocol", data={"text": "hello"}).status_code == 404


def test_protocol_source_quotes_real_buxton(api, monkeypatch):
    from pathlib import Path
    protocol = (Path(__file__).parents[1] / "protocols/buxton/2022 Nahmod et al J Urban Health {28935}.methods.txt").read_text(encoding="utf-8")
    expected = ("No sleep intervals were set on days invalidated by participant removal of the watch for \u2265 4 h, "
                "removal for \u2265 60 min within 10 min of the start or end of the nighttime sleep interval, or battery/device malfunction.")
    verbatim = "The length of this interval, in minutes, is the nighttime sleep duration."
    fake = [
        {"text": "Off wrist limits", "source_quote": "Do not remove for 60 minutes near sleep", "check_type": "valid_days",
         "params": {"max_offwrist_min": 240, "edge_offwrist_min": 60, "edge_window_min": 10}},
        {"text": "Sleep duration", "source_quote": verbatim, "check_type": "manual", "params": {}},
        {"text": "Absent threshold", "source_quote": "Fabricated 987654 minutes", "why": "Needed for analysis",
         "check_type": "wear_time", "params": {"min_hours": 987654}},
    ]
    monkeypatch.setattr(main.gemini, "extract_assumptions", lambda _: fake)
    monkeypatch.setattr(main.gemini, "extract_planned_analysis", lambda _: "t-test")
    sid = _new_study(api)["id"]
    result = api.post(f"/studies/{sid}/protocol", data={"text": protocol})
    assert result.status_code == 200, result.text
    rows = result.json()
    assert rows[0]["source_quote"] == expected and rows[0]["source_quote_origin"] == "cohort"
    assert rows[1]["source_quote"] == verbatim and rows[1]["source_quote_origin"] == "gemini"
    assert rows[2]["source_quote"] is None and rows[2]["source_quote_origin"] is None
    assert rows[2]["why"] == "Needed for analysis"
    for route in (f"/studies/{sid}/assumptions", f"/studies/{sid}/overview"):
        response = api.get(route)
        assert response.status_code == 200
        data = response.json()
        assumptions = data if isinstance(data, list) else data["assumptions"]
        assert {a["source_quote_origin"] for a in assumptions} == {"cohort", "gemini", None}


def test_regeneration_only_fallback_and_snapshot(api, monkeypatch, capsys):
    import gemini
    import regen_explanations
    study = _new_study(api)
    detail = {"n_warning": 1, "n_evaluated": 2, "below": ["P01"], "min_valid_days": 5,
              "explanation_inputs": {"assumption_text": "Original", "planned_analysis": "Original analysis",
                                     "groups_line": "Projected completers: Group A 0 of 1, Group B 1 of 1, against a minimum of 1 per group."}}
    ids = []
    for source in (None, "gemini", "fallback"):
        row = db.fetch_one("INSERT INTO events (study_id, kind, severity, detail, explanation, explained_by) "
                           "VALUES (%s, 'valid_days', 'warning', %s, 'old', %s) RETURNING id",
                           (study["id"], db.json(detail), source))
        ids.append(row["id"])
    monkeypatch.setattr(gemini.settings, "gemini_api_key", "")
    regen_explanations.main(["--join-code", study["join_code"]])
    first = db.fetch_one("SELECT explanation, explained_by FROM events WHERE id = %s", (ids[2],))
    assert first["explained_by"] == "fallback" and "Group A 0 of 1" in first["explanation"]
    regen_explanations.main(["--join-code", study["join_code"]])
    assert db.fetch_one("SELECT explanation, explained_by FROM events WHERE id = %s", (ids[2],)) == first
    calls = []
    monkeypatch.setattr(gemini, "explain_event_with_source", lambda *args: calls.append(args) or ("New explanation", "gemini"))
    regen_explanations.main(["--join-code", study["join_code"]])
    assert len(calls) == 1 and calls[0] == ("Original", detail, "Original analysis", detail["explanation_inputs"]["groups_line"])
    assert db.fetch_one("SELECT explanation, explained_by FROM events WHERE id = %s", (ids[2],)) == {"explanation": "New explanation", "explained_by": "gemini"}
    assert all(db.fetch_one("SELECT explanation FROM events WHERE id = %s", (eid,))["explanation"] == "old" for eid in ids[:2])
    assert "Retried 1; gemini 1; still fallback 0" in capsys.readouterr().out
