'use strict';
const H = require('./helpers.js');
const sleep = H.sleep;
const q = JSON.stringify;
const LINKS = (web) => [1, 2, 3].map((i) => ({ id: 'l' + i, name: '站' + i, url: web + '/l' + i, pinned: true }));
const SETTINGS = { engine: 'baidu', customEngine: '', bgMode: 'default', bgColor: '#1b2621', veil: 25, veilFocus: 55, spotSize: 520, spotColor: '#ffffff', spotOn: true, clockScale: 1, stageShift: 0, clockColor: '', dockIcon: 40, showClock: true, theme: 'system', layout: 'grid', dockCount: 9, focusMode: false, reduceMotion: false };
// 1x1 png 两种不同字节（合法 base64 data URL）
const IMG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const IMG_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

module.exports = [
  {
    name: 'D1 本机多选图片加入轮播池',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await sleep(300);
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#bg-file)").open=true'); await sleep(150);
      // 构造两张合法 PNG 的 File 并一次性塞进 multiple input
      await t.js('(async function(){const mk=async function(b64){const r=await fetch("data:image/png;base64,"+b64);const b=await r.blob();return new File([b],"x.png",{type:"image/png"});};const dt=new DataTransfer();dt.items.add(await mk("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="));dt.items.add(await mk("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="));const i=document.getElementById("bg-file");i.files=dt.files;i.dispatchEvent(new Event("change",{bubbles:true}));}())');
      await sleep(900);
      console.log('  INFO toast=' + await t.js('document.getElementById("toast").textContent'));
      console.log('  INFO files=' + await t.js('(function(){var i=document.getElementById("bg-file");return i.files.length;})()'));
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('cs_bg_slides 有 2 张', (snap.cs_bg_slides || []).length, 2);
      H.eq('bgMode=image', snap.cs_settings.bgMode, 'image');
      H.eq('缩略图 2 个', await t.js('document.querySelectorAll("#bg-slides .bg-slide").length'), 2);
      H.eq('第一张为当前背景', snap.cs_bg_image, snap.cs_bg_slides[0]);
      H.eq('轮播开关可用（>=2 张）', await t.js('document.getElementById("bg-play").disabled'), false);
    }
  },
  {
    name: 'D2 只有 1 张时开关被禁用且强制关闭',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: true }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A], cs_links: [] }),
    async run(t) {
      await sleep(300);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('不足 2 张时 bgPlay 被纠正为 false', snap.cs_settings.bgPlay, false);
      H.eq('开关禁用且未勾选', await t.js('JSON.stringify([document.getElementById("bg-play").disabled, document.getElementById("bg-play").checked])'), '[true,false]');
    }
  },
  {
    name: 'D3 开启轮播后按间隔自动切换（5s）',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: true, bgRotate: 5 }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(200);
      H.eq('初始是 IMG_A', await t.js('window.__storageSnapshot__().cs_bg_image'), IMG_A);
      await sleep(5400);
      H.eq('5 秒后切到 IMG_B', await t.js('window.__storageSnapshot__().cs_bg_image'), IMG_B);
      H.eq('预览标注 2/2', /轮播 2\/2/.test(await t.js('document.getElementById("bg-preview-kind").textContent')), true);
      await sleep(5200);
      H.eq('再过 5 秒回到 IMG_A', await t.js('window.__storageSnapshot__().cs_bg_image'), IMG_A);
    }
  },
  {
    name: 'D4 关闭轮播后停止切换',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: true, bgRotate: 5 }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300);
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#bg-file)").open=true'); await sleep(150);
      await t.js('(function(){var c=document.getElementById("bg-play");c.click();})()');
      await sleep(300);
      H.eq('bgPlay 已关闭', await t.js('window.__storageSnapshot__().cs_settings.bgPlay'), false);
      const cur = await t.js('window.__storageSnapshot__().cs_bg_image');
      await sleep(5600);
      H.eq('6 秒后背景未变', await t.js('window.__storageSnapshot__().cs_bg_image'), cur);
    }
  },
  {
    name: 'D5 轮播池不含非法 data URL / 超 12 张被截断',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: true }), cs_bg_image: IMG_A, cs_bg_slides: ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4='].concat(Array.from({length: 15}, (_, i) => IMG_A.replace('iVBOR', 'iVBOR'))), cs_links: [] }),
    async run(t) {
      await sleep(300);
      const snap = await t.js('window.__storageSnapshot__()');
      const arr = snap.cs_bg_slides || [];
      H.ok('非法 data URL 被丢弃', arr.every(function (s) { return /^data:image\/png;base64,/.test(s); }));
      H.ok('数量不超过 12', arr.length <= 12);
      console.log('  INFO slides len=' + arr.length);
    }
  },
  {
    name: 'D6 移除当前轮播图后自动换到下一张',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: false }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#bg-file)").open=true'); await sleep(150);
      await t.js('document.querySelector("#bg-slides .bg-slide .bg-slide-del").click()');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('剩 1 张', (snap.cs_bg_slides || []).length, 1);
      H.eq('当前背景换成剩下那张', snap.cs_bg_image, IMG_B);
      H.eq('只剩 1 张时轮播开关禁用', await t.js('document.getElementById("bg-play").disabled'), true);
    }
  },
  {
    name: 'D7 移除最后一张后回默认背景并清空池',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A], cs_links: [] }),
    async run(t) {
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#bg-file)").open=true'); await sleep(150);
      await t.js('document.querySelector("#bg-slides .bg-slide .bg-slide-del").click()');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('轮播池清空', (snap.cs_bg_slides || []).length, 0);
      H.eq('bgMode 回默认', snap.cs_settings.bgMode, 'default');
      H.eq('bgImage 清空', snap.cs_bg_image || '', '');
    }
  },
  {
    name: 'D8 导入旧备份（无 bgSlides/bgPlay）仍正常',
    data: (web) => ({ cs_settings: SETTINGS, cs_links: LINKS(web) }),
    async run(t) {
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#data-file)").open=true');
      const old = { app: 'clean-start', version: 8, settings: Object.assign({}, SETTINGS, { theme: 'dark' }), bgImage: '', links: [] };
      await t.setFile('#data-file', 'v8.json', q(old));
      await sleep(700);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('导入成功', await t.js('document.getElementById("toast").textContent'), '备份已导入');
      H.eq('旧备份无轮播数据时为默认（空池、关闭）', [JSON.stringify(snap.cs_bg_slides || []), snap.cs_settings.bgPlay, snap.cs_settings.bgRotate], ['[]', false, 30]);
    }
  },
];
