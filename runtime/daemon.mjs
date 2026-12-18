#!/usr/bin/env node
/**
 * Antigravity (AGY 2.0) Highlighter & Notes — Zero-Dependency Local CDP Companion Daemon
 * Automatically discovers Antigravity's dynamic `--remote-debugging-port=0` via DevToolsActivePort,
 * coexisting 100% seamlessly with Antigravity-CDP.app, agy-bookmarks, and agy-capsule.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PLUGIN_ROOT, 'data');
const RUNTIME_DIR = path.join(PLUGIN_ROOT, '.runtime');
const NOTES_JSON_PATH = path.join(DATA_DIR, 'notes.json');
const SETTINGS_JSON_PATH = path.join(DATA_DIR, 'settings.json');
const NOTES_MD_PATH = path.join(DATA_DIR, 'AGY笔记汇总.md');
const PID_PATH = path.join(RUNTIME_DIR, 'daemon.pid');
const UI_SCRIPT_PATH = path.join(__dirname, 'agy-notes-ui.js');

const DEFAULT_PORT_FILE = path.join(
  os.homedir(),
  'Library',
  'Application Support',
  'Antigravity',
  'DevToolsActivePort'
);

const LEGACY_HEX = {
  c_slate1: '#C1CBD7',
  c_slate2: '#9CA8B8',
  c_lavender: '#CCCCFF',
  c_sky: '#A8D8FF',
  c_ice: '#D5EDFF',
  yellow: '#F6E26B',
  pink: '#FC7D9F',
  green: '#5AD865',
  blue: '#52AEF7',
  purple: '#BD93F9',
};

const STYLE_LABELS = {
  full: '全覆盖',
  half: '半覆盖',
  underline: '下划线',
  text: '仅文字',
};

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}|customizations|automations|powertools)?(?:\/|$)/;

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(RUNTIME_DIR, { recursive: true });

function log(msg) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${msg}`);
}

// Single-instance check
if (fs.existsSync(PID_PATH)) {
  try {
    const oldPid = Number(fs.readFileSync(PID_PATH, 'utf8').trim());
    if (oldPid && oldPid !== process.pid) {
      process.kill(oldPid, 0);
      log(`AGY Notes daemon already running (PID ${oldPid}), exiting duplicate.`);
      process.exit(0);
    }
  } catch (_) {}
}

fs.writeFileSync(PID_PATH, String(process.pid), 'utf8');

function cleanupPid() {
  try {
    if (fs.existsSync(PID_PATH)) {
      const cur = Number(fs.readFileSync(PID_PATH, 'utf8').trim());
      if (cur === process.pid) fs.unlinkSync(PID_PATH);
    }
  } catch (_) {}
}

function resolveActiveCdpPort() {
  const envPort = Number(process.env.AGY_NOTES_CDP_PORT || 0);
  if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) {
    return envPort;
  }
  const portFile = process.env.ANTIGRAVITY_CDP_PORT_FILE || DEFAULT_PORT_FILE;
  try {
    if (fs.existsSync(portFile)) {
      const firstLine = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0]?.trim() || '';
      const parsed = Number.parseInt(firstLine, 10);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
        return parsed;
      }
    }
  } catch (_) {}
  return 9334;
}

function loadItemsFromDisk() {
  try {
    if (!fs.existsSync(NOTES_JSON_PATH)) return [];
    const raw = fs.readFileSync(NOTES_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    log(`Warning: failed to read notes.json: ${err.message}`);
    return [];
  }
}

function loadPrefsFromDisk() {
  try {
    if (!fs.existsSync(SETTINGS_JSON_PATH)) return null;
    const raw = fs.readFileSync(SETTINGS_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

let items = loadItemsFromDisk();
let savedPrefs = loadPrefsFromDisk();

function savePrefsToDisk() {
  if (!savedPrefs) return;
  try {
    const tmp = `${SETTINGS_JSON_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(savedPrefs, null, 2), 'utf8');
    fs.renameSync(tmp, SETTINGS_JSON_PATH);
  } catch (err) {
    log(`Error saving settings.json: ${err.message}`);
  }
}

function resolveHexForItem(it) {
  if (savedPrefs && Array.isArray(savedPrefs.palette)) {
    const found = savedPrefs.palette.find((c) => c && c.id === it.color);
    if (found && found.hex) return found.hex;
  }
  if (it.colorHex) return it.colorHex;
  if (LEGACY_HEX[it.color]) return LEGACY_HEX[it.color];
  return it.color || '#CCCCFF';
}

function cleanSideTitle(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^Side\s*Question\s*[:：]\s*/i, '')
    .trim();
}

