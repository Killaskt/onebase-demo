// supabase/functions/_shared/cost.js: token counts, cache pricing and the cached system block. No network.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { cachedSystem, tokenCounts, appUsage, countsOfAppUsage, usageCost, validPrice } from '../../supabase/functions/_shared/cost.js';

const SONNET = { in: 2, out: 10, cache_read: 0.1, cache_write: 2.5 };
const HAIKU = { in: 0.1, out: 0.5, cache_read: 0.01, cache_write: 0.125 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);

describe('usageCost', () => {
  test('plain input only', () => {
    close(usageCost(SONNET, tokenCounts({ input_tokens: 1000 }), 500), (1000 * 2 + 500 * 10) / 1e6);
    close(usageCost({ in: 2, out: 10 }, tokenCounts({ input_tokens: 1e6 }), 0), 2);
  });
  test('cache write is 1.25 x input', () => {
    close(usageCost(SONNET, tokenCounts({ cache_creation_input_tokens: 1e6 }), 0), 2.5);
    close(usageCost(HAIKU, tokenCounts({ cache_creation_input_tokens: 1e6 }), 0), 0.125);
  });
  test('cache read is 0.1 x input', () => {
    close(usageCost(SONNET, tokenCounts({ cache_read_input_tokens: 1e6 }), 0), 0.1);
    close(usageCost(HAIKU, tokenCounts({ cache_read_input_tokens: 1e6 }), 0), 0.01);
  });
  test('defaults when the price has no cache fields', () => {
    close(usageCost({ in: 2, out: 10 }, tokenCounts({ cache_read_input_tokens: 1e6 }), 0), 0.2);
    close(usageCost({ in: 2, out: 10 }, tokenCounts({ cache_creation_input_tokens: 1e6 }), 0), 2.5);
  });
  test('mixed: a typical Sonnet edit with a cached 8k prompt', () => {
    const u = { input_tokens: 500, cache_read_input_tokens: 8000, cache_creation_input_tokens: 1000, output_tokens: 3000 };
    close(usageCost(SONNET, tokenCounts(u), u.output_tokens), (500 * 2 + 8000 * 0.1 + 1000 * 2.5 + 3000 * 10) / 1e6);
    assert.equal(tokenCounts(u).total, 9500);
  });
  test('an unknown or unusable price is refused', () => {
    for (const p of [undefined, null, {}, { in: 0, out: 1 }, { in: 1, out: 0 }, { in: 'x', out: 1 }]) {
      assert.equal(validPrice(p), false);
      assert.throws(() => usageCost(p, tokenCounts({ input_tokens: 1 }), 1));
    }
  });
});

describe('token counts', () => {
  test('missing or junk usage counts as zero', () => {
    assert.deepEqual(tokenCounts(null), { plain: 0, read: 0, write: 0, total: 0 });
    assert.deepEqual(tokenCounts({ input_tokens: 'x', cache_read_input_tokens: -5 }), { plain: 0, read: 0, write: 0, total: 0 });
  });
  test('appUsage keeps input_tokens as the total and adds cache counts only when present', () => {
    assert.deepEqual(appUsage({ input_tokens: 5, output_tokens: 2 }), { input_tokens: 5, output_tokens: 2 });
    const a = appUsage({ input_tokens: 5, cache_read_input_tokens: 10, cache_creation_input_tokens: 3, output_tokens: 2 });
    assert.deepEqual(a, { input_tokens: 18, output_tokens: 2, cache_read_input_tokens: 10, cache_creation_input_tokens: 3 });
    assert.deepEqual(countsOfAppUsage(a), { plain: 5, read: 10, write: 3, total: 18 });
  });
});

test('cachedSystem is one ephemeral text block with the text untouched', () => {
  assert.deepEqual(cachedSystem('abc'), [{ type: 'text', text: 'abc', cache_control: { type: 'ephemeral' } }]);
});
