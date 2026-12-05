/**
 * Strict pre-flight validation guardrails for TBC Business Integration Services (BIS).
 * Executed before any request reaches the TBC API or offline demo store.
 */

export const SUPPORTED_TRANSFER_TYPES = Object.freeze([
  'TransferToOwnAccount',
  'TransferWithinBank',
  'TreasuryTransfer',
  'TransferToOtherBankNationalCurrency',
  'TransferToOtherBankForeignCurrency',
]);

export const SUPPORTED_CHARGE_DETAILS = Object.freeze(['SHA', 'OUR']);

export const MAX_SINGLE_TRANSFER_ORDERS = 10;
export const MAX_BATCH_TRANSFER_ORDERS = 1000;
export const MAX_DESCRIPTION_LENGTH = 140;
export const MAX_ADDITIONAL_DESCRIPTION_LENGTH = 210;

const CURRENCY_REGEX = /^[A-Z]{3}$/;
const TREASURY_CODE_REGEX = /^\d{9}$/;

export class TbcValidationError extends Error {
  constructor(message, errors = []) {
    super(message);
    this.name = 'TbcValidationError';
    this.code = 'TBC_VALIDATION_ERROR';
    this.errors = errors;
  }
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidIsoDate(value) {
  if (!isNonEmptyString(value)) return false;
  const parsed = Date.parse(value);
  return !Number.isNaN(parsed);
}

/**
 * Validate a single transfer order (used for both single and batch transfer imports).
 * Returns an array of validation issue objects (empty when valid).
 */
export function validateTransferOrder(order, { index = 0, isBatchItem = false, batchDebitAccount = null } = {}) {
  const errors = [];

  if (!order || typeof order !== 'object' || Array.isArray(order)) {
    return [
      {
        orderIndex: index,
        field: 'order',
        code: 'INVALID_ORDER',
        message: 'Transfer order must be an object.',
      },
    ];
  }

  const transferExternalId = order.transferExternalId;
  const addError = (field, code, message) => {
    errors.push({
      orderIndex: index,
      transferExternalId: isNonEmptyString(transferExternalId) ? transferExternalId : null,
      field,
      code,
      message,
    });
  };

  if (!isNonEmptyString(transferExternalId)) {
    addError('transferExternalId', 'REQUIRED', 'transferExternalId is required and must be a non-empty string.');
  }

  if (!isNonEmptyString(order.transferType)) {
    addError('transferType', 'REQUIRED', 'transferType is required.');
  } else if (!SUPPORTED_TRANSFER_TYPES.includes(order.transferType)) {
    addError(
      'transferType',
      'UNSUPPORTED_TRANSFER_TYPE',
      `Unsupported transferType "${order.transferType}". Supported values: ${SUPPORTED_TRANSFER_TYPES.join(', ')}.`,
    );
  }

  const effectiveDebitAccount = order.debitAccount ?? (isBatchItem ? batchDebitAccount : null);
  if (!isNonEmptyString(effectiveDebitAccount)) {
    addError('debitAccount', 'REQUIRED', 'debitAccount is required.');
  }

  if (order.transferType !== 'TreasuryTransfer' && !isNonEmptyString(order.creditAccount)) {
    addError('creditAccount', 'REQUIRED', 'creditAccount is required for non-treasury transfers.');
  }

  if (typeof order.amount !== 'number' || !Number.isFinite(order.amount) || order.amount <= 0) {
    addError('amount', 'INVALID_AMOUNT', 'amount must be a finite positive number.');
  }

  const currency = typeof order.currency === 'string' ? order.currency.trim().toUpperCase() : '';
  if (!CURRENCY_REGEX.test(currency)) {
    addError('currency', 'INVALID_CURRENCY', 'currency must be a 3-letter ISO currency code (e.g. GEL, USD, EUR).');
  }

  if (!isNonEmptyString(order.description)) {
    addError('description', 'REQUIRED', 'description is required.');
  } else if (order.description.length > MAX_DESCRIPTION_LENGTH) {
    addError(
      'description',
      'MAX_LENGTH_EXCEEDED',
      `description must not exceed ${MAX_DESCRIPTION_LENGTH} characters (got ${order.description.length}).`,
    );
  }

  if (order.additionalDescription !== undefined && order.additionalDescription !== null) {
    if (typeof order.additionalDescription !== 'string') {
      addError('additionalDescription', 'INVALID_TYPE', 'additionalDescription must be a string.');
    } else if (order.additionalDescription.length > MAX_ADDITIONAL_DESCRIPTION_LENGTH) {
      addError(
        'additionalDescription',
        'MAX_LENGTH_EXCEEDED',
        `additionalDescription must not exceed ${MAX_ADDITIONAL_DESCRIPTION_LENGTH} characters (got ${order.additionalDescription.length}).`,
      );
    }
  }

  if (order.transferType === 'TreasuryTransfer') {
    if (currency !== 'GEL') {
      addError('currency', 'TREASURY_CURRENCY_MUST_BE_GEL', 'TreasuryTransfer currency must be GEL.');
    }
    if (typeof order.treasuryCode !== 'string' || !TREASURY_CODE_REGEX.test(order.treasuryCode.trim())) {
      addError('treasuryCode', 'INVALID_TREASURY_CODE', 'TreasuryTransfer requires a 9-digit treasuryCode.');
    }
  }

  if (order.transferType === 'TransferToOtherBankForeignCurrency') {
    const requiredForeignFields = [
      'beneficiaryName',
      'beneficiaryAddress',
      'beneficiaryBankCode',
      'beneficiaryBankName',
    ];
    for (const field of requiredForeignFields) {
      if (!isNonEmptyString(order[field])) {
        addError(
          field,
          'REQUIRED_FOR_FOREIGN_TRANSFER',
          `${field} is required for TransferToOtherBankForeignCurrency.`,
        );
      }
    }

    if (!SUPPORTED_CHARGE_DETAILS.includes(order.chargeDetails)) {
      addError(
        'chargeDetails',
        'INVALID_CHARGE_DETAILS',
        `TransferToOtherBankForeignCurrency requires chargeDetails to be one of: ${SUPPORTED_CHARGE_DETAILS.join(', ')}.`,
      );
    }
  }

  return errors;
}

/**
 * Validate a POST /bab/v1/transfers/single payload.
 * Throws TbcValidationError on request-level violations (missing/empty/>10 orders).
 * Returns per-order classification so valid orders can proceed and invalid orders
 * are returned in TBC's partial-success `failed` array.
 */
export function validateSingleTransferRequest(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TbcValidationError('Single transfer request body must be an object.', [
      { field: 'body', code: 'INVALID_PAYLOAD', message: 'Request body must be an object.' },
    ]);
  }

