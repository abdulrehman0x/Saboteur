import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DEMO_SAMPLES,
  MAX_DISPLAY_ROWS,
  normalizeStdinBlocksClient,
  truncateCellText,
  buildDisplayPlan,
  explainPlantedBug,
  formatBugCategoryHint,
  encodeCasePayload,
  decodeCasePayload,
  SABOTAGE_STAMP_TIMINGS,
  isRoundActive,
  getBreakSourceCode,
  getCleanSourceForAction,
  shouldHideInputsBox,
  formatHiddenSummary,
  STATS_STORAGE_KEY,
  loadSaboteurStats,
  recordSolvedRoundStats,
  resetStreakStats,
  formatBugKindTag,
  getRankLabel,
  extractCaseTitle,
  HISTORY_STORAGE_KEY,
  loadCaseHistory,
  recordCaseHistoryEntry,
} from './app-utils.js';
import * as acorn from 'acorn';
import { createJavascriptAdapter } from './adapters/javascript.js';
import { runBatchInWorker } from './js-worker.js';

test('Python sample discount(price, rate) and 4 preview runs stay intact', () => {
  const py = DEMO_SAMPLES.python;
  assert.ok(py.code.includes('def discount(price, rate):'));
  assert.equal(py.previewRuns.length, 4);
  assert.equal(py.defaultDifficulty, 'easy');
});

test('Case link URL hash encode/decode preserves Unicode and drops apiKey', () => {
  const encoded = encodeCasePayload({
    language: 'python',
    difficulty: 'hard',
    seed: 42,
    source: 'print("café — ok")\n',
    inputs: '1\n---\n2\n---\n3',
    apiKey: 'AIzaShouldNeverBeIncluded',
  });
  assert.ok(encoded.length > 10);
  assert.equal(encoded.includes('AIza'), false);

  const decoded = decodeCasePayload(`#case=${encoded}`);
  assert.deepEqual(decoded, {
    language: 'python',
    difficulty: 'hard',
    seed: 42,
    source: 'print("café — ok")\n',
    inputs: '1\n---\n2\n---\n3',
  });
  assert.equal('apiKey' in decoded, false);

  assert.equal(decodeCasePayload(''), null);
  assert.equal(decodeCasePayload('#other=123'), null);
  assert.equal(decodeCasePayload('#case='), null);
});

test('Category HINT masks line numbers and exact mutation tokens', () => {
  const cases = [
    { kind: 'comparison', line: 7, original: '<', mutated: '<=' },
    { kind: 'equality', line: 12, original: '==', mutated: '!=' },
    { kind: 'identity', line: 19, original: 'is', mutated: 'is not' },
    { kind: 'boolean', line: 4, original: '&&', mutated: '||' },
    { kind: 'arithmetic', line: 9, original: '+', mutated: '-' },
    { kind: 'off_by_one', line: 3, original: '10', mutated: '11' },
    { kind: 'ai', line: 14, original: 'x >= 0', mutated: 'x > 0' },
  ];

  for (const bug of cases) {
    const hint = formatBugCategoryHint(bug);
    assert.ok(hint.length > 4);
    assert.equal(hint.includes(String(bug.line)), false, `Hint leaked line number: ${hint}`);
    assert.equal(hint.includes('line '), false);
  }
});

test('explainPlantedBug produces clear plain-English explanation per bug kind', () => {
  assert.match(
    explainPlantedBug({ kind: 'comparison', original: '<', mutated: '<=' }, 'rules'),
    /strict '<' to '<='/
  );
  assert.match(
    explainPlantedBug({ kind: 'equality', original: '==', mutated: '!=' }, 'rules'),
    /Flipped equality/
  );
  assert.match(
    explainPlantedBug({ kind: 'identity', original: 'is', mutated: 'is not' }, 'rules'),
    /inverting the identity/
  );
  assert.match(
    explainPlantedBug({ kind: 'arithmetic', original: '+', mutated: '-' }, 'rules'),
    /subtracted instead of added/
  );
  assert.match(
    explainPlantedBug({ kind: 'off_by_one', original: '5', mutated: '6' }, 'rules'),
    /off by one/
  );
  assert.equal(
    explainPlantedBug({ kind: 'ai', explanation: 'Custom AI note.' }, 'ai'),
    'Custom AI note.'
  );
});

