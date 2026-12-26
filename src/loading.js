import {logoWord} from './logo.js';
/* 불러오는 중 화면(2026-12-26 B안): 글자 없이 Quest 로고 글자에만 빛이 왼쪽→오른쪽으로 지나가고, 아래에 카드 자리(회색 칸)를 미리 보여 준다.
   info가 있으면(메일 링크 확인 등) 로고 아래 작게 보여 준다. 첫 화면은 빌드 때 shell.html에 미리 넣는다 */
let n = 0;
const shine = () => {
  const base = logoWord('ld');
  const k = 'ldc' + (++n);
  const clip = `<clipPath id="${k}">${[...base.matchAll(/<path[^>]*d="([^"]+)"/g)].map(m => `<path d="${m[1]}"/>`).join('')}</clipPath>`;
  return base.replace('</svg>', `<defs>${clip}<linearGradient id="${k}s" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><g clip-path="url(#${k})"><rect class="qlsweep" x="0" y="362" width="160" height="236" fill="url(#${k}s)"/></g></svg>`);
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const SK = `<div class="qlsk"><i style="width:40%"></i><b></b><b></b></div><div class="qlsk"><i style="width:55%"></i><b></b></div><div class="qlsk"><i style="width:35%"></i><b></b><b></b></div>`;
export const loadView = (info = '') => `<div class="qload" role="status" aria-busy="true"><span class="sr-only">불러오는 중</span><div class="qllogo">${shine()}</div>${info ? `<p class="qlinfo">${esc(info)}</p>` : ''}<div class="qlsks" aria-hidden="true">${SK}</div></div>`;
