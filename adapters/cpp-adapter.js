// C++ language adapter using Wandbox (sequential, cached, 15s timeout) and Gemini with prepared-sample fallback.
import { fetchGeminiBugCandidates } from '../gemini.js';

const WANDBOX_URL = 'https://wandbox.org/api/compile.json';
const WANDBOX_TIMEOUT_MS = 15000;
const DIFFICULTY_COUNTS = { easy: 1, normal: 2, hard: 3 };
const COUNT_TO_DIFFICULTY = { 1: 'easy', 2: 'normal', 3: 'hard' };
const COMPARISON_FLIPS = { '<': '<=', '<=': '<', '>': '>=', '>=': '>' };
const EQUALITY_FLIPS = { '==': '!=', '!=': '==' };
const ARITHMETIC_FLIPS = { '+': '-', '-': '+' };

export const CPP_SAMPLE_CODE = `#include <iostream>
#include <string>

int ticket_price(int age, bool is_member) {
    int base = 20;
    if (age < 12) {
        return 8;
    }
    if (is_member && age >= 65) {
        return 10;
    }
    if (age > 60) {
        return 14;
    }
    return base;
}

int main() {
    int age = 0;
    std::string member_str;
    if (!(std::cin >> age >> member_str)) {
        return 0;
    }
    bool is_member = (member_str == "yes");
    std::cout << ticket_price(age, is_member) << "\\n";
    return 0;
}
`;

export const CPP_SAMPLE_INPUTS = `11
no
---
12
no
---
65
yes
---
65
no
---
60
no
---
30
yes`;

const PREPARED_SAMPLE_BUGS = {
  easy: [
    {
      line: 6,
      kind: 'prepared sample',
      original: 'age < 12',
      mutated: 'age <= 12',
      explanation: 'Prepared sample: boundary error treats age 12 as a child.',
    },
  ],
  normal: [
    {
      line: 6,
      kind: 'prepared sample',
      original: 'age < 12',
      mutated: 'age <= 12',
      explanation: 'Prepared sample: boundary error treats age 12 as a child.',
    },
    {
      line: 9,
      kind: 'prepared sample',
      original: 'is_member && age >= 65',
      mutated: 'is_member || age >= 65',
      explanation: 'Prepared sample: logical OR gives all members the senior rate.',
    },
  ],
  hard: [
    {
      line: 6,
      kind: 'prepared sample',
      original: 'age < 12',
      mutated: 'age <= 12',
      explanation: 'Prepared sample: boundary error treats age 12 as a child.',
    },
    {
      line: 9,
      kind: 'prepared sample',
      original: 'is_member && age >= 65',
      mutated: 'is_member || age >= 65',
      explanation: 'Prepared sample: logical OR gives all members the senior rate.',
    },
    {
      line: 12,
      kind: 'prepared sample',
      original: 'age > 60',
      mutated: 'age >= 60',
      explanation: 'Prepared sample: boundary error includes age 60 in the senior bracket.',
    },
  ],
};

export function normalizeStdinBlocks(inputsText) {
  if (typeof inputsText !== 'string' || !inputsText.trim()) {
    return [''];
  }
  const blocks = inputsText.split(/^---\s*$/m).map((b) => b.replace(/^\r?\n|\r?\n$/g, ''));
  return blocks.some((b) => b.length > 0) ? blocks : [''];
}

