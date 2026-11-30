import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquarePlus, PhoneCall, Plus } from 'lucide-react';
import { apiRequest, exportToCsv } from '../lib/api';
import { sortAndFilterRows, type ValidationErrors } from '../shared/erpAnalytics';
import type { Complaint, Followup, Party } from '../shared/types';
import type { QuickActionTrigger } from '../App';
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
  TableToolbar,
} from '../components/ui/Primitives';

export function FollowupsView({
  initialTab = 'all',
  canWrite,
  quickAction,
}: {
  initialTab?: string;
  canWrite: boolean;
  quickAction?: QuickActionTrigger | null;
}) {
  const toast = useToast();
  const [tab, setTab] = useState(initialTab);
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [commTypes, setCommTypes] = useState<string[]>(['Telephone', 'Grievance', 'Complaint', 'Email']);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  // New Followup modal
  const [fuModal, setFuModal] = useState(false);
  const [fuPartyId, setFuPartyId] = useState('');
  const [fuCategory, setFuCategory] = useState('Collection Follow-up');
  const [fuCommType, setFuCommType] = useState('Telephone');
  const [fuRefType, setFuRefType] = useState('Invoice');
  const [fuRefId, setFuRefId] = useState('');
  const [fuDate, setFuDate] = useState('2026-11-29');
  const [fuNextDate, setFuNextDate] = useState('2026-12-02');
  const [fuPriority, setFuPriority] = useState('Normal');
  const [fuDiscussion, setFuDiscussion] = useState('');
  const [fuOutcome, setFuOutcome] = useState('');
  const [fuErrors, setFuErrors] = useState<ValidationErrors>({});

  // Log Activity modal
  const [activityTarget, setActivityTarget] = useState<Followup | null>(null);
  const [actDisc, setActDisc] = useState('');
  const [actOutcome, setActOutcome] = useState('');
  const [actNextDate, setActNextDate] = useState('2026-12-03');
  const [actStatus, setActStatus] = useState('In Progress');

  // New Complaint modal
  const [cmpModal, setCmpModal] = useState(false);
  const [cmpPartyId, setCmpPartyId] = useState('');
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpDesc, setCmpDesc] = useState('');
  const [cmpPriority, setCmpPriority] = useState('Normal');
  const [cmpErrors, setCmpErrors] = useState<ValidationErrors>({});

  const lastActionTsRef = useRef<number>(0);

  const loadAll = async () => {
    setError('');
    try {
      const [fu, cm, pt, lk] = await Promise.all([
        apiRequest<Followup[]>('/followups'),
        apiRequest<Complaint[]>('/complaints'),
        apiRequest<Party[]>('/parties'),
        apiRequest<{ communication_types: string[] }>('/lookups'),
      ]);
      setFollowups(fu);
      setComplaints(cm);
      setParties(pt);
      if (lk.communication_types?.length) {
        setCommTypes(lk.communication_types);
        setFuCommType(lk.communication_types[0]);
      }
      if (!fuPartyId && pt[0]) setFuPartyId(String(pt[0].id));
      if (!cmpPartyId && pt[0]) setCmpPartyId(String(pt[0].id));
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

  useEffect(() => {
    if (!quickAction || quickAction.type !== 'new-followup' || !canWrite) return;
    if (lastActionTsRef.current === quickAction.ts) return;
    lastActionTsRef.current = quickAction.ts;
    setTab('all');
    if (quickAction.partyId) setFuPartyId(String(quickAction.partyId));
    setFuCategory('Collection Follow-up');
    setFuRefType('Invoice');
    setFuRefId(quickAction.refNumber || '');
    setFuErrors({});
    setFuModal(true);
  }, [quickAction, canWrite]);

  const today = '2026-11-29';
  const filteredFollowups = useMemo(() => {
    const base = followups.filter((f) => {
      if (categoryFilter !== 'All' && f.followup_category !== categoryFilter) return false;
      const due = f.next_followup_date || f.scheduled_date;
      if (tab === 'today') return f.status !== 'Completed' && due === today;
      if (tab === 'overdue') return f.status !== 'Completed' && due < today;
      if (tab === 'pending') return f.status !== 'Completed';
      return true;
    });
    return sortAndFilterRows(base, {
      search,
      searchFields: [
        (f) => f.party_name,
        (f) => f.party_mobile,
        (f) => f.reference_id,
        (f) => f.latest_discussion,
        (f) => f.assigned_staff,
      ],
    });
  }, [followups, categoryFilter, tab, search]);

  const visibleComplaints = useMemo(
    () =>
      sortAndFilterRows(complaints, {
        search,
        searchFields: [(c) => c.complaint_number, (c) => c.party_name, (c) => c.subject, (c) => c.description],
      }),
    [complaints, search]
  );

  const handleExportCsv = () => {
    if (tab === 'complaints') {
      exportToCsv(
        'party-complaints.csv',
        ['Complaint No', 'Party', 'Subject', 'Priority', 'Status', 'Resolution'],
        visibleComplaints.map((c) => [c.complaint_number, c.party_name, c.subject, c.priority, c.status, c.resolution || ''])
      );
      toast.success('Complaints exported', `${visibleComplaints.length} complaint records saved to CSV.`);
    } else {
      exportToCsv(
        'followups.csv',
        ['Party', 'Mobile', 'Category', 'Channel', 'Reference', 'Next Reminder', 'Staff', 'Status'],
        filteredFollowups.map((f) => [
          f.party_name,
          f.party_mobile,
          f.followup_category,
          f.communication_type,
          f.reference_id || f.reference_type,
          f.next_followup_date || f.scheduled_date,
          f.assigned_staff,
          f.status,
        ])
      );
      toast.success('Follow-ups exported', `${filteredFollowups.length} follow-up records saved to CSV.`);
    }
  };

  const handleCreateFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs: ValidationErrors = {};
    if (!fuPartyId) errs.party_id = 'Select a party.';
    if (!fuDate) errs.date = 'Scheduled date is required.';
    if (!fuDiscussion.trim()) errs.discussion = 'Enter a brief discussion or reminder summary.';
    setFuErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      await apiRequest('/followups', {
        method: 'POST',
        body: JSON.stringify({
          party_id: Number(fuPartyId),
          followup_category: fuCategory,
          communication_type: fuCommType,
          reference_type: fuRefType,
          reference_id: fuRefId,
          scheduled_date: fuDate,
          next_followup_date: fuNextDate,
          priority: fuPriority,
          discussion: fuDiscussion,
          outcome: fuOutcome,
        }),
      });
      setFuModal(false);
      setFuDiscussion('');
      setFuOutcome('');
      setFuRefId('');
      setFuErrors({});
      toast.success('Follow-up scheduled', `Reminder set for ${fuNextDate || fuDate}.`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not save follow-up', (err as Error).message);
    }
  };

  const handleLogActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activityTarget) return;
    setError('');
    try {
      await apiRequest(`/followups/${activityTarget.id}/activity`, {
        method: 'POST',
        body: JSON.stringify({
          discussion: actDisc,
          outcome: actOutcome,
          next_followup_date: actStatus === 'Completed' ? undefined : actNextDate,
          status: actStatus,
        }),
      });
      setActivityTarget(null);
      setActDisc('');
      setActOutcome('');
      toast.success('Follow-up activity logged', `Status updated to ${actStatus}.`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Activity log failed', (err as Error).message);
    }
  };

  const handleCreateComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs: ValidationErrors = {};
    if (!cmpPartyId) errs.party_id = 'Select a party.';
    if (!cmpSubject.trim()) errs.subject = 'Enter a complaint subject.';
    if (!cmpDesc.trim()) errs.description = 'Describe the issue or grievance.';
    setCmpErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      const res = await apiRequest<{ complaint_number: string }>('/complaints', {
        method: 'POST',
        body: JSON.stringify({
          party_id: Number(cmpPartyId),
          subject: cmpSubject,
          description: cmpDesc,
          priority: cmpPriority,
        }),
      });
      setCmpModal(false);
      setCmpSubject('');
      setCmpDesc('');
      setCmpErrors({});
      toast.success(`Complaint ${res.complaint_number} registered`);
      setTab('complaints');
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not register complaint', (err as Error).message);
    }
  };

  const handleResolveComplaint = async (c: Complaint) => {
    setError('');
    try {
      await apiRequest(`/complaints/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'Resolved',
          resolution: c.resolution || 'Resolved and confirmed with party',
        }),
      });
      toast.success(`Complaint ${c.complaint_number} resolved`);
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
      toast.error('Could not resolve complaint', (err as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Follow-ups & Complaints"
        subtitle="Track sales, dispatch, and collection follow-ups with party contact details, communication logs, and grievances."
        actions={
          canWrite ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setFuErrors({});
                  setFuModal(true);
                }}
                className={btnPrimary}
              >
                <PhoneCall className="w-4 h-4" />
                New Follow-up
              </button>
              <button
                type="button"
                onClick={() => {
                  setCmpErrors({});
                  setCmpModal(true);
                }}
                className={btnSecondary}
              >
                <Plus className="w-4 h-4" />
                Log Complaint
              </button>
            </>
          ) : null
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          tabs={[
            { id: 'all', label: 'All Follow-ups', count: followups.length },
            {
              id: 'today',
              label: "Today's",
              count: followups.filter((f) => f.status !== 'Completed' && (f.next_followup_date || f.scheduled_date) === today).length,
            },
            {
              id: 'overdue',
              label: 'Overdue',
              count: followups.filter((f) => f.status !== 'Completed' && (f.next_followup_date || f.scheduled_date) < today).length,
            },
            { id: 'complaints', label: 'Complaints', count: complaints.length },
          ]}
          active={tab}
          onChange={setTab}
        />

        {tab !== 'complaints' && (
          <select
            aria-label="Filter by follow-up category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-md border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] px-2.5 py-1.5 text-xs text-[var(--erp-ink)]"
          >
            <option value="All">All Categories</option>
            <option value="Sales Follow-up">Sales Follow-up</option>
            <option value="Dispatch Follow-up">Dispatch Follow-up</option>
            <option value="Collection Follow-up">Collection Follow-up</option>
          </select>
        )}
      </div>

      {tab !== 'complaints' ? (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search party, mobile, doc ref, discussion…"
            resultCount={filteredFollowups.length}
            totalCount={followups.length}
            onExportCsv={handleExportCsv}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">Party & Contact Details</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Category & Channel</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Latest Discussion / Outcome</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Next Reminder</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Status</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {filteredFollowups.map((f) => {
                  const due = f.next_followup_date || f.scheduled_date;
                  const isOverdue = f.status !== 'Completed' && due < today;
                  return (
                    <tr key={f.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                      <td className="py-2.5 px-4">
                        <p className="text-xs font-semibold text-[var(--erp-ink)]">{f.party_name}</p>
                        <p className="text-xs text-[var(--erp-ink-muted)] num">
                          {f.party_mobile} {f.party_email ? `· ${f.party_email}` : ''}
                        </p>
                        <p className="text-xs text-[var(--erp-ink-muted)] truncate max-w-xs">{f.party_address}</p>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <p className="font-semibold text-[var(--erp-ink)]">{f.followup_category}</p>
                        <p className="text-[var(--erp-ink-muted)]">
                          {f.communication_type} · {f.reference_id || f.reference_type}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-xs max-w-sm">
                        <p className="text-[var(--erp-ink)]">{f.latest_discussion || 'Scheduled follow-up'}</p>
                        {f.latest_outcome && <p className="text-[var(--erp-ink-muted)] mt-0.5">Outcome: {f.latest_outcome}</p>}
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <p className={`num font-semibold ${isOverdue ? 'text-red-700 dark:text-red-400' : 'text-[var(--erp-ink)]'}`}>{due}</p>
                        <p className="text-[var(--erp-ink-muted)]">{f.assigned_staff}</p>
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusText status={isOverdue ? 'Overdue' : f.status} />
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {canWrite && f.status !== 'Completed' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setActivityTarget(f);
                              setActStatus(f.status === 'Open' ? 'In Progress' : 'Completed');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold erp-accent-text hover:underline cursor-pointer"
                          >
                            <MessageSquarePlus className="w-3.5 h-3.5" />
                            Log Call
                          </button>
                        ) : (
                          <span className="text-xs text-[var(--erp-ink-muted)]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="erp-surface border overflow-hidden">
          <TableToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search complaint no, party, subject…"
            resultCount={visibleComplaints.length}
            totalCount={complaints.length}
            onExportCsv={handleExportCsv}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b erp-border erp-surface-subtle text-xs text-[var(--erp-ink-muted)]">
                  <th className="py-2.5 px-4 text-left font-semibold">Complaint No</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Party & Subject</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Resolution Notes</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Priority / Status</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]/70">
                {visibleComplaints.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--erp-surface-hover)] transition-colors">
                    <td className="py-2.5 px-4 num text-xs font-semibold text-[var(--erp-ink)]">{c.complaint_number}</td>
                    <td className="py-2.5 px-4 text-xs">
                      <p className="font-semibold text-[var(--erp-ink)]">
                        {c.party_name} · {c.subject}
                      </p>
                      <p className="text-[var(--erp-ink-muted)] mt-0.5">{c.description}</p>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-[var(--erp-ink-secondary)]">{c.resolution || 'Pending resolution'}</td>
                    <td className="py-2.5 px-4 text-xs">
                      <StatusText status={c.priority} />
                      <span className="text-[var(--erp-ink-muted)]"> · </span>
                      <StatusText status={c.status} />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {canWrite && c.status !== 'Resolved' && c.status !== 'Closed' ? (
                        <button
                          type="button"
                          onClick={() => handleResolveComplaint(c)}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          Mark Resolved
                        </button>
                      ) : (
                        <span className="text-xs text-[var(--erp-ink-muted)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Followup Modal */}
      <Modal open={fuModal} title="Schedule Party Follow-up" onClose={() => setFuModal(false)}>
        <form onSubmit={handleCreateFollowup} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Party" id="fu-party" required error={fuErrors.party_id}>
              <select
                id="fu-party"
                value={fuPartyId}
                onChange={(e) => {
                  setFuPartyId(e.target.value);
                  if (fuErrors.party_id) setFuErrors({ ...fuErrors, party_id: '' });
                }}
                className={inputCls}
              >
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.mobile})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Follow-up Category" id="fu-cat" required>
              <select id="fu-cat" value={fuCategory} onChange={(e) => setFuCategory(e.target.value)} className={inputCls}>
                <option value="Sales Follow-up">Sales Follow-up</option>
                <option value="Dispatch Follow-up">Dispatch Follow-up</option>
                <option value="Collection Follow-up">Collection Follow-up</option>
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Communication Type" id="fu-comm" required>
              <select id="fu-comm" value={fuCommType} onChange={(e) => setFuCommType(e.target.value)} className={inputCls}>
                {commTypes.map((ct) => (
                  <option key={ct} value={ct}>
                    {ct}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reference Type" id="fu-rtype">
              <select id="fu-rtype" value={fuRefType} onChange={(e) => setFuRefType(e.target.value)} className={inputCls}>
                <option value="Order">Order</option>
                <option value="Invoice">Invoice</option>
                <option value="Dispatch">Dispatch</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            <Field label="Reference Doc No" id="fu-rid">
              <input id="fu-rid" placeholder="INV-2627-0001" value={fuRefId} onChange={(e) => setFuRefId(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Scheduled Date" id="fu-date" required error={fuErrors.date}>
              <input id="fu-date" type="date" value={fuDate} onChange={(e) => setFuDate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Next Follow-up Reminder" id="fu-next">
              <input id="fu-next" type="date" value={fuNextDate} onChange={(e) => setFuNextDate(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Priority" id="fu-prio">
              <select id="fu-prio" value={fuPriority} onChange={(e) => setFuPriority(e.target.value)} className={inputCls}>
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
              </select>
            </Field>
          </div>
          <Field label="Discussion Summary" id="fu-disc" required error={fuErrors.discussion}>
            <textarea
              id="fu-disc"
              rows={2}
              value={fuDiscussion}
              onChange={(e) => {
                setFuDiscussion(e.target.value);
                if (fuErrors.discussion) setFuErrors({ ...fuErrors, discussion: '' });
              }}
              className={inputCls}
            />
          </Field>
          <Field label="Outcome / Commitment" id="fu-out">
            <input id="fu-out" value={fuOutcome} onChange={(e) => setFuOutcome(e.target.value)} className={inputCls} />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setFuModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Follow-up
            </button>
          </div>
        </form>
      </Modal>

      {/* Log Activity Modal */}
      <Modal
        open={activityTarget !== null}
        title={`Log Follow-up Activity · ${activityTarget?.party_name || ''}`}
        onClose={() => setActivityTarget(null)}
      >
        <form onSubmit={handleLogActivity} className="space-y-4">
          <Field label="Conversation Details" id="act-disc" required>
            <textarea id="act-disc" required rows={3} value={actDisc} onChange={(e) => setActDisc(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Outcome" id="act-out" required>
            <input id="act-out" required value={actOutcome} onChange={(e) => setActOutcome(e.target.value)} className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Updated Status" id="act-st">
              <select id="act-st" value={actStatus} onChange={(e) => setActStatus(e.target.value)} className={inputCls}>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
              </select>
            </Field>
            {actStatus !== 'Completed' && (
              <Field label="Next Reminder Date" id="act-next">
                <input id="act-next" type="date" value={actNextDate} onChange={(e) => setActNextDate(e.target.value)} className={inputCls} />
              </Field>
            )}
          </div>
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
            <button type="button" onClick={() => setActivityTarget(null)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Activity
            </button>
          </div>
        </form>
      </Modal>

      {/* New Complaint Modal */}
      <Modal open={cmpModal} title="Register Party Complaint / Grievance" onClose={() => setCmpModal(false)}>
        <form onSubmit={handleCreateComplaint} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Party" id="cmp-party" required error={cmpErrors.party_id}>
              <select id="cmp-party" value={cmpPartyId} onChange={(e) => setCmpPartyId(e.target.value)} className={inputCls}>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority" id="cmp-prio">
              <select id="cmp-prio" value={cmpPriority} onChange={(e) => setCmpPriority(e.target.value)} className={inputCls}>
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
              </select>
            </Field>
          </div>
          <Field label="Subject" id="cmp-sub" required error={cmpErrors.subject}>
            <input
              id="cmp-sub"
              value={cmpSubject}
              onChange={(e) => {
                setCmpSubject(e.target.value);
                if (cmpErrors.subject) setCmpErrors({ ...cmpErrors, subject: '' });
              }}
              className={inputCls}
            />
          </Field>
          <Field label="Description" id="cmp-desc" required error={cmpErrors.description}>
            <textarea
              id="cmp-desc"
              rows={3}
              value={cmpDesc}
              onChange={(e) => {
                setCmpDesc(e.target.value);
                if (cmpErrors.description) setCmpErrors({ ...cmpErrors, description: '' });
              }}
              className={inputCls}
            />
          </Field>
          <div className="pt-3 border-t erp-border flex justify-end gap-2">
            <button type="button" onClick={() => setCmpModal(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Submit Complaint
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
