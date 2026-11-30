import { fromPaise, toPaise } from './erpEngine';
import type { AgingBucket, AgingSummary, OverdueCustomerRow } from './types';

export interface AgingInvoiceInput {
  id: number;
  invoice_number: string;
  party_id: number;
  party_name?: string;
  invoice_date: string;
  due_date?: string | null;
  balance_due: number;
  status: string;
}

const MS_PER_DAY = 86_400_000;

export function diffDaysIso(asOfDate: string, targetDate: string): number {
  const a = Date.parse(`${asOfDate}T00:00:00Z`);
  const b = Date.parse(`${targetDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((a - b) / MS_PER_DAY);
}

/**
 * Computes standard 4-bucket Receivables Aging (0–30, 31–60, 61–90, 90+ days)
 * based on invoice due date (falling back to invoice date when due date is absent).
 * Uses integer paise arithmetic so bucket totals always reconcile to totalOutstanding.
 */
export function computeReceivablesAging(
  invoices: AgingInvoiceInput[],
  asOfDate = '2026-11-29'
): AgingSummary {
  const bucketsRaw: Array<{
    key: AgingBucket['key'];
    label: string;
    tone: AgingBucket['tone'];
    paise: number;
    count: number;
  }> = [
    { key: '0-30', label: '0–30 Days', tone: 'current', paise: 0, count: 0 },
    { key: '31-60', label: '31–60 Days', tone: 'warning', paise: 0, count: 0 },
    { key: '61-90', label: '61–90 Days', tone: 'high', paise: 0, count: 0 },
    { key: '90+', label: '90+ Days', tone: 'critical', paise: 0, count: 0 },
  ];

  const partyMap = new Map<
    number,
    {
      party_id: number;
      party_name: string;
      invoice_count: number;
      total_paise: number;
      overdue_paise: number;
      max_days_overdue: number;
      oldest_invoice_number: string;
      oldest_due_date: string;
    }
  >();

  let totalOutstandingPaise = 0;
  let totalOverduePaise = 0;

  for (const inv of invoices) {
    if (inv.status !== 'Posted') continue;
    const duePaise = toPaise(inv.balance_due);
    if (duePaise <= 0) continue;

    const refDate = inv.due_date || inv.invoice_date;
    const daysPastDue = diffDaysIso(asOfDate, refDate);
    const overdueDays = Math.max(0, daysPastDue);

    totalOutstandingPaise += duePaise;
    if (overdueDays > 0) {
      totalOverduePaise += duePaise;
    }

    let bucketIndex = 0;
    if (overdueDays > 90) bucketIndex = 3;
    else if (overdueDays > 60) bucketIndex = 2;
    else if (overdueDays > 30) bucketIndex = 1;
    else bucketIndex = 0;

    bucketsRaw[bucketIndex].paise += duePaise;
    bucketsRaw[bucketIndex].count += 1;

    const existing = partyMap.get(inv.party_id);
    if (!existing) {
      partyMap.set(inv.party_id, {
        party_id: inv.party_id,
        party_name: inv.party_name || `Party #${inv.party_id}`,
        invoice_count: 1,
        total_paise: duePaise,
        overdue_paise: overdueDays > 0 ? duePaise : 0,
        max_days_overdue: overdueDays,
        oldest_invoice_number: inv.invoice_number,
        oldest_due_date: refDate,
      });
    } else {
      existing.invoice_count += 1;
      existing.total_paise += duePaise;
      if (overdueDays > 0) existing.overdue_paise += duePaise;
      if (overdueDays > existing.max_days_overdue || refDate < existing.oldest_due_date) {
        existing.max_days_overdue = Math.max(existing.max_days_overdue, overdueDays);
        existing.oldest_invoice_number = inv.invoice_number;
        existing.oldest_due_date = refDate;
      }
    }
  }

  const buckets: AgingBucket[] = bucketsRaw.map((b) => ({
    key: b.key,
    label: b.label,
    tone: b.tone,
    amount: fromPaise(b.paise),
    count: b.count,
    share_percent:
      totalOutstandingPaise > 0
        ? Math.round((b.paise / totalOutstandingPaise) * 1000) / 10
        : 0,
  }));

  const overdueCustomers: OverdueCustomerRow[] = Array.from(partyMap.values())
    .map((p) => {
      const bucketKey: AgingBucket['key'] =
        p.max_days_overdue > 90
          ? '90+'
          : p.max_days_overdue > 60
          ? '61-90'
          : p.max_days_overdue > 30
          ? '31-60'
          : '0-30';
      return {
        party_id: p.party_id,
        party_name: p.party_name,
        invoice_count: p.invoice_count,
        total_due: fromPaise(p.total_paise),
        overdue_amount: fromPaise(p.overdue_paise),
        max_days_overdue: p.max_days_overdue,
        oldest_invoice_number: p.oldest_invoice_number,
        oldest_due_date: p.oldest_due_date,
        bucket: bucketKey,
      };
    })
    .sort((a, b) => {
      if (b.max_days_overdue !== a.max_days_overdue) {
        return b.max_days_overdue - a.max_days_overdue;
      }
      return b.total_due - a.total_due;
    });

  return {
    as_of_date: asOfDate,
    total_outstanding: fromPaise(totalOutstandingPaise),
    total_overdue: fromPaise(totalOverduePaise),
    buckets,
    overdue_customers: overdueCustomers,
  };
}

