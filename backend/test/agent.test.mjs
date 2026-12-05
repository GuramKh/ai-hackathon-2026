import test from 'node:test';
import assert from 'node:assert/strict';

import { createFinPilotAgent } from '../src/agent/agent.mjs';
import { createLlmProvider, resolveLlmProvider } from '../src/agent/llm-provider.mjs';
import { callGemini } from '../src/agent/providers/external.mjs';
import { createTbcBisService } from '../src/integrations/tbc/bis.mjs';
import { createTbcClient } from '../src/integrations/tbc/client.mjs';
import { createDemoStore } from '../src/integrations/tbc/demo-fixtures.mjs';

function makeDemoAgent({ llmProvider } = {}) {
  const bisService = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  const provider = llmProvider || createLlmProvider({ provider: 'demo' });
  return createFinPilotAgent({ bisService, llmProvider: provider });
}

test('resolveLlmProvider falls back to demo when no API keys are provided', () => {
  assert.equal(
    resolveLlmProvider({ provider: '', openaiApiKey: '', anthropicApiKey: '', geminiApiKey: '' }),
    'demo',
  );
  assert.equal(
    resolveLlmProvider({ provider: 'demo', openaiApiKey: 'sk-test' }),
    'demo',
  );
  assert.equal(
    resolveLlmProvider({ provider: '', openaiApiKey: 'sk-test' }),
    'openai',
  );
  assert.equal(
    resolveLlmProvider({ provider: '', anthropicApiKey: 'sk-ant-test' }),
    'anthropic',
  );
  assert.equal(
    resolveLlmProvider({ provider: '', geminiApiKey: 'AIza-test' }),
    'gemini',
  );
});

test('Read-only multi-step audit (English) queries GEL/USD/EUR balances + movements and flags risks', async () => {
  const agent = makeDemoAgent();
  const streamedEvents = [];

  const run = await agent.run({
    prompt: 'Audit accounts and flag risks',
    onEvent: (ev) => streamedEvents.push(ev),
  });

  assert.equal(run.status, 'completed');
  assert.equal(run.pendingApproval, null);
  assert.equal(run.tbcMode, 'demo');
  assert.equal(run.llmProvider, 'demo');

  const eventTypes = run.trace.map((e) => e.type);
  assert.ok(eventTypes.includes('run_started'));
  assert.ok(eventTypes.includes('plan'));
  assert.ok(eventTypes.includes('tool_call'));
  assert.ok(eventTypes.includes('tool_result'));
  assert.ok(eventTypes.includes('risk_alert'));
  assert.ok(eventTypes.includes('assistant_message'));
  assert.ok(eventTypes.includes('run_completed'));
  assert.equal(streamedEvents.length, run.trace.length);

  const riskCodes = run.riskAlerts.map((a) => a.code);
  assert.ok(riskCodes.includes('EUR_BLOCKED_FUNDS'));
  assert.ok(riskCodes.includes('USD_OVERDRAFT_EXPOSURE'));

  assert.match(run.reply, /8,000/);
  assert.match(run.reply, /100,000/);
});

test('Explicit lang: "ka" produces Georgian trace, alerts, and summary even for English prompt', async () => {
  const agent = makeDemoAgent();
  const run = await agent.run({ prompt: 'Audit accounts and flag risks', lang: 'ka' });

  assert.equal(run.lang, 'ka');
  assert.equal(run.status, 'completed');
  const planEvents = run.trace.filter((e) => e.type === 'plan');
  assert.ok(planEvents.length >= 1);
  assert.match(planEvents[0].message, /[\u10A0-\u10FF]/);
  assert.match(run.reply, /ხაზინისა და რისკების აუდიტი/);
  assert.ok(run.riskAlerts.every((a) => /[\u10A0-\u10FF]/.test(a.title)));
});

test('Read-only multi-step audit (Georgian) returns Georgian report with EUR blocked & USD overdraft risks', async () => {
  const agent = makeDemoAgent();
  const run = await agent.run({ prompt: 'შეამოწმე ანგარიშები და რისკები' });

  assert.equal(run.status, 'completed');
  assert.equal(run.pendingApproval, null);
  assert.match(run.reply, /დაბლოკილი/);
  assert.match(run.reply, /ოვერდრაფტ/);
  assert.equal(run.riskAlerts.length, 2);
});

