/**
 * TBC Business Integration Services (BIS) 10-endpoint service layer.
 * Enforces strict pre-flight validation and routes transparently between
 * `live` (TBC Sandbox API) and `demo` (offline fixture store).
 */

import { createTbcClient } from './client.mjs';
import { createDemoStore } from './demo-fixtures.mjs';
import {
  validateAccountBalanceParams,
  validateAccountMovementsParams,
  validateAccountStatementParams,
  validateBatchTransferRequest,
  validateRequiredId,
  validateSingleTransferRequest,
} from './validators.mjs';

export function resolveLiveSandboxDebitIban(debitIban, creditIban, baseUrl = '') {
  if (
    typeof baseUrl === 'string' &&
    baseUrl.includes('test-api.tbcbank.ge') &&
    debitIban === 'GE48TB7873440574631292'
  ) {
    return creditIban === 'GE29TB7777777777777777'
      ? 'GE29TB9999999999999999'
      : 'GE29TB7777777777777777';
  }
  return debitIban;
}

export function toAccountIdentification(account, currency) {
  if (account && typeof account === 'object' && account.accountNumber) {
    return {
      accountNumber: account.accountNumber,
      accountCurrencyCode: account.accountCurrencyCode || currency,
    };
  }
  if (typeof account === 'string' && account.trim()) {
    return {
      accountNumber: account.trim(),
      accountCurrencyCode: currency,
    };
  }
  return undefined;
}

export function toLiveTbcTransferOrder(order, { includeDebitAccount = true } = {}) {
  const { transferType, amount, currency, debitAccount, creditAccount, ...rest } = order;
  const liveOrder = {
    transferType,
    amount: amount && typeof amount === 'object' ? amount : { amount, currency },
  };
  if (includeDebitAccount && debitAccount) {
    liveOrder.debitAccount = toAccountIdentification(debitAccount, currency);
  }
  if (creditAccount) {
    liveOrder.creditAccount = toAccountIdentification(creditAccount, currency);
  }
  return {
    ...liveOrder,
    ...rest,
  };
}

export class TbcBisService {
  #client;
  #demoStore;

  constructor({ client = createTbcClient(), demoStore = createDemoStore() } = {}) {
    this.#client = client;
    this.#demoStore = demoStore;
  }

  get mode() {
    return this.#client.mode;
  }

  getMode() {
    return this.#client.mode;
  }

  get client() {
    return this.#client;
  }

  get demoStore() {
    return this.#demoStore;
  }

  // ---------------------------------------------------------------------------
  // Accounts (bab_accounts) — 4 endpoints
  // ---------------------------------------------------------------------------

