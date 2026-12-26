import type { PermissionKey, RoleName } from './types';

export const ROLE_PERMISSIONS: Record<RoleName, PermissionKey[]> = {
  Admin: [
    'masters.write',
    'sales.write',
    'sales.override_price',
    'sales.cancel',
    'purchase.write',
    'manufacturing.write',
    'inventory.write',
    'dispatch.write',
    'dispatch.cancel',
    'collections.write',
    'followups.write',
    'accounts.write',
    'settings.write',
  ],
  Manager: [
    'masters.write',
    'sales.write',
    'sales.override_price',
    'sales.cancel',
    'purchase.write',
    'manufacturing.write',
    'inventory.write',
    'dispatch.write',
    'dispatch.cancel',
    'collections.write',
    'followups.write',
    'accounts.write',
  ],
  'Sales Staff': ['masters.write', 'sales.write', 'followups.write'],
  'Purchase Staff': ['masters.write', 'purchase.write'],
  'Store Keeper': ['manufacturing.write', 'inventory.write', 'dispatch.write'],
  Accountant: ['collections.write', 'accounts.write'],
  'Follow-up Staff': ['followups.write'],
  Viewer: [],
};

export function hasPermission(role: RoleName, permission: PermissionKey): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/**
 * Exact integer-paise monetary conversion to eliminate floating-point drift.
 */
export function toPaise(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error('Invalid monetary amount');
  }
  return Math.round(amount * 100);
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function roundQty(qty: number): number {
  if (!Number.isFinite(qty)) return 0;
  return Math.round(qty * 1000) / 1000;
}

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export interface LineCalcInput {
  quantity: number;
  unit_price: number;
  discount: number;
  tax_rate: number;
}

export interface LineCalcResult {
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
  gross: number;
  discount: number;
  taxable: number;
  tax: number;
  total: number;
}

export function computeLineTotals(line: LineCalcInput): LineCalcResult {
  if (line.quantity <= 0) {
    throw new Error('Line quantity must be greater than zero');
  }
  if (line.unit_price < 0) {
    throw new Error('Unit price cannot be negative');
  }
  if (line.discount < 0) {
    throw new Error('Discount cannot be negative');
  }
  if (line.tax_rate < 0 || line.tax_rate > 100) {
    throw new Error('Tax rate must be between 0 and 100');
  }

  const grossPaise = Math.round(line.quantity * toPaise(line.unit_price));
  const discountPaise = toPaise(line.discount);
  if (discountPaise > grossPaise) {
    throw new Error('Discount cannot exceed line gross value');
  }
  const taxablePaise = grossPaise - discountPaise;
  const taxPaise = Math.round((taxablePaise * line.tax_rate) / 100);
  const totalPaise = taxablePaise + taxPaise;

  return {
    grossPaise,
    discountPaise,
    taxablePaise,
    taxPaise,
    totalPaise,
    gross: fromPaise(grossPaise),
    discount: fromPaise(discountPaise),
    taxable: fromPaise(taxablePaise),
    tax: fromPaise(taxPaise),
    total: fromPaise(totalPaise),
  };
}

export interface DocumentTotalsResult {
  subtotal: number;
  discount: number;
  taxableAmount: number;
  taxAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  grandTotal: number;
}

export function computeDocumentTotals(
  lines: LineCalcInput[],
  isInterState: boolean,
  additionalCharges = 0,
  applyRoundOff = true
): DocumentTotalsResult {
  if (lines.length === 0) {
    throw new Error('At least one line item is required');
  }

  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxablePaise = 0;
  let taxPaise = 0;

  for (const line of lines) {
    const calc = computeLineTotals(line);
    subtotalPaise += calc.grossPaise;
    discountPaise += calc.discountPaise;
    taxablePaise += calc.taxablePaise;
    taxPaise += calc.taxPaise;
  }

  const additionalPaise = toPaise(additionalCharges);
  const cgstPaise = isInterState ? 0 : Math.floor(taxPaise / 2);
  const sgstPaise = isInterState ? 0 : taxPaise - cgstPaise;
  const igstPaise = isInterState ? taxPaise : 0;

  const exactTotalPaise = taxablePaise + taxPaise + additionalPaise;
  let roundedTotalPaise = exactTotalPaise;
  let roundOffPaise = 0;

  if (applyRoundOff) {
    roundedTotalPaise = Math.round(exactTotalPaise / 100) * 100;
    roundOffPaise = roundedTotalPaise - exactTotalPaise;
  }

  return {
    subtotal: fromPaise(subtotalPaise),
    discount: fromPaise(discountPaise),
    taxableAmount: fromPaise(taxablePaise),
    taxAmount: fromPaise(taxPaise),
    cgst: fromPaise(cgstPaise),
    sgst: fromPaise(sgstPaise),
    igst: fromPaise(igstPaise),
    roundOff: fromPaise(roundOffPaise),
    grandTotal: fromPaise(roundedTotalPaise),
  };
}

/**
 * Validates that invoicing from a Sales Order does not exceed remaining un-invoiced quantity.
 */
