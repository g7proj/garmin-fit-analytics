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


def _map_garmin_split_intensity(raw_type: Any) -> str:
    if isinstance(raw_type, dict):
        raw_type = raw_type.get("stepTypeKey") or raw_type.get("typeKey") or raw_type.get("key")
    text = str(raw_type or "").strip().lower()
    if "warmup" in text or "warm_up" in text:
        return "warmup"
    if "cooldown" in text or "cool_down" in text:
        return "cooldown"
    if "recovery" in text:
        return "recovery"
    if "rest" in text:
        return "rest"
    if "active" in text or "interval" in text:
        return "active"
    return "other"


def _clamp_pace_sec_per_km(speed_mps: Any) -> int | None:
    if not _is_real_number(speed_mps):
        return None
    val = float(speed_mps)
    if val <= 0.5 or val > 15.0:
        return None
    pace = int(round(1000.0 / val))
    return max(90, min(1800, pace))


def _clamp_hr_bpm(raw_hr: Any, upper: int = 240) -> int | None:
    if not _is_real_number(raw_hr):
        return None
    val = int(round(float(raw_hr)))
    return val if 40 <= val <= upper else None


def _extract_workout_step_targets(step_obj: dict[str, Any]) -> dict[str, Any]:
    target_type_obj = step_obj.get("targetType")
    raw_target = (
        target_type_obj.get("workoutTargetTypeKey")
        if isinstance(target_type_obj, dict)
        else target_type_obj
    )
    target_key = str(raw_target or "").strip().lower()
    v1 = step_obj.get("targetValueOne")
    v2 = step_obj.get("targetValueTwo")

    out: dict[str, Any] = {
        "target_type": None,
        "target_pace_low_sec_per_km": None,
        "target_pace_high_sec_per_km": None,
        "target_hr_low_bpm": None,
        "target_hr_high_bpm": None,
    }
    if ("pace" in target_key or "speed" in target_key) and _is_real_number(v1) and _is_real_number(v2):
        p1 = _clamp_pace_sec_per_km(v1)
        p2 = _clamp_pace_sec_per_km(v2)
        if p1 is not None and p2 is not None:
            out["target_type"] = "pace"
            out["target_pace_low_sec_per_km"] = min(p1, p2)
            out["target_pace_high_sec_per_km"] = max(p1, p2)
    elif ("heart" in target_key or "hr" in target_key) and _is_real_number(v1) and _is_real_number(v2):
        h1 = _clamp_hr_bpm(v1, 240)
        h2 = _clamp_hr_bpm(v2, 240)
        if h1 is not None and h2 is not None:
            out["target_type"] = "heart_rate"
            out["target_hr_low_bpm"] = min(h1, h2)
            out["target_hr_high_bpm"] = max(h1, h2)
    return out


def _unroll_workout_steps(raw_steps: Any, out: list[dict[str, Any]]) -> None:
    if not isinstance(raw_steps, list):
        return
    for item in raw_steps:
        if not isinstance(item, dict):
            continue
        item_type = str(item.get("type") or "").lower()
        step_type = item.get("stepType")
        step_key = (
            str(step_type.get("stepTypeKey") or "").lower()
            if isinstance(step_type, dict)
            else str(step_type or "").lower()
        )
        if "repeat" in item_type or step_key == "repeat":
            iters_raw = item.get("numberOfIterations")
            iters = int(iters_raw) if _is_real_number(iters_raw) else 1
            iters = max(1, min(100, iters))
            nested = item.get("workoutSteps")
            for _ in range(iters):
                _unroll_workout_steps(nested, out)
            continue

        end_cond = item.get("endCondition")
        cond_key = (
            str(end_cond.get("conditionTypeKey") or "").lower()
            if isinstance(end_cond, dict)
            else str(end_cond or "").lower()
        )
        cond_val = item.get("endConditionValue")
        planned_dur = (
            round(float(cond_val), 2)
            if "time" in cond_key and _is_real_number(cond_val) and float(cond_val) > 0
            else None
        )
        planned_dist = (
            round(float(cond_val), 2)
            if "distance" in cond_key and _is_real_number(cond_val) and float(cond_val) > 0
            else None
        )
        raw_desc = item.get("description") or item.get("wktStepName")
        step_name = str(raw_desc).strip()[:120] if isinstance(raw_desc, str) and raw_desc.strip() else None
        raw_order = item.get("stepOrder")
        targets = _extract_workout_step_targets(item)
        out.append(
            {
                "step_order": int(raw_order) if _is_real_number(raw_order) else None,
                "step_name": step_name,
                "intensity_type": _map_garmin_split_intensity(step_type),
                "planned_duration_sec": planned_dur,
                "planned_distance_m": planned_dist,
                **targets,
            }
        )


