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
import ApprovalCard from './features/approvals/ApprovalCard.jsx';
import InvoiceUploadCard from './features/invoices/InvoiceUploadCard.jsx';
import HistoryDrawer from './features/agent/HistoryDrawer.jsx';
import MarkdownSummary from './features/agent/MarkdownSummary.jsx';
import TraceTimeline from './features/agent/TraceTimeline.jsx';
import { COPY } from './i18n/translations.js';

const HISTORY_STORAGE_KEY = 'finpilot.runHistory.v1';
const LANG_STORAGE_KEY = 'finpilot.lang';
const MAX_HISTORY_RUNS = 25;

function loadSavedLang() {
  try {
    return localStorage.getItem(LANG_STORAGE_KEY) === 'ka' ? 'ka' : 'en';
  } catch {
    return 'en';
  }
}

function loadSavedHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY_RUNS) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [lang, setLang] = useState(loadSavedLang);
  const t = COPY[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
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

  const abortRef = useRef(null);
  const activeRunIdRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(runHistory.slice(0, MAX_HISTORY_RUNS)));
    } catch {
      // Ignore storage quota errors
    }
  }, [runHistory]);

  const upsertRunHistory = useCallback((entry) => {
    setRunHistory((prev) => {
      const filtered = prev.filter((r) => r.id !== entry.id);
      return [entry, ...filtered].slice(0, MAX_HISTORY_RUNS);
    });
  }, []);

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
      setBackendError(firstFailure ? firstFailure.reason?.message || t.offlineBanner : '');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const handleSolanaAirdrop = async () => {
    setAirdropBusy(true);
    setBackendError('');
    try {
      const result = await requestSolanaAirdrop(1);
      if (result?.overview) setSolanaOverview(result.overview);
    } catch (err) {
      setBackendError(err.message);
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
    setBackendError('');
  }, []);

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
    setBackendError('');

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

    try {
      await streamAgentRun(cleaned, {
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
          latestStatus = latestApproval
            ? latestApproval.status === 'pending'
              ? 'pending'
              : latestApproval.status
            : 'completed';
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
    } catch (err) {
      if (err.name !== 'AbortError') {
        setBackendError(err.message);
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
      setIsRunning(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    executePrompt(prompt);
  };

  const handleApprovalDecision = async (approvalId, decision, reason) => {
    setApprovalBusy(true);
    setBackendError('');
    try {
      const { approval, run } = await resolveApproval(approvalId, { decision, reason });
      setActiveApproval(approval);
      const nextEvents = run?.trace || events;
      const nextReply = run?.reply || reply;
      if (run?.trace) setEvents(run.trace);
      if (run?.reply) setReply(run.reply);

      const currentId = activeRunIdRef.current;
      if (currentId) {
        const nextStatus =
          approval?.status === 'approved' || decision === 'approve'
            ? 'approved'
            : approval?.status === 'rejected' || decision === 'reject'
              ? 'rejected'
              : 'completed';
        setRunHistory((prev) => {
          const existing = prev.find((r) => r.id === currentId);
          const updated = {
            id: currentId,
            prompt: existing?.prompt || prompt,
            timestamp: existing?.timestamp || new Date().toISOString(),
            status: nextStatus,
            reply: nextReply,
            activeApproval: approval,
            events: nextEvents,
          };
          return [updated, ...prev.filter((r) => r.id !== currentId)].slice(0, MAX_HISTORY_RUNS);
        });
      }
      await loadDashboard();
    } catch (err) {
      setBackendError(err.message);
      setActiveApproval((prev) =>
        prev && prev.approvalId === approvalId
          ? { ...prev, status: 'failed', executionError: err.message }
          : prev,
      );
      const currentId = activeRunIdRef.current;
      if (currentId) {
        setRunHistory((prev) =>
          prev.map((item) =>
            item.id === currentId
              ? {
                  ...item,
                  status: 'error',
                  activeApproval: item.activeApproval
                    ? { ...item.activeApproval, status: 'failed', executionError: err.message }
                    : item.activeApproval,
                }
              : item,
          ),
        );
      }
    } finally {
      setApprovalBusy(false);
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
    setBackendError('');
    setInvoiceResetKey((k) => k + 1);
    setDrawerOpen(false);
  };

  const handleClearHistory = () => {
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
            aria-label={t.historyButtonLabel}
            title={t.historyButtonLabel}
          >
            <span aria-hidden="true">☰</span>
            {runHistory.length > 0 && (
              <span className="hamburger-badge">{runHistory.length}</span>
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
            onNewInvoice={handleNewInvoice}
            onPay={(p) => executePrompt(p, { keepInvoice: true })}
            disabled={isRunning}
          />
        </section>

        <div className="workspace-grid">
          <div className="workspace-left">
            <ApprovalCard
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
                <MarkdownSummary content={reply} />
              ) : (
                <p className="muted">{t.emptyAssistant}</p>
              )}
            </section>
          </div>

          <div className="workspace-right">
            <TraceTimeline events={events} lang={lang} t={t} />
          </div>
        </div>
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
