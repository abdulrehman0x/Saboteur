// Routes Saboteur UI between Python, JavaScript, and C++ adapters while keeping round secrets out of the DOM.
import { createCodeEditor } from './editor.js';
import { createPythonAdapter } from './adapters/python-adapter.js';
import { createCppAdapter } from './adapters/cpp-adapter.js';
import { createJavascriptAdapter } from './adapters/javascript.js';

const DEMO_SAMPLES = {
  python: {
    fileLabel: 'SRC / user_script.py',
    code: `def ticket_price(age, is_member):
    base = 20
    if age < 12:
        return 8
    if is_member and age >= 65:
        return 10
    if age > 60:
        return 14
    return base

print(ticket_price(11, False))
print(ticket_price(12, False))
print(ticket_price(65, True))
print(ticket_price(30, True))
`,
    inputs: '',
  },
  javascript: {
    fileLabel: 'SRC / user_script.js',
    code: `function ticketPrice(age, isMember) {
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

console.log(ticketPrice(11, false));
console.log(ticketPrice(12, false));
console.log(ticketPrice(65, true));
console.log(ticketPrice(30, true));
`,
    inputs: '',
  },
  cpp: {
    fileLabel: 'SRC / main.cpp',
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
  },
};

const els = {
  statusPill: document.getElementById('status-pill'),
  newSessionBtn: document.getElementById('new-session-btn'),
  sampleBtn: document.getElementById('sample-btn'),
  srcLabel: document.getElementById('src-label'),
  languageSelect: document.getElementById('language-select'),
  difficultySelect: document.getElementById('difficulty-select'),
  editorHost: document.getElementById('editor-host'),
  editorEmptyState: document.getElementById('editor-empty-state'),
  runtimeStatus: document.getElementById('runtime-status'),
  sessionTimestamp: document.getElementById('session-timestamp'),
  apiKeyInput: document.getElementById('api-key-input'),
  inputsInput: document.getElementById('inputs-input'),
  seedInput: document.getElementById('seed-input'),
  engineNotice: document.getElementById('engine-notice'),
  sabotageAlert: document.getElementById('sabotage-alert'),
  checkFeedback: document.getElementById('check-feedback'),
  compilerErrorBox: document.getElementById('compiler-error-box'),
  roundSummary: document.getElementById('round-summary'),
  visibleResults: document.getElementById('visible-results'),
  hiddenSummary: document.getElementById('hidden-summary'),
  solutionReveal: document.getElementById('solution-reveal'),
  revealedBugsList: document.getElementById('revealed-bugs-list'),
  revealedOriginalCode: document.getElementById('revealed-original-code'),
  summaryCount: document.getElementById('summary-count'),
  summaryFill: document.getElementById('summary-fill'),
  shortcutHint: document.getElementById('shortcut-hint'),
  runTestsBtn: document.getElementById('run-tests-btn'),
  breakCodeBtn: document.getElementById('break-code-btn'),
};

let isOperationInFlight = false;
// Hold originalSource, bugs, and explanations strictly in RAM until solved.
let activeRound = null;
let pyodideReadout = 'PYODIDE · STARTING';
let lastPointerPos = null;
let codeEditor = null;
let sessionNumber = 1;
let animTimers = [];

function currentLanguage() {
  const val = els.languageSelect.value;
  if (val === 'cpp' || val === 'javascript') {
    return val;
  }
  return 'python';
}

function setStatusPill(state) {
  els.statusPill.dataset.state = state;
  els.statusPill.textContent = state;
}

function setBanner(el, text, tone = '') {
  if (!text) {
    el.textContent = '';
    el.hidden = true;
    delete el.dataset.tone;
    return;
  }
  if (tone) {
    el.dataset.tone = tone;
  } else {
    delete el.dataset.tone;
  }
  el.textContent = text;
  el.hidden = false;
}

function updateRuntimeReadout() {
  const lang = currentLanguage();
  if (lang === 'python') {
    els.runtimeStatus.textContent = pyodideReadout;
  } else if (lang === 'javascript') {
    els.runtimeStatus.textContent = 'JS WORKER · READY';
  } else {
    els.runtimeStatus.textContent = 'WANDBOX GCC · ONLINE';
  }
}

