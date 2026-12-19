"""
db/engine.py — AP ICDS Relational Database Engine
===================================================
Connects to the file-backed SQLite database at data/lastmile.db.
Automatically builds the database if missing using db.build.
Foreign-key joins and views power cross-table analytics.
"""

import os
import sqlite3
import threading
import pandas as pd
from db.build import build, BUILD_VERSION, DB_FILE, DATA_DIR, epoch_ms_to_datetime, flag_transit_delay

_local = threading.local()
_build_lock = threading.Lock()
# Bumped on every rebuild so connections opened by any thread before the rebuild
# reconnect to the new file instead of reading the replaced one.
_db_version = 0


def _is_current(path: str) -> bool:
    """True if the database was built by the current build logic."""
    try:
        with sqlite3.connect(path) as c:
            row = c.execute("SELECT value FROM build_meta WHERE key = 'build_version'").fetchone()
        return bool(row) and row[0] == str(BUILD_VERSION)
    except sqlite3.Error:
        return False


def get_db() -> sqlite3.Connection:
    """Thread-safe connection accessor to the file-backed SQLite database."""
    conn = getattr(_local, "conn", None)
    if conn is not None and getattr(_local, "version", None) != _db_version:
        try:
            conn.close()
        except Exception:
            pass
        conn = None
    if conn is None:
        if not os.path.exists(DB_FILE) or not _is_current(DB_FILE):
            with _build_lock:
                if not os.path.exists(DB_FILE) or not _is_current(DB_FILE):
                    build(db_path=DB_FILE, verbose=False)
        conn = sqlite3.connect(DB_FILE, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        _local.conn = conn
        _local.version = _db_version
    return _local.conn


def query(sql: str, params: tuple = ()) -> list[dict]:
    """Execute a SELECT query and return list of dicts."""
    conn = get_db()
    cursor = conn.execute(sql, params)
    cols = [d[0] for d in cursor.description] if cursor.description else []
    return [dict(zip(cols, row)) for row in cursor.fetchall()]


def refresh_db():
    """Re-ingest all CSV datasets and rebuild the file-backed database."""
    with _build_lock:
        # Close current thread connection if any
        conn = getattr(_local, "conn", None)
        if conn:
            try:
                conn.close()
            except Exception:
                pass
            _local.conn = None
        build(db_path=DB_FILE, verbose=False)
        global _db_version
        _db_version += 1
    return {"status": "refreshed", "db_file": DB_FILE}
