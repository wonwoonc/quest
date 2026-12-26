import test from 'node:test';
import assert from 'node:assert/strict';
import {movedTo, onRequest} from '../functions/_middleware.js';

const req = (url, method = 'GET') => new Request(url, {method});
test('예전 주소·www 주소는 새 주소로(경로·검색어 유지), 미리보기·POST·새 주소는 그대로', async () => {
  assert.equal(movedTo(req('https://myquestline.pages.dev/')), 'https://myrealquest.com/');
  assert.equal(movedTo(req('https://myquestline.pages.dev/privacy.html?x=1')), 'https://myrealquest.com/privacy.html?x=1');
  assert.equal(movedTo(req('https://www.myrealquest.com/terms.html')), 'https://myrealquest.com/terms.html');
  assert.equal(movedTo(req('https://abc123.myquestline.pages.dev/')), null);
  assert.equal(movedTo(req('https://myquestline.pages.dev/api/auth/id-login', 'POST')), null);
  assert.equal(movedTo(req('https://myrealquest.com/')), null);
  const r = await onRequest({request:req('https://myquestline.pages.dev/a'), next:() => new Response('next')});
  assert.equal(r.status, 301); assert.equal(r.headers.get('location'), 'https://myrealquest.com/a');
  const n = await onRequest({request:req('https://myrealquest.com/a'), next:() => new Response('next')});
  assert.equal(await n.text(), 'next');
});
