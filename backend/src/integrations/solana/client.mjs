/**
 * Zero-dependency Solana Devnet Treasury client using Node 24+ `node:crypto`
 * (Ed25519 keygen & transaction signing) and native `fetch` JSON-RPC.
 *
 * Strictly Devnet-only: Mainnet RPC URLs are explicitly rejected.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeBase58, encodeBase58, isValidSolanaAddress } from './base58.mjs';

export const DEFAULT_SOLANA_RPC_URL = 'https://api.devnet.solana.com';
export const SOLANA_CLUSTER = 'devnet';
export const LAMPORTS_PER_SOL = 1_000_000_000;
export const FEE_BUFFER_LAMPORTS = 5_000; // 0.000005 SOL base signature fee
export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
export const EXPLORER_BASE_URL = 'https://explorer.solana.com';
export const DEFAULT_DEMO_BALANCE_SOL = 2.5;

const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_KEYPAIR_PATH = path.resolve(__dirname, '../../../../.solana-devnet-keypair.json');

export class SolanaValidationError extends Error {
  constructor(message, errors = [], code = 'SOLANA_VALIDATION_ERROR') {
    super(message);
    this.name = 'SolanaValidationError';
    this.status = 400;
    this.code = code;
    this.errors = errors;
  }
}

export function buildExplorerAddressUrl(address) {
  return `${EXPLORER_BASE_URL}/address/${encodeURIComponent(address)}?cluster=${SOLANA_CLUSTER}`;
}

export function buildExplorerTxUrl(signature) {
  return `${EXPLORER_BASE_URL}/tx/${encodeURIComponent(signature)}?cluster=${SOLANA_CLUSTER}`;
}

/**
 * Strict Devnet-only guard: mainnet RPC URLs are strictly forbidden.
 */
export function assertDevnetRpcUrl(rpcUrl) {
  if (typeof rpcUrl !== 'string' || !rpcUrl.trim()) {
    throw new SolanaValidationError(
      'Solana RPC URL must be a non-empty string.',
      ['Invalid SOLANA_RPC_URL'],
      'SOLANA_INVALID_RPC_URL',
    );
  }
  const normalized = rpcUrl.trim();
  if (/mainnet/i.test(normalized)) {
    const err = new Error(
      `Mainnet RPC URL is strictly forbidden ("${normalized}"). FinPilot only operates on Solana Devnet.`,
    );
    err.code = 'SOLANA_MAINNET_FORBIDDEN';
    err.status = 400;
    throw err;
  }
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new SolanaValidationError(
      `Invalid Solana RPC URL: "${normalized}".`,
      ['Malformed URL'],
      'SOLANA_INVALID_RPC_URL',
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new SolanaValidationError(
      `Solana RPC URL must use http or https protocol ("${normalized}").`,
      ['Unsupported protocol'],
      'SOLANA_INVALID_RPC_URL',
    );
  }
  return normalized;
}

/**
 * Encode an integer into Solana's compact-u16 (shortvec) format.
 */
export function encodeCompactU16(value) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new RangeError(`compact-u16 value out of range: ${value}`);
  }
  const out = [];
  let rem = value;
  while (true) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      break;
    }
    elem |= 0x80;
    out.push(elem);
  }
  return Uint8Array.from(out);
}

/**
 * Derive an Ed25519 keypair bundle from a 32-byte seed or 64-byte Solana secret key.
 */
export function keypairFromSecretBytes(secretBytes) {
  const bytes = Uint8Array.from(secretBytes);
  if (bytes.length !== 32 && bytes.length !== 64) {
    throw new Error(`Solana secret key must be 32 or 64 bytes (got ${bytes.length}).`);
  }
  const seed = bytes.slice(0, 32);
  const pkcs8Der = Buffer.concat([PKCS8_ED25519_PREFIX, Buffer.from(seed)]);
  const privateKey = crypto.createPrivateKey({ key: pkcs8Der, format: 'der', type: 'pkcs8' });
  const publicKeyObj = crypto.createPublicKey(privateKey);
  const spkiDer = publicKeyObj.export({ format: 'der', type: 'spki' });
  const publicKeyBytes = new Uint8Array(spkiDer.slice(spkiDer.length - 32));

  const secretKey64 = new Uint8Array(64);
  secretKey64.set(seed, 0);
  secretKey64.set(publicKeyBytes, 32);

  return {
    publicKey: encodeBase58(publicKeyBytes),
    publicKeyBytes,
    privateKey,
    secretKey64,
  };
}

