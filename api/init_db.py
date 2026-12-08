"""Apply schema.sql statement by statement in autocommit mode.

Continuous aggregates cannot be created inside a transaction block, so we
cannot send the file as one multi-statement query.
"""
import re
from pathlib import Path

import psycopg

from config import settings


def statements(sql: str) -> list[str]:
    no_comments = re.sub(r"--[^\n]*", "", sql)
    return [s.strip() for s in re.split(r";\s*\n", no_comments + "\n") if s.strip()]


def main() -> None:
    sql = (Path(__file__).parent / "schema.sql").read_text(encoding="utf-8")
    with psycopg.connect(settings.database_url, autocommit=True) as c:
        for stmt in statements(sql):
            c.execute(stmt)
    print("schema applied")


if __name__ == "__main__":
    main()