test('buildDisplayPlan expands single empty-stdin printed lines and caps at MAX_DISPLAY_ROWS', () => {
  const plan = buildDisplayPlan([
    {
      stdin: '',
      status: 'fail',
      passed: false,
      expected: '90.0\n200.0\nNone\n80\n',
      actual: '90.0\n200.0\n-1\n80\n',
    },
  ]);
  assert.equal(plan.totalCount, 4);
  assert.equal(plan.passedCount, 3);
  assert.equal(plan.failedCount, 1);
  assert.equal(plan.rows[0].labelPrefix, 'LINE');
  assert.equal(plan.rows[2].passed, false);

  const huge = Array.from({ length: MAX_DISPLAY_ROWS + 25 }, (_, i) => String(i)).join('\n');
  const capped = buildDisplayPlan([
    { stdin: '', status: 'pass', passed: true, expected: huge, actual: huge },
  ]);
  assert.equal(capped.rows.length, MAX_DISPLAY_ROWS);
  assert.equal(capped.truncatedCount, 25);

  assert.deepEqual(normalizeStdinBlocksClient('1\n---\n2\n---\n3'), ['1', '2', '3']);
  assert.equal(truncateCellText('abcdefghij', 6), 'abcde…');
});

test('js-worker sandbox shadows host/worker globals while running student scripts cleanly', () => {
  const [res] = runBatchInWorker(
    `const n = Number(input());
const leaked = [
  typeof fetch,
  typeof self,
  typeof globalThis,
  typeof Worker,
  typeof indexedDB,
  typeof location,
  typeof navigator
].join(',');
console.log(Math.max(n, 5), leaked);`,
    ['12'],
    []
  );
  assert.equal(res.status, 'ok');
  assert.equal(
    res.stdout.trim(),
    '12 undefined,undefined,undefined,undefined,undefined,undefined,undefined'
  );
});

