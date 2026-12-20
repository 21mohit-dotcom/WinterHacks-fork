import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIdeas } from '../app/lib/ideas.mjs';

const input = { wishlist: 'Books\nCoffee', city: 'Pune', budget: 500, currency: 'INR', hint: '' };

const fakeSdk = (send) => async () => ({
  BedrockRuntimeClient: class {
    send = send;
  },
  ConverseCommand: class {
    constructor(params) {
      Object.assign(this, params);
    }
  },
});

test('a model that never answers falls back to the wishlist', async (t) => {
  t.mock.method(console, 'error', () => {});
  const hang = (_, { abortSignal }) =>
    new Promise((_, reject) => {
      const keepAlive = setInterval(() => {}, 1000);
      abortSignal.addEventListener('abort', () => {
        clearInterval(keepAlive);
        reject(abortSignal.reason);
      });
    });
  const suggest = createIdeas({ modelId: 'nova', timeoutMs: 20, load: fakeSdk(hang) });
  const result = await suggest(input);
  assert.equal(result.source, 'wishlist');
  assert.equal(result.ideas[0].title, 'Books');
});

test('an answer in time is used', async () => {
  const reply = { ideas: [{ title: 'Chess set', why: 'They play', price: '₹450' }] };
  const answer = async () => ({ output: { message: { content: [{ text: JSON.stringify(reply) }] } } });
  const result = await createIdeas({ modelId: 'nova', load: fakeSdk(answer) })(input);
  assert.equal(result.source, 'bedrock');
  assert.deepEqual(result.ideas, reply.ideas);
});
