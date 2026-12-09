#!/bin/bash
# 一次性运行全部回归检查。用法：bash tests/run.sh [轮数，默认 1]
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ROUNDS="${1:-1}"
FAILED=0
RUN_LOG="${ZZZ_RUN_LOG:-/tmp/zzz-run.log}"
PY="${PYTHON:-python3}"

# 每次运行从空日志开始，避免上一轮残留的检查项数混进文档数字核对
: > "$RUN_LOG"

run() {
  echo "--- $1 ---" | tee -a "$RUN_LOG"
  shift
  "$@" 2>&1 | tee -a "$RUN_LOG"
  [ "${PIPESTATUS[0]}" -eq 0 ] || FAILED=$((FAILED + 1))
}

for ((round = 1; round <= ROUNDS; round++)); do
  echo "========== round $round/$ROUNDS ==========" | tee -a "$RUN_LOG"
  cd "$ROOT" || exit 1
  run "data invariants" "$PY" tests/data.test.py
  run "catalog audit" "$PY" tools/check.py
  run "quality audit" "$PY" tools/check_quality.py
  run "box recognition" "$PY" tests/recognize_box.test.py
  run "left-only template match" "$PY" tests/left_match.test.py
  run "independent lower bound" "$PY" tests/lower_milp.test.py
  run "duplicate implementation audit" "$PY" tools/audit_duplicates.py
  run "fixed position audit" "$PY" tools/audit_positions.py
  run "python tool compile" "$PY" -m py_compile tools/*.py tests/*.py
  run "page script syntax" node -e 'const fs=require("fs"),vm=require("vm");const h=fs.readFileSync("index.html","utf8");new vm.Script(h.match(/<script>([\s\S]*?)<\/script>/)[1]);console.log("page script syntax ok")'
  run "page logic" node tests/page.test.js
  run "edge branches" node tests/edge.test.js
  run "valuation lower bound" node tests/lower.test.js
  run "conflict audit" node tests/conflict.test.js
  run "catalog sweep" node tests/catalog_sweep.test.js
  run "failure branches" node tests/failure.test.js
  run "static audit" node tests/static.test.js
  run "export and zip" node tests/export.test.js
  run "function coverage" node tests/coverage.js
  run "docs audit" "$PY" tools/audit_docs.py --run-log "$RUN_LOG"
done

if [ "$FAILED" -eq 0 ]; then
  echo "ALL ROUNDS PASSED"
else
  echo "FAILED RUNS: $FAILED"
  exit 1
fi
