/* データの保存先：GitHub の「非公開」リポジトリ（data フォルダの CSV）
 * - 書き込みは毎回「最新を読む → 自分の変更だけ当てる → 保存」。
 *   同時に他の端末が保存していた場合は、読み直してやり直すので、他の人の変更を消さない。
 * - CSV の形式は PC 版と同じ。
 */
'use strict';

const FILES = {
  staff:    { name: 'staff.csv',        label: 'スタッフ', header: ['ID', '氏名', '氏名カナ', '表示名', '時給額', '時給額適用開始日', '休憩時間(分)', '片道交通費', '備考', '削除'] },
  wages:    { name: 'wage_history.csv', label: '時給履歴', header: ['スタッフID', '時給額', '適用開始日'] },
  shifts:   { name: 'shifts.csv',       label: 'シフト',   header: ['日付', 'スタッフID', '開始', '終了'] },
  actuals:  { name: 'actuals.csv',      label: '実績',     header: ['日付', 'スタッフID', '開始', '終了', '休憩(分)'] },
  settings: { name: 'settings.csv',     label: '設定',     header: ['項目', '値'] },
};

/** 画面で使う形 <-> CSV の行 */
const CODEC = {
  staff: {
    from: r => ({ id: r['ID'], name: r['氏名'], kana: r['氏名カナ'], disp: r['表示名'], wage: toInt(r['時給額']), date: normDate(r['時給額適用開始日']),
      brk: toInt(r['休憩時間(分)']), fare: toInt(r['片道交通費']), note: r['備考'] || '', deleted: r['削除'] === '1' }),
    to: s => ({ 'ID': s.id, '氏名': s.name, '氏名カナ': s.kana, '表示名': s.disp, '時給額': s.wage, '時給額適用開始日': s.date,
      '休憩時間(分)': s.brk, '片道交通費': s.fare, '備考': s.note, '削除': s.deleted ? '1' : '' }),
  },
  wages: {
    from: r => ({ staffId: r['スタッフID'], wage: toInt(r['時給額']), date: normDate(r['適用開始日']) }),
    to: w => ({ 'スタッフID': w.staffId, '時給額': w.wage, '適用開始日': w.date }),
  },
  shifts: {
    from: r => ({ date: normDate(r['日付']), staffId: r['スタッフID'], start: normTime(r['開始']), end: normTime(r['終了']) }),
    to: e => ({ '日付': e.date, 'スタッフID': e.staffId, '開始': e.start, '終了': e.end }),
  },
  actuals: {
    from: r => ({ date: normDate(r['日付']), staffId: r['スタッフID'], start: normTime(r['開始']), end: normTime(r['終了']), brk: toInt(r['休憩(分)']) }),
    to: e => ({ '日付': e.date, 'スタッフID': e.staffId, '開始': e.start, '終了': e.end, '休憩(分)': e.brk }),
  },
  settings: { from: r => ({ key: r['項目'], value: r['値'] }), to: s => ({ '項目': s.key, '値': s.value }) },
};

const CONN_KEY = 'arubaito-mobile-conn';
class StoreError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

const Store = {
  conn: null,   // { repo: 'owner/name', token }

  restore() {
    try { this.conn = JSON.parse(localStorage.getItem(CONN_KEY)); } catch (e) { this.conn = null; }
    return !!(this.conn && this.conn.repo && this.conn.token);
  },
  forget() { localStorage.removeItem(CONN_KEY); this.conn = null; },

  async connect(repo, token) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new StoreError('リポジトリは「ユーザー名/リポジトリ名」の形で入力してください。');
    const prev = this.conn;
    this.conn = { repo, token };
    try {
      const info = await (await this.api('')).json();
      if (!info.private) throw new StoreError('このリポジトリは公開されています。氏名や時給が誰でも見られてしまうため、非公開（Private）のリポジトリだけ使えます。');
      localStorage.setItem(CONN_KEY, JSON.stringify(this.conn));
    } catch (e) {
      this.conn = prev;
      throw e;
    }
  },

  async api(path, opt = {}) {
    let res;
    try {
      res = await fetch(`https://api.github.com/repos/${this.conn.repo}${path}`, {
        ...opt, cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.conn.token}`, 'X-GitHub-Api-Version': '2022-11-28' },
      });
    } catch (e) {
      throw new StoreError('通信できませんでした。電波の状態を確認して、もう一度お試しください。', 0);
    }
    if (res.ok) return res;
    const msg = {
      401: 'アクセスキーが無効か、期限が切れています。新しいキーを作って設定し直してください。',
      403: 'このアクセスキーでは操作できません。キーの権限（Contents：Read and write）を確認してください。',
      404: 'リポジトリが見つかりません。名前と、アクセスキーの対象リポジトリを確認してください。',
    }[res.status] || `GitHub でエラーが発生しました（${res.status}）。少し待ってからもう一度お試しください。`;
    throw new StoreError(msg, res.status);
  },

  /** → { rows, sha }。ファイルが無いときは空 */
  async read(key) {
    let j;
    try { j = await (await this.api(`/contents/data/${FILES[key].name}`)).json(); }
    catch (e) { if (e.status === 404) return { rows: [], sha: null }; throw e; }
    return { rows: this.parse(key, b64ToText(j.content)), sha: j.sha };
  },
  parse(key, text) {
    const rows = parseCSV(text.replace(/^\uFEFF/, ''));
    if (!rows.length) return [];
    const head = rows[0].map(s => s.trim());
    return rows.slice(1).filter(r => r.some(c => c.trim() !== ''))
      .map(r => CODEC[key].from(Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()]))));
  },
  toCsv(key, rows) {
    const { header } = FILES[key];
    const lines = [header, ...rows.map(CODEC[key].to).map(o => header.map(h => o[h] ?? ''))];
    return '\uFEFF' + lines.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  },

  /** fn(最新の行) → 新しい行。戻り値は保存後の行 */
  async update(key, message, fn) {
    for (let i = 0; ; i++) {
      const { rows, sha } = await this.read(key);
      const next = fn(rows);
      const body = { message, content: textToB64(this.toCsv(key, next)) };
      if (sha) body.sha = sha;
      try {
        await this.api(`/contents/data/${FILES[key].name}`, { method: 'PUT', body: JSON.stringify(body) });
        return next;
      } catch (e) {
        // 他の端末と同時に保存した → 読み直してやり直す
        if ((e.status === 409 || e.status === 422) && i < 4) { await new Promise(r => setTimeout(r, 200 * (i + 1) + Math.random() * 300)); continue; }
        if (e.status === 409 || e.status === 422) throw new StoreError('他の端末の保存と重なりました。もう一度お試しください。', e.status);
        throw e;
      }
    }
  },
};

function textToB64(s) {
  let bin = '';
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64ToText(s) {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
}
