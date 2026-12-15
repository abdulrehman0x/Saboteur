// Pure shared utilities for Saboteur UI, run formatting, bug hints/explanations, and URL hash case sharing.

export const DEMO_SAMPLES = {
  python: {
    fileLabel: 'SRC / user_script.py',
    defaultDifficulty: 'easy',
    defaultSeed: '13',
    code: `def discount(price, rate):
    if rate < 0 or rate > 1:
        return None
    return price * (1 - rate)

print(discount(100, 0.1))
print(discount(250, 0.2))
print(discount(50, 1.5))
print(discount(80, 0))
`,
    inputs: '',
    previewRuns: [
      { labelPrefix: 'LINE', previewIo: 'discount(100, 0.1) → 90.0', expected: '90.0' },
      { labelPrefix: 'LINE', previewIo: 'discount(250, 0.2) → 200.0', expected: '200.0' },
      { labelPrefix: 'LINE', previewIo: 'discount(50, 1.5) → None', expected: 'None' },
      { labelPrefix: 'LINE', previewIo: 'discount(80, 0) → 80', expected: '80' },
    ],
  },
  javascript: {
    fileLabel: 'SRC / user_script.js',
    defaultDifficulty: 'easy',
    defaultSeed: '1',
    code: `function discount(price, rate) {
  if (rate < 0 || rate > 1) {
    return null;
  }
  return price * (1 - rate);
}

console.log(discount(100, 0.1));
console.log(discount(250, 0.2));
console.log(discount(50, 1.5));
console.log(discount(80, 0));
`,
    inputs: '',
    previewRuns: [
      { labelPrefix: 'LINE', previewIo: 'discount(100, 0.1) → 90', expected: '90' },
      { labelPrefix: 'LINE', previewIo: 'discount(250, 0.2) → 200', expected: '200' },
      { labelPrefix: 'LINE', previewIo: 'discount(50, 1.5) → null', expected: 'null' },
      { labelPrefix: 'LINE', previewIo: 'discount(80, 0) → 80', expected: '80' },
    ],
  },
  cpp: {
    fileLabel: 'SRC / main.cpp',
    defaultDifficulty: 'normal',
    defaultSeed: '1',
    code: `#include <iostream>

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
    std::cout << ticket_price(11, false) << "\\n";
    std::cout << ticket_price(12, false) << "\\n";
    std::cout << ticket_price(65, true) << "\\n";
    std::cout << ticket_price(30, true) << "\\n";
    return 0;
}
`,
    inputs: '',
    previewRuns: [
      { labelPrefix: 'LINE', previewIo: 'ticket_price(11, false) → 8', expected: '8' },
      { labelPrefix: 'LINE', previewIo: 'ticket_price(12, false) → 20', expected: '20' },
      { labelPrefix: 'LINE', previewIo: 'ticket_price(65, true) → 10', expected: '10' },
      { labelPrefix: 'LINE', previewIo: 'ticket_price(30, true) → 14', expected: '14' },
    ],
  },
};

export const MAX_DISPLAY_ROWS = 120;
export const MAX_CELL_CHARS = 280;

export function normalizeStdinBlocksClient(inputsText) {
  if (typeof inputsText !== 'string' || !inputsText.trim()) {
    return [''];
  }
  const blocks = inputsText.split(/^---\s*$/m).map((b) => b.replace(/^\r?\n|\r?\n$/g, ''));
  return blocks.some((b) => b.length > 0) ? blocks : [''];
}

export function compactSingleLine(text, emptyLabel) {
  const str = String(text ?? '').trim();
  if (!str) {
    return emptyLabel;
  }
  return str
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' · ');
}

export function splitPrintedLines(text) {
  if (text === null || text === undefined) {
    return [];
  }
  const str = String(text);
  if (str === '' || str === '(no output)') {
    return [];
  }
  const normalized = str.replace(/\r\n/g, '\n').replace(/\n$/, '');
  if (normalized === '') {
    return [''];
  }
  return normalized.split('\n');
}

export function truncateCellText(text, maxChars = MAX_CELL_CHARS) {
  const str = String(text ?? '');
  if (str.length <= maxChars) {
    return str;
  }
  return `${str.slice(0, maxChars - 1)}…`;
}

