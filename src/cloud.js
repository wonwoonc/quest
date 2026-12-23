/* Supabase 연결(이메일 로그인 + 계정별 기록 저장). Cloudflare 배포판(cloud-entry.js)에서만 쓴다.
 * 의존성 없이 fetch로 Supabase Auth(GoTrue)와 REST(PostgREST)를 직접 부른다.
 * 기록은 계정당 한 줄(user_state.data = 앱 스냅샷 전체)로 저장하고, 기기의 localStorage는 그 사본(캐시)이다.
 * 공개용 키(publishable)만 들어간다. 비밀 키는 절대 여기에 넣지 않는다. 데이터 보호는 서버의 행 단위 보안(RLS)이 맡는다. */
import {mergeSnapshot} from './merge.js';
import {validateSnapshot} from './storage.js';

export const CLOUD_URL = 'https://rqoghflmyxpoqrhydgce.supabase.co';
export const CLOUD_KEY = 'sb_publishable_h7gy3dkAhaZVUWKQ0ZV56w_WBS5vaKY';
export const SESSION_KEY = 'quest:cloud:session';
export const META_KEY = 'quest:cloud:meta';

const MESSAGES = {
  invalid_credentials:'이메일 또는 비밀번호가 맞지 않아요.',
  email_not_confirmed:'아직 이메일 인증을 하지 않았어요. 받은 메일의 링크를 눌러 주세요.',
  user_already_exists:'이미 가입된 이메일이에요. 로그인해 주세요.',
  email_exists:'이미 가입된 이메일이에요. 로그인해 주세요.',
  weak_password:'비밀번호가 너무 쉬워요. 8자 이상으로 더 길게 정해 주세요.',
  same_password:'지금 쓰는 비밀번호와 달라야 해요.',
  email_address_invalid:'이메일 주소를 다시 확인해 주세요.',
  validation_failed:'입력한 내용을 다시 확인해 주세요.',
  over_email_send_rate_limit:'메일을 너무 자주 보냈어요. 잠시 후 다시 시도해 주세요.',
  over_request_rate_limit:'요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
  signup_disabled:'지금은 새로 가입할 수 없어요.',
  otp_expired:'링크가 만료됐어요. 메일을 다시 받아 주세요.',
  refresh_token_not_found:'로그인이 만료됐어요. 다시 로그인해 주세요.',
  session_not_found:'로그인이 만료됐어요. 다시 로그인해 주세요.',
  network:'서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.'
};
const fail = (code, fallback) => Object.assign(new Error(MESSAGES[code] || fallback || '잠시 후 다시 시도해 주세요.'), {code});