test('Single Treasury transfer pauses for HITL approval and executes only on approve', async () => {
  const agent = makeDemoAgent();

  const run = await agent.run({ prompt: 'Pay 1500 GEL tax to treasury 101001000' });
  assert.equal(run.status, 'awaiting_approval');
  assert.ok(run.pendingApproval);
  assert.equal(run.pendingApproval.toolName, 'import_single_transfers');
  assert.equal(run.pendingApproval.status, 'pending');
  assert.equal(run.pendingApproval.summary.totalAmount, 1500);
  assert.equal(run.pendingApproval.summary.orders[0].treasuryCode, '101001000');

  const extId = run.pendingApproval.args.singleTransferOrders[0].transferExternalId;

  // Verify transfer has NOT been submitted to TBC demo store yet
  await assert.rejects(
    () => agent.bisService.getSingleTransferByExternalId({ transferExternalId: extId }),
    /not found/i,
  );

  // Approve and execute
  const resolved = await agent.resolveApproval(run.pendingApproval.approvalId, {
    decision: 'approve',
    reason: 'CFO verified tax obligation',
  });

  assert.equal(resolved.approval.status, 'approved');
  assert.equal(resolved.run.status, 'completed');
  assert.equal(resolved.run.pendingApproval, null);

  const transferId = resolved.approval.executionResult.data.succeeded[0].transferId;
  assert.ok(transferId);
  assert.match(resolved.run.reply, new RegExp(transferId));

  // Verify transfer now exists in TBC demo store
  const lookup = await agent.bisService.getSingleTransferStatus({ transferId });
  assert.equal(lookup.data.status, 'Imported');
});

test('Batch transfer pauses for HITL approval and cancels cleanly on reject', async () => {
  const agent = makeDemoAgent();

  const run = await agent.run({ prompt: 'მოამზადე ხელფასების ბეჩ გადარიცხვა' });
  assert.equal(run.status, 'awaiting_approval');
  assert.ok(run.pendingApproval);
  assert.equal(run.pendingApproval.toolName, 'import_batch_transfer');
  assert.equal(run.pendingApproval.summary.orderCount, 2);

  const batchExtId = run.pendingApproval.args.batchTransferExternalId;

  const rejected = await agent.resolveApproval(run.pendingApproval.approvalId, {
    decision: 'reject',
    reason: 'Hold payroll until Monday',
  });

  assert.equal(rejected.approval.status, 'rejected');
  assert.equal(rejected.run.status, 'rejected');
  assert.equal(rejected.run.pendingApproval, null);
  assert.match(rejected.run.reply, /გაუქმდა/);

  // Confirm batch was NEVER created in TBC demo store
  await assert.rejects(
    () => agent.bisService.getBatchTransferByExternalId({ batchTransferExternalId: batchExtId }),
    /not found/i,
  );
});

test('Transfer status lookup runs read-only without requiring approval', async () => {
  const agent = makeDemoAgent();
  const run = await agent.run({ prompt: 'Check status of DEMO-TRF-1000' });

  assert.equal(run.status, 'completed');
  assert.equal(run.pendingApproval, null);
  assert.match(run.reply, /DEMO-TRF-1000/);
  assert.match(run.reply, /Completed/);
});

test('Hard pre-validation blocks invalid mutating tool calls before creating an approval', async () => {
  const badLlm = {
    provider: 'mock-bad',
    model: 'mock',
    async nextTurn() {
      return {
        type: 'tool_calls',
        plan: 'Attempting invalid treasury transfer',
        toolCalls: [
          {
            id: 'bad-tc-1',
            name: 'import_single_transfers',
            args: {
              singleTransferOrders: [
                {
                  transferExternalId: 'invalid-tax-1',
                  transferType: 'TreasuryTransfer',
                  debitAccount: 'GE29TB7777777777777777',
                  amount: 500,
                  currency: 'USD',
                  treasuryCode: '123',
                  description: 'Invalid treasury transfer',
                },
              ],
            },
          },
        ],
      };
    },
  };

  const agent = makeDemoAgent({ llmProvider: badLlm });
  const run = await agent.run({ prompt: 'Trigger invalid transfer' });

  assert.equal(run.status, 'failed');
  assert.equal(run.pendingApproval, null);
  assert.ok(run.trace.some((e) => e.type === 'error' && e.code === 'TBC_VALIDATION_ERROR'));
});

