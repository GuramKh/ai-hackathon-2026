/**
 * Append-only, hash-chained audit log. Every entry carries the SHA-256 of the
 * previous entry, so editing or deleting a past line breaks verify().
 * In-memory by default; persisted as JSONL when a file path is given.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const GENESIS_HASH = '0'.repeat(64);

function hashEntry(entry) {
  const { seq, ts, type, actor, runId, data, prevHash } = entry;
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ seq, ts, type, actor, runId, data, prevHash }))
    .digest('hex');
}

export class AuditLog {
  #entries = [];
  #filePath;

  constructor({ filePath = null } = {}) {
    this.#filePath = filePath;
    if (filePath && fs.existsSync(filePath)) {
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        try {
          this.#entries.push(JSON.parse(line));
        } catch {
          // A corrupt line is kept out of memory; verify() then reports the broken chain.
        }
      }
    }
  }

  get filePath() {
    return this.#filePath;
  }

  append(type, { actor = 'system', runId = null, data = {} } = {}) {
    const prev = this.#entries[this.#entries.length - 1];
    const entry = {
      seq: (prev?.seq || 0) + 1,
      ts: new Date().toISOString(),
      type,
      actor,
      runId,
      data: JSON.parse(JSON.stringify(data ?? {})),
      prevHash: prev?.hash || GENESIS_HASH,
    };
    entry.hash = hashEntry(entry);
    this.#entries.push(entry);
    if (this.#filePath) {
      try {
        fs.mkdirSync(path.dirname(this.#filePath), { recursive: true });
        fs.appendFileSync(this.#filePath, `${JSON.stringify(entry)}\n`);
      } catch (err) {
        console.warn(`[audit] could not persist entry ${entry.seq}: ${err.message}`);
      }
    }
    return structuredClone(entry);
  }

  list({ limit = 200, runId, type, sinceSeq = 0 } = {}) {
    const filtered = this.#entries.filter(
      (e) => e.seq > sinceSeq && (!runId || e.runId === runId) && (!type || e.type === type),
    );
    return structuredClone(filtered.slice(-Math.max(1, Math.min(Number(limit) || 200, 1000))));
  }

  get size() {
    return this.#entries.length;
  }

  /** Re-computes the whole chain. Returns { valid, count, brokenAt, headHash }. */
  verify(entries = this.#entries) {
    let prevHash = GENESIS_HASH;
    for (const entry of entries) {
      if (entry.prevHash !== prevHash || hashEntry(entry) !== entry.hash) {
        return { valid: false, count: entries.length, brokenAt: entry.seq, headHash: null };
      }
      prevHash = entry.hash;
    }
    return { valid: true, count: entries.length, brokenAt: null, headHash: prevHash };
  }
}

export function createAuditLog(options) {
  return new AuditLog(options);
}