/**
 * Sanitizes a user-provided search query for safe parameterized SQLite LIKE queries.
 * Trims, bounds to 80 characters, and escapes \, %, and _ wildcards for `LIKE ? ESCAPE '\'`.
 */
export function sanitizeSearchQuery(raw: string): { query: string; likePattern: string } {
  const query = String(raw || '').trim().slice(0, 80);
  const escaped = query.replace(/[\\%_]/g, '\\$&');
  return {
    query,
    likePattern: `%${escaped}%`,
  };
}

export type SortDirection = 'asc' | 'desc';

export interface TableFilterOptions<T> {
  search?: string;
  searchFields?: Array<(row: T) => string | number | null | undefined>;
  statusValue?: string;
  statusAccessor?: (row: T) => string | null | undefined;
  sortKey?: string;
  sortDir?: SortDirection;
  sortAccessors?: Record<string, (row: T) => string | number | boolean | null | undefined>;
}

/**
 * Deterministic client-side search, status filter, and column sort helper for ERP tables.
 */
export function sortAndFilterRows<T>(rows: T[], options: TableFilterOptions<T>): T[] {
  const q = (options.search || '').trim().toLowerCase();
  const statusFilter = options.statusValue && options.statusValue !== 'All' ? options.statusValue : null;

  const filtered = rows.filter((row) => {
    if (statusFilter && options.statusAccessor) {
      const actual = String(options.statusAccessor(row) ?? '');
      if (actual.toLowerCase() !== statusFilter.toLowerCase()) return false;
    }
    if (q && options.searchFields && options.searchFields.length > 0) {
      const matched = options.searchFields.some((getter) => {
        const val = getter(row);
        if (val === null || val === undefined) return false;
        return String(val).toLowerCase().includes(q);
      });
      if (!matched) return false;
    }
    return true;
  });

  const { sortKey, sortDir = 'asc', sortAccessors } = options;
  if (!sortKey || !sortAccessors || !sortAccessors[sortKey]) {
    return filtered;
  }

  const accessor = sortAccessors[sortKey];
  const factor = sortDir === 'desc' ? -1 : 1;

  return [...filtered].sort((a, b) => {
    const va = accessor(a);
    const vb = accessor(b);
    if (va === vb) return 0;
    if (va === null || va === undefined || va === '') return 1;
    if (vb === null || vb === undefined || vb === '') return -1;

    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * factor;
    }
    if (typeof va === 'boolean' && typeof vb === 'boolean') {
      return (Number(va) - Number(vb)) * factor;
    }
    return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' }) * factor;
  });
}

