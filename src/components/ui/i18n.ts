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
  | "hybrid_readiness";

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
      tooltipHow: "How to read",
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
          "0.80–1.30 is the optimal 'sweet spot'. Above 1.50 signals a sudden load spike; below 0.80 indicates detraining or a taper.",
        action:
          "Keep weekly mileage increases gradual (~10%). If ACWR > 1.4, swap a hard session for an easy Z2 run or rest.",
      },
      trimp: {
        title: "Banister TRIMP",
        what: "Training Impulse combines workout duration with heart rate reserve intensity into a single physiological load score.",
        howToRead:
          "Easy 40–50 min Z2 runs typically score 45–80; hard threshold or long runs score 120–200+.",
        action:
          "Use TRIMP to compare sessions of different lengths and paces on a single objective scale.",
      },
      efficiency_factor: {
        title: "Running Efficiency Factor (EF)",
        what: "Measures how many meters per minute you run for each heartbeat (Speed in m/min ÷ Avg HR in bpm).",
        howToRead:
          "Higher is better (~1.1–1.3 for recreational Z2, 1.3–1.5+ for trained runners). Compare on flat, easy aerobic runs.",
        action:
          "Watch the 4–8 week trend: rising EF at the same heart rate means your aerobic engine is getting stronger.",
      },
      trajectory_forecast: {
        title: "4–8 Week OLS Trajectory Forecast",
        what: "Fits a linear regression across your recent runs to project where your Efficiency Factor and pace are heading in +28 days.",
        howToRead:
          "Compares your latest single run against the regression projection and shows the weekly rate of change.",
        action:
          "Focus on consistent weekly slope (-s/km/wk or +EF/wk) rather than day-to-day noise.",
      },
      recovery_correlation: {
        title: "Recovery vs. Output Correlation (Pearson r)",
        what: "Measures the intra-individual linear relationship between morning recovery markers (RHR, Sleep, HRV) and same-day running efficiency.",
        howToRead:
          "r ranges from -1 to +1. Values near 0 mean weak linear link; negative RHR correlation (e.g. -0.3) means lower resting HR aligns with better EF.",
        action:
          "Requires >= 14 paired days. Use strong correlations to decide when to push intensity vs. prioritize sleep.",
      },
      resting_hr: {
        title: "Resting Heart Rate (RHR)",
        what: "Your lowest sustained heart rate during rest/sleep, reflecting autonomic recovery and cardiovascular fitness.",
        howToRead:
          "Compare daily RHR against your 30-day average. A sudden +4 to +7 bpm spike often precedes fatigue, poor sleep, or illness.",
        action:
          "If RHR is elevated for 2+ mornings in a row, keep runs easy in Z1–Z2.",
      },
      sleep_duration: {
        title: "Sleep Duration",
        what: "Total nocturnal sleep time attributed to the morning wake-up date.",
        howToRead:
          "Most runners need 7.0–8.5 hours for optimal tissue repair and glycogen/hormonal recovery.",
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
          "Endurance research favors ~80% easy aerobic volume (Z1–Z2) and ~20% quality work (Z4–Z5), minimizing 'grey zone' Z3 fatigue.",
        action:
          "If Z3 exceeds 25–30%, slow down your easy days so hard workouts can be truly fast.",
      },
      aerobic_decoupling: {
        title: "Aerobic Decoupling (Cardiac Drift)",
        what: "Compares first-half vs. second-half Efficiency Factor on steady runs >= 35 min. Measures how much HR drifts upward at constant pace.",
        howToRead:
          "< 5% drift indicates strong aerobic endurance at that pace; > 8–10% signals insufficient aerobic base, heat, or dehydration.",
        action:
          "Run easy Z2 sessions at a pace where drift stays under 5%.",
      },
      hybrid_readiness: {
        title: "Readiness Score",
        what: "Composite readiness index combining HRV/RHR deviations, sleep duration/quality, and acute workload balance.",
        howToRead:
          "70–100 (Green): ready for quality work; 45–69 (Amber): steady aerobic volume; < 45 (Red): prioritize recovery.",
        action:
          "Use readiness as a daily guardrail alongside how your legs actually feel during warm-up.",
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
      tooltipHow: "Come si legge",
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
          "0.80–1.30 è la fascia ottimale. Oltre 1.50 indica un picco brusco di carico; sotto 0.80 indica scarico o calo di volume.",
        action:
          "Aumenta il chilometraggio gradualmente (~10%/sett). Se ACWR > 1.4, sostituisci un lavoro intenso con una corsa facile in Z2.",
      },
      trimp: {
        title: "Banister TRIMP",
        what: "Training Impulse unisce durata dell'uscita e intensità sulla riserva cardiaca in un unico punteggio di carico fisiologico.",
        howToRead:
          "Una corsa facile Z2 di 40–50 min vale circa 45–80; un medio/soglia o un lungo impegnativo supera 120–200.",
        action:
          "Usalo per confrontare sedute di durata e passo diversi su una scala oggettiva comune.",
      },
      efficiency_factor: {
        title: "Efficiency Factor (EF)",
        what: "Indica quanti metri al minuto corri per ogni battito cardiaco (Velocità in m/min ÷ FC media in bpm).",
        howToRead:
          "Più alto è, meglio è (~1.1–1.3 amatore aerobico Z2, 1.3–1.5+ runner evoluto). Confrontalo su corse lente in piano.",
        action:
          "Osserva il trend su 4–8 settimane: se l'EF sale a parità di battiti, la tua base aerobica sta migliorando.",
      },
      trajectory_forecast: {
        title: "Proiezione Lineare 4–8 Settimane",
        what: "Calcola la regressione lineare sulle tue corse recenti per stimare l'andamento di EF e passo tra +28 giorni.",
        howToRead:
          "Confronta il valore dell'ultima corsa con la proiezione della retta e mostra la variazione media settimanale.",
        action:
          "Guarda la pendenza costante nel tempo (-s/km/sett o +EF/sett) più che la singola uscita isolata.",
      },
      recovery_correlation: {
        title: "Correlazione Recupero vs. Resa (Pearson r)",
        what: "Misura il legame lineare tra i parametri di recupero (RHR, Sonno, HRV) e l'Efficiency Factor della corsa nello stesso giorno.",
        howToRead:
          "r varia da -1 a +1. Vicino a 0 indica legame debole; per RHR un r negativo (es. -0.3) significa che battiti a riposo più bassi si associano a EF migliore.",
        action:
          "Richiede >= 14 giorni accoppiati. Quando emerge una correlazione chiara, usala per decidere quando spingere o recuperare.",
      },
      resting_hr: {
        title: "Frequenza Cardiaca a Riposo (RHR)",
        what: "La frequenza cardiaca minima sostenuta a riposo/sonno, indicatore di recupero autonomico e forma aerobica.",
        howToRead:
          "Confronta il valore del giorno con la tua media a 30 giorni. Un rialzo di +4 / +7 bpm spesso segnala fatica, poco sonno o stress.",
        action:
          "Se la RHR resta alta per 2+ mattine di fila, mantieni le corse facili in Z1–Z2.",
      },
      sleep_duration: {
        title: "Durata del Sonno",
        what: "Ore totali di sonno notturno attribuite alla mattina del risveglio.",
        howToRead:
          "Per chi corre con costanza, la fascia ideale è in genere 7.0–8.5 ore per recupero muscolare e ormonale.",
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
          "Il modello 80/20 punta a ~80% di corsa aerobica facile (Z1–Z2) e ~20% di qualità (Z4–Z5), evitando eccessi nella 'zona grigia' Z3.",
        action:
          "Se la Z3 supera il 25–30%, rallenta leggermente i lenti per arrivare più fresco ai lavori veloci.",
      },
      aerobic_decoupling: {
        title: "Efficienza Aerobica & Deriva Cardiaca",
        what: "Confronta l'EF della prima metà rispetto alla seconda metà su corse regolari >= 35 min, misurando la deriva dei battiti a pari passo.",
        howToRead:
          "< 5% indica un'ottima tenuta aerobica a quel ritmo; > 8–10% segnala base aerobica ancora in costruzione, caldo o stanchezza.",
        action:
          "Nei lenti Z2 cerca un passo in cui la deriva resti sotto il 5%.",
      },
      hybrid_readiness: {
        title: "Indice di Prontezza (Readiness)",
        what: "Sintesi tra deviazione di HRV/RHR, sonno e bilancio del carico acuto.",
        howToRead:
          "70–100 (Verde): pronto per qualità; 45–69 (Ambra): volume aerobico regolare; < 45 (Rosso): privilegia recupero.",
        action:
          "Usalo come bussola quotidiana insieme alle sensazioni reali durante il riscaldamento.",
      },
    },
  },
};