function getDialogSubGroup(it) {
  const effKind = it.paneKind === 'side' || (it.paneKind === 'artifact' && it.stepIndex) ? 'side' : (it.paneKind || 'chat');
  const title = cleanSideTitle(it.sideTitle);
  if (effKind === 'side') {
    if (title) return { key: `side:title:${title}`, kind: 'side', heading: `🗨️ 侧边对话：${title}` };
    if (it.sideTabKey) {
      const shortId = String(it.sideTabKey).slice(-6);
      return { key: `side:tab:${it.sideTabKey}`, kind: 'side', heading: `🗨️ 侧边对话 (${shortId})` };
    }
    return { key: 'side:legacy', kind: 'side', heading: '🗨️ 侧边对话（未记录名称）' };
  }
  if (effKind === 'artifact') {
    if (title) return { key: `artifact:${title}`, kind: 'artifact', heading: `📄 文档：${title}` };
    return { key: 'artifact:default', kind: 'artifact', heading: '📄 右侧文档' };
  }
  return { key: 'chat', kind: 'chat', heading: '💬 主对话' };
}

function generateMarkdown(list) {
  const lines = [
    '# Antigravity (AGY) 高亮与笔记汇总',
    '',
    `> 自动同步时间：${new Date().toLocaleString('zh-CN')} · 共 ${list.length} 条记录`,
    '',
  ];
  if (!list.length) {
    lines.push('_暂无高亮或笔记记录。在 AGY 对话或右侧文档中划选文字即可一键高亮或添加批注。_', '');
    return lines.join('\n');
  }

  const grouped = new Map();
  for (const it of list) {
    const title = (it.convTitle || '未命名会话').trim();
    if (!grouped.has(title)) grouped.set(title, []);
    grouped.get(title).push(it);
  }

  for (const [convTitle, arr] of grouped.entries()) {
    lines.push(`## ${convTitle}`, '');
    const subGroups = new Map();
    for (const it of arr) {
      const g = getDialogSubGroup(it);
      if (!subGroups.has(g.key)) subGroups.set(g.key, { ...g, items: [] });
      subGroups.get(g.key).items.push(it);
    }
    const orderedSubs = Array.from(subGroups.values()).sort((a, b) => {
      if (a.kind === 'chat' && b.kind !== 'chat') return -1;
      if (b.kind === 'chat' && a.kind !== 'chat') return 1;
      const aMax = Math.max(...a.items.map((x) => x.createdAt || 0));
      const bMax = Math.max(...b.items.map((x) => x.createdAt || 0));
      return bMax - aMax;
    });

    for (const sub of orderedSubs) {
      lines.push(`### ${sub.heading} (${sub.items.length})`, '');
      for (const it of sub.items) {
        const hex = resolveHexForItem(it);
        const stLabel = STYLE_LABELS[it.style] || '高亮';
        const timeStr = it.createdAt ? new Date(it.createdAt).toLocaleString('zh-CN') : '';
        lines.push(`- **[${hex} · ${stLabel}]** ${timeStr}`);
        for (const qLine of String(it.quote || '').split('\n')) {
          lines.push(`  > ${qLine}`);
        }
        if (it.note && String(it.note).trim()) {
          lines.push(`  - 💡 **笔记**：${String(it.note).trim()}`);
        }
        lines.push('');
      }
    }
  }
  return lines.join('\n');
}

function saveItemsToDisk() {
  try {
    const tmpJson = `${NOTES_JSON_PATH}.tmp`;
    fs.writeFileSync(tmpJson, JSON.stringify(items, null, 2), 'utf8');
    fs.renameSync(tmpJson, NOTES_JSON_PATH);

    const tmpMd = `${NOTES_MD_PATH}.tmp`;
    fs.writeFileSync(tmpMd, generateMarkdown(items), 'utf8');
    fs.renameSync(tmpMd, NOTES_MD_PATH);
  } catch (err) {
    log(`Error saving notes: ${err.message}`);
  }
}