export function buildDisplayPlan(runs) {
  if (!runs || runs.length === 0) {
    return {
      rows: [],
      totalCount: 0,
      passedCount: 0,
      failedCount: 0,
      truncatedCount: 0,
    };
  }
  // When there is no stdin (single empty-stdin run) and results exist, expand one row per printed output line.
  if (runs.length === 1 && runs[0].stdin === '' && runs[0].status !== 'pending') {
    const expRaw = String(runs[0].expected ?? '');
    const actRaw = String(runs[0].actual ?? '');
    if (
      (expRaw === '' || expRaw === '(no output)') &&
      (actRaw === '' || actRaw === '(no output)')
    ) {
      const passed = Boolean(runs[0].passed);
      return {
        rows: [
          {
            labelPrefix: 'LINE',
            stdin: '',
            expected: '(no output)',
            actual: '(no output)',
            passed,
          },
        ],
        totalCount: 1,
        passedCount: passed ? 1 : 0,
        failedCount: passed ? 0 : 1,
        truncatedCount: 0,
      };
    }

    const expLines = splitPrintedLines(expRaw);
    const actLines = splitPrintedLines(actRaw);
    const count = Math.max(expLines.length, actLines.length);
    let passedCount = 0;
    const rows = [];
    for (let i = 0; i < count; i++) {
      const hasExp = i < expLines.length;
      const hasAct = i < actLines.length;
      const expLine = hasExp ? expLines[i] : '(none)';
      const actLine = hasAct ? actLines[i] : '(missing)';
      const linePassed = hasExp && hasAct && expLine === actLine;
      if (linePassed) {
        passedCount += 1;
      }
      if (i < MAX_DISPLAY_ROWS) {
        rows.push({
          labelPrefix: 'LINE',
          stdin: '',
          expected: expLine,
          actual: actLine,
          passed: linePassed,
        });
      }
    }
    return {
      rows,
      totalCount: count,
      passedCount,
      failedCount: count - passedCount,
      truncatedCount: Math.max(0, count - MAX_DISPLAY_ROWS),
    };
  }

  const passedCount = runs.filter((r) => r.status !== 'pending' && r.passed).length;
  const failedCount = runs.filter((r) => r.status !== 'pending' && !r.passed).length;
  const rows = runs.slice(0, MAX_DISPLAY_ROWS);
  return {
    rows,
    totalCount: runs.length,
    passedCount,
    failedCount,
    truncatedCount: Math.max(0, runs.length - MAX_DISPLAY_ROWS),
  };
}

export function explainPlantedBug(bug, sourceEngine) {
  if (sourceEngine === 'ai' && bug.explanation) {
    return bug.explanation;
  }
  const orig = String(bug.original ?? '').trim();
  const mut = String(bug.mutated ?? '').trim();
  switch (bug.kind) {
    case 'comparison':
      if (orig === '<' && mut === '<=') {
        return "Changed strict '<' to '<=' so equal values trigger this condition.";
      }
      if (orig === '<=' && mut === '<') {
        return "Changed '<=' to strict '<' so equal values no longer trigger this condition.";
      }
      if (orig === '>' && mut === '>=') {
        return "Changed strict '>' to '>=' so equal values trigger this condition.";
      }
      if (orig === '>=' && mut === '>') {
        return "Changed '>=' to strict '>' so equal values no longer trigger this condition.";
      }
      return `Changed comparison '${orig}' to '${mut}', shifting the boundary check.`;
    case 'equality':
      return `Flipped equality check '${orig}' to '${mut}', reversing which values match.`;
    case 'identity':
      if (orig === 'is' && mut === 'is not') {
        return "Changed 'is' to 'is not', inverting the identity check.";
      }
      if (orig === 'is not' && mut === 'is') {
        return "Changed 'is not' to 'is', inverting the identity check.";
      }
      return `Flipped identity operator '${orig}' to '${mut}'.`;
    case 'boolean':
      if (orig === 'and' || orig === '&&') {
        return `Replaced '${orig}' with '${mut}' so either condition passes instead of requiring both.`;
      }
      if (orig === 'or' || orig === '||') {
        return `Replaced '${orig}' with '${mut}' so both conditions must hold instead of either one.`;
      }
      return `Swapped boolean operator '${orig}' to '${mut}'.`;
    case 'arithmetic':
      if (orig === '+' && mut === '-') {
        return "Swapped '+' to '-' so the right operand is subtracted instead of added.";
      }
      if (orig === '-' && mut === '+') {
        return "Swapped '-' to '+' so the right operand is added instead of subtracted.";
      }
      return `Changed arithmetic operator '${orig}' to '${mut}'.`;
    case 'off_by_one':
      return `Changed constant ${orig} to ${mut}, shifting the result off by one.`;
    default:
      return bug.explanation || `Replaced '${orig}' with '${mut}', altering program behavior.`;
  }
}

