-- Cohort schema. Idempotent: safe to re-run via `python init_db.py`.
-- Statements are split on ";" + newline by init_db.py (continuous aggregates
-- cannot run inside a transaction block), so keep one statement per ";".

CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE IF NOT EXISTS studies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  join_code text UNIQUE NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  target_n int NOT NULL,
  owner_sub text NOT NULL,
  protocol_text text,
  planned_analysis text,                   -- from protocol, fed to explanation prompt
  replay_until timestamptz,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE studies ADD COLUMN IF NOT EXISTS replay_until timestamptz;

CREATE TABLE IF NOT EXISTS assumptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  study_id uuid REFERENCES studies(id) ON DELETE CASCADE,
  text text NOT NULL,
  source_quote text,
  source_quote_origin text,
  why text,                                -- Gemini's reason (esp. for implied assumptions)
  check_type text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'proposed', -- proposed | approved | rejected
  state text NOT NULL DEFAULT 'ok',        -- ok | warning | broken
  state_since timestamptz DEFAULT now()
);

ALTER TABLE assumptions ADD COLUMN IF NOT EXISTS source_quote_origin text;

CREATE TABLE IF NOT EXISTS participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  study_id uuid REFERENCES studies(id) ON DELETE CASCADE,
  label text NOT NULL,
  study_group text NOT NULL,               -- 'A' | 'B'
  device_token text UNIQUE NOT NULL,
  consented_at timestamptz,
  status text NOT NULL DEFAULT 'active',   -- active | withdrawn
  is_seeded boolean DEFAULT false,
  stopped_at timestamptz,                  -- set by demo inject; counts as dropped out
  stop_reason text
);

CREATE TABLE IF NOT EXISTS readings (
  time timestamptz NOT NULL,
  participant_id uuid NOT NULL,
  source text NOT NULL,                    -- 'phone' | 'band'
  n int,
  mag_mean real,
  mag_std real,
  ir_mean real,
  on_skin boolean,
  bpm real,
  activity int
);

-- Actigraph rows: source = 'actigraph', activity = activity count, on_skin = on-wrist.
ALTER TABLE readings ADD COLUMN IF NOT EXISTS activity int;

SELECT create_hypertable('readings', by_range('time'), if_not_exists => TRUE);

CREATE INDEX IF NOT EXISTS readings_participant_time_idx ON readings (participant_id, time DESC);

CREATE MATERIALIZED VIEW IF NOT EXISTS readings_1m WITH (timescaledb.continuous) AS
SELECT time_bucket('1 minute', time) AS bucket, participant_id, source,
       avg(mag_std) AS mag_std, bool_or(on_skin) AS on_skin_any,
       avg(bpm) AS bpm, count(*) AS n
FROM readings
GROUP BY bucket, participant_id, source
WITH NO DATA;

SELECT add_continuous_aggregate_policy('readings_1m',
  start_offset => INTERVAL '2 hours', end_offset => INTERVAL '1 minute',
  schedule_interval => INTERVAL '1 minute', if_not_exists => TRUE);

CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY,
  time timestamptz NOT NULL DEFAULT now(),
  study_id uuid NOT NULL,
  assumption_id uuid,
  participant_id uuid,
  kind text NOT NULL,
  severity text NOT NULL,                  -- info | warning | broken
  detail jsonb NOT NULL,
  explanation text,
  explained_by text
);

ALTER TABLE events ADD COLUMN IF NOT EXISTS explained_by text;

CREATE INDEX IF NOT EXISTS events_study_id_idx ON events (study_id, id);

-- Last known state per (assumption, participant). participant_id NULL = study-level.
-- The worker diffs against this table and writes an events row only on change.
CREATE TABLE IF NOT EXISTS check_states (
  id bigserial PRIMARY KEY,
  assumption_id uuid NOT NULL REFERENCES assumptions(id) ON DELETE CASCADE,
  participant_id uuid,
  state text NOT NULL,
  since timestamptz NOT NULL DEFAULT now(),
  detail jsonb NOT NULL DEFAULT '{}'
);

CREATE UNIQUE INDEX IF NOT EXISTS check_states_key
  ON check_states (assumption_id, COALESCE(participant_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE TABLE IF NOT EXISTS checkins (
  id bigserial PRIMARY KEY,
  participant_id uuid NOT NULL,
  asked_at timestamptz DEFAULT now(),
  trigger text,                            -- 'still_60s' | 'band_off'
  question text NOT NULL,
  answer text,
  answered_at timestamptz
);

CREATE TABLE IF NOT EXISTS deviations (
  id bigserial PRIMARY KEY,
  study_id uuid NOT NULL,
  event_id bigint REFERENCES events(id),
  noted_by text,
  action_taken text,
  created_at timestamptz DEFAULT now()
);
