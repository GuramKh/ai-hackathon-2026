import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchAccountsOverview,
  fetchHealth,
  fetchSolanaOverview,
  requestSolanaAirdrop,
  resolveApproval,
  streamAgentRun,
} from './api/client.js';
import AccountCards from './features/treasury/AccountCards.jsx';
import ControlCenter from './features/control/ControlCenter.jsx';
import ApprovalCard from './features/approvals/ApprovalCard.jsx';
import InvoiceUploadCard from './features/invoices/InvoiceUploadCard.jsx';
import HistoryDrawer from './features/agent/HistoryDrawer.jsx';
import MarkdownSummary from './features/agent/MarkdownSummary.jsx';
import TraceTimeline from './features/agent/TraceTimeline.jsx';
import { COPY } from './i18n/translations.js';

const HISTORY_STORAGE_KEY = 'finpilot.runHistory.v1';
const HISTORY_CLEARED_KEY = 'finpilot.runHistory.clearedAt';
const LANG_STORAGE_KEY = 'finpilot.lang';
const MAX_HISTORY_RUNS = 25;

function loadSavedLang() {
  try {
    return localStorage.getItem(LANG_STORAGE_KEY) === 'ka' ? 'ka' : 'en';
  } catch {
    return 'en';
  }
}

function readStoredHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readHistoryClearedAt() {
  try {
    return Number(localStorage.getItem(HISTORY_CLEARED_KEY)) || 0;
  } catch {
    return 0;
  }
}

function entryVersion(entry) {
  return Date.parse(entry?.updatedAt || entry?.timestamp || '') || 0;
}

function entryStartedAt(entry) {
  return Date.parse(entry?.timestamp || '') || 0;
}

/**
 * Merges run histories from this tab and from storage (written by other tabs): per run id the
 * most recently updated entry wins, runs older than the last "Clear history" are dropped.
 */
function mergeHistories(primary, secondary, clearedAt = 0) {
  const byId = new Map();
  for (const entry of [...primary, ...secondary]) {
    if (!entry?.id) continue;
    const existing = byId.get(entry.id);
    if (
      !existing ||
      entryVersion(entry) > entryVersion(existing) ||
      (entryVersion(entry) === entryVersion(existing) &&
        existing.status === 'pending' &&
        entry.status !== 'pending')
    ) {
      byId.set(entry.id, entry);
    }
  }
  return [...byId.values()]
    .filter((entry) => entryVersion(entry) > clearedAt)
    .sort((a, b) => entryStartedAt(b) - entryStartedAt(a))
    .slice(0, MAX_HISTORY_RUNS);
}

function loadSavedHistory() {
  const now = new Date().toISOString();
  // A run still "pending" without an approval was interrupted (reload, closed tab) and will never finish.
  return mergeHistories(readStoredHistory(), [], readHistoryClearedAt()).map((entry) =>
    entry.status === 'pending' && !entry.activeApproval
      ? { ...entry, status: 'cancelled', updatedAt: now }
      : entry,
  );
}

function sameHistory(a, b) {
  return a.length === b.length && a.every((entry, i) => entry === b[i]);
}