def _extract_workout_id_from_activity(
    act_meta: Any,
    act_detail: Any = None,
) -> Any | None:
    for container in (act_meta, act_detail):
        if not isinstance(container, dict):
            continue
        for key in ("associatedWorkoutId", "workoutId"):
            val = container.get(key)
            if val:
                return val
        for nested_key in ("metadataDTO", "summaryDTO"):
            nested = container.get(nested_key)
            if isinstance(nested, dict):
                for key in ("associatedWorkoutId", "workoutId"):
                    val = nested.get(key)
                    if val:
                        return val
    return None


def _flatten_garmin_workout_steps(workout_def: Any) -> list[dict[str, Any]]:
    if not isinstance(workout_def, dict):
        return []
    segments = workout_def.get("workoutSegments")
    if not isinstance(segments, list):
        return []
    unrolled: list[dict[str, Any]] = []
    for seg in segments:
        if isinstance(seg, dict):
            _unroll_workout_steps(seg.get("workoutSteps"), unrolled)
    return unrolled


def _extract_structured_workout_patch(
    typed_splits: Any,
    step_details: Any,
    activity_meta: Any = None,
    workout_def: Any = None,
) -> dict[str, Any] | None:
    raw_splits: list[dict[str, Any]] = []
    source = "garmin_typed_splits"

    if isinstance(typed_splits, dict) and isinstance(typed_splits.get("splits"), list):
        candidates = [s for s in typed_splits["splits"] if isinstance(s, dict)]
        has_interval_split = any(
            str(s.get("type") or "").upper().startswith("INTERVAL_") for s in candidates
        )
        if has_interval_split:
            raw_splits = candidates

    if not raw_splits:
        source = "garmin_step_details"
        if isinstance(step_details, list):
            raw_splits = [s for s in step_details if isinstance(s, dict)]
        elif isinstance(step_details, dict):
            for key in ("activityStepDTOs", "steps", "stepDetails", "splits"):
                val = step_details.get(key)
                if isinstance(val, list) and val:
                    raw_splits = [s for s in val if isinstance(s, dict)]
                    break

    if len(raw_splits) < 2:
        return None

    planned_steps = _flatten_garmin_workout_steps(workout_def)
    workout_name_raw: Any = None
    if isinstance(workout_def, dict):
        workout_name_raw = workout_def.get("workoutName")
    if not workout_name_raw and isinstance(activity_meta, dict):
        workout_name_raw = activity_meta.get("activityName")
    workout_name = (
        str(workout_name_raw).strip()[:160]
        if isinstance(workout_name_raw, str) and workout_name_raw.strip()
        else None
    )

    steps: list[dict[str, Any]] = []
    for idx, sp in enumerate(raw_splits[:250]):
        intensity = _map_garmin_split_intensity(
            sp.get("type") or sp.get("stepType") or sp.get("intensityType") or sp.get("intensity")
        )
        raw_dur = sp.get("duration")
        if not _is_real_number(raw_dur):
            raw_dur = sp.get("elapsedDuration") or sp.get("movingDuration")
        duration_sec = round(float(raw_dur), 2) if _is_real_number(raw_dur) and float(raw_dur) >= 0 else 0.0

        raw_dist = sp.get("distance") or sp.get("totalDistance")
        distance_m = round(float(raw_dist), 2) if _is_real_number(raw_dist) and float(raw_dist) >= 0 else 0.0

        raw_speed = sp.get("averageSpeed") or sp.get("avgSpeed")
        if _is_real_number(raw_speed) and float(raw_speed) >= 0:
            avg_speed_mps: float | None = round(float(raw_speed), 3)
        elif duration_sec > 0 and distance_m > 0:
            avg_speed_mps = round(distance_m / duration_sec, 3)
        else:
            avg_speed_mps = None

        avg_hr = _clamp_hr_bpm(sp.get("averageHR") or sp.get("avgHR"), 245)
        max_hr = _clamp_hr_bpm(sp.get("maxHR"), 255)
        raw_wkt_idx = sp.get("wktStepIndex")
        wkt_step_index = (
            int(raw_wkt_idx)
            if _is_real_number(raw_wkt_idx) and int(raw_wkt_idx) >= 0
            else None
        )

        # Merge consecutive Auto-Lap splits sharing the exact same non-null wktStepIndex
        if steps and wkt_step_index is not None and steps[-1]["wkt_step_index"] == wkt_step_index:
            prev = steps[-1]
            prev_dur = float(prev["duration_sec"])
            prev_dist = float(prev["distance_m"])
            combined_dur = round(prev_dur + duration_sec, 2)
            combined_dist = round(prev_dist + distance_m, 2)
            prev_hr = prev["avg_hr_bpm"]
            if prev_hr is not None and avg_hr is not None and combined_dur > 0:
                prev["avg_hr_bpm"] = int(
                    round((prev_hr * max(1.0, prev_dur) + avg_hr * max(1.0, duration_sec)) / max(1.0, prev_dur + duration_sec))
                )
            elif avg_hr is not None and prev_hr is None:
                prev["avg_hr_bpm"] = avg_hr
            if max_hr is not None:
                prev["max_hr_bpm"] = (
                    max_hr if prev["max_hr_bpm"] is None else max(prev["max_hr_bpm"], max_hr)
                )
            prev["duration_sec"] = combined_dur
            prev["distance_m"] = combined_dist
            prev["avg_speed_mps"] = (
                round(combined_dist / combined_dur, 3)
                if combined_dur > 0 and combined_dist > 0
                else prev["avg_speed_mps"]
            )
            continue

        step_pos = len(steps)
        # Match unrolled workout_def step sequentially if intensity aligns
        matched_def: dict[str, Any] | None = None
        if step_pos < len(planned_steps):
            candidate_def = planned_steps[step_pos]
            if candidate_def["intensity_type"] == intensity or intensity == "other":
                matched_def = candidate_def
        if matched_def is None and wkt_step_index is not None:
            for candidate_def in planned_steps:
                if candidate_def["step_order"] is not None and candidate_def["step_order"] - 1 == wkt_step_index:
                    matched_def = candidate_def
                    break

        inline_targets = _extract_workout_step_targets(sp)
        raw_step_name = sp.get("description") or sp.get("stepName") or sp.get("wktStepName")
        step_name = (
            str(raw_step_name).strip()[:120]
            if isinstance(raw_step_name, str) and raw_step_name.strip()
            else (matched_def["step_name"] if matched_def else None)
        )

        steps.append(
            {
                "step_index": step_pos,
                "wkt_step_index": wkt_step_index,
                "step_name": step_name,
                "intensity_type": intensity if intensity != "other" or not matched_def else matched_def["intensity_type"],
                "duration_sec": duration_sec,
                "distance_m": distance_m,
                "avg_speed_mps": avg_speed_mps,
                "avg_hr_bpm": avg_hr,
                "max_hr_bpm": max_hr,
                "target_type": inline_targets["target_type"] or (matched_def["target_type"] if matched_def else None),
                "target_pace_low_sec_per_km": inline_targets["target_pace_low_sec_per_km"]
                if inline_targets["target_pace_low_sec_per_km"] is not None
                else (matched_def["target_pace_low_sec_per_km"] if matched_def else None),
                "target_pace_high_sec_per_km": inline_targets["target_pace_high_sec_per_km"]
                if inline_targets["target_pace_high_sec_per_km"] is not None
                else (matched_def["target_pace_high_sec_per_km"] if matched_def else None),
                "target_hr_low_bpm": inline_targets["target_hr_low_bpm"]
                if inline_targets["target_hr_low_bpm"] is not None
                else (matched_def["target_hr_low_bpm"] if matched_def else None),
                "target_hr_high_bpm": inline_targets["target_hr_high_bpm"]
                if inline_targets["target_hr_high_bpm"] is not None
                else (matched_def["target_hr_high_bpm"] if matched_def else None),
                "planned_duration_sec": matched_def["planned_duration_sec"] if matched_def else None,
                "planned_distance_m": matched_def["planned_distance_m"] if matched_def else None,
            }
        )

    if not any(s["intensity_type"] == "active" for s in steps):
        return None

    return {
        "workout_name": workout_name,
        "source": source,
        "steps": steps,
    }


