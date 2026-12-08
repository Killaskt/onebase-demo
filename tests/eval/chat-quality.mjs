// D5 quality test for the agent chat: does a model pick the right tool with valid input for 10 prompts?
// Default: fake mode. A recorded model replays the expected call, so this checks the app side and prints request sizes
// and an estimated cost per model. No network, no spend.
// Live mode (spends money, never in CI): node --import ./tests/setup.mjs tests/eval/chat-quality.mjs --live --model haiku
//   One request per prompt (first step only, max_tokens 150, effort low): 10 requests per model. Needs ANTHROPIC_API_KEY.
//   The key is never printed.
import { IDBFactory } from 'fake-indexeddb';
import * as db from '../../js/db.js';
import { runChat, CHAT_MODEL, BUILD_MODEL } from '../../js/chat.js';
import { checkInput, splitName, availableTools } from '../../js/tools.js';
import { seedGym, fakeModel, use, say, testHost, CHAT_EVAL } from '../fixtures/chat-tools.mjs';

const args = process.argv.slice(2);
const live = args.includes('--live');
const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'haiku';
const MODEL = model === 'sonnet' ? BUILD_MODEL : CHAT_MODEL;
// Approximate list prices per million tokens (input, output), USD.
const PRICE = { [CHAT_MODEL]: [1, 5], [BUILD_MODEL]: [3, 15] };

if (live && (process.env.CI || !process.env.ANTHROPIC_API_KEY)) { console.error('Live mode needs ANTHROPIC_API_KEY and must not run in CI.'); process.exit(2); }

async function fresh() {
  globalThis.indexedDB = new IDBFactory(); db.setWritable(false); await db.claimWriter(); await db.openFromStore(); db.setWritable(true);
  return seedGym({ n: 3 });
}

let pass = 0; let inTok = 0; let outTok = 0;
for (const [prompt, expected, input] of CHAT_EVAL) {
  const g = await fresh();
  const realFetch = globalThis.fetch;
  let fake = null;
  if (live) {
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      body.model = MODEL; body.max_tokens = Math.min(body.max_tokens, 150); body.output_config = { effort: 'low' };
      return realFetch(url, { ...init, body: JSON.stringify(body) });
    };
  } else fake = fakeModel([use(expected, input), say('done')]);
  let picked = null; let ok = false;
  try {
    const host = testHost(() => [g], { consent: async () => false });
    const spy = { ...host, call: async (name, inp) => { picked = { name, inp }; return { content: 'Recorded.', isError: false }; } };
    const out = await runChat({ messages: [], userText: prompt, host: spy, key: process.env.ANTHROPIC_API_KEY || 'fake', maxSteps: 1 });
    for (const u of out.usage) { inTok += u.input_tokens || 0; outTok += u.output_tokens || 0; }
    if (!live) inTok += out.tokens.reduce((a, b) => a + b, 0);
    if (picked && picked.name === expected) {
      const { tool } = splitName(picked.name);
      const t = availableTools(g).find((x) => x.name === tool);
      ok = picked.name.startsWith('onebase__') || !checkInput(t, picked.inp).error;
    }
  } catch (e) { console.log(`  error: ${e.message}`); } finally { if (fake) fake.restore(); globalThis.fetch = realFetch; }
  if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${prompt}  ->  ${picked ? picked.name : '(no tool)'}`);
}
const [pi, po] = PRICE[MODEL];
const cost = (inTok * pi + outTok * po) / 1e6;
console.log(`\n${live ? 'live' : 'fake'} ${MODEL}: ${pass}/${CHAT_EVAL.length} right tool with valid input; ~${inTok} input tokens, ${outTok} output tokens; ~$${cost.toFixed(4)}${live ? '' : ' if it had been live (input only)'}`);
