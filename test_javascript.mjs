import test from 'node:test';
import assert from 'node:assert/strict';
import * as acorn from 'acorn';
import {
  createJavascriptAdapter,
  JS_SAMPLE_CODE,
  JS_SAMPLE_INPUTS,
} from './adapters/javascript.js';
import { runBatchInWorker } from './js-worker.js';

function makeAdapter(aiFetcher) {
  return createJavascriptAdapter({
    acornLoader: async () => acorn,
    runBatchImpl: async (source, blocks, varNames) => runBatchInWorker(source, blocks, varNames),
    aiFetcher,
  });
}

test('comparison boundary mutations (< -> <= and >= -> >)', async () => {
  const adapter = makeAdapter();

  const srcLt = 'const a = Number(input());\nconst b = Number(input());\nconst res = a < b;\nconsole.log(res);\n';
  const resLt = await adapter.mutate({
    source: srcLt,
    inputsText: '1\n1\n---\n1\n2\n---\n2\n1',
    difficulty: 'easy',
    seed: 7,
  });
  assert.equal(resLt.ok, true);
  assert.equal(resLt.bugs[0].kind, 'comparison');
  assert.equal(resLt.bugs[0].original, '<');
  assert.equal(resLt.bugs[0].mutated, '<=');
  assert.ok(resLt.mutated_source.includes('a <= b'));

  const srcGe = 'const a = Number(input());\nconst b = Number(input());\nconst res = a >= b;\nconsole.log(res);\n';
  const resGe = await adapter.mutate({
    source: srcGe,
    inputsText: '2\n2\n---\n3\n2\n---\n1\n2',
    difficulty: 'easy',
    seed: 7,
  });
  assert.equal(resGe.ok, true);
  assert.equal(resGe.bugs[0].kind, 'comparison');
  assert.equal(resGe.bugs[0].original, '>=');
  assert.equal(resGe.bugs[0].mutated, '>');
  assert.ok(resGe.mutated_source.includes('a > b'));
});

test('boolean && / || mutation', async () => {
  const adapter = makeAdapter();
  const src = 'const a = input() === "y";\nconst b = input() === "y";\nconst both = a && b;\nconsole.log(both);\n';
  const res = await adapter.mutate({
    source: src,
    inputsText: 'y\nn\n---\nn\ny\n---\ny\ny',
    difficulty: 'easy',
    seed: 2,
  });
  assert.equal(res.ok, true);
  assert.ok(['boolean', 'equality'].includes(res.bugs[0].kind));
  if (res.bugs[0].kind === 'boolean') {
    assert.equal(res.bugs[0].original, '&&');
    assert.equal(res.bugs[0].mutated, '||');
  }
});

test('off-by-one integer and negative literal mutations', async () => {
  const adapter = makeAdapter();
  const src = 'const bonus = 10;\nconst score = Number(input());\nconsole.log(score + bonus);\n';
  const res = await adapter.mutate({
    source: src,
    inputsText: '5\n---\n0',
    difficulty: 'easy',
    seed: 2,
  });
  assert.equal(res.ok, true);
  assert.equal(res.bugs[0].kind, 'off_by_one');
  assert.equal(res.bugs[0].original, '10');
  assert.ok(['9', '11'].includes(res.bugs[0].mutated));

  const negSrc = 'const offset = -1;\nconsole.log(offset);\n';
  const negRes = await adapter.mutate({ source: negSrc, inputsText: '', difficulty: 'easy', seed: 1 });
  assert.equal(negRes.ok, true);
  assert.equal(negRes.bugs[0].original, '-1');
  assert.ok(['0', '-2'].includes(negRes.bugs[0].mutated));
  acorn.parse(negRes.mutated_source, { ecmaVersion: 'latest' });
});

test('difficulty levels (easy, normal, hard) on distinct lines and sample check', async () => {
  const adapter = makeAdapter();
  for (const [level, expectedCount] of [['easy', 1], ['normal', 2], ['hard', 3]]) {
    const res = await adapter.mutate({
      source: JS_SAMPLE_CODE,
      inputsText: JS_SAMPLE_INPUTS,
      difficulty: level,
      seed: 42,
    });
    assert.equal(res.ok, true);
    assert.equal(res.bug_count, expectedCount);
    const lines = res.bugs.map((b) => b.line);
    assert.equal(new Set(lines).size, lines.length);

    const failCheck = await adapter.run({
      candidateSource: res.mutated_source,
      originalSource: res.original_source,
      visibleInputs: res.visible_inputs,
      hiddenInputs: res.hidden_inputs,
      compareMode: res.compare_mode,
    });
    assert.equal(failCheck.ok, true);
    assert.equal(failCheck.passed_all, false);

    const passCheck = await adapter.run({
      candidateSource: JS_SAMPLE_CODE,
      originalSource: res.original_source,
      visibleInputs: res.visible_inputs,
      hiddenInputs: res.hidden_inputs,
      compareMode: res.compare_mode,
    });
    assert.equal(passCheck.ok, true);
    assert.equal(passCheck.passed_all, true);
  }
});

