import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import pg from 'pg';
import {
  computeDocumentTotals,
  computeLineTotals,
  deriveInvoiceDispatchStatus,
  fromPaise,
  roundQty,
  toPaise,
  validateBalancedJournal,
} from '../shared/erpEngine';

// Ensure PostgreSQL BIGINT (20) and NUMERIC (1700) return JS numbers
pg.types.setTypeParser(20, (val: string) => Number(val));
pg.types.setTypeParser(1700, (val: string) => Number(val));

export interface PgRunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface PgAdapter {
  exec(sql: string): Promise<void>;
  prepare(sql: string): {
    run(...params: unknown[]): Promise<PgRunResult>;
    get(...params: unknown[]): Promise<unknown>;
    all(...params: unknown[]): Promise<unknown[]>;
  };
  transaction<T>(fn: () => Promise<T>): () => Promise<T>;
  close(): Promise<void>;
}

const NO_ID_TABLES = new Set(['app_settings', 'user_sessions']);

function convertPlaceholders(sql: string): string {
  let out = '';
  let idx = 1;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      out += `$${idx++}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function maybeAddReturningId(sql: string): string {
  const trimmed = sql.trim();
  const match = /^INSERT\s+INTO\s+([a-zA-Z0-9_]+)/i.exec(trimmed);
  if (!match) return sql;
  const table = match[1].toLowerCase();
  if (NO_ID_TABLES.has(table) || /\bRETURNING\b/i.test(trimmed)) {
    return sql;
  }
  return `${trimmed.replace(/;+$/, '')} RETURNING id`;
}

function getConfiguredSchema(): string {
  const schema = (process.env.PG_SCHEMA || '').trim();
  if (!schema) return '';
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) {
    throw new Error(`Invalid PG_SCHEMA "${schema}". Use letters, numbers, and underscores only.`);
  }
  return schema;
}

function createPgAdapter(): PgAdapter {
  let pool: pg.Pool;
  const pgSchema = getConfiguredSchema();
  if (process.env.USE_PG_MEM === '1') {
    const req = createRequire(import.meta.url);
    const { newDb } = req('pg-mem') as typeof import('pg-mem');
    const mem = newDb();
    const MemPool = mem.adapters.createPg().Pool;
    pool = new MemPool() as unknown as pg.Pool;
  } else {
    const connectionString =
      process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/sm_traders_erp';
    pool = new pg.Pool({
      connectionString,
      ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
      max: Number(process.env.PG_POOL_MAX || 20),
      connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 10000),
      options: pgSchema ? `-c search_path=${pgSchema}` : undefined,
    });
  }

  type TxContext = {
    client: pg.PoolClient;
    depth: number;
    enqueue: <R>(task: () => Promise<R>) => Promise<R>;
  };
  const txStore = new AsyncLocalStorage<TxContext>();

  const query = async (sql: string, params: unknown[] = []) => {
    const ctx = txStore.getStore();
    if (ctx) {
      return ctx.enqueue(() => ctx.client.query(sql, params));
    }
    return pool.query(sql, params);
  };

  return {
    async exec(sql: string) {
      await query(sql);
    },
    prepare(sql: string) {
      const pgSql = convertPlaceholders(sql);
      return {
        async run(...params: unknown[]): Promise<PgRunResult> {
          const finalSql = maybeAddReturningId(pgSql);
          const res = await query(finalSql, params);
          return {
            changes: res.rowCount ?? 0,
            lastInsertRowid: Number(res.rows?.[0]?.id ?? 0),
          };
        },
        async get(...params: unknown[]) {
          const res = await query(pgSql, params);
          return res.rows[0];
        },
        async all(...params: unknown[]) {
          const res = await query(pgSql, params);
          return res.rows;
        },
      };
    },
    transaction<T>(fn: () => Promise<T>): () => Promise<T> {
      return async () => {
        const existing = txStore.getStore();
        if (existing) {
          const sp = `sp_${existing.depth}`;
          await existing.enqueue(() => existing.client.query(`SAVEPOINT ${sp}`));
          try {
            const res = await txStore.run(
              { client: existing.client, depth: existing.depth + 1, enqueue: existing.enqueue },
              fn
            );
            await existing.enqueue(() => existing.client.query(`RELEASE SAVEPOINT ${sp}`));
            return res;
          } catch (err) {
            await existing.enqueue(() => existing.client.query(`ROLLBACK TO SAVEPOINT ${sp}`));
            await existing.enqueue(() => existing.client.query(`RELEASE SAVEPOINT ${sp}`));
            throw err;
          }
        }
        const client = await pool.connect();
        let tail: Promise<unknown> = Promise.resolve();
        const enqueue = <R>(task: () => Promise<R>): Promise<R> => {
          const next = tail.then(task, task);
          tail = next.catch(() => {});
          return next;
        };
        try {
          await enqueue(() => client.query('BEGIN'));
          const res = await txStore.run({ client, depth: 1, enqueue }, fn);
          await enqueue(() => client.query('COMMIT'));
          return res;
        } catch (err) {
          try {
            await enqueue(() => client.query('ROLLBACK'));
          } catch {
            // ignore rollback error
          }
          throw err;
        } finally {
          client.release();
        }
      };
    },
    async close() {
      await pool.end();
    },
  };
}

export const db = createPgAdapter();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, original] = stored.split(':');
  if (!salt || !original) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(original, 'hex');
  if (candidate.length !== target.length) return false;
  return crypto.timingSafeEqual(candidate, target);
}

export async function nextDocNumber(docType: string): Promise<string> {
  const row = (await db
    .prepare(
      'UPDATE document_sequences SET next_number = next_number + 1 WHERE doc_type = ? RETURNING prefix, next_number - 1 AS current_number, pad_length'
    )
    .get(docType)) as { prefix: string; current_number: number; pad_length: number } | undefined;

  if (!row) {
    throw new Error(`Document sequence not configured for ${docType}`);
  }
  return `${row.prefix}${String(row.current_number).padStart(row.pad_length, '0')}`;
}

export async function recordAudit(
  actor: string,
  action: string,
  moduleName: string,
  referenceNumber: string,
  details: string
) {
  await db
    .prepare(
      `INSERT INTO audit_logs (actor, action, module_name, reference_number, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(actor, action, moduleName, referenceNumber, details, new Date().toISOString());
}

export async function getAccountIdByCode(code: string): Promise<number> {
  const row = (await db.prepare('SELECT id FROM chart_of_accounts WHERE code = ?').get(code)) as
    | { id: number }
    | undefined;
  if (!row) throw new Error(`Account code ${code} not found in Chart of Accounts`);
  return row.id;
}

export async function getStockBalance(productId: number, warehouseId: number): Promise<number> {
  const row = (await db
    .prepare('SELECT quantity FROM stock_balances WHERE product_id = ? AND warehouse_id = ?')
    .get(productId, warehouseId)) as { quantity: number } | undefined;
  return row ? roundQty(row.quantity) : 0;
}

export async function postStockMovement(params: {
  product_id: number;
  warehouse_id: number;
  transaction_type: string;
  transaction_id: number;
  reference_number: string;
  quantity_in: number;
  quantity_out: number;
  movement_date: string;
  remarks: string;
  created_by: string;
  allowNegative?: boolean;
}) {
  const current = await getStockBalance(params.product_id, params.warehouse_id);
  const nextBal = roundQty(current + params.quantity_in - params.quantity_out);
  if (!params.allowNegative && nextBal < -0.0001) {
    const prod = (await db.prepare('SELECT product_name FROM products WHERE id = ?').get(params.product_id)) as
      | { product_name: string }
      | undefined;
    throw new Error(
      `Insufficient stock for ${prod?.product_name ?? 'Product #' + params.product_id}: available ${current}, requested ${params.quantity_out}`
    );
  }

  await db
    .prepare(
      `INSERT INTO stock_balances (product_id, warehouse_id, quantity, reserved_quantity, updated_at)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(product_id, warehouse_id) DO UPDATE SET
         quantity = EXCLUDED.quantity,
         updated_at = EXCLUDED.updated_at`
    )
    .run(params.product_id, params.warehouse_id, nextBal, new Date().toISOString());

  await db
    .prepare(
      `INSERT INTO stock_movements (
        product_id, warehouse_id, transaction_type, transaction_id, reference_number,
        quantity_in, quantity_out, balance_after, movement_date, remarks, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.product_id,
      params.warehouse_id,
      params.transaction_type,
      params.transaction_id,
      params.reference_number,
      roundQty(params.quantity_in),
      roundQty(params.quantity_out),
      nextBal,
      params.movement_date,
      params.remarks,
      params.created_by,
      new Date().toISOString()
    );
  return nextBal;
}

export async function postBalancedJournal(params: {
  voucher_type: string;
  entry_date: string;
  reference_number: string;
  narration: string;
  created_by: string;
  lines: Array<{
    account_id: number;
    party_id?: number | null;
    debit: number;
    credit: number;
    description: string;
  }>;
}) {
  const check = validateBalancedJournal(params.lines);
  if (!check.valid) {
    throw new Error(check.error ?? 'Journal entry is not balanced');
  }
  const voucherNo = await nextDocNumber('JOURNAL');
  const res = await db
    .prepare(
      `INSERT INTO journal_entries (voucher_number, voucher_type, entry_date, reference_number, narration, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, 'Posted', ?, ?)`
    )
    .run(
      voucherNo,
      params.voucher_type,
      params.entry_date,
      params.reference_number,
      params.narration,
      params.created_by,
      new Date().toISOString()
    );
  const entryId = Number(res.lastInsertRowid);
  const insertLine = await db.prepare(
    `INSERT INTO journal_entry_lines (journal_entry_id, account_id, party_id, debit, credit, description)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const line of params.lines) {
    await insertLine.run(
      entryId,
      line.account_id,
      line.party_id ?? null,
      fromPaise(toPaise(line.debit)),
      fromPaise(toPaise(line.credit)),
      line.description
    );
  }
  return { id: entryId, voucher_number: voucherNo };
}

export async function initSchema() {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS document_sequences (
      id SERIAL PRIMARY KEY,
      doc_type TEXT UNIQUE NOT NULL,
      label TEXT NOT NULL,
      prefix TEXT NOT NULL,
      next_number INTEGER NOT NULL DEFAULT 1,
      pad_length INTEGER NOT NULL DEFAULT 4
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      module_name TEXT NOT NULL,
      reference_number TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_categories (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      code TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS units (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      code TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS tax_rates (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      rate DOUBLE PRECISION NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS warehouses (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      code TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS transporters (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS payment_modes (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      account_code TEXT NOT NULL DEFAULT '1020',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS expense_categories (
      id SERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS parties (
      id SERIAL PRIMARY KEY,
      party_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      party_type TEXT NOT NULL,
      contact_person TEXT NOT NULL DEFAULT '',
      mobile TEXT NOT NULL DEFAULT '',
      alternate_mobile TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      shipping_address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT 'Tamil Nadu',
      pincode TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      opening_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
      balance_type TEXT NOT NULL DEFAULT 'Receivable',
      credit_limit DOUBLE PRECISION NOT NULL DEFAULT 0,
      credit_days INTEGER NOT NULL DEFAULT 30,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      product_code TEXT UNIQUE NOT NULL,
      product_name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES product_categories(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      product_type TEXT NOT NULL,
      hsn_code TEXT NOT NULL DEFAULT '',
      purchase_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      selling_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      mrp DOUBLE PRECISION NOT NULL DEFAULT 0,
      gst_rate DOUBLE PRECISION NOT NULL DEFAULT 18,
      reorder_level DOUBLE PRECISION NOT NULL DEFAULT 10,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_price_history (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id),
      old_purchase_price DOUBLE PRECISION NOT NULL,
      new_purchase_price DOUBLE PRECISION NOT NULL,
      old_selling_price DOUBLE PRECISION NOT NULL,
      new_selling_price DOUBLE PRECISION NOT NULL,
      changed_by TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_orders (
      id SERIAL PRIMARY KEY,
      order_number TEXT UNIQUE NOT NULL,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      order_date TEXT NOT NULL,
      expected_delivery_date TEXT NOT NULL,
      billing_address TEXT NOT NULL DEFAULT '',
      delivery_address TEXT NOT NULL DEFAULT '',
      subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      tax_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      grand_total DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Approved',
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_order_items (
      id SERIAL PRIMARY KEY,
      sales_order_id INTEGER NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      ordered_quantity DOUBLE PRECISION NOT NULL,
      invoiced_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      unit_price DOUBLE PRECISION NOT NULL,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      tax_rate DOUBLE PRECISION NOT NULL DEFAULT 18,
      total DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_invoices (
      id SERIAL PRIMARY KEY,
      invoice_number TEXT UNIQUE NOT NULL,
      invoice_type TEXT NOT NULL DEFAULT 'GST_TAX_INVOICE',
      party_id INTEGER NOT NULL REFERENCES parties(id),
      sales_order_id INTEGER REFERENCES sales_orders(id),
      invoice_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      place_of_supply TEXT NOT NULL DEFAULT 'Tamil Nadu (33)',
      billing_address TEXT NOT NULL DEFAULT '',
      shipping_address TEXT NOT NULL DEFAULT '',
      subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      taxable_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      cgst DOUBLE PRECISION NOT NULL DEFAULT 0,
      sgst DOUBLE PRECISION NOT NULL DEFAULT 0,
      igst DOUBLE PRECISION NOT NULL DEFAULT 0,
      round_off DOUBLE PRECISION NOT NULL DEFAULT 0,
      grand_total DOUBLE PRECISION NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'Unpaid',
      dispatch_status TEXT NOT NULL DEFAULT 'Pending',
      status TEXT NOT NULL DEFAULT 'Posted',
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_invoice_items (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
      sales_order_item_id INTEGER REFERENCES sales_order_items(id),
      product_id INTEGER NOT NULL REFERENCES products(id),
      quantity DOUBLE PRECISION NOT NULL,
      dispatched_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      unit_price DOUBLE PRECISION NOT NULL,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      tax_rate DOUBLE PRECISION NOT NULL DEFAULT 18,
      taxable_amount DOUBLE PRECISION NOT NULL,
      total DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dispatches (
      id SERIAL PRIMARY KEY,
      dispatch_number TEXT UNIQUE NOT NULL,
      invoice_id INTEGER NOT NULL REFERENCES sales_invoices(id),
      party_id INTEGER NOT NULL REFERENCES parties(id),
      dispatch_date TEXT NOT NULL,
      transporter_id INTEGER REFERENCES transporters(id),
      vehicle_number TEXT NOT NULL DEFAULT '',
      driver_name TEXT NOT NULL DEFAULT '',
      lr_number TEXT NOT NULL DEFAULT '',
      eway_bill_number TEXT NOT NULL DEFAULT '',
      delivery_address TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Dispatched',
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dispatch_items (
      id SERIAL PRIMARY KEY,
      dispatch_id INTEGER NOT NULL REFERENCES dispatches(id) ON DELETE CASCADE,
      invoice_item_id INTEGER NOT NULL REFERENCES sales_invoice_items(id),
      product_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      quantity DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id SERIAL PRIMARY KEY,
      po_number TEXT UNIQUE NOT NULL,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      order_date TEXT NOT NULL,
      expected_delivery_date TEXT NOT NULL,
      subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      tax_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      grand_total DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Approved',
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_order_items (
      id SERIAL PRIMARY KEY,
      purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      ordered_quantity DOUBLE PRECISION NOT NULL,
      received_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      unit_price DOUBLE PRECISION NOT NULL,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      tax_rate DOUBLE PRECISION NOT NULL DEFAULT 18,
      total DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS goods_receipts (
      id SERIAL PRIMARY KEY,
      grn_number TEXT UNIQUE NOT NULL,
      purchase_order_id INTEGER REFERENCES purchase_orders(id),
      party_id INTEGER NOT NULL REFERENCES parties(id),
      receipt_date TEXT NOT NULL,
      supplier_challan TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Confirmed',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS goods_receipt_items (
      id SERIAL PRIMARY KEY,
      goods_receipt_id INTEGER NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
      po_item_id INTEGER REFERENCES purchase_order_items(id),
      product_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      quantity DOUBLE PRECISION NOT NULL,
      unit_price DOUBLE PRECISION NOT NULL,
      quality_status TEXT NOT NULL DEFAULT 'Accepted'
    );

    CREATE TABLE IF NOT EXISTS purchase_bills (
      id SERIAL PRIMARY KEY,
      bill_number TEXT UNIQUE NOT NULL,
      supplier_invoice_number TEXT NOT NULL,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      purchase_order_id INTEGER REFERENCES purchase_orders(id),
      goods_receipt_id INTEGER REFERENCES goods_receipts(id),
      bill_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      tax_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      additional_charges DOUBLE PRECISION NOT NULL DEFAULT 0,
      grand_total DOUBLE PRECISION NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'Unpaid',
      status TEXT NOT NULL DEFAULT 'Posted',
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_bill_items (
      id SERIAL PRIMARY KEY,
      purchase_bill_id INTEGER NOT NULL REFERENCES purchase_bills(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      quantity DOUBLE PRECISION NOT NULL,
      unit_price DOUBLE PRECISION NOT NULL,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      tax_rate DOUBLE PRECISION NOT NULL DEFAULT 18,
      total DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_returns (
      id SERIAL PRIMARY KEY,
      return_number TEXT UNIQUE NOT NULL,
      purchase_bill_id INTEGER REFERENCES purchase_bills(id),
      party_id INTEGER NOT NULL REFERENCES parties(id),
      product_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      return_date TEXT NOT NULL,
      quantity DOUBLE PRECISION NOT NULL,
      rate DOUBLE PRECISION NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_balances (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      reserved_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(product_id, warehouse_id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      transaction_type TEXT NOT NULL,
      transaction_id INTEGER NOT NULL,
      reference_number TEXT NOT NULL,
      quantity_in DOUBLE PRECISION NOT NULL DEFAULT 0,
      quantity_out DOUBLE PRECISION NOT NULL DEFAULT 0,
      balance_after DOUBLE PRECISION NOT NULL,
      movement_date TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id SERIAL PRIMARY KEY,
      adjustment_number TEXT UNIQUE NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      adjustment_type TEXT NOT NULL,
      quantity DOUBLE PRECISION NOT NULL,
      reason TEXT NOT NULL,
      adjustment_date TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_transfers (
      id SERIAL PRIMARY KEY,
      transfer_number TEXT UNIQUE NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products(id),
      from_warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      to_warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      quantity DOUBLE PRECISION NOT NULL,
      transfer_date TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS boms (
      id SERIAL PRIMARY KEY,
      bom_code TEXT UNIQUE NOT NULL,
      finished_product_id INTEGER NOT NULL REFERENCES products(id),
      version TEXT NOT NULL DEFAULT '1.0',
      output_quantity DOUBLE PRECISION NOT NULL DEFAULT 1,
      effective_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bom_items (
      id SERIAL PRIMARY KEY,
      bom_id INTEGER NOT NULL REFERENCES boms(id) ON DELETE CASCADE,
      raw_material_id INTEGER NOT NULL REFERENCES products(id),
      quantity_required DOUBLE PRECISION NOT NULL,
      wastage_percent DOUBLE PRECISION NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS production_orders (
      id SERIAL PRIMARY KEY,
      production_number TEXT UNIQUE NOT NULL,
      finished_product_id INTEGER NOT NULL REFERENCES products(id),
      bom_id INTEGER NOT NULL REFERENCES boms(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      planned_quantity DOUBLE PRECISION NOT NULL,
      completed_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      rejected_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      wastage_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      planned_start_date TEXT NOT NULL,
      planned_completion_date TEXT NOT NULL,
      actual_start_date TEXT,
      actual_completion_date TEXT,
      estimated_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
      actual_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Planned',
      responsible_user TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS material_issues (
      id SERIAL PRIMARY KEY,
      issue_number TEXT UNIQUE NOT NULL,
      production_order_id INTEGER NOT NULL REFERENCES production_orders(id),
      raw_material_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      quantity DOUBLE PRECISION NOT NULL,
      unit_cost DOUBLE PRECISION NOT NULL,
      issue_date TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS material_returns (
      id SERIAL PRIMARY KEY,
      return_number TEXT UNIQUE NOT NULL,
      production_order_id INTEGER NOT NULL REFERENCES production_orders(id),
      raw_material_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      quantity DOUBLE PRECISION NOT NULL,
      return_date TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS production_receipts (
      id SERIAL PRIMARY KEY,
      receipt_number TEXT UNIQUE NOT NULL,
      production_order_id INTEGER NOT NULL REFERENCES production_orders(id),
      finished_product_id INTEGER NOT NULL REFERENCES products(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      accepted_quantity DOUBLE PRECISION NOT NULL,
      rejected_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      wastage_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
      labour_overhead_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
      receipt_date TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_receipts (
      id SERIAL PRIMARY KEY,
      receipt_number TEXT UNIQUE NOT NULL,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      receipt_date TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      payment_mode TEXT NOT NULL,
      reference_number TEXT NOT NULL DEFAULT '',
      cheque_details TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS receipt_allocations (
      id SERIAL PRIMARY KEY,
      receipt_id INTEGER NOT NULL REFERENCES customer_receipts(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL REFERENCES sales_invoices(id),
      allocated_amount DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id SERIAL PRIMARY KEY,
      payment_number TEXT UNIQUE NOT NULL,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      payment_date TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      payment_mode TEXT NOT NULL,
      reference_number TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_allocations (
      id SERIAL PRIMARY KEY,
      payment_id INTEGER NOT NULL REFERENCES supplier_payments(id) ON DELETE CASCADE,
      purchase_bill_id INTEGER NOT NULL REFERENCES purchase_bills(id),
      allocated_amount DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS followups (
      id SERIAL PRIMARY KEY,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      followup_category TEXT NOT NULL,
      communication_type TEXT NOT NULL,
      reference_type TEXT NOT NULL DEFAULT 'Other',
      reference_id TEXT NOT NULL DEFAULT '',
      assigned_staff TEXT NOT NULL,
      scheduled_date TEXT NOT NULL,
      next_followup_date TEXT,
      priority TEXT NOT NULL DEFAULT 'Normal',
      status TEXT NOT NULL DEFAULT 'Open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS followup_activities (
      id SERIAL PRIMARY KEY,
      followup_id INTEGER NOT NULL REFERENCES followups(id) ON DELETE CASCADE,
      activity_date TEXT NOT NULL,
      discussion TEXT NOT NULL,
      outcome TEXT NOT NULL,
      next_followup_date TEXT,
      created_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id SERIAL PRIMARY KEY,
      complaint_number TEXT UNIQUE NOT NULL,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'Normal',
      status TEXT NOT NULL DEFAULT 'Open',
      assigned_staff TEXT NOT NULL,
      resolution TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS chart_of_accounts (
      id SERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL,
      sub_type TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS journal_entries (
      id SERIAL PRIMARY KEY,
      voucher_number TEXT UNIQUE NOT NULL,
      voucher_type TEXT NOT NULL,
      entry_date TEXT NOT NULL,
      reference_number TEXT NOT NULL DEFAULT '',
      narration TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Posted',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS journal_entry_lines (
      id SERIAL PRIMARY KEY,
      journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
      account_id INTEGER NOT NULL REFERENCES chart_of_accounts(id),
      party_id INTEGER REFERENCES parties(id),
      debit DOUBLE PRECISION NOT NULL DEFAULT 0,
      credit DOUBLE PRECISION NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS sales_returns (
      id SERIAL PRIMARY KEY,
      return_number TEXT UNIQUE NOT NULL,
      sales_invoice_id INTEGER NOT NULL REFERENCES sales_invoices(id),
      party_id INTEGER NOT NULL REFERENCES parties(id),
      warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
      return_date TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Posted',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_return_items (
      id SERIAL PRIMARY KEY,
      sales_return_id INTEGER NOT NULL REFERENCES sales_returns(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      quantity DOUBLE PRECISION NOT NULL,
      unit_price DOUBLE PRECISION NOT NULL,
      tax_rate DOUBLE PRECISION NOT NULL DEFAULT 5,
      total DOUBLE PRECISION NOT NULL
    );
  `);

  const ensureColumn = async (table: string, col: string, def: string) => {
    const cols = (await db.prepare(`SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?`).all(table)) as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      await db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  };
  await ensureColumn('sales_invoices', 'invoice_type', "TEXT NOT NULL DEFAULT 'GST_TAX_INVOICE'");
  await ensureColumn('sales_invoices', 'place_of_supply', "TEXT NOT NULL DEFAULT 'Tamil Nadu (33)'");
  await ensureColumn('sales_invoices', 'shipping_same_as_billing', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn('sales_orders', 'shipping_same_as_billing', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn('parties', 'shipping_same_as_billing', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn('parties', 'region_code', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('parties', 'is_npa', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn('parties', 'is_return_flag', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn('parties', 'legal_name', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('parties', 'address_line2', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('parties', 'landmark', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn('parties', 'gst_type', "TEXT NOT NULL DEFAULT 'Registered'");
  await ensureColumn('parties', 'tax_preference', "TEXT NOT NULL DEFAULT 'Taxable'");
  await ensureColumn('products', 'tax_preference', "TEXT NOT NULL DEFAULT 'Taxable'");
  await ensureColumn('dispatches', 'freight_type', "TEXT NOT NULL DEFAULT 'To-Pay'");
  await ensureColumn('dispatches', 'total_boxes', 'INTEGER NOT NULL DEFAULT 0');

  // Replace legacy electrical placeholder categories if present on existing DBs
  const legacyCatMap: Array<[string, string, string]> = [
    ['RM-STL', 'Asafoetida Raw Materials', 'RM-ASA'],
    ['RM-FST', 'Packaging Materials', 'PK-MAT'],
    ['FG-ENC', 'Semi-Finished Goods', 'SF-ASA'],
    ['FG-PNL', 'Finished Goods (Kayapodi / Perungayam)', 'FG-KAY'],
    ['TR-ELC', 'Trading Goods', 'TR-GEN'],
  ];
  for (const [oldCode, newName, newCode] of legacyCatMap) {
    await db.prepare('UPDATE product_categories SET name = ?, code = ? WHERE code = ?').run(newName, newCode, oldCode);
  }

  // Ensure new sequences & SM Traders Virudhunagar defaults exist on existing DBs
  const seqCount = ((await db.prepare('SELECT COUNT(*) as c FROM document_sequences').get()) as { c: number }).c;
  if (seqCount > 0) {
    await db.prepare(
      'INSERT INTO document_sequences (doc_type, label, prefix, next_number, pad_length) VALUES (?, ?, ?, ?, ?) ON CONFLICT (doc_type) DO NOTHING'
    ).run('CASH_BILL', 'Cash Bill', 'CASH-2627-', 1, 4);
    await db.prepare(
      'INSERT INTO document_sequences (doc_type, label, prefix, next_number, pad_length) VALUES (?, ?, ?, ?, ?) ON CONFLICT (doc_type) DO NOTHING'
    ).run('SALES_RETURN', 'Sales Return', 'SR-2627-', 1, 4);
    await db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING').run('setup_completed', 'true');
  }
  const settingDefaults: Array<[string, string]> = [
    ['company_tamil_tagline', 'கூட்டு பெருங்காயம் உற்பத்தியாளர்'],
    ['thirukkural_quote', 'அறனீனும் இன்பமும் ஈனும் திறனறிந்து தீதின்றி வந்த பொருள்'],
    ['bank_name', 'Union Bank Of India, Virudhunagar'],
    ['bank_account_name', 'SM TRADERS'],
    ['bank_account_number', '561505080000004'],
    ['bank_ifsc', 'UBIN0556157'],
    ['gpay_number', '9488419915'],
    ['jurisdiction_text', 'Subject to Virudhunagar / Madurai Jurisdiction'],
    ['paper_size', 'A5'],
  ];
  const insSetting = await db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING');
  for (const [k, v] of settingDefaults) await insSetting.run(k, v);
}

export async function seedIfEmpty() {
  const existing = await db.prepare('SELECT COUNT(*) as c FROM parties').get() as { c: number };
  const coa = await db.prepare('SELECT COUNT(*) as c FROM chart_of_accounts').get() as { c: number };
  if (existing.c > 0 || coa.c > 0) return;

  const seedTx = db.transaction(async () => {
    const now = new Date().toISOString();

    // App Settings (SM Traders — Virudhunagar Asafoetida Manufacturer)
    const settings: Array<[string, string]> = [
      ['company_name', 'SM Traders'],
      ['company_tagline', 'Manufacturer of Asafoetida'],
      ['company_tamil_tagline', 'கூட்டு பெருங்காயம் உற்பத்தியாளர்'],
      ['thirukkural_quote', 'அறனீனும் இன்பமும் ஈனும் திறனறிந்து தீதின்றி வந்த பொருள்'],
      ['company_address', '1/218/4, Kooraikundu Road, Opp. To Amala Match Works, Kooraikundu, Virudhunagar, Tamil Nadu - 626003'],
      ['company_state', 'Tamil Nadu'],
      ['company_gstin', '33CLGPS0110L1ZB'],
      ['company_phone', '94884 19915 · 86670 10858'],
      ['company_email', 'smtradersvpt@gmail.com'],
      ['bank_name', 'Union Bank Of India, Virudhunagar'],
      ['bank_account_name', 'SM TRADERS'],
      ['bank_account_number', '561505080000004'],
      ['bank_ifsc', 'UBIN0556157'],
      ['gpay_number', '9488419915'],
      ['jurisdiction_text', 'Subject to Virudhunagar / Madurai Jurisdiction'],
      ['financial_year', '2026-27'],
      ['communication_types', JSON.stringify(['Telephone', 'Grievance', 'Complaint', 'Email', 'In-Person Visit'])],
      ['paper_size', 'A5'],
      ['setup_completed', 'false'],
    ];
    const insertSetting = await db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value');
    for (const [k, v] of settings) await insertSetting.run(k, v);

    // Document sequences
    const seqs = [
      ['SALES_ORDER', 'Sales Order', 'SO-2627-', 1, 4],
      ['SALES_INVOICE', 'Sales Invoice', 'INV-2627-', 1, 4],
      ['CASH_BILL', 'Cash Bill', 'CASH-2627-', 1, 4],
      ['SALES_RETURN', 'Sales Return', 'SR-2627-', 1, 4],
      ['DISPATCH', 'Dispatch Challan', 'DSP-2627-', 1, 4],
      ['PURCHASE_ORDER', 'Purchase Order', 'PO-2627-', 1, 4],
      ['GOODS_RECEIPT', 'Goods Receipt (GRN)', 'GRN-2627-', 1, 4],
      ['PURCHASE_BILL', 'Purchase Bill', 'PB-2627-', 1, 4],
      ['PURCHASE_RETURN', 'Purchase Return', 'PR-2627-', 1, 4],
      ['PRODUCTION_ORDER', 'Production Order', 'PRD-2627-', 1, 4],
      ['MATERIAL_ISSUE', 'Material Issue', 'MI-2627-', 1, 4],
      ['MATERIAL_RETURN', 'Material Return', 'MR-2627-', 1, 4],
      ['PRODUCTION_RECEIPT', 'Production Receipt', 'PRCP-2627-', 1, 4],
      ['CUSTOMER_RECEIPT', 'Customer Receipt', 'RCT-2627-', 1, 4],
      ['SUPPLIER_PAYMENT', 'Supplier Payment', 'PAY-2627-', 1, 4],
      ['STOCK_ADJUSTMENT', 'Stock Adjustment', 'ADJ-2627-', 1, 4],
      ['STOCK_TRANSFER', 'Stock Transfer', 'TRF-2627-', 1, 4],
      ['COMPLAINT', 'Complaint', 'CMP-2627-', 1, 4],
      ['JOURNAL', 'Accounting Voucher', 'JV-2627-', 1, 4],
    ];
    const insertSeq = db.prepare(
      'INSERT INTO document_sequences (doc_type, label, prefix, next_number, pad_length) VALUES (?, ?, ?, ?, ?)'
    );
    for (const s of seqs) await insertSeq.run(...s);

    // Users (all 8 roles represented)
    const defaultPw = process.env.ERP_DEFAULT_PASSCODE || 'smtraders@2026';
    const pwHash = hashPassword(defaultPw);
    const users = [
      ['Suresh Murugan', 'admin', 'suresh@smtraders.in', 'Admin'],
      ['Meenakshi Sundaram', 'manager', 'meenakshi@smtraders.in', 'Manager'],
      ['Karthik Raj', 'sales', 'karthik@smtraders.in', 'Sales Staff'],
      ['Prakash Natarajan', 'purchase', 'prakash@smtraders.in', 'Purchase Staff'],
      ['Vignesh Kumar', 'store', 'vignesh@smtraders.in', 'Store Keeper'],
      ['Lakshmi Narayanan', 'accounts', 'lakshmi@smtraders.in', 'Accountant'],
      ['Deepa Krishnan', 'followup', 'deepa@smtraders.in', 'Follow-up Staff'],
      ['Arjun Audit', 'viewer', 'audit@smtraders.in', 'Viewer'],
    ];
    const insertUser = db.prepare(
      'INSERT INTO users (name, username, email, role, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
    );
    for (const [name, username, email, role] of users) {
      await insertUser.run(name, username, email, role, pwHash, now);
    }

    // Chart of Accounts
    const accounts = [
      ['1010', 'Cash in Hand', 'Asset', 'Cash'],
      ['1020', 'HDFC Bank Current A/c', 'Asset', 'Bank'],
      ['1100', 'Accounts Receivable (Debtors)', 'Asset', 'Receivable'],
      ['1200', 'Inventory Asset', 'Asset', 'Inventory'],
      ['1300', 'Input GST Receivable', 'Asset', 'Tax'],
      ['2000', 'Accounts Payable (Creditors)', 'Liability', 'Payable'],
      ['2100', 'Output GST Payable', 'Liability', 'Tax'],
      ['3000', 'Owner Capital Account', 'Equity', 'Capital'],
      ['3100', 'Opening Balance Equity', 'Equity', 'Equity'],
      ['4000', 'Sales Revenue', 'Income', 'Sales'],
      ['5000', 'Purchase & Raw Material Cost', 'Expense', 'COGS'],
      ['5100', 'Manufacturing Labour & Overheads', 'Expense', 'COGS'],
      ['5200', 'Freight & Logistics Expense', 'Expense', 'Operating'],
      ['5300', 'Factory Power & Utilities', 'Expense', 'Operating'],
      ['5400', 'Office & Administrative Expense', 'Expense', 'Operating'],
    ];
    const insertAcc = db.prepare(
      'INSERT INTO chart_of_accounts (code, name, account_type, sub_type) VALUES (?, ?, ?, ?)'
    );
    for (const a of accounts) await insertAcc.run(...a);

    // Masters: Categories, Units, Tax Rates, Warehouses, Transporters, Payment Modes, Expense Categories
    const categories = [
      ['Asafoetida Raw Materials', 'RM-ASA'],
      ['Packaging Materials', 'PK-MAT'],
      ['Semi-Finished Goods', 'SF-ASA'],
      ['Finished Goods (Kayapodi / Perungayam)', 'FG-KAY'],
      ['Trading Goods', 'TR-GEN'],
    ];
    for (const [n, c] of categories) {
      await db.prepare('INSERT INTO product_categories (name, code) VALUES (?, ?)').run(n, c);
    }

    const units = [
      ['Nos', 'NOS'],
      ['Kilogram', 'KG'],
      ['Box', 'BOX'],
      ['Meter', 'MTR'],
      ['Sheet', 'SHT'],
      ['Litre', 'LTR'],
    ];
    for (const [n, c] of units) {
      await db.prepare('INSERT INTO units (name, code) VALUES (?, ?)').run(n, c);
    }

    const taxRates = [
      ['GST 0% (Exempt)', 0],
      ['GST 5%', 5],
      ['GST 12%', 12],
      ['GST 18%', 18],
      ['GST 28%', 28],
    ];
    for (const [n, r] of taxRates) {
      await db.prepare('INSERT INTO tax_rates (name, rate) VALUES (?, ?)').run(n, r);
    }

    const warehouses = [
      ['Main Factory Godown', 'WH-MAIN', 'Ambattur Unit 1, Chennai'],
      ['Raw Material Yard', 'WH-RAW', 'Ambattur Yard B, Chennai'],
      ['Trading Dispatch Hub', 'WH-TRD', 'Guindy Depot, Chennai'],
    ];
    for (const [n, c, l] of warehouses) {
      await db.prepare('INSERT INTO warehouses (name, code, location) VALUES (?, ?, ?)').run(n, c, l);
    }

    const transporters = [
      ['KPN Parcel & Logistics', '+91 98401 11220', '33AAACK9120A1Z2'],
      ['Southern Freight Carriers', '+91 98409 44551', '33AABCS7781B1Z9'],
      ['Sri Balaji Roadlines', '+91 94441 88902', '33AADCS2134F1Z7'],
    ];
    for (const [n, c, g] of transporters) {
      await db.prepare('INSERT INTO transporters (name, contact, gstin) VALUES (?, ?, ?)').run(n, c, g);
    }

    const payModes = [
      ['Bank Transfer (NEFT/RTGS)', '1020'],
      ['UPI', '1020'],
      ['Cheque', '1020'],
      ['Cash', '1010'],
    ];
    for (const [n, acc] of payModes) {
      await db.prepare('INSERT INTO payment_modes (name, account_code) VALUES (?, ?)').run(n, acc);
    }

    const expCats = ['Freight & Logistics', 'Factory Power & Utilities', 'Office & Administrative', 'Machine Maintenance'];
    for (const n of expCats) {
      await db.prepare('INSERT INTO expense_categories (name) VALUES (?)').run(n);
    }

    // Parties (Customers, Suppliers, Both)
    const partiesData = [
      [
        'CUST-001',
        'Sri Murugan Electricals & Switchgear',
        'Customer',
        'Ramesh Babu',
        '9840123456',
        '9840123457',
        'purchase@srimuruganelectricals.in',
        '18 Mount Road, Guindy',
        '18 Mount Road, Guindy, Chennai - 600032',
        'Chennai',
        'Tamil Nadu',
        '600032',
        '33AABCS1122A1Z4',
        45000,
        'Receivable',
        500000,
        30,
      ],
      [
        'CUST-002',
        'Kaveri Industrial Automation Pvt Ltd',
        'Customer',
        'Anitha Selvam',
        '9894511223',
        '',
        'procurement@kaveri-auto.in',
        'Plot 74, Peelamedu Industrial Corridor',
        'Plot 74, Peelamedu, Coimbatore - 641004',
        'Coimbatore',
        'Tamil Nadu',
        '641004',
        '33AAACK6645D1Z8',
        28000,
        'Receivable',
        600000,
        45,
      ],
      [
        'CUST-003',
        'Deccan Power Systems LLP',
        'Customer',
        'Vikram Reddy',
        '9980177654',
        '',
        'orders@deccanpower.co.in',
        'Unit 9, Peenya Industrial Area Phase 2',
        'Unit 9, Peenya Phase 2, Bengaluru - 560058',
        'Bengaluru',
        'Karnataka',
        '560058',
        '29AABCD4410K1Z1',
        0,
        'Receivable',
        400000,
        30,
      ],
      [
        'SUPP-001',
        'Bharat Steel & Alloys Corp',
        'Supplier',
        'Harishankar Mehta',
        '9841099887',
        '',
        'sales@bharatsteel.in',
        'No. 5, Broadway Iron Market',
        'No. 5, Broadway, Chennai - 600108',
        'Chennai',
        'Tamil Nadu',
        '600108',
        '33AABCB5560E1Z3',
        32000,
        'Payable',
        0,
        30,
      ],
      [
        'SUPP-002',
        'Precision Fasteners India',
        'Supplier',
        'Senthil Nathan',
        '9789033445',
        '',
        'dispatch@precisionfasteners.in',
        '112 Hosur SIPCOT Phase 1',
        '112 Hosur SIPCOT Phase 1 - 635126',
        'Hosur',
        'Tamil Nadu',
        '635126',
        '33AADCP9088H1Z5',
        18000,
        'Payable',
        0,
        30,
      ],
      [
        'BOTH-001',
        'Southern Engineering & Hardware Mart',
        'Both',
        'Gopalakrishnan V',
        '9443266778',
        '',
        'trade@southernhardware.in',
        '88 West Masi Street',
        '88 West Masi Street, Madurai - 625001',
        'Madurai',
        'Tamil Nadu',
        '625001',
        '33AABCS3901M1Z2',
        12000,
        'Receivable',
        350000,
        30,
      ],
    ];
    const insertParty = await db.prepare(`
      INSERT INTO parties (
        party_code, name, party_type, contact_person, mobile, alternate_mobile, email,
        address, shipping_address, city, state, pincode, gstin,
        opening_balance, balance_type, credit_limit, credit_days, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of partiesData) {
      await insertParty.run(...p, now, now);
    }

    // Products (Raw Materials, Finished Goods, Trading Products)
    const productsData = [
      // id 1: Raw Material
      ['RM-CRCA-16', 'CRCA Mild Steel Sheet 16G (8x4 ft)', 1, 5, 'Raw Material', '7209', 1850, 2150, 2300, 18, 25],
      // id 2: Raw Material
      ['RM-PCOAT-GY', 'Epoxy Powder Coating Granules (RAL 7035)', 1, 2, 'Raw Material', '3907', 420, 500, 550, 18, 40],
      // id 3: Raw Material
      ['RM-BOLT-M8', 'SS304 Hex Flange Bolts M8x25 (Pack 100)', 2, 3, 'Raw Material', '7318', 240, 310, 350, 18, 30],
      // id 4: Raw Material
      ['RM-LOCK-CAM', 'Industrial Quarter-Turn Cam Lock Assembly', 2, 1, 'Raw Material', '8301', 95, 135, 150, 18, 50],
      // id 5: Finished Good
      ['FG-ENC-6040', 'IP65 Wall-Mount Control Enclosure 600x400x210', 3, 1, 'Finished Good', '8538', 3200, 4850, 5400, 18, 15],
      // id 6: Finished Good
      ['FG-PNL-DB12', '12-Way Heavy-Duty Distribution Panel Box', 4, 1, 'Finished Good', '8537', 2100, 3250, 3600, 18, 20],
      // id 7: Trading Product
      ['TR-MCB-63A', '3-Pole 63A C-Curve Industrial MCB', 5, 1, 'Trading Product', '8536', 680, 960, 1120, 18, 40],
      // id 8: Trading Product
      ['TR-CBL-4C', '4-Core 6 sq.mm Armoured Copper Cable', 5, 4, 'Trading Product', '8544', 285, 395, 440, 18, 120],
    ];
    const insertProduct = db.prepare(`
      INSERT INTO products (
        product_code, product_name, category_id, unit_id, product_type, hsn_code,
        purchase_price, selling_price, mrp, gst_rate, reorder_level, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const pr of productsData) {
      await insertProduct.run(...pr, now, now);
    }

    // Opening Accounting Entry (Cash, Bank, Opening Receivables, Opening Inventory vs Payables & Owner Capital)
    const cashAcc = await getAccountIdByCode('1010');
    const bankAcc = await getAccountIdByCode('1020');
    const arAcc = await getAccountIdByCode('1100');
    const invAcc = await getAccountIdByCode('1200');
    const inputGstAcc = await getAccountIdByCode('1300');
    const apAcc = await getAccountIdByCode('2000');
    const outputGstAcc = await getAccountIdByCode('2100');
    const capitalAcc = await getAccountIdByCode('3000');
    const salesAcc = await getAccountIdByCode('4000');
    const purchaseAcc = await getAccountIdByCode('5000');
    const powerAcc = await getAccountIdByCode('5300');

    // Opening Stock Posting (via Stock Ledger!)
    const openingStocks: Array<[number, number, number]> = [
      [1, 2, 110], // CRCA sheets in Raw Material Yard
      [2, 2, 160], // Powder coating in Raw Material Yard
      [3, 2, 85],  // Bolts in Raw Material Yard
      [4, 2, 140], // Cam locks in Raw Material Yard
      [5, 1, 42],  // IP65 Enclosure in Main Factory Godown
      [6, 1, 36],  // 12-Way Panel Box in Main Factory Godown
      [7, 3, 28],  // 63A MCB in Trading Hub (below reorder 40 -> Low stock alert!)
      [8, 3, 450], // Armoured Cable in Trading Hub
    ];
    let openingInvValuePaise = 0;
    for (const [prodId, whId, qty] of openingStocks) {
      await postStockMovement({
        product_id: prodId,
        warehouse_id: whId,
        transaction_type: 'Opening Stock',
        transaction_id: 0,
        reference_number: 'OPEN-2627',
        quantity_in: qty,
        quantity_out: 0,
        movement_date: '2026-04-01',
        remarks: 'FY 2026-27 Approved Opening Stock',
        created_by: 'Suresh Murugan',
      });
      const pRow = await db.prepare('SELECT purchase_price FROM products WHERE id = ?').get(prodId) as { purchase_price: number };
      openingInvValuePaise += Math.round(qty * toPaise(pRow.purchase_price));
    }
    const openingInvValue = fromPaise(openingInvValuePaise);
    const openingCash = 185000;
    const openingBank = 840000;
    const openingArTotal = 45000 + 28000 + 12000; // 85,000
    const openingApTotal = 32000 + 18000; // 50,000
    const openingCapital = fromPaise(
      toPaise(openingCash) + toPaise(openingBank) + toPaise(openingArTotal) + openingInvValuePaise - toPaise(openingApTotal)
    );

    await postBalancedJournal({
      voucher_type: 'Opening',
      entry_date: '2026-04-01',
      reference_number: 'OPEN-2627',
      narration: 'FY 2026-27 Approved Opening Balances (Cash, Bank, Inventory, Party Sub-ledgers)',
      created_by: 'Suresh Murugan',
      lines: [
        { account_id: cashAcc, debit: openingCash, credit: 0, description: 'Opening Cash in Hand' },
        { account_id: bankAcc, debit: openingBank, credit: 0, description: 'Opening HDFC Current Account' },
        { account_id: invAcc, debit: openingInvValue, credit: 0, description: 'Opening Stock Valuation' },
        { account_id: arAcc, party_id: 1, debit: 45000, credit: 0, description: 'Opening Receivable - Sri Murugan Electricals' },
        { account_id: arAcc, party_id: 2, debit: 28000, credit: 0, description: 'Opening Receivable - Kaveri Automation' },
        { account_id: arAcc, party_id: 6, debit: 12000, credit: 0, description: 'Opening Receivable - Southern Engineering' },
        { account_id: apAcc, party_id: 4, debit: 0, credit: 32000, description: 'Opening Payable - Bharat Steel' },
        { account_id: apAcc, party_id: 5, debit: 0, credit: 18000, description: 'Opening Payable - Precision Fasteners' },
        { account_id: capitalAcc, debit: 0, credit: openingCapital, description: 'Opening Owner Capital' },
      ],
    });

    // BOMs (for Finished Goods 5 and 6)
    const bom1Res = await db.prepare(
        `INSERT INTO boms (bom_code, finished_product_id, version, output_quantity, effective_date, is_active, created_at)
         VALUES ('BOM-ENC-6040-V1', 5, '1.0', 1, '2026-04-01', 1, ?)`
      )
      .run(now);
    const bom1Id = Number(bom1Res.lastInsertRowid);
    await db.prepare('INSERT INTO bom_items (bom_id, raw_material_id, quantity_required, wastage_percent) VALUES (?, ?, ?, ?)').run(bom1Id, 1, 1.2, 5);
    await db.prepare('INSERT INTO bom_items (bom_id, raw_material_id, quantity_required, wastage_percent) VALUES (?, ?, ?, ?)').run(bom1Id, 2, 0.8, 3);
    await db.prepare('INSERT INTO bom_items (bom_id, raw_material_id, quantity_required, wastage_percent) VALUES (?, ?, ?, ?)').run(bom1Id, 3, 0.25, 0);
    await db.prepare('INSERT INTO bom_items (bom_id, raw_material_id, quantity_required, wastage_percent) VALUES (?, ?, ?, ?)').run(bom1Id, 4, 2, 0);

    const bom2Res = await db.prepare(
        `INSERT INTO boms (bom_code, finished_product_id, version, output_quantity, effective_date, is_active, created_at)
         VALUES ('BOM-PNL-DB12-V1', 6, '1.0', 1, '2026-04-01', 1, ?)`
      )
      .run(now);
    const bom2Id = Number(bom2Res.lastInsertRowid);
    await db.prepare('INSERT INTO bom_items (bom_id, raw_material_id, quantity_required, wastage_percent) VALUES (?, ?, ?, ?)').run(bom2Id, 1, 0.75, 4);
    await db.prepare('INSERT INTO bom_items (bom_id, raw_material_id, quantity_required, wastage_percent) VALUES (?, ?, ?, ?)').run(bom2Id, 2, 0.5, 2);
    await db.prepare('INSERT INTO bom_items (bom_id, raw_material_id, quantity_required, wastage_percent) VALUES (?, ?, ?, ?)').run(bom2Id, 4, 1, 0);

    // Purchase Order + Goods Receipt + Purchase Bill (Bharat Steel)
    const poNo = await nextDocNumber('PURCHASE_ORDER');
    const poItems = [{ product_id: 1, qty: 40, rate: 1850, discount: 0, tax: 18 }];
    const poTot = computeDocumentTotals(
      poItems.map((i) => ({ quantity: i.qty, unit_price: i.rate, discount: i.discount, tax_rate: i.tax })),
      false
    );
    const poRes = await db.prepare(
        `INSERT INTO purchase_orders (po_number, party_id, order_date, expected_delivery_date, subtotal, discount, tax_amount, grand_total, status, remarks, created_by, created_at)
         VALUES (?, 4, '2026-11-05', '2026-11-10', ?, ?, ?, ?, 'Received', 'Monthly CRCA 16G sheet replenishment', 'Prakash Natarajan', ?)`
      )
      .run(poNo, poTot.subtotal, poTot.discount, poTot.taxAmount, poTot.grandTotal, now);
    const poId = Number(poRes.lastInsertRowid);
    const poItemCalc = computeLineTotals({ quantity: 40, unit_price: 1850, discount: 0, tax_rate: 18 });
    const poItemRes = await db.prepare(
        `INSERT INTO purchase_order_items (purchase_order_id, product_id, ordered_quantity, received_quantity, unit_price, discount, tax_rate, total)
         VALUES (?, 1, 40, 40, 1850, 0, 18, ?)`
      )
      .run(poId, poItemCalc.total);
    const poItemId = Number(poItemRes.lastInsertRowid);

    const grnNo = await nextDocNumber('GOODS_RECEIPT');
    const grnRes = await db.prepare(
        `INSERT INTO goods_receipts (grn_number, purchase_order_id, party_id, receipt_date, supplier_challan, remarks, status, created_by, created_at)
         VALUES (?, ?, 4, '2026-11-09', 'BSC-DC-4491', 'Inspected gauge thickness OK', 'Confirmed', 'Vignesh Kumar', ?)`
      )
      .run(grnNo, poId, now);
    const grnId = Number(grnRes.lastInsertRowid);
    await db.prepare(
      `INSERT INTO goods_receipt_items (goods_receipt_id, po_item_id, product_id, warehouse_id, quantity, unit_price, quality_status)
       VALUES (?, ?, 1, 2, 40, 1850, 'Accepted')`
    ).run(grnId, poItemId);

    await postStockMovement({
      product_id: 1,
      warehouse_id: 2,
      transaction_type: 'Purchase Goods Receipt',
      transaction_id: grnId,
      reference_number: grnNo,
      quantity_in: 40,
      quantity_out: 0,
      movement_date: '2026-11-09',
      remarks: `GRN against ${poNo}`,
      created_by: 'Vignesh Kumar',
    });

    const pbNo = await nextDocNumber('PURCHASE_BILL');
    const pbRes = await db.prepare(
        `INSERT INTO purchase_bills (
          bill_number, supplier_invoice_number, party_id, purchase_order_id, goods_receipt_id,
          bill_date, due_date, subtotal, discount, tax_amount, additional_charges, grand_total,
          payment_status, status, notes, created_by, created_at
        ) VALUES (?, 'BSC/26-27/1108', 4, ?, ?, '2026-11-09', '2026-12-09', ?, ?, ?, 0, ?, 'Partial', 'Posted', 'Matched with GRN', 'Prakash Natarajan', ?)`
      )
      .run(pbNo, poId, grnId, poTot.subtotal, poTot.discount, poTot.taxAmount, poTot.grandTotal, now);
    const pbId = Number(pbRes.lastInsertRowid);
    await db.prepare(
      `INSERT INTO purchase_bill_items (purchase_bill_id, product_id, quantity, unit_price, discount, tax_rate, total)
       VALUES (?, 1, 40, 1850, 0, 18, ?)`
    ).run(pbId, poItemCalc.total);

    await postBalancedJournal({
      voucher_type: 'Purchase',
      entry_date: '2026-11-09',
      reference_number: pbNo,
      narration: `Purchase Bill ${pbNo} from Bharat Steel & Alloys Corp`,
      created_by: 'Prakash Natarajan',
      lines: [
        { account_id: purchaseAcc, debit: poTot.taxableAmount, credit: 0, description: 'CRCA Steel Sheets purchase' },
        { account_id: inputGstAcc, debit: poTot.taxAmount, credit: 0, description: 'Input GST 18%' },
        { account_id: apAcc, party_id: 4, debit: 0, credit: poTot.grandTotal, description: `Payable to Bharat Steel (${pbNo})` },
      ],
    });

    // Partial Supplier Payment against PB-2627-0001
    const payNo = await nextDocNumber('SUPPLIER_PAYMENT');
    const payRes = await db.prepare(
        `INSERT INTO supplier_payments (payment_number, party_id, payment_date, amount, payment_mode, reference_number, remarks, created_by, created_at)
         VALUES (?, 4, '2026-11-18', 50000, 'Bank Transfer (NEFT/RTGS)', 'HDFCN26322190441', 'Part payment against CRCA supply', 'Lakshmi Narayanan', ?)`
      )
      .run(payNo, now);
    const payId = Number(payRes.lastInsertRowid);
    await db.prepare('INSERT INTO payment_allocations (payment_id, purchase_bill_id, allocated_amount) VALUES (?, ?, 50000)').run(
      payId,
      pbId
    );
    await postBalancedJournal({
      voucher_type: 'Payment',
      entry_date: '2026-11-18',
      reference_number: payNo,
      narration: `Supplier payment ${payNo} to Bharat Steel`,
      created_by: 'Lakshmi Narayanan',
      lines: [
        { account_id: apAcc, party_id: 4, debit: 50000, credit: 0, description: `Allocated to ${pbNo}` },
        { account_id: bankAcc, debit: 0, credit: 50000, description: 'NEFT paid from HDFC Bank' },
      ],
    });

    // Open Purchase Order 2 (Precision Fasteners - awaiting GRN)
    const po2No = await nextDocNumber('PURCHASE_ORDER');
    const po2Tot = computeDocumentTotals([{ quantity: 60, unit_price: 95, discount: 0, tax_rate: 18 }], false);
    const po2Res = await db.prepare(
        `INSERT INTO purchase_orders (po_number, party_id, order_date, expected_delivery_date, subtotal, discount, tax_amount, grand_total, status, remarks, created_by, created_at)
         VALUES (?, 5, '2026-11-24', '2026-12-02', ?, ?, ?, ?, 'Approved', 'Cam lock assembly replenishment', 'Prakash Natarajan', ?)`
      )
      .run(po2No, po2Tot.subtotal, po2Tot.discount, po2Tot.taxAmount, po2Tot.grandTotal, now);
    await db.prepare(
      `INSERT INTO purchase_order_items (purchase_order_id, product_id, ordered_quantity, received_quantity, unit_price, discount, tax_rate, total)
       VALUES (?, 4, 60, 0, 95, 0, 18, ?)`
    ).run(Number(po2Res.lastInsertRowid), po2Tot.grandTotal);

    // Production Order 1 (Completed) + Production Order 2 (In Progress)
    const prd1No = await nextDocNumber('PRODUCTION_ORDER');
    const prd1Res = await db.prepare(
        `INSERT INTO production_orders (
          production_number, finished_product_id, bom_id, warehouse_id, planned_quantity,
          completed_quantity, rejected_quantity, wastage_quantity,
          planned_start_date, planned_completion_date, actual_start_date, actual_completion_date,
          estimated_cost, actual_cost, status, responsible_user, notes, created_at
        ) VALUES (?, 5, ?, 1, 20, 19, 1, 1.2, '2026-11-10', '2026-11-14', '2026-11-10', '2026-11-14', 58900, 61200, 'Completed', 'Vignesh Kumar', 'Batch #11 IP65 Enclosures', ?)`
      )
      .run(prd1No, bom1Id, now);
    const prd1Id = Number(prd1Res.lastInsertRowid);

    const mi1No = await nextDocNumber('MATERIAL_ISSUE');
    const mi1Res = await db.prepare(
        `INSERT INTO material_issues (issue_number, production_order_id, raw_material_id, warehouse_id, quantity, unit_cost, issue_date, remarks, created_by, created_at)
         VALUES (?, ?, 1, 2, 25.2, 1850, '2026-11-10', 'Issued CRCA sheets for PRD-0001', 'Vignesh Kumar', ?)`
      )
      .run(mi1No, prd1Id, now);
    await postStockMovement({
      product_id: 1,
      warehouse_id: 2,
      transaction_type: 'Material Issue',
      transaction_id: Number(mi1Res.lastInsertRowid),
      reference_number: `${mi1No} (${prd1No})`,
      quantity_in: 0,
      quantity_out: 25.2,
      movement_date: '2026-11-10',
      remarks: `Issued to ${prd1No}`,
      created_by: 'Vignesh Kumar',
    });

    const prcp1No = await nextDocNumber('PRODUCTION_RECEIPT');
    const prcp1Res = await db.prepare(
        `INSERT INTO production_receipts (
          receipt_number, production_order_id, finished_product_id, warehouse_id,
          accepted_quantity, rejected_quantity, wastage_quantity, labour_overhead_cost,
          receipt_date, remarks, created_by, created_at
        ) VALUES (?, ?, 5, 1, 19, 1, 1.2, 4200, '2026-11-14', 'QC passed 19 units, 1 weld defect rejected', 'Vignesh Kumar', ?)`
      )
      .run(prcp1No, prd1Id, now);
    await postStockMovement({
      product_id: 5,
      warehouse_id: 1,
      transaction_type: 'Production Receipt',
      transaction_id: Number(prcp1Res.lastInsertRowid),
      reference_number: `${prcp1No} (${prd1No})`,
      quantity_in: 19,
      quantity_out: 0,
      movement_date: '2026-11-14',
      remarks: `Accepted finished goods from ${prd1No}`,
      created_by: 'Vignesh Kumar',
    });

    // Production Order 2 (In Progress - Materials Issued)
    const prd2No = await nextDocNumber('PRODUCTION_ORDER');
    const prd2Res = await db.prepare(
        `INSERT INTO production_orders (
          production_number, finished_product_id, bom_id, warehouse_id, planned_quantity,
          completed_quantity, rejected_quantity, wastage_quantity,
          planned_start_date, planned_completion_date, actual_start_date, actual_completion_date,
          estimated_cost, actual_cost, status, responsible_user, notes, created_at
        ) VALUES (?, 6, ?, 1, 25, 0, 0, 0, '2026-11-26', '2026-12-03', '2026-11-26', NULL, 44250, 36075, 'In Progress', 'Vignesh Kumar', 'Urgent fabrication for Kaveri order', ?)`
      )
      .run(prd2No, bom2Id, now);
    const prd2Id = Number(prd2Res.lastInsertRowid);
    const mi2No = await nextDocNumber('MATERIAL_ISSUE');
    const mi2Res = await db.prepare(
        `INSERT INTO material_issues (issue_number, production_order_id, raw_material_id, warehouse_id, quantity, unit_cost, issue_date, remarks, created_by, created_at)
         VALUES (?, ?, 1, 2, 19.5, 1850, '2026-11-26', 'Issued CRCA sheets to shop floor', 'Vignesh Kumar', ?)`
      )
      .run(mi2No, prd2Id, now);
    await postStockMovement({
      product_id: 1,
      warehouse_id: 2,
      transaction_type: 'Material Issue',
      transaction_id: Number(mi2Res.lastInsertRowid),
      reference_number: `${mi2No} (${prd2No})`,
      quantity_in: 0,
      quantity_out: 19.5,
      movement_date: '2026-11-26',
      remarks: `Issued to ${prd2No}`,
      created_by: 'Vignesh Kumar',
    });

    // Helper to create seeded Sales Order + Invoice + Optional Dispatch + Journal
    // Sales Cycle 1: Sri Murugan Electricals — Invoiced & Fully Dispatched + Partially Paid
    const so1No = await nextDocNumber('SALES_ORDER');
    const so1Lines = [
      { product_id: 5, quantity: 15, unit_price: 4850, discount: 1250, tax_rate: 18 },
      { product_id: 7, quantity: 10, unit_price: 960, discount: 0, tax_rate: 18 },
    ];
    const so1Tot = computeDocumentTotals(so1Lines, false);
    const so1Res = await db.prepare(
        `INSERT INTO sales_orders (order_number, party_id, order_date, expected_delivery_date, billing_address, delivery_address, subtotal, discount, tax_amount, grand_total, status, notes, created_by, created_at)
         VALUES (?, 1, '2026-11-12', '2026-11-18', '18 Mount Road, Guindy', '18 Mount Road, Guindy, Chennai - 600032', ?, ?, ?, ?, 'Invoiced', 'Standard factory project lot', 'Karthik Raj', ?)`
      )
      .run(so1No, so1Tot.subtotal, so1Tot.discount, so1Tot.taxAmount, so1Tot.grandTotal, now);
    const so1Id = Number(so1Res.lastInsertRowid);
    const so1ItemIds: number[] = [];
    for (const l of so1Lines) {
      const c = computeLineTotals(l);
      const r = await db.prepare(
          `INSERT INTO sales_order_items (sales_order_id, product_id, ordered_quantity, invoiced_quantity, unit_price, discount, tax_rate, total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(so1Id, l.product_id, l.quantity, l.quantity, l.unit_price, l.discount, l.tax_rate, c.total);
      so1ItemIds.push(Number(r.lastInsertRowid));
    }

    const inv1No = await nextDocNumber('SALES_INVOICE');
    const inv1Res = await db.prepare(
        `INSERT INTO sales_invoices (
          invoice_number, party_id, sales_order_id, invoice_date, due_date,
          billing_address, shipping_address, subtotal, discount, taxable_amount,
          cgst, sgst, igst, round_off, grand_total, payment_status, dispatch_status, status, notes, created_by, created_at
        ) VALUES (?, 1, ?, '2026-11-14', '2026-12-14', '18 Mount Road, Guindy', '18 Mount Road, Guindy, Chennai - 600032',
          ?, ?, ?, ?, ?, ?, ?, ?, 'Partial', 'Fully Dispatched', 'Posted', 'Converted from SO-2627-0001', 'Karthik Raj', ?)`
      )
      .run(
        inv1No,
        so1Id,
        so1Tot.subtotal,
        so1Tot.discount,
        so1Tot.taxableAmount,
        so1Tot.cgst,
        so1Tot.sgst,
        so1Tot.igst,
        so1Tot.roundOff,
        so1Tot.grandTotal,
        now
      );
    const inv1Id = Number(inv1Res.lastInsertRowid);
    const inv1ItemIds: number[] = [];
    for (const [idx, l] of so1Lines.entries()) {
      const c = computeLineTotals(l);
      const r = await db.prepare(
          `INSERT INTO sales_invoice_items (invoice_id, sales_order_item_id, product_id, quantity, dispatched_quantity, unit_price, discount, tax_rate, taxable_amount, total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(inv1Id, so1ItemIds[idx], l.product_id, l.quantity, l.quantity, l.unit_price, l.discount, l.tax_rate, c.taxable, c.total);
      inv1ItemIds.push(Number(r.lastInsertRowid));
    }

    await postBalancedJournal({
      voucher_type: 'Sales',
      entry_date: '2026-11-14',
      reference_number: inv1No,
      narration: `Sales Invoice ${inv1No} to Sri Murugan Electricals`,
      created_by: 'Karthik Raj',
      lines: [
        { account_id: arAcc, party_id: 1, debit: so1Tot.grandTotal, credit: 0, description: `Receivable for ${inv1No}` },
        { account_id: salesAcc, debit: 0, credit: fromPaise(toPaise(so1Tot.taxableAmount) + toPaise(so1Tot.roundOff)), description: 'Sales revenue' },
        { account_id: outputGstAcc, debit: 0, credit: so1Tot.taxAmount, description: 'Output CGST + SGST' },
      ],
    });

    // Dispatch 1 for Invoice 1 (Stock deducted ONLY on dispatch!)
    const dsp1No = await nextDocNumber('DISPATCH');
    const dsp1Res = await db.prepare(
        `INSERT INTO dispatches (
          dispatch_number, invoice_id, party_id, dispatch_date, transporter_id,
          vehicle_number, driver_name, lr_number, eway_bill_number, delivery_address, status, remarks, created_by, created_at
        ) VALUES (?, ?, 1, '2026-11-15', 1, 'TN-01-BE-4821', 'Murugesan R', 'KPN-88412', 'EWB-331098451221',
          '18 Mount Road, Guindy, Chennai - 600032', 'Delivered', 'Delivered with signed POD', 'Vignesh Kumar', ?)`
      )
      .run(dsp1No, inv1Id, now);
    const dsp1Id = Number(dsp1Res.lastInsertRowid);
    await db.prepare('INSERT INTO dispatch_items (dispatch_id, invoice_item_id, product_id, warehouse_id, quantity) VALUES (?, ?, 5, 1, 15)').run(
      dsp1Id,
      inv1ItemIds[0]
    );
    await db.prepare('INSERT INTO dispatch_items (dispatch_id, invoice_item_id, product_id, warehouse_id, quantity) VALUES (?, ?, 7, 3, 10)').run(
      dsp1Id,
      inv1ItemIds[1]
    );
    await postStockMovement({
      product_id: 5,
      warehouse_id: 1,
      transaction_type: 'Sales Dispatch',
      transaction_id: dsp1Id,
      reference_number: dsp1No,
      quantity_in: 0,
      quantity_out: 15,
      movement_date: '2026-11-15',
      remarks: `Dispatched against ${inv1No}`,
      created_by: 'Vignesh Kumar',
    });
    await postStockMovement({
      product_id: 7,
      warehouse_id: 3,
      transaction_type: 'Sales Dispatch',
      transaction_id: dsp1Id,
      reference_number: dsp1No,
      quantity_in: 0,
      quantity_out: 10,
      movement_date: '2026-11-15',
      remarks: `Dispatched against ${inv1No}`,
      created_by: 'Vignesh Kumar',
    });

    // Customer Collection 1 against Invoice 1 (₹60,000 partial receipt)
    const rct1No = await nextDocNumber('CUSTOMER_RECEIPT');
    const rct1Res = await db.prepare(
        `INSERT INTO customer_receipts (receipt_number, party_id, receipt_date, amount, payment_mode, reference_number, cheque_details, remarks, created_by, created_at)
         VALUES (?, 1, '2026-11-20', 60000, 'Bank Transfer (NEFT/RTGS)', 'UTR63241988120', '', 'Part settlement against INV-2627-0001', 'Lakshmi Narayanan', ?)`
      )
      .run(rct1No, now);
    await db.prepare('INSERT INTO receipt_allocations (receipt_id, invoice_id, allocated_amount) VALUES (?, ?, 60000)').run(
      Number(rct1Res.lastInsertRowid),
      inv1Id
    );
    await postBalancedJournal({
      voucher_type: 'Receipt',
      entry_date: '2026-11-20',
      reference_number: rct1No,
      narration: `Customer receipt ${rct1No} from Sri Murugan Electricals`,
      created_by: 'Lakshmi Narayanan',
      lines: [
        { account_id: bankAcc, debit: 60000, credit: 0, description: 'NEFT received in HDFC Bank' },
        { account_id: arAcc, party_id: 1, debit: 0, credit: 60000, description: `Allocated to ${inv1No}` },
      ],
    });

    // Sales Cycle 2: Kaveri Industrial Automation — Invoiced & PARTIALLY Dispatched (demonstrates separate partial dispatch!)
    const so2No = await nextDocNumber('SALES_ORDER');
    const so2Lines = [
      { product_id: 6, quantity: 20, unit_price: 3250, discount: 1000, tax_rate: 18 },
      { product_id: 8, quantity: 100, unit_price: 395, discount: 500, tax_rate: 18 },
    ];
    const so2Tot = computeDocumentTotals(so2Lines, false);
    const so2Res = await db.prepare(
        `INSERT INTO sales_orders (order_number, party_id, order_date, expected_delivery_date, billing_address, delivery_address, subtotal, discount, tax_amount, grand_total, status, notes, created_by, created_at)
         VALUES (?, 2, '2026-11-22', '2026-11-30', 'Plot 74, Peelamedu', 'Plot 74, Peelamedu, Coimbatore - 641004', ?, ?, ?, ?, 'Invoiced', 'Deliver in 2 staggered lots', 'Karthik Raj', ?)`
      )
      .run(so2No, so2Tot.subtotal, so2Tot.discount, so2Tot.taxAmount, so2Tot.grandTotal, now);
    const so2Id = Number(so2Res.lastInsertRowid);
    const so2ItemIds: number[] = [];
    for (const l of so2Lines) {
      const c = computeLineTotals(l);
      const r = await db.prepare(
          `INSERT INTO sales_order_items (sales_order_id, product_id, ordered_quantity, invoiced_quantity, unit_price, discount, tax_rate, total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(so2Id, l.product_id, l.quantity, l.quantity, l.unit_price, l.discount, l.tax_rate, c.total);
      so2ItemIds.push(Number(r.lastInsertRowid));
    }

    const inv2No = await nextDocNumber('SALES_INVOICE');
    const inv2Res = await db.prepare(
        `INSERT INTO sales_invoices (
          invoice_number, party_id, sales_order_id, invoice_date, due_date,
          billing_address, shipping_address, subtotal, discount, taxable_amount,
          cgst, sgst, igst, round_off, grand_total, payment_status, dispatch_status, status, notes, created_by, created_at
        ) VALUES (?, 2, ?, '2026-11-24', '2027-01-08', 'Plot 74, Peelamedu', 'Plot 74, Peelamedu, Coimbatore - 641004',
          ?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', 'Partially Dispatched', 'Posted', 'Lot 1 dispatched, Lot 2 pending', 'Karthik Raj', ?)`
      )
      .run(
        inv2No,
        so2Id,
        so2Tot.subtotal,
        so2Tot.discount,
        so2Tot.taxableAmount,
        so2Tot.cgst,
        so2Tot.sgst,
        so2Tot.igst,
        so2Tot.roundOff,
        so2Tot.grandTotal,
        now
      );
    const inv2Id = Number(inv2Res.lastInsertRowid);
    const inv2ItemIds: number[] = [];
    for (const [idx, l] of so2Lines.entries()) {
      const c = computeLineTotals(l);
      const dispQty = idx === 0 ? 10 : 60; // partial dispatch!
      const r = await db.prepare(
          `INSERT INTO sales_invoice_items (invoice_id, sales_order_item_id, product_id, quantity, dispatched_quantity, unit_price, discount, tax_rate, taxable_amount, total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(inv2Id, so2ItemIds[idx], l.product_id, l.quantity, dispQty, l.unit_price, l.discount, l.tax_rate, c.taxable, c.total);
      inv2ItemIds.push(Number(r.lastInsertRowid));
    }

    await postBalancedJournal({
      voucher_type: 'Sales',
      entry_date: '2026-11-24',
      reference_number: inv2No,
      narration: `Sales Invoice ${inv2No} to Kaveri Industrial Automation`,
      created_by: 'Karthik Raj',
      lines: [
        { account_id: arAcc, party_id: 2, debit: so2Tot.grandTotal, credit: 0, description: `Receivable for ${inv2No}` },
        { account_id: salesAcc, debit: 0, credit: fromPaise(toPaise(so2Tot.taxableAmount) + toPaise(so2Tot.roundOff)), description: 'Sales revenue' },
        { account_id: outputGstAcc, debit: 0, credit: so2Tot.taxAmount, description: 'Output CGST + SGST' },
      ],
    });

    const dsp2No = await nextDocNumber('DISPATCH');
    const dsp2Res = await db.prepare(
        `INSERT INTO dispatches (
          dispatch_number, invoice_id, party_id, dispatch_date, transporter_id,
          vehicle_number, driver_name, lr_number, eway_bill_number, delivery_address, status, remarks, created_by, created_at
        ) VALUES (?, ?, 2, '2026-11-25', 2, 'TN-38-CW-9021', 'Selvakumar P', 'SFC-21904', 'EWB-331098664410',
          'Plot 74, Peelamedu, Coimbatore - 641004', 'In Transit', 'Lot 1 partial dispatch (10 panels, 60m cable)', 'Vignesh Kumar', ?)`
      )
      .run(dsp2No, inv2Id, now);
    const dsp2Id = Number(dsp2Res.lastInsertRowid);
    await db.prepare('INSERT INTO dispatch_items (dispatch_id, invoice_item_id, product_id, warehouse_id, quantity) VALUES (?, ?, 6, 1, 10)').run(
      dsp2Id,
      inv2ItemIds[0]
    );
    await db.prepare('INSERT INTO dispatch_items (dispatch_id, invoice_item_id, product_id, warehouse_id, quantity) VALUES (?, ?, 8, 3, 60)').run(
      dsp2Id,
      inv2ItemIds[1]
    );
    await postStockMovement({
      product_id: 6,
      warehouse_id: 1,
      transaction_type: 'Sales Dispatch',
      transaction_id: dsp2Id,
      reference_number: dsp2No,
      quantity_in: 0,
      quantity_out: 10,
      movement_date: '2026-11-25',
      remarks: `Lot 1 partial dispatch against ${inv2No}`,
      created_by: 'Vignesh Kumar',
    });
    await postStockMovement({
      product_id: 8,
      warehouse_id: 3,
      transaction_type: 'Sales Dispatch',
      transaction_id: dsp2Id,
      reference_number: dsp2No,
      quantity_in: 0,
      quantity_out: 60,
      movement_date: '2026-11-25',
      remarks: `Lot 1 partial dispatch against ${inv2No}`,
      created_by: 'Vignesh Kumar',
    });

    // Sales Cycle 3: Deccan Power Systems (Inter-State IGST!) — Invoiced Today, PENDING Dispatch (0 stock deducted!)
    const inv3No = await nextDocNumber('SALES_INVOICE');
    const inv3Lines = [{ product_id: 5, quantity: 8, unit_price: 4850, discount: 0, tax_rate: 18 }];
    const inv3Tot = computeDocumentTotals(inv3Lines, true); // Inter-state Karnataka -> IGST!
    const inv3Res = await db.prepare(
        `INSERT INTO sales_invoices (
          invoice_number, party_id, sales_order_id, invoice_date, due_date,
          billing_address, shipping_address, subtotal, discount, taxable_amount,
          cgst, sgst, igst, round_off, grand_total, payment_status, dispatch_status, status, notes, created_by, created_at
        ) VALUES (?, 3, NULL, '2026-11-29', '2026-12-29', 'Unit 9, Peenya Phase 2', 'Unit 9, Peenya Phase 2, Bengaluru - 560058',
          ?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', 'Pending', 'Posted', 'Direct inter-state invoice awaiting vehicle placement', 'Karthik Raj', ?)`
      )
      .run(
        inv3No,
        inv3Tot.subtotal,
        inv3Tot.discount,
        inv3Tot.taxableAmount,
        inv3Tot.cgst,
        inv3Tot.sgst,
        inv3Tot.igst,
        inv3Tot.roundOff,
        inv3Tot.grandTotal,
        now
      );
    const inv3Id = Number(inv3Res.lastInsertRowid);
    const inv3Calc = computeLineTotals(inv3Lines[0]);
    await db.prepare(
      `INSERT INTO sales_invoice_items (invoice_id, sales_order_item_id, product_id, quantity, dispatched_quantity, unit_price, discount, tax_rate, taxable_amount, total)
       VALUES (?, NULL, 5, 8, 0, 4850, 0, 18, ?, ?)`
    ).run(inv3Id, inv3Calc.taxable, inv3Calc.total);

    await postBalancedJournal({
      voucher_type: 'Sales',
      entry_date: '2026-11-29',
      reference_number: inv3No,
      narration: `Inter-state Sales Invoice ${inv3No} to Deccan Power Systems`,
      created_by: 'Karthik Raj',
      lines: [
        { account_id: arAcc, party_id: 3, debit: inv3Tot.grandTotal, credit: 0, description: `Receivable for ${inv3No}` },
        { account_id: salesAcc, debit: 0, credit: fromPaise(toPaise(inv3Tot.taxableAmount) + toPaise(inv3Tot.roundOff)), description: 'Inter-state sales revenue' },
        { account_id: outputGstAcc, debit: 0, credit: inv3Tot.taxAmount, description: 'Output IGST 18%' },
      ],
    });

    // Pending Sales Order 3 (Southern Engineering — Approved, awaiting invoicing)
    const so3No = await nextDocNumber('SALES_ORDER');
    const so3Lines = [
      { product_id: 6, quantity: 12, unit_price: 3250, discount: 500, tax_rate: 18 },
      { product_id: 7, quantity: 15, unit_price: 960, discount: 0, tax_rate: 18 },
    ];
    const so3Tot = computeDocumentTotals(so3Lines, false);
    const so3Res = await db.prepare(
        `INSERT INTO sales_orders (order_number, party_id, order_date, expected_delivery_date, billing_address, delivery_address, subtotal, discount, tax_amount, grand_total, status, notes, created_by, created_at)
         VALUES (?, 6, '2026-11-28', '2026-12-06', '88 West Masi Street', '88 West Masi Street, Madurai - 625001', ?, ?, ?, ?, 'Approved', 'Confirmed over telephone, ready for invoicing', 'Karthik Raj', ?)`
      )
      .run(so3No, so3Tot.subtotal, so3Tot.discount, so3Tot.taxAmount, so3Tot.grandTotal, now);
    const so3Id = Number(so3Res.lastInsertRowid);
    for (const l of so3Lines) {
      const c = computeLineTotals(l);
      await db.prepare(
        `INSERT INTO sales_order_items (sales_order_id, product_id, ordered_quantity, invoiced_quantity, unit_price, discount, tax_rate, total)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?)`
      ).run(so3Id, l.product_id, l.quantity, l.unit_price, l.discount, l.tax_rate, c.total);
    }

    // Operating Expense Voucher (Factory Power)
    await postBalancedJournal({
      voucher_type: 'Expense',
      entry_date: '2026-11-21',
      reference_number: 'TNEB-NOV-26',
      narration: 'November factory power & powder coating oven electricity bill',
      created_by: 'Lakshmi Narayanan',
      lines: [
        { account_id: powerAcc, debit: 18400, credit: 0, description: 'Factory electricity expense' },
        { account_id: bankAcc, debit: 0, credit: 18400, description: 'Paid via HDFC Bank' },
      ],
    });

    // Follow-ups (Collection overdue, Dispatch today, Sales upcoming)
    const fu1 = await db.prepare(
        `INSERT INTO followups (party_id, followup_category, communication_type, reference_type, reference_id, assigned_staff, scheduled_date, next_followup_date, priority, status, created_at)
         VALUES (1, 'Collection Follow-up', 'Telephone', 'Invoice', ?, 'Deepa Krishnan', '2026-11-26', '2026-11-28', 'High', 'Open', ?)`
      )
      .run(inv1No, now);
    await db.prepare(
      `INSERT INTO followup_activities (followup_id, activity_date, discussion, outcome, next_followup_date, created_by)
       VALUES (?, '2026-11-26', 'Spoke with Ramesh Babu regarding remaining balance on INV-2627-0001 and opening dues.', 'Promised NEFT release by month end', '2026-11-28', 'Deepa Krishnan')`
    ).run(Number(fu1.lastInsertRowid));

    const fu2 = await db.prepare(
        `INSERT INTO followups (party_id, followup_category, communication_type, reference_type, reference_id, assigned_staff, scheduled_date, next_followup_date, priority, status, created_at)
         VALUES (2, 'Dispatch Follow-up', 'Email', 'Invoice', ?, 'Deepa Krishnan', '2026-11-29', '2026-11-29', 'High', 'In Progress', ?)`
      )
      .run(inv2No, now);
    await db.prepare(
      `INSERT INTO followup_activities (followup_id, activity_date, discussion, outcome, next_followup_date, created_by)
       VALUES (?, '2026-11-27', 'Sent LR copy SFC-21904 for Lot 1 and confirmed Lot 2 readiness.', 'Customer requested Lot 2 dispatch by Dec 1', '2026-11-29', 'Deepa Krishnan')`
    ).run(Number(fu2.lastInsertRowid));

    const fu3 = await db.prepare(
        `INSERT INTO followups (party_id, followup_category, communication_type, reference_type, reference_id, assigned_staff, scheduled_date, next_followup_date, priority, status, created_at)
         VALUES (3, 'Sales Follow-up', 'Telephone', 'Invoice', ?, 'Karthik Raj', '2026-11-29', '2026-12-02', 'Normal', 'Open', ?)`
      )
      .run(inv3No, now);
    await db.prepare(
      `INSERT INTO followup_activities (followup_id, activity_date, discussion, outcome, next_followup_date, created_by)
       VALUES (?, '2026-11-29', 'Confirmed Bengaluru Peenya unloading schedule and repeat order inquiry for 25 enclosures.', 'Awaiting transport booking confirmation', '2026-12-02', 'Karthik Raj')`
    ).run(Number(fu3.lastInsertRowid));

    // Complaints
    const cmp1No = await nextDocNumber('COMPLAINT');
    await db.prepare(
      `INSERT INTO complaints (complaint_number, party_id, subject, description, priority, status, assigned_staff, resolution, created_at, resolved_at)
       VALUES (?, 2, 'Minor powder-coat scratch on 1 panel door', 'During unloading of Lot 1 (DSP-2627-0002), one DB12 front door had edge scuffing.', 'Normal', 'Investigating', 'Vignesh Kumar', 'Touch-up paint kit & foam corner guards scheduled with Lot 2 dispatch', ?, NULL)`
    ).run(cmp1No, now);

    await recordAudit('System', 'SEED', 'System', 'INIT-2627', 'Initialized SM Traders ERP with reconciled FY 2026-27 ledger & stock data');
  });

  await seedTx();
}

// Helper: recalculate invoice payment status from allocations
export async function refreshInvoicePaymentStatus(invoiceId: number) {
  const inv = await db.prepare('SELECT grand_total, status FROM sales_invoices WHERE id = ?').get(invoiceId) as
    | { grand_total: number; status: string }
    | undefined;
  if (!inv || inv.status === 'Cancelled') return;
  const paidRow = await db.prepare('SELECT COALESCE(SUM(allocated_amount), 0) as paid FROM receipt_allocations WHERE invoice_id = ?')
    .get(invoiceId) as { paid: number };
  const paidPaise = toPaise(paidRow.paid);
  const totalPaise = toPaise(inv.grand_total);
  const status = paidPaise <= 0 ? 'Unpaid' : paidPaise >= totalPaise ? 'Paid' : 'Partial';
  await db.prepare('UPDATE sales_invoices SET payment_status = ? WHERE id = ?').run(status, invoiceId);
}

export async function refreshInvoiceDispatchStatus(invoiceId: number) {
  const items = await db.prepare('SELECT quantity, dispatched_quantity FROM sales_invoice_items WHERE invoice_id = ?')
    .all(invoiceId) as Array<{ quantity: number; dispatched_quantity: number }>;
  const status = deriveInvoiceDispatchStatus(items);
  await db.prepare('UPDATE sales_invoices SET dispatch_status = ? WHERE id = ?').run(status, invoiceId);
}

export async function refreshBillPaymentStatus(billId: number) {
  const bill = await db.prepare('SELECT grand_total, status FROM purchase_bills WHERE id = ?').get(billId) as
    | { grand_total: number; status: string }
    | undefined;
  if (!bill || bill.status === 'Cancelled') return;
  const paidRow = await db.prepare('SELECT COALESCE(SUM(allocated_amount), 0) as paid FROM payment_allocations WHERE purchase_bill_id = ?')
    .get(billId) as { paid: number };
  const paidPaise = toPaise(paidRow.paid);
  const totalPaise = toPaise(bill.grand_total);
  const status = paidPaise <= 0 ? 'Unpaid' : paidPaise >= totalPaise ? 'Paid' : 'Partial';
  await db.prepare('UPDATE purchase_bills SET payment_status = ? WHERE id = ?').run(status, billId);
}

async function ensureDatabaseExists(): Promise<void> {
  if (process.env.USE_PG_MEM === '1') return;
  const connectionString =
    process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/sm_traders_erp';
  const ssl = process.env.PG_SSL === 'true' ? { rejectUnauthorized: false } : undefined;

  const probe = new pg.Client({
    connectionString,
    ssl,
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 10000),
  });
  try {
    await probe.connect();
    await probe.query('SELECT 1');
    return;
  } catch (err) {
    const pgErr = err as { code?: string };
    if (pgErr.code !== '3D000') {
      throw err;
    }
  } finally {
    await probe.end().catch(() => {});
  }

  const parsed = new URL(connectionString);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!dbName || !/^[a-zA-Z0-9_-]+$/.test(dbName)) {
    throw new Error(`Invalid PostgreSQL database name "${dbName}" in DATABASE_URL`);
  }
  parsed.pathname = '/postgres';
  const adminClient = new pg.Client({ connectionString: parsed.toString(), ssl });
  try {
    await adminClient.connect();
    const existsRes = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (existsRes.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE "${dbName}"`);
      console.log(`Created PostgreSQL database "${dbName}" automatically.`);
    }
  } finally {
    await adminClient.end().catch(() => {});
  }
}

let readyPromise: Promise<void> | null = null;
export function ensureDbReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      await ensureDatabaseExists();
      const pgSchema = getConfiguredSchema();
      if (pgSchema) {
        await db.exec(`CREATE SCHEMA IF NOT EXISTS "${pgSchema}"`);
        await db.exec(`SET search_path TO "${pgSchema}"`);
      }
      await initSchema();
      await seedIfEmpty();
    })();
  }
  return readyPromise;
}
