// Python language adapter wrapping the Pyodide Web Worker and rule-based engine.py.
import { fetchGeminiBugCandidates } from '../gemini.js';

const EXECUTION_TIMEOUT_MS = 3000;

export const PYTHON_SAMPLE_CODE = `def ticket_price(age, is_member):
    base = 20
    if age < 12:
        return 8
    if is_member and age >= 65:
        return 10
    if age > 60:
        return 14
    return base

age = int(input())
member = input().strip() == "yes"
print(ticket_price(age, member))
`;

export const PYTHON_SAMPLE_INPUTS = `11
no
---
12
no
---
65
yes
---
65
no
---
60
no
---
30
yes`;

const SCRIPT_ERRORS = new Set([
  'syntax_error',
  'nothing_to_compare',
  'nondeterministic_output',
  'unsupported_import',
  'security_violation',
  'invalid_difficulty',
  'eof_needs_stdin',
]);

export function createPythonAdapter({ onProgress, onReady, onInitError, onStateChange }) {
  let worker = null;
  let workerReady = false;
  let nextRequestId = 1;
  let pendingRequest = null;
  let consecutiveCrashes = 0;

  function startWorker({ manualRetry = false } = {}) {
    if (manualRetry) {
      consecutiveCrashes = 0;
    }
    if (pendingRequest) {
      const { reject, timer } = pendingRequest;
      clearTimeout(timer);
      pendingRequest = null;
      reject(new Error('Python runtime restarted.'));
    }
    if (worker) {
      worker.terminate();
    }
    workerReady = false;
    onProgress?.(0, 'Starting Python worker...');
    onStateChange?.();

    worker = new Worker('./worker.js', { type: 'module' });

    worker.onmessage = (event) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.(msg.percent, msg.message);
        return;
      }
      if (msg.type === 'ready') {
        consecutiveCrashes = 0;
        workerReady = true;
        onProgress?.(100, 'Python ready.');
        onReady?.();
        onStateChange?.();
        return;
      }
      if (msg.type === 'init_error') {
        workerReady = false;
        onInitError?.(msg.error);
        onStateChange?.();
        return;
      }

      if (pendingRequest && msg.id === pendingRequest.id) {
        const { resolve, reject, timer } = pendingRequest;
        clearTimeout(timer);
        pendingRequest = null;
        onStateChange?.();
        if (msg.type === 'result') {
          resolve(msg.data);
        } else {
          reject(new Error(msg.error || 'Worker execution failed.'));
        }
      }
    };

    worker.onerror = (err) => {
      if (pendingRequest) {
        const { reject, timer } = pendingRequest;
        clearTimeout(timer);
        pendingRequest = null;
        reject(new Error(err.message || 'Worker crashed.'));
      }
      consecutiveCrashes += 1;
      if (consecutiveCrashes <= 1) {
        onProgress?.(0, 'Worker error. Restarting...');
        startWorker();
      } else {
        workerReady = false;
        onInitError?.('Python worker failed to initialize.');
        onStateChange?.();
      }
    };
  }

  function runWorkerTask(type, payload) {
    if (!workerReady || pendingRequest) {
      return Promise.reject(new Error('Python worker is busy or still loading.'));
    }

    return new Promise((resolve, reject) => {
      const id = nextRequestId++;
      onStateChange?.();

      const timer = setTimeout(() => {
        pendingRequest = null;
        // Hard-kill hung execution after 3 seconds and respawn a clean worker.
        startWorker();
        reject(new Error('Timed out after 3 seconds (possible infinite loop). Worker restarted.'));
      }, EXECUTION_TIMEOUT_MS);

      pendingRequest = { id, resolve, reject, timer };
      worker.postMessage({ id, type, payload });
    });
  }

  async function mutate({ source, inputsText, difficulty, seed, apiKey, onNotice }) {
    let res = null;
    let notice = 'Planted by rule-based engine (no Gemini API key entered).';

    if (apiKey) {
      onNotice?.('Asking Gemini (gemini-3.5-flash-lite) for bug candidates...');
      const aiReply = await fetchGeminiBugCandidates({
        apiKey,
        source,
        inputsText,
        difficulty,
        language: 'python',
      });

      if (aiReply.ok) {
        const aiRes = await runWorkerTask('sabotage_ai', {
          source,
          inputsText,
          difficulty,
          seed,
          candidates: aiReply.candidates,
        });

        if (aiRes.ok || SCRIPT_ERRORS.has(aiRes.error_code)) {
          res = aiRes;
          notice = 'Planted by Gemini (gemini-3.5-flash-lite) and verified in Python.';
        } else {
          notice = `${aiRes.error} Fell back to the rule-based engine.`;
        }
      } else {
        notice = `${aiReply.reason} Using rule-based engine.`;
      }
    }

    if (!res) {
      res = await runWorkerTask('sabotage', {
        source,
        inputsText,
        difficulty,
        seed,
      });
    }

    return { ...res, notice };
  }

  async function run({ candidateSource, originalSource, visibleInputs, hiddenInputs, compareMode }) {
    return runWorkerTask('check', {
      candidateSource,
      originalSource,
      visibleInputs,
      hiddenInputs,
      compareMode,
    });
  }

  return {
    id: 'python',
    isReady: () => workerReady,
    start: startWorker,
    mutate,
    run,
  };
}
