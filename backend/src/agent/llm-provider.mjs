/**
 * Provider-agnostic LLM adapter (OpenAI, Anthropic, Gemini via native fetch)
 * plus a built-in bilingual (Georgian & English) FinPilot Demo Agent that
 * drives real multi-step TBC BIS tool calls when no external LLM key is set.
 */

import { DEMO_ACCOUNTS } from '../integrations/tbc/demo-fixtures.mjs';
import { computeConsolidatedGel, computeSpreadSummary } from '../integrations/tbc/fx.mjs';

const DEFAULT_MODELS = Object.freeze({
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-sonnet-latest',
  gemini: 'gemini-2.0-flash',
  demo: 'finpilot-demo-v1',
});

function hasRealKey(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function resolveLlmProvider({
  provider = process.env.LLM_PROVIDER,
  openaiApiKey = process.env.OPENAI_API_KEY,
  anthropicApiKey = process.env.ANTHROPIC_API_KEY,
  geminiApiKey = process.env.GEMINI_API_KEY,
} = {}) {
  const normalized = typeof provider === 'string' ? provider.trim().toLowerCase() : '';
  if (normalized === 'demo') return 'demo';
  if (normalized === 'openai' && hasRealKey(openaiApiKey)) return 'openai';
  if (normalized === 'anthropic' && hasRealKey(anthropicApiKey)) return 'anthropic';
  if (normalized === 'gemini' && hasRealKey(geminiApiKey)) return 'gemini';

  if (hasRealKey(openaiApiKey)) return 'openai';
  if (hasRealKey(anthropicApiKey)) return 'anthropic';
  if (hasRealKey(geminiApiKey)) return 'gemini';
  return 'demo';
}

export function isGeorgianText(text) {
  return typeof text === 'string' && /[\u10A0-\u10FF]/.test(text);
}

export function createLlmProvider({
  provider = process.env.LLM_PROVIDER,
  openaiApiKey = process.env.OPENAI_API_KEY,
  anthropicApiKey = process.env.ANTHROPIC_API_KEY,
  geminiApiKey = process.env.GEMINI_API_KEY,
  model,
  fetchImpl = globalThis.fetch,
} = {}) {
  const resolved = resolveLlmProvider({
    provider,
    openaiApiKey,
    anthropicApiKey,
    geminiApiKey,
  });

  const activeModel =
    model ||
    (resolved === 'openai' && process.env.OPENAI_MODEL) ||
    (resolved === 'anthropic' && process.env.ANTHROPIC_MODEL) ||
    (resolved === 'gemini' && process.env.GEMINI_MODEL) ||
    DEFAULT_MODELS[resolved];

  if (resolved === 'openai') {
    return {
      provider: 'openai',
      model: activeModel,
      nextTurn: (params) => callOpenAi({ ...params, apiKey: openaiApiKey, model: activeModel, fetchImpl }),
    };
  }

  if (resolved === 'anthropic') {
    return {
      provider: 'anthropic',
      model: activeModel,
      nextTurn: (params) => callAnthropic({ ...params, apiKey: anthropicApiKey, model: activeModel, fetchImpl }),
    };
  }

  if (resolved === 'gemini') {
    return {
      provider: 'gemini',
      model: activeModel,
      nextTurn: (params) => callGemini({ ...params, apiKey: geminiApiKey, model: activeModel, fetchImpl }),
    };
  }

  return {
    provider: 'demo',
    model: DEFAULT_MODELS.demo,
    nextTurn: (params) => runFinPilotDemoTurn(params),
  };
}

// -----------------------------------------------------------------------------
// External LLM Providers (OpenAI, Anthropic, Gemini) via native fetch
// -----------------------------------------------------------------------------

async function callOpenAi({ messages, tools, systemPrompt, apiKey, model, fetchImpl }) {
  const openAiMessages = [{ role: 'system', content: systemPrompt }];
  for (const msg of messages) {
    if (msg.role === 'user') {
      openAiMessages.push({ role: 'user', content: msg.content });
    } else if (msg.role === 'assistant') {
      openAiMessages.push({
        role: 'assistant',
        content: msg.content || null,
        ...(msg.toolCalls?.length
          ? {
              tool_calls: msg.toolCalls.map((tc) => ({
                id: tc.id,
                type: 'function',
                function: { name: tc.name, arguments: JSON.stringify(tc.args) },
              })),
            }
          : {}),
      });
    } else if (msg.role === 'tool') {
      openAiMessages.push({
        role: 'tool',
        tool_call_id: msg.toolCallId,
        content: JSON.stringify(msg.content),
      });
    }
  }

  const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: openAiMessages,
      tools: tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      })),
      tool_choice: 'auto',
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`OpenAI API error (${res.status}): ${text}`);
  }
  const data = JSON.parse(text);
  const message = data.choices?.[0]?.message;

  if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) {
    return {
      type: 'tool_calls',
      plan: message.content || 'Executing requested TBC BIS tools.',
      toolCalls: message.tool_calls.map((tc) => ({
        id: tc.id,
        name: tc.function.name,
        args: safeJsonParse(tc.function.arguments, {}),
      })),
    };
  }

  return {
    type: 'final',
    content: message?.content || '',
  };
}

