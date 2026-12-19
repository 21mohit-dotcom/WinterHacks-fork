// Snow. It falls behind the page, settles on the tops of boxes and along the
// bottom of the window, and the cursor (or a finger) can push the piles aside
// or knock them loose. A soft light follows the pointer and brightens the
// snow near it.
//
// Decoration only: the canvas is aria-hidden, takes no pointer events and
// sits behind the content, so it never covers a button. With "reduce motion"
// on, the snow is drawn once and stays still.

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const SURFACES = '.panel, .callout, .draw-area .envelope, .steps li, .problem';
const CELL = 3; // width of one pile column, in CSS pixels
const BOX_MAX = 16; // boxes sit 24px apart, so piles stay inside the gap
const GROUND_MAX = 12; // low, so text scrolling past stays readable
const SLOPE = 2.4; // steepest step between neighbouring columns
const LIGHT = 240; // radius of the pointer's light on the snow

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
let groundSpill = 0;
let surfaces = [];
const piles = new Map(); // surface key -> { h: Float32Array, spillL, spillR }
const pointer = { x: -1e4, y: -1e4, vx: 0, vy: 0, active: false, moved: false };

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

function resample(old, n) {
  if (old.length === n) return old;
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = old[Math.min(old.length - 1, Math.floor((i / n) * old.length))] || 0;
  return h;
}

function collectSurfaces() {
  const seen = new Map();
  surfaces = [...document.querySelectorAll(SURFACES)].map((el) => {
    // Key piles by page and position, so a quiet refresh of the page keeps
    // the snow where it was.
    const base = `${location.hash.split('/').slice(0, 2).join('/')}|${el.className}`;
    const nth = (seen.get(base) || 0) + 1;
    seen.set(base, nth);
    const key = `${base}|${nth}`;
    const max = el.matches('.steps li') ? 12 : BOX_MAX;
    return { el, key, max, isPanel: el.classList.contains('panel') };
  });
  scheduleStill();
}

function geometry() {
  const out = [];
  for (const s of surfaces) {
    if (!s.el.isConnected) continue;
    const r = s.el.getBoundingClientRect();
    if (r.width < 48 || r.bottom < -40 || r.top > H + 40) continue;
    const inset = s.el.matches('.steps li') ? 0 : 6; // keep clear of rounded corners
    const width = r.width - inset * 2;
    const n = Math.max(4, Math.round(width / CELL));
    let pile = piles.get(s.key);
    if (!pile) {
      pile = { h: seed(n, s.max), spillL: 0, spillR: 0 };
      piles.set(s.key, pile);
    } else {
      pile.h = resample(pile.h, n);
    }
    out.push({ s, r, left: r.left + inset, top: r.top, width, cell: width / n, pile, max: s.max });
  }
  out.push({
    left: 0,
    top: H,
    width: W,
    cell: W / ground.length,
    pile: { h: ground, spillL: 0, spillR: 0 },
    max: GROUND_MAX,
    isGround: true,
  });
  return out;
}

// Where a particle moving from y0 to y1 at x first meets snow, if it does.
function landing(geo, x, y0, y1) {
  let best = null;
  for (const g of geo) {
    if (x < g.left || x >= g.left + g.width) continue;
    const i = Math.min(g.pile.h.length - 1, Math.floor((x - g.left) / g.cell));
    const surface = g.top - g.pile.h[i];
    if (y0 <= surface + 0.5 && y1 >= surface && (!best || surface < best.surface)) best = { g, i, surface };
  }
  return best;
}

function deposit(g, i, amount) {
  const h = g.pile.h;
  const add = (j, a) => {
    if (j >= 0 && j < h.length) h[j] = Math.min(g.max, h[j] + a);
  };
  add(i, amount * 0.5);
  add(i - 1, amount * 0.25);
  add(i + 1, amount * 0.25);
}

