import { test } from 'node:test';
import assert from 'node:assert/strict';
import { soundOn, wireSoundToggle } from '../app/public/sound.js';

function fakeButton() {
  const attrs = {};
  let click;
  return {
    attrs,
    setAttribute: (k, v) => (attrs[k] = v),
    addEventListener: (_, fn) => (click = fn),
    click: () => click(),
  };
}

test('the mute button works when the browser blocks storage', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('Access is denied for this document.', 'SecurityError');
    },
  });
  globalThis.window = {};

  const button = fakeButton();
  wireSoundToggle(button);
  assert.equal(button.attrs['aria-pressed'], 'true');

  button.click();
  assert.equal(soundOn(), false);
  assert.equal(button.attrs['aria-pressed'], 'false');

  button.click();
  assert.equal(soundOn(), true);
});
