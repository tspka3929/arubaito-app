/* アルバイト管理 スマホ版 画面 */
'use strict';
const $ = id => document.getElementById(id);
const view = $('view'), sheet = $('sheet');
const db = { staff: [], wages: [], shifts: [], actuals: [], settings: [] };
let tab = 'shift';
let loadedAt = 0;
const now = new Date();
let ym = { y: now.getFullYear(), m: now.getMonth() + 1 };
let selDate = todayStr();
let lastStaff = '';
const lastTime = { start: '', end: '' };

/* ---------- 共通 ---------- */
const staffOf = id => db.staff.find(s => s.id === id);
const dispName = id => (staffOf(id) || { disp: '（不明）' }).disp;
const liveStaff = () => db.staff.filter(s => !s.deleted).sort((a, b) => a.disp.localeCompare(b.disp, 'ja'));
const byDisp = (a, b) => dispName(a.staffId).localeCompare(dispName(b.staffId), 'ja');
const sameEntry = (date, staffId) => e => e.date === date && e.staffId === staffId;
const mdw = date => `${+date.slice(5, 7)}月${+date.slice(8)}日（${dow(date)}）`;
const monthPrefix = () => `${ym.y}/${pad(ym.m)}/`;
const setting = key => (db.settings.find(s => s.key === key) || {}).value;
function timeUnit() { const u = toInt(setting('時刻の入力単位(分)')); return TIME_UNITS.some(([v]) => +v === u) ? u : 30; }

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').className = 'on';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').className = ''; }, 2500);
}

