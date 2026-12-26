import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Edit2, IndianRupee, Printer, Send } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { formatINR } from '../shared/erpEngine';
import {
  sortAndFilterRows,
  validateReceiptDraft,
  type SortDirection,
  type ValidationErrors,
} from '../shared/erpAnalytics';
import type {
  CustomerReceipt,
  LookupItem,
  Party,
  PurchaseBill,
  SalesInvoice,
  SupplierPayment,
} from '../shared/types';
import type { QuickActionTrigger } from '../App';
import type { PrintDocumentPayload } from '../components/PrintModal';
import { useToast } from '../components/ToastProvider';
import {
  btnPrimary,
  btnSecondary,
  ErrorBanner,
  Field,
  inputCls,
  Modal,
  PageHeader,
  SegmentedTabs,
  SortableTh,
  TableToolbar,
} from '../components/ui/Primitives';

export function CollectionsView({
  initialTab = 'receipts',
  canWrite,
  onPrint,
  quickAction,
}: {
  initialTab?: string;
  canWrite: boolean;
  onPrint: (doc: PrintDocumentPayload) => void;
  quickAction?: QuickActionTrigger | null;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [receipts, setReceipts] = useState<CustomerReceipt[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [paymentModes, setPaymentModes] = useState<LookupItem[]>([]);
  const [error, setError] = useState('');

  // Smart table state
  const [rctSearch, setRctSearch] = useState('');
  const [rctSortKey, setRctSortKey] = useState('date');
  const [rctSortDir, setRctSortDir] = useState<SortDirection>('desc');
  const [paySearch, setPaySearch] = useState('');
  const [paySortKey, setPaySortKey] = useState('date');
  const [paySortDir, setPaySortDir] = useState<SortDirection>('desc');

  // Receipt Modal
  const [rctModal, setRctModal] = useState(false);
  const [rctPartyId, setRctPartyId] = useState('');
  const [rctDate, setRctDate] = useState('2026-11-29');
  const [rctAmount, setRctAmount] = useState('');
  const [rctMode, setRctMode] = useState('Bank Transfer (NEFT/RTGS)');
  const [rctRef, setRctRef] = useState('');
  const [rctCheque, setRctCheque] = useState('');
  const [rctRemarks, setRctRemarks] = useState('');
  const [rctAllocMap, setRctAllocMap] = useState<Record<number, string>>({});
  const [rctErrors, setRctErrors] = useState<ValidationErrors>({});

  // Supplier Payment Modal
  const [payModal, setPayModal] = useState(false);
  const [payPartyId, setPayPartyId] = useState('');
  const [payDate, setPayDate] = useState('2026-11-29');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('Bank Transfer (NEFT/RTGS)');
  const [payRef, setPayRef] = useState('');
  const [payRemarks, setPayRemarks] = useState('');
  const [payAllocMap, setPayAllocMap] = useState<Record<number, string>>({});
  const [payErrors, setPayErrors] = useState<ValidationErrors>({});

  // Edit Receipt / Payment Modal
  const [editTarget, setEditTarget] = useState<{
    kind: 'receipt' | 'payment';
    id: number;
    docNo: string;
    date: string;
    mode: string;
    ref: string;
    cheque: string;
    remarks: string;
  } | null>(null);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    try {
      const endpoint =
        editTarget.kind === 'receipt'
          ? `/customer-receipts/${editTarget.id}`
          : `/supplier-payments/${editTarget.id}`;
      await apiRequest(endpoint, {
        method: 'PUT',
        body: JSON.stringify(
          editTarget.kind === 'receipt'
            ? {
                receipt_date: editTarget.date,
                payment_mode: editTarget.mode,
                reference_number: editTarget.ref,
                cheque_details: editTarget.cheque,
                remarks: editTarget.remarks,
              }
            : {
                payment_date: editTarget.date,
                payment_mode: editTarget.mode,
                reference_number: editTarget.ref,
                remarks: editTarget.remarks,
              }
        ),
      });
      toast.success('Updated', `${editTarget.docNo} details updated.`);
      setEditTarget(null);
      await loadAll();
    } catch (err) {
      toast.error('Update failed', (err as Error).message);
    }
  };

  const lastActionTsRef = useRef<number>(0);

  const loadAll = async () => {
    setError('');
    try {
      const [rc, py, pt, inv, bl, lk] = await Promise.all([
        apiRequest<CustomerReceipt[]>('/customer-receipts'),
        apiRequest<SupplierPayment[]>('/supplier-payments'),
        apiRequest<Party[]>('/parties'),
        apiRequest<SalesInvoice[]>('/sales-invoices'),
        apiRequest<PurchaseBill[]>('/purchase-bills'),
        apiRequest<{ payment_modes: LookupItem[] }>('/lookups'),
      ]);
      setReceipts(rc);
      setPayments(py);
      setParties(pt);
      setInvoices(inv);
      setBills(bl);
      setPaymentModes(lk.payment_modes);
      const customers = pt.filter((p) => p.party_type === 'Customer' || p.party_type === 'Both');
      const suppliers = pt.filter((p) => p.party_type === 'Supplier' || p.party_type === 'Both');
      if (!rctPartyId && customers[0]) setRctPartyId(String(customers[0].id));
      if (!payPartyId && suppliers[0]) setPayPartyId(String(suppliers[0].id));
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
    if (!quickAction || quickAction.type !== 'new-receipt' || !canWrite) return;
    if (lastActionTsRef.current === quickAction.ts) return;
    lastActionTsRef.current = quickAction.ts;
    setTab('receipts');
    setRctAllocMap({});
    setRctErrors({});
    if (quickAction.partyId) {
      setRctPartyId(String(quickAction.partyId));
    }
    setRctModal(true);
  }, [quickAction, canWrite]);

  const customers = parties.filter((p) => p.party_type === 'Customer' || p.party_type === 'Both');
  const suppliers = parties.filter((p) => p.party_type === 'Supplier' || p.party_type === 'Both');

  const openInvoicesForParty = invoices.filter(
    (i) => i.party_id === Number(rctPartyId) && i.status === 'Posted' && i.balance_due > 0
  );
  const openBillsForParty = bills.filter(
    (b) => b.party_id === Number(payPartyId) && b.status === 'Posted' && b.balance_due > 0
  );

  const rctAllocTotal = useMemo(
    () => Object.values(rctAllocMap).reduce((s, v) => s + Number(v || 0), 0),
    [rctAllocMap]
  );
  const payAllocTotal = useMemo(
    () => Object.values(payAllocMap).reduce((s, v) => s + Number(v || 0), 0),
    [payAllocMap]
  );

  const visibleReceipts = useMemo(
    () =>
      sortAndFilterRows(receipts, {
        search: rctSearch,
        searchFields: [(r) => r.receipt_number, (r) => r.party_name, (r) => r.payment_mode, (r) => r.reference_number],
        sortKey: rctSortKey,
        sortDir: rctSortDir,
        sortAccessors: {
          number: (r) => r.receipt_number,
          date: (r) => r.receipt_date,
          party: (r) => r.party_name,
          amount: (r) => r.amount,
          unallocated: (r) => r.unallocated_amount,
        },
      }),
    [receipts, rctSearch, rctSortKey, rctSortDir]
  );

  const visiblePayments = useMemo(
    () =>
      sortAndFilterRows(payments, {
        search: paySearch,
        searchFields: [(p) => p.payment_number, (p) => p.party_name, (p) => p.payment_mode, (p) => p.reference_number],
        sortKey: paySortKey,
        sortDir: paySortDir,
        sortAccessors: {
          number: (p) => p.payment_number,
          date: (p) => p.payment_date,
          party: (p) => p.party_name,
          amount: (p) => p.amount,
          unallocated: (p) => p.unallocated_amount,
        },
      }),
    [payments, paySearch, paySortKey, paySortDir]
  );

  const toggleRctSort = (key: string) => {
    if (rctSortKey === key) setRctSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setRctSortKey(key);
      setRctSortDir('asc');
    }
  };

  const togglePaySort = (key: string) => {
    if (paySortKey === key) setPaySortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setPaySortKey(key);
      setPaySortDir('asc');
    }
  };

  const handleExportReceiptsCsv = () => {
    exportToCsv(
      'customer-receipts.csv',
      ['Receipt No', 'Date', 'Customer', 'Mode', 'Reference', 'Received', 'Unallocated'],
      visibleReceipts.map((r) => [
        r.receipt_number,
        r.receipt_date,
        r.party_name,
        r.payment_mode,
        r.reference_number || '',
        r.amount,
        r.unallocated_amount,
      ])
    );
    toast.success('Receipts exported', `${visibleReceipts.length} customer receipts saved to CSV.`);
  };

  const handleExportPaymentsCsv = () => {
    exportToCsv(
      'supplier-payments.csv',
      ['Voucher No', 'Date', 'Supplier', 'Mode', 'Reference', 'Paid Amount', 'Unallocated'],
      visiblePayments.map((p) => [
        p.payment_number,
        p.payment_date,
        p.party_name,
        p.payment_mode,
        p.reference_number || '',
        p.amount,
        p.unallocated_amount,
      ])
    );
    toast.success('Payments exported', `${visiblePayments.length} supplier payments saved to CSV.`);
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs = validateReceiptDraft({
      party_id: rctPartyId,
      amount: rctAmount,
      date: rctDate,
      allocationsTotal: rctAllocTotal,
    });
    setRctErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      const allocations = Object.entries(rctAllocMap)
        .map(([invId, amt]) => ({ invoice_id: Number(invId), allocated_amount: Number(amt || 0) }))
        .filter((a) => a.allocated_amount > 0);
      const res = await apiRequest<{ receipt_number: string }>('/customer-receipts', {
        method: 'POST',
        body: JSON.stringify({
          party_id: Number(rctPartyId),
          receipt_date: rctDate,
          amount: Number(rctAmount),
          payment_mode: rctMode,
          reference_number: rctRef,
          cheque_details: rctCheque,
          remarks: rctRemarks,
          allocations,
        }),
      });
      setRctModal(false);
      setRctAmount('');
      setRctRef('');
      setRctAllocMap({});
      setRctErrors({});
      toast.success(
        `Receipt ${res.receipt_number} posted`,
        'Posted to Cash/Bank and Accounts Receivable.'
      );
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not record receipt', (err as Error).message);
    }
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs = validateReceiptDraft({
      party_id: payPartyId,
      amount: payAmount,
      date: payDate,
      allocationsTotal: payAllocTotal,
    });
    setPayErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      const allocations = Object.entries(payAllocMap)
        .map(([billId, amt]) => ({ purchase_bill_id: Number(billId), allocated_amount: Number(amt || 0) }))
        .filter((a) => a.allocated_amount > 0);
      const res = await apiRequest<{ payment_number: string }>('/supplier-payments', {
        method: 'POST',
        body: JSON.stringify({
          party_id: Number(payPartyId),
          payment_date: payDate,
          amount: Number(payAmount),
          payment_mode: payMode,
          reference_number: payRef,
          remarks: payRemarks,
          allocations,
        }),
      });
      setPayModal(false);
      setPayAmount('');
      setPayRef('');
      setPayAllocMap({});
      setPayErrors({});
      toast.success(
        `Payment ${res.payment_number} posted`,
        'Posted to Cash/Bank and Accounts Payable.'
      );
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not record payment', (err as Error).message);
    }
  };

  const handlePrintReceipt = (r: CustomerReceipt) => {
    onPrint({
      type: 'receipt',
      title: 'PAYMENT RECEIPT',
      docNumber: r.receipt_number,
      date: r.receipt_date,
      partyName: r.party_name,
      meta: [
        { label: 'Payment Mode', value: r.payment_mode },
        { label: 'Bank / UPI Ref', value: r.reference_number || '—' },
        { label: 'Cheque Details', value: r.cheque_details || '—' },
        { label: 'Unallocated Advance', value: formatINR(r.unallocated_amount) },
      ],
      columns: ['Ref Type', 'Document Number', 'Allocated Amount'],
      rows:
        r.allocations.length > 0
          ? r.allocations.map((a) => ['Sales Invoice', a.invoice_number, a.allocated_amount])
          : [['Customer Advance', 'Unallocated Credit', r.amount]],
      totals: [{ label: 'Total Amount Received', value: formatINR(r.amount), bold: true }],
      footerNote: r.remarks || 'Thank you for your payment. Subject to realization in case of cheque.',
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Collections & Payments"
        subtitle="Record customer collections with multi-invoice allocation, advances, and supplier payment vouchers."
        actions={
          canWrite ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setRctAllocMap({});
                  setRctErrors({});
                  setRctModal(true);
                }}
                className={btnPrimary}
              >
                <IndianRupee className="w-4 h-4" />
                Record Customer Receipt
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayAllocMap({});
                  setPayErrors({});
                  setPayModal(true);
                }}
                className={btnSecondary}
              >
                <Send className="w-4 h-4" />
                Record Supplier Payment
              </button>
            </>
          ) : null
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <SegmentedTabs
        tabs={[
          { id: 'receipts', label: 'Customer Receipts', count: receipts.length },
          { id: 'payments', label: 'Supplier Payments', count: payments.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'receipts' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={rctSearch}
            onSearchChange={setRctSearch}
            searchPlaceholder="Search receipt no, customer, mode, UTR…"
            resultCount={visibleReceipts.length}
            totalCount={receipts.length}
            onExportCsv={handleExportReceiptsCsv}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh
                    label="Receipt No"
                    sortKey="date"
                    activeSortKey={rctSortKey}
                    sortDir={rctSortDir}
                    onSort={toggleRctSort}
                  />
                  <SortableTh
                    label="Customer & Mode"
                    sortKey="party"
                    activeSortKey={rctSortKey}
                    sortDir={rctSortDir}
                    onSort={toggleRctSort}
                  />
                  <th className="py-2.5 px-4 text-left font-semibold">Invoice Allocations</th>
                  <SortableTh
                    label="Received"
                    sortKey="amount"
                    activeSortKey={rctSortKey}
                    sortDir={rctSortDir}
                    onSort={toggleRctSort}
                    align="right"
                  />
                  <SortableTh
                    label="Unallocated"
                    sortKey="unallocated"
                    activeSortKey={rctSortKey}
                    sortDir={rctSortDir}
                    onSort={toggleRctSort}
                    align="right"
                  />
                  <th className="py-2.5 px-4 text-right font-semibold">Print</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleReceipts.map((r) => (
                  <tr key={r.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                    <td className="py-2.5 px-4">
                      <p className="num text-xs font-semibold text-[var(--erp-ink)]">{r.receipt_number}</p>
                      <p className="num text-xs text-[var(--erp-ink-muted)]">{r.receipt_date}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="text-xs font-semibold text-[var(--erp-ink)]">{r.party_name}</p>
                      <p className="text-xs text-[var(--erp-ink-muted)]">
                        {r.payment_mode} {r.reference_number ? `· ${r.reference_number}` : ''}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)] num">
                      {r.allocations.length > 0
                        ? r.allocations.map((a) => `${a.invoice_number} (${formatINR(a.allocated_amount)})`).join(', ')
                        : 'Advance (Unallocated)'}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatINR(r.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs text-[var(--erp-ink-muted)]">
                      {formatINR(r.unallocated_amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditTarget({
                                kind: 'receipt',
                                id: r.id,
                                docNo: r.receipt_number,
                                date: r.receipt_date,
                                mode: r.payment_mode,
                                ref: r.reference_number || '',
                                cheque: r.cheque_details || '',
                                remarks: r.remarks || '',
                              })
                            }
                            title="Edit receipt"
                            aria-label={`Edit ${r.receipt_number}`}
                            className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePrintReceipt(r)}
                          aria-label={`Print ${r.receipt_number}`}
                          className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={paySearch}
            onSearchChange={setPaySearch}
            searchPlaceholder="Search voucher no, supplier, mode, UTR…"
            resultCount={visiblePayments.length}
            totalCount={payments.length}
            onExportCsv={handleExportPaymentsCsv}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh
                    label="Voucher No"
                    sortKey="date"
                    activeSortKey={paySortKey}
                    sortDir={paySortDir}
                    onSort={togglePaySort}
                  />
                  <SortableTh
                    label="Supplier & Mode"
                    sortKey="party"
                    activeSortKey={paySortKey}
                    sortDir={paySortDir}
                    onSort={togglePaySort}
                  />
                  <th className="py-2.5 px-4 text-left font-semibold">Bill Allocations</th>
                  <SortableTh
                    label="Paid Amount"
                    sortKey="amount"
                    activeSortKey={paySortKey}
                    sortDir={paySortDir}
                    onSort={togglePaySort}
                    align="right"
                  />
                  <SortableTh
                    label="Unallocated"
                    sortKey="unallocated"
                    activeSortKey={paySortKey}
                    sortDir={paySortDir}
                    onSort={togglePaySort}
                    align="right"
                  />
                  <th className="py-2.5 px-4 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visiblePayments.map((p) => (
                  <tr key={p.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                    <td className="py-2.5 px-4">
                      <p className="num text-xs font-semibold text-[var(--erp-ink)]">{p.payment_number}</p>
                      <p className="num text-xs text-[var(--erp-ink-muted)]">{p.payment_date}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="text-xs font-semibold text-[var(--erp-ink)]">{p.party_name}</p>
                      <p className="text-xs text-[var(--erp-ink-muted)]">
                        {p.payment_mode} {p.reference_number ? `· ${p.reference_number}` : ''}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)] num">
                      {p.allocations.length > 0
                        ? p.allocations.map((a) => `${a.bill_number} (${formatINR(a.allocated_amount)})`).join(', ')
                        : 'Supplier Advance'}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                      {formatINR(p.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs text-[var(--erp-ink-muted)]">
                      {formatINR(p.unallocated_amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditTarget({
                              kind: 'payment',
                              id: p.id,
                              docNo: p.payment_number,
                              date: p.payment_date,
                              mode: p.payment_mode,
                              ref: p.reference_number || '',
                              cheque: '',
                              remarks: p.remarks || '',
                            })
                          }
                          title="Edit payment"
                          aria-label={`Edit ${p.payment_number}`}
                          className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Customer Receipt Modal */}
      <Modal
        open={rctModal}
        wide
        title="Record Customer Collection"
        subtitle="Allocate a single receipt across one or multiple pending invoices, or retain as unallocated customer advance."
        onClose={() => setRctModal(false)}
      >
        <form onSubmit={handleSaveReceipt} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Customer" id="rct-party" required error={rctErrors.party_id}>
              <select
                id="rct-party"
                value={rctPartyId}
                onChange={(e) => {
                  setRctPartyId(e.target.value);
                  setRctAllocMap({});
                  if (rctErrors.party_id) setRctErrors({ ...rctErrors, party_id: '' });
                }}
                className={inputCls}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.party_code} · {c.name} (Due: {formatINR(c.outstanding_receivable ?? 0)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Receipt Date" id="rct-date" required error={rctErrors.date}>
              <input
                id="rct-date"
                type="date"
                value={rctDate}
                onChange={(e) => {
                  setRctDate(e.target.value);
                  if (rctErrors.date) setRctErrors({ ...rctErrors, date: '' });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Received Amount (₹)" id="rct-amt" required error={rctErrors.amount}>
              <input
                id="rct-amt"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={rctAmount}
                onChange={(e) => {
                  setRctAmount(e.target.value);
                  if (rctErrors.amount || rctErrors.allocations) {
                    setRctErrors({ ...rctErrors, amount: '', allocations: '' });
                  }
                }}
                className={`${inputCls} num`}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Payment Mode" id="rct-mode" required>
              <select id="rct-mode" value={rctMode} onChange={(e) => setRctMode(e.target.value)} className={inputCls}>
                {paymentModes.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Bank / UPI Reference" id="rct-ref">
              <input id="rct-ref" placeholder="UTR / UPI Ref" value={rctRef} onChange={(e) => setRctRef(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Cheque Details (if any)" id="rct-chq">
              <input id="rct-chq" placeholder="Cheque No & Bank" value={rctCheque} onChange={(e) => setRctCheque(e.target.value)} className={inputCls} />
            </Field>
          </div>

          <div className="border erp-border rounded-md overflow-hidden">
            <div className="px-3 py-2 erp-surface-subtle border-b erp-border flex items-center justify-between gap-2 text-xs font-semibold text-[var(--erp-ink-secondary)]">
              <span>Allocate to Pending Invoices (leave blank for advance)</span>
              <div className="flex items-center gap-3">
                {openInvoicesForParty.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      let rem = Number(rctAmount || 0);
                      if (rem <= 0) {
                        rem = openInvoicesForParty.reduce((s, inv) => s + Number(inv.balance_due), 0);
                        setRctAmount(rem.toFixed(2));
                      }
                      const nextMap: Record<number, string> = {};
                      const sorted = [...openInvoicesForParty].sort((a, b) => a.invoice_date.localeCompare(b.invoice_date));
                      for (const inv of sorted) {
                        if (rem <= 0) break;
                        const take = Math.min(rem, Number(inv.balance_due));
                        if (take > 0) {
                          nextMap[inv.id] = take.toFixed(2);
                          rem = Number((rem - take).toFixed(2));
                        }
                      }
                      setRctAllocMap(nextMap);
                    }}
                    className="text-[11px] font-semibold erp-accent-text hover:underline cursor-pointer"
                  >
                    Auto-Match Oldest Bills
                  </button>
                )}
                <span className="num text-[11px] text-[var(--erp-ink-muted)]">
                  Allocated: {formatINR(rctAllocTotal)}
                </span>
              </div>
            </div>
            {rctErrors.allocations && (
              <p role="alert" className="px-3 py-1.5 text-[11px] font-medium text-red-700 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30 border-b erp-border">
                {rctErrors.allocations}
              </p>
            )}
            {openInvoicesForParty.length === 0 ? (
              <p className="p-3 text-xs text-[var(--erp-ink-muted)]">No unpaid invoices for this customer. Receipt will be saved as an unallocated advance.</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <th className="py-2 px-3 text-left font-semibold">Invoice</th>
                    <th className="py-2 px-3 text-right font-semibold">Grand Total</th>
                    <th className="py-2 px-3 text-right font-semibold">Balance Due</th>
                    <th className="py-2 px-3 text-right font-semibold w-40">Allocate (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {openInvoicesForParty.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2 px-3 num font-medium">
                        {inv.invoice_number} ({inv.invoice_date})
                      </td>
                      <td className="py-2 px-3 text-right num">{formatINR(inv.grand_total)}</td>
                      <td className="py-2 px-3 text-right num font-semibold text-amber-700 dark:text-amber-400">{formatINR(inv.balance_due)}</td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          aria-label={`Allocate to ${inv.invoice_number}`}
                          min="0"
                          max={inv.balance_due}
                          step="0.01"
                          placeholder="0.00"
                          value={rctAllocMap[inv.id] || ''}
                          onChange={(e) => setRctAllocMap({ ...rctAllocMap, [inv.id]: e.target.value })}
                          className={`${inputCls} text-right num`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <Field label="Remarks" id="rct-rem">
            <input id="rct-rem" value={rctRemarks} onChange={(e) => setRctRemarks(e.target.value)} className={inputCls} />
          </Field>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
            <button type="button" onClick={() => setRctModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Post Receipt
            </button>
          </div>
        </form>
      </Modal>

      {/* Supplier Payment Modal */}
      <Modal open={payModal} wide title="Record Supplier Payment" onClose={() => setPayModal(false)}>
        <form onSubmit={handleSavePayment} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Supplier" id="pay-party" required error={payErrors.party_id}>
              <select
                id="pay-party"
                value={payPartyId}
                onChange={(e) => {
                  setPayPartyId(e.target.value);
                  setPayAllocMap({});
                  if (payErrors.party_id) setPayErrors({ ...payErrors, party_id: '' });
                }}
                className={inputCls}
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.party_code} · {s.name} (Payable: {formatINR(s.outstanding_payable ?? 0)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Payment Date" id="pay-date" required error={payErrors.date}>
              <input
                id="pay-date"
                type="date"
                value={payDate}
                onChange={(e) => {
                  setPayDate(e.target.value);
                  if (payErrors.date) setPayErrors({ ...payErrors, date: '' });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Amount Paid (₹)" id="pay-amt" required error={payErrors.amount}>
              <input
                id="pay-amt"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={payAmount}
                onChange={(e) => {
                  setPayAmount(e.target.value);
                  if (payErrors.amount || payErrors.allocations) {
                    setPayErrors({ ...payErrors, amount: '', allocations: '' });
                  }
                }}
                className={`${inputCls} num`}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment Mode" id="pay-mode" required>
              <select id="pay-mode" value={payMode} onChange={(e) => setPayMode(e.target.value)} className={inputCls}>
                {paymentModes.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Bank / UPI Reference" id="pay-ref">
              <input id="pay-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} className={inputCls} />
            </Field>
          </div>

          <div className="border erp-border rounded-md overflow-hidden">
            <div className="px-3 py-2 erp-surface-subtle border-b erp-border flex items-center justify-between gap-2 text-xs font-semibold text-[var(--erp-ink-secondary)]">
              <span>Allocate to Pending Purchase Bills</span>
              <span className="num text-[11px] text-[var(--erp-ink-muted)]">
                Allocated: {formatINR(payAllocTotal)}
              </span>
            </div>
            {payErrors.allocations && (
              <p role="alert" className="px-3 py-1.5 text-[11px] font-medium text-red-700 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30 border-b erp-border">
                {payErrors.allocations}
              </p>
            )}
            {openBillsForParty.length === 0 ? (
              <p className="p-3 text-xs text-[var(--erp-ink-muted)]">No pending bills for this supplier. Payment will be recorded as supplier advance.</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <th className="py-2 px-3 text-left font-semibold">Bill No</th>
                    <th className="py-2 px-3 text-right font-semibold">Grand Total</th>
                    <th className="py-2 px-3 text-right font-semibold">Balance Due</th>
                    <th className="py-2 px-3 text-right font-semibold w-40">Allocate (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {openBillsForParty.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 px-3 num font-medium">{b.bill_number}</td>
                      <td className="py-2 px-3 text-right num">{formatINR(b.grand_total)}</td>
                      <td className="py-2 px-3 text-right num font-semibold text-amber-700 dark:text-amber-400">{formatINR(b.balance_due)}</td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          aria-label={`Allocate to ${b.bill_number}`}
                          min="0"
                          max={b.balance_due}
                          step="0.01"
                          placeholder="0.00"
                          value={payAllocMap[b.id] || ''}
                          onChange={(e) => setPayAllocMap({ ...payAllocMap, [b.id]: e.target.value })}
                          className={`${inputCls} text-right num`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <Field label="Remarks" id="pay-rem">
            <input id="pay-rem" value={payRemarks} onChange={(e) => setPayRemarks(e.target.value)} className={inputCls} />
          </Field>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
            <button type="button" onClick={() => setPayModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Post Supplier Payment
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Receipt / Payment Modal */}
      <Modal
        open={editTarget !== null}
        title={editTarget ? `Edit ${editTarget.docNo}` : 'Edit Transaction'}
        subtitle="Update date, payment mode, reference / UTR, or remarks."
        onClose={() => setEditTarget(null)}
      >
        {editTarget && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Date" id="edit-col-date" required>
                <input
                  id="edit-col-date"
                  type="date"
                  value={editTarget.date}
                  onChange={(e) => setEditTarget({ ...editTarget, date: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Payment Mode" id="edit-col-mode" required>
                <select
                  id="edit-col-mode"
                  value={editTarget.mode}
                  onChange={(e) => setEditTarget({ ...editTarget, mode: e.target.value })}
                  className={inputCls}
                >
                  {paymentModes.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Bank / UPI Reference" id="edit-col-ref">
              <input
                id="edit-col-ref"
                value={editTarget.ref}
                onChange={(e) => setEditTarget({ ...editTarget, ref: e.target.value })}
                className={inputCls}
              />
            </Field>
            {editTarget.kind === 'receipt' && (
              <Field label="Cheque Details" id="edit-col-chq">
                <input
                  id="edit-col-chq"
                  value={editTarget.cheque}
                  onChange={(e) => setEditTarget({ ...editTarget, cheque: e.target.value })}
                  className={inputCls}
                />
              </Field>
            )}
            <Field label="Remarks" id="edit-col-rem">
              <input
                id="edit-col-rem"
                value={editTarget.remarks}
                onChange={(e) => setEditTarget({ ...editTarget, remarks: e.target.value })}
                className={inputCls}
              />
            </Field>
            <div className="pt-3 border-t erp-border flex justify-end gap-2">
              <button type="button" onClick={() => setEditTarget(null)} className={btnSecondary}>
                Cancel
              </button>
              <button type="submit" className={btnPrimary}>
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
