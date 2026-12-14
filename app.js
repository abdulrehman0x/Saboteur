// Routes Saboteur UI between Python, JavaScript, and C++ adapters while keeping round secrets out of the DOM.
import { createCodeEditor } from './editor.js';
import { createPythonAdapter } from './adapters/python-adapter.js';
import { createCppAdapter } from './adapters/cpp-adapter.js';
import { createJavascriptAdapter } from './adapters/javascript.js';

const DEMO_SAMPLES = {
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

const els = {
  statusPill: document.getElementById('status-pill'),
  copyLinkBtn: document.getElementById('copy-link-btn'),
  newSessionBtn: document.getElementById('new-session-btn'),
  sampleBtn: document.getElementById('sample-btn'),
  srcLabel: document.getElementById('src-label'),
  languageSelect: document.getElementById('language-select'),
  difficultySelect: document.getElementById('difficulty-select'),
  editorHost: document.getElementById('editor-host'),
  editorEmptyState: document.getElementById('editor-empty-state'),
  runtimeStatus: document.getElementById('runtime-status'),
  sessionTimestamp: document.getElementById('session-timestamp'),
  bugsPlantedValue: document.getElementById('bugs-planted-value'),
  roundTimer: document.getElementById('round-timer'),
  giveUpBtn: document.getElementById('give-up-btn'),
  apiKeyInput: document.getElementById('api-key-input'),
  inputsInput: document.getElementById('inputs-input'),
  seedInput: document.getElementById('seed-input'),
  engineNotice: document.getElementById('engine-notice'),
  sabotageAlert: document.getElementById('sabotage-alert'),
  checkFeedback: document.getElementById('check-feedback'),
  compilerErrorBox: document.getElementById('compiler-error-box'),
  hintBox: document.getElementById('hint-box'),
  roundSummary: document.getElementById('round-summary'),
  visibleResults: document.getElementById('visible-results'),
  evidenceEmptyState: document.getElementById('evidence-empty-state'),
  hiddenSummary: document.getElementById('hidden-summary'),
  solutionReveal: document.getElementById('solution-reveal'),
  revealTitle: document.getElementById('reveal-title'),
  revealedBugsList: document.getElementById('revealed-bugs-list'),
  revealedOriginalCode: document.getElementById('revealed-original-code'),
  summaryCount: document.getElementById('summary-count'),
  summaryFill: document.getElementById('summary-fill'),
  shortcutHint: document.getElementById('shortcut-hint'),
  runTestsBtn: document.getElementById('run-tests-btn'),
  hintBtn: document.getElementById('hint-btn'),
  breakCodeBtn: document.getElementById('break-code-btn'),
  editorStage: document.querySelector('.editor-stage'),
  evidencePane: document.querySelector('.evidence-pane'),
  toastStack: document.getElementById('toast-stack'),
  pyodideRetryBtn: document.getElementById('pyodide-retry-btn'),
  srResultsLive: document.getElementById('sr-results-live'),
};

const MAX_DISPLAY_ROWS = 120;
const MAX_ANIMATED_ROWS = 24;
const MAX_CELL_CHARS = 280;
const PYODIDE_STALL_MS = 12000;

let isOperationInFlight = false;
let operationEpoch = 0;
// Hold originalSource, mutatedSource, bugs, and explanations strictly in RAM until solved/given up.
let activeRound = null;
let pyodideReadout = 'PYODIDE · STARTING';
let pyodideStallTimer = null;
let pyodideFailed = false;
let pyodideStalled = false;
let codeEditor = null;
let sessionNumber = 1;
let animTimers = [];
let stampTimers = [];
let activeStampOverlay = null;
let activeScanBar = null;
let activeScanAnim = null;
let currentUiState = 'IDLE';
let audioCtx = null;
let roundStartedAt = null;
let roundTimerInterval = null;
let roundElapsedSec = 0;
let hintIndex = 0;
let preferRuleEngineForSharedCase = false;

function prefersReducedMotion() {
  return Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function animatePhysicalKeyPress(btn) {
  if (!btn) {
    return;
  }
  btn.classList.add('is-pressing');
  setTimeout(() => {
    btn.classList.remove('is-pressing');
  }, 85);
  if (prefersReducedMotion() || typeof btn.animate !== 'function') {
    return;
  }
  btn.animate(
    [
      { transform: 'translateY(0)' },
      { transform: 'translateY(2px)' },
      { transform: 'translateY(0)' },
    ],
    {
      duration: 120,
      easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
    }
  );
}

function currentLanguage() {
  const val = els.languageSelect.value;
  if (val === 'cpp' || val === 'javascript') {
    return val;
  }
  return 'python';
}

function setStatusPill(state, { deferStamp = false } = {}) {
  const prevState = currentUiState;
  currentUiState = state;
  els.statusPill.dataset.state = state;
  els.statusPill.textContent = state;

  if (prevState !== state) {
    if (!prefersReducedMotion() && typeof els.statusPill.animate === 'function') {
      els.statusPill.animate(
        [
          { opacity: 0.4, transform: 'translateY(-1px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 110, easing: 'linear' }
      );
    }
    if (!deferStamp) {
      if (state === 'SABOTAGED') {
        triggerSabotageStamp();
      } else if (state === 'VERIFIED') {
        triggerVerifiedStamp();
      }
    }
  }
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

function showToast(message) {
  if (!els.toastStack || !message) {
    return;
  }
  const toast = document.createElement('div');
  toast.className = 'toast-item';
  toast.setAttribute('role', 'status');
  toast.textContent = message;
  els.toastStack.appendChild(toast);

  if (!prefersReducedMotion() && typeof toast.animate === 'function') {
    toast.animate(
      [
        { opacity: 0, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }

  while (els.toastStack.children.length > 4) {
    els.toastStack.firstElementChild.remove();
  }

  setTimeout(() => {
    toast.classList.add('is-fading');
    setTimeout(() => toast.remove(), 210);
  }, 3000);
}

function announceResults(text) {
  if (!els.srResultsLive || !text) {
    return;
  }
  els.srResultsLive.textContent = '';
  window.requestAnimationFrame(() => {
    if (els.srResultsLive) {
      els.srResultsLive.textContent = text;
    }
  });
}

function clearPyodideStallWatch() {
  if (pyodideStallTimer) {
    clearTimeout(pyodideStallTimer);
    pyodideStallTimer = null;
  }
}

function startPyodideStallWatch() {
  clearPyodideStallWatch();
  pyodideStalled = false;
  pyodideStallTimer = setTimeout(() => {
    if (!pythonAdapter.isReady() && !pyodideFailed) {
      pyodideStalled = true;
      updateRuntimeReadout();
    }
  }, PYODIDE_STALL_MS);
}

function updateRuntimeReadout() {
  const lang = currentLanguage();
  if (lang === 'python') {
    els.runtimeStatus.textContent = pyodideReadout;
    if (els.pyodideRetryBtn) {
      els.pyodideRetryBtn.hidden = !(pyodideFailed || pyodideStalled) || pythonAdapter.isReady();
    }
  } else if (lang === 'javascript') {
    els.runtimeStatus.textContent = 'JS WORKER · READY';
    if (els.pyodideRetryBtn) {
      els.pyodideRetryBtn.hidden = true;
    }
  } else {
    els.runtimeStatus.textContent = 'WANDBOX GCC · ONLINE';
    if (els.pyodideRetryBtn) {
      els.pyodideRetryBtn.hidden = true;
    }
  }
}

function updateSrcLabel(lang = currentLanguage()) {
  els.srcLabel.textContent = DEMO_SAMPLES[lang].fileLabel;
}

function updateButtons() {
  const readyLang = activeRound ? activeRound.language : currentLanguage();
  const langReady = getAdapter(readyLang).isReady();
  const canHint = Boolean(
    activeRound && !activeRound.solved && !activeRound.givenUp && activeRound.bugs?.length
  );
  els.breakCodeBtn.disabled = isOperationInFlight || !getAdapter().isReady();
  els.runTestsBtn.disabled = isOperationInFlight || !langReady;
  if (els.hintBtn) {
    els.hintBtn.hidden = !canHint;
    els.hintBtn.disabled = isOperationInFlight || !canHint;
  }
  if (els.pyodideRetryBtn) {
    els.pyodideRetryBtn.disabled = isOperationInFlight;
  }
}

const pythonAdapter = createPythonAdapter({
  onProgress: (percent, message) => {
    pyodideFailed = false;
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    const lower = String(message || '').toLowerCase();
    if (lower.includes('restarting')) {
      pyodideReadout = 'PYODIDE · RESTARTING';
    } else if (pct >= 100) {
      pyodideReadout = 'PYODIDE · READY';
      pyodideStalled = false;
      clearPyodideStallWatch();
    } else if (lower.includes('downloading pyodide')) {
      pyodideReadout = `PYODIDE · DOWNLOADING ${pct}%`;
    } else if (lower.includes('loading pyodide')) {
      pyodideReadout = `PYODIDE · STARTING (${pct}%)`;
    } else {
      pyodideReadout = `PYODIDE · ${pct}%`;
    }
    updateRuntimeReadout();
  },
  onReady: () => {
    pyodideFailed = false;
    pyodideStalled = false;
    clearPyodideStallWatch();
    pyodideReadout = 'PYODIDE · READY';
    updateRuntimeReadout();
    updateButtons();
  },
  onInitError: (errMsg) => {
    pyodideFailed = true;
    pyodideStalled = false;
    clearPyodideStallWatch();
    pyodideReadout = `PYODIDE FAULT · ${String(errMsg || 'INIT HALTED').toUpperCase()}`;
    updateRuntimeReadout();
    updateButtons();
    if (currentLanguage() === 'python') {
      setBanner(
        els.engineNotice,
        'PYTHON RUNTIME FAILED TO LOAD — CLICK RETRY ABOVE OR SWITCH LANG TO JAVASCRIPT.',
        'sabotage'
      );
      showToast('PYODIDE LOAD FAILED — RETRY OR USE JS');
      announceResults('Python runtime failed to load. Activate Retry or switch language to JavaScript.');
    }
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

function truncateCellText(text, maxChars = MAX_CELL_CHARS) {
  const str = String(text ?? '');
  if (str.length <= maxChars) {
    return str;
  }
  return `${str.slice(0, maxChars - 1)}…`;
}

function buildDisplayPlan(runs) {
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

function updateSummaryBar(passedCount, totalCount, tone) {
  els.summaryCount.dataset.tone = tone;
  if (tone === 'pending') {
    els.summaryCount.textContent = '—';
    els.summaryFill.dataset.tone = 'pending';
    els.summaryFill.style.transform = 'scaleX(0)';
    els.summaryFill.parentElement?.setAttribute('aria-valuenow', '0');
    return;
  }
  els.summaryCount.textContent = `${passedCount}/${totalCount}`;
  const pct = totalCount > 0 ? Math.round((passedCount / totalCount) * 100) : 0;
  els.summaryFill.dataset.tone = tone;
  els.summaryFill.style.transform = `scaleX(${(pct / 100).toFixed(4)})`;
  els.summaryFill.parentElement?.setAttribute('aria-valuenow', String(pct));
}

function applyRowStatus(row, badge, srStatusEl, actualEl, status, actualText) {
  row.dataset.status = status;
  if (status === 'pass') {
    badge.textContent = '✓';
    srStatusEl.textContent = 'Passed:';
    const compact = compactSingleLine(actualText, '(no output)');
    actualEl.textContent = truncateCellText(compact);
    actualEl.title = String(actualText ?? '').slice(0, 1000);
  } else if (status === 'fail') {
    badge.textContent = '✕';
    srStatusEl.textContent = 'Failed:';
    const compact = compactSingleLine(actualText, '(no output)');
    actualEl.textContent = truncateCellText(compact);
    actualEl.title = String(actualText ?? '').slice(0, 1000);
  } else {
    badge.textContent = '·';
    srStatusEl.textContent = 'Pending:';
    actualEl.textContent = '—';
    actualEl.title = '';
  }
}

function renderProgramRuns(runsOrPlan, transitionMode = 'instant') {
  clearAnimTimers();
  clearElement(els.visibleResults);

  const plan = Array.isArray(runsOrPlan)
    ? { rows: runsOrPlan, truncatedCount: 0, totalCount: runsOrPlan.length }
    : runsOrPlan || { rows: [], truncatedCount: 0, totalCount: 0 };
  const runs = plan.rows || [];

  if (runs.length === 0) {
    els.visibleResults.hidden = true;
    if (els.evidenceEmptyState) {
      els.evidenceEmptyState.hidden = false;
    }
    return;
  }

  els.visibleResults.hidden = false;
  if (els.evidenceEmptyState) {
    els.evidenceEmptyState.hidden = true;
  }

  const fragment = document.createDocumentFragment();
  const reduced = prefersReducedMotion();

  runs.forEach((run, index) => {
    const row = document.createElement('div');
    row.className = 'run-row';

    const badge = document.createElement('span');
    badge.className = 'run-badge';
    badge.setAttribute('aria-hidden', 'true');

    const srStatusEl = document.createElement('span');
    srStatusEl.className = 'sr-only';

    const center = document.createElement('div');
    center.className = 'run-center';

    const idEl = document.createElement('div');
    idEl.className = 'run-id';
    const prefix = run.labelPrefix || 'RUN';
    idEl.textContent = `${prefix}_${String(index + 1).padStart(2, '0')}`;

    const ioEl = document.createElement('div');
    ioEl.className = 'run-io';
    if (run.previewIo) {
      ioEl.textContent = truncateCellText(run.previewIo);
      ioEl.title = run.previewIo;
    } else if (run.labelPrefix === 'LINE') {
      const expDisplay = truncateCellText(run.expected);
      ioEl.textContent = `expected: ${expDisplay}`;
      ioEl.title = `Expected line ${index + 1}: ${String(run.expected ?? '').slice(0, 1000)}`;
    } else {
      const stdinText = truncateCellText(compactSingleLine(run.stdin, '(no stdin)'), 140);
      const expectedText =
        run.status === 'pending'
          ? 'awaiting run'
          : truncateCellText(compactSingleLine(run.expected, '(no output)'), 140);
      ioEl.textContent = `${stdinText} → ${expectedText}`;
      ioEl.title = `${String(run.stdin || '(no stdin)').slice(0, 400)}\n→\n${String(run.expected ?? '').slice(0, 400)}`;
    }

    center.appendChild(srStatusEl);
    center.appendChild(idEl);
    center.appendChild(ioEl);

    const actualEl = document.createElement('div');
    actualEl.className = 'run-actual';

    row.appendChild(badge);
    row.appendChild(center);
    row.appendChild(actualEl);
    fragment.appendChild(row);

    const targetStatus =
      run.status === 'pending' ? 'pending' : run.passed ? 'pass' : 'fail';
    const shouldAnimate = !reduced && index < MAX_ANIMATED_ROWS;

    if (transitionMode === 'clean-enter' && shouldAnimate) {
      applyRowStatus(row, badge, srStatusEl, actualEl, 'pending', '');
      const timer = setTimeout(() => {
        applyRowStatus(row, badge, srStatusEl, actualEl, targetStatus, run.actual);
        if (typeof badge.animate === 'function') {
          badge.animate(
            [
              { opacity: 0.25, transform: 'rotateX(-85deg) translateY(4px)' },
              { opacity: 1, transform: 'rotateX(0deg) translateY(0)' },
            ],
            { duration: 170, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
      }, index * 80);
      animTimers.push(timer);
    } else if (transitionMode === 'sabotage' && shouldAnimate) {
      applyRowStatus(row, badge, srStatusEl, actualEl, 'pass', run.expected);
      const timer = setTimeout(() => {
        applyRowStatus(row, badge, srStatusEl, actualEl, targetStatus, run.actual);
        if (typeof badge.animate === 'function') {
          badge.animate(
            [{ transform: 'rotateX(85deg)' }, { transform: 'rotateX(0deg)' }],
            { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
        if (targetStatus === 'fail' && typeof row.animate === 'function') {
          row.animate(
            [
              { transform: 'translateX(0)' },
              { transform: 'translateX(-2px)' },
              { transform: 'translateX(2px)' },
              { transform: 'translateX(-2px)' },
              { transform: 'translateX(0)' },
            ],
            { duration: 200, easing: 'linear' }
          );
        }
      }, index * 60);
      animTimers.push(timer);
    } else {
      applyRowStatus(row, badge, srStatusEl, actualEl, targetStatus, run.actual);
    }
  });

  if (plan.truncatedCount > 0) {
    const capNote = document.createElement('div');
    capNote.className = 'run-truncation-note';
    capNote.textContent = `SHOWING FIRST ${runs.length} OF ${plan.totalCount} OUTPUT LINES · ALL ${plan.totalCount} CHECKED IN SUMMARY`;
    fragment.appendChild(capNote);
  }

  els.visibleResults.appendChild(fragment);
}

function renderPendingRunsFromInputs(sourceOverride = null) {
  const sourceText = sourceOverride !== null ? sourceOverride : codeEditor ? codeEditor.getValue() : '';
  if (!String(sourceText ?? '').trim()) {
    renderProgramRuns([], 'pending');
    els.roundSummary.textContent = 'AWAITING INPUT';
    updateSummaryBar(0, 0, 'pending');
    return;
  }

  const lang = currentLanguage();
  const sample = DEMO_SAMPLES[lang];
  const inputsRaw = els.inputsInput.value;

  if (
    sample?.previewRuns &&
    !inputsRaw.trim() &&
    sourceText.trim() === sample.code.trim()
  ) {
    const pendingPreview = sample.previewRuns.map((item) => ({
      ...item,
      stdin: '',
      actual: '',
      status: 'pending',
      passed: false,
    }));
    renderProgramRuns(pendingPreview, 'pending');
    els.roundSummary.textContent = 'AWAITING RUN';
    updateSummaryBar(0, pendingPreview.length, 'pending');
    return;
  }

  const blocks = normalizeStdinBlocksClient(inputsRaw);
  const pendingRuns = blocks.map((stdin) => ({
    stdin,
    expected: '',
    actual: '',
    status: 'pending',
    passed: false,
  }));
  renderProgramRuns(pendingRuns, 'pending');
  els.roundSummary.textContent = 'AWAITING RUN';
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

function formatElapsed(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function updateTelemetry() {
  if (els.bugsPlantedValue) {
    els.bugsPlantedValue.textContent = activeRound ? String(activeRound.bugs.length) : '—';
  }
  if (els.roundTimer) {
    els.roundTimer.textContent = formatElapsed(roundElapsedSec);
  }
  if (els.giveUpBtn) {
    const canGiveUp = Boolean(activeRound && !activeRound.solved && !activeRound.givenUp);
    els.giveUpBtn.hidden = !canGiveUp;
    els.giveUpBtn.disabled = isOperationInFlight || !canGiveUp;
  }
}

function stopRoundTimer() {
  if (roundTimerInterval) {
    clearInterval(roundTimerInterval);
    roundTimerInterval = null;
  }
  if (roundStartedAt !== null) {
    roundElapsedSec = Math.floor((Date.now() - roundStartedAt) / 1000);
    roundStartedAt = null;
  }
  updateTelemetry();
}

function resetRoundTimer() {
  if (roundTimerInterval) {
    clearInterval(roundTimerInterval);
    roundTimerInterval = null;
  }
  roundStartedAt = null;
  roundElapsedSec = 0;
  updateTelemetry();
}

function startRoundTimer() {
  resetRoundTimer();
  roundStartedAt = Date.now();
  roundTimerInterval = setInterval(() => {
    if (roundStartedAt !== null) {
      roundElapsedSec = Math.floor((Date.now() - roundStartedAt) / 1000);
      if (els.roundTimer) {
        els.roundTimer.textContent = formatElapsed(roundElapsedSec);
      }
    }
  }, 500);
  updateTelemetry();
}

function explainPlantedBug(bug, sourceEngine) {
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

function revealSolution() {
  if (!activeRound || (!activeRound.solved && !activeRound.givenUp)) {
    return;
  }
  clearElement(els.revealedBugsList);
  const origLines = String(activeRound.originalSource ?? '').split('\n');
  const mutLines = String(activeRound.mutatedSource ?? '').split('\n');

  if (els.solutionReveal && els.revealTitle) {
    if (activeRound.givenUp && !activeRound.solved) {
      els.solutionReveal.dataset.tone = 'sabotage';
      els.revealTitle.textContent = 'Declassified Planted Bugs (Gave Up)';
    } else {
      delete els.solutionReveal.dataset.tone;
      els.revealTitle.textContent = 'Declassified Planted Bugs';
    }
  }

  const cards = [];
  for (const bug of activeRound.bugs) {
    const li = document.createElement('li');
    li.className = 'evidence-bug-card';

    const header = document.createElement('div');
    header.className = 'bug-card-header';

    const lineSpan = document.createElement('span');
    lineSpan.className = 'bug-line-tag';
    lineSpan.textContent = `LINE ${bug.line}`;

    const tokenSummary = document.createElement('span');
    tokenSummary.className = 'bug-token-summary';
    const origCode = document.createElement('code');
    origCode.className = 'bug-diff-code';
    origCode.textContent = bug.original;
    const arrow = document.createTextNode('→');
    const mutCode = document.createElement('code');
    mutCode.className = 'bug-diff-code';
    mutCode.textContent = bug.mutated;
    tokenSummary.append(origCode, arrow, mutCode);

    header.append(lineSpan, tokenSummary);
    li.appendChild(header);

    const diffBlock = document.createElement('pre');
    diffBlock.className = 'bug-diff-block';

    const delLine = document.createElement('span');
    delLine.className = 'diff-del';
    const delTag = document.createElement('span');
    delTag.className = 'diff-tag';
    delTag.textContent = 'BEFORE';
    const delCode = document.createElement('span');
    delCode.textContent = `- ${origLines[bug.line - 1] ?? bug.original}`;
    delLine.append(delTag, delCode);

    const addLine = document.createElement('span');
    addLine.className = 'diff-add';
    const addTag = document.createElement('span');
    addTag.className = 'diff-tag';
    addTag.textContent = 'AFTER';
    const addCode = document.createElement('span');
    addCode.textContent = `+ ${mutLines[bug.line - 1] ?? bug.mutated}`;
    addLine.append(addTag, addCode);

    diffBlock.append(delLine, addLine);
    li.appendChild(diffBlock);

    const detail = document.createElement('div');
    detail.className = 'bug-explanation';
    detail.textContent = explainPlantedBug(bug, activeRound.sourceEngine);
    li.appendChild(detail);

    els.revealedBugsList.appendChild(li);
    cards.push(li);
  }
  els.revealedOriginalCode.textContent = activeRound.originalSource;
  els.solutionReveal.hidden = false;

  if (!prefersReducedMotion()) {
    cards.forEach((card, index) => {
      if (typeof card.animate === 'function') {
        card.animate(
          [
            { opacity: 0, transform: 'translateX(-22px)' },
            { opacity: 1, transform: 'translateX(0)' },
          ],
          {
            duration: 240,
            delay: index * 110,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'both',
          }
        );
      }
    });
  }

  codeEditor?.setVerifiedLines(activeRound.bugs.map((b) => b.line));
  updateTelemetry();
}

function hideSolution() {
  clearElement(els.revealedBugsList);
  els.revealedOriginalCode.textContent = '';
  els.solutionReveal.hidden = true;
  if (els.solutionReveal) {
    delete els.solutionReveal.dataset.tone;
  }
  codeEditor?.setVerifiedLines([]);
}

function hideHint() {
  if (!els.hintBox) {
    return;
  }
  els.hintBox.textContent = '';
  els.hintBox.hidden = true;
}

function formatBugCategoryHint(bug) {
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

function handleHintClick() {
  if (
    isOperationInFlight ||
    !activeRound ||
    activeRound.solved ||
    activeRound.givenUp ||
    !Array.isArray(activeRound.bugs) ||
    activeRound.bugs.length === 0
  ) {
    return;
  }
  animatePhysicalKeyPress(els.hintBtn);
  const total = activeRound.bugs.length;
  const idx = hintIndex % total;
  const category = formatBugCategoryHint(activeRound.bugs[idx]);
  hintIndex = (idx + 1) % total;

  const message =
    total > 1
      ? `HINT (${idx + 1} OF ${total}) · BUG CATEGORY: ${category} · LINE NOT SHOWN (PRESS ESC TO DISMISS)`
      : `HINT · BUG CATEGORY: ${category} · LINE NOT SHOWN (PRESS ESC TO DISMISS)`;

  if (els.hintBox) {
    els.hintBox.textContent = message;
    els.hintBox.hidden = false;
  }
  announceResults(`Hint: bug category is ${category}.`);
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
  if (!activeRound) {
    renderPendingRunsFromInputs(text);
  }
}

function resetEvidenceLog(sourceOverride = null) {
  activeRound = null;
  hintIndex = 0;
  resetRoundTimer();
  clearPanelStamp();
  setStatusPill('IDLE');
  updateTimestampLine();
  setBanner(els.engineNotice, '');
  setBanner(els.sabotageAlert, '');
  clearDiagnostics();
  hideHint();
  hideSolution();
  els.hiddenSummary.textContent = '';
  els.hiddenSummary.hidden = true;
  renderPendingRunsFromInputs(sourceOverride);
  updateTelemetry();
  updateButtons();
}

function getAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    return null;
  }
  if (!audioCtx) {
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playSabotageThud(delaySec = 0.09) {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  const start = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(80, start);
  gain.gain.setValueAtTime(0.001, start);
  gain.gain.linearRampToValueAtTime(0.42, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + 0.125);
}

function playVerifiedTone(delaySec = 0.03) {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  const start = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(880, start);
  gain.gain.setValueAtTime(0.001, start);
  gain.gain.linearRampToValueAtTime(0.2, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + 0.21);
}

function scheduleStampTimer(fn, delayMs) {
  const id = setTimeout(fn, delayMs);
  stampTimers.push(id);
  return id;
}

function cancelEditorScan() {
  if (activeScanAnim) {
    try {
      activeScanAnim.cancel();
    } catch {
      // Ignore already-finished animations
    }
    activeScanAnim = null;
  }
  if (activeScanBar) {
    activeScanBar.remove();
    activeScanBar = null;
  }
}

function triggerEditorScanSweep(onComplete) {
  cancelEditorScan();
  const stage = els.editorStage;
  if (!stage || prefersReducedMotion() || typeof stage.animate !== 'function') {
    onComplete?.();
    return;
  }

  const bar = document.createElement('div');
  bar.className = 'editor-scan-bar';
  bar.setAttribute('aria-hidden', 'true');
  stage.appendChild(bar);
  activeScanBar = bar;

  const sweepHeight = Math.max(80, (stage.clientHeight || 420) - 4);
  const anim = bar.animate(
    [
      { transform: 'translateY(0px)', opacity: 0, offset: 0 },
      { transform: `translateY(${Math.round(sweepHeight * 0.06)}px)`, opacity: 0.96, offset: 0.06 },
      { transform: `translateY(${Math.round(sweepHeight * 0.92)}px)`, opacity: 0.96, offset: 0.92 },
      { transform: `translateY(${sweepHeight}px)`, opacity: 0, offset: 1 },
    ],
    {
      duration: 380,
      easing: 'linear',
      fill: 'forwards',
    }
  );
  activeScanAnim = anim;

  anim.finished
    .then(() => {
      if (activeScanAnim !== anim) {
        return;
      }
      cancelEditorScan();
      onComplete?.();
    })
    .catch(() => {
      if (activeScanBar === bar) {
        bar.remove();
        activeScanBar = null;
      }
    });
}

function clearPanelStamp() {
  cancelEditorScan();
  for (const id of stampTimers) {
    clearTimeout(id);
  }
  stampTimers = [];
  els.evidencePane?.classList.remove('is-panel-shaking');
  if (activeStampOverlay) {
    activeStampOverlay.remove();
    activeStampOverlay = null;
  }
}

function applyStampFitScale(pane, sizer, stampEl, angleDeg) {
  const paneWidth = pane.clientWidth;
  const paneHeight = pane.clientHeight;
  const w = stampEl.offsetWidth;
  const h = stampEl.offsetHeight;
  if (!paneWidth || !paneHeight || !w || !h) {
    return;
  }
  const rad = (Math.abs(angleDeg) * Math.PI) / 180;
  const rotatedWidth = w * Math.cos(rad) + h * Math.sin(rad);
  const rotatedHeight = w * Math.sin(rad) + h * Math.cos(rad);
  const maxW = Math.max(120, paneWidth - 32);
  const maxH = Math.max(80, paneHeight - 32);
  const scale = Math.min(1, maxW / rotatedWidth, maxH / rotatedHeight);
  sizer.style.transform = scale < 1 ? `scale(${scale.toFixed(4)})` : '';
}

function swapToGrainAfterimage(sizer, text, variantClass) {
  clearElement(sizer);
  const afterimage = document.createElement('div');
  afterimage.className = `stamp-afterimage ${variantClass}`;
  afterimage.textContent = text;
  sizer.appendChild(afterimage);
}

function triggerSabotageStamp() {
  clearPanelStamp();
  const pane = els.evidencePane || document.body;

  const overlay = document.createElement('div');
  overlay.className = 'panel-stamp-overlay';
  overlay.setAttribute('aria-hidden', 'true');

  const sizer = document.createElement('div');
  sizer.className = 'stamp-sizer';

  const stamp = document.createElement('div');
  stamp.className = 'panel-stamp panel-stamp--sabotage is-dropping';
  stamp.textContent = 'SABOTAGED';

  sizer.appendChild(stamp);
  overlay.appendChild(sizer);
  pane.appendChild(overlay);
  activeStampOverlay = overlay;

  applyStampFitScale(pane, sizer, stamp, -6);
  playSabotageThud(0.09);

  // Land at 120ms, then 60ms screen-shake on the whole right panel.
  scheduleStampTimer(() => {
    pane.classList.add('is-panel-shaking');
  }, 120);

  scheduleStampTimer(() => {
    pane.classList.remove('is-panel-shaking');
    stamp.classList.remove('is-dropping');
    stamp.classList.add('is-watermark');
  }, 185);

  // Fade to 0.15 watermark over 180ms and stay visible for 4 seconds, then leave 2s 1px grain outline.
  scheduleStampTimer(() => {
    swapToGrainAfterimage(sizer, 'SABOTAGED', 'stamp-afterimage--sabotage');
  }, 4365);

  scheduleStampTimer(() => {
    clearPanelStamp();
  }, 6365);
}

function triggerVerifiedStamp() {
  clearPanelStamp();
  const pane = els.evidencePane || document.body;

  const overlay = document.createElement('div');
  overlay.className = 'panel-stamp-overlay';
  overlay.setAttribute('aria-hidden', 'true');

  const sweepLine = document.createElement('div');
  sweepLine.className = 'verified-sweep-line';

  const sizer = document.createElement('div');
  sizer.className = 'stamp-sizer';

  const stamp = document.createElement('div');
  stamp.className = 'panel-stamp panel-stamp--verified is-dropping';
  stamp.textContent = 'VERIFIED';

  sizer.appendChild(stamp);
  overlay.appendChild(sweepLine);
  overlay.appendChild(sizer);
  pane.appendChild(overlay);
  activeStampOverlay = overlay;

  applyStampFitScale(pane, sizer, stamp, 4);
  playVerifiedTone(0.03);

  scheduleStampTimer(() => {
    stamp.classList.remove('is-dropping');
    stamp.classList.add('is-watermark');
    sweepLine.classList.add('is-fading');
  }, 520);

  // After watermark disappears, leave faint 1px grain outline for 2 seconds.
  scheduleStampTimer(() => {
    sweepLine.remove();
    swapToGrainAfterimage(sizer, 'VERIFIED', 'stamp-afterimage--verified');
  }, 2300);

  scheduleStampTimer(() => {
    clearPanelStamp();
  }, 4300);
}

async function handleBreakCodeClick() {
  if (isOperationInFlight) {
    return;
  }
  const lang = currentLanguage();
  const adapter = getAdapter(lang);
  if (!adapter.isReady()) {
    return;
  }

  getAudioContext();
  animatePhysicalKeyPress(els.breakCodeBtn);

  if (activeRound) {
    activeRound = null;
    setStatusPill('IDLE');
  }

  updateTimestampLine();

  setBanner(els.sabotageAlert, '');
  setBanner(els.engineNotice, '');
  clearDiagnostics();
  hideHint();
  hideSolution();
  hintIndex = 0;

  const rawSeed = els.seedInput.value.trim();
  const seed = rawSeed === '' ? null : Number.parseInt(rawSeed, 10);
  if (rawSeed !== '' && Number.isNaN(seed)) {
    setBanner(els.sabotageAlert, 'SABOTAGE HALTED — SEED MUST BE AN INTEGER.', 'sabotage');
    showToast('SEED MUST BE AN INTEGER');
    announceResults('Sabotage halted. Seed must be an integer.');
    return;
  }

  const apiKey = preferRuleEngineForSharedCase ? '' : els.apiKeyInput.value.trim();
  const sourceCode = codeEditor ? codeEditor.getValue() : '';
  const epoch = operationEpoch;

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
        if (epoch === operationEpoch) {
          setBanner(els.engineNotice, text);
        }
      },
    });

    if (epoch !== operationEpoch) {
      return;
    }

    if (res.notice) {
      setBanner(els.engineNotice, res.notice);
    }

    if (!res.ok) {
      activeRound = null;
      resetRoundTimer();
      setStatusPill('IDLE');
      renderPendingRunsFromInputs();
      els.hiddenSummary.hidden = true;
      els.roundSummary.textContent = 'SABOTAGE HALTED';
      renderSabotageFailure(res);
      announceResults(`Sabotage halted. ${res.error || 'Could not plant mutations.'}`);
      if (res.error_code === 'no_possible_mutation') {
        const toastMsg = String(res.error || '').toLowerCase().includes('changed')
          ? 'NO MUTATION PRODUCED A FAILURE'
          : "CAN'T SABOTAGE — TRY A RICHER SCRIPT";
        showToast(toastMsg);
      } else if (res.error_code === 'insufficient_mutations' && res.suggested_difficulty) {
        showToast(`TOO FEW BUG SITES — TRY ${res.suggested_difficulty.toUpperCase()}`);
      } else if (res.error_code === 'eof_needs_stdin') {
        showToast('ADD TEST INPUTS FOR INPUT()');
      } else if (
        res.error_code === 'syntax_error' ||
        res.error_code === 'compile_error' ||
        res.error_code === 'nondeterministic_output'
      ) {
        showToast('FIX EXISTING TESTS FIRST');
      } else {
        showToast('SABOTAGE HALTED — CHECK EVIDENCE LOG');
      }
      return;
    }

    activeRound = {
      language: lang,
      sourceEngine: res.source_engine || 'rules',
      seed: Number.isInteger(res.seed) ? res.seed : seed,
      originalSource: res.original_source,
      mutatedSource: res.mutated_source,
      bugs: res.bugs,
      compareMode: res.compare_mode,
      visibleInputs: res.visible_inputs,
      hiddenInputs: res.hidden_inputs,
      solved: false,
      givenUp: false,
    };

    startRoundTimer();
    setStatusPill('SABOTAGED', { deferStamp: true });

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
    const plan = buildDisplayPlan(rawRuns);
    renderProgramRuns(plan, 'sabotage');

    updateSummaryBar(plan.passedCount, plan.totalCount, 'sabotage');
    announceResults(
      `Sabotage active. ${res.bug_count} bug${res.bug_count > 1 ? 's' : ''} planted. ${plan.passedCount} of ${plan.totalCount} checks passing.`
    );

    els.hiddenSummary.textContent =
      res.hidden_inputs.length > 0
        ? `HIDDEN CHECKS HELD BACK: ${res.hidden_inputs.length}`
        : 'HIDDEN CHECKS HELD BACK: 0 (ADD 3+ STDIN BLOCKS SEPARATED BY --- TO ENABLE HIDDEN CHECKS)';
    els.hiddenSummary.hidden = false;

    // Never mark, highlight, or scroll to sabotaged lines before solving.
    codeEditor?.setValue(res.mutated_source);

    const scanRound = activeRound;
    triggerEditorScanSweep(() => {
      if (activeRound === scanRound && !activeRound.solved && !activeRound.givenUp) {
        triggerSabotageStamp();
      }
    });
  } catch (err) {
    if (epoch !== operationEpoch) {
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    setBanner(els.sabotageAlert, `SABOTAGE HALTED — ${msg}`, 'sabotage');
    announceResults(`Sabotage halted. ${msg}`);
  } finally {
    isOperationInFlight = false;
    updateTelemetry();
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

  getAudioContext();
  animatePhysicalKeyPress(els.runTestsBtn);
  updateTimestampLine();
  clearDiagnostics();
  setBanner(
    els.checkFeedback,
    activeLang === 'cpp'
      ? 'COMPILING AND RUNNING ON WANDBOX...'
      : 'RUNNING PROGRAM CHECKS...'
  );

  isOperationInFlight = true;
  const epoch = operationEpoch;
  updateButtons();

  try {
    const candidateSource = codeEditor ? codeEditor.getValue() : '';

    // IDLE baseline run (or after giving up): execute clean code and animate badges from · -> ✓.
    if (!activeRound || activeRound.givenUp) {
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

      if (epoch !== operationEpoch) {
        return;
      }

      if (!res.ok) {
        if (res.error_code === 'compile_error' && res.compiler_error) {
          setBanner(
            els.checkFeedback,
            'COMPILATION HALTED — INSPECT DIAGNOSTICS BELOW.',
            'sabotage'
          );
          els.compilerErrorBox.textContent = res.compiler_error;
          els.compilerErrorBox.hidden = false;
          announceResults('Compilation halted. Inspect diagnostics.');
        } else {
          const msg = `RUNTIME HALTED — ${res.error || 'CHECK HALTED.'}`;
          setBanner(els.checkFeedback, msg, 'sabotage');
          announceResults(msg);
        }
        els.roundSummary.textContent = 'BASELINE HALTED';
        updateSummaryBar(0, blocks.length, 'sabotage');
        showToast(res.error_code === 'eof_needs_stdin' ? 'ADD TEST INPUTS FOR INPUT()' : 'FIX EXISTING TESTS FIRST');
        return;
      }

      const rawRuns = res.visible_results.map((r) => ({
        stdin: r.input_block,
        expected: r.expected,
        actual: r.actual,
        passed: r.passed,
      }));
      const plan = buildDisplayPlan(rawRuns);
      renderProgramRuns(plan, 'clean-enter');
      els.roundSummary.textContent = 'BASELINE CLEAN';
      updateSummaryBar(plan.passedCount, plan.totalCount, 'verified');
      const feedbackText = `VERIFIED CLEAN — ${plan.totalCount} OUTPUT CHECK(S) PASSED.`;
      setBanner(els.checkFeedback, feedbackText, 'verified');
      announceResults(feedbackText);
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

    if (epoch !== operationEpoch) {
      return;
    }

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
        announceResults('Compilation halted. Inspect diagnostics.');
      } else {
        const msg = `SABOTAGE ACTIVE — ${res.error || 'CHECK HALTED.'}`;
        setBanner(els.checkFeedback, msg, 'sabotage');
        announceResults(msg);
      }
      return;
    }

    const rawRuns = res.visible_results.map((r) => ({
      stdin: r.input_block,
      expected: r.expected,
      actual: r.actual,
      passed: r.passed,
    }));
    const plan = buildDisplayPlan(rawRuns);
    // Post-sabotage check uses instant swap with no slide/shake animation.
    renderProgramRuns(plan, 'instant');

    const totalChecks = plan.totalCount + res.hidden_total;
    const passedChecks = plan.passedCount + res.hidden_passed;

    if (res.passed_all) {
      activeRound.solved = true;
      hideHint();
      stopRoundTimer();
      setStatusPill('VERIFIED');
      els.roundSummary.textContent = `VERIFIED CLEAN · ${formatElapsed(roundElapsedSec)}`;
      updateSummaryBar(totalChecks, totalChecks, 'verified');
      const solvedText = `VERIFIED CLEAN — ALL ${plan.totalCount} VISIBLE & ${res.hidden_total} HIDDEN CHECK(S) MATCH ORIGINAL.`;
      setBanner(els.checkFeedback, solvedText, 'verified');
      announceResults(
        `${solvedText} ${activeRound.bugs.length} planted bug revealed below.`
      );
      revealSolution();
      return;
    }

    setStatusPill('SABOTAGED');
    updateSummaryBar(passedChecks, totalChecks, 'sabotage');
    const visibleFailed = plan.failedCount;
    const failText =
      visibleFailed === 0 && res.hidden_failed > 0
        ? `MUTATION DETECTED — VISIBLE RUNS CLEAN, ${res.hidden_failed} OF ${res.hidden_total} HIDDEN RUN(S) DIVERGE.`
        : `MUTATION DETECTED — ${visibleFailed} VISIBLE & ${res.hidden_failed} HIDDEN RUN(S) DIVERGE.`;
    setBanner(els.checkFeedback, failText, 'sabotage');
    announceResults(failText);
  } catch (err) {
    if (epoch !== operationEpoch) {
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    setBanner(els.checkFeedback, `RUNTIME HALTED — ${msg}`, 'sabotage');
    announceResults(`Runtime halted. ${msg}`);
  } finally {
    isOperationInFlight = false;
    updateButtons();
  }
}

function loadSampleForLanguage() {
  operationEpoch += 1;
  preferRuleEngineForSharedCase = false;
  const lang = currentLanguage();
  const sample = DEMO_SAMPLES[lang];
  updateSrcLabel(lang);
  codeEditor?.setLanguage(lang);
  codeEditor?.setValue(sample.code);
  els.inputsInput.value = sample.inputs;
  els.difficultySelect.value = sample.defaultDifficulty || 'normal';
  els.seedInput.value = sample.defaultSeed || '1';
  resetEvidenceLog(sample.code);
  updateRuntimeReadout();
}

function startNewSession() {
  operationEpoch += 1;
  preferRuleEngineForSharedCase = false;
  sessionNumber += 1;
  const lang = currentLanguage();
  updateSrcLabel(lang);
  codeEditor?.setLanguage(lang);
  codeEditor?.setValue('');
  els.inputsInput.value = '';
  els.seedInput.value = '';
  resetEvidenceLog('');
  updateRuntimeReadout();
  codeEditor?.focus();
}

function encodeCasePayload(payload) {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeCasePayload(hashStr) {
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
  return parsed;
}

async function handleCopyCaseLinkClick() {
  animatePhysicalKeyPress(els.copyLinkBtn);
  const language = activeRound ? activeRound.language : currentLanguage();
  const difficulty = ['easy', 'normal', 'hard'].includes(els.difficultySelect.value)
    ? els.difficultySelect.value
    : 'normal';

  const rawSeed = els.seedInput.value.trim();
  let seed = null;
  if (rawSeed !== '') {
    const parsedSeed = Number.parseInt(rawSeed, 10);
    if (Number.isNaN(parsedSeed)) {
      showToast('SEED MUST BE AN INTEGER TO COPY LINK');
      return;
    }
    seed = parsedSeed;
  } else if (activeRound && Number.isInteger(activeRound.seed)) {
    seed = activeRound.seed;
    els.seedInput.value = String(seed);
  } else {
    seed = Math.floor(1 + Math.random() * 999999);
    els.seedInput.value = String(seed);
  }

  const source = activeRound
    ? String(activeRound.originalSource ?? '')
    : String(codeEditor ? codeEditor.getValue() : '');
  const inputs = String(els.inputsInput.value ?? '');

  // Strictly omit apiKey from shared URLs so keys are never leaked.
  const payload = { language, difficulty, seed, source, inputs };
  const encoded = encodeCasePayload(payload);
  const nextHash = `#case=${encoded}`;

  try {
    window.history.replaceState(null, '', nextHash);
  } catch {
    window.location.hash = nextHash;
  }

  const shareUrl = window.location.href;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(shareUrl);
      showToast('CASE LINK COPIED');
      announceResults('Case link copied to clipboard.');
      return;
    }
  } catch {
    // Clipboard access may be blocked in restricted frames; hash is still in the URL bar.
  }
  showToast('CASE URL UPDATED IN ADDRESS BAR');
  announceResults('Case link added to address bar.');
}

function loadCaseFromUrlHash() {
  let payload;
  try {
    payload = decodeCasePayload(window.location.hash);
  } catch {
    showToast('INVALID CASE LINK IN URL');
    return false;
  }
  if (!payload) {
    return false;
  }

  const lang = ['python', 'javascript', 'cpp'].includes(payload.language)
    ? payload.language
    : 'python';
  const difficulty = ['easy', 'normal', 'hard'].includes(payload.difficulty)
    ? payload.difficulty
    : 'normal';
  const seed = Number.isInteger(payload.seed) ? String(payload.seed) : '1';
  const source = typeof payload.source === 'string' ? payload.source : '';
  const inputs = typeof payload.inputs === 'string' ? payload.inputs : '';

  operationEpoch += 1;
  preferRuleEngineForSharedCase = true;
  els.languageSelect.value = lang;
  els.difficultySelect.value = difficulty;
  els.seedInput.value = seed;
  els.inputsInput.value = inputs;
  updateSrcLabel(lang);
  codeEditor?.setLanguage(lang);
  codeEditor?.setValue(source);
  syncEditorEmptyState(source);
  resetEvidenceLog(source);
  updateRuntimeReadout();
  setBanner(
    els.engineNotice,
    'SHARED CASE LOADED (IDLE) — USES RULE ENGINE & SEED FOR REPEATABLE SABOTAGE. NEVER AUTO-RUNS.'
  );
  return true;
}

function handleGiveUpClick() {
  if (!activeRound || activeRound.solved || activeRound.givenUp || isOperationInFlight) {
    return;
  }
  operationEpoch += 1;
  activeRound.givenUp = true;
  hideHint();
  stopRoundTimer();
  clearPanelStamp();
  setStatusPill('IDLE');
  els.roundSummary.textContent = `DECLASSIFIED · GAVE UP AT ${formatElapsed(roundElapsedSec)}`;
  const giveUpText = `DECLASSIFIED — ${activeRound.bugs.length} PLANTED BUG(S) REVEALED BELOW.`;
  setBanner(els.checkFeedback, giveUpText, 'sabotage');
  announceResults(giveUpText);
  revealSolution();
  updateButtons();
}

function handleLanguageChange() {
  loadSampleForLanguage();
}

document.addEventListener('keydown', (e) => {
  if (document.getElementById('onboarding-gate')) {
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    if (!els.runTestsBtn.disabled) {
      e.preventDefault();
      handleRunTestsClick();
    }
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
    if (!els.breakCodeBtn.disabled) {
      e.preventDefault();
      handleBreakCodeClick();
    }
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'h') {
    if (els.hintBtn && !els.hintBtn.hidden && !els.hintBtn.disabled) {
      e.preventDefault();
      handleHintClick();
    }
  } else if (e.key === 'Escape') {
    if (els.hintBox && !els.hintBox.hidden) {
      hideHint();
    }
  }
});

els.languageSelect.addEventListener('change', handleLanguageChange);
els.copyLinkBtn?.addEventListener('click', handleCopyCaseLinkClick);
els.newSessionBtn.addEventListener('click', startNewSession);
els.sampleBtn.addEventListener('click', loadSampleForLanguage);
els.giveUpBtn?.addEventListener('click', handleGiveUpClick);
els.hintBtn?.addEventListener('click', handleHintClick);
els.pyodideRetryBtn?.addEventListener('click', () => {
  animatePhysicalKeyPress(els.pyodideRetryBtn);
  pyodideFailed = false;
  pyodideStalled = false;
  pyodideReadout = 'PYODIDE · RETRYING';
  setBanner(els.engineNotice, '');
  updateRuntimeReadout();
  startPyodideStallWatch();
  pythonAdapter.start({ manualRetry: true });
});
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
window.addEventListener('hashchange', () => {
  loadCaseFromUrlHash();
});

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
      if (!document.getElementById('onboarding-gate') && !els.runTestsBtn.disabled) {
        handleRunTestsClick();
      }
    },
    onBreakCode: () => {
      if (!document.getElementById('onboarding-gate') && !els.breakCodeBtn.disabled) {
        handleBreakCodeClick();
      }
    },
    onChange: (value) => {
      syncEditorEmptyState(value);
    },
  });

  if (!loadCaseFromUrlHash()) {
    syncEditorEmptyState(sample.code);
    els.inputsInput.value = sample.inputs;
    els.difficultySelect.value = sample.defaultDifficulty || 'normal';
    els.seedInput.value = sample.defaultSeed || '1';
    resetEvidenceLog(sample.code);
  }
  startPyodideStallWatch();
  pythonAdapter.start();
}

init();
