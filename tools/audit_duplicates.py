#!/usr/bin/env python3
"""审计重复实现：同名函数或完全相同的函数体。

覆盖 Python 工具脚本与 index.html 里的页面脚本。
页面脚本同时检查 function 声明与 const/let 箭头函数，
函数体按花括号配对截取，不受函数长短限制。
"""
from __future__ import annotations

import ast
import hashlib
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGETS = [ROOT / "index.html", *sorted((ROOT / "tools").glob("*.py"))]
# 函数体短于这个长度的重复不报，避免把一行工具函数算成重复实现
MIN_BODY = 120

JS_SIGNATURES = [
    re.compile(r"\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{"),
    re.compile(r"\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\s*)?\([^)]*\)\s*=>\s*\{"),
    re.compile(r"\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?function\s*\([^)]*\)\s*\{"),
]


def python_functions(path: Path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    out = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            body = ast.dump(ast.Module(body=node.body, type_ignores=[]))
            out.append((node.name, body, node.lineno))
    return out


def match_brace(text: str, open_index: int) -> int:
    """返回与 open_index 处左花括号配对的右花括号位置，跳过字符串与注释。"""
    depth = 0
    i = open_index
    n = len(text)
    while i < n:
        ch = text[i]
        pair = text[i:i + 2]
        if pair == "//":
            end = text.find("\n", i)
            i = n if end < 0 else end
            continue
        if pair == "/*":
            end = text.find("*/", i + 2)
            i = n if end < 0 else end + 2
            continue
        if ch in "'\"`":
            i += 1
            while i < n:
                if text[i] == "\\":
                    i += 2
                    continue
                if text[i] == ch:
                    break
                i += 1
            i += 1
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    raise ValueError(f"花括号未配对，起始位置 {open_index}")


def js_functions(path: Path):
    text = path.read_text(encoding="utf-8")
    script = re.search(r"<script>([\s\S]*?)</script>", text)
    if not script:
        return []
    code = script.group(1)
    offset = script.start(1)
    out = []
    seen = set()
    for pattern in JS_SIGNATURES:
        for match in pattern.finditer(code):
            name = match.group(1)
            brace = code.index("{", match.end() - 1)
            if (name, brace) in seen:
                continue
            seen.add((name, brace))
            end = match_brace(code, brace)
            body = re.sub(r"\s+", " ", code[brace:end + 1]).strip()
            line = text.count("\n", 0, offset + match.start()) + 1
            out.append((name, body, line))
    return out


def main() -> None:
    by_name = defaultdict(list)
    by_body = defaultdict(list)
    for path in TARGETS:
        funcs = python_functions(path) if path.suffix == ".py" else js_functions(path)
        rel = path.relative_to(ROOT)
        for name, body, line in funcs:
            by_name[name].append((rel, line))
            if len(body) >= MIN_BODY:
                by_body[hashlib.sha256(body.encode()).hexdigest()].append((rel, line, name))

    problems = []
    for name, places in sorted(by_name.items()):
        if name == "main":
            continue
        if len(places) > 1:
            problems.append("函数名重复: " + name + " -> " + ", ".join(f"{p[0]}:{p[1]}" for p in places))
    for places in by_body.values():
        if len(places) > 1:
            problems.append("函数体重复: " + ", ".join(f"{p[0]}:{p[1]}({p[2]})" for p in places))

    if problems:
        print("DUPLICATE IMPLEMENTATION FAILED")
        for p in problems:
            print(" -", p)
        raise SystemExit(1)
    print(f"duplicate audit passed: {len(TARGETS)} files")


if __name__ == "__main__":
    main()
