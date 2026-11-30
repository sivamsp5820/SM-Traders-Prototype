import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { MODAL_PANEL_TRANSITION, OVERLAY_BACKDROP_TRANSITION } from '../lib/motionTokens';

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string[]; label: string }>;
}> = [
  {
    title: 'Global & Quick Jump',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open Quick Jump & Live Record Search' },
      { keys: ['?'], label: 'Open / Close Keyboard Shortcuts Guide' },
      { keys: ['Alt', 'D'], label: 'Toggle Comfortable / Compact Row Density' },
      { keys: ['Esc'], label: 'Close active drawer, modal, or command palette' },
    ],
  },
  {
    title: 'Quick Record Creation',
    items: [
      { keys: ['Alt', 'N'], label: 'New Sales Invoice (opens Sales Billing modal)' },
      { keys: ['Alt', 'R'], label: 'Record Customer Receipt (opens Collections modal)' },
    ],
  },
  {
    title: 'Module Navigation (Press G then Key)',
    items: [
      { keys: ['G', 'D'], label: 'Go to Dashboard' },
      { keys: ['G', 'S'], label: 'Go to Sales & Billing' },
      { keys: ['G', 'P'], label: 'Go to Purchase & GRN' },
      { keys: ['G', 'I'], label: 'Go to Inventory & Godowns' },
      { keys: ['G', 'C'], label: 'Go to Collections & Payments' },
      { keys: ['G', 'M'], label: 'Go to Manufacturing & BOM' },
    ],
  },
];

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="shortcuts-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={OVERLAY_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard Shortcuts"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={MODAL_PANEL_TRANSITION}
            className="w-full max-w-xl erp-drawer-surface border rounded-[var(--erp-radius-panel)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b erp-border">
              <div className="flex items-center gap-2.5">
                <Keyboard className="w-4 h-4 erp-accent-text" />
                <div>
                  <h2 className="text-base font-bold text-[var(--erp-ink)]">Keyboard Shortcuts</h2>
                  <p className="text-xs text-[var(--erp-ink-muted)]">
                    Shortcuts are automatically paused while typing in forms.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Keyboard Shortcuts"
                className="p-2 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {SHORTCUT_GROUPS.map((group) => (
                <div key={group.title} className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--erp-ink-muted)]">
                    {group.title}
                  </h3>
                  <div className="divide-y divide-[var(--erp-border)]/70 border erp-border rounded-md overflow-hidden">
                    {group.items.map((item) => (
                      <div
                        key={item.label}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-4 erp-surface"
                      >
                        <span className="text-xs text-[var(--erp-ink-secondary)]">{item.label}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.keys.map((k, idx) => (
                            <React.Fragment key={`${item.label}-${k}`}>
                              {idx > 0 && (
                                <span className="text-[10px] text-[var(--erp-ink-muted)]">+</span>
                              )}
                              <kbd className="inline-flex items-center justify-center min-w-[1.5rem] px-1.5 py-0.5 text-[11px] font-semibold num border erp-border erp-surface-subtle rounded text-[var(--erp-ink)]">
                                {k}
                              </kbd>
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
