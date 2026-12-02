/**
 * Offline TBC BIS Demo Fixtures & Stateful In-Memory Store.
 * Mirrors TBC Sandbox test accounts, balances, movements, statements, and transfer endpoints.
 */

import { TbcApiError } from './tbc-client.mjs';

export const DEMO_ACCOUNTS = Object.freeze({
  PRIMARY: 'GE48TB7873440574631292',
  TRANSFER_A: 'GE29TB7777777777777777',
  TRANSFER_B: 'GE29TB9999999999999999',
});

function buildInitialBalances() {
  return {
    [DEMO_ACCOUNTS.PRIMARY]: {
      GEL: {
        accountNumber: DEMO_ACCOUNTS.PRIMARY,
        currency: 'GEL',
        currentBalance: 50000,
        availableBalance: 50000,
        overdraftLimit: null,
        blockedAmount: 0,
      },
      USD: {
        accountNumber: DEMO_ACCOUNTS.PRIMARY,
        currency: 'USD',
        currentBalance: 40000,
        availableBalance: 140000,
        overdraftLimit: 100000,
        blockedAmount: 0,
      },
      EUR: {
        accountNumber: DEMO_ACCOUNTS.PRIMARY,
        currency: 'EUR',
        currentBalance: 50000,
        availableBalance: 42000,
        overdraftLimit: null,
        blockedAmount: 8000,
      },
    },
    [DEMO_ACCOUNTS.TRANSFER_A]: {
      GEL: {
        accountNumber: DEMO_ACCOUNTS.TRANSFER_A,
        currency: 'GEL',
        currentBalance: 125000,
        availableBalance: 125000,
        overdraftLimit: null,
        blockedAmount: 0,
      },
      USD: {
        accountNumber: DEMO_ACCOUNTS.TRANSFER_A,
        currency: 'USD',
        currentBalance: 25000,
        availableBalance: 25000,
        overdraftLimit: null,
        blockedAmount: 0,
      },
      EUR: {
        accountNumber: DEMO_ACCOUNTS.TRANSFER_A,
        currency: 'EUR',
        currentBalance: 18500,
        availableBalance: 18500,
        overdraftLimit: null,
        blockedAmount: 0,
      },
    },
    [DEMO_ACCOUNTS.TRANSFER_B]: {
      GEL: {
        accountNumber: DEMO_ACCOUNTS.TRANSFER_B,
        currency: 'GEL',
        currentBalance: 75000,
        availableBalance: 75000,
        overdraftLimit: null,
        blockedAmount: 0,
      },
      USD: {
        accountNumber: DEMO_ACCOUNTS.TRANSFER_B,
        currency: 'USD',
        currentBalance: 15000,
        availableBalance: 15000,
        overdraftLimit: null,
        blockedAmount: 0,
      },
      EUR: {
        accountNumber: DEMO_ACCOUNTS.TRANSFER_B,
        currency: 'EUR',
        currentBalance: 12000,
        availableBalance: 12000,
        overdraftLimit: null,
        blockedAmount: 0,
      },
    },
  };
}

