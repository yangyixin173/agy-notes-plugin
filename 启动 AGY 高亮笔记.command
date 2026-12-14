#!/bin/zsh
set -e

SCRIPT_DIR="${0:A:h}"
RUNTIME_DIR="$SCRIPT_DIR/.runtime"
DAEMON_SCRIPT="$SCRIPT_DIR/runtime/daemon.mjs"
PID_FILE="$RUNTIME_DIR/daemon.pid"
LOG_FILE="$RUNTIME_DIR/daemon.log"
PORT_FILE="$HOME/Library/Application Support/Antigravity/DevToolsActivePort"

MODE="${1:-interactive}" # interactive | --restart | --silent

# 1. Resolve Node >= 22 (prefer Antigravity's built-in agy-node, system node, or Codex bundled node)
find_node() {
  for candidate in \
    "$HOME/Library/Application Support/Antigravity/bin/agy-node" \
    "$(command -v node 2>/dev/null || true)" \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "/Applications/ChatGPT.app/Contents/Resources/node"; do
    if [[ -n "$candidate" && -x "$candidate" ]]; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

NODE_BIN="$(find_node || true)"
if [[ -z "$NODE_BIN" ]]; then
  osascript -e 'display alert "未找到 Node 运行环境" message "请确认 Antigravity 已正确安装。" as critical' 2>/dev/null || true
  exit 1
fi

# 2. Resolve Antigravity.app path
find_agy_app() {
  for candidate in \
    "/Applications/Antigravity.app" \
    "/Volumes/Antigravity/Antigravity.app" \
    "$HOME/Applications/Antigravity.app"; do
    if [[ -d "$candidate" ]]; then
      echo "$candidate"
      return 0
    fi
  done
  echo "Antigravity"
}

AGY_APP="$(find_agy_app)"
mkdir -p "$RUNTIME_DIR" "$SCRIPT_DIR/data"

get_active_port() {
  if [[ -n "${AGY_NOTES_CDP_PORT:-}" ]]; then
    echo "$AGY_NOTES_CDP_PORT"
    return 0
  fi
  if [[ -f "$PORT_FILE" ]]; then
    head -n 1 "$PORT_FILE" 2>/dev/null | tr -d '\r\n '
    return 0
  fi
  echo ""
}

is_cdp_ready() {
  local port
  port="$(get_active_port)"
  [[ -n "$port" ]] || return 1
  curl -sS --max-time 1 "http://127.0.0.1:${port}/json/list" >/dev/null 2>&1
}

is_agy_running() {
  pgrep -f "Antigravity\.app/Contents/MacOS/Antigravity" >/dev/null 2>&1
}

stop_existing_daemon() {
  if [[ -f "$PID_FILE" ]]; then
    local old_pid
    old_pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [[ -n "$old_pid" ]] && kill -0 "$old_pid" 2>/dev/null; then
      kill "$old_pid" 2>/dev/null || true
      sleep 0.3
    fi
    rm -f "$PID_FILE"
  fi
}

start_daemon() {
  stop_existing_daemon
  nohup "$NODE_BIN" "$DAEMON_SCRIPT" >>"$LOG_FILE" 2>&1 &
}

# Case 1: Antigravity already has active CDP port (e.g. launched via Antigravity-CDP.app)
if is_cdp_ready; then
  ACTIVE_PORT="$(get_active_port)"
  start_daemon
  if [[ "$MODE" != "--silent" ]]; then
    open -a "$AGY_APP" 2>/dev/null || true
    echo "✅ AGY 高亮与笔记插件已直接接入当前运行的 Antigravity（端口 $ACTIVE_PORT）。"
    osascript -e 'display notification "划词点颜色即可一键高亮，点击高亮文字可补充想法（⌘+Shift+L 打开抽屉）" with title "AGY 高亮与笔记已启用"' 2>/dev/null || true
  fi
  exit 0
fi

# Case 2: Antigravity is running WITHOUT CDP port
if is_agy_running; then
  if [[ "$MODE" != "--restart" ]]; then
    CHOICE="$(osascript -e 'button returned of (display dialog "检测到 Antigravity 当前未开启调试端口（建议平时通过 Antigravity-CDP 启动）。\n\n是否自动以调试端口模式重启 Antigravity 并启用「高亮与笔记」插件？" buttons {"取消", "立即重启并启用"} default button "立即重启并启用" with title "AGY 高亮与笔记")' 2>/dev/null || echo "取消")"
    if [[ "$CHOICE" != "立即重启并启用" ]]; then
      echo "已取消重启。"
      exit 0
    fi
  fi

  echo "正在平滑退出当前 Antigravity 实例..."
  osascript -e "tell application \"$AGY_APP\" to quit" 2>/dev/null || pkill -x "Antigravity" 2>/dev/null || true
  for i in {1..25}; do
    if ! is_agy_running; then
      break
    fi
    sleep 0.3
  done
fi

# Case 3: Launch Antigravity with --remote-debugging-port=0 (compatible with Antigravity-CDP.app & agy-bookmarks)
echo "正在启动带高亮笔记增强的 Antigravity..."
open -a "$AGY_APP" --args --remote-debugging-port=0
start_daemon

for i in {1..30}; do
  if is_cdp_ready; then
    break
  fi
  sleep 0.3
done

if is_cdp_ready; then
  echo "✅ 启动成功！在 AGY 对话或右侧文档中划选文字即可一键高亮（⌘+Shift+L 打开笔记面板）。"
  if [[ "$MODE" != "--silent" ]]; then
    osascript -e 'display notification "划词点颜色即可一键高亮，点击高亮文字可补充想法（⌘+Shift+L 打开抽屉）" with title "AGY 高亮与笔记已启用"' 2>/dev/null || true
  fi
else
  echo "⚠️ Antigravity 已启动，守护进程正在后台等待页面就绪..."
fi
