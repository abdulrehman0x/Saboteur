"""Pytest suite for script-based engine.py."""

import ast
import copy

import engine


def test_comparison_boundary_mutations():
    src_lt = (
        "a = int(input())\n"
        "b = int(input())\n"
        "res = a < b\n"
        "print(res)\n"
    )
    res_lt = engine.mutate(src_lt, ["1\n1", "1\n2", "2\n1"], difficulty="easy", seed=7)
    assert res_lt["ok"] is True
    assert res_lt["bug_count"] == 1
    assert res_lt["bugs"][0]["kind"] == "comparison"
    assert res_lt["bugs"][0]["original"] == "<"
    assert res_lt["bugs"][0]["mutated"] == "<="
    assert "a <= b" in res_lt["mutated_source"]

    src_ge = (
        "def at_least(x, y):\n"
        "    return x >= y\n"
        "p = int(input())\n"
        "q = int(input())\n"
        "print(at_least(p, q))\n"
    )
    res_ge = engine.mutate(src_ge, ["5\n5", "6\n5", "4\n5"], difficulty="easy", seed=7)
    assert res_ge["ok"] is True
    assert res_ge["bugs"][0]["kind"] == "comparison"
    assert res_ge["bugs"][0]["original"] == ">="
    assert res_ge["bugs"][0]["mutated"] == ">"
    assert "x > y" in res_ge["mutated_source"]


def test_boolean_and_or_mutation():
    src = (
        "has_id = input() == 'yes'\n"
        "has_pass = input() == 'yes'\n"
        "allowed = has_id and has_pass\n"
        "print(allowed)\n"
    )
    res = engine.mutate(src, ["yes\nno", "no\nyes", "yes\nyes"], difficulty="easy", seed=3)
    assert res["ok"] is True
    assert res["bugs"][0]["kind"] in {"boolean", "equality"}
    if res["bugs"][0]["kind"] == "boolean":
        assert res["bugs"][0]["original"] == "and"
        assert res["bugs"][0]["mutated"] == "or"


def test_off_by_one_mutation_and_negative_literal():
    src = (
        "bonus = 10\n"
        "score = int(input())\n"
        "print(score + bonus)\n"
    )
    res = engine.mutate(src, ["5", "0"], difficulty="easy", seed=2)
    assert res["ok"] is True
    assert res["bugs"][0]["kind"] == "off_by_one"
    assert res["bugs"][0]["original"] == "10"
    assert res["bugs"][0]["mutated"] in {"9", "11"}

    neg_src = (
        "offset = -1\n"
        "print(offset)\n"
    )
    res_neg = engine.mutate(neg_src, difficulty="easy", seed=1)
    assert res_neg["ok"] is True
    assert res_neg["bugs"][0]["original"] == "-1"
    assert res_neg["bugs"][0]["mutated"] in {"0", "-2"}
    ast.parse(res_neg["mutated_source"])


def test_difficulty_levels_and_distinct_lines():
    src = (
        "def classify(x, flag):\n"
        "    limit = 10\n"
        "    if x < limit:\n"
        "        return 0\n"
        "    if flag and x > 20:\n"
        "        return 2\n"
        "    return 1\n"
        "n = int(input())\n"
        "f = input() == 'T'\n"
        "print(classify(n, f))\n"
    )
    inputs = ["5\nT", "10\nT", "25\nF", "25\nT", "15\nT"]

    for level, expected_count in [("easy", 1), ("normal", 2), ("hard", 3)]:
        res = engine.mutate(src, inputs, difficulty=level, seed=42)
        assert res["ok"] is True, res
        assert res["bug_count"] == expected_count
        lines = [b["line"] for b in res["bugs"]]
        assert len(lines) == len(set(lines))
        assert any(
            not engine._runs_equal(a, b, False)
            for a, b in zip(res["expected_outputs"], res["mutated_outputs"])
        )
        assert ast.parse(res["mutated_source"])


def test_no_inputs_runs_once_and_supports_classes():
    src = (
        "class Counter:\n"
        "    def __init__(self, start):\n"
        "        self.value = start\n"
        "    def step(self):\n"
        "        if self.value < 3:\n"
        "            self.value += 1\n"
        "c = Counter(2)\n"
        "c.step()\n"
        "print(c.value)\n"
    )
    res = engine.mutate(src, difficulty="easy", seed=5)
    assert res["ok"] is True
    assert res["visible_inputs"] == [""]
    assert res["hidden_inputs"] == []


