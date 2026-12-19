// Snow. It falls in front of the page and settles only where real snow could
// rest: on the tops of boxes, buttons and fields, along lines, on the level
// tops of letters (the bar of a T, the tip of a stem, the dot of an i, the
// crest of a big round letter, never their curves or slopes), along the wire
// of the string of lights, and along the bottom of the window. Sweeping the pointer (or a
// finger) through it pushes it aside; a click or tap knocks it loose, and it
// flies, falls and settles again. A soft light follows the pointer.
//
// Decoration only: the canvas is aria-hidden and takes no pointer events, so
// every click goes straight through to the page underneath. With "reduce
// motion" on, the snow is drawn once and stays still.

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

// Things with a flat top: [selector, deepest pile in px, inset from the ends].
const BOXES = [
  ['.panel, .callout, .draw-area .envelope, .problem', 16, 6],
  ['.steps li', 12, 0],
  ['.btn, .chip, .pill, .count', 5, 5],
  ['input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select', 5, 4],
  ['progress, .msg', 4, 4],
  // Lines between rows and sections.
  ['.label-fields > div, .chat-block, .gift-block + .gift-block, .people li + li, .rules li', 3, 0],
];
const TEXT_ROOTS = '#app, .topbar, .footer';
const TEXT_SKIP = 'script, style, textarea, select, option, svg, .visually-hidden, dialog, .postmark, .stamp';
const MAX_WORDS = 900;
// Only display-size words hold snow. On body text every letter's top sits at
// the same height, so snow there just smudges the words.
const TEXT_MIN = 20;

const CELL = 3; // width of one pile column on a box, in CSS pixels
const CELL_T = 2; // and on a word, where letters need the detail
const GROUND_MAX = 12; // low, so text scrolling past stays readable
const WIRE_MAX = 3.5; // a thin line of snow along the string of lights
const SLOPE = 2.4; // steepest step snow can rest on between neighbouring columns
const SLOPE_T = 1.4; // the same on a letter, where columns are narrower
const LEVEL = 0.5; // how far a letter's top may wander and still count as level
const FINE = 3; // letters are measured at 3x, so a gentle curve isn't mistaken for flat
const LIGHT_SURFACE = '.envelope'; // paper: snow there needs an edge to show
const LIGHT = 240; // radius of the pointer's light on the snow
const EMPTY = 1e6; // a column with nothing to land on (the gap between letters)
const BUCKET = 32; // landing checks only look at surfaces in the same 32px strip

const canvas = document.createElement('canvas');
canvas.className = 'snow';
canvas.setAttribute('aria-hidden', 'true');
const glow = document.createElement('div');
glow.className = 'glow';
glow.setAttribute('aria-hidden', 'true');
document.body.prepend(glow, canvas);
const ctx = canvas.getContext('2d');

const rand = (a, b) => a + Math.random() * (b - a);
let W = 0;
let H = 0;
let flakes = [];
let bits = []; // snow knocked loose: flies, falls, and settles again
let ground = new Float32Array(0);
let boxes = [];
let owners = []; // elements holding words, each with its words' letter tops
const piles = new Map(); // surface key -> { h: Float32Array, spill }
const pointer = { x: -1e4, y: -1e4, vx: 0, vy: 0, active: false, moved: false };

const routeKey = () => location.hash.split('/').slice(0, 2).join('/');

// ---- Piles -----------------------------------------------------------------

function seed(n, max) {
  const h = new Float32Array(n);
  const p1 = rand(0, 6.28);
  const p2 = rand(0, 6.28);
  for (let i = 0; i < n; i++) {
    const wave = Math.sin(i / 9 + p1) * 0.5 + Math.sin(i / 23 + p2) * 0.5;
    h[i] = Math.max(0, max * (0.28 + 0.14 * wave));
  }
  return h;
}