def _extract_vo2_from_metrics_obj(obj: Any) -> float | None:
    mm_obj: dict[str, Any] | None = None
    if isinstance(obj, list) and obj and isinstance(obj[0], dict):
        mm_obj = obj[0]
    elif isinstance(obj, dict):
        mm_obj = obj
    if not isinstance(mm_obj, dict):
        return None
    vo2_src = (
        mm_obj.get("generic")
        if isinstance(mm_obj.get("generic"), dict)
        else mm_obj.get("running")
        if isinstance(mm_obj.get("running"), dict)
        else mm_obj
    )
    vo2 = vo2_src.get("vo2MaxPreciseValue") or vo2_src.get("vo2MaxValue")
    if isinstance(vo2, (int, float)) and vo2 > 0:
        return round(float(vo2), 1)
    return None


def _is_real_number(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool)


def _parse_iso_date(val: Any) -> str | None:
    if not isinstance(val, str):
        return None
    candidate = val.strip()
    if len(candidate) != 10:
        return None
    try:
        dt.date.fromisoformat(candidate)
    except ValueError:
        return None
    return candidate


def _extract_weight_grams(entry: dict[str, Any]) -> float | None:
    for key in ("weightGrams", "weight", "weightKg"):
        raw = entry.get(key)
        if not _is_real_number(raw):
            continue
        val = float(raw)
        if key == "weightKg":
            grams = val * 1000.0 if 20.0 <= val <= 300.0 else val
        elif key == "weight" and val <= 1000.0:
            grams = val * 1000.0
        else:
            grams = val
        if 20_000.0 <= grams <= 300_000.0:
            return grams
    return None