/**
 * Generate a fresh Ed25519 Solana keypair using Node's native `node:crypto`.
 */
export function generateSolanaKeypair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pkcs8Der = privateKey.export({ format: 'der', type: 'pkcs8' });
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const seed = new Uint8Array(pkcs8Der.slice(pkcs8Der.length - 32));
  const publicKeyBytes = new Uint8Array(spkiDer.slice(spkiDer.length - 32));

  const secretKey64 = new Uint8Array(64);
  secretKey64.set(seed, 0);
  secretKey64.set(publicKeyBytes, 32);

  return {
    publicKey: encodeBase58(publicKeyBytes),
    publicKeyBytes,
    privateKey,
    secretKey64,
  };
}

function parseSecretKeyInput(raw) {
  if (raw instanceof Uint8Array || Array.isArray(raw)) {
    return Uint8Array.from(raw);
  }
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('SOLANA_DEVNET_SECRET_KEY must be a Base58 string or JSON byte array.');
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      throw new Error('SOLANA_DEVNET_SECRET_KEY JSON must be an array of bytes.');
    }
    return Uint8Array.from(parsed);
  }
  return decodeBase58(trimmed);
}

function loadOrCreateKeypair({ secretKey, keypairPath = DEFAULT_KEYPAIR_PATH, persistKeypair = true } = {}) {
  if (secretKey) {
    return keypairFromSecretBytes(parseSecretKeyInput(secretKey));
  }

  if (persistKeypair && keypairPath && fs.existsSync(keypairPath)) {
    const raw = fs.readFileSync(keypairPath, 'utf8').trim();
    return keypairFromSecretBytes(parseSecretKeyInput(raw));
  }

  const generated = generateSolanaKeypair();
  if (persistKeypair && keypairPath) {
    try {
      fs.writeFileSync(keypairPath, JSON.stringify(Array.from(generated.secretKey64)), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // Non-fatal if filesystem is read-only; keep ephemeral Devnet keypair in memory
    }
  }
  return generated;
}

/**
 * Build and Ed25519-sign a genuine Solana legacy SystemProgram.transfer transaction.
 */
export function buildSignedTransferTransaction({
  fromKeypair,
  toAddress,
  lamports,
  recentBlockhash,
}) {
  if (!fromKeypair?.privateKey || !fromKeypair?.publicKeyBytes) {
    throw new Error('fromKeypair with Ed25519 privateKey and publicKeyBytes is required.');
  }
  if (!isValidSolanaAddress(toAddress)) {
    throw new SolanaValidationError(
      `Invalid Solana recipient address: "${toAddress}".`,
      ['Recipient address must be a valid 32-byte Base58 Solana public key.'],
      'SOLANA_INVALID_ADDRESS',
    );
  }
  if (!Number.isSafeInteger(lamports) || lamports <= 0) {
    throw new SolanaValidationError(
      `Transfer lamports must be a positive integer (got ${lamports}).`,
      ['Transfer amount must be positive.'],
      'SOLANA_INVALID_AMOUNT',
    );
  }

  const blockhashBytes = decodeBase58(recentBlockhash);
  if (blockhashBytes.length !== 32) {
    throw new Error(`recentBlockhash must decode to 32 bytes (got ${blockhashBytes.length}).`);
  }

  const fromBytes = fromKeypair.publicKeyBytes;
  const toBytes = decodeBase58(toAddress.trim());
  const systemProgramBytes = new Uint8Array(32); // 32 zero bytes = 11111111111111111111111111111111
  const isSelfTransfer = fromKeypair.publicKey === toAddress.trim();

  const accountKeys = isSelfTransfer
    ? [fromBytes, systemProgramBytes]
    : [fromBytes, toBytes, systemProgramBytes];

  const header = Uint8Array.from([
    1, // numRequiredSignatures
    0, // numReadonlySignedAccounts
    1, // numReadonlyUnsignedAccounts (SystemProgram)
  ]);

  // SystemProgram.transfer instruction data: u32 LE (2) + u64 LE (lamports)
  const instructionData = Buffer.alloc(12);
  instructionData.writeUInt32LE(2, 0);
  instructionData.writeBigUInt64LE(BigInt(lamports), 4);

  const programIdIndex = accountKeys.length - 1;
  const recipientAccountIndex = isSelfTransfer ? 0 : 1;

  const instructionBytes = Buffer.concat([
    Buffer.from([programIdIndex]),
    Buffer.from(encodeCompactU16(2)),
    Buffer.from([0, recipientAccountIndex]),
    Buffer.from(encodeCompactU16(instructionData.length)),
    instructionData,
  ]);

  const messageBytes = Buffer.concat([
    Buffer.from(header),
    Buffer.from(encodeCompactU16(accountKeys.length)),
    ...accountKeys.map((k) => Buffer.from(k)),
    Buffer.from(blockhashBytes),
    Buffer.from(encodeCompactU16(1)), // 1 instruction
    instructionBytes,
  ]);

  const signatureBuffer = crypto.sign(null, messageBytes, fromKeypair.privateKey);
  const signatureBytes = new Uint8Array(signatureBuffer);
  const signature = encodeBase58(signatureBytes);

  const serializedTransaction = Buffer.concat([
    Buffer.from(encodeCompactU16(1)),
    signatureBuffer,
    messageBytes,
  ]);

  return {
    signature,
    signatureBytes,
    messageBytes,
    serializedTransaction,
    base64Transaction: serializedTransaction.toString('base64'),
  };
}

/**
 * Verify a transaction signature against its message bytes and sender public key.
 */
export function verifyEd25519Signature({ publicKey, messageBytes, signature }) {
  const pubBytes = decodeBase58(publicKey);
  const sigBytes = decodeBase58(signature);
  const spkiDer = Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(pubBytes)]);
  const publicKeyObj = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
  return crypto.verify(null, Buffer.from(messageBytes), publicKeyObj, Buffer.from(sigBytes));
}

