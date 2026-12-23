import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloud, loadState, createSync, applyPrefs, pickPrefs, hasContent, SESSION_KEY, META_KEY, findRestorable} from '../src/cloud.js';
import {authView} from '../src/auth-screen.js';
import {emptySnapshot} from '../src/storage.js';

const KEY = 'quest:foundation:empty:v2';
const memLS = () => { const m = new Map(); return {getItem:k => m.has(k) ? m.get(k) : null, setItem:(k, v) => m.set(k, String(v)), removeItem:k => m.delete(k), m}; };
const snap = (nick, extra = {}) => ({...emptySnapshot(), at:1, profiles:nick ? {me:{uid:'me', nick}} : {}, ...extra});

// Supabase 흉내: 이메일 계정, 토큰, user_state 한 줄. 요청 기록을 남긴다.
function fakeSupabase({confirm = true} = {}){
  const users = new Map(), rows = new Map(), log = []; let tick = 0, offline = false;
  const res = (status, body) => ({ok:status < 400, status, text:async () => body === undefined ? '' : JSON.stringify(body), json:async () => body});
  const tokenFor = id => ({access_token:'at-' + id + '-' + (++tick), refresh_token:'rt-' + id, expires_in:3600, user:{id, email:users.get(id).email}});
  const who = h => { const t = (h.Authorization || '').replace('Bearer ', ''); const m = /^at-(\w+)-/.exec(t); return m ? m[1] : null; };
  async function fetch(url, {method = 'GET', headers = {}, body} = {}){
    if (offline) throw new TypeError('Failed to fetch');
    const u = new URL(url), p = u.pathname, data = body ? JSON.parse(body) : null; log.push({method, path:p + u.search, headers, data});
    assert.equal(headers.apikey, 'pk', 'publishable key on every call');
    if (p === '/auth/v1/signup'){ if ([...users.values()].some(x => x.email === data.email)) return res(422, {error_code:'user_already_exists'});
      const id = 'u' + (users.size + 1); users.set(id, {email:data.email, pw:data.password, ok:!confirm}); return res(200, confirm ? {id, email:data.email} : tokenFor(id)); }
    if (p === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password'){ const e = [...users].find(([, x]) => x.email === data.email && x.pw === data.password);
      if (!e) return res(400, {error_code:'invalid_credentials'}); if (!e[1].ok) return res(400, {error_code:'email_not_confirmed'}); return res(200, tokenFor(e[0])); }
    if (p === '/auth/v1/token') { const id = String(data.refresh_token).replace('rt-', ''); return users.has(id) ? res(200, tokenFor(id)) : res(400, {error_code:'refresh_token_not_found'}); }
    if (p === '/auth/v1/user' && method === 'GET'){ const id = who(headers); return id ? res(200, {id, email:users.get(id).email}) : res(401, {}); }
    if (p === '/auth/v1/user' && method === 'PUT'){ const id = who(headers); users.get(id).pw = data.password; return res(200, {id}); }
    if (p === '/auth/v1/logout') return res(204);
    if (p === '/auth/v1/recover' || p === '/auth/v1/resend') return res(200, {});
    if (p === '/rest/v1/user_state' && method === 'GET'){ const id = who(headers); assert.equal(u.searchParams.get('user_id'), 'eq.' + id, 'RLS-style own row'); const r = rows.get(id); return res(200, r ? [r] : []); }
    if (p === '/rest/v1/user_state' && method === 'POST'){ const id = who(headers); assert.equal(data.user_id, id); assert.match(headers.Prefer, /resolution=merge-duplicates/); const r = {data:data.data, updated_at:'t' + (++tick)}; rows.set(id, r); return res(201, [{updated_at:r.updated_at}]); }
    if (p === '/rest/v1/user_state' && method === 'PATCH'){ const id = who(headers); assert.equal(u.searchParams.get('user_id'), 'eq.' + id); const r = rows.get(id);
      if (!r || u.searchParams.get('updated_at') !== 'eq.' + r.updated_at) return res(200, []); r.data = data.data; r.updated_at = 't' + (++tick); return res(200, [{updated_at:r.updated_at}]); }
    if (p === '/rest/v1/rpc/delete_my_account'){ const id = who(headers); users.delete(id); rows.delete(id); return res(204); }
    return res(404, {});
  }
  return {fetch, users, rows, log, confirmAll:() => { for (const u of users.values()) u.ok = true; }, setOffline:v => { offline = v; }};
}
const make = (sb, ls = memLS(), extra = {}) => ({ls, cloud:createCloud({fetch:sb.fetch, ls, url:'https://x.supabase.co', key:'pk', site:'https://myquestline.pages.dev/', ...extra})});

