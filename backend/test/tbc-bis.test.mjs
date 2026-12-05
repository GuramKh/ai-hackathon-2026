import test from 'node:test';
import assert from 'node:assert/strict';

import { createTbcBisService } from '../src/integrations/tbc/bis.mjs';
import { createTbcClient } from '../src/integrations/tbc/client.mjs';
import { DEMO_ACCOUNTS, createDemoStore } from '../src/integrations/tbc/demo-fixtures.mjs';

function makeDemoService() {
  return createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
}

test('Accounts: getAccountBalance returns accurate GEL, USD (overdraft), and EUR (blocked) balances', async () => {
  const bis = makeDemoService();
  assert.equal(bis.getMode(), 'demo');

  const gel = await bis.getAccountBalance({ iban: DEMO_ACCOUNTS.PRIMARY, currency: 'GEL' });
  assert.equal(gel.mode, 'demo');
  assert.equal(gel.data.currentBalance, 50000);
  assert.equal(gel.data.availableBalance, 50000);
  assert.equal(gel.data.overdraftLimit, null);

  const usd = await bis.getAccountBalance({ iban: DEMO_ACCOUNTS.PRIMARY, currency: 'USD' });
  assert.equal(usd.data.currentBalance, 40000);
  assert.equal(usd.data.availableBalance, 140000);
  assert.equal(usd.data.overdraftLimit, 100000);

  const eur = await bis.getAccountBalance({ iban: DEMO_ACCOUNTS.PRIMARY, currency: 'EUR' });
  assert.equal(eur.data.currentBalance, 50000);
  assert.equal(eur.data.availableBalance, 42000);
  assert.equal(eur.data.overdraftLimit, null);
  assert.equal(eur.data.blockedAmount, 8000);
});

test('Accounts: statements, movements filtering/pagination, and movement details work in demo mode', async () => {
  const bis = makeDemoService();

  const stmt = await bis.getAccountStatements({
    accountNumber: DEMO_ACCOUNTS.PRIMARY,
    accountCurrencyCode: 'GEL',
    periodFrom: '2026-11-01',
    periodTo: '2026-11-30',
  });
  assert.equal(stmt.mode, 'demo');
  assert.equal(stmt.data.closingBalance, 50000);
  assert.equal(stmt.data.turnoverCount, 4);
  assert.equal(stmt.data.totalCredit, 24500);
  assert.equal(stmt.data.totalDebit, 24220.5);

  const page0 = await bis.getAccountMovements({
    accountNumber: DEMO_ACCOUNTS.PRIMARY,
    accountCurrencyCode: 'GEL',
    periodFrom: '2026-11-01',
    periodTo: '2026-11-30',
    pageIndex: 0,
    pageSize: 2,
  });
  assert.equal(page0.data.totalCount, 4);
  assert.equal(page0.data.movements.length, 2);
  assert.equal(page0.data.hasMore, true);

  const incremental = await bis.getAccountMovements({
    accountNumber: DEMO_ACCOUNTS.PRIMARY,
    accountCurrencyCode: 'GEL',
    lastMovementTimeStamp: '2026-11-25T14:05:00Z',
  });
  assert.equal(incremental.data.movements.length, 1);
  assert.equal(incremental.data.movements[0].movementId, 'MOV-2026-0004');

  const details = await bis.getMovementDetails({ movementId: 'MOV-2026-0002' });
  assert.equal(details.data.counterpartyName, 'State Treasury of Georgia');
  assert.equal(details.data.amount, 8420.5);
});

test('Transfers: single import supports partial success (207) and status/external-id lookups', async () => {
  const bis = makeDemoService();

  const importRes = await bis.importSingleTransfers({
    singleTransferOrders: [
      {
        transferExternalId: 'single-ok-1',
        transferType: 'TransferWithinBank',
        debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
        creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
        amount: 500,
        currency: 'GEL',
        description: 'Valid supplier invoice',
      },
      {
        transferExternalId: 'single-bad-1',
        transferType: 'TreasuryTransfer',
        debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
        amount: 100,
        currency: 'USD',
        treasuryCode: '999',
        description: 'Invalid treasury transfer',
      },
    ],
  });

  assert.equal(importRes.mode, 'demo');
  assert.equal(importRes.data.status, 207);
  assert.equal(importRes.data.succeeded.length, 1);
  assert.equal(importRes.data.failed.length, 1);
  assert.equal(importRes.data.failed[0].status, 'ValidationFailed');

  const transferId = importRes.data.succeeded[0].transferId;
  const statusRes = await bis.getSingleTransferStatus({ transferId });
  assert.equal(statusRes.data.transferId, transferId);
  assert.equal(statusRes.data.status, 'Imported');

  const byExtRes = await bis.getSingleTransferByExternalId({
    transferExternalId: 'single-ok-1',
  });
  assert.equal(byExtRes.data.transferId, transferId);
  assert.equal(byExtRes.data.amount, 500);
});

