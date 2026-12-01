// Where the free AI server function lives (holds the Anthropic key; the app never sees it).
// People with their own key in the key settings keep calling Anthropic directly.
// OFF until free AI is switched on (monthly cap, key and prompt hash set on the server; see
// docs/ai-server.md). While empty, people without a key get the scripted examples as before.
// To switch on, set enabled to true; the URL is not a secret.
export const AI_SERVER = { enabled: false, endpoint: 'https://xrtzwckkpvloidagaswn.supabase.co/functions/v1/ai' };

// Automated runs (Node tests, browsers driven by a test tool) never use the real endpoint;
// tests set window.__obAiConfig = { endpoint } to point at a fake.
export function aiEndpoint() {
  const o = (typeof globalThis !== 'undefined' && globalThis.__obAiConfig) || null;
  if (o && typeof o === 'object') return o.endpoint || '';
  const real = typeof document !== 'undefined' && typeof navigator !== 'undefined' && !navigator.webdriver;
  return real && AI_SERVER.enabled ? AI_SERVER.endpoint : '';
}