export function createCloud({fetch, ls, url = CLOUD_URL, key = CLOUD_KEY, site = '', now = Date.now}) {
  const read = k => { try { const v = ls.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } };
  const write = (k, v) => { if (v == null) ls.removeItem(k); else ls.setItem(k, JSON.stringify(v)); };
  let session = read(SESSION_KEY);
  if (!session || typeof session.access_token !== 'string' || !session.user || typeof session.user.id !== 'string') session = null;
  const keep = s => { session = s; write(SESSION_KEY, s); };
  const fromToken = (data, user = data.user) => ({access_token:data.access_token, refresh_token:data.refresh_token,
    expires_at:Number(data.expires_at) || Math.floor(now() / 1000) + (Number(data.expires_in) || 3600), user:{id:user.id, email:user.email || ''}});
  const redirect = site ? '?redirect_to=' + encodeURIComponent(site) : '';

  async function call(path, {method = 'GET', body, auth = false, prefer, raw = false, type = 'application/json', upsert = false, keepalive = false, retried = false} = {}) {
    const headers = {apikey:key};
    if (body !== undefined) headers['Content-Type'] = raw ? type : 'application/json';
    if (upsert) headers['x-upsert'] = 'true';
    if (prefer) headers.Prefer = prefer;
    if (auth){ await fresh(); if (!session) throw fail('session_not_found'); headers.Authorization = 'Bearer ' + session.access_token; }
    const sent = auth ? session.access_token : null;
    let res;
    try { res = await fetch(url + path, {method, headers, body:body === undefined ? undefined : raw ? body : JSON.stringify(body), ...(keepalive ? {keepalive:true} : {})}); }
    catch { throw fail('network'); }
    const text = await res.text(); let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok){
      const code = (data && (data.error_code || data.code || data.error)) || String(res.status);
      /* 401: 다른 창이 토큰을 바꿨거나 만료됐다. 한 번 새로 받아 다시 보내고, 그래도 안 되면 그때 로그아웃 */
      if (res.status === 401 && auth && !retried){ adopt(); if (session && session.access_token === sent) await fresh(true).catch(() => {}); if (session && session.access_token !== sent) return call(path, {method, body, auth, prefer, raw, type, upsert, keepalive, retried:true}); }
      if (res.status === 401 && auth) drop(sent);
      throw fail(code, data && (data.msg || data.message || data.error_description) ? '요청을 처리하지 못했어요. (' + String(data.msg || data.message || data.error_description).slice(0, 80) + ')' : undefined);
    }
    return data;
  }
  /* 같은 브라우저의 다른 창이 먼저 토큰을 새로 받았으면 그걸 쓴다(갱신 토큰은 한 번 쓰면 바뀌어서, 옛 토큰으로 갱신하면 실패한다) */
  const valid = s => s && typeof s.access_token === 'string' && s.user && typeof s.user.id === 'string';
  function adopt(){ const s = read(SESSION_KEY); if (valid(s) && (!session || s.user.id === session.user.id) && s.access_token !== (session && session.access_token)) session = s; }
  /* 로그아웃은 내가 가진 세션이 아직 저장돼 있을 때만 지운다(다른 창이 새로 받은 세션까지 지우지 않게) */
  function drop(token){ const s = read(SESSION_KEY); if (!s || !valid(s) || s.access_token === token || (session && s.access_token === session.access_token)) keep(null); else session = s; }
  // 만료 1분 전이면 미리 갱신(한 번에 하나만). 갱신 토큰이 무효면, 다른 창이 받은 새 세션이 없을 때만 로그아웃.
  let refreshing = null;
  async function fresh(force = false){
    adopt();
    if (!session || (!force && session.expires_at * 1000 - now() > 60000)) return;
    if (refreshing) return refreshing;
    const used = session.refresh_token, had = session.access_token;
    refreshing = (async () => {
      try { keep(fromToken(await call('/auth/v1/token?grant_type=refresh_token', {method:'POST', body:{refresh_token:used}}))); }
      catch (e) { if (e.code === 'network') throw e; adopt(); if (session && session.refresh_token !== used) return; drop(had); throw e; }
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  return {
    user:() => { if (!session){ const s = read(SESSION_KEY); if (valid(s)) session = s; } return session ? session.user : null; }, /* 다른 창에서 다시 로그인했으면 이어서 쓴다 */
    async signUp(email, password){
      const data = await call('/auth/v1/signup' + redirect, {method:'POST', body:{email, password}});
      if (data && data.access_token){ keep(fromToken(data)); return {confirm:false}; }
      return {confirm:true};
    },
    async signIn(email, password){
      /* '@'가 없으면 ID 로그인: 우리 서버가 ID로 계정을 찾아 대신 로그인한다(이메일은 밖으로 나오지 않는다) */
      if (!String(email).includes('@')){
        let res; try { res = await fetch((site ? new URL(site).origin : '') + '/api/auth/id-login', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id:email, password})}); } catch { throw fail('network'); }
        const data = await res.json().catch(() => null);
        if (!res.ok || !data || !data.access_token) throw Object.assign(new Error((data && data.error) || `ID 로그인 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요. (${res.status})`), {code:'id_login'});
        keep(fromToken(data)); return session.user;
      }
      keep(fromToken(await call('/auth/v1/token?grant_type=password', {method:'POST', body:{email, password}}))); return session.user; },
    /* ID(supabase/handles.sql) */
    handle:{
      mine:async () => { const r = await call('/rest/v1/rpc/my_handle', {method:'POST', body:{}, auth:true}); return Array.isArray(r) && r[0] ? r[0] : null; },
      check:h => call('/rest/v1/rpc/handle_check', {method:'POST', body:{h}, auth:!!session}),
      suggest:() => call('/rest/v1/rpc/suggest_handle', {method:'POST', body:{}, auth:true}),
      set:h => call('/rest/v1/rpc/set_handle', {method:'POST', body:{h}, auth:true})
    },
    resend:email => call('/auth/v1/resend' + redirect, {method:'POST', body:{type:'signup', email}}),
    recover:email => call('/auth/v1/recover' + redirect, {method:'POST', body:{email}}),
    async updatePassword(password){ await call('/auth/v1/user', {method:'PUT', body:{password}, auth:true}); },
    async signOut(){ try { if (session) await call('/auth/v1/logout', {method:'POST', auth:true}); } catch { /* 서버 응답과 관계없이 이 기기에서는 로그아웃 */ } keep(null); },
    // 메일 링크(가입 인증·비밀번호 재설정)로 돌아왔을 때 주소의 #access_token=… 을 세션으로 바꾼다.
    handleRedirect(hash){
      const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
      if (p.get('error') || p.get('error_code')) return {error:(MESSAGES[p.get('error_code')] || '링크를 확인하지 못했어요. 다시 시도해 주세요.')};
      const access = p.get('access_token'), refresh = p.get('refresh_token');
      if (!access || !refresh) return null;
      return {pending:{access, refresh, expires_in:p.get('expires_in'), expires_at:p.get('expires_at'), type:p.get('type') || ''}};
    },
    async adopt(pending){
      let res; try { res = await fetch(url + '/auth/v1/user', {headers:{apikey:key, Authorization:'Bearer ' + pending.access}}); } catch { throw fail('network'); }
      if (!res.ok) throw fail('otp_expired');
      const user = await res.json();
      keep(fromToken({access_token:pending.access, refresh_token:pending.refresh, expires_in:pending.expires_in, expires_at:pending.expires_at}, user));
      return pending.type;
    },
    async pull(){
      const rows = await call('/rest/v1/user_state?select=data,updated_at&user_id=eq.' + encodeURIComponent(session.user.id), {auth:true});
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    },
    // keepalive: 창을 닫거나 새로고침하는 순간에도 요청이 끝까지 가게(Q-M07)
    async push(snapshot, {keepalive = false} = {}){
      const rows = await call('/rest/v1/user_state?on_conflict=user_id&select=updated_at', {method:'POST', auth:true, prefer:'resolution=merge-duplicates,return=representation', body:{user_id:session.user.id, data:snapshot}, keepalive});
      return Array.isArray(rows) && rows[0] ? rows[0].updated_at : null;
    },
    /* 서버 기록이 내가 마지막으로 본 것(at)과 같을 때만 덮어쓴다. 그사이 다른 기기가 저장했으면 {conflict:true} */
    async pushIf(snapshot, at, {keepalive = false} = {}){
      const rows = await call('/rest/v1/user_state?user_id=eq.' + encodeURIComponent(session.user.id) + '&updated_at=eq.' + encodeURIComponent(at) + '&select=updated_at', {method:'PATCH', auth:true, prefer:'return=representation', body:{data:snapshot}, keepalive});
      return Array.isArray(rows) && rows[0] ? {at:rows[0].updated_at} : {conflict:true};
    },
    // 커뮤니티 표(supabase/community.sql) 읽기·쓰기. 응답이 없으면 null.
    rest:(path, o = {}) => call(path, {...o, auth:true}),
    // 사진 저장소(비공개 media 버킷): 올리기, 볼 수 있는 사진의 1시간짜리 주소 받기
    upload:(path, bytes, type) => call('/storage/v1/object/media/' + path, {method:'POST', body:bytes, raw:true, type, upsert:true, auth:true}),
    sign:async paths => { const rows = await call('/storage/v1/object/sign/media', {method:'POST', body:{expiresIn:3600, paths}, auth:true});
      return (Array.isArray(rows) ? rows : []).filter(r => r && r.signedURL && !r.error).map(r => ({path:r.path, url:url + '/storage/v1' + (r.signedURL.startsWith('/') ? '' : '/') + r.signedURL})); },
    // 기록 전체 삭제: 내 커뮤니티 기록·공개 프로필·랭킹을 서버에서 지운다(supabase/reset-my-data.sql)
    resetMine:() => call('/rest/v1/rpc/reset_my_data', {method:'POST', body:{}, auth:true}),
    clearVersions:() => call('/rest/v1/rpc/clear_my_versions', {method:'POST', body:{}, auth:true}),
    async deleteAccount(){ await call('/rest/v1/rpc/delete_my_account', {method:'POST', body:{}, auth:true}); keep(null); },
    // 서버에 보관된 이전 버전(supabase/fix-2026-11.sql): 목록, 하나 받기, 되돌리기
    versions:async () => { const r = await call('/rest/v1/rpc/my_state_versions', {method:'POST', body:{}, auth:true}); return Array.isArray(r) ? r : []; },
    version:vid => call('/rest/v1/rpc/my_state_version', {method:'POST', body:{vid}, auth:true}),
    restore:(vid, keepMedia = true) => call('/rest/v1/rpc/restore_my_state', {method:'POST', body:{vid, keep_media:keepMedia}, auth:true}),
    meta:() => read(META_KEY),
    setMeta:m => write(META_KEY, m)
  };
}

