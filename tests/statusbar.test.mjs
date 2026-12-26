import test from 'node:test';
import assert from 'node:assert/strict';
import {installStatusBar} from '../src/statusbar.js';
test('앱 상태 표시줄: 라이트는 어두운 글자, 다크는 밝은 글자', () => {
  const calls = []; let theme = null, obs;
  const html = {getAttribute:() => theme};
  const win = {Capacitor:{Plugins:{StatusBar:{setStyle:o => calls.push(o.style), setBackgroundColor:o => calls.push(o.color)}}},
    document:{documentElement:html, body:{}}, matchMedia:() => ({matches:false, addEventListener(){}}),
    getComputedStyle:() => ({backgroundColor: theme === 'dark' ? 'rgb(15, 18, 17)' : 'rgb(255, 255, 255)'}),
    MutationObserver: class { constructor(f){ obs = f; } observe(){} }};
  installStatusBar(win);
  assert.deepEqual(calls, ['LIGHT', '#ffffff']);
  theme = 'dark'; obs();
  assert.deepEqual(calls.slice(2), ['DARK', '#0f1211']);
  assert.doesNotThrow(() => installStatusBar({}));
});
