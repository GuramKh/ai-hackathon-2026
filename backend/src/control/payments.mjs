/**
 * Payment lifecycle after execution: status callbacks, refunds and disputes.
 *
 * submitted ──payment.settled──▶ settled ──refund request──▶ refund_requested ──refund.completed──▶ refunded
 *     │                             │                                        └──refund.denied────▶ refund_denied ──dispute──▶ disputed
 *     └────────payment.rejected─────┴──▶ rejected
 *
 * Every state change arrives as a callback (webhook) signed with HMAC-SHA256
 * (`X-FinPilot-Signature: sha256=<hex>`), whether it comes from the status poller, the
 * merchant refund sandbox or an external caller. Unsigned or replayed callbacks are refused.
 */
import crypto from 'node:crypto';

export class PaymentError extends Error {
  constructor(message, code = 'PAYMENT_ERROR', status = 400) {
    super(message);
    this.name = 'PaymentError';
    this.code = code;
    this.status = status;
  }
}

const TRANSITIONS = {
  'payment.settled': { from: ['submitted'], to: 'settled' },
  'payment.rejected': { from: ['submitted', 'settled'], to: 'rejected' },
  'refund.completed': { from: ['refund_requested'], to: 'refunded' },
  'refund.denied': { from: ['refund_requested'], to: 'refund_denied' },
};

export const CALLBACK_EVENT_TYPES = Object.keys(TRANSITIONS);

// Treasury and payroll payments cannot be pulled back by a merchant refund in Georgia:
// tax overpayments go through an RS.ge refund application, salaries through the employee.
const NON_REFUNDABLE_CATEGORIES = new Set(['tax', 'payroll']);

export class PaymentStore {
  #payments = new Map();
  #secret;
  #processedEvents = new Set();
  #listeners = [];
  #refundDelayMs;

  constructor({ secret = process.env.PAYMENT_CALLBACK_SECRET || crypto.randomBytes(32).toString('hex'), refundDelayMs = 0 } = {}) {
    this.#secret = secret;
    this.#refundDelayMs = refundDelayMs;
  }

  /** fn(eventType, paymentSnapshot, event) runs after each applied state change. */
  onEvent(fn) {
    this.#listeners.push(fn);
  }

  create({ toolName, rail, category, amount, currency, payees, references, invoiceNumbers = [], paymentMandateId, intentMandateId = null, agentPresence, approvalId = null, runId = null, origin = 'agent', description = '' }) {
    const now = new Date().toISOString();
    const payment = {
      paymentId: `pay-${crypto.randomUUID().slice(0, 8)}`,
      toolName,
      rail,
      category,
      amount,
      currency,
      payees,
      references,
      invoiceNumbers,
      description,
      paymentMandateId,
      intentMandateId,
      agentPresence,
      approvalId,
      runId,
      origin,
      status: 'submitted',
      createdAt: now,
      updatedAt: now,
      history: [{ status: 'submitted', at: now, source: 'payment_guard', note: 'Accepted by the payment rail' }],
      refund: null,
      dispute: null,
    };
    this.#payments.set(payment.paymentId, payment);
    return structuredClone(payment);
  }

  get(paymentId) {
    const p = this.#payments.get(paymentId);
    return p ? structuredClone(p) : null;
  }

  list({ status } = {}) {
    return [...this.#payments.values()]
      .filter((p) => !status || p.status === status)
      .map((p) => structuredClone(p))
      .reverse();
  }

  #require(paymentId) {
    const p = this.#payments.get(paymentId);
    if (!p) throw new PaymentError(`Payment "${paymentId}" not found.`, 'PAYMENT_NOT_FOUND', 404);
    return p;
  }

  signCallback(rawBody) {
    return `sha256=${crypto.createHmac('sha256', this.#secret).update(rawBody).digest('hex')}`;
  }

  verifySignature(rawBody, header) {
    const expected = this.signCallback(rawBody);
    const got = String(header || '');
    return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
  }

  /** Builds the signed webhook a rail/merchant would send. */
  buildCallback(type, paymentId, data = {}) {
    const body = JSON.stringify({
      eventId: `evt-${crypto.randomUUID().slice(0, 12)}`,
      type,
      paymentId,
      occurredAt: new Date().toISOString(),
      data,
    });
    return { body, signature: this.signCallback(body) };
  }

