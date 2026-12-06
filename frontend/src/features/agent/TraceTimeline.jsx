import React from 'react';
import { localizeRiskReason, localizeTraceEvent } from '../../i18n/translations.js';

const EVENT_BADGE_CLASS = {
  run_started: 'ev-neutral',
  plan: 'ev-cyan',
  tool_call: 'ev-blue',
  tool_result: 'ev-emerald',
  risk_alert: 'ev-danger',
  firewall_alert: 'ev-danger',
  risk_auto_approved: 'ev-auto',
  approval_required: 'ev-warning',
  approval_resolved: 'ev-purple',
  assistant_message: 'ev-cyan',
  run_completed: 'ev-neutral',
  error: 'ev-danger',
};

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function TraceTimeline({ events, lang, t }) {
  return (
    <section className="panel trace-panel">
      <div className="panel-header">
        <h2>{t.traceTitle}</h2>
        <span className="badge badge-neutral">{events.length}</span>
      </div>

      {events.length === 0 ? (
        <p className="muted">{t.traceEmpty}</p>
      ) : (
        <ol className="trace-list">
          {events.map((ev, index) => {
            const evRisk = ev.risk || ev.approval?.risk || null;
            return (
              <li key={`${ev.seq || index}-${ev.type}`} className="trace-item">
                <div className="trace-item-head">
                  <div className="trace-badges">
                    <span className={`event-badge ${EVENT_BADGE_CLASS[ev.type] || 'ev-neutral'}`}>
                      {t.eventLabels?.[ev.type] || ev.type}
                    </span>
                    {evRisk?.level && (
                      <span className={`risk-pill risk-${evRisk.level}`}>
                        {t.riskLevelLabels?.[evRisk.level] || evRisk.level.toUpperCase()}
                      </span>
                    )}
                    {(ev.type === 'risk_auto_approved' ||
                      (ev.type === 'tool_call' && ev.requiresApproval && evRisk?.autoApprove)) && (
                      <span className="risk-pill risk-auto">
                        {t.riskAutoApprovedLabel}
                      </span>
                    )}
                    {evRisk?.escalated && (
                      <span className="risk-pill risk-escalated">
                        {t.riskEscalatedLabel}
                      </span>
                    )}
                  </div>
                  <span className="trace-time">{formatTime(ev.timestamp)}</span>
                </div>
                <div className="trace-summary">{localizeTraceEvent(ev, lang)}</div>
                {ev.type === 'risk_auto_approved' && evRisk?.reasons?.length > 0 && (
                  <div className="trace-risk-reason">{localizeRiskReason(evRisk.reasons[0], lang)}</div>
                )}
                <details className="trace-details">
                  <summary>{t.payloadToggle}</summary>
                  <pre>{JSON.stringify(ev, null, 2)}</pre>
                </details>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
