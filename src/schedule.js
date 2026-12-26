/* 반복 판정(앱과 서버 알림이 같이 쓴다). 날짜는 'YYYY-MM-DD'(한국 날짜). */
const dayNum = d => Math.round(Date.UTC(+d.slice(0,4), +d.slice(5,7)-1, +d.slice(8,10)) / 86400000);
const dimOf = (y,m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const clampN = (x,lo,hi) => Math.min(hi, Math.max(lo, +x || lo));
export function qRepeat(q){
  const r = q && q.repeat;
  if (r && r.type) return r;
  const days = ((q && q.days) || []).slice();
  return {type: days.length >= 7 ? "daily" : "weekly", days: days.length ? days : [1,2,3,4,5,6,0]};
}
export function occursOn(r, d){
  const dn = dayNum(d), wd = new Date(dn * 86400000).getUTCDay();
  const y = +d.slice(0,4), mo = +d.slice(5,7), da = +d.slice(8,10);
  const anchor = r.anchor || d;
  switch (r.type){
    case "daily": return true;
    case "weekly": return (r.days || []).includes(wd);
    case "biweekly": { if (!(r.days || []).includes(wd)) return false; const w = clampN(r.weeks || 2, 2, 4);
      const wk = Math.floor((dn + 3) / 7) - Math.floor((dayNum(anchor) + 3) / 7); return ((wk % w) + w) % w === 0; }
    case "every": { const k = dn - dayNum(anchor), e = clampN(r.every || 3, 2, 30); return k >= 0 && k % e === 0; }
    case "monthly": return da === Math.min(clampN(r.day || 1, 1, 31), dimOf(y, mo));
    case "monthwd": { const m = clampN(r.months || 1, 1, 12), diff = (y - +anchor.slice(0,4)) * 12 + (mo - +anchor.slice(5,7)); /* N개월마다 몇째(또는 마지막) 무슨 요일 */
      if (diff < 0 || diff % m !== 0 || wd !== +(r.wd ?? 1)) return false; const nth = +(r.nth || 1);
      return nth === -1 ? da + 7 > dimOf(y, mo) : Math.ceil(da / 7) === clampN(nth, 1, 5); }
    case "monthn": { const m = clampN(r.months || 3, 2, 12);
      const diff = (y - +anchor.slice(0,4)) * 12 + (mo - +anchor.slice(5,7));
      return diff >= 0 && diff % m === 0 && da === Math.min(clampN(r.day || 1, 1, 31), dimOf(y, mo)); }
    case "runrest": { const on = clampN(r.on || 2, 1, 13), off = clampN(r.off || 1, 1, 13), n = on + off, k = dn - dayNum(anchor);
      /* 쉬는 요일(offDays): 순서는 달력대로 세고, 하는 날이 그 요일에 걸리면 그날만 쉰다 */
      return k >= 0 && ((k % n) + n) % n < on && !(r.offDays || []).includes(wd); }
  }
  return false;
}
