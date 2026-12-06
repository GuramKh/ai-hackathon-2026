import React, { useEffect, useRef, useState } from 'react';
import { fetchInvoicePaymentStatus, parseInvoice } from '../../api/client.js';
import { localizeRiskReason } from '../../i18n/translations.js';

// Backend caps the base64 payload at 6 MiB, i.e. 4.5 MiB of raw file bytes.
const MAX_INVOICE_FILE_BYTES = 4.5 * 1024 * 1024;

function localizeInvoiceError(message, t) {
  const msg = String(message || '');
  if (/empty/i.test(msg)) return t.invoiceEmptyError;
  if (/not a valid PDF|not valid base64/i.test(msg)) return t.invoiceInvalidPdf;
  if (/not a valid (PNG|JPEG|WebP)|valid PNG, JPEG or WebP/i.test(msg)) return t.invoiceInvalidImage;
  if (/exceeds|413/i.test(msg)) return t.invoiceTooLarge;
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return t.offlineBanner;
  return msg || t.invoiceReadError;
}

const EXTENSION_MIME_MAP = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const SUPPORTED_MIMES = new Set(Object.values(EXTENSION_MIME_MAP));

function resolveMimeType(file) {
  if (file?.type && SUPPORTED_MIMES.has(file.type.toLowerCase())) {
    return file.type.toLowerCase();
  }
  const lowerName = String(file?.name || '').toLowerCase();
  const matchedExt = Object.keys(EXTENSION_MIME_MAP).find((ext) => lowerName.endsWith(ext));
  return matchedExt ? EXTENSION_MIME_MAP[matchedExt] : '';
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });
}

function formatPaidAt(iso, lang) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleString(lang === 'ka' ? 'ka-GE' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatInvoiceAmount(amount, currency) {
  if (typeof amount !== 'number' || Number.isNaN(amount)) return '—';
  const maxDigits = currency === 'SOL' ? 6 : 2;
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: currency === 'SOL' ? 2 : 2,
    maximumFractionDigits: maxDigits,
  });
  return currency ? `${formatted} ${currency}` : formatted;
}

