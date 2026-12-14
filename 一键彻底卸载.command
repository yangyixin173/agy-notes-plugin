#!/bin/zsh
set -e

SCRIPT_DIR="${0:A:h}"
PARENT_DIR="${SCRIPT_DIR:h}"
RUNTIME_DIR="$SCRIPT_DIR/.runtime"
PID_FILE="$RUNTIME_DIR/daemon.pid"
DAEMON_SCRIPT="$SCRIPT_DIR/runtime/daemon.mjs"
TEARDOWN_SCRIPT="$SCRIPT_DIR/runtime/teardown-cdp.mjs"

ACTION_FLAG="${1:-interactive}" # interactive | --deactivate-only | --backup-and-delete | --purge-all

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
  echo ""
}

NODE_BIN="$(find_node)"

echo "🧹 1/3 正在停止 AGY 高亮笔记后台守护进程..."
if [[ -f "$PID_FILE" ]]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [[ -n "$OLD_PID" ]] && kill -0 "$OLD_PID" 2>/dev/null; then
    kill "$OLD_PID" 2>/dev/null || true
    sleep 0.2
    kill -9 "$OLD_PID" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
fi
pkill -f "$DAEMON_SCRIPT" 2>/dev/null || true

echo "🧹 2/3 正在从运行中的 Antigravity 窗口实时剥离本插件 UI、样式与本地缓存（不影响其他 AGY 插件）..."
if [[ -n "$NODE_BIN" && -f "$TEARDOWN_SCRIPT" ]]; then
  "$NODE_BIN" "$TEARDOWN_SCRIPT" 2>/dev/null || true
fi

echo "🧹 3/3 正在清理运行时临时文件..."
rm -rf "$RUNTIME_DIR"
rm -rf "/Applications/AGY-Notes.app" "$HOME/Applications/AGY-Notes.app" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/com.local.agy-notes.plist" 2>/dev/null || true

if [[ "$ACTION_FLAG" == "--deactivate-only" ]]; then
  echo "✅ 已从 Antigravity 彻底移除本插件并停止后台进程（保留了当前插件目录与笔记数据）。"
  exit 0
elif [[ "$ACTION_FLAG" == "--backup-and-delete" ]]; then
  CHOICE="保留MD笔记并删插件"
elif [[ "$ACTION_FLAG" == "--purge-all" ]]; then
  CHOICE="彻底全删不留痕迹"
else
  CHOICE="$(osascript -e 'button returned of (display dialog "已从正在运行的 Antigravity 中实时清除本插件的所有界面与缓存，后台进程已完全停止！（不会影响你原有的 agy-bookmarks 等插件）\n\n请选择文件清理方式：" buttons {"仅停用（保留文件夹）", "保留MD笔记并删插件", "彻底全删不留痕迹"} default button "保留MD笔记并删插件" with title "AGY 高亮与笔记 - 一键卸载")' 2>/dev/null || echo "仅停用（保留文件夹）")"
fi

if [[ "$CHOICE" == "保留MD笔记并删插件" ]]; then
  if [[ -f "$SCRIPT_DIR/data/AGY笔记汇总.md" ]]; then
    TS="$(date +%Y%m%d_%H%M%S)"
    BACKUP_PATH="$PARENT_DIR/AGY笔记备份_${TS}.md"
    cp "$SCRIPT_DIR/data/AGY笔记汇总.md" "$BACKUP_PATH"
    echo "📄 已将 Markdown 笔记备份至: $BACKUP_PATH"
  fi
  rm -rf "$SCRIPT_DIR"
  echo "✅ 插件文件夹已完全删除，无任何系统残留！"
  osascript -e 'display notification "AGY 高亮笔记插件已删除，Markdown 笔记已备份到上级目录" with title "AGY 高亮与笔记卸载完成"' 2>/dev/null || true
elif [[ "$CHOICE" == "彻底全删不留痕迹" ]]; then
  rm -rf "$SCRIPT_DIR"
  echo "✅ 插件文件夹与所有数据已彻底删除，零残留！"
  osascript -e 'display notification "所有插件文件与缓存已彻底清除，零残留" with title "AGY 高亮与笔记卸载完成"' 2>/dev/null || true
else
  echo "✅ 已停用并清除 AGY 内本插件的一切注入状态（保留插件目录以便日后需要时再次启用）。"
  osascript -e 'display notification "AGY 内高亮笔记插件已实时卸载，后台已停止" with title "AGY 高亮与笔记已停用"' 2>/dev/null || true
fi