def _extract_body_fat_pct(entry: dict[str, Any]) -> float | None:
    for key in ("bodyFat", "bodyFatPercentage"):
        raw = entry.get(key)
        if not _is_real_number(raw):
            continue
        bf = float(raw)
        if 1.0 <= bf <= 75.0:
            return bf
    return None


def _extract_optional_mass_kg(
    entry: dict[str, Any],
    keys: tuple[str, ...],
    min_kg: float,
    max_kg: float,
) -> float | None:
    for key in keys:
        raw = entry.get(key)
        if not _is_real_number(raw):
            continue
        val = float(raw)
        kg = val / 1000.0 if val > 300.0 else val
        if min_kg <= kg <= max_kg:
            return round(kg, 2)
    return None


def _extract_daily_body_composition_map(
    body_comp_payload: Any,
    weigh_ins_payload: Any = None,
) -> dict[str, dict[str, float]]:
    candidates: list[dict[str, Any]] = []

    if isinstance(body_comp_payload, dict):
        date_weight_list = body_comp_payload.get("dateWeightList")
        if isinstance(date_weight_list, list):
            for item in date_weight_list:
                if isinstance(item, dict):
                    candidates.append(item)

    if isinstance(weigh_ins_payload, dict):
        daily_summaries = weigh_ins_payload.get("dailyWeightSummaries")
        if isinstance(daily_summaries, list):
            for summary in daily_summaries:
                if not isinstance(summary, dict):
                    continue
                summary_date = summary.get("summaryDate") or summary.get("calendarDate")
                nested_items: list[Any] = []
                all_metrics = summary.get("allWeightMetrics")
                if isinstance(all_metrics, list):
                    nested_items.extend(all_metrics)
                latest_weight = summary.get("latestWeight")
                if isinstance(latest_weight, dict):
                    nested_items.append(latest_weight)
                for item in nested_items:
                    if not isinstance(item, dict):
                        continue
                    if item.get("calendarDate") is None and summary_date is not None:
                        candidates.append({**item, "calendarDate": summary_date})
                    else:
                        candidates.append(item)

    best_by_day: dict[str, tuple[float, dict[str, float]]] = {}
    optional_keys = (
        "bodyFatPercentage",
        "leanBodyMassKg",
        "boneMassKg",
        "bmrKcal",
    )
    for entry in candidates:
        day_str = _parse_iso_date(entry.get("calendarDate"))
        if day_str is None:
            continue
        weight_g = _extract_weight_grams(entry)
        if weight_g is None:
            continue
        bf_pct = _extract_body_fat_pct(entry)
        lean_kg = _extract_optional_mass_kg(entry, ("muscleMass", "leanBodyMassKg"), 10.0, 250.0)
        bone_kg = _extract_optional_mass_kg(entry, ("boneMass", "boneMassKg"), 0.5, 20.0)
        bmr_raw = entry.get("basalMet")
        bmr_kcal = (
            round(float(bmr_raw))
            if _is_real_number(bmr_raw) and 500 <= float(bmr_raw) <= 6000
            else None
        )

        ts_raw = entry.get("timestampGMT")
        if not _is_real_number(ts_raw):
            ts_raw = entry.get("date")
        ts = float(ts_raw) if _is_real_number(ts_raw) else 0.0

        metrics: dict[str, float] = {"weightGrams": round(weight_g, 1)}
        if bf_pct is not None:
            metrics["bodyFatPercentage"] = round(bf_pct, 1)
        if lean_kg is not None:
            metrics["leanBodyMassKg"] = lean_kg
        if bone_kg is not None:
            metrics["boneMassKg"] = bone_kg
        if bmr_kcal is not None:
            metrics["bmrKcal"] = float(bmr_kcal)

        existing = best_by_day.get(day_str)
        if existing is None:
            best_by_day[day_str] = (ts, metrics)
            continue

        prev_ts, prev_metrics = existing
        if ts >= prev_ts:
            for opt_key in optional_keys:
                if opt_key not in metrics and opt_key in prev_metrics:
                    metrics[opt_key] = prev_metrics[opt_key]
            best_by_day[day_str] = (ts, metrics)

    return {day: payload for day, (_, payload) in best_by_day.items()}


