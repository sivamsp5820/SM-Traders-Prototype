# SM Traders -- Complete ERP Functional & Technical Specification

**Version:** 1.0\
**Date:** 29 November 2026\
**Business:** Manufacturing and Trading\
**Deployment decision:** Local network / single business location\
**Manufacturing scope:** Full manufacturing (BOM, raw materials,
production, wastage)\
**Accounting scope:** Integrated accounting (ledgers, receivables,
payables, cash and bank)

> This document combines the requirements identified in the handwritten
> SM Traders notes, the project clarifications, and clearly labelled
> recommended extensions. Items that remain uncertain are listed for
> confirmation rather than treated as settled facts.

------------------------------------------------------------------------

## 1. Project Overview

SM Traders requires an integrated business management system covering
sales, purchase, invoicing, separate dispatch, inventory, manufacturing,
collections, follow-ups, accounts and reports.

### 1.1 Objectives

-   Manage customers, suppliers, products and pricing.
-   Record sales orders and generate invoices.
-   Handle dispatch as a separate process after invoicing.
-   Manage purchases and goods receipts.
-   Track raw materials, work in progress, finished goods and trading
    stock.
-   Manage production using bills of materials (BOMs).
-   Record customer collections and supplier payments.
-   Track receivables, payables and party ledgers.
-   Manage sales, dispatch, collection and complaint follow-ups.
-   Generate stock statements, book debit statements and operational
    reports.
-   Maintain user permissions, audit history and backups.

### 1.2 Main Modules

1.  Dashboard
2.  Masters
3.  Sales Management
4.  Purchase Management
5.  Manufacturing
6.  Inventory / Stock Management
7.  Dispatch Management
8.  Collection Management
9.  Follow-up and Complaint Management
10. Accounts and Financial Management
11. Reports and Statements
12. Users, Roles and Settings

------------------------------------------------------------------------

## 2. Dashboard

The dashboard should provide a consolidated view of business activity.

### 2.1 Summary widgets

-   Today's, monthly and yearly sales
-   Today's and monthly purchases
-   Customer outstanding
-   Supplier payables
-   Collections received
-   Pending sales orders
-   Pending dispatches
-   Total stock overview
-   Low-stock products
-   Production orders in progress
-   Overdue follow-ups

### 2.2 Filters

-   Today
-   Yesterday
-   This week
-   This month
-   Financial year
-   Custom date range

Dashboard widgets should support drill-down into the underlying records.

------------------------------------------------------------------------

## 3. Master Management

### 3.1 Party Master

A party can be a customer, supplier, or both.

  Field                Description
  -------------------- -----------------------------
  Party ID             Unique identifier
  Party Code           Unique business code
  Party Name           Individual or business name
  Party Type           Customer / Supplier / Both
  Contact Person       Primary contact
  Mobile Number        Primary phone
  Alternate Number     Secondary phone
  Email                Email address
  Address              Full address
  City / State / PIN   Location details
  GSTIN                GST registration number
  Opening Balance      Existing balance
  Balance Type         Receivable / Payable
  Credit Limit         Approved credit limit
  Credit Days          Agreed payment period
  Status               Active / Inactive

Features: - Add, edit and view party records. - Search by name, mobile
number, party code and GSTIN. - View sales, purchase, dispatch and
payment history. - View outstanding balances and party ledger. - Store
billing and shipping addresses.

### 3.2 Product Master

The handwritten notes refer to product names and a price table. The
system should provide a product catalogue with configurable pricing.

  Field                Description
  -------------------- ------------------------------------------------
  Product ID           Unique identifier
  Product Code / SKU   Stock code
  Product Name         Product description
  Category             Product grouping
  Product Type         Raw material / Finished good / Trading product
  Unit                 Nos, Kg, Box, Meter, etc.
  HSN Code             Tax classification
  Purchase Price       Default purchase rate
  Selling Price        Default selling rate
  MRP                  Maximum retail price
  GST Rate             Applicable tax
  Reorder Level        Minimum stock level
  Opening Stock        Initial stock
  Status               Active / Inactive

Features: - Product-wise purchase and selling prices. - Optional
customer-specific pricing. - Price history. - Permission-controlled
manual price override. - Discount and tax configuration. - Product
search and selection in transaction screens.

### 3.3 Other Masters

-   Product Category
-   Unit of Measurement
-   GST / Tax Rate
-   Warehouse / Godown
-   Transporter
-   Payment Mode
-   Expense Category
-   Employee / User
-   Document Numbering Series

------------------------------------------------------------------------

## 4. Sales Management

The sales process has three distinct stages: **Sales Order → Invoice →
Dispatch**.

### 4.1 Sales Order

