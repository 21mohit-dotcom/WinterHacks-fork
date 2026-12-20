import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../app/lib/api.mjs';
import { createMemoryStore } from '../app/lib/store-memory.mjs';

// Always 30 days ahead, so the suite keeps passing after this Christmas.
const SWAP_DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

function setup() {
  const store = createMemoryStore();
  // Each reading is a millisecond later, as real requests are. With the real
  // clock, a test can open an envelope and change the draw in the same instant.
  let clock = Date.now();
  const api = createApi(store, { now: () => ++clock });
  const call = async (method, path, { token, body, query } = {}) => {
    const res = await api({
      method,
      path,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      query: query || {},
      rawBody: body ? JSON.stringify(body) : '',
    });
    return res;
  };
  return { store, call };
}

async function groupWith(call, names, cities = {}) {
  const created = await call('POST', '/api/groups', {
    body: { name: 'Hostel B wing', organizerName: 'Asha', exchangeDate: SWAP_DAY, budget: 500 },
  });
  assert.equal(created.status, 201);
  const { groupId, joinCode, adminToken } = created.body;
  const tokens = {};
  for (const name of names) {
    const res = await call('POST', `/api/groups/${groupId}/join`, {
      body: { code: joinCode, name, city: cities[name] || 'Delhi', wishlist: `${name} likes books` },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    tokens[name] = res.body.token;
  }
  return { groupId, joinCode, adminToken, tokens };
}

test('full flow: create, join, draw, everyone sees exactly one recipient', async () => {
  const { call } = setup();
  const names = ['Asha', 'Kabir', 'Meera', 'Rohan', 'Zoya'];
  const { adminToken, tokens } = await groupWith(call, names);

  const before = await call('GET', '/api/me', { token: tokens.Asha });
  assert.equal(before.body.draw, null);
  assert.equal(before.body.group.peopleCount, 5);

  const drawn = await call('POST', '/api/admin/draw', { token: adminToken });
  assert.equal(drawn.status, 200);

  const recipients = [];
  for (const name of names) {
    const me = await call('GET', '/api/me', { token: tokens[name] });
    assert.equal(me.status, 200);
    assert.notEqual(me.body.draw.recipient.name, name);
    recipients.push(me.body.draw.recipient.name);
  }
  assert.equal(new Set(recipients).size, names.length);
});

test('the organizer view never contains the draw', async () => {
  const { call } = setup();
  const { adminToken } = await groupWith(call, ['A', 'B', 'C', 'D']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  const admin = await call('GET', '/api/admin', { token: adminToken });
  assert.equal(admin.status, 200);
  const json = JSON.stringify(admin.body);
  assert.ok(!json.includes('assignments'));
  assert.ok(!json.includes('recipient'));
  assert.ok(!json.includes('tokenHash'));
  assert.ok(!json.includes('adminHash'));
  assert.equal(admin.body.group.status, 'drawn');
});

test('wishlists and delivery notes reach only your Santa', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['A', 'B', 'C', 'D']);
  await call('PUT', '/api/me', { token: tokens.A, body: { notes: 'Flat 4B, Koramangala' } });
  await call('POST', '/api/admin/draw', { token: adminToken });
  let seenBy = 0;
  for (const name of ['B', 'C', 'D']) {
    const me = await call('GET', '/api/me', { token: tokens[name] });
    if (me.body.draw.recipient.name === 'A') {
      assert.equal(me.body.draw.recipient.notes, 'Flat 4B, Koramangala');
      seenBy++;
    } else {
      assert.ok(!JSON.stringify(me.body).includes('Koramangala'));
    }
  }
  assert.equal(seenBy, 1);
});

test('rules are respected and impossible rules are refused with names', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['A', 'B', 'C', 'D']);
  const admin = await call('GET', '/api/admin', { token: adminToken });
  const id = Object.fromEntries(admin.body.people.map((p) => [p.name, p.id]));
  const rule = (a, b) => call('POST', '/api/admin/rules', { token: adminToken, body: { a: id[a], b: id[b] } });

  assert.equal((await rule('A', 'B')).status, 200);
  assert.equal((await rule('A', 'C')).status, 200);
  // A may now only draw D. Blocking A-D too would leave A with nobody.
  const bad = await rule('A', 'D');
  assert.equal(bad.status, 422);
  assert.deepEqual(bad.body.stuck, ['A']);
  assert.match(bad.body.error, /A would have nobody they're allowed to draw/);

  await call('POST', '/api/admin/draw', { token: adminToken });
  const aDraw = await call('GET', '/api/me', { token: tokens.A });
  assert.equal(aDraw.body.draw.recipient.name, 'D');
});

