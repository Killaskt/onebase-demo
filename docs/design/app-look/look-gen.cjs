// Five-choice look system: colour (hue) + mood + surface + shape + density -> tokens -> screen.
// Same layout grammar (B: coloured header with the one action, body below, pill nav, amber agent button) for every app.
const fs = require('fs');
const D = __dirname + '/'; // run from docs/design/app-look; outputs land next to this file

function tokens({ hue: h, mood, shape, density }) {
  const t = {};
  if (mood === 'calm') Object.assign(t, {
    page: `oklch(.965 .018 ${h})`, head: `oklch(.965 .018 ${h})`, headInk: `oklch(.28 .06 ${h})`, headSub: `oklch(.46 .07 ${h})`,
    surf: '#fff', ink: `oklch(.24 .015 ${h})`, ink2: `oklch(.52 .025 ${h})`, hair: `oklch(.91 .015 ${h})`,
    accent: `oklch(.42 .09 ${h})`, onAccent: '#fff', tint: `oklch(.92 .045 ${h})`, tintInk: `oklch(.35 .08 ${h})`,
    act: `oklch(.42 .09 ${h})`, onAct: '#fff', nav: '#fff', navOn: `oklch(.28 .06 ${h})`, navOnInk: '#fff', status: '#1A1A1A', dark: false,
  });
  if (mood === 'bold') Object.assign(t, {
    page: `oklch(.975 .006 ${h})`, head: `oklch(.6 .19 ${h})`, headInk: '#fff', headSub: 'rgba(255,255,255,.82)',
    surf: '#fff', ink: `oklch(.2 .02 ${h})`, ink2: `oklch(.5 .03 ${h})`, hair: `oklch(.92 .01 ${h})`,
    accent: `oklch(.56 .19 ${h})`, onAccent: '#fff', tint: `oklch(.94 .04 ${h})`, tintInk: `oklch(.45 .16 ${h})`,
    act: '#fff', onAct: `oklch(.5 .19 ${h})`, nav: `oklch(.2 .02 ${h})`, navOn: `oklch(.6 .19 ${h})`, navOnInk: '#fff', navInk: 'rgba(255,255,255,.7)', status: '#fff', dark: false,
  });
  if (mood === 'dark') Object.assign(t, {
    page: `oklch(.16 .012 ${h})`, head: `oklch(.16 .012 ${h})`, headInk: `oklch(.96 .01 ${h})`, headSub: `oklch(.72 .05 ${h})`,
    surf: `oklch(.215 .016 ${h})`, ink: `oklch(.95 .01 ${h})`, ink2: `oklch(.7 .02 ${h})`, hair: `oklch(.29 .016 ${h})`,
    accent: `oklch(.8 .13 ${h})`, onAccent: `oklch(.2 .03 ${h})`, tint: `oklch(.3 .05 ${h})`, tintInk: `oklch(.85 .1 ${h})`,
    act: `oklch(.8 .13 ${h})`, onAct: `oklch(.2 .03 ${h})`, nav: `oklch(.25 .016 ${h})`, navOn: `oklch(.8 .13 ${h})`, navOnInk: `oklch(.2 .03 ${h})`, navInk: `oklch(.72 .02 ${h})`, status: '#fff', dark: true,
  });
  t.navInk = t.navInk || t.ink2;
  Object.assign(t, shape === 'sharp'
    ? { rSheet: '10px', rCard: '8px', rBtn: '8px', rChip: '4px', rNav: '12px', rNavItem: '8px', track: '-.01em', weight: 800, upper: true }
    : { rSheet: '30px', rCard: '22px', rBtn: '999px', rChip: '999px', rNav: '999px', rNavItem: '999px', track: '-.045em', weight: 700, upper: false });
  Object.assign(t, density === 'compact'
    ? { row: '44px', fs: '14px', pad: '16px', gap: '12px', title: '34px' }
    : { row: '68px', fs: '16px', pad: '22px', gap: '20px', title: '40px' });
  return t;
}