Fields: - Order number (automatic) - Order date - Customer / party -
Billing and delivery addresses - Expected delivery date - Product
lines - Ordered quantity - Unit - Rate - Discount - Tax - Line total -
Order subtotal and grand total - Remarks - Status

Features: - Create, edit and view orders. - Add multiple products. -
Approve, cancel or close orders. - Convert an order into one or more
invoices. - Support partial invoicing. - Track ordered, invoiced and
pending quantities.

### 4.2 Sales Invoice

An invoice may be generated from a sales order or entered directly.

Fields: - Invoice number - Invoice date - Customer - Billing address -
Shipping address - Sales order reference (optional) - Product details -
Quantity and unit - Rate - Discount - Taxable amount - CGST, SGST and
IGST as applicable - Round-off - Grand total - Due date and payment
terms - Notes

Features: - Automatic invoice numbering. - Multiple product lines. - Tax
and discount calculation. - Cash, credit and partial-payment handling. -
Print and PDF output. - Invoice-wise payment history. - Invoice
cancellation through an authorized reversal process.

**Critical rule:** Creating an invoice must not automatically mark goods
as dispatched or deduct dispatched stock.

### 4.3 Sales workflow

1.  Register or select the customer.
2.  Create a sales order.
3.  Review and approve the order if approval is enabled.
4.  Generate an invoice for all or part of the order.
5.  Invoice appears in pending dispatch.
6.  Create one or more dispatch records.
7.  Record customer collections.
8.  Update customer outstanding and follow-up tasks.

------------------------------------------------------------------------

## 5. Purchase Management

### 5.1 Purchase Order

Fields: - Purchase order number - Supplier - Order date - Expected
delivery date - Product lines - Quantity - Rate - Discount - Tax -
Total - Remarks - Status

Features: - Create and approve purchase orders. - Record partial
receipts. - Track ordered and received quantities. - Convert order
receipts into purchase bills as appropriate.

### 5.2 Purchase Bill

Fields: - Internal bill number - Supplier invoice number - Supplier -
Bill date - Purchase order reference - Product details - Quantity -
Rate - Discount - Tax - Additional charges - Grand total - Payment
status - Attachment of supplier bill, if required

Features: - Supplier-wise purchase history. - Goods receipt and stock
update. - Purchase returns. - Supplier outstanding. - Supplier payment
allocation.

**Stock rule:** Stock should increase on confirmed goods receipt, not
merely because a purchase order was created. The system must support a
clear goods-received process.

### 5.3 Purchase workflow

1.  Create purchase requirement or purchase order.
2.  Send order to supplier.
3.  Receive goods.
4.  Verify quantity and quality.
5.  Record goods receipt.
6.  Enter or match supplier purchase bill.
7.  Update stock and supplier payable.
8.  Record supplier payment.

------------------------------------------------------------------------

## 6. Manufacturing Management

**Selected scope: Full manufacturing.**

### 6.1 Raw Material Management

-   Raw material product master.
-   Raw material purchases and receipts.
-   Raw material stock by warehouse.
-   Material issue to production.
-   Material returns from production.
-   Material wastage and adjustment.
-   Supplier and purchase traceability.

### 6.2 Bill of Materials (BOM)

A BOM defines the components and quantities needed to manufacture a
finished product.

BOM fields: - Finished product - BOM version - Output quantity -
Component raw materials - Required quantity per component - Unit -
Expected wastage percentage - Effective date - Active status

### 6.3 Production Order

Fields: - Production order number - Finished product - BOM version -
Planned quantity - Required material quantities - Planned start and
completion dates - Actual start and completion dates - Actual completed
quantity - Rejected quantity - Wastage - Production status - Responsible
user

Features: - Create production orders. - Check raw material
availability. - Reserve or issue materials. - Record additional
consumption and returns. - Record production output and rejected
quantity. - Calculate production cost. - Maintain production history.

### 6.4 Manufacturing workflow

1.  Create production order.
2.  Select finished product and BOM.
3.  Calculate required raw materials.
4.  Check raw material availability.
5.  Purchase missing materials if needed.
6.  Issue materials to production.
7.  Record actual consumption and wastage.
8.  Complete production and quality check.
9.  Record accepted finished quantity.
10. Increase finished-goods stock.

**Stock rules:** - Raw material decreases on confirmed material issue. -
Material returned to stores increases raw material stock. - Accepted
finished goods increase finished-goods stock. - Rejected goods and
wastage must be recorded separately. - Every production movement must
reference its production order.

------------------------------------------------------------------------

## 7. Inventory / Stock Management

### 7.1 Stock categories

-   Raw Materials
-   Work in Progress (WIP)
-   Finished Goods
-   Trading Products

