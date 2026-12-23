import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {toView, mergeView, extract, diff, ownOnly, cleanPost, createCommunity, mediaPaths, dataBytes, ME} from '../src/community.js';
import {emptySnapshot, validateSnapshot} from '../src/storage.js';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333';
const rows = () => ({
  profiles:[{user_id:A, private:false, data:{nick:'나', xp:10}}, {user_id:B, private:false, data:{nick:'<b>비</b>', bio:'안녕', color:'red;x', xp:120}}, {user_id:C, private:true, data:{nick:'씨'}}],
  posts:[{id:'pb1', author:B, data:{text:'비의 글', ref:{type:'project', id:'x"onclick=1', label:'목표'}, evil:{__proto__:1}}, at:2000},
    {id:'pa1', author:A, data:{text:'내 글'}, at:1000}],
  myPosts:[{id:'pa1', author:A, data:{text:'내 글'}, at:1000}],
  replies:[{id:'rb1', post_id:'pa1', author:B, parent_id:null, text:'좋아요', at:1500}, {id:'ra1', post_id:'pb1', author:A, parent_id:null, text:'응원해요', at:2100}, {id:'orphan', post_id:'gone', author:B, text:'x', at:1}],
  myReplies:[{id:'ra1', post_id:'pb1', author:A, parent_id:null, text:'응원해요', at:2100}],
  likes:[{post_id:'pa1', user_id:B, at:1600}, {post_id:'pb1', user_id:A, at:2050}],
  rlikes:[{reply_id:'rb1', user_id:A, at:1700}],
  follows:[{follower:A, followee:B, accepted:true, at:5}, {follower:B, followee:A, accepted:true, at:6}, {follower:A, followee:C, accepted:false, at:7}, {follower:C, followee:A, accepted:false, at:8}],
  blocks:[], me:{user_id:A, private:false, data:{nick:'나', xp:10}}
});

test('community view: server rows become app records; I am "me"; untrusted fields are dropped', () => {
  const v = toView(A, rows());
  assert.equal(v.feed.pa1.author, ME); assert.equal(v.feed.pb1.author, B);
  assert.equal(v.feed.pb1.ref, null, 'ref with unsafe id is dropped'); assert.ok(!('evil' in v.feed.pb1));
  assert.deepEqual(Object.keys(v.feed.pa1.reactions), [B]); assert.equal(v.feed.pb1.reactions[ME].at, 2050);
  assert.equal(v.replies.rb1.likes[ME], 1700); assert.ok(!v.replies.orphan, 'replies to unknown stories are skipped');
  assert.ok(v.follows[`${ME}~${B}`] && v.follows[`${B}~${ME}`]); assert.ok(!v.follows[`${ME}~${C}`], 'pending is not following');
  assert.deepEqual(v.pending, {[C]:true}); assert.deepEqual(v.requests, [{uid:C, at:8}]);
  assert.equal(v.profiles[B].color, '#3DBE8B'); assert.equal(v.profiles[B].stats.xp, 120); assert.equal(v.profiles[B].stats.gold, 0); assert.ok(!v.profiles[A], 'own profile stays local');
  assert.deepEqual(Object.keys(v.mine.posts), ['pa1']); assert.deepEqual(Object.keys(v.mine.replies), ['ra1']);
  assert.deepEqual(v.mine.likes, {pb1:2050}); assert.deepEqual(v.mine.follows, {[B]:5, [C]:7});
  assert.deepEqual(cleanPost({text:'a', value:3, noReply:true, ref:{type:'quest', id:'q1', label:'물', extra:{streak:3, days:[1, 2, 'x'], deep:{a:1}}}}),
    {text:'a', mood:null, ref:{type:'quest', id:'q1', label:'물', extra:{streak:3, days:[1, 2]}}, value:3, noReply:true});
});

