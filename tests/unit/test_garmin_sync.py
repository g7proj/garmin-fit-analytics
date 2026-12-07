import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parents[2] / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import garmin_sync  # noqa: E402


class TestGarminBodyCompositionSync(unittest.TestCase):
    def test_extracts_date_weight_list_and_prefers_latest_same_day(self) -> None:
        payload = {
            "dateWeightList": [
                {
                    "calendarDate": "2026-12-01",
                    "weight": 75100.0,
                    "bodyFat": 13.0,
                    "timestampGMT": 1000,
                },
                {
                    "calendarDate": "2026-12-01",
                    "weight": 74800.0,
                    "timestampGMT": 2000,
                },
                {
                    "calendarDate": "2026-12-02",
                    "weight": 74.5,
                    "bodyFat": 12.6,
                    "timestampGMT": 3000,
                },
            ]
        }

        result = garmin_sync._extract_daily_body_composition_map(payload)
        self.assertEqual(
            result["2026-12-01"],
            {"weightGrams": 74800.0, "bodyFatPercentage": 13.0},
        )
        self.assertEqual(
            result["2026-12-02"],
            {"weightGrams": 74500.0, "bodyFatPercentage": 12.6},
        )

    def test_extracts_daily_weight_summaries_and_merges_sources(self) -> None:
        body_comp = {
            "dateWeightList": [
                {
                    "calendarDate": "2026-12-03",
                    "weight": 74300.0,
                    "bodyFat": 12.4,
                    "timestampGMT": 5000,
                }
            ]
        }
        weigh_ins = {
            "dailyWeightSummaries": [
                {
                    "summaryDate": "2026-12-03",
                    "allWeightMetrics": [
                        {"weight": 74500.0, "timestampGMT": 4000},
                    ],
                    "latestWeight": {
                        "weight": 74300.0,
                        "timestampGMT": 5000,
                    },
                },
                {
                    "summaryDate": "2026-12-04",
                    "latestWeight": {
                        "weightKg": 74.1,
                        "bodyFatPercentage": 12.2,
                        "date": 6000,
                    },
                },
            ]
        }

        result = garmin_sync._extract_daily_body_composition_map(body_comp, weigh_ins)
        self.assertEqual(
            result["2026-12-03"],
            {"weightGrams": 74300.0, "bodyFatPercentage": 12.4},
        )
        self.assertEqual(
            result["2026-12-04"],
            {"weightGrams": 74100.0, "bodyFatPercentage": 12.2},
        )

    def test_filters_invalid_dates_weights_and_body_fat(self) -> None:
        payload = {
            "dateWeightList": [
                {"calendarDate": "invalid-date", "weight": 75000},
                {"calendarDate": "2026-12-05", "weight": True},
                {"calendarDate": "2026-12-05", "weight": 5000},  # 5 kg implausible
                {"calendarDate": "2026-12-05", "weight": 450000},  # 450 kg implausible
                {
                    "calendarDate": "2026-12-06",
                    "weight": 74000,
                    "bodyFat": 95.0,  # implausible body fat omitted
                },
            ]
        }

        result = garmin_sync._extract_daily_body_composition_map(payload)
        self.assertNotIn("2026-12-05", result)
        self.assertEqual(result["2026-12-06"], {"weightGrams": 74000.0})

    def test_enrich_daily_record_injects_without_overwriting_uds(self) -> None:
        # Without UDS payload (weight-only day)
        record_only_weight = garmin_sync._enrich_daily_record(
            "2026-12-06",
            None,
            None,
            None,
            None,
            None,
            body_comp_day={"weightGrams": 74200.0, "bodyFatPercentage": 12.1},
        )
        self.assertEqual(record_only_weight["calendarDate"], "2026-12-06")
        self.assertEqual(record_only_weight["weightGrams"], 74200.0)
        self.assertEqual(record_only_weight["bodyFatPercentage"], 12.1)

        # With existing UDS weight/fat fields: must preserve existing UDS values
        record_existing = garmin_sync._enrich_daily_record(
            "2026-12-06",
            {"weightKg": 74.0, "bodyFatPercentage": 11.9, "restingHeartRate": 47},
            None,
            None,
            None,
            None,
            body_comp_day={"weightGrams": 75000.0, "bodyFatPercentage": 13.0},
        )
        self.assertEqual(record_existing["weightKg"], 74.0)
        self.assertNotIn("weightGrams", record_existing)
        self.assertEqual(record_existing["bodyFatPercentage"], 11.9)

    def test_select_app_weights_to_push_skips_garmin_existing_and_out_of_window(self) -> None:
        dashboard_payload = {
            "dailyBiometrics": [
                {"calendar_date": "2026-12-01", "body_mass_kg": 75.0},  # outside window
                {"calendar_date": "2026-12-04", "body_mass_kg": 74.4, "body_fat_pct": 12.2},  # already on Garmin
                {"calendar_date": "2026-12-05", "body_mass_kg": 74.2, "body_fat_pct": None},
                {
                    "calendar_date": "2026-12-06",
                    "body_mass_kg": 74.0,
                    "body_fat_pct": 12.0,
                    "lean_body_mass_kg": 61.8,
                    "bone_mass_kg": 3.25,
                    "bmr_kcal": 1755,
                },
                {"calendar_date": "2026-12-06", "body_mass_kg": 10.0},  # implausible ignored
            ]
        }
        garmin_existing = {"2026-12-04": {"weightGrams": 74400.0}}
        window_dates = {"2026-12-04", "2026-12-05", "2026-12-06"}

        to_push = garmin_sync._select_app_weights_to_push(
            dashboard_payload, garmin_existing, window_dates
        )
        self.assertEqual(
            to_push,
            [
                {
                    "calendar_date": "2026-12-05",
                    "body_mass_kg": 74.2,
                    "body_fat_pct": None,
                    "lean_body_mass_kg": None,
                    "bone_mass_kg": None,
                    "bmr_kcal": None,
                },
                {
                    "calendar_date": "2026-12-06",
                    "body_mass_kg": 74.0,
                    "body_fat_pct": 12.0,
                    "lean_body_mass_kg": 61.8,
                    "bone_mass_kg": 3.25,
                    "bmr_kcal": 1755,
                },
            ],
        )

    def test_extracts_extended_garmin_body_composition_fields(self) -> None:
        payload = {
            "dateWeightList": [
                {
                    "calendarDate": "2026-12-06",
                    "weight": 84300.0,
                    "bodyFat": 22.8,
                    "muscleMass": 65100.0,
                    "boneMass": 3300.0,
                    "basalMet": 1755,
                    "timestampGMT": 9000,
                }
            ]
        }
        result = garmin_sync._extract_daily_body_composition_map(payload)
        self.assertEqual(
            result["2026-12-06"],
            {
                "weightGrams": 84300.0,
                "bodyFatPercentage": 22.8,
                "leanBodyMassKg": 65.1,
                "boneMassKg": 3.3,
                "bmrKcal": 1755.0,
            },
        )


