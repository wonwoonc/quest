// POST /api/auth/id-login {id, password} — ID로 로그인. 서버가 ID로 계정의 이메일을 찾아 Supabase에 대신 로그인하고, 받은 로그인 정보만 돌려준다.
// 이메일은 밖으로 나가지 않는다. 성공 응답은 화이트리스트(access_token·refresh_token·expires_at·user.id)만 담는다.
// 어떤 이유로 실패해도 같은 문구로 답한다(어떤 ID가 있는지 알 수 없게). 서버 설정 오류의 상세는 서버 로그에만 남긴다.
// 필요한 Cloudflare 환경 변수: SUPABASE_SECRET_KEY(Supabase 'secret API key', sb_secret_…).
// Supabase Authentication → Rate Limits 에서 'Sb-Forwarded-For' 사용을 켜야 로그인 횟수 제한이 사용자마다 따로 걸린다.
const SUPABASE_URL = 'https://rqoghflmyxpoqrhydgce.supabase.co';
import {normHandle, handleError} from '../../../src/handle.js';

const FAIL = {error:'ID 또는 비밀번호가 맞지 않아요.'};
const UNAVAILABLE = {error:'지금은 ID로 로그인할 수 없어요. 잠시 후 다시 시도해 주세요.'};
const out = (status, body) => new Response(JSON.stringify(body), {status, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'}});

/* 서버 설정 문제(키가 틀림·SQL 미실행 등)의 상세는 로그에만 남기고 응답은 일반 문구로 한다(2026-12-23 보안 점검). 이메일·비밀번호는 로그에 남기지 않는다. */
const logFailure = (step, status, why) => { try { console.error('[id-login] failed', JSON.stringify({step, status, why:String(why || '').slice(0, 120)})); } catch { /* 로그 실패 무시 */ } };
const whyOf = async r => { try { const t = await r.text(); return (t.match(/"(?:message|msg|error_description|error|code)"\s*:\s*"([^"]{0,80})/) || [])[1] || ''; } catch { return ''; } };

export async function onRequestPost({request, env}) {
  const key = env.SUPABASE_SECRET_KEY;
  if (!key) return out(503, {error:'지금은 ID로 로그인할 수 없어요. 이메일로 로그인해 주세요.'});
  let body; try { body = await request.json(); } catch { return out(400, FAIL); }
  const id = normHandle(body && body.id), password = String((body && body.password) || '');
  if (handleError(id) || !password || password.length > 200) return out(400, FAIL);
  /* 새 비밀 키(sb_secret_)는 JWT가 아니라서 Authorization: Bearer 로 보내면 'Invalid JWT'로 거절된다. apikey 헤더에만 싣는다 */
  const H = {apikey:key, 'Content-Type':'application/json'};
  const unavailable = (step, status, why) => { logFailure(step, status, why); return out(503, UNAVAILABLE); };
  try {
    /* 서버 설정 문제(키가 틀림·SQL 미실행 등)는 ID가 있든 없든 똑같이 일어나므로 응답을 똑같이 숨겨도 어떤 ID가 있는지는 드러나지 않는다 */
    const r1 = await fetch(SUPABASE_URL + '/rest/v1/rpc/user_for_handle', {method:'POST', headers:H, body:JSON.stringify({h:id})});
    if (!r1.ok) return unavailable(1, r1.status, await whyOf(r1));
    const uid = await r1.json();
    if (!uid) return out(400, FAIL);
    const r2 = await fetch(SUPABASE_URL + '/auth/v1/admin/users/' + encodeURIComponent(uid), {headers:H});
    if (!r2.ok) return unavailable(2, r2.status, await whyOf(r2));
    const email = (await r2.json()).email;
    if (!email) return out(400, FAIL);
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const r3 = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=password', {method:'POST', headers:{apikey:key, 'Content-Type':'application/json', ...(ip ? {'Sb-Forwarded-For':ip} : {})}, body:JSON.stringify({email, password})});
    const j = await r3.json().catch(() => ({}));
    if (r3.status === 429) return out(429, {error:'로그인 시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.'});
    if (!r3.ok || !j.access_token){
      const c = String((j && (j.error_code || j.code || j.msg || j.message)) || '');
      if (/confirm/i.test(c)) return out(400, {error:'이메일 인증을 먼저 마쳐 주세요.'});
      if (r3.status === 400 && /invalid_credentials|invalid login/i.test(c)) return out(400, FAIL);
      return unavailable(3, r3.status, c);
    }
    /* 응답 화이트리스트: 이메일 등 Supabase가 돌려주는 나머지 필드(user.email·aud·app_metadata 등)는 밖으로 내보내지 않는다 */
    const userId = j.user && j.user.id;
    if (!userId) return unavailable(3, r3.status, 'token response has no user.id');
    const expires = Number(j.expires_at) || Math.floor(Date.now() / 1000) + (Number(j.expires_in) || 3600);
    return out(200, {
      access_token: j.access_token,
      refresh_token: typeof j.refresh_token === 'string' ? j.refresh_token : '',
      expires_at: expires,
      user: {id: userId}
    });
  } catch { return out(502, {error:'로그인하지 못했어요. 잠시 뒤에 다시 해 주세요.'}); }
}
