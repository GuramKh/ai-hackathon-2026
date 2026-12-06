/**
 * Zero-dependency TBC Bank Exchange Rates API client (Commercial & NBG Official FX).
 *
 * Endpoints:
 *   - GET /v1/exchange-rates/commercial?currency=USD,EUR
 *   - GET /v1/exchange-rates/nbg?currency=USD,EUR[&date=YYYY-MM-DD]
 *   - GET /v1/exchange-rates/commercial/convert?amount=...&from=...&to=...
 *   - GET /v1/exchange-rates/nbg/convert?amount=...&from=...&to=...
 *
 * Auth header: `apikey: <TBC_FX_API_KEY || TBC_CLIENT_ID>`
 * Automatically falls back to realistic demo FX rates in `demo` mode or on
 * 401/network errors so the dashboard and agent never crash during a demo.
 */

import { DEFAULT_TBC_BASE_URL, isPlaceholderCredential } from './client.mjs';

export const DEFAULT_FX_CURRENCIES = Object.freeze(['USD', 'EUR']);
export const DEFAULT_FX_CACHE_TTL_MS = 60_000;

export const DEMO_COMMERCIAL_RATES = Object.freeze({
  USD: Object.freeze({ currency: 'USD', buy: 2.715, sell: 2.755 }),
  EUR: Object.freeze({ currency: 'EUR', buy: 2.945, sell: 2.995 }),
  GBP: Object.freeze({ currency: 'GBP', buy: 3.43, sell: 3.51 }),
});

export const DEMO_OFFICIAL_RATES = Object.freeze({
  USD: 2.735,
  EUR: 2.97,
  GBP: 3.47,
});

function round2(value) {
  return Number(Number(value).toFixed(2));
}

function round4(value) {
  return Number(Number(value).toFixed(4));
}

function normalizeCurrencyCode(code, fieldName = 'currency') {
  if (typeof code !== 'string' || !/^[A-Za-z]{3}$/.test(code.trim())) {
    throw new Error(`${fieldName} must be a 3-letter ISO currency code (e.g. GEL, USD, EUR).`);
  }
  return code.trim().toUpperCase();
}

function normalizeCurrencies(currencies) {
  if (!Array.isArray(currencies) || currencies.length === 0) {
    return [...DEFAULT_FX_CURRENCIES];
  }
  const seen = new Set();
  const result = [];
  for (const raw of currencies) {
    const code = normalizeCurrencyCode(raw, 'currencies[]');
    if (!seen.has(code)) {
      seen.add(code);
      result.push(code);
    }
  }
  return result;
}

/**
 * Fill requested currencies the live API did not return (e.g. the TBC test environment
 * returns an empty commercial list) with demo values, tagging every row with its source.
 * Mode is 'live' when everything came from TBC, 'partial' when mixed, 'demo' when nothing did.
 */
function mergeWithDemo(liveRows, demoRows) {
  const liveByCcy = new Map(
    liveRows
      .filter((row) => row.currency && Object.entries(row).every(([k, v]) => k === 'currency' || Number.isFinite(v)))
      .map((row) => [row.currency, row]),
  );
  const requested = demoRows.map((row) => row.currency);
  const merged = demoRows.map((row) =>
    liveByCcy.has(row.currency) ? { ...liveByCcy.get(row.currency), source: 'live' } : { ...row, source: 'demo' },
  );
  for (const [ccy, row] of liveByCcy) {
    if (!requested.includes(ccy)) merged.push({ ...row, source: 'live' });
  }
  const liveCount = merged.filter((row) => row.source === 'live').length;
  const mode = liveCount === 0 ? 'demo' : merged.every((row) => row.source === 'live') ? 'live' : 'partial';
  return { rows: merged, mode };
}

function validateAmount(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('amount must be a positive finite number.');
  }
  return num;
}

export function resolveFxMode({
  mode = process.env.TBC_FX_MODE || process.env.TBC_MODE,
  apiKey = process.env.TBC_FX_API_KEY || process.env.TBC_CLIENT_ID,
} = {}) {
  const normalized = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
  if (normalized === 'demo') return 'demo';
  if (isPlaceholderCredential(apiKey)) return 'demo';
  return 'live';
}

