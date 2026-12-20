'use strict';
// 版本号：manifest / package / APP_VERSION 三处一致，并在设置抽屉底部可见。
const H = require('./helpers.js');
const sleep = H.sleep;
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'clean-start');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

module.exports = [{
  name: 'V1 设置抽屉底部显示版本号且与 manifest 一致',
  data: () => ({ cs_settings: { theme: 'system' }, cs_links: [] }),
  async run(t) {
    await sleep(300);
    H.eq('manifest 版本', manifest.version, '1.1.0');
    H.eq('package.json 版本与 manifest 相同', JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'package.json'), 'utf8')).version, manifest.version);
    H.eq('版本号元素存在于设置抽屉内', await t.js('!!document.querySelector("#drawer #app-version")'), true);
    H.eq('首屏已写入版本文字', await t.js('document.getElementById("app-version").textContent'), '轻起始页 v' + manifest.version);
    await t.clickSel('#settings-btn'); await sleep(400);
    H.eq('打开设置后版本文字仍正确', await t.js('document.getElementById("app-version").textContent'), '轻起始页 v1.1.0');
    H.eq('版本文字在抽屉内可见（有尺寸）', await t.js('document.getElementById("app-version").getBoundingClientRect().height > 0'), true);
    // 版本号位于滚动内容末尾：滚到底应可见
    await t.js('(function(){var b=document.querySelector("#drawer .drawer-body");b.scrollTop=b.scrollHeight;})()'); await sleep(250);
    const box = await t.js('(function(){var r=document.getElementById("app-version").getBoundingClientRect();var d=document.getElementById("drawer").getBoundingClientRect();return {inside:r.top>=d.top&&r.bottom<=d.bottom, text:document.getElementById("app-version").textContent};})()');
    H.eq('滚到底后版本号完整可见', box.inside, true);
    await t.shot('cs-shot-version.png');
  }
}];
