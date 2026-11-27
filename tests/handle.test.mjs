import test from 'node:test';
import assert from 'node:assert/strict';
import {handleError, normHandle} from '../src/handle.js';
import {createCloud} from '../src/cloud.js';
import {authView} from '../src/auth-screen.js';
import {onRequestPost} from '../functions/api/auth/id-login.js';
import {cleanProfile, diff} from '../src/community.js';

test('ID 규칙: SNS 방식(소문자·숫자·_·. 3~20자, 마침표 처음·끝·연속 X, 숫자만 X, 예약어 X)', () => {
  for (const ok of ['quest.runner_92', 'abc', 'a_b', 'kim.minji', 'x'.repeat(20), 'Kim.Minji']) assert.equal(handleError(ok), '', ok);
  assert.equal(normHandle(' @Kim.Minji '), 'kim.minji');
  assert.match(handleError('ab'), /3~20자/); assert.match(handleError('x'.repeat(21)), /3~20자/);
  assert.match(handleError('한글아이디'), /영문 소문자/); assert.match(handleError('a-b'), /영문 소문자/); assert.match(handleError('a b'), /영문 소문자/);
  assert.match(handleError('.abc'), /마침표로 시작/); assert.match(handleError('abc.'), /마침표로 시작/); assert.match(handleError('a..b'), /연달아/);
  assert.match(handleError('12345'), /영문을 한 글자/); assert.match(handleError('admin'), /쓸 수 없는/); assert.match(handleError('quest_'), /쓸 수 없는/); assert.match(handleError(''), /ID를 적어/);
});

test('로그인: @ 없으면 ID 로그인(우리 서버), 있으면 이메일 로그인', async () => {
  const calls = []; const store = new Map(), ls = {getItem:k => store.get(k) ?? null, setItem:(k, v) => store.set(k, v), removeItem:k => store.delete(k)};
  const tok = {access_token:'a.' + Buffer.from(JSON.stringify({sub:'u1', exp:9e9})).toString('base64url') + '.s', refresh_token:'r', expires_in:3600, user:{id:'u1', email:'x@y.z'}};
  const fetch = async (url, o) => { calls.push([url, JSON.parse(o.body)]); return {ok:true, status:200, json:async () => tok, text:async () => JSON.stringify(tok)}; };
  const cloud = createCloud({fetch, ls, site:'https://app.example/'}); /* 실제 앱은 site = origin + pathname('/'로 끝남) */
  await cloud.signIn('Quest.Runner', 'pw123456'); assert.equal(calls[0][0], 'https://app.example/api/auth/id-login'); assert.deepEqual(calls[0][1], {id:'Quest.Runner', password:'pw123456'}); assert.equal(cloud.user().id, 'u1');
  await cloud.signIn('x@y.z', 'pw123456'); assert.match(calls[1][0], /\/auth\/v1\/token\?grant_type=password$/);
  const bad = createCloud({fetch:async () => ({ok:false, status:400, json:async () => ({error:'ID 또는 비밀번호가 맞지 않아요.'})}), ls});
  const gone = createCloud({fetch:async () => ({ok:false, status:405, json:async () => { throw new Error('html'); }}), ls});
  await assert.rejects(gone.signIn('nobody', 'x'), /서버에 연결하지 못했어요.*405/, '서버 기능을 못 찾으면 비밀번호 탓으로 보이지 않게');
  await assert.rejects(bad.signIn('nobody', 'x'), /ID 또는 비밀번호가 맞지 않아요/);
  const h = authView({view:'login'}); assert.match(h, /이메일 또는 ID<\/span><input type="text" autocapitalize="off" spellcheck="false" id="auth-email" autocomplete="username"/);
});

test('ID 로그인 서버: 이메일은 돌려주지 않고, 실제 사용자 주소를 넘기고, 실패는 모두 같은 문구', async () => {
  const real = globalThis.fetch, seen = [];
  globalThis.fetch = async (url, o = {}) => { seen.push([url, o]);
    if (url.endsWith('/rpc/user_for_handle')) return {ok:true, json:async () => JSON.parse(o.body).h === 'kim.minji' ? 'u1' : null};
    if (url.includes('/auth/v1/admin/users/u1')) return {ok:true, json:async () => ({id:'u1', email:'secret@mail.com'})};
    if (url.includes('grant_type=password')) { const b = JSON.parse(o.body); return b.password === 'right-pw' ? {ok:true, status:200, json:async () => ({access_token:'T', refresh_token:'R', user:{id:'u1'}})} : {ok:false, status:400, json:async () => ({error_code:'invalid_credentials'})}; }
    return {ok:false, json:async () => ({})}; };
  const req = body => new Request('https://app/api/auth/id-login', {method:'POST', headers:{'CF-Connecting-IP':'1.2.3.4'}, body:JSON.stringify(body)});
  try {
    const env = {SUPABASE_SECRET_KEY:'sb_secret_x'};
    let r = await onRequestPost({request:req({id:'Kim.Minji', password:'right-pw'}), env}); assert.equal(r.status, 200);
    const j = await r.json(); assert.equal(j.access_token, 'T'); assert.doesNotMatch(JSON.stringify(j), /secret@mail\.com/);
    assert.ok(seen.every(([, o]) => !(o.headers || {}).Authorization), '비밀 키는 apikey 헤더에만(Bearer로 보내면 Invalid JWT)');
    const tk = seen.find(([u]) => u.includes('grant_type=password')); assert.equal(tk[1].headers['Sb-Forwarded-For'], '1.2.3.4'); assert.equal(tk[1].headers.apikey, 'sb_secret_x');
    const a = await (await onRequestPost({request:req({id:'kim.minji', password:'wrong'}), env})).json();
    const b = await (await onRequestPost({request:req({id:'nobody1', password:'wrong'}), env})).json();
    assert.deepEqual(a, b, '없는 ID와 틀린 비밀번호가 같은 답'); assert.doesNotMatch(JSON.stringify(a), /secret@mail/);
    assert.equal((await onRequestPost({request:req({id:'kim.minji', password:'right-pw'}), env:{}})).status, 503, '비밀 키가 없으면 안내');
    globalThis.fetch = async url => url.endsWith('/rpc/user_for_handle') ? {ok:false, status:401, text:async () => '{"message":"Invalid API key"}'} : {ok:false, json:async () => ({})};
    const c1 = await onRequestPost({request:req({id:'kim.minji', password:'x'}), env}); assert.equal(c1.status, 503);
    assert.match((await c1.json()).error, /단계 1 · 401 · Invalid API key/, '설정 문제는 단계와 이유를 보여 준다');
  } finally { globalThis.fetch = real; }
});

test('공개 프로필의 ID: 규칙에 맞는 것만 받고, 서버가 채운 ID 때문에 프로필을 다시 올리지 않는다', () => {
  assert.equal(cleanProfile('u', false, {nick:'a', handle:'kim.minji'}).handle, 'kim.minji');
  assert.equal(cleanProfile('u', false, {nick:'a', handle:'<b>x</b>'}).handle, '');
  const a = {posts:{}, replies:{}, likes:{}, rlikes:{}, follows:{}, blocks:[], profile:JSON.stringify({private:false, data:{nick:'A', handle:'kim.minji', xp:3}})};
  assert.deepEqual(diff(a, {...a, profile:JSON.stringify({private:false, data:{nick:'A'}})}, 'u'), []);
});
