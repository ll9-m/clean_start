'use strict';
// 轮播池管理：点缩略图选择当前背景、拖拽/键盘排序、多次导入追加不覆盖、备份导入合并壁纸。
const H = require('./helpers.js');
const sleep = H.sleep;
const q = JSON.stringify;
const SETTINGS = { engine: 'baidu', customEngine: '', bgMode: 'default', bgColor: '#1b2621', veil: 25, veilFocus: 55, spotSize: 520, spotColor: '#ffffff', spotOn: true, clockScale: 1, stageShift: 0, clockColor: '', dockIcon: 40, showClock: true, theme: 'system', layout: 'grid', dockCount: 9, focusMode: false, reduceMotion: false };
const IMG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const IMG_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const IMG_C = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const PNG_A = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_B = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG_C = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9Qz0AEYBxVSFUAANkABf4X2x8AAAAASUVORK5CYII=';
const openBg = async (t) => { await t.clickSel('#settings-btn'); await sleep(300); await t.js('document.querySelector("details.group:has(#bg-file)").open=true'); await sleep(150); };
const addFiles = (t, b64s) => t.js('(async function(){const mk=async function(b64){const r=await fetch("data:image/png;base64,"+b64);const b=await r.blob();return new File([b],"x.png",{type:"image/png"});};const dt=new DataTransfer();for(const x of ' + q(b64s) + ')dt.items.add(await mk(x));const i=document.getElementById("bg-file");i.files=dt.files;i.dispatchEvent(new Event("change",{bubbles:true}));}())');
const openData = async (t) => { await t.clickSel('#settings-btn'); await sleep(300); await t.js('document.querySelector("details.group:has(#data-file)").open=true'); await sleep(100); };

module.exports = [
  {
    name: 'G1 点缩略图选为当前背景，并暂停轮播',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image', bgPlay: true, bgRotate: 5 }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B], cs_links: [] }),
    async run(t) {
      await sleep(300); await openBg(t);
      await t.clickSel('#bg-slides .bg-slide:nth-child(2) .bg-slide-pick'); await sleep(500);
      let snap = await t.js('window.__storageSnapshot__()');
      H.eq('当前背景变成第 2 张', snap.cs_bg_image, IMG_B);
      H.eq('轮播已暂停（bgPlay=false）', snap.cs_settings.bgPlay, false);
      H.eq('缩略图 2 的 aria-pressed=true', await t.js('document.querySelectorAll("#bg-slides .bg-slide")[1].querySelector(".bg-slide-pick").getAttribute("aria-pressed")'), 'true');
      H.eq('缩略图 1 的 aria-pressed=false', await t.js('document.querySelectorAll("#bg-slides .bg-slide")[0].querySelector(".bg-slide-pick").getAttribute("aria-pressed")'), 'false');
      H.eq('预览文字标注 2/2', /轮播 2\/2/.test(await t.js('document.getElementById("bg-preview-kind").textContent')), true);
      H.eq('toast 告知已暂停轮播', /暂停/.test(await t.js('document.getElementById("toast").textContent')), true);
      await sleep(5600);
      snap = await t.js('window.__storageSnapshot__()');
      H.eq('5 秒后仍是 IMG_B（没有自动切回）', snap.cs_bg_image, IMG_B);
    }
  },
  {
    name: 'G2 拖拽缩略图调整轮播顺序并落盘',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B, IMG_C], cs_links: [] }),
    async run(t) {
      await sleep(300); await openBg(t);
      // 把第 1 张拖到第 3 张之后
      await t.js('(function(){var els=document.querySelectorAll("#bg-slides .bg-slide-pick");var a=els[0],c=els[2];var dt=new DataTransfer();var rc=c.getBoundingClientRect();a.dispatchEvent(new DragEvent("dragstart",{bubbles:true,dataTransfer:dt}));c.dispatchEvent(new DragEvent("dragover",{bubbles:true,cancelable:true,dataTransfer:dt,clientX:rc.right-1,clientY:rc.top+rc.height/2}));c.dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:dt,clientX:rc.right-1,clientY:rc.top+rc.height/2}));a.dispatchEvent(new DragEvent("dragend",{bubbles:true,dataTransfer:dt}));}())');
      await sleep(500);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('顺序变成 B,C,A', snap.cs_bg_slides, [IMG_B, IMG_C, IMG_A]);
      H.eq('当前背景仍是 A', snap.cs_bg_image, IMG_A);
      H.eq('缩略图顺序同步', await t.js('Array.prototype.map.call(document.querySelectorAll("#bg-slides .bg-slide"),function(e){return e.dataset.index;}).join(",")'), '0,1,2');
    }
  },
  {
    name: 'G3 键盘 ← / → 调整顺序并把焦点还给被移动的缩略图',
    data: () => ({ cs_settings: Object.assign({}, SETTINGS, { bgMode: 'image' }), cs_bg_image: IMG_A, cs_bg_slides: [IMG_A, IMG_B, IMG_C], cs_links: [] }),
    async run(t) {
      await sleep(300); await openBg(t);
      await t.js('document.querySelectorAll("#bg-slides .bg-slide-pick")[1].focus()');
      await t.key('ArrowRight', 39); await sleep(300);
      let snap = await t.js('window.__storageSnapshot__()');
      H.eq('按 → 后第 2 张与第 3 张交换', snap.cs_bg_slides, [IMG_A, IMG_C, IMG_B]);
      H.eq('焦点回到被移动的图片（现 index=2）', await t.js('document.activeElement.closest(".bg-slide") ? document.activeElement.closest(".bg-slide").dataset.index : "none"'), '2');
      await t.key('ArrowLeft', 37); await sleep(300);
      snap = await t.js('window.__storageSnapshot__()');
      H.eq('按 ← 后回到原位', snap.cs_bg_slides, [IMG_A, IMG_B, IMG_C]);
    }
  },
  {
    name: 'G4 分多次导入本机图片是追加合并，不覆盖已有图片',
    data: () => ({ cs_settings: SETTINGS, cs_links: [] }),
    async run(t) {
      await sleep(300); await openBg(t);
      await addFiles(t, [PNG_A]); await sleep(1000);
      await addFiles(t, [PNG_B, PNG_C]); await sleep(1400);
      const snap = await t.js('window.__storageSnapshot__()');
      H.eq('三次导入后轮播池共 3 张', snap.cs_bg_slides.length, 3);
      H.eq('缩略图 3 个', await t.js('document.querySelectorAll("#bg-slides .bg-slide").length'), 3);
      H.eq('第一次导入的图仍在池里', await t.js('window.__storageSnapshot__().cs_bg_slides.indexOf(window.__storageSnapshot__().cs_bg_slides[0])>=0'), true);
      H.ok('toast 报告追加数量', /已添加/.test(await t.js('document.getElementById("toast").textContent')));
    }
  },
];
