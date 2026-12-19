import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  draw,
  removePerson,
  addPerson,
  repairAfterRule,
  isValid,
  violations,
  DrawError,
} from '../app/lib/draw.mjs';

// Small seeded RNG so failures are reproducible.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const people = (n) => Array.from({ length: n }, (_, i) => `p${i}`);

test('needs at least three people', () => {
  assert.throws(() => draw(people(2)), (e) => e instanceof DrawError && e.code === 'NEED_THREE');
});

test('every draw is valid and nobody draws themselves', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rng = seeded(seed);
    const ids = people(3 + (seed % 25));
    const { assignments } = draw(ids, [], rng);
    assert.ok(isValid(assignments, ids), `seed ${seed}`);
  }
});

test('with no rules the draw is a single loop', () => {
  const ids = people(12);
  const { assignments, shape } = draw(ids, [], seeded(7));
  assert.equal(shape, 'single-loop');
  let current = ids[0];
  const seen = new Set();
  do {
    seen.add(current);
    current = assignments[current];
  } while (current !== ids[0]);
  assert.equal(seen.size, ids.length);
});

test('respects couples and siblings rules', () => {
  const ids = people(8);
  const rules = [
    ['p0', 'p1'],
    ['p2', 'p3'],
    ['p4', 'p5'],
    ['p0', 'p2'],
  ];
  for (let seed = 1; seed <= 200; seed++) {
    const { assignments } = draw(ids, rules, seeded(seed));
    assert.ok(isValid(assignments, ids, rules), `seed ${seed}`);
  }
});

test('finds the only possible draw when rules are tight', () => {
  // a can only give to b, and d can only give to c.
  const ids = ['a', 'b', 'c', 'd'];
  const rules = [
    ['a', 'c'],
    ['a', 'd'],
    ['b', 'd'],
  ];
  const { assignments } = draw(ids, rules, seeded(3));
  assert.ok(isValid(assignments, ids, rules));
});

test('explains who is stuck when no draw exists', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const rules = [
    ['a', 'b'],
    ['a', 'c'],
    ['a', 'd'],
  ];
  assert.throws(
    () => draw(ids, rules, seeded(1)),
    (e) => e.code === 'IMPOSSIBLE' && e.detail.stuck.includes('a'),
  );
});

test('dropout: their Santa takes over their recipient, nobody else changes', () => {
  // Loop p0 -> p1 -> p2 -> p3 -> p4 -> p0. p2 drops out.
  const before = { p0: 'p1', p1: 'p2', p2: 'p3', p3: 'p4', p4: 'p0' };
  const { assignments, changed, method } = removePerson(before, 'p2', [], seeded(1));
  assert.equal(method, 'handoff');
  assert.deepEqual(changed, ['p1']);
  assert.equal(assignments.p1, 'p3');
  assert.ok(isValid(assignments, ['p0', 'p1', 'p3', 'p4']));
});

test('dropout from a swap pair repairs with one extra change', () => {
  // p0 <-> p1 swap, p2 -> p3 -> p4 -> p2. p1 drops: p0 would draw themselves.
  const before = { p0: 'p1', p1: 'p0', p2: 'p3', p3: 'p4', p4: 'p2' };
  const { assignments, changed, method } = removePerson(before, 'p1', [], seeded(1));
  assert.equal(method, 'swap');
  assert.equal(changed.length, 2);
  assert.ok(isValid(assignments, ['p0', 'p2', 'p3', 'p4']));
});

test('dropout respects rules when handing off', () => {
  // p1's Santa is p0, p1 was buying for p2, but p0 and p2 are a couple.
  const before = { p0: 'p1', p1: 'p2', p2: 'p3', p3: 'p4', p4: 'p0' };
  const rules = [['p0', 'p2']];
  const { assignments, method } = removePerson(before, 'p1', rules, seeded(5));
  assert.notEqual(method, 'handoff');
  assert.ok(isValid(assignments, ['p0', 'p2', 'p3', 'p4'], rules));
});

test('dropout leaving two people cancels the draw', () => {
  const { method, assignments } = removePerson({ a: 'b', b: 'c', c: 'a' }, 'c');
  assert.equal(method, 'reset');
  assert.deepEqual(assignments, {});
});

// Brute force: does ANY valid draw exist? Only for small groups.
function anyValidDraw(ids, rules) {
  const blocked = new Set(rules.flatMap(([a, b]) => [`${a}>${b}`, `${b}>${a}`]));
  const used = new Set();
  const place = (i) => {
    if (i === ids.length) return true;
    for (const r of ids) {
      if (used.has(r) || r === ids[i] || blocked.has(`${ids[i]}>${r}`)) continue;
      used.add(r);
      if (place(i + 1)) return true;
      used.delete(r);
    }
    return false;
  };
  return place(0);
}