test('community merge: my stories stay mine (with server likes), others come from the server; result passes snapshot validation', () => {
  const v = toView(A, rows());
  const local = {...emptySnapshot(), profiles:{me:{uid:'me', nick:'나', private:false}},
    feed:{pa1:{id:'pa1', author:ME, text:'내 글', imgs:2, reactions:{}, joiners:{}, createdAt:1000}, new1:{id:'new1', author:ME, text:'아직 안 올린 글', imgs:0, reactions:{}, joiners:{}, createdAt:3000}}};
  const m = mergeView(local, v);
  assert.equal(m.feed.pa1.imgs, 2, 'local copy of my story is kept'); assert.deepEqual(Object.keys(m.feed.pa1.reactions), [B]);
  assert.ok(m.feed.new1 && m.feed.pb1); assert.ok(m.follows[`${ME}~${C}`], 'pending request kept for the button label');
  assert.equal(m.profiles.me.nick, '나'); assert.equal(m.profiles[B].nick, '<b>비</b>');
  validateSnapshot(m);
  // 처음 연결: 서버에 없던 내 글만 올린다
  const ops = diff(v.mine, extract(m), A);
  assert.deepEqual(ops.map(o => o.method + ' ' + o.path.split('?')[0]), ['POST /rest/v1/profiles_pub', 'POST /rest/v1/posts']);
  assert.deepEqual(ops[1].body.map(x => x.id), ['pa1', 'new1'], 'my story with photos is re-sent with its photo count');
  assert.equal(ops[1].body[0].data.imgs, 2); assert.equal(ops[1].body[1].author, A); assert.equal(ops[1].body[1].data.text, '아직 안 올린 글');
  // 내 기록에는 내 몫만 저장
  const own = ownOnly(m);
  assert.deepEqual(Object.keys(own.feed).sort(), ['new1', 'pa1']); assert.deepEqual(own.feed.pa1.reactions, {});
  assert.deepEqual(Object.keys(own.replies), ['ra1']); assert.deepEqual(own.follows, {}); assert.deepEqual(Object.keys(own.profiles), ['me']);
});

test('community diff: likes, replies, follows, blocks, edits and deletes become the right requests', () => {
  const v = toView(A, rows()), s0 = mergeView({...emptySnapshot(), profiles:{me:{uid:'me', nick:'나', private:false}}}, v), a = extract(s0);
  const s1 = structuredClone(s0);
  delete s1.feed.pb1.reactions[ME];                                   // 공감 취소
  s1.replies.rb1.likes = {};                                          // 답글 공감 취소
  s1.replies.ra2 = {id:'ra2', postId:'pb1', author:ME, text:'또', parentId:'rb1', likes:{}, createdAt:4000};
  delete s1.follows[`${ME}~${B}`]; s1.follows[`${ME}~${C}`] = {from:ME, to:C, at:7};
  s1.mine.settings = {kind:'settings', blocked:[B, 'local-fake']};
  s1.feed.pa1.text = '고친 글';
  s1.profiles.me.private = true;
  const ops = diff(a, extract(s1), A).map(o => `${o.method} ${decodeURIComponent(o.path)}`);
  assert.deepEqual(ops.map(o => o.split('?')[0]), ['POST /rest/v1/profiles_pub', 'POST /rest/v1/posts', 'POST /rest/v1/replies', 'POST /rest/v1/blocks', 'DELETE /rest/v1/follows', 'DELETE /rest/v1/reply_likes', 'DELETE /rest/v1/post_likes']);
  assert.match(ops[4], new RegExp(`follower=eq.${A}&followee=in.\\(${B}\\)`));
  // 내 스토리 삭제: 그 스토리의 내 답글은 서버가 함께 지운다(따로 요청하지 않음)
  const s2 = structuredClone(s1); delete s2.feed.pa1; for (const [k, r] of Object.entries(s2.replies)) if (r.postId === 'pa1') delete s2.replies[k];
  const del = diff(extract(s1), extract(s2), A).map(o => `${o.method} ${decodeURIComponent(o.path)}`);
  assert.deepEqual(del, [`DELETE /rest/v1/posts?author=eq.${A}&id=in.(pa1)`]);
});

