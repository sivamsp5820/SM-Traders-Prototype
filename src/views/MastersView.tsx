import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Edit2, Eye, HelpCircle, Plus } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { computeCreditUtilization } from '../lib/uiTheme';
import { formatINR } from '../shared/erpEngine';
import {
  sortAndFilterRows,
  validatePartyDraft,
  type SortDirection,
  type ValidationErrors,
} from '../shared/erpAnalytics';
import type { LookupItem, Party, Product } from '../shared/types';
import { useToast } from '../components/ToastProvider';
import {
  btnPrimary,
  btnSecondary,
  ErrorBanner,
  Field,
  inputCls,
  MicroProgressBar,
  Modal,
  PageHeader,
  SegmentedTabs,
  SlideOverDrawer,
  SortableTh,
  StatusText,
  TableToolbar,
} from '../components/ui/Primitives';

interface LookupsPayload {
  categories: LookupItem[];
  units: LookupItem[];
  tax_rates: LookupItem[];
  warehouses: LookupItem[];
  transporters: LookupItem[];
  payment_modes: LookupItem[];
  expense_categories: LookupItem[];
}

export function MastersView({
  initialTab = 'parties',
  canWrite,
  onOpenPartyLedger,
}: {
  initialTab?: string;
  canWrite: boolean;
  onOpenPartyLedger: (partyId: number) => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [parties, setParties] = useState<Party[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [lookups, setLookups] = useState<LookupsPayload | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [partySortKey, setPartySortKey] = useState('name');
  const [partySortDir, setPartySortDir] = useState<SortDirection>('asc');
  const [prodSortKey, setProdSortKey] = useState('code');
  const [prodSortDir, setProdSortDir] = useState<SortDirection>('asc');
  const [error, setError] = useState('');

  // Party Modal & Inspector Drawer
  const [partyModal, setPartyModal] = useState(false);
  const [editingPartyId, setEditingPartyId] = useState<number | null>(null);
  const [inspectedParty, setInspectedParty] = useState<Party | null>(null);
  const [partyErrors, setPartyErrors] = useState<ValidationErrors>({});
  const [productErrors, setProductErrors] = useState<ValidationErrors>({});
  const [showQuickCat, setShowQuickCat] = useState(false);
  const [quickCatName, setQuickCatName] = useState('');
  const [partyForm, setPartyForm] = useState({
    party_code: '',
    name: '',
    legal_name: '',
    party_type: 'Customer',
    gst_type: 'Registered',
    tax_preference: 'Taxable',
    region_code: 'VNR',
    contact_person: '',
    mobile: '',
    email: '',
    address: '',
    address_line2: '',
    landmark: '',
    shipping_address: '',
    shipping_same_as_billing: true,
    city: 'Virudhunagar',
    state: 'Tamil Nadu',
    pincode: '',
    gstin: '',
    opening_balance: '0',
    balance_type: 'Receivable',
    credit_limit: '250000',
    credit_days: '30',
  });

  // Product Modal
  const [productModal, setProductModal] = useState(false);
  const [productForm, setProductForm] = useState({
    product_code: '',
    product_name: '',
    category_id: '1',
    unit_id: '1',
    product_type: 'Finished Good',
    hsn_code: '13019013',
    tax_preference: 'Taxable',
    purchase_price: '0',
    selling_price: '0',
    mrp: '0',
    gst_rate: '5',
    reorder_level: '15',
    opening_stock: '0',
    warehouse_id: '1',
  });

  // Lookup quick-add
  const [lookupType, setLookupType] = useState('warehouses');
  const [lookupName, setLookupName] = useState('');
  const [lookupExtra, setLookupExtra] = useState('');

  const loadAll = async () => {
    setError('');
    try {
      const [p, pr, lk] = await Promise.all([
        apiRequest<Party[]>('/parties'),
        apiRequest<Product[]>('/products'),
        apiRequest<LookupsPayload>('/lookups'),
      ]);
      setParties(p);
      setProducts(pr);
      setLookups(lk);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void loadAll();
  }, []);

  const generatePartyCode = (type: string) => {
    const prefix = type === 'Supplier' ? 'SUPP-' : 'CUST-';
    return `${prefix}${String(parties.length + 1).padStart(4, '0')}`;
  };

  const openNewPartyModal = () => {
    setEditingPartyId(null);
    setPartyErrors({});
    setPartyForm({
      party_code: generatePartyCode('Customer'),
      name: '',
      legal_name: '',
      party_type: 'Customer',
      gst_type: 'Registered',
      tax_preference: 'Taxable',
      region_code: 'VNR',
      contact_person: '',
      mobile: '',
      email: '',
      address: '',
      address_line2: '',
      landmark: '',
      shipping_address: '',
      shipping_same_as_billing: true,
      city: 'Virudhunagar',
      state: 'Tamil Nadu',
      pincode: '',
      gstin: '',
      opening_balance: '0',
      balance_type: 'Receivable',
      credit_limit: '250000',
      credit_days: '30',
    });
    setPartyModal(true);
  };

  const openEditPartyModal = (p: Party) => {
    setEditingPartyId(p.id);
    setPartyErrors({});
    setPartyForm({
      party_code: p.party_code,
      name: p.name,
      legal_name: p.legal_name || '',
      party_type: p.party_type,
      gst_type: p.gst_type || (p.gstin ? 'Registered' : 'Unregistered'),
      tax_preference: p.tax_preference || 'Taxable',
      region_code: p.region_code || '',
      contact_person: p.contact_person || '',
      mobile: p.mobile || '',
      email: p.email || '',
      address: p.address || '',
      address_line2: p.address_line2 || '',
      landmark: p.landmark || '',
      shipping_address: p.shipping_address || p.address || '',
      shipping_same_as_billing: p.shipping_same_as_billing === undefined ? true : Boolean(p.shipping_same_as_billing),
      city: p.city || 'Virudhunagar',
      state: p.state || 'Tamil Nadu',
      pincode: p.pincode || '',
      gstin: p.gstin || '',
      opening_balance: String(p.opening_balance ?? 0),
      balance_type: p.balance_type || 'Receivable',
      credit_limit: String(p.credit_limit ?? 0),
      credit_days: String(p.credit_days ?? 30),
    });
    setPartyModal(true);
  };

  const handleCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs = validatePartyDraft({
      name: partyForm.name,
      mobile: partyForm.mobile,
      email: partyForm.email,
      gstin: partyForm.gstin,
      credit_limit: partyForm.credit_limit,
      credit_days: partyForm.credit_days,
    });
    if (!editingPartyId && !partyForm.party_code.trim()) {
      errs.party_code = 'Party code is required.';
    }
    setPartyErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      const payload = {
        ...partyForm,
        gstin: partyForm.gstin.trim().toUpperCase(),
        opening_balance: Number(partyForm.opening_balance || 0),
        credit_limit: Number(partyForm.credit_limit || 0),
        credit_days: Number(partyForm.credit_days || 30),
      };
      if (editingPartyId) {
        await apiRequest(`/parties/${editingPartyId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success('Party updated', `${partyForm.name} changes saved.`);
      } else {
        await apiRequest('/parties', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('Party added', `${partyForm.name} saved to Party Master.`);
      }
      setPartyModal(false);
      setEditingPartyId(null);
      setPartyErrors({});
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not save party', (err as Error).message);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs: ValidationErrors = {};
    if (!productForm.product_code.trim()) errs.product_code = 'Product SKU code is required.';
    if (!productForm.product_name.trim()) errs.product_name = 'Product name is required.';
    if (Number(productForm.purchase_price) < 0) errs.purchase_price = 'Purchase price cannot be negative.';
    if (Number(productForm.selling_price) < 0) errs.selling_price = 'Selling price cannot be negative.';
    setProductErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      await apiRequest('/products', {
        method: 'POST',
        body: JSON.stringify({
          ...productForm,
          category_id: Number(productForm.category_id),
          unit_id: Number(productForm.unit_id),
          purchase_price: Number(productForm.purchase_price || 0),
          selling_price: Number(productForm.selling_price || 0),
          mrp: Number(productForm.mrp || productForm.selling_price || 0),
          gst_rate: Number(productForm.gst_rate || 18),
          reorder_level: Number(productForm.reorder_level || 10),
          opening_stock: Number(productForm.opening_stock || 0),
          warehouse_id: Number(productForm.warehouse_id || 1),
        }),
      });
      const createdSku = productForm.product_code;
      setProductModal(false);
      setProductErrors({});
      setProductForm({
        product_code: '',
        product_name: '',
        category_id: '1',
        unit_id: '1',
        product_type: 'Finished Good',
        hsn_code: '13019013',
        tax_preference: 'Taxable',
        purchase_price: '0',
        selling_price: '0',
        mrp: '0',
        gst_rate: '18',
        reorder_level: '15',
        opening_stock: '0',
        warehouse_id: '1',
      });
      toast.success('Product added', `SKU ${createdSku} registered in Product Master.`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not save product', (err as Error).message);
    }
  };

  const handleAddLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupName.trim()) return;
    setError('');
    try {
      const body: Record<string, unknown> = { name: lookupName.trim() };
      if (lookupType === 'categories' || lookupType === 'units' || lookupType === 'warehouses') {
        body.code = lookupExtra.trim() || lookupName.trim().slice(0, 6).toUpperCase();
        if (lookupType === 'warehouses') body.location = lookupExtra.trim() || 'Chennai';
      } else if (lookupType === 'tax_rates') {
        body.rate = Number(lookupExtra || 18);
      } else if (lookupType === 'transporters') {
        body.contact = lookupExtra.trim();
      } else if (lookupType === 'payment_modes') {
        body.account_code = lookupExtra.trim() || '1020';
      }
      const addedName = lookupName.trim();
      await apiRequest(`/lookups/${lookupType}`, { method: 'POST', body: JSON.stringify(body) });
      setLookupName('');
      setLookupExtra('');
      toast.success('Master record added', `${addedName} added to ${lookupType.replace('_', ' ')}.`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not add master', (err as Error).message);
    }
  };

  const filteredParties = useMemo(() => {
    const typeScoped = parties.filter(
      (p) => typeFilter === 'All' || p.party_type === typeFilter || p.party_type === 'Both'
    );
    return sortAndFilterRows(typeScoped, {
      search,
      searchFields: [(p) => p.name, (p) => p.party_code, (p) => p.mobile, (p) => p.gstin, (p) => p.city],
      sortKey: partySortKey,
      sortDir: partySortDir,
      sortAccessors: {
        code: (p) => p.party_code,
        name: (p) => p.name,
        type: (p) => p.party_type,
        receivable: (p) => p.outstanding_receivable ?? 0,
        payable: (p) => p.outstanding_payable ?? 0,
      },
    });
  }, [parties, typeFilter, search, partySortKey, partySortDir]);

  const filteredProducts = useMemo(() => {
    const typeScoped = products.filter((p) => typeFilter === 'All' || p.product_type === typeFilter);
    return sortAndFilterRows(typeScoped, {
      search,
      searchFields: [(p) => p.product_name, (p) => p.product_code, (p) => p.hsn_code, (p) => p.category_name],
      sortKey: prodSortKey,
      sortDir: prodSortDir,
      sortAccessors: {
        code: (p) => p.product_code,
        name: (p) => p.product_name,
        purchase: (p) => p.purchase_price,
        selling: (p) => p.selling_price,
        gst: (p) => p.gst_rate,
        stock: (p) => p.current_stock ?? 0,
      },
    });
  }, [products, typeFilter, search, prodSortKey, prodSortDir]);

  const togglePartySort = (key: string) => {
    if (partySortKey === key) setPartySortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setPartySortKey(key);
      setPartySortDir('asc');
    }
  };

  const toggleProdSort = (key: string) => {
    if (prodSortKey === key) setProdSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setProdSortKey(key);
      setProdSortDir('asc');
    }
  };

  const handleExportPartiesCsv = () => {
    exportToCsv(
      'parties-master.csv',
      ['Code', 'Name', 'Type', 'City', 'Mobile', 'GSTIN', 'Credit Limit', 'Receivable', 'Payable'],
      filteredParties.map((p) => [
        p.party_code,
        p.name,
        p.party_type,
        `${p.city}, ${p.state}`,
        p.mobile,
        p.gstin || '',
        p.credit_limit,
        p.outstanding_receivable ?? 0,
        p.outstanding_payable ?? 0,
      ])
    );
    toast.success('Parties exported', `${filteredParties.length} party records saved to CSV.`);
  };

  const handleExportProductsCsv = () => {
    exportToCsv(
      'products-master.csv',
      ['SKU', 'Product Name', 'Category', 'Type', 'HSN', 'Purchase Price', 'Selling Price', 'GST %', 'Stock'],
      filteredProducts.map((pr) => [
        pr.product_code,
        pr.product_name,
        pr.category_name || '',
        pr.product_type,
        pr.hsn_code,
        pr.purchase_price,
        pr.selling_price,
        pr.gst_rate,
        pr.current_stock ?? 0,
      ])
    );
    toast.success('Products exported', `${filteredProducts.length} SKU records saved to CSV.`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Master Management"
        subtitle="Manage customers, suppliers, product price catalogue, warehouses, tax rates, and transporters."
        actions={
          <>
            {tab === 'parties' && canWrite && (
              <button
                type="button"
                onClick={openNewPartyModal}
                className={btnPrimary}
              >
                <Plus className="w-4 h-4" />
                New Party
              </button>
            )}
            {tab === 'products' && canWrite && (
              <button
                type="button"
                onClick={() => {
                  setProductErrors({});
                  setProductModal(true);
                }}
                className={btnPrimary}
              >
                <Plus className="w-4 h-4" />
                New Product
              </button>
            )}
          </>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <SegmentedTabs
        tabs={[
          { id: 'parties', label: 'Parties', count: parties.length },
          { id: 'products', label: 'Products & Pricing', count: products.length },
          { id: 'other', label: 'Warehouses, Tax & Masters' },
        ]}
        active={tab}
        onChange={(t) => {
          setTab(t);
          setTypeFilter('All');
          setSearch('');
        }}
      />

      {tab === 'parties' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search name, code, mobile, GSTIN, city…"
            statusFilter={typeFilter}
            onStatusFilterChange={setTypeFilter}
            statusOptions={['Customer', 'Supplier']}
            resultCount={filteredParties.length}
            totalCount={parties.length}
            onExportCsv={handleExportPartiesCsv}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh label="Code" sortKey="code" activeSortKey={partySortKey} sortDir={partySortDir} onSort={togglePartySort} />
                  <SortableTh label="Party Name & Location" sortKey="name" activeSortKey={partySortKey} sortDir={partySortDir} onSort={togglePartySort} />
                  <SortableTh label="Type" sortKey="type" activeSortKey={partySortKey} sortDir={partySortDir} onSort={togglePartySort} />
                  <th className="py-2.5 px-4 text-left font-semibold">Contact & GSTIN</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Credit Utilization</th>
                  <SortableTh label="Receivable" sortKey="receivable" activeSortKey={partySortKey} sortDir={partySortDir} onSort={togglePartySort} align="right" />
                  <SortableTh label="Payable" sortKey="payable" activeSortKey={partySortKey} sortDir={partySortDir} onSort={togglePartySort} align="right" />
                  <th className="py-2.5 px-4 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {filteredParties.map((p) => {
                  const creditMetric = computeCreditUtilization(
                    p.outstanding_receivable ?? 0,
                    p.credit_limit ?? 0,
                  );
                  const isCustomer = p.party_type === 'Customer' || p.party_type === 'Both';
                  return (
                    <tr key={p.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => setInspectedParty(p)}
                          className="num text-xs font-semibold erp-accent-text hover:underline cursor-pointer"
                        >
                          {p.party_code}
                        </button>
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="text-xs font-semibold text-[var(--erp-ink)]">{p.name}</p>
                        <p className="text-xs text-[var(--erp-ink-muted)]">
                          {p.city}, {p.state} · Credit {p.credit_days}d
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)]">{p.party_type}</td>
                      <td className="py-2.5 px-4">
                        <p className="text-xs text-[var(--erp-ink)]">
                          {p.contact_person} · <span className="num">{p.mobile}</span>
                        </p>
                        <p className="text-xs text-[var(--erp-ink-muted)] num">{p.gstin || 'Unregistered'}</p>
                      </td>
                      <td className="py-2.5 px-4">
                        {isCustomer && (p.credit_limit ?? 0) > 0 ? (
                          <MicroProgressBar
                            metric={creditMetric}
                            detail={`Limit ${formatINR(p.credit_limit)}`}
                            widthClass="w-28"
                          />
                        ) : (
                          <span className="text-xs text-[var(--erp-ink-muted)]">Supplier terms</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                        {formatINR(p.outstanding_receivable ?? 0)}
                      </td>
                      <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink-secondary)]">
                        {formatINR(p.outstanding_payable ?? 0)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectedParty(p)}
                            title="Inspect party details"
                            aria-label={`Inspect party ${p.name}`}
                            className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => openEditPartyModal(p)}
                              title="Edit party"
                              aria-label={`Edit party ${p.name}`}
                              className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenPartyLedger(p.id)}
                            className="text-xs font-semibold erp-accent-text hover:underline cursor-pointer whitespace-nowrap"
                          >
                            View Ledger
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'products' && (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search SKU, product name, HSN, category…"
            statusFilter={typeFilter}
            onStatusFilterChange={setTypeFilter}
            statusOptions={['Raw Material', 'Finished Good', 'Trading Product']}
            resultCount={filteredProducts.length}
            totalCount={products.length}
            onExportCsv={handleExportProductsCsv}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <SortableTh label="SKU" sortKey="code" activeSortKey={prodSortKey} sortDir={prodSortDir} onSort={toggleProdSort} />
                  <SortableTh label="Product & Category" sortKey="name" activeSortKey={prodSortKey} sortDir={prodSortDir} onSort={toggleProdSort} />
                  <th className="py-2.5 px-4 text-left font-semibold">Type / HSN</th>
                  <SortableTh label="Purchase" sortKey="purchase" activeSortKey={prodSortKey} sortDir={prodSortDir} onSort={toggleProdSort} align="right" />
                  <SortableTh label="Selling" sortKey="selling" activeSortKey={prodSortKey} sortDir={prodSortDir} onSort={toggleProdSort} align="right" />
                  <SortableTh label="GST %" sortKey="gst" activeSortKey={prodSortKey} sortDir={prodSortDir} onSort={toggleProdSort} align="right" />
                  <SortableTh label="Stock" sortKey="stock" activeSortKey={prodSortKey} sortDir={prodSortDir} onSort={toggleProdSort} align="right" />
                  <th className="py-2.5 px-4 text-left font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {filteredProducts.map((pr) => {
                  const low = (pr.current_stock ?? 0) <= pr.reorder_level;
                  return (
                    <tr key={pr.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                      <td className="py-2.5 px-4 num text-xs font-semibold text-[var(--erp-ink)]">{pr.product_code}</td>
                      <td className="py-2.5 px-4">
                        <p className="text-xs font-semibold text-[var(--erp-ink)]">{pr.product_name}</p>
                        <p className="text-xs text-[var(--erp-ink-muted)]">
                          {pr.category_name} · Unit: {pr.unit_name}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)]">
                        <span>{pr.product_type}</span>
                        <span className="text-[var(--erp-ink-muted)]"> · </span>
                        <span className="num text-[var(--erp-ink-muted)]">HSN {pr.hsn_code}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right num text-xs text-[var(--erp-ink-secondary)]">
                        {formatINR(pr.purchase_price)}
                      </td>
                      <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                        {formatINR(pr.selling_price)}
                      </td>
                      <td className="py-2.5 px-4 text-right num text-xs text-[var(--erp-ink-muted)]">{pr.gst_rate}%</td>
                      <td className="py-2.5 px-4 text-right num text-xs font-semibold text-[var(--erp-ink)]">
                        {pr.current_stock ?? 0} {pr.unit_name}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusText status={low ? 'Low Stock' : 'Active'} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'other' && lookups && (
        <div className="space-y-5">
          {canWrite && (
            <form
              onSubmit={handleAddLookup}
              className="erp-surface border p-4 flex flex-wrap items-end gap-3"
            >
              <Field label="Master Type" id="lookup-type">
                <select
                  id="lookup-type"
                  value={lookupType}
                  onChange={(e) => setLookupType(e.target.value)}
                  className={inputCls}
                >
                  <option value="warehouses">Warehouse / Godown</option>
                  <option value="categories">Product Category</option>
                  <option value="units">Unit of Measurement</option>
                  <option value="tax_rates">GST / Tax Rate</option>
                  <option value="transporters">Transporter</option>
                  <option value="payment_modes">Payment Mode</option>
                  <option value="expense_categories">Expense Category</option>
                </select>
              </Field>
              <Field label="Name" id="lookup-name" required>
                <input
                  id="lookup-name"
                  required
                  value={lookupName}
                  onChange={(e) => setLookupName(e.target.value)}
                  placeholder="Enter master name"
                  className={inputCls}
                />
              </Field>
              <Field
                label={
                  lookupType === 'tax_rates'
                    ? 'Rate (%)'
                    : lookupType === 'transporters'
                    ? 'Contact Phone'
                    : 'Code / Location'
                }
                id="lookup-extra"
              >
                <input
                  id="lookup-extra"
                  value={lookupExtra}
                  onChange={(e) => setLookupExtra(e.target.value)}
                  placeholder={lookupType === 'tax_rates' ? '18' : 'Optional detail'}
                  className={inputCls}
                />
              </Field>
              <button type="submit" className={btnPrimary}>
                Add Master
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { title: 'Warehouses / Godowns', rows: lookups.warehouses.map((w) => `${w.code} · ${w.name} (${w.location})`) },
              { title: 'Product Categories', rows: lookups.categories.map((c) => `${c.code} · ${c.name}`) },
              { title: 'Units of Measurement', rows: lookups.units.map((u) => `${u.code} · ${u.name}`) },
              { title: 'GST / Tax Rates', rows: lookups.tax_rates.map((t) => `${t.name} (${t.rate}%)`) },
              { title: 'Transporters', rows: lookups.transporters.map((t) => `${t.name} · ${t.contact}`) },
              { title: 'Payment Modes', rows: lookups.payment_modes.map((m) => m.name) },
            ].map((group) => (
              <div key={group.title} className="erp-surface border p-4">
                <h3 className="text-sm font-bold text-[var(--erp-ink)] pb-2 border-b erp-border">{group.title}</h3>
                <ul className="mt-2.5 space-y-1.5 text-xs text-[var(--erp-ink-secondary)]">
                  {group.rows.map((r) => (
                    <li key={r} className="py-0.5">
                      {r}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* New / Edit Party Modal */}
      <Modal
        open={partyModal}
        title={editingPartyId ? 'Edit Party Details' : 'Add New Party'}
        subtitle="Configure Customer or Supplier with GST classification, region code, billing/shipping addresses, and credit terms."
        onClose={() => setPartyModal(false)}
      >
        <form onSubmit={handleCreateParty} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Field label="Party Code" id="party-code" required error={partyErrors.party_code}>
              <input
                id="party-code"
                disabled={Boolean(editingPartyId)}
                placeholder="CUST-0001"
                value={partyForm.party_code}
                onChange={(e) => {
                  setPartyForm({ ...partyForm, party_code: e.target.value.toUpperCase() });
                  if (partyErrors.party_code) setPartyErrors({ ...partyErrors, party_code: '' });
                }}
                className={`${inputCls} num uppercase disabled:opacity-60`}
              />
            </Field>
            <Field label="Party Type" id="party-type" required>
              <select
                id="party-type"
                value={partyForm.party_type}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setPartyForm((prev) => ({
                    ...prev,
                    party_type: nextType,
                    party_code: editingPartyId ? prev.party_code : generatePartyCode(nextType),
                    balance_type: nextType === 'Supplier' ? 'Payable' : 'Receivable',
                  }));
                }}
                className={inputCls}
              >
                <option value="Customer">Customer</option>
                <option value="Supplier">Supplier</option>
                <option value="Both">Both</option>
              </select>
            </Field>
            <Field label="Region Code" id="party-region" hint="e.g. VNR, K, C, T, G">
              <input
                id="party-region"
                list="region-code-list"
                placeholder="VNR"
                value={partyForm.region_code}
                onChange={(e) => setPartyForm({ ...partyForm, region_code: e.target.value.toUpperCase() })}
                className={`${inputCls} uppercase`}
              />
              <datalist id="region-code-list">
                {Array.from(new Set(['VNR', 'MDU', 'CHN', 'CBE', 'TRY', 'SLM', 'K', 'C', 'T', 'G', 'B', 'A', ...parties.map((p) => p.region_code || '').filter(Boolean)])).map((rc) => (
                  <option key={rc} value={rc} />
                ))}
              </datalist>
            </Field>
            <Field label="GSTIN" id="party-gstin" error={partyErrors.gstin} hint="15-char GSTIN">
              <input
                id="party-gstin"
                placeholder="33AAAAA0000A1Z5"
                value={partyForm.gstin}
                onChange={(e) => {
                  setPartyForm({ ...partyForm, gstin: e.target.value.toUpperCase() });
                  if (partyErrors.gstin) setPartyErrors({ ...partyErrors, gstin: '' });
                }}
                className={`${inputCls} num uppercase`}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Business / Trade Name" id="party-name" required error={partyErrors.name}>
              <input
                id="party-name"
                placeholder="e.g. SKM Maligai Store"
                value={partyForm.name}
                onChange={(e) => {
                  setPartyForm({ ...partyForm, name: e.target.value });
                  if (partyErrors.name) setPartyErrors({ ...partyErrors, name: '' });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Legal Name (as per GST)" id="party-legal-name">
              <input
                id="party-legal-name"
                placeholder="Optional legal entity name"
                value={partyForm.legal_name}
                onChange={(e) => setPartyForm({ ...partyForm, legal_name: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <Field label="GST Type" id="party-gst-type">
              <select
                id="party-gst-type"
                value={partyForm.gst_type}
                onChange={(e) => setPartyForm({ ...partyForm, gst_type: e.target.value })}
                className={inputCls}
              >
                <option value="Registered">Registered</option>
                <option value="Unregistered">Unregistered</option>
                <option value="Composition">Composition</option>
              </select>
            </Field>
            <Field label="Tax Preference" id="party-tax-pref">
              <select
                id="party-tax-pref"
                value={partyForm.tax_preference}
                onChange={(e) => setPartyForm({ ...partyForm, tax_preference: e.target.value })}
                className={inputCls}
              >
                <option value="Taxable">Taxable</option>
                <option value="Exempt">Exempt</option>
              </select>
            </Field>
            <div className="pb-1">
              <span
                className={`inline-flex items-center px-2.5 py-1.5 rounded text-xs font-semibold border ${
                  (partyForm.state || '').trim().toLowerCase() === 'tamil nadu'
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                }`}
              >
                {(partyForm.state || '').trim().toLowerCase() === 'tamil nadu'
                  ? 'Intra-State: CGST + SGST'
                  : 'Inter-State: IGST'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Contact Person" id="party-contact">
              <input
                id="party-contact"
                value={partyForm.contact_person}
                onChange={(e) => setPartyForm({ ...partyForm, contact_person: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Mobile Number" id="party-mobile" required error={partyErrors.mobile}>
              <input
                id="party-mobile"
                placeholder="9840123456"
                value={partyForm.mobile}
                onChange={(e) => {
                  setPartyForm({ ...partyForm, mobile: e.target.value });
                  if (partyErrors.mobile) setPartyErrors({ ...partyErrors, mobile: '' });
                }}
                className={`${inputCls} num`}
              />
            </Field>
            <Field label="Email" id="party-email" error={partyErrors.email}>
              <input
                id="party-email"
                type="email"
                value={partyForm.email}
                onChange={(e) => {
                  setPartyForm({ ...partyForm, email: e.target.value });
                  if (partyErrors.email) setPartyErrors({ ...partyErrors, email: '' });
                }}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Address Line 1 (Billing)" id="party-addr">
              <input
                id="party-addr"
                placeholder="Door No, Street Name"
                value={partyForm.address}
                onChange={(e) => {
                  const val = e.target.value;
                  setPartyForm((prev) => ({
                    ...prev,
                    address: val,
                    shipping_address: prev.shipping_same_as_billing ? val : prev.shipping_address,
                  }));
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Address Line 2" id="party-addr2">
              <input
                id="party-addr2"
                placeholder="Area / Locality"
                value={partyForm.address_line2}
                onChange={(e) => setPartyForm({ ...partyForm, address_line2: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Landmark" id="party-landmark">
              <input
                id="party-landmark"
                placeholder="Near Bus Stand / Temple"
                value={partyForm.landmark}
                onChange={(e) => setPartyForm({ ...partyForm, landmark: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="space-y-1.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--erp-ink-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={partyForm.shipping_same_as_billing}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setPartyForm((prev) => ({
                    ...prev,
                    shipping_same_as_billing: checked,
                    shipping_address: checked ? prev.address : prev.shipping_address,
                  }));
                }}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              Shipping address same as billing address
            </label>
            <Field label="Shipping Address" id="party-ship-addr">
              <input
                id="party-ship-addr"
                disabled={partyForm.shipping_same_as_billing}
                value={partyForm.shipping_same_as_billing ? partyForm.address : partyForm.shipping_address}
                onChange={(e) => setPartyForm({ ...partyForm, shipping_address: e.target.value })}
                placeholder="Enter delivery / shipping address"
                className={`${inputCls} disabled:opacity-60 disabled:cursor-not-allowed`}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="City" id="party-city">
              <input
                id="party-city"
                list="tn-city-list"
                value={partyForm.city}
                onChange={(e) => setPartyForm({ ...partyForm, city: e.target.value })}
                className={inputCls}
              />
              <datalist id="tn-city-list">
                {['Virudhunagar', 'Madurai', 'Chennai', 'Coimbatore', 'Trichy', 'Salem', 'Tirunelveli', 'Peravoorani', 'Pattukottai', 'Cuddalore', 'Theni', 'Gingee', 'Kollam', 'Trivandrum', 'Bengaluru'].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="State" id="party-state">
              <input
                id="party-state"
                list="indian-state-list"
                value={partyForm.state}
                onChange={(e) => setPartyForm({ ...partyForm, state: e.target.value })}
                className={inputCls}
              />
              <datalist id="indian-state-list">
                {['Tamil Nadu', 'Kerala', 'Karnataka', 'Andhra Pradesh', 'Telangana', 'Puducherry', 'Maharashtra', 'Gujarat', 'Delhi'].map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            <Field label="PIN Code" id="party-pin">
              <input
                id="party-pin"
                placeholder="626003"
                value={partyForm.pincode}
                onChange={(e) => setPartyForm({ ...partyForm, pincode: e.target.value })}
                className={`${inputCls} num`}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Opening Balance (₹)" id="party-open">
              <input
                id="party-open"
                type="number"
                min="0"
                step="0.01"
                disabled={Boolean(editingPartyId)}
                value={partyForm.opening_balance}
                onChange={(e) => setPartyForm({ ...partyForm, opening_balance: e.target.value })}
                className={`${inputCls} disabled:opacity-60`}
              />
            </Field>
            <Field label="Balance Type" id="party-bal-type">
              <select
                id="party-bal-type"
                disabled={Boolean(editingPartyId)}
                value={partyForm.balance_type}
                onChange={(e) => setPartyForm({ ...partyForm, balance_type: e.target.value })}
                className={`${inputCls} disabled:opacity-60`}
              >
                <option value="Receivable">Receivable</option>
                <option value="Payable">Payable</option>
              </select>
            </Field>
            <Field label="Credit Days" id="party-days">
              <input
                id="party-days"
                type="number"
                min="0"
                value={partyForm.credit_days}
                onChange={(e) => setPartyForm({ ...partyForm, credit_days: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
            <button type="button" onClick={() => setPartyModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              {editingPartyId ? 'Update Party' : 'Save Party'}
            </button>
          </div>
        </form>
      </Modal>

      {/* New Product Modal */}
      <Modal
        open={productModal}
        title="Add New Product"
        subtitle="Register raw material, packaging, semi-finished, or finished asafoetida product with HSN, tax preference, and opening stock."
        onClose={() => setProductModal(false)}
      >
        <form onSubmit={handleCreateProduct} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Field label="Product Code / SKU" id="prod-code" required error={productErrors.product_code}>
              <input
                id="prod-code"
                placeholder="FG-KAY-10G"
                value={productForm.product_code}
                onChange={(e) => {
                  setProductForm({ ...productForm, product_code: e.target.value.toUpperCase() });
                  if (productErrors.product_code) setProductErrors({ ...productErrors, product_code: '' });
                }}
                className={`${inputCls} num uppercase`}
              />
            </Field>
            <Field label="Product Type" id="prod-type" required>
              <select
                id="prod-type"
                value={productForm.product_type}
                onChange={(e) => setProductForm({ ...productForm, product_type: e.target.value })}
                className={inputCls}
              >
                <option value="Raw Material">Raw Material</option>
                <option value="Packaging Material">Packaging Material</option>
                <option value="Semi-Finished">Semi-Finished</option>
                <option value="Finished Good">Finished Good</option>
                <option value="Trading Product">Trading Product</option>
              </select>
            </Field>
            <Field label="HSN Code" id="prod-hsn" hint="13019013 (Hing 5%)">
              <input
                id="prod-hsn"
                list="hsn-suggest-list"
                placeholder="13019013"
                value={productForm.hsn_code}
                onChange={(e) => {
                  const hsn = e.target.value.trim();
                  const hsnRates: Record<string, string> = {
                    '13019013': '5',
                    '13019020': '5',
                    '3923': '18',
                    '4821': '18',
                    '4819': '18',
                    '1101': '0',
                  };
                  setProductForm((prev) => ({
                    ...prev,
                    hsn_code: hsn,
                    gst_rate: prev.tax_preference === 'Exempt' ? '0' : (hsnRates[hsn] ?? prev.gst_rate),
                  }));
                }}
                className={`${inputCls} num`}
              />
              <datalist id="hsn-suggest-list">
                <option value="13019013">13019013 - Asafoetida / Kayapodi (5% GST)</option>
                <option value="13019020">13019020 - Gum / Edible Resin (5% GST)</option>
                <option value="3923">3923 - Plastic Containers & Jars (18% GST)</option>
                <option value="4821">4821 - Printed Labels & Stickers (18% GST)</option>
                <option value="4819">4819 - Corrugated Boxes (18% GST)</option>
                <option value="1101">1101 - Maida / Flour (0% Exempt)</option>
              </datalist>
            </Field>
            <Field label="Tax Preference" id="prod-tax-pref">
              <select
                id="prod-tax-pref"
                value={productForm.tax_preference}
                onChange={(e) => {
                  const pref = e.target.value;
                  setProductForm((prev) => ({
                    ...prev,
                    tax_preference: pref,
                    gst_rate: pref === 'Exempt' ? '0' : prev.gst_rate === '0' ? '5' : prev.gst_rate,
                  }));
                }}
                className={inputCls}
              >
                <option value="Taxable">Taxable</option>
                <option value="Exempt">Exempt (0%)</option>
              </select>
            </Field>
          </div>

          <Field label="Product Name" id="prod-name" required error={productErrors.product_name}>
            <input
              id="prod-name"
              placeholder="e.g. SM 10gm Kayapodi / Asafoetida Powder"
              value={productForm.product_name}
              onChange={(e) => {
                setProductForm({ ...productForm, product_name: e.target.value });
                if (productErrors.product_name) setProductErrors({ ...productErrors, product_name: '' });
              }}
              className={inputCls}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="prod-cat" className="text-xs font-semibold text-[var(--erp-ink-secondary)] inline-flex items-center gap-1">
                  Category <span className="text-rose-500">*</span>
                  <span title="Group items into Raw Materials, Packaging, Semi-Finished, or Finished Goods for stock reports." className="text-[var(--erp-ink-muted)] cursor-help">
                    <HelpCircle className="w-3.5 h-3.5" />
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowQuickCat((v) => !v)}
                  className="text-[11px] font-semibold erp-accent-text hover:underline cursor-pointer"
                >
                  {showQuickCat ? 'Close' : '+ Add Category'}
                </button>
              </div>
              {showQuickCat && (
                <div className="flex gap-1.5 mb-1.5">
                  <input
                    value={quickCatName}
                    onChange={(e) => setQuickCatName(e.target.value)}
                    placeholder="New category name"
                    className={`${inputCls} text-xs py-1`}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!quickCatName.trim()) return;
                      try {
                        const res = await apiRequest<{ id: number }>('/lookups/categories', {
                          method: 'POST',
                          body: JSON.stringify({ name: quickCatName.trim(), code: quickCatName.trim().slice(0, 6).toUpperCase() }),
                        });
                        setQuickCatName('');
                        setShowQuickCat(false);
                        await loadAll();
                        setProductForm((prev) => ({ ...prev, category_id: String(res.id) }));
                        toast.success('Category added');
                      } catch (err) {
                        toast.error('Failed to add category', (err as Error).message);
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-teal-700 text-white text-xs font-semibold"
                  >
                    Add
                  </button>
                </div>
              )}
              <select
                id="prod-cat"
                value={productForm.category_id}
                onChange={(e) => setProductForm({ ...productForm, category_id: e.target.value })}
                className={inputCls}
              >
                {lookups?.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <Field label="Unit" id="prod-unit" required>
              <select
                id="prod-unit"
                value={productForm.unit_id}
                onChange={(e) => setProductForm({ ...productForm, unit_id: e.target.value })}
                className={inputCls}
              >
                {lookups?.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="GST Rate (%)" id="prod-gst">
              <select
                id="prod-gst"
                disabled={productForm.tax_preference === 'Exempt'}
                value={productForm.tax_preference === 'Exempt' ? '0' : productForm.gst_rate}
                onChange={(e) => setProductForm({ ...productForm, gst_rate: e.target.value })}
                className={`${inputCls} disabled:opacity-60`}
              >
                {(lookups?.tax_rates ?? []).map((t) => (
                  <option key={t.id} value={t.rate}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Purchase Price (₹)" id="prod-buy" required>
              <input
                id="prod-buy"
                type="number"
                min="0"
                step="0.01"
                value={productForm.purchase_price}
                onChange={(e) => setProductForm({ ...productForm, purchase_price: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Selling Price (₹)" id="prod-sell" required>
              <input
                id="prod-sell"
                type="number"
                min="0"
                step="0.01"
                value={productForm.selling_price}
                onChange={(e) => setProductForm({ ...productForm, selling_price: e.target.value })}
                className={inputCls}
              />
            </Field>
            <div>
              <label htmlFor="prod-reorder" className="text-xs font-semibold text-[var(--erp-ink-secondary)] inline-flex items-center gap-1 mb-1">
                Re-order Level
                <span title="Minimum stock threshold before a Low Stock alert appears on the Dashboard and Inventory screen." className="text-[var(--erp-ink-muted)] cursor-help">
                  <HelpCircle className="w-3.5 h-3.5" />
                </span>
              </label>
              <input
                id="prod-reorder"
                type="number"
                min="0"
                value={productForm.reorder_level}
                onChange={(e) => setProductForm({ ...productForm, reorder_level: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Opening Stock Qty" id="prod-open-qty">
              <input
                id="prod-open-qty"
                type="number"
                min="0"
                step="0.01"
                value={productForm.opening_stock}
                onChange={(e) => setProductForm({ ...productForm, opening_stock: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Opening Warehouse" id="prod-open-wh">
              <select
                id="prod-open-wh"
                value={productForm.warehouse_id}
                onChange={(e) => setProductForm({ ...productForm, warehouse_id: e.target.value })}
                className={inputCls}
              >
                {lookups?.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setProductModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Product
            </button>
          </div>
        </form>
      </Modal>

      {/* Slide-Over Party Detail Drawer */}
      <SlideOverDrawer
        open={inspectedParty !== null}
        kicker={inspectedParty ? `${inspectedParty.party_code} · ${inspectedParty.party_type}` : undefined}
        title={inspectedParty?.name || 'Party Profile'}
        subtitle={
          inspectedParty
            ? `${inspectedParty.city}, ${inspectedParty.state} · Credit Terms ${inspectedParty.credit_days} days`
            : undefined
        }
        onClose={() => setInspectedParty(null)}
        footer={
          inspectedParty ? (
            <button
              type="button"
              onClick={() => {
                const pid = inspectedParty.id;
                setInspectedParty(null);
                onOpenPartyLedger(pid);
              }}
              className={btnPrimary}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Open Full Party Ledger
            </button>
          ) : null
        }
      >
        {inspectedParty && (() => {
          const creditMetric = computeCreditUtilization(
            inspectedParty.outstanding_receivable ?? 0,
            inspectedParty.credit_limit ?? 0,
          );
          return (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-4 rounded-md border erp-border erp-surface-subtle">
                  <p className="text-[11px] font-semibold text-[var(--erp-ink-muted)]">Outstanding Receivable</p>
                  <p className="mt-1 text-xl font-bold num text-[var(--erp-ink)]">
                    {formatINR(inspectedParty.outstanding_receivable ?? 0)}
                  </p>
                </div>
                <div className="p-4 rounded-md border erp-border erp-surface-subtle">
                  <p className="text-[11px] font-semibold text-[var(--erp-ink-muted)]">Outstanding Payable</p>
                  <p className="mt-1 text-xl font-bold num text-[var(--erp-ink)]">
                    {formatINR(inspectedParty.outstanding_payable ?? 0)}
                  </p>
                </div>
              </div>

              {(inspectedParty.credit_limit ?? 0) > 0 && (
                <div className="p-4 rounded-md border erp-border erp-surface-subtle space-y-2">
                  <MicroProgressBar
                    metric={creditMetric}
                    detail={`Credit Limit Utilization (${formatINR(inspectedParty.credit_limit)} cap)`}
                    widthClass="w-full"
                  />
                  <p className="text-[11px] text-[var(--erp-ink-muted)] num">
                    Available headroom:{' '}
                    {formatINR(Math.max(0, inspectedParty.credit_limit - (inspectedParty.outstanding_receivable ?? 0)))}
                  </p>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-3 p-4 rounded-md border erp-border text-xs">
                <div>
                  <dt className="text-[var(--erp-ink-muted)]">Contact Person</dt>
                  <dd className="mt-0.5 font-semibold text-[var(--erp-ink)]">
                    {inspectedParty.contact_person || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--erp-ink-muted)]">Mobile</dt>
                  <dd className="mt-0.5 font-semibold num text-[var(--erp-ink)]">
                    {inspectedParty.mobile || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--erp-ink-muted)]">Email</dt>
                  <dd className="mt-0.5 font-medium text-[var(--erp-ink)]">
                    {inspectedParty.email || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--erp-ink-muted)]">GSTIN</dt>
                  <dd className="mt-0.5 font-semibold num text-[var(--erp-ink)]">
                    {inspectedParty.gstin || 'Unregistered'}
                  </dd>
                </div>
                <div className="col-span-2 pt-2 border-t erp-border">
                  <dt className="text-[var(--erp-ink-muted)]">Billing Address</dt>
                  <dd className="mt-0.5 text-[var(--erp-ink)]">
                    {inspectedParty.address || `${inspectedParty.city}, ${inspectedParty.state}`}
                    {inspectedParty.pincode ? ` - ${inspectedParty.pincode}` : ''}
                  </dd>
                </div>
              </dl>
            </>
          );
        })()}
      </SlideOverDrawer>
    </div>
  );
}
