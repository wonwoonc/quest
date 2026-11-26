// GET /api/push/msg?endpoint=... — 기기가 푸시를 받으면 보여 줄 문구를 가져간다. 구독 주소는 그 기기만 아는 긴 주소라 열쇠로 쓴다.
import {json, db} from '../../../server/app-lib.js';
export async function onRequestGet({request, env}) {
  const ep = new URL(request.url).searchParams.get('endpoint') || '';
  if (!/^https:\/\//.test(ep)) return json({skip:true});
  try {
    const row = (await db(env, `push_subs?endpoint=eq.${encodeURIComponent(ep)}&select=pending&limit=1`) || [])[0];
    return json(row && row.pending ? row.pending : {title:'퀘스트', body:'오늘의 퀘스트를 확인해 보세요.'});
  } catch { return json({title:'퀘스트', body:'오늘의 퀘스트를 확인해 보세요.'}); }
}