test('random dropouts leave a valid draw whenever one exists', () => {
  let impossibleSeen = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const rng = seeded(seed);
    let ids = people(6 + (seed % 10));
    const rules = [['p0', 'p1'], ['p2', 'p3']];
    let { assignments } = draw(ids, rules, rng);
    while (ids.length > 3) {
      const gone = ids[Math.floor(rng() * ids.length)];
      ids = ids.filter((id) => id !== gone);
      const live = rules.filter(([a, b]) => ids.includes(a) && ids.includes(b));
      try {
        ({ assignments } = removePerson(assignments, gone, live, rng));
      } catch (err) {
        // Allowed only if the remaining group genuinely has no valid draw.
        assert.equal(err.code, 'IMPOSSIBLE');
        assert.equal(anyValidDraw(ids, live), false, `seed ${seed}: engine gave up on a solvable group`);
        impossibleSeen++;
        break;
      }
      assert.ok(isValid(assignments, ids, live), `seed ${seed}, ${ids.length} left`);
    }
  }
  assert.ok(impossibleSeen > 0, 'the test should exercise the impossible path at least once');
});

test('the draw finds an answer whenever one exists (exhaustive on small groups)', () => {
  const rng = seeded(99);
  for (let trial = 0; trial < 400; trial++) {
    const n = 3 + Math.floor(rng() * 5); // 3..7 people
    const ids = people(n);
    const rules = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) if (rng() < 0.3) rules.push([ids[i], ids[j]]);
    }
    const possible = anyValidDraw(ids, rules);
    if (possible) {
      assert.ok(isValid(draw(ids, rules, rng).assignments, ids, rules), `trial ${trial}`);
    } else {
      assert.throws(() => draw(ids, rules, rng), (e) => e.code === 'IMPOSSIBLE', `trial ${trial}`);
    }
  }
});

test('names the boxed-in group: three people who can only draw two names', () => {
  // a, b and c are all kept apart, so between them they can only draw d and e.
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const rules = [
    ['a', 'b'],
    ['a', 'c'],
    ['b', 'c'],
  ];
  for (let seed = 1; seed <= 30; seed++) {
    try {
      draw(ids, rules, seeded(seed));
      assert.fail('should be impossible');
    } catch (err) {
      assert.equal(err.code, 'IMPOSSIBLE');
      assert.deepEqual([...err.detail.stuck].sort(), ['a', 'b', 'c']);
      assert.deepEqual([...err.detail.options].sort(), ['d', 'e']);
    }
  }
});

test('a big group with many rules still draws quickly', () => {
  const ids = people(150);
  const rng = seeded(5);
  const rules = [];
  for (let i = 0; i < 150; i += 2) rules.push([ids[i], ids[i + 1]]); // 75 couples
  for (let k = 0; k < 300; k++) {
    const a = ids[Math.floor(rng() * 150)];
    const b = ids[Math.floor(rng() * 150)];
    if (a !== b) rules.push([a, b]);
  }
  const started = Date.now();
  const { assignments } = draw(ids, rules, rng);
  assert.ok(isValid(assignments, ids, rules));
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started}ms`);
});

test('late joiner is spliced in and only one Santa changes', () => {
  const before = { p0: 'p1', p1: 'p2', p2: 'p0' };
  const { assignments, changed, method } = addPerson(before, 'new', [], seeded(2));
  assert.equal(method, 'splice');
  assert.equal(changed.length, 1);
  assert.ok(isValid(assignments, ['p0', 'p1', 'p2', 'new']));
});

test('rule added after the draw only fixes the Santas who break it', () => {
  const ids = people(10);
  const { assignments } = draw(ids, [], seeded(11));
  const giver = 'p0';
  const rules = [[giver, assignments[giver]]];
  assert.deepEqual(violations(assignments, rules), [giver]);
  const fixed = repairAfterRule(assignments, rules, seeded(4));
  assert.ok(isValid(fixed.assignments, ids, rules));
  assert.ok(fixed.changed.length <= 2);
});

test('one-way rules: a giver never gets a blocked recipient, but the reverse is allowed', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const oneWay = ids.map((id, i) => [id, ids[(i + 1) % ids.length], true]);
  let reverseSeen = false;
  for (let i = 0; i < 300; i++) {
    const { assignments } = draw(ids, oneWay);
    for (const [g, r, ] of oneWay) assert.notEqual(assignments[g], r);
    if (ids.some((id, k) => assignments[ids[(k + 1) % ids.length]] === id)) reverseSeen = true;
  }
  assert.ok(reverseSeen, 'a one-way rule should not block the reverse direction');
});
