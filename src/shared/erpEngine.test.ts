import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toPaise,
  fromPaise,
  computeLineTotals,
  computeDocumentTotals,
  validateInvoiceAgainstOrder,
  validateDispatchQuantity,
  deriveInvoiceDispatchStatus,
  calculateBomRequirements,
  calculateCustomerOutstanding,
  calculateSupplierOutstanding,
  validateAllocations,
  validateBalancedJournal,
  reconcileStockLedger,
  hasPermission,
} from './erpEngine';

test('exact paise conversion avoids floating-point drift', () => {
  assert.equal(toPaise(19.99), 1999);
  assert.equal(fromPaise(toPaise(0.1) + toPaise(0.2)), 0.3);
});

test('document GST totals split CGST/SGST for intra-state and IGST for inter-state', () => {
  const lines = [
    { quantity: 10, unit_price: 450, discount: 100, tax_rate: 18 },
    { quantity: 5, unit_price: 120.5, discount: 0, tax_rate: 12 },
  ];
  const intra = computeDocumentTotals(lines, false, 0, true);
  assert.equal(intra.subtotal, 5102.5);
  assert.equal(intra.discount, 100);
  assert.equal(intra.taxableAmount, 5002.5);
  assert.equal(intra.igst, 0);
  assert.equal(fromPaise(toPaise(intra.cgst) + toPaise(intra.sgst)), intra.taxAmount);
  assert.equal(
    fromPaise(toPaise(intra.taxableAmount) + toPaise(intra.taxAmount) + toPaise(intra.roundOff)),
    intra.grandTotal
  );

  const inter = computeDocumentTotals(lines, true, 0, false);
  assert.equal(inter.cgst, 0);
  assert.equal(inter.sgst, 0);
  assert.equal(inter.igst, inter.taxAmount);
});

test('line computation rejects zero or negative quantity and excessive discount', () => {
  assert.throws(() => computeLineTotals({ quantity: 0, unit_price: 100, discount: 0, tax_rate: 18 }));
  assert.throws(() => computeLineTotals({ quantity: 2, unit_price: 100, discount: 250, tax_rate: 18 }));
});

test('cannot invoice more than remaining sales order quantity', () => {
  const ok = validateInvoiceAgainstOrder(100, 40, 60);
  assert.equal(ok.valid, true);
  assert.equal(ok.remainingAfter, 0);

  const over = validateInvoiceAgainstOrder(100, 40, 61);
  assert.equal(over.valid, false);
  assert.match(over.error ?? '', /only 60 remaining/i);
});

test('separate dispatch enforces both pending invoice qty and available stock', () => {
  const validPartial = validateDispatchQuantity(50, 20, 15, 100);
  assert.equal(validPartial.valid, true);
  assert.equal(validPartial.pendingAfter, 15);

  const exceedPending = validateDispatchQuantity(50, 20, 35, 100);
  assert.equal(exceedPending.valid, false);
  assert.match(exceedPending.error ?? '', /only 30 pending/i);

  const exceedStock = validateDispatchQuantity(50, 20, 25, 10);
  assert.equal(exceedStock.valid, false);
  assert.match(exceedStock.error ?? '', /insufficient stock/i);
});

test('invoice dispatch status transitions accurately from Pending to Partial to Fully Dispatched', () => {
  assert.equal(deriveInvoiceDispatchStatus([{ quantity: 10, dispatched_quantity: 0 }]), 'Pending');
  assert.equal(
    deriveInvoiceDispatchStatus([
      { quantity: 10, dispatched_quantity: 4 },
      { quantity: 5, dispatched_quantity: 0 },
    ]),
    'Partially Dispatched'
  );
  assert.equal(
    deriveInvoiceDispatchStatus([
      { quantity: 10, dispatched_quantity: 10 },
      { quantity: 5, dispatched_quantity: 5 },
    ]),
    'Fully Dispatched'
  );
});

