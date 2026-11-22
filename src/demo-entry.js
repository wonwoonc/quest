import {bootstrap} from './bootstrap.js';
import {createDemoFixture} from './fixtures/demo.js';
import {demoRanking} from './ranking.js';
bootstrap({mode:'demo', seed:createDemoFixture(), ranking:demoRanking()});
