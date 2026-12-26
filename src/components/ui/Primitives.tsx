import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Download, Search, X } from 'lucide-react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import { buildSparklinePaths, type ProgressMetric } from '../../lib/uiTheme';
import { formatINR } from '../../shared/erpEngine';
import type { AgingSummary, OverdueCustomerRow } from '../../shared/types';
import type { SortDirection } from '../../shared/erpAnalytics';
import {
  clampProgressScale,
  DRAWER_PANEL_TRANSITION,
  EASE_OUT_EXPO,
  getMotionDuration,
  getStaggerDelay,
  MODAL_PANEL_TRANSITION,
  OVERLAY_BACKDROP_TRANSITION,
  SPRING_TAB,
} from '../../lib/motionTokens';

export function StatusText({ status }: { status: string }) {
  const s = status.toLowerCase();
  let color = 'text-slate-600 dark:text-slate-300';
  if (
    s.includes('paid') ||
    s.includes('fully dispatched') ||
    s.includes('delivered') ||
    s.includes('completed') ||
    s.includes('received') ||
    s.includes('confirmed') ||
    s.includes('resolved') ||
    s.includes('approved') ||
    s === 'posted' ||
    s === 'active' ||
    s === 'reconciled'
  ) {
    color = 'text-emerald-700 dark:text-emerald-400';
  }
  if (
    s.includes('partial') ||
    s.includes('pending') ||
    s.includes('in progress') ||
    s.includes('transit') ||
    s.includes('investigating') ||
    s.includes('planned') ||
    s.includes('open') ||
    s.includes('low stock') ||
    (s.includes('dispatched') && !s.includes('fully'))
  ) {
    color = 'text-amber-700 dark:text-amber-400';
  }
  if (
    s.includes('unpaid') ||
    s.includes('overdue') ||
    s.includes('cancelled') ||
    s.includes('high') ||
    s.includes('shortage') ||
    s.includes('inactive') ||
    s.includes('mismatch')
  ) {
    color = 'text-red-700 dark:text-red-400';
  }
  return <span className={`text-xs font-semibold whitespace-nowrap ${color}`}>{status}</span>;
}

export function AnimatedNumber({
  value,
  format,
  className = '',
  duration = 0.36,
}: {
  value: number;
  format?: (val: number) => string;
  className?: string;
  duration?: number;
}) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const start = prevRef.current;
    const end = Number.isFinite(value) ? value : 0;
    const resolvedDuration = getMotionDuration(prefersReduced, duration);
    if (resolvedDuration === 0 || start === end) {
      prevRef.current = end;
      setDisplay(end);
      return;
    }

    const controls = animate(start, end, {
      duration: resolvedDuration,
      ease: EASE_OUT_EXPO,
      onUpdate: (latest) => setDisplay(latest),
      onComplete: () => {
        prevRef.current = end;
        setDisplay(end);
      },
    });
    return () => {
      controls.stop();
      prevRef.current = end;
    };
  }, [value, duration, prefersReduced]);

  const formatted = format ? format(display) : String(Math.round(display));
  return <span className={`num ${className}`}>{formatted}</span>;
}

