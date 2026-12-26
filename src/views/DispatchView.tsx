import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Printer, Truck } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { computeFulfillmentProgress } from '../lib/uiTheme';
import { formatINR } from '../shared/erpEngine';
import { sortAndFilterRows, type SortDirection } from '../shared/erpAnalytics';
import type { DispatchRecord, LookupItem, SalesInvoice } from '../shared/types';
import type { FocusRecordTarget } from '../App';
import type { PrintDocumentPayload } from '../components/PrintModal';
import { useToast } from '../components/ToastProvider';
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  EmptyState,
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

export function DispatchView({
  initialTab = 'pending',
  canWrite,
  canCancel,
  onPrint,
  focusRecord,
}: {
  initialTab?: string;
  canWrite: boolean;
  canCancel: boolean;
  onPrint: (doc: PrintDocumentPayload) => void;
  focusRecord?: FocusRecordTarget | null;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [pendingInvoices, setPendingInvoices] = useState<SalesInvoice[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [warehouses, setWarehouses] = useState<LookupItem[]>([]);
  const [transporters, setTransporters] = useState<LookupItem[]>([]);
  const [error, setError] = useState('');

  // Smart table state
  const [regSearch, setRegSearch] = useState('');
  const [regStatus, setRegStatus] = useState('All');
  const [regSortKey, setRegSortKey] = useState('date');
  const [regSortDir, setRegSortDir] = useState<SortDirection>('desc');

  // Dispatch Modal & Inspector Drawer
  const [selectedInv, setSelectedInv] = useState<SalesInvoice | null>(null);
  const [inspectedDispatch, setInspectedDispatch] = useState<DispatchRecord | null>(null);
  const lastFocusTsRef = useRef<number>(0);
  const [dispatchDate, setDispatchDate] = useState('2026-11-29');
  const [transporterId, setTransporterId] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [driverName, setDriverName] = useState('');
  const [lrNumber, setLrNumber] = useState('');
  const [ewayBill, setEwayBill] = useState('');
  const [freightType, setFreightType] = useState<'To-Pay' | 'Paid'>('To-Pay');
  const [totalBoxes, setTotalBoxes] = useState('1');
  const [remarks, setRemarks] = useState('');
  const [lineDrafts, setLineDrafts] = useState<
    Array<{
      invoice_item_id: number;
      product_name: string;
      invoiced: number;
      prev_dispatched: number;
      pending: number;
      dispatch_qty: number;
      warehouse_id: number;
    }>
  >([]);

  const loadAll = async () => {
    setError('');
    try {
      const [pend, reg, lk] = await Promise.all([
        apiRequest<SalesInvoice[]>('/dispatches/pending'),
        apiRequest<DispatchRecord[]>('/dispatches'),
        apiRequest<{ warehouses: LookupItem[]; transporters: LookupItem[] }>('/lookups'),
      ]);
      setPendingInvoices(pend);
      setDispatches(reg);
      setWarehouses(lk.warehouses);
      setTransporters(lk.transporters);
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

  useEffect(() => {
    if (!focusRecord || focusRecord.type !== 'dispatch' || dispatches.length === 0) return;
    if (lastFocusTsRef.current === focusRecord.ts) return;
    const match = dispatches.find((d) => d.id === focusRecord.id);
    if (match) {
      lastFocusTsRef.current = focusRecord.ts;
      setTab('register');
      setInspectedDispatch(match);
    }
  }, [focusRecord, dispatches]);

  const visibleDispatches = useMemo(
    () =>
      sortAndFilterRows(dispatches, {
        search: regSearch,
        searchFields: [
          (d) => d.dispatch_number,
          (d) => d.invoice_number,
          (d) => d.party_name,
          (d) => d.vehicle_number,
          (d) => d.lr_number,
          (d) => d.transporter_name,
        ],
        statusValue: regStatus,
        statusAccessor: (d) => d.status,
        sortKey: regSortKey,
        sortDir: regSortDir,
        sortAccessors: {
          date: (d) => d.dispatch_date,
          number: (d) => d.dispatch_number,
          party: (d) => d.party_name,
          status: (d) => d.status,
        },
      }),
    [dispatches, regSearch, regStatus, regSortKey, regSortDir]
  );

  const toggleRegSort = (key: string) => {
    if (regSortKey === key) setRegSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setRegSortKey(key);
      setRegSortDir('asc');
    }
  };

  const handleExportDispatchesCsv = () => {
    exportToCsv(
      'dispatch-register.csv',
      ['Dispatch No', 'Date', 'Invoice', 'Customer', 'Transporter', 'Vehicle', 'LR No', 'Status'],
      visibleDispatches.map((d) => [
        d.dispatch_number,
        d.dispatch_date,
        d.invoice_number || '',
        d.party_name,
        d.transporter_name || 'Direct',
        d.vehicle_number || '',
        d.lr_number || '',
        d.status,
      ])
    );
    toast.success('Dispatch register exported', `${visibleDispatches.length} dispatch challans saved to CSV.`);
  };

  const openDispatchModal = (inv: SalesInvoice) => {
    setSelectedInv(inv);
    setDispatchDate('2026-11-29');
    setTransporterId(String(transporters[0]?.id || ''));
    setVehicleNumber('TN-09-CR-4412');
    setDriverName('');
    setLrNumber('');
    setEwayBill('');
    setRemarks('');
    setLineDrafts(
      inv.items
        .map((it) => {
          const pending = Number((it.quantity - it.dispatched_quantity).toFixed(3));
          return {
            invoice_item_id: it.id,
            product_name: `${it.product_code} · ${it.product_name}`,
            invoiced: it.quantity,
            prev_dispatched: it.dispatched_quantity,
            pending,
            dispatch_qty: pending,
            warehouse_id: warehouses[0]?.id || 1,
          };
        })
        .filter((l) => l.pending > 0)
    );
  };

  const handleConfirmDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInv) return;
    setError('');
    try {
      const payloadItems = lineDrafts
        .filter((l) => l.dispatch_qty > 0)
        .map((l) => ({
          invoice_item_id: l.invoice_item_id,
          warehouse_id: l.warehouse_id,
          quantity: l.dispatch_qty,
        }));
      if (payloadItems.length === 0) {
        setError('Enter a dispatch quantity greater than zero for at least one line.');
        return;
      }
      const res = await apiRequest<{ dispatch_number: string }>('/dispatches', {
        method: 'POST',
        body: JSON.stringify({
          invoice_id: selectedInv.id,
          dispatch_date: dispatchDate,
          transporter_id: transporterId ? Number(transporterId) : null,
          vehicle_number: vehicleNumber,
          driver_name: driverName,
          lr_number: lrNumber,
          eway_bill_number: ewayBill,
          delivery_address: selectedInv.shipping_address,
          freight_type: freightType,
          total_boxes: Number(totalBoxes || 0),
          remarks,
          items: payloadItems,
        }),
      });
      setSelectedInv(null);
      toast.success(
        `Dispatch ${res.dispatch_number} confirmed`,
        'Dispatched quantities have been deducted from warehouse stock.'
      );
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Dispatch failed', (err as Error).message);
    }
  };

  const handleDeliveryStatus = async (id: number, status: string) => {
    setError('');
    try {
      await apiRequest(`/dispatches/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      toast.info('Delivery status updated', `Challan marked as ${status}.`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Status update failed', (err as Error).message);
    }
  };

  const handleCancelDispatch = async (d: DispatchRecord) => {
    setError('');
    try {
      await apiRequest(`/dispatches/${d.id}/cancel`, { method: 'POST' });
      toast.info(
        `Dispatch ${d.dispatch_number} cancelled`,
        'Traceable stock reversal posted to Stock Ledger.'
      );
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Cancellation failed', (err as Error).message);
    }
  };

  const handlePrintChallan = (d: DispatchRecord) => {
    onPrint({
      type: 'dispatch',
      title: 'DELIVERY / DISPATCH CHALLAN',
      docNumber: d.dispatch_number,
      date: d.dispatch_date,
      partyName: d.party_name,
      partyAddress: d.delivery_address,
      meta: [
        { label: 'Invoice Ref', value: d.invoice_number || '' },
        { label: 'Transporter', value: d.transporter_name || 'Self / Direct' },
        { label: 'Vehicle No', value: d.vehicle_number || '—' },
        { label: 'LR / E-Way', value: `${d.lr_number || '—'} / ${d.eway_bill_number || '—'}` },
      ],
      columns: ['SKU', 'Product Description', 'Warehouse', 'Dispatched Qty'],
      rows: d.items.map((it) => [
        it.product_code || '',
        it.product_name || '',
        it.warehouse_name || '',
        `${it.quantity} ${it.unit_name || ''}`,
      ]),
      footerNote: d.remarks || 'Goods dispatched in good condition. Receiver signature required on delivery.',
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dispatch Management"
        subtitle="Separate post-invoice dispatch execution. Inventory stock decreases strictly upon dispatch confirmation."
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <SegmentedTabs
        tabs={[
          { id: 'pending', label: 'Pending Dispatch Queue', count: pendingInvoices.length },
          { id: 'register', label: 'Dispatch Register', count: dispatches.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'pending' && (
        pendingInvoices.length === 0 ? (
          <EmptyState
            title="No pending dispatches"
            description="All posted sales invoices have been completely dispatched."
          />
        ) : (
          <div className="erp-surface border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                    <th className="py-2.5 px-4 text-left font-semibold">Invoice</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Customer & Destination</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Pending Items</th>
                    <th className="py-2.5 px-4 text-right font-semibold">Invoice Value</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Fulfillment</th>
                    <th className="py-2.5 px-4 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--erp-border)]/70">
                  {pendingInvoices.map((inv) => {
                    const totalQty = inv.items.reduce((s, i) => s + Number(i.quantity || 0), 0);
                    const dispQty = inv.items.reduce((s, i) => s + Number(i.dispatched_quantity || 0), 0);
                    const progress = computeFulfillmentProgress(dispQty, totalQty);
                    return (
                      <tr key={inv.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                        <td className="py-2.5 px-4">
                          <p className="num text-xs font-semibold text-[var(--erp-ink)]">{inv.invoice_number}</p>
                          <p className="num text-xs text-[var(--erp-ink-muted)]">{inv.invoice_date}</p>
                        </td>
                        <td className="py-2.5 px-4">
                          <p className="text-xs font-semibold text-[var(--erp-ink)]">{inv.party_name}</p>
                          <p className="text-xs text-[var(--erp-ink-muted)] truncate max-w-xs">{inv.shipping_address}</p>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)]">
                          {inv.items
                            .filter((it) => it.quantity - it.dispatched_quantity > 0)
                            .map((it) => (
                              <div key={it.id} className="num">
                                {it.product_code}: {(it.quantity - it.dispatched_quantity).toFixed(2).replace(/\.00$/, '')}{' '}
                                / {it.quantity} {it.unit_name} pending
                              </div>
                            ))}
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                          {formatINR(inv.grand_total)}
                        </td>
                        <td className="py-2.5 px-4">
                          <MicroProgressBar metric={progress} detail={inv.dispatch_status} widthClass="w-28" />
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {canWrite ? (
                            <button
                              type="button"
                              onClick={() => openDispatchModal(inv)}
                              className="inline-flex items-center gap-1.5 erp-accent-btn px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              Create Dispatch
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--erp-ink-muted)]">Read-only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'register' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={regSearch}
            onSearchChange={setRegSearch}
            searchPlaceholder="Search challan, invoice, customer, vehicle, LR…"
            statusFilter={regStatus}
            onStatusFilterChange={setRegStatus}
            statusOptions={['Dispatched', 'In Transit', 'Delivered', 'Cancelled']}
            resultCount={visibleDispatches.length}
            totalCount={dispatches.length}
            onExportCsv={handleExportDispatchesCsv}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh
                    label="Dispatch No"
                    sortKey="date"
                    activeSortKey={regSortKey}
                    sortDir={regSortDir}
                    onSort={toggleRegSort}
                  />
                  <SortableTh
                    label="Invoice & Customer"
                    sortKey="party"
                    activeSortKey={regSortKey}
                    sortDir={regSortDir}
                    onSort={toggleRegSort}
                  />
                  <th className="py-2.5 px-4 text-left font-semibold">Transport / LR / Vehicle</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Items</th>
                  <SortableTh
                    label="Delivery Status"
                    sortKey="status"
                    activeSortKey={regSortKey}
                    sortDir={regSortDir}
                    onSort={toggleRegSort}
                  />
                  <th className="py-2.5 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleDispatches.map((d) => (
                  <tr key={d.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => setInspectedDispatch(d)}
                        className="num text-xs font-semibold erp-accent-text hover:underline cursor-pointer text-left"
                      >
                        {d.dispatch_number}
                      </button>
                      <p className="num text-xs text-[var(--erp-ink-muted)]">{d.dispatch_date}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="text-xs font-semibold text-[var(--erp-ink)]">{d.party_name}</p>
                      <p className="text-xs text-[var(--erp-ink-muted)] num">Inv: {d.invoice_number}</p>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)]">
                      <p>{d.transporter_name || 'Direct'}</p>
                      <p className="text-[var(--erp-ink-muted)] num">
                        {d.vehicle_number || '—'} · LR: {d.lr_number || '—'}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)] num">
                      {d.items.map((it) => (
                        <div key={it.id}>
                          {it.product_code}: {it.quantity} {it.unit_name} ({it.warehouse_name})
                        </div>
                      ))}
                    </td>
                    <td className="py-2.5 px-4">
                      {d.status === 'Cancelled' || !canWrite ? (
                        <StatusText status={d.status} />
                      ) : (
                        <select
                          aria-label={`Delivery status for ${d.dispatch_number}`}
                          value={d.status}
                          onChange={(e) => handleDeliveryStatus(d.id, e.target.value)}
                          className="rounded border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2 py-1 text-xs font-medium text-[var(--erp-ink)]"
                        >
                          <option value="Dispatched">Dispatched</option>
                          <option value="In Transit">In Transit</option>
                          <option value="Delivered">Delivered</option>
                        </select>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setInspectedDispatch(d)}
                          aria-label={`Inspect dispatch ${d.dispatch_number}`}
                          className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePrintChallan(d)}
                          aria-label={`Print challan ${d.dispatch_number}`}
                          className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {d.status !== 'Cancelled' && canCancel && (
                          <button type="button" onClick={() => handleCancelDispatch(d)} className={btnDanger}>
                            Cancel & Reverse
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Dispatch Modal */}
      <Modal
        open={selectedInv !== null}
        wide
        title={`Confirm Dispatch · ${selectedInv?.invoice_number || ''}`}
        subtitle={`Customer: ${selectedInv?.party_name || ''} · Confirmed quantities will immediately deduct from warehouse stock.`}
        onClose={() => setSelectedInv(null)}
      >
        <form onSubmit={handleConfirmDispatch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Dispatch Date" id="dsp-date" required>
              <input
                id="dsp-date"
                type="date"
                required
                value={dispatchDate}
                onChange={(e) => setDispatchDate(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Transporter" id="dsp-trans">
              <select
                id="dsp-trans"
                value={transporterId}
                onChange={(e) => setTransporterId(e.target.value)}
                className={inputCls}
              >
                <option value="">Self / Company Vehicle</option>
                {transporters.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Vehicle Number" id="dsp-veh">
              <input
                id="dsp-veh"
                placeholder="TN-01-BE-4821"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Driver Name" id="dsp-driver">
              <input
                id="dsp-driver"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="LR Number" id="dsp-lr">
              <input
                id="dsp-lr"
                placeholder="LR-99201"
                value={lrNumber}
                onChange={(e) => setLrNumber(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="E-Way Bill Number" id="dsp-ewb">
              <input
                id="dsp-ewb"
                placeholder="EWB-331098..."
                value={ewayBill}
                onChange={(e) => setEwayBill(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Lorry Freight" id="dsp-freight">
              <select
                id="dsp-freight"
                value={freightType}
                onChange={(e) => setFreightType(e.target.value as 'To-Pay' | 'Paid')}
                className={inputCls}
              >
                <option value="To-Pay">To-Pay (Customer Pays)</option>
                <option value="Paid">Paid (SM Traders Pays)</option>
              </select>
            </Field>
            <Field label="Total No. of Boxes" id="dsp-boxes">
              <input
                id="dsp-boxes"
                type="number"
                min="0"
                value={totalBoxes}
                onChange={(e) => setTotalBoxes(e.target.value)}
                className={`${inputCls} num`}
              />
            </Field>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-2 px-3 text-left font-semibold">Product</th>
                  <th className="py-2 px-2 text-right font-semibold">Invoiced</th>
                  <th className="py-2 px-2 text-right font-semibold">Dispatched</th>
                  <th className="py-2 px-2 text-right font-semibold">Pending</th>
                  <th className="py-2 px-2 text-left font-semibold min-w-[205px]">Source Warehouse</th>
                  <th className="py-2 px-2 text-right font-semibold w-28">This Dispatch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {lineDrafts.map((l, idx) => (
                  <tr key={l.invoice_item_id}>
                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">{l.product_name}</td>
                    <td className="py-2 px-2 text-right num">{l.invoiced}</td>
                    <td className="py-2 px-2 text-right num">{l.prev_dispatched}</td>
                    <td className="py-2 px-2 text-right num font-semibold text-amber-700 dark:text-amber-400">{l.pending}</td>
                    <td className="py-2 px-2">
                      <select
                        aria-label={`Warehouse for ${l.product_name}`}
                        value={l.warehouse_id}
                        onChange={(e) =>
                          setLineDrafts((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, warehouse_id: Number(e.target.value) } : row))
                          )
                        }
                        className={inputCls}
                      >
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        aria-label={`Dispatch qty for ${l.product_name}`}
                        min="0"
                        max={l.pending}
                        step="0.01"
                        value={l.dispatch_qty}
                        onChange={(e) =>
                          setLineDrafts((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, dispatch_qty: Number(e.target.value) } : row))
                          )
                        }
                        className={`${inputCls} text-right num`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Field label="Remarks" id="dsp-remarks">
            <input
              id="dsp-remarks"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Packing details or loading notes"
              className={inputCls}
            />
          </Field>

          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setSelectedInv(null)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Confirm Dispatch & Deduct Stock
            </button>
          </div>
        </form>
      </Modal>

      {/* Slide-Over Dispatch Inspector Drawer */}
      <SlideOverDrawer
        open={inspectedDispatch !== null}
        kicker={inspectedDispatch ? `${inspectedDispatch.dispatch_number} · ${inspectedDispatch.dispatch_date}` : undefined}
        title={inspectedDispatch?.party_name || 'Dispatch Detail'}
        subtitle={
          inspectedDispatch
            ? `Linked Invoice ${inspectedDispatch.invoice_number} · ${inspectedDispatch.transporter_name || 'Self / Direct'}`
            : undefined
        }
        onClose={() => setInspectedDispatch(null)}
        footer={
          inspectedDispatch ? (
            <button
              type="button"
              onClick={() => handlePrintChallan(inspectedDispatch)}
              className={btnPrimary}
            >
              <Printer className="w-3.5 h-3.5" />
              Print Dispatch Challan
            </button>
          ) : null
        }
      >
        {inspectedDispatch && (
          <>
            <WorkflowStepper
              steps={[
                {
                  label: 'Dispatched',
                  caption: inspectedDispatch.dispatch_date,
                  state: inspectedDispatch.status === 'Cancelled' ? 'upcoming' : 'done',
                },
                {
                  label: 'In Transit',
                  caption: inspectedDispatch.vehicle_number || 'Direct',
                  state:
                    inspectedDispatch.status === 'Delivered'
                      ? 'done'
                      : inspectedDispatch.status === 'In Transit'
                      ? 'current'
                      : 'upcoming',
                },
                {
                  label: 'Delivered',
                  caption: inspectedDispatch.status,
                  state: inspectedDispatch.status === 'Delivered' ? 'done' : 'upcoming',
                },
              ]}
            />

            <dl className="grid grid-cols-2 gap-3 p-4 rounded-md border erp-border erp-surface-subtle text-xs">
              <div>
                <dt className="text-[var(--erp-ink-muted)]">Vehicle Number</dt>
                <dd className="mt-0.5 font-semibold num text-[var(--erp-ink)]">
                  {inspectedDispatch.vehicle_number || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--erp-ink-muted)]">Driver</dt>
                <dd className="mt-0.5 font-semibold text-[var(--erp-ink)]">
                  {inspectedDispatch.driver_name || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--erp-ink-muted)]">LR Number</dt>
                <dd className="mt-0.5 font-semibold num text-[var(--erp-ink)]">
                  {inspectedDispatch.lr_number || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--erp-ink-muted)]">E-Way Bill</dt>
                <dd className="mt-0.5 font-semibold num text-[var(--erp-ink)]">
                  {inspectedDispatch.eway_bill_number || '—'}
                </dd>
              </div>
              <div className="col-span-2 pt-2 border-t erp-border">
                <dt className="text-[var(--erp-ink-muted)]">Delivery Address</dt>
                <dd className="mt-0.5 text-[var(--erp-ink)]">
                  {inspectedDispatch.delivery_address || 'Standard customer shipping location'}
                </dd>
              </div>
            </dl>

            <div className="space-y-2">
              <h3 className="text-xs font-bold text-[var(--erp-ink)]">
                Dispatched Items ({inspectedDispatch.items.length})
              </h3>
              <div className="border erp-border rounded-md overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                      <th className="py-2 px-3 text-left font-semibold">Product</th>
                      <th className="py-2 px-3 text-left font-semibold">Godown</th>
                      <th className="py-2 px-3 text-right font-semibold">Qty Deducted</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--erp-border)]/70">
                    {inspectedDispatch.items.map((it) => (
                      <tr key={it.id}>
                        <td className="py-2 px-3">
                          <p className="font-semibold text-[var(--erp-ink)]">{it.product_name}</p>
                          <p className="num text-[11px] text-[var(--erp-ink-muted)]">{it.product_code}</p>
                        </td>
                        <td className="py-2 px-3 text-[var(--erp-ink-secondary)]">{it.warehouse_name}</td>
                        <td className="py-2 px-3 text-right num font-semibold text-[var(--erp-ink)] whitespace-nowrap">
                          {it.quantity} {it.unit_name}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </SlideOverDrawer>
    </div>
  );
}