function updateSrcLabel(lang = currentLanguage()) {
  els.srcLabel.textContent = DEMO_SAMPLES[lang].fileLabel;
}

function updateButtons() {
  const readyLang = activeRound ? activeRound.language : currentLanguage();
  const langReady = getAdapter(readyLang).isReady();
  els.breakCodeBtn.disabled = isOperationInFlight || !getAdapter().isReady();
  els.runTestsBtn.disabled = isOperationInFlight || !langReady;
}

const pythonAdapter = createPythonAdapter({
  onProgress: (percent, message) => {
    pyodideReadout =
      percent >= 100
        ? 'PYODIDE · READY'
        : `PYODIDE · ${Math.max(0, Math.round(percent))}%`;
    if (message && message.toLowerCase().includes('restarting')) {
      pyodideReadout = 'PYODIDE · RESTARTING';
    }
    updateRuntimeReadout();
  },
  onReady: () => {
    pyodideReadout = 'PYODIDE · READY';
    updateRuntimeReadout();
    updateButtons();
  },
  onInitError: (errMsg) => {
    pyodideReadout = `PYODIDE FAULT · ${String(errMsg || 'INIT HALTED').toUpperCase()}`;
    updateRuntimeReadout();
    updateButtons();
  },
  onStateChange: () => updateButtons(),
});

const jsAdapter = createJavascriptAdapter({
  onStateChange: () => updateButtons(),
});

const cppAdapter = createCppAdapter();

const adapters = {
  python: pythonAdapter,
  javascript: jsAdapter,
  cpp: cppAdapter,
};

function getAdapter(lang = currentLanguage()) {
  return adapters[lang];
}