// A small mound on most ledges of a word, thinning out toward each end.
function seedLetters(runs, n, max) {
  const h = new Float32Array(n);
  for (const [a, b] of runs) {
    if (Math.random() < 0.2) continue;
    const fill = max * rand(0.35, 0.75);
    for (let i = a; i <= b; i++) h[i] = Math.min(fill, SLOPE_T * 0.7 * (Math.min(i - a, b - i) + 1));
  }
  return h;
}

function resample(old, n) {
  if (old.length === n) return old;
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = old[Math.min(old.length - 1, Math.floor((i / n) * old.length))] || 0;
  return h;
}

// ---- Finding surfaces --------------------------------------------------------

function collectBoxes() {
  const seen = new Map();
  boxes = [];
  for (const [selector, max, inset] of BOXES) {
    for (const el of document.querySelectorAll(selector)) {
      // Key piles by page and position, so a quiet refresh of the page keeps
      // the snow where it was.
      const base = `${routeKey()}|${el.tagName}.${el.className}`;
      const nth = (seen.get(base) || 0) + 1;
      seen.set(base, nth);
      boxes.push({
        el,
        key: `${base}|${nth}`,
        max,
        inset,
        isPanel: el.classList.contains('panel'),
        light: !!el.parentElement?.closest(LIGHT_SURFACE),
      });
    }
  }
}

// Where snow can rest on a word: its ledges. The word is drawn off-screen in
// the same font to find the top of the ink in each 2px column; a ledge is a
// stretch where that top stays level and is wide enough to hold snow. Every
// other column is left empty, so flakes fall past curves and slopes. Cached,
// so re-scanning a page is cheap.
const profiles = new Map();
const probe = document.createElement('canvas');
const pctx = probe.getContext('2d', { willReadFrequently: true });

function letterTops(word, font, spacing, width, height, size) {
  const key = `${font}|${spacing}|${Math.round(width)}|${Math.round(height)}|${word}`;
  if (profiles.has(key)) return profiles.get(key);
  const w = Math.ceil(width * FINE) + 2;
  const hgt = Math.ceil(height * FINE) + 2;
  if (probe.width < w) probe.width = w;
  if (probe.height < hgt) probe.height = hgt;
  pctx.setTransform(1, 0, 0, 1, 0, 0);
  pctx.clearRect(0, 0, probe.width, probe.height);
  pctx.setTransform(FINE, 0, 0, FINE, 0, 0);
  pctx.font = font;
  if ('letterSpacing' in pctx) pctx.letterSpacing = spacing;
  pctx.textBaseline = 'alphabetic';
  pctx.fillStyle = '#000';
  const m = pctx.measureText(word);
  pctx.fillText(word, 0, m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent);
  const data = pctx.getImageData(0, 0, w, hgt).data;

  const n = Math.max(1, Math.floor(width / CELL_T));
  const ink = new Float32Array(n);
  // Each column's top is the average across its width, and a column only
  // counts if ink covers most of it: the rounded edge of a stem or the side
  // of a curve isn't somewhere snow can sit.
  for (let i = 0; i < n; i++) {
    const xa = Math.floor(i * CELL_T * FINE);
    const xb = Math.min(w, Math.floor((i + 1) * CELL_T * FINE));
    let sum = 0;
    let hits = 0;
    for (let x = xa; x < xb; x++) {
      for (let y = 0; y < hgt; y++) {
        if (data[(y * w + x) * 4 + 3] > 110) {
          sum += y;
          hits++;
          break;
        }
      }
    }
    ink[i] = hits * 3 >= (xb - xa) * 2 ? sum / hits / FINE : EMPTY;
  }

  const base = new Float32Array(n).fill(EMPTY);
  const runs = [];
  const minCols = Math.ceil(Math.max(5, size * 0.12) / CELL_T);
  let depth = 0;
  for (let i = 0; i < n; ) {
    if (ink[i] >= EMPTY) {
      i++;
      continue;
    }
    let lo = ink[i];
    let hi = ink[i];
    let j = i + 1;
    while (j < n && ink[j] < EMPTY && Math.max(hi, ink[j]) - Math.min(lo, ink[j]) <= LEVEL) {
      lo = Math.min(lo, ink[j]);
      hi = Math.max(hi, ink[j]);
      j++;
    }
    if (j - i < minCols) {
      i++; // too narrow: try the next column as the start
      continue;
    }
    for (let k = i; k < j; k++) base[k] = ink[k];
    runs.push([i, j - 1]);
    depth = Math.max(depth, hi);
    i = j;
  }
  const profile = runs.length ? { base, runs, depth } : null;
  profiles.set(key, profile);
  return profile;
}