test('community sync: waits for the first server view, uploads in order, keeps unsent changes when offline, skips rejected requests', async () => {
  const calls = []; let offline = false, reject = false;
  const rest = async (path, o = {}) => { if (offline){ const e = new Error('net'); e.code = 'network'; throw e; } calls.push((o.method || 'GET') + ' ' + path.split('?')[0]); if (reject && o.method === 'POST' && path.startsWith('/rest/v1/replies')) throw Object.assign(new Error('x'), {code:'23503'}); return path.startsWith('/rest/v1/profiles_pub') && !o.method ? rows().profiles : []; };
  let fire = null; const states = [];
  const c = createCommunity({rest, me:() => A, setTimer:fn => { fire = fn; return 1; }, clearTimer:() => {}, onState:s => states.push(s)});
  const base = {...emptySnapshot(), profiles:{me:{uid:'me', nick:'나', private:false}}};
  c.change({...base, feed:{p:{id:'p', author:ME, text:'x', reactions:{}, createdAt:1}}});
  assert.equal(c.pending(), false, 'nothing is sent before the server view is known');
  const view = await c.fetchView(); assert.equal(calls.length, 5, 'no posts → no reply/like requests'); calls.length = 0;
  const snap = mergeView(base, view); c.ready(view, snap); fire(); await c.flush();
  assert.deepEqual(calls, ['POST /rest/v1/profiles_pub']); calls.length = 0;
  const s2 = structuredClone(snap); s2.feed.p1 = {id:'p1', author:ME, text:'새 글', imgs:0, reactions:{}, joiners:{}, createdAt:9};
  offline = true; c.change(s2); fire(); await c.flush(); assert.equal(c.pending(), true); assert.ok(states.includes('offline'));
  offline = false; reject = true; s2.replies.r = {id:'r', postId:'p1', author:ME, text:'답', likes:{}, createdAt:10}; c.change(s2); await c.flush();
  assert.deepEqual(calls, ['POST /rest/v1/posts', 'POST /rest/v1/replies']); assert.equal(c.pending(), false, 'rejected request does not block later saves');
  calls.length = 0; await c.report('post', 'p1'); await c.accept(C); await c.reject(C);
  assert.deepEqual(calls, ['POST /rest/v1/reports', 'PATCH /rest/v1/follows', 'DELETE /rest/v1/follows']);
});

