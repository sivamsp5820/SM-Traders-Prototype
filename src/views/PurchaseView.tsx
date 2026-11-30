import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, PackageCheck, Plus, Receipt, RotateCcw } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { computeFulfillmentProgress } from '../lib/uiTheme';
import { formatINR } from '../shared/erpEngine';
import {
  sortAndFilterRows,
  type SortDirection,
  type ValidationErrors,
} from '../shared/erpAnalytics';
import type {
  GoodsReceipt,
  LookupItem,
  Party,
  Product,
  PurchaseBill,
  PurchaseOrder,
  PurchaseReturn,
} from '../shared/types';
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
  WorkflowStepper,
} from '../components/ui/Primitives';

export function PurchaseView({
  initialTab = 'orders',
  canWrite,
  focusRecord,
}: {
  initialTab?: string;
  canWrite: boolean;
  focusRecord?: FocusRecordTarget | null;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GoodsReceipt[]>([]);
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [returns, setReturns] = useState<PurchaseReturn[]>([]);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<LookupItem[]>([]);
  const [error, setError] = useState('');

  // Slide-over inspectors
  const [inspectedPo, setInspectedPo] = useState<PurchaseOrder | null>(null);
  const [inspectedBill, setInspectedBill] = useState<PurchaseBill | null>(null);
  const handledFocusTs = useRef<number>(0);

  // Table search, status, sort
  const [poSearch, setPoSearch] = useState('');
  const [poStatus, setPoStatus] = useState('All');
  const [poSortKey, setPoSortKey] = useState('order_date');
  const [poSortDir, setPoSortDir] = useState<SortDirection>('desc');

  const [grnSearch, setGrnSearch] = useState('');
  const [billSearch, setBillSearch] = useState('');
  const [billStatus, setBillStatus] = useState('All');
  const [billSortKey, setBillSortKey] = useState('bill_date');
  const [billSortDir, setBillSortDir] = useState<SortDirection>('desc');

  // PO Modal
  const [poModal, setPoModal] = useState(false);
  const [poPartyId, setPoPartyId] = useState('');
  const [poDate, setPoDate] = useState('2026-11-29');
  const [poExpected, setPoExpected] = useState('2026-12-06');
  const [poProductId, setPoProductId] = useState('');
  const [poQty, setPoQty] = useState('25');
  const [poRate, setPoRate] = useState('1850');
  const [poTax, setPoTax] = useState('18');
  const [poRemarks, setPoRemarks] = useState('');
  const [poErrors, setPoErrors] = useState<ValidationErrors>({});

  // GRN Modal
  const [grnModal, setGrnModal] = useState(false);
  const [grnPo, setGrnPo] = useState<PurchaseOrder | null>(null);
  const [grnPartyId, setGrnPartyId] = useState('');
  const [grnProductId, setGrnProductId] = useState('');
  const [grnPoItemId, setGrnPoItemId] = useState<number | null>(null);
  const [grnWarehouseId, setGrnWarehouseId] = useState('2');
  const [grnQty, setGrnQty] = useState('25');
  const [grnRate, setGrnRate] = useState('1850');
  const [grnChallan, setGrnChallan] = useState('');

  // Purchase Bill Modal
  const [billModal, setBillModal] = useState(false);
  const [billPartyId, setBillPartyId] = useState('');
  const [billSupInv, setBillSupInv] = useState('');
  const [billProductId, setBillProductId] = useState('');
  const [billQty, setBillQty] = useState('25');
  const [billRate, setBillRate] = useState('1850');
  const [billTax, setBillTax] = useState('18');
  const [billExtra, setBillExtra] = useState('0');
  const [billErrors, setBillErrors] = useState<ValidationErrors>({});

  // Purchase Return Modal
  const [retModal, setRetModal] = useState(false);
  const [retPartyId, setRetPartyId] = useState('');
  const [retProductId, setRetProductId] = useState('');
  const [retWhId, setRetWhId] = useState('2');
  const [retQty, setRetQty] = useState('2');
  const [retRate, setRetRate] = useState('1850');
  const [retReason, setRetReason] = useState('');

  const loadAll = async () => {
    setError('');
    try {
      const [po, gr, bl, rt, sup, pr, lk] = await Promise.all([
        apiRequest<PurchaseOrder[]>('/purchase-orders'),
        apiRequest<GoodsReceipt[]>('/goods-receipts'),
        apiRequest<PurchaseBill[]>('/purchase-bills'),
        apiRequest<PurchaseReturn[]>('/purchase-returns'),
        apiRequest<Party[]>('/parties?type=Supplier'),
        apiRequest<Product[]>('/products'),
        apiRequest<{ warehouses: LookupItem[] }>('/lookups'),
      ]);
      setOrders(po);
      setGrns(gr);
      setBills(bl);
      setReturns(rt);
      setSuppliers(sup);
      setProducts(pr);
      setWarehouses(lk.warehouses);
      if (!poPartyId && sup[0]) setPoPartyId(String(sup[0].id));
      if (!poProductId && pr[0]) {
        setPoProductId(String(pr[0].id));
        setPoRate(String(pr[0].purchase_price));
      }
      if (!grnPartyId && sup[0]) setGrnPartyId(String(sup[0].id));
      if (!grnProductId && pr[0]) setGrnProductId(String(pr[0].id));
      if (!billPartyId && sup[0]) setBillPartyId(String(sup[0].id));
      if (!billProductId && pr[0]) setBillProductId(String(pr[0].id));
      if (!retPartyId && sup[0]) setRetPartyId(String(sup[0].id));
      if (!retProductId && pr[0]) setRetProductId(String(pr[0].id));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void loadAll();
  }, []);

  // Auto-open PO or Bill inspector from Ctrl+K live search
  useEffect(() => {
    if (!focusRecord || focusRecord.ts === handledFocusTs.current) return;
    if (focusRecord.type === 'purchase_order' && orders.length > 0) {
      const match = orders.find((o) => o.id === focusRecord.id);
      if (match) {
        handledFocusTs.current = focusRecord.ts;
        setTab('orders');
        setInspectedPo(match);
      }
    } else if (focusRecord.type === 'purchase_bill' && bills.length > 0) {
      const match = bills.find((b) => b.id === focusRecord.id);
      if (match) {
        handledFocusTs.current = focusRecord.ts;
        setTab('bills');
        setInspectedBill(match);
      }
    }
  }, [focusRecord, orders, bills]);

  const openGrnFromPo = (po: PurchaseOrder) => {
    const firstPending = po.items.find((i) => i.ordered_quantity - i.received_quantity > 0);
    if (!firstPending) return;
    setInspectedPo(null);
    setGrnPo(po);
    setGrnPartyId(String(po.party_id));
    setGrnProductId(String(firstPending.product_id));
    setGrnPoItemId(firstPending.id);
    setGrnQty(String(firstPending.ordered_quantity - firstPending.received_quantity));
    setGrnRate(String(firstPending.unit_price));
    setGrnWarehouseId(String(warehouses[1]?.id || warehouses[0]?.id || 1));
    setGrnChallan('');
    setGrnModal(true);
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs: ValidationErrors = {};
    if (!poPartyId) errs.party = 'Select a supplier.';
    if (!poProductId) errs.product = 'Select a product.';
    if (!(Number(poQty) > 0)) errs.qty = 'Quantity must be greater than zero.';
    if (Number(poRate) < 0 || !Number.isFinite(Number(poRate))) errs.rate = 'Enter a valid unit rate.';
    setPoErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      const res = await apiRequest<{ po_number: string }>('/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          party_id: Number(poPartyId),
          order_date: poDate,
          expected_delivery_date: poExpected,
          remarks: poRemarks,
          items: [
            {
              product_id: Number(poProductId),
              quantity: Number(poQty),
              unit_price: Number(poRate),
              discount: 0,
              tax_rate: Number(poTax),
            },
          ],
        }),
      });
      setPoModal(false);
      setPoRemarks('');
      toast.success(`Purchase Order ${res.po_number} created`, 'Stock will increase upon confirmed Goods Receipt (GRN).');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Failed to create Purchase Order', msg);
    }
  };

  const handleCreateGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ grn_number: string }>('/goods-receipts', {
        method: 'POST',
        body: JSON.stringify({
          purchase_order_id: grnPo?.id || null,
          party_id: Number(grnPartyId),
          receipt_date: '2026-11-29',
          supplier_challan: grnChallan,
          items: [
            {
              po_item_id: grnPoItemId,
              product_id: Number(grnProductId),
              warehouse_id: Number(grnWarehouseId),
              quantity: Number(grnQty),
              unit_price: Number(grnRate),
              quality_status: 'Accepted',
            },
          ],
        }),
      });
      setGrnModal(false);
      setGrnPo(null);
      setGrnPoItemId(null);
      toast.success(`Goods Receipt ${res.grn_number} confirmed`, 'Warehouse stock updated immediately.');
      setTab('grn');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('GRN posting failed', msg);
    }
  };

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs: ValidationErrors = {};
    if (!billSupInv.trim()) errs.supInv = 'Enter the supplier invoice number.';
    if (!(Number(billQty) > 0)) errs.qty = 'Quantity must be greater than zero.';
    setBillErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      const res = await apiRequest<{ bill_number: string }>('/purchase-bills', {
        method: 'POST',
        body: JSON.stringify({
          supplier_invoice_number: billSupInv,
          party_id: Number(billPartyId),
          bill_date: '2026-11-29',
          due_date: '2026-12-29',
          additional_charges: Number(billExtra || 0),
          items: [
            {
              product_id: Number(billProductId),
              quantity: Number(billQty),
              unit_price: Number(billRate),
              discount: 0,
              tax_rate: Number(billTax),
            },
          ],
        }),
      });
      setBillModal(false);
      setBillSupInv('');
      toast.success(`Purchase Bill ${res.bill_number} posted`, 'Supplier payable and accounting ledger updated.');
      setTab('bills');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Purchase Bill failed', msg);
    }
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ return_number: string }>('/purchase-returns', {
        method: 'POST',
        body: JSON.stringify({
          party_id: Number(retPartyId),
          product_id: Number(retProductId),
          warehouse_id: Number(retWhId),
          return_date: '2026-11-29',
          quantity: Number(retQty),
          rate: Number(retRate),
          reason: retReason,
        }),
      });
      setRetModal(false);
      setRetReason('');
      toast.success(`Purchase Return ${res.return_number} posted`, 'Stock deducted and supplier debit note recorded.');
      setTab('returns');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Purchase Return failed', msg);
    }
  };

  const togglePoSort = (key: string) => {
    if (poSortKey === key) setPoSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setPoSortKey(key);
      setPoSortDir('asc');
    }
  };

  const toggleBillSort = (key: string) => {
    if (billSortKey === key) setBillSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setBillSortKey(key);
      setBillSortDir('asc');
    }
  };

  const visibleOrders = useMemo(
    () =>
      sortAndFilterRows(orders, {
        search: poSearch,
        searchFields: [(p) => p.po_number, (p) => p.party_name, (p) => p.status],
        statusValue: poStatus,
        statusAccessor: (p) => p.status,
        sortKey: poSortKey,
        sortDir: poSortDir,
        sortAccessors: {
          po_number: (p) => p.po_number,
          order_date: (p) => p.order_date,
          party_name: (p) => p.party_name,
          grand_total: (p) => p.grand_total,
          status: (p) => p.status,
        },
      }),
    [orders, poSearch, poStatus, poSortKey, poSortDir]
  );

  const visibleGrns = useMemo(
    () =>
      sortAndFilterRows(grns, {
        search: grnSearch,
        searchFields: [(g) => g.grn_number, (g) => g.party_name, (g) => g.po_number, (g) => g.supplier_challan],
      }),
    [grns, grnSearch]
  );

  const visibleBills = useMemo(
    () =>
      sortAndFilterRows(bills, {
        search: billSearch,
        searchFields: [(b) => b.bill_number, (b) => b.party_name, (b) => b.supplier_invoice_number],
        statusValue: billStatus,
        statusAccessor: (b) => b.payment_status,
        sortKey: billSortKey,
        sortDir: billSortDir,
        sortAccessors: {
          bill_number: (b) => b.bill_number,
          bill_date: (b) => b.bill_date,
          party_name: (b) => b.party_name,
          grand_total: (b) => b.grand_total,
          balance_due: (b) => b.balance_due,
          payment_status: (b) => b.payment_status,
        },
      }),
    [bills, billSearch, billStatus, billSortKey, billSortDir]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Management"
        subtitle="Manage supplier orders, confirmed goods receipts (GRN), supplier bills, and purchase returns."
        actions={
          canWrite ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setPoErrors({});
                  setPoModal(true);
                }}
                className={btnSecondary}
              >
                <Plus className="w-4 h-4" />
                New PO
              </button>
              <button
                type="button"
                onClick={() => {
                  setGrnPo(null);
                  setGrnPoItemId(null);
                  setGrnModal(true);
                }}
                className={btnPrimary}
              >
                <PackageCheck className="w-4 h-4" />
                Record Goods Receipt
              </button>
              <button
                type="button"
                onClick={() => {
                  setBillErrors({});
                  setBillModal(true);
                }}
                className={btnSecondary}
              >
                <Receipt className="w-4 h-4" />
                Enter Purchase Bill
              </button>
              <button type="button" onClick={() => setRetModal(true)} className={btnSecondary}>
                <RotateCcw className="w-4 h-4" />
                Return
              </button>
            </>
          ) : null
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <SegmentedTabs
        tabs={[
          { id: 'orders', label: 'Purchase Orders', count: orders.length },
          { id: 'grn', label: 'Goods Receipts (GRN)', count: grns.length },
          { id: 'bills', label: 'Purchase Bills', count: bills.length },
          { id: 'returns', label: 'Purchase Returns', count: returns.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'orders' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={poSearch}
            onSearchChange={setPoSearch}
            searchPlaceholder="Search PO number or supplier…"
            statusFilter={poStatus}
            onStatusFilterChange={setPoStatus}
            statusOptions={['Open', 'Approved', 'Partially Received', 'Received', 'Cancelled']}
            resultCount={visibleOrders.length}
            totalCount={orders.length}
            onExportCsv={() => {
              exportToCsv(
                'SM_Traders_Purchase_Orders.csv',
                ['PO Number', 'Date', 'Expected Delivery', 'Supplier', 'Grand Total', 'Status'],
                visibleOrders.map((p) => [
                  p.po_number,
                  p.order_date,
                  p.expected_delivery_date,
                  p.party_name || '',
                  p.grand_total,
                  p.status,
                ])
              );
              toast.success('CSV exported', `${visibleOrders.length} purchase orders downloaded.`);
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh label="PO Number" sortKey="po_number" activeSortKey={poSortKey} sortDir={poSortDir} onSort={togglePoSort} />
                  <SortableTh label="Supplier & Dates" sortKey="party_name" activeSortKey={poSortKey} sortDir={poSortDir} onSort={togglePoSort} />
                  <th className="py-2.5 px-4 text-left font-semibold">Receipt Progress</th>
                  <SortableTh label="Grand Total" sortKey="grand_total" activeSortKey={poSortKey} sortDir={poSortDir} onSort={togglePoSort} align="right" />
                  <SortableTh label="Status" sortKey="status" activeSortKey={poSortKey} sortDir={poSortDir} onSort={togglePoSort} />
                  <th className="py-2.5 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleOrders.map((po) => {
                  const totalOrd = po.items.reduce((s, i) => s + Number(i.ordered_quantity || 0), 0);
                  const totalRec = po.items.reduce((s, i) => s + Number(i.received_quantity || 0), 0);
                  const recProgress = computeFulfillmentProgress(totalRec, totalOrd);
                  const hasPend = po.items.some((i) => i.ordered_quantity - i.received_quantity > 0);
                  return (
                    <tr key={po.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => setInspectedPo(po)}
                          className="num text-xs font-semibold erp-accent-text hover:underline cursor-pointer text-left"
                        >
                          {po.po_number}
                        </button>
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="text-xs font-semibold text-[var(--erp-ink)]">{po.party_name}</p>
                        <p className="text-xs text-[var(--erp-ink-muted)] num">
                          Ordered {po.order_date} · ETA {po.expected_delivery_date}
                        </p>
                      </td>
                      <td className="py-2.5 px-4">
                        <MicroProgressBar
                          metric={recProgress}
                          detail={`${totalRec}/${totalOrd} received`}
                          widthClass="w-32"
                        />
                      </td>
                      <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                        {formatINR(po.grand_total)}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusText status={po.status} />
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectedPo(po)}
                            aria-label={`Inspect ${po.po_number}`}
                            className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {hasPend && canWrite && (
                            <button
                              type="button"
                              onClick={() => openGrnFromPo(po)}
                              className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer whitespace-nowrap"
                            >
                              Receive Goods
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'grn' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={grnSearch}
            onSearchChange={setGrnSearch}
            searchPlaceholder="Search GRN no, PO ref, challan, or supplier…"
            resultCount={visibleGrns.length}
            totalCount={grns.length}
            onExportCsv={() => {
              exportToCsv(
                'SM_Traders_Goods_Receipts.csv',
                ['GRN No', 'Receipt Date', 'Supplier', 'PO Ref', 'Supplier Challan', 'Status'],
                visibleGrns.map((g) => [
                  g.grn_number,
                  g.receipt_date,
                  g.party_name || '',
                  g.po_number || 'Direct',
                  g.supplier_challan || '',
                  g.status,
                ])
              );
              toast.success('CSV exported', `${visibleGrns.length} goods receipts downloaded.`);
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">GRN No</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Supplier & Challan</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Received Items & Godown</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleGrns.map((g) => (
                  <tr key={g.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                    <td className="py-2.5 px-4">
                      <p className="num text-xs font-semibold text-[var(--erp-ink)]">{g.grn_number}</p>
                      <p className="num text-xs text-[var(--erp-ink-muted)]">{g.receipt_date}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="text-xs font-semibold text-[var(--erp-ink)]">{g.party_name}</p>
                      <p className="text-xs text-[var(--erp-ink-muted)] num">
                        {g.po_number ? `PO: ${g.po_number}` : 'Direct Receipt'} · Challan: {g.supplier_challan || '—'}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)] num">
                      {g.items.map((it) => (
                        <div key={it.id}>
                          {it.product_code} ({it.product_name}): +{it.quantity} {it.unit_name} → {it.warehouse_name}
                        </div>
                      ))}
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusText status={g.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'bills' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={billSearch}
            onSearchChange={setBillSearch}
            searchPlaceholder="Search bill no, supplier invoice, or vendor…"
            statusFilter={billStatus}
            onStatusFilterChange={setBillStatus}
            statusOptions={['Unpaid', 'Partial', 'Paid']}
            resultCount={visibleBills.length}
            totalCount={bills.length}
            onExportCsv={() => {
              exportToCsv(
                'SM_Traders_Purchase_Bills.csv',
                ['Bill No', 'Bill Date', 'Supplier', 'Supplier Invoice', 'Grand Total', 'Paid', 'Balance Due', 'Payment Status'],
                visibleBills.map((b) => [
                  b.bill_number,
                  b.bill_date,
                  b.party_name || '',
                  b.supplier_invoice_number,
                  b.grand_total,
                  b.paid_amount,
                  b.balance_due,
                  b.payment_status,
                ])
              );
              toast.success('CSV exported', `${visibleBills.length} purchase bills downloaded.`);
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh label="Bill No" sortKey="bill_number" activeSortKey={billSortKey} sortDir={billSortDir} onSort={toggleBillSort} />
                  <SortableTh label="Supplier & Supplier Inv" sortKey="party_name" activeSortKey={billSortKey} sortDir={billSortDir} onSort={toggleBillSort} />
                  <SortableTh label="Grand Total" sortKey="grand_total" activeSortKey={billSortKey} sortDir={billSortDir} onSort={toggleBillSort} align="right" />
                  <th className="py-2.5 px-4 text-right font-semibold">Paid</th>
                  <SortableTh label="Balance Due" sortKey="balance_due" activeSortKey={billSortKey} sortDir={billSortDir} onSort={toggleBillSort} align="right" />
                  <SortableTh label="Payment" sortKey="payment_status" activeSortKey={billSortKey} sortDir={billSortDir} onSort={toggleBillSort} />
                  <th className="py-2.5 px-4 text-right font-semibold">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleBills.map((b) => (
                  <tr key={b.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => setInspectedBill(b)}
                        className="num text-xs font-semibold erp-accent-text hover:underline cursor-pointer text-left"
                      >
                        {b.bill_number}
                      </button>
                      <p className="num text-xs text-[var(--erp-ink-muted)]">{b.bill_date}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="text-xs font-semibold text-[var(--erp-ink)]">{b.party_name}</p>
                      <p className="text-xs text-[var(--erp-ink-muted)] num">Supplier Inv: {b.supplier_invoice_number}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                      {formatINR(b.grand_total)}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs text-emerald-700 dark:text-emerald-400">
                      {formatINR(b.paid_amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                      {formatINR(b.balance_due)}
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusText status={b.payment_status} />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setInspectedBill(b)}
                        aria-label={`Inspect ${b.bill_number}`}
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

      {tab === 'returns' && (
        <div className="erp-surface border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">Return No</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Supplier & Product</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Qty</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Debit Amount</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {returns.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[var(--erp-ink-muted)]">
                      No purchase returns recorded.
                    </td>
                  </tr>
                ) : (
                  returns.map((r) => (
                    <tr key={r.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                      <td className="py-2.5 px-4 num text-xs font-semibold text-[var(--erp-ink)]">{r.return_number}</td>
                      <td className="py-2.5 px-4 text-xs">
                        <p className="font-semibold text-[var(--erp-ink)]">{r.party_name}</p>
                        <p className="text-[var(--erp-ink-muted)]">
                          {r.product_name} ({r.warehouse_name})
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-right num text-xs">{r.quantity}</td>
                      <td className="py-2.5 px-4 text-right num text-xs font-semibold">{formatINR(r.amount)}</td>
                      <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)]">{r.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Slide-Over Purchase Order Inspector Drawer */}
      <SlideOverDrawer
        open={inspectedPo !== null}
        kicker={inspectedPo ? `${inspectedPo.po_number} · Ordered ${inspectedPo.order_date}` : undefined}
        title={inspectedPo?.party_name || 'Purchase Order'}
        subtitle={inspectedPo ? `Expected Delivery ${inspectedPo.expected_delivery_date} · Status ${inspectedPo.status}` : undefined}
        onClose={() => setInspectedPo(null)}
        footer={
          inspectedPo && canWrite && inspectedPo.items.some((i) => i.ordered_quantity - i.received_quantity > 0) ? (
            <button type="button" onClick={() => openGrnFromPo(inspectedPo)} className={btnPrimary}>
              <PackageCheck className="w-3.5 h-3.5" />
              Receive Goods (GRN)
            </button>
          ) : null
        }
      >
        {inspectedPo && (() => {
          const totalOrd = inspectedPo.items.reduce((s, i) => s + Number(i.ordered_quantity || 0), 0);
          const totalRec = inspectedPo.items.reduce((s, i) => s + Number(i.received_quantity || 0), 0);
          const recProgress = computeFulfillmentProgress(totalRec, totalOrd);
          const linkedGrns = grns.filter((g) => g.purchase_order_id === inspectedPo.id);
          const linkedBills = bills.filter((b) => b.purchase_order_id === inspectedPo.id);
          return (
            <>
              <WorkflowStepper
                steps={[
                  { label: 'Purchase Order', caption: inspectedPo.order_date, state: 'done' },
                  {
                    label: 'Goods Receipt (GRN)',
                    caption: linkedGrns.length ? `${linkedGrns.length} GRN posted` : 'Awaiting receipt',
                    state:
                      inspectedPo.status === 'Received'
                        ? 'done'
                        : inspectedPo.status === 'Partially Received' || linkedGrns.length > 0
                        ? 'current'
                        : 'upcoming',
                  },
                  {
                    label: 'Purchase Bill',
                    caption: linkedBills.length ? `${linkedBills.length} bill posted` : 'Pending bill',
                    state: linkedBills.length > 0 ? 'done' : 'upcoming',
                  },
                ]}
              />

              <div className="p-4 rounded-md border erp-border erp-surface-subtle">
                <MicroProgressBar
                  metric={recProgress}
                  detail={`Goods Received (${totalRec}/${totalOrd} units)`}
                  widthClass="w-full"
                />
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold text-[var(--erp-ink)]">
                  Ordered Line Items ({inspectedPo.items.length})
                </h3>
                <div className="border erp-border rounded-md overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                        <th className="py-2 px-3 text-left font-semibold">Item</th>
                        <th className="py-2 px-2 text-right font-semibold">Ordered</th>
                        <th className="py-2 px-2 text-right font-semibold">Received</th>
                        <th className="py-2 px-3 text-right font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--erp-border)]/70">
                      {inspectedPo.items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3">
                            <p className="font-semibold text-[var(--erp-ink)]">{it.product_name}</p>
                            <p className="num text-[11px] text-[var(--erp-ink-muted)]">
                              {it.product_code} · Rate {formatINR(it.unit_price)} · GST {it.tax_rate}%
                            </p>
                          </td>
                          <td className="py-2 px-2 text-right num whitespace-nowrap">
                            {it.ordered_quantity} {it.unit_name}
                          </td>
                          <td className="py-2 px-2 text-right num whitespace-nowrap">
                            {it.received_quantity} {it.unit_name}
                          </td>
                          <td className="py-2 px-3 text-right num font-semibold whitespace-nowrap">
                            {formatINR(it.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <dl className="border erp-border rounded-md p-4 text-xs space-y-1.5 erp-surface-subtle">
                <div className="flex justify-between">
                  <dt className="text-[var(--erp-ink-muted)]">Subtotal</dt>
                  <dd className="num font-medium">{formatINR(inspectedPo.subtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--erp-ink-muted)]">GST Amount</dt>
                  <dd className="num font-medium">{formatINR(inspectedPo.tax_amount)}</dd>
                </div>
                <div className="flex justify-between pt-2 border-t erp-border text-sm font-bold text-[var(--erp-ink)]">
                  <dt>Grand Total</dt>
                  <dd className="num">{formatINR(inspectedPo.grand_total)}</dd>
                </div>
              </dl>
            </>
          );
        })()}
      </SlideOverDrawer>

      {/* Slide-Over Purchase Bill Inspector Drawer */}
      <SlideOverDrawer
        open={inspectedBill !== null}
        kicker={inspectedBill ? `${inspectedBill.bill_number} · Bill Date ${inspectedBill.bill_date}` : undefined}
        title={inspectedBill?.party_name || 'Purchase Bill'}
        subtitle={
          inspectedBill
            ? `Supplier Invoice ${inspectedBill.supplier_invoice_number || '—'} · Due ${inspectedBill.due_date}`
            : undefined
        }
        onClose={() => setInspectedBill(null)}
      >
        {inspectedBill && (() => {
          const payProgress = computeFulfillmentProgress(inspectedBill.paid_amount, inspectedBill.grand_total);
          return (
            <>
              <WorkflowStepper
                steps={[
                  { label: 'PO / GRN', caption: inspectedBill.po_number || inspectedBill.grn_number || 'Direct', state: 'done' },
                  { label: 'Supplier Bill', caption: inspectedBill.status, state: 'done' },
                  {
                    label: 'Vendor Payment',
                    caption: inspectedBill.payment_status,
                    state:
                      inspectedBill.payment_status === 'Paid'
                        ? 'done'
                        : inspectedBill.payment_status === 'Partial'
                        ? 'current'
                        : 'upcoming',
                  },
                ]}
              />

              <div className="p-4 rounded-md border erp-border erp-surface-subtle">
                <MicroProgressBar
                  metric={payProgress}
                  detail={`Settled (${formatINR(inspectedBill.paid_amount)} / ${formatINR(inspectedBill.grand_total)})`}
                  widthClass="w-full"
                />
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold text-[var(--erp-ink)]">Billed Line Items ({inspectedBill.items.length})</h3>
                <div className="border erp-border rounded-md overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                        <th className="py-2 px-3 text-left font-semibold">Item</th>
                        <th className="py-2 px-2 text-right font-semibold">Qty</th>
                        <th className="py-2 px-3 text-right font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--erp-border)]/70">
                      {inspectedBill.items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3">
                            <p className="font-semibold text-[var(--erp-ink)]">{it.product_name}</p>
                            <p className="num text-[11px] text-[var(--erp-ink-muted)]">
                              {it.product_code} · Rate {formatINR(it.unit_price)} · GST {it.tax_rate}%
                            </p>
                          </td>
                          <td className="py-2 px-2 text-right num whitespace-nowrap">
                            {it.quantity} {it.unit_name}
                          </td>
                          <td className="py-2 px-3 text-right num font-semibold whitespace-nowrap">
                            {formatINR(it.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <dl className="border erp-border rounded-md p-4 text-xs space-y-1.5 erp-surface-subtle">
                <div className="flex justify-between">
                  <dt className="text-[var(--erp-ink-muted)]">Subtotal + GST</dt>
                  <dd className="num font-medium">
                    {formatINR(inspectedBill.subtotal)} + {formatINR(inspectedBill.tax_amount)}
                  </dd>
                </div>
                {inspectedBill.additional_charges > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-[var(--erp-ink-muted)]">Freight / Additional Charges</dt>
                    <dd className="num font-medium">{formatINR(inspectedBill.additional_charges)}</dd>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t erp-border text-sm font-bold text-[var(--erp-ink)]">
                  <dt>Grand Total</dt>
                  <dd className="num">{formatINR(inspectedBill.grand_total)}</dd>
                </div>
                <div className="flex justify-between text-xs font-semibold">
                  <dt className="text-[var(--erp-ink-muted)]">Balance Payable</dt>
                  <dd className="num erp-accent-text">{formatINR(inspectedBill.balance_due)}</dd>
                </div>
              </dl>
            </>
          );
        })()}
      </SlideOverDrawer>

      {/* PO Modal */}
      <Modal open={poModal} title="Create Purchase Order" onClose={() => setPoModal(false)}>
        <form onSubmit={handleCreatePo} noValidate className="space-y-4">
          <Field label="Supplier" id="po-supplier" required error={poErrors.party}>
            <select id="po-supplier" value={poPartyId} onChange={(e) => setPoPartyId(e.target.value)} className={inputCls}>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.party_code} · {s.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Order Date" id="po-date">
              <input id="po-date" type="date" value={poDate} onChange={(e) => setPoDate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Expected Delivery" id="po-eta">
              <input id="po-eta" type="date" value={poExpected} onChange={(e) => setPoExpected(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Product / Raw Material" id="po-prod" required error={poErrors.product}>
            <select
              id="po-prod"
              value={poProductId}
              onChange={(e) => {
                setPoProductId(e.target.value);
                const pr = products.find((p) => p.id === Number(e.target.value));
                if (pr) {
                  setPoRate(String(pr.purchase_price));
                  setPoTax(String(pr.gst_rate));
                }
              }}
              className={inputCls}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.product_code} · {p.product_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Quantity" id="po-qty" required error={poErrors.qty}>
              <input id="po-qty" type="number" min="0.01" step="0.01" value={poQty} onChange={(e) => setPoQty(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Rate (₹)" id="po-rate" required error={poErrors.rate}>
              <input id="po-rate" type="number" min="0" step="0.01" value={poRate} onChange={(e) => setPoRate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="GST %" id="po-tax">
              <input id="po-tax" type="number" min="0" max="100" value={poTax} onChange={(e) => setPoTax(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Remarks" id="po-rem">
            <input id="po-rem" value={poRemarks} onChange={(e) => setPoRemarks(e.target.value)} className={inputCls} />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setPoModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Create Purchase Order
            </button>
          </div>
        </form>
      </Modal>

      {/* GRN Modal */}
      <Modal
        open={grnModal}
        title={grnPo ? `Confirm Goods Receipt · ${grnPo.po_number}` : 'Record Goods Receipt (GRN)'}
        subtitle="Stock increases immediately in the selected warehouse upon confirming this goods receipt."
        onClose={() => setGrnModal(false)}
      >
        <form onSubmit={handleCreateGrn} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Supplier" id="grn-sup" required>
              <select
                id="grn-sup"
                disabled={!!grnPo}
                value={grnPartyId}
                onChange={(e) => setGrnPartyId(e.target.value)}
                className={inputCls}
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Supplier Delivery Challan No" id="grn-ch">
              <input
                id="grn-ch"
                placeholder="DC-2026-881"
                value={grnChallan}
                onChange={(e) => setGrnChallan(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Product Received" id="grn-prod" required>
            <select
              id="grn-prod"
              disabled={!!grnPo}
              value={grnProductId}
              onChange={(e) => setGrnProductId(e.target.value)}
              className={inputCls}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.product_code} · {p.product_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Destination Godown" id="grn-wh" required>
              <select id="grn-wh" value={grnWarehouseId} onChange={(e) => setGrnWarehouseId(e.target.value)} className={inputCls}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Received Qty" id="grn-qty" required>
              <input id="grn-qty" type="number" min="0.01" step="0.01" value={grnQty} onChange={(e) => setGrnQty(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Unit Rate (₹)" id="grn-rate" required>
              <input id="grn-rate" type="number" min="0" step="0.01" value={grnRate} onChange={(e) => setGrnRate(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setGrnModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Confirm GRN & Add Stock
            </button>
          </div>
        </form>
      </Modal>

      {/* Purchase Bill Modal */}
      <Modal open={billModal} title="Enter Supplier Purchase Bill" onClose={() => setBillModal(false)}>
        <form onSubmit={handleCreateBill} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Supplier" id="pb-sup" required>
              <select id="pb-sup" value={billPartyId} onChange={(e) => setBillPartyId(e.target.value)} className={inputCls}>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Supplier Invoice No" id="pb-invno" required error={billErrors.supInv}>
              <input
                id="pb-invno"
                placeholder="SUP/26-27/992"
                value={billSupInv}
                onChange={(e) => {
                  setBillSupInv(e.target.value);
                  if (billErrors.supInv) setBillErrors((prev) => ({ ...prev, supInv: '' }));
                }}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Product" id="pb-prod" required>
            <select
              id="pb-prod"
              value={billProductId}
              onChange={(e) => {
                setBillProductId(e.target.value);
                const pr = products.find((p) => p.id === Number(e.target.value));
                if (pr) setBillRate(String(pr.purchase_price));
              }}
              className={inputCls}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.product_code} · {p.product_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-4 gap-3">
            <Field label="Qty" id="pb-qty" required error={billErrors.qty}>
              <input id="pb-qty" type="number" min="0.01" step="0.01" value={billQty} onChange={(e) => setBillQty(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Rate (₹)" id="pb-rate" required>
              <input id="pb-rate" type="number" min="0" step="0.01" value={billRate} onChange={(e) => setBillRate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="GST %" id="pb-tax">
              <input id="pb-tax" type="number" min="0" max="100" value={billTax} onChange={(e) => setBillTax(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Freight/Other" id="pb-extra">
              <input id="pb-extra" type="number" min="0" step="0.01" value={billExtra} onChange={(e) => setBillExtra(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setBillModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Post Purchase Bill
            </button>
          </div>
        </form>
      </Modal>

      {/* Purchase Return Modal */}
      <Modal open={retModal} title="Record Purchase Return" onClose={() => setRetModal(false)}>
        <form onSubmit={handleCreateReturn} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Supplier" id="pr-sup" required>
              <select id="pr-sup" value={retPartyId} onChange={(e) => setRetPartyId(e.target.value)} className={inputCls}>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Warehouse" id="pr-wh" required>
              <select id="pr-wh" value={retWhId} onChange={(e) => setRetWhId(e.target.value)} className={inputCls}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Product" id="pr-prod" required>
            <select id="pr-prod" value={retProductId} onChange={(e) => setRetProductId(e.target.value)} className={inputCls}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.product_code} · {p.product_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Return Qty" id="pr-qty" required>
              <input id="pr-qty" type="number" min="0.01" step="0.01" value={retQty} onChange={(e) => setRetQty(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Rate (₹)" id="pr-rate" required>
              <input id="pr-rate" type="number" min="0" step="0.01" value={retRate} onChange={(e) => setRetRate(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Reason" id="pr-reason" required>
            <input id="pr-reason" required value={retReason} onChange={(e) => setRetReason(e.target.value)} placeholder="Damaged / off-spec material" className={inputCls} />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setRetModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Post Purchase Return
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
