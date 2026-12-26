import {logoWord} from './logo.js';
import {handleError} from './handle.js';
import {loadView} from './loading.js';
/* 로그인·가입 화면(배포판 전용). 앱이 시작되기 전에 #app에 그린다. 앱과 같은 카드·버튼 스타일(body.onboarding)을 쓴다.
 * view: login | signup | sent | forgot | forgot-sent | reset | loading | error */

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MIN_PW = 8;
/* 로고: '퀘스트' 글자 왼쪽에 체크된 Q 체크 박스(앱 체크 박스와 같은 모양) */
const BRAND = `${logoWord("qla")}<span class="sr-only">퀘스트</span>`; /* 확정 로고(Q + uest) */
const head = (title, copy) => `<p class="login-brand">${BRAND}</p><h1 id="auth-title" class="authh">${title}</h1>${copy ? `<p class="login-copy">${copy}</p>` : ''}`;
const field = (id, label, type, ac, value = '', err = '', hint = '') => `<label class="field authf${err ? ' bad' : ''}"><span class="lab">${label}</span><input type="${type}" id="${id}" autocomplete="${ac}" value="${esc(value)}"${type === 'email' ? ' inputmode="email" autocapitalize="off" spellcheck="false"' : ''} required${err ? ` aria-invalid="true" aria-describedby="${id}-err"` : ''}></label>${err ? `<p class="ferr" id="${id}-err">${esc(err)}</p>` : ''}${hint}`;
const E = st => st.errs || {};
const req = (id, label, href, st) => `<div class="agrow${E(st)[id] ? ' bad' : ''}"><label class="toggle"><input type="checkbox" class="auth-req" id="${id}"${E(st)[id] ? ` aria-invalid="true" aria-describedby="${id}-err"` : ''}> ${label}</label>${href ? `<a class="agview" href="${href}" target="_blank" rel="noopener">보기</a>` : ''}</div>${E(st)[id] ? `<p class="ferr" id="${id}-err">${esc(E(st)[id])}</p>` : ''}`;
const FOOT = `<p class="authfoot"><a href="/terms" target="_blank" rel="noopener">이용약관</a><span aria-hidden="true"> | </span><a href="/privacy" target="_blank" rel="noopener"><b>개인정보 처리방침</b></a></p>`;

