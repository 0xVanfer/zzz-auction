#!/bin/bash
# 推送前的两道关：两轮回归与视觉检查。任何一道不过就停在这里，不推送。
# 用法：bash tools/pre_push.sh
# 本机 Chrome 沙箱初始化失败时用 CHROME_ARGS=--no-sandbox bash tools/pre_push.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1
PORT="${ZZZ_PORT:-8765}"

echo "== 第一关：两轮回归 =="
bash tests/run.sh 2 || { echo "回归没过，不要推送"; exit 1; }

echo "== 第二关：视觉检查 =="
python3 -m http.server "$PORT" >/tmp/zzz-http.log 2>&1 &
SERVER=$!
sleep 2
node tools/visual_check.js
STATUS=$?
kill "$SERVER" 2>/dev/null || true
if [ "$STATUS" -ne 0 ]; then
  echo "视觉检查没过，不要推送"
  exit 1
fi

echo "两道关都过了，可以推送"
