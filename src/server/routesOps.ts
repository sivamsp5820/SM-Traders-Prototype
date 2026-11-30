import express from 'express';
import {
  calculateBomRequirements,
  fromPaise,
  reconcileStockLedger,
  roundQty,
  toPaise,
  validateAllocations,
} from '../shared/erpEngine';
import {
  db,
  getAccountIdByCode,
  hashPassword,
  nextDocNumber,
  postBalancedJournal,
  postStockMovement,
  recordAudit,
  refreshBillPaymentStatus,
  refreshInvoicePaymentStatus,
} from './db';
import {
  authMiddleware,
  computePartyBalances,
  getCompanySetting,
  requirePerm,
  type AuthedRequest,
} from './routesCore';

export function createOpsRouter() {
  const router = express.Router();

  // --- MANUFACTURING: BOMs & PRODUCTION ORDERS ---
  router.get('/boms', authMiddleware, (_req, res) => {
    const boms = db
      .prepare(
        `SELECT b.*, pr.product_name as finished_product_name, pr.product_code as finished_product_code
         FROM boms b
         JOIN products pr ON pr.id = b.finished_product_id
         ORDER BY b.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const itemStmt = db.prepare(
      `SELECT bi.*, pr.product_code, pr.product_name, pr.purchase_price, u.name as unit_name,
              COALESCE((SELECT SUM(sb.quantity) FROM stock_balances sb WHERE sb.product_id = bi.raw_material_id), 0) as available_stock
       FROM bom_items bi
       JOIN products pr ON pr.id = bi.raw_material_id
       JOIN units u ON u.id = pr.unit_id
       WHERE bi.bom_id = ?`
    );
    res.json(boms.map((b) => ({ ...b, items: itemStmt.all(b.id) })));
  });

  router.post('/boms', authMiddleware, requirePerm('manufacturing.write'), (req: AuthedRequest, res) => {
    const { bom_code, finished_product_id, version, output_quantity, effective_date, items } = req.body as {
      bom_code: string;
      finished_product_id: number;
      version?: string;
      output_quantity: number;
      effective_date?: string;
      items: Array<{ raw_material_id: number; quantity_required: number; wastage_percent: number }>;
    };
    if (!bom_code || !finished_product_id || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'BOM Code, finished product, and raw material components are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const r = db
          .prepare(
            `INSERT INTO boms (bom_code, finished_product_id, version, output_quantity, effective_date, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, 1, ?)`
          )
          .run(
            bom_code.trim().toUpperCase(),
            finished_product_id,
            version || '1.0',
            Number(output_quantity || 1),
            effective_date || '2026-11-29',
            new Date().toISOString()
          );
        const bomId = Number(r.lastInsertRowid);
        const ins = db.prepare(
          'INSERT INTO bom_items (bom_id, raw_material_id, quantity_required, wastage_percent) VALUES (?, ?, ?, ?)'
        );
        for (const it of items) {
          if (Number(it.quantity_required) <= 0) throw new Error('Component quantity must be positive');
          ins.run(bomId, it.raw_material_id, Number(it.quantity_required), Number(it.wastage_percent || 0));
        }
        recordAudit(req.authUser!.name, 'CREATE', 'Manufacturing', bom_code.trim().toUpperCase(), `Created BOM with ${items.length} components`);
        return bomId;
      });
      res.status(201).json({ id: tx() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/production-orders', authMiddleware, (_req, res) => {
    const orders = db
      .prepare(
        `SELECT po.*, pr.product_name as finished_product_name, pr.product_code as finished_product_code,
                b.bom_code, b.output_quantity as bom_output_qty, w.name as warehouse_name
         FROM production_orders po
         JOIN products pr ON pr.id = po.finished_product_id
         JOIN boms b ON b.id = po.bom_id
         JOIN warehouses w ON w.id = po.warehouse_id
         ORDER BY po.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const bomItemsStmt = db.prepare(
      `SELECT bi.raw_material_id, bi.quantity_required, bi.wastage_percent,
              pr.product_code, pr.product_name, pr.purchase_price, u.name as unit_name,
              COALESCE((SELECT SUM(sb.quantity) FROM stock_balances sb WHERE sb.product_id = bi.raw_material_id), 0) as available_stock
       FROM bom_items bi
       JOIN products pr ON pr.id = bi.raw_material_id
       JOIN units u ON u.id = pr.unit_id
       WHERE bi.bom_id = ?`
    );

    const enriched = orders.map((o) => {
      const bItems = bomItemsStmt.all(o.bom_id) as Array<{
        raw_material_id: number;
        quantity_required: number;
        wastage_percent: number;
        product_code: string;
        product_name: string;
        purchase_price: number;
        unit_name: string;
        available_stock: number;
      }>;
      const calc = calculateBomRequirements(
        Number(o.bom_output_qty || 1),
        Number(o.planned_quantity),
        bItems.map((bi) => ({
          raw_material_id: bi.raw_material_id,
          quantity_required: bi.quantity_required,
          wastage_percent: bi.wastage_percent,
          available_stock: bi.available_stock,
          unit_cost: bi.purchase_price,
        }))
      );
      const requirements = bItems.map((bi, idx) => {
        const issued = (
          db
            .prepare(
              'SELECT COALESCE(SUM(quantity), 0) as q FROM material_issues WHERE production_order_id = ? AND raw_material_id = ?'
            )
            .get(o.id, bi.raw_material_id) as { q: number }
        ).q;
        const returned = (
          db
            .prepare(
              'SELECT COALESCE(SUM(quantity), 0) as q FROM material_returns WHERE production_order_id = ? AND raw_material_id = ?'
            )
            .get(o.id, bi.raw_material_id) as { q: number }
        ).q;
        return {
          raw_material_id: bi.raw_material_id,
          product_code: bi.product_code,
          product_name: bi.product_name,
          unit_name: bi.unit_name,
          required_qty: calc[idx].required_qty,
          issued_qty: roundQty(issued),
          returned_qty: roundQty(returned),
          available_qty: roundQty(bi.available_stock),
          unit_cost: bi.purchase_price,
        };
      });
      return { ...o, requirements };
    });

    res.json(enriched);
  });

  router.post('/production-orders', authMiddleware, requirePerm('manufacturing.write'), (req: AuthedRequest, res) => {
    const { bom_id, warehouse_id, planned_quantity, planned_start_date, planned_completion_date, responsible_user, notes } =
      req.body as {
        bom_id: number;
        warehouse_id: number;
        planned_quantity: number;
        planned_start_date: string;
        planned_completion_date: string;
        responsible_user?: string;
        notes?: string;
      };
    if (!bom_id || Number(planned_quantity) <= 0) {
      res.status(400).json({ error: 'BOM and positive planned quantity are required' });
      return;
    }
    const bom = db.prepare('SELECT * FROM boms WHERE id = ?').get(bom_id) as
      | { id: number; finished_product_id: number; output_quantity: number }
      | undefined;
    if (!bom) {
      res.status(404).json({ error: 'BOM not found' });
      return;
    }
    const bomItems = db
      .prepare(
        `SELECT bi.raw_material_id, bi.quantity_required, bi.wastage_percent, pr.purchase_price
         FROM bom_items bi JOIN products pr ON pr.id = bi.raw_material_id WHERE bi.bom_id = ?`
      )
      .all(bom.id) as Array<{
      raw_material_id: number;
      quantity_required: number;
      wastage_percent: number;
      purchase_price: number;
    }>;

    const reqs = calculateBomRequirements(
      bom.output_quantity,
      Number(planned_quantity),
      bomItems.map((b) => ({
        raw_material_id: b.raw_material_id,
        quantity_required: b.quantity_required,
        wastage_percent: b.wastage_percent,
        available_stock: 0,
        unit_cost: b.purchase_price,
      }))
    );
    const estCost = fromPaise(reqs.reduce((sum, r) => sum + toPaise(r.estimated_cost), 0));

    const tx = db.transaction(() => {
      const prodNo = nextDocNumber('PRODUCTION_ORDER');
      const r = db
        .prepare(
          `INSERT INTO production_orders (
            production_number, finished_product_id, bom_id, warehouse_id, planned_quantity,
            completed_quantity, rejected_quantity, wastage_quantity,
            planned_start_date, planned_completion_date, estimated_cost, actual_cost,
            status, responsible_user, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, 0, 'Planned', ?, ?, ?)`
        )
        .run(
          prodNo,
          bom.finished_product_id,
          bom.id,
          Number(warehouse_id || 1),
          Number(planned_quantity),
          planned_start_date || '2026-11-29',
          planned_completion_date || '2026-12-05',
          estCost,
          responsible_user || req.authUser!.name,
          notes || '',
          new Date().toISOString()
        );
      recordAudit(req.authUser!.name, 'CREATE', 'Manufacturing', prodNo, `Created production order for qty ${planned_quantity}`);
      return { id: Number(r.lastInsertRowid), production_number: prodNo };
    });
    res.status(201).json(tx());
  });

  router.post('/production-orders/:id/issue', authMiddleware, requirePerm('manufacturing.write'), (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const { raw_material_id, warehouse_id, quantity, issue_date, remarks } = req.body as {
      raw_material_id: number;
      warehouse_id: number;
      quantity: number;
      issue_date?: string;
      remarks?: string;
    };
    if (!raw_material_id || !warehouse_id || Number(quantity) <= 0) {
      res.status(400).json({ error: 'Raw material, warehouse, and positive quantity are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const order = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(orderId) as
          | { id: number; production_number: string; actual_start_date: string | null }
          | undefined;
        if (!order) throw new Error('Production order not found');
        const mat = db.prepare('SELECT purchase_price FROM products WHERE id = ?').get(raw_material_id) as
          | { purchase_price: number }
          | undefined;
        const unitCost = mat?.purchase_price ?? 0;
        const issueNo = nextDocNumber('MATERIAL_ISSUE');
        const r = db
          .prepare(
            `INSERT INTO material_issues (issue_number, production_order_id, raw_material_id, warehouse_id, quantity, unit_cost, issue_date, remarks, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            issueNo,
            orderId,
            raw_material_id,
            warehouse_id,
            Number(quantity),
            unitCost,
            issue_date || '2026-11-29',
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const issueId = Number(r.lastInsertRowid);

        postStockMovement({
          product_id: raw_material_id,
          warehouse_id,
          transaction_type: 'Material Issue',
          transaction_id: issueId,
          reference_number: `${issueNo} (${order.production_number})`,
          quantity_in: 0,
          quantity_out: Number(quantity),
          movement_date: issue_date || '2026-11-29',
          remarks: remarks || `Issued to ${order.production_number}`,
          created_by: req.authUser!.name,
        });

        const addCost = fromPaise(Math.round(Number(quantity) * toPaise(unitCost)));
        db.prepare(
          `UPDATE production_orders
           SET actual_cost = actual_cost + ?,
               actual_start_date = COALESCE(actual_start_date, ?),
               status = CASE WHEN status = 'Planned' THEN 'In Progress' ELSE status END
           WHERE id = ?`
        ).run(addCost, issue_date || '2026-11-29', orderId);

        recordAudit(req.authUser!.name, 'MATERIAL_ISSUE', 'Manufacturing', issueNo, `Issued qty ${quantity} to ${order.production_number}`);
        return { issue_number: issueNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/production-orders/:id/return', authMiddleware, requirePerm('manufacturing.write'), (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const { raw_material_id, warehouse_id, quantity, return_date, remarks } = req.body as {
      raw_material_id: number;
      warehouse_id: number;
      quantity: number;
      return_date?: string;
      remarks?: string;
    };
    if (!raw_material_id || !warehouse_id || Number(quantity) <= 0) {
      res.status(400).json({ error: 'Raw material, warehouse, and positive quantity are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const order = db.prepare('SELECT production_number FROM production_orders WHERE id = ?').get(orderId) as
          | { production_number: string }
          | undefined;
        if (!order) throw new Error('Production order not found');
        const retNo = nextDocNumber('MATERIAL_RETURN');
        const r = db
          .prepare(
            `INSERT INTO material_returns (return_number, production_order_id, raw_material_id, warehouse_id, quantity, return_date, remarks, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            retNo,
            orderId,
            raw_material_id,
            warehouse_id,
            Number(quantity),
            return_date || '2026-11-29',
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        postStockMovement({
          product_id: raw_material_id,
          warehouse_id,
          transaction_type: 'Material Return',
          transaction_id: Number(r.lastInsertRowid),
          reference_number: `${retNo} (${order.production_number})`,
          quantity_in: Number(quantity),
          quantity_out: 0,
          movement_date: return_date || '2026-11-29',
          remarks: remarks || `Returned from ${order.production_number}`,
          created_by: req.authUser!.name,
        });
        recordAudit(req.authUser!.name, 'MATERIAL_RETURN', 'Manufacturing', retNo, `Returned qty ${quantity} from ${order.production_number}`);
        return { return_number: retNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/production-orders/:id/receipt', authMiddleware, requirePerm('manufacturing.write'), (req: AuthedRequest, res) => {
    const orderId = Number(req.params.id);
    const { accepted_quantity, rejected_quantity, wastage_quantity, labour_overhead_cost, warehouse_id, receipt_date, remarks } =
      req.body as {
        accepted_quantity: number;
        rejected_quantity?: number;
        wastage_quantity?: number;
        labour_overhead_cost?: number;
        warehouse_id?: number;
        receipt_date?: string;
        remarks?: string;
      };
    if (Number(accepted_quantity) <= 0) {
      res.status(400).json({ error: 'Accepted finished quantity must be greater than zero' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const order = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(orderId) as
          | {
              id: number;
              production_number: string;
              finished_product_id: number;
              warehouse_id: number;
              planned_quantity: number;
              completed_quantity: number;
            }
          | undefined;
        if (!order) throw new Error('Production order not found');
        const targetWh = Number(warehouse_id || order.warehouse_id);
        const rcpNo = nextDocNumber('PRODUCTION_RECEIPT');
        const r = db
          .prepare(
            `INSERT INTO production_receipts (
              receipt_number, production_order_id, finished_product_id, warehouse_id,
              accepted_quantity, rejected_quantity, wastage_quantity, labour_overhead_cost,
              receipt_date, remarks, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            rcpNo,
            orderId,
            order.finished_product_id,
            targetWh,
            Number(accepted_quantity),
            Number(rejected_quantity || 0),
            Number(wastage_quantity || 0),
            Number(labour_overhead_cost || 0),
            receipt_date || '2026-11-29',
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );

        postStockMovement({
          product_id: order.finished_product_id,
          warehouse_id: targetWh,
          transaction_type: 'Production Receipt',
          transaction_id: Number(r.lastInsertRowid),
          reference_number: `${rcpNo} (${order.production_number})`,
          quantity_in: Number(accepted_quantity),
          quantity_out: 0,
          movement_date: receipt_date || '2026-11-29',
          remarks: `Accepted ${accepted_quantity}, Rejected ${rejected_quantity || 0}, Wastage ${wastage_quantity || 0}`,
          created_by: req.authUser!.name,
        });

        const newCompleted = roundQty(order.completed_quantity + Number(accepted_quantity));
        const isDone = newCompleted + 0.0001 >= order.planned_quantity;
        db.prepare(
          `UPDATE production_orders
           SET completed_quantity = ?,
               rejected_quantity = rejected_quantity + ?,
               wastage_quantity = wastage_quantity + ?,
               actual_cost = actual_cost + ?,
               actual_completion_date = CASE WHEN ? THEN ? ELSE actual_completion_date END,
               status = CASE WHEN ? THEN 'Completed' ELSE 'In Progress' END
           WHERE id = ?`
        ).run(
          newCompleted,
          Number(rejected_quantity || 0),
          Number(wastage_quantity || 0),
          Number(labour_overhead_cost || 0),
          isDone ? 1 : 0,
          receipt_date || '2026-11-29',
          isDone ? 1 : 0,
          orderId
        );

        recordAudit(
          req.authUser!.name,
          'PRODUCTION_RECEIPT',
          'Manufacturing',
          rcpNo,
          `Received ${accepted_quantity} accepted finished units from ${order.production_number}`
        );
        return { receipt_number: rcpNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- INVENTORY & STOCK LEDGER ---
  router.get('/inventory/stock', authMiddleware, (req, res) => {
    const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
    const productType = String(req.query.product_type || '');
    const rows = db
      .prepare(
        `SELECT sb.product_id, pr.product_code, pr.product_name, pr.product_type, pc.name as category_name,
                u.name as unit_name, sb.warehouse_id, w.name as warehouse_name, sb.quantity, sb.reserved_quantity,
                pr.reorder_level, pr.purchase_price
         FROM stock_balances sb
         JOIN products pr ON pr.id = sb.product_id
         JOIN product_categories pc ON pc.id = pr.category_id
         JOIN units u ON u.id = pr.unit_id
         JOIN warehouses w ON w.id = sb.warehouse_id
         ORDER BY pr.product_code, w.name`
      )
      .all() as Array<Record<string, unknown>>;

    const filtered = rows
      .filter((r) => {
        if (warehouseId && Number(r.warehouse_id) !== warehouseId) return false;
        if (productType && productType !== 'All' && r.product_type !== productType) return false;
        return true;
      })
      .map((r) => {
        const qty = roundQty(Number(r.quantity));
        const resQty = roundQty(Number(r.reserved_quantity));
        const val = fromPaise(Math.round(qty * toPaise(Number(r.purchase_price))));
        return {
          ...r,
          quantity: qty,
          reserved_quantity: resQty,
          available_quantity: roundQty(qty - resQty),
          stock_value: val,
          is_low_stock: qty <= Number(r.reorder_level),
        };
      });
    res.json(filtered);
  });

  router.get('/inventory/ledger', authMiddleware, (req, res) => {
    const productId = req.query.product_id ? Number(req.query.product_id) : null;
    const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : null;
    let sql = `
      SELECT sm.*, pr.product_code, pr.product_name, u.name as unit_name, w.name as warehouse_name
      FROM stock_movements sm
      JOIN products pr ON pr.id = sm.product_id
      JOIN units u ON u.id = pr.unit_id
      JOIN warehouses w ON w.id = sm.warehouse_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (productId) {
      sql += ' AND sm.product_id = ?';
      params.push(productId);
    }
    if (warehouseId) {
      sql += ' AND sm.warehouse_id = ?';
      params.push(warehouseId);
    }
    sql += ' ORDER BY sm.movement_date DESC, sm.id DESC LIMIT 200';
    res.json(db.prepare(sql).all(...params));
  });

  router.post('/inventory/adjustments', authMiddleware, requirePerm('inventory.write'), (req: AuthedRequest, res) => {
    const { product_id, warehouse_id, adjustment_type, quantity, reason, adjustment_date } = req.body as {
      product_id: number;
      warehouse_id: number;
      adjustment_type: 'Increase' | 'Decrease';
      quantity: number;
      reason: string;
      adjustment_date?: string;
    };
    if (!product_id || !warehouse_id || Number(quantity) <= 0 || !reason?.trim()) {
      res.status(400).json({ error: 'Product, warehouse, positive quantity, and reason are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const adjNo = nextDocNumber('STOCK_ADJUSTMENT');
        const r = db
          .prepare(
            `INSERT INTO stock_adjustments (adjustment_number, product_id, warehouse_id, adjustment_type, quantity, reason, adjustment_date, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            adjNo,
            product_id,
            warehouse_id,
            adjustment_type,
            Number(quantity),
            reason.trim(),
            adjustment_date || '2026-11-29',
            req.authUser!.name,
            new Date().toISOString()
          );
        postStockMovement({
          product_id,
          warehouse_id,
          transaction_type: 'Stock Adjustment',
          transaction_id: Number(r.lastInsertRowid),
          reference_number: adjNo,
          quantity_in: adjustment_type === 'Increase' ? Number(quantity) : 0,
          quantity_out: adjustment_type === 'Decrease' ? Number(quantity) : 0,
          movement_date: adjustment_date || '2026-11-29',
          remarks: `${adjustment_type}: ${reason.trim()}`,
          created_by: req.authUser!.name,
        });
        recordAudit(req.authUser!.name, 'ADJUSTMENT', 'Inventory', adjNo, `${adjustment_type} qty ${quantity}: ${reason.trim()}`);
        return { adjustment_number: adjNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/inventory/transfers', authMiddleware, requirePerm('inventory.write'), (req: AuthedRequest, res) => {
    const { product_id, from_warehouse_id, to_warehouse_id, quantity, transfer_date, remarks } = req.body as {
      product_id: number;
      from_warehouse_id: number;
      to_warehouse_id: number;
      quantity: number;
      transfer_date?: string;
      remarks?: string;
    };
    if (!product_id || !from_warehouse_id || !to_warehouse_id || from_warehouse_id === to_warehouse_id || Number(quantity) <= 0) {
      res.status(400).json({ error: 'Product, distinct source/destination warehouses, and positive quantity are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const trfNo = nextDocNumber('STOCK_TRANSFER');
        const r = db
          .prepare(
            `INSERT INTO stock_transfers (transfer_number, product_id, from_warehouse_id, to_warehouse_id, quantity, transfer_date, remarks, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            trfNo,
            product_id,
            from_warehouse_id,
            to_warehouse_id,
            Number(quantity),
            transfer_date || '2026-11-29',
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const trfId = Number(r.lastInsertRowid);
        postStockMovement({
          product_id,
          warehouse_id: from_warehouse_id,
          transaction_type: 'Stock Transfer Out',
          transaction_id: trfId,
          reference_number: trfNo,
          quantity_in: 0,
          quantity_out: Number(quantity),
          movement_date: transfer_date || '2026-11-29',
          remarks: remarks || 'Warehouse transfer out',
          created_by: req.authUser!.name,
        });
        postStockMovement({
          product_id,
          warehouse_id: to_warehouse_id,
          transaction_type: 'Stock Transfer In',
          transaction_id: trfId,
          reference_number: trfNo,
          quantity_in: Number(quantity),
          quantity_out: 0,
          movement_date: transfer_date || '2026-11-29',
          remarks: remarks || 'Warehouse transfer in',
          created_by: req.authUser!.name,
        });
        recordAudit(req.authUser!.name, 'TRANSFER', 'Inventory', trfNo, `Transferred qty ${quantity} between warehouses`);
        return { transfer_number: trfNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- COLLECTIONS & SUPPLIER PAYMENTS ---
  router.get('/customer-receipts', authMiddleware, (_req, res) => {
    const receipts = db
      .prepare(
        `SELECT cr.*, p.name as party_name
         FROM customer_receipts cr
         JOIN parties p ON p.id = cr.party_id
         ORDER BY cr.receipt_date DESC, cr.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const allocStmt = db.prepare(
      `SELECT ra.id, ra.invoice_id, si.invoice_number, ra.allocated_amount
       FROM receipt_allocations ra
       JOIN sales_invoices si ON si.id = ra.invoice_id
       WHERE ra.receipt_id = ?`
    );
    res.json(
      receipts.map((r) => {
        const allocations = allocStmt.all(r.id) as Array<{ allocated_amount: number }>;
        const allocSum = fromPaise(allocations.reduce((s, a) => s + toPaise(a.allocated_amount), 0));
        return {
          ...r,
          allocated_amount: allocSum,
          unallocated_amount: fromPaise(toPaise(Number(r.amount)) - toPaise(allocSum)),
          allocations,
        };
      })
    );
  });

  router.post('/customer-receipts', authMiddleware, requirePerm('collections.write'), (req: AuthedRequest, res) => {
    const { party_id, receipt_date, amount, payment_mode, reference_number, cheque_details, remarks, allocations } =
      req.body as {
        party_id: number;
        receipt_date: string;
        amount: number;
        payment_mode: string;
        reference_number?: string;
        cheque_details?: string;
        remarks?: string;
        allocations?: Array<{ invoice_id: number; allocated_amount: number }>;
      };
    if (!party_id || Number(amount) <= 0 || !payment_mode) {
      res.status(400).json({ error: 'Customer, positive amount, and payment mode are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const allocChecks: Array<{ target_id: number; allocated_amount: number; target_balance_due: number }> = [];
        for (const a of allocations || []) {
          if (Number(a.allocated_amount) <= 0) continue;
          const inv = db
            .prepare(
              `SELECT si.id, si.grand_total,
                      COALESCE((SELECT SUM(allocated_amount) FROM receipt_allocations WHERE invoice_id = si.id), 0) as paid
               FROM sales_invoices si WHERE si.id = ? AND si.party_id = ? AND si.status = 'Posted'`
            )
            .get(a.invoice_id, party_id) as { id: number; grand_total: number; paid: number } | undefined;
          if (!inv) throw new Error('Referenced invoice not found for this customer');
          const due = fromPaise(toPaise(inv.grand_total) - toPaise(inv.paid));
          allocChecks.push({ target_id: inv.id, allocated_amount: Number(a.allocated_amount), target_balance_due: due });
        }

        const val = validateAllocations(Number(amount), allocChecks);
        if (!val.valid) throw new Error(val.error);

        const rctNo = nextDocNumber('CUSTOMER_RECEIPT');
        const r = db
          .prepare(
            `INSERT INTO customer_receipts (receipt_number, party_id, receipt_date, amount, payment_mode, reference_number, cheque_details, remarks, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            rctNo,
            party_id,
            receipt_date || '2026-11-29',
            Number(amount),
            payment_mode,
            reference_number || '',
            cheque_details || '',
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const receiptId = Number(r.lastInsertRowid);

        for (const a of allocChecks) {
          db.prepare('INSERT INTO receipt_allocations (receipt_id, invoice_id, allocated_amount) VALUES (?, ?, ?)').run(
            receiptId,
            a.target_id,
            a.allocated_amount
          );
          refreshInvoicePaymentStatus(a.target_id);
        }

        const pm = db.prepare('SELECT account_code FROM payment_modes WHERE name = ?').get(payment_mode) as
          | { account_code: string }
          | undefined;
        const cashOrBankAcc = getAccountIdByCode(pm?.account_code || (payment_mode === 'Cash' ? '1010' : '1020'));
        const arAcc = getAccountIdByCode('1100');
        postBalancedJournal({
          voucher_type: 'Receipt',
          entry_date: receipt_date || '2026-11-29',
          reference_number: rctNo,
          narration: `Customer receipt ${rctNo} via ${payment_mode}`,
          created_by: req.authUser!.name,
          lines: [
            { account_id: cashOrBankAcc, debit: Number(amount), credit: 0, description: `Received via ${payment_mode}` },
            { account_id: arAcc, party_id, debit: 0, credit: Number(amount), description: `Customer collection ${rctNo}` },
          ],
        });

        recordAudit(req.authUser!.name, 'RECEIPT', 'Collections', rctNo, `Recorded customer receipt ₹${amount}`);
        return { id: receiptId, receipt_number: rctNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/supplier-payments', authMiddleware, (_req, res) => {
    const payments = db
      .prepare(
        `SELECT sp.*, p.name as party_name
         FROM supplier_payments sp
         JOIN parties p ON p.id = sp.party_id
         ORDER BY sp.payment_date DESC, sp.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const allocStmt = db.prepare(
      `SELECT pa.id, pa.purchase_bill_id, pb.bill_number, pa.allocated_amount
       FROM payment_allocations pa
       JOIN purchase_bills pb ON pb.id = pa.purchase_bill_id
       WHERE pa.payment_id = ?`
    );
    res.json(
      payments.map((p) => {
        const allocations = allocStmt.all(p.id) as Array<{ allocated_amount: number }>;
        const allocSum = fromPaise(allocations.reduce((s, a) => s + toPaise(a.allocated_amount), 0));
        return {
          ...p,
          allocated_amount: allocSum,
          unallocated_amount: fromPaise(toPaise(Number(p.amount)) - toPaise(allocSum)),
          allocations,
        };
      })
    );
  });

  router.post('/supplier-payments', authMiddleware, requirePerm('collections.write'), (req: AuthedRequest, res) => {
    const { party_id, payment_date, amount, payment_mode, reference_number, remarks, allocations } = req.body as {
      party_id: number;
      payment_date: string;
      amount: number;
      payment_mode: string;
      reference_number?: string;
      remarks?: string;
      allocations?: Array<{ purchase_bill_id: number; allocated_amount: number }>;
    };
    if (!party_id || Number(amount) <= 0 || !payment_mode) {
      res.status(400).json({ error: 'Supplier, positive amount, and payment mode are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const allocChecks: Array<{ target_id: number; allocated_amount: number; target_balance_due: number }> = [];
        for (const a of allocations || []) {
          if (Number(a.allocated_amount) <= 0) continue;
          const bill = db
            .prepare(
              `SELECT pb.id, pb.grand_total,
                      COALESCE((SELECT SUM(allocated_amount) FROM payment_allocations WHERE purchase_bill_id = pb.id), 0) as paid
               FROM purchase_bills pb WHERE pb.id = ? AND pb.party_id = ? AND pb.status = 'Posted'`
            )
            .get(a.purchase_bill_id, party_id) as { id: number; grand_total: number; paid: number } | undefined;
          if (!bill) throw new Error('Referenced purchase bill not found for this supplier');
          const due = fromPaise(toPaise(bill.grand_total) - toPaise(bill.paid));
          allocChecks.push({ target_id: bill.id, allocated_amount: Number(a.allocated_amount), target_balance_due: due });
        }

        const val = validateAllocations(Number(amount), allocChecks);
        if (!val.valid) throw new Error(val.error);

        const payNo = nextDocNumber('SUPPLIER_PAYMENT');
        const r = db
          .prepare(
            `INSERT INTO supplier_payments (payment_number, party_id, payment_date, amount, payment_mode, reference_number, remarks, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            payNo,
            party_id,
            payment_date || '2026-11-29',
            Number(amount),
            payment_mode,
            reference_number || '',
            remarks || '',
            req.authUser!.name,
            new Date().toISOString()
          );
        const paymentId = Number(r.lastInsertRowid);

        for (const a of allocChecks) {
          db.prepare('INSERT INTO payment_allocations (payment_id, purchase_bill_id, allocated_amount) VALUES (?, ?, ?)').run(
            paymentId,
            a.target_id,
            a.allocated_amount
          );
          refreshBillPaymentStatus(a.target_id);
        }

        const pm = db.prepare('SELECT account_code FROM payment_modes WHERE name = ?').get(payment_mode) as
          | { account_code: string }
          | undefined;
        const cashOrBankAcc = getAccountIdByCode(pm?.account_code || (payment_mode === 'Cash' ? '1010' : '1020'));
        const apAcc = getAccountIdByCode('2000');
        postBalancedJournal({
          voucher_type: 'Payment',
          entry_date: payment_date || '2026-11-29',
          reference_number: payNo,
          narration: `Supplier payment ${payNo} via ${payment_mode}`,
          created_by: req.authUser!.name,
          lines: [
            { account_id: apAcc, party_id, debit: Number(amount), credit: 0, description: `Supplier payment ${payNo}` },
            { account_id: cashOrBankAcc, debit: 0, credit: Number(amount), description: `Paid via ${payment_mode}` },
          ],
        });

        recordAudit(req.authUser!.name, 'PAYMENT', 'Collections', payNo, `Recorded supplier payment ₹${amount}`);
        return { id: paymentId, payment_number: payNo };
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- FOLLOW-UPS & COMPLAINTS ---
  router.get('/followups', authMiddleware, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT f.*, p.name as party_name, p.mobile as party_mobile, p.email as party_email, p.address as party_address
         FROM followups f
         JOIN parties p ON p.id = f.party_id
         ORDER BY COALESCE(f.next_followup_date, f.scheduled_date) ASC, f.id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const actStmt = db.prepare('SELECT * FROM followup_activities WHERE followup_id = ? ORDER BY id DESC');
    res.json(
      rows.map((r) => {
        const activities = actStmt.all(r.id) as Array<{ discussion: string; outcome: string }>;
        return {
          ...r,
          latest_discussion: activities[0]?.discussion || '',
          latest_outcome: activities[0]?.outcome || '',
          activities,
        };
      })
    );
  });

  router.post('/followups', authMiddleware, requirePerm('followups.write'), (req: AuthedRequest, res) => {
    const {
      party_id,
      followup_category,
      communication_type,
      reference_type,
      reference_id,
      assigned_staff,
      scheduled_date,
      next_followup_date,
      priority,
      discussion,
      outcome,
    } = req.body as Record<string, string | number>;
    if (!party_id || !followup_category || !communication_type || !scheduled_date) {
      res.status(400).json({ error: 'Party, category, communication type, and scheduled date are required' });
      return;
    }
    const tx = db.transaction(() => {
      const r = db
        .prepare(
          `INSERT INTO followups (party_id, followup_category, communication_type, reference_type, reference_id, assigned_staff, scheduled_date, next_followup_date, priority, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?)`
        )
        .run(
          Number(party_id),
          String(followup_category),
          String(communication_type),
          String(reference_type || 'Other'),
          String(reference_id || ''),
          String(assigned_staff || req.authUser!.name),
          String(scheduled_date),
          next_followup_date ? String(next_followup_date) : String(scheduled_date),
          String(priority || 'Normal'),
          new Date().toISOString()
        );
      const fid = Number(r.lastInsertRowid);
      if (discussion) {
        db.prepare(
          `INSERT INTO followup_activities (followup_id, activity_date, discussion, outcome, next_followup_date, created_by)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          fid,
          '2026-11-29',
          String(discussion),
          String(outcome || 'Logged'),
          next_followup_date ? String(next_followup_date) : null,
          req.authUser!.name
        );
      }
      recordAudit(req.authUser!.name, 'CREATE', 'Follow-ups', `FU#${fid}`, `Created ${followup_category}`);
      return fid;
    });
    res.status(201).json({ id: tx() });
  });

  router.post('/followups/:id/activity', authMiddleware, requirePerm('followups.write'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { discussion, outcome, next_followup_date, status } = req.body as {
      discussion: string;
      outcome: string;
      next_followup_date?: string;
      status?: string;
    };
    if (!discussion?.trim()) {
      res.status(400).json({ error: 'Discussion details are required' });
      return;
    }
    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO followup_activities (followup_id, activity_date, discussion, outcome, next_followup_date, created_by)
         VALUES (?, '2026-11-29', ?, ?, ?, ?)`
      ).run(id, discussion.trim(), outcome || '', next_followup_date || null, req.authUser!.name);
      db.prepare(
        `UPDATE followups SET
          next_followup_date = COALESCE(?, next_followup_date),
          status = COALESCE(?, status)
         WHERE id = ?`
      ).run(next_followup_date || null, status || null, id);
    });
    tx();
    res.status(201).json({ ok: true });
  });

  router.get('/complaints', authMiddleware, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, p.name as party_name, p.mobile as party_mobile
         FROM complaints c
         JOIN parties p ON p.id = c.party_id
         ORDER BY c.id DESC`
      )
      .all();
    res.json(rows);
  });

  router.post('/complaints', authMiddleware, requirePerm('followups.write'), (req: AuthedRequest, res) => {
    const { party_id, subject, description, priority, assigned_staff } = req.body as Record<string, string | number>;
    if (!party_id || !subject) {
      res.status(400).json({ error: 'Party and complaint subject are required' });
      return;
    }
    const cmpNo = nextDocNumber('COMPLAINT');
    const r = db
      .prepare(
        `INSERT INTO complaints (complaint_number, party_id, subject, description, priority, status, assigned_staff, resolution, created_at, resolved_at)
         VALUES (?, ?, ?, ?, ?, 'Open', ?, '', ?, NULL)`
      )
      .run(
        cmpNo,
        Number(party_id),
        String(subject).trim(),
        String(description || '').trim(),
        String(priority || 'Normal'),
        String(assigned_staff || req.authUser!.name),
        new Date().toISOString()
      );
    recordAudit(req.authUser!.name, 'CREATE', 'Complaints', cmpNo, `Logged complaint: ${subject}`);
    res.status(201).json({ id: Number(r.lastInsertRowid), complaint_number: cmpNo });
  });

  router.patch('/complaints/:id', authMiddleware, requirePerm('followups.write'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status, resolution } = req.body as { status: string; resolution?: string };
    const resolvedAt = status === 'Resolved' || status === 'Closed' ? new Date().toISOString() : null;
    db.prepare(
      `UPDATE complaints SET status = ?, resolution = COALESCE(?, resolution), resolved_at = COALESCE(?, resolved_at) WHERE id = ?`
    ).run(status, resolution ?? null, resolvedAt, id);
    res.json({ ok: true });
  });

  // --- INTEGRATED ACCOUNTING ---
  router.get('/accounts/chart', authMiddleware, (_req, res) => {
    const accounts = db
      .prepare(
        `SELECT coa.*,
                COALESCE(SUM(jel.debit), 0) as total_debit,
                COALESCE(SUM(jel.credit), 0) as total_credit
         FROM chart_of_accounts coa
         LEFT JOIN journal_entry_lines jel ON jel.account_id = coa.id
         LEFT JOIN journal_entries je ON je.id = jel.journal_entry_id AND je.status = 'Posted'
         GROUP BY coa.id
         ORDER BY coa.code ASC`
      )
      .all() as Array<{
      id: number;
      code: string;
      name: string;
      account_type: string;
      sub_type: string;
      total_debit: number;
      total_credit: number;
    }>;

    res.json(
      accounts.map((a) => {
        const debitNormal = a.account_type === 'Asset' || a.account_type === 'Expense';
        const bal = debitNormal
          ? fromPaise(toPaise(a.total_debit) - toPaise(a.total_credit))
          : fromPaise(toPaise(a.total_credit) - toPaise(a.total_debit));
        return { ...a, balance: bal };
      })
    );
  });

  router.get('/accounts/journals', authMiddleware, (_req, res) => {
    const entries = db.prepare('SELECT * FROM journal_entries ORDER BY entry_date DESC, id DESC LIMIT 100').all() as Array<
      Record<string, unknown>
    >;
    const lineStmt = db.prepare(
      `SELECT jel.*, coa.code as account_code, coa.name as account_name, p.name as party_name
       FROM journal_entry_lines jel
       JOIN chart_of_accounts coa ON coa.id = jel.account_id
       LEFT JOIN parties p ON p.id = jel.party_id
       WHERE jel.journal_entry_id = ?`
    );
    res.json(entries.map((e) => ({ ...e, lines: lineStmt.all(e.id) })));
  });

  router.post('/accounts/journals', authMiddleware, requirePerm('accounts.write'), (req: AuthedRequest, res) => {
    const { voucher_type, entry_date, reference_number, narration, lines } = req.body as {
      voucher_type: string;
      entry_date: string;
      reference_number?: string;
      narration: string;
      lines: Array<{ account_id: number; party_id?: number | null; debit: number; credit: number; description: string }>;
    };
    if (!narration?.trim() || !Array.isArray(lines) || lines.length < 2) {
      res.status(400).json({ error: 'Narration and at least two balanced debit/credit lines are required' });
      return;
    }
    try {
      const tx = db.transaction(() => {
        const posted = postBalancedJournal({
          voucher_type: voucher_type || 'Journal',
          entry_date: entry_date || '2026-11-29',
          reference_number: reference_number || '',
          narration: narration.trim(),
          created_by: req.authUser!.name,
          lines,
        });
        recordAudit(req.authUser!.name, 'POST', 'Accounts', posted.voucher_number, `${voucher_type}: ${narration.trim()}`);
        return posted;
      });
      res.status(201).json(tx());
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/accounts/party-ledger/:partyId', authMiddleware, (req, res) => {
    const partyId = Number(req.params.partyId);
    const party = db.prepare('SELECT * FROM parties WHERE id = ?').get(partyId) as Record<string, unknown> | undefined;
    if (!party) {
      res.status(404).json({ error: 'Party not found' });
      return;
    }
    const rows = db
      .prepare(
        `SELECT je.entry_date, je.voucher_number, je.voucher_type, je.reference_number,
                jel.description, coa.name as account_name, jel.debit, jel.credit
         FROM journal_entry_lines jel
         JOIN journal_entries je ON je.id = jel.journal_entry_id
         JOIN chart_of_accounts coa ON coa.id = jel.account_id
         WHERE jel.party_id = ? AND je.status = 'Posted'
         ORDER BY je.entry_date ASC, je.id ASC`
      )
      .all(partyId) as Array<{
      entry_date: string;
      voucher_number: string;
      voucher_type: string;
      reference_number: string;
      description: string;
      account_name: string;
      debit: number;
      credit: number;
    }>;

    let runningPaise = 0;
    const ledger = rows.map((r) => {
      runningPaise += toPaise(r.debit) - toPaise(r.credit);
      return {
        ...r,
        running_balance: fromPaise(Math.abs(runningPaise)),
        balance_side: runningPaise >= 0 ? 'Dr' : 'Cr',
      };
    });

    const balances = computePartyBalances(partyId);
    res.json({
      party,
      balances,
      closing_balance: fromPaise(Math.abs(runningPaise)),
      closing_side: runningPaise >= 0 ? 'Dr' : 'Cr',
      entries: ledger,
    });
  });

  router.get('/accounts/cash-bank', authMiddleware, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT je.entry_date, je.voucher_number, je.voucher_type, je.reference_number, je.narration,
                coa.code as account_code, coa.name as account_name, jel.debit, jel.credit, jel.description
         FROM journal_entry_lines jel
         JOIN journal_entries je ON je.id = jel.journal_entry_id
         JOIN chart_of_accounts coa ON coa.id = jel.account_id
         WHERE coa.code IN ('1010', '1020') AND je.status = 'Posted'
         ORDER BY je.entry_date ASC, je.id ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const buildBook = (code: string) => {
      let balPaise = 0;
      return rows
        .filter((r) => r.account_code === code)
        .map((r) => {
          balPaise += toPaise(Number(r.debit)) - toPaise(Number(r.credit));
          return { ...r, balance: fromPaise(balPaise) };
        });
    };

    const cashBook = buildBook('1010');
    const bankBook = buildBook('1020');
    res.json({
      cashBalance: cashBook.length ? cashBook[cashBook.length - 1].balance : 0,
      bankBalance: bankBook.length ? bankBook[bankBook.length - 1].balance : 0,
      cashBook,
      bankBook,
    });
  });

  router.get('/accounts/statements', authMiddleware, (_req, res) => {
    const accounts = db
      .prepare(
        `SELECT coa.id, coa.code, coa.name, coa.account_type, coa.sub_type,
                COALESCE(SUM(jel.debit), 0) as debit,
                COALESCE(SUM(jel.credit), 0) as credit
         FROM chart_of_accounts coa
         LEFT JOIN journal_entry_lines jel ON jel.account_id = coa.id
         LEFT JOIN journal_entries je ON je.id = jel.journal_entry_id AND je.status = 'Posted'
         GROUP BY coa.id
         ORDER BY coa.code ASC`
      )
      .all() as Array<{
      id: number;
      code: string;
      name: string;
      account_type: string;
      sub_type: string;
      debit: number;
      credit: number;
    }>;

    let tbDebitPaise = 0;
    let tbCreditPaise = 0;
    const trialBalance = accounts.map((a) => {
      const netPaise = toPaise(a.debit) - toPaise(a.credit);
      const closingDebit = netPaise > 0 ? fromPaise(netPaise) : 0;
      const closingCredit = netPaise < 0 ? fromPaise(Math.abs(netPaise)) : 0;
      tbDebitPaise += toPaise(closingDebit);
      tbCreditPaise += toPaise(closingCredit);
      return {
        ...a,
        closing_debit: closingDebit,
        closing_credit: closingCredit,
      };
    });

    const incomeAccounts = trialBalance
      .filter((a) => a.account_type === 'Income')
      .map((a) => ({ ...a, amount: fromPaise(toPaise(a.credit) - toPaise(a.debit)) }));
    const expenseAccounts = trialBalance
      .filter((a) => a.account_type === 'Expense')
      .map((a) => ({ ...a, amount: fromPaise(toPaise(a.debit) - toPaise(a.credit)) }));

    const totalIncome = fromPaise(incomeAccounts.reduce((s, a) => s + toPaise(a.amount), 0));
    const totalExpense = fromPaise(expenseAccounts.reduce((s, a) => s + toPaise(a.amount), 0));
    const netProfit = fromPaise(toPaise(totalIncome) - toPaise(totalExpense));

    const assets = trialBalance
      .filter((a) => a.account_type === 'Asset')
      .map((a) => ({ ...a, amount: fromPaise(toPaise(a.debit) - toPaise(a.credit)) }));
    const liabilities = trialBalance
      .filter((a) => a.account_type === 'Liability')
      .map((a) => ({ ...a, amount: fromPaise(toPaise(a.credit) - toPaise(a.debit)) }));
    const equity = trialBalance
      .filter((a) => a.account_type === 'Equity')
      .map((a) => ({ ...a, amount: fromPaise(toPaise(a.credit) - toPaise(a.debit)) }));

    const totalAssets = fromPaise(assets.reduce((s, a) => s + toPaise(a.amount), 0));
    const totalLiabilities = fromPaise(liabilities.reduce((s, a) => s + toPaise(a.amount), 0));
    const totalEquity = fromPaise(equity.reduce((s, a) => s + toPaise(a.amount), 0) + toPaise(netProfit));

    res.json({
      trialBalance,
      trialBalanceTotals: {
        debit: fromPaise(tbDebitPaise),
        credit: fromPaise(tbCreditPaise),
        isBalanced: tbDebitPaise === tbCreditPaise,
      },
      profitAndLoss: {
        incomeAccounts,
        expenseAccounts,
        totalIncome,
        totalExpense,
        netProfit,
      },
      balanceSheet: {
        assets,
        liabilities,
        equity,
        netProfit,
        totalAssets,
        totalLiabilitiesAndEquity: fromPaise(toPaise(totalLiabilities) + toPaise(totalEquity)),
        isBalanced: toPaise(totalAssets) === toPaise(totalLiabilities) + toPaise(totalEquity),
      },
    });
  });

  // --- REPORTS & STATEMENTS (BOOK DEBIT STATEMENT + RECONCILED STOCK STATEMENT) ---
  router.get('/reports/book-debit-statement', authMiddleware, (req, res) => {
    const from = String(req.query.from || '2026-04-01');
    const to = String(req.query.to || '2026-11-30');
    const partyIdFilter = req.query.party_id ? Number(req.query.party_id) : null;

    const customers = db
      .prepare(`SELECT * FROM parties WHERE party_type IN ('Customer', 'Both') ORDER BY name ASC`)
      .all() as Array<Record<string, unknown>>;

    const rows = customers
      .filter((c) => !partyIdFilter || Number(c.id) === partyIdFilter)
      .map((c) => {
        const pid = Number(c.id);
        const openingDebit = c.balance_type === 'Receivable' ? Number(c.opening_balance) : 0;
        const invoices = db
          .prepare(
            `SELECT invoice_number, invoice_date, grand_total
             FROM sales_invoices WHERE party_id = ? AND status = 'Posted' AND invoice_date BETWEEN ? AND ?
             ORDER BY invoice_date ASC`
          )
          .all(pid, from, to) as Array<{ invoice_number: string; invoice_date: string; grand_total: number }>;
        const collections = db
          .prepare(
            `SELECT receipt_number, receipt_date, amount, payment_mode
             FROM customer_receipts WHERE party_id = ? AND receipt_date BETWEEN ? AND ?
             ORDER BY receipt_date ASC`
          )
          .all(pid, from, to) as Array<{ receipt_number: string; receipt_date: string; amount: number; payment_mode: string }>;
        const debitAdj = (
          db
            .prepare(
              `SELECT COALESCE(SUM(jel.debit), 0) as total
               FROM journal_entry_lines jel
               JOIN journal_entries je ON je.id = jel.journal_entry_id
               JOIN chart_of_accounts coa ON coa.id = jel.account_id
               WHERE jel.party_id = ? AND je.voucher_type IN ('Debit Note', 'Journal') AND coa.code = '1100'
                 AND je.status = 'Posted' AND je.entry_date BETWEEN ? AND ?`
            )
            .get(pid, from, to) as { total: number }
        ).total;
        const creditAdj = (
          db
            .prepare(
              `SELECT COALESCE(SUM(jel.credit), 0) as total
               FROM journal_entry_lines jel
               JOIN journal_entries je ON je.id = jel.journal_entry_id
               JOIN chart_of_accounts coa ON coa.id = jel.account_id
               WHERE jel.party_id = ? AND je.voucher_type IN ('Credit Note', 'Journal') AND coa.code = '1100'
                 AND je.status = 'Posted' AND je.entry_date BETWEEN ? AND ?`
            )
            .get(pid, from, to) as { total: number }
        ).total;

        const invoiceTotal = fromPaise(invoices.reduce((s, i) => s + toPaise(i.grand_total), 0));
        const collectionTotal = fromPaise(collections.reduce((s, r) => s + toPaise(r.amount), 0));
        const closingBalance = fromPaise(
          toPaise(openingDebit) + toPaise(invoiceTotal) + toPaise(debitAdj) - toPaise(creditAdj) - toPaise(collectionTotal)
        );

        return {
          party_id: pid,
          party_code: c.party_code,
          party_name: c.name,
          mobile: c.mobile,
          city: c.city,
          opening_debit: openingDebit,
          invoice_total: invoiceTotal,
          debit_adjustments: debitAdj,
          credit_adjustments: creditAdj,
          collections: collectionTotal,
          closing_balance: closingBalance,
          transactions: [
            ...invoices.map((i) => ({ date: i.invoice_date, ref: i.invoice_number, type: 'Sales Invoice', debit: i.grand_total, credit: 0 })),
            ...collections.map((r) => ({ date: r.receipt_date, ref: r.receipt_number, type: `Collection (${r.payment_mode})`, debit: 0, credit: r.amount })),
          ].sort((a, b) => a.date.localeCompare(b.date)),
        };
      });

    res.json({ from, to, rows });
  });

  router.get('/reports/stock-statement', authMiddleware, (_req, res) => {
    const products = db
      .prepare(
        `SELECT pr.id, pr.product_code, pr.product_name, pr.product_type, pc.name as category_name,
                u.name as unit_name, pr.purchase_price, pr.selling_price, pr.reorder_level
         FROM products pr
         JOIN product_categories pc ON pc.id = pr.category_id
         JOIN units u ON u.id = pr.unit_id
         ORDER BY pr.product_code ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const rows = products.map((p) => {
      const pid = Number(p.id);
      const movements = db
        .prepare('SELECT transaction_type, quantity_in, quantity_out FROM stock_movements WHERE product_id = ?')
        .all(pid) as Array<{ transaction_type: string; quantity_in: number; quantity_out: number }>;
      const balRow = db
        .prepare('SELECT COALESCE(SUM(quantity), 0) as qty FROM stock_balances WHERE product_id = ?')
        .get(pid) as { qty: number };

      const opening = roundQty(
        movements.filter((m) => m.transaction_type === 'Opening Stock').reduce((s, m) => s + m.quantity_in, 0)
      );
      const receipts = roundQty(
        movements
          .filter((m) => m.transaction_type !== 'Opening Stock')
          .reduce((s, m) => s + m.quantity_in, 0)
      );
      const issues = roundQty(movements.reduce((s, m) => s + m.quantity_out, 0));
      const rec = reconcileStockLedger(movements, balRow.qty);

      return {
        ...p,
        opening_qty: opening,
        inward_qty: receipts,
        outward_qty: issues,
        closing_qty: rec.currentBalance,
        ledger_qty: rec.ledgerBalance,
        reconciled: rec.reconciled,
        valuation: fromPaise(Math.round(rec.currentBalance * toPaise(Number(p.purchase_price)))),
      };
    });

    res.json({
      allReconciled: rows.every((r) => r.reconciled),
      totalValuation: fromPaise(rows.reduce((s, r) => s + toPaise(r.valuation), 0)),
      rows,
    });
  });

  // --- SETTINGS, SEQUENCES, AUDIT & BACKUP ---
  router.get('/settings', authMiddleware, (_req, res) => {
    const raw = db.prepare('SELECT key, value FROM app_settings').all() as Array<{ key: string; value: string }>;
    const settings: Record<string, string> = {};
    for (const r of raw) settings[r.key] = r.value;
    const sequences = db.prepare('SELECT * FROM document_sequences ORDER BY id ASC').all();
    const users = db.prepare('SELECT id, name, username, email, role, is_active, created_at FROM users ORDER BY id ASC').all();
    const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
    res.json({ settings, sequences, users, auditLogs });
  });

  router.put('/settings', authMiddleware, requirePerm('settings.write'), (req: AuthedRequest, res) => {
    const { settings, sequences } = req.body as {
      settings?: Record<string, string>;
      sequences?: Array<{ id: number; prefix: string; next_number: number }>;
    };
    const tx = db.transaction(() => {
      if (settings) {
        const up = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
        for (const [k, v] of Object.entries(settings)) {
          up.run(k, String(v));
        }
      }
      if (Array.isArray(sequences)) {
        const upSeq = db.prepare('UPDATE document_sequences SET prefix = ?, next_number = ? WHERE id = ?');
        for (const s of sequences) {
          upSeq.run(String(s.prefix).trim(), Number(s.next_number), Number(s.id));
        }
      }
      recordAudit(req.authUser!.name, 'UPDATE', 'Settings', 'SYS-CFG', 'Updated company settings / document sequences');
    });
    tx();
    res.json({ ok: true });
  });

  router.post('/settings/users', authMiddleware, requirePerm('settings.write'), (req: AuthedRequest, res) => {
    const { name, username, email, role, password } = req.body as {
      name: string;
      username: string;
      email: string;
      role: string;
      password: string;
    };
    if (!name || !username || !role || !password || password.length < 6) {
      res.status(400).json({ error: 'Name, username, role, and password (min 6 chars) are required' });
      return;
    }
    try {
      const r = db
        .prepare(
          `INSERT INTO users (name, username, email, role, password_hash, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, 1, ?)`
        )
        .run(name.trim(), username.trim().toLowerCase(), email || '', role, hashPassword(password), new Date().toISOString());
      recordAudit(req.authUser!.name, 'CREATE', 'Users', username, `Added ${role} account for ${name}`);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/backup', authMiddleware, requirePerm('settings.write'), (req: AuthedRequest, res) => {
    const backup = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.authUser!.name,
      company: getCompanySetting('company_name', 'SM Traders'),
      counts: {
        parties: (db.prepare('SELECT COUNT(*) as c FROM parties').get() as { c: number }).c,
        products: (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c,
        sales_invoices: (db.prepare('SELECT COUNT(*) as c FROM sales_invoices').get() as { c: number }).c,
        dispatches: (db.prepare('SELECT COUNT(*) as c FROM dispatches').get() as { c: number }).c,
        stock_movements: (db.prepare('SELECT COUNT(*) as c FROM stock_movements').get() as { c: number }).c,
        journal_entries: (db.prepare('SELECT COUNT(*) as c FROM journal_entries').get() as { c: number }).c,
      },
      data: {
        parties: db.prepare('SELECT * FROM parties').all(),
        products: db.prepare('SELECT * FROM products').all(),
        sales_orders: db.prepare('SELECT * FROM sales_orders').all(),
        sales_invoices: db.prepare('SELECT * FROM sales_invoices').all(),
        dispatches: db.prepare('SELECT * FROM dispatches').all(),
        purchase_orders: db.prepare('SELECT * FROM purchase_orders').all(),
        goods_receipts: db.prepare('SELECT * FROM goods_receipts').all(),
        purchase_bills: db.prepare('SELECT * FROM purchase_bills').all(),
        boms: db.prepare('SELECT * FROM boms').all(),
        production_orders: db.prepare('SELECT * FROM production_orders').all(),
        stock_balances: db.prepare('SELECT * FROM stock_balances').all(),
        stock_movements: db.prepare('SELECT * FROM stock_movements').all(),
        customer_receipts: db.prepare('SELECT * FROM customer_receipts').all(),
        supplier_payments: db.prepare('SELECT * FROM supplier_payments').all(),
        followups: db.prepare('SELECT * FROM followups').all(),
        complaints: db.prepare('SELECT * FROM complaints').all(),
        journal_entries: db.prepare('SELECT * FROM journal_entries').all(),
        journal_entry_lines: db.prepare('SELECT * FROM journal_entry_lines').all(),
      },
    };
    recordAudit(req.authUser!.name, 'BACKUP', 'Settings', 'DB-SNAPSHOT', 'Exported local ERP JSON backup snapshot');
    res.json(backup);
  });

  return router;
}