### 7.2 Stock transactions

  Transaction              Stock effect
  ------------------------ ------------------------------------------
  Opening Stock            Increase
  Purchase Goods Receipt   Increase
  Purchase Return          Decrease
  Material Issue           Decrease raw material
  Material Return          Increase raw material
  Production Receipt       Increase finished goods
  Sales Dispatch           Decrease
  Sales Return             Increase
  Stock Adjustment         Increase or decrease
  Stock Transfer           Decrease source and increase destination

### 7.3 Inventory features

-   Product-wise stock.
-   Warehouse-wise stock.
-   Stock ledger and movement history.
-   Stock valuation.
-   Low-stock alerts and reorder levels.
-   Damaged and rejected stock.
-   Physical stock verification.
-   Stock adjustments with authorization.
-   Warehouse-to-warehouse transfer.
-   Opening stock import.
-   Reserved and available stock visibility.

### 7.4 Stock calculation

Available stock should be derived from opening stock and posted stock
movements:

Opening stock + receipts + production receipts + sales returns +
transfer-in + positive adjustments − dispatches − purchase returns −
material issues − transfer-out − negative adjustments.

The stock ledger is the traceable record of every quantity change. A
current balance table may be maintained for performance, but it must
reconcile to the ledger.

------------------------------------------------------------------------

## 8. Dispatch Management

**Confirmed requirement: Dispatch is a separate process after invoice
creation.**

### 8.1 Dispatch Entry

  Field                   Description
  ----------------------- -----------------------------
  Dispatch ID             Unique identifier
  Dispatch Number         Document number
  Invoice                 Related invoice
  Customer                Delivery party
  Dispatch Date           Actual dispatch date
  Product                 Product being dispatched
  Invoice Quantity        Quantity invoiced
  Previously Dispatched   Quantity already dispatched
  Dispatch Quantity       Quantity in this dispatch
  Pending Quantity        Remaining quantity
  Transporter             Transport company
  Vehicle Number          Vehicle registration
  Driver Name             Driver details
  LR Number               Lorry receipt number
  E-way Bill Number       Applicable reference
  Delivery Address        Destination
  Remarks                 Additional information

### 8.2 Dispatch statuses

-   Pending
-   Partially Dispatched
-   Fully Dispatched
-   In Transit
-   Delivered
-   Cancelled

### 8.3 Dispatch rules

-   One invoice may have multiple dispatches.
-   Dispatch quantity cannot exceed the invoice's remaining quantity.
-   Stock decreases only when dispatch is confirmed.
-   A cancelled dispatch must create a traceable reversal of its stock
    movement.
-   Dispatch status and delivery status should be separately trackable
    if required.
-   Each dispatch must retain transporter and document details.

### 8.4 Dispatch workflow

1.  Open pending invoices.
2.  Select invoice and pending item quantities.
3.  Enter dispatch quantities.
4.  Enter transporter and vehicle details.
5.  Confirm dispatch.
6.  Deduct dispatched quantities from stock.
7.  Update invoice dispatch status.
8.  Record delivery confirmation where applicable.

------------------------------------------------------------------------

## 9. Collection Management

### 9.1 Customer Collection

Fields: - Receipt number - Receipt date - Customer - Received amount -
Payment mode - Bank / UPI reference - Cheque details, if applicable -
Remarks - Created by

Features: - Full payment. - Partial payment. - Advance receipt. - One
receipt allocated to multiple invoices. - Multiple receipts allocated to
one invoice. - Unallocated customer advances. - Receipt printing. -
Collection history. - Customer outstanding calculation.

### 9.2 Supplier Payment

Fields: - Payment voucher number - Supplier - Payment date - Amount -
Payment mode - Bank / UPI reference - Remarks

Features: - Full and partial supplier payments. - Payment allocation to
multiple purchase bills. - Unallocated supplier advances. - Supplier
payment history.

### 9.3 Outstanding calculations

Customer outstanding:

Opening receivable + sales invoices − credit notes − allocated
collections.

Supplier outstanding:

Opening payable + purchase bills − debit notes − allocated supplier
payments.

Outstanding reports must be based on posted transactions and payment
allocations, not simply on a manually edited balance field.

------------------------------------------------------------------------

## 10. Follow-up and Complaint Management

The handwritten notes explicitly identify follow-ups and party contact
details.

### 10.1 Party details

Follow-up records should link to Party Master and use: - Party name -
Address - Mobile number - Email - Assigned staff

### 10.2 Follow-up categories

-   Dispatch Follow-up
-   Sales Follow-up
-   Collection Follow-up

### 10.3 Communication types

The handwriting appears to include: - Telephone - Grievance -
Complaint - Email - One unclear final entry requiring confirmation

