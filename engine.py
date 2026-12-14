"""Rule-based Python script mutation engine for Saboteur."""

from __future__ import annotations

import ast
import copy
import io
import math
import random
import re
import sys
import textwrap
import types
from dataclasses import dataclass

DIFFICULTY_COUNTS = {"easy": 1, "normal": 2, "hard": 3}
COUNT_TO_DIFFICULTY = {1: "easy", 2: "normal", 3: "hard"}
COMPARISON_FLIPS = {"<": "<=", "<=": "<", ">": ">=", ">=": ">"}
EQUALITY_FLIPS = {"==": "!=", "!=": "=="}
ARITHMETIC_FLIPS = {"+": "-", "-": "+"}
MAX_TRACE_STEPS = 200_000
MAX_STDOUT_CHARS = 65_536
SAFE_RECURSION_LIMIT = 300

# Pure-Python stdlib modules safe for isolated script execution (including random/time so
# non-deterministic scripts are caught by the double-run check rather than import filtering).
ALLOWED_MODULES = frozenset(
    {
        "array",
        "bisect",
        "cmath",
        "collections",
        "copy",
        "dataclasses",
        "datetime",
        "decimal",
        "enum",
        "fractions",
        "functools",
        "heapq",
        "itertools",
        "json",
        "math",
        "operator",
        "random",
        "re",
        "statistics",
        "string",
        "time",
        "typing",
    }
)


class ExecutionLimitError(Exception):
    """Raised when a script exceeds the execution step budget."""


class UnsupportedImportError(ImportError):
    """Raised when a script attempts to import a disallowed module."""


class SecurityViolationError(PermissionError):
    """Raised when a script attempts to use a blocked builtin such as open or eval."""


@dataclass(frozen=True)
class MutationSite:
    """Single candidate edit mapped to exact UTF-8 byte offsets."""

    kind: str
    line: int
    start_byte: int
    end_byte: int
    original: str
    mutated: str
    explanation: str = ""


def _line_byte_starts(source_bytes: bytes) -> list[int]:
    """Build 1-indexed lookup of UTF-8 byte start offsets per line."""
    starts = [0, 0]
    offset = 0
    for line in source_bytes.splitlines(keepends=True):
        offset += len(line)
        starts.append(offset)
    return starts


def _to_byte_index(starts: list[int], lineno: int, col_offset: int) -> int:
    return starts[lineno] + col_offset


def _blank_comments(segment: bytes) -> bytes:
    """Mask Python comments with spaces so byte offsets stay unchanged."""
    out = bytearray(segment)
    i = 0
    n = len(out)
    while i < n:
        if out[i] == ord("#"):
            while i < n and out[i] not in (ord("\n"), ord("\r")):
                out[i] = ord(" ")
                i += 1
        else:
            i += 1
    return bytes(out)


def _find_operator_span(
    source_bytes: bytes,
    gap_start: int,
    gap_end: int,
    pattern: bytes,
) -> tuple[int, int, str] | None:
    """Locate an operator token between two AST operand byte boundaries."""
    cleaned = _blank_comments(source_bytes[gap_start:gap_end])
    match = re.search(pattern, cleaned)
    if not match:
        return None
    s = gap_start + match.start()
    e = gap_start + match.end()
    return s, e, source_bytes[s:e].decode("utf-8")


