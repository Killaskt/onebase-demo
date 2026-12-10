// The living agent button (nav polish): idle particles, the press "power" feel and best-effort haptics.
// Purely decorative: the button's label, click and keyboard behaviour live in app.js and never change here.
// Idle particles and the energy-beam ring are aria-hidden spans inside the button (FAB_DECOR); the burst is drawn in a
// fixed overlay so it survives the re-render that opens the chat. Everything animates transform/opacity only.

const DOTS = [[-20, -38, 0, 4.2], [14, -42, 0.7, 3.6], [30, -22, 1.5, 4.8], [-34, -12, 2.2, 3.8], [4, -50, 2.9, 4.4], [24, -4, 3.4, 5]];
// The energy-beam ring (0.12.1) is one more decorative span after the particles; styles.css draws and turns it.
export const FAB_DECOR = `<span class="fab-dots" aria-hidden="true">${DOTS.map(([x, y, d, t]) => `<i style="--dx:${x}px;--dy:${y}px;--dl:${d}s;--du:${t}s"></i>`).join('')}</span><span class="fab-ring" aria-hidden="true"></span>`;

const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return true; } };
const buzz = (p) => { try { if (typeof navigator.vibrate === 'function') navigator.vibrate(p); } catch { /* best effort */ } };

// iOS 18+ plays a light haptic when a checkbox[switch] is toggled by a user gesture. One hidden, inert-to-AT
// label+input pair, created on first use, only where there is no Vibration API.
let tick = null;
function iosTick() {
  try {
    if (typeof navigator.vibrate === 'function') return;
    if (!tick) {
      const probe = document.createElement('input');
      if (!('switch' in probe)) { tick = false; return; }
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;overflow:hidden;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      input.setAttribute('aria-hidden', 'true');
      label.append(input);
      document.body.append(label);
      tick = label;
    }
    if (tick) tick.click();
  } catch { /* best effort */ }
}

function burst(btn) {
  if (reduced() || !btn.isConnected || !btn.animate) return;
  const r = btn.getBoundingClientRect();
  const cs = getComputedStyle(btn);
  const colour = cs.getPropertyValue('--fab-b').trim() || '#E8952B';
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = `position:fixed;left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;width:0;height:0;pointer-events:none;z-index:19`; // under the scrim (20): the burst never covers the chat it opens
  const mk = (css) => { const s = document.createElement('span'); s.style.cssText = `position:absolute;border-radius:50%;${css}`; layer.append(s); return s; };
  const ring = mk(`left:-28px;top:-28px;width:56px;height:56px;border:2px solid ${colour}`);
  ring.animate([{ transform: 'scale(1)', opacity: 0.6 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 450, easing: 'cubic-bezier(0.2,0.8,0.2,1)' });
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.3, d = 34 + (i % 3) * 8, sz = 4 + (i % 2) * 2;
    const p = mk(`left:${-sz / 2}px;top:${-sz / 2}px;width:${sz}px;height:${sz}px;background:${colour}`);
    p.animate([{ transform: 'translate(0,0) scale(1)', opacity: 0.9 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(0.3)`, opacity: 0 }], { duration: 420 + (i % 3) * 60, easing: 'cubic-bezier(0.2,0.8,0.2,1)' });
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 700);
}

const wired = new WeakSet();
// root: an element that stays in the page across renders (#app); the button is found by delegation.
export function wireAgentFab(root) {
  if (!root || wired.has(root)) return;
  wired.add(root);
  document.addEventListener('visibilitychange', () => {
    document.documentElement.toggleAttribute('data-fab-pause', document.hidden);
  });
  let down = null;
  const end = (ok) => {
    const btn = down;
    down = null;
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    if (!btn) return;
    btn.classList.remove('is-pressed');
    if (!ok) return;
    if (reduced()) return; // the press already gave its one light tap; no "power" pattern, no motion
    buzz([8, 30, 18]);
    iosTick();
    btn.classList.add('is-pop');
    btn.addEventListener('animationend', (e) => { if (e.animationName === 'fab-pop') btn.classList.remove('is-pop'); }, { once: true });
    burst(btn);
  };
  const onUp = () => end(true);
  const onCancel = () => end(false);
  root.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest && e.target.closest('.agent-fab');
    if (!btn || e.button > 0 || down) return;
    down = btn;
    btn.classList.remove('is-pop');
    btn.classList.add('is-pressed');
    buzz(10);
    if (reduced()) iosTick();
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
  });
}