test('cloud auth: sign-up needs email confirmation, sign-in stores the session, error codes become Korean messages', async () => {
  const sb = fakeSupabase(), {cloud, ls} = make(sb);
  assert.deepEqual(await cloud.signUp('a@b.co', 'password1'), {confirm:true});
  assert.match(sb.log[0].path, /redirect_to=https%3A%2F%2Fmyquestline\.pages\.dev%2F/);
  await assert.rejects(cloud.signIn('a@b.co', 'password1'), /이메일 인증/);
  sb.confirmAll();
  await assert.rejects(cloud.signIn('a@b.co', 'wrong'), /이메일 또는 비밀번호/);
  await assert.rejects(cloud.signUp('a@b.co', 'password1'), /이미 가입된/);
  const user = await cloud.signIn('a@b.co', 'password1');
  assert.equal(user.email, 'a@b.co'); assert.ok(JSON.parse(ls.getItem(SESSION_KEY)).refresh_token);
  assert.equal(make(sb, ls).cloud.user().id, user.id, 'session survives reload');
  sb.setOffline(true); await assert.rejects(cloud.pull(), e => e.code === 'network' && /인터넷/.test(e.message)); sb.setOffline(false);
  await cloud.signOut(); assert.equal(cloud.user(), null); assert.equal(ls.getItem(SESSION_KEY), null);
});

test('cloud auth: expired access token is refreshed before data calls; invalid refresh logs out', async () => {
  let now = 1_000_000_000_000; const sb = fakeSupabase({confirm:false}), {cloud, ls} = make(sb, memLS(), {now:() => now});
  await cloud.signUp('a@b.co', 'password1'); const first = JSON.parse(ls.getItem(SESSION_KEY)).access_token;
  now += 3600 * 1000; await cloud.pull();
  assert.notEqual(JSON.parse(ls.getItem(SESSION_KEY)).access_token, first, 'refreshed');
  sb.users.clear(); now += 3600 * 1000;
  await assert.rejects(cloud.pull()); assert.equal(cloud.user(), null);
});

test('cloud auth: mail links (#access_token / #error) are parsed and adopted; recovery sets a new password', async () => {
  const sb = fakeSupabase({confirm:false}), {cloud} = make(sb);
  await cloud.signUp('a@b.co', 'password1'); await cloud.signOut();
  assert.equal(cloud.handleRedirect(''), null);
  assert.match(cloud.handleRedirect('#error=access_denied&error_code=otp_expired').error, /만료/);
  const h = cloud.handleRedirect('#access_token=at-u1-9&refresh_token=rt-u1&expires_in=3600&type=recovery');
  assert.equal(await cloud.adopt(h.pending), 'recovery'); assert.equal(cloud.user().email, 'a@b.co');
  await cloud.updatePassword('newpassword'); await cloud.signOut();
  await cloud.signIn('a@b.co', 'newpassword');
  await assert.rejects(cloud.adopt({access:'bogus', refresh:'x', type:'signup'}), /만료/);
});

