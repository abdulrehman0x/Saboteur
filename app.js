// Routes Saboteur UI between Python and C++ adapters while keeping round secrets out of the DOM.
import {
  createPythonAdapter,
  PYTHON_SAMPLE_CODE,
  PYTHON_SAMPLE_INPUTS,
} from './adapters/python-adapter.js';
import {
  createCppAdapter,
  CPP_SAMPLE_CODE,
  CPP_SAMPLE_INPUTS,
} from './adapters/cpp-adapter.js';
import {
  createJavascriptAdapter,
  JS_SAMPLE_CODE,
  JS_SAMPLE_INPUTS,
} from './adapters/javascript.js';

const els = {
  progress: document.getElementById('pyodide-progress'),
  runtimeStatus: document.getElementById('runtime-status'),
  apiKeyInput: document.getElementById('api-key-input'),
  languageSelect: document.getElementById('language-select'),
  sampleBtn: document.getElementById('sample-btn'),
  sourceLabel: document.getElementById('source-label'),
  sourceInput: document.getElementById('source-input'),
  inputsInput: document.getElementById('inputs-input'),
  difficultySelect: document.getElementById('difficulty-select'),
  seedInput: document.getElementById('seed-input'),
  sabotageBtn: document.getElementById('sabotage-btn'),
  engineNotice: document.getElementById('engine-notice'),
  sabotageError: document.getElementById('sabotage-error'),
  workspaceSection: document.getElementById('workspace-section'),
  roundSummary: document.getElementById('round-summary'),
  visibleResults: document.getElementById('visible-results'),
  hiddenSummary: document.getElementById('hidden-summary'),
  brokenCodeInput: document.getElementById('broken-code-input'),
  checkBtn: document.getElementById('check-btn'),
  checkFeedback: document.getElementById('check-feedback'),
  compilerErrorBox: document.getElementById('compiler-error-box'),
  solutionReveal: document.getElementById('solution-reveal'),
  revealedBugsList: document.getElementById('revealed-bugs-list'),
  revealedOriginalCode: document.getElementById('revealed-original-code'),
};

let isOperationInFlight = false;
// Hold originalSource, bugs, and explanations solely in RAM until solved.
let activeRound = null;

function currentLanguage() {
  const val = els.languageSelect.value;
  if (val === 'cpp' || val === 'javascript') {
    return val;
  }
  return 'python';
}