// Normalize legacy sideTitle prefixes ("Side Question: ...") and refresh grouped Markdown summary on boot
for (const it of items) {
  if (it && it.sideTitle) {
    it.sideTitle = cleanSideTitle(it.sideTitle);
  }
}
saveItemsToDisk();

const sessions = new Map();

function isAgyHubTarget(t) {
  if (!t || t.type !== 'page' || !t.webSocketDebuggerUrl) return false;
  const url = String(t.url || '');
  const title = String(t.title || '');
  if (!url || /^DevTools\b/i.test(title)) return false;
  if (url.startsWith('devtools://') || url.startsWith('chrome://') || url.startsWith('chrome-extension://')) {
    return false;
  }
  try {
    const parsed = new URL(url);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && LOOPBACK_HOSTS.has(parsed.hostname)) {
      if (HUB_PATH_RE.test(parsed.pathname)) return true;
      if (title.includes('Antigravity')) return true;
    }
    if (parsed.protocol === 'vscode-file:' || parsed.protocol === 'app:') {
      return true;
    }
  } catch (_) {}
  return false;
}

class CdpPageSession {
  constructor(target) {
    this.target = target;
    this.id = target.id;
    this.endpoint = target.webSocketDebuggerUrl;
    this.ws = null;
    this.seq = 1;
    this.pending = new Map();
    this.closed = false;
    this.scriptId = '';
  }

  async connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.target.webSocketDebuggerUrl);
      this.ws = ws;

      const timer = setTimeout(() => {
        reject(new Error('CDP WebSocket connect timeout'));
        try { ws.close(); } catch (_) {}
      }, 5000);

      ws.addEventListener('open', async () => {
        clearTimeout(timer);
        try {
          await this.initialize();
          resolve();
        } catch (err) {
          reject(err);
        }
      });

      ws.addEventListener('message', (ev) => {
        this.onMessage(typeof ev.data === 'string' ? ev.data : String(ev.data));
      });

      ws.addEventListener('close', () => {
        this.closed = true;
        for (const [, p] of this.pending) {
          p.reject(new Error('CDP socket closed'));
        }
        this.pending.clear();
        if (sessions.get(this.id) === this) {
          sessions.delete(this.id);
        }
        log(`Detached from AGY target ${this.id}`);
      });

      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        if (!this.closed) {
          reject(err?.error || new Error('CDP socket error'));
        }
      });
    });
  }

  send(method, params = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Socket not open'));
    }
    const id = this.seq++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (_) {
      return;
    }

    if (msg.id && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
      else p.resolve(msg.result);
      return;
    }

    if (msg.method === 'Runtime.bindingCalled' && msg.params?.name === '__agyNotesSend') {
      this.handleClientPayload(msg.params.payload);
    } else if (msg.method === 'Page.loadEventFired') {
      this.injectAndSync(false).catch(() => {});
    }
  }

  async initialize() {
    const uiCode = fs.readFileSync(UI_SCRIPT_PATH, 'utf8');
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Runtime.addBinding', { name: '__agyNotesSend' });
    const installed = await this.send('Page.addScriptToEvaluateOnNewDocument', { source: uiCode });
    this.scriptId = installed?.identifier || '';
    await this.injectAndSync(true);
    log(`Injected AGY Notes UI into target ${this.id} (${this.target.url})`);
  }

  async injectAndSync(forceReload = false) {
    const uiCode = fs.readFileSync(UI_SCRIPT_PATH, 'utf8');
    if (forceReload) {
      await this.send('Runtime.evaluate', {
        expression: uiCode,
        awaitPromise: false,
      });
    } else {
      const check = await this.send('Runtime.evaluate', {
        expression: 'Boolean(window.__AGY_NOTES_ACTIVE__)',
        returnByValue: true,
      });
      if (!check?.result?.value) {
        await this.send('Runtime.evaluate', {
          expression: uiCode,
          awaitPromise: false,
        });
      }
    }
    await this.pushState();
  }

  async pushState() {
    const payloadJson = JSON.stringify({ type: 'init', items, prefs: savedPrefs });
    await this.send('Runtime.evaluate', {
      expression: `typeof window.__agyNotesReceive === 'function' && window.__agyNotesReceive(${JSON.stringify(payloadJson)})`,
      awaitPromise: false,
    });
  }

  async detachCleanly() {
    try {
      if (this.scriptId) {
        await this.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.scriptId });
      }
    } catch (_) {}
    try {
      this.ws?.close();
    } catch (_) {}
  }

  handleClientPayload(rawPayload) {
    let data;
    try {
      data = JSON.parse(rawPayload);
    } catch (_) {
      return;
    }
    const { action, payload, allItems, prefs } = data || {};

    if (action === 'save_prefs' && payload && typeof payload === 'object') {
      savedPrefs = payload;
      savePrefsToDisk();
      saveItemsToDisk();
      broadcastToOthers(this.id);
      return;
    }

    if (prefs && typeof prefs === 'object' && !savedPrefs) {
      savedPrefs = prefs;
      savePrefsToDisk();
    }

    if (action === 'hello') {
      if (Array.isArray(allItems) && allItems.length > 0) {
        let changed = false;
        const map = new Map(items.map((x) => [x.id, x]));
        for (const it of allItems) {
          if (it && it.id && !map.has(it.id)) {
            map.set(it.id, it);
            changed = true;
          }
        }
        if (changed) {
          items = Array.from(map.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
          saveItemsToDisk();
        }
      }
      this.pushState().catch(() => {});
      return;
    }

    if (action === 'sync_all' && Array.isArray(allItems)) {
      items = allItems;
      if (prefs && typeof prefs === 'object') {
        savedPrefs = prefs;
        savePrefsToDisk();
      }
      saveItemsToDisk();
      broadcastToOthers(this.id);
      return;
    }

    if (action === 'upsert' && payload && payload.id) {
      const idx = items.findIndex((x) => x.id === payload.id);
      if (idx >= 0) items[idx] = payload;
      else items.push(payload);
      if (prefs && typeof prefs === 'object') {
        savedPrefs = prefs;
        savePrefsToDisk();
      }
      saveItemsToDisk();
      broadcastToOthers(this.id);
      return;
    }

    if (action === 'delete' && payload && payload.id) {
      items = items.filter((x) => x.id !== payload.id);
      saveItemsToDisk();
      broadcastToOthers(this.id);
      return;
    }

    if (action === 'export_md') {
      saveItemsToDisk();
    }
  }
}

