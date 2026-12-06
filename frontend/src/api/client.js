const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function apiUrl(path) {
  return `${API_BASE}${path}`;
}

export async function fetchHealth() {
  const res = await fetch(apiUrl('/api/health'));
  if (!res.ok) throw new Error(`Health check failed (${res.status})`);
  return res.json();
}

export async function fetchAccountsOverview() {
  const res = await fetch(apiUrl('/api/accounts/overview'));
  if (!res.ok) throw new Error(`Accounts overview failed (${res.status})`);
  return res.json();
}

export async function fetchFxRates() {
  const res = await fetch(apiUrl('/api/fx/rates'));
  if (!res.ok) throw new Error(`FX rates failed (${res.status})`);
  return res.json();
}

export async function fetchSolanaOverview() {
  const res = await fetch(apiUrl('/api/solana/overview'));
  if (!res.ok) throw new Error(`Solana overview failed (${res.status})`);
  return res.json();
}

export async function requestSolanaAirdrop(sol = 1) {
  const res = await fetch(apiUrl('/api/solana/airdrop'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sol }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Solana Devnet airdrop failed (${res.status})`);
  }
  return data;
}

export async function fetchTools() {
  const res = await fetch(apiUrl('/api/tools'));
  if (!res.ok) throw new Error(`Tools fetch failed (${res.status})`);
  return res.json();
}

/**
 * Stream a FinPilot agent run via POST /api/agent/run with SSE (`stream: true`).
 */
export async function streamAgentRun(prompt, { lang, onEvent, onDone, signal } = {}) {
  const res = await fetch(apiUrl('/api/agent/run'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ prompt, lang, stream: true }),
    signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let message = errText;
    try {
      const parsed = JSON.parse(errText);
      if (parsed && typeof parsed.error === 'string') message = parsed.error;
    } catch {
      // Not JSON; keep the raw text.
    }
    throw new Error(message || `Agent run failed (${res.status})`);
  }

  if (!res.body) {
    const json = await res.json();
    onDone?.(json);
    return json;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalRun = null;

  const processFrame = (rawFrame) => {
    const lines = rawFrame.split('\n');
    let eventType = 'message';
    const dataLines = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    let parsed;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      parsed = { raw: rawData };
    }

    if (eventType === 'done') {
      finalRun = parsed;
      onDone?.(parsed);
    } else {
      onEvent?.({ type: eventType, ...parsed });
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const frame of frames) {
      if (frame.trim()) {
        processFrame(frame);
      }
    }
  }

  if (buffer.trim()) {
    processFrame(buffer);
  }

  return finalRun;
}

export async function resolveApproval(approvalId, { decision, reason = '' }) {
  const res = await fetch(apiUrl(`/api/agent/approvals/${encodeURIComponent(approvalId)}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, reason }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Approval action failed (${res.status})`);
  }
  return data;
}

export async function fetchInvoicePaymentStatus(invoiceNumber) {
  const res = await fetch(
    apiUrl(`/api/invoices/payment-status?invoiceNumber=${encodeURIComponent(invoiceNumber)}`),
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Invoice payment status failed (${res.status})`);
  }
  return data;
}

export async function parseInvoice({ fileName, mimeType, base64Data }, { signal } = {}) {
  const res = await fetch(apiUrl('/api/invoices/parse'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, mimeType, base64Data }),
    signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Invoice parsing failed (${res.status})`);
  }
  return data;
}

async function requestJson(path, { method = 'GET', body } = {}) {
  const res = await fetch(apiUrl(path), {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `${method} ${path} failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

// ---- Independent control component: mandates, payments, approvals, audit ----
export const fetchMandates = () => requestJson('/api/mandates');
export const createMandate = (mandate) => requestJson('/api/mandates', { method: 'POST', body: mandate });
export const revokeMandate = (mandateId) =>
  requestJson(`/api/mandates/${encodeURIComponent(mandateId)}/revoke`, { method: 'POST', body: {} });

export const fetchPayments = () => requestJson('/api/payments');
export const reconcilePayments = () => requestJson('/api/payments/reconcile', { method: 'POST', body: {} });
export const requestRefund = (paymentId, { reason, amount }) =>
  requestJson(`/api/payments/${encodeURIComponent(paymentId)}/refund`, { method: 'POST', body: { reason, amount } });
export const openDispute = (paymentId, { reason }) =>
  requestJson(`/api/payments/${encodeURIComponent(paymentId)}/dispute`, { method: 'POST', body: { reason } });
export const fetchDisputePackage = (paymentId) =>
  requestJson(`/api/payments/${encodeURIComponent(paymentId)}/dispute-package`);
export const simulateBankEvent = (paymentId, event) =>
  requestJson(`/api/payments/${encodeURIComponent(paymentId)}/simulate`, { method: 'POST', body: { event } });

export const fetchApprovals = (status = 'pending') =>
  requestJson(`/api/agent/approvals?status=${encodeURIComponent(status)}`);
export const fetchAuditLog = (limit = 100) => requestJson(`/api/audit?limit=${limit}`);