test('with three people any rule is refused, with a clear reason', async () => {
  const { call } = setup();
  const { adminToken } = await groupWith(call, ['A', 'B', 'C']);
  const admin = await call('GET', '/api/admin', { token: adminToken });
  const [a, b] = admin.body.people.map((p) => p.id);
  const res = await call('POST', '/api/admin/rules', { token: adminToken, body: { a, b } });
  assert.equal(res.status, 422);
  assert.match(res.body.error, /With only 3 people/);
});

test('names the whole boxed-in group, not just single people', async () => {
  const { call } = setup();
  const { adminToken } = await groupWith(call, ['A', 'B', 'C', 'D', 'E']);
  const admin = await call('GET', '/api/admin', { token: adminToken });
  const id = Object.fromEntries(admin.body.people.map((p) => [p.name, p.id]));
  const rule = (a, b) => call('POST', '/api/admin/rules', { token: adminToken, body: { a: id[a], b: id[b] } });
  assert.equal((await rule('A', 'B')).status, 200);
  assert.equal((await rule('A', 'C')).status, 200);
  // A, B and C would only be able to draw D and E: three people, two names.
  const bad = await rule('B', 'C');
  assert.equal(bad.status, 422);
  assert.deepEqual([...bad.body.stuck].sort(), ['A', 'B', 'C']);
  assert.deepEqual([...bad.body.options].sort(), ['D', 'E']);
  assert.match(bad.body.error, /could only draw/);
});

test('a dropout after the draw changes as few people as possible', async () => {
  const { call } = setup();
  const names = ['A', 'B', 'C', 'D', 'E', 'F'];
  const { adminToken, tokens } = await groupWith(call, names);
  await call('POST', '/api/admin/draw', { token: adminToken });

  const draws = {};
  for (const n of names) {
    draws[n] = (await call('GET', '/api/me', { token: tokens[n] })).body.draw.recipient.name;
    await call('POST', '/api/me/opened', { token: tokens[n] });
  }

  const admin = await call('GET', '/api/admin', { token: adminToken });
  const dId = admin.body.people.find((p) => p.name === 'D').id;
  const removed = await call('POST', `/api/admin/people/${dId}/remove`, { token: adminToken });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.method, 'repaired'); // never "handoff" vs "swap"

  const gone = await call('GET', '/api/me', { token: tokens.D });
  assert.equal(gone.status, 410);

  let changed = 0;
  const recipients = [];
  for (const n of names.filter((x) => x !== 'D')) {
    const me = (await call('GET', '/api/me', { token: tokens[n] })).body;
    recipients.push(me.draw.recipient.name);
    assert.notEqual(me.draw.recipient.name, 'D');
    if (me.draw.recipient.name !== draws[n]) {
      changed++;
      assert.equal(me.draw.updated, true);
    } else {
      assert.equal(me.draw.updated, false);
    }
  }
  assert.equal(new Set(recipients).size, 5);
  assert.ok(changed >= 1 && changed <= 2);
});

test('someone joining after the draw is spliced in', async () => {
  const { call } = setup();
  const { groupId, joinCode, adminToken, tokens } = await groupWith(call, ['A', 'B', 'C']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  const late = await call('POST', `/api/groups/${groupId}/join`, { body: { code: joinCode, name: 'Late Larry' } });
  assert.equal(late.status, 201);
  const me = await call('GET', '/api/me', { token: late.body.token });
  assert.ok(me.body.draw.recipient);
  const recipients = [me.body.draw.recipient.name];
  for (const n of ['A', 'B', 'C']) recipients.push((await call('GET', '/api/me', { token: tokens[n] })).body.draw.recipient.name);
  assert.equal(new Set(recipients).size, 4);
  assert.ok(recipients.includes('Late Larry'));
});

test('bad links and inputs get clear errors', async () => {
  const { call } = setup();
  const { groupId, adminToken, tokens } = await groupWith(call, ['A', 'B', 'C']);

  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('GET', '/api/me', { token: adminToken })).status, 401);
  assert.equal((await call('GET', '/api/admin', { token: tokens.A })).status, 401);
  const tampered = tokens.A.slice(0, -2) + (tokens.A.endsWith('aa') ? 'bb' : 'aa');
  assert.equal((await call('GET', '/api/me', { token: tampered })).status, 401);

  const wrongCode = await call('POST', `/api/groups/${groupId}/join`, { body: { code: 'nope', name: 'X' } });
  assert.equal(wrongCode.status, 404);

  const noName = await call('POST', '/api/groups', { body: { name: '', organizerName: 'A', exchangeDate: SWAP_DAY, budget: 1 } });
  assert.equal(noName.status, 400);
  assert.equal(noName.body.error, 'Give your group a name.');

  const noBudget = await call('POST', '/api/groups', {
    body: { name: 'G', organizerName: 'A', exchangeDate: SWAP_DAY, budget: null },
  });
  assert.equal(noBudget.status, 400);

  const pastDay = await call('POST', '/api/groups', {
    body: { name: 'G', organizerName: 'A', exchangeDate: '2020-12-25', budget: 500 },
  });
  assert.equal(pastDay.status, 400);
  assert.equal(pastDay.body.error, 'Pick a swap day that is today or later.');

  const tooFew = await groupWith(call, ['X', 'Y']);
  const drawTwo = await call('POST', '/api/admin/draw', { token: tooFew.adminToken });
  assert.equal(drawTwo.status, 400);
});

