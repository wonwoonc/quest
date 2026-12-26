// Dependency-free, restricted ESM bundler for this project's named imports/exports.
// Each module gets its OWN function scope; no concatenated implicit shared globals.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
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
async function replaceAsync(str, re, fn){ const parts = []; let last = 0; for (const m of str.matchAll(re)){ parts.push(str.slice(last, m.index), await fn(...m)); last = m.index + m[0].length; } parts.push(str.slice(last)); return parts.join(''); }
export async function build() {
  const {loadView} = await import('../src/loading.js');
  const shell = (await readFile(path.join(root,'src/shell.html'),'utf8')).replace('<p class="empty">불러오는 중…</p>', () => loadView());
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
  // 아티팩트로 게시하는 테스트판: 내용은 quest.html과 같고, 아티팩트 목록에서 구분되게 이름만 '퀘스트 테스트판'
  // 새 캐릭터(v2) 그림은 테스트판과 출시판에 넣는다(데모는 지금 캐릭터 그대로). src/doll2.js가 window.__DOLL2를 읽는다
  const doll2 = (await readFile(path.join(root,'assets/doll2.json'),'utf8')).trim();
  await writeFile(path.join(root,'dist/quest-artifact.html'),source.replace('<title>퀘스트</title>',() => '<title>퀘스트 테스트판</title><script>window.__DOLL2='+doll2.replace(/<\//g,'<\\/')+';</script>'));
  // Public trial for ebook readers: same bundle, trial edition switched on (wording, onboarding, hidden social parts).
  await writeFile(path.join(root,'dist/quest-tester.html'),source.replace('<title>퀘스트</title>','<title>퀘스트 테스트판</title>').replace('<html lang="ko"','<html lang="ko" data-edition="trial"'));
  // Cloudflare Pages: 출시판(본판 1.0 + 로그인)을 index.html로 둔 배포 폴더. 대시보드에 폴더째 올리거나 Git 연결 시 출력 폴더로 지정.
  const cf = path.join(root,'dist/cloudflare'); await mkdir(cf,{recursive:true});
  // 배포판: 본판 화면 + Supabase 로그인·동기화(cloud-entry.js). 아티팩트용 dist/quest.html은 서버 연결 없이 그대로 둔다.
  let cloudJs = await bundle('cloud-entry.js'), cfShell = shell;
  // Q-M31: 출시판은 JS·CSS를 줄이고 주석을 뺀다(esbuild가 설치돼 있을 때만. 없으면 그대로 둔다)
  try { const esb = await import('esbuild');
    cloudJs = (await esb.transform(cloudJs, {minify:true, legalComments:'none', target:'es2020', charset:'utf8'})).code;
    cfShell = await replaceAsync(shell, /<style>([\s\S]*?)<\/style>/g, async (_, css) => '<style>' + (await esb.transform(css, {loader:'css', minify:true, legalComments:'none', charset:'utf8'})).code + '</style>');
  } catch (e) { if (e && e.code !== 'ERR_MODULE_NOT_FOUND') throw e; }
  // 함수로 바꿔 넣는다: 문자열로 넣으면 코드 안의 $` $' $& 가 특수 문자로 해석돼 코드가 깨진다
  // 홈 화면 추가(출시판만): 설치 정보·아이콘을 루트에 둔다
  // 출시판 첫 화면은 로그인 확인 화면과 같은 틀(앱 메뉴 없이)로 시작해서, 불러오는 중 화면이 바뀌어 보이지 않게 한다
  cfShell = cfShell.replace('</head><body>', '</head><body class="onboarding">').replace('<main class="col stack" id="app">', '<main class="col stack" id="app" data-v="login">');
  cfShell = cfShell.replace('<title>퀘스트</title>', '<title>퀘스트</title><link rel="icon" type="image/svg+xml" href="/icon.svg?v=2"><link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png?v=2"><link rel="manifest" href="/manifest.webmanifest?v=2"><link rel="apple-touch-icon" href="/icon-180.png?v=2"><meta name="apple-mobile-web-app-title" content="퀘스트">');
  for (const f of ['manifest.webmanifest','icon.svg','icon-180.png','icon-192.png','icon-512.png','icon-maskable-512.png']) await writeFile(path.join(cf,f), await readFile(path.join(root,'pwa',f)));
  // 새 캐릭터(v2) 그림은 출시판에도 넣는다(2026-11-29 결정). 앱 코드보다 먼저 window.__DOLL2 를 둔다
  const cfHtml = cfShell.replace('<!--APP_ENTRY-->', () => '<script>window.__DOLL2='+doll2.replace(/<\//g,'<\\/')+';</script>\n<script>\n'+cloudJs.replace(/<\/script/gi,'<\\/script')+'\n</script>');
  await writeFile(path.join(cf,'index.html'), cfHtml);
  // 앱 없이 열리는 공개 페이지(앱스토어 등록용): /privacy, /delete-account
  const {publicPages} = await import('./public-pages.mjs');
  for (const [file, html] of Object.entries(await publicPages(root))) await writeFile(path.join(cf, file), html);
  // CSP(2026-12-23): 인라인 스크립트(부팅·캐릭터 그림·앱)는 이 빌드가 만든 내용의 sha256 해시로만 허용한다.
  // 외부 출처는 Google Fonts(스타일·글꼴)와 Supabase(API·사진)만 허용한다.
  const {CLOUD_URL} = await import(new URL('../src/cloud.js', import.meta.url).href);
  const supa = new URL(CLOUD_URL).origin;
  const scriptHashes = [...cfHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(m => m[1]).filter(s => s.length).map(s => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`);
  const csp = [
    "default-src 'self'",
    ["script-src 'self'", ...scriptHashes].join(' '),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${supa}`,
    `connect-src 'self' ${supa}`,
    "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'", "script-src-attr 'none'",
  ].join('; ');
  await writeFile(path.join(cf,'_headers'),`/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(), microphone=(), payment=()
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: ${csp}
/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
`);
  console.log('Built dist/quest.html + dist/quest-demo.html; dev index.html + demo.html; dist/cloudflare/');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build();
