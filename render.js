// 表の絵を「線・四角・文字」の一覧として組み立て、SVG(画面用)と canvas(画像保存用)の両方に描く。
import { teamById, teamLabel, islandTeams } from './core.js?v=2';

const INK = '#1b2230', RED = '#b01e28', MUTE = '#5f6876', FAINT = '#a3abb6', PAPER = '#fff', PICK = '#1f5fae';
const WIN = 3.4, LINE = 1.3;
// 島の色。並べても騒がしくならないよう、彩度を抑えてある
export const TAPE = ['#2c4a70', '#4f6650', '#7a5b36', '#5d4a72', '#2f6668', '#7b4046', '#535d6b', '#6a6233'];
export const FONTS = {
  gothic: '"Noto Sans JP","Hiragino Sans","BIZ UDPGothic","Yu Gothic UI",sans-serif',
  mincho: '"Noto Serif JP","Hiragino Mincho ProN","BIZ UDPMincho","Yu Mincho",serif',
};

const ctx = document.createElement('canvas').getContext('2d');
let family = FONTS.gothic;
// 太さの差で箱からはみ出さないよう、いちばん太い字で測る
function measure(s, size) { ctx.font = `700 ${size}px ${family}`; return ctx.measureText(s).width; }
function fit(s, size, max, min = 9) {
  while (size > min && measure(s, size) > max) size -= 0.5;
  if (measure(s, size) > max) {
    const cs = [...s];
    while (cs.length > 1 && measure(`${cs.join('')}…`, size) > max) cs.pop();
    s = `${cs.join('')}…`;
  }
  return [s, size];
}

// たて書き: 英数字3文字以上の並びとかっこ類は横に倒す。長音は筆の向きが合うよう裏返して倒す
function tateParts(s) {
  return s.match(/[\x21-\x7e]{3,}|[\s\S]/gu)?.map(t => ({ t, rot: /^[ー〜～~]$/.test(t) ? 'flip' : t.length > 2 || /^[ー―−\-~〜～…‥（）()「」『』【】[\]=＝:：]$/.test(t) })) ?? [];
}
const tateLen = (s, size) => tateParts(s).reduce((a, p) => a + (p.t.length > 2 ? measure(p.t, size) + 3 : size * 1.06), 0);
function tate(out, s, x, yMid, size, max, o) {
  while (size > 8 && tateLen(s, size) > max) size -= 0.5;
  if (tateLen(s, size) > max) {
    const cs = [...s];
    while (cs.length > 1 && tateLen(`${cs.join('')}…`, size) > max) cs.pop();
    s = `${cs.join('')}…`;
  }
  let y = yMid - tateLen(s, size) / 2;
  for (const p of tateParts(s)) {
    const h = p.t.length > 2 ? measure(p.t, size) + 3 : size * 1.06;
    if (p.t.trim()) out.push({ k: 'text', x, y: y + h / 2, s: p.t, size, rot: p.rot, anchor: 'middle', ...o });
    y += h;
  }
}