def test_silent_script_compares_top_level_variables():
    src = (
        "def compute(n):\n"
        "    if n < 5:\n"
        "        return 100\n"
        "    return 200\n"
        "answer = compute(5)\n"
    )
    res = engine.mutate(src, difficulty="easy", seed=4)
    assert res["ok"] is True
    assert res["compare_mode"] == "vars"
    assert res["expected_outputs"][0]["vars"]["answer"] == 200
    assert res["mutated_outputs"][0]["vars"]["answer"] != 200


def test_replay_seed_determinism():
    src = (
        "x = int(input())\n"
        "low = 0\n"
        "if x < low:\n"
        "    print(low)\n"
        "elif x > 10:\n"
        "    print(10)\n"
        "else:\n"
        "    print(x)\n"
    )
    inputs = " -1\n---\n0\n---\n5\n---\n11\n"
    first = engine.mutate(src, inputs, difficulty="normal", seed=1234)
    second = engine.mutate(src, inputs, difficulty="normal", seed=1234)
    assert first == second


def test_comments_and_formatting_survive():
    src = (
        "x = int(input())  # top comment\n"
        "# keep this comment\n"
        "if  x   <   5:   # trailing check\n"
        "    print(1)\n"
        "else:\n"
        "    print(0)\n"
    )
    res = engine.mutate(src, ["4", "5", "6"], difficulty="easy", seed=1)
    assert res["ok"] is True
    mut = res["mutated_source"]
    assert "# top comment" in mut
    assert "# keep this comment" in mut
    assert "# trailing check" in mut


def test_non_ascii_on_edited_line():
    src = (
        "café = '🚀 naïve'\n"
        "a = int(input())\n"
        "b = int(input())\n"
        "if café == '🚀 naïve' and a < b:  # café comment 🚀\n"
        "    print('ok')\n"
        "else:\n"
        "    print('no')\n"
    )
    res = engine.mutate(src, ["4\n5", "5\n5", "6\n5"], difficulty="easy", seed=11)
    assert res["ok"] is True
    assert "café == '🚀 naïve'" in res["mutated_source"]
    assert "# café comment 🚀" in res["mutated_source"]
    assert (" or " in res["mutated_source"]) or ("a <= b" in res["mutated_source"])
    ast.parse(res["mutated_source"])


def test_input_mutation_and_fresh_namespace_isolation():
    raw_inputs = ["1\n2", "3\n4", "5\n6"]
    snapshot = copy.deepcopy(raw_inputs)

    # Script mutates a top-level list and consumes stdin via input().
    safe_src = (
        "shared = [1]\n"
        "a = int(input())\n"
        "b = int(input())\n"
        "shared.append(a + b)\n"
        "if len(shared) < 3:\n"
        "    print(sum(shared))\n"
        "else:\n"
        "    print(0)\n"
    )
    res = engine.mutate(safe_src, raw_inputs, difficulty="easy", seed=9)
    assert res["ok"] is True
    assert raw_inputs == snapshot
    # Every fresh run should produce len(shared) == 2 (not accumulating across runs).
    run_res = engine.run(safe_src, raw_inputs)
    assert run_res["ok"] is True
    assert [o["stdout"].strip() for o in run_res["outputs"]] == ["4", "8", "12"]


def test_hidden_inputs_holdback_rule():
    src = (
        "x = int(input())\n"
        "ok = x < 10\n"
        "print(ok)\n"
    )
    two = engine.mutate(src, ["9", "10"], difficulty="easy", seed=5)
    assert two["ok"] is True
    assert len(two["visible_inputs"]) == 2
    assert len(two["hidden_inputs"]) == 0

    four = engine.mutate(src, ["9", "10", "11", "12"], difficulty="easy", seed=5)
    assert four["ok"] is True
    assert len(four["hidden_inputs"]) >= 1
    assert len(four["visible_inputs"]) + len(four["hidden_inputs"]) == 4


def test_too_few_places_offers_easier_level():
    src = (
        "x = int(input())\n"
        "y = int(input())\n"
        "if x < y:\n"
        "    print('small')\n"
        "else:\n"
        "    print('big')\n"
    )
    res = engine.mutate(src, ["9\n10", "10\n10", "11\n10"], difficulty="hard", seed=1)
    assert res["ok"] is False
    assert res["error_code"] == "insufficient_mutations"
    assert res["suggested_difficulty"] == "easy"
    assert "easy" in res["error"].lower()


