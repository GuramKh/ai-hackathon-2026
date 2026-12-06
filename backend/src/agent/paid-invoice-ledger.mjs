/**
 * In-memory ledger of invoices that FinPilot has already paid, used to block
 * duplicate payments. An invoice number can be paid only once, whatever the
 * recipient, and numbers that differ only in separators or case are the same.
 */

// "Invoice #INV-2026-101", "invoice INV-2026-101", "Invoice No. 42", "inv: A-7", "ინვოისისთვის #X".
const INVOICE_NUMBER_REGEX =
  /(?:\binvoice\b|\binv\b\.?|ინვოის[^\s#:№]*)\s*(?:(?:no|nr|num|number)\b\.?\s*)?[:#№]*\s*([A-Za-z0-9][A-Za-z0-9._/-]*(?:\s+\d[A-Za-z0-9._/-]*)*)/giu;

export function normalizeInvoiceNumber(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const cleaned = String(value).normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned || null;
}

/** All invoice numbers referenced in a free-text prompt or description (display form, deduplicated). */
export function extractInvoiceNumbers(text) {
  const found = new Map();
  for (const match of String(text || '').matchAll(INVOICE_NUMBER_REGEX)) {
    const display = match[1].replace(/[._/-]+$/, '').toUpperCase();
    if (!/\d/.test(display)) continue;
    const key = normalizeInvoiceNumber(display);
    if (key && !found.has(key)) found.set(key, display);
  }
  return [...found.values()];
}

function displayInvoiceNumber(value) {
  return String(value).trim().replace(/^#+/, '').toUpperCase();
}

export function extractInvoiceNumber(text) {
  return extractInvoiceNumbers(text)[0] || null;
}

/** Lists the payment destinations of an approval-gated tool call. */
export function listPaymentDestinations(toolName, args = {}) {
  if (toolName === 'execute_solana_devnet_payout') {
    return args.toAddress
      ? [{ destination: args.toAddress, amount: args.amountSol, currency: 'SOL', description: args.memo }]
      : [];
  }
  const orders =
    toolName === 'import_single_transfers'
      ? args.singleTransferOrders
      : toolName === 'import_batch_transfer'
        ? args.transferOrders
        : null;
  if (!Array.isArray(orders)) return [];
  return orders
    .filter((o) => o && (o.creditAccount || o.treasuryCode))
    .map((o) => ({
      destination: o.creditAccount || o.treasuryCode,
      amount: o.amount,
      currency: o.currency,
      transferExternalId: o.transferExternalId,
      description: o.description,
    }));
}

export class PaidInvoiceLedger {
  #paid = new Map();
  #inFlight = new Set();

  /** Returns the earlier payment (or in-flight payment) of any of these invoice numbers, or null. */
  find(invoiceNumbers) {
    const list = Array.isArray(invoiceNumbers) ? invoiceNumbers : [invoiceNumbers];
    for (const raw of list) {
      const key = normalizeInvoiceNumber(raw);
      if (!key) continue;
      const entry = this.#paid.get(key);
      if (entry) return structuredClone(entry);
      if (this.#inFlight.has(key)) return { invoiceNumber: displayInvoiceNumber(raw), inProgress: true };
    }
    return null;
  }

  /** Marks invoice numbers as being paid right now so a concurrent second payment is refused. */
  reserve(invoiceNumbers) {
    const keys = [...new Set((invoiceNumbers || []).map(normalizeInvoiceNumber).filter(Boolean))];
    for (const key of keys) this.#inFlight.add(key);
    return keys;
  }

  release(keys) {
    for (const key of keys || []) this.#inFlight.delete(key);
  }

  /** Forgets earlier payments (bank rejection or refund) so the invoice can be paid again. */
  remove(invoiceNumbers) {
    for (const raw of invoiceNumbers || []) {
      const key = normalizeInvoiceNumber(raw);
      if (key) this.#paid.delete(key);
    }
  }

  record(invoiceNumber, { destination, amount, currency, reference = null, runId = null }) {
    const key = normalizeInvoiceNumber(invoiceNumber);
    if (!key || this.#paid.has(key)) return;
    this.#paid.set(key, {
      invoiceNumber: displayInvoiceNumber(invoiceNumber),
      destination,
      amount,
      currency,
      reference,
      runId,
      paidAt: new Date().toISOString(),
    });
  }
}