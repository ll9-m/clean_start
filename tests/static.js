/** 最小静态门禁：manifest、语法、id 引用与关键资源。 */
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', 'clean-start');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const problems = []; const ok = (l, c, d) => { if (!c) { problems.push(l + (d ? ' -> ' + d : '')); console.log('  FAIL ' + l); } };
const manifest = JSON.parse(read('manifest.json'));
ok('manifest 是 MV3', manifest.manifest_version === 3);
ok('manifest 引用 newtab 存在', fs.existsSync(path.join(ROOT, manifest.chrome_url_overrides.newtab)));
ok('权限未扩大为 host_permissions', !manifest.host_permissions && !manifest.permissions.includes('tabs'));
const html = read('newtab.html'), js = read('js/newtab.js');
// 防止一次错误的合并把冲突标记带进源码（2026-12-21 的坏合并曾让 newtab.js/static.js 带着 <<<<<<< 进过 main）
const conflictMarkers = /^(<{7}|={7}|>{7})(\s|$)/m;
['newtab.html', 'js/newtab.js', 'css/newtab.css', 'manifest.json', 'README.md'].forEach((f) => {
  const body = read(f);
  ok('无合并冲突标记 ' + f, !conflictMarkers.test(body));
  ok('无 UTF-8 BOM ' + f, body.charCodeAt(0) !== 0xFEFF);
});
try { execFileSync(process.execPath, ['--check', path.join(ROOT, 'js/newtab.js')], { stdio: 'pipe' }); ok('JS 语法', true); }
catch (e) { ok('JS 语法', false, String(e.stderr || e.message)); }
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const dup = ids.filter((v, i) => ids.indexOf(v) !== i); ok('id 无重复', !dup.length, dup.join(','));
const refs = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
const missing = [...refs].filter((id) => !ids.includes(id)); ok('JS 引用的 id 全部存在（' + refs.size + '）', !missing.length, missing.join(','));
for (const m of manifest.icons ? Object.values(manifest.icons) : []) { ok('图标存在 ' + m, fs.existsSync(path.join(ROOT, m))); }
// 版本号三处一致：manifest.json（扩展真实版本） / package.json / newtab.js 的 APP_VERSION
const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'package.json'), 'utf8')).version;
const jsVersion = (js.match(/const APP_VERSION = '([^']+)'/) || [])[1];
ok('版本号三处一致（manifest / package / APP_VERSION）', manifest.version === pkgVersion && pkgVersion === jsVersion, 'manifest=' + manifest.version + ' package=' + pkgVersion + ' js=' + jsVersion);
ok('版本号格式为 x.y.z', /^\d+\.\d+\.\d+$/.test(manifest.version || ''), manifest.version);
console.log(problems.length ? problems.join('\n') : '静态检查：全部通过'); process.exit(problems.length ? 1 : 0);
