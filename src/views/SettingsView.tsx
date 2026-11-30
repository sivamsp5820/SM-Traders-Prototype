import React, { useEffect, useState } from 'react';
import { Check, Download, Moon, Save, Sun, UserPlus } from 'lucide-react';
import { motion } from 'motion/react';
import { apiRequest } from '../lib/api';
import { EASE_OUT_EXPO, getStaggerDelay, SPRING_TACTILE } from '../lib/motionTokens';
import { UI_THEMES, type RowDensity, type UiThemeId } from '../lib/uiTheme';
import { ROLE_PERMISSIONS } from '../shared/erpEngine';
import type { RoleName } from '../shared/types';
import { useToast } from '../components/ToastProvider';
import {
  btnPrimary,
  btnSecondary,
  ErrorBanner,
  Field,
  inputCls,
  Modal,
  PageHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/Primitives';

interface SettingsPayload {
  settings: Record<string, string>;
  sequences: Array<{ id: number; doc_type: string; label: string; prefix: string; next_number: number }>;
  users: Array<{ id: number; name: string; username: string; email: string; role: RoleName; is_active: number }>;
  auditLogs: Array<{ id: number; actor: string; action: string; module_name: string; reference_number: string; details: string; created_at: string }>;
}

const ROLES: RoleName[] = [
  'Admin',
  'Manager',
  'Sales Staff',
  'Purchase Staff',
  'Store Keeper',
  'Accountant',
  'Follow-up Staff',
  'Viewer',
];

export function SettingsView({
  initialTab,
  canWrite,
  onUsersUpdated,
  uiTheme,
  darkMode,
  density,
  onChangeTheme,
  onToggleDark,
  onChangeDensity,
}: {
  initialTab?: string;
  canWrite: boolean;
  onUsersUpdated: () => void;
  uiTheme: UiThemeId;
  darkMode: boolean;
  density: RowDensity;
  onChangeTheme: (id: UiThemeId) => void;
  onToggleDark: () => void;
  onChangeDensity: (d: RowDensity) => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab || 'company');
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [companyForm, setCompanyForm] = useState<Record<string, string>>({});
  const [commText, setCommText] = useState('');
  const [error, setError] = useState('');

  // New user modal
  const [userModal, setUserModal] = useState(false);
  const [uName, setUName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uRole, setURole] = useState<RoleName>('Sales Staff');
  const [uPassword, setUPassword] = useState('');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  const load = async () => {
    setError('');
    try {
      const res = await apiRequest<SettingsPayload>('/settings');
      setData(res);
      setCompanyForm(res.settings);
      try {
        const arr = JSON.parse(res.settings.communication_types || '[]') as string[];
        setCommText(arr.join(', '));
      } catch {
        setCommText('Telephone, Grievance, Complaint, Email');
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const commArr = commText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiRequest('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          settings: {
            ...companyForm,
            communication_types: JSON.stringify(commArr),
          },
          sequences: data?.sequences,
        }),
      });
      toast.success('Settings saved', 'Company profile, channels, and document series updated.');
      await load();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not save settings', (err as Error).message);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/settings/users', {
        method: 'POST',
        body: JSON.stringify({
          name: uName,
          username: uUsername,
          email: uEmail,
          role: uRole,
          password: uPassword,
        }),
      });
      const createdName = uName;
      const createdRole = uRole;
      setUserModal(false);
      setUName('');
      setUUsername('');
      setUEmail('');
      setUPassword('');
      toast.success('Staff account created', `${createdName} (${createdRole}) is ready to sign in.`);
      onUsersUpdated();
      await load();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not create user', (err as Error).message);
    }
  };

  const handleBackup = async () => {
    setError('');
    try {
      const snapshot = await apiRequest<Record<string, unknown>>('/backup');
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SM_Traders_ERP_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Local backup downloaded', 'JSON database snapshot exported and recorded in audit trail.');
      await load();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Backup failed', (err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users, Roles & System Settings"
        subtitle="Configure visual themes, table density, company details, document numbering series, RBAC permissions, and local backups."
        actions={
          canWrite ? (
            <>
              <button type="button" onClick={handleBackup} className={btnSecondary}>
                <Download className="w-4 h-4" />
                Download Local Backup
              </button>
              <button type="button" onClick={() => setUserModal(true)} className={btnPrimary}>
                <UserPlus className="w-4 h-4" />
                Add User
              </button>
            </>
          ) : null
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <SegmentedTabs
        tabs={[
          { id: 'company', label: 'Company & Document Series' },
          { id: 'appearance', label: 'Appearance & UI Style' },
          { id: 'users', label: 'Users & Role Permissions', count: data?.users.length },
          { id: 'audit', label: 'Audit Trail', count: data?.auditLogs.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'appearance' && (
        <div className="space-y-6">
          <section className="erp-surface border p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b erp-border">
              <div>
                <h2 className="text-sm font-bold text-[var(--erp-ink)]">Curated Visual Themes</h2>
                <p className="text-xs text-[var(--erp-ink-muted)] mt-0.5">
                  Switch typography, surface layering, and accent language instantaneously across every ERP view.
                </p>
              </div>
              <button type="button" onClick={onToggleDark} className={btnSecondary}>
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" role="radiogroup" aria-label="Workspace visual themes">
              {UI_THEMES.map((t, idx) => {
                const selected = t.id === uiTheme;
                return (
                  <motion.button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    whileHover={{ y: -2, transition: SPRING_TACTILE }}
                    whileTap={{ scale: 0.99 }}
                    transition={{
                      duration: 0.2,
                      delay: getStaggerDelay(idx, 40, 180),
                      ease: EASE_OUT_EXPO,
                    }}
                    onClick={() => onChangeTheme(t.id)}
                    className={`group text-left rounded-lg border p-4 transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                      selected
                        ? 'border-[var(--erp-accent)] bg-[var(--erp-accent-soft)]'
                        : 'border-[var(--erp-border)] bg-[var(--erp-surface)] hover:border-[var(--erp-border-strong)]'
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Mini architectural layout preview */}
                      <div
                        aria-hidden="true"
                        className="h-20 rounded-md border border-black/10 dark:border-white/10 overflow-hidden flex"
                        style={{ backgroundColor: t.swatches.canvas }}
                      >
                        <div className="w-10 p-1.5 flex flex-col gap-1" style={{ backgroundColor: t.swatches.rail }}>
                          <span className="h-1.5 w-5 rounded-xs" style={{ backgroundColor: t.swatches.accent }} />
                          <span className="h-1 w-6 rounded-xs bg-white/25" />
                          <span className="h-1 w-4 rounded-xs bg-white/20" />
                          <span className="h-1 w-5 rounded-xs bg-white/15" />
                        </div>
                        <div className="flex-1 p-2 flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-2">
                            <span className="h-2 w-16 rounded-xs opacity-70" style={{ backgroundColor: t.swatches.ink }} />
                            <span className="h-2.5 w-8 rounded-xs" style={{ backgroundColor: t.swatches.accent }} />
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <div className="h-7 rounded-xs border border-black/10" style={{ backgroundColor: t.swatches.surface }} />
                            <div className="h-7 rounded-xs border border-black/10" style={{ backgroundColor: t.swatches.surface }} />
                            <div className="h-7 rounded-xs border border-black/10" style={{ backgroundColor: t.swatches.surface }} />
                          </div>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-bold text-[var(--erp-ink)]">{t.name}</p>
                          {selected && (
                            <span className="text-xs font-semibold erp-accent-text inline-flex items-center gap-1">
                              <Check className="w-3.5 h-3.5" />
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--erp-ink-muted)] mt-1 leading-relaxed">
                          {t.description}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-[var(--erp-border)]/70 flex items-center justify-between text-[11px] text-[var(--erp-ink-muted)]">
                      <span>{t.displayFontLabel} / {t.bodyFontLabel}</span>
                      <span>{t.darkOnly ? 'Dark-first' : 'Light & Dark'}</span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </section>

          <section className="erp-surface border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-[var(--erp-ink)]">Table Row Density</h2>
              <p className="text-xs text-[var(--erp-ink-muted)] mt-0.5">
                Choose Comfortable for executive review or Compact for high-speed ledger & voucher entry.
              </p>
            </div>
            <SegmentedTabs
              tabs={[
                { id: 'comfortable', label: 'Comfortable' },
                { id: 'compact', label: 'Compact Accounting' },
              ]}
              active={density}
              onChange={(d) => onChangeDensity(d as RowDensity)}
            />
          </section>
        </div>
      )}

      {tab === 'company' && data && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          <div className="erp-surface border p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--erp-ink)]">Business Profile & Follow-up Configuration</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <Field label="Company Name" id="cfg-name">
                <input
                  id="cfg-name"
                  disabled={!canWrite}
                  value={companyForm.company_name || ''}
                  onChange={(e) => setCompanyForm({ ...companyForm, company_name: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="GSTIN" id="cfg-gstin">
                <input
                  id="cfg-gstin"
                  disabled={!canWrite}
                  value={companyForm.company_gstin || ''}
                  onChange={(e) => setCompanyForm({ ...companyForm, company_gstin: e.target.value })}
                  className={`${inputCls} num`}
                />
              </Field>
              <Field label="Home State (CGST/SGST vs IGST)" id="cfg-state">
                <input
                  id="cfg-state"
                  disabled={!canWrite}
                  value={companyForm.company_state || ''}
                  onChange={(e) => setCompanyForm({ ...companyForm, company_state: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Phone" id="cfg-phone">
                <input
                  id="cfg-phone"
                  disabled={!canWrite}
                  value={companyForm.company_phone || ''}
                  onChange={(e) => setCompanyForm({ ...companyForm, company_phone: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Accounts Email" id="cfg-email">
                <input
                  id="cfg-email"
                  disabled={!canWrite}
                  value={companyForm.company_email || ''}
                  onChange={(e) => setCompanyForm({ ...companyForm, company_email: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="Financial Year" id="cfg-fy">
                <input
                  id="cfg-fy"
                  disabled={!canWrite}
                  value={companyForm.financial_year || ''}
                  onChange={(e) => setCompanyForm({ ...companyForm, financial_year: e.target.value })}
                  className={`${inputCls} num`}
                />
              </Field>
            </div>
            <Field label="Business Address" id="cfg-addr">
              <input
                id="cfg-addr"
                disabled={!canWrite}
                value={companyForm.company_address || ''}
                onChange={(e) => setCompanyForm({ ...companyForm, company_address: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Follow-up Communication Types (comma separated)" id="cfg-comm">
              <input
                id="cfg-comm"
                disabled={!canWrite}
                value={commText}
                onChange={(e) => setCommText(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="erp-surface border overflow-hidden">
            <div className="px-5 py-3.5 border-b erp-border flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--erp-ink)]">Document Numbering Series</h2>
              {canWrite && (
                <button type="submit" className={btnPrimary}>
                  <Save className="w-4 h-4" />
                  Save Settings
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                    <th className="py-2 px-4 text-left font-semibold">Document Type</th>
                    <th className="py-2 px-4 text-left font-semibold">Prefix</th>
                    <th className="py-2 px-4 text-right font-semibold w-40">Next Number</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--erp-border)]/70">
                  {data.sequences.map((seq, idx) => (
                    <tr key={seq.id}>
                      <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100">{seq.label}</td>
                      <td className="py-2 px-4">
                        <input
                          aria-label={`Prefix for ${seq.label}`}
                          disabled={!canWrite}
                          value={seq.prefix}
                          onChange={(e) =>
                            setData({
                              ...data,
                              sequences: data.sequences.map((s, i) => (i === idx ? { ...s, prefix: e.target.value } : s)),
                            })
                          }
                          className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs num w-40"
                        />
                      </td>
                      <td className="py-2 px-4 text-right">
                        <input
                          type="number"
                          aria-label={`Next number for ${seq.label}`}
                          disabled={!canWrite}
                          value={seq.next_number}
                          onChange={(e) =>
                            setData({
                              ...data,
                              sequences: data.sequences.map((s, i) =>
                                i === idx ? { ...s, next_number: Number(e.target.value) } : s
                              ),
                            })
                          }
                          className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs num text-right w-24"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </form>
      )}

      {tab === 'users' && data && (
        <div className="space-y-6">
          <div className="erp-surface border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                    <th className="py-2.5 px-4 text-left font-semibold">Staff Name</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Username & Email</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Assigned Role</th>
                    <th className="py-2.5 px-4 text-left font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--erp-border)]/70">
                  {data.users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4 text-xs font-semibold text-[var(--erp-ink)]">{u.name}</td>
                      <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-muted)]">
                        <span className="num">{u.username}</span> · {u.email}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-[var(--erp-ink-secondary)]">{u.role}</td>
                      <td className="py-2.5 px-4">
                        <StatusText status={u.is_active ? 'Active' : 'Inactive'} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="erp-surface border p-5">
            <h2 className="text-sm font-bold text-[var(--erp-ink)] mb-3">Role-Based Access Control Matrix (Server-Enforced)</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                    <th className="py-2 px-3 text-left font-semibold">Role</th>
                    <th className="py-2 px-3 text-left font-semibold">Authorized Capabilities</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--erp-border)]/70">
                  {ROLES.map((r) => (
                    <tr key={r}>
                      <td className="py-2 px-3 font-semibold text-[var(--erp-ink)] whitespace-nowrap">{r}</td>
                      <td className="py-2 px-3 text-[var(--erp-ink-muted)]">
                        {ROLE_PERMISSIONS[r].length > 0 ? ROLE_PERMISSIONS[r].join(' · ') : 'Read-only access across modules'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && data && (
        <div className="erp-surface border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">Timestamp</th>
                  <th className="py-2.5 px-4 text-left font-semibold">User</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Module / Action</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Ref</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {data.auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 px-4 num text-[var(--erp-ink-muted)] whitespace-nowrap">{a.created_at.slice(0, 19).replace('T', ' ')}</td>
                    <td className="py-2 px-4 font-medium text-[var(--erp-ink)]">{a.actor}</td>
                    <td className="py-2 px-4 text-[var(--erp-ink-secondary)]">
                      {a.module_name} · {a.action}
                    </td>
                    <td className="py-2 px-4 num font-semibold text-[var(--erp-ink)]">{a.reference_number}</td>
                    <td className="py-2 px-4 text-[var(--erp-ink-muted)]">{a.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={userModal} title="Create ERP Staff Account" onClose={() => setUserModal(false)}>
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Full Name" id="usr-name" required>
              <input id="usr-name" required value={uName} onChange={(e) => setUName(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Username" id="usr-uname" required>
              <input id="usr-uname" required value={uUsername} onChange={(e) => setUUsername(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email" id="usr-email">
              <input id="usr-email" type="email" value={uEmail} onChange={(e) => setUEmail(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Role" id="usr-role" required>
              <select id="usr-role" value={uRole} onChange={(e) => setURole(e.target.value as RoleName)} className={inputCls}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Initial Password (min 6 characters, stored scrypt-hashed)" id="usr-pass" required>
            <input
              id="usr-pass"
              type="password"
              required
              minLength={6}
              value={uPassword}
              onChange={(e) => setUPassword(e.target.value)}
              className={inputCls}
            />
          </Field>
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
            <button type="button" onClick={() => setUserModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Create Account
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
