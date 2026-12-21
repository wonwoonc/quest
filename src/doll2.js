/* 새 캐릭터(v2, 테스트판 전용). AI로 그린 부위 그림(투명 PNG→WebP)을 겹쳐 그린다.
 * 그림 데이터는 빌드가 테스트판(quest-artifact.html)에만 window.__DOLL2 로 넣는다. 없으면 이 모듈은 아무것도 하지 않는다(출시판·테스트).
 * 겹치는 순서: 얼굴형(빈 몸) → 입 → 눈 → 눈썹 → 머리(맨 앞). 피부·머리·눈썹 색은 그림의 음영을 살려 색만 바꾼다.
 * 원본 그림: assets/doll2/m·f/*.png, 앱용 묶음: assets/doll2.json (scripts/build.mjs가 넣음) */

const RAW = typeof globalThis !== 'undefined' ? globalThis.__DOLL2 : null;
export const D2 = RAW && RAW.sets && RAW.sets.m ? RAW : null;

const SKINS = [null, '#FFE6D2', '#F7D0B0', '#E6B088', '#C68C62', '#8E5B3C'];
const HAIRS = [null, '#2B2321', '#5B3A28', '#8C5A2E', '#E1B24C', '#C4553E', '#8A909A', '#7B63D6', '#3E86E8'];
const BROWS = [null, '#2B2321', '#5B3A28', '#6E5040'];
const HAIR_NAMES = ['원래', '검정', '갈색', '밝은 갈색', '금발', '빨강', '회색', '보라', '파랑'];
const LAYERS = ['face', 'mouth', 'eyes', 'brows', 'hair'];
/* 성별(gender): 0 남자, 1 여자. 여자 그림이 없으면 남자만 */
const GS = D2 ? ['m', 'f'].filter(g => D2.sets[g]) : [];
const P = D2 ? D2.sets.m : null;
const PS = D2 ? GS.map(g => D2.sets[g]) : [];
/* 옷·소품(2026-12-21, 여자 캐릭터만). D2.wear = {아이템 id: {s:칸, z:겹침 순서, hair:머리 포함 세트, v:[{x,y,src}](머리 세트는 여자 머리 순서대로 5장)}}
 * 설정값 wear: 입은 아이템 id 목록. z가 80보다 작으면 내 머리 아래, 크면 위에 그린다. 머리 세트(모자·헤어 소품)를 입으면 내 머리 대신 그 머리 */
export const WEAR = D2 && D2.wear && typeof D2.wear === 'object' ? D2.wear : {};
function cleanWear(list){
  if (!Array.isArray(list)) return [];
  const out = [], used = new Set();
  for (const id of list){ const w = typeof id === 'string' && Object.hasOwn(WEAR, id) ? WEAR[id] : null; if (!w || out.includes(id)) continue;
    const slot = w.s === 'accessory' ? 'acc:' + id : w.s; if (used.has(slot) || slot === 'onepiece' && (used.has('top') || used.has('bottom')) || (slot === 'top' || slot === 'bottom') && used.has('onepiece')) continue;
    used.add(slot); out.push(id); if (out.length >= 24) break; }
  return out;
}

export const N2 = P ? {gender:GS.length, face:P.face.length, hair:P.hair.length, eyes:P.eyes.length, brows:P.brows.length, mouth:P.mouth.length,
  skin:SKINS.length, hairColor:HAIRS.length, browColor:BROWS.length} : null;
export const NAMES2 = P ? {gender:['남자', '여자'].slice(0, GS.length), ...Object.fromEntries(LAYERS.map(k => [k, P[k].map(x => x.name)])),
  skin:['원래', '아주 밝음', '밝음', '중간', '어두움', '아주 어두움'], hairColor:HAIR_NAMES, browColor:['머리색과 같게', '검정', '갈색', '밝은 갈색']} : null;
/* 꾸미기 화면: 탭마다 [제목, 'many'(그림 고르기)|'sw'(색 고르기), 키, 색 목록]. 색 목록의 null = 원래 색 */
export const TABS2 = [
  // 머리색: 앞의 4색(검정·갈색·밝은 갈색·금발)만 바로 쓰고, 나머지는 Lv 2부터
  ['hair', '머리', [['머리 모양', 'many', 'hair'], ['머리색', 'sw', 'hairColor', HAIRS, {lockFrom:5, lv:2}]]],
  ['face', '얼굴형', [...(GS.length > 1 ? [['성별', 'pick', 'gender']] : []), ['얼굴형', 'many', 'face'], ['피부색', 'sw', 'skin', SKINS]]],
  ['eyes', '눈', [['눈', 'many', 'eyes']]],
  ['brows', '눈썹', [['눈썹', 'many', 'brows'], ['눈썹 색', 'sw', 'browColor', BROWS]]],
  ['mouth', '입', [['입', 'many', 'mouth']]]];

