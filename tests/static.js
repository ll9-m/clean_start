/** 最小静态门禁：manifest、语法、id 引用与关键资源。 */
<<<<<<< HEAD
const fs = require('fs'); 
const path = require('path'); 
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', 'clean-start');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const problems = []; 
const ok = (l, c, d) => { 
  if (!c) { 
    problems.push(l + (d ? ' -> ' + d : '')); 
    console.log('  FAIL ' + l); 
  } 
};

=======
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', 'clean-start');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const problems = []; const ok = (l, c, d) => { if (!c) { problems.push(l + (d ? ' -> ' + d : '')); console.log('  FAIL ' + l); } };
>>>>>>> recovered-history
const manifest = JSON.parse(read('manifest.json'));
ok('manifest 是 MV3', manifest.manifest_version === 3);
ok('manifest 引用 newtab 存在', fs.existsSync(path.join(ROOT, manifest.chrome_url_overrides.newtab)));
ok('权限未扩大为 host_permissions', !manifest.host_permissions && !manifest.permissions.includes('tabs'));
<<<<<<< HEAD

const html = read('newtab.html'), js = read('js/newtab.js');

// 使用vm模块检查JS语法，避免execFileSync的权限问题
try { 
  new vm.Script(js); 
  ok('JS 语法', true); 
} catch (e) { 
  ok('JS 语法', false, String(e.message).split('\n')[0]); 
}

const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const dup = ids.filter((v, i) => ids.indexOf(v) !== i); 
ok('id 无重复', !dup.length, dup.join(','));

const refs = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
const missing = [...refs].filter((id) => !ids.includes(id)); 
ok('JS 引用的 id 全部存在（' + refs.size + '）', !missing.length, missing.join(','));

for (const m of manifest.icons ? Object.values(manifest.icons) : []) { 
  ok('图标存在 ' + m, fs.existsSync(path.join(ROOT, m))); 
}

=======
const html = read('newtab.html'), js = read('js/newtab.js');
try { execFileSync(process.execPath, ['--check', path.join(ROOT, 'js/newtab.js')], { stdio: 'pipe' }); ok('JS 语法', true); }
catch (e) { ok('JS 语法', false, String(e.stderr || e.message)); }
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const dup = ids.filter((v, i) => ids.indexOf(v) !== i); ok('id 无重复', !dup.length, dup.join(','));
const refs = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
const missing = [...refs].filter((id) => !ids.includes(id)); ok('JS 引用的 id 全部存在（' + refs.size + '）', !missing.length, missing.join(','));
for (const m of manifest.icons ? Object.values(manifest.icons) : []) { ok('图标存在 ' + m, fs.existsSync(path.join(ROOT, m))); }
>>>>>>> recovered-history
// 版本号三处一致：manifest.json（扩展真实版本） / package.json / newtab.js 的 APP_VERSION
const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'package.json'), 'utf8')).version;
const jsVersion = (js.match(/const APP_VERSION = '([^']+)'/) || [])[1];
ok('版本号三处一致（manifest / package / APP_VERSION）', manifest.version === pkgVersion && pkgVersion === jsVersion, 'manifest=' + manifest.version + ' package=' + pkgVersion + ' js=' + jsVersion);
ok('版本号格式为 x.y.z', /^\d+\.\d+\.\d+$/.test(manifest.version || ''), manifest.version);
<<<<<<< HEAD

console.log(problems.length ? problems.join('\n') : '静态检查：全部通过'); 
process.exit(problems.length ? 1 : 0);
=======
console.log(problems.length ? problems.join('\n') : '静态检查：全部通过'); process.exit(problems.length ? 1 : 0);
>>>>>>> recovered-history
