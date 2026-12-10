// The one-time AI disclosure (0.7.3). Apple guideline 5.1.2(i): before anything goes to a third-party AI, say who
// receives it and what is sent, and get an OK. Every path that can reach the free server or api.anthropic.com
// (free building, free summary-only chat, own-key chat and builds) calls ensureAiConsent() first and makes no
// network call unless it resolves true. Declining resolves false: the caller falls back to what the app does with
// AI unavailable (scripted replies), and the next attempt asks again.
//
// The acceptance is a version number in localStorage, next to the other settings (key, model, theme). Bump
// AI_CONSENT_VERSION when the copy changes in a way people should see again; older acceptances then ask again.
//
// Per-send taps are separate from this screen. Sample rows of an imported file: the "Send 5 sample rows to help the AI read
// this file?" card (Yes / Just column names), asked once per import in js/app.js importAskAi() and honoured by
// buildMapRequest() in js/import-ai.js, which sends no rows unless the answer was Yes and never more than 5. Photos (0.9.0): "Send this photo to the
// AI to read it? It leaves your device.", asked for every photo in js/app.js importPhotoSend() (after this gate), see js/import-photo.js.
export const AI_CONSENT_VERSION = 2; // 2 (0.9.0): the copy names imports and photos
export const AI_CONSENT_STORE = 'onebase.aiConsent';

export const AI_CONSENT_COPY = {
  title: 'Before you use AI',
  body: [
    'What you type, and the details the AI needs (app names, columns and counts; rows only if you use your own key and approve each read), is sent to Anthropic\'s Claude to answer.',
    'Imports send column names; sample rows or a photo only when you say yes each time.',
    'OneBase doesn\'t store your prompts on its server. With your own key, requests go straight from your device to Anthropic.',
  ],
  yes: 'Continue',
  no: 'Not now',
};

export function hasAiConsent() {
  try { return Number(localStorage.getItem(AI_CONSENT_STORE)) >= AI_CONSENT_VERSION; } catch { return false; }
}
export function setAiConsent(on) {
  try { if (on) localStorage.setItem(AI_CONSENT_STORE, String(AI_CONSENT_VERSION)); else localStorage.removeItem(AI_CONSENT_STORE); } catch { /* private mode: asks again next time */ }
}

// The screen registers how to ask (js/app.js shows the sheet). With no asker (a Node test, no screen) the answer is no.
let asker = null;
let pending = null;
export function setConsentAsker(fn) { asker = typeof fn === 'function' ? fn : null; }

// Resolves true when this device has agreed to the current copy (asking first if needed), false otherwise.
export function ensureAiConsent() {
  if (hasAiConsent()) return Promise.resolve(true);
  if (!asker) return Promise.resolve(false);
  if (!pending) {
    pending = Promise.resolve().then(() => asker()).then((ok) => {
      if (ok === true) setAiConsent(true);
      return ok === true;
    }, () => false).finally(() => { pending = null; });
  }
  return pending;
}
