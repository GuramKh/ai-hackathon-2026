/**
 * Agent tools that read or act on the control component (mandates, payment records, refunds).
 * None of them moves money out of the company, so none needs approval.
 */
export function createControlTools(guard) {
  return [
    {
      name: 'get_active_mandate',
      category: 'control',
      requiresApproval: false,
      description:
        'Return the CFO-signed AP2-style intent mandate (spending limits per currency, allowed categories/payees, expiry, amount already spent) that lets FinPilot pay without asking, or null when none is active.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      execute: async () => ({ mandate: guard.mandates.getActive() }),
    },
    {
      name: 'get_payment_status',
      category: 'control',
      requiresApproval: false,
      description:
        'Look up payments FinPilot executed (status submitted/settled/rejected/refund_requested/refunded/refund_denied/disputed, references, history). Pass paymentId for one payment, or omit it to list the 10 most recent.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: { paymentId: { type: 'string', description: 'Payment id such as pay-1a2b3c4d.' } },
      },
      execute: async ({ paymentId } = {}) => {
        if (paymentId) {
          const payment = guard.payments.get(paymentId);
          if (!payment) throw Object.assign(new Error(`Payment "${paymentId}" not found.`), { status: 404, code: 'PAYMENT_NOT_FOUND' });
          return { payment };
        }
        return { payments: guard.payments.list().slice(0, 10) };
      },
    },
    {
      name: 'request_refund',
      category: 'control',
      requiresApproval: false,
      description:
        'Ask the payee (merchant refund sandbox) to refund a payment FinPilot made, fully or partly. The answer arrives as a signed callback: refunded, or refund_denied (then a dispute can be opened in the dashboard).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['paymentId', 'reason'],
        properties: {
          paymentId: { type: 'string', description: 'Payment id such as pay-1a2b3c4d.' },
          reason: { type: 'string', description: 'Why the refund is requested (at least 5 characters).' },
          amount: { type: 'number', description: 'Optional partial refund amount; defaults to the full amount.' },
        },
      },
      execute: async ({ paymentId, reason, amount } = {}) => {
        const payment = guard.payments.requestRefund(paymentId, { reason, amount });
        guard.audit('refund_requested', { actor: 'agent', runId: payment.runId, data: { paymentId, reason, amount: payment.refund?.amount } });
        return { payment };
      },
    },
  ];
}

/** Returns a registry with the same interface plus the control tools. */
export function extendRegistryWithControlTools(registry, guard) {
  const extra = createControlTools(guard).filter((t) => !registry.getTool(t.name));
  const byName = new Map(extra.map((t) => [t.name, t]));
  const tools = [...registry.tools, ...extra];
  return {
    ...registry,
    mode: registry.mode,
    tools,
    getMode: () => registry.getMode?.(),
    getTool: (name) => registry.getTool(name) || byName.get(name) || null,
    getToolSchemas: () => [
      ...registry.getToolSchemas(),
      ...extra.map(({ name, category, description, parameters, requiresApproval }) => ({ name, category, description, parameters, requiresApproval })),
    ],
    async executeTool(name, args) {
      const tool = byName.get(name);
      return tool ? tool.execute(args) : registry.executeTool(name, args);
    },
  };
}