const css = (t) => `
:root{--page:${t.page};--head:${t.head};--head-ink:${t.headInk};--head-sub:${t.headSub};--surf:${t.surf};--ink:${t.ink};--ink2:${t.ink2};--hair:${t.hair};
--accent:${t.accent};--on-accent:${t.onAccent};--tint:${t.tint};--tint-ink:${t.tintInk};--act:${t.act};--on-act:${t.onAct};
--nav:${t.nav};--nav-on:${t.navOn};--nav-on-ink:${t.navOnInk};--nav-ink:${t.navInk};
--r-sheet:${t.rSheet};--r-card:${t.rCard};--r-btn:${t.rBtn};--r-chip:${t.rChip};--r-nav:${t.rNav};--r-navi:${t.rNavItem};
--row:${t.row};--fs:${t.fs};--pad:${t.pad};--gap:${t.gap}}
body{background:var(--page);color:var(--ink)}
.statusbar{color:${t.status}}.homeind{background:${t.dark ? '#fff' : '#1A1A1A'}}
.headbg{position:absolute;top:0;left:0;right:0;height:var(--headh);background:var(--head)}
.top{position:absolute;top:52px;left:16px;right:16px;display:flex;justify-content:space-between;align-items:center;color:var(--head-ink);z-index:5}
.rb{width:40px;height:40px;border-radius:var(--r-btn);background:${t.dark ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.4)'};display:flex;align-items:center;justify-content:center}
.head{position:absolute;top:104px;left:20px;right:20px;color:var(--head-ink)}
.head .eb{font-family:"Geist Mono",monospace;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--head-sub)}
.head .tt{font-size:${t.title};font-weight:${t.weight};letter-spacing:${t.track};line-height:1;margin-top:8px;${t.upper ? 'text-transform:uppercase;' : ''}}
.head .mt{font-family:"Geist Mono",monospace;font-size:12px;color:var(--head-sub);margin-top:8px}
.act{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:50px;margin-top:16px;border-radius:var(--r-btn);background:var(--act);color:var(--on-act);font-weight:650;font-size:16px;${t.upper ? 'text-transform:uppercase;letter-spacing:.04em;font-size:14px;' : 'letter-spacing:-.01em;'}}
.body{position:absolute;top:var(--headh);left:0;right:0;bottom:0}
.sheet1{background:var(--surf);border-radius:var(--r-sheet) var(--r-sheet) 0 0;height:100%;padding:var(--pad) 20px 0}
.cards{padding:0 14px;display:flex;flex-direction:column;gap:var(--gap)}
.cards .cd{background:var(--surf);border-radius:var(--r-card);padding:var(--pad) 16px}
.flat{padding:0 20px;border-top:1px solid var(--hair)}
.sec{display:flex;justify-content:space-between;align-items:center;min-height:22px}
.eyebrow{font-family:"Geist Mono",monospace;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--ink2)}
.row{display:flex;justify-content:space-between;align-items:center;min-height:var(--row);border-top:1px solid var(--hair);font-size:var(--fs)}
.row:first-of-type{border-top:0}
.rn{font-weight:600;letter-spacing:-.01em}.rm{font-family:"Geist Mono",monospace;font-size:11px;color:var(--ink2);margin-top:3px}
.rv{font-family:"Geist Mono",monospace;font-weight:500}
.chip{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:var(--r-chip);background:var(--tint);color:var(--tint-ink);font-family:"Geist Mono",monospace;font-size:11px}
.big{font-family:"Geist Mono",monospace;font-size:30px;font-weight:500;letter-spacing:-.03em;margin-top:4px}
.nav{position:absolute;left:16px;right:16px;bottom:30px;height:56px;display:flex;gap:10px;z-index:40}
.pn{flex:1;background:var(--nav);border-radius:var(--r-nav);box-shadow:0 12px 30px rgba(0,0,0,${t.dark ? '.5' : '.12'});display:flex;align-items:center;padding:5px;gap:2px}
.pn a{flex:1;height:46px;display:flex;align-items:center;justify-content:center;border-radius:var(--r-navi);font-weight:600;font-size:14px;color:var(--nav-ink)}
.pn a.on{background:var(--nav-on);color:var(--nav-on-ink)}
.ag{width:56px;height:56px;border-radius:50%;background:#F5B51B;color:#1A1A1A;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 20px rgba(245,181,27,.4);flex:none}
`;