test('the organizer cannot probe the draw by adding rules', async () => {
  const { call } = setup();
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const { adminToken, tokens } = await groupWith(call, names);
  await call('POST', '/api/admin/draw', { token: adminToken });

  const drew = {};
  for (const n of names) drew[n] = (await call('GET', '/api/me', { token: tokens[n] })).body.draw.recipient.name;
  const admin = await call('GET', '/api/admin', { token: adminToken });
  const id = Object.fromEntries(admin.body.people.map((p) => [p.name, p.id]));

  // One rule that breaks the current draw, one that doesn't.
  const breaking = ['A', drew.A];
  const harmless = names
    .flatMap((x) => names.map((y) => [x, y]))
    .find(([x, y]) => x < y && drew[x] !== y && drew[y] !== x && !breaking.includes(x) && !breaking.includes(y));

  const r1 = await call('POST', '/api/admin/rules', { token: adminToken, body: { a: id[breaking[0]], b: id[breaking[1]] } });
  const r2 = await call('POST', '/api/admin/rules', { token: adminToken, body: { a: id[harmless[0]], b: id[harmless[1]] } });
  assert.equal(r1.status, 200);
  assert.deepEqual(r1.body, r2.body);

  // And the broken pair really was fixed for the person who drew it.
  const aNow = (await call('GET', '/api/me', { token: tokens.A })).body.draw.recipient.name;
  assert.notEqual(aNow, breaking[1]);
});

test('a late wishlist save cannot bring back someone who was removed', async () => {
  const { store, call } = setup();
  const { groupId, adminToken, tokens } = await groupWith(call, ['A', 'B', 'C', 'D']);
  const admin = await call('GET', '/api/admin', { token: adminToken });
  const dId = admin.body.people.find((p) => p.name === 'D').id;
  await call('POST', `/api/admin/people/${dId}/remove`, { token: adminToken });

  // The save that raced the removal hits the store's "still active" check.
  await assert.rejects(store.updateParticipant(groupId, dId, { wishlist: 'socks' }), (e) => e.code === 'GONE');
  assert.equal((await call('PUT', '/api/me', { token: tokens.D, body: { wishlist: 'socks' } })).status, 410);
  const after = await call('GET', '/api/admin', { token: adminToken });
  assert.ok(!after.body.people.some((p) => p.name === 'D'));
});

test('duplicate names are refused', async () => {
  const { call } = setup();
  const { groupId, joinCode } = await groupWith(call, ['Riya', 'B', 'C']);
  const dup = await call('POST', `/api/groups/${groupId}/join`, { body: { code: joinCode, name: 'riya' } });
  assert.equal(dup.status, 409);
});

test('the Lambda handler serves the app and the API', async () => {
  delete process.env.TABLE_NAME;
  delete process.env.LOCAL_DB_FILE;
  const { handler } = await import('../app/handler.mjs');
  const page = await handler({ rawPath: '/', requestContext: { http: { method: 'GET' } } });
  assert.equal(page.statusCode, 200);
  assert.ok(Buffer.from(page.body, 'base64').toString().includes('<!DOCTYPE html>'));
  assert.ok(page.headers['content-security-policy']);

  const created = await handler({
    rawPath: '/api/groups',
    requestContext: { http: { method: 'POST' } },
    headers: {},
    body: JSON.stringify({ name: 'G', organizerName: 'O', exchangeDate: SWAP_DAY, budget: 300 }),
  });
  assert.equal(created.statusCode, 201);
  assert.ok(JSON.parse(created.body).adminToken);

  const missing = await handler({ rawPath: '/../template.yaml', requestContext: { http: { method: 'GET' } } });
  assert.equal(missing.statusCode, 404);
});

