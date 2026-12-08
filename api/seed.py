"""Demo seeder: `python seed.py` / `python seed.py --reset`.

Creates the "Sleep & Activity Pilot" study (join code DEMO01) with 8 approved
assumptions, 30 seeded participants and 7 days of per-minute phone readings.
"""
import argparse
import os
import random
import secrets
from datetime import datetime, timedelta, timezone

import psycopg
from psycopg.types.json import Jsonb

from config import settings

DEMO_JOIN_CODE = "DEMO01"
STUDY_NAME = "Sleep & Activity Pilot"
N_PARTICIPANTS = 30
N_DAYS = 7
MINUTES_PER_DAY = 1440
N_NONWEAR = 3
PLANNED_ANALYSIS = (
    "Independent-samples t-test comparing group A and group B on mean daily activity, "
    "requiring at least 12 completers per group."
)

# Mirrors checks.DEFAULT_PARAMS (hard-coded: seed.py does not import checks.py).
ASSUMPTIONS = [
    ("Participants wear the band with good skin contact", "band_contact", {"min_seconds": 5}),
    ("Participants are not sitting completely still for a full minute while the phone is worn",
     "non_wear_motion", {"threshold": 0.006, "window_s": 60, "min_coverage": 0.8}),
    ("Devices stream data without gaps", "data_gap", {"max_gap_s": 30}),
    ("Devices sample at about 50 Hz", "sampling_rate", {"expected_hz": 50, "tolerance": 0.25}),
    ("Participants wear the device at least 10 hours a day", "wear_time", {"min_hours": 10}),
    ("Groups A and B stay balanced in size and compliance", "group_balance",
     {"max_gap_points": 20, "ratio_min": 0.67, "ratio_max": 1.5}),
    ("Enough participants will complete the study to reach the target sample", "dropout_projection",
     {"target_n": 26}),
    ("Each group keeps enough completers for the planned t-test", "test_validity",
     {"min_n_per_group": 12}),
]


def _is_night(ts: datetime) -> bool:
    return ts.hour >= 23 or ts.hour < 8


def plan_nonwear(participant_ids, now, seed=42):
    """Pick N_NONWEAR participants and a daytime (08:00-22:00 UTC) stretch for each.

    Stretches end before the final 24 h. Returns {participant_id: (start, end)}.
    """
    rng = random.Random(f"nonwear-{seed}")
    end = now.astimezone(timezone.utc).replace(second=0, microsecond=0)
    first = end - timedelta(minutes=N_DAYS * MINUTES_PER_DAY - 1)
    final_start = end - timedelta(minutes=MINUTES_PER_DAY - 1)
    days, d = [], first.replace(hour=0, minute=0)
    while d <= end:
        s, e = d + timedelta(hours=8), d + timedelta(hours=22)
        if s >= first and e < final_start:
            days.append((s, e))
        d += timedelta(days=1)
    chosen = rng.sample(list(participant_ids), N_NONWEAR)
    return {pid: rng.choice(days) for pid in chosen}


def generate_readings(participant_ids, now, seed=42):
    """Pure, deterministic generator of reading rows.

    Yields (time, participant_id, source, n, mag_mean, mag_std, ir_mean, on_skin, bpm),
    one phone row per minute per participant for N_DAYS days ending at `now`.
    """
    rng = random.Random(seed)
    end = now.astimezone(timezone.utc).replace(second=0, microsecond=0)
    start = end - timedelta(minutes=N_DAYS * MINUTES_PER_DAY - 1)
    nonwear = plan_nonwear(participant_ids, end, seed)
    for pid in participant_ids:
        stretch = nonwear.get(pid)
        for i in range(N_DAYS * MINUTES_PER_DAY):
            ts = start + timedelta(minutes=i)
            if stretch and stretch[0] <= ts <= stretch[1]:
                std = abs(rng.gauss(0.0015, 0.0008))  # device lying on a table
            elif _is_night(ts):
                if rng.random() < 0.03:
                    std = 0.01 + rng.random() * 0.01
                else:
                    std = 0.002 + abs(rng.gauss(0, 0.0013))
            else:
                std = 0.003 if rng.random() < 0.02 else 0.008 + abs(rng.gauss(0, 0.012))
            std = min(max(std, 0.0), 0.2)
            yield (ts, pid, "phone", rng.randint(50, 60), round(1.0 + rng.gauss(0, 0.01), 4),
                   round(std, 5), None, None, None)


