import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_TBC_BASE_URL,
  TbcApiError,
  createTbcClient,
  resolveTbcMode,
} from '../src/integrations/tbc/client.mjs';

test('resolveTbcMode selects demo when TBC_MODE=demo or credentials are missing/placeholder', () => {
  assert.equal(resolveTbcMode({ mode: 'demo', clientId: 'real-id', clientSecret: 'real-secret' }), 'demo');
  assert.equal(resolveTbcMode({ mode: 'DEMO', clientId: 'real-id', clientSecret: 'real-secret' }), 'demo');
  assert.equal(resolveTbcMode({ mode: '', clientId: '', clientSecret: '' }), 'demo');
  assert.equal(
    resolveTbcMode({
      mode: '',
      clientId: 'your_test_client_id_here',
      clientSecret: 'real-secret',
    }),
    'demo',
  );
  assert.equal(
    resolveTbcMode({
      mode: '',
      clientId: 'real-id',
      clientSecret: 'your_test_client_secret_here',
    }),
    'demo',
  );
  assert.equal(
    resolveTbcMode({
      mode: '',
      clientId: 'real-id',
      clientSecret: 'real-secret',
    }),
    'live',
  );
});

test('TbcClient caches OAuth token and refreshes automatically before expiry', async () => {
  let currentTimeMs = 1_000_000;
  let tokenCalls = 0;

  const mockFetch = async (url, options) => {
    tokenCalls += 1;
    assert.equal(url, `${DEFAULT_TBC_BASE_URL}/oauth/token`);
    assert.equal(options.method, 'POST');
    const expectedBasic = Buffer.from('cid:csecret').toString('base64');
    assert.equal(options.headers.Authorization, `Basic ${expectedBasic}`);
    assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded');
    assert.equal(options.body.get('grant_type'), 'client_credentials');
    assert.equal(options.body.get('scope'), 'bab_accounts bab_transfers');

    return new Response(
      JSON.stringify({
        access_token: `token-${tokenCalls}`,
        token_type: 'Bearer',
        expires_in: 120,
        scope: 'bab_accounts bab_transfers',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const client = createTbcClient({
    clientId: 'cid',
    clientSecret: 'csecret',
    mode: '',
    refreshBufferSeconds: 30,
    fetchImpl: mockFetch,
    now: () => currentTimeMs,
  });

  assert.equal(client.mode, 'live');
  assert.equal(client.isLive(), true);

  const first = await client.getValidAccessToken();
  assert.equal(first.access_token, 'token-1');
  assert.equal(tokenCalls, 1);

  // Still valid 60s later (120s - 30s buffer = 90s valid window)
  currentTimeMs += 60_000;
  const cached = await client.getValidAccessToken();
  assert.equal(cached.access_token, 'token-1');
  assert.equal(tokenCalls, 1);

  // Within 30s refresh buffer (at +95s) -> triggers refresh
  currentTimeMs += 35_000;
  const refreshed = await client.getValidAccessToken();
  assert.equal(refreshed.access_token, 'token-2');
  assert.equal(tokenCalls, 2);
});

test('TbcClient retries once with a refreshed token on 401 Unauthorized', async () => {
  let tokenCounter = 0;
  let apiAttempts = 0;

  const mockFetch = async (url, options) => {
    if (url.endsWith('/oauth/token')) {
      tokenCounter += 1;
      return new Response(
        JSON.stringify({
          access_token: `tok-${tokenCounter}`,
          token_type: 'Bearer',
          expires_in: 3600,
        }),
        { status: 200 },
      );
    }

    apiAttempts += 1;
    if (apiAttempts === 1) {
      assert.equal(options.headers.Authorization, 'Bearer tok-1');
      return new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 });
    }

    assert.equal(options.headers.Authorization, 'Bearer tok-2');
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const client = createTbcClient({
    clientId: 'cid',
    clientSecret: 'csecret',
    mode: '',
    fetchImpl: mockFetch,
  });

  const result = await client.request('/bab/v1/accounts/GE48TB7873440574631292/balances/GEL');
  assert.deepEqual(result, { ok: true });
  assert.equal(tokenCounter, 2);
  assert.equal(apiAttempts, 2);
});

test('TbcClient in demo mode returns demo token and rejects direct raw HTTP requests', async () => {
  const client = createTbcClient({ mode: 'demo' });
  assert.equal(client.mode, 'demo');
  assert.equal(client.isDemo(), true);

  const token = await client.getValidAccessToken();
  assert.equal(token.access_token, 'demo-access-token');

  await assert.rejects(() => client.request('/bab/v1/accounts/statements'), TbcApiError);
});
