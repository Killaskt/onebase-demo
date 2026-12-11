// Prints the SHA-256 (hex) of a system prompt, for ops_config.allowed_prompt_hashes.
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs          builder, every tier (kinds new, edit): one
//                                                                       "<tier> <hash>" line each; all three must be allowed
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --tier haiku|sonnet|opus   one tier's builder prompt
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --chat   free chat FREE_CHAT_SYSTEM (kind chat)
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --map    import mapper IMPORT_SYSTEM (kind map)
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --photo  photo reader PHOTO_SYSTEM (kind photo)
// 0.18.0 stage 3: the builder has one fixed system prompt per toolkit tier (js/agent.js SYSTEMS).
import { promptHash, promptHashes } from '../../js/agent.js';
import { freeChatPromptHash } from '../../js/free-chat.js';
import { importPromptHash } from '../../js/import-ai.js';
import { photoPromptHash } from '../../js/import-photo.js';

const args = process.argv.slice(2);
const tierAt = args.indexOf('--tier');
if (args.includes('--photo')) console.log(await photoPromptHash());
else if (args.includes('--map')) console.log(await importPromptHash());
else if (args.includes('--chat')) console.log(await freeChatPromptHash());
else if (tierAt >= 0) {
  const tier = args[tierAt + 1];
  if (!['haiku', 'sonnet', 'opus'].includes(tier)) { console.error('--tier takes haiku, sonnet or opus'); process.exit(1); }
  console.log(await promptHash(tier));
} else for (const [tier, hash] of Object.entries(await promptHashes())) console.log(`${tier} ${hash}`);