test('BOM material requirements incorporate scaling factor, wastage percentage, and shortage detection', () => {
  const reqs = calculateBomRequirements(10, 50, [
    { raw_material_id: 1, quantity_required: 2, wastage_percent: 5, available_stock: 15, unit_cost: 200 },
    { raw_material_id: 2, quantity_required: 4, wastage_percent: 0, available_stock: 12, unit_cost: 50 },
  ]);
  assert.equal(reqs[0].base_qty, 10);
  assert.equal(reqs[0].wastage_qty, 0.5);
  assert.equal(reqs[0].required_qty, 10.5);
  assert.equal(reqs[0].is_sufficient, true);
  assert.equal(reqs[0].estimated_cost, 2100);

  assert.equal(reqs[1].required_qty, 20);
  assert.equal(reqs[1].shortage_qty, 8);
  assert.equal(reqs[1].is_sufficient, false);
});

test('customer and supplier outstanding calculations reconcile strictly to posted transactions', () => {
  assert.equal(
    calculateCustomerOutstanding({
      openingReceivable: 15000,
      postedInvoicesTotal: 85000.5,
      creditNotesTotal: 2500.5,
      allocatedCollectionsTotal: 42000,
    }),
    55500
  );

  assert.equal(
    calculateSupplierOutstanding({
      openingPayable: 10000,
      postedBillsTotal: 60000,
      debitNotesTotal: 5000,
      allocatedPaymentsTotal: 25000,
    }),
    40000
  );
});

test('multi-invoice receipt allocation rejects over-allocation and tracks unallocated advance', () => {
  const ok = validateAllocations(50000, [
    { target_id: 1, allocated_amount: 20000, target_balance_due: 20000 },
    { target_id: 2, allocated_amount: 15000, target_balance_due: 30000 },
  ]);
  assert.equal(ok.valid, true);
  assert.equal(ok.totalAllocated, 35000);
  assert.equal(ok.unallocated, 15000);

  const overReceipt = validateAllocations(30000, [
    { target_id: 1, allocated_amount: 20000, target_balance_due: 25000 },
    { target_id: 2, allocated_amount: 15000, target_balance_due: 20000 },
  ]);
  assert.equal(overReceipt.valid, false);

  const overInvoice = validateAllocations(50000, [
    { target_id: 1, allocated_amount: 25000, target_balance_due: 20000 },
  ]);
  assert.equal(overInvoice.valid, false);
});

test('double-entry journal validation enforces strict debit === credit balance', () => {
  const balanced = validateBalancedJournal([
    { account_id: 1, debit: 12500.75, credit: 0 },
    { account_id: 2, debit: 0, credit: 10000 },
    { account_id: 3, debit: 0, credit: 2500.75 },
  ]);
  assert.equal(balanced.valid, true);
  assert.equal(balanced.totalDebit, 12500.75);

  const unbalanced = validateBalancedJournal([
    { account_id: 1, debit: 1000, credit: 0 },
    { account_id: 2, debit: 0, credit: 999.99 },
  ]);
  assert.equal(unbalanced.valid, false);
});

test('stock ledger reconciles movements against current stock balance', () => {
  const rec = reconcileStockLedger(
    [
      { quantity_in: 100, quantity_out: 0 },
      { quantity_in: 50, quantity_out: 0 },
      { quantity_in: 0, quantity_out: 30 },
      { quantity_in: 5, quantity_out: 0 },
    ],
    125
  );
  assert.equal(rec.reconciled, true);
  assert.equal(rec.ledgerBalance, 125);
});

test('RBAC role permissions match specification security boundaries', () => {
  assert.equal(hasPermission('Admin', 'settings.write'), true);
  assert.equal(hasPermission('Sales Staff', 'sales.write'), true);
  assert.equal(hasPermission('Sales Staff', 'sales.cancel'), false);
  assert.equal(hasPermission('Store Keeper', 'dispatch.write'), true);
  assert.equal(hasPermission('Store Keeper', 'sales.write'), false);
  assert.equal(hasPermission('Accountant', 'accounts.write'), true);
  assert.equal(hasPermission('Accountant', 'inventory.write'), false);
  assert.equal(hasPermission('Viewer', 'sales.write'), false);
});
