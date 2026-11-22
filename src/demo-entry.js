import {bootstrap} from './bootstrap.js';
import {createDemoFixture} from './fixtures/demo.js';
import {demoRanking} from './ranking.js';
// 데모판(로컬 미리보기)에서만 화면 점검 스크립트가 쓸 수 있게 앱 핸들을 열어 둔다. 서버 연결판에는 없다.
window.__questDemo = bootstrap({mode:'demo', seed:createDemoFixture(), ranking:demoRanking()});