function visible(el) {
  return el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
}

function collectText() {
  const byElement = new Map();
  const counts = new Map();
  const route = routeKey();
  const range = document.createRange();
  let total = 0;
  for (const root of document.querySelectorAll(TEXT_ROOTS)) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && total < MAX_WORDS; node = walker.nextNode()) {
      const text = node.nodeValue;
      if (!text || !/\S/.test(text)) continue;
      const el = node.parentElement;
      if (!el || el.closest(TEXT_SKIP)) continue;
      // Never trace the name on an envelope that's still being opened.
      if (el.closest('.label') && el.closest('.envelope')?.querySelector('.envelope-cover')) continue;
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize);
      if (size < TEXT_MIN || cs.color === 'rgba(0, 0, 0, 0)') continue;

      let owner = byElement.get(el);
      if (!owner) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        owner = { el, r, words: [], light: !!el.closest(LIGHT_SURFACE) };
        byElement.set(el, owner);
      }
      const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const spacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      const max = Math.min(9, Math.max(1.6, size * 0.13));

      for (const match of text.matchAll(/\S+/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rects = range.getClientRects();
        if (rects.length !== 1) continue;
        const r = rects[0];
        if (r.width < 4 || r.height < 8) continue;
        const word = cs.textTransform === 'uppercase' ? match[0].toUpperCase() : match[0];
        const profile = letterTops(word, font, spacing, r.width, r.height, size);
        if (!profile) continue;
        const nth = (counts.get(word) || 0) + 1;
        counts.set(word, nth);
        owner.words.push({
          ...profile,
          dx: r.left - owner.r.left,
          dy: r.top - owner.r.top,
          width: profile.base.length * CELL_T,
          max,
          key: `${route}|w|${word}|${nth}`,
        });
        total++;
      }
    }
  }
  owners = [...byElement.values()].filter((o) => o.words.length);
}

// The wire the lights hang from, sampled every 2px from its SVG path.
let wire = null;
function collectWire() {
  wire = null;
  const path = document.querySelector('.garland-wire');
  if (!path?.ownerSVGElement) return;
  const svg = path.ownerSVGElement;
  const n = Math.max(4, Math.floor(svg.width.baseVal.value / CELL_T));
  const base = new Float32Array(n).fill(EMPTY);
  const total = path.getTotalLength();
  for (let l = 0; l <= total; l += 0.75) {
    const pt = path.getPointAtLength(l);
    const i = Math.floor(pt.x / CELL_T);
    if (i >= 0 && i < n) base[i] = Math.min(base[i], pt.y - 0.8); // the top of the stroke
  }
  const runs = [];
  let depth = 0;
  for (let i = 0; i < n; i++) {
    if (base[i] >= EMPTY) continue;
    const start = i;
    while (i + 1 < n && base[i + 1] < EMPTY) i++;
    runs.push([start, i]);
  }
  for (const v of base) if (v < EMPTY) depth = Math.max(depth, v);
  if (runs.length) wire = { svg, base, runs, depth };
}

function collect() {
  collectBoxes();
  collectText();
  collectWire();
  scheduleStill();
}

let collectTimer = 0;
function scheduleCollect(delay = 120) {
  clearTimeout(collectTimer);
  collectTimer = setTimeout(collect, delay);
}

