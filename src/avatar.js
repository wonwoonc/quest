/* 캐릭터(부품 겹치기 SVG). 그림은 설정값으로 그리고, 저장은 설정값만 한다.
 * 캔버스 100×130, 2.3등신 정면. 겹치는 순서:
 * 뒷머리 → 몸(피부) → 상의 → 하의 → 신발 → 귀 → 얼굴형 → 볼 → 눈 → 눈썹 → 코 → 입 → 앞머리
 * 지금 그림은 임시(직접 그린 단순 도형)다. 일러스트레이터·AI·구매 소스로 바꿀 때도 같은 캔버스·기준점·순서를 지킨다. */

import {D2, N2, NAMES2, TABS2, clean2, random2, src2, onReady2, name2, WEAR, wearThumb, count2} from './doll2.js';
export const partCount = (cfg, k) => D2 ? count2(clean2(cfg), k) : PART_N[k];
/* 옷·소품 그림이 있는 판인가, 카드 그림 */
export const HAS_WEAR = !!D2 && Object.keys(WEAR).length > 0;
export const wearSrc = (id, cfg) => D2 ? wearThumb(id, clean2(cfg)) : '';

export const DOLL_V = 1;
export const SKINS = ['#FFE6D2', '#F7D0B0', '#E6B088', '#C68C62', '#8E5B3C'];
export const HAIRS = ['#2B2321', '#5B3A28', '#8C5A2E', '#E1B24C', '#C4553E', '#8A909A', '#7B63D6', '#3E86E8'];
const PART_N1 = {body:2, face:3, eyes:6, brows:4, nose:3, mouth:5, hair:6, skin:SKINS.length, hairColor:HAIRS.length};
const PART_NAMES1 = {body:['몸형 A', '몸형 B'], face:['둥근형', '갸름형', '각진형'], eyes:['점 눈', '맑은 눈', '웃는 눈', '졸린 눈', '반짝 눈', '아몬드 눈'],
  brows:['일자', '둥근', '진한', '또렷한'], nose:['점', '곡선', '없음'], mouth:['미소', '활짝', '오', '무표정', '고양이'], hair:['짧은 머리', '가르마', '삐죽 머리', '단발', '긴 머리', '포니테일']};
/* 테스트판에 새 캐릭터(v2) 그림이 들어 있으면 그쪽을 쓴다. 없으면(출시판·테스트) 지금 캐릭터(v1) 그대로 */
export const DOLL2 = !!D2;
export const PART_N = D2 ? N2 : PART_N1;
export const PART_NAMES = D2 ? NAMES2 : PART_NAMES1;
/* 꾸미기 화면 탭: [키, 이름, [[묶음 제목, 'many'|'sw', 부품 키, 색 목록(sw만, null = 원래 색)]]] */
export const DOLL_TABS = D2 ? TABS2 : [
  ['body', '몸', [['몸형', 'many', 'body', null, false], ['피부색', 'sw', 'skin', SKINS]]],
  ['face', '얼굴', [['얼굴형', 'many', 'face']]],
  ['eyes', '눈', [['눈', 'many', 'eyes'], ['눈썹', 'many', 'brows']]],
  ['mouth', '코·입', [['코', 'many', 'nose'], ['입', 'many', 'mouth']]],
  ['hair', '머리', [['머리 모양', 'many', 'hair'], ['머리색', 'sw', 'hairColor', HAIRS]]]];
/* 고르기 단추에 쓰는 부위 이름(새 캐릭터는 성별마다 다르다) */
export const partName = (cfg, k, v) => D2 ? name2(cfg, k, v) : PART_NAMES[k][v];
/* 새 캐릭터 그림을 다 불러오면 한 번 부른다(화면 다시 그리기용). v1은 부르지 않는다 */
export function onDollReady(cb){ if (D2) onReady2(cb); }

const INK = '#2A2A2A';
const clampI = (v, n) => Number.isInteger(v) && v >= 0 && v < n ? v : 0;
/* 저장·서버에서 받은 값을 안전한 설정으로(모르는 값은 0, 모르는 키는 버린다) */
export function cleanDoll(d){
  if (D2) return clean2(d);
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const o = {v:DOLL_V}; for (const k of Object.keys(PART_N)) o[k] = clampI(d[k], PART_N[k]); return o;
}
function clean1(d){ if (!d || typeof d !== 'object' || Array.isArray(d)) return null; const o = {v:DOLL_V}; for (const k of Object.keys(PART_N1)) o[k] = clampI(d[k], PART_N1[k]); return o; }
export function randomDoll(rnd = Math.random){ if (D2) return random2(rnd); const o = {v:DOLL_V}; for (const k of Object.keys(PART_N)) o[k] = Math.floor(rnd() * PART_N[k]); return o; }
export const dollKey = d => Object.keys(PART_N).map(k => d[k]).join('.');