class TestGarminStructuredWorkoutSync(unittest.TestCase):
    def test_extracts_typed_splits_enriched_with_repeat_group_workout_def(self) -> None:
        typed_splits = {
            "splits": [
                {"type": "INTERVAL_WARMUP", "duration": 600.0, "distance": 1800.0, "averageHR": 138},
                {"type": "INTERVAL_ACTIVE", "duration": 240.0, "distance": 1000.0, "averageSpeed": 4.167, "averageHR": 170, "maxHR": 178},
                {"type": "INTERVAL_RECOVERY", "duration": 90.0, "distance": 180.0, "averageHR": 144},
                {"type": "INTERVAL_ACTIVE", "duration": 244.0, "distance": 1000.0, "averageSpeed": 4.098, "averageHR": 174, "maxHR": 182},
                {"type": "INTERVAL_COOLDOWN", "duration": 300.0, "distance": 900.0, "averageHR": 141},
            ]
        }
        workout_def = {
            "workoutName": "Kiprun VMA Mix",
            "workoutSegments": [
                {
                    "workoutSteps": [
                        {
                            "type": "ExecutableStepDTO",
                            "stepOrder": 1,
                            "stepType": {"stepTypeKey": "warmup"},
                            "endCondition": {"conditionTypeKey": "time"},
                            "endConditionValue": 600,
                            "targetType": {"workoutTargetTypeKey": "heart.rate.zone"},
                            "targetValueOne": 125,
                            "targetValueTwo": 145,
                        },
                        {
                            "type": "RepeatGroupDTO",
                            "numberOfIterations": 2,
                            "workoutSteps": [
                                {
                                    "type": "ExecutableStepDTO",
                                    "stepOrder": 2,
                                    "description": "1000m VMA",
                                    "stepType": {"stepTypeKey": "interval"},
                                    "endCondition": {"conditionTypeKey": "distance"},
                                    "endConditionValue": 1000,
                                    "targetType": {"workoutTargetTypeKey": "pace.zone"},
                                    "targetValueOne": 4.25,
                                    "targetValueTwo": 4.05,
                                },
                                {
                                    "type": "ExecutableStepDTO",
                                    "stepOrder": 3,
                                    "stepType": {"stepTypeKey": "recovery"},
                                    "endCondition": {"conditionTypeKey": "time"},
                                    "endConditionValue": 90,
                                },
                            ],
                        },
                    ]
                }
            ],
        }
        patch = garmin_sync._extract_structured_workout_patch(
            typed_splits,
            None,
            activity_meta={"activityName": "Morning Run"},
            workout_def=workout_def,
        )
        self.assertIsNotNone(patch)
        assert patch is not None
        self.assertEqual(patch["source"], "garmin_typed_splits")
        self.assertEqual(patch["workout_name"], "Kiprun VMA Mix")
        self.assertEqual(len(patch["steps"]), 5)
        self.assertEqual(patch["steps"][0]["target_type"], "heart_rate")
        self.assertEqual(patch["steps"][0]["target_hr_low_bpm"], 125)
        self.assertEqual(patch["steps"][1]["intensity_type"], "active")
        self.assertEqual(patch["steps"][1]["step_name"], "1000m VMA")
        self.assertEqual(patch["steps"][1]["planned_distance_m"], 1000.0)
        self.assertEqual(patch["steps"][1]["target_type"], "pace")
        self.assertEqual(patch["steps"][1]["target_pace_low_sec_per_km"], 235)
        self.assertEqual(patch["steps"][1]["target_pace_high_sec_per_km"], 247)

    def test_step_details_fallback_and_ignores_steady_run_rwd_splits(self) -> None:
        steady_only = {"splits": [{"type": "RWD_RUN", "duration": 2400, "distance": 7500}]}
        self.assertIsNone(garmin_sync._extract_structured_workout_patch(steady_only, None))

        step_details = {
            "activityStepDTOs": [
                {"stepType": {"stepTypeKey": "interval"}, "duration": 180, "distance": 750, "averageHR": 172},
                {"stepType": {"stepTypeKey": "rest"}, "duration": 60, "distance": 80, "averageHR": 146},
                {"stepType": {"stepTypeKey": "interval"}, "duration": 182, "distance": 750, "averageHR": 175},
            ]
        }
        fallback = garmin_sync._extract_structured_workout_patch(
            steady_only,
            step_details,
            activity_meta={"activityName": "Kiprun Pyramid"},
        )
        self.assertIsNotNone(fallback)
        assert fallback is not None
        self.assertEqual(fallback["source"], "garmin_step_details")
        self.assertEqual(fallback["workout_name"], "Kiprun Pyramid")
        self.assertEqual(len(fallback["steps"]), 3)

    def test_extracts_nested_workout_id_and_merges_autolap_typed_splits(self) -> None:
        workout_id = garmin_sync._extract_workout_id_from_activity(
            {"activityId": 999},
            {"metadataDTO": {"associatedWorkoutId": 424242}},
        )
        self.assertEqual(workout_id, 424242)

        # Two consecutive 1km splits sharing wktStepIndex=1 must merge into 2000m step
        typed_splits = {
            "splits": [
                {"type": "INTERVAL_WARMUP", "duration": 600.0, "distance": 1800.0, "wktStepIndex": 0},
                {"type": "INTERVAL_ACTIVE", "duration": 240.0, "distance": 1000.0, "averageHR": 170, "maxHR": 176, "wktStepIndex": 1},
                {"type": "INTERVAL_ACTIVE", "duration": 244.0, "distance": 1000.0, "averageHR": 174, "maxHR": 180, "wktStepIndex": 1},
                {"type": "INTERVAL_COOLDOWN", "duration": 300.0, "distance": 850.0, "wktStepIndex": 2},
            ]
        }
        patch = garmin_sync._extract_structured_workout_patch(
            typed_splits,
            None,
            activity_meta={"activityName": "Kiprun 2000m"},
        )
        assert patch is not None
        self.assertEqual(len(patch["steps"]), 3)
        self.assertEqual(patch["steps"][1]["distance_m"], 2000.0)
        self.assertEqual(patch["steps"][1]["duration_sec"], 484.0)
        self.assertEqual(patch["steps"][1]["max_hr_bpm"], 180)


if __name__ == "__main__":
    unittest.main()
