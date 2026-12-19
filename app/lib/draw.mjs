// The draw engine. Pure functions, no AWS, no I/O: easy to test.
//
// An assignment is a plain object { giverId: receiverId }.
// An exclusion is a pair [a, b] meaning a and b must not draw each other
// (couples, siblings, flatmates who already know what the other wants).

export class DrawError extends Error {
  constructor(code, message, detail = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

// Each exclusion keeps two people apart both ways, unless its third item is
// true: then only the first may not give to the second (last year's pairs).
export function buildBlocked(exclusions = []) {
  const blocked = new Set();
  for (const [a, b, oneWay] of exclusions) {
    blocked.add(`${a}>${b}`);
    if (!oneWay) blocked.add(`${b}>${a}`);
  }
  return blocked;
}

export function canGive(giver, receiver, blocked) {
  return giver !== receiver && !blocked.has(`${giver}>${receiver}`);
}

export function shuffle(list, rng = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Draw names for everyone in `ids`, respecting `exclusions`.
 *
 * 1. First try to put everyone in ONE loop (A→B→C→…→A). A single loop means
 *    no two people simply swap gifts, which makes the exchange feel fairer.
 * 2. If the rules make a single loop hard to find, fall back to any valid
 *    assignment using bipartite matching (Kuhn's algorithm). Matching is
 *    guaranteed to find an answer whenever one exists.
 * 3. If no valid assignment exists at all, name the people who are boxed in
 *    (a group whose allowed recipients are fewer than the group itself), so
 *    the organizer knows which rule to remove.
 */
export function draw(ids, exclusions = [], rng = Math.random) {
  if (ids.length < 3) {
    throw new DrawError('NEED_THREE', 'Add at least 3 people before drawing names.');
  }
  const blocked = buildBlocked(exclusions);

  const loop = findSingleLoop(ids, blocked, rng);
  if (loop) return { assignments: loopToAssignments(loop), shape: 'single-loop' };

  const matched = findMatching(ids, blocked, rng);
  if (matched.assignments) return { assignments: matched.assignments, shape: 'mixed' };

  throw new DrawError('IMPOSSIBLE', 'These rules leave no valid draw.', matched.boxedIn);
}

function loopToAssignments(loop) {
  const out = {};
  loop.forEach((giver, i) => {
    out[giver] = loop[(i + 1) % loop.length];
  });
  return out;
}

// Randomised depth-first search for a Hamiltonian cycle, visiting the
// most constrained person first (Warnsdorff's rule). Bounded by a step
// budget and a time limit so a nasty rule set can never hang the Lambda;
// if it gives up, the matching fallback still finds a valid draw.
function findSingleLoop(ids, blocked, rng, budget = 20000, timeLimitMs = 250) {
  const order = shuffle(ids, rng);
  const n = order.length;
  // Most rules work both ways, but last year's pairs only block one
  // direction, so keep who each person may give to and who may give to them.
  const gives = order.map((g) => order.flatMap((r, j) => (canGive(g, r, blocked) ? [j] : [])));
  const getsFrom = order.map((r) => order.flatMap((g, i) => (canGive(g, r, blocked) ? [i] : [])));
  const closesLoop = new Set(getsFrom[0]); // who may give back to the start
  const used = new Uint8Array(n);
  const free = gives.map((list) => list.length); // unused people each could give to, kept up to date
  const take = (v) => {
    used[v] = 1;
    for (const u of getsFrom[v]) free[u]--;
  };
  const release = (v) => {
    used[v] = 0;
    for (const u of getsFrom[v]) free[u]++;
  };

  const path = [0];
  take(0);
  const deadline = Date.now() + timeLimitMs;
  let steps = 0;

  const dfs = () => {
    if (++steps > budget) return false;
    if (steps % 64 === 0 && Date.now() > deadline) {
      steps = budget + 1;
      return false;
    }
    const current = path[path.length - 1];
    if (path.length === n) return closesLoop.has(current);

    const options = gives[current].filter((v) => !used[v]);
    options.sort((a, b) => free[a] - free[b]); // stable: ties keep the shuffled order

    for (const next of options) {
      take(next);
      path.push(next);
      if (dfs()) return true;
      release(next);
      path.pop();
      if (steps > budget) return false;
    }
    return false;
  };

  return dfs() ? path.map((i) => order[i]) : null;
}

// Kuhn's augmenting-path algorithm: givers on one side, receivers on the
// other, an edge wherever giving is allowed. A perfect matching is a valid
// draw. If one giver can't be matched, the search itself proves why: every
// receiver it reached is already taken, so the givers it passed through
// share fewer allowed recipients than there are of them (Hall's theorem).
function findMatching(ids, blocked, rng) {
  const giverOf = new Map(); // receiver -> giver
  const options = new Map(ids.map((g) => [g, shuffle(ids.filter((r) => canGive(g, r, blocked)), rng)]));

  const tryAssign = (giver, seen) => {
    for (const receiver of options.get(giver)) {
      if (seen.has(receiver)) continue;
      seen.add(receiver);
      if (!giverOf.has(receiver) || tryAssign(giverOf.get(receiver), seen)) {
        giverOf.set(receiver, giver);
        return true;
      }
    }
    return false;
  };

  for (const giver of shuffle(ids, rng)) {
    const seen = new Set();
    if (!tryAssign(giver, seen)) {
      const reachable = [...seen];
      return {
        boxedIn: {
          stuck: [giver, ...reachable.map((r) => giverOf.get(r))],
          options: reachable,
        },
      };
    }
  }
  const assignments = {};
  for (const [receiver, giver] of giverOf) assignments[giver] = receiver;
  return { assignments };
}

/** Every giver whose current receiver is no longer allowed. */
export function violations(assignments, exclusions) {
  const blocked = buildBlocked(exclusions);
  return Object.keys(assignments).filter((g) => !canGive(g, assignments[g], blocked));
}

function changedGivers(before, after) {
  return Object.keys(after).filter((g) => before[g] !== after[g]);
}

/**
 * Someone drops out after the draw. Change as few assignments as possible,
 * so nobody else learns anything and most people keep the gift they planned.
 *
 *   handoff: the dropout's Santa takes over the dropout's recipient (1 change)
 *   swap:    if that is not allowed, swap with one other Santa (2 changes)
 *   redraw:  only if nothing local works
 *   reset:   fewer than 3 people left, so the draw is cancelled
 */
export function removePerson(assignments, gone, exclusions = [], rng = Math.random) {
  const before = { ...assignments };
  const next = { ...assignments };
  const recipient = next[gone];
  const santa = Object.keys(next).find((g) => next[g] === gone);
  delete next[gone];

  const remaining = Object.keys(next);
  if (remaining.length < 3) {
    return { assignments: {}, changed: [], method: 'reset' };
  }

  const blocked = buildBlocked(exclusions);
  if (santa && recipient && canGive(santa, recipient, blocked)) {
    next[santa] = recipient;
    return { assignments: next, changed: [santa], method: 'handoff' };
  }

  if (santa && recipient) {
    for (const other of shuffle(remaining.filter((p) => p !== santa), rng)) {
      const theirs = next[other];
      if (canGive(santa, theirs, blocked) && canGive(other, recipient, blocked)) {
        next[santa] = theirs;
        next[other] = recipient;
        return { assignments: next, changed: [santa, other], method: 'swap' };
      }
    }
  }

  const fresh = draw(remaining, exclusions, rng).assignments;
  return { assignments: fresh, changed: changedGivers(before, fresh), method: 'redraw' };
}

/**
 * Someone joins after the draw. Splice them into the loop between one Santa
 * and that Santa's recipient: X→Y becomes X→New→Y. Only X's draw changes.
 */
export function addPerson(assignments, newcomer, exclusions = [], rng = Math.random) {
  const before = { ...assignments };
  const blocked = buildBlocked(exclusions);
  for (const giver of shuffle(Object.keys(assignments), rng)) {
    const receiver = assignments[giver];
    if (canGive(giver, newcomer, blocked) && canGive(newcomer, receiver, blocked)) {
      const next = { ...assignments, [giver]: newcomer, [newcomer]: receiver };
      return { assignments: next, changed: [giver], method: 'splice' };
    }
  }
  const fresh = draw([...Object.keys(assignments), newcomer], exclusions, rng).assignments;
  return {
    assignments: fresh,
    changed: changedGivers(before, fresh).filter((g) => g !== newcomer),
    method: 'redraw',
  };
}

/**
 * A new rule is added after the draw. Fix only the Santas who break it,
 * each by swapping recipients with one other Santa.
 */
export function repairAfterRule(assignments, exclusions = [], rng = Math.random) {
  const before = { ...assignments };
  const next = { ...assignments };
  const blocked = buildBlocked(exclusions);
  const broken = violations(next, exclusions);
  if (broken.length === 0) return { assignments: next, changed: [], method: 'none' };

  for (const giver of broken) {
    if (canGive(giver, next[giver], blocked)) continue; // fixed by an earlier swap
    let fixed = false;
    for (const other of shuffle(Object.keys(next).filter((p) => p !== giver), rng)) {
      const mine = next[giver];
      const theirs = next[other];
      if (canGive(giver, theirs, blocked) && canGive(other, mine, blocked)) {
        next[giver] = theirs;
        next[other] = mine;
        fixed = true;
        break;
      }
    }
    if (!fixed) {
      const fresh = draw(Object.keys(next), exclusions, rng).assignments;
      return { assignments: fresh, changed: changedGivers(before, fresh), method: 'redraw' };
    }
  }
  return { assignments: next, changed: changedGivers(before, next), method: 'swap' };
}

/** True if `assignments` is a valid draw over exactly `ids`. */
export function isValid(assignments, ids, exclusions = []) {
  const blocked = buildBlocked(exclusions);
  const givers = Object.keys(assignments);
  const receivers = Object.values(assignments);
  if (givers.length !== ids.length) return false;
  const idSet = new Set(ids);
  if (!givers.every((g) => idSet.has(g))) return false;
  if (new Set(receivers).size !== receivers.length) return false;
  if (!receivers.every((r) => idSet.has(r))) return false;
  return givers.every((g) => canGive(g, assignments[g], blocked));
}
