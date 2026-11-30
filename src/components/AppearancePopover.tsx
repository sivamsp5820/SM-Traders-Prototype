import React, { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, SlidersHorizontal, Sun } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  getThemeDefinition,
  UI_THEMES,
  type RowDensity,
  type UiThemeId,
} from '../lib/uiTheme';
import { POPOVER_TRANSITION, SPRING_TAB } from '../lib/motionTokens';

export function AppearancePopover({
  uiTheme,
  darkMode,
  density,
  onChangeTheme,
  onToggleDark,
  onChangeDensity,
}: {
  uiTheme: UiThemeId;
  darkMode: boolean;
  density: RowDensity;
  onChangeTheme: (id: UiThemeId) => void;
  onToggleDark: () => void;
  onChangeDensity: (d: RowDensity) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const currentDef = getThemeDefinition(uiTheme);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Workspace appearance and theme"
        className="inline-flex items-center gap-2 rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--erp-ink-secondary)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <Palette className="w-3.5 h-3.5 erp-accent-text shrink-0" />
        <span className="hidden xl:inline">{currentDef.shortName}</span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            key="appearance-popover"
            role="dialog"
            aria-label="Appearance & Visual Theme"
            initial={{ opacity: 0, scale: 0.96, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -6 }}
            transition={POPOVER_TRANSITION}
            className="origin-top-right absolute right-0 mt-2 w-80 sm:w-[340px] max-w-[calc(100vw-2rem)] erp-drawer-surface border rounded-[var(--erp-radius-panel)] shadow-2xl p-4 z-50 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b erp-border">
              <div>
                <p className="text-xs font-bold text-[var(--erp-ink)]">Visual Style</p>
                <p className="text-[11px] text-[var(--erp-ink-muted)]">
                  Switch workspace aesthetic and table density
                </p>
              </div>
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--erp-ink-muted)]" />
            </div>

            <div className="space-y-1.5" role="radiogroup" aria-label="UI Visual Theme">
              {UI_THEMES.map((t) => {
                const selected = t.id === uiTheme;
                return (
                  <motion.button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    whileTap={{ scale: 0.985 }}
                    onClick={() => onChangeTheme(t.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[var(--erp-accent)] bg-[var(--erp-accent-soft)]'
                        : 'border-transparent hover:bg-[var(--erp-surface-subtle)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-7 h-7 rounded border border-black/10 dark:border-white/15 overflow-hidden flex shrink-0"
                        style={{ backgroundColor: t.swatches.canvas }}
                      >
                        <span className="w-2.5 h-full" style={{ backgroundColor: t.swatches.rail }} />
                        <span className="flex-1 flex flex-col justify-end p-1">
                          <span
                            className="h-1.5 w-full rounded-xs"
                            style={{ backgroundColor: t.swatches.accent }}
                          />
                        </span>
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--erp-ink)] truncate">{t.name}</p>
                        <p className="text-[11px] text-[var(--erp-ink-muted)] truncate">
                          {t.tagline} · {t.displayFontLabel}
                        </p>
                      </div>
                    </div>
                    {selected && <Check className="w-3.5 h-3.5 erp-accent-text shrink-0" />}
                  </motion.button>
                );
              })}
            </div>

            <div className="pt-3 border-t erp-border grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[var(--erp-ink-muted)]">Mode</p>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={onToggleDark}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--erp-ink)] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                >
                  {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  {darkMode ? 'Light Mode' : 'Dark Mode'}
                </motion.button>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[var(--erp-ink-muted)]">Row Density</p>
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md erp-surface-subtle border erp-border">
                  {(['comfortable', 'compact'] as const).map((mode) => {
                    const active = density === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeDensity(mode)}
                        className={`relative py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                          active
                            ? 'erp-accent-text'
                            : 'text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="popover-density-active"
                            transition={SPRING_TAB}
                            aria-hidden="true"
                            className="absolute inset-0 rounded bg-[var(--erp-surface)] shadow-xs"
                          />
                        )}
                        <span className="relative z-10">
                          {mode === 'comfortable' ? 'Comfy' : 'Compact'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
