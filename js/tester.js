// TEMPORARY (remove before launch): owner-only testing helpers. See docs/ai-server.md "Temporary tester refill".
//   refillFree(): asks the free AI server to reset this device's free month (only works for devices the owner listed in
//     ops_config.tester_devices). Returns 'ok', 'denied' (403: flag removed) or 'error'.
//   showTesterId(): opening the app with #tester shows this device's id (to add to tester_devices), then clears the hash.
import { aiEndpoint } from './ai-config.js';
import { deviceId } from './agent.js';
import { noteFreeReply, setTester } from './ai-usage.js';
import { esc } from './render.js';

export async function refillFree() {
  const url = aiEndpoint();
  if (!url) return 'error';
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'refill', device: deviceId() }) });
    if (res.status === 403) { setTester(false); return 'denied'; }
    if (!res.ok) return 'error';
    noteFreeReply(res); // stores 0% and the reset date from the headers
    return 'ok';
  } catch { return 'error'; }
}

export function showTesterId() {
  try {
    if (location.hash !== '#tester') return;
    history.replaceState(null, '', location.pathname + location.search);
    const id = deviceId();
    const el = document.createElement('div');
    el.className = 'scrim';
    el.innerHTML = `<div class="sheet edit base-sheet" role="dialog" aria-modal="true" aria-label="Device ID (for testing)" style="position:fixed;left:0;right:0;bottom:0">
      <div class="grabber"></div><div class="sheet-head"><div><h2>Device ID (for testing)</h2><p class="mono" data-tester-id style="word-break:break-all">${esc(id)}</p></div></div>
      <div class="sheet-actions"><button class="btn" type="button" data-tester-close>Close</button><button class="btn primary" type="button" data-tester-copy>Copy</button></div></div>`;
    document.body.appendChild(el);
    el.querySelector('[data-tester-close]').addEventListener('click', () => el.remove());
    el.querySelector('[data-tester-copy]').addEventListener('click', async (e) => {
      try { await navigator.clipboard.writeText(id); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Select and copy above'; }
    });
  } catch { /* testing helper only */ }
}