  async getAccountBalance({ iban, currency } = {}) {
    const params = validateAccountBalanceParams({ iban, currency });
    const rawData = this.#client.isDemo()
      ? this.#demoStore.getAccountBalance(params)
      : await this.#client.request(
          `/bab/v1/accounts/${encodeURIComponent(params.iban)}/balances/${encodeURIComponent(params.currency)}`,
          { method: 'GET', scopes: 'bab_accounts' },
        );
    const data =
      rawData && typeof rawData === 'object'
        ? { ...rawData, accountNumber: rawData.accountNumber || params.iban }
        : rawData;
    return { mode: this.mode, data };
  }

  async getAccountStatements({
    accountNumber,
    accountCurrencyCode,
    periodFrom,
    periodTo,
  } = {}) {
    const params = validateAccountStatementParams({
      accountNumber,
      accountCurrencyCode,
      periodFrom,
      periodTo,
    });

    // TBC live API rejects empty PeriodFrom/PeriodTo, so default to the last 30 days.
    const today = new Date();
    const liveFrom =
      params.periodFrom ||
      new Date(
        (params.periodTo ? Date.parse(params.periodTo) : today.getTime()) - 30 * 24 * 60 * 60 * 1000,
      )
        .toISOString()
        .slice(0, 10);
    const liveTo = params.periodTo || today.toISOString().slice(0, 10);

    const data = this.#client.isDemo()
      ? this.#demoStore.getAccountStatements(params)
      : await this.#client.request('/bab/v1/accounts/statements', {
          method: 'GET',
          scopes: 'bab_accounts',
          query: {
            AccountNumber: params.accountNumber,
            AccountCurrencyCode: params.accountCurrencyCode,
            PeriodFrom: liveFrom,
            PeriodTo: liveTo,
          },
        });
    return { mode: this.mode, data };
  }

  async getAccountMovements({
    accountNumber,
    accountCurrencyCode,
    periodFrom,
    periodTo,
    lastMovementTimeStamp,
    pageIndex,
    pageSize,
  } = {}) {
    const params = validateAccountMovementsParams({
      accountNumber,
      accountCurrencyCode,
      periodFrom,
      periodTo,
      lastMovementTimeStamp,
      pageIndex,
      pageSize,
    });

    const data = this.#client.isDemo()
      ? this.#demoStore.getAccountMovements(params)
      : await this.#client.request('/bab/v1/accounts/movements', {
          method: 'GET',
          scopes: 'bab_accounts',
          query: {
            AccountNumber: params.accountNumber,
            AccountCurrencyCode: params.accountCurrencyCode,
            PeriodFrom: params.periodFrom,
            PeriodTo: params.periodTo,
            LastMovementTimeStamp: params.lastMovementTimeStamp,
            PageIndex: params.pageIndex,
            PageSize: params.pageSize,
          },
        });
    return { mode: this.mode, data };
  }

  async getMovementDetails({ movementId } = {}) {
    const id = validateRequiredId(movementId, 'movementId');
    const data = this.#client.isDemo()
      ? this.#demoStore.getMovementDetails(id)
      : await this.#client.request(`/bab/v1/accounts/movements/${encodeURIComponent(id)}`, {
          method: 'GET',
          scopes: 'bab_accounts',
        });
    return { mode: this.mode, data };
  }

  // ---------------------------------------------------------------------------
  // Transfers (bab_transfers) — 6 endpoints
  // ---------------------------------------------------------------------------

  async importSingleTransfers({ singleTransferOrders } = {}) {
    const { validOrders, invalidOrders } = validateSingleTransferRequest({ singleTransferOrders });

    if (validOrders.length === 0) {
      return {
        mode: this.mode,
        data: {
          status: 207,
          succeeded: [],
          failed: invalidOrders,
        },
      };
    }

    const orderedSingleTransfers = validOrders.map(({ transferType, ...rest }) => ({
      transferType,
      ...rest,
    }));

    const remoteResult = this.#client.isDemo()
      ? this.#demoStore.importSingleTransfers(orderedSingleTransfers)
      : await this.#client.request('/bab/v1/transfers/single', {
          method: 'POST',
          scopes: 'bab_transfers',
          body: {
            singleTransferOrders: validOrders.map((o) =>
              toLiveTbcTransferOrder(
                {
                  ...o,
                  debitAccount: resolveLiveSandboxDebitIban(
                    o.debitAccount,
                    o.creditAccount,
                    this.#client.baseUrl,
                  ),
                },
                { includeDebitAccount: true },
              ),
            ),
          },
        });

    const succeeded = Array.isArray(remoteResult?.succeeded)
      ? remoteResult.succeeded
      : Array.isArray(remoteResult?.succeed)
        ? remoteResult.succeed
        : [];
    const remoteFailed = Array.isArray(remoteResult?.failed) ? remoteResult.failed : [];

    return {
      mode: this.mode,
      data: {
        status: 207,
        succeeded,
        failed: [...invalidOrders, ...remoteFailed],
      },
    };
  }

  async importBatchTransfer({
    batchTransferExternalId,
    batchName,
    debitAccount,
    transferOrders,
  } = {}) {
    const validated = validateBatchTransferRequest({
      batchTransferExternalId,
      batchName,
      debitAccount,
      transferOrders,
    });

    const orderedBatch = {
      ...validated,
      transferOrders: validated.transferOrders.map(({ transferType, ...rest }) => ({
        transferType,
        ...rest,
      })),
    };

    const batchCurrency = validated.transferOrders[0]?.currency || 'GEL';
    const batchHasTransferACredit = validated.transferOrders.some(
      (o) => o.creditAccount === 'GE29TB7777777777777777',
    );
    const liveBatchDebitIban = resolveLiveSandboxDebitIban(
      validated.debitAccount,
      batchHasTransferACredit ? 'GE29TB7777777777777777' : undefined,
      this.#client.baseUrl,
    );

    const data = this.#client.isDemo()
      ? this.#demoStore.importBatchTransfer(orderedBatch)
      : await this.#client.request('/bab/v1/transfers/batch', {
          method: 'POST',
          scopes: 'bab_transfers',
          body: {
            ...(validated.batchTransferExternalId
              ? { batchTransferExternalId: validated.batchTransferExternalId }
              : {}),
            batchName: validated.batchName,
            debitAccount: toAccountIdentification(liveBatchDebitIban, batchCurrency),
            transferOrders: validated.transferOrders.map((o) =>
              toLiveTbcTransferOrder(o, { includeDebitAccount: false }),
            ),
          },
        });

    return { mode: this.mode, data };
  }

  async getSingleTransferStatus({ transferId } = {}) {
    const id = validateRequiredId(transferId, 'transferId');
    const data = this.#client.isDemo()
      ? this.#demoStore.getSingleTransferStatus(id)
      : await this.#client.request(`/bab/v1/transfers/single/${encodeURIComponent(id)}/status`, {
          method: 'GET',
          scopes: 'bab_transfers',
        });
    return { mode: this.mode, data };
  }

  async getBatchTransferStatus({ batchId } = {}) {
    const id = validateRequiredId(batchId, 'batchId');
    const data = this.#client.isDemo()
      ? this.#demoStore.getBatchTransferStatus(id)
      : await this.#client.request(`/bab/v1/transfers/batch/${encodeURIComponent(id)}/status`, {
          method: 'GET',
          scopes: 'bab_transfers',
        });
    return { mode: this.mode, data };
  }

  async getSingleTransferByExternalId({ transferExternalId } = {}) {
    const extId = validateRequiredId(transferExternalId, 'transferExternalId');
    const data = this.#client.isDemo()
      ? this.#demoStore.getSingleTransferByExternalId(extId)
      : await this.#client.request(`/bab/v1/transfers/single/${encodeURIComponent(extId)}`, {
          method: 'GET',
          scopes: 'bab_transfers',
        });
    return { mode: this.mode, data };
  }

  async getBatchTransferByExternalId({ batchTransferExternalId } = {}) {
    const extId = validateRequiredId(batchTransferExternalId, 'batchTransferExternalId');
    const data = this.#client.isDemo()
      ? this.#demoStore.getBatchTransferByExternalId(extId)
      : await this.#client.request(`/bab/v1/transfers/batch/${encodeURIComponent(extId)}`, {
          method: 'GET',
          scopes: 'bab_transfers',
        });
    return { mode: this.mode, data };
  }
}

export function createTbcBisService(options = {}) {
  return new TbcBisService(options);
}
