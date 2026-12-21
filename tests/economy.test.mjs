import test from 'node:test';
import assert from 'node:assert/strict';
import {createStorage,emptySnapshot,clone,parseBackup} from '../src/storage.js';
import {createAPI} from '../src/runtime.js';
import {TIERS,activityReward,balances,economySummary,koreaDate,weekOf,levelStart,levelNeed,economyLevel,goalEligibility,CATALOG,migrateEconomy,GUIDE_REWARDS,DAILY_COINS as DC,TASK_COINS as TC,goalReward,goalSpan,GOAL_SPAN,CREATE_REWARD as CR,JOURNAL_REWARD as JR,FIRST_DONE_COINS as F,WEEKLY_BONUS} from '../src/economy.js';
assert.deepEqual(WEEKLY_BONUS,[],'주간 활동 보너스 없음');
// Shop catalog is intentionally empty in the product; these fixture items exercise the purchase engine.
const FIXTURES=[{id:'frame-leaf',type:'frame',name:'테스트 테두리',cost:30,style:'leaf'},{id:'bg-night',type:'background',name:'테스트 배경',cost:500,style:'night'},{id:'frame-level',type:'frame',name:'성장 테두리',style:'growth'}];
const withFixtures = fn => async () => { CATALOG.splice(0, CATALOG.length, ...FIXTURES); try { await fn(); } finally { CATALOG.length = 0; } };
function setup({xp=0,gold=0,state=emptySnapshot(),guide=false}={}){
  let time=Date.parse('2026-11-02T03:00:00Z'),i=0;const map=new Map();let fail=false;
  const driver={getItem:k=>map.get(k)??null,setItem:(k,v)=>{if(fail)throw new Error('quota');map.set(k,v);},removeItem:k=>map.delete(k)};
  if(!state.profiles.me)state.profiles.me={uid:'me',nick:'경제',stats:{xp,gold}};
  const storage=createStorage({driver,now:()=>time});storage.save(state);
  const api=createAPI({state,storage,id:()=>`id${++i}`,now:()=>time});
  // 첫 게임 단계 보상은 전용 테스트에서 본다. 다른 금액 테스트에서는 이미 끝난 상태로 둔다.
  if(!guide&&!state.economy){migrateEconomy(state,time,'me');state.economy.guide=Object.fromEntries(['main','mission','daily','reward','done','buy','all'].map(k=>[k,'pre']));storage.save(state);}
  return {state,storage,api,at:d=>{time=Date.parse(d+'T03:00:00Z');},time:t=>{time=t;},fail:v=>{fail=v;}};
}
const putTask=(h,id,lv='normal',projectId=null,done=true)=>h.api.putMine(id,{kind:'mission',name:id,lv,projectId,done});
const goal=(id,parentId=null)=>({owner:'me',title:id,end:'2027-01-01',status:'active',...(parentId?{parentId}:{})});
const delta=(r,xp,coins)=>{assert.equal(r.xp,xp);assert.equal(r.coins,coins);};
const M=d=>goalReward('main',d),SB=d=>goalReward('sub',d);
test('Korean midnight, Monday weekly anchor and level thresholds',()=>{
  assert.equal(koreaDate(Date.parse('2026-11-01T14:59:59Z')),'2026-11-01');
  assert.equal(koreaDate(Date.parse('2026-11-01T15:00:00Z')),'2026-11-02');
  assert.equal(weekOf('2026-11-08'),'2026-11-02');assert.equal(weekOf('2026-11-09'),'2026-11-09');
  for(let L=1;L<=100;L++){assert.equal(economyLevel(levelStart(L)).L,L);if(L>1)assert.equal(economyLevel(levelStart(L)-1).L,L-1);}
});
for(const [i,lv] of TIERS.entries())for(const kind of ['quest','mission'])test(`${kind} ${lv} exact tier values`,async()=>{
  const h=setup();const r=kind==='quest'?await h.api.putMine('q',{kind,name:'q',lv,done:{'2026-11-02':1}}):await putTask(h,'t',lv);
  const xp=(kind==='quest'?[1,2,3,4,5]:[2,4,6,8,10])[i],coins=(kind==='quest'?DC:TC)[i];
  delta(r,xp,coins+F);assert.deepEqual(activityReward(kind,lv),{xp,coins});
});
test('daily caps (policy 3): 15 missions and 10 daily quests pay per Korean day, then 0; undo frees a slot, re-check over the cap restores 0, next day resets',async()=>{
  const h=setup();for(let i=0;i<20;i++){
    delta(await putTask(h,'epic'+i,'epic'),i<15?10:0,i<15?TC[4]+(i===0?F:0):0);
    delta(await h.api.putMine('daily'+i,{kind:'quest',lv:'epic',done:{'2026-11-02':1}}),i<10?5:0,i<10?DC[4]:0);
  }
  assert.equal(h.state.economy.events.at(-1).rule,'daily_cap');
  delta(await h.api.putMine('journal',{kind:'diary',date:'2026-11-02'}),2,JR.coins);
  const q=economySummary(h.state,Date.parse('2026-11-02T03:00:00Z'));assert.equal(q.dailyXP,15*10+10*5+2);assert.equal(q.dailyCoins,15*TC[4]+10*DC[4]+JR.coins);assert.equal(q.gold,15*TC[4]+10*DC[4]+JR.coins+F);
  assert.ok(q.dailyCoins>=4000,'한도를 모두 가장 어렵게 채운 날의 활동 코인(정책 5: 경험치 1당 20코인)');
  delta(await h.api.putMine('epic0',{...h.state.mine.epic0,done:false}),-10,-(TC[4]+F));
  delta(await h.api.putMine('epic0',{...h.state.mine.epic0,done:true,lv:'tiny'}),10,TC[4]+F);
  delta(await h.api.putMine('epic5',{...h.state.mine.epic5,done:false}),-10,-TC[4]);
  delta(await putTask(h,'new','epic'),10,TC[4]);
  delta(await h.api.putMine('epic5',{...h.state.mine.epic5,done:true}),0,0); // 취소했다 다시 체크해도 한도를 넘지 못한다
  h.at('2026-11-03');delta(await putTask(h,'tomorrow','epic'),10,TC[4]);
  delta(await h.api.putMine('daily-next',{kind:'quest',lv:'epic',done:{'2026-11-03':1}}),5,DC[4]);
});
test('difficulty changes never recalculate; reversal and restoration use original amounts across dates',async()=>{
  const h=setup();await putTask(h,'a','tiny');delta(await h.api.putMine('a',{...h.state.mine.a,lv:'epic'}),0,0);
  delta(await h.api.putMine('a',{...h.state.mine.a,done:false}),-2,-(TC[0]+F));
  h.at('2026-11-03');delta(await h.api.putMine('a',{...h.state.mine.a,done:true}),2,TC[0]+F);
  assert.equal(economySummary(h.state,Date.parse('2026-11-03T03:00:00Z')).dailyXP,0);assert.equal(balances(h.state).gold,TC[0]+F);
});
test('deleting a done mission reverses it, recreating restores only the original; diary deletion keeps growth',async()=>{
  const h=setup();delta(await putTask(h,'a'),6,TC[2]+F);delta(await h.api.delMine('a'),-6,-(TC[2]+F));
  delta(await putTask(h,'a'),6,TC[2]+F);assert.equal(balances(h.state).xp,6);assert.equal(balances(h.state).raw,TC[2]+F);
  delta(await h.api.putMine('d',{kind:'diary',date:'2026-11-02',text:'private'}),2,JR.coins);
  await h.api.delMine('d');delta(await h.api.putMine('other-d',{kind:'diary',date:'2026-11-02'}),0,0);
});
test('journal once per date, private/public equality, no historical/future journal payout',async()=>{
  const h=setup();delta(await h.api.putMine('d',{kind:'diary',date:'2026-11-02'}),2,JR.coins);
  delta(await h.api.putMine('d',{...h.state.mine.d,text:'changed'}),0,0);
  delta(await h.api.addPost({text:'share',ref:{type:'diary',id:'d'}}),0,0);
  delta(await h.api.putMine('past',{kind:'diary',date:'2026-11-01'}),0,0);
  delta(await h.api.putMine('future',{kind:'diary',date:'2026-11-03'}),0,0);
});
test('social operations never reward XP or coins',async()=>{
  const h=setup();delta(await h.api.saveProfile({nick:'changed'}),0,0);delta(await h.api.addPost({text:'hello'}),0,0);
  delta(await h.api.addReply('id1','reply'),0,0);delta(await h.api.like('id1',true),0,0);delta(await h.api.likeReply('id2',true),0,0);delta(await h.api.follow('someone',true),0,0);delta(await h.api.join('id1'),0,0);
});
test('main quest creation pays only for the very first main quest (immediately); later mains and all stages pay no creation reward',async()=>{
  const h=setup();delta(await h.api.putProject('main',goal('main')),4,CR.main.coins);
  delta(await h.api.putProject('main2',goal('main2')),0,0);
  for(const id of ['sub1','sub2','sub3'])delta(await h.api.putProject(id,goal(id,'main')),0,0);
  await h.api.delProject('main');h.at('2026-11-09');delta(await h.api.putProject('recreated',goal('main')),0,0);
  delta(await h.api.putProject('fresh',goal('fresh')),0,0); // 첫 메인 퀘스트를 지워도 다시 받지 않는다
  await h.api.putProject('st',goal('st','fresh'));await putTask(h,'tf','tiny','st');
  delta(await h.api.putProject('st',{...h.state.projects.st,status:'done'}),SB(1).xp,SB(1).coins);
  delta(await h.api.putProject('st',{...h.state.projects.st,status:'active'}),-SB(1).xp,-SB(1).coins);
  delta(await h.api.putProject('st',{...h.state.projects.st,status:'done'}),SB(1).xp,SB(1).coins);
});
test('deleting the first main quest takes its creation reward back; stages deleted before completion pay and take nothing',async()=>{
  const h=setup();delta(await h.api.putProject('main',goal('main')),4,CR.main.coins);delta(await h.api.putProject('sub',goal('sub','main')),0,0);
  delta(await h.api.delProject('sub'),0,0);delta(await h.api.delProject('main'),-4,-CR.main.coins);
  assert.equal(balances(h.state).xp,0);
  delta(await h.api.putProject('again',goal('main')),0,0);
  delta(await h.api.delProject('again'),0,0);
});
test('Q-B03: an empty main quest or empty stage can be marked achieved but pays 0 (gate_failed); later real progress still pays once',async()=>{
  const h=setup();await h.api.putProject('g',goal('g'));await h.api.putProject('s',goal('s','g'));const base=balances(h.state).xp;
  delta(await h.api.putProject('s',{...h.state.projects.s,status:'done'}),0,0);assert.equal(h.state.economy.events.at(-1).rule,'gate_failed');
  delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),0,0);assert.equal(h.state.economy.events.at(-1).rule,'gate_failed');
  for(let i=0;i<10;i++){await h.api.putProject('g',{...h.state.projects.g,status:'active'});delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),0,0);}
  assert.equal(balances(h.state).xp,base,'achieve loops never grow XP');
  await h.api.putProject('g',{...h.state.projects.g,status:'active'});await putTask(h,'t','tiny','g');
  delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),M(1).xp,M(1).coins);
});
test('invalid creation has zero payout, existing/imported goals never get creation reward on edit',async()=>{
  const state=emptySnapshot();state.projects.old={id:'old',...goal('old')};const h=setup({state});
  delta(await h.api.putProject('old',{...state.projects.old,title:'edited'}),0,0);
  delta(await h.api.putProject('invalid',{owner:'me',title:'no deadline'}),0,0);
  delta(await h.api.putProject('orphan',goal('orphan','missing')),0,0);
});
test('goal activity history tracks distinct task and metric dates without gating eligibility',async()=>{
  const h=setup();await h.api.putProject('g',{...goal('g'),metric:{start:0,target:10}});await h.api.putProject('s',goal('s','g'));
  await putTask(h,'t1','tiny','s');await putTask(h,'t2','tiny','s');assert.equal(goalEligibility(h.state,h.state.projects.g).days,1);
  h.at('2026-11-03');await h.api.putMine('ml',{kind:'mlog',projectId:'g',logs:[{v:0,at:1}]});assert.equal(goalEligibility(h.state,h.state.projects.g).days,1);
  await h.api.putMine('ml',{kind:'mlog',projectId:'g',logs:[{v:0,at:1},{v:1,at:2},{v:1,at:3}]});assert.equal(goalEligibility(h.state,h.state.projects.g).days,2);
  h.at('2026-11-04');await h.api.addPost({ref:{id:'s'},value:2,text:'metric'});assert.equal(goalEligibility(h.state,h.state.projects.g).days,3);
  delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),M(3).xp,M(3).coins);
  await h.api.putProject('g',{...h.state.projects.g,status:'active'});delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),M(3).xp,M(3).coins); // restore, not a new lifetime issue
  assert.equal(h.state.economy.events.filter(r=>r.type==='issue'&&r.source===JSON.stringify(['goal','g'])).length,1);
});
test('manual goal completion without activity pays 0; after real activity it pays once and repeat transitions restore the original claim',async()=>{
  const h=setup();await h.api.putProject('g',goal('g'));assert.equal(goalEligibility(h.state,h.state.projects.g).eligible,true);assert.equal(goalEligibility(h.state,h.state.projects.g).gate,false);
  delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),0,0);assert.equal(h.state.projects.g.status,'done');
  await h.api.putProject('g',{...h.state.projects.g,status:'active'});for(const [i,d] of ['2026-11-02','2026-11-03','2026-11-04'].entries()){h.at(d);await putTask(h,'t'+i,'tiny','g');}
  delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),M(3).xp,M(3).coins);
  assert.equal(h.state.economy.events.filter(r=>r.type==='issue'&&r.source===JSON.stringify(['goal','g'])).length,1);
});
test('daily caps: stages and main quests pay 3 each per Korean day; the next day pays again',async()=>{
  const h=setup();for(const g of ['g','g2','g3','g4','g5'])await h.api.putProject(g,goal(g));
  for(let i=0;i<5;i++)await h.api.putProject('s'+i,goal('s'+i,'g'));
  for(let i=0;i<5;i++)await putTask(h,'t'+i,'tiny','s'+i);for(const g of ['g2','g3','g4','g5'])await putTask(h,'o'+g,'tiny',g);
  for(let i=0;i<4;i++)delta(await h.api.putProject('s'+i,{...h.state.projects['s'+i],status:'done'}),i<3?SB(1).xp:0,i<3?SB(1).coins:0);
  for(const g of ['g','g2','g3'])delta(await h.api.putProject(g,{...h.state.projects[g],status:'done'}),M(1).xp,M(1).coins);
  delta(await h.api.putProject('g4',{...h.state.projects.g4,status:'done'}),0,0);
  h.at('2026-11-03');delta(await h.api.putProject('s4',{...h.state.projects.s4,status:'done'}),SB(2).xp,SB(2).coins);delta(await h.api.putProject('g5',{...h.state.projects.g5,status:'done'}),M(2).xp,M(2).coins);
});
test('extending the deadline never grows the reward: the span stops at the first deadline (shortening still counts)',async()=>{
  const h=setup();h.at('2026-10-01');await h.api.putProject('g',{...goal('g'),end:'2026-10-14'});await putTask(h,'t','tiny','g');
  await h.api.putProject('g',{...h.state.projects.g,end:'2026-12-31'}); // 연장
  h.at('2026-11-30');assert.equal(goalSpan(h.state,h.state.projects.g,Date.parse('2026-11-30T03:00:00Z')),14,'처음 마감일(10-14)까지만');
  delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),M(14).xp,M(14).coins);
  const k=setup();k.at('2026-10-01');await k.api.putProject('n',{...goal('n'),end:'2026-12-31'});await putTask(k,'t','tiny','n');await k.api.putProject('n',{...k.state.projects.n,end:'2026-10-10'}); // 앞당김
  assert.equal(goalSpan(k.state,k.state.projects.n,Date.parse('2026-11-30T03:00:00Z')),10);
});
test('no weekly activity bonus (removed 2026-11-23): 5 active days pay only the missions; an old weekly claim is kept, never reversed',async()=>{
  const h=setup();for(let i=0;i<5;i++){h.at(`2026-11-0${i+2}`);delta(await putTask(h,'t'+i,'tiny'),2,TC[0]+(i===0?F:0));}
  assert.equal(economySummary(h.state,Date.parse('2026-11-06T03:00:00Z')).weeklyDays,5);assert.equal(h.state.economy.events.filter(r=>r.kind==='weekly').length,0);
  const src=JSON.stringify(['weekly','2026-10-26',3]);h.state.economy.claims[src]={xp:60,coins:30,active:true,kind:'weekly',date:'2026-10-27',week:'2026-10-26',projects:[]};
  h.at('2026-11-09');delta(await h.api.putMine('t4',{...h.state.mine.t4,done:false}),-2,-TC[0]);assert.equal(h.state.economy.claims[src].active,true,'예전 보너스는 그대로');
});
test('rest is free planned, nonactivity and unrewarded; no retro rest after activity',async()=>{
  const h=setup();delta(await h.api.putMine('rest',{kind:'rest',days:{'2026-11-02':1,'2026-11-03':1}}),0,0);
  delta(await putTask(h,'rest-task'),0,0);assert.equal(economySummary(h.state).weeklyDays,0);
  h.at('2026-11-04');await putTask(h,'activity');await assert.rejects(h.api.putMine('rest',{kind:'rest',days:{'2026-11-04':1}}),/이미 활동/);
  await assert.rejects(h.api.putMine('rest',{kind:'rest',days:{'2026-11-01':1}}),/오늘 이후/);
});
test('migration exact baseline once, non-5 legacy balances, old purchases retained, no retro first/weekly/milestones',async()=>{
  const state=emptySnapshot();state.profiles.me={uid:'me',stats:{xp:123,gold:37}};state.mine.old={id:'old',kind:'mission',done:true};state.mine.restbuy={id:'restbuy',kind:'buy',rewardId:'rest',cost:300};
  const h=setup({state});delta(await h.api.initEconomy(),0,0);assert.equal(balances(state).xp,123);assert.equal(balances(state).gold,37);assert.equal(state.economy.inventory['frame-level'],undefined);assert.equal(state.economy.purchases.restbuy.legacy,true);
  delta(await putTask(h,'new','tiny'),2,TC[0]);const saved=clone(state);await h.api.initEconomy();assert.equal(state.economy.events.filter(r=>r.type==='baseline').length,1);assert.deepEqual(parseBackup(h.storage.export(state)).economy,state.economy);assert.equal(saved.economy.version,1);
});
test('fallback legacy arithmetic is frozen, not new tier arithmetic',async()=>{
  const state=emptySnapshot();state.mine.q={id:'q',kind:'quest',lv:'normal',done:{'2026-11-01':1}};state.mine.t={id:'t',kind:'mission',done:true,lv:'hard'};state.mine.d={id:'d',kind:'diary'};
  const h=setup({state,guide:true});delete state.profiles.me.stats;await h.api.initEconomy();assert.equal(balances(state).xp,40);assert.equal(balances(state).gold,40);
});
test('coin debt displayed separately and future earnings offset; purchase cannot overdraft',async()=>{
  const c0=TC[0]+F,h=setup();await putTask(h,'t','tiny');await h.api.putMine('r',{kind:'reward',name:'reward',cost:c0});await h.api.redeem('r','purchase');await h.api.purchaseAction('purchase','use');
  await h.api.putMine('t',{...h.state.mine.t,done:false});assert.equal(balances(h.state).raw,-c0);assert.equal(balances(h.state).gold,0);assert.equal(balances(h.state).debt,c0);
  await assert.rejects(h.api.redeem('r','bad'),/부족/);await putTask(h,'offset','epic');await putTask(h,'offset2','epic');assert.equal(balances(h.state).debt,0);assert.equal(balances(h.state).gold,2*TC[4]-c0);
});
test('personal price validation, planned cancellation only, hiding and deletion never refund',async()=>{
  const h=setup({gold:100});for(const cost of [0,7.5,-5,NaN,'7'])await assert.rejects(h.api.putMine('bad',{kind:'reward',name:'bad',cost}));
  await h.api.putMine('ok1',{kind:'reward',name:'ok',cost:1});await h.api.putMine('ok7',{kind:'reward',name:'ok',cost:7});await h.api.delMine('ok1');await h.api.delMine('ok7');
  await h.api.putMine('r',{kind:'reward',name:'r',cost:25});delta(await h.api.redeem('r','a'),0,-25);delta(await h.api.purchaseAction('a','cancel'),0,25);await assert.rejects(h.api.purchaseAction('a','cancel'));
  await h.api.redeem('r','b');await h.api.purchaseAction('b','use');await assert.rejects(h.api.purchaseAction('b','cancel'));delta(await h.api.purchaseAction('b','hide'),0,0);delta(await h.api.delMine('b'),0,0);assert.equal(balances(h.state).gold,75);
  await assert.rejects(h.api.putMine('a',{...h.state.mine.a,state:'planned'}),/전용 명령/);
});
test('personal once, daily and weekly limits include hidden/used purchases and survive reward edits',async()=>{
  const h=setup({gold:1000});await h.api.putMine('once',{kind:'reward',name:'one',cost:5,repeat:'once'});await h.api.redeem('once','o');await h.api.purchaseAction('o','hide');await assert.rejects(h.api.redeem('once','o2'),/1회/);
  await h.api.putMine('r',{kind:'reward',name:'limited',cost:5,dailyLimit:1,weeklyLimit:2});await h.api.redeem('r','a');await assert.rejects(h.api.redeem('r','b'),/일일/);h.at('2026-11-03');await h.api.redeem('r','b');h.at('2026-11-04');await assert.rejects(h.api.redeem('r','c'),/주간/);h.at('2026-11-09');await h.api.redeem('r','c');
});
test('legacy direct buy path charges canonical reward price, cannot inject free buys',async()=>{
  const h=setup({gold:100});await h.api.putMine('r',{kind:'reward',name:'r',cost:30});delta(await h.api.putMine('buy',{kind:'buy',rewardId:'r',cost:5}),0,-30);assert.equal(h.state.mine.buy.cost,30);
  await assert.rejects(h.api.putMine('rest-ticket',{kind:'buy',rewardId:'rest',cost:5}),/보상을 찾을/);
});
test('style purchase, apply, transactional 10min refund removes inventory and equipment, one cancel per item',withFixtures(async()=>{
  const h=setup({gold:2000});await h.api.buyStyle('frame-leaf','a');await h.api.equip('frame-leaf');assert.equal(h.state.economy.equipped.frame,'frame-leaf');
  await assert.rejects(h.api.buyStyle('frame-leaf','dup'));delta(await h.api.purchaseAction('a','cancel'),0,30);assert.equal(h.state.economy.inventory['frame-leaf'],undefined);assert.equal(h.state.economy.equipped.frame,undefined);
  await h.api.buyStyle('frame-leaf','b');await assert.rejects(h.api.purchaseAction('b','cancel'),/상품당/);
  await h.api.buyStyle('bg-night','c');h.time(Date.parse('2026-11-02T03:10:01Z'));await assert.rejects(h.api.purchaseAction('c','cancel'),/10분/);
}));
test('level cosmetics persist after XP correction, no duplicate milestone issue; selection only once',withFixtures(async()=>{
  const h=setup({xp:levelStart(2)-2});await putTask(h,'up','tiny');assert.ok(h.state.economy.inventory['frame-level']);await h.api.putMine('up',{...h.state.mine.up,done:false});assert.ok(h.state.economy.inventory['frame-level']);await h.api.putMine('up',{...h.state.mine.up,done:true});assert.equal(h.state.economy.events.filter(r=>r.type==='milestone'&&r.level===2).length,1);
  const g=setup({xp:levelStart(15)-2});await putTask(g,'up','tiny');await g.api.chooseMilestone(15,'frame-leaf');await assert.rejects(g.api.chooseMilestone(15,'bg-night'));assert.ok(g.state.economy.inventory['frame-leaf']);
}));
test('quota rollback covers task + events + first bonus, purchase/refund/equipment without partial changes',withFixtures(async()=>{
  const h=setup({gold:1000});await h.api.initEconomy();let before=clone(h.state);h.fail(true);await assert.rejects(putTask(h,'fail'));assert.deepEqual(h.state,before);h.fail(false);
  await h.api.buyStyle('frame-leaf','a');await h.api.equip('frame-leaf');before=clone(h.state);h.fail(true);await assert.rejects(h.api.purchaseAction('a','cancel'));assert.deepEqual(h.state,before);
}));
test('append-only event prefixes preserved across normal writes and reload',async()=>{
  const h=setup();await putTask(h,'a');const prefix=clone(h.state.economy.events);await h.api.putMine('a',{...h.state.mine.a,done:false});assert.deepEqual(h.state.economy.events.slice(0,prefix.length),prefix);
  const saved=h.storage.load(),fresh=createAPI({state:saved,storage:h.storage,id:()=> 'unused',now:()=>Date.parse('2026-11-03T03:00:00Z')});delta(await fresh.putMine('a',{...saved.mine.a,done:true}),6,TC[2]+F);assert.equal(saved.economy.events.filter(r=>r.type==='baseline').length,1);
});
test('catalog prices are multiples of five; new event increments are whole numbers',async()=>{const h=setup();for(const lv of TIERS)await putTask(h,lv,lv);assert.ok(CATALOG.filter(x=>x.cost).every(x=>x.cost%5===0));assert.ok(h.state.economy.events.every(r=>Number.isInteger(r.xp)&&Number.isInteger(r.coins)));});
test('migration quota failure does not stamp baseline or lose old records',async()=>{
  const state=emptySnapshot();state.mine.old={id:'old',kind:'mission',done:true};const h=setup({state,guide:true});const before=clone(state);h.fail(true);await assert.rejects(h.api.initEconomy(),/quota/);assert.deepEqual(state,before);assert.equal(h.storage.load().economy,undefined);h.fail(false);await h.api.initEconomy();assert.equal(state.economy.events.filter(r=>r.type==='baseline').length,1);
});
test('empty migration never invents profile or activity',async()=>{const h=setup();delete h.state.profiles.me;await h.api.initEconomy();assert.deepEqual(h.state.profiles,{});assert.deepEqual(h.state.mine,{});assert.deepEqual(h.state.projects,{});assert.equal(balances(h.state).xp,0);});
test('future habits reject atomically while undo never limits new sources',async()=>{
  const h=setup();await h.api.initEconomy();const before=clone(h.state);await assert.rejects(h.api.putMine('q',{kind:'quest',done:{'2026-11-03':1}}),/미래/);assert.deepEqual(h.state,before);
  for(let i=0;i<3;i++)await putTask(h,'t'+i,'epic');await h.api.putMine('t0',{...h.state.mine.t0,done:false});delta(await putTask(h,'new','epic'),10,TC[4]);
});
test('rest cancellation never promotes prior resting completion into weekly activity',async()=>{
  const h=setup();await h.api.putMine('rest',{kind:'rest',days:{'2026-11-02':1}});await putTask(h,'t');await h.api.putMine('rest',{kind:'rest',days:{}});assert.equal(economySummary(h.state,Date.parse('2026-11-02T03:00:00Z')).weeklyDays,0);await h.api.putMine('t',{...h.state.mine.t,done:false});delta(await h.api.putMine('t',{...h.state.mine.t,done:true}),0,0);
});
test('purchase simultaneous attempts serialize through the snapshot and cannot overspend',async()=>{const h=setup({gold:35});await h.api.putMine('r',{kind:'reward',name:'r',cost:30});const results=await Promise.allSettled([h.api.redeem('r','a'),h.api.redeem('r','b')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(balances(h.state).gold,5);});

test('level 99, 100 and huge XP preserve curve, bounded milestones and accumulating total XP',async()=>{
  assert.equal(levelStart(100),levelStart(99)+levelNeed(99));assert.ok(levelStart(100)>50000&&levelStart(100)<70000,'Lv100 약 6만 XP');
  assert.deepEqual(economyLevel(levelStart(100)-1),{L:99,cur:levelNeed(99)-1,need:levelNeed(99),pct:(levelNeed(99)-1)/levelNeed(99)*100});
  assert.equal(levelStart(2),20,'첫날 바로 Lv2');assert.ok(levelStart(10)<1000,'Lv10까지 1,000 XP 미만');
  for(const xp of [levelStart(100),levelStart(100)+1,Number.MAX_SAFE_INTEGER])assert.deepEqual(economyLevel(xp),{L:100,cur:0,need:0,pct:100});
  const h=setup({xp:levelStart(100)-2});await h.api.initEconomy();delta(await putTask(h,'reach','tiny'),2,TC[0]+F);
  assert.equal(balances(h.state).L,100);assert.ok(h.state.economy.milestones['[100]']);
  const prefix=clone(h.state.economy.milestones);delta(await putTask(h,'beyond','epic'),10,TC[4]);
  assert.equal(balances(h.state).xp,levelStart(100)+10);assert.deepEqual(h.state.economy.milestones,prefix);
  const imported=setup({xp:Number.MAX_SAFE_INTEGER});await imported.api.initEconomy();
  assert.equal(balances(imported.state).xp,Number.MAX_SAFE_INTEGER);assert.equal(Object.keys(imported.state.economy.milestones).length,22);
  assert.ok(Object.keys(imported.state.economy.milestones).every(k=>JSON.parse(k)[0]<=100));
  assert.equal(imported.state.economy.events.length,1);assert.deepEqual(imported.state.economy.inventory,{});
});
test('version 1 ledger amounts including partial and zero claims survive import, undo and recomplete',async()=>{
  const seed=setup();await seed.api.initEconomy();const state=clone(seed.state),date='2026-11-02';
  const original=[['old-task','task',8,15],['partial','task',3,0],['zero','task',0,0],['daily','habit',5,10],['g','mainDone',0,0]]; // 합계 16 XP: Lv2(20) 전
  for(const [id,kind,xp,coins] of original){
    const source=JSON.stringify(kind==='habit'?['habit',id,date]:[kind==='mainDone'?'goal':'task',id]);
    state.economy.claims[source]={kind,xp,coins,active:true,date,week:date,daily:kind!=='mainDone',projects:[]};
    state.economy.events.push({seq:state.economy.events.length+1,at:Date.parse(date+'T03:00:00Z'),date,type:'issue',source,xp,coins});
    if(kind==='mainDone')state.projects[id]={id,...goal(id),status:'done'};
    else state.mine[id]={id,kind:kind==='habit'?'quest':'mission',lv:'normal',done:kind==='habit'?{[date]:1}:true};
  }
  state.economy.claims.first={kind:'first',xp:0,coins:0,active:true,date,baseline:true};
  const h=setup({state:parseBackup(JSON.stringify(state))}),prefix=clone(state.economy.events);await h.api.initEconomy();
  assert.deepEqual(h.state.economy.events,prefix);h.at('2026-11-09');
  for(const [id,kind,xp,coins] of original){
    if(kind==='mainDone'){
      delta(await h.api.putProject(id,{...h.state.projects[id],status:'active'}),0-xp,0-coins);
      delta(await h.api.putProject(id,{...h.state.projects[id],status:'done'}),xp,coins);
    }else{
      delta(await h.api.putMine(id,{...h.state.mine[id],lv:'epic',done:kind==='habit'?{}:false}),0-xp,0-coins);
      delta(await h.api.putMine(id,{...h.state.mine[id],done:kind==='habit'?{[date]:1}:true}),xp,coins);
    }
  }
  delta(await putTask(h,'new','normal'),6,TC[2]);
  assert.deepEqual(h.state.economy.events.slice(0,prefix.length),prefix);
  assert.equal(h.state.economy.claims['["task","new"]'].policyVersion,5);
  assert.equal(h.state.economy.version,1);
});
test('goal lifetime dedupe survives deletion, rename, duplicate IDs and repeated undo',async()=>{
  const h=setup();await h.api.putProject('g',goal('Target'));await h.api.putProject('duplicate',goal(' Target '));await putTask(h,'tg','tiny','g');await putTask(h,'td','tiny','duplicate');
  delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),M(1).xp,M(1).coins);
  delta(await h.api.putProject('duplicate',{...h.state.projects.duplicate,status:'done'}),0,0);
  for(let i=0;i<3;i++){
    delta(await h.api.putProject('g',{...h.state.projects.g,status:'active'}),-M(1).xp,-M(1).coins);
    delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),M(1).xp,M(1).coins);
  }
  await h.api.putProject('g',{...h.state.projects.g,title:'Renamed'});await h.api.delProject('g');
  delta(await h.api.putProject('recreated',{...goal('Target'),status:'done'}),0,0);
  await h.api.delProject('recreated');delta(await h.api.putProject('recreated',{...goal('Target'),status:'done'}),0,0);
  const foreign={...goal('other'),owner:'other'};assert.equal(goalEligibility(h.state,foreign).eligible,false);
  delta(await h.api.putProject('other',{...foreign,status:'done'}),0,0);
});

