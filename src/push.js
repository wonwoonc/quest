/* 알림 목록 올리기(출시판 전용). 기록이 바뀔 때마다 앞으로 7일의 알림 목록(remind.js)을 서버 set_push_plan으로 올린다.
 * 알림을 켠 계정(settings.push)만, 3초 모아서, 같은 목록이면 다시 올리지 않는다.
 * 지금은 목록만 쌓아 둔다. 앱스토어 앱이 나오면 서버가 이 목록으로 앱 알림을 보낸다(HANDOFF.md 참고). */
import {planReminders, leadOf} from './remind.js';

export function createPushPlan({rest, setTimer = (f, ms) => setTimeout(f, ms), clearTimer = t => clearTimeout(t)}){
  let last = '', timer = null, wantSnap = null;
  async function send(){
    timer = null; const snap = wantSnap; if (!snap) return;
    const set = (snap.mine || {}).settings || {};
    const rows = set.push ? planReminders(snap, Date.now(), leadOf(set.pushLead)) : [];
    const key = JSON.stringify(rows); if (key === last || (!last && !rows.length)) { last = key; return; }
    try { await rest('/rest/v1/rpc/set_push_plan', {method:'POST', body:{rows}}); last = key; } catch { /* 다음 변경 때 다시 */ }
  }
  function plan(snap){ wantSnap = snap; if (timer) clearTimer(timer); timer = setTimer(send, 3000); }
  return {plan, flush:send};
}