function buildDemoCommercialRates(currencies) {
  const commercialRatesList = currencies
    .filter((code) => code !== 'GEL')
    .map((code) => {
      const preset = DEMO_COMMERCIAL_RATES[code];
      if (preset) return { ...preset };
      return { currency: code, buy: 1.0, sell: 1.02 };
    });

  return {
    base: 'GEL',
    commercialRatesList,
  };
}

function buildDemoOfficialRates(currencies) {
  return currencies
    .filter((code) => code !== 'GEL')
    .map((code) => ({
      currency: code,
      value: DEMO_OFFICIAL_RATES[code] ?? 1.0,
    }));
}

function demoConvertCommercial({ amount, from, to }) {
  if (from === to) {
    return { amount, from, to, value: round2(amount) };
  }

  let gelAmount;
  if (from === 'GEL') {
    gelAmount = amount;
  } else {
    const rate = DEMO_COMMERCIAL_RATES[from];
    if (!rate) throw new Error(`Unsupported demo currency: ${from}`);
    gelAmount = amount * rate.buy;
  }

  let converted;
  if (to === 'GEL') {
    converted = gelAmount;
  } else {
    const rate = DEMO_COMMERCIAL_RATES[to];
    if (!rate) throw new Error(`Unsupported demo currency: ${to}`);
    converted = gelAmount / rate.sell;
  }

  return { amount, from, to, value: round2(converted) };
}

function demoConvertOfficial({ amount, from, to }) {
  if (from === to) {
    return { amount, from, to, value: round2(amount) };
  }

  let gelAmount;
  if (from === 'GEL') {
    gelAmount = amount;
  } else {
    const rate = DEMO_OFFICIAL_RATES[from];
    if (!rate) throw new Error(`Unsupported demo currency: ${from}`);
    gelAmount = amount * rate;
  }

  let converted;
  if (to === 'GEL') {
    converted = gelAmount;
  } else {
    const rate = DEMO_OFFICIAL_RATES[to];
    if (!rate) throw new Error(`Unsupported demo currency: ${to}`);
    converted = gelAmount / rate;
  }

  return { amount, from, to, value: round2(converted) };
}

/**
 * Normalize TBC commercial response into `{ base, commercialRatesList: [{ currency, buy, sell }] }`.
 */
function normalizeCommercialResponse(raw, currencies) {
  if (raw && Array.isArray(raw.commercialRatesList)) {
    return {
      base: raw.base || 'GEL',
      commercialRatesList: raw.commercialRatesList.map((item) => ({
        currency: String(item.currency || '').toUpperCase(),
        buy: Number(item.buy),
        sell: Number(item.sell),
      })),
    };
  }
  return buildDemoCommercialRates(currencies);
}

/**
 * Normalize TBC NBG official response into `[{ currency, value }]`.
 */
function normalizeOfficialResponse(raw, currencies) {
  if (Array.isArray(raw)) {
    return raw.map((item) => ({
      currency: String(item.currency || '').toUpperCase(),
      value: Number(item.value),
    }));
  }
  if (raw && Array.isArray(raw.currencies)) {
    return raw.currencies.map((item) => ({
      currency: String(item.currency || '').toUpperCase(),
      value: Number(item.value),
    }));
  }
  return buildDemoOfficialRates(currencies);
}

export function computeSpreadSummary(commercialData, officialData) {
  const commercialList = commercialData?.commercialRatesList || [];
  const officialByCcy = new Map(
    (Array.isArray(officialData) ? officialData : []).map((item) => [
      String(item.currency || '').toUpperCase(),
      Number(item.value),
    ]),
  );

  return commercialList.map((item) => {
    const currency = item.currency;
    const buy = Number(item.buy);
    const sell = Number(item.sell);
    const spread = round4(sell - buy);
    const spreadPct = buy > 0 ? round2(((sell - buy) / buy) * 100) : 0;
    const official = officialByCcy.has(currency) ? officialByCcy.get(currency) : null;
    const buyVsOfficial = official !== null ? round4(buy - official) : null;
    const sellVsOfficial = official !== null ? round4(sell - official) : null;

    return {
      currency,
      buy,
      sell,
      spread,
      spreadPct,
      official,
      buyVsOfficial,
      sellVsOfficial,
    };
  });
}

/**
 * Compute consolidated GEL net worth (current & available balances across GEL/USD/EUR)
 * using TBC Commercial Buy rates (liquidation value) and NBG Official rates (accounting value).
 */
