/**
 * Shared formatting helpers for duration, pace, and clock timestamps across dashboard views.
 */

export function formatDuration(sec: number, showSeconds = true): string {
  const rounded = Math.max(0, Math.round(sec));
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (!showSeconds) return `${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

export function formatPaceSecPerKm(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "—";
  const rounded = Math.round(secPerKm);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")} /km`;
}

export function formatPaceFromMps(mps: number | null): string {
  if (!mps || mps <= 0.4) return "—";
  return formatPaceSecPerKm(Math.round(1000 / mps));
}

export function formatClockTime(
  startIso: string,
  offsetSec: number,
  timezoneIana: string,
): string {
  const dt = new Date(new Date(startIso).getTime() + offsetSec * 1000);
  if (Number.isNaN(dt.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezoneIana.trim() || "UTC",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(dt);
  } catch {
    return dt.toISOString().slice(11, 16);
  }
}