const status = `<div class="statusbar"><span>9:41</span><span class="r">
<svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="7" rx="1"/><rect x="10" y="2.5" width="3" height="9.5" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>
<svg width="27" height="13" viewBox="0 0 27 13" fill="none"><rect x=".5" y=".5" width="23" height="12" rx="3.5" stroke="currentColor" opacity=".5"/><rect x="2" y="2" width="18" height="9" rx="2" fill="currentColor"/></svg></span></div><div class="homeind"></div>`;
const back = '<svg class="i" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
const more = '<svg class="i" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>';
const spark = '<svg class="i" viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>';
const nav = (items) => `<div class="nav"><div class="pn">${items.map((x, i) => `<a class="${i ? '' : 'on'}">${x}</a>`).join('')}</div><div class="ag">${spark}</div></div>`;

function page(file, title, look, headh, head, body, navItems) {
  const t = tokens(look);
  const wrap = look.surface === 'sheet' ? `<div class="sheet1">${body}</div>` : look.surface === 'cards' ? `<div class="cards">${body}</div>` : `<div class="flat">${body}</div>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=390"><title>${title}</title>
<link rel="stylesheet" href="modules.css"><style>:root{--headh:${headh}px}${css(t)}</style></head><body>${status}
<div class="headbg"></div><div class="top"><div class="rb">${back}</div><div class="eyebrow" style="color:var(--head-ink)">${title}</div><div class="rb">${more}</div></div>
<div class="head">${head}</div><div class="body">${wrap}</div>${nav(navItems)}</body></html>`;
  fs.writeFileSync(D + file, html);
}

// 1. Workout: red, Bold, One sheet, Sharp, Compact
const lifts = [['Bench press', 'Dec 7 · set 2', '90 kg × 5'], ['Bench press', 'Dec 7 · set 1', '90 kg × 5'], ['Overhead press', 'Dec 7 · set 3', '55 kg × 8'], ['Dips', 'Dec 7 · set 3', 'BW × 10'], ['Squat', 'Dec 5 · set 5', '120 kg × 5']];
page('look-workout.html', 'Lift Log', { hue: 25, mood: 'bold', surface: 'sheet', shape: 'sharp', density: 'compact' }, 300,
  `<div class="eb">Thu 10 Dec · Week 50</div><div class="tt">Push day B</div><div class="mt">Bench 5×5 · OHP 3×8 · Dips 3×10</div><div class="act">Start session</div>`,
  `<div class="sec"><span class="eyebrow">Bench · est. 1RM</span><span class="chip">+5.0 · 8 wks</span></div>
<div class="big">102.5 <span style="font-size:14px;color:var(--ink2)">kg</span></div>
<svg width="350" height="70" viewBox="0 0 350 70" style="display:block;margin:8px 0 10px"><g stroke="var(--hair)"><path d="M0 10H350M0 35H350M0 60H350"/></g>
<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="4,58 54,52 104,52 154,41 204,34 254,34 304,23 346,12"/><rect x="340" y="6" width="12" height="12" fill="var(--accent)"/></svg>
<div class="sec" style="margin:6px 0 2px"><span class="eyebrow">Recent sets</span><span class="eyebrow" style="color:var(--ink)">All ›</span></div>
${lifts.map(([n, m, v]) => `<div class="row"><div><div class="rn">${n}</div><div class="rm">${m}</div></div><div class="rv">${v}</div></div>`).join('')}`,
  ['Today', 'History', 'Lifts', 'Stats']);