export function computeConsolidatedGel(balances = {}, commercialData, officialData) {
  const commercialBuyByCcy = new Map([['GEL', 1]]);
  for (const item of commercialData?.commercialRatesList || []) {
    if (item?.currency && Number.isFinite(Number(item.buy))) {
      commercialBuyByCcy.set(String(item.currency).toUpperCase(), Number(item.buy));
    }
  }

  const officialByCcy = new Map([['GEL', 1]]);
  for (const item of Array.isArray(officialData) ? officialData : []) {
    if (item?.currency && Number.isFinite(Number(item.value))) {
      officialByCcy.set(String(item.currency).toUpperCase(), Number(item.value));
    }
  }

  const byCommercialBuy = { currentBalance: 0, availableBalance: 0, breakdown: {} };
  const byOfficialRate = { currentBalance: 0, availableBalance: 0, breakdown: {} };

  for (const [ccyKey, bal] of Object.entries(balances)) {
    if (!bal || typeof bal !== 'object') continue;
    const ccy = String(bal.currency || ccyKey).toUpperCase();
    const cur = Number(bal.currentBalance) || 0;
    const avail = Number(bal.availableBalance) || 0;

    const buyRate = commercialBuyByCcy.get(ccy) ?? 1;
    const nbgRate = officialByCcy.get(ccy) ?? buyRate;

    const curBuyGel = round2(cur * buyRate);
    const availBuyGel = round2(avail * buyRate);
    byCommercialBuy.currentBalance = round2(byCommercialBuy.currentBalance + curBuyGel);
    byCommercialBuy.availableBalance = round2(byCommercialBuy.availableBalance + availBuyGel);
    byCommercialBuy.breakdown[ccy] = {
      rate: buyRate,
      currentGel: curBuyGel,
      availableGel: availBuyGel,
    };

    const curNbgGel = round2(cur * nbgRate);
    const availNbgGel = round2(avail * nbgRate);
    byOfficialRate.currentBalance = round2(byOfficialRate.currentBalance + curNbgGel);
    byOfficialRate.availableBalance = round2(byOfficialRate.availableBalance + availNbgGel);
    byOfficialRate.breakdown[ccy] = {
      rate: nbgRate,
      currentGel: curNbgGel,
      availableGel: availNbgGel,
    };
  }

  return {
    currency: 'GEL',
    byCommercialBuy,
    byOfficialRate,
  };
}

export class TbcFxService {
  #baseUrl;
  #fallbackBaseUrl;
  #apiKey;
  #mode;
  #ttlMs;
  #fetchImpl;
  #now;
  #cache = new Map();

  constructor({
    baseUrl = process.env.TBC_FX_BASE_URL || process.env.TBC_BASE_URL || DEFAULT_TBC_BASE_URL,
    fallbackBaseUrl = process.env.TBC_FX_FALLBACK_BASE_URL || null,
    apiKey = process.env.TBC_FX_API_KEY || process.env.TBC_CLIENT_ID,
    mode = process.env.TBC_FX_MODE || process.env.TBC_MODE,
    ttlMs = DEFAULT_FX_CACHE_TTL_MS,
    fetchImpl = globalThis.fetch,
    now = () => Date.now(),
  } = {}) {
    this.#baseUrl = String(baseUrl || DEFAULT_TBC_BASE_URL).replace(/\/+$/, '');
    this.#fallbackBaseUrl = fallbackBaseUrl
      ? String(fallbackBaseUrl).replace(/\/+$/, '')
      : null;
    this.#apiKey = apiKey;
    this.#mode = resolveFxMode({ mode, apiKey });
    this.#ttlMs = Math.max(0, Number(ttlMs) || 0);
    this.#fetchImpl = fetchImpl;
    this.#now = now;
  }

  get mode() {
    return this.#mode;
  }

  getMode() {
    return this.#mode;
  }

  get baseUrl() {
    return this.#baseUrl;
  }

  clearCache() {
    this.#cache.clear();
  }

