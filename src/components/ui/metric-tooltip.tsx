"use client";

import { Info, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { MetricTooltipCopy } from "@/components/ui/i18n";

interface MetricTooltipProps {
  readonly copy: MetricTooltipCopy;
  readonly labels: {
    readonly what: string;
    readonly how: string;
    readonly action: string;
  };
  readonly align?: "left" | "right";
}

export function MetricTooltip({ copy, labels, align = "left" }: MetricTooltipProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent | TouchEvent) {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        aria-label={copy.title}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={copy.title}
          className={`fixed inset-x-3 bottom-20 z-50 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-left text-xs font-normal normal-case tracking-normal shadow-xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-7 sm:w-80 ${
            align === "right" ? "sm:right-0" : "sm:left-0"
          }`}
        >
          <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
            <span className="font-semibold text-[var(--text-primary)]">{copy.title}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close tooltip"
              className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-2 space-y-2 text-[var(--text-secondary)]">
            <div>
              <span className="font-semibold text-[var(--text-primary)]">{labels.what}: </span>
              {copy.what}
            </div>
            <div>
              <span className="font-semibold text-[var(--text-primary)]">{labels.how}: </span>
              {copy.howToRead}
            </div>
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2 text-[var(--text-primary)]">
              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                {labels.action}:{" "}
              </span>
              {copy.action}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
