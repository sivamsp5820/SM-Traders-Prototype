export type RoleName =
  | 'Admin'
  | 'Manager'
  | 'Sales Staff'
  | 'Purchase Staff'
  | 'Store Keeper'
  | 'Accountant'
  | 'Follow-up Staff'
  | 'Viewer';

export type PermissionKey =
  | 'masters.write'
  | 'sales.write'
  | 'sales.override_price'
  | 'sales.cancel'
  | 'purchase.write'
  | 'manufacturing.write'
  | 'inventory.write'
  | 'dispatch.write'
  | 'dispatch.cancel'
  | 'collections.write'
  | 'followups.write'
  | 'accounts.write'
  | 'settings.write';

export interface UserSession {
  token: string;
  user: {
    id: number;
    name: string;
    username: string;
    email: string;
    role: RoleName;
    permissions: PermissionKey[];
  };
}

export type PartyType = 'Customer' | 'Supplier' | 'Both';
export type BalanceType = 'Receivable' | 'Payable';
export type ProductType = 'Raw Material' | 'WIP' | 'Finished Good' | 'Trading Product';

export interface Party {
  id: number;
  party_code: string;
  name: string;
  party_type: PartyType;
  contact_person: string;
  mobile: string;
  alternate_mobile: string;
  email: string;
  address: string;
  shipping_address: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  legal_name?: string;
  address_line2?: string;
  landmark?: string;
  gst_type?: string;
  tax_preference?: string;
  region_code?: string;
  shipping_same_as_billing?: number | boolean;
  opening_balance: number;
  balance_type: BalanceType;
  credit_limit: number;
  credit_days: number;
  is_active: number;
  outstanding_receivable?: number;
  outstanding_payable?: number;
}

export interface Product {
  id: number;
  product_code: string;
  product_name: string;
  category_id: number;
  category_name?: string;
  unit_id: number;
  unit_name?: string;
  product_type: ProductType;
  hsn_code: string;
  purchase_price: number;
  selling_price: number;
  mrp: number;
  gst_rate: number;
  tax_preference?: string;
  reorder_level: number;
  is_active: number;
  current_stock?: number;
  reserved_stock?: number;
}

export interface LookupItem {
  id: number;
  name: string;
  code?: string;
  rate?: number;
  location?: string;
  contact?: string;
  gstin?: string;
  is_active?: number;
}

export interface LineInput {
  product_id: number;
  product_name?: string;
  unit_name?: string;
  hsn_code?: string;
  quantity: number;
  unit_price: number;
  discount: number;
  tax_rate: number;
}

export interface SalesOrderItem {
  id: number;
  sales_order_id: number;
  product_id: number;
  product_code?: string;
  product_name?: string;
  unit_name?: string;
  hsn_code?: string;
  ordered_quantity: number;
  invoiced_quantity: number;
  unit_price: number;
  discount: number;
  tax_rate: number;
  total: number;
}

export interface SalesOrder {
  id: number;
  order_number: string;
  party_id: number;
  party_name?: string;
  party_state?: string;
  order_date: string;
  expected_delivery_date: string;
  billing_address: string;
  delivery_address: string;
  subtotal: number;
  discount: number;
  tax_amount: number;
  grand_total: number;
  status: 'Draft' | 'Approved' | 'Partially Invoiced' | 'Invoiced' | 'Closed' | 'Cancelled';
  notes: string;
  created_by: string;
  items: SalesOrderItem[];
}

export interface SalesInvoiceItem {
  id: number;
  invoice_id: number;
  sales_order_item_id: number | null;
  product_id: number;
  product_code?: string;
  product_name?: string;
  unit_name?: string;
  hsn_code?: string;
  quantity: number;
  dispatched_quantity: number;
  unit_price: number;
  discount: number;
  tax_rate: number;
  taxable_amount: number;
  total: number;
}

