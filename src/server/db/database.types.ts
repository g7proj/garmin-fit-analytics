/**
 * Canonical TypeScript Database Schema Types synced with
 * `supabase/migrations/20261129000100_initial_domain_schema.sql`.
 */

import type { StructuredWorkoutDto } from "@/domain/ingestion/workout-dto";
import type {
  HrZoneSeconds,
  HrvStatus,
  SetType,
  SleepQualityQualifier,
  SourceFormat,
  SportCategory,
} from "@/domain/types/common";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UnitPreference = "metric" | "imperial";
export type BiologicalSex = "male" | "female" | "unspecified";
export type TenantRole = "member" | "instance_admin";
export type GoalPlanSource = "kiprun" | "garmin" | "custom";
export type GoalType = "race" | "time_trial" | "vma_test";
export type GoalStatus = "active" | "completed" | "archived";
export type LapIntensityType =
  | "warmup"
  | "active"
  | "rest"
  | "recovery"
  | "cooldown"
  | "other";

export type HypnogramStageEntry = {
  readonly start_offset_sec: number;
  readonly stage: "deep" | "light" | "rem" | "awake";
};

export type Database = {
  public: {
    Tables: {
      tenant_profiles: {
        Row: {
          id: string;
          user_id: string;
          display_name: string;
          default_timezone: string;
          unit_preference: UnitPreference;
          sex_biological: BiologicalSex;
          resting_hr_fallback_bpm: number | null;
          max_hr_bpm: number;
          lactate_threshold_hr_bpm: number | null;
          ftp_watts: number | null;
          body_mass_kg: number | null;
          role: TenantRole;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          display_name: string;
          default_timezone?: string;
          unit_preference?: UnitPreference;
          sex_biological?: BiologicalSex;
          resting_hr_fallback_bpm?: number | null;
          max_hr_bpm?: number;
          lactate_threshold_hr_bpm?: number | null;
          ftp_watts?: number | null;
          body_mass_kg?: number | null;
          role?: TenantRole;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string;
          default_timezone?: string;
          unit_preference?: UnitPreference;
          sex_biological?: BiologicalSex;
          resting_hr_fallback_bpm?: number | null;
          max_hr_bpm?: number;
          lactate_threshold_hr_bpm?: number | null;
          ftp_watts?: number | null;
          body_mass_kg?: number | null;
          role?: TenantRole;
          updated_at?: string;
        };
        Relationships: [];
      };
      invitation_tokens: {
        Row: {
          id: string;
          user_id: string;
          token_hash: string;
          invited_email: string | null;
          redeemed_by_user_id: string | null;
          expires_at: string;
          redeemed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          token_hash: string;
          invited_email?: string | null;
          redeemed_by_user_id?: string | null;
          expires_at: string;
          redeemed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          invited_email?: string | null;
          redeemed_by_user_id?: string | null;
          expires_at?: string;
          redeemed_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      workouts: {
        Row: {
          id: string;
          user_id: string;
          source_file_hash: string;
          source_format: SourceFormat;
          parser_version: string;
          external_garmin_id: string | null;
          title: string | null;
          notes: string | null;
          sport_category: SportCategory;
          garmin_sport_raw: string | null;
          garmin_sub_sport_raw: string | null;
          started_at: string;
          ended_at: string;
          local_date: string;
          timezone_iana: string;
          elapsed_duration_sec: number;
          moving_duration_sec: number;
          distance_m: number;
          elevation_gain_m: number | null;
          elevation_loss_m: number | null;
          avg_hr_bpm: number | null;
          max_hr_bpm: number | null;
          avg_speed_mps: number | null;
          max_speed_mps: number | null;
          avg_cadence_spm: number | null;
          avg_stride_length_m: number | null;
          avg_vertical_oscillation_mm: number | null;
          avg_ground_contact_time_ms: number | null;
          avg_power_watts: number | null;
          normalized_power_watts: number | null;
          kilocalories: number | null;
          training_effect_aerobic: number | null;
          training_effect_anaerobic: number | null;
          trimp_banister: number | null;
          total_volume_load_kg: number;
          total_sets: number;
          total_reps: number;
          session_rpe: number | null;
          hr_zone_seconds: HrZoneSeconds;
          route_polyline: string | null;
          weather_temp_c: number | null;
          weather_humidity_pct: number | null;
          weather_wind_mps: number | null;
          weather_condition: string | null;
          structured_workout: StructuredWorkoutDto | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          source_file_hash: string;
          source_format: SourceFormat;
          parser_version?: string;
          external_garmin_id?: string | null;
          title?: string | null;
          notes?: string | null;
          sport_category: SportCategory;
          garmin_sport_raw?: string | null;
          garmin_sub_sport_raw?: string | null;
          started_at: string;
          ended_at: string;
          local_date: string;
          timezone_iana?: string;
          elapsed_duration_sec: number;
          moving_duration_sec: number;
          distance_m?: number;
          elevation_gain_m?: number | null;
          elevation_loss_m?: number | null;
          avg_hr_bpm?: number | null;
          max_hr_bpm?: number | null;
          avg_speed_mps?: number | null;
          max_speed_mps?: number | null;
          avg_cadence_spm?: number | null;
          avg_stride_length_m?: number | null;
          avg_vertical_oscillation_mm?: number | null;
          avg_ground_contact_time_ms?: number | null;
          avg_power_watts?: number | null;
          normalized_power_watts?: number | null;
          kilocalories?: number | null;
          training_effect_aerobic?: number | null;
          training_effect_anaerobic?: number | null;
          trimp_banister?: number | null;
          total_volume_load_kg?: number;
          total_sets?: number;
          total_reps?: number;
          session_rpe?: number | null;
          hr_zone_seconds?: HrZoneSeconds;
          route_polyline?: string | null;
          weather_temp_c?: number | null;
          weather_humidity_pct?: number | null;
          weather_wind_mps?: number | null;
          weather_condition?: string | null;
          structured_workout?: StructuredWorkoutDto | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string | null;
          notes?: string | null;
          sport_category?: SportCategory;
          session_rpe?: number | null;
          trimp_banister?: number | null;
          total_volume_load_kg?: number;
          total_sets?: number;
          total_reps?: number;
          weather_temp_c?: number | null;
          weather_humidity_pct?: number | null;
          weather_wind_mps?: number | null;
          weather_condition?: string | null;
          structured_workout?: StructuredWorkoutDto | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      workout_laps: {
        Row: {
          id: string;
          workout_id: string;
          user_id: string;
          lap_index: number;
          started_at: string;
          duration_sec: number;
          distance_m: number;
          avg_speed_mps: number | null;
          avg_hr_bpm: number | null;
          max_hr_bpm: number | null;
          avg_cadence_spm: number | null;
          avg_power_watts: number | null;
          elevation_gain_m: number | null;
          intensity_type: LapIntensityType;
          wkt_step_index: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workout_id: string;
          user_id: string;
          lap_index: number;
          started_at: string;
          duration_sec: number;
          distance_m?: number;
          avg_speed_mps?: number | null;
          avg_hr_bpm?: number | null;
          max_hr_bpm?: number | null;
          avg_cadence_spm?: number | null;
          avg_power_watts?: number | null;
          elevation_gain_m?: number | null;
          intensity_type?: LapIntensityType;
          wkt_step_index?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          intensity_type?: LapIntensityType;
          wkt_step_index?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      workout_streams: {
        Row: {
          id: string;
          workout_id: string;
          user_id: string;
          sample_count: number;
          offset_sec: number[];
          hr_bpm: number[] | null;
          speed_mps: number[] | null;
          cadence_spm: number[] | null;
          power_watts: number[] | null;
          altitude_m: number[] | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workout_id: string;
          user_id: string;
          sample_count: number;
          offset_sec?: number[];
          hr_bpm?: number[] | null;
          speed_mps?: number[] | null;
          cadence_spm?: number[] | null;
          power_watts?: number[] | null;
          altitude_m?: number[] | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          sample_count?: number;
          offset_sec?: number[];
          hr_bpm?: number[] | null;
          speed_mps?: number[] | null;
          cadence_spm?: number[] | null;
          power_watts?: number[] | null;
          altitude_m?: number[] | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      strength_sets: {
        Row: {
          id: string;
          workout_id: string;
          user_id: string;
          set_order: number;
          set_type: SetType;
          exercise_slug: string;
          garmin_category_id: number | null;
          garmin_subcategory_id: number | null;
          garmin_exercise_name_raw: string | null;
          repetitions: number;
          weight_kg: number;
          is_bodyweight_plus_load: boolean;
          active_duration_sec: number | null;
          rest_duration_sec: number | null;
          rpe: number | null;
          is_to_failure: boolean;
          avg_hr_bpm: number | null;
          peak_hr_bpm: number | null;
          estimated_1rm_kg: number | null;
          set_volume_load_kg: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workout_id: string;
          user_id: string;
          set_order: number;
          set_type?: SetType;
          exercise_slug: string;
          garmin_category_id?: number | null;
          garmin_subcategory_id?: number | null;
          garmin_exercise_name_raw?: string | null;
          repetitions?: number;
          weight_kg?: number;
          is_bodyweight_plus_load?: boolean;
          active_duration_sec?: number | null;
          rest_duration_sec?: number | null;
          rpe?: number | null;
          is_to_failure?: boolean;
          avg_hr_bpm?: number | null;
          peak_hr_bpm?: number | null;
          estimated_1rm_kg?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          set_type?: SetType;
          exercise_slug?: string;
          repetitions?: number;
          weight_kg?: number;
          rpe?: number | null;
          is_to_failure?: boolean;
          estimated_1rm_kg?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      sleep_records: {
        Row: {
          id: string;
          user_id: string;
          calendar_date: string;
          sleep_start_at: string;
          sleep_end_at: string;
          timezone_iana: string;
          total_sleep_sec: number;
          deep_sleep_sec: number;
          light_sleep_sec: number;
          rem_sleep_sec: number;
          awake_sec: number;
          nap_total_sec: number;
          sleep_score: number | null;
          sleep_quality_qualifier: SleepQualityQualifier | null;
          avg_overnight_hr_bpm: number | null;
          lowest_overnight_hr_bpm: number | null;
          avg_overnight_hrv_ms: number | null;
          avg_respiration_brpm: number | null;
          avg_spo2_pct: number | null;
          restless_moments_count: number | null;
          hypnogram_stages: HypnogramStageEntry[];
          source_payload_hash: string;
          est_odi3_per_hour: number | null;
          est_odi4_per_hour: number | null;
          spo2_min_pct: number | null;
          spo2_t90_sec: number | null;
          cvhr_index_per_hour: number | null;
          valid_spo2_sec: number | null;
          respiratory_algorithm_version: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          calendar_date: string;
          sleep_start_at: string;
          sleep_end_at: string;
          timezone_iana?: string;
          total_sleep_sec: number;
          deep_sleep_sec?: number;
          light_sleep_sec?: number;
          rem_sleep_sec?: number;
          awake_sec?: number;
          nap_total_sec?: number;
          sleep_score?: number | null;
          sleep_quality_qualifier?: SleepQualityQualifier | null;
          avg_overnight_hr_bpm?: number | null;
          lowest_overnight_hr_bpm?: number | null;
          avg_overnight_hrv_ms?: number | null;
          avg_respiration_brpm?: number | null;
          avg_spo2_pct?: number | null;
          restless_moments_count?: number | null;
          hypnogram_stages?: HypnogramStageEntry[];
          source_payload_hash: string;
          est_odi3_per_hour?: number | null;
          est_odi4_per_hour?: number | null;
          spo2_min_pct?: number | null;
          spo2_t90_sec?: number | null;
          cvhr_index_per_hour?: number | null;
          valid_spo2_sec?: number | null;
          respiratory_algorithm_version?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          total_sleep_sec?: number;
          deep_sleep_sec?: number;
          light_sleep_sec?: number;
          rem_sleep_sec?: number;
          awake_sec?: number;
          nap_total_sec?: number;
          sleep_score?: number | null;
          sleep_quality_qualifier?: SleepQualityQualifier | null;
          avg_overnight_hr_bpm?: number | null;
          lowest_overnight_hr_bpm?: number | null;
          avg_overnight_hrv_ms?: number | null;
          hypnogram_stages?: HypnogramStageEntry[];
          source_payload_hash?: string;
          est_odi3_per_hour?: number | null;
          est_odi4_per_hour?: number | null;
          spo2_min_pct?: number | null;
          spo2_t90_sec?: number | null;
          cvhr_index_per_hour?: number | null;
          valid_spo2_sec?: number | null;
          respiratory_algorithm_version?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      sleep_streams: {
        Row: {
          id: string;
          sleep_record_id: string;
          user_id: string;
          hr_offset_sec: number[];
          hr_bpm: number[];
          spo2_offset_sec: number[];
          spo2_pct: number[];
          spo2_confidence: number[];
          resp_offset_sec: number[];
          resp_brpm: number[];
          movement_offset_sec: number[];
          movement_level: number[];
          hrv_offset_sec: number[];
          hrv_ms: number[];
          stress_offset_sec: number[];
          stress_level: number[];
          breathing_disruption_events: {
            start_offset_sec: number;
            end_offset_sec: number;
            value: number | null;
          }[];
          parser_version: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          sleep_record_id: string;
          user_id: string;
          hr_offset_sec?: number[];
          hr_bpm?: number[];
          spo2_offset_sec?: number[];
          spo2_pct?: number[];
          spo2_confidence?: number[];
          resp_offset_sec?: number[];
          resp_brpm?: number[];
          movement_offset_sec?: number[];
          movement_level?: number[];
          hrv_offset_sec?: number[];
          hrv_ms?: number[];
          stress_offset_sec?: number[];
          stress_level?: number[];
          breathing_disruption_events?: {
            start_offset_sec: number;
            end_offset_sec: number;
            value: number | null;
          }[];
          parser_version?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          hr_offset_sec?: number[];
          hr_bpm?: number[];
          spo2_offset_sec?: number[];
          spo2_pct?: number[];
          spo2_confidence?: number[];
          resp_offset_sec?: number[];
          resp_brpm?: number[];
          movement_offset_sec?: number[];
          movement_level?: number[];
          hrv_offset_sec?: number[];
          hrv_ms?: number[];
          stress_offset_sec?: number[];
          stress_level?: number[];
          breathing_disruption_events?: {
            start_offset_sec: number;
            end_offset_sec: number;
            value: number | null;
          }[];
          parser_version?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      daily_biometrics: {
        Row: {
          id: string;
          user_id: string;
          calendar_date: string;
          resting_hr_bpm: number | null;
          seven_day_avg_rhr_bpm: number | null;
          min_hr_bpm: number | null;
          max_hr_bpm: number | null;
          hrv_overnight_avg_ms: number | null;
          hrv_5min_high_ms: number | null;
          hrv_7d_baseline_ms: number | null;
          hrv_baseline_low_ms: number | null;
          hrv_baseline_high_ms: number | null;
          hrv_status: HrvStatus | null;
          stress_avg: number | null;
          stress_max: number | null;
          stress_rest_sec: number | null;
          stress_low_sec: number | null;
          stress_medium_sec: number | null;
          stress_high_sec: number | null;
          body_battery_charged: number | null;
          body_battery_drained: number | null;
          body_battery_high: number | null;
          body_battery_low: number | null;
          body_battery_wake: number | null;
          steps_count: number | null;
          floors_climbed: number | null;
          active_kilocalories: number | null;
          total_kilocalories: number | null;
          moderate_intensity_min: number | null;
          vigorous_intensity_min: number | null;
          body_mass_kg: number | null;
          body_fat_pct: number | null;
          lean_body_mass_kg: number | null;
          bone_mass_kg: number | null;
          bmr_kcal: number | null;
          vo2max_running: number | null;
          lactate_threshold_hr_bpm: number | null;
          lactate_threshold_pace_sec_per_km: number | null;
          garmin_5k_pred_sec: number | null;
          garmin_10k_pred_sec: number | null;
          garmin_half_pred_sec: number | null;
          garmin_marathon_pred_sec: number | null;
          snapshot_hr_bpm: number | null;
          snapshot_hrv_ms: number | null;
          snapshot_respiration_brpm: number | null;
          snapshot_spo2_pct: number | null;
          snapshot_stress: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          calendar_date: string;
          resting_hr_bpm?: number | null;
          seven_day_avg_rhr_bpm?: number | null;
          min_hr_bpm?: number | null;
          max_hr_bpm?: number | null;
          hrv_overnight_avg_ms?: number | null;
          hrv_5min_high_ms?: number | null;
          hrv_7d_baseline_ms?: number | null;
          hrv_baseline_low_ms?: number | null;
          hrv_baseline_high_ms?: number | null;
          hrv_status?: HrvStatus | null;
          stress_avg?: number | null;
          stress_max?: number | null;
          stress_rest_sec?: number | null;
          stress_low_sec?: number | null;
          stress_medium_sec?: number | null;
          stress_high_sec?: number | null;
          body_battery_charged?: number | null;
          body_battery_drained?: number | null;
          body_battery_high?: number | null;
          body_battery_low?: number | null;
          body_battery_wake?: number | null;
          steps_count?: number | null;
          floors_climbed?: number | null;
          active_kilocalories?: number | null;
          total_kilocalories?: number | null;
          moderate_intensity_min?: number | null;
          vigorous_intensity_min?: number | null;
          body_mass_kg?: number | null;
          body_fat_pct?: number | null;
          lean_body_mass_kg?: number | null;
          bone_mass_kg?: number | null;
          bmr_kcal?: number | null;
          vo2max_running?: number | null;
          lactate_threshold_hr_bpm?: number | null;
          lactate_threshold_pace_sec_per_km?: number | null;
          garmin_5k_pred_sec?: number | null;
          garmin_10k_pred_sec?: number | null;
          garmin_half_pred_sec?: number | null;
          garmin_marathon_pred_sec?: number | null;
          snapshot_hr_bpm?: number | null;
          snapshot_hrv_ms?: number | null;
          snapshot_respiration_brpm?: number | null;
          snapshot_spo2_pct?: number | null;
          snapshot_stress?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          resting_hr_bpm?: number | null;
          seven_day_avg_rhr_bpm?: number | null;
          min_hr_bpm?: number | null;
          max_hr_bpm?: number | null;
          hrv_overnight_avg_ms?: number | null;
          hrv_5min_high_ms?: number | null;
          hrv_7d_baseline_ms?: number | null;
          hrv_baseline_low_ms?: number | null;
          hrv_baseline_high_ms?: number | null;
          hrv_status?: HrvStatus | null;
          stress_avg?: number | null;
          stress_max?: number | null;
          stress_rest_sec?: number | null;
          stress_low_sec?: number | null;
          stress_medium_sec?: number | null;
          stress_high_sec?: number | null;
          body_battery_charged?: number | null;
          body_battery_drained?: number | null;
          body_battery_high?: number | null;
          body_battery_low?: number | null;
          body_battery_wake?: number | null;
          steps_count?: number | null;
          floors_climbed?: number | null;
          active_kilocalories?: number | null;
          total_kilocalories?: number | null;
          moderate_intensity_min?: number | null;
          vigorous_intensity_min?: number | null;
          body_mass_kg?: number | null;
          body_fat_pct?: number | null;
          lean_body_mass_kg?: number | null;
          bone_mass_kg?: number | null;
          bmr_kcal?: number | null;
          vo2max_running?: number | null;
          lactate_threshold_hr_bpm?: number | null;
          lactate_threshold_pace_sec_per_km?: number | null;
          garmin_5k_pred_sec?: number | null;
          garmin_10k_pred_sec?: number | null;
          garmin_half_pred_sec?: number | null;
          garmin_marathon_pred_sec?: number | null;
          snapshot_hr_bpm?: number | null;
          snapshot_hrv_ms?: number | null;
          snapshot_respiration_brpm?: number | null;
          snapshot_spo2_pct?: number | null;
          snapshot_stress?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      ingest_tokens: {
        Row: {
          id: string;
          user_id: string;
          provider: "health_connect";
          label: string;
          token_hash: string;
          token_prefix: string;
          last_used_at: string | null;
          revoked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          provider?: "health_connect";
          label?: string;
          token_hash: string;
          token_prefix: string;
          last_used_at?: string | null;
          revoked_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          label?: string;
          last_used_at?: string | null;
          revoked_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      training_goals: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          plan_source: GoalPlanSource;
          goal_type: GoalType;
          distance_m: number;
          target_time_sec: number | null;
          target_date: string;
          status: GoalStatus;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          plan_source?: GoalPlanSource;
          goal_type?: GoalType;
          distance_m: number;
          target_time_sec?: number | null;
          target_date: string;
          status?: GoalStatus;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          plan_source?: GoalPlanSource;
          goal_type?: GoalType;
          distance_m?: number;
          target_time_sec?: number | null;
          target_date?: string;
          status?: GoalStatus;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      redeem_invitation_token: {
        Args: {
          raw_token_hash: string;
          claiming_email?: string | null;
        };
        Returns: boolean;
      };
      delete_own_account: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      ingest_health_connect_measurements: {
        Args: {
          p_token_hash: string;
          p_entries: Json;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
