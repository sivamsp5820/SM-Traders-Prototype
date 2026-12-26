import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Printer } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { formatINR } from '../shared/erpEngine';
import type { AgingSummary, DispatchRecord, SalesInvoice } from '../shared/types';
import type { QuickActionTrigger } from '../App';
import type { PrintDocumentPayload } from '../components/PrintModal';
import { useToast } from '../components/ToastProvider';
import {
  AgingBreakdownCard,
  btnPrimary,
  btnSecondary,
  ErrorBanner,
  PageHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/Primitives';

interface BookDebitRow {
  party_id: number;
  party_code: string;
  party_name: string;
  mobile: string;
  city: string;
  opening_debit: number;
  invoice_total: number;
  debit_adjustments: number;
  credit_adjustments: number;
  collections: number;
  closing_balance: number;
  transactions: Array<{ date: string; ref: string; type: string; debit: number; credit: number }>;
}

interface StockStatementRow {
  id: number;
  product_code: string;
  product_name: string;
  product_type: string;
  category_name: string;
  unit_name: string;
  purchase_price: number;
  opening_qty: number;
  inward_qty: number;
  sub_total_qty?: number;
  outward_qty: number;
  closing_qty: number;
  ledger_qty: number;
  reconciled: boolean;
  valuation: number;
}

interface BookDebtRegisterRow {
  id: number;
  invoice_number: string;
  invoice_date: string;
  grand_total: number;
  party_id: number;
  party_name: string;
  place: string;
  region: string;
  credit_amount: number;
  credit_date: string | null;
  balance_os: number;
  age_days: number;
  status: string;
}

export function ReportsView({
  initialTab = 'book-debit',
  onPrint,
  onQuickAction,
}: {
  initialTab?: string;
  onPrint: (doc: PrintDocumentPayload) => void;
  onQuickAction?: (type: QuickActionTrigger['type'], opts?: { partyId?: number; refNumber?: string }) => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2026-11-30');
  const [bookDebitRows, setBookDebitRows] = useState<BookDebitRow[]>([]);
  const [aging, setAging] = useState<AgingSummary | null>(null);
  const [expandedParty, setExpandedParty] = useState<number | null>(null);
  const [stockStmt, setStockStmt] = useState<{
    allReconciled: boolean;
    totalValuation: number;
    rows: StockStatementRow[];
  } | null>(null);
  const [salesReg, setSalesReg] = useState<SalesInvoice[]>([]);
  const [dispatchReg, setDispatchReg] = useState<DispatchRecord[]>([]);
  const [bookDebtReg, setBookDebtReg] = useState<{
    asOf: string;
    totalBillAmount: number;
    totalCreditAmount: number;
    totalOutstanding: number;
    rows: BookDebtRegisterRow[];
  } | null>(null);
  const [regionFilter, setRegionFilter] = useState('All');
  const [error, setError] = useState('');

  const loadAll = async () => {
    setError('');
    try {
      const [bd, ag, ss, sr, dr, bdr] = await Promise.all([
        apiRequest<{ rows: BookDebitRow[] }>(
          `/reports/book-debit-statement?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`
        ),
        apiRequest<AgingSummary>(`/reports/aging?as_of=${encodeURIComponent(toDate)}`),
        apiRequest<{ allReconciled: boolean; totalValuation: number; rows: StockStatementRow[] }>('/reports/stock-statement'),
        apiRequest<SalesInvoice[]>('/sales-invoices'),
        apiRequest<DispatchRecord[]>('/dispatches'),
        apiRequest<{
          asOf: string;
          totalBillAmount: number;
          totalCreditAmount: number;
          totalOutstanding: number;
          rows: BookDebtRegisterRow[];
        }>(`/reports/book-debt-register?as_of=${encodeURIComponent(toDate)}`),
      ]);
      setBookDebitRows(bd.rows);
      setAging(ag);
      setStockStmt(ss);
      setSalesReg(sr);
      setDispatchReg(dr);
      setBookDebtReg(bdr);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void loadAll();
  }, [fromDate, toDate]);

  const handlePrintBookDebit = () => {
    const totalClosing = bookDebitRows.reduce((s, r) => s + r.closing_balance, 0);
    onPrint({
      type: 'book_debit',
      title: 'BOOK DEBIT STATEMENT',
      docNumber: `BDS-${fromDate.slice(0, 7)}`,
      date: toDate,
      meta: [
        { label: 'Statement Period', value: `${fromDate} to ${toDate}` },
        { label: 'Parties Listed', value: String(bookDebitRows.length) },
      ],
      columns: ['Party Code', 'Party Name', 'Opening Dr', 'Invoices', 'Dr/Cr Adj', 'Collections', 'Closing Bal'],
      rows: bookDebitRows.map((r) => [
        r.party_code,
        r.party_name,
        r.opening_debit,
        r.invoice_total,
        r.debit_adjustments - r.credit_adjustments,
        r.collections,
        r.closing_balance,
      ]),
      totals: [{ label: 'Total Closing Book Debit', value: formatINR(totalClosing), bold: true }],
      footerNote: 'Reconciled strictly from posted Sales Invoices, Credit/Debit adjustments, and Customer Collections.',
    });
  };

  const handlePrintBookDebtRegister = () => {
    if (!bookDebtReg) return;
    const filtered = bookDebtReg.rows.filter((r) => regionFilter === 'All' || r.region === regionFilter);
    const totalBill = filtered.reduce((s, r) => s + r.grand_total, 0);
    const totalCred = filtered.reduce((s, r) => s + r.credit_amount, 0);
    const totalBal = filtered.reduce((s, r) => s + r.balance_os, 0);
    onPrint({
      type: 'book_debit',
      title: `BOOK DEBT STATEMENT AS ON ${bookDebtReg.asOf}`,
      docNumber: `BD-${bookDebtReg.asOf}`,
      date: bookDebtReg.asOf,
      meta: [
        { label: 'Account Number', value: '561505080000004' },
        { label: 'Region Filter', value: regionFilter },
        { label: 'Bills Listed', value: String(filtered.length) },
      ],
      columns: ['Party Name', 'Place', 'Region', 'Bill Amount', 'Bill Date', 'Recd Amount', 'Balance', 'Age of BD'],
      rows: filtered.map((r) => [
        r.party_name,
        r.place || '—',
        r.region || '—',
        r.grand_total.toFixed(2),
        r.invoice_date,
        r.credit_amount > 0 ? r.credit_amount.toFixed(2) : '0.00',
        r.balance_os.toFixed(2),
        `${r.age_days}`,
      ]),
      totals: [
        { label: 'Total Bill Amount', value: formatINR(totalBill) },
        { label: 'Total Received', value: formatINR(totalCred) },
        { label: 'Total Balance O/S', value: formatINR(totalBal), bold: true },
      ],
      footerNote: 'M/s. SM Traders · Manufacturer of Asafoetida · Book Debt Statement',
    });
  };

  const handlePrintStockStmt = () => {
    if (!stockStmt) return;
    onPrint({
      type: 'stock_statement',
      title: 'STOCK STATEMENT (LEDGER RECONCILED)',
      docNumber: 'STK-2627',
      date: toDate,
      meta: [
        { label: 'Ledger Status', value: stockStmt.allReconciled ? '100% Reconciled' : 'Variance Detected' },
        { label: 'Total SKUs', value: String(stockStmt.rows.length) },
      ],
      columns: ['SKU', 'Product Name', 'Type', 'Opening', 'Inward', 'Outward', 'Closing', 'Valuation'],
      rows: stockStmt.rows.map((r) => [
        r.product_code,
        r.product_name,
        r.product_type,
        `${r.opening_qty} ${r.unit_name}`,
        `+${r.inward_qty}`,
        `-${r.outward_qty}`,
        `${r.closing_qty} ${r.unit_name}`,
        r.valuation,
      ]),
      totals: [{ label: 'Total Stock Valuation', value: formatINR(stockStmt.totalValuation), bold: true }],
      footerNote: 'Derived from Opening Stock + Receipts + Production Receipts - Dispatches - Material Issues.',
    });
  };

  const handleExportCsv = () => {
    if (tab === 'book-debit') {
      exportToCsv(
        'SM_Traders_Book_Debit_Statement.csv',
        ['Party Code', 'Party Name', 'Opening Debit', 'Invoices', 'Debit Adj', 'Credit Adj', 'Collections', 'Closing Balance'],
        bookDebitRows.map((r) => [
          r.party_code,
          r.party_name,
          r.opening_debit,
          r.invoice_total,
          r.debit_adjustments,
          r.credit_adjustments,
          r.collections,
          r.closing_balance,
        ])
      );
      toast.success('CSV exported', `${bookDebitRows.length} Book Debit rows downloaded.`);
    } else if (tab === 'book-debt-register' && bookDebtReg) {
      const filtered = bookDebtReg.rows.filter((r) => regionFilter === 'All' || r.region === regionFilter);
      exportToCsv(
        'SM_Traders_Book_Debt_Register.csv',
        ['Party Name', 'Place', 'Region', 'Invoice No', 'Bill Amount', 'Bill Date', 'Credit Amount', 'Credit Date', 'Balance O/S', 'Age of BD (Days)', 'Status'],
        filtered.map((r) => [
          r.party_name,
          r.place,
          r.region,
          r.invoice_number,
          r.grand_total,
          r.invoice_date,
          r.credit_amount,
          r.credit_date || '',
          r.balance_os,
          r.age_days,
          r.status,
        ])
      );
      toast.success('CSV exported', `${filtered.length} Book Debt rows downloaded.`);
    } else if (tab === 'stock-statement' && stockStmt) {
      exportToCsv(
        'SM_Traders_Stock_Statement.csv',
        ['SKU', 'Commodity', 'Type', 'Unit', 'Opening', 'Receipts', 'Sub Total', 'Delivers', 'Closing', 'Rate', 'Reconciled', 'Value'],
        stockStmt.rows.map((r) => [
          r.product_code,
          r.product_name,
          r.product_type,
          r.unit_name,
          r.opening_qty,
          r.inward_qty,
          r.sub_total_qty ?? r.opening_qty + r.inward_qty,
          r.outward_qty,
          r.closing_qty,
          r.purchase_price,
          r.reconciled ? 'Yes' : 'No',
          r.valuation,
        ])
      );
      toast.success('CSV exported', `${stockStmt.rows.length} Stock Statement rows downloaded.`);
    } else if (tab === 'sales-register') {
      exportToCsv(
        'SM_Traders_Sales_Invoice_Register.csv',
        ['Invoice No', 'Date', 'Customer', 'Taxable', 'CGST', 'SGST', 'IGST', 'Grand Total', 'Dispatch', 'Payment'],
        salesReg.map((s) => [
          s.invoice_number,
          s.invoice_date,
          s.party_name || '',
          s.taxable_amount,
          s.cgst,
          s.sgst,
          s.igst,
          s.grand_total,
          s.dispatch_status,
          s.payment_status,
        ])
      );
      toast.success('CSV exported', `${salesReg.length} Sales Register rows downloaded.`);
    } else if (tab === 'dispatch-register') {
      exportToCsv(
        'SM_Traders_Dispatch_Register.csv',
        ['Dispatch No', 'Date', 'Invoice', 'Party', 'Transporter', 'Vehicle', 'LR No', 'E-Way Bill', 'Status'],
        dispatchReg.map((d) => [
          d.dispatch_number,
          d.dispatch_date,
          d.invoice_number || '',
          d.party_name || '',
          d.transporter_name || 'Direct',
          d.vehicle_number || '',
          d.lr_number || '',
          d.eway_bill_number || '',
          d.status,
        ])
      );
      toast.success('CSV exported', `${dispatchReg.length} Dispatch Register rows downloaded.`);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Statements"
        subtitle="Book Debit Statement, Ledger-Reconciled Stock Statement, Sales Invoice Register, and Dispatch Register."
        actions={
          <>
            <button type="button" onClick={handleExportCsv} className={btnSecondary}>
              <Download className="w-4 h-4" />
              Export Excel / CSV
            </button>
            {(tab === 'book-debit' || tab === 'book-debt-register' || tab === 'stock-statement') && (
              <button
                type="button"
                onClick={
                  tab === 'book-debit'
                    ? handlePrintBookDebit
                    : tab === 'book-debt-register'
                    ? handlePrintBookDebtRegister
                    : handlePrintStockStmt
                }
                className={btnPrimary}
              >
                <Printer className="w-4 h-4" />
                Print / Save PDF
              </button>
            )}
          </>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          tabs={[
            { id: 'book-debit', label: 'Book Debit Statement' },
            { id: 'book-debt-register', label: 'Book Debt (Bill-Wise)', count: bookDebtReg?.rows.length },
            { id: 'stock-statement', label: 'Stock Statement' },
            { id: 'sales-register', label: 'Sales Register', count: salesReg.length },
            { id: 'dispatch-register', label: 'Dispatch Register', count: dispatchReg.length },
          ]}
          active={tab}
          onChange={setTab}
        />

        {(tab === 'book-debit' || tab === 'book-debt-register') && (
          <div className="flex items-center gap-2 text-xs">
            {tab === 'book-debit' && (
              <>
                <label htmlFor="bd-from" className="text-slate-600 dark:text-slate-400 font-medium">
                  From
                </label>
                <input
                  id="bd-from"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121821] px-2.5 py-1.5 text-xs num"
                />
              </>
            )}
            <label htmlFor="bd-to" className="text-slate-600 dark:text-slate-400 font-medium">
              {tab === 'book-debt-register' ? 'As On' : 'To'}
            </label>
            <input
              id="bd-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121821] px-2.5 py-1.5 text-xs num"
            />
          </div>
        )}
      </div>

      {tab === 'book-debit' && (
        <div className="space-y-5">
          {aging && (
            <AgingBreakdownCard
              aging={aging}
              maxCustomers={8}
              onRecordReceipt={
                onQuickAction
                  ? (row) => onQuickAction('new-receipt', { partyId: row.party_id })
                  : undefined
              }
              onScheduleFollowup={
                onQuickAction
                  ? (row) =>
                      onQuickAction('new-followup', {
                        partyId: row.party_id,
                        refNumber: row.oldest_invoice_number,
                      })
                  : undefined
              }
            />
          )}
          <div className="erp-surface border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">Party Name</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Opening Debit</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Invoices</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Dr / Cr Adj</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Collections</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Closing Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {bookDebitRows.map((row) => {
                  const open = expandedParty === row.party_id;
                  return (
                    <React.Fragment key={row.party_id}>
                      <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => setExpandedParty(open ? null : row.party_id)}
                            className="inline-flex items-center gap-1.5 text-left text-xs font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                          >
                            {open ? <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />}
                            <span>{row.party_name}</span>
                            <span className="num text-slate-400 dark:text-slate-500 font-normal">({row.party_code})</span>
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs">{formatINR(row.opening_debit)}</td>
                        <td className="py-2.5 px-4 text-right num text-xs">{formatINR(row.invoice_total)}</td>
                        <td className="py-2.5 px-4 text-right num text-xs">
                          {formatINR(row.debit_adjustments - row.credit_adjustments)}
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs text-emerald-700 dark:text-emerald-400">
                          {formatINR(row.collections)}
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs font-bold text-slate-900 dark:text-slate-100">
                          {formatINR(row.closing_balance)}
                        </td>
                      </tr>
                      {open && row.transactions.length > 0 && (
                        <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                          <td colSpan={6} className="px-8 py-3">
                            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">Date-wise Transaction Breakdown</p>
                            <div className="space-y-1 text-xs">
                              {row.transactions.map((t, idx) => (
                                <div key={idx} className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800/70 pb-1">
                                  <span className="num text-slate-600 dark:text-slate-400">
                                    {t.date} · <strong className="text-slate-900 dark:text-slate-100">{t.ref}</strong> · {t.type}
                                  </span>
                                  <span className="num font-medium">
                                    {t.debit > 0 ? `Dr ${formatINR(t.debit)}` : `Cr ${formatINR(t.credit)}`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {tab === 'book-debt-register' && bookDebtReg && (
        <div className="erp-surface border overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Book Debt as on <span className="num font-bold">{bookDebtReg.asOf}</span>
              </span>
              <select
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value)}
                aria-label="Filter by region"
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121821] px-2.5 py-1 text-xs"
              >
                <option value="All">All Regions</option>
                {Array.from(new Set(bookDebtReg.rows.map((r) => r.region).filter(Boolean))).map((reg) => (
                  <option key={reg} value={reg}>
                    {reg}
                  </option>
                ))}
              </select>
            </div>
            <span className="num font-bold text-slate-900 dark:text-slate-100">
              Total Outstanding: {formatINR(bookDebtReg.totalOutstanding)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-3 text-left font-semibold">Party Name</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Place</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Region</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Bill Amount</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Bill Date</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Credit Amount</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Credit Date</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Balance O/S</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Age of BD</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {bookDebtReg.rows
                  .filter((r) => regionFilter === 'All' || r.region === regionFilter)
                  .map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 text-xs">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{r.party_name}</p>
                        <p className="num text-slate-500">{r.invoice_number}</p>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-400">{r.place || '—'}</td>
                      <td className="py-2.5 px-3 text-xs font-medium">{r.region || '—'}</td>
                      <td className="py-2.5 px-3 text-right num text-xs">{formatINR(r.grand_total)}</td>
                      <td className="py-2.5 px-3 num text-xs">{r.invoice_date}</td>
                      <td className="py-2.5 px-3 text-right num text-xs text-emerald-700 dark:text-emerald-400">
                        {r.credit_amount > 0 ? formatINR(r.credit_amount) : '—'}
                      </td>
                      <td className="py-2.5 px-3 num text-xs">{r.credit_date || '—'}</td>
                      <td className="py-2.5 px-3 text-right num text-xs font-bold">{formatINR(r.balance_os)}</td>
                      <td className="py-2.5 px-3 text-right num text-xs font-semibold">{r.age_days} d</td>
                      <td className="py-2.5 px-3 text-xs">
                        <StatusText status={r.status} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'stock-statement' && stockStmt && (
        <div className="erp-surface border overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Ledger Reconciliation Status:{' '}
              <StatusText status={stockStmt.allReconciled ? 'Reconciled' : 'Mismatch'} />
            </span>
            <span className="num font-bold text-slate-900 dark:text-slate-100">
              Total Stock Value: {formatINR(stockStmt.totalValuation)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-4 text-left font-semibold">SKU & Product</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Category</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Opening</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Receipts</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Sub Total</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Delivers</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Closing</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Rate (₹)</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Value</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Ledger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {stockStmt.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 text-xs">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{r.product_name}</p>
                      <p className="num text-slate-500 dark:text-slate-400">{r.product_code}</p>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-400">{r.product_type}</td>
                    <td className="py-2.5 px-4 text-right num text-xs">{r.opening_qty}</td>
                    <td className="py-2.5 px-4 text-right num text-xs text-emerald-700 dark:text-emerald-400">+{r.inward_qty}</td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold">{r.sub_total_qty ?? r.opening_qty + r.inward_qty}</td>
                    <td className="py-2.5 px-4 text-right num text-xs text-red-700 dark:text-red-400">-{r.outward_qty}</td>
                    <td className="py-2.5 px-4 text-right num text-xs font-bold text-slate-900 dark:text-slate-100">
                      {r.closing_qty} {r.unit_name}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs">{formatINR(r.purchase_price)}</td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold">{formatINR(r.valuation)}</td>
                    <td className="py-2.5 px-4">
                      <StatusText status={r.reconciled ? 'Reconciled' : 'Mismatch'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'sales-register' && (
        <div className="erp-surface border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">Invoice</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Customer</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Taxable</th>
                  <th className="py-2.5 px-4 text-right font-semibold">GST</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Grand Total</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Dispatch</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {salesReg.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 num text-xs font-semibold">
                      {s.invoice_number} · {s.invoice_date}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-900 dark:text-slate-100">{s.party_name}</td>
                    <td className="py-2.5 px-4 text-right num text-xs">{formatINR(s.taxable_amount)}</td>
                    <td className="py-2.5 px-4 text-right num text-xs">{formatINR(s.cgst + s.sgst + s.igst)}</td>
                    <td className="py-2.5 px-4 text-right num text-xs font-bold">{formatINR(s.grand_total)}</td>
                    <td className="py-2.5 px-4">
                      <StatusText status={s.dispatch_status} />
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusText status={s.payment_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'dispatch-register' && (
        <div className="erp-surface border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">Dispatch No</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Invoice & Party</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Transporter & Vehicle</th>
                  <th className="py-2.5 px-4 text-left font-semibold">LR / E-Way</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {dispatchReg.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 num text-xs font-semibold">
                      {d.dispatch_number} · {d.dispatch_date}
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{d.party_name}</span>
                      <span className="text-slate-400 dark:text-slate-500"> · </span>
                      <span className="num text-slate-600 dark:text-slate-400">{d.invoice_number}</span>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 dark:text-slate-300">
                      {d.transporter_name || 'Direct'} · <span className="num">{d.vehicle_number}</span>
                    </td>
                    <td className="py-2.5 px-4 num text-xs text-slate-600 dark:text-slate-400">
                      {d.lr_number || '—'} / {d.eway_bill_number || '—'}
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusText status={d.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
