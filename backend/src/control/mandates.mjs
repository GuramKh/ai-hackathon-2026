/**
 * AP2-style mandates (imitation of Google's Agent Payments Protocol).
 *
 * IntentMandate  the CFO's signed, pre-authorised instruction for "human-not-present" payments:
 *                spending limits per currency, allowed categories/payees and an expiry.
 * PaymentMandate a signed, single-use authorisation for one concrete payment, bound to the
 *                SHA-256 of the exact tool arguments. Execution refuses tampered, replayed or
 *                unsigned payment mandates.
 *
 * Signatures are HMAC-SHA256 with a server secret, standing in for the user's device key in AP2.
 */
import crypto from 'node:crypto';

export const PAYMENT_CATEGORIES = ['vendor_invoice', 'tax', 'payroll', 'contractor_crypto', 'transfer'];
export const MANDATE_CURRENCIES = ['GEL', 'USD', 'EUR', 'SOL'];

export class MandateError extends Error {
  constructor(message, code = 'MANDATE_INVALID', status = 400) {
    super(message);
    this.name = 'MandateError';
    this.code = code;
    this.status = status;
  }
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export function sha256(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
}

const round2 = (n) => Math.round(Number(n) * 1e6) / 1e6;
const INVOICE_HINT = /\b(inv(oice)?|bill)\b|ინვოის/i;

/** Maps an approval-gated tool call to { rail, category, currency, amount, payees }. */
export function classifyPayment(toolName, args = {}) {
  if (toolName === 'execute_solana_devnet_payout') {
    return {
      rail: 'solana',
      category: 'contractor_crypto',
      currency: 'SOL',
      amount: round2(args.amountSol || 0),
      payees: args.toAddress ? [String(args.toAddress)] : [],
      description: args.memo || '',
    };
  }
  const orders =
    toolName === 'import_batch_transfer' ? args.transferOrders : toolName === 'import_single_transfers' ? args.singleTransferOrders : null;
  if (!Array.isArray(orders)) {
    return { rail: 'unknown', category: 'transfer', currency: null, amount: 0, payees: [], description: '' };
  }
  const currencies = [...new Set(orders.map((o) => String(o?.currency || '').toUpperCase()))];
  const description = orders.map((o) => o?.description || '').join(' | ');
  let category = 'transfer';
  if (toolName === 'import_batch_transfer') category = 'payroll';
  else if (orders.some((o) => o?.transferType === 'TreasuryTransfer')) category = 'tax';
  else if (INVOICE_HINT.test(description)) category = 'vendor_invoice';
  return {
    rail: 'tbc',
    category,
    currency: currencies.length === 1 ? currencies[0] : 'MIXED',
    amount: round2(orders.reduce((sum, o) => sum + (Number(o?.amount) || 0), 0)),
    payees: [...new Set(orders.map((o) => o?.creditAccount || o?.treasuryCode).filter(Boolean).map(String))],
    description,
  };
}

function normalizePayee(p) {
  return String(p || '').replace(/\s+/g, '').toUpperCase();
}

export class MandateStore {
  #secret;
  #intents = new Map();
  #usedPaymentMandates = new Set();
  #seq = 0;

  constructor({ secret = process.env.MANDATE_SIGNING_SECRET || crypto.randomBytes(32).toString('hex') } = {}) {
    this.#secret = secret;
  }

  #sign(payload) {
    return crypto.createHmac('sha256', this.#secret).update(canonicalJson(payload)).digest('hex');
  }

  #refreshExpiry(mandate) {
    if (mandate.status === 'active' && Date.parse(mandate.expiresAt) <= Date.now()) mandate.status = 'expired';
    return mandate;
  }

  createIntentMandate({ description, limits, allowedCategories, allowedPayees = [], expiresAt, createdBy = 'cfo' } = {}) {
    const desc = String(description || '').trim();
    if (!desc) throw new MandateError('description is required.');
    if (desc.length > 300) throw new MandateError('description must be at most 300 characters.');

    const cleanLimits = {};
    for (const [ccy, l] of Object.entries(limits || {})) {
      const currency = ccy.toUpperCase();
      if (!MANDATE_CURRENCIES.includes(currency)) throw new MandateError(`Unsupported mandate currency: ${ccy}.`);
      const perTransaction = Number(l?.perTransaction);
      const total = Number(l?.total);
      if (!(perTransaction > 0) || !(total > 0)) {
        throw new MandateError(`${currency} limits need positive perTransaction and total values.`);
      }
      if (perTransaction > total) throw new MandateError(`${currency} perTransaction cannot exceed total.`);
      cleanLimits[currency] = { perTransaction: round2(perTransaction), total: round2(total) };
    }
    if (Object.keys(cleanLimits).length === 0) throw new MandateError('At least one currency limit is required.');

    const categories = [...new Set(allowedCategories || [])];
    if (categories.length === 0) throw new MandateError('At least one allowed category is required.');
    const unknown = categories.filter((c) => !PAYMENT_CATEGORIES.includes(c));
    if (unknown.length) throw new MandateError(`Unknown categories: ${unknown.join(', ')}.`);

    const expiry = Date.parse(expiresAt);
    if (!Number.isFinite(expiry) || expiry <= Date.now()) throw new MandateError('expiresAt must be a future date/time.');
    if (expiry > Date.now() + 90 * 24 * 3600 * 1000) throw new MandateError('expiresAt must be within 90 days.');

    for (const m of this.#intents.values()) {
      if (m.status === 'active') {
        m.status = 'superseded';
        m.revokedAt = new Date().toISOString();
      }
    }

    const body = {
      type: 'IntentMandate',
      mandateId: `im-${(++this.#seq).toString().padStart(3, '0')}-${crypto.randomUUID().slice(0, 6)}`,
      description: desc,
      limits: cleanLimits,
      allowedCategories: categories,
      allowedPayees: [...new Set(allowedPayees.map(normalizePayee).filter(Boolean))],
      expiresAt: new Date(expiry).toISOString(),
      createdBy,
      createdAt: new Date().toISOString(),
      userAuthorization: null,
    };
    body.userAuthorization = this.#sign({ ...body, userAuthorization: null });
    const mandate = { ...body, status: 'active', spent: {}, revokedAt: null, paymentCount: 0 };
    this.#intents.set(mandate.mandateId, mandate);
    return structuredClone(mandate);
  }

