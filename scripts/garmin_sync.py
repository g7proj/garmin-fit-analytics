#!/usr/bin/env python3
"""Incremental Garmin Connect sync CLI for garmin-fit-analytics (Milestone M3.2).

Supports:
  1. `login` — Interactive Garmin Connect sign-in via `garminconnect>=0.3.0`
     (with MFA support) and optional base64 export for `GARTH_TOKENS_B64`.
  2. `sync`  — Non-interactive incremental sync of recent `.fit`/`.zip` workouts
     and rolling daily wellness JSON payloads (`UDS`, `sleep`, `hrv`) into the
     authenticated `garmin-fit-analytics` v1 API.

Privacy & Security:
  - Never logs passwords, OAuth tokens, GPS coordinates, or biometric values.
  - Authenticates strictly as an end user via `/api/v1/auth/login` (RLS enforced).
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import getpass
import hashlib
import io
import json
import os
import sys
import tarfile
import tempfile
from pathlib import Path
from typing import Any, Callable

import requests
from garminconnect import Garmin

VERCEL_SAFE_UPLOAD_BYTES = 4_000_000
PREFLIGHT_CHUNK_SIZE = 500
DEFAULT_TOKEN_DIR = Path.home() / ".garmin_tokens"


def _encode_dir_b64(directory: Path) -> str:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for item in sorted(directory.iterdir()):
            if item.is_file():
                tar.add(item, arcname=item.name)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _decode_b64_to_dir(b64_payload: str, target_dir: Path) -> None:
    raw = base64.b64decode(b64_payload.strip(), validate=True)
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as tar:
        for member in tar.getmembers():
            # Prevent path traversal when unpacking token archive.
            if member.name.startswith("/") or ".." in Path(member.name).parts:
                raise ValueError("Unsafe path detected inside GARTH_TOKENS_B64 archive.")
            if not member.isfile():
                continue
            extracted = tar.extractfile(member)
            if extracted is None:
                continue
            dest = target_dir / Path(member.name).name
            dest.write_bytes(extracted.read())


def cmd_login(args: argparse.Namespace) -> int:
    token_dir = Path(args.token_dir).expanduser().resolve()
    token_dir.mkdir(parents=True, exist_ok=True)

    email = args.email or input("Garmin Connect email: ").strip()
    password = args.password or getpass.getpass("Garmin Connect password: ")

    client = Garmin(
        email=email,
        password=password,
        prompt_mfa=lambda: input("Garmin Connect MFA code: ").strip(),
    )
    client.login(str(token_dir))
    print(f"Garmin tokens saved to {token_dir}")

    if args.export_b64:
        b64_value = _encode_dir_b64(token_dir)
        print("\n--- Copy this value into GitHub Secret GARTH_TOKENS_B64 ---")
        print(b64_value)
        print("--- End GARTH_TOKENS_B64 ---")
    return 0


def _resume_garmin(
    token_dir: Path,
    tokens_b64: str | None,
) -> tuple[Garmin, tempfile.TemporaryDirectory[str] | None]:
    client = Garmin()
    if tokens_b64:
        tmp_dir = tempfile.TemporaryDirectory(prefix="garmin_tokens_")
        _decode_b64_to_dir(tokens_b64, Path(tmp_dir.name))
        client.login(tmp_dir.name)
        return client, tmp_dir

    if not token_dir.exists():
        raise RuntimeError(
            f"Garmin token directory not found at {token_dir}. Run `login` first or set GARTH_TOKENS_B64."
        )
    client.login(str(token_dir))
    return client, None


def _app_login(session: requests.Session, base_url: str, email: str, password: str) -> str:
    resp = session.post(
        f"{base_url}/api/v1/auth/login",
        json={"email": email, "password": password},
        timeout=30,
    )
    if resp.status_code != 200:
        raise RuntimeError(f"App login failed with HTTP {resp.status_code}.")
    # If base_url redirected (e.g. http -> https or apex -> www), adopt canonical origin
    from urllib.parse import urlparse
    parsed = urlparse(resp.url)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return base_url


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
        try:
            data = resp.json()
        except Exception as exc:
            snippet = resp.text[:200].replace("\n", " ")
            raise RuntimeError(
                f"Preflight returned non-JSON response (HTTP {resp.status_code}, "
                f"url={resp.url}, content-type={resp.headers.get('content-type')}, "
                f"body={snippet!r}). Check --app-url."
            ) from exc
        existing.update(data.get("existingHashes", []))
    return existing


def _fetch_recent_activities(client: Garmin, days: int) -> list[dict[str, Any]]:
    today = dt.datetime.now(dt.timezone.utc).date()
    cutoff = today - dt.timedelta(days=days)
    raw = client.get_activities_by_date(cutoff.isoformat(), today.isoformat())
    return [item for item in raw if isinstance(item, dict)] if isinstance(raw, list) else []


def _download_activity_archive(client: Garmin, activity_id: int) -> bytes:
    raw = client.download_activity(
        str(activity_id),
        dl_fmt=client.ActivityDownloadFormat.ORIGINAL,
    )
    if not isinstance(raw, (bytes, bytearray)):
        raise RuntimeError(f"Unexpected download payload type for activity {activity_id}.")
    return bytes(raw)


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


def _has_recorded_sleep(sleep_payload: Any) -> bool:
    if not isinstance(sleep_payload, dict):
        return False
    dto = sleep_payload.get("dailySleepDTO")
    if not isinstance(dto, dict) or not dto:
        return False
    for key in ("sleepTimeSeconds", "deepSleepSeconds", "lightSleepSeconds", "remSleepSeconds"):
        val = dto.get(key)
        if isinstance(val, (int, float)) and val > 0:
            return True
    return False


def _call_optional(fn: Callable[[], Any]) -> Any | None:
    try:
        return fn()
    except Exception:
        return None


def cmd_sync(args: argparse.Namespace) -> int:
    base_url = (args.app_url or os.environ.get("APP_BASE_URL", "")).rstrip("/")
    app_email = args.app_email or os.environ.get("APP_USER_EMAIL", "")
    app_password = args.app_password or os.environ.get("APP_USER_PASSWORD", "")
    tokens_b64 = os.environ.get("GARTH_TOKENS_B64") or os.environ.get("GARMIN_TOKENS_B64")
    token_dir = Path(args.token_dir).expanduser().resolve()

    if not base_url or not app_email or not app_password:
        print(
            "Error: APP_BASE_URL, APP_USER_EMAIL, and APP_USER_PASSWORD must be provided.",
            file=sys.stderr,
        )
        return 2

    tmp_ctx: tempfile.TemporaryDirectory[str] | None = None
    try:
        garmin_client, tmp_ctx = _resume_garmin(token_dir, tokens_b64)
    except Exception as exc:
        print(f"Garmin session error: {exc}. Re-run `login` to refresh tokens.", file=sys.stderr)
        if tmp_ctx is not None:
            tmp_ctx.cleanup()
        return 1

    try:
        session = requests.Session()
        base_url = _app_login(session, base_url, app_email, app_password)

        # 1. Sync recent workout archives (.zip containing native .fit)
        activities = _fetch_recent_activities(garmin_client, args.days)
        downloaded: list[tuple[int, str, bytes, str]] = []
        skipped_oversize = 0

        for act in activities:
            act_id = act.get("activityId")
            if not isinstance(act_id, int):
                continue
            raw_zip = _download_activity_archive(garmin_client, act_id)
            if len(raw_zip) > VERCEL_SAFE_UPLOAD_BYTES:
                skipped_oversize += 1
                print(f"Skipped activity {act_id}: archive size {len(raw_zip)} bytes exceeds 4 MB limit.")
                continue
            digest = hashlib.sha256(raw_zip).hexdigest()
            downloaded.append((act_id, f"activity_{act_id}.zip", raw_zip, digest))

        existing_hashes: set[str] = set()
        if downloaded:
            existing_hashes = _preflight_existing_hashes(
                session, base_url, [item[3] for item in downloaded]
            )

        workouts_uploaded = 0
        workouts_skipped_existing = 0
        workout_failures = 0

        for act_id, filename, raw_zip, digest in downloaded:
            if digest in existing_hashes:
                workouts_skipped_existing += 1
                continue
            resp = _upload_multipart_file(
                session,
                f"{base_url}/api/v1/ingest/workout",
                filename,
                raw_zip,
                "application/zip",
            )
            if resp.status_code in (200, 201):
                workouts_uploaded += 1
            else:
                workout_failures += 1
                print(f"Workout upload failed for activity {act_id}: HTTP {resp.status_code}", file=sys.stderr)

        # 2. Sync rolling daily wellness payloads (UDS, sleep, HRV)
        today = dt.datetime.now(dt.timezone.utc).date()
        biometrics_uploaded = 0
        biometrics_failures = 0

        for offset in range(args.biometrics_days):
            day_str = (today - dt.timedelta(days=offset)).isoformat()

            uds_payload = _call_optional(lambda d=day_str: garmin_client.get_user_summary(d))
            if isinstance(uds_payload, dict) and uds_payload:
                uds_bytes = json.dumps([uds_payload]).encode("utf-8")
                resp = _upload_multipart_file(
                    session,
                    f"{base_url}/api/v1/ingest/biometrics",
                    f"UDSFile_{day_str}.json",
                    uds_bytes,
                    "application/json",
                )
                if resp.status_code in (200, 201):
                    biometrics_uploaded += 1
                else:
                    biometrics_failures += 1
                    print(f"UDS upload failed for {day_str}: HTTP {resp.status_code}", file=sys.stderr)

            sleep_payload = _call_optional(lambda d=day_str: garmin_client.get_sleep_data(d))
            if _has_recorded_sleep(sleep_payload):
                sleep_bytes = json.dumps([sleep_payload]).encode("utf-8")
                resp = _upload_multipart_file(
                    session,
                    f"{base_url}/api/v1/ingest/biometrics",
                    f"sleep_{day_str}.json",
                    sleep_bytes,
                    "application/json",
                )
                if resp.status_code in (200, 201):
                    biometrics_uploaded += 1
                else:
                    biometrics_failures += 1
                    print(
                        f"Sleep upload failed for {day_str}: HTTP {resp.status_code} ({resp.text[:200]})",
                        file=sys.stderr,
                    )

            hrv_payload = _call_optional(lambda d=day_str: garmin_client.get_hrv_data(d))
            if isinstance(hrv_payload, dict) and hrv_payload.get("hrvSummary"):
                hrv_bytes = json.dumps([hrv_payload.get("hrvSummary")]).encode("utf-8")
                resp = _upload_multipart_file(
                    session,
                    f"{base_url}/api/v1/ingest/biometrics",
                    f"hrv_{day_str}.json",
                    hrv_bytes,
                    "application/json",
                )
                if resp.status_code in (200, 201):
                    biometrics_uploaded += 1
                else:
                    biometrics_failures += 1
                    print(f"HRV upload failed for {day_str}: HTTP {resp.status_code}", file=sys.stderr)

        print(
            json.dumps(
                {
                    "activitiesChecked": len(activities),
                    "workoutsUploaded": workouts_uploaded,
                    "workoutsSkippedExisting": workouts_skipped_existing,
                    "workoutsSkippedOversize": skipped_oversize,
                    "workoutFailures": workout_failures,
                    "biometricsUploaded": biometrics_uploaded,
                    "biometricsFailures": biometrics_failures,
                }
            )
        )
        return 1 if (workout_failures > 0 or biometrics_failures > 0) else 0
    finally:
        if tmp_ctx is not None:
            tmp_ctx.cleanup()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Incremental Garmin Connect sync CLI for garmin-fit-analytics."
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    login_parser = subparsers.add_parser("login", help="Sign in to Garmin Connect and save tokens.")
    login_parser.add_argument("--email", help="Garmin Connect email (prompted if omitted).")
    login_parser.add_argument("--password", help="Garmin Connect password (prompted if omitted).")
    login_parser.add_argument(
        "--token-dir",
        default=str(DEFAULT_TOKEN_DIR),
        help=f"Directory to store Garmin tokens (default: {DEFAULT_TOKEN_DIR}).",
    )
    login_parser.add_argument(
        "--export-b64",
        action="store_true",
        help="Print base64-encoded token archive for GitHub Secret GARTH_TOKENS_B64.",
    )
    login_parser.set_defaults(func=cmd_login)

    sync_parser = subparsers.add_parser("sync", help="Sync recent workouts and daily biometrics.")
    sync_parser.add_argument("--days", type=int, default=14, help="Lookback window in days for activities.")
    sync_parser.add_argument(
        "--biometrics-days",
        type=int,
        default=5,
        help="Rolling lookback window in days for UDS/sleep/HRV updates.",
    )
    sync_parser.add_argument(
        "--token-dir",
        default=str(DEFAULT_TOKEN_DIR),
        help=f"Directory containing Garmin tokens if GARTH_TOKENS_B64 is unset (default: {DEFAULT_TOKEN_DIR}).",
    )
    sync_parser.add_argument("--app-url", help="Base URL of deployed garmin-fit-analytics app.")
    sync_parser.add_argument("--app-email", help="App account email.")
    sync_parser.add_argument("--app-password", help="App account password.")
    sync_parser.set_defaults(func=cmd_sync)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