async function callAnthropic({ messages, tools, systemPrompt, apiKey, model, fetchImpl }) {
  const anthropicMessages = [];
  for (const msg of messages) {
    if (msg.role === 'user') {
      anthropicMessages.push({ role: 'user', content: msg.content });
    } else if (msg.role === 'assistant') {
      const blocks = [];
      if (msg.content) blocks.push({ type: 'text', text: msg.content });
      for (const tc of msg.toolCalls || []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args });
      }
      anthropicMessages.push({ role: 'assistant', content: blocks });
    } else if (msg.role === 'tool') {
      anthropicMessages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: msg.toolCallId,
            content: JSON.stringify(msg.content),
          },
        ],
      });
    }
  }

  const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      system: systemPrompt,
      messages: anthropicMessages,
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      })),
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Anthropic API error (${res.status}): ${text}`);
  }
  const data = JSON.parse(text);
  const contentBlocks = Array.isArray(data.content) ? data.content : [];
  const toolUses = contentBlocks.filter((b) => b.type === 'tool_use');
  const textBlocks = contentBlocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');

  if (toolUses.length > 0) {
    return {
      type: 'tool_calls',
      plan: textBlocks || 'Executing TBC BIS tools.',
      toolCalls: toolUses.map((tu) => ({
        id: tu.id,
        name: tu.name,
        args: tu.input || {},
      })),
    };
  }

  return {
    type: 'final',
    content: textBlocks,
  };
}

async function callGemini({ messages, tools, systemPrompt, apiKey, model, fetchImpl }) {
  const contents = [];
  for (const msg of messages) {
    if (msg.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: msg.content }] });
    } else if (msg.role === 'assistant') {
      const parts = [];
      if (msg.content) parts.push({ text: msg.content });
      for (const tc of msg.toolCalls || []) {
        parts.push({ functionCall: { name: tc.name, args: tc.args } });
      }
      contents.push({ role: 'model', parts });
    } else if (msg.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: msg.toolName,
              response: { result: msg.content },
            },
          },
        ],
      });
    }
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      tools: [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: stripUnsupportedGeminiSchemaFields(t.parameters),
          })),
        },
      ],
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini API error (${res.status}): ${text}`);
  }
  const data = JSON.parse(text);
  const parts = data.candidates?.[0]?.content?.parts || [];
  const fnCalls = parts.filter((p) => p.functionCall);
  const textContent = parts.filter((p) => p.text).map((p) => p.text).join('\n');

  if (fnCalls.length > 0) {
    return {
      type: 'tool_calls',
      plan: textContent || 'Executing TBC BIS tools.',
      toolCalls: fnCalls.map((p, idx) => ({
        id: `gemini-tc-${Date.now()}-${idx}`,
        name: p.functionCall.name,
        args: p.functionCall.args || {},
      })),
    };
  }

  return {
    type: 'final',
    content: textContent,
  };
}

function stripUnsupportedGeminiSchemaFields(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(stripUnsupportedGeminiSchemaFields);
  const copy = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'additionalProperties' || k === 'exclusiveMinimum') continue;
    copy[k] = stripUnsupportedGeminiSchemaFields(v);
  }
  return copy;
}

function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string') return raw ?? fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

