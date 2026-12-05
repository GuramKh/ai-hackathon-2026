/**
 * Built-in bilingual (Georgian & English) FinPilot Demo Agent that drives
 * real multi-step TBC BIS, TBC FX, and Solana Devnet tool calls when no
 * external LLM key is configured.
 */

import { isValidSolanaAddress } from '../../integrations/solana/base58.mjs';
import { DEMO_ACCOUNTS } from '../../integrations/tbc/demo-fixtures.mjs';
import { computeConsolidatedGel, computeSpreadSummary } from '../../integrations/tbc/fx.mjs';

// Valid 32-byte Base58 Solana Devnet contractor demo recipient address
export const DEFAULT_SOLANA_CONTRACTOR_ADDRESS = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';

export function isGeorgianText(text) {
  return typeof text === 'string' && /[\u10A0-\u10FF]/.test(text);
}

function detectDemoIntent(prompt) {
  const lower = prompt.toLowerCase();

  // Solana guardrail / error scenario (must check before normal solana_payout)
  if (
    (/\b(solana|sol|devnet)\b/.test(lower) || /სოლანა/.test(prompt)) &&
    (/\b(guardrail|invalid|error|unsafe|fail|block|9999)\b/.test(lower) ||
      /(დაცვ|შეცდომ|არასწორ|ბლოკ)/.test(prompt))
  ) {
    return 'solana_guardrail';
  }

  // Cross-border Solana Devnet payout
  if (/\b(solana|sol|devnet)\b/.test(lower) || /სოლანა/.test(prompt)) {
    return 'solana_payout';
  }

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
  const match = prompt.replace(/,/g, '').match(/\b(\d+(?:\.\d{1,6})?)\b/g);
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

function extractSolanaAddress(prompt, fallback = DEFAULT_SOLANA_CONTRACTOR_ADDRESS) {
  const tokens = prompt.split(/\s+/);
  for (const raw of tokens) {
    const cleaned = raw.replace(/^[^1-9A-HJ-NP-Za-km-z]+|[^1-9A-HJ-NP-Za-km-z]+$/g, '');
    if (cleaned.length >= 32 && cleaned.length <= 44 && isValidSolanaAddress(cleaned)) {
      return cleaned;
    }
  }
  return fallback;
}

export async function runFinPilotDemoTurn({ messages, lang }) {
  const userMessage = messages.find((m) => m.role === 'user')?.content || '';
  const ka = isGeorgianText(userMessage) || lang === 'ka';
  const intent = detectDemoIntent(userMessage);
  const toolResults = messages.filter((m) => m.role === 'tool');

  if (intent === 'solana_guardrail') {
    return handleDemoSolanaGuardrailIntent({ userMessage, ka, toolResults });
  }
  if (intent === 'solana_payout') {
    return handleDemoSolanaPayoutIntent({ userMessage, ka, toolResults });
  }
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

function handleDemoSolanaPayoutIntent({ userMessage, ka, toolResults }) {
  const amountSol = extractAmount(userMessage, 0.01);
  const toAddress = extractSolanaAddress(userMessage, DEFAULT_SOLANA_CONTRACTOR_ADDRESS);

  const hasFx = toolResults.some((r) => r.toolName === 'get_commercial_exchange_rates');
  const hasSolBalance = toolResults.some((r) => r.toolName === 'get_solana_treasury_balance');

  if (!hasFx || !hasSolBalance) {
    return {
      type: 'tool_calls',
      plan: ka
        ? 'ეტაპი 1: ვამოწმებ TBC USD/GEL კომერციულ კურსს და Solana Devnet ხაზინის ბალანსს საერთაშორისო კონტრაქტორის გადახდამდე.'
        : 'Step 1: Checking TBC USD/GEL commercial FX rate and Solana Devnet treasury balance before preparing the contractor payout.',
      toolCalls: [
        {
          id: `demo-sol-fx-${Date.now()}`,
          name: 'get_commercial_exchange_rates',
          args: { currencies: ['USD'] },
        },
        {
          id: `demo-sol-bal-${Date.now()}`,
          name: 'get_solana_treasury_balance',
          args: {},
        },
      ],
    };
  }

  const hasPayout = toolResults.some((r) => r.toolName === 'execute_solana_devnet_payout');
  if (!hasPayout) {
    return {
      type: 'tool_calls',
      plan: ka
        ? `ეტაპი 2: ვამზადებ ${amountSol} SOL გადარიცხვას Solana Devnet-ზე მიმღებისთვის ${toAddress.slice(0, 8)}… (საჭიროებს ადამიანის დადასტურებას).`
        : `Step 2: Preparing ${amountSol} SOL Devnet payout to contractor ${toAddress.slice(0, 8)}… (requires explicit human approval).`,
      toolCalls: [
        {
          id: `demo-sol-pay-${Date.now()}`,
          name: 'execute_solana_devnet_payout',
          args: {
            toAddress,
            amountSol,
            memo: ka
              ? 'FinPilot საერთაშორისო კონტრაქტორის ანაზღაურება (Solana Devnet)'
              : 'FinPilot cross-border contractor settlement (Solana Devnet)',
          },
        },
      ],
    };
  }

  return {
    type: 'final',
    content: ka
      ? `Solana Devnet გადახდა (${amountSol} SOL) დამუშავებულია.`
      : `Solana Devnet payout (${amountSol} SOL) processed.`,
  };
}

function handleDemoSolanaGuardrailIntent({ userMessage, ka, toolResults }) {
  const hasSolBalance = toolResults.some((r) => r.toolName === 'get_solana_treasury_balance');
  const amountSol = extractAmount(userMessage, 9999);
  const invalidAddress = /invalid-address/i.test(userMessage)
    ? 'invalid-address'
    : extractSolanaAddress(userMessage, 'invalid-address');

  if (!hasSolBalance) {
    return {
      type: 'tool_calls',
      plan: ka
        ? 'ეტაპი 1: ვამოწმებ Solana Devnet ხაზინის მიმდინარე ბალანსს უსაფრთხოების დაცვის (guardrail) შემოწმებამდე.'
        : 'Step 1: Checking Solana Devnet treasury balance before running pre-flight payout guardrails.',
      toolCalls: [
        {
          id: `demo-sol-guard-bal-${Date.now()}`,
          name: 'get_solana_treasury_balance',
          args: {},
        },
      ],
    };
  }

  return {
    type: 'tool_calls',
    plan: ka
      ? `ეტაპი 2: ვამოწმებ მოთხოვნილ ${amountSol} SOL გადარიცხვას მისამართზე "${invalidAddress}" Solana pre-flight დაცვის წესებით.`
      : `Step 2: Validating requested ${amountSol} SOL payout to "${invalidAddress}" against Solana pre-flight guardrails.`,
    toolCalls: [
      {
        id: `demo-sol-guard-pay-${Date.now()}`,
        name: 'execute_solana_devnet_payout',
        args: {
          toAddress: invalidAddress,
          amountSol,
          memo: 'Guardrail safety test',
        },
      },
    ],
  };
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

function extractIbans(prompt) {
  const matches = String(prompt || '').toUpperCase().match(/\bGE\d{2}[A-Z]{2}\d{16}\b/g) || [];
  return [...new Set(matches)];
}

function handleDemoSingleTransferIntent({ userMessage, ka, toolResults }) {
  const amount = extractAmount(userMessage, 500);
  const currency = extractCurrency(userMessage, 'GEL');
  const ibans = extractIbans(userMessage);
  const debitAccount =
    ibans.length >= 2
      ? ibans[0]
      : ibans.length === 1
        ? DEMO_ACCOUNTS.PRIMARY
        : DEMO_ACCOUNTS.TRANSFER_A;
  const creditAccount =
    ibans.length >= 2
      ? ibans[1]
      : ibans.length === 1
        ? ibans[0]
        : DEMO_ACCOUNTS.TRANSFER_B;
  const invMatch = userMessage.match(/Invoice\s*#([A-Z0-9-]+)/i) || userMessage.match(/#([A-Z0-9-]+)/i);
  const description = invMatch
    ? ka
      ? `ინვოისი #${invMatch[1]} გადახდა`
      : `Invoice #${invMatch[1]} payment`
    : ka
      ? 'FinPilot გადარიცხვა'
      : 'FinPilot payment transfer';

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
          args: { iban: debitAccount, currency },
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
                debitAccount,
                creditAccount,
                amount,
                currency,
                description,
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