These values should be configurable in settings.

### 10.4 Follow-up record

  Field                 Description
  --------------------- ------------------------------------
  Follow-up ID          Unique identifier
  Party                 Customer or supplier
  Category              Sales / Dispatch / Collection
  Communication Type    Call / Email / Complaint etc.
  Reference Type        Order / Invoice / Dispatch / Other
  Reference ID          Related transaction
  Assigned Staff        Responsible user
  Scheduled Date        Follow-up date
  Discussion            Conversation details
  Outcome               Result
  Next Follow-up Date   Reminder date
  Priority              Low / Normal / High
  Status                Open / In Progress / Completed

### 10.5 Follow-up features

-   Today's follow-ups.
-   Overdue follow-ups.
-   Pending collection follow-ups.
-   Pending dispatch follow-ups.
-   Sales enquiries.
-   Open complaints.
-   Staff-wise assignments.
-   Activity history.
-   Next-action reminders.

### 10.6 Complaint management

Recommended fields: - Complaint number - Party - Subject - Description -
Priority - Assigned user - Status - Resolution - Created date - Resolved
date

------------------------------------------------------------------------

## 11. Accounts and Financial Management

**Selected scope: Integrated accounting.**

This module connects sales, purchases, collections, payments and
expenses.

### 11.1 Features

-   Customer receivables.
-   Supplier payables.
-   Party ledger.
-   General ledger.
-   Cash book.
-   Bank book.
-   Receipt vouchers.
-   Payment vouchers.
-   Journal vouchers.
-   Credit notes.
-   Debit notes.
-   Expense entries.
-   Trial balance.
-   Profit and loss report.
-   Balance sheet, subject to complete accounting configuration.

### 11.2 Book Debit Statement

The handwritten notes specifically mention a Book Debit Statement.

Proposed report fields: - Party name - Opening debit balance - Invoice
entries - Debit adjustments - Credit adjustments - Collections - Closing
balance - Date-wise transaction details

**Confirmation required:** The business owner/accountant must confirm
the exact meaning, columns, calculation and print layout of "Book Debit
Statement." Do not assume it is identical to a standard party ledger.

### 11.3 Accounting integrity

For a complete double-entry accounting implementation: - Every posted
financial transaction must generate balanced ledger entries. - Debits
must equal credits for each journal. - Posted entries should not be
silently edited or deleted. - Corrections should use reversal and
replacement entries. - Customer and supplier sub-ledgers must reconcile
with control accounts. - Opening balances require an approved opening
journal.

------------------------------------------------------------------------

## 12. Reports and Statements

### 12.1 Sales Reports

-   Daily Sales
-   Monthly Sales
-   Party-wise Sales
-   Product-wise Sales
-   Sales Order Register
-   Invoice Register
-   Pending Orders
-   Cancelled Invoices

### 12.2 Purchase Reports

-   Purchase Register
-   Supplier-wise Purchase
-   Product-wise Purchase
-   Purchase Returns
-   Supplier Outstanding
-   Goods Receipt Register

### 12.3 Dispatch Reports

-   Pending Dispatch
-   Partial Dispatch
-   Completed Dispatch
-   Invoice-wise Dispatch
-   Party-wise Dispatch
-   Transporter-wise Dispatch
-   Delivery Status

### 12.4 Inventory Reports

-   Stock Statement
-   Product-wise Stock
-   Category-wise Stock
-   Raw Material Stock
-   Finished Goods Stock
-   Trading Stock
-   Stock Ledger
-   Stock Movement
-   Low Stock
-   Stock Valuation
-   Stock Adjustment
-   Warehouse-wise Stock
-   WIP Report

### 12.5 Collection and Accounts Reports

-   Daily Collection
-   Monthly Collection
-   Party-wise Collection
-   Invoice-wise Collection
-   Customer Outstanding
-   Supplier Outstanding
-   Book Debit Statement
-   Party Ledger
-   General Ledger
-   Cash Book
-   Bank Book
-   Expense Report
-   Trial Balance
-   Profit and Loss
-   Balance Sheet

### 12.6 Follow-up Reports

-   Today's Follow-ups
-   Pending Follow-ups
-   Overdue Follow-ups
-   Party-wise Follow-ups
-   Category-wise Follow-ups
-   Complaint Report
-   Staff-wise Follow-up Performance

### 12.7 Report controls

Reports should support: - Date range - Party filter - Product filter -
Warehouse filter - Status filter - Print - PDF export - Excel export
where appropriate

------------------------------------------------------------------------

## 13. User Roles and Permissions