// -----------------------------------------------------------------------------
// Built-in Smart FinPilot Demo Agent (Bilingual: Georgian & English)
// -----------------------------------------------------------------------------

function detectDemoIntent(prompt) {
  const lower = prompt.toLowerCase();

  if (
    /\b(status|track|check transfer)\b/.test(lower) ||
    /სტატუს/.test(prompt) ||
    /DEMO-(TRF|BATCH)-\d+/i.test(prompt)
  ) {
    return 'transfer_status';
  }

  if (
    /\b(batch|payroll|salaries|vendor payout|vendors)\b/.test(lower) ||
    /(ბეჩ|ხელფას|მომწოდებლ)/.test(prompt)
  ) {
    return 'batch_payout';
  }

  if (
    /\b(tax|treasury|vat|rs\.ge|income tax)\b/.test(lower) ||
    /(საშემოსავლო|გადასახად|ხაზინ|დღგ)/.test(prompt) ||
    /\b\d{9}\b/.test(prompt)
  ) {
    return 'treasury_tax';
  }

  if (
    /\b(exchange rate|exchange rates|fx|conversion|convert|net worth|nbg|spread|consolidated)\b/.test(lower) ||
    /(კურს|კონვერტაცი|კონსოლიდირებულ|ვალუტის|ჯამური\s+gel)/.test(lower)
  ) {
    return 'fx_net_worth';
  }

  if (
    /\b(pay|transfer|send|wire)\b/.test(lower) ||
    /(გადაიხად|გადარიცხ)/.test(prompt)
  ) {
    return 'single_transfer';
  }

  return 'audit';
}

function extractAmount(prompt, fallback) {
  const match = prompt.replace(/,/g, '').match(/\b(\d+(?:\.\d{1,2})?)\b/g);
  if (!match) return fallback;
  // Ignore 9-digit treasury codes when picking an amount
  const candidate = match.find((num) => num.length < 9 && Number(num) > 0);
  return candidate ? Number(candidate) : fallback;
}

function extractCurrency(prompt, fallback = 'GEL') {
  const upper = prompt.toUpperCase();
  if (upper.includes('USD') || prompt.includes('$') || prompt.includes('დოლარ')) return 'USD';
  if (upper.includes('EUR') || prompt.includes('€') || prompt.includes('ევრო')) return 'EUR';
  if (upper.includes('GEL') || prompt.includes('₾') || prompt.includes('ლარ')) return 'GEL';
  return fallback;
}

function extractTreasuryCode(prompt, fallback = '101001000') {
  const match = prompt.match(/\b(\d{9})\b/);
  return match ? match[1] : fallback;
}

async function runFinPilotDemoTurn({ messages, lang }) {
  const userMessage = messages.find((m) => m.role === 'user')?.content || '';
  const ka = isGeorgianText(userMessage) || lang === 'ka';
  const intent = detectDemoIntent(userMessage);
  const toolResults = messages.filter((m) => m.role === 'tool');

  if (intent === 'transfer_status') {
    return handleDemoStatusIntent({ userMessage, ka, toolResults });
  }
  if (intent === 'treasury_tax') {
    return handleDemoTreasuryIntent({ userMessage, ka, toolResults });
  }
  if (intent === 'batch_payout') {
    return handleDemoBatchIntent({ userMessage, ka, toolResults });
  }
  if (intent === 'fx_net_worth') {
    return handleDemoFxIntent({ ka, toolResults });
  }
  if (intent === 'single_transfer') {
    return handleDemoSingleTransferIntent({ userMessage, ka, toolResults });
  }
  return handleDemoAuditIntent({ ka, toolResults });
}

