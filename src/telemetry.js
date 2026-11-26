/* X-10 이벤트 로깅(배포판 전용). 핵심 행동마다 한 줄씩 서버 events 테이블에 남긴다.
 * - 날짜·주간 판정은 서버가 받은 시각(received_at)으로 한다. 기기 시각(client_ts)은 참고용.
 * - event_id(UUID)로 중복을 막는다. 보내지 못한 줄은 이 기기에 잠시 모았다가 다시 보낸다.
 * - 이메일·비밀번호·글 본문·제목은 넣지 않는다(글은 길이만). 광고·행동 분석 도구는 쓰지 않는다. */
export const P0_EVENTS = ['app_open', 'signup_completed', 'login_completed', 'onboarding_step_completed', 'quest_created', 'quest_progress_recorded', 'quest_achieved',
  'mission_completed', 'mission_uncompleted', 'daily_quest_completed', 'daily_quest_uncompleted', 'day_closed', 'level_up', 'shop_purchase_completed',
  'story_posted', 'reply_posted', 'like_toggled', 'follow_toggled', 'save_failed'];
const BANNED = /^(text|body|title|name|email|password|pw|nick|bio|label|value_text)$/i;
const clean = props => { const o = {}; for (const [k, v] of Object.entries(props || {})) { if (BANNED.test(k)) continue; if (v == null || ['number', 'boolean'].includes(typeof v)) o[k] = v; else if (typeof v === 'string') o[k] = v.slice(0, 64); } return o; };
const uuid = () => (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });

export function createTelemetry({rest, me, ls, now = Date.now, version = '1.0', route = () => '', viewport = () => 0, setTimer = (f, ms) => setTimeout(f, ms)}) {
  const QK = 'quest:events:queue', AK = 'quest:events:anon';
  let queue = []; try { queue = JSON.parse(ls.getItem(QK) || '[]').slice(-200); } catch { queue = []; }
  let anon = ''; try { anon = ls.getItem(AK) || ''; if (!anon) { anon = uuid(); ls.setItem(AK, anon); } } catch { anon = uuid(); }
  let session = uuid(), last = now(), timer = null, sending = false;
  const save = () => { try { ls.setItem(QK, JSON.stringify(queue.slice(-200))); } catch { /* 저장 공간 부족: 메모리에만 */ } };
  function track(name, props = {}) {
    if (!P0_EVENTS.includes(name) && !/^[a-z_]{3,40}$/.test(name)) return;
    const t = now(); if (t - last > 30 * 60000) session = uuid(); last = t;
    let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { tz = ''; }
    queue.push({event_id:uuid(), event_name:name, anon_id:anon, session_id:session, client_ts:new Date(t).toISOString(), client_tz:tz, route:String(route() || '').slice(0, 40), app_version:version, viewport_w:viewport() || null, props:clean(props)});
    save(); if (!timer) timer = setTimer(() => { timer = null; flush(); }, 3000);
  }
  async function flush() {
    if (sending || !queue.length || !me()) return; sending = true;
    const batch = queue.slice(0, 50);
    /* 서버 전용 기능(log_events)으로 보낸다: 계정은 서버가 로그인 정보로 채우고, 같은 event_id는 서버가 건너뛴다.
       (표에 직접 넣으며 '중복 무시'를 쓰면 읽기 권한이 없어 매번 거절됐다) */
    try { await rest('/rest/v1/rpc/log_events', {method:'POST', body:{rows:batch}});
      const ids = new Set(batch.map(e => e.event_id)); queue = queue.filter(e => !ids.has(e.event_id)); save(); }
    catch { /* 다음에 다시: 같은 event_id라 두 번 들어가지 않는다 */ }
    finally { sending = false; }
    if (queue.length && batch.length === 50) flush();
  }
  return {track, flush, pending:() => queue.length};
}

/* 앱 동작 결과(장부 줄)에서 핵심 이벤트를 뽑는다. 금액은 장부 값 그대로(토스트에 보인 값과 같다). */
export function eventsFromLedger(rows, before = {}, after = {}) {
  const out = [];
  for (const r of rows || []) {
    let k = []; try { k = JSON.parse(r.source); } catch { k = [r.source]; }
    const kind = Array.isArray(k) ? k[0] : k, on = r.type === 'issue' || r.type === 'restore', off = r.type === 'reverse';
    const amt = {xp_delta:r.xp || 0, coin_delta:r.coins || 0, seq:r.seq};
    if (kind === 'task' && (on || off)) out.push([on ? 'mission_completed' : 'mission_uncompleted', {...amt, toast_xp_shown:r.xp || 0}]);
    else if (kind === 'habit' && (on || off)) out.push([on ? 'daily_quest_completed' : 'daily_quest_uncompleted', {...amt, kst_day:k[2]}]);
    else if (kind === 'goal' && on) out.push(['quest_achieved', {...amt, sub:r.kind === 'subDone'}]);
    else if (kind === 'guide' && on) out.push(['onboarding_step_completed', {...amt, step:k[1]}]);
    else if (r.type === 'spend') out.push(['shop_purchase_completed', {coin_delta:r.coins || 0, seq:r.seq}]);
    else if (r.type === 'gate') out.push(['quest_achieved', {xp_delta:0, coin_delta:0, rule:'gate_failed'}]);
    else if (r.type === 'metric') out.push(['quest_progress_recorded', {seq:r.seq}]);
  }
  if (after.L > (before.L || 0)) out.push(['level_up', {level_after:after.L, level_before:before.L || 0}]);
  return out;
}
