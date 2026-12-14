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
} from './app-utils.js';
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

test('index.html retains collapsed Case settings, category HINT, Copy Case Link, and clean UI invariants', () => {
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  assert.match(html, /<details class="case-settings">/);
  assert.doesNotMatch(html, /<details class="case-settings"[^>]*\bopen\b/);
  assert.match(html, /id="hint-btn"/);
  assert.match(html, /id="hint-box"/);
  assert.match(html, /id="copy-link-btn"/);
  assert.match(html, /id="give-up-btn"/);
  assert.match(html, /id="sr-results-live"/);
  assert.doesNotMatch(html, /window\.alert/);
});
