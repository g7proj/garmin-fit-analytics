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
  | "zone_calibration"
  | "polarized_mix"
  | "aerobic_decoupling"
  | "hybrid_readiness"
  | "pacing_strategy"
  | "session_rpe";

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
      sleep: "Wellness & Sleep",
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
      sleep: "Wellness & Sonno",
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
    },
  },
};