export function normalizeCppSource(source) {
  if (typeof source !== 'string') {
    return source;
  }
  const clean = source
    .replace(/[\ufeff\u200b-\u200d\u2060]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ');

  const out = [];
  let i = 0;
  while (i < clean.length) {
    const ch = clean[i];
    if (ch === '/' && clean[i + 1] === '/') {
      const end = clean.indexOf('\n', i);
      if (end === -1) {
        out.push(clean.slice(i));
        break;
      }
      out.push(clean.slice(i, end));
      i = end;
      continue;
    }
    if (ch === '/' && clean[i + 1] === '*') {
      const end = clean.indexOf('*/', i + 2);
      if (end === -1) {
        out.push(clean.slice(i));
        break;
      }
      out.push(clean.slice(i, end + 2));
      i = end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out.push(ch);
      i += 1;
      while (i < clean.length) {
        const inner = clean[i];
        out.push(inner);
        i += 1;
        if (inner === '\\' && i < clean.length) {
          out.push(clean[i]);
          i += 1;
        } else if (inner === quote) {
          break;
        }
      }
      continue;
    }
    if (ch === '\u201c' || ch === '\u201d' || ch === '\u201e' || ch === '\u201f') {
      out.push('"');
    } else if (ch === '\u2018' || ch === '\u2019' || ch === '\u201a' || ch === '\u201b') {
      out.push("'");
    } else if (ch === '\u2212') {
      out.push('-');
    } else {
      out.push(ch);
    }
    i += 1;
  }
  return out.join('');
}

export function applyTextEdits(source, edits) {
  let out = source;
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  for (const edit of sorted) {
    out = out.slice(0, edit.start) + edit.mutated + out.slice(edit.end);
  }
  return out;
}

export function applyLineEdits(source, edits) {
  if (edits.every((e) => typeof e.start === 'number' && typeof e.end === 'number')) {
    return applyTextEdits(source, edits);
  }
  const lines = source.split('\n');
  for (const edit of edits) {
    const idx = edit.line - 1;
    if (idx < 0 || idx >= lines.length) {
      return null;
    }
    const pos = lines[idx].indexOf(edit.original);
    if (pos === -1) {
      return null;
    }
    lines[idx] =
      lines[idx].slice(0, pos) +
      edit.mutated +
      lines[idx].slice(pos + edit.original.length);
  }
  return lines.join('\n');
}

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function skipCppQuoted(source, startIdx, quote) {
  let i = startIdx + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    i += 1;
  }
  return source.length;
}