  async getCommercialRates({ currencies = DEFAULT_FX_CURRENCIES } = {}) {
    const normalized = normalizeCurrencies(currencies);
    const cacheKey = `commercial:${normalized.join(',')}`;
    const cached = this.#getCached(cacheKey);
    if (cached) return cached;

    if (this.#mode === 'demo') {
      const result = { mode: 'demo', data: buildDemoCommercialRates(normalized) };
      this.#setCached(cacheKey, result);
      return result;
    }

    const query = { currency: normalized.join(',') };
    const live = await this.#tryFetchJson('/v1/exchange-rates/commercial', query);
    let result;
    if (live.ok) {
      const liveData = normalizeCommercialResponse(live.data, normalized);
      const demo = buildDemoCommercialRates(normalized);
      const { rows, mode } = mergeWithDemo(liveData.commercialRatesList, demo.commercialRatesList);
      if (mode !== 'live') this.#warnPartial('commercial', rows);
      result = { mode, data: { base: liveData.base, commercialRatesList: rows } };
    } else {
      result = { mode: 'demo', data: buildDemoCommercialRates(normalized) };
    }

    this.#setCached(cacheKey, result);
    return result;
  }

  async getOfficialRates({ currencies = DEFAULT_FX_CURRENCIES, date } = {}) {
    const normalized = normalizeCurrencies(currencies);
    const cleanDate = typeof date === 'string' && date.trim() ? date.trim() : undefined;
    const cacheKey = `nbg:${normalized.join(',')}:${cleanDate || 'latest'}`;
    const cached = this.#getCached(cacheKey);
    if (cached) return cached;

    if (this.#mode === 'demo') {
      const result = { mode: 'demo', data: buildDemoOfficialRates(normalized) };
      this.#setCached(cacheKey, result);
      return result;
    }

    const query = { currency: normalized.join(',') };
    if (cleanDate) query.date = cleanDate;

    const live = await this.#tryFetchJson('/v1/exchange-rates/nbg', query);
    let result;
    if (live.ok) {
      const liveRows = normalizeOfficialResponse(live.data, normalized).filter((r) =>
        normalized.includes(r.currency) && Number.isFinite(r.value) && r.value > 0,
      );
      // The /nbg list sometimes omits requested currencies; /nbg/convert still has them (latest rates only).
      if (!cleanDate) {
        const missing = normalized.filter((ccy) => ccy !== 'GEL' && !liveRows.some((r) => r.currency === ccy));
        const converted = await Promise.all(
          missing.map(async (ccy) => {
            const res = await this.#tryFetchJson('/v1/exchange-rates/nbg/convert', { amount: 1, from: ccy, to: 'GEL' });
            const value = Number(res.ok ? res.data?.value : NaN);
            return Number.isFinite(value) && value > 0 ? { currency: ccy, value } : null;
          }),
        );
        liveRows.push(...converted.filter(Boolean));
      }
      const { rows, mode } = mergeWithDemo(liveRows, buildDemoOfficialRates(normalized));
      if (mode !== 'live') this.#warnPartial('nbg', rows);
      result = { mode, data: rows };
    } else {
      result = { mode: 'demo', data: buildDemoOfficialRates(normalized) };
    }

    this.#setCached(cacheKey, result);
    return result;
  }

