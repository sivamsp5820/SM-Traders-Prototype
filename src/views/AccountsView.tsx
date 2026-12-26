import React, { useEffect, useState } from 'react';
import { BookOpen, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatINR, validateBalancedJournal } from '../shared/erpEngine';
import type { ChartAccount, JournalEntry, Party } from '../shared/types';
import {
  btnPrimary,
  btnSecondary,
  ErrorBanner,
  Field,
  inputCls,
  Modal,
  PageHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/Primitives';

interface PartyLedgerResponse {
  party: Party;
  balances: { receivable: number; payable: number };
  closing_balance: number;
  closing_side: 'Dr' | 'Cr';
  entries: Array<{
    entry_date: string;
    voucher_number: string;
    voucher_type: string;
    reference_number: string;
    description: string;
    account_name: string;
    debit: number;
    credit: number;
    running_balance: number;
    balance_side: 'Dr' | 'Cr';
  }>;
}

interface CashBankResponse {
  cashBalance: number;
  bankBalance: number;
  cashBook: Array<{ entry_date: string; voucher_number: string; voucher_type: string; narration: string; debit: number; credit: number; balance: number }>;
  bankBook: Array<{ entry_date: string; voucher_number: string; voucher_type: string; narration: string; debit: number; credit: number; balance: number }>;
}

interface StatementsResponse {
  trialBalance: Array<{ code: string; name: string; account_type: string; closing_debit: number; closing_credit: number }>;
  trialBalanceTotals: { debit: number; credit: number; isBalanced: boolean };
  profitAndLoss: {
    incomeAccounts: Array<{ code: string; name: string; amount: number }>;
    expenseAccounts: Array<{ code: string; name: string; amount: number }>;
    totalIncome: number;
    totalExpense: number;
    netProfit: number;
  };
  balanceSheet: {
    assets: Array<{ code: string; name: string; amount: number }>;
    liabilities: Array<{ code: string; name: string; amount: number }>;
    equity: Array<{ code: string; name: string; amount: number }>;
    netProfit: number;
    totalAssets: number;
    totalLiabilitiesAndEquity: number;
    isBalanced: boolean;
  };
}

export function AccountsView({
  initialTab = 'party-ledger',
  initialPartyId,
  canWrite,
}: {
  initialTab?: string;
  initialPartyId?: number | null;
  canWrite: boolean;
}) {
  const [tab, setTab] = useState(initialTab);
  const [parties, setParties] = useState<Party[]>([]);
  const [selectedPartyId, setSelectedPartyId] = useState<string>(initialPartyId ? String(initialPartyId) : '1');
  const [partyLedger, setPartyLedger] = useState<PartyLedgerResponse | null>(null);
  const [chart, setChart] = useState<ChartAccount[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [cashBank, setCashBank] = useState<CashBankResponse | null>(null);
  const [statements, setStatements] = useState<StatementsResponse | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Journal Voucher Modal
  const [jvModal, setJvModal] = useState(false);
  const [jvType, setJvType] = useState('Journal');
  const [jvDate, setJvDate] = useState('2026-11-29');
  const [jvRef, setJvRef] = useState('');
  const [jvNarration, setJvNarration] = useState('');
  const [jvLines, setJvLines] = useState<
    Array<{ account_id: number; party_id: string; debit: string; credit: string; description: string }>
  >([
    { account_id: 14, party_id: '', debit: '2500', credit: '0', description: 'Factory expense' },
    { account_id: 2, party_id: '', debit: '0', credit: '2500', description: 'Paid from bank' },
  ]);

  const loadCore = async () => {
    setError('');
    try {
      const [pt, ch, jv, cb, st] = await Promise.all([
        apiRequest<Party[]>('/parties'),
        apiRequest<ChartAccount[]>('/accounts/chart'),
        apiRequest<JournalEntry[]>('/accounts/journals'),
        apiRequest<CashBankResponse>('/accounts/cash-bank'),
        apiRequest<StatementsResponse>('/accounts/statements'),
      ]);
      setParties(pt);
      setChart(ch);
      setJournals(jv);
      setCashBank(cb);
      setStatements(st);
      if (!selectedPartyId && pt[0]) setSelectedPartyId(String(pt[0].id));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const loadPartyLedger = async (pid: string) => {
    if (!pid) return;
    try {
      const data = await apiRequest<PartyLedgerResponse>(`/accounts/party-ledger/${pid}`);
      setPartyLedger(data);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialPartyId) setSelectedPartyId(String(initialPartyId));
  }, [initialPartyId]);

  useEffect(() => {
    void loadCore();
  }, []);

  useEffect(() => {
    void loadPartyLedger(selectedPartyId);
  }, [selectedPartyId]);

  const parsedLines = jvLines.map((l) => ({
    account_id: Number(l.account_id),
    party_id: l.party_id ? Number(l.party_id) : null,
    debit: Number(l.debit || 0),
    credit: Number(l.credit || 0),
    description: l.description,
  }));
  const balanceCheck = validateBalancedJournal(parsedLines);

  const handlePostJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!balanceCheck.valid) {
      setError(balanceCheck.error || 'Journal is not balanced');
      return;
    }
    try {
      const res = await apiRequest<{ voucher_number: string }>('/accounts/journals', {
        method: 'POST',
        body: JSON.stringify({
          voucher_type: jvType,
          entry_date: jvDate,
          reference_number: jvRef,
          narration: jvNarration,
          lines: parsedLines,
        }),
      });
      setJvModal(false);
      setJvNarration('');
      setJvRef('');
      setNotice(`Balanced voucher ${res.voucher_number} posted to General Ledger.`);
      await loadCore();
      await loadPartyLedger(selectedPartyId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Integrated Double-Entry Accounting"
        subtitle="Party sub-ledgers, general ledger, cash & bank books, balanced journal vouchers, trial balance, P&L, and balance sheet."
        actions={
          canWrite ? (
            <button type="button" onClick={() => setJvModal(true)} className={btnPrimary}>
              <Plus className="w-4 h-4" />
              Post Voucher / Journal
            </button>
          ) : null
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      {notice && (
        <div className="rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="text-xs font-semibold hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <SegmentedTabs
        tabs={[
          { id: 'party-ledger', label: 'Party Ledger' },
          { id: 'general-ledger', label: 'Chart & General Ledger' },
          { id: 'cash-bank', label: 'Cash & Bank Books' },
          { id: 'vouchers', label: 'Vouchers', count: journals.length },
          { id: 'statements', label: 'Trial Balance, P&L & Balance Sheet' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'party-ledger' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#121821] border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <label htmlFor="ledger-party-select" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Select Party
              </label>
              <select
                id="ledger-party-select"
                value={selectedPartyId}
                onChange={(e) => setSelectedPartyId(e.target.value)}
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121821] px-3 py-1.5 text-sm"
              >
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.party_code} · {p.name} ({p.party_type})
                  </option>
                ))}
              </select>
            </div>
            {partyLedger && (
              <div className="flex items-center gap-5 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Closing Ledger Balance: </span>
                  <span className="num font-bold text-slate-900 dark:text-slate-100">
                    {formatINR(partyLedger.closing_balance)} {partyLedger.closing_side}
                  </span>
                </div>
              </div>
            )}
          </div>

          {partyLedger && (
            <div className="bg-white dark:bg-[#121821] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-4 text-left font-semibold">Date</th>
                      <th className="py-2.5 px-4 text-left font-semibold">Voucher / Ref</th>
                      <th className="py-2.5 px-4 text-left font-semibold">Particulars</th>
                      <th className="py-2.5 px-4 text-right font-semibold">Debit (₹)</th>
                      <th className="py-2.5 px-4 text-right font-semibold">Credit (₹)</th>
                      <th className="py-2.5 px-4 text-right font-semibold">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {partyLedger.entries.map((e, i) => (
                      <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 num text-xs text-slate-700 dark:text-slate-300">{e.entry_date}</td>
                        <td className="py-2.5 px-4 text-xs">
                          <span className="num font-semibold text-slate-900 dark:text-slate-100">{e.voucher_number}</span>
                          <span className="text-slate-400 dark:text-slate-500"> · </span>
                          <span className="text-slate-600 dark:text-slate-400">{e.reference_number || e.voucher_type}</span>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-800 dark:text-slate-200">{e.description}</td>
                        <td className="py-2.5 px-4 text-right num text-xs text-slate-900 dark:text-slate-100">
                          {e.debit > 0 ? formatINR(e.debit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs text-emerald-700 dark:text-emerald-400">
                          {e.credit > 0 ? formatINR(e.credit) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right num text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {formatINR(e.running_balance)} {e.balance_side}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'general-ledger' && (
        <div className="bg-white dark:bg-[#121821] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-4 text-left font-semibold">Code</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Account Name</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Type / Sub-Type</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Net Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {chart.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 num text-xs font-semibold text-slate-900 dark:text-slate-100">{acc.code}</td>
                    <td className="py-2.5 px-4 text-xs font-medium text-slate-900 dark:text-slate-100">{acc.name}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                      {acc.account_type} · {acc.sub_type}
                    </td>
                    <td className="py-2.5 px-4 text-right num text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {formatINR(acc.balance ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'cash-bank' && cashBank && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[
            { title: 'Cash Book (1010 · Cash in Hand)', bal: cashBank.cashBalance, rows: cashBank.cashBook },
            { title: 'Bank Book (1020 · HDFC Bank Current A/c)', bal: cashBank.bankBalance, rows: cashBank.bankBook },
          ].map((book) => (
            <div key={book.title} className="bg-white dark:bg-[#121821] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{book.title}</h2>
                <span className="num text-sm font-bold text-teal-700 dark:text-teal-400">{formatINR(book.bal)}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400">
                      <th className="py-2 px-3 text-left font-semibold">Date & Voucher</th>
                      <th className="py-2 px-3 text-left font-semibold">Narration</th>
                      <th className="py-2 px-3 text-right font-semibold">In (Dr)</th>
                      <th className="py-2 px-3 text-right font-semibold">Out (Cr)</th>
                      <th className="py-2 px-3 text-right font-semibold">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {book.rows.map((r, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 num">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{r.voucher_number}</p>
                          <p className="text-slate-500 dark:text-slate-400">{r.entry_date}</p>
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-300">{r.narration}</td>
                        <td className="py-2 px-3 text-right num text-emerald-700 dark:text-emerald-400">
                          {r.debit > 0 ? formatINR(r.debit) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right num text-red-700 dark:text-red-400">
                          {r.credit > 0 ? formatINR(r.credit) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right num font-semibold">{formatINR(r.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'vouchers' && (
        <div className="space-y-3">
          {journals.map((je) => (
            <div key={je.id} className="bg-white dark:bg-[#121821] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="num font-bold text-slate-900 dark:text-slate-100">{je.voucher_number}</span>
                  <span className="text-slate-400 dark:text-slate-500">·</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{je.voucher_type}</span>
                  <span className="text-slate-400 dark:text-slate-500">·</span>
                  <span className="num text-slate-600 dark:text-slate-400">{je.entry_date}</span>
                  <span className="text-slate-400 dark:text-slate-500">·</span>
                  <span className="text-slate-700 dark:text-slate-300">{je.narration}</span>
                </div>
                <StatusText status={je.status} />
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {je.lines.map((l, idx) => (
                    <tr key={l.id ?? `${je.id}-${idx}`}>
                      <td className="py-2 px-4 num text-slate-500 dark:text-slate-400 w-20">{l.account_code}</td>
                      <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {l.account_name}
                        {l.party_name && <span className="text-slate-500 dark:text-slate-400"> · {l.party_name}</span>}
                      </td>
                      <td className="py-2 px-4 text-slate-600 dark:text-slate-400">{l.description}</td>
                      <td className="py-2 px-4 text-right num w-32">{l.debit > 0 ? formatINR(l.debit) : '—'}</td>
                      <td className="py-2 px-4 text-right num w-32">{l.credit > 0 ? formatINR(l.credit) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {tab === 'statements' && statements && (
        <div className="space-y-6">
          {/* Trial Balance */}
          <div className="bg-white dark:bg-[#121821] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Trial Balance</h2>
              </div>
              <StatusText status={statements.trialBalanceTotals.isBalanced ? 'Reconciled' : 'Mismatch'} />
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400">
                  <th className="py-2 px-4 text-left font-semibold">Code</th>
                  <th className="py-2 px-4 text-left font-semibold">Account</th>
                  <th className="py-2 px-4 text-left font-semibold">Category</th>
                  <th className="py-2 px-4 text-right font-semibold">Debit (₹)</th>
                  <th className="py-2 px-4 text-right font-semibold">Credit (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {statements.trialBalance.map((r, idx) => (
                  <tr key={r.code ?? `tb-${idx}`}>
                    <td className="py-2 px-4 num text-slate-600 dark:text-slate-400">{r.code}</td>
                    <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100">{r.name}</td>
                    <td className="py-2 px-4 text-slate-500 dark:text-slate-400">{r.account_type}</td>
                    <td className="py-2 px-4 text-right num">
                      {r.closing_debit > 0 ? formatINR(r.closing_debit) : '—'}
                    </td>
                    <td className="py-2 px-4 text-right num">
                      {r.closing_credit > 0 ? formatINR(r.closing_credit) : '—'}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 dark:bg-slate-800/40 font-bold text-slate-900 dark:text-slate-100 border-t border-slate-300 dark:border-slate-700">
                  <td colSpan={3} className="py-2.5 px-4">
                    Total Trial Balance
                  </td>
                  <td className="py-2.5 px-4 text-right num">{formatINR(statements.trialBalanceTotals.debit)}</td>
                  <td className="py-2.5 px-4 text-right num">{formatINR(statements.trialBalanceTotals.credit)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* P&L and Balance Sheet */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-[#121821] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-200 dark:border-slate-800">
                Profit & Loss Statement (FY 2026-27)
              </h2>
              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-slate-600 dark:text-slate-400">Income</p>
                {statements.profitAndLoss.incomeAccounts.map((a, idx) => (
                  <div key={a.code ?? `inc-${idx}`} className="flex justify-between">
                    <span>{a.name}</span>
                    <span className="num font-medium">{formatINR(a.amount)}</span>
                  </div>
                ))}
                <p className="font-semibold text-slate-600 dark:text-slate-400 pt-2">Expenses</p>
                {statements.profitAndLoss.expenseAccounts.map((a, idx) => (
                  <div key={a.code ?? `exp-${idx}`} className="flex justify-between">
                    <span>{a.name}</span>
                    <span className="num font-medium">{formatINR(a.amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between pt-3 border-t border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <span>Net Profit / (Loss)</span>
                  <span
                    className={`num ${statements.profitAndLoss.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                      }`}
                  >
                    {formatINR(statements.profitAndLoss.netProfit)}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-[#121821] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Balance Sheet</h2>
                <StatusText status={statements.balanceSheet.isBalanced ? 'Reconciled' : 'Mismatch'} />
              </div>
              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-slate-600 dark:text-slate-400">Assets</p>
                {statements.balanceSheet.assets.map((a, idx) => (
                  <div key={a.code ?? `ast-${idx}`} className="flex justify-between">
                    <span>{a.name}</span>
                    <span className="num font-medium">{formatINR(a.amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between font-bold pt-1 border-t border-slate-200 dark:border-slate-800">
                  <span>Total Assets</span>
                  <span className="num">{formatINR(statements.balanceSheet.totalAssets)}</span>
                </div>

                <p className="font-semibold text-slate-600 dark:text-slate-400 pt-2">Liabilities & Equity</p>
                {statements.balanceSheet.liabilities.map((a, idx) => (
                  <div key={a.code ?? `lia-${idx}`} className="flex justify-between">
                    <span>{a.name}</span>
                    <span className="num font-medium">{formatINR(a.amount)}</span>
                  </div>
                ))}
                {statements.balanceSheet.equity.map((a, idx) => (
                  <div key={a.code ?? `eq-${idx}`} className="flex justify-between">
                    <span>{a.name}</span>
                    <span className="num font-medium">{formatINR(a.amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between">
                  <span>Current Period Profit / (Loss)</span>
                  <span className="num font-medium">{formatINR(statements.balanceSheet.netProfit)}</span>
                </div>
                <div className="flex justify-between font-bold pt-1 border-t border-slate-200 dark:border-slate-800">
                  <span>Total Liabilities & Equity</span>
                  <span className="num">{formatINR(statements.balanceSheet.totalLiabilitiesAndEquity)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Balanced Journal / Voucher Modal */}
      <Modal
        open={jvModal}
        wide
        title="Post Double-Entry Accounting Voucher"
        subtitle="Debits must strictly equal credits in exact INR before posting."
        onClose={() => setJvModal(false)}
      >
        <form onSubmit={handlePostJournal} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Voucher Type" id="jv-type" required>
              <select id="jv-type" value={jvType} onChange={(e) => setJvType(e.target.value)} className={inputCls}>
                <option value="Journal">Journal Voucher</option>
                <option value="Expense">Expense Voucher</option>
                <option value="Credit Note">Credit Note</option>
                <option value="Debit Note">Debit Note</option>
              </select>
            </Field>
            <Field label="Entry Date" id="jv-date" required>
              <input id="jv-date" type="date" value={jvDate} onChange={(e) => setJvDate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Reference No" id="jv-ref">
              <input id="jv-ref" placeholder="EXP-NOV-04" value={jvRef} onChange={(e) => setJvRef(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Narration" id="jv-narration" required>
            <input
              id="jv-narration"
              required
              placeholder="Describe the accounting transaction"
              value={jvNarration}
              onChange={(e) => setJvNarration(e.target.value)}
              className={inputCls}
            />
          </Field>

          <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-2 px-2 text-left font-semibold">Ledger Account</th>
                  <th className="py-2 px-2 text-left font-semibold">Party (Optional)</th>
                  <th className="py-2 px-2 text-right font-semibold w-28">Debit (₹)</th>
                  <th className="py-2 px-2 text-right font-semibold w-28">Credit (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {jvLines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        aria-label={`Account line ${idx + 1}`}
                        value={line.account_id}
                        onChange={(e) =>
                          setJvLines((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, account_id: Number(e.target.value) } : r))
                          )
                        }
                        className={inputCls}
                      >
                        {chart.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.code} · {acc.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <select
                        aria-label={`Party line ${idx + 1}`}
                        value={line.party_id}
                        onChange={(e) =>
                          setJvLines((prev) => prev.map((r, i) => (i === idx ? { ...r, party_id: e.target.value } : r)))
                        }
                        className={inputCls}
                      >
                        <option value="">None</option>
                        {parties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        aria-label={`Debit line ${idx + 1}`}
                        min="0"
                        step="0.01"
                        value={line.debit}
                        onChange={(e) =>
                          setJvLines((prev) => prev.map((r, i) => (i === idx ? { ...r, debit: e.target.value } : r)))
                        }
                        className={`${inputCls} text-right num`}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        aria-label={`Credit line ${idx + 1}`}
                        min="0"
                        step="0.01"
                        value={line.credit}
                        onChange={(e) =>
                          setJvLines((prev) => prev.map((r, i) => (i === idx ? { ...r, credit: e.target.value } : r)))
                        }
                        className={`${inputCls} text-right num`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() =>
                  setJvLines([
                    ...jvLines,
                    { account_id: chart[0]?.id || 1, party_id: '', debit: '0', credit: '0', description: 'Line' },
                  ])
                }
                className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                + Add Line
              </button>
              <div className="flex items-center gap-4 num">
                <span>Dr: {formatINR(balanceCheck.totalDebit)}</span>
                <span>Cr: {formatINR(balanceCheck.totalCredit)}</span>
                <StatusText status={balanceCheck.valid ? 'Reconciled' : 'Out of Balance'} />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
            <button type="button" onClick={() => setJvModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={!balanceCheck.valid} className={btnPrimary}>
              Post Balanced Voucher
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
