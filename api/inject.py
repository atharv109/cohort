"""Demo failure injection. Does not import from routes."""
from db import conn

REASON = "demo_inject"
N_STOPPED = 6


def reset_inject(study_id) -> dict:
    with conn() as c:
        n = c.execute(
            "UPDATE participants SET stopped_at = NULL, stop_reason = NULL "
            "WHERE study_id = %s AND stop_reason = %s",
            (study_id, REASON),
        ).rowcount
    return {"restored": n}


def inject(study_id, kind, group=None) -> dict:
    if kind == "reset":
        return reset_inject(study_id)
    if kind != "dropout_spike":
        raise ValueError(f"unknown inject kind: {kind!r}")
    group = group or "B"
    if group not in ("A", "B"):
        raise ValueError(f"unknown group: {group!r}")
    with conn() as c:
        n = c.execute(
            "UPDATE participants SET stopped_at = now(), stop_reason = %s WHERE id IN ("
            " SELECT id FROM participants WHERE study_id = %s AND study_group = %s"
            " AND is_seeded AND stopped_at IS NULL ORDER BY label LIMIT %s)",
            (REASON, study_id, group, N_STOPPED),
        ).rowcount
    return {"stopped": n}
