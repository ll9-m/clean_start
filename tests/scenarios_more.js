'use strict';
const H = require('./helpers.js');
const sleep = H.sleep;
const q = JSON.stringify;
const LINKS = (web) => [1, 2, 3].map((i) => ({ id: 'l' + i, name: '站' + i, url: web + '/l' + i, pinned: true }));
const SETTINGS = { engine: 'baidu', customEngine: '', bgMode: 'default', bgColor: '#1b2621', veil: 25, veilFocus: 55, spotSize: 520, spotColor: '#ffffff', spotOn: true, clockScale: 1, stageShift: 0, clockColor: '', dockIcon: 40, showClock: true, theme: 'system', layout: 'grid', dockCount: 9, focusMode: false, reduceMotion: false };
const IMG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const IMG_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const openPanel = async (t) => { await t.clickSel('#dock-all'); await sleep(350); };

module.exports = [
  {
    name: 'F1 收纳夹内拖拽换位只影响该组，组间位置不变',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: [{ id: 'l1', name: '甲', url: web + '/a', pinned: true, group: '学习' }, { id: 'l2', name: '乙', url: web + '/b', pinned: true, group: '学习' }, { id: 'l3', name: '丙', url: web + '/c', pinned: true }, { id: 'l4', name: '丁', url: web + '/d', pinned: true }] }),
    async run(t) {
      await sleep(300); await openPanel(t);
      // 在 .hold-grid 里把 l1 拖到 l2 之后
      await t.js('(function(){var g=document.querySelector("#panel-groups .hold-grid");var a=g.querySelector(".tile[data-id=l1]");var b=g.querySelector(".tile[data-id=l2]");var dt=new DataTransfer();var rb=b.getBoundingClientRect();a.dispatchEvent(new DragEvent("dragstart",{bubbles:true,dataTransfer:dt}));b.dispatchEvent(new DragEvent("dragover",{bubbles:true,cancelable:true,dataTransfer:dt,clientX:rb.right-2,clientY:rb.top+rb.height/2}));a.dispatchEvent(new DragEvent("dragend",{bubbles:true,dataTransfer:dt}));}())');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('组内顺序变成 l2,l1', snap.cs_links.slice(0, 2).map(function (l) { return l.id; }), ['l2', 'l1']);
      H.eq('未分组 l3,l4 顺序不变', snap.cs_links.slice(2).map(function (l) { return l.id; }), ['l3', 'l4']);
      H.eq('分组属性没被改', snap.cs_links.slice(0, 2).map(function (l) { return l.group; }), ['学习', '学习']);
      H.eq('未分组卡片仍在 #panel-grid', await t.js('Array.prototype.map.call(document.querySelectorAll("#panel-grid .tile[data-id]"),function(e){return e.dataset.id;})'), ['l3', 'l4']);
    }
  },
  {
    name: 'F2 未分组区内拖拽不改动收纳夹',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: [{ id: 'l1', name: '甲', url: web + '/a', pinned: true, group: '学习' }, { id: 'l2', name: '乙', url: web + '/b', pinned: true }, { id: 'l3', name: '丙', url: web + '/c', pinned: true }] }),
    async run(t) {
      await sleep(300); await openPanel(t);
      await t.js('(function(){var g=document.getElementById("panel-grid");var a=g.querySelector(".tile[data-id=l2]");var b=g.querySelector(".tile[data-id=l3]");var dt=new DataTransfer();var rb=b.getBoundingClientRect();a.dispatchEvent(new DragEvent("dragstart",{bubbles:true,dataTransfer:dt}));b.dispatchEvent(new DragEvent("dragover",{bubbles:true,cancelable:true,dataTransfer:dt,clientX:rb.right-2,clientY:rb.top+rb.height/2}));a.dispatchEvent(new DragEvent("dragend",{bubbles:true,dataTransfer:dt}));}())');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('l1(学习) 仍在原位', snap.cs_links[0].id, 'l1');
      H.eq('未分组顺序变成 l3,l2', snap.cs_links.slice(1).map(function (l) { return l.id; }), ['l3', 'l2']);
      H.eq('l1 仍属于学习组', snap.cs_links[0].group, '学习');
    }
  },
  {
    name: 'F3 切到纯色背景时停止轮播，池保留',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: true, bgRotate: 5 }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300);
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#bg-tabs)").open=true'); await sleep(100);
      await t.clickSel('#bg-tabs .chip[data-mode=color]'); await sleep(400);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('bgPlay 关闭', snap.cs_settings.bgPlay, false);
      H.eq('轮播池仍保留 2 张', snap.cs_bg_slides.length, 2);
      H.eq('bgMode=color', snap.cs_settings.bgMode, 'color');
    }
  },
  {
    name: 'F4 通过 UI 开关开启轮播',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300);
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#bg-file)").open=true'); await sleep(100);
      await t.clickSel('#bg-play'); await sleep(400);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('UI 开启后 bgPlay=true', snap.cs_settings.bgPlay, true);
      H.eq('间隔滑块可用', await t.js('document.getElementById("bg-rotate-range").disabled'), false);
      // 改间隔为 5s
      await t.js('(function(){var r=document.getElementById("bg-rotate-range");r.value="5";r.dispatchEvent(new Event("input",{bubbles:true}));r.dispatchEvent(new Event("change",{bubbles:true}));})()');
      await sleep(300);
      H.eq('bgRotate 写入 5', await t.js('window.__storageSnapshot__().cs_settings.bgRotate'), 5);
      await sleep(5200);
      H.eq('5 秒后切换了图片', await t.js('window.__storageSnapshot__().cs_bg_image'), IMG_B);
    }
  },
  {
    name: 'F5 轮播图被其他标签页改掉后本页同步',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: false }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A], cs_links: [] }),
    async run(t) {
      await sleep(300);
      await t.js('window.__externalWrite__({cs_bg_slides:' + q([IMG_A, IMG_B]) + '})');
      await sleep(400);
      H.eq('缩略图同步为 2 个', await t.js('document.querySelectorAll("#bg-slides .bg-slide").length'), 2);
      H.eq('轮播开关解禁', await t.js('document.getElementById("bg-play").disabled'), false);
    }
  },
];
