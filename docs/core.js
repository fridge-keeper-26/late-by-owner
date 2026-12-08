'use strict';
/*
  결산 지연 항목 담당별 목록 — 처리 규칙 (docs/core.js)
  규칙의 정본은 docs/data/RULES.md 입니다. 이 파일은 그 규칙을 코드로 옮긴 것입니다.
  화면(docs/app.js)과 자동 검사(tests/check.js)가 이 파일을 함께 씁니다. 규칙이 두 군데 있으면 한쪽만 고쳐지기 때문입니다.
  화면 코드(DOM)는 여기에 없습니다.
  처리 순서(RULES 0번): 읽기 → 날짜 정리 → 칸 검사(제외) → 지연 판정 → 담당별 묶기 → 정렬 → 화면
*/

/* ===== 설정: RULES.md와 같은 값 ===== */
const DATA_URL = 'data/close-schedule.csv';
const SOURCE_LABEL = 'close-schedule.csv · 합성 데이터';
const COLUMNS = ['항목명', '담당역할', '예정일', '결과물등록일', '마감월'];
// 제외 이유와 걸리는 순서(RULES 2번): 위에서부터 처음 걸린 하나만 기록한다
const REASONS = ['항목명 빈칸', '담당 빈칸', '예정일 빈칸', '예정일 형식 틀림'];

/* ===== 1. 읽기: CSV 글자를 줄과 칸으로 나눈다 ===== */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  text = text.replace(/^\uFEFF/, ''); // 엑셀용 머리 표시(BOM) 제거
  const endRow = () => {
    row.push(field);
    field = '';
    if (row.some((v) => v.trim() !== '')) rows.push(row); // 빈 줄은 건너뛴다
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      endRow();
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

// 첫 줄(머리글)을 빼고 줄마다 이름 붙은 칸으로 바꾼다. line은 머리글을 1번으로 센 줄 번호다.
function toRecords(rows) {
  return rows.slice(1).map((r, i) => ({
    line: i + 2,
    name: r[0] || '',
    owner: r[1] || '',
    due: r[2] || '',
    done: r[3] || '',
    month: r[4] || '',
  }));
}

/* ===== 2. 날짜 ===== */
function isValidDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d; // 달력에 없는 날짜는 거른다
}

function normalizeDue(text) {
  return text.replace(/^(\d{4})\/(\d{2})\/(\d{2})$/, '$1-$2-$3'); // YYYY/MM/DD는 고쳐 살린다 (RULES 2번 1)
}

function daysBetween(from, to) { // from → to 달력 날수 (to가 늦으면 양수)
  const a = from.split('-').map(Number), b = to.split('-').map(Number);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
}

function todayText() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/* ===== 3. 칸 검사(제외) ===== */
function excludeReason(rec) {
  if (rec.name === '') return REASONS[0];
  if (rec.owner === '') return REASONS[1];
  if (rec.due === '') return REASONS[2];
  if (!isValidDate(normalizeDue(rec.due))) return REASONS[3];
  return null;
}

/* ===== 4. 전체 처리: 제외 → 지연 판정 → 묶기 → 정렬 ===== */
function processRecords(records, baseDate) {
  const excluded = [];
  const notLate = [];
  const lateRows = [];
  for (const raw of records) {
    // 앞뒤 공백은 지우고 쓴다 (RULES 1번)
    const rec = { ...raw, name: raw.name.trim(), owner: raw.owner.trim(), due: raw.due.trim(), done: raw.done.trim() };
    const reason = excludeReason(rec);
    if (reason) { excluded.push({ row: rec, reason }); continue; }
    const due = normalizeDue(rec.due);
    const days = daysBetween(due, baseDate); // 늦은 일수 = 기준일 − 예정일
    // 지연 = 예정일이 기준일보다 이르고 결과물등록일이 비어 있음 (RULES 3번)
    if (days > 0 && rec.done === '') lateRows.push({ row: rec, due, days });
    else notLate.push(rec);
  }

  const byOwner = new Map();
  for (const item of lateRows) {
    if (!byOwner.has(item.row.owner)) byOwner.set(item.row.owner, []);
    byOwner.get(item.row.owner).push(item);
  }
  const groups = [...byOwner.entries()].map(([owner, items]) => ({
    owner,
    // 묶음 안은 늦은 일수가 큰 순. 같으면 입력 순서(정렬이 안정적이라 그대로 남는다) (RULES 4번)
    items: items.slice().sort((a, b) => b.days - a.days),
  }));
  // 묶음은 건수 많은 순. 같으면 담당역할 가나다순 (RULES 4번)
  groups.sort((a, b) => b.items.length - a.items.length || a.owner.localeCompare(b.owner, 'ko'));

  return {
    baseDate, total: records.length, excluded, notLate, groups,
    lateCount: lateRows.length,
  };
}

/* ===== 5. 글로 만들기 ===== */
function reasonCounts(result) {
  const counts = {};
  for (const e of result.excluded) counts[e.reason] = (counts[e.reason] || 0) + 1;
  return counts;
}

// 「n줄 제외 — 이유」. 이유가 하나면 「2줄 제외 — 담당 빈칸」, 여러 가지면 이유별 줄 수를 붙인다 (RULES 2번 4)
function excludedText(result) {
  const n = result.excluded.length;
  if (n === 0) return '';
  const counts = reasonCounts(result);
  const names = REASONS.filter((r) => counts[r]);
  if (names.length === 1) return n + '줄 제외 — ' + names[0];
  return n + '줄 제외 — ' + names.map((r) => r + ' ' + counts[r]).join(' · ');
}

function summaryText(result) {
  return '읽은 ' + result.total + '줄 → 제외 ' + result.excluded.length + '줄 · 지연 아님 ' + result.notLate.length +
    '줄 · 지연 ' + result.lateCount + '건(담당 ' + result.groups.length + '곳) · 기준일 ' + result.baseDate +
    ' · 출처 ' + SOURCE_LABEL;
}

// 검사표의 「기대 화면」과 같은 모양의 글(틀렸을 때 실제를 보여 주는 데 쓴다)
function describe(result) {
  const g = result.groups.length === 0 ? '묶음 0개' :
    '묶음 ' + result.groups.length + '개: ' + result.groups.map((x) =>
      x.owner + ' ' + x.items.length + '건(' + x.items.map((i) => i.row.name + ' ' + i.days + '일').join(' → ') + ')').join(' → ');
  const counts = reasonCounts(result);
  const names = REASONS.filter((r) => counts[r]);
  const ex = result.excluded.length === 0 ? '제외 0줄' :
    '제외 ' + result.excluded.length + '줄(' + (names.length === 1 ? names[0] : names.map((r) => r + ' ' + counts[r]).join(' · ')) + ')';
  return g + ' · ' + ex;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { COLUMNS, REASONS, DATA_URL, SOURCE_LABEL, parseCsv, toRecords, isValidDate, normalizeDue, daysBetween,
    todayText, excludeReason, processRecords, reasonCounts, excludedText, summaryText, describe };
}