test('Re-sabotage prevention: Break My Code locks while active and always starts Round 2 from clean original', async () => {
  const adapter = createJavascriptAdapter({
    acornLoader: async () => acorn,
    runBatchImpl: async (source, blocks, varNames) => runBatchInWorker(source, blocks, varNames),
  });
  const cleanOriginal = DEMO_SAMPLES.javascript.code;

  // Round 1 from clean source
  const r1 = await adapter.mutate({
    source: getBreakSourceCode(null, cleanOriginal),
    inputsText: '',
    difficulty: 'easy',
    seed: 1,
    apiKey: '',
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.bugs.length, 1);
  assert.notEqual(r1.mutated_source, cleanOriginal);

  const activeRound1 = {
    originalSource: r1.original_source,
    mutatedSource: r1.mutated_source,
    bugs: r1.bugs,
    solved: false,
    givenUp: false,
  };

  // While active, Break My Code must be blocked and Copy Case Link must still use clean original.
  assert.equal(isRoundActive(activeRound1), true);
  assert.equal(getBreakSourceCode(activeRound1, r1.mutated_source), null);
  assert.equal(getCleanSourceForAction(activeRound1, r1.mutated_source), cleanOriginal);

  // Give up: editor buffer still holds r1.mutated_source, yet Break My Code must use cleanOriginal!
  activeRound1.givenUp = true;
  assert.equal(isRoundActive(activeRound1), false);
  const sourceForRound2 = getBreakSourceCode(activeRound1, r1.mutated_source);
  assert.equal(sourceForRound2, cleanOriginal);

  // Start Round 2 at normal (2 bugs) — must mutate cleanOriginal, NOT r1.mutated_source.
  const r2 = await adapter.mutate({
    source: sourceForRound2,
    inputsText: '',
    difficulty: 'normal',
    seed: 2,
    apiKey: '',
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.original_source, cleanOriginal);
  assert.equal(r2.bugs.length, 2);

  // Fixing back to cleanOriginal passes all Round 2 checks (0 residual Round 1 bugs).
  const checkClean = await adapter.run({
    candidateSource: cleanOriginal,
    originalSource: r2.original_source,
    visibleInputs: r2.visible_inputs,
    hiddenInputs: r2.hidden_inputs,
    compareMode: r2.compare_mode,
  });
  assert.equal(checkClean.ok, true);
  assert.equal(checkClean.passed_all, true);

  // After solved state, Round 3 also uses cleanOriginal; after New Session / Load Sample (null), uses new clean buffer.
  const solvedRound = { ...activeRound1, givenUp: false, solved: true };
  assert.equal(getBreakSourceCode(solvedRound, '// edited'), cleanOriginal);
  assert.equal(getCleanSourceForAction(null, DEMO_SAMPLES.python.code), DEMO_SAMPLES.python.code);
});

test('Active round hides "hidden checks held back: 0" and test inputs box; restores box on solve/give-up', () => {
  assert.equal(formatHiddenSummary(0), '');
  assert.equal(formatHiddenSummary(-1), '');
  assert.equal(formatHiddenSummary(null), '');
  assert.equal(formatHiddenSummary(3), 'HIDDEN CHECKS HELD BACK: 3');

  assert.equal(shouldHideInputsBox(null), false);
  assert.equal(shouldHideInputsBox({ solved: false, givenUp: false }), true);
  assert.equal(shouldHideInputsBox({ solved: true, givenUp: false }), false);
  assert.equal(shouldHideInputsBox({ solved: false, givenUp: true }), false);
});

test('SABOTAGED stamp is completely cleared within 4 seconds', () => {
  assert.ok(SABOTAGE_STAMP_TIMINGS.afterimageStartMs < SABOTAGE_STAMP_TIMINGS.removeMs);
  assert.ok(SABOTAGE_STAMP_TIMINGS.removeMs <= 4000);
  assert.ok(380 + SABOTAGE_STAMP_TIMINGS.removeMs <= 4000);
});

test('DOM and CSS retain balanced onboarding two-column layout without magnifying lens, collapsed settings, and clean UI invariants', () => {
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('./style.css', import.meta.url), 'utf8');
  const onboardingJs = fs.readFileSync(new URL('./onboarding.js', import.meta.url), 'utf8');
  const appJs = fs.readFileSync(new URL('./app.js', import.meta.url), 'utf8');

  // Lab controls & invariants
  assert.match(html, /<details class="case-settings">/);
  assert.doesNotMatch(html, /<details class="case-settings"[^>]*\bopen\b/);
  assert.match(html, /id="hint-btn"/);
  assert.match(html, /id="hint-box"/);
  assert.match(html, /id="copy-link-btn"/);
  assert.match(html, /id="give-up-btn"/);
  assert.match(html, /id="sr-results-live"/);
  assert.doesNotMatch(html, /window\.alert/);

  // Onboarding two-column in-flow exhibit below hero, opaque cards, no magnifying lens/reticle
  assert.match(html, /class="folder-tab"[\s\S]*FOLDER SB-1974-09[\s\S]*id="onboarding-hero"[^>]*>[\s\S]*id="exhibit-paper-card"/);
  assert.doesNotMatch(html, /id="scene-hit-layer"|id="scene-lens-layer"|id="lens-reticle"/);
  assert.doesNotMatch(css, /\.scene-lens-layer|\.lens-reticle/);
  assert.doesNotMatch(onboardingJs, /scene-lens-layer|lens-reticle|Magnifying Lens/);
  assert.match(css, /--paper:\s*#F1E2B2;/);
  assert.match(css, /--code-bg:\s*#1A1814;/);
  assert.match(css, /--electric:\s*#E07A00;/);
  assert.match(css, /\.onboarding-gate\s*\{[\s\S]*overflow-y:\s*auto;/);
  assert.match(css, /\.onboarding-foreground\s*\{[\s\S]*grid-template-columns:\s*7fr 5fr;/);
  assert.match(css, /\.scene-paper-layer[\s\S]*z-index:\s*1;/);
  assert.match(css, /\.onboarding-hero\s*\{[\s\S]*z-index:\s*3;[\s\S]*background-color:\s*var\(--paper-raised\)/);
  assert.match(css, /\.scene-suspect-box\s*\{[\s\S]*z-index:\s*3;[\s\S]*background-color:\s*var\(--paper-raised\)/);
  assert.match(css, /\.access-pass\s*\{[\s\S]*z-index:\s*12;[\s\S]*justify-self:\s*end;[\s\S]*max-width:\s*448px;[\s\S]*background-color:\s*var\(--paper-raised\)/);
  assert.match(css, /@media \(max-width:\s*1220px\),\s*\(max-height:\s*700px\)/);

  // Five-screen workspace & Investigator Dossier wiring checks
  assert.match(html, /id="status-pill-text"/);
  assert.match(html, /id="editor-status-tag"/);
  assert.match(html, /id="evidence-strip"/);
  assert.match(html, /id="verify-line-bar"/);
  assert.match(html, /id="open-history-btn"/);
  assert.match(html, /id="history-drawer"[^>]*hidden/);
  assert.match(html, /id="inline-state-stamp"/);
  assert.match(appJs, /els\.inputsBlock\.hidden\s*=\s*shouldHideInputsBox\(activeRound\)/);
  assert.match(appJs, /els\.breakCodeBtn\.disabled\s*=\s*isOperationInFlight\s*\|\|\s*roundActive/);
  assert.match(appJs, /SABOTAGE_STAMP_TIMINGS\.removeMs/);
  assert.match(html, /id="solve-summary"/);
  assert.match(html, /id="next-case-btn"[^>]*>Next case</);
  assert.match(appJs, /recordSolvedRoundStats/);
  assert.match(appJs, /resetStreakStats/);
  assert.match(appJs, /recordCaseHistoryEntry/);
  assert.match(appJs, /handleNextCaseClick/);
});

test('Solve stats save only bestTimes and streak in localStorage and reset streak on give-up', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };

  // First solve on easy (14s)
  const s1 = recordSolvedRoundStats('easy', 14, mockStorage);
  assert.deepEqual(s1, { difficulty: 'easy', timeTaken: 14, bestTime: 14, streak: 1 });

  // Slower solve on easy (21s): best stays 14, streak becomes 2
  const s2 = recordSolvedRoundStats('easy', 21, mockStorage);
  assert.deepEqual(s2, { difficulty: 'easy', timeTaken: 21, bestTime: 14, streak: 2 });

  // Faster solve on easy (0s edge case): best updates to 0, streak becomes 3
  const s3 = recordSolvedRoundStats('easy', 0, mockStorage);
  assert.deepEqual(s3, { difficulty: 'easy', timeTaken: 0, bestTime: 0, streak: 3 });

  // Solve on hard (32s): tracked separately per difficulty, streak becomes 4
  const s4 = recordSolvedRoundStats('hard', 32, mockStorage);
  assert.deepEqual(s4, { difficulty: 'hard', timeTaken: 32, bestTime: 32, streak: 4 });

  // Give up resets streak to 0 while keeping best times
  const afterGiveUp = resetStreakStats(mockStorage);
  assert.equal(afterGiveUp.streak, 0);
  assert.deepEqual(afterGiveUp.bestTimes, { easy: 0, normal: null, hard: 32 });

  // Stored JSON strictly contains only bestTimes and streak (never code or apiKey)
  assert.equal(store.size, 1);
  const saved = JSON.parse(store.get(STATS_STORAGE_KEY));
  assert.deepEqual(Object.keys(saved).sort(), ['bestTimes', 'streak']);
  assert.deepEqual(loadSaboteurStats(mockStorage), afterGiveUp);
});

test('Investigator Dossier helpers format bug tags, ranks, titles, and sanitize local case history', () => {
  assert.equal(formatBugKindTag({ kind: 'comparison' }), 'BOUNDARY');
  assert.equal(formatBugKindTag({ kind: 'boolean' }), 'LOGIC OP');
  assert.equal(formatBugKindTag({ kind: 'off_by_one' }), 'OFF-BY-ONE');
  assert.equal(getRankLabel(4), 'EXAMINER');
  assert.equal(getRankLabel(5), 'SENIOR EXAMINER');

  assert.equal(extractCaseTitle('def discount(price, rate):\n  return price', 'python'), 'DISCOUNT');
  assert.equal(extractCaseTitle('function auditBounds(x) { return x; }', 'javascript'), 'AUDITBOUNDS');
  assert.equal(
    extractCaseTitle('int ticket_price(int age) { return 1; }\nint main() { return 0; }', 'cpp'),
    'TICKET_PRICE'
  );

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };

  for (let i = 1; i <= 18; i++) {
    recordCaseHistoryEntry(
      {
        caseId: `SB-${String(i).padStart(3, '0')}`,
        title: 'DISCOUNT',
        difficulty: i % 2 === 0 ? 'hard' : 'easy',
        bugCount: i % 2 === 0 ? 3 : 1,
        elapsedSec: i * 5,
        status: i === 18 ? 'DECLASSIFIED' : 'VERIFIED',
        source: 'secret source must not persist',
        apiKey: 'AIzaShouldNotPersist',
      },
      mockStorage
    );
  }

  const saved = loadCaseHistory(mockStorage);
  assert.equal(saved.length, 15);
  assert.equal(saved[0].caseId, 'SB-018');
  assert.equal(saved[0].status, 'DECLASSIFIED');
  assert.equal('source' in saved[0], false);
  assert.equal('apiKey' in saved[0], false);
  assert.equal(store.get(HISTORY_STORAGE_KEY).includes('AIza'), false);
});