def _select_app_weights_to_push(
    dashboard_payload: Any,
    garmin_body_comp_by_day: dict[str, dict[str, float]],
    window_dates: set[str],
) -> list[dict[str, Any]]:
    if not isinstance(dashboard_payload, dict) or not window_dates:
        return []

    raw_rows = dashboard_payload.get("dailyBiometrics")
    if not isinstance(raw_rows, list):
        return []

    by_day: dict[str, dict[str, Any]] = {}
    for row in raw_rows:
        if not isinstance(row, dict):
            continue
        day_str = _parse_iso_date(row.get("calendar_date"))
        if day_str is None or day_str not in window_dates or day_str in garmin_body_comp_by_day:
            continue

        raw_mass = row.get("body_mass_kg")
        if not _is_real_number(raw_mass):
            continue
        mass_kg = float(raw_mass)
        if not (20.0 <= mass_kg <= 300.0):
            continue

        raw_fat = row.get("body_fat_pct")
        fat_pct = (
            round(float(raw_fat), 1)
            if _is_real_number(raw_fat) and 1.0 <= float(raw_fat) <= 75.0
            else None
        )
        raw_lean = row.get("lean_body_mass_kg")
        lean_kg = (
            round(float(raw_lean), 2)
            if _is_real_number(raw_lean) and 10.0 <= float(raw_lean) <= 250.0
            else None
        )
        raw_bone = row.get("bone_mass_kg")
        bone_kg = (
            round(float(raw_bone), 2)
            if _is_real_number(raw_bone) and 0.5 <= float(raw_bone) <= 20.0
            else None
        )
        raw_bmr = row.get("bmr_kcal")
        bmr_kcal = (
            int(round(float(raw_bmr)))
            if _is_real_number(raw_bmr) and 500 <= float(raw_bmr) <= 6000
            else None
        )

        by_day[day_str] = {
            "calendar_date": day_str,
            "body_mass_kg": round(mass_kg, 2),
            "body_fat_pct": fat_pct,
            "lean_body_mass_kg": lean_kg,
            "bone_mass_kg": bone_kg,
            "bmr_kcal": bmr_kcal,
        }

    return [by_day[day] for day in sorted(by_day)]


