import assert from 'node:assert/strict';
import {
  createCppAdapter,
  CPP_SAMPLE_CODE,
  CPP_SAMPLE_INPUTS,
  normalizeCppSource,
  parseWandboxResult,
  parseGodboltResult,
  collectCppMutationSites,
} from './adapters/cpp-adapter.js';

// Simulate Wandbox gcc-head for our sample ticket_price program and bad code.
function makeMockWandbox() {
  let inFlight = 0;
  let maxConcurrent = 0;
  let callCount = 0;

  async function mockFetch(_url, init) {
    inFlight += 1;
    maxConcurrent = Math.max(maxConcurrent, inFlight);
    callCount += 1;

    try {
      const body = JSON.parse(init.body);
      const { code, stdin } = body;

      // Simulate a compiler error if invalid syntax is injected.
      if (code.includes('BAD_SYNTAX')) {
        return {
          ok: true,
          json: async () => ({
            status: '1',
            signal: '',
            compiler_error: 'prog.cc:1:1: error: expected ;',
            program_output: '',
            program_error: '',
          }),
        };
      }

      // Parse age and member from stdin and evaluate the ticket_price logic.
      const [ageStr, memberStr] = stdin.trim().split(/\s+/);
      const age = Number(ageStr);
      const member = memberStr === 'yes';

      let out = 20;
      const ltBug = code.includes('age <= 12');
      const orBug = code.includes('is_member || age >= 65');
      const geBug = code.includes('age >= 60');

      if (ltBug ? age <= 12 : age < 12) {
        out = 8;
      } else if (orBug ? (member || age >= 65) : (member && age >= 65)) {
        out = 10;
      } else if (geBug ? age >= 60 : age > 60) {
        out = 14;
      }

      return {
        ok: true,
        json: async () => ({
          status: '0',
          signal: '',
          compiler_error: '',
          program_output: `${out}\n`,
          program_error: '',
        }),
      };
    } finally {
      inFlight -= 1;
    }
  }

  return {
    mockFetch,
    stats: () => ({ maxConcurrent, callCount }),
  };
}

// 1. parseWandboxResult distinguishes compiler error vs warning+exit 0.
assert.equal(
  parseWandboxResult({ status: '1', compiler_error: 'error: foo', program_output: '' }).status,
  'compile_error'
);
assert.equal(
  parseWandboxResult({ status: '0', compiler_error: 'warning: unused', program_output: '42\n' }).status,
  'ok'
);

// 2. Rule-based C++ mutator works on CPP_SAMPLE_CODE across easy, normal, hard, never sends parallel bursts, and caches repeats.
for (const level of ['easy', 'normal', 'hard']) {
  const { mockFetch, stats } = makeMockWandbox();
  const adapter = createCppAdapter({ fetchImpl: mockFetch });

  const res = await adapter.mutate({
    source: CPP_SAMPLE_CODE,
    inputsText: CPP_SAMPLE_INPUTS,
    difficulty: level,
    seed: 1,
    apiKey: '',
  });

  assert.equal(res.ok, true);
  assert.equal(res.source_engine, 'rules');
  assert.equal(res.bugs.length, level === 'easy' ? 1 : level === 'normal' ? 2 : 3);
  assert.equal(stats().maxConcurrent, 1);

  const countAfterMutate = stats().callCount;

  // Running Check with unfixed broken code fails.
  const failCheck = await adapter.run({
    candidateSource: res.mutated_source,
    originalSource: res.original_source,
    visibleInputs: res.visible_inputs,
    hiddenInputs: res.hidden_inputs,
  });
  assert.equal(failCheck.ok, true);
  assert.equal(failCheck.passed_all, false);
  const countAfterFailCheck = stats().callCount;
  assert.ok(countAfterFailCheck <= countAfterMutate + res.hidden_inputs.length);

  // Running Check with fixed code passes using cached original runs (0 extra Wandbox calls).
  const passCheck = await adapter.run({
    candidateSource: CPP_SAMPLE_CODE,
    originalSource: res.original_source,
    visibleInputs: res.visible_inputs,
    hiddenInputs: res.hidden_inputs,
  });
  assert.equal(passCheck.ok, true);
  assert.equal(passCheck.passed_all, true);
  assert.equal(stats().callCount, countAfterFailCheck);
}