function handleDemoStatusIntent({ userMessage, ka, toolResults }) {
  if (toolResults.length === 0) {
    const batchMatch = userMessage.match(/DEMO-BATCH-\d+/i);
    const singleMatch = userMessage.match(/DEMO-TRF-\d+/i);
    const isBatch = Boolean(batchMatch) || /batch|ბეჩ/i.test(userMessage);

    if (isBatch) {
      const batchId = batchMatch ? batchMatch[0].toUpperCase() : 'DEMO-BATCH-1000';
      return {
        type: 'tool_calls',
        plan: ka
          ? `ვამოწმებ ბეჩ გადარიცხვის სტატუსს (${batchId}).`
          : `Checking batch transfer status for ${batchId}.`,
        toolCalls: [
          {
            id: `demo-status-batch-${Date.now()}`,
            name: 'get_batch_transfer_status',
            args: { batchId },
          },
        ],
      };
    }

    const transferId = singleMatch ? singleMatch[0].toUpperCase() : 'DEMO-TRF-1000';
    return {
      type: 'tool_calls',
      plan: ka
        ? `ვამოწმებ გადარიცხვის სტატუსს (${transferId}).`
        : `Checking single transfer status for ${transferId}.`,
      toolCalls: [
        {
          id: `demo-status-single-${Date.now()}`,
          name: 'get_single_transfer_status',
          args: { transferId },
        },
      ],
    };
  }

  const data = toolResults[0].content?.data || toolResults[0].content;
  if (data.batchTransferId) {
    return {
      type: 'final',
      content: ka
        ? `ბეჩ გადარიცხვა **${data.batchTransferId}** (${data.batchName}): სტატუსი **${data.status}**, სულ ${data.totalOrders} დავალება (შესრულდა: ${data.succeededOrders}, ჩაიშალა: ${data.failedOrders}).`
        : `Batch transfer **${data.batchTransferId}** (${data.batchName}): status **${data.status}**, ${data.totalOrders} total orders (${data.succeededOrders} succeeded, ${data.failedOrders} failed).`,
    };
  }

  return {
    type: 'final',
    content: ka
      ? `გადარიცხვა **${data.transferId}** (External ID: ${data.transferExternalId}): მიმდინარე სტატუსია **${data.status}**.`
      : `Transfer **${data.transferId}** (External ID: ${data.transferExternalId}): current status is **${data.status}**.`,
  };
}

function handleDemoTreasuryIntent({ userMessage, ka, toolResults }) {
  const amount = extractAmount(userMessage, 1500);
  const treasuryCode = extractTreasuryCode(userMessage, '101001000');

  if (toolResults.length === 0) {
    return {
      type: 'tool_calls',
      plan: ka
        ? 'პირველ ეტაპზე ვამოწმებ GEL ანგარიშის ხელმისაწვდომ ბალანსს საბიუჯეტო გადარიცხვამდე.'
        : 'Step 1: Checking available GEL balance before preparing the Georgian Treasury tax transfer.',
      toolCalls: [
        {
          id: `demo-bal-tax-${Date.now()}`,
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.TRANSFER_A, currency: 'GEL' },
        },
      ],
    };
  }

  const hasTransferCall = toolResults.some((r) => r.toolName === 'import_single_transfers');
  if (!hasTransferCall) {
    const extId = `finpilot-tax-${Date.now()}`;
    return {
      type: 'tool_calls',
      plan: ka
        ? `ბალანსი საკმარისია. ვამზადებ ${amount} GEL საბიუჯეტო გადარიცხვას სახაზინო კოდზე ${treasuryCode} (საჭიროებს დადასტურებას).`
        : `Balance verified. Preparing ${amount} GEL TreasuryTransfer to code ${treasuryCode} (requires human approval).`,
      toolCalls: [
        {
          id: `demo-tax-trf-${Date.now()}`,
          name: 'import_single_transfers',
          args: {
            singleTransferOrders: [
              {
                transferExternalId: extId,
                transferType: 'TreasuryTransfer',
                debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
                amount,
                currency: 'GEL',
                treasuryCode,
                description: ka
                  ? `საბიუჯეტო გადასახადი - სახაზინო კოდი ${treasuryCode}`
                  : `Georgian State Treasury tax payment (${treasuryCode})`,
              },
            ],
          },
        },
      ],
    };
  }

  return {
    type: 'final',
    content: ka
      ? `საბიუჯეტო გადარიცხვა (${amount} GEL, კოდი ${treasuryCode}) დამუშავებულია.`
      : `Treasury transfer (${amount} GEL, code ${treasuryCode}) processed.`,
  };
}

