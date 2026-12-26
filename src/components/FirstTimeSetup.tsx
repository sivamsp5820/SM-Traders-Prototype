import React, { useState } from 'react';
import { Building2, KeyRound, Landmark, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { UserSession } from '../shared/types';
import { inputCls } from './ui/Primitives';

interface FirstTimeSetupProps {
  mode: 'setup' | 'login';
  initialSettings?: Record<string, string>;
  onAuthenticated: (session: UserSession, settings?: Record<string, string>) => void;
  onSwitchMode?: (mode: 'setup' | 'login') => void;
}

export function FirstTimeSetup({
  mode,
  initialSettings = {},
  onAuthenticated,
  onSwitchMode,
}: FirstTimeSetupProps) {
  // Setup form state
  const [companyName, setCompanyName] = useState(initialSettings.company_name || 'SM Traders');
  const [companyTagline, setCompanyTagline] = useState(initialSettings.company_tagline || 'Manufacturer of Asafoetida');
  const [companyTamilTagline, setCompanyTamilTagline] = useState(
    initialSettings.company_tamil_tagline || 'கூட்டு பெருங்காயம் உற்பத்தியாளர்'
  );
  const [companyGstin, setCompanyGstin] = useState(initialSettings.company_gstin || '33CLGPS0110L1ZB');
  const [companyPhone, setCompanyPhone] = useState(initialSettings.company_phone || '94884 19915 · 86670 10858');
  const [companyEmail, setCompanyEmail] = useState(initialSettings.company_email || 'smtradersvpt@gmail.com');
  const [companyAddress, setCompanyAddress] = useState(
    initialSettings.company_address ||
      '1/218/4, Kooraikundu Road, Opp. To Amala Match Works, Kooraikundu, Virudhunagar, Tamil Nadu - 626003'
  );
  const [companyState, setCompanyState] = useState(initialSettings.company_state || 'Tamil Nadu');
  const [financialYear, setFinancialYear] = useState(initialSettings.financial_year || '2026-27');
  const [paperSize, setPaperSize] = useState(initialSettings.paper_size || 'A5');
  const [jurisdictionText, setJurisdictionText] = useState(
    initialSettings.jurisdiction_text || 'Subject to Virudhunagar / Madurai Jurisdiction'
  );

  // Bank & UPI
  const [bankName, setBankName] = useState(initialSettings.bank_name || 'Union Bank Of India, Virudhunagar');
  const [bankAccountName, setBankAccountName] = useState(initialSettings.bank_account_name || 'SM TRADERS');
  const [bankAccountNumber, setBankAccountNumber] = useState(initialSettings.bank_account_number || '561505080000004');
  const [bankIfsc, setBankIfsc] = useState(initialSettings.bank_ifsc || 'UBIN0556157');
  const [gpayNumber, setGpayNumber] = useState(initialSettings.gpay_number || '9488419915');

  // Admin account
  const [adminName, setAdminName] = useState('Suresh Murugan');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminEmail, setAdminEmail] = useState(initialSettings.company_email || 'smtradersvpt@gmail.com');
  const [adminPassword, setAdminPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Login state
  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleCompleteSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!companyName.trim() || !companyAddress.trim() || !companyPhone.trim()) {
      setError('Company Name, Address, and Phone are required.');
      return;
    }
    if (!adminName.trim() || !adminUsername.trim() || !adminEmail.trim()) {
      setError('Admin Name, Username, and Email are required.');
      return;
    }
    if (adminPassword.length < 6) {
      setError('Admin Password must be at least 6 characters.');
      return;
    }
    if (adminPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<UserSession>('/auth/complete-setup', {
        method: 'POST',
        body: JSON.stringify({
          company_name: companyName,
          company_tagline: companyTagline,
          company_tamil_tagline: companyTamilTagline,
          company_gstin: companyGstin,
          company_phone: companyPhone,
          company_email: companyEmail,
          company_address: companyAddress,
          company_state: companyState,
          financial_year: financialYear,
          paper_size: paperSize,
          jurisdiction_text: jurisdictionText,
          bank_name: bankName,
          bank_account_name: bankAccountName,
          bank_account_number: bankAccountNumber,
          bank_ifsc: bankIfsc,
          gpay_number: gpayNumber,
          admin_name: adminName,
          admin_username: adminUsername,
          admin_email: adminEmail,
          admin_password: adminPassword,
        }),
      });
      onAuthenticated(res, {
        company_name: companyName,
        company_tagline: companyTagline,
        company_tamil_tagline: companyTamilTagline,
        company_gstin: companyGstin,
        company_phone: companyPhone,
        company_email: companyEmail,
        company_address: companyAddress,
        company_state: companyState,
        bank_name: bankName,
        bank_account_name: bankAccountName,
        bank_account_number: bankAccountNumber,
        bank_ifsc: bankIfsc,
        gpay_number: gpayNumber,
        jurisdiction_text: jurisdictionText,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!loginUsername.trim() || !loginPassword) {
      setError('Username and Password are required.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<UserSession>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: loginUsername.trim(), password: loginPassword }),
      });
      onAuthenticated(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'login') {
    return (
      <div className="min-h-screen flex items-center justify-center erp-canvas p-4">
        <div className="w-full max-w-md erp-surface border p-6 space-y-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-teal-700 text-white flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[var(--erp-ink)]">
                {initialSettings.company_name || 'SM Traders'} ERP
              </h1>
              <p className="text-xs text-[var(--erp-ink-muted)]">Sign in to your local workstation</p>
            </div>
          </div>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label htmlFor="login-user" className="block text-xs font-semibold text-[var(--erp-ink-secondary)] mb-1">
                Username
              </label>
              <input
                id="login-user"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                className={inputCls}
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="login-pass" className="block text-xs font-semibold text-[var(--erp-ink-secondary)] mb-1">
                Password / Passcode
              </label>
              <input
                id="login-pass"
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter password"
                className={inputCls}
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold py-2.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Signing in…' : 'Sign In'}
            </button>
          </form>

          {onSwitchMode && (
            <div className="pt-2 border-t erp-border text-center">
              <button
                type="button"
                onClick={() => onSwitchMode('setup')}
                className="text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                First-time setup? Configure company profile
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen erp-canvas py-8 px-4 flex items-start justify-center overflow-y-auto">
      <div className="w-full max-w-4xl erp-surface border p-6 sm:p-8 space-y-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b erp-border pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-[var(--erp-ink)]">
                First-Time Business Setup &amp; Admin Account
              </h1>
              <p className="text-xs text-[var(--erp-ink-muted)]">
                Configure your company, GSTIN, address, bank/UPI details (used on A5 invoices), and owner login.
              </p>
            </div>
          </div>
          {onSwitchMode && (
            <button
              type="button"
              onClick={() => onSwitchMode('login')}
              className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Already set up? Sign In
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleCompleteSetup} className="space-y-6">
          {/* Section 1: Company & GST */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
              <Building2 className="w-4 h-4" />
              1. Company &amp; GST Details (English &amp; Tamil Supported)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="setup-cname" className="block text-xs font-semibold mb-1">
                  Company Name *
                </label>
                <input
                  id="setup-cname"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-tagline" className="block text-xs font-semibold mb-1">
                  Business Tagline
                </label>
                <input
                  id="setup-tagline"
                  value={companyTagline}
                  onChange={(e) => setCompanyTagline(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-tamil" className="block text-xs font-semibold mb-1">
                  Tamil Subtitle (for Cash Bill)
                </label>
                <input
                  id="setup-tamil"
                  value={companyTamilTagline}
                  onChange={(e) => setCompanyTamilTagline(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-gstin" className="block text-xs font-semibold mb-1">
                  GSTIN
                </label>
                <input
                  id="setup-gstin"
                  value={companyGstin}
                  onChange={(e) => setCompanyGstin(e.target.value.toUpperCase())}
                  className={`${inputCls} num`}
                />
              </div>
              <div>
                <label htmlFor="setup-phone" className="block text-xs font-semibold mb-1">
                  Phone Number(s) *
                </label>
                <input
                  id="setup-phone"
                  value={companyPhone}
                  onChange={(e) => setCompanyPhone(e.target.value)}
                  className={`${inputCls} num`}
                />
              </div>
              <div>
                <label htmlFor="setup-email" className="block text-xs font-semibold mb-1">
                  Business Email
                </label>
                <input
                  id="setup-email"
                  type="email"
                  value={companyEmail}
                  onChange={(e) => setCompanyEmail(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="setup-addr" className="block text-xs font-semibold mb-1">
                  Full Registered Address *
                </label>
                <input
                  id="setup-addr"
                  value={companyAddress}
                  onChange={(e) => setCompanyAddress(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-state" className="block text-xs font-semibold mb-1">
                  State *
                </label>
                <input
                  id="setup-state"
                  value={companyState}
                  onChange={(e) => setCompanyState(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-fy" className="block text-xs font-semibold mb-1">
                  Financial Year
                </label>
                <input
                  id="setup-fy"
                  value={financialYear}
                  onChange={(e) => setFinancialYear(e.target.value)}
                  className={`${inputCls} num`}
                />
              </div>
              <div>
                <label htmlFor="setup-paper" className="block text-xs font-semibold mb-1">
                  Default Invoice Paper
                </label>
                <select
                  id="setup-paper"
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value)}
                  className={inputCls}
                >
                  <option value="A5">A5 Portrait (148 × 210 mm)</option>
                  <option value="A4">A4 Portrait</option>
                </select>
              </div>
              <div>
                <label htmlFor="setup-juris" className="block text-xs font-semibold mb-1">
                  Invoice Jurisdiction
                </label>
                <input
                  id="setup-juris"
                  value={jurisdictionText}
                  onChange={(e) => setJurisdictionText(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
          </section>

          {/* Section 2: Bank & UPI */}
          <section className="space-y-3 pt-4 border-t erp-border">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
              <Landmark className="w-4 h-4" />
              2. Bank &amp; UPI Payment Details (Printed on Invoices &amp; QR)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="setup-bname" className="block text-xs font-semibold mb-1">
                  Bank Name &amp; Branch
                </label>
                <input
                  id="setup-bname"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-bacname" className="block text-xs font-semibold mb-1">
                  Account Holder Name
                </label>
                <input
                  id="setup-bacname"
                  value={bankAccountName}
                  onChange={(e) => setBankAccountName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-bacno" className="block text-xs font-semibold mb-1">
                  Account Number
                </label>
                <input
                  id="setup-bacno"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  className={`${inputCls} num`}
                />
              </div>
              <div>
                <label htmlFor="setup-ifsc" className="block text-xs font-semibold mb-1">
                  IFSC Code
                </label>
                <input
                  id="setup-ifsc"
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                  className={`${inputCls} num`}
                />
              </div>
              <div>
                <label htmlFor="setup-gpay" className="block text-xs font-semibold mb-1">
                  G-Pay / UPI Mobile Number
                </label>
                <input
                  id="setup-gpay"
                  value={gpayNumber}
                  onChange={(e) => setGpayNumber(e.target.value)}
                  className={`${inputCls} num`}
                />
              </div>
            </div>
          </section>

          {/* Section 3: Owner / Admin Login */}
          <section className="space-y-3 pt-4 border-t erp-border">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
              <ShieldCheck className="w-4 h-4" />
              3. Owner / Admin Account Credentials
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="setup-aname" className="block text-xs font-semibold mb-1">
                  Owner Full Name *
                </label>
                <input
                  id="setup-aname"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-auser" className="block text-xs font-semibold mb-1">
                  Login Username *
                </label>
                <input
                  id="setup-auser"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-aemail" className="block text-xs font-semibold mb-1">
                  Admin Email *
                </label>
                <input
                  id="setup-aemail"
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-apass" className="block text-xs font-semibold mb-1">
                  Password (min 6 chars) *
                </label>
                <input
                  id="setup-apass"
                  type="password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Create password"
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="setup-apass2" className="block text-xs font-semibold mb-1">
                  Confirm Password *
                </label>
                <input
                  id="setup-apass2"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat password"
                  className={inputCls}
                />
              </div>
            </div>
          </section>

          <div className="pt-4 border-t erp-border flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold px-6 py-2.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Saving Company & Creating Account…' : 'Save Company & Launch ERP'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
