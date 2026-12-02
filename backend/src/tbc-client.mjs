/**
 * Zero-dependency TBC Business Integration Services (BIS) OAuth 2.0 & HTTP client (Node 24+).
 * Supports automatic token caching/refresh and seamless `live` vs `demo` mode switching.
 *
 * CLI auth check usage:
 *   1. Copy .env.example to .env and set TBC_CLIENT_ID / TBC_CLIENT_SECRET
 *   2. Run: cd backend && npm run test:tbc-auth
 */

export const DEFAULT_TBC_BASE_URL = 'https://test-api.tbcbank.ge';
export const DEFAULT_TBC_SCOPES = 'bab_accounts bab_transfers';
export const DEFAULT_REFRESH_BUFFER_SECONDS = 30;

const PLACEHOLDER_VALUES = new Set([
  'your_test_client_id_here',
  'your_test_client_secret_here',
]);

export class TbcApiError extends Error {
  constructor(message, { status = 500, body = null, path = null, method = null } = {}) {
    super(message);
    this.name = 'TbcApiError';
    this.status = status;
    this.body = body;
    this.path = path;
    this.method = method;
  }
}

export function isPlaceholderCredential(value) {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  return trimmed.length === 0 || PLACEHOLDER_VALUES.has(trimmed);
}

/**
 * Resolve active TBC mode (`live` or `demo`).
 * - Forces `demo` when `TBC_MODE=demo`.
 * - Falls back to `demo` when clientId or clientSecret is missing or a placeholder.
 * - Uses `live` otherwise.
 */
export function resolveTbcMode({
  mode = process.env.TBC_MODE,
  clientId = process.env.TBC_CLIENT_ID,
  clientSecret = process.env.TBC_CLIENT_SECRET,
} = {}) {
  const normalizedMode = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
  if (normalizedMode === 'demo') {
    return 'demo';
  }
  if (isPlaceholderCredential(clientId) || isPlaceholderCredential(clientSecret)) {
    return 'demo';
  }
  return 'live';
}

