/* 퀘스트 서비스 워커: 알림만 맡는다(화면 파일은 저장하지 않는다. 앱은 늘 새 버전으로 열린다) */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
/* 내용 없는 푸시가 오면 서버에서 이 기기에 맞는 문구를 받아 띄운다 */
self.addEventListener("push", e => {
  e.waitUntil((async () => {
    let m = {title:"퀘스트", body:"오늘의 퀘스트를 확인해 보세요."};
    try { const s = await self.registration.pushManager.getSubscription(); if (s){ const r = await fetch("/api/push/msg?endpoint=" + encodeURIComponent(s.endpoint)); if (r.ok) m = {...m, ...(await r.json())}; } } catch (_) {}
    if (m.skip) return;
    await self.registration.showNotification(m.title, {body:m.body, icon:"/icon-192.png", badge:"/icon-192.png", tag:m.tag || "quest", data:{url:"/#dash"}});
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close(); const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({type:"window", includeUncontrolled:true}).then(cs => { const c = cs.find(x => new URL(x.url).pathname === "/"); return c ? c.focus() : self.clients.openWindow(url); }));
});