export function collectCppMutationSites(source) {
  const sites = [];
  const seen = new Set();

  function addSite(site) {
    const key = `${site.start}:${site.end}:${site.mutated}`;
    if (!seen.has(key)) {
      seen.add(key);
      sites.push(site);
    }
  }

  let i = 0;
  let line = 1;
  let atLineStart = true;
  let prevToken = '';
  let prevTokenType = ''; // 'ident' | 'num' | 'close' | 'op' | 'kw' | 'char'

  function countNewlines(from, to) {
    for (let k = from; k < to; k++) {
      if (source[k] === '\n') {
        line += 1;
      }
    }
  }

  while (i < source.length) {
    const ch = source[i];

    if (ch === '\n') {
      line += 1;
      i += 1;
      atLineStart = true;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1;
      continue;
    }

    // Preprocessor lines (#include, #define, etc.) — skip whole directive including line continuations.
    if (atLineStart && ch === '#') {
      while (i < source.length) {
        if (source[i] === '\n') {
          if (source[i - 1] !== '\\') {
            break;
          }
          line += 1;
        }
        i += 1;
      }
      prevToken = '';
      prevTokenType = '';
      continue;
    }
    atLineStart = false;

    // Line comments
    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i + 2);
      if (nl === -1) {
        break;
      }
      i = nl;
      continue;
    }

    // Block comments
    if (ch === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      const next = close === -1 ? source.length : close + 2;
      countNewlines(i, next);
      i = next;
      continue;
    }

    // C++ raw string literals R"delim(...)delim"
    if (ch === 'R' && source[i + 1] === '"') {
      const paren = source.indexOf('(', i + 2);
      if (paren !== -1) {
        const delim = source.slice(i + 2, paren);
        const endMarker = `)${delim}"`;
        const endIdx = source.indexOf(endMarker, paren + 1);
        const next = endIdx === -1 ? source.length : endIdx + endMarker.length;
        countNewlines(i, next);
        i = next;
        prevToken = '"';
        prevTokenType = 'char';
        continue;
      }
    }

    // String / char literals
    if (ch === '"' || ch === "'") {
      const next = skipCppQuoted(source, i, ch);
      countNewlines(i, next);
      i = next;
      prevToken = ch;
      prevTokenType = 'char';
      continue;
    }

    // Identifiers and print-statement exclusion (std::cout, std::cerr, cout, cerr, printf, fprintf, puts)
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < source.length && isIdentPart(source[j])) {
        j += 1;
      }
      const ident = source.slice(i, j);
      const lookahead = source.slice(j, j + 16);
      const isStdStream =
        ident === 'std' && /^\s*::\s*(?:cout|cerr|clog)\b/.test(lookahead);
      const isDirectPrintCall =
        (ident === 'printf' || ident === 'fprintf' || ident === 'puts') &&
        /^\s*\(/.test(lookahead);
      const isDirectCout =
        (ident === 'cout' || ident === 'cerr') &&
        prevToken !== '::' &&
        /^\s*<</.test(lookahead);

      if (isStdStream || isDirectPrintCall || isDirectCout) {
        // Skip to terminating ';' while keeping line counts accurate and respecting strings/comments.
        let k = j;
        while (k < source.length) {
          const c = source[k];
          if (c === '\n') {
            line += 1;
            k += 1;
          } else if (c === '"' || c === "'") {
            const next = skipCppQuoted(source, k, c);
            countNewlines(k, next);
            k = next;
          } else if (c === '/' && source[k + 1] === '/') {
            const nl = source.indexOf('\n', k + 2);
            k = nl === -1 ? source.length : nl;
          } else if (c === '/' && source[k + 1] === '*') {
            const close = source.indexOf('*/', k + 2);
            const next = close === -1 ? source.length : close + 2;
            countNewlines(k, next);
            k = next;
          } else if (c === ';') {
            k += 1;
            break;
          } else {
            k += 1;
          }
        }
        i = k;
        prevToken = ';';
        prevTokenType = 'op';
        continue;
      }

      if (ident === 'true' || ident === 'false') {
        prevTokenType = 'num';
      } else if (ident === 'return' || ident === 'case' || ident === 'throw') {
        prevTokenType = 'kw';
      } else {
        prevTokenType = 'ident';
      }
      prevToken = ident;
      i = j;
      continue;
    }

    // Negative integer literal (-123) in unary position (e.g. `return -1;` or `= -5`)
    if (
      ch === '-' &&
      source[i + 1] >= '0' &&
      source[i + 1] <= '9' &&
      prevTokenType !== 'ident' &&
      prevTokenType !== 'num' &&
      prevTokenType !== 'close' &&
      prevTokenType !== 'char'
    ) {
      let j = i + 1;
      while (j < source.length && source[j] >= '0' && source[j] <= '9') {
        j += 1;
      }
      const nextCh = source[j] || '';
      const isPlainInt = nextCh !== '.' && !isIdentStart(nextCh);
      if (isPlainInt) {
        const orig = source.slice(i, j);
        const val = Number.parseInt(orig, 10);
        if (Number.isSafeInteger(val)) {
          for (const delta of [-1, 1]) {
            addSite({
              kind: 'off_by_one',
              line,
              start: i,
              end: j,
              original: orig,
              mutated: String(val + delta),
            });
          }
        }
        i = j;
        prevToken = orig;
        prevTokenType = 'num';
        continue;
      }
    }

    // Positive integer literal
    if (ch >= '0' && ch <= '9') {
      let j = i + 1;
      while (j < source.length && isIdentPart(source[j])) {
        j += 1;
      }
      const raw = source.slice(i, j);
      const isPlainDecimal =
        /^\d+$/.test(raw) && source[i - 1] !== '.' && source[j] !== '.';
      if (isPlainDecimal) {
        const val = Number.parseInt(raw, 10);
        if (Number.isSafeInteger(val)) {
          for (const delta of [-1, 1]) {
            addSite({
              kind: 'off_by_one',
              line,
              start: i,
              end: j,
              original: raw,
              mutated: String(val + delta),
            });
          }
        }
      }
      i = j;
      prevToken = raw;
      prevTokenType = 'num';
      continue;
    }

    // Skip shift/compound/arrow/inc/scope tokens cleanly
    const three = source.slice(i, i + 3);
    if (three === '<<=' || three === '>>=' || three === '<=>') {
      i += 3;
      prevToken = three;
      prevTokenType = 'op';
      continue;
    }
    const two = source.slice(i, i + 2);
    if (two === '<<' || two === '>>' || two === '->' || two === '++' || two === '--' || two === '+=' || two === '-=' || two === '*=' || two === '/=' || two === '::') {
      i += 2;
      prevToken = two;
      prevTokenType = 'op';
      continue;
    }

    if (two === '&&' || two === '||') {
      addSite({
        kind: 'boolean',
        line,
        start: i,
        end: i + 2,
        original: two,
        mutated: two === '&&' ? '||' : '&&',
      });
      i += 2;
      prevToken = two;
      prevTokenType = 'op';
      continue;
    }

    if (two in EQUALITY_FLIPS) {
      addSite({
        kind: 'equality',
        line,
        start: i,
        end: i + 2,
        original: two,
        mutated: EQUALITY_FLIPS[two],
      });
      i += 2;
      prevToken = two;
      prevTokenType = 'op';
      continue;
    }

    if (two in COMPARISON_FLIPS) {
      addSite({
        kind: 'comparison',
        line,
        start: i,
        end: i + 2,
        original: two,
        mutated: COMPARISON_FLIPS[two],
      });
      i += 2;
      prevToken = two;
      prevTokenType = 'op';
      continue;
    }

    if (ch in COMPARISON_FLIPS) {
      const skipTemplateAngle =
        prevToken === 'template' ||
        prevToken === 'vector' ||
        prevToken === 'map' ||
        prevToken === 'set' ||
        prevToken === 'pair' ||
        /_cast$/.test(prevToken);
      if (!skipTemplateAngle) {
        addSite({
          kind: 'comparison',
          line,
          start: i,
          end: i + 1,
          original: ch,
          mutated: COMPARISON_FLIPS[ch],
        });
      }
      i += 1;
      prevToken = ch;
      prevTokenType = 'op';
      continue;
    }

    if (ch in ARITHMETIC_FLIPS) {
      const isBinary =
        prevTokenType === 'ident' || prevTokenType === 'num' || prevTokenType === 'close';
      if (isBinary) {
        let mutated = ARITHMETIC_FLIPS[ch];
        const prevCh = source[i - 1] || '';
        const nextCh = source[i + 1] || '';
        if (prevCh === '+' || prevCh === '-' || nextCh === '+' || nextCh === '-') {
          mutated = ` ${mutated} `;
        }
        addSite({
          kind: 'arithmetic',
          line,
          start: i,
          end: i + 1,
          original: ch,
          mutated,
        });
      }
      i += 1;
      prevToken = ch;
      prevTokenType = 'op';
      continue;
    }

    if (ch === ')' || ch === ']') {
      prevToken = ch;
      prevTokenType = 'close';
    } else {
      prevToken = ch;
      prevTokenType = 'op';
    }
    i += 1;
  }

  return sites;
}