test('loadState: records come from the server only; old device copies are cleaned up (unsent same-account changes are pushed first)', async () => {
  const sb = fakeSupabase({confirm:false}), {cloud, ls} = make(sb);
  await cloud.signUp('a@b.co', 'password1'); const uid = cloud.user().id;
  let r = await loadState({cloud, ls, key:KEY, backup:() => assert.fail()});
  assert.equal(r.text, null); assert.equal(r.prefs, null);
  sb.rows.set(uid, {data:{...snap('서버'), prefs:{theme:'dark'}}, updated_at:'s1'});
  r = await loadState({cloud, ls, key:KEY, backup:() => assert.fail()});
  assert.equal(JSON.parse(r.text).profiles.me.nick, '서버'); assert.deepEqual(r.prefs, {theme:'dark'}); assert.equal(r.at, 's1');
  // 이전 버전의 같은 계정 사본 + 못 올린 변경 → 올리고(서버 설정 유지) 사본 삭제
  ls.setItem(KEY, JSON.stringify(snap('오프라인 수정'))); cloud.setMeta({uid, syncedAt:'s1', dirty:true});
  r = await loadState({cloud, ls, key:KEY});
  assert.equal(sb.rows.get(uid).data.profiles.me.nick, '오프라인 수정'); assert.deepEqual(sb.rows.get(uid).data.prefs, {theme:'dark'});
  assert.equal(JSON.parse(r.text).profiles.me.nick, '오프라인 수정'); assert.equal(ls.getItem(KEY), null); assert.equal(cloud.meta(), null);
  // 다른 계정의 사본 → 그냥 지움
  ls.setItem(KEY, JSON.stringify(snap('남의 기록'))); cloud.setMeta({uid:'someone', dirty:true});
  r = await loadState({cloud, ls, key:KEY, backup:() => assert.fail()}); assert.equal(JSON.parse(r.text).profiles.me.nick, '오프라인 수정'); assert.equal(ls.getItem(KEY), null);
  // 로그인 전 기록 + 서버 기록 → 서버 기록 사용, 기기 사본은 백업 파일로
  ls.setItem(KEY, JSON.stringify(snap('로그인 전'))); const backups = [];
  r = await loadState({cloud, ls, key:KEY, backup:(l, x) => backups.push([l, x.profiles.me.nick])});
  assert.deepEqual(backups, [['이 기기', '로그인 전']]); assert.match(r.notice, /백업 파일/); assert.equal(JSON.parse(r.text).profiles.me.nick, '오프라인 수정');
  // 로그인 전 기록 + 빈 서버 → 올림
  const other = make(sb); await other.cloud.signUp('c@b.co', 'password1');
  other.ls.setItem(KEY, JSON.stringify(snap('첫 기기'))); other.ls.setItem(KEY + ':preferences', JSON.stringify({theme:'light', tab:'x'}));
  r = await loadState({cloud:other.cloud, ls:other.ls, key:KEY});
  assert.equal(sb.rows.get(other.cloud.user().id).data.profiles.me.nick, '첫 기기'); assert.deepEqual(sb.rows.get(other.cloud.user().id).data.prefs, {theme:'light'});
  // 설정만 저장된 계정(캐릭터 전) → 빈 기록으로 시작
  sb.rows.set(uid, {data:{prefs:{theme:'dark'}}, updated_at:'s9'});
  r = await loadState({cloud, ls, key:KEY}); assert.equal(r.text, null); assert.deepEqual(r.prefs, {theme:'dark'});
  assert.equal(hasContent(null), false); assert.equal(hasContent(emptySnapshot()), false); assert.equal(hasContent(snap('a')), true);
});

