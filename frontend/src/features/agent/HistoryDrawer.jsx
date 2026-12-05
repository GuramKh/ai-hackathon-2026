import React, { useEffect, useRef, useState } from 'react';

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
    case 'failed':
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
  const [selectedIds, setSelectedIds] = useState(() => new Set(runs.map((r) => r.id)));
  const knownIdsRef = useRef(new Set(runs.map((r) => r.id)));

  useEffect(() => {
    const currentIds = new Set(runs.map((r) => r.id));
    setSelectedIds((prev) => {
      const next = new Set();
      for (const id of currentIds) {
        if (prev.has(id) || !knownIdsRef.current.has(id)) {
          next.add(id);
        }
      }
      return next;
    });
    knownIdsRef.current = currentIds;
  }, [runs]);

  const backdropRef = useRef(null);
  const drawerRef = useRef(null);
  const closeBtnRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement;
    closeBtnRef.current?.focus();

    // Make the rest of the page inert while the modal drawer is open.
    const siblings = Array.from(backdropRef.current?.parentElement?.children || []).filter(
      (el) => el !== backdropRef.current && !el.hasAttribute('inert'),
    );
    siblings.forEach((el) => el.setAttribute('inert', ''));

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusable = Array.from(
        drawerRef.current.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = drawerRef.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      siblings.forEach((el) => el.removeAttribute('inert'));
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const selectedRuns = runs.filter((r) => selectedIds.has(r.id));
  const selectedCount = selectedRuns.length;

  const toggleRunSelection = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(new Set(runs.map((r) => r.id)));
  };

  const handleDeselectAll = () => {
    setSelectedIds(new Set());
  };

  const handleExportAuditLog = () => {
    if (selectedRuns.length === 0) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      totalRuns: runs.length,
      selectedCount: selectedRuns.length,
      runs: selectedRuns.map((r) => ({
        id: r.id,
        timestamp: r.timestamp,
        status: r.status,
        prompt: r.prompt,
        reply: r.reply,
        approval: r.activeApproval || null,
        riskEvaluations: (r.events || [])
          .filter((ev) => ev.risk || ev.approval?.risk)
          .map((ev) => ({
            seq: ev.seq,
            type: ev.type,
            toolName: ev.toolName || ev.approval?.toolName || null,
            risk: ev.risk || ev.approval?.risk,
          })),
        events: r.events || [],
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.href = url;
    link.download = `finpilot-audit-log-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="drawer-backdrop" onClick={onClose} role="presentation" ref={backdropRef}>
      <aside
        ref={drawerRef}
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
            ref={closeBtnRef}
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
            <>
              <div className="history-selection-bar">
                <div className="history-selection-actions">
                  <button
                    type="button"
                    className="history-sel-btn"
                    onClick={handleSelectAll}
                    disabled={selectedCount === runs.length}
                  >
                    {t.historySelectAll}
                  </button>
                  <button
                    type="button"
                    className="history-sel-btn"
                    onClick={handleDeselectAll}
                    disabled={selectedCount === 0}
                  >
                    {t.historyDeselectAll}
                  </button>
                </div>
                <span className="history-sel-count">
                  {selectedCount} / {runs.length} {t.historySelectedLabel}
                </span>
              </div>

              <ul className="history-list">
                {runs.map((run) => {
                  const label = t.historyStatuses?.[run.status] || run.status;
                  const isActive = run.id === activeRunId;
                  const isSelected = selectedIds.has(run.id);
                  return (
                    <li key={run.id}>
                      <div className={`history-item ${isActive ? 'active' : ''}`}>
                        <label
                          className="history-checkbox-wrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            className="history-checkbox"
                            checked={isSelected}
                            onChange={() => toggleRunSelection(run.id)}
                            aria-label={run.prompt || run.id}
                          />
                        </label>
                        <button
                          type="button"
                          className="history-item-main"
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
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        <div className="drawer-footer">
          <button
            type="button"
            className="btn btn-secondary drawer-action-btn"
            onClick={handleExportAuditLog}
            disabled={selectedCount === 0}
          >
            {t.historyExportButton} ({selectedCount})
          </button>
          {runs.length > 0 && (
            <button type="button" className="btn btn-reject drawer-clear-btn" onClick={onClearHistory}>
              {t.historyClearButton}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