def _enrich_daily_record(
    day_str: str,
    uds_payload: dict[str, Any] | None,
    max_metrics: Any,
    lthr_payload: Any,
    race_pred_payload: Any,
    snapshot_list: Any,
    training_status: Any = None,
    body_comp_day: dict[str, float] | None = None,
) -> dict[str, Any]:
    record: dict[str, Any] = dict(uds_payload) if isinstance(uds_payload, dict) else {}
    record["calendarDate"] = day_str

    # 1. VO2max from get_max_metrics with fallback to get_training_status
    vo2_val = _extract_vo2_from_metrics_obj(max_metrics)
    if vo2_val is None and isinstance(training_status, dict):
        most_recent = training_status.get("mostRecentVO2Max")
        vo2_val = _extract_vo2_from_metrics_obj(most_recent)
    if vo2_val is not None and "vo2MaxValue" not in record:
        record["vo2MaxValue"] = vo2_val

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

    # 5. Body weight & composition from Garmin weight-service
    if isinstance(body_comp_day, dict):
        if (
            "weightGrams" in body_comp_day
            and "weightGrams" not in record
            and "weightKg" not in record
        ):
            record["weightGrams"] = body_comp_day["weightGrams"]
        for key in ("bodyFatPercentage", "leanBodyMassKg", "boneMassKg", "bmrKcal"):
            if key in body_comp_day and key not in record:
                record[key] = int(round(body_comp_day[key])) if key == "bmrKcal" else body_comp_day[key]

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
        downloaded: list[tuple[int, str, bytes, dict[str, Any]]] = []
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
            downloaded.append((act_id, f"activity_{act_id}.zip", raw_zip, act))

        workouts_uploaded = 0
        workouts_skipped_existing = 0
        workouts_weather_backfilled = 0
        workouts_weather_found = 0
        workouts_structured_found = 0
        workouts_structured_backfilled = 0
        workout_failures = 0

        for act_id, filename, raw_zip, act_meta in downloaded:
            raw_weather = _call_optional(lambda a=act_id: garmin_client.get_activity_weather(str(a)))
            weather_patch = _extract_weather_patch(raw_weather)
            if weather_patch:
                workouts_weather_found += 1

            act_type = act_meta.get("activityType")
            type_key = (
                str(act_type.get("typeKey") or "").lower()
                if isinstance(act_type, dict)
                else ""
            )
            structured_patch: dict[str, Any] | None = None
            raw_workout_def: Any = None
            act_detail: Any = None
            if "run" in type_key or "track" in type_key or "trail" in type_key:
                raw_typed = _call_optional(
                    lambda a=act_id: garmin_client.get_activity_typed_splits(str(a))
                )
                raw_steps = None
                if not (
                    isinstance(raw_typed, dict)
                    and isinstance(raw_typed.get("splits"), list)
                    and any(
                        isinstance(s, dict)
                        and str(s.get("type") or "").upper().startswith("INTERVAL_")
                        for s in raw_typed["splits"]
                    )
                ):
                    raw_steps = _call_optional(
                        lambda a=act_id: garmin_client.get_activity_step_details(str(a))
                    )

                workout_id = _extract_workout_id_from_activity(act_meta)
                if not workout_id:
                    act_detail = _call_optional(
                        lambda a=act_id: garmin_client.get_activity(str(a))
                    )
                    workout_id = _extract_workout_id_from_activity(act_meta, act_detail)
                if workout_id:
                    raw_workout_def = _call_optional(
                        lambda wid=workout_id: garmin_client.get_workout_by_id(str(wid))
                    )

                structured_patch = _extract_structured_workout_patch(
                    raw_typed,
                    raw_steps,
                    activity_meta=act_detail if isinstance(act_detail, dict) else act_meta,
                    workout_def=raw_workout_def,
                )
                if structured_patch:
                    workouts_structured_found += 1

            raw_name = (
                (raw_workout_def.get("workoutName") if isinstance(raw_workout_def, dict) else None)
                or (act_detail.get("activityName") if isinstance(act_detail, dict) else None)
                or act_meta.get("activityName")
            )
            activity_name = (
                str(raw_name).strip()[:160]
                if isinstance(raw_name, str) and raw_name.strip()
                else None
            )

            extra_fields: dict[str, str] = {}
            if weather_patch:
                extra_fields["weather"] = json.dumps(weather_patch)
            if structured_patch:
                extra_fields["structured_workout"] = json.dumps(structured_patch)
            if activity_name:
                extra_fields["activity_name"] = activity_name

            resp = _upload_multipart_file(
                session,
                f"{base_url}/api/v1/ingest/workout",
                filename,
                raw_zip,
                "application/zip",
                extra_fields=extra_fields or None,
            )
            if resp.status_code in (200, 201):
                try:
                    up_json = resp.json()
                    imported = int(up_json.get("inserted", 0))
                    skipped_dup = int(up_json.get("skippedDuplicate", 0))
                    weather_updated = int(up_json.get("weatherUpdated", 0))
                    structured_updated = int(up_json.get("structuredUpdated", 0))
                    weather_errs = up_json.get("weatherErrors", [])
                    structured_errs = up_json.get("structuredErrors", [])
                    if isinstance(weather_errs, list) and weather_errs:
                        print(f"Weather DB warnings for {act_id}: {weather_errs}", file=sys.stderr)
                    if isinstance(structured_errs, list) and structured_errs:
                        print(f"Structured workout DB warnings for {act_id}: {structured_errs}", file=sys.stderr)
                    if imported > 0:
                        workouts_uploaded += imported
                    elif skipped_dup > 0:
                        workouts_skipped_existing += skipped_dup
                        workouts_weather_backfilled += weather_updated
                        workouts_structured_backfilled += structured_updated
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
        body_comp_payload: Any = None
        weigh_ins_payload: Any = None
        body_comp_by_day: dict[str, dict[str, float]] = {}
        window_dates: set[str] = set()
        if args.biometrics_days > 0:
            start_day_str = (today - dt.timedelta(days=args.biometrics_days - 1)).isoformat()
            end_day_str = today.isoformat()
            body_comp_payload = _call_optional(
                lambda: garmin_client.get_body_composition(start_day_str, end_day_str)
            )
            weigh_ins_payload = _call_optional(
                lambda: garmin_client.get_weigh_ins(start_day_str, end_day_str)
            )
            body_comp_by_day = _extract_daily_body_composition_map(
                body_comp_payload, weigh_ins_payload
            )

        for offset in range(args.biometrics_days):
            day_str = (today - dt.timedelta(days=offset)).isoformat()
            window_dates.add(day_str)

            uds_payload = _call_optional(lambda d=day_str: garmin_client.get_user_summary(d))
            max_metrics = _call_optional(lambda d=day_str: garmin_client.get_max_metrics(d)) if offset < 7 else None
            training_status = _call_optional(lambda d=day_str: garmin_client.get_training_status(d)) if offset < 7 else None
            snapshot_list = _call_optional(lambda d=day_str: garmin_client.get_health_snapshots(d)) if offset < 7 else None

            enriched_uds = _enrich_daily_record(
                day_str,
                uds_payload if isinstance(uds_payload, dict) else None,
                max_metrics,
                lthr_payload if offset == 0 else None,
                race_pred_payload if offset == 0 else None,
                snapshot_list,
                training_status=training_status,
                body_comp_day=body_comp_by_day.get(day_str),
            )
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

        weights_pushed = 0
        if (
            not args.no_push_weight_to_garmin
            and args.biometrics_days > 0
            and (body_comp_payload is not None or weigh_ins_payload is not None)
        ):
            try:
                dash_resp = session.get(f"{base_url}/api/v1/dashboard", timeout=30)
                if dash_resp.status_code == 200:
                    dash_json = dash_resp.json()
                    for item in _select_app_weights_to_push(
                        dash_json, body_comp_by_day, window_dates
                    ):
                        day_str = str(item["calendar_date"])
                        weight_kg = float(item["body_mass_kg"])
                        body_fat_pct = item["body_fat_pct"]
                        lean_kg = item["lean_body_mass_kg"]
                        bone_kg = item["bone_mass_kg"]
                        bmr_kcal = item["bmr_kcal"]
                        has_extended = any(
                            v is not None
                            for v in (body_fat_pct, lean_kg, bone_kg, bmr_kcal)
                        )
                        ts_iso = f"{day_str}T08:00:00"
                        pushed = False
                        if has_extended:
                            try:
                                garmin_client.add_body_composition(
                                    timestamp=ts_iso,
                                    weight=weight_kg,
                                    percent_fat=body_fat_pct,
                                    bone_mass=bone_kg,
                                    muscle_mass=lean_kg,
                                    basal_met=bmr_kcal,
                                )
                                pushed = True
                            except Exception:
                                pushed = False
                        if not pushed:
                            try:
                                garmin_client.add_weigh_in(
                                    weight=weight_kg,
                                    unitKey="kg",
                                    timestamp=ts_iso,
                                )
                                pushed = True
                            except Exception:
                                pushed = False
                        if pushed:
                            weights_pushed += 1
            except Exception as exc:
                print(
                    f"Garmin weigh-in push-back skipped due to error: {type(exc).__name__}",
                    file=sys.stderr,
                )

        print(
            json.dumps(
                {
                    "activitiesChecked": len(activities),
                    "workoutsUploaded": workouts_uploaded,
                    "workoutsSkippedExisting": workouts_skipped_existing,
                    "workoutsWeatherFound": workouts_weather_found,
                    "workoutsWeatherBackfilled": workouts_weather_backfilled,
                    "workoutsStructuredFound": workouts_structured_found,
                    "workoutsStructuredBackfilled": workouts_structured_backfilled,
                    "workoutsSkippedOversize": skipped_oversize,
                    "workoutFailures": workout_failures,
                    "biometricsUploaded": biometrics_uploaded,
                    "biometricsFailures": biometrics_failures,
                    "bodyCompositionDaysFound": len(body_comp_by_day),
                    "weightsPushedToGarmin": weights_pushed,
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
    sync_parser.add_argument(
        "--no-push-weight-to-garmin",
        action="store_true",
        help="Disable pushing app-only body weights (e.g. from Health Connect) back to Garmin Connect.",
    )
    sync_parser.set_defaults(func=cmd_sync)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
