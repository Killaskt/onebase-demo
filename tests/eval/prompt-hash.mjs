// Prints the SHA-256 (hex) of the agent's system prompt, for ops_config.allowed_prompt_hashes.
//   node --import ./tests/setup.mjs tests/eval/prompt-hash.mjs
import { promptHash } from '../../js/agent.js';
console.log(await promptHash());