export default function App() {
  const [lang, setLang] = useState(loadSavedLang);
  const t = COPY[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = COPY[lang].docTitle;
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors (private mode / quota)
    }
  }, [lang]);

  const [health, setHealth] = useState(null);
  const [overview, setOverview] = useState(null);
  const [overviewError, setOverviewError] = useState('');
  const [solanaOverview, setSolanaOverview] = useState(null);
  const [solanaError, setSolanaError] = useState('');
  const [airdropBusy, setAirdropBusy] = useState(false);
  const [backendError, setBackendError] = useState('');
  const [loadingOverview, setLoadingOverview] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [events, setEvents] = useState([]);
  const [reply, setReply] = useState('');
  const [activeApproval, setActiveApproval] = useState(null);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [runHistory, setRunHistory] = useState(loadSavedHistory);
  const [activeRunId, setActiveRunId] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [invoiceResetKey, setInvoiceResetKey] = useState(0);
  const [invoicePaymentCheckKey, setInvoicePaymentCheckKey] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const [controlRefreshKey, setControlRefreshKey] = useState(0);

  const abortRef = useRef(null);
  const activeRunIdRef = useRef(null);
  const commandInputRef = useRef(null);
  const errorSourceRef = useRef(null);

  // Persist history, merging in whatever other tabs have written since.
  useEffect(() => {
    try {
      const merged = mergeHistories(runHistory, readStoredHistory(), readHistoryClearedAt());
      const serialized = JSON.stringify(merged);
      if (localStorage.getItem(HISTORY_STORAGE_KEY) !== serialized) {
        localStorage.setItem(HISTORY_STORAGE_KEY, serialized);
      }
      if (!sameHistory(merged, runHistory)) setRunHistory(merged);
    } catch {
      // Ignore storage quota errors
    }
  }, [runHistory]);

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== null && e.key !== HISTORY_STORAGE_KEY && e.key !== HISTORY_CLEARED_KEY) return;
      setRunHistory((prev) => {
        const merged = mergeHistories(prev, readStoredHistory(), readHistoryClearedAt());
        return sameHistory(merged, prev) ? prev : merged;
      });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const upsertRunHistory = useCallback((entry) => {
    const stamped = { ...entry, updatedAt: new Date().toISOString() };
    setRunHistory((prev) => mergeHistories([stamped, ...prev.filter((r) => r.id !== entry.id)], []));
  }, []);

  const patchRunHistory = useCallback((id, patch) => {
    setRunHistory((prev) => {
      const existing = prev.find((r) => r.id === id);
      if (!existing) return prev;
      const updated = { ...existing, ...patch(existing), updatedAt: new Date().toISOString() };
      return prev.map((r) => (r.id === id ? updated : r));
    });
  }, []);

  // Errors from agent runs/approvals must not be cleared by an unrelated dashboard reload.
  const showError = useCallback((message, source = 'action') => {
    errorSourceRef.current = message ? source : null;
    setBackendError(message || '');
  }, []);

  // Return keyboard focus to the command input when a run ends and focus was lost.
  const wasRunningRef = useRef(false);
  useEffect(() => {
    if (wasRunningRef.current && !isRunning) {
      const active = document.activeElement;
      if (!active || active === document.body) commandInputRef.current?.focus();
    }
    wasRunningRef.current = isRunning;
  }, [isRunning]);

  // Read translations through a ref so switching language doesn't refetch the dashboard.
  const tRef = useRef(t);
  tRef.current = t;

  const loadDashboard = useCallback(async () => {
    const t = tRef.current;
    setLoadingOverview(true);
    try {
      // Load each source independently so one failure doesn't hide the others.
      const [h, ov, sol] = await Promise.allSettled([
        fetchHealth(),
        fetchAccountsOverview(),
        fetchSolanaOverview(),
      ]);

      setHealth(h.status === 'fulfilled' ? h.value : null);

      if (ov.status === 'fulfilled') {
        setOverview(ov.value);
        setOverviewError('');
      } else {
        setOverviewError(ov.reason?.message || t.offlineBanner);
      }

      if (sol.status === 'fulfilled') {
        setSolanaOverview(sol.value);
        setSolanaError('');
      } else {
        setSolanaError(sol.reason?.message || t.solanaUnavailable);
      }

      const firstFailure = [h, ov].find((r) => r.status === 'rejected');
      if (firstFailure) {
        showError(firstFailure.reason?.message || t.offlineBanner, 'dashboard');
      } else if (errorSourceRef.current === 'dashboard') {
        showError('');
      }
    } finally {
      setLoadingOverview(false);
    }
  }, [showError]);

  const handleSolanaAirdrop = async () => {
    setAirdropBusy(true);
    showError('');
    try {
      const result = await requestSolanaAirdrop(1);
      if (result?.overview) setSolanaOverview(result.overview);
    } catch (err) {
      showError(err.message);
    } finally {
      setAirdropBusy(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleNewInvoice = useCallback(() => {
    abortRef.current?.abort();
    setIsRunning(false);
    setPrompt('');
    setEvents([]);
    setReply('');
    setActiveApproval(null);
    setActiveRunId(null);
    activeRunIdRef.current = null;
    showError('');
  }, [showError]);

  const executePrompt = async (inputPrompt, { keepInvoice = false } = {}) => {
    const cleaned = inputPrompt.trim();
    if (!cleaned || isRunning) return;

    if (!keepInvoice) {
      setInvoiceResetKey((k) => k + 1);
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const timestamp = new Date().toISOString();
    activeRunIdRef.current = runId;
    setActiveRunId(runId);

    setPrompt(cleaned);
    setIsRunning(true);
    setEvents([]);
    setReply('');
    setActiveApproval(null);
    showError('');
    setAnnouncement(t.liveRunStarted);

    let latestEvents = [];
    let latestReply = '';
    let latestApproval = null;
    let latestStatus = 'pending';

    upsertRunHistory({
      id: runId,
      prompt: cleaned,
      timestamp,
      status: latestStatus,
      reply: '',
      activeApproval: null,
      events: [],
    });

    const isActiveRun = () => activeRunIdRef.current === runId;

    try {
      const finalRun = await streamAgentRun(cleaned, {
        lang,
        signal: controller.signal,
        onEvent: (ev) => {
          latestEvents = [...latestEvents, ev];
          setEvents(latestEvents);
          if (ev.type === 'approval_required' && ev.approval) {
            latestApproval = ev.approval;
            latestStatus = 'pending';
            setActiveApproval(ev.approval);
          }
          if (ev.type === 'assistant_message' && ev.content) {
            latestReply = ev.content;
            setReply(ev.content);
          }
        },
        onDone: (finalRun) => {
          if (finalRun?.reply) {
            latestReply = finalRun.reply;
            setReply(finalRun.reply);
          }
          if (finalRun?.pendingApproval) {
            latestApproval = finalRun.pendingApproval;
            setActiveApproval(finalRun.pendingApproval);
          }
          if (Array.isArray(finalRun?.trace) && finalRun.trace.length > 0) {
            latestEvents = finalRun.trace;
            setEvents(finalRun.trace);
          }
          const runStatus = finalRun?.status;
          latestStatus =
            latestApproval?.status === 'pending' || runStatus === 'awaiting_approval'
              ? 'pending'
              : runStatus === 'failed' || latestApproval?.status === 'failed'
                ? 'failed'
                : runStatus === 'cancelled'
                  ? 'cancelled'
                  : latestApproval?.status || 'completed';
          setAnnouncement(
            latestStatus === 'pending'
              ? t.liveApprovalRequired
              : latestStatus === 'failed' || latestStatus === 'cancelled'
                ? t.liveRunFailed
                : t.liveRunFinished,
          );
          upsertRunHistory({
            id: runId,
            prompt: cleaned,
            timestamp,
            status: latestStatus,
            reply: latestReply,
            activeApproval: latestApproval,
            events: latestEvents,
          });
        },
      });
      if (!finalRun && !controller.signal.aborted) {
        throw new Error(t.streamEndedError);
      }
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) {
        // Interrupted by a new invoice, a history selection or another run.
        upsertRunHistory({
          id: runId,
          prompt: cleaned,
          timestamp,
          status: 'cancelled',
          reply: latestReply,
          activeApproval: latestApproval,
          events: latestEvents,
        });
      } else {
        setAnnouncement(t.liveRunFailed);
        showError(err.message);
        const errEvent = {
          seq: latestEvents.length + 1,
          type: 'error',
          timestamp: new Date().toISOString(),
          message: err.message,
        };
        latestEvents = [...latestEvents, errEvent];
        setEvents(latestEvents);
        upsertRunHistory({
          id: runId,
          prompt: cleaned,
          timestamp,
          status: 'error',
          reply: latestReply,
          activeApproval: latestApproval,
          events: latestEvents,
        });
      }
    } finally {
      if (isActiveRun() || !abortRef.current || abortRef.current === controller) {
        setIsRunning(false);
      }
      setInvoicePaymentCheckKey((k) => k + 1);
      setControlRefreshKey((k) => k + 1);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    executePrompt(prompt);
  };

  const handleApprovalDecision = async (approvalId, decision, reason) => {
    // The approval belongs to the run shown when the button was clicked; another run may be
    // active by the time the response arrives, so results go to this run id only.
    const runIdAtClick = activeRunIdRef.current;
    const isStillShown = () => activeRunIdRef.current === runIdAtClick;
    const eventsAtClick = events;
    const replyAtClick = reply;
    setApprovalBusy(true);
    showError('');
    try {
      const { approval, run } = await resolveApproval(approvalId, { decision, reason });
      const nextEvents = run?.trace || eventsAtClick;
      const nextReply = run?.reply || replyAtClick;
      if (isStillShown()) {
        setActiveApproval(approval);
        if (run?.trace) setEvents(run.trace);
        if (run?.reply) setReply(run.reply);
      }

      if (runIdAtClick) {
        const nextStatus =
          approval?.status === 'failed' || run?.status === 'failed'
            ? 'failed'
            : approval?.status === 'approved' || decision === 'approve'
              ? 'approved'
              : approval?.status === 'rejected' || decision === 'reject'
                ? 'rejected'
                : 'completed';
        patchRunHistory(runIdAtClick, () => ({
          status: nextStatus,
          reply: nextReply,
          activeApproval: approval,
          events: nextEvents,
        }));
      }
      await loadDashboard();
    } catch (err) {
      const failureReply = `${t.approvalFailedReply} ${err.message}`;
      if (isStillShown()) {
        showError(err.message);
        setReply(failureReply);
        setActiveApproval((prev) =>
          prev && prev.approvalId === approvalId
            ? { ...prev, status: 'failed', executionError: err.message }
            : prev,
        );
      }
      if (runIdAtClick) {
        patchRunHistory(runIdAtClick, (item) => ({
          status: 'failed',
          reply: failureReply,
          activeApproval: item.activeApproval
            ? { ...item.activeApproval, status: 'failed', executionError: err.message }
            : item.activeApproval,
        }));
      }
    } finally {
      setApprovalBusy(false);
      setInvoicePaymentCheckKey((k) => k + 1);
      setControlRefreshKey((k) => k + 1);
    }
  };

  const handleSelectHistoryRun = (run) => {
    if (!run) return;
    abortRef.current?.abort();
    setIsRunning(false);
    activeRunIdRef.current = run.id;
    setActiveRunId(run.id);
    setPrompt(run.prompt || '');
    setReply(run.reply || '');
    setActiveApproval(run.activeApproval || null);
    setEvents(Array.isArray(run.events) ? run.events : []);
    showError('');
    setInvoiceResetKey((k) => k + 1);
    setDrawerOpen(false);
  };

  const handleClearHistory = () => {
    try {
      // Tombstone so other open tabs drop their copies instead of re-adding them.
      localStorage.setItem(HISTORY_CLEARED_KEY, String(Date.now()));
      localStorage.setItem(HISTORY_STORAGE_KEY, '[]');
    } catch {
      // Ignore storage errors
    }
    setRunHistory([]);
    setActiveRunId(null);
    activeRunIdRef.current = null;
  };

  const tbcMode = (health?.tbcMode || overview?.mode || t.modeUnknown).toUpperCase();
  const llmProvider = (health?.llmProvider || t.modeUnknown).toUpperCase();

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <button
            type="button"
            className="hamburger-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label={
              runHistory.length > 0
                ? `${t.historyButtonLabel} (${runHistory.length})`
                : t.historyButtonLabel
            }
            title={t.historyButtonLabel}
          >
            <span aria-hidden="true">☰</span>
            {runHistory.length > 0 && (
              <span className="hamburger-badge" aria-hidden="true">
                {runHistory.length}
              </span>
            )}
          </button>
          <div className="brand-mark" aria-hidden="true">
            FP
          </div>
          <div>
            <h1>FinPilot</h1>
            <p className="brand-sub">{t.brandSubtitle}</p>
          </div>
        </div>

        <div className="topbar-controls">
          <span className={`status-pill ${tbcMode === 'LIVE' ? 'pill-live' : 'pill-demo'}`}>
            <span className="dot" />
            {t.tbcModeLabel}: {tbcMode}
          </span>
          <span className="status-pill pill-solana">
            <span className="dot" />
            {t.solanaPillLabel}: DEVNET
          </span>
          <span className="status-pill pill-llm">
            {t.llmLabel}: {llmProvider}
          </span>
          <div className="lang-toggle" role="group" aria-label="Language toggle">
            <button
              type="button"
              className={lang === 'ka' ? 'active' : ''}
              aria-pressed={lang === 'ka'}
              onClick={() => setLang('ka')}
            >
              KA
            </button>
            <button
              type="button"
              className={lang === 'en' ? 'active' : ''}
              aria-pressed={lang === 'en'}
              onClick={() => setLang('en')}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>
        {backendError && (
          <div className="alert-error" role="alert">
            <strong>
              {/failed to fetch|networkerror|network request failed|load failed|unreachable|econnrefused/i.test(
                String(backendError),
              )
                ? t.offlineBanner
                : t.requestErrorBanner}
            </strong>
            <span>{backendError}</span>
          </div>
        )}

        <AccountCards
          overview={overview}
          overviewError={overviewError}
          solana={solanaOverview}
          solanaError={solanaError}
          lang={lang}
          t={t}
          onRefresh={loadDashboard}
          onAirdrop={handleSolanaAirdrop}
          airdropBusy={airdropBusy}
          loading={loadingOverview}
        />

        <section className="panel command-panel">
          <div className="panel-header">
            <h2>{t.commandTitle}</h2>
          </div>

          <form className="command-form" onSubmit={handleSubmit}>
            <input
              ref={commandInputRef}
              type="text"
              className="command-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t.commandPlaceholder}
              disabled={isRunning}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isRunning || !prompt.trim()}
            >
              {isRunning ? t.runningButton : t.runButton}
            </button>
          </form>

          <div className="chips-row">
            <span className="chips-label">{t.demoChipsLabel}:</span>
            {t.demoChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                className="demo-chip"
                disabled={isRunning}
                onClick={() => executePrompt(chip.prompt)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <InvoiceUploadCard
            lang={lang}
            t={t}
            resetKey={invoiceResetKey}
            paymentCheckKey={invoicePaymentCheckKey}
            onNewInvoice={handleNewInvoice}
            onPay={(p) => executePrompt(p, { keepInvoice: true })}
            disabled={isRunning}
          />
        </section>

        <div className="workspace-grid">
          <div className="workspace-left">
            <ApprovalCard
              key={activeApproval?.approvalId || 'none'}
              approval={activeApproval}
              t={t}
              onDecision={handleApprovalDecision}
              busy={approvalBusy}
            />

            <section className="panel assistant-panel">
              <div className="panel-header">
                <h2>{t.assistantTitle}</h2>
              </div>
              {reply ? (
                <MarkdownSummary content={reply} lang={lang} />
              ) : (
                <p className="muted">{t.emptyAssistant}</p>
              )}
            </section>
          </div>

          <div className="workspace-right">
            <TraceTimeline events={events} lang={lang} t={t} />
          </div>
        </div>

        <ControlCenter
          t={t}
          lang={lang}
          refreshKey={controlRefreshKey}
          onPaymentsChanged={() => {
            setInvoicePaymentCheckKey((k) => k + 1);
            loadDashboard();
          }}
        />
      </main>

      <HistoryDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        runs={runHistory}
        activeRunId={activeRunId}
        onSelectRun={handleSelectHistoryRun}
        onClearHistory={handleClearHistory}
        t={t}
      />
    </div>
  );
}
