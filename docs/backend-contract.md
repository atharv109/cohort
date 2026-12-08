# Cohort backend contract

Source of truth for parallel work. Python 3.11+ (dev box runs 3.12), sync psycopg 3, raw SQL,
dict rows. All modules live flat in `api/` (imports like `from db import fetch_all`).
Already written: `config.py`, `db.py`, `init_db.py`, `schema.sql`, `requirements.txt`.
Read `schema.sql` before writing any SQL. Do NOT edit those files; if you need a schema
change, say so in your report instead.

Dev DB: `docker compose -f docker-compose.dev.yml up -d` (port 5433, `.env` -> `DATABASE_URL`).
Python: use `../.venv/Scripts/python.exe` (repo venv, deps installed).
Tests run from `api/`: `python -m pytest tests -q`. Pure-function tests need no DB.
DB tests must use the real local Timescale and clean up what they create (unique study per test),
and must `pytest.skip` cleanly if the DB is unreachable.

## State vocabulary
`ok | warning | broken`.
- Participant-level checks return only `ok | warning`. A failing participant check is `warning`.
- Study-level checks return `ok | warning | broken`.

## checks.py (pure, no DB, no clock reads: `now` is passed in)

All return `tuple[str, dict]` = `(state, detail)`. `detail` is JSON-serialisable, always
includes `"applicable": bool` (False means "nothing to evaluate", state is `ok`).
`params` is the assumption's params dict; every function applies the default shown if a key is missing.
Time args are tz-aware `datetime` (UTC).

```python
def band_contact(readings, params, now)
# readings: list[{"time": dt, "on_skin": bool}] band readings, any order, last ~60 s.
# params: min_seconds=5. Empty list -> ok, applicable False.
# warning if the newest run of consecutive on_skin==False readings spans >= min_seconds
# (from first off-reading in the run to `now` if the latest reading is off). detail: off_since, seconds_off.

def non_wear_motion(readings, params, now)
# readings: list[{"time": dt, "mag_std": float}] phone readings in the last window_s.
# params: threshold=0.006, window_s=60, min_coverage=0.8.
# warning iff coverage (len / window_s) >= min_coverage AND earliest reading <= now - window_s + 5s
# AND every mag_std < threshold. Else ok. detail: still_since, max_std, n_readings.

def data_gap(last_reading_time, status, params, now)
# last_reading_time: dt | None. params: max_gap_s=30.
# status != "active" -> ok, applicable False. None -> ok, applicable False (never streamed).
# warning if (now - last) >= max_gap_s. detail: last_seen, gap_s.

def sampling_rate(n_values, params, now)
# n_values: list[float] recent `n` (samples per summary). params: expected_hz=50, tolerance=0.25.
# empty -> ok, applicable False. warning if mean outside expected*(1±tolerance). detail: mean_n, expected.

def wear_time(valid_minutes, minutes_elapsed, params, now)
# valid_minutes: int valid wear minutes today; minutes_elapsed: float minutes since 00:00 UTC today.
# params: min_hours=10. required = min_hours*60 * (minutes_elapsed/1440).
# ok if valid_minutes >= required (or required < 1); else warning. detail: valid_minutes, required_minutes.

def group_balance(groups, params, now)
# groups: {"A": {"enrolled": int, "active": int, "compliant": int}, "B": {...}}
# params: max_gap_points=20, ratio_min=0.67, ratio_max=1.5.
# share = compliant/enrolled per group (0 if enrolled 0). broken if |shareA-shareB|*100 > max_gap_points
# OR active_A/active_B (when both > 0) outside [ratio_min, ratio_max] OR exactly one group has 0 active
# and the other >0. Else ok. detail: shares, active counts, reason.

def dropout_projection(enrolled, active_now, days_elapsed, days_total, params, now)
# params: target_n (int, required). loss_rate = (enrolled - active_now)/max(days_elapsed, 1).
# projected = max(active_now - loss_rate * (days_total - days_elapsed), 0).
# broken if projected < target_n; warning if projected < target_n*1.1; else ok.
# detail: projected_completers, target_n, loss_per_day.

def test_validity(per_group_enrolled, per_group_active, days_elapsed, days_total, params, now)
# per_group_*: {"A": int, "B": int}. params: min_n_per_group=12. Same linear projection per group.
# broken if min(projected_A, projected_B) < min_n_per_group; warning if < min*1.1; else ok.
# detail: projected_A, projected_B, min_n_per_group, threatened_group.
```