/* 부품 그림. s: 외곽선 속성(외곽선 없는 화풍이면 빈 문자열) */
const eyePair = (f) => f(40) + f(60);
function eyes(i){
  return eyePair(x => [
    `<circle cx="${x}" cy="53" r="3" fill="${INK}"/>`,
    `<ellipse cx="${x}" cy="53" rx="3.6" ry="4.4" fill="${INK}"/><circle cx="${x + 1.2}" cy="51.4" r="1.3" fill="#fff"/>`,
    `<path d="M${x - 4} 54 Q${x} 48.5 ${x + 4} 54" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`,
    `<path d="M${x - 4} 52 Q${x} 55 ${x + 4} 52" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`,
    `<ellipse cx="${x}" cy="53" rx="4.4" ry="5.4" fill="${INK}"/><circle cx="${x + 1.5}" cy="51" r="1.7" fill="#fff"/><circle cx="${x - 1.4}" cy="55.2" r=".8" fill="#fff"/>`,
    `<path d="M${x - 4.6} 53 Q${x} 47.6 ${x + 4.6} 53 Q${x} 56 ${x - 4.6} 53Z" fill="${INK}"/>`][i]);
}
function brows(i, col){
  const L = [`M36 45H44`, `M36 46Q40 42 44 45`, `M36 45H44`, `M36 43L44 46`][i], R = [`M56 45H64`, `M56 45Q60 42 64 46`, `M56 45H64`, `M56 46L64 43`][i];
  const w = i === 2 ? 3.4 : 2;
  return `<path d="${L} ${R}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`;
}
const nose = i => [`<circle cx="50" cy="59" r="1.2" fill="${INK}" opacity=".55"/>`, `<path d="M49.5 56.5Q52 59 49.5 60.5" fill="none" stroke="${INK}" stroke-width="1.4" stroke-linecap="round" opacity=".6"/>`, ``][i];
const mouth = i => [
  `<path d="M45 64Q50 69 55 64" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
  `<path d="M44 63Q50 73 56 63Z" fill="#8E2B33" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M47 67Q50 70 53 67" fill="#F07A86"/>`,
  `<ellipse cx="50" cy="65" rx="2.4" ry="2.9" fill="#8E2B33" stroke="${INK}" stroke-width="1.4"/>`,
  `<path d="M46 65H54" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
  `<path d="M44 64Q47 67 50 64Q53 67 56 64" fill="none" stroke="${INK}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`][i];
const FACE = [`<circle cx="50" cy="49" r="27"/>`, `<ellipse cx="50" cy="49" rx="25" ry="29"/>`, `<path d="M24 32Q24 21 35 21H65Q76 21 76 32V58Q76 75 50 77Q24 75 24 58Z"/>`];
/* 머리: [뒷머리, 앞머리] */
const HAIR = [
  [``, `M22 47Q20 16 50 16Q80 16 78 47Q73 31 61 31Q55 37 46 32Q36 37 28 33Q24 39 22 47Z`],
  [``, `M22 49Q19 14 52 15Q82 17 78 49Q76 32 66 28Q50 35 34 26Q26 35 22 49Z`],
  [``, `M22 45L25 25L33 31L37 16L45 27L52 13L58 27L66 16L69 31L77 25L78 45Q70 33 50 33Q30 33 22 45Z`],
  [`M20 49Q18 14 50 14Q82 14 80 49V71Q76 77 70 73V52H30V73Q24 77 20 71Z`, `M24 45Q24 20 50 19Q76 20 76 45Q72 35 64 37Q56 31 50 37Q44 31 36 37Q28 35 24 45Z`],
  [`M19 47Q16 12 50 12Q84 12 81 47L84 94Q76 100 70 94V52H30V94Q24 100 16 94Z`, `M24 45Q24 20 50 19Q76 20 76 45Q72 35 64 37Q56 31 50 37Q44 31 36 37Q28 35 24 45Z`],
  [`M73 29Q93 33 89 62Q85 76 78 67Q84 50 71 40Z`, `M22 47Q20 16 50 16Q80 16 78 47Q74 31 62 29Q50 27 40 31Q28 35 22 47Z`]];
/* 몸형 A(어깨 넓게)·B(좁게). 피부: 목·팔·다리, 옷: 민소매·반바지, 신발 */
const BODY = [
  {skin:`<rect x="45" y="70" width="10" height="12" rx="3"/><rect x="24" y="81" width="9" height="23" rx="4.5"/><rect x="67" y="81" width="9" height="23" rx="4.5"/><rect x="37" y="102" width="11" height="20" rx="4"/><rect x="52" y="102" width="11" height="20" rx="4"/><path d="M33 80Q50 76 67 80L66 104H34Z"/>`,
   top:`M35 80H40Q50 87 60 80H65L66 99H34Z`, shorts:`M34 97H66L67 111H52L50 104L48 111H33Z`, shoes:[42.5, 57.5]},
  {skin:`<rect x="45.5" y="70" width="9" height="12" rx="3"/><rect x="28" y="81" width="8" height="22" rx="4"/><rect x="64" y="81" width="8" height="22" rx="4"/><rect x="38.5" y="102" width="10" height="20" rx="4"/><rect x="51.5" y="102" width="10" height="20" rx="4"/><path d="M36 80Q50 77 64 80L62.5 104H37.5Z"/>`,
   top:`M37.5 80H41.5Q50 86 58.5 80H62.5L63 99H37Z`, shorts:`M37 97H63L64 111H51.5L50 105L48.5 111H36Z`, shoes:[43.5, 56.5]}];

/* opts.outline: 굵은 외곽선 화풍(기본), false면 외곽선 없는 부드러운 화풍. opts.crop: 머리와 어깨만(꾸미기 화면의 부품 고르기 단추용).
 * 화면에 보일 때는 그림 둘레의 빈 곳을 덜어 낸 전신(BODY_VIEW)을 쓴다. 가장 넓은 머리(포니테일·긴 머리)와 발밑 그림자까지 잘리지 않는 범위다. */
export const BODY_VIEW = '9 10 82 118';
export function dollSvg(d, opts = {}){
  const c = clean1(d) || clean1({}), ol = opts.outline !== false, skin = SKINS[c.skin], hair = HAIRS[c.hairColor], B = BODY[c.body];
  const st = ol ? ` stroke="${INK}" stroke-width="2" stroke-linejoin="round"` : '';
  const shade = ol ? '' : `<path d="M26 46Q50 30 74 46" fill="none" stroke="#000" stroke-opacity=".07" stroke-width="7"/>`;
  const [hb, hf] = HAIR[c.hair];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${opts.crop ? '10 12 80 80' : BODY_VIEW}"><ellipse cx="50" cy="126" rx="22" ry="3" fill="#000" opacity=".12"/>`
    + (hb ? `<path d="${hb}" fill="${hair}"${st}/>` : '')
    + `<g fill="${skin}"${st}>${B.skin}</g>`
    + `<path d="${B.top}" fill="#FFFFFF"${st}/><path d="${B.shorts}" fill="#3B5BA5"${st}/>`
    + B.shoes.map(x => `<ellipse cx="${x}" cy="123" rx="7" ry="3.6" fill="#4A4A4A"${st}/>`).join('')
    + `<g fill="${skin}"${st}><circle cx="24" cy="53" r="5"/><circle cx="76" cy="53" r="5"/>${FACE[c.face]}</g>${shade}`
    + `<ellipse cx="34" cy="61" rx="4.2" ry="2.5" fill="#FF8FA3" opacity=".38"/><ellipse cx="66" cy="61" rx="4.2" ry="2.5" fill="#FF8FA3" opacity=".38"/>`
    + eyes(c.eyes) + brows(c.brows, c.hairColor === 3 ? '#8C5A2E' : hair === HAIRS[0] ? INK : hair) + nose(c.nose) + mouth(c.mouth)
    + `<path d="${hf}" fill="${hair}"${st}/>`
    + (ol ? '' : `<path d="${hf}" fill="#fff" opacity=".10"/>`)
    + `</svg>`;
}
const CACHE = new Map();
export function dollSrc(d, opts = {}){ if (D2) return src2(d, opts); const c = cleanDoll(d); if (!c) return ''; const k = dollKey(c) + (opts.outline === false ? 'n' : 'o') + (opts.crop ? 'c' : ''); let u = CACHE.get(k);
  if (!u){ u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(dollSvg(c, opts)); CACHE.set(k, u); if (CACHE.size > 300) CACHE.delete(CACHE.keys().next().value); } return u; }
