import test from 'node:test';
import assert from 'node:assert/strict';

import { createFinPilotAgent } from '../src/agent/agent.mjs';
import { createLlmProvider } from '../src/agent/llm-provider.mjs';
import { createServer } from '../src/api/server.mjs';
import { createTbcBisService } from '../src/integrations/tbc/bis.mjs';
import { createTbcClient } from '../src/integrations/tbc/client.mjs';
import { createDemoStore } from '../src/integrations/tbc/demo-fixtures.mjs';
import {
  decodeBase58,
  encodeBase58,
  isValidSolanaAddress,
} from '../src/integrations/solana/base58.mjs';
import {
  DEFAULT_SOLANA_RPC_URL,
  LAMPORTS_PER_SOL,
  SYSTEM_PROGRAM_ID,
  assertDevnetRpcUrl,
  buildSignedTransferTransaction,
  createSolanaDevnetClient,
  encodeCompactU16,
  generateSolanaKeypair,
  keypairFromSecretBytes,
  validateSolanaPayoutRequest,
  verifyEd25519Signature,
} from '../src/integrations/solana/client.mjs';

test('Base58 encode/decode round-trips arbitrary byte arrays and validates 32-byte Solana addresses', () => {
  const zeroKey = new Uint8Array(32);
  assert.equal(encodeBase58(zeroKey), SYSTEM_PROGRAM_ID);
  assert.deepEqual(decodeBase58(SYSTEM_PROGRAM_ID), zeroKey);
  assert.equal(isValidSolanaAddress(SYSTEM_PROGRAM_ID), true);

  const kp = generateSolanaKeypair();
  assert.equal(isValidSolanaAddress(kp.publicKey), true);
  assert.equal(decodeBase58(kp.publicKey).length, 32);

  // Invalid addresses
  assert.equal(isValidSolanaAddress('invalid-address'), false);
  assert.equal(isValidSolanaAddress('0OIl1111111111111111111111111111'), false);
  assert.equal(isValidSolanaAddress('short'), false);
  assert.equal(isValidSolanaAddress(''), false);
  assert.equal(isValidSolanaAddress(null), false);
});

test('assertDevnetRpcUrl strictly blocks mainnet RPC URLs and allows Devnet', () => {
  assert.equal(assertDevnetRpcUrl(DEFAULT_SOLANA_RPC_URL), DEFAULT_SOLANA_RPC_URL);
  assert.throws(
    () => assertDevnetRpcUrl('https://api.mainnet-beta.solana.com'),
    (err) => err.code === 'SOLANA_MAINNET_FORBIDDEN',
  );
  assert.throws(
    () => createSolanaDevnetClient({ rpcUrl: 'https://solana-mainnet.example.com', persistKeypair: false }),
    (err) => err.code === 'SOLANA_MAINNET_FORBIDDEN',
  );
});

test('Ed25519 keypair derivation, compact-u16 encoding, and legacy transfer transaction signing verify cleanly', () => {
  assert.deepEqual(encodeCompactU16(0), Uint8Array.from([0]));
  assert.deepEqual(encodeCompactU16(127), Uint8Array.from([127]));
  assert.deepEqual(encodeCompactU16(128), Uint8Array.from([0x80, 0x01]));

  const kp = generateSolanaKeypair();
  const restored = keypairFromSecretBytes(kp.secretKey64);
  assert.equal(restored.publicKey, kp.publicKey);

  const recipient = generateSolanaKeypair();
  const recentBlockhash = encodeBase58(new Uint8Array(32).fill(7));

  const signed = buildSignedTransferTransaction({
    fromKeypair: kp,
    toAddress: recipient.publicKey,
    lamports: 10_000_000, // 0.01 SOL
    recentBlockhash,
  });

  assert.equal(signed.signatureBytes.length, 64);
  assert.equal(
    verifyEd25519Signature({
      publicKey: kp.publicKey,
      messageBytes: signed.messageBytes,
      signature: signed.signature,
    }),
    true,
  );
  // Signature count byte (1) + 64-byte signature + messageBytes
  assert.equal(signed.serializedTransaction.length, 1 + 64 + signed.messageBytes.length);
  assert.ok(signed.base64Transaction.length > 0);
});