export function PageHeader({
  title,
  subtitle,
  kicker,
  actions,
}: {
  title: string;
  subtitle?: string;
  kicker?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b erp-border">
      <div className="min-w-0">
        {kicker && (
          <p className="text-xs font-semibold erp-accent-text mb-1">{kicker}</p>
        )}
        <h1 className="text-2xl font-bold text-[var(--erp-ink)] leading-tight">{title}</h1>
        {subtitle && (
          <p className="mt-1.5 text-sm text-[var(--erp-ink-muted)] max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2.5 flex-wrap shrink-0">{actions}</div>}
    </div>
  );
}

export function SegmentedTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: string; label: string; count?: number }>;
  active: string;
  onChange: (id: string) => void;
}) {
  const groupId = useId();
  return (
    <div
      role="tablist"
      className="inline-flex items-center gap-1 p-1 erp-surface-subtle border erp-border rounded-lg overflow-x-auto max-w-full"
    >
      {tabs.map((tab) => {
        const isSelected = active === tab.id;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isSelected}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`relative px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isSelected
                ? 'erp-accent-text'
                : 'text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)]'
            }`}
          >
            {isSelected && (
              <motion.span
                layoutId={`segmented-tab-${groupId}`}
                transition={SPRING_TAB}
                aria-hidden="true"
                className="absolute inset-0 rounded-md bg-[var(--erp-surface)] shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center">
              {tab.label}
              {typeof tab.count === 'number' && (
                <span
                  className={`ml-1.5 num font-normal ${
                    isSelected ? 'opacity-80' : 'opacity-65'
                  }`}
                >
                  ({tab.count})
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function DataPanel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`erp-surface border overflow-hidden ${className}`}
    >
      {(title || action) && (
        <div className="px-5 py-3.5 border-b erp-border flex items-center justify-between gap-4">
          <div className="min-w-0">
            {title && (
              <h2 className="text-sm font-bold text-[var(--erp-ink)] truncate">{title}</h2>
            )}
            {subtitle && (
              <p className="text-xs text-[var(--erp-ink-muted)] mt-0.5">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Sparkline({
  values,
  label,
  width = 84,
  height = 24,
  strokeColor,
}: {
  values: number[];
  label: string;
  width?: number;
  height?: number;
  strokeColor?: string;
}) {
  const gradId = useId();
  const geom = buildSparklinePaths(values, width, height, 2.5);
  if (!geom.linePath) return null;
  const stroke = strokeColor || 'var(--erp-accent)';

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      className="shrink-0 overflow-visible"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path
        d={geom.areaPath}
        fill={`url(#${gradId})`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.45, delay: 0.12, ease: EASE_OUT_EXPO }}
      />
      <motion.path
        d={geom.linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
      />
      {geom.lastPoint && (
        <motion.circle
          cx={geom.lastPoint.x}
          cy={geom.lastPoint.y}
          r="2.2"
          fill={stroke}
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.2, delay: 0.42, ease: EASE_OUT_EXPO }}
        />
      )}
    </svg>
  );
}

export function MicroProgressBar({
  metric,
  detail,
  widthClass = 'w-28',
}: {
  metric: ProgressMetric;
  detail?: string;
  widthClass?: string;
}) {
  const barColor =
    metric.tone === 'success'
      ? 'bg-emerald-600 dark:bg-emerald-400'
      : metric.tone === 'warning'
      ? 'bg-amber-600 dark:bg-amber-400'
      : metric.tone === 'danger'
      ? 'bg-red-600 dark:bg-red-400'
      : 'bg-[var(--erp-accent)]';

  const scaleTarget = clampProgressScale(metric.percent);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-[var(--erp-ink-muted)] truncate">{detail || 'Progress'}</span>
        <span className="num font-semibold text-[var(--erp-ink)] shrink-0">{metric.label}</span>
      </div>
      <div className={`h-1.5 ${widthClass} rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden`}>
        <motion.div
          className={`h-full w-full origin-left rounded-full ${barColor}`}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: scaleTarget }}
          transition={{ duration: 0.38, ease: EASE_OUT_EXPO }}
        />
      </div>
    </div>
  );
}

export function WorkflowStepper({
  steps,
}: {
  steps: Array<{ label: string; caption?: string; state: 'done' | 'current' | 'upcoming' }>;
}) {
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Workflow progress">
      {steps.map((step, idx) => {
        const isDone = step.state === 'done';
        const isCurrent = step.state === 'current';
        return (
          <motion.li
            key={step.label}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.2,
              delay: getStaggerDelay(idx, 45, 135),
              ease: EASE_OUT_EXPO,
            }}
            className="flex flex-col gap-1.5 border erp-border rounded-md px-3 py-2.5 erp-surface-subtle"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="num text-[11px] font-semibold text-[var(--erp-ink-muted)]">
                0{idx + 1}.
              </span>
              {isDone ? (
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-0.5">
                  <Check className="w-3 h-3" />
                  Done
                </span>
              ) : isCurrent ? (
                <span className="text-[11px] font-semibold erp-accent-text">Active</span>
              ) : (
                <span className="text-[11px] text-[var(--erp-ink-muted)]">Pending</span>
              )}
            </div>
            <p className="text-xs font-semibold text-[var(--erp-ink)] leading-snug">{step.label}</p>
            {step.caption && (
              <p className="text-[11px] text-[var(--erp-ink-muted)] num truncate">{step.caption}</p>
            )}
          </motion.li>
        );
      })}
    </ol>
  );
}

export function SlideOverDrawer({
  open,
  title,
  kicker,
  subtitle,
  onClose,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  kicker?: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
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
          key="slide-over-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={OVERLAY_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-[2px] no-print"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ x: '100%', opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.6 }}
            transition={DRAWER_PANEL_TRANSITION}
            className="w-full max-w-xl h-full erp-drawer-surface text-[var(--erp-ink)] border-l erp-border shadow-2xl flex flex-col"
          >
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b erp-border shrink-0">
              <div className="min-w-0">
                {kicker && <p className="text-[11px] font-semibold erp-accent-text mb-0.5 num">{kicker}</p>}
                <h2 className="text-lg font-bold text-[var(--erp-ink)] truncate">{title}</h2>
                {subtitle && (
                  <p className="text-xs text-[var(--erp-ink-muted)] mt-0.5 leading-relaxed">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={`Close ${title}`}
                className="p-2 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded-md transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">{children}</div>
            {footer && (
              <div className="px-6 py-3.5 border-t erp-border erp-surface-subtle flex items-center justify-end gap-2.5 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="erp-surface border overflow-hidden">
      <div className="h-10 erp-surface-subtle border-b erp-border" />
      <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="px-4 py-3.5 flex items-center justify-between gap-4">
            <div className="h-3.5 w-32 rounded bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
            <div className="h-3.5 w-48 rounded bg-slate-200/60 dark:bg-slate-800/80 animate-pulse" />
            <div className="h-3.5 w-24 rounded bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  wide,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}) {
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
          key="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={OVERLAY_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4 overflow-y-auto no-print"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={MODAL_PANEL_TRANSITION}
            className={`w-full ${
              wide ? 'max-w-4xl' : 'max-w-2xl'
            } erp-drawer-surface border rounded-[var(--erp-radius-panel)] shadow-2xl max-h-[90vh] flex flex-col`}
          >
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b erp-border shrink-0">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[var(--erp-ink)]">{title}</h2>
                {subtitle && (
                  <p className="text-xs text-[var(--erp-ink-muted)] mt-0.5 leading-relaxed">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={`Close ${title}`}
                className="p-2 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded-md transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-6 py-5 overflow-y-auto flex-1 text-[var(--erp-ink)]">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Field({
  label,
  id,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  id?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-[var(--erp-ink-secondary)]">
        {label}
        {required && <span className="text-red-600 dark:text-red-400 ml-0.5">*</span>}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-[11px] font-medium text-red-700 dark:text-red-400 leading-snug">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-[var(--erp-ink-muted)] leading-snug">{hint}</p>
      ) : null}
    </div>
  );
}

export function TableToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search records…',
  statusFilter,
  onStatusFilterChange,
  statusOptions,
  resultCount,
  totalCount,
  onExportCsv,
  extra,
}: {
  search: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  statusFilter?: string;
  onStatusFilterChange?: (val: string) => void;
  statusOptions?: string[];
  resultCount?: number;
  totalCount?: number;
  onExportCsv?: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 border-b erp-border erp-surface-subtle">
      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[var(--erp-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] pl-8 pr-3 py-1.5 text-xs text-[var(--erp-ink)] placeholder:text-[var(--erp-ink-muted)] focus:border-[var(--erp-accent)] focus:outline-none"
          />
        </div>
        {statusOptions && onStatusFilterChange && (
          <select
            aria-label="Filter by status"
            value={statusFilter || 'All'}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            className="rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--erp-ink)] focus:border-[var(--erp-accent)] focus:outline-none"
          >
            <option value="All">All Statuses</option>
            {statusOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        )}
        {extra}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {typeof resultCount === 'number' && typeof totalCount === 'number' && (
          <span className="text-[11px] text-[var(--erp-ink-muted)] num">
            {resultCount === totalCount
              ? `${totalCount} records`
              : `${resultCount} of ${totalCount}`}
          </span>
        )}
        {onExportCsv && (
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--erp-ink-secondary)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-hover)] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        )}
      </div>
    </div>
  );
}

export function SortableTh({
  label,
  sortKey,
  activeSortKey,
  sortDir,
  onSort,
  align = 'left',
}: {
  label: string;
  sortKey: string;
  activeSortKey: string;
  sortDir: SortDirection;
  onSort: (key: string) => void;
  align?: 'left' | 'right';
}) {
  const isActive = activeSortKey === sortKey;
  return (
    <th
      className={`py-2.5 px-4 font-semibold whitespace-nowrap ${
        align === 'right' ? 'text-right' : 'text-left'
      }`}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 text-xs font-semibold transition-colors cursor-pointer ${
          isActive ? 'erp-accent-text' : 'text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)]'
        } ${align === 'right' ? 'flex-row-reverse' : ''}`}
      >
        <span>{label}</span>
        {isActive ? (
          sortDir === 'asc' ? (
            <ArrowUp className="w-3 h-3" />
          ) : (
            <ArrowDown className="w-3 h-3" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-45" />
        )}
      </button>
    </th>
  );
}

export function AgingBreakdownCard({
  aging,
  maxCustomers = 4,
  onRecordReceipt,
  onScheduleFollowup,
  onViewReport,
}: {
  aging: AgingSummary;
  maxCustomers?: number;
  onRecordReceipt?: (row: OverdueCustomerRow) => void;
  onScheduleFollowup?: (row: OverdueCustomerRow) => void;
  onViewReport?: () => void;
}) {
  const bucketBarColor = (tone: string) => {
    if (tone === 'critical') return 'bg-red-600 dark:bg-red-500';
    if (tone === 'high') return 'bg-orange-500 dark:bg-orange-400';
    if (tone === 'warning') return 'bg-amber-500 dark:bg-amber-400';
    return 'bg-[var(--erp-accent)]';
  };

  const bucketDotColor = (tone: string) => {
    if (tone === 'critical') return 'text-red-700 dark:text-red-400';
    if (tone === 'high') return 'text-orange-700 dark:text-orange-400';
    if (tone === 'warning') return 'text-amber-700 dark:text-amber-400';
    return 'erp-accent-text';
  };

  const visibleCustomers = aging.overdue_customers.slice(0, maxCustomers);

  return (
    <DataPanel
      title="Receivables Aging & Cash-Flow Risk"
      subtitle={`As of ${aging.as_of_date} · ${formatINR(aging.total_overdue)} past due out of ${formatINR(aging.total_outstanding)} open invoices`}
      action={
        onViewReport ? (
          <button
            type="button"
            onClick={onViewReport}
            className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer"
          >
            Full Statement
          </button>
        ) : undefined
      }
    >
      <div className="p-5 space-y-4">
        {/* Stacked aging composition bar */}
        <div className="space-y-2">
          <div
            className="h-2.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden flex gap-0.5"
            role="img"
            aria-label="Receivables aging distribution across 0-30, 31-60, 61-90, and 90+ days"
          >
            {aging.buckets.map((b) =>
              b.share_percent > 0 ? (
                <motion.div
                  key={b.key}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
                  style={{ width: `${Math.max(b.share_percent, 2)}%` }}
                  title={`${b.label}: ${formatINR(b.amount)} (${b.share_percent}%)`}
                  className={`h-full origin-left ${bucketBarColor(b.tone)}`}
                />
              ) : null
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            {aging.buckets.map((b) => (
              <div key={b.key} className="border erp-border rounded-md px-3 py-2 erp-surface-subtle">
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-[11px] font-semibold ${bucketDotColor(b.tone)}`}>
                    {b.label}
                  </span>
                  <span className="text-[11px] num text-[var(--erp-ink-muted)]">
                    {b.share_percent}%
                  </span>
                </div>
                <p className="mt-1 text-sm font-bold num text-[var(--erp-ink)]">
                  {formatINR(b.amount)}
                </p>
                <p className="text-[11px] text-[var(--erp-ink-muted)] num">
                  {b.count} {b.count === 1 ? 'invoice' : 'invoices'}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Customer breakdown with quick actions */}
        {visibleCustomers.length > 0 ? (
          <div className="divide-y divide-[var(--erp-border)]/70 border-t erp-border pt-2">
            {visibleCustomers.map((c) => (
              <div
                key={c.party_id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--erp-ink)] truncate">
                    {c.party_name}
                  </p>
                  <p className="text-[11px] text-[var(--erp-ink-muted)] num">
                    {c.oldest_invoice_number} · {c.invoice_count}{' '}
                    {c.invoice_count === 1 ? 'open bill' : 'open bills'} ·{' '}
                    {c.max_days_overdue > 0 ? (
                      <span
                        className={
                          c.max_days_overdue > 60
                            ? 'text-red-700 dark:text-red-400 font-semibold'
                            : 'text-amber-700 dark:text-amber-400 font-semibold'
                        }
                      >
                        {c.max_days_overdue}d overdue
                      </span>
                    ) : (
                      <span>Due {c.oldest_due_date}</span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="num text-xs font-bold text-[var(--erp-ink)]">
                    {formatINR(c.total_due)}
                  </span>
                  <div className="inline-flex items-center gap-2">
                    {onRecordReceipt && (
                      <button
                        type="button"
                        onClick={() => onRecordReceipt(c)}
                        className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Record Receipt
                      </button>
                    )}
                    {onScheduleFollowup && (
                      <>
                        <span className="text-[var(--erp-ink-muted)]">·</span>
                        <button
                          type="button"
                          onClick={() => onScheduleFollowup(c)}
                          className="text-xs font-medium text-[var(--erp-ink-secondary)] hover:text-[var(--erp-ink)] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Follow-up
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--erp-ink-muted)] py-2">
            All posted sales invoices are fully settled — zero open receivables.
          </p>
        )}
      </div>
    </DataPanel>
  );
}

export const inputCls =
  'w-full rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-3 py-2 text-sm text-[var(--erp-ink)] placeholder:text-[var(--erp-ink-muted)] focus:border-[var(--erp-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--erp-accent)]/20 transition-colors';

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 erp-accent-btn px-4 py-2 text-sm font-semibold disabled:opacity-50 transition-all active:scale-[0.985] whitespace-nowrap shrink-0 cursor-pointer';

export const btnSecondary =
  'inline-flex items-center justify-center gap-2 rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-3.5 py-2 text-sm font-medium text-[var(--erp-ink-secondary)] hover:bg-[var(--erp-surface-subtle)] disabled:opacity-50 transition-all active:scale-[0.985] whitespace-nowrap shrink-0 cursor-pointer';

export const btnDanger =
  'inline-flex items-center justify-center gap-2 rounded-md border border-red-300 dark:border-red-800/80 bg-[var(--erp-surface)] px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 transition-all active:scale-[0.985] whitespace-nowrap shrink-0 cursor-pointer';

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center erp-surface border">
      <p className="text-sm font-semibold text-[var(--erp-ink)]">{title}</p>
      <p className="mt-1.5 text-xs text-[var(--erp-ink-muted)] max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          key="error-banner"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-sm text-red-800 dark:text-red-200"
        >
          <span>{message}</span>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss error"
              className="text-red-700 dark:text-red-300 hover:text-red-900 dark:hover:text-red-100 font-semibold text-xs cursor-pointer whitespace-nowrap"
            >
              Dismiss
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
