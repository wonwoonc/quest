// POST /api/push/tick — 1분마다 Supabase cron이 부른다(헤더 x-cron-secret). 때가 된 퀘스트 알림을 그 사람 기기로 보낸다.
// 푸시에는 내용을 싣지 않고 '깨우기'만 보낸다. 기기가 /api/push/msg 에서 문구를 가져간다(pending).
import {json, err, db, sendPush} from '../../../server/app-lib.js';
export function message(rows){
  const r = rows.slice().sort((a, b) => a.fire_at < b.fire_at ? -1 : 1), first = r[0];
  return r.length === 1 ? {title:first.title, body:first.body, tag:'q-' + first.fire_at} : {title:`${first.title} 외 ${r.length - 1}개`, body:first.body, tag:'q-' + first.fire_at};
}
export async function onRequestPost({request, env}) {
  if (!env.PUSH_CRON_SECRET || request.headers.get('x-cron-secret') !== env.PUSH_CRON_SECRET) return err(401, 'auth', 'no');
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return err(503, 'not_configured', 'VAPID 키가 없어요.');
  const due = await db(env, 'rpc/push_take_due', {method:'POST', body:{}}) || [];
  if (!due.length) return json({ok:true, sent:0});
  const by = new Map(); for (const d of due) (by.get(d.user_id) || by.set(d.user_id, []).get(d.user_id)).push(d);
  const users = [...by.keys()], subs = [];
  for (let i = 0; i < users.length; i += 100) subs.push(...(await db(env, `push_subs?user_id=in.(${users.slice(i, i + 100).join(',')})&select=endpoint,user_id`) || []));
  let sent = 0, gone = 0;
  for (const s of subs) {
    const ep = encodeURIComponent(s.endpoint);
    await db(env, `push_subs?endpoint=eq.${ep}`, {method:'PATCH', body:{pending:message(by.get(s.user_id))}});
    const r = await sendPush(env, s.endpoint);
    if (r === 'gone') { gone++; await db(env, `push_subs?endpoint=eq.${ep}`, {method:'DELETE'}); } else if (r === 'ok') sent++;
  }
  return json({ok:true, sent, gone});
}
