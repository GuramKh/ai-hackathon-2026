import React from 'react';
import { localizeTraceEvent } from '../../i18n/translations.js';

const EVENT_BADGE_CLASS = {
  run_started: 'ev-neutral',
  plan: 'ev-cyan',
  tool_call: 'ev-blue',
  tool_result: 'ev-emerald',
  risk_alert: 'ev-danger',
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
          {events.map((ev, index) => (
            <li key={`${ev.seq || index}-${ev.type}`} className="trace-item">
              <div className="trace-item-head">
                <span className={`event-badge ${EVENT_BADGE_CLASS[ev.type] || 'ev-neutral'}`}>
                  {t.eventLabels?.[ev.type] || ev.type}
                </span>
                <span className="trace-time">{formatTime(ev.timestamp)}</span>
              </div>
              <div className="trace-summary">{localizeTraceEvent(ev, lang)}</div>
              <details className="trace-details">
                <summary>{t.payloadToggle}</summary>
                <pre>{JSON.stringify(ev, null, 2)}</pre>
              </details>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
