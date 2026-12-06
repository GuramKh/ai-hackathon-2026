import test from 'node:test';
import assert from 'node:assert/strict';

import { createFinPilotAgent } from '../src/agent/agent.mjs';
import { createLlmProvider } from '../src/agent/llm-provider.mjs';
import { createTbcTools } from '../src/agent/tools.mjs';
import { createServer } from '../src/api/server.mjs';
import { createTbcBisService } from '../src/integrations/tbc/bis.mjs';
import { createTbcClient } from '../src/integrations/tbc/client.mjs';
import { createDemoStore } from '../src/integrations/tbc/demo-fixtures.mjs';
import {
  combineFxModes,
  computeConsolidatedGel,
  computeSpreadSummary,
  createTbcFxService,
  resolveFxMode,
} from '../src/integrations/tbc/fx.mjs';

test('resolveFxMode defaults to demo when apiKey is missing/placeholder or mode=demo', () => {
  assert.equal(resolveFxMode({ mode: '', apiKey: '' }), 'demo');
  assert.equal(resolveFxMode({ mode: '', apiKey: 'your_test_client_id_here' }), 'demo');
  assert.equal(resolveFxMode({ mode: 'demo', apiKey: 'real-api-key' }), 'demo');
  assert.equal(resolveFxMode({ mode: '', apiKey: 'real-api-key' }), 'live');
});

