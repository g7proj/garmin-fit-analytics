"use client";

import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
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

function getTileConfig(styleMode: MapStyleMode) {
  return {
    url:
      styleMode === "topo"
        ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
        : "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    attribution:
      styleMode === "topo"
        ? "Tiles &copy; Esri &mdash; Esri, USGS, NOAA"
        : "Tiles &copy; Esri &mdash; Source: Esri, HERE, Garmin, OpenStreetMap",
  };
}

export function RouteMap({ encodedPolyline, theme, locale }: RouteMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<Leaflet.Map | null>(null);
  const tileLayerRef = useRef<Leaflet.TileLayer | null>(null);
  const casingLineRef = useRef<Leaflet.Polyline | null>(null);
  const lastFittedPolylineRef = useRef<string | null>(null);
  const savedViewRef = useRef<{ center: [number, number]; zoom: number } | null>(null);

  const [styleMode, setStyleMode] = useState<MapStyleMode>("street");
  const styleModeRef = useRef<MapStyleMode>("street");

  const [privacyTrim, setPrivacyTrim] = useState(false);
  const [showKmMarkers, setShowKmMarkers] = useState(true);

  const geometry = useMemo(
    () => extractRouteGeometry(encodedPolyline, privacyTrim ? 200 : 0),
    [encodedPolyline, privacyTrim],
  );

  // Mount map & route layers; preserve current center/zoom when toggling markers or privacy trim.
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || !geometry) return;

    let cancelled = false;
    let cleanupMap: (() => void) | null = null;

    async function mountLeaflet() {
      const L = await import("leaflet");
      if (cancelled || !container || !geometry) return;

      const currentStyle = styleModeRef.current;
      const isDarkDom = document.documentElement.classList.contains("dark");
      const tileCfg = getTileConfig(currentStyle);

      const map = L.map(container, {
        zoomControl: true,
        attributionControl: true,
        scrollWheelZoom: false,
      });

      const tileLayer = L.tileLayer(tileCfg.url, {
        maxZoom: 18,
        attribution: tileCfg.attribution,
      }).addTo(map);

      const latLngs = geometry.coordinates.map(([lat, lng]) => L.latLng(lat, lng));

      const casingLine = L.polyline(latLngs, {
        color: isDarkDom && currentStyle === "street" ? "#1e1b4b" : "#ffffff",
        weight: 7,
        opacity: 0.85,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(map);

      const routeLine = L.polyline(latLngs, {
        color: "#6366f1",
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

      if (showKmMarkers && geometry.kmMarkers.length > 0) {
        const step = geometry.kmMarkers.length > 25 ? 5 : geometry.kmMarkers.length > 14 ? 2 : 1;
        for (const m of geometry.kmMarkers) {
          if (m.km % step !== 0 && m.km !== geometry.kmMarkers.length) continue;
          const icon = L.divIcon({
            className: "",
            html: `<div style="display:flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:4px;background:#0f172a;color:#f8fafc;border:1.5px solid #6366f1;font-size:10px;font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,0.4);">${m.km}</div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          });
          L.marker([m.lat, m.lng], { icon, interactive: false }).addTo(map);
        }
      }

      if (lastFittedPolylineRef.current === encodedPolyline && savedViewRef.current) {
        map.setView(savedViewRef.current.center, savedViewRef.current.zoom, { animate: false });
      } else {
        map.fitBounds(routeLine.getBounds(), { padding: [24, 24] });
        lastFittedPolylineRef.current = encodedPolyline;
      }

      mapInstanceRef.current = map;
      tileLayerRef.current = tileLayer;
      casingLineRef.current = casingLine;

      cleanupMap = () => {
        const c = map.getCenter();
        savedViewRef.current = { center: [c.lat, c.lng], zoom: map.getZoom() };
        mapInstanceRef.current = null;
        tileLayerRef.current = null;
        casingLineRef.current = null;
        map.remove();
      };
    }

    void mountLeaflet();

    return () => {
      cancelled = true;
      if (cleanupMap) cleanupMap();
    };
  }, [encodedPolyline, geometry, showKmMarkers, locale]);

  // Swap only the tile layer & casing color on styleMode/theme change without resetting zoom/pan.
  useEffect(() => {
    styleModeRef.current = styleMode;
    let cancelled = false;
    async function swapTileLayer() {
      const map = mapInstanceRef.current;
      if (!map) return;
      const L = await import("leaflet");
      if (cancelled || mapInstanceRef.current !== map) return;

      const tileCfg = getTileConfig(styleMode);
      if (tileLayerRef.current) {
        tileLayerRef.current.remove();
      }
      tileLayerRef.current = L.tileLayer(tileCfg.url, {
        maxZoom: 18,
        attribution: tileCfg.attribution,
      }).addTo(map);

      const isDarkDom = document.documentElement.classList.contains("dark");
      casingLineRef.current?.setStyle({
        color: isDarkDom && styleMode === "street" ? "#1e1b4b" : "#ffffff",
      });
    }

    void swapTileLayer();
    return () => {
      cancelled = true;
    };
  }, [styleMode, theme]);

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
                ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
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
        className={`h-72 w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] sm:h-80 ${
          styleMode === "street" ? "map-street-dark" : ""
        }`}
        role="region"
        aria-label={locale === "it" ? "Mappa percorso GPS" : "Interactive GPS route map"}
      />
    </div>
  );
}
