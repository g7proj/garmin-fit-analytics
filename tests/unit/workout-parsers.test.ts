import {
  Encoder,
  type FileIdMesg,
  type LapMesg,
  Profile,
  type RecordMesg,
  type SessionMesg,
  type SetMesg,
  type WorkoutMesg,
  type WorkoutStepMesg,
} from "@garmin/fitsdk";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseFitWorkoutBytes } from "@/domain/ingestion/fit-workout-parser";
import {
  ingestWorkoutUpload,
  parseSingleWorkoutFile,
} from "@/domain/ingestion/workout-dispatcher";
import {
  parseGpxWorkoutBytes,
  parseTcxWorkoutBytes,
} from "@/domain/ingestion/xml-workout-parser";
import { extractWorkoutZipEntries } from "@/domain/ingestion/zip-extractor";

function degToSemicircles(deg: number): number {
  return Math.round((deg * 2_147_483_648) / 180);
}

function buildOutdoorRunningFitBytes(): Uint8Array {
  const enc = new Encoder();
  const baseMs = Date.parse("2026-11-29T07:00:00.000Z");

  const fileId: FileIdMesg = {
    type: "activity",
    manufacturer: "garmin",
    timeCreated: new Date(baseMs),
  };
  enc.onMesg(Number(Profile.MesgNum["FILE_ID"]), fileId);

  const offsets = [0, 5, 10, 15, 20, 80];
  for (let i = 0; i < offsets.length; i++) {
    const sec = offsets[i] ?? 0;
    const rec: RecordMesg = {
      timestamp: new Date(baseMs + sec * 1000),
      positionLat: degToSemicircles(45.4642 + i * 0.0004),
      positionLong: degToSemicircles(9.19 + i * 0.0004),
      distance: i * 22.5,
      enhancedSpeed: 4.5,
      heartRate: 145 + i * 4,
      cadence: 176,
      power: 295,
      enhancedAltitude: 120 + (i % 2 === 0 ? i * 2.5 : i * 0.5),
    };
    enc.onMesg(Number(Profile.MesgNum["RECORD"]), rec);
  }

  const warmupLap: LapMesg = {
    startTime: new Date(baseMs),
    timestamp: new Date(baseMs + 20_000),
    totalElapsedTime: 20,
    totalTimerTime: 20,
    totalDistance: 90,
    avgSpeed: 4.5,
    avgHeartRate: 151,
    maxHeartRate: 161,
    avgRunningCadence: 176,
    avgPower: 295,
    totalAscent: 6,
    intensity: "warmup",
  };
  enc.onMesg(Number(Profile.MesgNum["LAP"]), warmupLap);

  const activeLap: LapMesg = {
    startTime: new Date(baseMs + 20_000),
    timestamp: new Date(baseMs + 40_000),
    totalElapsedTime: 20,
    totalTimerTime: 20,
    totalDistance: 22.5,
    avgSpeed: 4.5,
    intensity: "active",
  };
  enc.onMesg(Number(Profile.MesgNum["LAP"]), activeLap);

  const recoveryLap: LapMesg = {
    startTime: new Date(baseMs + 40_000),
    timestamp: new Date(baseMs + 60_000),
    totalElapsedTime: 20,
    totalTimerTime: 10,
    intensity: "recovery",
  };
  enc.onMesg(Number(Profile.MesgNum["LAP"]), recoveryLap);

  const restLap: LapMesg = {
    startTime: new Date(baseMs + 60_000),
    timestamp: new Date(baseMs + 70_000),
    totalElapsedTime: 10,
    totalTimerTime: 0,
    intensity: "rest",
  };
  enc.onMesg(Number(Profile.MesgNum["LAP"]), restLap);

  const cooldownLap: LapMesg = {
    startTime: new Date(baseMs + 70_000),
    timestamp: new Date(baseMs + 80_000),
    totalElapsedTime: 10,
    totalTimerTime: 10,
    avgHeartRate: 164,
    maxHeartRate: 168,
    intensity: "cooldown",
  };
  enc.onMesg(Number(Profile.MesgNum["LAP"]), cooldownLap);

  const session: SessionMesg = {
    startTime: new Date(baseMs),
    timestamp: new Date(baseMs + 80_000),
    sport: "running",
    subSport: "street",
    sportProfileName: "Threshold Tempo Run",
    totalElapsedTime: 80,
    totalTimerTime: 60,
    totalDistance: 112.5,
    enhancedAvgSpeed: 4.5,
    enhancedMaxSpeed: 4.85,
    avgHeartRate: 155,
    maxHeartRate: 168,
    avgRunningCadence: 176,
    avgStepLength: 1280,
    avgVerticalOscillation: 82.4,
    avgStanceTime: 238,
    avgPower: 295,
    normalizedPower: 304,
    totalAscent: 8,
    totalDescent: 2,
    totalCalories: 95,
    totalTrainingEffect: 3.4,
    totalAnaerobicTrainingEffect: 1.2,
  };
  enc.onMesg(Number(Profile.MesgNum["SESSION"]), session);

  return enc.close();
}