test('TbcFxService fetches live commercial/NBG rates and conversions with apikey header & TTL cache', async () => {
  const calls = [];
  let nowMs = 1_000_000;

  const mockFetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const parsed = new URL(url);

    if (parsed.pathname === '/v1/exchange-rates/commercial') {
      return new Response(
        JSON.stringify({
          base: 'GEL',
          commercialRatesList: [
            { currency: 'USD', buy: 2.71, sell: 2.75 },
            { currency: 'EUR', buy: 2.94, sell: 2.99 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (parsed.pathname === '/v1/exchange-rates/nbg') {
      return new Response(
        JSON.stringify([
          { currency: 'USD', value: 2.73 },
          { currency: 'EUR', value: 2.965 },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (parsed.pathname === '/v1/exchange-rates/commercial/convert') {
      return new Response(
        JSON.stringify({ amount: 1000, from: 'USD', to: 'GEL', value: 2710 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (parsed.pathname === '/v1/exchange-rates/nbg/convert') {
      return new Response(
        JSON.stringify({ amount: 1000, from: 'USD', to: 'GEL', value: 2730 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response('Not Found', { status: 404 });
  };

  const fx = createTbcFxService({
    baseUrl: 'https://test-api.tbcbank.ge',
    apiKey: 'live-fx-key',
    mode: 'live',
    ttlMs: 60_000,
    fetchImpl: mockFetch,
    now: () => nowMs,
  });

  const commercial = await fx.getCommercialRates({ currencies: ['USD', 'EUR'] });
  assert.equal(commercial.mode, 'live');
  assert.equal(commercial.data.base, 'GEL');
  assert.equal(commercial.data.commercialRatesList.length, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.apikey, 'live-fx-key');
  assert.match(calls[0].url, /\/v1\/exchange-rates\/commercial\?currency=USD%2CEUR/);

  // Within TTL -> served from cache without calling fetch again
  nowMs += 30_000;
  const cachedCommercial = await fx.getCommercialRates({ currencies: ['USD', 'EUR'] });
  assert.equal(cachedCommercial.mode, 'live');
  assert.equal(calls.length, 1);

  // Past TTL -> refetches
  nowMs += 35_000;
  await fx.getCommercialRates({ currencies: ['USD', 'EUR'] });
  assert.equal(calls.length, 2);

  const official = await fx.getOfficialRates({ currencies: ['USD', 'EUR'], date: '2026-12-05' });
  assert.equal(official.mode, 'live');
  assert.equal(official.data[0].currency, 'USD');
  assert.equal(official.data[0].value, 2.73);
  assert.match(calls[2].url, /\/v1\/exchange-rates\/nbg\?currency=USD%2CEUR&date=2026-12-05/);

  const convComm = await fx.convertCommercial({ amount: 1000, from: 'USD', to: 'GEL' });
  assert.equal(convComm.mode, 'live');
  assert.equal(convComm.data.value, 2710);

  const convNbg = await fx.convertOfficial({ amount: 1000, from: 'USD', to: 'GEL' });
  assert.equal(convNbg.mode, 'live');
  assert.equal(convNbg.data.value, 2730);
});

test('TbcFxService falls back to fallbackBaseUrl when configured, and to demo rates on 401/network error', async () => {
  const attemptedHosts = [];
  const fallbackFetch = async (url) => {
    const parsed = new URL(url);
    attemptedHosts.push(parsed.host);
    if (parsed.host === 'test-api.tbcbank.ge') {
      return new Response('Unauthorized', { status: 401 });
    }
    return new Response(
      JSON.stringify({
        base: 'GEL',
        commercialRatesList: [{ currency: 'USD', buy: 2.72, sell: 2.76 }],
      }),
      { status: 200 },
    );
  };

  const fxWithFallback = createTbcFxService({
    baseUrl: 'https://test-api.tbcbank.ge',
    fallbackBaseUrl: 'https://api.tbcbank.ge',
    apiKey: 'live-key',
    mode: 'live',
    fetchImpl: fallbackFetch,
  });

  const liveViaFallback = await fxWithFallback.getCommercialRates({ currencies: ['USD'] });
  assert.equal(liveViaFallback.mode, 'live');
  assert.deepEqual(attemptedHosts, ['test-api.tbcbank.ge', 'api.tbcbank.ge']);
  assert.equal(liveViaFallback.data.commercialRatesList[0].buy, 2.72);

  // 401 without working fallback -> graceful demo fallback (never throws)
  const fx401 = createTbcFxService({
    apiKey: 'inactive-key',
    mode: 'live',
    fetchImpl: async () => new Response('Unauthorized', { status: 401 }),
  });
  const demoOn401 = await fx401.getCommercialRates({ currencies: ['USD', 'EUR'] });
  assert.equal(demoOn401.mode, 'demo');
  assert.equal(demoOn401.data.base, 'GEL');
  assert.equal(demoOn401.data.commercialRatesList.length, 2);

  // Network error -> graceful demo fallback
  const fxNetworkErr = createTbcFxService({
    apiKey: 'inactive-key',
    mode: 'live',
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  const demoOnNetErr = await fxNetworkErr.convertOfficial({ amount: 100, from: 'USD', to: 'GEL' });
  assert.equal(demoOnNetErr.mode, 'demo');
  assert.equal(demoOnNetErr.data.value, 273.5);
});

test('TbcFxService fills currencies missing from a live response with demo rates (TBC test env returns an empty commercial list)', async () => {
  const fx = createTbcFxService({
    baseUrl: 'https://test-api.tbcbank.ge',
    apiKey: 'sample-key',
    mode: 'live',
    ttlMs: 0,
    fetchImpl: async (url) => {
      const { pathname } = new URL(url);
      if (pathname === '/v1/exchange-rates/commercial') {
        return new Response(JSON.stringify({ base: 'GEL', commercialRatesList: [] }), { status: 200 });
      }
      if (pathname === '/v1/exchange-rates/nbg') {
        return new Response(JSON.stringify([{ currency: 'USD', value: 2.965 }]), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  const commercial = await fx.getCommercialRates({ currencies: ['USD', 'EUR'] });
  assert.equal(commercial.mode, 'demo');
  assert.deepEqual(commercial.data.commercialRatesList.map((r) => [r.currency, r.source]), [['USD', 'demo'], ['EUR', 'demo']]);
  assert.ok(commercial.data.commercialRatesList.every((r) => r.buy > 0 && r.sell > r.buy));

  const official = await fx.getOfficialRates({ currencies: ['USD', 'EUR'] });
  assert.equal(official.mode, 'partial');
  assert.deepEqual(official.data.find((r) => r.currency === 'USD'), { currency: 'USD', value: 2.965, source: 'live' });
  assert.equal(official.data.find((r) => r.currency === 'EUR').source, 'demo');

  assert.equal(combineFxModes(commercial.mode, official.mode), 'partial');
  assert.equal(combineFxModes('live', 'live'), 'live');
  assert.equal(combineFxModes('demo', 'demo'), 'demo');
});

test('TbcFxService fills NBG currencies missing from the /nbg list via /nbg/convert', async () => {
  const fx = createTbcFxService({
    baseUrl: 'https://test-api.tbcbank.ge',
    apiKey: 'sample-key',
    mode: 'live',
    ttlMs: 0,
    fetchImpl: async (url) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === '/v1/exchange-rates/nbg') {
        return new Response(JSON.stringify([{ currency: 'BRL', value: 0.7 }]), { status: 200 });
      }
      if (pathname === '/v1/exchange-rates/nbg/convert') {
        const rates = { USD: 2.97, EUR: 3.26 };
        const from = searchParams.get('from');
        return new Response(JSON.stringify({ from, to: 'GEL', amount: 1, value: rates[from] }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  const official = await fx.getOfficialRates({ currencies: ['USD', 'EUR'] });
  assert.equal(official.mode, 'live');
  assert.deepEqual(official.data, [
    { currency: 'USD', value: 2.97, source: 'live' },
    { currency: 'EUR', value: 3.26, source: 'live' },
  ]);
});

test('FX tools register as read-only (requiresApproval: false) and execute conversions', async () => {
  const bis = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  const fx = createTbcFxService({ mode: 'demo' });
  const registry = createTbcTools(bis, fx);

  for (const name of [
    'get_commercial_exchange_rates',
    'get_official_exchange_rates',
    'convert_currency',
  ]) {
    const tool = registry.getTool(name);
    assert.ok(tool, `Expected FX tool ${name}`);
    assert.equal(tool.category, 'fx');
    assert.equal(tool.requiresApproval, false);
  }

  const commConv = await registry.executeTool('convert_currency', {
    amount: 1000,
    from: 'USD',
    to: 'GEL',
    rateType: 'commercial',
  });
  assert.equal(commConv.mode, 'demo');
  assert.equal(commConv.data.value, 2715);

  const nbgConv = await registry.executeTool('convert_currency', {
    amount: 1000,
    from: 'USD',
    to: 'GEL',
    rateType: 'nbg',
  });
  assert.equal(nbgConv.mode, 'demo');
  assert.equal(nbgConv.data.value, 2735);
});

test('GET /api/fx/rates and GET /api/accounts/overview return FX spreads and consolidated GEL net worth', async (t) => {
  const bisService = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  const fxService = createTbcFxService({ mode: 'demo' });
  const llmProvider = createLlmProvider({ provider: 'demo' });
  const server = createServer({ bisService, fxService, llmProvider });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))));

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const fxRes = await fetch(`${baseUrl}/api/fx/rates`);
  assert.equal(fxRes.status, 200);
  const fxBody = await fxRes.json();
  assert.equal(fxBody.fxMode, 'demo');
  assert.equal(fxBody.commercial.base, 'GEL');
  assert.equal(fxBody.commercial.commercialRatesList.length, 2);
  assert.equal(fxBody.official.length, 2);
  assert.equal(fxBody.spreadSummary.length, 2);
  assert.equal(fxBody.spreadSummary[0].currency, 'USD');
  assert.equal(fxBody.spreadSummary[0].spread, 0.04);

  const ovRes = await fetch(`${baseUrl}/api/accounts/overview`);
  assert.equal(ovRes.status, 200);
  const overview = await ovRes.json();
  assert.ok(overview.fx);
  assert.equal(overview.fx.fxMode, 'demo');
  // 50,000 GEL + 40,000 * 2.715 USD + 50,000 * 2.945 EUR = 305,850.00 GEL
  assert.equal(overview.fx.consolidatedGel.byCommercialBuy.currentBalance, 305850);
  // 50,000 GEL + 140,000 * 2.715 USD + 42,000 * 2.945 EUR = 553,790.00 GEL
  assert.equal(overview.fx.consolidatedGel.byCommercialBuy.availableBalance, 553790);
  // 50,000 GEL + 40,000 * 2.735 USD + 50,000 * 2.970 EUR = 307,900.00 GEL
  assert.equal(overview.fx.consolidatedGel.byOfficialRate.currentBalance, 307900);

  // Verify helpers directly match
  const spreads = computeSpreadSummary(fxBody.commercial, fxBody.official);
  assert.equal(spreads.length, 2);
  const consolidated = computeConsolidatedGel(overview.balances, fxBody.commercial, fxBody.official);
  assert.equal(consolidated.byCommercialBuy.currentBalance, 305850);
});

test('Bilingual FinPilot FX & Consolidated Net Worth agent scenario (EN & KA)', async () => {
  const bisService = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  const fxService = createTbcFxService({ mode: 'demo' });
  const agent = createFinPilotAgent({
    bisService,
    fxService,
    llmProvider: createLlmProvider({ provider: 'demo' }),
  });

  // English run
  const enRun = await agent.run({ prompt: 'Compare FX rates & GEL net worth', lang: 'en' });
  assert.equal(enRun.status, 'completed');
  assert.equal(enRun.pendingApproval, null);
  const enTools = enRun.trace.filter((e) => e.type === 'tool_call').map((e) => e.toolName);
  assert.ok(enTools.includes('get_account_balance'));
  assert.ok(enTools.includes('get_commercial_exchange_rates'));
  assert.ok(enTools.includes('get_official_exchange_rates'));
  assert.match(enRun.reply, /305,850\.00 GEL/);
  assert.match(enRun.reply, /NBG Official/);

  // Georgian run
  const kaRun = await agent.run({
    prompt: 'შეადარე ვალუტის კურსები და ჯამური GEL ლიკვიდობა',
    lang: 'ka',
  });
  assert.equal(kaRun.status, 'completed');
  assert.equal(kaRun.lang, 'ka');
  assert.equal(kaRun.pendingApproval, null);
  assert.match(kaRun.reply, /კონსოლიდირებული GEL/);
  assert.match(kaRun.reply, /305,850\.00 GEL/);
  assert.match(kaRun.reply, /NBG/);
});