export interface SalesInvoice {
  id: number;
  invoice_number: string;
  invoice_type?: 'GST_TAX_INVOICE' | 'CASH_BILL';
  party_id: number;
  party_name?: string;
  party_gstin?: string;
  party_city?: string;
  party_state?: string;
  party_pincode?: string;
  party_mobile?: string;
  place_of_supply?: string;
  sales_order_id: number | null;
  order_number?: string | null;
  invoice_date: string;
  due_date: string;
  billing_address: string;
  shipping_address: string;
  shipping_same_as_billing?: number | boolean;
  subtotal: number;
  discount: number;
  taxable_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  round_off: number;
  grand_total: number;
  paid_amount: number;
  balance_due: number;
  payment_status: 'Unpaid' | 'Partial' | 'Paid';
  dispatch_status: 'Pending' | 'Partially Dispatched' | 'Fully Dispatched';
  status: 'Posted' | 'Cancelled';
  notes: string;
  created_by: string;
  items: SalesInvoiceItem[];
}

export interface DispatchItem {
  id: number;
  dispatch_id: number;
  invoice_item_id: number;
  product_id: number;
  product_code?: string;
  product_name?: string;
  unit_name?: string;
  warehouse_id: number;
  warehouse_name?: string;
  quantity: number;
}

export interface DispatchRecord {
  id: number;
  dispatch_number: string;
  invoice_id: number;
  invoice_number?: string;
  party_id: number;
  party_name?: string;
  dispatch_date: string;
  transporter_id: number | null;
  transporter_name?: string;
  vehicle_number: string;
  driver_name: string;
  lr_number: string;
  eway_bill_number: string;
  delivery_address: string;
  freight_type?: string;
  total_boxes?: number;
  status: 'Dispatched' | 'In Transit' | 'Delivered' | 'Cancelled';
  remarks: string;
  created_by: string;
  items: DispatchItem[];
}

export interface PurchaseOrderItem {
  id: number;
  purchase_order_id: number;
  product_id: number;
  product_code?: string;
  product_name?: string;
  unit_name?: string;
  ordered_quantity: number;
  received_quantity: number;
  unit_price: number;
  discount: number;
  tax_rate: number;
  total: number;
}

export interface PurchaseOrder {
  id: number;
  po_number: string;
  party_id: number;
  party_name?: string;
  order_date: string;
  expected_delivery_date: string;
  subtotal: number;
  discount: number;
  tax_amount: number;
  grand_total: number;
  status: 'Open' | 'Approved' | 'Partially Received' | 'Received' | 'Cancelled';
  remarks: string;
  created_by: string;
  items: PurchaseOrderItem[];
}

export interface GoodsReceiptItem {
  id: number;
  goods_receipt_id: number;
  po_item_id: number | null;
  product_id: number;
  product_code?: string;
  product_name?: string;
  unit_name?: string;
  warehouse_id: number;
  warehouse_name?: string;
  quantity: number;
  unit_price: number;
  quality_status: string;
}

export interface GoodsReceipt {
  id: number;
  grn_number: string;
  purchase_order_id: number | null;
  po_number?: string | null;
  party_id: number;
  party_name?: string;
  receipt_date: string;
  supplier_challan: string;
  remarks: string;
  status: 'Confirmed' | 'Cancelled';
  created_by: string;
  items: GoodsReceiptItem[];
}

export interface PurchaseBillItem {
  id: number;
  purchase_bill_id: number;
  product_id: number;
  product_code?: string;
  product_name?: string;
  unit_name?: string;
  quantity: number;
  unit_price: number;
  discount: number;
  tax_rate: number;
  total: number;
}

export interface PurchaseBill {
  id: number;
  bill_number: string;
  supplier_invoice_number: string;
  party_id: number;
  party_name?: string;
  purchase_order_id: number | null;
  po_number?: string | null;
  goods_receipt_id: number | null;
  grn_number?: string | null;
  bill_date: string;
  due_date: string;
  subtotal: number;
  discount: number;
  tax_amount: number;
  additional_charges: number;
  grand_total: number;
  paid_amount: number;
  balance_due: number;
  payment_status: 'Unpaid' | 'Partial' | 'Paid';
  status: 'Posted' | 'Cancelled';
  notes: string;
  created_by: string;
  items: PurchaseBillItem[];
}