export function scene(st, tree, { arrange = false, sel = null, titleLeft = false } = {}) {
  family = FONTS[st.font];
  const under = [], ink = [], red = [], top = [], hits = [];
  const tall = st.layout === 'tall';
  const both = st.layout === 'both' && tree.root.type === 'match';
  const memos = Object.values(st.results).some(r => r.memo);
  const PITCH = tall ? (memos ? 62 : 40) : (memos ? 48 : 37);
  const CW = tall ? (memos ? 74 : 62) : (memos ? 98 : 78);
  const BOX = 28, M = 34, FS = 15;
  const label = id => teamLabel(st, id);
  const manyIslands = st.islands.length > 1;
  const BAND = manyIslands ? 32 : 0;

  const lens = st.teams.map(t => (tall ? tateLen(label(t.id), FS) : measure(label(t.id), FS)) + (t.seed ? 50 : 20));
  const NAME = Math.min(tall ? 200 : 210, Math.max(tall ? 74 : 92, ...lens));

  /* 枠を並べる */
  const slots = [];
  let g = 0;
  st.islands.forEach((is, i) => is.slots.forEach((team, k) => {
    if (team != null || arrange) slots.push({ i, k, g, team });
    g++;
  }));
  const run = list => {
    let b = 0, prev = null;
    for (const s of list) {
      if (prev) b += PITCH + (prev.i !== s.i ? 30 : (prev.k >> 1) !== (s.k >> 1) ? 7 : 0);
      s.b = b; prev = s;
    }
    return b;
  };
  const halves = both ? [slots.filter(s => s.g < tree.root.split), slots.filter(s => s.g >= tree.root.split)] : [slots];
  const spans = halves.map(run);
  const bOf = new Map(slots.map(s => [s.g, s.b]));
  const mid = n => (n.type === 'leaf' ? bOf.get(n.g) : (mid(n.a) + mid(n.b)) / 2);

  /* 位置決め */
  let title = 0;
  if (st.title) title += 44;
  if (st.sub) title += 24;
  if (title) title += 22;
  const dirs = [];
  let W, H, cx = 0, fy = 0;
  const cols = tree.cols;
  const headH = 26;
  if (tall) {
    const left = M + 58;
    W = Math.max(left + spans[0] + PITCH + M, 460);
    const x0 = left + PITCH / 2 + Math.max(0, (W - left - M - PITCH - spans[0]) / 2);
    const y0 = M + title + 92 + cols * CW;
    H = y0 + NAME + BAND + M;
    dirs.push({ s: 1, at: (d, b) => [x0 + b, y0 - d] });
  } else if (!both) {
    const x0 = M + BAND + NAME, y0 = M + title + headH + PITCH / 2;
    W = x0 + cols * CW + 34 + Math.max(NAME, 120) + 12 + M;
    H = Math.max(y0 + spans[0] + PITCH / 2, M + title + 120) + M;
    dirs.push({ s: 1, at: (d, b) => [x0 + d, y0 + b] });
  } else {
    const mids = [mid(tree.root.a), mid(tree.root.b)];
    const y = Math.max(...mids, 104 - headH - PITCH / 2);
    const y0 = M + title + headH + PITCH / 2;
    const reach = (cols - 1) * CW, half = Math.max(NAME, 130) / 2 + 26;
    const xL = M + BAND + NAME;
    cx = xL + reach + half;
    const xR = cx + half + reach;
    W = xR + NAME + BAND + M;
    fy = y0 + y;
    H = Math.max(...spans.map((sp, i) => y0 + y - mids[i] + sp + PITCH / 2), fy + 64) + M;
    dirs.push({ s: 1, at: (d, b) => [xL + d, y0 + b + y - mids[0]] });
    dirs.push({ s: -1, at: (d, b) => [xR - d, y0 + b + y - mids[1]] });
  }
  const dirOf = n => {
    if (!both) return dirs[0];
    while (n.type === 'match') n = n.a;
    return n.g < tree.root.split ? dirs[0] : dirs[1];
  };

  /* 島 */
  if (manyIslands) st.islands.forEach((is, i) => {
    const mine = slots.filter(s => s.i === i);
    const D = both && mine[0].g >= tree.root.split ? dirs[1] : dirs[0];
    const b1 = mine[0].b - PITCH / 2 + 1, b2 = mine.at(-1).b + PITCH / 2 - 1;
    const ms = tree.main.filter(m => m.id.startsWith(`${is.id}.`));
    const reach = ms.length ? Math.max(...ms.map(m => m.col)) * CW + 12 : 8;
    const color = TAPE[i % TAPE.length];
    const [xa, ya] = D.at(reach, b1), [xb, yb] = D.at(-NAME - BAND, b2);
    under.push({ k: 'rect', ...box(xa, ya, xb, yb), r: 0, fill: color, alpha: 0.075 });
    const [xc, yc] = D.at(-NAME - BAND, b1), [xd, yd] = D.at(-NAME - 8, b2);
    const band = box(xc, yc, xd, yd);
    under.push({ k: 'rect', ...band, r: 0, fill: color });
    const o = { color: '#fff', weight: 700 };
    if (tall) {
      const [s, size] = fit(is.name, 13, band.w - 6, 8);
      top.push({ k: 'text', x: band.x + band.w / 2, y: band.y + band.h / 2, s, size, anchor: 'middle', ...o });
    } else tate(top, is.name, band.x + band.w / 2, band.y + band.h / 2, 14, band.h - 6, o);
  });

  /* チーム名の箱 */
  const nameBox = (D, b, len, text, o = {}) => {
    const [x1, y1] = D.at(0, b), [x2, y2] = D.at(-len, b);
    const r = tall && !o.flat
      ? { x: x1 - BOX / 2, y: Math.min(y1, y2), w: BOX, h: len }
      : { x: Math.min(x1, x2), y: y1 - BOX / 2, w: len, h: BOX };
    top.push({ k: 'rect', ...r, r: 0, fill: o.fill ?? '#fff', stroke: o.stroke ?? INK, sw: o.sw ?? 1, dash: o.dash });
    const tagW = o.tag ? 27 : 0;
    if (tall && !o.flat) {
      tate(top, text, r.x + BOX / 2, r.y + (r.h - tagW) / 2, o.size ?? FS, r.h - tagW - 10, { color: o.color ?? INK, weight: o.weight ?? 500 });
      if (o.tag) tag(r.x + BOX / 2, r.y + r.h - 14, o.tag);
    } else {
      const dx = o.tag ? D.s * 13 : 0;
      const [s, size] = fit(text, o.size ?? FS, r.w - tagW - 12);
      top.push({ k: 'text', x: r.x + r.w / 2 + dx, y: r.y + BOX / 2, s, size, color: o.color ?? INK, weight: o.weight ?? 500, anchor: 'middle' });
      if (o.tag) tag(D.s > 0 ? r.x + 16 : r.x + r.w - 16, r.y + BOX / 2, o.tag);
    }
    return r;
  };
  const tag = (x, y, s) => {
    top.push({ k: 'rect', x: x - 11, y: y - 8, w: 22, h: 16, r: 0, fill: INK });
    top.push({ k: 'text', x, y, s, size: s.length > 2 ? 9.5 : 11, color: '#fff', anchor: 'middle', weight: 700 });
  };
  for (const s of slots) {
    const D = both && s.g >= tree.root.split ? dirs[1] : dirs[0];
    const on = sel && sel.i === s.i && sel.k === s.k;
    const t = s.team != null ? teamById(st, s.team) : null;
    const o = on ? { fill: '#e2edfc', stroke: PICK, sw: 3 } : {};
    let r;
    if (t) r = nameBox(D, s.b, NAME, label(t.id), { ...o, tag: t.seed ? `S${t.seed}` : arrange && t.lock ? '固定' : null });
    else r = nameBox(D, s.b, NAME, '空き', { stroke: FAINT, dash: '4 4', color: MUTE, weight: 400, size: 12, fill: '#ffffffaa', ...o });
    if (arrange) hits.push({ kind: 'slot', i: s.i, k: s.k, ...r, label: t ? `${label(t.id)}を選ぶ` : '空き枠' });
  }

  /* 試合の線 */
  const played = m => st.results[m.id];
  const drawMatch = (m, D, posB, dOf, leafText) => {
    const dm = m.col * CW, bm = posB(m);
    const kids = [m.a, m.b];
    kids.forEach((n, j) => {
      const bn = posB(n), who = j ? m.pb : m.pa;
      const win = m.winner != null && who === m.winner;
      (win ? red : ink).push({ k: 'line', pts: [D.at(dOf(n), bn), D.at(dm, bn), D.at(dm, bm)], color: win ? RED : INK, w: win ? WIN : LINE });
      const sc = played(m)?.s[j];
      if (sc) {
        const [x, y] = D.at(dm, bn);
        const o = { k: 'text', s: sc, size: 14, weight: 700, color: win ? RED : INK };
        if (D.tall) top.push({ ...o, x: x + (j ? 7 : -7), y: y + 12, anchor: j ? 'start' : 'end' });
        else top.push({ ...o, x: x - D.s * 7, y: y + (j ? 11 : -10), anchor: D.s > 0 ? 'end' : 'start' });
      }
    });
    const b1 = posB(m.a), b2 = posB(m.b);
    const memo = played(m)?.memo;
    const [xm, ym] = D.at(dm, bm);
    const c = D.tall ? [xm, ym + 17] : [xm - D.s * 17, ym - (memo ? 7 : 0)];
    number(c, m);
    if (memo) {
      const room = D.tall ? Math.abs(b2 - b1) - 10 : CW - 12;
      const [s, size] = fit(memo, 11, room, 8);
      top.push(D.tall
        ? { k: 'text', x: c[0], y: c[1] + 18, s, size, color: MUTE, anchor: 'middle' }
        : { k: 'text', x: xm - D.s * 7, y: c[1] + 17, s, size, color: MUTE, anchor: D.s > 0 ? 'end' : 'start' });
    }
    const [p, q] = [D.at(dm - CW + 8, b1), D.at(dm + 12, b2)];
    hit(m, box(p[0], p[1], q[0], q[1]));
  };
  const number = ([x, y], m) => {
    top.push({ k: 'circle', x, y, r: 9.5, fill: PAPER, stroke: FAINT });
    top.push({ k: 'text', x, y, s: String(m.no), size: m.no > 99 ? 8.5 : 11, color: MUTE, anchor: 'middle' });
  };
  const hit = (m, r) => {
    if (arrange) return;
    const n = id => (id == null ? '未定' : label(id));
    hits.push({ kind: 'match', id: m.id, ...r, label: `第${m.no}試合 ${n(m.pa)} 対 ${n(m.pb)}` });
  };
  dirs.forEach(D => { D.tall = tall; });
  const dOf = n => (n.type === 'match' ? n.col * CW : 0);
  for (const m of tree.main) if (!(both && m === tree.root)) drawMatch(m, dirOf(m), mid, dOf);

  /* 優勝 */
  const root = tree.root;
  const champ = root.type === 'match' ? root.winner : root.team;
  const cName = champ != null ? label(champ) : '';
  const champBox = (x, y, w) => { // x は左端、y は中央
    top.push({ k: 'rect', x, y: y - 21, w, h: 42, r: 0, fill: '#fff', stroke: champ != null ? RED : FAINT, sw: champ != null ? 2 : 1, dash: champ != null ? null : '4 4' });
    const [s, size] = champ != null ? fit(cName, 19, w - 16, 10) : ['優勝', 13];
    top.push({ k: 'text', x: x + w / 2, y, s, size, color: champ != null ? INK : MUTE, weight: champ != null ? 700 : 400, anchor: 'middle' });
    if (champ != null) top.push({ k: 'text', x: x + w / 2, y: y - 32, s: '優勝', size: 13, weight: 700, color: RED, anchor: 'middle' });
  };
  const cw = Math.max(NAME, 120) + 12;
  const stubInk = champ != null ? { color: RED, w: WIN } : { color: INK, w: LINE };
  if (both) {
    const kids = [root.a, root.b];
    kids.forEach((n, j) => {
      const D = dirs[j], who = j ? root.pb : root.pa;
      const win = root.winner != null && who === root.winner;
      const from = D.at(dOf(n), mid(n));
      (win ? red : ink).push({ k: 'line', pts: [from, [cx, fy], [cx, fy - 32]], color: win ? RED : INK, w: win ? WIN : LINE });
      const sc = played(root)?.s[j];
      if (sc) top.push({ k: 'text', x: cx - D.s * 12, y: fy - 13, s: sc, size: 17, weight: 700, color: win ? RED : INK, anchor: D.s > 0 ? 'end' : 'start' });
    });
    champBox(cx - cw / 2, fy - 53, cw);
    number([cx, fy + 17], root);
    const memo = played(root)?.memo;
    if (memo) { const [s, size] = fit(memo, 11, cw, 8); top.push({ k: 'text', x: cx, y: fy + 35, s, size, color: MUTE, anchor: 'middle' }); }
    top.push({ k: 'text', x: cx, y: fy + (memo ? 51 : 36), s: '決勝', size: 12, color: MUTE, anchor: 'middle' });
    hit(root, { x: cx - cw / 2, y: fy - 76, w: cw, h: 122 });
  } else {
    const D = dirs[0], d = cols * CW, b = mid(root);
    red.push({ k: 'line', pts: [D.at(d, b), D.at(d + 32, b)], ...stubInk });
    const [x, y] = D.at(d + 32, b);
    if (tall) champBox(Math.min(Math.max(x - cw / 2, 8), W - cw - 8), y - 21, cw);
    else champBox(x, y, cw);
  }

  /* 回戦の名前 */
  for (let c = 1; c <= cols - (both ? 1 : 0); c++) {
    for (const D of dirs) {
      if (!tree.main.some(m => m.col === c && dirOf(m) === D)) continue;
      const [x, y] = D.at(c * CW - (tall ? 0 : CW / 2), 0);
      top.push(tall
        ? { k: 'text', x: M, y: y + 14, s: tree.roundName(c), size: 12, color: MUTE, anchor: 'start' }
        : { k: 'text', x, y: M + title + 6, s: tree.roundName(c), size: 12, color: MUTE, anchor: 'middle' });
    }
  }

  /* 順位決定戦 */
  if (tree.extras.length) {
    const text = n => (n.match.loser != null ? label(n.match.loser) : `第${n.match.no}試合の敗者`);
    const LEN = Math.max(118, Math.min(200, ...[Math.max(...tree.extras.flatMap(e => e.leaves.map(n => measure(text(n), n.match.loser != null ? FS : 12))))].map(v => v + 22)));
    const OUT = Math.max(NAME, 110) + 34;
    const P = memos ? 48 : 37;
    const list = tree.extras.map(e => ({ e, w: LEN + e.cols * CW + 24 + OUT, h: 34 + e.leaves.length * P + (e.leaves.length > 2 ? 7 : 0) }));
    W = Math.max(W, M * 2 + Math.max(...list.map(l => l.w)));
    const rows = [[]];
    let used = 0;
    for (const l of list) {
      if (used && used + l.w > W - M * 2) { rows.push([]); used = 0; }
      rows.at(-1).push(l); used += l.w + 44;
    }
    let y = H - 4;
    for (const row of rows) {
      const total = row.reduce((a, l) => a + l.w, 0) + 44 * (row.length - 1);
      let x = both || tall ? (W - total) / 2 : M;
      for (const { e, w } of row) {
        top.push({ k: 'text', x, y: y + 8, s: e.title, size: 14, weight: 700, color: INK, anchor: 'start' });
        const x0 = x + LEN, y0 = y + 26 + P / 2;
        const D = { s: 1, tall: false, at: (d, b) => [x0 + d, y0 + b] };
        const bs = new Map(e.leaves.map((n, i) => [n, i * P + (i > 1 ? 7 : 0)]));
        const pos = n => (n.type === 'match' ? (pos(n.a) + pos(n.b)) / 2 : bs.get(n));
        for (const n of e.leaves) {
          const known = n.match.loser != null;
          nameBox(D, bs.get(n), LEN, text(n), { flat: true, ...(known ? {} : { color: MUTE, weight: 400, size: 12, stroke: FAINT }) });
        }
        for (const m of e.matches) drawMatch(m, D, pos, dOf);
        const w1 = e.root.winner, by = pos(e.root), d = e.cols * CW;
        red.push({ k: 'line', pts: [D.at(d, by), D.at(d + 22, by)], ...(w1 != null ? { color: RED, w: WIN } : { color: INK, w: LINE }) });
        const [ox, oy] = D.at(d + 30, by);
        top.push({ k: 'text', x: ox, y: oy, s: e.out, size: 13, weight: 700, color: w1 != null ? RED : MUTE, anchor: 'start' });
        if (w1 != null) { const [s, size] = fit(label(w1), 16, OUT - 40); top.push({ k: 'text', x: ox + 34, y: oy, s, size, weight: 700, color: INK, anchor: 'start' }); }
        x += w + 44;
      }
      y += Math.max(...row.map(l => l.h)) + 22;
    }
    H = y + M - 22;
  }

  /* 題名 */
  const center = (both || tall) && !titleLeft;
  const tx = center ? W / 2 : M, anchor = center ? 'middle' : 'start';
  let ty = M + 14;
  if (st.title) { const [s, size] = fit(st.title, 26, W - M * 2, 14); top.push({ k: 'text', x: tx, y: ty, s, size, weight: 700, color: INK, anchor }); ty += 36; }
  if (st.sub) { const [s, size] = fit(st.sub, 13, W - M * 2, 9); top.push({ k: 'text', x: tx, y: st.title ? ty - 2 : ty - 4, s, size, color: MUTE, anchor }); }
  W = Math.ceil(W); H = Math.ceil(H);
  const paper = [{ k: 'rect', x: 0, y: 0, w: W, h: H, fill: PAPER }];
  if (title) { // 題名の下の二重線
    const y = M + title - 18;
    paper.push({ k: 'line', pts: [[M, y], [W - M, y]], color: INK, w: 2 }, { k: 'line', pts: [[M, y + 4], [W - M, y + 4]], color: INK, w: 0.7 });
  }
  // 広い当たり判定を先に置き、重なったら内側の試合を優先する
  hits.sort((a, b) => b.w * b.h - a.w * a.h);
  return { W, H, family, prims: [...paper, ...under, ...ink, ...red, ...top], hits };
}

