# Cohort

Studies discover broken data months too late. Cohort reads a study protocol, turns every assumption the study
depends on into a live check, and alerts the researcher the moment one breaks.

Built at HackPSU Fall 2026. Wearable or phone-sensor study, from setup to clean dataset.

## Backend quick start

```bash
cp .env.example .env                      # fill in keys; AUTH_DISABLED=true is for local dev only
docker compose -f docker-compose.dev.yml up -d   # local TimescaleDB on :5433
python -m venv .venv && .venv/Scripts/pip install -r api/requirements.txt   # Windows; use .venv/bin on Linux/macOS
cd api
python init_db.py                         # apply schema.sql
python seed.py --reset                    # demo study DEMO01: 30 people, 7 days, ~300k readings
uvicorn main:app --port 8000              # API
python worker.py                          # check worker (second terminal)
python -m pytest tests -q
```

With no `GEMINI_API_KEY`, Gemini calls fall back to canned output so everything still runs.

## Frontend quick start

```bash
cd web
npm install
npm run dev            # http://localhost:3000, expects the API on http://127.0.0.1:8000
```

`web/.env.local` (gitignored) for local dev:

```
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
NEXT_PUBLIC_AUTH_DISABLED=true     # skip login; must match AUTH_DISABLED=true on the API
APP_BASE_URL=http://localhost:3000
```

For real login set `NEXT_PUBLIC_AUTH_DISABLED=false` plus `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`,
`AUTH0_CLIENT_SECRET`, `AUTH0_SECRET` (`openssl rand -hex 32`), `AUTH0_AUDIENCE=https://cohort-api` and
`APP_BASE_URL`. Pages: `/` landing, `/dashboard`, `/study/new`, `/join/<code>` (QR target), `/p` (participant
streaming). Design record: [web/DESIGN.md](web/DESIGN.md).

## How it fits together

- `api/checks.py` — eight pure check functions (band contact, non-wear motion, data gap, sampling rate,
  wear time, group balance, dropout projection, test validity).
- `api/worker.py` — every 5 s runs the checks, diffs against `check_states`, writes an `events` row only on
  state change, and asks Gemini to explain new `broken` events.
- `api/main.py` — FastAPI routes: studies, protocol upload, join/consent, ingest, check-ins, exports.
- `api/gemini.py` — protocol to assumptions, alert explanations, participant check-in questions.
- `api/auth.py` — Auth0 JWT verification with `researcher` and `staff` roles; participants use a device token.
- `api/seed.py`, `api/inject.py` — demo data and the "dropout spike" button.
- Tiger Data: `readings` is a hypertable; `readings_1m` is a continuous aggregate that powers the charts.

Interface details: [docs/backend-contract.md](docs/backend-contract.md).

## Deploy (one Vultr VM)

Set `DATABASE_URL` (Tiger Cloud), `GEMINI_API_KEY`, `AUTH0_*`, `SITE_HOST` in `.env`, then
`docker compose up -d --build`. Caddy terminates HTTPS and strips `/api` before the API.

## Ethics

No names are stored. Participants see a consent screen, can read only their own data, and can withdraw at any
time. Heart rate from the band is not medical-grade.