test('sync driver: records live only in memory and upload debounced; theme/menu order upload with them; other prefs stay on the device', async () => {
  const sb = fakeSupabase({confirm:false}), {cloud, ls} = make(sb);
  await cloud.signUp('a@b.co', 'password1'); const uid = cloud.user().id, PK = KEY + ':preferences';
  let fire = null; const states = [];
  const sync = createSync({cloud, ls, key:KEY, initial:JSON.stringify(snap('0')), at:'s0', setTimer:fn => { fire = fn; return 1; }, clearTimer:() => {}, onState:s => states.push(s)});
  assert.equal(JSON.parse(sync.driver.getItem(KEY)).profiles.me.nick, '0'); assert.equal(sync.at(), 's0');
  sync.driver.setItem(PK, JSON.stringify({tab:'home'})); assert.equal(sync.pending(), false, 'device-only pref');
  sync.driver.setItem(KEY, JSON.stringify(snap('1'))); sync.driver.setItem(KEY, JSON.stringify(snap('2')));
  assert.equal(ls.getItem(KEY), null, 'never written to the device');
  assert.equal(sync.pending(), true); assert.equal(sb.rows.size, 0, 'nothing sent before the delay');
  fire(); await sync.flush();
  assert.equal(sb.rows.get(uid).data.profiles.me.nick, '2'); assert.equal(sync.pending(), false); assert.ok(states.includes('saved')); assert.equal(sync.at(), sb.rows.get(uid).updated_at);
  sync.driver.setItem(PK, JSON.stringify({tab:'home', theme:'dark', navOrder:['#plan']})); assert.equal(sync.pending(), true);
  await sync.flush(); assert.deepEqual(sb.rows.get(uid).data.prefs, {theme:'dark', navOrder:['#plan']}); assert.equal(sb.rows.get(uid).data.profiles.me.nick, '2');
  sb.setOffline(true); sync.driver.setItem(KEY, JSON.stringify(snap('3'))); await sync.flush();
  assert.equal(sync.pending(), true); assert.ok(states.includes('offline'));
  sb.setOffline(false); await sync.flush(); assert.equal(sb.rows.get(uid).data.profiles.me.nick, '3'); assert.equal(sync.pending(), false);
  // reset: prefs removed → server prefs cleared too
  sync.driver.removeItem(PK); assert.equal(sync.pending(), true); await sync.flush(); assert.deepEqual(sb.rows.get(uid).data.prefs, {});
  // 계정 설정 적용: 기기 전용 설정은 유지
  ls.setItem(PK, JSON.stringify({tab:'home', theme:'light'})); applyPrefs(ls, PK, {navOrder:['#shop']});
  assert.deepEqual(JSON.parse(ls.getItem(PK)), {tab:'home', navOrder:['#shop']}); assert.deepEqual(pickPrefs('nope'), {});
});

test('account deletion calls the RPC, clears the session and the server row', async () => {
  const sb = fakeSupabase({confirm:false}), {cloud, ls} = make(sb);
  await cloud.signUp('a@b.co', 'password1'); const uid = cloud.user().id; await cloud.push(snap('x'));
  await cloud.deleteAccount();
  assert.equal(cloud.user(), null); assert.equal(sb.rows.has(uid), false); assert.equal(sb.users.has(uid), false); assert.equal(ls.getItem(SESSION_KEY), null);
  assert.ok(sb.log.some(x => x.path === '/rest/v1/rpc/delete_my_account' && x.headers.Authorization));
  assert.ok(!JSON.stringify(sb.log).includes('service_role'));
  assert.equal(META_KEY, 'quest:cloud:meta');
});

