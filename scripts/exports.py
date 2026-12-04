"""Open one or more collector exports as a single DuckDB database.

The collector exports consecutive time windows (for example Nov 6-11 14:59, then Nov 11 15:00-Nov 30).
connect() unions them, so every script sees one continuous dataset with the views defined in the
export's views.sql (arrivals, route_reliability, ...).

An export is any folder containing views.sql and parquet/ (nested one level is fine, as when a zip
unpacks into a folder of the same name).
"""
from __future__ import annotations

import glob
import os
import re

import duckdb

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TABLES = ["stop_events", "trips", "vehicle_positions", "alerts", "snapshots"]
LOOKUPS = ["routes", "stops", "shapes", "gtfs_trips"]


def find_exports(root: str = ROOT) -> list[str]:
    """All export folders under root, oldest first (by folder name, which starts with the from-date)."""
    found = set()
    for pattern in ("njt_bus_*", os.path.join("njt_bus_*", "njt_bus_*")):
        for d in glob.glob(os.path.join(root, pattern)):
            if os.path.isdir(d) and os.path.isfile(os.path.join(d, "views.sql")) and os.path.isdir(os.path.join(d, "parquet")):
                found.add(os.path.abspath(d))
    return sorted(found, key=os.path.basename)


def _files(exports, sub, name):
    paths = [os.path.join(e, sub, f"{name}.parquet").replace("\\", "/") for e in exports]
    paths = [p for p in paths if os.path.isfile(p)]
    return "[" + ", ".join(f"'{p}'" for p in paths) + "]"


def connect(exports: list[str]) -> duckdb.DuckDBPyConnection:
    if not exports:
        raise SystemExit("No export folder found (a folder with views.sql and parquet/).")
    con = duckdb.connect()
    con.execute("SET TimeZone = 'America/New_York'")
    for t in TABLES:
        src = f"read_parquet({_files(exports, 'parquet', t)}, union_by_name = true)"
        if t == "alerts":
            # An alert live at an export boundary appears in both exports: merge it back into one row.
            con.execute(f"""CREATE OR REPLACE VIEW alerts AS
                SELECT content_hash, any_value(alert_id) AS alert_id, any_value(category) AS category,
                       any_value(header) AS header, any_value(description) AS description,
                       any_value(route_ids) AS route_ids, any_value(stop_ids) AS stop_ids,
                       bool_or(agency_wide) AS agency_wide, any_value(cause) AS cause, any_value(effect) AS effect,
                       min(active_start) AS active_start, max(active_end) AS active_end,
                       min(first_seen) AS first_seen, max(last_seen) AS last_seen, sum(n_obs) AS n_obs
                FROM {src} GROUP BY content_hash""")
        elif t == "stop_events":
            # A few predictions are tracked in both exports at the boundary: keep the more complete copy.
            con.execute(f"""CREATE OR REPLACE VIEW stop_events AS SELECT * FROM {src}
                QUALIFY row_number() OVER (PARTITION BY service_date, trip_id, stop_id, sched_ts
                                           ORDER BY n_obs DESC, last_seen DESC) = 1""")
        else:
            con.execute(f"CREATE OR REPLACE VIEW {t} AS SELECT * FROM {src}")
    # Lookups: the newest export wins; older exports add rows the newest lacks (e.g. retired trips).
    keys = {"routes": "route_id", "stops": "stop_id", "gtfs_trips": "trip_id", "shapes": "shape_id"}
    for t in LOOKUPS:
        parts = [os.path.join(e, "lookup", f"{t}.parquet").replace("\\", "/") for e in reversed(exports)]
        parts = [p for p in parts if os.path.isfile(p)]
        k = keys[t]
        sql = f"SELECT * FROM '{parts[0]}'"
        for p in parts[1:]:
            sql += f" UNION ALL SELECT * FROM '{p}' WHERE {k} NOT IN (SELECT {k} FROM '{parts[0]}')"
        con.execute(f"CREATE OR REPLACE VIEW {t} AS {sql}")
    # Derived views from the newest export's views.sql, minus its single-folder base views.
    text = open(os.path.join(exports[-1], "views.sql"), encoding="utf-8").read()
    text = "\n".join(re.sub(r"--.*$", "", l) for l in text.splitlines())   # comments may contain ';'
    stmts = [s.strip() for s in text.split(";") if s.strip()]
    base = re.compile(r"CREATE OR REPLACE VIEW\s+(%s)\s+AS\s+SELECT \* FROM '" % "|".join(TABLES + LOOKUPS), re.I)
    for body in stmts:
        if body.upper().startswith("SET ") or base.search(body):
            continue
        con.execute(body)
    return con