// Let steep steps slide, so piles settle into soft mounds and slowly spill
// over the ends of a box.
function settle(g) {
  const { h } = g.pile;
  for (let i = 0; i < h.length - 1; i++) {
    const d = h[i] - h[i + 1];
    if (Math.abs(d) > SLOPE) {
      const move = (Math.abs(d) - SLOPE) * 0.25;
      if (d > 0) {
        h[i] -= move;
        h[i + 1] += move;
      } else {
        h[i] += move;
        h[i + 1] -= move;
      }
    }
  }
  if (g.isGround) return;
  for (const [end, side] of [
    [0, 'spillL'],
    [h.length - 1, 'spillR'],
  ]) {
    if (h[end] > SLOPE * 1.5) {
      const lost = (h[end] - SLOPE * 1.5) * 0.08;
      h[end] -= lost;
      g.pile[side] += lost;
      if (g.pile[side] > 2.5) {
        g.pile[side] = 0;
        const x = side === 'spillL' ? g.left - 1 : g.left + g.width + 1;
        bits.push({ x, y: g.top - h[end], vx: side === 'spillL' ? -0.3 : 0.3, vy: 0.2, s: 2 });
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
    alpha: rand(0.45, 0.85),
  };
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.max(8, Math.round(W / CELL));
  ground = ground.length ? resample(ground, n) : seed(n, GROUND_MAX * 0.6);
  const want = Math.round(Math.min(150, Math.max(40, (W * H) / 9000)));
  while (flakes.length < want) flakes.push(makeFlake(true));
  flakes.length = want;
  scheduleStill();
}

// ---- Pointer -----------------------------------------------------------------

function knockLoose(geo, radius, strength) {
  for (const g of geo) {
    const top = g.top;
    if (pointer.x < g.left - radius || pointer.x > g.left + g.width + radius) continue;
    if (pointer.y < top - g.max - radius * 0.6 || pointer.y > top + 6) continue;
    const { h } = g.pile;
    const from = Math.max(0, Math.floor((pointer.x - radius - g.left) / g.cell));
    const to = Math.min(h.length - 1, Math.ceil((pointer.x + radius - g.left) / g.cell));
    let removed = 0;
    for (let i = from; i <= to; i++) {
      const dx = g.left + (i + 0.5) * g.cell - pointer.x;
      const reach = Math.sqrt(Math.max(0, radius * radius - dx * dx));
      // Carve a round dent wherever the pointer reaches into the pile.
      const keep = Math.max(0, top - pointer.y - reach * strength);
      if (h[i] > keep) {
        removed += h[i] - keep;
        h[i] = keep;
      }
    }
    const count = Math.min(strength > 1 ? 36 : 12, Math.round(removed / 4));
    for (let k = 0; k < count; k++) {
      const spread = rand(-1, 1);
      bits.push({
        x: pointer.x + spread * radius * 0.8,
        y: top - rand(1, 6),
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
  for (const s of surfaces) s.el.style.removeProperty('--px');
}

let burst = false;
function onDown(event) {
  onMove(event);
  burst = true;
}

// ---- Drawing -----------------------------------------------------------------

function drawPile(g) {
  const { h } = g.pile;
  ctx.beginPath();
  ctx.moveTo(g.left, g.top);
  for (let i = 0; i < h.length; i++) ctx.lineTo(g.left + (i + 0.5) * g.cell, g.top - h[i]);
  ctx.lineTo(g.left + g.width, g.top);
  ctx.closePath();
  ctx.fill();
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
  ctx.fillStyle = 'rgba(206, 220, 240, 0.9)';
  for (const g of geo) drawPile(g);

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
    const hit = landing(geo, f.x, y0, f.y);
    if (hit) {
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
    const hit = b.vy > 0 ? landing(geo, b.x, y0, b.y) : null;
    if (hit) {
      deposit(hit.g, hit.i, b.s * 0.55);
      bits.splice(k, 1);
    } else if (b.y > H + 20 || b.x < -40 || b.x > W + 40) {
      bits.splice(k, 1);
    }
  }
  if (bits.length > 400) bits.splice(0, bits.length - 400);

  for (const g of geo) settle(g);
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
collectSurfaces();
window.addEventListener('resize', resize);
window.addEventListener('scroll', scheduleStill, { passive: true });
new MutationObserver(collectSurfaces).observe(document.getElementById('app'), { childList: true, subtree: true });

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