def _collect_sites(tree: ast.Module, source_bytes: bytes) -> list[MutationSite]:
    """Walk the AST to find candidate mutation spans without rewriting the tree."""
    starts = _line_byte_starts(source_bytes)
    sites: list[MutationSite] = []
    seen_spans: set[tuple[int, int, str]] = set()

    def add_site(kind: str, line: int, start: int, end: int, orig: str, mut: str) -> None:
        key = (start, end, mut)
        if key not in seen_spans:
            seen_spans.add(key)
            sites.append(MutationSite(kind, line, start, end, orig, mut))

    def visit(node: ast.AST) -> None:
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "print"
        ):
            return

        if isinstance(node, ast.Compare):
            operands = [node.left, *node.comparators]
            for i, op in enumerate(node.ops):
                prev_node = operands[i]
                next_node = operands[i + 1]
                gap_start = _to_byte_index(starts, prev_node.end_lineno, prev_node.end_col_offset)
                gap_end = _to_byte_index(starts, next_node.lineno, next_node.col_offset)
                if isinstance(op, (ast.Lt, ast.LtE, ast.Gt, ast.GtE)):
                    found = _find_operator_span(source_bytes, gap_start, gap_end, rb"<=|>=|<|>")
                    if found:
                        s, e, orig = found
                        mut = COMPARISON_FLIPS[orig]
                        add_site("comparison", prev_node.end_lineno, s, e, orig, mut)
                elif isinstance(op, (ast.Eq, ast.NotEq)):
                    found = _find_operator_span(source_bytes, gap_start, gap_end, rb"==|!=")
                    if found:
                        s, e, orig = found
                        mut = EQUALITY_FLIPS[orig]
                        add_site("equality", prev_node.end_lineno, s, e, orig, mut)
                elif isinstance(op, ast.Is):
                    found = _find_operator_span(source_bytes, gap_start, gap_end, rb"\bis\b")
                    if found:
                        s, e, orig = found
                        add_site("identity", prev_node.end_lineno, s, e, orig, "is not")
                elif isinstance(op, ast.IsNot):
                    found = _find_operator_span(source_bytes, gap_start, gap_end, rb"\bis\s+not\b")
                    if found:
                        s, e, orig = found
                        add_site("identity", prev_node.end_lineno, s, e, orig, "is")

        elif isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub)):
            gap_start = _to_byte_index(starts, node.left.end_lineno, node.left.end_col_offset)
            gap_end = _to_byte_index(starts, node.right.lineno, node.right.col_offset)
            found = _find_operator_span(source_bytes, gap_start, gap_end, rb"[+-]")
            if found:
                s, e, orig = found
                mut = ARITHMETIC_FLIPS[orig]
                if (s > 0 and source_bytes[s - 1 : s] in (b"+", b"-")) or (
                    e < len(source_bytes) and source_bytes[e : e + 1] in (b"+", b"-")
                ):
                    mut = f" {mut} "
                add_site("arithmetic", node.left.end_lineno, s, e, orig, mut)

        elif isinstance(node, ast.BoolOp) and isinstance(node.op, (ast.And, ast.Or)):
            target = b"and" if isinstance(node.op, ast.And) else b"or"
            replacement = "or" if isinstance(node.op, ast.And) else "and"
            for i in range(len(node.values) - 1):
                left_v = node.values[i]
                right_v = node.values[i + 1]
                gap_start = _to_byte_index(starts, left_v.end_lineno, left_v.end_col_offset)
                gap_end = _to_byte_index(starts, right_v.lineno, right_v.col_offset)
                found = _find_operator_span(source_bytes, gap_start, gap_end, rb"\b" + target + rb"\b")
                if found:
                    s, e, orig = found
                    add_site("boolean", left_v.end_lineno, s, e, orig, replacement)

        # Handle negative integer literals (-n) as a single site to avoid '--1' syntax issues.
        elif (
            isinstance(node, ast.UnaryOp)
            and isinstance(node.op, ast.USub)
            and isinstance(node.operand, ast.Constant)
            and isinstance(node.operand.value, int)
            and not isinstance(node.operand.value, bool)
        ):
            s = _to_byte_index(starts, node.lineno, node.col_offset)
            e = _to_byte_index(starts, node.end_lineno, node.end_col_offset)
            orig = source_bytes[s:e].decode("utf-8")
            val = -node.operand.value
            for delta in (-1, 1):
                add_site("off_by_one", node.lineno, s, e, orig, str(val + delta))
            return

        elif (
            isinstance(node, ast.Constant)
            and isinstance(node.value, int)
            and not isinstance(node.value, bool)
        ):
            s = _to_byte_index(starts, node.lineno, node.col_offset)
            e = _to_byte_index(starts, node.end_lineno, node.end_col_offset)
            orig = source_bytes[s:e].decode("utf-8")
            for delta in (-1, 1):
                add_site("off_by_one", node.lineno, s, e, orig, str(node.value + delta))

        for child in ast.iter_child_nodes(node):
            visit(child)

    visit(tree)
    return sites


def _apply_edits(source_bytes: bytes, edits: list[MutationSite]) -> str:
    """Apply non-overlapping byte-span edits from bottom to top."""
    buf = bytearray(source_bytes)
    for site in sorted(edits, key=lambda item: item.start_byte, reverse=True):
        buf[site.start_byte : site.end_byte] = site.mutated.encode("utf-8")
    return buf.decode("utf-8")


_SMART_CHAR_MAP = {
    "\u201c": '"',
    "\u201d": '"',
    "\u201e": '"',
    "\u201f": '"',
    "\u2018": "'",
    "\u2019": "'",
    "\u201a": "'",
    "\u201b": "'",
    "\u2212": "-",
}


