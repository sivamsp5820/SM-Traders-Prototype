import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { motion } from 'motion/react';
import { apiRequest } from '../lib/api';
import { clampProgressScale, EASE_OUT_EXPO, getStaggerDelay, SPRING_TACTILE } from '../lib/motionTokens';
import { getThemeDefinition, type UiThemeId } from '../lib/uiTheme';
import { formatINR } from '../shared/erpEngine';
import type { DashboardData } from '../shared/types';
import type { QuickActionTrigger } from '../App';
import {
  AgingBreakdownCard,
  AnimatedNumber,
  DataPanel,
  ErrorBanner,
  PageHeader,
  SegmentedTabs,
  Sparkline,
  StatusText,
} from '../components/ui/Primitives';

const PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'fy', label: 'Financial Year' },
  { id: 'custom', label: 'Custom' },
];

export function DashboardView({
  onNavigate,
  onQuickAction,
  darkMode = false,
  uiTheme = 'swiss-ledger',
}: {
  onNavigate: (route: string, subTab?: string) => void;
  onQuickAction?: (type: QuickActionTrigger['type'], opts?: { partyId?: number; refNumber?: string }) => void;
  darkMode?: boolean;
  uiTheme?: UiThemeId;
}) {
  const [period, setPeriod] = useState('month');
  const [fromDate, setFromDate] = useState('2026-11-01');
  const [toDate, setToDate] = useState('2026-11-29');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const themeDef = getThemeDefinition(uiTheme);
  const chartPalette = darkMode ? themeDef.chartColors.dark : themeDef.chartColors.light;

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const qs =
        period === 'custom'
          ? `?period=custom&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`
          : `?period=${encodeURIComponent(period)}`;
      const res = await apiRequest<DashboardData>(`/dashboard${qs}`);
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [period, fromDate, toDate]);

  const totalInventoryValuation = useMemo(() => {
    if (!data) return 0;
    return data.stockByCategory.reduce((acc, c) => acc + Number(c.total_value || 0), 0);
  }, [data]);

  const collectionRatePct = useMemo(() => {
    if (!data || data.kpis.periodSales <= 0) return 0;
    return Math.min(100, Math.round((data.kpis.collectionsReceived / data.kpis.periodSales) * 100));
  }, [data]);

  const sparkSeries = useMemo(() => {
    if (!data) {
      return { sales: [], collections: [], purchases: [], stock: [] };
    }
    return {
      sales: data.monthlyTrend.map((m) => Number(m.sales || 0)),
      collections: data.monthlyTrend.map((m) => Number(m.collections || 0)),
      purchases: data.monthlyTrend.map((m) => Number(m.purchases || 0)),
      stock: data.stockByCategory.map((c) => Number(c.total_value || 0)),
    };
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Financial Year 2026-27 · Ambattur Plant & Trading Desk"
        title="Operations Dashboard"
        subtitle="Real-time financial position, fulfillment bottlenecks, and ledger-reconciled inventory."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs tabs={PERIODS} active={period} onChange={setPeriod} />
            {period === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  aria-label="Custom start date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] text-[var(--erp-ink)] px-2.5 py-1.5 text-xs num"
                />
                <span className="text-[var(--erp-ink-muted)]">to</span>
                <input
                  type="date"
                  aria-label="Custom end date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] text-[var(--erp-ink)] px-2.5 py-1.5 text-xs num"
                />
              </div>
            )}
          </div>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      {loading && !data ? (
        <div className="erp-surface border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--erp-border)]">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="p-5 space-y-3">
              <div className="h-3 w-24 rounded bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
              <div className="h-7 w-40 rounded bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
              <div className="h-3 w-32 rounded bg-slate-200/60 dark:bg-slate-800/70 animate-pulse" />
            </div>
          ))}
        </div>
      ) : data ? (
        <>
          {/* Unified Architectural Financial Strip with Inline Micro-Sparklines */}
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
            aria-label="Financial Summary Metrics"
            className="erp-surface border grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--erp-border)] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => onNavigate('sales', 'invoices')}
              className="group text-left p-5 hover:bg-[var(--erp-surface-hover)] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--erp-ink-muted)]">Period Sales</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--erp-ink-muted)] group-hover:text-[var(--erp-accent)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
              <div className="mt-2.5 flex items-end justify-between gap-2">
                <p className="text-[21px] xl:text-[22px] font-bold text-[var(--erp-ink)] num tracking-tight whitespace-nowrap">
                  <AnimatedNumber value={data.kpis.periodSales} format={formatINR} />
                </p>
                <Sparkline
                  values={sparkSeries.sales}
                  label="6-month sales trend"
                  width={68}
                  height={22}
                  strokeColor={chartPalette.sales}
                />
              </div>
              <p className="mt-2 text-xs text-[var(--erp-ink-muted)] num truncate">
                Today {formatINR(data.kpis.todaySales)} · FY {formatINR(data.kpis.yearSales)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('reports', 'book-debit')}
              className="group text-left p-5 hover:bg-[var(--erp-surface-hover)] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--erp-ink-muted)]">
                  Customer Receivables
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--erp-ink-muted)] group-hover:text-[var(--erp-accent)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
              <div className="mt-2.5 flex items-end justify-between gap-2">
                <p className="text-[21px] xl:text-[22px] font-bold text-[var(--erp-ink)] num tracking-tight whitespace-nowrap">
                  <AnimatedNumber value={data.kpis.customerOutstanding} format={formatINR} />
                </p>
                <Sparkline
                  values={sparkSeries.collections}
                  label="6-month collections trend"
                  width={68}
                  height={22}
                  strokeColor={chartPalette.collections}
                />
              </div>
              <p className="mt-2 text-xs text-[var(--erp-ink-muted)] num truncate">
                Collected {formatINR(data.kpis.collectionsReceived)} · {collectionRatePct}% rate
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('purchase', 'bills')}
              className="group text-left p-5 hover:bg-[var(--erp-surface-hover)] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--erp-ink-muted)]">
                  Supplier Payables
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--erp-ink-muted)] group-hover:text-[var(--erp-accent)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
              <div className="mt-2.5 flex items-end justify-between gap-2">
                <p className="text-[21px] xl:text-[22px] font-bold text-[var(--erp-ink)] num tracking-tight whitespace-nowrap">
                  <AnimatedNumber value={data.kpis.supplierPayables} format={formatINR} />
                </p>
                <Sparkline
                  values={sparkSeries.purchases}
                  label="6-month purchases trend"
                  width={68}
                  height={22}
                  strokeColor={chartPalette.purchases}
                />
              </div>
              <p className="mt-2 text-xs text-[var(--erp-ink-muted)] num truncate">
                Period Purchases {formatINR(data.kpis.monthPurchases)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('reports', 'stock-statement')}
              className="group text-left p-5 hover:bg-[var(--erp-surface-hover)] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--erp-ink-muted)]">
                  Stock Valuation
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--erp-ink-muted)] group-hover:text-[var(--erp-accent)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
              </div>
              <div className="mt-2.5 flex items-end justify-between gap-2">
                <p className="text-[21px] xl:text-[22px] font-bold text-[var(--erp-ink)] num tracking-tight whitespace-nowrap">
                  <AnimatedNumber value={data.kpis.totalStockValue} format={formatINR} />
                </p>
                <Sparkline
                  values={sparkSeries.stock}
                  label="Stock class valuation profile"
                  width={68}
                  height={22}
                  strokeColor={chartPalette.sales}
                />
              </div>
              <p className="mt-2 text-xs text-[var(--erp-ink-muted)] num truncate">
                {data.kpis.totalStockUnits} units ·{' '}
                <span className={data.kpis.lowStockCount > 0 ? 'text-amber-700 dark:text-amber-400 font-semibold' : ''}>
                  {data.kpis.lowStockCount} reorder alerts
                </span>
              </p>
            </button>
          </motion.section>

          {/* Operational Bottleneck & Pipeline Strip */}
          <section
            aria-label="Operational Pipeline Queue"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3.5"
          >
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -2, transition: SPRING_TACTILE }}
              whileTap={{ scale: 0.99 }}
              transition={{ duration: 0.2, delay: getStaggerDelay(0, 40, 160), ease: EASE_OUT_EXPO }}
              onClick={() => onNavigate('sales', 'orders')}
              className="group text-left erp-surface border px-4 py-3.5 hover:border-[var(--erp-accent)] transition-colors cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-medium text-[var(--erp-ink-muted)]">01. Pending Sales Orders</p>
                <span className="text-lg font-bold text-[var(--erp-ink)] num">
                  <AnimatedNumber value={data.kpis.pendingSalesOrders} />
                </span>
              </div>
              <p className="mt-1.5 text-xs erp-accent-text font-semibold inline-flex items-center gap-1">
                Convert to invoice <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
              </p>
            </motion.button>

            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -2, transition: SPRING_TACTILE }}
              whileTap={{ scale: 0.99 }}
              transition={{ duration: 0.2, delay: getStaggerDelay(1, 40, 160), ease: EASE_OUT_EXPO }}
              onClick={() => onNavigate('dispatch', 'pending')}
              className="group text-left erp-surface border px-4 py-3.5 hover:border-amber-600/60 dark:hover:border-amber-500/60 transition-colors cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-medium text-[var(--erp-ink-muted)]">02. Awaiting Dispatch</p>
                <span className="text-lg font-bold text-amber-700 dark:text-amber-400 num">
                  <AnimatedNumber value={data.kpis.pendingDispatches} />
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[var(--erp-ink-secondary)] font-medium inline-flex items-center gap-1">
                Confirm & deduct stock <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
              </p>
            </motion.button>

            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -2, transition: SPRING_TACTILE }}
              whileTap={{ scale: 0.99 }}
              transition={{ duration: 0.2, delay: getStaggerDelay(2, 40, 160), ease: EASE_OUT_EXPO }}
              onClick={() => onNavigate('manufacturing', 'orders')}
              className="group text-left erp-surface border px-4 py-3.5 hover:border-[var(--erp-accent)] transition-colors cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-medium text-[var(--erp-ink-muted)]">03. Production Active</p>
                <span className="text-lg font-bold erp-accent-text num">
                  <AnimatedNumber value={data.kpis.activeProductionOrders} />
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[var(--erp-ink-secondary)] font-medium inline-flex items-center gap-1">
                Monitor shop floor <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
              </p>
            </motion.button>

            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -2, transition: SPRING_TACTILE }}
              whileTap={{ scale: 0.99 }}
              transition={{ duration: 0.2, delay: getStaggerDelay(3, 40, 160), ease: EASE_OUT_EXPO }}
              onClick={() => onNavigate('followups', 'overdue')}
              className="group text-left erp-surface border px-4 py-3.5 hover:border-red-600/50 dark:hover:border-red-500/50 transition-colors cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-medium text-[var(--erp-ink-muted)]">04. Overdue Follow-ups</p>
                <span
                  className={`text-lg font-bold num ${
                    data.kpis.overdueFollowups > 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  <AnimatedNumber value={data.kpis.overdueFollowups} />
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[var(--erp-ink-secondary)] font-medium inline-flex items-center gap-1">
                Review commitments <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
              </p>
            </motion.button>
          </section>

          {/* Chart & Inventory Allocation Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <DataPanel
              className="lg:col-span-8 flex flex-col"
              title="Sales, Purchases & Cash Collections"
              subtitle="6-month posted ledger comparison (INR)"
              action={
                <div className="flex items-center gap-3 text-xs text-[var(--erp-ink-muted)]">
                  <span style={{ color: chartPalette.sales }} className="font-semibold">Sales</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--erp-ink-secondary)] font-medium">Purchases</span>
                  <span aria-hidden="true">·</span>
                  <span style={{ color: chartPalette.collections }} className="font-semibold">Collections Line</span>
                </div>
              }
            >
              <div className="p-5 flex-1">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data.monthlyTrend} barGap={5}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={chartPalette.grid}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 12, fill: chartPalette.axis }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: chartPalette.axis }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                      />
                      <Tooltip
                        formatter={(val: unknown) => formatINR(Number(val))}
                        contentStyle={{
                          backgroundColor: chartPalette.tooltipBg,
                          border: `1px solid ${chartPalette.tooltipBorder}`,
                          borderRadius: '6px',
                          fontSize: '12px',
                          color: chartPalette.tooltipInk,
                        }}
                      />
                      <Bar
                        dataKey="sales"
                        name="Sales"
                        fill={chartPalette.sales}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={30}
                      />
                      <Bar
                        dataKey="purchases"
                        name="Purchases"
                        fill={chartPalette.purchases}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={30}
                      />
                      <Line
                        type="monotone"
                        dataKey="collections"
                        name="Collections"
                        stroke={chartPalette.collections}
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: chartPalette.collections }}
                        activeDot={{ r: 5 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </DataPanel>

            <DataPanel
              className="lg:col-span-4 flex flex-col justify-between"
              title="Inventory Composition"
              subtitle="Live valuation share by stock class"
            >
              <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  {data.stockByCategory.map((cat, idx) => {
                    const share =
                      totalInventoryValuation > 0
                        ? Math.round((Number(cat.total_value) / totalInventoryValuation) * 100)
                        : 0;
                    const barFill =
                      idx === 0
                        ? chartPalette.sales
                        : idx === 1
                        ? chartPalette.purchases
                        : chartPalette.collections;
                    return (
                      <div key={cat.product_type} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-semibold text-[var(--erp-ink)]">
                            {cat.product_type}
                          </span>
                          <span className="font-semibold text-[var(--erp-ink)] num">
                            {formatINR(cat.total_value)}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-200/75 dark:bg-slate-800 overflow-hidden">
                          <motion.div
                            className="h-full w-full origin-left rounded-full"
                            style={{ backgroundColor: barFill }}
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: clampProgressScale(share) }}
                            transition={{
                              duration: 0.45,
                              delay: getStaggerDelay(idx, 55, 165),
                              ease: EASE_OUT_EXPO,
                            }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[var(--erp-ink-muted)] num">
                          <span>{cat.total_qty} units in godowns</span>
                          <span>{share}% of total</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-4 border-t erp-border flex items-center justify-between">
                  <span className="text-xs text-[var(--erp-ink-muted)]">Reconciled with Stock Ledger</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('reports', 'stock-statement')}
                    className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Stock Statement →
                  </button>
                </div>
              </div>
            </DataPanel>
          </div>

          {/* Receivables Aging & Cash-Flow Risk */}
          {data.receivablesAging && (
            <AgingBreakdownCard
              aging={data.receivablesAging}
              maxCustomers={4}
              onRecordReceipt={(row) =>
                onQuickAction
                  ? onQuickAction('new-receipt', { partyId: row.party_id })
                  : onNavigate('collections', 'receipts')
              }
              onScheduleFollowup={(row) =>
                onQuickAction
                  ? onQuickAction('new-followup', {
                      partyId: row.party_id,
                      refNumber: row.oldest_invoice_number,
                    })
                  : onNavigate('followups', 'all')
              }
              onViewReport={() => onNavigate('reports', 'book-debit')}
            />
          )}

          {/* Operational Action Queues */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <DataPanel
              title="Invoices Awaiting Separate Dispatch"
              subtitle="Inventory stock deducts strictly when dispatch is confirmed"
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('dispatch', 'pending')}
                  className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer whitespace-nowrap"
                >
                  Open Dispatch Queue →
                </button>
              }
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                      <th className="py-2.5 px-4 text-left font-semibold">Invoice</th>
                      <th className="py-2.5 px-4 text-left font-semibold">Customer</th>
                      <th className="py-2.5 px-4 text-right font-semibold">Amount</th>
                      <th className="py-2.5 px-4 text-left font-semibold">Dispatch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--erp-border)]/70">
                    {data.pendingDispatchList.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-xs text-[var(--erp-ink-muted)]">
                          All posted invoices have been fully dispatched.
                        </td>
                      </tr>
                    ) : (
                      data.pendingDispatchList.slice(0, 5).map((inv) => (
                        <tr
                          key={inv.id}
                          className="hover:bg-[var(--erp-surface-hover)] transition-colors"
                        >
                          <td className="py-2.5 px-4 num text-xs font-semibold text-[var(--erp-ink)] whitespace-nowrap">
                            {inv.invoice_number}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)]">
                            {inv.party_name}
                          </td>
                          <td className="py-2.5 px-4 text-right num text-xs font-medium text-[var(--erp-ink)] whitespace-nowrap">
                            {formatINR(inv.grand_total)}
                          </td>
                          <td className="py-2.5 px-4">
                            <StatusText status={inv.dispatch_status} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </DataPanel>

            <DataPanel
              title="Reorder Alerts & Priority Follow-ups"
              subtitle="Threshold breaches, dispatch reminders, and customer commitments"
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('followups', 'all')}
                  className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer whitespace-nowrap"
                >
                  View All →
                </button>
              }
            >
              <div className="divide-y divide-[var(--erp-border)]/70">
                {data.lowStockProducts.map((ls) => (
                  <div
                    key={`${ls.product_id}-${ls.warehouse_id}`}
                    className="px-5 py-3 flex items-center justify-between gap-3 bg-amber-50/50 dark:bg-amber-950/20"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--erp-ink)] truncate">
                        Reorder Alert · {ls.product_name}
                      </p>
                      <p className="text-xs text-[var(--erp-ink-muted)] num truncate">
                        {ls.product_code} · {ls.warehouse_name} · Min {ls.reorder_level} {ls.unit_name}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-red-700 dark:text-red-400 num whitespace-nowrap">
                      {ls.quantity} {ls.unit_name}
                    </span>
                  </div>
                ))}
                {data.upcomingFollowups.slice(0, 4).map((fu) => (
                  <div
                    key={fu.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--erp-surface-hover)] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--erp-ink)] truncate">
                        {fu.party_name} · {fu.followup_category}
                      </p>
                      <p className="text-xs text-[var(--erp-ink-muted)]">
                        {fu.communication_type} · {fu.assigned_staff} · Due{' '}
                        <span className="num">{fu.next_followup_date || fu.scheduled_date}</span>
                      </p>
                    </div>
                    <StatusText
                      status={
                        (fu.next_followup_date || fu.scheduled_date) < '2026-11-29' ? 'Overdue' : fu.priority
                      }
                    />
                  </div>
                ))}
              </div>
            </DataPanel>
          </div>
        </>
      ) : null}
    </div>
  );
}
