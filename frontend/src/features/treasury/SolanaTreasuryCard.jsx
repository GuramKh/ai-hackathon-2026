import React, { useState } from 'react';

function truncateAddress(addr) {
  if (!addr || addr.length <= 16) return addr || '—';
  return `${addr.slice(0, 6)}…${addr.slice(-6)}`;
}

export default function SolanaTreasuryCard({ solana, error = '', onRetry, retryBusy = false, t }) {
  const [copied, setCopied] = useState(false);
  const [faucetHintVisible, setFaucetHintVisible] = useState(false);

  if (!solana) {
    if (!error) return null;
    return (
      <div className="solana-strip" aria-label={t.solanaTreasuryTitle}>
        <div className="solana-strip-header">
          <div className="solana-title-group">
            <span className="solana-strip-title">{t.solanaTreasuryTitle}</span>
          </div>
        </div>
        <div className="invoice-error" role="alert">
          {t.solanaUnavailable}{' '}
          {onRetry && (
            <button type="button" className="btn btn-ghost" onClick={onRetry} disabled={retryBusy}>
              {t.retryLabel}
            </button>
          )}
        </div>
      </div>
    );
  }

  const isLiveDevnet = solana.solanaMode === 'devnet';
  const modeLabel = isLiveDevnet ? 'DEVNET' : 'DEVNET (DEMO)';
  const recentTxs = Array.isArray(solana.recentTransactions) ? solana.recentTransactions : [];

  const handleCopy = async () => {
    if (!solana.address) return;
    try {
      await navigator.clipboard?.writeText(solana.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure in non-HTTPS contexts
    }
  };

  const handleOpenFaucet = async () => {
    if (solana.address) {
      try {
        await navigator.clipboard?.writeText(solana.address);
      } catch {
        // Best-effort clipboard copy
      }
      setFaucetHintVisible(true);
      setTimeout(() => setFaucetHintVisible(false), 3500);
    }
    window.open('https://faucet.solana.com', '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="solana-strip" aria-label={t.solanaTreasuryTitle}>
      <div className="solana-strip-header">
        <div className="solana-title-group">
          <span className="solana-strip-title">{t.solanaTreasuryTitle}</span>
          <span className={`status-pill ${isLiveDevnet ? 'pill-solana' : 'pill-demo'}`}>
            <span className="dot" />
            {t.solanaPillLabel}: {modeLabel}
          </span>
        </div>

        <div className="solana-actions">
          {solana.explorerUrl && (
            <a
              className="btn btn-ghost solana-link-btn"
              href={solana.explorerUrl}
              target="_blank"
              rel="noreferrer"
            >
              {t.solanaExplorerAddressLabel} ↗
            </a>
          )}
          <button type="button" className="btn btn-solana" onClick={handleOpenFaucet}>
            {t.solanaFaucetButton}
          </button>
        </div>
      </div>

      {faucetHintVisible && (
        <div className="fx-metric-sub" role="status">
          {t.solanaFaucetCopiedHint}
        </div>
      )}

      <div className="solana-strip-body">
        <div className="solana-metric">
          <span className="field-label">{t.solanaBalanceLabel}</span>
          <div className="solana-balance-value">
            {typeof solana.sol === 'number' ? solana.sol.toFixed(4) : '0.0000'} SOL
          </div>
          <span className="fx-metric-sub">
            {Number(solana.lamports || 0).toLocaleString('en-US')} lamports · Cluster: Devnet
          </span>
        </div>

        <div className="solana-metric">
          <span className="field-label">{t.solanaAddressLabel}</span>
          <div className="solana-address-row">
            <code title={solana.address}>{truncateAddress(solana.address)}</code>
            <button type="button" className="btn-copy" onClick={handleCopy}>
              {copied ? t.copiedLabel : t.copyLabel}
            </button>
          </div>
          <span className="fx-metric-sub">{t.solanaDevnetOnlyNote}</span>
        </div>
      </div>

      {error && (
        <div className="invoice-error" role="alert">
          {t.solanaStale}{' '}
          {onRetry && (
            <button type="button" className="btn btn-ghost" onClick={onRetry} disabled={retryBusy}>
              {t.retryLabel}
            </button>
          )}
        </div>
      )}

      {recentTxs.length > 0 && (
        <div className="solana-recent-txs">
          <span className="field-label">{t.solanaRecentTxsLabel}</span>
          <div className="solana-tx-list">
            {recentTxs.slice(0, 3).map((tx) => (
              <div key={tx.signature} className="solana-tx-row">
                <span>
                  <strong>{tx.type === 'airdrop' ? 'Airdrop' : 'Payout'}</strong> · {tx.amountSol} SOL
                </span>
                <a href={tx.explorerUrl} target="_blank" rel="noreferrer" className="solana-tx-link">
                  <code>{truncateAddress(tx.signature)}</code> ↗
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