Suggested roles:

  Role              Main access
  ----------------- ----------------------------------------------
  Admin             Full system access
  Manager           Sales, purchase, stock, dispatch and reports
  Sales Staff       Orders, invoices and customer information
  Purchase Staff    Purchase orders, bills and receipts
  Store Keeper      Stock, material issue and dispatch
  Accountant        Collections, payments and accounts
  Follow-up Staff   Follow-ups, complaints and reminders
  Viewer            Read-only access

Permissions should be configurable. Examples: - Sales staff cannot
delete finalized invoices. - Store keepers cannot change invoice
prices. - Collection staff cannot modify stock. - Only authorized users
can cancel posted transactions. - Financial and stock changes must be
audited.

------------------------------------------------------------------------

## 14. UI / UX Requirements

Recommended interface: - Minimal enterprise style. -
Expandable/collapsible sidebar. - Clear top navigation. - Search and
filter on data tables. - Consistent forms and validation. - Responsive
layouts for desktop and tablet. - Clear status indicators. -
Keyboard-friendly transaction entry. - Confirmation for critical
actions. - Fast access to frequently used screens.

### Suggested sidebar

1.  Dashboard
2.  Masters
    -   Parties
    -   Products
    -   Categories
    -   Units
    -   Warehouses
    -   Tax Rates
    -   Transporters
3.  Sales
    -   Sales Orders
    -   Sales Invoices
4.  Purchase
    -   Purchase Orders
    -   Goods Receipts
    -   Purchase Bills
    -   Purchase Returns
5.  Manufacturing
    -   BOM
    -   Production Orders
    -   Material Issues
    -   Production Receipts
6.  Inventory
    -   Stock Overview
    -   Stock Ledger
    -   Stock Adjustments
    -   Stock Transfers
7.  Dispatch
    -   Pending Dispatch
    -   Dispatch Register
8.  Collections
    -   Customer Receipts
    -   Supplier Payments
9.  Follow-ups
    -   Today's Follow-ups
    -   Pending Follow-ups
    -   Complaints
10. Accounts
    -   Party Ledger
    -   General Ledger
    -   Cash Book
    -   Bank Book
    -   Vouchers
11. Reports
12. Settings

### Printing

Print-ready layouts should be provided for: - Sales Invoice - Purchase
Order - Purchase Bill - Goods Receipt - Delivery / Dispatch Challan -
Payment Receipt - Customer Ledger - Stock Statement - Book Debit
Statement

Support A4 and configured thermal paper sizes where required. Final
document layouts must be approved by SM Traders.

------------------------------------------------------------------------

## 15. Technical Architecture

### 15.1 Selected deployment

**Local network / single business location.**

Recommended deployment: - Application hosted on a local server or
designated business computer. - Users access it through the local
network. - PostgreSQL database hosted on the same server or a dedicated
database machine. - Scheduled local backups. - Optional off-site backup
copy for disaster recovery. - Remote access only through a secured VPN
or approved secure access method.

Local deployment does not automatically mean the application works
without a network connection. Offline client operation and later
synchronization would be a separate requirement.

### 15.2 Recommended technology stack

  Layer            Technology
  ---------------- -------------------------------------------
  Frontend         Next.js
  Language         TypeScript
  UI               Tailwind CSS
  Components       shadcn/ui
  Backend          NestJS / Node.js
  Database         PostgreSQL
  ORM              Prisma
  Validation       Zod / class-validator
  Authentication   Secure session or JWT with secure cookies
  Charts           Recharts
  PDF              Server-side PDF generation
  File storage     Local storage or S3-compatible storage
  Deployment       Docker + Nginx
  Backup           Automated PostgreSQL and file backups

These are recommendations, not technologies specified by the handwritten
source.

### 15.3 Architecture

``` text
Users / Browser
       |
       v
Next.js Frontend
       |
       v
NestJS REST API
       |
       +------ Authentication / Permissions
       |
       +------ Sales / Purchase
       |
       +------ Inventory / Manufacturing
       |
       +------ Dispatch / Collections
       |
       +------ Accounts / Reports
       |
       v
PostgreSQL Database
       |
       +------ Local document storage
       |
       +------ Scheduled backup
```

------------------------------------------------------------------------

## 16. Database Design

Use PostgreSQL with transaction headers, line items, stock movements and
accounting entries. Use foreign keys and database transactions to
protect data integrity.

### 16.1 Master tables

#### `parties`

-   id
-   party_code
-   name
-   party_type
-   contact_person
-   mobile
-   alternate_mobile
-   email
-   address
-   city
-   state
-   pincode
-   gstin
-   opening_balance
-   balance_type
-   credit_limit
-   credit_days
-   is_active
-   created_at
-   updated_at

#### `products`