test('study sessions are tracked without XP/coins; completing every chapter completes the learning note once',async()=>{
  const h=setup();const note={kind:'note',cat:'learn',f:{title:'강의'},ch:[{id:'c1',t:'1강',st:'doing'},{id:'c2',t:'2강',st:'todo'}],sessions:[]};
  await h.api.putMine('n1',note);
  delta(await h.api.putMine('n1',{...note,sessions:[{id:'s1',ch:'c1',start:0,min:50}]}),0,0);
  delta(await h.api.putMine('n1',{...note,ch:[{id:'c1',t:'1강',st:'done'},{id:'c2',t:'2강',st:'done'}]}),6,120);
  delta(await h.api.putMine('n1',{...note,ch:[{id:'c1',t:'1강',st:'done'},{id:'c2',t:'2강',st:'done'}],f:{title:'수정'}}),0,0);
  delta(await h.api.delMine('n1'),-6,-120);
});
test('deleting a completed mission takes back its XP and coins (incl. first bonus and weekly bonus); undone or open missions change nothing',async()=>{
  const h=setup();
  delta(await putTask(h,'a','normal'),6,TC[2]+F); // 미션 코인 + 첫 완료 보너스
  delta(await h.api.delMine('a'),-6,-(TC[2]+F));
  delta(await putTask(h,'b','easy',null,false),0,0);delta(await h.api.delMine('b'),0,0);
  await putTask(h,'c','tiny');await h.api.putMine('c',{...h.state.mine.c,done:false});delta(await h.api.delMine('c'),0,0);
  // 주간 활동 보너스는 없다: 지워도 그 미션 몫만 빠진다
  h.at('2026-11-03');await putTask(h,'d1');h.at('2026-11-04');await putTask(h,'d2');h.at('2026-11-05');await putTask(h,'d3');
  delta(await h.api.delMine('d3'),-6,-TC[2]);
  assert.equal(balances(h.state).xp,6+6);
});

