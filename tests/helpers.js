// CDP 标签页封装：打开标签页、注入存储桩、提供真实输入事件（鼠标 / 键盘 / 粘贴）。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openTab(cfg, sc) {
  const { EDGE, PORT, PAGE, WEB, MOCK_SRC } = cfg;
  const resp = await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent('about:blank'), { method: 'PUT' });
  const target = await resp.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;
  const errors = [];
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++seq;
    const t = setTimeout(() => { pending.delete(id); reject(new Error('CDP 超时 ' + method)); }, 20000);
    pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (!m.id && m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push('JS: ' + (d.exception && d.exception.description ? d.exception.description : d.text).split('\n')[0]);
      return;
    }
    if (!m.id && m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      const text = (m.params.args || []).map((a) => a.value || a.description || '').join(' ');
      if (!/Failed to load resource|ERR_|favicon/i.test(text)) { errors.push('console: ' + text); }
      return;
    }
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) { p.reject(new Error(JSON.stringify(m.error))); } else { p.resolve(m.result); }
    }
  });
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const profile = { data: (sc.data ? sc.data(WEB) : {}), failGets: (sc.opts && sc.opts.mockFailGets) || 0, getDelayMs: (sc.opts && sc.opts.getDelayMs) || 0, setDelayMs: (sc.opts && sc.opts.setDelayMs) || 0, setFails: !!(sc.opts && sc.opts.setFails), listeners: [] };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: (sc.opts && sc.opts.width) || 1440, height: (sc.opts && sc.opts.height) || 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { media: 'screen', features: [{ name: 'prefers-color-scheme', value: (sc.opts && sc.opts.scheme) || 'light' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__CS_MOCK__ = ' + JSON.stringify(profile) + ';\n' + MOCK_SRC });
  const t = {
    ws, send, errors, WEB,
    async js(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) { throw new Error('页面异常: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).split('\n')[0]); }
      return r.result.value;
    },
    async goto(url, wait) { await send('Page.navigate', { url }); await sleep(wait || 1300); },
    async reload(wait) { await send('Page.reload', {}); await sleep(wait || 1400); },
    async shot(name) { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync(path.join(os.tmpdir(), name), Buffer.from(r.data, 'base64')); },
    async key(k, vk, mods) {
      const code = /^[0-9]$/.test(k) ? 'Digit' + k : k;
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods || 0 });
      if (k.length === 1) { await send('Input.dispatchKeyEvent', { type: 'char', text: k, key: k, code, windowsVirtualKeyCode: vk }); }
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods || 0 });
      await sleep(100);
    },
    async enter() { await t.key('Enter', 13); await sleep(120); },
    async paste(text) { await send('Input.insertText', { text }); await sleep(80); },
    async clickAt(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      await sleep(300);
    },
    async clickSel(sel) {
      const p = await t.js('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;e.scrollIntoView({block:"center",inline:"center"});var r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()');
      if (!p) { throw new Error('元素不存在: ' + sel); }
      await t.clickAt(p.x, p.y);
    },
    // 把文件内容塞进指定 file input 的 files，再派发 change（只接受 File/Blob 的路径以 CDP DOM.setFileInputFiles 保守处理：使用 DataTransfer）
    async setFile(inputSel, name, content, mime) {
      await t.js('(function(){var dt=new DataTransfer();dt.items.add(new File([' + JSON.stringify(content) + '],' + JSON.stringify(name) + ',{type:' + JSON.stringify(mime || 'application/json') + '}));var i=document.querySelector(' + JSON.stringify(inputSel) + ');i.files=dt.files;i.dispatchEvent(new Event("change",{bubbles:true}));}())');
      await sleep(160);
    },
    async close() { try { ws.close(); } catch (e) {} await fetch('http://127.0.0.1:' + PORT + '/json/close/' + target.id).catch(() => {}); }
  };
  await t.goto(PAGE, (sc.opts && sc.opts.wait) || 1300);
  return t;
}

module.exports = { openTab, sleep };
