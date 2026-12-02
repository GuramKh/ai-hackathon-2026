import React from 'react';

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

function summarizeEvent(ev) {
  switch (ev.type) {
    case 'run_started':
      return `Run ${ev.runId} started (TBC: ${ev.tbcMode}, LLM: ${ev.llmProvider})`;
    case 'plan':
      return ev.message || `Step ${ev.step} plan`;
    case 'tool_call':
      return `Calling ${ev.toolName}${ev.requiresApproval ? ' [APPROVAL REQUIRED]' : ''}`;
    case 'tool_result':
      return `${ev.toolName} ${ev.ok ? 'succeeded' : 'failed'}`;
    case 'risk_alert':
      return ev.alert?.title || 'Treasury risk detected';
    case 'approval_required':
      return `Paused for HITL approval (${ev.approval?.approvalId}) — ${ev.approval?.toolName}`;
    case 'approval_resolved':
      return `Approval ${ev.approvalId} ${ev.decision === 'approve' ? 'APPROVED' : 'REJECTED'}${ev.reason ? `: ${ev.reason}` : ''}`;
    case 'assistant_message':
      return ev.content ? ev.content.slice(0, 140) + (ev.content.length > 140 ? '…' : '') : 'Assistant response';
    case 'run_completed':
      return `Run finished (${ev.status})`;
    case 'error':
      return ev.message || 'Execution error';
    default:
      return ev.type;
  }
}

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

export default function TraceTimeline({ events, t }) {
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
                  {ev.type}
                </span>
                <span className="trace-time">{formatTime(ev.timestamp)}</span>
              </div>
              <div className="trace-summary">{summarizeEvent(ev)}</div>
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