function clearElement(el) {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function clearAnimTimers() {
  for (const id of animTimers) {
    clearTimeout(id);
  }
  animTimers = [];
}

function formatClockTime(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function updateTimestampLine() {
  const numStr = String(sessionNumber).padStart(3, '0');
  els.sessionTimestamp.textContent = `SESSION ${numStr} · ${formatClockTime()}`;
}

function normalizeStdinBlocksClient(inputsText) {
  if (typeof inputsText !== 'string' || !inputsText.trim()) {
    return [''];
  }
  const blocks = inputsText.split(/^---\s*$/m).map((b) => b.replace(/^\r?\n|\r?\n$/g, ''));
  return blocks.some((b) => b.length > 0) ? blocks : [''];
}

function compactSingleLine(text, emptyLabel) {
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

function splitPrintedLines(text) {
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

function buildDisplayRuns(runs) {
  if (!runs || runs.length === 0) {
    return [];
  }
  // When there is no stdin (single empty-stdin run) and results exist, expand one row per printed output line.
  if (runs.length === 1 && runs[0].stdin === '' && runs[0].status !== 'pending') {
    const expRaw = String(runs[0].expected ?? '');
    const actRaw = String(runs[0].actual ?? '');
    if (
      (expRaw === '' || expRaw === '(no output)') &&
      (actRaw === '' || actRaw === '(no output)')
    ) {
      return [
        {
          labelPrefix: 'LINE',
          stdin: '',
          expected: '(no output)',
          actual: '(no output)',
          passed: Boolean(runs[0].passed),
        },
      ];
    }

    const expLines = splitPrintedLines(expRaw);
    const actLines = splitPrintedLines(actRaw);
    const count = Math.max(expLines.length, actLines.length);
    const expanded = [];
    for (let i = 0; i < count; i++) {
      const hasExp = i < expLines.length;
      const hasAct = i < actLines.length;
      const expLine = hasExp ? expLines[i] : '(none)';
      const actLine = hasAct ? actLines[i] : '(missing)';
      expanded.push({
        labelPrefix: 'LINE',
        stdin: '',
        expected: expLine,
        actual: actLine,
        passed: hasExp && hasAct && expLine === actLine,
      });
    }
    return expanded;
  }
  return runs;
}

function updateSummaryBar(passedCount, totalCount, tone) {
  els.summaryCount.dataset.tone = tone;
  if (tone === 'pending') {
    els.summaryCount.textContent = '—';
    els.summaryFill.dataset.tone = 'pending';
    els.summaryFill.style.width = '0%';
    els.summaryFill.parentElement?.setAttribute('aria-valuenow', '0');
    return;
  }
  els.summaryCount.textContent = `${passedCount}/${totalCount}`;
  const pct = totalCount > 0 ? Math.round((passedCount / totalCount) * 100) : 0;
  els.summaryFill.dataset.tone = tone;
  els.summaryFill.style.width = `${pct}%`;
  els.summaryFill.parentElement?.setAttribute('aria-valuenow', String(pct));
}

function applyRowStatus(row, badge, actualEl, status, actualText) {
  row.dataset.status = status;
  if (status === 'pass') {
    badge.textContent = '✓';
    actualEl.textContent = compactSingleLine(actualText, '(no output)');
    actualEl.title = String(actualText ?? '');
  } else if (status === 'fail') {
    badge.textContent = '✕';
    actualEl.textContent = compactSingleLine(actualText, '(no output)');
    actualEl.title = String(actualText ?? '');
  } else {
    badge.textContent = '·';
    actualEl.textContent = '—';
    actualEl.title = '';
  }
}

function renderProgramRuns(runs, transitionMode = 'instant') {
  clearAnimTimers();
  clearElement(els.visibleResults);

  if (!runs || runs.length === 0) {
    return;
  }

  runs.forEach((run, index) => {
    const row = document.createElement('div');
    row.className = 'run-row';

    const badge = document.createElement('span');
    badge.className = 'run-badge';
    badge.setAttribute('aria-hidden', 'true');

    const center = document.createElement('div');
    center.className = 'run-center';

    const idEl = document.createElement('div');
    idEl.className = 'run-id';
    const prefix = run.labelPrefix || 'RUN';
    idEl.textContent = `${prefix}_${String(index + 1).padStart(2, '0')}`;

    const ioEl = document.createElement('div');
    ioEl.className = 'run-io';
    if (run.labelPrefix === 'LINE') {
      ioEl.textContent = `expected: ${run.expected}`;
      ioEl.title = `Expected line ${index + 1}: ${run.expected}`;
    } else {
      const stdinText = compactSingleLine(run.stdin, '(no stdin)');
      const expectedText =
        run.status === 'pending' ? 'awaiting run' : compactSingleLine(run.expected, '(no output)');
      ioEl.textContent = `${stdinText} → ${expectedText}`;
      ioEl.title = `${run.stdin || '(no stdin)'}\n→\n${run.expected ?? ''}`;
    }

    center.appendChild(idEl);
    center.appendChild(ioEl);

    const actualEl = document.createElement('div');
    actualEl.className = 'run-actual';

    row.appendChild(badge);
    row.appendChild(center);
    row.appendChild(actualEl);
    els.visibleResults.appendChild(row);

    const targetStatus =
      run.status === 'pending' ? 'pending' : run.passed ? 'pass' : 'fail';

    if (transitionMode === 'clean-enter') {
      applyRowStatus(row, badge, actualEl, 'pending', '');
      const timer = setTimeout(() => {
        row.classList.add('is-clean-enter');
        applyRowStatus(row, badge, actualEl, targetStatus, run.actual);
      }, index * 80);
      animTimers.push(timer);
    } else if (transitionMode === 'sabotage') {
      applyRowStatus(row, badge, actualEl, 'pass', run.expected);
      const timer = setTimeout(() => {
        applyRowStatus(row, badge, actualEl, targetStatus, run.actual);
        if (targetStatus === 'fail') {
          row.classList.add('is-sabotage-hit');
        }
      }, index * 60);
      animTimers.push(timer);
    } else {
      applyRowStatus(row, badge, actualEl, targetStatus, run.actual);
    }
  });
}

function renderPendingRunsFromInputs() {
  const blocks = normalizeStdinBlocksClient(els.inputsInput.value);
  const pendingRuns = blocks.map((stdin) => ({
    stdin,
    expected: '',
    actual: '',
    status: 'pending',
    passed: false,
  }));
  renderProgramRuns(pendingRuns, 'pending');
  updateSummaryBar(0, pendingRuns.length, 'pending');
}

function renderSabotageFailure(res) {
  clearElement(els.sabotageAlert);
  delete els.sabotageAlert.dataset.tone;
  els.sabotageAlert.dataset.tone = 'sabotage';

  const msg = document.createElement('div');
  msg.textContent = `SABOTAGE HALTED — ${res.error || 'Could not plant mutations in this program.'}`;
  els.sabotageAlert.appendChild(msg);

  if (res.error_code === 'insufficient_mutations' && res.suggested_difficulty) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggestion-btn';
    btn.textContent = `SWITCH TO ${res.suggested_difficulty.toUpperCase()}`;
    btn.addEventListener('click', (ev) => {
      els.difficultySelect.value = res.suggested_difficulty;
      setBanner(els.sabotageAlert, '');
      handleBreakCodeClick(ev);
    });
    els.sabotageAlert.appendChild(btn);
  }

  els.sabotageAlert.hidden = false;
}

function revealSolution() {
  if (!activeRound || !activeRound.solved) {
    return;
  }
  clearElement(els.revealedBugsList);
  for (const bug of activeRound.bugs) {
    const li = document.createElement('li');

    const lineSpan = document.createElement('span');
    lineSpan.className = 'bug-line-tag';
    lineSpan.textContent = `LINE ${bug.line}: `;

    const diffText1 = document.createTextNode('changed ');
    const origCode = document.createElement('code');
    origCode.className = 'bug-diff-code';
    origCode.textContent = bug.original;
    const diffText2 = document.createTextNode(' to ');
    const mutCode = document.createElement('code');
    mutCode.className = 'bug-diff-code';
    mutCode.textContent = bug.mutated;

    li.appendChild(lineSpan);
    li.appendChild(diffText1);
    li.appendChild(origCode);
    li.appendChild(diffText2);
    li.appendChild(mutCode);

    const detail = document.createElement('div');
    detail.className = 'bug-explanation';
    if (activeRound.sourceEngine === 'ai' && bug.explanation) {
      detail.textContent = `AI-WRITTEN EXPLANATION: ${bug.explanation}`;
    } else if (activeRound.sourceEngine === 'prepared' && bug.explanation) {
      detail.textContent = `PREPARED SAMPLE: ${bug.explanation}`;
    } else {
      detail.textContent = `RULE MUTATION: ${String(bug.kind || 'syntax').toUpperCase()}`;
    }
    li.appendChild(detail);

    els.revealedBugsList.appendChild(li);
  }
  els.revealedOriginalCode.textContent = activeRound.originalSource;
  els.solutionReveal.hidden = false;
  codeEditor?.setVerifiedLines(activeRound.bugs.map((b) => b.line));
}

function hideSolution() {
  clearElement(els.revealedBugsList);
  els.revealedOriginalCode.textContent = '';
  els.solutionReveal.hidden = true;
  codeEditor?.setVerifiedLines([]);
}

function clearDiagnostics() {
  setBanner(els.checkFeedback, '');
  els.compilerErrorBox.textContent = '';
  els.compilerErrorBox.hidden = true;
}

function syncEditorEmptyState(text) {
  if (!els.editorEmptyState) {
    return;
  }
  els.editorEmptyState.hidden = String(text ?? '').length > 0;
}

function resetEvidenceLog() {
  activeRound = null;
  setStatusPill('IDLE');
  updateTimestampLine();
  setBanner(els.engineNotice, '');
  setBanner(els.sabotageAlert, '');
  clearDiagnostics();
  hideSolution();
  els.hiddenSummary.textContent = '';
  els.hiddenSummary.hidden = true;
  els.roundSummary.textContent = 'AWAITING RUN';
  renderPendingRunsFromInputs();
  updateButtons();
}

function triggerBreakStamp(event) {
  els.breakCodeBtn.classList.add('is-pressing');
  setTimeout(() => {
    els.breakCodeBtn.classList.remove('is-pressing');
  }, 80);

  let x = event?.clientX;
  let y = event?.clientY;
  if (!x && !y && lastPointerPos) {
    x = lastPointerPos.x;
    y = lastPointerPos.y;
  }
  if (!x && !y) {
    const rect = els.breakCodeBtn.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  }

  const stamp = document.createElement('div');
  stamp.className = 'sabotage-stamp';
  stamp.textContent = 'SABOTAGED';
  stamp.style.left = `${x}px`;
  stamp.style.top = `${y}px`;
  document.body.appendChild(stamp);

  setTimeout(() => {
    stamp.classList.add('is-fading');
    setTimeout(() => stamp.remove(), 170);
  }, 540);
}

function triggerVerifiedStamp() {
  const target = document.querySelector('.evidence-pane') || document.body;
  const rect = target.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height * 0.36;

  const stamp = document.createElement('div');
  stamp.className = 'verified-stamp';
  stamp.textContent = 'VERIFIED CLEAN';
  stamp.style.left = `${x}px`;
  stamp.style.top = `${y}px`;
  document.body.appendChild(stamp);

  setTimeout(() => {
    stamp.classList.add('is-fading');
    setTimeout(() => stamp.remove(), 170);
  }, 720);
}

async function handleBreakCodeClick(event) {
  triggerBreakStamp(event);
  updateTimestampLine();

  setBanner(els.sabotageAlert, '');
  setBanner(els.engineNotice, '');
  clearDiagnostics();
  hideSolution();

  const rawSeed = els.seedInput.value.trim();
  const seed = rawSeed === '' ? null : Number.parseInt(rawSeed, 10);
  if (rawSeed !== '' && Number.isNaN(seed)) {
    setBanner(els.sabotageAlert, 'SABOTAGE HALTED — SEED MUST BE AN INTEGER.', 'sabotage');
    return;
  }

  const lang = currentLanguage();
  const adapter = getAdapter(lang);
  const apiKey = els.apiKeyInput.value.trim();
  const sourceCode = codeEditor ? codeEditor.getValue() : '';

  isOperationInFlight = true;
  updateButtons();

  try {
    const res = await adapter.mutate({
      source: sourceCode,
      inputsText: els.inputsInput.value,
      difficulty: els.difficultySelect.value,
      seed,
      apiKey,
      onNotice: (text) => {
        setBanner(els.engineNotice, text);
      },
    });

    if (res.notice) {
      setBanner(els.engineNotice, res.notice);
    }

    if (!res.ok) {
      activeRound = null;
      setStatusPill('IDLE');
      renderPendingRunsFromInputs();
      els.hiddenSummary.hidden = true;
      els.roundSummary.textContent = 'SABOTAGE HALTED';
      renderSabotageFailure(res);
      return;
    }

    activeRound = {
      language: lang,
      sourceEngine: res.source_engine || 'rules',
      originalSource: res.original_source,
      bugs: res.bugs,
      compareMode: res.compare_mode,
      visibleInputs: res.visible_inputs,
      hiddenInputs: res.hidden_inputs,
      solved: false,
    };

    setStatusPill('SABOTAGED');

    const sourceTag =
      activeRound.sourceEngine === 'prepared' ? ' · PREPARED SAMPLE' : '';
    els.roundSummary.textContent =
      `SABOTAGE ACTIVE · ${res.bug_count} BUG${res.bug_count > 1 ? 'S' : ''} (${String(res.difficulty).toUpperCase()} · ${String(res.compare_mode).toUpperCase()}${sourceTag})`;

    const rawRuns = res.visible_inputs.map((block, i) => ({
      stdin: block,
      expected: res.expected_texts[i],
      actual: res.mutated_texts[i],
      passed: res.expected_texts[i] === res.mutated_texts[i],
    }));
    const displayRuns = buildDisplayRuns(rawRuns);
    renderProgramRuns(displayRuns, 'sabotage');

    const visPassed = displayRuns.filter((r) => r.passed).length;
    updateSummaryBar(visPassed, displayRuns.length, 'sabotage');

    els.hiddenSummary.textContent =
      res.hidden_inputs.length > 0
        ? `HIDDEN CHECKS HELD BACK: ${res.hidden_inputs.length}`
        : 'HIDDEN CHECKS HELD BACK: 0 (ADD 3+ STDIN BLOCKS SEPARATED BY --- TO ENABLE HIDDEN CHECKS)';
    els.hiddenSummary.hidden = false;

    // Never mark, highlight, or scroll to sabotaged lines before solving.
    codeEditor?.setValue(res.mutated_source);
  } catch (err) {
    setBanner(
      els.sabotageAlert,
      `SABOTAGE HALTED — ${err instanceof Error ? err.message : String(err)}`,
      'sabotage'
    );
  } finally {
    isOperationInFlight = false;
    updateButtons();
  }
}

async function handleRunTestsClick() {
  if (isOperationInFlight) {
    return;
  }
  const activeLang = activeRound ? activeRound.language : currentLanguage();
  const adapter = getAdapter(activeLang);
  if (!adapter.isReady()) {
    return;
  }

  updateTimestampLine();
  clearDiagnostics();
  setBanner(
    els.checkFeedback,
    activeLang === 'cpp'
      ? 'COMPILING AND RUNNING ON WANDBOX...'
      : 'RUNNING PROGRAM CHECKS...'
  );

  isOperationInFlight = true;
  updateButtons();

  try {
    const candidateSource = codeEditor ? codeEditor.getValue() : '';

    // IDLE baseline run: execute clean code and animate badges from · -> ✓.
    if (!activeRound) {
      const blocks = normalizeStdinBlocksClient(els.inputsInput.value);
      els.roundSummary.textContent = 'RUNNING BASELINE';
      renderPendingRunsFromInputs();

      const res = await adapter.run({
        candidateSource,
        originalSource: candidateSource,
        visibleInputs: blocks,
        hiddenInputs: [],
        compareMode: 'stdout',
      });

      if (!res.ok) {
        if (res.error_code === 'compile_error' && res.compiler_error) {
          setBanner(
            els.checkFeedback,
            'COMPILATION HALTED — INSPECT DIAGNOSTICS BELOW.',
            'sabotage'
          );
          els.compilerErrorBox.textContent = res.compiler_error;
          els.compilerErrorBox.hidden = false;
        } else {
          setBanner(
            els.checkFeedback,
            `RUNTIME HALTED — ${res.error || 'CHECK HALTED.'}`,
            'sabotage'
          );
        }
        els.roundSummary.textContent = 'BASELINE HALTED';
        updateSummaryBar(0, blocks.length, 'sabotage');
        return;
      }

      const rawRuns = res.visible_results.map((r) => ({
        stdin: r.input_block,
        expected: r.expected,
        actual: r.actual,
        passed: r.passed,
      }));
      const displayRuns = buildDisplayRuns(rawRuns);
      renderProgramRuns(displayRuns, 'clean-enter');
      els.roundSummary.textContent = 'BASELINE CLEAN';
      const basePassed = displayRuns.filter((r) => r.passed).length;
      updateSummaryBar(basePassed, displayRuns.length, 'verified');
      setBanner(
        els.checkFeedback,
        `VERIFIED CLEAN — ${displayRuns.length} OUTPUT CHECK(S) PASSED.`,
        'verified'
      );
      return;
    }

    // Active sabotage round verification.
    const res = await adapter.run({
      candidateSource,
      originalSource: activeRound.originalSource,
      visibleInputs: activeRound.visibleInputs,
      hiddenInputs: activeRound.hiddenInputs,
      compareMode: activeRound.compareMode,
    });

    if (!res.ok) {
      setStatusPill('SABOTAGED');
      if (res.error_code === 'compile_error' && res.compiler_error) {
        setBanner(
          els.checkFeedback,
          'COMPILATION HALTED — INSPECT DIAGNOSTICS BELOW.',
          'sabotage'
        );
        els.compilerErrorBox.textContent = res.compiler_error;
        els.compilerErrorBox.hidden = false;
      } else {
        setBanner(
          els.checkFeedback,
          `SABOTAGE ACTIVE — ${res.error || 'CHECK HALTED.'}`,
          'sabotage'
        );
      }
      return;
    }

    const rawRuns = res.visible_results.map((r) => ({
      stdin: r.input_block,
      expected: r.expected,
      actual: r.actual,
      passed: r.passed,
    }));
    const displayRuns = buildDisplayRuns(rawRuns);
    // Post-sabotage check uses instant swap with no slide/shake animation.
    renderProgramRuns(displayRuns, 'instant');

    const totalChecks = displayRuns.length + res.hidden_total;
    const passedChecks =
      displayRuns.filter((r) => r.passed).length + res.hidden_passed;

    if (res.passed_all) {
      activeRound.solved = true;
      setStatusPill('VERIFIED');
      els.roundSummary.textContent = 'VERIFIED CLEAN';
      updateSummaryBar(totalChecks, totalChecks, 'verified');
      setBanner(
        els.checkFeedback,
        `VERIFIED CLEAN — ALL ${displayRuns.length} VISIBLE & ${res.hidden_total} HIDDEN CHECK(S) MATCH ORIGINAL.`,
        'verified'
      );
      triggerVerifiedStamp();
      revealSolution();
      return;
    }

    setStatusPill('SABOTAGED');
    updateSummaryBar(passedChecks, totalChecks, 'sabotage');
    const visibleFailed = displayRuns.filter((r) => !r.passed).length;
    if (visibleFailed === 0 && res.hidden_failed > 0) {
      setBanner(
        els.checkFeedback,
        `MUTATION DETECTED — VISIBLE RUNS CLEAN, ${res.hidden_failed} OF ${res.hidden_total} HIDDEN RUN(S) DIVERGE.`,
        'sabotage'
      );
    } else {
      setBanner(
        els.checkFeedback,
        `MUTATION DETECTED — ${visibleFailed} VISIBLE & ${res.hidden_failed} HIDDEN RUN(S) DIVERGE.`,
        'sabotage'
      );
    }
  } catch (err) {
    setBanner(
      els.checkFeedback,
      `RUNTIME HALTED — ${err instanceof Error ? err.message : String(err)}`,
      'sabotage'
    );
  } finally {
    isOperationInFlight = false;
    updateButtons();
  }
}

function loadSampleForLanguage() {
  const lang = currentLanguage();
  const sample = DEMO_SAMPLES[lang];
  updateSrcLabel(lang);
  codeEditor?.setLanguage(lang);
  codeEditor?.setValue(sample.code);
  els.inputsInput.value = sample.inputs;
  els.difficultySelect.value = 'normal';
  els.seedInput.value = '1';
  resetEvidenceLog();
  updateRuntimeReadout();
}

function startNewSession() {
  sessionNumber += 1;
  const lang = currentLanguage();
  updateSrcLabel(lang);
  codeEditor?.setLanguage(lang);
  codeEditor?.setValue('');
  els.inputsInput.value = '';
  els.seedInput.value = '';
  resetEvidenceLog();
  updateRuntimeReadout();
  codeEditor?.focus();
}

function handleLanguageChange() {
  loadSampleForLanguage();
}

document.addEventListener('pointerdown', (e) => {
  lastPointerPos = { x: e.clientX, y: e.clientY };
});

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    if (!els.runTestsBtn.disabled) {
      e.preventDefault();
      handleRunTestsClick();
    }
  }
});