export function parseWandboxResult(raw) {
  const status = String(raw?.status ?? '');
  const signal = String(raw?.signal ?? '');
  const compilerErr = String(raw?.compiler_error || raw?.compiler_message || '').trim();
  const stdout = String(raw?.program_output ?? '');
  const stderr = String(raw?.program_error ?? '');

  // If exit code is non-zero with compiler errors and no runtime output/signal, treat as compile failure.
  const isCompileError =
    status !== '0' &&
    !signal &&
    stdout === '' &&
    stderr === '' &&
    compilerErr.length > 0;

  if (isCompileError) {
    return { status: 'compile_error', compilerError: compilerErr, stdout: '' };
  }
  if (status !== '0' || signal) {
    return {
      status: 'runtime_error',
      exitCode: status,
      signal,
      stdout,
      stderr,
    };
  }
  return { status: 'ok', stdout };
}

export function formatCppOutcome(outcome) {
  if (outcome.status === 'compile_error') {
    return `Compile Error:\n${outcome.compilerError}`;
  }
  if (outcome.status === 'runtime_error') {
    const reason = outcome.signal ? `signal ${outcome.signal}` : `exit ${outcome.exitCode}`;
    const tail = outcome.stderr ? `${reason}: ${outcome.stderr}` : reason;
    return outcome.stdout ? `${outcome.stdout}\n[${tail}]` : `[${tail}]`;
  }
  return outcome.stdout !== '' ? outcome.stdout : '(no output)';
}

export function outcomesEqual(a, b) {
  if (a.status !== b.status) {
    return false;
  }
  if (a.status === 'runtime_error') {
    return a.stdout === b.stdout && a.exitCode === b.exitCode && a.signal === b.signal;
  }
  return a.stdout === b.stdout;
}

