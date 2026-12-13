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
  apiKeyInput: document.getElementById('api-key-input'),
  inputsInput: document.getElementById('inputs-input'),
  seedInput: document.getElementById('seed-input'),
  engineNotice: document.getElementById('engine-notice'),
  sabotageAlert: document.getElementById('sabotage-alert'),
  checkFeedback: document.getElementById('check-feedback'),
  compilerErrorBox: document.getElementById('compiler-error-box'),
  roundSummary: document.getElementById('round-summary'),
  emptyDossier: document.getElementById('empty-dossier'),
  visibleResults: document.getElementById('visible-results'),
  hiddenSummary: document.getElementById('hidden-summary'),
  solutionReveal: document.getElementById('solution-reveal'),
  revealedBugsList: document.getElementById('revealed-bugs-list'),
  revealedOriginalCode: document.getElementById('revealed-original-code'),
  runTestsBtn: document.getElementById('run-tests-btn'),
  breakCodeBtn: document.getElementById('break-code-btn'),
};

let isOperationInFlight = false;
// Hold originalSource, bugs, and explanations strictly in RAM until solved.
let activeRound = null;
let pyodideReadout = 'PYODIDE · STARTING';
let lastPointerPos = null;
let codeEditor = null;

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
  const langReady = getAdapter().isReady();
  els.breakCodeBtn.disabled = isOperationInFlight || !langReady;
  els.runTestsBtn.disabled =
    isOperationInFlight || !activeRound || !getAdapter(activeRound.language).isReady();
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

function formatStdinCell(block) {
  return block === '' ? '(none)' : block;
}

function renderProgramRuns(runs) {
  clearElement(els.visibleResults);
  if (!runs || runs.length === 0) {
    els.emptyDossier.hidden = false;
    return;
  }

  els.emptyDossier.hidden = true;
  runs.forEach((run, index) => {
    const card = document.createElement('article');
    card.className = 'run-card';
    card.dataset.passed = String(run.passed);

    const head = document.createElement('div');
    head.className = 'run-card-head';

    const title = document.createElement('span');
    title.textContent = `PROGRAM RUN #${index + 1}`;

    const badge = document.createElement('span');
    badge.textContent = run.passed ? 'VERIFIED CLEAN' : 'MUTATION DETECTED';

    head.appendChild(title);
    head.appendChild(badge);
    card.appendChild(head);

    const body = document.createElement('div');
    body.className = 'run-card-body';

    const inputWrap = document.createElement('div');
    inputWrap.className = 'io-block';
    const inputLabel = document.createElement('span');
    inputLabel.className = 'io-label';
    inputLabel.textContent = 'STDIN INPUT';
    const inputPre = document.createElement('pre');
    inputPre.className = 'io-pre';
    inputPre.textContent = formatStdinCell(run.stdin);
    inputWrap.appendChild(inputLabel);
    inputWrap.appendChild(inputPre);
    body.appendChild(inputWrap);

    const ioGrid = document.createElement('div');
    ioGrid.className = 'run-io-grid';

    const expWrap = document.createElement('div');
    expWrap.className = 'io-block';
    const expLabel = document.createElement('span');
    expLabel.className = 'io-label';
    expLabel.textContent = 'EXPECTED OUTPUT';
    const expPre = document.createElement('pre');
    expPre.className = 'io-pre';
    expPre.textContent = run.expected;
    expWrap.appendChild(expLabel);
    expWrap.appendChild(expPre);

    const actWrap = document.createElement('div');
    actWrap.className = 'io-block';
    const actLabel = document.createElement('span');
    actLabel.className = 'io-label';
    actLabel.textContent = 'ACTUAL OUTPUT';
    const actPre = document.createElement('pre');
    actPre.className = 'io-pre';
    actPre.textContent = run.actual;
    actWrap.appendChild(actLabel);
    actWrap.appendChild(actPre);

    ioGrid.appendChild(expWrap);
    ioGrid.appendChild(actWrap);
    body.appendChild(ioGrid);

    card.appendChild(body);
    els.visibleResults.appendChild(card);
  });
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
  setBanner(els.engineNotice, '');
  setBanner(els.sabotageAlert, '');
  clearDiagnostics();
  hideSolution();
  clearElement(els.visibleResults);
  els.emptyDossier.hidden = false;
  els.hiddenSummary.textContent = '';
  els.hiddenSummary.hidden = true;
  els.roundSummary.textContent = 'AWAITING SABOTAGE';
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

async function handleBreakCodeClick(event) {
  triggerBreakStamp(event);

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
      clearElement(els.visibleResults);
      els.emptyDossier.hidden = false;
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

    const runs = res.visible_inputs.map((block, i) => ({
      stdin: block,
      expected: res.expected_texts[i],
      actual: res.mutated_texts[i],
      passed: res.expected_texts[i] === res.mutated_texts[i],
    }));
    renderProgramRuns(runs);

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
  if (!activeRound || isOperationInFlight) {
    return;
  }
  clearDiagnostics();
  setBanner(
    els.checkFeedback,
    activeRound.language === 'cpp'
      ? 'COMPILING AND RUNNING ON WANDBOX...'
      : 'RUNNING PROGRAM CHECKS...'
  );

  isOperationInFlight = true;
  updateButtons();

  try {
    const adapter = getAdapter(activeRound.language);
    const candidateSource = codeEditor ? codeEditor.getValue() : '';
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

    const runs = res.visible_results.map((r) => ({
      stdin: r.input_block,
      expected: r.expected,
      actual: r.actual,
      passed: r.passed,
    }));
    renderProgramRuns(runs);

    if (res.passed_all) {
      activeRound.solved = true;
      setStatusPill('VERIFIED');
      setBanner(
        els.checkFeedback,
        `VERIFIED CLEAN — ALL ${res.visible_results.length} VISIBLE & ${res.hidden_total} HIDDEN RUN(S) MATCH ORIGINAL.`,
        'verified'
      );
      revealSolution();
      return;
    }

    setStatusPill('SABOTAGED');
    const visibleFailed = res.visible_results.filter((r) => !r.passed).length;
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
els.breakCodeBtn.addEventListener('click', handleBreakCodeClick);
els.runTestsBtn.addEventListener('click', handleRunTestsClick);

function init() {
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
