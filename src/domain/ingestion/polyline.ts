/**
 * Compact GPS Polyline encoding, Haversine distance, and Heart Rate Zone bucketing utilities.
 */

import type { HrZoneSeconds } from "@/domain/types/common";

export type LatLngTuple = readonly [lat: number, lng: number];

const EARTH_RADIUS_M = 6_371_000;

function encodeSignedCoordinate(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let encoded = "";
  while (v >= 0x20) {
    encoded += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>>= 5;
  }
  encoded += String.fromCharCode(v + 63);
  return encoded;
}

/**
 * Downsamples a sequence of items evenly to at most `maxPoints` while always preserving
 * the first and last point.
 */
export function downsampleEvenly<T>(items: readonly T[], maxPoints = 500): T[] {
  if (items.length <= maxPoints || maxPoints < 2) {
    return [...items];
  }
  const sampled: T[] = [];
  const step = (items.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.min(items.length - 1, Math.round(i * step));
    const item = items[idx];
    if (item !== undefined) {
      sampled.push(item);
    }
  }
  return sampled;
}

/**
 * Encodes WGS84 `[lat, lng]` coordinates into a compact Google Encoded Polyline string.
 * Filters out invalid out-of-range coordinates (`|lat| > 90` or `|lng| > 180`).
 */
export function encodeGooglePolyline(
  rawCoords: readonly LatLngTuple[],
  maxPoints = 500,
): string | null {
  const validCoords = rawCoords.filter(
    ([lat, lng]) =>
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180,
  );

  if (validCoords.length < 2) {
    return null;
  }

  const coords = downsampleEvenly(validCoords, maxPoints);
  let lastLatE5 = 0;
  let lastLngE5 = 0;
  let result = "";

  for (const [lat, lng] of coords) {
    const latE5 = Math.round(lat * 1e5);
    const lngE5 = Math.round(lng * 1e5);
    result += encodeSignedCoordinate(latE5 - lastLatE5);
    result += encodeSignedCoordinate(lngE5 - lastLngE5);
    lastLatE5 = latE5;
    lastLngE5 = lngE5;
  }

  return result;
}

/**
 * Decodes a Google Encoded Polyline string back into `[lat, lng]` coordinate pairs
 * for lightweight client-side SVG route rendering.
 */
export function decodeGooglePolyline(encoded: string): LatLngTuple[] {
  if (!encoded) return [];
  const coords: LatLngTuple[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    lat += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    if (index >= encoded.length) break;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    lng += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    coords.push([lat / 1e5, lng / 1e5]);
  }

  return coords;
}

/**
 * Computes great-circle Haversine distance in meters between two WGS84 points.
 */
export function haversineDistanceMeters(a: LatLngTuple, b: LatLngTuple): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const h =
    sinHalfLat * sinHalfLat +
    Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Converts a nullable sample array into a dense numeric array (with `0` fill for isolated dropouts),
 * or returns `null` when the channel was absent across all samples.
 */
export function toDenseStreamChannel(values: readonly (number | null)[]): number[] | null {
  if (!values.some((v) => v !== null)) {
    return null;
  }
  return values.map((v) => v ?? 0);
}

/**
 * Computes 5-zone heart rate duration buckets (seconds) from timestamped HR samples.
 * Zone boundaries (% of maxHr_bpm): Z1 <60%, Z2 60-70%, Z3 70-80%, Z4 80-90%, Z5 >=90%.
 */
export function computeHrZoneSecondsFromStream(
  offsetsSec: readonly number[],
  hrSamplesBpm: readonly (number | null)[],
  maxHr_bpm = 190,
): HrZoneSeconds {
  const zones = { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 };
  if (offsetsSec.length < 2 || maxHr_bpm <= 0) {
    return zones;
  }

  for (let i = 1; i < offsetsSec.length; i++) {
    const prevOffset = offsetsSec[i - 1] ?? 0;
    const currOffset = offsetsSec[i] ?? prevOffset;
    // Cap gap integration at 30s so paused timers do not inflate HR zone time
    const deltaSec = Math.max(0, Math.min(30, currOffset - prevOffset));
    const hr = hrSamplesBpm[i];

    if (hr === null || hr === undefined || hr < 20 || deltaSec === 0) {
      continue;
    }

    const pct = hr / maxHr_bpm;
    if (pct < 0.6) {
      zones.z1 += deltaSec;
    } else if (pct < 0.7) {
      zones.z2 += deltaSec;
    } else if (pct < 0.8) {
      zones.z3 += deltaSec;
    } else if (pct < 0.9) {
      zones.z4 += deltaSec;
    } else {
      zones.z5 += deltaSec;
    }
  }

  return {
    z1: Math.round(zones.z1),
    z2: Math.round(zones.z2),
    z3: Math.round(zones.z3),
    z4: Math.round(zones.z4),
    z5: Math.round(zones.z5),
  };
}