test('auth screen: login / sign-up (required consents + terms) / sent views escape user text', () => {
  const login = authView({view:'login', email:'<x>@a.co'});
  assert.match(login, /data-auth-form="login"[\s\S]*id="auth-email"[\s\S]*id="auth-pw"[\s\S]*로그인[\s\S]*비밀번호를 잊으셨나요[\s\S]*이메일로 가입하기/);
  assert.ok(!login.includes('<x>@a.co')); assert.match(login, /&lt;x&gt;@a\.co/);
  const su = authView({view:'signup'});
  assert.match(su, /모두 동의[\s\S]*아래 필수 항목에 모두 동의해야 가입할 수 있어요[\s\S]*만 14세 이상[\s\S]*이용약관에 동의[\s\S]*href="\/terms"[^>]*>보기[\s\S]*개인정보 수집·이용에 동의[\s\S]*href="\/privacy"[^>]*>보기/);
  assert.equal((su.match(/class="auth-req"/g) || []).length, 3);
  for (const v of ['login', 'signup', 'forgot']) assert.match(authView({view:v}), /class="authfoot"><a href="\/terms"[^>]*>이용약관<\/a>[\s\S]*href="\/privacy"[^>]*><b>개인정보 처리방침<\/b>/, `X-05 footer on ${v}`);
  const bad = authView({view:'signup', errs:{'auth-email':'이메일을 입력해 주세요.', 'auth-pw':'비밀번호를 입력해 주세요.', 'auth-age':'필수 항목에 동의해 주세요.'}});
  assert.match(bad, /id="auth-email"[^>]*aria-invalid="true" aria-describedby="auth-email-err"[\s\S]*id="auth-email-err">이메일을 입력해 주세요[\s\S]*id="auth-pw-err">비밀번호를 입력해 주세요[\s\S]*id="auth-age-err">필수 항목에 동의해 주세요/);
  assert.match(authView({view:'sent', email:'a@b.co'}), /인증 메일을 보냈어요[\s\S]*a@b\.co[\s\S]*data-auth="resend"/);
  assert.match(authView({view:'login', error:'<b>오류</b>'}), /role="alert">&lt;b&gt;오류/);
  assert.ok(!authView({view:'login'}).includes('authchoice'));
  assert.match(authView({view:'reset'}), /data-auth-form="reset"[\s\S]*새 비밀번호/);
  assert.match(authView({view:'error', error:'x'}), /data-auth="retry"[\s\S]*data-auth="logout"/);
});

