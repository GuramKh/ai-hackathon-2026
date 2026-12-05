import React, { useState } from 'react';
import { formatMoney, localizeTransferType } from '../../i18n/translations.js';

export default function ApprovalCard({ approval, t, onDecision, busy }) {
  const [reason, setReason] = useState('');

  if (!approval) return null;

  const summary = approval.summary || {};
  const isSolana = approval.toolName === 'execute_solana_devnet_payout';
  const isPending = approval.status === 'pending';
  const isApproved = approval.status === 'approved';
  const isRejected = approval.status === 'rejected';

  const orders = summary.orders || [];
  const primaryCurrency = isSolana ? 'SOL' : summary.currencies?.[0] || orders[0]?.currency || 'GEL';
  const executionData = approval.executionResult?.data;
  const solanaTx = isSolana ? approval.executionResult : null;

  const tbcReferenceId =
    executionData?.batchTransferId ||
    executionData?.succeeded?.map((s) => s.transferId).join(', ') ||
    null;

  const headerBadgeText = isApproved
    ? t.statusApprovedBadge
    : isRejected
      ? t.statusRejectedBadge
      : isSolana
        ? t.solanaGuardrailsPassed
        : t.guardrailsPassed;

  const headerBadgeClass = isApproved
    ? 'badge badge-ok'
    : isRejected
      ? 'badge badge-danger'
      : isSolana
        ? 'badge badge-solana'
        : 'badge badge-cyan';

  const headerTitle = isApproved
    ? isSolana
      ? t.solanaApprovalApprovedTitle
      : t.approvalApprovedTitle
    : isRejected
      ? t.approvalRejectedTitle
      : isSolana
        ? t.solanaApprovalTitle
        : t.approvalTitle;

  const headerSubtitle = isApproved
    ? isSolana
      ? t.solanaApprovalApprovedSubtitle
      : t.approvalApprovedSubtitle
    : isRejected
      ? t.approvalRejectedSubtitle
      : isSolana
        ? t.solanaApprovalSubtitle
        : t.approvalSubtitle;

  return (
    <div
      className={`approval-card ${
        isApproved ? 'approval-approved' : isRejected ? 'approval-rejected' : 'approval-pending'
      }`}
    >
      <div className="approval-header">
        <div>
          <span className={headerBadgeClass}>{headerBadgeText}</span>
          <h3>{headerTitle}</h3>
          <p className="muted">{headerSubtitle}</p>
        </div>
        <code className="approval-id">{approval.approvalId}</code>
      </div>

      {isSolana ? (
        <div className="approval-grid">
          <div>
            <span className="field-label">{t.solanaClusterLabel}</span>
            <div className="field-value">
              <span className="badge badge-solana">Solana Devnet</span>
            </div>
          </div>
          <div>
            <span className="field-label">{t.totalAmount}</span>
            <div className="field-value highlight-cyan">
              {Number(summary.amountSol ?? approval.args?.amountSol ?? 0)} SOL
            </div>
          </div>
          <div>
            <span className="field-label">{t.solanaRecipientLabel}</span>
            <div className="field-value">
              <code className="solana-code-wrap">{summary.toAddress || approval.args?.toAddress || '—'}</code>
            </div>
          </div>
          <div>
            <span className="field-label">{t.solanaMemoLabel}</span>
            <div className="field-value">{summary.memo || approval.args?.memo || '—'}</div>
          </div>
        </div>
      ) : (
        <div className="approval-grid">
          <div>
            <span className="field-label">{t.transferType}</span>
            <div className="field-value">
              {summary.batchName
                ? `${localizeTransferType(summary.action, t)} — ${summary.batchName}`
                : (summary.transferTypes || []).map((tt) => localizeTransferType(tt, t)).join(', ') ||
                  approval.toolName}
            </div>
          </div>
          <div>
            <span className="field-label">{t.totalAmount}</span>
            <div className="field-value highlight-cyan">
              {formatMoney(summary.totalAmount, primaryCurrency)}
            </div>
          </div>
          <div>
            <span className="field-label">{t.debitIban}</span>
            <div className="field-value">
              <code>{summary.debitAccount || summary.debitAccounts?.[0] || '—'}</code>
            </div>
          </div>
          <div>
            <span className="field-label">{t.orderCount}</span>
            <div className="field-value">{summary.orderCount ?? orders.length}</div>
          </div>
        </div>
      )}

      {orders.length > 0 && (
        <div className="approval-orders">
          {orders.map((order) => (
            <div key={order.transferExternalId} className="approval-order-row">
              <div>
                <strong>{localizeTransferType(order.transferType, t)}</strong>
                <div className="muted small">{order.description}</div>
                <div className="muted small">
                  {order.treasuryCode ? (
                    <>
                      {t.treasuryCode}: <code>{order.treasuryCode}</code>
                    </>
                  ) : (
                    <>
                      {t.creditIban}: <code>{order.creditAccount || '—'}</code>
                    </>
                  )}
                </div>
              </div>
              <div className="approval-order-amt">
                {formatMoney(order.amount, order.currency)}
              </div>
            </div>
          ))}
        </div>
      )}

      {isPending && (
        <div className="approval-actions">
          <input
            type="text"
            className="reason-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t.reasonPlaceholder}
            disabled={busy}
          />
          <div className="approval-buttons">
            <button
              type="button"
              className="btn btn-approve"
              disabled={busy}
              onClick={() => onDecision(approval.approvalId, 'approve', reason)}
            >
              {busy ? t.submittingButton : t.approveButton}
            </button>
            <button
              type="button"
              className="btn btn-reject"
              disabled={busy}
              onClick={() => onDecision(approval.approvalId, 'reject', reason)}
            >
              {t.rejectButton}
            </button>
          </div>
        </div>
      )}

      {isApproved && (
        <div className="approval-outcome outcome-ok">
          <strong>{isSolana ? t.solanaExecutedBanner : t.executedBanner}</strong>
          {isSolana && solanaTx?.signature && (
            <div className="solana-outcome-details">
              <span>
                {t.solanaSignatureLabel}:{' '}
                <code className="solana-code-wrap">{solanaTx.signature}</code>
              </span>
              {solanaTx.explorerUrl && (
                <a
                  href={solanaTx.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-solana-explorer"
                >
                  {t.solanaExplorerTxLabel} ↗
                </a>
              )}
            </div>
          )}
          {!isSolana && tbcReferenceId && (
            <span>
              {t.tbcReferenceLabel}: <code>{tbcReferenceId}</code>
            </span>
          )}
        </div>
      )}

      {isRejected && (
        <div className="approval-outcome outcome-rejected">
          <strong>{t.rejectedBanner}</strong>
          {approval.reason && <span>({approval.reason})</span>}
        </div>
      )}
    </div>
  );
}