export function formatBugCategoryHint(bug) {
  const kind = String(bug?.kind || '').toLowerCase();
  if (kind === 'comparison') {
    return 'BOUNDARY COMPARISON (<, <=, >, >=)';
  }
  if (kind === 'equality') {
    return 'EQUALITY CHECK (== / != / === / !==)';
  }
  if (kind === 'identity') {
    return 'IDENTITY CHECK (IS / IS NOT)';
  }
  if (kind === 'boolean') {
    return 'BOOLEAN LOGIC (AND / OR / && / ||)';
  }
  if (kind === 'arithmetic') {
    return 'ARITHMETIC SIGN (+ / -)';
  }
  if (kind === 'off_by_one') {
    return 'NUMERIC CONSTANT (OFF-BY-ONE VALUE)';
  }

  const orig = String(bug?.original || '');
  if (/<=|>=|<|>/.test(orig)) {
    return 'BOUNDARY COMPARISON';
  }
  if (/===|!==|==|!=/.test(orig)) {
    return 'EQUALITY CHECK';
  }
  if (/\bis\b/.test(orig)) {
    return 'IDENTITY CHECK';
  }
  if (/&&|\|\||\b(?:and|or)\b/.test(orig)) {
    return 'BOOLEAN LOGIC';
  }
  if (/^\s*-?\d+\s*$/.test(orig)) {
    return 'NUMERIC CONSTANT';
  }
  if (/[+-]/.test(orig)) {
    return 'ARITHMETIC SIGN';
  }
  return 'LOGIC OR VALUE CONDITION';
}

export function encodeCasePayload({ language, difficulty, seed, source, inputs }) {
  // Explicitly construct allowlisted fields so an API key can never be serialized into URLs.
  const payload = {
    language: ['python', 'javascript', 'cpp'].includes(language) ? language : 'python',
    difficulty: ['easy', 'normal', 'hard'].includes(difficulty) ? difficulty : 'normal',
    seed: Number.isInteger(seed) ? seed : 1,
    source: typeof source === 'string' ? source : '',
    inputs: typeof inputs === 'string' ? inputs : '',
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeCasePayload(hashStr) {
  if (typeof hashStr !== 'string' || !hashStr.startsWith('#case=')) {
    return null;
  }
  const encoded = hashStr.slice('#case='.length).trim();
  if (!encoded) {
    return null;
  }
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padding = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  const binary = atob(base64 + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  return {
    language: ['python', 'javascript', 'cpp'].includes(parsed.language) ? parsed.language : 'python',
    difficulty: ['easy', 'normal', 'hard'].includes(parsed.difficulty) ? parsed.difficulty : 'normal',
    seed: Number.isInteger(parsed.seed) ? parsed.seed : 1,
    source: typeof parsed.source === 'string' ? parsed.source : '',
    inputs: typeof parsed.inputs === 'string' ? parsed.inputs : '',
  };
}

export const SABOTAGE_STAMP_TIMINGS = {
  shakeStartMs: 120,
  watermarkStartMs: 185,
  afterimageStartMs: 2100,
  removeMs: 3200,
};

export function isRoundActive(round) {
  return Boolean(round && !round.solved && !round.givenUp);
}

export function getBreakSourceCode(round, editorValue) {
  if (isRoundActive(round)) {
    return null;
  }
  if (round) {
    return String(round.originalSource ?? '');
  }
  return String(editorValue ?? '');
}

export function getCleanSourceForAction(round, editorValue) {
  if (round) {
    return String(round.originalSource ?? '');
  }
  return String(editorValue ?? '');
}

export function shouldHideInputsBox(round) {
  return isRoundActive(round);
}

export function formatHiddenSummary(hiddenCount) {
  if (!Number.isInteger(hiddenCount) || hiddenCount <= 0) {
    return '';
  }
  return `HIDDEN CHECKS HELD BACK: ${hiddenCount}`;
}

export const STATS_STORAGE_KEY = 'saboteur_stats_v1';
const VALID_DIFFICULTIES = ['easy', 'normal', 'hard'];

export function createEmptyStats() {
  return {
    bestTimes: {
      easy: null,
      normal: null,
      hard: null,
    },
    streak: 0,
  };
}

export function normalizeDifficulty(difficulty) {
  const level = String(difficulty ?? '').toLowerCase();
  return VALID_DIFFICULTIES.includes(level) ? level : 'normal';
}

export function sanitizeStats(raw) {
  const stats = createEmptyStats();
  if (!raw || typeof raw !== 'object') {
    return stats;
  }
  const rawBest = raw.bestTimes && typeof raw.bestTimes === 'object' ? raw.bestTimes : {};
  for (const level of VALID_DIFFICULTIES) {
    const val = rawBest[level];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      stats.bestTimes[level] = Math.floor(val);
    }
  }
  if (typeof raw.streak === 'number' && Number.isFinite(raw.streak) && raw.streak >= 0) {
    stats.streak = Math.floor(raw.streak);
  }
  return stats;
}

export function loadSaboteurStats(storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') {
      return createEmptyStats();
    }
    const raw = storage.getItem(STATS_STORAGE_KEY);
    if (!raw) {
      return createEmptyStats();
    }
    return sanitizeStats(JSON.parse(raw));
  } catch {
    return createEmptyStats();
  }
}