test('two devices: a save never wipes the other device\'s changes (conditional write + merge, no double rewards)', async () => {
  const {mergeSnapshot} = await import('../src/merge.js');
  const sb = fakeSupabase({confirm:false}), A = make(sb), B = make(sb, memLS());
  await A.cloud.signUp('a@b.co', 'password1'); await B.cloud.signIn('a@b.co', 'password1'); const uid = A.cloud.user().id;
  const base = snap('나', {mine:{q1:{id:'q1', kind:'quest', name:'물', done:{'2026-11-25':1}}}, projects:{}});
  let fireA = null, fireB = null;
  const sA = createSync({cloud:A.cloud, ls:A.ls, key:KEY, initial:JSON.stringify(base), at:null, setTimer:fn => { fireA = fn; return 1; }, clearTimer:() => {}});
  sA.driver.setItem(KEY, JSON.stringify(base)); await sA.flush(); const t0 = sb.rows.get(uid).updated_at;
  const adopted = [];
  const sB = createSync({cloud:B.cloud, ls:B.ls, key:KEY, initial:JSON.stringify(base), at:t0, setTimer:fn => { fireB = fn; return 1; }, clearTimer:() => {}, onMerged:m => { adopted.push(m); return JSON.stringify(m); }});
  // A(휴대폰): 미션 추가 + 일퀘 오늘 체크
  sA.driver.setItem(KEY, JSON.stringify({...base, mine:{...base.mine, m1:{id:'m1', kind:'mission', name:'휴대폰 미션'}, q1:{...base.mine.q1, done:{...base.mine.q1.done, '2026-11-26':2}}}}));
  await sA.flush();
  // B(PC, 오래된 화면): 다른 미션 추가 + 닉네임 변경
  sB.driver.setItem(KEY, JSON.stringify({...base, profiles:{me:{uid:'me', nick:'피시'}}, mine:{...base.mine, m2:{id:'m2', kind:'mission', name:'PC 미션'}}}));
  await sB.flush();
  const d = sb.rows.get(uid).data;
  assert.ok(d.mine.m1 && d.mine.m2, '두 기기의 미션이 모두 남는다'); assert.deepEqual(Object.keys(d.mine.q1.done).sort(), ['2026-11-25', '2026-11-26'], 'A의 체크가 지워지지 않는다');
  assert.equal(d.profiles.me.nick, '피시'); assert.equal(adopted.length, 1, '합친 기록을 화면에 넣었다'); assert.equal(sB.pending(), false);
  // A가 다시 저장해도 B의 변경을 지우지 않는다
  sA.driver.setItem(KEY, JSON.stringify({...JSON.parse(sA.driver.getItem(KEY)), mine:{...JSON.parse(sA.driver.getItem(KEY)).mine, m3:{id:'m3', kind:'mission', name:'또'}}}));
  await sA.flush(); const d2 = sb.rows.get(uid).data; assert.ok(d2.mine.m2 && d2.mine.m3 && d2.profiles.me.nick === '피시', 'A의 다음 저장도 합쳐진다');
  // 화면에 못 넣으면(입력 중) 기준을 옮기지 않고 다시 시도 → 다음 저장도 지우지 않는다
  let block = true; const sC = createSync({cloud:B.cloud, ls:B.ls, key:KEY, initial:JSON.stringify(base), at:t0, setTimer:() => 1, clearTimer:() => {}, onMerged:m => block ? null : JSON.stringify(m)});
  sC.driver.setItem(KEY, JSON.stringify({...base, mine:{...base.mine, m4:{id:'m4', kind:'mission', name:'입력 중'}}})); await sC.flush();
  assert.equal(sC.pending(), true, '다시 합칠 일이 남는다'); assert.ok(sb.rows.get(uid).data.mine.m3 && sb.rows.get(uid).data.mine.m4);
  sC.driver.setItem(KEY, JSON.stringify({...base, mine:{...base.mine, m4:{id:'m4', kind:'mission', name:'입력 중'}, m5:{id:'m5', kind:'mission', name:'더'}}})); block = false; await sC.flush();
  const d3 = sb.rows.get(uid).data; assert.ok(d3.mine.m1 && d3.mine.m2 && d3.mine.m3 && d3.mine.m4 && d3.mine.m5, '아무것도 사라지지 않는다'); assert.equal(sC.pending(), false);
  // 보상 원장: 같은 보상을 양쪽에서 받으면 한 번만, 다른 보상은 둘 다, 번호는 다시 매긴다
  const ev = (seq, source, xp) => ({seq, at:seq, date:'2026-11-26', type:'issue', source, xp, coins:0});
  const eb = {version:1, events:[ev(1, 'a', 2)], claims:{a:{xp:2, coins:0, active:true}}};
  const el = {version:1, events:[ev(1, 'a', 2), ev(2, 'x', 4), ev(3, 'same', 6)], claims:{a:eb.claims.a, x:{xp:4, coins:0, active:true}, same:{xp:6, coins:0, active:true, at:1}}};
  const er = {version:1, events:[ev(1, 'a', 2), ev(2, 'same', 6), ev(3, 'y', 8)], claims:{a:eb.claims.a, same:{xp:6, coins:0, active:true, at:2}, y:{xp:8, coins:0, active:true}}};
  const m = mergeSnapshot({economy:eb}, {economy:el}, {economy:er}).economy;
  assert.deepEqual(m.events.map(e => [e.seq, e.source]), [[1, 'a'], [2, 'same'], [3, 'y'], [4, 'x']]); assert.equal(m.claims.same.at, 2); assert.ok(m.claims.x && m.claims.y);
});

