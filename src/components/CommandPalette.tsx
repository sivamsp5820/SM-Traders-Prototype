import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Boxes,
  FileText,
  Loader2,
  Receipt,
  Search,
  ShoppingCart,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiRequest } from '../lib/api';
import {
  MODAL_PANEL_TRANSITION,
  OVERLAY_BACKDROP_TRANSITION,
  SPRING_TAB,
} from '../lib/motionTokens';
import type { GlobalSearchEntityType, GlobalSearchHit, GlobalSearchResponse } from '../shared/types';
import { StatusText } from './ui/Primitives';

export interface CommandItem {
  id: string;
  label: string;
  group: string;
  keywords: string;
  route: string;
  subTab?: string;
}

export const COMMAND_ITEMS: CommandItem[] = [
  { id: 'dash', label: 'Operations Dashboard', group: 'Overview', keywords: 'home kpi summary overview aging', route: 'dashboard' },
  { id: 'sales-so', label: 'Sales Orders', group: 'Commercial & Fulfillment', keywords: 'so order customer quote', route: 'sales', subTab: 'orders' },
  { id: 'sales-inv', label: 'Sales Invoices', group: 'Commercial & Fulfillment', keywords: 'gst invoice bill tax', route: 'sales', subTab: 'invoices' },
  { id: 'disp-pend', label: 'Pending Dispatch Queue', group: 'Commercial & Fulfillment', keywords: 'dispatch ship challan truck stock deduct', route: 'dispatch', subTab: 'pending' },
  { id: 'disp-reg', label: 'Dispatch Register', group: 'Commercial & Fulfillment', keywords: 'delivery status lr eway transporter', route: 'dispatch', subTab: 'register' },
  { id: 'col-rec', label: 'Customer Receipts', group: 'Commercial & Fulfillment', keywords: 'collection payment received advance', route: 'collections', subTab: 'receipts' },
  { id: 'col-pay', label: 'Supplier Payments', group: 'Commercial & Fulfillment', keywords: 'vendor payable payout', route: 'collections', subTab: 'payments' },
  { id: 'fu-today', label: "Today's Follow-ups", group: 'Commercial & Fulfillment', keywords: 'reminder call whatsapp email', route: 'followups', subTab: 'today' },
  { id: 'fu-overdue', label: 'Overdue Follow-ups', group: 'Commercial & Fulfillment', keywords: 'late collection follow up', route: 'followups', subTab: 'overdue' },
  { id: 'fu-comp', label: 'Customer Complaints', group: 'Commercial & Fulfillment', keywords: 'issue ticket quality resolution', route: 'followups', subTab: 'complaints' },
  { id: 'pur-po', label: 'Purchase Orders', group: 'Supply & Production', keywords: 'po vendor buy raw material', route: 'purchase', subTab: 'orders' },
  { id: 'pur-grn', label: 'Goods Receipts (GRN)', group: 'Supply & Production', keywords: 'grn inward stock receive', route: 'purchase', subTab: 'grn' },
  { id: 'pur-bill', label: 'Purchase Bills', group: 'Supply & Production', keywords: 'supplier invoice payable gst', route: 'purchase', subTab: 'bills' },
  { id: 'mfg-po', label: 'Production Orders', group: 'Supply & Production', keywords: 'manufacturing batch issue receipt', route: 'manufacturing', subTab: 'orders' },
  { id: 'mfg-bom', label: 'Bill of Materials (BOM)', group: 'Supply & Production', keywords: 'recipe wastage formula', route: 'manufacturing', subTab: 'boms' },
  { id: 'inv-over', label: 'Stock Overview', group: 'Supply & Production', keywords: 'inventory warehouse godown reorder', route: 'inventory', subTab: 'overview' },
  { id: 'inv-led', label: 'Stock Ledger', group: 'Supply & Production', keywords: 'movements inward outward transfer adjustment', route: 'inventory', subTab: 'ledger' },
  { id: 'mst-party', label: 'Parties Master', group: 'Supply & Production', keywords: 'customers suppliers gstin contact', route: 'masters', subTab: 'parties' },
  { id: 'mst-prod', label: 'Products & Pricing', group: 'Supply & Production', keywords: 'items hsn sku rate finished good raw material', route: 'masters', subTab: 'products' },
  { id: 'acc-pl', label: 'Party Ledger', group: 'Finance & Governance', keywords: 'statement debit credit balance', route: 'accounts', subTab: 'party-ledger' },
  { id: 'acc-gl', label: 'General Ledger & Chart of Accounts', group: 'Finance & Governance', keywords: 'coa journal double entry', route: 'accounts', subTab: 'general-ledger' },
  { id: 'acc-cb', label: 'Cash & Bank Books', group: 'Finance & Governance', keywords: 'cashbook bankbook', route: 'accounts', subTab: 'cash-bank' },
  { id: 'acc-vouch', label: 'Journal & Expense Vouchers', group: 'Finance & Governance', keywords: 'credit note debit note expense', route: 'accounts', subTab: 'vouchers' },
  { id: 'acc-stmt', label: 'Trial Balance, P&L & Balance Sheet', group: 'Finance & Governance', keywords: 'financial statements profit loss', route: 'accounts', subTab: 'statements' },
  { id: 'rep-bds', label: 'Book Debit & Aging Statement', group: 'Finance & Governance', keywords: 'receivables outstanding aging print csv', route: 'reports', subTab: 'book-debit' },
  { id: 'rep-stk', label: 'Stock Statement', group: 'Finance & Governance', keywords: 'reconciled valuation inventory print csv', route: 'reports', subTab: 'stock-statement' },
  { id: 'set-main', label: 'Settings, Roles & Audit Trail', group: 'Finance & Governance', keywords: 'users rbac permissions numbering backup', route: 'settings', subTab: 'company' },
  { id: 'set-theme', label: 'Appearance, Visual Themes & Density', group: 'Finance & Governance', keywords: 'theme swiss ledger obsidian nordic satin architectural dark light compact density', route: 'settings', subTab: 'appearance' },
];

