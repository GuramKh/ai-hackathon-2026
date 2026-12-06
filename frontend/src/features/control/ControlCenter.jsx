import React, { useCallback, useEffect, useState } from 'react';
import {
  createMandate,
  fetchApprovals,
  fetchAuditLog,
  fetchDisputePackage,
  fetchMandates,
  fetchPayments,
  openDispute,
  reconcilePayments,
  requestRefund,
  resolveApproval,
  revokeMandate,
  simulateBankEvent,
} from '../../api/client.js';
import { formatMoney, localizeRiskReason } from '../../i18n/translations.js';

const CATEGORIES = ['vendor_invoice', 'tax', 'payroll', 'contractor_crypto', 'transfer'];
const POLL_MS = 5000;

const STATUS_CLASS = {
  submitted: 'risk-medium',
  settled: 'risk-low',
  rejected: 'risk-high',
  refund_requested: 'risk-medium',
  refunded: 'risk-auto',
  refund_denied: 'risk-high',
  disputed: 'risk-escalated',
};

function formatDateTime(iso, lang) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(lang === 'ka' ? 'ka-GE' : 'en-GB', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

function downloadJson(fileName, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const emptyForm = () => ({
  description: '',
  gelPerTransaction: '1000',
  gelTotal: '3000',
  solPerTransaction: '',
  solTotal: '',
  categories: ['vendor_invoice'],
  payees: '',
  expiresInHours: '24',
});

function ErrorLine({ message }) {
  if (!message) return null;
  return (
    <div className="invoice-error" role="alert">
      {message}
    </div>
  );
}

function MandateTab({ c, lang, mandates, onChanged }) {
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = mandates?.active || null;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toggleCategory = (cat) =>
    setForm((f) => ({
      ...f,
      categories: f.categories.includes(cat) ? f.categories.filter((x) => x !== cat) : [...f.categories, cat],
    }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const limits = {};
      if (form.gelPerTransaction || form.gelTotal) {
        limits.GEL = { perTransaction: Number(form.gelPerTransaction), total: Number(form.gelTotal) };
      }
      if (form.solPerTransaction || form.solTotal) {
        limits.SOL = { perTransaction: Number(form.solPerTransaction), total: Number(form.solTotal) };
      }
      await createMandate({
        description: form.description,
        limits,
        allowedCategories: form.categories,
        allowedPayees: form.payees.split(/[\s,;]+/).filter(Boolean),
        expiresAt: new Date(Date.now() + Number(form.expiresInHours) * 3600 * 1000).toISOString(),
      });
      setForm(emptyForm());
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!active) return;
    setBusy(true);
    setError('');
    try {
      await revokeMandate(active.mandateId);
      await onChanged();
    } catch (err) {
      setError(err.message);
      // The mandate may no longer exist (e.g. backend restarted; mandates are in-memory), so resync.
      await onChanged().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="control-tab">
      <p className="muted control-intro">{c.mandateIntro}</p>
      {active ? (
        <div className="mandate-active">
          <div className="mandate-head">
            <span className="risk-pill risk-low">{c.mandateActive}</span>
            <code>{active.mandateId}</code>
            <span className="muted">
              {c.mandateExpires}: {formatDateTime(active.expiresAt, lang)}
            </span>
          </div>
          <p className="mandate-desc">“{active.description}”</p>
          {Object.entries(active.limits).map(([ccy, limit]) => {
            const spent = active.spent?.[ccy] || 0;
            const pct = Math.min(100, Math.round((spent / limit.total) * 100));
            return (
              <div key={ccy} className="mandate-limit">
                <div className="mandate-limit-row">
                  <strong>{ccy}</strong>
                  <span>
                    {c.mandateSpent}: {formatMoney(spent, ccy)} / {formatMoney(limit.total, ccy)} · {c.mandatePerTx}:{' '}
                    {formatMoney(limit.perTransaction, ccy)}
                  </span>
                </div>
                <div
                  className="mandate-bar"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${ccy} ${c.mandateSpent}`}
                >
                  <span style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
          <p className="muted">
            {c.mandateCategories}: {active.allowedCategories.map((cat) => c.categoryLabels[cat] || cat).join(', ')}
            {active.allowedPayees.length > 0 && (
              <>
                <br />
                {c.mandatePayees}: {active.allowedPayees.join(', ')}
              </>
            )}
          </p>
          <details className="trace-details">
            <summary>{c.mandateSignature}</summary>
            <pre>{JSON.stringify({ mandateId: active.mandateId, userAuthorization: active.userAuthorization }, null, 2)}</pre>
          </details>
          <button type="button" className="btn btn-reject" onClick={revoke} disabled={busy}>
            {c.mandateRevoke}
          </button>
        </div>
      ) : (
        <p className="mandate-none">{c.mandateNone}</p>
      )}

      <form className="mandate-form" onSubmit={submit}>
        <h3>{active ? c.mandateReplaceTitle : c.mandateCreateTitle}</h3>
        <label className="field">
          <span>{c.mandateDescription}</span>
          <input
            type="text"
            value={form.description}
            onChange={set('description')}
            maxLength={300}
            required
            placeholder={c.mandateDescriptionPlaceholder}
          />
        </label>
        <div className="field-grid">
          <label className="field">
            <span>{c.mandateGelPerTx}</span>
            <input type="number" min="0" step="0.01" value={form.gelPerTransaction} onChange={set('gelPerTransaction')} />
          </label>
          <label className="field">
            <span>{c.mandateGelTotal}</span>
            <input type="number" min="0" step="0.01" value={form.gelTotal} onChange={set('gelTotal')} />
          </label>
          <label className="field">
            <span>{c.mandateSolPerTx}</span>
            <input type="number" min="0" step="0.0001" value={form.solPerTransaction} onChange={set('solPerTransaction')} />
          </label>
          <label className="field">
            <span>{c.mandateSolTotal}</span>
            <input type="number" min="0" step="0.0001" value={form.solTotal} onChange={set('solTotal')} />
          </label>
        </div>
        <fieldset className="field">
          <legend>{c.mandateCategories}</legend>
          <div className="category-chips">
            {CATEGORIES.map((cat) => (
              <label key={cat} className="category-chip">
                <input type="checkbox" checked={form.categories.includes(cat)} onChange={() => toggleCategory(cat)} />
                {c.categoryLabels[cat]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field">
          <span>{c.mandatePayeesInput}</span>
          <input type="text" value={form.payees} onChange={set('payees')} placeholder="GE29TB7777777777777777" />
        </label>
        <label className="field">
          <span>{c.mandateExpiry}</span>
          <select value={form.expiresInHours} onChange={set('expiresInHours')}>
            <option value="1">{c.expiry1h}</option>
            <option value="24">{c.expiry24h}</option>
            <option value="168">{c.expiry7d}</option>
            <option value="720">{c.expiry30d}</option>
          </select>
        </label>
        <ErrorLine message={error} />
        <button type="submit" className="btn btn-primary" disabled={busy || !form.description.trim()}>
          {c.mandateSign}
        </button>
      </form>
    </div>
  );
}

function PaymentRow({ payment, c, lang, onChanged }) {
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canRefund = ['submitted', 'settled'].includes(payment.status);
  const canDispute = ['submitted', 'settled', 'refund_denied'].includes(payment.status);
  const canSimulate = payment.status === 'submitted';

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      setAction(null);
      setReason('');
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitReason = (e) => {
    e.preventDefault();
    run(() =>
      action === 'refund' ? requestRefund(payment.paymentId, { reason }) : openDispute(payment.paymentId, { reason }),
    );
  };

  const download = () =>
    run(async () => {
      const pkg = await fetchDisputePackage(payment.paymentId);
      downloadJson(`dispute-package-${payment.paymentId}.json`, pkg);
    });

  return (
    <li className="payment-row">
      <div className="payment-main">
        <div>
          <code>{payment.paymentId}</code>{' '}
          <span className={`risk-pill ${STATUS_CLASS[payment.status] || 'risk-medium'}`}>
            {c.paymentStatuses[payment.status] || payment.status}
          </span>{' '}
          {payment.origin === 'mcp' && <span className="risk-pill risk-escalated">MCP</span>}
        </div>
        <strong>{formatMoney(payment.amount, payment.currency)}</strong>
      </div>
      <div className="muted payment-meta">
        {c.categoryLabels[payment.category] || payment.category} · {String(payment.rail).toUpperCase()} ·{' '}
        {payment.agentPresence === 'human_present' ? c.humanPresent : c.humanNotPresent} ·{' '}
        {formatDateTime(payment.createdAt, lang)}
        {payment.payees?.length > 0 && <> · {payment.payees.join(', ')}</>}
      </div>
      {payment.refund?.merchantNote && <div className="payment-note">{payment.refund.merchantNote}</div>}
      <details className="trace-details">
        <summary>{c.paymentHistory}</summary>
        <ol className="payment-history">
          {payment.history.map((h, i) => (
            <li key={`${h.status}-${i}`}>
              <span className={`risk-pill ${STATUS_CLASS[h.status] || 'risk-medium'}`}>
                {c.paymentStatuses[h.status] || h.status}
              </span>{' '}
              {formatDateTime(h.at, lang)} · {h.source}
              {h.note ? ` — ${h.note}` : ''}
            </li>
          ))}
        </ol>
      </details>
      <div className="payment-actions">
        {canSimulate && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => run(() => simulateBankEvent(payment.paymentId, 'payment.rejected'))}
          >
            {c.simulateReject}
          </button>
        )}
        {canRefund && (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setAction(action === 'refund' ? null : 'refund')}>
            {c.refund}
          </button>
        )}
        {canDispute && (
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setAction(action === 'dispute' ? null : 'dispute')}>
            {c.dispute}
          </button>
        )}
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={download}>
          {c.disputePackage}
        </button>
      </div>
      {action && (
        <form className="reason-form" onSubmit={submitReason}>
          <label className="field">
            <span>{action === 'refund' ? c.refundReason : c.disputeReason}</span>
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} required autoFocus />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || reason.trim().length < 5}>
            {action === 'refund' ? c.refundSubmit : c.disputeSubmit}
          </button>
        </form>
      )}
      <ErrorLine message={error} />
    </li>
  );
}

function PaymentsTab({ c, lang, payments, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reconcile = async () => {
    setBusy(true);
    setError('');
    try {
      await reconcilePayments();
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="control-tab">
      <div className="control-toolbar">
        <p className="muted control-intro">{c.paymentsIntro}</p>
        <button type="button" className="btn btn-ghost" onClick={reconcile} disabled={busy}>
          {c.reconcile}
        </button>
      </div>
      <ErrorLine message={error} />
      {payments.length === 0 ? (
        <p className="muted">{c.paymentsEmpty}</p>
      ) : (
        <ul className="payment-list">
          {payments.map((p) => (
            <PaymentRow key={p.paymentId} payment={p} c={c} lang={lang} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ApprovalsTab({ c, lang, approvals, onChanged }) {
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const decide = async (approvalId, decision) => {
    setBusyId(approvalId);
    setError('');
    try {
      await resolveApproval(approvalId, {
        decision,
        reason: decision === 'approve' ? 'Approved in control center' : 'Rejected in control center',
      });
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };
  return (
    <div className="control-tab">
      <p className="muted control-intro">{c.approvalsIntro}</p>
      <ErrorLine message={error} />
      {approvals.length === 0 ? (
        <p className="muted">{c.approvalsEmpty}</p>
      ) : (
        <ul className="payment-list">
          {approvals.map((a) => {
            const cls = a.authorization?.classification;
            return (
              <li key={a.approvalId} className="payment-row">
                <div className="payment-main">
                  <div>
                    <code>{a.approvalId}</code>{' '}
                    <span className="risk-pill risk-escalated">{a.origin === 'mcp' ? c.originMcp : c.originAgent}</span>{' '}
                    {a.risk?.level && <span className={`risk-pill risk-${a.risk.level}`}>{a.risk.level.toUpperCase()}</span>}
                  </div>
                  <strong>{cls && cls.currency ? formatMoney(cls.amount, cls.currency) : a.toolName}</strong>
                </div>
                <div className="muted payment-meta">
                  {a.toolName} · {formatDateTime(a.createdAt, lang)}
                  {cls?.payees?.length > 0 && <> · {cls.payees.join(', ')}</>}
                </div>
                <ul className="approval-reasons">
                  {(a.risk?.reasons || []).map((r, i) => (
                    <li key={i}>{localizeRiskReason(r, lang)}</li>
                  ))}
                </ul>
                <details className="trace-details">
                  <summary>{c.approvalArgs}</summary>
                  <pre>{JSON.stringify(a.args, null, 2)}</pre>
                </details>
                <div className="payment-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busyId === a.approvalId}
                    onClick={() => decide(a.approvalId, 'approve')}
                  >
                    {c.approve}
                  </button>
                  <button
                    type="button"
                    className="btn btn-reject"
                    disabled={busyId === a.approvalId}
                    onClick={() => decide(a.approvalId, 'reject')}
                  >
                    {c.reject}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function AuditTab({ c, lang, audit }) {
  const verification = audit?.verification;
  const entries = audit?.entries || [];
  return (
    <div className="control-tab">
      <div className="control-toolbar">
        <p className="muted control-intro">{c.auditIntro}</p>
        {verification && (
          <span className={`risk-pill ${verification.valid ? 'risk-low' : 'risk-high'}`}>
            {verification.valid ? c.auditValid : `${c.auditBroken} #${verification.brokenAt}`} · {verification.count}
          </span>
        )}
      </div>
      {verification?.headHash && (
        <p className="muted audit-head">
          {c.auditHead}: <code>{verification.headHash.slice(0, 16)}…</code> ·{' '}
          {audit.persistedTo === 'jsonl' ? c.auditPersisted : c.auditMemory}
        </p>
      )}
      {entries.length === 0 ? (
        <p className="muted">{c.auditEmpty}</p>
      ) : (
        <ol className="audit-list">
          {[...entries].reverse().map((e) => (
            <li key={e.seq} className="audit-row">
              <span className="audit-seq">#{e.seq}</span>
              <span className={`event-badge ${/firewall|blocked|failed|rejected/.test(e.type) ? 'ev-danger' : 'ev-neutral'}`}>
                {e.type}
              </span>
              <span className="muted">{e.actor}</span>
              <span className="trace-time">{formatDateTime(e.timestamp, lang)}</span>
              <details className="trace-details audit-details">
                <summary>
                  <code>{String(e.hash).slice(0, 10)}</code>
                </summary>
                <pre>{JSON.stringify(e, null, 2)}</pre>
              </details>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default function ControlCenter({ t, lang, refreshKey, onPaymentsChanged }) {
  const c = t.control;
  const [tab, setTab] = useState('mandate');
  const [mandates, setMandates] = useState(null);
  const [payments, setPayments] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [audit, setAudit] = useState(null);
  const [error, setError] = useState('');
  const loadError = c.loadError;

  const refresh = useCallback(async () => {
    const results = await Promise.allSettled([fetchMandates(), fetchPayments(), fetchApprovals('pending'), fetchAuditLog(150)]);
    const [m, p, a, l] = results;
    if (m.status === 'fulfilled') setMandates(m.value);
    if (p.status === 'fulfilled') setPayments(p.value.payments || []);
    if (a.status === 'fulfilled') setApprovals(a.value.approvals || []);
    if (l.status === 'fulfilled') setAudit(l.value);
    const failed = results.find((r) => r.status === 'rejected');
    setError(failed ? `${loadError} ${failed.reason?.message || ''}`.trim() : '');
  }, [loadError]);

  const refreshAndNotify = useCallback(async () => {
    await refresh();
    onPaymentsChanged?.();
  }, [refresh, onPaymentsChanged]);

  useEffect(() => {
    refresh();
  }, [refresh, refreshKey]);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  const tabs = [
    ['mandate', c.tabMandate, mandates?.active ? '●' : null],
    ['payments', c.tabPayments, payments.length || null],
    ['approvals', c.tabApprovals, approvals.length || null],
    ['audit', c.tabAudit, audit?.verification?.valid === false ? '!' : null],
  ];

  return (
    <section className="panel control-panel" aria-labelledby="control-title">
      <div className="panel-header">
        <h2 id="control-title">{c.title}</h2>
        <span className="muted control-subtitle">{c.subtitle}</span>
      </div>
      <div className="control-tabs" role="tablist" aria-label={c.title}>
        {tabs.map(([id, label, badge]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`control-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`control-panel-${id}`}
            className={`control-tab-btn ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
            {badge != null && <span className="badge badge-neutral">{badge}</span>}
          </button>
        ))}
      </div>
      <ErrorLine message={error} />
      <div role="tabpanel" id={`control-panel-${tab}`} aria-labelledby={`control-tab-${tab}`}>
        {tab === 'mandate' && <MandateTab c={c} lang={lang} mandates={mandates} onChanged={refreshAndNotify} />}
        {tab === 'payments' && <PaymentsTab c={c} lang={lang} payments={payments} onChanged={refreshAndNotify} />}
        {tab === 'approvals' && <ApprovalsTab c={c} lang={lang} approvals={approvals} onChanged={refreshAndNotify} />}
        {tab === 'audit' && <AuditTab c={c} lang={lang} audit={audit} />}
      </div>
    </section>
  );
}