-   id
-   product_code
-   product_name
-   category_id
-   unit_id
-   product_type
-   hsn_code
-   purchase_price
-   selling_price
-   mrp
-   gst_rate
-   reorder_level
-   is_active
-   created_at
-   updated_at

#### Other master tables

-   `product_categories`
-   `units`
-   `tax_rates`
-   `warehouses`
-   `transporters`
-   `payment_modes`
-   `expense_categories`
-   `users`
-   `roles`
-   `permissions`

### 16.2 Sales tables

#### `sales_orders`

-   id
-   order_number
-   party_id
-   order_date
-   expected_delivery_date
-   subtotal
-   discount
-   tax_amount
-   grand_total
-   status
-   notes
-   created_by
-   created_at

#### `sales_order_items`

-   id
-   sales_order_id
-   product_id
-   ordered_quantity
-   invoiced_quantity
-   unit_price
-   discount
-   tax_rate
-   total

#### `sales_invoices`

-   id
-   invoice_number
-   party_id
-   sales_order_id
-   invoice_date
-   due_date
-   subtotal
-   discount
-   taxable_amount
-   cgst
-   sgst
-   igst
-   round_off
-   grand_total
-   payment_status
-   status
-   created_by
-   created_at

#### `sales_invoice_items`

-   id
-   invoice_id
-   product_id
-   description
-   quantity
-   unit_price
-   discount
-   tax_rate
-   taxable_amount
-   total

### 16.3 Purchase tables

-   `purchase_orders`
-   `purchase_order_items`
-   `goods_receipts`
-   `goods_receipt_items`
-   `purchase_bills`
-   `purchase_bill_items`
-   `purchase_returns`
-   `purchase_return_items`

Important fields should include supplier, supplier invoice number,
dates, quantities, rates, tax, totals, status and created-by references.

### 16.4 Inventory tables

#### `stock_balances`

-   id
-   product_id
-   warehouse_id
-   quantity
-   reserved_quantity
-   updated_at

Unique constraint: `(product_id, warehouse_id)`.

#### `stock_movements`

-   id
-   product_id
-   warehouse_id
-   transaction_type
-   transaction_id
-   reference_number
-   quantity_in
-   quantity_out
-   balance_after
-   movement_date
-   created_by
-   created_at

Additional tables: - `stock_adjustments` - `stock_adjustment_items` -
`stock_transfers` - `stock_transfer_items` - `stock_batches` if batch
tracking is required

### 16.5 Dispatch tables

#### `dispatches`

-   id
-   dispatch_number
-   invoice_id
-   party_id
-   dispatch_date
-   transporter_id
-   vehicle_number
-   driver_name
-   lr_number
-   eway_bill_number
-   delivery_address
-   status
-   remarks
-   created_by

#### `dispatch_items`

-   id
-   dispatch_id
-   invoice_item_id
-   product_id
-   quantity
-   warehouse_id

### 16.6 Collection and payment tables

-   `customer_receipts`
-   `receipt_allocations`
-   `supplier_payments`
-   `payment_allocations`

Receipt allocation fields: - id - receipt_id - invoice_id -
allocated_amount

Payment allocation fields: - id - payment_id - purchase_bill_id -
allocated_amount

### 16.7 Manufacturing tables

-   `boms`
-   `bom_items`
-   `production_orders`
-   `material_issues`
-   `material_issue_items`
-   `material_returns`
-   `material_return_items`
-   `production_receipts`
-   `production_receipt_items`
-   `production_cost_entries`

### 16.8 Follow-up tables

#### `followups`

-   id
-   party_id
-   followup_category
-   communication_type
-   reference_type
-   reference_id
-   assigned_user_id
-   scheduled_date
-   status
-   priority
-   created_at

#### `followup_activities`

-   id
-   followup_id
-   activity_date
-   discussion
-   outcome
-   next_followup_date
-   created_by

#### `complaints`

-   id
-   party_id
-   complaint_number
-   subject
-   description
-   priority
-   status
-   assigned_user_id
-   resolution
-   created_at
-   resolved_at

### 16.9 Accounting tables

For integrated double-entry accounting, the following are recommended:

-   `chart_of_accounts`
-   `journal_entries`
-   `journal_entry_lines`
-   `fiscal_years`
-   `accounting_periods`
-   `cash_accounts`
-   `bank_accounts`
-   `bank_transactions`
-   `expense_entries`
-   `credit_notes`
-   `debit_notes`

A journal entry should have a header and multiple debit/credit lines.
Enforce that each posted journal balances.

### 16.10 System tables

-   `document_sequences`
-   `audit_logs`
-   `attachments`
-   `user_sessions`
-   `app_settings`
-   `notification_reminders`

### 16.11 Core relationships

