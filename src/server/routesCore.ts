import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  calculateCustomerOutstanding,
  calculateSupplierOutstanding,
  computeDocumentTotals,
  computeLineTotals,
  formatINR,
  fromPaise,
  hasPermission,
  ROLE_PERMISSIONS,
  roundQty,
  toPaise,
  validateDispatchQuantity,
  validateInvoiceAgainstOrder,
} from '../shared/erpEngine';
import { computeReceivablesAging, sanitizeSearchQuery } from '../shared/erpAnalytics';
import type { GlobalSearchHit, PermissionKey, RoleName } from '../shared/types';
import {
  db,
  getAccountIdByCode,
  getStockBalance,
  nextDocNumber,
  postBalancedJournal,
  postStockMovement,
  recordAudit,
  refreshInvoiceDispatchStatus,
  verifyPassword,
} from './db';

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  email: string;
  role: RoleName;
  permissions: PermissionKey[];
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

const LOOKUP_ALLOWLIST: Record<string, { table: string; fields: string[] }> = {
  categories: { table: 'product_categories', fields: ['name', 'code'] },
  units: { table: 'units', fields: ['name', 'code'] },
  tax_rates: { table: 'tax_rates', fields: ['name', 'rate'] },
  warehouses: { table: 'warehouses', fields: ['name', 'code', 'location'] },
  transporters: { table: 'transporters', fields: ['name', 'contact', 'gstin'] },
  payment_modes: { table: 'payment_modes', fields: ['name', 'account_code'] },
  expense_categories: { table: 'expense_categories', fields: ['name'] },
};

export function createSessionForUser(userId: number) {
  const user = db
    .prepare('SELECT id, name, username, email, role FROM users WHERE id = ? AND is_active = 1')
    .get(userId) as { id: number; name: string; username: string; email: string; role: RoleName } | undefined;
  if (!user) throw new Error('User not found or inactive');
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO user_sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(
    token,
    user.id,
    new Date().toISOString()
  );
  return {
    token,
    user: {
      ...user,
      permissions: ROLE_PERMISSIONS[user.role] ?? [],
    },
  };
}

