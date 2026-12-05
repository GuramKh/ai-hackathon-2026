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
    const data = this.#client.isDemo()
      ? this.#demoStore.getAccountBalance(params)
      : await this.#client.request(
          `/bab/v1/accounts/${encodeURIComponent(params.iban)}/balances/${encodeURIComponent(params.currency)}`,
          { method: 'GET', scopes: 'bab_accounts' },
        );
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

    const data = this.#client.isDemo()
      ? this.#demoStore.getAccountStatements(params)
      : await this.#client.request('/bab/v1/accounts/statements', {
          method: 'GET',
          scopes: 'bab_accounts',
          query: {
            AccountNumber: params.accountNumber,
            AccountCurrencyCode: params.accountCurrencyCode,
            PeriodFrom: params.periodFrom,
            PeriodTo: params.periodTo,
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

    let succeeded = [];
    let remoteFailed = [];

    if (this.#client.isDemo()) {
      const remoteResult = this.#demoStore.importSingleTransfers(validOrders);
      succeeded = Array.isArray(remoteResult?.succeeded) ? remoteResult.succeeded : [];
      remoteFailed = Array.isArray(remoteResult?.failed) ? remoteResult.failed : [];
    } else {
      for (const order of validOrders) {
        const { transferType, ...rest } = order;
        const payload = { transferType, ...rest };
        try {
          const result = await this.#client.request('/bab/v1/transfers/single', {
            method: 'POST',
            scopes: 'bab_transfers',
            body: payload,
          });
          succeeded.push({
            transferExternalId: order.transferExternalId,
            transferType: order.transferType,
            ...(result && typeof result === 'object' ? result : { result }),
          });
        } catch (err) {
          remoteFailed.push({
            transferExternalId: order.transferExternalId,
            transferType: order.transferType,
            status: 'Failed',
            httpStatus: err?.status || 500,
            error: err?.message || 'Single transfer request failed',
            details: err?.details || null,
          });
        }
      }
    }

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

    const data = this.#client.isDemo()
      ? this.#demoStore.importBatchTransfer(validated)
      : await this.#client.request('/bab/v1/transfers/batch', {
          method: 'POST',
          scopes: 'bab_transfers',
          body: validated,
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