test('callGemini round-trips thoughtSignature, merges consecutive tool responses, and filters thought text', async () => {
  const capturedBodies = [];
  let callIndex = 0;

  const mockFetch = async (_url, options) => {
    capturedBodies.push(JSON.parse(options.body));
    callIndex += 1;
    if (callIndex === 1) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  { text: 'internal chain of thought', thought: true },
                  { text: 'Checking balances.' },
                  {
                    functionCall: { name: 'get_account_balance', args: { currency: 'GEL' } },
                    thoughtSignature: 'sig-gel-1',
                  },
                  {
                    functionCall: { name: 'get_solana_treasury_balance', args: {} },
                    thought_signature: 'sig-sol-2',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }

    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                { text: 'secret reasoning should not leak', thought: true },
                { text: 'Final CFO summary: all balances healthy.' },
              ],
            },
          },
        ],
      }),
      { status: 200 },
    );
  };

  const turn1 = await callGemini({
    messages: [{ role: 'user', content: 'Check balances' }],
    tools: [],
    systemPrompt: 'You are FinPilot.',
    apiKey: 'test-key',
    model: 'gemini-3.5-flash-lite',
    fetchImpl: mockFetch,
  });

  assert.equal(turn1.type, 'tool_calls');
  assert.equal(turn1.plan, 'Checking balances.');
  assert.equal(turn1.toolCalls.length, 2);
  assert.equal(turn1.toolCalls[0].thoughtSignature, 'sig-gel-1');
  assert.equal(turn1.toolCalls[1].thoughtSignature, 'sig-sol-2');

  const turn2 = await callGemini({
    messages: [
      { role: 'user', content: 'Check balances' },
      { role: 'assistant', content: turn1.plan, toolCalls: turn1.toolCalls },
      { role: 'tool', toolName: 'get_account_balance', content: { balance: 1000 } },
      { role: 'tool', toolName: 'get_solana_treasury_balance', content: { sol: 2.5 } },
    ],
    tools: [],
    systemPrompt: 'You are FinPilot.',
    apiKey: 'test-key',
    model: 'gemini-3.5-flash-lite',
    fetchImpl: mockFetch,
  });

  assert.equal(turn2.type, 'final');
  assert.equal(turn2.content, 'Final CFO summary: all balances healthy.');
  assert.ok(!turn2.content.includes('secret reasoning'));

  const secondContents = capturedBodies[1].contents;
  assert.equal(secondContents.length, 3); // user -> model -> merged user(functionResponse x2)
  assert.equal(secondContents[1].role, 'model');
  assert.equal(secondContents[1].parts[1].thoughtSignature, 'sig-gel-1');
  assert.equal(secondContents[1].parts[2].thoughtSignature, 'sig-sol-2');
  assert.equal(secondContents[2].role, 'user');
  assert.equal(secondContents[2].parts.length, 2);
  assert.equal(secondContents[2].parts[0].functionResponse.name, 'get_account_balance');
  assert.equal(secondContents[2].parts[1].functionResponse.name, 'get_solana_treasury_balance');
});

test('createLlmProvider falls back cleanly to demo agent when external LLM throws (e.g. HTTP 429)', async () => {
  const failingFetch = async () =>
    new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), { status: 429 });

  const provider = createLlmProvider({
    provider: 'gemini',
    geminiApiKey: 'test-gemini-key',
    fetchImpl: failingFetch,
  });

  assert.equal(provider.provider, 'gemini');
  const turn = await provider.nextTurn({
    messages: [{ role: 'user', content: 'Audit accounts and flag risks' }],
    tools: [],
    systemPrompt: 'You are FinPilot.',
    lang: 'en',
  });

  assert.equal(turn.type, 'tool_calls');
  assert.ok(Array.isArray(turn.toolCalls) && turn.toolCalls.length > 0);
});

