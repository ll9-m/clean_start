/**
 * clean-start 浏览器联动测试（headless Edge + CDP，零依赖）。
 * 用法：node tests/e2e.js [场景过滤]
 * 每个场景开启一个新标签页，注入内存版 chrome.storage 桩（含 onChanged 广播、异步写入、读取失败注入）。
 * 场景读取的是真实页面 DOM / 真实事件，不是内部函数。
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const ROOT = path.resolve(__dirname, '..', 'clean-start');
const PAGE = 'file:///' + ROOT.replace(/\\/g, '/') + '/newtab.html';
const EDGE = process.env.EDGE_PATH || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'
].find((p) => fs.existsSync(p));
const PORT = Number(process.env.CDP_PORT || 9471);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FILTER = process.argv[2] || '';

let pass = 0, fail = 0; const failures = [];
function eq(label, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass += 1; console.log('  OK   ' + label); }
  else { fail += 1; const m = label + ' 期望=' + e + ' 实际=' + a; failures.push(m); console.log('  FAIL ' + m); }
}
function ok(label, v) { eq(label, !!v, true); }

function startWeb() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><title>nav ' + req.url + '</title><p id="nav">' + req.url + '</p>');
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

// 页面内运行的存储桩源码。全局变量由 __CS_MOCK__ 控制（每次导航由 Page.addScriptToEvaluateOnNewDocument 注入）。
const MOCK_SRC = `(function () {
  var P = window.__CS_MOCK__ || {};
  var MOCK = P.data || {};
  var stats = { failGets: P.failGets || 0, getDelayMs: P.getDelayMs || 0, setDelayMs: P.setDelayMs || 0, setFails: !!P.setFails, sets: [], gets: 0 };
  window.__WRITES__ = [];
  window.__STATS__ = stats;
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function listeners() { return (P.listeners || []); }
  var local = {
    get: function (keys) {
      stats.gets += 1;
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          if (stats.failGets > 0) { stats.failGets -= 1; reject(new Error('mock read failure')); return; }
          var out = {};
          if (keys === null || keys === undefined) { out = clone(MOCK); }
          else { (typeof keys === 'string' ? [keys] : keys).forEach(function (k) { if (k !== null && Object.prototype.hasOwnProperty.call(MOCK, k)) { out[k] = clone(MOCK[k]); } }); }
          resolve(out);
        }, stats.getDelayMs);
      });
    },
    set: function (o) {
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          if (stats.setFails) { reject(new Error('mock write failure')); return; }
          var changes = {};
          var bytes = 0;
          Object.keys(o).forEach(function (k) {
            var changed = JSON.stringify(MOCK[k]) !== JSON.stringify(o[k]);
            bytes += JSON.stringify(o[k]).length;
            if (changed) { changes[k] = { oldValue: clone(MOCK[k]), newValue: clone(o[k]) }; }
            MOCK[k] = clone(o[k]);
          });
          window.__WRITES__.push({ keys: Object.keys(o), bytes: bytes });
          stats.sets.push({ keys: Object.keys(o), bytes: bytes });
          listeners().forEach(function (fn) { if (Object.keys(changes).length) { setTimeout(function () { fn(changes, 'local'); }, 0); } });
          resolve();
        }, stats.setDelayMs);
      });
    },
    remove: function (k) { delete MOCK[k]; return Promise.resolve(); }
  };
  Object.defineProperty(window, 'chrome', { configurable: true, writable: true, value: { storage: { local: local, onChanged: { addListener: function (fn) { P.listeners = P.listeners || []; P.listeners.push(fn); } } } } });
  // 模拟另一个标签页写入后浏览器广播 onChanged（不经过本页 set）
  window.__externalWrite__ = function (obj) {
    var changes = {};
    Object.keys(obj).forEach(function (k) { changes[k] = { oldValue: clone(MOCK[k]), newValue: clone(obj[k]) }; MOCK[k] = clone(obj[k]); });
    listeners().forEach(function (fn) { fn(changes, 'local'); });
  };
  window.__storageSnapshot__ = function () { return clone(MOCK); };
}());`;

async function main() {
  if (!EDGE) { console.error('找不到 Edge，可用 EDGE_PATH 指定'); process.exit(2); }
  const web = await startWeb();
  const WEB = 'http://127.0.0.1:' + web.address().port;
  const profileDir = path.join(os.tmpdir(), 'cs-e2e-' + Date.now());
  const child = spawn(EDGE, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profileDir,
    '--window-size=1440,900', 'about:blank'
  ], { stdio: 'ignore' });
  let version = '';
  for (let i = 0; i < 80 && !version; i += 1) {
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) { version = (await r.json()).Browser; } } catch (e) { /* retry */ }
    if (!version) { await sleep(250); }
  }
  console.log('浏览器：' + version);

  // 把场景钩子放进全局：e2e 文件本身不在页面内执行，只负责调度
  const helpers = require('./helpers.js');
  helpers.eq = eq; helpers.ok = ok; helpers.sleep = sleep;
  // 场景文件：核心回归 + 轮播 + 收纳夹；设置 CS_SCENARIOS 可只跑某个专项文件
  const files = process.env.CS_SCENARIOS ? [process.env.CS_SCENARIOS] : ['scenarios.js', 'scenarios_slides.js', 'scenarios_slides2.js', 'scenarios_slides3.js', 'scenarios_groups.js', 'scenarios_more.js', 'scenarios_version.js', 'scenarios_ui.js'];
  const scenarios = files.reduce(function (acc, f) { return acc.concat(require('./' + f)); }, []);
  try {
    for (const sc of scenarios) {
      if (FILTER && !sc.name.includes(FILTER)) { continue; }
      console.log('\n===== ' + sc.name + ' =====');
      let t;
      try { t = await helpers.openTab({ EDGE, PORT, PAGE, WEB, MOCK_SRC }, sc); }
      catch (e) { fail += 1; const m = '场景初始化失败: ' + e.message; failures.push(m); console.log('  FAIL ' + m); continue; }
      try { await sc.run(t, { WEB }); } catch (e) { fail += 1; const m = '场景异常中断: ' + e.message; failures.push(m); console.log('  FAIL ' + m); }
      eq('场景无页面异常', t.errors.join(' | '), '');
      await t.close();
    }
  } finally {
    try { child.kill(); } catch (e) {}
    web.close();
    await sleep(300);
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) {}
  }
  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  if (failures.length) { console.log(failures.map((f) => ' ✗ ' + f).join('\n')); }
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