test('two tabs: a token refreshed in one tab is reused by the other (rotated refresh token never logs both out)', async () => {
  const sb = fakeSupabase({confirm:false}), ls = memLS(); let t = 1e12; const now = () => t;
  const used = new Set(); const fetch = async (url, o = {}) => { const u = new URL(url);
    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token'){ const rt = JSON.parse(o.body).refresh_token; if (used.has(rt)) return {ok:false, status:400, text:async () => JSON.stringify({error_code:'refresh_token_already_used'})}; used.add(rt); }
    return sb.fetch(url, o); };
  const A = createCloud({fetch, ls, url:'https://x.supabase.co', key:'pk', now});
  await A.signUp('a@b.co', 'password1');
  const B = createCloud({fetch, ls, url:'https://x.supabase.co', key:'pk', now});
  assert.equal(B.user().id, A.user().id);
  t += 7200e3; // 둘 다 만료
  await A.pull(); // A가 먼저 갱신(갱신 토큰이 바뀜)
  await B.pull(); // B는 옛 갱신 토큰을 들고 있다
  assert.ok(B.user(), 'B는 A가 받은 새 세션을 쓴다'); assert.ok(A.user()); assert.ok(ls.getItem(SESSION_KEY), '저장된 로그인이 지워지지 않는다');
  // 진짜로 무효가 되면 그때 로그아웃
  used.add(JSON.parse(ls.getItem(SESSION_KEY)).refresh_token); t += 7200e3;
  await assert.rejects(B.pull()); assert.equal(B.user(), null);
});

test('login lost mid-session: unsaved records are kept on this device and merged in after logging back in (other device changes kept)', async () => {
  const sb = fakeSupabase({confirm:false}), {cloud, ls} = make(sb), states = [];
  await cloud.signUp('a@b.co', 'password1'); const uid = cloud.user().id;
  const base = snap('나', {mine:{m0:{id:'m0', kind:'mission', name:'처음'}}});
  const s0 = createSync({cloud, ls, key:KEY, initial:null, at:null, setTimer:() => 1, clearTimer:() => {}});
  s0.driver.setItem(KEY, JSON.stringify(base)); await s0.flush(); const t0 = sb.rows.get(uid).updated_at;
  const sync = createSync({cloud, ls, key:KEY, initial:JSON.stringify(base), at:t0, setTimer:() => 1, clearTimer:() => {}, onState:s => states.push(s)});
  ls.removeItem(SESSION_KEY); await cloud.signOut(); // 로그인이 풀렸다
  sync.driver.setItem(KEY, JSON.stringify({...base, mine:{...base.mine, m1:{id:'m1', kind:'mission', name:'풀린 뒤 쓴 미션'}}}));
  await sync.flush(); await sync.flush(); // '다시 시도'
  assert.equal(states.at(-1), 'auth', '저장 안 됨이 아니라 로그인이 풀렸다고 알린다'); assert.equal(sync.pending(), true);
  assert.ok(JSON.parse(ls.getItem(KEY)).mine.m1, '이 기기에 보관'); assert.deepEqual(JSON.parse(ls.getItem(META_KEY)), {uid, dirty:true, at:t0});
  // 그사이 다른 기기가 저장
  sb.rows.get(uid).data = {...base, mine:{...base.mine, m2:{id:'m2', kind:'mission', name:'다른 기기'}}, prefs:{}}; sb.rows.get(uid).updated_at = 't999';
  // 새로고침 → 다시 로그인 → 불러오기
  const again = createCloud({fetch:sb.fetch, ls, url:'https://x.supabase.co', key:'pk'}); await again.signIn('a@b.co', 'password1');
  const st = await loadState({cloud:again, ls, key:KEY});
  const mine = JSON.parse(st.text).mine; assert.ok(mine.m0 && mine.m1 && mine.m2, '보관한 기록과 다른 기기 기록이 모두 남는다');
  assert.ok(sb.rows.get(uid).data.mine.m1, '서버에도 올라갔다'); assert.equal(ls.getItem(KEY), null, '보관본은 정리');
});

