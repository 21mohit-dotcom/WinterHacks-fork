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

// A drawn group of A to F in one loop (A gives to B, ... F gives to A) that
// remembers `lastYear`, given as pairs of names.
async function drawnGroup(lastYear, names = ['A', 'B', 'C', 'D', 'E', 'F']) {
  const store = createMemoryStore();
  const call = caller(createApi(store));
  const { groupId, joinCode, adminToken } = (
    await call('POST', '/api/groups', {
      body: { name: 'Hostel', organizerName: 'Asha', budget: 500, exchangeDate: SWAP_DAY },
    })
  ).body;
  const ids = {};
  const join = async (name) => {
    const res = await call('POST', `/api/groups/${groupId}/join`, { body: { code: joinCode, name } });
    assert.equal(res.status, 201);
    ids[name] = res.body.participantId;
  };
  for (const name of names) await join(name);

  const group = await store.getGroup(groupId);
  const assignments = Object.fromEntries(names.map((n, i) => [ids[n], ids[names[(i + 1) % names.length]]]));
  await store.commit({
    group: { ...group, status: 'drawn', assignments, lastYear: lastYear.map((p) => p.map((n) => n.toLowerCase())) },
    expectedVersion: group.version,
  });

  const pairs = async () => {
    const nameOf = Object.fromEntries(Object.entries(ids).map(([n, id]) => [id, n]));
    const now = (await store.getGroup(groupId)).assignments;
    return Object.fromEntries(Object.entries(now).map(([a, b]) => [nameOf[a], nameOf[b]]));
  };
  return { call, join, pairs, ids, adminToken };
}

test('a late joiner is not slotted into one of last year\'s pairs', async () => {
  for (let i = 0; i < 40; i++) {
    const { join, pairs } = await drawnGroup([['G', 'B'], ['C', 'G']]);
    await join('G');
    const now = await pairs();
    assert.notEqual(now.G, 'B');
    assert.notEqual(now.C, 'G');
  }
});

test('a dropout does not hand someone the person they had last year', async () => {
  for (let i = 0; i < 40; i++) {
    const { call, pairs, ids, adminToken } = await drawnGroup([['A', 'C']]);
    const res = await call('POST', `/api/admin/people/${ids.B}/remove`, { token: adminToken, body: {} });
    assert.equal(res.status, 200);
    assert.notEqual((await pairs()).A, 'C');
  }
});

test('a rule added after the draw does not bring back last year\'s pairs', async () => {
  for (let i = 0; i < 40; i++) {
    const { call, pairs, ids, adminToken } = await drawnGroup([['A', 'C'], ['A', 'D']]);
    const res = await call('POST', '/api/admin/rules', { token: adminToken, body: { a: ids.A, b: ids.B } });
    assert.equal(res.status, 200);
    assert.ok(!['B', 'C', 'D'].includes((await pairs()).A));
  }
});

test('when every small fix repeats a pair, few changes still win over a redraw', async () => {
  const { call, pairs, ids, adminToken } = await drawnGroup(
    [['A', 'C'], ['A', 'D']],
    ['A', 'B', 'C', 'D'],
  );
  const res = await call('POST', `/api/admin/people/${ids.B}/remove`, { token: adminToken, body: {} });
  assert.equal(res.status, 200);
  assert.deepEqual(await pairs(), { A: 'C', C: 'D', D: 'A' });
});