export interface PurchaseReturn {
  id: number;
  return_number: string;
  purchase_bill_id: number | null;
  bill_number?: string | null;
  party_id: number;
  party_name?: string;
  product_id: number;
  product_name?: string;
  warehouse_id: number;
  warehouse_name?: string;
  return_date: string;
  quantity: number;
  rate: number;
  amount: number;
  reason: string;
  created_by: string;
}

export interface BomItem {
  id: number;
  bom_id: number;
  raw_material_id: number;
  product_code?: string;
  product_name?: string;
  unit_name?: string;
  purchase_price?: number;
  available_stock?: number;
  quantity_required: number;
  wastage_percent: number;
}

export interface Bom {
  id: number;
  bom_code: string;
  finished_product_id: number;
  finished_product_name?: string;
  finished_product_code?: string;
  version: string;
  output_quantity: number;
  effective_date: string;
  is_active: number;
  items: BomItem[];
}

export interface ProductionOrder {
  id: number;
  production_number: string;
  finished_product_id: number;
  finished_product_name?: string;
  finished_product_code?: string;
  bom_id: number;
  bom_code?: string;
  warehouse_id: number;
  warehouse_name?: string;
  planned_quantity: number;
  completed_quantity: number;
  rejected_quantity: number;
  wastage_quantity: number;
  planned_start_date: string;
  planned_completion_date: string;
  actual_start_date: string | null;
  actual_completion_date: string | null;
  estimated_cost: number;
  actual_cost: number;
  status: 'Planned' | 'Materials Issued' | 'In Progress' | 'Completed' | 'Cancelled';
  responsible_user: string;
  notes: string;
  requirements?: Array<{
    raw_material_id: number;
    product_code: string;
    product_name: string;
    unit_name: string;
    required_qty: number;
    issued_qty: number;
    returned_qty: number;
    available_qty: number;
    unit_cost: number;
  }>;
}

export interface StockBalanceRow {
  product_id: number;
  product_code: string;
  product_name: string;
  product_type: ProductType;
  category_name: string;
  unit_name: string;
  warehouse_id: number;
  warehouse_name: string;
  quantity: number;
  reserved_quantity: number;
  available_quantity: number;
  reorder_level: number;
  purchase_price: number;
  stock_value: number;
  is_low_stock: boolean;
}

export interface StockMovement {
  id: number;
  product_id: number;
  product_code?: string;
  product_name?: string;
  unit_name?: string;
  warehouse_id: number;
  warehouse_name?: string;
  transaction_type: string;
  transaction_id: number;
  reference_number: string;
  quantity_in: number;
  quantity_out: number;
  balance_after: number;
  movement_date: string;
  remarks: string;
  created_by: string;
  created_at: string;
}

export interface CustomerReceipt {
  id: number;
  receipt_number: string;
  party_id: number;
  party_name?: string;
  receipt_date: string;
  amount: number;
  allocated_amount: number;
  unallocated_amount: number;
  payment_mode: string;
  reference_number: string;
  cheque_details: string;
  remarks: string;
  created_by: string;
  allocations: Array<{
    id: number;
    invoice_id: number;
    invoice_number: string;
    allocated_amount: number;
  }>;
}

export interface SupplierPayment {
  id: number;
  payment_number: string;
  party_id: number;
  party_name?: string;
  payment_date: string;
  amount: number;
  allocated_amount: number;
  unallocated_amount: number;
  payment_mode: string;
  reference_number: string;
  remarks: string;
  created_by: string;
  allocations: Array<{
    id: number;
    purchase_bill_id: number;
    bill_number: string;
    allocated_amount: number;
  }>;
}

export interface FollowupActivity {
  id: number;
  followup_id: number;
  activity_date: string;
  discussion: string;
  outcome: string;
  next_followup_date: string | null;
  created_by: string;
}

