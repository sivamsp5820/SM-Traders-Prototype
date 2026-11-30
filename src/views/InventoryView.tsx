import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Eye, SlidersHorizontal } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { computeFulfillmentProgress } from '../lib/uiTheme';
import { formatINR } from '../shared/erpEngine';
import {
  sortAndFilterRows,
  validateStockAdjustmentDraft,
  type SortDirection,
  type ValidationErrors,
} from '../shared/erpAnalytics';
import type { LookupItem, Product, StockBalanceRow, StockMovement } from '../shared/types';
import type { FocusRecordTarget } from '../App';
import { useToast } from '../components/ToastProvider';
import {
  btnPrimary,
  btnSecondary,
  ErrorBanner,
  Field,
  inputCls,
  MicroProgressBar,
  Modal,
  PageHeader,
  SegmentedTabs,
  SlideOverDrawer,
  SortableTh,
  StatusText,
  TableToolbar,
} from '../components/ui/Primitives';

export function InventoryView({
  initialTab = 'overview',
  canWrite,
  focusRecord,
}: {
  initialTab?: string;
  canWrite: boolean;
  focusRecord?: FocusRecordTarget | null;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [stock, setStock] = useState<StockBalanceRow[]>([]);
  const [ledger, setLedger] = useState<StockMovement[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<LookupItem[]>([]);
  const [whFilter, setWhFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [ledgerProductFilter, setLedgerProductFilter] = useState('');
  const [error, setError] = useState('');

  // Table search, status, sort & Slide-over SKU inspector
  const [stockSearch, setStockSearch] = useState('');
  const [stockStatus, setStockStatus] = useState('All');
  const [stockSortKey, setStockSortKey] = useState('product_code');
  const [stockSortDir, setStockSortDir] = useState<SortDirection>('asc');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [inspectedProductId, setInspectedProductId] = useState<number | null>(null);
  const handledFocusTs = useRef<number>(0);

  // Adjustment modal
  const [adjModal, setAdjModal] = useState(false);
  const [adjProd, setAdjProd] = useState('');
  const [adjWh, setAdjWh] = useState('1');
  const [adjType, setAdjType] = useState<'Increase' | 'Decrease'>('Increase');
  const [adjQty, setAdjQty] = useState('5');
  const [adjReason, setAdjReason] = useState('');
  const [adjErrors, setAdjErrors] = useState<ValidationErrors>({});

  // Transfer modal
  const [trfModal, setTrfModal] = useState(false);
  const [trfProd, setTrfProd] = useState('');
  const [trfFrom, setTrfFrom] = useState('1');
  const [trfTo, setTrfTo] = useState('3');
  const [trfQty, setTrfQty] = useState('5');
  const [trfRemarks, setTrfRemarks] = useState('');
  const [trfErrors, setTrfErrors] = useState<ValidationErrors>({});

  const loadAll = async () => {
    setError('');
    try {
      const qs = new URLSearchParams();
      if (whFilter) qs.set('warehouse_id', whFilter);
      if (typeFilter !== 'All') qs.set('product_type', typeFilter);

      const ledgerQs = ledgerProductFilter ? `?product_id=${ledgerProductFilter}` : '';

      const [st, ld, pr, lk] = await Promise.all([
        apiRequest<StockBalanceRow[]>(`/inventory/stock?${qs.toString()}`),
        apiRequest<StockMovement[]>(`/inventory/ledger${ledgerQs}`),
        apiRequest<Product[]>('/products'),
        apiRequest<{ warehouses: LookupItem[] }>('/lookups'),
      ]);
      setStock(st);
      setLedger(ld);
      setProducts(pr);
      setWarehouses(lk.warehouses);
      if (!adjProd && pr[0]) setAdjProd(String(pr[0].id));
      if (!trfProd && pr[4]) setTrfProd(String(pr[4].id));
      else if (!trfProd && pr[0]) setTrfProd(String(pr[0].id));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void loadAll();
  }, [whFilter, typeFilter, ledgerProductFilter]);

  // Auto-open SKU inspector drawer when deep-linked from Ctrl+K live search
  useEffect(() => {
    if (
      focusRecord &&
      focusRecord.type === 'product' &&
      focusRecord.ts !== handledFocusTs.current &&
      products.length > 0
    ) {
      handledFocusTs.current = focusRecord.ts;
      setTab('overview');
      setInspectedProductId(focusRecord.id);
    }
  }, [focusRecord, products]);

  const handleAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs = validateStockAdjustmentDraft({
      product_id: adjProd,
      warehouse_id: adjWh,
      quantity: adjQty,
      reason: adjReason,
    });
    setAdjErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      const res = await apiRequest<{ adjustment_number: string }>('/inventory/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(adjProd),
          warehouse_id: Number(adjWh),
          adjustment_type: adjType,
          quantity: Number(adjQty),
          reason: adjReason,
        }),
      });
      setAdjModal(false);
      setAdjReason('');
      toast.success(`Stock Adjustment ${res.adjustment_number} posted`, 'Stock ledger and warehouse balance reconciled.');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Stock adjustment failed', msg);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs: ValidationErrors = {};
    if (trfFrom === trfTo) errs.to = 'Destination godown must differ from source godown.';
    if (!(Number(trfQty) > 0)) errs.qty = 'Transfer quantity must be greater than zero.';
    setTrfErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      const res = await apiRequest<{ transfer_number: string }>('/inventory/transfers', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(trfProd),
          from_warehouse_id: Number(trfFrom),
          to_warehouse_id: Number(trfTo),
          quantity: Number(trfQty),
          remarks: trfRemarks,
        }),
      });
      setTrfModal(false);
      setTrfRemarks('');
      toast.success(`Warehouse Transfer ${res.transfer_number} completed`, 'Paired Transfer Out / In movements recorded.');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Warehouse transfer failed', msg);
    }
  };

  const toggleStockSort = (key: string) => {
    if (stockSortKey === key) setStockSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setStockSortKey(key);
      setStockSortDir('asc');
    }
  };

  const visibleStock = useMemo(
    () =>
      sortAndFilterRows(stock, {
        search: stockSearch,
        searchFields: [
          (s) => s.product_code,
          (s) => s.product_name,
          (s) => s.warehouse_name,
          (s) => s.product_type,
        ],
        statusValue: stockStatus,
        statusAccessor: (s) => (s.is_low_stock ? 'Low Stock' : 'Nominal'),
        sortKey: stockSortKey,
        sortDir: stockSortDir,
        sortAccessors: {
          product_code: (s) => s.product_code,
          product_name: (s) => s.product_name,
          available_quantity: (s) => s.available_quantity,
          stock_value: (s) => s.stock_value,
          purchase_price: (s) => s.purchase_price,
        },
      }),
    [stock, stockSearch, stockStatus, stockSortKey, stockSortDir]
  );

  const visibleLedger = useMemo(
    () =>
      sortAndFilterRows(ledger, {
        search: ledgerSearch,
        searchFields: [
          (m) => m.reference_number,
          (m) => m.product_name,
          (m) => m.warehouse_name,
          (m) => m.transaction_type,
          (m) => m.remarks,
        ],
      }),
    [ledger, ledgerSearch]
  );

  const inspectedProduct = products.find((p) => p.id === inspectedProductId) || null;
  const inspectedBalances = useMemo(
    () => stock.filter((s) => s.product_id === inspectedProductId),
    [stock, inspectedProductId]
  );
  const inspectedMovements = useMemo(
    () => ledger.filter((m) => m.product_id === inspectedProductId).slice(0, 8),
    [ledger, inspectedProductId]
  );

  const totalValue = visibleStock.reduce((s, r) => s + r.stock_value, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory & Stock Ledger"
        subtitle="Transaction-based inventory across Raw Materials, Finished Goods, and Trading Stock with full ledger traceability."
        actions={
          canWrite ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setAdjErrors({});
                  setAdjModal(true);
                }}
                className={btnSecondary}
              >
                <SlidersHorizontal className="w-4 h-4" />
                Stock Adjustment
              </button>
              <button
                type="button"
                onClick={() => {
                  setTrfErrors({});
                  setTrfModal(true);
                }}
                className={btnPrimary}
              >
                <ArrowLeftRight className="w-4 h-4" />
                Warehouse Transfer
              </button>
            </>
          ) : null
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          tabs={[
            { id: 'overview', label: 'Stock Overview', count: stock.length },
            { id: 'ledger', label: 'Stock Ledger Movements', count: ledger.length },
          ]}
          active={tab}
          onChange={setTab}
        />

        {tab === 'overview' ? (
          <div className="flex items-center gap-2.5 flex-wrap">
            <select
              aria-label="Filter by warehouse"
              value={whFilter}
              onChange={(e) => setWhFilter(e.target.value)}
              className="rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2.5 py-1.5 text-xs text-[var(--erp-ink)]"
            >
              <option value="">All Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by stock category"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2.5 py-1.5 text-xs text-[var(--erp-ink)]"
            >
              <option value="All">All Stock Categories</option>
              <option value="Raw Material">Raw Materials</option>
              <option value="Finished Good">Finished Goods</option>
              <option value="Trading Product">Trading Stock</option>
            </select>
            <span className="text-xs text-[var(--erp-ink-muted)] num font-semibold">
              Valuation: {formatINR(totalValue)}
            </span>
          </div>
        ) : (
          <select
            aria-label="Filter stock ledger by product"
            value={ledgerProductFilter}
            onChange={(e) => setLedgerProductFilter(e.target.value)}
            className="rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2.5 py-1.5 text-xs text-[var(--erp-ink)]"
          >
            <option value="">All Products</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.product_code} · {p.product_name}
              </option>
            ))}
          </select>
        )}
      </div>

      {tab === 'overview' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={stockSearch}
            onSearchChange={setStockSearch}
            searchPlaceholder="Search SKU, product name, or godown…"
            statusFilter={stockStatus}
            onStatusFilterChange={setStockStatus}
            statusOptions={['Nominal', 'Low Stock']}
            resultCount={visibleStock.length}
            totalCount={stock.length}
            onExportCsv={() => {
              exportToCsv(
                'SM_Traders_Inventory_Balances.csv',
                ['SKU', 'Product', 'Type', 'Warehouse', 'Available Qty', 'Unit', 'Reorder Level', 'Unit Cost', 'Stock Value', 'Status'],
                visibleStock.map((s) => [
                  s.product_code,
                  s.product_name,
                  s.product_type,
                  s.warehouse_name,
                  s.available_quantity,
                  s.unit_name,
                  s.reorder_level,
                  s.purchase_price,
                  s.stock_value,
                  s.is_low_stock ? 'Low Stock' : 'Nominal',
                ])
              );
              toast.success('CSV exported', `${visibleStock.length} inventory rows downloaded.`);
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh label="SKU & Product" sortKey="product_code" activeSortKey={stockSortKey} sortDir={stockSortDir} onSort={toggleStockSort} />
                  <th className="py-2.5 px-4 text-left font-semibold">Type & Warehouse</th>
                  <SortableTh label="Available Qty" sortKey="available_quantity" activeSortKey={stockSortKey} sortDir={stockSortDir} onSort={toggleStockSort} align="right" />
                  <th className="py-2.5 px-4 text-right font-semibold">Reorder Level</th>
                  <SortableTh label="Unit Cost" sortKey="purchase_price" activeSortKey={stockSortKey} sortDir={stockSortDir} onSort={toggleStockSort} align="right" />
                  <SortableTh label="Stock Value" sortKey="stock_value" activeSortKey={stockSortKey} sortDir={stockSortDir} onSort={toggleStockSort} align="right" />
                  <th className="py-2.5 px-4 text-left font-semibold">Status</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleStock.map((s) => (
                  <tr key={`${s.product_id}-${s.warehouse_id}`} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => setInspectedProductId(s.product_id)}
                        className="text-left cursor-pointer group"
                      >
                        <p className="text-xs font-semibold erp-accent-text group-hover:underline">{s.product_name}</p>
                        <p className="text-xs text-[var(--erp-ink-muted)] num">{s.product_code}</p>
                      </button>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)]">
                      <p>{s.product_type}</p>
                      <p className="text-[var(--erp-ink-muted)]">{s.warehouse_name}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-bold text-[var(--erp-ink)]">
                      {s.available_quantity} {s.unit_name}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs text-[var(--erp-ink-muted)]">
                      {s.reorder_level} {s.unit_name}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs text-[var(--erp-ink-secondary)]">
                      {formatINR(s.purchase_price)}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                      {formatINR(s.stock_value)}
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusText status={s.is_low_stock ? 'Low Stock' : 'Nominal'} />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setInspectedProductId(s.product_id)}
                        aria-label={`Inspect stock for ${s.product_code}`}
                        className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={ledgerSearch}
            onSearchChange={setLedgerSearch}
            searchPlaceholder="Search ref no, product, godown, or remarks…"
            resultCount={visibleLedger.length}
            totalCount={ledger.length}
            onExportCsv={() => {
              exportToCsv(
                'SM_Traders_Stock_Ledger.csv',
                ['Date', 'Ref No', 'Transaction Type', 'Product', 'Warehouse', 'Qty In', 'Qty Out', 'Balance After'],
                visibleLedger.map((m) => [
                  m.movement_date,
                  m.reference_number,
                  m.transaction_type,
                  m.product_name || '',
                  m.warehouse_name || '',
                  m.quantity_in,
                  m.quantity_out,
                  m.balance_after,
                ])
              );
              toast.success('CSV exported', `${visibleLedger.length} stock ledger movements downloaded.`);
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">Date & Reference</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Transaction Type</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Product & Godown</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Qty In</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Qty Out</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Balance After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleLedger.map((m) => (
                  <tr key={m.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                    <td className="py-2.5 px-4">
                      <p className="num text-xs font-semibold text-[var(--erp-ink)]">{m.reference_number}</p>
                      <p className="num text-xs text-[var(--erp-ink-muted)]">{m.movement_date}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="text-xs font-medium text-[var(--erp-ink)]">{m.transaction_type}</p>
                      <p className="text-xs text-[var(--erp-ink-muted)]">{m.remarks}</p>
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      <p className="font-medium text-[var(--erp-ink)]">{m.product_name}</p>
                      <p className="text-[var(--erp-ink-muted)]">{m.warehouse_name}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {m.quantity_in > 0 ? `+${m.quantity_in}` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold text-red-700 dark:text-red-400">
                      {m.quantity_out > 0 ? `-${m.quantity_out}` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-bold text-[var(--erp-ink)]">
                      {m.balance_after} {m.unit_name}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Slide-Over Stock Item Inspector Drawer */}
      <SlideOverDrawer
        open={inspectedProduct !== null}
        kicker={inspectedProduct ? `${inspectedProduct.product_code} · ${inspectedProduct.product_type}` : undefined}
        title={inspectedProduct?.product_name || 'Stock Item Detail'}
        subtitle={
          inspectedProduct
            ? `HSN ${inspectedProduct.hsn_code} · Unit Cost ${formatINR(inspectedProduct.purchase_price)} · Selling ${formatINR(inspectedProduct.selling_price)}`
            : undefined
        }
        onClose={() => setInspectedProductId(null)}
        footer={
          inspectedProduct && canWrite ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setAdjProd(String(inspectedProduct.id));
                  if (inspectedBalances[0]) setAdjWh(String(inspectedBalances[0].warehouse_id));
                  setInspectedProductId(null);
                  setAdjErrors({});
                  setAdjModal(true);
                }}
                className={btnSecondary}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Adjust Stock
              </button>
              <button
                type="button"
                onClick={() => {
                  setTrfProd(String(inspectedProduct.id));
                  if (inspectedBalances[0]) setTrfFrom(String(inspectedBalances[0].warehouse_id));
                  setInspectedProductId(null);
                  setTrfErrors({});
                  setTrfModal(true);
                }}
                className={btnPrimary}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Transfer Godown
              </button>
            </>
          ) : null
        }
      >
        {inspectedProduct && (() => {
          const totalAvail = inspectedBalances.reduce((s, r) => s + r.available_quantity, 0);
          const totalVal = inspectedBalances.reduce((s, r) => s + r.stock_value, 0);
          const headroomTarget = Math.max(inspectedProduct.reorder_level * 2, 1);
          const headroomMetric = computeFulfillmentProgress(totalAvail, headroomTarget);
          return (
            <>
              <div className="p-4 rounded-md border erp-border erp-surface-subtle space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--erp-ink-muted)]">Total Available Across Godowns</span>
                  <span className="num font-bold text-[var(--erp-ink)]">
                    {totalAvail} {inspectedProduct.unit_name} ({formatINR(totalVal)})
                  </span>
                </div>
                <MicroProgressBar
                  metric={{
                    ...headroomMetric,
                    tone: totalAvail <= inspectedProduct.reorder_level ? 'danger' : 'success',
                  }}
                  detail={`Reorder Level: ${inspectedProduct.reorder_level} ${inspectedProduct.unit_name}`}
                  widthClass="w-full"
                />
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold text-[var(--erp-ink)]">Warehouse Stock Split</h3>
                <div className="border erp-border rounded-md overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                        <th className="py-2 px-3 text-left font-semibold">Godown</th>
                        <th className="py-2 px-2 text-right font-semibold">Available</th>
                        <th className="py-2 px-3 text-right font-semibold">Valuation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--erp-border)]/70">
                      {inspectedBalances.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-4 text-center text-[var(--erp-ink-muted)]">
                            No stock currently held in active godowns.
                          </td>
                        </tr>
                      ) : (
                        inspectedBalances.map((b) => (
                          <tr key={b.warehouse_id}>
                            <td className="py-2 px-3 font-medium text-[var(--erp-ink)]">{b.warehouse_name}</td>
                            <td className="py-2 px-2 text-right num font-semibold">
                              {b.available_quantity} {b.unit_name}
                            </td>
                            <td className="py-2 px-3 text-right num">{formatINR(b.stock_value)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold text-[var(--erp-ink)]">
                  Recent Stock Ledger Movements ({inspectedMovements.length})
                </h3>
                <div className="border erp-border rounded-md divide-y divide-[var(--erp-border)]/70">
                  {inspectedMovements.length === 0 ? (
                    <p className="py-4 px-3 text-xs text-[var(--erp-ink-muted)] text-center">
                      No movements recorded yet.
                    </p>
                  ) : (
                    inspectedMovements.map((m) => (
                      <div key={m.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--erp-ink)] truncate">
                            {m.transaction_type} · <span className="num">{m.reference_number}</span>
                          </p>
                          <p className="text-[11px] text-[var(--erp-ink-muted)] num">
                            {m.movement_date} · {m.warehouse_name}
                          </p>
                        </div>
                        <div className="text-right shrink-0 num">
                          {m.quantity_in > 0 && (
                            <p className="font-semibold text-emerald-700 dark:text-emerald-400">+{m.quantity_in}</p>
                          )}
                          {m.quantity_out > 0 && (
                            <p className="font-semibold text-red-700 dark:text-red-400">-{m.quantity_out}</p>
                          )}
                          <p className="text-[11px] text-[var(--erp-ink-muted)]">Bal {m.balance_after}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          );
        })()}
      </SlideOverDrawer>

      {/* Stock Adjustment Modal */}
      <Modal
        open={adjModal}
        title="Authorized Stock Adjustment"
        subtitle="Record physical verification variances, damaged stock write-offs, or opening corrections."
        onClose={() => setAdjModal(false)}
      >
        <form onSubmit={handleAdjustment} noValidate className="space-y-4">
          <Field label="Product" id="adj-prod" required error={adjErrors.product_id}>
            <select id="adj-prod" value={adjProd} onChange={(e) => setAdjProd(e.target.value)} className={inputCls}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.product_code} · {p.product_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Warehouse" id="adj-wh" required error={adjErrors.warehouse_id}>
              <select id="adj-wh" value={adjWh} onChange={(e) => setAdjWh(e.target.value)} className={inputCls}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Direction" id="adj-type" required>
              <select
                id="adj-type"
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as 'Increase' | 'Decrease')}
                className={inputCls}
              >
                <option value="Increase">Increase (+)</option>
                <option value="Decrease">Decrease (-)</option>
              </select>
            </Field>
            <Field label="Quantity" id="adj-qty" required error={adjErrors.quantity}>
              <input id="adj-qty" type="number" min="0.01" step="0.01" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Adjustment Reason" id="adj-reason" required error={adjErrors.reason}>
            <input
              id="adj-reason"
              placeholder="Physical cycle count variance / damaged unit"
              value={adjReason}
              onChange={(e) => {
                setAdjReason(e.target.value);
                if (adjErrors.reason) setAdjErrors((prev) => ({ ...prev, reason: '' }));
              }}
              className={inputCls}
            />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setAdjModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Post Adjustment
            </button>
          </div>
        </form>
      </Modal>

      {/* Warehouse Transfer Modal */}
      <Modal
        open={trfModal}
        title="Warehouse-to-Warehouse Stock Transfer"
        subtitle="Creates paired Transfer Out and Transfer In stock ledger movements."
        onClose={() => setTrfModal(false)}
      >
        <form onSubmit={handleTransfer} noValidate className="space-y-4">
          <Field label="Product" id="trf-prod" required>
            <select id="trf-prod" value={trfProd} onChange={(e) => setTrfProd(e.target.value)} className={inputCls}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.product_code} · {p.product_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Source Godown" id="trf-from" required>
              <select id="trf-from" value={trfFrom} onChange={(e) => setTrfFrom(e.target.value)} className={inputCls}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Destination Godown" id="trf-to" required error={trfErrors.to}>
              <select
                id="trf-to"
                value={trfTo}
                onChange={(e) => {
                  setTrfTo(e.target.value);
                  if (trfErrors.to) setTrfErrors((prev) => ({ ...prev, to: '' }));
                }}
                className={inputCls}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Quantity" id="trf-qty" required error={trfErrors.qty}>
              <input id="trf-qty" type="number" min="0.01" step="0.01" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Remarks" id="trf-rem">
            <input id="trf-rem" value={trfRemarks} onChange={(e) => setTrfRemarks(e.target.value)} placeholder="Internal stock replenishment" className={inputCls} />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setTrfModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Confirm Transfer
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
