#!/usr/bin/env python3
"""Incremental Intervals.icu sync CLI for garmin-fit-analytics (Milestone M3.3).

Fetches recent activities (native `.fit` files) and rolling daily wellness
metrics (`restingHR`, `hrv`, `sleepSecs`, `sleepScore`, `steps`, `weight`)
from the official Intervals.icu personal REST API using Basic Auth (`API_KEY`),
checks SHA-256 deduplication via `/api/v1/ingest/preflight`, and uploads new
records to the user-scoped `garmin-fit-analytics` v1 API.

Privacy & Security:
  - Never logs API keys, passwords, GPS coordinates, or biometric values.
  - Authenticates strictly as an end user via `/api/v1/auth/login` (RLS enforced).
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import sys
from typing import Any

import requests

INTERVALS_API_BASE = "https://intervals.icu/api/v1"
VERCEL_SAFE_UPLOAD_BYTES = 4_000_000
PREFLIGHT_CHUNK_SIZE = 500


def _app_login(session: requests.Session, base_url: str, email: str, password: str) -> None:
    resp = session.post(
        f"{base_url}/api/v1/auth/login",
        json={"email": email, "password": password},
        timeout=30,
    )
    if resp.status_code != 200:
        raise RuntimeError(f"App login failed with HTTP {resp.status_code}.")


def _preflight_existing_hashes(
    session: requests.Session,
    base_url: str,
    hashes: list[str],
) -> set[str]:
    existing: set[str] = set()
    for i in range(0, len(hashes), PREFLIGHT_CHUNK_SIZE):
        chunk = hashes[i : i + PREFLIGHT_CHUNK_SIZE]
        resp = session.post(
            f"{base_url}/api/v1/ingest/preflight",
            json={"hashes": chunk},
            timeout=30,
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Preflight check failed with HTTP {resp.status_code}.")
        data = resp.json()
        existing.update(data.get("existingHashes", []))
    return existing


def _upload_multipart_file(
    session: requests.Session,
    url: str,
    filename: str,
    payload: bytes,
    mime_type: str,
) -> requests.Response:
    return session.post(
        url,
        files={"file": (filename, payload, mime_type)},
        timeout=60,
    )


def _fetch_intervals_activities(
    icu: requests.Session,
    athlete_id: str,
    oldest: str,
    newest: str,
) -> list[dict[str, Any]]:
    resp = icu.get(
        f"{INTERVALS_API_BASE}/athlete/{athlete_id}/activities",
        params={"oldest": oldest, "newest": newest},
        timeout=30,
    )
    if resp.status_code != 200:
        raise RuntimeError(f"Intervals.icu activities query failed with HTTP {resp.status_code}.")
    payload = resp.json()
    return [item for item in payload if isinstance(item, dict)] if isinstance(payload, list) else []


def _download_activity_fit(icu: requests.Session, activity_id: str) -> bytes | None:
    resp = icu.get(f"{INTERVALS_API_BASE}/activity/{activity_id}/fit-file", timeout=60)
    if resp.status_code == 200 and resp.content:
        return resp.content
    if resp.status_code in (404, 422):
        return None
    raise RuntimeError(
        f"Intervals.icu FIT download failed for activity {activity_id}: HTTP {resp.status_code}."
    )


def _map_wellness_to_uds_records(wellness_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    mapped: list[dict[str, Any]] = []
    for row in wellness_rows:
        cal_date = row.get("id")
        if not isinstance(cal_date, str) or len(cal_date) != 10:
            continue

        record: dict[str, Any] = {"calendarDate": cal_date}
        if isinstance(row.get("restingHR"), (int, float)):
            record["restingHeartRate"] = row["restingHR"]
        if isinstance(row.get("hrv"), (int, float)):
            record["avgOvernightHrv"] = row["hrv"]
        if isinstance(row.get("sleepSecs"), (int, float)) and row["sleepSecs"] > 0:
            record["sleepTimeSeconds"] = int(round(row["sleepSecs"]))
        if isinstance(row.get("sleepScore"), (int, float)):
            record["sleepScore"] = int(round(row["sleepScore"]))
        if isinstance(row.get("avgSleepingHR"), (int, float)):
            record["avgSleepHeartRate"] = row["avgSleepingHR"]
        if isinstance(row.get("respiration"), (int, float)):
            record["averageRespirationValue"] = row["respiration"]
        if isinstance(row.get("spO2"), (int, float)):
            record["averageSpO2Value"] = row["spO2"]
        if isinstance(row.get("steps"), (int, float)):
            record["totalSteps"] = int(round(row["steps"]))
        if isinstance(row.get("weight"), (int, float)):
            record["weightKg"] = row["weight"]
        if isinstance(row.get("bodyFat"), (int, float)):
            record["bodyFatPercentage"] = row["bodyFat"]
        if isinstance(row.get("vo2max"), (int, float)):
            record["vo2MaxValue"] = row["vo2max"]

        if len(record) > 1:
            mapped.append(record)
    return mapped


def cmd_sync(args: argparse.Namespace) -> int:
    athlete_id = (args.athlete_id or os.environ.get("INTERVALS_ATHLETE_ID", "0")).strip() or "0"
    api_key = (args.api_key or os.environ.get("INTERVALS_API_KEY", "")).strip()
    base_url = (args.app_url or os.environ.get("APP_BASE_URL", "")).strip().rstrip("/")
    app_email = (args.app_email or os.environ.get("APP_USER_EMAIL", "")).strip()
    app_password = os.environ.get("APP_USER_PASSWORD", "") if not args.app_password else args.app_password

    if not api_key or not base_url or not app_email or not app_password:
        print(
            "Error: INTERVALS_API_KEY, APP_BASE_URL, APP_USER_EMAIL, and APP_USER_PASSWORD are required.",
            file=sys.stderr,
        )
        return 2

    icu = requests.Session()
    icu.auth = ("API_KEY", api_key)

    app_session = requests.Session()
    _app_login(app_session, base_url, app_email, app_password)

    today = dt.datetime.now(dt.timezone.utc).date()
    oldest_act = (today - dt.timedelta(days=args.days)).isoformat()
    newest_day = today.isoformat()

    # 1. Fetch and upload new native .fit workouts
    activities = _fetch_intervals_activities(icu, athlete_id, oldest_act, newest_day)
    downloaded: list[tuple[str, str, bytes, str]] = []
    skipped_no_fit = 0
    skipped_oversize = 0

    for act in activities:
        act_id = act.get("id")
        if not isinstance(act_id, str) or not act_id:
            continue
        fit_bytes = _download_activity_fit(icu, act_id)
        if fit_bytes is None:
            skipped_no_fit += 1
            continue
        if len(fit_bytes) > VERCEL_SAFE_UPLOAD_BYTES:
            skipped_oversize += 1
            print(f"Skipped activity {act_id}: FIT size {len(fit_bytes)} bytes exceeds 4 MB limit.")
            continue
        digest = hashlib.sha256(fit_bytes).hexdigest()
        downloaded.append((act_id, f"intervals_{act_id}.fit", fit_bytes, digest))

    existing_hashes: set[str] = set()
    if downloaded:
        existing_hashes = _preflight_existing_hashes(
            app_session, base_url, [item[3] for item in downloaded]
        )

    workouts_uploaded = 0
    workouts_skipped_existing = 0
    workout_failures = 0

    for act_id, filename, fit_bytes, digest in downloaded:
        if digest in existing_hashes:
            workouts_skipped_existing += 1
            continue
        resp = _upload_multipart_file(
            app_session,
            f"{base_url}/api/v1/ingest/workout",
            filename,
            fit_bytes,
            "application/octet-stream",
        )
        if resp.status_code in (200, 201):
            workouts_uploaded += 1
        else:
            workout_failures += 1
            print(f"Workout upload failed for {act_id}: HTTP {resp.status_code}", file=sys.stderr)

    # 2. Fetch and upload rolling daily wellness metrics
    oldest_bio = (today - dt.timedelta(days=args.biometrics_days)).isoformat()
    bio_resp = icu.get(
        f"{INTERVALS_API_BASE}/athlete/{athlete_id}/wellness",
        params={"oldest": oldest_bio, "newest": newest_day},
        timeout=30,
    )
    if bio_resp.status_code != 200:
        raise RuntimeError(f"Intervals.icu wellness query failed with HTTP {bio_resp.status_code}.")

    raw_wellness = bio_resp.json()
    wellness_rows = (
        [item for item in raw_wellness if isinstance(item, dict)]
        if isinstance(raw_wellness, list)
        else []
    )
    uds_records = _map_wellness_to_uds_records(wellness_rows)

    biometrics_uploaded = 0
    sleep_upserted = 0
    daily_biometrics_upserted = 0
    biometrics_failures = 0
    if uds_records:
        payload_bytes = json.dumps(uds_records).encode("utf-8")
        up_resp = _upload_multipart_file(
            app_session,
            f"{base_url}/api/v1/ingest/biometrics",
            f"intervals_wellness_{oldest_bio}_{newest_day}.json",
            payload_bytes,
            "application/json",
        )
        if up_resp.status_code in (200, 201):
            biometrics_uploaded = len(uds_records)
            try:
                bio_json = up_resp.json()
                sleep_upserted = int(bio_json.get("sleepUpserted", 0))
                daily_biometrics_upserted = int(bio_json.get("dailyBiometricsUpserted", 0))
            except Exception:
                pass
        else:
            biometrics_failures += 1
            print(f"Biometrics upload failed: HTTP {up_resp.status_code}", file=sys.stderr)

    rhr_days_found = sum(1 for r in uds_records if "restingHeartRate" in r)
    sleep_days_found = sum(1 for r in uds_records if "sleepTimeSeconds" in r)

    print(
        json.dumps(
            {
                "activitiesChecked": len(activities),
                "workoutsUploaded": workouts_uploaded,
                "workoutsSkippedExisting": workouts_skipped_existing,
                "workoutsSkippedNoFit": skipped_no_fit,
                "workoutsSkippedOversize": skipped_oversize,
                "workoutFailures": workout_failures,
                "wellnessDaysSent": biometrics_uploaded,
                "rhrDaysFound": rhr_days_found,
                "sleepDaysFound": sleep_days_found,
                "sleepUpserted": sleep_upserted,
                "dailyBiometricsUpserted": daily_biometrics_upserted,
                "biometricsFailures": biometrics_failures,
            }
        )
    )
    return 1 if (workout_failures > 0 or biometrics_failures > 0) else 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Incremental Intervals.icu sync CLI for garmin-fit-analytics."
    )
    parser.add_argument("--athlete-id", help="Intervals.icu athlete ID (default: 0 for token owner).")
    parser.add_argument("--api-key", help="Intervals.icu personal API key.")
    parser.add_argument("--days", type=int, default=14, help="Lookback window in days for activities.")
    parser.add_argument(
        "--biometrics-days",
        type=int,
        default=7,
        help="Rolling lookback window in days for wellness metrics.",
    )
    parser.add_argument("--app-url", help="Base URL of deployed garmin-fit-analytics app.")
    parser.add_argument("--app-email", help="App account email.")
    parser.add_argument("--app-password", help="App account password.")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(cmd_sync(args))


if __name__ == "__main__":
    raise SystemExit(main())
