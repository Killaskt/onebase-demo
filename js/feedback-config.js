// Where feedback is uploaded: one POST to the OneBase feedback function. The URL is public and
// is not a secret; the function holds the privileges server-side, so the app carries no key.
// Nothing is uploaded until the person accepts the opt-in prompt. Set endpoint to '' to keep
// feedback on this device only. Automated runs (tests) ignore it unless window.__obFeedbackConfig
// is set; see docs/feedback-setup.md.
export const FEEDBACK = { endpoint: 'https://xrtzwckkpvloidagaswn.supabase.co/functions/v1/feedback' };
