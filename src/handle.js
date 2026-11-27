/* ID(사용자 이름) 규칙: SNS(인스타그램 등)에서 흔히 쓰는 방식. 서버(supabase/handles.sql)도 같은 규칙으로 한 번 더 검사한다.
 * 영문 소문자·숫자·밑줄(_)·마침표(.) 3~20자, 마침표로 시작·끝 X, 마침표 연속 X, 숫자로만 X, 대문자는 소문자로. 운영자로 오해할 단어 X */
export const HANDLE_MIN = 3, HANDLE_MAX = 20, HANDLE_DAYS = 14;
export const RESERVED = ['admin', 'administrator', 'root', 'system', 'support', 'help', 'official', 'quest', 'questline', 'staff', 'operator', 'manager', 'moderator', 'mod', 'master', 'gm', 'anthropic', 'claude', 'null', 'undefined', 'me', 'settings', 'login', 'signup', 'api', 'www'];
export const normHandle = s => String(s || '').trim().replace(/^@+/, '').toLowerCase();
export function handleError(raw){
  const h = normHandle(raw);
  if (!h) return 'ID를 적어 주세요.';
  if (!/^[a-z0-9._]+$/.test(h)) return '영문 소문자, 숫자, 밑줄(_), 마침표(.)만 쓸 수 있어요.';
  if (h.length < HANDLE_MIN || h.length > HANDLE_MAX) return `${HANDLE_MIN}~${HANDLE_MAX}자로 적어 주세요.`;
  if (h.startsWith('.') || h.endsWith('.')) return '마침표로 시작하거나 끝날 수 없어요.';
  if (h.includes('..')) return '마침표를 연달아 쓸 수 없어요.';
  if (/^[0-9._]+$/.test(h)) return '영문을 한 글자 이상 넣어 주세요.';
  if (RESERVED.some(w => h === w || h.replace(/[._]/g, '') === w)) return '쓸 수 없는 ID예요.';
  return '';
}
