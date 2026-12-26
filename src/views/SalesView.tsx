import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, FileText, Plus, Printer, Trash2, Truck } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { computeFulfillmentProgress } from '../lib/uiTheme';
import { computeDocumentTotals, formatINR } from '../shared/erpEngine';
import {
  sortAndFilterRows,
  validateLineDocumentDraft,
  type SortDirection,
  type ValidationErrors,
} from '../shared/erpAnalytics';
import type { Party, Product, SalesInvoice, SalesOrder } from '../shared/types';
import type { FocusRecordTarget, QuickActionTrigger } from '../App';
import type { PrintDocumentPayload } from '../components/PrintModal';
import { useToast } from '../components/ToastProvider';
import {
  btnDanger,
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

interface DraftLine {
  sales_order_item_id?: number | null;
  product_id: number;
  quantity: number;
  max_qty?: number;
  unit_price: number;
  discount: number;
  tax_rate: number;
}

export function SalesView({
  initialTab = 'orders',
  canWrite,
  canCancel,
  onPrint,
  onGoToDispatch,
  focusRecord,
  quickAction,
}: {
  initialTab?: string;
  canWrite: boolean;
  canCancel: boolean;
  onPrint: (doc: PrintDocumentPayload) => void;
  onGoToDispatch: () => void;
  focusRecord?: FocusRecordTarget | null;
  quickAction?: QuickActionTrigger | null;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState('');

  // Table search, filter & sort state
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('All');
  const [orderSortKey, setOrderSortKey] = useState('order_date');
  const [orderSortDir, setOrderSortDir] = useState<SortDirection>('desc');

  const [invSearch, setInvSearch] = useState('');
  const [invStatus, setInvStatus] = useState('All');
  const [invSortKey, setInvSortKey] = useState('invoice_date');
  const [invSortDir, setInvSortDir] = useState<SortDirection>('desc');

  // Modal state for creating Order or Invoice
  const [modalMode, setModalMode] = useState<'order' | 'invoice' | null>(null);
  const [invoiceType, setInvoiceType] = useState<'GST_TAX_INVOICE' | 'CASH_BILL'>('GST_TAX_INVOICE');
  const [inspectedInvoice, setInspectedInvoice] = useState<SalesInvoice | null>(null);
  const [sourceOrder, setSourceOrder] = useState<SalesOrder | null>(null);
  const [partyId, setPartyId] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingSameAsBilling, setShippingSameAsBilling] = useState(true);
  const [docDate, setDocDate] = useState('2026-11-29');
  const [dueDate, setDueDate] = useState('2026-12-29');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [formErrors, setFormErrors] = useState<ValidationErrors>({});
  const handledFocusTs = useRef<number>(0);
  const handledActionTs = useRef<number>(0);

  const loadAll = async () => {
    setError('');
    try {
      const [so, inv, pt, pr] = await Promise.all([
        apiRequest<SalesOrder[]>('/sales-orders'),
        apiRequest<SalesInvoice[]>('/sales-invoices'),
        apiRequest<Party[]>('/parties?type=Customer'),
        apiRequest<Product[]>('/products'),
      ]);
      setOrders(so);
      setInvoices(inv);
      setParties(pt);
      setProducts(pr);
      return inv;
    } catch (err) {
      setError((err as Error).message);
      return [] as SalesInvoice[];
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void loadAll();
  }, []);

  // Auto-open invoice drawer when deep-linked from Ctrl+K live search
  useEffect(() => {
    if (
      focusRecord &&
      focusRecord.type === 'invoice' &&
      focusRecord.ts !== handledFocusTs.current &&
      invoices.length > 0
    ) {
      const match = invoices.find((i) => i.id === focusRecord.id);
      if (match) {
        handledFocusTs.current = focusRecord.ts;
        setTab('invoices');
        setInspectedInvoice(match);
      }
    }
  }, [focusRecord, invoices]);

  // Auto-open New Sales Invoice modal when triggered by Alt+N or top-bar New Invoice
  useEffect(() => {
    if (
      quickAction &&
      quickAction.type === 'new-invoice' &&
      quickAction.ts !== handledActionTs.current &&
      canWrite &&
      parties.length > 0 &&
      products.length > 0
    ) {
      handledActionTs.current = quickAction.ts;
      openDirectInvoice();
    }
  }, [quickAction, canWrite, parties, products]);

  const addDaysIso = (isoDate: string, days: number) => {
    const dt = new Date(`${isoDate || '2026-11-29'}T00:00:00Z`);
    if (Number.isNaN(dt.getTime())) return isoDate;
    dt.setUTCDate(dt.getUTCDate() + Math.max(0, days));
    return dt.toISOString().slice(0, 10);
  };

  const syncPartyAddresses = (p?: Party, invoiceDateOverride?: string) => {
    const bill = p?.address || '';
    const ship = p?.shipping_address || bill;
    const same = !ship || ship === bill;
    setBillingAddress(bill);
    setShippingAddress(same ? bill : ship);
    setShippingSameAsBilling(same);
    if (p && modalMode === 'invoice') {
      setDueDate(addDaysIso(invoiceDateOverride ?? docDate, p.credit_days ?? 30));
    }
  };

  const openNewOrder = () => {
    const firstProd = products.find((p) => p.product_type !== 'Raw Material') || products[0];
    setSourceOrder(null);
    setInvoiceType('GST_TAX_INVOICE');
    const firstParty = parties[0];
    setPartyId(String(firstParty?.id || ''));
    syncPartyAddresses(firstParty);
    setDocDate('2026-11-29');
    setDueDate('2026-12-06');
    setNotes('');
    setFormErrors({});
    setLines(
      firstProd
        ? [
            {
              product_id: firstProd.id,
              quantity: 5,
              unit_price: firstProd.selling_price,
              discount: 0,
              tax_rate: firstProd.gst_rate,
            },
          ]
        : []
    );
    setModalMode('order');
  };

  const openDirectInvoice = () => {
    const firstProd = products.find((p) => p.product_type !== 'Raw Material') || products[0];
    setSourceOrder(null);
    setInvoiceType('GST_TAX_INVOICE');
    const firstParty = parties[0];
    setPartyId(String(firstParty?.id || ''));
    syncPartyAddresses(firstParty);
    const today = '2026-11-29';
    setDocDate(today);
    setDueDate(addDaysIso(today, firstParty?.credit_days ?? 30));
    setNotes('');
    setFormErrors({});
    setLines(
      firstProd
        ? [
            {
              product_id: firstProd.id,
              quantity: 2,
              unit_price: firstProd.selling_price,
              discount: 0,
              tax_rate: firstProd.gst_rate,
            },
          ]
        : []
    );
    setModalMode('invoice');
  };

  const openConvertOrderToInvoice = (order: SalesOrder) => {
    const remaining = order.items
      .map((it) => ({
        sales_order_item_id: it.id,
        product_id: it.product_id,
        quantity: Number((it.ordered_quantity - it.invoiced_quantity).toFixed(3)),
        max_qty: Number((it.ordered_quantity - it.invoiced_quantity).toFixed(3)),
        unit_price: it.unit_price,
        discount: it.discount,
        tax_rate: it.tax_rate,
      }))
      .filter((l) => l.quantity > 0);
    if (remaining.length === 0) {
      toast.info('Order already invoiced', `${order.order_number} has no remaining quantities.`);
      return;
    }
    setSourceOrder(order);
    setPartyId(String(order.party_id));
    const orderParty = parties.find((p) => p.id === order.party_id);
    const bill = order.billing_address || orderParty?.address || '';
    const ship = order.delivery_address || orderParty?.shipping_address || bill;
    const same = !ship || ship === bill;
    setBillingAddress(bill);
    setShippingAddress(same ? bill : ship);
    setShippingSameAsBilling(same);
    const today = '2026-11-29';
    setDocDate(today);
    setDueDate(addDaysIso(today, orderParty?.credit_days ?? 30));
    setNotes(`Converted from ${order.order_number}`);
    setFormErrors({});
    setLines(remaining);
    setModalMode('invoice');
  };

  const addLine = () => {
    const prod = products.find((p) => p.product_type !== 'Raw Material') || products[0];
    if (!prod) return;
    setLines([
      ...lines,
      {
        product_id: prod.id,
        quantity: 1,
        unit_price: prod.selling_price,
        discount: 0,
        tax_rate: prod.gst_rate,
      },
    ]);
  };

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        if (patch.product_id) {
          const prod = products.find((p) => p.id === patch.product_id);
          if (prod) {
            next.unit_price = prod.selling_price;
            next.tax_rate = prod.gst_rate;
          }
        }
        return next;
      })
    );
  };

  const selectedParty = parties.find((p) => p.id === Number(partyId));
  const isInterState = selectedParty ? selectedParty.state.toLowerCase() !== 'tamil nadu' : false;

  let previewTotals = null;
  try {
    if (lines.length > 0 && lines.every((l) => l.quantity > 0)) {
      previewTotals = computeDocumentTotals(lines, isInterState);
    }
  } catch {
    previewTotals = null;
  }

  const submitDoc = async (shouldPrintAfterSave: boolean) => {
    setError('');
    const errs = validateLineDocumentDraft({
      party_id: partyId,
      doc_date: docDate,
      items: lines,
    });
    if (!dueDate) {
      errs.due_date = 'Due / delivery date is required.';
    }
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      if (modalMode === 'order') {
        const res = await apiRequest<{ order_number: string }>('/sales-orders', {
          method: 'POST',
          body: JSON.stringify({
            party_id: Number(partyId),
            order_date: docDate,
            expected_delivery_date: dueDate,
            billing_address: billingAddress,
            delivery_address: shippingSameAsBilling ? billingAddress : shippingAddress,
            shipping_same_as_billing: shippingSameAsBilling,
            notes,
            items: lines,
          }),
        });
        toast.success(`Sales Order ${res.order_number} created`, 'Order approved and ready to convert to invoice.');
        setModalMode(null);
        await loadAll();
      } else if (modalMode === 'invoice') {
        const res = await apiRequest<{ id: number; invoice_number: string }>('/sales-invoices', {
          method: 'POST',
          body: JSON.stringify({
            party_id: Number(partyId),
            sales_order_id: sourceOrder?.id || null,
            invoice_type: invoiceType,
            invoice_date: docDate,
            due_date: dueDate,
            billing_address: billingAddress,
            shipping_address: shippingSameAsBilling ? billingAddress : shippingAddress,
            shipping_same_as_billing: shippingSameAsBilling,
            notes,
            items: lines,
          }),
        });
        toast.success(
          `Invoice ${res.invoice_number} posted`,
          shouldPrintAfterSave ? 'Opening print / PDF dialog.' : 'Saved without printing.',
          { label: 'Open Dispatch Queue', onClick: onGoToDispatch }
        );
        setTab('invoices');
        setModalMode(null);
        const refreshedInvoices = await loadAll();
        if (shouldPrintAfterSave) {
          const createdInv = refreshedInvoices.find(
            (item) => item.id === res.id || item.invoice_number === res.invoice_number
          );
          if (createdInv) {
            handlePrintInvoice(createdInv, true);
          }
        }
      }
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Unable to save sales document', msg);
    }
  };

  const handleSubmitDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitDoc(true);
  };

  const handleCancelInvoice = async (inv: SalesInvoice) => {
    setError('');
    try {
      await apiRequest(`/sales-invoices/${inv.id}/cancel`, { method: 'POST' });
      toast.info(`Invoice ${inv.invoice_number} cancelled`, 'Reversal journal entry posted.');
      await loadAll();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      toast.error('Cancellation failed', msg);
    }
  };

  const handlePrintInvoice = (inv: SalesInvoice, autoPrint = false) => {
    const isCashBill = inv.invoice_type === 'CASH_BILL';
    const firstTaxRate = inv.items[0]?.tax_rate ?? 5;
    onPrint({
      type: 'invoice',
      template: isCashBill ? 'cash_bill' : 'gst_tax_invoice',
      autoPrint,
      title: isCashBill ? 'CASH BILL' : 'TAX INVOICE',
      docNumber: inv.invoice_number,
      date: inv.invoice_date,
      partyName: inv.party_name,
      partyAddress: inv.billing_address,
      partyCity: inv.party_city,
      partyState: inv.party_state,
      partyPincode: inv.party_pincode,
      partyShippingAddress: inv.shipping_address,
      partyGstin: inv.party_gstin,
      partyMobile: inv.party_mobile,
      invoiceMeta: {
        placeOfSupply: inv.place_of_supply || `${inv.party_state || 'Tamil Nadu'} (33)`,
        terms: `Net ${parties.find((p) => p.id === inv.party_id)?.credit_days ?? 30}`,
        dueDate: inv.due_date,
        buyerOrderNo: inv.order_number || undefined,
      },
      items: inv.items.map((it) => ({
        name: it.product_name || '',
        description: it.product_code ? `SKU: ${it.product_code}` : undefined,
        hsn: it.hsn_code || '13019013',
        qty: it.quantity,
        unit: it.unit_name || 'Cover',
        rate: it.unit_price,
        cgstRate: inv.igst > 0 ? 0 : it.tax_rate / 2,
        sgstRate: inv.igst > 0 ? 0 : it.tax_rate / 2,
        igstRate: inv.igst > 0 ? it.tax_rate : 0,
        amount: it.taxable_amount,
      })),
      taxSummary: {
        subtotal: inv.taxable_amount,
        cgst: inv.cgst,
        sgst: inv.sgst,
        igst: inv.igst,
        roundOff: inv.round_off,
        grandTotal: inv.grand_total,
        cgstRate: inv.igst > 0 ? 0 : firstTaxRate / 2,
        sgstRate: inv.igst > 0 ? 0 : firstTaxRate / 2,
      },
      meta: [
        { label: 'Due Date', value: inv.due_date },
        { label: 'Sales Order', value: inv.order_number || 'Direct Invoice' },
        { label: 'Dispatch Status', value: inv.dispatch_status },
        { label: 'Payment Status', value: inv.payment_status },
      ],
      columns: ['SKU', 'Product Description', 'HSN', 'Qty', 'Rate', 'Disc', 'GST %', 'Total'],
      rows: inv.items.map((it) => [
        it.product_code || '',
        it.product_name || '',
        it.hsn_code || '',
        `${it.quantity} ${it.unit_name || ''}`,
        it.unit_price,
        it.discount,
        `${it.tax_rate}%`,
        it.total,
      ]),
      totals: [
        { label: 'Taxable Value', value: formatINR(inv.taxable_amount) },
        ...(inv.igst > 0
          ? [{ label: 'IGST', value: formatINR(inv.igst) }]
          : [
              { label: 'CGST', value: formatINR(inv.cgst) },
              { label: 'SGST', value: formatINR(inv.sgst) },
            ]),
        { label: 'Round-off', value: formatINR(inv.round_off) },
        { label: 'Grand Total', value: formatINR(inv.grand_total), bold: true },
        { label: 'Balance Due', value: formatINR(inv.balance_due) },
      ],
      footerNote: inv.notes || 'Thanking you for Business with us. Support us to grow together.',
    });
  };

  const toggleOrderSort = (key: string) => {
    if (orderSortKey === key) setOrderSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setOrderSortKey(key);
      setOrderSortDir('asc');
    }
  };

  const toggleInvSort = (key: string) => {
    if (invSortKey === key) setInvSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setInvSortKey(key);
      setInvSortDir('asc');
    }
  };

  const visibleOrders = useMemo(
    () =>
      sortAndFilterRows(orders, {
        search: orderSearch,
        searchFields: [(o) => o.order_number, (o) => o.party_name, (o) => o.status],
        statusValue: orderStatus,
        statusAccessor: (o) => o.status,
        sortKey: orderSortKey,
        sortDir: orderSortDir,
        sortAccessors: {
          order_number: (o) => o.order_number,
          order_date: (o) => o.order_date,
          party_name: (o) => o.party_name,
          grand_total: (o) => o.grand_total,
          status: (o) => o.status,
        },
      }),
    [orders, orderSearch, orderStatus, orderSortKey, orderSortDir]
  );

  const visibleInvoices = useMemo(
    () =>
      sortAndFilterRows(invoices, {
        search: invSearch,
        searchFields: [
          (i) => i.invoice_number,
          (i) => i.party_name,
          (i) => i.order_number,
          (i) => i.dispatch_status,
        ],
        statusValue: invStatus,
        statusAccessor: (i) => (i.status === 'Cancelled' ? 'Cancelled' : i.payment_status),
        sortKey: invSortKey,
        sortDir: invSortDir,
        sortAccessors: {
          invoice_number: (i) => i.invoice_number,
          invoice_date: (i) => i.invoice_date,
          party_name: (i) => i.party_name,
          grand_total: (i) => i.grand_total,
          balance_due: (i) => i.balance_due,
          payment_status: (i) => i.payment_status,
        },
      }),
    [invoices, invSearch, invStatus, invSortKey, invSortDir]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Management"
        subtitle="Three-stage sales workflow: Sales Order → Sales Invoice (no stock deduction) → Separate Dispatch."
        actions={
          canWrite ? (
            <>
              <button type="button" onClick={openNewOrder} className={btnSecondary}>
                <Plus className="w-4 h-4" />
                New Sales Order
              </button>
              <button type="button" onClick={openDirectInvoice} className={btnPrimary}>
                <FileText className="w-4 h-4" />
                New Sales Invoice
              </button>
            </>
          ) : null
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <SegmentedTabs
        tabs={[
          { id: 'orders', label: 'Sales Orders', count: orders.length },
          { id: 'invoices', label: 'Sales Invoices', count: invoices.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'orders' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={orderSearch}
            onSearchChange={setOrderSearch}
            searchPlaceholder="Search order no or customer…"
            statusFilter={orderStatus}
            onStatusFilterChange={setOrderStatus}
            statusOptions={['Draft', 'Approved', 'Partially Invoiced', 'Invoiced', 'Closed', 'Cancelled']}
            resultCount={visibleOrders.length}
            totalCount={orders.length}
            onExportCsv={() => {
              exportToCsv(
                'SM_Traders_Sales_Orders.csv',
                ['Order No', 'Date', 'Customer', 'Expected Delivery', 'Grand Total', 'Status'],
                visibleOrders.map((o) => [
                  o.order_number,
                  o.order_date,
                  o.party_name || '',
                  o.expected_delivery_date,
                  o.grand_total,
                  o.status,
                ])
              );
              toast.success('CSV exported', `${visibleOrders.length} sales orders downloaded.`);
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh label="Order No" sortKey="order_number" activeSortKey={orderSortKey} sortDir={orderSortDir} onSort={toggleOrderSort} />
                  <SortableTh label="Date & Customer" sortKey="party_name" activeSortKey={orderSortKey} sortDir={orderSortDir} onSort={toggleOrderSort} />
                  <th className="py-2.5 px-4 text-left font-semibold whitespace-nowrap">Ordered / Invoiced</th>
                  <SortableTh label="Grand Total" sortKey="grand_total" activeSortKey={orderSortKey} sortDir={orderSortDir} onSort={toggleOrderSort} align="right" />
                  <SortableTh label="Status" sortKey="status" activeSortKey={orderSortKey} sortDir={orderSortDir} onSort={toggleOrderSort} />
                  <th className="py-2.5 px-4 text-right font-semibold whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-[var(--erp-ink-muted)]">
                      No sales orders match your current search or filter.
                    </td>
                  </tr>
                ) : (
                  visibleOrders.map((o) => {
                    const totalOrd = o.items.reduce((s, i) => s + i.ordered_quantity, 0);
                    const totalInv = o.items.reduce((s, i) => s + i.invoiced_quantity, 0);
                    const hasPending = totalOrd - totalInv > 0.0001 && o.status !== 'Cancelled' && o.status !== 'Closed';
                    return (
                      <tr key={o.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                        <td className="py-2.5 px-4 num text-xs font-semibold text-[var(--erp-ink)] whitespace-nowrap">
                          {o.order_number}
                        </td>
                        <td className="py-2.5 px-4">
                          <p className="text-xs font-semibold text-[var(--erp-ink)]">{o.party_name}</p>
                          <p className="text-xs text-[var(--erp-ink-muted)] num whitespace-nowrap">
                            Ordered {o.order_date} · Delivery {o.expected_delivery_date}
                          </p>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)] num whitespace-nowrap">
                          {totalInv} / {totalOrd} units ({o.items.length} lines)
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)] whitespace-nowrap">
                          {formatINR(o.grand_total)}
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusText status={o.status} />
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {hasPending && canWrite ? (
                            <button
                              type="button"
                              onClick={() => openConvertOrderToInvoice(o)}
                              className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer"
                            >
                              Convert to Invoice
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--erp-ink-muted)]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'invoices' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={invSearch}
            onSearchChange={setInvSearch}
            searchPlaceholder="Search invoice no, customer, or SO ref…"
            statusFilter={invStatus}
            onStatusFilterChange={setInvStatus}
            statusOptions={['Unpaid', 'Partial', 'Paid', 'Cancelled']}
            resultCount={visibleInvoices.length}
            totalCount={invoices.length}
            onExportCsv={() => {
              exportToCsv(
                'SM_Traders_Sales_Invoices.csv',
                ['Invoice No', 'Date', 'Due Date', 'Customer', 'Grand Total', 'Balance Due', 'Dispatch Status', 'Payment Status'],
                visibleInvoices.map((i) => [
                  i.invoice_number,
                  i.invoice_date,
                  i.due_date,
                  i.party_name || '',
                  i.grand_total,
                  i.balance_due,
                  i.dispatch_status,
                  i.status === 'Cancelled' ? 'Cancelled' : i.payment_status,
                ])
              );
              toast.success('CSV exported', `${visibleInvoices.length} sales invoices downloaded.`);
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh label="Invoice No" sortKey="invoice_number" activeSortKey={invSortKey} sortDir={invSortDir} onSort={toggleInvSort} />
                  <SortableTh label="Customer & Ref" sortKey="party_name" activeSortKey={invSortKey} sortDir={invSortDir} onSort={toggleInvSort} />
                  <SortableTh label="Grand Total" sortKey="grand_total" activeSortKey={invSortKey} sortDir={invSortDir} onSort={toggleInvSort} align="right" />
                  <SortableTh label="Balance Due" sortKey="balance_due" activeSortKey={invSortKey} sortDir={invSortDir} onSort={toggleInvSort} align="right" />
                  <th className="py-2.5 px-4 text-left font-semibold">Dispatch Fulfillment</th>
                  <SortableTh label="Payment" sortKey="payment_status" activeSortKey={invSortKey} sortDir={invSortDir} onSort={toggleInvSort} />
                  <th className="py-2.5 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-[var(--erp-ink-muted)]">
                      No invoices match your current search or filter.
                    </td>
                  </tr>
                ) : (
                  visibleInvoices.map((inv) => {
                    const totalQty = inv.items.reduce((s, i) => s + Number(i.quantity || 0), 0);
                    const dispQty = inv.items.reduce((s, i) => s + Number(i.dispatched_quantity || 0), 0);
                    const fulfillment = computeFulfillmentProgress(dispQty, totalQty);
                    return (
                      <tr key={inv.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => setInspectedInvoice(inv)}
                            className="num text-xs font-semibold erp-accent-text hover:underline cursor-pointer text-left"
                          >
                            {inv.invoice_number}
                          </button>
                          <p className="num text-xs text-[var(--erp-ink-muted)]">{inv.invoice_date}</p>
                        </td>
                        <td className="py-2.5 px-4">
                          <p className="text-xs font-semibold text-[var(--erp-ink)]">{inv.party_name}</p>
                          <p className="text-xs text-[var(--erp-ink-muted)]">
                            {inv.order_number ? `SO: ${inv.order_number}` : 'Direct Invoice'} ·{' '}
                            {inv.igst > 0 ? 'IGST' : 'CGST+SGST'}
                          </p>
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                          {formatINR(inv.grand_total)}
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink-secondary)]">
                          {formatINR(inv.balance_due)}
                        </td>
                        <td className="py-2.5 px-4">
                          {inv.status === 'Cancelled' ? (
                            <StatusText status="Cancelled" />
                          ) : (
                            <MicroProgressBar
                              metric={fulfillment}
                              detail={inv.dispatch_status}
                              widthClass="w-32"
                            />
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusText status={inv.status === 'Cancelled' ? 'Cancelled' : inv.payment_status} />
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setInspectedInvoice(inv)}
                              aria-label={`Inspect ${inv.invoice_number}`}
                              className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePrintInvoice(inv)}
                              aria-label={`Print ${inv.invoice_number}`}
                              className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {inv.status === 'Posted' && inv.dispatch_status !== 'Fully Dispatched' && (
                              <button
                                type="button"
                                onClick={onGoToDispatch}
                                className="inline-flex items-center gap-1 text-xs font-semibold erp-accent-text hover:underline cursor-pointer"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                Dispatch
                              </button>
                            )}
                            {inv.status === 'Posted' && inv.dispatch_status === 'Pending' && canCancel && (
                              <button
                                type="button"
                                onClick={() => handleCancelInvoice(inv)}
                                className={btnDanger}
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Sales Order / Invoice Modal */}
      <Modal
        open={modalMode !== null}
        wide
        title={
          modalMode === 'order'
            ? 'Create Sales Order'
            : sourceOrder
            ? `Generate Invoice from ${sourceOrder.order_number}`
            : 'Create Direct Sales Invoice'
        }
        subtitle={
          modalMode === 'invoice'
            ? 'Critical rule: Posting this invoice creates accounting receivable only and does NOT deduct inventory stock until separate dispatch is confirmed.'
            : 'Approve order lines and convert into one or more partial/full invoices.'
        }
        onClose={() => setModalMode(null)}
      >
        <form onSubmit={handleSubmitDoc} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Customer" id="sales-party" required error={formErrors.party_id}>
              <select
                id="sales-party"
                disabled={!!sourceOrder}
                value={partyId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPartyId(nextId);
                  const selectedParty = parties.find((p) => p.id === Number(nextId));
                  syncPartyAddresses(selectedParty, docDate);
                  if (selectedParty && modalMode === 'invoice') {
                    setDueDate(addDaysIso(docDate, selectedParty.credit_days ?? 30));
                  }
                  if (formErrors.party_id) setFormErrors((prev) => ({ ...prev, party_id: '' }));
                }}
                className={inputCls}
              >
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.party_code} · {p.name} ({p.state})
                  </option>
                ))}
              </select>
            </Field>
            <Field label={modalMode === 'order' ? 'Order Date' : 'Invoice Date'} id="sales-date" required error={formErrors.doc_date}>
              <input
                id="sales-date"
                type="date"
                value={docDate}
                onChange={(e) => {
                  setDocDate(e.target.value);
                  if (formErrors.doc_date) setFormErrors((prev) => ({ ...prev, doc_date: '' }));
                }}
                className={inputCls}
              />
            </Field>
            <Field label={modalMode === 'order' ? 'Expected Delivery' : 'Payment Due Date'} id="sales-due" required error={formErrors.due_date}>
              <input
                id="sales-due"
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  if (formErrors.due_date) setFormErrors((prev) => ({ ...prev, due_date: '' }));
                }}
                className={inputCls}
              />
            </Field>
          </div>

          {modalMode === 'invoice' && (
            <Field label="Document Format (A5 Print Template)">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setInvoiceType('GST_TAX_INVOICE')}
                  className={`px-3 py-2 rounded-md border text-xs font-semibold text-left transition-colors cursor-pointer ${
                    invoiceType === 'GST_TAX_INVOICE'
                      ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                      : 'erp-border erp-surface-subtle text-[var(--erp-ink-muted)]'
                  }`}
                >
                  GST Tax Invoice (INV-)
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceType('CASH_BILL')}
                  className={`px-3 py-2 rounded-md border text-xs font-semibold text-left transition-colors cursor-pointer ${
                    invoiceType === 'CASH_BILL'
                      ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                      : 'erp-border erp-surface-subtle text-[var(--erp-ink-muted)]'
                  }`}
                >
                  Cash Bill + UPI QR (CASH-)
                </button>
              </div>
            </Field>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Billing Address" id="sales-bill-addr">
              <input
                id="sales-bill-addr"
                value={billingAddress}
                onChange={(e) => {
                  const val = e.target.value;
                  setBillingAddress(val);
                  if (shippingSameAsBilling) setShippingAddress(val);
                }}
                placeholder="Billing address"
                className={inputCls}
              />
            </Field>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="sales-ship-addr" className="text-xs font-semibold text-[var(--erp-ink-secondary)]">
                  Shipping Address
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--erp-ink-muted)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={shippingSameAsBilling}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setShippingSameAsBilling(checked);
                      if (checked) setShippingAddress(billingAddress);
                    }}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  Same as billing address
                </label>
              </div>
              <input
                id="sales-ship-addr"
                disabled={shippingSameAsBilling}
                value={shippingSameAsBilling ? billingAddress : shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="Delivery / shipping address"
                className={`${inputCls} disabled:opacity-60 disabled:cursor-not-allowed`}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="border erp-border rounded-md overflow-hidden">
              <table className="w-full text-xs">
                <thead>
                  <tr className="erp-surface-subtle border-b erp-border text-[var(--erp-ink-muted)]">
                    <th className="py-2 px-3 text-left font-semibold">Product</th>
                    <th className="py-2 px-2 text-right font-semibold w-24">Qty</th>
                    <th className="py-2 px-2 text-right font-semibold w-28">Rate (₹)</th>
                    <th className="py-2 px-2 text-right font-semibold w-24">Disc (₹)</th>
                    <th className="py-2 px-2 text-right font-semibold w-20">GST %</th>
                    <th className="py-2 px-2 text-right font-semibold w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--erp-border)]/70">
                  {lines.map((line, idx) => (
                    <tr key={idx}>
                      <td className="p-2">
                        <select
                          aria-label={`Product row ${idx + 1}`}
                          disabled={!!line.sales_order_item_id}
                          value={line.product_id}
                          onChange={(e) => updateLine(idx, { product_id: Number(e.target.value) })}
                          className={inputCls}
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.product_code} · {p.product_name} (Stock: {p.current_stock ?? 0})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          aria-label={`Quantity row ${idx + 1}`}
                          min="0.01"
                          max={line.max_qty}
                          step="0.01"
                          value={line.quantity}
                          onChange={(e) => {
                            updateLine(idx, { quantity: Number(e.target.value) });
                            if (formErrors.items) setFormErrors((prev) => ({ ...prev, items: '' }));
                          }}
                          className={`${inputCls} text-right num`}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          aria-label={`Rate row ${idx + 1}`}
                          min="0"
                          step="0.01"
                          value={line.unit_price}
                          onChange={(e) => updateLine(idx, { unit_price: Number(e.target.value) })}
                          className={`${inputCls} text-right num`}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          aria-label={`Discount row ${idx + 1}`}
                          min="0"
                          step="0.01"
                          value={line.discount}
                          onChange={(e) => updateLine(idx, { discount: Number(e.target.value) })}
                          className={`${inputCls} text-right num`}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          aria-label={`GST row ${idx + 1}`}
                          min="0"
                          max="100"
                          value={line.tax_rate}
                          onChange={(e) => updateLine(idx, { tax_rate: Number(e.target.value) })}
                          className={`${inputCls} text-right num`}
                        />
                      </td>
                      <td className="p-2 text-right">
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                            aria-label={`Remove line ${idx + 1}`}
                            className="p-1 text-[var(--erp-ink-muted)] hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!sourceOrder && (
                <div className="px-3 py-2 erp-surface-subtle border-t erp-border">
                  <button
                    type="button"
                    onClick={addLine}
                    className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer"
                  >
                    + Add Product Line
                  </button>
                </div>
              )}
            </div>
            {formErrors.items && (
              <p role="alert" className="text-[11px] font-medium text-red-700 dark:text-red-400">
                {formErrors.items}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <Field label="Remarks / Notes" id="sales-notes">
              <textarea
                id="sales-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={inputCls}
              />
            </Field>
            {previewTotals && (
              <dl className="erp-surface-subtle border erp-border rounded-md p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <dt className="text-[var(--erp-ink-muted)]">Taxable Value</dt>
                  <dd className="num font-medium">{formatINR(previewTotals.taxableAmount)}</dd>
                </div>
                {isInterState ? (
                  <div className="flex justify-between">
                    <dt className="text-[var(--erp-ink-muted)]">IGST (Inter-State)</dt>
                    <dd className="num font-medium">{formatINR(previewTotals.igst)}</dd>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <dt className="text-[var(--erp-ink-muted)]">CGST</dt>
                      <dd className="num font-medium">{formatINR(previewTotals.cgst)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[var(--erp-ink-muted)]">SGST</dt>
                      <dd className="num font-medium">{formatINR(previewTotals.sgst)}</dd>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <dt className="text-[var(--erp-ink-muted)]">Round-off</dt>
                  <dd className="num font-medium">{formatINR(previewTotals.roundOff)}</dd>
                </div>
                <div className="flex justify-between pt-2 border-t erp-border text-sm font-bold text-[var(--erp-ink)]">
                  <dt>Grand Total</dt>
                  <dd className="num">{formatINR(previewTotals.grandTotal)}</dd>
                </div>
              </dl>
            )}
          </div>

          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setModalMode(null)} className={btnSecondary}>
              Cancel
            </button>
            {modalMode === 'invoice' && (
              <button type="button" onClick={() => void submitDoc(false)} className={btnSecondary}>
                Save Only
              </button>
            )}
            <button type="submit" className={btnPrimary}>
              {modalMode === 'order' ? 'Create Sales Order' : 'Save & Print / PDF'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Slide-Over Invoice Detail Drawer */}
      <SlideOverDrawer
        open={inspectedInvoice !== null}
        kicker={inspectedInvoice ? `${inspectedInvoice.invoice_number} · ${inspectedInvoice.invoice_date}` : undefined}
        title={inspectedInvoice?.party_name || 'Invoice Detail'}
        subtitle={
          inspectedInvoice
            ? `${inspectedInvoice.order_number ? `Converted from ${inspectedInvoice.order_number}` : 'Direct Tax Invoice'} · Due ${inspectedInvoice.due_date}`
            : undefined
        }
        onClose={() => setInspectedInvoice(null)}
        footer={
          inspectedInvoice ? (
            <>
              <button
                type="button"
                onClick={() => handlePrintInvoice(inspectedInvoice)}
                className={btnSecondary}
              >
                <Printer className="w-3.5 h-3.5" />
                Print Tax Invoice
              </button>
              {inspectedInvoice.status === 'Posted' && inspectedInvoice.dispatch_status !== 'Fully Dispatched' && (
                <button
                  type="button"
                  onClick={() => {
                    setInspectedInvoice(null);
                    onGoToDispatch();
                  }}
                  className={btnPrimary}
                >
                  <Truck className="w-3.5 h-3.5" />
                  Open Dispatch Queue
                </button>
              )}
            </>
          ) : null
        }
      >
        {inspectedInvoice && (() => {
          const totalQty = inspectedInvoice.items.reduce((s, i) => s + Number(i.quantity || 0), 0);
          const dispQty = inspectedInvoice.items.reduce((s, i) => s + Number(i.dispatched_quantity || 0), 0);
          const dispatchProgress = computeFulfillmentProgress(dispQty, totalQty);
          const paidAmount = Math.max(0, inspectedInvoice.grand_total - inspectedInvoice.balance_due);
          const paymentProgress = computeFulfillmentProgress(paidAmount, inspectedInvoice.grand_total);
          return (
            <>
              <WorkflowStepper
                steps={[
                  {
                    label: 'Sales Order',
                    caption: inspectedInvoice.order_number || 'Direct',
                    state: 'done',
                  },
                  {
                    label: 'Tax Invoice',
                    caption: inspectedInvoice.status,
                    state: inspectedInvoice.status === 'Cancelled' ? 'upcoming' : 'done',
                  },
                  {
                    label: 'Separate Dispatch',
                    caption: inspectedInvoice.dispatch_status,
                    state:
                      inspectedInvoice.dispatch_status === 'Fully Dispatched'
                        ? 'done'
                        : inspectedInvoice.status === 'Posted'
                        ? 'current'
                        : 'upcoming',
                  },
                ]}
              />

              <div className="grid grid-cols-2 gap-4 p-4 rounded-md border erp-border erp-surface-subtle">
                <MicroProgressBar
                  metric={dispatchProgress}
                  detail={`Dispatched (${dispQty}/${totalQty})`}
                  widthClass="w-full"
                />
                <MicroProgressBar
                  metric={paymentProgress}
                  detail={`Collected (${inspectedInvoice.payment_status})`}
                  widthClass="w-full"
                />
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold text-[var(--erp-ink)]">Line Items ({inspectedInvoice.items.length})</h3>
                <div className="border erp-border rounded-md overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                        <th className="py-2 px-3 text-left font-semibold">Item</th>
                        <th className="py-2 px-2 text-right font-semibold">Qty</th>
                        <th className="py-2 px-2 text-right font-semibold">Dispatched</th>
                        <th className="py-2 px-3 text-right font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--erp-border)]/70">
                      {inspectedInvoice.items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3">
                            <p className="font-semibold text-[var(--erp-ink)]">{it.product_name}</p>
                            <p className="text-[11px] text-[var(--erp-ink-muted)] num">
                              {it.product_code} · Rate {formatINR(it.unit_price)} · GST {it.tax_rate}%
                            </p>
                          </td>
                          <td className="py-2 px-2 text-right num whitespace-nowrap">
                            {it.quantity} {it.unit_name}
                          </td>
                          <td className="py-2 px-2 text-right num whitespace-nowrap">
                            {it.dispatched_quantity} {it.unit_name}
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
                  <dt className="text-[var(--erp-ink-muted)]">Taxable Amount</dt>
                  <dd className="num font-medium">{formatINR(inspectedInvoice.taxable_amount)}</dd>
                </div>
                {inspectedInvoice.igst > 0 ? (
                  <div className="flex justify-between">
                    <dt className="text-[var(--erp-ink-muted)]">IGST</dt>
                    <dd className="num font-medium">{formatINR(inspectedInvoice.igst)}</dd>
                  </div>
                ) : (
                  <div className="flex justify-between">
                    <dt className="text-[var(--erp-ink-muted)]">CGST + SGST</dt>
                    <dd className="num font-medium">
                      {formatINR(inspectedInvoice.cgst + inspectedInvoice.sgst)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t erp-border text-sm font-bold text-[var(--erp-ink)]">
                  <dt>Grand Total</dt>
                  <dd className="num">{formatINR(inspectedInvoice.grand_total)}</dd>
                </div>
                <div className="flex justify-between text-xs font-semibold">
                  <dt className="text-[var(--erp-ink-muted)]">Balance Receivable</dt>
                  <dd className="num erp-accent-text">{formatINR(inspectedInvoice.balance_due)}</dd>
                </div>
              </dl>
            </>
          );
        })()}
      </SlideOverDrawer>
    </div>
  );
}
