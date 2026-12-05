"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

interface RecordSelectorRailProps<T> {
  readonly title: string;
  readonly items: readonly T[];
  readonly selectedKey: string | null;
  readonly getKey: (item: T) => string;
  readonly onSelect: (key: string) => void;
  readonly renderCard: (item: T, isSelected: boolean) => ReactNode;
  readonly controls?: ReactNode;
  readonly prevLabel: string;
  readonly nextLabel: string;
}

export function RecordSelectorRail<T>({
  title,
  items,
  selectedKey,
  getKey,
  onSelect,
  renderCard,
  controls,
  prevLabel,
  nextLabel,
}: RecordSelectorRailProps<T>) {
  const buttonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const activeIndex = selectedKey
    ? items.findIndex((item) => getKey(item) === selectedKey)
    : 0;
  const resolvedIndex = activeIndex >= 0 ? activeIndex : 0;
  const activeKey = items[resolvedIndex] ? getKey(items[resolvedIndex]) : null;

  useEffect(() => {
    if (!activeKey) return;
    const el = buttonRefs.current.get(activeKey);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({
        behavior: "smooth",
        inline: "nearest",
        block: "nearest",
      });
    }
  }, [activeKey]);

  if (items.length === 0) {
    return null;
  }

  const canGoNewer = resolvedIndex > 0;
  const canGoOlder = resolvedIndex < items.length - 1;

  function stepTo(index: number) {
    const target = items[index];
    if (target) {
      onSelect(getKey(target));
    }
  }

  return (
    <section className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {title}
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {controls}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={!canGoNewer}
              onClick={() => stepTo(resolvedIndex - 1)}
              aria-label={prevLabel}
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] transition hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-8 sm:min-w-8"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!canGoOlder}
              onClick={() => stepTo(resolvedIndex + 1)}
              aria-label={nextLabel}
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] transition hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-8 sm:min-w-8"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {items.map((item) => {
          const key = getKey(item);
          const isSelected = key === activeKey;
          return (
            <button
              key={key}
              ref={(node) => {
                if (node) {
                  buttonRefs.current.set(key, node);
                } else {
                  buttonRefs.current.delete(key);
                }
              }}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(key)}
              className={`min-h-14 w-44 shrink-0 rounded-lg border px-2.5 py-2 text-left text-xs transition sm:w-48 ${
                isSelected
                  ? "border-indigo-500/60 bg-indigo-500/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] hover:border-[var(--border-strong)]"
              }`}
            >
              {renderCard(item, isSelected)}
            </button>
          );
        })}
      </div>
    </section>
  );
}
