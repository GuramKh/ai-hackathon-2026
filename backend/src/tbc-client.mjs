/**
 * Minimal zero-dependency TBC BIS Sandbox OAuth 2.0 client (Node 24+).
 * Usage:
 *   1. Copy .env.example to .env and set TBC_CLIENT_ID / TBC_CLIENT_SECRET
 *   2. Run: cd backend && npm run test:tbc-auth
 */

const BASE_URL = process.env.TBC_BASE_URL || 'https://test-api.tbcbank.ge';
const CLIENT_ID = process.env.TBC_CLIENT_ID;
const CLIENT_SECRET = process.env.TBC_CLIENT_SECRET;
const SCOPES = process.env.TBC_SCOPES || 'bab_accounts bab_transfers';

export async function getAccessToken({
  baseUrl = BASE_URL,
  clientId = CLIENT_ID,
  clientSecret = CLIENT_SECRET,
  scopes = SCOPES,
} = {}) {
  if (!clientId || !clientSecret || clientId === 'your_test_client_id_here') {
    throw new Error('Set TBC_CLIENT_ID and TBC_CLIENT_SECRET in .env first.');
  }

  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    scope: scopes,
  });

  const res = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`TBC OAuth failed (${res.status}): ${text}`);
  }
  return JSON.parse(text);
}

export async function tbcFetch(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`TBC API ${method} ${path} failed (${res.status}): ${text}`);
  }
  return text ? JSON.parse(text) : null;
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