function handleDemoBatchIntent({ userMessage, ka, toolResults }) {
  if (toolResults.length === 0) {
    return {
      type: 'tool_calls',
      plan: ka
        ? 'პირველ ეტაპზე ვამოწმებ GEL ანგარიშის ბალანსს ბეჩ გადარიცხვის მომზადებამდე.'
        : 'Step 1: Checking GEL account balance before preparing the batch payout.',
      toolCalls: [
        {
          id: `demo-bal-batch-${Date.now()}`,
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.TRANSFER_A, currency: 'GEL' },
        },
      ],
    };
  }

  const hasBatchCall = toolResults.some((r) => r.toolName === 'import_batch_transfer');
  if (!hasBatchCall) {
    const isPayroll = /payroll|salaries|ხელფას/i.test(userMessage);
    const stamp = Date.now();
    const batchName = isPayroll
      ? ka
        ? 'დეკემბრის ხელფასების ბეჩი'
        : 'December Payroll Batch'
      : ka
        ? 'მომწოდებლების ბეჩ გადარიცხვა'
        : 'SME Vendor Payout Batch';

    return {
      type: 'tool_calls',
      plan: ka
        ? `ბალანსი საკმარისია. ვამზადებ ბეჩ გადარიცხვას "${batchName}" (საჭიროებს დადასტურებას).`
        : `Balance verified. Preparing batch transfer "${batchName}" (requires human approval).`,
      toolCalls: [
        {
          id: `demo-batch-trf-${stamp}`,
          name: 'import_batch_transfer',
          args: {
            batchTransferExternalId: `finpilot-batch-${stamp}`,
            batchName,
            debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
            transferOrders: [
              {
                transferExternalId: `finpilot-batch-ord-1-${stamp}`,
                transferType: 'TransferWithinBank',
                creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
                amount: 3200,
                currency: 'GEL',
                description: isPayroll ? 'December salary - Engineering lead' : 'Vendor invoice #V-2026-14',
              },
              {
                transferExternalId: `finpilot-batch-ord-2-${stamp}`,
                transferType: 'TransferWithinBank',
                creditAccount: DEMO_ACCOUNTS.PRIMARY,
                amount: 2400,
                currency: 'GEL',
                description: isPayroll ? 'December salary - Operations lead' : 'Vendor invoice #V-2026-15',
              },
            ],
          },
        },
      ],
    };
  }

  return {
    type: 'final',
    content: ka ? 'ბეჩ გადარიცხვა დამუშავებულია.' : 'Batch transfer processed.',
  };
}

function handleDemoSingleTransferIntent({ userMessage, ka, toolResults }) {
  const amount = extractAmount(userMessage, 500);
  const currency = extractCurrency(userMessage, 'GEL');

  if (toolResults.length === 0) {
    return {
      type: 'tool_calls',
      plan: ka
        ? `ვამოწმებ ${currency} ანგარიშის ბალანსს გადარიცხვამდე.`
        : `Step 1: Checking ${currency} account balance before preparing the transfer.`,
      toolCalls: [
        {
          id: `demo-bal-single-${Date.now()}`,
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.TRANSFER_A, currency },
        },
      ],
    };
  }

  const hasTransferCall = toolResults.some((r) => r.toolName === 'import_single_transfers');
  if (!hasTransferCall) {
    const extId = `finpilot-single-${Date.now()}`;
    return {
      type: 'tool_calls',
      plan: ka
        ? `ბალანსი გადამოწმდა. ვამზადებ ${amount} ${currency} გადარიცხვას (საჭიროებს დადასტურებას).`
        : `Balance verified. Preparing ${amount} ${currency} transfer (requires human approval).`,
      toolCalls: [
        {
          id: `demo-single-trf-${Date.now()}`,
          name: 'import_single_transfers',
          args: {
            singleTransferOrders: [
              {
                transferExternalId: extId,
                transferType: 'TransferWithinBank',
                debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
                creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
                amount,
                currency,
                description: ka ? 'FinPilot გადარიცხვა' : 'FinPilot payment transfer',
              },
            ],
          },
        },
      ],
    };
  }

  return {
    type: 'final',
    content: ka ? 'გადარიცხვა დამუშავებულია.' : 'Transfer processed.',
  };
}