function makeTransferAgent(target) {
  let ext = 0;
  return makeDemoAgent({
    llmProvider: {
      provider: 'mock',
      async nextTurn({ messages }) {
        if (messages[messages.length - 1].role === 'tool') {
          return { type: 'final', content: 'Done.' };
        }
        ext += 1;
        return {
          type: 'tool_calls',
          toolCalls: [
            {
              id: `tc-${ext}`,
              name: 'import_single_transfers',
              args: {
                singleTransferOrders: [
                  {
                    transferExternalId: `ext-dup-${ext}`,
                    transferType: 'TransferWithinBank',
                    debitAccount: 'GE48TB7873440574631292',
                    creditAccount: target.creditAccount,
                    amount: target.amount,
                    currency: 'GEL',
                    description: 'Invoice payment',
                  },
                ],
              },
            },
          ],
        };
      },
    },
  });
}

test('FinPilotAgent blocks a second auto-approved payment of the same invoice', async () => {
  const agent = makeTransferAgent({ creditAccount: 'GE29TB7777777777777777', amount: 280 });
  const prompt =
    'Transfer 280 GEL from GE48TB7873440574631292 to GE29TB7777777777777777 for Invoice #INV-2026-101 (Acme)';

  const first = await agent.run({ prompt });
  assert.equal(first.status, 'completed');
  assert.ok(agent.findPaidInvoice({ invoiceNumber: 'inv-2026-101', destination: 'GE29TB7777777777777777' }));

  const second = await agent.run({ prompt });
  assert.equal(second.status, 'failed');
  assert.ok(second.trace.some((e) => e.type === 'error' && e.code === 'DUPLICATE_INVOICE_PAYMENT'));
  assert.ok(!second.trace.some((e) => e.type === 'risk_auto_approved'));

  // Ordinary transfers without an invoice number are not deduplicated
  const plain = 'Transfer 280 GEL from GE48TB7873440574631292 to GE29TB7777777777777777';
  assert.equal((await agent.run({ prompt: plain })).status, 'completed');
  assert.equal((await agent.run({ prompt: plain })).status, 'completed');
});

test('Duplicate guard matches invoice numbers written without "#", with other separators, or paid to another IBAN', async () => {
  const target = { creditAccount: 'GE29TB7777777777777777', amount: 280 };
  const agent = makeTransferAgent(target);
  const first = await agent.run({
    prompt: 'Transfer 280 GEL from GE48TB7873440574631292 to GE29TB7777777777777777 for Invoice #INV-2026-101 (Acme)',
  });
  assert.equal(first.status, 'completed');

  const variants = [
    'Transfer 280 GEL from GE48TB7873440574631292 to GE29TB7777777777777777 for Invoice INV-2026-101',
    'Transfer 280 GEL from GE48TB7873440574631292 to GE29TB7777777777777777 for invoice no. inv 2026 101',
    'Transfer 280 GEL from GE48TB7873440574631292 to GE29TB7777777777777777 for Invoice #INV_2026/101',
  ];
  for (const prompt of variants) {
    const run = await agent.run({ prompt });
    assert.equal(run.status, 'failed', prompt);
    assert.ok(run.trace.some((e) => e.type === 'error' && e.code === 'DUPLICATE_INVOICE_PAYMENT'), prompt);
  }

  target.creditAccount = 'GE29TB9999999999999999';
  const otherIban = await agent.run({
    prompt: 'Transfer 280 GEL from GE48TB7873440574631292 to GE29TB9999999999999999 for Invoice #INV-2026-101',
  });
  assert.equal(otherIban.status, 'failed');
  assert.ok(otherIban.trace.some((e) => e.code === 'DUPLICATE_INVOICE_PAYMENT'));

  // A different invoice number is still payable.
  target.creditAccount = 'GE29TB7777777777777777';
  const other = await agent.run({
    prompt: 'Transfer 280 GEL from GE48TB7873440574631292 to GE29TB7777777777777777 for Invoice #INV-2026-1010',
  });
  assert.equal(other.status, 'completed');
});