export function authView(st) {
  const msg = st.error ? `<p class="autherr" role="alert">${esc(st.error)}</p>` : st.info ? `<p class="authinfo" role="status">${esc(st.info)}</p>` : '';
  const busy = st.busy ? ' disabled' : '';
  let body;
  switch (st.view) {
    case 'loading': return loadView(st.info || '');
    case 'error': body = `${head('연결하지 못했어요', '')}<p class="autherr" role="alert">${esc(st.error)}</p>${st.restore ? '<button type="button" class="btn big full" data-auth="restore">이전 기록으로 되돌리기</button><button type="button" class="btn big full sec" data-auth="retry">다시 시도</button>' : '<button type="button" class="btn big full" data-auth="retry">다시 시도</button>'}<button type="button" class="link authlink" data-auth="logout">다른 계정으로 로그인</button>`; break;
    /* 기록이 깨졌을 때: 서버에 보관된 가장 최근의 멀쩡한 기록으로 되돌리기 확인 */
    case 'restore': body = `${head('이전 기록으로 되돌릴까요?', `<b>${esc(st.when)}</b>에 저장된 기록으로 돌아가요. 그 뒤에 쓴 내용은 빠져요. 지금 기록도 서버에 따로 보관해 둬요.`)}${msg}<button type="button" class="btn big full" data-auth="restore-ok"${busy}>${st.busy ? '되돌리는 중…' : '되돌리기'}</button><button type="button" class="btn big full sec" data-auth="retry">취소</button>`; break;
    case 'signup': body = `${head('이메일로 가입하기', '')}
      <form data-auth-form="signup" novalidate>${field('auth-email', '이메일', 'email', 'email', st.email, E(st)['auth-email'])}${field('auth-pw', `비밀번호 (${MIN_PW}자 이상)`, 'password', 'new-password', '', E(st)['auth-pw'])}${field('auth-pw2', '비밀번호 확인', 'password', 'new-password', '', E(st)['auth-pw2'])}
      <div class="authagree"><div class="agrow"><label class="toggle"><input type="checkbox" id="auth-all"> <b>모두 동의</b></label></div><p class="aghint">아래 필수 항목에 모두 동의해야 가입할 수 있어요.</p>
      ${req('auth-age', '본인은 만 14세 이상입니다 (필수)', '', st)}
      ${req('auth-terms', '이용약관에 동의해요 (필수)', '/terms', st)}
      ${req('auth-privacy', '개인정보 수집·이용에 동의해요 (필수)', '/privacy', st)}</div>
      ${msg}<button type="submit" class="btn big full"${busy}>${st.busy ? '가입하는 중…' : '가입하기'}</button></form>
      <button type="button" class="link authlink" data-auth="go" data-v="login">이미 계정이 있어요. 로그인하기</button>${FOOT}`; break;
    case 'sent': body = `${head('인증 메일을 보냈어요', `<b>${esc(st.email)}</b>로 보낸 메일의 링크를 누르면 가입이 끝나요. 메일이 안 보이면 스팸함도 확인해 주세요.`)}
      ${msg}<button type="button" class="btn big full sec" data-auth="resend"${busy}>인증 메일 다시 받기</button><button type="button" class="btn big full" data-auth="go" data-v="login">로그인 화면으로</button>`; break;
    case 'forgot': body = `${head('비밀번호 찾기', '가입한 이메일로 비밀번호를 다시 정하는 링크를 보내 드려요.')}
      <form data-auth-form="forgot" novalidate>${field('auth-email', '이메일', 'email', 'email', st.email, E(st)['auth-email'])}${msg}<button type="submit" class="btn big full"${busy}>${st.busy ? '보내는 중…' : '링크 받기'}</button></form>
      <button type="button" class="link authlink" data-auth="go" data-v="login">로그인 화면으로</button>${FOOT}`; break;
    case 'forgot-sent': body = `${head('메일을 보냈어요', `<b>${esc(st.email)}</b>로 보낸 메일의 링크를 눌러 새 비밀번호를 정해 주세요.`)}<button type="button" class="btn big full" data-auth="go" data-v="login">로그인 화면으로</button>`; break;
    case 'reset': body = `${head('새 비밀번호 정하기', '')}<form data-auth-form="reset" novalidate>${field('auth-pw', `새 비밀번호 (${MIN_PW}자 이상)`, 'password', 'new-password', '', E(st)['auth-pw'])}${field('auth-pw2', '새 비밀번호 확인', 'password', 'new-password', '', E(st)['auth-pw2'])}${msg}<button type="submit" class="btn big full"${busy}>${st.busy ? '바꾸는 중…' : '비밀번호 바꾸기'}</button></form>`; break;
    default: body = `<h1 id="auth-title" class="login-brand only">${BRAND}</h1>
      <form data-auth-form="login" novalidate>${field('auth-email', '이메일 또는 ID', 'text', 'username', st.email, E(st)['auth-email']).replace('<input type="text"', '<input type="text" autocapitalize="off" spellcheck="false"')}${field('auth-pw', '비밀번호', 'password', 'current-password', '', E(st)['auth-pw'])}${msg}
      <button type="submit" class="btn big full"${busy}>${st.busy ? '로그인하는 중…' : '로그인'}</button></form>
      <button type="button" class="link authlink" data-auth="go" data-v="forgot">비밀번호를 잊으셨나요?</button>
      <p class="login-divider">처음 오셨나요?</p><button type="button" class="btn big full sec" data-auth="go" data-v="signup">이메일로 가입하기</button>${FOOT}`;
  }
  return `<section class="card login-card authcard" aria-labelledby="auth-title">${body}</section>`;
}