els.languageSelect.addEventListener('change', handleLanguageChange);
els.newSessionBtn.addEventListener('click', startNewSession);
els.sampleBtn.addEventListener('click', loadSampleForLanguage);
els.editorEmptyState.addEventListener('click', () => {
  loadSampleForLanguage();
  codeEditor?.focus();
});
els.inputsInput.addEventListener('input', () => {
  if (!activeRound) {
    renderPendingRunsFromInputs();
  }
});
els.breakCodeBtn.addEventListener('click', handleBreakCodeClick);
els.runTestsBtn.addEventListener('click', handleRunTestsClick);

function init() {
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  if (els.shortcutHint) {
    els.shortcutHint.textContent = isMac ? '⌘↵' : 'Ctrl+Enter';
  }

  const initialLang = currentLanguage();
  const sample = DEMO_SAMPLES[initialLang];
  updateSrcLabel(initialLang);
  updateRuntimeReadout();

  codeEditor = createCodeEditor(els.editorHost, {
    initialValue: sample.code,
    language: initialLang,
    onRunTests: () => {
      if (!els.runTestsBtn.disabled) {
        handleRunTestsClick();
      }
    },
    onChange: (value) => {
      syncEditorEmptyState(value);
    },
  });

  syncEditorEmptyState(sample.code);
  els.inputsInput.value = sample.inputs;
  els.difficultySelect.value = 'normal';
  els.seedInput.value = '1';
  resetEvidenceLog();
  pythonAdapter.start();
}

init();
