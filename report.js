/* 帳票の PDF 作成とメール下書き（.eml）作成
 * 外部ライブラリを使わず、表を画像として描いて PDF にする。
 *
 * report = {
 *   title: 'アルバイト実績 2026年12月',
 *   subtitle: '出力日 … 対象スタッフ …',
 *   sections: [{ label, cols: [[key, 見出し, 'num'?]], body: [[{text, num}]], foot: [{text, num}] }]
 * }
 */
'use strict';

const PDF_W = 842, PDF_H = 595;     // A4 横（pt）
const PDF_SCALE = 2;                // 描画倍率（文字をきれいにするため）
const RPT_FONT = '"Yu Gothic UI", "Yu Gothic", "Meiryo", sans-serif';

/** 帳票をページごとの canvas に描く */
function renderReportPages(report) {
  const M = 36, ROW = 19, FS = 10;
  const pages = [];
  let ctx, y;
  const font = (size, bold) => `${bold ? 'bold ' : ''}${size}px ${RPT_FONT}`;

  const newPage = () => {
    const c = document.createElement('canvas');
    c.width = PDF_W * PDF_SCALE; c.height = PDF_H * PDF_SCALE;
    ctx = c.getContext('2d');
    ctx.scale(PDF_SCALE, PDF_SCALE);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PDF_W, PDF_H);
    ctx.textBaseline = 'middle';
    pages.push(c);
    y = M;
  };

  for (const sec of report.sections) {
    newPage();
    // 見出し
    ctx.fillStyle = '#111'; ctx.font = font(15, true); ctx.textAlign = 'left';
    ctx.fillText(`${report.title}　${sec.label}`, M, y + 8);
    ctx.font = font(9.5); ctx.fillStyle = '#555';
    ctx.fillText(report.subtitle, M, y + 26);
    y += 42;

    // 列幅：文字幅を測り、用紙幅いっぱいに広げる
    ctx.font = font(FS, true);
    const widths = sec.cols.map(([, label]) => ctx.measureText(label).width + 14);
    ctx.font = font(FS);
    for (const r of [...sec.body, sec.foot]) r.forEach((c, i) => { widths[i] = Math.max(widths[i], ctx.measureText(c.text).width + 14); });
    const avail = PDF_W - M * 2;
    const total = widths.reduce((a, b) => a + b, 0);
    const k = avail / total;
    const w = widths.map(x => x * k);

    const drawRow = (cells, opt) => {
      let x = M;
      if (opt.bg) { ctx.fillStyle = opt.bg; ctx.fillRect(M, y, avail, ROW); }
      ctx.strokeStyle = '#b9c0ca'; ctx.lineWidth = 0.6;
      ctx.strokeRect(M, y, avail, ROW);
      ctx.font = font(FS, opt.bold);
      cells.forEach((c, i) => {
        if (i) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + ROW); ctx.stroke(); }
        ctx.fillStyle = c.warn ? '#c62828' : '#111';
        if (c.num) { ctx.textAlign = 'right'; ctx.fillText(c.text, x + w[i] - 6, y + ROW / 2 + 0.5); }
        else { ctx.textAlign = 'left'; ctx.fillText(c.text, x + 6, y + ROW / 2 + 0.5); }
        x += w[i];
      });
      ctx.textAlign = 'left';
      y += ROW;
    };
    const header = sec.cols.map(([, label, cls]) => ({ text: label, num: cls === 'num' }));
    drawRow(header, { bg: '#e9edf3', bold: true });

    if (!sec.body.length) {
      ctx.font = font(FS); ctx.fillStyle = '#777';
      ctx.fillText('この月の実績はありません', M + 6, y + ROW / 2);
      y += ROW;
    }
    for (const r of sec.body) {
      if (y + ROW * 2 > PDF_H - M) { newPage(); drawRow(header, { bg: '#e9edf3', bold: true }); }
      drawRow(r, {});
    }
    if (y + ROW > PDF_H - M) { newPage(); drawRow(header, { bg: '#e9edf3', bold: true }); }
    drawRow(sec.foot, { bg: '#f3f5f8', bold: true });
  }

  // ページ番号
  pages.forEach((c, i) => {
    const g = c.getContext('2d');
    g.font = `9px ${RPT_FONT}`; g.fillStyle = '#666'; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
    g.fillText(`${report.title}　${i + 1} / ${pages.length}`, PDF_W - 36, PDF_H - 16);
  });
  return pages;
}

/** canvas の配列から PDF（Blob）を作る */
function canvasesToPdf(canvases) {
  const enc = new TextEncoder();
  const parts = [];
  const offs = [];
  let len = 0;
  const push = b => { if (typeof b === 'string') b = enc.encode(b); parts.push(b); len += b.length; };
  const obj = (id, write) => { offs[id] = len; push(`${id} 0 obj\n`); write(); push('\nendobj\n'); };

  const n = canvases.length;
  const pageId = i => 3 + i * 3;
  push('%PDF-1.4\n%âã\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${canvases.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] /Count ${n} >>`));
  canvases.forEach((c, i) => {
    const p = pageId(i), cid = p + 1, img = p + 2;
    const jpg = Uint8Array.from(atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]), ch => ch.charCodeAt(0));
    obj(p, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_W} ${PDF_H}] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${cid} 0 R >>`));
    const s = `q ${PDF_W} 0 0 ${PDF_H} 0 0 cm /Im0 Do Q`;
    obj(cid, () => push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`));
    obj(img, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
      push(jpg);
      push('\nendstream');
    });
  });
  const count = 2 + n * 3;
  const xref = len;
  let x = `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= count; id++) x += `${String(offs[id]).padStart(10, '0')} 00000 n \n`;
  push(x + `trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/* ---------- メール下書き（.eml） ---------- */
function b64utf8(s) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}
function mimeWord(s) { return `=?UTF-8?B?${b64utf8(s)}?=`; }
function wrap76(s) { return s.replace(/.{1,76}/g, '$&\r\n'); }
async function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}
/** PDF を添付した未送信メール（.eml）を作る。X-Unsent: 1 で Outlook では送信画面として開く */
async function makeEml({ to, subject, body, fileName, pdf }) {
  const boundary = 'b_' + Math.random().toString(36).slice(2);
  const pdf64 = await blobToBase64(pdf);
  const text = [
    `To: ${to}`,
    `Subject: ${mimeWord(subject)}`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64utf8(body.replace(/\r?\n/g, '\r\n'))),
    `--${boundary}`,
    `Content-Type: application/pdf; name="${mimeWord(fileName)}"`,
    `Content-Disposition: attachment; filename="${mimeWord(fileName)}"`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(pdf64),
    `--${boundary}--`,
    '',
  ].join('\r\n');
  return new Blob([text], { type: 'message/rfc822' });
}

function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
}
