// 주소 옮기기(2026-12-26): 예전 주소(myquestline.pages.dev)와 www 주소로 들어오면 새 주소(myrealquest.com)로 보낸다.
// 경로·검색어(#는 브라우저가 그대로 붙인다)는 그대로 둔다. 안내 화면 없이 바로 이동(사용자 결정).
// 미리보기 배포(…​.myquestline.pages.dev)는 건드리지 않는다. GET·HEAD만 옮기고 POST 등은 그대로 처리한다(로그인 요청이 끊기지 않게).
export const NEW_HOST = 'myrealquest.com';
const OLD_HOSTS = new Set(['myquestline.pages.dev', 'www.myrealquest.com']);
export function movedTo(request){
  const url = new URL(request.url);
  if (!OLD_HOSTS.has(url.hostname) || !['GET', 'HEAD'].includes(request.method)) return null;
  return `https://${NEW_HOST}${url.pathname}${url.search}`;
}
export async function onRequest(context){
  const to = movedTo(context.request);
  return to ? Response.redirect(to, 301) : context.next();
}