function box(x1, y1, x2, y2) {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

/* ---------- SVG ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n1 = v => Math.round(v * 10) / 10;
export function toSVG(sc, scale) {
  const out = sc.prims.map(p => {
    if (p.k === 'line') return `<polyline points="${p.pts.map(q => q.map(n1).join()).join(' ')}" fill="none" stroke="${p.color}" stroke-width="${p.w}" stroke-linejoin="miter" stroke-linecap="square"/>`;
    if (p.k === 'rect') return `<rect x="${n1(p.x)}" y="${n1(p.y)}" width="${n1(p.w)}" height="${n1(p.h)}" rx="${p.r ?? 0}" fill="${p.fill}"${p.alpha ? ` fill-opacity="${p.alpha}"` : ''}${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.sw ?? 1}"` : ''}${p.dash ? ` stroke-dasharray="${p.dash}"` : ''}/>`;
    if (p.k === 'circle') return `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${p.r}" fill="${p.fill}" stroke="${p.stroke}"/>`;
    const x = n1(p.x), y = n1(p.y);
    return `<text x="${x}" y="${n1(p.rot ? p.y : p.y + p.size * 0.36)}"${p.rot ? ` dy="${n1(p.size * 0.36)}" transform="${p.rot === 'flip' ? `matrix(0 1 1 0 ${n1(x - y)} ${n1(y - x)})` : `rotate(90 ${x} ${y})`}"` : ''} font-size="${p.size}" fill="${p.color}" text-anchor="${p.anchor}"${p.weight ? ` font-weight="${p.weight}"` : ''}>${esc(p.s)}</text>`;
  }).join('');
  const hits = sc.hits.map(h => `<rect class="hit hit-${h.kind}" x="${n1(h.x)}" y="${n1(h.y)}" width="${n1(h.w)}" height="${n1(h.h)}" rx="4" tabindex="0" role="button" aria-label="${esc(h.label)}" ${h.kind === 'slot' ? `data-i="${h.i}" data-k="${h.k}"` : `data-m="${esc(h.id)}"`}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sc.W} ${sc.H}" width="${n1(sc.W * scale)}" height="${n1(sc.H * scale)}" font-family="${esc(sc.family)}">${out}${hits}</svg>`;
}

/* ---------- 画像 ---------- */
export async function toPNG(sc) {
  const all = sc.prims.filter(p => p.k === 'text').map(p => p.s).join('');
  try { await Promise.all([400, 500, 700].map(w => document.fonts.load(`${w} 20px ${sc.family}`, all))); } catch { /* 手元の書体で描く */ }
  const k = Math.min(2, Math.sqrt(16e6 / (sc.W * sc.H)), 16000 / Math.max(sc.W, sc.H));
  const cv = document.createElement('canvas');
  cv.width = Math.round(sc.W * k); cv.height = Math.round(sc.H * k);
  const c = cv.getContext('2d');
  c.scale(k, k); c.lineJoin = 'miter'; c.lineCap = 'square'; c.textBaseline = 'alphabetic';
  for (const p of sc.prims) {
    c.globalAlpha = p.alpha ?? 1;
    c.setLineDash(p.dash ? p.dash.split(' ').map(Number) : []);
    if (p.k === 'line') {
      c.beginPath(); p.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.strokeStyle = p.color; c.lineWidth = p.w; c.stroke();
    } else if (p.k === 'text') {
      c.font = `${p.weight ?? 400} ${p.size}px ${sc.family}`; c.fillStyle = p.color;
      c.textAlign = { start: 'left', middle: 'center', end: 'right' }[p.anchor];
      c.save(); c.translate(p.x, p.y); if (p.rot === 'flip') c.transform(0, 1, 1, 0, 0, 0); else if (p.rot) c.rotate(Math.PI / 2);
      c.fillText(p.s, 0, p.size * 0.36); c.restore();
    } else {
      c.beginPath();
      if (p.k === 'circle') c.arc(p.x, p.y, p.r, 0, 7); else c.roundRect(p.x, p.y, p.w, p.h, p.r ?? 0);
      c.fillStyle = p.fill; c.fill();
      if (p.stroke) { c.strokeStyle = p.stroke; c.lineWidth = p.sw ?? 1; c.stroke(); }
    }
  }
  return new Promise((ok, ng) => cv.toBlob(b => (b ? ok(b) : ng(new Error('画像を作れませんでした'))), 'image/png'));
}
