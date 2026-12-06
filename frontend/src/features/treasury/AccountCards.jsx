import React from 'react';
import { formatMoney, localizeRiskAlert } from '../../i18n/translations.js';
import SolanaTreasuryCard from './SolanaTreasuryCard.jsx';

const CURRENCY_ORDER = ['GEL', 'USD', 'EUR'];

export default function AccountCards({
  overview,
  overviewError = '',
  solana,
  solanaError = '',
  lang,
  t,
  onRefresh,
  onAirdrop,
  airdropBusy,
  loading,
}) {
  if (!overview) {
    return (
      <section className="panel">
        <div className="panel-header">
          <h2>{t.liquidityTitle}</h2>
          {overviewError && (
            <button className="btn btn-ghost" type="button" onClick={onRefresh} disabled={loading}>
              {t.retryLabel}
            </button>
          )}
        </div>
        {overviewError && !loading ? (
          <p className="invoice-error" role="alert">
            {t.balancesUnavailable}
          </p>
        ) : (
          <p className="muted">{t.loadingBalances}</p>
        )}
        <SolanaTreasuryCard
          solana={solana}
          error={solanaError}
          onRetry={onRefresh}
          retryBusy={loading}
          t={t}
          onAirdrop={onAirdrop}
          airdropBusy={airdropBusy}
        />
      </section>
    );
  }

  const { accountNumber, balances = {}, riskAlerts = [], recentMovements = [], fx } = overview;
  const fxMode = (fx?.fxMode || 'demo').toUpperCase();
  const fxSourcesTitle = fx?.fxSources
    ? t.fxSourcesTitle(fx.fxSources.commercial || 'demo', fx.fxSources.official || 'demo')
    : undefined;
  const consolidated = fx?.consolidatedGel;
  const spreadSummary = Array.isArray(fx?.spreadSummary) ? fx.spreadSummary : [];

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>{t.liquidityTitle}</h2>
          <p className="iban-sub">
            {t.accountLabel}: <code>{accountNumber}</code>
          </p>
        </div>
        <button className="btn btn-ghost" type="button" onClick={onRefresh} disabled={loading}>
          {t.refreshLabel}
        </button>
      </div>

      <div className="currency-grid">
        {CURRENCY_ORDER.map((ccy) => {
          const bal = balances[ccy];
          if (!bal) return null;
          const hasBlocked = typeof bal.blockedAmount === 'number' && bal.blockedAmount > 0;
          const hasOverdraft = typeof bal.overdraftLimit === 'number' && bal.overdraftLimit > 0;

          return (
            <div
              key={ccy}
              className={`currency-card ${hasBlocked ? 'card-danger' : hasOverdraft ? 'card-warning' : 'card-healthy'}`}
            >
              <div className="currency-card-top">
                <span className="currency-code">{ccy}</span>
                {hasBlocked ? (
                  <span className="badge badge-danger">
                    {t.blockedBadge}: {formatMoney(bal.blockedAmount, ccy)}
                  </span>
                ) : hasOverdraft ? (
                  <span className="badge badge-warning">
                    {t.overdraftBadge}: {formatMoney(bal.overdraftLimit, ccy)}
                  </span>
                ) : (
                  <span className="badge badge-ok">{t.healthyBadge}</span>
                )}
              </div>

              <div className="balance-primary">{formatMoney(bal.availableBalance, ccy)}</div>
              <div className="balance-meta">
                <span>{t.availableBalance}</span>
                <span>
                  {t.currentBalance}: <strong>{formatMoney(bal.currentBalance, ccy)}</strong>
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {fx && consolidated && (
        <div className="fx-strip" aria-label={t.fxStripTitle}>
          <div className="fx-strip-header">
            <span className="fx-strip-title">{t.fxStripTitle}</span>
            <span
              className={`status-pill ${fxMode === 'LIVE' ? 'pill-live' : fxMode === 'PARTIAL' ? 'pill-partial' : 'pill-demo'}`}
              title={fxSourcesTitle}
            >
              <span className="dot" />
              {t.fxModeLabel}: {fxMode}
            </span>
          </div>

          <div className="fx-strip-body">
            <div className="fx-net-worth-group">
              <div className="fx-metric">
                <span className="field-label">{t.consolidatedCurrent}</span>
                <div className="fx-metric-value">
                  {formatMoney(consolidated.byCommercialBuy?.currentBalance, 'GEL')}
                </div>
                <span className="fx-metric-sub">
                  {t.tbcBuyBasis} · {t.nbgBasis}:{' '}
                  {formatMoney(consolidated.byOfficialRate?.currentBalance, 'GEL')}
                </span>
              </div>
              <div className="fx-metric">
                <span className="field-label">{t.consolidatedAvailable}</span>
                <div className="fx-metric-value fx-metric-cyan">
                  {formatMoney(consolidated.byCommercialBuy?.availableBalance, 'GEL')}
                </div>
                <span className="fx-metric-sub">
                  {t.tbcBuyBasis} · {t.nbgBasis}:{' '}
                  {formatMoney(consolidated.byOfficialRate?.availableBalance, 'GEL')}
                </span>
              </div>
            </div>

            {spreadSummary.length > 0 && (
              <div className="fx-rates-grid">
                {spreadSummary.map((rate) => (
                  <div key={rate.currency} className="fx-rate-card">
                    <div className="fx-rate-head">
                      <strong>{rate.currency}/GEL</strong>
                      <span className="fx-spread-badge">
                        {t.spreadLabel}: {Number(rate.spread).toFixed(4)}
                      </span>
                    </div>
                    <div className="fx-rate-values">
                      <span>
                        {t.tbcBuyLabel}: <strong>{Number(rate.buy).toFixed(4)}</strong>
                      </span>
                      <span>
                        {t.tbcSellLabel}: <strong>{Number(rate.sell).toFixed(4)}</strong>
                      </span>
                      <span>
                        {t.nbgOfficialLabel}:{' '}
                        <strong>
                          {rate.official != null ? Number(rate.official).toFixed(4) : '—'}
                        </strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <SolanaTreasuryCard
        solana={solana}
        error={solanaError}
        onRetry={onRefresh}
        retryBusy={loading}
        t={t}
        onAirdrop={onAirdrop}
        airdropBusy={airdropBusy}
      />

      {riskAlerts.length > 0 && (
        <div className="risk-banner-list" aria-label={t.riskAlertsTitle}>
          {riskAlerts.map((alert) => {
            const localized = localizeRiskAlert(alert, lang);
            const severityText =
              t.severityLabels?.[alert.severity] || alert.severity?.toUpperCase() || '';
            return (
              <div
                key={alert.id}
                className={`risk-banner ${alert.severity === 'high' ? 'risk-high' : 'risk-medium'}`}
              >
                <span className="risk-pill">{severityText}</span>
                <div>
                  <strong>{localized.title}</strong>
                  <p>{localized.message}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {recentMovements.length > 0 && (
        <details className="movements-drawer">
          <summary>
            {t.recentMovementsTitle} ({recentMovements.length})
          </summary>
          <div className="movements-list">
            {recentMovements.slice(0, 6).map((mov) => (
              <div key={mov.movementId} className="movement-row">
                <div>
                  <div className="movement-desc">{mov.description}</div>
                  <div className="movement-meta">
                    {mov.valueDate} · {mov.counterpartyName} · <code>{mov.movementId}</code>
                  </div>
                </div>
                <div className={`movement-amount ${mov.debitCredit === 'Credit' ? 'amt-credit' : 'amt-debit'}`}>
                  {mov.debitCredit === 'Credit' ? '+' : '-'}
                  {formatMoney(mov.amount, mov.currency)}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