`CHECK_TYPES = ["band_contact","non_wear_motion","data_gap","sampling_rate","wear_time","group_balance","dropout_projection","test_validity"]`
and `PARTICIPANT_LEVEL = {first five}`, `STUDY_LEVEL = {last three}` are exported by `checks.py`.
`DEFAULT_PARAMS: dict[str, dict]` exports the defaults above (used by gemini fallback and seed).

Demo arithmetic that must hold (add as tests): 30 enrolled, 15/15, all active+compliant, day 7 of 14, target_n 26,
min_n_per_group 12 -> all ok. After 6 of group B stop: group_balance broken, dropout_projection broken
(projected 18), test_validity broken (B projects to 3).

## gemini.py

```python
def extract_assumptions(protocol_text: str) -> list[dict]
# [{"text","source_quote"|None,"why","check_type","params":{}}]. check_type in CHECK_TYPES or "manual".
def extract_planned_analysis(protocol_text: str) -> str      # one sentence, "" if none
def explain_event(assumption_text: str, detail: dict, planned_analysis: str) -> str   # 3 sentences, no markdown
def checkin_question(trigger: str) -> str      # <=15 words; cached per trigger (process-level dict)
def pdf_to_text(data: bytes) -> str            # pypdf
```
Uses `google-genai` with JSON output (spec section 7 prompts). If `GEMINI_API_KEY` is empty or a call
raises, fall back to deterministic stubs (canned assumptions covering all 8 check types with DEFAULT_PARAMS;
templated explanation built from `detail`; fixed question per trigger) and log a warning. Never raise to callers.
Also writes `api/sample_protocol.md` (1-page sleep/activity study, 30 participants, 2 groups, 7 days,
wear >= 10 h/day, 50 Hz, t-test needing 12 per group).

## auth.py

```python
def current_user(request) -> dict          # {"sub": str, "roles": [str]}
def require_staff(user=Depends(current_user)) -> dict       # roles contain researcher OR staff
def require_researcher(user=Depends(current_user)) -> dict  # roles contain researcher
def device(request) -> dict                # Bearer device_token -> participant row (dict), 401 if unknown
```
JWT: RS256 via JWKS at `https://{AUTH0_DOMAIN}/.well-known/jwks.json` (PyJWT `PyJWKClient`, cached),
audience `settings.auth0_audience`, issuer `https://{AUTH0_DOMAIN}/`, roles from `settings.roles_claim`.
`settings.auth_disabled` -> `{"sub": "dev-user", "roles": ["researcher"]}` with no token needed.
403 for wrong role, 401 for missing/invalid token.

## worker.py (`python worker.py`, loops every `settings.worker_interval_s`; also expose `run_once(now=None)`)

Per pass, per study, per **approved** assumption with a known check_type:
1. Fetch rows, call the pure function, diff against `check_states` (upsert; `since` changes only on state change).
2. On change write one `events` row: `kind` = check_type, `severity` = new state (recovery to ok -> `info`),
   `detail` includes the check detail plus `"label"` of the participant. Never write when unchanged.
3. Participant-level real-time checks (band_contact, non_wear_motion, data_gap, sampling_rate) run only for
   `is_seeded = false`, `status='active'`, `stopped_at IS NULL` participants. `wear_time` runs for all active
   participants; for seeded participants use a frozen clock = their latest reading time (so seeded history
   stays green as wall-clock advances). Valid wear minute = a `readings_1m` bucket with `mag_std >= 0.006`
   or `on_skin_any`. "Today" = UTC date.
