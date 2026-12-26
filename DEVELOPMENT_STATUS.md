# SM Traders ERP — Development Status

- **Last Updated:** 2026-12-17
- **Runtime:** Deno 2.9.9 (`node:sqlite` `DatabaseSync`) + Express 4 + React 19 + Vite 8 + Tailwind CSS v4
- **Database:** SQLite (`sm_traders_erp.db` in WAL mode with foreign keys enabled; auto-created in `%LOCALAPPDATA%\SM-Traders-ERP\data` for packaged desktop builds or `./data` in dev)
- **Git Policy:** Local commits only — never push to `main` automatically.

## Completed Upgrades

1. **SM Traders Business Profile & Schema Migrations (`src/server/db.ts`)**
   - Updated defaults to **SM Traders — Manufacturer of Asafoetida** (`1/218/4, Kooraikundu Road, Virudhunagar - 626003`, GSTIN `33CLGPS0110L1ZB`, Union Bank of India `561505080000004` / `UBIN0556157`, G-Pay `9488419915`).
   - Added additive migrations: `sales_invoices.invoice_type`, `sales_invoices.place_of_supply`, `parties.region_code`, `parties.is_npa`, `parties.is_return_flag`, plus `sales_returns` and `sales_return_items` tables, and `CASH_BILL` / `SALES_RETURN` sequences.
2. **A5 Dual Print Templates (`src/components/PrintModal.tsx`, `src/index.css`, `src/shared/erpEngine.ts`)**
   - `@page { size: A5 portrait; margin: 6mm; }` print CSS with `print-color-adjust: exact`.
   - **Template A (`gst_tax_invoice`):** Black-bordered A5 GST Tax Invoice with Copy selector, Bill To, `S.No | Item & Description | HSN/SAC | Qty | Rate | CGST/SGST/IGST | Amount`, `amountInWordsINR`, Account Detail table, and Authorized Signature.
   - **Template B (`cash_bill`):** Maroon-bordered A5 Cash Bill with Thirukkural header, Tamil subtitle (`கூட்டு பெருங்காயம் உற்பத்தியாளர்`), `Particulars | Qty (PKT) | Rate (Rs) | Value (Rs)`, A/c Details, offline UPI QR code (`qrcode`), and Rupees in words.
3. **Sales & Returns (`src/server/routesCore.ts`, `src/views/SalesView.tsx`, `src/shared/types.ts`)**
   - Added `GST Tax Invoice (INV-)` vs `Cash Bill (CASH-)` document format selector and print routing.
   - Added `GET /api/sales-returns` and `POST /api/sales-returns` with atomic stock restoration and Credit Note journal posting.
4. **Book Debt & Stock Breakup Reports (`src/server/routesOps.ts`, `src/views/ReportsView.tsx`)**
   - Added `GET /api/reports/book-debt-register` and **Book Debt (Bill-Wise)** tab with `Place`, `Region`, `Bill Amount`, `Bill Date`, `Credit Amount`, `Credit Date`, `Balance O/S`, `Age of BD (Days)`, and `Status` (`NPA` / `Return` / `Overdue` / `Open` / `Settled`), plus Region filter & CSV export.
   - Added `Sub Total` (`Opening + Receipts`) and `Rate (₹)` columns to Stock Statement.
5. **Cash/Bank Book Date Filtering & Bulk Import (`src/server/routesOps.ts`)**
   - Added `from` / `to` date filters to `GET /api/accounts/cash-bank`.
   - Added `POST /api/import/masters` for atomic bulk import of `parties` and `products`.

## Verification Results (2026-12-17)

- `npm run lint` (`tsc --noEmit`): **Passed** (0 errors)
- `npx tsx --test src/shared/erpEngine.test.ts src/shared/erpAnalytics.test.ts`: **19 / 19 tests passed**
- `npm run build` (`vite build`): **Passed** (`dist/` built in 979ms)
- **Live Deno 2 + SQLite integration tests (`ERP_DATA_DIR` fresh temp DB):**
  - `GET /api/health` → `200 OK`
  - `POST /api/sales-invoices` (`CASH_BILL`) → `CASH-2627-0001`
  - `POST /api/sales-returns` → `SR-2627-0001`
  - `GET /api/reports/book-debt-register` → `age_days`, `balance_os`, `totalOutstanding` verified
  - `GET /api/reports/stock-statement` → `allReconciled: true`, `sub_total_qty` verified
  - `GET /api/accounts/cash-bank?from=...&to=...` → `cashBook` & `bankBook` verified
  - `POST /api/import/masters` → `{"imported":1}` verified