// ---- Anonymous questions -------------------------------------------------------

// Who each person drew, read the way the app does: from their own pages.
async function drawMap(call, tokens) {
  const map = {};
  for (const [name, token] of Object.entries(tokens)) {
    map[name] = (await call('GET', '/api/me', { token })).body.draw.recipient.name;
  }
  return map;
}

test('a Santa can ask the person they drew, who sees "your Santa" and can reply', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['Asha', 'Kabir', 'Meera', 'Rohan']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  const drew = await drawMap(call, tokens);
  const giftee = drew.Asha;

  const asked = await call('POST', '/api/me/messages', {
    token: tokens.Asha,
    body: { to: 'recipient', text: 'What size do you wear?' },
  });
  assert.equal(asked.status, 201, JSON.stringify(asked.body));

  const theirs = await call('GET', '/api/me', { token: tokens[giftee] });
  assert.deepEqual(
    theirs.body.chat.withSanta.map(({ mine, text }) => ({ mine, text })),
    [{ mine: false, text: 'What size do you wear?' }],
  );
  // Nothing in the giftee's view says who asked.
  assert.ok(!JSON.stringify(theirs.body.chat).includes('Asha'));

  const replied = await call('POST', '/api/me/messages', { token: tokens[giftee], body: { to: 'santa', text: 'Medium!' } });
  assert.equal(replied.status, 201);
  const mine = await call('GET', '/api/me', { token: tokens.Asha });
  assert.deepEqual(
    mine.body.chat.withRecipient.map(({ mine: m, text }) => ({ mine: m, text })),
    [
      { mine: true, text: 'What size do you wear?' },
      { mine: false, text: 'Medium!' },
    ],
  );

  // Everyone else sees none of it.
  for (const name of Object.keys(tokens).filter((n) => n !== 'Asha' && n !== giftee)) {
    const other = await call('GET', '/api/me', { token: tokens[name] });
    assert.ok(!JSON.stringify(other.body).includes('What size'));
  }
});

test('the organizer can never read the questions', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['A', 'B', 'C', 'D']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  await call('POST', '/api/me/messages', { token: tokens.A, body: { to: 'recipient', text: 'Secret question here' } });
  const admin = await call('GET', '/api/admin', { token: adminToken });
  assert.ok(!JSON.stringify(admin.body).includes('Secret question'));
});

test('questions need a draw, some text and a valid target', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['A', 'B', 'C']);
  const early = await call('POST', '/api/me/messages', { token: tokens.A, body: { to: 'recipient', text: 'Hi' } });
  assert.equal(early.status, 409);
  await call('POST', '/api/admin/draw', { token: adminToken });
  const empty = await call('POST', '/api/me/messages', { token: tokens.A, body: { to: 'recipient', text: '   ' } });
  assert.equal(empty.status, 400);
  const nowhere = await call('POST', '/api/me/messages', { token: tokens.A, body: { to: 'organizer', text: 'Hi' } });
  assert.equal(nowhere.status, 400);
  const long = await call('POST', '/api/me/messages', { token: tokens.A, body: { to: 'santa', text: 'x'.repeat(501) } });
  assert.equal(long.status, 400);
  const noToken = await call('POST', '/api/me/messages', { body: { to: 'santa', text: 'Hi' } });
  assert.equal(noToken.status, 401);
});

test('a changed draw starts a fresh conversation', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['A', 'B', 'C', 'D', 'E']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  await call('POST', '/api/me/messages', { token: tokens.A, body: { to: 'recipient', text: 'Old question' } });
  const before = (await call('GET', '/api/me', { token: tokens.A })).body;
  assert.equal(before.chat.withRecipient.length, 1);

  // Redraw until A's recipient changes, then the old thread is gone from A's page.
  for (let i = 0; i < 30; i++) {
    await call('POST', '/api/admin/draw', { token: adminToken, body: { redraw: true } });
    const after = (await call('GET', '/api/me', { token: tokens.A })).body;
    if (after.draw.recipient.name !== before.draw.recipient.name) {
      assert.equal(after.chat.withRecipient.length, 0);
      return;
    }
  }
  assert.fail('redraw never changed the recipient');
});

