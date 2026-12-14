// Web Worker that loads Pyodide from jsDelivr and executes script-based engine.py in isolation.
const PYODIDE_BASE = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/';
const INIT_TIMEOUT_MS = 45000;

let pyodide = null;

function reportProgress(percent, message) {
  self.postMessage({ type: 'progress', percent, message });
}

function withInitTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`));
      }, ms);
    }),
  ]);
}

async function initPyodide() {
  try {
    reportProgress(8, 'Downloading Pyodide loader...');
    const { loadPyodide } = await withInitTimeout(
      import(/* @vite-ignore */ `${PYODIDE_BASE}pyodide.mjs`),
      INIT_TIMEOUT_MS,
      'Pyodide loader download'
    );

    // Wrap fetch during startup so asset downloads update loading progress without altering responses.
    const originalFetch = self.fetch.bind(self);
    let fetchedCount = 0;
    self.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      const filename = url.split('/').pop()?.split('?')[0] || 'asset';
      fetchedCount += 1;
      const basePct = Math.min(82, 16 + fetchedCount * 11);
      reportProgress(basePct, `Downloading ${filename}...`);

      const response = await originalFetch(input, init);
      if (!response.ok) {
        return response;
      }

      const contentLength = Number(response.headers?.get('content-length') || 0);
      if (contentLength > 250000 && response.body && typeof ReadableStream === 'function') {
        const reader = response.body.getReader();
        let received = 0;
        let lastReportedPct = -1;
        const stream = new ReadableStream({
          async pull(controller) {
            const { done, value } = await reader.read();
            if (done) {
              controller.close();
              return;
            }
            received += value.byteLength;
            const fileFrac = Math.min(1, received / contentLength);
            const pct = Math.min(86, Math.round(basePct + fileFrac * 10));
            if (pct !== lastReportedPct) {
              lastReportedPct = pct;
              reportProgress(pct, `Downloading ${filename} (${Math.round(fileFrac * 100)}%)...`);
            }
            controller.enqueue(value);
          },
          cancel(reason) {
            return reader.cancel(reason);
          },
        });
        return new Response(stream, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      }

      return response;
    };

    reportProgress(16, 'Initializing Python WebAssembly runtime...');
    try {
      pyodide = await withInitTimeout(
        loadPyodide({ indexURL: PYODIDE_BASE }),
        INIT_TIMEOUT_MS,
        'Pyodide runtime download'
      );
    } finally {
      self.fetch = originalFetch;
    }

    reportProgress(90, 'Loading engine.py...');
    const engineRes = await withInitTimeout(fetch('./engine.py'), 10000, 'engine.py fetch');
    if (!engineRes.ok) {
      throw new Error(`Failed to fetch engine.py (${engineRes.status})`);
    }
    const engineSource = await engineRes.text();
    pyodide.FS.writeFile('engine.py', engineSource);
    await pyodide.runPythonAsync('import engine');

    reportProgress(100, 'Python ready.');
    self.postMessage({ type: 'ready' });
  } catch (err) {
    self.postMessage({
      type: 'init_error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function handleSabotage(payload) {
  pyodide.globals.set('_sab_source', payload.source);
  pyodide.globals.set('_sab_inputs', payload.inputsText);
  pyodide.globals.set('_sab_difficulty', payload.difficulty);
  pyodide.globals.set('_sab_seed', payload.seed);

  const jsonStr = await pyodide.runPythonAsync(`
import json
import engine

def _fmt_run(out, compare_mode):
    if out["status"] == "error":
        prefix = out.get("stdout", "")
        err = f"{out['error_type']}: {out['message']}"
        return f"{prefix}\\n[{err}]" if prefix else err
    if compare_mode == "vars":
        items = sorted(out.get("vars", {}).items())
        return ", ".join(f"{k}={repr(v)}" for k, v in items) or "(no variables)"
    text = out.get("stdout", "")
    return text if text != "" else "(no output)"

res = engine.mutate(
    _sab_source,
    _sab_inputs,
    difficulty=_sab_difficulty,
    seed=_sab_seed,
)
if res.get("ok"):
    mode = res["compare_mode"]
    res = {
        "ok": True,
        "difficulty": res["difficulty"],
        "bug_count": res["bug_count"],
        "seed": res["seed"],
        "compare_mode": mode,
        "original_source": res["original_source"],
        "mutated_source": res["mutated_source"],
        "bugs": res["bugs"],
        "visible_inputs": res["visible_inputs"],
        "hidden_inputs": res["hidden_inputs"],
        "expected_texts": [_fmt_run(o, mode) for o in res["expected_outputs"]],
        "mutated_texts": [_fmt_run(o, mode) for o in res["mutated_outputs"]],
    }