/**
 * Escapes a CSV cell safely against delimiter breakage and spreadsheet formula injection.
 */
export function escapeCsvCell(val: string | number | null | undefined): string {
  const raw = String(val ?? '');
  const isSignedNumeric = typeof val === 'number' || /^[-+]?\d+(\.\d+)?$/.test(raw.trim());
  const safe = !isSignedNumeric && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export type ValidationErrors = Record<string, string>;

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validatePartyDraft(input: {
  name: string;
  mobile: string;
  email?: string;
  gstin?: string;
  credit_limit?: number | string;
  credit_days?: number | string;
}): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.name.trim()) {
    errors.name = 'Party name is required.';
  } else if (input.name.trim().length < 2) {
    errors.name = 'Enter at least 2 characters for party name.';
  }

  const digits = input.mobile.replace(/\D/g, '');
  if (!digits) {
    errors.mobile = 'Mobile number is required.';
  } else if (digits.length < 10 || digits.length > 15) {
    errors.mobile = 'Enter a valid 10–15 digit phone number.';
  }

  if (input.email && input.email.trim() && !EMAIL_PATTERN.test(input.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }

  if (input.gstin && input.gstin.trim()) {
    const g = input.gstin.trim().toUpperCase();
    if (!GSTIN_PATTERN.test(g)) {
      errors.gstin = 'GSTIN must be 15 characters (e.g. 33AABCS1429B1Z5).';
    }
  }

  const limit = Number(input.credit_limit ?? 0);
  if (!Number.isFinite(limit) || limit < 0) {
    errors.credit_limit = 'Credit limit cannot be negative.';
  }
  const days = Number(input.credit_days ?? 0);
  if (!Number.isFinite(days) || days < 0 || days > 365) {
    errors.credit_days = 'Credit days must be between 0 and 365.';
  }

  return errors;
}

export function validateLineDocumentDraft(input: {
  party_id: string | number;
  doc_date: string;
  items: Array<{ product_id: number; quantity: number; unit_price: number }>;
}): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.party_id || Number(input.party_id) <= 0) {
    errors.party_id = 'Select a valid party.';
  }
  if (!input.doc_date) {
    errors.doc_date = 'Document date is required.';
  }
  if (!input.items || input.items.length === 0) {
    errors.items = 'Add at least one line item.';
  } else {
    const invalidLine = input.items.find(
      (line) => !line.product_id || Number(line.quantity) <= 0 || Number(line.unit_price) < 0
    );
    if (invalidLine) {
      errors.items = 'Every line item must have a product, quantity > 0, and non-negative rate.';
    }
  }
  return errors;
}

export function validateReceiptDraft(input: {
  party_id: string | number;
  amount: number | string;
  date: string;
  allocationsTotal: number;
}): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.party_id || Number(input.party_id) <= 0) {
    errors.party_id = 'Select a party.';
  }
  const amt = Number(input.amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    errors.amount = 'Enter an amount greater than zero.';
  }
  if (!input.date) {
    errors.date = 'Date is required.';
  }
  if (Number.isFinite(amt) && amt > 0 && toPaise(input.allocationsTotal) > toPaise(amt)) {
    errors.allocations = 'Allocated total cannot exceed receipt/payment amount.';
  }
  return errors;
}

export function validateStockAdjustmentDraft(input: {
  product_id: string | number;
  warehouse_id: string | number;
  quantity: number | string;
  reason: string;
}): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!input.product_id || Number(input.product_id) <= 0) {
    errors.product_id = 'Select a product.';
  }
  if (!input.warehouse_id || Number(input.warehouse_id) <= 0) {
    errors.warehouse_id = 'Select a warehouse.';
  }
  const qty = Number(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    errors.quantity = 'Quantity must be greater than zero.';
  }
  if (!input.reason.trim()) {
    errors.reason = 'Provide an audit reason for this stock adjustment.';
  }
  return errors;
}