test('community fetch: only recent posts and their replies/likes, profiles once then only changes, long lists paged, more and focus', async () => {
  const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const allPosts = Array.from({length:130}, (_, i) => ({id:'p' + i, author:U(2), data:{text:'t' + i}, at:1000 - i, created_at:new Date(2026, 0, 1, 0, 0, 1000 - i).toISOString()}));
  const profRows = Array.from({length:1500}, (_, i) => ({user_id:U(i + 10), private:false, data:{nick:'n' + i}, updated_at:'2026-01-01T00:00:00Z'}));
  const likes = Array.from({length:1200}, (_, i) => ({post_id:'p0', user_id:U(i + 10), at:i}));
  const paths = [];
  const rest = async path => { paths.push(decodeURIComponent(path)); const u = new URL('http://x' + path), g = k => u.searchParams.get(k), lim = +(g('limit') || 1e9), off = +(g('offset') || 0);
    const page = a => a.slice(off, off + lim), inl = k => (g(k) || '').replace(/^in\.\(|\)$/g, '').split(',').filter(Boolean);
    if (u.pathname.endsWith('profiles_pub')) return g('updated_at') ? [{...profRows[0], data:{nick:'바뀜'}, updated_at:'2026-01-02T00:00:00Z'}] : page(profRows);
    if (u.pathname.endsWith('/posts')){ if (g('author') === 'eq.' + U(1)) return []; if (g('author') === 'eq.' + U(3)) return [{id:'old3', author:U(3), data:{text:'옛 글'}, at:1, created_at:'2025-01-01T00:00:00Z'}]; if (g('id')) return allPosts.filter(p => 'eq.' + p.id === g('id')); return page(allPosts); }
    if (u.pathname.endsWith('post_likes')){ const ids = inl('post_id'); return page(likes.filter(l => ids.includes(l.post_id))); }
    if (u.pathname.endsWith('/replies')){ const ids = inl('post_id'); return ids.includes('p1') ? [{id:'r1', post_id:'p1', author:U(2), text:'답', at:5, created_at:'2026-01-01T00:00:00Z'}] : []; }
    return []; };
  const c = createCommunity({rest, me:() => U(1)});
  let v = await c.fetchView();
  assert.equal(Object.keys(v.feed).length, 60, 'first 60 posts only'); assert.equal(c.hasMore(), true);
  assert.equal(Object.keys(v.profiles).length, 1500, 'profiles past the 1,000-row cap are paged in');
  assert.equal(Object.keys(v.feed.p0.reactions).length, 1200, 'likes past the 1,000-row cap are paged in');
  assert.ok(v.replies.r1, 'replies of loaded posts');
  assert.ok(!paths.some(p => /follows/.test(p) && !/or=\(follower\.eq\./.test(p)), 'follows: only mine (and the viewed profile)');
  assert.ok(paths.filter(p => /post_likes/.test(p)).every(p => /post_id=in\./.test(p)), 'likes: only for loaded posts');
  paths.length = 0; v = await c.fetchView();
  assert.equal(paths.filter(p => /profiles_pub/.test(p)).length, 1, 'second time: one small profile request'); assert.ok(paths.some(p => /updated_at=gt\./.test(p)));
  assert.equal(v.profiles[U(10)].nick, '바뀜'); assert.equal(Object.keys(v.profiles).length, 1500, 'unchanged profiles kept');
  assert.equal(c.more(), true); v = await c.fetchView(); assert.equal(Object.keys(v.feed).length, 120);
  assert.equal(c.more(), true); v = await c.fetchView(); assert.equal(Object.keys(v.feed).length, 130); assert.equal(c.hasMore(), false); assert.equal(c.more(), false);
  assert.equal(c.focus({uid:U(3)}), true); assert.equal(c.focus({uid:U(3)}), false, 'same focus → no refetch');
  paths.length = 0; v = await c.fetchView(); assert.ok(v.feed.old3, "viewed profile's older posts"); assert.ok(paths.some(p => p.includes(`follower.eq.${U(3)}`)));
});

test('community photos: my photos upload before the story; others\' photos and faces come as signed links (reused, not re-signed every minute); hidden stories are labelled for the author', async () => {
  const JPG = 'data:image/jpeg;base64,' + Buffer.from('jpeg-bytes').toString('base64');
  assert.deepEqual([...dataBytes(JPG).bytes].map(c => String.fromCharCode(c)).join(''), 'jpeg-bytes'); assert.equal(dataBytes('data:image/svg+xml;base64,AA=='), null);
  const r = rows(); r.posts[0].data.imgs = 2; r.profiles[1].data.face = 'abc12'; r.profiles[1].data.avatarStyle = 'photo'; r.myPosts[0].hidden = true; r.myReplies[0].hidden = true;
  const v = toView(A, r);
  assert.equal(v.feed.pb1.imgs, 2); assert.equal(v.profiles[B].face, 'rf~' + B); assert.equal(v.profiles[B].avatarStyle, 'photo'); assert.equal(v.feed.pa1.modHidden, true); assert.equal(v.replies.ra1.modHidden, true); assert.ok(!v.replies.rb1.modHidden);
  assert.deepEqual(mediaPaths(A, v, r.posts), [{key:'pb1~0', path:`${B}/s/pb1.0`}, {key:'pb1~1', path:`${B}/s/pb1.1`}, {key:'rf~' + B, path:`${B}/p/face-abc12`}]);
  const local = {...emptySnapshot(), profiles:{me:{uid:'me', nick:'나', face:'face-1', avatarStyle:'photo'}}, media:{'face-1':JPG}, feed:{pa1:{id:'pa1', author:ME, text:'내 글', imgs:0, reactions:{}, joiners:{}, createdAt:1000}}};
  assert.equal(mergeView(local, v).feed.pa1.modHidden, true);
  // 업로드·서명 흐름
  const calls = []; let t = 0, signs = 0;
  const rest = async (path, o = {}) => { calls.push((o.method || 'GET') + ' ' + path.split('?')[0]); return path.startsWith('/rest/v1/posts?') && !o.method ? r.posts : path.startsWith('/rest/v1/profiles_pub') && !o.method ? r.profiles : []; };
  const c = createCommunity({rest, me:() => A, now:() => t, setTimer:fn => { fn(); return 1; }, clearTimer:() => {},
    sign:async paths => { signs++; return paths.map(p => ({path:p, url:'https://x.supabase.co/storage/v1/object/sign/media/' + p + '?token=' + t})); },
    upload:async (path, bytes, type) => { calls.push('UPLOAD ' + path + ' ' + type + ' ' + bytes.length); }});
  let view = await c.fetchView(); assert.match(view.remote['pb1~1'], /pb1\.1\?token=0$/); assert.match(view.remote['rf~' + B], /face-abc12/); assert.equal(signs, 1);
  assert.ok(!Object.values(view.remote).some(u => u.includes('/s/pb1~')), '사진 경로에는 Storage가 거부하는 ~가 들어가지 않는다');
  t = 10 * 60000; view = await c.fetchView(); assert.equal(signs, 1, 'fresh links are reused'); assert.match(view.remote['pb1~0'], /token=0$/);
  t = 50 * 60000; view = await c.fetchView(); assert.equal(signs, 2); assert.match(view.remote['pb1~0'], /token=3000000$/);
  calls.length = 0;
  const snap = mergeView(local, view); c.ready(view, snap); await c.flush(); calls.length = 0;
  const s2 = structuredClone(snap); s2.feed.p9 = {id:'p9', author:ME, text:'사진 스토리', imgs:1, reactions:{}, joiners:{}, createdAt:5}; s2.media['p9~0'] = JPG;
  c.change(s2); await c.flush();
  assert.deepEqual(calls, [`UPLOAD ${A}/s/p9.0 image/jpeg 10`, 'POST /rest/v1/posts']);
  // 스토리를 지우면 사진도 저장소에서 지운다
  calls.length = 0; const s3 = structuredClone(s2); delete s3.feed.p9; c.change(s3); await c.flush();
  assert.deepEqual(calls, ['DELETE /rest/v1/posts', 'DELETE /storage/v1/object/media']);
  // 회원 탈퇴 전 사진 정리: 목록 → 삭제 → 빈 목록
  let listed = 0; const purgeCalls = [];
  const p = createCommunity({rest:async (path, o = {}) => { purgeCalls.push(o.method + ' ' + path + (o.body && o.body.prefixes ? ' ' + o.body.prefixes.join(',') : ''));
    return path.includes('/list/') ? (listed++ % 2 === 0 ? [{name:'x.0'}] : []) : null; }, me:() => A});
  await p.purgeMedia();
  assert.deepEqual(purgeCalls, ['POST /storage/v1/object/list/media', `DELETE /storage/v1/object/media ${A}/s/x.0`, 'POST /storage/v1/object/list/media', 'POST /storage/v1/object/list/media', `DELETE /storage/v1/object/media ${A}/p/x.0`, 'POST /storage/v1/object/list/media']);
  // 사진 정리가 실패하면 던져서 탈퇴(계정 삭제)를 멈춘다(사진만 남은 채 계정이 사라지지 않게)
  for (const failKind of ['list', 'delete']){
    let calledDelete = false;
    const q = createCommunity({rest:async (path, o = {}) => { const e = new Error('500'); e.code = 'http';
      if (path.includes('/list/')){ if (failKind === 'list') throw e; return [{name:'x.0'}]; }
      calledDelete = true; throw e; }, me:() => A});
    await assert.rejects(q.purgeMedia(), /사진 정리를 마치지 못해 탈퇴를 멈췄어요/);
    assert.equal(calledDelete, failKind === 'delete', '목록 실패면 삭제를 시도하지 않는다');
  }
});

test('community SQL: row level security on every table, private accounts need approval, blocks hide both ways, reports are insert-only', async () => {
  const sql = await readFile(new URL('../supabase/community.sql', import.meta.url), 'utf8');
  for (const t of ['profiles_pub', 'posts', 'replies', 'post_likes', 'reply_likes', 'follows', 'blocks', 'reports']){
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`), t);
    assert.match(sql, new RegExp(`create table if not exists public\\.${t} \\([\\s\\S]*?references auth\\.users\\(id\\) on delete cascade`), t + ' cascades on account deletion');
  }
  assert.match(sql, /can_see\(owner uuid\)[\s\S]*b\.blocker = owner and b\.blocked = auth\.uid\(\)\) or \(b\.blocker = auth\.uid\(\) and b\.blocked = owner/);
  assert.match(sql, /new\.accepted := not coalesce\(\(select p\.private/);
  assert.match(sql, /grant insert on public\.reports to authenticated;/); assert.doesNotMatch(sql, /on public\.reports for select/);
  assert.match(sql, /revoke all on public\.profiles_pub[^;]*from anon/);
  const sql2 = await readFile(new URL('../supabase/community-2.sql', import.meta.url), 'utf8');
  assert.match(sql2, /values \('media', 'media', false,/); assert.match(sql2, /on storage\.objects for select to authenticated using \(bucket_id = 'media' and public\.media_visible\(name\)\)/);
  assert.match(sql2, /if tg_op = 'INSERT' then new\.hidden := false; else new\.hidden := old\.hidden; end if;/);
  assert.match(sql2, /vault\.decrypted_secrets where name = 'resend_api_key'/); assert.doesNotMatch(sql2, /re_[A-Za-z0-9]{8,}/, 'no real API key in the file');
  assert.match(sql, /not hidden and public\.can_see\(author\)/, 'base script keeps the hidden rule if it is run again');
  assert.match(sql2, /create trigger replies_keep_hidden/); assert.match(sql2, /when 'reply' then '답글'/);
});
test('Q-H04: a failed photo upload is reported; the story goes up without photos, a photo-only story is not created', async () => {
  const JPG = 'data:image/jpeg;base64,' + Buffer.from('jpeg-bytes').toString('base64');
  const calls = [], states = []; let posted = [];
  const rest = async (path, o = {}) => { calls.push((o.method || 'GET') + ' ' + path.split('?')[0]); if (o.method === 'POST' && path.startsWith('/rest/v1/posts?')) posted.push(...o.body); return path.startsWith('/rest/v1/posts?') && !o.method ? [] : []; };
  const c = createCommunity({rest, me:() => A, now:() => 0, setTimer:fn => { fn(); return 1; }, clearTimer:() => {}, onState:s => states.push(s),
    sign:async paths => paths.map(p => ({path:p, url:'u'})), upload:async () => { const e = new Error('400'); e.code = 'http'; throw e; }});
  const base = {...emptySnapshot(), profiles:{me:{uid:'me', nick:'나'}}};
  const view = await c.fetchView(); const snap = mergeView(base, view); c.ready(view, snap); await c.flush();
  const s2 = structuredClone(snap); s2.feed.t1 = {id:'t1', author:ME, text:'글과 사진', imgs:1, reactions:{}, joiners:{}, createdAt:5}; s2.media['t1~0'] = JPG;
  s2.feed.t2 = {id:'t2', author:ME, text:'', imgs:1, reactions:{}, joiners:{}, createdAt:6}; s2.media['t2~0'] = JPG;
  c.change(s2); await c.flush();
  assert.ok(states.includes('photo-failed'), 'the failure is surfaced');
  assert.deepEqual(posted.map(p => [p.id, p.data.imgs]), [['t1', 0]], 'text story goes up without photos; photo-only story is not created');
});
test('X-10: telemetry keeps P0 events, strips text/email, dedupes by event_id and retries failed sends', async () => {
  const {createTelemetry, eventsFromLedger, P0_EVENTS} = await import('../src/telemetry.js');
  assert.equal(P0_EVENTS.length, 19);
  const map = new Map(), ls = {getItem:k => map.get(k) ?? null, setItem:(k, v) => map.set(k, v)};
  let fail = true; const sent = [];
  const t = createTelemetry({rest:async (path, o) => { if (fail) throw new Error('down'); assert.equal(path, '/rest/v1/rpc/log_events'); sent.push(...o.body.rows); }, me:() => 'u1', ls, setTimer:() => 1});
  t.track('story_posted', {len:12, imgs:1, text:'비밀 본문', email:'a@b.co', title:'목표'});
  await t.flush(); assert.equal(t.pending(), 1, 'kept for retry');
  fail = false; await t.flush(); assert.equal(t.pending(), 0);
  assert.deepEqual(sent[0].props, {len:12, imgs:1}); assert.ok(!('user_id' in sent[0]), 'the server fills the account'); assert.match(sent[0].event_id, /^[0-9a-f-]{36}$/);
  const ev = eventsFromLedger([{type:'issue', source:JSON.stringify(['task','m1']), xp:30, coins:30, seq:5}, {type:'reverse', source:JSON.stringify(['habit','q','2026-11-22']), xp:-10, coins:-10, seq:6}, {type:'spend', source:'x', xp:0, coins:-40, seq:7}], {L:3}, {L:4});
  assert.deepEqual(ev.map(x => x[0]), ['mission_completed', 'daily_quest_uncompleted', 'shop_purchase_completed', 'level_up']);
  assert.equal(ev[0][1].toast_xp_shown, ev[0][1].xp_delta);
});

test('cleanProfile keeps a drawn character only as safe settings (unknown keys dropped, out-of-range parts reset)', async () => {
  const {cleanProfile} = await import('../src/community.js');
  const p = cleanProfile('u1', false, {nick:'a', avatarStyle:'doll', doll:{hair:99, eyes:2, x:'<script>', skin:-1}});
  assert.equal(p.avatarStyle, 'doll'); assert.equal(p.doll.eyes, 2); assert.equal(p.doll.hair, 0); assert.equal(p.doll.skin, 0); assert.ok(!('x' in p.doll));
  const q = cleanProfile('u2', false, {nick:'b', avatarStyle:'doll'}); assert.equal(q.avatarStyle, null); assert.equal(q.doll, null);
});

test('profile is not re-sent just because the server filled in its own XP or reordered keys', () => {
  const a = {posts:{}, replies:{}, likes:{}, rlikes:{}, follows:{}, blocks:[], profile:JSON.stringify({private:false, data:{xp:1900, color:'#3DBE8B', nick:'A', bio:'', gold:5}})};
  const b = {...a, profile:JSON.stringify({private:false, data:{nick:'A', bio:'', color:'#3DBE8B', xp:2500, gold:5}})};
  assert.deepEqual(diff(a, b, 'u'), []);
  assert.equal(diff(a, {...b, profile:b.profile.replace('"A"', '"B"')}, 'u').length, 1);
});

test('스토리 나만 보기: onlyMe 값은 true일 때만 남고, 서버 읽기 규칙이 다른 사람에게 막는다', async () => {
  const {cleanPost} = await import('../src/community.js');
  assert.equal(cleanPost({text:'a', onlyMe:true}).onlyMe, true);
  assert.equal('onlyMe' in cleanPost({text:'a', onlyMe:'yes'}), false);
  const fs = await import('node:fs');
  const sql = fs.readFileSync(new URL('../supabase/story-only-me.sql', import.meta.url), 'utf8');
  assert.match(sql, /create policy "posts read"[\s\S]*author = \(select auth\.uid\(\)\) or \(not hidden and \(data->>'onlyMe'\) is distinct from 'true'/);
  assert.match(sql, /media_visible[\s\S]*\(p\.data->>'onlyMe'\) is distinct from 'true'/);
  assert.match(sql, /p\.id = split_part\(replace\(storage\.filename\(path\), '~', '\.'\), '\.', 1\)/, '사진 경로의 새 파일 이름(. 구분)과 예전 ~ 형식 모두에서 글 id를 찾는다');
  const sec = fs.readFileSync(new URL('../supabase/security-2026-12-23.sql', import.meta.url), 'utf8');
  assert.match(sec, /create policy "posts read"[\s\S]*author = \(select auth\.uid\(\)\) or \(not hidden and \(data->>'onlyMe'\) is distinct from 'true'/);
  assert.match(sec, /media_visible[\s\S]*\(p\.data->>'onlyMe'\) is distinct from 'true'[\s\S]*split_part\(replace\(storage\.filename\(path\), '~', '\.'\), '\.', 1\)/);
  assert.match(sec, /check \(pg_column_size\(data\) <= 10485760\) not valid/, 'user_state 10MB 상한(기존 기록은 검사하지 않음)');
});
test('스토리 수정으로 사진을 바꾸면 새 판 경로로 올리고 예전 판 사진은 지운다', async () => {
  const JPG = 'data:image/jpeg;base64,' + Buffer.from('jpeg-bytes').toString('base64');
  const calls = [], ups = [];
  const rest = async (path, o = {}) => { calls.push({m:o.method || 'GET', path, body:o.body}); return []; };
  const c = createCommunity({rest, me:() => A, now:() => 0, setTimer:fn => { fn(); return 1; }, clearTimer:() => {}, sign:async paths => paths.map(p => ({path:p, url:'u'})), upload:async path => { ups.push(path); }});
  const base = {...emptySnapshot(), profiles:{me:{uid:'me', nick:'나'}}};
  const view = await c.fetchView(); const snap = mergeView(base, view); c.ready(view, snap); await c.flush();
  const s1 = structuredClone(snap); s1.feed.e1 = {id:'e1', author:ME, text:'사진 글', imgs:2, reactions:{}, joiners:{}, createdAt:5}; s1.media['e1~0'] = JPG; s1.media['e1~1'] = JPG;
  c.change(s1); await c.flush();
  assert.deepEqual(ups, [A + '/s/e1.0', A + '/s/e1.1']);
  const s2 = structuredClone(s1); s2.feed.e1 = {...s2.feed.e1, imgs:1, pv:1}; delete s2.media['e1~0']; delete s2.media['e1~1']; s2.media['e1~v1_0'] = JPG;
  calls.length = 0; ups.length = 0; c.change(s2); await c.flush();
  assert.deepEqual(ups, [A + '/s/e1.v1_0'], 'new photo goes to a new path');
  const del = calls.find(x => x.m === 'DELETE' && x.path === '/storage/v1/object/media');
  assert.deepEqual(del && del.body.prefixes, [A + '/s/e1.0', A + '/s/e1.1'], 'old photos are removed');
  assert.equal(cleanPost({text:'a', imgs:1, pv:3}).pv, 3);
});
test('events SQL: pg_cron 정합성 점검과 90일 지난 이벤트 파기 스케줄이 주석 없이 들어 있다', async () => {
  const fs = await import('node:fs');
  const sql = fs.readFileSync(new URL('../supabase/events.sql', import.meta.url), 'utf8');
  assert.match(sql, /create extension if not exists pg_cron;/);
  assert.match(sql, /select cron\.schedule\('daily-integrity', '0 19 \* \* \*', \$\$select public\.daily_integrity\(\)\$\$\);/);
  assert.match(sql, /select cron\.schedule\('events-retention-90d', '30 19 \* \* \*', \$\$delete from public\.events where received_at < now\(\) - interval '90 days'\$\$\);/);
  assert.match(sql, /delete from public\.events where received_at < now\(\) - interval '90 days';/, '실행할 때 90일 지난 행을 바로 정리');
  assert.match(sql, /create index if not exists events_received_at on public\.events \(received_at\)/);
  assert.doesNotMatch(sql, /^--\s*(?:create extension if not exists pg_cron|select cron\.schedule)/m, '스케줄이 주석 처리돼 있지 않다');
  assert.match(sql, /\(2\) 토스트 = 지급액|reverse_symmetry/, '정합성 점검 함수 본문은 그대로 유지');
});
test('integrity_issues 90일 파기: events.sql과 운영용 SQL에 인덱스·스케줄·즉시 삭제가 들어 있다', async () => {
  const fs = await import('node:fs');
  for (const f of ['events.sql', 'integrity-retention-2026-12-23.sql']){
    const sql = fs.readFileSync(new URL('../supabase/' + f, import.meta.url), 'utf8');
    assert.match(sql, /create index if not exists integrity_issues_run_at on public\.integrity_issues \(run_at\)/, f + ': run_at 인덱스');
    assert.match(sql, /select cron\.schedule\('integrity-issues-retention-90d', '30 19 \* \* \*', \$\$delete from public\.integrity_issues where run_at < now\(\) - interval '90 days'\$\$\);/, f + ': 90일 지난 정합성 점검 기록 파기 스케줄');
    assert.match(sql, /delete from public\.integrity_issues where run_at < now\(\) - interval '90 days';/, f + ': 실행할 때 90일 지난 행을 바로 정리');
    assert.doesNotMatch(sql, /^--\s*(?:create index if not exists integrity_issues_run_at|select cron\.schedule)/m, f + ': 파기 설정이 주석 처리돼 있지 않다');
  }
});
test('신고 메일 최소화 A안: reports_notify는 신고 번호·대상·사유·시각만 보내고 이메일·계정·글 내용을 읽지 않는다', async () => {
  const fs = await import('node:fs');
  for (const f of ['community-2.sql', 'reports-notify-2026-12-23.sql']){
    const sql = fs.readFileSync(new URL('../supabase/' + f, import.meta.url), 'utf8');
    const body = /create or replace function public\.reports_notify\(\)[\s\S]*?end \$\$;/.exec(sql)?.[0] || '';
    assert.ok(body, f + ' defines reports_notify');
    assert.match(body, /new\.id/, f + ': 신고 번호');
    assert.match(body, /new\.target_type/, f + ': 대상 종류');
    assert.match(body, /case when new\.target_type = 'user' then kind else new\.target_type \|\| ' ' \|\| new\.target_id end/, f + ': 계정 신고는 대상 id(계정 UUID)를 보내지 않고 스토리·답글만 id를 보낸다');
    assert.match(body, /new\.reason/, f + ': 신고 사유');
    assert.match(body, /new\.created_at at time zone 'Asia\/Seoul'/, f + ': 시각');
    assert.match(body, /reports 의 status 를 done/, f + ': 처리 안내');
    assert.doesNotMatch(body, /auth\.users|\.email\b/, f + ': 이메일 없음');
    assert.doesNotMatch(body, /public\.posts|public\.replies|profiles_pub|data->>'text'/, f + ': 글·답글 내용 없음');
    assert.doesNotMatch(body, /new\.reporter/, f + ': 신고자 계정 없음');
    assert.match(sql, /vault\.decrypted_secrets where name = 'resend_api_key'/, f + ': Vault 키 사용');
  }
});