export function saveSaboteurStats(stats, storage = globalThis.localStorage) {
  const clean = sanitizeStats(stats);
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(STATS_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
  return clean;
}

export function recordSolvedRoundStats(difficulty, elapsedSec, storage = globalThis.localStorage) {
  const level = normalizeDifficulty(difficulty);
  const timeTaken =
    typeof elapsedSec === 'number' && Number.isFinite(elapsedSec) && elapsedSec >= 0
      ? Math.floor(elapsedSec)
      : 0;
  const stats = loadSaboteurStats(storage);
  stats.streak += 1;
  const prevBest = stats.bestTimes[level];
  if (prevBest === null || timeTaken < prevBest) {
    stats.bestTimes[level] = timeTaken;
  }
  saveSaboteurStats(stats, storage);
  return {
    difficulty: level,
    timeTaken,
    bestTime: stats.bestTimes[level],
    streak: stats.streak,
  };
}

export function resetStreakStats(storage = globalThis.localStorage) {
  const stats = loadSaboteurStats(storage);
  stats.streak = 0;
  return saveSaboteurStats(stats, storage);
}

export function formatBugKindTag(bug) {
  const kind = String(bug?.kind || '').toLowerCase();
  if (kind === 'comparison') return 'BOUNDARY';
  if (kind === 'boolean') return 'LOGIC OP';
  if (kind === 'off_by_one') return 'OFF-BY-ONE';
  if (kind === 'equality') return 'EQUALITY';
  if (kind === 'identity') return 'IDENTITY';
  if (kind === 'arithmetic') return 'ARITHMETIC';
  if (kind === 'prepared sample') return 'SAMPLE';
  if (kind === 'ai') return 'AI';
  return 'LOGIC';
}

export function getRankLabel(streak) {
  return Number(streak) >= 5 ? 'SENIOR EXAMINER' : 'EXAMINER';
}

export function extractCaseTitle(source, language = 'python') {
  const text = String(source ?? '');
  let match = null;
  if (language === 'python') {
    match = text.match(/^\s*def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/m);
  } else if (language === 'javascript') {
    match =
      text.match(/^\s*(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/m) ||
      text.match(/^\s*(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:\(|async\b)/m);
  } else if (language === 'cpp') {
    const matches = [...text.matchAll(/^\s*(?:[A-Za-z_][\w:<>*&\s]+?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*\{/gm)];
    const nonMain = matches.find((m) => m[1] !== 'main');
    match = nonMain || matches[0] || null;
  }
  if (match && match[1]) {
    return match[1].toUpperCase().slice(0, 24);
  }
  return String(language || 'SCRIPT').toUpperCase();
}

export const HISTORY_STORAGE_KEY = 'saboteur_history_v1';
const MAX_HISTORY_ENTRIES = 15;

export function sanitizeCaseHistory(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  const clean = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const caseId = typeof item.caseId === 'string' && item.caseId.trim() ? item.caseId.trim().slice(0, 24) : 'SB-CASE';
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 32) : 'SCRIPT';
    const difficulty = normalizeDifficulty(item.difficulty);
    const bugCount =
      typeof item.bugCount === 'number' && Number.isFinite(item.bugCount) && item.bugCount >= 1
        ? Math.floor(item.bugCount)
        : 1;
    const elapsedSec =
      typeof item.elapsedSec === 'number' && Number.isFinite(item.elapsedSec) && item.elapsedSec >= 0
        ? Math.floor(item.elapsedSec)
        : 0;
    const status = item.status === 'DECLASSIFIED' ? 'DECLASSIFIED' : 'VERIFIED';
    clean.push({ caseId, title, difficulty, bugCount, elapsedSec, status });
    if (clean.length >= MAX_HISTORY_ENTRIES) {
      break;
    }
  }
  return clean;
}

export function loadCaseHistory(storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') {
      return [];
    }
    const raw = storage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    return sanitizeCaseHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function recordCaseHistoryEntry(entry, storage = globalThis.localStorage) {
  const existing = loadCaseHistory(storage);
  const next = sanitizeCaseHistory([entry, ...existing]).slice(0, MAX_HISTORY_ENTRIES);
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
  return next;
}