function buildOlympicWeightliftingFitBytes(): Uint8Array {
  const enc = new Encoder();
  const baseMs = Date.parse("2026-11-29T16:30:00.000Z");

  const fileId: FileIdMesg = {
    type: "activity",
    manufacturer: "garmin",
    timeCreated: new Date(baseMs),
  };
  enc.onMesg(Number(Profile.MesgNum["FILE_ID"]), fileId);

  const set1: SetMesg = {
    startTime: new Date(baseMs),
    timestamp: new Date(baseMs + 18_000),
    duration: 18,
    repetitions: 3,
    weight: 105,
    setType: "active",
    category: ["olympicLift"],
    categorySubtype: [5],
  };
  enc.onMesg(Number(Profile.MesgNum["SET"]), set1);

  const rest1: SetMesg = {
    startTime: new Date(baseMs + 18_000),
    timestamp: new Date(baseMs + 108_000),
    duration: 90,
    setType: "rest",
  };
  enc.onMesg(Number(Profile.MesgNum["SET"]), rest1);

  const set2: SetMesg = {
    startTime: new Date(baseMs + 108_000),
    timestamp: new Date(baseMs + 122_000),
    duration: 14,
    repetitions: 2,
    weight: 85,
    setType: "active",
    category: ["olympicLift"],
    categorySubtype: [28],
  };
  enc.onMesg(Number(Profile.MesgNum["SET"]), set2);

  const session: SessionMesg = {
    startTime: new Date(baseMs),
    timestamp: new Date(baseMs + 180_000),
    sport: "training",
    subSport: "strengthTraining",
    totalElapsedTime: 180,
    totalTimerTime: 180,
    totalDistance: 0,
    totalCalories: 140,
  };
  enc.onMesg(Number(Profile.MesgNum["SESSION"]), session);

  return enc.close();
}

