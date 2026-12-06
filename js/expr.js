// The calculator's expression language (OneBase 0.5.1). A hand-written tokenizer and recursive-descent parser build a small
// AST; a separate evaluator walks it. Nothing here uses eval, Function, with or property access on user text: names are looked
// up only in the set the caller allows and the env the caller builds (a null-prototype object, Object.hasOwn).
//
//   expr   = term (("+" | "-") term)*
//   term   = unary (("*" | "/") unary)*
//   unary  = ("-" | "+") unary | power
//   power  = primary ("^" unary)?            (right-associative; binds tighter than * and /; -2^2 is -4)
//   primary= number | name | call | "(" expr ")"
//   call   = fn "(" expr ("," expr)* ")"     fn: min max round floor ceil abs sqrt pow
//
// Limits: 200 characters, nesting depth 20, 64 nodes.

export const EXPR_MAX_LEN = 200;
export const EXPR_MAX_DEPTH = 20;
export const EXPR_MAX_NODES = 64;
// name -> [min args, max args]
export const EXPR_FUNCS = { min: [1, 8], max: [1, 8], round: [1, 2], floor: [1, 1], ceil: [1, 1], abs: [1, 1], sqrt: [1, 1], pow: [2, 2] };
const FUNC_NAMES = new Set(Object.keys(EXPR_FUNCS));

function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)/.exec(src.slice(i));
      toks.push({ k: 'num', v: Number(m[0]), pos: i + 1 });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      toks.push({ k: 'id', v: m[0], pos: i + 1 });
      i += m[0].length;
      continue;
    }
    if ('+-*/^(),'.includes(c)) { toks.push({ k: c, pos: i + 1 }); i++; continue; }
    return { error: `position ${i + 1}: unexpected character "${c}" (use numbers, names, + - * / ^, parentheses and commas)` };
  }
  toks.push({ k: 'end', pos: src.length + 1 });
  return { toks };
}

// parseExpr(src, names) -> { ast } | { error }. `names` (array or Set of strings) is every name the expression may use.
export function parseExpr(src, names = []) {
  if (typeof src !== 'string' || src.trim() === '') return { error: 'the expression is empty' };
  if (src.length > EXPR_MAX_LEN) return { error: `the expression is ${src.length} characters long; the limit is ${EXPR_MAX_LEN}` };
  const allowed = new Set(names);
  const list = [...allowed].join(', ');
  const t = tokenize(src);
  if (t.error) return { error: t.error };
  const toks = t.toks;
  let p = 0;
  let nodes = 0;
  const fail = (pos, msg) => { throw { msg: `position ${pos}: ${msg}` }; };
  const node = (n) => { if (++nodes > EXPR_MAX_NODES) fail(toks[Math.min(p, toks.length - 1)].pos, `the expression is too long (more than ${EXPR_MAX_NODES} parts); split it into two outputs`); return n; };
  const peek = () => toks[p];
  const show = (tk) => (tk.k === 'end' ? 'the end' : tk.k === 'num' ? `number ${tk.v}` : tk.k === 'id' ? `"${tk.v}"` : `"${tk.k}"`);
  // Depth counts brackets, function calls, unary signs and ^ chains that sit inside one another.
  let depth = 0;
  const nest = (fn) => { const tk = peek(); if (++depth > EXPR_MAX_DEPTH) fail(tk.pos, `too deeply nested (more than ${EXPR_MAX_DEPTH} levels)`); const r = fn(); depth--; return r; };

  const expr = () => {
    let l = term();
    while (peek().k === '+' || peek().k === '-') { const op = toks[p++].k; const r = term(); l = node({ t: 'bin', op, l, r }); }
    return l;
  };
  const term = () => {
    let l = unary();
    while (peek().k === '*' || peek().k === '/') { const op = toks[p++].k; const r = unary(); l = node({ t: 'bin', op, l, r }); }
    return l;
  };
  const unary = () => {
    if (peek().k === '-') { p++; return node({ t: 'neg', a: nest(unary) }); }
    if (peek().k === '+') { p++; return nest(unary); }
    return power();
  };
  const power = () => {
    const l = primary();
    if (peek().k === '^') { p++; const r = nest(unary); return node({ t: 'bin', op: '^', l, r }); }
    return l;
  };
  const primary = () => {
    const tk = peek();
    if (tk.k === 'num') { p++; return node({ t: 'num', v: tk.v }); }
    if (tk.k === '(') {
      p++;
      const e = nest(expr);
      if (peek().k !== ')') fail(peek().pos, `expected ")" but found ${show(peek())} (a "(" was never closed)`);
      p++;
      return e;
    }
    if (tk.k === 'id') {
      p++;
      if (peek().k === '(') {
        if (!FUNC_NAMES.has(tk.v)) fail(tk.pos, `unknown function "${tk.v}" (use one of: ${[...FUNC_NAMES].join(', ')})`);
        p++;
        const args = [];
        if (peek().k !== ')') {
          for (;;) {
            args.push(nest(expr));
            if (peek().k === ',') { p++; continue; }
            break;
          }
        }
        if (peek().k !== ')') fail(peek().pos, `expected ")" or "," but found ${show(peek())}`);
        p++;
        const [lo, hi] = EXPR_FUNCS[tk.v];
        if (args.length < lo || args.length > hi) fail(tk.pos, `${tk.v}() takes ${lo === hi ? lo : `${lo} to ${hi}`} argument${hi === 1 ? '' : 's'}, not ${args.length}`);
        if (tk.v === 'round' && args.length === 2) {
          const dg = args[1];
          if (dg.t !== 'num' || !Number.isInteger(dg.v) || dg.v < 0 || dg.v > 6) fail(tk.pos, 'round(x, digits): digits must be a whole number from 0 to 6');
        }
        return node({ t: 'call', f: tk.v, args });
      }
      if (!allowed.has(tk.v)) fail(tk.pos, `unknown name "${tk.v}" (${list ? `use one of: ${list}` : 'there are no names to use here'})`);
      return node({ t: 'name', n: tk.v });
    }
    fail(tk.pos, tk.k === 'end' ? 'the expression ends too early (a value is missing)' : `expected a number, a name or "(" but found ${show(tk)}`);
  };

  try {
    const ast = expr();
    if (peek().k !== 'end') {
      const tk = peek();
      fail(tk.pos, `unexpected ${show(tk)} (put an operator such as + - * / ^ between values)`);
    }
    return { ast };
  } catch (e) {
    if (e && typeof e.msg === 'string') return { error: e.msg };
    throw e;
  }
}