export function validateInvoiceAgainstOrder(
  orderedQty: number,
  alreadyInvoicedQty: number,
  requestedInvoiceQty: number
): { valid: boolean; remainingAfter: number; error?: string } {
  if (requestedInvoiceQty <= 0) {
    return { valid: false, remainingAfter: roundQty(orderedQty - alreadyInvoicedQty), error: 'Invoice quantity must be greater than zero' };
  }
  const pending = roundQty(orderedQty - alreadyInvoicedQty);
  if (requestedInvoiceQty > pending + 0.0001) {
    return {
      valid: false,
      remainingAfter: pending,
      error: `Cannot invoice ${requestedInvoiceQty}; only ${pending} remaining on order`,
    };
  }
  return { valid: true, remainingAfter: roundQty(pending - requestedInvoiceQty) };
}

/**
 * Validates separate dispatch quantity against pending invoice quantity & available stock.
 */
export function validateDispatchQuantity(
  invoicedQty: number,
  previouslyDispatchedQty: number,
  dispatchQty: number,
  availableStock: number
): { valid: boolean; pendingAfter: number; error?: string } {
  if (dispatchQty <= 0) {
    return { valid: false, pendingAfter: roundQty(invoicedQty - previouslyDispatchedQty), error: 'Dispatch quantity must be greater than zero' };
  }
  const pending = roundQty(invoicedQty - previouslyDispatchedQty);
  if (dispatchQty > pending + 0.0001) {
    return {
      valid: false,
      pendingAfter: pending,
      error: `Cannot dispatch ${dispatchQty}; only ${pending} pending on invoice`,
    };
  }
  if (dispatchQty > availableStock + 0.0001) {
    return {
      valid: false,
      pendingAfter: pending,
      error: `Insufficient stock: requested ${dispatchQty}, available ${availableStock}`,
    };
  }
  return { valid: true, pendingAfter: roundQty(pending - dispatchQty) };
}

export function deriveInvoiceDispatchStatus(
  items: Array<{ quantity: number; dispatched_quantity: number }>
): 'Pending' | 'Partially Dispatched' | 'Fully Dispatched' {
  const totalInvoiced = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalDispatched = items.reduce((sum, item) => sum + item.dispatched_quantity, 0);
  if (totalDispatched <= 0.0001) return 'Pending';
  if (totalDispatched + 0.0001 >= totalInvoiced) return 'Fully Dispatched';
  return 'Partially Dispatched';
}

/**
 * Computes raw material requirements for a BOM and planned output quantity, including wastage %.
 */
export function calculateBomRequirements(
  bomOutputQty: number,
  plannedQty: number,
  components: Array<{
    raw_material_id: number;
    quantity_required: number;
    wastage_percent: number;
    available_stock: number;
    unit_cost: number;
  }>
) {
  if (bomOutputQty <= 0 || plannedQty <= 0) {
    throw new Error('BOM output quantity and planned production quantity must be positive');
  }
  const factor = plannedQty / bomOutputQty;
  return components.map((c) => {
    const baseQty = c.quantity_required * factor;
    const wastageQty = baseQty * (c.wastage_percent / 100);
    const totalRequired = roundQty(baseQty + wastageQty);
    const shortage = Math.max(0, roundQty(totalRequired - c.available_stock));
    const estimatedCost = fromPaise(Math.round(totalRequired * toPaise(c.unit_cost)));
    return {
      raw_material_id: c.raw_material_id,
      base_qty: roundQty(baseQty),
      wastage_qty: roundQty(wastageQty),
      required_qty: totalRequired,
      available_stock: roundQty(c.available_stock),
      shortage_qty: shortage,
      is_sufficient: shortage <= 0.0001,
      estimated_cost: estimatedCost,
    };
  });
}

/**
 * Computes Customer Outstanding strictly from posted transactions:
 * Opening Receivable + Sales Invoices - Credit Notes - Allocated Collections
 */
export function calculateCustomerOutstanding(params: {
  openingReceivable: number;
  postedInvoicesTotal: number;
  creditNotesTotal: number;
  allocatedCollectionsTotal: number;
}): number {
  const paise =
    toPaise(params.openingReceivable) +
    toPaise(params.postedInvoicesTotal) -
    toPaise(params.creditNotesTotal) -
    toPaise(params.allocatedCollectionsTotal);
  return fromPaise(paise);
}

/**
 * Computes Supplier Outstanding strictly from posted transactions:
 * Opening Payable + Purchase Bills - Debit Notes - Allocated Supplier Payments
 */
export function calculateSupplierOutstanding(params: {
  openingPayable: number;
  postedBillsTotal: number;
  debitNotesTotal: number;
  allocatedPaymentsTotal: number;
}): number {
  const paise =
    toPaise(params.openingPayable) +
    toPaise(params.postedBillsTotal) -
    toPaise(params.debitNotesTotal) -
    toPaise(params.allocatedPaymentsTotal);
  return fromPaise(paise);
}

/**
 * Validates receipt or supplier payment allocations against total amount and per-document balances.
 */