  async convertCommercial({ amount, from, to } = {}) {
    const validAmount = validateAmount(amount);
    const fromCode = normalizeCurrencyCode(from, 'from');
    const toCode = normalizeCurrencyCode(to, 'to');
    const cacheKey = `convert:commercial:${validAmount}:${fromCode}:${toCode}`;
    const cached = this.#getCached(cacheKey);
    if (cached) return cached;

    if (this.#mode === 'demo') {
      const result = {
        mode: 'demo',
        data: demoConvertCommercial({ amount: validAmount, from: fromCode, to: toCode }),
      };
      this.#setCached(cacheKey, result);
      return result;
    }

    const live = await this.#tryFetchJson('/v1/exchange-rates/commercial/convert', {
      amount: validAmount,
      from: fromCode,
      to: toCode,
    });

    const result = live.ok && live.data && typeof live.data.value === 'number'
      ? {
          mode: 'live',
          data: {
            amount: Number(live.data.amount ?? validAmount),
            from: String(live.data.from || fromCode).toUpperCase(),
            to: String(live.data.to || toCode).toUpperCase(),
            value: Number(live.data.value),
          },
        }
      : {
          mode: 'demo',
          data: demoConvertCommercial({ amount: validAmount, from: fromCode, to: toCode }),
        };

    this.#setCached(cacheKey, result);
    return result;
  }

  async convertOfficial({ amount, from, to } = {}) {
    const validAmount = validateAmount(amount);
    const fromCode = normalizeCurrencyCode(from, 'from');
    const toCode = normalizeCurrencyCode(to, 'to');
    const cacheKey = `convert:nbg:${validAmount}:${fromCode}:${toCode}`;
    const cached = this.#getCached(cacheKey);
    if (cached) return cached;

    if (this.#mode === 'demo') {
      const result = {
        mode: 'demo',
        data: demoConvertOfficial({ amount: validAmount, from: fromCode, to: toCode }),
      };
      this.#setCached(cacheKey, result);
      return result;
    }

    const live = await this.#tryFetchJson('/v1/exchange-rates/nbg/convert', {
      amount: validAmount,
      from: fromCode,
      to: toCode,
    });

    const result = live.ok && live.data && typeof live.data.value === 'number'
      ? {
          mode: 'live',
          data: {
            amount: Number(live.data.amount ?? validAmount),
            from: String(live.data.from || fromCode).toUpperCase(),
            to: String(live.data.to || toCode).toUpperCase(),
            value: Number(live.data.value),
          },
        }
      : {
          mode: 'demo',
          data: demoConvertOfficial({ amount: validAmount, from: fromCode, to: toCode }),
        };

    this.#setCached(cacheKey, result);
    return result;
  }

  #getCached(key) {
    if (this.#ttlMs <= 0) return null;
    const entry = this.#cache.get(key);
    if (!entry) return null;
    if (this.#now() >= entry.expiresAtMs) {
      this.#cache.delete(key);
      return null;
    }
    return structuredClone(entry.value);
  }

  #setCached(key, value) {
    if (this.#ttlMs <= 0) return;
    this.#cache.set(key, {
      value: structuredClone(value),
      expiresAtMs: this.#now() + this.#ttlMs,
    });
  }

  #warnPartial(endpoint, rows) {
    const missing = rows.filter((row) => row.source === 'demo').map((row) => row.currency);
    const key = `${endpoint}:${missing.join(',')}`;
    if (TbcFxService.warnedPartial.has(key)) return;
    TbcFxService.warnedPartial.add(key);
    console.warn(`[FinPilot] TBC Exchange Rates /${endpoint} returned no rates for ${missing.join(', ')}; using demo values for them.`);
  }

  async #tryFetchJson(path, query) {
    const bases = [this.#baseUrl];
    if (this.#fallbackBaseUrl && this.#fallbackBaseUrl !== this.#baseUrl) {
      bases.push(this.#fallbackBaseUrl);
    }

    const failures = [];
    for (const base of bases) {
      try {
        const url = new URL(`${base}${path}`);
        if (query && typeof query === 'object') {
          for (const [k, v] of Object.entries(query)) {
            if (v !== undefined && v !== null && v !== '') {
              url.searchParams.set(k, String(v));
            }
          }
        }

        const res = await this.#fetchImpl(url.toString(), {
          method: 'GET',
          headers: {
            apikey: this.#apiKey,
            Accept: 'application/json',
          },
        });

        if (!res.ok) {
          failures.push(`${base} → HTTP ${res.status}`);
          continue;
        }
        const text = await res.text();
        if (!text) continue;
        return { ok: true, data: JSON.parse(text) };
      } catch (err) {
        // Network error or invalid JSON — try next base or fall back to demo
        failures.push(`${base} → ${err?.message || err}`);
      }
    }

    // Warn once per process so a silent demo fallback is visible (e.g. 401 = API key not subscribed to Exchange Rates).
    if (!TbcFxService.warnedFallback && failures.length) {
      TbcFxService.warnedFallback = true;
      console.warn(
        `[FinPilot] TBC Exchange Rates API unavailable (${failures.join('; ')}); using demo FX rates. Set TBC_FX_API_KEY to a key subscribed to the Exchange Rates API.`,
      );
    }
    return { ok: false, data: null };
  }
}

TbcFxService.warnedFallback = false;
TbcFxService.warnedPartial = new Set();

/** Overall FX mode for a commercial + official pair: live, partial or demo. */
export function combineFxModes(...modes) {
  if (modes.every((m) => m === 'live')) return 'live';
  if (modes.some((m) => m === 'live' || m === 'partial')) return 'partial';
  return 'demo';
}

export function createTbcFxService(options = {}) {
  return new TbcFxService(options);
}
