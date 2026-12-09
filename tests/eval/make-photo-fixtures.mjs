// Draws the three synthetic photos the AI quality test reads (tests/fixtures/import/photos/*.png): a receipt, a
// handwritten-style workout log and a printed bank table. Needs a browser: `npx playwright install chromium`, or
// CHROME_PATH=/usr/bin/google-chrome. No network. The drawings are deterministic (a seeded jitter stands in for handwriting),
// so running this again gives the same pictures. Expected rows for each are in tests/fixtures/import-quality.mjs.
//   node tests/eval/make-photo-fixtures.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/import/photos');
mkdirSync(out, { recursive: true });

// A small seeded random, so the "handwriting" is the same every run.
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const hand = (text, r) => [...text].map((ch) => (ch === ' ' ? '<span class="sp"> </span>' : `<span style="display:inline-block;transform:translateY(${(r() * 5 - 2.5).toFixed(1)}px) rotate(${(r() * 8 - 4).toFixed(1)}deg);margin-right:${(r() * 2).toFixed(1)}px">${ch}</span>`)).join('');

const RECEIPT = `<body style="margin:0;background:#d9d6cf"><div style="width:420px;margin:30px auto;padding:26px 28px;background:#fffefa;font:20px/1.5 'Courier New',monospace;color:#222;box-shadow:0 2px 10px #0003;transform:rotate(-0.6deg)">
<div style="text-align:center;font-weight:bold;font-size:26px">CORNER CAFE</div>
<div style="text-align:center">14 Mill Lane</div>
<div style="text-align:center;margin-bottom:10px">13 Mar 2024  08:42</div>
<div style="border-top:2px dashed #555;margin:8px 0"></div>
<div style="display:flex;justify-content:space-between"><span>Flat White</span><span>4.50</span></div>
<div style="display:flex;justify-content:space-between"><span>Almond Croissant</span><span>3.75</span></div>
<div style="display:flex;justify-content:space-between"><span>Sparkling Water</span><span>2.20</span></div>
<div style="border-top:2px dashed #555;margin:8px 0"></div>
<div style="display:flex;justify-content:space-between;font-weight:bold"><span>TOTAL</span><span>10.45</span></div>
<div style="text-align:center;margin-top:14px">Card ****4417</div>
<div style="text-align:center">Thank you!</div></div></body>`;

const logRows = [['4 Mar', 'Bench Press', '60', '8'], ['4 Mar', 'Squat', '80', '5'], ['6 Mar', 'Deadlift', '100', '3'], ['8 Mar', 'Overhead Press', '40', '10']];
const WORKOUT = (r) => `<body style="margin:0;background:#cfc9bb"><div style="width:560px;margin:24px auto;padding:22px 24px 30px 48px;background:repeating-linear-gradient(#fbf7e8 0 43px,#b9c9e4 43px 45px);border-left:3px solid #d46a6a;color:#1d2b64;font:italic 30px/45px Georgia,serif;transform:rotate(0.8deg);box-shadow:0 2px 10px #0003">
<div style="font-size:34px">${hand('Training log 2024', r)}</div>
<div style="display:grid;grid-template-columns:110px 1fr 70px 60px;column-gap:6px;font-size:22px;color:#4a5a90"><span>date</span><span>exercise</span><span>kg</span><span>reps</span></div>
${logRows.map((row) => `<div style="display:grid;grid-template-columns:110px 1fr 70px 60px;column-gap:6px">${row.map((c) => `<span>${hand(c, r)}</span>`).join('')}</div>`).join('')}
</div></body>`;

const BANK = `<body style="margin:0;background:#fff"><div style="width:640px;margin:20px auto;font:18px/1.4 Helvetica,Arial,sans-serif;color:#111">
<div style="font-size:24px;font-weight:bold;margin-bottom:4px">Everyday Account</div>
<div style="color:#666;margin-bottom:14px">Statement, March 2024</div>
<table style="border-collapse:collapse;width:100%"><tr style="background:#eef1f6;text-align:left"><th style="padding:8px 10px;border-bottom:2px solid #345">Date</th><th style="padding:8px 10px;border-bottom:2px solid #345">Description</th><th style="padding:8px 10px;border-bottom:2px solid #345;text-align:right">Amount</th></tr>
${[['13 Mar 2024', 'Corner Cafe', '-4.50'], ['15 Mar 2024', 'Payroll March', '2,150.00'], ['28 Feb 2024', 'Metro Pass', '-89.00'], ['16 Mar 2024', 'Grocery Market', '-234.56']].map((r, i) => `<tr style="background:${i % 2 ? '#f7f8fa' : '#fff'}"><td style="padding:8px 10px">${r[0]}</td><td style="padding:8px 10px">${r[1]}</td><td style="padding:8px 10px;text-align:right;font-variant-numeric:tabular-nums">${r[2]}</td></tr>`).join('')}
</table></div></body>`;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});
try {
  for (const [name, html, size] of [['receipt', RECEIPT, { width: 480, height: 420 }], ['workout-log', WORKOUT(rng(7)), { width: 600, height: 380 }], ['bank-table', BANK, { width: 680, height: 330 }]]) {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
    await page.setContent(html);
    await page.screenshot({ path: path.join(out, `${name}.png`), type: 'png' });
    await page.close();
    console.log(`wrote ${name}.png`);
  }
} finally { await browser.close(); }
