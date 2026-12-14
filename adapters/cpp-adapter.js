// C++ language adapter using Wandbox (sequential, cached, 15s timeout) and Gemini with prepared-sample fallback.
import { fetchGeminiBugCandidates } from '../gemini.js';

const WANDBOX_URL = 'https://wandbox.org/api/compile.json';
const WANDBOX_TIMEOUT_MS = 15000;
const DIFFICULTY_COUNTS = { easy: 1, normal: 2, hard: 3 };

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

export function applyLineEdits(source, edits) {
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

    if (!apiKey) {
      return buildPreparedFallback({
        difficulty: level,
        seed,
        reason: 'No Gemini API key entered (C++ uses prepared sample without AI).',
      });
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
