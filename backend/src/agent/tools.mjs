/**
 * Agent-ready TBC BIS tool registry.
 * Exports structured tool definitions with JSON Schema parameters,
 * `requiresApproval` safety flags, and `execute(args)` handlers.
 */

import { createTbcBisService } from '../integrations/tbc/bis.mjs';
import { computeConsolidatedGel, createTbcFxService } from '../integrations/tbc/fx.mjs';
import { createSolanaDevnetClient } from '../integrations/solana/client.mjs';
import { DEMO_ACCOUNTS } from '../integrations/tbc/demo-fixtures.mjs';
import {
  MAX_ADDITIONAL_DESCRIPTION_LENGTH,
  MAX_BATCH_TRANSFER_ORDERS,
  MAX_DESCRIPTION_LENGTH,
  MAX_SINGLE_TRANSFER_ORDERS,
  SUPPORTED_CHARGE_DETAILS,
  SUPPORTED_TRANSFER_TYPES,
} from '../integrations/tbc/validators.mjs';

const TRANSFER_ORDER_ITEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['transferExternalId', 'transferType', 'amount', 'currency', 'description'],
  properties: {
    transferExternalId: {
      type: 'string',
      description: 'Unique caller-generated identifier for this transfer order.',
    },
    transferType: {
      type: 'string',
      enum: [...SUPPORTED_TRANSFER_TYPES],
      description: 'TBC BIS transfer type.',
    },
    debitAccount: {
      type: 'string',
      description: 'Sender IBAN (required for single transfers; optional in batch orders when inherited from batch debitAccount).',
    },
    creditAccount: {
      type: 'string',
      description: 'Recipient IBAN (required for all transfer types except TreasuryTransfer).',
    },
    amount: {
      type: 'number',
      exclusiveMinimum: 0,
      description: 'Positive transfer amount.',
    },
    currency: {
      type: 'string',
      pattern: '^[A-Z]{3}$',
      description: '3-letter ISO currency code (GEL, USD, EUR). Must be GEL for TreasuryTransfer.',
    },
    description: {
      type: 'string',
      maxLength: MAX_DESCRIPTION_LENGTH,
      description: `Payment purpose description (max ${MAX_DESCRIPTION_LENGTH} characters).`,
    },
    additionalDescription: {
      type: 'string',
      maxLength: MAX_ADDITIONAL_DESCRIPTION_LENGTH,
      description: `Optional additional payment details (max ${MAX_ADDITIONAL_DESCRIPTION_LENGTH} characters).`,
    },
    treasuryCode: {
      type: 'string',
      pattern: '^\\d{9}$',
      description: '9-digit Georgian State Treasury code (required for TreasuryTransfer).',
    },
    beneficiaryName: {
      type: 'string',
      description: 'Beneficiary full name (required for TransferToOtherBankForeignCurrency).',
    },
    beneficiaryAddress: {
      type: 'string',
      description: 'Beneficiary address (required for TransferToOtherBankForeignCurrency).',
    },
    beneficiaryBankCode: {
      type: 'string',
      description: 'Beneficiary bank SWIFT/BIC code (required for TransferToOtherBankForeignCurrency).',
    },
    beneficiaryBankName: {
      type: 'string',
      description: 'Beneficiary bank name (required for TransferToOtherBankForeignCurrency).',
    },
    chargeDetails: {
      type: 'string',
      enum: [...SUPPORTED_CHARGE_DETAILS],
      description: 'FX wire fee allocation: SHA or OUR (required for TransferToOtherBankForeignCurrency).',
    },
  },
};

