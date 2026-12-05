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
    extra_fields: dict[str, str] | None = None,
) -> requests.Response:
    return session.post(
        url,
        files={"file": (filename, payload, mime_type)},
        data=extra_fields or {},
        timeout=60,
    )


def _extract_weather_patch(raw_weather: Any) -> dict[str, Any] | None:
    if not isinstance(raw_weather, dict) or not raw_weather:
        return None
    temp_raw = raw_weather.get("temp")
    if temp_raw is None:
        temp_raw = raw_weather.get("temperature") or raw_weather.get("apparentTemp")
    temp_c: float | None = None
    if isinstance(temp_raw, (int, float)):
        unit = str(raw_weather.get("unit") or "").lower()
        if "c" in unit:
            temp_c = round(float(temp_raw), 1)
        else:
            # Garmin Connect weather-service returns Fahrenheit when unit is omitted.
            temp_c = round((float(temp_raw) - 32.0) * 5.0 / 9.0, 1)
    hum_raw = raw_weather.get("relativeHumidity")
    if hum_raw is None:
        hum_raw = raw_weather.get("humidity")
    hum_pct = int(round(hum_raw)) if isinstance(hum_raw, (int, float)) else None
    wind_raw = raw_weather.get("windSpeed")
    wind_mps = round(float(wind_raw) * 0.44704, 2) if isinstance(wind_raw, (int, float)) else None
    wtype = raw_weather.get("weatherTypeDTO")
    cond = wtype.get("desc") if isinstance(wtype, dict) else raw_weather.get("weatherCondition")
    if temp_c is None and hum_pct is None and wind_mps is None and not isinstance(cond, str):
        return None
    return {
        "weather_temp_c": temp_c,
        "weather_humidity_pct": hum_pct,
        "weather_wind_mps": wind_mps,
        "weather_condition": str(cond)[:120] if isinstance(cond, str) and cond.strip() else None,
    }


def _enrich_daily_record(
    day_str: str,
    uds_payload: dict[str, Any] | None,
    max_metrics: Any,
    lthr_payload: Any,
    race_pred_payload: Any,
    snapshot_list: Any,
) -> dict[str, Any]:
    record: dict[str, Any] = dict(uds_payload) if isinstance(uds_payload, dict) else {}
    record["calendarDate"] = day_str

    # 1. VO2max from get_max_metrics (Garmin returns either list[dict] or dict)
    mm_obj: dict[str, Any] | None = None
    if isinstance(max_metrics, list) and max_metrics and isinstance(max_metrics[0], dict):
        mm_obj = max_metrics[0]
    elif isinstance(max_metrics, dict):
        mm_obj = max_metrics
    if isinstance(mm_obj, dict):
        vo2_src = (
            mm_obj.get("generic")
            if isinstance(mm_obj.get("generic"), dict)
            else mm_obj.get("running")
            if isinstance(mm_obj.get("running"), dict)
            else mm_obj
        )
        vo2 = vo2_src.get("vo2MaxPreciseValue") or vo2_src.get("vo2MaxValue")
        if isinstance(vo2, (int, float)) and vo2 > 0 and "vo2MaxValue" not in record:
            record["vo2MaxValue"] = round(float(vo2), 1)

    # 2. Lactate Threshold (LTHR + Pace)
    if isinstance(lthr_payload, dict):
        sh = lthr_payload.get("speed_and_heart_rate") if isinstance(lthr_payload.get("speed_and_heart_rate"), dict) else lthr_payload
        hr_val = sh.get("heartRate") or lthr_payload.get("lactateThresholdHeartRate")
        if isinstance(hr_val, (int, float)) and 80 <= hr_val <= 220:
            record["lactateThresholdHeartRate"] = int(round(hr_val))
        speed_val = sh.get("speed")
        if isinstance(speed_val, (int, float)) and speed_val > 0.5:
            # Garmin speed in m/s (or 0.1 m/s if > 15)
            mps = float(speed_val) / 10.0 if speed_val > 15 else float(speed_val)
            pace_sec = int(round(1000.0 / mps))
            if 120 <= pace_sec <= 900:
                record["lactateThresholdPaceSecPerKm"] = pace_sec

    # 3. Garmin Race Predictions
    pred_obj = None
    if isinstance(race_pred_payload, list) and race_pred_payload:
        pred_obj = race_pred_payload[0] if isinstance(race_pred_payload[0], dict) else None
    elif isinstance(race_pred_payload, dict):
        pred_obj = race_pred_payload
    if isinstance(pred_obj, dict):
        for src_key, dst_key in (
            ("time5K", "garmin5kPredSec"),
            ("time10K", "garmin10kPredSec"),
            ("timeHalfMarathon", "garminHalfPredSec"),
            ("timeMarathon", "garminMarathonPredSec"),
        ):
            val = pred_obj.get(src_key)
            if isinstance(val, (int, float)) and val > 0:
                record[dst_key] = int(round(val))

    # 4. Health Snapshot (latest of the day)
    if isinstance(snapshot_list, list) and snapshot_list:
        snap = snapshot_list[0] if isinstance(snapshot_list[0], dict) else None
        if isinstance(snap, dict):
            summary = snap.get("summary") if isinstance(snap.get("summary"), dict) else snap
            hr_v = summary.get("heartRate") or summary.get("avgHeartRate")
            hrv_v = summary.get("hrv") or summary.get("rmssdHrv")
            resp_v = summary.get("respiration") or summary.get("avgRespiration")
            spo2_v = summary.get("spo2") or summary.get("avgSpo2")
            stress_v = summary.get("stress") or summary.get("avgStress")
            if isinstance(hr_v, (int, float)):
                record["snapshotHrBpm"] = int(round(hr_v))
            if isinstance(hrv_v, (int, float)):
                record["snapshotHrvMs"] = round(float(hrv_v), 1)
            if isinstance(resp_v, (int, float)):
                record["snapshotRespirationBrpm"] = round(float(resp_v), 1)
            if isinstance(spo2_v, (int, float)):
                record["snapshotSpo2Pct"] = round(float(spo2_v), 1)
            if isinstance(stress_v, (int, float)):
                record["snapshotStress"] = int(round(stress_v))

    return record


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