def reset_demo(cur, join_code=DEMO_JOIN_CODE):
    """Delete any prior study with this join code plus the rows without FKs."""
    cur.execute("SELECT id FROM studies WHERE join_code = %s", (join_code,))
    study_ids = [r[0] for r in cur.fetchall()]
    for sid in study_ids:
        cur.execute("SELECT id FROM participants WHERE study_id = %s", (sid,))
        pids = [r[0] for r in cur.fetchall()]
        cur.execute("DELETE FROM readings WHERE participant_id = ANY(%s)", (pids,))
        cur.execute("DELETE FROM checkins WHERE participant_id = ANY(%s)", (pids,))
        cur.execute("DELETE FROM deviations WHERE study_id = %s", (sid,))
        cur.execute("DELETE FROM events WHERE study_id = %s", (sid,))
        cur.execute("DELETE FROM check_states WHERE assumption_id IN "
                    "(SELECT id FROM assumptions WHERE study_id = %s)", (sid,))
        cur.execute("DELETE FROM studies WHERE id = %s", (sid,))
    return len(study_ids)


def seed(reset=False, join_code=DEMO_JOIN_CODE, now=None, owner_sub=None):
    """Create the demo study. Returns a summary dict."""
    now = now or datetime.now(timezone.utc)
    owner_sub = owner_sub or os.getenv("SEED_OWNER_SUB", "dev-user")
    today = now.date()
    with psycopg.connect(settings.database_url) as c:
        with c.cursor() as cur:
            if reset:
                reset_demo(cur, join_code)
            cur.execute(
                "INSERT INTO studies (name, join_code, start_date, end_date, target_n, owner_sub, "
                "planned_analysis) VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id",
                (STUDY_NAME, join_code, today - timedelta(days=7), today + timedelta(days=7),
                 26, owner_sub, PLANNED_ANALYSIS),
            )
            study_id = cur.fetchone()[0]
            for text, check_type, params in ASSUMPTIONS:
                cur.execute(
                    "INSERT INTO assumptions (study_id, text, check_type, params, status) "
                    "VALUES (%s,%s,%s,%s,'approved')",
                    (study_id, text, check_type, Jsonb(params)),
                )
            pids = []
            for i in range(N_PARTICIPANTS):
                cur.execute(
                    "INSERT INTO participants (study_id, label, study_group, device_token, "
                    "consented_at, is_seeded) VALUES (%s,%s,%s,%s,%s,true) RETURNING id",
                    (study_id, f"P{i + 1:02d}", "A" if i < N_PARTICIPANTS // 2 else "B",
                     secrets.token_urlsafe(24), now),
                )
                pids.append(cur.fetchone()[0])
            n_rows = 0
            with cur.copy("COPY readings (time, participant_id, source, n, mag_mean, mag_std, "
                          "ir_mean, on_skin, bpm) FROM STDIN") as copy:
                for row in generate_readings(pids, now):
                    copy.write_row(row)
                    n_rows += 1
        c.commit()
    with psycopg.connect(settings.database_url, autocommit=True) as c:
        c.execute("CALL refresh_continuous_aggregate('readings_1m', NULL, NULL)")
    return {"study_id": study_id, "join_code": join_code, "participants": len(pids),
            "assumptions": len(ASSUMPTIONS), "readings": n_rows}


def main():
    ap = argparse.ArgumentParser(description="Seed the Cohort demo study.")
    ap.add_argument("--reset", action="store_true", help="remove the previous DEMO01 study first")
    args = ap.parse_args()
    s = seed(reset=args.reset)
    print(f"study id:  {s['study_id']}")
    print(f"join code: {s['join_code']}")
    print(f"seeded {s['participants']} participants, {s['assumptions']} approved assumptions, "
          f"{s['readings']} readings")


if __name__ == "__main__":
    main()
