"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import type { Locale } from "@/components/ui/i18n";

export type ThemePreference = "system" | "dark" | "light";

const THEME_STORAGE_KEY = "garmin-fit-theme";
const LOCALE_STORAGE_KEY = "garmin-fit-locale";
const PREF_EVENT = "garmin-fit-pref-change";

function applyThemeToDom(pref: ThemePreference): void {
  if (typeof window === "undefined") return;
  const prefersLight =
    window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
  const isLight = pref === "light" || (pref === "system" && prefersLight);
  document.documentElement.classList.toggle("dark", !isLight);
}

function subscribePref(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(PREF_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PREF_EVENT, callback);
  };
}

function getThemeSnapshot(): ThemePreference {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
  } catch {
    // Ignore storage access errors.
  }
  return "system";
}

function getLocaleSnapshot(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "en" || saved === "it") return saved;
  } catch {
    // Ignore storage access errors.
  }
  return "en";
}

export function useThemePreference(): [ThemePreference, (next: ThemePreference) => void] {
  const theme = useSyncExternalStore<ThemePreference>(
    subscribePref,
    getThemeSnapshot,
    () => "system",
  );

  useEffect(() => {
    applyThemeToDom(theme);
    const media = window.matchMedia?.("(prefers-color-scheme: light)");
    if (!media) return;
    const onMediaChange = () => {
      if (getThemeSnapshot() === "system") {
        applyThemeToDom("system");
      }
    };
    media.addEventListener("change", onMediaChange);
    return () => media.removeEventListener("change", onMediaChange);
  }, [theme]);

  function updateTheme(next: ThemePreference) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
    applyThemeToDom(next);
    window.dispatchEvent(new Event(PREF_EVENT));
  }

  return [theme, updateTheme];
}

export function useLocalePreference(): [Locale, (next: Locale) => void] {
  const locale = useSyncExternalStore<Locale>(subscribePref, getLocaleSnapshot, () => "en");

  function updateLocale(next: Locale) {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
    window.dispatchEvent(new Event(PREF_EVENT));
  }

  return [locale, updateLocale];
}

interface ThemeToggleProps {
  readonly theme: ThemePreference;
  readonly onChange: (next: ThemePreference) => void;
  readonly labels: {
    readonly system: string;
    readonly dark: string;
    readonly light: string;
  };
}

export function ThemeToggle({ theme, onChange, labels }: ThemeToggleProps) {
  const nextTheme: ThemePreference =
    theme === "system" ? "dark" : theme === "dark" ? "light" : "system";
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const label =
    theme === "light" ? labels.light : theme === "dark" ? labels.dark : labels.system;

  return (
    <button
      type="button"
      onClick={() => onChange(nextTheme)}
      aria-label={`Theme: ${label}`}
      title={`Theme: ${label}`}
      className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

interface LanguageToggleProps {
  readonly locale: Locale;
  readonly onChange: (next: Locale) => void;
}

export function LanguageToggle({ locale, onChange }: LanguageToggleProps) {
  const nextLocale: Locale = locale === "en" ? "it" : "en";
  return (
    <button
      type="button"
      onClick={() => onChange(nextLocale)}
      aria-label={locale === "en" ? "Switch language to Italian" : "Passa a Inglese"}
      title={locale === "en" ? "English (click for Italiano)" : "Italiano (clicca per English)"}
      className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-strong)]"
    >
      <span aria-hidden="true">{locale === "en" ? "🇬🇧" : "🇮🇹"}</span>
      <span>{locale.toUpperCase()}</span>
    </button>
  );
}
