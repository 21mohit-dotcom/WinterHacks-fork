// Holiday dressing for the night sky: a string of lights hanging under the
// airmail stripe, stars, a crescent moon, and a line of snowy pines along the
// bottom of the window. Each bulb casts a soft pool of light around it, and
// the colours chase along the string. Bulbs near the pointer glow brighter.
//
// Decoration only: aria-hidden and never in the way of a click. With "reduce
// motion" on, the lights and stars stop twinkling (see styles.css).

const SVG = 'http://www.w3.org/2000/svg';
const BULBS = ['#ff5a6e', '#f2b630', '#5fd0a8', '#8fc2ff'];
const STEP = 0.75; // seconds each bulb shows one colour (see @keyframes chase)
const rand = (a, b) => a + Math.random() * (b - a);

// Custom properties go through the CSSOM: the page's security policy blocks
// inline style attributes.
function svgEl(name, attrs = {}, vars = {}) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const [k, v] of Object.entries(vars)) node.style.setProperty(k, v);
  return node;
}

const sky = document.createElement('div');
sky.className = 'sky';
sky.setAttribute('aria-hidden', 'true');
const garland = document.createElement('div');
garland.className = 'garland';
garland.setAttribute('aria-hidden', 'true');
document.body.prepend(sky, garland);

// ---- The string of lights ----------------------------------------------------

let bulbs = [];

function buildGarland() {
  const width = document.documentElement.clientWidth;
  const swags = Math.max(2, Math.round(width / 170));
  const span = width / swags;
  const sag = 22;
  const svg = svgEl('svg', { width, height: 52, viewBox: `0 0 ${width} 52` });
  let wire = '';
  const spots = [];
  for (let k = 0; k < swags; k++) {
    const x0 = k * span;
    const x1 = x0 + span;
    const cx = x0 + span / 2;
    const cy = 2 + sag * 2; // a quadratic curve dips halfway to its control point
    wire += `M${x0.toFixed(1)} 2 Q${cx.toFixed(1)} ${cy} ${x1.toFixed(1)} 2 `;
    for (const t of [0.22, 0.5, 0.78]) {
      const u = 1 - t;
      const x = u * u * x0 + 2 * u * t * cx + t * t * x1;
      const y = u * u * 2 + 2 * u * t * cy + t * t * 2;
      const slope = (2 * u * (cy - 2) + 2 * t * (2 - cy)) / (2 * u * (cx - x0) + 2 * t * (x1 - cx));
      spots.push({ x, y, tilt: (Math.atan(slope) * 180) / Math.PI });
    }
  }
  svg.append(svgEl('path', { d: wire, class: 'garland-wire' }));
  const halos = [];
  spots.forEach((spot, i) => {
    // Neighbours start the colour cycle one step apart, so colour runs along
    // the string.
    const timing = {
      '--c': BULBS[i % BULBS.length],
      '--cd': `${(-(i % BULBS.length) * STEP).toFixed(2)}s`,
      '--d': `${rand(0, 1.5).toFixed(2)}s`,
      '--t': `${rand(0.7, 1.4).toFixed(2)}s`,
    };
    const halo = document.createElement('div');
    halo.className = 'halo';
    for (const [k, v] of Object.entries({ ...timing, left: `${spot.x.toFixed(1)}px`, top: `${(spot.y + 10).toFixed(1)}px` })) {
      halo.style.setProperty(k, v);
    }
    halos.push(halo);
    const g = svgEl(
      'g',
      {
        class: 'bulb',
        transform: `translate(${spot.x.toFixed(1)} ${spot.y.toFixed(1)}) rotate(${(spot.tilt * 0.4).toFixed(1)})`,
      },
      timing,
    );
    g.append(svgEl('rect', { x: -2.4, y: -1, width: 4.8, height: 5, rx: 1.2, class: 'bulb-cap' }));
    g.append(svgEl('ellipse', { cx: 0, cy: 10, rx: 4, ry: 6.4, class: 'bulb-glass' }));
    g.append(svgEl('ellipse', { cx: -1.3, cy: 7.6, rx: 1, ry: 2, class: 'bulb-shine' }));
    svg.append(g);
  });
  garland.replaceChildren(...halos, svg);
  const top = garland.offsetTop;
  bulbs = [...svg.querySelectorAll('.bulb')].map((node, i) => ({ node, halo: halos[i], x: spots[i].x, y: top + spots[i].y + 10, lit: false }));
  // Let the snow know there's a new wire to settle on.
  window.dispatchEvent(new Event('garlandbuilt'));
}

// ---- The sky -------------------------------------------------------------------

