/* 퀘스트 알림(출시판 전용): 이 기기 구독 켜기·끄기, 알림 목록 올리기.
 * 목록은 기록이 바뀔 때마다 만들어(remind.js) 서버 set_push_plan으로 올린다. 같은 목록이면 다시 올리지 않는다. */
import {planReminders, leadOf} from './remind.js';

const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
export function createPush({rest, me, host = globalThis, fetchConfig = () => fetch('/api/app/config').then(r => r.json()), setTimer = (f, ms) => setTimeout(f, ms), clearTimer = t => clearTimeout(t)}){
  const nav = host.navigator || {}, ok = () => !!(nav.serviceWorker && host.PushManager && host.Notification);
  const reg = async () => (await nav.serviceWorker.getRegistration('/')) || null;
  let last = '', timer = null, wantSnap = null;
  async function state(){
    if (!ok()) return 'unsupported';
    if (host.Notification.permission === 'denied') return 'denied';
    try { const r = await reg(), s = r && await r.pushManager.getSubscription(); return s ? 'on' : 'off'; } catch { return 'off'; }
  }
  async function enable(){
    if (!ok()) return 'unsupported';
    let cfg; try { cfg = await fetchConfig(); } catch { return 'unsupported'; }
    if (!cfg || !cfg.vapid) return 'unsupported';
    if (await host.Notification.requestPermission() !== 'granted') return 'denied';
    const r = (await reg()) || await nav.serviceWorker.register('/sw.js', {scope:'/'});
    await nav.serviceWorker.ready;
    const s = await r.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:b64(cfg.vapid)}), j = s.toJSON();
    await rest('/rest/v1/push_subs?on_conflict=endpoint', {method:'POST', body:{endpoint:j.endpoint, user_id:me(), sub:j}, prefer:'resolution=merge-duplicates,return=minimal'});
    last = ''; return 'on';
  }
  async function disable(){
    try { const r = await reg(), s = r && await r.pushManager.getSubscription();
      if (s){ try { await rest('/rest/v1/push_subs?endpoint=eq.' + encodeURIComponent(s.endpoint), {method:'DELETE'}); } catch { /* 서버에서 못 지워도 구독을 끊으면 더 오지 않는다 */ } await s.unsubscribe(); } } catch { /* 이미 꺼짐 */ }
    return 'off';
  }
  /* 기록이 바뀔 때마다 부른다. 알림을 켠 계정(settings.push)일 때만, 3초 모아서 올린다 */
  async function send(){
    timer = null; const snap = wantSnap; if (!snap) return;
    const set = (snap.mine || {}).settings || {};
    const rows = set.push ? planReminders(snap, Date.now(), leadOf(set.pushLead)) : [];
    const key = JSON.stringify(rows); if (key === last) return;
    try { await rest('/rest/v1/rpc/set_push_plan', {method:'POST', body:{rows}}); last = key; } catch { /* 다음 변경 때 다시 */ }
  }
  function plan(snap){ wantSnap = snap; if (timer) clearTimer(timer); timer = setTimer(send, 3000); }
  return {state, enable, disable, plan, flush:send};
}
