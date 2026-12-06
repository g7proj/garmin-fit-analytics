export type Locale = "en" | "it";

export interface MetricTooltipCopy {
  readonly title: string;
  readonly what: string;
  readonly howToRead: string;
  readonly action: string;
}

export type TooltipKey =
  | "acwr"
  | "trimp"
  | "efficiency_factor"
  | "trajectory_forecast"
  | "recovery_correlation"
  | "resting_hr"
  | "sleep_duration"
  | "sleep_score"
  | "sleep_stages"
  | "sleep_efficiency"
  | "sleep_debt_7d"
  | "circadian_consistency"
  | "restorative_sleep"
  | "sleep_hypnogram"
  | "rem_latency"
  | "sleep_waso"
  | "sleep_fragmentation"
  | "deep_continuity"
  | "social_jetlag"
  | "overnight_hrv"
  | "hrv_status"
  | "body_battery_wake"
  | "body_battery_net"
  | "daily_stress"
  | "stress_distribution"
  | "overnight_respiration"
  | "overnight_spo2"
  | "restless_moments"
  | "load_vs_recovery"
  | "daily_steps"
  | "body_mass"
  | "vo2max_running"
  | "zone_calibration"
  | "polarized_mix"
  | "aerobic_decoupling"
  | "hybrid_readiness"
  | "pacing_strategy"
  | "session_rpe"
  | "grade_adjusted_pace"
  | "race_predictions"
  | "body_composition"
  | "sync_garmin"
  | "sleep_hr_curve"
  | "sleep_spo2_curve"
  | "sleep_respiration_curve"
  | "sleep_movement_curve"
  | "sleep_hrv_curve"
  | "resp_screening_overview"
  | "resp_event_odi"
  | "resp_spo2_t90"
  | "resp_cvhr"
  | "workout_pace_curve"
  | "workout_hr_curve"
  | "workout_altitude_curve"
  | "workout_cadence_curve"
  | "workout_power_curve"
  | "bc_weight_ewma"
  | "bc_weekly_rate"
  | "bc_lean_mass"
  | "bc_fat_mass"
  | "bc_bone_mass"
  | "bc_tdee_balance"
  | "bc_recomposition"
  | "bc_body_fat_pct"
  | "weekly_review"
  | "training_goal"
  | "heat_adjusted_ef"
  | "interval_detection"
  | "running_pr_board"
  | "lifting_pr_board"
  | "account_privacy";

export interface UiDictionary {
  readonly headerSubtitle: string;
  readonly signIn: string;
  readonly signOut: string;
  readonly importFiles: string;
  readonly decoding: string;
  readonly clearPreview: string;
  readonly loadSampleWeek: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly tabs: {
    readonly today: string;
    readonly running: string;
    readonly sleep: string;
    readonly wellness: string;
    readonly lifting: string;
  };
  readonly labels: {
    readonly tooltipWhat: string;
    readonly tooltipHow: string;
    readonly tooltipAction: string;
    readonly todayReadiness: string;
    readonly runningLoad: string;
    readonly sleepAndRhr: string;
    readonly recoveryCorrelation: string;
    readonly trajectoryForecast: string;
    readonly zoneCalibration: string;
    readonly weeklyVolume: string;
    readonly aerobicDecoupling: string;
    readonly runningMilestones: string;
    readonly saveProfile: string;
    readonly savingProfile: string;
    readonly savedProfile: string;
    readonly themeSystem: string;
    readonly themeDark: string;
    readonly themeLight: string;
    readonly biometricTrends: string;
    readonly overnightHrv: string;
    readonly restingHeartRate: string;
    readonly sleepDuration: string;
    readonly bodyBatteryWake: string;
    readonly sleepStages: string;
    readonly dailyBiometrics: string;
    readonly noWellnessData: string;
    readonly sleepTargetLabel: string;
    readonly sleepDebt7d: string;
    readonly sleepEfficiency: string;
    readonly restorativeSleep: string;
    readonly circadianConsistency: string;
    readonly overnightRespiration: string;
    readonly loadVsRecovery: string;
    readonly stressDistribution: string;
    readonly dailyWellnessLog: string;
    readonly showMoreDays: string;
    readonly showAllDays: string;
    readonly respirationAlertBadge: string;
    readonly bodyCompositionTitle: string;
    readonly racePredictionsTitle: string;
    readonly trainingPacesLabel: string;
    readonly runComparisonTitle: string;
    readonly runBaselineLabel: string;
    readonly runTargetLabel: string;
    readonly syncAndExportBtn: string;
    readonly garminSyncBtn: string;
    readonly garminSyncQueued: string;
    readonly garminSyncRunning: string;
    readonly garminSyncDone: string;
    readonly garminSyncFailed: string;
    readonly syncModalTitle: string;
    readonly coverageHeatmapTitle: string;
    readonly exportCsvBtn: string;
    readonly exportJsonBtn: string;
    readonly privacySafeExportNote: string;
    readonly sleepScoreLabel: string;
    readonly sleepHypnogramTitle: string;
    readonly sleepCyclesLabel: string;
    readonly remLatencyLabel: string;
    readonly wasoLabel: string;
    readonly fragmentationLabel: string;
    readonly deepContinuityLabel: string;
    readonly socialJetlagLabel: string;
    readonly sleepHistoryTitle: string;
    readonly noSleepData: string;
    readonly noBiometricsData: string;
  };
  readonly tooltips: Record<TooltipKey, MetricTooltipCopy>;
}