test('first-game steps: each pays once by difficulty, all six pay a completion bonus, earlier steps are not paid retroactively',async()=>{
  const h=setup({guide:true});
  delta(await h.api.putProject('g',goal('g')),4,CR.main.coins); // 1단계: 첫 메인 퀘스트(만들기 보상)
  delta(await h.api.putMine('m',{kind:'mission',name:'m',lv:'tiny',projectId:'g',done:false}),2,GUIDE_REWARDS.mission.coins); // 2단계
  delta(await h.api.putMine('m2',{kind:'mission',name:'m2',lv:'tiny',done:false}),0,0,);
  delta(await h.api.putMine('q',{kind:'quest',name:'q',lv:'tiny',done:{}}),2,GUIDE_REWARDS.daily.coins); // 3단계
  delta(await h.api.putMine('r',{kind:'reward',name:'r',cost:5}),2,GUIDE_REWARDS.reward.coins); // 4단계
  delta(await h.api.putMine('m',{...h.state.mine.m,done:true}),2,TC[0]+F); // 5단계: 미션 보상 + 첫 완료 보너스
  const r=await h.api.redeem('r','p1');assert.equal(r.xp,4+10);assert.equal(r.coins,-5+GUIDE_REWARDS.buy.coins+GUIDE_REWARDS.all.coins,'6단계 + 모두 완료 보너스');
  await h.api.delMine('q');delta(await h.api.putMine('q2',{kind:'quest',name:'q2',lv:'tiny',done:{}}),0,0); // 지웠다 다시 만들어도 한 번만
  assert.equal(GUIDE_REWARDS.all.xp,10);
  const st=emptySnapshot();st.mine.old={id:'old',kind:'mission',done:false};const h2=setup({state:st,guide:true});
  delta(await h2.api.putMine('q',{kind:'quest',name:'q',lv:'tiny',done:{}}),2,GUIDE_REWARDS.daily.coins);assert.equal(h2.state.economy.guide.mission,'pre','mission step done before the rule is not paid');
});
test('policy 4: goal rewards scale with the span from the first mission to completion (capped at the deadline)',async()=>{
  // 표: 메인 1주 40 XP·800코인(정책 5), 스테이지는 같은 기간의 30%, 1년 +50% 끈기 보너스
  assert.deepEqual([M(7).xp,M(7).coins],[40,800]);assert.deepEqual([M(28).xp,M(28).coins],[165,3290]);assert.deepEqual([M(364).xp,M(364).coins],[3120,62400]);
  assert.deepEqual(M(500),{...M(364),days:500},'최대 1년');assert.equal(M(13).xp,M(7).xp,'메인은 1주 단위');assert.ok(M(2).xp<M(7).xp,'최소 기간보다 짧으면 날 수만큼만');
  assert.deepEqual([SB(3).xp,SB(3).coins],[5,100]);assert.deepEqual([SB(28).xp,SB(28).coins],[49,990]);assert.deepEqual(SB(40),{...SB(28),days:40},'스테이지 최대 4주');
  for(let d=1;d<=28;d++){assert.ok(SB(d).coins<M(d).coins&&SB(d).xp<=M(d).xp,'같은 기간이면 스테이지 < 메인');}
  assert.ok(4*M(7).coins<=M(28).coins&&4*M(7).xp<=M(28).xp,'짧게 쪼개도 이득 없음');
  const h=setup();h.at('2026-10-01');await h.api.putProject('g',{...goal('g'),start:'2026-10-01',end:'2026-12-31'});await h.api.putProject('s',{...goal('s','g'),end:'2026-10-20'});
  h.at('2026-10-05');await putTask(h,'t1','tiny','s');assert.equal(goalSpan(h.state,h.state.projects.g,Date.parse('2026-10-05T03:00:00Z')),1,'시작일은 첫 미션 완료일');
  h.at('2026-11-02');delta(await h.api.putProject('s',{...h.state.projects.s,status:'done'}),SB(16).xp,SB(16).coins); // 10-05~10-20(마감일)
  delta(await h.api.putProject('g',{...h.state.projects.g,status:'done'}),M(29).xp,M(29).coins); // 10-05~11-02 = 29일 → 4주
  const e=setup();e.at('2026-11-02');await e.api.putProject('n',{...goal('n'),start:'2026-10-20'});await e.api.putProject('ns',goal('ns','n'));
  assert.equal(goalSpan(e.state,e.state.projects.n,Date.parse('2026-11-02T03:00:00Z')),14,'미션이 없으면 등록한 시작일');
});
