// Dependency-free, restricted ESM bundler for this project's named imports/exports.
// Each module gets its OWN function scope; no concatenated implicit shared globals.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export async function bundle(entry) {
  const modules = new Map();
  async function visit(name) {
    if (modules.has(name)) return;
    modules.set(name, '');
    let code = await readFile(path.join(root, 'src', name), 'utf8');
    const deps = [];
    code = code.replace(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?$/gm, (_, bindings, spec) => {
      if (!spec.startsWith('.')) throw new Error('External dependency not permitted');
      const dep = path.posix.normalize(path.posix.join(path.posix.dirname(name), spec));
      if (dep.startsWith('../')) throw new Error('Dependency escapes src');
      deps.push(dep); return `const {${bindings}} = __require(${JSON.stringify(dep)});`;
    });
    const exports = [];
    code = code.replace(/^export\s+(async\s+function|function|const)\s+(\w+)/gm, (_, kind, name) => { exports.push(name); return kind+' '+name; });
    if (/^\s*(import|export)\s+(?!:)/m.test(code) || /\bimport\s*\(\s*['"]/.test(code)) throw new Error('Unsupported module syntax: '+name);
    modules.set(name, `function(__require,__exports){\n"use strict";\n${code}\nObject.assign(__exports,{${exports.join(',')}});\n}`);
    for (const dep of deps) await visit(dep);
  }
  await visit(entry);
  return `(function(){"use strict";\nconst modules={${[...modules].map(([k,v]) => JSON.stringify(k)+':'+v).join(',\n')}};\nconst cache=Object.create(null);\nfunction __require(id){if(cache[id])return cache[id];const out=cache[id]={};modules[id](__require,out);return out;}\n__require(${JSON.stringify(entry)});\n})();`;
}
const SITE = 'https://myquestline.pages.dev', SITE_DESC = '큰 목표는 메인 퀘스트로, 매일 할 일은 일일 퀘스트로. 해낸 만큼 XP와 코인이 쌓이는 목표·습관 관리 앱이에요.';
async function replaceAsync(str, re, fn){ const parts = []; let last = 0; for (const m of str.matchAll(re)){ parts.push(str.slice(last, m.index), await fn(...m)); last = m.index + m[0].length; } parts.push(str.slice(last)); return parts.join(''); }
export async function build() {
  const shell = await readFile(path.join(root,'src/shell.html'),'utf8');
  await mkdir(path.join(root,'dist'),{recursive:true});
  for (const [entry, output, dev] of [['entry.js','quest.html','index.html'], ['demo-entry.js','quest-demo.html','demo.html']]) {
    const js = await bundle(entry);
    // Escape closing-script sequences embedded in user-facing strings.
    await writeFile(path.join(root,'dist',output), shell.replace('<!--APP_ENTRY-->', () => '<script>\n'+js.replace(/<\/script/gi,'<\\/script')+'\n</script>'));
    await writeFile(path.join(root,dev),shell.replace('<!--APP_ENTRY-->',`<script type="module" src="./src/${entry}"></script>`));
  }
  const source = await readFile(path.join(root,'dist/quest.html'),'utf8');
  for (const [file,key,screen] of [['login-preview','login','login'],['image-start','image-start','character']]) {
    await writeFile(path.join(root,'dist',file+'.html'),source.replaceAll('quest:foundation:empty:v2',`quest:preview:${key}:20261101`).replace('<html lang="ko"',`<html lang="ko" data-entry-screen="${screen}"`));
  }
  // Public trial for ebook readers: same bundle, trial edition switched on (wording, onboarding, hidden social parts).
  await writeFile(path.join(root,'dist/quest-tester.html'),source.replace('<title>퀘스트</title>','<title>퀘스트 테스트판</title>').replace('<html lang="ko"','<html lang="ko" data-edition="trial"'));
  // Cloudflare Pages: 출시판(본판 1.0 + 로그인)을 index.html로 둔 배포 폴더. 대시보드에 폴더째 올리거나 Git 연결 시 출력 폴더로 지정.
  const cf = path.join(root,'dist/cloudflare'); await mkdir(cf,{recursive:true});
  // 배포판: 본판 화면 + Supabase 로그인·동기화(cloud-entry.js). 아티팩트용 dist/quest.html은 서버 연결 없이 그대로 둔다.
  let cloudJs = await bundle('cloud-entry.js'), cfShell = shell;
  // X-20 화면 버전 옆 빌드 표시: 커밋 짧은 해시 · 한국 날짜
  { let hash = 'local'; try { const {execSync} = await import('node:child_process'); hash = execSync('git rev-parse --short HEAD', {cwd:root}).toString().trim(); } catch {}
    const day = new Date(Date.now() + 9*3600e3).toISOString().slice(0, 10); cloudJs = cloudJs.replace('"__BUILD__"', () => JSON.stringify(`${hash} · ${day}`)); }
  // Q-L27/L35 아이콘·설명·공유 미리보기(출시판만)
  cfShell = cfShell.replace('</head>', () => `<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/app/icon-192.png"><meta name="description" content="${SITE_DESC}"><meta property="og:title" content="퀘스트"><meta property="og:description" content="${SITE_DESC}"><meta property="og:type" content="website"><meta property="og:url" content="${SITE}/"><meta property="og:image" content="${SITE}/app/icon-512.png">\n</head>`);
  // Q-M31: 출시판은 JS·CSS를 줄이고 주석을 뺀다(esbuild가 설치돼 있을 때만. 없으면 그대로 둔다)
  try { const esb = await import('esbuild');
    cloudJs = (await esb.transform(cloudJs, {minify:true, legalComments:'none', target:'es2020', charset:'utf8'})).code;
    cfShell = await replaceAsync(cfShell, /<style>([\s\S]*?)<\/style>/g, async (_, css) => '<style>' + (await esb.transform(css, {loader:'css', minify:true, legalComments:'none', charset:'utf8'})).code + '</style>');
  } catch (e) { if (e && e.code !== 'ERR_MODULE_NOT_FOUND') throw e; }
  // 함수로 바꿔 넣는다: 문자열로 넣으면 코드 안의 $` $' $& 가 특수 문자로 해석돼 코드가 깨진다
  await writeFile(path.join(cf,'index.html'),cfShell.replace('<!--APP_ENTRY-->', () => '<script>\n'+cloudJs.replace(/<\/script/gi,'<\\/script')+'\n</script>'));
  // 앱 없이 열리는 공개 페이지(앱스토어 등록용): /privacy, /delete-account
  const {publicPages} = await import('./public-pages.mjs');
  for (const [file, html] of Object.entries(await publicPages(root))) await writeFile(path.join(cf, file), html);
  // Q-L27/L35 실제 파일: 아이콘·robots.txt·sitemap.xml·404.html(404.html이 있으면 없는 주소는 앱 대신 404를 돌려준다. 앱 화면은 #주소라 영향 없음)
  await writeFile(path.join(cf,'icon.svg'), await readFile(path.join(root,'app/icon.svg')));
  await writeFile(path.join(cf,'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
  await writeFile(path.join(cf,'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/terms', '/privacy', '/community-policy', '/delete-account'].map(u => `  <url><loc>${SITE}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
  await writeFile(path.join(cf,'404.html'), `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>페이지를 찾을 수 없어요 · 퀘스트</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.6 system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:#F2F4F3;color:#18201C;padding:16px;text-align:center}a{color:#0A7A56;font-weight:700}@media (prefers-color-scheme:dark){body{background:#0F1211;color:#EDF1EF}a{color:#2FC08E}}</style></head><body><main><h1>페이지를 찾을 수 없어요</h1><p>주소를 다시 확인해 주세요.</p><p><a href="/">퀘스트로 가기</a></p></main></body></html>\n`);
  // 완성본 웹앱(/app): app/ 폴더를 그대로 복사하고 서비스 워커 캐시 이름에 내용 해시를 넣는다
  {
    const {readdir, readFile: rf, cp, rm} = await import('node:fs/promises'); const {createHash} = await import('node:crypto');
    const src = path.join(root,'app'), out = path.join(cf,'app'); await rm(out,{recursive:true,force:true}); await cp(src,out,{recursive:true});
    const h = createHash('sha256'); for (const f of (await readdir(src,{recursive:true})).sort()) { try { h.update(f); h.update(await rf(path.join(src,f))); } catch {} }
    const sw = path.join(out,'sw.js'); await writeFile(sw,(await rf(sw,'utf8')).replace('__BUILD__',h.digest('hex').slice(0,10)));
  }
  await writeFile(path.join(cf,'_headers'),`/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(), microphone=(), payment=()
  Strict-Transport-Security: max-age=31536000
/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/app/*
  Cache-Control: no-cache
`);
  console.log('Built dist/quest.html + dist/quest-demo.html; dev index.html + demo.html; dist/cloudflare/');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build();
