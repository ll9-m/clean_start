// 只验证真实源码：用 vm 在无 DOM 沙箱里执行完整的 newtab.js。
// init() 依赖的 DOM 桩全部返回空对象，会立即在第一个真实 DOM 调用处失败并被沙箱吞掉——
// 此时 IIFE 内的全部函数都已定义完毕，我们在末尾插入 return 把它们导出。这里测的是产品代码本身而不是复制品。
const fs = require('fs'); const vm = require('vm'); const path = require('path');
const src = fs.readFileSync(path.resolve(__dirname, '..', 'clean-start', 'js', 'newtab.js'), 'utf8');
let pass = 0, fail = 0;
function eq(label, actual, expected) { const a = JSON.stringify(actual), e = JSON.stringify(expected); if (a === e) { pass += 1; } else { fail += 1; console.log('  FAIL ' + label + ' 期望=' + e + ' 实际=' + a); } }
function stubElement() {
  const el = {};
  Object.defineProperties(el, { style: { get: () => new Proxy({}, { get: (t, k) => k === 'setProperty' || k === 'removeProperty' ? () => {} : '' , set: () => true }) }, dataset: { get: () => new Proxy({}, { get: () => '', set: () => true }) } });
  return new Proxy(el, { get(t, k) { if (k in t) { return t[k]; } return function () { return stubElement(); }; } });
}
function loadFunctions() {
  const names = ['ENGINES', 'DEFAULT_SETTINGS', 'KEY_SETTINGS', 'MAX_LINKS', 'MAX_IMPORT_BYTES', 'safeHttpUrl', 'safeTemplate', 'normalizeUrl', 'safeBgSource', 'sanitizeSettings', 'sanitizeLinks', 'calcExpression', 'formatCalc', 'looksLikeUrl', 'hostOf', 'faviconOf', 'clampVeil', 'safeHexColor', 'clampRotate', 'sanitizeSlides', 'MAX_SLIDES', 'mergeSlides', 'slideMoveIndex'];
  const marker = '\n  init();\n}());';
  if (src.indexOf(marker) < 0) { throw new Error('找不到 IIFE 结尾，无法导出纯函数'); }
  const code = src.replace(marker, '\n  return { ' + names.join(', ') + ' };\n}());');
  const sandbox = { URL, console: { log() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: () => 0 };
  const documentStub = { documentElement: stubElement(), addEventListener() {}, querySelector() { return stubElement(); }, getElementById() { return stubElement(); }, createElement() { return stubElement(); }, getElementsByTagName() { return []; } };
  Object.assign(sandbox, { document: documentStub, navigator: { clipboard: { writeText: () => Promise.resolve() } }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, Error, Promise, Array, isFinite, Number, String, Math, JSON, Object, Map, WeakMap });
  sandbox.window = { document: documentStub, addEventListener() {}, matchMedia: null, innerWidth: 1440, innerHeight: 900, setTimeout: () => 0, location: {} };
  vm.createContext(sandbox);
  return vm.runInContext(code, sandbox);
}
module.exports = { eq, loadFunctions, done: () => { console.log('单元测试：' + pass + ' 通过 / ' + fail + ' 失败'); process.exit(fail ? 1 : 0); } };
if (require.main === module) {
  const f = loadFunctions();
  eq('safeHttpUrl 拒绝 javascript', f.safeHttpUrl('javascript://%0aalert(1)'), '');
  eq('safeHttpUrl 补齐 https', f.safeHttpUrl('github.com'), 'https://github.com/');
  eq('safeTemplate 要求 %s', f.safeTemplate('https://e.com/search?q=x'), '');
  eq('sanitizeSettings 非法主题回退 system', f.sanitizeSettings({ theme: 'neon' }).theme, 'system');
  eq('sanitizeSettings 保留合法设置', f.sanitizeSettings({ theme: 'dark', dockCount: 15 }).dockCount, 15);
  eq('sanitizeSettings dockCount 越界被钳制', f.sanitizeSettings({ dockCount: 999 }).dockCount, 20);
  eq('sanitizeLinks 拒绝 javascript 链接', f.sanitizeLinks([{ id: 'a', name: 'A', url: 'javascript:alert(1)' }]).length, 0);
  eq('sanitizeLinks 保留 https 链接', f.sanitizeLinks([{ id: 'a', name: 'A', url: 'https://a.example/' }]).length, 1);
  (function () {
    const many = [];
    for (let i = 0; i < 250; i += 1) { many.push({ id: 'm' + i, name: 'M' + i, url: 'https://m' + i + '.example/' }); }
    eq('sanitizeLinks 截断到 MAX_LINKS', f.sanitizeLinks(many).length, f.MAX_LINKS);
  }());
  eq('safeBgSource 拒收 svg data', f.safeBgSource('data:image/svg+xml;base64,PHN2Zz4='), '');
  eq('calcExpression 只算纯算式', f.calcExpression('1+2*3'), 7);
  eq('calcExpression 拒绝非算式文本', f.calcExpression('abc'), null);
  eq('calcExpression 除零返回 null', f.calcExpression('1/0'), null);
  eq('looksLikeUrl 识别域名', f.looksLikeUrl('github.com'), true);
  eq('looksLikeUrl 拒绝算式', f.looksLikeUrl('1+2'), false);
  eq('clampRotate 下限 5', f.clampRotate(1), 5);
  eq('clampRotate 上限 300', f.clampRotate(999), 300);
  eq('clampRotate 按 5 对齐', f.clampRotate(33), 35);
  eq('sanitizeSettings bgPlay 默认 false', f.sanitizeSettings({}).bgPlay, false);
  eq('sanitizeSettings bgRotate 默认 30', f.sanitizeSettings({}).bgRotate, 30);
  eq('sanitizeLinks 保留合法 group', f.sanitizeLinks([{ id: 'a', name: 'A', url: 'https://a.example/', group: ' 学习 ' }])[0].group, '学习');
  eq('sanitizeLinks group 截断 20 字', f.sanitizeLinks([{ id: 'a', name: 'A', url: 'https://a.example/', group: 'x'.repeat(40) }])[0].group.length, 20);
  eq('sanitizeLinks 非字符串 group 被丢弃', f.sanitizeLinks([{ id: 'a', name: 'A', url: 'https://a.example/', group: 7 }])[0].group, undefined);
  (function () {
    const imgs = []; for (let i = 0; i < 20; i += 1) { imgs.push('data:image/png;base64,' + 'A'.repeat(20) + i); }
    eq('sanitizeSlides 最多 12 张', f.sanitizeSlides(imgs).length, f.MAX_SLIDES);
    eq('sanitizeSlides 去重', f.sanitizeSlides([imgs[0], imgs[0], imgs[1]]).length, 2);
    eq('sanitizeSlides 拒绝非位图 data URL', f.sanitizeSlides(['data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)', 'https://a.example/x.png']).length, 0);
    eq('sanitizeSlides 非数组返回空', f.sanitizeSlides('nope').length, 0);
    // 合并轮播池：保留现有顺序、追加新图、去重、最多 12 张
    eq('mergeSlides 追加并去重', f.mergeSlides([imgs[0], imgs[1]], [imgs[1], imgs[2]]).length, 3);
    eq('mergeSlides 保留现有在前', f.mergeSlides([imgs[0], imgs[1]], [imgs[2]])[0], imgs[0]);
    eq('mergeSlides 新图排在后面', f.mergeSlides([imgs[0]], [imgs[2]])[1], imgs[2]);
    eq('mergeSlides 不超过 12 张', f.mergeSlides(imgs.slice(0, 10), imgs.slice(5, 20)).length, f.MAX_SLIDES);
    eq('mergeSlides 现有为空时直接用备份', f.mergeSlides([], [imgs[0], imgs[1]]).length, 2);
    eq('mergeSlides 忽略非法项', f.mergeSlides([imgs[0]], ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=']).length, 1);
    // 缩略图排序下标：把 from 移到 target 之前 / 之后
    eq('slideMoveIndex 后移一位（after）', f.slideMoveIndex(0, 1, true), 1);
    eq('slideMoveIndex 后移一位（before）', f.slideMoveIndex(0, 1, false), 0);
    eq('slideMoveIndex 移到后面', f.slideMoveIndex(0, 2, true), 2);
    eq('slideMoveIndex 移到前面', f.slideMoveIndex(2, 0, false), 0);
    eq('slideMoveIndex 把 C 放到 B 之后（位置不变）', f.slideMoveIndex(2, 1, true), 2);
    eq('slideMoveIndex 把 C 放到 B 之前', f.slideMoveIndex(2, 1, false), 1);
    eq('slideMoveIndex 自己到自己返回 -1', f.slideMoveIndex(1, 1, true), -1);
  }());
  module.exports.done();
}
