import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_ADDITIONAL_DESCRIPTION_LENGTH,
  MAX_BATCH_TRANSFER_ORDERS,
  MAX_DESCRIPTION_LENGTH,
  MAX_SINGLE_TRANSFER_ORDERS,
  SUPPORTED_TRANSFER_TYPES,
  TbcValidationError,
  validateBatchTransferRequest,
  validateSingleTransferRequest,
} from '../src/integrations/tbc/validators.mjs';

function makeValidOrder(overrides = {}) {
  return {
    transferExternalId: 'ext-1',
    transferType: 'TransferWithinBank',
    debitAccount: 'GE29TB7777777777777777',
    creditAccount: 'GE29TB9999999999999999',
    amount: 250.5,
    currency: 'GEL',
    description: 'Invoice payment #101',
    ...overrides,
  };
}

test('validateSingleTransferRequest rejects empty and >10 orders', () => {
  assert.throws(() => validateSingleTransferRequest({ singleTransferOrders: [] }), TbcValidationError);

  const elevenOrders = Array.from({ length: MAX_SINGLE_TRANSFER_ORDERS + 1 }, (_, i) =>
    makeValidOrder({ transferExternalId: `ext-${i}` }),
  );
  assert.throws(
    () => validateSingleTransferRequest({ singleTransferOrders: elevenOrders }),
    TbcValidationError,
  );
});

test('validateSingleTransferRequest detects duplicate transferExternalId and supports partial validity', () => {
  const result = validateSingleTransferRequest({
    singleTransferOrders: [
      makeValidOrder({ transferExternalId: 'dup-1' }),
      makeValidOrder({ transferExternalId: 'dup-1' }),
      makeValidOrder({ transferExternalId: 'ok-2' }),
    ],
  });

  assert.equal(result.valid, false);
  assert.equal(result.validOrders.length, 2);
  assert.equal(result.invalidOrders.length, 1);
  assert.equal(result.invalidOrders[0].orderIndex, 1);
  assert.equal(result.invalidOrders[0].errors[0].code, 'DUPLICATE_EXTERNAL_ID');
});

test('enforces description (140) and additionalDescription (210) character limits', () => {
  const exactOk = validateSingleTransferRequest({
    singleTransferOrders: [
      makeValidOrder({
        description: 'a'.repeat(MAX_DESCRIPTION_LENGTH),
        additionalDescription: 'b'.repeat(MAX_ADDITIONAL_DESCRIPTION_LENGTH),
      }),
    ],
  });
  assert.equal(exactOk.valid, true);

  const tooLong = validateSingleTransferRequest({
    singleTransferOrders: [
      makeValidOrder({
        description: 'a'.repeat(MAX_DESCRIPTION_LENGTH + 1),
        additionalDescription: 'b'.repeat(MAX_ADDITIONAL_DESCRIPTION_LENGTH + 1),
      }),
    ],
  });
  assert.equal(tooLong.valid, false);
  const codes = tooLong.invalidOrders[0].errors.map((e) => `${e.field}:${e.code}`);
  assert.ok(codes.includes('description:MAX_LENGTH_EXCEEDED'));
  assert.ok(codes.includes('additionalDescription:MAX_LENGTH_EXCEEDED'));
});

test('enforces TreasuryTransfer rules (GEL + 9-digit treasuryCode)', () => {
  const validTreasury = validateSingleTransferRequest({
    singleTransferOrders: [
      makeValidOrder({
        transferExternalId: 'trs-ok',
        transferType: 'TreasuryTransfer',
        creditAccount: undefined,
        currency: 'GEL',
        treasuryCode: '101001000',
      }),
    ],
  });
  assert.equal(validTreasury.valid, true);

  const invalidTreasury = validateSingleTransferRequest({
    singleTransferOrders: [
      makeValidOrder({
        transferExternalId: 'trs-bad',
        transferType: 'TreasuryTransfer',
        creditAccount: undefined,
        currency: 'USD',
        treasuryCode: '12345',
      }),
    ],
  });
  assert.equal(invalidTreasury.valid, false);
  const codes = invalidTreasury.invalidOrders[0].errors.map((e) => e.code);
  assert.ok(codes.includes('TREASURY_CURRENCY_MUST_BE_GEL'));
  assert.ok(codes.includes('INVALID_TREASURY_CODE'));
});

test('enforces TransferToOtherBankForeignCurrency beneficiary details and SHA/OUR chargeDetails', () => {
  const validFx = validateSingleTransferRequest({
    singleTransferOrders: [
      makeValidOrder({
        transferExternalId: 'fx-ok',
        transferType: 'TransferToOtherBankForeignCurrency',
        currency: 'EUR',
        beneficiaryName: 'EuroTech GmbH',
        beneficiaryAddress: 'Berlin, Germany',
        beneficiaryBankCode: 'COBADEFFXXX',
        beneficiaryBankName: 'Commerzbank AG',
        chargeDetails: 'OUR',
      }),
    ],
  });
  assert.equal(validFx.valid, true);

  const invalidFx = validateSingleTransferRequest({
    singleTransferOrders: [
      makeValidOrder({
        transferExternalId: 'fx-bad',
        transferType: 'TransferToOtherBankForeignCurrency',
        currency: 'USD',
        chargeDetails: 'BEN',
      }),
    ],
  });
  assert.equal(invalidFx.valid, false);
  const fields = invalidFx.invalidOrders[0].errors.map((e) => e.field);
  assert.ok(fields.includes('beneficiaryName'));
  assert.ok(fields.includes('beneficiaryAddress'));
  assert.ok(fields.includes('beneficiaryBankCode'));
  assert.ok(fields.includes('beneficiaryBankName'));
  assert.ok(fields.includes('chargeDetails'));
});

test('rejects unsupported transferType and accepts all 5 supported types', () => {
  assert.equal(SUPPORTED_TRANSFER_TYPES.length, 5);

  const badType = validateSingleTransferRequest({
    singleTransferOrders: [makeValidOrder({ transferType: 'CryptoTransfer' })],
  });
  assert.equal(badType.valid, false);
  assert.equal(badType.invalidOrders[0].errors[0].code, 'UNSUPPORTED_TRANSFER_TYPE');
});

test('validateBatchTransferRequest enforces non-empty, max 1000 orders, and inherits debitAccount', () => {
  const validBatch = validateBatchTransferRequest({
    batchTransferExternalId: 'batch-1',
    batchName: 'Payroll Dec',
    debitAccount: 'GE29TB7777777777777777',
    transferOrders: [
      {
        transferExternalId: 'b-item-1',
        transferType: 'TransferWithinBank',
        creditAccount: 'GE29TB9999999999999999',
        amount: 1000,
        currency: 'GEL',
        description: 'December salary',
      },
    ],
  });
  assert.equal(validBatch.transferOrders[0].debitAccount, 'GE29TB7777777777777777');

  assert.throws(
    () =>
      validateBatchTransferRequest({
        batchTransferExternalId: 'batch-empty',
        batchName: 'Empty',
        debitAccount: 'GE29TB7777777777777777',
        transferOrders: [],
      }),
    TbcValidationError,
  );

  const tooMany = Array.from({ length: MAX_BATCH_TRANSFER_ORDERS + 1 }, (_, i) =>
    makeValidOrder({ transferExternalId: `b-${i}` }),
  );
  assert.throws(
    () =>
      validateBatchTransferRequest({
        batchTransferExternalId: 'batch-too-many',
        batchName: 'Huge',
        debitAccount: 'GE29TB7777777777777777',
        transferOrders: tooMany,
      }),
    TbcValidationError,
  );
});
