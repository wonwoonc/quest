// POST /api/auth/id-login {id, password} — ID로 로그인. 서버가 ID로 계정의 이메일을 찾아 Supabase에 대신 로그인하고, 받은 로그인 정보만 돌려준다.
// 이메일은 밖으로 나가지 않는다. 어떤 이유로 실패해도 같은 문구로 답한다(어떤 ID가 있는지 알 수 없게).
// 필요한 Cloudflare 환경 변수: SUPABASE_SECRET_KEY(Supabase 'secret API key', sb_secret_…).
// Supabase Authentication → Rate Limits 에서 'Sb-Forwarded-For' 사용을 켜야 로그인 횟수 제한이 사용자마다 따로 걸린다.
const SUPABASE_URL = 'https://rqoghflmyxpoqrhydgce.supabase.co';
import {normHandle, handleError} from '../../../src/handle.js';

const FAIL = {error:'ID 또는 비밀번호가 맞지 않아요.'};
const out = (status, body) => new Response(JSON.stringify(body), {status, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'}});

export async function onRequestPost({request, env}) {
  const key = env.SUPABASE_SECRET_KEY;
  if (!key) return out(503, {error:'지금은 ID로 로그인할 수 없어요. 이메일로 로그인해 주세요.'});
  let body; try { body = await request.json(); } catch { return out(400, FAIL); }
  const id = normHandle(body && body.id), password = String((body && body.password) || '');
  if (handleError(id) || !password || password.length > 200) return out(400, FAIL);
  /* 새 비밀 키(sb_secret_)는 JWT가 아니라서 Authorization: Bearer 로 보내면 'Invalid JWT'로 거절된다. apikey 헤더에만 싣는다 */
  const H = {apikey:key, 'Content-Type':'application/json'};
  try {
    /* 서버 설정 문제(키가 틀림·SQL 미실행 등)는 ID가 있든 없든 똑같이 일어나므로 단계와 응답 번호를 알려 줘도 어떤 ID가 있는지는 드러나지 않는다 */
    const cfg = async (step, r) => { let why = ''; try { const t = await r.text(); why = (t.match(/"(?:message|msg|error_description|error|code)"\s*:\s*"([^"]{0,80})/) || [])[1] || ''; } catch { /* 없음 */ }
      return out(503, {error:`ID 로그인 서버 설정을 확인해 주세요. (단계 ${step} · ${r.status}${why ? ' · ' + why : ''})`, step, status:r.status}); };
    const r1 = await fetch(SUPABASE_URL + '/rest/v1/rpc/user_for_handle', {method:'POST', headers:H, body:JSON.stringify({h:id})});
    if (!r1.ok) return cfg(1, r1);
    const uid = await r1.json();
    if (!uid) return out(400, FAIL);
    const r2 = await fetch(SUPABASE_URL + '/auth/v1/admin/users/' + encodeURIComponent(uid), {headers:H});
    if (!r2.ok) return cfg(2, r2);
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
      return out(503, {error:`ID 로그인 서버 설정을 확인해 주세요. (단계 3 · ${r3.status}${c ? ' · ' + c.slice(0, 60) : ''})`, step:3, status:r3.status});
    }
    return out(200, j);
  } catch { return out(502, {error:'로그인하지 못했어요. 잠시 뒤에 다시 해 주세요.'}); }
}