/**
 * Validate a Solana payout request (recipient Base58 address, positive amount, optional balance check).
 */
export function validateSolanaPayoutRequest(args = {}, { availableLamports } = {}) {
  const errors = [];
  const toAddress = typeof args.toAddress === 'string' ? args.toAddress.trim() : '';
  const amountSol = Number(args.amountSol);
  const memo = typeof args.memo === 'string' ? args.memo.trim().slice(0, 140) : '';

  if (!isValidSolanaAddress(toAddress)) {
    errors.push(
      `Invalid Solana recipient address "${toAddress || '(empty)'}" — must be a valid 32-byte Base58 public key.`,
    );
  }

  if (!Number.isFinite(amountSol) || amountSol <= 0) {
    errors.push(`Invalid SOL payout amount "${args.amountSol}" — must be a positive number.`);
  }

  const lamports =
    Number.isFinite(amountSol) && amountSol > 0 ? Math.round(amountSol * LAMPORTS_PER_SOL) : 0;

  if (typeof availableLamports === 'number' && lamports > 0) {
    const maxSendableLamports = Math.max(0, availableLamports - FEE_BUFFER_LAMPORTS);
    if (lamports > maxSendableLamports) {
      const availSol = Number((availableLamports / LAMPORTS_PER_SOL).toFixed(6));
      errors.push(
        `Insufficient Solana Devnet treasury balance: requested ${amountSol} SOL exceeds available ${availSol} SOL (including 0.000005 SOL fee buffer).`,
      );
    }
  }

  if (errors.length > 0) {
    throw new SolanaValidationError(errors.join(' '), errors, 'SOLANA_GUARDRAIL_BLOCKED');
  }

  return {
    toAddress,
    amountSol: Number(amountSol.toFixed(9)),
    lamports,
    memo,
  };
}

export function resolveSolanaMode(mode = process.env.SOLANA_MODE) {
  const normalized = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
  if (normalized === 'demo') return 'demo';
  return 'devnet';
}

export class SolanaDevnetClient {
  #rpcUrl;
  #configuredMode;
  #activeMode;
  #keypair;
  #fetchImpl;
  #demoLamports;
  #recentTransactions = [];
  #pollIntervalMs;
  #pollAttempts;

