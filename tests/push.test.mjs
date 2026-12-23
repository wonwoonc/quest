import test from 'node:test';
import assert from 'node:assert/strict';
import {planReminders, leadOf} from '../src/remind.js';
import {createPushPlan} from '../src/push.js';

// 2026-11-26 08:00 KST (목요일)
const NOW = Date.parse('2026-11-25T23:00:00Z');
const snap = {mine:{
  q1:{kind:'quest', name:'영어 단어 30개', time:'09:00', remind:'08:50', days:[0,1,2,3,4,5,6]},
  q2:{kind:'quest', name:'달리기', time:'07:00', remind:'19:30', days:[0,1,2,3,4,5,6], timeOn:{'2026-11-26':'20:00'}},
  q3:{kind:'quest', name:'끝낸 일퀘', time:'10:00', remind:'09:55', days:[0,1,2,3,4,5,6], done:{'2026-11-26':1}},
  q4:{kind:'quest', name:'알림 안 정함', time:'11:00', days:[0,1,2,3,4,5,6]},
  q5:{kind:'quest', name:'보관함', time:'12:00', remind:'11:50', days:[0,1,2,3,4,5,6], active:false},
  q7:{kind:'quest', name:'월요일만', time:'09:00', remind:'08:00', repeat:{type:'weekly', days:[1]}},
  m1:{kind:'mission', name:'보고서 제출', due:'2026-11-26', time:'14:30', remind:'14:00', done:false},
  m2:{kind:'mission', name:'끝낸 미션', due:'2026-11-26', time:'15:00', remind:'14:50', done:true},
  m3:{kind:'mission', name:'시간 없는 미션', due:'2026-11-26', remind:'13:00', done:false},
  e1:{kind:'event', name:'치과', date:'2026-11-27', time:'10:00', remind:'09:00'},
  e2:{kind:'event', name:'하루 종일', date:'2026-11-27', time:'', remind:'08:00'},
  settings:{kind:'settings', push:true}}};

test('알림 목록: 알림 시각을 직접 정한 일퀘·미션·일정만, 그 시각에. 끝낸 것·보관·지난 시각·알림 안 정한 것은 빼기', () => {
  const rows = planReminders(snap, NOW, 10, 2), today = rows.filter(r => r.key.includes('2026-11-26'));
  assert.deepEqual(today.map(r => r.title), ['영어 단어 30개', '시간 없는 미션', '보고서 제출', '달리기']);
  assert.equal(today[0].fire_at, '2026-11-25T23:50:00.000Z', '08:50 KST');
  assert.equal(today[0].body, '일일 퀘스트 · 오전 9:00');
  assert.equal(today[1].body, '미션', '시간 없는 미션은 종류만');
  assert.equal(today[3].body, '일일 퀘스트 · 오후 8:00', '그날만 바꾼 시간');
  const tom = rows.filter(r => r.key.includes('2026-11-27')).map(r => r.title);
  assert.ok(tom.includes('치과') && tom.includes('하루 종일') && tom.includes('끝낸 일퀘'), '다음 날: 일정(종일도 알림 시각이 있으면), 매일 일퀘');
  assert.ok(!rows.some(r => r.title === '월요일만'), '목·금에는 없는 반복');
  assert.ok(!rows.some(r => r.title === '알림 안 정함'), '알림을 안 정하면 알리지 않음');
  assert.ok(!planReminders(snap, Date.parse('2026-11-25T23:55:00Z'), 10, 1).some(r => r.title === '영어 단어 30개'), '이미 지난 알림 시각은 빼기');
  assert.equal(leadOf(7), 10); assert.equal(leadOf(60), 60);
});

test('알림 몇 분 전(rb): 할 시간에서 빼서 알리고, 그날만 바꾼 시간·자정 넘김도 따라감. 시간이 없으면 remind 시각', () => {
  const sn = {mine:{
    a:{kind:'quest', name:'달리기', time:'07:00', rb:10, remind:'06:50', days:[0,1,2,3,4,5,6], timeOn:{'2026-11-26':'20:00'}},
    b:{kind:'mission', name:'보고서', due:'2026-11-26', time:'14:30', rb:0, remind:'14:00', done:false},
    c:{kind:'event', name:'새벽 기차', date:'2026-11-27', time:'00:10', rb:30},
    d:{kind:'mission', name:'시간 없음', due:'2026-11-26', rb:15, remind:'13:00', done:false}}};
  const r = planReminders(sn, NOW, 10, 2), f = (t, d) => r.find(x => x.title === t && x.key.includes(d)).fire_at;
  assert.equal(f('달리기', '2026-11-26'), '2026-11-26T10:50:00.000Z', '그날만 바꾼 20:00의 10분 전');
  assert.equal(f('달리기', '2026-11-27'), '2026-11-26T21:50:00.000Z', '평소 07:00의 10분 전');
  assert.equal(f('보고서', '2026-11-26'), '2026-11-26T05:30:00.000Z', '정시(rb 0)는 remind보다 우선');
  assert.equal(f('새벽 기차', '2026-11-27'), '2026-11-26T14:40:00.000Z', '00:10의 30분 전 = 전날 23:40 KST');
  assert.equal(f('시간 없음', '2026-11-26'), '2026-11-26T04:00:00.000Z', '시간이 없으면 remind 13:00');
});

test('알림 목록 올리기: 켠 계정만, 3초 모아서, 같은 목록은 다시 안 올림', async () => {
  const calls = []; let fire = null;
  const p = createPushPlan({rest:async (path, o) => { calls.push([path, o.body.rows.length]); }, setTimer:f => { fire = f; return 1; }, clearTimer:() => {}});
  p.plan(snap); p.plan(snap); await fire(); assert.equal(calls.length, 1); assert.equal(calls[0][0], '/rest/v1/rpc/set_push_plan'); assert.ok(calls[0][1] > 3);
  p.plan(snap); await fire(); assert.equal(calls.length, 1, '같은 목록');
  p.plan({...snap, mine:{...snap.mine, settings:{kind:'settings', push:false}}}); await fire(); assert.deepEqual(calls[1], ['/rest/v1/rpc/set_push_plan', 0], '끄면 빈 목록');
  const q = createPushPlan({rest:async () => { calls.push(['x']); }, setTimer:f => { fire = f; return 1; }, clearTimer:() => {}}); const n = calls.length;
  q.plan({...snap, mine:{...snap.mine, settings:{kind:'settings'}}}); await fire(); assert.equal(calls.length, n, '처음부터 꺼져 있으면 올리지 않음');
});
