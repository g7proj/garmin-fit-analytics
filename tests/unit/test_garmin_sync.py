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
                    "body_water_mass_kg": 44.4,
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
                    "body_water_mass_kg": None,
                    "bmr_kcal": None,
                },
                {
                    "calendar_date": "2026-12-06",
                    "body_mass_kg": 74.0,
                    "body_fat_pct": 12.0,
                    "lean_body_mass_kg": 61.8,
                    "bone_mass_kg": 3.25,
                    "body_water_mass_kg": 44.4,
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
                    "bodyWater": 52.2,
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
                "bodyWater": 52.2,
                "bmrKcal": 1755.0,
            },
        )


if __name__ == "__main__":
    unittest.main()
