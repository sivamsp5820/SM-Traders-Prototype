import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Boxes,
  ChevronDown,
  Database,
  Factory,
  FileText,
  IndianRupee,
  Keyboard,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Search,
  Settings,
  ShoppingCart,
  Truck,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { apiRequest, setAuthToken } from './lib/api';
import {
  ACCORDION_TRANSITION,
  DRAWER_PANEL_TRANSITION,
  OVERLAY_BACKDROP_TRANSITION,
  SPRING_TAB,
  VIEW_TRANSITION,
} from './lib/motionTokens';
import {
  DARK_STORAGE_KEY,
  DEFAULT_ROW_DENSITY,
  DEFAULT_UI_THEME,
  DENSITY_STORAGE_KEY,
  getThemeDefinition,
  isValidRowDensity,
  isValidUiTheme,
  resolveEffectiveDarkMode,
  THEME_STORAGE_KEY,
  type RowDensity,
  type UiThemeId,
} from './lib/uiTheme';
import type {
  GlobalSearchEntityType,
  GlobalSearchHit,
  PermissionKey,
  RoleName,
  UserSession,
} from './shared/types';
import { AppearancePopover } from './components/AppearancePopover';
import { FirstTimeSetup } from './components/FirstTimeSetup';
import { PrintModal, type PrintCompanyProfile, type PrintDocumentPayload } from './components/PrintModal';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutsModal } from './components/ShortcutsModal';
import { ToastProvider, useToast } from './components/ToastProvider';
import { DashboardView } from './views/DashboardView';
import { MastersView } from './views/MastersView';
import { SalesView } from './views/SalesView';
import { PurchaseView } from './views/PurchaseView';
import { ManufacturingView } from './views/ManufacturingView';
import { InventoryView } from './views/InventoryView';
import { DispatchView } from './views/DispatchView';
import { CollectionsView } from './views/CollectionsView';
import { FollowupsView } from './views/FollowupsView';
import { AccountsView } from './views/AccountsView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';

export interface FocusRecordTarget {
  type: GlobalSearchEntityType;
  id: number;
  ts: number;
}

export interface QuickActionTrigger {
  type: 'new-invoice' | 'new-receipt' | 'new-followup';
  partyId?: number;
  refNumber?: string;
  ts: number;
}

interface NavGroup {
  id: string;
  label: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
  defaultSub?: string;
  children?: Array<{ id: string; label: string }>;
}