export async function getAccessToken({
  baseUrl = process.env.TBC_BASE_URL || DEFAULT_TBC_BASE_URL,
  clientId = process.env.TBC_CLIENT_ID,
  clientSecret = process.env.TBC_CLIENT_SECRET,
  scopes = process.env.TBC_SCOPES || DEFAULT_TBC_SCOPES,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (isPlaceholderCredential(clientId) || isPlaceholderCredential(clientSecret)) {
    throw new Error('Set TBC_CLIENT_ID and TBC_CLIENT_SECRET in .env first.');
  }

  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    scope: scopes,
  });

  const res = await fetchImpl(`${normalizedBaseUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  const text = await res.text();
  if (!res.ok) {
    throw new TbcApiError(`TBC OAuth failed (${res.status}): ${text}`, {
      status: res.status,
      body: tryParseJson(text),
      path: '/oauth/token',
      method: 'POST',
    });
  }

  return JSON.parse(text);
}

export async function tbcFetch(
  path,
  {
    baseUrl = process.env.TBC_BASE_URL || DEFAULT_TBC_BASE_URL,
    token,
    method = 'GET',
    body,
    query,
    headers = {},
    fetchImpl = globalThis.fetch,
  } = {},
) {
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  const url = buildUrl(normalizedBaseUrl, path, query);

  const requestHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    ...headers,
  };
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  const res = await fetchImpl(url, {
    method,
    headers: requestHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  const parsed = tryParseJson(text);

  if (!res.ok) {
    throw new TbcApiError(`TBC API ${method} ${path} failed (${res.status}): ${text}`, {
      status: res.status,
      body: parsed,
      path,
      method,
    });
  }

  return parsed;
}

export class TbcClient {
  #baseUrl;
  #clientId;
  #clientSecret;
  #scopes;
  #mode;
  #refreshBufferMs;
  #fetchImpl;
  #now;
  #tokenCache = new Map();
  #inFlightTokens = new Map();

  constructor({
    baseUrl = process.env.TBC_BASE_URL || DEFAULT_TBC_BASE_URL,
    clientId = process.env.TBC_CLIENT_ID,
    clientSecret = process.env.TBC_CLIENT_SECRET,
    scopes = process.env.TBC_SCOPES || DEFAULT_TBC_SCOPES,
    mode = process.env.TBC_MODE,
    refreshBufferSeconds = DEFAULT_REFRESH_BUFFER_SECONDS,
    fetchImpl = globalThis.fetch,
    now = () => Date.now(),
  } = {}) {
    this.#baseUrl = baseUrl.replace(/\/+$/, '');
    this.#clientId = clientId;
    this.#clientSecret = clientSecret;
    this.#scopes = scopes;
    this.#mode = resolveTbcMode({ mode, clientId, clientSecret });
    this.#refreshBufferMs = Math.max(0, Number(refreshBufferSeconds) || 0) * 1000;
    this.#fetchImpl = fetchImpl;
    this.#now = now;
  }

  get mode() {
    return this.#mode;
  }

  get baseUrl() {
    return this.#baseUrl;
  }

  get scopes() {
    return this.#scopes;
  }

  isDemo() {
    return this.#mode === 'demo';
  }

  isLive() {
    return this.#mode === 'live';
  }

  clearTokenCache() {
    this.#tokenCache.clear();
    this.#inFlightTokens.clear();
  }

  async getValidAccessToken({ scopes = this.#scopes, forceRefresh = false } = {}) {
    if (this.#mode === 'demo') {
      return {
        access_token: 'demo-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: scopes,
      };
    }

    const cacheKey = scopes;
    const cached = this.#tokenCache.get(cacheKey);
    const currentTime = this.#now();

    if (!forceRefresh && cached && currentTime < cached.expiresAtMs - this.#refreshBufferMs) {
      return cached.tokenData;
    }

    if (!forceRefresh && this.#inFlightTokens.has(cacheKey)) {
      return this.#inFlightTokens.get(cacheKey);
    }

    const fetchPromise = (async () => {
      const tokenData = await getAccessToken({
        baseUrl: this.#baseUrl,
        clientId: this.#clientId,
        clientSecret: this.#clientSecret,
        scopes,
        fetchImpl: this.#fetchImpl,
      });

      const expiresInSeconds = Number(tokenData.expires_in) || 0;
      const expiresAtMs = this.#now() + expiresInSeconds * 1000;
      this.#tokenCache.set(cacheKey, { tokenData, expiresAtMs });
      return tokenData;
    })();

    this.#inFlightTokens.set(cacheKey, fetchPromise);
    try {
      return await fetchPromise;
    } finally {
      this.#inFlightTokens.delete(cacheKey);
    }
  }

  async request(path, { method = 'GET', body, query, scopes = this.#scopes, headers } = {}) {
    if (this.#mode === 'demo') {
      throw new TbcApiError('TbcClient.request() cannot be called directly in demo mode; use TbcBisService.', {
        status: 400,
        path,
        method,
      });
    }

    const tokenData = await this.getValidAccessToken({ scopes });
    try {
      return await tbcFetch(path, {
        baseUrl: this.#baseUrl,
        token: tokenData.access_token,
        method,
        body,
        query,
        headers,
        fetchImpl: this.#fetchImpl,
      });
    } catch (err) {
      // Retry once with a fresh token on 401 Unauthorized
      if (err instanceof TbcApiError && err.status === 401) {
        const refreshed = await this.getValidAccessToken({ scopes, forceRefresh: true });
        return await tbcFetch(path, {
          baseUrl: this.#baseUrl,
          token: refreshed.access_token,
          method,
          body,
          query,
          headers,
          fetchImpl: this.#fetchImpl,
        });
      }
      throw err;
    }
  }
}

export function createTbcClient(options = {}) {
  return new TbcClient(options);
}

function buildUrl(baseUrl, path, query) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${baseUrl}${normalizedPath}`);
  if (query && typeof query === 'object') {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

function tryParseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const tokenData = await getAccessToken();
    console.log('TBC Sandbox OAuth succeeded:', {
      token_type: tokenData.token_type,
      expires_in: tokenData.expires_in,
      scope: tokenData.scope,
    });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

