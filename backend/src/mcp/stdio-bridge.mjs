#!/usr/bin/env node
/**
 * stdio ⇄ Streamable HTTP bridge for MCP clients that only launch local commands
 * (e.g. Claude Desktop). Reads newline-delimited JSON-RPC from stdin, forwards each message to
 * the running FinPilot backend (POST /mcp) and writes the responses to stdout.
 *
 *   node backend/src/mcp/stdio-bridge.mjs            # uses http://localhost:3001/mcp
 *   FINPILOT_MCP_URL=http://host:3001/mcp node ...    # other backend
 */
import readline from 'node:readline';

const MCP_URL = process.env.FINPILOT_MCP_URL || 'http://localhost:3001/mcp';
const TOKEN = process.env.MCP_AUTH_TOKEN || '';
let sessionId = null;

function write(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function forward(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  try {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: JSON.stringify(msg),
    });
    sessionId = res.headers.get('mcp-session-id') || sessionId;
    if (res.status === 202) return;
    const text = await res.text();
    if (!text) return;
    const parsed = JSON.parse(text);
    for (const item of Array.isArray(parsed) ? parsed : [parsed]) write(item);
  } catch (err) {
    if (msg?.id !== undefined && msg?.id !== null) {
      write({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: `FinPilot backend unreachable at ${MCP_URL}: ${err.message}` } });
    }
  }
}

const rl = readline.createInterface({ input: process.stdin });
let queue = Promise.resolve();
rl.on('line', (line) => {
  if (line.trim()) queue = queue.then(() => forward(line));
});
rl.on('close', () => queue.then(() => process.exit(0)));
