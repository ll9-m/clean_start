'use strict';
// 回归：确认框文案（重置 vs 删除）+ 设置抽屉遮罩快速关/开竞态
const H = require('./helpers.js');
const sleep = H.sleep;
const SETTINGS = { engine: 'baidu', customEngine: '', bgMode: 'default', bgColor: '#1b2621', veil: 25, veilFocus: 55, spotSize: 520, spotColor: '#ffffff', spotOn: true, clockScale: 1, stageShift: 0, clockColor: '', dockIcon: 40, showClock: true, theme: 'system', layout: 'grid', dockCount: 9, focusMode: false, reduceMotion: false };

module.exports = [
  {
    name: 'H1 重置确认框使用「重置」文案而非「删除」',
    data: () => ({ cs_settings: SETTINGS, cs_links: [{ id: 'l1', name: 'A', url: 'https://a.example/', pinned: true }] }),
    async run(t) {
      await sleep(300);
      await t.clickSel('#settings-btn'); await sleep(300);
      await t.js('document.querySelector("details.group:has(#data-file)").open=true'); await sleep(100);
      await t.js('document.getElementById("data-reset").click()'); await sleep(350);
      H.eq('重置标题', await t.js('document.getElementById("confirm-title").textContent'), '重置为默认捷径？');
      H.eq('重置按钮文案', await t.js('document.getElementById("confirm-ok").textContent'), '重置');
      // 取消后数据不变
      await t.js('document.getElementById("confirm-cancel").click()'); await sleep(300);
      H.eq('取消后链接仍在', await t.js('document.querySelectorAll("#grid .tile[data-id]").length'), 1);
    }
  },
  {
    name: 'H2 删除确认框仍为「删除」文案',
    data: () => ({ cs_settings: SETTINGS, cs_links: [{ id: 'l1', name: 'A', url: 'https://a.example/', pinned: true }] }),
    async run(t) {
      await sleep(300); await t.clickSel('#dock-all'); await sleep(350);
      await t.js('document.querySelector("#panel-grid .tile[data-id] .tile-actions .del").click()'); await sleep(350);
      H.eq('删除标题', await t.js('document.getElementById("confirm-title").textContent'), '删除这个捷径？');
      H.eq('删除按钮文案', await t.js('document.getElementById("confirm-ok").textContent'), '删除');
    }
  },
  {
    name: 'H3 设置抽屉遮罩：快速关闭再打开后遮罩仍可见',
    data: () => ({ cs_settings: SETTINGS, cs_links: [] }),
    async run(t) {
      await sleep(300);
      await t.clickSel('#settings-btn'); await sleep(350);
      await t.js('document.getElementById("drawer-close").click()');
      await sleep(80);
      await t.js('document.getElementById("settings-btn").click()');
      await sleep(340);
      H.eq('重开后遮罩可见', await t.js('document.getElementById("drawer-scrim").hidden'), false);
      H.eq('重开后遮罩有 open 类', await t.js('document.getElementById("drawer-scrim").classList.contains("open")'), true);
      H.eq('抽屉仍打开', await t.js('document.getElementById("drawer").classList.contains("open")'), true);
      // 点遮罩应能关闭抽屉
      await t.clickSel('#drawer-scrim'); await sleep(320);
      H.eq('点遮罩关闭抽屉', await t.js('document.getElementById("drawer").classList.contains("open")'), false);
      await sleep(320);
      H.eq('关闭后遮罩隐藏', await t.js('document.getElementById("drawer-scrim").hidden'), true);
    }
  },
];
