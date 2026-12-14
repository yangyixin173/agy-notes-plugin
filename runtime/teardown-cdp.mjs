#!/usr/bin/env node
/**
 * Live Hot-Teardown Utility for AGY One-Click Uninstaller
 * Removes ONLY agy-notes-plugin's DOM, CSS, CSS.highlights, and localStorage keys
 * without affecting agy-bookmarks, agy-capsule, or any running AGY conversations.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_PORT_FILE = path.join(
  os.homedir(),
  'Library',
  'Application Support',
  'Antigravity',
  'DevToolsActivePort'
);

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

async function teardownTarget(t) {
  if (!t || t.type !== 'page' || !t.webSocketDebuggerUrl) return false;
  if (/^DevTools\b/i.test(String(t.title || ''))) return false;
  return new Promise((resolve) => {
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch (_) {}
      resolve(false);
    }, 2500);

    ws.addEventListener('open', () => {
      const expr = `(() => {
        let res = 'NO_ACTIVE_INSTANCE';
        if (typeof window.__agyNotesTeardown === 'function') {
          res = window.__agyNotesTeardown(true);
        } else {
          document.getElementById('agy-notes-plugin-root')?.remove();
          document.getElementById('agy-notes-geometry-chat')?.remove();
          document.getElementById('agy-notes-geometry-aux')?.remove();
          document.getElementById('agy-notes-plugin-style')?.remove();
          document.getElementById('agy-notes-plugin-dyn-style')?.remove();
        }
        try {
          localStorage.removeItem('__agy_notes_cache_v1__');
          localStorage.removeItem('__agy_notes_ui_prefs_v1__');
        } catch (_) {}
        return res;
      })()`;
      ws.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression: expr, returnByValue: true },
        })
      );
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
        if (msg.id === 1) {
          clearTimeout(timer);
          try { ws.close(); } catch (_) {}
          resolve(true);
        }
      } catch (_) {}
    });

    ws.addEventListener('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

async function main() {
  const port = resolveActiveCdpPort();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1800) });
    if (!res.ok) process.exit(0);
    const targets = await res.json();
    let cleaned = 0;
    for (const t of targets) {
      const ok = await teardownTarget(t);
      if (ok) cleaned++;
    }
    console.log(`Live-cleaned ${cleaned} running Antigravity window(s).`);
  } catch (_) {}
}

main();