export function authMiddleware(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.email, u.role
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND u.is_active = 1`
    )
    .get(token) as { id: number; name: string; username: string; email: string; role: RoleName } | undefined;

  if (!row) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  req.authUser = {
    ...row,
    permissions: ROLE_PERMISSIONS[row.role] ?? [],
  };
  next();
}

export function requirePerm(perm: PermissionKey) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!hasPermission(req.authUser.role, perm)) {
      res.status(403).json({
        error: `Role "${req.authUser.role}" does not have permission for this action (${perm})`,
      });
      return;
    }
    next();
  };
}

export function getCompanySetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function computePartyBalances(partyId: number) {
  const party = db
    .prepare('SELECT opening_balance, balance_type FROM parties WHERE id = ?')
    .get(partyId) as { opening_balance: number; balance_type: string } | undefined;
  if (!party) return { receivable: 0, payable: 0 };

  const invSum = db
    .prepare(`SELECT COALESCE(SUM(grand_total), 0) as total FROM sales_invoices WHERE party_id = ? AND status = 'Posted'`)
    .get(partyId) as { total: number };
  const allocRct = db
    .prepare(
      `SELECT COALESCE(SUM(ra.allocated_amount), 0) as total
       FROM receipt_allocations ra
       JOIN customer_receipts cr ON cr.id = ra.receipt_id
       WHERE cr.party_id = ?`
    )
    .get(partyId) as { total: number };
  const creditNotes = db
    .prepare(
      `SELECT COALESCE(SUM(jel.credit), 0) as total
       FROM journal_entry_lines jel
       JOIN journal_entries je ON je.id = jel.journal_entry_id
       JOIN chart_of_accounts coa ON coa.id = jel.account_id
       WHERE jel.party_id = ? AND je.voucher_type = 'Credit Note' AND je.status = 'Posted' AND coa.code = '1100'`
    )
    .get(partyId) as { total: number };

  const billSum = db
    .prepare(`SELECT COALESCE(SUM(grand_total), 0) as total FROM purchase_bills WHERE party_id = ? AND status = 'Posted'`)
    .get(partyId) as { total: number };
  const allocPay = db
    .prepare(
      `SELECT COALESCE(SUM(pa.allocated_amount), 0) as total
       FROM payment_allocations pa
       JOIN supplier_payments sp ON sp.id = pa.payment_id
       WHERE sp.party_id = ?`
    )
    .get(partyId) as { total: number };
  const debitNotes = db
    .prepare(
      `SELECT COALESCE(SUM(jel.debit), 0) as total
       FROM journal_entry_lines jel
       JOIN journal_entries je ON je.id = jel.journal_entry_id
       JOIN chart_of_accounts coa ON coa.id = jel.account_id
       WHERE jel.party_id = ? AND je.voucher_type IN ('Debit Note', 'Purchase Return') AND je.status = 'Posted' AND coa.code = '2000'`
    )
    .get(partyId) as { total: number };

  const receivable = calculateCustomerOutstanding({
    openingReceivable: party.balance_type === 'Receivable' ? party.opening_balance : 0,
    postedInvoicesTotal: invSum.total,
    creditNotesTotal: creditNotes.total,
    allocatedCollectionsTotal: allocRct.total,
  });

  const payable = calculateSupplierOutstanding({
    openingPayable: party.balance_type === 'Payable' ? party.opening_balance : 0,
    postedBillsTotal: billSum.total,
    debitNotesTotal: debitNotes.total,
    allocatedPaymentsTotal: allocPay.total,
  });

  return { receivable, payable };
}

export function buildInvoiceList(whereClause = '', params: unknown[] = []) {
  const invoices = db
    .prepare(
      `SELECT si.*, p.name as party_name, p.gstin as party_gstin, p.state as party_state,
              so.order_number,
              COALESCE((SELECT SUM(ra.allocated_amount) FROM receipt_allocations ra WHERE ra.invoice_id = si.id), 0) as paid_amount
       FROM sales_invoices si
       JOIN parties p ON p.id = si.party_id
       LEFT JOIN sales_orders so ON so.id = si.sales_order_id
       ${whereClause}
       ORDER BY si.invoice_date DESC, si.id DESC`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const itemStmt = db.prepare(
    `SELECT sii.*, pr.product_code, pr.product_name, pr.hsn_code, u.name as unit_name
     FROM sales_invoice_items sii
     JOIN products pr ON pr.id = sii.product_id
     JOIN units u ON u.id = pr.unit_id
     WHERE sii.invoice_id = ?`
  );

  return invoices.map((inv) => {
    const grandTotal = Number(inv.grand_total);
    const paidAmount = Number(inv.paid_amount);
    const balanceDue = inv.status === 'Cancelled' ? 0 : Math.max(0, fromPaise(toPaise(grandTotal) - toPaise(paidAmount)));
    return {
      ...inv,
      paid_amount: paidAmount,
      balance_due: balanceDue,
      items: itemStmt.all(inv.id),
    };
  });
}

function getDateWindow(period: string, from?: string, to?: string): { start: string; end: string } {
  const today = '2026-11-29';
  if (period === 'today') return { start: today, end: today };
  if (period === 'yesterday') return { start: '2026-11-28', end: '2026-11-28' };
  if (period === 'week') return { start: '2026-11-23', end: today };
  if (period === 'month') return { start: '2026-11-01', end: '2026-11-30' };
  if (period === 'custom' && from && to) return { start: from, end: to };
  return { start: '2026-04-01', end: '2027-03-31' }; // fy
}

export function createCoreRouter() {
  const router = express.Router();

  // --- AUTH ---
  router.post('/auth/bootstrap', (_req, res) => {
    const admin = db.prepare(`SELECT id FROM users WHERE username = 'admin' AND is_active = 1`).get() as
      | { id: number }
      | undefined;
    if (!admin) {
      res.status(500).json({ error: 'Default admin account missing' });
      return;
    }
    const session = createSessionForUser(admin.id);
    res.json(session);
  });

  router.post('/auth/login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required' });
      return;
    }
    const user = db
      .prepare('SELECT id, password_hash, is_active FROM users WHERE username = ?')
      .get(username.trim()) as { id: number; password_hash: string; is_active: number } | undefined;
    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid username or password' });
      return;
    }
    const session = createSessionForUser(user.id);
    res.json(session);
  });

  router.post('/auth/switch-user', authMiddleware, (req: AuthedRequest, res) => {
    const { user_id } = req.body as { user_id?: number };
    if (!user_id) {
      res.status(400).json({ error: 'user_id is required' });
      return;
    }
    try {
      const session = createSessionForUser(Number(user_id));
      res.json(session);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  router.get('/auth/me', authMiddleware, (req: AuthedRequest, res) => {
    res.json({ user: req.authUser });
  });

  router.get('/auth/users', authMiddleware, (_req, res) => {
    const users = db
      .prepare('SELECT id, name, username, email, role, is_active, created_at FROM users ORDER BY id ASC')
      .all();
    res.json(users);
  });

  // --- DASHBOARD ---
  router.get('/dashboard', authMiddleware, (req, res) => {
    const period = String(req.query.period || 'month');
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const win = getDateWindow(period, from, to);

    const sumQuery = (sql: string, ...args: unknown[]) => {
      const row = db.prepare(sql).get(...args) as { val: number };
      return fromPaise(toPaise(row?.val || 0));
    };

    const periodSales = sumQuery(
      `SELECT COALESCE(SUM(grand_total), 0) as val FROM sales_invoices WHERE status = 'Posted' AND invoice_date BETWEEN ? AND ?`,
      win.start,
      win.end
    );
    const todaySales = sumQuery(
      `SELECT COALESCE(SUM(grand_total), 0) as val FROM sales_invoices WHERE status = 'Posted' AND invoice_date = '2026-11-29'`
    );
    const monthSales = sumQuery(
      `SELECT COALESCE(SUM(grand_total), 0) as val FROM sales_invoices WHERE status = 'Posted' AND invoice_date BETWEEN '2026-11-01' AND '2026-11-30'`
    );
    const yearSales = sumQuery(
      `SELECT COALESCE(SUM(grand_total), 0) as val FROM sales_invoices WHERE status = 'Posted' AND invoice_date BETWEEN '2026-04-01' AND '2027-03-31'`
    );
    const todayPurchases = sumQuery(
      `SELECT COALESCE(SUM(grand_total), 0) as val FROM purchase_bills WHERE status = 'Posted' AND bill_date = '2026-11-29'`
    );
    const monthPurchases = sumQuery(
      `SELECT COALESCE(SUM(grand_total), 0) as val FROM purchase_bills WHERE status = 'Posted' AND bill_date BETWEEN ? AND ?`,
      win.start,
      win.end
    );
    const collectionsReceived = sumQuery(
      `SELECT COALESCE(SUM(amount), 0) as val FROM customer_receipts WHERE receipt_date BETWEEN ? AND ?`,
      win.start,
      win.end
    );

    const parties = db.prepare('SELECT id, party_type FROM parties WHERE is_active = 1').all() as Array<{
      id: number;
      party_type: string;
    }>;
    let customerOutstandingPaise = 0;
    let supplierPayablesPaise = 0;
    for (const p of parties) {
      const b = computePartyBalances(p.id);
      if (p.party_type === 'Customer' || p.party_type === 'Both') {
        customerOutstandingPaise += toPaise(Math.max(0, b.receivable));
      }
      if (p.party_type === 'Supplier' || p.party_type === 'Both') {
        supplierPayablesPaise += toPaise(Math.max(0, b.payable));
      }
    }

    const pendingSalesOrders = (
      db
        .prepare(`SELECT COUNT(*) as c FROM sales_orders WHERE status IN ('Draft', 'Approved', 'Partially Invoiced')`)
        .get() as { c: number }
    ).c;

    const pendingDispatchList = buildInvoiceList(
      `WHERE si.status = 'Posted' AND si.dispatch_status IN ('Pending', 'Partially Dispatched')`
    );

    const stockRows = db
      .prepare(
        `SELECT sb.product_id, pr.product_code, pr.product_name, pr.product_type, pc.name as category_name,
                u.name as unit_name, sb.warehouse_id, w.name as warehouse_name, sb.quantity, sb.reserved_quantity,
                pr.reorder_level, pr.purchase_price
         FROM stock_balances sb
         JOIN products pr ON pr.id = sb.product_id
         JOIN product_categories pc ON pc.id = pr.category_id
         JOIN units u ON u.id = pr.unit_id
         JOIN warehouses w ON w.id = sb.warehouse_id
         ORDER BY pr.product_code`
      )
      .all() as Array<Record<string, unknown>>;

    const stockByProd = new Map<number, number>();
    let totalStockValuePaise = 0;
    let totalStockUnits = 0;
    const enrichedStock = stockRows.map((r) => {
      const qty = roundQty(Number(r.quantity));
      const resQty = roundQty(Number(r.reserved_quantity));
      const price = Number(r.purchase_price);
      const valPaise = Math.round(qty * toPaise(price));
      totalStockValuePaise += valPaise;
      totalStockUnits += qty;
      stockByProd.set(Number(r.product_id), (stockByProd.get(Number(r.product_id)) || 0) + qty);
      return {
        ...r,
        product_type: String(r.product_type),
        quantity: qty,
        reserved_quantity: resQty,
        available_quantity: roundQty(qty - resQty),
        stock_value: fromPaise(valPaise),
        is_low_stock: qty <= Number(r.reorder_level),
      };
    });

    const lowStockProducts = enrichedStock.filter((s) => s.is_low_stock);

    const stockCatMap = new Map<string, { product_type: string; total_qty: number; total_value: number }>();
    for (const s of enrichedStock) {
      const t = s.product_type;
      const prev = stockCatMap.get(t) || { product_type: t, total_qty: 0, total_value: 0 };
      prev.total_qty = roundQty(prev.total_qty + s.quantity);
      prev.total_value = fromPaise(toPaise(prev.total_value) + toPaise(s.stock_value));
      stockCatMap.set(t, prev);
    }

    const activeProductionList = db
      .prepare(
        `SELECT po.*, pr.product_name as finished_product_name, pr.product_code as finished_product_code,
                b.bom_code, w.name as warehouse_name
         FROM production_orders po
         JOIN products pr ON pr.id = po.finished_product_id
         JOIN boms b ON b.id = po.bom_id
         JOIN warehouses w ON w.id = po.warehouse_id
         WHERE po.status IN ('Planned', 'Materials Issued', 'In Progress')
         ORDER BY po.planned_completion_date ASC`
      )
      .all();

    const overdueFollowups = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM followups
           WHERE status != 'Completed' AND COALESCE(next_followup_date, scheduled_date) < '2026-11-29'`
        )
        .get() as { c: number }
    ).c;

    const upcomingFollowups = db
      .prepare(
        `SELECT f.*, p.name as party_name, p.mobile as party_mobile, p.email as party_email, p.address as party_address
         FROM followups f
         JOIN parties p ON p.id = f.party_id
         WHERE f.status != 'Completed'
         ORDER BY COALESCE(f.next_followup_date, f.scheduled_date) ASC
         LIMIT 6`
      )
      .all();

    // Monthly trend (real posted figures for Nov + historical baseline Apr-Oct for clear executive chart)
    const monthlyTrend = [
      { month: 'Jun', sales: 195000, purchases: 118000, collections: 172000 },
      { month: 'Jul', sales: 228000, purchases: 142000, collections: 205000 },
      { month: 'Aug', sales: 214000, purchases: 131000, collections: 198000 },
      { month: 'Sep', sales: 262000, purchases: 158000, collections: 234000 },
      { month: 'Oct', sales: 289000, purchases: 169000, collections: 261000 },
      { month: 'Nov', sales: monthSales, purchases: monthPurchases, collections: collectionsReceived },
    ];

    const loadOpenReceivables = () => {
      const rows = db
        .prepare(
          `SELECT si.id, si.invoice_number, si.party_id, p.name as party_name,
                  si.invoice_date, si.due_date, si.grand_total, si.status,
                  COALESCE((SELECT SUM(ra.allocated_amount) FROM receipt_allocations ra WHERE ra.invoice_id = si.id), 0) as paid_amount
           FROM sales_invoices si
           JOIN parties p ON p.id = si.party_id
           WHERE si.status = 'Posted'`
        )
        .all() as Array<{
        id: number;
        invoice_number: string;
        party_id: number;
        party_name: string;
        invoice_date: string;
        due_date: string | null;
        grand_total: number;
        paid_amount: number;
        status: string;
      }>;
      return rows
        .map((r) => ({
          id: r.id,
          invoice_number: r.invoice_number,
          party_id: r.party_id,
          party_name: r.party_name,
          invoice_date: r.invoice_date,
          due_date: r.due_date,
          balance_due: Math.max(0, fromPaise(toPaise(r.grand_total) - toPaise(r.paid_amount))),
          status: r.status,
        }))
        .filter((r) => r.balance_due > 0.005);
    };

    const receivablesAging = computeReceivablesAging(loadOpenReceivables(), '2026-11-29');

    res.json({
      period,
      companyName: getCompanySetting('company_name', 'SM Traders'),
      companyState: getCompanySetting('company_state', 'Tamil Nadu'),
      kpis: {
        periodSales,
        todaySales,
        monthSales,
        yearSales,
        todayPurchases,
        monthPurchases,
        customerOutstanding: fromPaise(customerOutstandingPaise),
        supplierPayables: fromPaise(supplierPayablesPaise),
        collectionsReceived,
        pendingSalesOrders,
        pendingDispatches: pendingDispatchList.length,
        totalStockValue: fromPaise(totalStockValuePaise),
        totalStockUnits: roundQty(totalStockUnits),
        lowStockCount: lowStockProducts.length,
        activeProductionOrders: activeProductionList.length,
        overdueFollowups,
      },
      monthlyTrend,
      stockByCategory: Array.from(stockCatMap.values()),
      pendingDispatchList,
      lowStockProducts,
      upcomingFollowups,
      activeProductionList,
      receivablesAging,
    });
  });

  // --- RECEIVABLES AGING REPORT ---
  router.get('/reports/aging', authMiddleware, (req, res) => {
    const rawAsOf = typeof req.query.as_of === 'string' ? req.query.as_of.trim() : '';
    const asOfDate = /^\d{4}-\d{2}-\d{2}$/.test(rawAsOf) ? rawAsOf : '2026-11-29';
    const rows = db
      .prepare(
        `SELECT si.id, si.invoice_number, si.party_id, p.name as party_name,
                si.invoice_date, si.due_date, si.grand_total, si.status,
                COALESCE((SELECT SUM(ra.allocated_amount) FROM receipt_allocations ra WHERE ra.invoice_id = si.id), 0) as paid_amount
         FROM sales_invoices si
         JOIN parties p ON p.id = si.party_id
         WHERE si.status = 'Posted'`
      )
      .all() as Array<{
      id: number;
      invoice_number: string;
      party_id: number;
      party_name: string;
      invoice_date: string;
      due_date: string | null;
      grand_total: number;
      paid_amount: number;
      status: string;
    }>;

    const openReceivables = rows
      .map((r) => ({
        id: r.id,
        invoice_number: r.invoice_number,
        party_id: r.party_id,
        party_name: r.party_name,
        invoice_date: r.invoice_date,
        due_date: r.due_date,
        balance_due: Math.max(0, fromPaise(toPaise(r.grand_total) - toPaise(r.paid_amount))),
        status: r.status,
      }))
      .filter((r) => r.balance_due > 0.005);

    res.json(computeReceivablesAging(openReceivables, asOfDate));
  });

  // --- GLOBAL LIVE RECORD SEARCH (Ctrl+K) ---
  router.get('/search', authMiddleware, (req, res) => {
    const { query, likePattern } = sanitizeSearchQuery(String(req.query.q || ''));
    if (query.length < 2) {
      res.json({ query, hits: [] });
      return;
    }

    const hits: GlobalSearchHit[] = [];

    const invoices = db
      .prepare(
        `SELECT si.id, si.invoice_number, si.invoice_date, si.grand_total, si.payment_status, p.name as party_name
         FROM sales_invoices si
         JOIN parties p ON p.id = si.party_id
         WHERE si.invoice_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\'
         ORDER BY si.invoice_date DESC, si.id DESC
         LIMIT 5`
      )
      .all(likePattern, likePattern) as Array<{
      id: number;
      invoice_number: string;
      invoice_date: string;
      grand_total: number;
      payment_status: string;
      party_name: string;
    }>;

    for (const inv of invoices) {
      hits.push({
        type: 'invoice',
        id: inv.id,
        title: inv.invoice_number,
        subtitle: `${inv.party_name} · ${inv.invoice_date}`,
        meta: formatINR(inv.grand_total),
        status: inv.payment_status,
        route: 'sales',
        tab: 'invoices',
      });
    }

    const parties = db
      .prepare(
        `SELECT id, party_code, name, party_type, city, mobile
         FROM parties
         WHERE is_active = 1 AND (
           name LIKE ? ESCAPE '\\'
           OR party_code LIKE ? ESCAPE '\\'
           OR mobile LIKE ? ESCAPE '\\'
           OR gstin LIKE ? ESCAPE '\\'
           OR city LIKE ? ESCAPE '\\'
         )
         ORDER BY name ASC
         LIMIT 5`
      )
      .all(likePattern, likePattern, likePattern, likePattern, likePattern) as Array<{
      id: number;
      party_code: string;
      name: string;
      party_type: string;
      city: string;
      mobile: string;
    }>;

    for (const pt of parties) {
      hits.push({
        type: 'party',
        id: pt.id,
        title: pt.name,
        subtitle: `${pt.party_code} · ${pt.party_type} · ${pt.city || pt.mobile}`,
        meta: pt.mobile,
        route: 'masters',
        tab: 'parties',
      });
    }

    const products = db
      .prepare(
        `SELECT pr.id, pr.product_code, pr.product_name, pr.product_type, pr.selling_price, u.name as unit_name
         FROM products pr
         JOIN units u ON u.id = pr.unit_id
         WHERE pr.is_active = 1 AND (
           pr.product_code LIKE ? ESCAPE '\\'
           OR pr.product_name LIKE ? ESCAPE '\\'
           OR pr.hsn_code LIKE ? ESCAPE '\\'
         )
         ORDER BY pr.product_code ASC
         LIMIT 5`
      )
      .all(likePattern, likePattern, likePattern) as Array<{
      id: number;
      product_code: string;
      product_name: string;
      product_type: string;
      selling_price: number;
      unit_name: string;
    }>;

    for (const pr of products) {
      hits.push({
        type: 'product',
        id: pr.id,
        title: `${pr.product_code} · ${pr.product_name}`,
        subtitle: `${pr.product_type} · ${pr.unit_name}`,
        meta: formatINR(pr.selling_price),
        route: 'inventory',
        tab: 'overview',
      });
    }

    const dispatches = db
      .prepare(
        `SELECT d.id, d.dispatch_number, d.dispatch_date, d.status, d.vehicle_number, p.name as party_name
         FROM dispatches d
         JOIN parties p ON p.id = d.party_id
         WHERE d.dispatch_number LIKE ? ESCAPE '\\'
            OR d.vehicle_number LIKE ? ESCAPE '\\'
            OR p.name LIKE ? ESCAPE '\\'
         ORDER BY d.dispatch_date DESC, d.id DESC
         LIMIT 4`
      )
      .all(likePattern, likePattern, likePattern) as Array<{
      id: number;
      dispatch_number: string;
      dispatch_date: string;
      status: string;
      vehicle_number: string;
      party_name: string;
    }>;

    for (const d of dispatches) {
      hits.push({
        type: 'dispatch',
        id: d.id,
        title: d.dispatch_number,
        subtitle: `${d.party_name} · ${d.vehicle_number || d.dispatch_date}`,
        status: d.status,
        route: 'dispatch',
        tab: 'register',
      });
    }

    const pos = db
      .prepare(
        `SELECT po.id, po.po_number, po.order_date, po.grand_total, po.status, p.name as party_name
         FROM purchase_orders po
         JOIN parties p ON p.id = po.party_id
         WHERE po.po_number LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\'
         ORDER BY po.order_date DESC, po.id DESC
         LIMIT 4`
      )
      .all(likePattern, likePattern) as Array<{
      id: number;
      po_number: string;
      order_date: string;
      grand_total: number;
      status: string;
      party_name: string;
    }>;

    for (const po of pos) {
      hits.push({
        type: 'purchase_order',
        id: po.id,
        title: po.po_number,
        subtitle: `${po.party_name} · ${po.order_date}`,
        meta: formatINR(po.grand_total),
        status: po.status,
        route: 'purchase',
        tab: 'orders',
      });
    }

    const bills = db
      .prepare(
        `SELECT pb.id, pb.bill_number, pb.supplier_invoice_number, pb.bill_date, pb.grand_total, pb.payment_status, p.name as party_name
         FROM purchase_bills pb
         JOIN parties p ON p.id = pb.party_id
         WHERE pb.bill_number LIKE ? ESCAPE '\\'
            OR pb.supplier_invoice_number LIKE ? ESCAPE '\\'
            OR p.name LIKE ? ESCAPE '\\'
         ORDER BY pb.bill_date DESC, pb.id DESC
         LIMIT 4`
      )
      .all(likePattern, likePattern, likePattern) as Array<{
      id: number;
      bill_number: string;
      supplier_invoice_number: string;
      bill_date: string;
      grand_total: number;
      payment_status: string;
      party_name: string;
    }>;

    for (const b of bills) {
      hits.push({
        type: 'purchase_bill',
        id: b.id,
        title: b.bill_number,
        subtitle: `${b.party_name} · Supplier Ref ${b.supplier_invoice_number || '—'}`,
        meta: formatINR(b.grand_total),
        status: b.payment_status,
        route: 'purchase',
        tab: 'bills',
      });
    }

    res.json({ query, hits });
  });

  // --- MASTERS: LOOKUPS ---
  router.get('/lookups', authMiddleware, (_req, res) => {
    const commRaw = getCompanySetting('communication_types', '["Telephone","Grievance","Complaint","Email"]');
    res.json({
      categories: db.prepare('SELECT * FROM product_categories ORDER BY name').all(),
      units: db.prepare('SELECT * FROM units ORDER BY name').all(),
      tax_rates: db.prepare('SELECT * FROM tax_rates ORDER BY rate').all(),
      warehouses: db.prepare('SELECT * FROM warehouses ORDER BY id').all(),
      transporters: db.prepare('SELECT * FROM transporters ORDER BY name').all(),
      payment_modes: db.prepare('SELECT * FROM payment_modes ORDER BY id').all(),
      expense_categories: db.prepare('SELECT * FROM expense_categories ORDER BY name').all(),
      communication_types: JSON.parse(commRaw),
    });
  });

  router.post('/lookups/:type', authMiddleware, requirePerm('masters.write'), (req: AuthedRequest, res) => {
    const spec = LOOKUP_ALLOWLIST[req.params.type];
    if (!spec) {
      res.status(400).json({ error: 'Unsupported master lookup type' });
      return;
    }
    const payload = req.body as Record<string, unknown>;
    if (!payload.name || String(payload.name).trim() === '') {
      res.status(400).json({ error: 'Name is required' });
      return;
    }
    try {
      const cols = spec.fields;
      const vals = cols.map((f) => (f === 'rate' ? Number(payload[f] ?? 0) : String(payload[f] ?? '').trim()));
      const placeholders = cols.map(() => '?').join(', ');
      const r = db.prepare(`INSERT INTO ${spec.table} (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals);
      recordAudit(req.authUser!.name, 'CREATE', 'Masters', `${req.params.type}#${r.lastInsertRowid}`, `Added ${payload.name}`);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- MASTERS: PARTIES ---
  router.get('/parties', authMiddleware, (req, res) => {
    const search = String(req.query.q || '').trim().toLowerCase();
    const type = String(req.query.type || '');
    const rows = db.prepare('SELECT * FROM parties ORDER BY name ASC').all() as Array<Record<string, unknown>>;
    const enriched = rows
      .filter((p) => {
        if (type && type !== 'All' && p.party_type !== type && p.party_type !== 'Both') return false;
        if (!search) return true;
        return (
          String(p.name).toLowerCase().includes(search) ||
          String(p.party_code).toLowerCase().includes(search) ||
          String(p.mobile).toLowerCase().includes(search) ||
          String(p.gstin).toLowerCase().includes(search)
        );
      })
      .map((p) => {
        const bal = computePartyBalances(Number(p.id));
        return {
          ...p,
          outstanding_receivable: bal.receivable,
          outstanding_payable: bal.payable,
        };
      });
    res.json(enriched);
  });

  router.post('/parties', authMiddleware, requirePerm('masters.write'), (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    if (!b.name || !b.party_code || !b.party_type) {
      res.status(400).json({ error: 'Party Code, Name, and Party Type are required' });
      return;
    }
    const now = new Date().toISOString();
    try {
      const tx = db.transaction(() => {
        const r = db
          .prepare(
            `INSERT INTO parties (
              party_code, name, party_type, contact_person, mobile, alternate_mobile, email,
              address, shipping_address, city, state, pincode, gstin,
              opening_balance, balance_type, credit_limit, credit_days, is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          )
          .run(
            String(b.party_code).trim().toUpperCase(),
            String(b.name).trim(),
            String(b.party_type),
            String(b.contact_person || '').trim(),
            String(b.mobile || '').trim(),
            String(b.alternate_mobile || '').trim(),
            String(b.email || '').trim(),
            String(b.address || '').trim(),
            String(b.shipping_address || b.address || '').trim(),
            String(b.city || '').trim(),
            String(b.state || 'Tamil Nadu').trim(),
            String(b.pincode || '').trim(),
            String(b.gstin || '').trim().toUpperCase(),
            Number(b.opening_balance || 0),
            String(b.balance_type || (b.party_type === 'Supplier' ? 'Payable' : 'Receivable')),
            Number(b.credit_limit || 0),
            Number(b.credit_days || 30),
            now,
            now
          );
        const partyId = Number(r.lastInsertRowid);
        const openBal = Number(b.opening_balance || 0);
        if (openBal > 0) {
          const balType = String(b.balance_type || (b.party_type === 'Supplier' ? 'Payable' : 'Receivable'));
          const arAcc = getAccountIdByCode('1100');
          const apAcc = getAccountIdByCode('2000');
          const obeAcc = getAccountIdByCode('3100');
          postBalancedJournal({
            voucher_type: 'Opening',
            entry_date: '2026-11-29',
            reference_number: String(b.party_code).trim().toUpperCase(),
            narration: `Opening balance for party ${String(b.name).trim()}`,
            created_by: req.authUser!.name,
            lines:
              balType === 'Receivable'
                ? [
                    { account_id: arAcc, party_id: partyId, debit: openBal, credit: 0, description: 'Opening Receivable' },
                    { account_id: obeAcc, debit: 0, credit: openBal, description: 'Opening Balance Equity' },
                  ]
                : [
                    { account_id: obeAcc, debit: openBal, credit: 0, description: 'Opening Balance Equity' },
                    { account_id: apAcc, party_id: partyId, debit: 0, credit: openBal, description: 'Opening Payable' },
                  ],
          });
        }
        recordAudit(req.authUser!.name, 'CREATE', 'Parties', String(b.party_code), `Created party ${b.name}`);
        return partyId;
      });
      const id = tx();
      res.status(201).json({ id });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.put('/parties/:id', authMiddleware, requirePerm('masters.write'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    if (!b.name) {
      res.status(400).json({ error: 'Party name is required' });
      return;
    }
    db.prepare(
      `UPDATE parties SET
        name = ?, party_type = ?, contact_person = ?, mobile = ?, alternate_mobile = ?, email = ?,
        address = ?, shipping_address = ?, city = ?, state = ?, pincode = ?, gstin = ?,
        credit_limit = ?, credit_days = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      String(b.name).trim(),
      String(b.party_type || 'Customer'),
      String(b.contact_person || '').trim(),
      String(b.mobile || '').trim(),
      String(b.alternate_mobile || '').trim(),
      String(b.email || '').trim(),
      String(b.address || '').trim(),
      String(b.shipping_address || b.address || '').trim(),
      String(b.city || '').trim(),
      String(b.state || 'Tamil Nadu').trim(),
      String(b.pincode || '').trim(),
      String(b.gstin || '').trim().toUpperCase(),
      Number(b.credit_limit || 0),
      Number(b.credit_days || 30),
      b.is_active === undefined ? 1 : Number(b.is_active),
      new Date().toISOString(),
      id
    );
    recordAudit(req.authUser!.name, 'UPDATE', 'Parties', `PARTY#${id}`, `Updated party ${b.name}`);
    res.json({ ok: true });
  });

  // --- MASTERS: PRODUCTS ---
  router.get('/products', authMiddleware, (req, res) => {
    const search = String(req.query.q || '').trim().toLowerCase();
    const productType = String(req.query.product_type || '');
    const rows = db
      .prepare(
        `SELECT p.*, pc.name as category_name, u.name as unit_name,
                COALESCE((SELECT SUM(sb.quantity) FROM stock_balances sb WHERE sb.product_id = p.id), 0) as current_stock,
                COALESCE((SELECT SUM(sb.reserved_quantity) FROM stock_balances sb WHERE sb.product_id = p.id), 0) as reserved_stock
         FROM products p
         JOIN product_categories pc ON pc.id = p.category_id
         JOIN units u ON u.id = p.unit_id
         ORDER BY p.product_code ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const filtered = rows.filter((p) => {
      if (productType && productType !== 'All' && p.product_type !== productType) return false;
      if (!search) return true;
      return (
        String(p.product_name).toLowerCase().includes(search) ||
        String(p.product_code).toLowerCase().includes(search) ||
        String(p.hsn_code).toLowerCase().includes(search)
      );
    });
    res.json(filtered);
  });

  router.post('/products', authMiddleware, requirePerm('masters.write'), (req: AuthedRequest, res) => {
    const b = req.body as Record<string, unknown>;
    if (!b.product_code || !b.product_name || !b.category_id || !b.unit_id || !b.product_type) {
      res.status(400).json({ error: 'Product Code, Name, Category, Unit, and Type are required' });
      return;
    }
    const now = new Date().toISOString();
    try {
      const tx = db.transaction(() => {
        const r = db
          .prepare(
            `INSERT INTO products (
              product_code, product_name, category_id, unit_id, product_type, hsn_code,
              purchase_price, selling_price, mrp, gst_rate, reorder_level, is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          )
          .run(
            String(b.product_code).trim().toUpperCase(),
            String(b.product_name).trim(),
            Number(b.category_id),
            Number(b.unit_id),
            String(b.product_type),
            String(b.hsn_code || '').trim(),
            Number(b.purchase_price || 0),
            Number(b.selling_price || 0),
            Number(b.mrp || b.selling_price || 0),
            Number(b.gst_rate ?? 18),
            Number(b.reorder_level ?? 10),
            now,
            now
          );
        const prodId = Number(r.lastInsertRowid);
        const openingStock = Number(b.opening_stock || 0);
        const warehouseId = Number(b.warehouse_id || 1);
        if (openingStock > 0) {
          postStockMovement({
            product_id: prodId,
            warehouse_id: warehouseId,
            transaction_type: 'Opening Stock',
            transaction_id: prodId,
            reference_number: `OPEN-${String(b.product_code).trim().toUpperCase()}`,
            quantity_in: openingStock,
            quantity_out: 0,
            movement_date: '2026-11-29',
            remarks: 'Initial product opening stock',
            created_by: req.authUser!.name,
          });
        }
        recordAudit(req.authUser!.name, 'CREATE', 'Products', String(b.product_code), `Created product ${b.product_name}`);
        return prodId;
      });
      res.status(201).json({ id: tx() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.put('/products/:id', authMiddleware, requirePerm('masters.write'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body as Record<string, unknown>;
    const existing = db.prepare('SELECT purchase_price, selling_price, product_code FROM products WHERE id = ?').get(id) as
      | { purchase_price: number; selling_price: number; product_code: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const newPurchase = Number(b.purchase_price ?? existing.purchase_price);
    const newSelling = Number(b.selling_price ?? existing.selling_price);

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE products SET
          product_name = ?, category_id = ?, unit_id = ?, product_type = ?, hsn_code = ?,
          purchase_price = ?, selling_price = ?, mrp = ?, gst_rate = ?, reorder_level = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        String(b.product_name).trim(),
        Number(b.category_id),
        Number(b.unit_id),
        String(b.product_type),
        String(b.hsn_code || ''),
        newPurchase,
        newSelling,
        Number(b.mrp ?? newSelling),
        Number(b.gst_rate ?? 18),
        Number(b.reorder_level ?? 10),
        new Date().toISOString(),
        id
      );
      if (newPurchase !== existing.purchase_price || newSelling !== existing.selling_price) {
        db.prepare(
          `INSERT INTO product_price_history (product_id, old_purchase_price, new_purchase_price, old_selling_price, new_selling_price, changed_by, changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(id, existing.purchase_price, newPurchase, existing.selling_price, newSelling, req.authUser!.name, new Date().toISOString());
      }
      recordAudit(req.authUser!.name, 'UPDATE', 'Products', existing.product_code, `Updated product pricing/details`);
    });
    tx();
    res.json({ ok: true });
  });

  // --- SALES ORDERS ---
  router.get('/sales-orders', authMiddleware, (_req, res) => {
    const orders = db
      .prepare(
        `SELECT so.*, p.name as party_name, p.state as party_state
         FROM sales_orders so
         JOIN parties p ON p.id = so.party_id
         ORDER BY so.order_date DESC, so.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const itemStmt = db.prepare(
      `SELECT soi.*, pr.product_code, pr.product_name, pr.hsn_code, u.name as unit_name
       FROM sales_order_items soi
       JOIN products pr ON pr.id = soi.product_id
       JOIN units u ON u.id = pr.unit_id
       WHERE soi.sales_order_id = ?`
    );
    res.json(orders.map((o) => ({ ...o, items: itemStmt.all(o.id) })));
  });

  router.post('/sales-orders', authMiddleware, requirePerm('sales.write'), (req: AuthedRequest, res) => {
    const { party_id, order_date, expected_delivery_date, billing_address, delivery_address, notes, items } = req.body as {
      party_id: number;
      order_date: string;
      expected_delivery_date: string;
      billing_address?: string;
      delivery_address?: string;
      notes?: string;
      items: Array<{ product_id: number; quantity: number; unit_price: number; discount: number; tax_rate: number }>;
    };
    if (!party_id || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Customer and at least one product line are required' });
      return;
    }
    const party = db.prepare('SELECT id, name, state, address, shipping_address FROM parties WHERE id = ?').get(party_id) as
      | { id: number; name: string; state: string; address: string; shipping_address: string }
      | undefined;
    if (!party) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const companyState = getCompanySetting('company_state', 'Tamil Nadu');
    const isInterState = party.state.toLowerCase() !== companyState.toLowerCase();

    try {
      const totals = computeDocumentTotals(items, isInterState);
      const tx = db.transaction(() => {
        const orderNo = nextDocNumber('SALES_ORDER');
        const r = db
          .prepare(
            `INSERT INTO sales_orders (
              order_number, party_id, order_date, expected_delivery_date, billing_address, delivery_address,
              subtotal, discount, tax_amount, grand_total, status, notes, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?, ?, ?)`
          )
          .run(
            orderNo,
            party.id,
            order_date || '2026-11-29',
            expected_delivery_date || '2026-12-06',
            billing_address || party.address,
            delivery_address || party.shipping_address || party.address,
            totals.subtotal,
            totals.discount,
            totals.taxAmount,
            totals.grandTotal,
            notes || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const orderId = Number(r.lastInsertRowid);
        const insItem = db.prepare(
          `INSERT INTO sales_order_items (sales_order_id, product_id, ordered_quantity, invoiced_quantity, unit_price, discount, tax_rate, total)
           VALUES (?, ?, ?, 0, ?, ?, ?, ?)`
        );
        for (const l of items) {
          const calc = computeLineTotals(l);
          insItem.run(orderId, l.product_id, l.quantity, l.unit_price, l.discount, l.tax_rate, calc.total);
        }
        recordAudit(req.authUser!.name, 'CREATE', 'Sales Orders', orderNo, `Created sales order for ${party.name} (₹${totals.grandTotal})`);
        return { id: orderId, order_number: orderNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.patch('/sales-orders/:id/status', authMiddleware, requirePerm('sales.write'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status } = req.body as { status: string };
    const allowed = ['Draft', 'Approved', 'Closed', 'Cancelled'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'Invalid status' });
      return;
    }
    db.prepare('UPDATE sales_orders SET status = ? WHERE id = ?').run(status, id);
    recordAudit(req.authUser!.name, 'STATUS', 'Sales Orders', `SO#${id}`, `Status updated to ${status}`);
    res.json({ ok: true });
  });

  // --- SALES INVOICES (CRITICAL RULE: NEVER DEDUCTS STOCK!) ---
  router.get('/sales-invoices', authMiddleware, (_req, res) => {
    res.json(buildInvoiceList());
  });

  router.post('/sales-invoices', authMiddleware, requirePerm('sales.write'), (req: AuthedRequest, res) => {
    const { party_id, sales_order_id, invoice_date, due_date, billing_address, shipping_address, notes, items } = req.body as {
      party_id: number;
      sales_order_id?: number | null;
      invoice_date: string;
      due_date: string;
      billing_address?: string;
      shipping_address?: string;
      notes?: string;
      items: Array<{
        sales_order_item_id?: number | null;
        product_id: number;
        quantity: number;
        unit_price: number;
        discount: number;
        tax_rate: number;
      }>;
    };

    if (!party_id || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Customer and at least one invoice line are required' });
      return;
    }

    const party = db.prepare('SELECT id, name, state, address, shipping_address FROM parties WHERE id = ?').get(party_id) as
      | { id: number; name: string; state: string; address: string; shipping_address: string }
      | undefined;
    if (!party) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    // Price override permission enforcement
    if (!hasPermission(req.authUser!.role, 'sales.override_price')) {
      for (const l of items) {
        const prod = db.prepare('SELECT selling_price, product_name FROM products WHERE id = ?').get(l.product_id) as
          | { selling_price: number; product_name: string }
          | undefined;
        if (prod && Math.abs(l.unit_price - prod.selling_price) > 0.01 && !l.sales_order_item_id) {
          res.status(403).json({
            error: `Role "${req.authUser!.role}" cannot override default selling price for ${prod.product_name}`,
          });
          return;
        }
      }
    }

    const companyState = getCompanySetting('company_state', 'Tamil Nadu');
    const isInterState = party.state.toLowerCase() !== companyState.toLowerCase();

    try {
      const totals = computeDocumentTotals(items, isInterState);
      const tx = db.transaction(() => {
        // Validate against Sales Order remaining quantities if linked
        for (const l of items) {
          if (l.sales_order_item_id) {
            const soi = db
              .prepare('SELECT ordered_quantity, invoiced_quantity FROM sales_order_items WHERE id = ?')
              .get(l.sales_order_item_id) as { ordered_quantity: number; invoiced_quantity: number } | undefined;
            if (!soi) throw new Error('Linked sales order item not found');
            const v = validateInvoiceAgainstOrder(soi.ordered_quantity, soi.invoiced_quantity, l.quantity);
            if (!v.valid) throw new Error(v.error);
          }
        }

        const invNo = nextDocNumber('SALES_INVOICE');
        const invRes = db
          .prepare(
            `INSERT INTO sales_invoices (
              invoice_number, party_id, sales_order_id, invoice_date, due_date,
              billing_address, shipping_address, subtotal, discount, taxable_amount,
              cgst, sgst, igst, round_off, grand_total, payment_status, dispatch_status, status, notes, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', 'Pending', 'Posted', ?, ?, ?)`
          )
          .run(
            invNo,
            party.id,
            sales_order_id || null,
            invoice_date || '2026-11-29',
            due_date || '2026-12-29',
            billing_address || party.address,
            shipping_address || party.shipping_address || party.address,
            totals.subtotal,
            totals.discount,
            totals.taxableAmount,
            totals.cgst,
            totals.sgst,
            totals.igst,
            totals.roundOff,
            totals.grandTotal,
            notes || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const invoiceId = Number(invRes.lastInsertRowid);

        const insItem = db.prepare(
          `INSERT INTO sales_invoice_items (
            invoice_id, sales_order_item_id, product_id, quantity, dispatched_quantity,
            unit_price, discount, tax_rate, taxable_amount, total
          ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
        );
        for (const l of items) {
          const calc = computeLineTotals(l);
          insItem.run(
            invoiceId,
            l.sales_order_item_id || null,
            l.product_id,
            l.quantity,
            l.unit_price,
            l.discount,
            l.tax_rate,
            calc.taxable,
            calc.total
          );
          if (l.sales_order_item_id) {
            db.prepare('UPDATE sales_order_items SET invoiced_quantity = invoiced_quantity + ? WHERE id = ?').run(
              l.quantity,
              l.sales_order_item_id
            );
          }
        }

        // Update linked sales order status
        if (sales_order_id) {
          const soItems = db
            .prepare('SELECT ordered_quantity, invoiced_quantity FROM sales_order_items WHERE sales_order_id = ?')
            .all(sales_order_id) as Array<{ ordered_quantity: number; invoiced_quantity: number }>;
          const allDone = soItems.every((x) => x.invoiced_quantity + 0.0001 >= x.ordered_quantity);
          db.prepare('UPDATE sales_orders SET status = ? WHERE id = ?').run(
            allDone ? 'Invoiced' : 'Partially Invoiced',
            sales_order_id
          );
        }

        // Post double-entry accounting (Receivable Dr / Sales & Output GST Cr). Notice: NO stock deduction here!
        const arAcc = getAccountIdByCode('1100');
        const salesAcc = getAccountIdByCode('4000');
        const gstAcc = getAccountIdByCode('2100');
        const salesCredit = fromPaise(toPaise(totals.taxableAmount) + toPaise(totals.roundOff));
        const jLines = [
          { account_id: arAcc, party_id: party.id, debit: totals.grandTotal, credit: 0, description: `Receivable for ${invNo}` },
          { account_id: salesAcc, debit: 0, credit: salesCredit, description: `Sales revenue ${invNo}` },
        ];
        if (totals.taxAmount > 0) {
          jLines.push({
            account_id: gstAcc,
            debit: 0,
            credit: totals.taxAmount,
            description: isInterState ? `Output IGST ${invNo}` : `Output CGST+SGST ${invNo}`,
          });
        }
        postBalancedJournal({
          voucher_type: 'Sales',
          entry_date: invoice_date || '2026-11-29',
          reference_number: invNo,
          narration: `Sales Invoice ${invNo} to ${party.name} (Pending separate dispatch)`,
          created_by: req.authUser!.name,
          lines: jLines,
        });

        recordAudit(
          req.authUser!.name,
          'CREATE',
          'Sales Invoices',
          invNo,
          `Posted invoice ₹${totals.grandTotal} to ${party.name} (stock unchanged pending dispatch)`
        );
        return { id: invoiceId, invoice_number: invNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/sales-invoices/:id/cancel', authMiddleware, requirePerm('sales.cancel'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    try {
      const tx = db.transaction(() => {
        const inv = db.prepare('SELECT * FROM sales_invoices WHERE id = ?').get(id) as Record<string, unknown> | undefined;
        if (!inv) throw new Error('Invoice not found');
        if (inv.status === 'Cancelled') throw new Error('Invoice is already cancelled');
        const disp = db
          .prepare(`SELECT COUNT(*) as c FROM dispatches WHERE invoice_id = ? AND status != 'Cancelled'`)
          .get(id) as { c: number };
        if (disp.c > 0) {
          throw new Error('Cannot cancel invoice with active dispatches. Cancel the dispatch first.');
        }

        db.prepare(`UPDATE sales_invoices SET status = 'Cancelled' WHERE id = ?`).run(id);

        // Reverse accounting journal traceably
        const arAcc = getAccountIdByCode('1100');
        const salesAcc = getAccountIdByCode('4000');
        const gstAcc = getAccountIdByCode('2100');
        const taxAmt = fromPaise(toPaise(Number(inv.cgst)) + toPaise(Number(inv.sgst)) + toPaise(Number(inv.igst)));
        const salesRev = fromPaise(toPaise(Number(inv.taxable_amount)) + toPaise(Number(inv.round_off)));
        const revLines = [
          { account_id: salesAcc, debit: salesRev, credit: 0, description: `Sales reversal for ${inv.invoice_number}` },
          { account_id: arAcc, party_id: Number(inv.party_id), debit: 0, credit: Number(inv.grand_total), description: `Cancel receivable ${inv.invoice_number}` },
        ];
        if (taxAmt > 0) {
          revLines.push({ account_id: gstAcc, debit: taxAmt, credit: 0, description: `Output GST reversal ${inv.invoice_number}` });
        }
        postBalancedJournal({
          voucher_type: 'Reversal',
          entry_date: '2026-11-29',
          reference_number: String(inv.invoice_number),
          narration: `Authorized reversal of cancelled invoice ${inv.invoice_number}`,
          created_by: req.authUser!.name,
          lines: revLines,
        });
        recordAudit(req.authUser!.name, 'CANCEL', 'Sales Invoices', String(inv.invoice_number), 'Cancelled invoice with traceable reversal journal');
      });
      tx();
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- SEPARATE DISPATCH MANAGEMENT ---
  router.get('/dispatches/pending', authMiddleware, (_req, res) => {
    res.json(
      buildInvoiceList(`WHERE si.status = 'Posted' AND si.dispatch_status IN ('Pending', 'Partially Dispatched')`)
    );
  });

  router.get('/dispatches', authMiddleware, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT d.*, si.invoice_number, p.name as party_name, t.name as transporter_name
         FROM dispatches d
         JOIN sales_invoices si ON si.id = d.invoice_id
         JOIN parties p ON p.id = d.party_id
         LEFT JOIN transporters t ON t.id = d.transporter_id
         ORDER BY d.dispatch_date DESC, d.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const itemStmt = db.prepare(
      `SELECT di.*, pr.product_code, pr.product_name, u.name as unit_name, w.name as warehouse_name
       FROM dispatch_items di
       JOIN products pr ON pr.id = di.product_id
       JOIN units u ON u.id = pr.unit_id
       JOIN warehouses w ON w.id = di.warehouse_id
       WHERE di.dispatch_id = ?`
    );
    res.json(rows.map((r) => ({ ...r, items: itemStmt.all(r.id) })));
  });

  router.post('/dispatches', authMiddleware, requirePerm('dispatch.write'), (req: AuthedRequest, res) => {
    const {
      invoice_id,
      dispatch_date,
      transporter_id,
      vehicle_number,
      driver_name,
      lr_number,
      eway_bill_number,
      delivery_address,
      remarks,
      items,
    } = req.body as {
      invoice_id: number;
      dispatch_date: string;
      transporter_id?: number | null;
      vehicle_number?: string;
      driver_name?: string;
      lr_number?: string;
      eway_bill_number?: string;
      delivery_address?: string;
      remarks?: string;
      items: Array<{ invoice_item_id: number; warehouse_id: number; quantity: number }>;
    };

    if (!invoice_id || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Invoice and at least one dispatch item are required' });
      return;
    }

    try {
      const tx = db.transaction(() => {
        const inv = db.prepare('SELECT * FROM sales_invoices WHERE id = ?').get(invoice_id) as
          | { id: number; invoice_number: string; party_id: number; shipping_address: string; status: string }
          | undefined;
        if (!inv) throw new Error('Invoice not found');
        if (inv.status !== 'Posted') throw new Error('Cannot dispatch against a cancelled invoice');

        const dspNo = nextDocNumber('DISPATCH');
        const dspRes = db
          .prepare(
            `INSERT INTO dispatches (
              dispatch_number, invoice_id, party_id, dispatch_date, transporter_id,
              vehicle_number, driver_name, lr_number, eway_bill_number, delivery_address, status, remarks, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Dispatched', ?, ?, ?)`
          )
          .run(
            dspNo,
            inv.id,
            inv.party_id,
            dispatch_date || '2026-11-29',
            transporter_id || null,
            String(vehicle_number || '').trim().toUpperCase(),
            String(driver_name || '').trim(),
            String(lr_number || '').trim(),
            String(eway_bill_number || '').trim(),
            delivery_address || inv.shipping_address,
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const dispatchId = Number(dspRes.lastInsertRowid);

        for (const item of items) {
          const qty = Number(item.quantity);
          if (qty <= 0) continue;
          const invItem = db
            .prepare('SELECT id, product_id, quantity, dispatched_quantity FROM sales_invoice_items WHERE id = ? AND invoice_id = ?')
            .get(item.invoice_item_id, inv.id) as
            | { id: number; product_id: number; quantity: number; dispatched_quantity: number }
            | undefined;
          if (!invItem) throw new Error('Invoice line item not found');

          const available = getStockBalance(invItem.product_id, item.warehouse_id);
          const check = validateDispatchQuantity(invItem.quantity, invItem.dispatched_quantity, qty, available);
          if (!check.valid) throw new Error(check.error);

          db.prepare(
            `INSERT INTO dispatch_items (dispatch_id, invoice_item_id, product_id, warehouse_id, quantity)
             VALUES (?, ?, ?, ?, ?)`
          ).run(dispatchId, invItem.id, invItem.product_id, item.warehouse_id, qty);

          db.prepare('UPDATE sales_invoice_items SET dispatched_quantity = dispatched_quantity + ? WHERE id = ?').run(
            qty,
            invItem.id
          );

          postStockMovement({
            product_id: invItem.product_id,
            warehouse_id: item.warehouse_id,
            transaction_type: 'Sales Dispatch',
            transaction_id: dispatchId,
            reference_number: dspNo,
            quantity_in: 0,
            quantity_out: qty,
            movement_date: dispatch_date || '2026-11-29',
            remarks: `Dispatched against ${inv.invoice_number}`,
            created_by: req.authUser!.name,
          });
        }

        refreshInvoiceDispatchStatus(inv.id);
        recordAudit(req.authUser!.name, 'DISPATCH', 'Dispatch', dspNo, `Confirmed dispatch against ${inv.invoice_number} and deducted stock`);
        return { id: dispatchId, dispatch_number: dspNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.patch('/dispatches/:id/status', authMiddleware, requirePerm('dispatch.write'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status } = req.body as { status: string };
    const allowed = ['Dispatched', 'In Transit', 'Delivered'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'Invalid delivery status' });
      return;
    }
    db.prepare(`UPDATE dispatches SET status = ? WHERE id = ? AND status != 'Cancelled'`).run(status, id);
    recordAudit(req.authUser!.name, 'STATUS', 'Dispatch', `DSP#${id}`, `Updated dispatch status to ${status}`);
    res.json({ ok: true });
  });

  router.post('/dispatches/:id/cancel', authMiddleware, requirePerm('dispatch.cancel'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    try {
      const tx = db.transaction(() => {
        const dsp = db.prepare('SELECT * FROM dispatches WHERE id = ?').get(id) as
          | { id: number; dispatch_number: string; invoice_id: number; status: string }
          | undefined;
        if (!dsp) throw new Error('Dispatch record not found');
        if (dsp.status === 'Cancelled') throw new Error('Dispatch is already cancelled');

        const items = db.prepare('SELECT * FROM dispatch_items WHERE dispatch_id = ?').all(id) as Array<{
          invoice_item_id: number;
          product_id: number;
          warehouse_id: number;
          quantity: number;
        }>;

        db.prepare(`UPDATE dispatches SET status = 'Cancelled' WHERE id = ?`).run(id);

        for (const item of items) {
          db.prepare('UPDATE sales_invoice_items SET dispatched_quantity = MAX(0, dispatched_quantity - ?) WHERE id = ?').run(
            item.quantity,
            item.invoice_item_id
          );
          postStockMovement({
            product_id: item.product_id,
            warehouse_id: item.warehouse_id,
            transaction_type: 'Dispatch Reversal',
            transaction_id: dsp.id,
            reference_number: `REV-${dsp.dispatch_number}`,
            quantity_in: item.quantity,
            quantity_out: 0,
            movement_date: '2026-11-29',
            remarks: `Stock restored due to cancelled dispatch ${dsp.dispatch_number}`,
            created_by: req.authUser!.name,
          });
        }

        refreshInvoiceDispatchStatus(dsp.invoice_id);
        recordAudit(req.authUser!.name, 'CANCEL', 'Dispatch', dsp.dispatch_number, 'Cancelled dispatch and posted traceable stock reversal');
      });
      tx();
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- PURCHASE MANAGEMENT (PO -> GRN -> PURCHASE BILL -> RETURNS) ---
  router.get('/purchase-orders', authMiddleware, (_req, res) => {
    const orders = db
      .prepare(
        `SELECT po.*, p.name as party_name
         FROM purchase_orders po
         JOIN parties p ON p.id = po.party_id
         ORDER BY po.order_date DESC, po.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const itemStmt = db.prepare(
      `SELECT poi.*, pr.product_code, pr.product_name, u.name as unit_name
       FROM purchase_order_items poi
       JOIN products pr ON pr.id = poi.product_id
       JOIN units u ON u.id = pr.unit_id
       WHERE poi.purchase_order_id = ?`
    );
    res.json(orders.map((o) => ({ ...o, items: itemStmt.all(o.id) })));
  });

  router.post('/purchase-orders', authMiddleware, requirePerm('purchase.write'), (req: AuthedRequest, res) => {
    const { party_id, order_date, expected_delivery_date, remarks, items } = req.body as {
      party_id: number;
      order_date: string;
      expected_delivery_date: string;
      remarks?: string;
      items: Array<{ product_id: number; quantity: number; unit_price: number; discount: number; tax_rate: number }>;
    };
    if (!party_id || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Supplier and at least one item are required' });
      return;
    }
    try {
      const totals = computeDocumentTotals(items, false);
      const tx = db.transaction(() => {
        const poNo = nextDocNumber('PURCHASE_ORDER');
        const r = db
          .prepare(
            `INSERT INTO purchase_orders (po_number, party_id, order_date, expected_delivery_date, subtotal, discount, tax_amount, grand_total, status, remarks, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?, ?, ?)`
          )
          .run(
            poNo,
            party_id,
            order_date || '2026-11-29',
            expected_delivery_date || '2026-12-07',
            totals.subtotal,
            totals.discount,
            totals.taxAmount,
            totals.grandTotal,
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const poId = Number(r.lastInsertRowid);
        const insItem = db.prepare(
          `INSERT INTO purchase_order_items (purchase_order_id, product_id, ordered_quantity, received_quantity, unit_price, discount, tax_rate, total)
           VALUES (?, ?, ?, 0, ?, ?, ?, ?)`
        );
        for (const l of items) {
          const calc = computeLineTotals(l);
          insItem.run(poId, l.product_id, l.quantity, l.unit_price, l.discount, l.tax_rate, calc.total);
        }
        recordAudit(req.authUser!.name, 'CREATE', 'Purchase Orders', poNo, `Created PO ₹${totals.grandTotal} (stock updates on GRN)`);
        return { id: poId, po_number: poNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/goods-receipts', authMiddleware, (_req, res) => {
    const grns = db
      .prepare(
        `SELECT gr.*, p.name as party_name, po.po_number
         FROM goods_receipts gr
         JOIN parties p ON p.id = gr.party_id
         LEFT JOIN purchase_orders po ON po.id = gr.purchase_order_id
         ORDER BY gr.receipt_date DESC, gr.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const itemStmt = db.prepare(
      `SELECT gri.*, pr.product_code, pr.product_name, u.name as unit_name, w.name as warehouse_name
       FROM goods_receipt_items gri
       JOIN products pr ON pr.id = gri.product_id
       JOIN units u ON u.id = pr.unit_id
       JOIN warehouses w ON w.id = gri.warehouse_id
       WHERE gri.goods_receipt_id = ?`
    );
    res.json(grns.map((g) => ({ ...g, items: itemStmt.all(g.id) })));
  });

  router.post('/goods-receipts', authMiddleware, requirePerm('purchase.write'), (req: AuthedRequest, res) => {
    const { purchase_order_id, party_id, receipt_date, supplier_challan, remarks, items } = req.body as {
      purchase_order_id?: number | null;
      party_id: number;
      receipt_date: string;
      supplier_challan?: string;
      remarks?: string;
      items: Array<{
        po_item_id?: number | null;
        product_id: number;
        warehouse_id: number;
        quantity: number;
        unit_price: number;
        quality_status?: string;
      }>;
    };
    if (!party_id || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Supplier and received items are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const grnNo = nextDocNumber('GOODS_RECEIPT');
        const r = db
          .prepare(
            `INSERT INTO goods_receipts (grn_number, purchase_order_id, party_id, receipt_date, supplier_challan, remarks, status, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'Confirmed', ?, ?)`
          )
          .run(
            grnNo,
            purchase_order_id || null,
            party_id,
            receipt_date || '2026-11-29',
            supplier_challan || '',
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const grnId = Number(r.lastInsertRowid);

        for (const item of items) {
          if (item.quantity <= 0) throw new Error('Received quantity must be greater than zero');
          db.prepare(
            `INSERT INTO goods_receipt_items (goods_receipt_id, po_item_id, product_id, warehouse_id, quantity, unit_price, quality_status)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(grnId, item.po_item_id || null, item.product_id, item.warehouse_id, item.quantity, item.unit_price, item.quality_status || 'Accepted');

          if (item.po_item_id) {
            db.prepare('UPDATE purchase_order_items SET received_quantity = received_quantity + ? WHERE id = ?').run(
              item.quantity,
              item.po_item_id
            );
          }

          // Stock rule: Stock increases ONLY on confirmed goods receipt
          postStockMovement({
            product_id: item.product_id,
            warehouse_id: item.warehouse_id,
            transaction_type: 'Purchase Goods Receipt',
            transaction_id: grnId,
            reference_number: grnNo,
            quantity_in: item.quantity,
            quantity_out: 0,
            movement_date: receipt_date || '2026-11-29',
            remarks: supplier_challan ? `Challan ${supplier_challan}` : 'Confirmed goods receipt',
            created_by: req.authUser!.name,
          });
        }

        if (purchase_order_id) {
          const poItems = db
            .prepare('SELECT ordered_quantity, received_quantity FROM purchase_order_items WHERE purchase_order_id = ?')
            .all(purchase_order_id) as Array<{ ordered_quantity: number; received_quantity: number }>;
          const allRec = poItems.every((x) => x.received_quantity + 0.0001 >= x.ordered_quantity);
          db.prepare('UPDATE purchase_orders SET status = ? WHERE id = ?').run(
            allRec ? 'Received' : 'Partially Received',
            purchase_order_id
          );
        }

        recordAudit(req.authUser!.name, 'GRN', 'Purchase', grnNo, `Confirmed Goods Receipt and increased stock`);
        return { id: grnId, grn_number: grnNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/purchase-bills', authMiddleware, (_req, res) => {
    const bills = db
      .prepare(
        `SELECT pb.*, p.name as party_name, po.po_number, gr.grn_number,
                COALESCE((SELECT SUM(pa.allocated_amount) FROM payment_allocations pa WHERE pa.purchase_bill_id = pb.id), 0) as paid_amount
         FROM purchase_bills pb
         JOIN parties p ON p.id = pb.party_id
         LEFT JOIN purchase_orders po ON po.id = pb.purchase_order_id
         LEFT JOIN goods_receipts gr ON gr.id = pb.goods_receipt_id
         ORDER BY pb.bill_date DESC, pb.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const itemStmt = db.prepare(
      `SELECT pbi.*, pr.product_code, pr.product_name, u.name as unit_name
       FROM purchase_bill_items pbi
       JOIN products pr ON pr.id = pbi.product_id
       JOIN units u ON u.id = pr.unit_id
       WHERE pbi.purchase_bill_id = ?`
    );
    res.json(
      bills.map((b) => {
        const gt = Number(b.grand_total);
        const paid = Number(b.paid_amount);
        return {
          ...b,
          paid_amount: paid,
          balance_due: b.status === 'Cancelled' ? 0 : Math.max(0, fromPaise(toPaise(gt) - toPaise(paid))),
          items: itemStmt.all(b.id),
        };
      })
    );
  });

  router.post('/purchase-bills', authMiddleware, requirePerm('purchase.write'), (req: AuthedRequest, res) => {
    const {
      supplier_invoice_number,
      party_id,
      purchase_order_id,
      goods_receipt_id,
      bill_date,
      due_date,
      additional_charges,
      notes,
      items,
    } = req.body as {
      supplier_invoice_number: string;
      party_id: number;
      purchase_order_id?: number | null;
      goods_receipt_id?: number | null;
      bill_date: string;
      due_date: string;
      additional_charges?: number;
      notes?: string;
      items: Array<{ product_id: number; quantity: number; unit_price: number; discount: number; tax_rate: number }>;
    };
    if (!party_id || !supplier_invoice_number || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Supplier, supplier invoice number, and bill items are required' });
      return;
    }
    try {
      const totals = computeDocumentTotals(items, false, Number(additional_charges || 0), true);
      const tx = db.transaction(() => {
        const billNo = nextDocNumber('PURCHASE_BILL');
        const r = db
          .prepare(
            `INSERT INTO purchase_bills (
              bill_number, supplier_invoice_number, party_id, purchase_order_id, goods_receipt_id,
              bill_date, due_date, subtotal, discount, tax_amount, additional_charges, grand_total,
              payment_status, status, notes, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', 'Posted', ?, ?, ?)`
          )
          .run(
            billNo,
            supplier_invoice_number.trim(),
            party_id,
            purchase_order_id || null,
            goods_receipt_id || null,
            bill_date || '2026-11-29',
            due_date || '2026-12-29',
            totals.subtotal,
            totals.discount,
            totals.taxAmount,
            Number(additional_charges || 0),
            totals.grandTotal,
            notes || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const billId = Number(r.lastInsertRowid);
        const insItem = db.prepare(
          `INSERT INTO purchase_bill_items (purchase_bill_id, product_id, quantity, unit_price, discount, tax_rate, total)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        for (const l of items) {
          const calc = computeLineTotals(l);
          insItem.run(billId, l.product_id, l.quantity, l.unit_price, l.discount, l.tax_rate, calc.total);
        }

        const purchaseAcc = getAccountIdByCode('5000');
        const inputGstAcc = getAccountIdByCode('1300');
        const apAcc = getAccountIdByCode('2000');
        const purchaseDebit = fromPaise(
          toPaise(totals.taxableAmount) + toPaise(Number(additional_charges || 0)) + toPaise(totals.roundOff)
        );
        const jLines = [
          { account_id: purchaseAcc, debit: purchaseDebit, credit: 0, description: `Purchase bill ${billNo}` },
          { account_id: apAcc, party_id, debit: 0, credit: totals.grandTotal, description: `Payable for ${billNo}` },
        ];
        if (totals.taxAmount > 0) {
          jLines.push({ account_id: inputGstAcc, debit: totals.taxAmount, credit: 0, description: `Input GST ${billNo}` });
        }
        postBalancedJournal({
          voucher_type: 'Purchase',
          entry_date: bill_date || '2026-11-29',
          reference_number: billNo,
          narration: `Purchase Bill ${billNo} (Supplier Ref: ${supplier_invoice_number})`,
          created_by: req.authUser!.name,
          lines: jLines,
        });

        recordAudit(req.authUser!.name, 'CREATE', 'Purchase Bills', billNo, `Posted purchase bill ₹${totals.grandTotal}`);
        return { id: billId, bill_number: billNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/purchase-returns', authMiddleware, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT prt.*, p.name as party_name, pr.product_name, w.name as warehouse_name, pb.bill_number
         FROM purchase_returns prt
         JOIN parties p ON p.id = prt.party_id
         JOIN products pr ON pr.id = prt.product_id
         JOIN warehouses w ON w.id = prt.warehouse_id
         LEFT JOIN purchase_bills pb ON pb.id = prt.purchase_bill_id
         ORDER BY prt.return_date DESC, prt.id DESC`
      )
      .all();
    res.json(rows);
  });

  router.post('/purchase-returns', authMiddleware, requirePerm('purchase.write'), (req: AuthedRequest, res) => {
    const { purchase_bill_id, party_id, product_id, warehouse_id, return_date, quantity, rate, reason } = req.body as {
      purchase_bill_id?: number | null;
      party_id: number;
      product_id: number;
      warehouse_id: number;
      return_date: string;
      quantity: number;
      rate: number;
      reason: string;
    };
    if (!party_id || !product_id || !warehouse_id || Number(quantity) <= 0) {
      res.status(400).json({ error: 'Supplier, product, warehouse, and positive quantity are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const retNo = nextDocNumber('PURCHASE_RETURN');
        const amount = fromPaise(Math.round(Number(quantity) * toPaise(Number(rate))));
        const r = db
          .prepare(
            `INSERT INTO purchase_returns (return_number, purchase_bill_id, party_id, product_id, warehouse_id, return_date, quantity, rate, amount, reason, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            retNo,
            purchase_bill_id || null,
            party_id,
            product_id,
            warehouse_id,
            return_date || '2026-11-29',
            Number(quantity),
            Number(rate),
            amount,
            reason || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const retId = Number(r.lastInsertRowid);
        postStockMovement({
          product_id,
          warehouse_id,
          transaction_type: 'Purchase Return',
          transaction_id: retId,
          reference_number: retNo,
          quantity_in: 0,
          quantity_out: Number(quantity),
          movement_date: return_date || '2026-11-29',
          remarks: reason || 'Returned to supplier',
          created_by: req.authUser!.name,
        });
        if (amount > 0) {
          const apAcc = getAccountIdByCode('2000');
          const purchaseAcc = getAccountIdByCode('5000');
          postBalancedJournal({
            voucher_type: 'Purchase Return',
            entry_date: return_date || '2026-11-29',
            reference_number: retNo,
            narration: `Purchase Return ${retNo}: ${reason || 'Debit note to supplier'}`,
            created_by: req.authUser!.name,
            lines: [
              { account_id: apAcc, party_id, debit: amount, credit: 0, description: `Debit note ${retNo}` },
              { account_id: purchaseAcc, debit: 0, credit: amount, description: `Purchase return credit ${retNo}` },
            ],
          });
        }
        recordAudit(req.authUser!.name, 'RETURN', 'Purchase', retNo, `Recorded purchase return qty ${quantity}`);
        return { id: retId, return_number: retNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  return router;
}
