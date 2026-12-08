"""Connection pool + tiny query helpers. Sync psycopg 3, dict rows, raw SQL."""
from contextlib import contextmanager

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from config import settings

_pool: ConnectionPool | None = None


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            settings.database_url,
            min_size=1,
            max_size=10,
            kwargs={"row_factory": dict_row},
            open=True,
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def conn():
    """Transaction scope: commits on success, rolls back on exception."""
    with get_pool().connection() as c:
        yield c


def fetch_all(sql: str, params=None) -> list[dict]:
    with conn() as c:
        return c.execute(sql, params).fetchall()


def fetch_one(sql: str, params=None) -> dict | None:
    with conn() as c:
        return c.execute(sql, params).fetchone()


def execute(sql: str, params=None) -> int:
    with conn() as c:
        return c.execute(sql, params).rowcount


def json(value) -> Jsonb:
    """Wrap a dict/list for a jsonb parameter."""
    return Jsonb(value)
