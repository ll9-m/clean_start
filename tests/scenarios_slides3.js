'use strict';
const H = require('./helpers.js');
const sleep = H.sleep;
const q = JSON.stringify;
const SETTINGS = { engine: 'baidu', customEngine: '', bgMode: 'default', bgColor: '#1b2621', veil: 25, veilFocus: 55, spotSize: 520, spotColor: '#ffffff', spotOn: true, clockScale: 1, stageShift: 0, clockColor: '', dockIcon: 40, showClock: true, theme: 'system', layout: 'grid', dockCount: 9, focusMode: false, reduceMotion: false };
const IMG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const IMG_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const IMG_C = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const openBg = async (t) => { await t.clickSel('#settings-btn'); await sleep(300); await t.js('document.querySelector("details.group:has(#bg-file)").open=true'); await sleep(150); };
const openData = async (t) => { await t.clickSel('#settings-btn'); await sleep(300); await t.js('document.querySelector("details.group:has(#data-file)").open=true'); await sleep(100); };
const backup = (over) => Object.assign({ app: 'clean-start', version: 9, settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), bgImage: IMG_B, bgSlides: [IMG_B, IMG_C], links: [] }, over || {});

module.exports = [
  {
    name: 'G5 导入备份默认合并壁纸：保留现有轮播并去重追加',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300); await openData(t);
      H.eq('合并开关默认勾选', await t.js('document.getElementById("import-merge-bg").checked'), true);
      await t.setFile('#data-file', 'b.json', q(backup())); await sleep(900);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('轮播池合并后是 A,B,C（去重）', snap.cs_bg_slides, [IMG_A, IMG_B, IMG_C]);
      H.eq('当前背景仍保留 A', snap.cs_bg_image, IMG_A);
      H.eq('bgMode 仍为 image', snap.cs_settings.bgMode, 'image');
      H.ok('toast 说明合并了几张', /合并 1 张/.test(await t.js('document.getElementById("toast").textContent')));
      H.eq('缩略图 3 个', await t.js('document.querySelectorAll("#bg-slides .bg-slide").length'), 3);
    }
  },
  {
    name: 'G6 取消合并勾选：按备份原样覆盖轮播池',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A], cs_links: [] }),
    async run(t) {
      await sleep(300); await openData(t);
      await t.clickSel('#import-merge-bg'); await sleep(200);
      H.eq('取消勾选后 unchecked', await t.js('document.getElementById("import-merge-bg").checked'), false);
      await t.setFile('#data-file', 'b.json', q(backup())); await sleep(900);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('轮播池被替换为备份的 B,C', snap.cs_bg_slides, [IMG_B, IMG_C]);
      H.eq('当前背景变成备份里的 B', snap.cs_bg_image, IMG_B);
    }
  },
  {
    name: 'G7 合并壁纸时保留现有 bgPlay / bgRotate 与轮播状态',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: true, bgRotate: 45 }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300); await openData(t);
      await t.setFile('#data-file', 'b.json', q(backup({ settings: Object.assign({}, SETTINGS, { bgMode: 'color', bgPlay: false, bgRotate: 5 }), bgImage: '', bgSlides: [IMG_C] }))); await sleep(900);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('轮播池变成 A,B,C', snap.cs_bg_slides, [IMG_A, IMG_B, IMG_C]);
      H.eq('bgPlay 保留为 true', snap.cs_settings.bgPlay, true);
      H.eq('bgRotate 保留为 45', snap.cs_settings.bgRotate, 45);
      H.eq('bgMode 保留为 image', snap.cs_settings.bgMode, 'image');
      H.eq('当前背景保留 A', snap.cs_bg_image, IMG_A);
    }
  },
  {
    name: 'G8 现有背景是本机图但不在池里：合并时一并纳入池',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [], cs_links: [] }),
    async run(t) {
      await sleep(300); await openData(t);
      await t.setFile('#data-file', 'b.json', q(backup())); await sleep(900);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('当前图 A 被纳入池', snap.cs_bg_slides[0], IMG_A);
      H.eq('备份图也并入', snap.cs_bg_slides.length, 3);
      H.eq('当前背景仍是 A', snap.cs_bg_image, IMG_A);
    }
  },
  {
    name: 'G9 预览 × 只隐藏当前背景，不清空轮播池',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: true }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300); await openBg(t);
      await t.clickSel('#bg-preview-clear'); await sleep(500);
      let snap = await t.js('window.__storageSnapshot__()');
      H.eq('轮播池仍保留 2 张', snap.cs_bg_slides.length, 2);
      H.eq('bgMode 回默认', snap.cs_settings.bgMode, 'default');
      H.eq('bgPlay 关闭', snap.cs_settings.bgPlay, false);
      H.eq('缩略图仍可见 2 个', await t.js('document.querySelectorAll("#bg-slides .bg-slide").length'), 2);
      // 点第一张重新启用
      await t.clickSel('#bg-slides .bg-slide:nth-child(1) .bg-slide-pick'); await sleep(500);
      snap = await t.js('window.__storageSnapshot__()');
      H.eq('点缩略图后 bgMode=image 且当前背景=A', [snap.cs_settings.bgMode, snap.cs_bg_image], ['image', IMG_A]);
    }
  },
  {
    name: 'G10 清除自定义背景按钮仍清空全部',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300); await openBg(t);
      await t.clickSel('#bg-clear'); await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('轮播池清空', (snap.cs_bg_slides || []).length, 0);
      H.eq('背景回默认', [snap.cs_settings.bgMode, snap.cs_bg_image || ''], ['default', '']);
    }
  },
  {
    name: 'G12 旧备份只有单张本机 bgImage 时，合并也会并入轮播池',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A], cs_links: [] }),
    async run(t) {
      await sleep(300); await openData(t);
      await t.setFile('#data-file', 'old.json', q(backup({ bgImage: IMG_B, bgSlides: undefined }))); await sleep(900);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('池变为 A,B', snap.cs_bg_slides, [IMG_A, IMG_B]);
      H.eq('当前背景仍是 A', snap.cs_bg_image, IMG_A);
      H.ok('toast 说明合并', /合并 1 张/.test(await t.js('document.getElementById("toast").textContent')));
    }
  },
  {
    name: 'G11 隐藏当前背景后，点已选过的图可恢复',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_B, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300); await openBg(t);
      await t.clickSel('#bg-preview-clear'); await sleep(400);
      await t.clickSel('#bg-slides .bg-slide:nth-child(2) .bg-slide-pick'); await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('恢复为 IMG_B', [snap.cs_settings.bgMode, snap.cs_bg_image], ['image', IMG_B]);
    }
  },
];