// Where every surface is right now, in window coordinates. Boxes and words
// are measured from their elements each frame, so scrolling, opening an
// envelope or a panel growing carries the snow along with them.
function geometry() {
  const out = [];
  for (const b of boxes) {
    if (!b.el.isConnected) continue;
    const r = b.el.getBoundingClientRect();
    if (r.width < 24 || !r.height || r.bottom < -40 || r.top > H + 40) continue;
    const inset = Math.min(b.inset, r.width / 6);
    const width = r.width - inset * 2;
    const n = Math.max(4, Math.round(width / CELL));
    let pile = piles.get(b.key);
    if (!pile) {
      pile = { h: seed(n, b.max), spill: 0 };
      piles.set(b.key, pile);
    } else {
      pile.h = resample(pile.h, n);
    }
    out.push({ s: b, r, left: r.left + inset, top: r.top, width, cell: width / n, base: null, runs: [[0, n - 1]], depth: 0, pile, max: b.max, light: b.light });
  }
  for (const o of owners) {
    if (!o.el.isConnected) continue;
    const r = o.el.getBoundingClientRect();
    if (!r.width || r.bottom < -30 || r.top > H + 30) continue;
    for (const w of o.words) {
      const top = r.top + w.dy;
      if (top > H + 10 || top + w.depth < -10) continue;
      let pile = piles.get(w.key);
      if (!pile || pile.h.length !== w.base.length) {
        pile = { h: seedLetters(w.runs, w.base.length, w.max), spill: 0 };
        piles.set(w.key, pile);
      }
      out.push({ left: r.left + w.dx, top, width: w.width, cell: CELL_T, base: w.base, runs: w.runs, depth: w.depth, pile, max: w.max, light: o.light });
    }
  }
  if (wire?.svg.isConnected) {
    const r = wire.svg.getBoundingClientRect();
    if (r.top + wire.depth > -10 && r.top < H) {
      let pile = piles.get('wire');
      if (!pile || pile.h.length !== wire.base.length) {
        pile = { h: seedLetters(wire.runs, wire.base.length, WIRE_MAX), spill: 0 };
        piles.set('wire', pile);
      }
      out.push({ left: r.left, top: r.top, width: wire.base.length * CELL_T, cell: CELL_T, base: wire.base, runs: wire.runs, depth: wire.depth, pile, max: WIRE_MAX });
    }
  }
  out.push({
    left: 0,
    top: H,
    width: W,
    cell: W / ground.length,
    base: null,
    runs: [[0, ground.length - 1]],
    depth: 0,
    pile: { h: ground, spill: 0 },
    max: GROUND_MAX,
    isGround: true,
  });
  return out;
}

function bucketize(geo) {
  const buckets = Array.from({ length: Math.ceil(W / BUCKET) + 1 }, () => []);
  for (const g of geo) {
    const from = Math.max(0, Math.floor(g.left / BUCKET));
    const to = Math.min(buckets.length - 1, Math.floor((g.left + g.width) / BUCKET));
    for (let k = from; k <= to; k++) buckets[k].push(g);
  }
  return buckets;
}

const baseAt = (g, i) => (g.base ? g.base[i] : 0);

// Where a particle moving from y0 to y1 at x first meets snow, if it does.
function landing(buckets, x, y0, y1) {
  const list = buckets[Math.floor(x / BUCKET)];
  if (!list) return null;
  let best = null;
  for (const g of list) {
    if (x < g.left || x >= g.left + g.width) continue;
    const i = Math.min(g.pile.h.length - 1, Math.floor((x - g.left) / g.cell));
    const b = baseAt(g, i);
    if (b >= EMPTY) continue;
    const surface = g.top + b - g.pile.h[i];
    if (y0 <= surface + 0.5 && y1 >= surface && (!best || surface < best.surface)) best = { g, i, surface };
  }
  return best;
}

function deposit(g, i, amount) {
  const { h } = g.pile;
  const a = g.base ? amount * 0.45 : amount;
  const add = (j, part) => {
    if (j >= 0 && j < h.length && baseAt(g, j) < EMPTY) h[j] = Math.min(g.max * 1.05, h[j] + part);
  };
  add(i, a * 0.5);
  add(i - 1, a * 0.25);
  add(i + 1, a * 0.25);
}