def test_error_cases():
    # 1. Syntax error
    syn = engine.mutate("if True print(1)\n")
    assert syn["ok"] is False
    assert syn["error_code"] == "syntax_error"

    # 2. Nothing to compare (empty or bare def with no prints and no top-level vars)
    empty = engine.mutate("   \n")
    assert empty["ok"] is False
    assert empty["error_code"] == "nothing_to_compare"

    bare_def = engine.mutate("def unused(x):\n    return x < 5\n")
    assert bare_def["ok"] is False
    assert bare_def["error_code"] == "nothing_to_compare"

    # 3. Output that changes between runs (non-deterministic)
    nondet = engine.mutate(
        "import random\n"
        "x = random.randint(1, 10**9)\n"
        "print(x)\n"
    )
    assert nondet["ok"] is False
    assert nondet["error_code"] == "nondeterministic_output"

    # 4. Unsupported import
    bad_imp = engine.mutate("import os\nprint(1 < 2)\n")
    assert bad_imp["ok"] is False
    assert bad_imp["error_code"] == "unsupported_import"

    # 5. No possible mutation
    no_mut = engine.mutate("name = 'ada'\nprint(name)\n")
    assert no_mut["ok"] is False
    assert no_mut["error_code"] == "no_possible_mutation"


def test_exception_difference_counts_as_valid_mutant():
    src = (
        "a = int(input())\n"
        "b = int(input())\n"
        "if b == 0:\n"
        "    print(0)\n"
        "else:\n"
        "    print(a // b)\n"
    )
    res = engine.mutate(src, ["10\n0", "10\n2"], difficulty="easy", seed=4)
    assert res["ok"] is True
    assert any(
        o["status"] == "error" or o["stdout"] != e["stdout"]
        for o, e in zip(res["mutated_outputs"], res["expected_outputs"])
    )


def test_ai_candidates_valid_and_combined_check():
    src = (
        "def fee(age, vip):\n"
        "    base = 20\n"
        "    if age < 12:\n"
        "        return 8\n"
        "    if vip:\n"
        "        return 10\n"
        "    return base\n"
        "a = int(input())\n"
        "v = input() == 'yes'\n"
        "print(fee(a, v))\n"
    )
    inputs = ["10\nno", "25\nyes", "25\nno", "12\nno"]
    fake_ai = [
        {"line": 2, "original": "20", "replacement": "25", "explanation": "Wrong base price."},
        {"line": 4, "original": "return 8", "replacement": "return 12", "explanation": "Wrong child price."},
        {"line": 5, "original": "if vip:", "replacement": "if not vip:", "explanation": "Inverted VIP check."},
        # Identical combined/canceling or no-op entries mixed in should be ignored safely.
        {"line": 1, "original": "fee", "replacement": "fee", "explanation": "No-op."},
    ]
    res = engine.mutate_with_ai_candidates(src, fake_ai, inputs=inputs, difficulty="normal", seed=2)
    assert res["ok"] is True
    assert res["source_engine"] == "ai"
    assert res["bug_count"] == 2
    assert all(b["explanation"] for b in res["bugs"])
    ast.parse(res["mutated_source"])


