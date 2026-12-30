// 表を Excel(.xlsx) にする。線はセルの罫線、名前と点数はふつうのセルなので、Excel でそのまま直せる。
import { teamLabel, teamById, islandTeams } from './core.js?v=3';

const INK = 'FF1B2230', RED = 'FFB01E28', MUTE = 'FF5F6876', FAINT = 'FFA3ABB6', NAVY = 'FF17233A', WHITE = 'FFFFFFFF';
const LINE = { style: 'thin', color: INK, pri: 1 }, WIN = { style: 'medium', color: RED, pri: 3 };
const BOX = { style: 'thin', color: INK, pri: 2 }, PALE = { style: 'thin', color: FAINT, pri: 2 };

/* ---------- 1枚のシート ---------- */
// 範囲はすべて「はじまりを含み、終わりを含まない」。行と列は0から数える。
class Sheet {
  constructor(name) { Object.assign(this, { name, cells: new Map(), merges: [], H: new Map(), V: new Map(), widths: [], heights: new Map() }); }
  cell(r, c) {
    const k = `${r},${c}`;
    if (!this.cells.has(k)) this.cells.set(k, { r, c, v: null, s: {} });
    return this.cells.get(k);
  }
  text(r1, c1, r2, c2, v, s = {}) {
    for (let r = r1; r < r2; r++) for (let c = c1; c < c2; c++) Object.assign(this.cell(r, c).s, s);
    this.cell(r1, c1).v = v;
    if (r2 - r1 > 1 || c2 - c1 > 1) this.merges.push([r1, c1, r2, c2]);
  }
  fill(r1, c1, r2, c2, fill) { for (let r = r1; r < r2; r++) for (let c = c1; c < c2; c++) this.cell(r, c).s.fill = fill; }
  edge(map, k, e) { if (!map.has(k) || map.get(k).pri <= e.pri) map.set(k, e); }
  hline(r, c1, c2, e) { for (let c = Math.min(c1, c2); c < Math.max(c1, c2); c++) this.edge(this.H, `${r},${c}`, e); }
  vline(c, r1, r2, e) { for (let r = Math.min(r1, r2); r < Math.max(r1, r2); r++) this.edge(this.V, `${r},${c}`, e); }
  box(r1, c1, r2, c2, e) { this.hline(r1, c1, c2, e); this.hline(r2, c1, c2, e); this.vline(c1, r1, r2, e); this.vline(c2, r1, r2, e); }
}