// Now and then a small clump slides off the end of a ledge, the wire or a
// box and falls to whatever is below, so the piles never look frozen.
function slideOff(geo, dt) {
  if (Math.random() > 0.05 * dt) return;
  const candidates = geo.filter((g) => !g.isGround && g.left + g.width > 0 && g.left < W && g.top > 0 && g.top < H);
  if (!candidates.length) return;
  const g = candidates[Math.floor(Math.random() * candidates.length)];
  const [a, b] = g.runs[Math.floor(Math.random() * g.runs.length)];
  const fromLeft = Math.random() < 0.5;
  const { h } = g.pile;
  let taken = 0;
  for (let k = 0; k < 3; k++) {
    const i = fromLeft ? a + k : b - k;
    if (i < a || i > b) break;
    const part = Math.min(h[i], rand(0.6, 1.4) * (1 - k * 0.3));
    h[i] -= part;
    taken += part;
  }
  if (taken < 0.6) return;
  const end = fromLeft ? a : b;
  const x = fromLeft ? g.left + a * g.cell - 1 : g.left + (b + 1) * g.cell + 1;
  const y = g.top + baseAt(g, end) - 1;
  const count = Math.min(5, Math.max(1, Math.round(taken)));
  for (let k = 0; k < count; k++) {
    bits.push({ x: x + rand(-1.5, 1.5), y: y - rand(0, 2), vx: (fromLeft ? -1 : 1) * rand(0.2, 0.7), vy: rand(0, 0.4), s: rand(1.5, 2.6) });
  }
}

function shed(g, x, y) {
  if (g.pile.spill <= 2.5) return;
  g.pile.spill = 0;
  bits.push({ x, y, vx: rand(-0.35, 0.35), vy: 0.2, s: 2 });
}

// Snow slides until it can rest: into soft mounds on a box or a ledge, and
// off the ends of each, where it drops to whatever is below.
function settle(g) {
  const { h } = g.pile;
  const n = h.length;
  const slope = g.base ? SLOPE_T : SLOPE;
  for (let i = 0; i < n - 1; i++) {
    const b0 = baseAt(g, i);
    const b1 = baseAt(g, i + 1);
    if (b0 >= EMPTY || b1 >= EMPTY) continue;
    const d = b1 - h[i + 1] - (b0 - h[i]); // > 0 when column i stands higher
    if (d > slope && h[i] > 0) {
      const move = Math.min(h[i], (d - slope) * 0.25);
      h[i] -= move;
      h[i + 1] += move;
    } else if (d < -slope && h[i + 1] > 0) {
      const move = Math.min(h[i + 1], (-d - slope) * 0.25);
      h[i + 1] -= move;
      h[i] += move;
    }
  }
  if (g.isGround) return;
  for (let i = 0; i < n; i++) {
    if (h[i] > g.max) {
      g.pile.spill += h[i] - g.max;
      h[i] = g.max;
      shed(g, g.left + (i + 0.5) * g.cell, g.top + baseAt(g, i) - h[i]);
    }
  }
  const edge = slope * (g.base ? 1 : 1.5);
  for (const [a, b] of g.runs) {
    for (const [end, x] of [
      [a, g.left + a * g.cell - 1],
      [b, g.left + (b + 1) * g.cell + 1],
    ]) {
      if (h[end] > edge) {
        const lost = (h[end] - edge) * 0.08;
        h[end] -= lost;
        g.pile.spill += lost;
        shed(g, x, g.top + baseAt(g, end) - h[end]);
      }
    }
  }
}

// ---- Falling snow ------------------------------------------------------------

