import test from 'node:test';
import assert from 'node:assert/strict';
import {planReminders, leadOf} from '../src/remind.js';
import {createPush} from '../src/push.js';
import {message} from '../functions/api/push/tick.js';

// 2026-11-26 08:00 KST (목요일)
const NOW = Date.parse('2026-11-25T23:00:00Z');
const snap = {mine:{
  q1:{kind:'quest', name:'영어 단어 30개', time:'09:00', days:[0,1,2,3,4,5,6]},
  q2:{kind:'quest', name:'달리기', time:'07:00', days:[0,1,2,3,4,5,6], timeOn:{'2026-11-26':'20:00'}},
  q3:{kind:'quest', name:'끝낸 일퀘', time:'10:00', days:[0,1,2,3,4,5,6], done:{'2026-11-26':1}},
  q4:{kind:'quest', name:'못 함', time:'11:00', days:[0,1,2,3,4,5,6], skip:{'2026-11-26':1}},
  q5:{kind:'quest', name:'보관함', time:'12:00', days:[0,1,2,3,4,5,6], active:false},
  q6:{kind:'quest', name:'시간 없음', days:[0,1,2,3,4,5,6]},
  q7:{kind:'quest', name:'월요일만', time:'09:00', repeat:{type:'weekly', days:[1]}},
  m1:{kind:'mission', name:'보고서 제출', due:'2026-11-26', time:'14:30', done:false},
  m2:{kind:'mission', name:'끝낸 미션', due:'2026-11-26', time:'15:00', done:true},
  e1:{kind:'event', name:'치과', date:'2026-11-27', time:'10:00'},
  e2:{kind:'event', name:'하루 종일', date:'2026-11-27', time:''},
  settings:{kind:'settings', push:true, pushLead:10}}};

test('알림 목록: 오늘 할 시간 정한 일퀘·미션·일정만, 미리 알림만큼 먼저, 끝낸 것·못 함·보관·지난 시각은 빼기', () => {
  const rows = planReminders(snap, NOW, 10, 2), today = rows.filter(r => r.key.includes('2026-11-26'));
  assert.deepEqual(today.map(r => r.title), ['영어 단어 30개', '보고서 제출', '달리기']);
  assert.equal(today[0].fire_at, '2026-11-25T23:50:00.000Z', '09:00 KST - 10분');
  assert.equal(today[0].body, '10분 뒤 · 일일 퀘스트 · 오전 9:00');
  assert.equal(today[2].body, '10분 뒤 · 일일 퀘스트 · 오후 8:00', '그날만 바꾼 시간');
  const tom = rows.filter(r => r.key.includes('2026-11-27')).map(r => r.title);
  assert.ok(tom.includes('치과') && !tom.includes('하루 종일') && tom.includes('끝낸 일퀘'), '다음 날: 일정, 매일 일퀘');
  assert.ok(!rows.some(r => r.title === '월요일만'), '목·금에는 없는 반복');
  assert.ok(!planReminders(snap, Date.parse('2026-11-25T23:55:00Z'), 10, 1).some(r => r.title === '영어 단어 30개'), '이미 지난 알림 시각은 빼기');
  assert.equal(planReminders(snap, NOW, 0, 1)[0].body, '지금 · 일일 퀘스트 · 오전 9:00');
  assert.equal(leadOf(7), 10); assert.equal(leadOf(60), 60);
  assert.notEqual(planReminders(snap, NOW, 0, 1)[0].key, planReminders(snap, NOW, 10, 1)[0].key, '미리 알림을 바꾸면 새 알림');
});

test('알림 묶음 문구: 같은 분에 여러 개면 "외 N개"', () => {
  assert.equal(message([{title:'A', body:'b', fire_at:'2026-11-26T00:50:00Z'}]).title, 'A');
  assert.equal(message([{title:'B', body:'x', fire_at:'2026-11-26T00:51:00Z'}, {title:'A', body:'y', fire_at:'2026-11-26T00:50:00Z'}, {title:'C', body:'z', fire_at:'2026-11-26T00:52:00Z'}]).title, 'A 외 2개');
});

test('알림 목록 올리기: 켠 계정만, 3초 모아서, 같은 목록은 다시 안 올림', async () => {
  const calls = []; let fire = null;
  const p = createPush({rest:async (path, o) => { calls.push([path, o.body.rows.length]); }, me:() => 'u', host:{}, setTimer:f => { fire = f; return 1; }, clearTimer:() => {}});
  p.plan(snap); p.plan(snap); await fire(); assert.equal(calls.length, 1); assert.equal(calls[0][0], '/rest/v1/rpc/set_push_plan'); assert.ok(calls[0][1] > 3);
  p.plan(snap); await fire(); assert.equal(calls.length, 1, '같은 목록');
  p.plan({...snap, mine:{...snap.mine, settings:{kind:'settings', push:false}}}); await fire(); assert.deepEqual(calls[1], ['/rest/v1/rpc/set_push_plan', 0], '끄면 빈 목록');
  assert.equal(await createPush({rest:async () => {}, me:() => 'u', host:{navigator:{}}}).state(), 'unsupported');
});