def _replace_smart_chars_outside_strings(source: str) -> str:
    """Normalize smart quotes and Unicode minus outside existing straight-quoted strings/comments."""
    out: list[str] = []
    i = 0
    n = len(source)
    quote: str | None = None

    while i < n:
        ch = source[i]
        if quote is not None:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                i += 1
                out.append(source[i])
            elif len(quote) == 3 and source[i : i + 3] == quote:
                out.append(source[i + 1 : i + 3])
                i += 2
                quote = None
            elif len(quote) == 1 and ch == quote:
                quote = None
            i += 1
            continue

        if ch == "#":
            end = source.find("\n", i)
            if end == -1:
                out.append(source[i:])
                break
            out.append(source[i:end])
            i = end
            continue

        if source[i : i + 3] in ("'''", '"""'):
            quote = source[i : i + 3]
            out.append(quote)
            i += 3
            continue

        if ch in ("'", '"'):
            quote = ch
            out.append(ch)
            i += 1
            continue

        out.append(_SMART_CHAR_MAP.get(ch, ch))
        i += 1

    return "".join(out)


def _expand_leading_tabs(source: str, tabsize: int = 4) -> str:
    """Expand tabs only in leading whitespace so string literals stay untouched."""
    out_lines: list[str] = []
    for line in source.splitlines(keepends=True):
        stripped = line.lstrip(" \t\u00a0\u2007\u202f")
        indent = line[: len(line) - len(stripped)]
        if "\t" in indent or "\u00a0" in indent or "\u2007" in indent or "\u202f" in indent:
            indent = (
                indent.replace("\u00a0", " ")
                .replace("\u2007", " ")
                .replace("\u202f", " ")
                .expandtabs(tabsize)
            )
        out_lines.append(indent + stripped)
    return "".join(out_lines)


def _normalize_source(source: str) -> str:
    """Clean common copy/paste artifacts (BOM, zero-width chars, NBSP, smart quotes, mixed tabs)."""
    if not isinstance(source, str):
        return source
    cleaned = (
        source.replace("\ufeff", "")
        .replace("\u200b", "")
        .replace("\u200c", "")
        .replace("\u200d", "")
        .replace("\u2060", "")
        .replace("\r\n", "\n")
        .replace("\r", "\n")
        .replace("\u00a0", " ")
        .replace("\u2007", " ")
        .replace("\u202f", " ")
    )
    cleaned = _replace_smart_chars_outside_strings(cleaned)
    cleaned = _expand_leading_tabs(cleaned, 4)

    try:
        ast.parse(cleaned)
        return cleaned
    except IndentationError as exc:
        if "unexpected indent" in str(exc).lower():
            dedented = textwrap.dedent(cleaned)
            try:
                ast.parse(dedented)
                return dedented
            except SyntaxError:
                return cleaned
    except SyntaxError:
        pass
    return cleaned


def _parse_and_validate_script(source: str) -> tuple[ast.Module | None, dict | None, str]:
    """Normalize, parse runnable Python script, and reject unsupported imports."""
    if not isinstance(source, str) or not source.strip():
        return None, {
            "ok": False,
            "error_code": "nothing_to_compare",
            "error": "Nothing to compare: script is empty.",
        }, ""

    normalized = _normalize_source(source)
    try:
        tree = ast.parse(normalized)
    except SyntaxError as exc:
        line_info = f" on line {exc.lineno}" if exc.lineno else ""
        return None, {
            "ok": False,
            "error_code": "syntax_error",
            "error": f"Syntax error{line_info}: {exc.msg}.",
        }, normalized

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root not in ALLOWED_MODULES:
                    return None, {
                        "ok": False,
                        "error_code": "unsupported_import",
                        "error": f"Unsupported import '{alias.name}' on line {node.lineno}.",
                    }, normalized
        elif isinstance(node, ast.ImportFrom):
            if node.level > 0 or not node.module:
                return None, {
                    "ok": False,
                    "error_code": "unsupported_import",
                    "error": f"Unsupported relative import on line {node.lineno}.",
                }, normalized
            root = node.module.split(".")[0]
            if root not in ALLOWED_MODULES:
                return None, {
                    "ok": False,
                    "error_code": "unsupported_import",
                    "error": f"Unsupported import '{node.module}' on line {node.lineno}.",
                }, normalized

    return tree, None, normalized


