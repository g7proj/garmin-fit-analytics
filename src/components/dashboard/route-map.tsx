"use client";

import "leaflet/dist/leaflet.css";
import { EyeOff, Layers, MapPin } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "@/components/ui/i18n";
import type { ThemePreference } from "@/components/ui/theme-language-controls";
import { extractRouteGeometry } from "@/domain/analytics/workout-detail";

interface RouteMapProps {
  readonly encodedPolyline: string;
  readonly theme: ThemePreference;
  readonly locale: Locale;
}

type MapStyleMode = "street" | "topo";

export function RouteMap({ encodedPolyline, theme, locale }: RouteMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const [styleMode, setStyleMode] = useState<MapStyleMode>("street");
  const [privacyTrim, setPrivacyTrim] = useState(false);
  const [showKmMarkers, setShowKmMarkers] = useState(true);

  const geometry = useMemo(
    () => extractRouteGeometry(encodedPolyline, privacyTrim ? 200 : 0),
    [encodedPolyline, privacyTrim],
  );

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || !geometry) return;

    let cancelled = false;
    let cleanupMap: (() => void) | null = null;

    async function mountLeaflet() {
      const L = await import("leaflet");
      if (cancelled || !container || !geometry) return;

      const isDarkDom = document.documentElement.classList.contains("dark");
      const tileUrl =
        styleMode === "topo"
          ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
          : isDarkDom
            ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
            : "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";

      const attribution =
        styleMode === "topo"
          ? "Tiles &copy; Esri &mdash; Esri, USGS, NOAA"
          : '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; CARTO';

      const map = L.map(container, {
        zoomControl: true,
        attributionControl: true,
        scrollWheelZoom: false,
      });

      L.tileLayer(tileUrl, {
        maxZoom: 18,
        attribution,
      }).addTo(map);

      const latLngs = geometry.coordinates.map(([lat, lng]) => L.latLng(lat, lng));

      // Outer casing + inner route stroke for crisp visibility on Street & Topo tiles.
      L.polyline(latLngs, {
        color: isDarkDom && styleMode !== "topo" ? "#022c22" : "#ffffff",
        weight: 7,
        opacity: 0.85,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(map);

      const routeLine = L.polyline(latLngs, {
        color: "#10b981",
        weight: 4,
        opacity: 1,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(map);

      // Start marker
      L.circleMarker([geometry.startPoint[0], geometry.startPoint[1]], {
        radius: 6,
        color: "#ffffff",
        weight: 2,
        fillColor: "#10b981",
        fillOpacity: 1,
      })
        .bindTooltip(locale === "it" ? "Partenza" : "Start")
        .addTo(map);

      // Finish marker
      L.circleMarker([geometry.endPoint[0], geometry.endPoint[1]], {
        radius: 6,
        color: "#ffffff",
        weight: 2,
        fillColor: "#f59e0b",
        fillOpacity: 1,
      })
        .bindTooltip(locale === "it" ? "Arrivo" : "Finish")
        .addTo(map);

      // Kilometer markers (thin out automatically on very long runs > 25 km so map stays clean)
      if (showKmMarkers && geometry.kmMarkers.length > 0) {
        const step = geometry.kmMarkers.length > 25 ? 5 : geometry.kmMarkers.length > 14 ? 2 : 1;
        for (const m of geometry.kmMarkers) {
          if (m.km % step !== 0 && m.km !== geometry.kmMarkers.length) continue;
          const icon = L.divIcon({
            className: "",
            html: `<div style="display:flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:4px;background:#0f172a;color:#f8fafc;border:1.5px solid #10b981;font-size:10px;font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,0.4);">${m.km}</div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          });
          L.marker([m.lat, m.lng], { icon, interactive: false }).addTo(map);
        }
      }

      map.fitBounds(routeLine.getBounds(), { padding: [24, 24] });

      cleanupMap = () => {
        map.remove();
      };
    }

    void mountLeaflet();

    return () => {
      cancelled = true;
      if (cleanupMap) cleanupMap();
    };
  }, [geometry, styleMode, showKmMarkers, theme, locale]);

  if (!geometry) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setStyleMode((prev) => (prev === "street" ? "topo" : "street"))}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2.5 font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {styleMode === "street"
                ? locale === "it"
                  ? "Mappa Stradale"
                  : "Street Map"
                : locale === "it"
                  ? "Topografica"
                  : "Topo Map"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowKmMarkers((prev) => !prev)}
            className={`inline-flex min-h-9 items-center gap-1 rounded-md border px-2.5 font-medium transition ${
              showKmMarkers
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]"
            }`}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Km</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPrivacyTrim((prev) => !prev)}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2.5 font-medium transition ${
            privacyTrim
              ? "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{locale === "it" ? "Privacy ±200m" : "Privacy ±200m"}</span>
        </button>
      </div>

      <div
        ref={mapContainerRef}
        className="h-72 w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] sm:h-80"
        role="region"
        aria-label={locale === "it" ? "Mappa percorso GPS" : "Interactive GPS route map"}
      />
    </div>
  );
}
