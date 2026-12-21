'use strict';
const H = require('./helpers.js');
const sleep = H.sleep;
const q = JSON.stringify;
const LINKS = (web) => [1, 2, 3].map((i) => ({ id: 'l' + i, name: '站' + i, url: web + '/l' + i, pinned: true }));
const SETTINGS = { engine: 'baidu', customEngine: '', bgMode: 'default', bgColor: '#1b2621', veil: 25, veilFocus: 55, spotSize: 520, spotColor: '#ffffff', spotOn: true, clockScale: 1, stageShift: 0, clockColor: '', dockIcon: 40, showClock: true, theme: 'system', layout: 'grid', dockCount: 9, focusMode: false, reduceMotion: false };
const openPanel = async (t) => { await t.clickSel('#dock-all'); await sleep(350); };
const openData = async (t) => { await t.clickSel('#settings-btn'); await sleep(300); await t.js('document.querySelector("details.group:has(#data-file)").open=true'); };

module.exports = [
  {
    name: 'E1 按 group 分桶：收纳夹只出现在面板，dock 不变',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: [{ id: 'l1', name: '甲', url: web + '/a', pinned: true, group: '学习' }, { id: 'l2', name: '乙', url: web + '/b', pinned: true, group: '学习' }, { id: 'l3', name: '丙', url: web + '/c', pinned: true }, { id: 'l4', name: '丁', url: web + '/d', pinned: true, group: '工具' }] }),
    async run(t) {
      await sleep(300);
      H.eq('dock 仍是 4 张（不显示收纳夹）', await t.js('document.querySelectorAll("#grid .tile[data-id]").length'), 4);
      await openPanel(t);
      H.eq('未分组区 1 张（丙）', await t.js('Array.prototype.map.call(document.querySelectorAll("#panel-grid .tile[data-id]"),function(e){return e.dataset.name;})'), ['丙']);
      H.eq('收纳夹 2 个', await t.js('document.querySelectorAll("#panel-groups details.hold").length'), 2);
      H.eq('第一个收纳夹名/数量', await t.js('(function(){var d=document.querySelector("#panel-groups details.hold");return d.dataset.group+":"+d.querySelectorAll(".tile[data-id]").length;})()'), '学习:2');
      H.eq('收纳夹 summary 计数文字', await t.js('document.querySelector("#panel-groups .hold-count").textContent'), '2 个');
      H.eq('面板内卡片总数 4', await t.js('document.querySelectorAll("#dock-panel .tile[data-id]").length'), 4);
      H.eq('添加按钮仍在未分组区', await t.js('document.querySelectorAll("#panel-grid .tile.add").length'), 1);
    }
  },
  {
    name: 'E2 折叠收纳夹后隐藏其卡片，计数仍显示',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: [{ id: 'l1', name: '甲', url: web + '/a', pinned: true, group: '学习' }, { id: 'l2', name: '乙', url: web + '/b', pinned: true, group: '学习' }] }),
    async run(t) {
      await sleep(300); await openPanel(t);
      H.eq('展开时可见 2 张', await t.js('document.querySelector("#panel-groups details.hold").open && document.querySelector("#panel-groups details.hold .tile[data-id]").offsetParent !== null'), true);
      await t.clickSel('#panel-groups .hold-summary'); await sleep(250);
      H.eq('折叠后 details.open=false', await t.js('document.querySelector("#panel-groups details.hold").open'), false);
      H.eq('折叠后卡片不可见（零尺寸）', await t.js('document.querySelector("#panel-groups details.hold .tile[data-id]").getBoundingClientRect().height === 0'), true);
      H.eq('计数仍显示 2 个', await t.js('document.querySelector("#panel-groups .hold-count").textContent'), '2 个');
      await t.clickSel('#panel-groups .hold-summary'); await sleep(250);
      H.eq('再点展开', await t.js('document.querySelector("#panel-groups details.hold").open'), true);
    }
  },
  {
    name: 'E3 编辑卡片改收纳夹：从无分组移到「工具」，dock 不变',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await sleep(300); await openPanel(t);
      // 点第一张卡的编辑按钮
      await t.js('document.querySelector("#panel-grid .tile[data-id] .tile-actions .tile-action").click()');
      await sleep(400);
      H.eq('编辑表单打开', await t.js('document.getElementById("link-modal").hidden'), false);
      H.eq('收纳夹输入框存在', await t.js('typeof document.getElementById("link-group").value'), 'string');
      await t.js('document.getElementById("link-group").value="工具"');
      await t.js('document.getElementById("link-save").click()');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('存储里 l1.group=工具', snap.cs_links.filter(function (l) { return l.id === 'l1'; })[0].group, '工具');
      H.eq('dock 仍是 3 张', await t.js('document.querySelectorAll("#grid .tile[data-id]").length'), 3);
      H.eq('面板出现 1 个收纳夹', await t.js('document.querySelectorAll("#panel-groups details.hold").length'), 1);
      H.eq('未分组区剩 2 张', await t.js('document.querySelectorAll("#panel-grid .tile[data-id]").length'), 2);
    }
  },
  {
    name: 'E4 编辑时清空收纳夹 = 移出分组',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: [{ id: 'l1', name: '甲', url: web + '/a', pinned: true, group: '学习' }, { id: 'l2', name: '乙', url: web + '/b', pinned: true, group: '学习' }] }),
    async run(t) {
      await sleep(300); await openPanel(t);
      await t.js('document.querySelector("#panel-groups .tile[data-id] .tile-actions .tile-action").click()');
      await sleep(400);
      H.eq('表单回填已有收纳夹', await t.js('document.getElementById("link-group").value'), '学习');
      await t.js('document.getElementById("link-group").value="  "');
      await t.js('document.getElementById("link-save").click()');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('l1 已无 group 字段', snap.cs_links.filter(function (l) { return l.id === 'l1'; })[0].group, undefined);
      H.eq('收纳夹剩 1 张', await t.js('document.querySelectorAll("#panel-groups .hold-grid .tile[data-id]").length'), 1);
    }
  },
  {
    name: 'E5 导入带 group 的备份：合法保留、超长截断、非字符串忽略',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await openData(t);
      const links = [
        { id: 'g1', name: 'A', url: 'https://a.example/', pinned: true, group: '  学习  ' },
        { id: 'g2', name: 'B', url: 'https://b.example/', pinned: true, group: '一二三四五六七八九十一二三四五六七八九十一二三四五' },
        { id: 'g3', name: 'C', url: 'https://c.example/', pinned: true, group: 123 },
        { id: 'g4', name: 'D', url: 'https://d.example/', pinned: true, group: '   ' }
      ];
      await t.setFile('#data-file', 'groups.json', q({ app: 'clean-start', version: 9, settings: SETTINGS, links: links }));
      await sleep(700);
      const snap = await t.js('window.__storageSnapshot__()');
      const by = {}; snap.cs_links.forEach(function (l) { by[l.id] = l; });
      H.eq('g1 group 去空格', by.g1.group, '学习');
      H.eq('g2 group 截断到 20 字', by.g2.group.length, 20);
      H.eq('g3 非字符串 group 被忽略', by.g3.group, undefined);
      H.eq('g4 纯空白 group 被忽略', by.g4.group, undefined);
    }
  },
  {
    name: 'E6 导出备份包含 group 字段',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: [{ id: 'l1', name: '甲', url: web + '/a', pinned: true, group: '学习' }] }),
    async run(t) {
      await sleep(300);
      // 拦截导出：替换 URL.createObjectURL 捕获 Blob 文本
      const text = await t.js('(function(){return new Promise(function(resolve){var orig=URL.createObjectURL;URL.createObjectURL=function(blob){blob.text().then(function(t){resolve(t);});return orig.call(URL,blob);};document.getElementById("settings-btn").click();setTimeout(function(){document.getElementById("data-export").click();},300);});})()');
      const parsed = JSON.parse(text);
      H.eq('导出 version=9', parsed.version, 9);
      H.eq('导出 links 含 group', parsed.links[0].group, '学习');
      H.eq('导出含 bgSlides 数组', Array.isArray(parsed.bgSlides), true);
    }
  },
];
