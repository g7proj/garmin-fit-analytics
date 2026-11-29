import { describe, expect, it } from "vitest";
import {
  computeBanisterTrimp,
  computeEstimated1RmKg,
  computeEwmaAcwr,
  computeSessionVolumeLoadKg,
} from "@/domain/analytics/workload";
import { HrZoneSecondsSchema, SportCategorySchema } from "@/domain/types/common";

describe("Strength & Olympic Lifting Metrics", () => {
  it("sums working/dropset/amrap/failure sets and ignores warmup/rest sets", () => {
    const load = computeSessionVolumeLoadKg([
      { setType: "warmup", repetitions: 5, weight_kg: 60 },
      { setType: "working", repetitions: 3, weight_kg: 110 },
      { setType: "working", repetitions: 3, weight_kg: 115 },
      { setType: "rest", repetitions: 0, weight_kg: 0 },
      { setType: "amrap", repetitions: 8, weight_kg: 90 },
      { setType: "working", repetitions: 5, weight_kg: 0 }, // bodyweight-only without external load
    ]);

    expect(load).toBe(3 * 110 + 3 * 115 + 8 * 90);
  });

  it("computes Epley e1RM accurately and guards invalid rep counts", () => {
    expect(computeEstimated1RmKg(120, 1)).toBe(120);
    expect(computeEstimated1RmKg(100, 5)).toBe(116.67);
    expect(computeEstimated1RmKg(0, 5)).toBeNull();
    expect(computeEstimated1RmKg(100, 0)).toBeNull();
    expect(computeEstimated1RmKg(80, 15)).toBeNull();
  });
});

describe("Banister TRIMP & EWMA ACWR", () => {
  it("computes deterministic male and female Banister TRIMP and guards invalid HR bounds", () => {
    const maleTrimp = computeBanisterTrimp({
      duration_sec: 3600,
      avg_hr_bpm: 155,
      resting_hr_bpm: 50,
      max_hr_bpm: 190,
      biologicalSex: "male",
    });
    const femaleTrimp = computeBanisterTrimp({
      duration_sec: 3600,
      avg_hr_bpm: 155,
      resting_hr_bpm: 50,
      max_hr_bpm: 190,
      biologicalSex: "female",
    });

    expect(maleTrimp).toBeGreaterThan(120);
    expect(femaleTrimp).toBeGreaterThan(100);
    expect(maleTrimp).not.toBe(femaleTrimp);

    expect(
      computeBanisterTrimp({
        duration_sec: 0,
        avg_hr_bpm: 150,
        resting_hr_bpm: 50,
        max_hr_bpm: 190,
      }),
    ).toBe(0);
    expect(
      computeBanisterTrimp({
        duration_sec: 1800,
        avg_hr_bpm: 48,
        resting_hr_bpm: 50,
        max_hr_bpm: 190,
      }),
    ).toBe(0);
  });

  it("enforces 21-day history cold-start guard and classifies ACWR bands", () => {
    expect(computeEwmaAcwr([]).status).toBe("insufficient_history");
    expect(computeEwmaAcwr(Array.from({ length: 14 }, () => 80)).acwr).toBeNull();
    expect(computeEwmaAcwr(Array.from({ length: 28 }, () => 0)).status).toBe("insufficient_history");

    // Steady-state load -> ACWR = 1.00 (optimal)
    const steady = computeEwmaAcwr(Array.from({ length: 28 }, () => 100));
    expect(steady.acwr).toBe(1);
    expect(steady.status).toBe("optimal");

    // Deload drop -> undertraining (< 0.80)
    const deload = computeEwmaAcwr([
      ...Array.from({ length: 24 }, () => 100),
      10,
      10,
      10,
      10,
    ]);
    expect(deload.status).toBe("undertraining");

    // Moderate ramp -> caution (1.31 - 1.49)
    const caution = computeEwmaAcwr([
      ...Array.from({ length: 25 }, () => 100),
      210,
      210,
      210,
    ]);
    expect(caution.acwr).toBeGreaterThan(1.3);
    expect(caution.acwr).toBeLessThan(1.5);
    expect(caution.status).toBe("caution");

    // Sudden spike -> overload_risk (>= 1.50)
    const spike = computeEwmaAcwr([
      ...Array.from({ length: 24 }, () => 60),
      220,
      240,
      240,
      250,
    ]);
    expect(spike.status).toBe("overload_risk");
  });

  it("validates shared domain schemas strictly", () => {
    expect(SportCategorySchema.parse("olympic_lifting")).toBe("olympic_lifting");
    expect(
      HrZoneSecondsSchema.parse({ z1: 120, z2: 600, z3: 900, z4: 300, z5: 60 }).z3,
    ).toBe(900);
  });
});
