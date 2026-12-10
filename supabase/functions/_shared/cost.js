// One place for token counts, prompt caching and cost maths, used by every kind (new, edit, chat, map, photo).
// Plain JavaScript with Web APIs only (Deno and Node tests: tests/unit/server-cost.test.mjs).
//
// Anthropic reports usage as three disjoint input counts: input_tokens (not cached), cache_creation_input_tokens
// (written to the 5-minute cache) and cache_read_input_tokens (read from it). Prices are USD per million tokens:
//   in            plain input
//   cache_read    optional, default 0.1 x in
//   cache_write   optional, default 1.25 x in (5-minute TTL)
//   out           output

// The system prompt as one text block marked for the 5-minute ephemeral cache. The text is the client's text, unchanged
// (the allowed_prompt_hashes check runs on the string before this is built).
export const cachedSystem = (text) => [{ type: 'text', text, cache_control: { type: 'ephemeral' } }];

const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

// From an Anthropic usage object: { plain, read, write, total }. `total` is what the server has always recorded as
// "input tokens" (plain + cache writes + cache reads).
export function tokenCounts(u) {
  const x = u || {};
  const plain = n(x.input_tokens); const write = n(x.cache_creation_input_tokens); const read = n(x.cache_read_input_tokens);
  return { plain, read, write, total: plain + read + write };
}

// The usage object sent back to the app (non-streamed kinds): input_tokens keeps meaning the total; cache counts are
// added only when there are some.
export function appUsage(u) {
  const c = tokenCounts(u);
  return {
    input_tokens: c.total, output_tokens: n(u && u.output_tokens),
    ...(c.read ? { cache_read_input_tokens: c.read } : {}), ...(c.write ? { cache_creation_input_tokens: c.write } : {}),
  };
}

// Counts back from an appUsage object (so handlers can cost what the filters return).
export function countsOfAppUsage(a) {
  const read = n(a.cache_read_input_tokens); const write = n(a.cache_creation_input_tokens);
  return { plain: Math.max(0, n(a.input_tokens) - read - write), read, write, total: n(a.input_tokens) };
}

// A price entry usable for costing: positive in and out. (Cache fields are optional.)
export const validPrice = (p) => !!p && Number(p.in) > 0 && Number(p.out) > 0;

// USD for one call. Throws on an unusable price (callers check validPrice before calling Anthropic).
export function usageCost(price, counts, outTokens) {
  if (!validPrice(price)) throw new Error('no price');
  const pin = Number(price.in);
  const pread = Number(price.cache_read) > 0 ? Number(price.cache_read) : 0.1 * pin;
  const pwrite = Number(price.cache_write) > 0 ? Number(price.cache_write) : 1.25 * pin;
  return (counts.plain * pin + counts.read * pread + counts.write * pwrite + n(outTokens) * Number(price.out)) / 1e6;
}