// 2. Journal: sage, Calm, Flat, Soft, Roomy
const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const moods = [3, 4, 2, 4, 5, 4, 0];
const entries = [['Long walk after work', 'Wed 9 Dec · Felt lighter than I expected…'], ['Call with Mum', 'Tue 8 Dec · She finally booked the trip…'], ['Slow Monday', 'Mon 7 Dec · Couldn’t focus, so I cleaned…'], ['First snow', 'Sun 6 Dec · Woke up to everything white…']];
page('look-journal.html', 'Daily Notes', { hue: 150, mood: 'calm', surface: 'flat', shape: 'soft', density: 'roomy' }, 312,
  `<div class="eb">Thursday 10 December</div><div class="tt">Good evening</div><div class="mt">6-day streak · 142 entries</div><div class="act">Write today’s entry</div>`,
  `<div class="sec" style="margin-top:var(--pad)"><span class="eyebrow">This week</span><span class="eyebrow">Mood</span></div>
<div style="display:flex;justify-content:space-between;margin:12px 0 18px">${days.map((d, i) => `<div style="text-align:center"><div style="width:38px;height:38px;border-radius:50%;background:${moods[i] ? `oklch(${0.95 - moods[i] * 0.07} ${0.02 + moods[i] * 0.02} 150)` : 'transparent'};border:${moods[i] ? '0' : '1.5px dashed var(--hair)'}"></div><div class="rm" style="margin-top:6px">${d}</div></div>`).join('')}</div>
<div class="sec" style="border-top:1px solid var(--hair);padding-top:14px"><span class="eyebrow">Recent</span></div>
${entries.map(([n, m]) => `<div class="row"><div><div class="rn">${n}</div><div class="rm" style="font-family:Instrument Sans;font-size:13px">${m}</div></div><div style="color:var(--ink2)">›</div></div>`).join('')}`,
  ['Today', 'Entries', 'Moods']);

// 3. Budget: teal, Dark, Cards, Soft, Compact
const cats = [['Groceries', 312, 400], ['Eating out', 148, 120], ['Transport', 86, 150], ['Fun', 64, 100]];
const tx = [['Tesco', 'Groceries · today', '−£42.10'], ['Pret', 'Eating out · today', '−£6.40'], ['TfL', 'Transport · yesterday', '−£8.20'], ['Salary', 'Income · 1 Dec', '+£2,450']];
page('look-budget.html', 'Money', { hue: 190, mood: 'dark', surface: 'cards', shape: 'soft', density: 'compact' }, 288,
  `<div class="eb">December · 21 days left</div><div class="tt">£1,240 left</div><div class="mt">£59 a day keeps you on track</div><div class="act">Add expense</div>`,
  `<div class="cd"><div class="sec"><span class="eyebrow">By category</span><span class="chip">1 over</span></div>
${cats.map(([n, s, b]) => `<div style="margin-top:12px"><div style="display:flex;justify-content:space-between;font-size:14px"><span class="rn">${n}</span><span class="rv" style="font-size:13px;color:${s > b ? 'oklch(.75 .15 30)' : 'var(--ink2)'}">£${s} / ${b}</span></div>
<div style="height:6px;border-radius:3px;background:var(--hair);margin-top:6px"><div style="height:6px;border-radius:3px;width:${Math.min(100, s / b * 100)}%;background:${s > b ? 'oklch(.7 .16 30)' : 'var(--accent)'}"></div></div></div>`).join('')}</div>
<div class="cd" style="padding-top:12px;padding-bottom:4px"><div class="sec" style="margin-bottom:2px"><span class="eyebrow">Recent</span><span class="eyebrow" style="color:var(--ink)">All ›</span></div>
${tx.slice(0, 3).map(([n, m, v]) => `<div class="row"><div><div class="rn">${n}</div><div class="rm">${m}</div></div><div class="rv" style="color:${v[0] === '+' ? 'var(--accent)' : 'var(--ink)'}">${v}</div></div>`).join('')}</div>`,
  ['Overview', 'Spending', 'Budgets']);