describe("Garmin .FIT Binary Workout Decoder", () => {
  it("decodes outdoor running FIT files with GPS polylines, laps, streams, and running dynamics", async () => {
    const fitBytes = buildOutdoorRunningFitBytes();
    const res = await parseFitWorkoutBytes(fitBytes, {
      defaultTimezone: "Europe/Rome",
      athleteMaxHr_bpm: 190,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.warnings).toEqual([]);
    expect(res.workout.sport_category).toBe("running");
    expect(res.workout.title).toBe("Threshold Tempo Run");
    expect(res.workout.local_date).toBe("2026-11-29");
    expect(res.workout.distance_m).toBe(112.5);
    expect(res.workout.avg_stride_length_m).toBe(1.28);
    expect(res.workout.avg_vertical_oscillation_mm).toBe(82.4);
    expect(res.workout.avg_ground_contact_time_ms).toBe(238);
    expect(res.workout.route_polyline).not.toBeNull();
    expect(res.workout.laps).toHaveLength(5);
    expect(res.workout.laps[0]?.intensity_type).toBe("warmup");
    expect(res.workout.laps[1]?.intensity_type).toBe("active");
    expect(res.workout.laps[2]?.intensity_type).toBe("recovery");
    expect(res.workout.laps[3]?.intensity_type).toBe("rest");
    expect(res.workout.laps[4]?.intensity_type).toBe("cooldown");
    expect(res.workout.streams?.sample_count).toBe(6);
  });

  it("decodes Olympic weightlifting SET messages, pairs rest intervals, and computes Volume Load & e1RM", async () => {
    const fitBytes = buildOlympicWeightliftingFitBytes();
    const res = await parseFitWorkoutBytes(fitBytes);

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.warnings).toContain("MISSING_HEART_RATE_CHANNEL");
    expect(res.workout.sport_category).toBe("olympic_lifting");
    expect(res.workout.total_sets).toBe(2);
    expect(res.workout.total_reps).toBe(5);
    expect(res.workout.total_volume_load_kg).toBe(3 * 105 + 2 * 85);

    const [set1, set2] = res.workout.strength_sets;
    expect(set1?.exercise_slug).toBe("clean_and_jerk");
    expect(set1?.active_duration_sec).toBe(18);
    expect(set1?.rest_duration_sec).toBe(90);
    expect(set1?.estimated_1rm_kg).toBe(115.5);

    expect(set2?.exercise_slug).toBe("snatch");
    expect(set2?.rest_duration_sec).toBeNull();
  });

  it("salvages truncated watch FIT files mid-activity and rejects full-length CRC-tampered files", async () => {
    const fullBytes = buildOutdoorRunningFitBytes();

    // Case 1: Truncated mid-file (missing session & trailing CRC) -> salvaged!
    const truncatedBytes = fullBytes.slice(0, fullBytes.byteLength - 90);
    const salvaged = await parseFitWorkoutBytes(truncatedBytes);

    expect(salvaged.ok).toBe(true);
    if (salvaged.ok) {
      expect(salvaged.warnings).toContain("TRUNCATED_FIT_RECOVERED");
      expect(salvaged.warnings).toContain("SYNTHESIZED_SESSION_FROM_RECORDS");
      expect(salvaged.workout.distance_m).toBeGreaterThan(0);
      expect(salvaged.workout.avg_hr_bpm).not.toBeNull();
      expect(salvaged.workout.elevation_gain_m).not.toBeNull();
      expect(salvaged.workout.elevation_loss_m).not.toBeNull();
    }

    // Case 2: Full-length file with flipped trailing CRC byte -> rejected!
    const tamperedBytes = new Uint8Array(fullBytes);
    const lastIdx = tamperedBytes.length - 1;
    tamperedBytes[lastIdx] = (tamperedBytes[lastIdx] ?? 0) ^ 0xff;
    const tamperedRes = await parseFitWorkoutBytes(tamperedBytes);
    expect(tamperedRes.ok).toBe(false);
    if (!tamperedRes.ok) {
      expect(tamperedRes.errorCode).toBe("CORRUPT_FIT_PAYLOAD");
    }

    // Case 3: Empty, oversized, bad header, and workout-empty FIT files
    expect((await parseFitWorkoutBytes(new Uint8Array(0))).ok).toBe(false);
    expect(
      (await parseFitWorkoutBytes(fullBytes, { maxWorkoutBytes: 32 })).ok,
    ).toBe(false);
    expect((await parseFitWorkoutBytes(new Uint8Array([1, 2, 3]))).ok).toBe(false);

    const fileIdOnlyEnc = new Encoder();
    const settingsFileId: FileIdMesg = {
      type: "settings",
      manufacturer: "garmin",
    };
    fileIdOnlyEnc.onMesg(Number(Profile.MesgNum["FILE_ID"]), settingsFileId);
    const emptyWorkoutFit = fileIdOnlyEnc.close();
    const emptyRes = await parseFitWorkoutBytes(emptyWorkoutFit);
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.errorCode).toBe("NO_WORKOUT_DATA_FOUND");
    }

    // Case 4: Truncated FIT with zero workout messages -> CORRUPT_FIT_PAYLOAD
    const truncatedEmpty = emptyWorkoutFit.slice(0, emptyWorkoutFit.byteLength - 4);
    const truncEmptyRes = await parseFitWorkoutBytes(truncatedEmpty);
    expect(truncEmptyRes.ok).toBe(false);
    if (!truncEmptyRes.ok) {
      expect(truncEmptyRes.errorCode).toBe("CORRUPT_FIT_PAYLOAD");
    }

    // Case 5: Truncated strength workout (synthesizes timing from SET messages + bodyweight set + 'other' lap)
    const bodyweightEnc = new Encoder();
    const bwBaseMs = Date.parse("2026-11-29T18:00:00.000Z");
    const bwFileId: FileIdMesg = {
      type: "activity",
      manufacturer: "garmin",
      timeCreated: new Date(bwBaseMs),
    };
    const bwLap: LapMesg = {
      timestamp: new Date(bwBaseMs + 30_000),
      intensity: 99,
    };
    const bwSet: SetMesg = {
      timestamp: new Date(bwBaseMs + 30_000),
      repetitions: 12,
      setType: "active",
      category: ["pullUp"],
    };
    bodyweightEnc.onMesg(Number(Profile.MesgNum["FILE_ID"]), bwFileId);
    bodyweightEnc.onMesg(Number(Profile.MesgNum["LAP"]), bwLap);
    bodyweightEnc.onMesg(Number(Profile.MesgNum["SET"]), bwSet);
    const bwFull = bodyweightEnc.close();
    const bwTrunc = bwFull.slice(0, bwFull.byteLength - 2);
    const bwRes = await parseFitWorkoutBytes(bwTrunc);
    expect(bwRes.ok).toBe(true);
    if (bwRes.ok) {
      expect(bwRes.workout.sport_category).toBe("strength");
      expect(bwRes.workout.laps[0]?.intensity_type).toBe("other");
      expect(bwRes.workout.strength_sets[0]?.weight_kg).toBe(0);
    }
  });
});