def test_ai_checker_rejects_wrong_and_malicious_replies():
    src = (
        "x = int(input())\n"
        "total = 0\n"
        "if x < 10:\n"
        "    total = x + 1\n"
        "print(total)\n"
    )
    inputs = ["5", "10", "15"]

    # Non-list outer reply
    bad_outer = engine.mutate_with_ai_candidates(src, {"line": 1}, inputs=inputs, difficulty="easy")
    assert bad_outer["ok"] is False
    assert bad_outer["error_code"] == "insufficient_ai_bugs"

    malicious_and_wrong = [
        # Wrong types / bool line trap / out-of-range lines
        "not-a-dict",
        {"line": True, "original": "0", "replacement": "1", "explanation": "bool is int in Python"},
        {"line": 999, "original": "0", "replacement": "1", "explanation": "out of range"},
        {"line": 0, "original": "0", "replacement": "1", "explanation": "zero line"},
        # Empty or missing original text on that line
        {"line": 2, "original": "", "replacement": "x = 1", "explanation": "empty original"},
        {"line": 2, "original": "nonexistent", "replacement": "1", "explanation": "not on line"},
        # Syntax error injection
        {"line": 2, "original": "total = 0", "replacement": "total = (", "explanation": "syntax error"},
        # Multiline import smuggling
        {"line": 2, "original": "total = 0", "replacement": "total = 0\nimport os", "explanation": "multiline"},
        # Runtime import / builtin abuse
        {"line": 2, "original": "0", "replacement": "__import__('os').getpid()", "explanation": "import attack"},
        {"line": 2, "original": "0", "replacement": "open('/etc/passwd').read()", "explanation": "file attack"},
        {"line": 2, "original": "0", "replacement": "eval('1+1')", "explanation": "eval attack"},
        # Infinite loop within candidate
        {"line": 4, "original": "total = x + 1", "replacement": "while True: pass", "explanation": "hang"},
        # No-op (same behavior on all inputs)
        {"line": 2, "original": "0", "replacement": "0 + 0", "explanation": "no behavioral change"},
    ]
    rejected = engine.mutate_with_ai_candidates(
        src, malicious_and_wrong, inputs=inputs, difficulty="easy", seed=1
    )
    assert rejected["ok"] is False
    assert rejected["error_code"] == "insufficient_ai_bugs"
    assert rejected["accepted_count"] == 0

    # Mixed reply: 1 malicious + 1 valid when Normal (2 bugs) is requested -> insufficient_ai_bugs.
    mixed = [
        {"line": 2, "original": "0", "replacement": "__import__('os').getpid()", "explanation": "attack"},
        {"line": 2, "original": "0", "replacement": "5", "explanation": "Wrong initial total."},
    ]
    partial = engine.mutate_with_ai_candidates(src, mixed, inputs=inputs, difficulty="normal", seed=1)
    assert partial["ok"] is False
    assert partial["error_code"] == "insufficient_ai_bugs"
    assert partial["accepted_count"] == 1


def test_smart_quotes_nbsp_bom_and_unicode_minus():
    src = (
        "\ufeff"
        "def discount(price,\u00a0rate):\n"
        "    if rate < 0 or rate > 1:\n"
        "        return None\n"
        "    label = 'don’t touch inside string'\n"
        "    print(“label”, label)\n"
        "    return price * (1 \u2212 rate)\n"
        "print(discount(100, 0.1))\n"
        "print(discount(50, 1.5))\n"
        "print(discount(80, 0))\n"
    )
    res = engine.mutate(src, difficulty="easy", seed=1)
    assert res["ok"] is True, res
    assert "don’t touch inside string" in res["original_source"]
    ast.parse(res["mutated_source"])


def test_mixed_tabs_spaces_and_leading_dedent():
    src = (
        "\t  def check(x):\n"
        "\t  \tif x < 10:\n"
        "\t  \t    return 1\n"
        "\t  \treturn 0\n"
        "\t  print(check(9))\n"
        "\t  print(check(10))\n"
    )
    res = engine.mutate(src, difficulty="easy", seed=1)
    assert res["ok"] is True, res
    ast.parse(res["mutated_source"])


def test_typing_imports_do_not_leak_and_allowed_stdlib_works():
    bare_typed = (
        "from typing import List, Optional\n"
        "def pick(nums: List[int]) -> Optional[int]:\n"
        "    return nums[0] if len(nums) > 0 else None\n"
    )
    bare_res = engine.mutate(bare_typed, difficulty="easy", seed=1)
    assert bare_res["ok"] is False
    assert bare_res["error_code"] == "nothing_to_compare"

    math_src = (
        "import math\n"
        "from typing import List\n"
        "def norm(vals: List[int]):\n"
        "    total = 0\n"
        "    for v in vals:\n"
        "        if v > 0:\n"
        "            total += v\n"
        "    return int(math.sqrt(total))\n"
        "ans = norm([9, -4])\n"
    )
    res = engine.mutate(math_src, difficulty="easy", seed=1)
    assert res["ok"] is True, res
    assert res["compare_mode"] == "vars"
    assert list(res["expected_outputs"][0]["vars"].keys()) == ["ans"]
    assert res["expected_outputs"][0]["vars"]["ans"] == 3


def test_input_prompt_without_stdin_reports_eof_needs_stdin():
    src = (
        "name = input('Name: ')\n"
        "n = int(input('Age: '))\n"
        "if n < 18:\n"
        "    print('minor', name)\n"
        "else:\n"
        "    print('adult', name)\n"
    )
    missing = engine.mutate(src, difficulty="easy", seed=1)
    assert missing["ok"] is False
    assert missing["error_code"] == "eof_needs_stdin"

    provided = engine.mutate(src, ["Ada\n17", "Ada\n18"], difficulty="easy", seed=1)
    assert provided["ok"] is True, provided


