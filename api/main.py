"""Cohort FastAPI app. Mounted at root; Caddy strips `/api`. Sync handlers, raw parameterized SQL."""
import csv
import io
import logging
import secrets
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal, Optional
from uuid import UUID

import psycopg
import psycopg_pool
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

import db
import checks
import gemini
from source_quotes import normalize_source_quotes
import inject as inject_mod
import worker
from auth import device, require_researcher, require_staff
from config import settings

log = logging.getLogger("cohort.api")

MAX_PROTOCOL_BYTES = 10 * 1024 * 1024
MAX_PROTOCOL_CHARS = 200_000
JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    db.close_pool()


app = FastAPI(title="Cohort API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(psycopg.OperationalError)
@app.exception_handler(psycopg_pool.PoolTimeout)
def _db_unavailable(_request: Request, exc: Exception):
    log.warning("database unavailable: %s", exc)
    return JSONResponse({"detail": "database unavailable"}, status_code=503)


# ---------------------------------------------------------------- models

NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class StudyIn(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    start_date: date
    end_date: date
    target_n: int = Field(ge=1, le=100_000)

    @model_validator(mode="after")
    def _dates(self):
        if self.end_date < self.start_date:
            raise ValueError("end_date must not be before start_date")
        return self


class AssumptionPatch(BaseModel):
    status: Optional[Literal["proposed", "approved", "rejected"]] = None
    text: Optional[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]] = None
    params: Optional[dict] = None

    @model_validator(mode="after")
    def _something(self):
        if self.status is None and self.text is None and self.params is None:
            raise ValueError("provide at least one of status, text, params")
        return self


class JoinIn(BaseModel):
    consent: bool

    @field_validator("consent")
    @classmethod
    def _must_consent(cls, v: bool) -> bool:
        if v is not True:
            raise ValueError("consent must be true")
        return v


class IngestIn(BaseModel):
    source: Literal["phone", "band"]
    # phone
    n: Optional[int] = Field(None, ge=0, le=10_000)
    mag_mean: Optional[float] = Field(None, ge=0, le=1000, allow_inf_nan=False)
    mag_std: Optional[float] = Field(None, ge=0, le=1000, allow_inf_nan=False)
    # band
    device_id: Optional[str] = Field(None, max_length=100)
    ir_mean: Optional[float] = Field(None, ge=0, le=1e7, allow_inf_nan=False)
    on_skin: Optional[bool] = None
    bpm: Optional[float] = Field(None, ge=0, le=300, allow_inf_nan=False)

    @model_validator(mode="after")
    def _required_per_source(self):
        need = ("n", "mag_mean", "mag_std") if self.source == "phone" else ("ir_mean", "on_skin")
        missing = [f for f in need if getattr(self, f) is None]
        if missing:
            raise ValueError(f"{self.source} payload missing: {', '.join(missing)}")
        return self


class AnswerIn(BaseModel):
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class InjectIn(BaseModel):
    type: Literal["dropout_spike", "reset"]
    group: Optional[Literal["A", "B"]] = None

    @model_validator(mode="after")
    def _group(self):
        if self.type == "dropout_spike" and self.group is None:
            raise ValueError("dropout_spike requires group")
        return self


class DeviationIn(BaseModel):
    event_id: Optional[int] = Field(None, ge=1)
    action_taken: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    noted_by: Optional[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]] = None


# ---------------------------------------------------------------- helpers

def _study_or_404(study_id: UUID) -> dict:
    row = db.fetch_one("SELECT * FROM studies WHERE id = %s", (study_id,))
    if not row:
        raise HTTPException(404, "Study not found")
    return row


def _csv_safe(v):
    """Neutralise spreadsheet formula injection in user-supplied text cells."""
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v


def _csv_cell(v):
    if v is None:
        return ""
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return _csv_safe(v)