``` text
PARTIES
  |-- SALES_ORDERS
  |      |-- SALES_ORDER_ITEMS
  |      |-- SALES_INVOICES
  |             |-- SALES_INVOICE_ITEMS
  |             |-- DISPATCHES
  |             |      |-- DISPATCH_ITEMS
  |             |-- RECEIPT_ALLOCATIONS
  |
  |-- PURCHASE_ORDERS
  |      |-- PURCHASE_ORDER_ITEMS
  |
  |-- PURCHASE_BILLS
  |      |-- PURCHASE_BILL_ITEMS
  |      |-- PAYMENT_ALLOCATIONS
  |
  |-- CUSTOMER_RECEIPTS
  |      |-- RECEIPT_ALLOCATIONS
  |
  |-- FOLLOWUPS
         |-- FOLLOWUP_ACTIVITIES

PRODUCTS
  |-- SALES_INVOICE_ITEMS
  |-- PURCHASE_BILL_ITEMS
  |-- STOCK_MOVEMENTS
  |-- BOM_ITEMS
  |-- PRODUCTION_ORDERS
```

------------------------------------------------------------------------

## 17. Core Business Rules and Validations

  -----------------------------------------------------------------------
  Area                                Rule
  ----------------------------------- -----------------------------------
  Sales order                         Quantity must be greater than zero

  Invoice                             Cannot invoice more than remaining
                                      order quantity

  Dispatch                            Cannot dispatch more than pending
                                      invoice quantity

  Stock                               Cannot issue more than available
                                      stock unless backorders are
                                      explicitly enabled

  Purchase                            Stock increases on confirmed goods
                                      receipt

  Manufacturing                       Raw material decreases on confirmed
                                      material issue

  Production                          Finished stock increases on
                                      accepted production receipt

  Collection                          Allocations cannot exceed
                                      unallocated receipt balance

  Supplier payment                    Allocations cannot exceed
                                      unallocated payment balance

  Cancellation                        Reverse posted stock and accounting
                                      effects with traceable entries

  Pricing                             Price overrides follow user
                                      permissions

  Reports                             Finalized transactions must be
                                      consistently reflected
  -----------------------------------------------------------------------

### 17.1 Transaction safety

-   Use database transactions for posting invoices, dispatches,
    receipts, payments and production movements.
-   Prevent duplicate posting through idempotency keys or unique
    transaction references.
-   Lock or safely update stock balances when concurrent users post
    movements.
-   Use decimal types for monetary and quantity values where
    appropriate.
-   Never use floating-point arithmetic for financial calculations.
-   Keep immutable references to source transactions.

### 17.2 Document numbering

Configure separate sequences for: - Sales Orders - Sales Invoices -
Purchase Orders - Purchase Bills - Goods Receipts - Dispatches -
Customer Receipts - Supplier Payments - Production Orders - Complaints

Numbering rules and financial-year resets should be approved by the
business.

------------------------------------------------------------------------

## 18. Security, Audit and Backup

-   Secure authentication.
-   Password hashing.
-   Role-based permissions.
-   Session management.
-   Server-side validation.
-   Audit logs for financial and stock changes.
-   Database backups on a defined schedule.
-   Backup copies stored separately from the application server.
-   Tested restore procedure.
-   Access restrictions for sensitive reports and actions.
-   HTTPS where applicable, including secured remote access.
-   Protection against duplicate submissions and unauthorized changes.

------------------------------------------------------------------------

## 19. Development Roadmap

  -----------------------------------------------------------------------
  Phase                   Scope                   Priority
  ----------------------- ----------------------- -----------------------
  1                       Requirements, UI        Critical
                          design, database        
                          foundation,             
                          authentication          

  2                       Party and product       Critical
                          masters                 

  3                       Sales orders and        Critical
                          invoices                

  4                       Purchase orders, goods  Critical
                          receipt and purchase    
                          bills                   

  5                       Inventory and stock     Critical
                          ledger                  

  6                       Separate dispatch       Critical
                          management              

  7                       Customer collections    Critical
                          and supplier payments   

  8                       Follow-ups and          High
                          complaints              

  9                       BOM and manufacturing   High

  10                      Integrated accounting   High

  11                      Reports, print formats  High
                          and exports             

  12                      Testing, deployment and Critical
                          backup validation       
  -----------------------------------------------------------------------

Build and test each module with realistic transaction data before moving
to the next phase. Inventory and accounting foundations should be
validated before enabling full production use.

------------------------------------------------------------------------

