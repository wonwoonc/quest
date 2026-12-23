// 스토리 사진 열쇠: 처음 올린 사진은 '<글 id>~<번호>', 수정해서 바꾼 사진은 판 번호(pv)를 붙여 '<글 id>~v<판>_<번호>'.
// 이 값은 기기 기록(S.media)·화면(S.remote)에서 쓰는 열쇠라 바꾸지 않는다(이미 쓰던 기록이 그대로 보이게).
// 저장소(media 버킷) 경로의 파일 이름은 따로 imgFile을 쓴다.
// Supabase Storage는 키에 '~'를 허용하지 않아(400 InvalidKey) 업로드가 실패했다(2026-12-23).
// 저장소 파일 이름은 '.'으로 구분한다: '<글 id>.<번호>' / '<글 id>.v<판>_<번호>'. 글 id 규칙에는 '.'이 없어 서버가 앞부분으로 글을 찾을 수 있다.
export const imgKey = (p, i) => (p && Number.isInteger(p.pv) && p.pv > 0) ? `${p.id}~v${p.pv}_${i}` : `${p.id}~${i}`;
export const imgFile = (p, i) => (p && Number.isInteger(p.pv) && p.pv > 0) ? `${p.id}.v${p.pv}_${i}` : `${p.id}.${i}`;