export function createTbcTools(
  bisService = createTbcBisService(),
  fxService = createTbcFxService({
    mode: bisService.getMode() === 'demo' && !process.env.TBC_FX_API_KEY ? 'demo' : undefined,
  }),
  solanaClient = createSolanaDevnetClient(),
) {
  const tools = [
    {
      name: 'get_account_balance',
      category: 'accounts',
      requiresApproval: false,
      description:
        'Retrieve current balance, available balance, overdraft limit, and blocked amount for a TBC account IBAN and currency.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['iban', 'currency'],
        properties: {
          iban: { type: 'string', description: 'Account IBAN (e.g. GE48TB7873440574631292).' },
          currency: { type: 'string', pattern: '^[A-Z]{3}$', description: '3-letter ISO currency code (GEL, USD, EUR).' },
        },
      },
      execute: (args) => bisService.getAccountBalance(args),
    },
    {
      name: 'get_account_statements',
      category: 'accounts',
      requiresApproval: false,
      description:
        'Retrieve an account statement with opening/closing balances, debit/credit totals, and movements for a date period.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['accountNumber', 'accountCurrencyCode'],
        properties: {
          accountNumber: { type: 'string', description: 'Account IBAN.' },
          accountCurrencyCode: { type: 'string', pattern: '^[A-Z]{3}$', description: '3-letter ISO currency code.' },
          periodFrom: { type: 'string', description: 'Optional inclusive start date/timestamp (ISO 8601).' },
          periodTo: { type: 'string', description: 'Optional inclusive end date/timestamp (ISO 8601).' },
        },
      },
      execute: (args) => bisService.getAccountStatements(args),
    },
    {
      name: 'get_account_movements',
      category: 'accounts',
      requiresApproval: false,
      description:
        'List paginated account movements (transactions) with optional date range and incremental timestamp filtering.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['accountNumber', 'accountCurrencyCode'],
        properties: {
          accountNumber: { type: 'string', description: 'Account IBAN.' },
          accountCurrencyCode: { type: 'string', pattern: '^[A-Z]{3}$', description: '3-letter ISO currency code.' },
          periodFrom: { type: 'string', description: 'Optional inclusive start date/timestamp (ISO 8601).' },
          periodTo: { type: 'string', description: 'Optional inclusive end date/timestamp (ISO 8601).' },
          lastMovementTimeStamp: {
            type: 'string',
            description: 'Optional ISO timestamp cursor; returns movements strictly after this timestamp.',
          },
          pageIndex: { type: 'integer', minimum: 0, description: '0-based page index (default 0).' },
          pageSize: { type: 'integer', minimum: 1, maximum: 1000, description: 'Items per page (default 50, max 1000).' },
        },
      },
      execute: (args) => bisService.getAccountMovements(args),
    },
    {
      name: 'get_movement_details',
      category: 'accounts',
      requiresApproval: false,
      description: 'Retrieve detailed metadata for a single account movement by its movementId.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['movementId'],
        properties: {
          movementId: { type: 'string', description: 'Movement identifier (e.g. MOV-2026-0001).' },
        },
      },
      execute: (args) => bisService.getMovementDetails(args),
    },
    {
      name: 'import_single_transfers',
      category: 'transfers',
      requiresApproval: true,
      description:
        'Initiate 1 to 10 single transfer orders via TBC BIS (POST /bab/v1/transfers/single). Requires explicit human approval before execution.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['singleTransferOrders'],
        properties: {
          singleTransferOrders: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_SINGLE_TRANSFER_ORDERS,
            items: TRANSFER_ORDER_ITEM_SCHEMA,
            description: `List of 1 to ${MAX_SINGLE_TRANSFER_ORDERS} single transfer orders with unique transferExternalId values.`,
          },
        },
      },
      execute: (args) => bisService.importSingleTransfers(args),
    },
    {
      name: 'import_batch_transfer',
      category: 'transfers',
      requiresApproval: true,
      description:
        'Initiate a named batch transfer of 1 to 1000 orders from a single debit account via TBC BIS (POST /bab/v1/transfers/batch). Requires explicit human approval before execution.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['batchTransferExternalId', 'batchName', 'debitAccount', 'transferOrders'],
        properties: {
          batchTransferExternalId: {
            type: 'string',
            description: 'Unique caller-generated external ID for the batch.',
          },
          batchName: {
            type: 'string',
            description: 'Human-readable name for the batch (e.g. "December Payroll").',
          },
          debitAccount: {
            type: 'string',
            description: 'Source IBAN debited for all orders in the batch.',
          },
          transferOrders: {
            type: 'array',
            minItems: 1,
            maxItems: MAX_BATCH_TRANSFER_ORDERS,
            items: TRANSFER_ORDER_ITEM_SCHEMA,
            description: `List of 1 to ${MAX_BATCH_TRANSFER_ORDERS} transfer orders.`,
          },
        },
      },
      execute: (args) => bisService.importBatchTransfer(args),
    },
    {
      name: 'get_single_transfer_status',
      category: 'transfers',
      requiresApproval: false,
      description: 'Check the current status of a single transfer by its TBC transferId.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['transferId'],
        properties: {
          transferId: { type: 'string', description: 'TBC-assigned single transfer ID.' },
        },
      },
      execute: (args) => bisService.getSingleTransferStatus(args),
    },
    {
      name: 'get_batch_transfer_status',
      category: 'transfers',
      requiresApproval: false,
      description: 'Check the current status and counts of a batch transfer by its TBC batchId.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['batchId'],
        properties: {
          batchId: { type: 'string', description: 'TBC-assigned batch transfer ID.' },
        },
      },
      execute: (args) => bisService.getBatchTransferStatus(args),
    },
    {
      name: 'get_single_transfer_by_external_id',
      category: 'transfers',
      requiresApproval: false,
      description: 'Look up a single transfer record by its caller-supplied transferExternalId.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['transferExternalId'],
        properties: {
          transferExternalId: { type: 'string', description: 'Caller-supplied transferExternalId.' },
        },
      },
      execute: (args) => bisService.getSingleTransferByExternalId(args),
    },
    {
      name: 'get_batch_transfer_by_external_id',
      category: 'transfers',
      requiresApproval: false,
      description: 'Look up a batch transfer record and its orders by caller-supplied batchTransferExternalId.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['batchTransferExternalId'],
        properties: {
          batchTransferExternalId: { type: 'string', description: 'Caller-supplied batchTransferExternalId.' },
        },
      },
      execute: (args) => bisService.getBatchTransferByExternalId(args),
    },
    {
      name: 'get_commercial_exchange_rates',
      category: 'fx',
      requiresApproval: false,
      description:
        'Retrieve TBC Bank commercial buy and sell exchange rates against GEL for requested currencies (e.g. USD, EUR).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          currencies: {
            type: 'array',
            items: { type: 'string', pattern: '^[A-Z]{3}$' },
            description: 'Optional list of 3-letter ISO currency codes (defaults to ["USD", "EUR"]).',
          },
        },
      },
      execute: (args) => fxService.getCommercialRates(args),
    },
    {
      name: 'get_official_exchange_rates',
      category: 'fx',
      requiresApproval: false,
      description:
        'Retrieve National Bank of Georgia (NBG) official exchange rates against GEL for requested currencies and optional date.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          currencies: {
            type: 'array',
            items: { type: 'string', pattern: '^[A-Z]{3}$' },
            description: 'Optional list of 3-letter ISO currency codes (defaults to ["USD", "EUR"]).',
          },
          date: {
            type: 'string',
            description: 'Optional ISO date (YYYY-MM-DD) for historical NBG rates.',
          },
        },
      },
      execute: (args) => fxService.getOfficialRates(args),
    },
    {
      name: 'convert_currency',
      category: 'fx',
      requiresApproval: false,
      description:
        'Convert an amount between two currencies using either TBC commercial rates ("commercial") or NBG official rates ("nbg").',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['amount', 'from', 'to'],
        properties: {
          amount: {
            type: 'number',
            exclusiveMinimum: 0,
            description: 'Positive amount to convert.',
          },
          from: {
            type: 'string',
            pattern: '^[A-Z]{3}$',
            description: '3-letter source ISO currency code (e.g. USD, EUR, GEL).',
          },
          to: {
            type: 'string',
            pattern: '^[A-Z]{3}$',
            description: '3-letter target ISO currency code (e.g. GEL, USD, EUR).',
          },
          rateType: {
            type: 'string',
            enum: ['commercial', 'nbg'],
            description: 'Rate source: "commercial" (default, TBC Bank) or "nbg" (National Bank of Georgia official).',
          },
        },
      },
      execute: (args = {}) =>
        args.rateType === 'nbg'
          ? fxService.convertOfficial(args)
          : fxService.convertCommercial(args),
    },
    {
      name: 'get_consolidated_gel_position',
      category: 'fx',
      requiresApproval: false,
      description:
        'Compute the exact consolidated GEL position of a TBC account across GEL, USD and EUR: cash net worth (from currentBalance) and available liquidity (from availableBalance, includes overdraft), valued at TBC commercial buy rates and NBG official rates, with a per-currency breakdown. Use this for any net worth or liquidity total instead of adding up converted balances yourself.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          iban: {
            type: 'string',
            description: `Account IBAN (defaults to ${DEMO_ACCOUNTS.PRIMARY}).`,
          },
        },
      },
      execute: async ({ iban = DEMO_ACCOUNTS.PRIMARY } = {}) => {
        const currencies = ['GEL', 'USD', 'EUR'];
        const [balanceEntries, commercialRes, officialRes] = await Promise.all([
          Promise.all(
            currencies.map(async (currency) => {
              const res = await bisService.getAccountBalance({ iban, currency });
              return [currency, res.data];
            }),
          ),
          fxService.getCommercialRates({ currencies: ['USD', 'EUR'] }),
          fxService.getOfficialRates({ currencies: ['USD', 'EUR'] }),
        ]);
        const balances = Object.fromEntries(balanceEntries);
        const consolidated = computeConsolidatedGel(balances, commercialRes.data, officialRes.data);
        return {
          iban,
          balances,
          cashNetWorthGel: {
            tbcCommercialBuy: consolidated.byCommercialBuy.currentBalance,
            nbgOfficial: consolidated.byOfficialRate.currentBalance,
          },
          availableLiquidityGel: {
            tbcCommercialBuy: consolidated.byCommercialBuy.availableBalance,
            nbgOfficial: consolidated.byOfficialRate.availableBalance,
          },
          breakdown: {
            tbcCommercialBuy: consolidated.byCommercialBuy.breakdown,
            nbgOfficial: consolidated.byOfficialRate.breakdown,
          },
        };
      },
    },
    {
      name: 'get_solana_treasury_balance',
      category: 'solana',
      requiresApproval: false,
      description:
        'Retrieve the FinPilot Solana Devnet treasury address, SOL balance, lamports, and Devnet Explorer URL (or check any valid Base58 Solana address).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          address: {
            type: 'string',
            description:
              'Optional 32-byte Base58 Solana Devnet address. Defaults to the FinPilot treasury address.',
          },
        },
      },
      execute: (args = {}) => solanaClient.getBalance(args.address),
    },
    {
      name: 'verify_solana_transaction',
      category: 'solana',
      requiresApproval: false,
      description:
        'Verify a Solana Devnet transaction signature on-chain and return its confirmation status, slot, error state, and Solana Explorer Devnet URL.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['signature'],
        properties: {
          signature: {
            type: 'string',
            description: 'Base58 Solana Devnet transaction signature.',
          },
        },
      },
      execute: (args = {}) => solanaClient.verifyTransaction(args.signature),
    },
    {
      name: 'execute_solana_devnet_payout',
      category: 'solana',
      requiresApproval: true,
      description:
        'Sign and broadcast a SOL payout on Solana Devnet (never mainnet) to a validated 32-byte Base58 recipient address. Requires explicit human approval before signing.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['toAddress', 'amountSol'],
        properties: {
          toAddress: {
            type: 'string',
            description: 'Recipient 32-byte Base58 Solana Devnet public key.',
          },
          amountSol: {
            type: 'number',
            exclusiveMinimum: 0,
            description: 'Positive SOL amount to transfer on Solana Devnet.',
          },
          memo: {
            type: 'string',
            maxLength: 140,
            description: 'Optional payout memo/reference.',
          },
        },
      },
      execute: (args = {}) => solanaClient.sendSolTransfer(args),
    },
  ];

  const byName = new Map(tools.map((tool) => [tool.name, tool]));

  return {
    mode: bisService.mode,
    getMode: () => bisService.getMode(),
    tools,
    getTool(name) {
      return byName.get(name) || null;
    },
    getToolSchemas() {
      return tools.map(({ name, category, description, parameters, requiresApproval }) => ({
        name,
        category,
        description,
        parameters,
        requiresApproval,
      }));
    },
    async executeTool(name, args) {
      const tool = byName.get(name);
      if (!tool) {
        throw new Error(`Unknown TBC tool: "${name}"`);
      }
      return tool.execute(args);
    },
  };
}