function makeFlake(anywhere) {
  const crystal = Math.random() < 0.07;
  const size = crystal ? rand(5, 9) : rand(1.5, 3.2);
  return {
    x: rand(0, W),
    y: anywhere ? rand(-20, H) : rand(-60, -10),
    size,
    crystal,
    vy: crystal ? rand(0.35, 0.6) : rand(0.45, 1.25) * (size / 2.4),
    sway: rand(0.15, 0.45),
    freq: rand(0.6, 1.6),
    phase: rand(0, 6.28),
    rot: rand(0, 6.28),
    spin: rand(-0.012, 0.012),
    alpha: rand(0.4, 0.8),
    // Not every flake sticks: some slip past what they touch and keep falling.
    sticky: Math.random() < 0.6,
  };
}

// Size the drawing to the canvas as it's actually shown: the window minus
// any scrollbars. Sizing it to the whole window would stretch everything a
// few percent and leave the snow floating above what it sits on.
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const shown = canvas.getBoundingClientRect();
  W = shown.width || document.documentElement.clientWidth;
  H = shown.height || document.documentElement.clientHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  const n = Math.max(8, Math.round(W / CELL));
  ground = ground.length ? resample(ground, n) : seed(n, GROUND_MAX * 0.6);
  const want = Math.round(Math.min(150, Math.max(40, (W * H) / 9000)));
  while (flakes.length < want) flakes.push(makeFlake(true));
  flakes.length = want;
  scheduleCollect(60);
  scheduleStill();
}

// ---- Pointer -----------------------------------------------------------------

function knockLoose(geo, radius, strength) {
  for (const g of geo) {
    if (pointer.x < g.left - radius || pointer.x > g.left + g.width + radius) continue;
    if (pointer.y < g.top - g.max - radius * 0.6 || pointer.y > g.top + g.depth + 6) continue;
    const { h } = g.pile;
    const from = Math.max(0, Math.floor((pointer.x - radius - g.left) / g.cell));
    const to = Math.min(h.length - 1, Math.ceil((pointer.x + radius - g.left) / g.cell));
    let removed = 0;
    let at = g.top;
    for (let i = from; i <= to; i++) {
      const b = baseAt(g, i);
      if (b >= EMPTY) continue;
      const top = g.top + b;
      const dx = g.left + (i + 0.5) * g.cell - pointer.x;
      const reach = Math.sqrt(Math.max(0, radius * radius - dx * dx));
      // Carve a round dent wherever the pointer reaches into the snow.
      const keep = Math.max(0, top - pointer.y - reach * strength);
      if (h[i] > keep) {
        removed += h[i] - keep;
        h[i] = keep;
        at = top;
      }
    }
    const count = Math.min(strength > 1 ? 36 : 12, Math.round(removed / (g.base ? 1.5 : 4)));
    for (let k = 0; k < count; k++) {
      const spread = rand(-1, 1);
      bits.push({
        x: pointer.x + spread * radius * 0.8,
        y: at - rand(1, 5),
        vx: pointer.vx * 0.35 + spread * (strength > 1 ? 3 : 1.2),
        vy: -rand(1.5, 3.5) * strength - Math.abs(pointer.vy) * 0.15,
        s: rand(1.5, 3),
      });
    }
  }
}

let lastMove = 0;
function onMove(event) {
  const now = performance.now();
  const dt = Math.max(8, now - lastMove);
  lastMove = now;
  if (pointer.active) {
    pointer.vx = ((event.clientX - pointer.x) / dt) * 16;
    pointer.vy = ((event.clientY - pointer.y) / dt) * 16;
  }
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.active = true;
  pointer.moved = true;
  glow.style.transform = `translate3d(${pointer.x}px, ${pointer.y}px, 0)`;
  glow.classList.add('on');
}

function onLeave() {
  pointer.active = false;
  pointer.x = pointer.y = -1e4;
  glow.classList.remove('on');
  for (const b of boxes) b.el.style.removeProperty('--px');
}

let burst = false;
function onDown(event) {
  onMove(event);
  burst = true;
}

// The page can ask for a flurry, e.g. when an envelope is torn open.
window.addEventListener('snowburst', (event) => {
  if (reduce.matches) return;
  const { x, y, width } = event.detail || {};
  for (let k = 0; k < 80; k++) {
    bits.push({ x: x + rand(0, width), y: y - rand(0, 8), vx: rand(-2.4, 2.4), vy: -rand(2.5, 7), s: rand(1.5, 3.2) });
  }
});