  const orders = payload.singleTransferOrders;
  if (!Array.isArray(orders) || orders.length === 0) {
    throw new TbcValidationError('singleTransferOrders must be a non-empty array.', [
      {
        field: 'singleTransferOrders',
        code: 'EMPTY_ORDERS',
        message: 'singleTransferOrders is required and must contain at least 1 order.',
      },
    ]);
  }

  if (orders.length > MAX_SINGLE_TRANSFER_ORDERS) {
    throw new TbcValidationError(
      `singleTransferOrders cannot contain more than ${MAX_SINGLE_TRANSFER_ORDERS} orders (got ${orders.length}).`,
      [
        {
          field: 'singleTransferOrders',
          code: 'MAX_ORDERS_EXCEEDED',
          message: `Maximum ${MAX_SINGLE_TRANSFER_ORDERS} orders allowed per single transfer request.`,
        },
      ],
    );
  }

  const seenExternalIds = new Set();
  const validOrders = [];
  const invalidOrders = [];
  const allErrors = [];

  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    const orderErrors = validateTransferOrder(order, { index: i, isBatchItem: false });

    const extId = order && isNonEmptyString(order.transferExternalId) ? order.transferExternalId.trim() : null;
    if (extId) {
      if (seenExternalIds.has(extId)) {
        orderErrors.push({
          orderIndex: i,
          transferExternalId: extId,
          field: 'transferExternalId',
          code: 'DUPLICATE_EXTERNAL_ID',
          message: `Duplicate transferExternalId "${extId}" within singleTransferOrders.`,
        });
      } else {
        seenExternalIds.add(extId);
      }
    }

