/**
 * Payment guard: the control component. It sits between any agent (FinPilot's own LLM loop
 * or an external agent over MCP) and the payment rails, and works without the LLM:
 *
 *   authorize()  firewall scan of the payment arguments → intent-mandate check → risk level
 *                → decision: 'auto' | 'approval' | 'block'
 *   execute()    issues a signed, single-use PaymentMandate bound to the exact arguments,
 *                verifies it, calls the rail, opens a payment record and writes the audit log.
 *
 * Nothing else in the backend calls a money-moving tool directly.
 */
import { AuditLog } from './audit-log.mjs';
import { scanText, scanValue } from './firewall.mjs';
import { MandateStore, classifyPayment } from './mandates.mjs';
import { PaymentStore } from './payments.mjs';

const SETTLED_TBC = /^(finished|completed|executed|processed|success)/i;
const REJECTED_TBC = /^(rejected|failed|cancel+ed|declined|error)/i;

function referencesFor(toolName, result) {
  if (toolName === 'execute_solana_devnet_payout') {
    return result?.signature ? [{ kind: 'solana_signature', id: result.signature }] : [];
  }
  if (toolName === 'import_batch_transfer') {
    const id = result?.data?.batchTransferId ?? result?.data?.id;
    return id != null ? [{ kind: 'tbc_batch', id: String(id) }] : [];
  }
  const succeeded = Array.isArray(result?.data?.succeeded) ? result.data.succeeded : [];
  return succeeded
    .map((s) => s?.transferId ?? s?.id)
    .filter((id) => id != null)
    .map((id) => ({ kind: 'tbc_single', id: String(id) }));
}

export class PaymentGuard {
  #audit;
  #mandates;
  #payments;
  #bisService;
  #solanaClient;
  #reversalHandlers = [];

