-- Forward-only migration: Workout Weather, Lactate Threshold, Garmin Race Predictions, and Health Snapshot
-- All columns are nullable and inherit existing table RLS policies.

ALTER TABLE public.workouts
  ADD COLUMN IF NOT EXISTS weather_temp_c NUMERIC(4,1)
    CHECK (weather_temp_c IS NULL OR weather_temp_c BETWEEN -60.0 AND 65.0),
  ADD COLUMN IF NOT EXISTS weather_humidity_pct SMALLINT
    CHECK (weather_humidity_pct IS NULL OR weather_humidity_pct BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS weather_wind_mps NUMERIC(5,2)
    CHECK (weather_wind_mps IS NULL OR weather_wind_mps >= 0),
  ADD COLUMN IF NOT EXISTS weather_condition TEXT;

ALTER TABLE public.daily_biometrics
  ADD COLUMN IF NOT EXISTS lactate_threshold_hr_bpm SMALLINT
    CHECK (lactate_threshold_hr_bpm IS NULL OR lactate_threshold_hr_bpm BETWEEN 80 AND 220),
  ADD COLUMN IF NOT EXISTS lactate_threshold_pace_sec_per_km SMALLINT
    CHECK (lactate_threshold_pace_sec_per_km IS NULL OR lactate_threshold_pace_sec_per_km BETWEEN 120 AND 900),
  ADD COLUMN IF NOT EXISTS garmin_5k_pred_sec INTEGER
    CHECK (garmin_5k_pred_sec IS NULL OR garmin_5k_pred_sec BETWEEN 600 AND 7200),
  ADD COLUMN IF NOT EXISTS garmin_10k_pred_sec INTEGER
    CHECK (garmin_10k_pred_sec IS NULL OR garmin_10k_pred_sec BETWEEN 1200 AND 14400),
  ADD COLUMN IF NOT EXISTS garmin_half_pred_sec INTEGER
    CHECK (garmin_half_pred_sec IS NULL OR garmin_half_pred_sec BETWEEN 2700 AND 28800),
  ADD COLUMN IF NOT EXISTS garmin_marathon_pred_sec INTEGER
    CHECK (garmin_marathon_pred_sec IS NULL OR garmin_marathon_pred_sec BETWEEN 6000 AND 57600),
  ADD COLUMN IF NOT EXISTS snapshot_hr_bpm SMALLINT
    CHECK (snapshot_hr_bpm IS NULL OR snapshot_hr_bpm BETWEEN 25 AND 220),
  ADD COLUMN IF NOT EXISTS snapshot_hrv_ms NUMERIC(6,2)
    CHECK (snapshot_hrv_ms IS NULL OR snapshot_hrv_ms BETWEEN 1 AND 350),
  ADD COLUMN IF NOT EXISTS snapshot_respiration_brpm NUMERIC(4,1)
    CHECK (snapshot_respiration_brpm IS NULL OR snapshot_respiration_brpm BETWEEN 4 AND 50),
  ADD COLUMN IF NOT EXISTS snapshot_spo2_pct NUMERIC(4,1)
    CHECK (snapshot_spo2_pct IS NULL OR snapshot_spo2_pct BETWEEN 50 AND 100),
  ADD COLUMN IF NOT EXISTS snapshot_stress SMALLINT
    CHECK (snapshot_stress IS NULL OR snapshot_stress BETWEEN 0 AND 100);
