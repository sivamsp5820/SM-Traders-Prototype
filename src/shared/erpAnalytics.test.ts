import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReceivablesAging,
  escapeCsvCell,
  sanitizeSearchQuery,
  sortAndFilterRows,
  validateLineDocumentDraft,
  validatePartyDraft,
  validateReceiptDraft,
  validateStockAdjustmentDraft,
} from './erpAnalytics';

describe('computeReceivablesAging', () => {
  it('assigns posted unpaid invoices to 0-30, 31-60, 61-90, and 90+ day buckets with exact reconciliation', () => {
    const summary = computeReceivablesAging(
      [
        {
          id: 1,
          invoice_number: 'INV-01',
          party_id: 10,
          party_name: 'Deccan BuildMart',
          invoice_date: '2026-11-20',
          due_date: '2026-12-05', // Not yet due -> 0-30 bucket, not overdue
          balance_due: 10000.5,
          status: 'Posted',
        },
        {
          id: 2,
          invoice_number: 'INV-02',
          party_id: 10,
          party_name: 'Deccan BuildMart',
          invoice_date: '2026-10-01',
          due_date: '2026-10-15', // 45 days overdue -> 31-60 bucket
          balance_due: 25000.25,
          status: 'Posted',
        },
        {
          id: 3,
          invoice_number: 'INV-03',
          party_id: 11,
          party_name: 'Apex Infrastructure',
          invoice_date: '2026-08-25',
          due_date: '2026-09-15', // 75 days overdue -> 61-90 bucket
          balance_due: 40000,
          status: 'Posted',
        },
        {
          id: 4,
          invoice_number: 'INV-04',
          party_id: 12,
          party_name: 'Kaveri Civil',
          invoice_date: '2026-07-01',
          due_date: '2026-08-01', // 120 days overdue -> 90+ bucket
          balance_due: 15000,
          status: 'Posted',
        },
        {
          id: 5,
          invoice_number: 'INV-05',
          party_id: 12,
          party_name: 'Kaveri Civil',
          invoice_date: '2026-07-01',
          due_date: '2026-08-01',
          balance_due: 99999,
          status: 'Cancelled', // Ignored
        },
      ],
      '2026-11-29'
    );

    assert.equal(summary.total_outstanding, 90000.75);
    assert.equal(summary.total_overdue, 80000.25);
    assert.equal(summary.buckets[0].key, '0-30');
    assert.equal(summary.buckets[0].amount, 10000.5);
    assert.equal(summary.buckets[1].key, '31-60');
    assert.equal(summary.buckets[1].amount, 25000.25);
    assert.equal(summary.buckets[2].key, '61-90');
    assert.equal(summary.buckets[2].amount, 40000);
    assert.equal(summary.buckets[3].key, '90+');
    assert.equal(summary.buckets[3].amount, 15000);

    // Oldest overdue customer comes first
    assert.equal(summary.overdue_customers[0].party_name, 'Kaveri Civil');
    assert.equal(summary.overdue_customers[0].bucket, '90+');
    assert.equal(summary.overdue_customers[1].party_name, 'Apex Infrastructure');
    assert.equal(summary.overdue_customers[2].party_name, 'Deccan BuildMart');
    assert.equal(summary.overdue_customers[2].invoice_count, 2);
  });
});

describe('sanitizeSearchQuery', () => {
  it('trims, escapes LIKE wildcards, and caps query length', () => {
    const res = sanitizeSearchQuery('  50%_discount\\test  ');
    assert.equal(res.query, '50%_discount\\test');
    assert.equal(res.likePattern, '%50\\%\\_discount\\\\test%');

    const long = sanitizeSearchQuery('a'.repeat(120));
    assert.equal(long.query.length, 80);
  });
});

describe('sortAndFilterRows', () => {
  const sample = [
    { code: 'INV-10', party: 'Beta Traders', status: 'Unpaid', amount: 2500 },
    { code: 'INV-2', party: 'Alpha Metals', status: 'Paid', amount: 9000 },
    { code: 'INV-1', party: 'Gamma Steel', status: 'Unpaid', amount: 1200 },
  ];

  it('filters by status and search text and sorts numerically descending', () => {
    const out = sortAndFilterRows(sample, {
      search: 'inv',
      searchFields: [(r) => r.code, (r) => r.party],
      statusValue: 'Unpaid',
      statusAccessor: (r) => r.status,
      sortKey: 'amount',
      sortDir: 'desc',
      sortAccessors: { amount: (r) => r.amount },
    });
    assert.equal(out.length, 2);
    assert.equal(out[0].code, 'INV-10');
    assert.equal(out[1].code, 'INV-1');
  });

  it('uses numeric-aware locale sorting for document numbers', () => {
    const out = sortAndFilterRows(sample, {
      sortKey: 'code',
      sortDir: 'asc',
      sortAccessors: { code: (r) => r.code },
    });
    assert.deepEqual(
      out.map((r) => r.code),
      ['INV-1', 'INV-2', 'INV-10']
    );
  });
});

describe('escapeCsvCell', () => {
  it('neutralizes spreadsheet formula prefixes while keeping signed numbers intact', () => {
    assert.equal(escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
    assert.equal(escapeCsvCell('+cmd|calc'), "'+cmd|calc");
    assert.equal(escapeCsvCell(-450.75), '-450.75');
    assert.equal(escapeCsvCell('SM, "Traders"'), '"SM, ""Traders"""');
  });
});

describe('form validators', () => {
  it('validates party drafts including GSTIN and mobile digits', () => {
    const bad = validatePartyDraft({
      name: '',
      mobile: '123',
      email: 'not-an-email',
      gstin: 'BADGST',
      credit_limit: -5,
      credit_days: 500,
    });
    assert.ok(bad.name);
    assert.ok(bad.mobile);
    assert.ok(bad.email);
    assert.ok(bad.gstin);
    assert.ok(bad.credit_limit);
    assert.ok(bad.credit_days);

    const good = validatePartyDraft({
      name: 'Apex Builders',
      mobile: '9840112233',
      email: 'accounts@apex.in',
      gstin: '33AABCS1429B1Z5',
      credit_limit: 250000,
      credit_days: 30,
    });
    assert.deepEqual(good, {});
  });

  it('validates line documents, receipts, and stock adjustments', () => {
    const badDoc = validateLineDocumentDraft({
      party_id: '',
      doc_date: '',
      items: [{ product_id: 1, quantity: 0, unit_price: 100 }],
    });
    assert.ok(badDoc.party_id);
    assert.ok(badDoc.doc_date);
    assert.ok(badDoc.items);

    const badReceipt = validateReceiptDraft({
      party_id: 1,
      amount: 1000,
      date: '2026-11-29',
      allocationsTotal: 1500,
    });
    assert.ok(badReceipt.allocations);

    const badAdj = validateStockAdjustmentDraft({
      product_id: 1,
      warehouse_id: 1,
      quantity: 0,
      reason: '   ',
    });
    assert.ok(badAdj.quantity);
    assert.ok(badAdj.reason);
  });
});
