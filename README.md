# Saboteur

Saboteur is a browser-based debugging practice app that plants verified, behavior-changing bugs into student-submitted code and grades fixes against visible and hidden runs.

## Problem

Passing a handful of initial test cases or reading a reference solution does not verify whether a student understands edge cases, boundary operators, or boolean logic under viva questioning or debugging assessments. Students need realistic, broken versions of their own code to diagnose and fix without seeing the answer beforehand.

## Solution

Saboteur takes any deterministic Python, JavaScript, or C++ program (plus optional `---`-separated `stdin` test blocks), establishes the unedited program's output or top-level state as ground truth, plants 1 (`Easy`), 2 (`Normal`), or 3 (`Hard`) bugs on distinct lines, and replaces the editor buffer with the sabotaged code. Original source code and planted diffs remain in browser memory until the student repairs every visible and hidden check or explicitly clicks `GIVE UP`.

### Relation to Mutation Testing (`mutmut`, etc.)

Mutation testing tools such as `mutmut` evaluate a **test suite** by generating syntactic mutants and measuring how many are killed by existing unit tests. Saboteur uses AST-level and AI-proposed mutations for the opposite purpose: **testing the student, not the test suite**. The unmutated submission acts as the oracle, mutants that do not alter observable behavior or exceed execution limits are discarded, and the surviving mutant becomes a live debugging task for the user.

## Screenshots

> Add captured screenshots after running the app locally (`npm run dev`):
>
> - `docs/screenshots/onboarding.png` — Crime-scene magnifier onboarding screen and Access Pass sign-in card.
> - `docs/screenshots/sabotaged.png` — Active sabotaged Python round showing failing `LINE` checks, status pill, and rubber stamp overlay.
> - `docs/screenshots/verified-diff.png` — Post-solve state showing `VERIFIED` status and declassified Before/After bug cards.

## How It Works

```text
  Student Code + Optional Stdin (split by ---)
                      │
                      ▼
        1. Normalize & Double-Run Baseline
     (reject syntax errors, non-determinism,
      empty comparisons, unprovided input())
                      │
                      ▼
        2. Generate & Sandbox-Verify Mutants
   ┌──────────────────┴──────────────────┐
   │ No API key                          │ Optional Gemini key
   ▼                                     ▼
AST Rules (Py / JS)             gemini-3.5-flash-lite
or Prepared Sample (C++)        single-line bug candidates
   │                                     │
   └──────────────────┬──────────────────┘
                      ▼
      Filter mutants: must compile, obey limits,
      and alter >= 1 visible run on 1/2/3 distinct lines
                      │
                      ▼
       3. Editor receives mutated_source only
     (original_source + bugs stay hidden in RAM)
                      │
                      ▼
       4. Student edits & clicks RUN TESTS
     Compare candidate vs. baseline on visible +
     hidden runs ──► All pass ──► VERIFIED + Bug Diff
```

### Runtime Execution Modes

- **Python (`engine.py` + `worker.js`):** Runs in the browser via Pyodide `v0.27.5` inside a Web Worker. AST mutations (`_collect_sites`) flip `<`/`<=` and `>`/`>=`, `and`/`or`, and integer constants (`n +/- 1`). Compares printed `stdout`/exceptions, or top-level variables when silent.
- **JavaScript (`adapters/javascript.js` + `js-worker.js`):** Parses scripts with Acorn `8.19.2` in the browser and executes inside a dedicated Web Worker with shadowed network globals and loop-tick instrumentation. Flips `<`/`<=`, `>`/`>=`, `&&`/`||`, and integer literals (`n +/- 1`).
- **C++ (`adapters/cpp-adapter.js`):** Compiles and runs sequentially against Wandbox (`gcc-head`) with a 15s request timeout and response caching. Uses `gemini-3.5-flash-lite` to propose single-line bugs when a Gemini API key is supplied, or falls back to a built-in prepared sample (`PREPARED_SAMPLE_BUGS`) when no key is provided or AI candidates fail compilation/verification.

## Tech Stack