test('comments and non-ASCII text survive on edited line', async () => {
  const adapter = makeAdapter();
  const src = [
    'const café = "🚀 naïve"; // keep line comment',
    'const a = Number(input());',
    'const b = Number(input());',
    '/* block comment */ if (café === "🚀 naïve" && a < b) { // trailing 🚀',
    '  console.log("ok");',
    '} else {',
    '  console.log("no");',
    '}',
  ].join('\n');

  const res = await adapter.mutate({
    source: src,
    inputsText: '4\n5\n---\n5\n5\n---\n6\n5',
    difficulty: 'easy',
    seed: 11,
  });
  assert.equal(res.ok, true);
  assert.ok(res.mutated_source.includes('// keep line comment'));
  assert.ok(res.mutated_source.includes('/* block comment */'));
  assert.ok(res.mutated_source.includes('// trailing 🚀'));
  assert.ok(res.mutated_source.includes('café'));
  assert.ok(res.mutated_source.includes('"🚀 naïve"'));
  acorn.parse(res.mutated_source, { ecmaVersion: 'latest' });
});

test('silent script compares top-level variables and no-inputs runs once', async () => {
  const adapter = makeAdapter();
  const src = 'function f(n) { return n < 5 ? 100 : 200; }\nconst answer = f(5);\n';
  const res = await adapter.mutate({ source: src, inputsText: '', difficulty: 'easy', seed: 4 });
  assert.equal(res.ok, true);
  assert.equal(res.compare_mode, 'vars');
  assert.deepEqual(res.visible_inputs, ['']);
  assert.deepEqual(res.hidden_inputs, []);
});

test('hidden input holdback, replay determinism, and insufficient difficulty suggestion', async () => {
  const adapter = makeAdapter();
  const src = 'const x = Number(input());\nconst ok = x < 10;\nconsole.log(ok);\n';

  const two = await adapter.mutate({ source: src, inputsText: '9\n---\n10', difficulty: 'easy', seed: 5 });
  assert.equal(two.ok, true);
  assert.equal(two.visible_inputs.length, 2);
  assert.equal(two.hidden_inputs.length, 0);

  const fourA = await adapter.mutate({
    source: src,
    inputsText: '9\n---\n10\n---\n11\n---\n12',
    difficulty: 'easy',
    seed: 5,
  });
  const fourB = await adapter.mutate({
    source: src,
    inputsText: '9\n---\n10\n---\n11\n---\n12',
    difficulty: 'easy',
    seed: 5,
  });
  assert.equal(fourA.ok, true);
  assert.ok(fourA.hidden_inputs.length >= 1);
  assert.deepEqual(fourA, fourB);

  const hard = await adapter.mutate({
    source: src,
    inputsText: '9\n---\n10\n---\n11\n---\n12',
    difficulty: 'hard',
    seed: 5,
  });
  assert.equal(hard.ok, false);
  assert.equal(hard.error_code, 'insufficient_mutations');
  assert.equal(hard.suggested_difficulty, 'easy');
});

test('all error cases and untrusted AI candidate rejection', async () => {
  const adapter = makeAdapter();

  const syn = await adapter.mutate({ source: 'if (true console.log(1);', inputsText: '' });
  assert.equal(syn.ok, false);
  assert.equal(syn.error_code, 'syntax_error');

  const empty = await adapter.mutate({ source: '   \n', inputsText: '' });
  assert.equal(empty.ok, false);
  assert.equal(empty.error_code, 'nothing_to_compare');

  const bareFn = await adapter.mutate({ source: 'function unused(x) { return x < 5; }\n', inputsText: '' });
  assert.equal(bareFn.ok, false);
  assert.equal(bareFn.error_code, 'nothing_to_compare');

  const nondet = await adapter.mutate({ source: 'console.log(Math.random());\n', inputsText: '' });
  assert.equal(nondet.ok, false);
  assert.equal(nondet.error_code, 'nondeterministic_output');

  const imp = await adapter.mutate({ source: 'import fs from "node:fs";\nconsole.log(1 < 2);\n', inputsText: '' });
  assert.equal(imp.ok, false);
  assert.equal(imp.error_code, 'unsupported_import');

  const noMut = await adapter.mutate({ source: 'const s = "ada";\nconsole.log(s);\n', inputsText: '' });
  assert.equal(noMut.ok, false);
  assert.equal(noMut.error_code, 'no_possible_mutation');

  // Untrusted AI candidates: wrong/malicious entries are rejected and fallback runs cleanly.
  const aiAdapter = makeAdapter(async () => ({
    ok: true,
    candidates: [
      { line: 99, original: '20', replacement: '25', explanation: 'bad line' },
      { line: 2, original: '20', replacement: '(', explanation: 'syntax error' },
      { line: 2, original: '20', replacement: 'require("fs")', explanation: 'blocked require' },
    ],
  }));
  const fallbackRes = await aiAdapter.mutate({
    source: JS_SAMPLE_CODE,
    inputsText: JS_SAMPLE_INPUTS,
    difficulty: 'easy',
    seed: 1,
    apiKey: 'fake-key',
  });
  assert.equal(fallbackRes.ok, true);
  assert.equal(fallbackRes.source_engine, 'rules');
  assert.match(fallbackRes.notice, /Fell back to the rule-based engine/);
});