test('validateSolanaPayoutRequest blocks invalid Base58 address and insufficient balance', () => {
  assert.throws(
    () =>
      validateSolanaPayoutRequest(
        { toAddress: 'invalid-address', amountSol: 0.01 },
        { availableLamports: 2 * LAMPORTS_PER_SOL },
      ),
    (err) => err.code === 'SOLANA_GUARDRAIL_BLOCKED' && /Invalid Solana recipient address/.test(err.message),
  );

  const recipient = generateSolanaKeypair();
  assert.throws(
    () =>
      validateSolanaPayoutRequest(
        { toAddress: recipient.publicKey, amountSol: 9999 },
        { availableLamports: 2 * LAMPORTS_PER_SOL },
      ),
    (err) => err.code === 'SOLANA_GUARDRAIL_BLOCKED' && /Insufficient Solana Devnet treasury balance/.test(err.message),
  );
});

test('SolanaDevnetClient executes getBalance, sendSolTransfer, and verifyTransaction against mocked Devnet RPC', async () => {
  const rpcCalls = [];
  const recipient = generateSolanaKeypair();
  const mockBlockhash = encodeBase58(new Uint8Array(32).fill(9));

  const mockFetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    rpcCalls.push(body.method);

    if (body.method === 'getBalance') {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { value: 2_000_000_000 } }),
      };
    }
    if (body.method === 'getLatestBlockhash') {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: { value: { blockhash: mockBlockhash, lastValidBlockHeight: 123456 } },
          }),
      };
    }
    if (body.method === 'sendTransaction') {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result: '5MockSig11111111111111111111111111111111111111111111111111111111111111111111111111111111' }),
      };
    }
    if (body.method === 'getSignatureStatuses') {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: { value: [{ slot: 312345678, confirmationStatus: 'confirmed', err: null }] },
          }),
      };
    }
    throw new Error(`Unexpected RPC method: ${body.method}`);
  };

  const client = createSolanaDevnetClient({
    mode: 'devnet',
    persistKeypair: false,
    fetchImpl: mockFetch,
    pollIntervalMs: 0,
  });

  const balance = await client.getBalance();
  assert.equal(balance.solanaMode, 'devnet');
  assert.equal(balance.sol, 2);
  assert.equal(balance.cluster, 'devnet');
  assert.match(balance.explorerUrl, /\?cluster=devnet$/);

  const tx = await client.sendSolTransfer({
    toAddress: recipient.publicKey,
    amountSol: 0.01,
    memo: 'Contractor payout test',
  });
  assert.equal(tx.solanaMode, 'devnet');
  assert.equal(tx.status, 'confirmed');
  assert.equal(tx.amountSol, 0.01);
  assert.equal(tx.to, recipient.publicKey);
  assert.match(tx.explorerUrl, /https:\/\/explorer\.solana\.com\/tx\/.+\?cluster=devnet/);

  const verified = await client.verifyTransaction(tx.signature);
  assert.equal(verified.confirmed, true);
  assert.equal(verified.confirmationStatus, 'confirmed');
  assert.equal(verified.slot, 312345678);

  assert.deepEqual(rpcCalls, [
    'getBalance',
    'getBalance',
    'getLatestBlockhash',
    'sendTransaction',
    'getSignatureStatuses',
    'getSignatureStatuses',
  ]);
});