function seededRng(seed) {
  let state = (Number.isInteger(seed) ? seed : Date.now()) >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function pickSplits(total, seed) {
  if (total < 3) {
    return [{ visible: Array.from({ length: total }, (_, i) => i), hidden: [] }];
  }
  const hiddenCount = Math.max(1, Math.min(total - 2, Math.floor(total / 3)));
  const rng = seededRng(seed);
  const splits = [];
  const seen = new Set();

  for (let attempt = 0; attempt < 12; attempt++) {
    const indices = Array.from({ length: total }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const hidden = indices.slice(0, hiddenCount).sort((a, b) => a - b);
    const key = hidden.join(',');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const hiddenSet = new Set(hidden);
    const visible = Array.from({ length: total }, (_, i) => i).filter((i) => !hiddenSet.has(i));
    splits.push({ visible, hidden });
  }
  return splits;
}

export function createCppAdapter({ fetchImpl = fetch } = {}) {
  const compileCache = new Map();
  const compileErrorCache = new Map();
  let queue = Promise.resolve();

  function enqueue(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  async function compileAndRunOne(code, stdin) {
    if (compileErrorCache.has(code)) {
      return compileErrorCache.get(code);
    }
    const cacheKey = JSON.stringify([code, stdin]);
    if (compileCache.has(cacheKey)) {
      return compileCache.get(cacheKey);
    }

    return enqueue(async () => {
      if (compileErrorCache.has(code)) {
        return compileErrorCache.get(code);
      }
      if (compileCache.has(cacheKey)) {
        return compileCache.get(cacheKey);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), WANDBOX_TIMEOUT_MS);

      try {
        const response = await fetchImpl(WANDBOX_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            compiler: 'gcc-head',
            code,
            stdin,
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Wandbox returned HTTP ${response.status}.`);
        }

        const raw = await response.json();
        const parsed = parseWandboxResult(raw);

        if (parsed.status === 'compile_error') {
          compileErrorCache.set(code, parsed);
        } else {
          if (compileCache.size > 200) {
            compileCache.clear();
          }
          compileCache.set(cacheKey, parsed);
        }
        return parsed;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new Error('Wandbox timed out after 15 seconds.');
        }
        throw new Error(
          `Wandbox request failed (check internet connection): ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      } finally {
        clearTimeout(timer);
      }
    });
  }

  async function validateCandidateSingle(source, rawItem, blocks, origOutcomes) {
    if (!rawItem || typeof rawItem !== 'object') {
      return null;
    }
    const { line, original, replacement, explanation } = rawItem;
    const lines = source.split('\n');

    if (!Number.isInteger(line) || line < 1 || line > lines.length) {
      return null;
    }
    if (
      typeof original !== 'string' ||
      original.length === 0 ||
      original.includes('\n') ||
      original.includes('\r')
    ) {
      return null;
    }
    if (
      typeof replacement !== 'string' ||
      replacement === original ||
      replacement.includes('\n') ||
      replacement.includes('\r')
    ) {
      return null;
    }
    if (!lines[line - 1].includes(original)) {
      return null;
    }

    const edit = {
      line,
      kind: 'ai',
      original,
      mutated: replacement,
      explanation: typeof explanation === 'string' ? explanation.trim() : '',
    };
    const mutatedCode = applyLineEdits(source, [edit]);
    if (!mutatedCode) {
      return null;
    }

    // Stop early on compile error or the first changed output to keep Wandbox calls low.
    for (let i = 0; i < blocks.length; i++) {
      const outcome = await compileAndRunOne(mutatedCode, blocks[i]);
      if (outcome.status === 'compile_error') {
        return null;
      }
      if (!outcomesEqual(outcome, origOutcomes[i])) {
        return edit;
      }
    }
    return null;
  }

  async function evaluateCombo(source, edits, blocks, origOutcomes, visibleIndices) {
    const mutatedCode = applyLineEdits(source, edits);
    if (!mutatedCode) {
      return null;
    }
    const visibleOutcomes = [];
    let failsVisible = false;

    for (const idx of visibleIndices) {
      const outcome = await compileAndRunOne(mutatedCode, blocks[idx]);
      if (outcome.status === 'compile_error') {
        return null;
      }
      if (!outcomesEqual(outcome, origOutcomes[idx])) {
        failsVisible = true;
      }
      visibleOutcomes.push(outcome);
    }

    if (!failsVisible) {
      return null;
    }
    return { mutatedCode, visibleOutcomes };
  }

  async function buildPreparedFallback({ difficulty, seed, reason }) {
    const level = difficulty in DIFFICULTY_COUNTS ? difficulty : 'easy';
    const bugs = PREPARED_SAMPLE_BUGS[level];
    const blocks = normalizeStdinBlocks(CPP_SAMPLE_INPUTS);

    const origOutcomes = [];
    for (const block of blocks) {
      const res = await compileAndRunOne(CPP_SAMPLE_CODE, block);
      if (res.status === 'compile_error') {
        return {
          ok: false,
          error_code: 'compile_error',
          error: res.compilerError,
        };
      }
      origOutcomes.push(res);
    }

    const splits = pickSplits(blocks.length, seed);
    for (const split of splits) {
      const combo = await evaluateCombo(
        CPP_SAMPLE_CODE,
        bugs,
        blocks,
        origOutcomes,
        split.visible
      );
      if (combo) {
        return {
          ok: true,
          source_engine: 'prepared',
          difficulty: level,
          bug_count: bugs.length,
          seed,
          compare_mode: 'stdout',
          original_source: CPP_SAMPLE_CODE,
          mutated_source: combo.mutatedCode,
          bugs,
          visible_inputs: split.visible.map((i) => blocks[i]),
          hidden_inputs: split.hidden.map((i) => blocks[i]),
          expected_texts: split.visible.map((i) => formatCppOutcome(origOutcomes[i])),
          mutated_texts: combo.visibleOutcomes.map(formatCppOutcome),
          notice: `${reason} Loaded prepared sample (${level}).`,
        };
      }
    }

    return {
      ok: false,
      error_code: 'no_possible_mutation',
      error: 'Prepared sample did not produce a visible failure on Wandbox.',
    };
  }

  async function evaluateRuleCombo(source, linesOrder, byLine, targetCount, blocks, origOutcomes, visibleIndices) {
    const chosen = [];

    async function backtrack(startIdx) {
      if (chosen.length === targetCount) {
        const combo = await evaluateCombo(source, chosen, blocks, origOutcomes, visibleIndices);
        if (combo) {
          return { chosen: [...chosen], ...combo };
        }
        return null;
      }

      const remaining = targetCount - chosen.length;
      for (let idx = startIdx; idx <= linesOrder.length - remaining; idx++) {
        const line = linesOrder[idx];
        for (const site of byLine.get(line)) {
          chosen.push(site);
          const found = await backtrack(idx + 1);
          if (found) {
            return found;
          }
          chosen.pop();
        }
      }
      return null;
    }

    return backtrack(0);
  }

  async function mutateWithRules({ source, blocks, origOutcomes, difficulty, seed }) {
    const candidates = collectCppMutationSites(source);
    if (candidates.length === 0) {
      return {
        ok: false,
        error_code: 'no_possible_mutation',
        error: 'No possible mutation sites found in this C++ program.',
      };
    }

    const effective = [];
    for (const site of candidates) {
      const mutatedCode = applyTextEdits(source, [site]);
      let changed = false;
      for (let i = 0; i < blocks.length; i++) {
        const outcome = await compileAndRunOne(mutatedCode, blocks[i]);
        if (outcome.status === 'compile_error') {
          changed = false;
          break;
        }
        if (!outcomesEqual(outcome, origOutcomes[i])) {
          changed = true;
          break;
        }
      }
      if (changed) {
        effective.push(site);
      }
    }

    if (effective.length === 0) {
      return {
        ok: false,
        error_code: 'no_possible_mutation',
        error: "No possible C++ mutation changed the program's output.",
      };
    }

    const rng = seededRng(seed);
    const byLine = new Map();
    for (const site of effective) {
      if (!byLine.has(site.line)) {
        byLine.set(site.line, []);
      }
      byLine.get(site.line).push(site);
    }
    for (const group of byLine.values()) {
      for (let i = group.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [group[i], group[j]] = [group[j], group[i]];
      }
    }

    const linesOrder = Array.from(byLine.keys());
    for (let i = linesOrder.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [linesOrder[i], linesOrder[j]] = [linesOrder[j], linesOrder[i]];
    }

    const targetCount = DIFFICULTY_COUNTS[difficulty];
    const splits = pickSplits(blocks.length, seed);

    if (linesOrder.length >= targetCount) {
      for (const split of splits) {
        const found = await evaluateRuleCombo(
          source,
          linesOrder,
          byLine,
          targetCount,
          blocks,
          origOutcomes,
          split.visible
        );
        if (found) {
          const sortedBugs = [...found.chosen].sort((a, b) => a.line - b.line || a.start - b.start);
          return {
            ok: true,
            source_engine: 'rules',
            difficulty,
            bug_count: sortedBugs.length,
            seed,
            compare_mode: 'stdout',
            original_source: source,
            mutated_source: found.mutatedCode,
            bugs: sortedBugs.map((b) => ({
              line: b.line,
              kind: b.kind,
              original: b.original,
              mutated: b.mutated,
            })),
            visible_inputs: split.visible.map((i) => blocks[i]),
            hidden_inputs: split.hidden.map((i) => blocks[i]),
            expected_texts: split.visible.map((i) => formatCppOutcome(origOutcomes[i])),
            mutated_texts: found.visibleOutcomes.map(formatCppOutcome),
            notice: 'Planted by C++ rule-based engine and compiled on Wandbox.',
          };
        }
      }
    }

    for (let fallback = Math.min(targetCount - 1, linesOrder.length); fallback >= 1; fallback--) {
      for (const split of splits) {
        const found = await evaluateRuleCombo(
          source,
          linesOrder,
          byLine,
          fallback,
          blocks,
          origOutcomes,
          split.visible
        );
        if (found) {
          const suggested = COUNT_TO_DIFFICULTY[fallback];
          return {
            ok: false,
            error_code: 'insufficient_mutations',
            suggested_difficulty: suggested,
            available_bugs: fallback,
            error: `Too few distinct mutation places for ${difficulty} (${targetCount} bugs). Try ${suggested} (${fallback} bug${fallback > 1 ? 's' : ''}).`,
          };
        }
      }
    }

    return {
      ok: false,
      error_code: 'no_possible_mutation',
      error: 'No possible C++ mutation changed a visible run.',
    };
  }

  async function mutate({ source, inputsText, difficulty, seed, apiKey, onNotice }) {
    const level = typeof difficulty === 'string' ? difficulty.trim().toLowerCase() : '';
    if (!(level in DIFFICULTY_COUNTS)) {
      return {
        ok: false,
        error_code: 'invalid_difficulty',
        error: `Unknown difficulty '${difficulty}'.`,
      };
    }

    source = normalizeCppSource(source);
    if (!source || !source.trim()) {
      return buildPreparedFallback({
        difficulty: level,
        seed,
        reason: 'No C++ program entered.',
      });
    }

    if (!/\bmain\s*\(/.test(source)) {
      return {
        ok: false,
        error_code: 'no_main',
        error: 'C++ program must define main() and read inputs from stdin.',
      };
    }

    const blocks = normalizeStdinBlocks(inputsText);
    onNotice?.('Compiling original C++ program on Wandbox...');
    const origOutcomes = [];
    for (const block of blocks) {
      const out = await compileAndRunOne(source, block);
      if (out.status === 'compile_error') {
        return {
          ok: false,
          error_code: 'compile_error',
          error: `Original C++ code failed to compile:\n${out.compilerError}`,
        };
      }
      origOutcomes.push(out);
    }

    if (!apiKey) {
      onNotice?.('Planting C++ rule mutations and verifying on Wandbox...');
      return mutateWithRules({ source, blocks, origOutcomes, difficulty: level, seed });
    }

    onNotice?.('Asking Gemini (gemini-3.5-flash-lite) for C++ bugs...');
    const aiReply = await fetchGeminiBugCandidates({
      apiKey,
      source,
      inputsText,
      difficulty: level,
      language: 'cpp',
    });

    if (!aiReply.ok) {
      return buildPreparedFallback({
        difficulty: level,
        seed,
        reason: aiReply.reason,
      });
    }

    onNotice?.('Checking Gemini C++ candidates on Wandbox...');
    const targetCount = DIFFICULTY_COUNTS[level];
    const byLine = new Map();

    for (const item of aiReply.candidates) {
      const accepted = await validateCandidateSingle(source, item, blocks, origOutcomes);
      if (!accepted) {
        continue;
      }
      if (!byLine.has(accepted.line)) {
        byLine.set(accepted.line, accepted);
      }
      // Stop compiling extra candidates once we have targetCount + 1 distinct lines.
      if (byLine.size >= targetCount + 1) {
        break;
      }
    }

    const lineEdits = Array.from(byLine.values());
    if (lineEdits.length < targetCount) {
      return buildPreparedFallback({
        difficulty: level,
        seed,
        reason: `Gemini produced ${lineEdits.length} valid C++ bug(s); need ${targetCount} for ${level}.`,
      });
    }

    const splits = pickSplits(blocks.length, seed);
    const chosen = lineEdits.slice(0, targetCount).sort((a, b) => a.line - b.line);

    for (const split of splits) {
      const combo = await evaluateCombo(source, chosen, blocks, origOutcomes, split.visible);
      if (combo) {
        return {
          ok: true,
          source_engine: 'ai',
          difficulty: level,
          bug_count: chosen.length,
          seed,
          compare_mode: 'stdout',
          original_source: source,
          mutated_source: combo.mutatedCode,
          bugs: chosen,
          visible_inputs: split.visible.map((i) => blocks[i]),
          hidden_inputs: split.hidden.map((i) => blocks[i]),
          expected_texts: split.visible.map((i) => formatCppOutcome(origOutcomes[i])),
          mutated_texts: combo.visibleOutcomes.map(formatCppOutcome),
          notice: 'Planted by Gemini (gemini-3.5-flash-lite) and compiled on Wandbox.',
        };
      }
    }

    return buildPreparedFallback({
      difficulty: level,
      seed,
      reason: 'Combined Gemini C++ bugs did not change visible output.',
    });
  }

  async function run({ candidateSource, originalSource, visibleInputs, hiddenInputs }) {
    candidateSource = normalizeCppSource(candidateSource || '');
    originalSource = normalizeCppSource(originalSource || '');
    if (!/\bmain\s*\(/.test(candidateSource)) {
      return {
        ok: false,
        error_code: 'no_main',
        error: 'C++ program must define main().',
      };
    }

    const allBlocks = [...visibleInputs, ...hiddenInputs];
    const candOutcomes = [];

    for (const block of allBlocks) {
      const res = await compileAndRunOne(candidateSource, block);
      if (res.status === 'compile_error') {
        return {
          ok: false,
          error_code: 'compile_error',
          compiler_error: res.compilerError,
          error: `Compiler Error:\n${res.compilerError}`,
        };
      }
      candOutcomes.push(res);
    }

    const origOutcomes = [];
    for (const block of allBlocks) {
      origOutcomes.push(await compileAndRunOne(originalSource, block));
    }

    const visibleResults = visibleInputs.map((block, i) => ({
      input_block: block,
      passed: outcomesEqual(candOutcomes[i], origOutcomes[i]),
      expected: formatCppOutcome(origOutcomes[i]),
      actual: formatCppOutcome(candOutcomes[i]),
    }));

    const hiddenTotal = hiddenInputs.length;
    let hiddenPassed = 0;
    for (let i = visibleInputs.length; i < allBlocks.length; i++) {
      if (outcomesEqual(candOutcomes[i], origOutcomes[i])) {
        hiddenPassed += 1;
      }
    }
    const hiddenFailed = hiddenTotal - hiddenPassed;

    return {
      ok: true,
      passed_all: visibleResults.every((r) => r.passed) && hiddenFailed === 0,
      visible_results: visibleResults,
      hidden_total: hiddenTotal,
      hidden_passed: hiddenPassed,
      hidden_failed: hiddenFailed,
    };
  }

  return {
    id: 'cpp',
    isReady: () => true,
    start: () => {},
    mutate,
    run,
  };
}