// 3. Empty editor source falls back to prepared C++ sample.
{
  const { mockFetch } = makeMockWandbox();
  const adapter = createCppAdapter({ fetchImpl: mockFetch });
  const prepared = await adapter.mutate({
    source: '   \n',
    inputsText: '',
    difficulty: 'normal',
    seed: 1,
    apiKey: '',
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.source_engine, 'prepared');
  assert.equal(prepared.bugs.length, 2);
  assert.match(prepared.notice, /prepared sample/i);
}

// 4. collectCppMutationSites discovers ==/!=, +/-, <, <=, &&, and signed ints while skipping headers/templates/prints/comments/strings.
{
  const sample = `#include <iostream>
#include <vector>
template<typename T>
T bump(T x) { return x + 1; }
int solve(int n, std::vector<int>& arr) {
    // comment n + 1 should stay untouched
    if (n == 0) {
        return -1;
    }
    int total = arr[0] + n - 2;
    std::cout << total + 99 << "\\n";
    printf("%d", total + 5);
    return total;
}
int main() {
    auto s = R"(a + b == c)";
    return 0;
}`;
  const sites = collectCppMutationSites(sample);
  const kinds = new Set(sites.map((s) => s.kind));
  assert.ok(kinds.has('equality'));
  assert.ok(kinds.has('arithmetic'));
  assert.ok(kinds.has('off_by_one'));
  // Ensure line 4 template<typename T> did not collect '<' comparison
  assert.equal(sites.some((s) => s.line === 3 && s.original === '<'), false);
  // Ensure std::vector<int> did not collect '<' comparison
  assert.equal(sites.some((s) => s.line === 5 && s.original === '<'), false);
  // Ensure comment line 6 was skipped
  assert.equal(sites.some((s) => s.line === 6), false);
  // Ensure std::cout and printf lines were skipped
  assert.equal(sites.some((s) => s.line === 11), false);
  assert.equal(sites.some((s) => s.line === 12), false);
  // Ensure raw string R"(a + b == c)" on line 16 was skipped
  assert.equal(sites.some((s) => s.line === 16), false);
  // Ensure unary -1 literal is captured as off_by_one (-2 / 0) rather than arithmetic '-'
  assert.ok(sites.some((s) => s.kind === 'off_by_one' && s.original === '-1' && s.mutated === '-2'));
  assert.equal(sites.some((s) => s.line === 8 && s.kind === 'arithmetic'), false);
}

// 5. Custom arbitrary C++ program uses local rule mutations (equality + arithmetic) without an API key.
{
  const customCpp = `#include <iostream>
int score(int a, int b) {
    if (a == b) {
        return a + b;
    }
    return a - b;
}
int main() {
    int a, b;
    std::cin >> a >> b;
    std::cout << score(a, b) << "\\n";
    return 0;
}`;
  async function customMockFetch(_url, init) {
    const { code, stdin } = JSON.parse(init.body);
    const [a, b] = stdin.trim().split(/\s+/).map(Number);
    const eq = code.includes('a != b') ? a !== b : a === b;
    const branch1 = code.includes('return a - b;\n    }') ? a - b : a + b;
    const hasSecondPlus = code.indexOf('return a + b;', code.indexOf('}')) !== -1;
    const branch2 = hasSecondPlus ? a + b : a - b;
    const res = eq ? branch1 : branch2;
    return {
      ok: true,
      json: async () => ({
        status: '0',
        signal: '',
        compiler_error: '',
        program_output: `${res}\n`,
        program_error: '',
      }),
    };
  }
  const adapter = createCppAdapter({ fetchImpl: customMockFetch });
  const res = await adapter.mutate({
    source: customCpp,
    inputsText: '4 4\n---\n5 2\n---\n3 1\n---\n1 9',
    difficulty: 'normal',
    seed: 7,
    apiKey: '',
  });
  assert.equal(res.ok, true);
  assert.equal(res.source_engine, 'rules');
  assert.equal(res.bugs.length, 2);
  assert.notEqual(res.mutated_source, customCpp);
}

// 6. Compiler errors from student's fix are returned clearly and cached on compile error.
{
  const { mockFetch, stats } = makeMockWandbox();
  const adapter = createCppAdapter({ fetchImpl: mockFetch });
  const badCheck = await adapter.run({
    candidateSource: 'int main() { BAD_SYNTAX }',
    originalSource: CPP_SAMPLE_CODE,
    visibleInputs: ['11\nno', '12\nno'],
    hiddenInputs: ['65\nyes'],
  });
  assert.equal(badCheck.ok, false);
  assert.equal(badCheck.error_code, 'compile_error');
  assert.match(badCheck.compiler_error, /expected ;/);
  // Stopped on first input compile error instead of compiling 3 times!
  assert.equal(stats().callCount, 1);
}

// 7. normalizeCppSource cleans BOM, NBSP, smart quotes, and Unicode minus outside strings/comments.
{
  const dirty =
    '\ufeffint main() {\u00a0\n' +
    '    const char* ok = "don’t break";\n' +
    '    // comment “smart” stays\n' +
    '    std::cout << “ok” << (5 \u2212 1);\n' +
    '}';
  const cleaned = normalizeCppSource(dirty);
  assert.ok(!cleaned.includes('\ufeff') && !cleaned.includes('\u00a0'));
  assert.ok(cleaned.includes('don’t break'));
  assert.ok(cleaned.includes('// comment “smart” stays'));
  assert.ok(cleaned.includes('std::cout << "ok" << (5 - 1);'));
}

// 8. parseGodboltResult handles ok, ANSI compile errors, runtime errors, and timeouts.
{
  assert.deepEqual(
    parseGodboltResult({
      code: 0,
      didExecute: true,
      stdout: [{ text: '90' }, { text: '80' }],
      stderr: [],
      buildResult: { code: 0, stderr: [] },
    }),
    { status: 'ok', stdout: '90\n80' }
  );

  const compErr = parseGodboltResult({
    code: -1,
    didExecute: false,
    stdout: [],
    stderr: [],
    buildResult: {
      code: 1,
      stderr: [{ text: '\x1b[01;31merror:\x1b[m bad token' }],
    },
  });
  assert.equal(compErr.status, 'compile_error');
  assert.equal(compErr.compilerError, 'error: bad token');

  const rtErr = parseGodboltResult({
    code: 1,
    didExecute: true,
    stdout: [{ text: 'partial' }],
    stderr: [{ text: 'boom' }],
    buildResult: { code: 0, stderr: [] },
  });
  assert.equal(rtErr.status, 'runtime_error');
  assert.equal(rtErr.exitCode, '1');
  assert.equal(rtErr.stdout, 'partial');
}

// 9. Wandbox HTTP 429 or timeout automatically falls back to Compiler Explorer (Godbolt) for mutate and run.
for (const failureMode of ['429', 'timeout']) {
  const wandboxCalls = [];
  const godboltCalls = [];
  const { mockFetch: wandboxEval } = makeMockWandbox();

  async function dualBackendFetch(url, init) {
    if (String(url).includes('wandbox.org')) {
      wandboxCalls.push(url);
      if (failureMode === '429') {
        return { ok: false, status: 429, headers: new Headers() };
      }
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      throw err;
    }

    godboltCalls.push(url);
    const payload = JSON.parse(init.body);
    const wandboxLike = await wandboxEval(url, {
      body: JSON.stringify({
        code: payload.source,
        stdin: payload.options.executeParameters.stdin,
      }),
    });
    const raw = await wandboxLike.json();
    const lines = String(raw.program_output || '')
      .replace(/\n$/, '')
      .split('\n')
      .filter(Boolean)
      .map((text) => ({ text }));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        code: Number(raw.status),
        didExecute: true,
        stdout: lines,
        stderr: [],
        buildResult: { code: 0, stderr: [] },
      }),
    };
  }

  const notices = [];
  const adapter = createCppAdapter({
    fetchImpl: dualBackendFetch,
    enableFallback: true,
    enablePacing: false,
  });

  const mut = await adapter.mutate({
    source: CPP_SAMPLE_CODE,
    inputsText: CPP_SAMPLE_INPUTS,
    difficulty: 'normal',
    seed: 1,
    apiKey: '',
    onNotice: (n) => notices.push(n),
  });
  assert.equal(mut.ok, true);
  assert.equal(mut.bugs.length, 2);
  assert.match(mut.notice, /Compiler Explorer/i);
  assert.equal(wandboxCalls.length, 1);
  assert.ok(godboltCalls.length > 0);
  assert.ok(notices.some((n) => /Compiler Explorer/i.test(n)));

  // Subsequent run() stays on Compiler Explorer without hammering Wandbox again.
  const runRes = await adapter.run({
    candidateSource: mut.original_source,
    originalSource: mut.original_source,
    visibleInputs: mut.visible_inputs,
    hiddenInputs: mut.hidden_inputs,
  });
  assert.equal(runRes.ok, true);
  assert.equal(runRes.passed_all, true);
  assert.equal(wandboxCalls.length, 1);
}

console.log('All C++ adapter tests passed!');

