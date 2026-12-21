import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('새 캐릭터(v2): 테스트판·출시판에 그림이 들어가고, 설정값은 범위 안으로 정리된다', async () => {
  const art = await readFile(new URL('../dist/quest-artifact.html', import.meta.url), 'utf8');
  const rel = await readFile(new URL('../dist/cloudflare/index.html', import.meta.url), 'utf8');
  const demo = await readFile(new URL('../dist/quest-demo.html', import.meta.url), 'utf8');
  assert.match(art, /window\.__DOLL2=\{/, '테스트판에는 그림 묶음');
  assert.match(rel, /window\.__DOLL2=\{/, '출시판에도 그림 묶음(앱 코드보다 먼저)');
  assert.ok(rel.indexOf('window.__DOLL2=') < rel.indexOf('"use strict"'), '그림이 앱 코드보다 먼저');
  assert.doesNotMatch(demo, /window\.__DOLL2=/, '데모에는 없음');
  globalThis.__DOLL2 = JSON.parse(await readFile(new URL('../assets/doll2.json', import.meta.url), 'utf8'));
  const m = await import('../src/doll2.js?v2test');
  assert.ok(m.D2);
  const c = m.clean2({face: 99, hair: 2, eyes: -1, hairColor: 3, extra: 1});
  assert.deepEqual(Object.keys(c).sort(), ['browColor', 'brows', 'eyes', 'face', 'gender', 'hair', 'hairColor', 'mouth', 'skin', 'v', 'wear'].sort());
  assert.equal(c.face, 0); assert.equal(c.hair, 2); assert.equal(c.gender, 0); assert.equal(m.clean2({gender: 1}).gender, 1, '여자'); assert.equal(m.clean2({}).hairColor, 2, '기본 머리색 갈색'); assert.equal(m.clean2({}).skin, 2, '기본 피부 밝음'); assert.equal(c.eyes, 0); assert.equal(c.hairColor, 3); assert.equal(c.v, 2);
  for (let i = 0; i < 50; i++) { const r = m.random2(); assert.ok(r.hairColor >= 1 && r.hairColor <= 4, '기본·무작위는 처음부터 쓸 수 있는 머리색'); assert.ok(r.skin >= 1, '원래 색 없음'); assert.equal(r.browColor, 0); }
  assert.equal(m.src2(c), '', '브라우저 밖에서는 그리지 않는다');
  /* 옷: 모르는 id·같은 칸 두 개·원피스+상의는 정리된다 */
  assert.deepEqual(m.clean2({wear: ['x', 'w-top-puff-blouse', 'w-top-turtleneck', 'w-dress-shirt-dress', 'w-acc-leather-belt', 'w-acc-round-gold-glasses']}).wear, ['w-top-puff-blouse', 'w-acc-leather-belt', 'w-acc-round-gold-glasses']);
  assert.deepEqual(m.random2().wear, []);
  delete globalThis.__DOLL2;
});