function handleDemoFxIntent({ ka, toolResults }) {
  const balanceResults = toolResults.filter((r) => r.toolName === 'get_account_balance');
  const commercialResult = toolResults.find((r) => r.toolName === 'get_commercial_exchange_rates');
  const officialResult = toolResults.find((r) => r.toolName === 'get_official_exchange_rates');

  if (balanceResults.length === 0) {
    return {
      type: 'tool_calls',
      plan: ka
        ? 'ეტაპი 1: ვამოწმებ GEL, USD და EUR ანგარიშების ბალანსებს კონსოლიდირებული GEL ლიკვიდობის დასათვლელად.'
        : 'Step 1: Fetching GEL, USD, and EUR account balances to compute consolidated GEL treasury value.',
      toolCalls: [
        {
          id: 'demo-fx-bal-gel',
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.PRIMARY, currency: 'GEL' },
        },
        {
          id: 'demo-fx-bal-usd',
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.PRIMARY, currency: 'USD' },
        },
        {
          id: 'demo-fx-bal-eur',
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.PRIMARY, currency: 'EUR' },
        },
      ],
    };
  }

  if (!commercialResult || !officialResult) {
    return {
      type: 'tool_calls',
      plan: ka
        ? 'ეტაპი 2: ვიღებ TBC კომერციულ (ყიდვა/გაყიდვა) და საქართველოს ეროვნული ბანკის (NBG) ოფიციალურ კურსებს.'
        : 'Step 2: Fetching TBC Commercial (buy/sell) and NBG Official exchange rates for USD and EUR.',
      toolCalls: [
        {
          id: 'demo-fx-commercial',
          name: 'get_commercial_exchange_rates',
          args: { currencies: ['USD', 'EUR'] },
        },
        {
          id: 'demo-fx-official',
          name: 'get_official_exchange_rates',
          args: { currencies: ['USD', 'EUR'] },
        },
      ],
    };
  }

  const balancesByCcy = {};
  for (const r of balanceResults) {
    const d = r.content?.data;
    if (d?.currency) balancesByCcy[d.currency] = d;
  }

  const commercialData = commercialResult.content?.data;
  const officialData = officialResult.content?.data;
  const fxMode =
    commercialResult.content?.mode === 'live' || officialResult.content?.mode === 'live'
      ? 'LIVE'
      : 'DEMO';

  const spreads = computeSpreadSummary(commercialData, officialData);
  const consolidated = computeConsolidatedGel(balancesByCcy, commercialData, officialData);
  const fmtGel = (n) =>
    Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  if (ka) {
    const lines = [
      `### FinPilot ვალუტის კურსების შედარება და კონსოლიდირებული GEL ლიკვიდობა (${fxMode})`,
      '',
      '**TBC კომერციული vs NBG ოფიციალური კურსები:**',
      ...spreads.map(
        (s) =>
          `- **${s.currency}/GEL:** TBC ყიდვა **${s.buy.toFixed(4)}** | TBC გაყიდვა **${s.sell.toFixed(4)}** | NBG ოფიციალური **${s.official != null ? s.official.toFixed(4) : '—'}** (სპრედი: ${s.spread.toFixed(4)} GEL / ${s.spreadPct}%)`,
      ),
      '',
      `**კონსოლიდირებული GEL ხაზინის ღირებულება (${DEMO_ACCOUNTS.PRIMARY}):**`,
      `- **მიმდინარე ნაშთი (TBC ყიდვის კურსით):** **${fmtGel(consolidated.byCommercialBuy.currentBalance)} GEL** (NBG კურსით: ${fmtGel(consolidated.byOfficialRate.currentBalance)} GEL)`,
      `- **ხელმისაწვდომი ლიკვიდობა (TBC ყიდვის კურსით):** **${fmtGel(consolidated.byCommercialBuy.availableBalance)} GEL** (NBG კურსით: ${fmtGel(consolidated.byOfficialRate.availableBalance)} GEL)`,
      '',
      '**რეკომენდაცია:**',
      '- კომერციული კონვერტაციისას გაითვალისწინეთ TBC-ის ყიდვა/გაყიდვის სპრედი; USD ოვერდრაფტი (100,000 USD) და EUR დაბლოკილი თანხა (8,000 EUR) განცალკევებულია საკუთარი მიმდინარე ნაშთიდან.',
    ];
    return { type: 'final', content: lines.join('\n') };
  }

  const lines = [
    `### FinPilot FX Spread Comparison & Consolidated GEL Net Worth (${fxMode})`,
    '',
    '**TBC Commercial vs NBG Official Rates:**',
    ...spreads.map(
      (s) =>
        `- **${s.currency}/GEL:** TBC Buy **${s.buy.toFixed(4)}** | TBC Sell **${s.sell.toFixed(4)}** | NBG Official **${s.official != null ? s.official.toFixed(4) : '—'}** (Spread: ${s.spread.toFixed(4)} GEL / ${s.spreadPct}%)`,
    ),
    '',
    `**Consolidated GEL Treasury Value (${DEMO_ACCOUNTS.PRIMARY}):**`,
    `- **Current Cash Net Worth (TBC Buy):** **${fmtGel(consolidated.byCommercialBuy.currentBalance)} GEL** (NBG Official: ${fmtGel(consolidated.byOfficialRate.currentBalance)} GEL)`,
    `- **Available Liquidity (TBC Buy):** **${fmtGel(consolidated.byCommercialBuy.availableBalance)} GEL** (NBG Official: ${fmtGel(consolidated.byOfficialRate.availableBalance)} GEL)`,
    '',
    '**CFO Guidance:**',
    '- Commercial liquidation into GEL uses TBC Buy rates; compare against NBG Official rates when valuing multi-currency receivables and scheduling USD/EUR conversions.',
  ];

  return { type: 'final', content: lines.join('\n') };
}

