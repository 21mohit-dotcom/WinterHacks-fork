// Sleigh bells, made with Web Audio when an envelope is torn open: no sound
// files to download. Quiet by design, and one tap on the bell in the top bar
// turns them off (remembered on this device).

const KEY = 'santa.sound';
let ctx = null;

// Storage can be blocked (strict cookie settings, some in-app browsers), and
// then even reading it throws. The choice still holds until the page closes.
let choice = null;

function readChoice() {
  if (choice) return choice;
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function saveChoice(value) {
  choice = value;
  try {
    localStorage.setItem(KEY, value);
  } catch {
    /* storage unavailable */
  }
}

export const soundOn = () => readChoice() !== 'off';

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// One small bell: a few bright partials that ring and fade.
function bell(ac, at, pitch, gain) {
  const out = ac.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(gain, at + 0.005);
  out.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
  out.connect(ac.destination);
  for (const [ratio, level] of [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]]) {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.value = pitch * ratio;
    g.gain.value = level;
    osc.connect(g).connect(out);
    osc.start(at);
    osc.stop(at + 0.5);
  }
}

// A shake of sleigh bells, then three rising chimes.
export function jingle() {
  if (!soundOn()) return;
  const ac = audio();
  if (!ac) return;
  const now = ac.currentTime + 0.02;
  for (let i = 0; i < 9; i++) {
    bell(ac, now + i * 0.07 + Math.random() * 0.02, 1150 + Math.random() * 260, 0.05);
  }
  [1046.5, 1318.5, 1568].forEach((pitch, i) => bell(ac, now + 0.7 + i * 0.13, pitch, 0.07));
}

export function wireSoundToggle(button) {
  if (!button) return;
  const paint = () => {
    const on = soundOn();
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? 'Sound on. Turn sleigh bells off' : 'Sound off. Turn sleigh bells on');
    button.title = on ? 'Sleigh bells on' : 'Sleigh bells off';
  };
  paint();
  button.addEventListener('click', () => {
    saveChoice(soundOn() ? 'off' : 'on');
    paint();
    if (soundOn()) jingle();
  });
}