describe("TCX & GPX Safe XML Decoders (OWASP XXE Hardening)", () => {
  const sampleTcx = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Activities>
    <Activity Sport="Running">
      <Id>2026-11-29T06:30:00Z</Id>
      <Notes>Morning Easy Run</Notes>
      <Lap StartTime="2026-11-29T06:30:00Z">
        <TotalTimeSeconds>300</TotalTimeSeconds>
        <DistanceMeters>1000</DistanceMeters>
        <MaximumSpeed>3.8</MaximumSpeed>
        <Calories>72</Calories>
        <AverageHeartRateBpm><Value>142</Value></AverageHeartRateBpm>
        <MaximumHeartRateBpm><Value>152</Value></MaximumHeartRateBpm>
        <Intensity>Active</Intensity>
        <Cadence>88</Cadence>
        <Track>
          <Trackpoint>
            <Time>2026-11-29T06:30:00Z</Time>
            <Position><LatitudeDegrees>45.464</LatitudeDegrees><LongitudeDegrees>9.190</LongitudeDegrees></Position>
            <AltitudeMeters>120.0</AltitudeMeters>
            <HeartRateBpm><Value>138</Value></HeartRateBpm>
            <Extensions><TPX><Speed>3.3</Speed><Watts>240</Watts><RunCadence>88</RunCadence></TPX></Extensions>
          </Trackpoint>
          <Trackpoint>
            <Time>2026-11-29T06:35:00Z</Time>
            <Position><LatitudeDegrees>45.472</LatitudeDegrees><LongitudeDegrees>9.195</LongitudeDegrees></Position>
            <AltitudeMeters>115.0</AltitudeMeters>
            <HeartRateBpm><Value>146</Value></HeartRateBpm>
            <Extensions><TPX><Speed>3.5</Speed><Watts>255</Watts><RunCadence>89</RunCadence></TPX></Extensions>
          </Trackpoint>
        </Track>
      </Lap>
      <Lap StartTime="2026-11-29T06:35:00Z">
        <TotalTimeSeconds>60</TotalTimeSeconds>
        <DistanceMeters>0</DistanceMeters>
        <Intensity>Resting</Intensity>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;

  const minimalTcxNoTrack = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase>
  <Activities>
    <Activity Sport="Biking">
      <Lap StartTime="2026-11-29T10:00:00Z">
        <TotalTimeSeconds>600</TotalTimeSeconds>
        <DistanceMeters>0</DistanceMeters>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;

  const sampleGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Garmin Connect" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <trk>
    <name>gravel ride</name>
    <type>cycling</type>
    <trkseg>
      <trkpt lat="45.8000" lon="9.0800">
        <ele>210.0</ele>
        <time>2026-11-29T09:00:00Z</time>
        <extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>135</gpxtpx:hr><gpxtpx:cad>85</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions>
      </trkpt>
      <trkpt lat="45.8090" lon="9.0900">
        <ele>235.0</ele>
        <time>2026-11-29T09:03:00Z</time>
        <extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>152</gpxtpx:hr><gpxtpx:cad>90</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions>
      </trkpt>
      <trkpt lat="45.8150" lon="9.0950">
        <ele>228.0</ele>
        <time>2026-11-29T09:05:00Z</time>
      </trkpt>
    </trkseg>
  </trk>
</gpx>`;

  const minimalGpxNoSensors = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk>
    <trkseg>
      <trkpt lat="45.0" lon="9.0"><time>2026-11-29T10:00:00Z</time></trkpt>
      <trkpt lat="45.0" lon="9.0"><time>2026-11-29T10:00:00Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;

  it("decodes full and minimal Garmin TCX and GPX files cleanly", async () => {
    const tcxRes = await parseSingleWorkoutFile({
      filename: "morning.tcx",
      bytes: strToU8(sampleTcx),
    });
    expect(tcxRes.ok).toBe(true);
    if (tcxRes.ok) {
      expect(tcxRes.workout.sport_category).toBe("running");
      expect(tcxRes.workout.distance_m).toBe(1000);
      expect(tcxRes.workout.elevation_loss_m).toBe(5);
      expect(tcxRes.workout.laps).toHaveLength(2);
      expect(tcxRes.workout.laps[1]?.intensity_type).toBe("rest");
    }

    const minTcxRes = await parseTcxWorkoutBytes(strToU8(minimalTcxNoTrack));
    expect(minTcxRes.ok).toBe(true);
    if (minTcxRes.ok) {
      expect(minTcxRes.warnings).toContain("MISSING_HEART_RATE_CHANNEL");
      expect(minTcxRes.workout.streams).toBeNull();
    }

    const gpxRes = await parseSingleWorkoutFile({
      filename: "gravel.gpx",
      bytes: strToU8(sampleGpx),
    });
    expect(gpxRes.ok).toBe(true);
    if (gpxRes.ok) {
      expect(gpxRes.workout.sport_category).toBe("cycling");
      expect(gpxRes.workout.distance_m).toBeGreaterThan(1500);
      expect(gpxRes.workout.elevation_gain_m).toBe(25);
      expect(gpxRes.workout.elevation_loss_m).toBe(7);
      expect(gpxRes.workout.route_polyline).not.toBeNull();
    }

    const minGpxRes = await parseGpxWorkoutBytes(strToU8(minimalGpxNoSensors));
    expect(minGpxRes.ok).toBe(true);
    if (minGpxRes.ok) {
      expect(minGpxRes.warnings).toContain("MISSING_HEART_RATE_CHANNEL");
      expect(minGpxRes.workout.elevation_gain_m).toBeNull();
    }
  });

  it("blocks XXE / DOCTYPE payloads, malformed XML, oversized files, and empty tracks", async () => {
    const xxePayload = `<?xml version="1.0"?>
<!DOCTYPE lolz [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>
<gpx><trk><name>&xxe;</name></trk></gpx>`;

    const xxeRes = await parseGpxWorkoutBytes(strToU8(xxePayload));
    expect(xxeRes.ok).toBe(false);
    if (!xxeRes.ok) {
      expect(xxeRes.errorCode).toBe("XXE_OR_DOCTYPE_PROHIBITED");
    }

    const malformed = await parseTcxWorkoutBytes(strToU8("<TrainingCenterDatabase><unclosed>"));
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.errorCode).toBe("MALFORMED_XML");
    }

    expect((await parseTcxWorkoutBytes(new Uint8Array(0))).ok).toBe(false);
    expect(
      (await parseTcxWorkoutBytes(strToU8(sampleTcx), { maxWorkoutBytes: 20 })).ok,
    ).toBe(false);
    expect((await parseTcxWorkoutBytes(strToU8("<root/>"))).ok).toBe(false);
    expect(
      (await parseTcxWorkoutBytes(strToU8("<TrainingCenterDatabase><Activities><Activity Sport='Running'/></Activities></TrainingCenterDatabase>"))).ok,
    ).toBe(false);
    expect((await parseGpxWorkoutBytes(strToU8("<gpx/>"))).ok).toBe(false);
    expect((await parseGpxWorkoutBytes(strToU8("<gpx><trk><trkseg/></trk></gpx>"))).ok).toBe(false);
  });
});

describe("ZIP Archive Sandbox & Multi-Format Dispatcher", () => {
  it("ingests multi-format .zip archives, skips OS metadata, and deduplicates identical hashes", async () => {
    const runFit = buildOutdoorRunningFitBytes();
    const liftFit = buildOlympicWeightliftingFitBytes();

    const archive = zipSync({
      "GARMIN/Activity/run.fit": runFit,
      "GARMIN/Activity/run_copy.fit": runFit,
      "GARMIN/Activity/lifting.fit": liftFit,
      "GARMIN/Activity/corrupt.fit": new Uint8Array([1, 2, 3]),
      "__MACOSX/.DS_Store": strToU8("junk"),
      "GARMIN/notes.txt": strToU8("ignored"),
    });

    const batch = await ingestWorkoutUpload(
      { filename: "export.zip", bytes: archive },
      { maxArchiveBytes: 5_000_000 },
    );
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;

    expect(batch.entries).toHaveLength(3); // run.fit, lifting.fit, corrupt.fit (run_copy skipped!)
    expect(batch.warnings).toContain("SKIPPED_UNSUPPORTED_ARCHIVE_ENTRY");
    expect(batch.warnings).toContain("DUPLICATE_HASH_IN_ARCHIVE_SKIPPED");
  });

  it("defends against Zip Slip, Zip Bombs, excessive entry counts, uncompressed caps, and bad formats", async () => {
    const slipZip = zipSync({ "../../evil.fit": buildOutdoorRunningFitBytes() });
    const slipRes = await ingestWorkoutUpload({ filename: "slip.zip", bytes: slipZip });
    expect(slipRes.ok).toBe(false);
    if (!slipRes.ok) {
      expect(slipRes.errorCode).toBe("ZIP_PATH_TRAVERSAL");
    }

    const bombZip = zipSync(
      { "bomb.fit": new Uint8Array(250_000) },
      { level: 9 },
    );
    const bombRes = extractWorkoutZipEntries(bombZip, { maxCompressionRatio: 50 });
    expect(bombRes.ok).toBe(false);
    if (!bombRes.ok) {
      expect(bombRes.errorCode).toBe("ZIP_BOMB_RATIO_EXCEEDED");
    }

    const manyZip = zipSync({
      "a.fit": new Uint8Array(10),
      "b.fit": new Uint8Array(10),
      "c.fit": new Uint8Array(10),
    });
    const manyRes = extractWorkoutZipEntries(manyZip, { maxEntries: 2 });
    expect(manyRes.ok).toBe(false);
    if (!manyRes.ok) {
      expect(manyRes.errorCode).toBe("ZIP_TOO_MANY_ENTRIES");
    }

    const capZip = zipSync({ "run.fit": buildOutdoorRunningFitBytes() });
    const capRes = extractWorkoutZipEntries(capZip, { maxTotalUncompressedBytes: 32 });
    expect(capRes.ok).toBe(false);
    if (!capRes.ok) {
      expect(capRes.errorCode).toBe("ZIP_UNCOMPRESSED_LIMIT_EXCEEDED");
    }

    expect(extractWorkoutZipEntries(new Uint8Array(0)).ok).toBe(false);
    expect(extractWorkoutZipEntries(capZip, { maxArchiveBytes: 10 }).ok).toBe(false);
    expect(extractWorkoutZipEntries(new Uint8Array([1, 2, 3, 4])).ok).toBe(false);

    const corruptDeflate = new Uint8Array(capZip);
    corruptDeflate.fill(0xff, 35, Math.min(corruptDeflate.length - 10, 75));
    expect(extractWorkoutZipEntries(corruptDeflate).ok).toBe(false);

    const singleUnsupported = await parseSingleWorkoutFile({
      filename: "malware.exe",
      bytes: new Uint8Array([1, 2, 3]),
    });
    expect(singleUnsupported.ok).toBe(false);
    if (!singleUnsupported.ok) {
      expect(singleUnsupported.errorCode).toBe("UNSUPPORTED_FORMAT");
    }

    const singleDispatch = await ingestWorkoutUpload({
      filename: "session.fit",
      bytes: buildOutdoorRunningFitBytes(),
    });
    expect(singleDispatch.ok).toBe(true);
  });

  it("extracts FIT workoutMesg/workoutStepMesgs, maps intensity=interval to active, and merges Auto-Laps by wktStepIndex", async () => {
    const enc = new Encoder();
    const baseMs = Date.parse("2026-12-02T07:00:00.000Z");

    const fileId: FileIdMesg = {
      type: "activity",
      manufacturer: "garmin",
      timeCreated: new Date(baseMs),
    };
    enc.onMesg(Number(Profile.MesgNum["FILE_ID"]), fileId);

    const workoutMesg: WorkoutMesg = {
      wktName: "Kiprun 2x1000m",
      sport: "running",
      numValidSteps: 4,
    };
    enc.onMesg(Number(Profile.MesgNum["WORKOUT"]), workoutMesg);

    const step0: WorkoutStepMesg = {
      messageIndex: 0,
      wktStepName: "Warmup",
      intensity: "warmup",
      durationType: "time",
      durationValue: 600_000, // ms
    };
    const step1: WorkoutStepMesg = {
      messageIndex: 1,
      wktStepName: "1000m Threshold",
      intensity: "interval",
      durationType: "distance",
      durationValue: 200_000, // cm (2000m)
      targetType: "speed",
      targetValue: 0,
      customTargetValueLow: 4000, // 4.0 m/s -> 250 s/km
      customTargetValueHigh: 4200, // 4.2 m/s -> 238 s/km
    };
    const step2: WorkoutStepMesg = {
      messageIndex: 2,
      wktStepName: "Rec HR",
      intensity: "recovery",
      durationType: "time",
      durationValue: 90_000, // ms
      targetType: "heartRate",
      targetValue: 0,
      customTargetValueLow: 220, // 120 bpm (100 offset)
      customTargetValueHigh: 245, // 145 bpm
    };
    const step3: WorkoutStepMesg = {
      messageIndex: 3,
      wktStepName: "Cooldown",
      intensity: "cooldown",
      durationType: "time",
      durationValue: 300_000,
    };
    enc.onMesg(Number(Profile.MesgNum["WORKOUT_STEP"]), step0);
    enc.onMesg(Number(Profile.MesgNum["WORKOUT_STEP"]), step1);
    enc.onMesg(Number(Profile.MesgNum["WORKOUT_STEP"]), step2);
    enc.onMesg(Number(Profile.MesgNum["WORKOUT_STEP"]), step3);

    // Warmup + Step 1 split across two Auto-Laps (both wktStepIndex=1) + Recovery (wktStepIndex=2) + Cooldown
    const lapsToEncode: LapMesg[] = [
      {
        startTime: new Date(baseMs),
        timestamp: new Date(baseMs + 600_000),
        totalElapsedTime: 600,
        totalTimerTime: 600,
        totalDistance: 1800,
        avgHeartRate: 138,
        intensity: "warmup",
        wktStepIndex: 0,
      },
      {
        startTime: new Date(baseMs + 600_000),
        timestamp: new Date(baseMs + 840_000),
        totalElapsedTime: 240,
        totalTimerTime: 240,
        totalDistance: 1000,
        avgHeartRate: 170,
        maxHeartRate: 176,
        intensity: "interval",
        wktStepIndex: 1,
      },
      {
        startTime: new Date(baseMs + 840_000),
        timestamp: new Date(baseMs + 1_084_000),
        totalElapsedTime: 244,
        totalTimerTime: 244,
        totalDistance: 1000,
        avgHeartRate: 174,
        maxHeartRate: 180,
        intensity: "interval",
        wktStepIndex: 1,
      },
      {
        startTime: new Date(baseMs + 1_084_000),
        timestamp: new Date(baseMs + 1_174_000),
        totalElapsedTime: 90,
        totalTimerTime: 90,
        totalDistance: 200,
        avgHeartRate: 145,
        intensity: "recovery",
        wktStepIndex: 2,
      },
      {
        startTime: new Date(baseMs + 1_174_000),
        timestamp: new Date(baseMs + 1_474_000),
        totalElapsedTime: 300,
        totalTimerTime: 300,
        totalDistance: 900,
        avgHeartRate: 140,
        intensity: "cooldown",
        wktStepIndex: 3,
      },
    ];
    for (const lapMesg of lapsToEncode) {
      enc.onMesg(Number(Profile.MesgNum["LAP"]), lapMesg);
    }

    const sessionMesg: SessionMesg = {
      startTime: new Date(baseMs),
      timestamp: new Date(baseMs + 1_474_000),
      sport: "running",
      subSport: "street",
      totalElapsedTime: 1474,
      totalTimerTime: 1474,
      totalDistance: 4900,
      avgHeartRate: 152,
      maxHeartRate: 180,
    };
    enc.onMesg(Number(Profile.MesgNum["SESSION"]), sessionMesg);

    const parsed = await parseFitWorkoutBytes(enc.close());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.workout.title).toBe("Kiprun 2x1000m");
    expect(parsed.workout.laps[1]?.intensity_type).toBe("active");
    expect(parsed.workout.laps[1]?.wkt_step_index).toBe(1);
    expect(parsed.workout.structured_workout?.source).toBe("fit_workout_steps");
    expect(parsed.workout.structured_workout?.steps).toHaveLength(4);
    const activeMerged = parsed.workout.structured_workout?.steps[1];
    expect(activeMerged?.intensity_type).toBe("active");
    expect(activeMerged?.distance_m).toBe(2000);
    expect(activeMerged?.duration_sec).toBe(484);
    expect(activeMerged?.target_type).toBe("pace");
    expect(activeMerged?.target_pace_low_sec_per_km).toBe(238);
    expect(activeMerged?.target_pace_high_sec_per_km).toBe(250);
    const recStep = parsed.workout.structured_workout?.steps[2];
    expect(recStep?.target_type).toBe("heart_rate");
    expect(recStep?.target_hr_low_bpm).toBe(120);
    expect(recStep?.target_hr_high_bpm).toBe(145);

    // Warmup + cooldown FIT workout with no active step -> structured_workout null, title fallback kept
    const passiveEnc = new Encoder();
    passiveEnc.onMesg(Number(Profile.MesgNum["FILE_ID"]), fileId);
    const passiveWkt: WorkoutMesg = {
      wktName: "Recovery Mobility",
      sport: "running",
      numValidSteps: 2,
    };
    passiveEnc.onMesg(Number(Profile.MesgNum["WORKOUT"]), passiveWkt);
    const passiveLaps: LapMesg[] = [
      {
        startTime: new Date(baseMs),
        timestamp: new Date(baseMs + 300_000),
        totalElapsedTime: 300,
        totalTimerTime: 300,
        totalDistance: 800,
        intensity: "warmup",
        wktStepIndex: 0,
      },
      {
        startTime: new Date(baseMs + 300_000),
        timestamp: new Date(baseMs + 600_000),
        totalElapsedTime: 300,
        totalTimerTime: 300,
        totalDistance: 800,
        intensity: "cooldown",
        wktStepIndex: 1,
      },
    ];
    for (const pl of passiveLaps) {
      passiveEnc.onMesg(Number(Profile.MesgNum["LAP"]), pl);
    }
    passiveEnc.onMesg(Number(Profile.MesgNum["SESSION"]), sessionMesg);
    const passiveParsed = await parseFitWorkoutBytes(passiveEnc.close());
    expect(passiveParsed.ok).toBe(true);
    if (passiveParsed.ok) {
      expect(passiveParsed.workout.title).toBe("Recovery Mobility");
      expect(passiveParsed.workout.structured_workout).toBeNull();
    }

    // speedLap targetType (12) keeps custom pace bounds in raw customTargetValueLow/High (mm/s)
    const speedLapEnc = new Encoder();
    speedLapEnc.onMesg(Number(Profile.MesgNum["FILE_ID"]), fileId);
    const speedLapStep0: WorkoutStepMesg = {
      messageIndex: 0,
      wktStepName: "Threshold 2k",
      intensity: "active",
      durationType: "distance",
      durationValue: 200_000,
      targetType: "speedLap",
      customTargetValueLow: 3846, // ~4:20 /km
      customTargetValueHigh: 4167, // ~4:00 /km
    };
    const speedLapStep1: WorkoutStepMesg = {
      messageIndex: 1,
      wktStepName: "Cooldown",
      intensity: "cooldown",
      durationType: "time",
      durationValue: 300_000,
    };
    speedLapEnc.onMesg(Number(Profile.MesgNum["WORKOUT_STEP"]), speedLapStep0);
    speedLapEnc.onMesg(Number(Profile.MesgNum["WORKOUT_STEP"]), speedLapStep1);
    const slLap0: LapMesg = {
      startTime: new Date(baseMs),
      timestamp: new Date(baseMs + 480_000),
      totalElapsedTime: 480,
      totalTimerTime: 480,
      totalDistance: 2000,
      intensity: "active",
      wktStepIndex: 0,
    };
    const slLap1: LapMesg = {
      startTime: new Date(baseMs + 480_000),
      timestamp: new Date(baseMs + 780_000),
      totalElapsedTime: 300,
      totalTimerTime: 300,
      totalDistance: 900,
      intensity: "cooldown",
      wktStepIndex: 1,
    };
    speedLapEnc.onMesg(Number(Profile.MesgNum["LAP"]), slLap0);
    speedLapEnc.onMesg(Number(Profile.MesgNum["LAP"]), slLap1);
    speedLapEnc.onMesg(Number(Profile.MesgNum["SESSION"]), sessionMesg);
    const slParsed = await parseFitWorkoutBytes(speedLapEnc.close());
    expect(slParsed.ok).toBe(true);
    if (slParsed.ok) {
      expect(slParsed.workout.structured_workout?.steps[0]?.target_type).toBe("pace");
      expect(
        slParsed.workout.structured_workout?.steps[0]?.target_pace_low_sec_per_km,
      ).toBe(240);
      expect(
        slParsed.workout.structured_workout?.steps[0]?.target_pace_high_sec_per_km,
      ).toBe(260);
    }
  });
});