test('broken server record: opening says it is broken (not a network error) and offers the newest readable saved version', async () => {
  const ls = new Map(), store = {getItem:k => ls.get(k) ?? null, setItem:(k, v) => ls.set(k, v), removeItem:k => ls.delete(k)};
  const bad = {...emptySnapshot(), projects:{x:'not an object'}};
  const cloud = {user:() => ({id:'u1'}), meta:() => null, setMeta:() => {}, pull:async () => ({data:bad, updated_at:'t1'})};
  await assert.rejects(loadState({cloud, ls:store, key:'k'}), e => e.code === 'corrupt');
  const good = emptySnapshot(), photoBad = {...emptySnapshot(), media:{a:'javascript:x'}};
  const vs = {3:bad, 2:photoBad, 1:good};
  const c2 = {versions:async () => [{id:3, saved_at:'2026-11-26T03:00:00Z'}, {id:2, saved_at:'2026-11-26T02:00:00Z'}, {id:1, saved_at:'2026-11-25T02:00:00Z'}], version:async id => vs[id]};
  assert.deepEqual(await findRestorable(c2), {id:2, at:'2026-11-26T02:00:00Z', keepMedia:false}, 'only the photos are broken → restore without photo data');
  vs[2] = bad; assert.equal((await findRestorable(c2)).id, 1);
  assert.equal(await findRestorable({versions:async () => [], version:async () => null}), null);
  assert.match(authView({view:'error', error:'x', restore:true}), /data-auth="restore"[\s\S]*data-auth="retry"/);
  assert.doesNotMatch(authView({view:'error', error:'x'}), /data-auth="restore"/);
  assert.match(authView({view:'restore', when:'11월 26일 11:00'}), /11월 26일 11:00[\s\S]*data-auth="restore-ok"/);
});

test('returning to the app: changes from another device are merged in without a reload; while typing they wait, and nothing typed is lost', async () => {
  const sb = fakeSupabase({confirm:false}), A = make(sb), B = make(sb, memLS());
  await A.cloud.signUp('a@b.co', 'password1'); await B.cloud.signIn('a@b.co', 'password1'); const uid = A.cloud.user().id;
  const base = snap('나', {mine:{q1:{id:'q1', kind:'quest', name:'물'}}});
  const sA = createSync({cloud:A.cloud, ls:A.ls, key:KEY, initial:JSON.stringify(base), at:null, setTimer:() => 1, clearTimer:() => {}});
  sA.driver.setItem(KEY, JSON.stringify(base)); await sA.flush(); const t0 = sb.rows.get(uid).updated_at;
  let typing = true, timer = null; const shown = [];
  const sB = createSync({cloud:B.cloud, ls:B.ls, key:KEY, initial:JSON.stringify(base), at:t0, setTimer:fn => { timer = fn; return 1; }, clearTimer:() => {}, onMerged:m => { if (typing) return null; shown.push(m); return JSON.stringify(m); }});
  assert.equal(await sB.refresh(), 'same', 'nothing new');
  sA.driver.setItem(KEY, JSON.stringify({...base, mine:{...base.mine, m1:{id:'m1', kind:'mission', name:'휴대폰에서'}}})); await sA.flush();
  assert.equal(await sB.refresh(), 'later', 'typing: wait'); assert.equal(shown.length, 0); assert.ok(timer, 'tries again soon');
  typing = false; assert.equal(await sB.refresh(), 'merged'); assert.ok(JSON.parse(sB.driver.getItem(KEY)).mine.m1, 'phone mission now on PC'); assert.equal(sB.at(), sb.rows.get(uid).updated_at);
  // B가 저장할 게 있으면 저장하면서 합친다(받아 둔 옛 기록으로 되돌리지 않는다)
  sA.driver.setItem(KEY, JSON.stringify({...JSON.parse(sA.driver.getItem(KEY)), mine:{...JSON.parse(sA.driver.getItem(KEY)).mine, m2:{id:'m2', kind:'mission', name:'또'}}})); await sA.flush();
  typing = true; assert.equal(await sB.refresh(), 'later');
  sB.driver.setItem(KEY, JSON.stringify({...JSON.parse(sB.driver.getItem(KEY)), mine:{...JSON.parse(sB.driver.getItem(KEY)).mine, d1:{id:'d1', kind:'diary', text:'일기'}}}));
  typing = false; await sB.refresh(); await sB.refresh();
  const d = sb.rows.get(uid).data; assert.ok(d.mine.m1 && d.mine.m2 && d.mine.d1, '일기와 다른 기기 변경 모두 남는다');
});
