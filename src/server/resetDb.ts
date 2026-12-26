import 'dotenv/config';
import { db, ensureDbReady } from './db';

async function resetForFirstTimeSignup() {
  await ensureDbReady();

  const tables = [
    'sales_return_items',
    'sales_returns',
    'journal_entry_lines',
    'journal_entries',
    'complaints',
    'followup_activities',
    'followups',
    'payment_allocations',
    'supplier_payments',
    'receipt_allocations',
    'customer_receipts',
    'production_receipts',
    'material_returns',
    'material_issues',
    'production_orders',
    'bom_items',
    'boms',
    'stock_transfers',
    'stock_adjustments',
    'stock_movements',
    'stock_balances',
    'purchase_returns',
    'purchase_bill_items',
    'purchase_bills',
    'goods_receipt_items',
    'goods_receipts',
    'purchase_order_items',
    'purchase_orders',
    'dispatch_items',
    'dispatches',
    'sales_invoice_items',
    'sales_invoices',
    'sales_order_items',
    'sales_orders',
    'product_price_history',
    'products',
    'parties',
    'audit_logs',
    'user_sessions',
    'users',
  ];

  for (const t of tables) {
    await db.exec(`DELETE FROM ${t}`);
  }

  // Reset document sequence counters to 1
  await db.exec('UPDATE document_sequences SET next_number = 1');

  // Mark setup_completed = false so First-Time Business Setup & Admin Signup appears
  await db
    .prepare("INSERT INTO app_settings (key, value) VALUES ('setup_completed', 'false') ON CONFLICT (key) DO UPDATE SET value = 'false'")
    .run();

  console.log('Database cleared! Ready for First-Time Business Setup & Admin Signup.');
  await db.close();
}

resetForFirstTimeSignup().catch((err) => {
  console.error('Failed to reset database:', err);
  process.exit(1);
});
