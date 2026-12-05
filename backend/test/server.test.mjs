import test from 'node:test';
import assert from 'node:assert/strict';

import { createLlmProvider } from '../src/agent/llm-provider.mjs';
import { createServer } from '../src/api/server.mjs';
import { createTbcBisService } from '../src/integrations/tbc/bis.mjs';
import { createTbcClient } from '../src/integrations/tbc/client.mjs';
import { createDemoStore } from '../src/integrations/tbc/demo-fixtures.mjs';

async function startTestServer() {
  const bisService = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  const llmProvider = createLlmProvider({ provider: 'demo' });
  const server = createServer({ bisService, llmProvider });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

test('GET /api/health, /api/tools, and /api/accounts/overview return expected payloads with CORS', async (t) => {
  const { baseUrl, close } = await startTestServer();
  t.after(close);

  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('access-control-allow-origin'), '*');
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.app, 'FinPilot');
  assert.equal(health.tbcMode, 'demo');
  assert.equal(health.llmProvider, 'demo');
  assert.equal(health.solanaCluster, 'devnet');
  assert.ok(health.solanaMode === 'devnet' || health.solanaMode === 'demo');

  const toolsRes = await fetch(`${baseUrl}/api/tools`);
  assert.equal(toolsRes.status, 200);
  const toolsBody = await toolsRes.json();
  assert.equal(toolsBody.mode, 'demo');
  assert.equal(toolsBody.tools.length, 17);

  const overviewRes = await fetch(`${baseUrl}/api/accounts/overview`);
  assert.equal(overviewRes.status, 200);
  const overview = await overviewRes.json();
  assert.equal(overview.mode, 'demo');
  assert.equal(overview.balances.GEL.currentBalance, 50000);
  assert.equal(overview.balances.USD.overdraftLimit, 100000);
  assert.equal(overview.balances.EUR.blockedAmount, 8000);
  assert.equal(overview.riskAlerts.length, 2);
  const eurAlert = overview.riskAlerts.find((a) => a.code === 'EUR_BLOCKED_FUNDS');
  const usdAlert = overview.riskAlerts.find((a) => a.code === 'USD_OVERDRAFT_EXPOSURE');
  assert.ok(eurAlert);
  assert.equal(eurAlert.amount, 8000);
  assert.equal(eurAlert.currency, 'EUR');
  assert.equal(eurAlert.iban, overview.accountNumber);
  assert.equal(eurAlert.currentBalance, 50000);
  assert.equal(eurAlert.availableBalance, 42000);
  assert.ok(usdAlert);
  assert.equal(usdAlert.amount, 100000);
  assert.equal(usdAlert.currency, 'USD');
  assert.equal(usdAlert.overdraftLimit, 100000);
});

test('POST /api/agent/run honors explicit lang: "ka" for Georgian trace and summary', async (t) => {
  const { baseUrl, close } = await startTestServer();
  t.after(close);

  const res = await fetch(`${baseUrl}/api/agent/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Audit accounts and flag risks', lang: 'ka' }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.lang, 'ka');
  assert.match(body.reply, /დაბლოკილი/);
  assert.match(body.reply, /ოვერდრაფტ/);
  assert.ok(body.trace.some((e) => e.type === 'plan' && /[\u10A0-\u10FF]/.test(e.message)));
});

test('POST /api/agent/run (JSON) + GET /api/agent/runs/:runId + POST /api/agent/approvals/:id', async (t) => {
  const { baseUrl, close } = await startTestServer();
  t.after(close);

  const runRes = await fetch(`${baseUrl}/api/agent/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Pay 1500 GEL tax to treasury 101001000' }),
  });
  assert.equal(runRes.status, 200);
  const runBody = await runRes.json();
  assert.equal(runBody.status, 'awaiting_approval');
  assert.ok(runBody.runId);
  assert.ok(runBody.pendingApproval?.approvalId);

  const getRunRes = await fetch(`${baseUrl}/api/agent/runs/${runBody.runId}`);
  assert.equal(getRunRes.status, 200);
  const fetchedRun = await getRunRes.json();
  assert.equal(fetchedRun.runId, runBody.runId);
  assert.equal(fetchedRun.status, 'awaiting_approval');

  const approveRes = await fetch(
    `${baseUrl}/api/agent/approvals/${runBody.pendingApproval.approvalId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', reason: 'Approved in test' }),
    },
  );
  assert.equal(approveRes.status, 200);
  const approvedBody = await approveRes.json();
  assert.equal(approvedBody.approval.status, 'approved');
  assert.equal(approvedBody.run.status, 'completed');
  assert.ok(approvedBody.approval.executionResult.data.succeeded[0].transferId);

  // Re-approving an already resolved approval returns 409
  const duplicateApprove = await fetch(
    `${baseUrl}/api/agent/approvals/${runBody.pendingApproval.approvalId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    },
  );
  assert.equal(duplicateApprove.status, 409);
});

test('POST /api/agent/run streams Server-Sent Events (SSE) when stream: true', async (t) => {
  const { baseUrl, close } = await startTestServer();
  t.after(close);

  const res = await fetch(`${baseUrl}/api/agent/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Audit accounts and flag risks', stream: true }),
  });

  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/event-stream/);

  const rawText = await res.text();
  assert.match(rawText, /event: run_started/);
  assert.match(rawText, /event: tool_call/);
  assert.match(rawText, /event: risk_alert/);
  assert.match(rawText, /event: assistant_message/);
  assert.match(rawText, /event: done/);
});

test('API rejects non-object JSON bodies and malformed URL ids with 400', async (t) => {
  const { baseUrl, close } = await startTestServer();
  t.after(close);

  for (const body of ['null', '[]', '42']) {
    const res = await fetch(`${baseUrl}/api/agent/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(res.status, 400, body);
    assert.match((await res.json()).error, /JSON object/);
  }

  const badRun = await fetch(`${baseUrl}/api/agent/runs/%E0%A4%A`);
  assert.equal(badRun.status, 400);
  const badApproval = await fetch(`${baseUrl}/api/agent/approvals/%E0%A4%A`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision: 'reject' }),
  });
  assert.equal(badApproval.status, 400);
});

test('GET /api/invoices/payment-status reports whether an invoice number was paid', async (t) => {
  const { baseUrl, close } = await startTestServer();
  t.after(close);

  const missing = await fetch(`${baseUrl}/api/invoices/payment-status`);
  assert.equal(missing.status, 400);
  const res = await fetch(`${baseUrl}/api/invoices/payment-status?invoiceNumber=INV-NEVER-PAID-1`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).alreadyPaid, null);
});
