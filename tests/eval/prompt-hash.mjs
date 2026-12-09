// Prints the SHA-256 (hex) of a system prompt, for ops_config.allowed_prompt_hashes.
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs          builder SYSTEM (kinds new, edit)
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs --chat   free chat FREE_CHAT_SYSTEM (kind chat)
import { promptHash } from '../../js/agent.js';
import { freeChatPromptHash } from '../../js/free-chat.js';
console.log(process.argv.includes('--chat') ? await freeChatPromptHash() : await promptHash());