  /** Verifies and applies a callback. Idempotent per eventId. */
  handleCallback(rawBody, signatureHeader) {
    if (!this.verifySignature(rawBody, signatureHeader)) {
      throw new PaymentError('Invalid callback signature.', 'CALLBACK_SIGNATURE_INVALID', 401);
    }
    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new PaymentError('Callback body must be JSON.', 'CALLBACK_INVALID', 400);
    }
    const transition = TRANSITIONS[event?.type];
    if (!transition) throw new PaymentError(`Unsupported callback type "${event?.type}".`, 'CALLBACK_INVALID', 400);
    if (this.#processedEvents.has(event.eventId)) {
      return { applied: false, duplicate: true, payment: this.get(event.paymentId) };
    }
    const payment = this.#require(event.paymentId);
    if (!transition.from.includes(payment.status)) {
      throw new PaymentError(`Cannot apply ${event.type} to a payment that is ${payment.status}.`, 'CALLBACK_STATE_CONFLICT', 409);
    }
    this.#processedEvents.add(event.eventId);
    const at = new Date().toISOString();
    payment.status = transition.to;
    payment.updatedAt = at;
    payment.history.push({ status: transition.to, at, source: event.data?.source || 'callback', eventId: event.eventId, note: event.data?.note || null });
    if (event.type.startsWith('refund.') && payment.refund) {
      payment.refund.status = transition.to === 'refunded' ? 'completed' : 'denied';
      payment.refund.resolvedAt = at;
      payment.refund.merchantNote = event.data?.note || null;
    }
    const snapshot = structuredClone(payment);
    for (const fn of this.#listeners) {
      try {
        fn(event.type, snapshot, event);
      } catch (err) {
        console.warn(`[payments] listener failed for ${event.type}: ${err.message}`);
      }
    }
    return { applied: true, duplicate: false, payment: snapshot };
  }

  /** Delivers a signed callback to ourselves (status poller, merchant/bank sandbox). */
  dispatch(type, paymentId, data = {}) {
    const { body, signature } = this.buildCallback(type, paymentId, data);
    return this.handleCallback(body, signature);
  }

  requestRefund(paymentId, { reason, amount } = {}) {
    const payment = this.#require(paymentId);
    const why = String(reason || '').trim();
    if (why.length < 5) throw new PaymentError('A refund reason (at least 5 characters) is required.', 'REFUND_REASON_REQUIRED', 400);
    if (!['submitted', 'settled'].includes(payment.status)) {
      throw new PaymentError(`A ${payment.status} payment cannot be refunded.`, 'REFUND_NOT_ALLOWED', 409);
    }
    const refundAmount = amount == null || amount === '' ? payment.amount : Number(amount);
    if (!(refundAmount > 0) || refundAmount > payment.amount) {
      throw new PaymentError(`Refund amount must be between 0 and ${payment.amount} ${payment.currency}.`, 'REFUND_AMOUNT_INVALID', 400);
    }
    const at = new Date().toISOString();
    payment.refund = { refundId: `rf-${crypto.randomUUID().slice(0, 8)}`, amount: refundAmount, reason: why, status: 'requested', requestedAt: at, resolvedAt: null, merchantNote: null };
    payment.status = 'refund_requested';
    payment.updatedAt = at;
    payment.history.push({ status: 'refund_requested', at, source: 'cfo', note: why });

    const decide = () => {
      const current = this.#payments.get(paymentId);
      if (current?.status !== 'refund_requested') return;
      if (NON_REFUNDABLE_CATEGORIES.has(current.category)) {
        this.dispatch('refund.denied', paymentId, {
          source: 'merchant_sandbox',
          note: current.category === 'tax'
            ? 'Treasury payments cannot be reversed by the payee; file an overpayment refund with RS.ge.'
            : 'Payroll payouts cannot be reversed by the bank; recover the amount from the employee.',
        });
      } else {
        this.dispatch('refund.completed', paymentId, { source: 'merchant_sandbox', note: `Refund ${refundAmount} ${current.currency} accepted by the merchant sandbox.` });
      }
    };
    if (this.#refundDelayMs > 0) setTimeout(decide, this.#refundDelayMs).unref?.();
    else decide();
    return this.get(paymentId);
  }

  openDispute(paymentId, { reason } = {}) {
    const payment = this.#require(paymentId);
    if (!['refund_denied', 'settled', 'submitted'].includes(payment.status)) {
      throw new PaymentError(`A ${payment.status} payment cannot be disputed.`, 'DISPUTE_NOT_ALLOWED', 409);
    }
    const why = String(reason || '').trim();
    if (why.length < 5) throw new PaymentError('A dispute reason (at least 5 characters) is required.', 'DISPUTE_REASON_REQUIRED', 400);
    const at = new Date().toISOString();
    payment.dispute = { disputeId: `dp-${crypto.randomUUID().slice(0, 8)}`, reason: why, openedAt: at, status: 'open' };
    payment.status = 'disputed';
    payment.updatedAt = at;
    payment.history.push({ status: 'disputed', at, source: 'cfo', note: why });
    return this.get(paymentId);
  }

  /** Polls each submitted payment through fetchStatus(payment) → 'settled' | 'rejected' | null. */
  async reconcile(fetchStatus) {
    const results = [];
    for (const payment of [...this.#payments.values()].filter((p) => p.status === 'submitted')) {
      try {
        const status = await fetchStatus(structuredClone(payment));
        if (status === 'settled' || status === 'rejected') {
          results.push(this.dispatch(`payment.${status}`, payment.paymentId, { source: 'status_poller' }).payment);
        }
      } catch (err) {
        console.warn(`[payments] status poll failed for ${payment.paymentId}: ${err.message}`);
      }
    }
    return results;
  }
}

export function createPaymentStore(options) {
  return new PaymentStore(options);
}