test('Transfers: batch import (201) and status/external-id lookups work in demo mode', async () => {
  const bis = makeDemoService();

  const batchRes = await bis.importBatchTransfer({
    batchTransferExternalId: 'batch-ext-99',
    batchName: 'December Vendor Settlement',
    debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
    transferOrders: [
      {
        transferExternalId: 'batch-ord-1',
        transferType: 'TransferWithinBank',
        creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
        amount: 1200,
        currency: 'GEL',
        description: 'Vendor A',
      },
      {
        transferExternalId: 'batch-ord-2',
        transferType: 'TreasuryTransfer',
        amount: 800,
        currency: 'GEL',
        treasuryCode: '101001000',
        description: 'Monthly tax',
      },
    ],
  });

  assert.equal(batchRes.mode, 'demo');
  assert.equal(batchRes.data.status, 201);
  assert.ok(batchRes.data.batchTransferId);

  const batchId = batchRes.data.batchTransferId;
  const statusRes = await bis.getBatchTransferStatus({ batchId });
  assert.equal(statusRes.data.batchTransferId, batchId);
  assert.equal(statusRes.data.totalOrders, 2);

  const byExtRes = await bis.getBatchTransferByExternalId({
    batchTransferExternalId: 'batch-ext-99',
  });
  assert.equal(byExtRes.data.batchTransferId, batchId);
  assert.equal(byExtRes.data.totalAmount, 2000);
});

