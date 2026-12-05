import React, { useEffect } from 'react';

function formatTimestamp(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function statusClass(status) {
  switch (status) {
    case 'approved':
    case 'completed':
      return 'history-status-ok';
    case 'pending':
      return 'history-status-pending';
    case 'rejected':
    case 'error':
      return 'history-status-danger';
    default:
      return 'history-status-neutral';
  }
}

export default function HistoryDrawer({
  open,
  onClose,
  runs,
  activeRunId,
  onSelectRun,
  onClearHistory,
  t,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose} role="presentation">
      <aside
        className="history-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t.historyTitle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header">
          <div className="drawer-title-row">
            <h2>{t.historyTitle}</h2>
            <span className="badge badge-cyan">{runs.length}</span>
          </div>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label={t.historyCloseLabel}
          >
            ×
          </button>
        </div>

        <div className="drawer-body">
          {runs.length === 0 ? (
            <p className="muted history-empty">{t.historyEmpty}</p>
          ) : (
            <ul className="history-list">
              {runs.map((run) => {
                const label = t.historyStatuses?.[run.status] || run.status;
                const isActive = run.id === activeRunId;
                return (
                  <li key={run.id}>
                    <button
                      type="button"
                      className={`history-item ${isActive ? 'active' : ''}`}
                      onClick={() => onSelectRun(run)}
                    >
                      <div className="history-item-meta">
                        <span className={`history-status ${statusClass(run.status)}`}>{label}</span>
                        <span className="history-time">{formatTimestamp(run.timestamp)}</span>
                      </div>
                      <div className="history-prompt">{run.prompt}</div>
                      <div className="history-item-foot">
                        <span>
                          {Array.isArray(run.events) ? run.events.length : 0} {t.historyEventsLabel}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {runs.length > 0 && (
          <div className="drawer-footer">
            <button type="button" className="btn btn-reject drawer-clear-btn" onClick={onClearHistory}>
              {t.historyClearButton}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