- **UI & Bundling:** Vanilla ES modules (`app.js`, `onboarding.js`, `editor.js`), HTML5 (`index.html`), CSS (`style.css`), Vite (`vite.config.ts`)
- **Code Editor:** CodeMirror 6 loaded from `esm.sh` (`@codemirror/state@6.4.1`, `@codemirror/view@6.28.6`, `@codemirror/language@6.10.2`, `@codemirror/commands@6.6.0`, `@lezer/highlight@1.2.0`, `lang-python@6.1.6`, `lang-javascript@6.2.2`, `lang-cpp@6.0.2`) with a `<textarea>` fallback
- **Python Sandbox:** Pyodide `v0.27.5` (`cdn.jsdelivr.net`) in a Web Worker + AST engine (`engine.py`)
- **JavaScript Sandbox:** Acorn `8.19.2` + Web Worker (`js-worker.js`)
- **C++ Compiler Backend:** Wandbox API (`https://wandbox.org/api/compile.json`, `gcc-head`)
- **Optional AI Bug Generation:** Google Gemini REST API (`gemini-3.5-flash-lite`) via user-supplied key held in RAM (`gemini.js`)
- **Authentication:** Firebase Authentication SDK `11.4.0` from `gstatic.com` (`GoogleAuthProvider`, email/password) plus guest mode
- **Fonts:** `Fraunces`, `IBM Plex Sans`, `JetBrains Mono` (Google Fonts)
- **Tests & CI:** `pytest` (`test_engine.py`), `node --test` (`test_javascript.mjs`, `test_cpp_adapter.mjs`), GitHub Actions (`.github/workflows/ci.yml`)

## Setup

### Prerequisites

- Node.js `22+` and npm
- Python `3.11+` and `pytest` (to run Python engine unit tests)

### Install & Run Locally

```bash
npm install
npm run dev
```

Vite serves the app at `http://localhost:3000`.

To build the production bundle (`dist/`):

```bash
npm run build
npm run preview
```

### Run Tests

```bash
pytest test_engine.py
node --test test_javascript.mjs
node test_cpp_adapter.mjs
npm run lint
```

### Optional Configuration

- **Gemini API Key:** Enter a key directly in the UI under `AI & CASE SETTINGS`. The key stays in browser memory only and is never persisted to disk or `localStorage`. Leaving it blank uses the built-in Python/JavaScript rule engines (or the prepared sample in C++ mode).
- **Firebase Auth:** Configured via `firebase-applet-config.json` (public Firebase Web SDK client config). Ensure `localhost` and your deployed domain are listed under Authorized Domains in the Firebase Console, and enable Google and Email/Password sign-in methods. If offline or unconfigured, `CONTINUE AS GUEST` remains enabled.

## Limitations

- **Python sandbox constraints (`engine.py`, `worker.js`):** Only pure-Python standard library modules listed in `ALLOWED_MODULES` (22 modules such as `math`, `collections`, `itertools`, `json`, `re`, `typing`) may be imported. Builtins `open`, `eval`, `exec`, `compile`, and `breakpoint` are blocked. Execution is capped at `200,000` trace steps, recursion depth `300`, `65,536` stdout characters, and `3,000 ms` per worker call. Requires downloading Pyodide `v0.27.5` from `cdn.jsdelivr.net`.
- **JavaScript sandbox constraints (`adapters/javascript.js`, `js-worker.js`):** Only script-mode programs are supported (`import`, `export`, and `require()` are rejected). `fetch`, `XMLHttpRequest`, `WebSocket`, `importScripts`, and `postMessage` are shadowed. Loop ticks are capped at `200,000`, stdout at `65,536` characters, and execution at `3,000 ms`.
- **C++ constraints (`adapters/cpp-adapter.js`):** Programs must define `main()`. There is no local AST rule mutator for C++; arbitrary user C++ programs require a Gemini API key for custom bug generation, otherwise C++ mode loads the prepared 3-difficulty sample. Requires internet access to `wandbox.org`.
- **Input & determinism requirements:** Programs whose output or top-level variables differ across two baseline runs (e.g., `random`, wall-clock checks) are rejected. Hidden test checks require at least 3 `stdin` blocks separated by `---`. Programs that produce neither output/exceptions nor comparable top-level variables cannot be tested.
- **External data notices:** Providing a Gemini API key sends source code and test inputs to Google's API. Running C++ checks sends source code and `stdin` inputs to Wandbox.
- **Ephemeral session state:** Rounds, timers, and API keys are stored in memory only and clear on page reload.

## Team Contributions

> Pending confirmation of team member names and roles:
>
> - **[Member 1 Name]** — [Role / Modules]
> - **[Member 2 Name]** — [Role / Modules]

## Acknowledgements

- [Pyodide](https://pyodide.org/) (`v0.27.5`) for running Python and `engine.py` locally in WebAssembly
- [Wandbox](https://wandbox.org/) (`gcc-head`) for remote C++ compilation and execution
- [Google Gemini](https://ai.google.dev/) (`gemini-3.5-flash-lite`) for optional single-line candidate bug generation
- [Acorn](https://github.com/acornjs/acorn) (`8.19.2`) and [CodeMirror 6](https://codemirror.net/)
- [Google Fonts](https://fonts.google.com/) for `Fraunces`, `IBM Plex Sans`, and `JetBrains Mono`
- AI coding assistants used during development for scaffolding, refactoring, test generation, and debugging

## License

Released under the [MIT License](./LICENSE).
