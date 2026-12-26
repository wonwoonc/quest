/* 앱(안드로이드·iOS 껍데기)에서만: 폰 맨 위 상태 표시줄(시간·배터리) 글자색을 화면 모드에 맞춘다.
   라이트 모드면 어두운 글자, 다크 모드면 밝은 글자. 웹 브라우저에서는 아무것도 안 한다. */
export function installStatusBar(win = window){
  const sb = () => win.Capacitor && win.Capacitor.Plugins && win.Capacitor.Plugins.StatusBar;
  if (!sb()) return () => {};
  const doc = win.document, mq = win.matchMedia ? win.matchMedia('(prefers-color-scheme: dark)') : null;
  const hex = c => { const m = String(c).match(/\d+(\.\d+)?/g); if (!m || m.length < 3) return ''; return '#' + m.slice(0, 3).map(v => Math.round(+v).toString(16).padStart(2, '0')).join(''); };
  const sync = () => { const p = sb(); if (!p) return;
    const t = doc.documentElement.getAttribute('data-theme'), dark = t ? t === 'dark' : !!(mq && mq.matches);
    try { const r = p.setStyle({style: dark ? 'DARK' : 'LIGHT'}); if (r && r.catch) r.catch(() => {}); } catch {}
    const bg = hex(win.getComputedStyle(doc.body || doc.documentElement).backgroundColor);
    if (bg) try { const r = p.setBackgroundColor({color: bg}); if (r && r.catch) r.catch(() => {}); } catch {} };
  sync();
  try { new win.MutationObserver(sync).observe(doc.documentElement, {attributes:true, attributeFilter:['data-theme']}); } catch {}
  try { mq && mq.addEventListener && mq.addEventListener('change', sync); } catch {}
  return sync;
}