4. Study-level checks use counts over all participants. Dropped out = `status='withdrawn'` OR `stopped_at IS NOT NULL`
   OR (non-seeded and no reading in 24 h); seeded ones use frozen clock. Active = not dropped out.
   Compliant = active and `wear_time` state ok and no open `data_gap` warning. days_elapsed/days_total from
   study start/end dates vs now (clamp 1..).
5. Assumption `state`: study-level = the check state. Participant-level = ok if no participant warning,
   warning if some, broken if >= 25% of live (non-seeded active) participants are in warning. Update
   `assumptions.state`/`state_since` only on change.
6. Side effects: new non_wear_motion warning -> create `checkins` row (trigger `still_60s`) unless one is
   unanswered for that participant; new band_contact warning -> trigger `band_off`. Question from
   `gemini.checkin_question`.
7. New event with severity `broken`, or a study-level `valid_days` event on any aggregate state or warning-count change
   (including recovery to `ok`, severity `info`) -> explanation generated off the loop (ThreadPoolExecutor) via
   `gemini.explain_event(...)`, then `UPDATE events SET explanation`.
   Only `valid_days` participant-level assumptions emit this additional study-level event:
   `participant_id: null`, `kind: "valid_days"`, detail
   `{state: "ok"|"warning"|"broken", n_warning: int, n_evaluated: int, below: string[]}`.
   `below` contains warned participant labels; evaluated counts applicable participant results.
   The aggregate is also stored in a `check_states` row with `participant_id = NULL`.
   `diff_results` compares that row's state and `detail.n_warning`; participant rows still only
   emit events on state changes. All valid_days details refresh every pass.
   Per-participant `valid_days` notes and alerts are formatted by code, without Gemini.
`run_once` returns `{"events_written": int}` for tests. Study with no approved assumptions: skip.

## seed.py + inject.py

`python seed.py` / `python seed.py --reset`. Creates demo study "Sleep & Activity Pilot" (owner_sub from env
`SEED_OWNER_SUB`, default `dev-user`), join code `DEMO01`, start_date today-7, end_date today+7, target_n 26,
30 participants P01..P30 (15 A, 15 B, `is_seeded=true`, `consented_at` set, random device tokens),
7 days of 1 reading per minute ending at seed time (source `phone`, `n`~55, night low / 08:00-23:00 high
motion, UTC), 3 participants with non-wear days (not the final day). Rows inserted with `COPY`; ends with
`CALL refresh_continuous_aggregate('readings_1m', NULL, NULL)` (autocommit connection). Creates the 8
assumptions already `approved` with sensible text and DEFAULT_PARAMS (`target_n` 26 in dropout_projection,
`min_n_per_group` 12, `min_hours` 10, `expected_hz` 50), `planned_analysis` set on the study.
Idempotent: `--reset` deletes the previous demo study first.
`inject.py`: `inject(study_id, kind, group=None)` and `reset_inject(study_id)`. `dropout_spike` marks 6
seeded participants of the given group `stopped_at=now(), stop_reason='demo_inject'`; reset clears them.
Neither imports from routes.

## main.py routes (FastAPI, mounted at root; Caddy strips `/api`)

### GET /studies/{id}/overview

Returns `{study, participants, assumptions, groups, day, replay_until}`.
`replay_until` is the study's nullable ISO timestamp replay clock. NULL preserves normal seeded/live behavior.
`day` is the number of completed protocol days for an approved `valid_days` assumption, or null
without one or without actigraph readings. The anchor is the UTC day-start at `day_cut_hour`
(default noon) containing the study's earliest actigraph epoch. The effective clock is
`replay_until` when set, otherwise the latest seeded participant clock (wall time for live participants).
The header uses this backend `day` and the assumption's `protocol_days` (default 7), so BUX01
initially shows Day 3 of 7. Other studies keep their calendar-date header.

Each participant row includes `valid_days`:
the latest check-state detail through an approved `valid_days` assumption belonging to that study,
or `null` when none exists. Detail is `{applicable: false}` when no epochs can be evaluated;
otherwise it contains `applicable`, `days`, `valid_so_far`, `days_completed`, `remaining`,
`projected`, `max_possible`, `min_valid_days`, `cannot_reach`, and `alert` (string or null).
Each chronological day has `{date, valid, reasons, onset, offset, offwrist_min, note}`;
`note` is a plain-code reason including measured durations, empty for valid days.
`alert` groups invalid-day reasons and protocol day numbers followed by valid-day counts and pace
or a cannot-reach sentence. Unchanged OK `valid_days` check details refresh on each worker pass.

