# Product Requirements Document (PRD)
## SM Traders ERP — Desktop & Web Business Management Software

- **Document Version:** 1.0
- **Date:** 2026-11-30
- **Target Delivery:** Single-PC Offline Desktop Software (`.exe` via Electron) + Web Prototype

---

## 1. Executive Summary

**SM Traders ERP** is an end-to-end trading, manufacturing, inventory, dispatch, and double-entry accounting ERP built for small-to-medium trading and light-manufacturing businesses. It unifies day-to-day operations—from quotations and purchase orders to production runs, dispatches, collections, and financial reporting—into a single fast, offline-capable application.

### Objectives
- Replace fragmented spreadsheets and manual registers with a single unified ERP.
- Enforce accurate stock tracking across warehouses and balanced double-entry accounting on every financial transaction.
- Package the existing React + Express + SQLite application into a standalone Windows desktop installer (`.exe`) with **₹0/month hosting cost**, while retaining web deployment compatibility (e.g., Render).

---

## 2. System Architecture & Tech Stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Recharts, Motion | Single-page application served from `dist/` in production |
| **Backend API** | Node.js, Express 4, `tsx` (`server.ts`) | REST APIs under `/api/*` (`routesCore.ts`, `routesOps.ts`) + `/api/health` |
| **Database** | SQLite (`better-sqlite3`, WAL mode, foreign keys enabled) | Local file `sm_traders_erp.db` (stored in OS `userData` for `.exe`) |
| **Shared Business Engine** | `src/shared/erpEngine.ts`, `src/shared/erpAnalytics.ts` | Paise-based currency math, document totals, balanced journal validation |
| **Desktop Wrapper (Target)** | Electron + `electron-builder` | Packages frontend, Express server, and native SQLite into Windows `.exe` |

---

## 3. Authentication, Roles & Security

- **Workstation Auth:** Session-based authentication (`users`, `user_sessions`) with scrypt password hashing (`hashPassword` / `verifyPassword`) and quick user switching (`/api/auth/switch-user`).
- **Role-Based Permissions (`requirePerm`):** Granular permissions per module (`masters.write`, `sales.write`, `sales.cancel`, `dispatch.write`, `dispatch.cancel`, `purchase.write`, `manufacturing.write`, `inventory.write`, `collections.write`, `followups.write`, `accounts.write`).
- **Audit Trail:** Every critical action logs actor, action, module, document reference, and timestamp into `audit_logs`.
- **Document Numbering:** Auto-incrementing configurable sequences via `document_sequences`.

---

## 4. Functional Requirements (12 Modules)

### 4.1 Dashboard (`DashboardView.tsx`)
- Real-time operational KPIs, revenue/collections summary, pending dispatches, stock alerts, and charts (`GET /api/dashboard`).
- Global command palette (`CommandPalette.tsx`) and quick search (`GET /api/search`).

### 4.2 Masters (`MastersView.tsx`)
- **Parties:** Manage customers and suppliers (`parties`) with contact, credit/payment terms, and GST/tax metadata (`GET/POST/PUT /api/parties`).
- **Products:** Manage raw materials, intermediates, and finished goods (`products`) with units, categories, tax rates, and price history (`product_price_history`).
- **Lookup Tables:** Configurable `product_categories`, `units`, `tax_rates`, `warehouses`, `transporters`, `payment_modes`, and `expense_categories` (`GET/POST /api/lookups/:type`).

### 4.3 Sales (`SalesView.tsx`)
- **Sales Orders:** Create and update status of customer orders (`sales_orders`, `sales_order_items`).
- **Sales Invoices:** Generate GST/tax-compliant invoices (`sales_invoices`, `sales_invoice_items`), post stock & accounting ledger entries, and support cancellation (`POST /api/sales-invoices/:id/cancel`).
- **Printing:** Formatted print preview and PDF/print output via `PrintModal.tsx`.

### 4.4 Dispatch (`DispatchView.tsx`)
- View pending dispatch queues (`GET /api/dispatches/pending`).
- Create dispatches linked to invoices/orders (`dispatches`, `dispatch_items`) with transporter details, update delivery status, or cancel dispatches.

### 4.5 Purchase (`PurchaseView.tsx`)
- **Purchase Orders:** Create and track vendor POs (`purchase_orders`, `purchase_order_items`).
- **Goods Receipts (GRN):** Receive stock into warehouses (`goods_receipts`, `goods_receipt_items`).
- **Purchase Bills & Returns:** Record vendor bills (`purchase_bills`, `purchase_bill_items`) and purchase returns (`purchase_returns`) with automatic stock and ledger updates.