json.dumps(res)
  `);
  return JSON.parse(jsonStr);
}

async function handleCheck(payload) {
  const allBlocks = [...payload.visibleInputs, ...payload.hiddenInputs];
  pyodide.globals.set('_chk_candidate', payload.candidateSource);
  pyodide.globals.set('_chk_original', payload.originalSource);
  pyodide.globals.set('_chk_blocks_json', JSON.stringify(allBlocks));
  pyodide.globals.set('_chk_visible_count', payload.visibleInputs.length);
  pyodide.globals.set('_chk_compare_mode', payload.compareMode);

  const jsonStr = await pyodide.runPythonAsync(`
import json
import engine

def _fmt_run(out, compare_mode):
    if out["status"] == "error":
        prefix = out.get("stdout", "")
        err = f"{out['error_type']}: {out['message']}"
        return f"{prefix}\\n[{err}]" if prefix else err
    if compare_mode == "vars":
        items = sorted(out.get("vars", {}).items())
        return ", ".join(f"{k}={repr(v)}" for k, v in items) or "(no variables)"
    text = out.get("stdout", "")
    return text if text != "" else "(no output)"

blocks = json.loads(_chk_blocks_json)
compare_vars = (_chk_compare_mode == "vars")

cand = engine.run(_chk_candidate, blocks)
if not cand.get("ok"):
    out_payload = {"ok": False, "error_code": cand.get("error_code"), "error": cand.get("error")}
else:
    orig = engine.run(_chk_original, blocks)
    cand_outs = cand["outputs"]
    orig_outs = orig["outputs"]
    vis_n = int(_chk_visible_count)

    visible_results = []
    for i in range(vis_n):
        passed = engine._runs_equal(cand_outs[i], orig_outs[i], compare_vars)
        visible_results.append({
            "input_block": blocks[i],
            "passed": passed,
            "expected": _fmt_run(orig_outs[i], _chk_compare_mode),
            "actual": _fmt_run(cand_outs[i], _chk_compare_mode),
        })

    hidden_total = len(blocks) - vis_n
    hidden_passed = sum(
        1 for i in range(vis_n, len(blocks))
        if engine._runs_equal(cand_outs[i], orig_outs[i], compare_vars)
    )
    hidden_failed = hidden_total - hidden_passed
    passed_all = all(r["passed"] for r in visible_results) and hidden_failed == 0

    out_payload = {
        "ok": True,
        "passed_all": passed_all,
        "visible_results": visible_results,
        "hidden_total": hidden_total,
        "hidden_passed": hidden_passed,
        "hidden_failed": hidden_failed,
    }
json.dumps(out_payload)
  `);
  return JSON.parse(jsonStr);
}

async function handleSabotageAi(payload) {
  pyodide.globals.set('_sab_source', payload.source);
  pyodide.globals.set('_sab_inputs', payload.inputsText);
  pyodide.globals.set('_sab_difficulty', payload.difficulty);
  pyodide.globals.set('_sab_seed', payload.seed);
  pyodide.globals.set('_sab_candidates_json', JSON.stringify(payload.candidates));

  const jsonStr = await pyodide.runPythonAsync(`
import json
import engine

def _fmt_run(out, compare_mode):
    if out["status"] == "error":
        prefix = out.get("stdout", "")
        err = f"{out['error_type']}: {out['message']}"
        return f"{prefix}\\n[{err}]" if prefix else err
    if compare_mode == "vars":
        items = sorted(out.get("vars", {}).items())
        return ", ".join(f"{k}={repr(v)}" for k, v in items) or "(no variables)"
    text = out.get("stdout", "")
    return text if text != "" else "(no output)"

candidates = json.loads(_sab_candidates_json)
res = engine.mutate_with_ai_candidates(
    _sab_source,
    candidates,
    inputs=_sab_inputs,
    difficulty=_sab_difficulty,
    seed=_sab_seed,
)
if res.get("ok"):
    mode = res["compare_mode"]
    res = {
        "ok": True,
        "source_engine": "ai",
        "difficulty": res["difficulty"],
        "bug_count": res["bug_count"],
        "seed": res["seed"],
        "compare_mode": mode,
        "original_source": res["original_source"],
        "mutated_source": res["mutated_source"],
        "bugs": res["bugs"],
        "visible_inputs": res["visible_inputs"],
        "hidden_inputs": res["hidden_inputs"],
        "expected_texts": [_fmt_run(o, mode) for o in res["expected_outputs"]],
        "mutated_texts": [_fmt_run(o, mode) for o in res["mutated_outputs"]],
    }
json.dumps(res)
  `);
  return JSON.parse(jsonStr);
}

self.onmessage = async (event) => {
  const { id, type, payload } = event.data;
  if (!pyodide) {
    self.postMessage({ id, type: 'error', error: 'Python runtime is not ready yet.' });
    return;
  }

  try {
    let data;
    if (type === 'sabotage') {
      data = await handleSabotage(payload);
    } else if (type === 'sabotage_ai') {
      data = await handleSabotageAi(payload);
    } else if (type === 'check') {
      data = await handleCheck(payload);
    } else {
      throw new Error(`Unknown message type: ${type}`);
    }
    self.postMessage({ id, type: 'result', data });
  } catch (err) {
    self.postMessage({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

initPyodide();
