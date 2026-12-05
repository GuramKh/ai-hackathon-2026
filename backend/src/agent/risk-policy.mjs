/**
 * Deterministic Risk Priority Policy Engine (LOW / MEDIUM / HIGH)
 * with fail-closed anti-hallucination escalation.
 *
 * Security invariant: Risk classification is computed purely in deterministic code —
 * the LLM is NEVER trusted to self-rate risk or bypass human-in-the-loop approval.
 */

export const VERIFIED_TBC_RECIPIENTS = new Set([
  'GE29TB7777777777777777',
]);

export const VERIFIED_SOLANA_RECIPIENTS = new Set([
  '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
]);

const LEVEL_RANK = { low: 0, medium: 1, high: 2 };

function maxLevel(current, candidate) {
  return LEVEL_RANK[candidate] > LEVEL_RANK[current] ? candidate : current;
}

/**
 * Checks whether the user prompt explicitly mentions the requested numeric amount
 * (handling optional thousands commas like 1,500). Returns true when userPrompt is
 * omitted so programmatic callers without a prompt are not falsely flagged.
 */
export function promptContainsAmount(userPrompt, amount) {
  if (typeof userPrompt !== 'string' || !userPrompt.trim()) return true;
  const target = Number(amount);
  if (!Number.isFinite(target)) return false;

  const matches = userPrompt.match(/\d[\d,]*(?:\.\d+)?/g) || [];
  return matches.some((token) => {
    const parsed = Number(token.replace(/,/g, ''));
    return Number.isFinite(parsed) && Math.abs(parsed - target) < 1e-9;
  });
}

export function evaluateToolRisk({ toolName, args = {}, userPrompt, toolMeta = {} } = {}) {
  if (!toolMeta?.requiresApproval) {
    return {
      level: 'low',
      autoApprove: true,
      escalated: false,
      reasons: ['Read-only treasury inspection'],
    };
  }

  if (toolName === 'import_batch_transfer') {
    return {
      level: 'high',
      autoApprove: false,
      escalated: false,
      reasons: ['Batch multi-order payout always requires CFO approval'],
    };
  }

  if (toolName === 'import_single_transfers') {
    const orders = Array.isArray(args?.singleTransferOrders) ? args.singleTransferOrders : [];
    if (orders.length === 0) {
      return {
        level: 'high',
        autoApprove: false,
        escalated: true,
        reasons: ['No transfer orders supplied — fail-closed escalation'],
      };
    }

    let level = 'low';
    let escalated = false;
    const reasons = [];

    if (orders.length > 1) {
      level = maxLevel(level, 'high');
      escalated = true;
      reasons.push(`Multiple orders (${orders.length}) in a single call require CFO approval`);
    }

    for (const order of orders) {
      const amount = Number(order?.amount);
      const currency = String(order?.currency || '').trim().toUpperCase();
      const transferType = order?.transferType || '';
      const creditAccount = String(order?.creditAccount || '').trim().toUpperCase();
      const description = typeof order?.description === 'string' ? order.description.trim() : '';

      if (!Number.isFinite(amount) || amount <= 0) {
        level = maxLevel(level, 'high');
        escalated = true;
        reasons.push('Invalid or non-positive transfer amount');
      } else if (amount > 5000) {
        level = maxLevel(level, 'high');
        reasons.push(`Amount (${amount} ${currency || 'GEL'}) exceeds 5,000 GEL high-risk threshold`);
      } else if (amount > 500) {
        level = maxLevel(level, 'medium');
        reasons.push(`Amount (${amount} ${currency || 'GEL'}) exceeds 500 GEL auto-approval threshold`);
      }

      if (currency !== 'GEL') {
        level = maxLevel(level, 'high');
        escalated = true;
        reasons.push(`Non-GEL currency (${currency || 'UNKNOWN'}) requires CFO approval`);
      }

      if (transferType !== 'TransferWithinBank') {
        level = maxLevel(level, 'medium');
        reasons.push(`Transfer type (${transferType || 'UNKNOWN'}) requires human approval`);
      }

      if (transferType !== 'TreasuryTransfer' && !VERIFIED_TBC_RECIPIENTS.has(creditAccount)) {
        level = maxLevel(level, 'medium');
        escalated = true;
        reasons.push('Unverified recipient IBAN — escalated for human approval');
      }

      if (!description) {
        level = maxLevel(level, 'medium');
        escalated = true;
        reasons.push('Missing or blank transfer description — escalated for human approval');
      }

      if (Number.isFinite(amount) && !promptContainsAmount(userPrompt, amount)) {
        level = maxLevel(level, 'high');
        escalated = true;
        reasons.push('Requested amount does not match user prompt — possible AI hallucination');
      }
    }

    if (level === 'low' && !escalated && reasons.length === 0) {
      return {
        level: 'low',
        autoApprove: true,
        escalated: false,
        reasons: ['Micro-transfer <= 500 GEL to verified vendor IBAN; all anti-hallucination checks passed'],
      };
    }

    return {
      level,
      autoApprove: false,
      escalated,
      reasons,
    };
  }

  if (toolName === 'execute_solana_devnet_payout') {
    const amountSol = Number(args?.amountSol);
    const toAddress = String(args?.toAddress || '').trim();
    const memo = typeof args?.memo === 'string' ? args.memo.trim() : '';

    let level = 'low';
    let escalated = false;
    const reasons = [];

    if (!Number.isFinite(amountSol) || amountSol <= 0) {
      level = maxLevel(level, 'high');
      escalated = true;
      reasons.push('Invalid or non-positive SOL payout amount');
    } else if (amountSol > 0.05) {
      level = maxLevel(level, 'high');
      reasons.push(`Payout (${amountSol} SOL) exceeds 0.05 SOL high-risk threshold`);
    } else if (amountSol > 0.005) {
      level = maxLevel(level, 'medium');
      reasons.push(`Payout (${amountSol} SOL) exceeds 0.005 SOL auto-approval threshold`);
    }

    if (!VERIFIED_SOLANA_RECIPIENTS.has(toAddress)) {
      level = maxLevel(level, 'medium');
      escalated = true;
      reasons.push('Unverified Solana recipient — escalated for human approval');
    }

    if (!memo) {
      level = maxLevel(level, 'medium');
      escalated = true;
      reasons.push('Missing or blank settlement memo — escalated for human approval');
    }

    if (Number.isFinite(amountSol) && !promptContainsAmount(userPrompt, amountSol)) {
      level = maxLevel(level, 'high');
      escalated = true;
      reasons.push('Requested SOL amount does not match user prompt — possible AI hallucination');
    }

    if (level === 'low' && !escalated && reasons.length === 0) {
      return {
        level: 'low',
        autoApprove: true,
        escalated: false,
        reasons: ['Micro-payout <= 0.005 SOL to verified Devnet contractor; all anti-hallucination checks passed'],
      };
    }

    return {
      level,
      autoApprove: false,
      escalated,
      reasons,
    };
  }

  return {
    level: 'high',
    autoApprove: false,
    escalated: true,
    reasons: ['Unclassified mutating tool — fail-closed escalation for human approval'],
  };
}