/* 기록은 서버에만 둔다. 이 기기에는 로그인 상태와 기기 설정만 남는다.
 * 계정별 설정(화면 모드·메뉴 순서)은 기록과 함께 user_state.data.prefs에 저장한다. */
export const ACCOUNT_PREFS = ['theme', 'navOrder'];
export const hasContent = snap => !!snap && (Object.keys(snap.profiles || {}).length > 0 || Object.keys(snap.mine || {}).length > 0 || Object.keys(snap.projects || {}).length > 0);
const parse = text => { try { return text ? JSON.parse(text) : null; } catch { return null; } };
export const pickPrefs = text => { const p = parse(text), out = {}; if (p && typeof p === 'object' && !Array.isArray(p)) for (const k of ACCOUNT_PREFS) if (Object.hasOwn(p, k)) out[k] = p[k]; return out; };
// 서버의 계정 설정을 이 기기 설정 JSON에 덮어쓴다(기기 전용 설정은 그대로).
export function applyPrefs(ls, prefKey, prefs){
  const p = parse(ls.getItem(prefKey)) || {};
  for (const k of ACCOUNT_PREFS){ if (prefs && Object.hasOwn(prefs, k)) p[k] = prefs[k]; else delete p[k]; }
  ls.setItem(prefKey, JSON.stringify(p));
}

