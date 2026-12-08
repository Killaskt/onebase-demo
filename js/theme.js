// Light / Dark / System appearance. A classic (non-module) script loaded in <head> before the
// stylesheet, so the right theme is on <html> before the first paint and nothing flashes.
// The choice is kept in localStorage under 'onebase.theme' ('light' | 'dark'; no entry = 'system').
// 'system' (the default) follows prefers-color-scheme and updates live when the OS switches.
// app.js uses globalThis.OneBaseTheme.{pref,set}; the CSS reads html[data-theme].
// "Reduce glass" (the floating nav drawn solid, no blur) is kept under 'onebase.glass' ('off'; no
// entry = glass on) and applied the same way, as html[data-glass="off"], before the first paint.
// It is an in-app switch because iOS Safari does not support prefers-reduced-transparency.
(function () {
  var KEY = 'onebase.theme';
  var GLASS_KEY = 'onebase.glass';
  var PREFS = ['light', 'dark', 'system'];
  // Browser UI colour (status bar, task switcher). Keep in step with --paper in styles.css.
  var BAR = { light: '#F4F2EC', dark: '#1C1A16' };
  var doc = globalThis.document;
  var mq = null;
  try { mq = globalThis.matchMedia ? globalThis.matchMedia('(prefers-color-scheme: dark)') : null; } catch (e) { mq = null; }

  var memo = 'system'; // used only when localStorage can't be read (private mode, blocked storage)
  function pref() {
    var v;
    try { v = globalThis.localStorage.getItem(KEY); } catch (e) { return memo; }
    return PREFS.indexOf(v) >= 0 ? v : 'system';
  }
  function resolve(p) {
    if (p === 'light' || p === 'dark') return p;
    return mq && mq.matches ? 'dark' : 'light';
  }
  function apply() {
    var p = pref();
    var t = resolve(p);
    if (!doc) return t;
    var root = doc.documentElement;
    root.setAttribute('data-theme', t);
    root.setAttribute('data-theme-pref', p);
    // One theme-color meta that follows the resolved theme. The media-query pair in index.html is
    // only the no-script fallback; a manual Light or Dark choice must win over the OS setting.
    var metas = doc.querySelectorAll('meta[name="theme-color"]');
    var meta = metas[0];
    for (var i = 1; i < metas.length; i++) metas[i].parentNode.removeChild(metas[i]);
    if (!meta) { meta = doc.createElement('meta'); meta.setAttribute('name', 'theme-color'); doc.head.appendChild(meta); }
    meta.removeAttribute('media');
    meta.setAttribute('content', BAR[t]);
    return t;
  }
  var glassMemo = 'on';
  function glass() {
    var v;
    try { v = globalThis.localStorage.getItem(GLASS_KEY); } catch (e) { return glassMemo; }
    return v === 'off' ? 'off' : 'on';
  }
  function applyGlass() {
    var g = glass();
    var root = doc && doc.documentElement;
    if (root) {
      if (g === 'off') root.setAttribute('data-glass', 'off');
      else if (root.removeAttribute) root.removeAttribute('data-glass');
    }
    return g;
  }
  function setGlass(g) {
    g = g === 'off' ? 'off' : 'on';
    glassMemo = g;
    try {
      if (g === 'off') globalThis.localStorage.setItem(GLASS_KEY, 'off'); else globalThis.localStorage.removeItem(GLASS_KEY);
    } catch (e) { /* storage unavailable: the choice still applies for this visit */ }
    return applyGlass();
  }
  function set(p) {
    if (PREFS.indexOf(p) < 0) p = 'system';
    memo = p;
    try {
      if (p === 'system') globalThis.localStorage.removeItem(KEY); else globalThis.localStorage.setItem(KEY, p);
    } catch (e) { /* storage unavailable: the choice still applies for this visit */ }
    return apply();
  }

  if (mq) {
    var onChange = function () { if (pref() === 'system') apply(); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
  globalThis.OneBaseTheme = { KEY: KEY, PREFS: PREFS, BAR: BAR, pref: pref, resolved: function () { return resolve(pref()); }, set: set, apply: apply,
    GLASS_KEY: GLASS_KEY, glass: glass, setGlass: setGlass, applyGlass: applyGlass };
  apply();
  applyGlass();
})();
