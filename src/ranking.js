/* 랭킹: 서버(supabase/ranking.sql) 함수를 부른다. 데모판은 가상 데이터. */
import {cleanProfile} from './community.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const K = k => k === 'week' || k === 'month' ? k : 'all';
const int = v => Number.isFinite(+v) ? Math.max(0, Math.round(+v)) : 0;
const AREA_KEYS = ['health', 'money', 'career', 'social', 'growth', 'leisure'];
/* 공개한 달성 퀘스트: 제목·달성 시각·영역(a, 최대 2개, 아는 영역만) */
const pubList = v => (Array.isArray(v) ? v : []).filter(x => x && typeof x.t === 'string' && x.t.trim()).slice(0, 20).map(x => ({t:x.t.slice(0, 80), at:Number.isFinite(+x.at) ? +x.at : 0, a:(Array.isArray(x.a) ? x.a : []).filter(k => AREA_KEYS.includes(k)).slice(0, 2)}));

export function createRanking({rest, me}){
  const rpc = (name, body) => rest('/rest/v1/rpc/' + name, {method:'POST', body});
  return {
    async list(kind){ const rows = await rpc('rank_list', {kind:K(kind)});
      return (Array.isArray(rows) ? rows : []).filter(r => UUID.test(String(r.user_id))).map(r => ({uid:r.user_id === me() ? 'me' : r.user_id, score:int(r.score), xp:int(r.total_xp), done:int(r.done_main), profile:r.user_id === me() ? null : cleanProfile(r.user_id, false, r.profile)})); },
    async mine(kind){ const rows = await rpc('rank_me', {kind:K(kind)}); const r = Array.isArray(rows) ? rows[0] : rows;
      return r ? {rank:int(r.rank), score:int(r.score), xp:int(r.total_xp), done:int(r.done_main), hidden:!!r.hidden} : null; },
    /* 프로필 순위: 100위 안일 때만 숫자, 아니면 null. 비공개 계정은 둘 다 null */
    async of(uid){ const rows = await rpc('rank_of', {uid:uid === 'me' ? me() : uid}); const r = Array.isArray(rows) ? rows[0] : rows; const top = v => { const n = int(v); return n >= 1 && n <= 100 ? n : null; };
      return r ? {week:top(r.week_rank), all:top(r.all_rank)} : {week:null, all:null}; },
    async achievements(uid){ return pubList(await rpc('rank_pub_done', {uid:uid === 'me' ? me() : uid})); }
  };
}

/* 데모판: 화면을 미리 볼 수 있게 가상 순위(이름·숫자는 지어낸 것) */
export function demoRanking(){
  const names = ['토익정복','새벽러너','하루한장','코딩하는곰','매일운동','책벌레','아침형인간','그림일기','물마시기','영어쉐도잉','기타연습','명상하는밤','가계부왕','요가매트','블로그씀'];
  const colors = ['#3DBE8B','#5B8DEF','#F0A33A','#E5677D','#8E7CF0','#2BB3C0'];
  const ppl = names.map((n, i) => ({uid:'demo-r' + i, nick:n, color:colors[i % colors.length], week:Math.max(40, 2140 - i * 137 - (i % 3) * 41), month:Math.max(120, 7900 - i * 431 - (i % 4) * 97), xp:42000 - i * 2650 + (i % 4) * 300, done:Math.max(1, 14 - i)}));
  const prof = p => ({uid:p.uid, nick:p.nick, bio:'', color:p.color, private:false, stats:{xp:p.xp, gold:0}, face:null, faceV:null, avatarStyle:null});
  const pub = {'demo-r5':[{t:'1년에 책 50권 읽기', at:Date.UTC(2026, 9, 30), a:['growth']}, {t:'하프 마라톤 완주', at:Date.UTC(2026, 5, 12), a:['health']}, {t:'블로그 100개 글쓰기', at:Date.UTC(2026, 2, 2), a:['growth', 'career']}],
    'demo-r0':[{t:'토익 900점 넘기기', at:Date.UTC(2026, 7, 21), a:['career']}]};
  const wait = v => new Promise(r => setTimeout(() => r(v), 120));
  return {
    list:kind => { const sc = p => kind === 'week' ? p.week : kind === 'month' ? p.month : p.xp; return wait(ppl.slice().sort((a, b) => sc(b) - sc(a)).map(p => ({uid:p.uid, score:sc(p), xp:p.xp, done:p.done, profile:prof(p)}))); },
    mine:kind => wait(kind === 'week' ? {rank:214, score:240, xp:0, done:0, hidden:false} : kind === 'month' ? {rank:388, score:910, xp:0, done:0, hidden:false} : {rank:5032, score:0, xp:0, done:0, hidden:false}),
    of:uid => { const at = (k, sc) => { const i = ppl.slice().sort((a, b) => sc(b) - sc(a)).findIndex(p => p.uid === uid); return i >= 0 && i < 100 ? i + 1 : null; };
      return wait({week:at('week', p => p.week), all:at('all', p => p.xp)}); },
    achievements:uid => wait(pub[uid] || [])
  };
}
