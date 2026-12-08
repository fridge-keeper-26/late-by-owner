'use strict';
/*
  결산 지연 항목 담당별 목록 — 화면 (docs/app.js)
  처리 규칙은 docs/core.js에 있고, 이 파일은 그 결과를 화면에 그린다.
  (index.html에서 core.js를 먼저 불러온다.)
*/

/* ===== 화면 ===== */
const state = { records: [] };

function $(id) { return document.getElementById(id); }

function cell(tr, text) {
  const td = document.createElement('td');
  td.textContent = text;
  tr.appendChild(td);
}

function makeTable(head, rows) {
  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const h of head) {
    const th = document.createElement('th');
    th.textContent = h;
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  const tbody = document.createElement('tbody');
  for (const values of rows) {
    const tr = document.createElement('tr');
    for (const v of values) cell(tr, v);
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  return table;
}

function render() {
  const baseDate = $('baseDate').value;
  const groupsBox = $('groups');
  const excludedBox = $('excludedBox');
  groupsBox.replaceChildren();
  excludedBox.replaceChildren();
  if (!isValidDate(baseDate)) {
    $('summary').textContent = '기준일을 YYYY-MM-DD 형식의 날짜로 지정하세요.';
    return;
  }
  const result = processRecords(state.records, baseDate);
  $('summary').textContent = summaryText(result);

  // 지연 항목: 담당별 묶음(건수 많은 순), 묶음 안은 늦은 일수가 큰 순. 묶음이 0개이면 아무것도 그리지 않는다.
  for (const g of result.groups) {
    const h = document.createElement('h3');
    h.textContent = g.owner + ' · ' + g.items.length + '건';
    groupsBox.appendChild(h);
    groupsBox.appendChild(makeTable(['순서', '줄', '항목명', '예정일', '늦은 일수'],
      g.items.map((it, i) => [String(i + 1), String(it.row.line), it.row.name, it.due, it.days + '일'])));
  }

  // 제외된 줄: 「n줄 제외 — 이유」와 줄 목록
  if (result.excluded.length > 0) {
    const p = document.createElement('p');
    p.className = 'excluded';
    p.textContent = excludedText(result);
    excludedBox.appendChild(p);
    const details = document.createElement('details');
    const sum = document.createElement('summary');
    sum.textContent = '제외된 줄 보기';
    details.appendChild(sum);
    details.appendChild(makeTable(['줄', '항목명', '담당역할', '예정일', '이유'],
      result.excluded.map((e) => [String(e.row.line), e.row.name, e.row.owner, e.row.due, e.reason])));
    excludedBox.appendChild(details);
  }
}

// 예약·배포 때 만들어지는 status.json을 읽어 「마지막 갱신 · 검사 n/N 통과 · 판」을 보여 준다
async function showStatus() {
  const box = $('status');
  try {
    const res = await fetch('status.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const s = await res.json();
    box.textContent = '마지막 갱신 ' + s.updated + ' · 검사 ' + s.passed + '/' + s.total + ' 통과 · 판 ' + s.commit;
  } catch (err) {
    box.textContent = '갱신 정보 없음(배포 전이거나 로컬에서 연 화면입니다)';
  }
}

async function start() {
  showStatus();
  $('baseDate').value = todayText(); // 지정하지 않으면 여는 날짜(오늘)
  $('baseDate').addEventListener('change', render);
  try {
    const res = await fetch(DATA_URL);
    if (!res.ok) throw new Error('자료 파일을 읽지 못했습니다(' + res.status + ')');
    state.records = toRecords(parseCsv(await res.text()));
    render();
  } catch (err) {
    $('summary').textContent = '오류: ' + err.message;
  }
}

start();