def _normalize_inputs(inputs: str | list[str] | None) -> list[str]:
    """Normalize optional stdin blocks; empty/None runs once with empty stdin."""
    if inputs is None:
        return [""]
    if isinstance(inputs, list):
        copied = [str(block) for block in inputs]
        return copied if copied else [""]
    if isinstance(inputs, str):
        if not inputs.strip():
            return [""]
        blocks = re.split(r"(?m)^---\s*$", inputs)
        # Trim only leading/trailing separator newlines so multi-line stdin blocks stay clean.
        cleaned = [b.strip("\r\n") for b in blocks]
        return cleaned if any(cleaned) else [""]
    raise TypeError("inputs must be None, a string, or a list of stdin strings.")


def _make_safe_builtins() -> dict:
    """Build restricted builtins that enforce ALLOWED_MODULES on dynamic imports."""
    raw_builtins = __builtins__ if isinstance(__builtins__, dict) else vars(__builtins__)
    safe = dict(raw_builtins)
    real_import = raw_builtins["__import__"]

    def guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
        if level != 0 or not name:
            raise UnsupportedImportError(f"Unsupported relative import '{name}'.")
        root = name.split(".")[0]
        if root not in ALLOWED_MODULES:
            raise UnsupportedImportError(f"Unsupported import '{name}'.")
        return real_import(name, globals, locals, fromlist, level)

    def blocked_builtin(name):
        def _blocked(*_args, **_kwargs):
            raise SecurityViolationError(f"Blocked builtin '{name}' is not allowed.")
        return _blocked

    safe["__import__"] = guarded_import
    for banned in ("open", "eval", "exec", "compile", "breakpoint"):
        safe[banned] = blocked_builtin(banned)
    return safe


def _extract_top_level_vars(namespace: dict) -> dict:
    """Collect comparable top-level data variables, ignoring functions, classes, modules, and typing forms."""
    ignored_types = (types.FunctionType, types.BuiltinFunctionType, type, types.ModuleType)
    vars_out = {}
    for name, value in namespace.items():
        if name.startswith("__") and name.endswith("__"):
            continue
        if isinstance(value, ignored_types):
            continue
        if getattr(type(value), "__module__", "") == "typing" or hasattr(value, "__origin__"):
            continue
        vars_out[name] = value
    return vars_out


class _CappedStdout(io.TextIOBase):
    """Buffer stdout up to MAX_STDOUT_CHARS so huge print loops never exhaust browser memory."""

    def __init__(self, limit: int = MAX_STDOUT_CHARS) -> None:
        self._limit = limit
        self._chunks: list[str] = []
        self._count = 0
        self._truncated = False

    def write(self, s: str) -> int:
        if not isinstance(s, str):
            s = str(s)
        n = len(s)
        if not self._truncated:
            remaining = self._limit - self._count
            if n <= remaining:
                self._chunks.append(s)
                self._count += n
            else:
                if remaining > 0:
                    self._chunks.append(s[:remaining])
                    self._count += remaining
                self._chunks.append("\n... [output truncated]")
                self._truncated = True
        return n

    def getvalue(self) -> str:
        return "".join(self._chunks)


def _execute_once(compiled_code, stdin_text: str) -> dict:
    """Run compiled script in a fresh namespace with fresh stdin/stdout and a step/recursion cap."""
    namespace = {"__name__": "__main__", "__builtins__": _make_safe_builtins()}
    stdin_buf = io.StringIO(stdin_text)
    stdout_buf = _CappedStdout()
    old_stdin, old_stdout = sys.stdin, sys.stdout
    old_trace = sys.gettrace()
    old_rec_limit = sys.getrecursionlimit()
    steps = 0

    def tracer(frame, event, _arg):
        nonlocal steps
        if event == "call":
            # Trace opcodes too so single-line loops (e.g. 'while True: pass') cannot bypass the cap.
            frame.f_trace_opcodes = True
        if event in ("call", "line", "opcode"):
            steps += 1
            if steps > MAX_TRACE_STEPS:
                raise ExecutionLimitError("Execution step limit exceeded.")
        return tracer

    sys.stdin = stdin_buf
    sys.stdout = stdout_buf
    if old_rec_limit > SAFE_RECURSION_LIMIT:
        sys.setrecursionlimit(SAFE_RECURSION_LIMIT)
    sys.settrace(tracer)
    try:
        exec(compiled_code, namespace)
        return {
            "status": "ok",
            "stdout": stdout_buf.getvalue(),
            "vars": _extract_top_level_vars(namespace),
        }
    except UnsupportedImportError as exc:
        return {
            "status": "unsupported_import",
            "error_type": type(exc).__name__,
            "message": str(exc),
            "stdout": stdout_buf.getvalue(),
        }
    except SecurityViolationError as exc:
        return {
            "status": "security_violation",
            "error_type": type(exc).__name__,
            "message": str(exc),
            "stdout": stdout_buf.getvalue(),
        }
    except ExecutionLimitError as exc:
        return {
            "status": "error",
            "error_type": type(exc).__name__,
            "message": str(exc),
            "stdout": stdout_buf.getvalue(),
            "limit_hit": True,
        }
    except Exception as exc:  # noqa: BLE001 - intentional capture of user code exceptions
        return {
            "status": "error",
            "error_type": type(exc).__name__,
            "message": str(exc),
            "stdout": stdout_buf.getvalue(),
        }
    finally:
        sys.settrace(old_trace)
        if sys.getrecursionlimit() != old_rec_limit:
            sys.setrecursionlimit(old_rec_limit)
        sys.stdin = old_stdin
        sys.stdout = old_stdout


