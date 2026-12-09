// The one-time AI disclosure gate (js/ai-consent.js): asks when not accepted, not again once accepted, declining
// sends nothing, an older consent version asks again. Plus a scan that app.js gates every AI entry point.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ensureAiConsent, hasAiConsent, setAiConsent, setConsentAsker, AI_CONSENT_VERSION, AI_CONSENT_STORE, AI_CONSENT_COPY } from '../../js/ai-consent.js';

// What every entry point does: ask first, and touch the network only on a yes.
async function gated(fetchSpy) {
  if (!(await ensureAiConsent())) return null;
  return fetchSpy();
}

let asked;
let answer;
beforeEach(() => {
  localStorage.clear();
  asked = 0;
  answer = true;
  setConsentAsker(async () => { asked++; return answer; });
});

describe('ensureAiConsent', () => {
  test('not accepted yet: asks, and a yes is saved with the version', async () => {
    assert.equal(hasAiConsent(), false);
    assert.equal(await ensureAiConsent(), true);
    assert.equal(asked, 1);
    assert.equal(localStorage.getItem(AI_CONSENT_STORE), String(AI_CONSENT_VERSION));
    assert.equal(hasAiConsent(), true);
  });
  test('accepted: does not ask again', async () => {
    setAiConsent(true);
    assert.equal(await ensureAiConsent(), true);
    assert.equal(await ensureAiConsent(), true);
    assert.equal(asked, 0);
  });
  test('declined: resolves false, nothing is saved, no fetch happens, and the next attempt asks again', async () => {
    answer = false;
    let fetched = 0;
    assert.equal(await gated(() => { fetched++; return 'sent'; }), null);
    assert.equal(fetched, 0);
    assert.equal(hasAiConsent(), false);
    assert.equal(localStorage.getItem(AI_CONSENT_STORE), null);
    answer = true;
    assert.equal(await gated(() => { fetched++; return 'sent'; }), 'sent');
    assert.equal(asked, 2);
    assert.equal(fetched, 1);
  });
  test('an old consent version asks again', async () => {
    localStorage.setItem(AI_CONSENT_STORE, String(AI_CONSENT_VERSION - 1));
    assert.equal(hasAiConsent(), false);
    assert.equal(await ensureAiConsent(), true);
    assert.equal(asked, 1);
    assert.equal(hasAiConsent(), true);
  });
  test('withdrawing consent makes the next use ask again', async () => {
    setAiConsent(true);
    setAiConsent(false);
    assert.equal(hasAiConsent(), false);
    await ensureAiConsent();
    assert.equal(asked, 1);
  });
  test('two requests at once share one question', async () => {
    const [a, b] = await Promise.all([ensureAiConsent(), ensureAiConsent()]);
    assert.deepEqual([a, b], [true, true]);
    assert.equal(asked, 1);
  });
  test('no screen to ask on (or the asker fails): the answer is no', async () => {
    setConsentAsker(null);
    assert.equal(await ensureAiConsent(), false);
    setConsentAsker(async () => { throw new Error('boom'); });
    assert.equal(await ensureAiConsent(), false);
  });
});

describe('copy and entry points', () => {
  test('the copy names Anthropic, says prompts are not stored, and stays short', () => {
    const text = AI_CONSENT_COPY.body.join(' ');
    assert.match(text, /Anthropic's Claude/);
    assert.match(text, /doesn't store your prompts/);
    assert.match(text, /straight from your device to Anthropic/);
    assert.ok(text.split(/\s+/).length <= 70, 'under about 70 words');
    assert.equal(AI_CONSENT_COPY.yes, 'Continue');
    assert.equal(AI_CONSENT_COPY.no, 'Not now');
  });
  test('every call into the AI modules from app.js waits for ensureAiConsent first', () => {
    const src = readFileSync(new URL('../../js/app.js', import.meta.url), 'utf8');
    for (const call of ['await askModel(', 'await runChat(', 'await askMapping(', 'await askPhoto(']) {
      const at = src.indexOf(call);
      assert.ok(at > 0, call);
      const before = src.slice(Math.max(0, at - 2500), at);
      assert.match(before, /await ensureAiConsent\(\)/, `${call} is gated`);
    }
    // And nothing else in the app imports a network sender.
    for (const f of ['agent.js', 'chat.js', 'free-chat.js', 'import-ai.js', 'import-photo.js']) {
      const calls = [...src.matchAll(/\b(post|chatRequest|freeChatRequest|askOwnKey|askFree|askPhotoOwnKey|askPhotoFree)\(/g)].length;
      assert.equal(calls, 0, `app.js calls the senders of ${f} directly`);
    }
  });
});
