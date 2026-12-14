// Dedicated Web Worker for running isolated JavaScript scripts with captured console and stdin.
const MAX_STDOUT_CHARS = 65536;
const MAX_LOOP_TICKS = 200000;

function formatArg(val) {
  if (typeof val === 'string') {
    return val;
  }
  if (val === null || val === undefined || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function encodeVar(val, seen = new WeakSet()) {
  if (val === undefined) {
    return { __sab_type: 'undefined' };
  }
  if (typeof val === 'number' && Number.isNaN(val)) {
    return { __sab_type: 'nan' };
  }
  if (typeof val === 'bigint') {
    return { __sab_type: 'bigint', value: val.toString() };
  }
  if (typeof val === 'function' || typeof val === 'symbol') {
    return { __sab_type: typeof val };
  }
  if (val && typeof val === 'object') {
    if (seen.has(val)) {
      return { __sab_type: 'circular' };
    }
    seen.add(val);
    if (Array.isArray(val)) {
      return val.map((item) => encodeVar(item, seen));
    }
    const out = {};
    for (const key of Object.keys(val)) {
      out[key] = encodeVar(val[key], seen);
    }
    return out;
  }
  return val;
}

class ExecutionLimitError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ExecutionLimitError';
  }
}

function runScriptOnce(source, stdinText, varNames) {
  const lines = String(stdinText ?? '').split(/\r?\n/);
  let cursor = 0;

  const input = () => {
    if (cursor >= lines.length || (cursor === 0 && lines.length === 1 && lines[0] === '' && stdinText === '')) {
      throw new Error('EOF: no more stdin lines available.');
    }
    if (cursor >= lines.length) {
      throw new Error('EOF: no more stdin lines available.');
    }
    return lines[cursor++];
  };

  let stdout = '';
  let stdoutTruncated = false;
  const appendOut = (...args) => {
    if (stdoutTruncated) {
      return;
    }
    const line = `${args.map(formatArg).join(' ')}\n`;
    const remaining = MAX_STDOUT_CHARS - stdout.length;
    if (line.length <= remaining) {
      stdout += line;
    } else {
      if (remaining > 0) {
        stdout += line.slice(0, remaining);
      }
      stdout += '\n... [output truncated]';
      stdoutTruncated = true;
    }
  };

  let loopTicks = 0;
  const sabTick = () => {
    loopTicks += 1;
    if (loopTicks > MAX_LOOP_TICKS) {
      throw new ExecutionLimitError('Execution step limit exceeded.');
    }
  };

  const sandboxConsole = {
    log: appendOut,
    info: appendOut,
    warn: appendOut,
    error: appendOut,
  };

  const varReaders = (varNames || [])
    .map((name) => `${JSON.stringify(name)}: (() => { try { return ${name}; } catch { return undefined; } })()`)
    .join(', ');

  const wrappedBody = `'use strict';\n${source}\nreturn { ${varReaders} };`;

  try {
    // Shadow network/worker/host globals so student code runs locally inside its isolated scope.
    const fn = new Function(
      'console',
      'input',
      'readline',
      'prompt',
      'STDIN',
      '__sabTick',
      'fetch',
      'importScripts',
      'postMessage',
      'XMLHttpRequest',
      'WebSocket',
      'self',
      'globalThis',
      'Worker',
      'SharedWorker',
      'BroadcastChannel',
      'indexedDB',
      'caches',
      'location',
      'navigator',
      wrappedBody
    );

    const rawVars = fn(
      sandboxConsole,
      input,
      input,
      input,
      String(stdinText ?? ''),
      sabTick,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );

    const vars = {};
    for (const name of Object.keys(rawVars || {})) {
      const encoded = encodeVar(rawVars[name]);
      if (encoded && encoded.__sab_type === 'function') {
        continue;
      }
      vars[name] = encoded;
    }

    return { status: 'ok', stdout, vars };
  } catch (err) {
    const out = {
      status: 'error',
      error_type: err instanceof Error ? err.name : 'Error',
      message: err instanceof Error ? err.message : String(err),
      stdout,
    };
    if (err instanceof ExecutionLimitError) {
      out.limit_hit = true;
    }
    return out;
  }
}

export function runBatchInWorker(source, blocks, varNames) {
  return blocks.map((block) => runScriptOnce(source, block, varNames));
}

if (typeof self !== 'undefined') {
  self.onmessage = (event) => {
    const { id, type, payload } = event.data;
    if (type !== 'run_batch') {
      self.postMessage({ id, type: 'error', error: `Unknown message type: ${type}` });
      return;
    }

    try {
      const outputs = runBatchInWorker(payload.source, payload.blocks, payload.varNames);
      self.postMessage({ id, type: 'result', outputs });
    } catch (err) {
      self.postMessage({
        id,
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };
}