const ENTITY_META: Record<
  GlobalSearchEntityType,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  invoice: { label: 'Sales Invoice', icon: FileText },
  party: { label: 'Party', icon: Users },
  product: { label: 'Product / SKU', icon: Boxes },
  dispatch: { label: 'Dispatch Challan', icon: Truck },
  purchase_order: { label: 'Purchase Order', icon: ShoppingCart },
  purchase_bill: { label: 'Purchase Bill', icon: Receipt },
};

type UnifiedResult =
  | { kind: 'record'; key: string; hit: GlobalSearchHit }
  | { kind: 'command'; key: string; item: CommandItem };

export function CommandPalette({
  open,
  onClose,
  onSelect,
  onSelectRecord,
  onOpenShortcuts,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (route: string, subTab?: string) => void;
  onSelectRecord: (hit: GlobalSearchHit) => void;
  onOpenShortcuts?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [liveHits, setLiveHits] = useState<GlobalSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMMAND_ITEMS;
    return COMMAND_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setLiveHits([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<GlobalSearchResponse>(
          `/search?q=${encodeURIComponent(trimmed)}`
        );
        if (!cancelled) {
          setLiveHits(res.hits || []);
        }
      } catch {
        if (!cancelled) {
          setLiveHits([]);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const unifiedResults = useMemo<UnifiedResult[]>(() => {
    const records: UnifiedResult[] = liveHits.map((hit) => ({
      kind: 'record',
      key: `rec-${hit.type}-${hit.id}`,
      hit,
    }));
    const commands: UnifiedResult[] = filteredCommands.map((item) => ({
      kind: 'command',
      key: `cmd-${item.id}`,
      item,
    }));
    return [...records, ...commands];
  }, [liveHits, filteredCommands]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setLiveHits([]);
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, liveHits.length]);

  const executeResult = (entry: UnifiedResult) => {
    if (entry.kind === 'record') {
      onSelectRecord(entry.hit);
    } else {
      onSelect(entry.item.route, entry.item.subTab);
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (unifiedResults.length > 0 ? (i + 1) % unifiedResults.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) =>
          unifiedResults.length > 0
            ? (i - 1 + unifiedResults.length) % unifiedResults.length
            : 0
        );
      } else if (e.key === 'Enter' && unifiedResults[activeIndex]) {
        e.preventDefault();
        executeResult(unifiedResults[activeIndex]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, unifiedResults, activeIndex, onClose]);

  const recordCount = liveHits.length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmd-palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={OVERLAY_BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] bg-slate-950/60 backdrop-blur-[3px] p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Quick Jump Command Palette"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={MODAL_PANEL_TRANSITION}
            className="w-full max-w-2xl erp-drawer-surface border rounded-[var(--erp-radius-panel)] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b erp-border">
              {searching ? (
                <Loader2 className="w-4 h-4 erp-accent-text animate-spin shrink-0" />
              ) : (
                <Search className="w-4 h-4 text-[var(--erp-ink-muted)] shrink-0" />
              )}
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search invoices, parties, SKUs, POs, or jump to any module…"
                aria-label="Search ERP records and modules"
                className="flex-1 bg-transparent text-sm text-[var(--erp-ink)] placeholder:text-[var(--erp-ink-muted)] focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close quick jump"
                className="p-1 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[26rem] overflow-y-auto py-1.5">
              {unifiedResults.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[var(--erp-ink-muted)]">
                  {searching
                    ? 'Searching live ERP records…'
                    : 'No matching ERP records, modules, or statements found.'}
                </p>
              ) : (
                <>
                  {recordCount > 0 && (
                    <div className="px-4 pt-1.5 pb-1 flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--erp-ink-muted)]">
                        Live ERP Records
                      </span>
                      <span className="text-[11px] num text-[var(--erp-ink-muted)]">
                        {recordCount} {recordCount === 1 ? 'match' : 'matches'}
                      </span>
                    </div>
                  )}

                  {unifiedResults.map((entry, idx) => {
                    const active = idx === activeIndex;
                    const showModulesHeader = idx === recordCount && filteredCommands.length > 0;

                    if (entry.kind === 'record') {
                      const meta = ENTITY_META[entry.hit.type];
                      const Icon = meta.icon;
                      return (
                        <button
                          key={entry.key}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => executeResult(entry)}
                          className={`relative w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                            active
                              ? 'erp-accent-text'
                              : 'text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="cmd-palette-active"
                              transition={SPRING_TAB}
                              aria-hidden="true"
                              className="absolute inset-x-1.5 inset-y-0.5 rounded-md erp-accent-soft"
                            />
                          )}
                          <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                            <Icon className="w-4 h-4 shrink-0 opacity-75" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate num">
                                {entry.hit.title}
                              </p>
                              <p className="text-[11px] text-[var(--erp-ink-muted)] truncate">
                                {meta.label} · {entry.hit.subtitle}
                              </p>
                            </div>
                          </div>
                          <div className="relative z-10 flex items-center gap-2.5 shrink-0">
                            {entry.hit.meta && (
                              <span className="num text-xs font-semibold text-[var(--erp-ink)]">
                                {entry.hit.meta}
                              </span>
                            )}
                            {entry.hit.status && <StatusText status={entry.hit.status} />}
                            <ArrowRight
                              className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                                active
                                  ? 'erp-accent-text translate-x-0.5'
                                  : 'text-[var(--erp-ink-muted)] opacity-50'
                              }`}
                            />
                          </div>
                        </button>
                      );
                    }

                    return (
                      <React.Fragment key={entry.key}>
                        {showModulesHeader && (
                          <div
                            className={`px-4 pb-1 ${
                              recordCount > 0 ? 'pt-2.5 mt-1 border-t erp-border' : 'pt-1'
                            }`}
                          >
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--erp-ink-muted)]">
                              Modules & Views
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => executeResult(entry)}
                          className={`relative w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                            active
                              ? 'erp-accent-text'
                              : 'text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="cmd-palette-active"
                              transition={SPRING_TAB}
                              aria-hidden="true"
                              className="absolute inset-x-1.5 inset-y-0.5 rounded-md erp-accent-soft"
                            />
                          )}
                          <div className="relative z-10 min-w-0">
                            <p className="text-xs font-semibold truncate">{entry.item.label}</p>
                            <p className="text-[11px] text-[var(--erp-ink-muted)]">
                              {entry.item.group}
                            </p>
                          </div>
                          <ArrowRight
                            className={`relative z-10 w-3.5 h-3.5 shrink-0 transition-transform ${
                              active
                                ? 'erp-accent-text translate-x-0.5'
                                : 'text-[var(--erp-ink-muted)] opacity-50'
                            }`}
                          />
                        </button>
                      </React.Fragment>
                    );
                  })}
                </>
              )}
            </div>

            <div className="px-4 py-2 border-t erp-border erp-surface-subtle flex items-center justify-between gap-3 text-[11px] text-[var(--erp-ink-muted)]">
              <span>Type 2+ chars to search live invoices, parties, SKUs & POs</span>
              <div className="flex items-center gap-3 shrink-0">
                {onOpenShortcuts && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenShortcuts();
                    }}
                    className="font-semibold erp-accent-text hover:underline cursor-pointer"
                  >
                    Shortcuts (?)
                  </button>
                )}
                <span className="num">Esc to close</span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