test('Agentic Solana Devnet payout pauses for HITL approval and executes on approve (or cancels on reject)', async () => {
  const bisService = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  const solanaClient = createSolanaDevnetClient({
    mode: 'demo',
    persistKeypair: false,
    initialDemoSol: 2.5,
  });
  const agent = createFinPilotAgent({
    bisService,
    solanaClient,
    llmProvider: createLlmProvider({ provider: 'demo' }),
  });

  // 1) Approve flow
  const run = await agent.run({
    prompt: 'Pay contractor 0.01 SOL (Solana Devnet)',
  });
  assert.equal(run.status, 'awaiting_approval');
  assert.ok(run.pendingApproval);
  assert.equal(run.pendingApproval.toolName, 'execute_solana_devnet_payout');
  assert.equal(run.pendingApproval.summary.cluster, 'devnet');
  assert.equal(run.pendingApproval.summary.amountSol, 0.01);
  assert.equal(solanaClient.getRecentTransactions().length, 0);

  const approved = await agent.resolveApproval(run.pendingApproval.approvalId, {
    decision: 'approve',
    reason: 'CFO verified contractor invoice',
  });
  assert.equal(approved.approval.status, 'approved');
  assert.equal(approved.run.status, 'completed');
  assert.ok(approved.approval.executionResult.signature);
  assert.match(
    approved.approval.executionResult.explorerUrl,
    /https:\/\/explorer\.solana\.com\/tx\/.+\?cluster=devnet/,
  );
  assert.match(approved.run.reply, /explorer\.solana\.com\/tx\//);
  assert.equal(solanaClient.getRecentTransactions().length, 1);

  // 2) Reject flow (Georgian)
  const kaRun = await agent.run({
    prompt: 'გადაუხადე კონტრაქტორს 0.02 SOL (Solana Devnet)',
  });
  assert.equal(kaRun.status, 'awaiting_approval');
  assert.equal(kaRun.lang, 'ka');

  const rejected = await agent.resolveApproval(kaRun.pendingApproval.approvalId, {
    decision: 'reject',
    reason: 'Wait for milestone sign-off',
  });
  assert.equal(rejected.approval.status, 'rejected');
  assert.equal(rejected.run.status, 'rejected');
  assert.match(rejected.run.reply, /გაუქმდა/);
  // Still only 1 executed transaction from the approved run
  assert.equal(solanaClient.getRecentTransactions().length, 1);
});

test('Solana error guardrail scenario blocks invalid address & excessive balance before signing (EN & KA)', async () => {
  const bisService = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  const solanaClient = createSolanaDevnetClient({
    mode: 'demo',
    persistKeypair: false,
    initialDemoSol: 2.5,
  });
  const agent = createFinPilotAgent({
    bisService,
    solanaClient,
    llmProvider: createLlmProvider({ provider: 'demo' }),
  });

  const enRun = await agent.run({
    prompt: 'Send 9999 SOL to invalid-address on Solana Devnet',
  });
  assert.equal(enRun.status, 'failed');
  assert.equal(enRun.pendingApproval, null);
  assert.ok(enRun.riskAlerts.some((a) => a.code === 'SOLANA_GUARDRAIL_BLOCKED'));
  assert.ok(enRun.trace.some((e) => e.type === 'risk_alert'));
  assert.match(enRun.reply, /Blocked/i);
  assert.equal(solanaClient.getRecentTransactions().length, 0);

  const kaRun = await agent.run({
    prompt: 'შეამოწმე Solana დაცვა (შეცდომის სცენარი): გადარიცხე 9999 SOL არასწორ მისამართზე',
  });
  assert.equal(kaRun.lang, 'ka');
  assert.equal(kaRun.status, 'failed');
  assert.equal(kaRun.pendingApproval, null);
  assert.ok(kaRun.riskAlerts.some((a) => a.code === 'SOLANA_GUARDRAIL_BLOCKED'));
  assert.match(kaRun.reply, /დაიბლოკა/);
  assert.equal(solanaClient.getRecentTransactions().length, 0);
});

test('GET /api/solana/overview and POST /api/solana/airdrop return Devnet treasury state', async (t) => {
  const bisService = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  const solanaClient = createSolanaDevnetClient({
    mode: 'demo',
    persistKeypair: false,
    initialDemoSol: 1.5,
  });
  const server = createServer({
    bisService,
    solanaClient,
    llmProvider: createLlmProvider({ provider: 'demo' }),
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))));

  const overviewRes = await fetch(`${baseUrl}/api/solana/overview`);
  assert.equal(overviewRes.status, 200);
  const overview = await overviewRes.json();
  assert.equal(overview.cluster, 'devnet');
  assert.equal(overview.sol, 1.5);
  assert.equal(isValidSolanaAddress(overview.address), true);
  assert.match(overview.explorerUrl, /\?cluster=devnet$/);

  const airdropRes = await fetch(`${baseUrl}/api/solana/airdrop`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sol: 1 }),
  });
  assert.equal(airdropRes.status, 200);
  const airdropBody = await airdropRes.json();
  assert.equal(airdropBody.airdrop.amountSol, 1);
  assert.equal(airdropBody.overview.sol, 2.5);
  assert.equal(airdropBody.overview.recentTransactions.length, 1);
});
