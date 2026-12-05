import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateToolRisk,
  VERIFIED_SOLANA_RECIPIENTS,
  VERIFIED_TBC_RECIPIENTS,
} from '../src/agent/risk-policy.mjs';

test('evaluateToolRisk: read-only tools are always LOW and auto-approved', () => {
  const res = evaluateToolRisk({
    toolName: 'get_account_balance',
    args: { accountNumber: 'GE48TB7873440574631292', currency: 'GEL' },
    userPrompt: 'Check my GEL balance',
    toolMeta: { requiresApproval: false },
  });

  assert.equal(res.level, 'low');
  assert.equal(res.autoApprove, true);
  assert.equal(res.escalated, false);
  assert.ok(res.reasons.length > 0);
});

test('evaluateToolRisk: TBC micro-transfer <= 500 GEL to verified vendor IBAN is LOW auto-approved', () => {
  const [verifiedIban] = [...VERIFIED_TBC_RECIPIENTS];
  const res = evaluateToolRisk({
    toolName: 'import_single_transfers',
    args: {
      singleTransferOrders: [
        {
          transferType: 'TransferWithinBank',
          debitAccount: 'GE48TB7873440574631292',
          creditAccount: verifiedIban,
          amount: 250,
          currency: 'GEL',
          description: 'Monthly cloud hosting invoice #42',
        },
      ],
    },
    userPrompt: `Pay 250 GEL to ${verifiedIban} for cloud hosting`,
    toolMeta: { requiresApproval: true },
  });

  assert.equal(res.level, 'low');
  assert.equal(res.autoApprove, true);
  assert.equal(res.escalated, false);
});

test('evaluateToolRisk: TBC <= 500 GEL to unverified IBAN (GE29TB9999999999999999) escalates to MEDIUM', () => {
  const res = evaluateToolRisk({
    toolName: 'import_single_transfers',
    args: {
      singleTransferOrders: [
        {
          transferType: 'TransferWithinBank',
          debitAccount: 'GE48TB7873440574631292',
          creditAccount: 'GE29TB9999999999999999',
          amount: 250,
          currency: 'GEL',
          description: 'One-off contractor invoice',
        },
      ],
    },
    userPrompt: 'Pay 250 GEL to GE29TB9999999999999999',
    toolMeta: { requiresApproval: true },
  });

  assert.equal(res.level, 'medium');
  assert.equal(res.autoApprove, false);
  assert.equal(res.escalated, true);
  assert.ok(res.reasons.some((r) => /unverified recipient iban/i.test(r)));
});

test('evaluateToolRisk: prompt-amount mismatch hallucination escalates to HIGH', () => {
  const [verifiedIban] = [...VERIFIED_TBC_RECIPIENTS];
  const res = evaluateToolRisk({
    toolName: 'import_single_transfers',
    args: {
      singleTransferOrders: [
        {
          transferType: 'TransferWithinBank',
          debitAccount: 'GE48TB7873440574631292',
          creditAccount: verifiedIban,
          amount: 450,
          currency: 'GEL',
          description: 'Vendor payment',
        },
      ],
    },
    userPrompt: `Pay 45 GEL to ${verifiedIban}`,
    toolMeta: { requiresApproval: true },
  });

  assert.equal(res.level, 'high');
  assert.equal(res.autoApprove, false);
  assert.equal(res.escalated, true);
  assert.ok(res.reasons.some((r) => /hallucination|does not match/i.test(r)));
});

test('evaluateToolRisk: Solana <= 0.005 SOL verified Devnet contractor is LOW auto-approved vs 0.01 SOL MEDIUM', () => {
  const [verifiedSol] = [...VERIFIED_SOLANA_RECIPIENTS];

  const lowRes = evaluateToolRisk({
    toolName: 'execute_solana_devnet_payout',
    args: {
      toAddress: verifiedSol,
      amountSol: 0.005,
      memo: 'Micro-bounty payout',
    },
    userPrompt: `Pay 0.005 SOL to ${verifiedSol}`,
    toolMeta: { requiresApproval: true },
  });

  assert.equal(lowRes.level, 'low');
  assert.equal(lowRes.autoApprove, true);
  assert.equal(lowRes.escalated, false);

  const medRes = evaluateToolRisk({
    toolName: 'execute_solana_devnet_payout',
    args: {
      toAddress: verifiedSol,
      amountSol: 0.01,
      memo: 'Contractor milestone payout',
    },
    userPrompt: `Pay 0.01 SOL to ${verifiedSol}`,
    toolMeta: { requiresApproval: true },
  });

  assert.equal(medRes.level, 'medium');
  assert.equal(medRes.autoApprove, false);
  assert.ok(medRes.reasons.some((r) => /0\.005 SOL/i.test(r)));
});

test('evaluateToolRisk: batch transfer is always HIGH', () => {
  const res = evaluateToolRisk({
    toolName: 'import_batch_transfer',
    args: {
      batchName: 'Payroll',
      debitAccount: 'GE48TB7873440574631292',
      transferOrders: [],
    },
    userPrompt: 'Prepare batch vendor & payroll payout',
    toolMeta: { requiresApproval: true },
  });

  assert.equal(res.level, 'high');
  assert.equal(res.autoApprove, false);
  assert.ok(res.reasons.some((r) => /batch/i.test(r)));
});
