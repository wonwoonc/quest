import {logoWord} from './logo.js';
import {loadView} from './loading.js';
import {TIERS, DAILY_DIFFICULTY, TASK_DIFFICULTY, activityReward, tierKey, economyLevel, levelStart, koreaDate, economySummary, migrateEconomy, GUIDE_REWARDS, CREATE_REWARD, FIRST_DONE_COINS, DAILY_CAPS, CAP_NAMES, STAT_PER_XP} from './economy.js';
import {NOTE_POOL, noteDrawers, noteDrawer, noteNorm, noteComplete, noteTpls, noteTpl, noteTplFields, userTpls} from './notes.js';
import {LEGAL_META, TERMS, PRIVACY, EFFECTIVE_LABEL, POLICY} from './legal.js';
import {eventsFromLedger} from './telemetry.js';
import {dollSrc, cleanDoll, randomDoll, PART_N, PART_NAMES, DOLL_TABS, onDollReady, partName, DOLL2} from './avatar.js';
import {qRepeat, occursOn} from './schedule.js';
import {imgKey} from './post-media.js';
import {handleError, normHandle, HANDLE_MAX} from './handle.js';
import {activityDate, isOwnPrivateEntry, buildDayActivityIndex, selectDayActivities} from './day-activities.js';
export function startLegacyApp({runtime, storage, seed = null, account = null, community = null, ranking = null, telemetry = null}) {
const entryParams = new URLSearchParams(location.search || '');
// UI routes only. These flags are not an authentication/session boundary.
const requestedScreen = entryParams.get('screen') || document.documentElement.dataset.entryScreen;
let entryScreen = requestedScreen === 'login' ? 'login' : requestedScreen === 'character' ? 'character' : null;
/* ================= rules ================= */
const DAY = 86400000, MAX_IMGS = 4;
const COLORS = ["#3DBE8B","#F29B4B","#5B9CEB","#EB6E93","#9C7CE6"];
const levels = kind => Object.fromEntries(TIERS.map(k => { const r=activityReward(kind,k), meta=(kind==='quest'?DAILY_DIFFICULTY:TASK_DIFFICULTY)[k]; return [k,{...meta,xp:r.xp,c:r.coins}]; }));
const HLV = levels('quest'), TLV = levels('mission');
const lvKey = tierKey;
const OLD_TIER = {light:150, basic:800, special:1500, deluxe:3000, ultimate:8000};
const EMOS = [["기쁨","😄"],["평온","😌"],["설렘","🤩"],["피곤","😪"],["불안","😟"],["우울","😢"],["화남","😤"]];
const EMOI = Object.fromEntries(EMOS);
const UNITS = ["kg","개","만 원"];
const WD = ["일","월","화","수","목","금","토"];

/* ================= state ================= */
const S = {
  mode:"loading", me:null, canWrite:true, ob:{face:"", making:false},
  profiles:{}, projects:{}, feed:{}, replies:{}, follows:{}, mine:{}, names:{},
  view:{name:"feed"}, openHabits:false, openLater:false, openDone:false, qTab:"daily", feedTab:"all", profTab:"posts",
  drafts:{}, media:{}, mediaLoading:new Set(), compose:null, busy:false, swatch:COLORS[0],
  planner:{cond:70, emo:null, share:false}, lastXp:null, lastLv:null, armed:null, scrolls:{}, actSeenView:0,
  feedSeen:0, ackAt:Date.now(), notifiedAt:null
};
let api = null, MY = null;
const LS = storage.preferences;
/* 테스트판(전자책 독자용 체험판, <html data-edition="trial">): 혼자 쓰는 로컬 저장이라 커뮤니티·신고·소식 알림은 숨기고,
   개발용 문구 대신 체험판 안내를 보여 준다. 본판(출시판 1.0)과 데모는 이 분기와 무관하다. */
const APP_VERSION = "1.0";
const TRIAL = document.documentElement.dataset.edition === "trial" && storage.mode !== "demo";
S.qTab = LS.get("qTab", "daily");
let actSeen = LS.get("actSeen", 0);
S.feedSeen = LS.get("feedSeen", 0); LS.set("feedSeen", Date.now());

/* ================= helpers ================= */
const $ = s => document.querySelector(s);
const dq = s => (S.compose && S.compose.type === "diary" && document.querySelector("#overlay "+s)) || $(s);
/* Shell regions (top bar, nav, reply bar, pill) are re-rendered on every frame but rarely change: writing the same
   markup again forces a relayout and re-runs the icon/scroll observers, so only write when the markup differs. */
const setHtml = (el, html) => { if (!el || el._html === html) return false; el.innerHTML = html; el._html = html; return true; };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
/* Values that reach attributes/markup straight from stored documents (a restored backup is untrusted input). */
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const safeUrl = u => { const v = String(u || "").trim(); return /^https?:\/\//i.test(v) ? v : /^[\w-]+(\.[\w-]+)+([\/?#]\S*)?$/.test(v) ? "https://" + v : ""; };
const uid8 = () => Date.now().toString(36) + Math.random().toString(36).slice(2,8);
const keyOf = id => String(id).replace(/[^A-Za-z0-9_\-.~:@+]/g,"_");
const pad = n => String(n).padStart(2,"0");
const dk = t => { const d = new Date(t); return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); };
const today = () => koreaDate(Date.now());
const dayStart = t => { const d = new Date(t); d.setHours(0,0,0,0); return d.getTime(); };
function ago(t){
  const s = (Date.now()-t)/1000;
  if (s < 60) return "방금"; if (s < 3600) return Math.floor(s/60)+"분"; if (s < 86400) return Math.floor(s/3600)+"시간";
  if (s < 86400*7) return Math.floor(s/86400)+"일"; const d = new Date(t); return (d.getMonth()+1)+"월 "+d.getDate()+"일";
}
/* '언제 했는지' 문장용(2026-12-26): 1분 안은 '방금', 7일 안은 'N시간 전에', 그 뒤로는 '12월 1일에' ('12월 1일 전에'가 되지 않게) */
const agoWhen = t => { const a = ago(t); return a === "방금" ? "방금" : /월 /.test(a) ? a + "에" : a + " 전에"; };
const fmt = n => Number(n).toLocaleString("ko-KR");
const numFmt = v => (Math.round(Number(v)*100)/100).toLocaleString("ko-KR", {maximumFractionDigits:2}); /* 수치 기록: 소수점 둘째 자리까지 */
const parseNum = s => { const v = parseFloat(String(s||"").replace(/,/g,"")); return isFinite(v) ? v : null; };
const levelOf = economyLevel;
const on = v => !!(v && (v.at || (typeof v === "number" && v > 0)));
function dday(end){ if (!end) return ""; const n = Math.round((dayStart(new Date(end).getTime()) - dayStart(Date.now()))/DAY); return n > 0 ? "D-"+n : n === 0 ? "D-Day" : `<span class="ddlate">${-n}일 지남</span>`; }
const isToday = m => m.period ? perAnchor(m.period, today()) === m.due : m.due ? m.due <= today() : (m.today === true || (m.today == null && (m.pri === "focus" || m.pri === "p1")));
const dueOf = m => m.due || (!m.done && isToday(m) ? today() : "");
/* 메인 퀘스트 달성 조건: 포기하지 않은 스테이지가 모두 완료되고, 메인·스테이지의 미션이 모두 끝나야 한다. */
function goalLeft(p){ if (!p) return {st:0, m:0}; if (p.parentId){ const ms = mineOf("mission").filter(m => m.projectId === p.id); return {st:0, m:ms.filter(m => !m.done).length, sp:true, none:!ms.length}; } /* 미션이 하나도 없는 스테이지도 완료할 수 없다(2026-12-26) */ /* 스테이지도 남은 미션이 있으면 완료할 수 없다(2026-12-26) */ const st = subsOf(p.id).filter(x => x.status !== "done").length, ids = famIds(p);
  return {st, m:mineOf("mission").filter(m => ids.includes(m.projectId) && !m.done).length}; }
const goalBlocked = L => !!(L.st || L.m || L.none);
const goalLeftMsg = L => L.none ? "미션을 하나 이상 넣고 모두 끝내면 완료할 수 있어요." : `아직 ${[L.st ? `스테이지 ${L.st}개` : "", L.m ? `미션 ${L.m}개` : ""].filter(Boolean).join(" · ")}가 남았어요. 모두 끝내면 ${L.sp ? "완료" : "달성"}할 수 있어요.`;
/* 예전에 조건 없이 달성한 메인 퀘스트는 진행 중으로 되돌린다(앱을 열 때 한 번). 보상은 되돌려지고, 나중에 달성하면 다시 받는다. */
function fixGoals(){ if (S._goalFix || !S.me || !S.canWrite || !api || S.mode === "loading") return; S._goalFix = true;
  const bad = goalsOf(S.me).filter(p => p.status === "done" && (goalLeft(p).st || goalLeft(p).m)); if (!bad.length) return;
  (async () => { for (const p of bad){ const d = {...p, status:"active"}; delete d.id; delete d.doneAt; await api.putProject(p.id, d); } })().then(() => toast(`남은 스테이지·미션이 있는 메인 퀘스트 ${bad.length}개를 진행 중으로 되돌렸어요`, 3600), () => { S._goalFix = false; }); }
function rollOver(){ if (!S.me || !S.canWrite || !api || S.mode === "loading") return; const t = today(), late = mineOf("mission").filter(m => !m.done && !m.period && m.due && m.due < t);
  if (!late.length || S.rolling) return; S.rolling = true;
  (async () => { for (const m of late){ try{ const nm = {...m, due:t, origDue:m.origDue || m.due}; S.mine[m.id] = nm; MINE_KEY = null; await api.putMine(m.id, nm); }catch(e){} } S.rolling = false; schedule(); })(); }
const dateOf = m => m.done ? activityDate(m.doneAt) : m.period ? "" : dueOf(m);
const perAnchor = (per, d) => per === "week" ? sunStart(d) : per === "month" ? d.slice(0,8) + "01" : per === "year" ? d.slice(0,5) + "01-01" : d;
const perEnd = (per, a) => per === "week" ? addD(a, 6) : per === "month" ? (() => { const x = pd(a); return dk(new Date(x.getFullYear(), x.getMonth()+1, 0).getTime()); })() : per === "year" ? a.slice(0,5) + "12-31" : a;
function perName(per, a){ const t = today(), x = pd(a);
  if (per === "week"){ const w = sunStart(a), x2 = pd(w); return w === sunStart(t) ? "이번 주" : w === addD(sunStart(t), 7) ? "다음 주" : `${x2.getMonth()+1}/${x2.getDate()} 주`; }
  if (per === "month") return a === perAnchor("month", t) ? "이번 달" : `${x.getMonth()+1}월`;
  return a === perAnchor("year", t) ? "올해" : `${x.getFullYear()}년`; }
const tomorrow = () => dk(Date.now() + DAY);
const restDays = () => (S.mine.rest && S.mine.rest.days) || {};
function dueLabel(m){ if (m.period && m.due){ if (m.done) return ""; return perEnd(m.period, m.due) < today() ? `<span class="tday late">기한 지남</span>` : `<span class="tday soft">${perName(m.period, m.due)}</span>`; }
  const d = dueOf(m); if (!d || m.done) return ""; const t = today(); if (d < t) return `<span class="tday late">기한 지남</span>`; if (d === t) return S._noToday ? "" : `<span class="tday">오늘</span>`; if (d === tomorrow()) return `<span class="tday soft">내일</span>`; const x = new Date(d+"T00:00"); return `<span class="tday soft">${x.getMonth()+1}/${x.getDate()}</span>`; }
/* 미션 날짜: 버튼 하나. 새 미션은 오늘이 기본값이고, 누르면 달력이 열린다. */
const dueField = (c, extra = "", bare = false) => { const t = today(), tm = tomorrow(), lab = !c.due || c.period ? "날짜" : c.due === t ? "오늘" : c.due === tm ? "내일" : `${+c.due.slice(5, 7)}/${+c.due.slice(8)}`; /* PC·휴대폰 모두 짧게(12/27) */
  return `<div class="field">${bare ? "" : `<span class="lab">날짜 ${reqMark} · 시간</span>`}<div class="chips"><button class="chip" data-act="dpopen" data-k="due" aria-pressed="${!!(c.due && !c.period)}">📅 ${lab}</button><button class="chip" data-act="tmset" data-tk="time" aria-pressed="${!!c.time}">🕒 <span class="tmval" data-tk="time">${c.time ? tmLabel(c.time) : "시간"}</span></button>${extra}</div>${c._dp === "due" ? miniCal(c, "due") : ""}${c._tw && TK(c) === "remind" ? `<div class="tw2"><div class="evtw"><div><span class="evpl">알림</span>${remWheel(c, false)}</div></div><button class="tw2ok" data-act="tmdone">완료</button></div>` : c._tw ? `<div class="tw2"><div class="evtw"><div><span class="evpl">시작</span>${timeWheel(c, "time", false)}</div><span class="evdash">–</span><div><span class="evpl">종료</span>${timeWheel(c, "etime", false)}</div></div><button class="tw2ok" data-act="tmdone">완료</button></div>` : ""}${fe(c, "due")}</div>`; };
/* 미션 시간: 시작을 고르면 종료가 자동으로 1시간 뒤로 잡히고, 같은 창에서 바로 고칠 수 있다(dueField 위 참고) */
const TW_H = 36;
/* Q-M06 새 시간 기본값: 오늘이면 지금 이후 가장 가까운 정각, 다른 날이면 9:00 */
const defT = d => { if (d && d !== today()) return "09:00"; const h = new Date(Date.now() + 9*3600000).getUTCHours() + 1; return h > 23 ? "23:00" : pad(h) + ":00"; }; /* 앱 날짜와 같은 한국 시간 기준 */
const TK = c => c._tk || "time"; /* 시간 바퀴가 고치는 칸: 기본 time, 일정 종료는 etime */
const tmvalEl = (c, k = TK(c)) => document.querySelector(`#overlay .tmval[data-tk="${k}"]`) || (k === "time" ? document.querySelector("#overlay .tmval") : null);
const boxK = (c, box) => (box && box.dataset.tk) || TK(c);
/* 일정: 시작을 옮기면 같은 날 종료도 같은 길이만큼 따라 옮긴다 */
function evShift(c, k, prev){ if (k !== "time" || !prev || !c.etime || (c.edate || c.due) !== c.due) return; const mm = t => { const [a, b] = t.split(":").map(Number); return a*60 + b; };
  const d = mm(c.time) - mm(prev); if (!d) return; c.etime = addMin("00:00", Math.max(mm(c.time) + 5, Math.min(23*60 + 55, mm(c.etime) + d)));
  const eb = document.querySelector('#overlay .tw[data-tk="etime"]'); if (eb && eb.classList.contains("twin")){ const ei = eb.querySelector(".twinput"); if (ei && document.activeElement !== ei) ei.value = c.etime; twListSync(eb, c.etime, false); } else if (eb){ eb._quiet = Date.now(); const [eh, em] = c.etime.split(":").map(Number); eb.querySelector('[data-tw="h"]').scrollTop = eh * TW_H; eb.querySelector('[data-tw="m"]').scrollTop = (Math.round(em/5) % 12) * TW_H; }
  evLine(c); }
const evLine = c => { const t = document.querySelector("#overlay .evwhen1 .evwt"); if (t) t.innerHTML = evWhenText(c); const v = tmvalEl(c, "etime"); if (v) v.textContent = tmLabel(c.etime); };
function timeWheel(c, k = TK(c), ok = true){const [h, m] = (c[k] || "09:00").split(":").map(Number), mi = Math.round(m/5) % 12;
  const col = (k, n, step, sel) => `<div class="twc" data-tw="${k}" data-sel="${sel}"><i></i><i></i>${Array.from({length:n}, (_, i) => `<span>${pad(i*step)}</span>`).join("")}<i></i><i></i></div>`;
  return `<div class="tw" data-tk="${k}"><div class="twwrap"><div class="twband"></div>${col("h", 24, 1, h)}<b>:</b>${col("m", 12, 5, mi)}</div>${ok ? `<button class="tw-ok" data-act="tmdone">완료</button>` : ""}</div>`; }
const twSel = t => { const [h, m] = t.split(":").map(Number); return pad(h) + ":" + pad(Math.floor(m / 5) * 5); };
function twListSync(box, t, smooth){ const l = box && box.querySelector(".twlist"); if (!l) return; const sel = twSel(t); let on = null; l.querySelectorAll(".twopt").forEach(b => { const y = b.dataset.v === sel; b.classList.toggle("on", y); b.setAttribute("aria-selected", y); if (y) on = b; });
  if (on) l.scrollTo({top:on.offsetTop - l.clientHeight / 2 + on.offsetHeight / 2, behavior:smooth ? "smooth" : "auto"}); }
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest(".twopt"); if (!b) return; e.stopPropagation(); const box = b.closest(".tw"), inp = box && box.querySelector(".twinput"); if (!inp) return;
  inp.value = b.dataset.v; twInputSet(inp, true); twListSync(box, b.dataset.v, true); }, true);
function parseHM(v){ v = String(v || "").trim().replace(/[.\s]/g, ":"); let h, m; if (v.includes(":")){ const [a, b = "0"] = v.split(":"); if (!/^\d{1,2}$/.test(a) || !/^\d{0,2}$/.test(b)) return null; h = +a; m = +(b || 0); }
  else { if (!/^\d{1,4}$/.test(v)) return null; if (v.length <= 2){ h = +v; m = 0; } else { h = +v.slice(0, v.length - 2); m = +v.slice(-2); } }
  return h > 23 || m > 59 ? null : `${pad(h)}:${pad(m)}`; }
function twInputSet(inp, done){ const c = S.compose; if (!c) return false; const raw = inp.value.trim(); if (!done && !/^(\d{1,2}:\d{2}|\d{4})$/.test(raw)){ inp.classList.remove("bad"); return false; } const t = parseHM(raw); inp.classList.toggle("bad", !t && inp.value.trim() !== ""); if (!t) return false;
  const K = inp.dataset.tk || "time", prev = c[K]; c[K] = t; twListSync(inp.closest(".tw"), t, true); const v = tmvalEl(c, K); if (v) v.textContent = tmLabel(t); if (prev !== t){ evShift(c, K, prev); evLine(c); } try { planPrev(); } catch (_) {} return true; }
document.addEventListener("focusin", e => { const inp = e.target; if (inp && inp.classList && inp.classList.contains("twinput")) setTimeout(() => { try { inp.select(); } catch (_) {} }, 0); });
document.addEventListener("input", e => { const inp = e.target; if (inp && inp.classList && inp.classList.contains("twinput")) twInputSet(inp); });
document.addEventListener("keydown", e => { const inp = e.target; if (!inp || !inp.classList || !inp.classList.contains("twinput") || e.key !== "Enter") return; e.preventDefault(); if (!twInputSet(inp, true)) return;
  const box = inp.closest(".tw"), ok = box && box.querySelector(".tw-ok"); if (ok) ok.click(); else { const all = [...document.querySelectorAll("#overlay .twinput")], nx = all[all.indexOf(inp) + 1]; if (nx){ nx.focus(); nx.select(); } } });
document.addEventListener("focusout", e => { const inp = e.target; if (!inp || !inp.classList || !inp.classList.contains("twinput")) return; const t = twInputSet(inp, true) && parseHM(inp.value); if (t) inp.value = t; else if (S.compose) { inp.value = S.compose[inp.dataset.tk || "time"] || "09:00"; inp.classList.remove("bad"); } });
/* PC 마우스 휠: 한 번 굴릴 때 한 칸씩만 움직이게 민감도를 낮춘다(트랙패드는 작은 값을 모아서 한 칸) */
document.addEventListener("wheel", e => { const col = e.target.closest && e.target.closest(".twc"); if (!col) return; e.preventDefault();
  /* 휠을 한 번에 많이 굴려도(손을 멈추기 전까지) 시는 최대 3칸, 분은 최대 5칸만 움직인다 */
  const now = Date.now(), gap = now - (col._wt || 0), cap = col.dataset.tw === "h" ? 3 : 5; col._wt = now; if (gap > 220){ col._wa = 0; col._wn = 0; }
  if ((col._wn || 0) >= cap) return; col._wa = (col._wa || 0) + (e.deltaMode ? e.deltaY * 40 : e.deltaY); if (Math.abs(col._wa) < 30 || now - (col._ws || 0) < 60) return;
  const dir = Math.sign(col._wa); col._wa = 0; col._ws = now; col._wn = (col._wn || 0) + 1;
  const n = col.querySelectorAll("span").length, busy = col._tgt != null && gap <= 220, cur = busy ? col._tgt : Math.round(col.scrollTop / TW_H), nx = Math.max(0, Math.min(n - 1, cur + dir)); col._tgt = nx; col.scrollTo({top:nx * TW_H, behavior:"smooth"}); }, {passive:false});
function initTW(){ document.querySelectorAll("#overlay .tw.twin").forEach(b => { const i = b.querySelector(".twinput"); if (i) twListSync(b, i.value, false); }); const ti = document.querySelector("#overlay .twinput"); const ae = document.activeElement; if (ti && !(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || "") && ae.isConnected)){ try { ti.focus(); ti.select(); } catch (_) {} }
  document.querySelectorAll("#overlay .twc").forEach(el => { el.scrollTop = (+el.dataset.sel) * TW_H; el.querySelectorAll("span").forEach((x, i) => x.classList.toggle("on", i === +el.dataset.sel)); }); }
function twCommit(inp){ const c = S.compose; if (!c || inp._done || !inp.isConnected) return; inp._done = true; const k = inp.dataset.tw, n = parseInt(inp.value, 10), box = inp.closest(".tw"); inp.remove(); if (isNaN(n)) return;
  const K = boxK(c, box), prev = c[K]; let [h, m] = (c[K] || "09:00").split(":").map(Number); if (k === "h") h = Math.max(0, Math.min(23, n)); else m = Math.max(0, Math.min(59, n));
  c[K] = `${pad(h)}:${pad(m)}`; evShift(c, K, prev); S._twQuiet = Date.now(); const hs = box.querySelector('[data-tw="h"]'), ms = box.querySelector('[data-tw="m"]');
  hs.scrollTop = h * TW_H; ms.scrollTop = (Math.round(m/5) % 12) * TW_H;
  const t = tmvalEl(c, K); if (t) t.textContent = tmLabel(c[K]); evLine(c); }
document.addEventListener("click", e => { const sp = e.target.closest(".twc span"); if (!sp) return; e.stopPropagation(); const col = sp.parentNode, spans = [...col.querySelectorAll("span")], idx = spans.indexOf(sp);
  if (!sp.classList.contains("on")){ col.scrollTo({top:idx * TW_H, behavior:"smooth"}); return; }
  if (col.dataset.dw) return;
  const wrap = col.closest(".twwrap"), r = col.getBoundingClientRect(), wr = wrap.getBoundingClientRect(), [h, m] = (S.compose[boxK(S.compose, col.closest(".tw"))] || "09:00").split(":");
  const inp = document.createElement("input"); inp.className = "tw-edit"; inp.dataset.tw = col.dataset.tw; inp.inputMode = "numeric"; inp.maxLength = 2; inp.value = col.dataset.tw === "h" ? h : m; inp.setAttribute("aria-label", col.dataset.tw === "h" ? "시 입력" : "분 입력");
  Object.assign(inp.style, {left:(r.left - wr.left) + "px", width:r.width + "px"}); wrap.appendChild(inp); inp.focus(); inp.select();
  inp.addEventListener("keydown", ev => { if (ev.key === "Enter"){ ev.preventDefault(); twCommit(inp); } else if (ev.key === "Escape"){ inp._done = true; inp.remove(); } });
  inp.addEventListener("blur", () => twCommit(inp)); }, true);
document.addEventListener("scroll", e => { const el = e.target; if (!el.classList || !el.classList.contains("twc")) return; const c = S.compose; if (!c) return;
  if (el.dataset.dw){ const spans = el.querySelectorAll("span"), idx = Math.max(0, Math.min(spans.length - 1, Math.round(el.scrollTop / TW_H))); spans.forEach((x, i) => x.classList.toggle("on", i === idx)); c[el.dataset.dw] = (+el.dataset.lo) + idx; if (el.dataset.dw === "rbi"){ const v = document.querySelector('#overlay .rmchip .tmval'); if (v) v.textContent = rbLab(idx * 5); } return; } /* 하고 쉬기 일 수 휠 */
  const bx0 = el.closest(".tw"); if ((S._twQuiet && Date.now() - S._twQuiet < 400) || (bx0 && bx0._quiet && Date.now() - bx0._quiet < 400)){ const idx0 = Math.round(el.scrollTop / TW_H); el.querySelectorAll("span").forEach((x, i) => x.classList.toggle("on", i === idx0)); return; }
  const idx = Math.max(0, Math.min(el.querySelectorAll("span").length - 1, Math.round(el.scrollTop / TW_H))); el.querySelectorAll("span").forEach((x, i) => x.classList.toggle("on", i === idx));
  const box = el.closest(".tw"), hs = box.querySelector('[data-tw="h"]'), ms = box.querySelector('[data-tw="m"]');
  const h = Math.round(hs.scrollTop / TW_H), m = Math.round(ms.scrollTop / TW_H) * 5; const K = boxK(c, box), prev = c[K]; c[K] = `${pad(Math.max(0, Math.min(23, h)))}:${pad(Math.max(0, Math.min(55, m)))}`;
  const v = tmvalEl(c, K); if (v) v.textContent = tmLabel(c[K]); if (prev !== c[K]){ evShift(c, K, prev); evLine(c); } }, true);
/* Q-M04 수치 칸 검사: 칸마다 원인을 구분한 문구를 errs에 모은다. '지금' 칸을 비우면 0으로 본다. */
const NUM_MAX = 9999999, numStrict = s => { const t = String(s ?? "").replace(/,/g, "").trim(); return /^\d+(\.\d+)?$/.test(t) ? +t : null; };
const fval = id => { const el = $("#" + id); return el ? el.value : (S.drafts[id] || ""); };
function readMetric(c, errs){ if (!c.unit) return null; const vs = String(fval("pj-ms")).trim(), vt = String(fval("pj-mt")).trim(), s0 = vs === "" ? 0 : numStrict(vs), t0 = numStrict(vt);
  if (s0 == null) errs.ms = "지금 값을 숫자로 적어 주세요. 0부터 가능해요."; else if (s0 > NUM_MAX) errs.ms = "9,999,999 이하로 적어 주세요.";
  if (t0 == null || t0 <= 0) errs.mt = "목표는 0보다 큰 숫자로 적어 주세요."; else if (t0 > NUM_MAX) errs.mt = "9,999,999 이하로 적어 주세요."; else if (s0 != null && s0 === t0) errs.mt = "목표는 지금 값과 다르게 적어 주세요.";
  const unit = c.unit === "__c" ? String(fval("pj-unit")).trim() : c.unit; if (!unit) errs.unit = "단위를 적어 주세요.";
  return {unit, start:s0, target:t0}; }
/* Q-M02 폼 오류(공통): 저장할 때 틀린 칸을 모두 모아 칸 바로 아래에 문구를 보이고, 첫 칸으로 포커스를 옮긴다. 고치면 그 문구만 사라진다. 토스트로만 알리지 않는다. */
const FE_IN = {name:["ad-name","ta-name","te-name","he-name","ge-title","rw-name","ep-nick"], ms:["pj-ms"], mt:["pj-mt"], unit:["pj-unit"], text:["po-text"], cost:["rw-cost"], val:["ml-val","po-val"], bio:["ep-bio"]};
/* 칩·달력으로 고르는 칸은 값을 고르면 저절로 문구가 사라진다 */
const FE_SET = {unit:c => !!c.unit && c.unit !== "__c", end:c => !!c.end, due:c => !!c.due, parentId:c => !!c.parentId, rpt:c => !!c.rpt, days:c => !needsDays(buildRepeat(c).type) || !!buildRepeat(c).days.length, time:c => !!c.time};
const fe = (c, k) => { const m = c && c.errs && c.errs[k]; return m && !(FE_SET[k] && FE_SET[k](c)) ? `<p class="ferr" id="fe-${k}">${esc(m)}</p>` : ""; };
const ia = (c, k) => c && c.errs && c.errs[k] && !(FE_SET[k] && FE_SET[k](c)) ? ` aria-invalid="true" aria-describedby="fe-${k}"` : "";
const reqMark = `<span class="req" aria-hidden="true">*</span><span class="sr-only">필수</span>`;
function formErr(errs){ const c = S.compose, keys = Object.keys(errs); if (!keys.length){ if (c) c.errs = null; return false; } if (!c) return true; preserveSheetDrafts(); c.errs = errs; renderSheet();
  const k = keys[0], id = (FE_IN[k] || []).find(i => $("#" + i)); setTimeout(() => { const el = id ? $("#" + id) : $("#fe-" + k); if (el && el.focus){ if (!id) el.setAttribute && el.setAttribute("tabindex", "-1"); el.focus(); } }, 30); return true; }
const tmLabel = v => { if (!v) return ""; const [h, mi] = v.split(":").map(Number); return `${h || 24}:${pad(mi)}`; };
const fmtD = v => { const x = new Date(v+"T00:00"); return `${x.getFullYear() !== new Date().getFullYear() ? x.getFullYear()+"년 " : ""}${x.getMonth()+1}월 ${x.getDate()}일 (${WD[x.getDay()]})`; };
function miniCal(c, key, max = ""){
  const v = c[key] || "", base = c._dpm || (v || today()).slice(0,8) + "01", f0 = new Date(base+"T00:00"), y = f0.getFullYear(), mo = f0.getMonth(), t = today();
  const off = f0.getDay(), days = new Date(y, mo+1, 0).getDate(); // 일요일부터
  let cells = ""; for (let i = 0; i < off; i++) cells += `<span></span>`;
  for (let d = 1; d <= days; d++){ const ds = `${y}-${pad(mo+1)}-${pad(d)}`; const wd = (off + d - 1) % 7; cells += `<button class="${ds === v ? "sel" : ""} ${ds === t ? "tdy" : ""}${wd === 0 ? " sun" : wd === 6 ? " sat" : ""}" data-act="dppick" data-k="${key}" data-v="${ds}"${max && ds > max ? " disabled" : ""}>${d}</button>`; }
  return `<div class="dpcal"><div class="dphead"><button data-act="dpnav" data-v="-1" aria-label="이전 달">${I.back}</button><b>${y}년 ${mo+1}월</b><button class="fwd" data-act="dpnav" data-v="1" aria-label="다음 달">${I.back}</button></div>
    <div class="dpgrid wk">${WD.map((w, i) => `<span class="${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${w}</span>`).join("")}</div><div class="dpgrid">${cells}</div></div>`;
}
const datePick = (c, key, label, optional, required = false) => { const v = c[key] || "";
  return `<div class="field"><span class="lab">${label}${required ? " " + reqMark : optional ? '' : ""}</span><div class="dprow"><button class="dpbtn ${v ? "" : "empty"}" data-act="dpopen" data-k="${key}">📅 ${v ? fmtD(v) : "날짜 선택"}</button>${v && !required ? `<button class="link" data-act="dpclear" data-k="${key}">지우기</button>` : ""}</div>${c._dp === key ? (key === "end" ? `<div class="dppop" data-act="dpstay"><div class="dppop-in" data-act="dpstay" role="dialog" aria-label="${label} 선택"><div class="dppop-h"><b class="dppop-t">${label} 선택</b><button class="iconbtn" data-act="dpopen" data-k="end" aria-label="닫기">${I.close}</button></div>${miniCal(c, key)}</div></div>` : miniCal(c, key)) : ""}${fe(c, key)}</div>`; };
const priceOf = r => num(r.cost) || OLD_TIER[r.tier] || 150;
const isProj = p => !!(p && p.parentId);
const isCx = p => !!p && p.status === "cancel"; // 포기한 퀘스트: 기록은 남기고 목록·진행에서는 뺀다
const goalsOf = uid => Object.values(S.projects).filter(p => p.owner === uid && !p.parentId && !isCx(p));
const cxGoalsOf = uid => Object.values(S.projects).filter(p => p.owner === uid && !p.parentId && isCx(p)).sort((a,b) => (b.cancelAt||0) - (a.cancelAt||0));
/* D-day가 지났는데 아직 달성·취소하지 않은 퀘스트 → 연장 / 달성 / 취소를 고르게 한다 */
const isOver = p => !!p && !!p.end && p.status !== "done" && !isCx(p) && p.end < today();
/* Q-M10: 상세의 스테이지 줄은 완료 여부와 상관없이 만든 순서(옮긴 순서가 있으면 그 순서). 새 스테이지는 끝에 */
/* 스테이지 순서: 기본은 마감이 가까운 순(마감 없는 것은 뒤, 같으면 만든 순). 끝낸 스테이지는 맨 뒤.
   길게 눌러 끌어서 바꾼 순서(order)가 있으면 그 순서를 따르고, 그 뒤에 새로 만든 스테이지는 끝에 마감 순으로 붙는다 */
const byDue = (a, b) => ((a.end || "9999-99-99") < (b.end || "9999-99-99") ? -1 : (a.end || "9999-99-99") > (b.end || "9999-99-99") ? 1 : 0) || (a.createdAt||0) - (b.createdAt||0);
const stageSeq = (a, b) => (a.status === "done") - (b.status === "done") || ((a.order != null) !== (b.order != null) ? (a.order != null ? -1 : 1) : a.order != null && a.order !== b.order ? a.order - b.order : 0) || byDue(a, b);
const subsOf = gid => Object.values(S.projects).filter(p => p.parentId === gid && !isCx(p)).sort(stageSeq);
const famIds = p => p.parentId ? [p.id] : [p.id, ...subsOf(p.id).map(x => x.id)];
const goalLabel = p => p ? (p.parentId ? `🔗 ${p.title}` : `🎯 ${p.title}`) : "";

/* ================= icons ================= */
const I = {
  dash:'<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="10" rx="2"/><rect x="13" y="3" width="8" height="6" rx="2"/><rect x="3" y="15" width="8" height="6" rx="2"/><rect x="13" y="11" width="8" height="10" rx="2"/></svg>',
  target:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
  camera:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M4 7.5h3l1.6-2.3a1 1 0 0 1 .8-.4h5.2a1 1 0 0 1 .8.4L17 7.5h3a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18V9A1.5 1.5 0 0 1 4 7.5Z"/><circle cx="12" cy="13" r="3.6"/></svg>',
  sun:'<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="4.6"/><path d="M12 1.8v2.6M12 19.6v2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M1.8 12h2.6M19.6 12h2.6M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  grow:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  write:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19Zm0 5a1 1 0 0 0-1 1V11H8.5a1 1 0 1 0 0 2H11v2.5a1 1 0 1 0 2 0V13h2.5a1 1 0 1 0 0-2H13V8.5a1 1 0 0 0-1-1Z"/></svg>',
  feed:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 3h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 4v2h12V7Zm0 4v2h12v-2Zm0 4v2h8v-2Z"/></svg>',
  flag:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 2.5a1 1 0 0 1 1 1V4h11.6a1 1 0 0 1 .8 1.6L16 9l2.4 3.4a1 1 0 0 1-.8 1.6H6v6.5a1 1 0 1 1-2 0v-17a1 1 0 0 1 1-1Z"/></svg>',
  bag:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 7V6a4 4 0 1 1 8 0v1h2.2a1 1 0 0 1 1 .9l1.1 12a1 1 0 0 1-1 1.1H4.7a1 1 0 0 1-1-1.1l1.1-12a1 1 0 0 1 1-.9Zm2 0h4V6a2 2 0 1 0-4 0Zm-1 3a1 1 0 0 0-1 1 4 4 0 0 0 8 0 1 1 0 1 0-2 0 2 2 0 1 1-4 0 1 1 0 0 0-1-1Z"/></svg>',
  gear:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.6 2.5a1 1 0 0 1 1 .8l.3 1.9c.6.3 1.1.6 1.6 1l1.8-.7a1 1 0 0 1 1.2.4l1.6 2.8a1 1 0 0 1-.2 1.3l-1.5 1.2a7 7 0 0 1 0 1.8l1.5 1.2a1 1 0 0 1 .2 1.3l-1.6 2.8a1 1 0 0 1-1.2.4l-1.8-.7c-.5.4-1 .7-1.6 1l-.3 1.9a1 1 0 0 1-1 .8h-3.2a1 1 0 0 1-1-.8l-.3-1.9c-.6-.3-1.1-.6-1.6-1l-1.8.7a1 1 0 0 1-1.2-.4l-1.6-2.8a1 1 0 0 1 .2-1.3l1.5-1.2a7 7 0 0 1 0-1.8L3.1 9.9a1 1 0 0 1-.2-1.3l1.6-2.8a1 1 0 0 1 1.2-.4l1.8.7c.5-.4 1-.7 1.6-1l.3-1.9a1 1 0 0 1 1-.8ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/></svg>',
  cal:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 2.5a1 1 0 0 1 1 1V4h8v-.5a1 1 0 1 1 2 0V4h1a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1v-.5a1 1 0 0 1 1-1ZM5 9v10h14V9Zm2 2h3v3H7Z"/></svg>',
  menu:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>' /* 더보기(⋯). 앱의 항목 메뉴는 모두 점 세 개 */,
  home:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11.3 2.8a1 1 0 0 1 1.4 0l8.6 8.2c.6.6.2 1.7-.7 1.7H19V20a1 1 0 0 1-1 1h-3.5v-5.5a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1V21H6a1 1 0 0 1-1-1v-7.3H3.4c-.9 0-1.3-1.1-.7-1.7Z"/></svg>',
  user:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm0 10.5c4.4 0 8 2.3 8 5.3V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-1.2c0-3 3.6-5.3 8-5.3Z"/></svg>',
  bell:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0-6 6v3.5L4.3 15.6A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.4L18 12.5V9a6 6 0 0 0-6-6ZM9.5 19.5a2.6 2.6 0 0 0 5 0"/></svg>',
  heart:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 20.5s-7.5-4.6-9.6-9.3A5.3 5.3 0 0 1 12 5.9a5.3 5.3 0 0 1 9.6 5.3C19.5 15.9 12 20.5 12 20.5Z"/></svg>',
  heartOn:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5s-7.5-4.6-9.6-9.3A5.3 5.3 0 0 1 12 5.9a5.3 5.3 0 0 1 9.6 5.3C19.5 15.9 12 20.5 12 20.5Z"/></svg>',
  reply:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3.5 20l1.2-4.2A8.5 8.5 0 1 1 20.5 11.5Z"/></svg>',
  back:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  close:'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  chev:'<svg class="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17 19 7"/></svg>',
  burst:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5s-7.5-4.6-9.6-9.3A5.3 5.3 0 0 1 12 5.9a5.3 5.3 0 0 1 9.6 5.3C19.5 15.9 12 20.5 12 20.5Z"/></svg>'
};


/* ================= emoji → icons ================= */
const EI = (() => {
  const sv = (d, o = {}) => `<svg viewBox="0 0 24 24" fill="${o.fill || "none"}" stroke="${o.stroke || "currentColor"}" stroke-width="${o.w || 2}" stroke-linecap="round" stroke-linejoin="round"${o.color ? ` style="color:${o.color}"` : ""}>${d}</svg>`;
  const face = (inner, color) => sv(`<circle cx="12" cy="12" r="9"/>${inner}`, {color});
  const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="1.1" fill="currentColor" stroke="none"/>`;
  const heart = "M12 20.5s-7.5-4.6-9.6-9.3A5.3 5.3 0 0 1 12 5.9a5.3 5.3 0 0 1 9.6 5.3C19.5 15.9 12 20.5 12 20.5Z";
  const bubble = sv(`<path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3.5 20l1.2-4.2A8.5 8.5 0 1 1 20.5 11.5Z"/>`);
  const book = sv(`<path d="M5 18V6a2 2 0 0 1 2-2h12v13H7a2 2 0 0 0-2 2 2 2 0 0 0 2 2h12"/><path d="M9 8h6"/>`);
  const cam = sv(`<path d="M4 7.5h3l1.6-2.3a1 1 0 0 1 .8-.4h5.2a1 1 0 0 1 .8.4L17 7.5h3a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18V9A1.5 1.5 0 0 1 4 7.5Z"/><circle cx="12" cy="13" r="3.6"/>`);
  const spark = sv(`<path d="M11 3l1.7 4.6L17.3 9.3l-4.6 1.7L11 15.6 9.3 11 4.7 9.3l4.6-1.7Z"/><path d="M18.5 14.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8Z"/>`, {color:"#E0A100"});
  const pencil = sv(`<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z"/><path d="M13.5 6.5l4 4"/>`);
  const sprout = sv(`<path d="M12 21v-8"/><path d="M12 13c0-4-3-6-7-6 0 4 3 6 7 6Z"/><path d="M12 11c0-3 2.5-5 6-5 0 3-2.5 5-6 5Z"/>`, {color:"#2FA36F"});
  const smile = face(`${dot(9,10)}${dot(15,10)}<path d="M8.5 14.5q3.5 3 7 0"/>`);
  const m = {
    "🎯": sv(`<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>`),
    "🔥": sv(`<path d="M12 21.5c3.9 0 6.8-2.7 6.8-6.6 0-3.5-2.3-5.4-3.5-7.5-.3 1.8-1.1 2.9-2.3 3.4.4-3.3-1.2-6.3-3.9-7.8.3 2.9-1.4 4.9-2.9 6.7-1.3 1.6-2 3.2-2 5.2 0 3.9 3 6.6 7.8 6.6Z" fill="currentColor" fill-opacity=".18"/>`, {color:"#F08A24"}),
    "🔗": sv(`<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>`),
    "🏆": sv(`<path d="M7 4h10v5a5 5 0 0 1-10 0Z" fill="currentColor" fill-opacity=".18"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8 20h8"/>`, {color:"#D99A00"}),
    "🪙": sv(`<circle cx="12" cy="12" r="9" fill="#F5C542" stroke="#C99212"/><circle cx="12" cy="12" r="5.4" stroke="#C99212" stroke-width="1.6"/>`, {stroke:"#C99212"}),
    "💰": sv(`<circle cx="12" cy="12" r="9" fill="#F5C542" stroke="#C99212"/><circle cx="12" cy="12" r="5.4" stroke="#C99212" stroke-width="1.6"/>`, {stroke:"#C99212"}),
    "🎁": sv(`<rect x="3.5" y="8" width="17" height="4.5" rx="1"/><path d="M5 12.5V20h14v-7.5M12 8v12M12 8C10.5 4.5 7 4.6 7.2 6.8 7.4 8 9.5 8 12 8Zm0 0c1.5-3.5 5-3.4 4.8-1.2C16.6 8 14.5 8 12 8Z"/>`),
    "✅": sv(`<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16.2 9.5"/>`, {color:"var(--accent)"}),
    "🎉": sv(`<path d="M4 20l4.5-12 7.5 7.5Z" fill="currentColor" fill-opacity=".15"/><path d="M14 3.5v2M20.5 10h-2M18 6l1.5-1.5M12.5 8.5c1-1.6 1-3 0-4.5M15.5 11.5c1.6-1 3-1 4.5 0"/>`, {color:"#E0A100"}),
    "💭": bubble, "💬": bubble,
    "📈": sv(`<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>`),
    "📊": sv(`<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`),
    "📓": book, "📔": book,
    "❤": sv(`<path d="${heart}" fill="#E5404F"/>`, {stroke:"#E5404F"}),
    "🤍": sv(`<path d="${heart}"/>`),
    "🔒": sv(`<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>`),
    "🕒": sv(`<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`),
    "🛡": sv(`<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/><path d="M9 12l2 2 4-4"/>`),
    "📍": sv(`<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>`),
    "↪": sv(`<path d="M5 4v7a4 4 0 0 0 4 4h10"/><path d="M15 11l4 4-4 4"/>`),
    "📅": sv(`<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>`),
    "📝": pencil, "✏": pencil,
    "💪": sv(`<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>`),
    "🙌": spark, "👏": spark, "✨": spark,
    "🙋": sv(`<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6"/>`),
    "🤗": smile, "😄": face(`${dot(9,10)}${dot(15,10)}<path d="M8 13.5h8a4 4 0 0 1-8 0Z" fill="currentColor" fill-opacity=".2"/>`),
    "😌": face(`<path d="M7.5 10.5q1.5 1.2 3 0M13.5 10.5q1.5 1.2 3 0M9 15q3 2 6 0"/>`),
    "🤩": face(`<path d="M9 8.3v3.4M7.3 10h3.4M15 8.3v3.4M13.3 10h3.4"/><path d="M8 13.5h8a4 4 0 0 1-8 0Z" fill="currentColor" fill-opacity=".2"/>`),
    "😪": face(`<path d="M7.5 10.5h3M13.5 10.5h3"/><circle cx="12" cy="15.5" r="1.4"/>`),
    "😟": face(`${dot(9,10)}${dot(15,10)}<path d="M8.5 16q1.2-1.3 2.3 0t2.4 0 2.3 0"/>`),
    "😢": face(`${dot(9,10)}${dot(15,10)}<path d="M9 16.5q3-2.6 6 0M16.8 11.6q1 1.5 0 2.3-1-.8 0-2.3Z"/>`),
    "😤": face(`<path d="M7.5 8.3l3 1.3M16.5 8.3l-3 1.3"/>${dot(9,11)}${dot(15,11)}<path d="M9 16.5q3-2.4 6 0"/>`),
    "👋": sv(`<circle cx="10" cy="8" r="4"/><path d="M3 20.5c.8-3.8 3.4-6 7-6 1.4 0 2.7.3 3.7 1M18 13v6M15 16h6"/>`),
    "⚠": sv(`<path d="M10.3 4.2 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17.3" r=".9" fill="currentColor"/>`),
    "🛒": sv(`<path d="M3 4h2.5l2.2 11h10.6l2-8H6.6"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/>`),
    "📸": cam, "📷": cam,
    "🏁": sv(`<path d="M5 21V4M5 4h12l-2.5 4L17 12H5"/>`),
    "⭐": sv(`<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9Z" fill="#F5C542"/>`, {stroke:"#D99A00"}),
    "🚀": sv(`<path d="M12 15l-3-3c1.5-4.6 5-8 10.5-8.5C19 9 15.6 12.5 12 15Z"/><path d="M9 12H5l2.5-4H12M12 15v4l4-2.5V12M6.5 16.5c-1.2 1-1.7 3.5-1.7 3.5s2.5-.5 3.5-1.7"/>`),
    "🧘": sprout, "🌱": sprout,
    "🌿": sv(`<path d="M5 19C5 10 10 5 19 5c0 9-5 14-14 14Z"/><path d="M5 19l8-8"/>`, {color:"#2FA36F"}),
    "🌳": sv(`<path d="M12 22v-7"/><path d="M8 16a4 4 0 0 1-1-7.9A5 5 0 0 1 16.6 7 4.5 4.5 0 0 1 16 16Z" fill="currentColor" fill-opacity=".15"/>`, {color:"#2FA36F"}),
  };
  return m;
})();
const EIRE = new RegExp("(" + Object.keys(EI).join("|") + ")️?", "g");
function iconText(node){
  const t = node.nodeValue; if (!t || !EIRE.test(t)) return; EIRE.lastIndex = 0;
  const pe = node.parentNode; if (!pe || pe.closest && (pe.closest("svg,textarea,script,style,title"))) return;
  const frag = document.createDocumentFragment(); let last = 0;
  t.replace(EIRE, (all, k, i) => { if (i > last) frag.appendChild(document.createTextNode(t.slice(last, i))); const sp = document.createElement("span"); sp.className = "ei"; sp.setAttribute("aria-hidden", "true"); sp.innerHTML = EI[k]; frag.appendChild(sp); last = i + all.length; return all; });
  if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
  pe.replaceChild(frag, node);
}
function iconize(root){
  if (root.nodeType === 3){ iconText(root); return; } if (root.nodeType !== 1 || root.closest("svg,textarea,script,style")) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), list = []; let n; while ((n = w.nextNode())) if (EIRE.test(n.nodeValue)){ EIRE.lastIndex = 0; list.push(n); } else EIRE.lastIndex = 0;
  list.forEach(iconText);
}
new MutationObserver(ms => { for (const m of ms){ if (m.type === "characterData") iconText(m.target); else m.addedNodes.forEach(iconize); } }).observe(document.body, {childList:true, subtree:true, characterData:true});
iconize(document.body);

/* ================= derived: my stats ================= */
/* Records by kind, indexed once per saved state. Every save swaps S.mine for a new object, so its identity is the cache key.
   Callers get their own array (many sort it in place). */
let MINE_OF = null, MINE_KEY = null;
const mineOf = kind => { if (MINE_KEY !== S.mine){ MINE_KEY = S.mine; MINE_OF = new Map(); }
  let list = MINE_OF.get(kind); if (!list){ list = Object.values(S.mine).filter(d => d.kind === kind); MINE_OF.set(kind, list); } return list.slice(); };
const WDORD = [1,2,3,4,5,6,0];
const clampN = (x,lo,hi) => Math.min(hi, Math.max(lo, +x || lo));
const isSched = (q, t) => occursOn(qRepeat(q), koreaDate(t));
const NTH = ["첫째", "둘째", "셋째", "넷째", "다섯째"];
function repeatLabel(q){
  const r = qRepeat(q), dl = WDORD.filter(i => (r.days || []).includes(i)).map(i => WD[i]).join("·");
  switch (r.type){
    case "daily": return "매일";
    case "weekly": return (r.days || []).length >= 7 ? "매일" : "매주 " + dl;
    case "biweekly": return `${clampN(r.weeks || 2, 2, 4)}주마다 ${dl}`;
    case "every": return `${clampN(r.every || 3, 2, 30)}일마다`;
    case "monthly": return r.day >= 31 ? "매월 마지막 날" : `매월 ${clampN(r.day || 1, 1, 31)}일`;
    case "monthn": { const m = clampN(r.months || 3, 2, 12), dd = r.day >= 31 ? "마지막 날" : `${clampN(r.day || 1, 1, 31)}일`; return m === 12 ? `매년 ${+(r.anchor || today()).slice(5, 7)}월 ${dd}` : `${m}개월마다 ${dd}`; }
    case "monthwd": { const m = clampN(r.months || 1, 1, 12), n = +(r.nth || 1), w = `${n === -1 ? "마지막" : NTH[n - 1]} ${WD[+(r.wd ?? 1)]}요일`; return m === 1 ? `매월 ${w}` : m === 12 ? `매년 ${+(r.anchor || today()).slice(5, 7)}월 ${w}` : `${m}개월마다 ${w}`; }
    case "runrest": { const od = WDORD.filter(i => (r.offDays || []).includes(i)).map(i => WD[i]).join("·"); return `${clampN(r.on || 2, 1, 13)}일 하고 ${clampN(r.off || 1, 1, 13)}일 쉬기${od ? ` · ${od} 쉼` : ""}`; }
  }
  return "매주";
}
const streakUnit = q => (qRepeat(q).type === "daily" || qRepeat(q).type === "weekly") ? "일" : "회";
/* Walks up to ~400 days back and the whole history forward, and is asked for the same habit several times per frame
   (rows, cards, totals), so the result is kept per record until the record, the rest days or the date changes. */
const STREAKS = new WeakMap();
function streakOf(q){
  const t0 = today(), rest = S.mine.rest, hit = STREAKS.get(q); if (hit && hit.t === t0 && hit.r === rest) return hit.v;
  const done = q.done || {}, rd = restDays(), rep = qRepeat(q), now = Date.now(), from = dayStart(q.createdAt || 0); let cur = 0, t = now;
  for (let i = 0; i < 400; i++){
    if (t < from) break;
    const k = koreaDate(t);
    if (occursOn(rep, k)){ if (rd[k]){} else if (done[k]) cur++; else if (i > 0) break; }
    t -= DAY;
  }
  let best = 0, run = 0; t = new Date(koreaDate(q.createdAt || now)+'T00:00:00+09:00').getTime();
  while (t <= now){
    const k = koreaDate(t);
    if (occursOn(rep, k)){ if (rd[k]){} else if (done[k]){ run++; if (run > best) best = run; } else if (k !== t0) run = 0; }
    t += DAY;
  }
  const v = {cur, best:Math.max(best, cur), total:Object.keys(done).length};
  STREAKS.set(q, {t:t0, r:rest, v}); return v;
}
const normQ = n => String(n || "").replace(/\s+/g, " ").trim().toLowerCase();
const dupQ = (name, except) => mineOf("quest").some(q => q.id !== except && normQ(q.name) === normQ(name));
const DUPMSG = "같은 이름의 일일 퀘스트가 이미 있어요";
function computeMine(){
  let best = 0, td = 0;
  for (const q of mineOf("quest")) best = Math.max(best, streakOf(q).best);
  for (const m of mineOf("mission")) if (m.done) td++;
  const doneMine = Object.values(S.projects).filter(p => p.owner === S.me && p.status === "done");
  const gd = doneMine.filter(p => !p.parentId).length;
  return {...economySummary(S), best, md:td, pd:gd};
}
function statsOf(uid){
  if (uid === S.me && MY) return MY;
  const s = (S.profiles[uid] || {}).stats || {};
  return {xp:s.xp||0, gold:s.gold||0, best:s.best||0, md:s.md||0, pd:s.pd||0, ...levelOf(s.xp||0)};
}
const prof = id => S.profiles[id] || {};
const nameOf = id => prof(id).nick || S.names[id] || "이름 없는 플레이어";
const hasProfile = () => !!(S.me && S.profiles[S.me]);
const canAct = () => S.canWrite && hasProfile();
const pendingTo = u => !!(S.followPending && S.followPending[u]);
const followReqs = () => (S.followReqs || []).filter(x => !isBlocked(x.uid));
const isFollowing = (a, b) => !!S.follows[keyOf(a)+"~"+keyOf(b)] && !(a === S.me && pendingTo(b));
const folLabel = u => isFollowing(S.me, u) ? "팔로잉 ✓" : pendingTo(u) ? "요청됨" : "팔로우";
/* 사진 주소: 이 기기 기록(S.media) 또는 배포판 커뮤니티에서 받은 다른 사람 사진의 임시 주소(S.remote) */
const mediaSrc = k => (k && (S.media[k] || (S.remote && S.remote[k]))) || "";
/* 꾸민 캐릭터(부품 겹치기). 작은 자리(64px 이하)는 머리·어깨만 */
/* 꾸민 캐릭터: 어디서나 전신. 캐릭터 칸(.av·프로필·대시보드)에서는 칸에 맞춰 크게, 둘레에 여백을 조금 남긴다(shell.html) */
function dollFig(cfg, size){ return `<span class="avatar-doll" style="width:${size}px;height:${size}px"><img src="${dollSrc(cfg)}" alt="" draggable="false"></span>`; }
/* 캐릭터는 꾸민 캐릭터(부품 겹치기) 하나뿐. 아직 꾸미지 않은 사람은 계정마다 정해진 기본 캐릭터(어느 기기에서 봐도 같다) */
const seedDoll = k => { let h = 2166136261; for (const ch of String(k || "quest")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return randomDoll(() => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 10000) / 10000); };
const dollOf = uid => cleanDoll(prof(uid).doll) || seedDoll(uid);
const fig = (uid, size) => dollFig(dollOf(uid), size);
/* 새 캐릭터(테스트판) 그림을 다 불러오면 캐릭터가 들어간 화면을 다시 그린다 */
onDollReady(() => { try { if (S.mode !== "loading") render(); if (S.compose) renderSheet(); } catch (e) { /* 아직 화면 준비 전이면 다음 그리기 때 나온다 */ } });
/* 프로필 사진(2026-12-21): 프로필 화면·커뮤니티·랭킹의 얼굴 자리는 캐릭터 대신 올린 사진. 사진이 없으면 기본 사람 아이콘.
   대시보드·상점·인벤토리의 큰 캐릭터는 그대로 */
const PERSON_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="4.2" fill="currentColor"/><path d="M3.8 21c.9-4.2 4.2-6.6 8.2-6.6s7.3 2.4 8.2 6.6z" fill="currentColor"/></svg>`;
const faceKey = uid => { const f = prof(uid).face; return typeof f === "string" && f ? f : ""; };
/* 사진이 아직 안 불러와졌으면 data-k로 불러온다(loadMedia) */
const photoFig = (key, src) => key || src ? `<span class="pfph"${key && !src ? ` data-k="${esc(key)}"` : ""}>${src ? `<img src="${esc(src)}" alt="" draggable="false">` : ""}</span>` : `<span class="pfph none">${PERSON_SVG}</span>`;
const face = uid => { const k = faceKey(uid); return k.startsWith("data:image/") ? photoFig("", k) : photoFig(k, k ? mediaSrc(k) : ""); };
const av = (uid, size, act = true) => `<${act?`button data-act="profile" data-u="${esc(uid)}" aria-label="${esc(nameOf(uid))} 프로필"`:"span"} class="av pf ${uid===S.me?'eco-avatar':''}" style="width:${size}px;height:${size}px">${face(uid)}</${act?"button":"span"}>`;
const liked = p => on((p.reactions||{})[S.me]);
const likeN = p => Object.values(p.reactions||{}).filter(on).length;
const SETDEF = {notif:{like:true, reply:true, follow:true, join:true}, blocked:[], hidden:[], hidePosts:[]};
const getSet = () => { const d = S.mine.settings || {}; return {notif:{...SETDEF.notif, ...(d.notif||{})}, blocked:d.blocked || [], hidden:d.hidden || [], hidePosts:d.hidePosts || [], push:!!d.push, pushLead:[0,5,10,30,60].includes(d.pushLead) ? d.pushLead : 10, actSeen:+d.actSeen || 0, fgOff:!!d.fgOff, nav:d.nav && typeof d.nav === "object" && !Array.isArray(d.nav) ? d.nav : {}, pref:d.pref && typeof d.pref === "object" && !Array.isArray(d.pref) ? d.pref : {}}; };
/* 읽은 알림 시각과 시작 가이드 닫음은 계정 설정에 같이 저장한다. 다시 로그인해 기기 사본이 지워져도 읽은 알림이 새 알림으로 뜨지 않게 한다. */
const seenAt = () => Math.max(actSeen, getSet().actSeen);
const saveSet = patch => { if (!S.me || TRIAL) return; const st = {kind:"settings", ...getSet(), ...patch}; api.putMine("settings", st).catch(() => {}); };
const isBlocked = u => getSet().blocked.includes(u);
const canSee = p => p.author === S.me || (!isBlocked(p.author) && !getSet().hidePosts.includes(p.id) && (!prof(p.author).private || isFollowing(S.me, p.author)));
const hiddenHit = t => { const ws = getSet().hidden; return ws.length && ws.some(w => w && String(t||"").includes(w)); };
/* per-render index: replies by post, numeric values by ref (O(n) once instead of O(n) per post) */
let IXC = null;
function IX(){ if (IXC) return IXC; const rb = new Map(), vb = new Map();
  for (const r of Object.values(S.replies)){ let a = rb.get(r.postId); if (!a) rb.set(r.postId, a = []); a.push(r); }
  for (const a of rb.values()) a.sort((x,y) => x.createdAt - y.createdAt);
  for (const x of Object.values(S.feed)) if (x.ref && typeof x.value === "number"){ let a = vb.get(x.ref.id); if (!a) vb.set(x.ref.id, a = []); a.push(x); }
  for (const d of Object.values(S.mine)) if (d.kind === "mlog" && d.projectId){ let a = vb.get(d.projectId); if (!a) vb.set(d.projectId, a = []); (d.logs || []).forEach((l, i) => a.push({id:d.id + "~" + i, value:l.v, createdAt:l.at, _priv:true, ref:{id:d.projectId}})); }
  // Q-H02: 스테이지 기록은 스테이지 것으로만 둔다(메인 퀘스트 기록에 섞으면 마지막 값이 메인 값을 덮어썼다). 메인 값 계산은 lastVal에서.
  for (const a of vb.values()) a.sort((x,y) => x.createdAt - y.createdAt);
  return IXC = {rb, vb}; }
const valHist = id => IX().vb.get(id) || [];
const valLatest = id => { const h = valHist(id); return h.length ? h[h.length-1] : undefined; };
const repliesOf = pid => (IX().rb.get(pid) || []).filter(r => r.author === S.me || (!isBlocked(r.author) && !hiddenHit(r.text)));
const feedSorted = () => Object.values(S.feed).filter(canSee).sort((a,b) => b.createdAt - a.createdAt);
/* 테마 색(설정 > 화면): 계정에 저장. 기본(Mono) 외에는 <html data-accent>로 CSS 색 값을 바꾼다 */
const ACCENTS = [["mono","Mono","#222224","#E8E8EA"],["forest","Forest","#1E6B52","#6CC7A0"],["slate","Slate","#46566A","#A9B8CB"]]; /* [키, 이름, 라이트 색, 다크 색] */ /* 첫 번째(Mono)가 기본. 예전에 고른 다른 색은 Mono로 */
const accentNow = () => { const v = acctGet("accent", "mono"); return ACCENTS.some(a => a[0] === v) ? v : "mono"; };
let ACC_ON = null; /* 바뀔 때만 속성을 건드린다(그릴 때마다 불림) */
function applyAccent(){ const v = accentNow(), el = document.documentElement; if (v === ACC_ON) return; ACC_ON = v; if (v === "mono") el.removeAttribute("data-accent"); else el.setAttribute("data-accent", v); }
function applyTheme(){ const t = LS.get("theme", "system"), el = document.documentElement; if (t === "system") el.removeAttribute("data-theme"); else el.setAttribute("data-theme", t); }
function goalProgress(p){
  if (p.owner === S.me){ const ids = famIds(p), ms = mineOf("mission").filter(m => ids.includes(m.projectId)); return {done:ms.filter(m => m.done).length, total:ms.length}; }
  return {done:num(p.progress && p.progress.done), total:num(p.progress && p.progress.total)};
}
/* 일일 퀘스트 순서: 시간을 정한 습관을 이른 시간부터, 시간 없는 습관은 그 뒤 만든 순서. 앞 행동으로 연결한 습관은 chainSort가 앞 습관 바로 뒤에 붙인다. */
/* 일일 퀘스트 순서: 시간 순(분으로 비교해 "9:00"·"09:00" 모두 맞게), 시간 없는 것은 뒤, 같으면 만든 순 */
const hMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || "")); return m ? +m[1] * 60 + +m[2] : 1e9; };
const habitOrder = (a, b) => hMin(a.time) - hMin(b.time) || (a.createdAt||0) - (b.createdAt||0);
/* 그날만 바꾼 시간(timeOn[날짜])이 있으면 그 시간. 저장할 때는 쓰지 않는다(표시·정렬용) */
const hTimeOn = (q, d) => (q.timeOn || {})[d] || q.time;
const todayHabits = () => { const k = today(); return chainSort(mineOf("quest").filter(q => q.active !== false && isSched(q, Date.now())).sort((a, b) => habitOrder({...a, time:hTimeOn(a, k)}, {...b, time:hTimeOn(b, k)}))); };

/* ================= render core ================= */
let raf = 0;
function schedule(){ if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); }
const WEB = matchMedia("(min-width:1024px)");
S.navMini = !!LS.get("navMini", false);
WEB.addEventListener && WEB.addEventListener("change", () => schedule());
/* 퀘스트 제목은 줄바꿈 없이 한 줄: 넘치면 글자 크기를 줄인다(최소 12px, 그래도 넘치면 말줄임) */
/* 긴 제목은 한 줄에 다 보이도록 글자를 줄인다. PC 대시보드 퀘스트 카드는 칸이 좁아 10px까지 줄인다(2026-12-14) */
/* 글자 폭은 소수점까지 재서 비교한다. scrollWidth는 정수로 반올림돼 0.1px만 넘쳐도 '…'로 잘리는 경우를 놓친다(2026-12-14) */
function fitTitles(){ if (!document.createRange) return; const rg = document.createRange(), over = el => { rg.selectNodeContents(el); return rg.getBoundingClientRect().width > el.getBoundingClientRect().width - 1; };
  document.querySelectorAll(".pcard .cname .cnm").forEach(el => { el.style.fontSize = ""; if (WEB.matches || !el.offsetWidth) return; let fs = parseFloat(getComputedStyle(el).fontSize) || 22; while (el.scrollWidth > el.clientWidth + 0.5 && fs > 11){ fs -= 0.5; el.style.fontSize = fs + "px"; } }); /* 휴대폰: 긴 이름은 글자를 줄여 한 줄에 */
  document.querySelectorAll(".gth h2, .pgc .pgtl h3").forEach(el => { el.style.fontSize = ""; if (!el.offsetWidth) return; let fs = parseFloat(getComputedStyle(el).fontSize) || 18; const min = WEB.matches && el.closest(".wd-ggrid") ? 10 : 12; while (over(el) && fs > min){ fs -= 0.5; el.style.fontSize = fs + "px"; } }); }
/* 가운데 정렬 여러 줄 설명: 고르게 나뉜 줄 중 가장 긴 줄 폭으로 칸을 줄이고 양 끝을 맞춰 모든 줄 폭을 같게(2026-12-14) */
function evenLines(){ document.querySelectorAll("p.jl").forEach(p => { p.classList.remove("jl"); p.style.width = ""; }); } /* 양쪽 맞춤은 공백이 커져서 쓰지 않음(2026-12-14) */
function wdNavFit(){ const g = document.querySelector(".wd-goals .wd-ggrid"), n = document.querySelector(".wd-goals .wd-ovnav"); if (g && n) n.hidden = g.scrollWidth <= g.clientWidth + 2; }
let fitT = 0; addEventListener("resize", () => { clearTimeout(fitT); fitT = setTimeout(() => { fitTitles(); wdNavFit(); evenLines(); }, 120); });
/* 웹 글꼴이 늦게 바뀌어 글자 폭이 달라지면 다시 맞춘다 */
try { document.fonts && (document.fonts.ready.then(() => fitTitles()), document.fonts.addEventListener("loadingdone", () => fitTitles())); } catch (_) {}
/* 한글 입력 조합 중에는 화면을 다시 그리지 않는다(다시 그리면 입력칸이 새로 만들어져 'ㅎㄹㅇㄴ'처럼 자모가 흩어진다). 조합이 끝나면 미뤄 둔 그리기를 한다 */
let imeOn = false, imePend = false;
document.addEventListener("compositionstart", () => { imeOn = true; });
document.addEventListener("compositionend", () => { imeOn = false; if (imePend){ imePend = false; setTimeout(render, 0); } });
function render(){ { const a = document.activeElement; if (imeOn && a && a.closest && a.closest("#app")){ imePend = true; return; } } requestAnimationFrame(fitTitles); { const a = document.activeElement; if (S.view.name === "learn" && a && a.closest && a.closest("#nted")){ S.lpPending = true; return; } } IXC = null;
  try { syncPrefs(); applyAccent(); } catch {}
  MY = S.me ? computeMine() : null;
  /* ID가 없으면(새 회원·기존 회원 모두) 한 번 정하게 한다 */
  if (handleCan() && S.me && !entryScreen){
    if (S.handle === undefined){ S.handle = null; account.handle.mine().then(m => { S.handle = m || {handle:null}; schedule(); }, () => { S.handle = undefined; }); }
    else if (S.handle && !S.handle.handle && !S.compose){ S.compose = {type:"handle", required:true}; account.handle.suggest().then(v => { const c = S.compose; if (c && c.type === "handle" && !S.drafts["ep-id"] && !c.idInit){ c.idInit = v || ""; renderSheet(); } }, () => {}); setTimeout(renderSheet); }
  }
  /* 지금 보는 다른 회원 프로필·스토리를 커뮤니티 받기에 알린다(그 사람의 오래된 글·팔로우까지 받게) */
  if (community && community.focus) community.focus({uid:S.view.name === "profile" && S.view.uid !== S.me ? S.view.uid : null, post:S.view.name === "post" ? S.view.pid : null});
  const setup = !!entryScreen || !hasProfile();
  document.body.classList.toggle('onboarding', setup);
  if (setup && S.mode !== 'loading'){
    setHtml($('#topbar'), ''); setHtml($('#nav'), ''); setHtml($('#replybar'), ''); setHtml($('#pill'), '');
    $('#app').dataset.v = entryScreen === 'login' ? 'login' : 'profile';
    $('#app').dataset.pt = '';
    $('#app').innerHTML = entryScreen === 'login' ? loginScreen() : onboarding();
    loadMedia(document);
    return;
  }
  renderTop(); renderNav();
  if (S.mode === "loading"){ if (!$("#app").querySelector(".qload")) $("#app").innerHTML = loadView(); return; }
  const a = document.activeElement, fid = a && a.id && a.closest && a.closest("#app") ? a.id : null;
  const sel = fid && a.selectionStart != null ? [a.selectionStart, a.selectionEnd] : null;
  const v = S.view.name;
  if (v === "profile" && !S.view.uid) S.view.uid = S.me;
  rollOver(); fixGoals();
   const dash = v === "dash" && hasProfile();
  $("#app").innerHTML = (dash ? wrapBanner() : "") + (dash || v === "qmanage" ? firstGame() : "") + (dash ? viewWebDash() : ({today:viewToday, feed:viewFeed, post:viewPost, project:viewGoal, profile:viewProfile, activity:viewActivity, settings:viewSettings, qmanage:viewQManage, daily:viewDaily, stats:viewStats, shop:viewShop, cal:viewCalPage, notes:viewNotes, rank:viewRank, learn:viewLearn, calday:viewCalDay, dash:viewFeed, write:viewWrite}[v] || viewToday)());
  { const gg = dash && $(".wd-goals .wd-ggrid"); if (gg && S.wdGs) gg.scrollLeft = S.wdGs; if (dash) requestAnimationFrame(wdNavFit); requestAnimationFrame(evenLines); }
  $("#app").dataset.v = S.me && !hasProfile() && S.canWrite ? "profile" : dash ? "dash" : v; $("#app").dataset.pt = v === "profile" || v === "today" ? (S.profTab || "") : "";
  renderReplyBar(); renderPill(); alignTop(); { const w = document.querySelector(".gmwk"), th = w && w.querySelector(".wgc.head.is-today"); if (w && th && w.scrollWidth > w.clientWidth && w.dataset.s !== "1"){ w.dataset.s = "1"; w.scrollLeft = Math.max(0, th.offsetLeft - 8); } }
  if (fid){ const el = document.getElementById(fid); if (el){ el.focus({preventScroll:true}); if (sel && el.setSelectionRange) try{ el.setSelectionRange(sel[0], sel[1]); }catch(e){} } }
  loadMedia(document);
  { const fm = document.getElementById("feedmore"); if (fm){ if (S._feedIO) S._feedIO.disconnect();
      S._feedIO = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; S._feedIO.disconnect(); const shown = S.feedN || 20, total = feedSorted().length;
        if (shown < total){ S.feedN = shown + 20; schedule(); return; }
        /* 받아 둔 글을 다 봤으면 서버에서 더 받는다(2초에 한 번까지) */
        if (community && community.more && !S.loadingMore && Date.now() - (S.moreAt || 0) > 2000){ S.moreAt = Date.now(); S.loadingMore = true; schedule();
          Promise.resolve(community.more()).catch(() => {}).finally(() => { S.loadingMore = false; S.feedN = shown + 20; schedule(); }); } }, {rootMargin:"600px 0px"});
      S._feedIO.observe(fm); } }
  { const pm = document.getElementById("profmore"); if (pm){ if (S._profIO) S._profIO.disconnect();
      S._profIO = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; S._profIO.disconnect(); S.profN = (S.profN || 20) + 20; schedule(); }, {rootMargin:"600px 0px"}); S._profIO.observe(pm); } }
  const wgs = document.getElementById("wgscroll");
  if (wgs){ const key = "w" + wgs.dataset.d;
    if (S.wgKey === key && S.wgTop != null){ wgs.scrollTop = S.wgTop; wgs.scrollLeft = S.wgLeft || 0; }
    else { const nowH = new Date().getHours() || 24, hasToday = !!wgs.querySelector(".head.is-today"), target = hasToday ? nowH : (+wgs.dataset.first || 9);
      // 9줄이 칸에 딱 맞게 보이도록, 기준 시각이 맨 위에서 두 번째 줄이 되게 시간 경계에 맞춘다
      const head = wgs.querySelector(".head"), hh = head ? head.offsetHeight : 0, lab = wgs.querySelector(`.tlab[data-h="${Math.max(1, target - 1)}"]`) || wgs.querySelector(`.tlab[data-h="${target}"]`);
      if (lab) wgs.scrollTop = Math.max(0, lab.offsetTop - hh);
      const th = wgs.querySelector(".head.is-today"), labW = 52;
      wgs.scrollLeft = th ? Math.max(0, th.offsetLeft - labW - (wgs.clientWidth - labW - th.offsetWidth) / 2) : 0;
      S.wgKey = key; S.wgTop = wgs.scrollTop; S.wgLeft = wgs.scrollLeft; }
    wgs.onscroll = () => { S.wgKey = key; S.wgTop = wgs.scrollTop; S.wgLeft = wgs.scrollLeft; }; }
  const tls = document.getElementById("tlscroll");
  if (tls){ const key = tls.dataset.d;
    if (S.tlKey === key && S.tlTop != null) tls.scrollTop = S.tlTop;
    else { const nowH = new Date().getHours() || 24, target = tls.dataset.d === today() ? nowH : (+tls.dataset.first || 9);
      const row = tls.querySelector(`[data-h="${Math.max(1, target - 1)}"]`) || tls.querySelector(`[data-h="${target}"]`); tls.scrollTop = row ? Math.max(0, row.offsetTop) : 0; S.tlKey = key; S.tlTop = tls.scrollTop; }
    tls.onscroll = () => { S.tlKey = key; S.tlTop = tls.scrollTop; }; }
  const ycur = document.querySelector(".ymon.ycur");
  if (ycur && S.yCenter){ S.yCenter = false; if (S.view.name === "cal") requestAnimationFrame(() => window.scrollTo(0, 0)); } // 연 보기는 맨 위(1월)부터
  if (S.toCal && S.view.name === "dash"){ S.toCal = false; const dc = document.querySelector(".dcal"); if (dc) setTimeout(() => { try { dc.scrollIntoView({block:"start"}); } catch (_) {} }, 80); }
  if (S.me && S.lastXp != null){
    /* 이미 알려 준 알림은 다시 띄우지 않는다: 마지막으로 알린 시각을 기기에 저장하고, 처음엔 지금까지 온 알림을 모두 '알림 끝'으로 본다(서버 시계가 조금 빨라도 새로고침마다 뜨지 않게). */
    const acts = activityItems(); if (S.notifiedAt == null){ S.notifiedAt = Math.max(LS.get("notifiedAt", 0) || 0, Date.now(), ...acts.map(x => +x.at || 0)); LS.set("notifiedAt", S.notifiedAt); }
    const fresh = acts.filter(x => x.at > S.notifiedAt && x.at > seenAt());
    if (fresh.length){ S.notifiedAt = Math.max(...fresh.map(x => x.at)); LS.set("notifiedAt", S.notifiedAt); toast(actText(fresh[0]) + (fresh.length > 1 ? ` 외 ${fresh.length-1}건` : "")); }
  }
  if (S.pop){ const pp = S.pop; if (Date.now() - pp.at > 2000) S.pop = null; else { const el = [...document.querySelectorAll(`.check.on[data-id="${pp.id}"]`)].find(x => x.offsetParent); if (el){ S.pop = null; el.classList.remove("bump"); requestAnimationFrame(() => el.classList.add("bump")); } } }
  if (MY && hasProfile()){
    /* 경험치를 받으면 방금 누른 자리에서 '+N XP'가 살짝 떠올랐다 사라진다(어디서 받든 같은 방식).
       레벨업은 레벨업 팝업, 퀘스트 달성처럼 축하 화면이 뜨는 큰 보상은 숫자를 띄우지 않는다(S.quietXp). */
    if (S.lastXp != null && MY.xp > S.lastXp){ if (MY.L > S.lastLv){ const now = appliedStats(); levelUp(MY.L, Object.fromEntries(AREA_KEYS.map(k => [k, now[k] - ((S.lastApplied || {})[k] || 0)]))); } else if (!S.quietXp) xpFloat(MY.xp - S.lastXp); S.quietXp = false; }
    S.lastXp = MY.xp; S.lastLv = MY.L;
    S.lastApplied = appliedStats(); // 레벨 업 팝업의 +N: 레벨 업 전후 적용된 능력치 차이
  }
}
const isMine = () => S.view.name === "profile" && S.view.uid === S.me;
/* PC: 상단 알림·프로필 버튼을 화면마다 다른 본문 폭의 오른쪽 끝에 맞춘다 */
/* 캘린더 퀘스트 카드 제목이 잘리면 천천히 왼쪽으로 흘려서 끝까지 보여 준다 */
function alignTop(){ const tb = $("#topbar"), app = $("#app"); if (!tb || !app) return; try { const ref = app.dataset.v === "cal" && app.querySelector(":scope > .seg") || app, mw = WEB.matches ? getComputedStyle(ref).maxWidth : "none"; tb.style.maxWidth = mw && mw !== "none" ? mw : ""; } catch (_) {} }
try { addEventListener("resize", () => alignTop()); } catch (_) {}
function renderTop(){
  if (S.fromDash && S.view.name !== S.fromDash) S.fromDash = null; /* 대시보드 제목으로 들어온 화면을 벗어나면 뒤로 표시를 끈다 */
  const v = S.view.name, sub = (S.fromDash === v) || v === "post" || v === "learn" || v === "calday" || v === "project" || v === "activity" || v === "settings" || v === "stats" || v === "daily" || v === "write" || (v === "profile" && S.view.uid !== S.me);
  const title = {rank:"랭킹", today:"퀘스트", feed:"커뮤니티", post:"답글", project:isProj(S.projects[S.view.pid]) ? "스테이지" : "메인 퀘스트", activity:"알림", settings:"설정", qmanage:"퀘스트", daily:"일일 퀘스트", stats:"프로필", shop:"상점", cal:"캘린더", notes:"자료실", learn:"학습", calday:S.view.date ? `${fmtD(S.view.date)} 기록` : "기록", dash:"대시보드", write:S.wrMode === "dump" ? "브레인 덤프" : "스토리 쓰기"}[v] || (isMine() ? "프로필" : "");
  const sa = seenAt(), n = activityItems().filter(x => x.at > sa).length + followReqs().filter(x => !(x.at <= sa)).length;
  setHtml($("#topbar"), `${sub ? `<button class="iconbtn back" data-act="back" aria-label="뒤로">${I.back}</button>` : `<button class="iconbtn menubtn" data-act="drawer" aria-label="메뉴 열기" aria-expanded="${document.body.classList.contains("drawer")}">${MENU_SVG}</button>`}<h1${sub ? "" : ' class="tmain"'}>${title}</h1>
    ${S.me && !TRIAL && v !== "settings" ? `<button class="iconbtn" data-act="go" data-v="activity" aria-label="알림"${v === "activity" ? ' aria-current="page"' : ""}>${I.bell}${n ? `<span class="dot num">${n>99?"99+":n}</span>` : ""}</button>` : ""}
    ${hasProfile() && v !== "settings" ? `<a class="iconbtn" href="#me" aria-label="프로필"${isMine() ? ' aria-current="page"' : ""}>${PROFILE_SVG}</a>` : ""}`);
}
/* 메뉴: 사용자가 순서를 정한다(설정 › 메뉴 순서). 데스크탑은 사이드바에 전부 + 설정, 휴대폰은 하단에 앞의 5개 + 왼쪽 위 메뉴(서랍)에 전부 + 설정. */
/* 인벤토리(산 캐릭터 아이템을 보고 갈아입는 곳) */
const RANK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a2 2 0 0 0 2 4h1M16 6h3a2 2 0 0 1-2 4h-1M12 13v4M8 20h8M10 17h4"/></svg>`;
const NAV = {
  "#qmanage": ["퀘스트", `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4"/><path d="M5 4.5h11.5l-2.2 3.75 2.2 3.75H5"/></svg>`, v => v === "qmanage"],
  "#dash": ["대시보드", `${I.dash}`, v => v === "dash"],
  "#feed": ["커뮤니티", `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="7.5" r="3"/><path d="M2.5 20v-2a6.5 6.5 0 0 1 13 0v2M16 4.7a3 3 0 0 1 0 5.6M18 12a6 6 0 0 1 3.5 5.5V20"/></svg>`, v => v === "feed"],
  "#notes": ["자료실", `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5V18a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V9a1.5 1.5 0 0 0-1.5-1.5h-7L10 5H5a1.5 1.5 0 0 0-1.5 1.5Z"/><path d="M8 12.5h8M8 15.5h5"/></svg>`, v => v === "notes" || v === "learn"],
  "#shop": ["상점", `${I.bag}`, v => v === "shop"],
  "#cal": ["캘린더", `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>`, v => v === "cal" || v === "calday"],
  ...(ranking && !TRIAL ? {"#rank": ["랭킹", RANK_SVG, v => v === "rank"]} : {})
}; /* 캘린더 메뉴(2026-12-14 다시 만듦): 따로 캘린더 화면. 대시보드 맨 아래 캘린더도 그대로 둔다 */
const NAV_DEFAULT = ["#dash", "#feed", "#shop", "#notes", "#qmanage", "#cal", "#rank"].filter(k => NAV[k]), NAV_BAR = 4;
const PLUS_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg>`;
/* 프로필(내 스토리·캐릭터): 상단 알림 옆 버튼, PC 사이드바·휴대폰 왼쪽 메뉴(서랍)의 설정 위 */
const PROFILE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M4.5 20.2c.9-3.7 3.9-5.9 7.5-5.9s6.6 2.2 7.5 5.9"/></svg>`;
/* 프로필도 메뉴 편집에서 순서를 바꾸고 숨길 수 있다(기본은 맨 아래, 설정 바로 위). 맨 위 알림 옆 단추는 그대로 */
NAV["#me"] = ["프로필", PROFILE_SVG, () => isMine()]; NAV_DEFAULT.push("#me");
/* 메뉴 편집은 PC(사이드바)와 모바일(하단 메뉴·서랍)을 따로 저장한다 */
const navPC = () => { try { return typeof matchMedia === "function" && matchMedia("(min-width:1024px)").matches; } catch { return false; } };
const NAVK = pc => pc ? "navOrderPC" : "navOrder", NAVH = pc => pc ? "navHidePC" : "navHide";
/* 메뉴 편집 값은 계정 설정에 저장한다(어느 기기에서 로그인해도 같다). 계정이 없거나 체험판이면 기기에 저장 */
const navAcct = () => !!(S.me && !TRIAL && S.mine);
const navGet = k => { const a = navAcct() ? getSet().nav : null; return a && Object.hasOwn(a, k) ? a[k] : LS.get(k, []); };
/* 화면 설정(글자 크기·정보 칸·자료실 보기·캘린더 필터·결산 안내 닫음)도 계정에. 없으면 기기 값 */
const acctGet = (k, def) => { const a = navAcct() ? getSet().pref : null; return a && Object.hasOwn(a, k) ? a[k] : LS.get(k, def); };
const acctPut = (k, v) => { try { LS.set(k, v); } catch {} if (!navAcct()) return; const pref = {...getSet().pref, [k]:v}; S.mine.settings = {...(S.mine.settings || {}), kind:"settings", pref}; S._prefKey = JSON.stringify(pref); saveSet({pref}); };
/* 계정 설정이 들어오면(로그인·다른 기기에서 바꿈) 화면 값에 반영 */
function syncPrefs(){ const p = navAcct() ? getSet().pref : null, key = JSON.stringify(p || {}); if (key === S._prefKey) return; S._prefKey = key; if (!p) return;
  if (["s","m","l"].includes(p.edFs)) S.edFs = p.edFs; if ("propsHide" in p) S.propsHide = !!p.propsHide; if (p.ntView && typeof p.ntView === "object" && !Array.isArray(p.ntView)) S.ntView = p.ntView; if ("calF" in p) S.calF = null; if (["s","m","l"].includes(p.lnFs)) S.lnFs = p.lnFs; }
const navPut = (k, v) => { LS.set(k, v); if (!navAcct()) return; const nav = {...getSet().nav, [k]:v}; S.mine.settings = {...(S.mine.settings || {}), kind:"settings", nav}; saveSet({nav}); };
const navOrder = (pc = false) => { const saved = navGet(NAVK(pc)), list = (Array.isArray(saved) ? saved : []).filter((h, i, a) => Object.hasOwn(NAV, h) && a.indexOf(h) === i);
  return [...list, ...NAV_DEFAULT.filter(h => !list.includes(h))]; };
/* 메뉴 편집에서 숨긴 메뉴(대시보드는 숨길 수 없다). 사이드바·서랍·하단 메뉴는 숨기지 않은 것만 */
const navHidden = (pc = false) => { const v = navGet(NAVH(pc)); return new Set((Array.isArray(v) ? v : []).filter(h => Object.hasOwn(NAV, h) && h !== "#dash")); };
const navShown = (pc = false) => { const hd = navHidden(pc); return navOrder(pc).filter(h => !hd.has(h)); };
const MENU_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg>`;
function renderNav(){
  const v = S.view.name, cur = c => c ? 'aria-current="page"' : "";
  const lists = pc => { const order = navShown(pc).filter(h => h !== "#me" || hasProfile());
  // 휴대폰 하단: 앞의 두 메뉴 · 스토리 쓰기(+) · 다음 두 메뉴. PC 사이드바에서는 +를 숨긴다.
  // 하단 메뉴는 메뉴 순서의 앞 4개, PC 사이드바·서랍은 메뉴 순서 그대로. 처음 배치도 메뉴 편집의 기본 순서와 같다(2026-12-23)
  const bar = order.slice(0, NAV_BAR), list = order;
  return {bar, list}; };
  const pcNow = navPC(), {bar, list} = lists(pcNow), mob = pcNow ? lists(false) : {bar, list};
  const write = hasProfile() && S.canWrite ? `<a href="#write" class="nwr" aria-label="스토리 쓰기" ${cur(v === "write")}>${PLUS_SVG}</a>` : "";
  // PC 사이드바 맨 위: 쓰기 버튼(스토리 · 브레인 덤프). 휴대폰에서는 하단 + 버튼을 쓰므로 숨긴다.
  const pcw = hasProfile() && S.canWrite ? `<a href="#write" class="pcwr" aria-label="남기기" ${cur(v === "write")}>${PLUS_SVG}<span>남기기</span></a>` : "";
  setHtml($("#nav"), `${pcw}${list.map(h => { const [l, svg, on] = NAV[h], bi = bar.indexOf(h); return (bi === 2 ? write : "") + `<a href="${h}"${bi < 0 ? ' class="nm"' : ""} aria-label="${l}" ${cur(on(v))}>${svg}<span>${l}</span></a>`; }).join("")}
    <a href="#settings" class="nset" aria-label="설정" ${cur(v === "settings")}>${I.gear}<span>설정</span></a>
    <button class="navtog" data-act="navtog" aria-label="${S.navMini ? "사이드바 펼치기" : "사이드바 접기"}" title="${S.navMini ? "펼치기" : "접기"}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/><path d="${S.navMini ? "M13.5 10l2 2-2 2" : "M16 10l-2 2 2 2"}" stroke-linecap="round"/></svg></button>`);
  document.body.classList.toggle("navmini", !!S.navMini);
  const item = (h, l, svg, on) => `<button type="button" data-act="navgo" data-v="${h.slice(1)}" ${cur(on)}>${svg}<span>${l}</span></button>`;
  setHtml($("#drawer"), `<div class="drw-bg" data-act="drawer-x"></div><nav class="drw" aria-label="전체 메뉴"><p class="drw-brand">${logoWord("qld")}<span class="sr-only">퀘스트</span></p>
    ${mob.list.map(h => item(h, NAV[h][0], NAV[h][1], NAV[h][2](v))).join("")}<div class="drw-foot">${item("#settings", "설정", I.gear, v === "settings")}</div></nav>`);
}
function drawer(open){
  document.body.classList.toggle("drawer", open);
  const mb = $(".menubtn"); if (mb) mb.setAttribute("aria-expanded", String(open));
  if (open){ const f = $("#drawer .drw button"); if (f) f.focus(); } else if (mb) mb.focus();
}
/* 첫 게임: 전자책 마지막의 6단계를 그대로 따라가는 체크리스트(본판·테스트판 공통). 퀘스트·대시보드 맨 위에 보이고, 닫으면 사라진다. */
const gt = r => `+${fmt(r.xp)} XP${r.coins ? ` · ${fmt(r.coins)}코인` : ""}`;
function firstGame(){
  if (!hasProfile() || LS.get("fgOff", 0) || getSet().fgOff) return "";
  const gs = goalsOf(S.me), ms = mineOf("mission"), g0 = gs.find(g => g.status !== "done");
  const steps = [
    ["메인 퀘스트 하나 만들기", "올해 꼭 깨고 싶은 큰 목표", !!gs.length, `data-act="sheet" data-k="add" data-v="big"`, "만들기", gt(CREATE_REWARD.main)],
    ["가장 작은 미션 넣기", "오늘 바로 할 수 있을 만큼 작게", !!ms.length, `data-act="taskadd"${g0 ? ` data-p="${esc(g0.id)}"` : ""}`, "추가하기", gt(GUIDE_REWARDS.mission)],
    ["일일 퀘스트 하나 만들기", "매일 이어 갈 습관을 '아주 쉬움'으로", !!mineOf("quest").length, `data-act="sheet" data-k="add" data-v="daily"`, "만들기", gt(GUIDE_REWARDS.daily)],
    ["상점에 나를 위한 보상 등록하기", "좋아하는 간식, 영화 한 편처럼", !!mineOf("reward").length, `data-act="sheet" data-k="reward"`, "등록하기", gt(GUIDE_REWARDS.reward)],
    ["첫 미션 끝내기", "대시보드에서 미션을 체크해요", ms.some(m => m.done), `data-act="go" data-v="dash"`, "체크하러 가기", `미션 보상 + 첫 완료 ${FIRST_DONE_COINS}코인`],
    ["모은 코인으로 보상 구매하기", "아주 작은 보상부터", Object.keys((S.economy && S.economy.purchases) || {}).length > 0, `data-act="go" data-v="shop"`, "상점 가기", gt(GUIDE_REWARDS.buy)]
  ];
  const n = steps.filter(x => x[2]).length, next = steps.findIndex(x => !x[2]);
  /* 다 마친 가이드는 숨긴다. 이번에 보는 중에 마친 경우에만 "마쳤어요" 카드를 한 번 보여 준다. */
  if (n === steps.length && !S.fgOpen) return ""; if (n < steps.length) S.fgOpen = true;
  return `<section class="card fgame"><div class="fgh"><b>${n === steps.length ? "시작 가이드를 마쳤어요!" : "시작 가이드"}</b><span class="num">${n}/${steps.length}</span><button class="iconbtn fgx" data-act="fg-off" aria-label="시작 가이드 닫기">${I.close}</button></div>
    <span class="bar"><i style="width:${n / steps.length * 100}%"></i></span>
    ${n === steps.length ? `<p class="fgdone">여섯 단계를 모두 해냈어요. 이제 같은 방식으로 다음 퀘스트를 깨 나가면 돼요.</p>` : `<ol class="fgl">${steps.map(([t, d, ok, act, btn, rw], i) => `<li class="${ok ? "ok" : i === next ? "now" : ""}"><span class="fgc" aria-hidden="true">${ok ? I.check : i + 1}</span><span class="t"><b>${t}</b>${i === next ? `<small>${d}</small>` : ""}</span>${i === next ? `<button class="btn sm" ${act}>${btn}</button>` : ""}</li>`).join("")}</ol>`}</section>`;
}
/* 답글 입력: 스레드 화면 아래 입력창에 바로 쓰고 오른쪽 보내기 버튼으로 올린다. 답글의 '답글'을 누르면 그 사람에게 다는 답글이 된다. */
const SEND_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>`;
function renderReplyBar(){
  const p = S.view.name === "post" && S.feed[S.view.pid], show = p && canAct() && !p.noReply;
  document.body.classList.toggle("has-replybar", !!show);
  if (!show){ setHtml($("#replybar"), ""); return; }
  if (S.replyFor !== p.id){ S.replyFor = p.id; S.replyTo = null; S.replyCid = null; }
  const to = S.replyTo && S.replies[S.replyTo], who = to ? to.author : p.author;
  const old = $("#rb-text"), typed = old ? old.value : (S.drafts["rb-text"] || "");
  const changed = setHtml($("#replybar"), `<div class="replybar"><div class="rbbox">${to ? `<div class="rbto"><span>${esc(nameOf(who))}님에게 답글</span><button type="button" data-act="rbto-x" aria-label="답글 대상 취소">취소</button></div>` : ""}
    <div class="rbrow">${av(S.me, 30, false)}<textarea id="rb-text" rows="1" maxlength="500" placeholder="${who === S.me ? "답글 남기기…" : esc(nameOf(who)) + "님에게 답글 남기기…"}" aria-label="답글 입력"></textarea>
    <button type="button" class="rbsend" data-act="send-reply" data-p="${p.id}" aria-label="답글 보내기" disabled>${SEND_SVG}</button></div></div></div>`);
  if (changed){ const t = $("#rb-text"); if (t){ t.value = typed; rbFit(t); } }
}
function rbFit(t){ t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 120) + "px"; const b = $(".rbsend"); if (b) b.disabled = !t.value.trim() || S.busy; }
document.addEventListener("input", e => { if (e.target && (e.target.id === "nf-body" || e.target.id === "nf-title" || (e.target.closest && e.target.closest("#nfed")))){ const sg = $("#overlay .ntsug"), kd = $("#overlay .ntkind"), ed = $("#nfed"); if (sg && kd && kd.classList.contains("memo")) sg.hidden = !NT_URL_RE.test((($("#nf-title")||{}).value || "") + " " + (ed ? ed.textContent : (($("#nf-body")||{}).value || ""))); } if (e.target && e.target.id === "rb-text"){ S.drafts["rb-text"] = e.target.value; rbFit(e.target); } if (e.target && e.target.hasAttribute && e.target.hasAttribute("data-grow")) growFit(e.target); });
/* 글이 늘어나면(엔터 포함) 입력창도 같이 길어진다. 너무 길면 그 안에서 스크롤 */
function growFit(t){ t.style.height = "auto"; t.style.height = (t.dataset.grow === "all" ? t.scrollHeight + 2 : Math.min(t.scrollHeight + 2, 480)) + "px"; } /* data-grow="all": 글이 길어져도 칸 안 스크롤 없이 끝까지 늘어난다(팝업이 스크롤) */

/* ================= 오늘 ================= */
/* ID(사용자 이름): 내 것은 서버에서 받아 둔 값, 다른 사람은 공개 프로필 값. @ 없이 보여 준다 */
const handleOf = uid => { const h = uid === S.me ? (S.handle && S.handle.handle) : (prof(uid) || {}).handle; return h && !handleError(h) ? h : ""; };
const HANDLE_MSG = {ok:"사용할 수 있는 ID예요", mine:"지금 쓰는 ID예요", taken:"이미 쓰는 ID예요", reserved:"쓸 수 없는 ID예요"};
const handleCan = () => !!(account && account.handle);
const nextChange = () => S.handle && S.handle.handle && S.handle.next_change && Date.parse(S.handle.next_change) > Date.now() ? S.handle.next_change : "";
function idField(c, required){ const cur = (S.handle && S.handle.handle) || "", v = S.drafts["ep-id"] ?? c.idInit ?? cur, lock = !required && nextChange(), d = lock ? new Date(nextChange()) : null;
  return `<div class="field"><label class="lab" for="ep-id">ID ${reqMark}</label><div class="idrow${lock ? " lock" : ""}"><input type="text" id="ep-id" maxlength="${HANDLE_MAX}" autocapitalize="off" autocomplete="username" spellcheck="false" value="${esc(v)}"${lock ? " disabled" : ""}${ia(c, "id")}></div>${fe(c, "id")}
    <p class="idst ${c.idSt || ""}" id="idst" aria-live="polite">${c.idSt ? esc(c.idMsg || "") : ""}</p>
    <p class="idrule">${lock ? `${d.getMonth() + 1}월 ${d.getDate()}일부터 바꿀 수 있어요` : "14일에 한 번 바꿀 수 있어요"}</p></div>`; }
async function idSave(v){ const h = normHandle(v); if (S.handle && S.handle.handle === h) return "";
  const r = await account.handle.set(h);
  if (r === "saved" || r === "same"){ S.handle = {handle:h, next_change:new Date(Date.now() + 14 * DAY).toISOString()}; return ""; }
  if (r === "too_soon") return "ID는 14일에 한 번만 바꿀 수 있어요."; if (r === "taken") return "이미 쓰는 ID예요."; return handleError(h) || "쓸 수 없는 ID예요."; }
function charCard(uid, extra = "", nameExtra = "", under = ""){
  const s = statsOf(uid), fbOut = handleOf(uid) ? (nameExtra.match(/<button class="editp (?:fbtn|pedit)[^>]*>[^<]*<\/button>/) || [""])[0] : ""; /* 팔로우(다른 사람)·프로필 편집(내 프로필) 버튼은 ID 옆(2026-12-22, 12-23) */
  return `<section class="card pcard">
    <div class="char"><div class="stage pf">${face(uid)}</div>
      <div style="min-width:0;flex:1"><h2 class="cname"><span class="cnm">${esc(nameOf(uid))}</span><span class="pillLv num">Lv${s.L}</span>${fbOut ? nameExtra.replace(fbOut, "") : nameExtra}</h2>${handleOf(uid) ? `<p class="hnd${fbOut ? " hfb" : ""}">${fbOut ? `<span class="hndt">${esc(handleOf(uid))}</span>${fbOut}` : esc(handleOf(uid))}</p>` : ""}
        <div class="bar" role="progressbar" aria-label="레벨 진행도" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.pct}"><i style="width:${s.pct}%"></i></div>
        <div class="barmeta lft"><span class="num">${s.need===0?'MAX':`${fmt(s.cur)} / ${fmt(s.need)} XP`}</span><span class="num coinm">🪙 ${fmt(s.gold)}</span></div>${under}</div></div>
    ${extra}</section>`;
}
function habitRow(q){
  const done = !!(q.done||{})[today()], st = streakOf(q);
  return `<div class="row qrow" data-act="hedit" data-id="${q.id}" data-d="${today()}" role="button" tabindex="0"><button class="check hbck ${done?"on":""}" data-act="qcheck" data-id="${q.id}" aria-pressed="${done}" aria-label="${esc(q.name)} 완료">${I.check}</button>
    <span class="t dqtt"><span class="dqt"><b class="${done ?"done":""}">${esc(q.name)}</b>${hTimeOn(q, today()) ? `<span class="tday soft">${tmLabel(hTimeOn(q, today()))}</span>` : ""}<span class="fire num">🔥 ${st.cur || 0}${streakUnit(q)}</span></span><small>${q.active === false ? "보관" : ""}${afterOf(q) ? `<span class="pmeta">${AFT}${esc(afterOf(q))}</span>` : ""}${q.place ? `<span class="pmeta">${PIN}${esc(q.place)}</span>` : ""}</small></span></div>`;
}
const lateDays = m => !m.done && m.origDue && m.origDue < (m.due || today()) ? Math.round((pd(today()) - pd(m.origDue)) / DAY) : 0;
function taskTimeTag(m){
  return m.time ? `<span class="tday soft">${tmLabel(m.time)}</span>` : "";
}
function taskRow(m, showGoal = true, nested = false, {showTime = true, showDate = true} = {}){
  const meta = [], ld = lateDays(m), tag = showTime ? taskTimeTag(m) : "";
  if (m._ghost) return `<div class="row qrow ghost" data-act="tedit" data-id="${esc(m.id)}" role="button" tabindex="0"><span class="gdot" aria-hidden="true">↷</span><span class="t"><b>${esc(m.name)}</b><small class="task-meta">오늘로 넘어갔어요 ${tag}</small></span></div>`;
  const dl = showDate ? dueLabel(m) : ""; if (dl) meta.push(dl);
  if (tag) meta.push(tag);
  if (m.place) meta.push(`<span class="pmeta">${PIN}${esc(m.place)}</span>`);
  if (m.note) meta.push("📝 메모");
  return `<div class="row qrow ${nested ? "sq2" : ""}" data-act="tedit" data-id="${esc(m.id)}" role="button" tabindex="0"><button class="check ${m.done?"on":""}" data-act="mcheck" data-id="${esc(m.id)}" aria-pressed="${!!m.done}" aria-label="${esc(m.name)} 완료">${I.check}</button>
    <span class="t"><b class="${m.done?"done":""}">${esc(m.name)}</b>${ld ? `<span class="tlate">${ld}일째 미룸</span>` : ""}${meta.length ? `<small class="task-meta">${meta.join(" ")}</small>` : ""}</span></div>`;
}
function ring(done, total){
  const r = 26, C = 2*Math.PI*r, pct = total ? done/total : 0;
  return `<svg class="pring" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--track)" stroke-width="7"/>${pct > 0 ? `<circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--chart)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(C*pct).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 32 32)"/>` : ""}</svg>`;
}
const myEmos = () => [...new Set([...mineOf("diary").map(d => d.emo).filter(e => e && !EMOI[e]), ...(S.planner.extra||[])])].slice(0, 8);
/* 저널 날짜 바꾸기: 그 날 저널이 있으면 불러와 수정, 없으면 새로 쓰기 (오늘 이후는 막음) */
/* Q-B02: 날짜를 바꾸면 그 날짜 내용으로 편집기를 다시 채운다. 바꾼 내용이 있으면 먼저 묻는다(다른 날짜에 섞여 저장되지 않게). */
function jDirty(){ const P = S.planner || {}, live = LP && LP.sheet && S.compose && LP.c === S.compose && $("#nfed"); if (!live || P.ro) return false; bkSync();
  const old = S.mine["d-" + (P.date || today())] || {}, text = bkPlain(LP.blocks).trim(), ce = dq("#pl-cond"), cond = ce ? +ce.value : num(P.cond);
  if (!S.mine["d-" + (P.date || today())]) return !!(text || P.emo);
  return (old.text || "").trim() !== text || (old.cond ?? 70) !== cond || (old.emo || null) !== (P.emo || null); }
function jLoad(dt){ if (!dt || dt > today()) return; const P0 = S.planner || {};
  if (dt === (P0.date || today())) return;
  if (jDirty()){ const c0 = S.compose; ask({t:"바꾼 내용을 저장할까요?", d:"저장하지 않으면 이 날짜에서 바꾼 내용은 사라져요.", ok:"저장하고 이동", safe:true, alt:"저장 안 함", altCb:() => { if (S.compose === c0) jLoad0(dt); }}, () => { const r = saveDiary(true, () => jLoad0(dt), {keep:true}); if (r === false) jLoad0(dt); }); return; }
  jLoad0(dt); }
function jLoad0(dt){ const P = S.planner || {}, d = S.mine["d-"+dt];
  if (d){ S.planner = {...P, date:dt, cond:d.cond ?? 70, emo:d.emo || null, share:!!diaryPost("d-"+dt), edit:true, ro:false, savedAt:null}; S.drafts["pl-text"] = d.text || ""; }
  else { S.drafts["pl-text"] = ""; S.planner = {...P, date:dt, cond:70, emo:null, share:false, edit:false, ro:false, savedAt:null}; }
  if (LP && LP.sheet) LP = null; if (S.compose) renderSheet(); }
function diaryForm(d, P, sheet = false){ const dt = P.date || today(), t0 = today(), past = dt !== t0, c = S.compose;
  return `
    ${sheet ? `<div class="field jdate"><span class="lab">날짜</span><div class="chips"><button class="chip jdchip" data-act="jdpick" aria-pressed="true">${nic("calendar")}${past ? `${pd(dt).getMonth()+1}월 ${pd(dt).getDate()}일 ${WD[pd(dt).getDay()]}요일` : "오늘"}</button></div>${c && c._dp === "jd" ? ppWrap("날짜 선택", "jdclose", miniCal({jd:dt, _dpm:c._dpm}, "jd", t0) + (past ? `<div class="ppbtns"><button class="btn ghost" data-act="jdate" data-v="${t0}">오늘로</button></div>` : "")) : ""}</div>` : ""}
    <div class="cond"><span class="lab">컨디션</span><input type="range" id="pl-cond" min="0" max="100" step="5" value="${num(P.cond)}" style="--p:${num(P.cond)}%" aria-label="컨디션"><b class="num" id="pl-cond-v">${num(P.cond)}%</b></div>
    <div class="emos" role="group" aria-label="감정">${EMOS.map(([n,e]) => `<button data-act="pemo" data-v="${n}" aria-pressed="${P.emo===n}">${e} ${n}</button>`).join("")}${myEmos().map(n => `<button data-act="pemo" data-v="${esc(n)}" aria-pressed="${P.emo===n}">💭 ${esc(n)}</button>`).join("")}${P.custom ? "" : `<button class="emoadd" data-act="emocustom">+ 직접 입력</button>`}</div>
    ${P.custom ? `<div class="addline" style="padding:0;margin:-4px 0 14px"><input type="text" id="pl-emo" maxlength="10" placeholder="감정 (예: 뿌듯함)" value="${D("pl-emo")}" aria-label="감정 직접 입력"><button class="btn sm sec" data-act="emoadd">추가</button></div>` : ""}
    <label class="lab" for="pl-text">일기</label>
    <textarea id="pl-text" rows="8" maxlength="5000" placeholder="오늘 있었던 일, 떠오른 생각을 자유롭게 적어 보세요">${esc(S.drafts["pl-text"] ?? (d && d.text) ?? "")}</textarea>
    <button class="btn big full" data-act="psave" ${S.busy?"disabled":""}>${d ? "수정" : "저장"}${d ? "" : past ? `<span class="x">지난 날짜는 보상 없이 기록만 남아요</span>` : ""}</button>
    ${d && !sheet ? `<button class="btn big full sec" style="margin-top:10px;color:var(--warn)" data-act="ldel" data-id="d-${esc(d.date)}">저널 삭제</button>` : ""}`; }
/* 저널 작성 화면: 자료 작성 화면과 같은 모양(큰 제목 = 날짜, 정보 칸, 줄 없는 본문). 저장 버튼 없이 뒤로 가면 자동 저장 */
function diaryPage(d, P){ const dt = P.date || today(), t0 = today(), past = dt !== t0, c = S.compose || {}, x = pd(dt), open = c._dp === "jd", ro = !!(d && P.ro);
  const cal = open ? `<div class="jdcal">${miniCal({jd:dt, _dpm:c._dpm}, "jd", t0)}${past ? `<div class="ppbtns"><button class="btn ghost" data-act="jdate" data-v="${t0}">오늘로</button></div>` : ""}</div>` : "";
  const emo = (n, own) => `<button class="ntpc" data-act="pemo" data-v="${esc(n)}" aria-pressed="${P.emo === n}">${esc(n)}</button>`;
  const props = `<span class="ntpl">컨디션</span><div class="ntpv cond jcond"><input type="range" id="pl-cond" min="0" max="100" step="5" value="${num(P.cond)}" style="--p:${num(P.cond)}%" aria-label="컨디션"><b class="num" id="pl-cond-v">${num(P.cond)}%</b></div>
    <span class="ntpl ${P.emoOpen ? "jtop" : ""}">감정</span><div class="ntpch jemo">${P.emoOpen ? `${EMOS.map(([n]) => emo(n)).join("")}${myEmos().map(n => emo(n, true)).join("")}${P.custom ? `<span class="jemoin"><input type="text" id="pl-emo" maxlength="10" placeholder="감정" value="${D("pl-emo")}" aria-label="감정 직접 입력"><button class="ntpc on" data-act="emoadd">추가</button></span>` : `<button class="ntpc add" data-act="emocustom">+ 직접</button>`}` : `<button class="ntpc ${P.emo ? "on" : ""}" data-act="jemo" aria-expanded="false">${P.emo ? esc(P.emo) : "선택"}</button>`}</div>`;
  return `<button class="nttitle jtitle" data-act="jdpick" aria-expanded="${open}">${x.getMonth()+1}월 ${x.getDate()}일 ${WD[x.getDay()]}요일${past ? "" : `<small>오늘</small>`}<svg class="ntdc" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}"/></svg></button>${cal}
    <div class="jbar"><span class="jsave" id="jsave" aria-live="polite">${P.savedAt ? `저장됨 · ${tmLabel(new Date(P.savedAt).toTimeString().slice(0,5))}` : ""}</span></div>
    ${past && !d ? `<p class="jpast">지난 날짜는 보상 없이 기록만 남아요</p>` : ""}
    ${ro ? `<div class="jroprops">${propsWrap(props, false)}</div>` : propsWrap(props, !d)}
    ${(() => { /* 본문: 자료 작성과 같은 블록 편집기 (날짜가 바뀌면 그 날짜 내용으로 새로) */ if (!LP || !LP.sheet || LP.c !== c || LP.dt !== dt){ const t0 = S.drafts["pl-text"] ?? (d && d.text) ?? "", bb = d && Array.isArray(d.blocks) ? d.blocks.map(bkNorm) : null, nz = v => String(v || "").replace(/\s+/g, " ").trim();
      LP = {sheet:true, c, dt, id:"nf", blocks:bb && bb.length && nz(bkPlain(bb)) === nz(t0) ? bb : textBlocks(t0)}; }
      LP.ph = "오늘 있었던 일, 떠오른 생각을 자유롭게 적어요 · '/'로 블록 선택";
      return `<div class="nfedw${ro ? " jro" : ""}"><div class="nted nfed${edFsCls()}" id="nfed" contenteditable="${ro ? "false" : "true"}" ${ro ? `aria-readonly="true"` : `data-act="ln-tail"`}>${bkHtml(LP.blocks, false, LP.ph)}</div><div class="bkmenu" id="nfbkmenu" hidden></div></div>${BK_SELBAR("nfbksel")}`; })()}`; }
/* 저널 저장. quiet면 감정이 없어도 저장하고 알림을 띄우지 않는다. 저장할 게 없으면 false */
function saveDiary(quiet, after, opt = {}){ if (!S.canWrite) return false; if (S.planner && S.planner.ro) return false; const P = S.planner, te = dq("#pl-text"), ce = dq("#pl-cond");
  const live = !te && LP && LP.sheet && LP.c === S.compose && $("#nfed"); if (live){ bkSync(); S.drafts["pl-text"] = bkPlain(LP.blocks); }
  const bb = live ? (LP.blocks.some(b => b.t !== "p" || b.ind || /</.test(b.h || "")) ? bkStore(LP.blocks) : undefined) : undefined;
  const text = ((te ? te.value : S.drafts["pl-text"]) || "").trim(), cond = ce ? +ce.value : num(P.cond), share = false; // 저널은 커뮤니티에 공유하지 않는다(예전에 공유한 글은 그대로 두고 내용만 맞춘다)
  const dt = P.date || today(), key = "d-"+dt, existed = !!S.mine[key], from = P.from, old = S.mine[key] || {};
  if (!existed && !text && !P.emo) return false;
  if (existed && (old.text || "") === text && (old.cond ?? 70) === cond && (old.emo || null) === (P.emo || null) && (!live || JSON.stringify(old.blocks || null) === JSON.stringify(bb || null))) return false;
  if (!quiet && !P.emo){ toast("감정을 골라 주세요"); return null; }
  if (existed && (old.text || "").trim() && !text && !opt.wipeOk){ if (opt.keep) return false; ask({t:"저널 본문을 모두 지울까요?", d:"지우면 이 날짜의 본문이 비어요.", ok:"지우기"}, () => saveDiary(quiet, after, {...opt, wipeOk:true})); return null; }
  const post = existed ? diaryPost(key) : null, x1 = pd(dt), label = dt === today() ? "오늘의 저널" : `${x1.getMonth()+1}월 ${x1.getDate()}일의 저널`;
  return run(async () => { await api.putMine(key, {...old, kind:"diary", date:dt, cond, emo:P.emo || null, text, ...(live ? {blocks:bb} : {}), at:old.at || Date.now()});
      if (share && !post) await api.addPost({ref:{type:"diary", id:key, label, extra:{cond, emo:P.emo}}, text, mood:null}, []);
      else if (post) await api.editPost(post.id, {text, ref:{...post.ref, extra:{cond, emo:P.emo}}}); },
    () => { if (opt.keep){ S.planner = {...S.planner, edit:true, savedAt:Date.now()}; const el = $("#jsave"); if (el) el.textContent = `저장됨 · ${tmLabel(new Date().toTimeString().slice(0,5))}`; if (after) after(); return; }
      S.planner = {cond:70, emo:null, share:false}; delete S.drafts["pl-text"]; if (after) after(); else if (S.compose && S.compose.type === "diary") closeSheet();
      if (!quiet){ if (!existed) toast(dt === today() ? "저널을 저장했어요" : "지난 저널을 저장했어요"); else toast("저널을 수정했어요"); }
      if (from === "logs") openSheet({type:"logs"}); }); }
const diaryPost = key =>Object.values(S.feed).find(p => p.author === S.me && p.ref && p.ref.type === "diary" && p.ref.id === key);
/* 대시보드 저널 칩: 오늘의 미션처럼 요약 카드 + 목록 카드. 목록 카드에 최근 저널(오늘 포함 3개)과 쓰기·수정 버튼. */
function logToday(){
  /* 지난 날짜 저널을 창에서 고친 뒤 창을 닫으면 그 날짜·내용이 남아 대시보드 '오늘의 저널' 칸에 지난 날짜로 열리던 문제: 창이 닫혀 있으면 오늘 것으로 되돌린다 */
  if (S.planner && S.planner.date && S.planner.date !== today() && !(S.compose && S.compose.type === "diary")){ S.planner = {cond:70, emo:null, share:false}; delete S.drafts["pl-text"]; }
  const d = S.mine["d-"+today()];
  const head = `<section class="card today jtoday" data-act="sheet" data-k="diary" role="button" tabindex="0" aria-label="오늘의 저널 쓰기"><div class="ringwrap jicon">${d && EMOI[d.emo] ? EMOI[d.emo] : "📓"}</div><div class="tinfo"><small>오늘의 저널</small><h2>${d ? "오늘 기록을 남겼어요" : "오늘 하루를 기록해 보세요"}</h2></div></section>`;
  if (S.planner.edit) return head + diaryCard();
  const all = mineOf("diary").sort((a,b) => (b.date||"") < (a.date||"") ? -1 : 1), ds = all.slice(0, 3);
  const row = x => { const t = pd(x.date); return `<div class="row wdlog" data-act="dedit" data-id="${esc(x.id)}" role="button" tabindex="0"><span class="em">${EMOI[x.emo] || "💭"}</span><span class="t"><b>${x.date === today() ? "오늘" : `${t.getMonth()+1}월 ${t.getDate()}일 ${WD[t.getDay()]}`}</b><small>컨디션 ${esc(x.cond ?? "-")}%${x.emo ? ` · ${esc(x.emo)}` : ""}</small></span></div>`; };
  return head + `<section class="card tight qlist jlist">${ds.length ? `<p class="grp">최근 저널 <span class="num">${all.length}</span></p>${ds.map(row).join("")}${all.length > 3 ? `<button class="morebtn" data-act="wdlogs">전체 보기</button>` : ""}` : `<p class="empty-row">아직 남긴 저널이 없어요.</p>`}
    ${d ? "" : `<button class="tadd-pill" data-act="sheet" data-k="diary">+ 저널 쓰기</button>`}</section>`; } /* 오늘 저널 수정 버튼 대신 위 상자·목록을 누르면 작성 화면 */
function diaryList0(){
  const ds = mineOf("diary").sort((a,b) => (b.date||"") < (a.date||"") ? -1 : 1);
  if (!ds.length) return "";
  const avg = Math.round(ds.reduce((a,d) => a + (d.cond||0), 0) / ds.length), cnt = {};
  ds.forEach(d => { if (d.emo) cnt[d.emo] = (cnt[d.emo]||0) + 1; });
  const top = Object.entries(cnt).sort((a,b) => b[1] - a[1]).slice(0, 3);
  let h = `<section class="card dsum"><div><b class="num">${ds.length}</b><span>기록한 날</span></div><div><b class="num">${avg}%</b><span>평균 컨디션</span></div><div><b>${top.map(([e]) => EMOI[e] || "💭").join(" ") || "-"}</b><span>자주 느낀 감정</span></div></section>`;
  let lastMo = ""; const byMo = {}; ds.forEach(d => { const k = (d.date||"").slice(0,7); byMo[k] = (byMo[k]||0) + 1; });
  if (!S.jOpen) S.jOpen = new Set([(ds[0].date||"").slice(0,7)]);
  for (const d of ds){
    const x = pd(d.date), mk = (d.date||"").slice(0,7), mo = `${x.getFullYear()}년 ${x.getMonth()+1}월`, op = S.jOpen.has(mk);
    if (mk !== lastMo){ h += `<button class="jmo" data-act="jfold" data-k="${mk}" aria-expanded="${op}"><span>${mo} <em class="num">${byMo[mk]}개</em></span><span class="chev2 ${op ? "open" : ""}">${I.chev}</span></button>`; lastMo = mk; }
    if (!op) continue;
    const open = S.openDiary === d.id, long = (d.text||"").length > 90 || (d.text||"").includes("\n");
    h += `<section class="card dentry" ${S.canWrite ? `data-act="dedit" data-id="${d.id}" role="button" tabindex="0"` : long ? `data-act="dopen" data-id="${d.id}" role="button" tabindex="0"` : ""}>
      <div class="dh"><span class="em">${EMOI[d.emo] || "💭"}</span><div><b>${x.getMonth()+1}월 ${x.getDate()}일 ${WD[x.getDay()]}요일</b><small>${esc(d.emo||"")} · 컨디션 ${esc(d.cond ?? "-")}%</small></div></div>
      ${d.text ? `<p class="dtext ${open || !long ? "" : "clamp"}">${esc(d.text)}</p>${long && !S.canWrite ? `<span class="dmore">${open ? "접기" : "더 보기"}</span>` : ""}` : `<p class="dtext muted">일기 없이 기록만 남겼어요.</p>`}</section>`;
  }
  return h;
}
function diaryCard(){
  const d = S.mine["d-"+today()], P = S.planner;
  if (d && !P.edit) return `<section class="card"><div class="ch"><h2>오늘의 저널</h2><button class="side btnlink" data-act="pedit">수정</button></div>
    <div class="diary-done"><span class="em">${EMOI[d.emo]||"💭"}</span><div><b>컨디션 ${esc(d.cond)}% · ${esc(d.emo||"")}</b>${d.text ? `<p class="dtext">${esc(d.text)}</p>` : ""}</div></div></section>`;
  return `<section class="card diaryc"><div class="ch"><h2>오늘의 저널</h2></div>${diaryForm(d, P)}</section>`;
}
const SUGGEST = [["물 2리터 마시기","easy"],["스트레칭 10분","easy"],["10분 독서","normal"],["자기 전 하루 정리","easy"]];
const mOpen = id => (LS.get("mopen", [])).includes(id);
const tFold = id => (LS.get("tfold", [])).includes(id);
function taskTab(o = {}){
  const k = today(), ms = mineOf("mission"), sortT = l => l.sort((a,b) => (dueOf(a)||"9") < (dueOf(b)||"9") ? -1 : (dueOf(a)||"9") > (dueOf(b)||"9") ? 1 : (a.time||"99") < (b.time||"99") ? -1 : 1);
  const open = ms.filter(m => !m.done), late = sortT(open.filter(m => dueOf(m) && dueOf(m) < k && !m.period)), tod = sortT(open.filter(m => dueOf(m) === k || (m.period && isToday(m)))), up = sortT(open.filter(m => dueOf(m) > k && !m.period));
  const doneT = ms.filter(m => m.done && m.doneAt && dk(m.doneAt) === k), left = tod.length + late.length;
  const rolled = open.filter(m => m.origDue && m.origDue < k && m.due === k);
  let h = rolled.length >= 5 && LS.get("rolldis", "") !== k ? `<section class="card rollcard"><div class="rc-t"><b>지난 미션 ${rolled.length}개가 오늘로 넘어왔어요</b></div><div class="rc-b"><button class="btn sm sec" data-act="rolldis">그대로 두기</button><button class="btn sm" style="background:var(--warn)" data-act="rolldel">모두 삭제</button></div></section>` : "";
  h += `<section class="card today"><div class="ringwrap">${ring(doneT.length, doneT.length + left)}<b class="num">${doneT.length}/${doneT.length + left}</b></div>
    <div class="tinfo"><small>오늘의 미션</small><h2>${left ? `${left}개 남았어요` : doneT.length ? "오늘 미션 완료! 🎉" : "오늘 할 미션이 없어요"}</h2><p>${up.length && !o.noUp ? `다가오는 미션 ${up.length}개` : ""}</p></div></section>`;
  const block = (title, l, cls = "") => l.length ? `<p class="grp ${cls}">${title} <span class="num">${l.length}</span></p>${l.map(m => taskRow(m)).join("")}` : "";
  const te = o.noEv ? [] : (evsByDate()[k] || []), todAll = [...tod.map(m => ({t:m.time || "99", m})), ...doneT.map(m => ({t:m.time || "99", m, d:1})), ...te.map(e => ({t:e.time || "", e, d:e.done ? 1 : 0}))].sort((a,b) => (a.d||0) - (b.d||0) || (a.t < b.t ? -1 : a.t > b.t ? 1 : 0)); // 끝낸 미션·일정은 따로 접지 않고 맨 아래로
  const todBlock = todAll.length ? `<p class="grp">오늘 <span class="num">${tod.length}</span></p>${todAll.map(x => x.e ? evRow(x.e) : taskRow(x.m)).join("")}` : "";
  h += `<section class="card tight qlist">${block("⚠️ 기한 지남", late, "warn")}${todBlock}${o.noUp ? "" : block("다가오는", up)}${te.length ? "" : !ms.length || (!open.length && !doneT.length) ? `<p class="empty-row">아직 미션이 없어요.</p>` : !(late.length + tod.length + (o.noUp ? 0 : up.length)) && !doneT.length ? `<p class="empty-row">오늘 할 미션이 없어요.</p>` : ""}
    <button class="tadd-pill" data-act="taskadd" data-ev="ms">+ 미션 추가</button></section>`;
  return h;
}
function subTab(){
  const k = today(), vis = m => !m.done || (m.doneAt && dk(m.doneAt) === k);
  const all = Object.values(S.projects).filter(p => !isCx(p) && p.owner === S.me && p.parentId), act = all.filter(p => p.status !== "done").sort((a,b) => (a.end||"9") < (b.end||"9") ? -1 : 1), dn = all.filter(p => p.status === "done");
  let h = "";
  if (!act.length) h += `<div class="card empty"><strong>진행 중인 스테이지가 없어요</strong>스테이지가 없어요.</div>`;
  for (const g of act){
    const pg = progressOf(g), pct = pg.pct, par = S.projects[g.parentId];
    const ts = mineOf("mission").filter(m => m.projectId === g.id && vis(m)).sort((a,b) => a.done - b.done || isToday(b) - isToday(a) || (a.createdAt||0) - (b.createdAt||0)), shut = tFold(g.id), left = ts.filter(m => !m.done).length;
    h += `<section class="card tight mq qlist">${coverHtml(g)}<button class="mqh" data-act="project" data-p="${g.id}">
      ${par ? `<span class="parlab">🎯 ${esc(par.title)}</span>` : ""}
      <span class="mtop"><b>${esc(g.title)}</b>${I.chev}</span>
      <span class="bar green"><i style="width:${pct}%"></i></span></button>
      <button class="tfold" data-act="tfold" data-k="${g.id}" aria-expanded="${!shut}"><span>미션 ${ts.length ? `<em class="num">${left ? `${left}개 남음` : "모두 완료"}</em>` : ""}</span><span class="chev2 ${shut ? "" : "open"}">${I.chev}</span></button>${shut ? "" : ts.map(m => taskRow(m, false)).join("") + `<button class="morebtn add" data-act="taskadd" data-p="${g.id}">+ 미션 추가</button>`}</section>`;
  }
  h += `<button class="btn soft full" data-act="sheet" data-k="add" data-v="sub">+ 스테이지 생성</button>`;
  if (dn.length) h += `<section class="card tight"><button class="row" data-act="toggle" data-k="subdone"><span class="t"><b>✓ 완료한 스테이지 ${dn.length}개</b></span><span class="chev2 ${S.openSubDone?"open":""}">${I.chev}</span></button>${S.openSubDone ? dn.map(g => goalRow(g)).join("") : ""}</section>`;
  return h;
}
const isPlanned = p => !!p && p.status === "planned";
const stChip = g => isCx(g) ? `<span class="st cx">포기</span>` : isPlanned(g) ? `<span class="st plan">예정</span>` : `<span class="st">진행 중</span>`;
function statusField(c){ const v = c.pstat === "planned" ? "planned" : "active";
  return `<div class="field"><span class="lab">상태</span><div class="chips">${[["active","바로 시작"],["planned","나중에 시작"]].map(([k,l]) => `<button class="chip" data-act="cset" data-f="pstat" data-v="${k}" aria-pressed="${v === k}">${l}</button>`).join("")}</div></div>`; }
/* ================= stats (life areas) ================= */
const AREA_SVG = {health:`<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z"/>`, money:`<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M15.5 14.5h2.5"/>`, career:`<rect x="3" y="7" width="18" height="12" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"/>`, social:`<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5.5a3 3 0 0 1 0 5.5M17.5 13.5a5 5 0 0 1 3 5.5"/>`, leisure:`<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>`, growth:`<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15H5.5A1.5 1.5 0 0 0 4 20.5Z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v15h5.5a1.5 1.5 0 0 1 1.5 1.5Z"/>`};
const aIcon = k => `<svg class="aic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${AREA_SVG[k] || ""}</svg>`;
const AREAS = [["health","체력","","건강"],["money","재력","","재정"],["career","실력","","커리어"],["social","매력","","관계"],["growth","지력","","자기계발"],["leisure","활력","","여가"]]; /* 활력·여가(2026-12-07): 쉬기·마음 돌봄·취미 */
/* 영역 설명(2026-12-23 다듬음): [무엇을 할수록 오르는지, 해당하는 일 예시(끝에 "등")]. 창에서는 한마디를 굵게, 예시는 아래 작은 글씨 */
const AREA_DESC = {health:["몸을 아끼고 돌볼수록 올라요.", "운동 · 충분한 잠 · 건강한 식사 · 검진 · 약 챙기기 · 금연 · 절주 등"], money:["돈을 벌고, 지키고, 불릴수록 올라요.", "수입 늘리기 · 지출 줄이기 · 저축 · 가계부 · 투자 · 돈 공부 등"], career:["내 일에서 인정받고 성장할수록 올라요.", "회사 업무 · 사업 운영 · 자격증 · 포트폴리오 · 취업 준비 · 이직 준비 등"], social:["주변 사람과 좋은 관계를 만들수록 올라요.", "가족 · 친구 · 연인 챙기기 · 먼저 연락하기 · 모임 · 봉사 · 고마움 표현 등"], growth:["새로운 것을 배우고 생각을 넓힐수록 올라요.", "독서 · 공부 · 강의 · 외국어 · 새 기술 익히기 · 기록 · 돌아보기 등"], leisure:["잘 쉬고 즐기며 에너지를 채울수록 올라요.", "휴식 · 산책 · 취미 · 여행 · 명상 · 마음 돌보기 등"]};
const AREA_KEYS = AREAS.map(a => a[0]);
const areasOf = x => (x && Array.isArray(x.area) ? x.area : []).filter(k => AREA_KEYS.includes(k));
const areaUp = pid => { let id = pid, n = 0; while (id && S.projects[id] && n++ < 6){ const a = areasOf(S.projects[id]); if (a.length) return a; id = S.projects[id].parentId; } return []; };
function areaField(c){ const on = c.area || [];
  return `<div class="field"><span class="lab">영역</span><div class="chips">${AREAS.map(([k,n,e,l]) => `<button class="chip achip" data-act="aset" data-v="${k}" aria-pressed="${on.includes(k)}">${aIcon(k)}${l}</button>`).join("")}</div></div>`; }
/* 능력치는 모아 두었다가 레벨이 오를 때 적용한다.
 * 지금 레벨에 도달한 순간(누적 경험치가 그 레벨 시작점을 넘은 마지막 시각)까지 얻은 점수만 적용, 그 뒤 점수는 '모은 능력치'. Lv.1에서는 모두 모으는 중. */
function statCutoff(){
  const ev = ((S.economy && S.economy.events) || []).slice().sort((a, b) => (a.seq || 0) - (b.seq || 0));
  const L = economyLevel(ev.reduce((n, r) => n + (r.xp || 0), 0)).L; if (L <= 1) return {cut:-Infinity, at:{}};
  const th = levelStart(L), at = {}; let run = 0, cut = -Infinity;
  for (const r of ev){ const was = run; run += r.xp || 0; if (was < th && run >= th) cut = r.at; if (r.type === "issue" || r.type === "restore") at[r.source] = r.at; }
  return {cut, at};
}
function areaSplit(){
  const applied = Object.fromEntries(AREA_KEYS.map(k => [k, 0])), pending = {...applied}, {cut, at} = statCutoff();
  const all = areaXp((src, k, v) => { const t = at[src]; (t == null ? !(cut === -Infinity) : t <= cut) ? applied[k] += v : pending[k] += v; });
  return {applied, pending, all};
}
const appliedStats = () => { const a = areaSplit().applied; return Object.fromEntries(AREA_KEYS.map(k => [k, Math.floor(a[k])])); };
function areaXp(each = null, only = null){
  const out = Object.fromEntries(AREA_KEYS.map(k => [k, 0]));
  for (const [src, c] of Object.entries((S.economy && S.economy.claims) || {})){
    if (!c || !c.active || c.nonactivity) continue; if (only && !only(c)) continue; let k; try{ k = JSON.parse(src); } catch { continue; } if (!Array.isArray(k)) continue;
    const rec = S.mine[k[1]], xp = c.xp > 0 ? c.xp : c.baseline && (c.kind === "habit" || c.kind === "task") ? activityReward(c.kind === "habit" ? "quest" : "mission", rec && rec.lv).xp : 0; if (!(xp > 0)) continue;
    let a = [];
    if (c.kind === "habit") a = areasOf(S.mine[k[1]]);
    else if (c.kind === "task"){ const own = areasOf(S.mine[k[1]]); if (own.length) a = own; else { const pr = (c.projects || []).filter(id => S.projects[id]), cur = (S.mine[k[1]] || {}).projectId; a = areaUp(cur && S.projects[cur] ? cur : pr[0]); } }
    else if (c.kind === "mainDone" || c.kind === "subDone") a = areaUp(k[1]);
    else if (c.kind === "note" || c.kind === "study") a = ntArea(S.mine[k[1]]);
    /* 능력치: 받은 경험치 20마다 1(정책 3). 레벨 99(약 6만 XP)에서 영역당 평균 약 600 */
    const pt = xp * STAT_PER_XP;
    a.forEach(x => { out[x] += pt / a.length; if (each) each(src, x, pt / a.length); });
  }
  return out;
}
function radarSvg(lv, size = 200){
  const n = AREAS.length, cx = size/2, cy = size/2 + 4, R = size/2 - 28, mx = Math.max(10, ...lv), ang = i => -Math.PI/2 + i * 2*Math.PI/n;
  const pt = (i, f) => [cx + Math.cos(ang(i)) * R * f, cy + Math.sin(ang(i)) * R * f].map(v => v.toFixed(1)).join(",");
  const rings = [0.25, 0.5, 0.75, 1].map(f => `<polygon points="${AREAS.map((_, i) => pt(i, f)).join(" ")}" fill="none" stroke="var(--line)" stroke-width="1"/>`).join("");
  const axes = AREAS.map((_, i) => `<line x1="${cx}" y1="${cy}" x2="${pt(i,1).split(",")[0]}" y2="${pt(i,1).split(",")[1]}" stroke="var(--line)" stroke-width="1"/>`).join("");
  const shape = `<polygon points="${AREAS.map((_, i) => pt(i, Math.max(0.04, lv[i] / mx))).join(" ")}" fill="color-mix(in srgb,var(--chart) 28%,transparent)" stroke="var(--chart)" stroke-width="2" stroke-linejoin="round"/>`;
  const dots = AREAS.map((_, i) => { const [x,y] = pt(i, Math.max(0.04, lv[i] / mx)).split(","); return `<circle cx="${x}" cy="${y}" r="3" fill="var(--chart)"/>`; /* 끝 점: 테마 색 말고 그래프 선과 같은 고정 초록(2026-12-23) */ }).join("");
  const labels = AREAS.map(([k,n0], i) => { const [x,y] = pt(i, 1.28).split(","); return `<text x="${x}" y="${(+y + 4).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--sub)">${n0}</text>`; }).join("");
  return `<svg class="radar" viewBox="-26 -4 ${size + 52} ${size + 8}" role="img" aria-label="능력치 ${AREAS.map(([k,n0], i) => `${n0} ${lv[i]}`).join(", ")}">${rings}${axes}${shape}${dots}${labels}</svg>`;
}

/* ================= 연말·월말 결산(2026-12-07, 월말 2026-12-14) =================
   대시보드 안내 카드는 다음 달 1일(지난달 결산)과 1월 1일(지난해 결산) 하루만 뜬다. 지난 결산은 능력치 화면의 '결산 보기'에서 언제든 다시 본다(2026-12-14).
   p는 기간 키: "2026"(한 해) 또는 "2026-11"(한 달). 숫자는 모두 이 기기에 있는 경제 원장(events·claims)과 퀘스트 기록에서 계산한다. */
const wrapYear = (t = Date.now()) => { const k = koreaDate(t); return k.slice(5) === "01-01" ? +k.slice(0, 4) - 1 : 0; };
const ymAdd = (ym, n) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
const wrapMonth = (t = Date.now()) => { const k = koreaDate(t); return k.slice(8) === "01" ? ymAdd(k.slice(0, 7), -1) : ""; };
/* 결산 목록: 처음 기록한 달부터 이번 달까지(최근 것이 위) */
function wrapList(){ const ev = (S.economy && S.economy.events) || [], now = koreaDate(Date.now()).slice(0, 7); let first = now;
  for (const e of ev){ const d = (e.date || koreaDate(e.at || 0)).slice(0, 7); if (d && d < first) first = d; }
  const ms = []; for (let m = now; m >= first && ms.length < 120; m = ymAdd(m, -1)) ms.push(m);
  const ys = [...new Set(ms.map(m => m.slice(0, 4)))]; return {ms, ys, now}; }
const wrapRange = p => { const Y = p.slice(0, 4); if (p.length === 4) return [Y + "-01-01", Y + "-12-31"]; const n = ymAdd(p, 1); return [p + "-01", koreaDate(new Date(n + "-01T12:00:00+09:00").getTime() - DAY)]; };
const wrapName = p => p.length === 4 ? `${p}년` : `${+p.slice(5, 7)}월`;
function wrapSum(p){
  const [lo, hi] = wrapRange(p), ev = (S.economy && S.economy.events) || [], cl = (S.economy && S.economy.claims) || {};
  let before = 0, upto = 0; for (const e of ev){ const d = e.date || koreaDate(e.at || 0), x = +e.xp || 0; if (d < lo) before += x; if (d <= hi) upto += x; }
  const inP = c => c && c.active && c.date >= lo && c.date <= hi, done = Object.values(cl).filter(c => inP(c) && (c.kind === "habit" || c.kind === "task"));
  let coins = 0; for (const e of ev){ const d = e.date || koreaDate(e.at || 0); if (d >= lo && d <= hi && e.type !== "spend" && e.type !== "refund") coins += +e.coins || 0; } /* 모은 코인: 쓴 코인은 빼지 않고 받은 것만 */
  const gain = areaXp(null, inP), top = AREA_KEYS.slice().sort((a, b) => gain[b] - gain[a])[0];
  const rd = restDays(), habits = mineOf("quest").map(q => { const rep0 = qRepeat(q), dn = q.done || {}; let best = 0, run = 0, n = 0;
    for (let t = new Date(lo + "T00:00:00+09:00").getTime(), end = Math.min(Date.now(), new Date(hi + "T12:00:00+09:00").getTime()); t <= end; t += DAY){ const k = koreaDate(t);
      if (dn[k]) n++; if (!occursOn(rep0, k) || rd[k]) continue; if (dn[k]){ run++; if (run > best) best = run; } else if (k !== today()) run = 0; }
    return {q, best, n}; }).filter(x => x.n > 0).sort((a, b) => b.best - a.best || b.n - a.n);
  const mains = goalsOf(S.me).filter(g => !g.parentId && g.status === "done" && g.doneAt && koreaDate(g.doneAt) >= lo && koreaDate(g.doneAt) <= hi).sort((a, b) => a.doneAt - b.doneAt);
  const now = koreaDate(Date.now());
  return {p, year:p.length === 4, xp:Math.max(0, upto - before), L0:levelOf(before).L, L1:levelOf(upto).L, done:done.length, coins:Math.max(0, coins), gain, top:gain[top] > 0 ? top : null, habits, mains, until:now <= hi ? now : null};
}
function wrapBanner(){ if (!hasProfile()) return ""; const ps = [wrapMonth(), wrapYear() ? String(wrapYear()) : ""].filter(p => p && !acctGet("wrapOff" + p, 0)); if (!ps.length) return "";
  const p0 = ps[ps.length - 1];
  return `<section class="card wrapbn"><div class="wbt"><small>${ps.map(wrapName).join(" · ")} 결산</small><b>${p0.length === 4 ? "올해" : "이번 달"} 나의 퀘스트를 돌아봐요</b></div>${ps.map(p => `<button class="btn sm" data-act="wrap-open" data-v="${p}">${ps.length > 1 ? wrapName(p) : "보기"}</button>`).join("")}<button class="iconbtn" data-act="wrap-off" data-v="${ps.join(",")}" aria-label="결산 안내 닫기">${I.close}</button></section>`; }
function wrapSheet(c){ const W = c.sum || (c.sum = wrapSum(c.p)), i = Math.max(0, Math.min(4, c.i || 0)), aname = k => (AREAS.find(a => a[0] === k) || [])[1] || "";
  const per = W.year ? "올해" : "이번 달", ylab = `${W.year ? W.p : `${W.p.slice(0, 4)}년 ${+W.p.slice(5, 7)}월`} 나의 퀘스트${W.until ? ` · ${+W.until.slice(5, 7)}월 ${+W.until.slice(8)}일까지` : ""}`;
  const fig = `<div class="wrfig">${dollFig(dollOf(S.me), 240)}</div>`, best = W.habits[0], next = W.year ? `${+W.p + 1}에도` : "다음 달에도";
  const cards = [
    `<small>${ylab}</small><h2>${W.year ? `${W.p}년` : `${+W.p.slice(5, 7)}월`}의 나를<br>돌아봐요</h2>${fig}<p class="wrsub">옆으로 넘겨서 ${W.year ? "한 해" : "한 달"}를 돌아봐요</p>`,
    `<small>${ylab}</small><h2>${W.L1 > W.L0 ? `Lv ${W.L0} → Lv ${W.L1}` : `Lv ${W.L1}`}</h2>${fig.replace('class="wrfig"', 'class="wrfig sm"')}<div class="wrg"><div><small>얻은 경험치</small><b class="num">${fmt(W.xp)} XP</b></div><div><small>해낸 퀘스트</small><b class="num">${fmt(W.done)}개</b></div><div><small>모은 코인</small><b class="num">${fmt(W.coins)}</b></div><div><small>이룬 메인 퀘스트</small><b class="num">${fmt(W.mains.length)}개</b></div></div>`,
    `<small>${ylab}</small><h2>${W.top ? `가장 많이 키운 능력치는<br>${aname(W.top)}` : `${per} 키운 능력치`}</h2><div class="wrradar">${radarSvg((m => AREAS.map(([k]) => m ? W.gain[k] / m * 10 : 0))(Math.max(0, ...AREA_KEYS.map(k => W.gain[k]))), 200)}</div><div class="wrrows">${AREAS.map(([k, n]) => `<span>${aIcon(k)}<em>${n}</em><b class="num">+${fmt(Math.floor(W.gain[k]))}</b></span>`).join("")}</div>`,
    `<small>${ylab}</small><h2>${best ? `가장 오래 이어 간 습관<br>${esc(best.q.name)}` : `${per}의 습관`}</h2>${best ? `<p class="wrbig num">${fmt(best.best)}<i>일 연속</i></p><ul class="wrlist">${W.habits.slice(0, 3).map(h => `<li><span>${esc(h.q.name)}</span><b class="num">${fmt(h.n)}일</b></li>`).join("")}</ul>` : `<p class="wrsub">일일 퀘스트를 체크하면 여기에 쌓여요</p>`}`,
    `<small>${ylab}</small><h2>${W.mains.length ? `${per} 이룬<br>메인 퀘스트 ${W.mains.length}개` : `${W.year ? "내년" : "다음 달"}에 이룰<br>메인 퀘스트를 정해 봐요`}</h2>${W.mains.length ? `<ul class="wrlist">${W.mains.slice(0, 5).map(g => `<li><span>${esc(g.title)}</span><b class="num">${+koreaDate(g.doneAt).slice(5, 7)}월 ${+koreaDate(g.doneAt).slice(8)}일</b></li>`).join("")}</ul>` : fig}<p class="wrsub">${next} 한 걸음씩 함께해요</p>`];
  return `<div class="wrapc" data-i="${i}"><div class="wrbar">${cards.map((_, j) => `<i class="${j <= i ? "on" : ""}"></i>`).join("")}</div><button class="wrx" data-act="sheet-close" aria-label="결산 닫기">${I.close}</button>
    <div class="wrbody">${cards[i]}</div>
    <div class="wrnav"><button data-act="wrap-nav" data-v="-1"${i ? "" : " disabled"}>이전</button><span class="num">${i + 1} / ${cards.length}</span>${i < cards.length - 1 ? `<button data-act="wrap-nav" data-v="1">다음</button>` : `<button data-act="sheet-close">닫기</button>`}</div></div>`; }
document.addEventListener("keydown", e => { const c = S.compose; if (!c || c.type !== "wrap") return; if (e.key === "ArrowRight" || e.key === "ArrowLeft"){ e.preventDefault(); c.i = Math.max(0, Math.min(4, (c.i || 0) + (e.key === "ArrowRight" ? 1 : -1))); renderSheet(); } });
function viewStats(gains = null){
  if (!hasProfile()) return viewToday();
  const s = statsOf(S.me), p = prof(S.me);
  const tiles = [["레벨", `Lv${s.L}`], ["총 경험치", `${fmt(s.xp)} XP`], ["보유 코인", `🪙 ${fmt(s.gold)}`]];
  return `<section class="card stprof"><div class="stpf">${av(S.me, 140, false)}</div><div class="stpi"><h2>${esc(nameOf(S.me))}<span class="pillLv num">Lv${s.L}</span></h2>
      <div class="bar" role="progressbar" aria-label="레벨 진행도" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.pct}"><i style="width:${s.pct}%"></i></div>
      <div class="barmeta lft"><span class="num">${s.need === 0 ? "MAX" : `Lv${s.L + 1}까지 ${fmt(s.cur)} / ${fmt(s.need)} XP`}</span></div></div>
    ${p.bio ? `<p class="bio stbio">${esc(p.bio)}</p>` : ""}
    <div class="sttiles">${tiles.map(([l, v]) => `<div><small>${l}</small><b class="num">${v}</b></div>`).join("")}</div></section>
    <section class="card stcard2"><div class="ch"><h2>능력치</h2></div>${statCard(gains)}</section>`;
}
function statCard(gains = null){
  const sp = areaSplit(), xp = sp.applied, vals = AREAS.map(([k]) => Math.floor(xp[k]));
  const rows = AREAS.map(([k,n], i) => `<div class="strow"><span class="ste">${aIcon(k)}</span><button class="stn" data-act="areainfo" data-v="${k}" aria-label="${n} 정보 보기"><b>${n}</b></button><b class="stl num">${fmt(vals[i])}</b></div>`).join("");
  /* 레벨 업으로 오른 능력치는 줄 옆이 아니라 위에 한 줄로 모아 보여 준다(그래프 크기를 지키려고, 2026-12-26) */
  const up = gains ? AREAS.filter(([k]) => gains[k] > 0).map(([k,n]) => `<span class="stgc">${aIcon(k)}${n} <b class="num">+${fmt(gains[k])}</b></span>`).join("") : "";
  return `<section class="statcard">
    ${up ? `<div class="stgain" aria-label="오른 능력치">${up}</div>` : ""}<div class="stbody"><div class="strows">${rows}</div>${radarSvg(vals)}</div>
</section>`;
}
const gOrder = (a,b) => ((a.order ?? 1e9) - (b.order ?? 1e9)) || (isPlanned(a) - isPlanned(b)) || ((a.end||"9") < (b.end||"9") ? -1 : (a.end||"9") > (b.end||"9") ? 1 : 0);
function mainTab(){
  const all = goalsOf(S.me), act = all.filter(p => p.status !== "done").sort(gOrder), ach = all.filter(p => p.status === "done");
  const k = today(), vis = m => !m.done || (m.doneAt && dk(m.doneAt) === k);
  const subsFor = id => mineOf("mission").filter(m => m.projectId === id && vis(m)).sort((a,b) => a.done - b.done || isToday(b) - isToday(a) || (a.createdAt||0) - (b.createdAt||0));
  let h = `<section class="card today"><div class="ringwrap">${ring(ach.length, all.length)}<b class="num">${ach.length}/${all.length}</b></div>
    <div class="tinfo"><small>메인 퀘스트</small><h2>${act.length ? `${act.length}개 남았어요` : all.length ? "모두 달성했어요 🎉" : "아직 메인 퀘스트가 없어요"}</h2></div></section>`;
  if (!act.length) h += `<div class="card empty"><strong>진행 중인 메인 퀘스트가 없어요</strong>메인 퀘스트가 없어요.</div>`;
  for (const g of act){
    const links = subsOf(g.id).filter(x => x.status !== "done");
    h += `<section class="card tight mq qlist" data-reo="${g.id}"><div class="cvwrap">${coverHtml(g, {badge:false})}</div><div class="mqh mqh2" data-act="project" data-p="${g.id}" role="button" tabindex="0">${qHead(g)}</div>
      ${(() => { const all = subsOf(g.id); const sk = "s:" + g.id, shut = !mOpen(sk); return `<div class="mqsubs"><button class="tfold" data-act="mfold" data-k="${sk}" aria-expanded="${!shut}"><span>스테이지 <em class="num">${all.filter(x => x.status === "done").length}/${all.length}</em></span><span class="chev2 ${shut ? "" : "open"}">${I.chev}</span></button>${shut ? "" : all.map(x => goalRow(x, true)).join("") + `<button class="tadd-pill" data-act="sheet" data-k="sub" data-p="${g.id}">+ 스테이지 생성</button>`}</div>`; })()}
      ${(() => { const ts = [g.id, ...links.map(x => x.id)].flatMap(id => subsFor(id)).sort((a,b) => a.done - b.done || isToday(b) - isToday(a) || (a.createdAt||0) - (b.createdAt||0)), shut = !mOpen(g.id), left = ts.filter(m => !m.done).length;
        return `<button class="tfold" data-act="mfold" data-k="${g.id}" aria-expanded="${!shut}"><span>미션 ${ts.length ? `<em class="num">${left ? `${left}개 남음` : "모두 완료"}</em>` : ""}</span><span class="chev2 ${shut ? "" : "open"}">${I.chev}</span></button>${shut ? "" : ts.map(m => taskRow(m, false)).join("") + `<button class="tadd-pill" data-act="taskadd" data-p="${g.id}">+ 미션 추가</button>`}`; })()}</section>`;
  }
  // 개별 미션 카드는 메인 탭에서 표시하지 않음
  h += `<button class="btn soft full" data-act="sheet" data-k="add" data-v="big">+ 메인 퀘스트 생성</button>`;
  if (ach.length) h += `<section class="card tight"><button class="row" data-act="toggle" data-k="ach"><span class="t"><b>🏆 업적 ${ach.length}개</b></span><span class="chev2 ${S.openAch?"open":""}">${I.chev}</span></button>${S.openAch ? ach.map(g => goalRow(g)).join("") : ""}</section>`;
  return h;
}
function viewToday(){
  if (!S.me) return `<div class="card empty"><strong>로컬 프로필이 필요해요</strong>로컬 개발 모드에서 테스트 프로필을 만들어 주세요.</div>`;
  if (!hasProfile()) return S.canWrite ? onboarding() : `<div class="card empty"><strong>보기 전용이에요</strong>커뮤니티에서 다른 플레이어의 기록을 볼 수 있어요.</div>`;
  const k = today();
  const hs = todayHabits();
  const items = hs.map(q => ({q, done:!!(q.done||{})[k], xp:HLV[lvKey(q.lv)].xp}));
  const todo = items.filter(x => !x.done || held(x.q.id)), done = items.filter(x => x.done && !held(x.q.id)), total = items.length, nDone = items.filter(x => x.done).length;
  const all = total > 0 && nDone === total;
  const tab = S.qTab === "sub" ? "main" : (S.qTab || "daily");
  let h = `<div class="seg" role="group" aria-label="퀘스트 종류"><button data-act="qtab" data-t="daily" aria-pressed="${tab==="daily"}">일일</button><button data-act="qtab" data-t="task" aria-pressed="${tab==="task"}">미션</button><button data-act="qtab" data-t="main" aria-pressed="${tab==="main"}">메인</button></div>`;
  if (tab === "main"){ S._noToday = true; try{ return h + mainTab(); } finally { S._noToday = false; } }
  if (tab === "sub"){ S._noToday = true; try{ return h + subTab(); } finally { S._noToday = false; } }
  if (tab === "task"){ S._noToday = true; try{ return h + taskTab({noUp:true}); } finally { S._noToday = false; } }
  h += `<section class="card today"><button class="iconbtn gear wd-cgear" data-act="hset" aria-label="일일 퀘스트 설정">${I.menu}</button>
    <div class="ringwrap">${ring(nDone, total)}<b class="num">${nDone}/${total}</b></div>
    <div class="tinfo"><small>일일 퀘스트</small>
      <h2>${restDays()[today()] && !all ? "🛡️ 오늘은 쉬는 날이에요" : all ? "일일 퀘스트 완료! 🎉" : total ? `${total - nDone}개 남았어요` : "오늘의 일일 퀘스트"}</h2>
</div></section>`;
  const row = x => x.q ? habitRow(x.q) : taskRow(x.m);
  h += `<section class="card tight qlist" aria-label="일일 퀘스트">`;
  if (!total && !mineOf("quest").length){
    h += `<div class="starter"><b>이런 일일 퀘스트로 시작해 보세요</b><div class="chips">${SUGGEST.map(([n]) => `<button class="chip" data-act="suggest" data-v="${esc(n)}">+ ${esc(n)}</button>`).join("")}</div></div>`;
  } else if (!total) h += `<p class="empty-row">오늘 할 일일 퀘스트가 없어요.</p>`;
  h += todo.map(row).join("");
  h += done.map(row).join("") + `<div class="qfoot2"><button class="tadd-pill" data-act="sheet" data-k="add" data-v="daily">+ 일퀘 추가</button></div></section>`;
  return h;
}
function goalRow(p, nested = false){
  const pr = goalProgress(p), pct = pr.total ? pr.done/pr.total*100 : (p.status === "done" ? 100 : 0), sp = isProj(p);
  const subs = sp ? [] : subsOf(p.id), info = [];
  if (p.status === "done") info.push(sp ? "완료" : "달성 완료"); else if (isPlanned(p)) info.push("예정"); else if (pr.total) info.push(`미션 ${pr.done}/${pr.total}`); else info.push("진행 중");
  if (subs.length) info.push(`스테이지 ${subs.filter(x => x.status === "done").length}/${subs.length}`);
  if (sp && !nested && S.projects[p.parentId]) info.push("🎯 " + esc(S.projects[p.parentId].title));
  if (p.metric) info.push(`📈 ${esc(p.metric.unit)}`);
  return `<button class="row ${nested?"nested":""}" data-act="project" data-p="${p.id}"><span class="ic sq ${p.status==="done"?"gold":"ok"}" style="font-size:12px">${p.status==="done" ? "🏆" : (dday(p.end) || (sp ? "🔗" : "🎯"))}</span>
    <span class="t"><b>${esc(p.title)}</b><small>${info.join(" · ")}</small><span class="bar green"><i style="width:${pct}%"></i></span></span>${I.chev}</button>`;
}

/* ================= calendar ================= */
const pd = s0 => { const [y,m,d] = s0.split("-").map(Number); return new Date(y, m-1, d); };
const addD = (s0, n) => { const d = pd(s0); d.setDate(d.getDate()+n); return dk(d.getTime()); };
const sunStart = s0 => { const d = pd(s0); d.setDate(d.getDate()-d.getDay()); return dk(d.getTime()); }; // 캘린더 주 보기: 일요일부터
/* 일정(kind:"event"): 체크·보상 없이 캘린더에만 보이는 약속. date+time 부터 edate+etime 까지(time 없으면 종일).
   여러 날에 걸치면 시작일에는 시작 시각에, 나머지 날에는 '종일' 줄에 이어서 보여 준다. 옛 일정(dur 분)도 읽는다. */
const addMin = (tm, n) => { const [h, m] = (tm || "09:00").split(":").map(Number), t = Math.max(0, Math.min(23*60 + 55, h*60 + m + n)); return `${pad(Math.floor(t/60))}:${pad(t % 60)}`; };
const evEDate = e => e.edate && e.edate >= e.date ? e.edate : e.date;
const evEnd = e => e.time ? (e.etime || (e.dur ? (() => { const [h, m] = e.time.split(":").map(Number), t = h*60 + m + e.dur; return `${pad(Math.floor(t/60) % 24)}:${pad(t % 60)}`; })() : "")) : "";
const evMD = d => { const x = pd(d); return `${x.getMonth()+1}/${x.getDate()}`; };
const evRange = e => { const multi = evEDate(e) !== e.date;
  if (!e.time) return multi ? `${evMD(e.date)} – ${evMD(evEDate(e))} 종일` : "종일";
  const end = evEnd(e); return multi ? `${evMD(e.date)} ${e.time} – ${evMD(evEDate(e))}${end ? ` ${end}` : ""}` : `${e.time}${end ? `–${end}` : ""}`; };
const evHour = e => +e.time.slice(0,2) || 24;
const evMins = e => { if (!e.time || evEDate(e) !== e.date) return 0; const end = evEnd(e); if (!end) return 0; const [a, b2] = e.time.split(":").map(Number), [c2, d2] = end.split(":").map(Number); return Math.max(0, c2*60 + d2 - a*60 - b2); };
function evsByDate(){ const o = {}, put = (d, x) => (o[d] = o[d] || []).push(x);
  for (const e of mineOf("event").filter(e => isOwnPrivateEntry(e, S.me))){ if (!e.date) continue; const end = evEDate(e);
    put(e.date, e); for (let d = addD(e.date, 1), k = 0; d <= end && k < 366; d = addD(d, 1), k++) put(d, {...e, time:"", _cont:true}); }
  for (const k in o) o[k].sort((a,b) => (a.time||"") < (b.time||"") ? -1 : (a.time||"") > (b.time||"") ? 1 : 0); return o; }
/* 대시보드 오늘 목록의 일정: 체크 가능(보상·진행률 없음, 끝낸 표시만) */
const evRow = (e, meta = true) => `<div class="row qrow evq" data-act="evedit" data-id="${esc(e.id)}" role="button" tabindex="0"><button class="check evck ${e.done ? "on" : ""}" data-act="evcheck" data-id="${esc(e.id)}" aria-pressed="${!!e.done}" aria-label="${esc(e.name)} 끝냄">${I.check}</button><span class="t"><b class="${e.done ? "done" : ""}">${esc(e.name)}</b>${meta ? `<small class="task-meta num">${e.time ? tmLabel(e.time) : "종일"}${e.place ? ` · ${esc(e.place)}` : ""}</small>` : ""}</span></div>`;
const evChip = e => `<div class="wti wck wev ${e.done ? "done" : ""}" data-act="evedit" data-id="${esc(e.id)}" role="button" tabindex="0" title="${esc(e.name)} ${evRange(e)}"><button class="wchk ${e.done ? "on" : ""}" data-act="evcheck" data-id="${esc(e.id)}" aria-pressed="${!!e.done}" aria-label="${esc(e.name)} 끝냄">${I.check}</button><div class="wtx"><span>${esc(e.name)}</span></div></div>`;
function tasksByDate(){ const o = {}; for (const m of mineOf("mission").filter(m => isOwnPrivateEntry(m, S.me))){ const d = dateOf(m); if (d) (o[d] = o[d] || []).push(m); if (!m.done && m.origDue && m.origDue !== d) (o[m.origDue] = o[m.origDue] || []).push({...m, _ghost:true}); } return o; }
const dayActivityIndex = () => buildDayActivityIndex({mine:S.mine, feed:S.feed, projects:S.projects, me:S.me});
const habitsOn = d => { const t0 = pd(d).getTime(); return mineOf("quest").filter(q => q.active !== false && isSched(q, t0) && (q.createdAt||0) <= t0 + 86399999).map(q => { const ov = (q.timeOn || {})[d]; return {...q, doneHabit:!!(q.done||{})[d], ...(ov ? {time:ov, baseTime:q.time, moved:true} : {})}; }); }; // timeOn[날짜]: 그날만 바꾼 시간
/* 지난날 못 한 일일 퀘스트: 회색 X + 취소선(일·주 보기만, 월 보기는 뺀다) */
const HB_X = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M8 8l8 8M16 8l-8 8"/></svg>`;
/* 지난날 안 한 일일 퀘스트는 저절로 '못 함'(X) */
const hbMissed = (q, d) => !q.doneHabit && d < today();
function calHabitChip(q, d){ const done = q.doneHabit, canEdit = d === today(), miss = hbMissed(q, d);
  return `<div class="wti wck habit ${done || miss ? "done" : ""}${miss ? " miss" : ""}" data-act="hedit" data-id="${esc(q.id)}" data-d="${esc(d)}" role="button" tabindex="0"><button class="wchk ${done?"on":""}${miss ? " miss" : ""}" data-act="hcheckd" data-id="${esc(q.id)}" data-d="${esc(d)}" ${canEdit?"":"disabled"} aria-pressed="${done}" aria-label="${esc(q.name)} ${miss ? "못 함" : "완료"}">${miss ? HB_X : I.check}</button><div class="wtx"><span>${esc(q.name)}</span></div></div>`; }
/* 일 보기의 일퀘: 미션 줄과 같은 모양, 체크만 주황 */
/* 시작–종료가 걸친 시간 칸마다 보여 준다(시작 칸은 그대로, 이어지는 칸은 흐리게). 0시(24)는 시작일 때만. */
const hmm = t => { const [a, b] = (t || "0:0").split(":").map(Number); return a*60 + b; };
const evEndTm = e => evEDate(e) !== e.date ? "24:00" : evEnd(e);
/* 한 날의 시간 항목들을 '합친 칸'으로 묶는다: 시작 시각 칸부터 끝나는 칸까지 하나의 칸(rows개)으로.
   ents: [{time, end, html}] → {starts:{시작hr:{rows, list}}, covered:Set(합쳐져 사라지는 hr)} */
function hourGroups(ents){ const hrOf = x => +x.time.slice(0,2) || 24, by = {}; for (const x of ents) (by[hrOf(x)] = by[hrOf(x)] || []).push(x);
  const starts = {}, covered = new Set();
  for (let hr = 1; hr <= 24; hr++){ if (covered.has(hr) || !by[hr]) continue; const list = [...by[hr]]; let endM = Math.max(...list.map(x => x.end || 0)), rows = 1;
    while (hr < 24 && hr + rows <= 23 && (hr + rows) * 60 < endM){ const nx = hr + rows; covered.add(nx); for (const y of by[nx] || []){ list.push(y); endM = Math.max(endM, y.end || 0); } rows++; }
    starts[hr] = {rows, list}; }
  return {starts, covered}; }
const entEnd = (time, etime) => { const st = hmm(time); return etime && hmm(etime) > st ? hmm(etime) : 0; };
/* 캘린더에서 연 일퀘의 시간 변경은 항상 그날만(매일 시간은 대시보드·퀘스트 화면에서). 바꾼 날은 되돌리기 가능 */
function hScope(c){ if (!c.onDate || !(c._tw && TK(c) === "dayT")) return ""; const x = pd(c.onDate), dl = c.onDate === today() ? "오늘" : `${x.getMonth()+1}/${x.getDate()} (${WD[x.getDay()]})`;
  return ppWrap(`${dl} 시간`, "tmdone", timeWheel(c, "dayT")); } /* 그날만 바꾸는 시간 고르기 창. 칩은 실행 계획 줄(planField)에 있다 */
function calHabitRow(q, d){ const done = q.doneHabit, canEdit = d === today(), miss = hbMissed(q, d);
  return `<div class="row qrow hbq${miss ? " miss" : ""}" data-act="hedit" data-id="${esc(q.id)}" data-d="${esc(d)}" role="button" tabindex="0"><button class="check hbck ${done ? "on" : ""}${miss ? " miss" : ""}" data-act="hcheckd" data-id="${esc(q.id)}" data-d="${esc(d)}" ${canEdit ? "" : "disabled"} aria-pressed="${!!done}" aria-label="${esc(q.name)} ${miss ? "못 함" : "완료"}">${miss ? HB_X : I.check}</button><span class="t"><b class="${done || miss ? "done" : ""}">${esc(q.name)}</b></span></div>`; }
function calendarDaySheet(date, asPage = false){
  const index = dayActivityIndex(), day = selectDayActivities(index, date);
  const ring = (done, total) => { const r = 15, c = 2 * Math.PI * r, f = total ? Math.min(1, done / total) : 0;
    return `<svg class="dring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="${r}"/><circle class="on" cx="18" cy="18" r="${r}" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}"/></svg>`; };
  const habitTotal = Math.max(day.daily.length, mineOf("quest").filter(q => occursOn(qRepeat(q), date) && activityDate(q.createdAt || 0) <= date).length);
  const missed = (tasksByDate()[date] || []).filter(m => !m.done && !m._ghost);
  const j = day.journals[0];
  const stat = (big, label, extra = "") => `<div class="dstat">${extra}<b class="num">${big}</b><small>${label}</small></div>`;
  const prev = addD(date, -1), next = addD(date, 1), mdOf = d => { const D = pd(d); return `${D.getMonth() + 1}월 ${D.getDate()}일`; };
  let body = `<div class="day-activities" data-date="${esc(date)}">
    <div class="dnav"><button class="btn sec xs" data-act="cdaystep" data-v="${prev}">${I.back}${mdOf(prev)}</button>${next < today() ? `<button class="btn sec xs fwd" data-act="cdaystep" data-v="${next}">${mdOf(next)}${I.back}</button>` : ""}</div>
    <div class="dsum">${stat(habitTotal ? `${day.daily.length}/${habitTotal}` : "–", "일일 퀘스트", habitTotal ? ring(day.daily.length, habitTotal) : "")}${stat(day.tasks.length, "완료한 미션")}${stat(j ? `${j.cond ?? "-"}%` : "–", j ? `컨디션${j.emo ? ` · ${esc(j.emo)}` : ""}` : "저널 없음", j && EMOI[j.emo] ? `<span class="demo">${EMOI[j.emo]}</span>` : "")}</div>`;
  if (!day.count && !missed.length) body += '<p class="dempty">이 날의 기록이나 완료한 항목이 없어요.</p>';
  const sec = (title, n, inner) => n ? `<section class="dsec"><h3>${title} <span class="num">${n}</span></h3>${inner}</section>` : "";
  body += sec("저널", day.journals.length, day.journals.map(d => `<button class="djour" data-act="journal-view" data-id="${esc(d.id)}"><span class="djtop"><b>${d.emo ? `${EMOI[d.emo] || ""} ${esc(d.emo)}` : "저널"}</b><span class="djbar" aria-label="컨디션 ${esc(d.cond ?? 0)}%"><i style="width:${Math.max(0, Math.min(100, +d.cond || 0))}%"></i></span><small class="num">${esc(d.cond ?? "-")}%</small></span><span class="djtext">${esc(d.text || "내용 없는 저널")}</span></button>`).join(""));
  const item = (act, key, id, label, tag, cls = "") => `<button class="ditem${cls}" data-act="${act}" data-${key}="${esc(id)}"><span class="dck">${cls ? "" : I.check}</span><span class="dlabel">${esc(label)}</span><span class="dtag">${tag}</span></button>`;
  const doneItems = [...day.daily.map(q => item("hedit", "id", q.id, q.name, "일일")), ...day.tasks.map(m => item("tedit", "id", m.id, m.name, "미션")), ...day.main.map(p => item("day-project", "p", p.id, p.title, "메인 퀘스트")), ...day.sub.map(p => item("day-project", "p", p.id, p.title, "스테이지"))];
  body += sec("완료", doneItems.length, `<div class="dlist">${doneItems.join("")}</div>`);
  body += sec("못 한 미션", missed.length, `<div class="dlist">${missed.map(m => item("tedit", "id", m.id, m.name, "미션", " miss")).join("")}</div>`);
  body += sec("스토리", day.stories.length, `<div class="dlist">${day.stories.map(p => item("day-post", "p", p.id, p.text || p.ref?.label || "사진 스토리", "스토리", " story")).join("")}</div>`);
  const unknown = [...index.unknown.tasks, ...index.unknown.main, ...index.unknown.sub];
  if (unknown.length) body += `<details class="day-unknown"><summary>날짜 미확인 · 전체 과거 완료 ${unknown.length}개</summary><p class="hint">완료 시각이 없어 이 날의 기록·완료 개수에 포함하지 않았어요.</p>${unknown.map(x => `<p>${esc(x.name || x.title)} · 날짜 미확인</p>`).join('')}</details>`;
  if (asPage) return body+'</div>';
  return sheetWrap(`${esc(fmtD(date))} 기록`, '', body+'</div>');
}
function viewCalDay(){ const date = S.view.date; if (!date || activityDate(date) !== date) return viewCal();
  const html = calendarDaySheet(date, true); return `<section class="card calday">${html}</section>`; }
// Daily quests in week/month: past = done or missed (X), today = scheduled, future = only the NEXT occurrence
// (shown whether or not today's is done). After midnight it rolls forward by itself.
function habitView(){ const t = today(), actQ = mineOf("quest").filter(q => q.active !== false), occ = (q, d) => occursOn(qRepeat(q), d) && activityDate(q.createdAt || 0) <= d;
  const nextOf = new Map(actQ.map(q => { let d = addD(t, 1); for (let k = 0; k < 400 && !occ(q, d); k++) d = addD(d, 1); return [q.id, occ(q, d) ? d : ""]; }));
  /* 그날만 바꾼 시간(timeOn)은 지난날·다음 날에도 똑같이 적용한다(일 보기 habitsOn과 같게) */
  const ov = (q, d) => { const v = (q.timeOn || {})[d]; return v ? {time:v, baseTime:q.time, moved:true} : {}; };
  return d => d < t ? (() => { const dn = mineOf("quest").filter(q => (q.done || {})[d]), ids = new Set(dn.map(q => q.id));
      return [...dn.map(q => ({...q, doneHabit:true, ...ov(q, d)})), ...habitsOn(d).filter(q => !q.doneHabit && !ids.has(q.id)).map(q => ({...q, missed:true}))]; })()
    : d === t ? habitsOn(t)
    : actQ.filter(q => nextOf.get(q.id) === d).map(q => ({...q, doneHabit:false, ...ov(q, d)})); } /* 앞날: 다음 회차 하나만. 오늘 것을 했는지와 상관없이 보인다 */
/* PC 일 보기 오른쪽 작은 월 달력: 날짜를 누르면 그날 일 보기, 점은 미션·일정이 있는 날(매일 하는 일일 퀘스트는 점 없음) */
function dayMiniCal(date, by, evs, t, week = false){ if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) date = t;
  const wk0 = week ? (x => dk(new Date(x.getFullYear(), x.getMonth(), x.getDate() - x.getDay()).getTime()))(pd(date)) : "", wk6 = week ? (x => dk(new Date(x.getFullYear(), x.getMonth(), x.getDate() + 6).getTime()))(pd(wk0)) : "";
  const ym = (S.cal.mm && /^\d{4}-\d{2}$/.test(S.cal.mm)) ? S.cal.mm : date.slice(0, 7), [Y, M] = ym.split("-").map(Number);
  const first = new Date(Y, M - 1, 1), start = new Date(Y, M - 1, 1 - first.getDay()), WDS = ["일","월","화","수","목","금","토"];
  let g = WDS.map((w, i) => `<span class="mcw${i === 0 ? " sun" : i === 6 ? " sat" : ""}">${w}</span>`).join("");
  for (let i = 0; i < 42; i++){ const x = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), d = dk(x.getTime()), out = x.getMonth() !== M - 1;
    if (i >= 35 && out) break;
    const has = (by[d] || []).some(m => !m._ghost) || (evs[d] || []).length;
    g += `<button class="mcd${out ? " o" : ""}${x.getDay() === 0 ? " sun" : x.getDay() === 6 ? " sat" : ""}${d === t ? " tdy" : ""}${week ? (d >= wk0 && d <= wk6 ? " inwk" + (d === wk0 ? " wks" : "") + (d === wk6 ? " wke" : "") : "") : d === date ? " sel" : ""}" data-act="mcday" data-v="${d}" aria-label="${x.getMonth()+1}월 ${x.getDate()}일${has ? ", 할 일 있음" : ""}"${d === date ? ' aria-current="date"' : ""}><span>${x.getDate()}</span>${has ? "<i></i>" : ""}</button>`; }
  return `<aside class="card mcal" aria-label="작은 월 달력"><div class="mch"><b>${Y}년 ${M}월</b><span><button class="iconbtn" data-act="mcnav" data-v="-1" aria-label="이전 달">${I.back}</button><button class="iconbtn fwd" data-act="mcnav" data-v="1" aria-label="다음 달">${I.back}</button></span></div><div class="mcg">${g}</div></aside>`; }
const habitsOn0 = d => habitsOn(d), habitView0 = () => habitView();
/* 캘린더 메뉴 보기 필터: S.calF = {hb, ms, ev, pid}. 기기에 기억한다 */
function calF(){ if (!S.calF){ const v = acctGet("calF", null), o = v && typeof v === "object" ? v : {}; S.calF = {hb:o.hb !== false, ms:o.ms !== false, ev:o.ev !== false}; } return S.calF; }
function calFilt(){ const F = calF(), inP = () => true;
  return {inP, hb:l => F.hb ? l.filter(inP) : [], by:(o, k) => { const ok = k === "ev" ? F.ev : F.ms, r = {}; if (!ok) return r; for (const d in o){ const l = o[d].filter(inP); if (l.length) r[d] = l; } return r; }}; }
const CAL_FL = [["hb", "일일 퀘스트"], ["ms", "미션"], ["ev", "일정"]];
function viewCalPage(){ if (!hasProfile()) return viewToday();
  const cal = viewCal(), C = S.cal, F = calF(), CF = calFilt(), d = C.date, t = today();
  const bdOff = LS.get("bdfold", false) === true; /* 브레인 덤프 접기(2026-12-26): 펼쳐 있으면 제목 오른쪽에 접기 단추, 접으면 필터 칩 끝(일정 옆)에 펴기 단추. PC·앱 같음 */
  const BD_SVG = off => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17"/><path d="${off ? "M10 13l2 2 2-2" : "M10 15l2-2 2 2"}"/></svg>`;
  const flt = `<div class="cflt" role="group" aria-label="보기 필터">${CAL_FL.map(([k, l]) => `<button class="cfc ${k}" data-act="calf" data-v="${k}" aria-pressed="${!!F[k]}"><i></i>${l}</button>`).join("")}${BD_ON && C.mode !== "year" && bdOff ? `<button class="iconbtn cstog bdtog" data-act="bdfold" aria-pressed="false" aria-label="브레인 덤프 펴기" title="브레인 덤프 펴기">${BD_SVG(true)}</button>` : ""}</div>`;
  /* 일 보기는 작은 달력을 둔다. 주·월·연 보기는 날짜별 할 일 목록 없이 브레인 덤프만 */
  let side = "";
  if (C.mode === "day" || C.mode === "week") side += dayMiniCal(d, CF.by(tasksByDate()), CF.by(evsByDate(), "ev"), t, C.mode === "week"); /* 주 보기도 작은 달력(그 주를 띠로 표시) */
  /* 브레인 덤프: 적어 둔 생각을 달력으로 끌어다 놓으면 그날 미션으로 만든다 */
  if (BD_ON){ const bd = mineOf("dump").sort((a,b) => (a.createdAt||0) - (b.createdAt||0));
    if (!bdOff) side += `<section class="card bdump cbd" aria-label="브레인 덤프"><div class="csh"><b>브레인 덤프</b>${bd.length ? `<small class="num">${bd.length}</small>` : ""}<button class="iconbtn bdtog bdin-tog" data-act="bdfold" aria-pressed="true" aria-label="브레인 덤프 접기" title="브레인 덤프 접기">${BD_SVG(false)}</button></div>
    <div class="bdin"><input type="text" id="bd-in" maxlength="200" enterkeyhint="done" autocomplete="off" placeholder="떠오르는 대로 적기" value="${D("bd-in")}" aria-label="브레인 덤프"><button class="bdgo" data-act="bd-add" aria-label="털어 넣기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></div>
    ${bd.length ? `<div class="bdlist">${bd.map(bdRow).join("")}</div><p class="hint">달력에 끌어 놓아 미션·일정 만들기</p>` : ""}</section>`; }
  /* 연 보기는 옆 칸(필터·브레인 덤프) 없이 달력이 화면을 채운다(2026-12-21) */
  if (C.mode === "year" || (WEB.matches && LS.get("calside", false))) return `<div class="cpg cpg-year"><section class="dcal dcalpg" aria-label="캘린더">${cal}</section></div>`;
  const sideTog = WEB.matches ? `<button class="iconbtn cstog csidetog" data-act="calside" aria-label="옆 칸 접기" title="접기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/><path d="M16 10l-2 2 2 2" stroke-linecap="round"/></svg></button>` : ""; /* 옆 칸이 펼쳐졌을 때 접기 단추는 옆 칸 오른쪽 위 */
  return `<div class="cpg"><section class="dcal dcalpg" aria-label="캘린더">${cal}</section><aside class="cside">${flt.replace("</div>", sideTog + "</div>")}${side}</aside></div>`; }
function viewCal(){
  if (!hasProfile()) return viewToday();
  const C = S.cal || (S.cal = {mode:"day", date:today()}), mode = C.mode, date = C.date, t = today();
  /* 캘린더 메뉴에서만: 보기 필터(일일 퀘스트·미션·일정, 메인 퀘스트 하나) */
  const pg = S.view.name === "cal", CF = calFilt(), by = pg ? CF.by(tasksByDate()) : tasksByDate(), evs = pg ? CF.by(evsByDate(), "ev") : evsByDate();
  const habitsOn = pg ? d => CF.hb(habitsOn0(d)) : habitsOn0, habitView = pg ? () => { const f = habitView0(); return d => CF.hb(f(d)); } : habitView0;
  const cnt = d => { const l = (by[d] || []).filter(m => !m._ghost); return {n:l.length, done:l.filter(m => m.done).length, late:l.some(m => !m.done && d < t)}; };
  const D0 = pd(date);
  // 캘린더에는 퀘스트 카드를 두지 않는다(일정·미션만 보여 준다).
  const title = mode === "day" ? `${D0.getMonth()+1}월 ${D0.getDate()}일 <span class="cwd${D0.getDay()===6?" sat":D0.getDay()===0?" sun":""}">(${"일월화수목금토"[D0.getDay()]})</span>` /* 2026-12-26: 일 보기 요일 다시 표시 (A안) */ : mode === "week" ? (() => { const a = pd(sunStart(date)), b2 = pd(addD(sunStart(date), 6)); return `${a.getMonth()+1}.${a.getDate()} – ${a.getMonth() === b2.getMonth() ? "" : b2.getMonth()+1 + "."}${b2.getDate()}`; })() : mode === "month" ? `${D0.getMonth()+1}월${D0.getFullYear() !== pd(t).getFullYear() ? ` <small>${D0.getFullYear()}</small>` : ""}` : `${D0.getFullYear()}년`;
  /* 한 줄 머리: 제목(누르면 한 단계 넓게: 일·주→월→연) ‹ › · 작은 보기 전환 · 오늘 (투두이스트·틱틱 참고) */
  /* PC: 옆 칸(필터·작은 달력·브레인 덤프)을 메뉴 바처럼 접고 펴는 단추(연 보기는 옆 칸이 없다) */
  const sideOff = !!LS.get("calside", false), sideBtn = WEB.matches && pg && mode !== "year" && sideOff ? `<button class="iconbtn cstog" data-act="calside" aria-label="${sideOff ? "옆 칸 펼치기" : "옆 칸 접기"}" title="${sideOff ? "펼치기" : "접기"}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/><path d="${sideOff ? "M13.5 10l2 2-2 2" : "M16 10l-2 2 2 2"}" stroke-linecap="round"/></svg></button>` : "";
    let h = `<div class="chead">${sideBtn}<b class="ctt">${title}</b><button class="iconbtn cst" data-act="cstep" data-v="-1" aria-label="이전">${I.back}</button><button class="iconbtn cst fwd" data-act="cstep" data-v="1" aria-label="다음">${I.back}</button><span class="csp"></span>
    <div class="cvt" role="group" aria-label="보기">${[["day","일"],["week","주"],["month","월"],["year","연"]].map(([k,l]) => `<button data-act="cmode" data-v="${k}" aria-pressed="${mode===k}">${l}</button>`).join("")}</div><button class="ctoday" data-act="ctoday" ${date === t ? 'aria-current="date"' : ""}>오늘</button></div>`;
  const calTaskRow = m => taskRow(m, true, false, {showTime:false, showDate:false});
  const byTime = l => l.slice().sort((a,b) => (a.time||"99") < (b.time||"99") ? -1 : (a.time||"99") > (b.time||"99") ? 1 : a.done - b.done);
  if (mode === "day"){
    const l = by[date] || [], untimed = l.filter(m => !m.time), timed = l.filter(m => m.time), ev = evs[date] || [], evAll = ev.filter(e => !e.time), evTimed = ev.filter(e => e.time);
    const hb = habitsOn(date), hbAll = hb.filter(q => !q.time), hbTimed = hb.filter(q => q.time);
    const hl = hr => `${hr}시`, nowH = new Date().getHours() || 24;
    h += `<section class="card tight tl">${evAll.map((e, i) => `<div class="tlrow allday" data-h=""><span class="tlh">${i ? "" : "종일"}</span><div class="tlc">${evRow(e, false)}</div></div>`).join("")}${byTime(untimed).map((m, i) => `<div class="tlrow allday"><span class="tlh">${i || evAll.length ? "" : "종일"}</span><div class="tlc">${calTaskRow(m)}</div></div>`).join("")}${hbAll.length ? `<div class="tlrow allday"><span class="tlh">종일</span><div class="tlc">${hbAll.map(q => calHabitRow(q, date)).join("")}</div></div>` : ""}
      <div class="tlscroll" id="tlscroll" data-d="${date}" data-first="${timed.length || evTimed.length ? Math.min(...timed.map(m => +m.time.slice(0,2) || 24), ...evTimed.map(evHour)) : (date === t ? nowH : 8)}">`;
    const G = hourGroups([...evTimed.map(e => ({time:e.time, end:entEnd(e.time, evEndTm(e)), html:evRow(e, false)})), ...byTime(timed).map(m => ({time:m.time, end:entEnd(m.time, m.etime), html:calTaskRow(m)})), ...hbTimed.map(q => ({time:q.time, end:0, html:calHabitRow(q, date)}))]);
    for (let hr = 1; hr <= 24; hr++){ if (G.covered.has(hr)) continue; const g = G.starts[hr], rows = g ? g.rows : 1, now = date === t && nowH >= hr && nowH < hr + rows;
      const labs = Array.from({length:rows}, (_, i) => `<span class="num" data-hl="${hr + i}">${hl(hr + i)}</span>`).join("");
      const nm = now ? ((nowH - hr) + new Date().getMinutes() / 60) / rows : 0;
      h += `<div class="tlrow ${now ? "now" : ""} ${rows > 1 ? "merged" : ""}" data-h="${hr}"${rows > 1 || now ? ` style="${[rows > 1 ? `--rows:${rows}` : "", now ? `--nm:${nm.toFixed(3)}` : ""].filter(Boolean).join(";")}"` : ""}><span class="tlh">${labs}</span><div class="tlc">${g ? g.list.sort((x, y) => x.time < y.time ? -1 : x.time > y.time ? 1 : 0).map(x => x.html).join("") : ""}${!g ? `<button class="tlempty" data-act="taskadd" data-ev="1" data-d="${date}" data-tm="${pad(hr % 24)}:00" aria-label="${hl(hr)}에 일정 추가"></button>` : `<button class="tlempty tlmore" data-act="taskadd" data-ev="1" data-d="${date}" data-tm="${pad(hr % 24)}:00" aria-label="${hl(hr)}에 하나 더 추가"></button>`}</div></div>`; }
    h += `</div>`;
    h += `</section>`;
    if (!pg) h += dayMiniCal(date, by, evs, t);
  } else if (mode === "week"){
    const s0 = sunStart(date), days = Array.from({length:7}, (_, i) => addD(s0, i)), hl = hr => `${hr}시`;
    const hourOf = m => +m.time.slice(0,2) || 24, nowH = new Date().getHours() || 24;
    const timedAll = [...days.flatMap(d => (by[d] || []).filter(m => m.time)), ...days.flatMap(d => (evs[d] || []).filter(e => e.time))], anyAllday0 = days.some(d => (by[d] || []).some(m => !m.time) || (evs[d] || []).some(e => !e.time));
    const hv = habitView(), hbByDay = Object.fromEntries(days.map(d => [d, hv(d)])), anyAllday = anyAllday0 || days.some(d => hbByDay[d].some(q => !q.time));
    const first = timedAll.length ? Math.min(...timedAll.map(hourOf)) : (days.includes(t) ? nowH : 8);
    
    const chip = m => m._ghost ? `<div class="wti wck ghost" data-act="tedit" data-id="${m.id}" role="button" tabindex="0" title="오늘로 넘어간 미션"><span class="gdot">↷</span><div class="wtx"><span>${esc(m.name)}</span></div></div>` : `<div class="wti wck ${m.done ? "done" : ""}" data-act="tedit" data-id="${m.id}" role="button" tabindex="0"><button class="wchk ${m.done ? "on" : ""}" data-act="mcheck" data-id="${m.id}" aria-pressed="${!!m.done}" aria-label="${esc(m.name)} 완료">${I.check}</button><div class="wtx"><span>${esc(m.name)}</span></div></div>`;
    h += `<div class="wgrid" id="wgscroll" data-d="${s0}" data-first="${first}"><div class="wg">`;
    h += `<div class="wgc corner"></div>` + days.map(d => { const x = pd(d); return `<button class="wgc head ${d === t ? "is-today" : ""}${pg && d === date ? " csel" : ""} ${x.getDay() === 0 ? "sun" : x.getDay() === 6 ? "sat" : ""}" data-act="cdate" data-v="${d}"><b class="num">${x.getDate()}</b><span class="wdn">${WD[x.getDay()]}</span></button>`; }).join("");
    if (anyAllday) h += `<div class="wgc tlab">종일</div>` + days.map(d => `<div class="wgc cell allday ${d === t ? "is-today" : ""}" data-d="${d}" data-h="">${(evs[d] || []).filter(e => !e.time).map(evChip).join("")}${byTime((by[d] || []).filter(m => !m.time)).map(chip).join("")}${hbByDay[d].filter(q => !q.time).map(q => calHabitChip(q, d)).join("")}</div>`).join("");
    const WG = Object.fromEntries(days.map(d => [d, hourGroups([...(evs[d] || []).filter(e => e.time).map(e => ({time:e.time, end:entEnd(e.time, evEndTm(e)), html:evChip(e)})), ...byTime((by[d] || []).filter(m => m.time)).map(m => ({time:m.time, end:entEnd(m.time, m.etime), html:chip(m)})), ...hbByDay[d].filter(q => q.time).map(q => ({time:q.time, end:0, html:calHabitChip(q, d)}))])]));
    for (let hr = 1; hr <= 24; hr++){
      h += `<div class="wgc tlab num ${days.includes(t) && nowH === hr ? "now" : ""}" data-h="${hr}" style="grid-column:1">${hl(hr)}</div>` + days.map((d, di) => { const G = WG[d]; if (G.covered.has(hr)) return ""; const g = G.starts[hr];
        return `<div class="wgc cell ${d === t ? "is-today" : ""}" data-d="${d}" data-h="${hr}" style="grid-column:${di + 2}${g && g.rows > 1 ? `;grid-row:span ${g.rows}` : ""}">${g ? g.list.sort((x, y) => x.time < y.time ? -1 : x.time > y.time ? 1 : 0).map(x => x.html).join("") : ""}${!g ? `<button class="tlempty" data-act="taskadd" data-ev="1" data-d="${d}" data-tm="${pad(hr % 24)}:00" aria-label="${hl(hr)}에 일정 추가"></button>` : `<button class="tlempty tlmore" data-act="taskadd" data-ev="1" data-d="${d}" data-tm="${pad(hr % 24)}:00" aria-label="${hl(hr)}에 하나 더 추가"></button>`}</div>`; }).join("");
    }
    h += `</div></div>`;
  } else if (mode === "month"){
    const first = new Date(D0.getFullYear(), D0.getMonth(), 1), start = addD(dk(first.getTime()), -first.getDay()), mo = D0.getMonth(); // 일요일부터
    const activities = dayActivityIndex();
    h += `<section class="card mgrid mtask"><div class="wk">${["일","월","화","수","목","금","토"].map(w => `<span>${w}</span>`).join("")}</div><div class="days">`;
    const monthHabits = habitView();
    for (let i = 0; i < 42; i++){ const d = addD(start, i), x = pd(d); if (i >= 35 && x.getMonth() !== mo) break; const l = byTime(by[d] || []); const hq = habitsOn(d), mh = monthHabits(d).filter(q => !q.missed);
      const acts = selectDayActivities(activities,d), dailyIds = new Set(acts.daily.map(x => x.id));
      const count = acts.count + hq.filter(q => q.doneHabit && !dailyIds.has(q.id)).length;
      h += `<div class="mcell ${x.getMonth() !== mo ? "out" : ""} ${d === t ? "is-today" : ""}${pg && d === date ? " csel" : ""}${x.getDay() === 6 ? " sat" : x.getDay() === 0 ? " sun" : ""}" data-act="cdate" data-v="${d}"><button class="mn" data-act="cdate" data-v="${d}" aria-label="${d} 날짜 눌러 ${d < t ? "기록" : "일정"} 보기${count ? ` · 기록·완료 ${count}개` : ''}">${x.getDate()}</button>${(() => { /* 일퀘·일정·미션을 한 줄로 섞어 시간 순(시간 없는 것 먼저) */ const all = [...mh.map(q => ({tm:q.time || "", h:`<i class="hab ${q.doneHabit ? "done" : ""}"><button class="mchk ${q.doneHabit ? "on" : ""}" data-act="hcheckd" data-id="${esc(q.id)}" data-d="${d}" ${d === t ? "" : "disabled"} aria-pressed="${q.doneHabit}" aria-label="${esc(q.name)} 완료">${I.check}</button><span class="mtx"><span>${esc(q.name)}</span></span></i>`})), ...(evs[d] || []).map(e => ({tm:e.time || "", h:`<i class="ev"><span class="mtx"><span>${esc(e.name)}</span></span></i>`})), ...l.map(m => ({tm:m.time || "", h:`<i class="${m.done ? "done" : !m.done && d < t ? "late" : ""}"><button class="mchk ${m.done ? "on" : ""}" data-act="mcheck" data-id="${esc(m.id)}" aria-pressed="${!!m.done}" aria-label="${esc(m.name)} 완료">${I.check}</button><span class="mtx"><span>${esc(m.name)}</span></span></i>`}))].map((x, i) => ({...x, i})).sort((a, b) => a.tm < b.tm ? -1 : a.tm > b.tm ? 1 : a.i - b.i);
        const MAX = 6; return all.slice(0, MAX).map(x => x.h).join("") + (all.length > MAX ? `<i class="more">+${all.length - MAX}</i>` : ""); })()}</div>`; }
    h += `</div></section>`;
  } else {
    const y = D0.getFullYear();
    h += `<div class="ygrid">`;
    for (let mo = 0; mo < 12; mo++){ let n = 0, dn = 0; const days = new Date(y, mo+1, 0).getDate();
      let cells = ""; const off = new Date(y, mo, 1).getDay(); for (let i = 0; i < off; i++) cells += `<i class="e"></i>`;
      for (let d = 1; d <= days; d++){ const ds = `${y}-${pad(mo+1)}-${pad(d)}`, c0 = cnt(ds); n += c0.n; dn += c0.done; cells += `<i class="${c0.n ? (c0.done === c0.n ? "l3" : c0.done ? "l2" : "l1") : ""} ${ds === t ? "t" : ""}">${ds === t ? `<span class="tn">${d}</span>` : d}</i>`; }
      h += `<div class="ymon ${mo === D0.getMonth() ? "ycur" : ""}" role="button" tabindex="0" data-act="cpick" data-v="${y}-${pad(mo+1)}-01" data-m="month"><b>${mo+1}월</b><span class="ymini">${cells}</span></div>`; }
    h += `</div>`;
  }
  return h;
}

/* ================= 자료실 (nav › 자료실): references, ideas, reading notes, study notes ================= */
/* line icons for 자료실 (no emoji) */
const NIP = {play:'<path d="M8 5.5v13l10.5-6.5z"/>', image:'<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 15.5l-4.5-4.5-8.5 8.5"/>', layout:'<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M3.5 9h17M9 9v11.5"/>', 
  idea:'<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/>',
  link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  book:'<path d="M2.5 4.5h6a3.5 3.5 0 0 1 3.5 3.5v12.5a2.5 2.5 0 0 0-2.5-2.5h-7Z"/><path d="M21.5 4.5h-6A3.5 3.5 0 0 0 12 8v12.5a2.5 2.5 0 0 1 2.5-2.5h7Z"/>',
  memo:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  folder:'<path d="M3.5 7.5V18a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V9a1.5 1.5 0 0 0-1.5-1.5h-7L10 5H5a1.5 1.5 0 0 0-1.5 1.5Z"/>',
  dumbbell:'<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  heart:'<path d="M12 20.5s-8-4.6-8-10.5a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.9-8 10.5-8 10.5Z"/>',
  wallet:'<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>',
  briefcase:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  users:'<circle cx="9" cy="7.5" r="3"/><path d="M2.5 20v-2a6.5 6.5 0 0 1 13 0v2M16 4.7a3 3 0 0 1 0 5.6M18 12a6 6 0 0 1 3.5 5.5V20"/>',
  music:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  camera:'<path d="M4 7.5h3l1.6-2.3a1 1 0 0 1 .8-.4h5.2a1 1 0 0 1 .8.4L17 7.5h3A1.5 1.5 0 0 1 21.5 9v9a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18V9A1.5 1.5 0 0 1 4 7.5Z"/><circle cx="12" cy="13" r="3.5"/>',
  code:'<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  coffee:'<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 2.5v2.5M12 2.5v2.5"/>',
  leaf:'<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19 13 11"/>',
  calendar:'<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  check:'<path d="M20 6 9 17l-5-5"/>',
  star:'<path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.3l-5.6 2.9 1.1-6.3L2.9 9.5l6.3-.9Z" fill="currentColor"/>',
  alert:'<path d="M12 3 2.5 20h19Z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.3"/>',
  trash:'<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-12M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7"/>',
  eraser:'<path d="M7 21h13M5.5 15.5l9-9.5a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19.5H8.5l-3-3a.7.7 0 0 1 0-1Z"/><path d="m9.5 11 4.5 4.5"/>',
  journal:'<path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6Z"/><path d="M6 3v18M10 8h5M10 12h5"/>',
  inbox:'<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1Z"/>'};
const DR_ICONS = ["folder","dumbbell","heart","wallet","briefcase","users","music","camera","code","globe","coffee","leaf","calendar","target"];
const nic = (k, cls = "") => `<svg class="nic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NIP[k] || NIP.folder}</svg>`;
/* drawers (서랍) and their structures live in notes.js; rewards are granted by the economy when a note first becomes complete */
const ntUrl = v => { v = String(v || "").trim(); return !v ? "" : /^https?:\/\//i.test(v) ? v : "https://" + v; };
const ntHost = v => { try { return new URL(v).hostname.replace(/^www\./, ""); } catch { return v; } };
const ntN = n => noteNorm(S, n);
const ntText = n => [...Object.values(ntN(n).f), ...(n.blocks || []).map(bkText), ...(n.ch || []).flatMap(c => [c.t, ...(Array.isArray(c.blocks) ? c.blocks.map(bkText) : [c.sum, c.key, c.think, c.q])]), ...(n.files || []).map(x => x.name)].filter(Boolean).join(" ");
const stars = r => r ? `<span class="ntstars" role="img" aria-label="별점 ${r}점">${nic("star").repeat(r)}<i>${nic("star").repeat(5 - r)}</i></span>` : "";
/* 자료·서랍 영역: 예전 값(문자열 하나)도 읽고, 최대 2개 */
const ntAreas = a => (Array.isArray(a) ? a : a ? [a] : []).filter(k => AREA_KEYS.includes(k)).slice(0, 2);
const ntArea = n => { if (!n) return []; if (ntAreas(n.area).length) return ntAreas(n.area); const up = n.projectId ? areaUp(n.projectId) : []; if (up.length) return up; const d = noteDrawer(S, ntN(n).cat); return d ? ntAreas(d.area) : []; };
const ntTasks = n => mineOf("mission").filter(m => m.noteId === n.id);
function jCard(d){
  const [y, m, dd] = d.date.split("-").map(Number), wd = "일월화수목금토"[new Date(y, m-1, dd).getDay()];
  return `<article class="card ntcard jcard" data-act="dedit" data-id="${d.id}" role="button" tabindex="0"><div class="nttop"><span class="ntcat">${nic("journal")}저널</span><small class="num">${m}.${dd}</small><span class="ntmw"><button class="ntmore" data-act="nt-menu" data-id="${d.id}" aria-label="저널 메뉴" aria-expanded="${S.ntMenuOpen === d.id}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button>${S.ntMenuOpen === d.id ? delDrop("ldel", d.id, "ld" + d.id) : ""}</span></div><h3>${m}월 ${dd}일 ${wd}요일</h3><p class="ntsub">컨디션 ${esc(d.cond ?? "-")}%${d.emo ? ` · ${esc(d.emo)}` : ""}</p></article>`;
}
/* 퀘스트 화면의 '자료': 이 퀘스트(메인이면 스테이지 포함)에 연결한 자료실 항목 */
function qNotes(p, subs, sp){
  const ids = new Set([p.id, ...(sp ? [] : subs.map(x => x.id))]);
  const ns = mineOf("note").filter(n => n.projectId && ids.has(n.projectId)).sort((a,b) => (b.updatedAt||b.createdAt||0) - (a.updatedAt||a.createdAt||0));
  const open = !sp && !p.parentId && p.status !== "done" && !isCx(p); /* 자료는 메인 퀘스트에만 연결한다(스테이지 화면에는 예전에 연결한 자료만 보여 준다) */
  if (!ns.length && !open) return "";
  const row = n => { const {cat, f} = ntN(n), C = noteDrawer(S, cat), t = f.title || (f.url && ntHost(f.url)) || (n.files && n.files[0] && n.files[0].name) || (v => v.length > 40 ? v.slice(0, 40) + "…" : v)(String(f.body || f.summary || f.why || "")) || "제목 없음";
    const st = n.projectId !== p.id && S.projects[n.projectId] ? S.projects[n.projectId].title : "", done = noteComplete(S, n);
    return `<button class="ntrow" data-act="nt-edit" data-id="${n.id}"><span class="ntri">${nic(C.ic)}</span><span class="t"><b>${esc(t)}</b><small>${esc(C.l)}${st ? ` · ${esc(st)}` : ""}${done ? ` · 완성` : ""}</small></span>${f.url && safeUrl(f.url) ? `<span class="ntrh">${esc(ntHost(safeUrl(f.url)))}</span>` : ""}<svg class="ntra" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>`; };
  return `<section class="card tight qlist qnotes"><div class="ch"><h2>자료</h2><span class="side num">${ns.length}</span></div>${ns.map(row).join("")}${ns.length ? "" : `<p class="empty-row">연결된 자료가 없어요.</p>`}
    ${open ? `<button class="morebtn add" data-act="nt-new" data-p="${p.id}">+ 자료 추가</button>` : ""}</section>`;
}
function ntCard(n){
  const {cat, f} = ntN(n), C = noteDrawer(S, cat), pj = n.projectId && S.projects[n.projectId], d = new Date(n.updatedAt || n.createdAt || Date.now());
  const h3 = v => v ? `<h3>${esc(v)}</h3>` : "", sub = (...xs) => { const l = xs.filter(Boolean); return l.length ? `<p class="ntsub">${l.join(" · ")}</p>` : ""; };
  const dq = mineOf("quest").find(q => q.noteId === n.id && q.active !== false);
  const rl = ntRunL(n), run0 = dq ? `<span class="ntrun ok">일일 진행 중 · 연속 ${streakOf(dq).cur}${streakUnit(dq)}</span>` : rl ? `<span class="ntrun ${rl === "실행함" ? "ok" : ""}">${rl === "실행함" ? nic("check") + rl : rl}</span>` : "";
  const runL = run0 ? `<p class="ntnext">${run0}</p>` : ""; /* 카드에는 템플릿·본문 내용을 보여 주지 않는다(제목과 정보만) */
  let mid = "";
  if (cat === "idea") mid = h3(f.title) + runL;
  else if (cat === "ref") mid = h3(f.title || (f.url && ntHost(f.url)) || (n.files && n.files[0] && n.files[0].name)) + (n.files && n.files.length ? `<div class="flist card-f">${n.files.map(x => fChip(x)).join("")}</div>` : "");
  else if (cat === "learn"){
    mid = h3(f.title) + sub(f.author && esc(f.author), stars(f.rating), f.status && `<b class="lnstb ${f.status === "완료" ? "ok" : ""}">${esc(f.status)}</b>`); }
  else if (cat === "memo") mid = h3(f.title || String(f.body || "").split("\n")[0].slice(0, 40)); /* 카드에는 본문을 보여 주지 않는다(제목이 없을 때만 첫 줄을 제목으로) */
  else mid = h3(f.title) + sub(f.status && esc(f.status), f.date && fmtD(f.date), stars(f.rating)) + runL;
  const done = noteComplete(S, n);
  return `<article class="card ntcard" data-act="nt-edit" data-id="${n.id}" role="button" tabindex="0"><div class="nttop"><span class="ntcat">${nic(C.ic)}${esc(C.l)}</span>${done ? `<span class="ntdone" title="완성" aria-label="완성">${nic("check")}</span>` : ""}<small class="num">${d.getMonth()+1}.${d.getDate()}</small><span class="ntmw"><button class="ntmore" data-act="nt-menu" data-id="${n.id}" aria-label="자료 메뉴" aria-expanded="${S.ntMenuOpen === n.id}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button>${S.ntMenuOpen === n.id ? delDrop("nt-del", n.id, "nd" + n.id) : ""}</span></div>${mid}
    ${(f.url) || pj ? `<div class="ntmeta">${f.url ? (safeUrl(f.url) ? `<a class="ntlink" href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener noreferrer">${nic("link")}${esc(ntHost(safeUrl(f.url)))}</a>` : `<span>${nic("link")}${esc(f.url)}</span>`) : ""}${pj ? `<span>${nic("target")}${esc(pj.title)}</span>` : ""}</div>` : ""}</article>`;
}
/* 분류: 브레인 덤프에서 왔거나 서랍을 정하지 않고 저장한 자료. 누르면 열어서 서랍을 고른다 */
function ntInbox(all){ const ms = all.filter(n => n.unsorted); if (!ms.length) return "";
  const row = n => { const {f} = ntN(n), t = f.title || String(f.body || "").split("\n")[0].slice(0, 40) || "메모", d = new Date(n.updatedAt || n.createdAt || Date.now());
    return `<button class="ntrow" data-act="nt-edit" data-id="${n.id}"><span class="ntri">${nic("inbox")}</span><span class="t"><b>${esc(t)}</b><small>${d.getMonth()+1}.${d.getDate()}${NT_URL_RE.test(ntText(n)) ? " · 링크 있음" : ""}</small></span><svg class="ntra" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>`; };
  return `<section class="card tight qlist ntinbox"><div class="ch"><h2>${nic("inbox")}분류</h2><span class="side num">${ms.length}</span></div>${ms.map(row).join("")}</section>`; }
/* 자료실 보기: 서랍마다 카드·리스트·표(저널은 목록·월)를 고르고 기억한다 */
S.ntView = (v => v && typeof v === "object" && !Array.isArray(v) ? v : {})((() => { try { return LS.get("ntView", {}); } catch { return {}; } })());
S.ntSort = null; S.jMonth = null;
const NT_VIEWS = {card:["카드", '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'],
  list:["리스트", '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>'],
  table:["표", '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M10 9.5v10"/>'],
  board:["보드", '<rect x="3.5" y="4.5" width="5" height="15" rx="1.5"/><rect x="9.5" y="4.5" width="5" height="10" rx="1.5"/><rect x="15.5" y="4.5" width="5" height="12" rx="1.5"/>'],
  group:["종류별", '<path d="M4 5h7M4 13h7"/><path d="M8 9h12M8 17h12"/>'],
  month:["월", '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>']};
/* 서랍마다 어울리는 보기만: 학습은 상태 보드·표, 아이디어는 실행 단계 보드, 참고자료는 종류별 묶음, 저널은 월 달력 */
const NT_VSET = {all:["card","list"], learn:["card","board","table"], idea:["card","board"], ref:["card","group"], journal:["card","month"]};
const NT_VDESC = {learn:{board:"예정 · 학습 중 · 완료", table:"종류 · 별점 · 상태"}, idea:{board:"떠올림 · 실행 중 · 실행함"}, ref:{group:"글 · 영상 · SNS로 묶어서"}, journal:{month:"컨디션 달력"}};
const ntVSet = cat => NT_VSET[cat] || ["card","list"];
const ntVL = (cat, k) => cat === "journal" && k === "card" ? "목록" : NT_VIEWS[k][0];
const ntViewOf = cat => { const v = S.ntView[cat]; return ntVSet(cat).includes(v) ? v : "card"; };
const ntVIc = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NT_VIEWS[k][1]}</svg>`;
function ntViewSeg(cat){ const cur = ntViewOf(cat);
  return `<span class="ntvw"><button class="ntvbtn" data-act="nt-vmenu" aria-label="보기: ${ntVL(cat, cur)}" aria-expanded="${!!S.ntVOpen}" title="보기">${ntVIc(cur)}</button>${S.ntVOpen ? `<div class="ntvdd" role="menu">${ntVSet(cat).map(k => `<button role="menuitemradio" data-act="nt-view" data-v="${k}" aria-checked="${cur === k}">${ntVIc(k)}<span><b>${ntVL(cat, k)}</b>${(NT_VDESC[cat] || {})[k] ? `<small>${NT_VDESC[cat][k]}</small>` : ""}</span></button>`).join("")}</div>` : ""}</span>`; }
function ntTitle(n){ const {f} = ntN(n); return f.title || (f.url && ntHost(f.url)) || (n.files && n.files[0] && n.files[0].name) || String(f.body || "").split("\n")[0].slice(0, 40) || "제목 없음"; }
function ntRunL(n){ const ts = ntTasks(n), dq = mineOf("quest").find(q => q.noteId === n.id && q.active !== false), pg = Object.values(S.projects).filter(p => p.noteId === n.id && p.owner === S.me && !isCx(p));
  return dq ? "일일 진행 중" : pg.some(p => p.status !== "done") ? "메인 진행 중" : ts.length && !ts.every(m => m.done) ? "미션 진행 중" : pg.length || ts.length ? "실행함" : ""; }
const ntAt = n => n.updatedAt || n.createdAt || 0, ntMD = t => { const d = new Date(t || Date.now()); return `${d.getMonth()+1}.${d.getDate()}`; };
/* 자료실 전체 보기: 자료와 저널을 한 목록에 최근 순으로 섞어서 보여 준다 */
const jAt = d => d.updatedAt || d.createdAt || (pd(d.date) || new Date()).getTime();
function jRow(d){ const [y, m, dd] = d.date.split("-").map(Number), wd = "일월화수목금토"[new Date(y, m-1, dd).getDay()];
  return `<button class="ntlrow" data-act="dedit" data-id="${d.id}"><span class="ntri">${nic("journal")}</span><b class="t">${m}월 ${dd}일 ${wd}요일 저널</b><small class="num">${m}.${dd}</small></button>`; }
function ntAllMerged(ns, js, v){ const items = [...ns.map(n => ({t:ntAt(n), n})), ...js.map(d => ({t:jAt(d), d}))].sort((a, b) => b.t - a.t);
  if (v === "list") return `<section class="card tight ntlist">${items.map(x => x.n ? ntListRows([x.n]).replace(/^<section class="card tight ntlist">|<\/section>$/g, "") : jRow(x.d)).join("")}</section>`;
  return `<div class="ntgrid">${items.map(x => x.n ? ntCard(x.n) : jCard(x.d)).join("")}</div>`; }
function ntListRows(ns){
  return `<section class="card tight ntlist">${ns.map(n => { const C = noteDrawer(S, ntN(n).cat), done = noteComplete(S, n);
    return `<button class="ntlrow" data-act="nt-edit" data-id="${n.id}"><span class="ntri">${nic(n.unsorted ? "inbox" : C.ic)}</span><b class="t">${esc(ntTitle(n))}</b>${done ? `<span class="ntdone" aria-label="완성">${nic("check")}</span>` : ""}<small class="num">${ntMD(ntAt(n))}</small></button>`; }).join("")}</section>`; }
function ntTable(ns, cat){
  const pjT = n => n.projectId && S.projects[n.projectId] ? S.projects[n.projectId].title : "";
  const T = {k:"title", l:"제목", v:n => ntTitle(n), h:n => `<b>${esc(ntTitle(n))}</b>${noteComplete(S, n) ? `<span class="ntdone" aria-label="완성">${nic("check")}</span>` : ""}`},
    D = {k:"date", l:"날짜", v:n => ntAt(n), h:n => `<span class="num">${ntMD(ntAt(n))}</span>`, w:1};
  const cols = cat === "all" ? [{k:"dr", l:"서랍", v:n => noteDrawer(S, ntN(n).cat).l, h:n => { const C = noteDrawer(S, ntN(n).cat); return `<span class="ntcat">${nic(C.ic)}${esc(C.l)}</span>`; }, w:1}, T, D]
    : cat === "learn" ? [T, {k:"type", l:"종류", v:n => ntN(n).f.type || ""}, {k:"rating", l:"별점", v:n => +ntN(n).f.rating || 0, h:n => stars(ntN(n).f.rating) || "", w:1}, {k:"status", l:"상태", v:n => ntN(n).f.status || "", h:n => { const s = ntN(n).f.status; return s ? `<b class="lnstb ${s === "완료" ? "ok" : ""}">${esc(s)}</b>` : ""; }, w:1}]
    : cat === "ref" ? [T, {k:"media", l:"종류", v:n => ntN(n).f.media || ""}, {k:"url", l:"링크", v:n => ntN(n).f.url ? ntHost(ntN(n).f.url) : "", h:n => { const u = safeUrl(ntN(n).f.url || ""); return u ? `<a class="ntlink" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(ntHost(u))}</a>` : ""; }}]
    : cat === "idea" ? [T, {k:"run", l:"실행 상태", v:ntRunL}, {k:"pj", l:"연결 퀘스트", v:pjT}]
    : [T, D];
  const so = S.ntSort && S.ntSort.cat === cat && cols.find(c => c.k === S.ntSort.k), dir = S.ntSort ? S.ntSort.dir : 1;
  const rows = so ? [...ns].sort((a,b) => { const x = so.v(a), y = so.v(b); return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), "ko")) * dir; }) : ns;
  const arrow = c => so === c ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${dir > 0 ? '<path d="M7 14l5-5 5 5"/>' : '<path d="M7 10l5 5 5-5"/>'}</svg>` : "";
  return `<div class="card tight nttblw"><table class="nttbl"><thead><tr>${cols.map(c => `<th class="${c.w ? "w" : ""}" aria-sort="${so === c ? (dir > 0 ? "ascending" : "descending") : "none"}"><button data-act="nt-sort" data-v="${c.k}">${c.l}${arrow(c)}</button></th>`).join("")}</tr></thead>
    <tbody>${rows.map(n => `<tr data-act="nt-edit" data-id="${n.id}" role="button" tabindex="0">${cols.map(c => `<td class="${c.k === "title" ? "tt" : c.w ? "w" : ""}">${c.h ? c.h(n) : esc(String(c.v(n) || ""))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`; }
const LN_ST = ["예정","학습 중","완료"];
function ntBoard(ns, cat){
  const cols = cat === "learn" ? [...(ns.some(n => !LN_ST.includes(ntN(n).f.status)) ? [["", "상태 없음"]] : []), ...LN_ST.map(x => [x, x])] : [["떠올림","떠올림"],["실행 중","실행 중"],["실행함","실행함"]];
  const colOf = n => cat === "learn" ? (LN_ST.includes(ntN(n).f.status) ? ntN(n).f.status : "") : (r => r === "실행함" ? "실행함" : r ? "실행 중" : "떠올림")(ntRunL(n));
  const sub = n => { const {f} = ntN(n); if (cat === "learn") return [f.type, f.author, stars(f.rating)].filter(Boolean).map(x => x === stars(f.rating) ? x : esc(x)).join(" · ");
    const ts = ntTasks(n), r = ntRunL(n); return r === "일일 진행 중" ? r : ts.length ? `미션 ${ts.filter(m => m.done).length}/${ts.length}` : "실행 전"; };
  return `<div class="ntboard" ${cat === "learn" && S.canWrite ? 'data-kmove="learn"' : ""}>${cols.map(([k, l]) => { const xs = ns.filter(n => colOf(n) === k);
    return `<section class="kcol" data-st="${esc(k)}"><h4>${esc(l)} <span class="num">${xs.length}</span></h4>${xs.map(n => `<button class="kbc" data-act="nt-edit" data-id="${n.id}"><b>${esc(ntTitle(n))}</b>${(v => v ? `<small>${v}</small>` : "")(sub(n))}</button>`).join("") || `<p class="kemp">비어 있어요</p>`}</section>`; }).join("")}</div>
    ${cat === "learn" && S.canWrite ? `<p class="kbhint">카드를 길게 눌러 다른 칸으로 옮기면 상태가 바뀌어요.</p>` : ""}`; }
function ntGroups(ns){
  const MO = ["글","영상","SNS","파일","기타"], key = n => MO.includes(ntN(n).f.media) ? ntN(n).f.media : "", ks = [...MO, ""].filter(k => ns.some(n => key(n) === k));
  const fav = n => { const {f} = ntN(n), u = f.url && safeUrl(f.url); return f.media === "영상" ? nic("play") : u ? esc(ntHost(u).replace(/^www\./, "").charAt(0).toUpperCase()) : nic("link"); };
  return ks.map(k => { const xs = ns.filter(n => key(n) === k);
    return `<section class="card tight ntlist ntgrp"><h4>${k || "종류 없음"} <span class="num">${xs.length}</span></h4>${xs.map(n => { const u = safeUrl(ntN(n).f.url || "");
      return `<button class="ntlrow" data-act="nt-edit" data-id="${n.id}"><span class="ntfav">${fav(n)}</span><b class="t">${esc(ntTitle(n))}</b>${noteComplete(S, n) ? `<span class="ntdone" aria-label="완성">${nic("check")}</span>` : ""}${u ? `<small>${esc(ntHost(u).replace(/^www\./, ""))}</small>` : ""}</button>`; }).join("")}</section>`; }).join(""); }
const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
function jMonthView(jAll){
  const t0 = today(), ym = S.jMonth || t0.slice(0, 7), [Y, M] = ym.split("-").map(Number), first = new Date(Y, M-1, 1), days = new Date(Y, M, 0).getDate(), lead = first.getDay();
  const by = Object.fromEntries(jAll.filter(d => d.date.startsWith(ym)).map(d => [d.date, d])), cur = ym === t0.slice(0, 7);
  const lv = c => c == null ? 2 : c < 40 ? 1 : c < 70 ? 2 : 3;
  let cells = ""; for (let i = 0; i < lead; i++) cells += `<span class="jmc pad"></span>`;
  for (let i = 1; i <= days; i++){ const dt = `${ym}-${String(i).padStart(2,"0")}`, d = by[dt], fut = dt > t0;
    cells += `<button class="jmc${d ? " lv" + lv(d.cond) : ""}${dt === t0 ? " today" + (pd(dt).getDay() === 0 ? " sun" : pd(dt).getDay() === 6 ? " sat" : "") : ""}" data-act="j-day" data-v="${dt}" ${fut ? "disabled" : ""} aria-label="${M}월 ${i}일${d ? ` 저널 · 컨디션 ${esc(d.cond ?? "-")}%` : fut ? "" : " 저널 쓰기"}"><span class="num">${i}</span></button>`; }
  const ds = Object.values(by), cs = ds.map(d => d.cond).filter(c => typeof c === "number"), avg = cs.length ? Math.round(cs.reduce((a,b) => a+b, 0) / cs.length) : null;
  const ec = {}; ds.forEach(d => { if (d.emo) ec[d.emo] = (ec[d.emo] || 0) + 1; }); const top = Object.entries(ec).sort((a,b) => b[1] - a[1])[0];
  const chev = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  return `<section class="card jmonth"><div class="jmh"><button class="jmnav" data-act="j-mon" data-v="-1" aria-label="이전 달">${chev("M15 6l-6 6 6 6")}</button><h2 class="num">${Y}년 ${M}월</h2><button class="jmnav" data-act="j-mon" data-v="1" aria-label="다음 달" ${cur ? "disabled" : ""}>${chev("M9 6l6 6-6 6")}</button></div>
    <div class="jmg">${WD.map(w => `<span class="jmw">${w}</span>`).join("")}${cells}</div>
    <div class="jmleg"><span>컨디션</span><i class="lv1"></i><i class="lv2"></i><i class="lv3"></i><span>높음</span></div>
    <div class="jmsum"><div><small>기록한 날</small><b class="num">${ds.length}일</b></div><div><small>평균 컨디션</small><b class="num">${avg == null ? "-" : avg + "%"}</b></div><div><small>자주 느낀 감정</small><b>${top ? esc(top[0]) : "-"}</b></div></div></section>`; }
/* 랭킹: 주간·월간 경험치 · 전체(누적 레벨) 상위 100명. 서버 값이라 불러와서 잠시 기억한다 */
S.rkTab = "week"; S.rk = {}; S.pubDone = {};
function rkLoad(tab, force){ const c = S.rk[tab]; if (!ranking || (c && ((c.loading && Date.now() - c.at < 20000) || (!force && !c.loading && Date.now() - c.at < (c.err ? 5000 : 60000))))) return; /* 불러오기가 20초 넘게 멈춰 있으면 다시 시도 */ S.rk[tab] = {...(c || {}), loading:true, at:Date.now()};
  Promise.all([ranking.list(tab), ranking.mine(tab).catch(() => null)]).then(([rows, me]) => { for (const r of rows) if (r.profile && !S.profiles[r.uid]) S.profiles[r.uid] = r.profile; S.rk[tab] = {rows, me, at:Date.now()}; if (["rank", "today", "dash", "feed", "profile", "post"].includes(S.view.name)) render(); }, /* 새로고침 직후에도 칩이 보이게: 칩을 그리는 화면은 모두 다시 그린다 */
    e => { const n = ((c && c.tries) || 0) + 1; S.rk[tab] = {rows:(c && c.rows) || null, me:c && c.me, err:(e && e.message) || "불러오지 못했어요", at:Date.now(), tries:n}; if (S.view.name === "rank") render();
      if (n <= 3) setTimeout(() => rkLoad(tab), 5000 * n); /* 로그인 확인 전에 불렀다가 실패한 경우 등: 잠시 뒤 다시 */ }); }
/* 월간 탭은 뺐다(2026-11-23 결정). 서버 월간 집계는 남겨 둠 */
const rkTabOf = v => v === "all" ? v : "week";
function viewRank(){ const tab = rkTabOf(S.rkTab), c = S.rk[tab]; rkLoad(tab);
  const seg = `<div class="seg rkseg" role="group" aria-label="랭킹 종류" data-swipe>${[["week","주간 랭킹"],["all","전체 랭킹"]].map(([k, l]) => `<button data-act="rk-tab" data-v="${k}" aria-pressed="${tab === k}">${l}</button>`).join("")}</div>`;
  const ws = (() => { const d = new Date(koreaDate() + "T00:00:00"), w = (d.getDay() + 6) % 7, a = new Date(d - w * 864e5), b = new Date(+a + 6 * 864e5); return {a, left:6 - w, txt:`${a.getMonth()+1}.${a.getDate()} – ${b.getMonth()+1}.${b.getDate()}`}; })();
  const ms0 = (() => { const t = koreaDate(), [y, m, d] = t.split("-").map(Number), last = new Date(y, m, 0).getDate(); return {txt:`${m}월`, left:last - d}; })(), per = tab === "week" ? ws : tab === "month" ? ms0 : null;
  /* 내 순위 한 줄 카드: 순위 · 레벨, 맨 뒤에 남은 일수 */
  const chip = per ? `<em class="rkleft${per.left ? "" : " last"}">${per.left ? per.left + "일 남음" : "오늘 마감"}</em>` : "";
  const head = (inner, cls = "") => `<div class="rkme rkhd${cls}" role="status">${inner}${chip}</div>`;
  const note = head(`<span class="rknm"><b>${tab === "week" ? "이번 주 랭킹" : tab === "month" ? "이번 달 랭킹" : "전체 랭킹"}</b></span>`, " none");
  if (!c || (!c.rows && !c.err)) return seg + note + `<div class="card empty"><strong>순위를 불러오는 중이에요</strong></div>`;
  if (!c.rows) return seg + note + `<div class="card empty"><strong>순위를 불러오지 못했어요</strong>${esc(c.err || "")}<button class="btn sec" style="margin-top:12px" data-act="rk-retry">다시 시도</button></div>`;
  /* Q-H05: 배너·시상대·목록이 같은 결과를 쓴다. 동점은 같은 순위(1, 1, 3…) + 공동. 단위는 모두 XP. 레벨은 서버 누적 XP로. */
  /* 전체 탭은 레벨 순으로 보여 준다(같은 레벨이면 랭킹 XP 순). 이번 주는 XP 그대로 */
  const lv = x => levelOf(x).L, all = tab === "all", rows = all ? [...c.rows].sort((a, b) => lv(b.xp) - lv(a.xp) || b.score - a.score) : c.rows, key = r => all ? lv(r.xp) + ":" + r.score : r.score, rk = [];
  rows.forEach((r, i) => { rk[i] = i && key(rows[i - 1]) === key(r) ? rk[i - 1] : i + 1; });
  const tie = i => rows.some((r, j) => j !== i && key(r) === key(rows[i]));
  /* 랭킹에는 경험치 숫자를 보이지 않는다(2026-12-21). 주간은 순위만, 전체는 레벨 */
  const val = r => all ? `<small>Lv </small>${lv(r.xp)}` : "";
  const sub = r => all ? `달성 메인 퀘스트 ${fmt(r.done)}개` : `Lv ${lv(r.xp)}`;
  const row = (r, i) => `<button class="rkrow${r.uid === S.me ? " me" : ""}" data-act="profile" data-u="${esc(r.uid)}"><span class="rkn num">${rk[i]}${tie(i) ? `<em class="rktie">공동</em>` : ""}</span>${av(r.uid, 36, false)}<span class="rknm"><b>${esc(nameOf(r.uid))}${r.uid === S.me ? " (나)" : ""}</b><small>${sub(r)}</small></span><span class="rkv num">${val(r)}</span></button>`;
  const me = c.me, mi = rows.findIndex(r => r.uid === S.me), myRank = mi >= 0 ? rk[mi] : me && me.rank, myL = me ? lv(me.xp) : statsOf(S.me).L; let mine = "";
  if (me){
    mine = me.hidden ? head(`<span class="rknm col"><b>비공개 계정은 랭킹에 나오지 않아요</b></span>`, " none")
      : me.score > 0 ? `<div class="rkme rkst" role="status">${[["내 순위", fmt(myRank), "위"], ["레벨", myL, "", "Lv "], ...(per ? [["마감까지", per.left ? per.left : "오늘", per.left ? "일" : ""]] : [])].map(([l, v, u, pre]) => `<div><small>${l}</small><b class="num">${pre ? `<i>${pre}</i>` : ""}${v}${u ? `<i>${u}</i>` : ""}</b></div>`).join("")}</div>`
      : head(`<span class="rknm"><b>아직 순위가 없어요</b></span>`, " none"); }
  else mine = note;
  let h = seg + mine;
  if (!rows.length) h += `<div class="card empty"><strong>${tab === "week" ? "이번 주 기록이 아직 없어요" : tab === "month" ? "이번 달 기록이 아직 없어요" : "아직 순위가 없어요"}</strong>${tab === "week" ? "미션·일일 퀘스트·저널·학습 자료를 하면 순위에 올라요." : "퀘스트를 해내면 순위에 올라요."}</div>`;
  else { const top = all ? [] : rows.slice(0, 3);
    if (top.length) h += `<div class="rkpod">${[1, 0, 2].map(i => { const r = top[i]; /* 2·3위가 없어도 단상은 그대로 두고 비워 둔다 */ if (!r) return `<div class="rkpd p${i + 1} empty" aria-hidden="true"><span class="rkfig"><span class="rkph" style="width:${i ? 64 : 80}px;height:${i ? 64 : 80}px"></span></span><span class="rkblk"><span class="rkrk num">${i + 1}</span><b>&nbsp;</b><small>&nbsp;</small></span></div>`; return `<button class="rkpd p${i + 1}" data-act="profile" data-u="${esc(r.uid)}"><span class="rkfig"><span class="rkph" style="width:${i ? 64 : 80}px;height:${i ? 64 : 80}px">${face(r.uid)}</span></span><span class="rkblk"><span class="rkrk num">${rk[i]}</span><b>${esc(nameOf(r.uid))}</b><small class="num">Lv ${lv(r.xp)}${tie(i) ? " · 공동" : ""}</small></span></button>`; }).join("")}</div>`;
    const rest = rows.slice(top.length); if (rest.length) h += `<section class="card tight rklist">${rest.map((r, k) => row(r, k + top.length)).join("")}</section>`; }
  return h; }
/* 등급: 1위 금+왕관, 2·3위 은·동+메달, 4~10위 초록+리본, 11~100위 회색(아이콘 없음). 주간·랭킹(전체) 같은 규칙 */
function rkChip(k, r){ const t = r === 1 ? "t1" : r === 2 ? "t2" : r === 3 ? "t3" : r <= 10 ? "t10" : "tn", ic = r === 1 ? RK_CROWN : r <= 3 ? RK_MEDAL : r <= 10 ? RK_RIBBON : "";
  return `<button class="rkc ${t}" data-act="rk-go" data-v="${k}">${ic}${k === "week" ? "주간" : "랭킹"} ${fmt(r)}위</button>`; }
/* 대시보드·커뮤니티: 랭킹 화면의 상위 100명 목록(주간·전체)을 한 번씩 받아 같이 쓴다. 두 순위 중 높은 칩 하나만 */
const RK_MAPS = new WeakMap();
function rkTop(tab, uid){ const c = S.rk[tab]; if (!c || !c.rows) return null; let m = RK_MAPS.get(c);
  if (!m){ const lv = x => levelOf(x).L, all = tab === "all", rows = all ? [...c.rows].sort((a, b) => lv(b.xp) - lv(a.xp) || b.score - a.score) : c.rows, key = r => all ? lv(r.xp) + ":" + r.score : r.score; m = new Map(); let prev = null, rk = 0;
    rows.forEach((r, i) => { const k = key(r); if (k !== prev){ rk = i + 1; prev = k; } m.set(r.uid, rk); }); RK_MAPS.set(c, m); }
  const r = m.get(uid); return r && r <= 100 ? r : null; }
function rkBest(uid, tag = "div", ov = false, weekOnly = false){ if (!ranking || TRIAL) return ""; rkLoad("week"); if (!weekOnly) rkLoad("all");
  const w = rkTop("week", uid), a = weekOnly ? 0 : rkTop("all", uid); if (!w && !a) return ""; /* 커뮤니티 글은 주간 칩만, 프로필은 둘 다 */
  return `<${tag} class="pfrk${ov ? " rkov" : ""}">${a ? rkChip("all", a) : ""}${w ? rkChip("week", w) : ""}</${tag}>`; } /* 전체·주간 칩을 둘 다(2026-12-22) */
const RK_CROWN = `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>`;
const RK_MEDAL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2h4l2 6h-4zM17 2h-4l-2 6h4z" fill="currentColor" opacity=".55"/><circle cx="12" cy="15" r="6.5" fill="currentColor"/><circle cx="12" cy="15" r="3.6" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.4"/></svg>`;
const RK_RIBBON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 13.5L6 22l3.2-1.6L11 23l1-8.5zM15.5 13.5L18 22l-3.2-1.6L13 23l-1-8.5z" fill="currentColor" opacity=".6"/><circle cx="12" cy="9" r="7" fill="currentColor"/><circle cx="12" cy="9" r="4" fill="none" stroke="#fff" stroke-opacity=".65" stroke-width="1.5"/></svg>`;
/* 달성 퀘스트: 영역별 하이라이트(인스타 하이라이트처럼). 프로필에는 영역 아이콘 뱃지, 누르면 한 장씩 넘겨 본다.
   내 프로필: 달성한 메인 퀘스트 전부(대표 사진이 있으면 사진), 각 장에서 프로필 공개/비공개.
   다른 사람: 공개한 것만(서버 rank_pub_done, 영역 a가 없으면 '기타'). 사진은 보이지 않는다 */
const HL = {}; /* uid → 영역 키 → 목록(뱃지를 누르면 연다) */
const HL_ORDER = [...AREA_KEYS, "etc"];
const hlLabel = k => k === "etc" ? "기타" : (AREAS.find(a => a[0] === k) || [])[3] || "기타";
const hlIcon = k => k === "etc" ? RANK_SVG : aIcon(k);
function hlGroups(uid, items){ const g = {}; for (const x of items){ const ks = (x.a || []).filter(k => AREA_KEYS.includes(k)); for (const k of ks.length ? ks : ["etc"]) (g[k] || (g[k] = [])).push(x); }
  HL[uid] = g; return HL_ORDER.slice(); } /* 영역 6개 + 기타(영역을 고르지 않은 달성 퀘스트)를 늘 보인다. 달성 없으면 흐리게 */
function hlRow(uid, items){ const ks = hlGroups(uid, items);
  return `<div class="hlz" aria-label="달성 퀘스트">${ks.map(k => { const n = (HL[uid][k] || []).length; return `<button class="hl${n ? "" : " off"}" ${n ? `data-act="hl-open" data-u="${esc(uid)}" data-k="${k}"` : "disabled"} aria-label="${hlLabel(k)} 달성 퀘스트 ${n}개${n ? " 보기" : ""}"><span class="ring"><span class="in">${hlIcon(k)}</span></span><b>${hlLabel(k)} <small class="num">${n}</small></b></button>`; }).join("")}</div>`; }
function pubDoneHtml(uid){ if (!ranking || TRIAL) return "";
  if (uid === S.me){ const done = goalsOf(S.me).filter(p => p.status === "done" && !isCx(p)).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    return hlRow(uid, done.map(p => ({id:p.id, t:p.title, at:p.doneAt || 0, a:p.area || [], mine:true}))); }
  const c = S.pubDone[uid]; if (!c){ S.pubDone[uid] = {loading:true}; ranking.achievements(uid).then(l => { S.pubDone[uid] = {list:l}; if (S.view.name === "profile") render(); }, () => { S.pubDone[uid] = {list:[]}; }); return ""; }
  return hlRow(uid, c.list || []); }
/* 하이라이트 보기: 위 막대가 5초마다 다음 장으로. 화면을 한 번 누르면 멈춤/다시 재생, 옆으로 밀면 앞·다음 장, 아래로 밀면 닫기.
   PC는 양옆 화살표·←→·스페이스·Esc·바깥 누르기. 내 것은 오른쪽 위 ⋯ 메뉴(공개/비공개, 퀘스트 보기) */
const HL_MORE = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>`;
const HL_ARROW = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;
function hlOpen(uid, k){ const l = (HL[uid] || {})[k]; if (!l || !l.length) return; S.hl = {uid, k, i:0, list:l}; document.documentElement.classList.add("hlon"); hlDraw();
  /* 뒤로가기로 닫히게 기록을 하나 쌓는다(팝업과 같은 방식) */ if (typeof history !== "undefined" && history.pushState) try { history.pushState({qhl:1}, ""); } catch(e){} }
function hlClose(fromPop){ if (!S.hl) return; S.hl = null; document.documentElement.classList.remove("hlon"); const v = $("#hlv"); if (v) v.remove();
  /* 버튼·밀기로 닫으면 쌓아 둔 기록도 하나 지운다. 뒤로가기로 닫힌 때(fromPop)와 다른 화면으로 가는 때("keep")는 그대로 */ if (!fromPop && typeof history !== "undefined" && history.state && history.state.qhl){ popSkip = true; history.back(); } }
function hlGo(d){ const h = S.hl; if (!h || h.menu) return; const i = h.i + d;
  /* 2026-12-27: 첫 장·마지막 장에서 더 넘기면 옆 영역 하이라이트로(인스타 하이라이트처럼). 옆에 더 없으면 마지막 장에서는 닫는다 */
  if (i < 0 || i >= h.list.length){ const g = HL[h.uid] || {}, ks = HL_ORDER.filter(k => (g[k] || []).length), at = ks.indexOf(h.k), nk = ks[at + (d > 0 ? 1 : -1)];
    if (nk){ S.hl = {uid:h.uid, k:nk, i:d > 0 ? 0 : g[nk].length - 1, list:g[nk]}; hlDraw(); return; }
    if (i >= h.list.length) hlClose(); return; }
  h.i = i; h.paused = false; hlDraw(); }
function hlPause(){ const h = S.hl, v = $("#hlv"); if (!h || !v) return; if (h.menu){ h.menu = false; hlDraw(); return; } h.paused = !h.paused; v.classList.toggle("paused", h.paused); }
function hlDraw(){ const h = S.hl; if (!h) return; let v = $("#hlv"); if (!v){ v = document.createElement("div"); v.id = "hlv"; v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true"); document.body.appendChild(v); }
  const x = h.list[h.i], p = x.mine ? S.projects[x.id] : null, cv = p && p.cover, src = cv ? (cv.startsWith("data:") ? cv : mediaSrc(cv)) : "";
  if (cv && !src && api && !S.mediaLoading.has(cv)){ S.mediaLoading.add(cv); api.getMedia(cv).then(u => { if (u){ S.media[cv] = u; if (S.hl) hlDraw(); } }).catch(() => {}); }
  const ymd = x.at ? koreaDate(x.at).split("-").map(Number) : null, when = ymd ? `${ymd[0]}년 ${ymd[1]}월 ${ymd[2]}일 달성` : "달성";
  v.setAttribute("aria-label", `${hlLabel(h.k)} 달성 퀘스트`); v.classList.toggle("paused", !!(h.paused || h.menu));
  v.innerHTML = `<div class="hlst${src ? " hasph" : ""}">${src ? `<div class="hlph"${posOk(p.coverPos) ? ` style="${posCss(p.coverPos)}"` : ""}><img src="${esc(src)}" alt=""></div>` : ""}
    <div class="hlbars">${h.list.map((_, j) => `<i class="${j < h.i ? "past" : j === h.i ? "now" : ""}"><b></b></i>`).join("")}</div>
    <div class="hlhd"><span class="a">${hlIcon(h.k)}</span>${hlLabel(h.k)} <small class="num">${h.i + 1}/${h.list.length}</small><span class="hlpz" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg></span>${p ? `<button class="x" data-act="hl-menu" aria-label="메뉴" aria-expanded="${!!h.menu}">${HL_MORE}</button>` : ""}</div>
    <div class="hlbd${src ? " bot" : ""}">${src ? "" : `<span class="tr">${RANK_SVG}</span>`}<h3>${esc(x.t)}</h3><p>${when}</p>${p && !p.pub ? `<span class="hlpriv" title="나만 볼 수 있어요"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>비공개 · 나만 볼 수 있어요</span>` : ""}</div>
    ${p && h.menu ? `<div class="hlmenu" role="menu"><div class="hlmrow"><b>프로필에 공개</b>${sw("pub-done", !!p.pub, `data-id="${esc(p.id)}" aria-label="프로필에 공개"`)}</div>
      <button data-act="hl-view" role="menuitem">퀘스트 보기</button></div>` : ""}</div>
    <button class="hlnav l" data-act="hl-go" data-v="-1" aria-label="이전"${h.i ? "" : " disabled"}>${HL_ARROW}</button><button class="hlnav r" data-act="hl-go" data-v="1" aria-label="다음">${HL_ARROW}</button>`;
  const bar = v.querySelector(".hlbars .now b"); if (bar) bar.addEventListener("animationend", () => { if (S.hl === h) hlGo(1); }, {once:true}); }
document.addEventListener("keydown", e => { if (!S.hl) return; if (e.key === " " && !(e.target.closest && e.target.closest("button"))){ e.preventDefault(); hlPause(); } else if (e.key === "Escape"){ e.preventDefault(); hlClose(); } else if (e.key === "ArrowRight"){ e.preventDefault(); hlGo(1); } else if (e.key === "ArrowLeft"){ e.preventDefault(); hlGo(-1); } });
let hlSx = null; /* 밀기: 손가락을 뗀 곳까지 가로로 50px 넘게 움직이면 앞·다음 장 */
/* 2026-12-27 고침: 폰에서 손가락으로 밀면 click이 생기지 않아 넘어가지 않았다. 손가락을 뗄 때(pointerup) 밀기를 판단한다 */
let hlSwiped = 0;
document.addEventListener("pointerdown", e => { hlSx = S.hl && e.target.closest && e.target.closest(".hlst") && !e.target.closest("[data-act],.hlmenu") ? {x:e.clientX, y:e.clientY} : null; });
document.addEventListener("pointerup", e => { if (!S.hl || !hlSx) return; const dx = e.clientX - hlSx.x, dy = e.clientY - hlSx.y; hlSx = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)){ hlSwiped = Date.now(); hlGo(dx < 0 ? 1 : -1); }
  else if (dy > 80 && dy > Math.abs(dx)){ hlSwiped = Date.now(); hlClose(); } /* 아래로 밀면 닫기 */ });
document.addEventListener("pointercancel", () => { hlSx = null; });
document.addEventListener("click", e => { const v = e.target.closest && e.target.closest("#hlv"); if (!v || e.target.closest("[data-act]")) return; if (Date.now() - hlSwiped < 400) return; /* 방금 밀어서 넘겼으면 누르기로 치지 않는다 */
  const st = v.querySelector(".hlst"); if (!st || !st.contains(e.target)){ hlClose(); return; } /* 바깥(PC 어두운 곳)을 누르면 닫기 */
  hlPause(); });
function viewNotes(){
  if (!hasProfile()) return viewToday();
  const DR = noteDrawers(S), all = mineOf("note").sort((a,b) => (b.updatedAt||b.createdAt||0) - (a.updatedAt||a.createdAt||0)), cat = S.ntCat === "journal" || DR.some(d => d.k === S.ntCat) ? S.ntCat : "all", q = (S.ntQ || "").trim().toLowerCase();
  const jAll = mineOf("diary").filter(d => d.date && isOwnPrivateEntry(d, S.me)).sort((a,b) => b.date.localeCompare(a.date)), jList = q ? jAll.filter(d => ((d.text || "") + " " + (d.emo || "")).toLowerCase().includes(q)) : jAll;
  const inCat = all.filter(n => cat === "all" || (ntN(n).cat === cat && !n.unsorted));
  const list = q ? inCat.filter(n => (ntText(n) + " " + (n.projectId && S.projects[n.projectId] ? S.projects[n.projectId].title : "") + " " + (noteDrawer(S, ntN(n).cat) || {}).l).toLowerCase().includes(q)) : inCat;
  const grid = cat === "all" && !q ? list.filter(n => !n.unsorted) : list; /* 전체 보기에서 분류 안 된 자료는 위 '분류'에 */
  const jHidden = ((S.mine.drawers || {}).hidden || []).includes("journal"), jInAll = cat === "all" && !jHidden ? jList : [];
  const emptyQ = () => { const nm = cat === "all" ? "자료" : cat === "journal" ? "저널" : noteDrawer(S, cat).l; return `<section class="card empty"><strong>‘${esc(S.ntQ || "")}’와 맞는 ${esc(nm)}이 없어요</strong>${cat !== "all" ? `<button class="btn sec" style="margin-top:12px" data-act="nt-cat" data-v="all">전체에서 찾기</button>` : "다른 단어로 찾아보세요."}</section>`; };
  const chip = (k, l, n) => `<button class="chip" data-act="nt-cat" data-v="${k}" aria-pressed="${cat === k}">${l}${n ? ` <span class="num">${n}</span>` : ""}</button>`;
  return `<div class="nttools"><label class="ntsrch"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg><input type="search" id="nt-q" placeholder="${cat === "journal" ? "저널 검색" : cat === "all" ? "자료 검색" : esc(noteDrawer(S, cat).l) + " 검색"}" value="${esc(S.ntQ || "")}" aria-label="자료 검색"></label>${ntViewSeg(cat)}<button class="btn ntadd" data-act="nt-new" aria-label="자료 추가"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>자료 추가</span></button></div>
    <div class="chips ntcats" role="group" aria-label="서랍" data-swipe>${chip("all", "전체", all.length + (jHidden ? 0 : jAll.length))}${DR.filter(d => !d.hidden || d.k === cat).map(d => chip(d.k, `${nic(d.ic)}${esc(d.l)}`, all.filter(n => ntN(n).cat === d.k && !n.unsorted).length)).join("")}${jHidden && cat !== "journal" ? "" : chip("journal", `${nic("journal")}저널`, jAll.length)}<button class="chip ntmng" data-act="dr-manage">+ 서랍</button></div>
    ${cat === "journal" ? (ntViewOf("journal") === "month" ? jMonthView(jAll) : jList.length ? `<div class="ntgrid">${jList.map(jCard).join("")}</div>` : `${q ? emptyQ() : `<section class="card empty"><strong>저널 서랍이 비어 있어요</strong>아직 저널이 없어요.</section>`}`) : ""}
    ${cat === "all" && !q ? ntInbox(all) : ""}
    ${cat === "all" && (grid.length || jInAll.length) ? ntAllMerged(grid, jInAll, ntViewOf("all")) : cat === "journal" ? "" : grid.length ? (v => v === "list" ? ntListRows(grid) : v === "table" ? ntTable(grid, cat) : v === "board" ? ntBoard(grid, cat) : v === "group" ? ntGroups(grid) : `<div class="ntgrid">${grid.map(ntCard).join("")}</div>`)(ntViewOf(cat)) : cat === "all" && !q && list.length ? "" : q ? (jInAll.length ? "" : emptyQ()) : jInAll.length ? "" : `<section class="card empty"><strong>${cat !== "all" ? `${esc(noteDrawer(S, cat).l)} 서랍이 비어 있어요` : "자료실이 비어 있어요"}</strong>아직 자료가 없어요.</section>`}`;
}
/* 자료 작성 화면: 큰 제목 → 서랍별 속성 몇 줄 → 글 상자(요약·이유 등) → 자유 본문. 종류는 위 알약에서 언제든 바꾼다 */
const NT_URL_RE = /(https?:\/\/|www\.)\S+|\b[\w-]+\.(com|net|org|io|co|kr|me|tv|be|ly)(\/\S*)?/i;
const ntMediaOf = u => { const h = (() => { try { return new URL(ntUrl(u)).hostname.replace(/^www\.|^m\./, ""); } catch { return ""; } })(); if (!h) return null;
  return /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tv\.naver\.com|chzzk\.naver\.com|twitch\.tv|tiktok\.com)$/.test(h) ? "영상" : /(^|\.)(instagram\.com|threads\.net|x\.com|twitter\.com|facebook\.com)$/.test(h) ? "SNS" : "글"; };
const ntIsProp = x => x.k !== "title" && !x.task && x.t !== "area";
const ntFreeBody = C => !C.f.some(x => x.k === "body");
/* ⋯ 버튼 바로 아래 작은 메뉴: 삭제만 */
const delDrop = (act, id, armKey, top = "") => `<div class="ntdd" role="menu">${top}${act ? `<button data-act="${act}" data-id="${esc(id || "")}" role="menuitem">${nic("trash")}${S.armed === armKey ? "한 번 더 누르면 삭제" : "삭제"}</button>` : ""}</div>`;
/* 작성 화면 본문 글자 크기(이 기기에서 모든 자료·저널에 같이 적용) */
S.edFs = (() => { try { const v = LS.get("edFs", "m"); return ["s","m","l"].includes(v) ? v : "m"; } catch { return "m"; } })();
/* 작성 화면 정보 칸(종류·별점·퀘스트·영역·컨디션 등) 숨기기: 이 기기에서 모든 자료·저널에 같이 */
S.propsHide = (() => { try { return !!LS.get("propsHide", 0); } catch { return false; } })();
/* 새로 쓰는 자료·저널은 정보 칸을 늘 펼친 채 시작한다(접어도 그 화면에서만). 저장된 걸 열 때만 기기 설정을 따른다 */
const propsWrap = (props, isNew) => { const c0 = S.compose || {}; c0._pnew = !!isNew; const hide = isNew ? !!c0._phide : S.propsHide; const ic = up => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}"/></svg>`;
  /* 구분선 가운데 작은 아이콘 버튼으로 접고 편다 */
  const bar = `<div class="ntpdiv"><button class="ntpropt" data-act="nt-props" aria-expanded="${!hide}" aria-label="${hide ? "정보 보기" : "정보 숨기기"}" title="${hide ? "정보 보기" : "정보 숨기기"}">${ic(!hide)}</button></div>`;
  return hide ? bar : `<div class="ntprops nodiv">${props}</div>${bar}`; };
const edFsCls = () => S.edFs !== "m" ? " fs-" + S.edFs : "";
const edFsRow = () => `<div class="ntfs"><span>글자 크기</span><div class="ntfsb" role="group" aria-label="글자 크기">${[["s","작게"],["m","중간"],["l","크게"]].map(([k, l]) => `<button data-act="ed-fs" data-v="${k}" aria-pressed="${S.edFs === k}">${l}</button>`).join("")}</div></div>`;
/* 오늘 저널 열기(이미 쓴 날이면 수정). text가 있고 저널이 비었으면 이어 붙인다 */
function openDiaryToday(text){ const d = S.mine["d-"+today()]; S.planner = {cond:d ? d.cond : 70, emo:d ? d.emo : null, share:d ? !!diaryPost(d.id) : false, date:today(), edit:!!d, ro:false};
  const t0 = d ? d.text || "" : S.drafts["pl-text"] || ""; S.drafts["pl-text"] = text && !t0.trim() ? text : t0; if (LP && LP.sheet) LP = null; openSheet({type:"diary"}); }
/* 템플릿 편집 화면: 이름 + 본문 블록. 자료를 쓸 때 템플릿 선택에서 불러온다 */
function tplEdSheet(c){ const C = noteDrawer(S, c.dk);
  if (!LP || LP.c !== c) LP = {sheet:true, c, id:"tp", blocks:(c.blocks0 || []).length ? c.blocks0.map(x => ({...bkNorm(x)})) : textBlocks("")};
  LP.ph = "템플릿에 넣을 틀을 적어요 · '/'로 블록 선택";
  return sheetWrap(`${nic(C.ic)}${esc(C.l)} 템플릿`, "", `<textarea class="nttitle" id="tp-l" data-grow rows="1" maxlength="30" placeholder="템플릿 이름">${D("tp-l")}</textarea>
    <div class="nfedw"><div class="nted nfed${edFsCls()}" id="nfed" contenteditable="true" data-act="ln-tail">${bkHtml(LP.blocks, false, LP.ph)}</div><div class="bkmenu" id="nfbkmenu" hidden></div></div>${BK_SELBAR("nfbksel")}
    <p class="tphint">제목·목록·체크리스트·토글처럼 자주 쓰는 틀을 만들어 두면, 자료를 쓸 때 템플릿 선택에서 바로 불러와요.</p>
    ${c.id ? `<button class="link danger ntdel" data-act="tp-del">${S.armed === "tp" + c.id ? "한 번 더 누르면 삭제돼요" : "템플릿 삭제"}</button>` : ""}`, `<span class="pgright"><button class="pgsave" data-act="tp-save">저장</button></span>`); }
function noteSheet(c){
  const n = c.id && S.mine[c.id], C = noteDrawer(S, c.cat), gs = Object.values(S.projects).filter(p => !isCx(p) && p.owner === S.me && p.status !== "done");
  /* 켜고 끌 수 있는 건 위쪽 정보 칸(속성)뿐. 아래 글 상자(요약·이유·목표 등)는 항상 보인다 */
  const hid = [], whenOk = x => !x.when || Object.entries(x.when).every(([k, vs]) => vs.includes((c.vals || {})[k])), shown = x => (!ntIsProp(x) || !hid.includes(x.k)) && whenOk(x);
  const vals = c.vals || {}, tF = C.f.find(x => x.k === "title");
  const xb = x => true ? "" : `<button class="ntx" data-act="nt-hide" data-f="${x.k}" aria-label="${esc(x.l)} 칸 지우기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button>`;
  const isProp = x => x.k !== "title" && !x.task && x.t !== "area" && !x.bottom;
  /* 학습 '강사·저자'는 종류에 따라 짧은 이름으로(강의 강사 · 영상 채널 · 책·기타 저자): 모든 서랍의 제목 칸 폭을 3글자로 맞춘다 */
  const AU = {"강의":["강사","예: 김OO"], "영상":["채널","예: 유튜브 채널 이름"]};
  const prop = x0 => { const x = x0.k === "author" ? {...x0, ...(t => ({l:t[0], p:t[1]}))(AU[(c.vals || {}).type] || ["저자","예: 제임스 클리어"])} : x0; const off = hid.includes(x.k); if (!whenOk(x) || (off && !c.tedit)) return ""; const id = "nf-" + x.k, v = vals[x.k], tg = c.tedit ? sw("nt-tog", !off, `data-f="${x.k}" aria-label="${esc(x.l)}"`) : "";
    if (off) return `<span class="ntpl off">${esc(x.l)}</span><div class="ntpv off"><span class="ntoff">꺼짐</span>${tg}</div>`;
    let ctl;
    if (x.t === "choice" && x.bottom) ctl = `<div class="ntpch">${x.o.map(o => `<button class="ntpc" data-act="nt-val" data-f="${x.k}" data-v="${o}" aria-pressed="${v === o}">${o}</button>`).join("")}</div>`; /* 학습 상태는 칩 그대로 */
    else if (x.t === "choice") ctl = c.pk === x.k /* 저널 감정처럼: 버튼 하나 → 누르면 그 자리에 칩이 펼쳐지고, 고르면 다시 접힌다 */
      ? `<div class="ntpch jemo open" role="group" aria-label="${esc(x.l)}">${x.o.map(o => `<button class="ntpc" data-act="nt-val" data-f="${x.k}" data-v="${esc(o)}" aria-pressed="${v === o}">${esc(o)}</button>`).join("")}</div>`
      : `<div class="ntpch jemo"><button class="ntpc ${v ? "on" : ""}" data-act="nt-pk" data-v="${x.k}" aria-expanded="false" aria-label="${esc(x.l)} 고르기">${v ? esc(v) : "선택"}</button></div>`;
    else if (x.t === "stars") ctl = `<div class="ntrate sm">${[1,2,3,4,5].map(i => `<button data-act="nt-val" data-f="${x.k}" data-v="${i}" aria-label="${i}점" aria-pressed="${(v||0) >= i}">${nic("star")}</button>`).join("")}</div>`;
    else ctl = `<input class="ntpin" type="${x.t === "url" ? "url" : x.t === "date" ? "date" : "text"}" id="${id}" maxlength="${x.t === "url" ? 500 : 200}" placeholder="${esc(x.t === "url" ? "링크 붙여 넣기" : (x.p || "").replace(/^예:\s*/, "") || "적기")}" value="${D(id)}">`;
    return `<span class="ntpl${x.t === "choice" && !x.bottom && c.pk === x.k ? " jtop" : ""}">${esc(x.l)}</span><div class="ntpv">${ctl}${tg}</div>`; };
  const block = x => { if (!shown(x)) return ""; const id = "nf-" + x.k;
    if (x.task){ const mk = c.drop === "mk"; /* 실행할 일: 작은 한 줄. '퀘스트로' 누르면 아래로 미션·일일·메인 중 고르는 목록 */
      return `<div class="ntbox task ntmk"><div class="nttask"><span class="ntbl">${esc(x.l)}${xb(x)}</span><input type="text" id="${id}" maxlength="200" placeholder="${esc(x.p || "")}" value="${D(id)}"><button class="ntmkb" data-act="nt-drop" data-v="mk" aria-expanded="${mk}">실행${chev(!mk)}</button></div>
        ${mk ? `<div class="ntmkl"><p class="ntmkq">어떤 퀘스트로 만들까요?</p>${[["task","미션","한 번 하면 끝나는 일"],["daily","일일 퀘스트","꾸준히 반복하는 일"],["big","메인 퀘스트","몇 주 이상 걸리는 큰 목표"]].map(([k, l, d]) => `<button data-act="nt-mk" data-f="${x.k}" data-v="${k}"><b>${l}</b><small>${d}</small></button>`).join("")}</div>` : ""}</div>`; }
    const box = x.k === "summary";
    return `<div class="${box ? "ntbox sum" : "ntblk"}"><span class="ntbl">${esc(x.l)}${xb(x)}</span><textarea id="${id}" data-grow rows="${box ? 3 : 2}" maxlength="10000" placeholder="${esc(x.p || "")}">${D(id)}</textarea></div>`; };
  const pj = c.projectId && S.projects[c.projectId];
  /* 퀘스트·영역: 누르면 그 자리 아래로 목록이 펼쳐지고, 고르면 접힌다(팝업 없음) */
  const chev = up => `<svg class="ntdc" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}"/></svg>`;
  const qOpen = c.drop === "q";
  /* 메인 퀘스트만 먼저. 스테이지가 있는 메인은 누르면 그 아래로 '메인 퀘스트에 연결' + 스테이지가 펼쳐진다 */
  const qList = qOpen ? questPop({title:"메인 퀘스트 연결", cur:c.projectId, onlyMain:true, center:true, sub:c.qexp, set:"nt-qset", subAct:"nt-qexp", close:"nt-qclose"}) : "";
  const qRow = gs.length || pj ? `<span class="ntpl">퀘스트</span><div class="ntpq">${pj ? `<button class="ntpc on" data-act="nt-drop" data-v="q" aria-expanded="${qOpen}">${esc(pj.title)}${chev(qOpen)}</button>` : `<button class="ntpc add" data-act="nt-drop" data-v="q" aria-expanded="${qOpen}">+ 연결${chev(qOpen)}</button>`}</div>${qList}` : "";
  /* 영역: 칩으로 바로 고르기. 고른 칩을 다시 누르면 해제 */
  /* 영역: 아이콘 한 줄, 누르면 바로 켜고 끈다(최대 2개) */
  const aOn = ntAreas(c.area);
  const aRow = !C.pt ? "" : c.pk === "area"
    ? `<span class="ntpl jtop">영역</span><div class="ntpch jemo open" role="group" aria-label="영역">${AREAS.map(([k,,,l]) => `<button class="ntpc" data-act="nt-aset" data-v="${k}" aria-pressed="${aOn.includes(k)}">${esc(l)}</button>`).join("")}</div>`
    : `<span class="ntpl">영역</span><div class="ntpch jemo"><button class="ntpc ${aOn.length ? "on" : ""}" data-act="nt-pk" data-v="area" aria-expanded="false" aria-label="영역 고르기">${aOn.length ? aOn.map(k => esc((AREAS.find(a => a[0] === k) || [])[3] || k)).join(" · ") : "선택"}</button></div>`;
  const fRow = C.k === "ref" ? `<span class="ntpl">파일</span><div class="flist sm">${account && (c.files || []).length ? `<small class="fnote">첨부 파일은 이 기기에만 저장돼요. 다른 기기에서는 보이지 않아요.</small>` : ""}${(c.files || []).map(f => fChip(f, true)).join("")}${(c.files || []).length < F_MAX ? `<button class="ntpc add" data-act="nf-pick">+ 첨부</button>` : ""}</div>` : "";
  const bot = C.f.filter(x => x.bottom).map(prop).join("");
  const props = C.f.filter(isProp).map(prop).join("") + fRow + qRow + aRow + bot; /* 학습 상태는 영역 아래 */
  const DR = noteDrawers(S).filter(d => !d.hidden || d.k === c.cat);
  const kinds = c.kpick ? `<div class="ntkpick" role="group" aria-label="종류">${DR.map(K => `<button class="ntkp" data-act="nt-kind" data-v="${K.k}" aria-pressed="${!c.unsorted && c.cat === K.k}">${nic(K.ic)}<b>${esc(K.l)}</b></button>`).join("")}${n ? "" : `<button class="ntkp" data-act="nt-kind" data-v="journal" aria-pressed="false">${nic("journal")}<b>저널</b></button>`}</div>` : ""; /* 새 자료에서는 저널도 고를 수 있다 */
  const hasUrl = C.k === "memo" && DR.some(d => d.k === "ref") && NT_URL_RE.test(D("nf-title") + " " + D("nf-body"));
  const pill = n && !c.unsorted ? `<button class="ntkind ${C.k} fixed" disabled>${nic(C.ic)}${esc(C.l)}</button>` : `<button class="ntkind ${c.unsorted ? "uns" : C.k}" data-act="nt-kpick" aria-expanded="${!!c.kpick}">${c.unsorted ? `${nic("inbox")}서랍 고르기` : `${nic(C.ic)}${esc(C.l)}`}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`;
  /* ⋯ 메뉴 → 수정: 이 자료의 칸(핵심 요약·링크·종류 등)을 빼거나 다시 넣는다 */
  const menu = c.menu ? delDrop(n ? "nt-del" : "nt-discard", n ? n.id : "", n ? "nd" + n.id : "", edFsRow()) : "";
  /* ⋯ → 수정: 이 자료에서 쓸 칸을 스위치로 켜고 끈다 */
  /* 아래 글 상자(왜 좋은가요?·핵심 요약·다음 행동·학습 목표…)는 서랍 템플릿: 내용이 없으면 '템플릿' 버튼만 두고, 누르면 나온다.
     빈 상자에서 백스페이스를 누르면 그 상자가 지워진다 */
  /* 서랍 템플릿: 고른 템플릿의 칸 + 다른 템플릿에서 이미 적어 둔 칸(템플릿을 바꿔도 남는다) */
  const tpls = noteTpls(C), tId = c.tpl || (n && n.tpl) || "none", tpl = tpls && tId !== "none" ? noteTpl(C, tId) : null, tF0 = tpl ? tpl.f : (C.k === "idea" ? noteTplFields(C).filter(x => x.k === "next") : []); /* 새 자료는 빈 내용으로 시작, 템플릿은 골랐을 때만. 아이디어의 '다음 행동'은 늘 보인다(완성 조건) */
  const BF = [...C.f.filter(x => x.k !== "title" && !isProp(x) && x.k !== "body" && !x.bottom), ...tF0, ...noteTplFields(C).filter(x => !tF0.some(y => y.k === x.k) && String(S.drafts["nf-" + x.k] || "").trim())].filter(whenOk);
  c._bf = BF.map(x => x.k);
  if (!c.blocks){ const filled = BF.filter(x => (D("nf-" + x.k) || "").trim()).map(x => x.k); c.blocks = n && !c.tplTouched && (filled.length || D("nf-body").trim()) ? filled : BF.map(x => x.k); } /* 템플릿은 기본으로 보인다 */
  const uts = userTpls(S, C.k), tplOK = !!tpls || C.f.some(x => x.k === "body") || ntFreeBody(C);
  const tplBtn = tplOK ? `<button class="nttplbtn" data-act="nt-tplpick" aria-haspopup="dialog">${nic("layout")}<span>${tpl ? `템플릿 · <b>${esc(tpl.l)}</b>` : "템플릿 선택"}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>` : "";
  const utRow = t => `<div class="ntqi ntqu"><button class="ntqum" data-act="nt-tplset" data-v="${esc(t.id)}"><span><b>${esc(t.l)}</b><small>${esc(t.blocks.map(bkText).filter(x => x.trim()).slice(0, 3).join(" · ") || "빈 템플릿")}</small></span></button><button class="iconbtn ntqued" data-act="nt-tpledit" data-v="${esc(t.id)}" aria-label="${esc(t.l)} 템플릿 수정"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></button></div>`;
  const tplPop = tplOK && c.tplOpen ? `<div class="ntqpop" data-act="nt-tplclose"><div class="ntqpop-in" data-act="dpstay" role="dialog" aria-label="템플릿 선택"><div class="ntqpop-h"><b>${esc(C.l)} 템플릿</b><button class="iconbtn" data-act="nt-tplclose" aria-label="닫기">${I.close}</button></div><div class="ntql"><button class="ntqnew" data-act="nt-tplnew">+ 새 템플릿 만들기</button>${(R => R({id:"none", l:"템플릿 없이", f:[]}) + (uts.length ? `<p class="ntqsec">내 템플릿</p>${uts.map(utRow).join("")}` : "") + ((tpls || []).some(t => t.f.length && !t.hidden) ? `<p class="ntqsec">추천 템플릿</p>${(tpls || []).filter(t => t.f.length && !t.hidden).map(R).join("")}` : ""))(t => `<button class="ntqi ${t.id === tId ? "on" : ""}" data-act="nt-tplset" data-v="${t.id}"><span><b>${esc(t.l)}</b><small>${t.f.length ? esc(t.f.map(x => x.l).join(" · ")) : "빈 내용으로 자유롭게"}</small></span></button>`)}</div></div></div>` : "";
  const vis = BF.filter(x => c.blocks.includes(x.k));
  const tplHtml = vis.filter(x => !x.task).map(block).join("") + (vis.length < BF.length ? `<button class="nttpl" data-act="nt-tpl">${nic(C.ic)}${esc(tpl ? tpl.l : C.l)} 템플릿</button>` : "") + tplPop; /* 하나라도 지우면 되살리는 버튼 */
  const tbar = c.tedit ? `<div class="nttbar2"><button class="ntpc on" data-act="nt-tedit">완료</button></div>` : "";
  /* 본문: 학습 노트와 같은 블록 편집기('/' 메뉴, '# ' '- ' '> ' 단축 입력). 저장은 화면을 닫을 때 */
  const bodyOn = C.f.some(x => x.k === "body") || ntFreeBody(C);
  if (bodyOn && (!LP || !LP.sheet || LP.c !== c)){ if (LP && !LP.sheet) bkSave(true); const t0 = D("nf-body"), bb = n && Array.isArray(n.bodyBlocks) ? n.bodyBlocks.map(bkNorm) : null;
    const nz = v => String(v || "").replace(/\s+/g, " ").trim(); LP = {sheet:true, c, id:"nf", blocks:c._blocks || (bb && bb.length && nz(bkPlain(bb)) === nz(t0) ? bb : textBlocks(t0))}; delete c._blocks; }
  if (bodyOn) LP.ph = `${c.unsorted ? "떠오르는 대로 적어요" : C.k === "memo" ? "자유롭게 적어요" : "자유롭게 이어서 적어요"} · '/'로 블록 선택`;
  if (c.pickFirst) return sheetWrap(pill, "", `<p class="ntpickq">어떤 서랍에 담을까요?</p>${kinds}`, ""); /* 자료 추가: 서랍부터 고른다 */
  return sheetWrap(pill, "", `${kinds}${tbar}
    ${tF ? `<textarea class="nttitle" id="nf-title" data-grow rows="1" maxlength="200" placeholder="${C.k === "idea" ? "떠오른 아이디어를 한 줄로" : C.k === "memo" ? "제목" : "제목"}">${D("nf-title")}</textarea>` : ""}
    ${props ? propsWrap(props, !n) : ""}
    ${tplBtn}${tplHtml}
    ${bodyOn ? `<div class="nfedw${vis.some(x => x.task) ? " short" : ""}"><div class="nted nfed${edFsCls()}" id="nfed" contenteditable="true" data-act="ln-tail">${bkHtml(LP.blocks, false, LP.ph)}</div><div class="bkmenu" id="nfbkmenu" hidden></div></div>${BK_SELBAR("nfbksel")}` : ""}
    ${(t => t ? `<div class="ntmkdock">${t}</div>` : "")(vis.filter(x => x.task).map(block).join(""))}
    ${n && C.k === "learn" && Array.isArray(n.blocks) && n.blocks.some(b => bkText(b).trim()) ? `<button class="ntlnote" data-act="ln-open" data-id="${n.id}">${nic("book")}<span><b>학습 노트</b><small>정리한 노트 ${n.blocks.filter(b => bkText(b).trim()).length}줄 · 열기</small></span><svg class="ntra" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>` : ""}
    <div class="ntsug" ${hasUrl ? "" : "hidden"}><span>${nic("link")}링크가 있어요</span><button class="ntpc on" data-act="nt-kind" data-v="ref">참고자료로 정리</button></div>
`, `<span class="ntmw"><button class="ntmenubtn" data-act="nt-emenu" aria-label="메뉴" aria-expanded="${!!c.menu}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg></button>${menu}</span>`);
}
/* 아이디어를 실제로 실행(미션·일일·메인 퀘스트로 만들기)하면 완성 */
function markNoteSent(id){ const nt = id && S.mine[id]; if (nt && nt.kind === "note" && !nt.sent) api.putMine(id, {...nt, sent:true, updatedAt:Date.now()}).then(r => { schedule(); if (r && r.xp > 0) toast("자료 완성!"); }, () => {}); }
function ntSendSheet(c){
  const daily = /매일|매주|아침마다|저녁마다|날마다|주\s*\d+\s*회|하루\s*\d+|꾸준히|습관/.test(c.name);
  const opt = (k, t, d, rec) => `<button class="ntsendo ${rec ? "rec" : ""}" data-act="nt-send" data-v="${k}"><b>${t}${rec ? `<span class="ntrec">추천</span>` : ""}</b><small>${d}</small></button>`;
  return sheetWrap("어디로 보낼까요?", "", `<p class="bdtext">${esc(c.name)}</p><div class="ntsend">${opt("task", "미션", "한 번 하면 끝나는 일 · 날짜와 시간을 정해요", !daily)}${opt("daily", "일일", "반복해서 할 습관 · 연속 기록이 쌓여요", daily)}</div>`);
}
const ntKeys = () => [...new Set(["nf-body", ...noteDrawers(S).flatMap(C => [...C.f, ...noteTplFields(C)].filter(x => !["choice","stars"].includes(x.t)).map(x => "nf-" + x.k))])];
/* collects the open note sheet; resolves to the saved note id or null */
function saveNote(c, after, quiet, opt = {}){
  const live = LP && LP.sheet && LP.c === c && $("#nfed"); if (live){ bkSync(); S.drafts["nf-body"] = bkPlain(LP.blocks); }
  const C = noteDrawer(S, c.cat), old = c.id && S.mine[c.id], prev = old && ntN(old).cat === C.k ? {...ntN(old).f} : {}, f = prev;
  const hid = []; /* 칸 끄기 기능은 없앴다: 예전에 꺼 둔 칸도 다시 모두 보인다 */
  [...C.f, ...noteTplFields(C).filter(x => !C.f.some(y => y.k === x.k))].forEach(x => { if (hid.includes(x.k)){ delete f[x.k]; return; } if (x.when && !Object.entries(x.when).every(([k, vs]) => vs.includes((c.vals || {})[k]))){ delete f[x.k]; return; } const v = ["choice","stars"].includes(x.t) ? (c.vals || {})[x.k] : pv("nf-" + x.k).trim(); if (v) f[x.k] = x.t === "url" ? ntUrl(v) : v; else delete f[x.k]; });
  if (ntFreeBody(C)){ const v = pv("nf-body").trim(); if (v) f.body = v; else delete f.body; }
  if (C.k === "ref" && f.url && !(c.vals || {}).media){ const m = ntMediaOf(f.url); if (m) f.media = m; }
  const files = C.k === "ref" ? (c.files || []) : (old && old.files) || [];
  if (!Object.keys(f).some(k => !["media","status","rating","date","type"].includes(k)) && !files.length){ if (quiet) return false; toast(C.k === "learn" ? "제목을 적어 주세요" : "내용을 하나 이상 적어 주세요"); return; }
  const key = old ? c.id : "nt"+uid8(), now = Date.now(), was = old && noteComplete(S, old);
  /* 본문 블록(제목·목록·토글 등). 글자만 있는 본문이면 블록은 따로 두지 않는다 */
  const bb = live ? (f.body && LP.blocks.some(b => b.t !== "p" || b.ind || /</.test(b.h || "")) ? bkStore(LP.blocks) : undefined) : old && old.bodyBlocks;
  /* 바뀐 게 없으면 저장하지 않는다(뒤로 가기 자동 저장 때 순서가 바뀌지 않게) */
  if (old && ntN(old).cat === C.k && JSON.stringify(ntN(old).f) === JSON.stringify(f) && JSON.stringify(old.files || []) === JSON.stringify(files) && JSON.stringify(ntAreas(old.area)) === JSON.stringify(ntAreas(c.area)) && (old.projectId || null) === (c.projectId && S.projects[c.projectId] ? c.projectId : null) && JSON.stringify(old.hideF || []) === JSON.stringify(hid) && !!old.unsorted === !!c.unsorted && JSON.stringify(old.bodyBlocks || null) === JSON.stringify(bb || null) && (!c.tpl || c.tpl === old.tpl)){ after(key, null, false); return true; }
  return run(() => api.putMine(key, {...(old || {}), kind:"note", cat:C.k, unsorted:c.unsorted ? true : undefined, needSend:(old && old.needSend) || (C.k === "idea" && !was) ? true : undefined, f, bodyBlocks:bb, tpl:noteTpls(C) ? ((c.tpl || (old && old.tpl)) && (c.tpl || old.tpl) !== "none" ? (c.tpl || old.tpl) : undefined) : undefined, files, hideF:hid.length ? hid : undefined, area:ntAreas(c.area).length ? ntAreas(c.area) : null, projectId:c.projectId && S.projects[c.projectId] ? c.projectId : null, createdAt:old ? old.createdAt : now, updatedAt:now}), r => { if (!opt.keep) ntKeys().forEach(k => delete S.drafts[k]); (c.rmFiles || []).forEach(FDB.del); c.newFiles = []; c.rmFiles = []; after(key, r, !was && noteComplete(S, S.mine[key])); });
}
/* 자료 자동 저장(2026-12-01): 쓰다가 1초 멈추면 저장하고, 창을 닫거나 새로고침·다른 앱으로 갈 때도 바로 저장한다.
   새 자료는 첫 저장 때 받은 키를 기억해 다음 저장부터 같은 자료를 고친다. 저장 뒤에도 입력 중인 칸은 그대로 둔다 */
let ntAT = 0;
function ntAutoNow(){ clearTimeout(ntAT); ntAT = 0; const c = S.compose; if (!c || c.type !== "note" || c.noSave || c.saving || !S.canWrite) return;
  if (S.busy){ ntAuto(); return; } preserveSheetDrafts();
  saveNote(c, (key, r, fresh) => { if (!c.id) c.id = key; if (r && fresh && r.xp > 0) toast("자료 완성!"); }, true, {keep:true}); }
function ntAuto(){ clearTimeout(ntAT); ntAT = setTimeout(ntAutoNow, 1000); }
document.addEventListener("input", e => { const c = S.compose; if (c && c.type === "note" && e.target && e.target.closest && e.target.closest("#overlay")) ntAuto(); });
addEventListener("beforeunload", ntAutoNow);
addEventListener("pagehide", ntAutoNow);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") ntAutoNow(); });
/* drawer manager + editor */
function drawerSheet(c){
  const DR = noteDrawers(S);
  if (c.edit != null){ const sel = c.fields || [];
    return sheetWrap(c.edit ? "서랍 수정" : "새 서랍", "", `
      <div class="field"><input type="text" id="dr-l" maxlength="12" placeholder="서랍 이름 · 예: 운동 기록" value="${D("dr-l")}" aria-label="서랍 이름"></div>
      <div class="field"><span class="lab">아이콘</span><div class="dricons">${DR_ICONS.map(k => `<button data-act="dr-icon" data-v="${k}" aria-pressed="${(c.ic || "folder") === k}" aria-label="${k}">${nic(k)}</button>`).join("")}</div></div>
      <div class="field"><span class="lab">입력 칸 </span><div class="chips">${NOTE_POOL.map(x => { const i = sel.indexOf(x.k); return `<button class="chip" data-act="dr-field" data-v="${x.k}" aria-pressed="${i >= 0}">${i >= 0 ? `<b class="num">${i+1}</b> ` : ""}${x.l}</button>`; }).join("")}</div></div>
      <div class="field"><span class="lab">기본 영역</span><div class="chips">${AREAS.map(([k,,,l]) => `<button class="chip achip" data-act="dr-area" data-v="${k}" aria-pressed="${ntAreas(c.area).includes(k)}">${aIcon(k)}${l}</button>`).join("")}</div></div>
      <p class="ntreward">모든 칸을 채우면 완성${ntAreas(c.area).length ? ` · ${ntAreas(c.area).map(k => { const A = AREAS.find(a => a[0] === k); return `${A[3]} 영역(${A[1]})`; }).join("·")} +1` : ""}</p>
      <button class="btn big full" data-act="dr-save">저장</button>
      ${c.edit ? `<button class="link danger ntdel" data-act="dr-del">${S.armed === "dd"+c.edit ? "한 번 더 누르면 삭제돼요 · 자료는 메모로 옮겨져요" : "서랍 삭제"}</button>` : ""}`); }
  const row = d => `<div class="row drrow"><span class="t"><b>${nic(d.ic)}${esc(d.l)}</b><small>${d.custom ? "직접 만든 서랍 · " : ""}${d.f.map(x => x.l).join(" · ") || "칸 없음"}</small></span>${d.custom ? `<button class="btn sec xs" data-act="dr-edit" data-v="${d.k}">수정</button>` : `<button class="btn sec xs" data-act="dr-hide" data-v="${d.k}">${d.hidden ? "보이기" : "숨기기"}</button>`}</div>`;
  const jHid = ((S.mine.drawers || {}).hidden || []).includes("journal");
  const jRow = `<div class="row drrow"><span class="t"><b>${nic("journal")}저널</b></span><button class="btn sec xs" data-act="dr-hide" data-v="journal">${jHid ? "보이기" : "숨기기"}</button></div>`;
  return sheetWrap("서랍 관리", "", `<section class="qlist drlist">${DR.map(row).join("")}${jRow}</section><button class="btn big full" data-act="dr-edit" data-v="">+ 새 서랍 만들기</button>`);
}

/* ================= 학습 상세 (자료실 › 학습): 상단 정보 + 자유 노트(블록 에디터) ================= */
const LN_STATUS = ["예정","학습 중","완료"];
const BK_TPL = () => [{id:uid8(), t:"p", h:""}];
/* chapter-era notes (n.ch) merge into one note: chapter title → H2, then its content */
function chBlocks(c){ if (Array.isArray(c.blocks)) return c.blocks.filter(b => !(b.ph && !b.h));
  const out = [], sec = (h, v, t) => { if (!v) return; out.push({id:uid8() + out.length, t:"h3", h:esc(h)}); String(v).split("\n").filter(x => x.trim()).forEach(x => out.push({id:uid8() + out.length, t, h:esc(x)})); };
  sec("핵심 요약", c.sum, "p"); sec("핵심 개념", c.key, "ul"); sec("내 생각", c.think, "p"); sec("복습 질문", c.q, "todo"); return out; }
function noteBlocks(n){ if (Array.isArray(n.blocks)) return n.blocks; const out = [];
  (n.ch || []).forEach(c => { out.push({id:uid8() + out.length, t:"h2", h:esc(c.t)}); chBlocks(c).forEach(b => out.push({...b, id:uid8() + out.length})); });
  return out.length ? out : BK_TPL(); }
const bkText = b => String(b.h || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const CALLOUT = {g:["핵심","check"], r:["주의","alert"], y:["팁","idea"], b:["정보","info"]};
const BK_TC = [["tc-r","빨강"],["tc-o","주황"],["tc-g","초록"],["tc-b","파랑"],["tc-v","보라"],["tc-m","회색"]], BK_HL = [["hl-y","노랑"],["hl-g","초록"],["hl-b","파랑"],["hl-p","분홍"]];
const BK_SELBAR = id => `<div class="bksel" id="${id}" hidden><div class="bkrow"><button data-act="fmt" data-v="b" aria-label="굵게"><b>B</b></button><button data-act="fmt" data-v="i" aria-label="기울임"><i>I</i></button><button data-act="fmt" data-v="u" aria-label="밑줄"><u>U</u></button><i class="sep"></i><button class="bkpalb" data-act="fmtpal" aria-label="글자색·배경색" aria-expanded="false"><span class="bkA">A</span></button><i class="sep"></i><button data-act="fmt" data-v="clear" aria-label="서식 지우기">${nic("eraser")}</button><i class="sep msonly"></i><button class="msonly" data-act="bk-mscopy" aria-label="선택한 글 복사"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button><button class="msonly" data-act="bk-msdel" aria-label="선택한 글 지우기">${nic("trash")}</button></div><div class="bkpal"><span class="bkpl">글자</span>${BK_TC.map(([k, l]) => `<button data-act="fmt" data-v="${k}" aria-label="${l} 글자"><span class="tcc ${k}">A</span></button>`).join("")}<span class="bkpl">배경</span>${BK_HL.map(([k, l]) => `<button data-act="fmt" data-v="${k}" aria-label="${l} 배경"><span class="hlc ${k}"></span></button>`).join("")}</div></div>`;
function viewLearn(){
  const n = S.mine[S.view.id]; if (!n || !hasProfile()) return viewNotes();
  const {f} = ntN(n), pj = n.projectId && S.projects[n.projectId], A = AREAS.find(a => a[0] === ntArea(n)[0]), done = noteComplete(S, n);
  if (!LP || LP.id !== n.id) LP = {id:n.id, blocks:noteBlocks(n).map(bkNorm)};
  /* 머리 부분은 자료 작성 화면과 같은 모양: 종류 알약 · ⋯ 메뉴 · 큰 제목 · 속성 줄 · 학습 목표 글 상자 */
  const st = f.status || "예정", rd = !!S.lnRead, fs = S.lnFs || acctGet("lnFs", "m");
  const prop = (l, v) => v ? `<span class="ntpl">${l}</span><div class="lnpv">${v}</div>` : "";
  const props = `<span class="ntpl">상태</span><div class="ntpch">${LN_STATUS.map(x => `<button class="ntpc" data-act="ln-st" data-v="${x}" aria-pressed="${st === x}">${x}</button>`).join("")}</div>`
    + prop("강사·저자", f.author && esc(f.author)) + prop("별점", f.rating && stars(f.rating)) + prop(`${nic("target")}퀘스트`, pj && esc(pj.title)) + prop("영역", A && `${aIcon(A[0])}${A[3]}`)
    + prop(`${nic("link")}링크`, f.url && (safeUrl(f.url) ? `<a class="ntlink" href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener noreferrer">${esc(ntHost(safeUrl(f.url)))}</a>` : esc(f.url)));
  const menu = S.lnMenu === n.id ? `<div class="ntemenu ntmenu" role="menu"><button class="row mitem" data-act="nt-edit" data-id="${n.id}" data-info="1" role="menuitem"><span class="t"><b>${nic("memo")}수정</b></span></button><button class="row mitem danger" data-act="nt-del" data-id="${n.id}" role="menuitem"><span class="t"><b>${nic("trash")}삭제</b></span></button></div>` : "";
  let h = `<section class="card lnhead2"><div class="lntop2"><span class="ntkind learn">${nic("book")}학습${f.type ? ` · ${esc(f.type)}` : ""}</span>${done ? `<span class="ntdone">${nic("check")}완성</span>` : ""}<button class="ntmenubtn" data-act="ln-menu" data-id="${n.id}" aria-label="메뉴" aria-expanded="${S.lnMenu === n.id}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg></button></div>
    ${menu}<h2 class="lntitle2">${esc(f.title || "제목 없음")}</h2>
    <div class="ntprops">${props}</div>
    ${f.goal ? `<div class="ntblk lngoal"><span class="ntbl">학습 목표</span><p>${esc(f.goal)}</p></div>` : ""}
</section>`;
  h += `<section class="card lnnote ${rd ? "read fs-" + fs : ""}"><div class="ch"><h2>학습 노트</h2>${rd ? `<div class="lnfs" role="group" aria-label="글자 크기">${[["s","작게"],["m","보통"],["l","크게"]].map(([k, l]) => `<button data-act="ln-fs" data-v="${k}" aria-pressed="${fs === k}" aria-label="${l}" class="fs-${k}">가</button>`).join("")}</div>` : ""}<button class="btn sec xs lnmode" data-act="ln-read">${rd ? "편집" : "읽기 모드"}</button></div>
    <div class="lnbody"><div class="lnmain"><div class="nted ${rd ? "ro" : ""}" id="nted" ${rd ? "" : `data-act="ln-tail" contenteditable="true"`}>${bkHtml(LP.blocks, rd)}</div>
    ${rd ? "" : `<div class="bkmenu" id="bkmenu" hidden></div>`}</div></div></section>
    ${BK_SELBAR("bksel")}`;
  return h;
}
/* ---------- 블록 에디터 ---------- */
const BK_TYPES = [["p","텍스트","T"],["h1","제목 1","H1"],["h2","제목 2","H2"],["h3","제목 3","H3"],["ul","글머리 목록","•"],["ol","번호 목록","1."],["todo","체크박스","☐"],["toggle","토글","▸"],["quote","인용","│"],["callout-g","핵심 상자","!"],["callout-r","주의 상자","!"],["callout-y","팁 상자","!"],["callout-b","정보 상자","!"],["divider","구분선","—"],["img","이미지","IMG"]];
const BK_MD = [[/^###\s$/, "h3"], [/^##\s$/, "h2"], [/^#\s$/, "h1"], [/^[-*]\s$/, "ul"], [/^1[.)]\s$/, "ol"], [/^\[\s?\]\s$/, "todo"], [/^>\s$/, "toggle"], [/^["“”]\s$/, "quote"], [/^!\s$/, "callout-g"]];
let LP = null; /* working copy of the open block editor: 학습 노트 {id, blocks} 또는 자료 작성 본문 {sheet:true, c, blocks} */
const BKID = () => LP && LP.sheet ? {ed:"#nfed", menu:"#nfbkmenu", sel:"#nfbksel"} : {ed:"#nted", menu:"#bkmenu", sel:"#bksel"};
const bkRO = () => !LP || (!LP.sheet && !!S.lnRead);
const bkPlain = bl => bl.filter(b => b.t !== "divider" && b.t !== "img").map(bkText).join("\n").replace(/\n{3,}/g, "\n\n").replace(/\s+$/, "");
const textBlocks = t => { const ls = String(t || "").replace(/\r/g, "").split("\n"); return (ls.length ? ls : [""]).map(l => ({id:uid8() + Math.random().toString(36).slice(2, 5), t:"p", h:esc(l)})); };
const bkStore = bl => bl.map(({id, t, h, ind, ck, c, fold, src}) => ({id, t, h, ...(ind ? {ind} : {}), ...(ck ? {ck} : {}), ...(c ? {c} : {}), ...(fold ? {fold} : {}), ...(t === "img" && src ? {src} : {})}));
function bkSan(html){ const t = document.createElement("template"); t.innerHTML = String(html || "");
  const ok = {B:"b", STRONG:"b", I:"i", EM:"i", U:"u", S:"s", STRIKE:"s", CODE:"code", A:"a", BR:"br", MARK:"mark", SPAN:"span"};
  const walk = node => [...node.childNodes].map(x => { if (x.nodeType === 3) return esc(x.nodeValue); if (x.nodeType !== 1) return ""; const tg = ok[x.tagName], inner = walk(x);
    if (!tg) return (x.tagName === "DIV" || x.tagName === "P") ? (inner ? "<br>" + inner : "") : inner; if (tg === "br") return "<br>"; if (!inner) return "";
    if (tg === "mark"){ const c = (x.className.match(/\bhl-[ygpb]\b/) || ["hl-y"])[0]; return `<mark class="${c}">${inner}</mark>`; }
    if (tg === "span"){ const c = (String(x.className).match(/\btc-[rogbvm]\b/) || [])[0]; return c ? `<span class="${c}">${inner}</span>` : inner; }
    if (tg === "a"){ const href = x.getAttribute("href") || ""; return /^https?:\/\//i.test(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner; } return `<${tg}>${inner}</${tg}>`; }).join("");
  return walk(t.content).replace(/^<br>/, ""); }
/* Stored blocks are re-checked when a page opens: type/colour from fixed lists, id attribute-safe, body through the same allowlist as typing. */
const BK_OK = new Set(["p","h1","h2","h3","ul","ol","todo","toggle","callout","quote","divider","img"]); /* img: 본문에 넣은 사진(src = 사진 저장 키) */ /* 코드 블록은 뺐다: 예전 코드 블록은 일반 글로 */
function bkNorm(b){ const o = {...b, id:/^[\w.~:-]{1,64}$/.test(b.id || "") ? b.id : uid8(), t:BK_OK.has(b.t) ? b.t : "p", h:/</.test(b.h || "") ? bkSan(b.h) : String(b.h || "")}; if (!Object.hasOwn(CALLOUT, o.c || "g")) delete o.c; if (o.t === "img" && !/^[\w.-]{1,64}$/.test(o.src || "")) o.t = "p"; if (o.t !== "img") delete o.src; return o; }
function bkHtml(blocks, ro, ph0){ let ol = {}, hide = 0, tg = -1;
  return blocks.map(b => { const lv = /^h[123]$/.test(b.t) ? +b.t[1] : 0, ind = Math.max(0, Math.min(3, b.ind || 0)); if (lv && hide && lv <= hide) hide = 0; if (tg >= 0 && ind <= tg) tg = -1;
    const hidden = (!!hide && !(lv && lv <= hide)) || tg >= 0; if (lv && b.fold && !hide) hide = lv; if (b.t === "toggle" && b.fold && tg < 0 && !hidden) tg = ind; /* 접힌 토글 아래 더 들여 쓴 줄은 숨긴다 */ if (b.t !== "ol") ol = Object.fromEntries(Object.entries(ol).filter(([k]) => +k < ind)); else { ol[ind] = (ol[ind] || 0) + 1; Object.keys(ol).forEach(k => { if (+k > ind) delete ol[k]; }); }
    const cls = `blk t-${b.t}${b.t === "callout" ? " c-" + (b.c || "g") : ""}${b.ck ? " ck" : ""}${hidden ? " fhide" : ""}`, ce = ro ? "" : `contenteditable="true"`;
    if (b.t === "divider") return `<div class="${cls}" data-b="${b.id}" style="--ind:${ind}"><hr contenteditable="false">${ro ? "" : `<span class="bx" ${ce} data-b="${b.id}"></span>`}</div>`;
    if (b.t === "img"){ const src = mediaSrc(b.src); return `<div class="${cls}" data-b="${b.id}" id="bk-${b.id}" style="--ind:${ind}"><figure class="bkimg" contenteditable="false" data-k="${esc(b.src)}">${src ? `<img src="${esc(src)}" alt="" draggable="false">` : ""}</figure>${ro ? "" : `<span class="bx" ${ce} data-b="${b.id}"></span>`}</div>`; }
    const pre = lv || b.t === "toggle" ? `<button class="bkfold" contenteditable="false" data-act="bk-fold" data-v="${b.id}" aria-expanded="${!b.fold}" aria-label="${b.fold ? "펼치기" : "접기"}"><svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M9 6.5v11l8.5-5.5z"/></svg></button>`
      : b.t === "ul" ? `<span class="bkp" contenteditable="false">•</span>` : b.t === "ol" ? `<span class="bkp num" contenteditable="false">${ol[ind]}.</span>` : b.t === "todo" ? `<button class="bkp bkchk" contenteditable="false" data-act="bk-chk" data-v="${b.id}" aria-pressed="${!!b.ck}" aria-label="체크">${b.ck ? nic("check") : ""}</button>`
      : b.t === "callout" ? `<button class="bkp bkcc" contenteditable="false" data-act="bk-cc" data-v="${b.id}" title="${CALLOUT[b.c || "g"][0]} · 눌러서 색 바꾸기" aria-label="상자 색 바꾸기">${nic(CALLOUT[b.c || "g"][1])}</button>` : "";
    const ph = b.t === "p" ? ph0 || "'/'로 블록 선택 · '# ' '- ' '> ' 단축 입력 · 글자를 드래그하면 강조" : (BK_TYPES.find(x => x[0] === b.t || x[0] === b.t + "-g") || ["", ""])[1];
    return `<div class="${cls}" data-b="${b.id}" id="bk-${b.id}" style="--ind:${ind}">${pre}<div class="bx" ${ce} data-b="${b.id}" data-ph="${esc(ph)}" spellcheck="false">${b.h || ""}</div></div>`; }).join(""); }
function caretOff(el){ const sel = getSelection(); if (!sel.rangeCount) return 0; const r = sel.getRangeAt(0); if (!el.contains(r.startContainer)) return 0; const pre = document.createRange(); pre.selectNodeContents(el); pre.setEnd(r.startContainer, r.startOffset); return pre.toString().length; }
function setCaret(el, off){ if (!el) return; { const ed = el.closest && el.closest(BKID().ed); if (ed && ed.getAttribute("contenteditable") === "true") ed.focus(); else el.focus(); } const sel = getSelection(), r = document.createRange(); let left = off == null ? Infinity : off, node = null, pos = 0;
  const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); while (tw.nextNode()){ const t = tw.currentNode; if (left <= t.length){ node = t; pos = left; break; } left -= t.length; }
  if (node) r.setStart(node, pos); else { r.selectNodeContents(el); r.collapse(false); } r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
const bxOf = id => document.querySelector(`${BKID().ed} .bx[data-b="${id}"]`);
/* 본문 편집기는 하나의 편집 영역(여러 줄을 끌어 고르는 기본 동작이 되도록). 이벤트의 줄은 커서 위치로 찾는다 */
const selBx = () => { try { const s0 = getSelection(); if (!s0.rangeCount) return null; let n = s0.anchorNode; n = n && (n.nodeType === 1 ? n : n.parentElement); return (n && n.closest && n.closest(BKID().ed + " .bx")) || null; } catch (_) { return null; } };
const evBx = e => { const t = e.target; if (!t || !t.closest) return null; return t.closest(BKID().ed + " .bx") || (t.closest(BKID().ed) ? selBx() : null); };
/* 여러 줄에 걸친 기본 선택이면 {a,z}(줄 id와 글자 위치), 아니면 null */
function crossSel(){ const ed = $(BKID().ed); if (!ed || !LP) return null; const s0 = getSelection(); if (!s0.rangeCount || s0.isCollapsed) return null; const r = s0.getRangeAt(0); if (!ed.contains(r.commonAncestorContainer)) return null;
  const el = n => n && (n.nodeType === 1 ? n : n.parentElement), all = [...ed.querySelectorAll(".bx")], hit = all.filter(x => r.intersectsNode(x)); if (hit.length < 2) return null;
  const A = el(r.startContainer) && el(r.startContainer).closest(BKID().ed + " .bx"), Z = el(r.endContainer) && el(r.endContainer).closest(BKID().ed + " .bx");
  const a = A || hit[0], z = Z || hit[hit.length - 1]; if (a === z) return null;
  return {a:{id:a.dataset.b, off:A ? bkPtOff(A, r.startContainer, r.startOffset) : 0}, z:{id:z.dataset.b, off:Z ? bkPtOff(Z, r.endContainer, r.endOffset) : bkChars(z).length}}; }
const crossDel = () => { const x = crossSel(); if (!x) return false; LP.msel = x; return mselDelete(); };
const bkIdx = id => LP.blocks.findIndex(b => b.id === id);
function bkSync(){ if (!LP) return; document.querySelectorAll(BKID().ed + " .bx").forEach(el => { const b = LP.blocks[bkIdx(el.dataset.b)]; if (b && b.t !== "divider" && b.t !== "img") b.h = bkSan(el.innerHTML); }); }
let bkT = 0;
let jT = 0;
function jAuto(){ clearTimeout(jT); const c0 = S.compose; const el = $("#jsave"); if (el && !S.planner.ro) el.textContent = "저장 중…";
  jT = setTimeout(() => { if (S.compose !== c0 || !c0 || c0.type !== "diary" || !LP || !LP.sheet || LP.c !== c0) return; const r = saveDiary(true, null, {keep:true}); if (r === false){ const e2 = $("#jsave"); if (e2) e2.textContent = S.planner.savedAt ? `저장됨 · ${tmLabel(new Date(S.planner.savedAt).toTimeString().slice(0,5))}` : ""; } }, 1200); }
function bkSave(now){ clearTimeout(bkT); if (LP && LP.sheet){ bkSync(); if (S.compose && S.compose.type === "diary" && LP.c === S.compose) jAuto(); if (S.compose && S.compose.type === "note" && LP.c === S.compose) ntAuto(); return; } /* 자료 작성 본문은 화면을 닫을 때 한꺼번에 저장 */ const go0 = () => { if (!LP) return; bkSync(); const n = S.mine[LP.id]; if (!n) return;   api.putMine(LP.id, {...n, blocks:bkStore(LP.blocks), updatedAt:Date.now()}).catch(e => toast(esc(e.message || "저장하지 못했어요"))); };
  if (now) go0(); else bkT = setTimeout(go0, 500); }
function bkRedraw(focusId, off){ const ed = $(BKID().ed); if (!ed) return; ed.innerHTML = bkHtml(LP.blocks, bkRO(), LP.ph); if (focusId) setCaret(bxOf(focusId), off); }
/* 되돌리기(Ctrl+Z)·다시 실행(Ctrl+Shift+Z, Ctrl+Y): 바뀌기 직전 모습을 쌓아 둔다 */
function bkHist(){ if (!LP) return; bkSync(); const s0 = JSON.stringify(LP.blocks), h = LP.hist || (LP.hist = []); if (h[h.length - 1] !== s0){ h.push(s0); if (h.length > 100) h.shift(); LP.fut = []; } }
function bkUndo(redo){ if (!LP) return; bkSync(); const cur = JSON.stringify(LP.blocks), h = LP.hist || (LP.hist = []), f = LP.fut || (LP.fut = []);
  if (!redo){ while (h.length && h[h.length - 1] === cur) h.pop(); if (!h.length) return; f.push(cur); LP.blocks = JSON.parse(h.pop()); }
  else { if (!f.length) return; h.push(cur); LP.blocks = JSON.parse(f.pop()); }
  clearTimeout(LP._ht); LP._ht = 0; const a = selBx(), fid = a ? a.dataset.b : null, tg = LP.blocks.find(x => x.id === fid) || LP.blocks[LP.blocks.length - 1];
  bkMenuClose(); bkRedraw(tg && tg.id, tg ? bkText(tg).length : 0); bkSave(); }
/* 본문에 사진 넣기: 사진을 골라 줄인 뒤(최대 1080px) 저장하고, 고른 줄 자리(빈 줄이면 그 줄, 아니면 바로 아래)에 사진 블록을 넣는다 */
function bkAddImg(id, list){ const d = list && list[0]; if (!d || !LP) return; const k = "nimg-" + uid8(); S.media[k] = d;
  bkHist(); const i = bkIdx(id), b = LP.blocks[i], ib = {id:uid8(), t:"img", src:k, h:""}, np = {id:uid8(), t:"p", h:""};
  if (b && !bkText(b).trim() && b.t === "p"){ ib.ind = b.ind; LP.blocks.splice(i, 1, ib, np); } else LP.blocks.splice(i < 0 ? LP.blocks.length : i + 1, 0, ib, np);
  bkRedraw(np.id, 0); bkSave(); api.putMedia(k, d).catch(() => toast("사진을 저장하지 못했어요. 인터넷 연결을 확인해 주세요")); }
function bkSetType(id, t){ if (t === "img"){ bkSync(); choosePhotos(false, list => bkAddImg(id, list)); return; } bkHist(); const b = LP.blocks[bkIdx(id)]; if (!b) return; const off = caretOff(bxOf(id) || document.body);
  if (t === "divider"){ b.t = "divider"; b.h = ""; const nb = {id:uid8(), t:"p", h:""}; LP.blocks.splice(bkIdx(id) + 1, 0, nb); bkRedraw(nb.id, 0); }
  else { if (t.startsWith("callout")){ b.t = "callout"; b.c = t.split("-")[1] || "g"; } else { b.t = t; delete b.c; } if (b.t !== "todo") delete b.ck; if (!/^h/.test(b.t) && b.t !== "toggle") delete b.fold; bkRedraw(id, off); } bkSave(); }
function bkMenu(id, q){ const m = $(BKID().menu), el = bxOf(id); if (!m || !el) return; const list = [...BK_TYPES, ...BK_ACTS].filter(([k, l]) => !q || l.includes(q) || k.startsWith(q.toLowerCase())); if (!list.length){ m.hidden = true; return; }
  S.bkMenu = {id, sel:0, list:list.map(x => x[0])}; m.innerHTML = `<p class="bkmh">블록 선택</p>` + list.map(([k, l, g], i) => `<button data-act="bk-pick" data-v="${k}" class="${i ? "" : "on"}"><span class="${k.startsWith("callout") ? "cc c-" + k.split("-")[1] : ""}">${k.startsWith("callout") ? nic(CALLOUT[k.split("-")[1]][1]) : k === "img" ? nic("image") : esc(g)}</span>${l}${BK_KEYS[k] ? `<kbd>${esc(BK_KEYS[k])}</kbd>` : ""}</button>`).join("");
  const r = el.getBoundingClientRect(), pr = $(BKID().ed).getBoundingClientRect(); m.style.top = (r.bottom - pr.top + 4) + "px"; m.hidden = false; }
const BK_ACTS = [["indent","들여쓰기","⇥"],["outdent","내어쓰기","⇤"]];
const BK_KEYS = {indent:"Tab", outdent:"Shift+Tab", h1:"#", h2:"##", h3:"###", ul:"-", ol:"1.", todo:"[]", toggle:">", quote:"\"", "callout-g":"!", divider:"---"};
const bkMenuClose = () => { const m = $(BKID().menu); if (m) m.hidden = true; S.bkMenu = null; };
function bkPick(t){ const mm = S.bkMenu; if (!mm) return; const el = bxOf(mm.id); if (el) el.innerHTML = ""; bkMenuClose();
  if (t === "indent" || t === "outdent"){ bkSync(); const b = LP.blocks[bkIdx(mm.id)]; if (!b) return; b.ind = Math.max(0, Math.min(3, (b.ind || 0) + (t === "indent" ? 1 : -1))); bkRedraw(mm.id, 0); bkSave(); return; }
  bkSetType(mm.id, t); }
/* selection toolbar: bold / italic / underline / highlight / code / clear */
/* 휴대폰(터치)에서는 서식 막대를 화면 아래 키보드 바로 위에 붙인다. 글자 위에 뜨는 브라우저 복사·붙여넣기 메뉴와 겹치지 않게(2026-12-14) */
const selDock = () => { try { return matchMedia("(pointer:coarse)").matches || innerWidth < 760; } catch (_) { return innerWidth < 760; } };
function selPlace(bar, r){ bar.classList.toggle("dock", selDock());
  if (selDock()){ const vv = window.visualViewport, bot = vv ? vv.offsetTop + vv.height : innerHeight; bar.style.left = Math.max(8, (innerWidth - bar.offsetWidth) / 2) + "px"; bar.style.top = (bot - bar.offsetHeight - 10) + "px"; return; }
  const w = bar.offsetWidth, x = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)), top = r.top - bar.offsetHeight - 8;
  bar.style.left = x + "px"; bar.style.top = (top < 60 ? r.bottom + 8 : top) + "px"; }
/* 휴대폰 키보드가 올라오면 팝업을 보이는 화면 높이에 맞춘다. 그래야 키보드를 내리지 않고도 팝업 안을 스크롤해 다른 칸으로 갈 수 있다(2026-12-22) */
/* 키보드가 올라올 때(2026-12-26 A안): 팝업은 제자리에 두고, 누른 입력 칸이 키보드에 가려질 때만 가려지지 않을 만큼만 올린다.
   안드로이드 앱은 키보드가 올라오면 화면 높이 자체가 줄어서 팝업이 가운데로 다시 놓이므로, 키보드 전 높이(--fullh)를 기억해 그 높이로 둔다 */
try { const vv = window.visualViewport; if (vv){ let fullH = Math.max(innerHeight, vv.height), fullW = innerWidth;
  const kbFit = () => { const r = document.documentElement; if (innerWidth !== fullW){ fullW = innerWidth; fullH = Math.max(innerHeight, vv.height); }
    const kb = fullH - vv.height > 120; if (!kb) fullH = Math.max(fullH, innerHeight, vv.height);
    r.style.setProperty("--vvh", vv.height + "px"); r.style.setProperty("--vvt", vv.offsetTop + "px"); r.style.setProperty("--fullh", fullH + "px"); r.classList.toggle("kbup", kb);
    const sh = document.querySelector("#overlay .sheet:not(.page)"); if (!sh) return;
    if (!kb){ sh.style.transform = ""; sh.style.removeProperty("max-height"); return; }
    const a = document.activeElement; if (!a || !sh.contains(a) || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !a.isContentEditable) return;
    /* 2026-12-26 고침: 매번 처음 상태에서 다시 잰다. 전에는 키보드가 올라오는 도중의 작은 높이로 팝업을 줄여 놓고 다시 안 늘려서,
       팝업 아래에 뒤 화면이 크게 비어 보였다. 이제 팝업 아래 끝은 늘 키보드 바로 위에 맞춘다 */
    const st0 = sh.scrollTop; sh.style.transition = "none"; sh.style.transform = ""; sh.style.removeProperty("max-height"); sh.scrollTop = st0; requestAnimationFrame(() => { sh.style.transition = ""; });
    const visTop = vv.offsetTop + 8, visBot = vv.offsetTop + vv.height - 8; let sr = sh.getBoundingClientRect();
    if (sr.bottom > visBot){ /* 키보드에 가리는 부분이 있으면: 위치는 그대로 두고 높이만 키보드 위까지로. 남는 높이가 너무 작으면 위로 붙여 보이는 칸 전체를 쓴다 */
      let top = Math.max(sr.top, visTop); if (visBot - top < Math.min(320, visBot - visTop)) top = visTop;
      sh.style.setProperty("max-height", Math.max(120, visBot - top) + "px", "important"); sr = sh.getBoundingClientRect();
      if (Math.abs(sr.top - top) > 1) sh.style.transform = `translateY(${top - sr.top}px)`; }
    const ar = a.getBoundingClientRect(), lim = visBot - 4;
    if (ar.bottom > lim) sh.scrollTop += ar.bottom - lim; else if (ar.top < visTop) sh.scrollTop -= visTop - ar.top; };
  vv.addEventListener("resize", kbFit); vv.addEventListener("scroll", kbFit);
  document.addEventListener("focusin", () => { setTimeout(kbFit, 50); setTimeout(kbFit, 400); }); } } catch (_) {}
try { window.visualViewport && ["resize","scroll"].forEach(ev => visualViewport.addEventListener(ev, () => { const bar = document.querySelector(".bksel:not([hidden])"); if (bar && selDock()) selBar(); })); } catch (_) {}
function selBar(){ const bar = $(BKID().sel); if (!bar || bkRO()) { if (bar) bar.hidden = true; return; }
  bar.classList.toggle("ms", !!(LP && (LP.msel || crossSel()))); /* 여러 줄 선택일 때만 복사·지우기 버튼 */
  const mr = LP && LP.msel && mselRange(); if (mr){ const r = mr.getBoundingClientRect(); bar.hidden = false; selPlace(bar, r); return; }
  const sel = getSelection();
  const an = sel.rangeCount && !sel.isCollapsed ? sel.anchorNode : null, ae = an && (an.nodeType === 1 ? an : an.parentElement), bx = ae && ae.closest && ae.closest(BKID().ed + " .bx"); /* 단어 더블클릭처럼 시작점이 요소인 경우도 */
  const fn = bx && sel.focusNode, fe = fn && (fn.nodeType === 1 ? fn : fn.parentElement), bx2 = fe && fe.closest && fe.closest(BKID().ed + " .bx"); /* 여러 줄에 걸친 선택도 */
  if (!bx || !bx2){ bar.hidden = true; bar.classList.remove("pal"); return; } const r = sel.getRangeAt(0).getBoundingClientRect(); bar.hidden = false;
  selPlace(bar, r); }
document.addEventListener("selectionchange", () => { clearTimeout(selBar.t); selBar.t = setTimeout(selBar, 60); });
/* 서식은 글자 단위로 다룬다: 줄(블록) 여러 개에 걸쳐 골라도 한 번에 적용·해제된다 */
const FMT_T = {B:"b", STRONG:"b", I:"i", EM:"i", U:"u", S:"s", STRIKE:"s", CODE:"code"};
function bkChars(bx){ const out = []; const walk = (n, f) => { for (const c of n.childNodes){ if (c.nodeType === 3){ for (let k = 0; k < c.data.length; k++) out.push({ch:c.data[k], f}); }
    else if (c.nodeType === 1){ if (c.tagName === "BR"){ out.push({ch:"\n", f}); continue; } let g = f; const t = FMT_T[c.tagName]; if (t) g = {...g, [t]:1};
      if (c.tagName === "MARK"){ const h = [...c.classList].find(x => /^hl-/.test(x)); g = {...g, hl:h || "hl-y"}; } if (c.tagName === "SPAN"){ const k = [...c.classList].find(x => /^tc-/.test(x)); if (k) g = {...g, tc:k}; } if (c.tagName === "A" && c.getAttribute("href")) g = {...g, a:c.getAttribute("href")}; walk(c, g); } } }; walk(bx, {}); return out; }
function bkCharsHtml(cs){ const key = f => ["b","i","u","s","code"].map(k => f[k] ? k : "").join(",") + "|" + (f.hl || "") + "|" + (f.tc || "") + "|" + (f.a || ""); let h = "", i = 0;
  while (i < cs.length){ const f = cs[i].f, kf = key(f); let j = i, t = ""; while (j < cs.length && key(cs[j].f) === kf){ t += cs[j].ch === "\n" ? "<br>" : esc(cs[j].ch); j++; }
    let x = t; if (f.code) x = `<code>${x}</code>`; if (f.tc) x = `<span class="${f.tc}">${x}</span>`; if (f.hl) x = `<mark class="${f.hl}">${x}</mark>`; if (f.s) x = `<s>${x}</s>`; if (f.u) x = `<u>${x}</u>`; if (f.i) x = `<i>${x}</i>`; if (f.b) x = `<b>${x}</b>`; if (f.a) x = `<a href="${esc(f.a)}">${x}</a>`; h += x; i = j; }
  return h; }
function bkPtOff(bx, node, off){ let n = 0, res = -1; const walk = p => { const ch = p.childNodes; for (let k = 0; k < ch.length; k++){ if (res >= 0) return; if (p === node && k === off){ res = n; return; } const c = ch[k];
      if (c === node && c.nodeType === 3){ res = n + off; return; } if (c.nodeType === 3) n += c.data.length; else if (c.tagName === "BR") n += 1; else if (c.nodeType === 1) walk(c); }
    if (res < 0 && p === node && off >= ch.length) res = n; }; walk(bx); return res >= 0 ? res : n; }
function bkPtAt(bx, pos){ let n = 0, hit = null; const walk = p => { for (let k = 0; k < p.childNodes.length && !hit; k++){ const c = p.childNodes[k];
      if (c.nodeType === 3){ if (pos <= n + c.data.length){ hit = [c, pos - n]; return; } n += c.data.length; } else if (c.tagName === "BR"){ if (pos <= n){ hit = [p, k]; return; } n += 1; } else if (c.nodeType === 1) walk(c); } };
  walk(bx); return hit || [bx, bx.childNodes.length]; }
/* 여러 줄 선택: 줄마다 따로 편집되는 구조라 브라우저 선택이 줄을 넘지 못한다. 드래그로 다른 줄에 들어가면 직접 범위를 잡고 색으로 보여 준다 */
function mselRange(){ const m = LP && LP.msel, ed = $(BKID().ed); if (!m || !ed) return null; const A = bxOf(m.a.id), Z = bxOf(m.z.id); if (!A || !Z) return null; const [sn, so] = bkPtAt(A, m.a.off), [en, eo] = bkPtAt(Z, m.z.off), r = document.createRange(); r.setStart(sn, so); r.setEnd(en, eo); return r; }
function mselPaint(){ try { if (!window.CSS || !CSS.highlights) return; const r = mselRange(); if (r) CSS.highlights.set("bksel", new Highlight(new StaticRange({startContainer:r.startContainer, startOffset:r.startOffset, endContainer:r.endContainer, endOffset:r.endOffset}))); else CSS.highlights.delete("bksel"); } catch (_) {} }
function mselClear(){ if (LP) LP.msel = null; try { CSS.highlights && CSS.highlights.delete("bksel"); } catch (_) {} }
const mselText = () => { const ps = LP && LP.msel && bkParts(); return ps ? ps.map(p => bkChars(p.bx).slice(p.a, p.z).map(c => c.ch).join("")).join("\n") : ""; };
/* 여러 줄 선택 지우기: 첫 줄 앞부분 + 마지막 줄 뒷부분을 이어 붙이고 사이 줄은 뺀다 */
function mselDelete(){ const m = LP && LP.msel; if (!m) return false; const A = bxOf(m.a.id), Z = bxOf(m.z.id); if (!A || !Z) return false; bkHist();
  const ia = bkIdx(m.a.id), iz = bkIdx(m.z.id); if (ia < 0 || iz < 0) return false; const cs = bkChars(A).slice(0, m.a.off).concat(bkChars(Z).slice(m.z.off));
  LP.blocks[ia].h = bkSan(bkCharsHtml(cs)); if (LP.blocks[ia].t === "divider") LP.blocks[ia].t = "p"; LP.blocks.splice(ia + 1, iz - ia); mselClear(); bkRedraw(m.a.id, m.a.off); bkSave(); selBar(); return true; }
function bkParts(){ const ed = $(BKID().ed); if (!ed || !LP) return null; const all = [...ed.querySelectorAll(".bx")];
  if (LP.msel){ const m = LP.msel, ia = all.findIndex(x => x.dataset.b === m.a.id), iz = all.findIndex(x => x.dataset.b === m.z.id); if (ia < 0 || iz < 0) return null;
    return all.slice(ia, iz + 1).map(bx => { const cs = bkChars(bx); return {bx, cs, a:bx.dataset.b === m.a.id ? Math.min(m.a.off, cs.length) : 0, z:bx.dataset.b === m.z.id ? Math.min(m.z.off, cs.length) : cs.length}; }).filter(x => x.z > x.a); }
  const sel = getSelection(); if (!sel.rangeCount || sel.isCollapsed) return null; const r = sel.getRangeAt(0);
  return all.filter(bx => r.intersectsNode(bx)).map(bx => { const cs = bkChars(bx), a = bx.contains(r.startContainer) ? bkPtOff(bx, r.startContainer, r.startOffset) : 0, z = bx.contains(r.endContainer) ? bkPtOff(bx, r.endContainer, r.endOffset) : cs.length; return {bx, cs, a:Math.min(a, cs.length), z:Math.min(z, cs.length)}; }).filter(x => x.z > x.a); }
function bkFmt(v){ const sel = getSelection(); if (!LP) return; const parts = bkParts(); if (!parts || !parts.length) return; bkHist();
  const picked = parts.flatMap(x => x.cs.slice(x.a, x.z)).filter(c => c.ch !== "\n" && c.ch.trim()), has = c => v.startsWith("hl-") ? c.f.hl === v : v.startsWith("tc-") ? c.f.tc === v : !!c.f[v];
  const on = v !== "clear" && !(picked.length && picked.every(has)); /* 고른 글자가 모두 이미 그 서식이면 끈다 */
  parts.forEach(x => { for (let k = x.a; k < x.z; k++){ const c = x.cs[k], f = {...c.f}; if (v === "clear"){ c.f = f.a ? {a:f.a} : {}; continue; }
      if (v.startsWith("hl-")){ if (on) f.hl = v; else delete f.hl; } else if (v.startsWith("tc-")){ if (on) f.tc = v; else delete f.tc; } else { if (on) f[v] = 1; else delete f[v]; } c.f = f; } x.bx.innerHTML = bkCharsHtml(x.cs); });
  if (LP.msel){ bkSync(); mselPaint(); } else { const p0 = parts[0], p1 = parts[parts.length - 1], [sn, so] = bkPtAt(p0.bx, p0.a), [en, eo] = bkPtAt(p1.bx, p1.z), q = document.createRange(); q.setStart(sn, so); q.setEnd(en, eo); sel.removeAllRanges(); sel.addRange(q); }
  bkSave(); selBar(); }
document.addEventListener("pointerdown", e => { if (e.target.closest && e.target.closest("#bksel, #nfbksel")) return; if (LP && LP.msel){ mselClear(); selBar(); } });
/* 여러 줄 선택: 잘라내기·한글 입력 시작 때도 지운 뒤 이어서 */
document.addEventListener("copy", e => { if (!LP || !LP.msel) return; const t = mselText(); if (!t || !e.clipboardData) return; e.clipboardData.setData("text/plain", t); e.preventDefault(); });
document.addEventListener("cut", e => { if (!LP || bkRO() || !(e.target.closest && e.target.closest(BKID().ed))) return; const x = LP.msel || crossSel(); if (!x) return; LP.msel = x; const t = mselText(); if (e.clipboardData && t){ e.clipboardData.setData("text/plain", t); e.preventDefault(); mselDelete(); } });
document.addEventListener("compositionstart", e => { if (LP && e.target.closest && e.target.closest(BKID().ed) && crossSel()) crossDel(); });
/* 휴대폰 키보드(키 코드 없이 beforeinput만 오는 경우): 여러 줄 선택 처리, 줄 맨 앞 지우기·줄바꿈은 블록 동작으로 */
document.addEventListener("beforeinput", e => { if (!LP || bkRO() || !(e.target.closest && e.target.closest(BKID().ed))) return; const it = e.inputType || "";
  if (crossSel()){ if (/^delete/.test(it)){ e.preventDefault(); crossDel(); return; } if (it === "insertText" || it === "insertReplacementText"){ e.preventDefault(); crossDel(); try { document.execCommand("insertText", false, e.data || ""); } catch (_) {} return; } if (it === "insertParagraph" || it === "insertLineBreak"){ e.preventDefault(); crossDel(); return; } }
  const bx = selBx(); if (!bx) return; const s0 = getSelection(); if (!s0.isCollapsed) return; const off = caretOff(bx), len = bkChars(bx).length;
  const fire = key => { e.preventDefault(); bx.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles:true, cancelable:true})); };
  if (it === "deleteContentBackward" && off === 0) fire("Backspace"); else if (it === "deleteContentForward" && off >= len) fire("Delete"); else if (it === "insertParagraph") fire("Enter"); });
/* 비어 있는 줄 안내 글: 커서가 있는 줄에만 */
document.addEventListener("selectionchange", () => { if (!LP) return; const ed = $(BKID().ed); if (!ed) return; const cur = selBx(); ed.querySelectorAll(".bx.cur").forEach(x => { if (x !== cur) x.classList.remove("cur"); }); if (cur && !cur.classList.contains("cur")) cur.classList.add("cur"); });
document.addEventListener("focusout", e => { if (e.target.closest && e.target.closest(BKID().ed)){ setTimeout(() => { const a = document.activeElement; if (!(a && a.closest && a.closest(BKID().ed))){ bkMenuClose(); bkSave(true); if (S.lpPending){ S.lpPending = false; schedule(); } } }, 0); } });
document.addEventListener("pointerdown", e => { if (e.target.closest && e.target.closest("#bkmenu, #bksel, #nfbkmenu, #nfbksel")) e.preventDefault(); });
document.addEventListener("input", e => { if (!LP) return; const bx = evBx(e); if (!bx) return; clearTimeout(LP._ht); LP._ht = setTimeout(() => { if (LP){ LP._ht = 0; bkHist(); } }, 700); /* 글자를 치다 멈추면 그 모습을 한 단계로 */ const id = bx.dataset.b, b = LP.blocks[bkIdx(id)]; if (!b) return;
  const tx = bx.textContent.replace(/ /g, " ");
  if (b.t !== "code"){ for (const [re, t] of BK_MD) if (re.test(tx) && (b.t === "p" || t === "todo")){ bx.innerHTML = ""; bkSetType(id, t); return; }
    /* 글이 이미 있는 줄도 맨 앞에 ### 같은 표시를 치면(표시 바로 뒤에 커서) 그 블록으로 바꾸고 표시는 지운다. 글자 서식은 그대로 */
    if (/^(p|h[123])$/.test(b.t)){ const m = tx.match(/^(###|##|#|[-*]|1[.)]|\[\s?\]|>|["“”]|!)\s/); if (m && tx.length > m[0].length && caretOff(bx) === m[0].length){ const hit = BK_MD.find(([re]) => re.test(m[0]));
      if (hit && hit[1] !== b.t){ const cs = bkChars(bx).slice(m[0].length); bx.innerHTML = bkCharsHtml(cs); try { const r = document.createRange(); r.setStart(bx, 0); r.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); } catch (_) {} bkSetType(id, hit[1]); return; } } }
    if (tx === "---"){ bx.innerHTML = ""; bkSetType(id, "divider"); return; } }
  if (tx.startsWith("/") && !tx.includes(" ") && tx.length <= 8) bkMenu(id, tx.slice(1)); else bkMenuClose();
  bkSave(); });
document.addEventListener("compositionstart", e => { const bx = e.target.closest && e.target.closest(BKID().ed + " .bx"); if (bx && LP && !LP._ht) bkHist(); }); /* 한글 입력 시작 직전 모습 */
document.addEventListener("paste", e => { if (!LP) return; if (crossSel()) crossDel(); const bx = evBx(e); if (!bx) return; e.preventDefault();
  /* 사진을 붙여 넣으면 본문에 사진 블록으로 */
  const pf = [...((e.clipboardData && e.clipboardData.files) || [])].find(f => /^image\//.test(f.type)); if (pf && !bkRO()){ bkSync(); compress(pf).then(d => bkAddImg(bx.dataset.b, [d]), err => toast(esc(err.message))); return; }
  bkHist(); const t = (e.clipboardData || window.clipboardData)?.getData("text") || "";
  const lines = t.replace(/\r/g, "").split("\n"); if (lines.length < 2){ document.execCommand("insertText", false, t); return; }
  bkSync(); const id = bx.dataset.b, i = bkIdx(id), parse = l => { const m = l.match(/^(\s*)(#{1,3}\s|[-*]\s|\d+[.)]\s|\[\s?\]\s|\[x\]\s|>\s)?(.*)$/i), pre = (m[2] || "").trim(), ind = Math.min(3, Math.floor(m[1].length / 2));
    const t2 = !pre ? "p" : pre[0] === "#" ? "h" + pre.length : /[-*]/.test(pre) ? "ul" : /^\d/.test(pre) ? "ol" : pre[0] === ">" ? "p" : "todo"; return {id:uid8() + Math.random().toString(36).slice(2,5), t:t2, h:esc(m[3]), ind, ...(/\[x\]/i.test(pre) ? {ck:true} : {})}; };
  const nb = lines.filter((l, k) => l.trim() || k < lines.length - 1).map(parse); const cur = LP.blocks[i];
  if (cur && !bkText(cur).trim() && cur.t === "p"){ LP.blocks.splice(i, 1, ...nb); } else LP.blocks.splice(i + 1, 0, ...nb);
  bkRedraw(nb[nb.length - 1].id); bkSave(); }, true);
/* Q-M13: 한도보다 긴 글을 붙여 넣으면 잘렸다고 알린다 */
document.addEventListener("paste", e => { const t = e.target; if (!t || !t.dataset || !t.dataset.cnt) return; const mx = +t.dataset.cnt, txt = (e.clipboardData && e.clipboardData.getData("text")) || "", cur = t.value || "", sel = (t.selectionEnd || 0) - (t.selectionStart || 0);
  if ([...cur].length - sel + [...txt].length > mx) setTimeout(() => toast(`${t.id === "ep-bio" ? "소개" : "이름"}은 ${mx}자까지 쓸 수 있어요.`), 0); });
document.addEventListener("keydown", e => { if (!(e.ctrlKey || e.metaKey) || (e.key || "").toLowerCase() !== "s") return; const c = S.compose;
  if ((c && (c.type === "note" || c.type === "diary")) || (S.view && S.view.name === "learn")){ e.preventDefault(); toast(c ? "뒤로 가면 자동으로 저장돼요" : "자동으로 저장돼요"); } });
/* 본문 맨 앞에서 백스페이스: 바로 위 템플릿 칸이 비었으면 지우고, 내용이 있으면 그 칸 끝으로 이동 */
function ntBodyBack(){ const c = S.compose; if (!c || c.type !== "note") return;
  const fs = [...document.querySelectorAll("#overlay .ntblk textarea, #overlay .ntbox textarea, #overlay .ntbox input")].filter(x => /^nf-/.test(x.id)); const last = fs[fs.length - 1]; if (!last) return;
  if (last.value !== ""){ last.focus(); try { last.setSelectionRange(last.value.length, last.value.length); } catch (_) {} return; }
  preserveSheetDrafts(); const k = last.id.slice(3); delete S.drafts[last.id]; c.blocks = (c.blocks || []).filter(x => x !== k); renderSheet();
  setTimeout(() => { if (LP && LP.sheet && LP.blocks[0]) setCaret(bxOf(LP.blocks[0].id), 0); }, 30); }
document.addEventListener("keydown", e => { const t = e.target, box = t && t.closest && t.closest("#overlay .ntblk, #overlay .ntbox"); const c = S.compose;
  if (!box || !c || c.type !== "note" || e.key !== "Backspace" || e.isComposing || t.value !== "" || !/^nf-/.test(t.id || "")) return;
  e.preventDefault(); preserveSheetDrafts(); const k = t.id.slice(3); delete S.drafts[t.id]; c.blocks = (c.blocks || []).filter(x => x !== k); renderSheet();
  setTimeout(() => { const all = [...document.querySelectorAll("#overlay .ntblk textarea, #overlay .ntbox textarea, #overlay .ntbox input")]; const f = all[0]; if (f){ f.focus(); try { f.setSelectionRange(f.value.length, f.value.length); } catch (_) {} } else if (LP && LP.sheet && LP.blocks[0]) setCaret(bxOf(LP.blocks[0].id), 0); }, 30); });
document.addEventListener("keydown", e => { if (!LP || e.isComposing || e.keyCode === 229) return; const bx = evBx(e); if (!bx) return;
  { const mod0 = e.ctrlKey || e.metaKey; if (!bkRO() && crossSel() && (e.key === "Backspace" || e.key === "Delete" || e.key === "Enter" || (!mod0 && e.key && e.key.length === 1))){ if (e.key.length !== 1) e.preventDefault(); crossDel(); return; } } /* 여러 줄 선택을 지우거나 덮어쓴다 */
  const id = bx.dataset.b, i = bkIdx(id), b = LP.blocks[i]; if (!b) return; const mm = S.bkMenu;
  if (mm && mm.id === id){ const m = $(BKID().menu); if (e.key === "ArrowDown" || e.key === "ArrowUp"){ e.preventDefault(); mm.sel = (mm.sel + (e.key === "ArrowDown" ? 1 : -1) + mm.list.length) % mm.list.length; [...m.querySelectorAll("button")].forEach((x, k) => x.classList.toggle("on", k === mm.sel)); return; }
    if (e.key === "Enter"){ e.preventDefault(); bkPick(mm.list[mm.sel]); return; } if (e.key === "Escape"){ e.preventDefault(); bkMenuClose(); return; } }
  const mod = e.ctrlKey || e.metaKey, kk = (e.key || "").toLowerCase();
  if (LP.msel && (e.key === "Backspace" || e.key === "Delete")){ e.preventDefault(); mselDelete(); return; }
  if (LP.msel && !mod && e.key && e.key.length === 1){ mselDelete(); return; } /* 선택한 채로 글자를 치면 지우고 그 자리에 쓴다 */
  if (LP.msel && !(mod && /^[biuacx\\]$/.test(kk)) && !["Shift","Control","Meta","Alt"].includes(e.key)){ mselClear(); selBar(); } /* 여러 줄 선택 중 다른 키를 누르면 선택을 푼다 */
  if (mod && kk === "z"){ e.preventDefault(); bkUndo(e.shiftKey); return; }
  if (mod && kk === "y"){ e.preventDefault(); bkUndo(true); return; }
  if (mod && /^[biu]$/i.test(e.key)){ e.preventDefault(); bkFmt(e.key.toLowerCase()); return; }
  if (mod && e.key === "\\"){ e.preventDefault(); bkFmt("clear"); return; } /* 서식 지우기 */
  if (mod && e.altKey && /^Digit[0-3]$/.test(e.code)){ e.preventDefault(); const d = e.code.slice(-1); bkSetType(id, d === "0" ? "p" : "h" + d); return; } /* Ctrl+Alt+1~3 제목, 0 본문 */
  if (mod && e.shiftKey && /^Digit[789]$/.test(e.code)){ e.preventDefault(); bkSetType(id, {7:"ol", 8:"ul", 9:"todo"}[e.code.slice(-1)]); return; } /* Ctrl+Shift+7 번호, 8 글머리, 9 체크박스 */
  if (mod && e.key === "Enter" && b.t === "todo"){ e.preventDefault(); bkHist(); b.ck = !b.ck; bkRedraw(id, caretOff(bx)); bkSave(); return; } /* Ctrl+Enter 체크 */
  if (["Enter","Backspace","Delete","Tab"].includes(e.key) || (e.key.length === 1 && !mod && !LP._ht)) bkHist(); /* 구조가 바뀌거나 새로 치기 시작하기 직전 모습 */
  const off = caretOff(bx), len = bx.textContent.length, collapsed = getSelection().isCollapsed;
  if (e.key === "Enter" && !e.shiftKey){ e.preventDefault(); if (b.t === "code"){ document.execCommand("insertLineBreak"); return; } bkSync();
    if (!bkText(b).trim() && (["ul","ol","todo","quote","callout","toggle"].includes(b.t) || (b.t === "p" && b.ind))){ /* 빈 줄에서 Enter: 들여쓰기 한 칸 빼기(토글 밖으로) */ if (b.ind){ b.ind--; } else { b.t = "p"; delete b.c; } bkRedraw(id, 0); bkSave(); return; }
    const sel = getSelection(), r = sel.getRangeAt(0), tail = document.createRange(); tail.setStart(r.endContainer, r.endOffset); tail.setEnd(bx, bx.childNodes.length);
    const box = document.createElement("div"); box.appendChild(tail.extractContents()); b.h = bkSan(bx.innerHTML);
    const nb = {id:uid8(), t:["ul","ol","todo"].includes(b.t) ? b.t : "p", h:bkSan(box.innerHTML), ...(b.ind && ["ul","ol","todo","p"].includes(b.t) ? {ind:b.ind} : {})};
    if (b.t === "toggle"){ nb.ind = Math.min(3, (b.ind || 0) + 1); } /* 토글에서 Enter: 안쪽(한 칸 들여) 줄로 */
    if (b.fold){ b.fold = false; } LP.blocks.splice(i + 1, 0, nb); bkRedraw(nb.id, 0); bkSave(); return; }
  if (e.key === "Backspace" && collapsed && off === 0){ bkSync();
    if (b.ind){ e.preventDefault(); b.ind--; bkRedraw(id, 0); bkSave(); return; }
    if (b.t === "img"){ e.preventDefault(); bkHist(); const nx = LP.blocks[i + 1] || LP.blocks[i - 1]; LP.blocks.splice(i, 1); if (!LP.blocks.length) LP.blocks.push({id:uid8(), t:"p", h:""}); const f = nx && LP.blocks.includes(nx) ? nx : LP.blocks[0]; bkRedraw(f.id, 0); bkSave(); return; }
    if (b.t !== "p"){ e.preventDefault(); b.t = "p"; delete b.ck; delete b.c; delete b.fold; bkRedraw(id, 0); bkSave(); return; }
    if (i === 0 && LP.sheet){ e.preventDefault(); ntBodyBack(); return; }
    if (i > 0){ e.preventDefault(); const pv0 = LP.blocks[i - 1]; if (pv0.t === "divider" || pv0.t === "img"){ LP.blocks.splice(i - 1, 1); bkRedraw(id, 0); bkSave(); return; }
      const at = bkText(pv0).length; pv0.h = (pv0.h || "") + (b.h || ""); LP.blocks.splice(i, 1); bkRedraw(pv0.id, at); bkSave(); return; } }
  if (e.key === "Tab"){ e.preventDefault(); bkSync(); b.ind = Math.max(0, Math.min(3, (b.ind || 0) + (e.shiftKey ? -1 : 1))); bkRedraw(id, off); bkSave(); return; }
  const vis = k => { let j = i + k; while (LP.blocks[j] && document.querySelector(`#bk-${LP.blocks[j].id}.fhide`)) j += k; return LP.blocks[j]; };
  if (e.key === "ArrowUp" && off === 0 && vis(-1)){ e.preventDefault(); setCaret(bxOf(vis(-1).id)); return; }
  if (e.key === "ArrowDown" && off >= len && vis(1)){ e.preventDefault(); setCaret(bxOf(vis(1).id), 0); return; }
});
/* ---------- 첨부 파일: IndexedDB (기본 저장소 용량과 분리) ---------- */
const FDB = (() => { let p = null; const open = () => p || (p = new Promise((res, rej) => { if (typeof indexedDB === "undefined") return rej(new Error("이 브라우저는 파일 저장을 지원하지 않아요"));
  const r = indexedDB.open("quest-files", 1); r.onupgradeneeded = () => r.result.createObjectStore("f"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => { const t = db.transaction("f", mode), q = fn(t.objectStore("f")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error || new Error("파일 저장 실패")); t.onabort = () => rej(t.error || new Error("저장 공간이 부족해요")); }));
  return {put:(k, v) => tx("readwrite", s0 => s0.put(v, k)), get:k => tx("readonly", s0 => s0.get(k)), del:k => tx("readwrite", s0 => s0.delete(k)).catch(() => {})}; })();
const FURL = {};
const fileUrl = async id => FURL[id] || (FURL[id] = (async () => { const b = await FDB.get(id); return b ? URL.createObjectURL(b) : ""; })());
const fSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB";
const fKind = f => /^image\//.test(f.type || "") ? "img" : /pdf/.test(f.type) || /\.pdf$/i.test(f.name) ? "PDF" : /\.(docx?|rtf)$/i.test(f.name) ? "워드" : /\.(xlsx?|csv)$/i.test(f.name) ? "엑셀" : /\.(pptx?)$/i.test(f.name) ? "PPT" : /\.hwpx?$/i.test(f.name) ? "한글" : (f.name.split(".").pop() || "파일").toUpperCase().slice(0, 4);
const F_ACCEPT = "image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.hwp,.hwpx,.txt,.md,.rtf";
const fChip = (f, rm) => fKind(f) === "img" ? `<button class="fthumb" data-act="nt-file" data-v="${esc(f.id)}" aria-label="${esc(f.name)}"><img data-fid="${esc(f.id)}" alt="">${rm ? `<span class="frm" data-act="nf-rm" data-v="${esc(f.id)}" role="button" aria-label="첨부 삭제">×</span>` : ""}</button>`
  : `<button class="fchip" data-act="nt-file" data-v="${esc(f.id)}"><b>${esc(fKind(f))}</b><span>${esc(f.name)}</span><small>${fSize(num(f.size))}</small>${rm ? `<span class="frm" data-act="nf-rm" data-v="${esc(f.id)}" role="button" aria-label="첨부 삭제">×</span>` : ""}</button>`;
function hydrateFiles(){ document.querySelectorAll("img[data-fid]:not([src])").forEach(img => { img.src = ""; fileUrl(img.dataset.fid).then(u => { if (u) img.src = u; else img.closest(".fthumb")?.classList.add("missing"); }); }); }
new MutationObserver(() => { clearTimeout(hydrateFiles.t); hydrateFiles.t = setTimeout(hydrateFiles, 30); }).observe(document.body, {childList:true, subtree:true});
/* Opening an attachment: the stored MIME type is never handed to the browser. A blob URL shares this app's origin, so an HTML/SVG
   (or unlabelled, sniffed) file opened as a page could read every saved record. PDF and plain text open in a tab; the rest download. */
async function openFile(id){ const meta = mineOf("note").flatMap(n => n.files || []).concat((S.compose && S.compose.files) || []).find(x => x.id === id);
  const blob = await FDB.get(id).catch(() => null);
  if (!blob){ toast("파일을 찾을 수 없어요. 다른 기기나 브라우저에서 첨부한 파일일 수 있어요."); return; }
  if (meta && fKind(meta) === "img"){ openSheet({type:"fview", id, name:meta.name, back:S.compose && S.compose.type === "note" ? S.compose : null}); return; }
  const name = meta ? String(meta.name || "file") : "file", type = meta && fKind(meta) === "PDF" ? "application/pdf" : /\.(txt|md|csv)$/i.test(name) ? "text/plain;charset=utf-8" : "";
  const u = URL.createObjectURL(new Blob([blob], {type:type || "application/octet-stream"})); setTimeout(() => URL.revokeObjectURL(u), 60000);
  const a = document.createElement("a"); a.href = u; if (type){ a.target = "_blank"; a.rel = "noopener noreferrer"; } else a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); }
const F_MAX = 5, F_MB = 20, F_EXT = /\.(jpe?g|png|gif|webp|heic|heif|bmp|svg|pdf|docx?|xlsx?|csv|pptx?|hwpx?|txt|md|rtf)$/i;
function notice(t, lines){ if (S.compose && S.compose.type !== "confirm"){ preserveSheetDrafts(); S.parentSheet = S.compose; } S.compose = {type:"confirm", alert:true, t:esc(t), d:lines.map(esc).join("<br>"), ok:"확인"}; renderSheet(); }
async function addFiles(c, list){ const files = [...(list || [])]; c.files = c.files || []; c.newFiles = c.newFiles || []; const bad = [], big = [], over = [];
  for (const f of files){ if (!(F_EXT.test(f.name) || /^image\//.test(f.type))){ bad.push(f.name); continue; } if (f.size > F_MB * 1048576){ big.push(f.name); continue; } if (c.files.length >= F_MAX){ over.push(f.name); continue; }
    const id = "f" + uid8(); try { await FDB.put(id, f); } catch (e) { toast(esc(e.message || "파일을 저장하지 못했어요")); continue; }
    c.files.push({id, name:f.name.slice(0, 120), type:f.type || "", size:f.size}); c.newFiles.push(id); }
  const added = files.length - bad.length - big.length - over.length;
  if (S.compose === c){ preserveSheetDrafts(); renderSheet(); } else render();
  const msg = [];
  if (bad.length) msg.push(`첨부할 수 없는 형식이에요: ${bad.join(", ")}`, "PDF, 워드, 엑셀, PPT, 한글, 이미지, 텍스트 파일만 첨부할 수 있어요.");
  if (big.length) msg.push(`${F_MB}MB를 넘는 파일이에요: ${big.join(", ")}`);
  if (over.length) msg.push(`파일은 자료 하나에 ${F_MAX}개까지 첨부할 수 있어요. 첨부하지 못한 파일: ${over.join(", ")}`);
  if (msg.length) notice("일부 파일을 첨부하지 못했어요", msg); else if (added > 0) toast(`파일 ${added}개를 붙였어요`); }

/* ================= quest management (nav › 퀘스트) ================= */
const QM = () => S.qm || (S.qm = {tab:"goal", sel:[], q:""});
function viewQManage(){
  if (!hasProfile()) return viewToday();
  /* 퀘스트 화면 = 메인 퀘스트 | 일일 퀘스트 탭. 일일 퀘스트 관리(고치기·보관)는 여기서만 */
  if (QM().mode !== "tidy"){ const dq = S.qmTab === "daily";
    return `<div class="seg qmtop" role="group" aria-label="퀘스트 종류">${[["main","메인 퀘스트"],["daily","일일 퀘스트"]].map(([k,l]) => `<button data-act="qmtab" data-t="${k}" aria-pressed="${(k === "daily") === dq}">${l}</button>`).join("")}</div>` + (dq ? viewDaily() : viewPlan()); }
  return `<div class="plback"><button class="link" data-act="pl-mode" data-v="plan">${I.back}<span>퀘스트로 돌아가기</span></button></div>` + viewTidy();
}
/* next open task across a main quest and its sub quests */
/* 일일 퀘스트 달력: 작은 네모 한 달치. 한 날은 주황. 카드 안 달력을 누르면 올해 전체. */
function hMonth(q, ym, tap = false){ const [Y, M] = ym.split("-").map(Number), f = new Date(Y, M - 1, 1).getDay(), n = new Date(Y, M, 0).getDate(), t = today(), dn = q.done || {}, c0 = q.createdAt ? activityDate(q.createdAt) : "";
  const rep = qRepeat(q), rd = restDays(); /* 쉬는 날(반복에 없는 날·휴식일)은 빈 테두리 칸 */
  let c = ""; for (let i = 0; i < f; i++) c += `<i class="e"></i>`;
  let k = 0; for (let d = 1; d <= n; d++){ const ds = `${ym}-${pad(d)}`, on = !!dn[ds]; if (on) k++; c += `<i class="${on ? "on" : !occursOn(rep, ds) || rd[ds] ? "r" : ds > t || ds < c0 ? "fu" : ""}${ds === t ? " t" : ""}" title="${M}/${d}${on ? " 완료" : !occursOn(rep, ds) || rd[ds] ? " 쉬는 날" : ""}"></i>`; }
  if (tap){ /* 카드 안: 오른쪽에 이번 달 달성률. 하는 날(쉬는 날 빼고)만 센다. 오늘은 했을 때만 센다. */
    let a = 0, b = 0;
    for (let d = 1; d <= n; d++){ const ds = `${ym}-${pad(d)}`; if (ds > t || ds < c0) continue; if (dn[ds]){ a++; b++; } else if (ds < t && occursOn(rep, ds) && !rd[ds]) b++; }
    return `<div class="hmon tap" data-act="hyear" data-id="${q.id}" role="button" tabindex="0" aria-label="올해 기록 보기"><div class="hmh"><b>${M}월</b></div><div class="hmb"><div class="hmg">${c}</div><div class="hms"><b class="num">${b ? Math.round(a / b * 100) + "%" : "–"}</b><span>${a}/${b}일 달성</span></div></div></div>`; }
  return `<div class="hmon"><div class="hmh"><b>${M}월</b><span class="num">${k}일</span></div><div class="hmg">${c}</div></div>`; }
function dailyCard(q){
  const st = streakOf(q), lv = HLV[lvKey(q.lv)], t = today(), dn = !!(q.done || {})[t], sch = isSched(q, Date.now());
  const chip = dn ? `<span class="st">✓ 오늘 완료</span>` : sch ? `<span class="st plan">오늘 할 일</span>` : `<span class="st plan">오늘 쉬는 날</span>`;
  return `<section class="card pgc dqc" data-act="hedit" data-id="${q.id}" role="button" tabindex="0">
    <div class="pgtop">${chip}${hTimeOn(q, t) ? `<span class="st dd">${tmLabel(hTimeOn(q, t))}</span>` : ""}</div>
    <h3 class="dqh"><span>${esc(q.name)}</span><b class="fire num">🔥 ${st.cur}${streakUnit(q)}</b></h3>
    ${afterOf(q) || q.place ? `<p class="pgplan">${afterOf(q) ? `<span class="pmeta">${AFT}${esc(afterOf(q))}</span>` : ""}${q.place ? `<span class="pmeta">${PIN}${esc(q.place)}</span>` : ""}</p>` : ""}
    <div class="pgmeta"><span>${lv.e} ${esc(lv.n)}</span><span>${repeatLabel(q)}</span><span>최장 ${st.best}${streakUnit(q)} · 총 ${st.total}회</span></div>
    ${hMonth(q, t.slice(0, 7), true)}
  </section>`;
}
/* 일일 퀘스트 관리 페이지(#daily): 대시보드 일일 칩의 '관리'에서 들어온다. 예전 퀘스트 메뉴의 일일 탭과 같은 카드 + 보관 목록. */
function viewDaily(){
  if (!hasProfile()) return viewToday();
  const qs = chainSort(mineOf("quest").filter(q => q.active !== false).sort(habitOrder));
  const ar = mineOf("quest").filter(q => q.active === false).sort((a,b) => (a.createdAt||0) - (b.createdAt||0));
  return `<div class="subhead dqhead"><h2>일일 퀘스트 <span class="num">${qs.length}</span></h2><button class="btn soft sm" data-act="sheet" data-k="add" data-v="daily">+ 생성</button></div>${qs.length ? `<div class="plgrid qmgrid dqgrid">${qs.map(dailyCard).join("")}</div>` : `<p class="empty-row plempty">일일 퀘스트가 없어요.</p>`}
  <div class="subhead"><h2>보관 <span class="num">${ar.length}</span></h2></div><section class="card tight qlist plarch">${ar.map(q => { const st = streakOf(q); return `<div class="row"><span class="t tap" data-act="hedit" data-id="${q.id}" role="button" tabindex="0"><b>${esc(q.name)}</b><small>${[repeatLabel(q), `총 ${st.total}회`].join(" · ")}</small></span><button class="btn sec xs" data-act="unarch" data-id="${q.id}">보관 해제</button></div>`; }).join("") || `<p class="empty-row">보관한 일일 퀘스트가 없어요.</p>`}</section>`;
}
const plCard = g => pgCard(g).replace(/<div class="pgsubs">[\s\S]*?<\/div>\s*<\/section>$/, "</section>");
/* 퀘스트 메뉴: 메인 퀘스트만. 칩 전체/진행/예정/달성. 카드에 스테이지 표시 없음(스테이지는 상세 화면에서). 일일 퀘스트는 대시보드 일일 칩의 '관리'에서. */
/* 퀘스트 메뉴(모바일만): 카드 표지를 접고 펼 수 있다. 접은 목록은 이 기기에 저장. */
/* dash: 대시보드 퀘스트 카드(2026-12-21). PC는 펼친 채 시작(접은 상태는 퀘스트 메뉴와 같이 쓴다),
   휴대폰은 지금처럼 사진 없이 접힌 채 시작하고 펴면 사진이 보인다(편 목록 cvopenm) */
/* 퀘스트·스테이지 카드 사진은 접지 않고 늘 펼친 채(2026-12-23). PC 퀘스트 메뉴는 원래대로 그대로 둔다 */
function cvFoldQ(g, html, dash, pc){ if (WEB.matches && !dash && !pc) return html; const cv = coverHtml(g, {badge:false}); if (!cv || !html.includes(cv)) return html;
  return html.replace(cv, `<div class="cvwrap pgcv${dash ? " dbar" : ""}">${cv}</div>`); }
function viewPlan(){
  const all = goalsOf(S.me), Q = QM();
  const act = all.filter(g => g.status !== "done" && !isPlanned(g)).sort(gOrder), later = all.filter(g => g.status !== "done" && isPlanned(g)).sort(gOrder), done = all.filter(g => g.status === "done").sort((a,b) => (b.doneAt || 0) - (a.doneAt || 0));
  if (!["active", "later", "done"].includes(Q.ptab)) Q.ptab = "active"; /* 전체 탭은 없앴다: 진행이 기본 */
  const tab = Q.ptab, T = t => tab === t;
  /* 모바일은 위아래 한 줄씩, PC는 여러 줄 격자(.plgrid). 전체 칩의 달성은 최근 3개 + '달성 전체 보기'. */
  const sec = (t, list, extra = "", empty = "", more = "", btn = "", reo = false) => `<div class="subhead${btn ? " dqhead" : ""}"><h2>${t} <span class="num">${list.length}</span></h2>${btn}</div>${list.length || extra ? `<div class="plgrid qmgrid">${(more ? list.slice(0, 3) : list).map(g => ovLay(g, cvFoldQ(g, reo && S.canWrite ? plCard(g).replace('<section class="card pgc', `<section data-reo="${g.id}" class="card pgc`) : plCard(g)))).join("")}${extra}</div>${more}` : `<p class="empty-row plempty">${empty}</p>`}`;
  let h = `<div class="seg pltabs" role="group" aria-label="메인 퀘스트 상태" data-swipe>${[["active","진행",act.length],["later","예정",later.length],["done","달성",done.length]].map(([k,l,n]) => `<button data-act="pl-tab" data-v="${k}" aria-pressed="${tab===k}">${l} <span class="num">${n}</span></button>`).join("")}</div>`;
  const mkBtn = `<button class="btn soft sm" data-act="sheet" data-k="add" data-v="big">+ 생성</button>`;
  if (T("active")) h += sec("진행 중", act, "", "진행 중인 메인 퀘스트가 없어요.", "", mkBtn, true);
  if (T("later")) h += sec("예정", later, "", "예정 퀘스트가 없어요.", "", mkBtn, true);
  const cx = cxGoalsOf(S.me);
  if (T("done")) h += sec("달성", done, "", "달성한 퀘스트가 없어요.", "", mkBtn);
  if (tab === "done" && cx.length) h += sec("포기", cx);
  return h;
}
/* brain dump: pour every thought in, then sort each into main / sub / daily / task, or hide it */
const BD_KINDS = [["big","메인"],["sub","스테이지"],["task","미션"],["daily","일퀘"],["note","자료실"]];
const BD_GUIDE = [["act","실행해야 하는 일인가요?"],["big","몇 주 이상 걸리는 목표인가요?"],["task","한 번 하면 끝나나요?"],["daily","꾸준히 반복해야 하나요?"]];
function bdGuide(d){
  const steps = BD_GUIDE, st = (S.bdStep || {})[d.id] || 0, yn = (yes, no) => `<button class="btn xs" ${yes}>예</button><button class="btn sec xs" ${no}>아니요</button>`,
    prev = st === 9 ? 0 : st - 1,
    q = (n, of, t, yes, no) => `<div class="bdq">${st ? `<button class="bdqn bdback num" data-act="bd-step" data-id="${d.id}" data-v="${prev}" aria-label="이전 질문"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>${n}/${of}</button>` : `<span class="bdqn num">${n}/${of}</span>`}<div class="bdqt"><b>${t}</b></div><div class="bdqa">${yn(yes, no)}</div></div>`,
    ask = v => `data-act="bd-ask" data-id="${d.id}" data-v="${v}"`, step = v => `data-act="bd-step" data-id="${d.id}" data-v="${v}"`;
  /* 1 아니요 → 저장할 자료인가요? (예 자료실 / 아니요 버리기); 2~4 예 → 메인·미션·일일, 4 아니요 → 버리기 */
  if (st === 9) return q(2, 2, "저장할 자료인가요?", ask("note"), ask("drop"));
  const [k, t] = steps[Math.min(st, steps.length - 1)], i = steps.findIndex(x => x[0] === k);
  if (k === "act") return q(1, steps.length, t, step(1), step(9));
  return q(i + 1, steps.length, t, ask(k), i === steps.length - 1 ? ask("drop") : step(i + 1));
}
const BD_ON = true; /* 브레인 덤프: + 버튼(쓰기) 페이지에서 입력 · 목록 · 분류 */
/* 브레인 덤프 접기 모션(2026-12-26): 접으면 상자가 작아지며 '일정' 칩 옆 펴기 단추로 빨려 들어가고, 펴면 그 단추에서 상자가 커지며 나온다.
   움직임 줄이기 설정이면 모션 없이 바로 바뀐다 */
function bdMotion(fold, r0, ghost){
  try { if (matchMedia("(prefers-reduced-motion: reduce)").matches || !Element.prototype.animate) return; } catch { return; }
  requestAnimationFrame(() => {
    const btn = $(".cflt > .bdtog"), card = $(".cside .cbd");
    if (fold){ if (!ghost || !r0 || !btn) return; const b = btn.getBoundingClientRect();
      Object.assign(ghost.style, {position:"fixed", left:r0.left + "px", top:r0.top + "px", width:r0.width + "px", height:r0.height + "px", margin:"0", zIndex:"60", pointerEvents:"none", transformOrigin:"0 0", overflow:"hidden"});
      ghost.removeAttribute("aria-label"); ghost.setAttribute("aria-hidden", "true"); document.body.appendChild(ghost);
      const sx = b.width / r0.width, sy = b.height / r0.height, dx = b.left - r0.left, dy = b.top - r0.top;
      btn.style.opacity = "0";
      const a = ghost.animate([{transform:"translate(0,0) scale(1,1)", opacity:1, borderRadius:"16px"}, {transform:`translate(${dx}px,${dy}px) scale(${sx},${sy})`, opacity:.6, borderRadius:"999px"}], {duration:300, easing:"cubic-bezier(.45,0,.55,1)"});
      a.onfinish = a.oncancel = () => { ghost.remove(); btn.style.opacity = ""; btn.animate([{transform:"scale(.6)"}, {transform:"scale(1.12)"}, {transform:"scale(1)"}], {duration:240, easing:"ease-out"}); };
    } else { if (!card) return; const c = card.getBoundingClientRect(); const from = window.__bdBtnRect;
      const src = from || {left:c.left, top:c.top, width:36, height:36};
      card.style.transformOrigin = "0 0";
      card.animate([{transform:`translate(${src.left - c.left}px,${src.top - c.top}px) scale(${src.width / c.width},${src.height / c.height})`, opacity:.35}, {transform:"translate(0,0) scale(1,1)", opacity:1}], {duration:340, easing:"cubic-bezier(.2,0,0,1)"});
    }
  });
}
const bdRow = d => `<div class="bdr" data-id="${d.id}"><span>${esc(d.text)}</span><button class="btn sec xs" data-act="bd-sort" data-id="${d.id}">분류</button>${S.armed === "bx"+d.id ? `<button class="btn xs bdxa" data-act="bd-rm" data-id="${d.id}">삭제</button>` : `<button class="bdx" data-act="bd-rm" data-id="${d.id}" aria-label="삭제"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-12M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7"/></svg></button>`}</div>`;
function bdSortSheet(c){
  const d = S.mine[c.id]; if (!d){ return sheetWrap("분류하기", "", `<p class="empty-row">이미 처리한 생각이에요.</p>`); }
  return sheetWrap("분류하기", "", `<p class="bdtext">${esc(d.text)}</p>${bdGuide(d)}
    <div class="bdact"><span class="bdal">바로 보내기</span>${BD_KINDS.map(([k,l]) => `<button class="btn sec xs" data-act="bd-send" data-id="${d.id}" data-v="${k}">${l}</button>`).join("")}</div>
    <button class="link danger ntdel" data-act="bd-del" data-id="${d.id}">${S.armed === "bd"+d.id ? "한 번 더 누르면 삭제돼요" : "삭제"}</button>`);
}
function bdSend(id, v){ const d = S.mine[id]; if (!d || !canAct()) return;
      if (v === "task"){ S.drafts["ta-name"] = d.text; openSheet({type:"taskadd", lv:"normal", due:today(), time:"", period:"", projectId:null, dumpId:id}); return; }
      /* 자료로 분류하면 메모로 바로 담아 자료실 '정리 전'에 둔다(종류는 나중에 정함) */
      if (v === "note"){ const now = Date.now(); run(async () => { await api.putMine("nt" + uid8(), {kind:"note", cat:"memo", unsorted:true, f:{title:d.text}, files:[], area:null, projectId:null, createdAt:now, updatedAt:now}); await api.delMine(id); }, () => { closeSheet(); toast("자료실 '분류'로 옮겼어요"); }); return; }
      S.drafts["ad-name"] = d.text;
      if (v === "daily") return openSheet({type:"add", kind:"daily", more:true, lv:"normal", hlv:"easy", days:[0,1,2,3,4,5,6], rpt:"", due:"", period:"", projectId:null, parentId:null, unit:null, area:[], dumpId:id});
      return openSheet({type:"add", kind:v, more:true, lv:"normal", hlv:"easy", days:[0,1,2,3,4,5,6], due:"", period:"", projectId:null, parentId:null, unit:null, dumpId:id}); }
function bdDrop(id){ if (!S.mine[id]) return; run(() => api.delMine(id), () => { if (S.compose && S.compose.type === "bdsort") closeSheet(); toast("필요 없는 생각을 덜어 냈어요"); }); }
const bdAdd = text => { const lines = String(text || "").split(/\r?\n/).map(x => x.trim()).filter(Boolean); if (!lines.length) return false;
  const at = Date.now(); run(async () => { let i = 0; for (const t of lines) await api.putMine("bd"+uid8()+(i), {kind:"dump", text:t.slice(0,200), hidden:false, createdAt:at+(i++)}); }, () => { delete S.drafts["bd-in"]; const el = $("#bd-in"); if (el) el.value = ""; if (lines.length > 1) toast(`${lines.length}개를 털어 넣었어요`); }); return true; };
const dumpDone = c => { if (c && c.dumpId && S.mine[c.dumpId]) api.delMine(c.dumpId).then(schedule, () => {}); };
/* guided main quest → sub quests → first task → daily quest, in the app's own sheet */
const pv = id => { const el = document.getElementById(id); return String((el && el.value != null ? el.value : S.drafts[id]) || ""); };
function viewTidy(){
  const Q = QM(), sel = new Set(Q.sel), tab = Q.tab, q = (Q.q || "").trim().toLowerCase(), t = today();
  const match = (...xs) => !q || xs.some(x => String(x || "").toLowerCase().includes(q));
  const row = (id, kind, title, sub, cls = "") => `<div class="row qmrow ${sel.has(id) ? "on" : ""} ${cls}"><button class="check ${sel.has(id) ? "on" : ""}" data-act="qm-sel" data-id="${esc(id)}" aria-pressed="${sel.has(id)}" aria-label="${esc(title)} 선택">${I.check}</button><span class="t tap" data-act="qm-open" data-id="${esc(id)}" data-k="${kind}" role="button" tabindex="0"><b>${esc(title)}</b>${sub ? `<small>${sub}</small>` : ""}</span>${I.chev}</div>`;
  const group = (title, list, render) => { if (!list.length) return ""; const ids = list.map(x => x.id), all = ids.every(id => sel.has(id));
    return `<section class="card tight qmgrp"><div class="qmgh"><b>${title} <span class="num">${list.length}</span></b><button class="link" data-act="qm-all" data-ids="${esc(ids.join(","))}">${all ? "선택 해제" : "전체 선택"}</button></div>${list.map(render).join("")}</section>`; };
  let h = `<div class="seg" role="group" aria-label="퀘스트 종류">${[["goal","메인·스테이지"],["daily","일일"],["task","미션"]].map(([k,l]) => `<button data-act="qm-tab" data-v="${k}" aria-pressed="${tab===k}">${l}</button>`).join("")}</div>
    <div class="qmsearch"><input type="text" id="qm-q" placeholder="이름으로 찾기" value="${esc(Q.q || "")}" aria-label="퀘스트 이름으로 찾기"></div>`;
  if (tab === "goal"){
    const ps = Object.values(S.projects).filter(p => !isCx(p) && p.owner === S.me && match(p.title, p.parentId && S.projects[p.parentId] && S.projects[p.parentId].title));
    const ord = l => l.sort((a,b) => (!!a.parentId - !!b.parentId) || gOrder(a,b));
    const meta = p => { const par = p.parentId && S.projects[p.parentId], pr = goalProgress(p); return [p.parentId ? `🔗 스테이지${par ? ` · ${esc(par.title)}` : ""}` : "🎯 메인", p.end && p.status !== "done" ? dday(p.end) : "", `미션 ${pr.done}/${pr.total}`].filter(Boolean).join(" · "); };
    const r = p => row(p.id, "goal", p.title, meta(p));
    h += group("진행 중", ord(ps.filter(p => p.status !== "done" && !isPlanned(p))), r) + group("예정", ord(ps.filter(isPlanned)), r) + group("🏆 달성", ord(ps.filter(p => p.status === "done")), r);
    if (!ps.length) h += `<div class="card empty">${q ? "찾는 퀘스트가 없어요." : "아직 메인·스테이지가 없어요."}</div>`;
  } else if (tab === "daily"){
    const qs = mineOf("quest").filter(x => match(x.name)).sort((a,b) => (a.createdAt||0) - (b.createdAt||0));
    const r = x => { const st = streakOf(x); return row(x.id, "daily", x.name, `${repeatLabel(x)} · 🔥 ${st.cur}${streakUnit(x)} · 총 ${st.total}회`); };
    h += group("진행 중", qs.filter(x => x.active !== false), r) + group("보관", qs.filter(x => x.active === false), r);
    if (!qs.length) h += `<div class="card empty">${q ? "찾는 일일 퀘스트가 없어요." : "일일 퀘스트가 없어요."}</div>`;
  } else {
    const ms = mineOf("mission").filter(m => match(m.name, m.projectId && S.projects[m.projectId] && S.projects[m.projectId].title));
    const due = m => dueOf(m) || "";
    const srt = l => l.sort((a,b) => (due(a) || "9") < (due(b) || "9") ? -1 : (due(a) || "9") > (due(b) || "9") ? 1 : (a.time || "99") < (b.time || "99") ? -1 : 1);
    const meta = m => { const pj = m.projectId && S.projects[m.projectId], d = m.done ? activityDate(m.doneAt) : due(m);
      return [d ? (d === t ? "오늘" : fmtD(d)) + (m.done ? " 완료" : "") : (m.done ? "완료" : "날짜 없음"), m.time && !m.done ? tmLabel(m.time) : "", pj ? esc(goalLabel(pj)) : "", lateDays(m) ? `${lateDays(m)}일째 미룸` : ""].filter(Boolean).join(" · "); };
    const r = m => row(m.id, "task", m.name, meta(m), m.done ? "done" : "");
    const open = ms.filter(m => !m.done);
    h += group("지난·미룬 미션", srt(open.filter(m => (due(m) && due(m) < t) || (m.origDue && m.origDue < t))), r)
      + group("오늘", srt(open.filter(m => due(m) === t && !(m.origDue && m.origDue < t))), r)
      + group("다가오는", srt(open.filter(m => due(m) > t)), r)
      + group("날짜 없음", open.filter(m => !due(m)), r)
      + group("완료", ms.filter(m => m.done).sort((a,b) => (b.doneAt||0) - (a.doneAt||0)), r);
    if (!ms.length) h += `<div class="card empty">${q ? "찾는 미션이 없어요." : "아직 미션이 없어요."}</div>`;
  }
  if (sel.size){
    const acts = tab === "goal" ? [["active","▶ 진행 중으로"],["planned","예정으로 돌리기"],["del","삭제"]] : tab === "daily" ? [["arch","보관"],["unarch","보관 해제"],["del","삭제"]] : [["today","오늘로"],["tomorrow","내일로"],["del","삭제"]];
    h += `<div class="qmbar" role="toolbar" aria-label="선택한 항목"><span class="num"><b>${sel.size}</b>개 선택</span><span class="qmacts">${acts.map(([k,l]) => `<button class="btn sm ${k === "del" ? "qmdel" : "sec"}" data-act="qm-do" data-v="${k}">${l}</button>`).join("")}<button class="link" data-act="qm-clear">취소</button></span></div>`;
  }
  return h;
}
function qmDo(v){
  const Q = QM(), ids = Q.sel.slice(), t = today(), done = msg => { Q.sel = []; toast(msg); };
  if (!ids.length) return;
  if (Q.tab === "goal"){
    const ps = ids.map(id => S.projects[id]).filter(Boolean);
    if (v === "del") return ask({t:`퀘스트 ${ps.length}개를 삭제할까요?`, d:"메인 퀘스트를 지우면 아래 스테이지와 연결된 미션도 함께 삭제돼요. 되돌릴 수 없어요.", ok:"삭제"}, () => run(async () => {
      const all = new Set(); for (const p of ps){ all.add(p.id); if (!p.parentId) subsOf(p.id).forEach(x => all.add(x.id)); }
      for (const m of mineOf("mission").filter(m => all.has(m.projectId))) await api.delMine(m.id);
      for (const id of [...all].sort((a,b) => !!(S.projects[b] && S.projects[b].parentId) - !!(S.projects[a] && S.projects[a].parentId))) if (S.projects[id]) await api.delProject(id);
    }, () => done(`퀘스트 ${all0(ps)}개를 삭제했어요`)));
    const tgt = ps.filter(p => p.status !== "done" && (v === "planned" ? !isPlanned(p) : isPlanned(p)));
    if (!tgt.length){ done(ps.some(p => p.status === "done") ? "달성한 퀘스트는 상태를 바꿀 수 없어요" : "이미 그 상태예요"); schedule(); return; }
    return run(async () => { for (const p of tgt){ const doc = {...p, status:v === "planned" ? "planned" : "active", ...(v === "planned" ? {} : {start:t})}; delete doc.id; await api.putProject(p.id, doc); } }, () => done(`${tgt.length}개를 ${v === "planned" ? "예정으로" : "진행 중으로"} 바꿨어요`));
  }
  if (Q.tab === "daily"){
    const qs = ids.map(id => S.mine[id]).filter(Boolean);
    if (v === "del") return ask({t:`일일 퀘스트 ${qs.length}개를 삭제할까요?`, d:"연속 기록도 함께 사라져요. 되돌릴 수 없어요.", ok:"삭제"}, () => run(async () => { for (const x of qs) await api.delMine(x.id); }, () => done(`일일 퀘스트 ${qs.length}개를 삭제했어요`)));
    const on = v === "unarch";
    return run(async () => { for (const x of qs) if ((x.active !== false) !== on) await api.putMine(x.id, {...x, active:on}); }, () => done(on ? "보관을 해제했어요" : "보관했어요"));
  }
  const ms = ids.map(id => S.mine[id]).filter(Boolean), pjs = new Set(ms.map(m => m.projectId).filter(Boolean));
  if (v === "del") return ask({t:`미션 ${ms.length}개를 삭제할까요?`, d:"되돌릴 수 없어요.", ok:"삭제"}, () => run(async () => { for (const m of ms) await api.delMine(m.id); }, () => { done(`미션 ${ms.length}개를 삭제했어요`); pjs.forEach(syncProgress); }));
  const d = v === "today" ? t : tomorrow(), open = ms.filter(m => !m.done);
  if (!open.length){ done("완료한 미션은 옮길 수 없어요"); schedule(); return; }
  return run(async () => { for (const m of open){ const nm = {...m, due:d, period:""}; delete nm.origDue; if (!nm.time) nm.time = "09:00"; await api.putMine(m.id, nm); } }, () => done(`미션 ${open.length}개를 ${d === t ? "오늘" : "내일"}로 옮겼어요`));
}
const all0 = l => l.length;

/* ================= settings ================= */
const sw = (act, on0, extra = "") => `<button class="sw ${on0 ? "on" : ""}" data-act="${act}" ${extra} role="switch" aria-checked="${on0}"><i></i></button>`;
/* 본판 설정: 계정 · 화면 · 알림 · 개인정보 보호 · 데이터 · 정보, 맨 아래 회원 탈퇴. */
/* 알림: 시간을 정한 일퀘·미션·일정을 미리 알림 시각에 알린다. 지금은 설정만 저장하고(계정에), 앱스토어 앱이 나오면 그 설정대로 앱 알림이 간다 */
const PUSH_LEADS = [[0,"정시"],[5,"5분 전"],[10,"10분 전"],[30,"30분 전"],[60,"1시간 전"]];
const pushRows = st => `<div class="row"><span class="t"><b>푸시 알림</b></span>${sw("pushtog", st.push)}</div>
    
    <div class="rowdiv"></div>`;
const notifSection = st => `<p class="sect3">알림</p><section class="card tight">${pushRows(st)}${[["like","좋아요","내 글과 답글에 좋아요를 눌렀을 때"],["reply","답글","내 글에 답글이 달렸을 때"],["follow","팔로우","새 팔로워가 생겼을 때"]].map(([k,l,d]) => `<div class="row"><span class="t"><b>${l}</b></span>${sw("setn", st.notif[k], `data-k="${k}"`)}</div>`).join("")}</section>`;
/* Q-M24: 펼치면 0명일 때도 빈 상태를 보인다 */
const blkRows = st => st.blocked.length ? st.blocked.map(u => `<div class="row nested">${av(u, 36, false)}<span class="t"><b>${esc(nameOf(u))}</b></span><button class="btn sec xs" data-act="unblock" data-u="${esc(u)}">차단 해제</button></div>`).join("") : `<p class="empty-row nested">차단한 계정이 없어요</p>`;
const LOCK = `<svg class="lockic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
const privacySection = (st, me) => `<p class="sect3">개인정보 보호</p><section class="card tight">
    <div class="row"><span class="t"><b>계정 비공개</b><small>${community ? "내가 수락한 팔로워만 내 스토리를 볼 수 있어요" : "팔로워만 내 스토리를 볼 수 있어요"}</small></span>${sw("setpriv", !!me.private)}</div>
    <button class="row" data-act="toggle" data-k="blk" aria-expanded="${!!S.openBlk}"><span class="t"><b>차단한 계정</b><small>${st.blocked.length ? `${st.blocked.length}명` : "없음"}</small></span><span class="chev2 ${S.openBlk?"open":""}">${I.chev}</span></button>
    ${S.openBlk ? blkRows(st) : ""}
    <div class="row" style="flex-wrap:wrap"><span class="t"><b>숨길 단어</b></span></div>
    <form class="addline" data-form="hide" style="padding-top:0"><input type="text" id="set-hide" placeholder="단어 입력 후 추가" value="${D("set-hide")}" aria-label="숨길 단어"><button class="btn sm sec" type="submit">추가</button></form>
    ${st.hidden.length ? `<div class="chips" style="padding:0 20px 14px">${st.hidden.map((w,i) => `<button class="chip" data-act="unhide" data-i="${i}">${esc(w)} ✕</button>`).join("")}</div>` : ""}</section>`;
const acctName = () => (account && account.email) || (handleOf(S.me) || "아이디를 불러오는 중");
function viewSettings(){
  if (!hasProfile()) return viewToday();
  if (TRIAL) return viewSettingsTrial();
  const th = LS.get("theme", "system"), contact = safeUrl(LEGAL_META.contactUrl), st = getSet(), me = prof(S.me);
  let h = `<p class="sect3">계정</p><section class="card tight">
    ${account ? `<div class="row"><span class="t"><b>${esc(acctName())}</b><small>로그인 중</small></span></div>` : ""}
    ${account ? `<button class="row" data-act="acct-logout"><span class="t"><b>로그아웃</b></span>${I.chev}</button>` : ""}</section>`;
  h += `<p class="sect3">화면</p><section class="card tight"><div class="row setmode"><span class="t"><b>화면 모드</b></span><div class="seg sm">${[["system","시스템"],["light","라이트"],["dark","다크"]].map(([k,l]) => `<button data-act="theme" data-v="${k}" aria-pressed="${th===k}">${l}</button>`).join("")}</div></div>
    <div class="row setacc"><span class="t"><b>테마 색</b><small>${ACCENTS.find(a => a[0] === accentNow())[1]}</small></span><div class="acsw" role="group" aria-label="테마 색">${ACCENTS.map(([k, l, c, cd]) => `<button data-act="accent" data-v="${k}" aria-pressed="${accentNow() === k}" aria-label="${l}" title="${l}" style="--cl:${c};--cd:${cd}"></button>`).join("")}</div></div>
    <button class="row" data-act="navedit"><span class="t"><b>메뉴 편집</b><small>${navShown().slice(0, NAV_BAR).map(h0 => NAV[h0][0]).join(" · ")}</small></span>${I.chev}</button></section>`;
  h += notifSection(st) + privacySection(st, me);
  /* Q-M25: 데이터 카드에는 저장·불러오기만. 삭제·탈퇴는 맨 아래 따로(위험 구역) */
  h += `<p class="sect3 setgap">데이터</p><section class="card tight">
    <button class="row" data-act="bkexp-ask"><span class="t"><b>기록 파일로 저장</b></span>${I.chev}</button>
    <button class="row" data-act="bkimp"><span class="t"><b>파일에서 기록 불러오기</b><small>${account ? "계정의 기록이 파일 내용으로 바뀌어요" : "지금 기록이 파일 내용으로 바뀌어요"}</small></span>${I.chev}</button></section>`;
  h += `<p class="sect3">정보</p><section class="card tight"><div class="row"><span class="t"><b>앱 버전</b><small>${APP_VERSION}</small></span></div>
    <button class="row" data-act="sheet" data-k="terms"><span class="t"><b>이용약관</b></span>${I.chev}</button><button class="row" data-act="sheet" data-k="privacy"><span class="t"><b>개인정보 처리방침</b></span>${I.chev}</button><button class="row" data-act="sheet" data-k="policy"><span class="t"><b>커뮤니티 운영정책</b></span>${I.chev}</button>
    <button class="row" data-act="sheet" data-k="help"><span class="t"><b>도움말</b></span>${I.chev}</button><button class="row" data-act="fg-on"><span class="t"><b>시작 가이드 다시 보기</b></span>${I.chev}</button><button class="row" data-act="tour-again"><span class="t"><b>튜토리얼 다시 보기</b></span>${I.chev}</button>
    ${contact ? `<a class="row" href="${esc(contact)}" target="_blank" rel="noopener noreferrer"><span class="t"><b>문의하기</b></span>${I.chev}</a>` : `<a class="row" href="mailto:${esc(LEGAL_META.email)}"><span class="t"><b>문의하기</b><small>${esc(LEGAL_META.email)}</small></span>${I.chev}</a>`}
    <button class="row" data-act="sheet" data-k="oss"><span class="t"><b>오픈소스 라이선스</b></span>${I.chev}</button></section>`;
  h += `<p class="sect3 setgap danger-h">데이터 삭제</p><section class="card tight dangerzone">
    <button class="row" data-act="bkreset-ask"><span class="t"><b class="warn-t">기록 전체 삭제</b><small>기록과 커뮤니티·랭킹 기록을 지워요. 계정은 그대로예요.</small></span>${I.chev}</button>
    ${account ? `<button class="row" data-act="acct-delete"><span class="t"><b class="warn-t">회원 탈퇴</b><small>계정과 모든 기록을 지워요.</small></span>${I.chev}</button>` : ""}</section>`;
  return h;
}
function viewSettingsTrial(){
  if (!hasProfile()) return viewToday();
  const st = getSet(), th = LS.get("theme", "system");
  let h = `<p class="sect3">계정</p><section class="card tight">
    <button class="row" data-act="sheet" data-k="profile"><span class="t"><b>프로필 편집</b></span>${I.chev}</button>
    </section>`;
  if (!TRIAL) h += `<p class="sect3">알림</p><section class="card tight">${[["like","좋아요","내 글과 답글에 좋아요를 눌렀을 때"],["reply","답글","내 글에 답글이 달렸을 때"],["follow","팔로우","새 팔로워가 생겼을 때"]].map(([k,l,d]) => `<div class="row"><span class="t"><b>${l}</b></span>${sw("setn", st.notif[k], `data-k="${k}"`)}</div>`).join("")}</section>`;
  h += `<p class="sect3">메뉴</p><section class="card tight"><button class="row" data-act="navedit"><span class="t"><b>메뉴 편집</b><small>${navShown().slice(0, NAV_BAR).map(h0 => NAV[h0][0]).join(" · ")}</small></span>${I.chev}</button></section>`;
  h += `<p class="sect3">도움말</p><section class="card tight"><button class="row" data-act="tour-again"><span class="t"><b>튜토리얼 다시 보기</b></span>${I.chev}</button></section>`;
  h += `<p class="sect3">화면</p><section class="card"><div class="ch" style="margin-bottom:10px"><h2 style="font-size:16px">화면 모드</h2></div><div class="seg sm">${[["system","시스템"],["light","라이트"],["dark","다크"]].map(([k,l]) => `<button data-act="theme" data-v="${k}" aria-pressed="${th===k}">${l}</button>`).join("")}</div><div class="ch" style="margin:16px 0 10px"><h2 style="font-size:16px">테마 색</h2></div><div class="acsw" role="group" aria-label="테마 색">${ACCENTS.map(([k, l, c, cd]) => `<button data-act="accent" data-v="${k}" aria-pressed="${accentNow() === k}" aria-label="${l}" title="${l}" style="--cl:${c};--cd:${cd}"></button>`).join("")}</div></section>`;
  if (!TRIAL) h += `<p class="sect3">개인정보 보호</p><section class="card tight">
    <button class="row" data-act="toggle" data-k="blk" aria-expanded="${!!S.openBlk}"><span class="t"><b>차단한 계정</b><small>${st.blocked.length ? `${st.blocked.length}명` : "없음"}</small></span><span class="chev2 ${S.openBlk?"open":""}">${I.chev}</span></button>
    ${S.openBlk ? blkRows(st) : ""}
    <div class="row" style="flex-wrap:wrap"><span class="t"><b>숨길 단어</b></span></div>
    <form class="addline" data-form="hide" style="padding-top:0"><input type="text" id="set-hide" placeholder="단어 입력 후 추가" value="${D("set-hide")}" aria-label="숨길 단어"><button class="btn sm sec" type="submit">추가</button></form>
    ${st.hidden.length ? `<div class="chips" style="padding:0 20px 14px">${st.hidden.map((w,i) => `<button class="chip" data-act="unhide" data-i="${i}">${esc(w)} ✕</button>`).join("")}</div>` : ""}</section>`;
  if (account) h += `<p class="sect3">로그인</p><section class="card tight"><div class="row"><span class="t"><b>${esc(acctName())}</b><small>로그인한 계정</small></span></div>
    <button class="row" data-act="acct-logout"><span class="t"><b>로그아웃</b><small>이 기기에서 로그아웃하고 기기의 기록 사본을 지워요</small></span>${I.chev}</button>
    <button class="row" data-act="acct-delete"><span class="t"><b class="warn-t">회원 탈퇴</b><small>계정과 서버의 모든 기록을 지워요</small></span>${I.chev}</button></section>`;
  h += `<p class="sect3">데이터</p><section class="card tight">
    <button class="row" data-act="bkexp"><span class="t"><b>백업 내보내기</b><small>${!TRIAL ? "지금까지 기록을 JSON 파일로 저장" : LS.get("lastBackup", 0) ? `마지막 백업 ${fmtD(koreaDate(LS.get("lastBackup", 0)))}` : "아직 백업한 적이 없어요"}</small></span>${I.chev}</button>
    <button class="row" data-act="bkimp"><span class="t"><b>백업 불러오기</b></span>${I.chev}</button>
    <button class="row" data-act="bkreset"><span class="t"><b>전체 초기화</b><small>모든 기록을 지우고 처음부터</small></span>${I.chev}</button></section>`;
  h += `<p class="sect3">정보</p><section class="card tight">${TRIAL ? `<div class="row"><span class="t"><b>체험판</b><small>기록은 이 기기의 이 브라우저에만 저장돼요</small></span></div>` : `<div class="row"><span class="t"><b>저장 위치</b><small>${account ? "계정에 저장돼 여러 기기에서 이어서 쓸 수 있어요" : "기록은 이 기기의 이 브라우저에만 저장돼요"}</small></span></div>`}<div class="row"><span class="t"><b>앱 버전</b><small>${APP_VERSION}</small></span></div>${TRIAL ? "" : `<button class="row" data-act="sheet" data-k="terms"><span class="t"><b>이용약관</b></span>${I.chev}</button><button class="row" data-act="sheet" data-k="privacy"><span class="t"><b>개인정보 처리방침</b></span>${I.chev}</button>${safeUrl(LEGAL_META.contactUrl) ? `<a class="row" href="${esc(safeUrl(LEGAL_META.contactUrl))}" target="_blank" rel="noopener noreferrer"><span class="t"><b>문의하기</b></span>${I.chev}</a>` : `<div class="row"><span class="t"><b>문의하기</b><small>카카오톡 오픈채팅 · 준비 중</small></span></div>`}`}<button class="row" data-act="sheet" data-k="oss"><span class="t"><b>오픈소스 라이선스</b></span>${I.chev}</button></section>`;
  return h;
}

/* ================= shop ================= */
/* 상점 탭(2026-11-30): 보상(안에서 하고 싶은 것 · 갖고 싶은 것) · 아이템(캐릭터 옷·소품, 그림이 생기면 연다) · 구매 내역.
   보상 종류 키는 그대로: do = 하고 싶은 것, get = 갖고 싶은 것. 예전 보상(종류 없음)은 하고 싶은 것으로 본다. */
const RTYPES = [["do","하고 싶은 것","예: 영화 보기"],["get","갖고 싶은 것","예: 새 운동화"]];
const rType = r => r && r.rt === "get" ? "get" : "do";
/* 미션 완료 켜고 끄기(2026-12-21): 지난날 완료한 미션을 취소했다가 다시 완료하면 원래 완료한 날로 되돌린다
   (오늘 미션 목록에 새로 끼지 않게). 취소할 때 원래 완료 시각을 wasDoneAt에 남겨 둔다. 오늘 완료했던 것은 그대로 오늘 */
function missionDone(cur, nd){
  const d = {...cur, done:nd};
  if (nd){ const w = cur.wasDoneAt; d.doneAt = Number.isFinite(w) && dk(w) < today() ? w : Date.now(); delete d.wasDoneAt; }
  else { d.doneAt = null; if (Number.isFinite(cur.doneAt)) d.wasDoneAt = cur.doneAt; else delete d.wasDoneAt; }
  return d;
}
const GIFT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8c-1.5-3-5-3-5-1s3 1 5 1c2 0 5 1 5-1s-3.5-2-5 1"/></svg>`;
function viewShop(){
  if(!hasProfile())return viewToday();const q=economySummary(S);
  /* 상점(2026-12-21 새 디자인): 내 코인 숫자 + 보상 추가, 밑줄 탭(하고 싶은 것·갖고 싶은 것), 보상은 PC 카드 · 휴대폰 목록(같은 마크업, CSS로 바꾼다).
     살 수 있으면 받기, 모자라면 남은 코인만. 1회 보상을 이미 받았으면 받은 날 */
  if(S.shopTab==="do"||S.shopTab==="get"){S.rwSub=S.shopTab;}
  /* 반복이 아닌 보상은 구매하면 '구매 내역' 탭으로 옮긴다(2026-12-22) */
  const buys = r => Object.values((S.economy&&S.economy.purchases)||{}).filter(p=>p.rewardId===r.id&&p.state!=='cancelled').sort((a,b)=>(a.at||0)-(b.at||0)), doneOnce = r => r.repeat==='once' && buys(r).length > 0;
  /* 구매 내역(2026-12-23): 반복 보상도 산 때마다 한 줄씩, 최근 산 것이 위 */
  const tab=S.rwSub==="get"||S.rwSub==="hist"?S.rwSub:"do", list=tab==="hist" ? /* 구매 내역(2026-12-26): 보상을 지워도 구매 때 남긴 이름·가격·사진으로 계속 보인다 */ Object.values((S.economy&&S.economy.purchases)||{}).filter(p=>p.state!=='cancelled'&&p.kind!=='style'&&p.rewardId&&(!S.mine[p.rewardId]||S.mine[p.rewardId].kind==='reward')).sort((a,b)=>(b.at||0)-(a.at||0)).map(p=>S.mine[p.rewardId] ? ({...S.mine[p.rewardId], id:p.rewardId, _buy:p}) : ({id:p.rewardId, kind:'reward', name:p.name||'보상', cost:p.cost, img:p.img||null, _buy:p, _gone:true})) : mineOf('reward').filter(r=>rType(r)===tab&&!doneOnce(r)).sort((a,b)=>priceOf(a)-priceOf(b));
  let h=`<div class="sx"><div class="sxhd"><div class="sxco"><span>내 코인</span><b class="num">${COIN_SVG}${fmt(q.gold)}</b></div><button type="button" class="sxadd" data-act="sheet" data-k="reward" data-v="${tab}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>보상</button></div>
    <div class="sxtab" role="group" aria-label="보상 종류" data-swipe>${[...RTYPES,["hist","구매 내역"]].map(([k,l])=>`<button data-act="rwsub" data-v="${k}" aria-pressed="${tab===k}">${l}</button>`).join("")}</div>`;
  h+=`<div class="sxls">${list.map(r=>{
    const bought = Object.values((S.economy&&S.economy.purchases)||{}).filter(p=>p.rewardId===r.id&&p.state!=='cancelled').sort((a,b)=>(a.at||0)-(b.at||0)), once = r.repeat==='once', img = r.img && (r.img.startsWith('data:') ? r.img : mediaSrc(r.img)), d0 = r._buy ? pd(koreaDate(r._buy.at || Date.now())) : once && bought.length ? pd(koreaDate(bought[0].at || Date.now())) : null, pr = r._buy && num(r._buy.cost) ? num(r._buy.cost) : priceOf(r);
    const act = d0 ? `<span class="sxst">구매 · ${d0.getMonth()+1}/${d0.getDate()}</span>` : q.gold >= pr ? `<button class="sxbuy" data-act="buy" data-id="${esc(r.id)}">구매</button>` : `<span class="sxst">${fmt(pr - q.gold)} 남음</span>`;
    return `<div class="sxi${!d0 && q.gold < pr ? " lo" : ""}${r._gone ? " gone" : ""}"${r._gone ? "" : ` data-act="redit" data-id="${esc(r.id)}" role="button" tabindex="0" aria-label="${esc(r.name)} 수정"`}><div class="sxim"${img && posOk(r.imgPos) ? ` style="${posCss(r.imgPos)}"` : ""}>${img ? `<img src="${esc(img)}" alt="">` : GIFT_SVG}</div><b class="sxnm">${esc(r.name)}</b><span class="sxpr num">${COIN_SVG}${fmt(pr)}${num(r.dailyLimit)?`<em>일 ${num(r.dailyLimit)}회</em>`:''}${num(r.weeklyLimit)?`<em>주 ${num(r.weeklyLimit)}회</em>`:''}</span><span class="sxac">${act}</span></div>`; }).join('')}</div>
    ${list.length ? "" : tab === "hist" ? `<div class="sxempty sxnone">${GIFT_SVG}<b>아직 구매한 보상이 없어요</b><span>보상을 구매하면 여기에 모여요</span></div>` : `<button class="sxempty" data-act="sheet" data-k="reward" data-v="${tab}">${GIFT_SVG}<b>${tab === "get" ? "갖고 싶은 것" : "하고 싶은 것"}을 보상으로 만들어 보세요</b><span>+ 보상 추가</span></button>`}</div>`;
  return h;
}

/* ================= feed ================= */
/* 다른 회원 스토리의 퀘스트 칩은 누를 수 없다(그 퀘스트는 내 기기에 없어서 열 수 없음). 이름만 보여 준다. */
/* 수치 기록이 붙은 스토리는 퀘스트 칩 안에 수치 그래프를 함께 넣는다. 수치가 없는 퀘스트·스테이지는 빈 그래프로 자리를 맞춘다. */
/* (2026-12-23) 수치 켜진 퀘스트 스토리에 값이 없으면 시작값 기준으로 보여 준다. 예전 "수치 기록 없음" 줄은 쓰지 않는다 */
function refHtml(p){ let h = refHtml0(p); if (!h) return h;
  if (p.author !== S.me) h = h.replace(/ data-act="project" data-p="[^"]*"( role="button" tabindex="0")?/, "").split(I.chev).join("").replace(/^<button /, "<div ").replace(/<\/button>$/, "</div>");
  const pj0 = S.projects[p.ref.id], X0 = p.ref.extra || {}, hasMetric = pj0 ? !!pj0.metric : typeof X0.ms === "number" && typeof X0.mt === "number"; /* 수치 기록이 없는 퀘스트는 수치 줄을 아예 안 보인다 */
  /* 수치가 켜져 있는데 이 스토리에 값이 없으면 '수치 기록 없음' 대신 시작값 기준(예: 0 / 72kg · 0%)으로(2026-12-23) */
  const mDef = pj0 && pj0.metric ? pj0.metric : hasMetric ? {start:X0.ms, target:X0.mt, unit:X0.mu || ""} : null;
  const mt = metricFor(p) || ((p.ref.type === "project" || p.ref.type === "project_done") && mDef ? msim(mDef, num(mDef.start), null, {pct:0}) : ""); if (mt) h = h.replace(/<\/(button|div)>$/, mt + "</$1>").replace(/^<(button|div) class="ref/, '<$1 class="ref hasm');
  return h; }
function refHtml0(p){
  const r = p.ref; if (!r) return "";
  if (r.type === "project" || r.type === "mission"){
    const pj = S.projects[r.id], X = r.extra || {};
    const sp = pj ? isProj(pj) : !!X.sp, kind = sp ? "스테이지" : "메인 퀘스트", par = pj ? sp && S.projects[pj.parentId] : X.pt ? {title:X.pt} : null;
    if (r.type === "mission") return `<div class="ref" data-act="project" data-p="${esc(r.id)}" role="button" tabindex="0"><span class="ri">✅</span><span class="rt"><b>미션 완료 · ${esc(r.mission||"")}</b>${taskTimeTag(r)}</span>${I.chev}</div>`;
    return `<button class="ref" data-act="project" data-p="${r.id}"><span class="ri">${r.type==="mission"?"✅":sp?"🔗":"🎯"}</span><span class="rt"><b>${r.type==="mission" ? "미션 완료 · "+esc(r.mission||"") : esc(pj ? pj.title : r.label)}</b><small>${r.type==="mission" ? esc(pj ? goalLabel(pj) : "🎯 "+r.label) : (pj ? (pj.status === "done" ? (sp ? "완료한 스테이지" : "업적") : `${kind} · ${dday(pj.end) || "진행 중"}`) : `${kind}${X.end ? " · " + dday(X.end) : ""}`)}${par && r.type !== "mission" ? ` · 🎯 ${esc(par.title)}` : ""}</small></span>${I.chev}</button>`;
  }
  if (r.type === "project_done"){ const sp = isProj(S.projects[r.id]) || r.sub || !!(r.extra && r.extra.sp); return `<button class="ref done" data-act="project" data-p="${r.id}"><span class="ri">🏆</span><span class="rt"><b>${sp ? "스테이지 완료" : "메인 퀘스트 달성"} · ${esc(r.label)}</b><small>완료 기록</small></span>${I.chev}</button>`; }
  if (r.type === "quest"){
    const x = r.extra || {}, lv = HLV[lvKey(x.lv)];
    return `<div class="ref quest"><span class="ri">🔥</span><span class="rt"><b>${esc(r.label)} · ${num(x.streak)}일 연속</b><small><span title="${esc(lv.n)}" aria-label="${esc(lv.n)}">${lv.e}</span> 일일 퀘스트</small></span></div>`;
  }
  if (r.type === "diary"){ const x = r.extra || {}; return `<div class="ref diary"><span class="ri">${EMOI[x.emo]||"📓"}</span><span class="rt"><b>${r.label && r.label !== "오늘의 기록" ? esc(r.label) : "오늘의 저널"} · ${esc(x.emo||"")}</b><small>컨디션 ${esc(x.cond ?? "-")}%</small></span></div>`; }
  return "";
}
/* 수치 표시: 메인 퀘스트 화면·퀘스트 화면·대시보드·캘린더·커뮤니티 스토리가 모두 같은 한 줄 + 막대를 쓴다.
   메인 퀘스트 화면에만 작은 추이 그래프를 붙인다. 아직 기록이 없으면 시작값 기준(0%). */
function msim(m, cur, vals, o = {}){ const u = esc(m.unit), span = m.target - m.start;
  const mp = o.pct != null ? o.pct : span ? Math.round(Math.max(0, Math.min(100, (cur - m.start)/span*100))) : 0;
  return `<span class="msim"><span class="msim-t"><b class="num">${numFmt(cur)}</b><span>${u}</span><small class="num">/ ${numFmt(m.target)}${u}</small>${vals ? spark(vals, 56, 20) : ""}<em class="num${mp === 0 ? " zero" : ""}">${mp}%</em></span><span class="bar green"><i style="width:${mp}%"></i></span>${o.basis ? `<span class="pbasis">${o.basis}</span>` : ""}</span>`; }
/* Q-H01: 퀘스트 진행률은 이 함수 하나로 계산한다(목록·상세·대시보드·예정·스테이지 카드 공통).
   계산 기준(시작값부터)은 결정 #14 전까지 그대로 두고, 무엇을 기준으로 셌는지 숫자 아래에 보여 준다. 달성·완료한 것은 100%. */
function progressOf(g){ const done = g.status === "done", m = g.metric, pr = goalProgress(g), subs = g.parentId ? [] : subsOf(g.id), sd = subs.filter(x => x.status === "done").length;
  if (m){ const cur = lastVal(g), span = m.target - m.start, u = esc(m.unit || ""), raw = span ? Math.max(0, Math.min(100, (cur - m.start)/span*100)) : 0, pct = done ? 100 : Math.round(raw);
    return {pct, cur, m, metric:true, basis:`수치 기준 · ${numFmt(cur)}/${numFmt(m.target)}${u}${m.start ? ` · 시작 ${numFmt(m.start)}${u}부터` : ""}${stageGain(g) ? ` · 스테이지 기록 +${numFmt(stageGain(g))}${u} 포함` : ""}`}; }
  const pct = done ? 100 : pr.total ? Math.round(pr.done/pr.total*100) : 0;
  return {pct, cur:pr.done, m:{unit:"미션", start:0, target:pr.total}, metric:false, basis:`${subs.length ? `스테이지 ${sd}/${subs.length} · ` : ""}미션 ${pr.done}/${pr.total} 기준`}; }
/* 100%인데 아직 달성할 수 없으면 그 이유를 한 줄로(오류색 아님) */
function leftNote(g){ if (g.status === "done" || isCx(g) || g.owner !== S.me) return ""; const L = goalLeft(g), pg = progressOf(g); if (pg.pct < 100 || !(L.st || L.m)) return "";
  return `<span class="pleft">달성 조건: ${[L.st ? `스테이지 ${L.st}개` : "", L.m ? `미션 ${L.m}개` : ""].filter(Boolean).join(" · ")} 남음</span>`; }
function metricFor(post){
  if (!post.ref || typeof post.value !== "number") return "";
  const pj = S.projects[post.ref.id];
  if (pj && pj.metric) return valHist(pj.id).some(x => x.id === post.id) ? msim(pj.metric, post.value) : "";
  // 다른 회원의 스토리: 스토리에 함께 담긴 시작값·목표·단위로 그린다.
  const x = post.ref.extra || {};
  return typeof x.ms === "number" && typeof x.mt === "number" ? msim({start:x.ms, target:x.mt, unit:x.mu || ""}, post.value) : "";
}
function metricBox(g, withSpark = false, card = false){ if (!g) return ""; const pg = progressOf(g);
  return msim(pg.m, pg.cur, withSpark && pg.metric ? [pg.m.start, ...valHist(g.id).map(x => x.value)] : null, {pct:pg.pct}) + leftNote(g); } /* 수치 기준 줄은 카드·상세 모두 보이지 않는다 */
function spark(vals, w = 96, h = 40){
  if (vals.length < 2) return "";
  const mn = Math.min(...vals), mx = Math.max(...vals), r = mx - mn || 1, p = 4;
  const pts = vals.map((v,i) => [p + i*(w-2*p)/(vals.length-1), p + (1-(v-mn)/r)*(h-2*p)]), last = pts[pts.length-1];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts.map(q => q[0].toFixed(1)+","+q[1].toFixed(1)).join(" ")}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.6" fill="currentColor"/></svg>`;
}
function postRow(p, o = {}){
  const a = p.author, s = statsOf(a), lk = liked(p), n0 = likeN(p), n = p.hideLikes && a !== S.me ? 0 : n0, reps = repliesOf(p.id), imgs = p.imgs || 0;
  return `<div class="tp ${o.focus?"focus":""}">
    <div class="rail">${av(a, 40)}${S.view.name === "profile" || o.focus ? "" : rkBest(a, "div", false, true)}${o.line ? '<span class="ln"></span>' : ""}</div>
    <div class="body">
      <div class="ph"><button class="nm" data-act="profile" data-u="${esc(a)}">${esc(nameOf(a))}</button><span class="pillLv">Lv${s.L}</span><time>${ago(p.createdAt)}${p.editedAt ? " · 수정됨" : ""}</time>${p.onlyMe && a === S.me ? `<span class="ponly" role="img" aria-label="비공개 스토리" title="비공개 스토리">${LOCK}</span>` : ""}
        ${hasProfile() && S.canWrite ? `<button class="pmenu" data-act="pmenu" data-p="${p.id}" aria-label="게시물 메뉴">${I.menu}</button>` : ""}</div>
      ${p.modHidden && a === S.me ? `<p class="modnote">운영자가 숨긴 스토리예요. 지금은 나에게만 보여요.</p>` : ""}${refHtml(p)}

      ${p.text ? `<div class="txtwrap"><p class="txt${o.focus || (S.openPosts && S.openPosts[p.id]) ? "" : " pclamp"}" data-dt="${p.id}" ${o.focus?"":`data-open="${p.id}"`}>${esc(p.text)}</p><button class="tmore" data-act="pmore" data-p="${p.id}" hidden>더보기</button><span class="burst" aria-hidden="true">${I.burst}</span></div>` : ""}
      ${imgs ? `<div class="media" data-dt="${p.id}" ${o.focus?"":`data-open="${p.id}"`}><div class="car ${imgs>1?"multi":""}">${Array.from({length:imgs}, (_,i) => { const k = imgKey(p, i); return `<div class="pimg" data-k="${k}">${mediaSrc(k)?`<img src="${esc(mediaSrc(k))}" alt="" draggable="false">`:""}</div>`; }).join("")}</div><span class="burst" aria-hidden="true">${I.burst}</span></div>` : ""}
      <div class="acts">
        <button class="ab ${lk?"on":""}" data-act="like" data-p="${p.id}" ${canAct() && a !== S.me ? "" : "disabled"} aria-pressed="${lk}" aria-label="좋아요">${lk ? I.heartOn : I.heart}${n?`<span class="num">${n}</span>`:""}</button>
        <button class="ab" data-act="${o.focus && !p.noReply ? "reply" : "open"}" data-p="${p.id}" aria-label="답글" ${o.focus && p.noReply ? "disabled" : ""}>${I.reply}${reps.length?`<span class="num">${reps.length}</span>`:""}</button>
      </div>
      ${n && o.focus ? likersLine(p, n) : ""}
    </div></div>`;
}
function likersLine(p, n){
  const likers = Object.entries(p.reactions||{}).filter(([,r]) => on(r)).sort((a,b) => b[1].at - a[1].at).map(([u]) => u);
  const lead = likers.find(u => u !== S.me) || likers[0];
  const who = lead === S.me ? "내가" : `<b>${esc(nameOf(lead))}</b>님${n > 1 ? "" : "이"}`;
  return `<div class="likers"><span class="stackav">${likers.slice(0,3).map(u => av(u, 20, false)).join("")}</span><span>${who}${n > 1 ? ` 외 ${n-1}명이` : ""} 좋아요를 눌렀어요</span></div>`;
}
function viewFeed(){
  if (S.me && !hasProfile() && S.canWrite && S.mode !== "loading") return onboarding();
  let h = (TRIAL ? `<section class="card trialnote"><b>커뮤니티는 정식 버전에서 열려요</b><p>지금은 체험판이라 다른 사람의 소식은 보이지 않아요. 내가 올린 스토리는 여기와 프로필에 쌓여요.</p></section>` : ""); // 위쪽 스토리 작성 카드는 두지 않는다(아래 메뉴의 + 버튼으로 쓴다)
  let items = feedSorted().filter(p => !p.onlyMe); /* 나만 보기 스토리는 커뮤니티에 안 보이고 내 프로필에만 */
  /* X-01: 보고 있는 목록은 자동 새로고침으로 움직이지 않는다. 화면에 그린 순서를 고정해 두고, 새로 온 다른 사람 글은 위쪽 알약으로만 알린다. */
  const fz = S.feedFreeze;
  if (fz && !TRIAL){ const byId = new Map(items.map(p => [p.id, p])), known = new Set(fz.ids);
    const newer = items.filter(p => !known.has(p.id) && p.author !== S.me && p.createdAt > fz.at);
    items = [...items.filter(p => !known.has(p.id) && !newer.includes(p) && p.createdAt > fz.at), ...fz.ids.map(id => byId.get(id)).filter(Boolean), ...items.filter(p => !known.has(p.id) && !newer.includes(p) && p.createdAt <= fz.at)];
    if (newer.length) h += `<button class="feednew" data-act="feednew" aria-live="polite">새 스토리 ${newer.length}개 보기 ↑</button>`; }
  S.feedFreeze = {ids:items.map(p => p.id), at:fz ? fz.at : Math.max(Date.now(), ...items.map(p => p.createdAt || 0))};
  if (!items.length){
    return h + `<div class="card empty"><strong>아직 스토리가 없어요</strong>${TRIAL ? "오늘 해낸 일을 첫 스토리로 남겨 보세요." : "첫 퀘스트를 생성하고 각오를 공유해 보세요."}</div>` + suggestCard();
  }
  /* 완전한 최신순. 지난번에 본 위치(앱을 마지막으로 연 때)에만 구분선 */
  const rest = items, n = S.feedN || 20, shown = rest.slice(0, n);
  const fresh = S.feedSeen ? shown.filter(p => p.createdAt > S.feedSeen && p.author !== S.me).length : 0, cut = fresh ? shown.findIndex(p => p.createdAt <= S.feedSeen) : -1;
  let count = 0; const emit = p => { h += `<article class="card feedcard">${postRow(p)}</article>`; if (++count === 3) h += suggestCard(); };
  shown.forEach((p, i) => { if (i === cut && i > 0) h += `<div class="caught"><b><span>${I.check}</span>여기까지 봤어요</b>새 스토리 ${fresh}개를 모두 봤어요</div>`; emit(p); });
  if (count < 3) h += suggestCard();
  const more = rest.length > n || !!(community && community.hasMore && community.hasMore());
  if (more) h += `<div class="feedmore" id="feedmore">${S.loadingMore ? "불러오는 중…" : "스토리를 더 불러오고 있어요"}</div>`;
  else if (rest.length > 20) h += `<p class="feedend">모든 스토리를 다 봤어요</p>`;
  return h;
}
function personRow(u){
  const f = isFollowing(S.me, u), s = statsOf(u);
  return `<div class="row">${av(u, 44)}<span class="t" data-act="profile" data-u="${esc(u)}" role="button" tabindex="0"><b>${esc(nameOf(u))} <span class="pillLv">Lv${s.L}</span></b>${prof(u).bio ? `<small>${esc(prof(u).bio)}</small>` : ""}</span>
    ${canAct() ? `<button class="btn ${f || pendingTo(u) ?"sec":"soft"} sm" data-act="follow" data-u="${esc(u)}">${folLabel(u)}</button>` : ""}</div>`;
}
function suggestCard(){ return ""; } /* 커뮤니티 '함께 성장할 플레이어' 추천은 없앴다(2026-12-22) */
function viewPost(){
  const p = S.feed[S.view.pid];
  if (!p) return `<div class="card empty"><strong>지워진 글이에요</strong>작성자가 이 글을 삭제했어요.</div>`;
  let h = `<article class="card feedcard">${postRow(p, {focus:true})}</article>`;
  const reps = repliesOf(p.id), tops = reps.filter(r => !r.parentId || !S.replies[r.parentId]);
  h += `<section class="card flush" aria-label="답글"><div class="ch" style="padding:14px 20px 0;margin-bottom:0"><h2>답글 ${reps.length}개</h2></div>`;
  if (!reps.length) h += `<p class="empty" style="padding:24px 20px">${canAct() ? "첫 답글로 응원을 건네 보세요." : "아직 답글이 없어요."}</p>`;
  for (const r of tops){ const kids = reps.filter(x => x.parentId === r.id); h += replyRow(r, false, kids.length > 0) + kids.map(k => replyRow(k, true, false)).join(""); }
  return h + `<div style="height:8px"></div></section>`;
}
function replyRow(c, child, line){
  const lk = on((c.likes||{})[S.me]), n = Object.values(c.likes||{}).filter(on).length, parent = c.parentId && S.replies[c.parentId];
  return `<div class="reply ${child?"child":""}"${canAct() && (c.author === S.me || !TRIAL) ? ` data-rid="${esc(c.id)}"` : ""}><div class="rail">${av(c.author, child?28:36)}${line ? '<span class="ln"></span>' : ""}</div>
    <div class="body"><div class="ph"><button class="nm" data-act="profile" data-u="${esc(c.author)}">${esc(nameOf(c.author))}</button><span class="pillLv">Lv${statsOf(c.author).L}</span><time>${ago(c.createdAt)}${c.editedAt ? " · 수정됨" : ""}</time></div>
      ${parent && child ? `<div class="to">${esc(nameOf(parent.author))}님에게 답글</div>` : ""}${c.modHidden && c.author === S.me ? `<p class="modnote">운영자가 숨긴 답글이에요. 지금은 나에게만 보여요.</p>` : ""}<p class="txt">${esc(c.text)}</p>
      <div class="acts"><button class="ab ${lk?"on":""}" data-act="rlike" data-c="${c.id}" ${canAct() && c.author !== S.me ? "" : "disabled"} aria-pressed="${lk}" aria-label="답글 좋아요">${lk?I.heartOn:I.heart}${n?`<span class="num">${n}</span>`:""}</button>
        <button class="ab" data-act="reply" data-p="${c.postId}" data-c="${parent ? c.parentId : c.id}" data-to="${c.id}" ${canAct()?"":"disabled"} aria-label="답글 달기">${I.reply}<span>답글</span></button></div></div></div>`;
}

/* ================= goal ================= */
/* 달성했는데 보상이 없을 때 이유(2026-12-23, Q-B03 보상 조건): 연결된 미션 완료·수치 기록(메인은 보상받은 스테이지)이 하나도 없으면 0 */
function gateWhy(p){ const ids = new Set([p.id, ...(p.parentId ? [] : subsOf(p.id).map(x => x.id))]);
  const doneLinked = mineOf("mission").some(m => m.done && ids.has(m.projectId));
  if (doneLinked) return "완료한 미션이 쉬는 날 기록이거나 연결하기 전에 끝낸 것이라 보상은 없어요";
  return p.parentId ? "연결된 미션 완료나 수치 기록이 없어서 보상은 없어요" : "연결된 미션 완료, 수치 기록, 보상받은 스테이지가 없어서 보상은 없어요"; }
/* 대시보드·퀘스트 화면 카드: 기한이 지났으면 카드를 어둡게 덮고 그 위에서 연장 / 포기(달성은 퀘스트 화면에서). 스테이지만 지났으면 그 스테이지를 같은 자리에서 처리. */
function ovLay(g, html){ if (!g || g.owner !== S.me || !S.canWrite) return html;
  const btns = x => `<div class="ovbtns"><button class="btn xs gold" data-act="pdue" data-p="${x.id}">연장</button><button class="btn xs sec" data-act="pcancel" data-p="${x.id}">포기</button></div>`;
  const ic = `<span class="ovi" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span>`;
  let in_ = "";
  if (isOver(g)) in_ = `<b>기한이 지났어요</b><small class="num">${dday(g.end)}</small>${btns(g)}`;
  else { const st = isProj(g) ? null : subsOf(g.id).find(isOver);
    if (st) in_ = `<b>스테이지 기한이 지났어요</b><small>${esc(st.title)} · ${dday(st.end)}</small>${btns(st)}`; }
  return in_ ? html.replace('class="card pgc', 'class="card pgc isover').replace(/<\/section>\s*$/, `<div class="ovlay">${in_}</div></section>`) : html; }
/* 메인 퀘스트에 연결된(보관 안 한) 일일 퀘스트 */
/* 메인 퀘스트 화면의 일일 퀘스트: 다음에 할 날(오늘 → 내일 → 그 뒤) 순, 같은 날이면 시간 순.
   '앞 행동'으로 붙인 습관은 그 습관 바로 뒤(대시보드와 같은 순서) */
const linkedHabits = pid => chainSort(mineOf("quest").filter(q => q.projectId === pid && q.active !== false).map(q => [q, nextOn(q) || "9999-99-99"]).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) || habitOrder(a[0], b[0])).map(x => x[0]));
/* 미션 목록을 날짜별로 묶는다(날짜 머리글 + 그날 미션) */
function mDayLabel(d){ if (!d) return "날짜 없음"; const t = today(), D0 = pd(d), md = `${D0.getMonth()+1}/${D0.getDate()}`; return d === t ? "오늘" : d === addD(t, 1) ? "내일" : md; } /* 날짜 칩은 12/20처럼 짧게(지난 날짜·요일 표시 없음, 2026-12-26) */
function nextOn(q){ const r = qRepeat(q), t = today(); for (let i = 0; i < 120; i++){ const d = addD(t, i); if (occursOn(r, d)) return d; } return ""; }
/* 메인·스테이지 미션: 주/월 보기(캘린더처럼). 날짜를 누르면 그날 미션만, 미션을 누르면 수정. */
function gmPeriod(list, gv){ const t = today(), by = {}, P = S.gmV.p; for (const m of list){ const d = dueOf(m); if (d) (by[d] = by[d] || []).push(m); }
  for (const k in by) by[k].sort((a, b) => (a.time || "99") < (b.time || "99") ? -1 : (a.time || "99") > (b.time || "99") ? 1 : a.done - b.done);
  let head, body;
  if (gv.v === "week"){ const s0 = sunStart(gv.d), days = Array.from({length:7}, (_, i) => addD(s0, i)), a = pd(s0), b2 = pd(addD(s0, 6)); head = `${a.getMonth()+1}/${a.getDate()} – ${b2.getMonth()+1}/${b2.getDate()}`;
    const chip = m => `<div class="wti wck ${m.done ? "done" : ""}" data-act="tedit" data-id="${esc(m.id)}" role="button" tabindex="0"><button class="wchk ${m.done ? "on" : ""}" data-act="mcheck" data-id="${esc(m.id)}" aria-pressed="${!!m.done}" aria-label="${esc(m.name)} 완료">${I.check}</button><div class="wtx"><span>${esc(m.name)}</span></div></div>`;
    body = `<div class="wgrid gmwk"><div class="wg">${days.map(d => { const x = pd(d); return `<button class="wgc head ${d === t ? "is-today" : ""} ${x.getDay() === 0 ? "sun" : x.getDay() === 6 ? "sat" : ""}" data-act="gmday" data-p="${P}" data-v="${d}"><b>${WD[x.getDay()]}</b><span class="num">${x.getMonth()+1}/${x.getDate()}</span></button>`; }).join("")}${days.map(d => `<div class="wgc cell ${d === t ? "is-today" : ""}">${(by[d] || []).map(chip).join("")}</div>`).join("")}</div></div>`; }
  else { const D0 = pd(gv.d), f = new Date(D0.getFullYear(), D0.getMonth(), 1), st = addD(dk(f.getTime()), -f.getDay()), mo = D0.getMonth(); head = `${D0.getFullYear() !== +t.slice(0, 4) ? D0.getFullYear() + "년 " : ""}${mo + 1}월`; let c = "";
    for (let i = 0; i < 42; i++){ const d = addD(st, i), x = pd(d); if (i >= 35 && x.getMonth() !== mo) break; const l = by[d] || [];
      c += `<div class="mcell ${x.getMonth() !== mo ? "out" : ""} ${d === t ? "is-today" : ""}${x.getDay() === 6 ? " sat" : x.getDay() === 0 ? " sun" : ""}"><button class="mn" data-act="gmday" data-p="${P}" data-v="${d}" aria-label="${x.getMonth()+1}월 ${x.getDate()}일 미션 보기">${x.getDate()}</button>${l.slice(0, 3).map(m => `<i class="${m.done ? "done" : d < t ? "late" : ""}"><button class="mchk ${m.done ? "on" : ""}" data-act="mcheck" data-id="${esc(m.id)}" aria-pressed="${!!m.done}" aria-label="${esc(m.name)} 완료">${I.check}</button><span class="mtx" data-act="tedit" data-id="${esc(m.id)}"><span>${esc(m.name)}</span></span></i>`).join("")}${l.length > 3 ? `<i class="more" data-act="gmday" data-p="${P}" data-v="${d}">+${l.length - 3}</i>` : ""}</div>`; }
    body = `<section class="mgrid mtask gmmo"><div class="wk">${WD.map(w => `<span>${w}</span>`).join("")}</div><div class="days">${c}</div></section>`; }
  return `<div class="gmnav"><button data-act="gmnav" data-v="-1" aria-label="이전">${I.back}</button><b class="num">${head}</b><button class="fwd" data-act="gmnav" data-v="1" aria-label="다음">${I.back}</button></div>${body}`; }
function lhRow(q){ const done = !!(q.done || {})[today()], st = streakOf(q), nd = nextOn(q), t = today(), D0 = nd ? pd(nd) : null;
  const when = !nd ? "" : nd === t ? `<span class="tday">오늘</span>` : nd === tomorrow() ? `<span class="tday soft">내일</span>` : `<span class="tday soft">${D0.getMonth()+1}/${D0.getDate()}</span>`;
  return `<div class="row qrow lhrow" data-act="hedit" data-id="${q.id}" data-d="${today()}" role="button" tabindex="0"><button class="check hbck ${done ? "on" : ""}" data-act="qcheck" data-id="${q.id}" aria-pressed="${done}" aria-label="${esc(q.name)} 완료">${I.check}</button><span class="t"><b class="${done ? "done" : ""}">${esc(q.name)}</b><small class="task-meta">${when}${hTimeOn(q, nd || t) ? ` <span class="tday soft">${tmLabel(hTimeOn(q, nd || t))}</span>` : ""} <span class="fire">🔥 ${st.cur || 0}${streakUnit(q)}</span></small></span></div>`; }
/* 메인 퀘스트를 달성·포기할 때 연결된 일일 퀘스트를 보관할지 함께 묻는다(기본: 계속) */
const habitChk = pid => { const n = isProj(S.projects[pid]) ? 0 : linkedHabits(pid).length; return n ? {label:`연결된 일일 퀘스트 ${n}개도 보관하기`, on:false} : null; };
async function archiveLinked(pid){ for (const q of linkedHabits(pid)) await api.putMine(q.id, {...q, active:false}); }
function doneProject(pid){ const p = S.projects[pid], sp = isProj(p); if (!p) return; { const L = goalLeft(p); if (goalBlocked(L)){ toast(goalLeftMsg(L), 3200); return; } }
  run(() => api.putProject(pid, {...p, status:"done", doneAt:Date.now(), progress:goalProgress(p)}), r => { S.quietXp = true; if (sp) syncProgress(p.parentId); const gated = !(r && (r.xp || r.coins)) && (r && r.events || []).some(x => x.type === "gate"); rewardSheet({emoji:"🏆", title:sp ? "스테이지 완료!" : "메인 퀘스트 달성!", desc:esc(p.title) + (gated ? `<br><small class="rwgate">기록했어요 · 보상 조건 전이라 보상은 없어요</small>` : ""), xp:r && r.xp, g:r && r.coins, pubPid:!sp && ranking && !TRIAL ? pid : null, share:{ref:{type:"project_done", id:pid, label:p.title, sub:sp}, title:sp ? "🔗 스테이지<br>완료!" : "🏆 메인 퀘스트<br>달성!"}}); }); }
/* 포기: 퀘스트(와 끝내지 않은 스테이지)는 '포기'로 보관, 끝내지 않은 미션은 정리. 끝낸 미션·스토리·수치 기록은 그대로 남는다. 보상 없음. */
function cancelProject(pid){ const p = S.projects[pid]; if (!p) return; const sp = isProj(p), at = Date.now();
  const kids = sp ? [] : subsOf(pid).filter(x => x.status !== "done"), ids = [pid, ...kids.map(x => x.id)];
  run(async () => { for (const m of mineOf("mission").filter(m => ids.includes(m.projectId) && !m.done)) await api.delMine(m.id);
      for (const x of kids){ const d = {...x, status:"cancel", cancelAt:at}; delete d.id; await api.putProject(x.id, d); }
      const d = {...p, status:"cancel", cancelAt:at}; delete d.id; await api.putProject(pid, d); },
    () => { closeSheet(); if (sp) syncProgress(p.parentId); toast(sp ? "스테이지를 포기했어요" : "메인 퀘스트를 포기했어요"); }); }
function openMissionsOf(pid){ const p = S.projects[pid], ids = p && !isProj(p) ? [pid, ...subsOf(pid).map(x => x.id)] : [pid]; return mineOf("mission").filter(m => ids.includes(m.projectId) && !m.done).length; }
function viewGoal(){
  const p = S.projects[S.view.pid];
  if (!p) return `<div class="card empty"><strong>지워진 메인 퀘스트예요</strong></div>`;
  const sp = isProj(p), kind = sp ? "스테이지" : "메인 퀘스트", par = sp && S.projects[p.parentId];
  const a = p.owner, mine = a === S.me && S.canWrite, pr = goalProgress(p), ids = famIds(p), subs = sp ? [] : subsOf(p.id);
  const posts = Object.values(S.feed).filter(x => x.ref && ids.includes(x.ref.id)).sort((x,y) => y.createdAt - x.createdAt); // 최신 스토리가 위로
  // 상단 표지는 늘 펼친 채(2026-12-23)
  let h = `<section class="card thead">
    <div class="cvwrap thcv">${coverHtml(p, {badge:false})}</div>
    <div class="gth"><h2>${esc(p.title)}</h2>${mine ? `<button class="pmenu" data-act="gedit" data-p="${p.id}" aria-label="${kind} 수정">${I.menu}</button>` : ""}</div>
    ${par ? `<button class="parentlink" data-act="project" data-p="${par.id}">🎯 ${esc(par.title)} ${I.chev}</button>` : ""}
    <div class="tags">${isCx(p) ? `<span class="tag">포기</span>` : p.status !== "done" ? (isPlanned(p) ? `<span class="tag">예정</span>` : `<span class="tag dd">진행 중</span>`) : ""}${p.end && p.status !== "done" && !isCx(p) ? `<span class="tag dd">${dday(p.end)}</span>` : ""}${(() => { const own = areasOf(p), inh = own.length ? own : areaUp(p.parentId); return inh.map(k => { const A = AREAS.find(a => a[0] === k); return `<span class="tag atag ${own.length ? "" : "inh"}" title="${own.length ? "영역" : "메인 퀘스트 영역"}">${aIcon(k)}${A[3]}</span>`; }).join(""); })()}</div>
    ${pr.total && p.metric ? `<div class="prog"><span class="num">미션 ${pr.done}/${pr.total}</span></div>` : ""}
    ${metricBox(p)}
    ${p.status === "done" ? `<div class="trophyline">🏆 ${agoWhen(p.doneAt)} ${sp ? "완료" : "달성"}했어요</div>` : ""}
    ${isCx(p) ? `<div class="trophyline cxline">${p.cancelAt ? `${agoWhen(p.cancelAt)} ` : ""}포기한 ${kind}예요</div>${mine && !(par && isCx(par)) ? `<button class="btn sec full" data-act="prestore" data-p="${p.id}">다시 진행하기</button>` : ""}` : ""}
    ${mine && p.status !== "done" && !isCx(p) ? (() => { const L = goalLeft(p), lock = goalBlocked(L); /* Q-M09: 달성할 수 없으면 버튼을 잠근 모양으로 두고 이유를 버튼 아래에 늘 보인다 */
      return `<div class="btnrow three">${p.metric ? `<button class="btn soft mlogbtn" data-act="mlog" data-p="${p.id}">수치 기록</button>` : `<button class="btn sec mlogbtn" data-act="mon" data-p="${p.id}">수치 켜기</button>`}<button class="btn" data-act="compose" data-p="${p.id}">스토리 공유</button><button class="btn gold${lock ? " locked" : ""}" data-act="pdone" data-p="${p.id}"${lock ? ` aria-disabled="true"` : ""}>${sp ? "완료" : "달성"}</button></div>`; })() : ""}
  </section>`;
  if (!sp && (subs.length || mine)){ const addable = mine && p.status !== "done" && !isCx(p), cxs = Object.values(S.projects).filter(x => x.parentId === p.id && isCx(x));
    h += `<div class="subhead"><h2>스테이지 <span class="num">${subs.filter(x => x.status === "done").length}/${subs.length}</span></h2></div>
    <div class="plgrid hsc" data-reobox="st">${[...subs].sort(stageSeq).map(x => { const c0 = ovLay(x, cvFoldQ(x, plCard(x).replace(/<span class="parlab">[\s\S]*?<\/span>/, ""), false, true)); /* 기한 지난 스테이지는 카드에 덮개(2026-12-23) */ /* 스테이지 카드도 표지 접기·펴기(2026-12-22) */ return mine && x.status !== "done" ? c0.replace('<section class="card pgc', `<section data-reo="${x.id}" class="card pgc`) : c0; }).join("")}${addable ? `<button class="card subc subadd pladdc" data-act="sheet" data-k="sub" data-p="${p.id}"><span class="wd-plus">+</span><b>스테이지 생성</b>${subs.length ? "" : ``}</button>` : ""}${cxs.map(x => plCard(x).replace(/<span class="parlab">[\s\S]*?<\/span>/, "")).join("")}</div>`; }
  if (mine){
    const ms = mineOf("mission").filter(m => m.projectId === p.id).sort((x,y) => x.done - y.done);
    const subT = sp ? [] : subs.map(x => ({x, l:mineOf("mission").filter(m => m.projectId === x.id).sort((a,b) => a.done - b.done)})).filter(o => o.l.length);
    const allT = ms.concat(...subT.map(o => o.l));
    const tkey = m => (dueOf(m) || "9999-99-99") + " " + (m.time || "99:99"); const srt = allT.sort((a,b) => a.done - b.done || (tkey(a) < tkey(b) ? -1 : tkey(a) > tkey(b) ? 1 : 0) || (a.createdAt||0) - (b.createdAt||0));
    const bare = m => taskRow(m, false);
    const gv = S.gmV && S.gmV.p === p.id ? S.gmV : null, fd = !gv && S.gmDate && S.gmDate.p === p.id ? S.gmDate.d : null, shown = fd ? srt.filter(m => (dueOf(m) || "") === fd) : srt; S._gmAll = {p:p.id, list:srt};
    const openT = shown.filter(m => !m.done), doneT = shown.filter(m => m.done), gN = (S.gtN && S.gtN.pid === p.id) ? S.gtN.n : 10, dOpen = S.gDone === p.id;
    const trows = gv ? gmPeriod(srt, gv) : openT.slice(0, gN).map(bare).join("") + (fd && !openT.length && !doneT.length ? `<p class="empty-row">이 날짜에는 미션이 없어요.</p>` : "") + (!gv && openT.length > gN ? `<button class="morebtn more10" data-act="gtmore" data-p="${p.id}">더 보기 <em class="num">${openT.length - gN}</em></button>` : "")
      + (!gv && doneT.length ? `<button class="tfold" data-act="gdone" data-p="${p.id}" aria-expanded="${dOpen}"><span>완료 <em class="num">${doneT.length}개</em></span><span class="chev2 ${dOpen ? "open" : ""}">${I.chev}</span></button>${dOpen ? doneT.map(bare).join("") : ""}` : ""); 
    if (!sp){ const hs = linkedHabits(p.id);
      if (hs.length || (p.status !== "done" && !isCx(p))) h += `<section class="card tight qlist lhcard"><div class="ch"><h2>일일 퀘스트</h2><span class="side num">${hs.length}</span></div>${hs.map(lhRow).join("")}${hs.length ? "" : `<p class="empty-row">일일 퀘스트가 없어요.</p>`}
        ${p.status !== "done" && !isCx(p) ? `<button class="morebtn add" data-act="sheet" data-k="add" data-v="daily" data-p="${p.id}">+ 일일 퀘스트 추가</button>` : ""}</section>`; }
    h += `<section class="card tight qlist"><div class="ch"><h2>미션</h2>${allT.length ? /* 미션 보기: 전체▾(달력에서 오늘·날짜 고르기) · 주 · 월 (2026-12-26 예전 방식으로) */ (fd ? `<button class="gmchip on" data-act="gmpick" data-p="${p.id}">${mDayLabel(fd)}</button>` : `<button class="gmchip${gv ? "" : " cur"}" data-act="gmpick" data-p="${p.id}">전체 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`) + ["week", "month"].map(v => `<button class="gmchip gmv${gv && gv.v === v ? " on" : ""}" data-act="gmv" data-p="${p.id}" data-v="${v}" aria-pressed="${!!(gv && gv.v === v)}">${v === "week" ? "주" : "월"}</button>`).join("") : ""}<span class="side num">${allT.filter(m => m.done).length}/${allT.length}</span></div>${trows}${allT.length ? "" : `<p class="empty-row">미션이 없어요.</p>`}
      ${p.status !== "done" ? `<button class="morebtn add" data-act="taskadd" data-p="${p.id}">+ 미션 추가</button>` : ""}</section>`;
    h += qNotes(p, subs, sp);
  }
  h += posts.length ? `<article class="card feedcard">${posts.map((x, i) => postRow(x, {line:i < posts.length-1, inThread:true})).join("")}</article>` : `<div class="card empty">아직 스토리가 없어요.</div>`;
  return h;
}

/* 상점 가격 앞 동전 아이콘(2026-12-14) */
const COIN_SVG = `<svg class="rcoin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#F5B82E"/><circle cx="12" cy="12" r="6" fill="none" stroke="#D99611" stroke-width="1.6"/></svg>`;
/* 사진 없는 카드 가운데 아이콘: 퀘스트·스테이지 모두 사진 아이콘 하나. 내 카드에서는 눌러서 대표 사진을 넣는다(2026-12-14) */
const PHOTO_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 9"/></svg>`;
function coverHtml(g, o = {}){ const k = g.cover, done = g.status === "done";
  const img = k ? `<div class="qcimg" data-k="${esc(k)}"${posOk(g.coverPos) ? ` style="${posCss(g.coverPos)}"` : ""}>${S.media[k] ? `<img src="${esc(S.media[k])}" alt="" draggable="false">` : ""}</div>` : `<div class="qcph"><span class="qcadd" aria-hidden="true">${PHOTO_SVG}</span></div>`;
  const badge = o.badge === false ? "" : done ? `<span class="qcbadge done">🏆 ${g.parentId ? "완료" : "달성"}</span>` : g.end ? `<span class="qcbadge">${dday(g.end)}</span>` : "";
  return `<div class="qcover" data-act="project" data-p="${g.id}" role="button" tabindex="0" aria-label="${esc(g.title)}">${img}${badge}</div>`; }
/* 사진 칸(퀘스트·스테이지 대표 사진, 상점 보상 이미지 공통, 2026-12-14). 사진을 누르면 바꾸기·위치 조정·지우기.
   위치 조정은 사진을 끌어서 보일 부분을 정한다(c.pos = "x% y%", 카드에서 object-position으로 쓴다). */
/* 사진 위치·크기: "가로% 세로%"에 확대 배율을 붙여 "가로% 세로% 1.5"로 저장한다(1~3, 1이면 생략) */
const POS_RE = /^(\d{1,3}(?:\.\d+)?% \d{1,3}(?:\.\d+)?%)(?: ([123](?:\.\d+)?))?$/;
const posOk = v => { const m = POS_RE.exec(String(v || "")); return m ? m[1] : ""; };
const zoomOf = v => { const m = POS_RE.exec(String(v || "")), z = m && m[2] ? +m[2] : 1; return z >= 1 && z <= 3 ? z : 1; };
const posFull = v => posOk(v) ? posOk(v) + (zoomOf(v) > 1 ? " " + zoomOf(v) : "") : "";
/* 위치 조정 중(완료를 누르기 전)에 저장해도 지금 맞춘 위치·크기를 쓴다(2026-12-22) */
const cvPos = c => { const bx = document.querySelector("#overlay .cvbox.adj"); if (bx && bx.dataset.pos) c.pos = bx.dataset.pos + (+bx.dataset.zoom > 1 ? " " + (+bx.dataset.zoom) : ""); return c.pos; };
const posCss = v => posOk(v) ? `--pos:${posOk(v)}${zoomOf(v) > 1 ? `;--zoom:${zoomOf(v)}` : ""}` : "";
function photoField(c, rw = false){ const v = (rw ? c.img : c.cover) || "", src = v.startsWith("data:") ? v : (v && (rw ? mediaSrc(v) : S.media[v])), pos = posOk(c.pos) || "50% 50%", zm = zoomOf(c.pos), pick = rw ? "rimg" : "cvpick", del = rw ? "rimgdel" : "cvdel";
  const img = src ? `<img src="${esc(src)}" alt="" draggable="false">` : `<span data-k="${esc(v)}"></span>`;
  if (v && c.cvAdj) return `<div class="field cvfield${rw ? " rwcv" : ""}"><span class="lab">${rw ? "이미지" : "대표 사진"} 위치·크기</span><div class="cvbox adj" style="--pos:${pos};--zoom:${zm}" data-pos="${pos}" data-zoom="${zm}">${img}<em>끌어서 위치를 맞춰요</em></div><div class="zmrow"><button type="button" data-act="cvzoom" data-v="-0.25" aria-label="축소">${ZM_MINUS}</button><input type="range" id="cvzoom" min="100" max="300" step="5" value="${Math.round(zm * 100)}" aria-label="사진 크기"><button type="button" data-act="cvzoom" data-v="0.25" aria-label="확대">${ZM_PLUS}</button><b class="num" id="cvzoomv">${Math.round(zm * 100)}%</b></div><div class="cvmenu"><button type="button" class="btn soft sm" data-act="cvadj">완료</button></div></div>`;
  return `<div class="field cvfield${rw ? " rwcv" : ""}"><span class="lab">${rw ? "이미지" : "대표 사진"}</span><button type="button" class="cvbox" style="--pos:${pos};--zoom:${zm}" data-act="${v ? "cvmenu" : pick}" aria-expanded="${v ? !!c.cvMenu : false}">${v ? img + `<em>${rw ? "이미지" : "사진"} 수정</em>` : `${PHOTO_SVG}<b>${rw ? "이미지" : "사진"} 추가</b>`}</button>${v && c.cvMenu ? `<div class="cvmenu"><button type="button" class="btn soft sm" data-act="${pick}">바꾸기</button><button type="button" class="btn soft sm" data-act="cvadj">위치·크기 조정</button><button type="button" class="btn soft sm" data-act="${del}">지우기</button></div>` : ""}</div>`; }
const coverField = c => photoField(c, false);
/* 위치·크기 조정: 사진을 끄는 만큼 보이는 부분을 옮긴다(가로·세로 0~100%). 크기는 막대·±·두 손가락·휠(100~300%) */
const ZM_MINUS = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>`;
const ZM_PLUS = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12M12 6v12"/></svg>`;
function cvSetZoom(bx, z, dz = 0){ if (!bx) return; z = Math.round(Math.max(1, Math.min(3, (z == null ? +bx.dataset.zoom || 1 : z) + dz)) * 20) / 20;
  bx.dataset.zoom = z; bx.style.setProperty("--zoom", z); const r = $("#cvzoom"), t = $("#cvzoomv"); if (r) r.value = Math.round(z * 100); if (t) t.textContent = Math.round(z * 100) + "%";
  if (S.compose) S.compose.pos = (bx.dataset.pos || "50% 50%") + (z > 1 ? " " + z : ""); }
document.addEventListener("input", e => { if (e.target.id === "cvzoom") cvSetZoom(document.querySelector(".cvbox.adj"), +e.target.value / 100); });
document.addEventListener("wheel", e => { const bx = e.target.closest && e.target.closest(".cvbox.adj"); if (!bx) return; e.preventDefault(); cvSetZoom(bx, null, e.deltaY < 0 ? 0.1 : -0.1); }, {passive:false});
const cvPts = new Map();
document.addEventListener("pointerdown", e => { const bx = e.target.closest && e.target.closest(".cvbox.adj"); if (!bx) return; e.preventDefault();
  cvPts.set(e.pointerId, {x:e.clientX, y:e.clientY});
  const r = bx.getBoundingClientRect(), [x0, y0] = (bx.dataset.pos || "50% 50%").split(" ").map(parseFloat), sx = e.clientX, sy = e.clientY;
  let pinch = null; /* 두 손가락: 벌리면 확대, 오므리면 축소 */
  const dist = () => { const [a, b2] = [...cvPts.values()]; return Math.hypot(a.x - b2.x, a.y - b2.y); };
  const mv = ev => { if (!cvPts.has(ev.pointerId)) return; cvPts.set(ev.pointerId, {x:ev.clientX, y:ev.clientY});
    if (cvPts.size >= 2){ if (!pinch) pinch = {d:dist(), z:+bx.dataset.zoom || 1}; else cvSetZoom(bx, pinch.z * dist() / (pinch.d || 1)); return; }
    if (pinch) return; const z = +bx.dataset.zoom || 1;
    const x = Math.max(0, Math.min(100, x0 - (ev.clientX - sx) / r.width / z * 100)), y = Math.max(0, Math.min(100, y0 - (ev.clientY - sy) / r.height / z * 100)), v = `${Math.round(x)}% ${Math.round(y)}%`;
    bx.dataset.pos = v; bx.style.setProperty("--pos", v); if (S.compose) S.compose.pos = v + (z > 1 ? " " + z : ""); };
  const up = ev => { cvPts.delete(ev.pointerId); if (cvPts.size) return; removeEventListener("pointermove", mv); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
  if (cvPts.size > 1) return; /* 두 번째 손가락은 첫 손가락의 처리에 맡긴다 */
  addEventListener("pointermove", mv); addEventListener("pointerup", up); addEventListener("pointercancel", up); });
async function saveCover(c){ const v = c.cover; if (!v) return null; if (v.startsWith("data:")){ const k = "cv-" + uid8(); await api.putMedia(k, v); return k; } return v; }
function wdMetric(g){ return metricBox(g, false, true); }
function qHead(g){ const pr = goalProgress(g), done = g.status === "done";
  return `<h3 class="qh3">${esc(g.title)}</h3><div class="pgtop">${done ? `<span class="st done">🏆 ${g.parentId ? "완료" : "달성"}</span>` : `${stChip(g)}${g.end ? `<span class="st dd">${dday(g.end)}</span>` : ""}`}</div>${g.metric ? `<div class="wdbar"><span class="num">미션 ${pr.done}/${pr.total}</span></div>` : ""}${wdMetric(g)}`; }
/* 달성 칩 트로피(2026-12-26 A안: 금색 칩) */
const TROPHY_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>`;
function pgCard(g){
  const pr = goalProgress(g), done = g.status === "done", subs = subsOf(g.id);
  const m = g.metric; /* 진행률은 metricBox → progressOf 하나로 */
  const meta = [];
  if (!g.parentId) meta.push(`🔗 스테이지 ${subs.filter(x => x.status === "done").length}/${subs.length}`);
  if (m) meta.push(`✅ 미션 ${pr.done}/${pr.total}`); // 수치가 없으면 막대가 미션 진행도라 중복 표시 안 함
  return `<section class="card pgc ${done ? "done" : ""}" data-act="project" data-p="${g.id}" role="button" tabindex="0">
    ${coverHtml(g, {badge:false})}
    <div class="pgtl"><h3>${esc(g.title)}${g.parentId && S.projects[g.parentId] ? `<span class="parlab">🎯 ${esc(S.projects[g.parentId].title)}</span>` : ""}</h3>${done ? `<span class="st done">${TROPHY_SVG}${g.doneAt ? `${new Date(g.doneAt).getMonth()+1}/${new Date(g.doneAt).getDate()} ${g.parentId ? "완료" : "달성"}` : g.parentId ? "완료" : "달성"}</span>` : !isCx(g) && g.end ? `<span class="st dd">${dday(g.end)}</span>` : ""}</div>
    ${!done && (isCx(g) || isPlanned(g) && g.parentId) ? `<div class="pgtop">${stChip(g)}</div>` : ""}
    ${metricBox(g, false, true)}
    ${meta.length ? `<div class="pgmeta">${meta.map(x => `<span>${x}</span>`).join("")}</div>` : ""}
    ${subs.length ? `<div class="pgsubs">${subs.map(x => { const p2 = goalProgress(x); return `<button class="pgsub ${x.status === "done" ? "ok" : ""}" data-act="project" data-p="${x.id}"><span>${x.status === "done" ? "✓" : "🔗"}</span>${esc(x.title)}${p2.total && x.status !== "done" ? ` <em class="num">${p2.done}/${p2.total}</em>` : ""}</button>`; }).join("")}</div>` : ""}
  </section>`;
}

/* ================= profile ================= */
function storyComposer(page = false){
  const ph = S.inPhotos || [], selQ = S.inRef && S.inRef.startsWith("q:") && S.mine[S.inRef.slice(2)], sel = selQ ? null : S.inRef && S.projects[S.inRef];
  return `<section class="card scomp${page ? " page" : ""}">
    <div class="srow">${av(S.me, 40, false)}<textarea id="ps-text" data-grow rows="4"${page ? ' class="tall"' : ""} maxlength="1000" placeholder="새 스토리를 써 보세요" aria-label="스토리">${D("ps-text")}</textarea></div>
    ${ph.length ? `<div class="thumbs">${ph.map((src,i) => `<div><img src="${esc(src)}" alt="첨부 사진 ${i+1}"><button data-act="inunphoto" data-i="${i}" aria-label="사진 빼기">×</button></div>`).join("")}</div>` : ""}
    ${sel || selQ ? `<span class="qsel"><button class="btn soft sm" data-act="qpick">${sel ? esc(goalLabel(sel)) : "🔥 " + esc(selQ.name)}</button><button class="qx" data-act="inref" data-v="" aria-label="퀘스트 연결 빼기">×</button></span>` : ""}
    ${sel && sel.metric ? (() => { const lv = ownVal(sel); return `<div class="field svalf"><label class="lab" for="ps-val">오늘의 숫자 <span class="hint">지난 기록 ${numFmt(lv)}${esc(sel.metric.unit)} · 목표 ${numFmt(sel.metric.target)}${esc(sel.metric.unit)}</span></label><div class="numrow"><input type="text" inputmode="decimal" id="ps-val" placeholder="${numFmt(lv)}" value="${D("ps-val")}"><span>${esc(sel.metric.unit)}</span></div></div>`; })() : ""}
    <div class="sact"><div class="sbtns"><button class="btn sec sm ibtn" data-act="qpick">${I.target}퀘스트</button><button class="btn sec sm ibtn" data-act="inphoto" ${ph.length >= MAX_IMGS ? "disabled" : ""}>${I.camera}사진</button><button class="btn sec sm ibtn sonly" data-act="inonly" aria-pressed="${!!S.inOnlyMe}">${LOCK}비공개</button></div><button class="btn sm" data-act="inpost" ${S.busy?"disabled":""}>공유</button></div></section>`;
}
/* 스토리 쓰기 페이지(하단 +): 프로필의 스토리 작성 박스와 같은 박스(같은 입력·퀘스트 연결·사진 상태를 함께 쓴다) */
/* + 버튼 페이지: 스토리 쓰기 / 브레인 덤프 */
function viewWrite(){ const m = S.wrMode === "dump" ? "dump" : "story";
  const seg = `<div class="seg wrseg" role="group" aria-label="쓰기 종류" data-swipe>${[["story","스토리"],["dump","브레인 덤프"]].map(([k,l]) => `<button data-act="wrmode" data-v="${k}" aria-pressed="${m === k}">${l}</button>`).join("")}</div>`;
  if (m === "story") return seg + storyComposer(true);
  const vis = mineOf("dump").sort((a,b) => (a.createdAt||0) - (b.createdAt||0)), n = vis.length;
  return seg + `<section class="card bdump bdpage"><div class="ch"><h2>브레인 덤프</h2>${n ? `<span class="side num">${n}</span>` : ""}</div>
    <div class="bdin"><input type="text" id="bd-in" maxlength="200" enterkeyhint="done" autocomplete="off" placeholder="판단 없이 떠오르는 대로 적기" value="${D("bd-in")}" aria-label="브레인 덤프"><button class="bdgo" data-act="bd-add" aria-label="털어 넣기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></div>
    ${n ? `<div class="bdlist">${vis.map(bdRow).join("")}</div>` : ""}</section>`; }
function profHead(uid){ const mine = uid === S.me, p = prof(uid), posts = feedSorted().filter(x => x.author === uid);
  const followers = Object.values(S.follows).filter(f => f.to === uid).length, following = Object.values(S.follows).filter(f => f.from === uid).length;
  const can = !mine && hasProfile() && S.canWrite, f = isFollowing(S.me, uid), bl = isBlocked(uid);
  const side = mine ? (S.canWrite ? `<button class="editp pedit" data-act="sheet" data-k="profile">프로필 편집</button>` : "") : (can && !bl ? `<button class="editp fbtn ${f || pendingTo(uid) ? "" : "on"}" data-act="follow" data-u="${esc(uid)}">${folLabel(uid)}</button>` : can && bl ? `<button class="editp" data-act="unblock" data-u="${esc(uid)}">차단 해제</button>` : "");
  const dots = can ? `<button class="pdots" data-act="umenu" data-u="${esc(uid)}" aria-label="더보기"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>` : "";
  /* Q-M23: 비공개 계정은 내 프로필·남의 프로필 모두에 잠금 표시 */
  /* 비공개는 이름 줄의 자물쇠(줄이 늘지 않게), 숫자는 오른쪽 칸에 '스토리 1 팔로워 3 팔로우 0', 소개는 박스 맨 아래 */
  const lock = p.private ? `<span class="plock" role="img" aria-label="비공개 계정" title="비공개 계정">${LOCK}</span>` : "";
  const cnt = `<div class="pcnt"><button data-act="dstory" data-u="${esc(uid)}"><span>스토리</span><b class="num">${posts.length}</b></button><button data-act="flist" data-v="followers" data-u="${esc(uid)}"><span>팔로워</span><b class="num">${followers}</b></button><button data-act="flist" data-v="following" data-u="${esc(uid)}"><span>팔로우</span><b class="num">${following}</b></button></div>`;
  return charCard(uid, `${p.bio ? `<p class="bio pbio">${esc(p.bio)}</p>` : ""}${dots}`, lock + side, cnt).replace('<div class="stage pf">', () => '<div class="stage pf">' + rkBest(uid, "div", true)); /* 랭킹 칩: 사진 왼쪽 위에 작게(2026-12-22) */
}
/* 모바일 대시보드 퀘스트 줄 맨 앞의 작은 프로필: 캐릭터 · 이름+Lv · 경험치 막대 · XP와 코인 */
/* 대시보드 프로필 칸은 없앴다(2026-12-21). 아래 두 함수는 쓰지 않는다 */
function mobProfCard(uid){ const s = statsOf(uid);
  return `<section class="card wdp wdp-m"><div class="wdp-cv" ${uid === S.me ? `data-act="statsheet" role="button" tabindex="0" aria-label="능력치 보기"` : ""}><div class="wdp-fig pf">${face(uid)}</div></div>
    <div class="wdp-name"><h3>${esc(nameOf(uid))}</h3><span class="pillLv num">Lv${s.L}</span></div>
    <div class="bar" role="progressbar" aria-label="레벨 진행도" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.pct}"><i style="width:${s.pct}%"></i></div>
    <div class="barmeta lft"><span class="num">${s.need === 0 ? "MAX" : `${fmt(s.cur)}/${fmt(s.need)} XP`}</span><span class="num coinm">🪙 ${fmt(s.gold)}</span></div></section>`.replace('</h3><span class="pillLv num">Lv${s.L}</span>', () => `</h3><span class="pillLv num">Lv${s.L}</span>${rkBest(uid, "span")}`); }
function webProfCard(uid){
  const s = statsOf(uid), p = prof(uid), posts = feedSorted().filter(x => x.author === uid).length;
  const followers = Object.values(S.follows).filter(f => f.to === uid).length, following = Object.values(S.follows).filter(f => f.from === uid).length;
  return `<section class="card wdp"><div class="wdp-cv" ${uid === S.me ? `data-act="statsheet" role="button" tabindex="0" aria-label="능력치 보기"` : ""}><div class="wdp-fig pf">${face(uid)}</div></div>
    <div class="wdp-name"><h3>${esc(nameOf(uid))}</h3><span class="pillLv num">Lv${s.L}</span></div>
    <div class="bar" role="progressbar" aria-label="레벨 진행도" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.pct}"><i style="width:${s.pct}%"></i></div>
    <div class="barmeta lft"><span class="num">${s.need===0?'MAX':`${fmt(s.cur)} / ${fmt(s.need)} XP`}</span><span class="num coinm">🪙 ${fmt(s.gold)}</span></div>
    ${p.bio ? `<p class="bio">${esc(p.bio)}</p>` : ""}
    <div class="counts ccl"><button data-act="dstory"><b class="num">${posts}</b><span>스토리</span></button><button data-act="flist" data-v="followers" data-u="${esc(uid)}"><b class="num">${followers}</b><span>팔로워</span></button><button data-act="flist" data-v="following" data-u="${esc(uid)}"><b class="num">${following}</b><span>팔로잉</span></button></div></section>`.replace(/(<div class="wdp-cv"[^>]*>)/, `$1${rkBest(uid, "div", true)}`);
}
// 모바일 대시보드: 일일 / 미션 / 저널 칩으로 한 칸씩 보여 준다. 기본은 미션(앱을 다시 열면 미션으로 돌아감). PC는 CSS로 칩을 숨기고 전부 보여 준다.
function dashChips(){ const k = today(), pane = S.dashPane || "mission";
  const hs = habitsOn(k), hDone = hs.filter(q => (q.done || {})[k]).length;
  const ms = mineOf("mission"), mDone = ms.filter(m => m.done && m.doneAt && dk(m.doneAt) === k).length, mLeft = ms.filter(m => !m.done && dueOf(m) && (dueOf(m) <= k && !m.period || (m.period && isToday(m)))).length;
  const wrote = mineOf("diary").some(x => x.date === k);
  const chip = (v, label, badge) => `<button data-act="dpane" data-v="${v}" aria-pressed="${pane === v}">${label}${badge}</button>`;
  return `<div class="wd-chips"><div class="seg" role="group" aria-label="오늘 보기" data-swipe>${chip("daily", "일퀘", hs.length ? `<span class="num">${hDone}/${hs.length}</span>` : "")}${chip("mission", "미션", mDone + mLeft ? `<span class="num">${mDone}/${mDone + mLeft}</span>` : "")}${chip("journal", "저널", wrote ? `<span class="ck">${I.check}</span>` : "")}</div></div>`; }
function viewWebDash(){
  const uid = S.me, gs = goalsOf(uid).filter(g => g.status !== "done" && !isPlanned(g)).sort(gOrder);
  const save = S.qTab; S.qTab = "daily"; let d = viewToday(); S.qTab = save;
  d = d.replace(/<button class="iconbtn gear wd-cgear"[^>]*>[\s\S]*?<\/button>/, "");
  d = d.replace(/^<div class="seg"[\s\S]*?<\/div>/, "");
  d = d.replace(/<div class="ch"><h2>일일 퀘스트[\s\S]*?<\/button><\/div>/, "");
  const strip = (list, nm, kind) => {
    const nav = WEB.matches && list.length ? `<button class="wd-rnav" data-act="wdgs" data-v="-1" aria-label="이전 ${nm}">${I.back}</button><button class="wd-rnav fwd" data-act="wdgs" data-v="1" aria-label="다음 ${nm}">${I.back}</button>` : "";
    return `${nav ? `<div class="wd-ovnav">${nav}</div>` : ""}
      ${(() => { const addc = `<button class="wd-addcard" data-act="sheet" data-k="add" data-v="${kind}" aria-label="${nm} 생성"><span class="wd-plus">+</span><b>${nm} 생성</b></button>`;
        return `<div class="wd-ggrid hs">${list.map(x => cvFoldQ(x, pgCard(x), true).replace('<section class="card pgc', `<section data-reo="${x.id}" class="card pgc`).replace(/<span>✅ 미션 [^<]*<\/span>/, "").replace(/<span>🔗 스테이지 [^<]*<\/span>/, "").replace(/<span>📈 [^<]*<\/span>/, "").replace(/(?=<div class="metric">)|(?=<div class="pgmeta">)/, () => { const pr = goalProgress(x); const subs = x.parentId ? [] : subsOf(x.id); /* 수치 기록이 없으면 막대가 미션 진행도라 아래 '미션 n/m'은 빼고, 메인은 스테이지 수만 */ const parts = [x.parentId || !subs.length ? "" : `스테이지 ${subs.filter(y => y.status === "done").length}/${subs.length}`, x.metric ? `미션 ${pr.done}/${pr.total}` : ""].filter(Boolean); return parts.length ? `<div class="wdbar"><span class="num">${parts.join(" · ")}</span></div>` : ""; }).replace('<div class="pgmeta"></div>', "").replace(/(<span class="parlab">[\s\S]*?<\/span>)<h3>([\s\S]*?)<\/h3>/, "<h3>$2 $1</h3>")).map((html, i) => ovLay(list[i], html)).join("")}${addc}</div>`; })()}`; };
  const goals = `${strip(gs, "메인 퀘스트", "big")}
`;
  let h = "";
  /* 영역 제목 줄: 제목이나 오른쪽 "전체 보기"를 누르면 퀘스트·캘린더 화면으로 */
  const wdh = (t, href) => `<div class="wdh"><a class="wdh-t" href="${href}">${t}</a><a class="wdh-more" href="${href}" aria-label="${t} 전체 보기">전체 보기<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a></div>`;
  h += wdh("퀘스트", "#qmanage");
  h += `<div class="wd-top"><div class="wd-goals">${goals}</div>
      ${dashChips()}<div class="wd-bot" data-pane="${S.dashPane || "mission"}"><div class="wd-sec dp-daily"><div class="wd-stack">${d}</div></div>
      <div class="wd-tl"><div class="wd-sec dp-mission"><div class="wd-merge wd-fix">${(() => { S._noToday = true; S._noTime = true; let tt; try{ tt = taskTab({noUp:true}); } finally { S._noToday = false; S._noTime = false; }
        return tt; })()}</div></div>
        <div class="wd-sec dp-journal"><div class="wd-stack wd-logst">${logToday()}</div></div></div></div></div>`;
  /* 캘린더 화면을 그대로 대시보드 맨 아래에 둔다(캘린더 메뉴도 그대로 있다) */
  h += `<section class="dcal" aria-label="캘린더">${wdh("캘린더", "#cal")}${viewCal()}</section>`;
  return h;
}
function viewProfile(){
  const uid = S.view.uid;
  if (!uid) return `<div class="card empty"><strong>로그인이 필요해요</strong></div>`;
  if (uid === S.me && !hasProfile()) return S.canWrite ? onboarding() : `<div class="card empty"><strong>보기 전용이에요</strong></div>`;
  const mine = uid === S.me, p = prof(uid);
  const posts = feedSorted().filter(x => x.author === uid), goals = goalsOf(uid);
  let h = mine ? profHead(uid).replace('<div class="stage pf">', '<div class="stage pf" data-act="statsheet" role="button" tabindex="0" aria-label="능력치 보기">') : profHead(uid);
  if (!mine && (isBlocked(uid) || (p.private && !isFollowing(S.me, uid)))) return h + `<div class="card empty"><strong>${isBlocked(uid) ? "차단한 계정이에요" : "🔒 비공개 계정이에요"}</strong>${isBlocked(uid) ? "차단을 해제하면 다시 볼 수 있어요." : "팔로우하면 게시물과 퀘스트를 볼 수 있어요."}</div>`;
  h += pubDoneHtml(uid); /* 공개한 달성 퀘스트(랭킹에서 프로필을 열었을 때) */
  /* 내 스토리 화면은 스토리만 보여 준다(오늘 할 일은 대시보드, 지난 저널은 자료실·캘린더). 다른 사람 프로필은 스토리·퀘스트 칩을 둔다. */
  S.profTab = "posts"; // 다른 사람 프로필도 스토리만 보여 준다(퀘스트 보기 칩 없음)
  if (S.profTab === "goals"){ const pt = S.pqTab === "sub" ? "main" : (S.pqTab || "main");
    h += `<div class="seg sm2" role="group" aria-label="퀘스트 종류">${[["daily","일일"],["main","메인"]].map(([k,l]) => `<button data-act="pqtab" data-t="${k}" aria-pressed="${pt===k}">${l}</button>`).join("")}</div>`;
    if (pt === "daily"){
      if (!mine) h += `<div class="card empty"><strong>일일 퀘스트는 본인만 볼 수 있어요</strong>공유한 일일 퀘스트는 스토리에서 볼 수 있어요.</div>`;
      else { const qs = mineOf("quest").sort((a,b) => (b.active !== false) - (a.active !== false) || streakOf(b).cur - streakOf(a).cur);
        h += qs.length ? `<section class="card tight">${qs.map(q => { const st = streakOf(q), lv = HLV[lvKey(q.lv)]; return `<button class="row" data-act="hedit" data-id="${q.id}"><span class="ic sq" title="${esc(lv.n)}" aria-label="${esc(lv.n)}">${lv.e}</span><span class="t"><b>${esc(q.name)}${q.active === false ? ` <span class="tday soft">보관</span>` : ""}</b><small>${repeatLabel(q)} · 최장 ${st.best}${streakUnit(q)} · 총 ${st.total}회</small></span><span class="streak num">🔥 ${st.cur}</span></button>`; }).join("")}</section>` : `<div class="card empty"><strong>아직 일일 퀘스트가 없어요</strong></div>`; }
    } else {
      const list = pt === "sub" ? Object.values(S.projects).filter(p => !isCx(p) && p.owner === uid && p.parentId) : goals;
      const act = list.filter(g => g.status !== "done"), dn = list.filter(g => g.status === "done"), nm = pt === "sub" ? "스테이지" : "메인 퀘스트";
      if (!list.length) h += `<div class="card empty"><strong>${mine ? `아직 ${nm}가 없어요` : `공개된 ${nm}가 없어요`}</strong></div>`;
      if (act.length) h += `<p class="sect3">진행 중 ${act.length}</p>` + act.map(pgCard).join("");
      if (dn.length) h += `<p class="sect3">${pt === "sub" ? "✓ 완료" : "🏆 달성"} ${dn.length}</p>` + dn.map(pgCard).join("");
    }
  }
  else h += (posts.length ? posts.slice(0, S.profN || 20).map(x => `<article class="card feedcard">${postRow(x, {noFree:true})}</article>`).join("") + (posts.length > (S.profN || 20) ? `<div class="feedmore" id="profmore">스토리를 더 불러오고 있어요</div>` : "") : `<div class="card empty"><strong>아직 스토리가 없어요</strong>${mine && S.canWrite ? `<a class="btn sm emptybtn" href="#write">첫 스토리 쓰기</a>` : ""}</div>`);
  return h;
}
function faceBlock(face, making, color, state = {}){
  return `<div class="obstage" aria-label="캐릭터 미리보기">${dollFig(cleanDoll(state.doll) || (S.me ? dollOf(S.me) : seedDoll("ob")), 150)}</div>
    <div class="facebtns"><button type="button" class="btn sm" data-act="doll-open">캐릭터 꾸미기</button></div>`;
}
/* 프로필 편집의 사진 칸: 동그란 사진 + 사진 고르기·지우기. face = 저장된 키 또는 새로 고른 사진(data:) 또는 "" */
function photoBlock(fc){
  const src = fc ? (fc.startsWith("data:") ? fc : mediaSrc(fc)) : "";
  return `<div class="pfedit"><span class="pfbig">${photoFig(fc && !fc.startsWith("data:") ? fc : "", src)}</span>
    <div class="facebtns"><button type="button" class="btn sm" data-act="pf-pick">${fc ? "사진 바꾸기" : "사진 올리기"}</button>${fc ? `<button type="button" class="btn sm sec" data-act="pf-del">사진 지우기</button>` : ""}</div></div>`;
}
async function storeFace(face){ if (!face) return face === "" ? null : undefined; const k = "face-" + uid8(); await api.putMedia(k, face); S.media[k] = face; return k; }
function loginScreen(){
  return `<section class="card login-card" aria-labelledby="login-title">
    <h1 id="login-title" class="login-brand only">${logoWord("qll")}<span class="sr-only">퀘스트</span></h1>
    ${TRIAL ? `<button type="button" class="btn big full" data-act="preview-login">바로 시작하기</button>
    <p class="facehint login-note">회원가입 없이 바로 쓸 수 있는 체험판이에요.<br>기록은 이 기기의 이 브라우저에만 저장돼요.</p>` : `<button type="button" class="btn big full" data-act="preview-login">로그인</button>
    <p class="login-divider">처음 오셨나요?</p><button type="button" class="btn big full kakao-signup" data-act="preview-kakao">카카오톡으로 가입하기</button>
    <p class="facehint login-note">두 버튼 모두 계정 생성 없이 프로필 만들기로 이동해요.</p>`}</section>`;
}
/* 처음 시작: 프로필 만들기(사진은 골라도 되고 안 골라도 된다 + 이름). 캐릭터 기능은 없앴다(2026-12-23) */
function onboarding(){
  return `<h1 class="hello">프로필 만들기</h1>
    <section class="card" aria-label="프로필 만들기"><form data-form="profile">
      ${photoBlock(S.ob.face || "")}
      <div class="field"><label class="lab" for="nick">이름</label><input type="text" id="nick" maxlength="10" data-cnt="10" value="${esc(S.drafts.nick||"")}" required><p class="fcnt" id="cnt-nick">${[...String(S.drafts.nick||"")].length}/12</p></div>
      <button class="btn big full" type="submit" ${S.busy || S.ob.making ? "disabled":""}>시작하기</button></form></section>`;
}

/* ================= activity ================= */
function activityItems(){
  if (!S.me) return [];
  const out = [];
  for (const p of Object.values(S.feed)){ if (p.author !== S.me) continue;
    for (const [u,r] of Object.entries(p.reactions||{})) if (on(r) && u !== S.me) out.push({type:"like", who:u, at:r.at, p}); }
  for (const c of Object.values(S.replies)){
    const p = S.feed[c.postId]; if (!p) continue; const parent = c.parentId && S.replies[c.parentId];
    if (c.author !== S.me && (p.author === S.me || (parent && parent.author === S.me))) out.push({type:"reply", who:c.author, text:c.text, at:c.createdAt, p, toMe:!!(parent && parent.author === S.me)});
    if (c.author === S.me) for (const [u,t] of Object.entries(c.likes||{})) if (on(t) && u !== S.me) out.push({type:"rlike", who:u, text:c.text, at:t, p});
  }
  for (const f of Object.values(S.follows)) if (f.to === S.me && f.from !== S.me) out.push({type:"follow", who:f.from, at:f.at});
  /* 기한이 지난 내 메인 퀘스트·스테이지(2026-12-23): 마감 다음 날 0시에 알림 하나 */
  for (const g of Object.values(S.projects)) if (g.owner === S.me && !isCx(g) && isOver(g)) out.push({type:"due", g, at:pd(addD(g.end, 1)).getTime()});
  const N = getSet().notif, key = {like:"like", rlike:"like", reply:"reply", follow:"follow"};
  return out.filter(x => N[key[x.type]] !== false && !isBlocked(x.who)).sort((a,b) => b.at - a.at).slice(0, 120);
}
function actText(x){
  const nm = `<b>${esc(nameOf(x.who))}</b>`;
  return x.type === "like" ? `❤️ ${nm}님이 좋아요를 눌렀어요` : x.type === "rlike" ? `❤️ ${nm}님이 내 답글에 좋아요를 눌렀어요` : x.type === "reply" ? `💬 ${nm}님: ${esc(x.text)}` : `👋 ${nm}님이 팔로우했어요`;
}
const snippet = p => p.text || (p.ref ? p.ref.label : "") || "사진";
function viewActivity(){
  const items = activityItems(), newN = items.filter(x => x.at > S.actSeenView).length;
  let h = `<h2 class="hello">${newN ? `새 알림이<br><em>${newN}개</em> 있어요` : "새 알림을<br>모두 확인했어요"}</h2>`;
  const reqs = followReqs();
  if (reqs.length) h += `<p class="sect3">팔로우 요청 ${reqs.length}</p><section class="card tight freqs">${reqs.map(x => `<div class="row">${av(x.uid, 40)}<span class="t"><b>${esc(nameOf(x.uid))}</b><small>${ago(x.at)}</small></span><button class="btn sm" data-act="freq-ok" data-u="${esc(x.uid)}">수락</button><button class="btn sec sm" data-act="freq-no" data-u="${esc(x.uid)}">거절</button></div>`).join("")}</section>`;
  if (!items.length) return h + (reqs.length ? "" : `<div class="card empty">아직 알림이 없어요.</div>`);
  const row = x => {
    const nm = `<b style="font-weight:700;display:inline">${esc(nameOf(x.who))}</b>`; let title = "", sub = "", right = "";
    if (x.type === "like"){ title = `${nm}님이 내 기록에 좋아요를 눌렀어요`; sub = snippet(x.p); right = `<span style="color:var(--heart);display:flex;width:22px">${I.heartOn}</span>`; }
    else if (x.type === "rlike"){ title = `${nm}님이 내 답글에 좋아요를 눌렀어요`; sub = x.text; right = `<span style="color:var(--heart);display:flex;width:22px">${I.heartOn}</span>`; }
    else if (x.type === "reply"){ title = x.toMe ? `${nm}님이 내 답글에 답했어요` : `${nm}님이 답글을 남겼어요`; sub = x.text; }
    else if (x.type === "due"){ const sp = isProj(x.g);
      return `<div class="row ${x.at > S.actSeenView ? "new":""}" data-act="project" data-p="${esc(x.g.id)}" role="button" tabindex="0"><span class="acdue" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span><span class="t"><b style="white-space:normal;font-weight:700">${esc(x.g.title)}</b><small>${sp ? "스테이지" : "메인 퀘스트"} · 기한 ${dday(x.g.end).replace(/<[^>]*>/g, "")}</small></span></div>`; }
    else { title = `${nm}님이 회원님을 팔로우해요`; sub = ago(x.at); right = isFollowing(S.me, x.who) || !S.canWrite ? "" : `<button class="btn soft sm" data-act="follow" data-u="${esc(x.who)}">맞팔로우</button>`; }
    return `<div class="row ${x.at > S.actSeenView ? "new":""}" ${x.p?`data-act="open" data-p="${x.p.id}" role="button" tabindex="0"`:""}>${av(x.who, 42)}<span class="t"><b style="white-space:normal;font-weight:500">${title}</b><small>${esc(sub)}${x.type!=="follow"?` · ${ago(x.at)}`:""}</small></span>${right}</div>`;
  };
  const shown = items.slice(0, S.actN || 10), td = shown.filter(x => Date.now()-x.at < DAY), old = shown.filter(x => Date.now()-x.at >= DAY);
  return h + (td.length ? `<section class="card tight"><div class="ch"><h2>오늘</h2></div>${td.map(row).join("")}</section>` : "") + (old.length ? `<section class="card tight"><div class="ch"><h2>이전 알림</h2></div>${old.map(row).join("")}</section>` : "")
    + (items.length > shown.length ? `<button class="btn sec full" data-act="actmore">더 보기 <span class="num" style="margin-left:4px;color:var(--muted)">${items.length - shown.length}</span></button>` : "");
}

/* ================= pill, stories, media ================= */
function pendingNew(){ return feedSorted().filter(p => p.createdAt > S.ackAt && p.author !== S.me); }
function renderPill(){
  const el = $("#pill");
  if (S.view.name !== "feed" || S.mode === "loading"){ setHtml(el, ""); return; }
  const items = pendingNew();
  if (items.length && scrollY < 120){ S.ackAt = Date.now(); setHtml(el, ""); return; }
  if (!items.length){ setHtml(el, ""); return; }
  const who = [...new Set(items.map(i => i.author))].slice(0,3);
  setHtml(el, `<button data-act="newpill">↑ <span class="stackav">${who.map(u => av(u, 20, false)).join("")}</span>새 스토리 ${items.length}개</button>`);
}
/* 커뮤니티(모바일): 아래로 스크롤하면 아래 메뉴를 숨기고, 위로 올리면 다시 보여 준다 */
let navY = 0; window.addEventListener("scroll", () => { const y = scrollY, d = y - navY;
  if (S.view.name !== "feed" || y < 60){ document.body.classList.remove("navhide"); navY = y; return; }
  if (Math.abs(d) < 8) return; document.body.classList.toggle("navhide", d > 0); navY = y; }, {passive:true});
let scT = 0; window.addEventListener("scroll", () => { clearTimeout(scT); scT = setTimeout(() => { if (S.view.name === "feed") renderPill(); }, 120); }, {passive:true});
/* 가로로 넘치는 칩 줄: 다시 그려도 처음으로 돌아가지 않고, 선택한 칩이 보이게 가운데로 맞춘다 */
function keepChipsInView(root){ root.querySelectorAll("[data-swipe], .chips, .seg").forEach(el => { if (el.scrollWidth <= el.clientWidth + 1) return; const on = el.querySelector('[aria-pressed="true"]'); if (!on) return;
  const want = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; el.scrollLeft = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, want)); }); }
/* 화면을 옆으로 밀면 칩도 옆으로(퀘스트·대시보드·자료실·캘린더 일/주/월/연. 주 보기 표는 자체 가로 스크롤이라 제외): 손가락을 왼쪽으로 밀면 다음 칩, 오른쪽이면 이전 칩 */
{ let sw = null;
  document.addEventListener("touchstart", e => { sw = null; if (S.compose || e.touches.length !== 1) return; const t = e.target;
    // 화면 본문 어디서든(글 아래 빈 곳 포함). 상단·메뉴·팝업, 입력칸, 가로로 넘기는 영역은 제외
    if (!t.closest || t.closest("#topbar,#nav,.nav,#drawer,#overlay,#toast,#replybar,input,textarea,select,[contenteditable],.chips,.seg,.car,.twc,.wgrid")) return; /* 메인 퀘스트 카드(길게 눌러 순서 바꾸기) 위에서도 밀면 넘어간다 */
    for (let el = t; el && el !== document.body; el = el.parentElement){ if (el.scrollWidth > el.clientWidth + 24 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return; }
    /* 캘린더(대시보드 아래·캘린더 메뉴)에서 밀면 기간을 넘긴다: 일은 어제·내일, 월은 지난달·다음 달, 연은 작년·내년. 주 보기는 시간표를 옆으로 미는 화면이라 넘기지 않는다 */
    const cr = t.closest(".dcal") || (S.view.name === "cal" ? $("#app") : null);
    if (cr){ if (!S.cal || S.cal.mode === "week") return; sw = {x:e.touches[0].clientX, y:e.touches[0].clientY, at:Date.now(), g:cr, cal:true}; return; }
    const g = $("#app [data-swipe]"); if (!g) return; sw = {x:e.touches[0].clientX, y:e.touches[0].clientY, at:Date.now(), g}; }, {passive:true});
  document.addEventListener("touchend", e => { const s0 = sw; sw = null; if (!s0 || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - s0.x, dy = e.changedTouches[0].clientY - s0.y;
    if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - s0.at > 700 || !document.contains(s0.g)) return;
    if (document.body.classList.contains("reo-lock") || (S._reoJust && Date.now() - S._reoJust < 600)) return; /* 순서 바꾸기로 끌던 손가락이면 넘기지 않는다 */
    if (s0.cal){ const st = s0.g.querySelector(`[data-act="cstep"][data-v="${dx < 0 ? 1 : -1}"]`); if (st) st.click(); return; }
    const bs = [...s0.g.querySelectorAll("button[data-act]")].filter(b => !b.disabled && b.offsetParent), i = bs.findIndex(b => b.getAttribute("aria-pressed") === "true");
    const nb = bs[i + (dx < 0 ? 1 : -1)]; if (i >= 0 && nb) nb.click(); }, {passive:true});
}
/* 긴 스토리 글: 다섯 줄까지만 보여 주고, 실제로 잘린 글에만 '더보기'를 띄운다 */
function markClamped(root){ root.querySelectorAll(".txt.pclamp").forEach(el => { const b = el.parentNode.querySelector(".tmore"); if (b) b.hidden = !(el.scrollHeight > el.clientHeight + 2); }); }
function loadMedia(root){ markClamped(root); keepChipsInView(root); root.querySelectorAll("textarea[data-grow]").forEach(growFit);
  root.querySelectorAll("[data-k]").forEach(el => {
    const k = el.dataset.k;
    if (mediaSrc(k)){ const im = el.querySelector("img"), src = mediaSrc(k); if (!im) el.innerHTML = `<img src="${esc(src)}" alt="" draggable="false">`; return; }
    if (S.mediaLoading.has(k) || !api) return; S.mediaLoading.add(k);
    api.getMedia(k).then(src => { if (src){ S.media[k] = src; schedule(); } }).catch(() => {});
  });
}
function shrinkImg(src, max, target){
  return new Promise(res => { const img = new Image(); img.onload = () => { const c = document.createElement("canvas"); let m = max, q = .8, out = src;
    for (let i = 0; i < 6; i++){ const k = Math.min(1, m/Math.max(img.naturalWidth, img.naturalHeight)); c.width = Math.round(img.naturalWidth*k); c.height = Math.round(img.naturalHeight*k);
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0,0,c.width,c.height); x.drawImage(img,0,0,c.width,c.height); out = c.toDataURL("image/jpeg", q); if (out.length < target) break; m *= .8; q = Math.max(.5, q-.08); }
    res(out); }; img.onerror = () => res(src); img.src = src; });
}
function compress(file){
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const c = document.createElement("canvas"); let max = 1080, q = .76, out = "";
      for (let i = 0; i < 7; i++){ const s = Math.min(1, max/Math.max(img.naturalWidth, img.naturalHeight)); c.width = Math.max(1,Math.round(img.naturalWidth*s)); c.height = Math.max(1,Math.round(img.naturalHeight*s));
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0,0,c.width,c.height); x.drawImage(img,0,0,c.width,c.height); out = c.toDataURL("image/jpeg", q); if (out.length < 170000) break; max *= .8; q = Math.max(.45, q-.07); }
      URL.revokeObjectURL(url); res(out); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("이 사진은 열 수 없어요. JPG나 PNG로 골라 주세요")); };
    img.src = url;
  });
}
let pickCb = null;
/* 이미 올라간 사진(주소)을 다시 올릴 수 있게 data: 주소로 바꾼다 */
async function asDataUrl(src){ if (!src || String(src).startsWith("data:")) return src; const r = await fetch(src); if (!r.ok) throw new Error("사진을 불러오지 못했어요. 잠시 후 다시 해 주세요"); const bl = await r.blob(); return await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => no(new Error("사진을 불러오지 못했어요")); fr.readAsDataURL(bl); }); }
function choosePhotos(multiple, cb){ const f = $("#fileIn"); f.multiple = multiple; f.value = ""; pickCb = cb; f.click(); }
$("#fileIn").addEventListener("change", async e => { const files = [...e.target.files], cb = pickCb; pickCb = null; if (!files.length || !cb) return;
  /* 큰 사진은 줄이는 데 시간이 걸린다: 0.3초가 넘으면 '사진 준비 중' 알림을 띄우고, 끝나면 내린다 */
  let prep = false; const slow = setTimeout(() => { prep = true; toast(`<span class="spin" aria-hidden="true"></span>사진을 준비하는 중…`, 20000); }, 300);
  const out = [], bad = []; for (const f of files){ try{ out.push(await compress(f)); }catch(err){ bad.push(err.message); } }
  clearTimeout(slow); if (prep) $("#toast").classList.remove("show"); if (bad.length) toast(esc(bad[0])); if (out.length) cb(out); });

/* ================= sheets ================= */
function openSheet(c){ if (c) delete S.drafts["pp-in"]; S.compose = c; renderSheet(); }
/* 자료 작성 화면은 완료 버튼 없이 닫을 때(뒤로) 자동 저장한다. 아무것도 안 적었으면 그냥 닫는다 */
/* 처음 쓰는 사람을 위한 튜토리얼: 대시보드의 실제 화면을 어둡게 덮고 한 곳씩 밝혀 설명한다(시안 A, 2026-12-20).
   환영 창을 닫으면 한 번 나오고, 설정의 '튜토리얼 다시 보기'로 다시 볼 수 있다. 짚을 곳은 폰·PC에서 보이는 것을 차례로 찾는다 */
const TOUR = [
  {t:"메인 퀘스트", d:"이루고 싶은 큰 목표예요. 스테이지와 미션으로 나눠서 하나씩 깨 나가요.", q:[".wd-ggrid > .pgc", ".wd-goals"]},
  {t:"오늘 할 일", d:"일일 퀘스트·미션·저널을 여기서 체크해요. 끝낼 때마다 경험치와 코인이 쌓여요.", q:[".wd-chips", ".wd-bot"]},
  {t:"남기기", d:"스토리나 떠오른 생각(브레인 덤프)을 바로 적어요.", q:["#nav .nwr", "#nav .pcwr"]},
  {t:"캘린더", d:"날짜별로 미션과 일정을 한눈에 봐요.", q:[".dcal"]},
  {t:"상점", d:"모은 코인으로 내가 정한 보상을 사요.", q:['#nav a[href="#shop"]']}
];
const tourEl = i => { for (const q of TOUR[i].q){ const e = [...document.querySelectorAll(q)].find(x => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0; }); if (e) return e; } return null; };
let tourT = null;
function tourStart(){ if (!hasProfile() || S.compose) return; if (S.view.name !== "dash"){ go("dash"); setTimeout(tourStart, 400); return; } S.tour = {i:0}; tourGo(0); }
function tourGo(d){ const T = S.tour; if (!T) return; let i = T.i + d; while (i >= 0 && i < TOUR.length && !tourEl(i)) i += d || 1; if (i >= TOUR.length){ tourEnd(); return; } if (i < 0) return; T.i = i;
  const el = tourEl(i); const fixed = !!el.closest("#nav"); if (!fixed) el.scrollIntoView({block:"center", behavior:"smooth"}); clearTimeout(tourT); tourT = setTimeout(tourDraw, fixed ? 0 : 380); tourDraw(); }
function tourDraw(){ const T = S.tour; if (!T) return; const el = tourEl(T.i); if (!el){ tourEnd(); return; } const r0 = el.getBoundingClientRect(), L = Math.max(6, r0.left), R = Math.min(innerWidth - 6, r0.right), r = {left:L, right:R, width:R - L, top:r0.top, bottom:r0.bottom, height:r0.height} /* 옆으로 넘기는 줄은 화면 안쪽만 밝힌다 */, pad = 6, st = TOUR[T.i], n = TOUR.length, last = T.i === n - 1;
  let box = document.getElementById("tour"); if (!box){ box = document.createElement("div"); box.id = "tour"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "튜토리얼"); document.body.appendChild(box); document.documentElement.classList.add("touron"); }
  const below = innerHeight - r.bottom > 210 || r.top < 210, W = Math.min(360, innerWidth - 32), left = Math.max(16, Math.min(innerWidth - W - 16, r.left + r.width / 2 - W / 2));
  box.innerHTML = `<div class="tour-hole" style="left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px"></div>
    <div class="tour-bub" style="left:${left}px;width:${W}px;${below ? `top:${Math.min(innerHeight - 200, r.bottom + pad + 12)}px` : `bottom:${innerHeight - r.top + pad + 12}px`}"><small class="num">${T.i + 1} / ${n}</small><b>${st.t}</b><p>${st.d}</p>
    <div class="tour-btns"><button class="tour-skip" data-act="tour-skip">${last ? "" : "건너뛰기"}</button><span>${T.i ? `<button class="btn sec sm" data-act="tour-prev">이전</button>` : ""}<button class="btn sm" data-act="tour-next">${last ? "시작하기" : "다음"}</button></span></div></div>`; }
function tourEnd(){ S.tour = null; clearTimeout(tourT); LS.set("tourDone", 1); const box = document.getElementById("tour"); if (box) box.remove(); document.documentElement.classList.remove("touron"); }
window.addEventListener("resize", () => { if (S.tour) tourDraw(); });
window.addEventListener("scroll", () => { if (S.tour) tourDraw(); }, {passive:true});
document.addEventListener("keydown", e => { if (!S.tour) return; if (e.key === "Escape") tourEnd(); else if (e.key === "ArrowRight") tourGo(1); else if (e.key === "ArrowLeft") tourGo(-1); });
function closeSheet(){ const nc = S.compose; if (nc && nc.type === "welcome" && !LS.get("tourDone", 0)) setTimeout(tourStart, 450); /* 환영 창을 닫으면 튜토리얼 시작 */ if (nc && nc.type === "tpled"){ delete S.drafts["tp-l"]; const back = nc.back; closeSheet0(); if (back){ back.tplOpen = true; openSheet(back); } return; } if (nc && nc.type === "diary" && !nc.noSave && !nc.saving){ nc.saving = true; const ok = saveDiary(true, () => { nc.noSave = true; closeSheet(); });
    if (!ok){ nc.noSave = true; closeSheet(); } else Promise.resolve(ok).then(() => { if (!nc.noSave) nc.saving = false; }); return; }
  if (nc && nc.type === "note" && !nc.noSave && !nc.saving){ nc.saving = true; preserveSheetDrafts();
    const ok = saveNote(nc, (key, r, fresh) => { nc.noSave = true; closeSheet(); dumpDone(nc); if (r && fresh && r.xp > 0) toast("자료 완성!"); }, true);
    if (ok === false){ nc.noSave = true; closeSheet(); } else if (ok === undefined) nc.saving = false; else Promise.resolve(ok).then(() => { if (!nc.noSave) nc.saving = false; }); return; }
  closeSheet0(); }
function closeSheet0(){ const wasDiary = S.compose && S.compose.type === "diary"; if (LP && LP.sheet && !(S.compose && S.compose.type === "confirm" && S.parentSheet && LP.c === S.parentSheet)){ bkMenuClose(); const sb = $("#nfbksel"); if (sb) sb.hidden = true; LP = null; } if (S.compose && S.compose.type === "note" && (S.compose.newFiles || []).length){ S.compose.newFiles.forEach(FDB.del); S.compose.newFiles = []; } /* 미션·일정·퀘스트 추가 창을 닫으면 적던 이름은 남기지 않는다 */ if (S.compose && (S.compose.type === "taskadd" || S.compose.type === "add")){ ["ad-name","ta-name","ev-note","ev-place"].forEach(k => delete S.drafts[k]); } if (S.compose && S.compose.dumpId){ delete S.drafts["ad-name"]; delete S.drafts["ta-name"]; delete S.drafts["nf-title"]; } if (S.compose && (S.compose.type === "nttask" || S.compose.type === "tqpick" || S.compose.type === "ppick" || S.compose.type === "confirm") && (S.parentSheet || S.compose.type === "confirm")){ S.compose = S.parentSheet; S.parentSheet = null; } else { S.compose = null; S.parentSheet = null; } renderSheet(); if (wasDiary && !(S.compose && S.compose.type === "diary")){ S.planner = {cond:70, emo:null, share:false}; delete S.drafts["pl-text"]; render(); } /* 2026-12-23: 창에서 자동 저장하며 켜 둔 수정 상태도 끈다(대시보드에 옛 수정 화면이 남던 문제) */ /* 저널 창을 닫으면 대시보드 '오늘의 저널' 칸을 오늘 것으로 다시 그린다 */
  if (!S.compose && S.pendLv){ const pl = S.pendLv; S.pendLv = null; openSheet({type:"levelup", ...pl}); } }
const D = k => esc(S.drafts[k]||"");
function difficultySelector(c,kind,field='lv') {
  const levels=kind==='quest'?HLV:TLV, selected=lvKey(c[field]||(kind==='quest'?'easy':'normal'));
  return `<div class="field difficulty-selector" data-kind="${kind}"><span class="lab">난이도</span><div class="opts tri" role="group" aria-label="난이도">${Object.entries(levels).map(([k,l]) => `<button class="opt" data-act="cset" data-f="${field}" data-v="${k}" aria-pressed="${selected===k}"><span class="e">${l.e}</span><span class="t"><b>${l.n}</b></span></button>`).join('')}</div></div>`;
}
const RPTYPES = [["daily","매일"],["weekly","매주"],["biweekly","격주"],["every","N일마다"],["monthly","매월"],["monthn","N개월마다"],["runrest","하고 쉬기"]];
const STEPLIM = {rweeks:[2,4], revery:[2,30], rmonths:[1,12], ron:[1,13], roff:[1,13]};
// 화면에 보이는 기본값 = 저장되는 기본값(buildRepeat와 같아야 한다).
const STEPDEF = {rweeks:2, revery:3, rmonths:1, ron:2, roff:1};
const stepRow = (c, k, unit) => { const v = clampN(c[k] || STEPDEF[k], STEPLIM[k][0], STEPLIM[k][1]); /* − 값 + 를 칩 하나로(2026-12-26) */
  return `<span class="rstp"><button type="button" data-act="rstep" data-k="${k}" data-v="-1" aria-label="${unit} 줄이기">−</button><b aria-live="polite">${v}${unit}</b><button type="button" data-act="rstep" data-k="${k}" data-v="1" aria-label="${unit} 늘리기">+</button></span>`; };
function rdayPopup(c){
  return `<div class="rdayscrim" data-act="rdayclose"><div class="rdaypop" role="dialog" aria-modal="true" aria-label="날짜 선택"><div class="rdhead"><b>날짜 선택</b><button class="link" data-act="rdayclose">닫기</button></div><div class="rdgrid">${Array.from({length:31}, (_, i) => i+1).map(d => `<button class="rdcell ${c.rday === d ? "on" : ""}" data-act="rday" data-v="${d}" aria-pressed="${c.rday === d}">${d}</button>`).join("")}</div></div></div>`;
}
/* 반복 칩 4개(2026-12-26): 매일 · 매주(요일+간격) · N일(N일마다 / 하고 쉬기) · N개월(날짜 · 몇째 주 요일 · 마지막 날, 12개월=매년). 저장 형식은 그대로 */
const RPT_G = [["day","매일"],["week","매주"],["nday","N일"],["month","N개월"]];
const rptGroup = t => !t ? "" : t === "daily" ? "day" : t === "weekly" || t === "biweekly" ? "week" : t === "every" || t === "runrest" ? "nday" : "month";
const RPT_SHORT = {daily:"매일", weekly:"매주", biweekly:"매주", every:"N일", runrest:"N일", monthly:"N개월", monthn:"N개월", monthwd:"N개월"};
const rptChip = c => `<button class="chip pchip rpsel" data-act="rptopen" aria-haspopup="dialog" aria-pressed="${!!c.rpt}"><svg class="rpic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2.5l3 3-3 3"/><path d="M4 11v-1.5a4 4 0 0 1 4-4h12"/><path d="M7 21.5l-3-3 3-3"/><path d="M20 13v1.5a4 4 0 0 1-4 4H4"/></svg><span>${c.rpt ? RPT_SHORT[c.rpt] || "반복" : "반복"}</span></button>`;
const startLabel = d => { const x = pd(d || today()); return d === today() ? "오늘부터" : `${x.getMonth()+1}월 ${x.getDate()}일부터`; };
function repeatField(c){
  if (!c.days) c.days = [1,3,5];
  if (c.rpt == null) c.rpt = c.days.length === 7 ? "daily" : "weekly";
  if (!c.ranchor) c.ranchor = today();
  if (!c.rday) c.rday = 15;
  const t = c.rpt, days = c.days;
  let sub = ""; const G = rptGroup(t);
  if (G === "week"){ const wk = t === "biweekly" ? clampN(c.rweeks || 2, 2, 4) : 1;
    sub = `<div class="field"><span class="lab">요일</span><div class="chips">${[1,2,3,4,5,6,0].map(i => `<button class="chip" data-act="qday" data-v="${i}" aria-pressed="${days.includes(i)}">${WD[i]}</button>`).join("")}</div>${fe(c, "days")}</div>
      <div class="field"><span class="lab">간격</span><div class="chips">${[1,2,3,4].map(n => `<button class="chip" data-act="rwk" data-v="${n}" aria-pressed="${wk === n}">${n === 1 ? "매주" : n + "주마다"}</button>`).join("")}</div></div>`;
  } else if (G === "nday" && t === "every"){
    sub = `<div class="field"><span class="lab">간격</span><div class="chips">${stepRow(c,"revery","일마다")}</div><button type="button" class="rrest" data-act="rrest" data-v="1">+ 쉬는 날 넣기 <small>예: 2일 하고 1일 쉬기</small></button></div>${datePick(c, "ranchor", "시작일", false, true)}`;
  } else if (G === "month"){ const md = c.rmode || "day";
    sub = `<div class="field"><span class="lab">간격</span><div class="chips">${stepRow(c,"rmonths","개월마다")}</div></div>
      <div class="field"><span class="lab">언제</span><div class="chips">${[["day","날짜"],["wd","몇째 주 요일"],["last","마지막 날"]].map(([k,l]) => `<button class="chip" data-act="rmode" data-v="${k}" aria-pressed="${md === k}">${l}</button>`).join("")}</div></div>` +
      (md === "day" ? `<div class="field"><span class="lab">날짜</span><div class="chips"><button class="chip" data-act="rdayopen" aria-haspopup="dialog">📅 ${c.rday}일</button></div></div>${c._rd ? rdayPopup(c) : ""}` :
       md === "wd" ? `<div class="field"><span class="lab">몇째 주</span><div class="chips">${[1,2,3,4,5,-1].map(n => `<button class="chip" data-act="rnth" data-v="${n}" aria-pressed="${+(c.rnth || 1) === n}">${n === -1 ? "마지막" : NTH[n - 1]}</button>`).join("")}</div></div><div class="field"><span class="lab">요일</span><div class="chips">${[1,2,3,4,5,6,0].map(i => `<button class="chip" data-act="rwdset" data-v="${i}" aria-pressed="${+(c.rwd ?? 1) === i}">${WD[i]}</button>`).join("")}</div></div>` : "") +
      (+c.rmonths > 1 ? datePick(c, "ranchor", "시작 달", false, true) : "");
  } else if (t === "runrest"){
    /* 하고 쉬기: 하는 날·쉬는 날·쉬는 요일을 한 줄에(시안 A). 쉬는 요일 칩을 누르면 아래에 요일 고르기 */
    const dw = (k, unit) => { const [lo, hi] = STEPLIM[k], v = clampN(c[k] || STEPDEF[k], lo, hi); /* +/- 대신 굴려서 고르는 일 수 휠(2026-12-22) */
      return `<div class="dwbox"><div class="twc dwc" data-dw="${k}" data-lo="${lo}" data-sel="${v - lo}" role="listbox" aria-label="${unit}"><i></i>${Array.from({length:hi - lo + 1}, (_, n) => `<span>${lo + n}</span>`).join("")}<i></i></div><span class="dwu">${unit}</span></div>`; };
    const stp = (k, unit) => { const v = clampN(c[k] || STEPDEF[k], STEPLIM[k][0], STEPLIM[k][1]); return `<span class="rstp"><button type="button" data-act="rstep" data-k="${k}" data-v="-1" aria-label="${unit} 줄이기">−</button><b aria-live="polite">${v}${unit}</b><button type="button" data-act="rstep" data-k="${k}" data-v="1" aria-label="${unit} 늘리기">+</button></span>`; };
    const od = WDORD.filter(i => (c.roffd || []).includes(i));
    sub = `<div class="field"><span class="lab">하는 날 · 쉬는 날</span><div class="rrrow">${stp("ron","일 하기")}${stp("roff","일 쉬기")}<button type="button" class="roffc" data-act="roffpop" aria-expanded="${!!c._roffp}" aria-pressed="${od.length > 0}">${od.length ? od.map(i => WD[i]).join("·") + " 쉼" : "쉬는 요일"}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button></div>${c._roffp ? `<div class="roffpop" role="group" aria-label="쉬는 요일">${[1,2,3,4,5,6,0].map(i => `<button type="button" data-act="roffd" data-v="${i}" aria-pressed="${od.includes(i)}">${WD[i]}</button>`).join("")}</div>` : ""}<button type="button" class="rrest off" data-act="rrest" data-v="0">− 쉬는 날 빼기</button></div>${datePick(c, "ranchor", "시작일", false, true)}`;
  }
  /* 반복(2026-12-26): 따로 칸을 두지 않고 실행 계획 줄 맨 앞 칩(rptChip). 누르면 팝업에서 종류와 세부 설정을 고르고 '적용' */
  const pop = c._rp ? `<div class="dppop" data-act="dpstay"><div class="dppop-in rppop rppop2" data-act="dpstay" role="dialog" aria-label="반복"><div class="dppop-h"><b class="dppop-t">반복</b><button class="iconbtn" data-act="rptopen" aria-label="닫기">${I.close}</button></div><div class="chips rptypes">${RPT_G.map(([k,l]) => `<button class="chip" data-act="rptg" data-v="${k}" aria-pressed="${G === k}">${l}</button>`).join("")}</div>${sub}<button class="btn big full rpapply" data-act="rptopen"${t ? "" : " disabled"}>적용</button></div></div>` : "";
  return `${fe(c, "rpt")}${pop}`;
}
function buildRepeat(c){
  const t = c.rpt || "weekly";
  const days = (c.days || []).slice().sort((a,b) => WDORD.indexOf(a) - WDORD.indexOf(b));
  const anchor = c.ranchor || today();
  if (t === "daily") return {type:"daily"};
  if (t === "weekly") return {type:"weekly", days};
  if (t === "biweekly") return {type:"biweekly", weeks:clampN(c.rweeks || 2, 2, 4), days, anchor};
  if (t === "every") return {type:"every", every:clampN(c.revery || 3, 2, 30), anchor};
  if (t === "monthly" || t === "monthn" || t === "monthwd"){ const months = clampN(c.rmonths || 1, 1, 12), day = c.rmode === "last" ? 31 : clampN(c.rday || 15, 1, 31);
    if (c.rmode === "wd") return {type:"monthwd", months, nth:+c.rnth === -1 ? -1 : clampN(c.rnth || 1, 1, 5), wd:clampN(c.rwd ?? 1, 0, 6), anchor};
    return months === 1 ? {type:"monthly", day} : {type:"monthn", months, day, anchor}; }
  const offDays = WDORD.filter(i => (c.roffd || []).includes(i)).slice(0, 6); /* 7요일 모두 쉬면 할 날이 없어 최대 6개 */
  return {type:"runrest", on:clampN(c.ron || 2, 1, 13), off:clampN(c.roff || 1, 1, 13), anchor, ...(offDays.length ? {offDays} : {})};
}
const needsDays = t => t === "weekly" || t === "biweekly";
/* 실행 계획: 장소(미션·일일) + 앞 행동(일일, 다른 일일과 연결 가능) */
const PIN = `<svg class="pmi" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/></svg>`;
const AFT = `<svg class="pmi" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4v7a4 4 0 0 0 4 4h10"/><path d="M15 11l4 4-4 4"/></svg>`;
const afterOf = q => { const a = q && q.afterId && S.mine[q.afterId]; return a && a.kind === "quest" ? `${a.name} 후` : (q && q.after) || ""; };
const placeAt = p => !p ? "" : /(에서|에)$/.test(p) ? p : p + "에서";
function planSentence(name, time, place, after){
  const w = [time ? tmLabel(time) : "", placeAt(place)].filter(Boolean).join(" ");
  return [after, w].filter(Boolean).join(", ") + (after || w ? " " : "") + (name || "");
}
const chainsTo = (from, target) => { let id = from, n = 0; while (id && n++ < 50){ if (id === target) return true; id = (S.mine[id] || {}).afterId; } return false; };
const afterLabel = c => c.afterId && S.mine[c.afterId] ? `${S.mine[c.afterId].name} 후` : (c.after || "");
const planName = c => S.drafts[c.type === "taskadd" ? "ta-name" : c.type === "tedit" ? "te-name" : c.type === "hedit" ? "he-name" : "ad-name"] || "";
/* 퀘스트 선택 팝업(모든 화면 공통): 메인 이름을 누르면 바로 연결, 오른쪽 '스테이지 N ›'을 누르면 팝업 안에서 스테이지 목록으로 */
/* 퀘스트 연결(모든 화면 공통): 아래에서 올라오는 시트. 메인 퀘스트는 진행 막대·D-day 카드, 스테이지는 카드 안 칩으로 바로 고른다 */
function questPop(o){ const live = x => x.status !== "done" && !isCx(x) && !isPlanned(x), /* 진행 중인 것만 */ mains = goalsOf(S.me).filter(live).sort(gOrder);
  const orphan = o.onlyMain ? [] : Object.values(S.projects).filter(p => live(p) && p.owner === S.me && p.parentId && !mains.some(g => g.id === p.parentId));
  /* 메인 퀘스트는 카드 머리(제목을 누르면 메인 선택), 스테이지는 그 아래 들여 쓴 줄로 구분 */
  /* o.drill: 스테이지는 그 메인 퀘스트를 고른 뒤에만 펼친다(미션 추가·수정) */
  const CK = `<svg class="qsck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
  /* o.drill(미션): 스테이지가 있는 메인 퀘스트는 누르면 펼쳐지고, 펼친 안에서 '메인 퀘스트에 바로 연결' 또는 스테이지를 고른다. 고르면 바로 닫힌다. */
  const dcard = g => { const ss = subsOf(g.id).filter(live), mon = o.cur === g.id, inS = ss.some(x => x.id === o.cur);
    if (!ss.length) return `<div class="qsc ${mon ? "on" : ""}" data-qt="${esc(g.title || "")}"><button class="qsh ${mon ? "sel" : ""}" data-act="${o.set}" data-v="${g.id}" aria-pressed="${mon}"><b>${esc(g.title)}</b>${g.end ? `<small>${dday(g.end)}</small>` : ""}${mon ? CK : ""}</button></div>`;
    const open = o.sub === g.id || (o.sub == null && (mon || inS));
    return `<div class="qsc qacc ${mon || inS ? "on" : ""} ${open ? "open" : ""}" data-qt="${esc((g.title || "") + " " + ss.map(x => x.title).join(" "))}"><button class="qsh" data-act="${o.subAct}" data-v="${open ? "" : g.id}" aria-expanded="${open}"><b>${esc(g.title)}</b>${g.end ? `<small>${dday(g.end)}</small>` : ""}<small class="qsn">${inS && !open ? esc(S.projects[o.cur].title) : `스테이지 ${ss.length}`}</small><svg class="qschev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      ${open ? `<div class="qsst"><button class="qsr qsmain ${mon ? "sel" : ""}" data-act="${o.set}" data-v="${g.id}" aria-pressed="${mon}"><span class="qsrt">메인 퀘스트에 바로 연결</span>${mon ? CK : ""}</button>${ss.map(x => `<button class="qsr ${o.cur === x.id ? "sel" : ""}" data-act="${o.set}" data-v="${x.id}" aria-pressed="${o.cur === x.id}"><span class="qsrt">${esc(x.title)}</span>${x.end ? `<small>${dday(x.end)}</small>` : ""}${o.cur === x.id ? CK : ""}</button>`).join("")}</div>` : ""}</div>`; };
  const card = g => { if (o.drill) return dcard(g); const ss0 = o.onlyMain ? [] : subsOf(g.id).filter(live), mon = o.cur === g.id, inS = ss0.some(x => x.id === o.cur), ss = o.drill && !(o.sub === g.id || mon || inS) ? [] : ss0;
    return `<div class="qsc ${mon || inS ? "on" : ""}" data-qt="${esc((g.title || "") + " " + ss.map(x => x.title).join(" "))}"><button class="qsh ${mon ? "sel" : ""}" data-act="${o.set}" data-v="${g.id}" aria-pressed="${mon}"><b>${esc(g.title)}</b>${o.drill && ss0.length && !ss.length ? `<small class="qsn">스테이지 ${ss0.length}</small>` : ""}${g.end ? `<small>${dday(g.end)}</small>` : ""}${mon ? `<svg class="qsck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>` : ""}</button>
      ${ss.length ? `<div class="qsst">${ss.map(x => `<button class="qsr ${o.cur === x.id ? "sel" : ""}" data-act="${o.set}" data-v="${x.id}" aria-pressed="${o.cur === x.id}"><span class="qsrt">${esc(x.title)}</span>${x.end ? `<small>${dday(x.end)}</small>` : ""}${o.cur === x.id ? `<svg class="qsck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>` : ""}</button>`).join("")}</div>` : ""}</div>`; };
  const list = mains.map(card).join("") + orphan.map(x => `<div class="qsc ${o.cur === x.id ? "on" : ""}" data-qt="${esc(x.title)}"><button class="qsr ${o.cur === x.id ? "sel" : ""}" data-act="${o.set}" data-v="${x.id}"><span class="qsrt">${esc(x.title)}</span></button></div>`).join("");
  const many = mains.length + orphan.length > 4;
  return `<div class="qsheet-bg${o.center ? " center" : ""}" data-act="qsbg"><div class="qsheet" data-act="dpstay" role="dialog" aria-label="${esc(o.title)}">${o.center ? "" : `<div class="qsgrab" aria-hidden="true"></div>`}<div class="qshd"><b>${esc(o.title)}</b><button class="iconbtn" data-act="${o.close}" aria-label="닫기">${I.close}</button></div>
    ${many ? `<input class="qsfind" type="search" placeholder="퀘스트 찾기" aria-label="퀘스트 찾기" data-qfind>` : ""}
    <div class="qslist">${list || `<p class="empty-row">진행 중인 ${o.onlyMain ? "메인 " : ""}퀘스트가 없어요.</p>`}</div>${o.cur && !o.noOff ? `<button class="qsoff" data-act="${o.set}" data-v="">연결 안 함</button>` : ""}</div></div>`; }
document.addEventListener("input", e => { if (!e.target || !e.target.matches || !e.target.matches("[data-qfind]")) return; const q = e.target.value.trim().toLowerCase(); e.target.closest(".qsheet").querySelectorAll(".qsc").forEach(el => { el.hidden = !!q && !(el.dataset.qt || "").toLowerCase().includes(q); }); });
/* 미션·일일·스토리·스테이지 화면에서 띄우는 퀘스트 팝업(c.qp). 모두 화면 가운데(2026-12-23) */
function sheetQPop(c){ const q = c && c.qp; if (!q) return "";
  if (q.kind === "pp") return questPop({title:"메인 퀘스트 선택", cur:c.parentId, onlyMain:true, noOff:true, center:true, set:"ppset", close:"qpclose"});
  const drill = !q.m && ["taskadd","tedit"].includes(c.type) || (c.type === "add" && c.kind === "once" && !q.m);
  if (drill) q.drillPick = true;
  return questPop({title:q.m === "main" ? "메인 퀘스트 연결" : "퀘스트 연결", cur:q.m === "ref" ? (c.ref || {}).id : c.projectId, onlyMain:q.m === "main", sub:q.sub, drill, center:true, set:"tqset", subAct:"tqsub", close:"qpclose"}); }
const ppWrap = (t, close, body) => `<div class="dppop" data-act="dpstay"><div class="dppop-in" data-act="dpstay" role="dialog" aria-label="${t}"><div class="dppop-h"><b class="dppop-t">${t}</b><button class="iconbtn" data-act="${close}" aria-label="닫기">${I.close}</button></div>${body}</div></div>`;
function planPop(c){
  const k = c._pp, after = k === "after";
  const cands = after ? mineOf("quest").filter(q => q.active !== false && q.id !== c.id && !(c.id && chainsTo(q.id, c.id))).sort((a,b) => (a.createdAt||0) - (b.createdAt||0)) : [];
  const v = after ? (c.afterId ? "" : c.after || "") : c.place || "";
  return ppWrap(after ? "앞 행동" : "장소", "ppclose", `<p class="pphint">${after ? "이 일을 무엇을 한 뒤에 할까요?" : "어디서 할까요?"}</p>
    <div class="ppin"><input type="text" id="pp-in" maxlength="${after ? 40 : 30}" placeholder="${after ? "예: 점심 먹은 후" : "예: 책상 앞"}" value="${esc(v)}" autocomplete="off"></div>
    ${cands.length ? `<button class="btn sec full ppqbtn" data-act="ppq-tog" aria-expanded="${!!c._ppq}">${c.afterId && S.mine[c.afterId] ? `내 일일 퀘스트 뒤에 · ${esc(S.mine[c.afterId].name)}` : "내 일일 퀘스트 뒤에 붙이기"}</button>${c._ppq ? `<div class="pplist ppscroll">${cands.map(q => `<button class="row rpitem" data-act="aftq" data-v="${q.id}" aria-pressed="${c.afterId === q.id}"><span class="t"><b>${esc(q.name)}</b></span>${c.afterId === q.id ? `<span class="pick">✓</span>` : ""}</button>`).join("")}</div>` : ""}` : ""}
    <div class="ppbtns">${(after ? afterLabel(c) : c.place) ? `<button class="btn ghost" data-act="ppclr">지우기</button>` : ""}<button class="btn primary" data-act="ppok">확인</button></div>`);
}
/* 일정 시간: 한 줄("11/18 (수) 15:00 – 16:00")을 누르면 날짜 줄 + 시작·종료 시간 바퀴가 함께 열린다. 종일·여러 날은 칩. */
const evDL = d => { const x = pd(d); return `${x.getMonth()+1}/${x.getDate()} (${WD[x.getDay()]})`; };
const evDurTxt = c => { if (c.allday || (c.edate || c.due) !== c.due || !c.time || !c.etime) return ""; const [a, b2] = c.time.split(":").map(Number), [e1, e2] = c.etime.split(":").map(Number), m = e1*60 + e2 - a*60 - b2; return m > 0 ? (m >= 60 ? `${Math.floor(m/60)}시간${m % 60 ? ` ${m % 60}분` : ""}` : `${m}분`) : ""; };
const evWhenText = c => { const ed = c.edate && c.edate > c.due ? c.edate : "", d = evDurTxt(c);
  const main = c.allday ? `${evDL(c.due)}${ed ? ` – ${evDL(ed)}` : ""} 종일` : ed ? `${evDL(c.due)} ${tmLabel(c.time)} – ${evDL(ed)} ${tmLabel(c.etime)}` : `${evDL(c.due)} ${tmLabel(c.time)} – ${tmLabel(c.etime)}`;
  return `<span class="num">${main}</span>${d ? `<em>${d}</em>` : ""}`; };
const CLOCK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
const CALI = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>`;
/* 시작 | 종료를 좌우로 항상 보여 준다(누른 칸의 날짜·시간이 기본값). 날짜를 누르면 달력, 시간을 누르면 시간 바퀴가 아래에 열린다. */
const evCol = (c, lab, dk2, tk) => `<div class="evcol"><span class="evpl">${lab}</span><button class="evdb ${c._dp === dk2 ? "on" : ""}" data-act="dpopen" data-k="${dk2}" aria-expanded="${c._dp === dk2}">${CALI}<span class="num">${evDL(c[dk2] || c.due)}</span></button>${c.allday ? "" : `<button class="evdb ${c._tw && TK(c) === tk ? "on" : ""}" data-act="tmset" data-tk="${tk}" aria-expanded="${!!(c._tw && TK(c) === tk)}">${CLOCK}<span class="tmval num" data-tk="${tk}">${tmLabel(c[tk] || "09:00")}</span></button>`}</div>`;
const evWhen = c => `<div class="field evwhen1"><div class="evtw">${evCol(c, "시작", "due", "time")}<span class="evdash">–</span>${evCol(c, "종료", "edate", "etime")}</div>
  ${c._dp ? miniCal(c, c._dp) : ""}${c._tw && TK(c) === "remind" ? remWheel(c, true) : c._tw && !c.allday ? timeWheel(c, TK(c), true) : ""}
  <div class="evopt">${remChip(c)}<button class="chip" data-act="ev-allday" aria-pressed="${!!c.allday}">종일</button><button class="chip" data-act="ev-more" aria-pressed="${!!c._evx}" aria-expanded="${!!c._evx}">장소·메모</button></div></div>`;
const evSwitch = c => c.evOK ? `<div class="chips evtype" role="group" aria-label="종류">${[["ms","미션"],["ev","일정"]].map(([v,l]) => `<button class="chip" data-act="ev-type" data-v="${v}" aria-pressed="${(v === "ev") === !!c.ev}">${l}</button>`).join("")}</div>` : "";
const keepEvFields = c => { const p = $("#ev-place"), n = $("#ev-note"); if (p) c.place = p.value; if (n) c.note = n.value; };
/* 알림 '몇 분 전'(2026-12-24 A안): 할 시간이 있으면 5분 단위 바퀴(정시~2시간 전)로 고르고 rb(분)로 저장한다.
   시간이 없는 미션·종일 일정은 예전처럼 알림 시각을 직접 고른다(remind "HH:MM") */
const RB_N = 25, rbLab = m => m === 0 ? "정시" : m < 60 ? `${m}분 전` : m % 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분 전` : `${m / 60}시간 전`;
const rbMode = c => (!!c.time || !!c._daily) && !(c.ev && c.allday); /* 일일 퀘스트는 시간이 필수라 처음부터 몇 분 전 */
const rbOf = c => rbMode(c) && c.rbi != null ? Math.max(0, Math.min(RB_N - 1, +c.rbi)) * 5 : null;
/* 저장된 항목 → 바퀴 칸 번호. 예전 알림 시각만 있으면 할 시간과의 차이를 5분 단위로 맞춘다 */
const rbInit = x => { if (Number.isInteger(x.rb)) return Math.max(0, Math.min(RB_N - 1, Math.round(x.rb / 5)));
  if (!x.remind || !x.time) return null; const d = hmm(x.time) - hmm(x.remind); return d >= 0 && d <= (RB_N - 1) * 5 ? Math.round(d / 5) : null; };
const leadWheel = (c, ok) => `<div class="tw rbw"><div class="twwrap"><div class="twband"></div><div class="twc" data-dw="rbi" data-lo="0" data-sel="${c.rbi ?? 2}" role="listbox" aria-label="알림">${"<i></i><i></i>"}${Array.from({length:RB_N}, (_, i) => `<span>${rbLab(i * 5)}</span>`).join("")}<i></i><i></i></div></div>${ok ? `<button class="tw-ok" data-act="tmdone">완료</button>` : ""}</div>`;
const remWheel = (c, ok) => rbMode(c) ? leadWheel(c, ok) : timeWheel(c, "remind", ok);
/* 알림 칩(2026-12-21): 누르면 시간 바퀴로 알림 시각을 직접 정한다. 정하면 옆의 x로 지운다 */
const BELL_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>`;
const remChip = c => { const lead = rbMode(c), on = lead ? c.rbi != null : !!c.remind, b = `<button class="chip pchip rmchip${c._tw && TK(c) === "remind" ? " on" : ""}" data-act="tmset" data-tk="remind" aria-pressed="${on}">${BELL_SVG} <span>${on ? `<i class="rmw">알림 </i><span class="tmval num" data-tk="remind">${lead ? rbLab(rbOf(c)) : tmLabel(c.remind)}</span>` : "알림"}</span></button>`;
  return on ? `<span class="hdwrap">${b}<button class="hdx" data-act="remclear" aria-label="알림 지우기" title="알림 지우기">${I.close}</button></span>` : b; };
function planField(c, daily){
  c._daily = !!daily; const after = afterLabel(c);
  const chip = (act, v, icon, label, val, on = !!val) => `<button class="chip pchip" data-act="${act}"${v ? ` data-v="${v}"` : ""} aria-pressed="${on}">${icon} <span>${val ? esc(val) : label}</span></button>`;
  const chips = [daily ? rptChip(c) : "", daily ? chip("tmset", "", "🕒", "시간", c.time ? (c.onDate ? `매일 ${tmLabel(c.time)}` : tmLabel(c.time)) : "", !!c.time && !(c.onDate && c.dayT)) : "", chip("ppopen", "place", "📍", "장소", c.place || ""), daily ? chip("ppopen", "after", "↪", "앞 행동", after) : "", remChip(c)].join("");
  const sent = planSentence(planName(c), (c.onDate && c.dayT) || c.time, c.place || "", after).trim(); /* 그날만 바꾼 시간이 있으면 미리보기도 그 시간 */
  return `<div class="field plan"><span class="lab plh">실행 계획 ${reqMark}</span>
    ${daily ? `<div class="chips pchips">${chips}${c.type === "hedit" && c.onDate ? (() => { const dl = c.onDate === today() ? "오늘" : `${+c.onDate.slice(5, 7)}/${+c.onDate.slice(8)}`; /* PC: 그날만 바꾼 시간도 이 자리에 그대로 둔다 */
      return c.dayT ? `<span class="hdwrap"><button class="chip pchip ${c._tw && TK(c) === "dayT" ? "on" : ""}" data-act="tmset" data-tk="dayT" aria-pressed="true">🕒 <span>${dl} <span class="tmval num" data-tk="dayT">${tmLabel(c.dayT)}</span></span></button><button class="hdx" data-act="hrevert" aria-label="${dl} 시간 취소" title="${dl} 시간 취소">${I.close}</button></span>`
        : `<button class="chip pchip" data-act="hday">🕒 <span>${dl}만 시간 변경</span></button>`; })() : ""}</div>` : `<div class="planlead">${dueField(c, chips, true)}</div>`}
    ${daily && c._tw && TK(c) !== "dayT" ? (TK(c) === "remind" ? ppWrap(rbMode(c) ? "알림" : "알림 시간", "tmdone", remWheel(c, true)) : ppWrap(c.onDate ? "매일 시간" : "시간 선택", "tmdone", timeWheel(c, "time"))) : ""}${c._pp ? planPop(c) : ""}
    ${fe(c, "time")}<p class="planprev" id="plprev"${sent ? "" : " hidden"}>${esc(sent)}</p></div>`;
}
function readPlan(c, daily){
  const place = (c.place || "").trim(), rb = rbOf(c), remind = rb != null ? addMin(c.time, -rb) : /^\d{2}:\d{2}$/.test(c.remind || "") ? c.remind : null; /* 몇 분 전(rb)이 있으면 그것을 따르고, remind는 참고용 시각 */
  if (!daily) return {place, remind, rb};
  const afterId = c.afterId && S.mine[c.afterId] && !chainsTo(c.afterId, c.id || "_") ? c.afterId : null;
  return {place, after:afterId ? "" : (c.after || "").trim(), afterId, remind, rb};
}
function planPrev(){ const c = S.compose, el = $("#plprev"); if (!c || !el) return; const v = id => (($("#"+id) || {}).value || "").trim();
  const t = planSentence(v("ta-name") || v("te-name") || v("he-name") || v("ad-name"), (c.onDate && c.dayT) || c.time, c.place || "", afterLabel(c)).trim(); el.textContent = t; el.hidden = !t; }
/* 연결된 일일은 앞 행동 바로 뒤에 오도록 정렬 */
function chainSort(qs){ const ids = new Set(qs.map(q => q.id)), out = [], seen = new Set();
  const kids = id => qs.filter(q => q.afterId === id && !seen.has(q.id));
  const walk = q => { if (seen.has(q.id)) return; seen.add(q.id); out.push(q); kids(q.id).forEach(walk); };
  qs.filter(q => !q.afterId || !ids.has(q.afterId)).forEach(walk); qs.forEach(walk); return out; }
function preserveSheetDrafts() {
  if (LP && LP.sheet && $("#nfed")){ bkSync(); S.drafts[S.compose && S.compose.type === "diary" ? "pl-text" : "nf-body"] = bkPlain(LP.blocks); }
  document.querySelectorAll('.sheet input[id], .sheet textarea[id]').forEach(el => { if(!['checkbox','radio','file'].includes(el.type)) S.drafts[el.id]=el.value; });
}
let sheetDrawn = null; const sheetTops = new WeakMap();
function sheetWrap(title, desc, body, right = ""){ const creation=false,sub=title.startsWith('스테이지');/* 같은 팝업을 다시 그릴 때(삭제 버튼 두 번 누르기, 확인창에서 돌아오기 등)는 스크롤 위치를 유지한다 */ const oldSh = $("#overlay .sheet"); if (oldSh && sheetDrawn && typeof sheetDrawn === "object") sheetTops.set(sheetDrawn, oldSh.scrollTop); const keepTop = S.compose && typeof S.compose === "object" ? sheetTops.get(S.compose) || 0 : 0; /* 같은 팝업을 다시 그릴 때(무언가 고를 때마다)는 열리는 애니메이션을 다시 하지 않는다 → 깜빡임 없음 */ const still = !!(oldSh && S.compose && sheetDrawn === S.compose); sheetDrawn = S.compose; const pg = !!(S.compose && (S.compose.type === "note" || S.compose.type === "diary" || S.compose.type === "tpled")); /* 자료·저널 추가·수정은 팝업 대신 화면 전체를 쓰는 페이지로 연다 */ $("#overlay").innerHTML = `<div class="scrim${still ? " still" : ""}${pg ? " pagemode" : ""}${S.compose && S.compose.type === "levelup" ? " lvscrim" : ""}" data-act="sheet-bg"><div class="sheet${pg ? " page" : ""}" role="dialog" aria-modal="true"${title ? ` aria-labelledby="sh-title"` : ""}>${pg ? `<h2 class="pgh"><button data-act="sheet-close" aria-label="뒤로">${I.back}</button><span id="sh-title">${title}</span>${right}</h2>` : `<h2><span id="sh-title">${title}</span><button data-act="sheet-close" aria-label="닫기">${I.close}</button></h2>`}${desc ? `<p class="desc">${desc}</p>` : ""}${creation?`<p class="hint">최초 생성 ${sub?'10 XP · 5 코인 / 주 2회':'20 XP · 10 코인 / 주 1회'} · 같은 목표 삭제·재생성은 추가 지급되지 않아요.</p>`:''}${body}${sheetQPop(S.compose)}</div></div>`; initTW(); sheetA11y();  if (keepTop){ const ns = $("#overlay .sheet"); if (ns) ns.scrollTop = keepTop; } }
/* 뒤로가기로 팝업 닫기: 팝업이 열리면 기록을 하나 쌓고, 뒤로가기(popstate)가 오면 팝업만 닫는다 */
let sheetHist = false, popSkip = false;
const HS = typeof history !== "undefined" && history && history.pushState ? history : null;
function syncSheetHist(){
  if (!HS) return;
  if (S.compose && !sheetHist){ try { HS.pushState({qsheet:1}, ""); sheetHist = true; } catch(e){} }
  else if (!S.compose && sheetHist){ sheetHist = false; setTimeout(() => { if (!S.compose && HS.state && HS.state.qsheet){ popSkip = true; HS.back(); } }, 0); }
}
if (HS) window.addEventListener("popstate", e => {
  if (popSkip){ popSkip = false; return; }
  if (PV_CLOSE){ PV_CLOSE(true); return; } /* 사진 크게 보기: 뒤로가기는 사진만 닫는다 */
  if (S.hl){ hlClose(true); return; } /* 하이라이트 보기: 뒤로가기는 하이라이트만 닫는다 */
  if (S.compose){ sheetHist = false; closeSheet(); return; }
  if (e.state && (e.state.qsheet || e.state.qhl || e.state.qpv)){ HS.back(); return; }
  // 같은 주소 안에서 보던 대상만 바뀐 기록(스테이지 → 메인 퀘스트, 다른 스토리 등)으로 돌아올 때
  const name = PARAMV[location.hash]; if (!name || S.view.name !== name) return; const q = e.state && e.state.qv;
  if (location.hash === "#goal" && S.vstack && S.vstack.length) S.view = S.vstack.pop(); else if (q && q.name === name && JSON.stringify(q) !== JSON.stringify(S.view)) S.view = {...q}; else return;
  try { sessionStorage.setItem("qv" + location.hash, JSON.stringify(S.view)); } catch(err){} schedule(); scrollTo(0,0);
});
/* X-13 시트 공통: 뒤 화면은 inert·스크롤 잠금, 새로 열면 첫 입력(없으면 제목)으로 포커스, 닫으면 연 버튼으로 돌아간다. Tab은 시트 안에서만 돈다 */
let shOpener = null, shFocused = null;
function sheetA11y(){ if (typeof document === "undefined") return; const on = !!S.compose; for (const id of ["app","nav","topbar"]){ const el = document.getElementById(id); if (el && el.toggleAttribute) el.toggleAttribute("inert", on); } if (document.body && document.body.classList) document.body.classList.toggle("sheet-open", on);
  if (!on){ const o = shOpener; shOpener = null; shFocused = null; if (o && o.isConnected && o.focus) setTimeout(() => o.focus(), 0); return; }
  if (shFocused === S.compose) return; if (!shFocused){ const ae = document.activeElement; shOpener = ae && ae !== document.body ? ae : null; } shFocused = S.compose;
  setTimeout(() => { const sh = $("#overlay .sheet"); if (!sh || !sh.querySelector || (document.activeElement && sh.contains && sh.contains(document.activeElement))) return; const f = sh.querySelector("input:not([type=hidden]):not([disabled]),textarea,[contenteditable=true]") || sh.querySelector("#sh-title,h3"); if (f){ if (!/^(INPUT|TEXTAREA)$/.test(f.tagName) && !f.isContentEditable) f.setAttribute("tabindex", "-1"); try { f.focus({preventScroll:true}); } catch(e){} } }, 40); }
document.addEventListener("keydown", e => { if (e.key !== "Tab" || !S.compose) return; const sh = $("#overlay .sheet"); if (!sh || !sh.querySelectorAll) return;
  const fs = [...sh.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),textarea,select,[contenteditable=true],[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null || x === document.activeElement); if (!fs.length) return;
  const first = fs[0], last = fs[fs.length - 1], ae = document.activeElement; if (!sh.contains(ae)){ e.preventDefault(); first.focus(); } else if (e.shiftKey && ae === first){ e.preventDefault(); last.focus(); } else if (!e.shiftKey && ae === last){ e.preventDefault(); first.focus(); } });
/* 실행 계획 칩 줄(2026-12-26): 넘치면 끝을 흐리게 해 '옆으로 더 있다'를 알리고, PC에서는 마우스 휠·끌기로 옆으로 민다 */
const PLAN_ROW = ".plan .pchips, .plan .planlead .chips, .field .dprow.lnrow, #overlay .chips, #overlay .opts"; /* 2026-12-26: 팝업의 모든 칩 줄도 한 줄 + 넘치면 옆으로 넘기기 */ /* 실행 계획 칩 줄 + 연결 줄 */
const PLAN_ARW = d => `<button type="button" class="planarw ${d}" data-act="planarw" data-v="${d}" aria-label="${d === "l" ? "앞 칩 보기" : "뒤 칩 보기"}" tabindex="-1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d === "l" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}"/></svg></button>`;
function planClip(r){ for (const k of r.children) k.style.visibility = ""; } /* 끝에 걸친 칩도 그대로 보여 준다(2026-12-26: 스크롤할 때 칩이 사라지지 않게) */
function planFade(){ document.querySelectorAll(".field .dprow").forEach(r => { if (r.querySelector('[data-act="tqpick"],[data-act="aptog"],[data-act="ppick"]')) r.classList.add("lnrow"); });
  document.querySelectorAll(PLAN_ROW).forEach(r => { planClip(r); const max = r.scrollWidth - r.clientWidth, L = max > 2 && r.scrollLeft > 2, R = max > 2 && r.scrollLeft < max - 2; r.classList.toggle("fl", L); r.classList.toggle("fr", R);
  const box = r.parentElement; if (!box) return; box.classList.add("planbox"); /* 옆에 더 있으면 작은 > (앞에 더 있으면 <) */
  for (const [d, on] of [["l", L], ["r", R]]){ let a = box.querySelector(`:scope > .planarw.${d}`); if (!a){ box.insertAdjacentHTML("beforeend", PLAN_ARW(d)); a = box.querySelector(`:scope > .planarw.${d}`); }
    a.hidden = !on; a.style.top = (r.offsetTop + r.offsetHeight / 2) + "px"; a._row = r; } }); }
document.addEventListener("click", e => { const a = e.target.closest && e.target.closest(".planarw"); if (!a) return; e.preventDefault(); e.stopPropagation(); const r = a._row || a.parentElement.querySelector(PLAN_ROW); if (r) r.scrollBy({left:(a.dataset.v === "l" ? -1 : 1) * Math.max(120, r.clientWidth * .6), behavior:"smooth"}); }, true);
document.addEventListener("scroll", e => { if (e.target && e.target.matches && e.target.matches(PLAN_ROW)) planFade(); }, true);
addEventListener("resize", () => requestAnimationFrame(planFade));
document.addEventListener("wheel", e => { const r = e.target.closest && e.target.closest(PLAN_ROW); if (!r || r.scrollWidth <= r.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); r.scrollLeft += e.deltaY; }, {passive:false});
{ let pd = null; /* 마우스로 끌어서 옆으로 */
  document.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse" || e.button) return; const r = e.target.closest && e.target.closest(PLAN_ROW); if (!r || r.scrollWidth <= r.clientWidth) return; pd = {r, x:e.clientX, l:r.scrollLeft, moved:false}; });
  document.addEventListener("pointermove", e => { if (!pd) return; const dx = e.clientX - pd.x; if (!pd.moved && Math.abs(dx) < 5) return; pd.moved = true; pd.r.scrollLeft = pd.l - dx; pd.r.classList.add("drag"); });
  addEventListener("pointerup", () => { if (!pd) return; const m = pd.moved, r = pd.r; pd = null; r.classList.remove("drag"); if (m) addEventListener("click", ev => { ev.stopPropagation(); ev.preventDefault(); }, {capture:true, once:true}); }); }
/* 팝업 바깥 닫기: 누르기 시작한 곳과 뗀 곳이 둘 다 바깥(바탕 자체)일 때만 */
let BG_DOWN = null, BG_UP = null; document.addEventListener("pointerdown", e => { BG_DOWN = e.target; BG_UP = null; }, true); document.addEventListener("pointerup", e => { BG_UP = e.target; }, true);
const bgTap = (e, bg) => e.target === bg && BG_DOWN === bg && (BG_UP === null || BG_UP === bg);
function renderSheet(){ queueMicrotask(syncSheetHist); requestAnimationFrame(planFade); requestAnimationFrame(() => document.querySelectorAll("textarea[data-grow=\"all\"]").forEach(growFit)); requestAnimationFrame(() => evenLines()); IXC = null; if (LP && LP.sheet && $("#nfed")) bkSync(); if (S.compose && S.compose.type === "note" && S.compose === sheetDrawn) ntAuto(); /* 칩·별점 등을 눌러 다시 그릴 때도 자동 저장 */
  const c = S.compose; if (!c){ $("#overlay").innerHTML = ""; sheetA11y(); return; }
  if (c.type === 'day') return calendarDaySheet(c.date);
  if (c.type === 'journal-detail'){
    const d = S.mine[c.id];
    if (!d || d.kind !== 'diary' || !isOwnPrivateEntry(d,S.me)) return sheetWrap('저널', '', '<p class="empty-row">저널을 찾을 수 없어요.</p>');
    return sheetWrap('저널', '', `<div class="day-activities"><p>${esc(d.date)} · 컨디션 ${esc(d.cond ?? '-')}% · ${esc(d.emo || '')}</p><p class="journal-content">${esc(d.text || '내용이 없어요.')}</p></div><button class="btn big full sec" data-act="dedit" data-id="${d.id}">수정</button>`);
  }
  const quick = `<div class="quick two" role="group" aria-label="기록 종류">${[["post","📝","스토리"],["add","🏁","퀘스트"]].map(([k,e,l]) => `<button data-act="sheet" data-k="${k}" aria-pressed="${c.type===k}"><span>${e}</span>${l}</button>`).join("")}</div>`;
  if (c.type === "add"){ const K = c.kind;
    let more = "";
    {
      if (K === "once") more = `<i class="shnarrow" hidden></i>${difficultySelector(c,'mission')}
        ${planField(c, false)}
        ${withArea(linkPick(c), c)}`;
      else if (K === "sub"){ const gs = goalsOf(S.me).filter(g => g.status !== "done");
        more = gs.length ? `${datePick(c, "end", "마감일")}${statusField(c)}${withArea(parentPick(c), c)}${metricFields(c)}` : `<p class="empty-row" style="padding:4px 0 14px">스테이지는 메인 퀘스트 아래에 만들어요. 먼저 메인 퀘스트를 만들어 주세요.</p>`; }
      else if (K === "daily"){ more = `<i class="shnarrow" hidden></i>${repeatField(c)}
        ${planField(c, true)}
        ${withArea(mainLink(c), c)}
        ${difficultySelector(c,'quest','hlv')}`; }
      else more = `${datePick(c, "end", "마감일", false, true)}${statusField(c)}${areaRow(c)}${metricFields(c)}`;
    }
    const noMain = K === "sub" && !goalsOf(S.me).some(g => g.status !== "done");
    return sheetWrap(({daily:"일일 퀘스트 생성", once:"미션 추가", sub:"스테이지 생성", big:"메인 퀘스트 생성"})[K] || "퀘스트 생성", "", noMain ? more : `
    ${K === "big" || K === "sub" ? coverField(c) : ""}
    <div class="field"><span class="lab" id="lb-name">이름 ${reqMark}</span><input type="text" id="ad-name" maxlength="80" placeholder="무엇을 할까요?" value="${D("ad-name")}" aria-labelledby="lb-name"${ia(c, "name")}>${fe(c, "name")}</div>
    ${more}
    <button class="btn big full" data-act="submit-add" ${S.busy?"disabled":""}>추가</button>`); }
  if (c.type === "hedit"){ const q = S.mine[c.id]; if (!q){ closeSheet(); return; } const st = streakOf(q), dn = !!(q.done||{})[today()];
    return sheetWrap("일일 퀘스트", "", `
    <div class="field"><label class="lab" for="he-name">이름 ${reqMark}</label><input type="text" id="he-name" maxlength="60" value="${D("he-name")}"${ia(c, "name")}>${fe(c, "name")}</div>
    <div class="hstats"><div><b class="num">🔥 ${st.cur}</b><span>연속</span></div><div><b class="num">${st.best}</b><span>최장</span></div><div><b class="num">${st.total}</b><span>총 완료</span></div></div>
    ${repeatField(c)}
    ${planField(c, true)}
    ${hScope(c)}
    ${withArea(mainLink(c), c)}
    ${difficultySelector(c,'quest','hlv')}
    <button class="btn big full" data-act="submit-hedit" ${S.busy?"disabled":""}>저장</button>
    <div class="btnrow">${dn ? `<button class="btn soft" data-act="shareq" data-id="${q.id}">공유</button>` : ""}<button class="btn sec" data-act="htoggle">${q.active === false ? "보관 해제" : "보관"}</button><button class="btn sec" style="color:var(--warn)" data-act="hdel">${S.armed === "hd"+c.id ? "정말 삭제" : "삭제"}</button></div>`); }
  if (c.type === "post") return postSheet(quick);
  if (c.type === "reward"){
    return sheetWrap(c.id ? "보상 수정" : "보상 추가", "", `
    ${photoField(c, true)}
    <div class="field"><label class="lab" for="rw-name">보상 이름 ${reqMark}</label><input type="text" id="rw-name" maxlength="40" placeholder="예: 좋아하는 카페 디저트" value="${D("rw-name")}"${ia(c, "name")}>${fe(c, "name")}</div>
    <div class="field"><span class="lab">종류</span><div class="chips">${RTYPES.map(([k, l, d]) => `<button class="chip" data-act="rtset" data-v="${k}" aria-pressed="${(c.rt || "do") === k}">${l}</button>`).join("")}</div></div>
    <div class="field"><span class="lab">구매</span><div class="chips"><button class="chip rwrepc" data-act="rw-rep" aria-pressed="${c.repeat !== "once"}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2.5l3 3-3 3"/><path d="M4 11v-1.5a4 4 0 0 1 4-4h12"/><path d="M7 21.5l-3-3 3-3"/><path d="M20 13v1.5a4 4 0 0 1-4 4H4"/></svg>반복 구매</button></div></div>
    <div class="field"><label class="lab" for="rw-cost">가격 ${reqMark}</label><div class="numrow"><input type="text" inputmode="numeric" id="rw-cost" placeholder="예: 700" value="${esc(c.cost ?? "")}"${ia(c, "cost")}><span>코인</span></div>${fe(c, "cost")}</div>
    <button class="btn big full" data-act="submit-reward">${c.id ? "저장" : "보상 등록"}</button>
    ${c.id ? `<button class="btn sec full" style="margin-top:10px;color:var(--warn)" data-act="rdel">${S.armed === "rd"+c.id ? "한 번 더 누르면 삭제" : "삭제"}</button>` : ""}`); }
  if (c.type === "stats") return sheetWrap("능력치", "", `<div class="stsheet">${viewStats()}</div>`);
  if (c.type === "profile"){ const p = prof(S.me), fc = c.face === undefined ? p.face : c.face;
    return sheetWrap("프로필 편집", "", `
    ${photoBlock(fc || "")}
    <div class="field"><label class="lab" for="ep-nick">이름 ${reqMark}</label><input type="text" id="ep-nick" maxlength="10" data-cnt="10" value="${esc(S.drafts["ep-nick"] ?? p.nick ?? "")}"${ia(c, "name")}>${fe(c, "name")}<p class="fcnt" id="cnt-ep-nick">${[...String(S.drafts["ep-nick"] ?? p.nick ?? "")].length}/12</p></div>
    ${handleCan() && S.handle ? idField(c, false) : ""}
    <div class="field"><label class="lab" for="ep-bio">소개</label><textarea id="ep-bio" rows="2" maxlength="80" data-cnt="80" aria-describedby="cnt-ep-bio" placeholder="예: 매일 1% 성장하는 직장인">${esc(S.drafts["ep-bio"] ?? p.bio ?? "")}</textarea><p class="fcnt" id="cnt-ep-bio">${[...String(S.drafts["ep-bio"] ?? p.bio ?? "")].length}/80</p></div>
    <button class="btn big full" data-act="submit-profile" ${c.making ? 'disabled' : ''}>저장하기</button>`); }
  if (c.type === "handle") return sheetWrap("ID 정하기", "다른 사람이 나를 찾을 때, 로그인할 때 쓸 수 있어요.", `${idField(c, true)}
    <button class="btn big full" data-act="submit-handle"${S.busy ? " disabled" : ""}>정하기</button>`), (x => x && x.remove())($("#overlay [data-act=\"sheet-close\"]")); /* 꼭 정해야 해서 닫기 없음 */
  if (c.type === "reply") return replySheet();
  if (c.type === "tedit"){ const m = S.mine[c.id]; if (!m){ closeSheet(); return; }
    return sheetWrap("미션", "", `
    <div class="field"><label class="lab" for="te-name">이름 ${reqMark}</label><input type="text" id="te-name" maxlength="80" value="${D("te-name")}"${ia(c, "name")}>${fe(c, "name")}</div>
    <div class="field"><label class="lab" for="te-note">메모</label><textarea id="te-note" rows="5" maxlength="2000" placeholder="자유롭게 적어 두세요">${D("te-note")}</textarea></div>
    ${difficultySelector(c,'mission')}
    ${planField(c, false)}
    ${withArea(linkPick(c), c)}
    ${m.done && m.projectId && S.projects[m.projectId] ? `<button class="btn soft full" style="margin-bottom:10px" data-act="sharem" data-id="${m.id}">커뮤니티에 공유하기</button>` : ""}
    <button class="btn big full" data-act="submit-tedit" ${S.busy?"disabled":""}>저장</button>
    <button class="btn full sec" style="margin-top:10px;color:var(--warn)" data-act="tdel">${S.armed === "td"+c.id ? "한 번 더 누르면 삭제" : "삭제"}</button>`); }
  if (c.type === "diary"){ const P = S.planner, dt = P.date || today(), d = S.mine["d-"+dt];
    return sheetWrap(d && !c.fromNote ? `<span class="ntkind journal">${nic("journal")}저널</span>` : `<button class="ntkind journal" data-act="nt-kpick" aria-expanded="${!!c.kpick}">${nic("journal")}저널<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`, "", (c.kpick && (!d || c.fromNote) ? `<div class="ntkpick" role="group" aria-label="종류">${noteDrawers(S).filter(K => !K.hidden).map(K => `<button class="ntkp" data-act="dj-kind" data-v="${K.k}" aria-pressed="false">${nic(K.ic)}<b>${esc(K.l)}</b></button>`).join("")}<button class="ntkp" data-act="dj-kind" data-v="journal" aria-pressed="true">${nic("journal")}<b>저널</b></button></div>` : "") + diaryPage(d, P), `<span class="ntmw"><button class="ntmenubtn" data-act="nt-emenu" aria-label="메뉴" aria-expanded="${!!c.menu}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg></button>${c.menu ? delDrop(d ? "ldel" : "", d ? "d-" + d.date : "", d ? "ldd-" + d.date : "", edFsRow()) : ""}</span>`); }
  if (c.type === "pmenu"){ const p = S.feed[c.pid]; if (!p){ closeSheet(); return; } const mine = p.author === S.me, a = p.author, f = isFollowing(S.me, a);
    /* 스토리 ⋯ 메뉴(2026-12-26): 팝업 대신 버튼 아래로 펼쳐지는 메뉴. 아래 공간이 모자라면 위로 */
    const IC = {editpost:"M4 20h4L19 9l-4-4L4 16v4z", only:"M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM5 20a7 7 0 0 1 14 0", reply:"M21 12a8 8 0 0 1-12 7l-5 1 1-4A8 8 0 1 1 21 12z", likes:"M12 20s-7-4.5-7-10a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 5.5-7 10-7 10z", del:"M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", follow:"M12 5v14M5 12h14", hide:"M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM4 4l16 16", block:"M5 5l14 14M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", report:"M5 21V4h12l-2 4 2 4H5"};
    const item = (act, ic, label, warn) => `<button class="${warn ? "warn" : ""}" data-act="${act}" data-p="${p.id}" data-u="${esc(a)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[ic]}"/></svg>${label}</button>`;
    const list = mine
      ? item("editpost", "editpost", "수정") + item("ptoggle-only", "only", p.onlyMe ? "공개로 바꾸기" : "비공개로 바꾸기") + item("ptoggle-reply", "reply", p.noReply ? "답글 기능 켜기" : "답글 기능 끄기") + item("ptoggle-likes", "likes", p.hideLikes ? "좋아요 수 보이기" : "좋아요 수 숨기기") + `<hr>` + item("delpost", "del", S.armed === "dp"+p.id ? "한 번 더 누르면 삭제돼요" : "삭제", true)
      : item("follow", "follow", f ? "팔로우 취소" : "팔로우") + item("phide", "hide", "이 스토리 숨기기") + `<hr>` + item("block", "block", S.armed === "bl"+a ? "한 번 더 누르면 차단돼요" : "차단", true) + (TRIAL ? "" : item("preport", "report", "신고", true));
    const r = c.rect || {top:80, bottom:80, right:innerWidth - 16}, below = innerHeight - r.bottom > (mine ? 300 : 240);
    const pos = `right:${Math.max(8, Math.round(innerWidth - r.right))}px;${below ? `top:${Math.round(r.bottom + 4)}px` : `bottom:${Math.round(innerHeight - r.top + 4)}px`}`;
    $("#overlay").innerHTML = `<div class="ddscrim" data-act="sheet-close"><div class="ddmenu" data-act="dpstay" role="menu" aria-label="${mine ? "내 스토리" : esc(nameOf(a)) + "님의 스토리"} 메뉴" style="${pos}">${list}</div></div>`; return; }
  if (c.type === "doll" && c.step === "gender"){
    // 새 캐릭터: 꾸미기 전에 성별부터 고른다(한 번 고르면 다음부터는 바로 꾸미기. 얼굴형 탭에서 바꿀 수 있다)
    const card = v => `<button class="dgen" data-act="doll-gender" data-v="${v}"><span class="dgen-fig">${dollFig(cleanDoll({gender:v}), 150)}</span><b>${PART_NAMES.gender[v]}</b></button>`;
    return sheetWrap("캐릭터 꾸미기", "", `<p class="dgen-q">먼저 성별을 골라 주세요</p><div class="dgens">${PART_NAMES.gender.map((_, v) => card(v)).join("")}</div>`); }
  if (c.type === "doll"){ const cfg = c.cfg, T = DOLL_TABS.some(t => t[0] === c.tab) ? c.tab : DOLL_TABS.find(t => t[0] === "face") ? "face" : DOLL_TABS[0][0];
    const opt = (k, v, crop = true) => `<button class="dopt${cfg[k] === v ? " on" : ""}" data-act="doll-set" data-k="${k}" data-v="${v}" aria-pressed="${cfg[k] === v}"><img src="${dollSrc({...cfg, [k]:v}, {crop})}" alt=""><small>${partName(cfg, k, v)}</small></button>`;
    const pick = k => `<div class="dsw">${PART_NAMES[k].map((n, v) => `<button class="dpick${cfg[k] === v ? " on" : ""}" data-act="doll-set" data-k="${k}" data-v="${v}" aria-pressed="${cfg[k] === v}">${n}</button>`).join("")}</div>`;
    // 색 고르기: '원래 색'은 보이지 않는다(새 캐릭터). lock = {lockFrom, lv}: 그 번호부터는 그 레벨이 되어야 고를 수 있다
    const myL = statsOf(S.me).L || 1;
    const sw = (k, list, lab, lock) => `<div class="dsw">${list.map((col, v) => { if (DOLL2 && !col && PART_NAMES[k][v] === "원래") return "";
      const locked = lock && v >= lock.lockFrom && myL < lock.lv, tip = locked ? `Lv ${lock.lv}부터 쓸 수 있어요` : "";
      return `<button class="dswc${col ? "" : " orig"}${cfg[k] === v ? " on" : ""}${locked ? " lock" : ""}" data-act="${locked ? "doll-lock" : "doll-set"}" data-k="${k}" data-v="${v}"${col ? ` style="background:${col}"` : ""}${locked ? ` data-tip="${tip}" aria-disabled="true"` : ""} aria-label="${lab} ${col ? v + 1 : PART_NAMES[k][v]}${locked ? ` (${tip})` : ""}" aria-pressed="${cfg[k] === v}">${locked ? LOCK : col ? "" : PART_NAMES[k][v] === "원래" ? "원래" : "같게"}</button>`; }).join("")}</div>`;
    const grp = (lab, inner) => `<p class="dlab">${lab}</p>${inner}`;
    const many = (k, crop = true) => `<div class="dopts">${Array.from({length:PART_N[k]}, (_, v) => opt(k, v, crop)).join("")}</div>`;
    const body = DOLL_TABS.find(t => t[0] === T)[2].map(([lab, kind, k, list, crop]) => grp(lab, kind === "sw" ? sw(k, list, lab, crop) : kind === "pick" ? pick(k) : many(k, crop !== false))).join("");
    // 넓은 화면: 왼쪽 큰 캐릭터, 오른쪽 고르기(시안 B). 좁은 화면은 위아래로 쌓인다
    return sheetWrap("캐릭터 꾸미기", "", `<div class="dwrap"><div class="dollpv">${dollFig(cfg, 168)}</div><div class="dright">
      <div class="seg dtabs" role="group" aria-label="꾸밀 부분">${DOLL_TABS.map(([k, l]) => `<button data-act="doll-tab" data-v="${k}" aria-pressed="${T === k}">${l}</button>`).join("")}</div>
      <div class="dbody">${body}</div>
      <div class="btnrow"><button class="btn sec" data-act="doll-rand">무작위</button><button class="btn" data-act="doll-save" ${S.busy ? "disabled" : ""}>저장</button></div></div></div>`); }
  if (c.type === "rmenu"){ const r = S.replies[c.rid]; if (!r){ closeSheet(); return; } const a = r.author;
    if (a === S.me) return sheetWrap("내 답글", "", `<div class="sheetlist mlist"><button class="row mitem" data-act="reditreply" data-c="${esc(r.id)}"><span class="t"><b>수정</b></span></button><button class="row mitem warn" data-act="rdelreply" data-c="${esc(r.id)}"><span class="t"><b>${S.armed === "rx"+r.id ? "한 번 더 누르면 삭제돼요" : "삭제"}</b></span></button></div>`);
    return sheetWrap(esc(nameOf(a)) + "님의 답글", "", `<div class="sheetlist mlist"><button class="row mitem warn" data-act="rreport" data-c="${esc(r.id)}"><span class="t"><b>신고</b></span></button>
      <button class="row mitem warn" data-act="block" data-u="${esc(a)}"><span class="t"><b>${S.armed === "bl"+a ? "한 번 더 누르면 차단돼요" : "차단"}</b></span></button></div>`); }
  if (c.type === "replyedit"){ const r = S.replies[c.rid]; if (!r){ closeSheet(); return; }
    return sheetWrap("답글 수정", "", `<textarea id="re-text" rows="4" maxlength="500" placeholder="답글">${esc(S.drafts["re-text"] ?? r.text)}</textarea>
    <button class="btn big full" style="margin-top:12px" data-act="submit-replyedit" ${S.busy?"disabled":""}>저장하기</button>`); }
  if (c.type === "navedit"){ if (c.pc == null) c.pc = navPC(); const pc = !!c.pc, order = navOrder(pc), hd = navHidden(pc), up = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>`, dn = up.replace("M6 15l6-6 6 6", "M6 9l6 6 6-6");
    let shown = 0;
    const row = (h, i) => { const [l, svg] = NAV[h], off = hd.has(h), sec = !off && !pc ? (shown === 0 ? `<p class="navedit-sec">하단 메뉴</p>` : shown === NAV_BAR ? `<p class="navedit-sec">메뉴 버튼에만</p>` : "") : ""; if (!off) shown++;
      return `${sec}<div class="row navedit-row${off ? " off" : ""}"><span class="nvic">${svg}</span><span class="t"><b>${l}</b></span>${sw("nav-hide", !off, `data-v="${h}" aria-label="${l} 보이기"${h === "#dash" ? " disabled" : ""}`)}<button class="iconbtn" data-act="nav-mv" data-v="${h}" data-d="-1" aria-label="${l} 위로" ${i ? "" : "disabled"}>${up}</button><button class="iconbtn" data-act="nav-mv" data-v="${h}" data-d="1" aria-label="${l} 아래로" ${i < order.length - 1 ? "" : "disabled"}>${dn}</button></div>`; };
    const tabs = `<div class="seg navtab" role="group" aria-label="기기">${[[1,"PC"],[0,"모바일"]].map(([k,l]) => `<button data-act="nav-tab" data-v="${k}" aria-pressed="${+pc === k}">${l}</button>`).join("")}</div>`;
    return sheetWrap("메뉴 편집", "", `${tabs}<p class="navedit-hint">화살표로 순서를 바꾸고, 스위치를 끄면 메뉴에서 숨겨요.</p>
      <div class="navedit">${order.map(row).join("")}</div>
      <div class="btnrow"><button class="btn sec big" data-act="nav-reset">기본 순서로</button><button class="btn big" data-act="sheet-close">완료</button></div>`); }
  if (c.type === "bknudge") return sheetWrap("기록을 백업해 두세요", "", `<div class="bknudge"><p>체험판 기록은 이 기기의 이 브라우저에만 저장돼요. 브라우저의 방문 기록을 지우거나 다른 기기에서 열면 지금까지의 기록을 볼 수 없어요.</p><p>백업 파일을 저장해 두면 설정 › 데이터에서 언제든 다시 불러올 수 있어요.</p></div>
    <div class="btnrow"><button class="btn sec big" data-act="sheet-close">나중에</button><button class="btn big" data-act="bkexp">지금 백업하기</button></div>`);
  if (c.type === "welcome") return sheetWrap(`${esc(nameOf(S.me))}님, 퀘스트에 오신 걸 환영합니다!`, "", `<div class="welc"><p class="welc-lead">퀘스트는 목표와 습관을 퀘스트처럼 하나씩 깨 나가는 앱이에요.</p>
    <ol class="welc-steps">
      <li><b>메인 퀘스트</b><span>달성하고 싶은 큰 목표예요.<br>예) 토익 850점 받기</span></li>
      <li><b>스테이지</b><span>큰 목표를 나눈 중간 단계예요.<br>예) 파트5 문법 정복</span></li>
      <li><b>미션</b><span>목표 달성을 위한 할 일이에요.<br>예) 모의고사 1회 풀기</span></li>
      <li><b>일일 퀘스트</b><span>주기적으로 반복하는 습관이에요.<br>예) 물 2리터 마시기</span></li>
    </ol>
    <div class="lvup-btns"><button class="btn primary" data-act="sheet-close">확인</button></div></div>`);
  if (c.type === "wraplist"){ const L = wrapList(), item = (p, cur) => `<button class="row" data-act="wrap-open" data-v="${p}"><span class="t"><b>${p.length === 4 ? `${p}년 결산` : `${p.slice(0, 4)}년 ${+p.slice(5, 7)}월 결산`}</b>${cur ? "<small>진행 중</small>" : ""}</span>${I.chev}</button>`;
    return sheetWrap("결산 보기", "", `<div class="wrlist2"><h3>연말 결산</h3>${L.ys.map(y => item(y, y === L.now.slice(0, 4))).join("")}<h3>월말 결산</h3>${L.ms.map(m => item(m, m === L.now)).join("")}</div>`); }
  if (c.type === "wrap") return sheetWrap(`${wrapName(c.p)} 결산`, "", wrapSheet(c));
  if (c.type === "levelup") return sheetWrap(`Lv ${c.L} 달성!`, "", `<div class="lvup stsheet">${viewStats(c.gains)}</div>`); /* 능력치 팝업과 같은 모양·폭(2026-12-26) */
  if (c.type === "areainfo"){ const A = AREAS.find(a => a[0] === c.k); if (!A){ closeSheet(); return; } const [k, n, , l] = A;
    const gs = Object.values(S.projects).filter(p => !isCx(p) && !p.parentId && p.owner === S.me && p.status !== "done" && areasOf(p).includes(k)), /* 스테이지는 빼고 메인 퀘스트·일일 퀘스트만(2026-12-23) */ qs = mineOf("quest").filter(q => q.active !== false && areasOf(q).includes(k));
    const rows0 = [...gs.map(p => `<button class="row" data-act="project" data-p="${p.id}"><span class="ic sq ok">${p.parentId ? "🔗" : "🎯"}</span><span class="t"><b>${esc(p.title)}</b><small>${p.parentId ? "스테이지" : "메인 퀘스트"}</small></span>${I.chev}</button>`), ...qs.map(q => `<button class="row" data-act="hedit" data-id="${q.id}"><span class="ic sq"><svg class="rpic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2.5l3 3-3 3"/><path d="M4 11v-1.5a4 4 0 0 1 4-4h12"/><path d="M7 21.5l-3-3 3-3"/><path d="M20 13v1.5a4 4 0 0 1-4 4H4"/></svg></span><span class="t"><b>${esc(q.name)}</b><small>일일 퀘스트</small></span>${I.chev}</button>`)]; const rows = (c.all ? rows0 : rows0.slice(0, 3)).join("") + (!c.all && rows0.length > 3 ? `<button class="morebtn" data-act="ai-more">더 보기 <span class="num">${rows0.length - 3}</span></button>` : "");
    return sheetWrap(`${c.back ? `<button class="shback" data-act="ai-back" aria-label="능력치로 돌아가기">${I.back}</button>` : ""}${n} · ${l}`, "", `<div class="aihead"><span class="aiic">${aIcon(k)}</span><p class="aidesc"><b>${AREA_DESC[k][0]}</b><small>${AREA_DESC[k][1]}</small></p></div>
      <p class="sect3 aisect">${l} 영역 퀘스트</p><section class="card tight">${rows || `<p class="empty-row">퀘스트를 만들 때 ${l} 영역을 고르면 여기에 모이고, 완료할 때마다 이 능력치가 올라요.</p>`}</section>`); }
  if (c.type === "note") return noteSheet(c);
  if (c.type === "tpled") return tplEdSheet(c);
  if (c.type === "bdsort") return bdSortSheet(c);
  if (c.type === "fview") return sheetWrap(esc(c.name || "이미지"), "", `<div class="fview"><img data-fid="${c.id}" alt="${esc(c.name || "")}"></div>${c.back ? `<button class="btn sec big full" data-act="fv-back">돌아가기</button>` : ""}`);
  if (c.type === "ntsend") return ntSendSheet(c);
  if (c.type === "drawers") return drawerSheet(c);
  if (c.type === "taskadd" && c.ev) return sheetWrap(c.eid ? "일정" : "일정 추가", "", `
    ${evSwitch(c)}
    <div class="field"><label class="lab" for="ta-name">일정 이름 ${reqMark}</label><input type="text" id="ta-name" maxlength="80" placeholder="어떤 일정인가요?" value="${D("ta-name")}"${ia(c, "name")}>${fe(c, "name")}</div>
    ${evWhen(c)}
    ${c._evx ? `<div class="field"><input type="text" id="ev-place" maxlength="60" placeholder="장소" value="${esc(S.drafts["ev-place"] ?? c.place ?? "")}" aria-label="장소"></div><div class="field"><textarea id="ev-note" rows="2" maxlength="300" placeholder="메모" aria-label="메모">${esc(S.drafts["ev-note"] ?? c.note ?? "")}</textarea></div>` : ""}
    <button class="btn big full" data-act="submit-taskadd" ${S.busy?"disabled":""}>일정 저장</button>
    ${c.eid ? `<button class="btn sec full evdelb" data-act="evdel">일정 삭제</button>` : ""}`);
  if (c.type === "taskadd") return sheetWrap(c.eid ? "미션으로 바꾸기" : "미션 추가", "", `
    ${evSwitch(c)}
    <div class="field"><label class="lab" for="ta-name">이름 ${reqMark}</label><input type="text" id="ta-name" maxlength="80" placeholder="무엇을 할까요?" value="${D("ta-name")}"${ia(c, "name")}>${fe(c, "name")}</div>
    ${planField(c, false)}
    ${withArea(linkPick(c), c)}
    ${difficultySelector(c,'mission')}
    <button class="btn big full" data-act="submit-taskadd" ${S.busy?"disabled":""}>추가</button>`);
  if (c.type === "flist"){ const fol = c.kind === "followers", ids0 = Object.values(S.follows).filter(f => fol ? f.to === c.uid : f.from === c.uid).sort((a,b) => (b.at||0) - (a.at||0)).map(f => fol ? f.from : f.to).filter(x => x !== c.uid);
    /* Q-M22: 팔로우를 취소해도 창이 열려 있는 동안 행은 그대로 두고 버튼만 [팔로우]로 */
    const ids = c.keepIds = [...new Set([...(c.keepIds || []), ...ids0])].filter(x => ids0.includes(x) || (c.uid === S.me && !fol));
    return sheetWrap(fol ? `팔로워 ${ids0.length}` : `팔로잉 ${ids0.length}`, "", ids.length ? `<div class="fl-list">${ids.map(u => { const p = prof(u), me0 = u === S.me, f = isFollowing(S.me, u);
      return `<div class="fl-row">${av(u, 44)}<button class="t" data-act="profile" data-u="${esc(u)}"><b>${esc(nameOf(u))}${me0 ? " (나)" : ""} <span class="pillLv num">Lv${statsOf(u).L}</span></b>${p.bio ? `<small>${esc(p.bio)}</small>` : ""}</button>${!me0 && hasProfile() && S.canWrite ? `<button class="btn ${f || pendingTo(u) ? "sec" : "soft"} sm" data-act="follow" data-u="${esc(u)}">${folLabel(u)}</button>` : ""}</div>`; }).join("")}</div>` : `<p class="empty-row">${fol ? "아직 팔로워가 없어요." : "아직 팔로잉하는 사람이 없어요."}</p>`); }
  if (c.type === "confirm"){ const par = S.parentSheet; /* 작성 화면에서 묻는 확인 창은 그 화면 위에 바로 띄운다 */
    if (par && (par.type === "note" || par.type === "diary")){ const box = `<div class="cfbox"><h3>${c.t}</h3>${c.d ? `<p>${c.d}</p>` : ""}${c.chk ? `<button class="cfchk" data-act="cfchk" aria-pressed="${c.chk.on}"><i aria-hidden="true"></i>${c.chk.label}</button>` : ""}<div class="btnrow">${c.alert ? `<button class="btn big full" data-act="cfno">확인</button>` : `<button class="btn sec big" data-act="cfno">${c.no || "취소"}</button>${c.alt ? `<button class="btn sec big" data-act="cfalt">${c.alt}</button>` : ""}<button class="btn big ${c.safe ? "" : "cfdel"}" data-act="cfok">${c.ok}</button>`}</div></div>`; S.compose = par; renderSheet(); S.compose = c; const pop = `<div class="ntqpop cfpop" data-act="cfno"><div class="ntqpop-in" data-act="dpstay" role="alertdialog">${box}</div></div>`, sh = $("#overlay .sheet") || $("#overlay"); if (sh){ if (sh.insertAdjacentHTML) sh.insertAdjacentHTML("beforeend", pop); else sh.innerHTML += pop; } return; } }
  if (c.type === "confirm") return sheetWrap("", "", `<div class="cfbox${!c.d && !c.chk ? " sm" : ""}"><h3>${c.t}</h3>${c.d ? `<p>${c.d}</p>` : ""}${c.chk ? `<button class="cfchk" data-act="cfchk" aria-pressed="${c.chk.on}"><i aria-hidden="true"></i>${c.chk.label}</button>` : ""}<div class="btnrow">${c.alert ? `<button class="btn big full" data-act="cfno">확인</button>` : `<button class="btn sec big" data-act="cfno">${c.no || "취소"}</button>${c.alt ? `<button class="btn sec big" data-act="cfalt">${c.alt}</button>` : ""}<button class="btn big ${c.safe ? "" : "cfdel"}" data-act="cfok">${c.ok}</button>`}</div></div>`);
  /* Q-M25 저장 전 확인 · 기록 전체 삭제 확인('삭제'를 직접 적어야 버튼이 켜진다) */
  /* Q-M30 도움말 */
  if (c.type === "help") return sheetWrap("도움말", "", `<div class="helplist legal">
    <div class="helpitem"><b>이렇게 이어져 있어요</b><ul><li><b>메인 퀘스트</b> 마감일이 있는 큰 목표</li><li><b>스테이지</b> 메인 퀘스트를 나눈 중간 목표</li><li><b>미션</b> 메인 퀘스트를 이루기 위해 하는 일</li><li><b>일일 퀘스트</b> 정한 주기마다 반복하는 일</li></ul></div>
    <div class="helpitem"><b>습관은 어디서 관리하나요?</b><p><span class="ln">일일 퀘스트에서 관리해요.</span><span class="ln">반복하는 요일과 시간을 정할 수 있어요.</span></p></div>
    <div class="helpitem"><b>XP와 코인은 어떻게 받나요?</b><p><span class="ln">퀘스트·스테이지·미션을 끝낼 때마다 받아요.</span><span class="ln">아이디어를 실행하거나 학습을 완료할 때마다 받아요.</span><span class="ln">완료를 취소하면 받은 만큼 빠져요.</span></p></div>
    <div class="helpitem"><b>코인은 어디에 쓰나요?</b><p><span class="ln">상점에서 내가 정한 보상을 살 때 써요.</span><span class="ln">코인은 앱 안의 기록용 점수라 현금 가치가 없어요.</span></p></div>
    <div class="helpitem"><b>메인 퀘스트 '달성'이 안 눌려요</b><p><span class="ln">남은 스테이지나 미션이 있으면 달성할 수 없어요.</span><span class="ln">버튼 아래에 무엇이 남았는지 보여요.</span></p></div>
    <div class="helpitem"><b>내 글은 누가 보나요?</b><p><span class="ln">계정이 공개면 스토리가 다른 이용자 피드에 보일 수 있어요.</span><span class="ln">설정 → 개인정보 보호에서 계정을 비공개로 바꿀 수 있어요.</span></p></div>
  </div><button class="btn big full" data-act="sheet-close">확인</button>`);
  if (c.type === "bkask") return sheetWrap("", "", `<div class="cfbox"><h3>내 기록을 파일로 저장할까요?</h3><p>퀘스트·저널 등 내 기록이 파일로 저장돼요. 안전한 곳에 보관해 주세요.</p><div class="btnrow"><button class="btn sec big" data-act="sheet-close">취소</button><button class="btn big" data-act="bkexp">파일로 저장</button></div></div>`);
  if (c.type === "resetask"){ const okw = String(S.drafts["rs-word"] || "").trim() === "삭제";
    return sheetWrap("", "", `<div class="cfbox"><h3>기록을 모두 삭제할까요?</h3><p>모든 기록이 지워지고 되돌릴 수 없어요.<br>필요하면 먼저 백업해 두세요.</p>
      <div class="field"><label class="lab" for="rs-word">확인을 위해 <b class="warn-t">'삭제'</b>라고 적어 주세요</label><input type="text" id="rs-word" autocomplete="off" placeholder="삭제" value="${esc(S.drafts["rs-word"] || "")}"></div>
      <div class="btnrow"><button class="btn sec big" data-act="sheet-close">취소</button><button class="btn big cfdel" id="rs-ok" data-act="bkreset" data-confirmed="1" ${okw ? "" : "disabled"}>기록 삭제</button></div></div>`); }
  if (c.type === "metricon"){ const pj = S.projects[c.pid]; if (!pj){ closeSheet(); return; }
    return sheetWrap("수치 켜기", "", `<p class="mlog-t">${esc(pj.title)}</p>${metricFields(c, true)}<button class="btn big full" data-act="submit-metricon" ${S.busy?"disabled":""}>켜기</button>`); }
  if (c.type === "mlog"){ const pj = S.projects[c.pid]; if (!pj || !pj.metric){ closeSheet(); return; } const m = pj.metric, lv = ownVal(pj), u = esc(m.unit), sg = stageGain(pj);
    return sheetWrap(`수치 기록`, "", `<p class="mlog-t">${esc(pj.title)}</p>${sg ? `<p class="pbasis">스테이지에 남긴 +${numFmt(sg)}${u}는 따로 더해져요. 여기에는 메인 퀘스트에 직접 남길 값만 적어 주세요.</p>` : ""}
      <div class="field"><label class="lab" for="ml-val">오늘의 수치 <span class="hint">지난 기록 ${numFmt(lv)}${u} · 목표 ${numFmt(m.target)}${u}</span></label><div class="mlrow"><div class="numrow sm"><input type="text" inputmode="decimal" id="ml-val" placeholder="${numFmt(lv)}" value="${D("ml-val")}"><span>${u}</span></div><button class="btn sm" data-act="submit-mlog" ${S.busy?"disabled":""}>기록하기</button></div></div>
      ${mlogHist(c, pj)}`); } /* 수치 기록 끄기는 팝업에서 뺌(2026-12-26). 끄려면 퀘스트 수정의 "수치로 기록 · 안 함" */
  if (c.type === "report"){ const T = {post:"이 스토리를 신고할까요?", reply:"이 답글을 신고할까요?", user:"이 계정을 신고할까요?"}[c.kind] || "신고할까요?";
    return sheetWrap(T, "", `<p class="rpdesc">운영자가 내용을 확인하고, <a href="/community-policy" target="_blank" rel="noopener">커뮤니티 운영정책</a>에 어긋나면 숨기거나 제한할 수 있어요. 신고한 사실은 상대에게 알리지 않아요.</p>
      <fieldset class="rpreasons"><legend class="lab">신고 사유 <span class="req">*</span><span class="sr-only">필수</span></legend>${REPORT_REASONS.map(([k, l]) => `<button class="row rpopt" data-act="rp-reason" data-v="${k}" role="radio" aria-checked="${c.reason === k}"><i aria-hidden="true"></i><span>${l}</span></button>`).join("")}</fieldset>
      ${c.reason === "etc" ? `<label class="lab" for="rp-text">설명 </label><textarea id="rp-text" rows="3" maxlength="500" placeholder="어떤 점이 문제인지 적어 주세요">${D("rp-text")}</textarea>` : ""}
      ${c.err ? `<p class="ferr" role="alert">${esc(c.err)}</p>` : ""}
      <div class="btnrow"><button class="btn sec big" data-act="sheet-close">취소</button><button class="btn big cfdel" data-act="rp-send" ${c.busy ? "disabled" : ""}>${c.busy ? "보내는 중…" : "신고하기"}</button></div>`); }
  if (c.type === "umenu"){ const u = c.u, bl = isBlocked(u);
    /* 다른 사람 프로필 ⋯ 메뉴도 버튼 아래로 펼쳐지는 메뉴(2026-12-26) */
    const IC = {block:"M5 5l14 14M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", unblock:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6", report:"M5 21V4h12l-2 4 2 4H5"};
    const item = (act, ic, label, warn) => `<button class="${warn ? "warn" : ""}" data-act="${act}" data-u="${esc(u)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[ic]}"/></svg>${label}</button>`;
    const list = (bl ? item("unblock", "unblock", "차단 해제") : item("block", "block", S.armed === "bl"+u ? "한 번 더 누르면 차단돼요" : "차단", true)) + (TRIAL ? "" : item("ureport", "report", "신고", true));
    const r = c.rect || {top:80, bottom:80, right:innerWidth - 16}, below = innerHeight - r.bottom > 160;
    const pos = `right:${Math.max(8, Math.round(innerWidth - r.right))}px;${below ? `top:${Math.round(r.bottom + 4)}px` : `bottom:${Math.round(innerHeight - r.top + 4)}px`}`;
    $("#overlay").innerHTML = `<div class="ddscrim" data-act="sheet-close"><div class="ddmenu" data-act="dpstay" role="menu" aria-label="${esc(nameOf(u))} 메뉴" style="${pos}">${list}</div></div>`; return; }
  if (c.type === "logs") return sheetWrap("저널", "", `<div class="logsheet">${diaryList0() || `<p class="empty-row">아직 저널이 없어요.</p>`}</div>`);
  if (c.type === "terms" || c.type === "privacy" || c.type === "policy"){ const doc = c.type === "terms" ? TERMS : c.type === "policy" ? POLICY : PRIVACY;
    return sheetWrap(c.type === "terms" ? "이용약관" : c.type === "policy" ? "커뮤니티 운영정책" : "개인정보 처리방침", "", `<p class="legalmeta">${esc(EFFECTIVE_LABEL)} · ${esc(LEGAL_META.operator)}</p><div class="helplist legal">${doc.map(([t, body]) => `<div class="helpitem"><b>${t}</b>${body}</div>`).join("")}</div><button class="btn big full" data-act="sheet-close">확인</button>`); }
  if (c.type === "oss") return sheetWrap("오픈소스 라이선스", "", `<div class="helplist">
      <div class="helpitem"><b>Noto Sans KR</b><p>Copyright 2014–2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. Google Fonts에서 제공하며 SIL Open Font License, Version 1.1에 따라 사용해요. 이 폰트는 상업적 사용을 포함해 무료로 쓸 수 있어요.</p><p><a href="https://openfontlicense.org" target="_blank" rel="noopener noreferrer">SIL Open Font License 1.1 전문 보기</a></p></div>
      <div class="helpitem"><b>아이콘 · 캐릭터 · 이미지</b><p>앱 안의 아이콘, 기본 캐릭터, 카드 배경은 퀘스트에서 직접 그린 그림이에요. 이모지는 사용 중인 기기의 기본 이모지 글꼴로 표시돼요.</p></div>
    </div><button class="btn big full" data-act="sheet-close">확인</button>`);
  if (c.type === "ptabhelp"){ const it = (k, t, body) => `<div class="helpitem ${S.profTab === k ? "on" : ""}"><b>${t}</b>${body}</div>`;
    return sheetWrap("스토리 탭 안내", "", `<div class="helplist">
      ${it("posts", "스토리", `<p>퀘스트를 하면서 남긴 기록을 다른 사람과 나누는 곳이에요. 사진과 수치 기록을 함께 올리고, 좋아요와 답글을 받을 수 있어요.</p>`)}
      ${it("goals", "퀘스트", `<p>도전하고 있는 일을 네 가지로 나눠 관리해요.</p><ul><li><b style="display:inline;font-size:13px">메인 퀘스트</b> 달성하고 싶은 큰 목표</li><li><b style="display:inline;font-size:13px">스테이지</b> 큰 목표를 나눈 중간 단계</li><li><b style="display:inline;font-size:13px">미션</b> 목표 달성을 위한 할 일</li><li><b style="display:inline;font-size:13px">일일 퀘스트</b> 주기적으로 반복하는 습관</li></ul>`)}
      ${c.mine ? it("diary", "저널", `<p>하루를 돌아보며 쓰는 나만의 일기예요. 그날의 컨디션과 감정을 함께 남길 수 있고, 깜빡한 날은 날짜를 골라 나중에 써도 돼요. 다른 사람에게는 보이지 않고, 원할 때만 커뮤니티에 공유할 수 있어요.</p>`) : ""}
    </div><button class="btn big full" data-act="sheet-close">확인</button>`); }
  if (c.type === "ppick"){ const par = S.parentSheet || {}, gs = goalsOf(S.me).filter(g => g.status !== "done");
    return sheetWrap("어떤 메인 퀘스트의 스테이지인가요?", "", `<div class="sheetlist mlist">${gs.map(g => `<button class="row mitem" data-act="ppset" data-v="${g.id}"><span class="t"><b>🎯 ${esc(g.title)}</b><small>메인 퀘스트${g.end ? " · " + dday(g.end) : ""}</small></span>${par.parentId === g.id ? `<span class="pick">✓</span>` : ""}</button>`).join("") || `<p class="empty-row">진행 중인 메인 퀘스트가 없어요.</p>`}</div>`); }
  if (c.type === "hyear"){ const q = S.mine[c.id]; if (!q){ closeSheet(); return; } const Y = c.y || +today().slice(0, 4), tot = Object.keys(q.done || {}).filter(d => d.startsWith(Y + "-")).length;
    return sheetWrap(esc(q.name), "", `<div class="hyhead"><button data-act="hyy" data-v="${Y - 1}" aria-label="이전 해">${I.back}</button><b class="num">${Y}년 · ${tot}일</b><button class="fwd" data-act="hyy" data-v="${Y + 1}" aria-label="다음 해">${I.back}</button></div><div class="hyear">${Array.from({length:12}, (_, i) => hMonth(q, `${Y}-${pad(i + 1)}`)).join("")}</div>`); }
  if (c.type === "gmpick"){ const cur = S.gmDate && S.gmDate.p === c.pid ? S.gmDate.d : "", t = today(), ym = c.ym || (cur || t).slice(0, 7), [Y, M] = ym.split("-").map(Number);
    const first = new Date(Y, M - 1, 1), n = new Date(Y, M, 0).getDate(), lead = first.getDay(); let cells = "";
    for (let i = 0; i < lead; i++) cells += `<span class="gmd pad"></span>`;
    for (let d = 1; d <= n; d++){ const k = `${ym}-${pad(d)}`, cnt = (c.cnt || {})[k] || 0, wd = (lead + d - 1) % 7;
      cells += `<button class="gmd${k === t ? " today" : ""}${k === cur ? " on" : ""}${cnt ? " has" : ""}${wd === 0 ? " sun" : wd === 6 ? " sat" : ""}" data-act="gmset" data-v="${k}" aria-label="${M}월 ${d}일${cnt ? ` 미션 ${cnt}개` : ""}"><b class="num">${d}</b>${cnt ? `<i class="num">${cnt}</i>` : "<i></i>"}</button>`; }
    const nav = dlt => { const D1 = new Date(Y, M - 1 + dlt, 1); return `${D1.getFullYear()}-${pad(D1.getMonth() + 1)}`; };
    return sheetWrap("날짜로 보기", "", `<div class="gmcal"><div class="gmh"><button data-act="gmym" data-v="${nav(-1)}" aria-label="이전 달">${I.back}</button><b>${Y !== +t.slice(0, 4) ? Y + "년 " : ""}${M}월</b><button class="fwd" data-act="gmym" data-v="${nav(1)}" aria-label="다음 달">${I.back}</button></div>
      <div class="gmw">${WD.map((w, i) => `<span class="${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${w}</span>`).join("")}</div><div class="gmg">${cells}</div></div>
      <div class="btnrow"><button class="btn ${cur === t ? "soft" : "sec"}" data-act="gmset" data-v="${t}">오늘</button><button class="btn ${cur ? "sec" : "soft"}" data-act="gmset" data-v="">전체 보기</button></div>`); }
  if (c.type === "tqpick"){ const par = S.parentSheet || {}, cur = c.m === "ref" ? (par.ref || {}).id : par.projectId, onlyMain = c.m === "main";
    const gs = goalsOf(S.me).filter(g => g.status !== "done").sort(gOrder), orphan = onlyMain ? [] : Object.values(S.projects).filter(p => !isCx(p) && p.owner === S.me && p.parentId && p.status !== "done" && !gs.some(g => g.id === p.parentId));
    const ck = id => cur === id ? `<span class="pick">✓</span>` : "";
    const it = (p, nested) => `<button class="row mitem" data-act="tqset" data-v="${p.id}"><span class="t"><b>${nested ? "🔗" : "🎯"} ${esc(p.title)}</b><small>${nested ? "스테이지" : "메인 퀘스트"}${p.end ? " · " + dday(p.end) : ""}</small></span>${ck(p.id)}</button>`;
    /* 스테이지가 있는 메인 퀘스트를 누르면 두 번째 팝업(같은 자리)에서 '메인 퀘스트에 연결' 또는 스테이지를 고른다 */
    const sg = c.sub && S.projects[c.sub];
    if (sg){ const ss = subsOf(sg.id).filter(x => x.status !== "done");
      return sheetWrap(`<button class="tqbk" data-act="tqsub" data-v="" aria-label="퀘스트 목록으로">${I.back}</button>${esc(sg.title)}`, "", `<div class="sheetlist mlist"><button class="row mitem tqwhole" data-act="tqset" data-v="${sg.id}"><span class="t"><b>🎯 메인 퀘스트에 연결</b></span>${ck(sg.id)}</button>${ss.map(x => it(x, true)).join("")}</div>`); }
    const body = gs.map(g => { const ss = onlyMain ? [] : subsOf(g.id).filter(x => x.status !== "done"); if (!ss.length) return it(g, false);
      return `<button class="row mitem tqmain" data-act="tqsub" data-v="${g.id}"><span class="t"><b>🎯 ${esc(g.title)}</b><small>메인 퀘스트 · 스테이지 ${ss.length}개${g.end ? " · " + dday(g.end) : ""}${ss.some(x => x.id === cur) ? ` · ${esc(S.projects[cur].title)} 선택됨` : ""}</small></span>${cur === g.id || ss.some(x => x.id === cur) ? `<span class="pick">✓</span>` : ""}<svg class="ntra" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>`; }).join("") + orphan.map(x => it(x, true)).join("");
    return sheetWrap(c.t || "어떤 퀘스트의 미션인가요?", "", `<div class="sheetlist mlist">${body || `<p class="empty-row">진행 중인 ${onlyMain ? "메인 " : ""}퀘스트가 없어요.</p>`}</div>${cur ? `<button class="btn sec full" data-act="tqset" data-v="">연결 안 함</button>` : ""}`); }
  if (c.type === "ntpick"){ const it = (k, ic, l) => `<button class="ntkp" data-act="nt-kind" data-v="${k}">${nic(ic)}<b>${esc(l)}</b></button>`;
    $("#overlay").innerHTML = `<div class="ntqpop" data-act="sheet-close"><div class="ntqpop-in ntpickpop" data-act="dpstay" role="dialog" aria-label="서랍 고르기"><div class="ntqpop-h"><b>어떤 서랍에 담을까요?</b><button class="iconbtn" data-act="sheet-close" aria-label="닫기">${I.close}</button></div><div class="ntpgrid">${noteDrawers(S).filter(K => !K.hidden).map(K => it(K.k, K.ic, K.l)).join("")}${it("journal", "journal", "저널")}</div></div></div>`; return; }
  if (c.type === "qpick"){ $("#overlay").innerHTML = questPop({title:"퀘스트 연결", cur:S.inRef, sub:c.sub, center:true, set:"inref", subAct:"qpsub", close:"sheet-close"}); return; }
  if (c.type === "buyconf"){ const r = S.mine[c.id]; if (!r){ closeSheet(); return; } const img = r.img && (r.img.startsWith("data:") ? r.img : mediaSrc(r.img));
    return sheetWrap("", "", `<div class="reward rbuy">${img ? `<div class="bimg"${posOk(r.imgPos) ? ` style="${posCss(r.imgPos)}"` : ""}><img src="${esc(img)}" alt=""></div>` : `<div class="big">🎁</div>`}<h2 style="justify-content:center">'${esc(r.name)}'<br>구매할까요?</h2>
      <div class="btnrow" style="margin-top:20px"><button class="btn sec big" data-act="sheet-close">취소</button><button class="btn big" data-act="buyok" ${S.busy?"disabled":""}>구매하기</button></div></div>`); }
  if (c.type === "gmenu"){ const p = S.projects[c.pid]; if (!p){ closeSheet(); return; } const sp = isProj(p), kind = sp ? "스테이지" : "메인 퀘스트";
    const item = (act, label, sub2, warn) => `<button class="row mitem ${warn ? "warn" : ""}" data-act="${act}" data-p="${p.id}"><span class="t"><b>${label}</b>${sub2 ? `<small>${sub2}</small>` : ""}</span></button>`;
    return sheetWrap(kind, "", `<div class="sheetlist mlist">${item("gedit", "수정", "")}${p.status !== "done" ? item("pstat", isPlanned(p) ? "진행 시작하기" : "예정으로 돌리기", "") : ""}${p.status !== "done" ? item("compose", "스토리 쓰기", "") : ""}${p.status === "done" ? item("pundone", sp ? "완료 취소" : "달성 취소", "") : ""}${item("pdel", S.armed === "px"+p.id ? "한 번 더 누르면 삭제돼요" : "삭제", "", true)}</div>`); }
  if (c.type === "pdue"){ const p = S.projects[c.pid]; if (!p){ closeSheet(); return; }
    return sheetWrap("기한 연장", esc(p.title), `
      ${datePick(c, "end", "새 기한", false, true)}<button class="btn full" data-act="pext-go">연장하기</button>`); }
  if (c.type === "gedit"){ const p = S.projects[c.pid]; if (!p){ closeSheet(); return; } const sp = isProj(p);
    return sheetWrap(sp ? "스테이지 수정" : "메인 퀘스트 수정", "", `
    ${coverField(c)}
    <div class="field"><label class="lab" for="ge-title">이름 ${reqMark}</label><input type="text" id="ge-title" maxlength="80" value="${D("ge-title")}"${ia(c, "name")}>${fe(c, "name")}</div>
    ${datePick(c, "end", "마감일", sp, !sp)}
    ${p.status !== "done" ? statusField(c) : ""}
    ${sp ? withArea(parentPick(c), c) : areaRow(c)}
    ${metricFields(c)}
    <button class="btn big full" data-act="submit-gedit" ${S.busy?"disabled":""}>저장</button>
    ${p.status === "done" ? `<button class="btn full sec" style="margin-top:10px" data-act="pundone" data-p="${p.id}">${sp ? "완료 취소" : "달성 취소"}</button>` : ""}
    <button class="btn full sec" style="margin-top:10px;color:var(--warn)" data-act="pdel" data-p="${p.id}">${S.armed === "px"+p.id ? "한 번 더 누르면 삭제돼요" : sp ? "스테이지 삭제" : "메인 퀘스트 삭제"}</button>`); }
  if (c.type === "postedit"){ const p = S.feed[c.pid]; if (!p){ closeSheet(); return; }
    /* 스토리 수정: 글·사진·퀘스트 연결·수치 기록. 퀘스트 연결은 메인 퀘스트·스테이지만 바꿀 수 있다(일일 퀘스트·저널 공유 글은 연결을 그대로 둔다) */
    const refFixed = p.ref && p.ref.type !== "project", pj = refFixed ? null : c.ref && S.projects[c.ref.id], ph = c.photos || [];
    return sheetWrap("스토리 수정", "", `
    ${refFixed ? `<div style="margin-bottom:12px">${refHtml(p)}</div>` : refPick(c)}
    ${pj && pj.metric ? `<div class="field"><label class="lab" for="ep-val">수치 기록</label><div class="numrow"><input type="text" inputmode="decimal" id="ep-val" value="${D("ep-val")}"><span>${esc(pj.metric.unit)}</span></div></div>` : ""}
    <div class="field"><textarea id="ep-text" data-grow="all" rows="6" maxlength="1000" aria-label="내용" style="overflow:hidden;resize:none">${D("ep-text")}</textarea></div>
    <div class="field"><span class="lab">사진</span>${ph.length ? `<div class="thumbs epthumbs">${ph.map((src, i) => `<div>${src ? `<img src="${esc(src)}" alt="사진 ${i + 1}">` : ""}<button data-act="ep-rmph" data-i="${i}" aria-label="사진 빼기">×</button></div>`).join("")}</div>` : ""}<button class="btn sec sm ibtn" data-act="ep-addph" ${ph.length >= MAX_IMGS ? "disabled" : ""}>${I.camera}사진${ph.length ? ` ${ph.length}/${MAX_IMGS}` : ""}</button></div>
    <button class="btn big full" data-act="submit-postedit" ${S.busy?"disabled":""}>저장</button>`); }
  if (c.type === "archive"){ const qs = mineOf("quest").filter(q => q.active === false).sort((a,b) => (a.createdAt||0) - (b.createdAt||0));
    return sheetWrap(`보관한 일일 퀘스트${qs.length ? ` <span class="num" style="color:var(--accent)">${qs.length}</span>` : ""}`, "", qs.length ? `<div class="sheetlist">${qs.map(q => { const st = streakOf(q); return `<div class="row"><span class="t tap" data-act="hedit" data-id="${esc(q.id)}" role="button" tabindex="0"><b>${esc(q.name)}</b><small>${repeatLabel(q)} · 최장 ${st.best}${streakUnit(q)} · 총 ${st.total}회</small></span><button class="btn soft sm" data-act="unarch" data-id="${esc(q.id)}">보관 해제</button></div>`; }).join("")}</div>` : `<p class="empty-row" style="padding:4px 0 16px">보관한 일일 퀘스트가 없어요.<br>일일 퀘스트를 눌러 '보관'하면 여기로 옮겨져요.</p>`); }
  if (c.type === "reward-got") return sheetWrap("", "", `<div class="reward rsm"><div class="big">${c.emoji}</div><h2 style="justify-content:center">${c.title}</h2>${c.desc ? `<p class="desc" style="margin:0">${c.desc}</p>` : ""}
    <div class="gain">${c.xp ? `<span class="num">${c.xp > 0 ? "+" : "−"}${fmt(Math.abs(c.xp))} XP</span>` : ""}${c.g ? `<span class="num">${c.g > 0 ? "+" : "−"}${fmt(Math.abs(c.g))} 코인</span>` : ""}</div>
    ${c.pubPid && S.projects[c.pubPid] ? `<div class="rwpub"><span class="t"><b>프로필에 공개</b></span>${sw("pub-done", !!S.projects[c.pubPid].pub, `data-id="${esc(c.pubPid)}" aria-label="프로필에 공개"`)}</div>` : ""}
    ${c.share ? `<button class="btn big full" data-act="share-after">커뮤니티에 공유하기</button><button class="link" style="margin-top:14px" data-act="sheet-close">다음에 할게요</button>` : `<button class="btn big full" data-act="sheet-close">확인</button>`}</div>`);
}
function parentPick(c){ const p = c.parentId && S.projects[c.parentId];
  return `<div class="field"><span class="lab">메인 퀘스트 ${reqMark}</span><div class="dprow">${p ? `<button class="btn soft sm qpb" data-act="ppick">🎯 ${esc(p.title)}</button>` : `<button class="btn sec sm" data-act="ppick">🎯 퀘스트</button>`}</div>${fe(c, "parentId")}</div>`; }
/* 일일 퀘스트 → 메인 퀘스트 연결(선택). 팝업은 메인 퀘스트만 보여 준다. */
function mainLink(c){ const p = c.projectId && S.projects[c.projectId], t = "어떤 메인 퀘스트를 위한 습관인가요?";
  return `<div class="field"><span class="lab">연결할 메인 퀘스트</span><div class="dprow">${p ? `<span class="hdwrap"><button class="btn soft sm qpb" data-act="tqpick" data-m="main" data-t="${t}">🎯 ${esc(p.title)}</button><button class="hdx" data-act="tqclear" aria-label="퀘스트 연결 빼기" title="퀘스트 연결 빼기">${I.close}</button></span>` : `<button class="btn sec sm" data-act="tqpick" data-m="main" data-t="${t}">🎯 퀘스트</button>`}</div></div>`; }
function linkPick(c, lab = "퀘스트", t = ""){ const p = c.projectId && S.projects[c.projectId];
  return `<div class="field"><span class="lab">${lab}</span><div class="dprow">${p ? `<span class="hdwrap"><button class="btn soft sm qpb" data-act="tqpick" data-t="${esc(t)}">${esc(goalLabel(p))}</button><button class="hdx" data-act="tqclear" aria-label="퀘스트 연결 빼기" title="퀘스트 연결 빼기">${I.close}</button></span>` : `<button class="btn sec sm" data-act="tqpick" data-t="${esc(t)}">🎯 퀘스트</button>`}</div></div>`; }
/* 미션·일일·메인·스테이지: '연결' 줄에 퀘스트 + 영역 칩. 영역 칩을 누르면 6칸 팝업(2026-12-23) */
const AREA_TAG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>`;
function withArea(f, c, title = "연결"){ const on = (c.area || []).filter(k => AREA_KEYS.includes(k)), open = !!c._ap, lab = k => (AREAS.find(a => a[0] === k) || [])[3] || "";
  const chip = `<button class="btn ${on.length ? "soft" : "sec"} sm archip" data-act="aptog" aria-expanded="${open}">${on.length ? on.map(k => `${aIcon(k)}<span>${lab(k)}</span>`).join("<i>·</i>") : `${AREA_TAG}<span>영역</span>`}</button>`;
  const pop = open ? ppWrap("영역 선택", "apclose", `<div class="appop">${AREAS.map(([k,,,l]) => `<button class="apopt" data-act="aset" data-v="${k}" aria-pressed="${on.includes(k)}">${aIcon(k)}<span>${l}</span></button>`).join("")}</div><p class="aphint">2개까지 고를 수 있어요</p><button class="btn big full apapply" data-act="apclose">확인</button>`) : ""; /* 확인 버튼: 반복 팝업의 적용처럼 아래 꽉 찬 버튼(2026-12-26) */
  const g = f.replace(/<span class="lab">[\s\S]*?<\/span>(?=<div class="dprow">)/, m => `<span class="lab">${title}${m.includes('class="req"') ? " " + reqMark : ""}</span>`), i = g.indexOf("</div>", g.indexOf('class="dprow"'));
  return g.slice(0, i) + chip + "</div>" + pop + g.slice(i + 6); }
/* 메인 퀘스트: 연결할 퀘스트가 없어 영역 칩만 한 줄 */
const areaRow = c => withArea(`<div class="field"><span class="lab">영역</span><div class="dprow"></div></div>`, c, "영역");
/* 스토리에 퀘스트 연결: 칩 대신 버튼 하나 → 팝업에서 고르기 */
function refPick(c){ const r = c.ref, p = r && r.type === "project" && S.projects[r.id];
  return `<div class="field"><span class="lab">연결</span><div class="dprow">${p ? `<span class="hdwrap"><button class="btn soft sm qpb" data-act="tqpick" data-m="ref" data-t="어떤 퀘스트의 스토리인가요?">${esc(goalLabel(p))}</button><button class="hdx" data-act="cref" data-v="" aria-label="퀘스트 연결 빼기" title="퀘스트 연결 빼기">${I.close}</button></span>` : `<button class="btn sec sm" data-act="tqpick" data-m="ref" data-t="어떤 퀘스트의 스토리인가요?">🎯 퀘스트</button>`}</div></div>`; }
function metricFields(c, only = false){
  const cu = c.unit === "__c", ul = cu ? esc(S.drafts["pj-unit"]||"") : esc(c.unit||"");
  return `<div class="field"><span class="lab">${only ? `단위 ${reqMark}` : `수치로 기록 `}</span>
    <div class="chips">${UNITS.map(u => `<button class="chip" data-act="cset" data-f="unit" data-v="${u}" aria-pressed="${c.unit===u}">${u}</button>`).join("")}<button class="chip" data-act="cset" data-f="unit" data-v="__c" aria-pressed="${cu}">직접 입력</button>${only ? "" : `<button class="chip" data-act="cset" data-f="unit" data-v="" aria-pressed="${!c.unit}">안 함</button>`}</div>${!cu ? fe(c, "unit") : ""}
    ${cu ? `<input type="text" id="pj-unit" maxlength="10" placeholder="단위 (예: 권, 시간, 걸음)" value="${D("pj-unit")}" style="margin-top:6px" aria-label="단위"${ia(c, "unit")}>${fe(c, "unit")}` : ""}
    ${c.unit ? `<div class="two" style="margin-top:6px"><div><label class="hint" for="pj-ms">지금</label><div class="numrow"><input type="text" inputmode="decimal" id="pj-ms" data-num placeholder="예: 0" value="${D("pj-ms")}"${ia(c, "ms")}><span class="uval">${ul}</span></div>${fe(c, "ms")}</div><div><label class="hint" for="pj-mt">목표 ${reqMark}</label><div class="numrow"><input type="text" inputmode="decimal" id="pj-mt" data-num placeholder="예: 1,000" value="${D("pj-mt")}"${ia(c, "mt")}><span class="uval">${ul}</span></div>${fe(c, "mt")}</div></div>` : ""}</div>`;
}
/* 메인 퀘스트 수치 = 메인에 직접 남긴 마지막 값 + 같은 단위 스테이지들이 늘린 만큼(각 스테이지의 마지막 값 − 시작값). 어느 기록도 지우지 않는다. */
const stageGain = pj => pj.parentId || !pj.metric ? 0 : subsOf(pj.id).filter(sp => sp.metric && String(sp.metric.unit || "").trim() === String(pj.metric.unit || "").trim()).reduce((n, sp) => { const l = valLatest(sp.id); return n + (l ? l.value - sp.metric.start : 0); }, 0);
function lastVal(pj){ return ownVal(pj) + stageGain(pj); }
/* 직접 기록하는 칸에는 메인에 직접 남긴 값만(스테이지 몫을 다시 더하지 않게) */
/* 수치 기록 내역: 최근 순. 수정은 그 줄에서 바로, 삭제는 한 번 더 눌러 확정. 스토리로 공유한 기록은 수치만 바꾸거나 빼고 스토리는 남긴다 */
function mlogHist(c, pj){ const hs = [...valHist(pj.id)].filter(x => x._priv).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)), u = esc(pj.metric.unit);
  const head = `<button class="row mlhbtn" data-act="mlhist" aria-expanded="${!!c.hist}"><span class="t"><b>수치 기록 내역</b><small>${hs.length}개</small></span>${I.chev}</button>`;
  if (!c.hist) return head; if (!hs.length) return head + `<p class="mlh-empty">아직 기록이 없어요</p>`;
  return head + `<div class="mlhist">${hs.map(x => { const d = new Date(x.createdAt || 0), when = `${d.getMonth()+1}/${d.getDate()} ${d.toTimeString().slice(0,5)}`, id = esc(x.id);
    if (c.editId === x.id) return `<div class="mlh-row edit"><span class="mlh-d num">${when}</span><div class="numrow sm"><input type="text" inputmode="decimal" id="mlh-val" value="${esc(S.drafts["mlh-val"] ?? String(x.value))}" aria-label="${when} 수치"><span>${u}</span></div><button class="btn sm" data-act="mlh-save" data-id="${id}">저장</button><button class="btn sec sm" data-act="mlh-cancel">취소</button></div>`;
    return `<div class="mlh-row"><span class="mlh-d num">${when}${x._priv ? "" : ` <em class="mlh-tag">스토리</em>`}</span><b class="mlh-v num">${numFmt(x.value)}${u}</b><button class="btn sec xs" data-act="mlh-edit" data-id="${id}">수정</button><button class="btn sec xs${S.armed === "mlh" + x.id ? " danger" : ""}" data-act="mlh-del" data-id="${id}">${S.armed === "mlh" + x.id ? "한 번 더" : "삭제"}</button></div>`; }).join("")}</div>`; }
function ownVal(pj){ const l = valLatest(pj.id); return l ? l.value : pj.metric.start; }
function postSheet(quick){
  const c = S.compose;
  const r = c.ref, pj = r && (r.type === "project" || r.type === "mission") && S.projects[r.id];
  const refLabel = !r ? "" : r.type === "quest" ? `🔥 ${esc(r.label)} · ${num((r.extra||{}).streak)}일 연속` : r.type === "project_done" ? `🏆 ${esc(r.label)} ${r.sub ? "완료" : "달성"}` : r.type === "diary" ? `${EMOI[(r.extra||{}).emo]||"📓"} ${r.label && r.label !== "오늘의 기록" ? esc(r.label) : "오늘의 저널"}` : r.type === "mission" ? `✅ ${esc(r.mission||"")}` : "";
  const lastV = pj && pj.metric ? ownVal(pj) : null;
  sheetWrap(c.title || "스토리 쓰기", "", (c.fixed ? "" : quick) + `
    ${refLabel ? `<div class="ref ${r.type==="quest"?"quest":r.type==="project_done"?"done":r.type==="diary"?"diary":""}" style="margin:0 0 16px"><span class="rt"><b>${refLabel}</b>${r.type === "mission" ? taskTimeTag(r) : ""}</span></div>` :
      (goalsOf(S.me).some(g => g.status !== "done") ? refPick(c) : "")}
    ${pj && pj.metric ? `<div class="field"><label class="lab" for="po-val">오늘의 숫자 <span class="hint">지난 기록 ${numFmt(lastV)}${esc(pj.metric.unit)} · 목표 ${numFmt(pj.metric.target)}${esc(pj.metric.unit)}</span></label><div class="numrow"><input type="text" inputmode="decimal" id="po-val" data-num placeholder="예: ${numFmt(lastV)}" value="${D("po-val")}"${ia(c, "val")}><span>${esc(pj.metric.unit)}</span></div>${fe(c, "val")}</div>` : ""}
    <div class="field"><textarea id="po-text" rows="4" maxlength="1000" placeholder="새 스토리를 써 보세요" aria-label="스토리"${ia(c, "text")}>${D("po-text")}</textarea>${fe(c, "text")}</div>
    <div class="field"><span class="lab">사진</span><div class="thumbs">${c.photos.map((src,i) => `<div><img src="${esc(src)}" alt="첨부 사진 ${i+1}"><button data-act="cunphoto" data-i="${i}" aria-label="사진 빼기">×</button></div>`).join("")}${c.photos.length < MAX_IMGS ? `<button class="addph" data-act="cphoto">+ 사진</button>` : ""}</div></div>
    <button class="btn big full" data-act="submit-post" ${S.busy?"disabled":""}>공유하기</button>`);
}
function replySheet(){
  const c = S.compose, p = S.feed[c.pid]; if (!p){ closeSheet(); return; }
  const target = c.to && S.replies[c.to], who = target ? target.author : p.author;
  const quote = target ? target.text : (p.text || (p.ref ? p.ref.label : ""));
  sheetWrap("답글 남기기", "", `
    <div class="ctx"><div class="rail">${av(who, 36, false)}<span class="ln"></span></div><div class="q"><b>${esc(nameOf(who))}</b>${esc(quote)}</div></div>
    <div class="ctx"><div class="rail">${av(S.me, 36, false)}</div><div><b style="font-size:15px">${esc(nameOf(S.me))}</b><textarea id="rp-text" rows="3" maxlength="500" placeholder="답글">${D("rp-text")}</textarea></div></div>
    <button class="btn big full" style="margin-top:12px" data-act="submit-reply" ${S.busy?"disabled":""}>게시하기</button>`);
}
function openCompose(extra = {}){
  if (!S.canWrite) return; if (!hasProfile()){ go("today"); toast("먼저 프로필을 만들어 주세요"); return; }
  openSheet({type:"post", ref:null, mood:null, photos:[], ...extra});
}
const rewardSheet = o => openSheet({type:"reward-got", ...o});

/* ================= toast / level up ================= */
// In-app confirm (browser confirm() is blocked inside the hosted artifact viewer).
const REPORT_REASONS = [["spam","스팸·광고"],["abuse","욕설·혐오·괴롭힘"],["sexual","음란·선정적"],["rights","권리 침해"],["etc","기타"]];
/* 보상 취소 알림·확인 창에는 경험치·코인을 말하지 않는다(2026-11-24) */
const UNDO_ASK = {t:"완료를 취소할까요?", d:"", ok:"완료 취소"};
/* Q-B01: 완료·취소는 항목 ID로만. 받은 만큼(원장 줄 그대로) 되돌리고, 알림 숫자는 실제 증감값. */
function undoAsk(){ return UNDO_ASK; }
const gainTxt = r => { const x = r && r.xp || 0, c = r && r.coins || 0; return x || c ? [x ? `${x < 0 ? "−" : "+"}${fmt(Math.abs(x))} XP` : "", c ? `${c < 0 ? "−" : "+"}${fmt(Math.abs(c))}코인` : ""].filter(Boolean).join(" · ") : ""; };
function doneToast(on, r, label){ const g = gainTxt(r); toast(on ? (g ? `완료했어요 · <b class="num">${g}</b>` : `${label || "완료했어요"}`) : "완료를 취소했어요"); }
/* 연타 막기: 방금 완료한 줄은 0.5초 제자리에 두고(목록에서 내려가지 않게), 그동안 같은 체크를 다시 눌러도 무시한다 */
const held = id => !!(S.hold && S.hold[id] > Date.now());
function chkGo(b, on, go){ const id = b && b.dataset && b.dataset.id; if (id && held(id)) return;
  const end = () => {}; if (on && id){ S.hold = {...(S.hold || {}), [id]:Date.now() + 600}; setTimeout(() => schedule(), 650); }
  go(end); }
function ask(o, cb){ if (S.compose && (S.compose.type === "note" || S.compose.type === "diary")) preserveSheetDrafts(); S.parentSheet = S.compose && S.compose.type !== "confirm" ? S.compose : null; S.compose = {type:"confirm", t:esc(o.t), d:esc(o.d || ""), ok:esc(o.ok || "확인"), safe:!!o.safe, chk:o.check ? {label:esc(o.check.label), on:!!o.check.on} : null, alt:o.alt ? esc(o.alt) : "", no:o.no ? esc(o.no) : "", altCb:o.altCb || null, cb}; renderSheet(); }
function askAsync(text){ return new Promise(res => { let done = false; ask({t:text, ok:"확인"}, () => { done = true; res(true); }); const c0 = S.compose; const iv = setInterval(() => { if (S.compose !== c0 && !done){ clearInterval(iv); res(false); } else if (done) clearInterval(iv); }, 200); }); }
let tt = 0;
/* 결과가 화면에 바로 보이는 확인 알림은 띄우지 않는다(2026-11-24 사용자 결정). 입력 확인·실패·진행 중·보상 한도 알림은 그대로 */
const QUIET = [/^미션(을 추가했어요|으로 바꿨어요|을 삭제했어요)$/, /^일정을 (추가했어요|고쳤어요|삭제했어요)$/, /^(저장했어요|수정했어요|삭제했어요|복사했어요|보관했어요|보관을 해제했어요|다시 진행해요|순서를 바꿨어요)$/, /^지난 미션 \d+개를 삭제했어요$/,
  /^일일 퀘스트를 (만들었어요|삭제했어요)$/, /^(그날 시간을 바꿨어요|원래 시간으로 되돌렸어요|못 함을 취소했어요|오늘은 못 한 걸로 표시했어요 · 연속 기록이 끊겨요)$/, /^'.*' (보관을 해제했어요|추가)$/,
  /^(스테이지|메인 퀘스트)를 (만들었어요|삭제했어요|포기했어요)$/, /^(예정으로 바꿨어요|진행을 시작했어요|완료를 취소했어요|달성을 취소했어요|대표 사진을 바꿨어요|수치 기록을 (켰|껐)어요|프로필에 공개했어요|공개를 껐어요)$/, /까지 연장했어요$/,
  /^[\d.,-]+\S* 기록했어요$/, /^기록(을 수정했어요|을 삭제했어요|하고 커뮤니티에 공유했어요)$/, /^스토리는 남기고 수치만 뺐어요$/,
  /^(스토리를 (공유|수정|삭제|숨겼)|커뮤니티에 공유)했어요$/, /^스토리를 숨겼어요$/, /^답글(을 (남겼|수정했|삭제했)어요| 기능을 (켰|껐)어요)$/, /^좋아요 수를 (숨겼어요|다시 보여줘요)$/,
  /님을 팔로우했어요$/, /님 팔로우를 취소했어요$/, /님에게 팔로우를 요청했어요$/, /님을 차단했어요$/, /^(차단을 해제했어요|팔로우 요청을 (수락|거절)했어요|계정을 (비공개|공개)로 바꿨어요)$/,
  /^보상을 (등록|수정|삭제)했어요$/, /^(지난 )?저널을 (저장|수정|삭제)했어요$/, /^(자료를 (저장|삭제)했어요|자료실에 담았어요)$/, /^템플릿을 (만들었|수정했|삭제했)어요$/, /^(.+ )?서랍을 (만들었|수정했|삭제했)어요$/,
  /^\d+개를 털어 넣었어요$/, /^필요 없는 생각을 덜어 냈어요$/, /^자료실 '.*'로 옮겼어요$/, /^「.*」 칸으로 옮겼어요$/, /^파일 \d+개를 붙였어요$/, /^(프로필을 저장했어요|시작 가이드를 다시 보여 드려요)$/,
  /^완료했어요( · .*)?$/, /^(자료|학습) 완성!$/];
const quietToast = html => { const p = String(html).replace(/<[^>]*>/g, "").replace(/^[^가-힣A-Za-z0-9'「\[\-−]+/u, "").trim(); return QUIET.some(r => r.test(p)); };
function toast(html, ms = 2200){ if (quietToast(html)) return; const t = $("#toast"); t.innerHTML = html; t.classList.toggle("act", /data-act=/.test(html)); t.classList.remove("mid"); /* 알림 자리는 하나: 화면 아래(2026-11-24) */ t.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("show"), ms); }
/* '+N XP' 떠오르기: 마지막으로 누른 자리(5초 안) 위, 없으면 화면 아래 가운데 */
function xpFloat(n){ try { xpFloat0(n); } catch (e) {} }
function xpFloat0(n){ if (typeof document === "undefined" || !document.body || !document.createElement) return; const t = S.lastTap && Date.now() - S.lastTap.at < 5000 ? S.lastTap : null;
  const el = document.createElement("div"); el.className = "xpfloat num"; el.setAttribute("aria-live", "polite"); el.textContent = `+${n} XP`;
  const W = window.innerWidth || 390, H = window.innerHeight || 800, x = t ? Math.min(Math.max(t.x, 40), W - 40) : W / 2, y = t ? Math.max(t.y - 14, 30) : H - 120;
  el.style.left = x + "px"; el.style.top = y + "px"; document.body.appendChild(el); setTimeout(() => el.remove && el.remove(), 1300); }
if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("pointerdown", e => { S.lastTap = {x:e.clientX, y:e.clientY, at:Date.now()}; }, true);
/* Q-M11: 어떤 경로로 레벨이 올라도 같은 축하 창. 다른 창이 열려 있으면 버리지 않고 그 창이 닫힌 뒤에 띄운다 */
function levelUp(L, gains = {}){ if (!hasProfile()) return; if (S.compose){ S.pendLv = {L:Math.max(L, (S.pendLv || {}).L || 0), gains}; return; } openSheet({type:"levelup", L, gains}); }
function burstAt(el){ if (!el) return; const t = (el.parentElement && el.parentElement.querySelector(":scope > .burst")) || el.querySelector(".burst"); if (!t) return; t.classList.remove("go"); void t.offsetWidth; t.classList.add("go"); }

/* ================= navigation ================= */
function go(name){ location.hash = "#"+name; }
/* 대시보드의 퀘스트·캘린더 제목을 누르면 그 화면 위쪽에 뒤로 버튼을 보인다 */
document.addEventListener("click", e => { const a = e.target.closest && e.target.closest("#app .wdh a[href^='#']"); if (a && S.view.name === "dash") S.fromDash = a.getAttribute("href").slice(1); }, true);
const viewKey = () => S.view.name + (S.view.uid ? ":"+S.view.uid : "") + (S.view.pid ? ":"+S.view.pid : "");
function push(view, hash){ if (LP && view.name !== "learn") { bkSave(true); LP = null; } if (view.name === "learn" && LP && LP.id !== view.id) LP = null; S.scrolls[viewKey()] = scrollY; const prevView = S.view; S.view = view;
  if (location.hash !== hash) location.hash = hash; else if (PARAMV[hash] && HS && JSON.stringify(prevView) !== JSON.stringify(view)) try { HS.pushState({}, ""); } catch(e){}
  rememberView(view, hash); schedule(); scrollTo(0,0); }
/* 스토리 상세·다른 회원 프로필·메인 퀘스트·학습 노트·캘린더 날짜 화면은 주소만으로는 무엇을 보던 중인지 알 수 없다.
   그래서 보던 대상을 기록(history.state)과 탭 저장소에 적어 두고, 새로고침·뒤로가기 때 같은 화면을 다시 연다. */
const PARAMV = {"#post":"post", "#profile":"profile", "#goal":"project", "#learn":"learn", "#calday":"calday"};
function rememberView(view, hash){ if (!PARAMV[hash] || PARAMV[hash] !== view.name) return;
  try { if (HS) HS.replaceState({...(HS.state || {}), qv:view}, ""); } catch(e){} try { sessionStorage.setItem("qv" + hash, JSON.stringify(view)); } catch(e){} }
function savedView(hash){ const name = PARAMV[hash]; if (!name) return null;
  try { const q = HS && HS.state && HS.state.qv; if (q && q.name === name) return {...q}; } catch(e){}
  try { const q = JSON.parse(sessionStorage.getItem("qv" + hash) || "null"); if (q && q.name === name) return q; } catch(e){} return null; }
const openPost = pid => push({name:"post", pid}, "#post");
// 메인 퀘스트 → 스테이지처럼 같은 #goal 안에서 옮겨 가면 기록을 하나 쌓아, 기기 뒤로가기로 원래 퀘스트에 돌아오게 한다.
const openGoal = pid => { if (S.view.name === "project" && S.view.pid !== pid) (S.vstack = S.vstack || []).push({...S.view}); push({name:"project", pid}, "#goal"); };
const openProfile = uid => { S.profTab = "posts"; S.profN = 20; push({name:"profile", uid}, uid === S.me ? "#me" : "#profile"); };
function route(){
  document.body.classList.remove("drawer", "navhide");
  const h = location.hash, prevKey = viewKey(), prev = S.view.name; S.scrolls[prevKey] = scrollY; if (h !== "#goal") S.vstack = [];
  if (h === "#feed" && prev !== "feed") S.feedFreeze = null; /* 피드에 새로 들어올 때만 최신 목록으로 */
  if (h === "#activity"){ if (prev !== "activity"){ S.actN = 10; S.actSeenView = seenAt(); actSeen = Math.max(Date.now(), ...activityItems().map(x => +x.at || 0), ...followReqs().map(x => +x.at || 0)); LS.set("actSeen", actSeen); saveSet({actSeen}); } S.view = {name:"activity"}; }

  else if (h === "#today" || h === "#grow") S.view = {name:"today"};
  else if (h === "#shop") S.view = {name:"shop"};
  else if (h === "#inv"){ S.view = {name:"shop"}; } /* 인벤토리 메뉴는 없앴다(2026-12-21): 예전 주소는 상점으로 */
  else if (h === "#cal") S.view = {name:"cal"};
  else if (h === "#settings") S.view = {name:"settings"};
  else if (h === "#stats"){ S.view = {name:"stats"}; }
  else if (h === "#daily"){ S.qmTab = "daily"; S.view = {name:"qmanage"}; } /* 예전 일일 퀘스트 화면 주소는 퀘스트 › 일일 탭으로 */
  else if (h === "#qmanage"){ if (prev !== "qmanage") { const Q = QM(); Q.sel = []; } S.view = {name:"qmanage"}; }
  else if (h === "#me"){ if (prev !== "profile") S.profN = 20; if (!["profile","project","post","calday","activity","settings","stats"].includes(prev)) S.profTab = "posts"; S.view = {name:"profile", uid:S.me}; }
  else if (h === "#dash"){ if (prev === "calday") S.toCal = true; S.view = {name:"dash"}; } /* 그날 기록에서 돌아오면 캘린더 자리로 */
  else if (h === "#write"){ if (!hasProfile() || !S.canWrite){ go("dash"); return; } S.view = {name:"write"}; }
  else if (h === "#notes") S.view = {name:"notes"};
  else if (h === "#rank" && ranking && !TRIAL) S.view = {name:"rank"};
  else if (h === "#learn" || h === "#lnpage"){ if (!(S.view.name === "learn" && S.mine[S.view.id])){ const q = savedView("#learn"); if (q && S.mine[q.id]) S.view = q; else { S.view = {name:"notes"}; LP = null; } } }
  else if (h === "#calday"){ if (prev !== "calday"){ const q = savedView("#calday"); if (q && q.date) S.view = q; else { S.view = {name:"dash"}; S.toCal = true; } } }
  else if (PARAMV[h]){ const q = savedView(h); if (q && JSON.stringify(q) !== JSON.stringify(S.view)) S.view = q; else if (prev !== PARAMV[h]) S.view = q || {name:"feed"}; }
  else S.view = !h || h === "#" ? {name:"dash"} : {name:"feed"};
  schedule(); const k = viewKey(); if (k !== prevKey) requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(0, S.scrolls[k] || 0)));
}
window.addEventListener("hashchange", route);

/* ================= actions ================= */
function arm(key){ S.armed = key; schedule(); setTimeout(() => { if (S.armed === key){ S.armed = null; schedule(); } }, 3500); }
async function run(fn, after){
  if (S.busy) return; S.busy = true;
   try{ const result=await fn(); if (after) after(result);
     const cap = ((result && result.events) || []).find(x => x.type === "issue" && x.rule === "daily_cap"); if (cap) setTimeout(() => toast(`오늘 ${CAP_NAMES[cap.kind] || ""} 보상은 다 받았어요 · 하루 ${DAILY_CAPS[cap.kind]}개까지`), 900);
     const gv = ((result && result.events) || []).filter(x => x.type === "issue" && x.kind === "guide"); if (gv.length){ const xp = gv.reduce((n, x) => n + x.xp, 0), co = gv.reduce((n, x) => n + x.coins, 0), all = gv.some(x => x.source === JSON.stringify(["guide","all"])); setTimeout(() => toast(`${all ? "시작 가이드를 마쳤어요!" : "시작 가이드 단계 보상"} · <b class="num">+${fmt(xp)} XP · +${fmt(co)}코인</b>`, 3000), 1600); } }
  catch(err){ const c = err && err.code;
    if (c === "quota_exceeded") toast("저장 공간이 가득 찼어요"); else toast(esc(err.message || "저장하지 못했어요. 다시 시도해 주세요")); }
  finally{ S.busy = false; schedule(); if (S.compose && ["post","mission","quest","project"].includes(S.compose.type)) renderSheet(); }
}
const habitSnap = q => ({type:"quest", id:q.id, label:q.name, extra:{streak:streakOf(q).cur, lv:lvKey(q.lv), days:q.days, purpose:q.purpose||""}});
function reDiary(){ if (S.compose && S.compose.type === "diary") renderSheet(); else schedule(); }
function syncProgress(pid){ const p = S.projects[pid]; if (!p || p.owner !== S.me) return; const pr = goalProgress(p), cur = p.progress || {};
  if (cur.done !== pr.done || cur.total !== pr.total) api.putProject(pid, {...p, progress:pr}).catch(() => {});
  if (p.parentId) setTimeout(() => syncProgress(p.parentId), 50); }
let tapT = null, tapKey = null;
/* ---- drag-to-scroll (mouse) for horizontal card strips ---- */
(() => { let g = null, x0 = 0, l0 = 0, moved = false;
  document.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse" || e.button) return; const el = e.target.closest(".wd-ggrid, .plgrid.hsc"); if (!el || el.scrollWidth <= el.clientWidth || e.target.closest("button:not([data-act=project]):not(.wd-addcard),input")) return; g = el; x0 = e.clientX; l0 = el.scrollLeft; moved = false; });
  document.addEventListener("pointermove", e => { if (!g || document.body.classList.contains("reo-lock")) return; const dx = e.clientX - x0; if (!moved && Math.abs(dx) < 6) return; if (!moved){ moved = true; g.classList.add("dragscroll"); } g.scrollLeft = l0 - dx; });
  const up = () => { if (!g) return; if (moved){ S._reoJust = Date.now(); const el = g; setTimeout(() => el.classList.remove("dragscroll"), 0); } g = null; };
  document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
})();
/* ---- long-press reorder for main quest cards ---- */
(() => {
  let t = null, st = null, drag = null, sx = 0, sy = 0;
  const end = save => { clearTimeout(t); t = null; st = null; if (!drag) return; const {el, box, gh} = drag; drag = null;
    if (gh) gh.remove(); el.classList.remove("reo-on"); box.classList.remove("reo-box"); document.body.classList.remove("reo-lock");
    S._reoJust = Date.now(); if (!save) { schedule(); return; }
    const ids = [...box.querySelectorAll(":scope > [data-reo]")].map(x => x.dataset.reo);
    const rest = goalsOf(S.me).filter(g => g.status !== "done" && !ids.includes(g.id)).sort(gOrder).map(g => g.id);
    const all = (box.dataset.reobox === "st" ? ids : [...ids, ...rest]), ch = [];
    all.forEach((id, i) => { const p = S.projects[id]; if (p && p.order !== i){ p.order = i; ch.push(p); } });
    schedule(); if (ch.length) Promise.all(ch.map(p => api.putProject(p.id, {...p}))).then(() => toast("순서를 바꿨어요")).catch(() => toast("순서를 저장하지 못했어요"));
  };
  document.addEventListener("pointerdown", e => { if (e.button > 0 || !S.canWrite) return; const el = e.target.closest("[data-reo]"); if (!el || e.target.closest("button:not([data-act=project]),input,textarea,.tfold,.qrow")) return;
    sx = e.clientX; sy = e.clientY; st = el;
    t = setTimeout(() => { t = null; if (!st) return; const box = st.parentNode, r = st.getBoundingClientRect(), gh = st.cloneNode(true);
      gh.removeAttribute("data-reo"); gh.classList.add("reo-ghost"); { const oc = st.querySelector(".qcover"), gc = gh.querySelector(".qcover"); if (oc && gc) Object.assign(gc.style, {height:oc.getBoundingClientRect().height + "px", flex:"none", aspectRatio:"auto"}); } Object.assign(gh.style, {width:r.width + "px", height:r.height + "px", left:r.left + "px", top:r.top + "px"}); document.body.appendChild(gh);
      drag = {el:st, box, gh, ox:sx - r.left, oy:sy - r.top}; st.classList.add("reo-on"); box.classList.add("reo-box"); document.body.classList.add("reo-lock"); if (navigator.vibrate) try{ navigator.vibrate(15); }catch(x){} }, 450); }, true);
  document.addEventListener("pointermove", e => {
    if (t && (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8)){ clearTimeout(t); t = null; st = null; return; }
    if (!drag) return; e.preventDefault();
    const {el, box, gh} = drag; if (gh){ gh.style.left = (e.clientX - drag.ox) + "px"; gh.style.top = (e.clientY - drag.oy) + "px"; } el.style.pointerEvents = "none"; const over = document.elementFromPoint(e.clientX, e.clientY); el.style.pointerEvents = "";
    const tg = over && over.closest("[data-reo]"); if (!tg || tg === el || tg.parentNode !== box) { autoScroll(box, e); return; }
    const r = tg.getBoundingClientRect(), cs = getComputedStyle(box), hor = cs.display === "flex" && cs.flexDirection.startsWith("row"), grid = cs.display === "grid" && (cs.gridTemplateColumns || "").trim().split(/\s+/).length > 1;
    const after = hor ? e.clientX > r.left + r.width/2 : grid ? (e.clientY > r.top + r.height * .75 || (e.clientY >= r.top + r.height * .25 && e.clientX > r.left + r.width/2)) : e.clientY > r.top + r.height/2;
    box.insertBefore(el, after ? tg.nextSibling : tg); autoScroll(box, e); }, {passive:false});
  const autoScroll = (box, e) => { const r = box.getBoundingClientRect(); if (box.scrollWidth > box.clientWidth){ if (e.clientX < r.left + 40) box.scrollLeft -= 12; else if (e.clientX > r.right - 40) box.scrollLeft += 12; }
    if (e.clientY < 60) scrollBy(0, -12); else if (e.clientY > innerHeight - 90) scrollBy(0, 12); };
  document.addEventListener("touchmove", e => { if (drag) e.preventDefault(); }, {passive:false});
  document.addEventListener("pointerup", () => end(true), true);
  document.addEventListener("pointercancel", () => end(!!drag), true);
  document.addEventListener("contextmenu", e => { if (e.target.closest("[data-reo]")) e.preventDefault(); });
  /* 답글 길게 누르기(PC는 오른쪽 클릭): 신고·차단 메뉴 */
  let lp = null; const lpEnd = () => { if (lp){ clearTimeout(lp.t); lp = null; } };
  const rmenu = rid => { if (S.compose && S.compose.type === "rmenu") return; if (navigator.vibrate) try { navigator.vibrate(12); } catch {} openSheet({type:"rmenu", rid}); };
  document.addEventListener("pointerdown", e => { if (e.button > 0) return; const el = e.target.closest(".reply[data-rid]"); if (!el || e.target.closest("button,a,textarea,input")) return;
    lpEnd(); lp = {x:e.clientX, y:e.clientY, t:setTimeout(() => { lp = null; rmenu(el.dataset.rid); }, 500)}; });
  document.addEventListener("pointermove", e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) lpEnd(); }, {passive:true});
  ["pointerup", "pointercancel", "scroll"].forEach(t => document.addEventListener(t, lpEnd, {passive:true, capture:t === "scroll"}));
  document.addEventListener("contextmenu", e => { const el = e.target.closest(".reply[data-rid]"); if (!el) return; e.preventDefault(); lpEnd(); rmenu(el.dataset.rid); });
  document.addEventListener("click", e => { if (S._reoJust && Date.now() - S._reoJust < 400){ e.stopPropagation(); e.preventDefault(); S._reoJust = 0; } }, true);
})();
/* 창 너비가 PC↔모바일로 바뀌면 그쪽 메뉴 편집 값으로 다시 그린다 */
try { if (typeof matchMedia === "function"){ const mq = matchMedia("(min-width:1024px)"); (mq.addEventListener ? mq.addEventListener.bind(mq, "change") : mq.addListener.bind(mq))(() => { try { renderNav(); } catch {} }); } } catch {}
/* 사이드바(PC)·서랍(폰) 메뉴: 길게 누른 뒤 끌어서 순서를 바꾼다. 바뀐 순서는 메뉴 순서(하단 메뉴 포함)로 저장 */
(() => {
  if (typeof document === "undefined" || !document.addEventListener) return;
  const SEL = '#nav > a[href^="#"]:not(.pcwr):not(.nset):not(.nwr),#drawer .drw > button[data-act="navgo"]';
  const keyOf = el => el.tagName === "A" ? el.getAttribute("href") : "#" + el.dataset.v;
  let st = null;
  const end = save => { if (!st) return; clearTimeout(st.t); const {el, box, on} = st; st = null; el.classList.remove("navlift"); box.classList.remove("navdragging"); document.body.classList.remove("cdrag-on");
    if (!on) return; S._reoJust = Date.now();
    if (save){ const order = [...box.querySelectorAll(":scope > " + (el.tagName === "A" ? 'a[href^="#"]:not(.pcwr):not(.nset):not(.nwr)' : 'button[data-act="navgo"]'))].map(keyOf).filter(h => Object.hasOwn(NAV, h));
      const pc = el.tagName === "A" && navPC(), rest = navOrder(pc).filter(h => !order.includes(h)); navPut(NAVK(pc), [...order, ...rest]); }
    renderNav(); };
  document.addEventListener("pointerdown", e => { if (e.button > 0) return; const el = e.target.closest && e.target.closest(SEL); if (!el) return; end(false);
    st = {el, box:el.parentElement, x:e.clientX, y:e.clientY, on:false};
    st.t = setTimeout(() => { if (!st) return; st.on = true; el.classList.add("navlift"); st.box.classList.add("navdragging"); document.body.classList.add("cdrag-on"); if (e.pointerType !== "mouse" && navigator.vibrate) try { navigator.vibrate(10); } catch {} }, 400); });
  document.addEventListener("pointermove", e => { if (!st) return;
    if (!st.on){ if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 8){ clearTimeout(st.t); st = null; } return; }
    e.preventDefault(); const over = document.elementFromPoint(e.clientX, e.clientY), t = over && over.closest && over.closest(SEL);
    if (!t || t === st.el || t.parentElement !== st.box) return; const r = t.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
    st.box.insertBefore(st.el, after ? t.nextSibling : t); });
  document.addEventListener("touchmove", e => { if (st && st.on) e.preventDefault(); }, {passive:false});
  document.addEventListener("pointerup", () => end(true));
  document.addEventListener("pointercancel", () => end(false));
  document.addEventListener("click", e => { if (S._reoJust && Date.now() - S._reoJust < 400 && e.target.closest && e.target.closest(SEL)){ e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener("dragstart", e => { if (e.target.closest && e.target.closest(SEL)) e.preventDefault(); });
  document.addEventListener("contextmenu", e => { if (e.target.closest && e.target.closest(SEL) && (st || matchMedia("(pointer:coarse)").matches)) e.preventDefault(); });
})();
/* 캘린더 메뉴: 미션·일정을 끌어서 다른 날짜·시간으로 옮긴다. PC는 마우스로 끌고, 폰은 길게 누른 뒤 끈다(화면 내리기와 헷갈리지 않게) */
(() => {
  if (typeof document === "undefined" || !document.addEventListener) return;
  const SEL = '.dcalpg .wti[data-act="tedit"]:not(.ghost),.dcalpg .wti[data-act="evedit"],.dcalpg .tl .row[data-act="tedit"]:not(.ghost),.dcalpg .tl .row[data-act="evedit"],.cside .row[data-act="tedit"]:not(.ghost),.cside .row[data-act="evedit"],.cside .bdr[data-id]';
  let st = null;
  const clear = () => { if (!st) return; clearTimeout(st.t); if (st.gh) st.gh.remove(); if (st.el) st.el.classList.remove("cdragging"); document.querySelectorAll(".cdrop").forEach(x => x.classList.remove("cdrop")); document.body.classList.remove("cdrag-on"); st = null; };
  const target = (x, y) => { const el = document.elementFromPoint(x, y); if (!el || !el.closest) return null;
    let c = el.closest(".dcalpg .wgc.cell[data-d]"); if (c) return {el:c, d:c.dataset.d, h:c.dataset.h};
    c = el.closest(".dcalpg .tlrow[data-h]"); if (c){ const sc = document.getElementById("tlscroll"); return {el:c, d:(sc && sc.dataset.d) || S.cal.date, h:c.dataset.h}; }
    c = el.closest(".dcalpg .wgc.head[data-v],.dcalpg .mcell[data-v],.cside .mcd[data-v]"); if (c) return {el:c, d:c.dataset.v, h:null};
    return null; };
  const start = () => { const r = st.el.getBoundingClientRect(), gh = st.el.cloneNode(true); gh.className += " cghost"; gh.removeAttribute("data-act"); gh.style.width = Math.min(r.width, 260) + "px"; document.body.appendChild(gh);
    st.gh = gh; st.on = true; st.el.classList.add("cdragging"); document.body.classList.add("cdrag-on"); if (st.touch && navigator.vibrate) try { navigator.vibrate(10); } catch {} move(st.x, st.y); };
  const move = (x, y) => { st.gh.style.transform = `translate(${x + 8}px,${y - 14}px)`; const tg = target(x, y); document.querySelectorAll(".cdrop").forEach(e => { if (!tg || e !== tg.el) e.classList.remove("cdrop"); }); if (tg) tg.el.classList.add("cdrop"); };
  const toMin = tm => { const [h, m] = tm.split(":").map(Number); return h * 60 + m; };
  const drop = (x, y) => { const tg = target(x, y), id = st.id; if (!tg || !/^\d{4}-\d{2}-\d{2}$/.test(tg.d)) return; const o = S.mine[id]; if (!o || !S.canWrite) return;
    const tm = tg.h == null ? null : tg.h === "" ? "" : `${pad(+tg.h % 24)}:00`;
    let n;
    if (o.kind === "dump"){ if (tg.d < today()){ toast("지난 날로는 옮길 수 없어요"); return; } /* 브레인 덤프 → 그 날짜(·시간)의 미션 만들기 창 */
      S.drafts["ta-name"] = o.text; openSheet({type:"taskadd", lv:"normal", due:tg.d, time:tm || "", period:"", projectId:null, dumpId:id, evOK:true, ev:false, edate:tg.d, allday:false}); return; } /* 위의 미션/일정 칩으로 고른다 */
    if (o.kind === "event"){ const span = Math.round((pd(evEDate(o)) - pd(o.date)) / DAY), mn = evMins(o); n = {...o, date:tg.d}; if (o.edate) n.edate = addD(tg.d, span);
      if (tm === "") { n.time = ""; n.etime = ""; delete n.dur; } else if (tm){ n.time = tm; if (o.etime || o.dur) { n.etime = mn ? addMin(tm, mn) : o.etime; delete n.dur; } }
      if (n.date === o.date && (n.time || "") === (o.time || "")) return; }
    else { if (o.done){ toast("끝낸 미션은 옮길 수 없어요"); return; } if (tg.d < today()){ toast("지난 날로는 옮길 수 없어요"); return; }
      const dur = o.time && o.etime ? toMin(o.etime) - toMin(o.time) : 0; n = {...o, due:tg.d, period:""}; delete n.origDue;
      if (tm === "") { n.time = ""; n.etime = ""; } else if (tm){ n.time = tm; n.etime = dur > 0 ? addMin(tm, dur) : ""; }
      if (n.due === o.due && (n.time || "") === (o.time || "") && !o.origDue) return; }
    S.mine[id] = n; MINE_KEY = null; schedule(); run(() => api.putMine(id, n), () => toast("옮겼어요")); };
  document.addEventListener("pointerdown", e => { if (e.button > 0 || S.view.name !== "cal" || S.compose) return; const el = e.target.closest && e.target.closest(SEL);
    if (!el || e.target.closest("button,a,input")) return; clear();
    st = {el, id:el.dataset.id, x:e.clientX, y:e.clientY, touch:e.pointerType !== "mouse", on:false};
    if (!st.touch) e.preventDefault(); /* 마우스로 끌 때 글자가 선택되지 않게 */
    if (st.touch) st.t = setTimeout(() => { if (st && !st.on) start(); }, 450); });
  document.addEventListener("pointermove", e => { if (!st) return; const d = Math.hypot(e.clientX - st.x, e.clientY - st.y);
    if (!st.on){ if (st.touch){ if (d > 8) clear(); return; } if (d < 6) return; start(); }
    st.x = e.clientX; st.y = e.clientY; move(e.clientX, e.clientY); });
  document.addEventListener("touchmove", e => { if (st && st.on) e.preventDefault(); }, {passive:false});
  document.addEventListener("pointerup", e => { if (!st) return; const on = st.on; if (on){ S._reoJust = Date.now(); try { drop(e.clientX, e.clientY); } catch (_) {} } clear(); });
  document.addEventListener("pointercancel", clear);
  document.addEventListener("contextmenu", e => { if (S.view.name === "cal" && e.target.closest && e.target.closest(SEL) && e.pointerType !== "mouse" && (st || matchMedia("(pointer:coarse)").matches)) e.preventDefault(); });
})();
/* 학습 보드: 카드를 길게 눌러 다른 칸으로 옮기면 상태가 바뀐다 */
(() => { let t = null, p0 = null, drag = null, over = null;
  const clear = () => { if (t){ clearTimeout(t); t = null; } };
  const drop = () => { if (!drag) return; drag.g.remove(); drag.c.classList.remove("kdrag"); if (over) over.classList.remove("kover"); const d = drag; drag = null; over = null; return d; };
  document.addEventListener("pointerdown", e => { const c = e.target.closest && e.target.closest("[data-kmove] .kbc"); if (!c || e.button > 0 || !S.canWrite) return;
    p0 = {x:e.clientX, y:e.clientY}; clear();
    t = setTimeout(() => { t = null; const r = c.getBoundingClientRect(), g = c.cloneNode(true); g.className = "kbc kghost"; g.removeAttribute("data-act");
      g.style.cssText = `width:${r.width}px;left:${r.left}px;top:${r.top}px`; document.body.appendChild(g); c.classList.add("kdrag");
      drag = {c, g, id:c.dataset.id, dx:p0.x - r.left, dy:p0.y - r.top}; try { navigator.vibrate && navigator.vibrate(12); } catch {} }, 350); });
  document.addEventListener("pointermove", e => { if (t && p0 && Math.hypot(e.clientX - p0.x, e.clientY - p0.y) > 8) clear(); if (!drag) return;
    drag.g.style.left = (e.clientX - drag.dx) + "px"; drag.g.style.top = (e.clientY - drag.dy) + "px";
    const el = document.elementFromPoint(e.clientX, e.clientY), col = el && el.closest && el.closest("[data-kmove] .kcol"); if (col !== over){ if (over) over.classList.remove("kover"); over = col; if (col) col.classList.add("kover"); } });
  document.addEventListener("touchmove", e => { if (drag) e.preventDefault(); }, {passive:false});
  document.addEventListener("pointerup", () => { clear(); const col = over, d = drop(); if (!d) return; S._reoJust = Date.now(); if (!col) return;
    const n = S.mine[d.id]; if (!n) return; const {f} = ntN(n), st = col.dataset.st || undefined; if ((f.status || undefined) === st || (!LN_ST.includes(f.status) && !st)) return;
    const was = noteComplete(S, n), nf = {...f}; if (st) nf.status = st; else delete nf.status;
    run(() => api.putMine(n.id, {...n, cat:"learn", f:nf, updatedAt:Date.now()}), r => { toast(!was && noteComplete(S, S.mine[n.id]) && r && r.xp > 0 ? "학습 완성!" : `「${st || "상태 없음"}」 칸으로 옮겼어요`); }); });
  document.addEventListener("pointercancel", () => { clear(); drop(); });
  document.addEventListener("contextmenu", e => { if (e.target.closest && e.target.closest("[data-kmove] .kbc")) e.preventDefault(); });
})();
/* 보기 메뉴도 바깥을 누르면 닫는다 */
document.addEventListener("click", e => { if (!e.isTrusted || !S.ntVOpen || (e.target.closest && e.target.closest(".ntvw"))) return; S.ntVOpen = false; e.stopPropagation(); e.preventDefault(); schedule(); }, true);
/* ⋯ 메뉴(카드·작성 화면)는 바깥을 누르면 닫는다. 닫기만 하고 그 클릭은 넘기지 않는다 */
document.addEventListener("click", e => { const inside = e.target.closest && e.target.closest(".ntmw"); if (!e.isTrusted) return;
  if (inside){ if (e.target.closest(".ntdd")){ S.ntMenuOpen = null; if (S.compose && (S.compose.type === "note" || S.compose.type === "diary")) S.compose.menu = false; } return; } /* 삭제를 누르면 메뉴는 닫고 확인 창으로 */
  if (S.ntMenuOpen && !(e.target.closest && e.target.closest("#overlay"))){ S.ntMenuOpen = null; S.armed = null; e.stopPropagation(); e.preventDefault(); schedule(); return; }
  const c = S.compose; if (c && c.menu && (c.type === "note" || c.type === "diary")){ c.menu = false; S.armed = null; e.stopPropagation(); e.preventDefault(); if (c.type === "note") preserveSheetDrafts(); renderSheet(); } }, true);
/* 스토리 사진 크게 보기(2026-12-26): 자세히 보기에서 사진을 한 번 누르면 화면 가득. 누르면 2배 확대/원래대로, 좌우로 밀거나 < > 로 넘기기, X·바깥·Esc로 닫기 */
function photoViewer(pid, i0){ const p = S.feed[pid]; if (!p) return; const n = p.imgs || 0; if (!n) return;
  const srcs = Array.from({length:n}, (_, i) => mediaSrc(imgKey(p, i))).filter(Boolean); if (!srcs.length) return;
  let i = Math.min(Math.max(i0 || 0, 0), srcs.length - 1), zoom = false, sx = null;
  const v = document.createElement("div"); v.className = "pview"; v.setAttribute("role", "dialog"); v.setAttribute("aria-label", "사진 크게 보기");
  const X = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>', ar = d => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const draw = () => { v.innerHTML = `<button class="pvx" data-pv="x" aria-label="닫기">${X}</button><div class="pvimg"><img src="${esc(srcs[i])}" alt="" draggable="false" class="${zoom ? "z" : ""}"></div>${srcs.length > 1 ? `<button class="pvar l" data-pv="p" aria-label="이전 사진"${i ? "" : " disabled"}>${ar("M15 5l-7 7 7 7")}</button><button class="pvar r" data-pv="n" aria-label="다음 사진"${i < srcs.length - 1 ? "" : " disabled"}>${ar("M9 5l7 7-7 7")}</button><span class="pvn num">${i + 1} / ${srcs.length}</span>` : ""}`; };
  let hist = false; /* 뒤로가기를 누르면 크게 보기만 닫는다(기록을 하나 쌓아 둠) */
  const close = fromPop => { if (!v.isConnected) return; v.remove(); document.removeEventListener("keydown", key, true); PV_CLOSE = null; if (hist && !fromPop){ hist = false; try { popSkip = true; history.back(); } catch(e){ popSkip = false; } } };
  const go = d => { const j = i + d; if (j < 0 || j >= srcs.length) return; i = j; zoom = false; draw(); };
  const key = e => { if (e.key === "Escape"){ e.stopPropagation(); close(); } else if (e.key === "ArrowLeft") go(-1); else if (e.key === "ArrowRight") go(1); };
  v.addEventListener("click", e => { const b = e.target.closest("[data-pv]"); if (b){ const a = b.dataset.pv; if (a === "x") close(); else go(a === "p" ? -1 : 1); return; }
    const im = e.target.closest("img"); if (im){ const r = im.getBoundingClientRect(); im.style.transformOrigin = `${((e.clientX - r.left) / r.width * 100).toFixed(1)}% ${((e.clientY - r.top) / r.height * 100).toFixed(1)}%`; zoom = !zoom; im.classList.toggle("z", zoom); return; }
    close(); });
  v.addEventListener("pointerdown", e => { sx = zoom ? null : e.clientX; });
  v.addEventListener("pointerup", e => { if (sx === null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 50){ e.preventDefault(); go(dx < 0 ? 1 : -1); } });
  document.addEventListener("keydown", key, true); draw(); document.body.appendChild(v); PV_CLOSE = close;
  try { if (history && history.pushState){ history.pushState({qpv:1}, ""); hist = true; } } catch(e){} }
let PV_CLOSE = null;
document.addEventListener("click", e => {
  const dt = e.target.closest("[data-dt]");
  if (dt && !e.target.closest("button")){
    const key = dt.dataset.dt;
    if (tapT && tapKey === key){ clearTimeout(tapT); tapT = null; const p = S.feed[key];
      if (canAct() && p && p.author !== S.me){ if (!liked(p)) run(() => api.like(key, true)); burstAt(dt); } return; }
    tapKey = key; const openKey = dt.dataset.open, pim = e.target.closest(".media .pimg"); tapT = setTimeout(() => { tapT = null; if (pim) photoViewer(key, [...pim.parentElement.children].indexOf(pim)); else if (openKey) openPost(openKey); }, 280); return; /* 사진을 누르면 목록에서도 바로 크게 보기(2026-12-26) */
  }
  if (e.target.closest("a.ntlink")) return;
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, pid = b.dataset.p, u = b.dataset.u, id = b.dataset.id, c = S.compose;
  const CONF = {pdel:1, tdel:1, hdel:1, delpost:1, rdel:1, block:1, ldel:1, rolldel:1, "nt-del":1, "dr-del":1, "bd-del":1, "bd-rm":1, rdelreply:1};
  if (CONF[a] && !b.dataset.confirmed){ e.stopPropagation();
    const sp = a === "pdel" && isProj(S.projects[pid]);
    const key = {pdel:"px"+pid, tdel:"td"+(c && c.id), hdel:"hd"+(c && c.id), delpost:"dp"+pid, rdel:"rd"+(c && c.id), block:"bl"+u, ldel:"ld"+id, rolldel:"rolldel", "nt-del":"nd"+id, "dr-del":"dd"+(c && c.edit), "bd-del":"bd"+id, "bd-rm":"bx"+id, rdelreply:"rx"+b.dataset.c}[a];
    const msg = {pdel:sp ? ["스테이지를 삭제할까요?", "연결된 미션도 함께 삭제돼요."] : ["메인 퀘스트를 삭제할까요?", "아래 스테이지와 연결된 미션도 함께 삭제돼요."], tdel:["미션을 삭제할까요?", ""], hdel:["일일 퀘스트를 삭제할까요?", "지금까지 쌓은 연속 기록도 함께 사라져요."], delpost:["스토리를 삭제할까요?", "좋아요와 답글도 함께 삭제돼요."], rdel:["보상을 삭제할까요?", ""], block:["이 사람을 차단할까요?", "이 사람의 스토리와 답글이 모두 안 보여요."], rolldel:[`지난 미션 ${mineOf("mission").filter(m => !m.done && m.origDue && m.origDue < today() && m.due === today()).length}개를 삭제할까요?`, "오늘로 넘어온 미션만 삭제돼요. 되돌릴 수 없어요."], ldel:["저널을 삭제할까요?", diaryPost(id) ? "커뮤니티에 공유한 스토리도 함께 삭제돼요." : ""],
      "nt-del":["자료를 삭제할까요?", "첨부한 파일도 함께 삭제돼요. 되돌릴 수 없어요."], "dr-del":["서랍을 삭제할까요?", "서랍 안의 자료는 메모 서랍으로 옮겨져요."],
      "bd-del":["이 생각을 삭제할까요?", "되돌릴 수 없어요."], "bd-rm":["이 생각을 삭제할까요?", "되돌릴 수 없어요."], rdelreply:["답글을 삭제할까요?", "삭제한 답글은 되돌릴 수 없어요."]}[a];
    if (c && (c.type === "note" || c.type === "diary")) preserveSheetDrafts(); S.pend = {key, data:{...b.dataset}}; S.parentSheet = c || null; S.compose = {type:"confirm", t:msg[0], d:msg[1], ok:a === "block" ? "차단" : "삭제"}; renderSheet(); return; }
  switch (a){
    case "preview-login": if (hasProfile()){ entryScreen = null; S.compose = null; $('#overlay').innerHTML = ''; go('dash'); schedule(); scrollTo(0,0); return; } /* 이미 프로필이 있으면 바로 들어간다 */
    case "preview-kakao": entryScreen = 'character'; S.compose = null; $('#overlay').innerHTML = ''; schedule(); scrollTo(0,0); if (!TRIAL) toast(a === 'preview-kakao' ? '실제 카카오 가입은 연결되지 않았어요. 프로필 만들기를 미리 볼 수 있어요.' : '인증 없이 프로필 만들기로 이동했어요.'); return;
    case "cfchk": if (c && c.chk){ c.chk.on = !c.chk.on; renderSheet(); } return;
    case "cfok": { if (c && c.cb){ const cb = c.cb, chk = c.chk && c.chk.on; S.compose = S.parentSheet; S.parentSheet = null; renderSheet(); cb(chk); return; } const P = S.pend; S.pend = null; S.compose = S.parentSheet; S.parentSheet = null; renderSheet(); if (!P) return; S.armed = P.key;
      const fb = document.createElement("button"); fb.hidden = true; Object.assign(fb.dataset, P.data, {confirmed:"1"}); document.body.appendChild(fb); fb.click(); fb.remove(); return; }
    case "cfno": closeSheet(); return;
    case "cfalt": { const cb = c && c.altCb; S.compose = S.parentSheet; S.parentSheet = null; renderSheet(); if (cb) cb(); return; }
    case "back": if (S.fromDash && S.fromDash === S.view.name){ S.fromDash = null; if (history.length > 1) history.back(); else go("dash"); return; } /* 대시보드 제목(퀘스트·캘린더)으로 들어왔으면 대시보드로 */
      if (S.vstack && S.vstack.length){ if (HS){ HS.back(); return; } S.view = S.vstack.pop(); schedule(); scrollTo(0,0); return; } history.length > 1 ? history.back() : go("today"); return;
    case "go": go(b.dataset.v); return;
    case "feednew": S.feedFreeze = null; render(); try { window.scrollTo(0, 0); } catch (e2) {} return;
    case "drawer": drawer(!document.body.classList.contains("drawer")); return;
    case "drawer-x": drawer(false); return;
    case "navgo": closeSheet(); document.body.classList.remove("drawer"); go(b.dataset.v); return;
    case "navedit": openSheet({type:"navedit"}); return;
    case "nav-tab": c.pc = b.dataset.v === "1"; renderSheet(); return;
    case "nav-mv": { const pc = !!c.pc, o = navOrder(pc), i = o.indexOf(b.dataset.v), j = i + +b.dataset.d; if (i < 0 || j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; navPut(NAVK(pc), o); renderNav(); renderSheet(); return; }
    case "nav-hide": { const pc = !!c.pc, h = b.dataset.v, hd = navHidden(pc); if (!Object.hasOwn(NAV, h) || h === "#dash") return; hd.has(h) ? hd.delete(h) : hd.add(h); navPut(NAVH(pc), [...hd]); renderNav(); renderSheet(); return; }
    case "nav-reset": navPut(NAVK(!!c.pc), []); renderNav(); renderSheet(); return;
    case "bkexp": if (c && (c.type === "bknudge" || c.type === "bkask")) closeSheet(); return;
    case "bkexp-ask": openSheet({type:"bkask"}); return;
    case "bkreset-ask": delete S.drafts["rs-word"]; openSheet({type:"resetask"}); return;
    case "bkreset": if (c && c.type === "resetask") closeSheet(); return;
    case "fg-off": LS.set("fgOff", 1); saveSet({fgOff:true}); break;
    case "tour-again": go("dash"); setTimeout(tourStart, 500); return;
    case "tour-next": tourGo(1); return;
    case "tour-prev": tourGo(-1); return;
    case "tour-skip": tourEnd(); return;
    case "fg-on": LS.set("fgOff", 0); saveSet({fgOff:false}); S.fgOpen = true; go("dash"); toast("시작 가이드를 다시 보여 드려요"); return;
    case "inphoto": choosePhotos(true, list => { S.inPhotos = (S.inPhotos || []).concat(list).slice(0, MAX_IMGS); schedule(); }); return;
    case "inunphoto": S.inPhotos.splice(+b.dataset.i, 1); break;
    case "inref": S.inRef = b.dataset.v || null; if (S.compose && S.compose.type === "qpick") closeSheet(); break;
    case "qpick": openSheet({type:"qpick"}); return;
    case "qpsub": c.sub = b.dataset.v || null; renderSheet(); return;
    case "tqpick": preserveSheetDrafts(); c.qp = {kind:"tq", m:b.dataset.m || "", sub:null}; renderSheet(); return;
    case "ppick": preserveSheetDrafts(); c.qp = {kind:"pp"}; renderSheet(); return;
    case "ppset": preserveSheetDrafts(); c.parentId = b.dataset.v; c.qp = null; renderSheet(); return;
    case "qpclose": preserveSheetDrafts(); c.qp = null; renderSheet(); return;
    case "tqset": { preserveSheetDrafts(); const m = (c.qp || {}).m; if (m === "ref") c.ref = b.dataset.v ? {type:"project", id:b.dataset.v, label:S.projects[b.dataset.v].title} : null; else { c.projectId = b.dataset.v || null; if (c.projectId && (c.type === "taskadd" || c.type === "tedit")){ const au = areaUp(c.projectId); if (au.length) c.area = au.slice(0, 2); } }
      /* 미션: 스테이지가 있는 메인 퀘스트를 고르면 창을 닫지 않고 그 스테이지를 펼친다(메인에 그대로 연결해도 된다) */
      const g0 = c.projectId && S.projects[c.projectId], hasSt = g0 && !g0.parentId && m !== "ref" && m !== "main" && ["taskadd","tedit","add"].includes(c.type) && subsOf(g0.id).some(x => x.status !== "done" && !isCx(x) && !isPlanned(x));
      c.qp = hasSt && !(c.qp || {}).drillPick ? {...c.qp, sub:g0.id} : null; renderSheet(); return; }
    case "tqclear": c.projectId = null; renderSheet(); return;
    case "tqsub": if (c.qp) c.qp.sub = b.dataset.v || ""; renderSheet(); return;
    case "inpost": { const text = ($("#ps-text").value||"").trim(), ph = S.inPhotos || []; let value;
      const vEl = $("#ps-val"); if (vEl && vEl.value.trim()){ value = parseNum(vEl.value); if (value == null){ toast("숫자만 넣어 주세요"); return; } }
      if (!text && !ph.length && value === undefined){ toast("내용을 적어 주세요"); $("#ps-text").focus(); return; }
      const qq = S.inRef && S.inRef.startsWith("q:") && S.mine[S.inRef.slice(2)], g = !qq && S.inRef && S.projects[S.inRef], post = {ref:qq ? habitSnap(qq) : g ? {type:"project", id:g.id, label:g.title} : null, text, mood:null}, only = !!S.inOnlyMe; if (only) post.onlyMe = true;
      if (value !== undefined && g) post.value = value;
      run(() => api.addPost(post, ph), () => { const np = ph.length; delete S.drafts["ps-text"]; delete S.drafts["ps-val"]; S.inPhotos = []; S.inRef = null; S.inOnlyMe = false; toast(only ? "비공개 스토리로 남겼어요" : community && np ? `스토리를 올렸어요 · 사진 ${np}장을 올리는 중이에요` : "스토리를 공유했어요"); if (S.view.name === "write") go(only ? "me" : "feed"); }); return; }
    case "inonly": S.inOnlyMe = !S.inOnlyMe; break;
    case "dstory": S.profTab = "posts"; if (!u){ go("me"); return; } render(); { const w = $(".segwrap"); if (w) scrollTo({top:Math.max(0, w.getBoundingClientRect().top + scrollY - 70), behavior:"smooth"}); } return;
    case "flist": openSheet({type:"flist", kind:b.dataset.v, uid:u || S.me}); return;
    case "wdlogs": openSheet({type:"logs"}); return;
    case "wdgs": { const g = $(".wd-goals .wd-ggrid"); if (g) g.scrollBy({left:+b.dataset.v * ((g.firstElementChild || {}).offsetWidth + 16 || 316), behavior:"smooth"}); return; }
    case "navtog": S.navMini = !S.navMini; LS.set("navMini", S.navMini); renderNav(); return;
    case "cvpick": { const sv = () => document.querySelectorAll(".sheet input[id], .sheet textarea[id]").forEach(el => { if (el.type !== "checkbox") S.drafts[el.id] = el.value; }); sv();
      choosePhotos(false, async list => { if (!S.compose) return; S.compose.cover = await shrinkImg(list[0], 1000, 170000); S.compose.cvMenu = false; S.compose.pos = ""; renderSheet(); }); return; }
    case "cvmenu": c.cvMenu = !c.cvMenu; renderSheet(); return;
    case "cvzoom": { cvSetZoom(document.querySelector(".cvbox.adj"), null, +b.dataset.v); return; }
    case "cvadj": { const bx = document.querySelector(".cvbox.adj"); if (bx) c.pos = bx.dataset.pos + (+bx.dataset.zoom > 1 ? " " + (+bx.dataset.zoom) : ""); c.cvAdj = !c.cvAdj; c.cvMenu = false; document.querySelectorAll(".sheet input[id], .sheet textarea[id]").forEach(el => { if (el.type !== "checkbox") S.drafts[el.id] = el.value; }); renderSheet(); return; }
    case "cvdel": { c.cvMenu = false; c.pos = ""; document.querySelectorAll(".sheet input[id], .sheet textarea[id]").forEach(el => { if (el.type !== "checkbox") S.drafts[el.id] = el.value; }); c.cover = ""; renderSheet(); return; }
    case "ptabhelp": openSheet({type:"ptabhelp", mine:!!b.dataset.v}); return;
    case "pqtab": S.pqTab = b.dataset.t; break;
    case "qtab": S.qTab = b.dataset.t; LS.set("qTab", S.qTab); scrollTo(0,0); break;
    case "calf": { const F = calF(), k = b.dataset.v; if (!(k in F)) return; F[k] = !F[k]; acctPut("calF", F); break; }
    case "cmode": S.cal.mode = b.dataset.v; S.tlTop = S.wgTop = null; S.yCenter = true; break;
    case "cstep": { const C = S.cal, n = +b.dataset.v, d = pd(C.date); C.mm = null;
      if (C.mode === "day") C.date = addD(C.date, n); else if (C.mode === "week") C.date = addD(C.date, 7*n);
      else if (C.mode === "month"){ d.setDate(1); d.setMonth(d.getMonth()+n); C.date = dk(d.getTime()); } else { d.setFullYear(d.getFullYear()+n); C.date = dk(d.getTime()); } break; }
    case "ctoday": S.cal.date = today(); S.cal.mm = null; S.tlTop = S.wgTop = null; S.yCenter = true; break;
    case "cpick": S.cal.date = b.dataset.v; S.cal.mm = null; if (b.dataset.m) S.cal.mode = b.dataset.m; S.tlTop = S.wgTop = null; break;
    case "setpriv": { const pr = !prof(S.me).private;
      if (!pr && b.dataset.ok !== "1"){ const fb = document.createElement("button"); fb.dataset.act = "setpriv"; fb.dataset.ok = "1"; fb.hidden = true;
        ask({t:"계정을 공개로 바꿀까요?", d:"계정을 공개하면 이름, 프로필 사진, 공유한 스토리가 다른 이용자의 피드에 보일 수 있고, 랭킹에 오를 수 있어요.", ok:"공개로 바꾸기", safe:true}, () => { document.body.appendChild(fb); fb.click(); fb.remove(); }); return; }
      run(() => api.saveProfile({private:pr}), () => toast(pr ? "계정을 비공개로 바꿨어요" : "계정을 공개로 바꿨어요")); return; }
    case "acct-logout": if (account) account.signOut().catch(e => toast(esc(e.message || "로그아웃하지 못했어요"))); return;
    case "acct-delete": if (account) ask({t:"정말 탈퇴할까요?", d:"계정과 서버에 저장된 모든 기록(프로필, 퀘스트, 미션, 저널, 자료실, 상점)이 지워지고 되돌릴 수 없어요. 필요하면 먼저 설정 → 기록 파일로 저장으로 내려받아 두세요. 이것은 ‘기록 전체 삭제’와 달라요. 탈퇴하면 같은 이메일로도 기존 기록을 되살릴 수 없어요.", ok:"탈퇴하기"}, () => { toast("탈퇴를 처리하고 있어요…", 20000); account.deleteAccount().catch(e => toast(esc(e.message || "탈퇴하지 못했어요. 잠시 후 다시 시도해 주세요."))); }); return;
    case "dpane": { if (!["daily", "mission", "journal"].includes(b.dataset.v)) return; S.dashPane = b.dataset.v; render(); return; }
    case "cdaystep": { const v = b.dataset.v; if (activityDate(v) !== v || v >= today()) return; S.view = {name:"calday", date:v}; rememberView(S.view, "#calday"); render(); window.scrollTo?.(0, 0); return; }
    case "calside": LS.set("calside", !LS.get("calside", false)); schedule(); return;
    case "mcday": { const v = b.dataset.v; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return; if (S.cal.mode !== "week") S.cal.mode = "day"; /* 주 보기에서는 그 날짜의 주로 옮긴다 */ S.cal.date = v; S.cal.mm = null; S.tlTop = null; schedule(); return; }
    case "mcnav": { const base = (S.cal.mm || String(S.cal.date || today()).slice(0, 7)).split("-").map(Number), x = new Date(base[0], base[1] - 1 + (+b.dataset.v), 1); S.cal.mm = `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2, "0")}`; schedule(); return; }
    case "cdate": { const v = b.dataset.v; if (activityDate(v) !== v) return;
      if (S.view.name === "cal" && S.cal && S.cal.mode !== "day" && v >= today() && !navPC()){ S.cal.date = v; break; } /* 캘린더 메뉴 주·월 보기(폰): 오늘·앞날은 날짜만 고른다. PC는 그날 일 보기로. 지난 날은 기록 화면 */
      if (v < today()){ push({name:"calday", date:v}, "#calday"); return; } /* 지난 날: 그날의 모든 기록 화면 */
      /* 오늘·앞으로의 날: 캘린더 일 보기로 바꾸고 캘린더 자리를 지킨다 */
      S.cal.mode = "day"; S.cal.date = v; S.tlTop = S.wgTop = null; if (S.view.name === "dash") S.toCal = true; else scrollTo(0,0); break; }
    case "journal-view": { const d = S.mine[id]; if (d?.kind === 'diary' && isOwnPrivateEntry(d,S.me)) openSheet({type:'journal-detail',id}); return; }
    case "day-post": if (S.feed[pid]?.author === S.me){ closeSheet(); openPost(pid); } return;
    case "day-project": if (S.projects[pid]?.owner === S.me){ closeSheet(); openGoal(pid); } return;
    case "dopen": S.openDiary = S.openDiary === id ? null : id; if (S.compose && S.compose.type === "logs") renderSheet(); break;
    case "theme": LS.set("theme", b.dataset.v); applyTheme(); break;
    case "accent": { const v = b.dataset.v; if (!ACCENTS.some(x => x[0] === v)) return; acctPut("accent", v); applyAccent(); break; }
    case "pushtog": { const st = getSet(); run(() => api.putMine("settings", {kind:"settings", ...st, push:!st.push})); return; }
    case "setn": { const st = getSet(); st.notif[b.dataset.k] = !st.notif[b.dataset.k]; run(() => api.putMine("settings", {kind:"settings", ...st})); return; }
    case "block": { if (S.armed !== "bl"+u){ arm("bl"+u); if (S.compose) renderSheet(); return; } S.armed = null; const st = getSet(); if (S.compose && (S.compose.type === "pmenu" || S.compose.type === "umenu" || S.compose.type === "rmenu")) closeSheet();
      run(async () => { await api.putMine("settings", {kind:"settings", ...st, blocked:[...new Set([...st.blocked, u])]}); if (isFollowing(S.me, u)) await api.follow(u, false); }, () => toast(`${esc(nameOf(u))}님을 차단했어요`)); return; }
    case "umenu": { const R = b.getBoundingClientRect(); openSheet({type:"umenu", u, rect:{top:R.top, bottom:R.bottom, right:R.right}}); return; }
    case "ureport": case "preport": closeSheet(); openSheet({type:"report", kind:a === "preport" ? "post" : "user", id:a === "preport" ? pid : u}); return;
    case "reditreply": closeSheet(); delete S.drafts["re-text"]; openSheet({type:"replyedit", rid:b.dataset.c}); return;
    case "submit-replyedit": { const text = ($("#re-text").value||"").trim(); if (!text){ toast("답글을 적어 주세요"); return; } const rid = c.rid;
      if (!S.replies[rid] || S.replies[rid].text === text){ closeSheet(); return; }
      run(() => api.editReply(rid, text), () => { delete S.drafts["re-text"]; closeSheet(); toast("답글을 수정했어요"); }); return; }
    case "pmore": S.openPosts = {...(S.openPosts || {}), [pid]:true}; schedule(); return;
    case "rdelreply": { const rid = b.dataset.c; if (S.armed !== "rx"+rid){ arm("rx"+rid); renderSheet(); return; } S.armed = null;
      run(() => api.delReply(rid), () => { closeSheet(); toast("답글을 삭제했어요"); }); return; }
    case "rreport": closeSheet(); openSheet({type:"report", kind:"reply", id:b.dataset.c}); return;
    case "rp-reason": if (c && c.type === "report"){ c.reason = b.dataset.v; c.err = ""; preserveSheetDrafts && preserveSheetDrafts(); renderSheet(); } return;
    case "rp-send": { if (!c || c.type !== "report") return; if (!c.reason){ c.err = "신고 사유를 하나 골라 주세요."; renderSheet(); return; }
      const R = REPORT_REASONS.find(x => x[0] === c.reason), extra = c.reason === "etc" ? (($("#rp-text") || {}).value || "").trim().slice(0, 500) : "";
      /* 처리할 때 원문이 바뀌거나 지워져도 볼 수 있게, 신고 당시 대상 내용 일부를 함께 남긴다 */
      const t = c.kind === "post" ? S.feed[c.id] : c.kind === "reply" ? S.replies[c.id] : null, snap = t ? String(t.text || "").replace(/\s+/g, " ").slice(0, 160) : c.kind === "user" ? nameOf(c.id) : "";
      const reason = `${R[1]}${extra ? `: ${extra}` : ""}${snap ? ` | 신고 당시: ${snap}` : ""}`.slice(0, 500), kind = c.kind, id = c.id;
      const done = () => { closeSheet(); toast(`신고가 접수됐어요. 검토 후 필요하면 조치하고, 처리 결과는 알림 또는 문의 회신으로 알려 드릴게요.${kind === "post" ? ` <button class="btn xs" data-act="phide" data-p="${esc(id)}">이 글 숨기기</button>` : ""}`, 6000); };
      if (!community) return done(); c.busy = true; renderSheet();
      community.report(kind, id, reason).then(done, e => { c.busy = false; renderSheet(); toast(esc(e.message || "신고하지 못했어요. 잠시 후 다시 시도해 주세요.")); }); return; }
    case "freq-ok": case "freq-no": { if (!community) return; const ok = a === "freq-ok";
      community[ok ? "accept" : "reject"](u).then(() => { S.followReqs = (S.followReqs || []).filter(x => x.uid !== u); toast(ok ? "팔로우 요청을 수락했어요" : "팔로우 요청을 거절했어요"); schedule(); community.refresh(); }, e => toast(esc(e.message || "처리하지 못했어요"))); return; }
    case "unblock": { if (S.compose && S.compose.type === "umenu") closeSheet(); const st = getSet(); run(() => api.putMine("settings", {kind:"settings", ...st, blocked:st.blocked.filter(x => x !== u)}), () => toast("차단을 해제했어요")); return; }
    case "unhide": { const st = getSet(); st.hidden.splice(+b.dataset.i, 1); run(() => api.putMine("settings", {kind:"settings", ...st})); return; }
    case "tfold": { const l = LS.get("tfold", []), k = b.dataset.k; LS.set("tfold", l.includes(k) ? l.filter(x => x !== k) : [...l, k]); break; }
    case "toggle": { const m = {habits:"openHabits", later:"openLater", done:"openDone", ach:"openAch", blk:"openBlk", subdone:"openSubDone", buys:"openBuys", tdone:"openTDone", bdall:"bdAll"}[b.dataset.k]; S[m] = !S[m]; break; }
    case "compose": if (pid && S.projects[pid]){
        // 오늘 수치를 기록했다면 스토리에 그 값을 미리 넣어 둔다(지울 수 있음).
        const logs = ((S.mine["ml-" + pid] || {}).logs || []).filter(l => koreaDate(l.at) === today()), lt = logs[logs.length - 1];
        if (lt && S.projects[pid].metric) S.drafts["po-val"] = String(lt.v); else delete S.drafts["po-val"];
        openCompose({ref:{type:"project", id:pid, label:S.projects[pid].title}, fixed:true}); } else openCompose(); return;
    case "sheet": { if (!S.canWrite) return; if (!hasProfile() && b.dataset.k !== "profile"){ toast("먼저 프로필을 만들어 주세요"); return; }
      const k = b.dataset.k; if (k === "post") return openCompose();
      if (k === "add" && b.dataset.v === "daily"){ const base0 = {type:"add", kind:"daily", more:true, lv:"normal", hlv:"easy", days:[0,1,2,3,4,5,6], rpt:"", due:"", period:"", projectId:pid && S.projects[pid] && !S.projects[pid].parentId ? pid : null, parentId:null, unit:null, area:[]}; return openSheet(base0); }
      if (k === "sub") return openSheet({type:"add", kind:"sub", more:true, lv:"normal", hlv:"easy", days:[0,1,2,3,4,5,6], due:"", period:"", projectId:null, parentId:pid || null, unit:null, area:[]});
      if (k === "profile"){ S.swatch = prof(S.me).color || S.swatch; delete S.drafts["ep-nick"]; delete S.drafts["ep-bio"]; } /* Q-M12: 열 때마다 저장된 값으로 다시 채운다 */
       if (k === "reward"){delete S.drafts["rw-name"];delete S.drafts['rw-cost'];}
      if (k === "diary"){ const d = S.mine["d-"+today()]; S.planner = {cond:d ? d.cond : 70, emo:d ? d.emo : null, share:d ? !!diaryPost(d.id) : false, date:today(), edit:!!d, ro:false}; S.drafts["pl-text"] = d ? d.text : (S.drafts["pl-text"] || ""); }
       const base = {add:{kind:b.dataset.v || "once", more:b.dataset.v === "big" || b.dataset.v === "sub" || !!pid, lv:"normal", hlv:"easy", days:[0,1,2,3,4,5,6], due:b.dataset.d != null ? b.dataset.d : (!b.dataset.v || b.dataset.v === "once" ? today() : ""), period:b.dataset.per || "", projectId:pid || null, parentId:pid || null, unit:null}, mission:{today:true, projectId:null, lv:"normal"}, quest:{days:[0,1,2,3,4,5,6], lv:"easy"}, project:{unit:null}, sub:{parentId:pid || (S.view.name === "project" && S.projects[S.view.pid] && !S.projects[S.view.pid].parentId ? S.view.pid : null)}, reward:{cost:"", repeat:"repeat", rt:b.dataset.v === "get" ? "get" : "do"}, profile:{}}[k] || {};
      openSheet({type:k, ...base}); return; }
    case "sheet-bg": if (c && c.required) return; if (bgTap(e, b) && !(c && (c._dp === "end" || c._rp || ["add","plan","taskadd","diary","note","drawers","ntsend","fview"].includes(c.type)))) closeSheet(); return; /* 바깥을 누르면 닫는다. 단 안에서 누르고 바깥에서 뗀 건(글자 고르기·끌기) 닫지 않는다(2026-12-26) */
    case "qsbg": if (bgTap(e, b)){ const x = b.querySelector(".qshd [data-act]"); if (x) x.click(); } return;
    case "sheet-close": closeSheet(); return;
    case "cset": { const f = b.dataset.f, toggle = f === "mood" || f === "projectId" || f === "parentId";
      if (f === "hlv" || f === "lv"){ preserveSheetDrafts(); c[f] = lvKey(b.dataset.v); renderSheet(); return; } c[f] = toggle && c[f] === b.dataset.v ? null : (b.dataset.v || null); if (f === "cost") c.cost = +b.dataset.v; renderSheet(); return; }
    case "cref": preserveSheetDrafts(); c.ref = b.dataset.v && !(c.ref && c.ref.id === b.dataset.v) ? {type:"project", id:b.dataset.v, label:S.projects[b.dataset.v].title} : null; renderSheet(); return;
    case "roffpop": preserveSheetDrafts(); c._roffp = !c._roffp; renderSheet(); return;
    case "roffd": { const v = +b.dataset.v; if (!(v >= 0 && v <= 6)) return; preserveSheetDrafts(); const l = c.roffd || (c.roffd = []); const i = l.indexOf(v); if (i >= 0) l.splice(i, 1); else if (l.length < 6) l.push(v); renderSheet(); return; }
    case "qday": { if (!c.days) c.days = []; preserveSheetDrafts();
      if (b.dataset.v === "all") c.days = [0,1,2,3,4,5,6]; else { const i = +b.dataset.v; c.days = c.days.includes(i) ? c.days.filter(x => x !== i) : [...c.days, i]; }
      renderSheet(); return; }
    case "aftq": { preserveSheetDrafts(); const v = b.dataset.v; c.afterId = c.afterId === v ? null : v; c.after = c.afterId ? `${S.mine[v].name} 후` : ""; c._pp = null; c._ppq = false; renderSheet(); return; }
    case "ppq-tog": { preserveSheetDrafts(); const pv = $("#pp-in"); if (pv) S.drafts["pp-in"] = pv.value; c._ppq = !c._ppq; renderSheet(); return; }
    case "ppopen": { preserveSheetDrafts(); delete S.drafts["pp-in"]; c._pp = b.dataset.v; c._ppq = false; c._tw = false; c._dp = null; renderSheet(); const el = $("#pp-in"); if (el && el.focus) el.focus(); return; }
    case "ppclose": preserveSheetDrafts(); c._pp = null; renderSheet(); return;
    case "ppok": { const k = c._pp, v = (($("#pp-in") || {}).value || "").trim(); preserveSheetDrafts(); if (k === "place") c.place = v; else if (k === "after"){ if (v || !c.afterId){ c.after = v; c.afterId = null; } } c._pp = null; delete S.drafts["pp-in"]; renderSheet(); return; }
    case "ppclr": { preserveSheetDrafts(); if (c._pp === "place") c.place = ""; else { c.after = ""; c.afterId = null; } c._pp = null; delete S.drafts["pp-in"]; renderSheet(); return; }
    case "rptopen": preserveSheetDrafts(); c._rp = !c._rp; renderSheet(); return;
    case "rptg": { preserveSheetDrafts(); c._rp = true; const g = b.dataset.v, was = c.rpt;
      c.rpt = g === "day" ? "daily" : g === "week" ? ((c.rweeks || 1) > 1 && was === "biweekly" ? "biweekly" : "weekly") : g === "nday" ? (was === "runrest" ? "runrest" : "every") : (was === "monthwd" ? "monthwd" : (c.rmonths || 1) > 1 ? "monthn" : "monthly");
      if (g === "week" && !(c.days || []).length || g === "week" && (c.days || []).length >= 7) c.days = [1,3,5];
      if (!c.ranchor) c.ranchor = today(); renderSheet(); return; }
    case "rwk": { preserveSheetDrafts(); const n = +b.dataset.v; if (n > 1){ c.rpt = "biweekly"; c.rweeks = n; } else c.rpt = "weekly"; renderSheet(); return; }
    case "rrest": preserveSheetDrafts(); c.rpt = b.dataset.v === "1" ? "runrest" : "every"; renderSheet(); return;
    case "rmode": preserveSheetDrafts(); c.rmode = b.dataset.v; c.rpt = c.rmode === "wd" ? "monthwd" : (c.rmonths || 1) > 1 ? "monthn" : "monthly"; renderSheet(); return;
    case "rnth": preserveSheetDrafts(); c.rnth = +b.dataset.v; renderSheet(); return;
    case "rwdset": preserveSheetDrafts(); c.rwd = +b.dataset.v; renderSheet(); return;
    case "rpt": { preserveSheetDrafts(); c._rp = true; const was = c.rpt; c.rpt = b.dataset.v;
      if (needsDays(c.rpt) && (c.days||[]).length >= 7) c.days = [];
      if (needsDays(c.rpt) && !(c.days||[]).length && needsDays(was)) c.days = [1,3,5];
      if (!c.ranchor) c.ranchor = today(); renderSheet(); return; }
    case "rstep": { preserveSheetDrafts(); const k = b.dataset.k, lim = STEPLIM[k], d = +b.dataset.v;
      c[k] = Math.min(lim[1], Math.max(lim[0], clampN(c[k] || STEPDEF[k], lim[0], lim[1]) + d)); if (k === "rmonths" && c.rpt !== "monthwd") c.rpt = c.rmonths > 1 ? "monthn" : "monthly"; renderSheet(); return; }
    case "rdayopen": { preserveSheetDrafts(); c._rd = true; renderSheet(); return; }
    case "rdayclose": { if (b.classList.contains("rdaypop") || e.target.closest("[data-act='rday']")) return; c._rd = false; renderSheet(); return; }
    case "rday": { preserveSheetDrafts(); c.rday = +b.dataset.v; c._rd = false; renderSheet(); return; }
    case "cphoto": choosePhotos(true, list => { if (!S.compose || S.compose.type !== "post") return; S.compose.photos = S.compose.photos.concat(list).slice(0, MAX_IMGS); renderSheet(); }); return;
    case "cunphoto": c.photos.splice(+b.dataset.i, 1); renderSheet(); return;
    case "newpill": S.ackAt = Date.now(); setHtml($("#pill"), ""); scrollTo({top:0, behavior:"smooth"}); return;
    case "open": e.stopPropagation(); openPost(pid); return;
    case "project": e.stopPropagation(); if (c && c.type === "areainfo") closeSheet(); openGoal(pid); return;
    case "profile": e.stopPropagation(); if (S.compose && S.compose.type === "flist") closeSheet(); openProfile(u); return;
    case "follow": if (!canAct()){ toast("먼저 프로필을 만들어 주세요"); return; } { const f = !(isFollowing(S.me, u) || pendingTo(u)), ask0 = f && community && prof(u).private;
      /* Q-M22: 팔로잉을 누르면 바로 끊지 않고 묻는다. 끊은 뒤 5초 동안 되돌리기 */
      if (!f && isFollowing(S.me, u) && b.dataset.ok !== "1"){ const fb = document.createElement("button"); fb.dataset.act = "follow"; fb.dataset.u = u; fb.dataset.ok = "1"; fb.hidden = true;
        ask({t:`${nameOf(u)}님 팔로우를 취소할까요?`, ok:"팔로우 취소", no:"닫기"}, () => { document.body.appendChild(fb); fb.click(); fb.remove(); }); return; }
      if (S.compose && S.compose.type === "pmenu") closeSheet();
      S.followPending = {...(S.followPending || {})}; if (ask0) S.followPending[u] = true; else delete S.followPending[u];
      run(() => api.follow(u, f), () => { if (S.compose && S.compose.type === "flist") renderSheet(); }); toast(ask0 ? `${esc(nameOf(u))}님에게 팔로우를 요청했어요` : f ? `${esc(nameOf(u))}님을 팔로우했어요` : `${esc(nameOf(u))}님 팔로우를 취소했어요`, 2200); } return; /* 되돌리기 버튼은 없앴다(2026-11-24) */
    case "like": { const p = S.feed[pid]; if (!p || !canAct() || p.author === S.me) return; const was = liked(p); run(() => api.like(pid, !was)); if (!was) burstAt(b.closest(".body").querySelector("[data-dt]")); return; }
    case "rlike": { const r = S.replies[b.dataset.c]; if (!r) return; run(() => api.likeReply(r.id, !on((r.likes||{})[S.me]))); return; }
    case "reply": { if (!canAct()){ toast("먼저 프로필을 만들어 주세요"); return; } const p0 = S.feed[pid]; if (!p0) return; if (p0.noReply){ toast("답글을 막아 둔 스토리예요"); return; }
      const focus = () => setTimeout(() => { const t = $("#rb-text"); if (t){ t.focus(); try { t.setSelectionRange(t.value.length, t.value.length); } catch {} } }, 80);
      if (!(S.view.name === "post" && S.view.pid === pid)){ openPost(pid); S.replyFor = pid; S.replyTo = b.dataset.to || b.dataset.c || null; S.replyCid = b.dataset.c || null; schedule(); focus(); return; }
      S.replyTo = b.dataset.to || b.dataset.c || null; S.replyCid = b.dataset.c || null; renderReplyBar(); focus(); return; }
    case "rbto-x": S.replyTo = null; S.replyCid = null; renderReplyBar(); { const t = $("#rb-text"); t && t.focus(); } return;
    case "send-reply": { const t = $("#rb-text"), text = (t && t.value || "").trim(); if (!text){ toast("답글을 적어 주세요"); return; } const p0 = pid, cid = S.replyCid;
      run(() => api.addReply(p0, text, cid), () => { delete S.drafts["rb-text"]; const t2 = $("#rb-text"); if (t2){ t2.value = ""; rbFit(t2); t2.blur(); } S.replyTo = null; S.replyCid = null; renderReplyBar(); toast("답글을 남겼어요"); }); return; }
    case "delpost": e.stopPropagation(); if (S.armed === "dp"+pid){ S.armed = null; const inPost = S.view.name === "post"; run(() => api.delPost(pid), () => { closeSheet(); toast("스토리를 삭제했어요"); if (inPost) history.back(); }); } else { arm("dp"+pid); if (S.compose) renderSheet(); } return;
    case "dpopen": preserveSheetDrafts(); keepEvFields(c); c._dp = c._dp === b.dataset.k ? null : b.dataset.k; c._dpm = null; if (c._dp) c._tw = false; renderSheet(); return;
    case "dpnav": { const base = new Date((c._dpm || ((c._dp === "jd" ? S.planner.date : c[c._dp]) || today()).slice(0,8) + "01")+"T00:00"); base.setMonth(base.getMonth() + +b.dataset.v); c._dpm = dk(base.getTime()).slice(0,8) + "01"; renderSheet(); return; }
    case "dppick": if (b.dataset.k === "jd"){ c._dp = null; c._dpm = null; jLoad(b.dataset.v); return; } preserveSheetDrafts(); keepEvFields(c); c._due0 = c.due; c[b.dataset.k] = b.dataset.v; if (b.dataset.k === "due" && c.ev){ const span = c._due0 && c.edate ? Math.max(0, Math.round((pd(c.edate) - pd(c._due0)) / 864e5)) : 0; c.edate = addD(c.due, span); } else if (b.dataset.k === "due"){ c.period = ""; } if (b.dataset.k === "edate" && c.edate < c.due) c.edate = c.due; c._dp = null; c._dpm = null; renderSheet(); return;
    case "dpclear": c[b.dataset.k] = ""; c._dp = null; renderSheet(); return;
    case "taskadd": { if (!canAct()){ toast("먼저 프로필을 만들어 주세요"); return; } openSheet({type:"taskadd", lv:"normal", due:b.dataset.d || today(), time:b.dataset.tm || "", period:"", projectId:pid || null, area:pid ? areaUp(pid).slice(0, 2) : [], ...(b.dataset.ev ? {evOK:true, ev:b.dataset.ev !== "ms", allday:b.dataset.ev !== "ms" && !b.dataset.tm, time:b.dataset.tm || (b.dataset.ev === "ms" ? "" : defT(b.dataset.d || today())), edate:b.dataset.d || today(), etime:b.dataset.ev === "ms" ? "" : addMin(b.dataset.tm || defT(b.dataset.d || today()), 60)} : {})}); delete S.drafts["ev-place"]; delete S.drafts["ev-note"]; setTimeout(() => { const x = $("#ta-name"); x && x.focus(); }, 50); return; }
    case "submit-taskadd": { const name = String(fval("ta-name")).trim();
      if (c.ev){ if (formErr({...(!name ? {name:"일정 이름을 적어 주세요."} : {}), ...(!c.due ? {due:"날짜를 골라 주세요."} : {})})) return;
        const ed = c.edate && c.edate >= c.due ? c.edate : c.due;
        if (!c.allday && ed === c.due && (c.etime || "") <= (c.time || "")){ toast("종료 시간이 시작보다 늦어야 해요"); return; }
        const ev = {kind:"event", name, date:c.due, edate:ed, time:c.allday ? "" : (c.time || "09:00"), etime:c.allday ? "" : (c.etime || addMin(c.time, 60)), dur:0, place:(($("#ev-place") || {}).value ?? c.place ?? "").trim(), note:(($("#ev-note") || {}).value ?? c.note ?? "").trim(), remind:rbOf(c) != null ? addMin(c.time, -rbOf(c)) : /^\d{2}:\d{2}$/.test(c.remind || "") ? c.remind : null, rb:rbOf(c)};
        const old = c.eid && S.mine[c.eid];
        run(() => api.putMine(c.eid || uid8(), {...(old || {createdAt:Date.now()}), ...ev}), () => { delete S.drafts["ta-name"]; closeSheet(); dumpDone(c); delete S.drafts["ev-place"]; delete S.drafts["ev-note"]; toast(old ? "일정을 고쳤어요" : "일정을 추가했어요"); }); return; }
      if (formErr({...(!name ? {name:"미션 이름을 적어 주세요."} : {}), ...(!c.due ? {due:"날짜를 골라 주세요."} : !c.time ? {time:"시간을 골라 주세요."} : {})})) return; const pj = c.projectId || null;
      run(() => api.putMine(uid8(), {kind:"mission", name, ...readPlan(c, false), lv:c.lv||"normal", area:(c.area||[]).slice(0,2), due:c.due||"", time:c.due ? (c.time||"") : "", etime:c.due && c.time && c.etime > c.time ? c.etime : "", period:"", today:false, projectId:pj, ...(c.noteId ? {noteId:c.noteId} : {}), done:false, createdAt:Date.now()}).then(r => c.eid && S.mine[c.eid] ? api.delMine(c.eid).then(() => r) : r), () => { delete S.drafts["ta-name"]; closeSheet(); dumpDone(c); toast(c.eid ? "미션으로 바꿨어요" : "✅ 미션을 추가했어요"); if (pj) syncProgress(pj);
        markNoteSent(c.noteId); }); return; }
    case "gmenu": e.stopPropagation(); openSheet({type:"gmenu", pid}); return;
    case "ev-type": { const ev = b.dataset.v === "ev"; if (ev === !!c.ev) return; preserveSheetDrafts(); keepEvFields(c); c.ev = ev; c._tk = "time"; c._tw = false; c._dp = null; if (!c.time && c.ev) c.time = defT(c.due); if (c.ev){ if (!c.edate || c.edate < c.due) c.edate = c.due; if (!c.etime || c.etime <= c.time) c.etime = addMin(c.time, 60); } renderSheet(); return; }
    case "ev-allday": preserveSheetDrafts(); keepEvFields(c); c.allday = !c.allday; c._tw = false; renderSheet(); return;
    case "ev-more": preserveSheetDrafts(); keepEvFields(c); c._evx = !c._evx; renderSheet(); return;
    case "evedit": { e.stopPropagation(); const ev = S.mine[id]; if (!ev || !S.canWrite) return; S.drafts["ta-name"] = ev.name; delete S.drafts["ev-place"]; delete S.drafts["ev-note"];
      openSheet({type:"taskadd", eid:id, remind:ev.remind || null, rbi:rbInit(ev), evOK:true, ev:true, due:ev.date, edate:evEDate(ev), allday:!ev.time, time:ev.time || "09:00", etime:evEnd(ev) || addMin(ev.time || "09:00", 60), place:ev.place || "", note:ev.note || "", _evx:!!(ev.place || ev.note), lv:"normal", period:"", projectId:null}); return; }
    case "evcheck": { e.stopPropagation(); const ev = S.mine[id]; if (!ev || !S.canWrite) return; const d = {...ev, done:!ev.done}; if (d.done) d.doneAt = Date.now(); else delete d.doneAt; delete d.id;
      run(() => api.putMine(id, d), () => {}); return; }
    case "evdel": { const ev = S.mine[c.eid]; if (!ev) return; ask({t:"이 일정을 삭제할까요?", d:ev.name, ok:"삭제"}, () => run(() => api.delMine(c.eid), () => { closeSheet(); toast("일정을 삭제했어요"); })); return; }
    case "pl-mode": QM().mode = b.dataset.v; QM().sel = []; break;
    case "pl-tab": QM().ptab = b.dataset.v; break;
    case "wrmode": S.wrMode = b.dataset.v === "dump" ? "dump" : "story"; render(); return;
    case "bd-add": { const el = $("#bd-in"); if (!bdAdd(el && el.value)){ toast("생각을 적어 주세요"); el && el.focus && el.focus(); } return; }
    case "bd-sort": openSheet({type:"bdsort", id}); return;
    case "bd-rm": if (!S.mine[id]) return; if (S.armed !== "bx"+id){ arm("bx"+id); toast("한 번 더 누르면 삭제돼요"); break; } S.armed = null; run(() => api.delMine(id), () => toast("삭제했어요")); return;
    case "bd-step": (S.bdStep || (S.bdStep = {}))[id] = +b.dataset.v; if (c && c.type === "bdsort"){ renderSheet(); return; } break;
    case "ln-menu": S.lnMenu = S.lnMenu === id ? null : id; render(); return;
    case "ln-st": { if (LP) bkSave(true); const n = S.mine[S.view.id]; if (!n) return; const {f} = ntN(n), was = noteComplete(S, n);
      run(() => api.putMine(n.id, {...S.mine[n.id], cat:"learn", f:{...f, status:b.dataset.v}, updatedAt:Date.now()}), r => { if (!was && noteComplete(S, S.mine[n.id]) && r && r.xp > 0){ toast("학습 완성!"); } }); return; }
    case "ln-read": if (LP) bkSave(true); S.lnRead = !S.lnRead; break;
    case "ln-fs": S.lnFs = b.dataset.v; acctPut("lnFs", b.dataset.v); break;
    case "bk-fold": { if (!LP) return; bkSync(); const bl = LP.blocks[bkIdx(b.dataset.v)]; if (!bl) return; bl.fold = !bl.fold; bkRedraw(); bkSave(); return; }
    case "bk-cc": { if (bkRO()) return; bkSync(); const bl = LP.blocks[bkIdx(b.dataset.v)]; if (!bl) return; const ks = Object.keys(CALLOUT); bl.c = ks[(ks.indexOf(bl.c || "g") + 1) % ks.length]; bkRedraw(); bkSave(); return; }
    case "fmt": bkFmt(b.dataset.v); return;
    case "fmtpal": { const bar = b.closest(".bksel"); if (!bar) return; const on = bar.classList.toggle("pal"); b.setAttribute("aria-expanded", on); selBar(); return; }
    case "ln-tail": { if (bkRO() || e.target.closest(".blk")) return; { const s0 = getSelection(); if (s0 && !s0.isCollapsed) return; } /* 여러 줄을 끌어 고른 뒤의 클릭은 빈 줄 만들기가 아니다 */
      { const r0 = ($(BKID().ed + " .blk:last-child") || {getBoundingClientRect:() => ({bottom:0})}).getBoundingClientRect(); if (e.clientY && e.clientY < r0.bottom) return; } /* 줄 옆 여백 클릭은 그 줄에 커서(기본 동작) */ bkSync(); const last = LP.blocks[LP.blocks.length - 1]; if (last && last.t === "p" && !bkText(last).trim()){ setCaret(bxOf(last.id)); return; } const nb = {id:uid8(), t:"p", h:""}; LP.blocks.push(nb); bkRedraw(nb.id, 0); bkSave(); return; }
    case "bk-chk": { if (!LP) return; bkHist(); const bl = LP && LP.blocks[bkIdx(b.dataset.v)]; if (!bl) return; bl.ck = !bl.ck; bkRedraw(); bkSave(); return; }
    case "bk-pick": bkPick(b.dataset.v); return;
    case "nt-file": e.stopPropagation(); openFile(b.dataset.v); return;
    case "nf-rm": { e.stopPropagation(); preserveSheetDrafts(); const fid = b.dataset.v; c.files = (c.files || []).filter(x => x.id !== fid); if ((c.newFiles || []).includes(fid)){ c.newFiles = c.newFiles.filter(x => x !== fid); FDB.del(fid); } else (c.rmFiles = c.rmFiles || []).push(fid); renderSheet(); return; }
    case "nf-pick": { const inp = document.createElement("input"); inp.type = "file"; inp.multiple = true; inp.accept = F_ACCEPT; inp.onchange = () => addFiles(c, inp.files); inp.click(); return; }
    case "fv-back": openSheet(c.back); return;
    case "nt-cat": S.ntCat = b.dataset.v; S.ntVOpen = false; break;
    case "rk-tab": S.rkTab = rkTabOf(b.dataset.v); break;
    case "rk-go": S.rkTab = rkTabOf(b.dataset.v); go("rank"); return;
    case "hl-open": hlOpen(b.dataset.u, b.dataset.k); return;
    case "hl-menu": if (S.hl){ S.hl.menu = !S.hl.menu; hlDraw(); } return;
    case "hl-view": { const h = S.hl, x = h && h.list[h.i]; if (!x || !S.projects[x.id]) return; hlClose("keep"); openGoal(x.id); return; } /* 달성한 메인 퀘스트 화면으로 */
    case "hl-go": hlGo(+b.dataset.v || 1); return;
    case "rk-retry": rkLoad(rkTabOf(S.rkTab), true); break;
    case "pub-done": { const p = S.projects[b.dataset.id]; if (!p || p.owner !== S.me || p.status !== "done") return; const on0 = !p.pub;
      run(() => api.putProject(p.id, {...p, pub:on0}), () => { toast(on0 ? "프로필에 공개했어요" : "공개를 껐어요"); if (S.hl) hlDraw(); if (S.compose && S.compose.type === "reward-got") renderSheet(); }); return; }
    case "nt-vmenu": S.ntVOpen = !S.ntVOpen; break;
    case "nt-view": { const c = S.ntCat === "journal" || noteDrawers(S).some(d => d.k === S.ntCat) ? S.ntCat : "all"; S.ntVOpen = false; if (!ntVSet(c).includes(b.dataset.v)) break; S.ntView = {...S.ntView, [c]:b.dataset.v}; acctPut("ntView", S.ntView); break; }
    case "nt-sort": { const c = S.ntCat || "all", k = b.dataset.v, o = S.ntSort; S.ntSort = o && o.cat === c && o.k === k ? (o.dir > 0 ? {cat:c, k, dir:-1} : null) : {cat:c, k, dir:1}; break; }
    case "j-mon": { const [Y, M] = (S.jMonth || today().slice(0, 7)).split("-").map(Number), d = new Date(Y, M - 1 + (+b.dataset.v), 1), ym = ymd(d).slice(0, 7); if (ym > today().slice(0, 7)) return; S.jMonth = ym; break; }
    case "j-day": { const dt = b.dataset.v; if (!dt || dt > today()) return; const d = S.mine["d-"+dt];
      if (d){ S.planner = {cond:d.cond ?? 70, emo:d.emo || null, share:!!diaryPost(d.id), date:dt, edit:true, ro:false}; S.drafts["pl-text"] = d.text || ""; }
      else { S.planner = {cond:70, emo:null, share:false, date:dt, edit:false}; S.drafts["pl-text"] = ""; }
      openSheet({type:"diary"}); return; }
    case "nt-new": { ntKeys().forEach(k => delete S.drafts[k]);
      { const pp = b.dataset.p && S.projects[b.dataset.p]; openSheet({type:"ntpick", p:pp ? (pp.parentId && S.projects[pp.parentId] ? pp.parentId : pp.id) : null}); } return; } /* 자료 추가: 서랍 고르기 팝업부터 */
    case "nt-edit": { S.lnMenu = null; const n = S.mine[id]; if (!n) return; const {cat, f} = ntN(n); ntKeys().forEach(k => delete S.drafts[k]);
      const vals = {}; Object.entries(f).forEach(([k, v]) => { if (k === "rating" || ["status","media","type"].includes(k)) vals[k] = v; else S.drafts["nf-" + k] = v || ""; });
      openSheet({type:"note", id, cat, unsorted:!!n.unsorted, vals, area:ntAreas(n.area), projectId:n.projectId || null, files:[...(n.files || [])], hideF:[...(n.hideF || [])]}); return; }
    case "nt-discard": ask({t:"작성 중인 내용을 지울까요?", d:"저장하지 않고 나가요.", ok:"삭제"}, () => { if (S.compose && S.compose.type === "note"){ S.compose.noSave = true; closeSheet(); } }); return;
    case "ln-open": { const nid = b.dataset.id; closeSheet(); push({name:"learn", id:nid}, "#learn"); return; }
    case "nt-emenu": preserveSheetDrafts(); c.menu = !c.menu; c.kpick = false; renderSheet(); return;
    case "bk-msdel": if (!LP.msel) LP.msel = crossSel(); mselDelete(); return;
    case "bk-mscopy": { if (!LP.msel) LP.msel = crossSel(); const t = mselText(); if (LP.msel && !LP.msel._keep) { /* 그대로 두면 선택 유지 */ } if (t) try { navigator.clipboard.writeText(t).then(() => toast("복사했어요"), () => toast("복사하지 못했어요")); } catch (_) { toast("복사하지 못했어요"); } return; }
    case "ed-fs": { const v = b.dataset.v; if (!["s","m","l"].includes(v)) return; S.edFs = v; acctPut("edFs", v); const ed = $("#nfed"); if (ed){ ed.classList.remove("fs-s", "fs-l"); if (v !== "m") ed.classList.add("fs-" + v); }
      document.querySelectorAll('.ntfsb [data-act="ed-fs"]').forEach(x => x.setAttribute("aria-pressed", x.dataset.v === v)); return; }
    case "nt-tedit": preserveSheetDrafts(); c.menu = false; c.tedit = !c.tedit; renderSheet(); return;
    case "nt-tog": { preserveSheetDrafts(); const k = b.dataset.f, h0 = c.hideF || []; c.hideF = h0.includes(k) ? h0.filter(x => x !== k) : [...h0, k]; if (!h0.includes(k)){ delete S.drafts["nf-" + k]; if (c.vals) delete c.vals[k]; } renderSheet(); return; }
    case "nt-hide": preserveSheetDrafts(); c.hideF = [...new Set([...(c.hideF || []), b.dataset.f])]; delete S.drafts["nf-" + b.dataset.f]; if (c.vals) delete c.vals[b.dataset.f]; renderSheet(); return;
    case "nt-menu": { e.stopPropagation(); if (!S.mine[id]) return; S.ntMenuOpen = S.ntMenuOpen === id ? null : id; S.armed = null; schedule(); return; }
    case "dj-kind": { if (!c || c.type !== "diary") return; preserveSheetDrafts(); const v = b.dataset.v; if (v === "journal"){ c.kpick = false; renderSheet(); return; } /* 저널 → 다른 서랍: 적던 글은 본문으로 옮긴다 */
      const te = document.getElementById("pl-text"), tx = String(te ? te.value : S.drafts["pl-text"] || "").trim(), st = c.fromNote, ed = !!S.planner.edit;
      c.noSave = true; S.planner = {cond:70, emo:null, share:false}; delete S.drafts["pl-text"]; ntKeys().forEach(k => delete S.drafts[k]); if (LP && LP.sheet) LP = null;
      if (st){ Object.assign(S.drafts, st.drafts); /* 자료 추가에서 왔으면 적던 자료 그대로. 새 저널에 더 적었으면 그 글을 본문으로 */
        const nc = st.c; if (!ed && tx !== st.entry){ const t = String(st.drafts["nf-title"] || "").trim(); S.drafts["nf-body"] = t && tx.startsWith(t) ? tx.slice(t.length).trim() : tx; }
        else if (st.blocks) nc._blocks = st.blocks; /* 목록·제목 같은 본문 모양도 그대로 */ nc.noSave = false; nc.cat = v; nc.unsorted = false; nc.kpick = false; nc.menu = false; nc.blocks = null; openSheet(nc); return; }
      if (tx && !ed) S.drafts["nf-body"] = tx; /* 이미 저장한 저널은 그대로 두고 새 자료로 */ openSheet({type:"note", cat:v, unsorted:false, vals:{}, area:null, projectId:null}); return; }
    case "nt-kpick": if (c && (c.pickFirst || (c.type === "note" && c.id && S.mine[c.id] && !c.unsorted))) return; preserveSheetDrafts(); c.kpick = !c.kpick; c.menu = false; renderSheet(); return;
    case "nt-kind": { if (c && c.type === "ntpick"){ const v = b.dataset.v, pj = c.p; ntKeys().forEach(k => delete S.drafts[k]); if (v === "journal"){ openDiaryToday(""); return; }
        openSheet({type:"note", cat:v, unsorted:false, vals:{}, area:null, projectId:pj}); setTimeout(() => { const x = document.getElementById("nf-title"); x && x.focus && x.focus(); }, 60); return; }
      preserveSheetDrafts(); if (b.dataset.v === "journal"){ const gv = k => { const el = document.getElementById(k); return el ? el.value : S.drafts[k]; }, tx = [gv("nf-title"), gv("nf-body")].map(x => String(x || "").trim()).filter(Boolean).join("\n"); c.noSave = true; c.kpick = false; c.menu = false; c.pickFirst = false;
      const keep = {}; ntKeys().forEach(k => { const v = gv(k); if (v != null && v !== "") keep[k] = String(v); delete S.drafts[k]; }); /* 적던 자료는 그대로 보관해 두었다가 다른 서랍으로 돌아갈 때 되살린다 */
      const kb = LP && LP.sheet && LP.c === c ? LP.blocks : null; openDiaryToday(tx); if (S.compose && S.compose.type === "diary") S.compose.fromNote = {c, drafts:keep, blocks:kb, entry:String(S.drafts["pl-text"] || "").trim()}; renderSheet(); return; } const wasPick = c.pickFirst; c.pickFirst = false; if (wasPick) setTimeout(() => { const x = document.getElementById("nf-title"); x && x.focus && x.focus(); }, 60); c.cat = b.dataset.v; c.kpick = false; c.unsorted = false; c.blocks = null; c.tpl = null; c.tplTouched = false; const K = noteDrawer(S, c.cat);
      /* 메모에 적은 링크는 참고자료 '링크' 칸으로 옮기고, 주소로 종류(영상·글·SNS)를 정한다 */
      if (K.f.some(x => x.k === "url") && !(S.drafts["nf-url"] || "").trim()){ const m = ((S.drafts["nf-body"] || "") + " " + (S.drafts["nf-title"] || "")).match(NT_URL_RE); if (m){ S.drafts["nf-url"] = m[0]; S.drafts["nf-body"] = (S.drafts["nf-body"] || "").replace(m[0], "").replace(/^\s*\n/, "").trim(); if (LP && LP.sheet){ const bb = LP.blocks.filter(b => !bkText(b).includes(m[0]) || bkText(b).replace(m[0], "").trim()); bb.forEach(b => { if (bkText(b).includes(m[0])) b.h = esc(bkText(b).replace(m[0], "").trim()); }); LP.blocks = bb.length ? bb : textBlocks(""); } } }
      const mo = K.f.find(x => x.k === "media"), u = S.drafts["nf-url"]; if (mo && u && !(c.vals || {}).media){ const m = ntMediaOf(u); if (m && mo.o.includes(m)){ c.vals = c.vals || {}; c.vals.media = m; } }
      renderSheet(); return; }
    case "nt-val": { preserveSheetDrafts(); const f = b.dataset.f, v = f === "rating" ? +b.dataset.v : b.dataset.v; c.vals = c.vals || {}; c.vals[f] = c.vals[f] === v ? null : v; if (c.pk === f) c.pk = null; if (LP && LP.c === c) bkSync(); renderSheet(); return; }
    case "nt-pk": preserveSheetDrafts(); if (LP && LP.c === c) bkSync(); c.pk = c.pk === b.dataset.v ? null : b.dataset.v; renderSheet(); return;
    case "nt-props": { preserveSheetDrafts(); if (LP && LP.c === c) bkSync(); if (c._pnew) c._phide = !c._phide; else { S.propsHide = !S.propsHide; acctPut("propsHide", S.propsHide ? 1 : 0); } renderSheet(); return; }
    case "nt-tplnew": case "nt-tpledit": { preserveSheetDrafts(); if (LP && LP.c === c){ bkSync(); c._blocks = LP.blocks; } c.tplOpen = false; const ut = a === "nt-tpledit" ? userTpls(S, c.cat).find(t => t.id === b.dataset.v) : null;
      S.drafts["tp-l"] = ut ? ut.l : ""; LP = null; openSheet({type:"tpled", dk:c.cat, id:ut ? ut.id : null, blocks0:ut ? ut.blocks : null, back:c}); return; }
    case "tp-save": { if (!LP || LP.c !== c) return; bkSync(); const l = pv("tp-l").trim(); if (!l){ toast("템플릿 이름을 적어 주세요"); const x = $("#tp-l"); x && x.focus(); return; }
      const bl = bkStore(LP.blocks); while (bl.length && bl[bl.length - 1].t === "p" && !bkText(bl[bl.length - 1]).trim()) bl.pop(); if (!bl.length){ toast("템플릿 내용을 적어 주세요"); return; }
      const list = ((S.mine.ntpls || {}).list || []).filter(t => t.id !== c.id), rec = {id:c.id || "u" + uid8(), k:c.dk, l, blocks:bl}, i = ((S.mine.ntpls || {}).list || []).findIndex(t => t.id === c.id);
      if (i >= 0) list.splice(i, 0, rec); else list.push(rec);
      run(() => api.putMine("ntpls", {kind:"ntpls", list}), () => { delete S.drafts["tp-l"]; toast(c.id ? "템플릿을 수정했어요" : "템플릿을 만들었어요"); const back = c.back; closeSheet0(); if (back){ back.tplOpen = true; openSheet(back); } }); return; }
    case "tp-del": { if (S.armed !== "tp" + c.id){ arm("tp" + c.id); renderSheet(); return; } S.armed = null; const list = ((S.mine.ntpls || {}).list || []).filter(t => t.id !== c.id);
      run(() => api.putMine("ntpls", {kind:"ntpls", list}), () => { delete S.drafts["tp-l"]; toast("템플릿을 삭제했어요"); const back = c.back; closeSheet0(); if (back){ back.tplOpen = true; openSheet(back); } }); return; }
    case "nt-tplset": { const ut = userTpls(S, c.cat).find(t => t.id === b.dataset.v);
      if (ut){ /* 내 템플릿: 본문 블록을 불러온다. 본문이 비어 있으면 바꾸고, 적어 둔 게 있으면 아래에 붙인다 */ preserveSheetDrafts(); if (LP && LP.c === c){ bkHist(); const nb = ut.blocks.map(x => ({...bkNorm(x), id:uid8() + Math.random().toString(36).slice(2, 5)})); LP.blocks = bkPlain(LP.blocks).trim() ? [...LP.blocks, ...nb] : nb; S.drafts["nf-body"] = bkPlain(LP.blocks); }
        c.tplOpen = false; renderSheet(); return; }
      preserveSheetDrafts(); ntKeys().forEach(k => { const el = document.getElementById(k); if (el && typeof el.value === "string") S.drafts[k] = el.value; }); c.tpl = b.dataset.v; c.tplTouched = true; c.tplOpen = false; c.blocks = null; renderSheet(); setTimeout(() => { const t = $("#overlay .ntblk textarea, #overlay .ntbox textarea, #overlay .ntbox input"); t && t.focus && t.focus(); }, 40); return; }
    case "nt-tplpick": preserveSheetDrafts(); c.tplOpen = true; renderSheet(); return;
    case "nt-tplclose": preserveSheetDrafts(); c.tplOpen = false; renderSheet(); return; /* 템플릿 바꾸기: 적어 둔 칸은 남는다 */
    case "nt-tpl": { preserveSheetDrafts(); c.blocks = (c._bf || []).slice(); renderSheet(); setTimeout(() => { const t = $("#overlay .ntblk textarea, #overlay .ntbox textarea, #overlay .ntbox input"); t && t.focus(); }, 30); return; }
    case "nt-drop": { preserveSheetDrafts(); c.drop = c.drop === b.dataset.v ? null : b.dataset.v; if (c.drop === "q") c.qexp = null; renderSheet(); return; }
    case "nt-qexp": c.qexp = b.dataset.v || null; renderSheet(); return;
    case "nt-qclose": c.drop = null; c.qexp = null; renderSheet(); return;
    case "nt-qset": preserveSheetDrafts(); c.projectId = b.dataset.v || null; c.drop = null; c.qexp = null; renderSheet(); return;
    case "nt-aset": { preserveSheetDrafts(); const a = ntAreas(c.area), v = b.dataset.v, i = a.indexOf(v); if (i >= 0) a.splice(i, 1); else if (v){ if (a.length >= 2){ toast("영역은 2개까지 고를 수 있어요"); return; } a.push(v); } c.area = a; c.drop = null; c.pk = null; if (LP && LP.c === c) bkSync(); renderSheet(); return; }
    case "nt-mk": { const name = pv("nf-" + b.dataset.f).trim(); if (!name){ toast("먼저 실행할 일을 적어 주세요"); return; } const pj = c.projectId || null, v = b.dataset.v; c.drop = null;
      /* 자료를 먼저 저장하고(보상 없음) 고른 퀘스트 만들기 화면으로. 퀘스트를 실제로 만들면 그때 아이디어가 완성된다 */
      saveNote(c, key => { c.noSave = true; const p0 = pj && S.projects[pj] ? pj : null, nt = S.mine[key];
        if (v === "task"){ S.drafts["ta-name"] = name; openSheet({type:"taskadd", lv:"normal", due:today(), time:"", period:"", projectId:p0, area:p0 ? areaUp(p0).slice(0, 2) : [], noteId:key}); return; }
        S.drafts["ad-name"] = name;
        if (v === "daily"){ openSheet({type:"add", kind:"daily", more:true, lv:"normal", hlv:"easy", days:[0,1,2,3,4,5,6], rpt:"", due:"", period:"", projectId:p0 && !(S.projects[p0] || {}).parentId ? p0 : null, parentId:null, unit:null, area:[], noteId:key}); return; }
        openSheet({type:"add", kind:"big", more:true, lv:"normal", hlv:"easy", days:[0,1,2,3,4,5,6], due:"", period:"", projectId:null, parentId:null, unit:null, area:ntAreas((nt || {}).area), noteId:key}); }); return; }
    case "nt-send": { const v = b.dataset.v, name = c.name, key = c.noteId, pj = c.projectId;
      if (v === "task"){ S.drafts["ta-name"] = name; openSheet({type:"taskadd", lv:"normal", due:today(), time:"", period:"", projectId:pj, area:pj ? areaUp(pj).slice(0, 2) : [], noteId:key}); return; }
      S.drafts["ad-name"] = name; openSheet({type:"add", kind:"daily", more:true, lv:"normal", hlv:"easy", days:[0,1,2,3,4,5,6], rpt:"", due:"", period:"", projectId:null, parentId:null, unit:null, area:[], noteId:key}); return; }
    case "dr-manage": openSheet({type:"drawers"}); return;
    case "dr-edit": { const v = b.dataset.v, d = v && (S.mine.drawers?.list || []).find(x => x.k === v); S.drafts["dr-l"] = d ? d.l : "";
      const nc = {type:"drawers", edit:v || "", ic:d ? d.ic || "folder" : "folder", fields:d ? [...(d.fields || [])] : ["title","body"], area:d ? ntAreas(d.area) : []}; openSheet(nc); return; }
    case "dr-field": { preserveSheetDrafts(); const v = b.dataset.v; c.fields = c.fields.includes(v) ? c.fields.filter(x => x !== v) : [...c.fields, v]; renderSheet(); return; }
    case "dr-icon": preserveSheetDrafts(); c.ic = b.dataset.v; renderSheet(); return;
    case "dr-area": { preserveSheetDrafts(); const a = ntAreas(c.area), v = b.dataset.v, i = a.indexOf(v); if (i >= 0) a.splice(i, 1); else { if (a.length >= 2){ toast("영역은 2개까지 고를 수 있어요"); return; } a.push(v); } c.area = a; renderSheet(); return; }
    case "dr-hide": { const cfg = S.mine.drawers || {}, h = cfg.hidden || [], v = b.dataset.v; const nh = h.includes(v) ? h.filter(x => x !== v) : [...h, v];
      if (nh.length >= 4 && !(cfg.list || []).length){ toast("서랍을 하나는 남겨 주세요"); return; }
      run(() => api.putMine("drawers", {kind:"drawers", list:cfg.list || [], hidden:nh}), () => renderSheet()); return; }
    case "dr-save": { const l = pv("dr-l").trim(); if (!l){ toast("서랍 이름을 적어 주세요"); return; } if (!c.fields.length){ toast("입력 칸을 하나 이상 골라 주세요"); return; }
      const cfg = S.mine.drawers || {}, list = [...(cfg.list || [])], DR = noteDrawers(S);
      if (DR.some(d => d.l === l && d.k !== c.edit)){ toast("같은 이름의 서랍이 있어요"); return; }
      const rec = {k:c.edit || "d" + uid8(), l, ic:DR_ICONS.includes(c.ic) ? c.ic : "folder", fields:c.fields, area:ntAreas(c.area).length ? ntAreas(c.area) : null}, i = list.findIndex(x => x.k === rec.k);
      if (i >= 0) list[i] = rec; else list.push(rec);
      run(() => api.putMine("drawers", {kind:"drawers", list, hidden:cfg.hidden || []}), () => { delete S.drafts["dr-l"]; S.ntCat = rec.k; openSheet({type:"drawers"}); toast(c.edit ? "서랍을 수정했어요" : `${l} 서랍을 만들었어요`); }); return; }
    case "dr-del": { const k = c.edit; if (S.armed !== "dd"+k){ arm("dd"+k); renderSheet(); return; } S.armed = null; const cfg = S.mine.drawers || {};
      const moved = mineOf("note").filter(n => ntN(n).cat === k);
      run(async () => { for (const n of moved){ const {f} = ntN(n); await api.putMine(n.id, {...n, cat:"memo", f:{title:f.title || "", body:Object.entries(f).filter(([x]) => x !== "title").map(([, v]) => String(v)).join("\n")}}); }
        await api.putMine("drawers", {kind:"drawers", list:(cfg.list || []).filter(x => x.k !== k), hidden:cfg.hidden || []}); },
        () => { if (S.ntCat === k) S.ntCat = "all"; openSheet({type:"drawers"}); toast(moved.length ? `서랍을 삭제하고 자료 ${moved.length}개를 메모로 옮겼어요` : "서랍을 삭제했어요"); }); return; }
    case "nt-del": if (S.armed !== "nd"+id){ arm("nd"+id); renderSheet(); return; } S.armed = null; { const fs0 = (S.mine[id] && S.mine[id].files) || []; run(() => api.delMine(id), () => { fs0.forEach(x => FDB.del(x.id)); if (S.compose && S.compose.type === "note") S.compose.noSave = true; closeSheet(); toast("자료를 삭제했어요"); if (S.view && S.view.name === "learn" && S.view.id === id){ S.view = {name:"notes"}; LP = null; history.replaceState(history.state, "", "#notes"); schedule(); scrollTo(0, 0); } }); } return;
    case "bd-del": if (S.armed !== "bd"+id){ arm("bd"+id); if (c && c.type === "bdsort") renderSheet(); break; } S.armed = null; run(() => api.delMine(id), () => { if (S.compose && S.compose.type === "bdsort") closeSheet(); toast("삭제했어요"); }); return;
    case "bd-send": bdSend(id, b.dataset.v); return;
    case "bd-ask": { const v = b.dataset.v, L = {big:"메인 퀘스트", task:"미션", daily:"일일 퀘스트", note:"자료실"}[v];
      if (v === "drop") ask({t:"이 생각을 버릴게요", ok:"확인", safe:true}, () => bdDrop(id)); else { const c0 = L.charCodeAt(L.length - 1) - 0xAC00, jong = c0 >= 0 && c0 < 11172 ? c0 % 28 : 0; /* 받침 없거나 ㄹ이면 '로', 아니면 '으로' */
        ask({t:`${L}${jong && jong !== 8 ? "으로" : "로"} 분류할게요`, ok:"확인", safe:true}, () => bdSend(id, v)); } return; }
    case "aptog": preserveSheetDrafts(); c._ap = !c._ap; renderSheet(); return;
    case "apclose": preserveSheetDrafts(); c._ap = false; renderSheet(); return;
    case "aset": { preserveSheetDrafts(); const a = (c.area || []).slice(), v = b.dataset.v, i = a.indexOf(v); if (i >= 0) a.splice(i, 1); else { if (a.length >= 2){ toast("영역은 2개까지 고를 수 있어요"); return; } a.push(v); } c.area = a; renderSheet(); return; }
    case "wrap-open": { const p = String(b.dataset.v || ""); if (/^\d{4}(-\d{2})?$/.test(p)) openSheet({type:"wrap", p, i:0}); return; }
    case "wrap-list": openSheet({type:"wraplist"}); return;
    case "wrap-off": for (const p of String(b.dataset.v || "").split(",")) if (p) acctPut("wrapOff" + p, 1); schedule(); return;
    case "wrap-nav": { const c = S.compose; if (!c || c.type !== "wrap") return; c.i = Math.max(0, Math.min(4, (c.i || 0) + (+b.dataset.v || 0))); renderSheet(); return; }
    case "statsheet": if (hasProfile()) openSheet({type:"stats"}); else go("stats"); return; /* 앱·PC 모두 팝업(2026-12-26) */
    case "areainfo": openSheet({type:"areainfo", k:b.dataset.v, back:c && c.type === "stats" ? c : null}); return; /* 능력치 창에서 열면 돌아갈 수 있게(2026-12-23) */
    case "ai-more": if (c && c.type === "areainfo"){ c.all = true; renderSheet(); } return;
    case "ai-back": if (c && c.back) openSheet(c.back); else closeSheet(); return;
    case "qm-tab": { const Q = QM(); if (Q.tab !== b.dataset.v){ Q.tab = b.dataset.v; Q.sel = []; } break; }
    case "qm-sel": { const Q = QM(), s0 = new Set(Q.sel); if (s0.has(id)) s0.delete(id); else s0.add(id); Q.sel = [...s0]; break; }
    case "qm-all": { const Q = QM(), ids = (b.dataset.ids || "").split(",").filter(Boolean), s0 = new Set(Q.sel), all = ids.every(x => s0.has(x)); ids.forEach(x => all ? s0.delete(x) : s0.add(x)); Q.sel = [...s0]; break; }
    case "qm-clear": QM().sel = []; break;
    case "qm-do": qmDo(b.dataset.v); return;
    case "qm-open": { const k = b.dataset.k; if (k === "goal"){ openGoal(id); return; } if (k === "daily"){ const q0 = S.mine[id]; if (!q0) return; S.drafts["he-name"] = q0.name; const r0 = qRepeat(q0);
        openSheet({type:"hedit", id, remind:q0.remind || null, rbi:rbInit(q0), place:q0.place || "", after:q0.afterId ? "" : (q0.after || ""), afterId:q0.afterId || null, days:((r0.days||q0.days||[])).slice(), hlv:lvKey(q0.lv), time:q0.time||"09:00", rpt:r0.type, rweeks:r0.weeks||2, revery:r0.every||3, rday:r0.day||15, rmonths:r0.months||1, rmode:r0.type === "monthwd" ? "wd" : r0.day >= 31 ? "last" : "day", rnth:r0.nth||1, rwd:r0.wd ?? 1, ron:r0.on||2, roff:r0.off||1, ranchor:r0.anchor || activityDate(q0.createdAt) || today()}); return; }
      const m0 = S.mine[id]; if (!m0) return; S.drafts["te-name"] = m0.name; S.drafts["te-note"] = m0.note || ""; openSheet({type:"tedit", id, remind:m0.remind || null, rbi:rbInit(m0), area:areasOf(m0).length ? areasOf(m0) : (m0.projectId ? areaUp(m0.projectId).slice(0, 2) : []), time:m0.time || "", lv:m0.lv || "normal", due:m0.period ? m0.due : dueOf(m0), period:m0.period || "", projectId:m0.projectId || null}); return; }
    case "pstat": { const p = S.projects[pid]; if (!p || p.status === "done") return; const toPlan = !isPlanned(p), doc = {...p, status:toPlan ? "planned" : "active", ...(toPlan ? {} : {start:today()})}; delete doc.id;
      run(() => api.putProject(pid, doc), () => { closeSheet(); toast(toPlan ? "예정으로 바꿨어요" : "▶ 진행을 시작했어요"); }); return; }
    case "gedit": { const p = S.projects[pid]; if (!p) return; S.drafts["ge-title"] = p.title;
      const m = p.metric, cu = m && !UNITS.includes(m.unit); if (m){ S.drafts["pj-ms"] = String(m.start); S.drafts["pj-mt"] = String(m.target); if (cu) S.drafts["pj-unit"] = m.unit; } else { ["pj-ms","pj-mt","pj-unit"].forEach(k => delete S.drafts[k]); }
      openSheet({type:"gedit", pid, cover:p.cover || "", pos:posFull(p.coverPos), end:p.end || "", parentId:p.parentId || null, unit:m ? (cu ? "__c" : m.unit) : null, pstat:p.status === "planned" ? "planned" : "active", area:areasOf(p)}); return; }
    case "submit-gedit": { const p = S.projects[c.pid], title = String(fval("ge-title")).trim(), errs = {}; if (!title) errs.name = "이름을 적어 주세요.";
      if (!isProj(p) && !c.end) errs.end = "마감일을 골라 주세요."; if (isProj(p) && !c.parentId) errs.parentId = "메인 퀘스트를 골라 주세요.";
      const mt1 = readMetric(c, errs); if (formErr(errs)) return;
      const doc = {...p, title, end:c.end || ""}; delete doc.id; doc.area = c.area || [];
      if (isProj(p)) doc.parentId = c.parentId;
      doc.metric = mt1 || null;
      if (p.status !== "done"){ const ns = c.pstat === "planned" ? "planned" : "active"; if (ns === "active" && p.status === "planned") doc.start = today(); doc.status = ns; }
      const oldPar = p.parentId;
      run(async () => { doc.cover = await saveCover(c); doc.coverPos = doc.cover && posFull(cvPos(c)) || null; await api.putProject(c.pid, doc); }, () => { ["ge-title","ge-end","pj-ms","pj-mt","pj-unit"].forEach(k => delete S.drafts[k]); closeSheet(); toast("수정했어요"); if (oldPar && oldPar !== doc.parentId){ syncProgress(oldPar); syncProgress(doc.parentId); } }); return; }
    case "pmenu": { e.stopPropagation(); const R = b.getBoundingClientRect(); openSheet({type:"pmenu", pid, rect:{top:R.top, bottom:R.bottom, right:R.right}}); return; }
    /* Q-M34: '수치 켜기'는 수치 칸만 있는 작은 창(삭제 버튼 없음) */
    case "mon": ["pj-ms","pj-mt","pj-unit"].forEach(k => delete S.drafts[k]); openSheet({type:"metricon", pid, unit:null}); return;
    case "submit-metricon": { const p = S.projects[c.pid]; if (!p) return; const errs = {}; if (!c.unit) errs.unit = "단위를 골라 주세요."; const mt = readMetric(c, errs); if (formErr(errs)) return;
      const doc = {...p, metric:mt}; delete doc.id; run(() => api.putProject(c.pid, doc), () => { ["pj-ms","pj-mt","pj-unit"].forEach(k => delete S.drafts[k]); closeSheet(); toast("수치 기록을 켰어요"); }); return; }
    case "ptoggle-reply": { const p = S.feed[pid]; run(() => api.editPost(pid, {noReply:!p.noReply}), () => { closeSheet(); toast(p.noReply ? "답글 기능을 켰어요" : "답글 기능을 껐어요"); }); return; }
    case "ptoggle-only": { const p = S.feed[pid]; run(() => api.editPost(pid, {onlyMe:!p.onlyMe}), () => { closeSheet(); toast(p.onlyMe ? "공개로 바꿨어요" : "비공개로 바꿨어요"); }); return; }
    case "ptoggle-likes": { const p = S.feed[pid]; run(() => api.editPost(pid, {hideLikes:!p.hideLikes}), () => { closeSheet(); toast(p.hideLikes ? "좋아요 수를 다시 보여줘요" : "좋아요 수를 숨겼어요"); }); return; }
    case "phide": ask({t:"이 스토리를 숨길까요?", d:"커뮤니티와 프로필에서 이 스토리가 더 이상 보이지 않아요.", ok:"숨기기"}, () => { const st = getSet(); run(() => api.putMine("settings", {kind:"settings", ...st, hidePosts:[...st.hidePosts, pid].slice(-500)}), () => { closeSheet(); toast("스토리를 숨겼어요"); if (S.view.name === "post") history.back(); }); }); return;
    case "editpost": { e.stopPropagation(); const p = S.feed[pid]; if (!p) return; S.drafts["ep-text"] = p.text || ""; if (typeof p.value === "number") S.drafts["ep-val"] = String(p.value); else delete S.drafts["ep-val"]; openSheet({type:"postedit", pid, ref:p.ref && p.ref.type === "project" ? {type:"project", id:p.ref.id, label:p.ref.label} : null, photos:Array.from({length:p.imgs || 0}, (_, i) => mediaSrc(imgKey(p, i))), phChanged:false}); return; }
    case "ep-addph": preserveSheetDrafts(); choosePhotos(true, list => { const cc = S.compose; if (!cc || cc.type !== "postedit") return; cc.photos = (cc.photos || []).concat(list).slice(0, MAX_IMGS); cc.phChanged = true; renderSheet(); }); return;
    case "ep-rmph": preserveSheetDrafts(); c.photos.splice(+b.dataset.i, 1); c.phChanged = true; renderSheet(); return;
    case "submit-postedit": { const p = S.feed[c.pid]; if (!p) return closeSheet(); const text = ($("#ep-text").value||"").trim(), patch = {text}, vEl = $("#ep-val");
      const refFixed = p.ref && p.ref.type !== "project", oldId = p.ref && p.ref.type === "project" ? p.ref.id : null, newId = refFixed ? oldId : (c.ref && c.ref.id) || null;
      if (!refFixed && newId !== oldId){ patch.ref = newId ? {type:"project", id:newId, label:S.projects[newId].title} : null; patch.value = null; }
      if (vEl){ const v = vEl.value.trim(); if (v){ const n = parseNum(v); if (n == null){ toast("숫자만 넣어 주세요"); return; } patch.value = n; } else patch.value = null; }
      const ph = c.phChanged ? c.photos : null, nImg = ph ? ph.length : (p.imgs || 0), hasRef = refFixed || !!newId;
      if (!text && !nImg && typeof patch.value !== "number" && !hasRef){ toast("내용을 넣어 주세요"); return; }
      if (ph && ph.some(x => !x)){ toast("사진을 아직 불러오는 중이에요. 잠시 후 다시 눌러 주세요"); return; }
      patch.editedAt = Date.now();
      run(async () => { if (ph){ const list = []; for (const src of ph) list.push(await asDataUrl(src)); await api.setPostPhotos(c.pid, list); } await api.editPost(c.pid, patch); },
        () => { delete S.drafts["ep-text"]; delete S.drafts["ep-val"]; closeSheet(); toast("스토리를 수정했어요"); }); return; }
    case "qcheck": { const q = S.mine[id]; if (!q || !S.canWrite) return; const k = today(), was = !!(q.done||{})[k];
      const go0 = end => { const cur = S.mine[id]; if (!cur){ end(); return; } const done = {...(cur.done||{})}; if (!!done[k] !== was){ end(); return; } if (was) delete done[k]; else done[k] = Date.now();
        run(() => api.putMine(id, {...cur, done}), r => { doneToast(!was, r); if(!was)S.pop={id,at:Date.now()};}).finally(end); };
      if (was) ask(undoAsk("habit", id, k), () => chkGo(b, false, go0)); else chkGo(b, true, go0); return; }
    case "shareq": { const q = S.mine[id]; if (!q) return; openCompose({ref:habitSnap(q), fixed:true, title:`🔥 ${esc(q.name)}<br>${streakOf(q).cur}일째 해냈어요`}); return; }
    case "mcheck": { const m = S.mine[id]; if (!m || !S.canWrite) return; const nd = !m.done;
      const go0 = end => { const cur = S.mine[id]; if (!cur || !!cur.done === nd){ end(); return; } run(() => api.putMine(id, missionDone(cur, nd)), r => { doneToast(nd, r); if(nd)S.pop={id,at:Date.now()};if (m.projectId) syncProgress(m.projectId); }).finally(end); };
      if (!nd) ask(undoAsk("task", id), () => chkGo(b, false, go0)); else chkGo(b, true, go0); return; }
    case "sharem": { const m = S.mine[id], pj = m && S.projects[m.projectId]; if (!pj) return; openCompose({ref:{type:"mission", id:pj.id, label:pj.title, mission:m.name}, fixed:true, title:"✅ 미션 완료"}); return; }
    case "buy": { const r = S.mine[id], pr = priceOf(r); if ((MY ? MY.gold : 0) < pr) return;
      openSheet({type:"buyconf", id}); return; }
    case "buyok": { const r = S.mine[c.id]; if (!r) return closeSheet(); const pr = priceOf(r); if ((MY ? MY.gold : 0) < pr){ closeSheet(); toast("코인이 부족해요"); return; }
      const pid = uid8(); run(async () => { await api.redeem(r.id, pid); await api.purchaseAction(pid, "use"); }, () => { rewardSheet({emoji:"🎁", title:`'${esc(r.name)}' 구매 완료!`, g:-pr}); toast(`<span class="num">−${fmt(pr)}코인</span>`); }); return; }
    case "emocustom": S.planner.custom = true; reDiary(); setTimeout(() => { const x = $("#pl-emo"); x && x.focus(); }, 0); return;
    case "emoadd": { const v = (($("#pl-emo")||{}).value||"").trim(); if (!v){ toast("감정을 적어 주세요"); return; } S.planner.extra = [...new Set([...(S.planner.extra||[]), v])]; S.planner.emo = v; S.planner.custom = false; S.planner.emoOpen = false; delete S.drafts["pl-emo"]; reDiary(); return; }
    case "hset": S.qmTab = "daily"; go("qmanage"); return;
    case "qmtab": S.qmTab = b.dataset.t === "daily" ? "daily" : "main"; scrollTo(0, 0); break;
    case "archive": openSheet({type:"archive"}); return;
    case "unarch": { const q = S.mine[id]; if (!q) return; run(() => api.putMine(id, {...q, active:true}), () => { toast(`'${esc(q.name)}' 보관을 해제했어요`); if (S.compose && S.compose.type === "archive") renderSheet(); }); return; }
    case "pemo": S.planner.emo = S.planner.emo === b.dataset.v ? null : b.dataset.v; S.planner.emoOpen = false; reDiary(); return;
    case "jemo": S.planner.emoOpen = !S.planner.emoOpen; if (!S.planner.emoOpen) S.planner.custom = false; reDiary(); return;
    case "pedit": { const d = S.mine["d-"+today()]; S.planner = {...S.planner, edit:true, cond:d ? d.cond : 70, emo:d ? d.emo : null, share:d ? !!diaryPost("d-"+today()) : S.planner.share}; S.drafts["pl-text"] = d ? d.text : ""; break; }
    case "psave": saveDiary(false); return;
    case "jdate": if (c) { c._dp = null; c._dpm = null; } jLoad(b.dataset.v); return;
    case "jdpick": { const el = $("#pl-text"); if (el) S.drafts["pl-text"] = el.value; c._dp = c._dp === "jd" ? null : "jd"; c._dpm = null; renderSheet(); return; }
    case "jdclose": { const el = $("#pl-text"); if (el) S.drafts["pl-text"] = el.value; c._dp = null; renderSheet(); return; }
    case "dedit": { e.stopPropagation(); const d = S.mine[id]; if (!d) return; const from = S.compose && S.compose.type === "logs" ? "logs" : null;
      S.planner = {cond:d.cond ?? 70, emo:d.emo || null, share:!!diaryPost(id), date:d.date, edit:true, ro:false, from}; S.drafts["pl-text"] = d.text || ""; openSheet({type:"diary"}); return; }
    case "ldel": { if (S.armed !== "ld"+id){ arm("ld"+id); if (S.compose && S.compose.type === "diary") renderSheet(); return; } S.armed = null; const post = diaryPost(id), from = S.planner.from;
      run(async () => { await api.delMine(id); if (post) await api.delPost(post.id); }, () => { S.planner = {cond:70, emo:null, share:false}; delete S.drafts["pl-text"]; if (S.compose){ S.compose.noSave = true; closeSheet(); } toast("저널을 삭제했어요"); if (from === "logs") openSheet({type:"logs"}); }); return; }
    case "pdone": { { const L = goalLeft(S.projects[pid]); if (goalBlocked(L)){ toast(goalLeftMsg(L), 3200); return; } } doneProject(pid); return; } /* 누르면 바로 달성(되돌리기는 달성 줄의 버튼) */
    case "pdone2": { const p = S.projects[pid]; if (!p) return; { const L = goalLeft(p); if (goalBlocked(L)){ toast(goalLeftMsg(L), 3200); return; } } doneProject(pid); return; }
    case "pcancel": { const p = S.projects[pid]; if (!p) return; const sp = isProj(p);
      ask({t:`이 ${sp ? "스테이지" : "메인 퀘스트"}를 포기할까요?`, ok:"포기하기" /* 설명 없음(2026-12-21 사용자 요청) */, check:habitChk(pid)}, arch => { if (arch) archiveLinked(pid).catch(() => {}); cancelProject(pid); }); return; }
    case "pdue": { const p = S.projects[pid]; if (!p) return; openSheet({type:"pdue", pid, end:addD(today(), 7)}); return; }
    case "pext-go": { const p = S.projects[c.pid]; if (!p) return; if (!c.end || c.end <= today()){ toast("오늘 이후 날짜를 골라 주세요"); return; } const d = {...p, end:c.end}; delete d.id;
      run(() => api.putProject(c.pid, d), () => { closeSheet(); toast(`${fmtD(c.end)}까지 연장했어요`); }); return; }
    /* 달성(완료) 취소: 진행 중으로 되돌리고 그때 받은 보상은 경제 규칙대로 회수된다. 완료한 스테이지를 되돌리면 달성한 메인 퀘스트도 함께 되돌린다 */
    case "pundone": { const p = S.projects[pid]; if (!p || p.status !== "done") return; const sp = isProj(p), par = sp && S.projects[p.parentId], both = !!(par && par.status === "done");
      ask({t:`${sp ? "스테이지 완료를" : "메인 퀘스트 달성을"} 취소할까요?`, d:`${p.title}\n진행 중으로 돌아가요.${both ? `\n메인 퀘스트 '${par.title}'의 달성도 함께 취소돼요.` : ""}`, ok:"되돌리기"}, () => {
        const back = x => { const d = {...x, status:"active"}; delete d.id; delete d.doneAt; return d; };
        run(async () => { await api.putProject(pid, back(p)); if (both) await api.putProject(par.id, back(par)); }, () => { if (sp) syncProgress(p.parentId); toast(`${sp ? "완료를" : "달성을"} 취소했어요`); }); }); return; }
    case "prestore": { const p = S.projects[pid]; if (!p) return; const d = {...p, status:"active"}; delete d.id; delete d.cancelAt;
      run(() => api.putProject(pid, d), () => { if (isProj(p)) syncProgress(p.parentId); toast("다시 진행해요"); }); return; }
    case "pdel": if (S.armed === "px"+pid){ S.armed = null; const sp = isProj(S.projects[pid]); run(async () => { const ids = [pid, ...subsOf(pid).map(x => x.id)]; for (const m of mineOf("mission").filter(m => ids.includes(m.projectId))) await api.delMine(m.id); for (const x of subsOf(pid)) await api.delProject(x.id); await api.delProject(pid); }, () => { closeSheet(); toast(sp ? "스테이지를 삭제했어요" : "메인 퀘스트를 삭제했어요"); history.back(); }); } else { arm("px"+pid); if (S.compose) renderSheet(); } return;
    case "mlog": e.stopPropagation(); delete S.drafts["ml-val"]; delete S.drafts["ml-text"]; openSheet({type:"mlog", pid, share:false}); setTimeout(() => { const x = $("#ml-val"); x && x.focus(); }, 50); return;
    case "submit-mlog": { const pj = S.projects[c.pid]; if (!pj) return; const v = parseNum(($("#ml-val")||{}).value); if (v == null){ toast("숫자를 넣어 주세요"); return; }
      if (c.share){ const text = (($("#ml-text")||{}).value||"").trim(); run(() => api.addPost({ref:{type:"project", id:pj.id, label:pj.title}, text, mood:null, value:v}, []), () => { delete S.drafts["ml-val"]; delete S.drafts["ml-text"]; closeSheet(); toast("기록하고 커뮤니티에 공유했어요"); }); return; }
      const key = "ml-" + pj.id, old = S.mine[key] || {kind:"mlog", projectId:pj.id, logs:[]}; const doc = {kind:"mlog", projectId:pj.id, logs:[...(old.logs||[]), {v, at:Date.now()}]};
      run(() => api.putMine(key, doc), () => { delete S.drafts["ml-val"]; closeSheet(); toast(`📈 ${numFmt(v)}${esc(pj.metric.unit)} 기록했어요`); }); return; }
    /* 수치 기록 끄기: 퀘스트의 수치 설정만 끈다. 남긴 기록은 지우지 않아서 다시 켜면 이어서 보인다 */
    case "mlog-off": { const pj = S.projects[c.pid]; if (!pj) return; ask({t:"수치 기록을 끌까요?", d:"이 퀘스트의 진행률은 수치 대신 스테이지·미션으로 계산돼요. 지금까지 남긴 기록은 지우지 않아서, 같은 단위로 다시 켜면 이어서 볼 수 있어요.", ok:"끄기", safe:true}, () => {
        const doc = {...pj, metric:null}; delete doc.id; run(() => api.putProject(pj.id, doc), () => { closeSheet(); toast("수치 기록을 껐어요"); }); }); return; }
    case "mlhist": c.hist = !c.hist; c.editId = null; renderSheet(); return;
    case "mlh-edit": delete S.drafts["mlh-val"]; c.editId = id; S.armed = null; renderSheet(); setTimeout(() => { const el = $("#mlh-val"); if (el && el.focus) el.focus(); }, 30); return;
    case "mlh-cancel": c.editId = null; delete S.drafts["mlh-val"]; renderSheet(); return;
    case "mlh-save": case "mlh-del": { const pj = S.projects[c.pid]; if (!pj) return; const priv = id.includes("~");
      let v; if (a === "mlh-save"){ v = parseNum((($("#mlh-val")||{}).value) ?? S.drafts["mlh-val"]); if (v == null){ toast("숫자를 넣어 주세요"); return; } }
      else if (S.armed !== "mlh" + id){ S.armed = "mlh" + id; renderSheet(); return; }
      S.armed = null; const done = () => { c.editId = null; delete S.drafts["mlh-val"]; renderSheet(); toast(a === "mlh-save" ? "기록을 수정했어요" : priv ? "기록을 삭제했어요" : "스토리는 남기고 수치만 뺐어요"); };
      if (priv){ const [key, ix] = [id.slice(0, id.lastIndexOf("~")), +id.slice(id.lastIndexOf("~") + 1)], d0 = S.mine[key]; if (!d0) return; const logs = [...(d0.logs || [])];
        if (a === "mlh-save") logs[ix] = {...logs[ix], v}; else logs.splice(ix, 1); const doc = {...d0, logs}; delete doc.id; run(() => api.putMine(key, doc), done); }
      else run(() => api.editPost(id, a === "mlh-save" ? {value:v} : {value:null}), done);
      return; }
    case "rolldis": LS.set("rolldis", today()); break;
    case "rolldel": { if (S.armed !== "rolldel") return; S.armed = null; const t0 = today(), ls = mineOf("mission").filter(m => !m.done && m.origDue && m.origDue < t0 && m.due === t0), pjs = new Set(ls.map(m => m.projectId).filter(Boolean));
      run(async () => { for (const m of ls) await api.delMine(m.id); }, () => { toast(`지난 미션 ${ls.length}개를 삭제했어요`); pjs.forEach(syncProgress); }); return; }
    case "bdfold": { try { const r = b.getBoundingClientRect(); window.__bdBtnRect = {left:r.left, top:r.top, width:r.width, height:r.height}; } catch {} const fold = LS.get("bdfold", false) !== true, card = $(".cside .cbd"), r0 = card && card.getBoundingClientRect(), ghost = fold && card ? card.cloneNode(true) : null;
      LS.set("bdfold", fold); render(); bdMotion(fold, r0, ghost); return; }
    case "stfoldall": LS.set("stfoldall", LS.get("stfoldall", false) !== true); break;
    case "cvfoldall": { LS.set("cvfoldall", LS.get("cvfoldall", false) !== true); break; }
    case "cvopenm": { LS.set("cvopenall", LS.get("cvopenall", false) !== true); break; } /* 휴대폰: 하나 접고 펴면 모든 카드가 함께 */
    case "cvfoldq": { const l = LS.get("cvfoldq", []), i = l.indexOf(pid); if (i >= 0) l.splice(i, 1); else l.push(pid); LS.set("cvfoldq", l); break; }
    case "cvfold": { const l = LS.get("cvopen", []), i = l.indexOf(pid); if (i >= 0) l.splice(i, 1); else l.push(pid); LS.set("cvopen", l); break; }
    case "mfold": { const l = LS.get("mopen", []), k = b.dataset.k; LS.set("mopen", l.includes(k) ? l.filter(x => x !== k) : [...l, k]); break; }
    case "gtmore": { const cur = S.gtN && S.gtN.pid === pid ? S.gtN.n : 10; S.gtN = {pid, n:cur + 10}; break; }
    case "gdone": S.gDone = S.gDone === pid ? null : pid; break;
    case "actmore": S.actN = (S.actN || 10) + 10; break;
    case "jfold": { const k = b.dataset.k; if (!S.jOpen) S.jOpen = new Set(); S.jOpen.has(k) ? S.jOpen.delete(k) : S.jOpen.add(k); if (S.compose && S.compose.type === "logs"){ renderSheet(); return; } break; }
    case "tmset": { preserveSheetDrafts(); keepEvFields(c); const tk = b.dataset.tk || "time";
      if (tk === "remind"){ if (rbMode(c)){ if (c.rbi == null) c.rbi = 2; } else if (!c.remind) c.remind = "09:00"; c._tw = !(c._tw && TK(c) === "remind"); c._tk = "remind"; if (c._tw){ c._dp = null; c._pp = null; } renderSheet(); return; } if (!c.time) c.time = c.type === "hedit" || c.kind === "daily" ? "09:00" : defT(c.due); if ((tk === "etime" || ((c.type === "taskadd" || c.type === "tedit") && !c.ev)) && (!c.etime || c.etime <= c.time)) c.etime = addMin(c.time, 60);
      if (c.etime && c._tw && TK(c) === "time" && tk !== "time" && (c.edate || c.due) === c.due && (c.etime || "") <= (c.time || "")) c.etime = addMin(c.time, 60);
      c._tw = !(c._tw && TK(c) === tk); c._tk = tk; if (c._tw){ c._dp = null; c._pp = null; } renderSheet(); return; }
    case "remclear": preserveSheetDrafts(); keepEvFields(c); c.remind = null; c.rbi = null; if (TK(c) === "remind") c._tw = false; renderSheet(); return;
    case "tmdone": c._tw = false; if (c.etime && TK(c) === "time" && (c.edate || c.due) === c.due && (c.etime || "") <= (c.time || "")) c.etime = addMin(c.time, 60); renderSheet(); return;
    case "suggest": { const n = b.dataset.v, lv = (SUGGEST.find(x => x[0] === n)||[])[1] || "easy"; if (dupQ(n)){ toast(DUPMSG); return; } b.disabled = true;
      run(() => api.putMine(uid8(), {kind:"quest", name:n, days:[0,1,2,3,4,5,6], lv, active:true, done:{}, createdAt:Date.now()}), () => toast(`🔥 '${esc(n)}' 추가`)); return; }
    case "hedit": { e.stopPropagation(); const q = S.mine[id]; if (!q || !S.canWrite) return; S.drafts["he-name"] = q.name; const r = qRepeat(q), onD = b.dataset.d || null, ovT = onD ? (q.timeOn || {})[onD] : null;
    openSheet({type:"hedit", id, remind:q.remind || null, rbi:rbInit(q), projectId:q.projectId && S.projects[q.projectId] ? q.projectId : null, onDate:onD, dayT:ovT || null, place:q.place || "", after:q.afterId ? "" : (q.after || ""), afterId:q.afterId || null, area:areasOf(q), days:((r.days||q.days||[])).slice(), hlv:lvKey(q.lv), time:q.time||"09:00", rpt:r.type,
      rweeks:r.weeks||2, revery:r.every||3, rday:r.day||15, rmonths:r.months||1, rmode:r.type === "monthwd" ? "wd" : r.day >= 31 ? "last" : "day", rnth:r.nth||1, rwd:r.wd ?? 1, ron:r.on||2, roff:r.off||1, roffd:(r.offDays || []).slice(),
      ranchor:r.anchor || activityDate(q.createdAt) || today()}); return; }
    case "submit-hedit": { const q = S.mine[c.id], name = String(fval("he-name")).trim(), errs = {}; if (!name) errs.name = "이름을 적어 주세요."; else if (dupQ(name, c.id)) errs.name = DUPMSG;
      // 요일은 매주·격주일 때만 필요(매일·하고 쉬기·N일마다·매월은 요일 없음)
      const rp2 = buildRepeat(c); if (needsDays(rp2.type) && !rp2.days.length) errs.days = "요일을 하나 이상 골라 주세요.";
      if (!c.time) errs.time = "시간을 골라 주세요."; if (formErr(errs)) return;
      const tOn = {...(q.timeOn || {})}, had = c.onDate ? tOn[c.onDate] : null;
      if (c.onDate){ if (c.dayT && c.dayT !== c.time) tOn[c.onDate] = c.dayT; else delete tOn[c.onDate]; }
      const dayMsg = c.onDate && (tOn[c.onDate] || null) !== (had || null);
      run(() => api.putMine(c.id, {...q, name, ...readPlan(c, true), time:c.time, timeOn:tOn, repeat:rp2, days:rp2.days||[], lv:c.hlv, area:c.area||[], projectId:c.projectId || null}), () => { closeSheet(); toast(dayMsg ? (tOn[c.onDate] ? "그날 시간을 바꿨어요" : "원래 시간으로 되돌렸어요") : "저장했어요"); }); return; }
    case "hrevert": preserveSheetDrafts(); c.dayT = null; if (TK(c) === "dayT") c._tw = false; renderSheet(); return; /* 그날만 바꾼 시간 취소(저장하면 원래 시간으로) */
    case "hday": preserveSheetDrafts(); c.dayT = c.dayT || c.time || "09:00"; c._tk = "dayT"; c._tw = true; c._pp = null; renderSheet(); return;
    case "htoggle": { const q = S.mine[c.id]; run(() => api.putMine(c.id, {...q, active:q.active === false}), () => { closeSheet(); toast(q.active === false ? "보관을 해제했어요" : "보관했어요"); }); return; }
    case "hcheckd": { e.stopPropagation(); const q = S.mine[id]; if (!q || !S.canWrite) return; const d = b.dataset.d; if (d !== today()){ toast("지난 날짜는 바꿀 수 없어요"); return; } const was = !!(q.done||{})[d];
      const go0 = end => { const cur = S.mine[id]; if (!cur){ end(); return; } const dn = {...(cur.done||{})}; if (!!dn[d] !== was){ end(); return; } if (was) delete dn[d]; else dn[d] = Date.now(); run(() => api.putMine(id, {...cur, done:dn}), r => doneToast(!was, r)).finally(end); };
      if (was) ask(undoAsk("habit", id, d), () => chkGo(b, false, go0)); else chkGo(b, true, go0); return; }
    case "hdel": { const hid = c.id; if (S.armed !== "hd"+hid){ arm("hd"+hid); renderSheet(); return; } S.armed = null; run(() => api.delMine(hid), () => { closeSheet(); toast("일일 퀘스트를 삭제했어요"); }); return; }
    case "submit-add": { const name = String(fval("ad-name")).trim(), K = c.kind, errs = {};
      if (!name) errs.name = "무엇을 할지 적어 주세요.";
      if (K === "once" && !c.due) errs.due = "날짜를 골라 주세요."; else if (K === "once" && !c.time) errs.time = "시간을 골라 주세요.";
      if (K === "daily" && !c.rpt) errs.rpt = "반복을 골라 주세요.";
      if (K === "daily" && c.rpt){ const rp0 = buildRepeat(c); if (needsDays(rp0.type) && !rp0.days.length) errs.days = "요일을 하나 이상 골라 주세요."; if (name && dupQ(name)) errs.name = DUPMSG; }
      if (K === "daily" && !c.time) errs.time = "시간을 골라 주세요.";
      const big0 = K !== "once" && K !== "daily"; if (big0 && !c.end) errs.end = "마감일을 골라 주세요."; if (K === "sub" && !c.parentId) errs.parentId = "메인 퀘스트를 골라 주세요.";
      const mt0 = big0 ? readMetric(c, errs) : null; if (formErr(errs)) return;
      const nid0 = c.noteId, done0 = () => { ["ad-name","ad-end","pj-ms","pj-mt","pj-unit"].forEach(k => delete S.drafts[k]); closeSheet(); dumpDone(c); if (nid0) markNoteSent(nid0); };
      if (K === "once"){ const pj = c.projectId || null; run(() => api.putMine(uid8(), {kind:"mission", name, ...readPlan(c, false), lv:c.lv||"normal", area:(c.area||[]).slice(0,2), due:c.due||"", time:c.due ? (c.time||"") : "", period:c.due ? (c.period||"") : "", today:false, projectId:pj, done:false, createdAt:Date.now()}), () => { done0(); toast("✅ 미션을 추가했어요"); if (pj) syncProgress(pj); }); return; }
      if (K === "daily"){ const rp = buildRepeat(c); run(() => api.putMine(uid8(), {kind:"quest", name, ...(c.noteId ? {noteId:c.noteId} : {}), ...readPlan(c, true), time:c.time, repeat:rp, days:rp.days||[], lv:c.hlv||"easy", area:c.area||[], projectId:c.projectId || null, active:true, done:{}, ...(c.noteId ? {noteId:c.noteId} : {}), createdAt:Date.now()}), () => { done0(); toast("🔥 일일 퀘스트를 만들었어요"); }); return; }
      if (K === "sub"){ const mt = mt0; const pidN = uid8(), par = c.parentId, end = c.end || "";
        run(async () => { await api.putProject(pidN, {cover:await saveCover(c), coverPos:c.cover && posFull(cvPos(c)) || null, owner:S.me, parentId:par, title:name, start:today(), end, status:c.pstat === "planned" ? "planned" : "active", area:c.area||[], metric:mt, progress:{done:0,total:0}, createdAt:Date.now()}); },
          () => { done0(); syncProgress(par); toast("🔗 스테이지를 만들었어요"); openGoal(pidN); }); return; }
      const metric = mt0;
      const pidN = uid8(), end = c.end || "";
      run(async () => await api.putProject(pidN, {cover:await saveCover(c), coverPos:c.cover && posFull(cvPos(c)) || null, owner:S.me, title:name, ...(c.noteId ? {noteId:c.noteId} : {}), start:today(), end, status:c.pstat === "planned" ? "planned" : "active", area:c.area||[], metric, progress:{done:0,total:0}, createdAt:Date.now()}),
        r => { done0(); toast(gainTxt(r) ? `🎯 첫 메인 퀘스트를 만들었어요 · <b class="num">${gainTxt(r)}</b>` : "🎯 메인 퀘스트를 만들었어요"); openGoal(pidN); }); return; }
    case "tedit": { e.stopPropagation(); const m = S.mine[id]; if (!m || !S.canWrite) return; S.drafts["te-name"] = m.name; S.drafts["te-note"] = m.note || ""; openSheet({type:"tedit", id, remind:m.remind || null, rbi:rbInit(m), area:areasOf(m).length ? areasOf(m) : (m.projectId ? areaUp(m.projectId).slice(0, 2) : []), place:m.place || "", time:m.time || "", etime:m.etime || "", lv:m.lv || "normal", due:m.period ? m.due : dueOf(m), period:m.period || "", projectId:m.projectId || null}); return; }
    case "submit-tedit": { const m = S.mine[c.id], name = String(fval("te-name")).trim(); if (formErr({...(!name ? {name:"미션 이름을 적어 주세요."} : {}), ...(!c.due ? {due:"날짜를 골라 주세요."} : !c.time ? {time:"시간을 골라 주세요."} : {})})) return;
      const old = m.projectId, nm = {...m, name, ...readPlan(c, false), note:($("#te-note").value||"").trim(), lv:c.lv, area:(c.area||[]).slice(0,2), projectId:c.projectId || null, due:c.due || "", time:c.due ? (c.time||"") : "", etime:c.due && c.time && c.etime > c.time ? c.etime : "", period:c.due ? (c.period||"") : "", today:false};
      run(() => api.putMine(c.id, nm), () => { closeSheet(); toast("저장했어요"); if (old) syncProgress(old); if (nm.projectId && nm.projectId !== old) syncProgress(nm.projectId); }); return; }
    case "tdel": { const tid = c.id; if (S.armed !== "td"+tid){ arm("td"+tid); renderSheet(); return; } S.armed = null; const pj = S.mine[tid].projectId;
      run(() => api.delMine(tid), () => { closeSheet(); toast("미션을 삭제했어요"); if (pj) syncProgress(pj); }); return; }
    case "share-after": { const sh = c.share; closeSheet(); openCompose({ref:sh.ref, fixed:true, title:sh.title}); return; }
    case "rw-rep": preserveSheetDrafts(); c.repeat = c.repeat === "once" ? "repeat" : "once"; renderSheet(); return;
    case "submit-reward": { const name = String(fval("rw-name")).trim(), typed = String(fval('rw-cost')).replace(/,/g,'').trim(), cost = typed ? Number(typed) : Number(c.cost);
      if (formErr({...(!name ? {name:"보상 이름을 적어 주세요."} : {}), ...(!Number.isSafeInteger(cost) || cost < 1 ? {cost:typed ? "가격은 1 이상의 정수로 적어 주세요." : "가격을 적어 주세요."} : {})})) return;const id0=c.id||uid8(),old=c.id?S.mine[c.id]:null;
      const doc = {...(old || {}), kind:"reward", name, cost, repeat:c.repeat === 'once' ? 'once' : 'repeat', rt:c.rt === "get" ? "get" : "do", img:c.img || null, imgPos:c.img && posFull(cvPos(c)) || null, createdAt:(old && old.createdAt) || Date.now()}; delete doc.id; delete doc.tier;
      run(() => api.putMine(id0, doc), () => { delete S.drafts["rw-name"]; closeSheet(); toast(c.id ? "보상을 수정했어요" : "🎁 보상을 등록했어요"); }); return; }
    case "rtset": preserveSheetDrafts(); S.drafts["rw-name"] = ($("#rw-name") || {}).value || S.drafts["rw-name"] || ""; c.cost = ($("#rw-cost") || {}).value ?? c.cost; c.rt = b.dataset.v; renderSheet(); return;
    case "gmpick": { if (S.gmV && S.gmV.p === pid){ S.gmV = null; S.gmDate = null; schedule(); return; } /* 주·월 보기 중이면 먼저 전체로. 날짜를 고른 상태(예: 오늘)에서 누르면 달력을 다시 연다(달력의 '전체 보기'로 전체) */ const all = (S._gmAll && S._gmAll.p === pid ? S._gmAll.list : []), cnt = {}; for (const m of all){ const d = dueOf(m) || ""; cnt[d] = (cnt[d] || 0) + 1; } openSheet({type:"gmpick", pid, cnt}); return; }
    case "gmall": S.gmV = null; S.gmDate = null; schedule(); return;
    case "gmtoday": { const on = S.gmDate && S.gmDate.p === pid && S.gmDate.d === today(); S.gmDate = on ? null : {p:pid, d:today()}; S.gmV = null; schedule(); return; }
    case "gmset": S.gmDate = b.dataset.v ? {p:c.pid, d:b.dataset.v} : null; S.gmV = null; closeSheet(); schedule(); return;
    case "hyear": e.stopPropagation(); openSheet({type:"hyear", id}); return;
    case "hyy": c.y = +b.dataset.v; renderSheet(); return;
    case "gmv": { const on = S.gmV && S.gmV.p === pid && S.gmV.v === b.dataset.v; S.gmV = on ? null : {p:pid, v:b.dataset.v, d:(S.gmV && S.gmV.p === pid && S.gmV.d) || (S.gmDate && S.gmDate.p === pid && S.gmDate.d) || today()}; S.gmDate = null; schedule(); return; }
    case "gmnav": { if (!S.gmV) return; const n = +b.dataset.v, D1 = pd(S.gmV.d); if (S.gmV.v === "week") S.gmV.d = addD(S.gmV.d, 7 * n); else { D1.setDate(1); D1.setMonth(D1.getMonth() + n); S.gmV.d = dk(D1.getTime()); } schedule(); return; }
    case "gmday": S.gmDate = {p:pid, d:b.dataset.v}; S.gmV = null; schedule(); return;
    case "gmym": c.ym = b.dataset.v; renderSheet(); return;
    case "rwsub": S.rwSub = b.dataset.v === "get" || b.dataset.v === "hist" ? b.dataset.v : "do"; schedule(); return;
    case "redit": { const r = S.mine[id]; if (!r) return; S.drafts["rw-name"] = r.name; openSheet({type:"reward", id, cost:priceOf(r), img:r.img || null, pos:posFull(r.imgPos), repeat:r.repeat === "once" ? "once" : "repeat", rt:rType(r)}); return; }
    case "rimg": choosePhotos(false, async list => { if (!S.compose || S.compose.type !== "reward") return; S.compose.img = await shrinkImg(list[0], 640, 90000); S.compose.cvMenu = false; S.compose.pos = ""; renderSheet(); }); return;
    case "rimgdel": c.img = null; c.cvMenu = false; c.pos = ""; renderSheet(); return;
    case "rdel": { const rid = c.id; if (S.armed !== "rd"+rid){ arm("rd"+rid); renderSheet(); return; } S.armed = null; run(() => api.delMine(rid), () => { closeSheet(); toast("보상을 삭제했어요"); }); return; }
    case "submit-post": { const text = ($("#po-text").value||"").trim(); let value;
      const vEl = $("#po-val"), errs = {}; if (vEl && vEl.value.trim()){ value = numStrict(vEl.value); if (value == null){ errs.val = "숫자로 적어 주세요. 예: 150"; value = undefined; } }
      if (!text && !c.photos.length && value === undefined && !c.ref) errs.text = "글이나 사진을 넣어 주세요."; if (formErr(errs)) return;
      const post = {ref:c.ref||null, text, mood:c.mood||null}; if (value !== undefined) post.value = value;
      run(() => api.addPost(post, c.photos), () => { const np = (c.photos || []).length; ["po-text","po-val"].forEach(k => delete S.drafts[k]); closeSheet(); toast(community && np ? `커뮤니티에 공유했어요 · 사진 ${np}장을 올리는 중이에요` : "커뮤니티에 공유했어요"); if (S.view.name !== "project") go("feed"); }); return; }
    case "submit-reply": { const text = ($("#rp-text").value||"").trim(); if (!text){ toast("답글을 적어 주세요"); return; }
      run(() => api.addReply(c.pid, text, c.cid), () => { delete S.drafts["rp-text"]; const p0 = c.pid; closeSheet(); toast("답글을 남겼어요"); if (!(S.view.name === "post" && S.view.pid === p0)) openPost(p0); }); return; }
    case "pf-pick": if (!S.compose || S.compose.type !== "profile"){ const n = $("#nick"); if (n) S.drafts.nick = n.value; choosePhotos(false, async list => { S.ob = {...S.ob, face:await shrinkImg(list[0], 480, 60000), avatarStyle:"photo"}; schedule(); }); return; } /* 프로필 만들기 화면 */
      choosePhotos(false, async list => { if (!S.compose || S.compose.type !== "profile") return; ["ep-nick","ep-bio"].forEach(k => { const el = $("#"+k); if (el) S.drafts[k] = el.value; });
      S.compose.face = await shrinkImg(list[0], 480, 60000); S.compose.avatarStyle = "photo"; renderSheet(); }); return;
    case "pf-del": if (!S.compose || S.compose.type !== "profile"){ const n = $("#nick"); if (n) S.drafts.nick = n.value; S.ob = {...S.ob, face:"", avatarStyle:null}; schedule(); return; }
    { ["ep-nick","ep-bio"].forEach(k => { const el = $("#"+k); if (el) S.drafts[k] = el.value; }); c.face = ""; c.avatarStyle = null; renderSheet(); return; }
    case "doll-open": { const fromOb = !(c && c.type === "profile"), base = fromOb ? (S.ob && S.ob.doll) : (c.doll || prof(S.me).doll); if (c && c.type === "profile") ["ep-nick","ep-bio"].forEach(k => { const el = $("#"+k); if (el) S.drafts[k] = el.value; }); else { const n = $("#nick"); if (n) S.drafts.nick = n.value; }
      openSheet({type:"doll", cfg:cleanDoll(base) || (fromOb ? seedDoll("ob") : dollOf(S.me)), tab:"face", fromOb, back:fromOb ? null : c,
        step:DOLL2 && PART_N.gender > 1 && !(base && base.v === 2 && Number.isInteger(base.gender)) ? "gender" : null}); return; }
    case "doll-lock": { const t = b; t.classList.add("tipon"); clearTimeout(t._tip); t._tip = setTimeout(() => t.classList.remove("tipon"), 1800); return; } // 잠긴 색: 누르면 "Lv 2부터" 알림만
    case "doll-gender": c.cfg = cleanDoll({...c.cfg, gender:+b.dataset.v}); c.step = null; c.tab = "hair"; renderSheet(); return;
    case "doll-tab": c.tab = b.dataset.v; renderSheet(); return;
    case "doll-set": { const k = b.dataset.k; if (!(k in PART_N)) return; c.cfg = cleanDoll({...c.cfg, [k]:+b.dataset.v}); renderSheet(); return; }
    case "doll-rand": { const g = c.cfg && c.cfg.gender; c.cfg = randomDoll(); if (Number.isInteger(g)) c.cfg = cleanDoll({...c.cfg, gender:g}); renderSheet(); return; } // 무작위여도 고른 성별은 그대로
    case "doll-save": { const cfg = cleanDoll(c.cfg); if (!cfg) return;
      if (c.fromOb){ S.ob = {...(S.ob || {}), doll:cfg, avatarStyle:"doll"}; closeSheet(); render(); return; }
      const back = c.back; run(() => api.saveProfile({doll:cfg, avatarStyle:"doll"}), () => { if (back){ back.doll = cfg; back.avatarStyle = "doll"; closeSheet0(); openSheet(back); } else closeSheet(); }); return; }
    case "submit-handle": { const v = String(fval("ep-id")); if (formErr(handleError(v) ? {id:handleError(v)} : {})) return;
      S.busy = true; renderSheet(); idSave(v).then(m => { S.busy = false; if (m){ formErr({id:m}); return; } delete S.drafts["ep-id"]; closeSheet(); schedule(); }, () => { S.busy = false; formErr({id:"저장하지 못했어요. 잠시 후 다시 시도해 주세요."}); }); return; }
    case "submit-profile": { if (c.making) return; const nick = String(fval("ep-nick")).trim(), idEl = $("#ep-id"), idv = idEl && !idEl.disabled ? idEl.value : "";
      /* 이름은 10글자까지(2026-12-26). 예전에 정한 더 긴 이름은 고치지 않으면 그대로 둔다 */
      if (formErr({...(!nick ? {name:"이름을 적어 주세요."} : [...nick].length > 10 && nick !== prof(S.me).nick ? {name:"이름은 10글자까지 쓸 수 있어요."} : {}), ...(idEl && !idEl.disabled && handleError(idv) ? {id:handleError(idv)} : {})})) return;
      const bio = ($("#ep-bio").value||"").trim();
      const save = () => run(async () => { const fk = await storeFace(c.face); await api.saveProfile({nick, bio, color:S.swatch, ...(fk !== undefined ? {face:fk, avatarStyle:c.avatarStyle || null} : {})}); }, () => { delete S.drafts["ep-nick"]; delete S.drafts["ep-bio"]; closeSheet(); toast("프로필을 저장했어요"); });
      if (idEl && !idEl.disabled && normHandle(idv) !== ((S.handle && S.handle.handle) || "")){ S.drafts["ep-nick"] = nick; S.drafts["ep-bio"] = bio; S.drafts["ep-id"] = idv; S.busy = true; renderSheet();
        idSave(idv).catch(() => "저장하지 못했어요. 잠시 후 다시 시도해 주세요.").then(m => { S.busy = false; if (m){ formErr({id:m}); return; } delete S.drafts["ep-id"]; save(); }); return; }
      save(); return; }
    default: return;
  }
  schedule();
});
/* ID 칸: 입력하면 규칙을 먼저 보고, 맞으면 잠시 뒤 서버에 쓸 수 있는지 물어본다 */
let idTimer = 0;
document.addEventListener("input", e => { if (!e.target || e.target.id !== "ep-id") return; const c = S.compose; if (!c) return; S.drafts["ep-id"] = e.target.value; clearTimeout(idTimer);
  const show = (st, msg) => { c.idSt = st; c.idMsg = msg; const el = $("#idst"); if (el){ el.className = "idst " + st; el.textContent = msg; } };
  const v = e.target.value, err = v.trim() ? handleError(v) : ""; if (!v.trim()){ show("", ""); return; } if (err){ show("bad", err); return; }
  show("wait", "확인하는 중…"); idTimer = setTimeout(() => { if (!handleCan()) return; account.handle.check(normHandle(v)).then(r => { if ($("#ep-id") && $("#ep-id").value === v) show(r === "ok" || r === "mine" ? "good" : "bad", HANDLE_MSG[r] || handleError(v) || "쓸 수 없는 ID예요"); }, () => show("", "")); }, 400); });
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.id === "bd-in" && !e.isComposing && e.keyCode !== 229){ e.preventDefault(); bdAdd(e.target.value); return; }
  if (e.key === "Enter" && e.target.id === "ta-name" && !e.isComposing){ e.preventDefault(); const bt = document.querySelector('[data-act="submit-taskadd"]'); bt && bt.click(); return; }
  if (e.key === "Enter" && e.target.id === "pp-in" && !e.isComposing && e.keyCode !== 229){ e.preventDefault(); const bt = document.querySelector('[data-act="ppok"]'); bt && bt.click(); return; }
  if (e.key === "Escape" && S.compose && (S.compose._pp || S.compose._tw)){ S.compose._pp = null; S.compose._tw = false; renderSheet(); return; }
  if (e.key === "Escape" && document.body.classList.contains("drawer")){ drawer(false); return; }
  if (e.key === "Escape" && S.compose && !S.compose.required && !e.defaultPrevented) closeSheet(); /* 슬래시 메뉴 닫기 같은 Esc는 화면을 닫지 않는다 */
  if ((e.key === "Enter" || e.key === " ") && e.target.getAttribute && e.target.getAttribute("role") === "button"){ e.preventDefault(); e.target.click(); }
});
document.addEventListener("paste", e => { if (e.target.id !== "bd-in") return; const t = (e.clipboardData || window.clipboardData)?.getData("text") || ""; if (/\n/.test(t.trim())){ e.preventDefault(); bdAdd(t); } });
document.addEventListener("scroll", e => { const t = e.target; if (t && t.classList && t.classList.contains("wd-ggrid") && t.closest(".wd-goals")) S.wdGs = t.scrollLeft; }, true);
document.addEventListener("input", e => {
  if (e.target.id === "rs-word"){ const okb = $("#rs-ok"); if (okb) okb.disabled = String(e.target.value || "").trim() !== "삭제"; }
  /* Q-M13 글자 수: 카운터를 바로 고치고, 한도에 닿으면 오류색 */
  if (e.target.dataset && e.target.dataset.cnt){ const mx = +e.target.dataset.cnt, n0 = [...(e.target.value || "")].length, ce = document.getElementById("cnt-" + e.target.id); if (ce){ ce.textContent = `${n0}/${mx}`; ce.classList && ce.classList.toggle("full", n0 >= mx); } }
  /* Q-M04 숫자 칸: 숫자·쉼표·점 말고는 들어가지 않게 */
  if (e.target.dataset && e.target.dataset.num !== undefined && /[^0-9.,]/.test(e.target.value || "")) e.target.value = e.target.value.replace(/[^0-9.,]/g, "");
  if (e.target.id) S.drafts[e.target.id] = e.target.value;
  /* Q-M02 고친 칸의 오류 문구는 바로 지운다 */
  { const c0 = S.compose, k0 = c0 && c0.errs && Object.keys(FE_IN).find(k => FE_IN[k].includes(e.target.id)); if (k0 && c0.errs[k0]){ delete c0.errs[k0]; const fm = document.getElementById("fe-" + k0); if (fm && fm.remove) fm.remove(); if (e.target.removeAttribute){ e.target.removeAttribute("aria-invalid"); e.target.removeAttribute("aria-describedby"); } } }
  if (["ad-name","ta-name","te-name","he-name"].includes(e.target.id)) planPrev();
  if (e.target.id === "rw-cost" && S.compose && S.compose.type === "reward"){ const v = e.target.value.replace(/,/g,"").trim(); S.compose.cost = v; }
  if (e.target.id === "qm-q"){ QM().q = e.target.value; schedule(); }
  if (e.target.id === "nt-q"){ S.ntQ = e.target.value; schedule(); }
  if (e.target.id === "pj-unit") document.querySelectorAll(".uval").forEach(x => x.textContent = e.target.value);
  if (e.target.id === "pl-cond"){ S.planner.cond = +e.target.value; e.target.style.setProperty("--p", e.target.value + "%"); const v = e.target.parentNode.querySelector("#pl-cond-v"); if (v) v.textContent = e.target.value + "%"; }
});
document.addEventListener("change", e => { if (e.target.id === "set-lead"){ const st = getSet(), v = +e.target.value; if ([0,5,10,30,60].includes(v) && v !== st.pushLead) run(() => api.putMine("settings", {kind:"settings", ...st, pushLead:v})); return; } if (e.target.id === "ml-share" && S.compose && S.compose.type === "mlog"){ const v = ($("#ml-val")||{}).value; if (v != null) S.drafts["ml-val"] = v; S.compose.share = e.target.checked; renderSheet(); return; } if (e.target.id === "pl-share") S.planner.share = e.target.checked;
 });
document.addEventListener("submit", e => {
  e.preventDefault(); if (!S.canWrite) return; const f = e.target;
  if (f.dataset.form === "profile"){ if (entryScreen === 'login' || S.ob.making) return; const nick = [...$("#nick").value.trim()].slice(0, 10).join(""); if (!nick) return;
    run(async () => { const fk = await storeFace(S.ob.face); await api.saveProfile({nick, color:S.swatch, bio:"", face:fk || null, avatarStyle:fk ? "photo" : null}); }, () => { entryScreen = null; delete S.drafts.nick; S.ob = {face:"", making:false}; if (!LS.get("firstSeen", 0)) LS.set("firstSeen", Date.now()); go('qmanage'); openSheet({type:"welcome"}); }); }
  else if (f.dataset.form === "hide"){ const w = ($("#set-hide").value||"").trim(); if (!w) return; const st = getSet();
    run(() => api.putMine("settings", {kind:"settings", ...st, hidden:[...new Set([...st.hidden, w])]}), () => { delete S.drafts["set-hide"]; }); }
});
setInterval(schedule, 60000);

/* ================= injected local runtime ================= */
// Explicit seam: storage owns persistence; this module owns UI state only.
S.mode = "local"; S.me = storage.identity; S.canWrite = true;
const saved = storage.load();
const initial = saved || seed || storage.empty();
if (!saved) storage.save(initial);
storage.hydrate(S, initial);
if(!S.economy)storage.commit(S,next=>migrateEconomy(next,Date.now(),S.me));
if (!entryScreen && !hasProfile()) entryScreen = account ? 'character' : 'login';
/* 백업 안내: 체험판을 3일 넘게 쓰는 동안 백업이 없으면 한 번 띄우고, 그래도 백업하지 않으면 14일마다 다시 띄운다. */
if (hasProfile() && !LS.get("firstSeen", 0)) LS.set("firstSeen", Date.now());
const bkDue = () => { const now = Date.now(), first = LS.get("firstSeen", 0), last = Math.max(LS.get("lastBackup", 0), LS.get("bkNudgeAt", 0));
  return TRIAL && hasProfile() && first && now - first >= 3 * DAY && now - last >= 14 * DAY && (Object.keys(S.mine).length > 0 || Object.keys(S.projects).length > 0); };
api = runtime.createAPI({state:S, storage, id:uid8, now:Date.now, color:COLORS[0]});
/* X-10: 배포판에서만 핵심 행동을 이벤트로 남긴다(장부 줄에서 금액을 그대로 가져온다). 글 본문·제목은 넣지 않는다. */
if (telemetry){ const lvNow = () => levelOf(((S.economy && S.economy.events) || []).reduce((n, r) => n + (r.xp || 0), 0)).L;
  for (const k of Object.keys(api)){ const f = api[k]; if (typeof f !== "function") continue;
    api[k] = async (...args) => { const L0 = lvNow(), isNew = k === "putProject" && !S.projects[args[0]]; const r = await f(...args);
      try { for (const [n, p] of eventsFromLedger(r && r.events, {L:L0}, {L:lvNow()})) telemetry.track(n, p);
        if (isNew) telemetry.track("quest_created", {sub:!!(args[1] && args[1].parentId), has_metric:!!(args[1] && args[1].metric)});
        else if (k === "addPost") telemetry.track("story_posted", {imgs:(args[1] || []).length, len:String((args[0] || {}).text || "").length, linked:!!(args[0] || {}).ref});
        else if (k === "addReply") telemetry.track("reply_posted", {len:String(args[1] || "").length, nested:!!args[2]});
        else if (k === "like" || k === "likeReply") telemetry.track("like_toggled", {target:k === "like" ? "post" : "reply", on:!!args[1]});
        else if (k === "follow") telemetry.track("follow_toggled", {on:!!args[1]}); } catch (e) { /* 기록 실패가 앱 동작을 막지 않게 */ }
      return r; }; } }
MY = computeMine(); S.lastXp = MY.xp; S.lastLv = MY.L;
applyTheme(); route(); schedule();
if (!entryScreen && bkDue()){ LS.set("bkNudgeAt", Date.now()); openSheet({type:"bknudge"}); }
/* 배포판 커뮤니티: 서버에서 받은 스토리·답글·팔로우를 화면 상태에 넣는다(저장은 하지 않음). 무언가 입력하는 중이면 미룬다. */
const adopt = (snap, extra = {}) => { if (S.compose) return false;
  try { storage.hydrate(S, snap); } catch { return false; }
  S.followPending = extra.pending || {}; S.followReqs = extra.requests || []; S.remote = extra.remote || {}; schedule(); return true; };
return {state:S, api, snapshot:() => storage.capture(S), confirm:askAsync, notify:msg => toast(esc(msg)), refresh:schedule, adopt};
}