def _inspect_sleep_streams(sleep_payload: Any) -> dict[str, Any] | None:
    """Return privacy-safe structural metadata (keys, counts, sample cadence) for intra-night arrays."""
    if not isinstance(sleep_payload, dict):
        return None
    streams: dict[str, Any] = {}
    for key, val in sleep_payload.items():
        if isinstance(val, list) and val:
            first_obj = next((item for item in val if isinstance(item, dict)), None)
            entry_keys = list(first_obj.keys())[:10] if first_obj else []
            cadence_sec: int | None = None
            if len(val) >= 2 and isinstance(val[0], dict) and isinstance(val[1], dict):
                t_key = next(
                    (k for k in ("startGMT", "startTimeGMT", "gmtTimestamp", "timestampGMT") if k in val[0]),
                    None,
                )
                if t_key and isinstance(val[0].get(t_key), (int, float)) and isinstance(val[1].get(t_key), (int, float)):
                    diff = abs(float(val[1][t_key]) - float(val[0][t_key]))
                    if diff > 1000:
                        diff /= 1000.0
                    cadence_sec = int(round(diff))
            streams[key] = {
                "count": len(val),
                "keys": entry_keys,
                "cadenceSec": cadence_sec,
            }
    return {
        "topKeys": list(sleep_payload.keys())[:25],
        "arrays": streams,
    }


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
        workouts_weather_backfilled = 0
        workouts_weather_found = 0
        workout_failures = 0
        weather_sample_diag: dict[str, Any] | None = None
        updated_workout_ids: list[str] = []
        weather_errors_all: list[str] = []
        ingest_versions: set[str] = set()
        first_ingest_entries: Any = None
        patch_diag: list[dict[str, Any]] = []
        activity_dates = [
            str(act.get("startTimeLocal") or act.get("startTimeGMT") or "")[:10]
            for act in activities[:6]
        ]

        existing_weather_missing_by_hash: dict[str, str] = {}
        dash_workouts_missing_weather: list[dict[str, Any]] = []
        dash_resp = _call_optional(lambda: session.get(f"{base_url}/api/v1/dashboard", timeout=30))
        if dash_resp is not None and dash_resp.status_code == 200:
            dash_json = dash_resp.json()
            for wk in dash_json.get("workouts", []):
                if (
                    isinstance(wk, dict)
                    and wk.get("id")
                    and wk.get("weather_temp_c") is None
                ):
                    dash_workouts_missing_weather.append(wk)
                    if wk.get("source_file_hash"):
                        existing_weather_missing_by_hash[wk["source_file_hash"]] = wk["id"]

        for act_id, filename, raw_zip, digest in downloaded:
            if digest in existing_hashes:
                workouts_skipped_existing += 1
                workout_id = existing_weather_missing_by_hash.get(digest)
                if workout_id:
                    raw_weather = _call_optional(
                        lambda a=act_id: garmin_client.get_activity_weather(str(a))
                    )
                    if weather_sample_diag is None and isinstance(raw_weather, dict) and raw_weather:
                        weather_sample_diag = {
                            "keys": list(raw_weather.keys())[:12],
                            "temp": raw_weather.get("temp"),
                            "hum": raw_weather.get("relativeHumidity"),
                            "wind": raw_weather.get("windSpeed"),
                        }
                    weather_patch = _extract_weather_patch(raw_weather)
                    if weather_patch:
                        patch_resp = _call_optional(
                            lambda wid=workout_id, wp=weather_patch: session.patch(
                                f"{base_url}/api/v1/workouts/{wid}",
                                json=wp,
                                timeout=30,
                            )
                        )
                        if patch_resp is not None and patch_resp.status_code == 200:
                            workouts_weather_backfilled += 1
                continue
            raw_weather = _call_optional(lambda a=act_id: garmin_client.get_activity_weather(str(a)))
            if weather_sample_diag is None and isinstance(raw_weather, dict) and raw_weather:
                weather_sample_diag = {
                    "keys": list(raw_weather.keys())[:12],
                    "temp": raw_weather.get("temp"),
                    "hum": raw_weather.get("relativeHumidity"),
                    "wind": raw_weather.get("windSpeed"),
                }
            weather_patch = _extract_weather_patch(raw_weather)
            if weather_patch:
                workouts_weather_found += 1
            extra_fields = {"weather": json.dumps(weather_patch)} if weather_patch else None
            resp = _upload_multipart_file(
                session,
                f"{base_url}/api/v1/ingest/workout",
                filename,
                raw_zip,
                "application/zip",
                extra_fields=extra_fields,
            )
            if resp.status_code in (200, 201):
                try:
                    up_json = resp.json()
                    if first_ingest_entries is None:
                        first_ingest_entries = up_json.get("entries")
                    if up_json.get("ingestVersion"):
                        ingest_versions.add(str(up_json.get("ingestVersion")))
                    imported = int(up_json.get("inserted", 0))
                    skipped_dup = int(up_json.get("skippedDuplicate", 0))
                    weather_updated = int(up_json.get("weatherUpdated", 0))
                    weather_errs = up_json.get("weatherErrors", [])
                    if isinstance(weather_errs, list) and weather_errs:
                        weather_errors_all.extend(str(e) for e in weather_errs)
                        print(f"Weather DB warnings for {act_id}: {weather_errs}", file=sys.stderr)
                    entry_wids: list[str] = []
                    for ent in up_json.get("entries", []):
                        if isinstance(ent, dict) and ent.get("workoutId"):
                            wid = str(ent["workoutId"])
                            updated_workout_ids.append(wid[:8])
                            entry_wids.append(wid)
                    if skipped_dup > 0 and weather_patch:
                        target_wid = entry_wids[0] if entry_wids else None
                        if not target_wid:
                            act_meta = next((a for a in activities if a.get("activityId") == act_id), None)
                            act_date = str((act_meta or {}).get("startTimeLocal") or "")[:10]
                            act_dist = float((act_meta or {}).get("distance") or 0.0)
                            for dw in dash_workouts_missing_weather:
                                if dw.get("local_date") == act_date and abs(float(dw.get("distance_m") or 0.0) - act_dist) < 100.0:
                                    target_wid = str(dw["id"])
                                    break
                        if target_wid:
                            p_resp = _call_optional(
                                lambda tw=target_wid, wp=weather_patch: session.patch(
                                    f"{base_url}/api/v1/workouts/{tw}",
                                    json=wp,
                                    timeout=30,
                                )
                            )
                            if p_resp is not None:
                                p_body = p_resp.json() if p_resp.headers.get("content-type", "").startswith("application/json") else {}
                                patch_diag.append({
                                    "wid": target_wid[:8],
                                    "status": p_resp.status_code,
                                    "tempC": (p_body.get("workout") or {}).get("weather_temp_c") if isinstance(p_body, dict) else None,
                                })
                    if imported > 0:
                        workouts_uploaded += imported
                    elif skipped_dup > 0:
                        workouts_skipped_existing += skipped_dup
                        workouts_weather_backfilled += weather_updated
                    else:
                        workouts_uploaded += 1
                except Exception:
                    workouts_uploaded += 1
            else:
                workout_failures += 1
                print(f"Workout upload failed for activity {act_id}: HTTP {resp.status_code}", file=sys.stderr)

        # 2. Sync rolling daily wellness payloads (UDS, sleep, HRV, LTHR, predictions, snapshot)
        today = dt.datetime.now(dt.timezone.utc).date()
        biometrics_uploaded = 0
        biometrics_failures = 0

        lthr_payload = _call_optional(lambda: garmin_client.get_lactate_threshold(latest=True))
        race_pred_payload = _call_optional(lambda: garmin_client.get_race_predictions())
        snapshot_found_count = 0
        today_enriched_diag: dict[str, Any] = {}
        sleep_stream_diag: dict[str, Any] | None = None

        for offset in range(args.biometrics_days):
            day_str = (today - dt.timedelta(days=offset)).isoformat()

            uds_payload = _call_optional(lambda d=day_str: garmin_client.get_user_summary(d))
            max_metrics = _call_optional(lambda d=day_str: garmin_client.get_max_metrics(d)) if offset < 7 else None
            snapshot_list = _call_optional(lambda d=day_str: garmin_client.get_health_snapshots(d)) if offset < 7 else None
            if isinstance(snapshot_list, list) and snapshot_list:
                snapshot_found_count += 1

            enriched_uds = _enrich_daily_record(
                day_str,
                uds_payload if isinstance(uds_payload, dict) else None,
                max_metrics,
                lthr_payload if offset == 0 else None,
                race_pred_payload if offset == 0 else None,
                snapshot_list,
            )
            if offset == 0:
                today_enriched_diag = {
                    "lthrHr": enriched_uds.get("lactateThresholdHeartRate"),
                    "garmin5k": enriched_uds.get("garmin5kPredSec"),
                    "racePredKeys": (
                        list(race_pred_payload.keys())[:10]
                        if isinstance(race_pred_payload, dict)
                        else f"list:{len(race_pred_payload)}"
                        if isinstance(race_pred_payload, list)
                        else None
                    ),
                }
            if len(enriched_uds) > 1:
                uds_bytes = json.dumps([enriched_uds]).encode("utf-8")
                resp = _upload_multipart_file(
                    session,
                    f"{base_url}/api/v1/ingest/biometrics",
                    f"UDSFile_{day_str}.json",
                    uds_bytes,
                    "application/json",
                )
                if resp.status_code in (200, 201):
                    biometrics_uploaded += 1
                    try:
                        b_json = resp.json()
                        if b_json.get("dbErrors"):
                            print(f"Biometrics DB warnings ({day_str}): {b_json['dbErrors']}", file=sys.stderr)
                    except Exception:
                        pass
                else:
                    biometrics_failures += 1
                    print(f"UDS upload failed for {day_str}: HTTP {resp.status_code}", file=sys.stderr)

            sleep_payload = _call_optional(lambda d=day_str: garmin_client.get_sleep_data(d))
            if _has_recorded_sleep(sleep_payload):
                if sleep_stream_diag is None:
                    sleep_stream_diag = _inspect_sleep_streams(sleep_payload)
                dto = sleep_payload.get("dailySleepDTO", {})
                # Enrich missing respiration, SpO2, or naps from dedicated Garmin endpoints
                if dto.get("averageRespirationValue") is None:
                    resp_data = _call_optional(lambda d=day_str: garmin_client.get_respiration_data(d))
                    if isinstance(resp_data, dict):
                        avg_r = resp_data.get("avgSleepRespirationValue") or resp_data.get("avgWakingRespirationValue")
                        if isinstance(avg_r, (int, float)):
                            dto["averageRespirationValue"] = round(float(avg_r), 1)
                if dto.get("averageSpO2Value") is None:
                    spo2_data = _call_optional(lambda d=day_str: garmin_client.get_spo2_data(d))
                    if isinstance(spo2_data, dict):
                        avg_s = spo2_data.get("averageSpO2") or spo2_data.get("lowestSpO2")
                        if isinstance(avg_s, (int, float)):
                            dto["averageSpO2Value"] = round(float(avg_s), 1)
                if not dto.get("napTimeSeconds"):
                    naps = _call_optional(lambda d=day_str: garmin_client.get_naps(d))
                    if isinstance(naps, list) and naps:
                        nap_sec = sum(
                            int(n.get("napTimeSec") or n.get("durationInSeconds") or 0)
                            for n in naps
                            if isinstance(n, dict)
                        )
                        if nap_sec > 0:
                            dto["napTimeSeconds"] = nap_sec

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
                    try:
                        b_json = resp.json()
                        if b_json.get("dbErrors"):
                            print(f"Sleep DB warnings ({day_str}): {b_json['dbErrors']}", file=sys.stderr)
                    except Exception:
                        pass
                else:
                    biometrics_failures += 1
                    print(
                        f"Sleep upload failed for {day_str}: HTTP {resp.status_code} ({resp.text[:200]})",
                        file=sys.stderr,
                    )

            hrv_payload = _call_optional(lambda d=day_str: garmin_client.get_hrv_data(d))
            if isinstance(hrv_payload, dict) and isinstance(hrv_payload.get("hrvSummary"), dict):
                hrv_summary = dict(hrv_payload["hrvSummary"])
                hrv_summary.setdefault("calendarDate", day_str)
                hrv_bytes = json.dumps([hrv_summary]).encode("utf-8")
                resp = _upload_multipart_file(
                    session,
                    f"{base_url}/api/v1/ingest/biometrics",
                    f"hrv_{day_str}.json",
                    hrv_bytes,
                    "application/json",
                )
                if resp.status_code in (200, 201):
                    biometrics_uploaded += 1
                    try:
                        b_json = resp.json()
                        if b_json.get("dbErrors"):
                            print(f"HRV DB warnings ({day_str}): {b_json['dbErrors']}", file=sys.stderr)
                    except Exception:
                        pass
                else:
                    biometrics_failures += 1
                    print(f"HRV upload failed for {day_str}: HTTP {resp.status_code}", file=sys.stderr)

        dashboard_weather_check: list[dict[str, Any]] | None = None
        try:
            dash_resp = session.get(f"{base_url}/api/v1/dashboard", timeout=30)
            if dash_resp.status_code == 200:
                dash_json = dash_resp.json()
                dash_workouts = dash_json.get("workouts")
                if isinstance(dash_workouts, list):
                    dashboard_weather_check = [
                        {
                            "id": str(w.get("id", ""))[:8],
                            "date": w.get("local_date"),
                            "sport": w.get("sport_category"),
                            "tempC": w.get("weather_temp_c"),
                            "hum": w.get("weather_humidity_pct"),
                            "windMps": w.get("weather_wind_mps"),
                        }
                        for w in dash_workouts[:3]
                        if isinstance(w, dict)
                    ]
        except Exception:
            pass

        print(
            json.dumps(
                {
                    "activitiesChecked": len(activities),
                    "activityDates": activity_dates,
                    "workoutsUploaded": workouts_uploaded,
                    "workoutsSkippedExisting": workouts_skipped_existing,
                    "workoutsWeatherFound": workouts_weather_found,
                    "workoutsWeatherBackfilled": workouts_weather_backfilled,
                    "workoutsSkippedOversize": skipped_oversize,
                    "workoutFailures": workout_failures,
                    "ingestVersions": sorted(ingest_versions),
                    "updatedWorkoutIds": updated_workout_ids,
                    "firstIngestEntries": first_ingest_entries,
                    "patchDiag": patch_diag,
                    "weatherErrors": weather_errors_all,
                    "biometricsUploaded": biometrics_uploaded,
                    "biometricsFailures": biometrics_failures,
                    "lthrFound": isinstance(lthr_payload, dict) and bool(lthr_payload),
                    "racePredFound": bool(race_pred_payload),
                    "snapshotFoundCount": snapshot_found_count,
                    "todayDiag": today_enriched_diag,
                    "sleepStreamDiag": sleep_stream_diag,
                    "weatherSample": weather_sample_diag,
                    "dashboardWeatherCheck": dashboard_weather_check,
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
