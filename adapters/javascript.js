// JavaScript language adapter: parses with pinned Acorn from CDN, mutates exact text spans, and runs in js-worker.js.
import { fetchGeminiBugCandidates } from '../gemini.js';

const ACORN_CDN_URL = 'https://cdn.jsdelivr.net/npm/acorn@8.19.2/+esm';
const EXECUTION_TIMEOUT_MS = 3000;

const DIFFICULTY_COUNTS = { easy: 1, normal: 2, hard: 3 };
const COUNT_TO_DIFFICULTY = { 1: 'easy', 2: 'normal', 3: 'hard' };
const COMPARISON_FLIPS = { '<': '<=', '<=': '<', '>': '>=', '>=': '>' };
const EQUALITY_FLIPS = { '===': '!==', '!==': '===', '==': '!=', '!=': '==' };
const ARITHMETIC_FLIPS = { '+': '-', '-': '+' };

export const JS_SAMPLE_CODE = `function ticketPrice(age, isMember) {
  const base = 20;
  if (age < 12) {
    return 8;
  }
  if (isMember && age >= 65) {
    return 10;
  }
  if (age > 60) {
    return 14;
  }
  return base;
}

const age = Number(input());
const member = input().trim() === "yes";
console.log(ticketPrice(age, member));
`;