// ---- Gift tracking ---------------------------------------------------------------

test('a Santa marks the gift sent, the person drawn sees it and marks it arrived', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['Asha', 'Kabir', 'Meera', 'Rohan']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  const drew = await drawMap(call, tokens);
  const giftee = drew.Asha;

  const fresh = await call('GET', '/api/me', { token: tokens[giftee] });
  assert.equal(fresh.body.incoming.sent, false);

  const sent = await call('PUT', '/api/me/gift', {
    token: tokens.Asha,
    body: { courier: 'Delhivery', tracking: 'DL123456' },
  });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));

  const theirs = (await call('GET', '/api/me', { token: tokens[giftee] })).body;
  assert.equal(theirs.incoming.sent, true);
  assert.equal(theirs.incoming.courier, 'Delhivery');
  assert.equal(theirs.incoming.tracking, 'DL123456');
  assert.ok(!JSON.stringify(theirs.incoming).includes('Asha'));

  const arrived = await call('PUT', '/api/me/arrived', { token: tokens[giftee], body: {} });
  assert.equal(arrived.status, 200);
  const mine = (await call('GET', '/api/me', { token: tokens.Asha })).body;
  assert.equal(mine.draw.gift.sent, true);
  assert.equal(mine.draw.gift.arrived, true);

  // Nobody else's page changes.
  for (const name of Object.keys(tokens).filter((n) => n !== 'Asha' && n !== giftee)) {
    const other = (await call('GET', '/api/me', { token: tokens[name] })).body;
    assert.equal(other.draw.gift.sent, false);
    assert.ok(!JSON.stringify(other).includes('DL123456'));
  }

  // Both can take it back.
  await call('PUT', '/api/me/arrived', { token: tokens[giftee], body: { arrived: false } });
  await call('PUT', '/api/me/gift', { token: tokens.Asha, body: { sent: false } });
  const undone = (await call('GET', '/api/me', { token: tokens[giftee] })).body;
  assert.equal(undone.incoming.sent, false);
  assert.equal(undone.incoming.arrived, false);
});

test('the organizer sees gift totals, never who sent', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['A', 'B', 'C', 'D']);
  const before = await call('GET', '/api/admin', { token: adminToken });
  assert.equal(before.body.group.gifts, null);

  await call('POST', '/api/admin/draw', { token: adminToken });
  await call('PUT', '/api/me/gift', { token: tokens.A, body: { tracking: 'SECRET-TRACK' } });
  await call('PUT', '/api/me/gift', { token: tokens.B, body: {} });
  await call('PUT', '/api/me/arrived', { token: tokens.C, body: {} });

  const admin = (await call('GET', '/api/admin', { token: adminToken })).body;
  assert.deepEqual(admin.group.gifts, { sent: 2, arrived: 1 });
  const json = JSON.stringify(admin);
  assert.ok(!json.includes('SECRET-TRACK'));
  assert.ok(!json.includes('"gift"'));
  for (const p of admin.people) assert.deepEqual(Object.keys(p).sort(), ['city', 'hasWishlist', 'id', 'name', 'opened']);
});

test('gift tracking needs a draw and checks its fields', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['A', 'B', 'C']);
  assert.equal((await call('PUT', '/api/me/gift', { token: tokens.A, body: {} })).status, 409);
  assert.equal((await call('PUT', '/api/me/arrived', { token: tokens.A, body: {} })).status, 409);
  await call('POST', '/api/admin/draw', { token: adminToken });
  const long = await call('PUT', '/api/me/gift', { token: tokens.A, body: { tracking: 'x'.repeat(61) } });
  assert.equal(long.status, 400);
  const wrongType = await call('PUT', '/api/me/gift', { token: tokens.A, body: { courier: 42 } });
  assert.equal(wrongType.status, 400);
});

test('a changed draw resets "sent" for the new pair', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['A', 'B', 'C', 'D', 'E']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  await call('PUT', '/api/me/gift', { token: tokens.A, body: {} });
  const first = (await call('GET', '/api/me', { token: tokens.A })).body;
  assert.equal(first.draw.gift.sent, true);
  for (let i = 0; i < 30; i++) {
    await call('POST', '/api/admin/draw', { token: adminToken, body: { redraw: true } });
    const after = (await call('GET', '/api/me', { token: tokens.A })).body;
    if (after.draw.recipient.name !== first.draw.recipient.name) {
      assert.equal(after.draw.gift.sent, false);
      return;
    }
  }
  assert.fail('redraw never changed the recipient');
});