export function validateAllocations(
  totalAmount: number,
  allocations: Array<{ target_id: number; allocated_amount: number; target_balance_due: number }>
): { valid: boolean; totalAllocated: number; unallocated: number; error?: string } {
  const totalPaise = toPaise(totalAmount);
  if (totalPaise <= 0) {
    return { valid: false, totalAllocated: 0, unallocated: 0, error: 'Payment amount must be greater than zero' };
  }

  let allocatedPaise = 0;
  for (const alloc of allocations) {
    const aPaise = toPaise(alloc.allocated_amount);
    const duePaise = toPaise(alloc.target_balance_due);
    if (aPaise <= 0) {
      return { valid: false, totalAllocated: fromPaise(allocatedPaise), unallocated: fromPaise(totalPaise - allocatedPaise), error: 'Allocation amount must be greater than zero' };
    }
    if (aPaise > duePaise) {
      return {
        valid: false,
        totalAllocated: fromPaise(allocatedPaise),
        unallocated: fromPaise(totalPaise - allocatedPaise),
        error: `Allocation ${fromPaise(aPaise)} exceeds document balance due ${fromPaise(duePaise)}`,
      };
    }
    allocatedPaise += aPaise;
  }

  if (allocatedPaise > totalPaise) {
    return {
      valid: false,
      totalAllocated: fromPaise(allocatedPaise),
      unallocated: 0,
      error: `Total allocated ${fromPaise(allocatedPaise)} exceeds receipt/payment amount ${fromPaise(totalPaise)}`,
    };
  }

  return {
    valid: true,
    totalAllocated: fromPaise(allocatedPaise),
    unallocated: fromPaise(totalPaise - allocatedPaise),
  };
}

/**
 * Enforces double-entry accounting rule: total debits MUST equal total credits in exact paise.
 */
export function validateBalancedJournal(
  lines: Array<{ account_id: number; debit: number; credit: number }>
): { valid: boolean; totalDebit: number; totalCredit: number; error?: string } {
  if (lines.length < 2) {
    return { valid: false, totalDebit: 0, totalCredit: 0, error: 'A journal entry requires at least two lines' };
  }
  let debitPaise = 0;
  let creditPaise = 0;
  for (const line of lines) {
    const d = toPaise(line.debit);
    const c = toPaise(line.credit);
    if (d < 0 || c < 0) {
      return { valid: false, totalDebit: fromPaise(debitPaise), totalCredit: fromPaise(creditPaise), error: 'Debit and credit values cannot be negative' };
    }
    if (d > 0 && c > 0) {
      return { valid: false, totalDebit: fromPaise(debitPaise), totalCredit: fromPaise(creditPaise), error: 'A single journal line cannot have both debit and credit amounts' };
    }
    if (d === 0 && c === 0) {
      return { valid: false, totalDebit: fromPaise(debitPaise), totalCredit: fromPaise(creditPaise), error: 'Each journal line must have a positive debit or credit amount' };
    }
    debitPaise += d;
    creditPaise += c;
  }
  if (debitPaise !== creditPaise) {
    return {
      valid: false,
      totalDebit: fromPaise(debitPaise),
      totalCredit: fromPaise(creditPaise),
      error: `Journal is out of balance: Debits (${fromPaise(debitPaise)}) do not equal Credits (${fromPaise(creditPaise)})`,
    };
  }
  return { valid: true, totalDebit: fromPaise(debitPaise), totalCredit: fromPaise(creditPaise) };
}

/**
 * Reconciles stock ledger movements against current balance.
 */
export function reconcileStockLedger(
  movements: Array<{ quantity_in: number; quantity_out: number }>,
  currentBalance: number
): { ledgerBalance: number; currentBalance: number; reconciled: boolean; difference: number } {
  const sum = movements.reduce((acc, m) => acc + m.quantity_in - m.quantity_out, 0);
  const ledgerBalance = roundQty(sum);
  const roundedCurrent = roundQty(currentBalance);
  const diff = roundQty(roundedCurrent - ledgerBalance);
  return {
    ledgerBalance,
    currentBalance: roundedCurrent,
    reconciled: Math.abs(diff) <= 0.0001,
    difference: diff,
  };
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function intToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(num / 10000000);
  num %= 10000000;
  const lakh = Math.floor(num / 100000);
  num %= 100000;
  const thousand = Math.floor(num / 1000);
  num %= 1000;
  const hundred = Math.floor(num / 100);
  const rest = num % 100;

  if (crore) parts.push(`${intToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(twoDigitsToWords(rest));
  return parts.join(' ').trim();
}

/**
 * Converts an INR amount to Indian Rupee words (supports Crores, Lakhs, Thousands, Paise).
 */
export function amountInWordsINR(amount: number): string {
  const totalPaise = Math.abs(toPaise(amount));
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  const rupeeWords = intToIndianWords(rupees);
  if (paise > 0) {
    return `Indian Rupee ${rupeeWords} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `Indian Rupee ${rupeeWords} Only`;
}