const clampI = (v, n) => Number.isInteger(v) && v >= 0 && v < n ? v : 0;
export function clean2(d){
  if (!N2 || !d || typeof d !== 'object' || Array.isArray(d)) return null;
  const o = {v:2}; for (const k of Object.keys(N2)) o[k] = clampI(d[k], N2[k]);
  /* 부위 수는 성별마다 다르다(여자 몸은 base_doll 한 장뿐) */
  const set = PS[o.gender]; if (set) for (const k of LAYERS) if (o[k] >= set[k].length) o[k] = 0;
  // '원래 색'은 고를 수 없게 했다(2026-11-30). 예전 값 0은 기본색으로: 머리 갈색, 피부 밝음
  if (!o.hairColor) o.hairColor = 2; if (!o.skin) o.skin = 2; o.wear = cleanWear(d.wear); return o;
}
export function random2(rnd = Math.random){
  // 기본·무작위 캐릭터는 처음부터 쓸 수 있는 머리색(검정·갈색·밝은 갈색·금발)만. 화려한 색은 사용자가 직접 고른다
  const o = {v:2}; for (const k of Object.keys(N2)) o[k] = Math.floor(rnd() * N2[k]); o.hairColor = 1 + Math.floor(rnd() * 4); o.skin = 1 + Math.floor(rnd() * (SKINS.length - 1)); o.browColor = 0; o.wear = []; return clean2(o);
}
/* 부위 이름은 성별마다 다르다 */
export function name2(c, k, v){ const set = PS[(c && c.gender) || 0] || P; return set && set[k] ? set[k][v].name : NAMES2[k][v]; }
export const key2 = d => Object.keys(N2).map(k => d[k]).join('.') + (d.wear && d.wear.length ? '+' + d.wear.join(',') : '');

/* ---------- 그리기(브라우저에서만) ---------- */
let imgs = null, ready = false; const wimgs = {};
const waiters = [];
/* 아이템 카드 그림: 머리 세트는 내 머리 모양에 맞는 장 */
/* 꾸미기 화면에서 고를 수 있는 개수(성별마다) */
export function count2(c, k){ const set = PS[(c && c.gender) || 0]; return set && set[k] ? set[k].length : N2[k]; }
export function wearThumb(id, c){ const w = WEAR[id]; if (!w || !w.v) return ''; const p = w.hair ? w.v[(c && c.gender === 1 && c.hair) || 0] : w.v[0]; return p && typeof p.src === 'string' ? p.src : ''; }
export function onReady2(cb){ if (ready) cb(); else waiters.push(cb); }
function boot(){
  if (!P || typeof Image === 'undefined' || typeof document === 'undefined') return;
  let left = 0;
  const done = () => { if (--left) return; ready = true; while (waiters.length) { try { waiters.shift()(); } catch (e) { /* 다시 그리기 실패는 무시 */ } } };
  const load = src => { left++; const im = new Image(); im.onload = im.onerror = done; im.src = src; return im; };
  imgs = PS.map(set => { const o = {}; for (const k of LAYERS) o[k] = set[k].map(p => p.src ? load(p.src) : null); return o; });
  for (const [id, w] of Object.entries(WEAR)) wimgs[id] = (w.v || []).map(p => p && typeof p.src === 'string' ? {x:+p.x || 0, y:+p.y || 0, im:load(p.src)} : null);
  if (!left) { ready = true; }
}
boot();

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const lum = (r, g, b) => .299 * r + .587 * g + .114 * b;
function pix(im){ const c = document.createElement('canvas'); c.width = im.naturalWidth || im.width; c.height = im.naturalHeight || im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return [c, x, x.getImageData(0, 0, c.width, c.height)]; }
const refs = new Map();
/* 머리 세트 그림에서 머리카락만 고르기: 붉은 갈색 계열(모자·소품·검은 선은 제외) */
const isHairPx = (r, g, b) => r > 40 && r > g * 1.25 && r > b * 1.2 && lum(r, g, b) < 150;
function hairRef(im, only){ const rk = only ? 'o' + im.src.length + im.src.slice(-24) : im; if (refs.has(rk)) return refs.get(rk); const d = pix(im)[2].data, L = []; for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 200 && (!only || isHairPx(d[i], d[i + 1], d[i + 2]))) L.push(lum(d[i], d[i + 1], d[i + 2]) / 255); L.sort((a, b) => a - b); const v = L[L.length >> 1] || .3; refs.set(rk, v); return v; }
function skinRef(im){ if (refs.has(im)) return refs.get(im); const d = pix(im)[2].data, R = [], G = [], B = [];
  for (let i = 0; i < d.length; i += 16) { const r = d[i], g = d[i + 1], b = d[i + 2]; if (d[i + 3] > 240 && r > 200 && g > 150 && b > 110 && r > g && g > b && r - b > 40) { R.push(r); G.push(g); B.push(b); } }
  const m = a => (a.sort((x, y) => x - y), a[a.length >> 1] / 255); const v = R.length ? [m(R), m(G), m(B)] : [1, .82, .69]; refs.set(im, v); return v; }
