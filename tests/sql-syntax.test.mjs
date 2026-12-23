import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';

// 문자열·주석·달러 인용($$ … $$) 밖의 괄호만 세어 짝이 맞는지 확인한다.
// Supabase SQL Editor에서 실행하기 전에 괄호 누락(42601 mismatched parentheses)을 잡는 용도.
function parenBalance(sql){
  let depth = 0, i = 0, min = 0, line = 1;
  while (i < sql.length){
    const c = sql[i], n = sql[i + 1];
    if (c === '\n'){ line++; i++; continue; }
    if (c === '-' && n === '-'){ while (i < sql.length && sql[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*'){
      let d = 1; i += 2;
      while (i < sql.length && d){
        if (sql[i] === '/' && sql[i + 1] === '*'){ d++; i += 2; }
        else if (sql[i] === '*' && sql[i + 1] === '/'){ d--; i += 2; }
        else { if (sql[i] === '\n') line++; i++; }
      }
      continue;
    }
    if (c === '$'){
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m){
        const tag = m[0], end = sql.indexOf(tag, i + tag.length);
        if (end < 0) return {depth, line, unclosed: 'dollar-quote'};
        for (let j = i; j < end; j++) if (sql[j] === '\n') line++;
        i = end + tag.length; continue;
      }
    }
    if (c === "'"){
      const esc = /[eE]/.test(sql[i - 1] || '') && !/[A-Za-z0-9_]/.test(sql[i - 2] || '');
      i++;
      while (i < sql.length){
        if (sql[i] === '\n') line++;
        if (esc && sql[i] === '\\'){ i += 2; continue; }
        if (sql[i] === "'"){
          if (sql[i + 1] === "'"){ i += 2; continue; }
          i++; break;
        }
        i++;
      }
      continue;
    }
    if (c === '"'){
      i++;
      while (i < sql.length){
        if (sql[i] === '"'){
          if (sql[i + 1] === '"'){ i += 2; continue; }
          i++; break;
        }
        if (sql[i] === '\n') line++;
        i++;
      }
      continue;
    }
    if (c === '(') depth++;
    if (c === ')'){ depth--; if (depth < min) min = depth; }
    i++;
  }
  return {depth, line, min};
}

test('supabase SQL 파일은 문자열·주석 밖의 괄호 짝이 맞는다', () => {
  const dir = new URL('../supabase/', import.meta.url);
  const files = readdirSync(dir).filter(f => f.endsWith('.sql'));
  assert.ok(files.length > 0);
  for (const f of files){
    const sql = readFileSync(new URL(f, dir), 'utf8');
    const r = parenBalance(sql);
    assert.equal(r.unclosed, undefined, f + ': 달러 인용이 닫히지 않음');
    assert.equal(r.min, 0, f + ': 여는 괄호보다 닫는 괄호가 먼저 나옴');
    assert.equal(r.depth, 0, f + ': 괄호 짝이 맞지 않음(부족 ' + r.depth + '개)');
  }
});

test('reports_notify 함수: net.http_post(jsonb_build_object(...)) 괄호가 모두 닫혀 있다', () => {
  for (const f of ['community-2.sql', 'reports-notify-2026-12-23.sql']){
    const sql = readFileSync(new URL('../supabase/' + f, import.meta.url), 'utf8');
    const body = /create or replace function public\.reports_notify\(\)[\s\S]*?end \$\$;/.exec(sql)?.[0] || '';
    assert.ok(body, f + ' defines reports_notify');
    assert.match(body, /바꿔 주세요\.'\)\);/, f + ': 처리 안내 문자열 뒤에 두 괄호(jsonb_build_object·net.http_post)와 세미콜론');
  }
});