function pine(x, ground, height) {
  const w = height * 0.56;
  const tiers = [
    [0, 0.38, 0.2],
    [0.24, 0.68, 0.34],
    [0.5, 1, 0.5],
  ]; // [top, bottom, half-width] as fractions of the tree
  let body = '';
  let snow = '';
  for (const [t, b, hw] of tiers) {
    const yt = ground - height * (1 - t);
    const yb = ground - height * (1 - b) - height * 0.08;
    body += `M${x} ${yt} L${x + w * hw} ${yb} L${x - w * hw} ${yb} Z `;
    // Snow rests on the upper part of each tier's slopes.
    const sx = w * hw * 0.62;
    const sy = yt + (yb - yt) * 0.62;
    snow += `M${x} ${yt} L${x + sx} ${sy} Q${x} ${sy - height * 0.05} ${x - sx} ${sy} Z `;
  }
  body += `M${x - w * 0.06} ${ground - height * 0.09} h${w * 0.12} V${ground} h${-w * 0.12} Z`;
  return { body, snow };
}

function buildSky() {
  const W = sky.clientWidth || document.documentElement.clientWidth;
  const H = sky.clientHeight || document.documentElement.clientHeight;
  const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` });

  const defs = svgEl('defs');
  const halo = svgEl('radialGradient', { id: 'moon-halo' });
  halo.append(
    svgEl('stop', { offset: '0', 'stop-color': '#f6efcf', 'stop-opacity': '0.28' }),
    svgEl('stop', { offset: '1', 'stop-color': '#f6efcf', 'stop-opacity': '0' }),
  );
  const mx = W - Math.max(70, Math.min(150, W * 0.14));
  const my = 118;
  const mask = svgEl('mask', { id: 'moon-cut' });
  mask.append(
    svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' }),
    svgEl('circle', { cx: mx + 11, cy: my - 7, r: 23, fill: '#000' }),
  );
  defs.append(halo, mask);
  svg.append(defs);

  // Stars, thicker near the top, a third of them twinkling.
  const stars = svgEl('g', { class: 'stars' });
  const count = Math.round(Math.min(120, (W * H) / 8000));
  for (let k = 0; k < count; k++) {
    const twinkles = Math.random() < 0.35;
    stars.append(
      svgEl(
        'circle',
        {
          cx: rand(0, W).toFixed(1),
          cy: (H * 0.72 * Math.random() ** 1.5).toFixed(1),
          r: rand(0.5, 1.4).toFixed(2),
          class: twinkles ? 'star twinkle' : 'star',
        },
        twinkles ? { '--d': `${rand(0, 6).toFixed(2)}s`, '--t': `${rand(2, 5).toFixed(2)}s` } : {},
      ),
    );
  }
  svg.append(stars);

  svg.append(
    svgEl('circle', { cx: mx, cy: my, r: 90, fill: 'url(#moon-halo)' }),
    svgEl('circle', { cx: mx, cy: my, r: 26, class: 'moon', mask: 'url(#moon-cut)' }),
  );

  // Two rows of pines: a paler one behind, a darker one in front.
  for (const [cls, min, max, gapMin, gapMax] of [
    ['pines-back', 24, 46, 18, 34],
    ['pines-front', 34, 66, 30, 60],
  ]) {
    let bodies = '';
    let snows = '';
    for (let x = rand(-20, 10); x < W + 40; x += rand(gapMin, gapMax)) {
      const tree = pine(x, H + 2, rand(min, max));
      bodies += tree.body;
      snows += tree.snow;
    }
    const row = svgEl('g', { class: cls });
    row.append(svgEl('path', { d: bodies, class: 'pine' }), svgEl('path', { d: snows, class: 'pine-snow' }));
    svg.append(row);
  }
  sky.replaceChildren(svg);
}

// ---- Wiring --------------------------------------------------------------------

// Rebuild when the visible area changes size, including when a scrollbar
// appears or goes away (the sky is fixed to exactly that area).
let resizeTimer = 0;
let builtFor = '';
function rebuild() {
  const size = `${sky.clientWidth}x${sky.clientHeight}`;
  if (size === builtFor) return;
  builtFor = size;
  buildSky();
  buildGarland();
}
rebuild();
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(rebuild, 100);
}).observe(sky);

// Bulbs near the pointer glow brighter.
let queued = false;
let px = -1e4;
let py = -1e4;
function lightBulbs() {
  queued = false;
  for (const b of bulbs) {
    const near = Math.hypot(b.x - px, b.y - py) < 56;
    if (near !== b.lit) {
      b.lit = near;
      b.node.classList.toggle('lit', near);
      b.halo.classList.toggle('lit', near);
    }
  }
}
window.addEventListener(
  'pointermove',
  (e) => {
    px = e.clientX + window.scrollX;
    py = e.clientY + window.scrollY;
    if (!queued && py < 140) {
      queued = true;
      requestAnimationFrame(lightBulbs);
    } else if (py >= 140 && bulbs.some((b) => b.lit)) {
      requestAnimationFrame(lightBulbs);
    }
  },
  { passive: true },
);