export interface Followup {
  id: number;
  party_id: number;
  party_name?: string;
  party_mobile?: string;
  party_email?: string;
  party_address?: string;
  followup_category: 'Sales Follow-up' | 'Dispatch Follow-up' | 'Collection Follow-up';
  communication_type: string;
  reference_type: string;
  reference_id: string;
  assigned_staff: string;
  scheduled_date: string;
  next_followup_date: string | null;
  priority: 'Low' | 'Normal' | 'High';
  status: 'Open' | 'In Progress' | 'Completed';
  latest_discussion?: string;
  latest_outcome?: string;
  activities: FollowupActivity[];
}

export interface Complaint {
  id: number;
  complaint_number: string;
  party_id: number;
  party_name?: string;
  party_mobile?: string;
  subject: string;
  description: string;
  priority: 'Low' | 'Normal' | 'High';
  status: 'Open' | 'Investigating' | 'Resolved' | 'Closed';
  assigned_staff: string;
  resolution: string;
  created_at: string;
  resolved_at: string | null;
}

export interface ChartAccount {
  id: number;
  code: string;
  name: string;
  account_type: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
  sub_type: string;
  balance?: number;
}

export interface JournalEntry {
  id: number;
  voucher_number: string;
  voucher_type: 'Sales' | 'Purchase' | 'Receipt' | 'Payment' | 'Journal' | 'Expense' | 'Credit Note' | 'Debit Note' | 'Opening' | 'Reversal';
  entry_date: string;
  reference_number: string;
  narration: string;
  status: 'Posted' | 'Reversed';
  created_by: string;
  lines: Array<{
    id: number;
    account_id: number;
    account_code?: string;
    account_name?: string;
    party_id: number | null;
    party_name?: string | null;
    debit: number;
    credit: number;
    description: string;
  }>;
}

export interface AgingBucket {
  key: '0-30' | '31-60' | '61-90' | '90+';
  label: string;
  tone: 'current' | 'warning' | 'high' | 'critical';
  amount: number;
  count: number;
  share_percent: number;
}

export interface OverdueCustomerRow {
  party_id: number;
  party_name: string;
  invoice_count: number;
  total_due: number;
  overdue_amount: number;
  max_days_overdue: number;
  oldest_invoice_number: string;
  oldest_due_date: string;
  bucket: AgingBucket['key'];
}

export interface AgingSummary {
  as_of_date: string;
  total_outstanding: number;
  total_overdue: number;
  buckets: AgingBucket[];
  overdue_customers: OverdueCustomerRow[];
}

export type GlobalSearchEntityType =
  | 'invoice'
  | 'party'
  | 'product'
  | 'dispatch'
  | 'purchase_order'
  | 'purchase_bill';

export interface GlobalSearchHit {
  type: GlobalSearchEntityType;
  id: number;
  title: string;
  subtitle: string;
  meta?: string;
  status?: string;
  route: string;
  tab?: string;
}

export interface GlobalSearchResponse {
  query: string;
  hits: GlobalSearchHit[];
}

export interface DashboardData {
  period: string;
  companyName: string;
  companyState: string;
  kpis: {
    periodSales: number;
    todaySales: number;
    monthSales: number;
    yearSales: number;
    todayPurchases: number;
    monthPurchases: number;
    customerOutstanding: number;
    supplierPayables: number;
    collectionsReceived: number;
    pendingSalesOrders: number;
    pendingDispatches: number;
    totalStockValue: number;
    totalStockUnits: number;
    lowStockCount: number;
    activeProductionOrders: number;
    overdueFollowups: number;
  };
  monthlyTrend: Array<{
    month: string;
    sales: number;
    purchases: number;
    collections: number;
  }>;
  stockByCategory: Array<{
    product_type: string;
    total_qty: number;
    total_value: number;
  }>;
  pendingDispatchList: SalesInvoice[];
  lowStockProducts: StockBalanceRow[];
  upcomingFollowups: Followup[];
  activeProductionList: ProductionOrder[];
  receivablesAging: AgingSummary;
}
