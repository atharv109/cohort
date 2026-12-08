"""seed/inject tests. Generator tests are pure; DB tests skip if the DB is unreachable."""
import uuid
from collections import defaultdict
from datetime import datetime, timezone

import psycopg
import pytest

import seed
from config import settings

NOW = datetime(2026, 10, 24, 15, 37, 12, tzinfo=timezone.utc)
PIDS = [uuid.UUID(int=i + 1) for i in range(30)]


@pytest.fixture(scope="module")
def rows():
    return list(seed.generate_readings(PIDS, NOW))


def test_row_count_and_shape(rows):
    assert len(rows) == 30 * 7 * 1440
    per = defaultdict(int)
    for r in rows:
        per[r[1]] += 1
    assert set(per.values()) == {7 * 1440}
    t, _pid, source, n, *_ = rows[0]
    assert t.tzinfo is not None and source == "phone" and 50 <= n <= 60


def test_deterministic():
    a = list(seed.generate_readings(PIDS[:4], NOW))
    b = list(seed.generate_readings(PIDS[:4], NOW))
    assert a == b


def test_ends_at_now_minute(rows):
    assert max(r[0] for r in rows) == NOW.replace(second=0)


def _long_still_daytime_participants(rows):
    longest, run = defaultdict(int), defaultdict(int)
    for t, pid, _s, _n, _m, std, *_ in rows:
        if 8 <= t.hour < 23 and std < 0.006:
            run[pid] += 1
            longest[pid] = max(longest[pid], run[pid])
        else:
            run[pid] = 0
    return {p for p, v in longest.items() if v >= 300}


def test_night_still_day_active(rows):
    nonwear = set(seed.plan_nonwear(PIDS, NOW))
    night = [r[5] for r in rows if r[0].hour >= 23 or r[0].hour < 8]
    day_worn = [r[5] for r in rows if 8 <= r[0].hour < 23 and r[1] not in nonwear]
    assert sum(s < 0.006 for s in night) / len(night) > 0.9
    assert sum(s >= 0.006 for s in day_worn) / len(day_worn) > 0.9


def test_exactly_three_nonwear_none_in_final_24h(rows):
    plan = seed.plan_nonwear(PIDS, NOW)
    assert len(plan) == 3
    assert _long_still_daytime_participants(rows) == set(plan)
    cutoff = NOW.replace(second=0).timestamp() - 24 * 3600
    for _start, end in plan.values():
        assert end.timestamp() < cutoff
    final = [r for r in rows if r[0].timestamp() >= cutoff and 8 <= r[0].hour < 23]
    for pid in plan:
        vals = [r[5] for r in final if r[1] == pid]
        assert sum(s >= 0.006 for s in vals) / len(vals) > 0.9


def test_assumption_definitions():
    assert len(seed.ASSUMPTIONS) == 8
    assert len({a[1] for a in seed.ASSUMPTIONS}) == 8


# ---------------------------------------------------------------- DB tests

@pytest.fixture
def dbconn():
    try:
        c = psycopg.connect(settings.database_url, autocommit=True, connect_timeout=3)
        c.execute("SELECT 1 FROM studies LIMIT 1")
    except Exception as e:  # unreachable DB or schema missing
        pytest.skip(f"database unavailable: {e}")
    code = "T" + uuid.uuid4().hex[:7].upper()
    yield c, code
    with c.cursor() as cur:
        seed.reset_demo(cur, code)
    c.execute("CALL refresh_continuous_aggregate('readings_1m', NULL, NULL)")
    c.close()


def _count(c, sql, *a):
    return c.execute(sql, a).fetchone()[0]


def test_seed_end_to_end_and_idempotent_reset(dbconn):
    c, code = dbconn
    sid = seed.seed(reset=True, join_code=code, now=NOW)["study_id"]
    assert _count(c, "SELECT count(*) FROM participants WHERE study_id=%s AND is_seeded", sid) == 30
    assert _count(c, "SELECT count(*) FROM assumptions WHERE study_id=%s AND status='approved'", sid) == 8
    assert _count(c, "SELECT count(*) FROM readings r JOIN participants p ON p.id=r.participant_id "
                     "WHERE p.study_id=%s", sid) == 30 * 7 * 1440
    assert _count(c, "SELECT count(*) FROM readings_1m m JOIN participants p ON p.id=m.participant_id "
                     "WHERE p.study_id=%s", sid) == 30 * 7 * 1440
    sid2 = seed.seed(reset=True, join_code=code, now=NOW)["study_id"]
    assert sid2 != sid
    assert _count(c, "SELECT count(*) FROM studies WHERE join_code=%s", code) == 1
    assert _count(c, "SELECT count(*) FROM participants WHERE study_id=%s", sid) == 0


def test_inject_round_trip(dbconn):
    import inject
    from db import close_pool
    c, code = dbconn
    sid = seed.seed(reset=True, join_code=code, now=NOW)["study_id"]
    try:
        assert inject.inject(sid, "dropout_spike") == {"stopped": 6}
        assert _count(c, "SELECT count(*) FROM participants WHERE study_id=%s AND study_group='B' "
                         "AND stop_reason='demo_inject' AND stopped_at IS NOT NULL", sid) == 6
        assert inject.inject(sid, "reset") == {"restored": 6}
        assert inject.inject(sid, "dropout_spike", "A") == {"stopped": 6}
        assert inject.reset_inject(sid) == {"restored": 6}
        assert _count(c, "SELECT count(*) FROM participants WHERE study_id=%s "
                         "AND stopped_at IS NOT NULL", sid) == 0
        with pytest.raises(ValueError):
            inject.inject(sid, "nope")
        with pytest.raises(ValueError):
            inject.inject(sid, "dropout_spike", "C")
    finally:
        close_pool()
