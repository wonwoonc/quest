/* 배포판 진입점(Cloudflare): 로그인 필수. 로그인 → 서버 기록 불러오기 → 앱 시작 → 바뀔 때마다 서버로 저장.
 * 기록은 서버에만 둔다(이 기기에는 메모리에만). 화면 모드·메뉴 순서도 계정에 함께 저장한다. */
import {bootstrap} from './bootstrap.js';
import {NAMESPACES} from './storage.js';
import {createCloud, loadState, createSync, applyPrefs, findRestorable} from './cloud.js';
import {createCommunity, mergeView, ownOnly} from './community.js';
import {mountAuth} from './auth-screen.js';
import {createRanking} from './ranking.js';
import {createTelemetry} from './telemetry.js';
import {createPushPlan} from './push.js';
import {installStatusBar} from './statusbar.js';

try { installStatusBar(window); } catch {}
const host = window, ls = host.localStorage, KEY = NAMESPACES.empty, PREF_KEY = KEY + ':preferences';
const site = host.location.origin + host.location.pathname;
const cloud = createCloud({fetch:host.fetch.bind(host), ls, site});
const root = host.document.querySelector('#app');
let push = null, auth = null, sync = null, app = null, comm = null, leaving = false, telemetry = null, entryEvent = '', found = null;