test('normalizes smart quotes, NBSP, BOM, and Unicode minus outside strings', async () => {
  const adapter = makeAdapter();
  const src =
    '\ufefffunction discount(price,\u00a0rate) {\n' +
    '  if (rate < 0 || rate > 1) return null;\n' +
    '  const note = "don’t alter inside";\n' +
    '  console.log(“note”, note);\n' +
    '  return price * (1 \u2212 rate);\n' +
    '}\n' +
    'console.log(discount(100, 0.1));\n' +
    'console.log(discount(80, 0));\n';

  const res = await adapter.mutate({ source: src, inputsText: '', difficulty: 'easy', seed: 1 });
  assert.equal(res.ok, true);
  assert.ok(res.original_source.includes('don’t alter inside'));
  acorn.parse(res.mutated_source, { ecmaVersion: 'latest' });
});

test('aborts runaway mutated loops and direct for(;;) loops cleanly without timeout', async () => {
  const adapter = makeAdapter();
  // Mutating `i += 1` -> `i += 0` would stall an unguarded loop; guard rejects the infinite loop quickly.
  const loopSrc = [
    'let total = 0;',
    'for (let i = 0; i < 4; i += 1) {',
    '  total += i;',
    '}',
    'console.log(total);',
  ].join('\n');

  const res = await adapter.mutate({ source: loopSrc, inputsText: '', difficulty: 'easy', seed: 2 });
  assert.equal(res.ok, true);
  acorn.parse(res.mutated_source, { ecmaVersion: 'latest' });

  const infRun = await adapter.run({
    candidateSource: 'for (;;) {}',
    originalSource: 'console.log(1);',
    visibleInputs: [''],
    hiddenInputs: [],
    compareMode: 'stdout',
  });
  assert.equal(infRun.ok, true);
  assert.equal(infRun.passed_all, false);
  assert.match(infRun.visible_results[0].actual, /ExecutionLimitError/);
});

test('reports eof_needs_stdin when input() runs with empty stdin', async () => {
  const adapter = makeAdapter();
  const src = 'const n = Number(input());\nconst ok = n < 5 ? 1 : 0;\nconsole.log(ok);\n';
  const res = await adapter.mutate({ source: src, inputsText: '', difficulty: 'easy', seed: 1 });
  assert.equal(res.ok, false);
  assert.equal(res.error_code, 'eof_needs_stdin');
});

test('caps huge JS console output cleanly', async () => {
  const adapter = makeAdapter();
  const src = 'for (let i = 0; i < 2000; i += 1) console.log("X".repeat(80));\n';
  const res = await adapter.run({
    candidateSource: src,
    originalSource: src,
    visibleInputs: [''],
    hiddenInputs: [],
    compareMode: 'stdout',
  });
  assert.equal(res.ok, true);
  const actual = res.visible_results[0].actual;
  assert.match(actual, /\.\.\. \[output truncated\]\n?$/);
  assert.ok(actual.length <= 65600);
});

test('equality (==/!=, ===/!==) and arithmetic (+/-) mutations work and skip console print lines', async () => {
  const adapter = makeAdapter();

  const eqSrc = 'const a = input();\nconst b = input();\nconst same = a == b;\nconsole.log(same);\n';
  const eqRes = await adapter.mutate({
    source: eqSrc,
    inputsText: 'x\nx\n---\nx\ny',
    difficulty: 'easy',
    seed: 1,
  });
  assert.equal(eqRes.ok, true);
  assert.equal(eqRes.bugs[0].kind, 'equality');
  assert.equal(eqRes.bugs[0].original, '==');
  assert.equal(eqRes.bugs[0].mutated, '!=');

  const arithSrc = 'const a = Number(input());\nconst b = Number(input());\nconst sum = a + b;\nconst diff = a - b;\nconsole.log(sum, diff);\n';
  const arithRes = await adapter.mutate({
    source: arithSrc,
    inputsText: '5\n2\n---\n3\n4',
    difficulty: 'normal',
    seed: 1,
  });
  assert.equal(arithRes.ok, true);
  assert.deepEqual(new Set(arithRes.bugs.map((b) => b.kind)), new Set(['arithmetic']));
  assert.deepEqual(new Set(arithRes.bugs.map((b) => b.original)), new Set(['+', '-']));

  const onlyConsole = 'console.log(1 < 2);\nconsole.log(3 + 4);\nconsole.log(5 == 5);\n';
  const noConsoleMut = await adapter.mutate({
    source: onlyConsole,
    inputsText: '',
    difficulty: 'easy',
    seed: 1,
  });
  assert.equal(noConsoleMut.ok, false);
  assert.equal(noConsoleMut.error_code, 'no_possible_mutation');
});