    if (orderErrors.length > 0) {
      invalidOrders.push({
        orderIndex: i,
        transferExternalId: extId,
        status: 'ValidationFailed',
        errors: orderErrors,
      });
      allErrors.push(...orderErrors);
    } else {
      validOrders.push({
        ...order,
        transferExternalId: extId,
        currency: order.currency.trim().toUpperCase(),
      });
    }
  }

  return {
    valid: invalidOrders.length === 0,
    validOrders,
    invalidOrders,
    errors: allErrors,
  };
}

/**
 * Validate a POST /bab/v1/transfers/batch payload.
 * Batch imports are atomic: any violation throws TbcValidationError before hitting TBC.
 */
export function validateBatchTransferRequest(payload) {
  const errors = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TbcValidationError('Batch transfer request body must be an object.', [
      { field: 'body', code: 'INVALID_PAYLOAD', message: 'Request body must be an object.' },
    ]);
  }

  if (!isNonEmptyString(payload.batchTransferExternalId)) {
    errors.push({
      field: 'batchTransferExternalId',
      code: 'REQUIRED',
      message: 'batchTransferExternalId is required.',
    });
  }

  if (!isNonEmptyString(payload.batchName)) {
    errors.push({
      field: 'batchName',
      code: 'REQUIRED',
      message: 'batchName is required.',
    });
  }

  if (!isNonEmptyString(payload.debitAccount)) {
    errors.push({
      field: 'debitAccount',
      code: 'REQUIRED',
      message: 'debitAccount is required.',
    });
  }

  const orders = payload.transferOrders;
  if (!Array.isArray(orders) || orders.length === 0) {
    errors.push({
      field: 'transferOrders',
      code: 'EMPTY_ORDERS',
      message: 'transferOrders is required and must contain at least 1 order.',
    });
  } else if (orders.length > MAX_BATCH_TRANSFER_ORDERS) {
    errors.push({
      field: 'transferOrders',
      code: 'MAX_ORDERS_EXCEEDED',
      message: `transferOrders cannot contain more than ${MAX_BATCH_TRANSFER_ORDERS} orders (got ${orders.length}).`,
    });
  } else {
    const seenExternalIds = new Set();
    for (let i = 0; i < orders.length; i++) {
      const order = orders[i];
      const orderErrors = validateTransferOrder(order, {
        index: i,
        isBatchItem: true,
        batchDebitAccount: payload.debitAccount,
      });

      const extId = order && isNonEmptyString(order.transferExternalId) ? order.transferExternalId.trim() : null;
      if (extId) {
        if (seenExternalIds.has(extId)) {
          orderErrors.push({
            orderIndex: i,
            transferExternalId: extId,
            field: 'transferExternalId',
            code: 'DUPLICATE_EXTERNAL_ID',
            message: `Duplicate transferExternalId "${extId}" within batch transferOrders.`,
          });
        } else {
          seenExternalIds.add(extId);
        }
      }

      errors.push(...orderErrors);
    }
  }

  if (errors.length > 0) {
    throw new TbcValidationError(
      `Batch transfer validation failed with ${errors.length} error(s): ${errors[0].message}`,
      errors,
    );
  }

  return {
    batchTransferExternalId: payload.batchTransferExternalId.trim(),
    batchName: payload.batchName.trim(),
    debitAccount: payload.debitAccount.trim(),
    transferOrders: orders.map((order) => ({
      ...order,
      transferExternalId: order.transferExternalId.trim(),
      debitAccount: (order.debitAccount || payload.debitAccount).trim(),
      currency: order.currency.trim().toUpperCase(),
    })),
  };
}

