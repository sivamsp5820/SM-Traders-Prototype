import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Eye, Plus } from 'lucide-react';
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
  const [inspectedParty, setInspectedParty] = useState<Party | null>(null);
  const [partyErrors, setPartyErrors] = useState<ValidationErrors>({});
  const [productErrors, setProductErrors] = useState<ValidationErrors>({});
  const [partyForm, setPartyForm] = useState({
    party_code: '',
    name: '',
    party_type: 'Customer',
    contact_person: '',
    mobile: '',
    email: '',
    address: '',
    city: 'Chennai',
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
    product_type: 'Trading Product',
    hsn_code: '',
    purchase_price: '0',
    selling_price: '0',
    mrp: '0',
    gst_rate: '18',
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
    if (!partyForm.party_code.trim()) {
      errs.party_code = 'Party code is required.';
    }
    setPartyErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      await apiRequest('/parties', {
        method: 'POST',
        body: JSON.stringify({
          ...partyForm,
          gstin: partyForm.gstin.trim().toUpperCase(),
          opening_balance: Number(partyForm.opening_balance || 0),
          credit_limit: Number(partyForm.credit_limit || 0),
          credit_days: Number(partyForm.credit_days || 30),
        }),
      });
      const createdName = partyForm.name;
      setPartyModal(false);
      setPartyErrors({});
      setPartyForm({
        party_code: '',
        name: '',
        party_type: 'Customer',
        contact_person: '',
        mobile: '',
        email: '',
        address: '',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '',
        gstin: '',
        opening_balance: '0',
        balance_type: 'Receivable',
        credit_limit: '250000',
        credit_days: '30',
      });
      toast.success('Party added', `${createdName} saved to Party Master.`);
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
        product_type: 'Trading Product',
        hsn_code: '',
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
                onClick={() => {
                  setPartyErrors({});
                  setPartyModal(true);
                }}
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
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectedParty(p)}
                            aria-label={`Inspect party ${p.name}`}
                            className="p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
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

      {/* New Party Modal */}
      <Modal
        open={partyModal}
        title="Add New Party"
        subtitle="Create a Customer, Supplier, or Dual-Role trading partner with GST and credit terms."
        onClose={() => setPartyModal(false)}
      >
        <form onSubmit={handleCreateParty} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Party Code" id="party-code" required error={partyErrors.party_code}>
              <input
                id="party-code"
                placeholder="CUST-004"
                value={partyForm.party_code}
                onChange={(e) => {
                  setPartyForm({ ...partyForm, party_code: e.target.value });
                  if (partyErrors.party_code) setPartyErrors({ ...partyErrors, party_code: '' });
                }}
                className={inputCls}
              />
            </Field>
            <Field label="Party Type" id="party-type" required>
              <select
                id="party-type"
                value={partyForm.party_type}
                onChange={(e) =>
                  setPartyForm({
                    ...partyForm,
                    party_type: e.target.value,
                    balance_type: e.target.value === 'Supplier' ? 'Payable' : 'Receivable',
                  })
                }
                className={inputCls}
              >
                <option value="Customer">Customer</option>
                <option value="Supplier">Supplier</option>
                <option value="Both">Both</option>
              </select>
            </Field>
            <Field label="GSTIN" id="party-gstin" error={partyErrors.gstin} hint="Optional 15-char GSTIN">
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

          <Field label="Business / Party Name" id="party-name" required error={partyErrors.name}>
            <input
              id="party-name"
              placeholder="e.g. Apex Switchgear Industries"
              value={partyForm.name}
              onChange={(e) => {
                setPartyForm({ ...partyForm, name: e.target.value });
                if (partyErrors.name) setPartyErrors({ ...partyErrors, name: '' });
              }}
              className={inputCls}
            />
          </Field>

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

          <Field label="Billing Address" id="party-addr">
            <input
              id="party-addr"
              value={partyForm.address}
              onChange={(e) => setPartyForm({ ...partyForm, address: e.target.value })}
              className={inputCls}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="City" id="party-city">
              <input
                id="party-city"
                value={partyForm.city}
                onChange={(e) => setPartyForm({ ...partyForm, city: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="State" id="party-state">
              <input
                id="party-state"
                value={partyForm.state}
                onChange={(e) => setPartyForm({ ...partyForm, state: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="PIN Code" id="party-pin">
              <input
                id="party-pin"
                value={partyForm.pincode}
                onChange={(e) => setPartyForm({ ...partyForm, pincode: e.target.value })}
                className={inputCls}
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
                value={partyForm.opening_balance}
                onChange={(e) => setPartyForm({ ...partyForm, opening_balance: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Balance Type" id="party-bal-type">
              <select
                id="party-bal-type"
                value={partyForm.balance_type}
                onChange={(e) => setPartyForm({ ...partyForm, balance_type: e.target.value })}
                className={inputCls}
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
              Save Party
            </button>
          </div>
        </form>
      </Modal>

      {/* New Product Modal */}
      <Modal
        open={productModal}
        title="Add New Product"
        subtitle="Register raw material, finished good, or trading product with pricing, GST, and opening stock."
        onClose={() => setProductModal(false)}
      >
        <form onSubmit={handleCreateProduct} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Product Code / SKU" id="prod-code" required error={productErrors.product_code}>
              <input
                id="prod-code"
                placeholder="TR-RLY-24V"
                value={productForm.product_code}
                onChange={(e) => {
                  setProductForm({ ...productForm, product_code: e.target.value });
                  if (productErrors.product_code) setProductErrors({ ...productErrors, product_code: '' });
                }}
                className={inputCls}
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
                <option value="Finished Good">Finished Good</option>
                <option value="Trading Product">Trading Product</option>
              </select>
            </Field>
            <Field label="HSN Code" id="prod-hsn">
              <input
                id="prod-hsn"
                placeholder="8536"
                value={productForm.hsn_code}
                onChange={(e) => setProductForm({ ...productForm, hsn_code: e.target.value })}
                className={inputCls}
              />
            </Field>
          </div>

          <Field label="Product Name" id="prod-name" required error={productErrors.product_name}>
            <input
              id="prod-name"
              placeholder="e.g. 24V DC Industrial Control Relay"
              value={productForm.product_name}
              onChange={(e) => {
                setProductForm({ ...productForm, product_name: e.target.value });
                if (productErrors.product_name) setProductErrors({ ...productErrors, product_name: '' });
              }}
              className={inputCls}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Category" id="prod-cat" required>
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
            </Field>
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
                value={productForm.gst_rate}
                onChange={(e) => setProductForm({ ...productForm, gst_rate: e.target.value })}
                className={inputCls}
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
            <Field label="Reorder Level" id="prod-reorder">
              <input
                id="prod-reorder"
                type="number"
                min="0"
                value={productForm.reorder_level}
                onChange={(e) => setProductForm({ ...productForm, reorder_level: e.target.value })}
                className={inputCls}
              />
            </Field>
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
