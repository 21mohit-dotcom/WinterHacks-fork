import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../app/lib/api.mjs';
import { createMemoryStore } from '../app/lib/store-memory.mjs';

const SWAP_DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

const caller = (api) => (method, path, { token, body } = {}) =>
  api({
    method,
    path,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    query: {},
    rawBody: body ? JSON.stringify(body) : '',
  });

test('sending idea requests at the same time does not beat the limit', async () => {
  let modelCalls = 0;
  const ideas = async () => {
    modelCalls++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { source: 'bedrock', ideas: [{ title: 'Chess set', why: '', price: '' }] };
  };
  const call = caller(createApi(createMemoryStore(), { ideas }));
  const { groupId, joinCode, adminToken } = (
    await call('POST', '/api/groups', {
      body: { name: 'Hostel', organizerName: 'Asha', budget: 500, exchangeDate: SWAP_DAY },
    })
  ).body;
  let token;
  for (const name of ['Asha', 'Kabir', 'Meera']) {
    token = (await call('POST', `/api/groups/${groupId}/join`, { body: { code: joinCode, name } })).body.token;
  }
  await call('POST', '/api/admin/draw', { token: adminToken });

  const results = await Promise.all(
    Array.from({ length: 20 }, () => call('POST', '/api/me/ideas', { token, body: {} })),
  );
  assert.equal(modelCalls, 8);
  assert.equal(results.filter((r) => r.status === 200).length, 8);
  assert.equal(results.filter((r) => r.status === 429).length, 12);
  assert.equal((await call('GET', '/api/me', { token })).body.draw.ideas.left, 0);
});