export const JS_SAMPLE_INPUTS = `11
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

export function normalizeStdinBlocks(inputs) {
  if (inputs === null || inputs === undefined) {
    return [''];
  }
  if (Array.isArray(inputs)) {
    const copied = inputs.map((b) => String(b));
    return copied.length > 0 ? copied : [''];
  }
  if (typeof inputs === 'string') {
    if (!inputs.trim()) {
      return [''];
    }
    const blocks = inputs.split(/^---\s*$/m).map((b) => b.replace(/^\r?\n|\r?\n$/g, ''));
    return blocks.some((b) => b.length > 0) ? blocks : [''];
  }
  throw new TypeError('inputs must be null, a string, or an array of stdin strings.');
}

function blankJsComments(segment) {
  // Replace // and /* */ comments with equal-length spaces so character offsets stay intact.
  const chars = segment.split('');
  let i = 0;
  while (i < chars.length) {
    if (chars[i] === '/' && chars[i + 1] === '/') {
      while (i < chars.length && chars[i] !== '\n' && chars[i] !== '\r') {
        chars[i] = ' ';
        i += 1;
      }
    } else if (chars[i] === '/' && chars[i + 1] === '*') {
      chars[i] = ' ';
      chars[i + 1] = ' ';
      i += 2;
      while (i < chars.length && !(chars[i] === '*' && chars[i + 1] === '/')) {
        if (chars[i] !== '\n' && chars[i] !== '\r') {
          chars[i] = ' ';
        }
        i += 1;
      }
      if (i + 1 < chars.length) {
        chars[i] = ' ';
        chars[i + 1] = ' ';
        i += 2;
      }
    } else {
      i += 1;
    }
  }
  return chars.join('');
}

function findOperatorSpan(source, gapStart, gapEnd, regex) {
  const cleaned = blankJsComments(source.slice(gapStart, gapEnd));
  const match = regex.exec(cleaned);
  if (!match) {
    return null;
  }
  const start = gapStart + match.index;
  const end = start + match[0].length;
  return { start, end, original: source.slice(start, end) };
}

function walkAst(node, visit, skipChildren = false) {
  if (!node || typeof node !== 'object') {
    return;
  }
  const shouldSkip = visit(node) === false;
  if (shouldSkip || skipChildren) {
    return;
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') {
      continue;
    }
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) {
        if (child && typeof child.type === 'string') {
          walkAst(child, visit);
        }
      }
    } else if (value && typeof value.type === 'string') {
      walkAst(value, visit);
    }
  }
}

function extractPatternNames(pattern, out) {
  if (!pattern) {
    return;
  }
  if (pattern.type === 'Identifier') {
    out.push(pattern.name);
  } else if (pattern.type === 'ArrayPattern') {
    for (const el of pattern.elements) {
      extractPatternNames(el, out);
    }
  } else if (pattern.type === 'ObjectPattern') {
    for (const prop of pattern.properties) {
      extractPatternNames(prop.type === 'RestElement' ? prop.argument : prop.value, out);
    }
  } else if (pattern.type === 'AssignmentPattern') {
    extractPatternNames(pattern.left, out);
  } else if (pattern.type === 'RestElement') {
    extractPatternNames(pattern.argument, out);
  }
}

function collectTopLevelVarNames(ast) {
  const names = [];
  for (const stmt of ast.body) {
    if (stmt.type === 'VariableDeclaration') {
      for (const decl of stmt.declarations) {
        extractPatternNames(decl.id, names);
      }
    }
  }
  return Array.from(new Set(names));
}

const JS_SMART_CHAR_MAP = {
  '\u201c': '"',
  '\u201d': '"',
  '\u201e': '"',
  '\u201f': '"',
  '\u2018': "'",
  '\u2019': "'",
  '\u201a': "'",
  '\u201b': "'",
  '\u2212': '-',
};

function replaceJsSmartCharsOutsideStrings(source) {
  let out = '';
  let quote = null;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        i += 1;
        out += source[i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      if (nl === -1) {
        out += source.slice(i);
        break;
      }
      out += source.slice(i, nl);
      i = nl - 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close === -1) {
        out += source.slice(i);
        break;
      }
      out += source.slice(i, close + 2);
      i = close + 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }
    out += JS_SMART_CHAR_MAP[ch] || ch;
  }
  return out;
}

export function normalizeJsSource(source) {
  if (typeof source !== 'string') {
    return source;
  }
  const cleaned = source
    .replace(/[\ufeff\u200b-\u200d\u2060]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ');
  return replaceJsSmartCharsOutsideStrings(cleaned);
}

function instrumentLoopGuards(ast, source) {
  const patches = [];
  walkAst(ast, (node) => {
    if (node.type === 'WhileStatement' || node.type === 'DoWhileStatement') {
      if (node.test) {
        patches.push({
          start: node.test.start,
          end: node.test.end,
          text: `(__sabTick(),(${source.slice(node.test.start, node.test.end)}))`,
        });
      }
    } else if (node.type === 'ForStatement') {
      if (node.test) {
        patches.push({
          start: node.test.start,
          end: node.test.end,
          text: `(__sabTick(),(${source.slice(node.test.start, node.test.end)}))`,
        });
      } else {
        const searchStart = node.init ? node.init.end : source.indexOf('(', node.start) + 1;
        const searchEnd = node.body ? node.body.start : source.length;
        const cleaned = blankJsComments(source.slice(searchStart, searchEnd));
        const semiRel = cleaned.indexOf(';');
        if (semiRel !== -1) {
          const insertPos = searchStart + semiRel + 1;
          patches.push({
            start: insertPos,
            end: insertPos,
            text: '(__sabTick(), true)',
          });
        }
      }
    }
    return true;
  });
  if (patches.length === 0) {
    return source;
  }
  patches.sort((a, b) => b.start - a.start);
  let out = source;
  for (const p of patches) {
    out = out.slice(0, p.start) + p.text + out.slice(p.end);
  }
  return out;
}

function parseAndValidateJs(acorn, rawSource) {
  if (typeof rawSource !== 'string' || !rawSource.trim()) {
    return {
      ast: null,
      source: '',
      error: {
        ok: false,
        error_code: 'nothing_to_compare',
        error: 'Nothing to compare: script is empty.',
      },
    };
  }

  const source = normalizeJsSource(rawSource);
  let ast;
  try {
    ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
  } catch (err) {
    // Check if it failed because the user wrote ES import/export syntax so we report unsupported_import clearly.
    try {
      const modAst = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
      const hasImportOrExport = modAst.body.some(
        (n) =>
          n.type === 'ImportDeclaration' ||
          n.type === 'ExportNamedDeclaration' ||
          n.type === 'ExportDefaultDeclaration' ||
          n.type === 'ExportAllDeclaration'
      );
      if (hasImportOrExport) {
        return {
          ast: null,
          source,
          error: {
            ok: false,
            error_code: 'unsupported_import',
            error: 'Unsupported import/export statement in browser sandbox script.',
          },
        };
      }
    } catch {
      // Genuine syntax error; report original parser message.
    }

    return {
      ast: null,
      source,
      error: {
        ok: false,
        error_code: 'syntax_error',
        error: `Syntax error: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }

  let blockedImport = null;
  walkAst(ast, (node) => {
    if (node.type === 'ImportExpression') {
      blockedImport = `Dynamic import() on line ${node.loc?.start?.line ?? '?'} is not supported.`;
      return false;
    }
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'Identifier' &&
      node.callee.name === 'require'
    ) {
      blockedImport = `require() on line ${node.loc?.start?.line ?? '?'} is not supported.`;
      return false;
    }
    return true;
  });

  if (blockedImport) {
    return {
      ast: null,
      source,
      error: {
        ok: false,
        error_code: 'unsupported_import',
        error: blockedImport,
      },
    };
  }

  return { ast, source, error: null };
}