// ---- Drawing -----------------------------------------------------------------

// The top of the snow from column a to b, as a smooth curve.
function snowTop(g, a, b) {
  const { h } = g.pile;
  const x = (i) => g.left + (i + 0.5) * g.cell;
  const y = (i) => g.top + baseAt(g, i) - h[i];
  ctx.lineTo(x(a), y(a));
  for (let i = a + 1; i < b; i++) ctx.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2);
  if (b > a) ctx.lineTo(x(b), y(b));
}

function drawPile(g, edgeOnly) {
  const { h } = g.pile;
  for (const [a, b] of g.runs) {
    let any = false;
    for (let i = a; i <= b && !any; i++) any = h[i] > 0.15;
    if (!any) continue;
    if (edgeOnly) {
      // Just the top of the snow, so it still reads on white paper. Only
      // where there is snow: bare letters get no outline.
      ctx.beginPath();
      for (let i = a; i <= b; i++) {
        if (h[i] < 0.6) continue;
        let j = i;
        while (j < b && h[j + 1] >= 0.6) j++;
        ctx.moveTo(g.left + (i + 0.5) * g.cell, g.top + baseAt(g, i) - h[i]);
        snowTop(g, i, j);
        i = j;
      }
      ctx.stroke();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(g.left + a * g.cell, g.top + baseAt(g, a));
    snowTop(g, a, b);
    ctx.lineTo(g.left + (b + 1) * g.cell, g.top + baseAt(g, b));
    if (g.base) for (let i = b; i >= a; i--) ctx.lineTo(g.left + (i + 0.5) * g.cell, g.top + g.base[i]);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCrystal(f) {
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(f.rot);
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -f.size);
    ctx.moveTo(0, -f.size * 0.55);
    ctx.lineTo(f.size * 0.25, -f.size * 0.78);
    ctx.moveTo(0, -f.size * 0.55);
    ctx.lineTo(-f.size * 0.25, -f.size * 0.78);
    ctx.rotate(Math.PI / 3);
  }
  ctx.stroke();
  ctx.restore();
}

function draw(geo) {
  ctx.clearRect(0, 0, W, H);

  // Moonlit snow: a little dim, so the pointer's light has something to do.
  ctx.fillStyle = 'rgba(214, 226, 243, 0.94)';
  for (const g of geo) drawPile(g);
  ctx.strokeStyle = 'rgba(118, 146, 190, 0.55)';
  ctx.lineWidth = 0.9;
  ctx.lineJoin = 'round';
  for (const g of geo) if (g.light) drawPile(g, true);

  ctx.fillStyle = '#d6e2f3';
  for (const f of flakes) {
    if (f.crystal) continue;
    ctx.globalAlpha = f.alpha;
    ctx.fillRect(f.x, f.y, f.size, f.size);
  }
  ctx.globalAlpha = 1;
  for (const b of bits) ctx.fillRect(b.x, b.y, b.s, b.s);

  ctx.strokeStyle = 'rgba(196, 218, 255, 0.8)';
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  for (const f of flakes) if (f.crystal) drawCrystal(f);

  // Light up the snow under the pointer: brighten only what's already drawn.
  if (pointer.active) {
    const light = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, LIGHT);
    light.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    light.addColorStop(0.45, 'rgba(255, 250, 235, 0.35)');
    light.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = light;
    ctx.fillRect(pointer.x - LIGHT, pointer.y - LIGHT, LIGHT * 2, LIGHT * 2);
    ctx.globalCompositeOperation = 'source-over';
  }
}

// The box under the pointer catches a little of the light too.
function lightBoxes(geo) {
  if (!pointer.active) return;
  for (const g of geo) {
    if (!g.s?.isPanel) continue;
    const x = Math.round(pointer.x - g.r.left);
    const y = Math.round(pointer.y - g.r.top);
    if (g.s.lx === x && g.s.ly === y) continue;
    g.s.lx = x;
    g.s.ly = y;
    g.s.el.style.setProperty('--px', `${x}px`);
    g.s.el.style.setProperty('--py', `${y}px`);
  }
}

