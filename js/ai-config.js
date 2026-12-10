// Where the free AI server function lives (holds the Anthropic key; the app never sees it).
// People with their own key in the key settings keep calling Anthropic directly.
// ON since 0.7.1 (a monthly cap and a per-device monthly cap, both set on the server; see
// docs/ai-server.md). If the server pauses (cap reached), people without a key get the scripted examples.
// To switch off from the app side, set enabled to false; the URL is not a secret.
export const AI_SERVER = { enabled: true, endpoint: 'https://xrtzwckkpvloidagaswn.supabase.co/functions/v1/ai' };

// Automated runs (Node tests, browsers driven by a test tool) never use the real endpoint;
// tests set window.__obAiConfig = { endpoint } to point at a fake.
export function aiEndpoint() {
  const o = (typeof globalThis !== 'undefined' && globalThis.__obAiConfig) || null;
  if (o && typeof o === 'object') return o.endpoint || '';
  const real = typeof document !== 'undefined' && typeof navigator !== 'undefined' && !navigator.webdriver;
  return real && AI_SERVER.enabled ? AI_SERVER.endpoint : '';
}