  get(mandateId) {
    const m = this.#intents.get(mandateId);
    return m ? structuredClone(this.#refreshExpiry(m)) : null;
  }

  list() {
    return [...this.#intents.values()].map((m) => structuredClone(this.#refreshExpiry(m))).reverse();
  }

  getActive() {
    for (const m of this.#intents.values()) {
      if (this.#refreshExpiry(m).status === 'active') return structuredClone(m);
    }
    return null;
  }

  revoke(mandateId) {
    const m = this.#intents.get(mandateId);
    if (!m) throw new MandateError(`Mandate "${mandateId}" not found.`, 'MANDATE_NOT_FOUND', 404);
    if (m.status !== 'active') throw new MandateError(`Mandate "${mandateId}" is already ${m.status}.`, 'MANDATE_NOT_ACTIVE', 409);
    m.status = 'revoked';
    m.revokedAt = new Date().toISOString();
    return structuredClone(m);
  }

  /** Checks a classified payment against the active intent mandate. */
  check({ category, currency, amount, payees = [] }) {
    const mandate = this.getActive();
    if (!mandate) return { mandate: null, withinMandate: false, violations: ['No active intent mandate'] };
    const violations = [];
    if (!mandate.allowedCategories.includes(category)) violations.push(`Category "${category}" is not allowed by mandate ${mandate.mandateId}`);
    const limit = mandate.limits[currency];
    if (!limit) {
      violations.push(`Currency ${currency} is not covered by mandate ${mandate.mandateId}`);
    } else {
      if (amount > limit.perTransaction) violations.push(`Amount ${amount} ${currency} exceeds the mandate per-transaction limit (${limit.perTransaction} ${currency})`);
      const spent = mandate.spent[currency] || 0;
      if (spent + amount > limit.total) violations.push(`Mandate budget exhausted: ${spent} + ${amount} ${currency} exceeds total ${limit.total} ${currency}`);
    }
    if (mandate.allowedPayees.length) {
      const outside = payees.filter((p) => !mandate.allowedPayees.includes(normalizePayee(p)));
      if (outside.length) violations.push(`Payee ${outside.join(', ')} is not on the mandate allow-list`);
    }
    return { mandate, withinMandate: violations.length === 0, violations };
  }

  recordSpend(mandateId, currency, amount) {
    const m = this.#intents.get(mandateId);
    if (!m || !currency) return;
    m.spent[currency] = round2((m.spent[currency] || 0) + Number(amount || 0));
    m.paymentCount += 1;
  }

  restoreSpend(mandateId, currency, amount) {
    const m = this.#intents.get(mandateId);
    if (!m || !currency) return;
    m.spent[currency] = Math.max(0, round2((m.spent[currency] || 0) - Number(amount || 0)));
  }

  issuePaymentMandate({ toolName, args, classification, intentMandateId = null, agentPresence, approvalId = null, runId = null, origin = 'agent', riskLevel = null }) {
    const body = {
      type: 'PaymentMandate',
      paymentMandateId: `pm-${crypto.randomUUID().slice(0, 12)}`,
      intentMandateId,
      toolName,
      rail: classification.rail,
      category: classification.category,
      amount: classification.amount,
      currency: classification.currency,
      payees: classification.payees,
      agentPresence,
      approvalId,
      runId,
      origin,
      riskLevel,
      payloadHash: sha256(args),
      issuedAt: new Date().toISOString(),
    };
    return { ...body, signature: this.#sign(body) };
  }

  /** Throws unless the payment mandate is authentic, unused and matches these exact args. */
  verifyAndConsume(paymentMandate, toolName, args) {
    if (!paymentMandate || paymentMandate.type !== 'PaymentMandate') {
      throw new MandateError('A signed PaymentMandate is required to move money.', 'PAYMENT_MANDATE_MISSING', 403);
    }
    const { signature, ...body } = paymentMandate;
    const expected = this.#sign(body);
    if (typeof signature !== 'string' || signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
      throw new MandateError('PaymentMandate signature is invalid.', 'PAYMENT_MANDATE_FORGED', 403);
    }
    if (body.toolName !== toolName || body.payloadHash !== sha256(args)) {
      throw new MandateError('Payment arguments differ from the authorised PaymentMandate.', 'PAYMENT_MANDATE_TAMPERED', 403);
    }
    if (this.#usedPaymentMandates.has(body.paymentMandateId)) {
      throw new MandateError('PaymentMandate was already used.', 'PAYMENT_MANDATE_REPLAYED', 409);
    }
    this.#usedPaymentMandates.add(body.paymentMandateId);
  }
}

export function createMandateStore(options) {
  return new MandateStore(options);
}