function collectMutationSites(ast, source) {
  const sites = [];
  const seen = new Set();

  function addSite(site) {
    const key = `${site.start}:${site.end}:${site.mutated}`;
    if (!seen.has(key)) {
      seen.add(key);
      sites.push(site);
    }
  }

  walkAst(ast, (node) => {
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'MemberExpression' &&
      node.callee.object?.type === 'Identifier' &&
      node.callee.object.name === 'console'
    ) {
      return false;
    }

    if (node.type === 'BinaryExpression' && node.operator in COMPARISON_FLIPS) {
      const found = findOperatorSpan(source, node.left.end, node.right.start, /<=|>=|<|>/);
      if (found) {
        addSite({
          kind: 'comparison',
          line: node.left.loc?.end?.line ?? node.loc?.start?.line ?? 1,
          start: found.start,
          end: found.end,
          original: found.original,
          mutated: COMPARISON_FLIPS[found.original],
          explanation: '',
        });
      }
      return true;
    }

    if (node.type === 'BinaryExpression' && node.operator in EQUALITY_FLIPS) {
      const found = findOperatorSpan(source, node.left.end, node.right.start, /===|!==|==|!=/);
      if (found) {
        addSite({
          kind: 'equality',
          line: node.left.loc?.end?.line ?? node.loc?.start?.line ?? 1,
          start: found.start,
          end: found.end,
          original: found.original,
          mutated: EQUALITY_FLIPS[found.original],
          explanation: '',
        });
      }
      return true;
    }

    if (node.type === 'BinaryExpression' && node.operator in ARITHMETIC_FLIPS) {
      const found = findOperatorSpan(source, node.left.end, node.right.start, /[+-]/);
      if (found) {
        let mutated = ARITHMETIC_FLIPS[found.original];
        const prevCh = found.start > 0 ? source[found.start - 1] : '';
        const nextCh = found.end < source.length ? source[found.end] : '';
        if (prevCh === '+' || prevCh === '-' || nextCh === '+' || nextCh === '-') {
          mutated = ` ${mutated} `;
        }
        addSite({
          kind: 'arithmetic',
          line: node.left.loc?.end?.line ?? node.loc?.start?.line ?? 1,
          start: found.start,
          end: found.end,
          original: found.original,
          mutated,
          explanation: '',
        });
      }
      return true;
    }

    if (node.type === 'LogicalExpression' && (node.operator === '&&' || node.operator === '||')) {
      const found = findOperatorSpan(source, node.left.end, node.right.start, /&&|\|\|/);
      if (found) {
        addSite({
          kind: 'boolean',
          line: node.left.loc?.end?.line ?? node.loc?.start?.line ?? 1,
          start: found.start,
          end: found.end,
          original: found.original,
          mutated: found.original === '&&' ? '||' : '&&',
          explanation: '',
        });
      }
      return true;
    }

    // Handle negative integer literals (-n) as a single site to avoid '--1' syntax issues.
    if (
      node.type === 'UnaryExpression' &&
      node.operator === '-' &&
      node.prefix &&
      node.argument?.type === 'Literal' &&
      typeof node.argument.value === 'number' &&
      Number.isInteger(node.argument.value) &&
      typeof node.argument.raw === 'string' &&
      !node.argument.raw.includes('.') &&
      !/[eE]/.test(node.argument.raw)
    ) {
      const val = -node.argument.value;
      const orig = source.slice(node.start, node.end);
      for (const delta of [-1, 1]) {
        addSite({
          kind: 'off_by_one',
          line: node.loc?.start?.line ?? 1,
          start: node.start,
          end: node.end,
          original: orig,
          mutated: String(val + delta),
          explanation: '',
        });
      }
      return false;
    }

    if (
      node.type === 'Literal' &&
      typeof node.value === 'number' &&
      Number.isInteger(node.value) &&
      typeof node.raw === 'string' &&
      !node.raw.includes('.') &&
      !/[eE]/.test(node.raw)
    ) {
      const orig = source.slice(node.start, node.end);
      for (const delta of [-1, 1]) {
        addSite({
          kind: 'off_by_one',
          line: node.loc?.start?.line ?? 1,
          start: node.start,
          end: node.end,
          original: orig,
          mutated: String(node.value + delta),
          explanation: '',
        });
      }
      return true;
    }

    return true;
  });

  return sites;
}

