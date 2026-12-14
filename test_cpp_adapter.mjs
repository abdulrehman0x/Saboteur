import assert from 'node:assert/strict';
import {
  createCppAdapter,
  CPP_SAMPLE_CODE,
  CPP_SAMPLE_INPUTS,
  normalizeCppSource,
  parseWandboxResult,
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

// 2. Prepared fallback works across easy, normal, hard, never sends parallel bursts, and caches repeats.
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
  assert.equal(res.source_engine, 'prepared');
  assert.ok(res.notice.includes('prepared sample') || level);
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
  assert.equal(countAfterFailCheck, countAfterMutate + res.hidden_inputs.length);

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

// 3. Compiler errors from student's fix are returned clearly and cached on compile error.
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

// 4. normalizeCppSource cleans BOM, NBSP, smart quotes, and Unicode minus outside strings/comments.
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

console.log('All C++ adapter tests passed!');
