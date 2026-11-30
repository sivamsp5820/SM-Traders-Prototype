import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT_EXPO } from '../lib/motionTokens';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  durationMs?: number;
  action?: ToastAction;
}

interface ToastItem extends ToastOptions {
  id: number;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (options: ToastOptions) => void;
  success: (title: string, description?: string, action?: ToastAction) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string, action?: ToastAction) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (options: ToastOptions) => {
      const id = nextId.current++;
      const tone: ToastTone = options.tone || 'info';
      const durationMs = options.durationMs ?? (tone === 'error' ? 5200 : 3800);
      setItems((prev) => [...prev.slice(-3), { ...options, id, tone }]);
      if (durationMs > 0) {
        window.setTimeout(() => {
          setItems((prev) => prev.filter((item) => item.id !== id));
        }, durationMs);
      }
    },
    []
  );

  const success = useCallback(
    (title: string, description?: string, action?: ToastAction) =>
      toast({ title, description, tone: 'success', action }),
    [toast]
  );

  const error = useCallback(
    (title: string, description?: string) =>
      toast({ title, description, tone: 'error' }),
    [toast]
  );

  const info = useCallback(
    (title: string, description?: string, action?: ToastAction) =>
      toast({ title, description, tone: 'info', action }),
    [toast]
  );

  return (
    <ToastContext.Provider value={{ toast, success, error, info, dismiss }}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2.5 w-[min(24rem,calc(100vw-2rem))] pointer-events-none no-print"
      >
        <AnimatePresence initial={false}>
          {items.map((item) => {
            const Icon =
              item.tone === 'success'
                ? CheckCircle2
                : item.tone === 'error'
                ? AlertCircle
                : Info;
            const iconColor =
              item.tone === 'success'
                ? 'text-emerald-600 dark:text-emerald-400'
                : item.tone === 'error'
                ? 'text-red-600 dark:text-red-400'
                : 'erp-accent-text';
            const borderTone =
              item.tone === 'error'
                ? 'border-red-300 dark:border-red-900/70'
                : item.tone === 'success'
                ? 'border-emerald-300/80 dark:border-emerald-900/70'
                : 'erp-border';

            return (
              <motion.div
                key={item.id}
                layout
                role={item.tone === 'error' ? 'alert' : 'status'}
                initial={{ opacity: 0, y: 14, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                className={`pointer-events-auto erp-drawer-surface border ${borderTone} rounded-[var(--erp-radius-panel)] shadow-xl px-4 py-3 flex items-start gap-3`}
              >
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--erp-ink)] leading-snug">
                    {item.title}
                  </p>
                  {item.description && (
                    <p className="mt-0.5 text-xs text-[var(--erp-ink-muted)] leading-relaxed">
                      {item.description}
                    </p>
                  )}
                  {item.action && (
                    <button
                      type="button"
                      onClick={() => {
                        item.action?.onClick();
                        dismiss(item.id);
                      }}
                      className="mt-1.5 text-xs font-semibold erp-accent-text hover:underline cursor-pointer"
                    >
                      {item.action.label}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Dismiss notification"
                  className="p-1 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] rounded cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_TOAST: ToastContextValue = {
  toast: () => {},
  success: () => {},
  error: () => {},
  info: () => {},
  dismiss: () => {},
};

export function useToast(): ToastContextValue {
  return useContext(ToastContext) || NOOP_TOAST;
}
