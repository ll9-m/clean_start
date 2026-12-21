'use strict';
// 场景清单：每个场景接收一个独立标签页（带内存 storage 桩）。
// 命名约定：B* = bug 复现/回归；修复前应为红，修复后转绿。
const H = require('./helpers.js');
const sleep = H.sleep;
const q = JSON.stringify;

const LINKS = (web) => [1, 2, 3].map((i) => ({ id: 'l' + i, name: '站' + i, url: web + '/l' + i, pinned: true }));
const SETTINGS = { engine: 'baidu', customEngine: '', bgMode: 'default', bgColor: '#1b2621', veil: 25, veilFocus: 55, spotSize: 520, spotColor: '#ffffff', spotOn: true, clockScale: 1, stageShift: 0, clockColor: '', dockIcon: 40, showClock: true, theme: 'system', layout: 'grid', dockCount: 9, focusMode: false, reduceMotion: false };
const openData = async (t) => { await t.clickSel('#settings-btn'); await sleep(300); await t.js('document.querySelector("details.group:has(#data-file)").open=true'); };

module.exports = [
  {
    name: '冒烟：首屏渲染',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await sleep(400);
      H.eq('底栏渲染 3 张卡', await t.js('document.querySelectorAll("#grid .tile[data-id]").length'), 3);
      H.eq('主题跟随系统（浅色）', await t.js('document.documentElement.dataset.scheme'), 'light');
    }
  },
  {
    name: 'B1 导入：settings 为字符串的非法备份不应改数据',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await openData(t);
      await t.setFile('#data-file', 'bad.json', '{"app":"clean-start","version":8,"settings":"oops"}');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('cs_settings 保持原值', snap.cs_settings.engine, 'baidu');
      H.eq('toast 提示格式不正确', await t.js('document.getElementById("toast").textContent'), '文件格式不正确');
    }
  },
  {
    name: 'B1b 导入：非备份 JSON / 缺 app 标识不应覆盖',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await openData(t);
      await t.setFile('#data-file', 'other.json', '{"name":"package","version":"1.0.0"}');
      await sleep(500);
      H.eq('非备份 JSON 被拒绝', await t.js('document.getElementById("toast").textContent'), '文件格式不正确');
      await t.setFile('#data-file', 'noapp.json', '{"version":8,"settings":{"theme":"light"},"links":[]}');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('缺 app 标识不覆盖主题', snap.cs_settings.theme, 'system');
      H.eq('缺 app 标识不清空捷径', snap.cs_links.length, 3);
    }
  },
  {
    name: 'B2 导入：bool 型 settings/links 不应被接受',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await openData(t);
      await t.setFile('#data-file', 'bools.json', '{"app":"clean-start","version":8,"settings":true,"links":"abc"}');
      await sleep(600);
      H.eq('toast 提示格式不正确', await t.js('document.getElementById("toast").textContent'), '文件格式不正确');
      H.eq('数据保持不变', (await t.js('window.__storageSnapshot__()')).cs_links.length, 3);
    }
  },
  {
    name: 'B3 导入：含非法链接的备份应提示跳过数量',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      const backup = { app: 'clean-start', version: 8, settings: SETTINGS, links: [{ id: 'x1', name: 'A', url: 'https://a.example/', pinned: true }, { id: 'x2', name: 'B', url: 'javascript:alert(1)', pinned: true }] };
      await openData(t);
      await t.setFile('#data-file', 'mixed.json', q(backup));
      await sleep(600);
      const toast = await t.js('document.getElementById("toast").textContent');
      H.ok('导入提示包含跳过/无效信息', /跳过|无效|1\s*条/.test(toast));
      const snap = await t.js('window.__storageSnapshot__()');
      H.ok('不含 javascript: 链接', !JSON.stringify(snap.cs_links || []).includes('javascript:'));
      H.eq('保留合法链接', snap.cs_links.length, 1);
    }
  },
  {
    name: 'B4 导入：非法主题回退默认但保留其余设置（回归）',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      const s = Object.assign({}, SETTINGS, { theme: 'neon', dockCount: 15, engine: 'bing' });
      await openData(t);
      await t.setFile('#data-file', 'neon.json', q({ app: 'clean-start', version: 9, settings: s, links: [] }));
      await sleep(700);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('备份被接受', await t.js('document.getElementById("toast").textContent'), '备份已导入');
      H.eq('非法字段回退、其余保留', [snap.cs_settings.theme, snap.cs_settings.dockCount, snap.cs_settings.engine], ['system', 15, 'bing']);
    }
  },
  {
    name: 'B5 导入/重置竞态：导入写入期间重置被拦截，无半截写入',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await openData(t);
      const backup = { app: 'clean-start', version: 8, settings: Object.assign({}, SETTINGS, { theme: 'dark' }), links: [{ id: 'z1', name: 'Z', url: 'https://z.example/', pinned: true }] };
      await t.js('window.__STATS__.setDelayMs = 600');
      await t.setFile('#data-file', 'slow.json', q(backup));
      await sleep(30);
      H.eq('导入写入期间数据区按钮被禁用', await t.js('document.getElementById("data-reset").disabled'), true);
      // 强行点击（绕过 disabled），验证监听器本身也会拦截
      await t.js('(function(){var b=document.getElementById("data-reset");b.disabled=false;b.click();})()');
      await sleep(120);
      H.eq('导入进行中不弹重置确认框', await t.js('document.getElementById("confirm-modal").hidden'), true);
      await sleep(1600);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('最终存储是完整导入结果', [snap.cs_links.length, snap.cs_settings.theme], [1, 'dark']);
      H.eq('页面底栏与存储一致', await t.js('document.querySelectorAll("#grid .tile[data-id]").length'), 1);
    }
  },
  {
    name: 'B6 首次运行：写入默认 settings 与 links（回归）',
    data: () => ({}),
    async run(t) {
      await sleep(500);
      H.eq('首次写入 settings 与 links', await t.js('window.__STATS__.sets.map(function(s){return s.keys.join(",")}).sort()'), ['cs_links', 'cs_settings']);
      H.eq('默认 2 个快捷方式', await t.js('document.querySelectorAll("#grid .tile[data-id]").length'), 2);
    }
  },
  {
    name: 'B7 读取失败：不回写默认值（回归）',
    opts: { mockFailGets: 1 },
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await sleep(600);
      H.eq('读取失败后未写入', await t.js('window.__STATS__.sets.length'), 0);
    }
  },
  {
    name: 'B8 多标签：外部删除/改设置应同步到本页',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await sleep(400);
      await t.js('window.__externalWrite__({cs_links:' + q(LINKS(t.WEB).slice(0, 2)) + '})');
      await sleep(300);
      H.eq('外部删除后底栏同步为 2 张', await t.js('document.querySelectorAll("#grid .tile[data-id]").length'), 2);
      await t.js('window.__externalWrite__({cs_settings:' + q(Object.assign({}, SETTINGS, { theme: 'dark' })) + '})');
      await sleep(300);
      H.eq('外部改设置后主题同步为深色', await t.js('document.documentElement.dataset.theme'), 'dark');
    }
  },
  {
    name: 'B22 图片探活超时后慢加载不应用（回归）',
    data: () => ({ cs_links: [{ id: 'l1', name: '站1', url: 'https://a.example/', pinned: true }] }),
    async run(t) {
      await t.js('(function(){var O=window.Image;window.Image=function(){var img=new O();var _src="";Object.defineProperty(img,"src",{get:function(){return _src;},set:function(v){_src=v;setTimeout(function(){img.dispatchEvent(new Event("load"));},(String(v).indexOf("slow")>=0?9000:10));}});return img;};}())');
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#bg-url)").open=true');
      await t.js('(function(){var i=document.getElementById("bg-url");i.value="https://img.example/slow.png";i.dispatchEvent(new Event("input",{bubbles:true}));})()');
      await t.clickSel('#bg-url-apply');
      await sleep(9500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('超时后 bgMode 仍为默认', snap.cs_settings.bgMode, 'default');
      H.eq('超时后未写入背景图', snap.cs_bg_image || '', '');
    }
  },
  {
    name: 'C1 连点保存：慢写盘时不应重复新增',
    opts: { setDelayMs: 400 },
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await sleep(300);
      await t.clickSel('#dock-all'); await sleep(350);
      await t.clickSel('#panel-grid .tile.add'); await sleep(300);
      await t.js('document.getElementById("link-name").value="新站";document.getElementById("link-url").value="https://new.example/";');
      await t.js('document.getElementById("link-save").click();document.getElementById("link-save").click();');
      await sleep(1500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('只新增 1 条（不重复）', snap.cs_links.length, 4);
    }
  },
  {
    name: 'C2 删除首张后 dock 角标重新编号',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await sleep(400);
      await t.clickSel('#dock-all'); await sleep(350);
      await t.js('(function(){var t=document.querySelector("#panel-grid .tile[data-id]");t.querySelector(".tile-actions .del").click();}())');
      await sleep(200); await t.clickSel('#confirm-ok'); await sleep(500);
      H.eq('面板剩余 2 张', await t.js('document.querySelectorAll("#panel-grid .tile[data-id]").length'), 2);
      await t.clickSel('#dock-panel-close'); await sleep(400);
      H.eq('dock 剩余 2 张', await t.js('document.querySelectorAll("#grid .tile[data-id]").length'), 2);
      H.eq('dock 角标重新编号 1,2', await t.js('Array.prototype.map.call(document.querySelectorAll("#grid .tile-index"),function(e){return e.textContent;})'), ['1', '2']);
    }
  },
  {
    name: 'C3 导入旧版备份（无新字段）应补默认不报错',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      const old = { app: 'clean-start', version: 3, settings: { engine: 'google', theme: 'dark' }, links: [] };
      await openData(t);
      await t.setFile('#data-file', 'v3.json', q(old));
      await sleep(600);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('旧备份被接受', await t.js('document.getElementById("toast").textContent'), '备份已导入');
      H.eq('旧备份缺的新字段补默认（dockCount=9）', snap.cs_settings.dockCount, 9);
      H.eq('旧备份字段保留', [snap.cs_settings.engine, snap.cs_settings.theme], ['google', 'dark']);
    }
  },
  {
    name: 'C4 空文件/纯空白导入不应崩',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await openData(t);
      await t.setFile('#data-file', 'empty.json', '');
      await sleep(400);
      H.eq('空文件提示格式不正确', await t.js('document.getElementById("toast").textContent'), '文件格式不正确');
    }
  },
  {
    name: 'C5 导入含 HTML 的名称应作为纯文本渲染（防注入）',
    data: () => ({ cs_settings: SETTINGS, cs_links: [] }),
    async run(t) {
      const b = { app: 'clean-start', version: 8, settings: SETTINGS, links: [{ id: 'h1', name: '<img src=x onerror=window.__XSS__=1>', url: 'https://evil.example/', pinned: true }] };
      await openData(t);
      await t.setFile('#data-file', 'xss.json', q(b));
      await sleep(700);
      H.eq('未执行注入脚本', await t.js('typeof window.__XSS__'), 'undefined');
      H.eq('名称按纯文本显示', await t.js('document.querySelector("#grid .tile .tile-name").textContent'), '<img src=x onerror=window.__XSS__=1>');
    }
  },
  {
    name: 'C7 写盘失败时导入不应误报成功',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await sleep(400);
      await openData(t);
      await t.js('window.__STATS__.setFails = true');
      const b = { app: 'clean-start', version: 8, settings: Object.assign({}, SETTINGS, { theme: 'dark' }), links: [{ id: 'q1', name: 'Q', url: 'https://q.example/', pinned: true }] };
      await t.setFile('#data-file', 'ok.json', q(b));
      await sleep(900);
      const toast = await t.js('document.getElementById("toast").textContent');
      H.ok('写失败时最终提示不是「备份已导入」', toast !== '备份已导入');
      console.log('  INFO 最终 toast=' + toast);
    }
  },
  {
    name: 'C6 超过 200 条导入应被截断',
    data: () => ({ cs_settings: SETTINGS, cs_links: [] }),
    async run(t) {
      const links = []; for (let i = 0; i < 250; i += 1) { links.push({ id: 'm' + i, name: 'M' + i, url: 'https://m' + i + '.example/', pinned: true }); }
      await openData(t);
      await t.setFile('#data-file', 'many.json', q({ app: 'clean-start', version: 8, settings: SETTINGS, links: links }));
      await sleep(1200);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('截断到 200 条', snap.cs_links.length, 200);
    }
  },
];