def _values_equal(a, b, seen: set[tuple[int, int]] | None = None) -> bool:
    """Compare values strictly on bool vs int, treat NaN == NaN, and handle user class instances."""
    if seen is None:
        seen = set()
    if type(a) is bool or type(b) is bool:
        return type(a) is type(b) and a == b
    if isinstance(a, float) and isinstance(b, float) and math.isnan(a) and math.isnan(b):
        return True
    if type(a) is not type(b):
        # Preserve Python numeric equality for int == float (e.g. 1 == 1.0) when neither is bool.
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            return a == b
        return False

    pair = (id(a), id(b))
    if pair in seen:
        return True
    seen.add(pair)

    if isinstance(a, (list, tuple)):
        return len(a) == len(b) and all(_values_equal(x, y, seen) for x, y in zip(a, b))
    if isinstance(a, dict):
        if len(a) != len(b):
            return False
        for k, v in a.items():
            matched = any(_values_equal(k, bk, seen) and _values_equal(v, bv, seen) for bk, bv in b.items())
            if not matched:
                return False
        return True
    if hasattr(a, "__dict__") and type(a).__module__ == "__main__" and type(a).__eq__ is object.__eq__:
        return _values_equal(a.__dict__, b.__dict__, seen)
    try:
        return bool(a == b)
    except Exception:  # noqa: BLE001
        return False


def _runs_equal(a: dict, b: dict, compare_vars: bool) -> bool:
    """Compare two run outcomes using stdout/exception or top-level variables when silent."""
    if a["status"] != b["status"]:
        return False
    if a["status"] == "error":
        return a["error_type"] == b["error_type"] and a["stdout"] == b["stdout"]
    if a["stdout"] != b["stdout"]:
        return False
    if compare_vars:
        va, vb = a.get("vars", {}), b.get("vars", {})
        if va.keys() != vb.keys():
            return False
        return all(_values_equal(va[k], vb[k]) for k in va)
    return True


def _evaluate_source(source: str, blocks: list[str]) -> tuple[list[dict] | None, dict | None]:
    """Compile script and run every stdin block; return error dict on unsupported import."""
    try:
        compiled = compile(source, "<saboteur>", "exec")
    except SyntaxError:
        return None, None

    results: list[dict] = []
    for block in blocks:
        res = _execute_once(compiled, block)
        if res["status"] == "unsupported_import":
            return None, {
                "ok": False,
                "error_code": "unsupported_import",
                "error": res["message"],
            }
        if res["status"] == "security_violation":
            return None, {
                "ok": False,
                "error_code": "security_violation",
                "error": res["message"],
            }
        results.append(res)
    return results, None