  constructor({ auditLog = new AuditLog(), mandates = new MandateStore(), payments = new PaymentStore(), bisService = null, solanaClient = null } = {}) {
    this.#audit = auditLog;
    this.#mandates = mandates;
    this.#payments = payments;
    this.#bisService = bisService;
    this.#solanaClient = solanaClient;

    this.#payments.onEvent((type, payment, event) => {
      this.#audit.append(`callback_${type.replace('.', '_')}`, {
        actor: event.data?.source || 'callback',
        runId: payment.runId,
        data: { paymentId: payment.paymentId, eventId: event.eventId, status: payment.status, note: event.data?.note || null },
      });
      if (type === 'payment.rejected' || type === 'refund.completed') {
        const amount = type === 'refund.completed' ? payment.refund?.amount ?? payment.amount : payment.amount;
        if (payment.intentMandateId) this.#mandates.restoreSpend(payment.intentMandateId, payment.currency, amount);
        for (const fn of this.#reversalHandlers) fn(payment, type);
      }
    });
  }

  get auditLog() {
    return this.#audit;
  }

  get mandates() {
    return this.#mandates;
  }

  get payments() {
    return this.#payments;
  }

  /** fn(payment, eventType) runs when money comes back (bank rejection or completed refund). */
  onReversal(fn) {
    this.#reversalHandlers.push(fn);
  }

  audit(type, options) {
    return this.#audit.append(type, options);
  }

  scanPrompt(prompt, { runId = null, origin = 'user' } = {}) {
    const result = scanText(prompt, { source: 'user_prompt' });
    if (result.flagged) this.audit('firewall_alert', { actor: 'firewall', runId, data: { origin, stage: 'prompt', ...result } });
    return result;
  }

  scanToolResult(toolName, toolResult, { runId = null } = {}) {
    const result = scanValue(toolResult, { source: `tool:${toolName}` });
    if (result.flagged) this.audit('firewall_alert', { actor: 'firewall', runId, data: { stage: 'tool_result', toolName, ...result } });
    return result;
  }

  /**
   * Decides how an approval-gated payment may proceed.
   * Rules, in order:
   *   1. critical injection text in the payment arguments → block
   *   2. run tainted by injected content, or suspicious args → human approval
   *   3. active intent mandate → auto only when the payment is inside it and risk is not high
   *   4. no mandate → in-app agent keeps the default risk policy; external (MCP) agents always need approval
   */
  authorize({ toolName, args, risk, origin = 'agent', tainted = false, runId = null }) {
    const classification = classifyPayment(toolName, args);
    const firewall = scanValue(args, { source: 'payment_args' });
    const mandateCheck = this.#mandates.check(classification);
    const reasons = [];
    let decision;
    let code = null;

    if (firewall.severity === 'critical') {
      decision = 'block';
      code = 'AGENT_FIREWALL_BLOCKED';
      reasons.push(`Firewall: payment arguments contain injected instructions (${firewall.findings.map((f) => f.id).join(', ')})`);
    } else if (tainted || firewall.flagged) {
      decision = 'approval';
      reasons.push(tainted
        ? 'Firewall: this run read content with injected instructions; a human must confirm every payment'
        : 'Firewall: payment arguments contain suspicious characters or text');
    } else if (mandateCheck.mandate) {
      if (mandateCheck.withinMandate && risk?.level !== 'high') {
        decision = 'auto';
        reasons.push(`Within intent mandate ${mandateCheck.mandate.mandateId} (${classification.category}, ${classification.amount} ${classification.currency})`);
      } else {
        decision = 'approval';
        reasons.push(...(mandateCheck.withinMandate ? ['High risk payments always need a human, even inside a mandate'] : mandateCheck.violations));
      }
    } else if (origin === 'mcp') {
      decision = 'approval';
      reasons.push('External agent (MCP) without an active intent mandate: human approval required');
    } else {
      decision = risk?.autoApprove ? 'auto' : 'approval';
    }

    const authorization = {
      decision,
      code,
      reasons,
      origin,
      tainted,
      classification,
      firewall,
      mandate: {
        mandateId: mandateCheck.mandate?.mandateId || null,
        withinMandate: mandateCheck.withinMandate,
        violations: mandateCheck.mandate ? mandateCheck.violations : [],
      },
      riskLevel: risk?.level || null,
    };
    this.audit('payment_authorization', {
      actor: 'payment_guard',
      runId,
      data: { toolName, decision, code, reasons, origin, tainted, classification, mandate: authorization.mandate, riskLevel: authorization.riskLevel, firewallFindings: firewall.findings },
    });
    return authorization;
  }

  /** Executes a payment through a freshly issued PaymentMandate. Returns { result, payment, paymentMandate }. */
  async execute({ toolName, args, authorization, executeTool, approvalId = null, runId = null, invoiceNumbers = [], approvedBy = null }) {
    if (!authorization || authorization.decision === 'block') {
      throw Object.assign(new Error('Payment is not authorised by the payment guard.'), { code: 'PAYMENT_NOT_AUTHORISED', status: 403 });
    }
    if (authorization.decision === 'approval' && !approvalId) {
      throw Object.assign(new Error('This payment needs a human approval before it can run.'), { code: 'APPROVAL_REQUIRED', status: 403 });
    }
    const classification = classifyPayment(toolName, args);
    const intentMandateId = authorization.mandate?.withinMandate ? authorization.mandate.mandateId : null;
    const paymentMandate = this.#mandates.issuePaymentMandate({
      toolName,
      args,
      classification,
      intentMandateId,
      agentPresence: approvalId ? 'human_present' : 'human_not_present',
      approvalId,
      runId,
      origin: authorization.origin,
      riskLevel: authorization.riskLevel,
    });
    this.#mandates.verifyAndConsume(paymentMandate, toolName, args);
    this.audit('payment_mandate_issued', { actor: approvedBy || 'payment_guard', runId, data: paymentMandate });

    let result;
    try {
      result = await executeTool(toolName, args);
    } catch (err) {
      this.audit('payment_failed', { actor: 'rail', runId, data: { paymentMandateId: paymentMandate.paymentMandateId, toolName, error: err.message, code: err.code || null } });
      throw err;
    }

    const references = referencesFor(toolName, result);
    const failedOnRail = toolName === 'execute_solana_devnet_payout' ? result?.status === 'failed' : references.length === 0;
    if (failedOnRail) {
      this.audit('payment_failed', { actor: 'rail', runId, data: { paymentMandateId: paymentMandate.paymentMandateId, toolName, result } });
      return { result, payment: null, paymentMandate };
    }

    const payment = this.#payments.create({
      toolName,
      rail: classification.rail,
      category: classification.category,
      amount: classification.amount,
      currency: classification.currency,
      payees: classification.payees,
      description: classification.description,
      references,
      invoiceNumbers,
      paymentMandateId: paymentMandate.paymentMandateId,
      intentMandateId,
      agentPresence: paymentMandate.agentPresence,
      approvalId,
      runId,
      origin: authorization.origin,
    });
    if (intentMandateId) this.#mandates.recordSpend(intentMandateId, classification.currency, classification.amount);
    this.audit('payment_submitted', { actor: 'rail', runId, data: { paymentId: payment.paymentId, references, amount: payment.amount, currency: payment.currency, payees: payment.payees } });
    return { result, payment, paymentMandate };
  }

  /** Status poller: asks the rails about every submitted payment and turns answers into signed callbacks. */
  reconcile() {
    return this.#payments.reconcile(async (payment) => {
      if (payment.rail === 'solana' && this.#solanaClient) {
        const tx = await this.#solanaClient.verifyTransaction(payment.references[0]?.id);
        if (tx?.err) return 'rejected';
        return ['confirmed', 'finalized'].includes(tx?.confirmationStatus) ? 'settled' : null;
      }
      if (payment.rail === 'tbc' && this.#bisService && payment.references.length) {
        const statuses = [];
        for (const ref of payment.references) {
          const res = ref.kind === 'tbc_batch'
            ? await this.#bisService.getBatchTransferStatus({ batchId: ref.id })
            : await this.#bisService.getSingleTransferStatus({ transferId: ref.id });
          const raw = String(res?.data?.status || res?.data?.batchStatus || '');
          if (REJECTED_TBC.test(raw)) return 'rejected';
          statuses.push(SETTLED_TBC.test(raw) || (res?.mode === 'demo' && /^imported/i.test(raw)));
        }
        return statuses.every(Boolean) ? 'settled' : null;
      }
      return null;
    });
  }

  dashboard() {
    return {
      activeMandate: this.#mandates.getActive(),
      payments: this.#payments.list(),
      audit: this.#audit.verify(),
    };
  }
}

export function createPaymentGuard(options) {
  return new PaymentGuard(options);
}