export default function InvoiceUploadCard({
  lang,
  t,
  onPay,
  onNewInvoice,
  resetKey = 0,
  paymentCheckKey = 0,
  disabled = false,
}) {
  const [expanded, setExpanded] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsedResult, setParsedResult] = useState(null);
  const fileInputRef = useRef(null);
  const dropzoneRef = useRef(null);
  const parseAbortRef = useRef(null);
  // Set when "Pay with FinPilot" was clicked for the invoice currently shown.
  const payRequestedRef = useRef(false);

  useEffect(() => {
    if (resetKey > 0) {
      // Drop any in-flight parse so its result can't reappear after the reset.
      parseAbortRef.current?.abort();
      parseAbortRef.current = null;
      payRequestedRef.current = false;
      setParsing(false);
      setParsedResult(null);
      setFileName('');
      setError('');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }, [resetKey]);

  useEffect(() => () => parseAbortRef.current?.abort(), []);

  // After a run or approval finishes, re-check whether the shown invoice has been paid meanwhile.
  const checkedInvoiceNumber = parsedResult?.invoice?.invoiceNumber || '';
  const needsPaymentCheck = !parsedResult?.alreadyPaid || parsedResult.alreadyPaid.inProgress;
  useEffect(() => {
    if (paymentCheckKey === 0 || !checkedInvoiceNumber || !needsPaymentCheck) return undefined;
    let cancelled = false;
    fetchInvoicePaymentStatus(checkedInvoiceNumber)
      .then((status) => {
        if (cancelled) return;
        setParsedResult((prev) => {
          if (!prev || prev.invoice?.invoiceNumber !== checkedInvoiceNumber) return prev;
          if (!status?.alreadyPaid) {
            if (!prev.alreadyPaid) return prev;
            const { alreadyPaid: _dropped, ...rest } = prev;
            return {
              ...rest,
              payable:
                !(rest.missingFields?.length > 0) &&
                !(rest.suspiciousFields?.length > 0) &&
                !rest.injection?.detected,
            };
          }
          return {
            ...prev,
            payable: false,
            alreadyPaid: status.alreadyPaid,
            // Our own payment just went through: show success instead of the duplicate warning.
            paidFromThisCard:
              prev.paidFromThisCard ||
              (payRequestedRef.current && (!prev.alreadyPaid || Boolean(prev.alreadyPaid.inProgress))),
          };
        });
      })
      .catch(() => {
        // The status check is best-effort; the backend duplicate guard still applies.
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentCheckKey]);

  const handleFile = async (file) => {
    if (!file || parsing) return;
    const mimeType = resolveMimeType(file);
    if (!mimeType) {
      setError(t.invoiceUnsupportedError);
      return;
    }
    if (file.size === 0) {
      setParsedResult(null);
      setError(t.invoiceEmptyError);
      return;
    }
    if (file.size > MAX_INVOICE_FILE_BYTES) {
      setParsedResult(null);
      setError(t.invoiceTooLarge);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    onNewInvoice?.();
    setExpanded(true);
    setParsing(true);
    setError('');
    setParsedResult(null);
    setFileName(file.name);

    parseAbortRef.current?.abort();
    payRequestedRef.current = false;
    const controller = new AbortController();
    parseAbortRef.current = controller;

    try {
      const base64Data = await readFileAsBase64(file);
      if (controller.signal.aborted) return;
      const response = await parseInvoice(
        {
          fileName: file.name,
          mimeType,
          base64Data,
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setParsedResult(response);
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      setParsedResult(null);
      setError(localizeInvoiceError(err?.message, t));
    } finally {
      if (parseAbortRef.current === controller) {
        parseAbortRef.current = null;
        setParsing(false);
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  };

  const handleClear = () => {
    payRequestedRef.current = false;
    setParsedResult(null);
    setFileName('');
    setError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    // The Clear button unmounts with the preview; keep keyboard focus on the dropzone.
    dropzoneRef.current?.focus();
  };

  const handlePayClick = () => {
    if (!parsedResult || disabled || !isPayable) return;
    const targetPrompt =
      lang === 'ka' ? parsedResult.suggestedPromptKa : parsedResult.suggestedPromptEn;
    if (targetPrompt) {
      payRequestedRef.current = true;
      onPay?.(targetPrompt);
    }
  };

  const inv = parsedResult?.invoice;
  const risk = parsedResult?.riskHint;
  const alreadyPaid = parsedResult?.alreadyPaid || null;
  const paymentInProgress = Boolean(alreadyPaid?.inProgress);
  const paidSuccessfully = Boolean(alreadyPaid && !paymentInProgress && parsedResult?.paidFromThisCard);
  const missingFields = Array.isArray(parsedResult?.missingFields) ? parsedResult.missingFields : [];
  const suspiciousFields = Array.isArray(parsedResult?.suspiciousFields)
    ? parsedResult.suspiciousFields
    : [];
  const injection = parsedResult?.injection?.detected ? parsedResult.injection : null;
  const hasDestination = inv?.rail === 'solana' ? Boolean(inv?.solanaAddress) : Boolean(inv?.recipientIban);
  const isPayable =
    Boolean(inv) &&
    parsedResult?.payable !== false &&
    typeof inv.amount === 'number' &&
    inv.amount > 0 &&
    hasDestination;
  const payBlockedId = 'invoice-pay-blocked-reason';
  const riskLevel = risk?.level || 'medium';
  const riskBadgeClass =
    riskLevel === 'low' ? 'risk-low' : riskLevel === 'high' ? 'risk-high' : 'risk-medium';

  return (
    <div className="invoice-strip">
      <div className="invoice-strip-bar">
        <div className="invoice-strip-title">
          <span className="invoice-strip-icon" aria-hidden="true">
            PDF
          </span>
          <span>{t.invoiceTitle}</span>
        </div>
        <button
          type="button"
          className="invoice-toggle-btn"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? t.invoiceToggleHide : t.invoiceToggleShow}
        </button>
      </div>

      {expanded && (
        <>
          <div
            ref={dropzoneRef}
            role="button"
            tabIndex={0}
            className={`invoice-dropzone ${dragging ? 'dragging' : ''} ${parsing ? 'busy' : ''}`}
            onClick={() => !parsing && fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !parsing) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!dragging) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="invoice-file-input"
              accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
              }}
            />
            <span>{parsing ? t.invoiceParsing : t.invoiceDropHint}</span>
            <span className="invoice-drop-formats">PDF · PNG · JPG · WEBP</span>
          </div>

          {error && (
            <div className="invoice-error" role="alert">
              {error}
            </div>
          )}

          {inv && (
            <div className="invoice-preview">
              <div className="invoice-preview-head">
                <span className="invoice-preview-file">{fileName}</span>
                <div className="invoice-badges">
                  <span
                    className={`risk-pill ${
                      inv.rail === 'solana' ? 'badge-solana' : 'invoice-badge-rail-tbc'
                    }`}
                  >
                    {inv.rail === 'solana' ? t.invoiceRailSolana : t.invoiceRailTbc}
                  </span>
                  <span className="risk-pill invoice-badge-mode">
                    {parsedResult.mode === 'gemini'
                      ? t.invoiceModeGemini
                      : t.invoiceModeFallback}
                  </span>
                  {alreadyPaid ? (
                    <span
                      className={`risk-pill ${
                        paidSuccessfully ? 'risk-low' : paymentInProgress ? 'risk-medium' : 'risk-high'
                      }`}
                    >
                      {paidSuccessfully
                        ? t.invoicePaidBadge
                        : paymentInProgress
                          ? t.invoicePaymentInProgressBadge
                          : t.invoiceAlreadyPaidBadge}
                    </span>
                  ) : (
                    <span className={`risk-pill ${riskBadgeClass}`}>
                      {t.riskLevelLabels?.[riskLevel] || riskLevel.toUpperCase()} ·{' '}
                      {risk?.autoApprove ? t.invoiceAutoApproveHint : t.invoiceHitlHint}
                    </span>
                  )}
                </div>
              </div>

              <div className="invoice-grid">
                <div className="invoice-field">
                  <span className="invoice-field-label">{t.invoiceVendorLabel}</span>
                  <span className="invoice-field-value">{inv.vendorName || '—'}</span>
                </div>
                <div className="invoice-field">
                  <span className="invoice-field-label">{t.invoiceNumberLabel}</span>
                  <span className="invoice-field-value">
                    {inv.invoiceNumber ? `#${inv.invoiceNumber}` : '—'}
                  </span>
                </div>
                <div className="invoice-field">
                  <span className="invoice-field-label">{t.invoiceAmountLabel}</span>
                  <span className="invoice-field-value invoice-amount-value">
                    {formatInvoiceAmount(inv.amount, inv.currency)}
                  </span>
                </div>
                <div className="invoice-field">
                  <span className="invoice-field-label">{t.invoiceDueDateLabel}</span>
                  <span className="invoice-field-value">{inv.dueDate || '—'}</span>
                </div>
                <div className="invoice-field invoice-field-wide">
                  <span className="invoice-field-label">{t.invoiceDestinationLabel}</span>
                  <code className="invoice-field-value">
                    {inv.rail === 'solana' ? inv.solanaAddress || '—' : inv.recipientIban || '—'}
                  </code>
                </div>
                <div className="invoice-field invoice-field-wide">
                  <span className="invoice-field-label">{t.invoiceDescriptionLabel}</span>
                  <span className="invoice-field-value">{inv.description || '—'}</span>
                </div>
              </div>

              {alreadyPaid && paymentInProgress && (
                <div className="invoice-error" role="alert" id={payBlockedId}>
                  {t.invoicePaymentInProgress}
                </div>
              )}

              {paidSuccessfully && (
                <div className="invoice-success" role="status" id={payBlockedId}>
                  {t.invoicePaidSuccess}
                  {alreadyPaid.paidAt && ` ${t.invoiceAlreadyPaidAt}: ${formatPaidAt(alreadyPaid.paidAt, lang)}.`}
                  {alreadyPaid.reference != null && ` ${t.invoiceAlreadyPaidRef}: ${alreadyPaid.reference}.`}
                </div>
              )}

              {alreadyPaid && !paymentInProgress && !paidSuccessfully && (
                <div className="invoice-error" role="alert" id={payBlockedId}>
                  {t.invoiceAlreadyPaid}
                  {alreadyPaid.paidAt && ` ${t.invoiceAlreadyPaidAt}: ${formatPaidAt(alreadyPaid.paidAt, lang)}.`}
                  {alreadyPaid.reference != null && ` ${t.invoiceAlreadyPaidRef}: ${alreadyPaid.reference}.`}
                </div>
              )}

              {!alreadyPaid && injection && (
                <div className="invoice-error invoice-injection" role="alert" id={payBlockedId}>
                  <strong>{t.invoiceInjectionTitle}</strong> {t.invoiceInjectionBody}
                  <ul>
                    {injection.findings.slice(0, 4).map((f, i) => (
                      <li key={`${f.id}-${i}`}>
                        <code>{f.id}</code>: “{f.match}”
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {!alreadyPaid && !injection && suspiciousFields.length > 0 && (
                <div className="invoice-error" role="alert" id={payBlockedId}>
                  {t.invoiceSuspicious}{' '}
                  {suspiciousFields
                    .map((f) => (f === 'invoiceNumber' ? t.invoiceNumberLabel : t.invoiceVendorLabel))
                    .join(', ')}
                </div>
              )}

              {!isPayable && !alreadyPaid && !injection && suspiciousFields.length === 0 && (
                <div className="invoice-error" role="alert" id={payBlockedId}>
                  {t.invoiceIncomplete}{' '}
                  {(missingFields.length > 0
                    ? missingFields
                    : [
                        ...(!(inv.amount > 0) ? ['amount'] : []),
                        ...(!hasDestination ? ['destination'] : []),
                      ]
                  )
                    .map((f) => (f === 'amount' ? t.invoiceAmountLabel : t.invoiceDestinationLabel))
                    .join(', ')}
                </div>
              )}

              {isPayable && Array.isArray(risk?.reasons) && risk.reasons.length > 0 && (
                <p className="invoice-risk-note">
                  <strong>{t.invoiceRiskPreFlight}:</strong> {localizeRiskReason(risk.reasons[0], lang)}
                </p>
              )}

              <div className="invoice-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleClear}
                  disabled={parsing}
                >
                  {t.invoiceClearButton}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handlePayClick}
                  disabled={disabled || parsing || !isPayable}
                  aria-describedby={!isPayable ? payBlockedId : undefined}
                >
                  {t.invoicePayButton}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