/* 화면 상태와 이벤트. actions: {signIn, signUp, resend, recover, updatePassword, retry, logout, findRestore, restore} — 모두 Promise. 실패 시 Error.message를 보여 준다. */
export function mountAuth({root, body, actions, initial = {view:'login'}}) {
  let st = {email:'', ...initial};
  let shown = null;
  // 같은 화면을 다시 그릴 때(오류 표시 등) 입력한 값과 동의 체크를 유지한다.
  const draw = () => {
    /* 불러오는 중 화면이 이미 떠 있으면 다시 그리지 않는다(빛 움직임이 끊기지 않게). 안내 문구만 바꾼다 */
    if (st.view === 'loading' && root.querySelector('.qload')){ body.classList.add('onboarding'); root.dataset.v = 'login'; const q = root.querySelector('.qload'), t = q.querySelector('.qlinfo'), info = st.info || ''; if (t) { if (info) t.textContent = info; else t.remove(); } else if (info) q.querySelector('.qllogo').insertAdjacentHTML('afterend', `<p class="qlinfo">${esc(info)}</p>`); shown = st.view; return; }
    const keep = shown === st.view ? [...root.querySelectorAll('input[id]')].map(el => [el.id, el.type === 'checkbox' ? el.checked : el.value]) : [];
    body.classList.add('onboarding'); root.dataset.v = 'login'; root.innerHTML = authView(st); shown = st.view;
    for (const [id, v] of keep){ const el = root.querySelector('#' + id); if (!el) continue; if (el.type === 'checkbox') el.checked = v; else el.value = v; }
  };
  const set = patch => { st = {...st, ...patch}; draw(); };
  const val = id => { const el = root.querySelector('#' + id); return el ? String(el.value || '') : ''; };
  const run = async (fn, after) => { set({busy:true, error:'', info:''}); try { const r = await fn(); after(r); } catch (e) { set({busy:false, error:e && e.message ? e.message : '잠시 후 다시 시도해 주세요.'}); } };
  function onClick(e){
    const b = e.target.closest('[data-auth]'); if (!b || st.busy) return;
    const a = b.dataset.auth;
    if (a === 'go') set({view:b.dataset.v, error:'', info:'', errs:{}});
    else if (a === 'resend') run(() => actions.resend(st.email), () => set({busy:false, info:'인증 메일을 다시 보냈어요.'}));
    else if (a === 'retry') actions.retry();
    else if (a === 'restore') actions.findRestore();
    else if (a === 'restore-ok') run(() => actions.restore(), () => {});
    else if (a === 'logout') actions.logout();
  }
  function onChange(e){
    if (e.target.id === 'auth-all') root.querySelectorAll('.auth-req').forEach(x => { x.checked = e.target.checked; if (x.checked) clearErr(x.id); });
    else if (e.target.classList && e.target.classList.contains('auth-req')){ if (e.target.checked) clearErr(e.target.id); const all = root.querySelector('#auth-all'); if (all) all.checked = [...root.querySelectorAll('.auth-req')].every(x => x.checked); }
  }
  function onSubmit(e){
    const f = e.target.closest('[data-auth-form]'); if (!f) return; e.preventDefault(); if (st.busy) return;
    const kind = f.dataset.authForm, email = val('auth-email').trim(), pw = val('auth-pw'), pw2 = val('auth-pw2');
    // 폼 오류: 틀린 칸마다 칸 아래 문구를 한꺼번에 보여 주고 첫 오류 칸으로 포커스(X-06·Q-M01).
    const errs = {};
    if (kind === 'login' && !email.includes('@')){ if (!email) errs['auth-email'] = '이메일 또는 ID를 입력해 주세요.'; else if (handleError(email)) errs['auth-email'] = 'ID 또는 이메일 형식이 맞지 않아요.'; } /* '@' 없으면 ID로 로그인 */
    else if (kind !== 'reset'){ if (!email) errs['auth-email'] = '이메일을 입력해 주세요.'; else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs['auth-email'] = '이메일 형식이 맞지 않아요. 예: name@example.com'; }
    if (kind === 'login' && !pw) errs['auth-pw'] = '비밀번호를 입력해 주세요.';
    if (kind === 'signup' || kind === 'reset'){ if (!pw) errs['auth-pw'] = '비밀번호를 입력해 주세요.'; else if (pw.length < MIN_PW) errs['auth-pw'] = `비밀번호는 ${MIN_PW}자 이상으로 정해 주세요.`; if (pw && pw2 !== pw) errs['auth-pw2'] = '비밀번호가 서로 달라요.'; }
    if (kind === 'signup') root.querySelectorAll('.auth-req').forEach(x => { if (!x.checked) errs[x.id] = '필수 항목에 동의해 주세요.'; });
    if (Object.keys(errs).length){ set({errs, error:'', info:'', email:email || st.email}); const first = root.querySelector('[aria-invalid="true"]'); if (first && first.focus) first.focus(); return; }
    if (st.errs && Object.keys(st.errs).length) st.errs = {};
    if (kind === 'login'){ st.email = email; return run(() => actions.signIn(email, pw), () => {}); }
    if (kind === 'forgot'){ st.email = email; return run(() => actions.recover(email), () => set({busy:false, view:'forgot-sent'})); }
    if (kind === 'reset') return run(() => actions.updatePassword(pw), () => {});
    st.email = email; run(() => actions.signUp(email, pw), r => { if (r && r.confirm) set({busy:false, view:'sent'}); });
  }
  // 고친 칸의 오류 문구는 바로 지운다(다시 그리지 않고 그 칸만).
  function clearErr(id){ if (!st.errs || !st.errs[id]) return; const n = {...st.errs}; delete n[id]; st = {...st, errs:n};
    const el = root.querySelector('#' + id), m = root.querySelector('#' + id + '-err'); if (m && m.remove) m.remove(); if (el){ el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); const w = el.closest && el.closest('.bad'); if (w && w.classList) w.classList.remove('bad'); } }
  function onInput(e){ const t = e.target; if (t && t.id) clearErr(t.id); }
  root.addEventListener('click', onClick); root.addEventListener('change', onChange); root.addEventListener('submit', onSubmit); root.addEventListener('input', onInput);
  draw();
  return {
    set, state:() => st,
    unmount(){ root.removeEventListener('click', onClick); root.removeEventListener('change', onChange); root.removeEventListener('submit', onSubmit); root.removeEventListener('input', onInput); root.innerHTML = ''; }
  };
}
