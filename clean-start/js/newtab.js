(function () {
  'use strict';

  /* ---------------- 常量 ---------------- */

  const ENGINES = [
    { id: 'bing', name: '必应', bang: 'b', url: 'https://www.bing.com/search?q=%s' },
    { id: 'google', name: '谷歌', bang: 'g', url: 'https://www.google.com/search?q=%s' },
    { id: 'baidu', name: '百度', bang: 'bd', url: 'https://www.baidu.com/s?wd=%s' },
    { id: 'ddg', name: 'DuckDuckGo', bang: 'd', url: 'https://duckduckgo.com/?q=%s' }
  ];

  const DEFAULT_LINKS = [
    { name: '哔哩哔哩', url: 'https://www.bilibili.com' },
    { name: 'GitHub', url: 'https://github.com' }
  ];

  const THEMES = ['system', 'light', 'dark', 'liquid'];
  const LAYOUTS = ['grid', 'list', 'compact'];

  const DEFAULT_SETTINGS = {
    engine: 'baidu',
    customEngine: '',
    bgMode: 'default',
    bgColor: '#1b2621',
    veil: 25,
    veilFocus: 55,
    spotSize: 520,
    spotColor: '#ffffff',
    spotOn: true,
    clockScale: 1,
    stageShift: 0,
    clockColor: '',
    dockIcon: 40,
    showClock: true,
    theme: 'system',
    layout: 'grid',
    dockCount: 9,
    focusMode: false,
    reduceMotion: false,
    bgPlay: false,
    bgRotate: 30
  };

  const SWATCHES = [
    '#1b2621', '#0f1720', '#1c1a24', '#241a1a', '#101010',
    '#2b3a30', '#12303a', '#3a2b1e', '#2a1f3a', '#403030'
  ];

  const LETTER_COLORS = [
    '#8FB8FF', '#7FE0B8', '#F0B27A', '#F49AC1', '#B9A6FF',
    '#7FD1E8', '#E8CE7F', '#A8D98A', '#FF9E9E'
  ];

  const KEY_SETTINGS = 'cs_settings';
  const KEY_LINKS = 'cs_links';
  const KEY_BG = 'cs_bg_image';
  const KEY_BG_SLIDES = 'cs_bg_slides';
  // 应用版本：与 manifest.json / package.json 的 version 保持一致（tests/static.js 会校验三处相同）
  const APP_VERSION = '1.2.0';

  const MAX_LINKS = 200;
  // 本机多图轮播：最多 12 张，单张压缩后 base64 上限 4MB；导入上限须容纳自己导出的备份
  const MAX_SLIDES = 12;
  const MAX_SLID_DATAURL = 4 * 1024 * 1024;
  const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
  const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
  const DANGEROUS_SCHEME = /^(javascript|data|vbscript|file|blob|chrome|about)\s*:/i;
  const SAFE_DATA_IMAGE = /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  /* ---------------- 存储 ---------------- */

  const store = (function () {
    const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
    if (hasChrome) {
      return {
        get: function (keys) { return chrome.storage.local.get(keys); },
        set: function (obj) { return chrome.storage.local.set(obj); }
      };
    }
    return {
      get: function (keys) {
        const out = {};
        keys.forEach(function (k) {
          let raw = null;
          try { raw = localStorage.getItem(k); } catch (e) { raw = null; }
          if (raw) { try { out[k] = JSON.parse(raw); } catch (e) { /* ignore */ } }
        });
        return Promise.resolve(out);
      },
      set: function (obj) {
        Object.keys(obj).forEach(function (k) {
          try { localStorage.setItem(k, JSON.stringify(obj[k])); } catch (e) { /* ignore */ }
        });
        return Promise.resolve();
      }
    };
  }());

  function patch(key, value) {
    const obj = {};
    obj[key] = value;
    return obj;
  }

  // 返回是否写入成功：调用方（尤其导入）需要据此判断是否如实告知用户，
  // 不能让「写入失败」被当成「备份已导入」。
  function safeSet(obj) {
    return Promise.resolve(store.set(obj)).then(function () { return true; }).catch(function () {
      toast('本地存储写入失败，改动可能不会保留');
      return false;
    });
  }

  /* ---------------- 输入净化 ---------------- */

  function normalizeUrl(raw) {
    let s = String(raw || '').trim();
    if (!s || DANGEROUS_SCHEME.test(s)) { return ''; }
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
      if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(s)) {
        s = 'http://' + s;
      } else {
        s = 'https://' + s;
      }
    }
    return s;
  }

  // 唯一允许进入 href / location 的协议：http、https
  function safeHttpUrl(raw) {
    const s = normalizeUrl(raw);
    if (!s) { return ''; }
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') { return ''; }
      if (!u.hostname) { return ''; }
      return u.href;
    } catch (e) {
      return '';
    }
  }

  // 搜索模板保留原文，但强制 http(s) 且必须含 %s
  function safeTemplate(raw) {
    const s = String(raw || '').trim();
    if (!s || DANGEROUS_SCHEME.test(s) || s.indexOf('%s') === -1) { return ''; }
    if (!/^https?:\/\//i.test(s)) { return ''; }
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') { return ''; }
    } catch (e) {
      return '';
    }
    return s;
  }

  // 背景来源：http(s) 图片，或白名单内的 data:image（不含 SVG）
  function safeBgSource(raw) {
    const s = String(raw || '').trim();
    if (!s) { return ''; }
    if (SAFE_DATA_IMAGE.test(s)) { return s; }
    if (/^data:/i.test(s)) { return ''; }
    return safeHttpUrl(s);
  }

  function clampVeil(value) {
    const n = Number(value);
    if (!isFinite(n)) { return DEFAULT_SETTINGS.veil; }
    return Math.max(0, Math.min(70, Math.round(n)));
  }

  // 聚焦遮罩上限更高：二级面板下需要更深的压暗
  function clampVeilFocus(value) {
    const n = Number(value);
    if (!isFinite(n)) { return DEFAULT_SETTINGS.veilFocus; }
    return Math.max(0, Math.min(85, Math.round(n)));
  }

  function clampDockCount(value) {
    const n = Number(value);
    if (!isFinite(n)) { return DEFAULT_SETTINGS.dockCount; }
    return Math.max(4, Math.min(20, Math.round(n)));
  }

  // 聚光灯范围：240–1200，按 20 对齐
  function clampSpotSize(value) {
    const n = Number(value);
    if (!isFinite(n)) { return DEFAULT_SETTINGS.spotSize; }
    return Math.max(240, Math.min(1200, Math.round(n / 20) * 20));
  }

  function safeHexColor(value, fallback) {
    const str = String(value || '').trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(str) ? str : fallback;
  }

  function hexToRgbTriplet(hex) {
    const m = /^#([0-9a-f]{6})$/.exec(safeHexColor(hex, DEFAULT_SETTINGS.spotColor));
    if (!m) { return '255, 255, 255'; }
    const n = parseInt(m[1], 16);
    return ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255);
  }

  // 时钟字号倍率：0.8–2.2，按 0.1 对齐
  function clampClockScale(value) {
    const n = Number(value);
    if (!isFinite(n)) { return DEFAULT_SETTINGS.clockScale; }
    return Math.max(0.8, Math.min(2.2, Math.round(n * 10) / 10));
  }

  // 时钟+搜索整体位移：-200–200，按 10 对齐
  function clampStageShift(value) {
    const n = Number(value);
    if (!isFinite(n)) { return DEFAULT_SETTINGS.stageShift; }
    return Math.max(-200, Math.min(200, Math.round(n / 10) * 10));
  }

  // 空串 = 跟随主题；其余必须是非空合法 hex，否则回退空串
  function safeOptionalHex(value) {
    const str = String(value === undefined || value === null ? '' : value).trim().toLowerCase();
    if (!str) { return ''; }
    return /^#[0-9a-f]{6}$/.test(str) ? str : '';
  }

  // 底部图标边长：32–64，按 2 对齐
  function clampDockIcon(value) {
    const n = Number(value);
    if (!isFinite(n)) { return DEFAULT_SETTINGS.dockIcon; }
    return Math.max(32, Math.min(64, Math.round(n / 2) * 2));
  }

  // 轮播间隔：5–300 秒，按 5 秒对齐
  function clampRotate(value) {
    const n = Number(value);
    if (!isFinite(n)) { return DEFAULT_SETTINGS.bgRotate; }
    return Math.max(5, Math.min(300, Math.round(n / 5) * 5));
  }

  function sanitizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const validIds = ENGINES.map(function (e) { return e.id; }).concat('custom');
    let engine = validIds.indexOf(src.engine) >= 0 ? src.engine : DEFAULT_SETTINGS.engine;
    const customEngine = safeTemplate(src.customEngine);
    if (engine === 'custom' && !customEngine) { engine = DEFAULT_SETTINGS.engine; }
    return {
      engine: engine,
      customEngine: customEngine,
      bgMode: ['image', 'color', 'default'].indexOf(src.bgMode) >= 0 ? src.bgMode : 'default',
      bgColor: /^#[0-9a-f]{6}$/i.test(String(src.bgColor || '')) ? src.bgColor : DEFAULT_SETTINGS.bgColor,
      veil: clampVeil(src.veil === undefined ? DEFAULT_SETTINGS.veil : src.veil),
      veilFocus: clampVeilFocus(src.veilFocus === undefined ? DEFAULT_SETTINGS.veilFocus : src.veilFocus),
      spotSize: clampSpotSize(src.spotSize === undefined ? DEFAULT_SETTINGS.spotSize : src.spotSize),
      spotColor: safeHexColor(src.spotColor, DEFAULT_SETTINGS.spotColor),
      spotOn: src.spotOn === undefined ? true : !!src.spotOn,
      clockScale: clampClockScale(src.clockScale === undefined ? DEFAULT_SETTINGS.clockScale : src.clockScale),
      stageShift: clampStageShift(src.stageShift === undefined ? DEFAULT_SETTINGS.stageShift : src.stageShift),
      clockColor: safeOptionalHex(src.clockColor),
      dockIcon: clampDockIcon(src.dockIcon === undefined ? DEFAULT_SETTINGS.dockIcon : src.dockIcon),
      showClock: src.showClock === undefined ? true : !!src.showClock,
      theme: THEMES.indexOf(src.theme) >= 0 ? src.theme : DEFAULT_SETTINGS.theme,
      layout: LAYOUTS.indexOf(src.layout) >= 0 ? src.layout : DEFAULT_SETTINGS.layout,
      dockCount: clampDockCount(src.dockCount === undefined ? DEFAULT_SETTINGS.dockCount : src.dockCount),
      focusMode: src.focusMode === undefined ? false : !!src.focusMode,
      reduceMotion: src.reduceMotion === undefined ? false : !!src.reduceMotion,
      bgPlay: src.bgPlay === undefined ? false : !!src.bgPlay,
      bgRotate: clampRotate(src.bgRotate === undefined ? DEFAULT_SETTINGS.bgRotate : src.bgRotate)
    };
  }

  // 本机轮播图池：仅接受白名单位图 data URL，去重、限量、限单张体积；非法项静默丢弃
  function sanitizeSlides(raw) {
    if (!Array.isArray(raw)) { return []; }
    const out = [];
    const seen = Object.create(null);
    let total = 0;
    for (let i = 0; i < raw.length && out.length < MAX_SLIDES; i += 1) {
      const s = String(raw[i] || '').trim();
      if (!SAFE_DATA_IMAGE.test(s) || s.length > MAX_SLID_DATAURL || seen[s]) { continue; }
      if (total + s.length > MAX_SLIDES * MAX_SLID_DATAURL) { continue; }
      seen[s] = true;
      total += s.length;
      out.push(s);
    }
    return out;
  }

  // 合并两组轮播图：保留先出现的顺序、去重、最多 MAX_SLIDES 张；任一侧非法项先经 sanitizeSlides 清洗
  function mergeSlides(existing, incoming) {
    const base = sanitizeSlides(existing);
    const extra = sanitizeSlides(incoming);
    for (let i = 0; i < extra.length && base.length < MAX_SLIDES; i += 1) {
      if (base.indexOf(extra[i]) < 0) { base.push(extra[i]); }
    }
    return base;
  }

  function sanitizeLinks(raw) {
    if (!Array.isArray(raw)) { return null; }
    const seen = Object.create(null);
    const out = [];
    for (let i = 0; i < raw.length && out.length < MAX_LINKS; i += 1) {
      const item = raw[i];
      if (!item || typeof item !== 'object') { continue; }
      const url = safeHttpUrl(item.url);
      if (!url) { continue; }
      const fallback = hostOf(url);
      const name = String(item.name || '').trim().slice(0, 60) || fallback;
      let id = String(item.id || '');
      if (!/^[a-z0-9_-]{1,40}$/i.test(id) || seen[id]) { id = uid(); }
      seen[id] = true;
      const clean = { id: id, name: name, url: url };
      // 是否固定到底部 dock：旧数据没有该字段时视为固定
      clean.pinned = item.pinned === undefined ? true : !!item.pinned;
      // 自定义颜色：仅接受 6 位 hex；自定义图标：仅接受白名单内位图 data URL（拒绝 http(s) 与 SVG）
      if (/^#[0-9a-f]{6}$/i.test(String(item.color || ''))) { clean.color = item.color; }
      if (SAFE_DATA_IMAGE.test(String(item.icon || ''))) { clean.icon = item.icon; }
      // 收纳夹（分组）名称：去空格、限长 20；空串视为不分组
      const group = typeof item.group === 'string' ? item.group.trim().slice(0, 20) : '';
      if (group) { clean.group = group; }
      out.push(clean);
    }
    return out;
  }

  /* ---------------- 状态 ---------------- */

  const state = {
    settings: sanitizeSettings(null),
    bgImage: '',
    bgSlides: [],
    links: []
  };

  let dragEl = null;
  let dragRects = [];
  let editingId = null;
  let editingColor = '';
  let editingIcon = '';
  let focusExpanded = false;
  let savingLink = false;
  let importing = false;
  let pendingConfirm = null;
  // 聚焦遮罩的两个触发源互相独立，避免搜索框失焦把面板的遮罩一起关掉。
  // armed：首屏的自动聚焦是程序化聚焦，不算用户意图；用户真的动过鼠标 / 键盘后才允许触发。
  let focusVeilArmed = false;
  let panelVeilOpen = false;
  let toastTimer = null;
  let toastHideTimer = null;
  let settingsTimer = null;
  const layerTimers = new WeakMap();
  const layerStack = [];
  // dock 与面板各自维护一份 id → 元素 的缓存，保证 keyed 复用互不干扰
  const dockTiles = new Map();
  const panelTiles = new Map();
  // 面板里折叠起来的收纳夹（组名 → true），仅本页内存，不持久化
  const collapsedHolds = new Map();
  let slideTimer = null;

  const root = document.documentElement;
  const systemDarkMql = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const reduceMotionMql = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  /* ---------------- DOM ---------------- */

  function $(id) { return document.getElementById(id); }

  const bgLayer = $('bg-layer');
  const bgVeil = $('bg-veil');
  const clockBlock = $('clock-block');
  const clock = $('clock');
  const clockTime = $('clock-time');
  const clockDate = $('clock-date');
  const searchForm = $('search-form');
  const searchInput = $('search-input');
  const engineBtn = $('engine-btn');
  const engineName = $('engine-name');
  const engineMenu = $('engine-menu');
  const calcResult = $('calc-result');
  const calcCopy = $('calc-copy');
  const grid = $('grid');
  const dockAll = $('dock-all');
  const dockPanel = $('dock-panel');
  const dockPanelClose = $('dock-panel-close');
  const dockPanelCard = dockPanel.querySelector('.dock-panel-card');
  const panelGrid = $('panel-grid');
  const panelGroups = $('panel-groups');
  const emptyTip = $('empty-tip');
  const focusToggleBtn = $('focus-toggle-btn');
  const settingsBtn = $('settings-btn');
  const drawer = $('drawer');
  const drawerBody = drawer.querySelector('.drawer-body');
  const drawerGroups = drawerBody.querySelectorAll('details.group');
  const drawerScrim = $('drawer-scrim');
  const drawerClose = $('drawer-close');
  const themeChoices = $('theme-choices');
  const engineChoices = $('engine-choices');
  const engineCustom = $('engine-custom');
  const engineCustomSave = $('engine-custom-save');
  const bgTabs = $('bg-tabs');
  const bgPreview = $('bg-preview');
  const bgPreviewImg = $('bg-preview-img');
  const bgPreviewKind = $('bg-preview-kind');
  const bgPreviewClear = $('bg-preview-clear');
  const bgImagePanel = $('bg-image-panel');
  const bgPoolPanel = $('bg-pool-panel');
  const bgColorPanel = $('bg-color-panel');
  const bgUpload = $('bg-upload');
  const bgFile = $('bg-file');
  const bgUrl = $('bg-url');
  const bgUrlApply = $('bg-url-apply');
  const bgClear = $('bg-clear');
  const bgPlay = $('bg-play');
  const bgRotateRange = $('bg-rotate-range');
  const bgRotateValue = $('bg-rotate-value');
  const bgSlidesEl = $('bg-slides');
  const swatchesEl = $('swatches');
  const bgColor = $('bg-color');
  const veilRange = $('veil-range');
  const veilValue = $('veil-value');
  const veilRow = document.querySelector('.veil-row');
  const veilFocusRow = $('veil-focus-row');
  const veilFocusRange = $('veil-focus-range');
  const veilFocusValue = $('veil-focus-value');
  const spotSizeRange = $('spot-size-range');
  const spotSizeValue = $('spot-size-value');
  const spotColor = $('spot-color');
  const spotToggle = $('spot-toggle');
  const clockScaleRange = $('clock-scale-range');
  const clockScaleValue = $('clock-scale-value');
  const stageShiftRange = $('stage-shift-range');
  const stageShiftValue = $('stage-shift-value');
  const clockColor = $('clock-color');
  const clockColorReset = $('clock-color-reset');
  const dockIconRange = $('dock-icon-range');
  const dockIconValue = $('dock-icon-value');
  const dockCountRange = $('dock-count-range');
  const dockCountValue = $('dock-count-value');
  const clockToggle = $('clock-toggle');
  const focusToggle = $('focus-toggle');
  const motionToggle = $('motion-toggle');
  const layoutTabs = $('layout-tabs');
  const dataExport = $('data-export');
  const dataImport = $('data-import');
  const dataFile = $('data-file');
  const dataReset = $('data-reset');
  const importMergeBg = $('import-merge-bg');
  const linkModal = $('link-modal');
  const linkModalTitle = $('link-modal-title');
  const linkName = $('link-name');
  const linkUrl = $('link-url');
  const linkColor = $('link-color');
  const linkColorReset = $('link-color-reset');
  const linkPinned = $('link-pinned');
  const linkGroup = $('link-group');
  const groupHint = $('group-hint');
  const iconUpload = $('icon-upload');
  const iconFile = $('icon-file');
  const iconReset = $('icon-reset');
  const iconStatus = $('icon-status');
  const linkCancel = $('link-cancel');
  const linkSave = $('link-save');
  const confirmModal = $('confirm-modal');
  const confirmText = $('confirm-text');
  const confirmCancel = $('confirm-cancel');
  const confirmOk = $('confirm-ok');
  const toastEl = $('toast');
  const appVersionEl = $('app-version');

  /* ---------------- 工具 ---------------- */

  function uid() {
    return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function hashStr(str) {
    let h = 0;
    for (let i = 0; i < str.length; i += 1) { h = (h * 31 + str.charCodeAt(i)) >>> 0; }
    return h;
  }

  function looksLikeUrl(value) {
    const s = String(value || '').trim();
    if (!s || /\s/.test(s) || DANGEROUS_SCHEME.test(s)) { return false; }
    if (/^https?:\/\//i.test(s)) { return true; }
    if (/^localhost(:\d+)?(\/|$)/i.test(s)) { return true; }
    if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(s)) { return true; }
    if (/^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(s) && /\.[a-z]{2,}/i.test(s)) { return true; }
    return false;
  }

  function hostOf(url) {
    try {
      return new URL(normalizeUrl(url)).hostname.replace(/^www\./i, '') || '站点';
    } catch (e) {
      return '站点';
    }
  }

  function faviconOf(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') { return ''; }
      return u.origin + '/favicon.ico';
    } catch (e) {
      return '';
    }
  }

  function initialOf(link) {
    const name = String(link.name || '').trim();
    if (name) { return name.charAt(0).toUpperCase(); }
    return hostOf(link.url).charAt(0).toUpperCase();
  }

  function prefersReducedMotion() {
    return !!(state.settings.reduceMotion || (reduceMotionMql && reduceMotionMql.matches));
  }

  /* ---------------- 算式计算（自写词法 + 递归下降，禁止 eval / new Function） ---------------- */

  function formatCalc(n) {
    if (!isFinite(n)) { return ''; }
    if (Number.isInteger(n)) { return String(n); }
    return String(parseFloat(n.toPrecision(12)));
  }

  // 只接受 0-9 . + - * / % ^ ( ) 空格，长度 ≤ 60，必须同时含数字与至少一个运算符。
  // 返回数字，或在非法语法 / 除零 / NaN / Infinity / 超限时返回 null。
  function calcExpression(raw) {
    const src = String(raw || '').trim();
    if (!src || src.length > 60) { return null; }
    if (!/^[0-9.+\-*/%^() ]+$/.test(src)) { return null; }
    if (!/[0-9]/.test(src)) { return null; }
    if (!/[+\-*/%^]/.test(src)) { return null; }

    // 词法分析
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src.charAt(i);
      if (ch === ' ') { i += 1; continue; }
      if (/[0-9.]/.test(ch)) {
        let j = i;
        while (j < src.length && /[0-9.]/.test(src.charAt(j))) { j += 1; }
        const lit = src.slice(i, j);
        if (lit === '.' || lit.indexOf('.') !== lit.lastIndexOf('.')) { return null; }
        const num = Number(lit);
        if (!isFinite(num)) { return null; }
        tokens.push({ t: 'num', v: num });
        i = j;
        continue;
      }
      if ('+-*/%^()'.indexOf(ch) >= 0) {
        tokens.push({ t: ch });
        i += 1;
        continue;
      }
      return null;
    }
    if (!tokens.length || tokens.length > 64) { return null; }

    let pos = 0;
    function peek() { return tokens[pos] ? tokens[pos].t : null; }

    function parseExpr() {
      let v = parseTerm();
      if (v === null) { return null; }
      while (peek() === '+' || peek() === '-') {
        const op = tokens[pos].t; pos += 1;
        const r = parseTerm();
        if (r === null) { return null; }
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }

    function parseTerm() {
      let v = parseUnary();
      if (v === null) { return null; }
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        const op = tokens[pos].t; pos += 1;
        const r = parseUnary();
        if (r === null) { return null; }
        if (op === '*') { v = v * r; }
        else if (op === '/') { if (r === 0) { return null; } v = v / r; }
        else { if (r === 0) { return null; } v = v % r; }
      }
      return v;
    }

    function parseUnary() {
      if (peek() === '+') { pos += 1; return parseUnary(); }
      if (peek() === '-') { pos += 1; const v = parseUnary(); return v === null ? null : -v; }
      return parsePower();
    }

    function parsePower() {
      const base = parsePrimary();
      if (base === null) { return null; }
      if (peek() === '^') {
        pos += 1;
        const exp = parseUnary();
        if (exp === null) { return null; }
        const r = Math.pow(base, exp);
        if (!isFinite(r)) { return null; }
        return r;
      }
      return base;
    }

    function parsePrimary() {
      const tok = tokens[pos];
      if (!tok) { return null; }
      if (tok.t === 'num') { pos += 1; return tok.v; }
      if (tok.t === '(') {
        pos += 1;
        const v = parseExpr();
        if (v === null) { return null; }
        if (peek() !== ')') { return null; }
        pos += 1;
        return v;
      }
      return null;
    }

    const result = parseExpr();
    if (result === null || pos !== tokens.length) { return null; }
    if (!isFinite(result)) { return null; }
    return result;
  }

  function copyCalcResult(value) {
    const text = formatCalc(value);
    if (!text) { return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast('结果已复制：' + text);
      }).catch(function () {
        toast('计算结果：' + text);
      });
    } else {
      toast('计算结果：' + text);
    }
  }

  function engineByBang(bang) {
    const b = String(bang || '').toLowerCase();
    if (!b) { return null; }
    for (let i = 0; i < ENGINES.length; i += 1) {
      if (ENGINES[i].bang === b) { return ENGINES[i]; }
    }
    if (b === 'c') {
      const custom = safeTemplate(state.settings.customEngine);
      if (custom) { return { id: 'custom', name: '自定义', url: custom }; }
    }
    return null;
  }

  function toast(msg) {
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    toastEl.textContent = msg;
    toastEl.hidden = false;
    requestAnimationFrame(function () { toastEl.classList.add('show'); });
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('show');
      toastHideTimer = setTimeout(function () { toastEl.hidden = true; }, 240);
    }, 1900);
  }

  /* ---------------- 弹层：焦点移入 / 焦点限制 / 关闭后归还 ---------------- */

  function focusableIn(el) {
    return Array.prototype.filter.call(el.querySelectorAll(FOCUSABLE), function (node) {
      return !node.hidden
        && !node.closest('[hidden]')
        && !node.closest('details:not([open])')
        && node.getAttribute('aria-hidden') !== 'true';
    });
  }

  function openLayer(el) {
    clearTimeout(layerTimers.get(el));
    el.hidden = false;
    requestAnimationFrame(function () { el.classList.add('open'); });
    scheduleLensAlign();
    layerStack.push({ el: el, prev: document.activeElement });
    const target = el.querySelector('[data-autofocus]') || focusableIn(el)[0];
    if (target) {
      setTimeout(function () {
        const top = layerStack[layerStack.length - 1];
        if (!el.hidden && top && top.el === el) { target.focus(); }
      }, 40);
    }
  }

  function closeLayer(el) {
    clearTimeout(layerTimers.get(el));
    el.classList.remove('open');
    let rec = null;
    for (let i = layerStack.length - 1; i >= 0; i -= 1) {
      if (layerStack[i].el === el) { rec = layerStack.splice(i, 1)[0]; break; }
    }
    layerTimers.set(el, setTimeout(function () { el.hidden = true; }, 240));
    scheduleLensAlign();
    if (rec && rec.prev && rec.prev !== document.body && document.contains(rec.prev)) {
      try { rec.prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  function openDrawer() {
    drawerScrim.hidden = false;
    requestAnimationFrame(function () { drawerScrim.classList.add('open'); });
    openLayer(drawer);
  }

  function closeDrawer() {
    drawerScrim.classList.remove('open');
    setTimeout(function () { drawerScrim.hidden = true; }, 240);
    closeLayer(drawer);
  }

  // 「所有捷径」面板：走 openLayer / closeLayer，自动获得焦点移入、焦点陷阱与关闭后归还
  function openDockPanel() {
    renderPanelGrid();
    dockAll.setAttribute('aria-expanded', 'true');
    openLayer(dockPanel);
    panelVeilOpen = true;
    syncFocusVeil();
  }

  function closeDockPanel() {
    dockAll.setAttribute('aria-expanded', 'false');
    closeLayer(dockPanel);
    panelVeilOpen = false;
    syncFocusVeil();
    // 面板里可能刚改过固定状态 / 顺序，回到一级时同步底栏
    renderDock();
  }

  function confirmAction(text, onOk) {
    confirmText.textContent = text;
    pendingConfirm = onOk;
    openLayer(confirmModal);
  }

  /* ---------------- 主题 ---------------- */

  function resolveScheme(theme) {
    if (theme === 'light') { return 'light'; }
    if (theme === 'dark' || theme === 'liquid') { return 'dark'; }
    return systemDarkMql && systemDarkMql.matches ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    const t = THEMES.indexOf(theme) >= 0 ? theme : DEFAULT_SETTINGS.theme;
    state.settings.theme = t;
    const scheme = resolveScheme(t);
    root.dataset.theme = t;
    root.dataset.scheme = scheme;
    root.style.colorScheme = scheme;
    syncThemePanel();
    updateGlassTint(true);
  }

  function syncThemePanel() {
    Array.prototype.forEach.call(themeChoices.querySelectorAll('.theme-radio'), function (radio) {
      radio.checked = radio.value === state.settings.theme;
    });
  }

<<<<<<< HEAD
  // 媒体查询监听器现在在 setupCleanup() 中设置和清理
=======
  if (systemDarkMql) {
    const onSystemChange = function () {
      if (state.settings.theme !== 'system') { return; }
      const scheme = resolveScheme('system');
      root.dataset.scheme = scheme;
      root.style.colorScheme = scheme;
    };
    if (systemDarkMql.addEventListener) { systemDarkMql.addEventListener('change', onSystemChange); }
    else if (systemDarkMql.addListener) { systemDarkMql.addListener(onSystemChange); }
  }
>>>>>>> recovered-history

  /* ---------------- 布局 / 动效 / 极简视图 ---------------- */

  function syncLayoutPanel() {
    if (!layoutTabs) { return; }
    Array.prototype.forEach.call(layoutTabs.querySelectorAll('[data-layout]'), function (chip) {
      const active = chip.dataset.layout === state.settings.layout;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function applyLayout() {
    const layout = LAYOUTS.indexOf(state.settings.layout) >= 0 ? state.settings.layout : DEFAULT_SETTINGS.layout;
    state.settings.layout = layout;
    root.dataset.layout = layout;
    syncLayoutPanel();
    scheduleLensAlign();
  }

  function syncMotionPanel() {
    if (motionToggle) { motionToggle.checked = !!state.settings.reduceMotion; }
  }

  function applyMotionPreference() {
    root.dataset.reduceMotion = state.settings.reduceMotion ? 'on' : 'off';
    syncMotionPanel();
  }

<<<<<<< HEAD
  // 媒体查询监听器现在在 setupCleanup() 中设置和清理
=======
  if (reduceMotionMql) {
    const onMotionChange = function () { applyMotionPreference(); };
    if (reduceMotionMql.addEventListener) { reduceMotionMql.addEventListener('change', onMotionChange); }
    else if (reduceMotionMql.addListener) { reduceMotionMql.addListener(onMotionChange); }
  }
>>>>>>> recovered-history

  // 极简模式：只持久化开关本身；是否展开每次新开标签页都回到一级（收起）
  function syncView() {
    const focusOn = !!state.settings.focusMode;
    root.dataset.focusMode = focusOn ? 'on' : 'off';
    const expanded = focusOn && focusExpanded;
    root.dataset.focusView = expanded ? 'expanded' : 'collapsed';
    if (focusToggleBtn) {
      focusToggleBtn.textContent = expanded ? '收起捷径' : '显示捷径';
      focusToggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }
    scheduleLensAlign();
  }

  function syncSettingsPanels() {
    if (clockToggle) { clockToggle.checked = !!state.settings.showClock; }
    if (focusToggle) { focusToggle.checked = !!state.settings.focusMode; }
    if (dockCountRange) { dockCountRange.value = String(state.settings.dockCount); }
    if (dockCountValue) { dockCountValue.textContent = String(state.settings.dockCount); }
    syncSpotlightPanel();
    syncClockPanel();
    syncDockIconPanel();
    syncMotionPanel();
    syncLayoutPanel();
  }

  function syncSpotlightPanel() {
    if (spotToggle) { spotToggle.checked = !!state.settings.spotOn; }
    if (spotSizeRange) {
      spotSizeRange.value = String(state.settings.spotSize);
      spotSizeRange.disabled = !state.settings.spotOn;
    }
    if (spotSizeValue) { spotSizeValue.textContent = state.settings.spotSize + 'px'; }
    if (spotColor) {
      spotColor.value = state.settings.spotColor;
      spotColor.disabled = !state.settings.spotOn;
    }
  }

  function syncClockPanel() {
    const s = state.settings;
    if (clockScaleRange) { clockScaleRange.value = String(s.clockScale); }
    if (clockScaleValue) { clockScaleValue.textContent = Math.round(s.clockScale * 100) + '%'; }
    if (stageShiftRange) { stageShiftRange.value = String(s.stageShift); }
    if (stageShiftValue) { stageShiftValue.textContent = s.stageShift + 'px'; }
    if (clockColor) { clockColor.value = s.clockColor || '#ffffff'; }
    if (clockColorReset) { clockColorReset.disabled = !s.clockColor; }
  }

  function syncDockIconPanel() {
    if (dockIconRange) { dockIconRange.value = String(state.settings.dockIcon); }
    if (dockIconValue) { dockIconValue.textContent = state.settings.dockIcon + 'px'; }
  }

  /* ---------------- 液态玻璃：壁纸主色 + 统一光源 ---------------- */

  // 一次解码同时拿到主色与原始尺寸：主色给玻璃染色，尺寸用于折射副本的视口对齐
  function inspectWallpaper(src) {
    return new Promise(function (resolve) {
      if (!src) { resolve(null); return; }
      const img = new Image();
      img.onload = function () {
        const info = { rgb: null, w: img.naturalWidth, h: img.naturalHeight };
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 24;
          canvas.height = 24;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(img, 0, 0, 24, 24);
            const data = ctx.getImageData(0, 0, 24, 24).data;
            let r = 0, g = 0, b = 0, n = 0;
            for (let i = 0; i < data.length; i += 4) {
              const lum = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
              if (lum < 22 || lum > 238) { continue; }
              r += data[i]; g += data[i + 1]; b += data[i + 2]; n += 1;
            }
            if (n) { info.rgb = [Math.round(r / n), Math.round(g / n), Math.round(b / n)]; }
          }
        } catch (e) {
          // 跨域图片会污染画布，getImageData 抛错；主色回退到主题色，尺寸仍可用
        }
        resolve(info);
      };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  let lastTintSrc = null;
  let wallpaperInfo = null;
  let lensFrame = null;
  let tintSeq = 0;

  // 折射副本必须和 #bg-layer 的 cover 计算对齐：先算出壁纸在视口中的实际绘制尺寸，
  // 再按每块玻璃在视口里的偏移减去，得到各自的 background-position。
  // 不使用 background-attachment: fixed —— 伪元素带 filter 时它会被降级成元素相对定位。
  function alignLens() {
    if (state.settings.theme !== 'liquid') { return; }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const src = state.settings.bgMode === 'image' ? safeBgSource(state.bgImage) : '';
    const info = wallpaperInfo;
    const exact = !!(src && info && info.w && info.h);

    if (exact) {
      // 聚焦遮罩会让 #bg-layer 整体 scale，折射副本必须同步放大，否则玻璃里的壁纸会和外部错位
      const zoom = root.dataset.focusVeil === 'on' ? 1.035 : 1;
      const scale = Math.max(vw / info.w, vh / info.h);
      const bw = info.w * scale * zoom;
      const bh = info.h * scale * zoom;
      const baseX = (vw - bw) / 2;
      const baseY = (vh - bh) / 2;
      root.style.setProperty('--lens-size', Math.round(bw) + 'px ' + Math.round(bh) + 'px');
      Array.prototype.forEach.call(document.querySelectorAll('.glass'), function (el) {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--lens-pos', (baseX - r.left).toFixed(1) + 'px ' + (baseY - r.top).toFixed(1) + 'px');
      });
    } else {
      root.style.setProperty('--lens-size', 'cover');
      Array.prototype.forEach.call(document.querySelectorAll('.glass'), function (el) {
        el.style.removeProperty('--lens-pos');
      });
    }
  }

  function scheduleLensAlign() {
    if (state.settings.theme !== 'liquid' || lensFrame !== null) { return; }
    lensFrame = requestAnimationFrame(function () { lensFrame = null; alignLens(); });
  }

  function updateGlassTint(force) {
    if (state.settings.theme !== 'liquid') { return; }
    const src = state.settings.bgMode === 'image' ? safeBgSource(state.bgImage) : '';
    if (!force && src === lastTintSrc) { scheduleLensAlign(); return; }
    lastTintSrc = src;
    // 轮播切换很快时，先发起的解码可能后完成：只认最后一次请求的结果，避免染色与当前壁纸错位
    const seq = ++tintSeq;
    inspectWallpaper(src).then(function (info) {
      if (seq !== tintSeq) { return; }
      wallpaperInfo = info;
      root.style.setProperty('--glass-tint', info && info.rgb ? info.rgb.join(', ') : '163, 230, 53');
      scheduleLensAlign();
    });
  }

  let lightFrame = null;
  let pointerX = 0;
  let pointerY = 0;

  function paintLight() {
    lightFrame = null;
    root.style.setProperty('--light-x', Math.round(pointerX) + 'px');
    root.style.setProperty('--light-y', Math.round(pointerY) + 'px');
  }

  // 聚光灯的范围与颜色写进 CSS 变量，.light-layer 的两层 radial-gradient 都读它们
  function applySpotlight() {
    const s = state.settings;
    root.style.setProperty('--spot-size', clampSpotSize(s.spotSize) + 'px');
    root.style.setProperty('--spot-rgb', hexToRgbTriplet(s.spotColor));
    root.dataset.spot = s.spotOn ? 'on' : 'off';
    const off = !s.spotOn;
    if (spotSizeRange) { spotSizeRange.disabled = off; }
    if (spotColor) { spotColor.disabled = off; }
  }

  // 时钟字号倍率 + 整体位移 + 自定义颜色
  function applyClock() {
    const s = state.settings;
    root.style.setProperty('--clock-scale', String(clampClockScale(s.clockScale)));
    root.style.setProperty('--stage-shift', clampStageShift(s.stageShift) + 'px');
    const tint = !!s.clockColor;
    root.dataset.clockTint = tint ? 'on' : 'off';
    if (tint) { root.style.setProperty('--clock-color', s.clockColor); }
    else { root.style.removeProperty('--clock-color'); }
    // stage 位移会带着搜索框这块玻璃移动，折射副本必须重算
    scheduleLensAlign();
  }

  // 底部快捷图标边长；dock 图标不是 .glass，不需要重算折射
  function applyDockIcon() {
    root.style.setProperty('--dock-icon', clampDockIcon(state.settings.dockIcon) + 'px');
  }

  window.addEventListener('pointermove', function (e) {
    if (state.settings.theme !== 'liquid' || !state.settings.spotOn || prefersReducedMotion()) { return; }
    pointerX = e.clientX;
    pointerY = e.clientY;
    if (lightFrame === null) { lightFrame = requestAnimationFrame(paintLight); }
  }, { passive: true });

  // 视口变化或页面滚动后，折射副本的原点必须重新计算，否则会和壁纸错位
  // 切回这个标签页时重新对齐计时器，避免后台期间被节流的定时器立刻触发
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { scheduleSlide(); }
  });
  window.addEventListener('resize', scheduleLensAlign, { passive: true });
  window.addEventListener('scroll', scheduleLensAlign, { passive: true });
  // 层内滚动容器同理：卡片内容滚动后，里面每块玻璃的视口坐标都变了
  dockPanelCard.addEventListener('scroll', scheduleLensAlign, { passive: true });
  drawerBody.addEventListener('scroll', scheduleLensAlign, { passive: true });

  // 放大过渡期间每帧位置都在变，过渡结束后再对齐一次，避免停在中间态
  bgLayer.addEventListener('transitionend', function (e) {
    if (e.propertyName === 'transform') { scheduleLensAlign(); }
  });

  /* ---------------- 持久化（大图单独存，settings 轻量 + 防抖） ---------------- */

  function persistSettingsNow() {
    clearTimeout(settingsTimer);
    settingsTimer = null;
    return safeSet(patch(KEY_SETTINGS, state.settings));
  }

  function persistSettings() {
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(function () {
      settingsTimer = null;
      safeSet(patch(KEY_SETTINGS, state.settings));
    }, 150);
  }

  function persistLinks() { return safeSet(patch(KEY_LINKS, state.links)); }
  function persistBgImage(src) { return safeSet(patch(KEY_BG, src)); }
  function persistBgSlides() { return safeSet(patch(KEY_BG_SLIDES, state.bgSlides)); }

  /* ---------------- 背景 ---------------- */

  function cssUrl(src) { return 'url(' + JSON.stringify(src) + ')'; }

  // 遮罩只在自定义图片 / 纯色背景下生效（默认背景自带渐变与明暗层次）
  function veilDepth() {
    const mode = state.settings.bgMode;
    return mode === 'image' || mode === 'color';
  }

  function focusVeilActive() {
    // 面板本身由用户手势打开，不需要门控
    if (panelVeilOpen) { return true; }
    return focusVeilArmed && searchForm.contains(document.activeElement);
  }

  // 唯一写遮罩的地方：applyBackground 与聚焦状态变化都走这里，避免两处打架
  function applyVeil() {
    const s = state.settings;
    const v = veilDepth() ? (focusVeilActive() ? s.veilFocus : s.veil) / 100 : 0;
    root.style.setProperty('--veil', String(v));
    bgVeil.style.opacity = String(v);
  }

  function setFocusVeil(on) {
    root.dataset.focusVeil = on ? 'on' : 'off';
    applyVeil();
    scheduleLensAlign();
  }

  function syncFocusVeil() {
    setFocusVeil(focusVeilActive());
  }

  // 任何一次真实交互（鼠标按下 / 按键）之后，搜索框聚焦才被视为「用户在聚焦」
  function armFocusVeil() {
    if (focusVeilArmed) { return; }
    focusVeilArmed = true;
    // 延到本次事件处理完再同步：pointerdown 早于焦点变化，立刻同步会先亮后灭
    setTimeout(syncFocusVeil, 0);
  }

  function applyBackground() {
    const s = state.settings;
    bgLayer.style.background = '';
    bgLayer.style.backgroundImage = '';
    bgLayer.style.backgroundSize = '';
    bgLayer.style.backgroundPosition = '';
    bgLayer.style.backgroundRepeat = '';

    const src = safeBgSource(state.bgImage);
    let glassBg = 'var(--bg-default)';

    if (s.bgMode === 'image' && src) {
      bgLayer.style.background = '#0d1411';
      // JSON.stringify 生成合法 CSS 字符串字面量，正确转义引号、反斜杠与控制字符
      bgLayer.style.backgroundImage = cssUrl(src);
      bgLayer.style.backgroundSize = 'cover';
      bgLayer.style.backgroundPosition = 'center';
      bgLayer.style.backgroundRepeat = 'no-repeat';
      glassBg = cssUrl(src);
    } else if (s.bgMode === 'color') {
      bgLayer.style.background = s.bgColor;
      glassBg = 'linear-gradient(0deg, ' + s.bgColor + ', ' + s.bgColor + ')';
    }
    // 玻璃内部的折射层复用同一份壁纸/底色
    root.style.setProperty('--glass-bg', glassBg);

    applyVeil();
    scheduleLensAlign();
  }

  function syncBgPreview() {
    const src = state.settings.bgMode === 'image' ? safeBgSource(state.bgImage) : '';
    bgPreview.hidden = !src;
    if (!src) { return; }
    bgPreviewImg.style.backgroundImage = cssUrl(src);
    bgPreviewImg.style.backgroundColor = '';
    const slideIndex = state.bgSlides.indexOf(src);
    bgPreviewKind.textContent = slideIndex >= 0 && state.bgSlides.length > 1
      ? '本机图片 · 轮播 ' + (slideIndex + 1) + '/' + state.bgSlides.length
      : (/^data:image/i.test(src) ? '本机图片' : '网络图片');
  }

  function syncBgPanels() {
    const mode = state.settings.bgMode;
    Array.prototype.forEach.call(bgTabs.querySelectorAll('.chip'), function (chip) {
      const active = chip.dataset.mode === mode;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    bgImagePanel.hidden = mode !== 'image';
    bgColorPanel.hidden = mode !== 'color';
    // 轮播池独立于背景模式：即使当前是纯色/默认背景（或刚隐藏了当前图），只要池里有图就仍显示，可点一张恢复
    if (bgPoolPanel) { bgPoolPanel.hidden = !(mode === 'image' || state.bgSlides.length > 0); }
    const disabled = mode === 'default' ? 'true' : 'false';
    veilRow.dataset.disabled = disabled;
    if (veilFocusRow) { veilFocusRow.dataset.disabled = disabled; }
    veilRange.value = String(state.settings.veil);
    veilValue.textContent = state.settings.veil + '%';
    if (veilFocusRange) { veilFocusRange.value = String(state.settings.veilFocus); }
    if (veilFocusValue) { veilFocusValue.textContent = state.settings.veilFocus + '%'; }
    bgColor.value = state.settings.bgColor;
    Array.prototype.forEach.call(swatchesEl.querySelectorAll('.swatch'), function (sw) {
      const active = sw.dataset.color.toLowerCase() === state.settings.bgColor.toLowerCase();
      sw.classList.toggle('active', active);
      sw.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    syncBgPreview();
  }

  function setBgMode(mode) {
    state.settings.bgMode = mode;
    // 切到非图片背景时结束轮播（池子保留，切回图片后需再次手动开启）
    if (mode !== 'image' && state.settings.bgPlay) { state.settings.bgPlay = false; }
    persistSettings();
    applyBackground();
    syncBgPanels();
    applySlides();
    updateGlassTint();
  }

  function decodeViaReader(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        const img = new Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { reject(new Error('图片解析失败')); };
        img.src = reader.result;
      };
      reader.onerror = function () { reject(new Error('文件读取失败')); };
      reader.readAsDataURL(file);
    });
  }

  // 优先 createImageBitmap，避免把整张图读成 base64 字符串后再解码（内存峰值减半）
  function decodeImage(file) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(file).catch(function () { return decodeViaReader(file); });
    }
    return decodeViaReader(file);
  }

  function compressImage(img) {
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (!w || !h) { throw new Error('图片尺寸异常'); }
    const MAX = 2560;
    if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; }
    if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) { throw new Error('画布不可用'); }
    ctx.drawImage(img, 0, 0, w, h);
    if (typeof img.close === 'function') { try { img.close(); } catch (e) { /* ignore */ } }
    return canvas.toDataURL('image/webp', 0.86);
  }

  // 卡片图标：压到最长边 128px，优先 webp，不支持则回退 png；输出必须匹配 SAFE_DATA_IMAGE 白名单
  function compressIcon(file) {
    if (!file) { return Promise.reject(new Error('没有图片文件')); }
    if (!/^image\//.test(file.type)) { return Promise.reject(new Error('请选择图片文件')); }
    if (file.size > 2 * 1024 * 1024) { return Promise.reject(new Error('图标图片过大（上限 2MB）')); }
    return decodeImage(file).then(function (img) {
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (!w || !h) { throw new Error('图片尺寸异常'); }
      const MAX = 128;
      if (w > MAX || h > MAX) {
        if (w >= h) { h = Math.round(h * MAX / w); w = MAX; }
        else { w = Math.round(w * MAX / h); h = MAX; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { throw new Error('画布不可用'); }
      ctx.drawImage(img, 0, 0, w, h);
      if (typeof img.close === 'function') { try { img.close(); } catch (e) { /* ignore */ } }
      let out = canvas.toDataURL('image/webp', 0.9);
      if (!/^data:image\/webp;base64,/i.test(out)) { out = canvas.toDataURL('image/png'); }
      if (!SAFE_DATA_IMAGE.test(out)) { throw new Error('图标编码失败'); }
      return out;
    });
  }

  function applyBgImage(src, remember) {
    state.bgImage = safeBgSource(src);
    state.settings.bgMode = 'image';
    // 应用了一张不在轮播池里的图片（如网络图片链接）→ 停止轮播，否则它会被池里的图覆盖掉
    if (state.bgSlides.indexOf(state.bgImage) < 0) { state.settings.bgPlay = false; }
    if (remember) { persistBgImage(state.bgImage); }
    persistSettings();
    applyBackground();
    syncBgPanels();
    applySlides();
    updateGlassTint();
  }

  function clearBackground() {
    state.bgImage = '';
    state.bgSlides = [];
    state.settings.bgMode = 'default';
    state.settings.bgPlay = false;
    stopSlideTimer();
    persistBgImage('');
    persistBgSlides();
    persistSettingsNow();
    applyBackground();
    syncBgPanels();
    applySlides();
    updateGlassTint(true);
    toast('已恢复默认背景');
  }

  /* ---------------- 本机多图轮播 ---------------- */

  function slideActive() {
    return !!(state.settings.bgPlay && state.settings.bgMode === 'image' && state.bgSlides.length >= 2);
  }

  function stopSlideTimer() {
    if (slideTimer !== null) { clearTimeout(slideTimer); slideTimer = null; }
  }

  function scheduleSlide() {
    stopSlideTimer();
    if (!slideActive()) { return; }
    slideTimer = setTimeout(function () { slideTimer = null; tickSlide(); }, clampRotate(state.settings.bgRotate) * 1000);
  }

  // 把轮播池里的某张设为当前背景并立即落盘（轮播 tick 与手动选图共用）
  function setBgImageFromPool(src) {
    state.bgImage = src;
    persistBgImage(src);
    applyBackground();
    syncBgPreview();
    markActiveSlide();
    updateGlassTint(true);
  }

  function tickSlide() {
    if (!slideActive()) { return; }
    // 后台标签页不推进轮播：每个新标签页都是独立页面实例，各自计时会让多开时切换速度翻倍
    if (document.hidden) { scheduleSlide(); return; }
    let i = state.bgSlides.indexOf(state.bgImage);
    if (i < 0) { i = -1; }
    const next = state.bgSlides[(i + 1) % state.bgSlides.length];
    if (next && next !== state.bgImage) { setBgImageFromPool(next); }
    scheduleSlide();
  }

  // 点一张缩略图：设为当前背景并暂停自动轮播（否则下一拍就被换走，等于选不了）
  function chooseSlide(index) {
    if (index < 0 || index >= state.bgSlides.length) { return; }
    const src = state.bgSlides[index];
    const wasPlaying = !!state.settings.bgPlay;
    const changed = src !== state.bgImage;
    if (changed) { setBgImageFromPool(src); }
    // 从纯色 / 默认背景 / 隐藏状态点选缩略图，也要切回图片模式（否则选了看不到）
    const modeChanged = state.settings.bgMode !== 'image';
    if (modeChanged) { state.settings.bgMode = 'image'; }
    if (state.settings.bgPlay) { state.settings.bgPlay = false; }
    if (modeChanged || wasPlaying) { persistSettingsNow(); }
    applyBackground();
    syncBgPanels();
    applySlides();
    updateGlassTint(true);
    if (changed || modeChanged) { toast('已设为当前背景' + (wasPlaying ? '，轮播已暂停' : '')); }
    else { toast(wasPlaying ? '已暂停轮播' : '已是当前背景'); }
  }

  function markActiveSlide() {
    if (!bgSlidesEl) { return; }
    Array.prototype.forEach.call(bgSlidesEl.querySelectorAll('.bg-slide'), function (el) {
      const idx = Number(el.dataset.index);
      const on = state.bgSlides[idx] === state.bgImage;
      el.classList.toggle('active', on);
      el.setAttribute('aria-current', on ? 'true' : 'false');
      const pick = el.querySelector('.bg-slide-pick');
      if (pick) { pick.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    });
  }

  // 把 from 处的图片移到 target 之前/之后（after=true 表示之后），返回最终下标；无法移动返回 -1
  function slideMoveIndex(from, target, after) {
    if (from === target || from < 0 || target < 0) { return -1; }
    let insertAt = from < target ? target - 1 : target;
    if (after) { insertAt += 1; }
    return insertAt;
  }

  // 调整轮播顺序；applySlides 会重绘缩略图并重置轮播计时器
  function moveSlide(idx, to) {
    if (idx < 0 || idx >= state.bgSlides.length || to < 0 || to >= state.bgSlides.length || to === idx) { return false; }
    const moved = state.bgSlides.splice(idx, 1)[0];
    state.bgSlides.splice(to, 0, moved);
    persistBgSlides();
    applySlides();
    return true;
  }

  function moveSlideAndFocus(from, to) {
    if (!moveSlide(from, to)) { return; }
    // 重绘后把焦点还给被移动的那张缩略图，便于连续按方向键
    const el = bgSlidesEl ? bgSlidesEl.querySelector('.bg-slide[data-index="' + to + '"] .bg-slide-pick') : null;
    if (el) { try { el.focus(); } catch (e) { /* ignore */ } }
  }

  let slideDragFrom = -1;

  function clearSlideDragMarks() {
    if (!bgSlidesEl) { return; }
    Array.prototype.forEach.call(bgSlidesEl.querySelectorAll('.bg-slide'), function (el) {
      el.classList.remove('dragging', 'drag-over-before', 'drag-over-after');
    });
  }

  function onSlideDragStart(e, index) {
    slideDragFrom = index;
    const el = e.currentTarget.closest('.bg-slide');
    if (el) { el.classList.add('dragging'); }
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', 'slide:' + index); } catch (err) { /* ignore */ }
    }
  }

  function onSlideDragOver(e, index) {
    if (slideDragFrom < 0 || slideDragFrom === index) { return; }
    e.preventDefault();
    if (e.dataTransfer) { e.dataTransfer.dropEffect = 'move'; }
    const el = e.currentTarget.closest('.bg-slide');
    if (!el) { return; }
    const r = el.getBoundingClientRect();
    const after = e.clientX > r.left + r.width / 2;
    Array.prototype.forEach.call(bgSlidesEl.querySelectorAll('.bg-slide'), function (x) {
      x.classList.remove('drag-over-before', 'drag-over-after');
    });
    el.classList.add(after ? 'drag-over-after' : 'drag-over-before');
  }

  function onSlideDrop(e, targetIndex) {
    if (slideDragFrom < 0) { return; }
    e.preventDefault();
    const from = slideDragFrom;
    slideDragFrom = -1;
    const el = e.currentTarget.closest('.bg-slide');
    const r = el ? el.getBoundingClientRect() : null;
    const after = !!(r && e.clientX > r.left + r.width / 2);
    const to = slideMoveIndex(from, targetIndex, after);
    clearSlideDragMarks();
    if (to >= 0 && to !== from) {
      moveSlide(from, to);
      toast('已调整轮播顺序');
    }
  }

  function onSlideDragEnd() {
    slideDragFrom = -1;
    clearSlideDragMarks();
  }

  function renderSlideThumbs() {
    if (!bgSlidesEl) { return; }
    bgSlidesEl.innerHTML = '';
    state.bgSlides.forEach(function (src, index) {
      const item = document.createElement('div');
      item.className = 'bg-slide';
      item.dataset.index = String(index);
      item.setAttribute('role', 'group');
      item.setAttribute('aria-label', '第 ' + (index + 1) + ' 张，共 ' + state.bgSlides.length + ' 张');

      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'bg-slide-pick';
      pick.draggable = true;
      pick.style.backgroundImage = cssUrl(src);
      pick.title = '设为当前背景（拖拽或按 ← / → 调整顺序）';
      pick.setAttribute('aria-label', '把第 ' + (index + 1) + ' 张设为当前背景');
      pick.setAttribute('aria-pressed', src === state.bgImage ? 'true' : 'false');
      pick.addEventListener('click', function () { chooseSlide(index); });
      pick.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft' && index > 0) { e.preventDefault(); moveSlideAndFocus(index, index - 1); }
        else if (e.key === 'ArrowRight' && index < state.bgSlides.length - 1) { e.preventDefault(); moveSlideAndFocus(index, index + 1); }
      });
      pick.addEventListener('dragstart', function (e) { onSlideDragStart(e, index); });
      pick.addEventListener('dragover', function (e) { onSlideDragOver(e, index); });
      pick.addEventListener('drop', function (e) { onSlideDrop(e, index); });
      pick.addEventListener('dragend', onSlideDragEnd);
      item.appendChild(pick);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'bg-slide-del';
      del.setAttribute('aria-label', '移除第 ' + (index + 1) + ' 张轮播图片');
      del.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg>';
      del.addEventListener('click', function (e) { e.stopPropagation(); removeSlid(index); });
      item.appendChild(del);
      bgSlidesEl.appendChild(item);
    });
  }

  // 同步轮播控件与缩略图池，并在条件满足时重启计时器
  function applySlides() {
    if (bgPlay) {
      bgPlay.checked = !!state.settings.bgPlay && state.bgSlides.length >= 2;
      bgPlay.disabled = state.bgSlides.length < 2;
    }
    const rotate = clampRotate(state.settings.bgRotate);
    if (bgRotateRange) {
      bgRotateRange.value = String(rotate);
      bgRotateRange.disabled = !(state.settings.bgPlay && state.bgSlides.length >= 2);
    }
    if (bgRotateValue) { bgRotateValue.textContent = rotate + 's'; }
    renderSlideThumbs();
    markActiveSlide();
    scheduleSlide();
  }

  function removeSlid(index) {
    if (index < 0 || index >= state.bgSlides.length) { return; }
    const wasCurrent = state.bgSlides[index] === state.bgImage;
    state.bgSlides.splice(index, 1);
    if (state.bgSlides.length === 0) {
      state.bgImage = '';
      state.settings.bgMode = 'default';
      state.settings.bgPlay = false;
      stopSlideTimer();
      persistBgSlides();
      persistBgImage('');
      persistSettingsNow();
      applyBackground();
      syncBgPanels();
      applySlides();
      updateGlassTint(true);
      toast('已移除本机图片，恢复默认背景');
      return;
    }
    if (wasCurrent) {
      const next = state.bgSlides[Math.min(index, state.bgSlides.length - 1)];
      state.bgImage = next;
      persistBgImage(next);
    }
    if (state.bgSlides.length < 2) { state.settings.bgPlay = false; persistSettingsNow(); }
    persistBgSlides();
    applyBackground();
    syncBgPanels();
    applySlides();
    updateGlassTint(true);
    toast('已移除 1 张本机图片');
  }

  // 把选中的本机图片逐张压缩后追加到轮播池（追加，不覆盖已有图片）；第一张新增图设为当前背景
  function addLocalImages(fileList) {
    const files = Array.prototype.slice.call(fileList || []);
    if (!files.length) { return; }
    const room = MAX_SLIDES - state.bgSlides.length;
    if (room <= 0) { toast('轮播图片已达上限 ' + MAX_SLIDES + ' 张'); return; }
    const take = files.slice(0, room);
    const overflow = files.length - take.length;
    toast('正在处理 ' + take.length + ' 张图片…');
    let total = 0;
    state.bgSlides.forEach(function (s) { total += s.length; });
    let added = 0, failed = 0, tooBig = 0;
    let firstAdded = '';
    let chain = Promise.resolve();
    take.forEach(function (file) {
      chain = chain.then(function () {
        if (!/^image\//.test(file.type || '')) { failed += 1; return undefined; }
        if (file.size > MAX_UPLOAD_BYTES) { tooBig += 1; return undefined; }
        return decodeImage(file).then(compressImage).then(function (dataUrl) {
          if (!SAFE_DATA_IMAGE.test(dataUrl) || dataUrl.length > MAX_SLID_DATAURL) { tooBig += 1; return; }
          if (state.bgSlides.indexOf(dataUrl) >= 0) { return; }
          if (total + dataUrl.length > MAX_SLIDES * MAX_SLID_DATAURL) { tooBig += 1; return; }
          total += dataUrl.length;
          state.bgSlides.push(dataUrl);
          if (!firstAdded) { firstAdded = dataUrl; }
          added += 1;
        }).catch(function () { failed += 1; });
      });
    });
    chain.then(function () {
      if (added > 0) {
        state.bgImage = firstAdded;
        state.settings.bgMode = 'image';
        persistBgSlides();
        persistBgImage(state.bgImage);
        persistSettingsNow();
        applyBackground();
        syncBgPanels();
        applySlides();
        updateGlassTint(true);
      }
      const parts = [];
      if (added) { parts.push('已添加 ' + added + ' 张'); }
      if (failed) { parts.push(failed + ' 张无法处理'); }
      if (tooBig) { parts.push(tooBig + ' 张过大或超出上限'); }
      if (overflow) { parts.push(overflow + ' 张超出 ' + MAX_SLIDES + ' 张上限'); }
      toast(parts.length ? parts.join('，') : '未能添加图片');
    });
  }

  /* ---------------- 时钟 ---------------- */

  let clockTimer = null;

  function renderClock() {
    const d = new Date();
    clockTime.textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    clockDate.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 星期' + week;
  }

  function scheduleClock() {
    clearTimeout(clockTimer);
    renderClock();
    const now = new Date();
    const delay = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 60;
    clockTimer = setTimeout(scheduleClock, Math.max(1000, delay));
  }

  function syncClockVisible() {
    const show = !!state.settings.showClock;
    clock.hidden = !show;
    clockBlock.hidden = !show;
    clockToggle.checked = show;
    scheduleLensAlign();
  }

  /* ---------------- 搜索引擎 ---------------- */

  function currentEngine() {
    const s = state.settings;
    if (s.engine === 'custom') {
      const url = safeTemplate(s.customEngine);
      if (url) { return { id: 'custom', name: '自定义', url: url }; }
    }
    return ENGINES.find(function (e) { return e.id === s.engine; }) || ENGINES[0];
  }

  function engineList() {
    const list = ENGINES.slice();
    const custom = safeTemplate(state.settings.customEngine);
    if (custom) { list.push({ id: 'custom', name: '自定义', url: custom }); }
    return list;
  }

  function setEngineMenu(open, restoreFocus) {
    engineMenu.hidden = !open;
    scheduleLensAlign();
    engineBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      const first = engineMenu.querySelector('[role="menuitem"]');
      if (first) { first.focus(); }
    } else if (restoreFocus) {
      engineBtn.focus();
    }
  }

  function renderEngineUI() {
    engineName.textContent = currentEngine().name;

    engineMenu.innerHTML = '';
    engineList().forEach(function (eng) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.textContent = eng.name;
      if (eng.id === state.settings.engine) { btn.classList.add('active'); }
      btn.addEventListener('click', function () {
        state.settings.engine = eng.id;
        persistSettings();
        renderEngineUI();
        setEngineMenu(false);
        searchInput.focus();
      });
      engineMenu.appendChild(btn);
    });

    engineChoices.innerHTML = '';
    engineList().forEach(function (eng) {
      const chip = document.createElement('button');
      chip.type = 'button';
      const active = eng.id === state.settings.engine;
      chip.className = 'chip' + (active ? ' active' : '');
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
      chip.textContent = eng.name;
      chip.addEventListener('click', function () {
        state.settings.engine = eng.id;
        persistSettings();
        renderEngineUI();
        toast('已切换到' + eng.name);
      });
      engineChoices.appendChild(chip);
    });

    engineCustom.value = state.settings.customEngine || '';
  }

  function doSearch(raw) {
    const value = String(raw || '').trim();
    if (!value) { return; }

    // 1. 词首 bang：命中已知引擎时临时选用，不修改 state.settings.engine；未知 bang 当普通搜索词
    let query = value;
    let bangEngine = null;
    const bangMatch = value.match(/^!([a-z]{1,3})\s+(.+)$/i);
    if (bangMatch) {
      const byBang = engineByBang(bangMatch[1]);
      if (byBang) {
        bangEngine = byBang;
        query = bangMatch[2].trim();
      }
    }
    if (!query) { return; }

    // 2. 网址直达
    if (looksLikeUrl(query)) {
      const url = safeHttpUrl(query);
      if (!url) { toast('不支持该网址协议'); return; }
      window.location.href = url;
      return;
    }

    // 3. 算式：算出结果就复制，不发起搜索
    const calc = calcExpression(query);
    if (calc !== null) {
      copyCalcResult(calc);
      return;
    }

    // 4. 搜索
    const eng = bangEngine || currentEngine();
    window.location.href = eng.url.replace('%s', encodeURIComponent(query));
  }

  function syncCalcResult() {
    if (!calcResult || !calcCopy) { return; }
    const n = calcExpression(searchInput.value);
    if (n === null) {
      if (!calcResult.hidden) {
        calcResult.hidden = true;
        scheduleLensAlign();
      }
      return;
    }
    const text = formatCalc(n);
    calcCopy.textContent = '= ' + text;
    calcCopy.setAttribute('aria-label', '计算结果 ' + text + '，点击复制');
    if (calcResult.hidden) {
      calcResult.hidden = false;
      scheduleLensAlign();
    }
  }

  /* ---------------- 捷径卡片（按 id 复用 DOM，避免重发 favicon） ---------------- */

  function makeActionButton(kind, link) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tile-action' + (kind === 'del' ? ' del' : '');
    btn.title = kind === 'del' ? '删除' : '编辑';
    btn.setAttribute('aria-label', btn.title + '「' + link.name + '」');
    btn.innerHTML = kind === 'del'
      ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg>'
      : '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"></path><path d="M14.5 5.5l4 4"></path></svg>';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (kind === 'del') {
        confirmAction('「' + link.name + '」将从起始页移除。', function () {
          state.links = state.links.filter(function (l) { return l.id !== link.id; });
          persistLinks().then(renderLinks);
          toast('已删除');
        });
      } else {
        openLinkForm(link);
      }
    });
    return btn;
  }

  function makeLetter(link) {
    const span = document.createElement('span');
    span.className = 'tile-letter';
    const custom = link && /^#[0-9a-f]{6}$/i.test(String(link.color || '')) ? link.color : '';
    const color = custom || LETTER_COLORS[hashStr(hostOf(link.url)) % LETTER_COLORS.length];
    span.textContent = initialOf(link);
    span.style.color = color;
    span.style.width = '100%';
    span.style.height = '100%';
    span.style.display = 'flex';
    span.style.alignItems = 'center';
    span.style.justifyContent = 'center';
    span.style.background = color + '22';
    return span;
  }

  // mode = 'dock'：底部小图标（不加 .glass、不挂编辑/删除）；'panel'：二级面板里的完整卡片
  function makeTile(link, mode) {
    const dockMode = mode === 'dock';
    const a = document.createElement('a');
    a.className = dockMode ? 'tile tile--dock' : 'tile glass';
    a.href = safeHttpUrl(link.url) || '#';
    a.title = link.name + '\n' + link.url;
    // dock 只负责打开，排序在「所有捷径」面板里做
    a.draggable = !dockMode;
    a.dataset.id = link.id;
    a.dataset.url = link.url;
    a.dataset.name = link.name;
    a.dataset.color = link.color || '';
    a.dataset.icon = link.icon || '';

    const icon = document.createElement('div');
    icon.className = 'tile-icon';
    const letter = makeLetter(link);
    icon.appendChild(letter);

    const customIcon = link.icon && SAFE_DATA_IMAGE.test(link.icon) ? link.icon : '';
    const src = customIcon || faviconOf(link.url);
    if (src) {
      const img = document.createElement('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.loading = 'lazy';
      img.style.display = 'none';
      img.addEventListener('load', function () {
        if (!img.naturalWidth || !img.naturalHeight) { return; }
        img.style.display = '';
        letter.style.display = 'none';
      });
      img.addEventListener('error', function () { img.remove(); });
      img.src = src;
      icon.appendChild(img);
    }

    const name = document.createElement('div');
    name.className = 'tile-name';
    name.textContent = link.name;

    a.appendChild(icon);
    a.appendChild(name);

    if (!dockMode) {
      const actions = document.createElement('div');
      actions.className = 'tile-actions';
      actions.appendChild(makeActionButton('edit', link));
      actions.appendChild(makeActionButton('del', link));
      a.appendChild(actions);
    }
    return a;
  }

  function makeAddTile() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tile add glass';
    btn.setAttribute('aria-label', '添加常用网站');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"></path></svg><span class="tile-name">添加</span>';
    btn.addEventListener('click', function () { openLinkForm(null); });
    return btn;
  }

  function updateTileLabel(tile, link) {
    tile.querySelector('.tile-name').textContent = link.name;
    tile.title = link.name + '\n' + link.url;
    tile.dataset.name = link.name;
  }

  // 底部一行显示哪些：固定过的按原顺序取前 dockCount 个
  function dockLinks() {
    return state.links.filter(function (l) {
      return l.pinned !== false;
    }).slice(0, state.settings.dockCount);
  }

  // 按 id 复用 DOM：只有 url / 颜色 / 图标变了才重建，避免 favicon 被重复请求
  function syncTiles(container, links, mode, cache, addEl, noPrune) {
    const desired = [];
    const alive = Object.create(null);

    links.forEach(function (link) {
      let tile = cache.get(link.id);
      if (tile && (
        tile.dataset.url !== link.url ||
        tile.dataset.color !== (link.color || '') ||
        tile.dataset.icon !== (link.icon || '')
      )) {
        tile.remove();
        cache.delete(link.id);
        tile = null;
      }
      if (!tile) {
        tile = makeTile(link, mode);
        cache.set(link.id, tile);
      } else if (tile.dataset.name !== link.name) {
        updateTileLabel(tile, link);
      }
      alive[link.id] = true;
      desired.push(tile);
    });

    if (!noPrune) {
      Array.from(cache.keys()).forEach(function (id) {
        if (alive[id]) { return; }
        const el = cache.get(id);
        if (el) { el.remove(); }
        cache.delete(id);
      });
    }

    let cursor = container.firstElementChild;
    desired.forEach(function (tile) {
      if (cursor === tile) {
        cursor = cursor.nextElementSibling;
        return;
      }
      const ref = cursor && cursor !== addEl ? cursor : addEl;
      container.insertBefore(tile, ref || null);
    });

    if (addEl && container.lastElementChild !== addEl) { container.appendChild(addEl); }
  }

  function ensureAddTile() {
    let add = panelGrid.querySelector('.tile.add');
    if (!add) {
      add = makeAddTile();
      panelGrid.appendChild(add);
    }
    return add;
  }

  function renderDock() {
    const list = dockLinks();
    syncTiles(grid, list, 'dock', dockTiles, null);
    grid.hidden = list.length === 0;
    emptyTip.hidden = list.length > 0;
    emptyTip.textContent = state.links.length === 0
      ? '还没有捷径，点「全部捷径」里的「添加」新建一个吧'
      : '底栏还没有固定的捷径，点「全部捷径」把其中几个设为「在底部显示」';
    updateTileIndices();
    scheduleLensAlign();
  }

  // 把捷径按 group 分桶：未分组的排最前，其余按首次出现的顺序
  function groupLinks(links) {
    const buckets = new Map();
    links.forEach(function (l) {
      const g = l.group || '';
      if (!buckets.has(g)) { buckets.set(g, []); }
      buckets.get(g).push(l);
    });
    const names = Array.from(buckets.keys());
    const ordered = names.indexOf('') >= 0 ? [''].concat(names.filter(function (n) { return n; })) : names;
    return ordered.map(function (n) { return { name: n, links: buckets.get(n) }; });
  }

  let panelGroupSig = '';
  const groupGrids = new Map();

  // 面板 = 未分组网格（#panel-grid）+ 各收纳夹（#panel-groups 内的 details.hold）
  // 每个容器各自复用同一份 panelTiles 缓存；只有分组结构变化时才重建容器，平时只做 keyed 同步
  function renderPanelGrid() {
    const buckets = groupLinks(state.links);
    const named = buckets.filter(function (b) { return b.name; });
    const sig = JSON.stringify(named.map(function (b) {
      return [b.name, b.links.map(function (l) { return l.id; })];
    }));
    if (sig !== panelGroupSig) {
      panelGroupSig = sig;
      panelGroups.innerHTML = '';
      groupGrids.clear();
      named.forEach(function (b) {
        const details = document.createElement('details');
        details.className = 'hold';
        details.dataset.group = b.name;
        details.open = !collapsedHolds.get(b.name);
        const summary = document.createElement('summary');
        summary.className = 'hold-summary';
        const nm = document.createElement('span');
        nm.className = 'hold-name';
        nm.textContent = b.name;
        const ct = document.createElement('span');
        ct.className = 'hold-count';
        ct.textContent = b.links.length + ' 个';
        summary.appendChild(nm);
        summary.appendChild(ct);
        details.appendChild(summary);
        const holderGrid = document.createElement('div');
        holderGrid.className = 'grid hold-grid';
        details.appendChild(holderGrid);
        details.addEventListener('toggle', function () {
          collapsedHolds.set(b.name, !details.open);
          scheduleLensAlign();
        });
        panelGroups.appendChild(details);
        groupGrids.set(b.name, holderGrid);
      });
    }

    const alive = Object.create(null);
    buckets.forEach(function (b) {
      const container = b.name ? groupGrids.get(b.name) : panelGrid;
      if (!container) { return; }
      b.links.forEach(function (l) { alive[l.id] = true; });
      syncTiles(container, b.links, 'panel', panelTiles, b.name ? null : ensureAddTile(), true);
    });
    if (!buckets.some(function (b) { return !b.name; })) { ensureAddTile(); }

    Array.from(panelTiles.keys()).forEach(function (id) {
      if (alive[id]) { return; }
      const el = panelTiles.get(id);
      if (el) { el.remove(); }
      panelTiles.delete(id);
    });
    scheduleLensAlign();
  }

  function renderLinks() {
    renderDock();
    // 面板只在打开过 / 正在打开时渲染，避免无谓地提前请求面板内图标的 favicon
    if (!dockPanel.hidden) { renderPanelGrid(); }
  }

  // dock 前 10 张显示 1–9 / 0 角标，与数字键直达一一对应；面板内不显示角标
  function updateTileIndices() {
    const tiles = grid.querySelectorAll('.tile[data-id]');
    Array.prototype.forEach.call(tiles, function (tile, idx) {
      let badge = tile.querySelector('.tile-index');
      if (idx >= 10) {
        if (badge) { badge.remove(); }
        return;
      }
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'tile-index';
        badge.setAttribute('aria-hidden', 'true');
        tile.appendChild(badge);
      }
      const want = idx === 9 ? '0' : String(idx + 1);
      if (badge.textContent !== want) { badge.textContent = want; }
    });
  }

  function ensureAddLast() {
    const add = panelGrid.querySelector('.tile.add');
    if (add && panelGrid.lastElementChild !== add) { panelGrid.appendChild(add); }
  }

  // 拖拽只改变「同一个容器内」的顺序：把该容器里的 id 顺序写回 state.links 中这些 id 原来占据的位置，
  // 跨收纳夹/跨未分组区的相对位置不变（避免把卡片悄悄搬进别的组）
  function saveOrder() {
    const byId = new Map(state.links.map(function (l) { return [l.id, l]; }));
    let changed = false;
    const containers = [panelGrid].concat(Array.from(panelGroups.querySelectorAll('.hold-grid')));
    containers.forEach(function (container) {
      const ids = Array.prototype.map.call(container.querySelectorAll('.tile[data-id]'), function (el) { return el.dataset.id; });
      if (!ids.length) { return; }
      const slots = [];
      state.links.forEach(function (l, i) { if (ids.indexOf(l.id) >= 0) { slots.push(i); } });
      if (slots.length !== ids.length) { return; }
      let k = 0;
      slots.forEach(function (i) {
        const want = byId.get(ids[k]);
        if (state.links[i].id !== want.id) { changed = true; }
        state.links[i] = want;
        k += 1;
      });
    });
    if (!changed) { return; }
    persistLinks();
    // 立即同步一级界面：dock 顺序与数字键角标都不该等到关面板才更新
    renderDock();
  }

  /* ---------------- 拖拽（缓存 rect，避免 dragover 强制同步布局） ---------------- */

  // 当前拖拽卡片所在的容器：只能在本容器内换位（跨组由编辑表单改「收纳夹」）
  function dragContainer() {
    return dragEl && dragEl.parentElement ? dragEl.parentElement : panelGrid;
  }

  function refreshDragRects() {
    dragRects = [];
    Array.prototype.forEach.call(dragContainer().querySelectorAll('.tile[data-id]'), function (el) {
      if (el === dragEl) { return; }
      const r = el.getBoundingClientRect();
      dragRects.push({
        el: el,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
        left: r.left,
        width: r.width
      });
    });
  }

  function getDragTarget(x, y) {
    let best = null;
    let bestDist = Infinity;
    dragRects.forEach(function (item) {
      const d = Math.hypot(x - item.cx, y - item.cy);
      if (d < bestDist) { bestDist = d; best = item; }
    });
    return best;
  }

  // 事件委托在面板卡片上：未分组区 #panel-grid 与各收纳夹 .hold-grid 都能拖
  dockPanelCard.addEventListener('dragstart', function (e) {
    const tile = e.target.closest ? e.target.closest('.tile[data-id]') : null;
    if (!tile) { return; }
    dragEl = tile;
    tile.classList.add('dragging');
    refreshDragRects();
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', tile.href || '');
    }
  });

  dockPanelCard.addEventListener('dragover', function (e) {
    if (!dragEl) { return; }
    const container = dragContainer();
    if (!container.contains(e.target)) { return; }
    e.preventDefault();
    if (e.dataTransfer) { e.dataTransfer.dropEffect = 'move'; }
    const target = getDragTarget(e.clientX, e.clientY);
    if (!target) { return; }
    const after = state.settings.layout === 'list'
      ? e.clientY > target.cy
      : e.clientX > target.left + target.width / 2;
    const ref = after ? target.el.nextElementSibling : target.el;
    if (ref === dragEl || dragEl.nextElementSibling === ref) { return; }
    container.insertBefore(dragEl, ref);
    refreshDragRects();
  });

  dockPanelCard.addEventListener('drop', function (e) { e.preventDefault(); });

  dockPanelCard.addEventListener('dragend', function () {
    if (!dragEl) { return; }
    dragEl.classList.remove('dragging');
    dragEl = null;
    dragRects = [];
    ensureAddLast();
    saveOrder();
  });

  /* ---------------- 添加 / 编辑卡片 ---------------- */

  function syncIconStatus() {
    if (!iconStatus) { return; }
    iconStatus.textContent = editingIcon ? '已设置本机图标' : '使用网站默认图标';
    if (iconReset) { iconReset.disabled = !editingIcon; }
  }

  function openLinkForm(link) {
    savingLink = false;
    editingId = link ? link.id : null;
    linkModalTitle.textContent = link ? '编辑快捷方式' : '添加快捷方式';
    linkName.value = link ? link.name : '';
    linkUrl.value = link ? link.url : '';
    if (linkGroup) { linkGroup.value = link && link.group ? link.group : ''; }
    if (groupHint) {
      const names = [];
      state.links.forEach(function (l) { if (l.group && names.indexOf(l.group) < 0) { names.push(l.group); } });
      groupHint.textContent = names.length
        ? '已有收纳夹：' + names.join('、') + '。填已有名称会收进对应收纳夹，留空则不分组。'
        : '同一名称的卡片会收进「所有捷径」面板里的同一个收纳夹。';
    }
    if (linkPinned) { linkPinned.checked = link ? link.pinned !== false : true; }
    editingColor = link && /^#[0-9a-f]{6}$/i.test(String(link.color || '')) ? link.color : '';
    editingIcon = link && SAFE_DATA_IMAGE.test(String(link.icon || '')) ? link.icon : '';
    if (linkColor) { linkColor.value = editingColor || '#b7ef5c'; }
    syncIconStatus();
    linkName.removeAttribute('data-autofocus');
    linkUrl.removeAttribute('data-autofocus');
    (link ? linkUrl : linkName).setAttribute('data-autofocus', '');
    openLayer(linkModal);
  }

  function submitLinkForm() {
    if (savingLink) { return; }
    const rawUrl = linkUrl.value.trim();
    const finalUrl = safeHttpUrl(rawUrl);
    if (!finalUrl) {
      toast('请填写有效的 http / https 网址');
      linkUrl.focus();
      return;
    }
    const finalName = linkName.value.trim().slice(0, 60) || hostOf(finalUrl);
    const finalColor = /^#[0-9a-f]{6}$/i.test(String(editingColor || '')) ? editingColor : '';
    const finalIcon = editingIcon && SAFE_DATA_IMAGE.test(editingIcon) ? editingIcon : '';
    const finalPinned = linkPinned ? !!linkPinned.checked : true;
    const finalGroup = linkGroup ? linkGroup.value.trim().slice(0, 20) : '';
    const wasEditing = !!editingId;

    if (editingId) {
      const item = state.links.find(function (l) { return l.id === editingId; });
      if (item) {
        item.name = finalName;
        item.url = finalUrl;
        item.pinned = finalPinned;
        if (finalGroup) { item.group = finalGroup; } else { delete item.group; }
        if (finalColor) { item.color = finalColor; } else { delete item.color; }
        if (finalIcon) { item.icon = finalIcon; } else { delete item.icon; }
      }
    } else {
      if (state.links.length >= MAX_LINKS) { toast('捷径数量已达上限 ' + MAX_LINKS); return; }
      const item = { id: uid(), name: finalName, url: finalUrl, pinned: finalPinned };
      if (finalGroup) { item.group = finalGroup; }
      if (finalColor) { item.color = finalColor; }
      if (finalIcon) { item.icon = finalIcon; }
      state.links.push(item);
    }

    savingLink = true;
    persistLinks().then(function () {
      savingLink = false;
      renderLinks();
      closeLayer(linkModal);
      toast(wasEditing ? '已保存' : '已添加');
      editingId = null;
      editingColor = '';
      editingIcon = '';
    });
  }

  /* ---------------- 设置面板 ---------------- */

  function buildSwatches() {
    swatchesEl.innerHTML = '';
    SWATCHES.forEach(function (color) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch';
      btn.dataset.color = color;
      btn.style.background = color;
      btn.title = color;
      btn.setAttribute('aria-label', '背景颜色 ' + color);
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', function () {
        state.settings.bgColor = color;
        setBgMode('color');
      });
      swatchesEl.appendChild(btn);
    });
  }

  /* ---------------- 数据导入导出 ---------------- */

  function exportData() {
    const payload = {
      app: 'clean-start',
      version: 9,
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      bgImage: state.bgImage,
      bgSlides: state.bgSlides,
      links: state.links
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    a.href = url;
    a.download = 'clean-start-backup-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    toast('备份已导出');
  }

  function applyAllFromState() {
    // 轮播开启但可用图片不足 2 张时，静默关闭轮播（数据被手工改坏 / 旧备份的兜底）
    if (state.settings.bgPlay && state.bgSlides.length < 2) { state.settings.bgPlay = false; }
    applyBackground();
    applyLayout();
    applySpotlight();
    applyClock();
    applyDockIcon();
    applyMotionPreference();
    syncView();
    syncBgPanels();
    syncClockVisible();
    syncSettingsPanels();
    renderEngineUI();
    renderLinks();
    applySlides();
    updateGlassTint(true);
  }

  // 导入写入期间锁住数据区按钮，避免慢写盘与「重置 / 再导入 / 导出」交错造成半截写入
  function setDataBansy(busy) {
    importing = busy;
    [dataExport, dataImport, dataReset].forEach(function (btn) {
      if (btn) { btn.disabled = busy; }
    });
  }

  function importData(file) {
    if (importing) { return; }
    if (file.size > MAX_IMPORT_BYTES) {
      toast('备份文件过大（上限 30MB）');
      return;
    }
    const reader = new FileReader();
    reader.onload = function () {
      let data = null;
      try {
        data = JSON.parse(String(reader.result));
      } catch (e) {
        toast('文件格式不正确');
        return;
      }
      // 只接受本应用导出的备份对象：缺 app 标识、字段形状不对都拒绝，避免任意 JSON 覆盖用户数据
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.app !== 'clean-start') {
        toast('文件格式不正确');
        return;
      }
      if (data.settings !== undefined && (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings))) {
        toast('文件格式不正确');
        return;
      }
      if (data.links !== undefined && !Array.isArray(data.links)) {
        toast('文件格式不正确');
        return;
      }
      const hadSettings = !!data.settings;
      const nextSettings = hadSettings ? sanitizeSettings(data.settings) : state.settings;
      let rawBg = typeof data.bgImage === 'string' ? data.bgImage : '';
      if (!rawBg && hadSettings && typeof data.settings.bgImage === 'string') {
        rawBg = data.settings.bgImage;
      }
      let nextBg = safeBgSource(rawBg);
      let nextSlides = sanitizeSlides(data.bgSlides);
      // 默认「合并壁纸」：把备份里的轮播图并入现有轮播池（去重、最多 12 张），并保留当前壁纸与轮播开关，
      // 不会因为导入一份旧备份把正在用的壁纸/轮播冲掉。取消勾选才按备份原样覆盖。
      const mergeBg = !!(importMergeBg && importMergeBg.checked);
      const incomingSlideCount = nextSlides.length;
      let mergedCount = 0;
      if (mergeBg && (state.bgSlides.length > 0 || state.bgImage)) {
        // 现有池排在前；当前背景若是本机 data 图但不在池里（例如早先单图上传），视为现有第一张
        const existingBg = state.bgImage;
        const existingPool = sanitizeSlides(state.bgSlides);
        if (existingBg && /^data:image\//i.test(existingBg) && existingPool.indexOf(existingBg) < 0 && existingPool.length < MAX_SLIDES) {
          existingPool.unshift(existingBg);
        }
        const before = existingPool.length;
        nextSlides = mergeSlides(existingPool, nextSlides);
        // 备份只有单张本机背景图（旧版导出没有 bgSlides 字段）时，也把它并入轮播池
        if (nextBg && /^data:image\//i.test(nextBg) && nextSlides.indexOf(nextBg) < 0 && nextSlides.length < MAX_SLIDES) {
          nextSlides.push(nextBg);
        }
        mergedCount = nextSlides.length - before;
        nextSettings.bgMode = state.settings.bgMode;
        nextSettings.bgColor = state.settings.bgColor;
        nextSettings.bgPlay = state.settings.bgPlay;
        nextSettings.bgRotate = state.settings.bgRotate;
        if (existingBg) { nextBg = existingBg; }
        if (nextSettings.bgPlay && (nextSlides.length < 2 || nextSettings.bgMode !== 'image')) { nextSettings.bgPlay = false; }
      }
      const rawLinks = Array.isArray(data.links) ? data.links : null;
      const clean = rawLinks ? sanitizeLinks(rawLinks) : null;
      const skipped = clean ? rawLinks.length - clean.length : 0;

      setDataBansy(true);
      state.settings = nextSettings;
      state.bgImage = nextBg;
      state.bgSlides = nextSlides;
      if (clean) { state.links = clean; }
      applyTheme(state.settings.theme);
      Promise.all([persistSettingsNow(), persistLinks(), persistBgImage(state.bgImage), persistBgSlides()]).then(function (results) {
        if (!importing) { return; }
        setDataBansy(false);
        let anyFailed = false;
        for (let i = 0; i < results.length; i += 1) { if (results[i] === false) { anyFailed = true; } }
        if (anyFailed) {
          // 写入失败时不谎报成功，让用户明确知道备份未落盘
          applyAllFromState();
          toast('备份写入失败，本次改动可能未保存');
          return;
        }
        applyAllFromState();
        const base = skipped > 0 ? '备份已导入，另有 ' + skipped + ' 条捷径未导入（无效或超出上限）' : '备份已导入';
        if (mergeBg && mergedCount > 0) { toast(base + '，已合并 ' + mergedCount + ' 张轮播图'); }
        else if (mergeBg && incomingSlideCount > 0) { toast(base + '，轮播池已满或备份图片都已存在，未新增轮播图'); }
        else { toast(base); }
      });
    };
    reader.onerror = function () { toast('备份文件读取失败'); };
    reader.readAsText(file);
  }

  /* ---------------- 事件绑定 ---------------- */

  searchForm.addEventListener('submit', function (e) {
    e.preventDefault();
    doSearch(searchInput.value);
  });

  searchInput.addEventListener('input', syncCalcResult);

  calcCopy.addEventListener('click', function () {
    const n = calcExpression(searchInput.value);
    if (n !== null) { copyCalcResult(n); }
  });

  engineBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    setEngineMenu(engineMenu.hidden, false);
  });

  engineMenu.addEventListener('click', function (e) { e.stopPropagation(); });

  engineMenu.addEventListener('keydown', function (e) {
    const items = Array.prototype.slice.call(engineMenu.querySelectorAll('[role="menuitem"]'));
    if (!items.length) { return; }
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(i + 1) % items.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1].focus();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setEngineMenu(false, true);
    } else if (e.key === 'Tab') {
      setEngineMenu(false, false);
    }
  });

  document.addEventListener('click', function () {
    if (!engineMenu.hidden) { setEngineMenu(false, false); }
  });

  settingsBtn.addEventListener('click', function () { openDrawer(); });
  drawerClose.addEventListener('click', function () { closeDrawer(); });
  drawerScrim.addEventListener('click', function () { closeDrawer(); });

  // 折叠组的展开/收起会改变组内玻璃元素的位置，折射副本要重算；toggle 不冒泡，逐个绑
  Array.prototype.forEach.call(drawerGroups, function (group) {
    group.addEventListener('toggle', scheduleLensAlign);
  });

  dockAll.addEventListener('click', function () { openDockPanel(); });
  dockPanelClose.addEventListener('click', function () { closeDockPanel(); });

  dockPanel.addEventListener('mousedown', function (e) {
    if (e.target !== dockPanel) { return; }
    // 阻止 mousedown 的默认行为，否则浏览器会在归还焦点之后又把焦点丢给 body
    e.preventDefault();
    closeDockPanel();
  });

  // 用户真的动过鼠标 / 键盘后，才允许「搜索框聚焦」触发遮罩（首屏自动聚焦不算）
  document.addEventListener('pointerdown', armFocusVeil, true);
  document.addEventListener('keydown', armFocusVeil, true);

  // 搜索框聚焦 → 背景推近并加深遮罩；焦点在 search 内部（引擎按钮）之间移动不算失焦
  searchForm.addEventListener('focusin', function () {
    syncFocusVeil();
  });

  searchForm.addEventListener('focusout', function (e) {
    if (e.relatedTarget && searchForm.contains(e.relatedTarget)) { return; }
    // 不同浏览器派发 focusout 与更新 activeElement 的先后不一致，延到下一轮再判定
    setTimeout(syncFocusVeil, 0);
  });

  themeChoices.addEventListener('change', function (e) {
    const radio = e.target.closest ? e.target.closest('.theme-radio') : null;
    if (!radio || THEMES.indexOf(radio.value) < 0) { return; }
    applyTheme(radio.value);
    persistSettings();
  });

  linkCancel.addEventListener('click', function () {
    editingId = null;
    savingLink = false;
    closeLayer(linkModal);
  });

  linkSave.addEventListener('click', submitLinkForm);

  linkColor.addEventListener('input', function () {
    if (/^#[0-9a-f]{6}$/i.test(linkColor.value)) { editingColor = linkColor.value; }
  });

  linkColorReset.addEventListener('click', function () {
    editingColor = '';
    linkColor.value = '#b7ef5c';
  });

  iconUpload.addEventListener('click', function () { iconFile.click(); });

  iconFile.addEventListener('change', function () {
    const file = iconFile.files && iconFile.files[0];
    iconFile.value = '';
    if (!file) { return; }
    toast('正在处理图标…');
    compressIcon(file).then(function (dataUrl) {
      editingIcon = dataUrl;
      syncIconStatus();
      toast('已设置本机图标');
    }).catch(function (err) {
      toast(err && err.message ? err.message : '图标处理失败');
    });
  });

  iconReset.addEventListener('click', function () {
    editingIcon = '';
    syncIconStatus();
    toast('已清除本机图标');
  });

  [linkName, linkUrl].forEach(function (el) {
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitLinkForm();
      }
    });
  });

  confirmCancel.addEventListener('click', function () {
    pendingConfirm = null;
    closeLayer(confirmModal);
  });

  confirmOk.addEventListener('click', function () {
    const fn = pendingConfirm;
    pendingConfirm = null;
    closeLayer(confirmModal);
    if (typeof fn === 'function') { fn(); }
  });

  [linkModal, confirmModal].forEach(function (layer) {
    layer.addEventListener('mousedown', function (e) {
      if (e.target === layer) {
        editingId = null;
        savingLink = false;
        pendingConfirm = null;
        closeLayer(layer);
      }
    });
  });

  bgTabs.addEventListener('click', function (e) {
    const chip = e.target.closest('.chip');
    if (!chip) { return; }
    setBgMode(chip.dataset.mode);
  });

  bgUpload.addEventListener('click', function () { bgFile.click(); });

  bgFile.addEventListener('change', function () {
    // 先把 live FileList 拷贝成数组，再清空 input.value（清空会让原 FileList 立即变空）
    const picked = bgFile.files ? Array.prototype.slice.call(bgFile.files) : [];
    bgFile.value = '';
    if (!picked.length) { return; }
    addLocalImages(picked);
  });

  if (bgPlay) {
    bgPlay.addEventListener('change', function () {
      if (state.bgSlides.length < 2) {
        bgPlay.checked = false;
        state.settings.bgPlay = false;
        persistSettings();
        applySlides();
        toast('至少添加 2 张本机图片才能轮播');
        return;
      }
      state.settings.bgPlay = bgPlay.checked;
      if (state.settings.bgPlay && state.settings.bgMode !== 'image') {
        state.settings.bgMode = 'image';
        if (!state.bgImage || state.bgSlides.indexOf(state.bgImage) < 0) { state.bgImage = state.bgSlides[0]; }
        persistBgImage(state.bgImage);
        applyBackground();
        syncBgPanels();
      }
      persistSettings();
      applySlides();
    });
  }

  if (bgRotateRange) {
    bgRotateRange.addEventListener('input', function () {
      state.settings.bgRotate = clampRotate(bgRotateRange.value);
      if (bgRotateValue) { bgRotateValue.textContent = state.settings.bgRotate + 's'; }
      persistSettings();
      scheduleSlide();
    });
    bgRotateRange.addEventListener('change', persistSettingsNow);
  }

  bgUrlApply.addEventListener('click', function () {
    const v = bgUrl.value.trim();
    if (!v) { toast('请填写图片链接'); return; }
    const url = safeBgSource(v);
    if (!url) { toast('仅支持 http(s) 图片链接或 base64 图片'); return; }
    toast('正在加载图片…');
    let settled = false;
    const probe = new Image();
    const timer = setTimeout(function () {
      if (settled) { return; }
      settled = true;
      probe.src = '';
      toast('图片加载超时，请检查链接');
    }, 8000);
    probe.onload = function () {
      if (settled) { return; }
      settled = true;
      clearTimeout(timer);
      applyBgImage(url, true);
      bgUrl.value = '';
      toast('背景已更新');
    };
    probe.onerror = function () {
      if (settled) { return; }
      settled = true;
      clearTimeout(timer);
      toast('图片加载失败，请检查链接是否可直连访问');
    };
    probe.src = url;
  });

  bgUrl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      bgUrlApply.click();
    }
  });

  bgClear.addEventListener('click', clearBackground);
  bgPreviewClear.addEventListener('click', function () {
    // 预览右上角的 × 只移除「当前背景」；轮播池里还有图时保留它们（可再从缩略图里选一张），
    // 避免用户只想换掉当前图却把整个轮播池清空。池子为空时等同于清除自定义背景。
    if (state.bgSlides.length > 0) {
      state.bgImage = '';
      state.settings.bgMode = 'default';
      state.settings.bgPlay = false;
      stopSlideTimer();
      persistBgImage('');
      persistSettingsNow();
      applyBackground();
      syncBgPanels();
      applySlides();
      updateGlassTint(true);
      toast('已隐藏当前背景，轮播图已保留');
      return;
    }
    clearBackground();
  });

  bgColor.addEventListener('input', function () {
    const c = bgColor.value;
    if (/^#[0-9a-f]{6}$/i.test(c)) {
      state.settings.bgColor = c;
      setBgMode('color');
    }
  });

  veilRange.addEventListener('input', function () {
    state.settings.veil = clampVeil(veilRange.value);
    veilValue.textContent = state.settings.veil + '%';
    applyVeil();
    persistSettings();
  });

  veilRange.addEventListener('change', persistSettingsNow);

  veilFocusRange.addEventListener('input', function () {
    state.settings.veilFocus = clampVeilFocus(veilFocusRange.value);
    veilFocusValue.textContent = state.settings.veilFocus + '%';
    applyVeil();
    persistSettings();
  });

  veilFocusRange.addEventListener('change', persistSettingsNow);

  dockCountRange.addEventListener('input', function () {
    state.settings.dockCount = clampDockCount(dockCountRange.value);
    dockCountValue.textContent = String(state.settings.dockCount);
    renderDock();
    persistSettings();
  });

  dockCountRange.addEventListener('change', persistSettingsNow);

  spotSizeRange.addEventListener('input', function () {
    state.settings.spotSize = clampSpotSize(spotSizeRange.value);
    spotSizeValue.textContent = state.settings.spotSize + 'px';
    applySpotlight();
    persistSettings();
  });

  spotSizeRange.addEventListener('change', persistSettingsNow);

  // type=color 拖动取色时 input 会高频触发，写盘交给 persistSettings 的 debounce
  spotToggle.addEventListener('change', function () {
    state.settings.spotOn = spotToggle.checked;
    applySpotlight();
    persistSettingsNow();
  });

  spotColor.addEventListener('input', function () {
    state.settings.spotColor = safeHexColor(spotColor.value, DEFAULT_SETTINGS.spotColor);
    applySpotlight();
    persistSettings();
  });

  spotColor.addEventListener('change', persistSettingsNow);

  clockScaleRange.addEventListener('input', function () {
    state.settings.clockScale = clampClockScale(clockScaleRange.value);
    clockScaleValue.textContent = Math.round(state.settings.clockScale * 100) + '%';
    applyClock();
    persistSettings();
  });

  clockScaleRange.addEventListener('change', persistSettingsNow);

  stageShiftRange.addEventListener('input', function () {
    state.settings.stageShift = clampStageShift(stageShiftRange.value);
    stageShiftValue.textContent = state.settings.stageShift + 'px';
    applyClock();
    persistSettings();
  });

  stageShiftRange.addEventListener('change', persistSettingsNow);

  clockColor.addEventListener('input', function () {
    state.settings.clockColor = safeOptionalHex(clockColor.value);
    if (clockColorReset) { clockColorReset.disabled = !state.settings.clockColor; }
    applyClock();
    persistSettings();
  });

  clockColor.addEventListener('change', persistSettingsNow);

  clockColorReset.addEventListener('click', function () {
    state.settings.clockColor = '';
    clockColorReset.disabled = true;
    applyClock();
    persistSettingsNow();
  });

  dockIconRange.addEventListener('input', function () {
    state.settings.dockIcon = clampDockIcon(dockIconRange.value);
    dockIconValue.textContent = state.settings.dockIcon + 'px';
    applyDockIcon();
    persistSettings();
  });

  dockIconRange.addEventListener('change', persistSettingsNow);

  clockToggle.addEventListener('change', function () {
    state.settings.showClock = clockToggle.checked;
    persistSettings();
    syncClockVisible();
  });

  layoutTabs.addEventListener('click', function (e) {
    const chip = e.target.closest ? e.target.closest('[data-layout]') : null;
    if (!chip) { return; }
    const v = chip.dataset.layout;
    if (LAYOUTS.indexOf(v) < 0) { return; }
    state.settings.layout = v;
    persistSettings();
    applyLayout();
    syncSettingsPanels();
  });

  focusToggle.addEventListener('change', function () {
    state.settings.focusMode = focusToggle.checked;
    focusExpanded = false;
    persistSettings();
    syncView();
    syncSettingsPanels();
  });

  motionToggle.addEventListener('change', function () {
    state.settings.reduceMotion = motionToggle.checked;
    persistSettings();
    applyMotionPreference();
    syncSettingsPanels();
  });

  focusToggleBtn.addEventListener('click', function () {
    if (root.dataset.focusMode !== 'on') { return; }
    focusExpanded = !focusExpanded;
    syncView();
  });

  engineCustomSave.addEventListener('click', function () {
    const v = engineCustom.value.trim();
    if (!v) {
      if (state.settings.customEngine) {
        state.settings.customEngine = '';
        state.settings.engine = DEFAULT_SETTINGS.engine;
        persistSettings();
        renderEngineUI();
        toast('已清除自定义引擎');
      } else {
        toast('请先填写引擎地址');
      }
      return;
    }
    const safe = safeTemplate(v);
    if (!safe) {
      toast('需要 http(s) 开头，并用 %s 代表关键词');
      return;
    }
    state.settings.customEngine = safe;
    state.settings.engine = 'custom';
    persistSettings();
    renderEngineUI();
    toast('已使用自定义引擎');
  });

  dataExport.addEventListener('click', exportData);
  dataImport.addEventListener('click', function () { dataFile.click(); });

  dataFile.addEventListener('change', function () {
    const file = dataFile.files && dataFile.files[0];
    dataFile.value = '';
    if (file) { importData(file); }
  });

  dataReset.addEventListener('click', function () {
    if (importing) { toast('正在导入备份，请稍候'); return; }
    confirmAction('将清空当前所有捷径，恢复为默认的几个站点。此操作不可撤销。', function () {
      if (importing) { toast('正在导入备份，请稍候'); return; }
      state.links = DEFAULT_LINKS.map(function (l) {
        return { id: uid(), name: l.name, url: safeHttpUrl(l.url), pinned: true };
      });
      persistLinks().then(function () {
        renderLinks();
        toast('已重置为默认捷径');
      });
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Tab' && layerStack.length) {
      const top = layerStack[layerStack.length - 1].el;
      const items = focusableIn(top);
      if (!items.length) { return; }
      const first = items[0];
      const last = items[items.length - 1];
      const inside = top.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    // 数字键 0–9 直达底栏前 10 个捷径（不设开关，默认常开；焦点在输入框内不触发）
    if (/^[0-9]$/.test(e.key)) {
      if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && layerStack.length === 0 && engineMenu.hidden) {
        const ae = document.activeElement;
        const tag = ae && ae.tagName ? String(ae.tagName).toLowerCase() : '';
        const inField = !!(ae && (ae.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select'));
        if (!inField) {
          const index = e.key === '0' ? 9 : (Number(e.key) - 1);
          const link = dockLinks()[index];
          const url = link ? safeHttpUrl(link.url) : '';
          if (url) {
            e.preventDefault();
            window.location.href = url;
          }
        }
      }
      return;
    }
    if (e.key !== 'Escape') { return; }
    if (layerStack.length) {
      const top = layerStack[layerStack.length - 1].el;
      if (top === linkModal) {
        editingId = null;
        savingLink = false;
        closeLayer(linkModal);
      } else if (top === confirmModal) {
        pendingConfirm = null;
        closeLayer(confirmModal);
      } else if (top === dockPanel) {
        closeDockPanel();
      } else if (top === drawer) {
        closeDrawer();
      }
      return;
    }
    if (!engineMenu.hidden) { setEngineMenu(false, true); return; }
    // 极简模式下已展开捷径时，Esc 先收起回一级
    if (root.dataset.focusMode === 'on' && focusExpanded) {
      focusExpanded = false;
      syncView();
    }
  });

  // ---------------- 多标签同步 ----------------
  // 多个新标签页会同时打开，各自持有一份内存 state；任一标签页改动后浏览器广播 storage.onChanged。
  // 不监听就会互相覆盖（A 删卡片、B 加卡片，最后写盘的那个把另一个的改动冲掉）。
  function setupStorageSync() {
    const onChanged = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) ? chrome.storage.onChanged : null;
    if (!onChanged || typeof onChanged.addListener !== 'function') { return; }
    onChanged.addListener(function (changes, area) {
      if (!changes || typeof changes !== 'object') { return; }
      if (area && area !== 'local') { return; }
      let settingsChanged = false;
      let slidesChanged = false;
      let bgChanged = false;
      if (changes[KEY_SETTINGS]) {
        const next = sanitizeSettings(changes[KEY_SETTINGS].newValue);
        if (JSON.stringify(next) !== JSON.stringify(state.settings)) {
          state.settings = next;
          settingsChanged = true;
        }
      }
      if (changes[KEY_BG_SLIDES]) {
        const nextSlides = sanitizeSlides(changes[KEY_BG_SLIDES].newValue);
        if (JSON.stringify(nextSlides) !== JSON.stringify(state.bgSlides)) {
          state.bgSlides = nextSlides;
          slidesChanged = true;
        }
      }
      if (changes[KEY_LINKS]) {
        const clean = sanitizeLinks(changes[KEY_LINKS].newValue);
        if (clean && JSON.stringify(clean) !== JSON.stringify(state.links)) {
          state.links = clean;
          renderLinks();
        }
      }
      if (changes[KEY_BG]) {
        const nextBg = safeBgSource(changes[KEY_BG].newValue);
        if (nextBg !== state.bgImage) {
          state.bgImage = nextBg;
          bgChanged = true;
          updateGlassTint(true);
        }
      }
      if (settingsChanged) {
        applyTheme(state.settings.theme);
        applyLayout();
        applySpotlight();
        applyClock();
        applyDockIcon();
        applyMotionPreference();
        syncView();
        syncClockVisible();
        syncSettingsPanels();
        renderEngineUI();
      }
      if (settingsChanged || slidesChanged || bgChanged) {
        applyBackground();
        syncBgPanels();
        applySlides();
      }
    });
  }

  /* ---------------- 启动 ---------------- */

  async function init() {
    let data = {};
    let readOk = true;
    try {
      const got = await store.get([KEY_SETTINGS, KEY_LINKS, KEY_BG, KEY_BG_SLIDES]);
      data = got && typeof got === 'object' ? got : {};
    } catch (e) {
      data = {};
      readOk = false;
    }

    const rawSettings = data[KEY_SETTINGS] && typeof data[KEY_SETTINGS] === 'object' ? data[KEY_SETTINGS] : {};
    let rawBg = typeof data[KEY_BG] === 'string' ? data[KEY_BG] : '';
    // 兼容旧版：背景图曾混在 settings 里，迁移到独立 key
    const legacyBg = typeof rawSettings.bgImage === 'string' ? rawSettings.bgImage : '';
    const migrated = !rawBg && !!legacyBg;
    if (migrated) { rawBg = legacyBg; }

    state.settings = sanitizeSettings(rawSettings);
    applyTheme(state.settings.theme); // 尽早应用，减少首帧主题闪烁
    state.bgImage = safeBgSource(rawBg);
    state.bgSlides = sanitizeSlides(data[KEY_BG_SLIDES]);
    // 存储里的轮播池若含非法项/重复项/超量，清洗后回写一次，避免下次再加载脏数据
    const slidesDirty = Array.isArray(data[KEY_BG_SLIDES]) && JSON.stringify(state.bgSlides) !== JSON.stringify(data[KEY_BG_SLIDES]);

    // 轮播数据自洽：开启轮播必须有 2 张以上图片且当前是图片模式；当前图不在池里时取池中第一张
    let bgImageFixed = false;
    if (state.settings.bgPlay && (state.settings.bgMode !== 'image' || state.bgSlides.length < 2)) {
      state.settings.bgPlay = false;
    }
    if (state.settings.bgPlay && state.bgSlides.length >= 2 && state.bgSlides.indexOf(state.bgImage) < 0) {
      state.bgImage = state.bgSlides[0];
      bgImageFixed = true;
    }
    // 轮播被静默纠正（缺图或模式不符）时，需把纠正后的结果写回
    const bgPlayCorrected = state.settings.bgPlay !== sanitizeSettings(rawSettings).bgPlay;

    const hasLinksKey = Object.prototype.hasOwnProperty.call(data, KEY_LINKS);
    const clean = sanitizeLinks(data[KEY_LINKS]);
    if (clean) {
      // 允许空数组：用户主动删光不该被重新塞回默认站点
      state.links = clean;
    } else if (!hasLinksKey || !readOk) {
      state.links = DEFAULT_LINKS.map(function (l) {
        return { id: uid(), name: l.name, url: safeHttpUrl(l.url), pinned: true };
      });
    } else {
      // 数据存在但已损坏：保持空列表，不擅自覆盖
      state.links = [];
    }

    // 只在首次使用时写默认值；读取失败时绝不写回，避免覆盖用户数据
    const writes = [];
    if (readOk && !Object.prototype.hasOwnProperty.call(data, KEY_SETTINGS) || readOk && bgPlayCorrected) { writes.push(persistSettingsNow()); }
    if (readOk && !hasLinksKey) { writes.push(persistLinks()); }
    if (readOk && (bgImageFixed || (migrated && !Object.prototype.hasOwnProperty.call(data, KEY_BG)))) {
      writes.push(persistBgImage(state.bgImage));
    }
    if (readOk && slidesDirty) { writes.push(persistBgSlides()); }
    await Promise.all(writes);

    applyBackground();
    applyLayout();
    applySpotlight();
    applyClock();
    applyDockIcon();
    applyMotionPreference();
    syncView();
    syncFocusVeil();
    buildSwatches();
    syncBgPanels();
    syncClockVisible();
    syncSettingsPanels();
    scheduleClock();
    renderEngineUI();
    renderLinks();
    applySlides();
    updateGlassTint(true);
    setupStorageSync();
    if (appVersionEl) { appVersionEl.textContent = '轻起始页 v' + APP_VERSION; }

    searchInput.focus();
    window.setTimeout(function () { searchInput.focus(); }, 80);
<<<<<<< HEAD
    
    // 添加页面卸载时的清理
    setupCleanup();
  }

  /* ---------------- 清理函数 ---------------- */
  
  function setupCleanup() {
    // 存储需要清理的引用
    const cleanupRefs = {
      mediaListeners: [],
      timers: []
    };
    
    // 保存媒体查询监听器引用以便清理
    if (systemDarkMql) {
      const onSystemChange = function () {
        if (state.settings.theme !== 'system') { return; }
        const scheme = resolveScheme('system');
        root.dataset.scheme = scheme;
        root.style.colorScheme = scheme;
      };
      
      if (systemDarkMql.addEventListener) { 
        systemDarkMql.addEventListener('change', onSystemChange);
        cleanupRefs.mediaListeners.push({ mql: systemDarkMql, handler: onSystemChange, type: 'change' });
      }
      else if (systemDarkMql.addListener) { 
        systemDarkMql.addListener(onSystemChange);
        cleanupRefs.mediaListeners.push({ mql: systemDarkMql, handler: onSystemChange, type: 'listener' });
      }
    }
    
    if (reduceMotionMql) {
      const onMotionChange = function () { applyMotionPreference(); };
      
      if (reduceMotionMql.addEventListener) { 
        reduceMotionMql.addEventListener('change', onMotionChange);
        cleanupRefs.mediaListeners.push({ mql: reduceMotionMql, handler: onMotionChange, type: 'change' });
      }
      else if (reduceMotionMql.addListener) { 
        reduceMotionMql.addListener(onMotionChange);
        cleanupRefs.mediaListeners.push({ mql: reduceMotionMql, handler: onMotionChange, type: 'listener' });
      }
    }
    
    // 页面卸载时执行清理
    window.addEventListener('pagehide', function cleanup() {
      // 清理媒体查询监听器
      cleanupRefs.mediaListeners.forEach(function(ref) {
        if (ref.type === 'change' && ref.mql.removeEventListener) {
          ref.mql.removeEventListener('change', ref.handler);
        } else if (ref.type === 'listener' && ref.mql.removeListener) {
          ref.mql.removeListener(ref.handler);
        }
      });
      
      // 清理定时器（如果有的话）
      if (window.slideTimer) {
        clearTimeout(window.slideTimer);
        delete window.slideTimer;
      }
      
      if (window.clockTimer) {
        clearTimeout(window.clockTimer);
        delete window.clockTimer;
      }
      
      if (window.lensAlignTimer) {
        clearTimeout(window.lensAlignTimer);
        delete window.lensAlignTimer;
      }
      
      // 移除自身监听器
      window.removeEventListener('pagehide', cleanup);
    });
=======
>>>>>>> recovered-history
  }

  init();
}());