// Digits-aware rounding, halves away from zero ("round(1.005, 2)" is 1.01).
function roundTo(x, digits) {
  const a = Math.abs(x);
  if (!Number.isFinite(a) || a >= 1e15) return x;
  const s = String(a);
  const r = s.includes('e') ? Math.round(a * 10 ** digits) / 10 ** digits : Number(`${Math.round(Number(`${s}e${digits}`))}e-${digits}`);
  return x < 0 ? -r : r;
}

// evalExpr(ast, env) -> number | null. env: { name: number | null } (use a null-prototype object). null means "no answer":
// a blank input, a division by zero, or anything that is not a finite number.
export function evalExpr(ast, env) {
  const go = (n) => {
    switch (n.t) {
      case 'num': return n.v;
      case 'name': {
        if (!env || !Object.hasOwn(env, n.n)) return null;
        const v = env[n.n];
        return typeof v === 'number' && Number.isFinite(v) ? v : null;
      }
      case 'neg': { const a = go(n.a); return a === null ? null : -a; }
      case 'bin': {
        const l = go(n.l), r = go(n.r);
        if (l === null || r === null) return null;
        if (n.op === '+') return l + r;
        if (n.op === '-') return l - r;
        if (n.op === '*') return l * r;
        if (n.op === '/') return r === 0 ? null : l / r;
        return l ** r;
      }
      case 'call': {
        const a = [];
        for (const x of n.args) { const v = go(x); if (v === null) return null; a.push(v); }
        switch (n.f) {
          case 'min': return Math.min(...a);
          case 'max': return Math.max(...a);
          case 'round': return roundTo(a[0], a.length > 1 ? a[1] : 0);
          case 'floor': return Math.floor(a[0]);
          case 'ceil': return Math.ceil(a[0]);
          case 'abs': return Math.abs(a[0]);
          case 'sqrt': return Math.sqrt(a[0]);
          case 'pow': return a[0] ** a[1];
          default: return null;
        }
      }
      default: return null;
    }
  };
  const v = ast && typeof ast === 'object' ? go(ast) : null;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
