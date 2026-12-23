/* 휴대폰 알림 계획: 앞으로 7일 동안 시간을 정한 일일 퀘스트·미션·일정을 '언제 알릴지' 목록으로 만든다.
 * 앱이 기록이 바뀔 때마다 이 목록을 서버(push_due)에 올리고, 서버가 1분마다 때가 된 것을 보낸다.
 * 끝낸 것·못 함으로 표시한 것·보관한 것은 넣지 않는다. 시각은 한국 시간. */
import {qRepeat, occursOn} from './schedule.js';

export const LEADS = [0, 5, 10, 30, 60];
export const leadOf = v => LEADS.includes(+v) ? +v : 10;
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const HM = /^(\d{1,2}):(\d{2})/;
const kst = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const addDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/* 한국 날짜+시각 → 실제 시각(ms) */
const at = (d, t) => { const m = HM.exec(t || ''); if (!m || +m[1] > 23 || +m[2] > 59) return NaN; return Date.parse(d + 'T00:00:00Z') + (+m[1] * 60 + +m[2]) * 60e3 - 9 * 3600e3; };
const hm = t => { const m = HM.exec(t); const h = +m[1]; return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${m[2]}`; };
const clip = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);

/* 2026-12-21: 알림 시각은 항목마다 직접 정한다(remind "HH:MM"). 정하지 않은 항목은 알리지 않는다. lead(미리 알림 분)는 쓰지 않는다 */
export function planReminders(snap, now = Date.now(), lead = 10, days = 7){
  const mine = plain(snap && snap.mine) ? snap.mine : {}, t0 = kst(now), out = [];
  /* 2026-12-24: rb(몇 분 전, 0~120)가 있고 그날 할 시간이 있으면 '할 시간 - rb'에 알린다(전날로 넘어가도 그대로). 없으면 remind 시각 */
  const add = (id, d, rem, time, name, kind, rb) => {
    const lead = Number.isInteger(rb) && rb >= 0 && rb <= 120 && HM.test(time || ''), fire = lead ? at(d, time) - rb * 60e3 : at(d, rem), title = clip(name); if (!Number.isFinite(fire) || fire <= now || !title) return;
    out.push({key:`${id}~${d}~${lead ? `${time}-${rb}` : rem}`.slice(0, 120), fire_at:new Date(fire).toISOString(), title, body:time && HM.test(time) ? `${kind} · ${hm(time)}` : kind});
  };
  for (let i = 0; i < days; i++){
    const d = addDay(t0, i);
    for (const [id, q] of Object.entries(mine)){
      if (!plain(q) || !(Number.isInteger(q.rb) || (typeof q.remind === 'string' && HM.test(q.remind)))) continue;
      if (q.kind === 'quest'){
        if (q.active === false || (q.done || {})[d] || !occursOn(qRepeat(q), d)) continue;
        add(id, d, q.remind, (q.timeOn || {})[d] || q.time, q.name, '일일 퀘스트', q.rb);
      } else if (q.kind === 'mission'){
        if (!q.done && q.due === d) add(id, d, q.remind, q.time, q.name, '미션', q.rb);
      } else if (q.kind === 'event'){
        if (q.date === d) add(id, d, q.remind, q.time, q.name, '일정', q.rb);
      }
    }
  }
  return out.sort((a, b) => a.fire_at < b.fire_at ? -1 : 1).slice(0, 300);
}
