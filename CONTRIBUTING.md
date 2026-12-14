# Contributing to Saboteur

Thank you for contributing. This guide explains how the mutation and language-adapter architecture works based on the existing codebase, along with local test commands.

## Development Workflow

```bash
npm install
pytest test_engine.py
node --test test_javascript.mjs
node --test test_app.mjs
node test_cpp_adapter.mjs
npm run lint
npm run build
```

All changes must keep round secrets (`originalSource`, `mutatedSource`, `bugs`, and explanations) out of the visible DOM until `solved` or `givenUp` is true.

---

## Adding a New Bug Type (One Function)

### Python (`engine.py`)

All rule-based Python mutation discovery lives in a single function: `_collect_sites(tree: ast.Module, source_bytes: bytes) -> list[MutationSite]` in `engine.py`.

1. Inspect an AST node inside the inner `visit(node)` function of `_collect_sites`.
2. Compute exact UTF-8 byte offsets using `_to_byte_index(starts, lineno, col_offset)` and, when locating operators between two expressions, `_find_operator_span(source_bytes, gap_start, gap_end, pattern)` so comments and formatting on the same line remain intact.
3. Register the candidate edit with:
   ```python
   add_site(kind, line, start_byte, end_byte, original_text, mutated_text)
   ```
4. `mutate()` automatically filters every candidate through `_parse_and_validate_script` and `_evaluate_source`, discarding edits that fail to parse, exceed execution limits, or leave program behavior unchanged.
5. Add a unit test covering the new mutation in `test_engine.py` and run `pytest test_engine.py`.

### JavaScript (`adapters/javascript.js`)

All rule-based JavaScript mutation discovery lives in `collectMutationSites(ast, source)` in `adapters/javascript.js`.

1. Match an Acorn AST node type inside `walkAst(ast, (node) => { ... })`.
2. Use `node.start` / `node.end` (or `findOperatorSpan(source, left.end, right.start, regex)`) and call:
   ```js
   addSite({
     kind: 'your_kind',
     line: node.loc?.start?.line ?? 1,
     start,
     end,
     original,
     mutated,
     explanation: '',
   });
   ```
3. Add a unit test in `test_javascript.mjs` and run `node --test test_javascript.mjs`.

### C++ (`adapters/cpp-adapter.js`)

All rule-based C++ mutation discovery lives in `collectCppMutationSites(source)` in `adapters/cpp-adapter.js`.

1. Scan tokens in a single pass while skipping comments (`//`, `/* */`), preprocessor directives (`#...`), strings/raw strings (`"..."`, `R"(...)"`), template/cast angle brackets, and print statements (`std::cout`, `std::cerr`, `cout`, `cerr`, `printf`, `fprintf`, `puts`).
2. Register candidates via `addSite({ kind, line, start, end, original, mutated })`.
3. `mutateWithRules()` filters candidates against Wandbox execution, keeping only mutations that compile and change program output on distinct lines.
4. Add a unit test in `test_cpp_adapter.mjs` and run `node test_cpp_adapter.mjs`.

---

## Adding a New Language (One Adapter File)

Each supported language is encapsulated in a single module under `adapters/` (see `adapters/python-adapter.js`, `adapters/javascript.js`, and `adapters/cpp-adapter.js`).

1. Create `adapters/<lang>-adapter.js` exporting `create<Lang>Adapter(...)` returning an object with the adapter interface expected by `app.js`:
   - `id`: language identifier string (e.g., `'rust'`).
   - `isReady()`: returns `true` when the runtime/compiler is ready.
   - `start()`: optional initialization hook called when needed.
   - `mutate({ source, inputsText, difficulty, seed, apiKey, onNotice })`:
     - Returns on success:
       ```js
       {
         ok: true,
         source_engine: 'rules' | 'ai' | 'prepared',
         difficulty,
         bug_count,
         seed,
         compare_mode: 'stdout' | 'vars',
         original_source,
         mutated_source,
         bugs: [{ line, kind, original, mutated, explanation? }],
         visible_inputs,
         hidden_inputs,
         expected_texts,
         mutated_texts,
         notice,
       }
       ```
     - Returns on failure: `{ ok: false, error_code, error, suggested_difficulty? }`.
   - `run({ candidateSource, originalSource, visibleInputs, hiddenInputs, compareMode })`:
     - Returns on success:
       ```js
       {
         ok: true,
         passed_all,
         visible_results: [{ input_block, passed, expected, actual }],
         hidden_total,
         hidden_passed,
         hidden_failed,
       }
       ```
     - Returns on failure: `{ ok: false, error_code, error, compiler_error? }`.
2. Register the adapter in `app.js` (`adapters` lookup map and `DEMO_SAMPLES`) and add an `<option>` to `#language-select` in `index.html`.
3. Add language mode support in `editor.js` if CodeMirror syntax highlighting is desired, and list any unbundled worker files in `vite.config.ts` so `npm run build` copies them into `dist/`.
4. Add unit tests (`test_<lang>_adapter.mjs`) and wire them into `.github/workflows/ci.yml`.
