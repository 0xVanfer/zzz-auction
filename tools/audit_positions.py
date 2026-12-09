#!/usr/bin/env python3
"""审计固定位置识别：生产识别链路里禁止出现写死的箱体坐标。

识别测试用合成图像验证，网格参数由绘制参数决定，
「整体平移后检出的边界跟着移动」这条断言已经证明链路不依赖固定坐标。
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = [
    ROOT / "index.html",
    ROOT / "tools/recognize_box.py",
]
# 三张截图的箱体坐标不得出现在识别链路中
FORBIDDEN = [r"\b452\b", r"\b1223\b", r"\b220\b", r"\b870\b", r"\b64\.25\b", r"\b65\.0\b"]
# 识别模块必须存在动态网格入口
REQUIRED = {
    ROOT / "tools/recognize_box.py": ["detect_warehouse_grid", "find_peaks"],
}


def main() -> None:
    problems = []
    for path in FILES:
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        for pattern in FORBIDDEN:
            if re.search(pattern, text):
                problems.append(f"{path.relative_to(ROOT)} 含固定坐标 {pattern}")
    for path, needles in REQUIRED.items():
        text = path.read_text(encoding="utf-8")
        for needle in needles:
            if needle not in text:
                problems.append(f"{path.relative_to(ROOT)} 缺少动态检测入口 {needle}")
    if problems:
        print("FIXED POSITION FAILED")
        for p in problems:
            print(" -", p)
        raise SystemExit(1)
    print(f"position audit passed: {len(FILES)} files")


if __name__ == "__main__":
    main()