function applyTextEdits(source, edits) {
  let out = source;
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  for (const edit of sorted) {
    out = out.slice(0, edit.start) + edit.mutated + out.slice(edit.end);
  }
  return out;
}

function valuesEqual(a, b) {
  if (a === b) {
    return true;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (a.__sab_type || b.__sab_type) {
    return a.__sab_type === b.__sab_type && a.value === b.value;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => valuesEqual(item, b[i]))
    );
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  return keysA.every((k) => Object.hasOwn(b, k) && valuesEqual(a[k], b[k]));
}

export function runsEqual(a, b, compareVars) {
  if (a.status !== b.status) {
    return false;
  }
  if (a.status === 'error') {
    return a.error_type === b.error_type && a.stdout === b.stdout;
  }
  if (a.stdout !== b.stdout) {
    return false;
  }
  if (compareVars) {
    const va = a.vars || {};
    const vb = b.vars || {};
    const keysA = Object.keys(va);
    const keysB = Object.keys(vb);
    if (keysA.length !== keysB.length) {
      return false;
    }
    return keysA.every((k) => Object.hasOwn(vb, k) && valuesEqual(va[k], vb[k]));
  }
  return true;
}

function formatRunOutput(out, compareMode) {
  if (out.status === 'error') {
    const err = `${out.error_type}: ${out.message}`;
    return out.stdout ? `${out.stdout}\n[${err}]` : err;
  }
  if (compareMode === 'vars') {
    const vars = out.vars || {};
    const keys = Object.keys(vars).sort();
    if (keys.length === 0) {
      return '(no variables)';
    }
    return keys
      .map((k) => {
        const v = vars[k];
        if (v && typeof v === 'object' && v.__sab_type) {
          return `${k}=${v.__sab_type === 'bigint' ? `${v.value}n` : v.__sab_type}`;
        }
        return `${k}=${JSON.stringify(v)}`;
      })
      .join(', ');
  }
  return out.stdout !== '' ? out.stdout : '(no output)';
}

