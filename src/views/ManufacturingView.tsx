import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Factory, PackageCheck, Plus, Send, Undo2 } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { computeFulfillmentProgress } from '../lib/uiTheme';
import { formatINR } from '../shared/erpEngine';
import { sortAndFilterRows } from '../shared/erpAnalytics';
import type { Bom, LookupItem, Product, ProductionOrder } from '../shared/types';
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
  StatusText,
  TableToolbar,
  WorkflowStepper,
} from '../components/ui/Primitives';

export function ManufacturingView({
  initialTab = 'orders',
  canWrite,
}: {
  initialTab?: string;
  canWrite: boolean;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [boms, setBoms] = useState<Bom[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<LookupItem[]>([]);
  const [error, setError] = useState('');

  // Search, status filter & Slide-over Inspector
  const [ordSearch, setOrdSearch] = useState('');
  const [ordStatus, setOrdStatus] = useState('All');
  const [inspectedOrder, setInspectedOrder] = useState<ProductionOrder | null>(null);

  // Create BOM modal
  const [bomModal, setBomModal] = useState(false);
  const [bomCode, setBomCode] = useState('');
  const [bomFgId, setBomFgId] = useState('');
  const [bomOutputQty, setBomOutputQty] = useState('1');
  const [bomItems, setBomItems] = useState<
    Array<{ raw_material_id: number; quantity_required: number; wastage_percent: number }>
  >([]);

  // Create Production Order modal
  const [orderModal, setOrderModal] = useState(false);
  const [ordBomId, setOrdBomId] = useState('');
  const [ordWhId, setOrdWhId] = useState('1');
  const [ordQty, setOrdQty] = useState('10');
  const [ordStart, setOrdStart] = useState('2026-11-29');
  const [ordEnd, setOrdEnd] = useState('2026-12-05');
  const [ordNotes, setOrdNotes] = useState('');

  // Material Issue / Return modal
  const [matAction, setMatAction] = useState<{ mode: 'issue' | 'return'; order: ProductionOrder } | null>(null);
  const [matId, setMatId] = useState('');
  const [matWhId, setMatWhId] = useState('2');
  const [matQty, setMatQty] = useState('10');
  const [matRemarks, setMatRemarks] = useState('');

  // Production Receipt modal
  const [receiptOrder, setReceiptOrder] = useState<ProductionOrder | null>(null);
  const [rcpAccepted, setRcpAccepted] = useState('10');
  const [rcpRejected, setRcpRejected] = useState('0');
  const [rcpWastage, setRcpWastage] = useState('0');
  const [rcpLabour, setRcpLabour] = useState('2500');
  const [rcpRemarks, setRcpRemarks] = useState('');

  const loadAll = async () => {
    setError('');
    try {
      const [b, o, pr, lk] = await Promise.all([
        apiRequest<Bom[]>('/boms'),
        apiRequest<ProductionOrder[]>('/production-orders'),
        apiRequest<Product[]>('/products'),
        apiRequest<{ warehouses: LookupItem[] }>('/lookups'),
      ]);
      setBoms(b);
      setOrders(o);
      setProducts(pr);
      setWarehouses(lk.warehouses);
      setInspectedOrder((curr) => (curr ? o.find((item) => item.id === curr.id) || null : null));
      if (!ordBomId && b[0]) setOrdBomId(String(b[0].id));
      const fgs = pr.filter((p) => p.product_type === 'Finished Good');
      const rms = pr.filter((p) => p.product_type === 'Raw Material');
      if (!bomFgId && fgs[0]) setBomFgId(String(fgs[0].id));
      if (bomItems.length === 0 && rms[0]) {
        setBomItems([{ raw_material_id: rms[0].id, quantity_required: 1, wastage_percent: 3 }]);
      }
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

  const rawMaterials = products.filter((p) => p.product_type === 'Raw Material');
  const finishedGoods = products.filter((p) => p.product_type === 'Finished Good');

  const visibleOrders = useMemo(
    () =>
      sortAndFilterRows(orders, {
        search: ordSearch,
        searchFields: [
          (o) => o.production_number,
          (o) => o.finished_product_name,
          (o) => o.bom_code,
          (o) => o.status,
        ],
        statusValue: ordStatus,
        statusAccessor: (o) => o.status,
      }),
    [orders, ordSearch, ordStatus]
  );

  const openIssueForOrder = (ord: ProductionOrder) => {
    setInspectedOrder(null);
    setMatAction({ mode: 'issue', order: ord });
    const firstReq = ord.requirements?.[0];
    setMatId(String(firstReq?.raw_material_id || rawMaterials[0]?.id || ''));
    setMatQty(
      String(firstReq ? Math.max(1, Number((firstReq.required_qty - firstReq.issued_qty).toFixed(2))) : 5)
    );
    setMatWhId(String(warehouses[1]?.id || warehouses[0]?.id || 1));
    setMatRemarks('');
  };

  const openReceiptForOrder = (ord: ProductionOrder) => {
    setInspectedOrder(null);
    setReceiptOrder(ord);
    setRcpAccepted(String(Math.max(1, ord.planned_quantity - ord.completed_quantity)));
    setRcpRejected('0');
    setRcpWastage('0.5');
    setRcpLabour('3000');
    setRcpRemarks('');
  };

  const handleCreateBom = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/boms', {
        method: 'POST',
        body: JSON.stringify({
          bom_code: bomCode,
          finished_product_id: Number(bomFgId),
          output_quantity: Number(bomOutputQty),
          items: bomItems,
        }),
      });
      setBomModal(false);
      toast.success(`BOM ${bomCode} created`, 'Available for scheduling new production batches.');
      setBomCode('');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Failed to save BOM', msg);
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ production_number: string }>('/production-orders', {
        method: 'POST',
        body: JSON.stringify({
          bom_id: Number(ordBomId),
          warehouse_id: Number(ordWhId),
          planned_quantity: Number(ordQty),
          planned_start_date: ordStart,
          planned_completion_date: ordEnd,
          notes: ordNotes,
        }),
      });
      setOrderModal(false);
      setOrdNotes('');
      toast.success(`Production Order ${res.production_number} scheduled`, 'Review raw material requirements and issue stock.');
      setTab('orders');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Unable to schedule batch', msg);
    }
  };

  const handleMaterialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matAction) return;
    setError('');
    try {
      const endpoint =
        matAction.mode === 'issue'
          ? `/production-orders/${matAction.order.id}/issue`
          : `/production-orders/${matAction.order.id}/return`;
      await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          raw_material_id: Number(matId),
          warehouse_id: Number(matWhId),
          quantity: Number(matQty),
          remarks: matRemarks,
        }),
      });
      toast.success(
        matAction.mode === 'issue' ? 'Raw material issued' : 'Unused material returned',
        `${matAction.order.production_number} stock ledger updated.`
      );
      setMatAction(null);
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Material movement failed', msg);
    }
  };

  const handleReceiptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptOrder) return;
    setError('');
    try {
      const res = await apiRequest<{ receipt_number: string }>(`/production-orders/${receiptOrder.id}/receipt`, {
        method: 'POST',
        body: JSON.stringify({
          accepted_quantity: Number(rcpAccepted),
          rejected_quantity: Number(rcpRejected || 0),
          wastage_quantity: Number(rcpWastage || 0),
          labour_overhead_cost: Number(rcpLabour || 0),
          warehouse_id: receiptOrder.warehouse_id,
          remarks: rcpRemarks,
        }),
      });
      toast.success(
        `Production Receipt ${res.receipt_number} posted`,
        `${rcpAccepted} accepted units added to finished-goods inventory.`
      );
      setReceiptOrder(null);
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Output receipt failed', msg);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Manufacturing & BOM"
        subtitle="Full production lifecycle: Bill of Materials, raw material availability & issue, wastage tracking, and finished-goods receipt."
        actions={
          canWrite ? (
            <>
              <button type="button" onClick={() => setBomModal(true)} className={btnSecondary}>
                <Plus className="w-4 h-4" />
                New BOM
              </button>
              <button type="button" onClick={() => setOrderModal(true)} className={btnPrimary}>
                <Factory className="w-4 h-4" />
                New Production Order
              </button>
            </>
          ) : null
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <SegmentedTabs
        tabs={[
          { id: 'orders', label: 'Production Orders', count: orders.length },
          { id: 'boms', label: 'Bill of Materials (BOM)', count: boms.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'orders' && (
        <div className="space-y-4">
          <div className="erp-surface border overflow-hidden">
            <TableToolbar
              search={ordSearch}
              onSearchChange={setOrdSearch}
              searchPlaceholder="Search batch no, finished product, or BOM…"
              statusFilter={ordStatus}
              onStatusFilterChange={setOrdStatus}
              statusOptions={['Planned', 'Materials Issued', 'In Progress', 'Completed', 'Cancelled']}
              resultCount={visibleOrders.length}
              totalCount={orders.length}
              onExportCsv={() => {
                exportToCsv(
                  'SM_Traders_Production_Orders.csv',
                  ['Production No', 'Product', 'BOM', 'Planned Qty', 'Completed Qty', 'Rejected', 'Wastage', 'Actual Cost', 'Status'],
                  visibleOrders.map((o) => [
                    o.production_number,
                    o.finished_product_name || '',
                    o.bom_code || '',
                    o.planned_quantity,
                    o.completed_quantity,
                    o.rejected_quantity,
                    o.wastage_quantity,
                    o.actual_cost,
                    o.status,
                  ])
                );
                toast.success('CSV exported', `${visibleOrders.length} production orders downloaded.`);
              }}
            />
          </div>

          {visibleOrders.map((ord) => {
            const outputMetric = computeFulfillmentProgress(ord.completed_quantity, ord.planned_quantity);
            return (
              <div key={ord.id} className="erp-surface border overflow-hidden">
                <div className="px-5 py-4 border-b erp-border flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setInspectedOrder(ord)}
                        className="num text-sm font-bold erp-accent-text hover:underline cursor-pointer"
                      >
                        {ord.production_number}
                      </button>
                      <span className="text-[var(--erp-ink-muted)]">·</span>
                      <span className="text-sm font-semibold text-[var(--erp-ink)]">
                        {ord.finished_product_name}
                      </span>
                      <span className="text-[var(--erp-ink-muted)]">·</span>
                      <StatusText status={ord.status} />
                    </div>
                    <p className="text-xs text-[var(--erp-ink-muted)] num">
                      BOM {ord.bom_code} · Planned {ord.planned_quantity} · Completed {ord.completed_quantity} · Rejected{' '}
                      {ord.rejected_quantity} · Wastage {ord.wastage_quantity} · Actual Cost {formatINR(ord.actual_cost)} (Est{' '}
                      {formatINR(ord.estimated_cost)})
                    </p>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <MicroProgressBar metric={outputMetric} detail="Output" widthClass="w-28" />
                    <button
                      type="button"
                      onClick={() => setInspectedOrder(ord)}
                      className={btnSecondary}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Inspect
                    </button>
                    {canWrite && ord.status !== 'Completed' && ord.status !== 'Cancelled' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openIssueForOrder(ord)}
                          className={btnSecondary}
                        >
                          <Send className="w-3.5 h-3.5" />
                          Issue Material
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMatAction({ mode: 'return', order: ord });
                            const firstReq = ord.requirements?.[0];
                            setMatId(String(firstReq?.raw_material_id || rawMaterials[0]?.id || ''));
                            setMatQty('1');
                            setMatWhId(String(warehouses[1]?.id || warehouses[0]?.id || 1));
                            setMatRemarks('Unused excess returned to stores');
                          }}
                          className={btnSecondary}
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          Return
                        </button>
                        <button
                          type="button"
                          onClick={() => openReceiptForOrder(ord)}
                          className={btnPrimary}
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          Record Output
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {ord.requirements && ord.requirements.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="erp-surface-subtle border-b erp-border text-[var(--erp-ink-muted)]">
                          <th className="py-2 px-4 text-left font-semibold">Raw Material Component</th>
                          <th className="py-2 px-4 text-right font-semibold">Required (incl. Wastage)</th>
                          <th className="py-2 px-4 text-right font-semibold">Issued</th>
                          <th className="py-2 px-4 text-right font-semibold">Returned</th>
                          <th className="py-2 px-4 text-right font-semibold">Available Stock</th>
                          <th className="py-2 px-4 text-left font-semibold">Availability</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--erp-border)]/70">
                        {ord.requirements.map((req) => {
                          const netRemaining = Math.max(0, req.required_qty - (req.issued_qty - req.returned_qty));
                          const short = netRemaining > req.available_qty + 0.0001;
                          return (
                            <tr key={req.raw_material_id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                              <td className="py-2 px-4 font-medium text-[var(--erp-ink)]">
                                <span className="num text-[var(--erp-ink-muted)] mr-2">{req.product_code}</span>
                                {req.product_name}
                              </td>
                              <td className="py-2 px-4 text-right num">
                                {req.required_qty} {req.unit_name}
                              </td>
                              <td className="py-2 px-4 text-right num font-semibold erp-accent-text">{req.issued_qty}</td>
                              <td className="py-2 px-4 text-right num text-[var(--erp-ink-muted)]">{req.returned_qty}</td>
                              <td className="py-2 px-4 text-right num">
                                {req.available_qty} {req.unit_name}
                              </td>
                              <td className="py-2 px-4">
                                <StatusText status={short ? 'Shortage' : 'Available'} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'boms' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {boms.map((b) => (
            <div key={b.id} className="erp-surface border overflow-hidden">
              <div className="px-5 py-3.5 border-b erp-border flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-[var(--erp-ink)]">
                    {b.bom_code} · {b.finished_product_name}
                  </p>
                  <p className="text-xs text-[var(--erp-ink-muted)] num">
                    Version {b.version} · Output Qty: {b.output_quantity} · Effective {b.effective_date}
                  </p>
                </div>
                <StatusText status={b.is_active ? 'Active' : 'Inactive'} />
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="erp-surface-subtle border-b erp-border text-[var(--erp-ink-muted)]">
                    <th className="py-2 px-4 text-left font-semibold">Component Raw Material</th>
                    <th className="py-2 px-4 text-right font-semibold">Qty / Output</th>
                    <th className="py-2 px-4 text-right font-semibold">Wastage %</th>
                    <th className="py-2 px-4 text-right font-semibold">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--erp-border)]/70">
                  {b.items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 px-4 text-[var(--erp-ink)] font-medium">{it.product_name}</td>
                      <td className="py-2 px-4 text-right num">
                        {it.quantity_required} {it.unit_name}
                      </td>
                      <td className="py-2 px-4 text-right num">{it.wastage_percent}%</td>
                      <td className="py-2 px-4 text-right num">{it.available_stock}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {/* Slide-Over Production Order Inspector Drawer */}
      <SlideOverDrawer
        open={inspectedOrder !== null}
        kicker={inspectedOrder ? `${inspectedOrder.production_number} · BOM ${inspectedOrder.bom_code}` : undefined}
        title={inspectedOrder?.finished_product_name || 'Production Order'}
        subtitle={
          inspectedOrder
            ? `Schedule ${inspectedOrder.planned_start_date} to ${inspectedOrder.planned_completion_date} · Target Godown: ${inspectedOrder.warehouse_name || 'Main'}`
            : undefined
        }
        onClose={() => setInspectedOrder(null)}
        footer={
          inspectedOrder && canWrite && inspectedOrder.status !== 'Completed' && inspectedOrder.status !== 'Cancelled' ? (
            <>
              <button type="button" onClick={() => openIssueForOrder(inspectedOrder)} className={btnSecondary}>
                <Send className="w-3.5 h-3.5" />
                Issue Material
              </button>
              <button type="button" onClick={() => openReceiptForOrder(inspectedOrder)} className={btnPrimary}>
                <PackageCheck className="w-3.5 h-3.5" />
                Record Output
              </button>
            </>
          ) : null
        }
      >
        {inspectedOrder && (() => {
          const outProgress = computeFulfillmentProgress(inspectedOrder.completed_quantity, inspectedOrder.planned_quantity);
          const issuedCount = (inspectedOrder.requirements || []).filter((r) => r.issued_qty > 0).length;
          const totalReqs = (inspectedOrder.requirements || []).length;
          const matProgress = computeFulfillmentProgress(issuedCount, Math.max(1, totalReqs));
          const costVariance = inspectedOrder.actual_cost - inspectedOrder.estimated_cost;
          return (
            <>
              <WorkflowStepper
                steps={[
                  { label: 'Batch Planned', caption: inspectedOrder.planned_start_date, state: 'done' },
                  {
                    label: 'Materials Issued',
                    caption: `${issuedCount}/${totalReqs} components`,
                    state:
                      inspectedOrder.status === 'Completed' || inspectedOrder.status === 'In Progress' || inspectedOrder.status === 'Materials Issued'
                        ? 'done'
                        : 'current',
                  },
                  {
                    label: 'Output Recorded',
                    caption: `${inspectedOrder.completed_quantity}/${inspectedOrder.planned_quantity} units`,
                    state:
                      inspectedOrder.status === 'Completed'
                        ? 'done'
                        : inspectedOrder.completed_quantity > 0
                        ? 'current'
                        : 'upcoming',
                  },
                ]}
              />

              <div className="grid grid-cols-2 gap-4 p-4 rounded-md border erp-border erp-surface-subtle">
                <MicroProgressBar metric={outProgress} detail="Batch Completion" widthClass="w-full" />
                <MicroProgressBar metric={matProgress} detail="Materials Issued" widthClass="w-full" />
              </div>

              <dl className="grid grid-cols-3 gap-3 p-4 rounded-md border erp-border erp-surface-subtle text-xs">
                <div>
                  <dt className="text-[var(--erp-ink-muted)]">Estimated Cost</dt>
                  <dd className="mt-0.5 font-bold num text-[var(--erp-ink)]">{formatINR(inspectedOrder.estimated_cost)}</dd>
                </div>
                <div>
                  <dt className="text-[var(--erp-ink-muted)]">Actual Cost</dt>
                  <dd className="mt-0.5 font-bold num text-[var(--erp-ink)]">{formatINR(inspectedOrder.actual_cost)}</dd>
                </div>
                <div>
                  <dt className="text-[var(--erp-ink-muted)]">Cost Variance</dt>
                  <dd
                    className={`mt-0.5 font-bold num ${
                      costVariance > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {costVariance >= 0 ? '+' : ''}
                    {formatINR(costVariance)}
                  </dd>
                </div>
              </dl>

              {inspectedOrder.requirements && inspectedOrder.requirements.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-[var(--erp-ink)]">
                    Material Requirements & Stock Check
                  </h3>
                  <div className="border erp-border rounded-md overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                          <th className="py-2 px-3 text-left font-semibold">Material</th>
                          <th className="py-2 px-2 text-right font-semibold">Req / Issued</th>
                          <th className="py-2 px-3 text-right font-semibold">Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--erp-border)]/70">
                        {inspectedOrder.requirements.map((req) => {
                          const rem = Math.max(0, req.required_qty - (req.issued_qty - req.returned_qty));
                          const short = rem > req.available_qty + 0.0001;
                          return (
                            <tr key={req.raw_material_id}>
                              <td className="py-2 px-3">
                                <p className="font-semibold text-[var(--erp-ink)]">{req.product_name}</p>
                                <p className="num text-[11px] text-[var(--erp-ink-muted)]">{req.product_code}</p>
                              </td>
                              <td className="py-2 px-2 text-right num">
                                {req.required_qty} / {req.issued_qty} {req.unit_name}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <p className="num font-semibold">{req.available_qty}</p>
                                <StatusText status={short ? 'Shortage' : 'Available'} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </SlideOverDrawer>

      {/* New BOM Modal */}
      <Modal open={bomModal} title="Create Bill of Materials (BOM)" onClose={() => setBomModal(false)}>
        <form onSubmit={handleCreateBom} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="BOM Code" id="bom-code" required>
              <input id="bom-code" required placeholder="BOM-ENC-V2" value={bomCode} onChange={(e) => setBomCode(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Finished Product" id="bom-fg" required>
              <select id="bom-fg" value={bomFgId} onChange={(e) => setBomFgId(e.target.value)} className={inputCls}>
                {finishedGoods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.product_code} · {p.product_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Output Qty" id="bom-out" required>
              <input id="bom-out" type="number" min="1" value={bomOutputQty} onChange={(e) => setBomOutputQty(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--erp-ink-secondary)]">Raw Material Components</p>
            {bomItems.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  aria-label={`Component ${idx + 1}`}
                  value={it.raw_material_id}
                  onChange={(e) =>
                    setBomItems((prev) => prev.map((r, i) => (i === idx ? { ...r, raw_material_id: Number(e.target.value) } : r)))
                  }
                  className={`${inputCls} col-span-6`}
                >
                  {rawMaterials.map((rm) => (
                    <option key={rm.id} value={rm.id}>
                      {rm.product_code} · {rm.product_name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  aria-label={`Required qty ${idx + 1}`}
                  min="0.01"
                  step="0.01"
                  value={it.quantity_required}
                  onChange={(e) =>
                    setBomItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity_required: Number(e.target.value) } : r)))
                  }
                  placeholder="Qty"
                  className={`${inputCls} col-span-3 num`}
                />
                <input
                  type="number"
                  aria-label={`Wastage % ${idx + 1}`}
                  min="0"
                  step="0.5"
                  value={it.wastage_percent}
                  onChange={(e) =>
                    setBomItems((prev) => prev.map((r, i) => (i === idx ? { ...r, wastage_percent: Number(e.target.value) } : r)))
                  }
                  placeholder="Wastage %"
                  className={`${inputCls} col-span-3 num`}
                />
              </div>
            ))}
            {rawMaterials[0] && (
              <button
                type="button"
                onClick={() =>
                  setBomItems([...bomItems, { raw_material_id: rawMaterials[0].id, quantity_required: 1, wastage_percent: 0 }])
                }
                className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer"
              >
                + Add Raw Material Component
              </button>
            )}
          </div>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setBomModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save BOM
            </button>
          </div>
        </form>
      </Modal>

      {/* Create Production Order Modal */}
      <Modal open={orderModal} title="Schedule Production Order" onClose={() => setOrderModal(false)}>
        <form onSubmit={handleCreateOrder} className="space-y-4">
          <Field label="Bill of Materials (BOM)" id="prd-bom" required>
            <select id="prd-bom" value={ordBomId} onChange={(e) => setOrdBomId(e.target.value)} className={inputCls}>
              {boms.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.bom_code} · {b.finished_product_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Planned Output Qty" id="prd-qty" required>
              <input id="prd-qty" type="number" min="1" value={ordQty} onChange={(e) => setOrdQty(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Finished Goods Warehouse" id="prd-wh" required>
              <select id="prd-wh" value={ordWhId} onChange={(e) => setOrdWhId(e.target.value)} className={inputCls}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Planned Start" id="prd-start">
              <input id="prd-start" type="date" value={ordStart} onChange={(e) => setOrdStart(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Planned Completion" id="prd-end">
              <input id="prd-end" type="date" value={ordEnd} onChange={(e) => setOrdEnd(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Shop Floor Notes" id="prd-notes">
            <input id="prd-notes" value={ordNotes} onChange={(e) => setOrdNotes(e.target.value)} className={inputCls} />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setOrderModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Create Production Order
            </button>
          </div>
        </form>
      </Modal>

      {/* Material Issue / Return Modal */}
      <Modal
        open={matAction !== null}
        title={
          matAction?.mode === 'issue'
            ? `Issue Raw Material · ${matAction.order.production_number}`
            : `Return Unused Material · ${matAction?.order.production_number || ''}`
        }
        onClose={() => setMatAction(null)}
      >
        <form onSubmit={handleMaterialSubmit} className="space-y-4">
          <Field label="Raw Material" id="mat-id" required>
            <select id="mat-id" value={matId} onChange={(e) => setMatId(e.target.value)} className={inputCls}>
              {rawMaterials.map((rm) => (
                <option key={rm.id} value={rm.id}>
                  {rm.product_code} · {rm.product_name} (Stock: {rm.current_stock ?? 0})
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Warehouse" id="mat-wh" required>
              <select id="mat-wh" value={matWhId} onChange={(e) => setMatWhId(e.target.value)} className={inputCls}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Quantity" id="mat-qty" required>
              <input id="mat-qty" type="number" min="0.01" step="0.01" value={matQty} onChange={(e) => setMatQty(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Remarks" id="mat-rem">
            <input id="mat-rem" value={matRemarks} onChange={(e) => setMatRemarks(e.target.value)} className={inputCls} />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setMatAction(null)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              {matAction?.mode === 'issue' ? 'Confirm Material Issue' : 'Confirm Material Return'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Production Receipt Modal */}
      <Modal
        open={receiptOrder !== null}
        title={`Record Finished Output · ${receiptOrder?.production_number || ''}`}
        subtitle="Accepted quantity increases finished-goods stock; rejected & wastage are tracked separately."
        onClose={() => setReceiptOrder(null)}
      >
        <form onSubmit={handleReceiptSubmit} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Accepted Qty" id="rcp-acc" required>
              <input id="rcp-acc" type="number" min="0.01" step="0.01" value={rcpAccepted} onChange={(e) => setRcpAccepted(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Rejected Qty" id="rcp-rej">
              <input id="rcp-rej" type="number" min="0" step="0.01" value={rcpRejected} onChange={(e) => setRcpRejected(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Wastage Qty" id="rcp-wst">
              <input id="rcp-wst" type="number" min="0" step="0.01" value={rcpWastage} onChange={(e) => setRcpWastage(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Labour/Overhead (₹)" id="rcp-cost">
              <input id="rcp-cost" type="number" min="0" step="0.01" value={rcpLabour} onChange={(e) => setRcpLabour(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="QC & Inspection Notes" id="rcp-rem">
            <input id="rcp-rem" value={rcpRemarks} onChange={(e) => setRcpRemarks(e.target.value)} className={inputCls} />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setReceiptOrder(null)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Post Production Receipt
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