async function loadAll() {
  const res = await Promise.all(KEYS.map(k => Store.read(k)));
  // 全部無いときは、空のリポジトリなのか権限が無いのかを確かめる
  if (res.every(r => !r.sha)) await Store.api('');
  KEYS.forEach((k, i) => { db[k === 'members' ? 'staff' : k] = res[i].rows; });
  db.wages = compactWages(db.wages);
  loadedAt = Date.now();
}
/** スタッフ用の画面に出す名簿を、スタッフ情報に合わせて作り直す */
const syncMembers = () => Store.update('members', '名簿を更新', () => db.staff);
async function refresh(quiet) {
  if (!Store.conn) return;
  $('reload').classList.add('spin');
  try { await loadAll(); draw(); if (!quiet) toast('最新の情報に更新しました'); }
  catch (e) {
    if (loadedAt) toast(e.message);
    else {
      view.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p><button class="primary wide" id="retry">もう一度読み込む</button></div>`;
      $('retry').onclick = () => refresh(true);
    }
  } finally { $('reload').classList.remove('spin'); }
}

/** 保存の共通処理：保存中は押せなくし、失敗したら入力を残したまま理由を出す */
async function saving(fn, done) {
  const els = [...sheet.querySelectorAll('button, input, select')];
  const err = sheet.querySelector('.err');
  const was = els.map(b => b.disabled);
  els.forEach(b => { b.disabled = true; });
  err.textContent = '';
  sheet.dataset.busy = '1';
  try {
    await fn();
    sheet.close(); draw(); toast(done);
  } catch (e) {
    err.textContent = e.message;
  } finally {
    delete sheet.dataset.busy;
    els.forEach((b, i) => { b.disabled = was[i]; });
  }
}
function openSheet(html) {
  sheet.innerHTML = html;
  sheet.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => sheet.close(); });
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('cancel', e => { if (sheet.dataset.busy) e.preventDefault(); });

function draw() {
  $('tabs').hidden = !Store.conn;
  $('reload').hidden = $('gear').hidden = !Store.conn;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  if (!Store.conn) return drawSetup();
  $('title').textContent = { shift: 'シフト', actual: '実績', pay: '支給額', staff: 'スタッフ' }[tab] + (ROLE === 'admin' ? '（管理者）' : '');
  ({ shift: drawCalendar, actual: drawCalendar, pay: drawPay, staff: drawStaff })[tab]();
}

function monthBar() {
  return `<div class="month"><button id="m-prev" aria-label="前月">‹</button><b>${ym.y}年${ym.m}月</b><button id="m-next" aria-label="次月">›</button><button id="m-now" class="now">今月</button></div>`;
}
function bindMonth() {
  const go = (y, m) => {
    const d = new Date(y, m - 1, 1);
    ym = { y: d.getFullYear(), m: d.getMonth() + 1 };
    const t = todayStr();
    selDate = t.startsWith(monthPrefix()) ? t : ymd(ym.y, ym.m, 1);
    draw();
  };
  $('m-prev').onclick = () => go(ym.y, ym.m - 1);
  $('m-next').onclick = () => go(ym.y, ym.m + 1);
  $('m-now').onclick = () => { const n = new Date(); go(n.getFullYear(), n.getMonth() + 1); };
}

/* ---------- シフト・実績（カレンダー＋その日の一覧） ---------- */
function dayItems(date) {
  const list = db[tab === 'shift' ? 'shifts' : 'actuals'].filter(e => e.date === date).map(e => ({ ...e, plan: false }));
  if (tab === 'actual') {
    const done = new Set(list.map(e => e.staffId));
    db.shifts.filter(e => e.date === date && !done.has(e.staffId) && staffOf(e.staffId)).forEach(e => list.push({ ...e, plan: true }));
  }
  return list.sort(byDisp);
}
function drawCalendar() {
  const word = tab === 'shift' ? 'シフト' : '実績';
  const days = new Date(ym.y, ym.m, 0).getDate();
  const lead = new Date(ym.y, ym.m - 1, 1).getDay();
  const today = todayStr();
  let cells = DOW.map((d, i) => `<div class="dow d${i}">${d}</div>`).join('') + '<div></div>'.repeat(lead);
  for (let d = 1; d <= days; d++) {
    const date = ymd(ym.y, ym.m, d), items = dayItems(date);
    const names = items.slice(0, 4).map(e => `<i class="${e.plan ? 'plan' : ''}">${esc(dispName(e.staffId))}</i>`).join('');
    cells += `<button class="day d${(lead + d - 1) % 7}${date === today ? ' today' : ''}${date === selDate ? ' sel' : ''}" data-date="${date}" aria-label="${mdw(date)} ${items.length}名"><b>${d}</b>${names}${items.length > 4 ? `<em>他${items.length - 4}</em>` : ''}</button>`;
  }
  const items = dayItems(selDate);
  const rows = items.map((e, i) => {
    const sub = e.plan ? '予定（実績は未入力）' : tab === 'actual' ? `休憩 ${e.brk == null ? '未入力' : fmtMin(e.brk)}` : '';
    return `<div class="row"><button class="main" data-i="${i}"><b>${esc(dispName(e.staffId))}</b><span>${showTime(e.start)} 〜 ${showTime(e.end)}${sub ? `<small>${sub}</small>` : ''}</span></button>${e.plan && selDate <= today ? `<button class="quick" data-q="${i}">予定どおり</button>` : ''}</div>`;
  }).join('');
  view.innerHTML = monthBar() + `<div class="cal">${cells}</div>
    <section class="card"><h2>${mdw(selDate)}の${word}</h2>
    ${rows || `<p class="note">${tab === 'shift' ? 'シフト' : '予定・実績'}はありません</p>`}
    <button class="primary wide" id="add">＋ ${word}を追加</button></section>`;
  bindMonth();
  view.querySelectorAll('.day').forEach(b => { b.onclick = () => { selDate = b.dataset.date; draw(); }; });
  view.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => entrySheet(selDate, items[+b.dataset.i].staffId); });
  view.querySelectorAll('[data-q]').forEach(b => { b.onclick = () => quickActual(items[+b.dataset.q], b); });
  $('add').onclick = () => {
    if (!liveStaff().length) return toast('スタッフが登録されていません。管理者の画面で登録してください');
    entrySheet(selDate, '');
  };
}

const upsert = entry => rows => [...rows.filter(e => !sameEntry(entry.date, entry.staffId)(e)), entry]
  .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));

/** 予定の時刻・標準休憩時間のまま実績にする */
async function quickActual(e, btn) {
  const brk = staffOf(e.staffId).brk;
  if (brk == null || brk >= toMin(e.end) - toMin(e.start)) return entrySheet(e.date, e.staffId);
  btn.disabled = true; btn.textContent = '保存中…';
  try {
    db.actuals = await Store.update('actuals', '実績を登録', upsert({ date: e.date, staffId: e.staffId, start: e.start, end: e.end, brk }));
    toast(`${dispName(e.staffId)}さんの実績を登録しました`);
  } catch (err) { toast(err.message); }
  draw();
}

function entrySheet(date, fixedId) {
  const isShift = tab === 'shift', key = isShift ? 'shifts' : 'actuals', word = isShift ? 'シフト' : '実績';
  const staff = liveStaff();
  let id = fixedId || (staff.some(s => s.id === lastStaff) ? lastStaff : '');
  openSheet(`<h2>${mdw(date)}の${word}</h2>
    ${fixedId ? `<p class="who">${esc(dispName(fixedId))}</p>` : `<label>スタッフ<select id="e-staff"><option value="">選択してください</option>${staff.map(s => `<option value="${esc(s.id)}"${s.id === id ? ' selected' : ''}>${esc(s.disp)}</option>`).join('')}</select></label>`}
    <p class="note" id="e-ref"></p>
    <div class="fld">開始<span id="e-start"></span></div>
    <div class="fld">終了<span id="e-end"></span></div>
    ${isShift ? '' : '<div class="fld">休憩<select id="e-brk" aria-label="休憩"></select></div>'}
    <p class="note" id="e-net"></p><p class="err" role="alert"></p>
    <button class="primary wide" id="e-ok">登録</button>
    <div class="two"><button class="danger" id="e-del">${word}を取消</button><button data-close>閉じる</button></div>`);
  const sp = makeTimePicker($('e-start'), timeUnit()), ep = makeTimePicker($('e-end'), timeUnit());
  const err = sheet.querySelector('.err');
  const net = () => {
    const s = sp.get(), e = ep.get(), b = isShift ? '0' : $('e-brk').value;
    const n = s && e && b !== '' ? toMin(e) - toMin(s) - +b : 0;
    $('e-net').textContent = n > 0 ? `${isShift ? '勤務' : '実働'} ${fmtMin(n)}` : '';
  };
  const fill = () => {
    const cur = db[key].find(sameEntry(date, id));
    const plan = !isShift && db.shifts.find(sameEntry(date, id));
    const init = cur || plan || lastTime;
    sp.set(init.start, !cur && !plan); ep.set(init.end, !cur && !plan);
    const ref = [];
    if (!isShift) {
      $('e-brk').innerHTML = breakOptions(cur && cur.brk != null ? cur.brk : (staffOf(id) || {}).brk);
      if (id) ref.push(plan ? `シフト予定：${showTime(plan.start)} 〜 ${showTime(plan.end)}` : 'シフト予定：なし');
    }
    if (cur && !fixedId) ref.push('この日は登録済みです。登録を押すと内容を変更します。');
    $('e-ref').textContent = ref.join('　');
    $('e-del').hidden = !cur;
    net();
  };
  fill();
  if (!fixedId) $('e-staff').onchange = () => { id = $('e-staff').value; err.textContent = ''; fill(); };
  sheet.querySelectorAll('.fld select').forEach(s => s.addEventListener('change', net));
  $('e-ok').onclick = () => {
    const start = sp.get(), end = ep.get();
    if (!id) { err.textContent = 'スタッフを選択してください。'; return; }
    if (!start || !end) { err.textContent = '開始と終了の時刻を入力してください。'; return; }
    if (toMin(end) <= toMin(start)) { err.textContent = '終了は開始より後の時刻にしてください。'; return; }
    const entry = { date, staffId: id, start, end };
    if (!isShift) {
      if ($('e-brk').value === '') { err.textContent = '休憩時間を選択してください。'; return; }
      entry.brk = +$('e-brk').value;
      if (entry.brk >= toMin(end) - toMin(start)) { err.textContent = '休憩時間が勤務時間以上になっています。'; return; }
    }
    saving(async () => {
      db[key] = await Store.update(key, `${word}を登録`, upsert(entry));
      lastStaff = id; Object.assign(lastTime, { start, end });
    }, '登録しました');
  };
  $('e-del').onclick = () => {
    if (!confirm(`${mdw(date)} ${dispName(id)}さんの${word}を取り消しますか？`)) return;
    saving(async () => { db[key] = await Store.update(key, `${word}を取消`, rows => rows.filter(e => !sameEntry(date, id)(e))); }, '取り消しました');
  };
}

/* ---------- 支給額 ---------- */
function payRows() {
  return db.actuals.filter(a => a.date.startsWith(monthPrefix()) && staffOf(a.staffId)).map(a => {
    const s = staffOf(a.staffId);
    const gross = toMin(a.end) - toMin(a.start);
    const brk = Math.min(a.brk ?? s.brk ?? 0, gross);
    const min = gross - brk, wage = wageAt(db.wages, a.staffId, a.date);
    const pay = wage == null ? 0 : Math.floor(min * wage / 60), fare = (s.fare || 0) * 2;
    return { ...a, s, gross, brk, min, wage, pay, fare, total: pay + fare, ot: overtimePay(min, wage) };
  }).sort((a, b) => a.date.localeCompare(b.date) || byDisp(a, b));
}
const sum = (rows, k) => rows.reduce((t, r) => t + r[k], 0);
function payGroups(rows) {
  const by = new Map();
  rows.forEach(r => { if (!by.has(r.staffId)) by.set(r.staffId, []); by.get(r.staffId).push(r); });
  return [...by.values()].sort((a, b) => byDisp(a[0], b[0]));
}
function drawPay() {
  const rows = payRows();
  const cards = payGroups(rows).map(g => {
    const s = g[0].s;
    const warn = [g.some(r => r.wage == null) && '時給が未設定の日があります', s.fare == null && '片道交通費が未設定です'].filter(Boolean).join('／');
    const lines = g.map(r => `<div class="line"><span>${+r.date.slice(8)}日（${dow(r.date)}）<small>${showTime(r.start)}〜${showTime(r.end)}　休憩 ${fmtMin(r.brk)}　時給 ${r.wage == null ? '未設定' : yen(r.wage) + '円'}</small>${r.ot ? `<small>割増賃金(25%分) ${yen(r.ot)}円</small>` : ''}</span><b>${yen(r.total)}円</b></div>`).join('');
    return `<details class="card"><summary><b>${esc(s.disp)}${s.deleted ? '（削除済）' : ''}</b><strong>${yen(sum(g, 'total'))}円</strong><small>${g.length}日・実働 ${fmtMin(sum(g, 'min'))}・給与 ${yen(sum(g, 'pay'))}円・交通費 ${yen(sum(g, 'fare'))}円</small>${sum(g, 'ot') ? `<small>割増賃金(25%分) ${yen(sum(g, 'ot'))}円（支給額に含まず）</small>` : ''}${warn ? `<small class="warn">${warn}</small>` : ''}</summary>${lines}</details>`;
  }).join('');
  view.innerHTML = monthBar() + `<section class="card total"><span>支給額合計</span><strong>${yen(sum(rows, 'total'))}円</strong><small>給与 ${yen(sum(rows, 'pay'))}円 ＋ 交通費 ${yen(sum(rows, 'fare'))}円</small><p class="ot">割増賃金(25%分)　<b>${yen(sum(rows, 'ot'))}円</b><small>支給額には含まれていません</small></p></section>` +
    (cards || '<section class="card"><p class="note">この月の実績はありません</p></section>') +
    (rows.length ? '<button class="wide" id="pdf">PDFを作って共有する</button>' : '') +
    '<p class="note">給与は実働時間×その日の時給（日ごとに1円未満切り捨て）、交通費は勤務日ごとに片道×2です。<br>割増賃金(25%分)＝1日の実働が8時間を超えた分×時給×25%（日ごとに1円未満切り捨て）。参考表示で、支給額には含まれていません。</p>';
  bindMonth();
  if ($('pdf')) $('pdf').onclick = () => sharePdf(rows);
}
function buildReport(rows) {
  const t = (text, num) => ({ text: String(text), num: !!num });
  const time = get => ['gross', 'brk', 'min'].map(k => t(fmtMin(get(k)), 1));
  const money = get => ['pay', 'fare', 'total', 'ot'].map(k => t(yen(get(k)) + '円', 1));
  const groups = payGroups(rows), all = k => sum(rows, k);
  const tail = [['gross', '拘束時間', 'num'], ['brk', '休憩', 'num'], ['min', '実働時間', 'num'], ['wage', '時給', 'num'], ['pay', '給与額', 'num'], ['fare', '交通費', 'num'], ['total', '支給額', 'num'], ['ot', '割増賃金(25%分)', 'num']];
  return {
    title: `アルバイト実績 ${ym.y}年${ym.m}月`,
    subtitle: `出力日 ${todayStr()}　対象スタッフ ${groups.length}名　支給額合計 ${yen(all('total'))}円（給与 ${yen(all('pay'))}円＋交通費 ${yen(all('fare'))}円）`,
    sections: [
      { label: 'スタッフ別集計', cols: [['name', '氏名'], ['days', '勤務日数', 'num'], ...tail],
        body: groups.map(g => [t(g[0].s.name), t(g.length + '日', 1), ...time(k => sum(g, k)), t([...new Set(g.map(r => r.wage == null ? '未設定' : yen(r.wage)))].join(' / '), 1), ...money(k => sum(g, k))]),
        foot: [t(`合計（${groups.length}名）`), t(rows.length + '日', 1), ...time(all), t(''), ...money(all)] },
      { label: '日別明細', cols: [['date', '日付'], ['name', '氏名'], ['start', '開始'], ['end', '終了'], ...tail],
        body: rows.map(r => [t(`${r.date.slice(5)}（${dow(r.date)}）`), t(r.s.name), t(showTime(r.start)), t(showTime(r.end)), ...time(k => r[k]), t(r.wage == null ? '未設定' : yen(r.wage), 1), ...money(k => r[k])]),
        foot: [t(`合計（${rows.length}件）`), t(''), t(''), t(''), ...time(all), t(''), ...money(all)] },
    ],
  };
}
async function sharePdf(rows) {
  const name = `アルバイト実績_${ym.y}年${pad(ym.m)}月.pdf`;
  const pdf = canvasesToPdf(renderReportPages(buildReport(rows)));
  if (!(await shareFiles([new File([pdf], name, { type: 'application/pdf' })]))) downloadBlob(pdf, name);
}
/** スマホの共有メニューを開く。使えない端末では false */
async function shareFiles(files) {
  if (!/iPhone|iPad|Android|Macintosh.*Mobile/.test(navigator.userAgent) || !navigator.canShare || !navigator.canShare({ files })) return false;
  try { await navigator.share({ files }); return true; }
  catch (e) { return e.name === 'AbortError'; }
}

/* ---------- スタッフ ---------- */
function drawStaff() {
  const cards = liveStaff().map(s => `<button class="card person" data-id="${esc(s.id)}"><b>${esc(s.disp)}</b><span>${esc(s.name)}</span><small>時給 ${yen(s.wage)}円（${esc(s.date)}〜）・休憩 ${s.brk == null ? '未設定' : fmtMin(s.brk)}・片道交通費 ${s.fare == null ? '<i class="warn">未設定</i>' : yen(s.fare) + '円'}</small>${s.note ? `<small>${esc(s.note)}</small>` : ''}</button>`).join('');
  view.innerHTML = (cards || '<section class="card"><p class="note">スタッフが登録されていません。PC版のデータを使う場合は、右上の設定から取り込めます。</p></section>') +
    '<button class="primary wide" id="add">＋ スタッフを追加</button>';
  view.querySelectorAll('[data-id]').forEach(b => { b.onclick = () => staffSheet(staffOf(b.dataset.id)); });
  $('add').onclick = () => staffSheet(null);
}
const normSp = s => String(s ?? '').trim().replace(/[\s\u3000]+/g, ' ');
const toKatakana = s => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));

function staffSheet(s) {
  const id = s ? s.id : newId();
  const hist = s ? db.wages.filter(w => w.staffId === id) : [];
  const last = hist[hist.length - 1] || (s ? { wage: s.wage, date: s.date } : null);
  const v = s || { name: '', kana: '', disp: '', note: '', brk: '', fare: null };
  const inp = (k, label, val, attr = '') => `<label>${label}<input id="s-${k}" value="${esc(val ?? '')}" autocomplete="off" ${attr}></label>`;
  openSheet(`<h2>${s ? 'スタッフの変更' : 'スタッフの追加'}</h2>
    ${inp('name', '氏名', v.name)}${inp('kana', '氏名カナ', v.kana)}${inp('disp', '表示名', v.disp)}
    <div class="half">${inp('wage', '時給額（円）', last && last.wage, 'inputmode="numeric"')}${inp('date', '適用開始日', last && toInputDate(last.date), 'type="date"')}</div>
    ${s ? `<p class="note">時給を改定するときは、新しい時給額と適用開始日を入れてください。前の時給は履歴に残ります。${hist.length > 1 ? `<br>履歴：${hist.map(w => `${esc(w.date)}〜 ${yen(w.wage)}円`).join('、')}` : ''}</p>` : ''}
    <div class="half"><label>標準休憩時間<select id="s-brk">${breakOptions(v.brk)}</select></label>${inp('fare', '片道交通費（円）', v.fare, 'inputmode="numeric" placeholder="なければ 0"')}</div>
    ${inp('note', '備考（任意）', v.note)}
    <p class="err" role="alert"></p>
    <button class="primary wide" id="s-ok">登録</button>
    <div class="two">${s ? '<button class="danger" id="s-del">削除</button>' : ''}<button data-close>閉じる</button></div>`);
  const err = sheet.querySelector('.err');
  $('s-kana').onchange = () => { $('s-kana').value = toKatakana($('s-kana').value); };

  $('s-ok').onclick = () => {
    const n = {
      id, name: normSp($('s-name').value), kana: normSp(toKatakana($('s-kana').value)), disp: normSp($('s-disp').value),
      brk: toInt($('s-brk').value), fare: toInt($('s-fare').value), note: $('s-note').value.trim(), deleted: false,
    };
    const wage = toInt($('s-wage').value), date = fromInputDate($('s-date').value);
    const ng = [!n.name && '氏名', !/^[ァ-ヶー・ ]+$/.test(n.kana) && '氏名カナ（全角カナ）', !n.disp && '表示名', !(wage > 0) && '時給額', !date && '適用開始日',
      n.brk == null && '標準休憩時間', (n.fare == null || n.fare < 0) && '片道交通費（なければ 0）'].filter(Boolean);
    if (ng.length) { err.textContent = ng.join('、') + ' を入力してください。'; return; }
    const checkDup = rows => {
      if (rows.some(o => !o.deleted && o.id !== id && normSp(o.disp) === n.disp)) throw new StoreError(`表示名「${n.disp}」は他のスタッフと重複しています。別の表示名にしてください。`);
    };
    try { checkDup(db.staff); } catch (e) { err.textContent = e.message; return; }
    if (last && wage !== last.wage && !confirm(date === last.date
      ? `適用開始日が同じなので、時給を ${yen(last.wage)}円 から ${yen(wage)}円 に訂正します。過去の支給額の計算も変わります。よろしいですか？`
      : `時給を ${yen(last.wage)}円 から ${yen(wage)}円 に変更します（${date} から適用）。よろしいですか？`)) return;

    saving(async () => {
      if (!hist.length || wage !== last.wage || date !== last.date) {
        db.wages = await Store.update('wages', '時給を登録', rows => {
          let next = rows.filter(w => !(w.staffId === id && w.date === date));
          // 日付だけの変更は訂正、それ以外は新しい時給として追加
          if (last && wage === last.wage) next = next.filter(w => !(w.staffId === id && w.date === last.date));
          return compactWages([...next, { staffId: id, wage, date }])
            .sort((a, b) => a.staffId.localeCompare(b.staffId) || a.date.localeCompare(b.date));
        });
      }
      const cur = db.wages.filter(w => w.staffId === id).pop();
      n.wage = cur.wage; n.date = cur.date;
      db.staff = await Store.update('staff', 'スタッフを登録', rows => {
        checkDup(rows);
        return rows.some(o => o.id === id) ? rows.map(o => o.id === id ? n : o) : [...rows, n];
      });
      await syncMembers();
    }, '登録しました');
  };
  if (s) $('s-del').onclick = () => {
    const today = todayStr(), isFuture = e => e.staffId === id && e.date >= today;
    const cnt = db.shifts.filter(isFuture).length;
    if (!confirm(`「${s.disp}」を削除しますか？${cnt ? `\n今日以降のシフト ${cnt}件も削除されます。` : ''}\n過去の実績は残ります。`)) return;
    saving(async () => {
      if (cnt) db.shifts = await Store.update('shifts', '削除したスタッフのシフトを取消', rows => rows.filter(e => !isFuture(e)));
      db.staff = await Store.update('staff', 'スタッフを削除', rows => rows.map(o => o.id === id ? { ...o, deleted: true } : o));
      await syncMembers();
    }, '削除しました');
  };
}

/* ---------- 設定 ---------- */
function settingsSheet() {
  const admin = ROLE === 'admin';
  openSheet(`<h2>設定</h2>
    ${admin ? `<label>時刻の入力単位<select id="c-unit">${TIME_UNITS.map(([v, l]) => `<option value="${v}"${+v === timeUnit() ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <button class="primary wide" id="c-save">入力単位を保存</button>
    <p class="err" role="alert"></p>
    <h3>PC版とのデータの受け渡し</h3>
    <p class="note">PC版の data フォルダのCSV（staff・wage_history・shifts・actuals）を選ぶと、同じ種類のデータを丸ごと置き換えます。</p>
    <input type="file" id="c-file" accept=".csv,text/csv" multiple hidden>
    <div class="two"><button id="c-imp">CSVを取り込む</button><button id="c-exp">CSVを書き出す</button></div>` : ''}
    <h3>この端末の接続</h3>
    <p class="note">${esc(Store.conn.repo)}</p>
    <div class="two"><button class="danger" id="c-out">接続を解除</button><button data-close>閉じる</button></div>`);
  $('c-out').onclick = () => {
    if (!confirm('この端末の接続を解除しますか？\nデータは消えません。もう一度使うにはアクセスキーが必要です。')) return;
    Store.forget(); loadedAt = 0;
    Object.keys(db).forEach(k => { db[k] = []; });
    sheet.close(); draw();
  };
  if (!admin) return;
  const err = sheet.querySelector('.err');
  $('c-save').onclick = () => {
    const value = $('c-unit').value, key = '時刻の入力単位(分)';
    saving(async () => { db.settings = await Store.update('settings', '設定を変更', rows => [...rows.filter(r => r.key !== key), { key, value }]); }, '保存しました');
  };
  const CSVS = ['staff', 'wages', 'shifts', 'actuals'];
  $('c-imp').onclick = () => $('c-file').click();
  $('c-file').onchange = async () => {
    err.textContent = '';
    const files = [...$('c-file').files], picked = [];
    $('c-file').value = '';
    for (const f of files) {
      const key = CSVS.find(k => FILES[k].name === f.name);
      const text = await f.text();
      const head = (parseCSV(text.replace(/^\uFEFF/, ''))[0] || []).map(h => h.trim());
      // 片道交通費は、追加前に保存されたCSVには無い
      if (!key || !FILES[key].header.every(h => head.includes(h) || h === '片道交通費')) {
        err.textContent = `「${f.name}」は取り込めません。PC版の data フォルダのCSVを、名前を変えずに選んでください。`;
        return;
      }
      picked.push({ key, rows: Store.parse(key, text) });
    }
    if (!picked.length || !confirm(`次のデータを置き換えます。今の内容は消えます。\n\n${picked.map(p => `・${FILES[p.key].label}：${db[p.key].length}件 → ${p.rows.length}件`).join('\n')}`)) return;
    saving(async () => {
      for (const p of picked) await Store.update(p.key, 'PC版のデータを取り込み', () => p.rows);
      await loadAll();
      await syncMembers();
    }, '取り込みました');
  };
  $('c-exp').onclick = async () => {
    const files = CSVS.map(k => new File([Store.toCsv(k, db[k])], FILES[k].name, { type: 'text/csv' }));
    if (await shareFiles(files)) return;
    for (const f of files) { downloadBlob(f, f.name); await new Promise(r => setTimeout(r, 300)); }
  };
}

/* ---------- 初回の接続 ---------- */
function drawSetup() {
  $('title').textContent = 'アルバイト管理';
  const repo = new URLSearchParams(location.hash.slice(1)).get('repo') || '';
  view.innerHTML = `<section class="card"><h2>はじめに接続の設定をします${ROLE === 'admin' ? '（管理者用）' : ''}</h2>
    <p class="note">この端末で最初の1回だけ必要です。</p>
    <label>データのリポジトリ<input id="g-repo" value="${esc(repo)}" placeholder="ユーザー名/リポジトリ名" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off"></label>
    <label>${ROLE === 'admin' ? '管理者用' : 'スタッフ用'}のアクセスキー<input id="g-token" type="password" autocomplete="off" placeholder="github_pat_…"></label>
    <p class="err" role="alert"></p><button class="primary wide" id="g-ok">接続する</button>
    <p class="note">アクセスキーはこの端末の中だけに保存されます。${ROLE === 'admin' ? 'このキーでは時給を含む全データを見られるので、スタッフには渡さないでください。' : ''}</p></section>`;
  $('g-ok').onclick = async () => {
    const b = $('g-ok'), err = view.querySelector('.err');
    if (!$('g-repo').value.trim() || !$('g-token').value.trim()) { err.textContent = '両方とも入力してください。'; return; }
    b.disabled = true; b.textContent = '接続しています…'; err.textContent = '';
    try { await Store.connect($('g-repo').value.trim(), $('g-token').value.trim()); await start(); }
    catch (e) { err.textContent = e.message; b.disabled = false; b.textContent = '接続する'; }
  };
}

async function start() {
  draw();
  view.innerHTML = '<p class="note center">読み込んでいます…</p>';
  await refresh(true);
}
document.querySelectorAll('#tabs button').forEach(b => { b.onclick = () => { if (loadedAt) { tab = b.dataset.tab; draw(); window.scrollTo(0, 0); } }; });
$('reload').onclick = () => refresh();
$('gear').onclick = () => { if (loadedAt) settingsSheet(); };
// 他の端末の変更を反映（入力中は何もしない）
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Store.conn && !sheet.open && Date.now() - loadedAt > 30000) refresh(true);
});
if (Store.restore()) start(); else draw();
