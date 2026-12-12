// Release guards that used to be checked by hand (they run in CI with the unit tests).
// 1. Every system prompt the app sends to the free server has its hash in supabase/allowed-prompt-hashes.json (the mirror
//    of ops_config.allowed_prompt_hashes). A changed prompt that isn't allow-listed makes free AI fail with prompt_not_allowed.
// 2. js/version.js VERSION and the sw.js CACHE name agree (a mismatch breaks the offline update).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { promptHashes } from '../../js/agent.js';
import { freeChatPromptHash } from '../../js/free-chat.js';
import { importPromptHash } from '../../js/import-ai.js';
import { photoPromptHash } from '../../js/import-photo.js';
import { VERSION } from '../../js/version.js';

const allowed = new Set(JSON.parse(readFileSync(new URL('../../supabase/allowed-prompt-hashes.json', import.meta.url), 'utf8')).hashes);
const fix = 'Allow-list it on the server first (.claude/skills/onebase-ai-deploy), then add it to supabase/allowed-prompt-hashes.json.';

describe('release guards', () => {
  test('every builder tier prompt hash is allow-listed', async () => {
    for (const [tier, hash] of Object.entries(await promptHashes())) assert.ok(allowed.has(hash), `builder ${tier} prompt ${hash} is not allow-listed. ${fix}`);
  });
  test('the free chat, import mapping and photo prompt hashes are allow-listed', async () => {
    const more = { chat: await freeChatPromptHash(), map: await importPromptHash(), photo: await photoPromptHash() };
    for (const [kind, hash] of Object.entries(more)) assert.ok(allowed.has(hash), `${kind} prompt ${hash} is not allow-listed. ${fix}`);
  });
  test('VERSION matches the sw.js CACHE name', () => {
    const m = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8').match(/const CACHE = 'onebase-([0-9.]+)'/);
    assert.ok(m, 'sw.js has no CACHE line');
    assert.equal(m[1], VERSION, `sw.js CACHE is onebase-${m[1]} but js/version.js VERSION is ${VERSION}: bump both together.`);
  });
});