def test_recursion_cap_restored_and_infinite_recursion_caught():
    import sys

    before_limit = sys.getrecursionlimit()
    inf_rec = (
        "def f(n):\n"
        "    return 1 + f(n + 1)\n"
        "print(f(0))\n"
    )
    run_res = engine.run(inf_rec, [""])
    assert run_res["ok"] is True
    assert run_res["outputs"][0]["status"] == "error"
    assert run_res["outputs"][0]["error_type"] in {"RecursionError", "ExecutionLimitError"}
    assert sys.getrecursionlimit() == before_limit


def test_huge_stdout_is_capped():
    src = (
        "for i in range(2000):\n"
        "    print('X' * 80)\n"
    )
    res = engine.run(src, [""])
    assert res["ok"] is True
    out = res["outputs"][0]["stdout"]
    assert out.endswith("... [output truncated]")
    assert len(out) <= engine.MAX_STDOUT_CHARS + 64


def test_equality_arithmetic_and_identity_mutations():
    eq_src = (
        "a = input()\n"
        "b = input()\n"
        "same = a == b\n"
        "print(same)\n"
    )
    eq_res = engine.mutate(eq_src, ["x\nx", "x\ny"], difficulty="easy", seed=1)
    assert eq_res["ok"] is True, eq_res
    assert eq_res["bugs"][0]["kind"] == "equality"
    assert eq_res["bugs"][0]["original"] == "=="
    assert eq_res["bugs"][0]["mutated"] == "!="

    arith_src = (
        "a = int(input())\n"
        "b = int(input())\n"
        "total = a + b\n"
        "diff = a - b\n"
        "print(total, diff)\n"
    )
    arith_res = engine.mutate(arith_src, ["5\n2", "3\n4"], difficulty="normal", seed=1)
    assert arith_res["ok"] is True, arith_res
    assert {b["kind"] for b in arith_res["bugs"]} == {"arithmetic"}
    assert {b["original"] for b in arith_res["bugs"]} == {"+", "-"}

    id_src = (
        "def unwrap(val):\n"
        "    if val is None:\n"
        "        return 'missing'\n"
        "    if val is not None:\n"
        "        return str(val)\n"
        "raw = input()\n"
        "parsed = None if raw == 'none' else raw\n"
        "print(unwrap(parsed))\n"
    )
    # Use raw text without == so only `is` / `is not` differ cleanly on parsed values
    id_only_src = (
        "def unwrap(val):\n"
        "    if val is None:\n"
        "        return 'missing'\n"
        "    return 'present'\n"
        "ok = unwrap(None)\n"
        "bad = unwrap('hi')\n"
        "print(ok, bad)\n"
    )
    id_res = engine.mutate(id_only_src, difficulty="easy", seed=1)
    assert id_res["ok"] is True, id_res
    assert id_res["bugs"][0]["kind"] == "identity"
    assert id_res["bugs"][0]["original"] == "is"
    assert id_res["bugs"][0]["mutated"] == "is not"

    is_not_src = (
        "def present(val):\n"
        "    if val is not None:\n"
        "        return 'yes'\n"
        "    return 'no'\n"
        "a = present(None)\n"
        "b = present('hi')\n"
        "print(a, b)\n"
    )
    is_not_res = engine.mutate(is_not_src, difficulty="easy", seed=1)
    assert is_not_res["ok"] is True, is_not_res
    assert is_not_res["bugs"][0]["kind"] == "identity"
    assert is_not_res["bugs"][0]["original"] == "is not"
    assert is_not_res["bugs"][0]["mutated"] == "is"
    assert id_src  # keep unused check quiet


def test_never_mutates_print_lines():
    only_print = (
        "print(1 < 2)\n"
        "print(3 + 4)\n"
        "print(5 == 5)\n"
        "print(None is None)\n"
    )
    res = engine.mutate(only_print, difficulty="easy", seed=1)
    assert res["ok"] is False
    assert res["error_code"] == "no_possible_mutation"

    driver_src = (
        "def discount(price, rate):\n"
        "    if rate < 0 or rate > 1:\n"
        "        return None\n"
        "    return price * (1 - rate)\n"
        "print(discount(100, 0.1))\n"
        "print(discount(250, 0.2))\n"
        "print(discount(50, 1.5))\n"
        "print(discount(80, 0))\n"
    )
    for seed in range(1, 8):
        dres = engine.mutate(driver_src, difficulty="normal", seed=seed)
        assert dres["ok"] is True, dres
        assert all(bug["line"] <= 4 for bug in dres["bugs"]), dres