/* 로그인 직후 한 번: 서버 기록을 불러온다.
 * 이전 버전이 이 기기에 남긴 기록 사본은 정리한다. 같은 계정의 못 올린 변경이면 먼저 올리고,
 * 로그인 전부터 쓰던 기록인데 서버에도 기록이 있으면 기기 사본을 백업 파일로 내려받아 둔다. */
export async function loadState({cloud, ls, key, backup = () => {}}) {
  const uid = cloud.user().id, meta = cloud.meta(), local = parse(ls.getItem(key));
  let row = await cloud.pull(), notice = '';
  if (local){
    const mine = meta && meta.uid === uid;
    if ((mine && meta.dirty) || (!meta && !row && hasContent(local))){
      /* 저장 못 한 이 기기 사본: 그사이 서버가 바뀌었으면(다른 기기) 덮지 않고 합친다 */
      const own = validateSnapshot(local), changed = row && row.data && row.data.v && !(meta && meta.at && meta.at === row.updated_at);
      const {prefs:_p, ...remote} = changed ? row.data : {};
      const data = {...(changed ? validateSnapshot(mergeSnapshot(null, own, remote)) : own), prefs:row && row.data ? row.data.prefs : pickPrefs(ls.getItem(key + ':preferences'))};
      row = {data, updated_at:await cloud.push(data)};
    } else if (!meta && row && hasContent(local)){ backup('이 기기', local); notice = '이 기기에 남아 있던 기록은 백업 파일로 내려받았어요'; }
  }
  ls.removeItem(key); cloud.setMeta(null);
  // 기록 없이 설정만 저장된 계정(캐릭터를 만들기 전)은 빈 기록으로 시작한다.
  let text = null;
  if (row && row.data && row.data.v){ try { text = JSON.stringify(validateSnapshot(row.data)); } catch { throw Object.assign(new Error('저장된 기록이 깨져서 열 수 없어요.'), {code:'corrupt'}); } }
  return {text, prefs:row && row.data ? row.data.prefs || null : null, at:row ? row.updated_at : null, notice};
}