function handleDemoAuditIntent({ ka, toolResults }) {
  const balanceResults = toolResults.filter((r) => r.toolName === 'get_account_balance');
  const movementResults = toolResults.filter((r) => r.toolName === 'get_account_movements');

  if (balanceResults.length === 0) {
    return {
      type: 'tool_calls',
      plan: ka
        ? 'ეტაპი 1: ვამოწმებ GEL, USD და EUR ანგარიშების მიმდინარე, ხელმისაწვდომ, ოვერდრაფტის და დაბლოკილ ბალანსებს.'
        : 'Step 1: Auditing GEL, USD, and EUR account balances for liquidity, overdraft, and blocked funds.',
      toolCalls: [
        {
          id: 'demo-audit-bal-gel',
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.PRIMARY, currency: 'GEL' },
        },
        {
          id: 'demo-audit-bal-usd',
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.PRIMARY, currency: 'USD' },
        },
        {
          id: 'demo-audit-bal-eur',
          name: 'get_account_balance',
          args: { iban: DEMO_ACCOUNTS.PRIMARY, currency: 'EUR' },
        },
      ],
    };
  }

  if (movementResults.length === 0) {
    return {
      type: 'tool_calls',
      plan: ka
        ? 'ეტაპი 2: ვაანალიზებ ბოლო ტრანზაქციებს (შემოსავლები და გასავლები) GEL, USD და EUR ვალუტებში.'
        : 'Step 2: Fetching recent account movements across GEL, USD, and EUR to summarize inflows and outflows.',
      toolCalls: [
        {
          id: 'demo-audit-mov-gel',
          name: 'get_account_movements',
          args: { accountNumber: DEMO_ACCOUNTS.PRIMARY, accountCurrencyCode: 'GEL', pageIndex: 0, pageSize: 20 },
        },
        {
          id: 'demo-audit-mov-usd',
          name: 'get_account_movements',
          args: { accountNumber: DEMO_ACCOUNTS.PRIMARY, accountCurrencyCode: 'USD', pageIndex: 0, pageSize: 20 },
        },
        {
          id: 'demo-audit-mov-eur',
          name: 'get_account_movements',
          args: { accountNumber: DEMO_ACCOUNTS.PRIMARY, accountCurrencyCode: 'EUR', pageIndex: 0, pageSize: 20 },
        },
      ],
    };
  }

  const balancesByCcy = {};
  for (const r of balanceResults) {
    const d = r.content?.data;
    if (d?.currency) balancesByCcy[d.currency] = d;
  }

  const allMovements = movementResults.flatMap((r) => r.content?.data?.movements || []);
  const totalsByCcy = {};
  for (const m of allMovements) {
    if (!totalsByCcy[m.currency]) totalsByCcy[m.currency] = { credit: 0, debit: 0, count: 0 };
    totalsByCcy[m.currency].count += 1;
    if (m.debitCredit === 'Credit') totalsByCcy[m.currency].credit += m.amount;
    if (m.debitCredit === 'Debit') totalsByCcy[m.currency].debit += m.amount;
  }

  const gel = balancesByCcy.GEL;
  const usd = balancesByCcy.USD;
  const eur = balancesByCcy.EUR;

  if (ka) {
    const lines = [
      `### FinPilot ხაზინისა და რისკების აუდიტი (${DEMO_ACCOUNTS.PRIMARY})`,
      '',
      '**ბალანსები:**',
      `- **GEL:** მიმდინარე ${gel?.currentBalance?.toLocaleString()} / ხელმისაწვდომი ${gel?.availableBalance?.toLocaleString()} GEL`,
      `- **USD:** მიმდინარე ${usd?.currentBalance?.toLocaleString()} / ხელმისაწვდომი ${usd?.availableBalance?.toLocaleString()} USD (ოვერდრაფტი: ${usd?.overdraftLimit?.toLocaleString()} USD)`,
      `- **EUR:** მიმდინარე ${eur?.currentBalance?.toLocaleString()} / ხელმისაწვდომი ${eur?.availableBalance?.toLocaleString()} EUR (დაბლოკილი: ${eur?.blockedAmount?.toLocaleString()} EUR)`,
      '',
      '**გამოვლენილი რისკები:**',
      `- **[მაღალი რისკი] დაბლოკილი თანხა EUR-ში:** ${eur?.blockedAmount?.toLocaleString()} EUR დაბლოკილია (მიმდინარე 50,000 vs ხელმისაწვდომი 42,000 EUR).`,
      `- **[საშუალო რისკი] USD ოვერდრაფტის ლიმიტი:** ხელმისაწვდომი 140,000 USD შეიცავს ${usd?.overdraftLimit?.toLocaleString()} USD ოვერდრაფტის რესურსს — არ გამოიყენოთ საკუთარ ლიკვიდობად.`,
      '',
      '**ფულადი ნაკადების შეჯამება (ბოლო ტრანზაქციები):**',
      ...Object.entries(totalsByCcy).map(
        ([ccy, t]) =>
          `- **${ccy}:** შემოსავალი +${t.credit.toLocaleString()} ${ccy} | გასავალი -${t.debit.toLocaleString()} ${ccy} (${t.count} ოპერაცია)`,
      ),
    ];
    return { type: 'final', content: lines.join('\n') };
  }

  const lines = [
    `### FinPilot Treasury & Risk Audit (${DEMO_ACCOUNTS.PRIMARY})`,
    '',
    '**Account Balances:**',
    `- **GEL:** Current ${gel?.currentBalance?.toLocaleString()} / Available ${gel?.availableBalance?.toLocaleString()} GEL`,
    `- **USD:** Current ${usd?.currentBalance?.toLocaleString()} / Available ${usd?.availableBalance?.toLocaleString()} USD (Overdraft limit: ${usd?.overdraftLimit?.toLocaleString()} USD)`,
    `- **EUR:** Current ${eur?.currentBalance?.toLocaleString()} / Available ${eur?.availableBalance?.toLocaleString()} EUR (Blocked: ${eur?.blockedAmount?.toLocaleString()} EUR)`,
    '',
    '**Flagged Treasury Risks:**',
    `- **[HIGH] Blocked EUR Funds:** EUR ${eur?.blockedAmount?.toLocaleString()} is currently blocked (current 50,000 vs available 42,000 EUR).`,
    `- **[MEDIUM] USD Overdraft Exposure:** Available USD 140,000 includes a USD ${usd?.overdraftLimit?.toLocaleString()} overdraft facility above the USD 40,000 cash balance.`,
    '',
    '**Recent Cash-Flow Summary:**',
    ...Object.entries(totalsByCcy).map(
      ([ccy, t]) =>
        `- **${ccy}:** Inflows +${t.credit.toLocaleString()} ${ccy} | Outflows -${t.debit.toLocaleString()} ${ccy} (${t.count} movements)`,
    ),
  ];

  return { type: 'final', content: lines.join('\n') };
}