`GET /studies/{id}/deviations.csv` exports one row per invalid day (`valid: false`) from
`valid_days` check states joined to assumptions and participants in the study. Columns are
`label, group, day, date, reason, alert_text`: participant label and study group, the 1-based
index in the detail's `days` array, the day's `date` and `note`, and the detail's `alert`
(empty when absent). Valid days and check states without days produce no rows. The endpoint
does not read or write manual deviations; the manual deviation routes are unchanged.

### POST /studies/{id}/replay/next and /replay/reset

Staff routes (researcher also passes; `AUTH_DISABLED=1` allows local use), no request body.
404 for an unknown study; 409 without an approved `valid_days` assumption or actigraph readings.
Both return `{replay_until: ISO timestamp, day: integer, events_written: integer}` after committing
the clock and running exactly one synchronous `worker.run_once(study_ids=[id])` pass.
Explanations continue to populate asynchronously through the existing Gemini executor.

`next` sets `replay_until = COALESCE(replay_until, end_of_day_1) + interval '1 day'`.
`reset` sets it to end of day 1, deletes the study's deviations before its events, deletes check
states for all of its assumptions, and resets those assumptions to `ok` with `state_since=now()`
in the same transaction. The following worker pass creates only the day-1 events/states.
The actigraph fetch retains full protocol history with an upper bound `time <= replay_until`;
seeded valid-days clocks use `min(last_reading, replay_until)`. Other check types keep their behavior.
The seed leaves `replay_until` NULL. Replay has no protocol-day clamp.

### Other routes

`GET /studies/{id}/epochs?participant={uuid}` (staff) returns
`{start, end, epochs: [{time, activity, on_skin}]}` from raw `source='actigraph'` readings,
ordered by time. Requires an approved `valid_days` assumption (409 otherwise); a participant
outside the study returns 404. `start` is the study's earliest actigraph epoch's UTC
`day_cut_hour` boundary, shared with overview/replay. `end` is `replay_until` when set,
otherwise the latest seeded actigraph clock (wall time for a live actigraph participant).
The window is `[start, end)`, excluding the next-day noon marker, so replay days show exactly
2880 epochs each when fully recorded. Missing data is not filled. With no actigraph data,
the bounds can be null and `epochs` is empty. The dashboard aggregates five-minute min/max
and mean counts, splitting at contact changes/missing epochs, and preserves off-wrist runs.
Phone `/series` parameters and its one-minute response shape remain unchanged.

Spec section 5 routes, plus: `GET /studies` (staff), `GET /studies/{id}`, `GET /studies/{id}/assumptions` (staff),
`GET /join/{code}` (public, returns `{name}`), `POST /studies/{id}/deviations` (staff) and `GET /studies/{id}/deviations`,
`GET /health`. CORS from `settings.cors_origins`. Any authenticated researcher/staff may access any study
(no per-owner checks; hackathon scope). `POST /ingest` validates the payload (pydantic), stamps `time=now()`,
rejects withdrawn participants (403), returns `{ok, checkin_pending}` where pending = any unanswered checkin.
`/studies/{id}/series` reads `readings_1m`. Exports as CSV; `export.csv` excludes minutes where a non-wear flag
applies (minute bucket with `mag_std < 0.006` and not `on_skin_any`) and adds a `flag` column.
`POST /studies/{id}/protocol` accepts multipart PDF or `text` form field; stores `protocol_text`, sets
`planned_analysis`, inserts proposed assumptions (replacing previous *proposed* ones), returns them.
`POST /join/{code}` assigns groups alternately by counting existing participants, labels `P{nn}` continuing the sequence.
`POST /studies/{id}/inject` calls `inject.py`. Use `def` (sync) route handlers.
