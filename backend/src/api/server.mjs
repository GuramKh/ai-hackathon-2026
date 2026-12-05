/**
 * FinPilot HTTP + Server-Sent Events (SSE) API Server (Node.js 24+ native `node:http`).
 * Zero external runtime dependencies.
 *
 * Run: cd backend && npm start
 */

import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { computeRiskAlertsFromBalance, createFinPilotAgent } from '../agent/agent.mjs';
import { parseInvoiceDocument } from '../agent/invoice-parser.mjs';
import { createLlmProvider } from '../agent/llm-provider.mjs';
import { createTbcTools } from '../agent/tools.mjs';
import { createSolanaDevnetClient } from '../integrations/solana/client.mjs';
import { createTbcBisService } from '../integrations/tbc/bis.mjs';
import { DEMO_ACCOUNTS } from '../integrations/tbc/demo-fixtures.mjs';
import {
  computeConsolidatedGel,
  computeSpreadSummary,
  createTbcFxService,
} from '../integrations/tbc/fx.mjs';

export const DEFAULT_PORT = 3001;

const CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
});

export async function buildAccountsOverview(
  bisService,
  accountNumber = DEMO_ACCOUNTS.PRIMARY,
  { lang = 'en', fxService } = {},
) {
  const resolvedFx =
    fxService ||
    createTbcFxService({
      mode: bisService.getMode() === 'demo' && !process.env.TBC_FX_API_KEY ? 'demo' : undefined,
    });
  const currencies = ['GEL', 'USD', 'EUR'];
  const [balanceEntries, movementEntries, commercialRes, officialRes] = await Promise.all([
    Promise.all(
      currencies.map(async (currency) => {
        const res = await bisService.getAccountBalance({ iban: accountNumber, currency });
        return [currency, res.data];
      }),
    ),
    Promise.all(
      currencies.map(async (currency) => {
        const res = await bisService.getAccountMovements({
          accountNumber,
          accountCurrencyCode: currency,
          pageIndex: 0,
          pageSize: 20,
        });
        return res.data.movements || [];
      }),
    ),
    resolvedFx.getCommercialRates({ currencies: ['USD', 'EUR'] }),
    resolvedFx.getOfficialRates({ currencies: ['USD', 'EUR'] }),
  ]);

  const balances = Object.fromEntries(balanceEntries);
  const recentMovements = movementEntries
    .flat()
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

  const totalsByCurrency = {};
  for (const mov of recentMovements) {
    if (!totalsByCurrency[mov.currency]) {
      totalsByCurrency[mov.currency] = { inflows: 0, outflows: 0, net: 0, count: 0 };
    }
    const bucket = totalsByCurrency[mov.currency];
    bucket.count += 1;
    if (mov.debitCredit === 'Credit') bucket.inflows = Number((bucket.inflows + mov.amount).toFixed(2));
    if (mov.debitCredit === 'Debit') bucket.outflows = Number((bucket.outflows + mov.amount).toFixed(2));
    bucket.net = Number((bucket.inflows - bucket.outflows).toFixed(2));
  }

  const riskAlerts = Object.values(balances).flatMap((bal) =>
    computeRiskAlertsFromBalance(bal, { lang }),
  );

  const fxMode =
    commercialRes.mode === 'live' || officialRes.mode === 'live' ? 'live' : 'demo';
  const spreadSummary = computeSpreadSummary(commercialRes.data, officialRes.data);
  const consolidatedGel = computeConsolidatedGel(balances, commercialRes.data, officialRes.data);

  return {
    mode: bisService.getMode(),
    accountNumber,
    balances,
    movementsSummary: {
      totalMovements: recentMovements.length,
      byCurrency: totalsByCurrency,
    },
    recentMovements,
    riskAlerts,
    fx: {
      fxMode,
      commercialRates: commercialRes.data,
      officialRates: officialRes.data,
      spreadSummary,
      consolidatedGel,
    },
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;
  const maxBytes = 8 * 1024 * 1024; // 8 MiB

  let tooLarge = false;

  // Keep draining an oversized body so the client receives the 413 response
  // instead of a reset connection ("Failed to fetch").
  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) {
      tooLarge = true;
      chunks.length = 0;
      continue;
    }
    chunks.push(chunk);
  }

  if (tooLarge) {
    const err = new Error('Request body exceeds 8 MiB limit.');
    err.status = 413;
    throw err;
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON request body.');
    err.status = 400;
    throw err;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const err = new Error('Request body must be a JSON object.');
    err.status = 400;
    throw err;
  }
  return parsed;
}