const tints = new Map();
/* 머리·눈썹: 밝기(음영·반짝임)는 살리고 색만 바꾼다. 밝은 색일수록 반짝임을 줄인다 */
function tintHair(im, col, only){
  const key = 'h' + (only ? 'o' : '') + im.src.length + im.src.slice(-24) + col; if (tints.has(key)) return tints.get(key);
  const ref = hairRef(im, only), [c, x, id] = pix(im), d = id.data, t = hex(col), lt = lum(t[0], t[1], t[2]);
  const gloss = lt > 0.6 ? 0.35 : lt > 0.45 ? 0.5 : lt > 0.35 ? 0.7 : 1;
  for (let i = 0; i < d.length; i += 4) { if (!d[i + 3] || only && !isHairPx(d[i], d[i + 1], d[i + 2])) continue; let k = lum(d[i], d[i + 1], d[i + 2]) / 255 / ref; if (k > 1) k = 1 + (k - 1) * gloss;
    for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, Math.max(0, t[j] * k * 255)); }
  x.putImageData(id, 0, 0); tints.set(key, c); return c;
}
/* 피부: 채도가 있는 주황 계열(그늘 포함)만 바꾼다. 흰 옷·검은 바지·선은 그대로 */
/* inner: 여자 몸(base_doll)은 베이지색 이너를 입고 있어서, 채도가 더 높은(피부) 쪽만 바꾼다 */
function tintSkin(im, col, inner){
  const key = 's' + (inner ? 'i' : '') + im.src.length + im.src.slice(-24) + col; if (tints.has(key)) return tints.get(key);
  const ref = skinRef(im), [c, x, id] = pix(im), d = id.data, t = hex(col), k = t.map((v, j) => v / ref[j]);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue; const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (!(r >= g && g >= b * 0.92) || mx < 40) continue;
    const w = Math.min(1, Math.max(0, inner ? ((mx - mn) / mx - 0.19) / 0.03 : ((mx - mn) / mx - 0.08) / 0.08)); if (!w) continue;
    for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, d[i + j] * (1 - w + w * k[j]));
  }
  x.putImageData(id, 0, 0); tints.set(key, c); return c;
}
function layer(k, c){
  const im = (imgs[c.gender] || imgs[0])[k][c[k]]; if (!im) return null;
  if (k === 'face' && c.skin) return tintSkin(im, SKINS[c.skin], GS[c.gender] === 'f');
  if (k === 'hair' && c.hairColor) return tintHair(im, HAIRS[c.hairColor]);
  if (k === 'brows') { const col = c.browColor ? BROWS[c.browColor] : c.hairColor ? HAIRS[c.hairColor] : null; if (col) return tintHair(im, col); }
  return im;
}
const CACHE = new Map();
/* opts.crop: 머리와 어깨만(꾸미기 화면의 고르기 단추용). 아직 그림을 불러오는 중이면 '' (불러오면 onReady2로 다시 그린다) */
export function src2(d, opts = {}){
  const c = clean2(d); if (!c || !ready) return '';
  const k = key2(c) + (opts.crop ? 'c' : ''); let u = CACHE.get(k); if (u) return u;
  const W = D2.w, H = D2.h, cv = document.createElement('canvas'), x = cv.getContext('2d');
  // 전신: 반 크기로 합친다(화면에서 가장 큰 자리 약 170px × 화면 배율 2에 충분). 머리: 정사각형 112px
  const [sx, sy, sw, sh, ow, oh] = opts.crop ? [W * .14, H * .02, W * .72, W * .72, 112, 112] : [0, 0, W, H, Math.round(W / 2), Math.round(H / 2)];
  cv.width = ow; cv.height = oh;
  /* 옷·소품은 여자 캐릭터에만(그림이 여자 몸 기준) */
  const ws = c.gender === 1 ? c.wear.map(id => { const w = WEAR[id], v = wimgs[id]; if (!w || !v) return null; const p = w.hair ? v[c.hair] : v[0]; return p ? {w, p} : null; }).filter(Boolean).sort((a, b) => a.w.z - b.w.z) : [];
  const hairSet = ws.some(o => o.w.hair), kx = ow / sw, ky = oh / sh;
  const part = o => { const im = o.w.hair && c.hairColor ? tintHair(o.p.im, HAIRS[c.hairColor], true) : o.p.im; const iw = o.p.im.naturalWidth || o.p.im.width, ih = o.p.im.naturalHeight || o.p.im.height;
    x.drawImage(im, (o.p.x - sx) * kx, (o.p.y - sy) * ky, iw * kx, ih * ky); };
  for (const L of LAYERS) { if (L === 'hair'){ for (const o of ws) if (o.w.z < 80) part(o); if (hairSet) continue; }
    const im = layer(L, c); if (im) x.drawImage(im, sx, sy, sw, sh, 0, 0, ow, oh); }
  for (const o of ws) if (o.w.z >= 80) part(o);
  u = cv.toDataURL('image/png'); CACHE.set(k, u); if (CACHE.size > 300) CACHE.delete(CACHE.keys().next().value); return u;
}