export function validateAccountBalanceParams({ iban, currency } = {}) {
  const errors = [];
  if (!isNonEmptyString(iban)) {
    errors.push({ field: 'iban', code: 'REQUIRED', message: 'iban is required.' });
  }
  const normalizedCurrency = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (!CURRENCY_REGEX.test(normalizedCurrency)) {
    errors.push({ field: 'currency', code: 'INVALID_CURRENCY', message: 'currency must be a 3-letter ISO code.' });
  }
  if (errors.length > 0) {
    throw new TbcValidationError(errors[0].message, errors);
  }
  return { iban: iban.trim(), currency: normalizedCurrency };
}

export function validateAccountStatementParams({
  accountNumber,
  accountCurrencyCode,
  periodFrom,
  periodTo,
} = {}) {
  const errors = [];
  if (!isNonEmptyString(accountNumber)) {
    errors.push({ field: 'accountNumber', code: 'REQUIRED', message: 'accountNumber is required.' });
  }
  const normalizedCurrency =
    typeof accountCurrencyCode === 'string' ? accountCurrencyCode.trim().toUpperCase() : '';
  if (!CURRENCY_REGEX.test(normalizedCurrency)) {
    errors.push({
      field: 'accountCurrencyCode',
      code: 'INVALID_CURRENCY',
      message: 'accountCurrencyCode must be a 3-letter ISO code.',
    });
  }
  if (periodFrom !== undefined && !isValidIsoDate(periodFrom)) {
    errors.push({ field: 'periodFrom', code: 'INVALID_DATE', message: 'periodFrom must be a valid ISO date string.' });
  }
  if (periodTo !== undefined && !isValidIsoDate(periodTo)) {
    errors.push({ field: 'periodTo', code: 'INVALID_DATE', message: 'periodTo must be a valid ISO date string.' });
  }
  if (periodFrom && periodTo && isValidIsoDate(periodFrom) && isValidIsoDate(periodTo)) {
    if (Date.parse(periodFrom) > Date.parse(periodTo)) {
      errors.push({
        field: 'periodFrom',
        code: 'INVALID_DATE_RANGE',
        message: 'periodFrom must be earlier than or equal to periodTo.',
      });
    }
  }
  if (errors.length > 0) {
    throw new TbcValidationError(errors[0].message, errors);
  }
  return {
    accountNumber: accountNumber.trim(),
    accountCurrencyCode: normalizedCurrency,
    periodFrom,
    periodTo,
  };
}

export function validateAccountMovementsParams({
  accountNumber,
  accountCurrencyCode,
  periodFrom,
  periodTo,
  lastMovementTimeStamp,
  pageIndex,
  pageSize,
} = {}) {
  const base = validateAccountStatementParams({
    accountNumber,
    accountCurrencyCode,
    periodFrom,
    periodTo,
  });
  const errors = [];

  if (lastMovementTimeStamp !== undefined && !isValidIsoDate(lastMovementTimeStamp)) {
    errors.push({
      field: 'lastMovementTimeStamp',
      code: 'INVALID_DATE',
      message: 'lastMovementTimeStamp must be a valid ISO timestamp.',
    });
  }
  if (pageIndex !== undefined && (!Number.isInteger(pageIndex) || pageIndex < 0)) {
    errors.push({ field: 'pageIndex', code: 'INVALID_PAGE_INDEX', message: 'pageIndex must be a non-negative integer.' });
  }
  if (pageSize !== undefined && (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 1000)) {
    errors.push({ field: 'pageSize', code: 'INVALID_PAGE_SIZE', message: 'pageSize must be an integer between 1 and 1000.' });
  }

  if (errors.length > 0) {
    throw new TbcValidationError(errors[0].message, errors);
  }

  return {
    ...base,
    lastMovementTimeStamp,
    pageIndex,
    pageSize,
  };
}

export function validateRequiredId(value, fieldName) {
  if (!isNonEmptyString(value)) {
    throw new TbcValidationError(`${fieldName} is required.`, [
      { field: fieldName, code: 'REQUIRED', message: `${fieldName} is required.` },
    ]);
  }
  return value.trim();
}
