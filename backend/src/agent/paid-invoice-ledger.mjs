/**
 * In-memory ledger of invoices that FinPilot has already paid, used to block
 * duplicate payments of the same invoice (same invoice number + same destination).
 */

const INVOICE_NUMBER_REGEX = /(?:invoice|ინვოის[^\s#]*)\s*#+\s*([A-Za-z0-9][A-Za-z0-9._/-]*)/i;

export function extractInvoiceNumber(text) {
  const match = String(text || '').match(INVOICE_NUMBER_REGEX);
  if (!match) return null;
  const cleaned = match[1].replace(/[._/-]+$/, '');
  return cleaned ? cleaned.toUpperCase() : null;
}

function normalizeInvoiceNumber(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(/^#/, '').replace(/[._/-]+$/, '');
  return cleaned ? cleaned.toUpperCase() : null;
}

function normalizeDestination(value) {
  return String(value || '').replace(/\s+/g, '').toUpperCase();
}

/** Lists the payment destinations of an approval-gated tool call. */
export function listPaymentDestinations(toolName, args = {}) {
  if (toolName === 'execute_solana_devnet_payout') {
    return args.toAddress
      ? [{ destination: args.toAddress, amount: args.amountSol, currency: 'SOL' }]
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
    .filter((o) => o && o.creditAccount)
    .map((o) => ({
      destination: o.creditAccount,
      amount: o.amount,
      currency: o.currency,
      transferExternalId: o.transferExternalId,
    }));
}

export class PaidInvoiceLedger {
  #paid = new Map();
  #inFlight = new Set();

  static key(invoiceNumber, destination) {
    const number = normalizeInvoiceNumber(invoiceNumber);
    const dest = normalizeDestination(destination);
    return number && dest ? `${number}|${dest}` : null;
  }

  /** Returns the earlier payment record for this invoice, or null. */
  find(invoiceNumber, destination) {
    const key = PaidInvoiceLedger.key(invoiceNumber, destination);
    if (!key) return null;
    const entry = this.#paid.get(key);
    if (entry) return structuredClone(entry);
    if (this.#inFlight.has(key)) {
      return { invoiceNumber: normalizeInvoiceNumber(invoiceNumber), destination, inProgress: true };
    }
    return null;
  }

  /** Marks keys as being paid right now so a concurrent second payment is refused. */
  reserve(invoiceNumber, destinations) {
    const keys = destinations
      .map((d) => PaidInvoiceLedger.key(invoiceNumber, d.destination))
      .filter(Boolean);
    for (const key of keys) this.#inFlight.add(key);
    return keys;
  }

  release(keys) {
    for (const key of keys) this.#inFlight.delete(key);
  }

  record(invoiceNumber, { destination, amount, currency, reference = null, runId = null }) {
    const key = PaidInvoiceLedger.key(invoiceNumber, destination);
    if (!key) return;
    this.#paid.set(key, {
      invoiceNumber: normalizeInvoiceNumber(invoiceNumber),
      destination,
      amount,
      currency,
      reference,
      runId,
      paidAt: new Date().toISOString(),
    });
  }
}
