// Santa Wrapped: after the reveal, each person gets a card summing up their
// exchange, drawn on a canvas so it can be shared as a picture.

const W = 1080;
const H = 1350;
const NIGHT = '#0B1630';
const SNOW = '#EEF3F8';
const MUTED = '#9FB0C8';
const BRASS = '#F2B630';
const PINE = '#5FD0A8';
const POST = '#E8304A';

const DISPLAY = "'Big Shoulders Display', 'Arial Narrow', sans-serif";
const BODY = "'Atkinson Hyperlegible', 'Segoe UI', sans-serif";

// A tiny seeded random, so a person's card looks the same every time.
function seeded(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function fitText(ctx, text, maxWidth, size, family, weight = 800) {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    s -= 4;
  } while (s > 24);
  return s;
}

function sky(ctx, rand) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#060D1F');
  g.addColorStop(0.6, NIGHT);
  g.addColorStop(1, '#16264A');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 140; i++) {
    ctx.globalAlpha = 0.25 + rand() * 0.6;
    ctx.fillStyle = SNOW;
    ctx.beginPath();
    ctx.arc(rand() * W, rand() * H, 1 + rand() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Snow drifts along the bottom.
  ctx.fillStyle = SNOW;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 60) ctx.lineTo(x, H - 70 - Math.sin(x / 140) * 22 - rand() * 10);
  ctx.lineTo(W, H);
  ctx.fill();

  // Airmail stripes, like the envelopes in the app.
  const stripe = 34;
  for (let x = -stripe; x < W + stripe; x += stripe * 2) {
    ctx.fillStyle = POST;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + stripe, 0);
    ctx.lineTo(x + stripe - 16, 16);
    ctx.lineTo(x - 16, 16);
    ctx.fill();
  }
}

function block(ctx, y, label, value, color) {
  ctx.textAlign = 'left';
  ctx.fillStyle = MUTED;
  ctx.font = `700 34px ${BODY}`;
  ctx.fillText(label, 90, y);
  const size = fitText(ctx, value, W - 180, 130, DISPLAY, 900);
  ctx.fillStyle = color;
  ctx.font = `900 ${size}px ${DISPLAY}`;
  ctx.fillText(value, 86, y + size * 0.95);
  return y + size * 0.95 + 70;
}

export async function drawWrapped(canvas, card) {
  await document.fonts?.ready;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rand = seeded(`${card.group}|${card.me}`);
  sky(ctx, rand);

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = BRASS;
  ctx.font = `800 40px ${DISPLAY}`;
  ctx.fillText('SECRET SANTA, SORTED', 90, 110);
  const gsize = fitText(ctx, card.group, W - 180, 64, DISPLAY, 800);
  ctx.fillStyle = SNOW;
  ctx.font = `800 ${gsize}px ${DISPLAY}`;
  ctx.fillText(card.group, 90, 110 + gsize + 14);

  let y = 340;
  y = block(ctx, y, 'My Santa was', card.santa || 'Someone who left', SNOW);
  if (card.gaveTo) y = block(ctx, y, 'I was Santa for', card.gaveTo, BRASS);

  ctx.font = `700 40px ${BODY}`;
  if (card.guess) {
    ctx.fillStyle = card.guess.right ? PINE : MUTED;
    ctx.fillText(card.guess.right ? `I guessed ${card.guess.name}. Spot on!` : `I guessed ${card.guess.name}. Not this time.`, 90, y);
    y += 80;
  }

  // Group facts along the bottom.
  const facts = [
    [String(card.people), card.people === 1 ? 'person' : 'people'],
    [String(card.arrived), card.arrived === 1 ? 'gift arrived' : 'gifts arrived'],
    [String(card.guessedRight), card.guessedRight === 1 ? 'guessed right' : 'guessed right'],
  ];
  const top = H - 330;
  ctx.strokeStyle = 'rgba(238,243,248,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(90, top - 40);
  ctx.lineTo(W - 90, top - 40);
  ctx.stroke();
  const col = (W - 180) / facts.length;
  facts.forEach(([num, label], i) => {
    const x = 90 + col * i;
    ctx.fillStyle = SNOW;
    ctx.font = `900 96px ${DISPLAY}`;
    ctx.fillText(num, x, top + 70);
    ctx.fillStyle = MUTED;
    ctx.font = `700 30px ${BODY}`;
    ctx.fillText(label, x, top + 116);
  });
}

export async function wrappedBlob(card) {
  const canvas = document.createElement('canvas');
  await drawWrapped(canvas, card);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