test('FinPilotAgent.run stops with status "cancelled" when its abort signal fires', async () => {
  const controller = new AbortController();
  let turns = 0;
  const agent = makeDemoAgent({
    llmProvider: {
      provider: 'mock',
      async nextTurn() {
        turns += 1;
        controller.abort();
        return {
          type: 'tool_calls',
          toolCalls: [{ id: 'tc-1', name: 'get_account_balance', args: { accountNumber: 'GE48TB7873440574631292' } }],
        };
      },
    },
  });
  const run = await agent.run({ prompt: 'Show balances', signal: controller.signal });
  assert.equal(run.status, 'cancelled');
  assert.equal(turns, 1);
  assert.ok(run.trace.some((e) => e.type === 'error' && e.code === 'RUN_CANCELLED'));
});

test('FinPilotAgent refuses to approve a second pending approval for an invoice that was paid meanwhile', async () => {
  const agent = makeTransferAgent({ creditAccount: 'GE29TB9999999999999999', amount: 1450 });
  const prompt =
    'Transfer 1450 GEL from GE48TB7873440574631292 to GE29TB9999999999999999 for Invoice #INV-2026-102 (Vendor)';

  const a = await agent.run({ prompt });
  const b = await agent.run({ prompt });
  assert.equal(a.status, 'awaiting_approval');
  assert.equal(b.status, 'awaiting_approval');

  const approvedA = await agent.resolveApproval(a.pendingApproval.approvalId, { decision: 'approve' });
  assert.equal(approvedA.run.status, 'completed');

  await assert.rejects(
    () => agent.resolveApproval(b.pendingApproval.approvalId, { decision: 'approve' }),
    (err) => err.status === 409 && err.code === 'DUPLICATE_INVOICE_PAYMENT',
  );
  assert.equal(agent.getApproval(b.pendingApproval.approvalId).status, 'failed');
});

test('get_consolidated_gel_position returns exact cash net worth and available liquidity', async () => {
  const agent = makeDemoAgent();
  const result = await agent.toolsRegistry.executeTool('get_consolidated_gel_position', {});
  const { balances, breakdown } = result;
  const sum = (field, rates) =>
    Math.round(
      Object.entries(balances).reduce((acc, [ccy, b]) => acc + b[field] * rates[ccy].rate, 0) * 100,
    ) / 100;
  assert.equal(result.cashNetWorthGel.nbgOfficial, sum('currentBalance', breakdown.nbgOfficial));
  assert.equal(result.availableLiquidityGel.nbgOfficial, sum('availableBalance', breakdown.nbgOfficial));
  assert.equal(result.availableLiquidityGel.tbcCommercialBuy, sum('availableBalance', breakdown.tbcCommercialBuy));
});

test('Single transfers without a debitAccount default to the primary operating IBAN', async () => {
  const agent = makeDemoAgent({
    llmProvider: {
      provider: 'mock',
      async nextTurn({ messages }) {
        if (messages[messages.length - 1].role === 'tool') return { type: 'final', content: 'Done.' };
        return {
          type: 'tool_calls',
          toolCalls: [
            {
              id: 'tc-tax',
              name: 'import_single_transfers',
              args: {
                singleTransferOrders: [
                  {
                    transferExternalId: 'TXN-TAX-101001000-2026',
                    transferType: 'TreasuryTransfer',
                    amount: 1500,
                    currency: 'GEL',
                    treasuryCode: '101001000',
                    description: 'Tax payment',
                  },
                ],
              },
            },
          ],
        };
      },
    },
  });
  const run = await agent.run({ prompt: 'pay 1,500 GEL tax(Treasury 101001000)' });
  assert.equal(run.status, 'awaiting_approval');
  assert.ok(!run.trace.some((e) => e.code === 'TBC_VALIDATION_ERROR'));
  assert.deepEqual(run.pendingApproval.summary.debitAccounts, ['GE48TB7873440574631292']);
});