const wide = s => [...String(s)].reduce((a, ch) => a + (ch.codePointAt(0) > 0xff ? 2 : 1), 0);
const num = s => (/^\d{1,9}(\.\d+)?$/.test(s) ? Number(s) : s);
const circled = n => (n <= 20 ? String.fromCodePoint(0x245f + n) : n <= 35 ? String.fromCodePoint(0x323c + n) : n <= 50 ? String.fromCodePoint(0x328d + n) : `(${n})`);
const tint = hex => { // 島の色をうすくする
  const v = [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.1));
  return `FF${v.map(x => x.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

/* ---------- トーナメント表のシート ---------- */
function bracketSheet(st, tree, tape) {
  const sh = new Sheet('トーナメント表');
  const { root, cols } = tree;
  const both = st.layout === 'both', tall = st.layout === 'tall';
  const many = st.islands.length > 1, seeds = st.teams.some(t => t.seed);
  const memos = Object.values(st.results).some(r => r.memo);
  const label = id => teamLabel(st, id);
  const nameW = Math.min(32, Math.max(13, ...st.teams.map(t => wide(label(t.id)) * 1.1 + 3)));
  const roundW = memos ? 14 : 9.5;
  const res = m => st.results[m.id];
  const center = { h: 'center', v: 'center', shrink: true };
  const winner = root.winner;

  let top = 1; // 0行目は余白
  const titleRows = [];
  if (st.title) { titleRows.push([top, st.title, { size: 16, bold: true }]); sh.heights.set(top, 27); top++; }
  if (st.sub) { titleRows.push([top, st.sub, { size: 10, color: MUTE }]); sh.heights.set(top, 17); top++; }
  const ruleRow = titleRows.length ? top : null;
  if (ruleRow) { sh.heights.set(top, 8); top++; }

  const slots = [];
  st.islands.forEach((is, i) => is.slots.forEach((team, k) => { if (team != null) slots.push({ i, k, team }); }));
  // 葉を並べる。1チームが2ます、組の間と島の間をあける。戻り値は線の位置（ますの境目）
  const place = (list, start) => {
    let p = start - 1, prev = null;
    const at = new Map();
    for (const s of list) {
      if (!prev) p += 2; else p += 2 + (prev.i !== s.i ? 3 : (prev.k >> 1) !== (s.k >> 1) ? 1 : 0);
      at.set(s.team, p); prev = s;
    }
    return at;
  };
  const posIn = leafAt => { const f = n => (n.type === 'match' ? Math.floor((f(n.a) + f(n.b)) / 2) : leafAt(n)); return f; };
  const leavesOf = n => (n.type === 'match' ? [...leavesOf(n.a), ...leavesOf(n.b)] : [n]);
  const scoreStyle = win => ({ size: 11, bold: true, color: win ? RED : INK, shrink: true, v: 'center' });

  // 横向きの山を描く。round(k) は k 回戦の列の範囲、dir は進む向き（1で右、-1で左）
  const drawRow = (m, pos, round, dir) => {
    const inner = k => round(k)[dir > 0 ? 1 : 0], edge0 = round(1)[dir > 0 ? 0 : 1];
    const [c1, c2] = round(m.col), X = inner(m.col), y = pos(m), h = dir > 0 ? 'right' : 'left';
    [m.a, m.b].forEach((n, j) => {
      const yn = pos(n), win = m.winner != null && m.winner === (j ? m.pb : m.pa), e = win ? WIN : LINE;
      sh.hline(yn, n.type === 'match' ? inner(n.col) : edge0, X, e);
      sh.vline(X, yn, y, e);
      const s = res(m)?.s[j];
      if (s) sh.text(j ? yn : yn - 1, c1, (j ? yn : yn - 1) + 1, c2, num(s), { ...scoreStyle(win), h });
    });
    sh.text(y - 1, c1, y, c2, circled(m.no), { size: 9, color: MUTE, h, v: 'center' });
    if (res(m)?.memo) sh.text(y, c1, y + 1, c2, res(m).memo, { size: 8, color: MUTE, h, v: 'center', shrink: true });
  };
  const nameCell = (r1, c1, r2, c2, id, extra = {}) => {
    sh.text(r1, c1, r2, c2, label(id), { size: 11, fill: WHITE, ...center, ...extra });
    sh.box(r1, c1, r2, c2, BOX);
  };
  const champion = (r1, c1, r2, c2) => {
    sh.text(r1, c1, r2, c2, winner != null ? label(winner) : '優勝', winner != null ? { size: 14, bold: true, ...center } : { size: 10, color: MUTE, ...center });
    sh.box(r1, c1, r2, c2, winner != null ? { ...WIN, pri: 4 } : PALE);
    if (winner != null) sh.text(r1 - 1, c1, r1, c2, '優勝', { size: 10, bold: true, color: RED, h: 'center', v: 'center' });
  };
  const head = (r, c1, c2, s, h = 'center') => sh.text(r, c1, r + 1, c2, s, { size: 9, color: MUTE, h, v: 'center' });

  let bottom, right, mini; // mini: 順位決定戦に使う列
  sh.widths[0] = 2;

  if (!tall) {
    let c = 1;
    const col = w => { sh.widths[c] = w; return c++; };
    const A = { band: many ? col(4) : null, seed: seeds ? col(4) : null, name: col(nameW) };
    const n = both ? cols - 1 : cols;
    const L = Array.from({ length: n }, () => col(roundW));
    let cen, B, R = [], stub, champ;
    if (both) {
      const w = Math.max(11, nameW * 0.62);
      cen = [col(2.5), col(w), col(w), col(2.5)]; // 両はしは、優勝の枠と準決勝の線をはなすための列
      R = Array.from({ length: n }, () => col(roundW)).reverse();
      B = { name: col(nameW), seed: seeds ? col(4) : null, band: many ? col(4) : null };
    } else { stub = col(3); champ = col(Math.max(18, nameW)); }
    right = c;
    const span = list => k => [list[k - 1], list[k - 1] + 1];
    const headRow = top++;
    const groups = both ? [leavesOf(root.a), leavesOf(root.b)] : [leavesOf(root)];
    const at = groups.map(g => { const t = new Set(g.map(x => x.team)); return place(slots.filter(s => t.has(s.team)), top); });
    let pos = at.map(m => posIn(x => m.get(x.team)));
    let yr;
    if (both) {
      const ys = [pos[0](root.a), pos[1](root.b)];
      yr = Math.max(...ys, top + 5);
      at.forEach((m, j) => m.forEach((v, k) => m.set(k, v + yr - ys[j])));
      pos = at.map(m => posIn(x => m.get(x.team)));
    } else yr = pos[0](root);
    bottom = Math.max(...at.flatMap(m => [...m.values()])) + 1;

    if (many) st.islands.forEach((is, i) => {
      const side = at.findIndex(m => m.has(islandTeams(is)[0])), P = side ? B : A;
      const ys = islandTeams(is).map(t => at[side].get(t));
      const [r1, r2] = [Math.min(...ys) - 1, Math.max(...ys) + 1];
      const reach = Math.max(0, ...tree.main.filter(m => m.id.startsWith(`${is.id}.`)).map(m => m.col));
      const color = `FF${tape[i % tape.length].slice(1).toUpperCase()}`;
      const cs = [P.seed ?? P.name, P.name, ...(side ? R : L).slice(0, reach)];
      sh.fill(r1, Math.min(...cs), r2, Math.max(...cs) + 1, tint(tape[i % tape.length]));
      sh.text(r1, P.band, r2, P.band + 1, is.name, { size: 10, bold: st.font !== 'mincho', color: WHITE, fill: color, h: 'center', v: 'center', rot: 255 });
    });
    at.forEach((m, j) => {
      const P = j ? B : A;
      m.forEach((y, id) => {
        nameCell(y - 1, P.name, y + 1, P.name + 1, id);
        const s = teamById(st, id).seed;
        if (s) sh.text(y - 1, P.seed, y + 1, P.seed + 1, `S${s}`, { size: 9, bold: true, h: 'center', v: 'center' });
      });
    });
    for (const m of tree.main) {
      if (both && m === root) continue;
      const j = both && at[1].has(leavesOf(m)[0].team) ? 1 : 0;
      drawRow(m, pos[j], span(j ? R : L), j ? -1 : 1);
    }
    for (let k = 1; k <= n; k++) [L, R].forEach((list, j) => {
      if (list.length && tree.main.some(m => m !== (both && root) && m.col === k && at[j].has(leavesOf(m)[0].team))) head(headRow, list[k - 1], list[k - 1] + 1, tree.roundName(k));
    });
    if (both) {
      const [gl, l, r, gr] = cen;
      [root.a, root.b].forEach((x, j) => {
        const win = winner != null && winner === (j ? root.pb : root.pa), e = win ? WIN : LINE;
        const list = j ? R : L, from = x.type === 'match' ? list[x.col - 1] + (j ? 0 : 1) : list.length ? list[0] + (j ? 1 : 0) : (j ? gr + 1 : gl);
        sh.hline(yr, from, r, e);
        if (win) sh.vline(r, yr - 2, yr, WIN); else sh.vline(r, yr - 2, yr, LINE);
        const s = res(root)?.s[j];
        if (s) sh.text(yr - 1, j ? r : l, yr, (j ? r : l) + 1, num(s), { ...scoreStyle(win), size: 13, h: j ? 'left' : 'right' });
      });
      champion(yr - 4, l, yr - 2, r + 1);
      sh.text(yr, l, yr + 1, r + 1, `${circled(root.no)} 決勝`, { size: 9, color: MUTE, h: 'center', v: 'center' });
      if (res(root)?.memo) sh.text(yr + 1, l, yr + 2, r + 1, res(root).memo, { size: 8, color: MUTE, ...center });
      bottom = Math.max(bottom, yr + 2);
    } else {
      sh.hline(yr, stub, champ, winner != null ? WIN : LINE);
      champion(yr - 1, champ, yr + 1, champ + 1);
    }
    const seq = [...L, ...(both ? [...cen, ...[...R].reverse(), B.name] : [stub, champ])];
    mini = { name: [A.name, A.name + 1], round: k => [seq[k - 1], seq[k - 1] + 1], out: k => [seq[k], Math.min(right, seq[k] + 3)] };
  } else {
    const W = memos ? 5.6 : 3.4, first = 2;
    sh.widths[1] = 10;
    const at = place(slots, first), pos = posIn(x => at.get(x.team));
    right = Math.max(...at.values()) + 1;
    const rowC = top + 4; // 決勝の線
    const R = k => rowC + (cols - k) * 3;
    const xr = pos(root), names = R(0), len = Math.max(...st.teams.map(t => [...label(t.id)].length));
    const size = Math.min(11, Math.max(5.5, Math.floor(380 / len / 1.62 * 2) / 2)); // たて書きは1文字に文字の大きさの約1.6倍を使う
    sh.heights.set(names, Math.max(70, Math.min(405, len * size * 1.62 + 16)));
    const seedRow = seeds ? names + 1 : null, bandRow = many ? names + 1 + (seeds ? 1 : 0) : null;
    bottom = names + 1 + (seeds ? 1 : 0) + (many ? 1 : 0);
    const half = Math.ceil(Math.max(11, nameW * 0.6) / W);
    const c1 = Math.max(1, xr - half), c2 = Math.max(xr + half, c1 + 2);
    right = Math.max(right, c2);
    if (many) st.islands.forEach((is, i) => {
      const xs = islandTeams(is).map(t => at.get(t)), [a, b] = [Math.min(...xs) - 1, Math.max(...xs) + 1];
      const reach = Math.max(0, ...tree.main.filter(m => m.id.startsWith(`${is.id}.`)).map(m => m.col));
      sh.fill(R(reach), a, bandRow, b, tint(tape[i % tape.length]));
      sh.text(bandRow, a, bandRow + 1, b, is.name, { size: 10, bold: true, color: WHITE, fill: `FF${tape[i % tape.length].slice(1).toUpperCase()}`, ...center });
      sh.heights.set(bandRow, 17);
    });
    at.forEach((x, id) => {
      nameCell(names, x - 1, names + 1, x + 1, id, { rot: 255, shrink: false, size });
      const s = teamById(st, id).seed;
      if (s) sh.text(seedRow, x - 1, seedRow + 1, x + 1, `S${s}`, { size: 9, bold: true, h: 'center', v: 'center' });
    });
    for (const m of tree.main) {
      const y = R(m.col), x = pos(m);
      [m.a, m.b].forEach((n, j) => {
        const xn = pos(n), win = m.winner != null && m.winner === (j ? m.pb : m.pa), e = win ? WIN : LINE;
        sh.vline(xn, y, R(n.type === 'match' ? n.col : 0), e);
        sh.hline(y, xn, x, e);
        const s = res(m)?.s[j];
        if (s) sh.text(y, j ? xn : xn - 1, y + 1, j ? xn + 1 : xn, num(s), { ...scoreStyle(win), h: j ? 'left' : 'right' });
      });
      sh.text(y, x - 1, y + 1, x + 1, circled(m.no), { size: 9, color: MUTE, h: 'center', v: 'center' });
      if (res(m)?.memo) sh.text(y + 1, x - 1, y + 2, x + 1, res(m).memo, { size: 8, color: MUTE, ...center });
    }
    for (let k = 1; k <= cols; k++) head(R(k), 1, 2, tree.roundName(k), 'left');
    sh.vline(xr, rowC - 1, rowC, winner != null ? WIN : LINE);
    champion(rowC - 3, c1, rowC - 1, c2);
    const ns = 1 + Math.ceil(Math.max(6, nameW - 10) / W), rs = Math.ceil(roundW / W), os = Math.ceil(26 / W);
    const s0 = 1 + ns, from = k => s0 + (k - 1) * rs;
    mini = { name: [1, s0], round: k => [from(k), from(k + 1)], out: k => [from(k + 1), from(k + 1) + os] };
    if (tree.extras.length) right = Math.max(right, ...tree.extras.map(e => mini.out(e.cols)[1]));
    for (let c = first; c < right; c++) sh.widths[c] = W;
  }

  /* 順位決定戦 */
  let y0 = bottom + 2;
  for (const e of tree.extras) {
    sh.text(y0, mini.name[0], y0 + 1, mini.round(1)[1], e.title, { size: 11, bold: true, h: 'left', v: 'center' });
    const at = new Map(e.leaves.map((n, i) => [n, y0 + 3 + i * 2 + (i > 1 ? 1 : 0)]));
    const pos = posIn(n => at.get(n));
    at.forEach((y, n) => {
      const id = n.match.loser;
      sh.text(y - 1, mini.name[0], y + 1, mini.name[1], id != null ? label(id) : `第${n.match.no}試合の敗者`, { size: id != null ? 11 : 9, color: id != null ? INK : MUTE, fill: WHITE, ...center });
      sh.box(y - 1, mini.name[0], y + 1, mini.name[1], id != null ? BOX : PALE);
    });
    for (const m of e.matches) drawRow(m, pos, mini.round, 1);
    const y = pos(e.root), w = e.root.winner, [o1, o2] = mini.out(e.cols);
    sh.text(y - 1, o1, y + 1, o2, w != null ? `${e.out}　${label(w)}` : e.out, { size: w != null ? 12 : 10, bold: w != null, color: w != null ? RED : MUTE, h: 'left', v: 'center', indent: 1, shrink: true });
    y0 = Math.max(...at.values()) + 3;
    bottom = y0 - 1;
  }

  for (const [r, v, s] of titleRows) sh.text(r, 1, r + 1, right, v, { ...s, h: st.layout === 'side' ? 'left' : 'center', v: 'center', shrink: true });
  if (ruleRow) sh.hline(ruleRow, 1, right, { style: 'double', color: INK, pri: 1 });
  Object.assign(sh, { rows: bottom, cols: right, landscape: !((bottom * 14) > sh.widths.reduce((a, w) => a + (w ?? 9) * 5.6, 0)), rowH: 14, fit: Math.ceil(bottom / 130) });
  return sh;
}

/* ---------- 試合一覧のシート ---------- */
function listSheet(st, tree) {
  const sh = new Sheet('試合一覧');
  const many = st.islands.length > 1;
  const who = (n, id) => (id != null ? teamLabel(st, id) : `第${n.match?.no ?? n.no}試合の${n.type === 'loser' ? '敗者' : '勝者'}`);
  const heads = ['試合', '回戦', ...(many ? ['島'] : []), 'チーム', '点', '点', 'チーム', '勝ち', '時間・コートなど'];
  const rows = tree.order.map(m => {
    const r = st.results[m.id], isle = st.islands.find(is => m.id.startsWith(`${is.id}.`));
    const s = i => (r?.s[i] ? num(r.s[i]) : '');
    return [m.no, tree.round.get(m), ...(many ? [isle?.name ?? ''] : []), who(m.a, m.pa), s(0), s(1), who(m.b, m.pb), m.winner != null ? teamLabel(st, m.winner) : '', r?.memo ?? ''];
  });
  const nameCols = heads.map((h, i) => [h, i]).filter(([h]) => h === 'チーム' || h === '勝ち').map(x => x[1]);
  heads.forEach((h, c) => {
    sh.widths[c] = Math.min(34, Math.max(wide(h) + 4, ...rows.map(r => wide(r[c]) * 1.1 + 3)));
    sh.text(0, c, 1, c + 1, h, { size: 10, bold: true, color: WHITE, fill: NAVY, h: 'center', v: 'center' });
  });
  rows.forEach((row, i) => row.forEach((v, c) => {
    const won = nameCols.includes(c) && heads[c] === '勝ち' && v;
    sh.text(i + 1, c, i + 2, c + 1, v === '' ? null : v, { size: 11, h: nameCols.includes(c) || c === heads.length - 1 ? 'left' : 'center', v: 'center', ...(won ? { bold: true, color: RED } : {}) });
  }));
  for (let r = 0; r <= rows.length; r++) for (let c = 0; c < heads.length; c++) sh.box(r, c, r + 1, c + 1, PALE);
  return Object.assign(sh, { rows: rows.length + 1, cols: heads.length, freeze: true, rowH: 20, landscape: true, fit: 0 });
}

/* ---------- ファイルの形 ---------- */
const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const colName = c => { let s = ''; for (c++; c; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function styleBook(fontName, family) {
  const pool = first => { const m = new Map(first.map((x, i) => [x, i])); return { m, id: x => { if (!m.has(x)) m.set(x, m.size); return m.get(x); } }; };
  const font = s => `<font>${s.bold ? '<b/>' : ''}<sz val="${Math.round((s.size ?? 11) * 2) / 2}"/><color rgb="${s.color ?? INK}"/><name val="${fontName}"/><family val="${family}"/><charset val="128"/></font>`;
  const fonts = pool([font({})]);
  const fills = pool(['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']);
  const line = (t, e) => (e ? `<${t} style="${e.style}"><color rgb="${e.color}"/></${t}>` : `<${t}/>`);
  const border = b => `<border>${line('left', b.l)}${line('right', b.r)}${line('top', b.t)}${line('bottom', b.b)}<diagonal/></border>`;
  const borders = pool([border({})]);
  const xfs = pool(['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']);
  return {
    id(s, b) {
      const f = fonts.id(font(s)), g = s.fill ? fills.id(`<fill><patternFill patternType="solid"><fgColor rgb="${s.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0, d = borders.id(border(b));
      const al = `<alignment${s.h ? ` horizontal="${s.h}"` : ''} vertical="${s.v ?? 'center'}"${s.rot ? ` textRotation="${s.rot}"` : ''}${s.indent ? ` indent="${s.indent}"` : ''}${s.shrink ? ' shrinkToFit="1"' : ''}/>`;
      return xfs.id(`<xf numFmtId="0" fontId="${f}" fillId="${g}" borderId="${d}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${al}</xf>`);
    },
    xml() {
      const list = (t, p) => `<${t} count="${p.m.size}">${[...p.m.keys()].join('')}</${t}>`;
      return `${HEAD}<styleSheet xmlns="${NS}">${list('fonts', fonts)}${list('fills', fills)}${list('borders', borders)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list('cellXfs', xfs)}<cellStyles count="1"><cellStyle name="標準" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    },
  };
}

function sheetXML(sh, styles, strings, active) {
  // 線の通るセルも書き出す（となり合う2つのセルの両方に同じ線を持たせる）
  for (const k of sh.H.keys()) { const [r, c] = k.split(',').map(Number); sh.cell(r, c); if (r) sh.cell(r - 1, c); }
  for (const k of sh.V.keys()) { const [r, c] = k.split(',').map(Number); sh.cell(r, c); if (c) sh.cell(r, c - 1); }
  const rows = new Map();
  for (const x of sh.cells.values()) { if (!rows.has(x.r)) rows.set(x.r, []); rows.get(x.r).push(x); }
  for (const r of sh.heights.keys()) if (!rows.has(r)) rows.set(r, []);
  const data = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([r, list]) => {
    const h = sh.heights.get(r) ?? sh.rowH;
    return `<row r="${r + 1}" ht="${h}" customHeight="1">${list.sort((a, b) => a.c - b.c).map(x => {
      const b = { t: sh.H.get(`${r},${x.c}`), b: sh.H.get(`${r + 1},${x.c}`), l: sh.V.get(`${r},${x.c}`), r: sh.V.get(`${r},${x.c + 1}`) };
      const at = `r="${colName(x.c)}${r + 1}" s="${styles.id(x.s, b)}"`;
      if (x.v == null) return `<c ${at}/>`;
      return typeof x.v === 'number' ? `<c ${at}><v>${x.v}</v></c>` : `<c ${at} t="s"><v>${strings.id(x.v)}</v></c>`;
    }).join('')}</row>`;
  }).join('');
  const widths = Array.from({ length: sh.cols }, (_, c) => `<col min="${c + 1}" max="${c + 1}" width="${(sh.widths[c] ?? 9).toFixed(2)}" customWidth="1"/>`).join('');
  const merges = sh.merges.map(([r1, c1, r2, c2]) => `<mergeCell ref="${colName(c1)}${r1 + 1}:${colName(c2 - 1)}${r2}"/>`).join('');
  return `${HEAD}<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${active ? ' tabSelected="1"' : ''} workbookViewId="0">${sh.freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="${sh.rowH}" customHeight="1"/><cols>${widths}</cols><sheetData>${data}</sheetData>${merges ? `<mergeCells count="${sh.merges.length}">${merges}</mergeCells>` : ''}<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="${sh.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="${sh.fit}"/></worksheet>`;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(files) { // 圧縮なしの zip
  const enc = new TextEncoder(), parts = [], dir = [];
  let at = 0;
  const pack = spec => { const v = new DataView(new ArrayBuffer(spec.reduce((a, x) => a + x[0], 0))); let p = 0; for (const [n, x] of spec) { if (n === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true); p += n; } return new Uint8Array(v.buffer); };
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), crc = crc32(d);
    const common = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x5c21], [4, crc], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
    dir.push(pack([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), n);
    const h = pack([[4, 0x04034b50], ...common]);
    parts.push(h, n, d); at += h.length + n.length + d.length;
  }
  const size = dir.reduce((a, x) => a + x.length, 0);
  const all = [...parts, ...dir, pack([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])];
  const out = new Uint8Array(at + size + 22);
  let p = 0;
  for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