function decodePathId(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    const err = new Error('Invalid ID in URL.');
    err.status = 400;
    throw err;
  }
}

export function createServer({
  bisService = createTbcBisService(),
  fxService,
  solanaClient = createSolanaDevnetClient(),
  toolsRegistry,
  llmProvider = createLlmProvider(),
  agent,
  invoiceParser = parseInvoiceDocument,
} = {}) {
  const resolvedFx =
    fxService ||
    createTbcFxService({
      mode: bisService.getMode() === 'demo' && !process.env.TBC_FX_API_KEY ? 'demo' : undefined,
    });
  const resolvedTools = toolsRegistry || createTbcTools(bisService, resolvedFx, solanaClient);
  const resolvedAgent =
    agent ||
    createFinPilotAgent({
      bisService,
      fxService: resolvedFx,
      solanaClient,
      toolsRegistry: resolvedTools,
      llmProvider,
    });

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    try {
      // GET /api/health
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          app: 'FinPilot',
          tbcMode: bisService.getMode(),
          llmProvider: llmProvider.provider,
          solanaMode: solanaClient.getMode(),
          solanaCluster: 'devnet',
        });
      }

      // GET /api/solana/overview
      if (method === 'GET' && pathname === '/api/solana/overview') {
        const solanaOverview = await solanaClient.getOverview();
        return sendJson(res, 200, solanaOverview);
      }

      // POST /api/solana/airdrop
      if (method === 'POST' && pathname === '/api/solana/airdrop') {
        const body = await readJsonBody(req);
        const amountSol = body.sol != null ? Number(body.sol) : 1;
        const airdrop = await solanaClient.requestAirdrop(amountSol);
        const overview = await solanaClient.getOverview();
        return sendJson(res, 200, { airdrop, overview });
      }

      // GET /api/fx/rates
      if (method === 'GET' && pathname === '/api/fx/rates') {
        const rawCurrencies = url.searchParams.get('currencies') || url.searchParams.get('currency');
        const currencies = rawCurrencies
          ? rawCurrencies
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean)
          : ['USD', 'EUR'];
        const date = url.searchParams.get('date') || undefined;
        const [commercialRes, officialRes] = await Promise.all([
          resolvedFx.getCommercialRates({ currencies }),
          resolvedFx.getOfficialRates({ currencies, date }),
        ]);
        const fxMode =
          commercialRes.mode === 'live' || officialRes.mode === 'live' ? 'live' : 'demo';
        const spreadSummary = computeSpreadSummary(commercialRes.data, officialRes.data);
        return sendJson(res, 200, {
          fxMode,
          commercial: commercialRes.data,
          official: officialRes.data,
          spreadSummary,
        });
      }

      // GET /api/accounts/overview
      if (method === 'GET' && pathname === '/api/accounts/overview') {
        const accountNumber = url.searchParams.get('accountNumber') || DEMO_ACCOUNTS.PRIMARY;
        const langParam = url.searchParams.get('lang') === 'ka' ? 'ka' : 'en';
        const overview = await buildAccountsOverview(bisService, accountNumber, {
          lang: langParam,
          fxService: resolvedFx,
        });
        return sendJson(res, 200, overview);
      }

      // GET /api/tools
      if (method === 'GET' && pathname === '/api/tools') {
        return sendJson(res, 200, {
          mode: bisService.getMode(),
          tools: resolvedTools.getToolSchemas(),
        });
      }

      // GET /api/invoices/payment-status?invoiceNumber=...
      if (method === 'GET' && pathname === '/api/invoices/payment-status') {
        const invoiceNumber = (url.searchParams.get('invoiceNumber') || '').trim();
        if (!invoiceNumber) {
          return sendJson(res, 400, { error: 'invoiceNumber query parameter is required.' });
        }
        const priorPayment =
          typeof resolvedAgent.findPaidInvoice === 'function'
            ? resolvedAgent.findPaidInvoice({ invoiceNumber })
            : null;
        return sendJson(res, 200, { invoiceNumber, alreadyPaid: priorPayment || null });
      }

      // POST /api/invoices/parse
      if (method === 'POST' && pathname === '/api/invoices/parse') {
        const body = await readJsonBody(req);
        const parsed = await invoiceParser({
          fileName: body.fileName,
          mimeType: body.mimeType,
          base64Data: body.base64Data,
        });
        const inv = parsed?.invoice;
        const priorPayment =
          inv?.invoiceNumber && typeof resolvedAgent.findPaidInvoice === 'function'
            ? resolvedAgent.findPaidInvoice({ invoiceNumber: inv.invoiceNumber })
            : null;
        if (priorPayment) {
          return sendJson(res, 200, { ...parsed, payable: false, alreadyPaid: priorPayment });
        }
        return sendJson(res, 200, parsed);
      }

      // POST /api/agent/run
      if (method === 'POST' && pathname === '/api/agent/run') {
        const body = await readJsonBody(req);
        if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
          return sendJson(res, 400, { error: 'prompt is required and must be a non-empty string.' });
        }

        // Cancel the run if the client disconnects before it finishes.
        const abortController = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) abortController.abort();
        });

        const wantsStream =
          body.stream === true ||
          (typeof req.headers.accept === 'string' && req.headers.accept.includes('text/event-stream'));

        if (wantsStream) {
          res.writeHead(200, {
            ...CORS_HEADERS,
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });

          const writeSse = (eventName, data) => {
            if (res.destroyed || res.writableEnded) return;
            res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
          };

          const runResult = await resolvedAgent.run({
            prompt: body.prompt,
            lang: body.lang,
            onEvent: (event) => writeSse(event.type, event),
            signal: abortController.signal,
          });

          writeSse('done', runResult);
          if (!res.destroyed) res.end();
          return;
        }

        const runResult = await resolvedAgent.run({
          prompt: body.prompt,
          lang: body.lang,
          signal: abortController.signal,
        });
        return sendJson(res, 200, {
          runId: runResult.runId,
          lang: runResult.lang,
          status: runResult.status,
          tbcMode: runResult.tbcMode,
          llmProvider: runResult.llmProvider,
          trace: runResult.trace,
          riskAlerts: runResult.riskAlerts,
          pendingApproval: runResult.pendingApproval,
          reply: runResult.reply,
        });
      }

      // GET /api/agent/runs/:runId
      const runMatch = pathname.match(/^\/api\/agent\/runs\/([^/]+)$/);
      if (method === 'GET' && runMatch) {
        const runId = decodePathId(runMatch[1]);
        const run = resolvedAgent.getRun(runId);
        if (!run) {
          return sendJson(res, 404, { error: `Run "${runId}" not found.` });
        }
        return sendJson(res, 200, run);
      }

      // POST /api/agent/approvals/:approvalId
      const approvalMatch = pathname.match(/^\/api\/agent\/approvals\/([^/]+)$/);
      if (method === 'POST' && approvalMatch) {
        const approvalId = decodePathId(approvalMatch[1]);
        const body = await readJsonBody(req);
        const result = await resolvedAgent.resolveApproval(approvalId, {
          decision: body.decision,
          reason: body.reason,
        });
        return sendJson(res, 200, result);
      }

      return sendJson(res, 404, { error: `Route ${method} ${pathname} not found.` });
    } catch (err) {
      const status = Number.isInteger(err.status) ? err.status : 500;
      // Programming errors (TypeError etc.) must not leak internals to the client.
      const isInternalBug = err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError;
      if (isInternalBug) console.error(err);
      if (res.headersSent) {
        if (!res.destroyed) res.end();
        return undefined;
      }
      return sendJson(res, status, {
        error: isInternalBug ? 'Internal Server Error' : err.message || 'Internal Server Error',
        ...(err.code ? { code: err.code } : {}),
        ...(err.errors ? { errors: err.errors } : {}),
      });
    }
  });

  server.finPilot = {
    bisService,
    fxService: resolvedFx,
    solanaClient,
    toolsRegistry: resolvedTools,
    llmProvider,
    agent: resolvedAgent,
  };

  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const server = createServer();
  server.listen(port, () => {
    const { bisService, llmProvider } = server.finPilot;
    console.log(
      `FinPilot API server listening on http://localhost:${port} (tbcMode=${bisService.getMode()}, llmProvider=${llmProvider.provider})`,
    );
  });
}