// ---- Loop --------------------------------------------------------------------

let last = 0;
let running = false;

function step(t) {
  if (reduce.matches) {
    running = false;
    return;
  }
  const dt = Math.min(2.5, (t - last) / 16.67) || 1;
  last = t;
  const geo = geometry();
  const buckets = bucketize(geo);

  if (pointer.moved || burst) {
    const speed = Math.hypot(pointer.vx, pointer.vy);
    if (burst) knockLoose(geo, 38, 1.6);
    else if (speed > 0.6) knockLoose(geo, 14, 0.7);
    pointer.moved = false;
    burst = false;
  }

  for (const f of flakes) {
    const y0 = f.y;
    f.y += f.vy * dt;
    f.x += Math.sin(t * 0.001 * f.freq + f.phase) * f.sway * dt;
    f.rot += f.spin * dt;
    const hit = landing(buckets, f.x, y0, f.y);
    if (hit && (f.sticky || hit.g.isGround)) {
      deposit(hit.g, hit.i, f.crystal ? 1.6 : f.size * 0.6);
      Object.assign(f, makeFlake(false));
    } else if (f.y > H + 20 || f.x < -20 || f.x > W + 20) {
      Object.assign(f, makeFlake(false));
    }
  }

  for (let k = bits.length - 1; k >= 0; k--) {
    const b = bits[k];
    const y0 = b.y;
    b.vy += 0.22 * dt;
    b.vx *= 0.985;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const hit = b.vy > 0 ? landing(buckets, b.x, y0, b.y) : null;
    if (hit) {
      deposit(hit.g, hit.i, b.s * 0.55);
      bits.splice(k, 1);
    } else if (b.y > H + 20 || b.x < -40 || b.x > W + 40) {
      bits.splice(k, 1);
    }
  }
  if (bits.length > 500) bits.splice(0, bits.length - 500);

  for (const g of geo) settle(g);
  slideOff(geo, dt);
  lightBoxes(geo);
  draw(geo);
  requestAnimationFrame(step);
}

function start() {
  if (running || reduce.matches) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(step);
}

// Reduced motion: a still scene, redrawn only when the page moves.
let stillQueued = false;
function scheduleStill() {
  if (!reduce.matches || stillQueued) return;
  stillQueued = true;
  requestAnimationFrame(() => {
    stillQueued = false;
    draw(geometry());
  });
}

resize();
collect();
window.addEventListener('resize', resize);
// Scrollbars come and go as pages change length, without a resize event.
new ResizeObserver(resize).observe(canvas);
window.addEventListener('scroll', scheduleStill, { passive: true });
new MutationObserver(() => scheduleCollect()).observe(document.getElementById('app'), {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: ['hidden', 'data-state', 'open'],
});
// Words move when fonts arrive or something finishes animating.
document.fonts?.ready.then(() => scheduleCollect(0));
window.addEventListener('garlandbuilt', () => scheduleCollect(30));
document.fonts?.addEventListener?.('loadingdone', () => scheduleCollect());
document.addEventListener('transitionend', () => scheduleCollect(60));
document.addEventListener('animationend', () => scheduleCollect(60));

window.addEventListener('pointermove', (e) => !reduce.matches && onMove(e), { passive: true });
window.addEventListener('pointerdown', (e) => !reduce.matches && onDown(e), { passive: true });
document.documentElement.addEventListener('pointerleave', onLeave);
window.addEventListener('pointerup', (e) => e.pointerType === 'touch' && setTimeout(onLeave, 600));
window.addEventListener('blur', onLeave);

reduce.addEventListener('change', () => {
  if (reduce.matches) {
    onLeave();
    scheduleStill();
  } else {
    start();
  }
});

if (reduce.matches) scheduleStill();
else start();