function buildInitialMovements() {
  return [
    {
      movementId: 'MOV-2026-0001',
      accountNumber: DEMO_ACCOUNTS.PRIMARY,
      currency: 'GEL',
      amount: 24500.0,
      debitCredit: 'Credit',
      valueDate: '2026-11-18',
      bookingDate: '2026-11-18',
      timestamp: '2026-11-18T09:15:00Z',
      description: 'Invoice #INV-2026-412 settlement - Georgian Retail LLC',
      additionalDescription: 'Contract #GR-884 quarterly distribution',
      counterpartyName: 'Georgian Retail LLC',
      counterpartyAccount: 'GE11BG0000000123456789',
      documentNumber: 'DOC-1001',
      status: 'Completed',
    },
    {
      movementId: 'MOV-2026-0002',
      accountNumber: DEMO_ACCOUNTS.PRIMARY,
      currency: 'GEL',
      amount: 8420.5,
      debitCredit: 'Debit',
      valueDate: '2026-11-20',
      bookingDate: '2026-11-20',
      timestamp: '2026-11-20T11:30:00Z',
      description: 'VAT & Income Tax payment - Revenue Service',
      additionalDescription: 'Treasury code 101001000 monthly filing',
      counterpartyName: 'State Treasury of Georgia',
      counterpartyAccount: '101001000',
      documentNumber: 'DOC-1002',
      status: 'Completed',
    },
    {
      movementId: 'MOV-2026-0003',
      accountNumber: DEMO_ACCOUNTS.PRIMARY,
      currency: 'GEL',
      amount: 12600.0,
      debitCredit: 'Debit',
      valueDate: '2026-11-25',
      bookingDate: '2026-11-25',
      timestamp: '2026-11-25T14:05:00Z',
      description: 'November payroll batch - Engineering & Ops',
      additionalDescription: 'Batch REF PAY-2026-11',
      counterpartyName: 'Payroll Distribution',
      counterpartyAccount: DEMO_ACCOUNTS.TRANSFER_A,
      documentNumber: 'DOC-1003',
      status: 'Completed',
    },
    {
      movementId: 'MOV-2026-0004',
      accountNumber: DEMO_ACCOUNTS.PRIMARY,
      currency: 'GEL',
      amount: 3200.0,
      debitCredit: 'Debit',
      valueDate: '2026-11-28',
      bookingDate: '2026-11-28',
      timestamp: '2026-11-28T16:45:00Z',
      description: 'Office lease Tbilisi Tech Park - Dec 2026',
      additionalDescription: 'Lease agreement #TP-2025-19',
      counterpartyName: 'Tbilisi Tech Park JSC',
      counterpartyAccount: DEMO_ACCOUNTS.TRANSFER_B,
      documentNumber: 'DOC-1004',
      status: 'Completed',
    },
    {
      movementId: 'MOV-2026-0005',
      accountNumber: DEMO_ACCOUNTS.PRIMARY,
      currency: 'USD',
      amount: 18500.0,
      debitCredit: 'Credit',
      valueDate: '2026-11-22',
      bookingDate: '2026-11-22',
      timestamp: '2026-11-22T10:20:00Z',
      description: 'SaaS enterprise annual license - Acme Corp',
      additionalDescription: 'SWIFT wire ref US-99421',
      counterpartyName: 'Acme Corp Inc.',
      counterpartyAccount: 'US64SVBKUS6S3300958879',
      documentNumber: 'DOC-1005',
      status: 'Completed',
    },
    {
      movementId: 'MOV-2026-0006',
      accountNumber: DEMO_ACCOUNTS.PRIMARY,
      currency: 'USD',
      amount: 4250.0,
      debitCredit: 'Debit',
      valueDate: '2026-11-27',
      bookingDate: '2026-11-27',
      timestamp: '2026-11-27T15:10:00Z',
      description: 'Cloud infrastructure & AI API usage - Nov 2026',
      additionalDescription: 'Invoice #CLD-2026-11',
      counterpartyName: 'CloudScale Services Inc.',
      counterpartyAccount: 'US12CHASUS330011223344',
      documentNumber: 'DOC-1006',
      status: 'Completed',
    },
    {
      movementId: 'MOV-2026-0007',
      accountNumber: DEMO_ACCOUNTS.PRIMARY,
      currency: 'EUR',
      amount: 8000.0,
      debitCredit: 'Debit',
      valueDate: '2026-11-29',
      bookingDate: '2026-11-29',
      timestamp: '2026-11-29T12:00:00Z',
      description: 'Hardware supplier escrow hold - EuroTech GmbH',
      additionalDescription: 'PO #EU-7781 blocked pending customs release',
      counterpartyName: 'EuroTech GmbH',
      counterpartyAccount: 'DE89370400440532013000',
      documentNumber: 'DOC-1007',
      status: 'Blocked',
    },
  ];
}

export class TbcDemoStore {
  #balances;
  #movements;
  #singleTransfersById = new Map();
  #singleTransfersByExternalId = new Map();
  #batchTransfersById = new Map();
  #batchTransfersByExternalId = new Map();
  #sequence = 1;

  constructor() {
    this.#balances = buildInitialBalances();
    this.#movements = buildInitialMovements();
    this.#seedInitialTransfers();
  }

  #seedInitialTransfers() {
    const seededSingle = {
      transferId: 'DEMO-TRF-1000',
      transferExternalId: 'ext-seed-single-001',
      transferType: 'TransferWithinBank',
      debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
      creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
      amount: 1500,
      currency: 'GEL',
      description: 'Seeded demo vendor payment',
      status: 'Completed',
      createdAt: '2026-11-30T10:00:00Z',
      updatedAt: '2026-11-30T10:02:00Z',
    };
    this.#singleTransfersById.set(seededSingle.transferId, seededSingle);
    this.#singleTransfersByExternalId.set(seededSingle.transferExternalId, seededSingle);

