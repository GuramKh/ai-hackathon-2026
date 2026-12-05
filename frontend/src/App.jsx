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
import MarkdownSummary from './features/agent/MarkdownSummary.jsx';
import TraceTimeline from './features/agent/TraceTimeline.jsx';
import { COPY } from './i18n/translations.js';

export default function App() {
  const [lang, setLang] = useState('en');
  const t = COPY[lang];

  const [health, setHealth] = useState(null);
  const [overview, setOverview] = useState(null);
  const [solanaOverview, setSolanaOverview] = useState(null);
  const [airdropBusy, setAirdropBusy] = useState(false);
  const [backendError, setBackendError] = useState('');
  const [loadingOverview, setLoadingOverview] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [events, setEvents] = useState([]);
  const [reply, setReply] = useState('');
  const [activeApproval, setActiveApproval] = useState(null);
  const [approvalBusy, setApprovalBusy] = useState(false);

  const abortRef = useRef(null);

  const loadDashboard = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const [h, ov, sol] = await Promise.all([
        fetchHealth(),
        fetchAccountsOverview(),
        fetchSolanaOverview().catch(() => null),
      ]);
      setHealth(h);
      setOverview(ov);
      if (sol) setSolanaOverview(sol);
      setBackendError('');
    } catch (err) {
      setBackendError(err.message || t.offlineBanner);
    } finally {
      setLoadingOverview(false);
    }
  }, [t.offlineBanner]);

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

  const executePrompt = async (inputPrompt) => {
    const cleaned = inputPrompt.trim();
    if (!cleaned || isRunning) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setPrompt(cleaned);
    setIsRunning(true);
    setEvents([]);
    setReply('');
    setActiveApproval(null);
    setBackendError('');

    try {
      await streamAgentRun(cleaned, {
        lang,
        signal: controller.signal,
        onEvent: (ev) => {
          setEvents((prev) => [...prev, ev]);
          if (ev.type === 'approval_required' && ev.approval) {
            setActiveApproval(ev.approval);
          }
          if (ev.type === 'assistant_message' && ev.content) {
            setReply(ev.content);
          }
        },
        onDone: (finalRun) => {
          if (finalRun?.reply) setReply(finalRun.reply);
          if (finalRun?.pendingApproval) setActiveApproval(finalRun.pendingApproval);
          if (Array.isArray(finalRun?.trace) && finalRun.trace.length > 0) {
            setEvents(finalRun.trace);
          }
        },
      });
    } catch (err) {
      if (err.name !== 'AbortError') {
        setBackendError(err.message);
        setEvents((prev) => [
          ...prev,
          {
            seq: prev.length + 1,
            type: 'error',
            timestamp: new Date().toISOString(),
            message: err.message,
          },
        ]);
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
      if (run?.trace) setEvents(run.trace);
      if (run?.reply) setReply(run.reply);
      await loadDashboard();
    } catch (err) {
      setBackendError(err.message);
    } finally {
      setApprovalBusy(false);
    }
  };

  const tbcMode = (health?.tbcMode || overview?.mode || 'demo').toUpperCase();
  const llmProvider = (health?.llmProvider || 'demo').toUpperCase();

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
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
              onClick={() => setLang('ka')}
            >
              KA
            </button>
            <button
              type="button"
              className={lang === 'en' ? 'active' : ''}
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
          solana={solanaOverview}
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
    </div>
  );
}