function seededRng(seed) {
  let state = (Number.isInteger(seed) ? seed : Date.now()) >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function pickSplitCandidates(total, rng) {
  if (total < 3) {
    return [{ visible: Array.from({ length: total }, (_, i) => i), hidden: [] }];
  }
  const hiddenCount = Math.max(1, Math.min(total - 2, Math.floor(total / 3)));
  const splits = [];
  const seen = new Set();

  for (let attempt = 0; attempt < 12; attempt++) {
    const indices = Array.from({ length: total }, (_, i) => i);
    shuffleInPlace(indices, rng);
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

function createWorkerRunner(onStateChange) {
  let worker = null;
  let nextId = 1;
  let pending = null;

  function startWorker() {
    if (worker) {
      worker.terminate();
    }
    worker = new Worker('./js-worker.js', { type: 'module' });

    worker.onmessage = (event) => {
      const msg = event.data;
      if (pending && msg.id === pending.id) {
        const { resolve, reject, timer } = pending;
        clearTimeout(timer);
        pending = null;
        onStateChange?.();
        if (msg.type === 'result') {
          resolve(msg.outputs);
        } else {
          reject(new Error(msg.error || 'JavaScript worker failed.'));
        }
      }
    };

    worker.onerror = (err) => {
      if (pending) {
        const { reject, timer } = pending;
        clearTimeout(timer);
        pending = null;
        reject(new Error(err.message || 'JavaScript worker crashed.'));
      }
      startWorker();
      onStateChange?.();
    };
  }

  return function runBatch(source, blocks, varNames) {
    if (!worker) {
      startWorker();
    }
    if (pending) {
      return Promise.reject(new Error('JavaScript worker is busy.'));
    }

    return new Promise((resolve, reject) => {
      const id = nextId++;
      onStateChange?.();

      const timer = setTimeout(() => {
        pending = null;
        // Hard-kill hung JS execution after 3 seconds and respawn a clean worker.
        startWorker();
        onStateChange?.();
        reject(new Error('Timed out after 3 seconds (possible infinite loop). Worker restarted.'));
      }, EXECUTION_TIMEOUT_MS);

      pending = { id, resolve, reject, timer };
      worker.postMessage({
        id,
        type: 'run_batch',
        payload: { source, blocks, varNames },
      });
    });
  };
}

export function createJavascriptAdapter({
  acornLoader = null,
  runBatchImpl = null,
  aiFetcher = fetchGeminiBugCandidates,
  onStateChange = null,
} = {}) {
  let cachedAcorn = null;
  const runBatch = runBatchImpl || createWorkerRunner(onStateChange);

  async function getAcorn() {
    if (cachedAcorn) {
      return cachedAcorn;
    }
    if (acornLoader) {
      cachedAcorn = await acornLoader();
      return cachedAcorn;
    }
    const mod = await import(/* @vite-ignore */ ACORN_CDN_URL);
    cachedAcorn = mod.default || mod;
    return cachedAcorn;
  }

  async function validateBaseline(acorn, rawSource, blocks) {
    const { ast, source, error } = parseAndValidateJs(acorn, rawSource);
    if (error) {
      return { error };
    }

    const varNames = collectTopLevelVarNames(ast);
    const guardedSource = instrumentLoopGuards(ast, source);
    const firstRuns = await runBatch(guardedSource, blocks, varNames);
    const secondRuns = await runBatch(guardedSource, blocks, varNames);

    if (
      blocks.length === 1 &&
      blocks[0] === '' &&
      firstRuns.every(
        (r) => r.status === 'error' && String(r.message || '').includes('no more stdin lines')
      )
    ) {
      return {
        error: {
          ok: false,
          error_code: 'eof_needs_stdin',
          error:
            'Program called input() but no test inputs were provided. Add stdin lines under TEST INPUTS.',
        },
      };
    }

    const hasStdoutOrErr = firstRuns.some((r) => r.status === 'error' || r.stdout !== '');
    const compareVars = !hasStdoutOrErr;

    if (compareVars && firstRuns.every((r) => Object.keys(r.vars || {}).length === 0)) {
      return {
        error: {
          ok: false,
          error_code: 'nothing_to_compare',
          error:
            'Nothing to compare: script produced no console output, no exceptions, and no top-level variables.',
        },
      };
    }

    for (let i = 0; i < firstRuns.length; i++) {
      if (!runsEqual(firstRuns[i], secondRuns[i], compareVars)) {
        return {
          error: {
            ok: false,
            error_code: 'nondeterministic_output',
            error:
              'Output changed between two runs of the original script (non-deterministic code cannot be verified).',
          },
        };
      }
    }

    return { ast, source, varNames, firstRuns, compareVars };
  }

  async function findCombo(
    acorn,
    source,
    blocks,
    firstRuns,
    compareVars,
    linesOrder,
    byLine,
    targetCount,
    visibleIndices
  ) {
    const chosen = [];

    async function backtrack(startIdx) {
      if (chosen.length === targetCount) {
        const mutatedSource = applyTextEdits(source, chosen);
        const { ast, error } = parseAndValidateJs(acorn, mutatedSource);
        if (error || !ast) {
          return null;
        }
        const varNames = collectTopLevelVarNames(ast);
        const guarded = instrumentLoopGuards(ast, mutatedSource);
        let runs;
        try {
          runs = await runBatch(guarded, blocks, varNames);
        } catch {
          return null;
        }
        if (runs.some((r) => r.limit_hit)) {
          return null;
        }
        if (visibleIndices.some((i) => !runsEqual(runs[i], firstRuns[i], compareVars))) {
          return { chosen: [...chosen], mutatedSource, runs };
        }
        return null;
      }

      const remaining = targetCount - chosen.length;
      for (let idx = startIdx; idx <= linesOrder.length - remaining; idx++) {
        const line = linesOrder[idx];
        for (const site of byLine.get(line)) {
          chosen.push(site);
          const result = await backtrack(idx + 1);
          if (result) {
            return result;
          }
          chosen.pop();
        }
      }
      return null;
    }

    return backtrack(0);
  }

  async function mutateWithRules({ acorn, source, blocks, baseline, difficulty, seed }) {
    const { ast, firstRuns, compareVars } = baseline;
    const candidates = collectMutationSites(ast, source);
    if (candidates.length === 0) {
      return {
        ok: false,
        error_code: 'no_possible_mutation',
        error: 'No possible mutation sites found in this script.',
      };
    }

    const effective = [];
    for (const site of candidates) {
      const singleSource = applyTextEdits(source, [site]);
      const { ast: singleAst, error: parseErr } = parseAndValidateJs(acorn, singleSource);
      if (parseErr || !singleAst) {
        continue;
      }
      const varNames = collectTopLevelVarNames(singleAst);
      const guarded = instrumentLoopGuards(singleAst, singleSource);
      let runs;
      try {
        runs = await runBatch(guarded, blocks, varNames);
      } catch {
        continue;
      }
      if (runs.some((r) => r.limit_hit)) {
        continue;
      }
      if (runs.some((r, i) => !runsEqual(r, firstRuns[i], compareVars))) {
        effective.push(site);
      }
    }

    if (effective.length === 0) {
      return {
        ok: false,
        error_code: 'no_possible_mutation',
        error: "No possible mutation changed the script's output or top-level state.",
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
      shuffleInPlace(group, rng);
    }

    const linesOrder = Array.from(byLine.keys());
    shuffleInPlace(linesOrder, rng);

    const targetCount = DIFFICULTY_COUNTS[difficulty];
    const splits = pickSplitCandidates(blocks.length, rng);

    if (linesOrder.length >= targetCount) {
      for (const split of splits) {
        const found = await findCombo(
          acorn,
          source,
          blocks,
          firstRuns,
          compareVars,
          linesOrder,
          byLine,
          targetCount,
          split.visible
        );
        if (found) {
          const sortedBugs = [...found.chosen].sort((a, b) => a.line - b.line || a.start - b.start);
          const mode = compareVars ? 'vars' : 'stdout';
          return {
            ok: true,
            source_engine: 'rules',
            difficulty,
            bug_count: sortedBugs.length,
            seed,
            compare_mode: mode,
            original_source: source,
            mutated_source: found.mutatedSource,
            bugs: sortedBugs.map((b) => ({
              line: b.line,
              kind: b.kind,
              original: b.original,
              mutated: b.mutated,
            })),
            visible_inputs: split.visible.map((i) => blocks[i]),
            hidden_inputs: split.hidden.map((i) => blocks[i]),
            expected_texts: split.visible.map((i) => formatRunOutput(firstRuns[i], mode)),
            mutated_texts: split.visible.map((i) => formatRunOutput(found.runs[i], mode)),
          };
        }
      }
    }

    for (let fallback = Math.min(targetCount - 1, linesOrder.length); fallback >= 1; fallback--) {
      for (const split of splits) {
        const found = await findCombo(
          acorn,
          source,
          blocks,
          firstRuns,
          compareVars,
          linesOrder,
          byLine,
          fallback,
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
      error: 'No possible mutation changed a visible run.',
    };
  }

  async function mutateWithAi({ acorn, source, blocks, baseline, candidates, difficulty, seed }) {
    if (!Array.isArray(candidates)) {
      return {
        ok: false,
        error_code: 'insufficient_ai_bugs',
        accepted_count: 0,
        error: 'AI reply was not a list of candidate bugs.',
      };
    }

    const { firstRuns, compareVars } = baseline;
    const rawLines = source.split('\n');
    const lineStarts = [0];
    for (let i = 0; i < rawLines.length; i++) {
      lineStarts.push(lineStarts[i] + rawLines[i].length + 1);
    }

    const accepted = [];
    const seenSpans = new Set();

    for (const item of candidates) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const { line, original, replacement, explanation } = item;
      if (!Number.isInteger(line) || line < 1 || line > rawLines.length) {
        continue;
      }
      if (
        typeof original !== 'string' ||
        !original ||
        original.includes('\n') ||
        original.includes('\r')
      ) {
        continue;
      }
      if (
        typeof replacement !== 'string' ||
        replacement === original ||
        replacement.includes('\n') ||
        replacement.includes('\r')
      ) {
        continue;
      }

      const lineText = rawLines[line - 1];
      const idx = lineText.indexOf(original);
      if (idx === -1) {
        continue;
      }

      const start = lineStarts[line - 1] + idx;
      const end = start + original.length;
      const spanKey = `${start}:${end}:${replacement}`;
      if (seenSpans.has(spanKey)) {
        continue;
      }
      seenSpans.add(spanKey);

      const site = {
        kind: 'ai',
        line,
        start,
        end,
        original,
        mutated: replacement,
        explanation: typeof explanation === 'string' ? explanation.trim() : '',
      };

      const singleSource = applyTextEdits(source, [site]);
      const { ast: singleAst, error: parseErr } = parseAndValidateJs(acorn, singleSource);
      if (parseErr || !singleAst) {
        continue;
      }
      const varNames = collectTopLevelVarNames(singleAst);
      const guarded = instrumentLoopGuards(singleAst, singleSource);
      let runs;
      try {
        runs = await runBatch(guarded, blocks, varNames);
      } catch {
        continue;
      }
      if (runs.some((r) => r.limit_hit)) {
        continue;
      }
      if (runs.some((r, i) => !runsEqual(r, firstRuns[i], compareVars))) {
        accepted.push(site);
      }
    }

    const rng = seededRng(seed);
    const byLine = new Map();
    for (const site of accepted) {
      if (!byLine.has(site.line)) {
        byLine.set(site.line, []);
      }
      byLine.get(site.line).push(site);
    }
    for (const group of byLine.values()) {
      shuffleInPlace(group, rng);
    }

    const linesOrder = Array.from(byLine.keys());
    shuffleInPlace(linesOrder, rng);

    const targetCount = DIFFICULTY_COUNTS[difficulty];
    const splits = pickSplitCandidates(blocks.length, rng);

    if (linesOrder.length >= targetCount) {
      for (const split of splits) {
        const found = await findCombo(
          acorn,
          source,
          blocks,
          firstRuns,
          compareVars,
          linesOrder,
          byLine,
          targetCount,
          split.visible
        );
        if (found) {
          const sortedBugs = [...found.chosen].sort((a, b) => a.line - b.line || a.start - b.start);
          const mode = compareVars ? 'vars' : 'stdout';
          return {
            ok: true,
            source_engine: 'ai',
            difficulty,
            bug_count: sortedBugs.length,
            seed,
            compare_mode: mode,
            original_source: source,
            mutated_source: found.mutatedSource,
            bugs: sortedBugs.map((b) => ({
              line: b.line,
              kind: b.kind,
              original: b.original,
              mutated: b.mutated,
              explanation: b.explanation,
            })),
            visible_inputs: split.visible.map((i) => blocks[i]),
            hidden_inputs: split.hidden.map((i) => blocks[i]),
            expected_texts: split.visible.map((i) => formatRunOutput(firstRuns[i], mode)),
            mutated_texts: split.visible.map((i) => formatRunOutput(found.runs[i], mode)),
          };
        }
      }
    }

    return {
      ok: false,
      error_code: 'insufficient_ai_bugs',
      accepted_count: byLine.size,
      error: `AI produced ${byLine.size} usable bug line(s), need ${targetCount} for ${difficulty}.`,
    };
  }

  async function mutate({ source, inputsText, difficulty = 'easy', seed = null, apiKey = '', onNotice }) {
    const level = typeof difficulty === 'string' ? difficulty.trim().toLowerCase() : '';
    if (!(level in DIFFICULTY_COUNTS)) {
      return {
        ok: false,
        error_code: 'invalid_difficulty',
        error: `Unknown difficulty '${difficulty}': choose easy, normal, or hard.`,
      };
    }

    let acorn;
    try {
      acorn = await getAcorn();
    } catch (err) {
      return {
        ok: false,
        error_code: 'parser_load_error',
        error: `Failed to load Acorn parser: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    const blocks = normalizeStdinBlocks(inputsText);
    const baseline = await validateBaseline(acorn, source, blocks);
    if (baseline.error) {
      return baseline.error;
    }

    const normalizedSource = baseline.source;
    let res = null;
    let notice = 'Planted by JavaScript rule-based engine (no Gemini API key entered).';

    if (apiKey) {
      onNotice?.('Asking Gemini (gemini-3.5-flash-lite) for JavaScript bugs...');
      const aiReply = await aiFetcher({
        apiKey,
        source: normalizedSource,
        inputsText: typeof inputsText === 'string' ? inputsText : blocks.join('\n---\n'),
        difficulty: level,
        language: 'javascript',
      });

      if (aiReply.ok) {
        const aiRes = await mutateWithAi({
          acorn,
          source: normalizedSource,
          blocks,
          baseline,
          candidates: aiReply.candidates,
          difficulty: level,
          seed,
        });
        if (aiRes.ok) {
          res = aiRes;
          notice = 'Planted by Gemini (gemini-3.5-flash-lite) and verified in JavaScript worker.';
        } else {
          notice = `${aiRes.error} Fell back to the rule-based engine.`;
        }
      } else {
        notice = `${aiReply.reason} Using rule-based engine.`;
      }
    }

    if (!res) {
      res = await mutateWithRules({
        acorn,
        source: normalizedSource,
        blocks,
        baseline,
        difficulty: level,
        seed,
      });
    }

    return { ...res, notice };
  }

  async function run({ candidateSource, originalSource, visibleInputs, hiddenInputs, compareMode }) {
    const acorn = await getAcorn();
    const { ast: candAst, source: cleanCand, error: parseErr } = parseAndValidateJs(
      acorn,
      candidateSource
    );
    if (parseErr) {
      return parseErr;
    }

    const allBlocks = [...visibleInputs, ...hiddenInputs];
    const candVarNames = collectTopLevelVarNames(candAst);
    const guardedCand = instrumentLoopGuards(candAst, cleanCand);
    const { ast: origAst, source: cleanOrig } = parseAndValidateJs(acorn, originalSource);
    const origVarNames = origAst ? collectTopLevelVarNames(origAst) : [];
    const guardedOrig = origAst ? instrumentLoopGuards(origAst, cleanOrig) : cleanOrig;

    const candOuts = await runBatch(guardedCand, allBlocks, candVarNames);
    const origOuts = await runBatch(guardedOrig, allBlocks, origVarNames);
    const compareVars = compareMode === 'vars';

    const visibleResults = visibleInputs.map((block, i) => ({
      input_block: block,
      passed: runsEqual(candOuts[i], origOuts[i], compareVars),
      expected: formatRunOutput(origOuts[i], compareMode),
      actual: formatRunOutput(candOuts[i], compareMode),
    }));

    const hiddenTotal = hiddenInputs.length;
    let hiddenPassed = 0;
    for (let i = visibleInputs.length; i < allBlocks.length; i++) {
      if (runsEqual(candOuts[i], origOuts[i], compareVars)) {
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
    id: 'javascript',
    isReady: () => true,
    start: () => {},
    mutate,
    run,
    mutateWithAi,
  };
}