const NAV_GROUPS: NavGroup[] = [
  { id: 'dashboard', label: 'Dashboard', section: 'Overview', icon: LayoutDashboard },
  {
    id: 'sales',
    label: 'Sales',
    section: 'Commercial',
    icon: FileText,
    defaultSub: 'orders',
    children: [
      { id: 'orders', label: 'Sales Orders' },
      { id: 'invoices', label: 'Sales Invoices' },
    ],
  },
  {
    id: 'dispatch',
    label: 'Dispatch',
    section: 'Commercial',
    icon: Truck,
    defaultSub: 'pending',
    children: [
      { id: 'pending', label: 'Pending Dispatch' },
      { id: 'register', label: 'Dispatch Register' },
    ],
  },
  {
    id: 'collections',
    label: 'Collections',
    section: 'Commercial',
    icon: IndianRupee,
    defaultSub: 'receipts',
    children: [
      { id: 'receipts', label: 'Customer Receipts' },
      { id: 'payments', label: 'Supplier Payments' },
    ],
  },
  {
    id: 'followups',
    label: 'Follow-ups',
    section: 'Commercial',
    icon: PhoneCall,
    defaultSub: 'all',
    children: [
      { id: 'today', label: "Today's Follow-ups" },
      { id: 'overdue', label: 'Overdue' },
      { id: 'all', label: 'All Follow-ups' },
      { id: 'complaints', label: 'Complaints' },
    ],
  },
  {
    id: 'purchase',
    label: 'Purchase',
    section: 'Supply & Plant',
    icon: ShoppingCart,
    defaultSub: 'orders',
    children: [
      { id: 'orders', label: 'Purchase Orders' },
      { id: 'grn', label: 'Goods Receipts' },
      { id: 'bills', label: 'Purchase Bills' },
      { id: 'returns', label: 'Purchase Returns' },
    ],
  },
  {
    id: 'manufacturing',
    label: 'Manufacturing',
    section: 'Supply & Plant',
    icon: Factory,
    defaultSub: 'orders',
    children: [
      { id: 'orders', label: 'Production Orders' },
      { id: 'boms', label: 'Bill of Materials' },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    section: 'Supply & Plant',
    icon: Boxes,
    defaultSub: 'overview',
    children: [
      { id: 'overview', label: 'Stock Overview' },
      { id: 'ledger', label: 'Stock Ledger' },
    ],
  },
  {
    id: 'masters',
    label: 'Masters',
    section: 'Supply & Plant',
    icon: Database,
    defaultSub: 'parties',
    children: [
      { id: 'parties', label: 'Parties' },
      { id: 'products', label: 'Products & Pricing' },
      { id: 'other', label: 'Warehouses & Tax' },
    ],
  },
  {
    id: 'accounts',
    label: 'Accounts',
    section: 'Finance & Admin',
    icon: BookOpen,
    defaultSub: 'party-ledger',
    children: [
      { id: 'party-ledger', label: 'Party Ledger' },
      { id: 'general-ledger', label: 'General Ledger' },
      { id: 'cash-bank', label: 'Cash & Bank' },
      { id: 'vouchers', label: 'Vouchers' },
      { id: 'statements', label: 'Trial Balance & P&L' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    section: 'Finance & Admin',
    icon: BarChart3,
    defaultSub: 'book-debit',
    children: [
      { id: 'book-debit', label: 'Book Debit & Aging' },
      { id: 'stock-statement', label: 'Stock Statement' },
      { id: 'sales-register', label: 'Sales Register' },
      { id: 'dispatch-register', label: 'Dispatch Register' },
    ],
  },
  { id: 'settings', label: 'Settings', section: 'Finance & Admin', icon: Settings },
];

const NAV_SECTIONS = ['Overview', 'Commercial', 'Supply & Plant', 'Finance & Admin'];

interface StaffUser {
  id: number;
  name: string;
  username: string;
  role: RoleName;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function AppShell() {
  const toast = useToast();
  const [session, setSession] = useState<UserSession | null>(null);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [bootError, setBootError] = useState('');
  const [activeRoute, setActiveRoute] = useState('dashboard');
  const [activeSubTab, setActiveSubTab] = useState<string | undefined>(undefined);
  const [ledgerPartyId, setLedgerPartyId] = useState<number | null>(null);
  const [focusRecord, setFocusRecord] = useState<FocusRecordTarget | null>(null);
  const [quickAction, setQuickAction] = useState<QuickActionTrigger | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const gChordTimerRef = useRef<number | null>(null);
  const gChordActiveRef = useRef(false);

  const [uiTheme, setUiTheme] = useState<UiThemeId>(() => {
    if (typeof window === 'undefined') return DEFAULT_UI_THEME;
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidUiTheme(saved) ? saved : DEFAULT_UI_THEME;
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    const initialTheme = isValidUiTheme(savedTheme) ? savedTheme : DEFAULT_UI_THEME;
    const savedDark = window.localStorage.getItem(DARK_STORAGE_KEY) === 'dark';
    return resolveEffectiveDarkMode(initialTheme, savedDark);
  });
  const [density, setDensity] = useState<RowDensity>(() => {
    if (typeof window === 'undefined') return DEFAULT_ROW_DENSITY;
    const saved = window.localStorage.getItem(DENSITY_STORAGE_KEY);
    return isValidRowDensity(saved) ? saved : DEFAULT_ROW_DENSITY;
  });
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    sales: true,
    dispatch: true,
    reports: true,
  });
  const [printDoc, setPrintDoc] = useState<PrintDocumentPayload | null>(null);
  const [authMode, setAuthMode] = useState<'loading' | 'setup' | 'login'>('loading');
  const [setupSettings, setSetupSettings] = useState<Record<string, string>>({});
  const [companyProfile, setCompanyProfile] = useState<PrintCompanyProfile>({});

  const applyCompanySettings = (s: Record<string, string>) => {
    setSetupSettings(s);
    setCompanyProfile({
      name: s.company_name || 'SM Traders',
      tagline: s.company_tagline || 'Manufacturer of Asafoetida',
      tamilTagline: s.company_tamil_tagline || 'கூட்டு பெருங்காயம் உற்பத்தியாளர்',
      thirukkural: s.thirukkural_quote,
      address: s.company_address,
      gstin: s.company_gstin,
      phone: s.company_phone,
      email: s.company_email,
      bankName: s.bank_name,
      bankAccountName: s.bank_account_name,
      bankAccountNumber: s.bank_account_number,
      bankIfsc: s.bank_ifsc,
      gpayNumber: s.gpay_number,
      jurisdiction: s.jurisdiction_text,
    });
  };

  const effectiveDark = resolveEffectiveDarkMode(uiTheme, darkMode);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.uiTheme = uiTheme;
    root.dataset.density = density;
    window.localStorage.setItem(THEME_STORAGE_KEY, uiTheme);
    window.localStorage.setItem(DENSITY_STORAGE_KEY, density);
    if (effectiveDark) {
      root.classList.add('dark');
      window.localStorage.setItem(DARK_STORAGE_KEY, 'dark');
    } else {
      root.classList.remove('dark');
      window.localStorage.setItem(DARK_STORAGE_KEY, 'light');
    }
  }, [uiTheme, effectiveDark, density]);

  const handleChangeTheme = (nextTheme: UiThemeId) => {
    const nextDef = getThemeDefinition(nextTheme);
    const prevDef = getThemeDefinition(uiTheme);
    setUiTheme(nextTheme);
    if (nextDef.darkOnly) {
      setDarkMode(true);
    } else if (prevDef.darkOnly) {
      setDarkMode(false);
    }
  };

  const handleToggleDark = () => {
    const currentDef = getThemeDefinition(uiTheme);
    if (currentDef.darkOnly) {
      setUiTheme('swiss-ledger');
      setDarkMode(false);
      return;
    }
    setDarkMode((d) => !d);
  };

  const navigate = (route: string, subTab?: string) => {
    setActiveRoute(route);
    setActiveSubTab(subTab);
    setExpandedGroups((prev) => ({ ...prev, [route]: true }));
    setMobileMenuOpen(false);
  };

  const handleSelectLiveRecord = (hit: GlobalSearchHit) => {
    if (hit.type === 'party') {
      setLedgerPartyId(hit.id);
      navigate('accounts', 'party-ledger');
      toast.info(`Opened Party Ledger`, hit.title);
      return;
    }
    setFocusRecord({ type: hit.type, id: hit.id, ts: Date.now() });
    navigate(hit.route, hit.tab);
  };

  const triggerQuickAction = (
    type: QuickActionTrigger['type'],
    opts?: { partyId?: number; refNumber?: string }
  ) => {
    const trigger: QuickActionTrigger = {
      type,
      partyId: opts?.partyId,
      refNumber: opts?.refNumber,
      ts: Date.now(),
    };
    setQuickAction(trigger);
    if (type === 'new-invoice') {
      navigate('sales', 'invoices');
    } else if (type === 'new-receipt') {
      navigate('collections', 'receipts');
    } else if (type === 'new-followup') {
      navigate('followups', 'all');
    }
  };

  useEffect(() => {
    const clearGChord = () => {
      gChordActiveRef.current = false;
      if (gChordTimerRef.current !== null) {
        window.clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();

      if ((e.metaKey || e.ctrlKey) && key === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setCommandOpen((open) => !open);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (key === 'd') {
          e.preventDefault();
          setDensity((prev) => {
            const next: RowDensity = prev === 'comfortable' ? 'compact' : 'comfortable';
            toast.info(`Row density set to ${next === 'compact' ? 'Compact' : 'Comfortable'}`);
            return next;
          });
          return;
        }
        if (key === 'n') {
          e.preventDefault();
          triggerQuickAction('new-invoice');
          return;
        }
        if (key === 'r') {
          e.preventDefault();
          triggerQuickAction('new-receipt');
          return;
        }
      }

      if (isEditableElement(e.target) || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setCommandOpen(false);
        setShortcutsOpen((open) => !open);
        return;
      }

      if (gChordActiveRef.current) {
        clearGChord();
        if (key === 'd') {
          e.preventDefault();
          navigate('dashboard');
        } else if (key === 's') {
          e.preventDefault();
          navigate('sales', 'invoices');
        } else if (key === 'p') {
          e.preventDefault();
          navigate('purchase', 'orders');
        } else if (key === 'i') {
          e.preventDefault();
          navigate('inventory', 'overview');
        } else if (key === 'c') {
          e.preventDefault();
          navigate('collections', 'receipts');
        } else if (key === 'm') {
          e.preventDefault();
          navigate('manufacturing', 'orders');
        }
        return;
      }

      if (key === 'g') {
        gChordActiveRef.current = true;
        gChordTimerRef.current = window.setTimeout(clearGChord, 900);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearGChord();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [toast]);

  const loadStaffUsers = async () => {
    try {
      const users = await apiRequest<StaffUser[]>('/auth/users');
      setStaffUsers(users);
    } catch {
      // non-fatal
    }
  };

  useEffect(() => {
    const init = async () => {
      try {
        const status = await apiRequest<{ setupCompleted: boolean; settings: Record<string, string> }>(
          '/auth/setup-status'
        );
        applyCompanySettings(status.settings || {});
        if (!status.setupCompleted) {
          setAuthMode('setup');
          return;
        }
        const s = await apiRequest<UserSession>('/auth/bootstrap', { method: 'POST' });
        setAuthToken(s.token);
        setSession(s);
        await loadStaffUsers();
      } catch (err) {
        setBootError((err as Error).message);
      }
    };
    void init();
  }, []);

  const handleSwitchStaff = async (userId: number) => {
    try {
      const s = await apiRequest<UserSession>('/auth/switch-user', {
        method: 'POST',
        body: JSON.stringify({ user_id: userId }),
      });
      setAuthToken(s.token);
      setSession(s);
      toast.info(`Switched active session to ${s.user.name}`, `Role: ${s.user.role}`);
    } catch (err) {
      setBootError((err as Error).message);
    }
  };

  const can = (perm: PermissionKey): boolean => {
    return session?.user.permissions.includes(perm) ?? false;
  };

  const activeGroup = NAV_GROUPS.find((g) => g.id === activeRoute);
  const activeChildLabel = activeGroup?.children?.find(
    (c) => c.id === (activeSubTab || activeGroup.defaultSub)
  )?.label;

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center erp-canvas p-6">
        <div className="max-w-md w-full erp-surface border p-6 space-y-3">
          <h1 className="text-lg font-bold text-[var(--erp-ink)]">SM Traders ERP</h1>
          <p className="text-sm text-red-700 dark:text-red-400">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!session) {
    if (authMode === 'setup' || authMode === 'login') {
      return (
        <FirstTimeSetup
          mode={authMode}
          initialSettings={setupSettings}
          onSwitchMode={(next) => setAuthMode(next)}
          onAuthenticated={async (nextSession, updatedSettings) => {
            if (updatedSettings) applyCompanySettings({ ...setupSettings, ...updatedSettings });
            setAuthToken(nextSession.token);
            setSession(nextSession);
            await loadStaffUsers();
          }}
        />
      );
    }
    return (
      <div className="min-h-screen flex items-center justify-center erp-canvas">
        <p className="text-sm font-medium text-[var(--erp-ink-muted)]">
          Loading SM Traders ERP workspace…
        </p>
      </div>
    );
  }

  const renderSidebarContent = (scope: 'desktop' | 'mobile') => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--erp-rail-border)] shrink-0">
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className="flex items-center gap-2.5 text-left focus:outline-none cursor-pointer overflow-hidden"
        >
          <span
            aria-hidden="true"
            className="w-7 h-7 rounded-md border flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--erp-rail-surface)',
              borderColor: 'var(--erp-rail-border)',
            }}
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
              <rect x="2" y="2" width="5" height="5" rx="1" fill="var(--erp-accent)" />
              <rect x="9" y="2" width="5" height="5" rx="1" fill="var(--erp-rail-muted)" />
              <rect x="2" y="9" width="5" height="5" rx="1" fill="var(--erp-rail-muted)" />
              <rect x="9" y="9" width="5" height="5" rx="1" fill="var(--erp-accent)" />
            </svg>
          </span>
          {!sidebarCollapsed && (
            <span className="text-[15px] font-extrabold tracking-tight text-[var(--erp-rail-ink)] whitespace-nowrap block truncate max-w-[155px]">
              {companyProfile.name || 'SM Traders'}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-[var(--erp-rail-muted)] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Main ERP Navigation" className="flex-1 overflow-y-auto py-3 px-2.5 space-y-4">
        {NAV_SECTIONS.map((sectionName) => {
          const items = NAV_GROUPS.filter((g) => g.section === sectionName);
          return (
            <div key={sectionName} className="space-y-0.5">
              {!sidebarCollapsed && sectionName !== 'Overview' && (
                <p className="px-3 pb-1 text-[11px] font-semibold text-[var(--erp-rail-muted)] opacity-75 select-none">
                  {sectionName}
                </p>
              )}
              {items.map((group) => {
                const Icon = group.icon;
                const isActive = activeRoute === group.id;
                const isExpanded = !!expandedGroups[group.id];
                const hasChildren = Boolean(group.children?.length) && !sidebarCollapsed;

                return (
                  <div key={group.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (hasChildren) {
                          setExpandedGroups((prev) => ({
                            ...prev,
                            [group.id]: isActive ? !prev[group.id] : true,
                          }));
                        }
                        navigate(group.id, group.defaultSub);
                      }}
                      aria-expanded={hasChildren ? isExpanded : undefined}
                      title={sidebarCollapsed ? group.label : undefined}
                      style={isActive ? { color: 'var(--erp-rail-active-fg)' } : undefined}
                      className={`relative w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? ''
                          : 'text-[var(--erp-rail-ink)]/80 hover:bg-[var(--erp-rail-surface)] hover:text-[var(--erp-rail-ink)]'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId={`erp-rail-active-${scope}`}
                          transition={SPRING_TAB}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-md"
                          style={{ backgroundColor: 'var(--erp-rail-active-bg)' }}
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        {!sidebarCollapsed && (
                          <span className="truncate whitespace-nowrap">{group.label}</span>
                        )}
                      </span>
                      {hasChildren && (
                        <motion.span
                          aria-hidden="true"
                          animate={{ rotate: isExpanded ? 0 : -90 }}
                          transition={{ duration: 0.16 }}
                          className="relative z-10 shrink-0 opacity-75 inline-flex"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </motion.span>
                      )}
                    </button>

                    <AnimatePresence initial={false}>
                      {hasChildren && isExpanded && (
                        <motion.div
                          key={`${group.id}-submenu`}
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={ACCORDION_TRANSITION}
                          className="overflow-hidden"
                        >
                          <div className="mt-0.5 ml-5 pl-3 border-l border-[var(--erp-rail-border)] space-y-0.5 py-0.5">
                            {group.children!.map((child) => {
                              const childActive =
                                isActive && (activeSubTab || group.defaultSub) === child.id;
                              return (
                                <button
                                  key={child.id}
                                  type="button"
                                  onClick={() => navigate(group.id, child.id)}
                                  className={`w-full text-left px-2.5 py-1.5 rounded text-xs transition-colors whitespace-nowrap cursor-pointer ${
                                    childActive
                                      ? 'text-[var(--erp-rail-ink)] font-semibold bg-[var(--erp-rail-surface)]'
                                      : 'text-[var(--erp-rail-muted)] hover:text-[var(--erp-rail-ink)] hover:bg-[var(--erp-rail-surface)]/60'
                                  }`}
                                >
                                  {child.label}
                                </button>
                              );
                            })}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          );
        })}
      </nav>

      {!sidebarCollapsed && (
        <div className="p-3.5 border-t border-[var(--erp-rail-border)] text-xs shrink-0 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-[var(--erp-rail-ink)] truncate">{session.user.name}</p>
            <p className="text-[var(--erp-rail-muted)] mt-0.5 num">
              {session.user.role} · FY 2026-27
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Open keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="p-1.5 rounded-md text-[var(--erp-rail-muted)] hover:text-[var(--erp-rail-ink)] hover:bg-[var(--erp-rail-surface)] transition-colors cursor-pointer"
            >
              <Keyboard className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthToken('');
                setSession(null);
                setAuthMode('login');
              }}
              aria-label="Sign out"
              title="Sign out"
              className="px-2 py-1 rounded-md text-[10px] font-semibold text-[var(--erp-rail-muted)] hover:text-[var(--erp-rail-ink)] hover:bg-[var(--erp-rail-surface)] transition-colors cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex erp-canvas">
      {/* Desktop Adaptive Sidebar */}
      <aside
        className={`hidden lg:flex flex-col erp-rail border-r shrink-0 transition-all duration-150 no-print ${
          sidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        {renderSidebarContent('desktop')}
      </aside>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            key="mobile-nav-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={OVERLAY_BACKDROP_TRANSITION}
            className="fixed inset-0 z-40 lg:hidden flex no-print"
          >
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={DRAWER_PANEL_TRANSITION}
              className="w-64 erp-rail h-full shadow-2xl border-r"
            >
              {renderSidebarContent('mobile')}
            </motion.div>
            <button
              type="button"
              aria-label="Close sidebar overlay"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 bg-slate-950/60 backdrop-blur-[1px] cursor-pointer"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div className={`flex-1 flex flex-col min-w-0 ${printDoc ? 'no-print' : ''}`}>
        {/* Top Bar */}
        <header className="h-14 erp-header border-b px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 text-[var(--erp-ink-secondary)] hover:bg-[var(--erp-surface-subtle)] rounded-md cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:inline-flex p-1.5 text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] hover:bg-[var(--erp-surface-subtle)] rounded-md cursor-pointer shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
            <div className="flex items-center gap-2 text-xs text-[var(--erp-ink-muted)] min-w-0">
              <span className="hidden sm:inline font-bold text-[var(--erp-ink)] whitespace-nowrap">
                SM Traders
              </span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold sm:font-medium text-[var(--erp-ink)] whitespace-nowrap truncate">
                {activeGroup?.label || 'Dashboard'}
              </span>
              {activeChildLabel && (
                <>
                  <span className="hidden md:inline" aria-hidden="true">
                    /
                  </span>
                  <span className="hidden md:inline text-[var(--erp-ink-muted)] whitespace-nowrap truncate">
                    {activeChildLabel}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Open quick jump search"
              className="hidden md:inline-flex items-center gap-2 rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface-subtle)] px-2.5 py-1.5 text-xs text-[var(--erp-ink-muted)] hover:text-[var(--erp-ink)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search & Jump</span>
              <span className="num text-[11px] opacity-70 ml-1">Ctrl K</span>
            </button>

            <AppearancePopover
              uiTheme={uiTheme}
              darkMode={effectiveDark}
              density={density}
              onChangeTheme={handleChangeTheme}
              onToggleDark={handleToggleDark}
              onChangeDensity={setDensity}
            />

            <div className="flex items-center gap-2">
              <label
                htmlFor="active-role-switcher"
                className="hidden xl:inline text-xs text-[var(--erp-ink-muted)] whitespace-nowrap"
              >
                Staff
              </label>
              <select
                id="active-role-switcher"
                aria-label="Staff Session"
                value={session.user.id}
                onChange={(e) => void handleSwitchStaff(Number(e.target.value))}
                className="rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--erp-ink)] focus:border-[var(--erp-accent)] focus:outline-none max-w-[140px] sm:max-w-48"
              >
                {staffUsers.length > 0 ? (
                  staffUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))
                ) : (
                  <option value={session.user.id}>
                    {session.user.name} ({session.user.role})
                  </option>
                )}
              </select>
            </div>

            {can('sales.write') && activeRoute !== 'sales' && (
              <button
                type="button"
                onClick={() => triggerQuickAction('new-invoice')}
                className="hidden sm:inline-flex items-center erp-accent-btn px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                New Invoice
              </button>
            )}
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${activeRoute}-${activeSubTab || ''}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={VIEW_TRANSITION}
            >
              {activeRoute === 'dashboard' && (
                <DashboardView
                  onNavigate={navigate}
                  onQuickAction={triggerQuickAction}
                  darkMode={effectiveDark}
                  uiTheme={uiTheme}
                />
              )}
              {activeRoute === 'masters' && (
                <MastersView
                  initialTab={activeSubTab || 'parties'}
                  canWrite={can('masters.write')}
                  onOpenPartyLedger={(pid) => {
                    setLedgerPartyId(pid);
                    navigate('accounts', 'party-ledger');
                  }}
                />
              )}
              {activeRoute === 'sales' && (
                <SalesView
                  initialTab={activeSubTab || 'orders'}
                  canWrite={can('sales.write')}
                  canCancel={can('sales.cancel')}
                  onPrint={setPrintDoc}
                  onGoToDispatch={() => navigate('dispatch', 'pending')}
                  focusRecord={focusRecord}
                  quickAction={quickAction}
                />
              )}
              {activeRoute === 'dispatch' && (
                <DispatchView
                  initialTab={activeSubTab || 'pending'}
                  canWrite={can('dispatch.write')}
                  canCancel={can('dispatch.cancel')}
                  onPrint={setPrintDoc}
                  focusRecord={focusRecord}
                />
              )}
              {activeRoute === 'purchase' && (
                <PurchaseView
                  initialTab={activeSubTab || 'orders'}
                  canWrite={can('purchase.write')}
                  focusRecord={focusRecord}
                />
              )}
              {activeRoute === 'manufacturing' && (
                <ManufacturingView
                  initialTab={activeSubTab || 'orders'}
                  canWrite={can('manufacturing.write')}
                />
              )}
              {activeRoute === 'inventory' && (
                <InventoryView
                  initialTab={activeSubTab || 'overview'}
                  canWrite={can('inventory.write')}
                  focusRecord={focusRecord}
                />
              )}
              {activeRoute === 'collections' && (
                <CollectionsView
                  initialTab={activeSubTab || 'receipts'}
                  canWrite={can('collections.write')}
                  onPrint={setPrintDoc}
                  quickAction={quickAction}
                />
              )}
              {activeRoute === 'followups' && (
                <FollowupsView
                  initialTab={activeSubTab || 'all'}
                  canWrite={can('followups.write')}
                  quickAction={quickAction}
                />
              )}
              {activeRoute === 'accounts' && (
                <AccountsView
                  initialTab={activeSubTab || 'party-ledger'}
                  initialPartyId={ledgerPartyId}
                  canWrite={can('accounts.write')}
                />
              )}
              {activeRoute === 'reports' && (
                <ReportsView
                  initialTab={activeSubTab || 'book-debit'}
                  onPrint={setPrintDoc}
                  onQuickAction={triggerQuickAction}
                />
              )}
              {activeRoute === 'settings' && (
                <SettingsView
                  initialTab={activeSubTab}
                  canWrite={can('settings.write')}
                  onUsersUpdated={() => void loadStaffUsers()}
                  uiTheme={uiTheme}
                  darkMode={effectiveDark}
                  density={density}
                  onChangeTheme={handleChangeTheme}
                  onToggleDark={handleToggleDark}
                  onChangeDensity={setDensity}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onSelect={navigate}
        onSelectRecord={handleSelectLiveRecord}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <PrintModal
        doc={printDoc ? { ...printDoc, company: { ...companyProfile, ...(printDoc.company || {}) } } : null}
        onClose={() => setPrintDoc(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </MotionConfig>
  );
}