    const seededBatch = {
      batchTransferId: 'DEMO-BATCH-1000',
      batchTransferExternalId: 'ext-seed-batch-001',
      batchName: 'Seeded Demo Payroll Batch',
      debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
      status: 'Completed',
      totalOrders: 2,
      succeededOrders: 2,
      failedOrders: 0,
      totalAmount: 4500,
      currency: 'GEL',
      createdAt: '2026-11-30T11:00:00Z',
      updatedAt: '2026-11-30T11:05:00Z',
      transferOrders: [
        {
          transferExternalId: 'ext-seed-batch-item-1',
          transferType: 'TransferWithinBank',
          debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
          creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
          amount: 2500,
          currency: 'GEL',
          description: 'Salary - Nino K.',
          status: 'Completed',
        },
        {
          transferExternalId: 'ext-seed-batch-item-2',
          transferType: 'TransferWithinBank',
          debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
          creditAccount: DEMO_ACCOUNTS.PRIMARY,
          amount: 2000,
          currency: 'GEL',
          description: 'Salary - Giorgi M.',
          status: 'Completed',
        },
      ],
    };
    this.#batchTransfersById.set(seededBatch.batchTransferId, seededBatch);
    this.#batchTransfersByExternalId.set(seededBatch.batchTransferExternalId, seededBatch);
  }

  getAccountBalance({ iban, currency }) {
    const account = this.#balances[iban];
    if (!account || !account[currency]) {
      throw new TbcApiError(`Account ${iban} (${currency}) not found in demo fixtures.`, {
        status: 404,
        path: `/bab/v1/accounts/${iban}/balances/${currency}`,
        method: 'GET',
      });
    }
    return structuredClone(account[currency]);
  }

  getAccountStatements({ accountNumber, accountCurrencyCode, periodFrom, periodTo }) {
    const balance = this.getAccountBalance({ iban: accountNumber, currency: accountCurrencyCode });
    const filtered = this.#filterMovements({
      accountNumber,
      accountCurrencyCode,
      periodFrom,
      periodTo,
    });

    let totalDebit = 0;
    let totalCredit = 0;
    for (const mov of filtered) {
      if (mov.debitCredit === 'Debit') totalDebit += mov.amount;
      if (mov.debitCredit === 'Credit') totalCredit += mov.amount;
    }

    const closingBalance = balance.currentBalance;
    const openingBalance = Number((closingBalance - totalCredit + totalDebit).toFixed(2));

    return {
      accountNumber,
      currency: accountCurrencyCode,
      periodFrom: periodFrom || null,
      periodTo: periodTo || null,
      openingBalance,
      closingBalance,
      totalDebit: Number(totalDebit.toFixed(2)),
      totalCredit: Number(totalCredit.toFixed(2)),
      turnoverCount: filtered.length,
      movements: structuredClone(filtered),
    };
  }

  getAccountMovements({
    accountNumber,
    accountCurrencyCode,
    periodFrom,
    periodTo,
    lastMovementTimeStamp,
    pageIndex = 0,
    pageSize = 50,
  }) {
    // Ensure account/currency exists
    this.getAccountBalance({ iban: accountNumber, currency: accountCurrencyCode });

    const filtered = this.#filterMovements({
      accountNumber,
      accountCurrencyCode,
      periodFrom,
      periodTo,
      lastMovementTimeStamp,
    });

    const start = pageIndex * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return {
      accountNumber,
      currency: accountCurrencyCode,
      pageIndex,
      pageSize,
      totalCount: filtered.length,
      hasMore: start + items.length < filtered.length,
      movements: structuredClone(items),
    };
  }

  getMovementDetails(movementId) {
    const found = this.#movements.find((m) => m.movementId === movementId);
    if (!found) {
      throw new TbcApiError(`Movement "${movementId}" not found.`, {
        status: 404,
        path: `/bab/v1/accounts/movements/${movementId}`,
        method: 'GET',
      });
    }
    return structuredClone(found);
  }

  importSingleTransfers(validOrders) {
    const succeeded = [];
    const failed = [];
    const nowIso = new Date().toISOString();

    for (const order of validOrders) {
      if (this.#singleTransfersByExternalId.has(order.transferExternalId)) {
        failed.push({
          transferExternalId: order.transferExternalId,
          status: 'Failed',
          errors: [
            {
              field: 'transferExternalId',
              code: 'ALREADY_EXISTS',
              message: `Transfer with external ID "${order.transferExternalId}" already exists.`,
            },
          ],
        });
        continue;
      }

      const transferId = `DEMO-TRF-${1000 + this.#sequence++}`;
      const record = {
        transferId,
        ...structuredClone(order),
        status: 'Imported',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.#singleTransfersById.set(transferId, record);
      this.#singleTransfersByExternalId.set(order.transferExternalId, record);

      succeeded.push({
        transferId,
        transferExternalId: order.transferExternalId,
        status: record.status,
      });
    }

    return {
      status: 207,
      succeeded,
      failed,
    };
  }

  importBatchTransfer({ batchTransferExternalId, batchName, debitAccount, transferOrders }) {
    if (this.#batchTransfersByExternalId.has(batchTransferExternalId)) {
      throw new TbcApiError(
        `Batch transfer with external ID "${batchTransferExternalId}" already exists.`,
        {
          status: 409,
          path: '/bab/v1/transfers/batch',
          method: 'POST',
        },
      );
    }

    const batchTransferId = `DEMO-BATCH-${1000 + this.#sequence++}`;
    const nowIso = new Date().toISOString();
    const totalAmount = Number(
      transferOrders.reduce((sum, item) => sum + item.amount, 0).toFixed(2),
    );

    const record = {
      batchTransferId,
      batchTransferExternalId,
      batchName,
      debitAccount,
      status: 'Imported',
      totalOrders: transferOrders.length,
      succeededOrders: transferOrders.length,
      failedOrders: 0,
      totalAmount,
      currency: transferOrders[0]?.currency || 'GEL',
      createdAt: nowIso,
      updatedAt: nowIso,
      transferOrders: transferOrders.map((order) => ({
        ...structuredClone(order),
        status: 'Imported',
      })),
    };

    this.#batchTransfersById.set(batchTransferId, record);
    this.#batchTransfersByExternalId.set(batchTransferExternalId, record);

    return {
      status: 201,
      batchTransferId,
      batchTransferExternalId,
      batchName,
      statusText: record.status,
      totalOrders: record.totalOrders,
    };
  }

  getSingleTransferStatus(transferId) {
    const record = this.#singleTransfersById.get(transferId);
    if (!record) {
      throw new TbcApiError(`Single transfer "${transferId}" not found.`, {
        status: 404,
        path: `/bab/v1/transfers/single/${transferId}/status`,
        method: 'GET',
      });
    }
    return {
      transferId: record.transferId,
      transferExternalId: record.transferExternalId,
      status: record.status,
      updatedAt: record.updatedAt,
    };
  }

  getBatchTransferStatus(batchId) {
    const record = this.#batchTransfersById.get(batchId);
    if (!record) {
      throw new TbcApiError(`Batch transfer "${batchId}" not found.`, {
        status: 404,
        path: `/bab/v1/transfers/batch/${batchId}/status`,
        method: 'GET',
      });
    }
    return {
      batchTransferId: record.batchTransferId,
      batchTransferExternalId: record.batchTransferExternalId,
      batchName: record.batchName,
      status: record.status,
      totalOrders: record.totalOrders,
      succeededOrders: record.succeededOrders,
      failedOrders: record.failedOrders,
      updatedAt: record.updatedAt,
    };
  }

  getSingleTransferByExternalId(transferExternalId) {
    const record = this.#singleTransfersByExternalId.get(transferExternalId);
    if (!record) {
      throw new TbcApiError(`Single transfer with external ID "${transferExternalId}" not found.`, {
        status: 404,
        path: `/bab/v1/transfers/single/${transferExternalId}`,
        method: 'GET',
      });
    }
    return structuredClone(record);
  }

  getBatchTransferByExternalId(batchTransferExternalId) {
    const record = this.#batchTransfersByExternalId.get(batchTransferExternalId);
    if (!record) {
      throw new TbcApiError(`Batch transfer with external ID "${batchTransferExternalId}" not found.`, {
        status: 404,
        path: `/bab/v1/transfers/batch/${batchTransferExternalId}`,
        method: 'GET',
      });
    }
    return structuredClone(record);
  }

  #filterMovements({
    accountNumber,
    accountCurrencyCode,
    periodFrom,
    periodTo,
    lastMovementTimeStamp,
  }) {
    const fromMs = periodFrom ? Date.parse(periodFrom) : null;
    const toMs = periodTo ? Date.parse(periodTo) : null;
    const afterMs = lastMovementTimeStamp ? Date.parse(lastMovementTimeStamp) : null;

    return this.#movements
      .filter((mov) => {
        if (mov.accountNumber !== accountNumber) return false;
        if (mov.currency !== accountCurrencyCode) return false;

        const movMs = Date.parse(mov.timestamp);
        if (fromMs !== null && movMs < fromMs) return false;
        if (toMs !== null) {
          // If periodTo is a date-only YYYY-MM-DD string, include the full end day
          const endMs = /^\d{4}-\d{2}-\d{2}$/.test(periodTo)
            ? toMs + 24 * 60 * 60 * 1000 - 1
            : toMs;
          if (movMs > endMs) return false;
        }
        if (afterMs !== null && movMs <= afterMs) return false;
        return true;
      })
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  }
}

export function createDemoStore() {
  return new TbcDemoStore();
}