/* 기록은 메모리에만 두고, 바뀔 때마다 서버로 올린다(1.5초 모아서). 실패하면 다시 시도할 때까지 '저장 안 됨'으로 남는다.
 * 계정 설정(화면 모드·메뉴 순서)이 바뀌어도 함께 올린다. 다른 설정 키는 이 기기에만 저장한다.
 * 여러 기기·창: 서버 기록이 내가 마지막으로 본 것과 같을 때만 덮어쓴다. 그사이 다른 쪽이 저장했으면 서버 기록을 받아
 * 양쪽 변경을 합친 뒤(merge.js) 올리고, 합친 기록을 화면에 반영한다(onMerged). 화면에 반영하지 못하면(입력 중 등)
 * 기준을 옮기지 않고 잠시 뒤 다시 합친다 — 그래야 다음 저장이 다른 쪽 변경을 지우지 않는다. */
export function createSync({cloud, ls, key, initial = null, at = null, delay = 1500, shape = d => d, onChange = () => {}, onMerged = () => null, setTimer = setTimeout, clearTimer = clearTimeout, onState = () => {}}) {
  const prefKey = key + ':preferences';
  const noPrefs = d => { if (!d || typeof d !== 'object') return d; const {prefs, ...rest} = d; return rest; };
  let later = null, laterTimer = null, mem = initial, last = at, base = noPrefs(shape(parse(initial))) || null, timer = null, running = null, writes = 0, saved = 0, uid = cloud.user() && cloud.user().id, stashed = false;
  /* 저장하지 못한 기록은 이 기기에 보관한다(로그인이 풀렸거나 연결이 끊겼을 때, 창을 닫을 때). 다시 로그인하면 loadState가 서버 기록과 합쳐 올린다 */
  const stash = () => { if (writes === saved || !uid || mem == null) return false;
    try { ls.setItem(key, mem); } catch { try { const d = parse(mem); if (d) { d.media = {}; ls.setItem(key, JSON.stringify(d)); } } catch { return false; } }
    cloud.setMeta({uid, dirty:true, at:last}); stashed = true; return true; };
  const unstash = () => { if (!stashed) return; try { ls.removeItem(key); } catch {} cloud.setMeta(null); stashed = false; };
  let prefsSeen = JSON.stringify(pickPrefs(ls.getItem(prefKey)));
  const schedule = (ms = delay) => { if (timer) clearTimer(timer); timer = setTimer(() => { timer = null; flush(); }, ms); };
  const mark = () => { writes++; onState('dirty'); schedule(); };
  const prefsChanged = () => { const p = JSON.stringify(pickPrefs(ls.getItem(prefKey))); if (p === prefsSeen) return false; prefsSeen = p; return true; };
  async function flush(opt = {}){
    if (timer){ clearTimer(timer); timer = null; }
    while (running) await running;
    if (writes === saved) return;
    if (!cloud.user()){ stash(); onState('auth'); return; }
    uid = cloud.user().id;
    const seen = writes, prefs = pickPrefs(ls.getItem(prefKey)), local = noPrefs(shape(parse(mem))) || {};
    running = (async () => {
      try {
        onState('saving'); let target = local, now = last, merged = false;
        for (let i = 0; ; i++){
          if (i > 4) throw Object.assign(new Error('다른 기기와 동시에 저장하고 있어요. 잠시 뒤 다시 시도해요'), {code:'conflict'});
          if (!now){ now = await cloud.push({...target, prefs}, opt); break; }
          const r = await cloud.pushIf({...target, prefs}, now, opt);
          if (!r.conflict){ now = r.at; break; }
          const row = await cloud.pull();
          if (!row){ now = null; continue; }
          target = mergeSnapshot(base, target, noPrefs(row.data) || {}); now = row.updated_at; merged = true;
        }
        if (merged && JSON.stringify(target) !== JSON.stringify(local)){
          const text = opt.keepalive ? null : onMerged(target);
          if (typeof text !== 'string'){ /* 화면에 못 넣었다: 서버엔 합친 기록이 있다. 기준은 그대로 두고 잠시 뒤 다시 합친다 */
            saved = seen; writes++; onState('dirty'); if (!opt.keepalive) schedule(2000); return; }
          mem = text;
        }
        last = now; base = target; saved = seen; later = null; /* 저장하면서 서버 기록과 합쳤으니 받아 둔 옛 기록은 버린다 */ if (writes === saved) unstash(); onState(writes !== saved ? 'dirty' : 'saved'); if (writes !== saved) schedule();
      }
      catch (e) { stash(); onState(!cloud.user() ? 'auth' : e && e.code === 'network' ? 'offline' : 'error', e); }
      finally { running = null; }
    })();
    return running;
  }
  /* 다른 기기에서 바뀐 기록 받아 오기(새로고침 없이): 서버가 내가 본 것보다 새로우면 합쳐서 화면에 넣는다.
   * 입력 중이라 화면에 못 넣으면 받아 둔 기록으로 잠시 뒤 다시 넣어 본다(쓰던 내용은 그대로). 저장할 게 있으면 저장하면서 합친다 */
  function apply(target, at){
    const local = noPrefs(shape(parse(mem))) || {}, merged = mergeSnapshot(base, local, target);
    if (JSON.stringify(merged) !== JSON.stringify(local)){
      const text = onMerged(merged);
      if (typeof text !== 'string'){ later = {target, at}; if (laterTimer) clearTimer(laterTimer); laterTimer = setTimer(() => { laterTimer = null; refresh(); }, 3000); return 'later'; }
      mem = text;
    }
    later = null; last = at; base = merged; return 'merged';
  }
  async function refresh(){
    while (running) await running;
    if (writes !== saved) return flush().then(() => 'saved');
    if (!cloud.user()) return 'auth';
    running = (async () => {
      try {
        let done = 'same';
        if (later){ done = apply(later.target, later.at); if (done === 'later') return done; }
        const row = await cloud.pull();
        if (!row || !row.data || row.updated_at === last) return done;
        if (writes !== saved) return 'busy';
        return apply(noPrefs(row.data) || {}, row.updated_at);
      } catch { return 'error'; }
      finally { running = null; }
    })();
    return running;
  }
  return {
    refresh,
    driver:{
      getItem:k => k === key ? mem : ls.getItem(k),
      setItem(k, v){ if (k === key){ mem = String(v); mark(); onChange(mem); return; } ls.setItem(k, v); if (k === prefKey && prefsChanged()) mark(); },
      removeItem(k){ if (k === key){ mem = null; mark(); return; } ls.removeItem(k); if (k === prefKey && prefsChanged()) mark(); }
    },
    flush, stash, pending:() => writes !== saved, at:() => last
  };
}

/* 기록이 깨졌을 때: 서버에 보관된 버전을 최근 것부터 열어 보고, 앱이 읽을 수 있는 첫 버전을 고른다.
 * 사진 데이터만 깨졌으면 사진을 비운 채로 되돌린다(올린 스토리 사진은 사진 저장소에 따로 있다). */
export async function findRestorable(cloud){
  for (const v of (await cloud.versions()).slice(0, 12)){
    let d; try { d = await cloud.version(v.id); } catch (e) { if (e && e.code === 'network') throw e; continue; }
    if (!d || typeof d !== 'object') continue;
    try { validateSnapshot(d); return {id:v.id, at:v.saved_at, keepMedia:true}; } catch { /* 다음 */ }
    try { validateSnapshot({...d, media:{}}); return {id:v.id, at:v.saved_at, keepMedia:false}; } catch { /* 더 이전 버전으로 */ }
  }
  return null;
}
