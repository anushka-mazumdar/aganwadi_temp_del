"""Shared test setup."""

import os

import pytest

os.environ.setdefault("LASTMILE_DISK_CACHE", "0")  # every test builds from the data, never a saved engine

from routers import auth, locations, receipts, reachability


@pytest.fixture(autouse=True)
def isolated_receipts_db(tmp_path, monkeypatch):
    """Every test gets an empty AWW receipts database, never the live data/receipts.db."""
    monkeypatch.setattr(receipts, "RECEIPTS_DB", str(tmp_path / "receipts.db"))


@pytest.fixture(autouse=True)
def isolated_field_reports_db(tmp_path, monkeypatch):
    """Every test gets an empty location-report database and fresh reachability scores."""
    monkeypatch.setattr(locations, "FIELD_DB", str(tmp_path / "field_reports.db"))
    reachability.invalidate_cache()
    yield
    reachability.invalidate_cache()


@pytest.fixture(autouse=True)
def login_not_required(monkeypatch):
    """Feature tests run without the worker login; tests/test_auth.py switches it on."""
    monkeypatch.setattr(auth, "REQUIRED", False)
