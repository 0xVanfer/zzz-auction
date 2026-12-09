#!/usr/bin/env python3
"""把仓库写明的约定变成可执行的检查。

用法：python3 tools/audit_docs.py [--run-log tests-run.log]

检查分五类：文档写法（命名、结构、禁用符号、表格、反引号里的路径必须存在）、
禁用表述（文档、README、代码注释里都不许出现带历史版本感的措辞）、
跨文件一致性（测试文件被 run.sh、coverage.js 与测试文档同时覆盖）、
数字一致性（文档里写的数量与数据、代码常量、运行日志里的计数一致）、
页面与推送纪律（页面交互约束、推送前两道关、不该入库的目录没有入库）。
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"

CATEGORIES = {"工具", "总览", "数据", "需求", "策略", "测试", "部署", "页面"}
NAME_RE = re.compile(r"^\[(?P<cat>[^\]]+)\] (?P<title>[^·]+)\.md$")
EMOJI_RE = re.compile("[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]")
DECO_RE = re.compile(r"[★☆●○◆◇▶▷✓✔✗✘※§¶]")
# 带历史版本感的措辞：仓库只描述现在是什么，不描述以前是什么、怎么变成现在这样
HISTORY_PHRASES = [
    "之前", "曾经", "历史", "早期", "最初", "原先", "原来", "旧版", "旧的", "旧的", "遗留", "债务",
    "已废弃", "已移除", "已删除", "已同步", "已落地", "已修正", "已修复", "已改为", "改为", "修正",
    "修复", "新增", "本次", "本轮", "改回", "退回", "回退", "迁移", "待补", "后续", "暂定", "暂不",
    "尚未", "不再", "草稿", "回归到", "重写", "清理",
]
SELF_PHRASES = ["已同步", "一条没删", "本次改动", "本篇讲了什么", "待核验", "不是用来",
                "不等于已确证", "总之", "总而言之", "归根结底", "说到底", "调研动作"]
PATH_RE = re.compile(r"(?:tools|tests|data|docs|icons)/[A-Za-z0-9_./@-]+")
INLINE_CODE_RE = re.compile(r"`([^`\n]+)`")
QUOTED_RE = re.compile(r"「[^」]*」")
COMMENT_RE = re.compile(r"(?:^\s*(?://|#|/\*|\*)\s?.*$|/\*[\s\S]*?\*/|<!--[\s\S]*?-->)", re.M)

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, bool(ok), detail))


def strip_code_and_quotes(line: str) -> str:
    """去掉行内反引号与「」里的内容，用来判断散文里的禁用符号。"""
    line = INLINE_CODE_RE.sub("", line)
    return QUOTED_RE.sub("", line)


def doc_files() -> list[Path]:
    return sorted(p for p in DOCS.glob("*.md"))


def read(p: Path) -> str:
    return p.read_text(encoding="utf-8")


def doc_by_category(category: str) -> Path | None:
    for p in doc_files():
        m = NAME_RE.match(p.name)
        if m and m.group("cat") == category:
            return p
    return None


# ---------- 一、文档写法 ----------

def audit_naming(files: list[Path]) -> None:
    for p in files:
        m = NAME_RE.match(p.name)
        ok = bool(m) and m.group("cat") in CATEGORIES
        check(f"命名规范 {p.name}", ok, "" if ok else "应为 [分类] 标题.md，分类在白名单内，标题不带日期")
    dated = [p.name for p in files if re.search(r"\d{4}-\d{2}-\d{2}", p.name)]
    check("文件名不带日期", not dated, "、".join(dated))


def audit_structure(files: list[Path]) -> None:
    for p in files:
        text = read(p)
        lines = text.split("\n")
        heads = [(i + 1, len(l) - len(l.lstrip("#")), l.strip()) for i, l in enumerate(lines)
                 if re.match(r"^#{1,6} ", l)]
        h1 = [h for h in heads if h[1] == 1]
        check(f"唯一一级标题 {p.name}", len(h1) == 1, f"一级标题 {len(h1)} 个")
        deepest = max((h[1] for h in heads), default=0)
        check(f"标题不超过四级 {p.name}", deepest <= 4, f"最深 {deepest} 级")
        levels = [h[1] for h in heads]
        skipped = [f"第 {h[0]} 行" for idx, h in enumerate(heads[1:], 1) if h[1] > levels[idx - 1] + 1]
        check(f"标题不跳级 {p.name}", not skipped, "、".join(skipped))
        check(f"开头有速览 {p.name}", bool(re.search(r"^## 速览$", text, re.M)), "")
        last_head = heads[-1][2] if heads else ""
        check(f"结尾是要点回顾 {p.name}", last_head == "## 要点回顾", f"末节为 {last_head}")


def audit_symbols(files: list[Path]) -> None:
    for p in files:
        text = read(p)
        bad: list[str] = []
        for i, line in enumerate(text.split("\n"), 1):
            if EMOJI_RE.search(line):
                bad.append(f"第 {i} 行 emoji")
            if DECO_RE.search(line):
                bad.append(f"第 {i} 行装饰符号")
            if line.startswith(">"):
                bad.append(f"第 {i} 行引用块")
            bare = strip_code_and_quotes(line)
            if "—" in bare:
                bad.append(f"第 {i} 行破折号")
            if "：" in INLINE_CODE_RE.sub("", line):
                bad.append(f"第 {i} 行全角冒号")
        check(f"禁用符号 {p.name}", not bad, "；".join(bad[:6]))


def audit_tables(files: list[Path]) -> None:
    for p in files:
        lines = read(p).split("\n")
        bad: list[str] = []
        i = 0
        while i < len(lines) - 1:
            if lines[i].startswith("|") and re.match(r"^\|[\s:|-]+\|$", lines[i + 1]):
                cols = len(lines[i].split("|"))
                j = i
                while j < len(lines) and lines[j].startswith("|"):
                    if len(lines[j].split("|")) != cols:
                        bad.append(f"第 {j + 1} 行列数 {len(lines[j].split('|'))} ≠ {cols}")
                    j += 1
                i = j
            else:
                i += 1
        check(f"表格结构 {p.name}", not bad, "；".join(bad[:6]))


def audit_paths(files: list[Path]) -> None:
    missing: list[str] = []
    for p in [*files, ROOT / "README.md"]:
        if not p.exists():
            continue
        for span in INLINE_CODE_RE.findall(read(p)):
            if any(ch in span for ch in "<>*…") or span.endswith("/"):
                continue
            for token in PATH_RE.findall(span):
                if not (ROOT / token).exists():
                    missing.append(f"{p.name} 的 {token}")
    check("反引号里的路径都存在", not missing, "；".join(missing[:8]))


def audit_phrases(files: list[Path]) -> None:
    hits: list[str] = []
    for p in files:
        text = read(p)
        for phrase in SELF_PHRASES:
            if phrase in text:
                hits.append(f"{p.name} 的「{phrase}」")
        last = [l for l in text.strip().split("\n") if l.strip()][-1]
        if any(phrase in last for phrase in ("总之", "总而言之", "归根结底", "说到底")):
            hits.append(f"{p.name} 结尾强行收束")
    check("不写自指与收束句式", not hits, "；".join(hits[:8]))


# ---------- 二、禁用表述 ----------

def audit_history_free(files: list[Path]) -> None:
    """文档、README、页面可见文字与代码注释里都不许出现带历史版本感的措辞。"""
    targets: list[tuple[str, str]] = [(p.name, read(p)) for p in files]
    readme = ROOT / "README.md"
    if readme.exists():
        targets.append(("README.md", read(readme)))

    html = read(ROOT / "index.html")
    body = re.sub(r"<script>[\s\S]*?</script>", "", html)
    body = re.sub(r"<style>[\s\S]*?</style>", "", body)
    targets.append(("index.html 可见文字", re.sub(r"<[^>]+>", " ", body)))

    # 规则本身列着这些措辞，扫描时跳过这一份脚本
    for path in [ROOT / "index.html", *sorted((ROOT / "tools").glob("*")),
                 *sorted((ROOT / "tests").glob("*"))]:
        if path.name == "audit_docs.py" or not path.is_file():
            continue
        if path.suffix not in {".py", ".js", ".sh", ".html"}:
            continue
        comments = COMMENT_RE.findall(read(path))
        targets.append((path.name + " 注释", "\n".join(comments)))

    hits: list[str] = []
    for name, text in targets:
        if not text:
            continue
        for phrase in HISTORY_PHRASES:
            if phrase in text:
                line = next((i + 1 for i, l in enumerate(text.split("\n")) if phrase in l), 0)
                hits.append(f"{name} 第 {line} 行「{phrase}」")
    check("没有历史版本感的表述", not hits, "；".join(hits[:10]))


# ---------- 三、跨文件一致性 ----------

def audit_test_coverage() -> None:
    tests = sorted(p.name for p in (ROOT / "tests").glob("*.test.js")) + \
        sorted(p.name for p in (ROOT / "tests").glob("*.test.py"))
    run_sh = read(ROOT / "tests" / "run.sh")
    not_run = [t for t in tests if t not in run_sh]
    check("run.sh 覆盖全部测试文件", not not_run, "、".join(not_run))

    cov = read(ROOT / "tests" / "coverage.js")
    listed = set(re.findall(r"'([\w.-]+\.test\.js)'", cov))
    js_tests = {t for t in tests if t.endswith(".js")}
    check("coverage.js 列出全部页面测试", listed == js_tests,
          f"缺 {sorted(js_tests - listed)}，多 {sorted(listed - js_tests)}")

    test_doc = doc_by_category("测试")
    check("测试文档存在", test_doc is not None, "")
    if test_doc:
        not_doc = [t for t in tests if t not in read(test_doc)]
        check("测试文档列出全部测试文件", not not_doc, "、".join(not_doc))

    tools_called = set(re.findall(r"tools/([\w.-]+\.py)", run_sh))
    tool_docs = "".join(read(p) for p in doc_files())
    not_tool_doc = [t for t in sorted(tools_called) if t not in tool_docs]
    check("run.sh 调用的工具脚本都有文档", not not_tool_doc, "、".join(not_tool_doc))


# ---------- 四、数字一致性 ----------

def facts() -> dict:
    catalog = json.loads((ROOT / "data" / "catalog.json").read_text(encoding="utf-8"))
    manifest = json.loads((ROOT / "data" / "manifest.json").read_text(encoding="utf-8"))
    shapes = {x["shape"] for x in catalog}
    combos = {(x["category"], x["quality"], x["shape"], x["value"]) for x in catalog}
    html = read(ROOT / "index.html")
    consts = {}
    m = re.search(r"const COLS = (\d+), ROWS = (\d+)", html)
    if m:
        consts["cols"], consts["rows"] = int(m.group(1)), int(m.group(2))
    m = re.search(r"const LOWER_COUNT_MAX = (\d+), LOWER_Z_MAX = (\d+), LOWER_MIN_FILL = (\d+)", html)
    if m:
        consts["count_max"], consts["z_max"], consts["min_fill"] = (int(m.group(1)), int(m.group(2)), int(m.group(3)))
    m = re.search(r"const LOWER_NODE_CAP = (\d+)", html)
    if m:
        consts["node_cap"] = int(m.group(1))
    script = re.search(r"<script>([\s\S]*?)</script>", html)
    consts["functions"] = len(set(re.findall(r"function\s+([A-Za-z_$][\w$]*)\s*\(", script.group(1)))) if script else 0
    return {
        "catalog": len(catalog),
        "manifest": len(manifest.get("sheets", [])),
        "category_icons": len(list((ROOT / "icons" / "category").glob("*.png"))),
        "shapes": len(shapes),
        "combos": len(combos),
        "categories": len({x["category"] for x in catalog}),
        "qualities": len({x["quality"] for x in catalog}),
        "consts": consts,
    }


def parse_run_log(path: Path) -> dict:
    text = read(path)
    counts = {}
    for name, n in re.findall(r"([\w.-]+\.test\.(?:js|py)): (\d+)(?:/\d+)? checks passed", text):
        counts[name] = int(n)
    cov = re.findall(r"function coverage: (\d+)/(\d+)", text)
    return {"counts": counts, "coverage": (int(cov[-1][0]), int(cov[-1][1])) if cov else None}


def audit_numbers(run_log: Path | None) -> None:
    f = facts()
    c = f["consts"]
    files = {p.name: read(p) for p in doc_files()}

    def expect(label: str, found: list[tuple[str, int]], actual: int) -> None:
        bad = [f"{name} 写 {n}" for name, n in found if n != actual]
        check(label, not bad, "；".join(bad) or f"实际 {actual}")

    expect("文档里的目录条数与数据一致",
           [(n, int(m)) for n, t in files.items() for m in re.findall(r"(?:全库 |共 |含 )?(\d+) 条(?:藏品|记录)", t)],
           f["catalog"])
    expect("文档里的截图张数与登记表一致",
           [(n, int(m)) for n, t in files.items() for m in re.findall(r"(\d+) 张截图", t)],
           f["manifest"])
    expect("文档里的品类图标数与实际一致",
           [(n, int(m)) for n, t in files.items() for m in re.findall(r"(\d+) 个品类图标", t)],
           f["category_icons"])
    expect("文档里的价值级种类数与数据一致",
           [(n, int(m)) for n, t in files.items()
            for m in re.findall(r"(\d+) 个价值级种类|去重后[^。]*?(\d+) 种", t) for m in [m[0] or m[1]]],
           f["combos"])
    expect("文档里的箱体格数与代码一致",
           [(n, int(m)) for n, t in files.items() for m in re.findall(r"箱体 (\d+) 列乘 (\d+) 行共 (\d+) 格", t)
            for m in [m[2]]],
           c.get("rows", 0) * c.get("cols", 0))
    expect("文档里的 Z 上限与代码一致",
           [(n, int(m)) for n, t in files.items() for m in re.findall(r"Z (?:级件数不超过|品质最多|级不超过) (\d+) 件", t)],
           c.get("z_max", -1))
    expect("文档里的总件数上限与代码一致",
           [(n, int(m)) for n, t in files.items() for m in re.findall(r"总件数(?:不超过|最多) (\d+) 件", t)],
           c.get("count_max", -1))
    expect("文档里的填满下限与代码一致",
           [(n, int(m)) for n, t in files.items() for m in re.findall(r"填满口径(?:的|至少) (\d+) 格", t)],
           c.get("min_fill", -1))
    expect("文档里的具名函数数与页面脚本一致",
           [(n, int(m)) for n, t in files.items() for m in re.findall(r"(\d+) 个具名函数", t)],
           c.get("functions", -1))

    if run_log and run_log.exists():
        log = parse_run_log(run_log)
        counts = log["counts"]
        js_total = sum(v for k, v in counts.items() if k.endswith(".js"))
        expect("文档里的页面逻辑项数与运行结果一致",
               [(n, int(m)) for n, t in files.items() for m in re.findall(r"页面逻辑 (\d+) 项", t)],
               counts.get("page.test.js", -1))
        expect("文档里的 JavaScript 检查总数与运行结果一致",
               [(n, int(m)) for n, t in files.items() for m in re.findall(r"全部 JavaScript 检查 (\d+) 项", t)],
               js_total)
        expect("文档里的数据检查项数与运行结果一致",
               [(n, int(m)) for n, t in files.items() for m in re.findall(r"数据检查 (\d+) 项", t)],
               counts.get("data.test.py", -1))
        if log["coverage"]:
            check("运行日志里的函数覆盖与页面脚本一致",
                  log["coverage"][1] == c.get("functions"),
                  f"日志 {log['coverage'][1]}，脚本 {c.get('functions')}")
    else:
        print("  [跳过] 没有运行日志，文档里的检查项数未核对")


# ---------- 五、页面与推送纪律 ----------

def audit_push_rules() -> None:
    vc = ROOT / "tools" / "visual_check.js"
    check("视觉检查脚本存在", vc.exists(), "")
    docs = "".join(read(p) for p in doc_files())
    check("文档提到视觉检查", "visual_check.js" in docs, "")
    tracked = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True).stdout.split("\n")
    bad = [t for t in tracked if t.startswith("sources/") or "__pycache__" in t or t.startswith(".workbuddy/")]
    check("不入库的目录没有入库", not bad, "、".join(bad[:6]))
    run_sh = read(ROOT / "tests" / "run.sh")
    check("回归套件包含文档审计", "audit_docs.py" in run_sh, "")


def audit_page_text() -> None:
    """页面可见文字也守同一套符号规范：只查标记里的文字，不查脚本里的字符串。"""
    html = read(ROOT / "index.html")
    body = re.sub(r"<script>[\s\S]*?</script>", "", html)
    body = re.sub(r"<style>[\s\S]*?</style>", "", body)
    text = re.sub(r"<[^>]+>", " ", body)
    bad = []
    if EMOJI_RE.search(text):
        bad.append("emoji")
    if DECO_RE.search(text):
        bad.append("装饰符号")
    check("页面可见文字没有 emoji 与装饰符号", not bad, "、".join(bad))


def audit_page_rules() -> None:
    """页面文档里写明的交互约束，逐条在 index.html 里核对。"""
    html = read(ROOT / "index.html")
    start = html.find('id="tab-catalog"')
    end = html.find("</section>", start)
    catalog = html[start:end] if start >= 0 and end > start else ""
    check("图鉴栏目没有输入框", "<input" not in catalog, "")
    edit_buttons = [t for t in re.findall(r"<button[^>]*>([^<]*)</button>", catalog)
                    if any(w in t for w in ("编辑", "删除", "导入"))]
    check("图鉴栏目没有编辑删除导入按钮", not edit_buttons, "、".join(edit_buttons))
    check("数字输入框去掉步进按钮", "inner-spin-button" in html, "")
    check("数字输入框拦截上下键", "ArrowUp" in html and "preventDefault" in html, "")
    check("没有计算按钮", ">计算<" not in html, "")
    refs = re.findall(r"""["']((?:tests|tools|sources)/[^"']*)["']""", html)
    check("页面不引用 tests、tools 与 sources", not refs, "、".join(refs[:4]))
    check("页面只读总目录与图标", "fetch('data/catalog.json')" in html, "")
    k = html.find("function solveLowerBound(")
    e = html.find("\n}\n", k)
    check("下限模型不读参考估值", k >= 0 and "reference" not in html[k:e], "")
    body = re.sub(r"<script>[\s\S]*?</script>", "", html)
    check("页面不输出上限", "上限" not in body, "")
    ignore = read(ROOT / ".gitignore")
    missing = [d for d in ("/sources/", "__pycache__/", "/.workbuddy/", "/.wrangler/") if d not in ignore]
    check("不入库的目录都在 gitignore 里", not missing, "、".join(missing))


def audit_pre_push() -> None:
    script = ROOT / "tools" / "pre_push.sh"
    check("推送前检查脚本存在", script.exists(), "")
    if script.exists():
        text = read(script)
        check("推送前检查跑两轮回归", "tests/run.sh 2" in text, "")
        check("推送前检查跑视觉检查", "visual_check.js" in text, "")
    docs = "".join(read(p) for p in doc_files())
    check("文档提到推送前检查脚本", "pre_push.sh" in docs, "")


def audit_license() -> None:
    check("许可证存在", (ROOT / "LICENSE").exists(), "")
    readme = ROOT / "README.md"
    check("README 存在", readme.exists(), "")
    if readme.exists():
        check("README 提到许可证", "LICENSE" in read(readme), "")


def main() -> int:
    args = sys.argv[1:]
    run_log = None
    if "--run-log" in args:
        run_log = Path(args[args.index("--run-log") + 1])
    files = doc_files()
    audit_naming(files)
    audit_structure(files)
    audit_symbols(files)
    audit_tables(files)
    audit_paths(files)
    audit_phrases(files)
    audit_history_free(files)
    audit_test_coverage()
    audit_numbers(run_log)
    audit_push_rules()
    audit_page_text()
    audit_page_rules()
    audit_pre_push()
    audit_license()

    bad = [r for r in results if not r[1]]
    for name, ok, detail in results:
        if not ok:
            print("  失败", name, detail)
    print(f"audit_docs.py: {len(results) - len(bad)}/{len(results)} checks passed")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())