def _pick_split_candidates(total: int, rng: random.Random) -> list[tuple[list[int], list[int]]]:
    """Generate deterministic visible/hidden splits, holding checks back only if >= 3 inputs."""
    if total < 3:
        return [(list(range(total)), [])]

    hidden_count = max(1, min(total - 2, total // 3))
    all_indices = list(range(total))
    splits: list[tuple[list[int], list[int]]] = []
    seen: set[tuple[int, ...]] = set()

    for _ in range(12):
        shuffled = all_indices[:]
        rng.shuffle(shuffled)
        hidden = sorted(shuffled[:hidden_count])
        key = tuple(hidden)
        if key in seen:
            continue
        seen.add(key)
        hidden_set = set(hidden)
        visible = [i for i in all_indices if i not in hidden_set]
        splits.append((visible, hidden))
    return splits


def _find_combo(
    source_bytes: bytes,
    blocks: list[str],
    original_runs: list[dict],
    compare_vars: bool,
    lines_order: list[int],
    by_line: dict[int, list[MutationSite]],
    target_count: int,
    visible_indices: list[int],
) -> tuple[list[MutationSite], str, list[dict]] | None:
    """Backtrack across distinct lines to find target_count bugs that fail a visible run."""
    chosen: list[MutationSite] = []

    def backtrack(start_idx: int) -> tuple[list[MutationSite], str, list[dict]] | None:
        if len(chosen) == target_count:
            mutated_source = _apply_edits(source_bytes, chosen)
            _, val_err, _ = _parse_and_validate_script(mutated_source)
            if val_err:
                return None
            runs, err = _evaluate_source(mutated_source, blocks)
            if err or runs is None:
                return None
            if any(r.get("limit_hit") for r in runs):
                return None
            if any(not _runs_equal(runs[i], original_runs[i], compare_vars) for i in visible_indices):
                return chosen[:], mutated_source, runs
            return None

        remaining_needed = target_count - len(chosen)
        for idx in range(start_idx, len(lines_order) - remaining_needed + 1):
            line = lines_order[idx]
            for site in by_line[line]:
                chosen.append(site)
                result = backtrack(idx + 1)
                if result is not None:
                    return result
                chosen.pop()
        return None

    return backtrack(0)


def run(source: str, inputs: str | list[str] | None = None) -> dict:
    """Validate and run a Python script once per stdin block (or once with empty stdin)."""
    _, err, normalized = _parse_and_validate_script(source)
    if err:
        return err

    blocks = _normalize_inputs(inputs)
    results, err = _evaluate_source(normalized, blocks)
    if err:
        return err

    return {
        "ok": True,
        "inputs": blocks,
        "outputs": results,
    }


def _check_eof_without_stdin(blocks: list[str], runs: list[dict]) -> dict | None:
    if (
        blocks == [""]
        and runs
        and all(r.get("status") == "error" and r.get("error_type") == "EOFError" for r in runs)
    ):
        return {
            "ok": False,
            "error_code": "eof_needs_stdin",
            "error": "Program called input() but no test inputs were provided. Add stdin lines under TEST INPUTS.",
        }
    return None


def mutate(
    source: str,
    inputs: str | list[str] | None = None,
    difficulty: str = "easy",
    seed: int | None = None,
) -> dict:
    """Plant 1, 2, or 3 behavior-changing bugs on distinct lines in any runnable Python script."""
    level = difficulty.strip().lower() if isinstance(difficulty, str) else ""
    if level not in DIFFICULTY_COUNTS:
        return {
            "ok": False,
            "error_code": "invalid_difficulty",
            "error": f"Unknown difficulty {difficulty!r}: choose easy, normal, or hard.",
        }

    tree, err, normalized_source = _parse_and_validate_script(source)
    if err:
        return err

    blocks = _normalize_inputs(inputs)

    # Run the original twice in fresh namespaces to ensure deterministic behavior.
    first_runs, err = _evaluate_source(normalized_source, blocks)
    if err:
        return err
    second_runs, err = _evaluate_source(normalized_source, blocks)
    if err:
        return err

    eof_err = _check_eof_without_stdin(blocks, first_runs)
    if eof_err:
        return eof_err

    has_stdout_or_err = any(r["status"] == "error" or r["stdout"] != "" for r in first_runs)
    compare_vars = not has_stdout_or_err

    if compare_vars and all(len(r.get("vars", {})) == 0 for r in first_runs):
        return {
            "ok": False,
            "error_code": "nothing_to_compare",
            "error": (
                "Nothing to compare: script produced no printed output, no exceptions, "
                "and no top-level variables."
            ),
        }

    for r1, r2 in zip(first_runs, second_runs):
        if not _runs_equal(r1, r2, compare_vars):
            return {
                "ok": False,
                "error_code": "nondeterministic_output",
                "error": (
                    "Output changed between two runs of the original script "
                    "(non-deterministic code cannot be verified)."
                ),
            }

    source = normalized_source
    source_bytes = normalized_source.encode("utf-8")
    candidates = _collect_sites(tree, source_bytes)
    if not candidates:
        return {
            "ok": False,
            "error_code": "no_possible_mutation",
            "error": "No possible mutation sites found in this script.",
        }

    # Keep only single mutations that change behavior on at least one run on their own.
    effective: list[MutationSite] = []
    for site in candidates:
        single_source = _apply_edits(source_bytes, [site])
        runs, site_err = _evaluate_source(single_source, blocks)
        if site_err or runs is None:
            continue
        if any(not _runs_equal(a, b, compare_vars) for a, b in zip(runs, first_runs)):
            effective.append(site)

    if not effective:
        return {
            "ok": False,
            "error_code": "no_possible_mutation",
            "error": "No possible mutation changed the script's output or top-level state.",
        }

    rng = random.Random(seed)
    by_line: dict[int, list[MutationSite]] = {}
    for site in effective:
        by_line.setdefault(site.line, []).append(site)
    for line_sites in by_line.values():
        rng.shuffle(line_sites)

    lines_order = list(by_line.keys())
    rng.shuffle(lines_order)

    target_count = DIFFICULTY_COUNTS[level]
    splits = _pick_split_candidates(len(blocks), rng)

    if len(lines_order) >= target_count:
        for visible_idx, hidden_idx in splits:
            found = _find_combo(
                source_bytes,
                blocks,
                first_runs,
                compare_vars,
                lines_order,
                by_line,
                target_count,
                visible_idx,
            )
            if found is not None:
                chosen, mutated_source, combined_runs = found
                chosen_sorted = sorted(chosen, key=lambda s: (s.line, s.start_byte))
                return {
                    "ok": True,
                    "difficulty": level,
                    "bug_count": len(chosen_sorted),
                    "seed": seed,
                    "compare_mode": "vars" if compare_vars else "stdout",
                    "original_source": source,
                    "mutated_source": mutated_source,
                    "bugs": [
                        {
                            "line": s.line,
                            "kind": s.kind,
                            "original": s.original,
                            "mutated": s.mutated,
                        }
                        for s in chosen_sorted
                    ],
                    "visible_inputs": [blocks[i] for i in visible_idx],
                    "hidden_inputs": [blocks[i] for i in hidden_idx],
                    "expected_outputs": [first_runs[i] for i in visible_idx],
                    "hidden_expected_outputs": [first_runs[i] for i in hidden_idx],
                    "mutated_outputs": [combined_runs[i] for i in visible_idx],
                }

    # Offer the highest easier difficulty that can be planted cleanly.
    for fallback_count in range(min(target_count - 1, len(lines_order)), 0, -1):
        for visible_idx, _hidden_idx in splits:
            if (
                _find_combo(
                    source_bytes,
                    blocks,
                    first_runs,
                    compare_vars,
                    lines_order,
                    by_line,
                    fallback_count,
                    visible_idx,
                )
                is not None
            ):
                suggested = COUNT_TO_DIFFICULTY[fallback_count]
                return {
                    "ok": False,
                    "error_code": "insufficient_mutations",
                    "suggested_difficulty": suggested,
                    "available_bugs": fallback_count,
                    "error": (
                        f"Too few distinct mutation places for {level.title()} ({target_count} bugs). "
                        f"Try {suggested.title()} ({fallback_count} bug{'s' if fallback_count > 1 else ''})."
                    ),
                }

    return {
        "ok": False,
        "error_code": "no_possible_mutation",
        "error": "No possible mutation changed a visible run.",
    }


def mutate_with_ai_candidates(
    source: str,
    candidates,
    inputs: str | list[str] | None = None,
    difficulty: str = "easy",
    seed: int | None = None,
) -> dict:
    """Validate untrusted AI bug suggestions and combine 1, 2, or 3 by difficulty."""
    level = difficulty.strip().lower() if isinstance(difficulty, str) else ""
    if level not in DIFFICULTY_COUNTS:
        return {
            "ok": False,
            "error_code": "invalid_difficulty",
            "error": f"Unknown difficulty {difficulty!r}: choose easy, normal, or hard.",
        }

    tree, err, normalized_source = _parse_and_validate_script(source)
    if err or tree is None:
        return err

    source = normalized_source
    blocks = _normalize_inputs(inputs)

    first_runs, err = _evaluate_source(source, blocks)
    if err or first_runs is None:
        return err
    second_runs, err = _evaluate_source(source, blocks)
    if err or second_runs is None:
        return err

    eof_err = _check_eof_without_stdin(blocks, first_runs)
    if eof_err:
        return eof_err

    has_stdout_or_err = any(r["status"] == "error" or r["stdout"] != "" for r in first_runs)
    compare_vars = not has_stdout_or_err

    if compare_vars and all(len(r.get("vars", {})) == 0 for r in first_runs):
        return {
            "ok": False,
            "error_code": "nothing_to_compare",
            "error": (
                "Nothing to compare: script produced no printed output, no exceptions, "
                "and no top-level variables."
            ),
        }

    for r1, r2 in zip(first_runs, second_runs):
        if not _runs_equal(r1, r2, compare_vars):
            return {
                "ok": False,
                "error_code": "nondeterministic_output",
                "error": (
                    "Output changed between two runs of the original script "
                    "(non-deterministic code cannot be verified)."
                ),
            }

    if not isinstance(candidates, list):
        return {
            "ok": False,
            "error_code": "insufficient_ai_bugs",
            "accepted_count": 0,
            "error": "AI reply was not a list of candidate bugs.",
        }

    source_bytes = source.encode("utf-8")
    starts = _line_byte_starts(source_bytes)
    raw_lines = source.splitlines()

    accepted: list[MutationSite] = []
    seen_spans: set[tuple[int, int, str]] = set()

    for item in candidates:
        if not isinstance(item, dict):
            continue
        line = item.get("line")
        original = item.get("original")
        replacement = item.get("replacement")
        explanation = item.get("explanation", "")

        # Reject bool (subclass of int in Python), out-of-range lines, empty, or multiline edits.
        if type(line) is not int or line < 1 or line > len(raw_lines):
            continue
        if not isinstance(original, str) or not original or "\n" in original or "\r" in original:
            continue
        if not isinstance(replacement, str) or replacement == original or "\n" in replacement or "\r" in replacement:
            continue
        if not isinstance(explanation, str):
            explanation = ""

        line_text = raw_lines[line - 1]
        char_idx = line_text.find(original)
        if char_idx == -1:
            continue

        start_byte = starts[line] + len(line_text[:char_idx].encode("utf-8"))
        end_byte = start_byte + len(original.encode("utf-8"))
        key = (start_byte, end_byte, replacement)
        if key in seen_spans:
            continue
        seen_spans.add(key)

        site = MutationSite(
            kind="ai",
            line=line,
            start_byte=start_byte,
            end_byte=end_byte,
            original=original,
            mutated=replacement,
            explanation=explanation.strip(),
        )
        single_source = _apply_edits(source_bytes, [site])
        _, parse_err, _ = _parse_and_validate_script(single_source)
        if parse_err:
            continue

        runs, eval_err = _evaluate_source(single_source, blocks)
        if eval_err or runs is None:
            continue
        if any(r.get("limit_hit") for r in runs):
            continue
        if any(not _runs_equal(a, b, compare_vars) for a, b in zip(runs, first_runs)):
            accepted.append(site)

    rng = random.Random(seed)
    by_line: dict[int, list[MutationSite]] = {}
    for site in accepted:
        by_line.setdefault(site.line, []).append(site)
    for line_sites in by_line.values():
        rng.shuffle(line_sites)

    lines_order = list(by_line.keys())
    rng.shuffle(lines_order)

    target_count = DIFFICULTY_COUNTS[level]
    splits = _pick_split_candidates(len(blocks), rng)

    if len(lines_order) >= target_count:
        for visible_idx, hidden_idx in splits:
            found = _find_combo(
                source_bytes,
                blocks,
                first_runs,
                compare_vars,
                lines_order,
                by_line,
                target_count,
                visible_idx,
            )
            if found is not None:
                chosen, mutated_source, combined_runs = found
                chosen_sorted = sorted(chosen, key=lambda s: (s.line, s.start_byte))
                return {
                    "ok": True,
                    "source_engine": "ai",
                    "difficulty": level,
                    "bug_count": len(chosen_sorted),
                    "seed": seed,
                    "compare_mode": "vars" if compare_vars else "stdout",
                    "original_source": source,
                    "mutated_source": mutated_source,
                    "bugs": [
                        {
                            "line": s.line,
                            "kind": s.kind,
                            "original": s.original,
                            "mutated": s.mutated,
                            "explanation": s.explanation,
                        }
                        for s in chosen_sorted
                    ],
                    "visible_inputs": [blocks[i] for i in visible_idx],
                    "hidden_inputs": [blocks[i] for i in hidden_idx],
                    "expected_outputs": [first_runs[i] for i in visible_idx],
                    "hidden_expected_outputs": [first_runs[i] for i in hidden_idx],
                    "mutated_outputs": [combined_runs[i] for i in visible_idx],
                }

    return {
        "ok": False,
        "error_code": "insufficient_ai_bugs",
        "accepted_count": len(by_line),
        "error": (
            f"AI produced {len(by_line)} usable bug line(s), "
            f"need {target_count} for {level.title()}."
        ),
    }