  constructor({
    rpcUrl = process.env.SOLANA_RPC_URL || DEFAULT_SOLANA_RPC_URL,
    mode = process.env.SOLANA_MODE,
    secretKey = process.env.SOLANA_DEVNET_SECRET_KEY,
    keypairPath = DEFAULT_KEYPAIR_PATH,
    persistKeypair = true,
    fetchImpl = globalThis.fetch,
    initialDemoSol = DEFAULT_DEMO_BALANCE_SOL,
    pollIntervalMs = 600,
    pollAttempts = 12,
  } = {}) {
    this.#rpcUrl = assertDevnetRpcUrl(rpcUrl);
    this.#configuredMode = resolveSolanaMode(mode);
    this.#activeMode = this.#configuredMode;
    this.#keypair = loadOrCreateKeypair({ secretKey, keypairPath, persistKeypair });
    this.#fetchImpl = fetchImpl;
    this.#demoLamports = Math.round(initialDemoSol * LAMPORTS_PER_SOL);
    this.#pollIntervalMs = pollIntervalMs;
    this.#pollAttempts = pollAttempts;
  }

  get publicKey() {
    return this.#keypair.publicKey;
  }

  get cluster() {
    return SOLANA_CLUSTER;
  }

  get rpcUrl() {
    return this.#rpcUrl;
  }

  getMode() {
    return this.#activeMode;
  }

