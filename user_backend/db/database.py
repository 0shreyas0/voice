"""User-side Postgres + Redis access. The only place connections are created.

Usage:
    from user_backend.db.database import get_conn, get_redis
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = %s", (user_id,)).fetchone()  # dict row
"""
import atexit
from contextlib import contextmanager
from pathlib import Path

import redis
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from user_backend.config import get_settings

SCHEMA_PATH = Path(__file__).resolve().parent / "schema.sql"

_pool: ConnectionPool | None = None
_redis: redis.Redis | None = None


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            get_settings().database_url,
            min_size=1,
            max_size=10,
            kwargs={"row_factory": dict_row},
            open=True,
        )
    return _pool


@contextmanager
def get_conn():
    """Yield a pooled connection. Commits on success, rolls back on exception."""
    with get_pool().connection() as conn:
        yield conn


def get_redis() -> redis.Redis:
    global _redis
    if _redis is None:
        _redis = redis.Redis.from_url(
            get_settings().redis_url, decode_responses=True, socket_timeout=3, socket_connect_timeout=3
        )
    return _redis


def apply_schema() -> None:
    with get_conn() as conn:
        conn.execute(SCHEMA_PATH.read_text(encoding="utf-8"))


def close() -> None:
    global _pool, _redis
    if _pool is not None:
        _pool.close()
        _pool = None
    if _redis is not None:
        _redis.close()
        _redis = None


# Close the pool before interpreter shutdown (psycopg_pool warns on 3.14 otherwise).
atexit.register(close)
