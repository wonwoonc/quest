// GET /api/app/me — 내 구독 상태
import {json, err, getUser, one, effective} from '../../../server/app-lib.js';
export async function onRequestGet({request, env}) {
  const user = await getUser(request); if (!user) return err(401, 'auth', '로그인이 필요해요.');
  try {
    const ent = await one(env, 'app_entitlements', user.id), e = effective(ent);
    return json({...e, trialUsed: !!(ent && ent.trial_used), canceled: !!(ent && ent.status === 'canceled')});
  } catch (e) { return err(503, e.code || 'server', '구독 정보를 불러오지 못했어요.'); }
}
