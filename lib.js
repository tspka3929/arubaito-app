/* 計算・日付・CSV の共通関数（PC版 assets/common.js と同じ計算） */
'use strict';

function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** 時給履歴を日付順に並べ、直前と同じ時給額の行は前の行にまとめる（計算結果は変わらない） */
function compactWages(list) {
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
  const last = {};
  return sorted.filter(w => {
    if (last[w.staffId] === w.wage) return false;
    last[w.staffId] = w.wage;
    return true;
  });
}

const TIME_UNITS = [['60', '1時間'], ['30', '30分'], ['15', '15分'], ['1', '1分']];
/** 時・分のセレクトで時刻を入力する部品。unit 分刻み。
 *  既に登録済みの値が刻みに合わない場合も、そのまま表示する（エラーにしない） */
function makeTimePicker(el, unit) {
  el.classList.add('tp');
  el.innerHTML = `<select class="h"><option value="">--</option>${Array.from({ length: 24 }, (_, h) => `<option value="${pad(h)}">${h}</option>`).join('')}</select><span>時</span>` +
    `<select class="m"></select><span>分</span>`;
  const hs = el.querySelector('.h'), ms = el.querySelector('.m');
  const fillMin = (extra) => {
    const mins = new Set();
    for (let m = 0; m < 60; m += unit) mins.add(pad(m));
    if (extra) mins.add(extra);
    ms.innerHTML = '<option value="">--</option>' + [...mins].sort().map(m => `<option value="${m}">${m}</option>`).join('');
  };
  fillMin();
  hs.addEventListener('change', () => { if (hs.value && !ms.value) ms.value = '00'; });
  return {
    /** snap=true のときは刻みに合わせて切り捨て（新規入力の初期値用） */
    set(t, snap) {
      const v = normTime(t);
      let [h, m] = v ? v.split(':') : ['', ''];
      if (snap && m) m = pad(Math.floor(+m / unit) * unit);
      fillMin(m);
      hs.value = h; ms.value = m;
    },
    get() { return hs.value && ms.value ? `${hs.value}:${ms.value}` : ''; },
    focus() { hs.focus(); },
  };
}
/** その日に適用される時給（適用開始日 <= 日付 のうち最新）。なければ null */
function wageAt(wages, staffId, date) {
  let hit = null;
  for (const w of wages) if (w.staffId === staffId && w.date <= date) hit = w;
  return hit ? hit.wage : null;
}

/** 割増賃金（25%分）：1日の実働が8時間を超えた分 × 時給 × 25%。1円未満切り捨て。支給額には含めない */
function overtimePay(min, wage) { return wage == null ? 0 : Math.floor(Math.max(0, min - 480) * wage / 240); }

/* ---------------- 小物 ---------------- */
/** 休憩時間の選択肢 [分, 表示] */
const BREAKS = [['', '選択'], ['0', 'なし'], ['15', '15分'], ['30', '30分'], ['45', '45分'], ['60', '1時間'], ['75', '1時間15分'], ['90', '1時間30分'], ['120', '2時間']];
/** 休憩の分数を選択肢のHTMLに（選択肢にない値も表示できるようにする） */
function breakOptions(sel) {
  const opts = [...BREAKS];
  if (sel !== '' && sel != null && !opts.some(([v]) => v === String(sel))) opts.push([String(sel), sel + '分']);
  return opts.map(([v, l]) => `<option value="${v}"${String(sel ?? '') === v ? ' selected' : ''}>${l}</option>`).join('');
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function toInt(s) {
  const n = parseInt(String(s ?? '').replace(/[,，円\s]/g, '').replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0) - 0xFEE0)), 10);
  return Number.isFinite(n) ? n : null;
}
function yen(n) { return n == null ? '' : n.toLocaleString('ja-JP'); }
function pad(n) { return String(n).padStart(2, '0'); }
/** 'YYYY/MM/DD' に揃える（2026-1-5, 2026/1/5 なども受け付ける） */
function normDate(s) {
  const m = String(s ?? '').match(/(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/);
  return m ? `${m[1]}/${pad(m[2])}/${pad(m[3])}` : '';
}
/** 'HH:MM' に揃える */
function normTime(s) {
  const m = String(s ?? '').match(/(\d{1,2}):(\d{2})/);
  return m ? `${pad(m[1])}:${m[2]}` : '';
}
function ymd(y, m, d) { return `${y}/${pad(m)}/${pad(d)}`; }
function todayStr() { const t = new Date(); return ymd(t.getFullYear(), t.getMonth() + 1, t.getDate()); }
/** 'YYYY/MM/DD' <-> input[type=date] の 'YYYY-MM-DD' */
function toInputDate(s) { return s ? s.replace(/\//g, '-') : ''; }
function fromInputDate(s) { return s ? s.replace(/-/g, '/') : ''; }
function toMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
/** 'H:MM' 表示（先頭ゼロなし） */
function showTime(t) { return t ? t.replace(/^0(\d)/, '$1') : ''; }
function fmtMin(min) { return `${Math.floor(min / 60)}:${pad(min % 60)}`; }
const DOW = ['日', '月', '火', '水', '木', '金', '土'];
function dow(date) { const [y, m, d] = date.split('/').map(Number); return DOW[new Date(y, m - 1, d).getDay()]; }
function newId() { return 'S' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

