'use strict';
/*
  자동 검사 — tests/cases.md의 검사표를 한 줄씩 돌려 「기대 화면」과 하나라도 다르면 실패(종료 코드 1)로 끝낸다.
  화면(docs/app.js)과 같은 처리 코드(docs/core.js)를 쓴다. 규칙이 두 군데 있으면 한쪽만 고쳐지기 때문이다.
  사용: node tests/check.js [--cases 파일] [--json 결과파일]
  결과: 「검사표 N줄 중 통과 n」, 틀린 줄은 기대·실제를 보여 준다.
*/
const fs = require('fs');
const path = require('path');
const core = require(path.join(__dirname, '..', 'docs', 'core.js'));

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const casesPath = opt('--cases') || path.join(__dirname, 'cases.md');
const jsonPath = opt('--json');

/* ===== 검사표 읽기 ===== */
// 표 한 줄: | 번호 | 기준일 | 입력 | 기대 화면 | 이유 |
function parseCases(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue;
    const cells = line.split('|').map((c) => c.trim()).slice(1, -1); // [번호, 기준일, 입력, 기대 화면, 이유]
    const raw = cells[2] || '';
    rows.push({
      no: Number(cells[0]),
      baseDate: cells[1],
      lines: /^\(입력 줄 없음/.test(raw) || raw === '' ? [] : raw.split(/\s+\/\s+/),
      expected: cells[3] || '',
    });
  }
  return rows;
}

// 「묶음 2개: 회계 담당 A 2건(법인카드 정리 2일 → 미지급비용 1일) → 자금 담당 1건(환율 수집 5일) · 제외 0줄」을 숫자와 순서로 바꾼다
function parseExpected(text) {
  const groups = [];
  const re = /([^()→]+?)\s+(\d+)건\(([^)]*)\)/g;
  let m;
  const body = text.replace(/^묶음\s*\d+개\s*:?\s*/, ''); // 맨 앞 「묶음 N개:」는 읽지 않는다
  while ((m = re.exec(body)) !== null) {
    const items = m[3].split(' → ').map((s) => {
      const mm = /^(.+?)\s+(\d+)일$/.exec(s.trim());
      return mm ? { name: mm[1], days: Number(mm[2]) } : { name: s.trim(), days: NaN };
    });
    groups.push({ owner: m[1].trim(), count: Number(m[2]), items });
  }
  const ex = /제외\s*(\d+)줄(?:\(([^)]*)\))?/.exec(text);
  const reasons = {};
  if (ex && ex[2]) {
    for (const part of ex[2].split(' · ')) {
      const rm = /^(.+?)(?:\s+(\d+))?$/.exec(part.trim());
      reasons[rm[1]] = rm[2] ? Number(rm[2]) : Number(ex[1]);
    }
  }
  return { groups, excludedCount: ex ? Number(ex[1]) : null, reasons };
}

function actualShape(result) {
  return {
    groups: result.groups.map((g) => ({ owner: g.owner, count: g.items.length, items: g.items.map((i) => ({ name: i.row.name, days: i.days })) })),
    excludedCount: result.excluded.length,
    reasons: core.reasonCounts(result),
  };
}

function same(exp, act) {
  if (exp.excludedCount !== act.excludedCount) return false;
  if (JSON.stringify(exp.groups) !== JSON.stringify(act.groups)) return false;
  const keys = new Set([...Object.keys(exp.reasons), ...Object.keys(act.reasons)]);
  for (const k of keys) if ((exp.reasons[k] || 0) !== (act.reasons[k] || 0)) return false;
  return true;
}

/* ===== 전체 실행 ===== */
const rows = parseCases(fs.readFileSync(casesPath, 'utf8'));
const failures = [];
let passed = 0;

for (const row of rows) {
  const exp = parseExpected(row.expected);
  let actualText = '';
  let ok = false;
  if (exp.excludedCount === null) {
    actualText = '기대 화면을 읽지 못함';
  } else if (!core.isValidDate(row.baseDate)) {
    actualText = '기준일을 읽지 못함(' + row.baseDate + ')';
  } else {
    const csv = core.COLUMNS.join(',') + '\n' + row.lines.join('\n') + '\n';
    const result = core.processRecords(core.toRecords(core.parseCsv(csv)), row.baseDate);
    ok = same(exp, actualShape(result));
    actualText = core.describe(result);
  }
  if (ok) passed++;
  else failures.push({ no: row.no, expected: row.expected, actual: actualText, input: row.lines.join(' / ') });
}

const total = rows.length;
console.log('검사표 ' + total + '줄 중 통과 ' + passed);
for (const f of failures) console.log('실패 ' + f.no + '번 줄 · 기대 ' + f.expected + ' · 실제 ' + f.actual + '\n  입력: ' + f.input);
if (jsonPath) {
  // 화면에 보여 줄 값: 마지막 갱신 시각(한국 시각), 검사 결과, 판(커밋 앞 7자리, Actions에서만 값이 있음)
  const updated = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);
  const commit = (process.env.GITHUB_SHA || 'local').slice(0, 7);
  fs.writeFileSync(jsonPath, JSON.stringify({ updated, total, passed, commit, failed: failures.map((f) => f.no) }, null, 2) + '\n');
}
process.exit(total > 0 && failures.length === 0 ? 0 : 1);