function download(label, snapshot){
  try {
    const blob = new host.Blob([JSON.stringify(snapshot, null, 2)], {type:'application/json'});
    const a = host.document.createElement('a'), d = new Date();
    a.href = host.URL.createObjectURL(blob); a.download = `퀘스트-${label}-기록-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
    host.document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => host.URL.revokeObjectURL(a.href), 4000);
  } catch { /* 내려받기를 막는 환경: 기록 선택은 그대로 진행 */ }
}
const actions = {
  signIn:async (email, pw) => { await cloud.signIn(email, pw); entryEvent = 'login_completed'; await enter(); },
  signUp:async (email, pw) => { const r = await cloud.signUp(email, pw); if (!r.confirm){ entryEvent = 'signup_completed'; await enter(); } return r; },
  resend:email => cloud.resend(email),
  recover:email => cloud.recover(email),
  updatePassword:async pw => { await cloud.updatePassword(pw); await enter('비밀번호를 바꿨어요'); },
  retry:() => enter(),
  async findRestore(){
    auth.set({view:'loading', info:'이전 기록을 찾고 있어요.', error:''});
    try { found = await findRestorable(cloud); }
    catch (e) { return auth.set({view:'error', error:e.message || '이전 기록을 불러오지 못했어요.', restore:true, busy:false}); }
    if (!found) return auth.set({view:'error', error:'되돌릴 수 있는 이전 기록이 없어요. 백업 파일이 있으면 앱의 설정에서 불러올 수 있어요.', restore:false, busy:false});
    const d = new Date(found.at), p = n => String(n).padStart(2, '0');
    auth.set({view:'restore', when:`${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`, busy:false, error:''});
  },
  async restore(){ if (!found) return; await cloud.restore(found.id, found.keepMedia); found = null; await enter('이전 기록으로 되돌렸어요'); },
  logout:async () => { await cloud.signOut(); showAuth({view:'login'}); }
};
function showAuth(initial){ if (auth) auth.unmount(); auth = mountAuth({root, body:host.document.body, actions, initial}); }

async function enter(notice){
  if (!auth) showAuth({view:'loading'}); else auth.set({view:'loading', info:'', error:''});
  let st, view = null;
  comm = createCommunity({rest:cloud.rest, sign:cloud.sign, upload:cloud.upload, me:() => cloud.user().id, onState:s => { if (s === 'photo-failed'){ if (app) app.notify('사진을 올리지 못했어요. 글은 사진 없이 올렸어요. JPG나 PNG로 다시 골라 주세요.'); return; } if (s === 'photo-ok'){ if (app) app.notify('사진을 올렸어요'); return; } bar('comm', s); }});
  try { [st, view] = await Promise.all([loadState({cloud, ls, key:KEY, backup:download}), comm.fetchView().catch(() => null)]); } // 커뮤니티를 못 불러와도 앱은 시작한다
  catch (e) {
    if (!cloud.user()) return showAuth({view:'login', error:e.message});
    if (e && e.code === 'corrupt') return auth.set({view:'error', error:e.message, restore:true, busy:false}); // 깨진 기록: 서버에 보관된 이전 버전으로 되돌릴 수 있다
    return auth.set({view:'error', error:e.message, restore:false, busy:false}); // 기록이 서버에만 있으니 연결돼야 시작할 수 있다
  }
  if (st.prefs) applyPrefs(ls, PREF_KEY, st.prefs);
  start(notice || st.notice, st, view);
}

// 저장 실패 알림 막대: 기록과 커뮤니티 둘 다 저장될 때까지 화면 아래에 남는다.
let bar = () => {};
function saveBar(){
  const el = host.document.createElement('div');
  el.className = 'savebar'; el.setAttribute('role', 'alert'); el.hidden = true;
  el.innerHTML = '<span class="savebar-t"></span><button type="button" class="btn sm">다시 시도</button>';
  host.document.body.appendChild(el);
  const t = el.querySelector('.savebar-t'), b = el.querySelector('button');
  let authLost = false;
  b.addEventListener('click', () => { if (authLost){ if (sync) sync.stash(); leaving = true; host.location.reload(); return; } if (sync) sync.flush(); if (comm) comm.flush(); }); /* 로그인이 풀렸으면 기록을 이 기기에 보관하고 다시 로그인 화면으로 */
  const bad = {};
  return (src, state) => {
    if (state === 'offline' || state === 'error' || state === 'auth') bad[src] = state; else if (state === 'saved') delete bad[src];
    if (state === 'saved'){ const left = Object.values(bad)[0]; if (!left){ el.hidden = true; return; } state = left; }
    authLost = state === 'auth';
    if (state === 'auth'){ t.textContent = '로그인이 풀렸어요 · 쓴 기록은 이 기기에 보관했어요'; b.disabled = false; b.textContent = '다시 로그인'; el.hidden = false; return; }
    if (state === 'offline' || state === 'error'){
      t.textContent = state === 'offline' ? '연결이 끊겨 저장되지 않았어요 · 이 기기에 보관했어요' : '저장되지 않았어요 · 이 기기에 보관했어요';
      b.disabled = false; b.textContent = '다시 시도'; el.hidden = false; return;
    }
    if (state === 'saving' && !el.hidden){ b.disabled = true; b.textContent = '저장하는 중…'; }
  };
}

function start(notice, st, view){
  if (auth){ auth.unmount(); auth = null; }
  bar = saveBar();
  sync = createSync({cloud, ls, key:KEY, initial:st.text, at:st.at, onMerged:adoptMerged, onState:s => { if ((s === 'error' || s === 'offline') && telemetry) telemetry.track('save_failed', {src:'record', state:s}); bar('rec', s); }, shape:ownOnly, onChange:text => { try { const snap = JSON.parse(text); comm.change(snap); if (push) push.plan(snap); } catch { /* 다음 저장 때 */ } }});
  const leave = go => { leaving = true; go(); };
  let wiped = false; /* 기록 전체 삭제 중: 빈 기록을 저장한 뒤 이전 버전 보관본까지 지운다 */
  const account = {
    email:cloud.user().email,
    handle:cloud.handle, /* ID 정하기·확인(supabase/handles.sql) */
    async signOut(){ await Promise.all([sync.flush(), comm.flush()]); if ((sync.pending() || comm.pending()) && !(await app.confirm('아직 저장하지 못한 기록이 있어요. 지금 로그아웃하면 저장하지 못한 내용은 사라져요. 그래도 로그아웃할까요?'))) return;
      await cloud.signOut(); leave(() => host.location.replace(site)); },
    /* 기록 전체 삭제 전에 서버 몫부터: 사진 파일 → 스토리·답글·공감·팔로우·공개 프로필·랭킹. 실패하면 기기 기록도 지우지 않는다 */
    async resetData(){ await comm.flush(); await comm.purgeMedia(); await cloud.resetMine(); wiped = true; },
    async deleteAccount(){ await comm.purgeMedia(); await cloud.deleteAccount(); leave(() => host.location.replace(site)); }
  };
  // 백업 불러오기·전체 삭제 뒤 새로고침: 서버에 저장한 다음에 새로고침한다(기록이 메모리에만 있으므로).
  const reload = async () => {
    await sync.flush();
    while (sync.pending() && await app.confirm('서버에 저장하지 못했어요. 다시 시도할까요? 취소하면 이번 변경은 반영되지 않아요.')) await sync.flush();
    if (wiped && !sync.pending()) { try { await cloud.clearVersions(); } catch {} wiped = false; }
    leave(() => host.location.reload());
  };
  const community = {
    report:(type, id, reason) => comm.report(type, id, reason),
    accept:uid => comm.accept(uid), reject:uid => comm.reject(uid),
    refresh:() => refreshCommunity(true),
    // 보는 화면이 프로필·글이면 그 사람의 글·팔로우도 받는다. 피드를 끝까지 내리면 글을 더 받는다.
    focus:f => { if (comm.focus(f)) refreshCommunity(true); },
    more:() => comm.more() ? refreshCommunity(true) : Promise.resolve(),
    hasMore:() => comm.hasMore()
  };
  const ranking = createRanking({rest:cloud.rest, me:() => cloud.user().id});
  telemetry = createTelemetry({rest:cloud.rest, me:() => cloud.user() && cloud.user().id, ls, route:() => host.location.hash, viewport:() => host.innerWidth});
  push = createPushPlan({rest:cloud.rest});
  app = bootstrap({host, driver:sync.driver, account, reload, community, ranking, telemetry});
  /* 알림 목록: 앱을 열 때·화면으로 돌아올 때 다시 올린다(7일 앞까지라 날이 바뀌면 새로 채운다) */
  push.plan(app.snapshot());
  telemetry.track('app_open', {entry:entryEvent ? 'login' : 'direct'}); if (entryEvent) telemetry.track(entryEvent, {method:'email'}); entryEvent = '';
  host.document.addEventListener('visibilitychange', () => { if (host.document.visibilityState === 'hidden') telemetry.flush(); });
  if (view) adoptView(view);
  if (notice) setTimeout(() => app.notify(notice), 300);
  host.addEventListener('beforeunload', e => { if (leaving || !(sync.pending() || comm.pending())) return; sync.flush({keepalive:true}); comm.flush(); e.preventDefault(); e.returnValue = ''; });
  // Q-M07: 화면을 벗어나거나(휴대폰에서 앱 전환) 닫히는 순간 기다리던 저장을 바로 보낸다. 1.5초 모으기를 기다리다 새로고침으로 잃지 않게.
  host.addEventListener('pagehide', () => { if (!leaving && sync.pending()){ sync.stash(); sync.flush({keepalive:true}); } }); /* 닫히는 순간 못 올라가도 이 기기 사본으로 다음에 이어서 올린다 */
  host.document.addEventListener('visibilitychange', () => { if (host.document.visibilityState === 'hidden' && sync.pending()) sync.flush({keepalive:true}); });
  host.addEventListener('online', () => { sync.flush(); comm.flush(); });
  host.setInterval(() => { if (sync.pending()) sync.flush(); if (comm.pending()) comm.flush(); }, 30000);
  /* 새 스토리·공감·답글 받아오기: 커뮤니티 화면(피드·글·프로필·알림)을 보고 있으면 1분마다, 다른 화면이면 5분마다. 화면이 꺼져 있으면 받지 않는다 */
  let tick = 0; host.setInterval(() => { tick++; if (/^#(feed|post|profile|me|activity)\b/.test(host.location.hash || '') || tick % 5 === 0) refreshCommunity(); }, 60000);
  // 다른 기기에서 바뀐 기록 확인: 화면으로 돌아올 때 서버가 더 새로우면 다시 불러온다.
  host.document.addEventListener('visibilitychange', async () => {
    if (host.document.visibilityState === 'hidden'){ sync.flush(); comm.flush(); return; }
    refreshCommunity(); if (app) push.plan(app.snapshot());
    if (sync.pending() || !cloud.user()) return;
    /* 새로고침하지 않고 합쳐 넣는다: 쓰던 일기·입력은 그대로 남는다(입력 중이면 끝난 뒤에 넣는다) */
    sync.refresh();
  });
}

/* 다른 기기·창의 변경과 합친 내 기록을 화면에 넣는다. 남의 스토리·답글·팔로우는 지금 화면 것을 그대로 두고,
 * 내 글은 공감 수를 지금 화면 것으로 유지한다. 입력 중이라 못 넣으면 null(조금 뒤 다시 합친다). 넣었으면 화면 기록 전체를 돌려준다. */
function adoptMerged(own){
  if (!app) return null;
  /* 글을 쓰는 중(입력 칸에 커서가 있거나 자료 편집 화면)이면 지금 넣지 않는다. 조금 뒤 다시 넣는다 */
  { const ae = host.document.activeElement; if ((ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) || /^#(learn|lnpage)$/.test(host.location.hash || '')) return null; }
  const cur = app.snapshot(), mine = (o, k) => o && o.author === 'me', keepOthers = (all, ownMap, fix) => {
    const out = Object.fromEntries(Object.entries(all || {}).filter(([, x]) => !mine(x)));
    for (const [id, x] of Object.entries(ownMap || {})) out[id] = fix ? fix(x, (all || {})[id]) : x; return out; };
  const full = {...own,
    feed:keepOthers(cur.feed, own.feed, (p, c) => ({...p, reactions:c ? c.reactions || {} : {}, joiners:c ? c.joiners || {} : {}})),
    replies:keepOthers(cur.replies, own.replies, (r, c) => ({...r, likes:c ? c.likes || {} : {}})),
    follows:cur.follows || {}, profiles:{...(cur.profiles || {}), ...(own.profiles || {})}};
  if (!app.adopt(full)) return null;
  setTimeout(() => refreshCommunity(true), 0);
  return JSON.stringify(app.snapshot());
}

/* 커뮤니티: 서버 보기를 화면 상태에 넣고, 그 상태를 기준으로 내 몫을 올리기 시작한다. */
function adoptView(view){ const merged = mergeView(app.snapshot(), view); if (app.adopt(merged, view)) comm.ready(view, merged); }
let refreshing = false;
async function refreshCommunity(force){
  if (!app || !comm || refreshing || comm.pending() || sync.pending() || !cloud.user() || (!force && host.document.visibilityState === 'hidden')) return;
  // X-01: 답글·글을 쓰는 중이거나 스레드를 보고 있으면 자동 반영을 미룬다(입력·포커스 유지).
  const ae = host.document.activeElement, typing = ae && (/^(INPUT|TEXTAREA)$/.test(ae.tagName) || ae.isContentEditable);
  if (!force && (typing || /^#post/.test(host.location.hash || ''))) return;
  refreshing = true;
  try { const view = await comm.fetchView(); if (!comm.pending() && !sync.pending()) adoptView(view); } catch { /* 다음에 다시 */ }
  finally { refreshing = false; }
}

(async () => {
  // X-05: #terms·#privacy는 로그인 없이 전문 페이지로
  const legal = {'#terms':'/terms', '#privacy':'/privacy', '#policy':'/community-policy'}[host.location.hash];
  if (legal && host.location.replace){ host.location.replace(legal); return; }
  const hashed = cloud.handleRedirect(host.location.hash);
  if (hashed) host.history.replaceState(null, '', site);
  const saved = host.sessionStorage.getItem('quest:cloud:notice'); if (saved) host.sessionStorage.removeItem('quest:cloud:notice');
  if (hashed && hashed.error) return showAuth({view:'login', error:hashed.error});
  if (hashed && hashed.pending){
    showAuth({view:'loading', info:'메일 링크를 확인하고 있어요.'});
    try { const type = await cloud.adopt(hashed.pending); if (type === 'recovery') return auth.set({view:'reset', busy:false}); if (type === 'signup') entryEvent = 'signup_completed'; return enter(type === 'signup' ? '이메일 인증을 마쳤어요. 환영해요!' : ''); }
    catch (e) { return auth.set({view:'login', error:e.message, busy:false}); }
  }
  if (!cloud.user()) return showAuth({view:'login'});
  enter(saved || '');
})();
