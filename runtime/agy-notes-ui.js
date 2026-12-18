/**
 * Antigravity (AGY 2.0) Highlighter, Custom Hex Palette, 4 Styles & Timeline Notes UI Runtime
 * Zero-intrusion CDP edition. Fully isolated namespace (__agyNotes*, agy-notes-plugin-*)
 * so it coexists 100% peacefully with agy-bookmarks, agy-capsule, and agy-powertools.
 * Calling window.__agyNotesTeardown(true) removes 100% of DOM, CSS, listeners, and cache.
 */
(() => {
  'use strict';

  if (window !== window.top) return;

  // Clean hot-reload if already injected
  if (typeof window.__agyNotesTeardown === 'function') {
    try {
      window.__agyNotesTeardown(false);
    } catch (_) {}
  }

  const STORAGE_KEY = '__agy_notes_cache_v1__';
  const PREFS_KEY = '__agy_notes_ui_prefs_v1__';
  const ROOT_ID = 'agy-notes-plugin-root';
  const GEOM_CHAT_ID = 'agy-notes-geometry-chat';
  const GEOM_AUX_ID = 'agy-notes-geometry-aux';
  const STYLE_ID = 'agy-notes-plugin-style';
  const DYN_STYLE_ID = 'agy-notes-plugin-dyn-style';
  let lastStaticCssKey = '';
  let lastDynCssText = '';

  const DEFAULT_PALETTE = [
    { id: 'c_slate1', hex: '#C1CBD7', label: '#C1CBD7' },
    { id: 'c_slate2', hex: '#9CA8B8', label: '#9CA8B8' },
    { id: 'c_lavender', hex: '#CCCCFF', label: '#CCCCFF' },
    { id: 'c_sky', hex: '#A8D8FF', label: '#A8D8FF' },
    { id: 'c_ice', hex: '#D5EDFF', label: '#D5EDFF' },
    { id: 'yellow', hex: '#F6E26B', label: '#F6E26B' },
    { id: 'pink', hex: '#FC7D9F', label: '#FC7D9F' },
    { id: 'green', hex: '#5AD865', label: '#5AD865' },
    { id: 'blue', hex: '#52AEF7', label: '#52AEF7' },
    { id: 'purple', hex: '#BD93F9', label: '#BD93F9' },
  ];

  const HIGHLIGHT_STYLES = [
    { id: 'full', name: '全覆盖', desc: '高亮区域覆盖整段文字背景' },
    { id: 'half', name: '半覆盖', desc: '高亮区域覆盖文字下部约 2/3' },
    { id: 'underline', name: '下划线', desc: '高亮区域在文字下方' },
    { id: 'text', name: '仅文字', desc: '无背景高亮，仅文字变色' },
  ];

  const abortController = new AbortController();
  const signal = abortController.signal;

  // Color Helpers
  function normalizeHex(input) {
    if (!input || typeof input !== 'string') return null;
    let s = input.trim();
    if (!s.startsWith('#')) s = '#' + s;
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    if (/^#[0-9a-fA-F]{6}$/.test(s)) {
      return s.toUpperCase();
    }
    return null;
  }

  function hexToRgb(hex) {
    const clean = normalizeHex(hex) || '#F6E26B';
    const num = parseInt(clean.slice(1), 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255,
    };
  }

  function rgbaStr(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function readableTextColor(hex, dark) {
    const { r, g, b } = hexToRgb(hex);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (!dark && lum > 0.72) {
      const factor = 0.68;
      return `rgb(${Math.round(r * factor)}, ${Math.round(g * factor)}, ${Math.round(b * factor)})`;
    }
    if (dark && lum < 0.35) {
      const lift = (v) => Math.min(255, Math.round(v + (255 - v) * 0.45));
      return `rgb(${lift(r)}, ${lift(g)}, ${lift(b)})`;
    }
    return normalizeHex(hex) || '#52AEF7';
  }

  // State
  let items = loadLocalItems();
  let prefs = loadPrefs();
  let drawerOpen = false;
  let settingsModalOpen = false;
  let activeTab = 'current'; // 'current' | 'all'
  let scopeFilter = 'all'; // 'all' | 'visible' | 'chat' | 'side' | 'artifact'
  let filterColor = 'all'; // 'all' | 'noted' | colorId
  let searchQuery = '';
  let collapsedDialogGroups = new Set();
  let pendingSelection = null;
  let resolvedAnchors = new Map(); // itemId -> { item, range, paneKind }
  let lastResolvedSig = '';
  let registeredCssHighlightNames = new Set();
  let reanchorTimer = null;
  let overlayRaf = null;
  let flashTimer = null;
  let lastRouteSnapshot = '';

  function sanitizePalette(rawPalette) {
    if (!Array.isArray(rawPalette) || rawPalette.length === 0) {
      return DEFAULT_PALETTE.map((c) => ({ ...c }));
    }
    const out = [];
    for (const entry of rawPalette) {
      if (!entry) continue;
      const hex = normalizeHex(entry.hex);
      if (!hex) continue;
      out.push({
        id: String(entry.id || `c_${Math.random().toString(36).slice(2, 8)}`),
        hex,
        label: entry.label || hex,
      });
    }
    return out.length > 0 ? out : DEFAULT_PALETTE.map((c) => ({ ...c }));
  }

  function loadLocalItems() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveLocalItems() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch (_) {}
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const palette = sanitizePalette(parsed.palette);
      const defaultStyle = HIGHLIGHT_STYLES.some((s) => s.id === parsed.defaultStyle)
        ? parsed.defaultStyle
        : 'half';
      const defaultColor = palette.some((c) => c.id === parsed.defaultColor)
        ? parsed.defaultColor
        : (palette[2]?.id || palette[0].id);
      return {
        palette,
        defaultStyle,
        defaultColor,
        showMarginBadges: parsed.showMarginBadges !== false,
        pillTop: typeof parsed.pillTop === 'number' ? parsed.pillTop : 54,
        drawerSort: parsed.drawerSort === 'document' ? 'document' : 'newest',
      };
    } catch (_) {
      return {
        palette: DEFAULT_PALETTE.map((c) => ({ ...c })),
        defaultStyle: 'half',
        defaultColor: 'c_lavender',
        showMarginBadges: true,
        pillTop: 54,
        drawerSort: 'newest',
      };
    }
  }

  function savePrefs(syncDaemon = true) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
    if (syncDaemon && typeof window.__agyNotesSend === 'function') {
      try {
        window.__agyNotesSend(JSON.stringify({ action: 'save_prefs', payload: prefs }));
      } catch (_) {}
    }
  }

  function getPaletteColor(colorId, fallbackHex) {
    const found = prefs.palette.find((c) => c.id === colorId);
    if (found) return found;
    const legacy = DEFAULT_PALETTE.find((c) => c.id === colorId);
    if (legacy) return legacy;
    const norm = normalizeHex(fallbackHex) || normalizeHex(colorId) || '#CCCCFF';
    return { id: colorId || 'custom', hex: norm, label: norm };
  }

  function getItemHex(item) {
    const found = prefs.palette.find((c) => c.id === item.color);
    if (found) return found.hex;
    if (item.colorHex && normalizeHex(item.colorHex)) return normalizeHex(item.colorHex);
    const legacy = DEFAULT_PALETTE.find((c) => c.id === item.color);
    if (legacy) return legacy.hex;
    return normalizeHex(item.color) || '#F6E26B';
  }

  function getItemStyle(item) {
    if (item && HIGHLIGHT_STYLES.some((s) => s.id === item.style)) {
      return item.style;
    }
    return item && item.style ? 'half' : (item?.createdAt ? 'full' : prefs.defaultStyle);
  }

  // Sync bridge to Node CDP daemon
  function sendToDaemon(action, payload) {
    saveLocalItems();
    if (typeof window.__agyNotesSend === 'function') {
      try {
        window.__agyNotesSend(JSON.stringify({ action, payload, allItems: items, prefs }));
      } catch (_) {}
    }
  }

  // Receive authoritative state from Node CDP daemon
  window.__agyNotesReceive = function (msg) {
    try {
      const data = typeof msg === 'string' ? JSON.parse(msg) : msg;
      if (data && data.type === 'init') {
        if (data.prefs && typeof data.prefs === 'object') {
          prefs = {
            ...prefs,
            ...data.prefs,
            palette: sanitizePalette(data.prefs.palette || prefs.palette),
          };
          savePrefs(false);
          injectStyles();
        }
        if (Array.isArray(data.items)) {
          const merged = new Map();
          for (const it of items) {
            if (it && it.id) merged.set(it.id, it);
          }
          for (const it of data.items) {
            if (!it || !it.id) continue;
            const prev = merged.get(it.id);
            if (!prev || (it.updatedAt || 0) >= (prev.updatedAt || 0)) {
              merged.set(it.id, it);
            }
          }
          items = Array.from(merged.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
          saveLocalItems();
        }
        scheduleReanchor(10);
        renderDrawerIfOpen();
      } else if (data && data.type === 'toast' && data.text) {
        showToast(data.text);
      }
    } catch (_) {}
  };

  // Safe DOM builder (100% TrustedTypes-safe, never touches innerHTML)
  function h(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'className') node.className = v;
      else if (k === 'textContent') node.textContent = v;
      else if (k === 'value' && (tag === 'INPUT' || tag === 'TEXTAREA')) node.value = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
      else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, String(v));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child == null || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  // Universal theme detector for Antigravity 2.0 (checks classes, data-theme, AND body computed luminance)
  function isDarkMode() {
    const html = document.documentElement;
    const rootTheme = html.getAttribute('data-theme') || html.getAttribute('data-color-mode') || '';
    if (rootTheme === 'dark') return true;
    if (rootTheme === 'light') return false;
    if (html.classList.contains('dark') || document.body?.classList.contains('dark') || document.body?.classList.contains('vs-dark')) {
      return true;
    }
    if (html.classList.contains('light') || document.body?.classList.contains('light') || document.body?.classList.contains('vs')) {
      return false;
    }
    if (document.body) {
      try {
        const bg = window.getComputedStyle(document.body).backgroundColor || '';
        const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
        if (m) {
          const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
          return lum < 0.48;
        }
      } catch (_) {}
    }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function getAllActiveHexes() {
    const set = new Set();
    for (const c of prefs.palette) {
      const hx = normalizeHex(c.hex);
      if (hx) set.add(hx);
    }
    for (const it of items) {
      const hx = getItemHex(it);
      if (hx) set.add(hx);
    }
    return Array.from(set);
  }

  function hexKey(hex) {
    return (normalizeHex(hex) || '#F6E26B').slice(1).toLowerCase();
  }

  function injectStyles() {
    const dark = isDarkMode();
    const activeHexes = getAllActiveHexes();
    const dynamicHlCss =
      activeHexes
        .map((hex) => {
          const key = hexKey(hex);
          const bgColor = dark ? rgbaStr(hex, 0.34) : rgbaStr(hex, 0.52);
          const lineColor = dark ? rgbaStr(hex, 0.9) : rgbaStr(hex, 0.92);
          const txtColor = readableTextColor(hex, dark);
          return `
        ::highlight(agyn-full-${key}) {
          background-color: ${bgColor};
          color: inherit;
        }
        ::highlight(agyn-full-noted-${key}) {
          background-color: ${bgColor};
          color: inherit;
          text-decoration-line: underline;
          text-decoration-color: ${lineColor};
          text-decoration-style: solid;
          text-decoration-thickness: 2px;
        }
        ::highlight(agyn-text-${key}) {
          background-color: transparent;
          color: ${txtColor};
        }`;
        })
        .join('\n') +
      `
      ::highlight(agyn-hl-flash) {
        background-color: rgba(245, 158, 11, 0.45);
        text-decoration-line: underline;
        text-decoration-color: #f59e0b;
        text-decoration-style: wavy;
        text-decoration-thickness: 2px;
      }`;

    // 1. Update dynamic ::highlight() rules in-place ONLY when palette/theme actually changed
    let dynEl = document.getElementById(DYN_STYLE_ID);
    if (!dynEl) {
      dynEl = h('style', { id: DYN_STYLE_ID, textContent: dynamicHlCss });
      document.head.appendChild(dynEl);
      lastDynCssText = dynamicHlCss;
    } else if (dynamicHlCss !== lastDynCssText) {
      dynEl.textContent = dynamicHlCss;
      lastDynCssText = dynamicHlCss;
    }

    // 2. Mount static UI stylesheet ONCE (never remove/recreate so open popovers never flicker or replay animations!)
    if (lastStaticCssKey === 'mounted' && document.getElementById(STYLE_ID)) {
      return;
    }

    const css = `
      /* Clipped Geometry Layers for Half-Coverage (64%) & Crisp Underline in Main Chat + Aux Pane */
      #${GEOM_CHAT_ID}, #${GEOM_AUX_ID} {
        position: fixed;
        pointer-events: none;
        overflow: hidden;
        z-index: 2;
        mix-blend-mode: multiply;
      }
      #${GEOM_CHAT_ID}[data-agyn-dark="1"], #${GEOM_AUX_ID}[data-agyn-dark="1"] {
        mix-blend-mode: normal;
      }
      .agyn-geom-half {
        position: absolute;
        pointer-events: none;
        border-radius: 2px;
      }
      .agyn-geom-underline {
        position: absolute;
        pointer-events: none;
        border-radius: 2px;
      }

      #${ROOT_ID} {
        --cn-bg: rgba(255, 255, 255, 0.96);
        --cn-bg-solid: #ffffff;
        --cn-surface: #f4f5f7;
        --cn-surface-hover: #eaecef;
        --cn-border: rgba(15, 23, 42, 0.10);
        --cn-text: #111827;
        --cn-text-muted: #6b7280;
        --cn-shadow: 0 12px 34px rgba(15, 23, 42, 0.15), 0 2px 8px rgba(15, 23, 42, 0.06);
        --cn-accent: #1677ff;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
        font-size: 13px;
        line-height: 1.45;
        color: var(--cn-text);
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 2147483020;
      }
      #${ROOT_ID}[data-agyn-dark="1"] {
        --cn-bg: rgba(28, 28, 34, 0.96);
        --cn-bg-solid: #1e1e24;
        --cn-surface: #282830;
        --cn-surface-hover: #33333d;
        --cn-border: rgba(255, 255, 255, 0.14);
        --cn-text: #f3f4f6;
        --cn-text-muted: #9ca3af;
        --cn-shadow: 0 14px 38px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.32);
        --cn-accent: #3b82f6;
      }
      #${ROOT_ID} * {
        box-sizing: border-box;
      }

      .agyn-trigger-pill {
        position: fixed;
        right: 18px;
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 11px;
        border-radius: 999px;
        background: var(--cn-bg);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        border: 1px solid var(--cn-border);
        box-shadow: 0 3px 12px rgba(0, 0, 0, 0.12);
        color: var(--cn-text);
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        user-select: none;
        transition: background 0.15s ease, box-shadow 0.15s ease;
      }
      .agyn-trigger-pill:hover {
        background: var(--cn-surface-hover);
        box-shadow: 0 5px 16px rgba(0, 0, 0, 0.18);
      }
      .agyn-trigger-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--cn-accent);
        color: #fff;
        font-size: 11px;
        font-weight: 600;
      }
      .agyn-trigger-badge[data-zero="1"] {
        background: var(--cn-surface);
        color: var(--cn-text-muted);
      }

      /* Right-edge Timeline Marker Rail */
      .agyn-timeline-rail {
        position: fixed;
        right: 4px;
        top: 94px;
        bottom: 125px;
        width: 12px;
        pointer-events: none;
        z-index: 2147483021;
      }
      .agyn-rail-marker {
        position: absolute;
        right: 1px;
        width: 9px;
        height: 9px;
        border-radius: 999px;
        transform: translateY(-50%);
        pointer-events: auto;
        cursor: pointer;
        border: 1.5px solid rgba(0, 0, 0, 0.22);
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18);
        transition: transform 0.14s ease;
      }
      #${ROOT_ID}[data-agyn-dark="1"] .agyn-rail-marker {
        border-color: rgba(255, 255, 255, 0.45);
      }
      .agyn-rail-marker[data-noted="1"] {
        width: 11px;
        height: 11px;
        border-radius: 4px;
      }
      .agyn-rail-marker:hover {
        transform: translateY(-50%) scale(1.45);
        z-index: 5;
      }

      .agyn-rail-tooltip {
        position: fixed;
        right: 22px;
        max-width: 260px;
        padding: 8px 10px;
        border-radius: 10px;
        background: var(--cn-bg);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border: 1px solid var(--cn-border);
        box-shadow: var(--cn-shadow);
        pointer-events: none;
        font-size: 12px;
        z-index: 2147483030;
      }
      .agyn-rail-tooltip-quote {
        color: var(--cn-text-muted);
        font-size: 11.5px;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .agyn-rail-tooltip-note {
        margin-top: 4px;
        font-weight: 500;
        color: var(--cn-text);
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .agyn-margin-layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
      }
      .agyn-margin-chip {
        position: fixed;
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        max-width: 175px;
        height: 22px;
        padding: 0 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 500;
        border: 1px solid var(--cn-border);
        background: var(--cn-bg);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.10);
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        transition: transform 0.12s ease;
      }
      .agyn-margin-chip:hover {
        transform: translateY(-1px) scale(1.03);
        z-index: 10;
      }

      @keyframes agynFadeIn {
        from { opacity: 0; transform: translateY(4px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }

      /* Compact Selection Status Bar (Colors + 4 Highlight Styles + Note/Settings) */
      .agyn-selection-bar {
        position: fixed;
        pointer-events: auto;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        border-radius: 999px;
        background: var(--cn-bg);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        border: 1px solid var(--cn-border);
        box-shadow: var(--cn-shadow);
        z-index: 2147483035;
        user-select: none;
        animation: agynFadeIn 0.12s ease-out;
        max-width: calc(100vw - 24px);
      }
      .agyn-selection-swatches {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 2px 1px;
      }
      .agyn-bar-styles {
        display: inline-flex;
        align-items: center;
        gap: 3px;
      }
      .agyn-bar-style-btn {
        height: 24px;
        min-width: 26px;
        padding: 0 5px;
        border-radius: 7px;
        border: 1.5px solid transparent;
        background: var(--cn-surface);
        color: var(--cn-text);
        font-size: 11.5px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background 0.12s ease, border-color 0.12s ease;
      }
      .agyn-bar-style-btn:hover {
        background: var(--cn-surface-hover);
      }
      .agyn-bar-style-btn[data-active="1"] {
        border-color: var(--cn-text);
        background: var(--cn-bg-solid);
      }
      .agyn-bar-style-glyph {
        line-height: 1.25;
        padding: 0 3px;
      }
      .agyn-swatch-circle {
        width: 22px;
        height: 22px;
        border-radius: 999px;
        border: none;
        cursor: pointer;
        padding: 0;
        flex-shrink: 0;
        box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12);
        transition: transform 0.12s ease, box-shadow 0.12s ease;
      }
      .agyn-swatch-circle:hover {
        transform: scale(1.14);
      }
      .agyn-swatch-circle[data-active="1"] {
        box-shadow: 0 0 0 2px var(--cn-bg-solid), 0 0 0 4px var(--cn-text);
        transform: scale(1.06);
      }
      .agyn-sep {
        width: 1px;
        height: 16px;
        background: var(--cn-border);
        margin: 0 2px;
      }
      .agyn-bar-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        border: none;
        background: transparent;
        color: var(--cn-text);
        font-size: 12px;
        font-weight: 500;
        padding: 3px 7px;
        border-radius: 999px;
        cursor: pointer;
        white-space: nowrap;
      }
      .agyn-bar-btn:hover {
        background: var(--cn-surface-hover);
      }

      /* Inline Highlight Inspector Card (Opens on clicking existing highlight or ✍️ 笔记) */
      .agyn-popover-card {
        position: fixed;
        pointer-events: auto;
        width: 326px;
        padding: 14px;
        border-radius: 18px;
        background: var(--cn-bg-solid);
        border: 1px solid var(--cn-border);
        box-shadow: var(--cn-shadow);
        z-index: 2147483040;
        animation: agynFadeIn 0.13s ease-out;
      }
      .agyn-card-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
      }
      .agyn-swatch-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: center;
        flex: 1;
      }
      .agyn-card-swatch {
        width: 24px;
        height: 24px;
        border-radius: 999px;
        border: none;
        cursor: pointer;
        padding: 0;
        box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.10);
        transition: transform 0.12s ease, box-shadow 0.12s ease;
      }
      .agyn-card-swatch:hover {
        transform: scale(1.12);
      }
      .agyn-card-swatch[data-active="1"] {
        box-shadow: 0 0 0 2.5px var(--cn-bg-solid), 0 0 0 4.5px var(--cn-text);
      }
      .agyn-card-swatch-add {
        width: 24px;
        height: 24px;
        border-radius: 999px;
        border: 1px dashed var(--cn-text-muted);
        background: transparent;
        color: var(--cn-text-muted);
        font-size: 14px;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
      }
      .agyn-card-swatch-add:hover {
        border-color: var(--cn-text);
        color: var(--cn-text);
        background: var(--cn-surface);
      }
      .agyn-gear-btn {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: none;
        background: transparent;
        color: var(--cn-text-muted);
        font-size: 16px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
      }
      .agyn-gear-btn:hover {
        background: var(--cn-surface);
        color: var(--cn-text);
      }
      .agyn-quick-hex-row {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-top: 10px;
        padding: 6px 8px;
        border-radius: 10px;
        background: var(--cn-surface);
      }
      .agyn-quick-hex-input {
        flex: 1;
        border: 1px solid var(--cn-border);
        background: var(--cn-bg-solid);
        color: var(--cn-text);
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
        padding: 4px 8px;
        border-radius: 6px;
        outline: none;
      }
      .agyn-quick-hex-input:focus {
        border-color: var(--cn-accent);
      }
      .agyn-card-divider {
        height: 1px;
        background: var(--cn-border);
        margin: 12px 0;
      }
      .agyn-style-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
      }
      .agyn-style-tile {
        height: 44px;
        border-radius: 11px;
        border: 1.5px solid transparent;
        background: var(--cn-surface);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: background 0.12s ease, border-color 0.12s ease;
      }
      .agyn-style-tile:hover {
        background: var(--cn-surface-hover);
      }
      .agyn-style-tile[data-active="1"] {
        border-color: var(--cn-text);
        background: var(--cn-bg-solid);
      }
      .agyn-aabb-label {
        position: relative;
        font-size: 13.5px;
        font-weight: 600;
        color: var(--cn-text);
        padding: 1px 6px;
        z-index: 1;
        line-height: 1.3;
      }
      .agyn-thought-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .agyn-thought-input {
        flex: 1;
        height: 36px;
        padding: 0 12px;
        border-radius: 10px;
        border: 1px solid transparent;
        background: var(--cn-surface);
        color: var(--cn-text);
        font-family: inherit;
        font-size: 13px;
        outline: none;
      }
      .agyn-thought-input:focus {
        background: var(--cn-bg-solid);
        border-color: var(--cn-accent);
      }
      .agyn-check-btn {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        border: none;
        background: var(--cn-accent);
        color: #ffffff;
        font-size: 15px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: opacity 0.12s ease, transform 0.1s ease;
      }
      .agyn-check-btn:hover {
        opacity: 0.92;
      }
      .agyn-check-btn:active {
        transform: scale(0.96);
      }
      .agyn-card-subactions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 8px;
        font-size: 11.5px;
      }

      /* Full Settings Modal ("文本高亮设置") */
      .agyn-modal-backdrop {
        position: fixed;
        inset: 0;
        pointer-events: auto;
        background: rgba(0, 0, 0, 0.36);
        backdrop-filter: blur(3px);
        -webkit-backdrop-filter: blur(3px);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 2147483045;
        animation: agynFadeIn 0.14s ease-out;
      }
      .agyn-modal {
        width: 520px;
        max-width: calc(100vw - 32px);
        max-height: calc(100vh - 64px);
        border-radius: 18px;
        background: var(--cn-bg-solid);
        border: 1px solid var(--cn-border);
        box-shadow: var(--cn-shadow);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .agyn-modal-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 15px 20px;
        border-bottom: 1px solid var(--cn-border);
      }
      .agyn-modal-title {
        font-size: 16px;
        font-weight: 600;
      }
      .agyn-modal-body {
        flex: 1;
        overflow-y: auto;
        padding: 16px 20px 20px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .agyn-settings-section {
        border: 1px solid var(--cn-border);
        border-radius: 14px;
        padding: 14px 16px;
        background: var(--cn-bg-solid);
      }
      .agyn-section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 10px;
      }
      .agyn-section-title {
        font-size: 13.5px;
        font-weight: 600;
      }
      .agyn-style-option-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 10px;
        border-radius: 10px;
        cursor: pointer;
        transition: background 0.12s ease;
      }
      .agyn-style-option-row:hover,
      .agyn-style-option-row[data-active="1"] {
        background: var(--cn-surface);
      }
      .agyn-style-option-left {
        display: flex;
        align-items: center;
        gap: 14px;
      }
      .agyn-style-preview-box {
        width: 54px;
        height: 30px;
        border-radius: 7px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--cn-bg-solid);
        border: 1px solid var(--cn-border);
      }
      .agyn-palette-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .agyn-palette-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 6px 10px;
        border-radius: 10px;
        transition: background 0.12s ease;
      }
      .agyn-palette-row:hover,
      .agyn-palette-row:focus-within {
        background: var(--cn-surface);
      }
      .agyn-color-square-wrap {
        position: relative;
        width: 26px;
        height: 26px;
        border-radius: 7px;
        overflow: hidden;
        flex-shrink: 0;
        box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.14);
        cursor: pointer;
      }
      .agyn-native-color-picker {
        position: absolute;
        inset: -6px;
        width: 38px;
        height: 38px;
        opacity: 0;
        cursor: pointer;
        border: none;
        padding: 0;
      }
      .agyn-hex-text-input {
        flex: 1;
        border: 1px solid transparent;
        background: transparent;
        color: var(--cn-text);
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 13px;
        font-weight: 500;
        padding: 5px 8px;
        border-radius: 7px;
        outline: none;
      }
      .agyn-hex-text-input:focus {
        background: var(--cn-bg-solid);
        border-color: var(--cn-accent);
      }
      .agyn-hex-text-input[data-invalid="1"] {
        border-color: #ef4444;
        color: #ef4444;
      }
      .agyn-row-actions {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .agyn-row-icon-btn {
        width: 24px;
        height: 24px;
        border-radius: 6px;
        border: none;
        background: transparent;
        color: var(--cn-text-muted);
        font-size: 13px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .agyn-row-icon-btn:hover {
        background: var(--cn-surface-hover);
        color: var(--cn-text);
      }
      .agyn-small-outline-btn {
        border: 1px solid var(--cn-border);
        background: var(--cn-bg-solid);
        color: var(--cn-text);
        font-size: 12px;
        font-weight: 500;
        padding: 4px 10px;
        border-radius: 8px;
        cursor: pointer;
      }
      .agyn-small-outline-btn:hover {
        background: var(--cn-surface);
      }

      /* Right Slide-Over Notes & Timeline Drawer */
      .agyn-drawer {
        position: fixed;
        top: 46px;
        right: 12px;
        bottom: 14px;
        width: 360px;
        max-width: calc(100vw - 24px);
        pointer-events: auto;
        display: flex;
        flex-direction: column;
        border-radius: 16px;
        background: var(--cn-bg);
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        border: 1px solid var(--cn-border);
        box-shadow: var(--cn-shadow);
        z-index: 2147483028;
        overflow: hidden;
        animation: agynFadeIn 0.15s ease-out;
      }
      .agyn-drawer-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px 10px;
        border-bottom: 1px solid var(--cn-border);
      }
      .agyn-drawer-title {
        font-size: 13.5px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .agyn-drawer-header-actions {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .agyn-icon-btn {
        border: none;
        background: transparent;
        color: var(--cn-text-muted);
        padding: 4px 7px;
        border-radius: 7px;
        font-size: 11.5px;
        cursor: pointer;
      }
      .agyn-icon-btn:hover {
        background: var(--cn-surface-hover);
        color: var(--cn-text);
      }
      .agyn-tabs {
        display: flex;
        padding: 8px 12px 0;
        gap: 6px;
      }
      .agyn-tab {
        flex: 1;
        text-align: center;
        padding: 6px 8px;
        border-radius: 8px;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        border: 1px solid transparent;
        background: transparent;
        color: var(--cn-text-muted);
      }
      .agyn-tab[data-active="1"] {
        background: var(--cn-surface);
        border-color: var(--cn-border);
        color: var(--cn-text);
        font-weight: 600;
      }
      .agyn-filters {
        padding: 8px 12px;
        display: flex;
        flex-direction: column;
        gap: 7px;
        border-bottom: 1px solid var(--cn-border);
      }
      .agyn-search-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .agyn-search-input {
        flex: 1;
        min-width: 0;
        padding: 6px 10px;
        border-radius: 8px;
        border: 1px solid var(--cn-border);
        background: var(--cn-bg-solid);
        color: var(--cn-text);
        font-size: 12px;
        outline: none;
      }
      .agyn-search-input:focus {
        border-color: var(--cn-accent);
      }
      .agyn-sort-btn {
        flex-shrink: 0;
        border: 1px solid var(--cn-border);
        background: var(--cn-bg-solid);
        color: var(--cn-text);
        font-size: 11px;
        font-weight: 500;
        padding: 5px 8px;
        border-radius: 8px;
        cursor: pointer;
        white-space: nowrap;
      }
      .agyn-sort-btn:hover {
        background: var(--cn-surface-hover);
      }
      .agyn-scope-pills {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
      }
      .agyn-scope-chip {
        border: 1px solid var(--cn-border);
        background: var(--cn-surface);
        color: var(--cn-text-muted);
        font-size: 11px;
        padding: 2px 7px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
      }
      .agyn-scope-chip:hover {
        background: var(--cn-surface-hover);
        color: var(--cn-text);
      }
      .agyn-scope-chip[data-active="1"] {
        background: var(--cn-text);
        border-color: var(--cn-text);
        color: var(--cn-bg-solid);
        font-weight: 600;
      }
      .agyn-filter-pills {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
      }
      .agyn-filter-chip {
        border: 1px solid var(--cn-border);
        background: transparent;
        color: var(--cn-text-muted);
        font-size: 11px;
        padding: 2px 8px;
        border-radius: 999px;
        cursor: pointer;
      }
      .agyn-filter-chip[data-active="1"] {
        background: var(--cn-accent);
        border-color: var(--cn-accent);
        color: #fff;
      }
      .agyn-drawer-list {
        flex: 1;
        overflow-y: auto;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      .agyn-list-divider {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 6px 0 2px;
        font-size: 11px;
        color: var(--cn-text-muted);
        user-select: none;
      }
      .agyn-list-divider::before,
      .agyn-list-divider::after {
        content: "";
        flex: 1;
        height: 1px;
        background: var(--cn-border);
      }
      .agyn-dialog-group {
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .agyn-dialog-group + .agyn-dialog-group {
        margin-top: 4px;
      }
      .agyn-dialog-group-head {
        width: 100%;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 10px;
        border-radius: 9px;
        border: 1px solid var(--cn-border);
        background: var(--cn-bg-solid);
        color: var(--cn-text);
        font-size: 12px;
        font-weight: 600;
        text-align: left;
        cursor: pointer;
        transition: background 0.12s ease;
      }
      .agyn-dialog-group-head:hover {
        background: var(--cn-surface-hover);
      }
      .agyn-dialog-group[data-unloaded="1"] .agyn-dialog-group-head {
        opacity: 0.78;
        border-style: dashed;
      }
      .agyn-dialog-group-title-wrap {
        display: flex;
        align-items: flex-start;
        gap: 5px;
        min-width: 0;
        flex: 1;
        line-height: 1.38;
        word-break: break-word;
      }
      .agyn-dialog-caret {
        font-size: 10px;
        color: var(--cn-text-muted);
        margin-top: 2px;
        flex-shrink: 0;
      }
      .agyn-dialog-group-badges {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
        margin-top: 1px;
      }
      .agyn-dialog-count {
        font-size: 10.5px;
        font-weight: 600;
        padding: 1px 6px;
        border-radius: 999px;
        background: var(--cn-surface);
        color: var(--cn-text-muted);
      }
      .agyn-dialog-group-body {
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding-left: 6px;
        border-left: 2px solid var(--cn-border);
        margin-left: 5px;
      }
      .agyn-empty {
        text-align: center;
        padding: 36px 16px;
        color: var(--cn-text-muted);
        font-size: 12.5px;
        line-height: 1.6;
        white-space: pre-line;
      }
      .agyn-item-card {
        padding: 10px 11px;
        border-radius: 11px;
        background: var(--cn-surface);
        border: 1px solid var(--cn-border);
        cursor: pointer;
        transition: background 0.12s ease, opacity 0.12s ease;
      }
      .agyn-item-card:hover {
        background: var(--cn-surface-hover);
      }
      .agyn-item-card[data-unloaded="1"] {
        opacity: 0.62;
        border-style: dashed;
      }
      .agyn-item-card[data-unloaded="1"]:hover {
        opacity: 0.92;
      }
      .agyn-item-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11px;
        color: var(--cn-text-muted);
        margin-bottom: 5px;
        gap: 6px;
      }
      .agyn-item-conv {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 228px;
      }
      .agyn-item-dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        flex-shrink: 0;
        box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.15);
      }
      .agyn-item-meta-right {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .agyn-unloaded-pill {
        font-size: 10px;
        padding: 1px 5px;
        border-radius: 5px;
        background: var(--cn-bg-solid);
        border: 1px solid var(--cn-border);
        color: var(--cn-text-muted);
      }
      .agyn-item-quote {
        font-size: 12px;
        color: var(--cn-text);
        padding-left: 8px;
        border-left: 3px solid #CCCCFF;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
        word-break: break-word;
      }
      .agyn-item-note {
        margin-top: 6px;
        padding: 6px 8px;
        border-radius: 7px;
        background: var(--cn-bg-solid);
        border: 1px solid var(--cn-border);
        font-size: 12px;
        color: var(--cn-text);
        white-space: pre-wrap;
        word-break: break-word;
      }
      .agyn-item-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 4px;
        margin-top: 6px;
      }
      .agyn-drawer-footer {
        padding: 7px 12px;
        border-top: 1px solid var(--cn-border);
        font-size: 11px;
        color: var(--cn-text-muted);
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .agyn-toast {
        position: fixed;
        bottom: 24px;
        right: 24px;
        padding: 8px 14px;
        border-radius: 10px;
        background: var(--cn-bg);
        backdrop-filter: blur(14px);
        border: 1px solid var(--cn-border);
        box-shadow: var(--cn-shadow);
        color: var(--cn-text);
        font-size: 12.5px;
        font-weight: 500;
        z-index: 2147483055;
        animation: agynFadeIn 0.14s ease-out;
      }
    `;

    let styleEl = document.getElementById(STYLE_ID);
    if (!styleEl) {
      styleEl = h('style', { id: STYLE_ID, textContent: css });
      document.head.appendChild(styleEl);
    } else {
      styleEl.textContent = css;
    }
    lastStaticCssKey = 'mounted';
  }

  function buildAaBbPreview(styleId, hex, text = 'AaBb', extraClass = 'agyn-aabb-label') {
    const dark = isDarkMode();
    const wrap = h('span', { className: extraClass }, [text]);
    if (styleId === 'full') {
      wrap.style.backgroundColor = rgbaStr(hex, dark ? 0.42 : 0.65);
      wrap.style.borderRadius = '4px';
    } else if (styleId === 'half') {
      const barBg = rgbaStr(hex, dark ? 0.55 : 0.88);
      // ~64% height coverage (between 3/5 and 2/3)
      wrap.style.backgroundImage = `linear-gradient(to bottom, transparent 36%, ${barBg} 36%)`;
      wrap.style.borderRadius = '2px';
    } else if (styleId === 'underline') {
      wrap.style.borderBottom = `2.5px solid ${hex}`;
      wrap.style.paddingBottom = '1px';
    } else if (styleId === 'text') {
      wrap.style.color = readableTextColor(hex, dark);
    }
    return wrap;
  }

  // Prevent AGY global shortcuts from hijacking typing inside our inputs
  function isolateInputKeys(inputEl) {
    for (const evName of ['keydown', 'keypress', 'keyup']) {
      inputEl.addEventListener(evName, (e) => {
        e.stopPropagation();
      });
    }
  }

  // Root UI layers
  let rootEl = null;
  let geomChatEl = null;
  let geomAuxEl = null;
  let triggerPillEl = null;
  let triggerCountEl = null;
  let railEl = null;
  let railTooltipEl = null;
  let marginLayerEl = null;
  let selectionBarEl = null;
  let popoverEl = null;
  let drawerEl = null;
  let modalBackdropEl = null;
  let toastEl = null;

  function ensureRoot() {
    const darkAttr = isDarkMode() ? '1' : '0';

    if (!geomChatEl || !geomChatEl.isConnected) {
      document.getElementById(GEOM_CHAT_ID)?.remove();
      geomChatEl = h('div', { id: GEOM_CHAT_ID, 'data-agyn-dark': darkAttr, 'data-agy-notes-ui': '1' });
      document.body.appendChild(geomChatEl);
    } else {
      geomChatEl.setAttribute('data-agyn-dark', darkAttr);
    }

    if (!geomAuxEl || !geomAuxEl.isConnected) {
      document.getElementById(GEOM_AUX_ID)?.remove();
      geomAuxEl = h('div', { id: GEOM_AUX_ID, 'data-agyn-dark': darkAttr, 'data-agy-notes-ui': '1' });
      document.body.appendChild(geomAuxEl);
    } else {
      geomAuxEl.setAttribute('data-agyn-dark', darkAttr);
    }

    if (rootEl && rootEl.isConnected) {
      rootEl.setAttribute('data-agyn-dark', darkAttr);
      return;
    }
    document.getElementById(ROOT_ID)?.remove();

    rootEl = h('div', {
      id: ROOT_ID,
      'data-agyn-dark': darkAttr,
      'data-agy-notes-ui': '1',
    });

    marginLayerEl = h('div', { className: 'agyn-margin-layer' });
    railEl = h('div', { className: 'agyn-timeline-rail' });

    triggerCountEl = h('span', { className: 'agyn-trigger-badge', 'data-zero': '1', textContent: '0' });
    triggerPillEl = h(
      'button',
      {
        className: 'agyn-trigger-pill',
        title: '打开/关闭 AGY 高亮与笔记时间轴 (⌘+Shift+L，按住可上下拖动)',
        style: { top: `${prefs.pillTop}px` },
      },
      [h('span', { textContent: '📒 笔记' }), triggerCountEl]
    );

    setupPillDragAndClick(triggerPillEl);

    rootEl.appendChild(marginLayerEl);
    rootEl.appendChild(railEl);
    rootEl.appendChild(triggerPillEl);
    document.body.appendChild(rootEl);
  }

  function setupPillDragAndClick(pill) {
    let dragging = false;
    let moved = false;
    let startY = 0;
    let startTop = 0;

    pill.addEventListener(
      'mousedown',
      (e) => {
        if (e.button !== 0) return;
        dragging = true;
        moved = false;
        startY = e.clientY;
        startTop = prefs.pillTop;
      },
      { signal }
    );

    window.addEventListener(
      'mousemove',
      (e) => {
        if (!dragging) return;
        const dy = e.clientY - startY;
        if (Math.abs(dy) > 4) moved = true;
        if (moved) {
          const nextTop = Math.max(38, Math.min(window.innerHeight - 50, startTop + dy));
          prefs.pillTop = nextTop;
          pill.style.top = `${nextTop}px`;
        }
      },
      { signal }
    );

    window.addEventListener(
      'mouseup',
      () => {
        if (!dragging) return;
        dragging = false;
        if (moved) savePrefs();
        else toggleDrawer();
      },
      { signal }
    );
  }

  function showToast(text) {
    ensureRoot();
    if (toastEl) toastEl.remove();
    toastEl = h('div', { className: 'agyn-toast', textContent: text });
    rootEl.appendChild(toastEl);
    setTimeout(() => {
      if (toastEl) {
        toastEl.remove();
        toastEl = null;
      }
    }, 2200);
  }

  // =========================================================================
  // Antigravity 2.0 Dual-Pane (Main Chat + Right Aux Artifact Pane) Detection
  // =========================================================================
  function isForeignPluginUi(el) {
    if (!el || typeof el.closest !== 'function') return false;
    return Boolean(
      el.closest(
        `#${ROOT_ID}, #${GEOM_CHAT_ID}, #${GEOM_AUX_ID}, [data-agy-bm-root], [data-agy-bm-btn], [data-agy-bm-inline-actions], [data-agy-powertools-root]`
      )
    );
  }

  function getSidePaneContainer() {
    const split = document.querySelector('[data-testid="aux-pane-split"]');
    if (split && split.children && split.children.length >= 3) {
      return split.children[2] || null;
    }
    return document.querySelector(
      '[data-testid="side-question-tab-content"], [data-testid="side-question-tab-conversation"], [data-testid="artifact-view"]'
    );
  }

  function getSidePaneScrollRoot() {
    const side = getSidePaneContainer();
    if (!side) return null;

    // 1. Prefer AGY Side Question (侧边对话) or Aux autoscroll viewport directly (even before content overflows)
    const sqViewport = side.querySelector(
      '[data-testid="side-question-tab-content"] [data-testid="autoscroll-viewport"], [data-testid="side-question-tab-conversation"] [data-testid="autoscroll-viewport"], [data-testid="autoscroll-viewport"]'
    );
    if (sqViewport && sqViewport.clientHeight > 80) {
      return sqViewport;
    }

    // 2. Artifact document pane
    const artView = side.querySelector('[data-testid="artifact-view"], [data-testid="commentable-content"]');
    const start = artView || side;
    let cur = start;
    while (cur && cur !== document.body) {
      const st = window.getComputedStyle(cur);
      if (/(auto|scroll)/.test(st.overflowY) && cur.clientHeight > 80) return cur;
      cur = cur.parentElement;
    }
    for (const div of side.querySelectorAll('div')) {
      if (div.clientHeight > 80) {
        const st = window.getComputedStyle(div);
        if (/(auto|scroll)/.test(st.overflowY)) return div;
      }
    }
    return side;
  }

  function getChatScrollRoot() {
    const side = getSidePaneContainer();

    // 1. Prefer main conversation-view autoscroll-viewport (strictly outside right side-question / artifact pane)
    const convViewports = document.querySelectorAll(
      '[data-testid="conversation-view"] [data-testid="autoscroll-viewport"], [data-testid="autoscroll-viewport"]'
    );
    for (const vp of convViewports) {
      if (side && side.contains(vp)) continue;
      if (vp.closest('[data-testid="side-question-tab-content"], [data-testid="side-question-tab-conversation"]')) {
        continue;
      }
      if (vp.clientHeight > 120) return vp;
    }

    // 2. Fallback: walk up from a main-chat turn node (excluding side pane)
    const msgNodes = document.querySelectorAll(
      '[data-testid="agent-response"], [data-testid="user-input-step"], [data-turn-content]'
    );
    for (const msgNode of msgNodes) {
      if (side && side.contains(msgNode)) continue;
      if (msgNode.closest('[data-testid="side-question-tab-content"], [data-testid="side-question-tab-conversation"]')) {
        continue;
      }
      let cur = msgNode.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const st = window.getComputedStyle(cur);
        if (/(auto|scroll)/.test(st.overflowY) && cur.clientHeight > 160) {
          return cur;
        }
        cur = cur.parentElement;
      }
    }

    const convView = document.querySelector('[data-testid="conversation-view"]');
    if (convView && (!side || !side.contains(convView))) return convView;

    const main = document.querySelector('main');
    if (main) return main;
    let best = document.body;
    let bestArea = 0;
    for (const div of document.querySelectorAll('div')) {
      if (isForeignPluginUi(div)) continue;
      if (side && side.contains(div)) continue;
      const r = div.getBoundingClientRect();
      if (r.width < 280 || r.height < 200) continue;
      const st = window.getComputedStyle(div);
      if (/(auto|scroll)/.test(st.overflowY)) {
        const area = r.width * r.height;
        if (area > bestArea) {
          bestArea = area;
          best = div;
        }
      }
    }
    return best;
  }

  function getActiveConversationContext() {
    const pathname = location.pathname || '/';
    const match = /^\/c\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,127})/.exec(pathname);
    const conversationId = match ? match[1] : '';

    let convTitle = (document.title || '').replace(/\s*[-|–—]\s*Antigravity\s*$/i, '').trim();
    if (!convTitle || /^antigravity$/i.test(convTitle)) {
      convTitle = '';
    }

    if (!convTitle && conversationId) {
      for (const link of document.querySelectorAll('a[href*="/c/"]')) {
        const href = link.getAttribute('href') || '';
        if (href.includes(`/c/${conversationId}`)) {
          const txt = (link.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt) {
            convTitle = txt;
            break;
          }
        }
      }
    }

    const displayTitle = convTitle || conversationId || '当前会话';
    const convKey = conversationId ? `cid:${conversationId}` : `route:${pathname}|${displayTitle}`;
    return {
      convKey,
      conversationId,
      routeKey: pathname,
      convTitle: displayTitle,
    };
  }

  function itemMatchesCurrentConversation(item, ctx) {
    if (!item) return false;
    if (ctx.conversationId && item.conversationId) {
      return item.conversationId === ctx.conversationId;
    }
    if (item.convKey === ctx.convKey) return true;
    if (!ctx.conversationId && ctx.convTitle && ctx.convTitle !== '当前会话') {
      return item.convTitle === ctx.convTitle;
    }
    return false;
  }

  // Text map & DOM Range anchoring
  function shouldSkipNode(node) {
    if (!node) return true;
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el) return true;
    if (isForeignPluginUi(el)) return true;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEXTAREA' || tag === 'INPUT') {
      return true;
    }
    if (el.closest('.katex-mathml, [hidden], [inert], [data-testid="user-message-actions"]')) return true;
    return false;
  }

  function buildTextMap(container) {
    const segments = [];
    let fullText = '';
    if (!container) return { fullText, segments };

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        if (shouldSkipNode(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let n;
    while ((n = walker.nextNode())) {
      const val = n.nodeValue;
      const start = fullText.length;
      fullText += val;
      segments.push({ node: n, start, end: fullText.length });
    }
    return { fullText, segments };
  }

  function offsetsToRange(segments, startOffset, endOffset) {
    if (!segments.length || endOffset <= startOffset) return null;
    let startNode = null;
    let startLocal = 0;
    let endNode = null;
    let endLocal = 0;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (!startNode && startOffset >= seg.start && startOffset < seg.end) {
        startNode = seg.node;
        startLocal = startOffset - seg.start;
      }
      if (endOffset > seg.start && endOffset <= seg.end) {
        endNode = seg.node;
        endLocal = endOffset - seg.start;
        break;
      }
    }
    if (!startNode || !endNode) return null;
    try {
      const range = document.createRange();
      range.setStart(startNode, startLocal);
      range.setEnd(endNode, endLocal);
      return range;
    } catch (_) {
      return null;
    }
  }

  function rangeToOffsets(segments, range) {
    try {
      const probe = document.createRange();
      let startOffset = -1;
      let endOffset = -1;
      for (const seg of segments) {
        if (seg.node === range.startContainer) {
          startOffset = seg.start + range.startOffset;
        } else if (startOffset === -1) {
          probe.selectNodeContents(seg.node);
          if (
            range.compareBoundaryPoints(Range.START_TO_END, probe) <= 0 &&
            range.compareBoundaryPoints(Range.START_TO_START, probe) >= 0
          ) {
            startOffset = seg.start;
          }
        }
        if (seg.node === range.endContainer) {
          endOffset = seg.start + range.endOffset;
          break;
        }
      }
      if (startOffset === -1 || endOffset === -1) {
        for (const seg of segments) {
          if (range.intersectsNode(seg.node)) {
            const s = seg.node === range.startContainer ? seg.start + range.startOffset : seg.start;
            const e = seg.node === range.endContainer ? seg.start + range.endOffset : seg.end;
            if (startOffset === -1) startOffset = s;
            endOffset = e;
          }
        }
      }
      if (startOffset !== -1 && endOffset > startOffset) {
        return { startOffset, endOffset };
      }
    } catch (_) {}
    return null;
  }

  function scoreContextMatch(fullText, idx, len, prefix, suffix) {
    let score = 0;
    if (prefix) {
      const actualPre = fullText.slice(Math.max(0, idx - prefix.length), idx);
      let k = 1;
      while (
        k <= prefix.length &&
        k <= actualPre.length &&
        prefix[prefix.length - k] === actualPre[actualPre.length - k]
      ) {
        score += 2;
        k++;
      }
    }
    if (suffix) {
      const actualSuf = fullText.slice(idx + len, idx + len + suffix.length);
      let k = 0;
      while (k < suffix.length && k < actualSuf.length && suffix[k] === actualSuf[k]) {
        score += 2;
        k++;
      }
    }
    return score;
  }

  let textMapCache = new WeakMap();

  function findQuoteRangeInContainer(container, item) {
    if (!container || !item || !item.quote) return null;
    let cached = textMapCache.get(container);
    if (!cached) {
      cached = buildTextMap(container);
      textMapCache.set(container, cached);
    }
    const { fullText, segments } = cached;
    if (!fullText) return null;

    const candidates = [];
    let from = 0;
    while (from <= fullText.length - item.quote.length) {
      const idx = fullText.indexOf(item.quote, from);
      if (idx === -1) break;
      candidates.push({ idx, len: item.quote.length });
      from = idx + 1;
    }

    if (!candidates.length) {
      const tokens = item.quote.trim().split(/\s+/).filter(Boolean);
      if (tokens.length >= 1 && item.quote.trim().length >= 2) {
        const pattern = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
        try {
          const re = new RegExp(pattern, 'g');
          let m;
          let guard = 0;
          while ((m = re.exec(fullText)) !== null && guard++ < 40) {
            candidates.push({ idx: m.index, len: m[0].length });
          }
        } catch (_) {}
      }
    }

    if (!candidates.length) return null;
    let best = candidates[0];
    if (candidates.length > 1) {
      let bestScore = -1;
      for (const c of candidates) {
        const sc = scoreContextMatch(fullText, c.idx, c.len, item.prefix || '', item.suffix || '');
        if (sc > bestScore) {
          bestScore = sc;
          best = c;
        }
      }
    }
    return offsetsToRange(segments, best.idx, best.idx + best.len);
  }

  function getEffectivePaneKind(item) {
    if (!item) return 'chat';
    if (item.paneKind === 'side') return 'side';
    // Backward-compat: legacy Side Question highlights were saved with paneKind='artifact' + stepIndex
    if (item.paneKind === 'artifact' && item.stepIndex) return 'side';
    return item.paneKind || 'chat';
  }

  function cleanSideTitle(raw) {
    return String(raw || '')
      .replace(/\s+/g, ' ')
      .replace(/^Side\s*Question\s*[:：]\s*/i, '')
      .trim();
  }

  function getActiveRightPaneMeta(chatRoot, auxRoot) {
    let sideTabKey = '';
    try {
      sideTabKey = new URLSearchParams(location.search || '').get('tab') || '';
    } catch (_) {}

    const hasSideQuestionDom = Boolean(
      document.querySelector('[data-testid="side-question-tab-content"], [data-testid="side-question-tab-conversation"]')
    );
    const hasArtifactDom = Boolean(
      document.querySelector('[data-testid="artifact-view"], [data-testid="commentable-content"]')
    );

    let sideTitle = '';
    if (hasSideQuestionDom) {
      const nameEl =
        document.querySelector('[data-testid="side-question-tab-header-name"]') ||
        document.querySelector('[data-testid="side-question-tab-header-title"]');
      sideTitle = cleanSideTitle(nameEl?.textContent || '');
    } else if (hasArtifactDom) {
      const side = getSidePaneContainer();
      const hdr = side?.querySelector?.(
        '[data-testid="artifact-title"], [data-testid="pane-titlebar-toolbar"] [data-testid="breadcrumb-segment"], h1'
      );
      sideTitle = cleanSideTitle(hdr?.textContent || '').slice(0, 60);
    }

    const chatHasSteps = Boolean(chatRoot && chatRoot !== document.body && chatRoot.querySelector?.('[data-step-index]'));
    const auxHasSteps = Boolean(auxRoot && auxRoot !== document.body && auxRoot.querySelector?.('[data-step-index]'));

    return {
      sideTabKey,
      hasSideQuestionDom,
      hasArtifactDom,
      sideTitle,
      chatHasSteps,
      auxHasSteps,
    };
  }

  function formatItemSourceLabel(item, includeTitle = true) {
    const kind = getEffectivePaneKind(item);
    const title = cleanSideTitle(item?.sideTitle || '');
    if (kind === 'side') {
      if (includeTitle && title) return `🗨️ 侧边 · ${title}`;
      return '🗨️ 侧边对话';
    }
    if (kind === 'artifact') {
      if (includeTitle && title) return `📄 文档 · ${title}`;
      return '📄 文档';
    }
    return '💬 主对话';
  }

  function getDialogGroupInfo(item) {
    const kind = getEffectivePaneKind(item);
    const title = cleanSideTitle(item?.sideTitle || '');
    if (kind === 'side') {
      if (title) {
        return {
          key: `side:title:${title}`,
          kind: 'side',
          icon: '🗨️',
          headerTitle: `侧边对话：${title}`,
          mdHeading: `🗨️ 侧边对话：${title}`,
        };
      }
      if (item?.sideTabKey) {
        const shortId = String(item.sideTabKey).slice(-6);
        return {
          key: `side:tab:${item.sideTabKey}`,
          kind: 'side',
          icon: '🗨️',
          headerTitle: `侧边对话 (${shortId})`,
          mdHeading: `🗨️ 侧边对话 (${shortId})`,
        };
      }
      return {
        key: 'side:legacy',
        kind: 'side',
        icon: '🗨️',
        headerTitle: '早期侧边对话（未记录名称）',
        mdHeading: '🗨️ 侧边对话（未记录名称）',
      };
    }
    if (kind === 'artifact') {
      if (title) {
        return {
          key: `artifact:${title}`,
          kind: 'artifact',
          icon: '📄',
          headerTitle: `文档：${title}`,
          mdHeading: `📄 文档：${title}`,
        };
      }
      return {
        key: 'artifact:default',
        kind: 'artifact',
        icon: '📄',
        headerTitle: '右侧文档',
        mdHeading: '📄 右侧文档',
      };
    }
    return {
      key: 'chat',
      kind: 'chat',
      icon: '💬',
      headerTitle: '主对话',
      mdHeading: '💬 主对话',
    };
  }

  function formatCompactTimestamp(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hm = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    if (sameDay) return hm;
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${m}/${day} ${hm}`;
  }

  function resolveItemRange(item, chatRoot, auxRoot, rightMeta) {
    const kind = getEffectivePaneKind(item);

    if (kind === 'side') {
      if (!auxRoot) return null;
      if (!rightMeta.hasSideQuestionDom && rightMeta.hasArtifactDom) return null;
      if (item.sideTabKey && rightMeta.sideTabKey && item.sideTabKey !== rightMeta.sideTabKey) {
        return null;
      }
      if (item.stepIndex !== undefined && item.stepIndex !== null && item.stepIndex !== '') {
        const stepEl = auxRoot.querySelector(`[data-step-index="${CSS.escape(String(item.stepIndex))}"]`);
        if (stepEl) {
          const scope = stepEl.closest('[data-turn-content]') || stepEl;
          const rStep = findQuoteRangeInContainer(scope, item);
          if (rStep) return { range: rStep, paneKind: 'side' };
        }
        // Fast O(1) skip: step is from a different closed Side Question tab or unmounted turn
        if (rightMeta.auxHasSteps) return null;
      }
      const r = findQuoteRangeInContainer(auxRoot, item);
      if (r) return { range: r, paneKind: 'side' };
      return null;
    }

    if (kind === 'artifact') {
      if (!auxRoot) return null;
      if (!rightMeta.hasArtifactDom && rightMeta.hasSideQuestionDom) return null;
      if (item.sideTabKey && rightMeta.sideTabKey && item.sideTabKey !== rightMeta.sideTabKey) {
        return null;
      }
      const r = findQuoteRangeInContainer(auxRoot, item);
      if (r) return { range: r, paneKind: 'artifact' };
      return null;
    }

    if (item.stepIndex !== undefined && item.stepIndex !== null && item.stepIndex !== '') {
      const searchScope = chatRoot && chatRoot !== document.body ? chatRoot : document;
      const stepEl = searchScope.querySelector(`[data-step-index="${CSS.escape(String(item.stepIndex))}"]`);
      if (stepEl) {
        const scope = stepEl.closest('[data-turn-content]') || stepEl;
        const r = findQuoteRangeInContainer(scope, item);
        if (r) return { range: r, paneKind: 'chat' };
      }
      // Fast O(1) skip when older step is unmounted above virtualized scroll boundary
      if (rightMeta.chatHasSteps) return null;
    }

    const rChat = findQuoteRangeInContainer(chatRoot, item);
    if (rChat) return { range: rChat, paneKind: 'chat' };

    return null;
  }

  function clearCssHighlights() {
    if (!window.CSS || !CSS.highlights) return;
    for (const name of registeredCssHighlightNames) {
      CSS.highlights.delete(name);
    }
    registeredCssHighlightNames.clear();
    CSS.highlights.delete('agyn-hl-flash');
  }

  function reanchorAll() {
    ensureRoot();
    injectStyles();
    syncObservedContainers();
    textMapCache = new WeakMap();
    resolvedAnchors.clear();

    const ctx = getActiveConversationContext();
    const chatRoot = getChatScrollRoot();
    const auxRoot = getSidePaneScrollRoot();
    const rightMeta = getActiveRightPaneMeta(chatRoot, auxRoot);
    const currentItems = items.filter((it) => itemMatchesCurrentConversation(it, ctx));

    if (triggerCountEl) {
      triggerCountEl.textContent = String(currentItems.length);
      triggerCountEl.setAttribute('data-zero', currentItems.length === 0 ? '1' : '0');
    }

    const buckets = new Map();
    let enrichedLegacyMeta = false;

    for (const item of currentItems) {
      const resolved = resolveItemRange(item, chatRoot, auxRoot, rightMeta);
      if (!resolved) continue;

      // Auto-enrich legacy active side-conversation highlights with their tab title & tab key
      if (resolved.paneKind === 'side') {
        if (item.paneKind !== 'side') {
          item.paneKind = 'side';
          enrichedLegacyMeta = true;
        }
        if (rightMeta.sideTitle && cleanSideTitle(item.sideTitle) !== rightMeta.sideTitle) {
          item.sideTitle = rightMeta.sideTitle;
          enrichedLegacyMeta = true;
        }
        if (!item.sideTabKey && rightMeta.sideTabKey) {
          item.sideTabKey = rightMeta.sideTabKey;
          enrichedLegacyMeta = true;
        }
      }

      resolvedAnchors.set(item.id, { item, range: resolved.range, paneKind: resolved.paneKind });
      const styleId = getItemStyle(item);
      const hex = getItemHex(item);
      const key = hexKey(hex);
      const hasNote = Boolean(item.note && item.note.trim());

      if (styleId === 'full' || styleId === 'text') {
        const hlName =
          styleId === 'text'
            ? `agyn-text-${key}`
            : hasNote
              ? `agyn-full-noted-${key}`
              : `agyn-full-${key}`;
        if (!buckets.has(hlName)) buckets.set(hlName, []);
        buckets.get(hlName).push(resolved.range);
      }
    }

    if (enrichedLegacyMeta) {
      sendToDaemon('sync_all', {});
    }

    if (window.CSS && CSS.highlights) {
      for (const oldName of registeredCssHighlightNames) {
        if (!buckets.has(oldName)) {
          CSS.highlights.delete(oldName);
        }
      }
      registeredCssHighlightNames.clear();
      for (const [hlName, ranges] of buckets.entries()) {
        CSS.highlights.set(hlName, new Highlight(...ranges));
        registeredCssHighlightNames.add(hlName);
      }
    }

    renderTimelineRail(chatRoot, currentItems);
    scheduleOverlayUpdate();

    const nextSig = Array.from(resolvedAnchors.keys()).join(',');
    if (nextSig !== lastResolvedSig) {
      lastResolvedSig = nextSig;
      renderDrawerIfOpen();
    }
  }

  function scheduleReanchor(delay = 80) {
    if (reanchorTimer) clearTimeout(reanchorTimer);
    reanchorTimer = setTimeout(() => {
      reanchorTimer = null;
      reanchorAll();
    }, delay);
  }

  function getMergedLineRects(range) {
    const raw = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 2);
    if (raw.length <= 1) return raw;
    const merged = [];
    for (const r of raw) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last.top - r.top) < 4 && Math.abs(last.height - r.height) < 6 && r.left - last.right < 4) {
        const left = Math.min(last.left, r.left);
        const top = Math.min(last.top, r.top);
        const right = Math.max(last.right, r.right);
        const bottom = Math.max(last.bottom, r.bottom);
        merged[merged.length - 1] = { left, top, right, bottom, width: right - left, height: bottom - top };
      } else {
        merged.push({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        });
      }
    }
    return merged;
  }

  function scheduleOverlayUpdate() {
    if (overlayRaf) return;
    overlayRaf = requestAnimationFrame(() => {
      overlayRaf = null;
      renderGeometryHighlightsAndMargins();
    });
  }

  function paintGeomLayerForPane(layerEl, paneRoot, targetPaneKind, dark) {
    if (!layerEl) return;
    layerEl.textContent = '';
    layerEl.setAttribute('data-agyn-dark', dark ? '1' : '0');
    if (!paneRoot) {
      layerEl.style.width = '0px';
      layerEl.style.height = '0px';
      return;
    }

    const clipRect =
      paneRoot === document.body
        ? { left: 0, top: 40, width: window.innerWidth, height: window.innerHeight - 40, bottom: window.innerHeight }
        : paneRoot.getBoundingClientRect();

    layerEl.style.left = `${Math.round(clipRect.left)}px`;
    layerEl.style.top = `${Math.round(clipRect.top)}px`;
    layerEl.style.width = `${Math.round(clipRect.width)}px`;
    layerEl.style.height = `${Math.round(clipRect.height)}px`;

    for (const { item, range, paneKind } of resolvedAnchors.values()) {
      const isRightPane = paneKind === 'artifact' || paneKind === 'side';
      if (targetPaneKind === 'aux' ? !isRightPane : paneKind !== targetPaneKind) continue;
      const styleId = getItemStyle(item);
      if (styleId !== 'half' && styleId !== 'underline') continue;

      const hex = getItemHex(item);
      const lineRects = getMergedLineRects(range);

      for (const r of lineRects) {
        if (r.bottom < clipRect.top || r.top > clipRect.bottom) continue;

        if (styleId === 'half') {
          // 64% height coverage (between 3/5 and 2/3)
          const hPx = Math.max(9, Math.round(r.height * 0.64));
          const topPx = Math.round(r.top - clipRect.top + r.height - hPx);
          layerEl.appendChild(
            h('div', {
              className: 'agyn-geom-half',
              style: {
                left: `${Math.round(r.left - clipRect.left)}px`,
                top: `${topPx}px`,
                width: `${Math.round(r.width)}px`,
                height: `${hPx}px`,
                backgroundColor: dark ? rgbaStr(hex, 0.38) : rgbaStr(hex, 0.88),
              },
            })
          );
        } else if (styleId === 'underline') {
          layerEl.appendChild(
            h('div', {
              className: 'agyn-geom-underline',
              style: {
                left: `${Math.round(r.left - clipRect.left)}px`,
                top: `${Math.round(r.bottom - clipRect.top - 2)}px`,
                width: `${Math.round(r.width)}px`,
                height: '2.5px',
                backgroundColor: dark ? rgbaStr(hex, 0.9) : hex,
              },
            })
          );
        }
      }
    }
  }

  function renderGeometryHighlightsAndMargins() {
    const dark = isDarkMode();
    const chatRoot = getChatScrollRoot();
    const auxRoot = getSidePaneScrollRoot();

    paintGeomLayerForPane(geomChatEl, chatRoot, 'chat', dark);
    paintGeomLayerForPane(geomAuxEl, auxRoot, 'aux', dark);

    if (marginLayerEl) {
      marginLayerEl.textContent = '';
      if (prefs.showMarginBadges) {
        const usedYs = [];
        for (const { item, range, paneKind } of resolvedAnchors.values()) {
          if (!item.note || !item.note.trim()) continue;
          const rects = range.getClientRects();
          if (!rects || !rects.length) continue;
          const r = rects[0];
          if (r.bottom < 56 || r.top > window.innerHeight - 56) continue;

          let top = Math.round(r.top - 2);
          for (const y of usedYs) {
            if (Math.abs(y - top) < 24) top = y + 24;
          }
          usedYs.push(top);

          const hex = getItemHex(item);
          const hostPane = (paneKind === 'artifact' || paneKind === 'side') && auxRoot ? auxRoot : chatRoot;
          const hostRect = hostPane?.getBoundingClientRect?.();
          let rightEdge = hostRect ? Math.max(18, Math.round(window.innerWidth - hostRect.right + 14)) : 22;
          if (drawerOpen && rightEdge < 382) rightEdge = 382;

          const chip = h(
            'div',
            {
              className: 'agyn-margin-chip',
              title: item.note.trim(),
              style: {
                top: `${top}px`,
                right: `${rightEdge}px`,
                borderLeft: `3.5px solid ${hex}`,
              },
              onClick: (e) => {
                e.stopPropagation();
                openHighlightCard({ item, anchorRect: chip.getBoundingClientRect() });
              },
            },
            [`💬 ${item.note.trim().replace(/\s+/g, ' ')}`]
          );
          marginLayerEl.appendChild(chip);
        }
      }
    }
  }

  function renderTimelineRail(chatRoot, currentItems) {
    if (!railEl) return;
    railEl.textContent = '';
    if (!chatRoot || !currentItems.length) return;

    const rootRect = chatRoot.getBoundingClientRect();
    const scrollTop = chatRoot.scrollTop || 0;
    const scrollHeight = Math.max(chatRoot.scrollHeight || 1, rootRect.height || 1, 1);

    for (const item of currentItems) {
      const entry = resolvedAnchors.get(item.id);
      if (!entry) continue;
      const rect = entry.range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) continue;

      const absY =
        entry.paneKind === 'chat'
          ? rect.top - rootRect.top + scrollTop
          : (rect.top / Math.max(window.innerHeight, 1)) * scrollHeight;
      const pct = Math.max(2, Math.min(98, (absY / scrollHeight) * 100));
      const hex = getItemHex(item);
      const hasNote = Boolean(item.note && item.note.trim());

      const dot = h('div', {
        className: 'agyn-rail-marker',
        'data-noted': hasNote ? '1' : '0',
        style: {
          top: `${pct}%`,
          backgroundColor: hex,
        },
        onMouseenter: (e) => showRailTooltip(item, e.currentTarget.getBoundingClientRect()),
        onMouseleave: () => hideRailTooltip(),
        onClick: (e) => {
          e.stopPropagation();
          hideRailTooltip();
          jumpToItem(item);
        },
      });
      railEl.appendChild(dot);
    }
  }

  function showRailTooltip(item, markerRect) {
    hideRailTooltip();
    if (!rootEl) return;
    const hex = getItemHex(item);
    const children = [
      h('div', {
        className: 'agyn-rail-tooltip-quote',
        style: { borderLeft: `3px solid ${hex}`, paddingLeft: '6px' },
        textContent: item.quote,
      }),
    ];
    if (item.note && item.note.trim()) {
      children.push(h('div', { className: 'agyn-rail-tooltip-note', textContent: `💡 ${item.note.trim()}` }));
    }
    railTooltipEl = h(
      'div',
      {
        className: 'agyn-rail-tooltip',
        style: {
          top: `${Math.max(48, Math.min(window.innerHeight - 110, markerRect.top - 12))}px`,
        },
      },
      children
    );
    rootEl.appendChild(railTooltipEl);
  }

  function hideRailTooltip() {
    if (railTooltipEl) {
      railTooltipEl.remove();
      railTooltipEl = null;
    }
  }

  // Selection Capture across Main Chat AND Right Artifact Pane
  function captureCurrentSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const rawText = sel.toString();
    if (!rawText || !rawText.trim()) return null;

    const range = sel.getRangeAt(0);
    const commonEl =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    if (!commonEl) return null;

    if (
      isForeignPluginUi(commonEl) ||
      commonEl.closest('textarea, input, select, [contenteditable="true"], nav')
    ) {
      return null;
    }

    const sidePane = getSidePaneContainer();
    const inSideQuestion = Boolean(
      commonEl.closest('[data-testid="side-question-tab-content"], [data-testid="side-question-tab-conversation"]')
    );
    const inArtifact = Boolean(
      inSideQuestion ||
        commonEl.closest('[data-testid="artifact-view"], [data-testid="commentable-content"]') ||
        (sidePane && sidePane.contains(commonEl))
    );
    const msgEl = commonEl.closest('[data-testid="agent-response"], [data-testid="user-input-step"], [data-turn-content]');

    // Only trigger inside chat turns, side-question conversations, or right-side artifact documents (skip sidebar conversation lists)
    if (!inArtifact && !msgEl && !commonEl.closest('main, [data-testid="conversation-view"]')) {
      return null;
    }

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;

    const stepEl = commonEl.closest('[data-step-index]');
    const stepIndex = stepEl ? stepEl.getAttribute('data-step-index') || '' : '';
    const scopeEl = inArtifact ? ((inSideQuestion && msgEl) || getSidePaneScrollRoot()) : (msgEl || getChatScrollRoot());
    const inExplicitArtifact = Boolean(commonEl.closest('[data-testid="artifact-view"], [data-testid="commentable-content"]'));
    const detectedPaneKind = !inArtifact
      ? 'chat'
      : inSideQuestion || (!inExplicitArtifact && Boolean(stepEl || sidePane?.querySelector?.('[data-testid="side-question-tab-content"]')))
        ? 'side'
        : 'artifact';
    const rightMeta = inArtifact ? getActiveRightPaneMeta(null, null) : { sideTabKey: '', sideTitle: '' };

    let prefix = '';
    let suffix = '';
    let exactQuote = rawText;

    const { fullText, segments } = buildTextMap(scopeEl);
    const offs = rangeToOffsets(segments, range);
    if (offs) {
      exactQuote = fullText.slice(offs.startOffset, offs.endOffset) || rawText;
      prefix = fullText.slice(Math.max(0, offs.startOffset - 48), offs.startOffset);
      suffix = fullText.slice(offs.endOffset, Math.min(fullText.length, offs.endOffset + 48));
    }

    const clientRects = Array.from(range.getClientRects());
    const firstRect = clientRects[0] || rect;
    const lastRect = clientRects[clientRects.length - 1] || rect;

    return {
      range: range.cloneRange(),
      quote: exactQuote,
      prefix,
      suffix,
      paneKind: detectedPaneKind,
      sideTabKey: rightMeta.sideTabKey || '',
      sideTitle: rightMeta.sideTitle || '',
      stepIndex,
      rect,
      firstRect,
      lastRect,
    };
  }

  // Detect existing floating overlays (agy-bookmarks "收藏选中" OR AGY native "Quote / Side Question")
  function findOtherSelectionOverlayRect() {
    const bmBar = document.querySelector('[data-agy-bm-selection-bar="1"], .agy-bm-selection-bar');
    if (bmBar && window.getComputedStyle(bmBar).display !== 'none') {
      const r = bmBar.getBoundingClientRect();
      if (r.width > 20 && r.height > 14) return r;
    }
    for (const btn of document.querySelectorAll('button, [role="button"]')) {
      if (btn.closest(`#${ROOT_ID}`)) continue;
      const txt = (btn.textContent || '').trim();
      if (txt.startsWith('Quote') || txt.startsWith('Side Question')) {
        const box = btn.parentElement || btn;
        const r = box.getBoundingClientRect();
        if (r.width > 40 && r.height > 16 && r.height < 100) return r;
      }
    }
    return null;
  }

  function hideSelectionBar() {
    if (selectionBarEl) {
      selectionBarEl.remove();
      selectionBarEl = null;
    }
  }

  function boxesOverlap(a, b, pad = 6) {
    return !(
      a.right + pad < b.left ||
      a.left - pad > b.right ||
      a.bottom + pad < b.top ||
      a.top - pad > b.bottom
    );
  }

  // Compact Selection Status Bar: Colors + 4 Highlight Styles (`全/半/线/字`) + `✍️ 笔记` + `⚙️`
  // 1-click on any color immediately highlights & hides bar (NO extra confirmation popup!).
  function showSelectionBar(snap) {
    ensureRoot();
    hideSelectionBar();
    pendingSelection = snap;

    const visibleSwatches = Math.min(prefs.palette.length, 8);
    const barWidth = Math.min(window.innerWidth - 28, visibleSwatches * 28 + 245);
    const barHeight = 38;
    const otherRect = findOtherSelectionOverlayRect();

    let left = Math.round(snap.firstRect.left + snap.firstRect.width / 2 - barWidth / 2);
    left = Math.max(14, Math.min(window.innerWidth - barWidth - 18, left));

    let top = Math.round(snap.firstRect.top - barHeight - 10);
    const candidate = { left, top, right: left + barWidth, bottom: top + barHeight };

    if (top < 46 || (otherRect && boxesOverlap(candidate, otherRect, 8))) {
      const belowTop = Math.round(snap.lastRect.bottom + 10);
      const belowCandidate = { left, top: belowTop, right: left + barWidth, bottom: belowTop + barHeight };
      if (!otherRect || !boxesOverlap(belowCandidate, otherRect, 8)) {
        top = belowTop;
      } else if (otherRect.top - barHeight - 8 >= 46) {
        top = Math.round(otherRect.top - barHeight - 8);
      } else {
        top = Math.round(otherRect.bottom + 8);
      }
    }

    const SHORT_STYLE_LABELS = {
      full: '全',
      half: '半',
      underline: '线',
      text: '字',
    };

    const styleWrap = h('div', { className: 'agyn-bar-styles' });

    function rebuildBarStyles(previewHex) {
      styleWrap.textContent = '';
      const hex = previewHex || getPaletteColor(prefs.defaultColor).hex;
      for (const st of HIGHLIGHT_STYLES) {
        const btn = h(
          'button',
          {
            className: 'agyn-bar-style-btn',
            'data-active': prefs.defaultStyle === st.id ? '1' : '0',
            title: `高亮形态：${st.name}（点击切换形态，双击直接以当前默认色高亮）`,
            onMousedown: (e) => {
              e.preventDefault();
              e.stopPropagation();
            },
            onClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              prefs.defaultStyle = st.id;
              savePrefs();
              rebuildBarStyles(hex);
            },
            onDblclick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              prefs.defaultStyle = st.id;
              savePrefs();
              createOrUpdateFromSnapshot(snap, prefs.defaultColor, st.id, '');
              hideSelectionBar();
              window.getSelection()?.removeAllRanges();
            },
          },
          [buildAaBbPreview(st.id, hex, SHORT_STYLE_LABELS[st.id] || st.name[0], 'agyn-bar-style-glyph')]
        );
        styleWrap.appendChild(btn);
      }
    }

    rebuildBarStyles();

    const quickPalette = prefs.palette.slice(0, 8);
    const colorButtons = quickPalette.map((c, idx) =>
      h('button', {
        className: 'agyn-swatch-circle',
        title: `${c.hex} (${idx < 9 ? `⌥+${idx + 1}` : '点击即刻高亮'})`,
        style: { backgroundColor: c.hex },
        onMouseenter: () => rebuildBarStyles(c.hex),
        onMouseleave: () => rebuildBarStyles(),
        onMousedown: (e) => {
          e.preventDefault();
          e.stopPropagation();
        },
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          createOrUpdateFromSnapshot(snap, c.id, prefs.defaultStyle, '');
          hideSelectionBar();
          window.getSelection()?.removeAllRanges();
        },
      })
    );

    const moreBtn = h(
      'button',
      {
        className: 'agyn-bar-btn',
        title: '高亮并直接填写想法备注 (⌘+Shift+N)',
        onMousedown: (e) => {
          e.preventDefault();
          e.stopPropagation();
        },
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          hideSelectionBar();
          const created = createOrUpdateFromSnapshot(snap, prefs.defaultColor, prefs.defaultStyle, '');
          window.getSelection()?.removeAllRanges();
          if (created) {
            openHighlightCard({ item: created, anchorRect: snap.lastRect, focusNote: true });
          }
        },
      },
      ['✍️ 笔记']
    );

    const gearBtn = h(
      'button',
      {
        className: 'agyn-bar-btn',
        title: '自定义色卡与默认高亮样式',
        onMousedown: (e) => {
          e.preventDefault();
          e.stopPropagation();
        },
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          hideSelectionBar();
          openSettingsModal();
        },
      },
      ['⚙️']
    );

    selectionBarEl = h(
      'div',
      {
        className: 'agyn-selection-bar',
        style: { left: `${left}px`, top: `${top}px` },
      },
      [
        h('div', { className: 'agyn-selection-swatches' }, colorButtons),
        h('div', { className: 'agyn-sep' }),
        styleWrap,
        h('div', { className: 'agyn-sep' }),
        moreBtn,
        gearBtn,
      ]
    );

    rootEl.appendChild(selectionBarEl);
  }

  function createOrUpdateFromSnapshot(snap, colorId, styleId, noteText) {
    if (!snap || !snap.quote) return null;
    const ctx = getActiveConversationContext();
    const now = Date.now();
    const palEntry = getPaletteColor(colorId);
    const chosenStyle = HIGHLIGHT_STYLES.some((s) => s.id === styleId) ? styleId : prefs.defaultStyle;

    prefs.defaultColor = palEntry.id;
    prefs.defaultStyle = chosenStyle;
    savePrefs();

    const existing = items.find(
      (it) =>
        itemMatchesCurrentConversation(it, ctx) &&
        it.quote === snap.quote &&
        getEffectivePaneKind(it) === (snap.paneKind || 'chat') &&
        (it.prefix || '') === (snap.prefix || '')
    );

    if (existing) {
      existing.color = palEntry.id;
      existing.colorHex = palEntry.hex;
      existing.style = chosenStyle;
      existing.paneKind = snap.paneKind || existing.paneKind || 'chat';
      if (snap.sideTabKey) existing.sideTabKey = snap.sideTabKey;
      if (snap.sideTitle) existing.sideTitle = snap.sideTitle;
      if (noteText && noteText.trim()) {
        existing.note = noteText.trim();
      }
      existing.updatedAt = now;
      sendToDaemon('upsert', existing);
      reanchorAll();
      renderDrawerIfOpen();
      return existing;
    }

    const newItem = {
      id: `agyn_${now}_${Math.random().toString(36).slice(2, 8)}`,
      convKey: ctx.convKey,
      conversationId: ctx.conversationId,
      routeKey: ctx.routeKey,
      convTitle: ctx.convTitle,
      paneKind: snap.paneKind || 'chat',
      sideTabKey: snap.sideTabKey || '',
      sideTitle: snap.sideTitle || '',
      stepIndex: snap.stepIndex || '',
      color: palEntry.id,
      colorHex: palEntry.hex,
      style: chosenStyle,
      quote: snap.quote,
      prefix: snap.prefix || '',
      suffix: snap.suffix || '',
      note: (noteText || '').trim(),
      createdAt: now,
      updatedAt: now,
    };

    items.push(newItem);
    sendToDaemon('upsert', newItem);
    reanchorAll();
    renderDrawerIfOpen();
    return newItem;
  }

  function updateItem(itemId, patch) {
    const idx = items.findIndex((x) => x.id === itemId);
    if (idx === -1) return null;
    items[idx] = { ...items[idx], ...patch, updatedAt: Date.now() };
    sendToDaemon('upsert', items[idx]);
    reanchorAll();
    renderDrawerIfOpen();
    return items[idx];
  }

  function deleteItem(itemId) {
    const idx = items.findIndex((x) => x.id === itemId);
    if (idx === -1) return;
    items.splice(idx, 1);
    sendToDaemon('delete', { id: itemId });
    reanchorAll();
    renderDrawerIfOpen();
    showToast('已删除该条高亮');
  }

  // Full Inspector Card (Opens on clicking existing highlight or `✍️ 笔记`)
  function closePopover() {
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
  }

  function clampCardPosition(anchorRect, width = 326, height = 236) {
    let left = Math.round((anchorRect?.left || 240) + ((anchorRect?.width || 0) / 2) - width / 2);
    left = Math.max(16, Math.min(window.innerWidth - width - 18, left));
    let top = Math.round((anchorRect?.bottom || 180) + 10);
    if (top + height > window.innerHeight - 16) {
      top = Math.max(48, Math.round((anchorRect?.top || 260) - height - 10));
    }
    return { left, top };
  }

  function openHighlightCard({ item, anchorRect, focusNote = false }) {
    ensureRoot();
    closePopover();
    hideSelectionBar();
    if (!item) return;

    let currentItem = items.find((x) => x.id === item.id) || item;
    let showQuickHex = false;
    const pos = clampCardPosition(anchorRect);

    const card = h('div', {
      className: 'agyn-popover-card',
      style: { left: `${pos.left}px`, top: `${pos.top}px` },
      onMousedown: (e) => e.stopPropagation(),
    });

    function renderCardContent() {
      card.textContent = '';
      const activeHex = getItemHex(currentItem);
      const activeStyle = getItemStyle(currentItem);

      const swatchNodes = prefs.palette.map((c) => {
        const isSelected = currentItem.color === c.id || normalizeHex(activeHex) === normalizeHex(c.hex);
        return h('button', {
          className: 'agyn-card-swatch',
          'data-active': isSelected ? '1' : '0',
          title: c.hex,
          style: { backgroundColor: c.hex },
          onClick: () => {
            prefs.defaultColor = c.id;
            savePrefs();
            currentItem = updateItem(currentItem.id, { color: c.id, colorHex: c.hex }) || currentItem;
            renderCardContent();
          },
        });
      });

      const quickAddBtn = h(
        'button',
        {
          className: 'agyn-card-swatch-add',
          title: '直接输入自定义 #HEX 色卡',
          onClick: () => {
            showQuickHex = !showQuickHex;
            renderCardContent();
          },
        },
        ['+']
      );

      const gearBtn = h(
        'button',
        {
          className: 'agyn-gear-btn',
          title: '管理全部色卡与高亮设置',
          onClick: () => {
            closePopover();
            openSettingsModal();
          },
        },
        ['⚙️']
      );

      card.appendChild(
        h('div', { className: 'agyn-card-top' }, [
          h('div', { className: 'agyn-swatch-grid' }, [...swatchNodes, quickAddBtn]),
          gearBtn,
        ])
      );

      if (showQuickHex) {
        const hexInput = h('input', {
          className: 'agyn-quick-hex-input',
          type: 'text',
          placeholder: '输入色号如 #CCCCFF 回车添加',
          value: activeHex,
        });
        isolateInputKeys(hexInput);
        const applyQuickHex = () => {
          const norm = normalizeHex(hexInput.value);
          if (!norm) {
            showToast('请输入有效的 6 位或 3 位色号，如 #CCCCFF');
            return;
          }
          let slot = prefs.palette.find((p) => normalizeHex(p.hex) === norm);
          if (!slot) {
            slot = { id: `c_${Date.now().toString(36)}`, hex: norm, label: norm };
            prefs.palette.push(slot);
          }
          prefs.defaultColor = slot.id;
          savePrefs();
          currentItem = updateItem(currentItem.id, { color: slot.id, colorHex: slot.hex }) || currentItem;
          showQuickHex = false;
          renderCardContent();
          showToast(`已应用并保存色卡 ${norm}`);
        };
        hexInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            applyQuickHex();
          }
        });
        card.appendChild(
          h('div', { className: 'agyn-quick-hex-row' }, [
            hexInput,
            h('button', { className: 'agyn-small-outline-btn', onClick: applyQuickHex }, ['添加']),
          ])
        );
        setTimeout(() => hexInput.select(), 10);
      }

      card.appendChild(h('div', { className: 'agyn-card-divider' }));

      const styleTiles = HIGHLIGHT_STYLES.map((st) =>
        h(
          'button',
          {
            className: 'agyn-style-tile',
            'data-active': activeStyle === st.id ? '1' : '0',
            title: `${st.name}：${st.desc}`,
            onClick: () => {
              prefs.defaultStyle = st.id;
              savePrefs();
              currentItem = updateItem(currentItem.id, { style: st.id }) || currentItem;
              renderCardContent();
            },
          },
          [buildAaBbPreview(st.id, activeHex)]
        )
      );
      card.appendChild(h('div', { className: 'agyn-style-grid' }, styleTiles));

      card.appendChild(h('div', { className: 'agyn-card-divider' }));

      const thoughtInput = h('input', {
        className: 'agyn-thought-input',
        type: 'text',
        placeholder: '想法...',
        value: currentItem.note || '',
      });
      isolateInputKeys(thoughtInput);

      const saveThought = () => {
        updateItem(currentItem.id, { note: thoughtInput.value.trim() });
        closePopover();
        if (thoughtInput.value.trim()) showToast('已保存笔记');
      };

      thoughtInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveThought();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closePopover();
        }
      });

      card.appendChild(
        h('div', { className: 'agyn-thought-row' }, [
          thoughtInput,
          h(
            'button',
            {
              className: 'agyn-check-btn',
              title: '保存 (Enter)',
              onClick: saveThought,
            },
            ['✓']
          ),
        ])
      );

      card.appendChild(
        h('div', { className: 'agyn-card-subactions' }, [
          h(
            'button',
            {
              className: 'agyn-icon-btn',
              onClick: () => copyItemMarkdown({ ...currentItem, note: thoughtInput.value.trim() }),
            },
            ['📋 复制摘录']
          ),
          h(
            'button',
            {
              className: 'agyn-icon-btn',
              style: { color: '#ef4444' },
              onClick: () => {
                deleteItem(currentItem.id);
                closePopover();
              },
            },
            ['🗑️ 删除高亮']
          ),
        ])
      );

      if (focusNote) {
        focusNote = false;
        setTimeout(() => thoughtInput.focus(), 15);
      }
    }

    renderCardContent();
    popoverEl = card;
    rootEl.appendChild(popoverEl);
  }

  // Full Settings Modal ("文本高亮设置")
  function closeSettingsModal() {
    settingsModalOpen = false;
    if (modalBackdropEl) {
      modalBackdropEl.remove();
      modalBackdropEl = null;
    }
  }

  function openSettingsModal() {
    ensureRoot();
    closePopover();
    closeSettingsModal();
    settingsModalOpen = true;

    const backdrop = h('div', {
      className: 'agyn-modal-backdrop',
      onMousedown: (e) => {
        if (e.target === backdrop) closeSettingsModal();
      },
    });

    const modal = h('div', {
      className: 'agyn-modal',
      onMousedown: (e) => e.stopPropagation(),
    });

    function renderModal() {
      modal.textContent = '';
      const previewHex = getPaletteColor(prefs.defaultColor).hex;

      modal.appendChild(
        h('div', { className: 'agyn-modal-header' }, [
          h('div', { className: 'agyn-modal-title' }, ['文本高亮设置 (AGY)']),
          h('button', { className: 'agyn-icon-btn', style: { fontSize: '15px' }, onClick: closeSettingsModal }, ['✕']),
        ])
      );

      const styleRows = HIGHLIGHT_STYLES.map((st) =>
        h(
          'div',
          {
            className: 'agyn-style-option-row',
            'data-active': prefs.defaultStyle === st.id ? '1' : '0',
            onClick: () => {
              prefs.defaultStyle = st.id;
              savePrefs();
              renderModal();
            },
          },
          [
            h('div', { className: 'agyn-style-option-left' }, [
              h('div', { className: 'agyn-style-preview-box' }, [buildAaBbPreview(st.id, previewHex)]),
              h('div', {}, [
                h('div', { style: { fontWeight: '600', fontSize: '13px' }, textContent: st.name }),
                h('div', { style: { fontSize: '11.5px', color: 'var(--cn-text-muted)' }, textContent: st.desc }),
              ]),
            ]),
            h('span', {
              style: {
                color: 'var(--cn-accent)',
                fontWeight: '700',
                opacity: prefs.defaultStyle === st.id ? '1' : '0',
              },
              textContent: '✓ 默认',
            }),
          ]
        )
      );

      const styleSection = h('div', { className: 'agyn-settings-section' }, [
        h('div', { className: 'agyn-section-head' }, [
          h('div', { className: 'agyn-section-title' }, ['默认高亮形态']),
          h('span', { style: { fontSize: '11.5px', color: 'var(--cn-text-muted)' }, textContent: '也可在划词状态栏直接切换' }),
        ]),
        ...styleRows,
      ]);

      const paletteList = h('div', { className: 'agyn-palette-list' });

      prefs.palette.forEach((entry, idx) => {
        const swatchWrap = h('div', {
          className: 'agyn-color-square-wrap',
          title: '点击打开调色板选色',
          style: { backgroundColor: entry.hex },
        });

        const hexInput = h('input', {
          className: 'agyn-hex-text-input',
          type: 'text',
          value: entry.hex,
          spellcheck: 'false',
          placeholder: '#CCCCFF',
        });
        isolateInputKeys(hexInput);

        const applyNewHex = (rawVal, normalizeInputBox = false) => {
          const norm = normalizeHex(rawVal);
          if (!norm) {
            hexInput.setAttribute('data-invalid', '1');
            return;
          }
          hexInput.removeAttribute('data-invalid');
          entry.hex = norm;
          entry.label = norm;
          swatchWrap.style.backgroundColor = norm;
          colorPicker.value = norm;
          if (normalizeInputBox) hexInput.value = norm;

          let itemsTouched = false;
          for (const it of items) {
            if (it.color === entry.id) {
              it.colorHex = norm;
              itemsTouched = true;
            }
          }
          savePrefs();
          if (itemsTouched) sendToDaemon('sync_all', {});
          reanchorAll();
          renderDrawerIfOpen();
        };

        const colorPicker = h('input', {
          className: 'agyn-native-color-picker',
          type: 'color',
          value: entry.hex,
          onInput: (e) => {
            applyNewHex(e.target.value, true);
          },
        });
        swatchWrap.appendChild(colorPicker);

        hexInput.addEventListener('input', (e) => {
          applyNewHex(e.target.value, false);
        });
        hexInput.addEventListener('blur', (e) => {
          const norm = normalizeHex(e.target.value);
          if (norm) hexInput.value = norm;
          else {
            hexInput.value = entry.hex;
            hexInput.removeAttribute('data-invalid');
          }
        });

        const row = h('div', { className: 'agyn-palette-row' }, [
          swatchWrap,
          hexInput,
          h('div', { className: 'agyn-row-actions' }, [
            h(
              'button',
              {
                className: 'agyn-row-icon-btn',
                title: '删除此色卡',
                onClick: () => {
                  if (prefs.palette.length <= 1) {
                    showToast('至少需要保留 1 个高亮颜色');
                    return;
                  }
                  for (const it of items) {
                    if (it.color === entry.id) it.colorHex = entry.hex;
                  }
                  prefs.palette.splice(idx, 1);
                  if (prefs.defaultColor === entry.id) {
                    prefs.defaultColor = prefs.palette[0].id;
                  }
                  savePrefs();
                  reanchorAll();
                  renderModal();
                },
              },
              ['×']
            ),
            h(
              'button',
              {
                className: 'agyn-row-icon-btn',
                title: '上移',
                onClick: () => {
                  if (idx === 0) return;
                  const tmp = prefs.palette[idx - 1];
                  prefs.palette[idx - 1] = prefs.palette[idx];
                  prefs.palette[idx] = tmp;
                  savePrefs();
                  renderModal();
                },
              },
              ['⌃']
            ),
            h(
              'button',
              {
                className: 'agyn-row-icon-btn',
                title: '下移',
                onClick: () => {
                  if (idx >= prefs.palette.length - 1) return;
                  const tmp = prefs.palette[idx + 1];
                  prefs.palette[idx + 1] = prefs.palette[idx];
                  prefs.palette[idx] = tmp;
                  savePrefs();
                  renderModal();
                },
              },
              ['⌄']
            ),
          ]),
        ]);

        paletteList.appendChild(row);
      });

      const addColorBtn = h(
        'button',
        {
          className: 'agyn-small-outline-btn',
          onClick: () => {
            const newEntry = {
              id: `c_${Date.now().toString(36)}`,
              hex: '#FFE4E6',
              label: '#FFE4E6',
            };
            prefs.palette.unshift(newEntry);
            prefs.defaultColor = newEntry.id;
            savePrefs();
            reanchorAll();
            renderModal();
            setTimeout(() => {
              const firstInput = modal.querySelector('.agyn-hex-text-input');
              if (firstInput) {
                firstInput.focus();
                firstInput.select();
              }
            }, 15);
          },
        },
        ['+ 颜色']
      );

      const resetPaletteBtn = h(
        'button',
        {
          className: 'agyn-icon-btn',
          title: '恢复预设的 10 款柔和色卡',
          onClick: () => {
            prefs.palette = DEFAULT_PALETTE.map((c) => ({ ...c }));
            prefs.defaultColor = 'c_lavender';
            savePrefs();
            reanchorAll();
            renderModal();
            showToast('已恢复默认色卡');
          },
        },
        ['恢复预设']
      );

      const colorSection = h('div', { className: 'agyn-settings-section' }, [
        h('div', { className: 'agyn-section-head' }, [
          h('div', { className: 'agyn-section-title' }, ['高亮颜色（输入 #HEX 色号实时变换）']),
          h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, [resetPaletteBtn, addColorBtn]),
        ]),
        paletteList,
      ]);

      modal.appendChild(h('div', { className: 'agyn-modal-body' }, [styleSection, colorSection]));
    }

    renderModal();
    backdrop.appendChild(modal);
    modalBackdropEl = backdrop;
    rootEl.appendChild(modalBackdropEl);
  }

  function findHighlightAtPoint(clientX, clientY) {
    for (const { item, range } of resolvedAnchors.values()) {
      const rects = range.getClientRects();
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (clientX >= r.left - 2 && clientX <= r.right + 2 && clientY >= r.top - 2 && clientY <= r.bottom + 2) {
          return { item, rect: r };
        }
      }
    }
    return null;
  }

  function scrollEntryIntoViewAndFlash(entry) {
    const startEl =
      entry.range.startContainer.nodeType === Node.ELEMENT_NODE
        ? entry.range.startContainer
        : entry.range.startContainer.parentElement;

    if (startEl && typeof startEl.scrollIntoView === 'function') {
      startEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    if (window.CSS && CSS.highlights) {
      CSS.highlights.set('agyn-hl-flash', new Highlight(entry.range));
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        CSS.highlights.delete('agyn-hl-flash');
      }, 1700);
    }
  }

  function showUnloadedItemReasonToast(item) {
    const kind = getEffectivePaneKind(item);
    if (kind === 'side') {
      showToast(
        item.sideTitle
          ? `该标注位于侧边对话「${item.sideTitle}」，请先切换到对应侧边标签页`
          : '该标注位于本会话的其他侧边对话面板，当前未打开该对话'
      );
      return;
    }
    if (kind === 'artifact') {
      showToast(
        item.sideTitle
          ? `该标注位于右侧文档「${item.sideTitle}」，请先在会话中点开该文档`
          : '该标注位于右侧文档，请先在会话中点开对应文档'
      );
      return;
    }
    showToast(
      item.stepIndex
        ? `该标注位于主对话较早消息（Step ${item.stepIndex}），请上滑加载历史消息`
        : '该标注位于未加载的历史区域，请上滑加载较早消息'
    );
  }

  function jumpToItem(item) {
    let entry = resolvedAnchors.get(item.id);
    if (!entry) {
      reanchorAll();
      entry = resolvedAnchors.get(item.id);
    }
    if (entry) {
      scrollEntryIntoViewAndFlash(entry);
      return;
    }

    // Try switching URL ?tab=... if this item belongs to a specific Side Question / Artifact tab
    if (item.sideTabKey) {
      try {
        const url = new URL(location.href);
        if (url.searchParams.get('tab') !== item.sideTabKey) {
          url.searchParams.set('tab', item.sideTabKey);
          history.pushState(history.state, '', url.toString());
          window.dispatchEvent(new PopStateEvent('popstate'));
          setTimeout(() => {
            reanchorAll();
            const afterSwitch = resolvedAnchors.get(item.id);
            if (afterSwitch) {
              scrollEntryIntoViewAndFlash(afterSwitch);
              renderDrawerIfOpen();
            } else {
              showUnloadedItemReasonToast(item);
            }
          }, 220);
          return;
        }
      } catch (_) {}
    }

    showUnloadedItemReasonToast(item);
  }

  function formatMarkdownForItems(list, titleLabel) {
    const lines = [`# AGY 高亮与笔记汇总 (${titleLabel})`, `> 导出时间：${new Date().toLocaleString('zh-CN')}`, ''];
    const grouped = new Map();
    for (const it of list) {
      const groupTitle = it.convTitle || '未命名会话';
      if (!grouped.has(groupTitle)) grouped.set(groupTitle, []);
      grouped.get(groupTitle).push(it);
    }
    for (const [conv, arr] of grouped.entries()) {
      lines.push(`## ${conv}`, '');
      const subGroups = new Map();
      for (const it of arr) {
        const g = getDialogGroupInfo(it);
        if (!subGroups.has(g.key)) {
          subGroups.set(g.key, { ...g, items: [] });
        }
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
        lines.push(`### ${sub.mdHeading} (${sub.items.length})`, '');
        for (const it of sub.items) {
          const hex = getItemHex(it);
          const styleObj = HIGHLIGHT_STYLES.find((s) => s.id === getItemStyle(it)) || HIGHLIGHT_STYLES[0];
          const ts = it.createdAt ? new Date(it.createdAt).toLocaleString('zh-CN') : '';
          lines.push(`- **[${hex} · ${styleObj.name}]** ${ts}`);
          for (const qLine of (it.quote || '').split('\n')) {
            lines.push(`  > ${qLine}`);
          }
          if (it.note && it.note.trim()) {
            lines.push(`  - 💡 **笔记**：${it.note.trim()}`);
          }
          lines.push('');
        }
      }
    }
    return lines.join('\n');
  }

  function copyItemMarkdown(item) {
    const md = item.note
      ? `> ${item.quote.replace(/\n/g, '\n> ')}\n\n💡 笔记：${item.note}`
      : `> ${item.quote}`;
    navigator.clipboard?.writeText(md).then(
      () => showToast('已复制到剪贴板'),
      () => showToast('复制失败，请手动复制')
    );
  }

  // Right-side Slide-over Notes & Timeline Drawer
  function toggleDrawer(forceState) {
    drawerOpen = typeof forceState === 'boolean' ? forceState : !drawerOpen;
    if (!drawerOpen) {
      if (drawerEl) {
        drawerEl.remove();
        drawerEl = null;
      }
      scheduleOverlayUpdate();
      return;
    }
    renderDrawer();
    scheduleOverlayUpdate();
  }

  function renderDrawerIfOpen() {
    if (drawerOpen) renderDrawer();
  }

  function getFilteredDrawerItems(ctx) {
    const currentList = items.filter((it) => itemMatchesCurrentConversation(it, ctx));
    const sortMode = prefs.drawerSort === 'document' ? 'document' : 'newest';

    // Precompute document-order Y only when 'document' sort mode is explicitly chosen
    let docOrderY = null;
    if (activeTab === 'current' && sortMode === 'document') {
      docOrderY = new Map();
      const chatRoot = getChatScrollRoot();
      const auxRoot = getSidePaneScrollRoot();
      for (const it of currentList) {
        const entry = resolvedAnchors.get(it.id);
        if (!entry) continue;
        const rect = entry.range.getBoundingClientRect();
        const host = (entry.paneKind === 'side' || entry.paneKind === 'artifact') && auxRoot ? auxRoot : chatRoot;
        const hostTop = host?.getBoundingClientRect?.().top || 0;
        const scrollTop = host?.scrollTop || 0;
        docOrderY.set(it.id, {
          paneRank: entry.paneKind === 'chat' ? 0 : 1,
          y: rect.top - hostTop + scrollTop,
        });
      }
    }

    const sortedCurrent = [...currentList].sort((a, b) => {
      const aLoaded = resolvedAnchors.has(a.id);
      const bLoaded = resolvedAnchors.has(b.id);
      // 1. Always place items currently loaded on screen BEFORE unloaded / other-panel items
      if (aLoaded !== bLoaded) return aLoaded ? -1 : 1;

      // 2. Document-order mode (top-to-bottom within loaded items)
      if (sortMode === 'document' && aLoaded && bLoaded && docOrderY) {
        const da = docOrderY.get(a.id);
        const db = docOrderY.get(b.id);
        if (da && db) {
          if (da.paneRank !== db.paneRank) return da.paneRank - db.paneRank;
          if (Math.abs(da.y - db.y) > 2) return da.y - db.y;
        }
        return (a.createdAt || 0) - (b.createdAt || 0);
      }

      // 3. Default 'newest' mode: pure O(1) timestamp descending (newest right at the top!)
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    const counts = {
      all: currentList.length,
      visible: 0,
      chat: 0,
      side: 0,
      artifact: 0,
    };
    for (const it of currentList) {
      if (resolvedAnchors.has(it.id)) counts.visible++;
      const k = getEffectivePaneKind(it);
      if (k === 'side') counts.side++;
      else if (k === 'artifact') counts.artifact++;
      else counts.chat++;
    }

    const baseList =
      activeTab === 'current'
        ? sortedCurrent
        : [...items].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));

    const filtered = baseList.filter((it) => {
      if (activeTab === 'current' && scopeFilter !== 'all') {
        if (scopeFilter === 'visible') {
          if (!resolvedAnchors.has(it.id)) return false;
        } else if (getEffectivePaneKind(it) !== scopeFilter) {
          return false;
        }
      }
      if (filterColor === 'noted' && !(it.note && it.note.trim())) return false;
      if (filterColor !== 'all' && filterColor !== 'noted') {
        const targetPal = prefs.palette.find((p) => p.id === filterColor);
        const matchesId = it.color === filterColor;
        const matchesHex = targetPal && getItemHex(it) === targetPal.hex;
        if (!matchesId && !matchesHex) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${it.quote || ''}\n${it.note || ''}\n${it.convTitle || ''}\n${it.sideTitle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return { sortedCurrent, filtered, counts };
  }

  function renderDrawer() {
    ensureRoot();
    if (drawerEl) drawerEl.remove();

    const ctx = getActiveConversationContext();
    const { sortedCurrent, filtered, counts } = getFilteredDrawerItems(ctx);

    const searchInput = h('input', {
      className: 'agyn-search-input',
      type: 'search',
      placeholder: '搜索原文、笔记、侧边标题或会话…',
      value: searchQuery,
      onInput: (e) => {
        searchQuery = e.target.value;
        const res = getFilteredDrawerItems(ctx);
        listContainer.textContent = '';
        populateListCards(listContainer, res.filtered);
      },
    });
    isolateInputKeys(searchInput);

    const isDocSort = prefs.drawerSort === 'document';
    const sortBtn =
      activeTab === 'current'
        ? h(
            'button',
            {
              className: 'agyn-sort-btn',
              title: isDocSort
                ? '当前：按原文位置从上到下（点击切换为最新标注在最前）'
                : '当前：最新标注在最前（点击切换为按原文位置从上到下）',
              onClick: () => {
                prefs.drawerSort = isDocSort ? 'newest' : 'document';
                savePrefs();
                renderDrawer();
              },
            },
            [isDocSort ? '原文↑' : '最新↓']
          )
        : null;

    const searchRow = h('div', { className: 'agyn-search-row' }, [searchInput, sortBtn]);

    const scopeBar =
      activeTab === 'current'
        ? h('div', { className: 'agyn-scope-pills' }, [
            h(
              'button',
              {
                className: 'agyn-scope-chip',
                'data-active': scopeFilter === 'all' ? '1' : '0',
                onClick: () => {
                  scopeFilter = 'all';
                  renderDrawer();
                },
              },
              [`全部 (${counts.all})`]
            ),
            h(
              'button',
              {
                className: 'agyn-scope-chip',
                'data-active': scopeFilter === 'visible' ? '1' : '0',
                title: '仅显示当前屏幕打开的主对话与当前侧边面板中已定位的标注',
                onClick: () => {
                  scopeFilter = 'visible';
                  renderDrawer();
                },
              },
              [`当前面板 (${counts.visible})`]
            ),
            h(
              'button',
              {
                className: 'agyn-scope-chip',
                'data-active': scopeFilter === 'chat' ? '1' : '0',
                onClick: () => {
                  scopeFilter = 'chat';
                  renderDrawer();
                },
              },
              [`主对话${counts.chat ? ` (${counts.chat})` : ''}`]
            ),
            h(
              'button',
              {
                className: 'agyn-scope-chip',
                'data-active': scopeFilter === 'side' ? '1' : '0',
                onClick: () => {
                  scopeFilter = 'side';
                  renderDrawer();
                },
              },
              [`侧边${counts.side ? ` (${counts.side})` : ''}`]
            ),
            counts.artifact > 0 || scopeFilter === 'artifact'
              ? h(
                  'button',
                  {
                    className: 'agyn-scope-chip',
                    'data-active': scopeFilter === 'artifact' ? '1' : '0',
                    onClick: () => {
                      scopeFilter = 'artifact';
                      renderDrawer();
                    },
                  },
                  [`文档 (${counts.artifact})`]
                )
              : null,
          ])
        : null;

    const filterBar = h('div', { className: 'agyn-filter-pills' }, [
      h(
        'button',
        {
          className: 'agyn-filter-chip',
          'data-active': filterColor === 'all' ? '1' : '0',
          onClick: () => {
            filterColor = 'all';
            renderDrawer();
          },
        },
        ['不限色']
      ),
      h(
        'button',
        {
          className: 'agyn-filter-chip',
          'data-active': filterColor === 'noted' ? '1' : '0',
          onClick: () => {
            filterColor = 'noted';
            renderDrawer();
          },
        },
        ['💬 有笔记']
      ),
      ...prefs.palette.map((c) =>
        h('button', {
          className: 'agyn-swatch-circle',
          'data-active': filterColor === c.id ? '1' : '0',
          title: `筛选：${c.hex}`,
          style: { backgroundColor: c.hex, width: '16px', height: '16px' },
          onClick: () => {
            filterColor = filterColor === c.id ? 'all' : c.id;
            renderDrawer();
          },
        })
      ),
    ]);

    const listContainer = h('div', { className: 'agyn-drawer-list' });
    populateListCards(listContainer, filtered);

    drawerEl = h(
      'aside',
      {
        className: 'agyn-drawer',
        onMousedown: (e) => e.stopPropagation(),
      },
      [
        h('div', { className: 'agyn-drawer-header' }, [
          h('div', { className: 'agyn-drawer-title' }, ['📒 AGY 高亮与笔记']),
          h('div', { className: 'agyn-drawer-header-actions' }, [
            h(
              'button',
              {
                className: 'agyn-icon-btn',
                title: '自定义色卡与默认高亮形态',
                onClick: () => openSettingsModal(),
              },
              ['⚙️ 色卡']
            ),
            h(
              'button',
              {
                className: 'agyn-icon-btn',
                title: '显示/隐藏正文右侧的页边笔记小气泡',
                onClick: () => {
                  prefs.showMarginBadges = !prefs.showMarginBadges;
                  savePrefs();
                  scheduleOverlayUpdate();
                  renderDrawer();
                },
              },
              [prefs.showMarginBadges ? '💬 页边:开' : '💬 页边:关']
            ),
            h(
              'button',
              {
                className: 'agyn-icon-btn',
                title: '复制 Markdown 汇总并同步写入本地 Markdown 文件',
                onClick: () => {
                  const exportTarget = activeTab === 'current' ? sortedCurrent : items;
                  const md = formatMarkdownForItems(
                    exportTarget,
                    activeTab === 'current' ? ctx.convTitle : '全部会话'
                  );
                  navigator.clipboard?.writeText(md).catch(() => {});
                  sendToDaemon('export_md', { markdown: md });
                  showToast('已复制 Markdown 到剪贴板，并同步到本地文件');
                },
              },
              ['📥 导出']
            ),
            h(
              'button',
              {
                className: 'agyn-icon-btn',
                title: '关闭面板 (⌘+Shift+L)',
                onClick: () => toggleDrawer(false),
              },
              ['✕']
            ),
          ]),
        ]),
        h('div', { className: 'agyn-tabs' }, [
          h(
            'button',
            {
              className: 'agyn-tab',
              'data-active': activeTab === 'current' ? '1' : '0',
              onClick: () => {
                activeTab = 'current';
                renderDrawer();
              },
            },
            [`当前会话 (${sortedCurrent.length})`]
          ),
          h(
            'button',
            {
              className: 'agyn-tab',
              'data-active': activeTab === 'all' ? '1' : '0',
              onClick: () => {
                activeTab = 'all';
                renderDrawer();
              },
            },
            [`全部会话库 (${items.length})`]
          ),
        ]),
        h('div', { className: 'agyn-filters' }, [searchRow, scopeBar, filterBar]),
        listContainer,
        h('div', { className: 'agyn-drawer-footer' }, [
          h('span', { textContent: '点击已高亮文字可写备注/改形态' }),
          h('span', { textContent: '⌘+Shift+L 开关抽屉' }),
        ]),
      ]
    );

    rootEl.appendChild(drawerEl);
  }

  function buildSingleItemCard(item, { showSourceInline = false, groupAllUnloaded = false } = {}) {
    const hex = getItemHex(item);
    const styleObj = HIGHLIGHT_STYLES.find((s) => s.id === getItemStyle(item)) || HIGHLIGHT_STYLES[0];
    const isLoaded = resolvedAnchors.has(item.id);
    const isUnloadedInCurrent = activeTab === 'current' && !isLoaded;
    const kind = getEffectivePaneKind(item);
    const unloadedReason =
      kind === 'side' ? '面板未打开' : kind === 'artifact' ? '文档未打开' : '较早未加载';
    const timeStr = formatCompactTimestamp(item.createdAt);

    const metaLeftText =
      activeTab === 'all'
        ? `📁 ${item.convTitle || '会话'} · ${formatItemSourceLabel(item, true)}`
        : showSourceInline
          ? `${styleObj.name} · ${formatItemSourceLabel(item, true)}`
          : styleObj.name;

    const card = h(
      'div',
      {
        className: 'agyn-item-card',
        'data-unloaded': isUnloadedInCurrent ? '1' : '0',
        onClick: () => jumpToItem(item),
      },
      [
        h('div', { className: 'agyn-item-meta' }, [
          h(
            'span',
            {
              className: 'agyn-item-conv',
              title: `${hex} · ${metaLeftText}`,
            },
            [
              h('span', { className: 'agyn-item-dot', style: { backgroundColor: hex } }),
              h('span', { textContent: metaLeftText }),
            ]
          ),
          h('span', { className: 'agyn-item-meta-right' }, [
            isUnloadedInCurrent && !groupAllUnloaded
              ? h('span', { className: 'agyn-unloaded-pill', textContent: unloadedReason })
              : null,
            h('span', { textContent: timeStr }),
          ]),
        ]),
        h('div', {
          className: 'agyn-item-quote',
          style: { borderLeftColor: hex },
          textContent: item.quote,
        }),
        item.note && item.note.trim()
          ? h('div', { className: 'agyn-item-note', textContent: `💡 ${item.note.trim()}` })
          : null,
        h('div', { className: 'agyn-item-footer' }, [
          h(
            'button',
            {
              className: 'agyn-icon-btn',
              title: '编辑颜色、形态或想法备注',
              onClick: (e) => {
                e.stopPropagation();
                openHighlightCard({ item, anchorRect: card.getBoundingClientRect(), focusNote: true });
              },
            },
            [item.note ? '✏️ 编辑' : '✍️ 想法']
          ),
          h(
            'button',
            {
              className: 'agyn-icon-btn',
              title: '复制原文与笔记',
              onClick: (e) => {
                e.stopPropagation();
                copyItemMarkdown(item);
              },
            },
            ['📋 复制']
          ),
          h(
            'button',
            {
              className: 'agyn-icon-btn',
              title: '删除此条记录',
              onClick: (e) => {
                e.stopPropagation();
                deleteItem(item.id);
              },
            },
            ['🗑️']
          ),
        ]),
      ]
    );
    return card;
  }

  function populateListCards(container, list) {
    if (!list.length) {
      container.appendChild(
        h('div', {
          className: 'agyn-empty',
          textContent:
            items.length === 0
              ? '还没有高亮或笔记。\n在 AGY 对话或右侧文档中划选文字，点颜色即可一键高亮；点击已高亮处可补充备注。'
              : '当前筛选条件下没有匹配的记录。',
        })
      );
      return;
    }

    // Global library view ('all'): show conversation + side dialog name per card
    if (activeTab !== 'current') {
      for (const item of list) {
        container.appendChild(buildSingleItemCard(item, { showSourceInline: true }));
      }
      return;
    }

    // Current conversation view: Group by Dialog Name first (主对话 / 每个侧边对话框名称 / 文档), then list highlights!
    const groupMap = new Map();
    for (const item of list) {
      const info = getDialogGroupInfo(item);
      if (!groupMap.has(info.key)) {
        groupMap.set(info.key, {
          ...info,
          items: [],
          loadedCount: 0,
          latestAt: 0,
        });
      }
      const g = groupMap.get(info.key);
      g.items.push(item);
      if (resolvedAnchors.has(item.id)) g.loadedCount++;
      const ts = item.createdAt || 0;
      if (ts > g.latestAt) g.latestAt = ts;
    }

    const sortMode = prefs.drawerSort === 'document' ? 'document' : 'newest';
    const orderedGroups = Array.from(groupMap.values()).sort((a, b) => {
      const aHasLoaded = a.loadedCount > 0;
      const bHasLoaded = b.loadedCount > 0;
      if (aHasLoaded !== bHasLoaded) return aHasLoaded ? -1 : 1;
      if (sortMode === 'document' && aHasLoaded && bHasLoaded) {
        if (a.kind === 'chat' && b.kind !== 'chat') return -1;
        if (b.kind === 'chat' && a.kind !== 'chat') return 1;
      }
      return b.latestAt - a.latestAt;
    });

    const unloadedItemsTotal = orderedGroups
      .filter((g) => g.loadedCount === 0)
      .reduce((acc, g) => acc + g.items.length, 0);
    let insertedUnloadedDivider = false;

    for (const group of orderedGroups) {
      const groupAllUnloaded = group.loadedCount === 0;
      if (groupAllUnloaded && !insertedUnloadedDivider) {
        insertedUnloadedDivider = true;
        container.appendChild(
          h('div', {
            className: 'agyn-list-divider',
            textContent: `其他面板 / 暂未加载 (${unloadedItemsTotal})`,
          })
        );
      }

      const isCollapsed = collapsedDialogGroups.has(group.key);
      const statusLabel = groupAllUnloaded
        ? group.kind === 'side'
          ? '未打开'
          : group.kind === 'artifact'
            ? '文档未开'
            : '未加载'
        : '';

      const groupBody = h(
        'div',
        {
          className: 'agyn-dialog-group-body',
          style: { display: isCollapsed ? 'none' : 'flex' },
        },
        isCollapsed
          ? []
          : group.items.map((it) => buildSingleItemCard(it, { showSourceInline: false, groupAllUnloaded }))
      );

      const groupHead = h(
        'button',
        {
          className: 'agyn-dialog-group-head',
          title: '点击展开/折叠该对话框的高亮内容',
          onClick: () => {
            if (collapsedDialogGroups.has(group.key)) {
              collapsedDialogGroups.delete(group.key);
            } else {
              collapsedDialogGroups.add(group.key);
            }
            const nextCollapsed = collapsedDialogGroups.has(group.key);
            caretEl.textContent = nextCollapsed ? '▸' : '▾';
            groupBody.style.display = nextCollapsed ? 'none' : 'flex';
            if (!nextCollapsed && groupBody.childElementCount === 0) {
              for (const it of group.items) {
                groupBody.appendChild(buildSingleItemCard(it, { showSourceInline: false, groupAllUnloaded }));
              }
            }
          },
        },
        []
      );

      const caretEl = h('span', { className: 'agyn-dialog-caret', textContent: isCollapsed ? '▸' : '▾' });
      groupHead.appendChild(
        h('span', { className: 'agyn-dialog-group-title-wrap' }, [
          caretEl,
          h('span', { textContent: `${group.icon} ${group.headerTitle}` }),
        ])
      );
      groupHead.appendChild(
        h('span', { className: 'agyn-dialog-group-badges' }, [
          statusLabel ? h('span', { className: 'agyn-unloaded-pill', textContent: statusLabel }) : null,
          h('span', { className: 'agyn-dialog-count', textContent: `${group.items.length}` }),
        ])
      );

      container.appendChild(
        h(
          'div',
          {
            className: 'agyn-dialog-group',
            'data-unloaded': groupAllUnloaded ? '1' : '0',
          },
          [groupHead, groupBody]
        )
      );
    }
  }

  // Global Event Listeners (scheduled at 105ms so agy-bookmarks' 90ms capsule renders first for zero overlap!)
  document.addEventListener(
    'mouseup',
    (e) => {
      if (e.target && e.target.closest && e.target.closest(`#${ROOT_ID}`)) return;
      if (e.target && isForeignPluginUi(e.target)) return;

      setTimeout(() => {
        const snap = captureCurrentSelection();
        if (snap) {
          closePopover();
          showSelectionBar(snap);
          return;
        }
        hideSelectionBar();

        const hit = findHighlightAtPoint(e.clientX, e.clientY);
        if (hit) {
          openHighlightCard({ item: hit.item, anchorRect: hit.rect });
        } else if (popoverEl && !e.target?.closest?.(`#${ROOT_ID}`)) {
          closePopover();
        }
      }, 105);
    },
    { signal }
  );

  document.addEventListener(
    'mousedown',
    (e) => {
      if (e.target && e.target.closest && e.target.closest(`#${ROOT_ID}`)) return;
      hideSelectionBar();
    },
    { signal }
  );

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && settingsModalOpen) {
        e.preventDefault();
        closeSettingsModal();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.code === 'KeyL') {
        e.preventDefault();
        toggleDrawer();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.code === 'KeyN') {
        const snap = captureCurrentSelection() || pendingSelection;
        if (snap) {
          e.preventDefault();
          hideSelectionBar();
          const created = createOrUpdateFromSnapshot(snap, prefs.defaultColor, prefs.defaultStyle, '');
          window.getSelection()?.removeAllRanges();
          if (created) {
            openHighlightCard({ item: created, anchorRect: snap.lastRect, focusNote: true });
          }
        }
        return;
      }

      if (e.altKey && !e.metaKey && !e.ctrlKey && /^Digit[1-9]$/.test(e.code)) {
        const snap = captureCurrentSelection();
        if (snap) {
          e.preventDefault();
          const idx = Number(e.code.slice(5)) - 1;
          const color = prefs.palette[idx];
          if (color) {
            createOrUpdateFromSnapshot(snap, color.id, prefs.defaultStyle, '');
            hideSelectionBar();
            window.getSelection()?.removeAllRanges();
          }
        }
      }
    },
    { signal }
  );

  document.addEventListener(
    'scroll',
    (e) => {
      if (e.target && e.target.closest && e.target.closest(`#${ROOT_ID}`)) return;
      hideSelectionBar();
      scheduleOverlayUpdate();
    },
    { capture: true, passive: true, signal }
  );

  window.addEventListener(
    'resize',
    () => {
      scheduleReanchor(90);
    },
    { passive: true, signal }
  );

  const OWN_IDS = new Set([ROOT_ID, GEOM_CHAT_ID, GEOM_AUX_ID, STYLE_ID, DYN_STYLE_ID]);

  function isOwnOrPluginNode(node) {
    if (!node) return false;
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el) return false;
    if (el.id && OWN_IDS.has(el.id)) return true;
    return Boolean(
      el.closest?.(
        `#${ROOT_ID}, #${GEOM_CHAT_ID}, #${GEOM_AUX_ID}, #${STYLE_ID}, #${DYN_STYLE_ID}, [data-agy-bm-root], [data-agy-powertools-root]`
      )
    );
  }

  function isEditableInputNode(node) {
    if (!node) return false;
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el || typeof el.closest !== 'function') return false;
    return Boolean(
      el.closest(
        'textarea, input, select, [contenteditable="true"], [data-testid="agent-input-box"], [data-testid="side-question-tab-composer"]'
      )
    );
  }

  // 1. Theme MutationObserver: ONLY watches <html> and <body> own attributes (NO subtree!)
  let lastDarkState = isDarkMode();
  const THEME_ATTRS = ['class', 'data-theme', 'data-color-mode', 'data-agy-theme', 'style'];
  const themeObserver = new MutationObserver(() => {
    const nextDark = isDarkMode();
    if (nextDark === lastDarkState) return;
    lastDarkState = nextDark;
    const darkAttr = nextDark ? '1' : '0';
    if (rootEl) rootEl.setAttribute('data-agyn-dark', darkAttr);
    if (geomChatEl) geomChatEl.setAttribute('data-agyn-dark', darkAttr);
    if (geomAuxEl) geomAuxEl.setAttribute('data-agyn-dark', darkAttr);
    scheduleReanchor(60);
  });

  if (document.documentElement) {
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: THEME_ATTRS,
    });
  }
  if (document.body) {
    themeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: THEME_ATTRS,
    });
  }

  // 2. Content MutationObserver: ONLY watches active chat / side-question / artifact scroll containers'
  // childList & characterData (NO class or attribute observation!)
  const contentObserver = new MutationObserver((mutations) => {
    let relevant = false;
    for (const m of mutations) {
      if (isOwnOrPluginNode(m.target) || isEditableInputNode(m.target)) continue;
      if (m.type === 'childList') {
        const changed = [...m.addedNodes, ...m.removedNodes];
        if (changed.length === 0) continue;
        if (changed.every((n) => isOwnOrPluginNode(n) || isEditableInputNode(n))) {
          continue;
        }
      }
      relevant = true;
      break;
    }
    if (relevant) {
      scheduleReanchor(180);
    }
  });

  // 3. Shallow Shell Observer (subtree: false!) to immediately rebind when right Side Question / Artifact pane opens/closes
  let observedContentTargets = [];
  let observedShellTargets = [];

  const shellObserver = new MutationObserver(() => {
    if (syncObservedContainers()) {
      scheduleReanchor(60);
    }
  });

  function syncObservedContainers() {
    const nextTargets = [];
    const chatRoot = getChatScrollRoot();
    if (chatRoot && chatRoot !== document.body && chatRoot !== document.documentElement) {
      nextTargets.push(chatRoot);
    }
    const auxRoot = getSidePaneScrollRoot();
    if (auxRoot && auxRoot !== document.body && !nextTargets.includes(auxRoot)) {
      nextTargets.push(auxRoot);
    }
    if (nextTargets.length === 0) {
      const fallback = document.querySelector('[data-testid="conversation-view"], main');
      if (fallback) nextTargets.push(fallback);
    }

    const sameContent =
      nextTargets.length === observedContentTargets.length &&
      nextTargets.every((el, idx) => el === observedContentTargets[idx] && el.isConnected);

    if (!sameContent) {
      contentObserver.disconnect();
      observedContentTargets = nextTargets;
      for (const target of observedContentTargets) {
        contentObserver.observe(target, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      }
    }

    const nextShells = [];
    const auxSplit = document.querySelector('[data-testid="aux-pane-split"]');
    if (auxSplit) {
      nextShells.push(auxSplit);
      if (auxSplit.children[0]) nextShells.push(auxSplit.children[0]);
      if (auxSplit.children[2]) nextShells.push(auxSplit.children[2]);
    }
    const sameShells =
      nextShells.length === observedShellTargets.length &&
      nextShells.every((el, idx) => el === observedShellTargets[idx] && el.isConnected);

    if (!sameShells) {
      shellObserver.disconnect();
      observedShellTargets = nextShells;
      for (const sh of observedShellTargets) {
        shellObserver.observe(sh, { childList: true });
      }
    }

    return !sameContent;
  }

  const routeInterval = setInterval(() => {
    const containersChanged = syncObservedContainers();
    const ctx = getActiveConversationContext();
    const snap = `${ctx.convKey}|${ctx.convTitle}|${location.search || ''}`;
    if (snap !== lastRouteSnapshot) {
      lastRouteSnapshot = snap;
      hideSelectionBar();
      closePopover();
      scheduleReanchor(60);
      renderDrawerIfOpen();
    } else if (containersChanged) {
      scheduleReanchor(60);
    }
  }, 600);

  // 100% Zero-Residue Teardown
  window.__agyNotesTeardown = function (clearLocalCache = false) {
    try {
      abortController.abort();
    } catch (_) {}
    try {
      themeObserver.disconnect();
    } catch (_) {}
    try {
      contentObserver.disconnect();
    } catch (_) {}
    try {
      shellObserver.disconnect();
    } catch (_) {}
    clearInterval(routeInterval);
    if (reanchorTimer) clearTimeout(reanchorTimer);
    if (flashTimer) clearTimeout(flashTimer);
    if (overlayRaf) cancelAnimationFrame(overlayRaf);

    clearCssHighlights();

    document.getElementById(ROOT_ID)?.remove();
    document.getElementById(GEOM_CHAT_ID)?.remove();
    document.getElementById(GEOM_AUX_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(DYN_STYLE_ID)?.remove();

    if (clearLocalCache) {
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(PREFS_KEY);
      } catch (_) {}
    }

    delete window.__agyNotesReceive;
    delete window.__agyNotesTeardown;
    delete window.__AGY_NOTES_ACTIVE__;
    return 'TEARDOWN_OK';
  };

  // Boot!
  window.__AGY_NOTES_ACTIVE__ = true;
  injectStyles();
  ensureRoot();
  reanchorAll();
  sendToDaemon('hello', {});
})();