function broadcastToOthers(excludeId) {
  for (const [id, sess] of sessions.entries()) {
    if (id === excludeId) continue;
    sess.pushState().catch(() => {});
  }
}

async function shutdownGracefully() {
  const all = [...sessions.values()];
  sessions.clear();
  await Promise.all(all.map((s) => s.detachCleanly()));
  cleanupPid();
  process.exit(0);
}

process.on('exit', cleanupPid);
process.on('SIGINT', () => {
  void shutdownGracefully();
});
process.on('SIGTERM', () => {
  void shutdownGracefully();
});

let everSawAgy = false;
let consecutiveMisses = 0;

async function pollTargets() {
  const port = resolveActiveCdpPort();
  const cdpBase = `http://127.0.0.1:${port}`;
  try {
    const res = await fetch(`${cdpBase}/json/list`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const targets = await res.json();
    everSawAgy = true;
    consecutiveMisses = 0;

    for (const t of targets) {
      if (!isAgyHubTarget(t)) continue;
      const existing = sessions.get(t.id);
      if (existing && existing.endpoint === t.webSocketDebuggerUrl) continue;
      if (existing) {
        try { existing.ws?.close(); } catch (_) {}
        sessions.delete(t.id);
      }
      const sess = new CdpPageSession(t);
      sessions.set(t.id, sess);
      sess.connect().catch((err) => {
        if (sessions.get(t.id) === sess) sessions.delete(t.id);
        log(`Failed to attach ${t.id}: ${err.message}`);
      });
    }
  } catch (_) {
    consecutiveMisses++;
    if (everSawAgy && consecutiveMisses >= 10) {
      log('AGY CDP port closed; shutting down daemon automatically.');
      cleanupPid();
      process.exit(0);
    }
    if (!everSawAgy && consecutiveMisses >= 45) {
      log('Timed out waiting for AGY CDP port; exiting.');
      cleanupPid();
      process.exit(0);
    }
  }
}

log(`AGY Notes daemon started (PID ${process.pid}), initial port=${resolveActiveCdpPort()}`);
pollTargets();
setInterval(pollTargets, 2500);
