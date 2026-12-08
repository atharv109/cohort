"""Buxton actigraphy demo: `python seed_actigraphy.py --reset`."""
import argparse
import os
import random
import secrets
from datetime import datetime, timedelta, timezone

import psycopg
from psycopg.types.json import Jsonb

from config import settings
from seed import reset_demo

DEMO_JOIN_CODE = "BUX01"
STUDY_NAME = "Sleep Health Pilot (Buxton protocol)"
N_PARTICIPANTS = 20
N_DAYS = 3
EPOCHS_PER_DAY = 2880
EPOCH_SECONDS = 30
RANDOM_SEED = "buxton-actigraphy-2022"
PLANNED_ANALYSIS = (
    "Multilevel model comparing nightly sleep duration between Group A and Group B, using participants with at least 5 valid days of actigraphy."
)
# Methods, Actigraphy-Measured Sleep, PDF page 3. Line wraps/hyphenation normalized.
SOURCE_QUOTE = (
    "No sleep intervals were set on days invalidated by participant removal of the watch "
    "for ≥ 4 h, removal for ≥ 60 min within 10 min of the start or end of the nighttime "
    "sleep interval, or battery/device malfunction."
)
ASSUMPTION_TEXT = "Participants accumulate enough valid days for the protocol"
# Mirrors checks.DEFAULT_PARAMS; intentionally hard-coded like seed.py.
PARAMS = {
    "protocol_days": 7, "min_valid_days": 5, "day_cut_hour": 12,
    "max_offwrist_min": 240, "edge_offwrist_min": 60, "edge_window_min": 10,
    "malfunction_const_min": 60, "wake_count": 10, "quiet_epochs": 5, "min_sleep_h": 3,
}


def first_noon(now):
    return now.astimezone(timezone.utc).replace(
        hour=12, minute=0, second=0, microsecond=0) - timedelta(days=N_DAYS)


def generate_readings(participant_ids, now):
    """Three noon-to-noon days of 30-s epochs, then one fourth-day noon marker."""
    rng = random.Random(RANDOM_SEED)
    start = first_noon(now)
    for number, pid in enumerate(participant_ids, start=1):
        for i in range(N_DAYS * EPOCHS_PER_DAY):
            ts = start + timedelta(seconds=i * EPOCH_SECONDS)
            day = i // EPOCHS_PER_DAY
            minute = ts.hour * 60 + ts.minute
            night = minute >= 22 * 60 + 30 or minute < 6 * 60 + 30
            activity = rng.randint(0, 8) if night else rng.randint(11, 200)
            on_wrist = True
            if number == 4 and day in (1, 2) and 12 * 60 <= minute < 17 * 60:
                on_wrist = False
            if number == 9 and day == 0 and 22 * 60 + 25 <= minute < 23 * 60 + 40:
                on_wrist = False
            if number == 13 and day == 2 and 14 * 60 <= minute < 17 * 60:
                activity = 37
            if number == 17:
                on_wrist = False
            yield (ts, pid, "actigraph", None, None, None, None, on_wrist, None, activity)
        yield (start + timedelta(days=N_DAYS), pid, "actigraph",
               None, None, None, None, number != 17, None, 0)


def seed(reset=False, join_code=DEMO_JOIN_CODE, now=None, owner_sub=None):
    """Create the BUX01 study and return its summary."""
    now = now or datetime.now(timezone.utc)
    owner_sub = owner_sub or os.getenv("SEED_OWNER_SUB", "dev-user")
    start = first_noon(now)
    with psycopg.connect(settings.database_url) as c:
        with c.cursor() as cur:
            if reset:
                reset_demo(cur, join_code)
            cur.execute(
                "INSERT INTO studies (name, join_code, start_date, end_date, target_n, owner_sub, "
                "planned_analysis) VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id",
                (STUDY_NAME, join_code, start.date(), (start + timedelta(days=7)).date(),
                 16, owner_sub, PLANNED_ANALYSIS),
            )
            study_id = cur.fetchone()[0]
            cur.execute(
                "INSERT INTO assumptions (study_id, text, check_type, params, source_quote, status) "
                "VALUES (%s,%s,'valid_days',%s,%s,'approved')",
                (study_id, ASSUMPTION_TEXT, Jsonb(PARAMS), SOURCE_QUOTE),
            )
            cur.execute(
                "INSERT INTO assumptions (study_id, text, check_type, params, source_quote, why, status) "
                "VALUES (%s,%s,'test_validity',%s,NULL,%s,'approved')",
                (study_id, "Each group keeps enough projected completers for the planned test",
                 Jsonb({"target_n": 16, "min_n_per_group": 7}),
                 "Implied: the planned multilevel model needs a minimum number of participants per group."),
            )
            pids = []
            for i in range(N_PARTICIPANTS):
                cur.execute(
                    "INSERT INTO participants (study_id, label, study_group, device_token, "
                    "consented_at, is_seeded) VALUES (%s,%s,%s,%s,%s,true) RETURNING id",
                    (study_id, f"P{i + 1:02d}", "A" if i < N_PARTICIPANTS // 2 else "B",
                     secrets.token_urlsafe(24), start),
                )
                pids.append(cur.fetchone()[0])
            n_rows = 0
            with cur.copy("COPY readings (time, participant_id, source, n, mag_mean, mag_std, "
                          "ir_mean, on_skin, bpm, activity) FROM STDIN") as copy:
                for row in generate_readings(pids, now):
                    copy.write_row(row)
                    n_rows += 1
        c.commit()
    return {"study_id": study_id, "join_code": join_code, "participants": len(pids),
            "assumptions": 2, "readings": n_rows}


def main():
    ap = argparse.ArgumentParser(description="Seed the Buxton actigraphy study.")
    ap.add_argument("--reset", action="store_true", help="remove the previous BUX01 study first")
    args = ap.parse_args()
    s = seed(reset=args.reset)
    print(f"study id:  {s['study_id']}")
    print(f"join code: {s['join_code']}")
    print(f"seeded {s['participants']} participants, {s['assumptions']} approved assumptions, "
          f"{s['readings']} readings")
    print(f"source_quote: {SOURCE_QUOTE}")


if __name__ == "__main__":
    main()
