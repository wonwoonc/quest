/* 두 기기(또는 두 창)에서 같은 계정 기록을 고쳤을 때 합치기.
 * base = 두 쪽이 마지막으로 같았던 서버 기록, local = 이 기기, remote = 지금 서버.
 * 한쪽만 바꾼 곳은 바꾼 쪽을, 둘 다 같은 곳을 다르게 바꿨으면 이 기기(방금 손댄 쪽)를 쓴다.
 * 목록(배열)에 양쪽이 덧붙였으면 둘 다 남긴다(수치 기록 등).
 * 보상 원장(economy)은 따로: 사건 목록을 이어 붙이고 번호를 다시 매긴다. 같은 보상을 양쪽에서 받았으면 서버 쪽만 남겨 두 번 받지 않게 한다. */

const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const startsWith = (arr, pre) => Array.isArray(arr) && Array.isArray(pre) && arr.length >= pre.length && pre.every((x, i) => same(x, arr[i]));

export function merge3(b, l, r){
  if (same(l, b)) return r;
  if (same(r, b) || same(l, r)) return l;
  if (plain(l) && plain(r)){
    const B = plain(b) ? b : {}, out = {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])){ const v = merge3(B[k], l[k], r[k]); if (v !== undefined) out[k] = v; }
    return out;
  }
  if (Array.isArray(l) && Array.isArray(r)){
    const B = Array.isArray(b) ? b : [];
    if (startsWith(l, B) && startsWith(r, B)){ const rn = r.slice(B.length), ln = l.slice(B.length).filter(x => !rn.some(y => same(x, y))); return [...B, ...rn, ...ln]; }
  }
  return l;
}

export function mergeEconomy(b, l, r){
  if (same(l, b)) return r;
  if (same(r, b) || same(l, r)) return l;
  if (!plain(l) || !plain(r)) return l || r;
  const le = l.events || [], re = r.events || [];
  if (!plain(b)) return mergeEconomyNoBase(l, r, le, re);
  const B = b, be = B.events || [];
  if (!startsWith(le, be) || !startsWith(re, be)) return mergeEconomyNoBase(l, r, le, re); /* 기준이 안 맞으면 공통 앞부분으로 */
  /* 같은 보상·구매를 양쪽에서 다르게 바꿨으면 서버 쪽만 남긴다 */
  const clash = new Set();
  for (const name of ['claims', 'purchases']){ const bm = B[name] || {}, lm = l[name] || {}, rm = r[name] || {};
    for (const k of Object.keys(lm)) if (!same(lm[k], bm[k]) && Object.hasOwn(rm, k) && !same(rm[k], bm[k]) && !same(lm[k], rm[k])) clash.add(k); }
  const out = merge3(B, l, r);
  for (const name of ['claims', 'purchases']) if (out[name]) for (const k of clash) if (Object.hasOwn(r[name] || {}, k)) out[name][k] = r[name][k];
  const rn = re.slice(be.length), ln = le.slice(be.length).filter(x => !clash.has(x.source));
  out.events = [...be, ...rn, ...ln].map((x, i) => ({...x, seq:i + 1}));
  return out;
}

/* 기준 기록이 없을 때(이 기기에 보관해 둔 사본을 다시 올릴 때): 사건 목록의 같은 앞부분을 기준으로 삼고,
 * 보상·구매는 뒷부분에서 바꾼 쪽을 따른다. 양쪽 뒷부분에 같은 보상이 있으면 서버 쪽만 남긴다 */
function mergeEconomyNoBase(l, r, le, re){
  let n = 0; while (n < le.length && n < re.length && same(le[n], re[n])) n++;
  const ln0 = le.slice(n), rn = re.slice(n), ls = new Set(ln0.map(x => x.source)), rs = new Set(rn.map(x => x.source));
  const out = merge3(undefined, r, l); /* 그 밖의 칸은 겹치면 서버 쪽(아래에서 보상·구매만 다시 정한다) */
  for (const name of ['claims', 'purchases']){ const lm = l[name] || {}, rm = r[name] || {}, m = {};
    for (const k of new Set([...Object.keys(lm), ...Object.keys(rm)])) m[k] = rs.has(k) || !Object.hasOwn(lm, k) ? rm[k] : ls.has(k) ? lm[k] : (Object.hasOwn(rm, k) ? rm[k] : lm[k]);
    for (const k of Object.keys(m)) if (m[k] === undefined) delete m[k];
    if (l[name] || r[name]) out[name] = m; }
  out.events = [...re.slice(0, n), ...rn, ...ln0.filter(x => !rs.has(x.source))].map((x, i) => ({...x, seq:i + 1}));
  return out;
}

/* 앱 기록(스냅샷) 전체 합치기 */
export function mergeSnapshot(b, l, r){
  const B = plain(b) ? b : {}, L = plain(l) ? l : {}, R = plain(r) ? r : {};
  const out = merge3({...B, economy:undefined}, {...L, economy:undefined}, {...R, economy:undefined}) || {};
  delete out.economy;
  const e = mergeEconomy(B.economy, L.economy, R.economy);
  if (e) out.economy = e;
  return out;
}