### 4.6 Manufacturing (`ManufacturingView.tsx`)
- **Bills of Materials (BOM):** Define multi-item recipes (`boms`, `bom_items`) via `/api/boms`.
- **Production Orders:** Plan and execute manufacturing runs (`production_orders`) with:
  - Material Issue (`material_issues` — `POST /api/production-orders/:id/issue`)
  - Material Return (`material_returns` — `POST /api/production-orders/:id/return`)
  - Finished Goods Receipt (`production_receipts` — `POST /api/production-orders/:id/receipt`)

### 4.7 Inventory (`InventoryView.tsx`)
- Real-time warehouse-wise stock balances (`stock_balances` — `GET /api/inventory/stock`).
- Full stock movement audit ledger (`stock_movements` — `GET /api/inventory/ledger`).
- Manual stock adjustments (`stock_adjustments`) and inter-warehouse stock transfers (`stock_transfers`).

### 4.8 Collections (`CollectionsView.tsx`)
- **Customer Receipts:** Record incoming payments (`customer_receipts`) and allocate them against specific sales invoices (`receipt_allocations`).
- **Supplier Payments:** Record outgoing vendor payments (`supplier_payments`) and allocate them against purchase bills (`payment_allocations`).

### 4.9 Follow-ups (`FollowupsView.tsx`)
- Track overdue payment and order follow-ups (`followups`, `followup_activities`).
- Log customer complaints and resolution status (`complaints`).

### 4.10 Accounts (`AccountsView.tsx`)
- **Chart of Accounts:** Manage asset, liability, equity, income, and expense accounts (`chart_of_accounts`).
- **Double-Entry Journals:** Automatic and manual journal entries (`journal_entries`, `journal_entry_lines`) validated for debit = credit balance (`validateBalancedJournal`).
- **Party Ledger:** View running debit/credit statement per customer or supplier (`GET /api/accounts/party-ledger/:partyId`).

### 4.11 Reports (`ReportsView.tsx`)
- Receivable/payable aging reports (`GET /api/reports/aging`), financial summaries, and operational analytics.

### 4.12 Settings (`SettingsView.tsx`)
- Application preferences (`app_settings`), theme/appearance customization (`AppearancePopover.tsx`), keyboard shortcuts (`ShortcutsModal.tsx`), and workstation user management.

---

## 5. Non-Functional Requirements

- **Offline Reliability:** Desktop `.exe` must run completely offline on Windows without internet dependency.
- **Data Integrity:** All multi-line financial and stock operations must execute atomically inside SQLite transactions.
- **Desktop Data Safety:** Database file (`sm_traders_erp.db`) must reside in OS `userData` directory (outside `Program Files`) with a simple local backup/export option.
- **Performance:** Sub-100ms local API responses for standard CRUD and ledger queries.

---

## 6. Project Budget & Delivery Plan (Friends & Family Desktop Package)

- **Total Project Fee:** **₹40,000** (One-Time)
- **Monthly Hosting Cost:** **₹0** (Runs locally on client PC)

| Phase / Deliverable | Scope | Allocation |
| :--- | :--- | ---: |
| **12 Core ERP Modules** | Existing Dashboard, Masters, Sales, Dispatch, Purchase, Manufacturing, Inventory, Collections, Follow-ups, Accounts, Reports, Settings | ₹36,000 |
| **Desktop `.exe` Packaging & Onboarding** | Electron Windows installer, OS `userData` DB path, branding, initial CSV master import, DB backup, 1 training session, 15-day bug support | ₹4,000 |
| **Total** | | **₹40,000** |

### Payment Milestones
1. **50% Advance (₹20,000):** On kickoff and branding/master-data handover.
2. **50% Final (₹20,000):** On `.exe` installation, UAT sign-off, and staff training.

---

## 7. Out of Scope (Phase 2 — Billed Separately)

- Multi-PC / multi-branch live cloud sync (requires PostgreSQL + cloud hosting).
- Direct GST e-Invoice / e-Way Bill government portal API integrations.
- Tally XML auto-sync or automated WhatsApp/SMS invoice bots.
- New custom modules or ongoing AMC beyond the 15-day post-launch warranty.
