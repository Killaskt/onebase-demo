// Where feedback is uploaded. Leave url and anonKey empty to keep feedback on this device only.
// To turn uploads on for a specific deploy, create js/feedback-config.local.js (gitignored —
// never commit it) as described in docs/feedback-setup.md and the README. GitHub Pages does
// not upload unless that override is deliberately added to the deployed tree.
export const FEEDBACK = { url: '', anonKey: '', table: 'feedback', bucket: 'feedback' };