const pythonAdapter = createPythonAdapter({
  onProgress: (percent, message) => {
    els.progress.value = percent;
    els.runtimeStatus.textContent = message;
  },
  onReady: () => updateButtons(),
  onInitError: (errMsg) => {
    els.runtimeStatus.textContent = `Failed to load Pyodide: ${errMsg}`;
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

function updateButtons() {
  const langReady = getAdapter().isReady();
  els.sabotageBtn.disabled = isOperationInFlight || !langReady;
  els.checkBtn.disabled =
    isOperationInFlight || !activeRound || !getAdapter(activeRound.language).isReady();
}

function clearElement(el) {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function formatStdinCell(block) {
  return block === '' ? '(no stdin)' : block;
}

function renderVisibleTable(rows) {
  clearElement(els.visibleResults);
  const table = document.createElement('table');
  table.border = '1';
  table.cellPadding = '6';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const label of ['Stdin', 'Expected', 'Current Output', 'Status']) {
    const th = document.createElement('th');
    th.textContent = label;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const value of [row.stdin, row.expected, row.actual, row.status]) {
      const td = document.createElement('td');
      const pre = document.createElement('pre');
      pre.textContent = value;
      td.appendChild(pre);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  els.visibleResults.appendChild(table);
}

function renderSabotageError(res) {
  clearElement(els.sabotageError);
  const pre = document.createElement('pre');
  pre.textContent = res.error || 'Could not sabotage this program.';
  els.sabotageError.appendChild(pre);

  if (res.error_code === 'insufficient_mutations' && res.suggested_difficulty) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `Switch to ${res.suggested_difficulty}`;
    btn.addEventListener('click', () => {
      els.difficultySelect.value = res.suggested_difficulty;
      clearElement(els.sabotageError);
      handleSabotageClick();
    });
    els.sabotageError.appendChild(btn);
  }
}

function revealSolution() {
  if (!activeRound || !activeRound.solved) {
    return;
  }
  clearElement(els.revealedBugsList);
  for (const bug of activeRound.bugs) {
    const li = document.createElement('li');
    const baseText = `Line ${bug.line}: changed "${bug.original}" to "${bug.mutated}"`;
    if (activeRound.sourceEngine === 'ai' && bug.explanation) {
      li.textContent = `${baseText} — AI-written explanation: ${bug.explanation}`;
    } else if (activeRound.sourceEngine === 'prepared' && bug.explanation) {
      li.textContent = `${baseText} — ${bug.explanation}`;
    } else {
      li.textContent = `${baseText} (${bug.kind})`;
    }
    els.revealedBugsList.appendChild(li);
  }
  els.revealedOriginalCode.textContent = activeRound.originalSource;
  els.solutionReveal.hidden = false;
}

function hideSolution() {
  clearElement(els.revealedBugsList);
  els.revealedOriginalCode.textContent = '';
  els.solutionReveal.hidden = true;
}

function clearCheckErrors() {
  els.checkFeedback.textContent = '';
  els.compilerErrorBox.textContent = '';
  els.compilerErrorBox.hidden = true;
}

async function handleSabotageClick() {
  clearElement(els.sabotageError);
  els.engineNotice.textContent = '';
  clearCheckErrors();
  hideSolution();

  const rawSeed = els.seedInput.value.trim();
  const seed = rawSeed === '' ? null : Number.parseInt(rawSeed, 10);
  if (rawSeed !== '' && Number.isNaN(seed)) {
    els.sabotageError.textContent = 'Seed must be an integer.';
    return;
  }

  const lang = currentLanguage();
  const adapter = getAdapter(lang);
  const apiKey = els.apiKeyInput.value.trim();

  isOperationInFlight = true;
  updateButtons();

  try {
    const res = await adapter.mutate({
      source: els.sourceInput.value,
      inputsText: els.inputsInput.value,
      difficulty: els.difficultySelect.value,
      seed,
      apiKey,
      onNotice: (text) => {
        els.engineNotice.textContent = text;
      },
    });

    if (res.notice) {
      els.engineNotice.textContent = res.notice;
    }

    if (!res.ok) {
      activeRound = null;
      els.workspaceSection.hidden = true;
      renderSabotageError(res);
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

    const sourceTag =
      activeRound.sourceEngine === 'prepared' ? ' · prepared sample' : '';
    els.roundSummary.textContent =
      `Planted ${res.bug_count} bug${res.bug_count > 1 ? 's' : ''} (${res.difficulty}, comparing ${res.compare_mode}${sourceTag}).`;

    const rows = res.visible_inputs.map((block, i) => ({
      stdin: formatStdinCell(block),
      expected: res.expected_texts[i],
      actual: res.mutated_texts[i],
      status: res.expected_texts[i] === res.mutated_texts[i] ? 'PASS' : 'FAIL',
    }));
    renderVisibleTable(rows);

    els.hiddenSummary.textContent =
      res.hidden_inputs.length > 0
        ? `Hidden checks held back: ${res.hidden_inputs.length}`
        : 'Hidden checks held back: 0 (add 3+ stdin blocks separated by --- to enable hidden checks)';

    els.brokenCodeInput.value = res.mutated_source;
    els.workspaceSection.hidden = false;
  } catch (err) {
    els.sabotageError.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    isOperationInFlight = false;
    updateButtons();
  }
}

async function handleCheckClick() {
  if (!activeRound) {
    return;
  }
  clearCheckErrors();
  els.checkFeedback.textContent =
    activeRound.language === 'cpp' ? 'Compiling and running on Wandbox...' : 'Running checks...';

  isOperationInFlight = true;
  updateButtons();

  try {
    const adapter = getAdapter(activeRound.language);
    const res = await adapter.run({
      candidateSource: els.brokenCodeInput.value,
      originalSource: activeRound.originalSource,
      visibleInputs: activeRound.visibleInputs,
      hiddenInputs: activeRound.hiddenInputs,
      compareMode: activeRound.compareMode,
    });

    if (!res.ok) {
      if (res.error_code === 'compile_error' && res.compiler_error) {
        els.checkFeedback.textContent = 'Compilation failed — fix the compiler error below:';
        els.compilerErrorBox.textContent = res.compiler_error;
        els.compilerErrorBox.hidden = false;
      } else {
        els.checkFeedback.textContent = res.error || 'Check failed.';
      }
      return;
    }

    const rows = res.visible_results.map((r) => ({
      stdin: formatStdinCell(r.input_block),
      expected: r.expected,
      actual: r.actual,
      status: r.passed ? 'PASS' : 'FAIL',
    }));
    renderVisibleTable(rows);

    if (res.passed_all) {
      activeRound.solved = true;
      els.checkFeedback.textContent =
        `Solved! All ${res.visible_results.length} visible and ${res.hidden_total} hidden check(s) match the original.`;
      revealSolution();
      return;
    }

    const visibleFailed = res.visible_results.filter((r) => !r.passed).length;
    if (visibleFailed === 0 && res.hidden_failed > 0) {
      els.checkFeedback.textContent =
        `Visible checks passed, but ${res.hidden_failed} of ${res.hidden_total} hidden check(s) still fail.`;
    } else {
      els.checkFeedback.textContent =
        `${visibleFailed} visible and ${res.hidden_failed} hidden check(s) still fail.`;
    }
  } catch (err) {
    els.checkFeedback.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    isOperationInFlight = false;
    updateButtons();
  }
}

function loadSampleForLanguage() {
  const lang = currentLanguage();
  if (lang === 'cpp') {
    els.sourceLabel.textContent = 'C++ program (complete program with main() reading from stdin):';
    els.sourceInput.value = CPP_SAMPLE_CODE;
    els.inputsInput.value = CPP_SAMPLE_INPUTS;
  } else if (lang === 'javascript') {
    els.sourceLabel.textContent = 'JavaScript script (any script, optional stdin via input(), prints via console.log):';
    els.sourceInput.value = JS_SAMPLE_CODE;
    els.inputsInput.value = JS_SAMPLE_INPUTS;
  } else {
    els.sourceLabel.textContent = 'Python script (functions, classes, or top-level code):';
    els.sourceInput.value = PYTHON_SAMPLE_CODE;
    els.inputsInput.value = PYTHON_SAMPLE_INPUTS;
  }
  els.difficultySelect.value = 'normal';
  els.seedInput.value = '1';
  updateButtons();
}

els.languageSelect.addEventListener('change', loadSampleForLanguage);
els.sampleBtn.addEventListener('click', loadSampleForLanguage);
els.sabotageBtn.addEventListener('click', handleSabotageClick);
els.checkBtn.addEventListener('click', handleCheckClick);

loadSampleForLanguage();
pythonAdapter.start();