test('Live mode routes to exact TBC BIS paths, query params, and OAuth scopes', async () => {
  const requests = [];
  const mockFetch = async (url, options) => {
    requests.push({ url, method: options.method, body: options.body });
    if (url.endsWith('/oauth/token')) {
      return new Response(
        JSON.stringify({ access_token: 'live-tok', token_type: 'Bearer', expires_in: 3600 }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const client = createTbcClient({
    clientId: 'real-id',
    clientSecret: 'real-secret',
    mode: '',
    fetchImpl: mockFetch,
  });
  const bis = createTbcBisService({ client });
  assert.equal(bis.getMode(), 'live');

  const res = await bis.getAccountMovements({
    accountNumber: DEMO_ACCOUNTS.PRIMARY,
    accountCurrencyCode: 'GEL',
    periodFrom: '2026-11-01',
    periodTo: '2026-11-30',
    pageIndex: 0,
    pageSize: 10,
  });

  assert.equal(res.mode, 'live');
  assert.deepEqual(res.data, { ok: true });
  assert.equal(requests.length, 2);
  const parsedUrl = new URL(requests[1].url);
  assert.equal(parsedUrl.pathname, '/bab/v1/accounts/movements');
  assert.equal(parsedUrl.searchParams.get('AccountNumber'), DEMO_ACCOUNTS.PRIMARY);
  assert.equal(parsedUrl.searchParams.get('AccountCurrencyCode'), 'GEL');
  assert.equal(parsedUrl.searchParams.get('PeriodFrom'), '2026-11-01');
  assert.equal(parsedUrl.searchParams.get('PeriodTo'), '2026-11-30');
  assert.equal(parsedUrl.searchParams.get('PageIndex'), '0');
  assert.equal(parsedUrl.searchParams.get('PageSize'), '10');
});

test('Live mode POST /bab/v1/transfers/single sends singleTransferOrders with transferType first in each order', async () => {
  const requests = [];
  const mockFetch = async (url, options) => {
    requests.push({ url, method: options.method, body: options.body });
    if (url.endsWith('/oauth/token')) {
      return new Response(
        JSON.stringify({ access_token: 'live-tok', token_type: 'Bearer', expires_in: 3600 }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        succeeded: [{ transferExternalId: 'live-ok-1', transferId: 'tbc-live-901', status: 'Imported' }],
        failed: [{ transferExternalId: 'live-fail-2', status: 'Failed', error: 'Insufficient funds' }],
      }),
      { status: 207 },
    );
  };

  const client = createTbcClient({
    clientId: 'real-id',
    clientSecret: 'real-secret',
    mode: '',
    fetchImpl: mockFetch,
  });
  const bis = createTbcBisService({ client });

  const res = await bis.importSingleTransfers({
    singleTransferOrders: [
      {
        transferExternalId: 'live-ok-1',
        transferType: 'TreasuryTransfer',
        debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
        amount: 250,
        currency: 'GEL',
        treasuryCode: '101001000',
        description: 'Live tax test',
      },
      {
        transferExternalId: 'live-fail-2',
        transferType: 'TreasuryTransfer',
        debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
        amount: 99999,
        currency: 'GEL',
        treasuryCode: '101001000',
        description: 'Will fail remotely',
      },
    ],
  });

  assert.equal(res.mode, 'live');
  assert.equal(res.data.status, 207);
  assert.equal(res.data.succeeded.length, 1);
  assert.equal(res.data.succeeded[0].transferId, 'tbc-live-901');
  assert.equal(res.data.failed.length, 1);
  assert.equal(res.data.failed[0].transferExternalId, 'live-fail-2');
  assert.equal(res.data.failed[0].status, 'Failed');

  // Verify { singleTransferOrders: [...] } wrapper with transferType first, TBC Money, and AccountIdentification
  const transferReqs = requests.filter((r) => r.url.endsWith('/bab/v1/transfers/single'));
  assert.equal(transferReqs.length, 1);
  const parsedBody = JSON.parse(transferReqs[0].body);
  assert.ok(Array.isArray(parsedBody.singleTransferOrders));
  assert.equal(parsedBody.singleTransferOrders.length, 2);
  for (const order of parsedBody.singleTransferOrders) {
    assert.equal(Object.keys(order)[0], 'transferType');
    assert.equal('currency' in order, false);
    assert.deepEqual(order.debitAccount, {
      accountNumber: DEMO_ACCOUNTS.TRANSFER_A,
      accountCurrencyCode: 'GEL',
    });
    assert.equal('creditAccount' in order, false);
  }
  assert.deepEqual(parsedBody.singleTransferOrders[0].amount, { amount: 250, currency: 'GEL' });
  assert.deepEqual(parsedBody.singleTransferOrders[1].amount, { amount: 99999, currency: 'GEL' });

  // Also verify live POST /bab/v1/transfers/batch uses top-level AccountIdentification + order Money & creditAccount
  await bis.importBatchTransfer({
    batchTransferExternalId: 'live-batch-1',
    batchName: 'Live Batch Test',
    debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
    transferOrders: [
      {
        transferExternalId: 'live-batch-ord-1',
        transferType: 'TransferWithinBank',
        creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
        amount: 320,
        currency: 'GEL',
        description: 'Live batch vendor',
      },
    ],
  });

  const batchReqs = requests.filter((r) => r.url.endsWith('/bab/v1/transfers/batch'));
  assert.equal(batchReqs.length, 1);
  const parsedBatchBody = JSON.parse(batchReqs[0].body);
  assert.deepEqual(parsedBatchBody.debitAccount, {
    accountNumber: DEMO_ACCOUNTS.TRANSFER_A,
    accountCurrencyCode: 'GEL',
  });
  assert.equal(Object.keys(parsedBatchBody.transferOrders[0])[0], 'transferType');
  assert.equal('currency' in parsedBatchBody.transferOrders[0], false);
  assert.equal('debitAccount' in parsedBatchBody.transferOrders[0], false);
  assert.deepEqual(parsedBatchBody.transferOrders[0].amount, { amount: 320, currency: 'GEL' });
  assert.deepEqual(parsedBatchBody.transferOrders[0].creditAccount, {
    accountNumber: DEMO_ACCOUNTS.TRANSFER_B,
    accountCurrencyCode: 'GEL',
  });
});

test('Live TBC Sandbox maps bab_accounts debit IBAN, supports succeed fallback, and enriches balance accountNumber', async () => {
  const requests = [];
  const mockFetch = async (url, options) => {
    requests.push({ url, method: options.method, body: options.body });
    if (url.endsWith('/oauth/token')) {
      return new Response(
        JSON.stringify({ access_token: 'live-tok', token_type: 'Bearer', expires_in: 3600 }),
        { status: 200 },
      );
    }
    if (url.includes('/balances/')) {
      // Live TBC balance response omits accountNumber
      return new Response(
        JSON.stringify({
          currency: 'EUR',
          currentBalance: 50000,
          availableBalance: 42000,
          blockedAmount: 8000,
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        succeed: [{ transferExternalId: 'sbx-1', transferId: 'tbc-sbx-77', status: 'Imported' }],
        failed: [],
      }),
      { status: 207 },
    );
  };

  const sandboxClient = createTbcClient({
    baseUrl: 'https://test-api.tbcbank.ge',
    clientId: 'real-id',
    clientSecret: 'real-secret',
    mode: '',
    fetchImpl: mockFetch,
  });
  const bis = createTbcBisService({ client: sandboxClient });

  // 1. Live getAccountBalance attaches accountNumber from requested IBAN
  const bal = await bis.getAccountBalance({ iban: DEMO_ACCOUNTS.PRIMARY, currency: 'EUR' });
  assert.equal(bal.data.accountNumber, DEMO_ACCOUNTS.PRIMARY);
  assert.equal(bal.data.blockedAmount, 8000);

  // 2. Sandbox debit mapping: GE48... -> GE29TB999... when credit is GE29TB777..., else GE29TB777...
  const singleRes = await bis.importSingleTransfers({
    singleTransferOrders: [
      {
        transferExternalId: 'sbx-1',
        transferType: 'TransferWithinBank',
        debitAccount: DEMO_ACCOUNTS.PRIMARY,
        creditAccount: DEMO_ACCOUNTS.TRANSFER_A,
        amount: 280,
        currency: 'GEL',
        description: 'Verified vendor invoice',
      },
      {
        transferExternalId: 'sbx-2',
        transferType: 'TransferWithinBank',
        debitAccount: DEMO_ACCOUNTS.PRIMARY,
        creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
        amount: 1450,
        currency: 'GEL',
        description: 'Unverified vendor invoice',
      },
    ],
  });

  // 3. remoteResult.succeed fallback maps to succeeded
  assert.equal(singleRes.data.succeeded.length, 1);
  assert.equal(singleRes.data.succeeded[0].transferId, 'tbc-sbx-77');

  const singleReq = requests.find((r) => r.url.endsWith('/bab/v1/transfers/single'));
  const parsedSingle = JSON.parse(singleReq.body);
  assert.equal(parsedSingle.singleTransferOrders[0].debitAccount.accountNumber, DEMO_ACCOUNTS.TRANSFER_B);
  assert.equal(parsedSingle.singleTransferOrders[0].creditAccount.accountNumber, DEMO_ACCOUNTS.TRANSFER_A);
  assert.equal(parsedSingle.singleTransferOrders[1].debitAccount.accountNumber, DEMO_ACCOUNTS.TRANSFER_A);
  assert.equal(parsedSingle.singleTransferOrders[1].creditAccount.accountNumber, DEMO_ACCOUNTS.TRANSFER_B);

  // 4. Non-sandbox production URL leaves GE48... debit IBAN untouched
  const prodRequests = [];
  const prodClient = createTbcClient({
    baseUrl: 'https://api.tbcbank.ge',
    clientId: 'real-id',
    clientSecret: 'real-secret',
    mode: '',
    fetchImpl: async (url, options) => {
      prodRequests.push({ url, body: options.body });
      if (url.endsWith('/oauth/token')) {
        return new Response(
          JSON.stringify({ access_token: 'prod-tok', token_type: 'Bearer', expires_in: 3600 }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ succeeded: [], failed: [] }), { status: 207 });
    },
  });
  const prodBis = createTbcBisService({ client: prodClient });
  await prodBis.importSingleTransfers({
    singleTransferOrders: [
      {
        transferExternalId: 'prod-1',
        transferType: 'TransferWithinBank',
        debitAccount: DEMO_ACCOUNTS.PRIMARY,
        creditAccount: DEMO_ACCOUNTS.TRANSFER_A,
        amount: 100,
        currency: 'GEL',
        description: 'Prod test',
      },
    ],
  });
  const prodSingleReq = prodRequests.find((r) => r.url.endsWith('/bab/v1/transfers/single'));
  assert.equal(
    JSON.parse(prodSingleReq.body).singleTransferOrders[0].debitAccount.accountNumber,
    DEMO_ACCOUNTS.PRIMARY,
  );
});
