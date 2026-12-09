// Prints the SHA-256 (hex) of a system prompt, for ops_config.allowed_prompt_hashes.
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs          builder SYSTEM (kinds new, edit)
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --chat   free chat FREE_CHAT_SYSTEM (kind chat)
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --map    import mapper IMPORT_SYSTEM (kind map)
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --photo  photo reader PHOTO_SYSTEM (kind photo)
import { promptHash } from '../../js/agent.js';
import { freeChatPromptHash } from '../../js/free-chat.js';
import { importPromptHash } from '../../js/import-ai.js';
import { photoPromptHash } from '../../js/import-photo.js';
console.log(process.argv.includes('--photo') ? await photoPromptHash() : process.argv.includes('--map') ? await importPromptHash() : process.argv.includes('--chat') ? await freeChatPromptHash() : await promptHash());