export const sheets = (st, tree, tape) => [bracketSheet(st, tree, tape), listSheet(st, tree)];

// tree は settle() ずみのもの、tape は島の色
export function toXLSX(st, tree, tape) {
  const styles = styleBook(...(st.font === 'mincho' ? ['游明朝', 1] : ['游ゴシック', 3]));
  const map = new Map(), strings = { id: s => { if (!map.has(s)) map.set(s, map.size); return map.get(s); } };
  const list = sheets(st, tree, tape);
  const xml = list.map((s, i) => sheetXML(s, styles, strings, i === 0));
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const rel = (id, t, to) => `<Relationship Id="rId${id}" Type="${REL}/${t}" Target="${to}"/>`;
  const rels = x => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${type}.sharedStrings+xml"/></Types>`],
    ['_rels/.rels', rels(rel(1, 'officeDocument', 'xl/workbook.xml'))],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${list.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels(list.map((_, i) => rel(i + 1, 'worksheet', `worksheets/sheet${i + 1}.xml`)).join('') + rel(list.length + 1, 'styles', 'styles.xml') + rel(list.length + 2, 'sharedStrings', 'sharedStrings.xml'))],
    ...xml.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, x]),
    ['xl/styles.xml', styles.xml()],
    ['xl/sharedStrings.xml', `${HEAD}<sst xmlns="${NS}" uniqueCount="${map.size}">${[...map.keys()].map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`],
  ]);
}