## 20. Testing and Acceptance Criteria

  -----------------------------------------------------------------------
  Test scenario                       Expected result
  ----------------------------------- -----------------------------------
  Create a customer                   Party is saved and searchable

  Create a product                    Product appears in catalogue

  Record goods receipt                Received stock increases

  Create sales order                  Ordered quantity is recorded

  Generate invoice                    Invoice is created without dispatch
                                      stock deduction

  Create partial dispatch             Only dispatched quantity decreases
                                      stock

  Complete dispatch                   Remaining dispatch quantity becomes
                                      zero

  Receive partial payment             Outstanding decreases by allocated
                                      amount

  Allocate receipt to multiple        Each invoice balance updates
  invoices                            correctly

  Record production material issue    Raw material stock decreases

  Record production receipt           Accepted finished stock increases

  Record follow-up                    Reminder appears on the scheduled
                                      date

  Generate stock statement            Report reconciles with stock ledger

  Cancel dispatch                     Original stock effect is reversed

  Generate party ledger               Relevant posted transactions appear

  Post journal entry                  Debits and credits balance

  Concurrent stock posting            No overselling or lost stock
                                      updates

  Restore backup                      Database can be recovered and
                                      verified
  -----------------------------------------------------------------------

Also test access permissions, duplicate requests, financial-year
transitions, large reports and application recovery after an unexpected
shutdown.

------------------------------------------------------------------------

## 21. Open Questions and Business Confirmations

These items must be confirmed with SM Traders before final
implementation.

  -----------------------------------------------------------------------
  No.                     Item                    Current understanding /
                                                  required confirmation
  ----------------------- ----------------------- -----------------------
  1                       Product names and price Product Master with
                          table                   purchase and selling
                                                  prices; obtain actual
                                                  product list

  2                       Follow-up communication Telephone, grievance,
                          list                    complaint, email and
                                                  unclear final
                                                  handwritten entry

  3                       Book Debit Statement    Confirm exact
                                                  accounting meaning,
                                                  columns, calculations
                                                  and print format

  4                       Warehouses / godowns    Confirm number and
                                                  names of stock
                                                  locations

  5                       GST                     Confirm registration,
                                                  tax rules and invoice
                                                  format

  6                       Manufacturing costing   Confirm labour,
                                                  overhead and wastage
                                                  costing requirements

  7                       Production approvals    Confirm who can create,
                                                  issue materials and
                                                  complete production

  8                       Dispatch documents      Confirm challan, LR,
                                                  vehicle and e-way bill
                                                  requirements

  9                       Opening balances        Obtain approved
                                                  customer, supplier,
                                                  cash, bank and stock
                                                  opening data

  10                      Printing                Confirm A4, thermal and
                                                  other required print
                                                  formats

  11                      Local access            Confirm number of users
                                                  and computers on the
                                                  local network

  12                      Backup                  Confirm backup
                                                  frequency and off-site
                                                  backup preference
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 22. Final Scope Classification

### Requirements identified in the handwritten notes

-   Sales
-   Party management
-   Orders
-   Invoices
-   Separate dispatch
-   Purchase
-   Collections
-   Follow-ups
-   Party name, address and mobile number
-   Dispatch, sales and collection follow-up categories
-   Telephone, grievance, complaint and email communication types (as
    legible)
-   Stock Statement
-   Book Debit Statement

### Project clarifications

-   Business operates in manufacturing and trading.
-   Dispatch is a separate process after invoice.
-   Full product stock management is required.
-   The unclear handwritten section concerns product names / price
    table.

### Selected implementation decisions

-   Deployment: Local network / single business location.
-   Manufacturing: Full manufacturing with BOM, raw materials,
    production and wastage.
-   Accounting: Integrated accounting with ledgers, receivables,
    payables, cash and bank.

### Recommended extensions

-   Warehouse management.
-   Supplier payment allocation.
-   General ledger and double-entry accounting.
-   Role-based access control.
-   Automated reminders.
-   Production costing.
-   Advanced analytics.
-   Audit logs and automated backups.

------------------------------------------------------------------------

## 23. Implementation Principles

1.  **Sales and dispatch are independent:** Invoice creation does not
    mean goods have been dispatched.
2.  **Inventory is transaction-based:** Every stock change must have a
    traceable source transaction.
3.  **Accounting is integrated:** Invoices, purchases, collections,
    payments and expenses must update the correct accounts.
4.  **Manufacturing is traceable:** Raw material consumption, wastage
    and finished output must link to production orders.
5.  **Posted records are protected:** Financial and stock transactions
    are corrected through authorized reversal entries, not silent
    deletion.
6.  **Reports must reconcile:** Stock reports must reconcile to stock
    movements; party balances must reconcile to posted accounting
    records.
7.  **Local deployment is secured:** Access, backups and recovery must
    be designed as part of the application, not added as an
    afterthought.

**End of specification.**