export const UI_TRANSLATIONS: Record<Locale, UiDictionary> = {
  en: {
    headerSubtitle: "Running Telemetry & Wellness Analytics · PostgreSQL RLS",
    signIn: "Sign In",
    signOut: "Sign Out",
    importFiles: "Import Garmin Files",
    decoding: "Syncing...",
    clearPreview: "Clear preview data",
    loadSampleWeek: "Load Sample Week",
    emptyTitle: "Drop Garmin exports to inspect running & wellness telemetry",
    emptyBody:
      "Supports .fit, .tcx, .gpx, .zip archives, and Garmin Connect UDSFile / sleep / HRV JSON exports.",
    tabs: {
      today: "Overview",
      running: "Running",
      sleep: "Sleep",
      wellness: "Wellness",
      lifting: "Lifting",
    },
    labels: {
      tooltipWhat: "What it is",
      tooltipHow: "Scale & how to read",
      tooltipAction: "What to do",
      todayReadiness: "Readiness & Balance",
      runningLoad: "Running Workload (ACWR)",
      sleepAndRhr: "Sleep & Resting HR",
      recoveryCorrelation: "Recovery vs. Output Correlation",
      trajectoryForecast: "4–8 Week Trajectory Forecast",
      zoneCalibration: "HR Zone Calibration",
      weeklyVolume: "Weekly Volume & 80/20 Mix",
      aerobicDecoupling: "Aerobic Efficiency & Drift",
      runningMilestones: "Running Benchmarks",
      saveProfile: "Save HR Profile",
      savingProfile: "Saving...",
      savedProfile: "Saved",
      themeSystem: "Auto",
      themeDark: "Dark",
      themeLight: "Light",
      biometricTrends: "Biometric Trends",
      overnightHrv: "Overnight HRV (rMSSD)",
      restingHeartRate: "Resting Heart Rate",
      sleepDuration: "Sleep Duration",
      bodyBatteryWake: "Body Battery at Wake",
      sleepStages: "Sleep Architecture",
      dailyBiometrics: "Daily Biometrics",
      noWellnessData: "No sleep or daily biometric records decoded yet.",
      sleepTargetLabel: "Sleep Target",
      sleepDebt7d: "7d Sleep Debt",
      sleepEfficiency: "Sleep Efficiency",
      restorativeSleep: "Deep + REM",
      circadianConsistency: "Circadian Regularity",
      overnightRespiration: "Overnight Respiration",
      loadVsRecovery: "Training Load (TRIMP) vs. Next-Morning Recovery",
      stressDistribution: "Daily Stress Distribution",
      dailyWellnessLog: "Daily Wellness Log",
      showMoreDays: "Show 14 more days",
      showAllDays: "Show all",
      respirationAlertBadge: "Elevated vs 30d",
      bodyCompositionTitle: "Body Mass & Active Energy",
      racePredictionsTitle: "Race Time Predictions (Riegel)",
      trainingPacesLabel: "Training Paces",
      runComparisonTitle: "Compare Two Runs",
      runBaselineLabel: "Baseline (Run A)",
      runTargetLabel: "Compare (Run B)",
      syncAndExportBtn: "Sync & Export",
      garminSyncBtn: "Sync Garmin",
      garminSyncQueued: "Queued...",
      garminSyncRunning: "Syncing...",
      garminSyncDone: "Synced",
      garminSyncFailed: "Sync failed",
      syncModalTitle: "Sync Status & Privacy-Safe Export",
      coverageHeatmapTitle: "84-Day Telemetry Coverage",
      exportCsvBtn: "Export Daily CSV",
      exportJsonBtn: "Export Aggregate JSON",
      privacySafeExportNote:
        "Exports exclude GPS polylines, start/end coordinates, and personal notes.",
      sleepScoreLabel: "Sleep Score",
      sleepHypnogramTitle: "Overnight Hypnogram (PSG Architecture)",
      sleepCyclesLabel: "Sleep Cycles",
      remLatencyLabel: "REM Latency",
      wasoLabel: "WASO",
      fragmentationLabel: "Fragmentation",
      deepContinuityLabel: "Deep Continuity",
      socialJetlagLabel: "Social Jetlag",
      sleepHistoryTitle: "Sleep Night Log",
      noSleepData: "No sleep records decoded yet.",
      noBiometricsData: "No daily biometric records decoded yet.",
    },
    tooltips: {
      acwr: {
        title: "Acute:Chronic Workload Ratio (ACWR)",
        what: "Compares your last 7 days of training load (Acute) against your 28-day rolling baseline (Chronic) using exponentially weighted averages.",
        howToRead:
          "Scale: < 0.80 (Undertraining / Taper) · 0.80–1.30 (Optimal sweet spot) · 1.31–1.50 (Caution) · > 1.50 (High overload risk).",
        action:
          "Keep weekly mileage increases gradual (~10%). If ACWR > 1.4, swap a hard session for an easy Z2 run or rest.",
      },
      trimp: {
        title: "Banister TRIMP",
        what: "Training Impulse combines workout duration with heart rate reserve intensity into a single physiological load score.",
        howToRead:
          "Scale per run: < 45 (Recovery) · 45–85 (Easy aerobic) · 86–140 (Solid tempo/long) · > 140 (High physiological strain).",
        action:
          "Use TRIMP to compare sessions of different lengths and paces on a single objective scale.",
      },
      efficiency_factor: {
        title: "Running Efficiency Factor (EF)",
        what: "Measures how many meters per minute you run for each heartbeat (Speed in m/min ÷ Avg HR in bpm).",
        howToRead:
          "Scale (flat Z2): 0.90–1.10 (Beginner / rebuild) · 1.10–1.30 (Good aerobic base) · 1.30–1.50 (Trained) · > 1.50 (Competitive). Compare yourself over time.",
        action:
          "Watch the 4–8 week trend: rising EF at the same heart rate means your aerobic engine is getting stronger.",
      },
      trajectory_forecast: {
        title: "4–8 Week OLS Trajectory Forecast",
        what: "Fits a linear regression across your recent runs to project where your Efficiency Factor and pace are heading in +28 days.",
        howToRead:
          "Compares your latest single run against the regression projection. Negative pace slope (-s/km/wk) and positive EF slope (+/wk) indicate improvement.",
        action:
          "Focus on consistent weekly slope rather than day-to-day noise from weather or terrain.",
      },
      recovery_correlation: {
        title: "Recovery vs. Output Correlation (Pearson r)",
        what: "Measures the intra-individual linear relationship between morning recovery markers (RHR, Sleep, HRV) and same-day running efficiency.",
        howToRead:
          "Scale: |r| < 0.15 (Negligible) · 0.15–0.30 (Weak) · 0.30–0.50 (Moderate) · > 0.50 (Strong). For RHR, negative r is expected (lower RHR → higher EF).",
        action:
          "Requires >= 14 paired days. Use moderate/strong correlations to decide when to push intensity vs. prioritize rest.",
      },
      resting_hr: {
        title: "Resting Heart Rate (RHR)",
        what: "Your lowest sustained heart rate during rest/sleep, reflecting autonomic recovery and cardiovascular fitness.",
        howToRead:
          "Scale (trained adults): 40–52 bpm (Well conditioned) · 53–62 bpm (Good/Average) · > 65 bpm (Elevated or detrained). Watch +4 to +7 bpm spikes above your 30d mean.",
        action:
          "If RHR stays elevated for 2+ mornings in a row, keep runs easy in Z1–Z2.",
      },
      sleep_duration: {
        title: "Sleep Duration",
        what: "Total nocturnal sleep time attributed to the morning wake-up date.",
        howToRead:
          "Scale: < 6.0h (Poor recovery) · 6.0–6.9h (Sub-optimal) · 7.0–8.5h (Optimal for runners) · > 8.5h (High recovery demand).",
        action:
          "Track 7-day rolling averages rather than a single short night.",
      },
      sleep_score: {
        title: "Sleep Score (0–100)",
        what: "Composite overnight sleep quality index combining duration, sleep stage balance (Deep/REM), restlessness, and overnight stress.",
        howToRead:
          "Scale: 90–100 (Excellent) · 80–89 (Good) · 60–79 (Fair) · < 60 (Poor restorative quality).",
        action:
          "If your score stays below 70 for 2–3 nights, prioritize sleep hygiene (consistent bedtime, cool room, no late alcohol) before adding training intensity.",
      },
      sleep_stages: {
        title: "Sleep Architecture (Deep, Light, REM, Awake)",
        what: "Distribution of nocturnal sleep phases: Deep drives physical tissue repair and growth hormone release; REM consolidates motor memory and neural recovery; Light bridges cycles.",
        howToRead:
          "Typical adult targets: Deep ~13–23% (60–110 min) · REM ~20–25% (90–120 min) · Light ~50–60% · Awake < 5–10%.",
        action:
          "Low Deep sleep often points to late heavy meals, alcohol, or high evening strain; low REM frequently results from cutting morning sleep short.",
      },
      sleep_efficiency: {
        title: "Sleep Efficiency (%)",
        what: "Percentage of time in bed actually spent asleep: total_sleep ÷ (total_sleep + awake).",
        howToRead:
          "Scale: >= 90% (Compact, restorative sleep) · 85–89% (Normal) · < 85% (Fragmented sleep / frequent awakenings).",
        action:
          "If efficiency drops below 85% despite enough hours in bed, look for thermal discomfort, late caffeine, or evening stress.",
      },
      sleep_debt_7d: {
        title: "7-Day Cumulative Sleep Debt",
        what: "Running sum of (your target sleep − actual sleep) over the last 7 recorded nights.",
        howToRead:
          "<= 0h (Surplus / Well-rested) · +0.1h to +3.0h (Mild debt) · > +3.5h (Accumulated sleep debt impairing aerobic & neuromuscular recovery).",
        action:
          "Pay down > 3h debt with 2–3 earlier bedtimes or a 20–30 min early-afternoon nap before scheduling key threshold sessions.",
      },
      circadian_consistency: {
        title: "Circadian Regularity (Bedtime / Wake SD)",
        what: "Circular standard deviation (in minutes) of your bedtime and wake time over the last 14 nights, measuring social jetlag.",
        howToRead:
          "Scale: < 30 min (Consistent rhythm) · 30–60 min (Moderate drift) · > 60 min (Irregular schedule / social jetlag).",
        action:
          "Anchor your wake-up time within a ±30 min window even on weekends to stabilize HRV and boost Deep/REM efficiency.",
      },
      restorative_sleep: {
        title: "Restorative Sleep Share (Deep + REM %)",
        what: "Combined percentage of total sleep spent in Deep (slow-wave) and REM stages.",
        howToRead:
          "Scale: >= 40% (Strong restorative ratio) · 30–39% (Average) · < 30% (Light-heavy sleep).",
        action:
          "During heavy running or lifting blocks, aim for >= 35–40% Deep+REM by avoiding late-night screens and alcohol.",
      },
      sleep_hypnogram: {
        title: "Overnight Hypnogram & Sleep Cycles (~90 min)",
        what: "Polysomnography-style timeline of sleep stages (Awake, REM, Light, Deep) showing ~90-minute NREM→REM cycles across the night.",
        howToRead:
          "Healthy architecture completes 4–6 cycles: Deep concentrates in the first half of the night; REM lengthens in the second half.",
        action:
          "Look for distinct early Deep blocks and late REM blocks; flat or fragmented cycles point to thermal, dietary, or training stress.",
      },
      rem_latency: {
        title: "REM Latency (min)",
        what: "Minutes elapsed from initial sleep onset until the first REM episode.",
        howToRead:
          "Typical range: 70–120 min. Very short (< 45 min) can indicate accumulated REM sleep debt; very long (> 150 min) often reflects evening stress or alcohol.",
        action:
          "Protect your morning wake-up window (last 90–120 min) where most REM sleep occurs.",
      },
      sleep_waso: {
        title: "WASO (Wake After Sleep Onset)",
        what: "Total minutes spent awake after initially falling asleep, plus awakenings per hour of sleep.",
        howToRead:
          "Scale: < 20 min (Consolidated sleep) · 20–40 min (Mild disruption) · > 40 min (Fragmented sleep).",
        action:
          "High WASO degrades daytime alertness and metabolic recovery even when total sleep hours look normal.",
      },
      sleep_fragmentation: {
        title: "Sleep Fragmentation (Stage Transitions / h)",
        what: "Frequency of sleep stage switches per hour of sleep.",
        howToRead:
          "Lower values (< 6–8/h) indicate smoother, deeper sleep continuity; higher rates (> 10/h) reflect restless, unstable sleep.",
        action:
          "Keep bedroom cool (17–19°C) and avoid late heavy meals to reduce micro-arousals.",
      },
      deep_continuity: {
        title: "Deep Sleep Bout Continuity",
        what: "Average and longest continuous block duration spent in Deep (slow-wave) sleep without interruption.",
        howToRead:
          "Longer bouts (>= 15–25 min average) support stronger growth-hormone release and tissue repair than many brief 3–5 min fragments.",
        action:
          "Avoid late evening intense workouts or alcohol, which fragment slow-wave bouts.",
      },
      social_jetlag: {
        title: "Midpoint of Sleep & Social Jetlag",
        what: "Circular difference in minutes between your weekday (Mon–Fri) and weekend (Sat–Sun) midpoint of sleep.",
        howToRead:
          "Scale: < 30 min (Aligned rhythm) · 30–60 min (Moderate shift) · > 60 min (High social jetlag impairing HRV and glucose regulation).",
        action:
          "Keep weekend wake times within 30–45 min of weekdays to keep your circadian clock synchronized.",
      },
      overnight_hrv: {
        title: "Overnight HRV (rMSSD)",
        what: "Root Mean Square of Successive Differences (in ms) between heartbeats during sleep, reflecting parasympathetic (rest-and-digest) nervous system tone.",
        howToRead:
          "Highly individual (often 30–100+ ms). Compare your 7-day average against your personal baseline band rather than other athletes.",
        action:
          "A drop > 10–15% below your normal band for 2+ days signals systemic fatigue or oncoming illness: keep sessions easy in Z1–Z2.",
      },
      hrv_status: {
        title: "HRV Status",
        what: "Categorical summary comparing your 7-day rolling overnight HRV against your personal 3–9 week baseline range.",
        howToRead:
          "BALANCED (Inside personal baseline: adapting well) · UNBALANCED (Outside normal range) · LOW / POOR (Sustained parasympathetic suppression).",
        action:
          "Green light for quality workouts when BALANCED; reduce intensity and add recovery sleep if status shifts to UNBALANCED or LOW.",
      },
      body_battery_wake: {
        title: "Body Battery at Wake (0–100%)",
        what: "Garmin's energy reserve estimate upon waking, calculated from overnight HRV recharge, sleep quality, and prior-day physiological stress.",
        howToRead:
          "Scale: 80–100 (Fully recharged) · 60–79 (Moderate reserve) · 40–59 (Incomplete recovery) · < 40 (Depleted).",
        action:
          "Schedule key threshold or interval runs on mornings >= 75; if waking < 50 repeatedly, trim volume or take a full rest day.",
      },
      body_battery_net: {
        title: "Net Body Battery Balance (Charged − Drained)",
        what: "Difference between energy recharged and energy expended over the calendar day.",
        howToRead:
          "Positive (+): net energy surplus · Near 0: equilibrium · Negative (−): net daily energy deficit.",
        action:
          "Several consecutive negative days warn that training + life stress exceed recovery capacity.",
      },
      daily_stress: {
        title: "Average Daily Stress (0–100)",
        what: "All-day autonomic stress score derived from beat-to-beat HRV outside of active workouts (excludes exercise periods).",
        howToRead:
          "Scale: 0–25 (Rest / Parasympathetic) · 26–50 (Low stress) · 51–75 (Medium stress) · 76–100 (High sympathetic activation).",
        action:
          "Elevated non-training stress (> 40 avg) competes directly with workout recovery; factor life stress into your weekly training load.",
      },
      stress_distribution: {
        title: "Daily Stress Time Distribution",
        what: "Breakdown of non-workout time spent in Rest, Low, Medium, and High physiological stress zones.",
        howToRead:
          "Aim for a large Rest + Low share (> 70–80%). Prolonged Medium/High stress (> 25%) drains Body Battery even on rest days.",
        action:
          "Use short breathing breaks or an easy walk if Medium/High stress dominates your workday.",
      },
      overnight_respiration: {
        title: "Overnight Respiration Rate (brpm)",
        what: "Average breaths per minute recorded during sleep.",
        howToRead:
          "Normal adult range: 12–18 brpm. Watch your personal 30d baseline: a +1.5 to +2.0 brpm spike is an early systemic stress or illness signal.",
        action:
          "If respiration rises >= +1.5 brpm above your 30d average, keep training strictly Z1–Z2 or rest until it normalizes.",
      },
      overnight_spo2: {
        title: "Overnight Blood Oxygen (SpO2 %)",
        what: "Average peripheral capillary oxygen saturation measured overnight.",
        howToRead:
          "Scale (sea level): 95–100% (Normal) · 92–94% (Mildly low / altitude / watch fit) · < 92% (Low; verify sensor fit).",
        action:
          "Watch multi-day drops at stable altitude rather than single-night sensor artifacts.",
      },
      restless_moments: {
        title: "Restless Moments",
        what: "Count of brief movement/arousal episodes detected during sleep.",
        howToRead:
          "Lower is calmer (typically 0–6). Spikes often mirror late intense exercise, alcohol, or high room temperature.",
        action:
          "Pair with Sleep Efficiency to judge whether awakenings fragmented your recovery.",
      },
      load_vs_recovery: {
        title: "Daily TRIMP Load vs. Next-Morning Recovery",
        what: "Overlays day d total workout TRIMP (bars) against day d+1 morning HRV or Resting HR (line) to show how your body absorbs hard sessions.",
        howToRead:
          "A sharp HRV dip (or RHR spike) the morning after a high-TRIMP day is a normal acute response; prolonged suppression signals incomplete recovery.",
        action:
          "Avoid stacking another high-TRIMP session until next-morning HRV rebounds toward your baseline band.",
      },
      daily_steps: {
        title: "Daily Steps (NEAT Activity)",
        what: "Total daily steps capturing non-exercise activity thermogenesis (NEAT) alongside running volume.",
        howToRead:
          "Scale: < 5,000 (Sedentary) · 7,000–10,000 (Active baseline) · > 12,000 (High daily movement / run days).",
        action:
          "On recovery days, light walking (6,000–8,000 steps) aids circulation without adding musculoskeletal load; avoid long hours on your feet before key races.",
      },
      body_mass: {
        title: "Body Mass (kg)",
        what: "Recorded morning body weight used to contextualize relative running economy, hydration shifts, and fueling adequacy.",
        howToRead:
          "Short-term swings of ±0.5–1.5 kg are usually glycogen and water fluctuations, not tissue change. Evaluate 7–14 day moving averages.",
        action:
          "Watch for sudden post-long-run drops (> 2% body mass) as a sign of under-hydration, and fuel adequately around hard training blocks.",
      },
      vo2max_running: {
        title: "Estimated Running VO2max",
        what: "Maximum rate of oxygen uptake (mL/kg/min) estimated from the relationship between running pace and heart rate on outdoor runs.",
        howToRead:
          "Scale (general runners): 35–44 (Fair/Base) · 45–52 (Good) · 53–60 (Superior) · > 60 (Competitive). Heat and hills can temporarily depress estimates.",
        action:
          "Track multi-month trends rather than single-run fluctuations; combine consistent Z2 volume with 1 weekly VO2max/threshold stimulus to raise it.",
      },
      zone_calibration: {
        title: "Heart Rate Zone Calibration",
        what: "Derives personalized 5-zone HR boundaries from your observed peak HR, resting HR (Karvonen HRR), and estimated lactate threshold (LTHR).",
        howToRead:
          "Karvonen (% HRR) accounts for your resting HR; % LTHR (Friel) anchors Z4–Z5 to sustained threshold effort.",
        action:
          "Save your observed Max HR and Resting HR to calibrate TRIMP and Z1–Z5 charts accurately instead of using the 190 bpm default.",
      },
      polarized_mix: {
        title: "Weekly Volume & 80/20 Polarized Mix",
        what: "Tracks weekly running distance alongside the share of time spent in Low (Z1–Z2), Moderate (Z3), and High (Z4–Z5) intensity.",
        howToRead:
          "Target scale: ~75–85% Low (Z1–Z2) · < 15% Moderate (Z3 grey zone) · ~10–20% High (Z4–Z5).",
        action:
          "If Z3 exceeds 25–30%, slow down your easy days so hard workouts can be truly fast.",
      },
      aerobic_decoupling: {
        title: "Aerobic Decoupling (Cardiac Drift)",
        what: "Compares first-half vs. second-half Efficiency Factor on steady runs >= 30 min. Measures how much HR drifts upward at constant pace.",
        howToRead:
          "Scale: < 3% (Excellent aerobic endurance) · 3–5% (Good / Coupled) · 5–8% (Moderate drift) · > 8% (High drift / fatigue / heat).",
        action:
          "Run easy Z2 sessions at a pace where drift stays under 5%.",
      },
      hybrid_readiness: {
        title: "Readiness Score",
        what: "Composite readiness index combining HRV/RHR deviations, sleep duration/quality, and acute workload balance.",
        howToRead:
          "Scale: 75–100 (Optimal / Green) · 50–74 (Steady aerobic / Amber) · < 50 (Fatigued / Prioritize recovery).",
        action:
          "Use readiness as a daily guardrail alongside how your legs actually feel during warm-up.",
      },
      pacing_strategy: {
        title: "Splits & Pacing Strategy",
        what: "Compares second-half vs. first-half pace and measures lap-to-lap pace regularity (100% - Coefficient of Variation).",
        howToRead:
          "Negative split (< -3 s/km): faster 2nd half · Even (-3 to +3 s/km): steady · Positive (> +3 s/km): slowed down. Consistency > 95% = very steady pacing.",
        action:
          "Aim for even or slightly negative splits on easy, tempo, and race efforts to avoid early lactate buildup.",
      },
      session_rpe: {
        title: "Session RPE (Perceived Exertion 1–10)",
        what: "Borg CR10 subjective effort rating recorded after the run, complementing heart rate when heat, hills, or fatigue skew BPM.",
        howToRead:
          "Scale: 1–3 (Easy recovery/Z2) · 4–6 (Moderate / Tempo) · 7–8 (Hard threshold / Intervals) · 9–10 (Max race effort).",
        action:
          "If an easy pace feels like RPE 6–7, treat it as an early warning of accumulated fatigue.",
      },
      grade_adjusted_pace: {
        title: "Grade Adjusted Pace (GAP)",
        what: "Estimates the equivalent flat-ground pace for hilly runs using Minetti's metabolic energy-cost model for uphill and downhill grade.",
        howToRead:
          "On hilly routes, GAP is faster than raw pace and lets you compare Aerobic Efficiency Factor (GAP EF) fairly against flat sessions.",
        action:
          "Use GAP rather than raw pace to judge effort consistency on rolling terrain.",
      },
      race_predictions: {
        title: "Race Time Predictions & Training Paces",
        what: "Projects equivalent finish times across 5K, 10K, Half Marathon, and Marathon using Riegel's power-law (exponent 1.06) from your fastest 5k/10k benchmark or VO2max.",
        howToRead:
          "Assumes consistent endurance volume for longer distances; Marathon projections require dedicated long-run conditioning.",
        action:
          "Use the derived Easy, Tempo, and Threshold paces as guardrails alongside your calibrated HR zones.",
      },
      body_composition: {
        title: "Body Mass & Active Energy (7d vs 14d)",
        what: "Tracks morning body mass using 7-day vs. 14-day rolling averages alongside 7-day average active kilocalories.",
        howToRead:
          "Daily ±0.5–1.5 kg shifts are usually glycogen/water. Compare the 7d mean against 14d to see true direction.",
        action:
          "Avoid steep deficits during heavy running blocks; keep active energy and sleep aligned.",
      },
      sync_garmin: {
        title: "Garmin Connect Cloud Sync",
        what: "Dispatches the incremental Garmin Connect sync workflow (last 7 days of activities and 5 days of sleep, HRV, and daily biometrics).",
        howToRead:
          "Runs typically take 1–3 minutes in the background. Automatic syncs also run twice daily at 07:00 and 20:00 UTC; a 3-minute cooldown prevents duplicate runs.",
        action:
          "Click Sync Garmin after finishing a workout or waking up to pull fresh data; the dashboard refreshes automatically once complete.",
      },
      sleep_hr_curve: {
        title: "Overnight Heart Rate Curve",
        what: "Heart rate sampled every ~2 minutes throughout the night.",
        howToRead:
          "A steady downward slope reaching its minimum in the first half of the night indicates good parasympathetic recovery. Late-night spikes or flat elevated HR suggest incomplete recovery, late meals, alcohol, or illness.",
        action:
          "Scrub across the chart to correlate HR surges with sleep stages, movement, or oxygen desaturations.",
      },
      sleep_spo2_curve: {
        title: "Overnight Pulse Oximetry (SpO2)",
        what: "Blood oxygen saturation sampled roughly once per minute by your watch's optical Pulse Ox sensor.",
        howToRead:
          "Normal nocturnal SpO2 stays around 95–99%. Brief dips >= 3% below your rolling 2-minute baseline are flagged for respiratory screening; wrist compression or movement can cause false low readings.",
        action:
          "Ensure a snug watch fit above the wrist bone and check if dips coincide with HR surges rather than preceding movement.",
      },
      sleep_respiration_curve: {
        title: "Overnight Respiration Rate",
        what: "Breaths per minute (brpm) derived from heart rate variability (respiratory sinus arrhythmia).",
        howToRead:
          "Typical resting sleep respiration is 12–18 brpm and remains stable across the night. Persistent upward shifts (> +1.5 brpm above baseline) often precede illness or overreaching.",
        action:
          "Look for sudden irregularities or sustained elevation compared to your 7-day average.",
      },
      sleep_movement_curve: {
        title: "Nocturnal Movement (Actigraphy)",
        what: "Wrist accelerometry activity level recorded continuously during sleep.",
        howToRead:
          "Brief movement bursts normally occur during stage transitions or micro-arousals. Frequent high movement fragments deep/REM cycles and helps distinguish real desaturations from sensor-shift artifacts.",
        action:
          "Use movement bars to verify whether an SpO2 dip was preceded by tossing/turning (likely artifact) or followed by an arousal.",
      },
      sleep_hrv_curve: {
        title: "Overnight HRV & Stress Timeline",
        what: "5-minute rMSSD heart rate variability and Garmin physiological stress samples across the night.",
        howToRead:
          "HRV typically rises during deep/REM sleep as parasympathetic tone dominates. Sustained low HRV or high stress bands indicate autonomic strain.",
        action:
          "Prioritize easy aerobic work or rest if overnight HRV remains suppressed below your 7-day baseline.",
      },
      resp_screening_overview: {
        title: "Multi-Signal Respiratory Screening (Exploratory)",
        what: "Combines SpO2 desaturations (>= 3% / >= 4%), Cyclic Variation of Heart Rate (CVHR), and movement/stage arousals to flag apnea-like patterns.",
        howToRead:
          "High confidence requires >= 4% desaturation corroborated by both an HR surge (>= 6 bpm) and an arousal or Garmin disruption marker. Wrist SpO2 (~1/min) cannot measure airflow and tends to underestimate brief events.",
        action:
          "This is an exploratory screening tool, NOT a medical diagnosis. Consult a physician for formal polysomnography if eODI3 >= 15 persists or symptoms (snoring, daytime sleepiness) occur.",
      },
      resp_event_odi: {
        title: "Estimated ODI3 / ODI4 (Events per Hour)",
        what: "Estimated Oxygen Desaturation Index: number of corroborated >= 3% (ODI3) or >= 4% (ODI4) SpO2 drops per hour of valid sleep oximetry.",
        howToRead:
          "Reference screening bands (require >= 4h valid SpO2): < 5/hr Normal, 5–15/hr Mild, 15–30/hr Moderate, >= 30/hr Elevated. Artifact-flagged dips are excluded from eODI3.",
        action:
          "Track multi-night trends rather than a single noisy night; elevated readings warrant medical evaluation.",
      },
      resp_spo2_t90: {
        title: "Hypoxic Burden (T90 & Min SpO2)",
        what: "T90 measures total minutes spent with SpO2 below 90% during sleep, alongside the lowest recorded saturation.",
        howToRead:
          "Healthy sleepers spend 0 minutes below 90%. Prolonged T90 indicates sustained desaturation burden beyond isolated brief dips.",
        action:
          "Verify watch fit first; if T90 > 0 recurs across multiple nights, discuss with a healthcare professional.",
      },
      resp_cvhr: {
        title: "Cyclic Variation of Heart Rate (CVHR)",
        what: "Counts cyclic heart rate troughs followed by >= 6 bpm surges within 25–150s, a classic autonomic signature of post-apneic arousal.",
        howToRead:
          "Because Garmin samples HR every ~2 minutes, CVHR serves as a supporting signal alongside SpO2 rather than a standalone detector.",
        action:
          "Events where both SpO2 desaturation and an HR surge align carry higher screening confidence.",
      },
      workout_pace_curve: {
        title: "Instantaneous Running Pace",
        what: "Running speed converted to minutes per kilometer (min/km) along elapsed workout time.",
        howToRead:
          "Higher points on the chart represent faster pace (lower min/km). Useful for spotting intervals, surges, and late-run fade.",
        action:
          "Compare steady pace segments against heart rate: rising HR at flat pace indicates aerobic cardiac drift.",
      },
      workout_hr_curve: {
        title: "Heart Rate Telemetry",
        what: "Second-by-second or smoothed heart rate (bpm) recorded by wrist optical sensor or chest strap.",
        howToRead:
          "Tracks cardiovascular strain across warm-up, steady work, climbs, and intervals.",
        action:
          "Watch how quickly HR drops during recovery jogs or after the final rep—faster recovery signals good aerobic readiness.",
      },
      workout_altitude_curve: {
        title: "Elevation Profile",
        what: "Barometric or GPS altitude (meters above sea level) across the route.",
        howToRead:
          "Displayed as a shaded elevation profile behind your pace and HR lines so hills explain sudden pace drops or HR spikes.",
        action:
          "Check Grade Adjusted Pace (GAP) on hilly runs before judging raw pace effort.",
      },
      workout_cadence_curve: {
        title: "Running Cadence",
        what: "Step frequency measured in steps per minute (spm, both feet combined).",
        howToRead:
          "Most runners sit around 165–185 spm during steady running and higher during fast reps.",
        action:
          "Look for sharp cadence drops late in long runs, which often signal neuromuscular fatigue or walking breaks.",
      },
      workout_power_curve: {
        title: "Running Power",
        what: "Estimated mechanical power output in Watts (W) combining speed, grade, and vertical/horizontal dynamics.",
        howToRead:
          "Unlike pace, running power responds immediately on hills and headwinds.",
        action:
          "Use power to pace uphill surges evenly without redlining heart rate too early.",
      },
      bc_weight_ewma: {
        title: "EWMA Weight (7d vs. 14d)",
        what: "Exponentially weighted moving average of morning scale readings (7-day fast trend vs. 14-day baseline), smoothing daily hydration, sodium, and glycogen noise.",
        howToRead:
          "Dots show raw daily weigh-ins; the solid indigo curve is the 7d EWMA and the dashed line is the 14d EWMA. 7d below 14d indicates a true downward trend.",
        action:
          "Weigh in under consistent morning conditions (fasted, after using the bathroom) and judge progress from the 7d EWMA rather than single-day spikes.",
      },
      bc_weekly_rate: {
        title: "Weekly Weight Change Rate",
        what: "Rate of body mass change per week (kg/wk and %/wk) derived from the 7d EWMA trajectory over a 5–21 day span (requires >= 5 days of weigh-ins).",
        howToRead:
          "Bands: −0.5 to −0.7%/wk (Sustainable fat loss) · −0.25 to +0.25%/wk (Maintenance / Recomposition) · +0.25 to +0.5%/wk (Controlled lean gain) · < −1.0%/wk (Aggressive deficit).",
        action:
          "If weekly loss exceeds −1.0%/wk while overnight HRV drops, add recovery fuel—especially carbs around key running and lifting sessions.",
      },
      bc_lean_mass: {
        title: "Lean Body Mass (7d BIA Smoothed)",
        what: "7-day rolling mean of non-adipose body mass (skeletal muscle, organs, water, and bone) plus its delta across the selected 30d/90d window.",
        howToRead:
          "Daily BIA readings fluctuate with muscle glycogen and hydration; follow the 7d smoothed curve rather than individual days.",
        action:
          "Prioritize ~1.6–2.2 g/kg daily protein and progressive strength training so lean mass holds steady or climbs during fat loss.",
      },
      bc_fat_mass: {
        title: "Fat Mass (7d BIA Smoothed)",
        what: "7-day rolling average of absolute adipose mass in kg (body weight × body fat %) and its net change over the selected 30d/90d window.",
        howToRead:
          "Tracking fat mass in kg alongside % isolates real fat loss from total weight swings caused by muscle gain or glycogen retention.",
        action:
          "Compare fat delta against lean delta over 4+ weeks to confirm your training block is losing fat rather than muscle tissue.",
      },
      bc_bone_mass: {
        title: "Bone Mass & Latest Body Fat %",
        what: "Estimated skeletal mineral mass in kg from your smart scale's BIA measurement, paired with your latest recorded body fat percentage.",
        howToRead:
          "Typically ~2.5–4.0 kg (roughly 3–5% of body mass) in adults. Bone density changes very slowly over months or years; BIA shows small day-to-day hydration drift.",
        action:
          "Support long-term bone mineral density through consistent weight-bearing running, heavy resistance training, adequate calcium/vitamin D, and avoiding chronic under-fueling.",
      },
      bc_tdee_balance: {
        title: "Estimated TDEE & Implied Daily Balance",
        what: "Total Daily Energy Expenditure estimated as Basal Metabolic Rate (BMR) + 7-day average active Garmin kcal, paired with implied caloric balance (~7,700 kcal/kg × weekly EWMA rate / 7).",
        howToRead:
          "Implied balance reflects your actual real-world weight slope: −300 to −550 kcal/d (Moderate cut) · −150 to +150 kcal/d (Maintenance) · < −750 kcal/d (Aggressive deficit).",
        action:
          "Use Est. TDEE as an anchor, then calibrate daily calories every 2 weeks based on your EWMA weekly rate and overnight HRV.",
      },
      bc_recomposition: {
        title: "Recomposition Chart (7d Lean vs. Fat Mass)",
        what: "Plots 7-day smoothed Lean Mass (emerald) and Fat Mass (amber) on independent vertical scales to highlight directional body composition shifts.",
        howToRead:
          "Ideal recomposition: green line steady/rising while amber line trends down. Both dropping steeply signals an overly aggressive caloric deficit.",
        action:
          "If lean mass trends downward for > 2–3 weeks, slow the caloric deficit and maintain heavy lifting intensity.",
      },
      bc_body_fat_pct: {
        title: "Body Fat Percentage Trend",
        what: "Daily body fat % readings (amber line) compared against the window mean (dashed line).",
        howToRead:
          "Consumer BIA scales are reliable for multi-week directional trends even if absolute % has a fixed offset vs. DEXA. Evaluate shifts over 14–30+ days.",
        action:
          "Step on the scale at the same time each morning before food or water so BIA impedance stays comparable.",
      },
      weekly_review: {
        title: "Weekly Review (Monday–Sunday)",
        what: "Consolidates your full Mon–Sun training block across running mileage, 80/20 zone intensity mix, lifting volume load, TRIMP, sleep, HRV/RHR, and mean body mass with week-over-week deltas.",
        howToRead:
          "Use the arrows to step back week by week. Compare running distance & TRIMP jumps (> +10–15%/wk) against overnight HRV and sleep duration to spot overload early.",
        action:
          "Review every Sunday evening: if HRV trends down while TRIMP climbs, plan an extra easy Z2 day before starting Monday's quality workouts.",
      },
      training_goal: {
        title: "Target Race / Test & Plan Coordinator",
        what: "Links your external running plan target (e.g., Kiprun Pacer race or VMA/10K time trial) with your physiological race projection (Riegel/VO2max) and systemic recovery.",
        howToRead:
          "Displays countdown, current macrocycle phase (Base, Build, Peak, Taper <= 14d), and whether your current fitness projection matches your target pace.",
        action:
          "During the final 14-day Taper window, protect leg freshness by trimming lower-body strength volume while keeping intensity crisp.",
      },
      heat_adjusted_ef: {
        title: "Heat- & Humidity-Normalized Pace and EF",
        what: "Estimates the equivalent cool-weather pace and Aerobic Efficiency Factor (EF) by combining ambient temperature and dew point (°F thermal sum).",
        howToRead:
          "Thermal load bands (Temp °F + Dew Point °F): < 110 Optimal (0% penalty) · 110–130 Mild/Moderate (~0.5–3%) · 130–150 High (~3–6.5%) · >= 150 Extreme (> 6.5%).",
        action:
          "In summer heat, compare Heat-Adj EF rather than raw EF so elevated heart rate from thermoregulation isn't misread as lost fitness.",
      },
      interval_detection: {
        title: "Structured Garmin/Kiprun Workout & Interval Analysis",
        what: "Recovers structured Garmin/Kiprun workout steps, Auto-Lap-merged repeats, and 1Hz velocity surges, including prescribed pace/HR targets across uniform, pyramid, and mixed-block sessions.",
        howToRead:
          "Target Hit % evaluates how many repeats stayed inside your Kiprun/Garmin pace or HR zone. On uniform sets, Pace Fade % compares the second half vs. first half (<= 0% = even/negative split); mixed blocks suppress Fade %.",
        action:
          "Respect Kiprun recovery targets and avoid exceeding fast target bounds on early blocks so quality holds through the closing set.",
      },
      running_pr_board: {
        title: "Running Personal Records & Progression",
        what: "Scans contiguous lap windows and whole-run efforts to track your fastest 1K, 5K, 10K, Half Marathon, Best Aerobic Efficiency (EF), and Longest Run over time.",
        howToRead:
          "Green 30d PR badges flag benchmarks set within the last 30 days. Select any tile to inspect chronological PR breakthroughs.",
        action:
          "Use Best EF and 5K/10K progressions together: faster pace at steady/lower HR confirms real aerobic fitness gains before a race.",
      },
      lifting_pr_board: {
        title: "Lifting Personal Records & Strength Progression",
        what: "Tracks estimated 1RM, peak load lifted, Best 3RM, Best 5RM, and body-weight normalized ratios (×BW, ×LBM, DOTS) per exercise.",
        howToRead:
          "Warmup sets are excluded. Select an exercise card to inspect session-by-session e1RM progression with highlighted PR breakthroughs.",
        action:
          "Track e1RM alongside 3RM/5RM so hybrid hypertrophy and strength cycles improve without overtaxing running recovery.",
      },
      account_privacy: {
        title: "Account Isolation, Data Portability & Erasure",
        what: "Every workout, sleep stage, and GPS track is isolated by PostgreSQL FORCE ROW LEVEL SECURITY, stored without external analytics trackers, and exportable as structured JSON.",
        howToRead:
          "Instance administrators can issue single-use SHA-256-hashed invitation tokens. Deleting your account atomically cascades across auth.users and erases all tenant records.",
        action:
          "Export a full JSON archive (including 1Hz/sleep streams if needed) before exercising irreversible Right to Erasure.",
      },
    },
  },
  it: {
    headerSubtitle: "Telemetria Corsa & Wellness · PostgreSQL RLS",
    signIn: "Accedi",
    signOut: "Esci",
    importFiles: "Importa File Garmin",
    decoding: "Sincronizzo...",
    clearPreview: "Pulisci anteprima",
    loadSampleWeek: "Carica Settimana Demo",
    emptyTitle: "Carica gli export Garmin per analizzare corsa e wellness",
    emptyBody:
      "Supporta file .fit, .tcx, .gpx, archivi .zip e JSON Garmin Connect (UDSFile, sonno, HRV).",
    tabs: {
      today: "Panoramica",
      running: "Corsa",
      sleep: "Sonno",
      wellness: "Wellness",
      lifting: "Pesi",
    },
    labels: {
      tooltipWhat: "Cos'è",
      tooltipHow: "Scala & lettura",
      tooltipAction: "Cosa fare",
      todayReadiness: "Prontezza & Equilibrio",
      runningLoad: "Carico Corsa (ACWR)",
      sleepAndRhr: "Sonno & FC a Riposo",
      recoveryCorrelation: "Correlazione Recupero vs. Resa",
      trajectoryForecast: "Proiezione 4–8 Settimane",
      zoneCalibration: "Calibrazione Zone FC",
      weeklyVolume: "Volume Settimanale & Mix 80/20",
      aerobicDecoupling: "Efficienza Aerobica & Deriva",
      runningMilestones: "Riferimenti Corsa",
      saveProfile: "Salva Profilo FC",
      savingProfile: "Salvataggio...",
      savedProfile: "Salvato",
      themeSystem: "Auto",
      themeDark: "Scuro",
      themeLight: "Chiaro",
      biometricTrends: "Trend Biometrici",
      overnightHrv: "HRV Notturna (rMSSD)",
      restingHeartRate: "FC a Riposo (RHR)",
      sleepDuration: "Durata del Sonno",
      bodyBatteryWake: "Body Battery al Risveglio",
      sleepStages: "Architettura del Sonno",
      dailyBiometrics: "Biometria Giornaliera",
      noWellnessData: "Nessun dato di sonno o biometria giornaliera ancora caricato.",
      sleepTargetLabel: "Target Sonno",
      sleepDebt7d: "Debito Sonno 7g",
      sleepEfficiency: "Efficienza Sonno",
      restorativeSleep: "Profondo + REM",
      circadianConsistency: "Regolarità Circadiana",
      overnightRespiration: "Respirazione Notturna",
      loadVsRecovery: "Carico (TRIMP) vs. Recupero Mattina Dopo",
      stressDistribution: "Distribuzione Stress Giornaliero",
      dailyWellnessLog: "Diario Wellness Giornaliero",
      showMoreDays: "Mostra altri 14 giorni",
      showAllDays: "Mostra tutto",
      respirationAlertBadge: "In rialzo vs 30g",
      bodyCompositionTitle: "Peso Corporeo & Energia Attiva",
      racePredictionsTitle: "Stima Tempi Gara (Riegel)",
      trainingPacesLabel: "Ritmi Allenamento",
      runComparisonTitle: "Confronto Diretto tra Due Corse",
      runBaselineLabel: "Riferimento (Corsa A)",
      runTargetLabel: "Confronto (Corsa B)",
      syncAndExportBtn: "Sync & Export",
      garminSyncBtn: "Sincronizza Garmin",
      garminSyncQueued: "In coda...",
      garminSyncRunning: "Sincronizzo...",
      garminSyncDone: "Aggiornato",
      garminSyncFailed: "Sync fallito",
      syncModalTitle: "Stato Sync & Export Sicuro",
      coverageHeatmapTitle: "Copertura Dati Ultimi 84 Giorni",
      exportCsvBtn: "Esporta CSV Giornaliero",
      exportJsonBtn: "Esporta JSON Aggregato",
      privacySafeExportNote:
        "Gli export escludono tracce GPS, coordinate di partenza/arrivo e note personali.",
      sleepScoreLabel: "Punteggio Sonno",
      sleepHypnogramTitle: "Ipnogramma Notturno (Architettura PSG)",
      sleepCyclesLabel: "Cicli Sonno",
      remLatencyLabel: "Latenza REM",
      wasoLabel: "WASO",
      fragmentationLabel: "Frammentazione",
      deepContinuityLabel: "Continuità Profondo",
      socialJetlagLabel: "Social Jetlag",
      sleepHistoryTitle: "Storico Notti",
      noSleepData: "Nessun record del sonno ancora caricato.",
      noBiometricsData: "Nessun record di biometria giornaliera ancora caricato.",
    },
    tooltips: {
      acwr: {
        title: "Rapporto Carico Acuto:Cronico (ACWR)",
        what: "Confronta il carico degli ultimi 7 giorni (Acuto) con la tua media mobile degli ultimi 28 giorni (Cronico) tramite media esponenziale.",
        howToRead:
          "Scala: < 0.80 (Scarico / Poco volume) · 0.80–1.30 (Fascia ottimale) · 1.31–1.50 (Attenzione) · > 1.50 (Alto rischio sovraccarico).",
        action:
          "Aumenta il chilometraggio gradualmente (~10%/sett). Se ACWR > 1.4, sostituisci un lavoro intenso con una corsa facile in Z2.",
      },
      trimp: {
        title: "Banister TRIMP",
        what: "Training Impulse unisce durata dell'uscita e intensità sulla riserva cardiaca in un unico punteggio di carico fisiologico.",
        howToRead:
          "Scala per seduta: < 45 (Recupero) · 45–85 (Aerobico facile) · 86–140 (Medio / Lungo) · > 140 (Carico elevato).",
        action:
          "Usalo per confrontare sedute di durata e passo diversi su una scala oggettiva comune.",
      },
      efficiency_factor: {
        title: "Efficiency Factor (EF)",
        what: "Indica quanti metri al minuto corri per ogni battito cardiaco (Velocità in m/min ÷ FC media in bpm).",
        howToRead:
          "Scala (corsa Z2 in piano): 0.90–1.10 (Base iniziale) · 1.10–1.30 (Buona efficienza amatoriale) · 1.30–1.50 (Ben allenato) · > 1.50 (Avanzato).",
        action:
          "Osserva il trend su 4–8 settimane: se l'EF sale a parità di battiti, la tua base aerobica sta migliorando.",
      },
      trajectory_forecast: {
        title: "Proiezione Lineare 4–8 Settimane",
        what: "Calcola la regressione lineare sulle tue corse recenti per stimare l'andamento di EF e passo tra +28 giorni.",
        howToRead:
          "Confronta il valore dell'ultima corsa con la proiezione della retta. Pendenza passo negativa (-s/km/sett) e EF positivo (+/sett) indicano progresso.",
        action:
          "Guarda la pendenza costante nel tempo più che la singola uscita isolata.",
      },
      recovery_correlation: {
        title: "Correlazione Recupero vs. Resa (Pearson r)",
        what: "Misura il legame lineare tra i parametri di recupero (RHR, Sonno, HRV) e l'Efficiency Factor della corsa nello stesso giorno.",
        howToRead:
          "Scala: |r| < 0.15 (Trascurabile) · 0.15–0.30 (Debole) · 0.30–0.50 (Moderata) · > 0.50 (Forte). Per RHR un valore negativo è positivo (RHR più bassa → EF più alto).",
        action:
          "Richiede >= 14 giorni accoppiati. Quando emerge una correlazione chiara, usala per decidere quando spingere o recuperare.",
      },
      resting_hr: {
        title: "Frequenza Cardiaca a Riposo (RHR)",
        what: "La frequenza cardiaca minima sostenuta a riposo/sonno, indicatore di recupero autonomico e forma aerobica.",
        howToRead:
          "Scala (adulti attivi): 40–52 bpm (Ottima condizione) · 53–62 bpm (Buona / Nella media) · > 65 bpm (Elevata o poco allenato). Occhio a picchi di +4 / +7 bpm sulla media 30g.",
        action:
          "Se la RHR resta alta per 2+ mattine di fila, mantieni le corse facili in Z1–Z2.",
      },
      sleep_duration: {
        title: "Durata del Sonno",
        what: "Ore totali di sonno notturno attribuite alla mattina del risveglio.",
        howToRead:
          "Scala: < 6.0h (Insufficiente) · 6.0–6.9h (Discreto / Sotto media) · 7.0–8.5h (Ottimale per chi corre) · > 8.5h (Alto bisogno di recupero).",
        action:
          "Valuta la media settimanale più che una singola notte corta.",
      },
      sleep_score: {
        title: "Punteggio Sonno (Sleep Score 0–100)",
        what: "Indice sintetico della qualità del sonno notturno basato su durata, equilibrio delle fasi (Profondo/REM), agitazione e stress notturno.",
        howToRead:
          "Scala: 90–100 (Eccellente) · 80–89 (Buono) · 60–79 (Discreto) · < 60 (Recupero insufficiente).",
        action:
          "Se resta sotto 70 per 2–3 notti consecutive, cura l'igiene del sonno (orari regolari, stanza fresca, stop alcol la sera) prima di aggiungere lavori intensi.",
      },
      sleep_stages: {
        title: "Fasi del Sonno (Profondo, Leggero, REM, Sveglio)",
        what: "Ripartizione della notte: il sonno Profondo guida il recupero muscolare e ormonale; il REM consolida memoria motoria e sistema nervoso; il Leggero collega i cicli.",
        howToRead:
          "Riferimenti tipici: Profondo ~13–23% (60–110 min) · REM ~20–25% (90–120 min) · Leggero ~50–60% · Sveglio < 5–10%.",
        action:
          "Poco sonno Profondo indica spesso pasti pesanti tardi, alcol o allenamenti serali intensi; poco REM deriva spesso da sveglie troppo anticipate.",
      },
      sleep_efficiency: {
        title: "Efficienza del Sonno (%)",
        what: "Percentuale del tempo a letto effettivamente trascorsa dormendo: sonno_totale ÷ (sonno_totale + veglia).",
        howToRead:
          "Scala: >= 90% (Sonno compatto e continuo) · 85–89% (Normale) · < 85% (Sonno frammentato / molti risvegli).",
        action:
          "Se scende sotto l'85% pur andando a letto presto, controlla temperatura della stanza, caffeina tardiva o stress serale.",
      },
      sleep_debt_7d: {
        title: "Debito di Sonno Cumulativo (7 giorni)",
        what: "Somma su 7 notti della differenza tra il tuo target di sonno e le ore effettivamente dormite.",
        howToRead:
          "<= 0h (Surplus / Ben riposato) · +0.1h..+3.0h (Debito lieve) · > +3.5h (Debito accumulato che frena il recupero aerobico e muscolare).",
        action:
          "Riduci un debito > 3h anticipando l'orario di sonno per 2–3 sere o inserendo un pisolino di 20–30 min prima dei lavori chiave.",
      },
      circadian_consistency: {
        title: "Regolarità Circadiana (DS Orari Sonno/Sveglia)",
        what: "Deviazione standard circolare (in minuti) degli orari di addormentamento e risveglio nelle ultime 14 notti (misura il social jetlag).",
        howToRead:
          "Scala: < 30 min (Ritmo regolare) · 30–60 min (Variabilità moderata) · > 60 min (Orari irregolari / social jetlag).",
        action:
          "Mantieni l'ora della sveglia entro ±30 min anche nel weekend per stabilizzare HRV e aumentare sonno Profondo/REM.",
      },
      restorative_sleep: {
        title: "Quota Sonno Riparatore (Profondo + REM %)",
        what: "Percentuale combinata del sonno totale trascorsa nelle fasi Profondo e REM.",
        howToRead:
          "Scala: >= 40% (Ottima quota ristoratrice) · 30–39% (Nella media) · < 30% (Prevalenza di sonno leggero).",
        action:
          "Nei blocchi di carico intenso punta a >= 35–40% evitando schermi e alcol nelle 2 ore prima di dormire.",
      },
      sleep_hypnogram: {
        title: "Ipnogramma Notturno & Cicli (~90 min)",
        what: "Grafico a gradini in stile polisonnografia (Sveglio, REM, Leggero, Profondo) che mostra i cicli NREM→REM lungo la notte.",
        howToRead:
          "Un sonno sano completa 4–6 cicli: il Profondo domina la prima metà della notte, mentre il REM si allunga nella seconda metà.",
        action:
          "Verifica la presenza di blocchi Profondo iniziali e REM finali: cicli piatti o spezzati indicano stress termico, alimentare o da carico.",
      },
      rem_latency: {
        title: "Latenza REM (min)",
        what: "Minuti trascorsi dall'addormentamento fino al primo episodio di sonno REM.",
        howToRead:
          "Range tipico: 70–120 min. Valori molto brevi (< 45 min) indicano spesso debito REM accumulato; valori lunghi (> 150 min) stress serale o alcol.",
        action:
          "Proteggi l'ultima parte della notte (ultimi 90–120 min prima della sveglia) in cui si concentra il REM.",
      },
      sleep_waso: {
        title: "WASO (Veglia Dopo l'Addormentamento)",
        what: "Minuti totali trascorsi svegli dopo essersi addormentati, insieme ai risvegli per ora di sonno.",
        howToRead:
          "Scala: < 20 min (Sonno compatto) · 20–40 min (Disturbo lieve) · > 40 min (Sonno frammentato).",
        action:
          "Un WASO elevato riduce lucidità diurna e recupero metabolico anche quando le ore totali a letto sembrano sufficienti.",
      },
      sleep_fragmentation: {
        title: "Frammentazione (Transizioni / ora)",
        what: "Numero di cambi di fase del sonno per ogni ora dormita.",
        howToRead:
          "Valori bassi (< 6–8/h) indicano buona stabilità; valori alti (> 10/h) segnalano microrisvegli frequenti.",
        action:
          "Mantieni la stanza fresca (17–19°C) ed evita pasti pesanti tardivi per ridurre le transizioni.",
      },
      deep_continuity: {
        title: "Continuità del Sonno Profondo",
        what: "Durata media e massima dei blocchi continui in fase Profonda senza interruzioni.",
        howToRead:
          "Blocchi lunghi (media >= 15–25 min) favoriscono il picco di ormone della crescita e la riparazione tissutale più di tanti micro-frammenti.",
        action:
          "Evita allenamenti intensi tardi la sera o alcolici, che spezzettano il sonno ad onde lente.",
      },
      social_jetlag: {
        title: "Punto Medio del Sonno & Social Jetlag",
        what: "Differenza circolare (in minuti) tra l'orario di metà notte nei giorni feriali (Lun–Ven) e nel weekend (Sab–Dom).",
        howToRead:
          "Scala: < 30 min (Ritmo allineato) · 30–60 min (Sfasamento moderato) · > 60 min (Social jetlag elevato con impatto su HRV e metabolismo).",
        action:
          "Mantieni la sveglia del weekend entro 30–45 min rispetto ai giorni lavorativi.",
      },
      overnight_hrv: {
        title: "HRV Notturna (rMSSD)",
        what: "Variabilità della frequenza cardiaca tra battiti consecutivi durante il sonno (in ms): misura il tono del sistema nervoso parasimpatico (recupero).",
        howToRead:
          "Valore strettamente individuale (spesso 30–100+ ms). Confronta la media 7g con la tua fascia basale personale, non con altri atleti.",
        action:
          "Un calo > 10–15% sotto la tua fascia per 2+ giorni indica fatica sistemica o malessere in arrivo: mantieni le uscite facili in Z1–Z2.",
      },
      hrv_status: {
        title: "Stato HRV",
        what: "Classificazione della media HRV degli ultimi 7 giorni rispetto alla tua fascia basale personale delle ultime settimane.",
        howToRead:
          "BALANCED (Nella fascia: buon adattamento) · UNBALANCED (Fuori fascia) · LOW / POOR (Soppressione parasimpatica prolungata).",
        action:
          "Via libera ai lavori di qualità quando è BALANCED; riduci l'intensità e aggiungi ore di sonno se scende su UNBALANCED o LOW.",
      },
      body_battery_wake: {
        title: "Body Battery al Risveglio (0–100%)",
        what: "Stima Garmin della riserva energetica al mattino, combinando ricarica HRV notturna, qualità del sonno e stress del giorno precedente.",
        howToRead:
          "Scala: 80–100 (Piena ricarica) · 60–79 (Riserva buona) · 40–59 (Recupero parziale) · < 40 (Esaurito).",
        action:
          "Programma i lavori chiave (soglia/ripetute) con risveglio >= 75; se resti spesso sotto 50, taglia il volume o inserisci un giorno di riposo.",
      },
      body_battery_net: {
        title: "Bilancio Body Battery (Ricarica − Consumo)",
        what: "Differenza tra energia ricaricata ed energia consumata nell'arco della giornata.",
        howToRead:
          "Positivo (+): surplus energetico · Vicino a 0: equilibrio · Negativo (−): consumo superiore alla ricarica.",
        action:
          "Più giorni consecutivi in negativo indicano che carico sportivo e stress quotidiano superano la capacità di recupero.",
      },
      daily_stress: {
        title: "Stress Medio Giornaliero (0–100)",
        what: "Livello medio di attivazione autonomica lungo la giornata ricavato dall'HRV battito-battito al di fuori degli allenamenti.",
        howToRead:
          "Scala: 0–25 (Riposo / Parasimpatico) · 26–50 (Stress basso) · 51–75 (Stress medio) · 76–100 (Stress elevato).",
        action:
          "Uno stress extra-allenamento alto (> 40 di media) consuma le stesse risorse del recupero sportivo: adegua il carico settimanale di conseguenza.",
      },
      stress_distribution: {
        title: "Distribuzione Temporale dello Stress",
        what: "Ripartizione delle ore extra-allenamento tra Riposo, Stress Basso, Medio e Alto.",
        howToRead:
          "Punta a oltre il 70–80% tra Riposo e Basso. Oltre il 25% in Medio/Alto consuma Body Battery anche nei giorni senza corsa.",
        action:
          "Inserisci brevi pause di respirazione o una camminata leggera se la quota Medio/Alto domina la giornata lavorativa.",
      },
      overnight_respiration: {
        title: "Frequenza Respiratoria Notturna (brpm)",
        what: "Media degli atti respiratori al minuto rilevati durante il sonno.",
        howToRead:
          "Range adulto tipico: 12–18 brpm. Confronta con la tua media 30g: un aumento di +1.5 / +2.0 brpm è spesso il primo segnale di malessere o fatica.",
        action:
          "Se sale >= +1.5 brpm sopra la media 30g, limita le uscite a Z1–Z2 o riposa finché non rientra.",
      },
      overnight_spo2: {
        title: "Saturazione Ossigeno Notturna (SpO2 %)",
        what: "Percentuale media di ossigenazione del sangue misurata dal sensore durante il sonno.",
        howToRead:
          "Scala (livello del mare): 95–100% (Normale) · 92–94% (Lieve calo / quota / orologio lento) · < 92% (Bassa; verifica aderenza cinturino).",
        action:
          "Valuta eventuali cali su più notti consecutive a parità di altitudine, ignorando singoli artefatti del sensore.",
      },
      restless_moments: {
        title: "Momenti di Irrequietezza",
        what: "Numero di brevi episodi di movimento o microrisvegli rilevati durante la notte.",
        howToRead:
          "Valori bassi (0–6) indicano sonno tranquillo. Picchi improvvisi seguono spesso allenamenti serali intensi, alcol o caldo in stanza.",
        action:
          "Leggilo insieme all'Efficienza del Sonno per capire quanto i microrisvegli abbiano frammentato il riposo.",
      },
      load_vs_recovery: {
        title: "Carico TRIMP vs. Recupero del Mattino Dopo",
        what: "Affianca il TRIMP totale dei workout del giorno d (barre) a HRV o RHR del mattino successivo d+1 (linea) per vedere come assorbi i lavori.",
        howToRead:
          "Un calo temporaneo di HRV (o rialzo di RHR) dopo un giorno ad alto TRIMP è fisiologico; una mancata risalita nei giorni seguenti indica recupero incompleto.",
        action:
          "Evita di sovrapporre un altro lavoro intenso finché l'HRV mattutina non risale verso la tua fascia basale.",
      },
      daily_steps: {
        title: "Passi Giornalieri (Attività NEAT)",
        what: "Conteggio totale dei passi che misura il movimento quotidiano extra-allenamento oltre ai chilometri di corsa.",
        howToRead:
          "Scala: < 5.000 (Sedentario) · 7.000–10.000 (Base attiva) · > 12.000 (Giornata molto attiva / con corsa).",
        action:
          "Nei giorni di recupero una camminata leggera (6.000–8.000 passi) favorisce la circolazione; evita troppe ore in piedi prima di gare o lunghi.",
      },
      body_mass: {
        title: "Peso Corporeo (kg)",
        what: "Massa corporea registrata al mattino, utile per contestualizzare economia di corsa, idratazione e bilancio energetico.",
        howToRead:
          "Oscillazioni di ±0,5–1,5 kg da un giorno all'altro dipendono quasi sempre da glicogeno e liquidi. Valuta solo la media mobile 7–14 giorni.",
        action:
          "Cali bruschi dopo un lungo (> 2% del peso) segnalano disidratazione: cura reintegro idrico e carboidrati nei blocchi di carico.",
      },
      vo2max_running: {
        title: "VO2max Stimato (Corsa)",
        what: "Massimo consumo di ossigeno (mL/kg/min) stimato dal rapporto tra velocità di corsa e frequenza cardiaca nelle uscite outdoor.",
        howToRead:
          "Scala (runner amatori): 35–44 (Base) · 45–52 (Buono) · 53–60 (Ottimo) · > 60 (Avanzato). Caldo e salite possono abbassare temporaneamente la stima.",
        action:
          "Guarda il trend su più mesi anziché la singola uscita: alterna base aerobica costante in Z2 a 1 richiamo settimanale di soglia/VO2max.",
      },
      zone_calibration: {
        title: "Calibrazione Zone Cardiache",
        what: "Stima le 5 zone personalizzate partendo dalla FC max osservata nei tuoi .fit, dalla RHR media (Karvonen HRR) e dalla soglia stimata (LTHR).",
        howToRead:
          "Karvonen (% HRR) tiene conto della tua FC a riposo; % LTHR (Friel) ancora Z4–Z5 allo sforzo di soglia.",
        action:
          "Salva FC max e RHR reali nel profilo per ricalcolare correttamente TRIMP e distribuzione Z1–Z5 al posto del default 190 bpm.",
      },
      polarized_mix: {
        title: "Volume Settimanale & Mix Polarizzato 80/20",
        what: "Mostra km e ore settimanali insieme alla quota di tempo in Bassa (Z1–Z2), Media (Z3) e Alta intensità (Z4–Z5).",
        howToRead:
          "Scala target 80/20: ~75–85% Bassa (Z1–Z2) · < 15% Media (Z3 zona grigia) · ~10–20% Alta (Z4–Z5).",
        action:
          "Se la Z3 supera il 25–30%, rallenta leggermente i lenti per arrivare più fresco ai lavori veloci.",
      },
      aerobic_decoupling: {
        title: "Efficienza Aerobica & Deriva Cardiaca",
        what: "Confronta l'EF della prima metà rispetto alla seconda metà su corse regolari >= 30 min, misurando la deriva dei battiti a pari passo.",
        howToRead:
          "Scala: < 3% (Ottima tenuta aerobica) · 3–5% (Buona) · 5–8% (Deriva moderata) · > 8% (Deriva alta / fatica / caldo).",
        action:
          "Nei lenti Z2 cerca un passo in cui la deriva resti sotto il 5%.",
      },
      hybrid_readiness: {
        title: "Indice di Prontezza (Readiness)",
        what: "Sintesi tra deviazione di HRV/RHR, sonno e bilancio del carico acuto.",
        howToRead:
          "Scala: 75–100 (Ottima / Verde) · 50–74 (Media / Aerobico regolare) · < 50 (Bassa / Privilegia recupero).",
        action:
          "Usalo come bussola quotidiana insieme alle sensazioni reali durante il riscaldamento.",
      },
      pacing_strategy: {
        title: "Split & Strategia di Passo",
        what: "Confronta il passo della seconda metà con la prima metà e misura la regolarità tra i giri (100% - Coefficiente di Variazione).",
        howToRead:
          "Negative split (< -3 s/km): 2ª metà più veloce · Costante (-3..+3 s/km) · Positive split (> +3 s/km): calo finale. Regolarità > 95% = passo molto uniforme.",
        action:
          "Punta a un passo costante o in leggera progressione (negative split) nei lenti, medi e gare.",
      },
      session_rpe: {
        title: "Fatica Percepita (RPE 1–10)",
        what: "Valutazione soggettiva dello sforzo (scala Borg 1–10), utilissima quando caldo, dislivello o stanchezza alterano i battiti.",
        howToRead:
          "Scala: 1–3 (Facile / Z2) · 4–6 (Moderato / Medio) · 7–8 (Impegnativo / Soglia) · 9–10 (Massimale / Gara).",
        action:
          "Se un lento abituale ti sembra da RPE 6–7, è un segnale precoce di fatica accumulata.",
      },
      grade_adjusted_pace: {
        title: "Passo Regolato per Dislivello (GAP)",
        what: "Stima il passo equivalente in piano sulle uscite con dislivello applicando il modello metabolico di Minetti per salita e discesa.",
        howToRead:
          "Sui percorsi collinari il GAP è più veloce del passo grezzo e rende confrontabile l'Efficiency Factor (GAP EF) con le uscite in piano.",
        action:
          "Usa il GAP al posto del passo puro per valutare la tenuta aerobica sui percorsi mossi.",
      },
      race_predictions: {
        title: "Stima Tempi Gara & Ritmi Allenamento",
        what: "Proietta i tempi equivalenti su 5K, 10K, Mezza e Maratona con la formula di Riegel (esponente 1.06) dal tuo miglior 5k/10k o dal VO2max.",
        howToRead:
          "Le stime su Mezza e Maratona presuppongono un volume aerobico e lunghi adeguati alla distanza.",
        action:
          "Usa i ritmi Lento, Medio e Soglia come riferimento pratico insieme alle zone FC calibrate.",
      },
      body_composition: {
        title: "Peso Corporeo & Energia Attiva (7g vs 14g)",
        what: "Monitora la massa corporea confrontando la media mobile 7 giorni con quella a 14 giorni insieme alle kcal attive medie.",
        howToRead:
          "Oscillazioni giornaliere di ±0.5–1.5 kg dipendono da liquidi e glicogeno; confronta la media 7g vs 14g per il trend reale.",
        action:
          "Evita deficit calorici severi nei blocchi di carico intenso per non compromettere recupero e HRV.",
      },
      sync_garmin: {
        title: "Sincronizzazione Garmin Connect",
        what: "Avvia il workflow incrementale di Garmin Connect (ultimi 7 giorni di allenamenti e ultimi 5 giorni di sonno, HRV e biometria giornaliera).",
        howToRead:
          "Il job richiede in genere 1–3 minuti in background. La sincronizzazione automatica gira comunque ogni giorno alle 07:00 e 20:00 UTC; un cooldown di 3 minuti evita lanci doppi.",
        action:
          "Premi Sincronizza Garmin dopo una corsa o al risveglio per importare i nuovi dati: la dashboard si aggiorna da sola al termine.",
      },
      sleep_hr_curve: {
        title: "Curva Frequenza Cardiaca Notturna",
        what: "Frequenza cardiaca campionata ogni ~2 minuti durante l'intera notte.",
        howToRead:
          "Una discesa progressiva verso il minimo nella prima metà della notte indica buon recupero parasimpatico. Picchi tardivi o FC piatta e alta indicano stress, pasti tardivi, alcol o inizio infezione.",
        action:
          "Scorri sul grafico per correlare i picchi di FC con le fasi del sonno, i movimenti o eventuali desaturazioni SpO2.",
      },
      sleep_spo2_curve: {
        title: "Saturazione Ossigeno Notturna (SpO2)",
        what: "Saturazione periferica di ossigeno rilevata circa una volta al minuto dal sensore ottico Pulse Ox dell'orologio.",
        howToRead:
          "Valori normali restano tra 95% e 99%. Cali >= 3% rispetto alla baseline mobile dei 2 minuti precedenti attivano lo screening; movimenti del polso o pressione sul cuscino possono creare falsi cali.",
        action:
          "Indossa l'orologio aderente sopra l'osso del polso e verifica se i cali precedono o seguono i picchi di movimento.",
      },
      sleep_respiration_curve: {
        title: "Curva Respirazione Notturna",
        what: "Atti respiratori al minuto (brpm) stimati dalla variabilità cardiaca (aritmia sinusale respiratoria).",
        howToRead:
          "A riposo nel sonno varia tipicamente tra 12 e 18 brpm. Aumenti sostenuti (> +1.5 brpm rispetto alla tua media) possono anticipare malessere o sovraccarico.",
        action:
          "Osserva eventuali irregolarità improvvise o scostamenti rispetto alla media degli ultimi 7 giorni.",
      },
      sleep_movement_curve: {
        title: "Movimento Notturno (Attigrafia)",
        what: "Livello di attività motoria registrato dall'accelerometro al polso durante il sonno.",
        howToRead:
          "Brevi picchi di movimento accompagnano i normali cambi di fase o micro-risvegli. Movimenti frequenti frammentano il sonno profondo/REM e aiutano a filtrare gli artefatti SpO2.",
        action:
          "Usa le barre di movimento per distinguere un vero arousal post-evento da un artefatto da movimento.",
      },
      sleep_hrv_curve: {
        title: "HRV & Stress Intra-Notturni",
        what: "Campioni rMSSD ogni 5 minuti e stress fisiologico Garmin durante la notte.",
        howToRead:
          "L'HRV tende a salire nelle fasi profonde e REM quando prevale il sistema parasimpatico. HRV bassa o stress elevato indicano recupero incompleto.",
        action:
          "Riduci l'intensità dell'allenamento se l'HRV notturna resta sotto la tua fascia normale a 7 giorni.",
      },
      resp_screening_overview: {
        title: "Screening Respiratorio Multi-Segnale (Esplorativo)",
        what: "Combina desaturazioni SpO2 (>= 3% / >= 4%), variazione ciclica della FC (CVHR) e micro-risvegli motori/di fase per individuare pattern compatibili con apnee o ipopnee.",
        howToRead:
          "Confidenza Alta richiede calo >= 4% confermato sia da risalita FC (>= 6 bpm) sia da arousal o marcatore Garmin. La SpO2 da polso (~1/min) non misura il flusso aereo e tende a sottostimare eventi brevi.",
        action:
          "Strumento di screening esplorativo, NON una diagnosi medica. Se eODI3 >= 15 persiste su più notti o hai sintomi (russamento, sonnolenza diurna), consulta un medico.",
      },
      resp_event_odi: {
        title: "ODI3 / ODI4 Stimato (Eventi/ora)",
        what: "Oxygen Desaturation Index stimato: numero di cali SpO2 >= 3% (ODI3) o >= 4% (ODI4) confermati per ora di ossimetria valida.",
        howToRead:
          "Fasce di riferimento (richiedono >= 4h di SpO2 valida): < 5/h Nella norma, 5–15/h Lieve, 15–30/h Moderato, >= 30/h Elevato. I cali classificati come artefatti sono esclusi.",
        action:
          "Valuta il trend su più notti anziché una singola notte isolata; valori persistentemente elevati meritano approfondimento clinico.",
      },
      resp_spo2_t90: {
        title: "Carico Ipossico (T90 & SpO2 Minima)",
        what: "T90 misura i minuti totali trascorsi con saturazione sotto il 90% durante il sonno, insieme al valore minimo registrato.",
        howToRead:
          "In condizioni normali il T90 è 0 minuti. Valori elevati indicano desaturazioni prolungate oltre i singoli cali brevi.",
        action:
          "Controlla prima la vestibilità del cinturino; se T90 > 0 si ripete su più notti, confrontati con un medico.",
      },
      resp_cvhr: {
        title: "Variazione Ciclica della FC (CVHR)",
        what: "Conta i cicli di rallentamento seguiti da risalita FC >= 6 bpm entro 25–150s, firma autonomica tipica del micro-risveglio respiratorio.",
        howToRead:
          "Dato il campionamento Garmin ogni ~2 minuti, la CVHR funge da segnale di conferma insieme alla SpO2.",
        action:
          "Gli eventi in cui coincidono desaturazione SpO2 e picco FC hanno confidenza più alta.",
      },
      workout_pace_curve: {
        title: "Passo Istantaneo di Corsa",
        what: "Velocità convertita in minuti per chilometro (min/km) lungo il tempo trascorso.",
        howToRead:
          "I punti più in alto rappresentano un passo più veloce (meno min/km), utili per leggere ripetute, progressioni o cali finali.",
        action:
          "Confronta il passo costante con la FC: se il passo resta uguale ma la FC sale, stai osservando deriva cardiaca.",
      },
      workout_hr_curve: {
        title: "Frequenza Cardiaca (bpm)",
        what: "Tracciato della frequenza cardiaca registrata da sensore ottico da polso o fascia cardio.",
        howToRead:
          "Mostra lo sforzo cardiovascolare tra riscaldamento, salite, recuperi e tratti veloci.",
        action:
          "Osserva la rapidità con cui scende la FC nei recuperi: un recupero veloce indica buona efficienza aerobica.",
      },
      workout_altitude_curve: {
        title: "Profilo Altimetrico",
        what: "Altitudine barometrica o GPS espressa in metri sul livello del mare lungo il percorso.",
        howToRead:
          "Mostrata come area ombreggiata dietro le curve di passo e FC per contestualizzare salite e discese.",
        action:
          "Sui percorsi collinari valuta lo sforzo insieme al GAP (Passo Regolato per Pendenza).",
      },
      workout_cadence_curve: {
        title: "Cadenza di Corsa",
        what: "Frequenza dei passi espressa in passi al minuto (spm, entrambi i piedi).",
        howToRead:
          "Nella corsa continua oscilla tipicamente tra 165 e 185 spm, salendo nei tratti veloci.",
        action:
          "Un calo marcato di cadenza negli ultimi chilometri può indicare affaticamento neuromuscolare o pause al passo.",
      },
      workout_power_curve: {
        title: "Potenza di Corsa (W)",
        what: "Stima della potenza meccanica in Watt generata combinando velocità, pendenza e dinamica di corsa.",
        howToRead:
          "A differenza del passo, la potenza reagisce istantaneamente in salita e controvento.",
        action:
          "Utile per gestire gli strappi in salita senza andare fuori soglia troppo presto.",
      },
      bc_weight_ewma: {
        title: "Peso EWMA (7g vs. 14g)",
        what: "Media mobile ponderata esponenziale delle pesate mattutine (trend veloce a 7 giorni vs. baseline a 14 giorni), che filtra le oscillazioni giornaliere di liquidi, sodio e glicogeno.",
        howToRead:
          "I pallini mostrano il peso grezzo del giorno; la curva indaco continua è l'EWMA 7g e quella tratteggiata l'EWMA 14g. Se la 7g sta sotto la 14g il calo è reale.",
        action:
          "Pesati sempre nelle stesse condizioni al risveglio (a digiuno, dopo la pipì) e valuta il progresso dall'EWMA 7g anziché dal singolo giorno.",
      },
      bc_weekly_rate: {
        title: "Ritmo di Variazione Settimanale",
        what: "Velocità di variazione del peso a settimana (kg/sett e %/sett) ricavata dalla pendenza dell'EWMA 7g su 5–21 giorni (richiede >= 5 giorni di pesate).",
        howToRead:
          "Fasce: −0.5 / −0.7%/sett (Dimagrimento sostenibile) · −0.25 / +0.25%/sett (Mantenimento / Ricomposizione) · +0.25 / +0.5%/sett (Massa pulita) · < −1.0%/sett (Deficit aggressivo).",
        action:
          "Se il calo supera −1.0%/sett mentre l'HRV notturna scende, aumenta l'apporto energetico attorno alle sedute più intense.",
      },
      bc_lean_mass: {
        title: "Massa Magra (Media 7g BIA)",
        what: "Media mobile a 7 giorni della massa priva di grasso (muscoli, organi, acqua e ossa) insieme alla variazione netta nella finestra selezionata (30g o 90g).",
        howToRead:
          "I valori BIA giornalieri risentono di idratazione e glicogeno muscolare: osserva la media 7g e il delta su più settimane.",
        action:
          "Mantieni ~1.6–2.2 g/kg di proteine al giorno e allenamento di forza costante per preservare o aumentare la massa magra durante il taglio calorico.",
      },
      bc_fat_mass: {
        title: "Massa Grassa (Media 7g BIA)",
        what: "Media mobile a 7 giorni del tessuto adiposo assoluto in kg (peso × % massa grassa) con variazione netta su 30g o 90g.",
        howToRead:
          "Monitorare i kg assoluti oltre alla % distingue la perdita reale di grasso dalle variazioni di peso dovute a muscolo o ritenzione idrica.",
        action:
          "Confronta il delta della massa grassa con quello della massa magra su >= 4 settimane per verificare la qualità della ricomposizione.",
      },
      bc_bone_mass: {
        title: "Massa Ossea & % Grasso Attuale",
        what: "Stima della componente minerale scheletrica in kg rilevata dalla bilancia BIA, abbinata all'ultima % di massa grassa registrata.",
        howToRead:
          "Negli adulti oscilla tipicamente tra ~2.5 e 4.0 kg (~3–5% del peso). La densità ossea cambia molto lentamente su mesi o anni; piccole oscillazioni BIA dipendono dall'idratazione.",
        action:
          "Proteggi la salute ossea con corsa graduale, esercizi di forza con sovraccarico, adeguato apporto di calcio/vitamina D ed evitando deficit energetici cronici.",
      },
      bc_tdee_balance: {
        title: "TDEE Stimato & Bilancio Calorico Reale",
        what: "Spesa energetica giornaliera stimata da BMR + kcal attive medie Garmin su 7g, affiancata al bilancio calorico implicito ricavato dal trend peso (~7.700 kcal/kg × ritmo settimanale / 7).",
        howToRead:
          "Il bilancio implicito riflette il tuo bilancio energetico reale: −300 / −550 kcal/g (Deficit moderato) · −150 / +150 kcal/g (Mantenimento) · < −750 kcal/g (Deficit aggressivo).",
        action:
          "Usa il TDEE stimato come base iniziale e aggiusta l'apporto calorico ogni 2 settimane osservando ritmo EWMA e HRV.",
      },
      bc_recomposition: {
        title: "Grafico Ricomposizione (Magra vs. Grassa 7g)",
        what: "Sovrappone Massa Magra (verde) e Massa Grassa (ambra) mediate a 7 giorni su scale indipendenti per evidenziare la direzione della ricomposizione corporea.",
        howToRead:
          "Ricomposizione ideale: linea verde stabile o in salita mentre la linea ambra scende. Entrambe in calo rapido segnalano un deficit troppo spinto.",
        action:
          "Se la massa magra scende per oltre 2–3 settimane, riduci il deficit calorico e mantieni gli stimoli di forza.",
      },
      bc_body_fat_pct: {
        title: "Andamento % Massa Grassa",
        what: "Serie giornaliera della percentuale di massa grassa (linea ambra) confrontata con la media della finestra (linea tratteggiata).",
        howToRead:
          "Le bilance BIA domestiche sono affidabili soprattutto sul trend su 14–30+ giorni, più che sul valore assoluto puntuale.",
        action:
          "Ripeti la pesata sempre alla stessa ora del mattino prima di bere o mangiare per mantenere confrontabile la stima impedenziometrica.",
      },
      weekly_review: {
        title: "Riepilogo Settimanale (Lun–Dom)",
        what: "Riassume il blocco settimanale completo da lunedì a domenica: km corsi, mix polarizzato 80/20, volume sollevato ai pesi, TRIMP, media sonno, HRV/RHR e peso medio con variazione rispetto alla settimana precedente.",
        howToRead:
          "Scorri le settimane con le frecce. Confronta i salti di carico (> +10–15%/sett di km o TRIMP) con l'andamento di HRV e ore di sonno per valutare come assorbi il lavoro.",
        action:
          "Controllalo la domenica sera prima della settimana successiva: se TRIMP sale ma HRV cala e il sonno diminuisce, alleggerisci una seduta.",
      },
      training_goal: {
        title: "Obiettivo Gara / Test (Coordinamento Kiprun)",
        what: "Coordina il tuo obiettivo impostato su Kiprun Pacer (o altro piano) con la tua proiezione fisiologica reale (Riegel / VO2max) e il recupero sistemico.",
        howToRead:
          "Mostra conto alla rovescia, fase del ciclo (Base, Costruzione, Picco, Scarico <= 14g) e scarto tra passo obiettivo e passo attualmente proiettato.",
        action:
          "Negli ultimi 14 giorni di Taper riduci il volume pesi sulle gambe per arrivare brillante alla gara o al test.",
      },
      heat_adjusted_ef: {
        title: "Passo & Efficienza Normalizzati al Caldo",
        what: "Stima il passo equivalente e l'Efficiency Factor (EF) in condizioni fresche combinando temperatura ambientale e punto di rugiada (indice termico °F).",
        howToRead:
          "Fasce (Temp °F + Punto di rugiada °F): < 110 Ottimale (0%) · 110–130 Lieve/Moderato (~0.5–3%) · 130–150 Caldo Elevato (~3–6.5%) · >= 150 Estremo (> 6.5%).",
        action:
          "In estate confronta l'EF normalizzato al caldo invece dell'EF grezzo, così il sovraccarico cardiaco termico non sembra un calo di forma.",
      },
      interval_detection: {
        title: "Workout Strutturati Garmin/Kiprun & Analisi Ripetute",
        what: "Recupera gli step strutturati da file .fit e Garmin Connect (inclusi workout Kiprun misti o piramidali con fusione degli Auto-Lap), confrontando ogni frazione con il target prescritto e calcolando l'HRR 60s.",
        howToRead:
          "Aderenza Target % mostra quante ripetute rientrano nella zona di passo o FC prevista. Sui blocchi uniformi, Fade % confronta la seconda metà con la prima (<= 0% = tenuta ottima); sui misti il Fade non viene forzato.",
        action:
          "Rispetta i recuperi Kiprun e non forzare oltre il limite veloce nei primi blocchi per mantenere qualità fino all'ultima frazione.",
      },
      running_pr_board: {
        title: "Personal Record Corsa & Progressione",
        what: "Analizza finestre di lap contigui e intere sessioni per tracciare i record su 1K, 5K, 10K, Mezza Maratona, Miglior Efficienza Aerobica (EF) e Corsa più Lunga.",
        howToRead:
          "Il badge verde PR 30g segnala record battuti negli ultimi 30 giorni. Tocca qualsiasi card per vedere la curva cronologica dei miglioramenti.",
        action:
          "Osserva insieme passo 5K/10K ed EF: miglioramenti di EF a parità di FC confermano progressi aerobici reali in vista della gara.",
      },
      lifting_pr_board: {
        title: "Personal Record Pesi & Forza Relativa",
        what: "Calcola per ogni esercizio il miglior e1RM stimato, carico massimo (1RM/Max), miglior 3RM, 5RM e rapporti relativi (×BW, ×LBM, punteggio DOTS).",
        howToRead:
          "Esclude le serie di riscaldamento. Seleziona un esercizio per vedere l'andamento cronologico dell'e1RM con i picchi di nuovo record evidenziati.",
        action:
          "Bilancia progressioni su 3RM/5RM ed e1RM rispetto al carico di corsa settimanale per evitare interferenze muscolari.",
      },
      account_privacy: {
        title: "Isolamento Account, Portabilità & Diritto all'Oblio",
        what: "Ogni allenamento, notte di sonno e traccia GPS è isolata da PostgreSQL FORCE ROW LEVEL SECURITY, priva di tracker esterni ed esportabile in JSON strutturato.",
        howToRead:
          "Gli amministratori di istanza possono generare token di invito monouso con hash SHA-256. L'eliminazione account esegue una cancellazione atomica a cascata di tutti i dati.",
        action:
          "Scarica sempre un export JSON completo prima di confermare l'eliminazione irreversibile dell'account.",
      },
    },
  },
};