def _csv_response(filename: str, header: list[str], sql: str, params: tuple, columns: list[str]):
    """Stream a query as CSV using a server-side cursor (exports can be ~300k rows)."""

    def gen():
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(header)
        yield buf.getvalue()
        with db.conn() as c, c.cursor(name="export_cur") as cur:
            cur.itersize = 2000
            cur.execute(sql, params)
            buf = io.StringIO()
            w = csv.writer(buf)
            for i, row in enumerate(cur, 1):
                w.writerow([_csv_cell(row[k]) for k in columns])
                if i % 1000 == 0:
                    yield buf.getvalue()
                    buf.seek(0)
                    buf.truncate()
            yield buf.getvalue()

    return StreamingResponse(
        gen(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _ping() -> None:
    with db.get_pool().connection(timeout=3) as c:
        c.execute("SELECT 1")


# ---------------------------------------------------------------- health

@app.get("/health")
def health():
    try:
        _ping()
    except Exception as e:  # noqa: BLE001 - any failure means unhealthy
        log.warning("health check failed: %s", e)
        return JSONResponse({"ok": False, "error": "database unavailable"}, status_code=503)
    return {"ok": True}


# ---------------------------------------------------------------- studies

@app.post("/studies")
def create_study(body: StudyIn, user: dict = Depends(require_researcher)):
    for _ in range(8):
        code = "".join(secrets.choice(JOIN_CODE_ALPHABET) for _ in range(6))
        try:
            row = db.fetch_one(
                """INSERT INTO studies (name, join_code, start_date, end_date, target_n, owner_sub)
                   VALUES (%s, %s, %s, %s, %s, %s) RETURNING id, join_code""",
                (body.name, code, body.start_date, body.end_date, body.target_n, user["sub"]),
            )
            return row
        except psycopg.errors.UniqueViolation:
            continue
    raise HTTPException(500, "Could not allocate a join code")


@app.get("/studies")
def list_studies(_user: dict = Depends(require_staff)):
    return db.fetch_all(
        """SELECT s.id, s.name, s.join_code, s.start_date, s.end_date, s.target_n, s.created_at,
                  (SELECT count(*) FROM participants p WHERE p.study_id = s.id)::int AS participants
           FROM studies s ORDER BY s.created_at DESC"""
    )


@app.get("/studies/{study_id}")
def get_study(study_id: UUID, _user: dict = Depends(require_staff)):
    row = db.fetch_one(
        """SELECT id, name, join_code, start_date, end_date, target_n, owner_sub,
                  planned_analysis, created_at, (protocol_text IS NOT NULL) AS has_protocol
           FROM studies WHERE id = %s""",
        (study_id,),
    )
    if not row:
        raise HTTPException(404, "Study not found")
    return row


@app.post("/studies/{study_id}/protocol")
def upload_protocol(
    study_id: UUID,
    file: Optional[UploadFile] = File(None),
    text: Optional[str] = Form(None),
    _user: dict = Depends(require_researcher),
):
    protocol_text = (text or "").strip()
    if not protocol_text:
        if file is None:
            raise HTTPException(422, "Provide a PDF file or a `text` form field")
        data = file.file.read(MAX_PROTOCOL_BYTES + 1)
        if len(data) > MAX_PROTOCOL_BYTES:
            raise HTTPException(413, "Protocol file too large")
        if data[:4] == b"%PDF":
            protocol_text = (gemini.pdf_to_text(data) or "").strip()
        else:
            try:
                protocol_text = data.decode("utf-8").strip()
            except UnicodeDecodeError:
                raise HTTPException(422, "File is neither a PDF nor UTF-8 text")
    if not protocol_text:
        raise HTTPException(422, "No text could be read from the protocol")
    if len(protocol_text) > MAX_PROTOCOL_CHARS:
        raise HTTPException(422, f"Protocol text exceeds {MAX_PROTOCOL_CHARS} characters")

    _study_or_404(study_id)
    proposed = normalize_source_quotes(gemini.extract_assumptions(protocol_text) or [], protocol_text)
    planned = gemini.extract_planned_analysis(protocol_text) or ""

    out = []
    with db.conn() as c:
        c.execute(
            "UPDATE studies SET protocol_text = %s, planned_analysis = %s WHERE id = %s",
            (protocol_text, planned, study_id),
        )
        c.execute("DELETE FROM assumptions WHERE study_id = %s AND status = 'proposed'", (study_id,))
        for a in proposed:
            a_text = str(a.get("text") or "").strip()
            if not a_text:
                continue
            params = a.get("params")
            row = c.execute(
                """INSERT INTO assumptions (study_id, text, source_quote, source_quote_origin, why, check_type, params, status)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, 'proposed')
                   RETURNING id, text, source_quote, source_quote_origin, why, check_type, params, status, state, state_since""",
                (
                    study_id,
                    a_text,
                    a.get("source_quote"),
                    a.get("source_quote_origin"),
                    a.get("why"),
                    str(a.get("check_type") or "manual"),
                    db.json(params if isinstance(params, dict) else {}),
                ),
            ).fetchone()
            out.append(row)
    return out


@app.get("/studies/{study_id}/assumptions")
def list_assumptions(study_id: UUID, _user: dict = Depends(require_staff)):
    _study_or_404(study_id)
    return db.fetch_all(
        """SELECT id, text, source_quote, source_quote_origin, why, check_type, params, status, state, state_since
           FROM assumptions WHERE study_id = %s ORDER BY status, check_type, text""",
        (study_id,),
    )


@app.patch("/assumptions/{assumption_id}")
def patch_assumption(assumption_id: UUID, body: AssumptionPatch, _user: dict = Depends(require_researcher)):
    row = db.fetch_one(
        """UPDATE assumptions
           SET status = COALESCE(%s::text, status),
               text = COALESCE(%s::text, text),
               params = COALESCE(%s::jsonb, params)
           WHERE id = %s
           RETURNING id, study_id, text, source_quote, source_quote_origin, why, check_type, params, status, state, state_since""",
        (
            body.status,
            body.text,
            db.json(body.params) if body.params is not None else None,
            assumption_id,
        ),
    )
    if not row:
        raise HTTPException(404, "Assumption not found")
    return row


# ---------------------------------------------------------------- dashboard reads

def _valid_days_assumption(study_id):
    return db.fetch_one(
        "SELECT params FROM assumptions WHERE study_id = %s AND status = 'approved' "
        "AND check_type = 'valid_days' ORDER BY id LIMIT 1", (study_id,))


def _actigraphy_start(study_id, assumption):
    first = db.fetch_one(
        "SELECT min(r.time) AS first FROM readings r JOIN participants p ON p.id = r.participant_id "
        "WHERE p.study_id = %s AND r.source = 'actigraph'", (study_id,))["first"]
    if first is None:
        return None
    hour = (assumption["params"] or {}).get("day_cut_hour", checks.DEFAULT_PARAMS["valid_days"]["day_cut_hour"])
    return checks._day_start(first.astimezone(timezone.utc), hour)


def _replay(study_id, reset):
    _study_or_404(study_id)
    assumption = _valid_days_assumption(study_id)
    if assumption is None:
        raise HTTPException(409, "Replay requires an approved valid_days assumption")
    start = _actigraphy_start(study_id, assumption)
    if start is None:
        raise HTTPException(409, "Replay requires actigraph readings")
    day_one = start + timedelta(days=1)
    with db.conn() as c:
        if reset:
            until = c.execute("UPDATE studies SET replay_until = %s WHERE id = %s RETURNING replay_until",
                              (day_one, study_id)).fetchone()["replay_until"]
            c.execute("DELETE FROM deviations WHERE study_id = %s", (study_id,))
            c.execute("DELETE FROM events WHERE study_id = %s", (study_id,))
            c.execute("DELETE FROM check_states WHERE assumption_id IN "
                      "(SELECT id FROM assumptions WHERE study_id = %s)", (study_id,))
            c.execute("UPDATE assumptions SET state = 'ok', state_since = now() WHERE study_id = %s",
                      (study_id,))
        else:
            until = c.execute(
                "UPDATE studies SET replay_until = COALESCE(replay_until, %s) + interval '1 day' "
                "WHERE id = %s RETURNING replay_until", (day_one, study_id)).fetchone()["replay_until"]
    result = worker.run_once(study_ids=[study_id])
    return {"replay_until": until, "day": (until - start).days, **result}


@app.post("/studies/{study_id}/replay/next")
def replay_next(study_id: UUID, _user: dict = Depends(require_staff)):
    return _replay(study_id, reset=False)


@app.post("/studies/{study_id}/replay/reset")
def replay_reset(study_id: UUID, _user: dict = Depends(require_staff)):
    return _replay(study_id, reset=True)


@app.get("/studies/{study_id}/overview")
def overview(study_id: UUID, _user: dict = Depends(require_staff)):
    study = _study_or_404(study_id)
    participants = db.fetch_all(
        """SELECT p.id, p.label, p.study_group AS "group", p.status, p.is_seeded,
                  (p.stopped_at IS NOT NULL) AS stopped,
                  (SELECT max(r.time) FROM readings r WHERE r.participant_id = p.id) AS last_seen,
                  COALESCE((
                    SELECT CASE max(CASE cs.state WHEN 'broken' THEN 2 WHEN 'warning' THEN 1 ELSE 0 END)
                             WHEN 2 THEN 'broken' WHEN 1 THEN 'warning' ELSE 'ok' END
                    FROM check_states cs JOIN assumptions a ON a.id = cs.assumption_id
                    WHERE cs.participant_id = p.id AND a.status = 'approved'
                  ), 'ok') AS state,
                  (SELECT cs.detail FROM check_states cs JOIN assumptions a ON a.id = cs.assumption_id
                   WHERE cs.participant_id = p.id AND a.study_id = p.study_id
                     AND a.status = 'approved' AND a.check_type = 'valid_days'
                   ORDER BY cs.since DESC, cs.id DESC LIMIT 1) AS valid_days
           FROM participants p WHERE p.study_id = %s ORDER BY p.label""",
        (study_id,),
    )
    assumptions = db.fetch_all(
        """SELECT id, text, source_quote, source_quote_origin, why, check_type, params, state, state_since, status
           FROM assumptions WHERE study_id = %s ORDER BY status, check_type, text""",
        (study_id,),
    )
    day = None
    valid = next((a for a in assumptions if a["status"] == "approved" and a["check_type"] == "valid_days"), None)
    if valid is not None:
        start = _actigraphy_start(study_id, valid)
        if start is not None:
            now = datetime.now(timezone.utc)
            effective = study.get("replay_until") or max(
                (worker.clock_for({**p, "last_reading": p["last_seen"]}, now) for p in participants), default=now)
            day = max(0, (effective - start).days)
    groups = {g: {"enrolled": 0, "active": 0, "withdrawn": 0, "stopped": 0} for g in ("A", "B")}
    for p in participants:
        g = groups.get(p["group"])
        if g is None:
            continue
        g["enrolled"] += 1
        if p["status"] == "withdrawn":
            g["withdrawn"] += 1
        elif p["stopped"]:
            g["stopped"] += 1
        else:
            g["active"] += 1
    return {
        "day": day,
        "replay_until": study.get("replay_until"),
        "study": {
            "id": study["id"],
            "name": study["name"],
            "start_date": study["start_date"],
            "end_date": study["end_date"],
            "target_n": study["target_n"],
            "planned_analysis": study["planned_analysis"],
        },
        "participants": participants,
        "assumptions": assumptions,
        "groups": groups,
    }


@app.get("/studies/{study_id}/series")
def series(
    study_id: UUID,
    participant: UUID,
    minutes: int = Query(60, ge=1, le=10_080),
    _user: dict = Depends(require_staff),
):
    owned = db.fetch_one(
        "SELECT 1 AS ok FROM participants WHERE id = %s AND study_id = %s", (participant, study_id)
    )
    if not owned:
        raise HTTPException(404, "Participant not found in this study")
    return db.fetch_all(
        """SELECT bucket, avg(mag_std) AS mag_std, bool_or(on_skin_any) AS on_skin_any,
                  avg(bpm) AS bpm, sum(n)::int AS n
           FROM readings_1m
           WHERE participant_id = %s AND bucket >= now() - make_interval(mins => %s)
           GROUP BY bucket ORDER BY bucket ASC""",
        (participant, minutes),
    )


@app.get("/studies/{study_id}/epochs")
def epochs(study_id: UUID, participant: UUID, _user: dict = Depends(require_staff)):
    study = _study_or_404(study_id)
    owned = db.fetch_one(
        "SELECT 1 AS ok FROM participants WHERE id = %s AND study_id = %s", (participant, study_id))
    if not owned:
        raise HTTPException(404, "Participant not found in this study")
    assumption = _valid_days_assumption(study_id)
    if assumption is None:
        raise HTTPException(409, "Epoch chart requires an approved valid_days assumption")
    start = _actigraphy_start(study_id, assumption)
    end = study.get("replay_until") or db.fetch_one(
        """SELECT max(CASE WHEN p.is_seeded THEN r.time ELSE now() END) AS clock
           FROM participants p JOIN readings r ON r.participant_id = p.id
           WHERE p.study_id = %s AND r.source = 'actigraph'""", (study_id,))["clock"]
    rows = [] if start is None or end is None else db.fetch_all(
        """SELECT time, activity, on_skin FROM readings
           WHERE participant_id = %s AND source = 'actigraph' AND time >= %s AND time < %s
           ORDER BY time ASC""", (participant, start, end))
    return {"start": start, "end": end, "epochs": rows}


@app.get("/studies/{study_id}/events")
def events(
    study_id: UUID,
    since: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=1000),
    _user: dict = Depends(require_staff),
):
    _study_or_404(study_id)
    return db.fetch_all(
        """SELECT e.id, e.time, e.assumption_id, e.participant_id, p.label AS participant_label,
                  e.kind, e.severity, e.detail, e.explanation
           FROM events e LEFT JOIN participants p ON p.id = e.participant_id
           WHERE e.study_id = %s AND e.id > %s
           ORDER BY e.id ASC LIMIT %s""",
        (study_id, since, limit),
    )


# ---------------------------------------------------------------- join

@app.get("/join/{code}")
def join_info(code: str):
    row = db.fetch_one("SELECT name FROM studies WHERE join_code = %s", (code.strip().upper(),))
    if not row:
        raise HTTPException(404, "Unknown join code")
    return {"name": row["name"]}


@app.post("/join/{code}")
def join(code: str, _body: JoinIn):
    with db.conn() as c:
        # Row lock serialises concurrent joins so labels/groups stay unique and alternating.
        study = c.execute(
            "SELECT id FROM studies WHERE join_code = %s FOR UPDATE", (code.strip().upper(),)
        ).fetchone()
        if not study:
            raise HTTPException(404, "Unknown join code")
        stats = c.execute(
            """SELECT count(*)::int AS n,
                      COALESCE(max(substring(label from 2)::int) FILTER (WHERE label ~ '^P[0-9]+$'), 0) AS seq
               FROM participants WHERE study_id = %s""",
            (study["id"],),
        ).fetchone()
        label = f"P{stats['seq'] + 1:02d}"
        group = "A" if stats["n"] % 2 == 0 else "B"
        token = secrets.token_urlsafe(32)
        c.execute(
            """INSERT INTO participants (study_id, label, study_group, device_token, consented_at)
               VALUES (%s, %s, %s, %s, now())""",
            (study["id"], label, group, token),
        )
    return {"device_token": token, "label": label, "group": group}


# ---------------------------------------------------------------- device endpoints

@app.post("/ingest")
def ingest(body: IngestIn, me: dict = Depends(device)):
    if me["status"] == "withdrawn":
        raise HTTPException(403, "Participant has withdrawn")
    if body.source == "phone":
        vals = (body.n, body.mag_mean, body.mag_std, None, None, None)
    else:
        vals = (None, None, None, body.ir_mean, body.on_skin, body.bpm)
    with db.conn() as c:
        c.execute(
            """INSERT INTO readings (time, participant_id, source, n, mag_mean, mag_std, ir_mean, on_skin, bpm)
               VALUES (now(), %s, %s, %s, %s, %s, %s, %s, %s)""",
            (me["id"], body.source, *vals),
        )
        pending = c.execute(
            "SELECT EXISTS (SELECT 1 FROM checkins WHERE participant_id = %s AND answered_at IS NULL) AS p",
            (me["id"],),
        ).fetchone()["p"]
    return {"ok": True, "checkin_pending": pending}


@app.get("/me/checkin")
def my_checkin(me: dict = Depends(device)):
    return db.fetch_one(
        """SELECT id, question, trigger, asked_at FROM checkins
           WHERE participant_id = %s AND answered_at IS NULL ORDER BY id DESC LIMIT 1""",
        (me["id"],),
    )


@app.post("/me/checkin/{checkin_id}")
def answer_checkin(checkin_id: int, body: AnswerIn, me: dict = Depends(device)):
    row = db.fetch_one(
        "SELECT id, answered_at FROM checkins WHERE id = %s AND participant_id = %s",
        (checkin_id, me["id"]),
    )
    if not row:
        raise HTTPException(404, "Check-in not found")
    updated = db.execute(
        """UPDATE checkins SET answer = %s, answered_at = now()
           WHERE id = %s AND participant_id = %s AND answered_at IS NULL""",
        (body.answer, checkin_id, me["id"]),
    )
    if not updated:
        raise HTTPException(409, "Check-in already answered")
    return {"ok": True}


@app.get("/me/data")
def my_data(me: dict = Depends(device)):
    return db.fetch_all(
        """SELECT time, source, n, mag_mean, mag_std, ir_mean, on_skin, bpm
           FROM readings
           WHERE participant_id = %s AND time >= now() - interval '60 minutes'
           ORDER BY time ASC LIMIT 20000""",
        (me["id"],),
    )


@app.post("/me/withdraw")
def withdraw(me: dict = Depends(device)):
    db.execute("UPDATE participants SET status = 'withdrawn' WHERE id = %s", (me["id"],))
    return {"ok": True, "status": "withdrawn"}


# ---------------------------------------------------------------- demo inject

@app.post("/studies/{study_id}/inject")
def inject_route(study_id: UUID, body: InjectIn, _user: dict = Depends(require_researcher)):
    _study_or_404(study_id)
    if body.type == "reset":
        inject_mod.reset_inject(str(study_id))
    else:
        inject_mod.inject(str(study_id), body.type, body.group)
    return {"ok": True}


# ---------------------------------------------------------------- deviations + exports

DEVIATION_SQL = """
    SELECT d.id, d.created_at, d.event_id, e.kind AS event_kind, e.severity AS event_severity,
           e.time AS event_time, e.detail->>'alert' AS event_note, d.noted_by, d.action_taken
    FROM deviations d LEFT JOIN events e ON e.id = d.event_id
    WHERE d.study_id = %s ORDER BY d.id ASC"""


@app.post("/studies/{study_id}/deviations")
def add_deviation(study_id: UUID, body: DeviationIn, user: dict = Depends(require_staff)):
    _study_or_404(study_id)
    if body.event_id is not None:
        ev = db.fetch_one(
            "SELECT 1 AS ok FROM events WHERE id = %s AND study_id = %s", (body.event_id, study_id)
        )
        if not ev:
            raise HTTPException(404, "Event not found in this study")
    return db.fetch_one(
        """INSERT INTO deviations (study_id, event_id, noted_by, action_taken)
           VALUES (%s, %s, %s, %s)
           RETURNING id, study_id, event_id, noted_by, action_taken, created_at""",
        (study_id, body.event_id, body.noted_by or user["sub"], body.action_taken),
    )


@app.get("/studies/{study_id}/deviations")
def list_deviations(study_id: UUID, _user: dict = Depends(require_staff)):
    _study_or_404(study_id)
    return db.fetch_all(DEVIATION_SQL, (study_id,))


@app.get("/studies/{study_id}/deviations.csv")
def deviations_csv(study_id: UUID, _user: dict = Depends(require_researcher)):
    _study_or_404(study_id)
    states = db.fetch_all(
        """SELECT p.label, p.study_group, cs.detail
           FROM check_states cs
           JOIN assumptions a ON a.id = cs.assumption_id
           JOIN participants p ON p.id = cs.participant_id
           WHERE a.check_type = 'valid_days' AND a.study_id = %s AND p.study_id = %s
           ORDER BY p.label, cs.id""",
        (study_id, study_id),
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["label", "group", "day", "date", "reason", "alert_text"])
    for state in states:
        detail = state["detail"]
        for day_number, day in enumerate(detail.get("days", []), 1):
            if day.get("valid") is False:
                writer.writerow([_csv_cell(value) for value in (
                    state["label"], state["study_group"], day_number,
                    day.get("date"), day.get("note"), detail.get("alert"),
                )])
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="deviations.csv"'},
    )


@app.get("/studies/{study_id}/export.csv")
def export_csv(study_id: UUID, _user: dict = Depends(require_researcher)):
    _study_or_404(study_id)
    # Non-wear minutes (mag_std < 0.006 and never on skin) are excluded. `flag` marks rows from
    # participants who withdrew or were stopped, so analysts can drop them.
    sql = """
        SELECT p.label, p.study_group AS "group", m.bucket, m.source, m.mag_std, m.on_skin_any, m.bpm, m.n,
               CASE WHEN p.status = 'withdrawn' THEN 'withdrawn'
                    WHEN p.stopped_at IS NOT NULL THEN 'stopped'
                    ELSE 'valid' END AS flag
        FROM readings_1m m JOIN participants p ON p.id = m.participant_id
        WHERE p.study_id = %s
          AND NOT (COALESCE(m.mag_std, 1) < 0.006 AND NOT COALESCE(m.on_skin_any, false))
        ORDER BY p.label, m.bucket, m.source"""
    cols = ["label", "group", "bucket", "source", "mag_std", "on_skin_any", "bpm", "n", "flag"]
    return _csv_response("export.csv", cols, sql, (study_id,), cols)