  getRecentTransactions() {
    return structuredClone(this.#recentTransactions);
  }

  async #rpcCall(method, params = []) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const res = await this.#fetchImpl(this.#rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method,
          params,
        }),
        signal: controller.signal,
      });

      const text = await res.text();
      if (!res.ok) {
        const err = new Error(`Solana Devnet RPC HTTP ${res.status}: ${text.slice(0, 200)}`);
        err.status = res.status;
        throw err;
      }

      const payload = JSON.parse(text);
      if (payload.error) {
        const err = new Error(
          `Solana Devnet RPC error (${payload.error.code}): ${payload.error.message}`,
        );
        err.rpcCode = payload.error.code;
        throw err;
      }
      return payload.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async getBalance(address = this.#keypair.publicKey) {
    const target =
      typeof address === 'string' && address.trim() ? address.trim() : this.#keypair.publicKey;
    if (!isValidSolanaAddress(target)) {
      throw new SolanaValidationError(
        `Invalid Solana address: "${target}".`,
        ['Address must be a valid 32-byte Base58 Solana public key.'],
        'SOLANA_INVALID_ADDRESS',
      );
    }

    if (this.#configuredMode === 'demo') {
      this.#activeMode = 'demo';
      const lamports = target === this.#keypair.publicKey ? this.#demoLamports : 0;
      return {
        address: target,
        lamports,
        sol: Number((lamports / LAMPORTS_PER_SOL).toFixed(6)),
        cluster: SOLANA_CLUSTER,
        solanaMode: 'demo',
        explorerUrl: buildExplorerAddressUrl(target),
      };
    }

    try {
      const result = await this.#rpcCall('getBalance', [target, { commitment: 'confirmed' }]);
      const lamports = Number(result?.value ?? 0);
      this.#activeMode = 'devnet';
      return {
        address: target,
        lamports,
        sol: Number((lamports / LAMPORTS_PER_SOL).toFixed(6)),
        cluster: SOLANA_CLUSTER,
        solanaMode: 'devnet',
        explorerUrl: buildExplorerAddressUrl(target),
      };
    } catch (err) {
      this.#activeMode = 'demo';
      const lamports = target === this.#keypair.publicKey ? this.#demoLamports : 0;
      return {
        address: target,
        lamports,
        sol: Number((lamports / LAMPORTS_PER_SOL).toFixed(6)),
        cluster: SOLANA_CLUSTER,
        solanaMode: 'demo',
        rpcFallback: true,
        fallbackReason: err.message,
        explorerUrl: buildExplorerAddressUrl(target),
      };
    }
  }

  async requestAirdrop(sol = 1) {
    const amountSol = Number(sol);
    if (!Number.isFinite(amountSol) || amountSol <= 0 || amountSol > 5) {
      throw new SolanaValidationError(
        'Devnet airdrop amount must be between 0 and 5 SOL.',
        ['Airdrop amount out of allowed Devnet range (0 < sol <= 5).'],
        'SOLANA_INVALID_AIRDROP',
      );
    }

    const lamports = Math.round(amountSol * LAMPORTS_PER_SOL);

    if (this.#configuredMode === 'demo') {
      this.#activeMode = 'demo';
      this.#demoLamports += lamports;
      const fakeBlockhash = encodeBase58(crypto.randomBytes(32));
      const signed = buildSignedTransferTransaction({
        fromKeypair: this.#keypair,
        toAddress: this.#keypair.publicKey,
        lamports,
        recentBlockhash: fakeBlockhash,
      });
      const record = {
        type: 'airdrop',
        signature: signed.signature,
        from: 'Solana Devnet Faucet (Demo)',
        to: this.#keypair.publicKey,
        amountSol,
        lamports,
        cluster: SOLANA_CLUSTER,
        solanaMode: 'demo',
        status: 'confirmed',
        explorerUrl: buildExplorerTxUrl(signed.signature),
        timestamp: new Date().toISOString(),
      };
      this.#recentTransactions.unshift(record);
      return record;
    }

    try {
      const signature = await this.#rpcCall('requestAirdrop', [this.#keypair.publicKey, lamports]);
      const confirmation = await this.#pollSignatureStatus(signature);
      this.#activeMode = 'devnet';
      const record = {
        type: 'airdrop',
        signature,
        from: 'Solana Devnet Faucet',
        to: this.#keypair.publicKey,
        amountSol,
        lamports,
        cluster: SOLANA_CLUSTER,
        solanaMode: 'devnet',
        status: confirmation.confirmationStatus || 'processed',
        slot: confirmation.slot ?? null,
        explorerUrl: buildExplorerTxUrl(signature),
        timestamp: new Date().toISOString(),
      };
      this.#recentTransactions.unshift(record);
      return record;
    } catch (err) {
      this.#activeMode = 'demo';
      this.#demoLamports += lamports;
      const fakeBlockhash = encodeBase58(crypto.randomBytes(32));
      const signed = buildSignedTransferTransaction({
        fromKeypair: this.#keypair,
        toAddress: this.#keypair.publicKey,
        lamports,
        recentBlockhash: fakeBlockhash,
      });
      const record = {
        type: 'airdrop',
        signature: signed.signature,
        from: 'Solana Devnet Faucet (Demo Fallback)',
        to: this.#keypair.publicKey,
        amountSol,
        lamports,
        cluster: SOLANA_CLUSTER,
        solanaMode: 'demo',
        rpcFallback: true,
        fallbackReason: err.message,
        status: 'confirmed',
        explorerUrl: buildExplorerTxUrl(signed.signature),
        timestamp: new Date().toISOString(),
      };
      this.#recentTransactions.unshift(record);
      return record;
    }
  }

  async sendSolTransfer({ toAddress, amountSol, memo = '' } = {}) {
    const balance = await this.getBalance(this.#keypair.publicKey);
    const validated = validateSolanaPayoutRequest(
      { toAddress, amountSol, memo },
      { availableLamports: balance.lamports },
    );

    if (balance.solanaMode === 'demo' || this.#configuredMode === 'demo') {
      this.#activeMode = 'demo';
      const demoBlockhash = encodeBase58(crypto.randomBytes(32));
      const signed = buildSignedTransferTransaction({
        fromKeypair: this.#keypair,
        toAddress: validated.toAddress,
        lamports: validated.lamports,
        recentBlockhash: demoBlockhash,
      });
      this.#demoLamports = Math.max(0, this.#demoLamports - validated.lamports - FEE_BUFFER_LAMPORTS);

      const record = {
        type: 'transfer',
        signature: signed.signature,
        cluster: SOLANA_CLUSTER,
        solanaMode: 'demo',
        from: this.#keypair.publicKey,
        to: validated.toAddress,
        amountSol: validated.amountSol,
        lamports: validated.lamports,
        memo: validated.memo || null,
        status: 'confirmed',
        slot: 300_000_000 + this.#recentTransactions.length + 1,
        explorerUrl: buildExplorerTxUrl(signed.signature),
        timestamp: new Date().toISOString(),
      };
      this.#recentTransactions.unshift(record);
      return record;
    }

    const latestBlockhashRes = await this.#rpcCall('getLatestBlockhash', [
      { commitment: 'confirmed' },
    ]);
    const recentBlockhash = latestBlockhashRes?.value?.blockhash;
    if (!recentBlockhash) {
      throw new Error('Failed to retrieve recent blockhash from Solana Devnet RPC.');
    }

    const signed = buildSignedTransferTransaction({
      fromKeypair: this.#keypair,
      toAddress: validated.toAddress,
      lamports: validated.lamports,
      recentBlockhash,
    });

    const rpcSignature = await this.#rpcCall('sendTransaction', [
      signed.base64Transaction,
      { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 3 },
    ]);

    const finalSignature = typeof rpcSignature === 'string' ? rpcSignature : signed.signature;
    const confirmation = await this.#pollSignatureStatus(finalSignature);

    const record = {
      type: 'transfer',
      signature: finalSignature,
      cluster: SOLANA_CLUSTER,
      solanaMode: 'devnet',
      from: this.#keypair.publicKey,
      to: validated.toAddress,
      amountSol: validated.amountSol,
      lamports: validated.lamports,
      memo: validated.memo || null,
      status: confirmation.err ? 'failed' : confirmation.confirmationStatus || 'processed',
      slot: confirmation.slot ?? null,
      err: confirmation.err ?? null,
      explorerUrl: buildExplorerTxUrl(finalSignature),
      timestamp: new Date().toISOString(),
    };
    this.#recentTransactions.unshift(record);
    return record;
  }

  async verifyTransaction(signature) {
    if (typeof signature !== 'string' || !signature.trim()) {
      throw new SolanaValidationError(
        'Transaction signature is required.',
        ['signature must be a non-empty Base58 string.'],
        'SOLANA_INVALID_SIGNATURE',
      );
    }
    const cleaned = signature.trim();
    const localMatch = this.#recentTransactions.find((tx) => tx.signature === cleaned);

    if (this.#configuredMode === 'demo' || (localMatch && localMatch.solanaMode === 'demo')) {
      return {
        signature: cleaned,
        cluster: SOLANA_CLUSTER,
        solanaMode: 'demo',
        confirmed: Boolean(localMatch),
        confirmationStatus: localMatch ? localMatch.status : 'not_found',
        slot: localMatch?.slot ?? null,
        err: null,
        explorerUrl: buildExplorerTxUrl(cleaned),
      };
    }

    try {
      const statusRes = await this.#rpcCall('getSignatureStatuses', [
        [cleaned],
        { searchTransactionHistory: true },
      ]);
      const status = statusRes?.value?.[0] || null;
      const confirmed =
        Boolean(status) &&
        !status.err &&
        (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized');

      this.#activeMode = 'devnet';
      return {
        signature: cleaned,
        cluster: SOLANA_CLUSTER,
        solanaMode: 'devnet',
        confirmed,
        confirmationStatus: status?.confirmationStatus || 'not_found',
        slot: status?.slot ?? null,
        err: status?.err ?? null,
        explorerUrl: buildExplorerTxUrl(cleaned),
      };
    } catch (err) {
      return {
        signature: cleaned,
        cluster: SOLANA_CLUSTER,
        solanaMode: 'demo',
        rpcFallback: true,
        fallbackReason: err.message,
        confirmed: Boolean(localMatch),
        confirmationStatus: localMatch ? localMatch.status : 'unknown',
        slot: localMatch?.slot ?? null,
        err: null,
        explorerUrl: buildExplorerTxUrl(cleaned),
      };
    }
  }

  async getOverview() {
    const balance = await this.getBalance(this.#keypair.publicKey);
    return {
      solanaMode: balance.solanaMode,
      cluster: SOLANA_CLUSTER,
      address: balance.address,
      sol: balance.sol,
      lamports: balance.lamports,
      explorerUrl: balance.explorerUrl,
      ...(balance.rpcFallback ? { rpcFallback: true, fallbackReason: balance.fallbackReason } : {}),
      recentTransactions: this.getRecentTransactions().slice(0, 10),
    };
  }

  async #pollSignatureStatus(signature) {
    for (let attempt = 0; attempt < this.#pollAttempts; attempt++) {
      try {
        const res = await this.#rpcCall('getSignatureStatuses', [
          [signature],
          { searchTransactionHistory: true },
        ]);
        const status = res?.value?.[0];
        if (status) {
          if (
            status.err ||
            status.confirmationStatus === 'confirmed' ||
            status.confirmationStatus === 'finalized'
          ) {
            return status;
          }
        }
      } catch {
        // Retry until pollAttempts exhausted
      }
      if (this.#pollIntervalMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.#pollIntervalMs));
      }
    }
    return { confirmationStatus: 'processed', slot: null, err: null };
  }
}

export function createSolanaDevnetClient(options = {}) {
  return new SolanaDevnetClient(options);
}