// ---- Santa reveal ----------------------------------------------------------------

test('nothing about Santas is shown until the organizer reveals them', async () => {
  const { call } = setup();
  const { adminToken, tokens } = await groupWith(call, ['Asha', 'Kabir', 'Meera', 'Rohan']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  const before = (await call('GET', '/api/me', { token: tokens.Asha })).body;
  assert.equal(before.reveal, null);
  assert.equal(before.group.revealed, false);
  assert.equal((await call('GET', '/api/admin', { token: adminToken })).body.reveal, null);
});

test('after the reveal everyone sees their Santa and the whole loop', async () => {
  const { call } = setup();
  const names = ['Asha', 'Kabir', 'Meera', 'Rohan', 'Zoya'];
  const { adminToken, tokens } = await groupWith(call, names);
  assert.equal((await call('POST', '/api/admin/reveal', { token: adminToken })).status, 409);
  await call('POST', '/api/admin/draw', { token: adminToken });
  const drew = await drawMap(call, tokens);

  const revealed = await call('POST', '/api/admin/reveal', { token: adminToken });
  assert.equal(revealed.status, 200);
  // Revealing twice is harmless.
  assert.equal((await call('POST', '/api/admin/reveal', { token: adminToken })).status, 200);

  for (const name of names) {
    const me = (await call('GET', '/api/me', { token: tokens[name] })).body;
    assert.equal(me.group.revealed, true);
    const santa = names.find((n) => drew[n] === name);
    assert.equal(me.reveal.santa, santa);
    // Every loop, read in order, matches the draw.
    for (const loop of me.reveal.loops) {
      loop.forEach((giver, i) => assert.equal(drew[giver], loop[(i + 1) % loop.length]));
    }
    assert.deepEqual(me.reveal.loops.flat().sort(), [...names].sort());
  }
  const admin = (await call('GET', '/api/admin', { token: adminToken })).body;
  assert.deepEqual(admin.reveal.loops.flat().sort(), [...names].sort());
  assert.equal(admin.reveal.santa, null);
});

test('after the reveal the group is closed to changes', async () => {
  const { call } = setup();
  const { groupId, joinCode, adminToken, tokens } = await groupWith(call, ['A', 'B', 'C', 'D']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  await call('POST', '/api/admin/reveal', { token: adminToken });
  const admin = (await call('GET', '/api/admin', { token: adminToken })).body;
  const [a, b] = admin.people.map((p) => p.id);

  const blocked = [
    await call('POST', `/api/groups/${groupId}/join`, { body: { code: joinCode, name: 'Late' } }),
    await call('POST', '/api/admin/draw', { token: adminToken, body: { redraw: true } }),
    await call('POST', '/api/admin/rules', { token: adminToken, body: { a, b } }),
    await call('POST', '/api/admin/rules/delete', { token: adminToken, body: { a, b } }),
    await call('POST', `/api/admin/people/${a}/remove`, { token: adminToken }),
  ];
  for (const res of blocked) assert.equal(res.status, 409, JSON.stringify(res.body));

  // Thank-you notes and "it arrived" still work.
  const thanks = await call('POST', '/api/me/messages', { token: tokens.A, body: { to: 'santa', text: 'Thank you!' } });
  assert.equal(thanks.status, 201);
  assert.equal((await call('PUT', '/api/me/arrived', { token: tokens.A, body: {} })).status, 200);
});

test('a Santa gets gift ideas for the person they drew, with a limit', async () => {
  const seen = [];
  const ideas = async (input) => {
    seen.push(input);
    return { source: 'bedrock', ideas: [{ title: 'Chess clock', why: 'They play blitz.', price: '₹450' }] };
  };
  const store = createMemoryStore();
  const api = createApi(store, { ideas });
  const call = (method, path, body, token) =>
    api({ method, path, headers: token ? { authorization: `Bearer ${token}` } : {}, rawBody: body ? JSON.stringify(body) : '' });

  const made = await call('POST', '/api/groups', { name: 'Ideas', organizerName: 'Org', budget: 500, exchangeDate: SWAP_DAY });
  const { groupId, joinCode, adminToken } = made.body;
  const tokens = {};
  for (const [name, wishlist, notes] of [['Asha', 'chess things', 'Flat 4B, MG Road'], ['Kabir', 'coffee', ''], ['Meera', 'books', '']]) {
    const res = await call('POST', `/api/groups/${groupId}/join`, { code: joinCode, name, wishlist, notes, city: 'Delhi' });
    tokens[name] = res.body.token;
  }
  const early = await call('POST', '/api/me/ideas', {}, tokens.Asha);
  assert.equal(early.status, 409);

  await call('POST', '/api/admin/draw', {}, adminToken);
  const res = await call('POST', '/api/me/ideas', { hint: 'plays blitz' }, tokens.Kabir);
  assert.equal(res.status, 200);
  assert.equal(res.body.list[0].title, 'Chess clock');
  assert.equal(res.body.left, 7);

  // Only the wishlist, city, budget and hint are sent: no names, no notes.
  const sent = JSON.stringify(seen[0]);
  assert.ok(!/Asha|Kabir|Meera|MG Road/.test(sent));
  assert.equal(seen[0].hint, 'plays blitz');
  assert.equal(seen[0].budget, 500);

  const me = await call('GET', '/api/me', null, tokens.Kabir);
  assert.equal(me.body.draw.ideas.list.length, 1);

  for (let i = 0; i < 7; i++) await call('POST', '/api/me/ideas', {}, tokens.Kabir);
  const over = await call('POST', '/api/me/ideas', {}, tokens.Kabir);
  assert.equal(over.status, 429);
});

test('gift ideas are read safely from model output', async () => {
  const { parseIdeas, wishlistIdeas } = await import('../app/lib/ideas.mjs');
  const raw = 'Sure! {"ideas":[{"title":"Board game","why":"Fun","price":"₹400"},{"title":""}]} hope that helps';
  assert.deepEqual(parseIdeas(raw), [{ title: 'Board game', why: 'Fun', price: '₹400' }]);
  assert.deepEqual(parseIdeas('no json here'), []);
  const fallback = wishlistIdeas({ wishlist: '- Novels\n- https://x.test/item Scented candle', budget: 500, currency: 'INR' });
  assert.equal(fallback[0].title, 'Novels');
  assert.equal(fallback[1].title, 'Scented candle');
});

test('people guess their Santa, and the reveal says who got it right', async () => {
  const { store, call } = setup();
  const names = ['Asha', 'Kabir', 'Meera', 'Rohan'];
  const { groupId, adminToken, tokens } = await groupWith(call, names);

  const early = await call('PUT', '/api/me/guess', { token: tokens.Asha, body: { name: 'Kabir' } });
  assert.equal(early.status, 409);
  await call('POST', '/api/admin/draw', { token: adminToken });

  const self = await call('PUT', '/api/me/guess', { token: tokens.Asha, body: { name: 'asha' } });
  assert.equal(self.status, 400);
  const nobody = await call('PUT', '/api/me/guess', { token: tokens.Asha, body: { name: 'Zed' } });
  assert.equal(nobody.status, 404);

  // Find Asha's real Santa so one guess is right and one is wrong.
  const group = await store.getGroup(groupId);
  const people = await store.listParticipants(groupId);
  const idOf = (n) => people.find((p) => p.name === n).participantId;
  const nameOf = (id) => people.find((p) => p.participantId === id).name;
  const ashaSanta = nameOf(Object.keys(group.assignments).find((g) => group.assignments[g] === idOf('Asha')));
  const kabirSanta = nameOf(Object.keys(group.assignments).find((g) => group.assignments[g] === idOf('Kabir')));
  const wrongForKabir = names.find((n) => n !== 'Kabir' && n !== kabirSanta);

  assert.equal((await call('PUT', '/api/me/guess', { token: tokens.Asha, body: { name: ashaSanta } })).status, 200);
  assert.equal((await call('PUT', '/api/me/guess', { token: tokens.Kabir, body: { name: wrongForKabir } })).status, 200);

  const before = await call('GET', '/api/me', { token: tokens.Asha });
  assert.equal(before.body.guess, ashaSanta);
  assert.equal(before.body.reveal, null);

  await call('POST', '/api/admin/reveal', { token: adminToken });
  const asha = await call('GET', '/api/me', { token: tokens.Asha });
  assert.deepEqual(asha.body.reveal.guess, { name: ashaSanta, right: true });
  assert.deepEqual(asha.body.reveal.guesses, { made: 2, right: 1 });
  assert.deepEqual(asha.body.reveal.gifts, { sent: 0, arrived: 0 });
  const kabir = await call('GET', '/api/me', { token: tokens.Kabir });
  assert.equal(kabir.body.reveal.guess.right, false);
  const admin = await call('GET', '/api/admin', { token: adminToken });
  assert.deepEqual(admin.body.reveal.guesses, { made: 2, right: 1 });

  const late = await call('PUT', '/api/me/guess', { token: tokens.Meera, body: { name: 'Asha' } });
  assert.equal(late.status, 409);
});

test('wishlist ideas keep one line per item', async () => {
  const { createIdeas } = await import('../app/lib/ideas.mjs');
  const suggest = createIdeas({ modelId: '' });
  const res = await suggest({ wishlist: 'Sketchbook\nWatercolours', budget: 600, currency: 'INR' });
  assert.equal(res.source, 'wishlist');
  assert.deepEqual(res.ideas.slice(0, 2).map((i) => i.title), ['Sketchbook', 'Watercolours']);
});

test('next year: a new group where nobody draws the person they had', async () => {
  const { store, call } = setup();
  const names = ['Asha', 'Kabir', 'Meera', 'Rohan', 'Zoya'];
  const created = await call('POST', '/api/groups', {
    body: { name: 'Hostel B wing 2026', organizerName: 'Asha', exchangeDate: SWAP_DAY, budget: 500 },
  });
  const { groupId, joinCode, adminToken } = created.body;
  for (const name of names) {
    await call('POST', `/api/groups/${groupId}/join`, { body: { code: joinCode, name } });
  }
  const early = await call('POST', '/api/admin/next', { token: adminToken });
  assert.equal(early.status, 409);
  await call('POST', '/api/admin/draw', { token: adminToken });
  await call('POST', '/api/admin/reveal', { token: adminToken });

  const old = await store.getGroup(groupId);
  const oldPeople = await store.listParticipants(groupId);
  const nameOf = (id) => oldPeople.find((p) => p.participantId === id).name;
  const lastPairs = new Set(Object.entries(old.assignments).map(([g, r]) => `${nameOf(g)}>${nameOf(r)}`));

  const next = await call('POST', '/api/admin/next', { token: adminToken });
  assert.equal(next.status, 201);
  assert.equal(next.body.name, 'Hostel B wing 2027');
  const admin = await call('GET', '/api/admin', { token: next.body.adminToken });
  assert.equal(admin.body.group.lastYear, 5);
  assert.equal(admin.body.group.budget, 500);
  assert.equal(admin.body.group.exchangeDate.slice(0, 4), String(Number(SWAP_DAY.slice(0, 4)) + 1));

  // Everyone rejoins (one with different capitals); run many draws, never a repeat.
  for (const name of names) {
    await call('POST', `/api/groups/${next.body.groupId}/join`, {
      body: { code: next.body.joinCode, name: name === 'Kabir' ? 'kabir' : name },
    });
  }
  for (let i = 0; i < 25; i++) {
    const res = await call('POST', '/api/admin/draw', { token: next.body.adminToken, body: { redraw: true } });
    assert.equal(res.status, 200);
    assert.equal(res.body.repeats, false);
    const g = await store.getGroup(next.body.groupId);
    const people = await store.listParticipants(next.body.groupId);
    const nm = (id) => people.find((p) => p.participantId === id).name;
    for (const [giver, recipient] of Object.entries(g.assignments)) {
      const key = `${nm(giver)}>${nm(recipient)}`.replace('kabir', 'Kabir');
      assert.ok(!lastPairs.has(key), `repeat: ${key}`);
    }
  }
});

test('next year: with too few people, the draw still happens and says so', async () => {
  const { call } = setup();
  const { adminToken } = await groupWith(call, ['Asha', 'Kabir', 'Meera']);
  await call('POST', '/api/admin/draw', { token: adminToken });
  await call('POST', '/api/admin/reveal', { token: adminToken });
  const next = await call('POST', '/api/admin/next', { token: adminToken });
  for (const name of ['Asha', 'Kabir', 'Meera']) {
    await call('POST', `/api/groups/${next.body.groupId}/join`, { body: { code: next.body.joinCode, name } });
  }
  // Three people in one loop last year: the only other loop is the reverse, which is allowed.
  const res = await call('POST', '/api/admin/draw', { token: next.body.adminToken });
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.repeats, 'boolean');
});
