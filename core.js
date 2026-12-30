// 組み合わせの計算だけを受け持つ。画面には触らないので Node でもそのまま試せる。
//
// 考え方: 島(island)は 2のべき乗の数の「枠」を持ち、空の枠の相手は1回戦が休みになる。
// 島の優勝チームどうしが、決勝側のトーナメントで当たる。

export const MAX_TEAMS = 128;
export const MAX_ISLANDS = 16;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const nextPow2 = n => { let s = 1; while (s < n) s *= 2; return s; };

// 強い順の番号を、上から並べたときの位置。8枠なら [1,8,5,4,3,6,7,2]（1が一番上、2が一番下）
export function seedOrder(size) {
  let a = [1];
  while (a.length < size) {
    const m = a.length * 2 + 1;
    a = a.flatMap((r, i) => (i % 2 ? [m - r, r] : [r, m - r]));
  }
  return a;
}

// n チームぶんの枠の形。0 は空き枠、1..s はシード、それより大きい数はふつうのチーム。
// force: シードの数が休みの数より多くても、シード全員の1回戦を休みにする。
export function shape(n, s = 0, force = false) {
  if (n <= 1) return [n];
  const size = nextPow2(n);
  const others = n - s;
  if (!force || s <= size - n || others < 2) {
    return seedOrder(size).map(r => (r <= n ? r : 0));
  }
  const single = others % 2;
  const units = s + Math.ceil(others / 2);
  let next = s + single;
  return seedOrder(nextPow2(units)).flatMap((u, i) => {
    if (u > units) return [0, 0];
    if (u <= s + single) return i % 2 ? [0, u] : [u, 0];
    return [++next, ++next];
  });
}

/* ---------- 状態 ---------- */

export function newState(n = 8) {
  const st = {
    title: '', sub: '', teams: [], islands: [{ id: 1, name: 'A島', slots: [null] }],
    results: {}, third: true, fifth: false, force: false, custom: false,
    layout: 'both', font: 'gothic', nextId: 1,
  };
  for (let i = 0; i < n; i++) st.teams.push({ id: st.nextId++, name: '', seed: 0, lock: false });
  resetOrder(st);
  return st;
}

export const teamById = (st, id) => st.teams.find(t => t.id === id);
export function teamLabel(st, id) {
  const i = st.teams.findIndex(t => t.id === id);
  return i < 0 ? '' : st.teams[i].name.trim() || `チーム${i + 1}`;
}
export const islandTeams = is => is.slots.filter(t => t != null);
const currentOrder = st => st.islands.flatMap(islandTeams);
export const seededTeams = st => st.teams.filter(t => t.seed).sort((a, b) => a.seed - b.seed);

function freeIslandName(st) {
  const used = new Set(st.islands.map(i => i.name));
  for (const l of LETTERS) if (!used.has(`${l}島`)) return `${l}島`;
  return '島';
}
const freeIslandId = st => Math.max(0, ...st.islands.map(i => i.id)) + 1;

function fillIsland(st, order, flip) {
  const seeds = order.map(id => teamById(st, id)).filter(t => t.seed)
    .sort((a, b) => a.seed - b.seed).map(t => t.id);
  const rest = order.filter(id => !seeds.includes(id));
  const sh = shape(order.length, seeds.length, st.force);
  if (flip) sh.reverse();
  return sh.map(r => (r === 0 ? null : r <= seeds.length ? seeds[r - 1] : rest.shift()));
}
const flipped = (st, i) => st.islands.length > 1 && i >= st.islands.length / 2;
function refill(st, i, order = islandTeams(st.islands[i])) {
  st.islands[i].slots = fillIsland(st, order, flipped(st, i));
}

// 全部を標準の形で組み直す。並び順と島ごとのチーム数は保ち、シードは離れた島へ配る。
export function rebuild(st, order = currentOrder(st), counts = st.islands.map(i => islandTeams(i).length)) {
  const k = st.islands.length;
  const ranks = shape(k).filter(r => r);
  const priority = ranks.map((r, i) => [r, i]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const lists = counts.map(() => []);
  let queue = [], back = false;
  for (const t of seededTeams(st)) {
    for (;;) {
      if (!queue.length) queue = (back = !back) ? [...priority] : [...priority].reverse();
      const i = queue.shift();
      if (lists[i].length < counts[i]) { lists[i].push(t.id); break; }
    }
  }
  const rest = order.filter(id => !teamById(st, id).seed);
  lists.forEach((l, i) => { while (l.length < counts[i]) l.push(rest.shift()); });
  lists.forEach((l, i) => refill(st, i, l));
  st.custom = false;
}

const evenCounts = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));

// 入力した順に戻す
export function resetOrder(st) {
  const n = st.teams.length;
  let counts = st.islands.map(i => islandTeams(i).length);
  if (counts.reduce((a, b) => a + b, 0) !== n) counts = evenCounts(n, st.islands.length);
  rebuild(st, st.teams.map(t => t.id), counts);
}

/* ---------- チーム ---------- */

export function addTeam(st, name = '') {
  if (st.teams.length >= MAX_TEAMS) return null;
  const t = { id: st.nextId++, name, seed: 0, lock: false };
  st.teams.push(t);
  let i = 0;
  st.islands.forEach((is, j) => { if (islandTeams(is).length < islandTeams(st.islands[i]).length) i = j; });
  const is = st.islands[i];
  if (st.custom) {
    const e = is.slots.indexOf(null);
    if (e >= 0) is.slots[e] = t.id; else refill(st, i, [...islandTeams(is), t.id]);
  } else {
    const counts = st.islands.map(x => islandTeams(x).length);
    counts[i]++;
    const order = st.islands.flatMap((x, j) => (j === i ? [...islandTeams(x), t.id] : islandTeams(x)));
    rebuild(st, order, counts);
  }
  return t;
}

export function removeTeam(st, id) {
  if (st.teams.length <= 2) return false;
  setSeed(st, id, false, true);
  st.teams = st.teams.filter(t => t.id !== id);
  for (const is of st.islands) is.slots = is.slots.map(t => (t === id ? null : t));
  st.islands = st.islands.filter(is => islandTeams(is).length);
  if (!st.custom) rebuild(st);
  return true;
}

export function setTeamCount(st, n) {
  n = Math.max(2, Math.min(MAX_TEAMS, Math.round(n) || 2));
  while (st.teams.length < n) addTeam(st);
  while (st.teams.length > n) removeTeam(st, st.teams[st.teams.length - 1].id);
}

// 名前をまとめて入れかえる。チーム数も合わせる。
export function setNames(st, names) {
  names = names.map(s => s.trim()).filter(Boolean).slice(0, MAX_TEAMS);
  if (names.length < 2) return false;
  setTeamCount(st, names.length);
  st.teams.forEach((t, i) => { t.name = names[i]; });
  return true;
}

export function setSeed(st, id, on, quiet = false) {
  const t = teamById(st, id);
  if (!t || !!t.seed === on) return;
  t.seed = on ? 999 : 0;
  seededTeams(st).forEach((x, i) => { x.seed = i + 1; });
  if (!quiet && !st.custom) rebuild(st);
}

/* ---------- 島 ---------- */

export function setIslandCount(st, k) {
  k = Math.max(1, Math.min(MAX_ISLANDS, st.teams.length, k));
  const order = currentOrder(st);
  while (st.islands.length > k) st.islands.pop();
  while (st.islands.length < k) st.islands.push({ id: freeIslandId(st), name: freeIslandName(st), slots: [] });
  rebuild(st, order, evenCounts(order.length, k));
}

// 島 i のチーム数を増減する。ほかの島と1チームをやりとりする。
export function changeIslandSize(st, i, d) {
  const size = j => islandTeams(st.islands[j]).length;
  const others = st.islands.map((_, j) => j).filter(j => j !== i);
  if (d > 0) {
    const from = others.filter(j => size(j) > 1).sort((a, b) => size(b) - size(a))[0];
    if (from == null) return false;
    moveOne(st, from, i);
  } else {
    if (size(i) <= 1 || !others.length) return false;
    moveOne(st, i, others.sort((a, b) => size(a) - size(b))[0]);
  }
  return true;
}
function moveOne(st, from, to) {
  const a = islandTeams(st.islands[from]);
  const b = islandTeams(st.islands[to]);
  const free = a.filter(id => !teamById(st, id).seed && !teamById(st, id).lock);
  const pool = free.length ? free : a;
  const id = to > from ? pool[pool.length - 1] : pool[0];
  a.splice(a.indexOf(id), 1);
  if (to > from) b.unshift(id); else b.push(id);
  refill(st, from, a); refill(st, to, b);
}

// 選んだチームから下を、新しい島に分ける
export function canSplit(st, id) {
  const is = st.islands.find(x => x.slots.includes(id));
  return st.islands.length < MAX_ISLANDS && !!is && islandTeams(is).indexOf(id) > 0;
}
export function splitIsland(st, id) {
  if (!canSplit(st, id)) return false;
  const i = st.islands.findIndex(x => x.slots.includes(id));
  const order = islandTeams(st.islands[i]);
  const at = order.indexOf(id);
  st.islands.splice(i + 1, 0, { id: freeIslandId(st), name: freeIslandName(st), slots: [] });
  refill(st, i, order.slice(0, at));
  refill(st, i + 1, order.slice(at));
  st.custom = true;
  return true;
}
export function mergeIsland(st, i) {
  if (st.islands.length < 2) return false;
  const to = i > 0 ? i - 1 : 1;
  const a = islandTeams(st.islands[i]), b = islandTeams(st.islands[to]);
  const order = i > 0 ? [...b, ...a] : [...a, ...b];
  st.islands.splice(i, 1);
  refill(st, i > 0 ? to : 0, order);
  return true;
}
export function moveIsland(st, i, d) {
  const j = i + d;
  if (j < 0 || j >= st.islands.length) return false;
  [st.islands[i], st.islands[j]] = [st.islands[j], st.islands[i]];
  return true;
}

/* ---------- 枠 ---------- */

export function swapSlots(st, a, b) {
  const A = st.islands[a.i].slots, B = st.islands[b.i].slots;
  if (B[b.k] == null && a.i !== b.i && islandTeams(st.islands[a.i]).length === 1) return false;
  [A[a.k], B[b.k]] = [B[b.k], A[a.k]];
  st.custom = true;
  return true;
}
// 空き枠を増やす: 全員のとなりに空きを1つずつ作る。試合の形は変わらない。
export function growIsland(st, i) {
  const is = st.islands[i];
  if (is.slots.length >= MAX_TEAMS * 2) return false;
  is.slots = is.slots.flatMap(t => [t, null]);
  st.custom = true;
  return true;
}

function randInt(n) {
  const lim = Math.floor(0x100000000 / n) * n;
  const b = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(b); while (b[0] >= lim);
  return b[0] % n;
}
// 形はそのままで、シードと固定したチーム以外を入れかえる
export function shuffle(st) {
  const spots = [];
  st.islands.forEach((is, i) => is.slots.forEach((id, k) => {
    if (id == null) return;
    const t = teamById(st, id);
    if (!t.seed && !t.lock) spots.push([i, k, id]);
  }));
  const ids = spots.map(s => s[2]);
  for (let j = ids.length - 1; j > 0; j--) {
    const r = randInt(j + 1);
    [ids[j], ids[r]] = [ids[r], ids[j]];
  }
  spots.forEach(([i, k], j) => { st.islands[i].slots[k] = ids[j]; });
}

/* ---------- 試合の木 ---------- */

// 片方が空なら試合にせず、もう片方がそのまま上がる
function join(a, b, id, split, out) {
  if (!a || !b) return a || b;
  const m = { type: 'match', id, a, b, split };
  out.push(m);
  return m;
}

function setCols(root) {
  const depth = n => (n.type === 'match' ? 1 + Math.max(depth(n.a), depth(n.b)) : 0);
  const cols = depth(root);
  const put = (n, c) => { if (n.type === 'match') { n.col = c; put(n.a, c - 1); put(n.b, c - 1); } };
  put(root, cols);
  return cols;
}

export function buildTree(st) {
  const main = [];
  const fin = shape(st.islands.length);
  const KF = Math.log2(fin.length);
  let g = 0;
  const roots = st.islands.map((is, i) => {
    const start = g;
    let row = is.slots.map((team, k) => (team == null ? null : { type: 'leaf', team, i, k, g: start + k }));
    g += is.slots.length;
    let span = 1, depth = Math.log2(row.length);
    while (row.length > 1) {
      depth--;
      const nx = [];
      for (let j = 0; j < row.length; j += 2) {
        nx.push(join(row[j], row[j + 1], `${is.id}.${depth}.${j / 2}`, start + (j + 1) * span, main));
      }
      row = nx; span *= 2;
    }
    return { root: row[0], start };
  });
  let q = 0;
  let row = fin.map(r => (r ? roots[q++] : null));
  let depth = KF;
  while (row.length > 1) {
    depth--;
    const nx = [];
    for (let j = 0; j < row.length; j += 2) {
      const [a, b] = [row[j], row[j + 1]];
      nx.push(a && b
        ? { root: join(a.root, b.root, `f.${depth}.${j / 2}`, b.start, main), start: a.start }
        : a || b);
    }
    row = nx;
  }
  const root = row[0].root;

  // 何回戦かは「決勝まであと何試合か」で決める
  const cols = setCols(root);
  const roundName = c => (['決勝', '準決勝', '準々決勝'][cols - c] ?? `${c}回戦`);

  // 順位決定戦
  const extras = [];
  const loser = m => ({ type: 'loser', match: m });
  const kids = m => [m.a, m.b].filter(x => x.type === 'match');
  const semis = root.type === 'match' ? kids(root) : [];
  const quarters = semis.flatMap(kids);
  const mini = (key, title, out, leaves) => {
    const ms = [];
    let j = 0;
    let r = shape(leaves.length).map(x => (x ? leaves[j++] : null));
    let d = Math.log2(r.length);
    while (r.length > 1) {
      d--;
      const nx = [];
      for (let i = 0; i < r.length; i += 2) nx.push(join(r[i], r[i + 1], `${key}.${d}.${i / 2}`, 0, ms));
      r = nx;
    }
    const b = { key, title, out, leaves, root: r[0], matches: ms, cols: setCols(r[0]) };
    extras.push(b);
    return b;
  };
  const canThird = semis.length === 2, canFifth = quarters.length >= 2;
  if (st.third && canThird) mini('t', '3位決定戦', '3位', semis.map(loser));
  if (st.fifth && canFifth) {
    const n = quarters.length;
    const p = mini('p', n === 2 ? '5位決定戦' : `5〜${4 + n}位決定戦`, '5位', quarters.map(loser));
    const ps = kids(p.root);
    if (ps.length === 2) mini('s', '7位決定戦', '7位', ps.map(loser));
  }

  // 試合番号: 決勝を最後、3位決定戦をその前にする
  const by = (a, b) => a.col - b.col || a.split - b.split;
  const pick = k => extras.filter(e => e.key === k).flatMap(e => e.matches);
  const order = [...main.filter(m => m !== root).sort(by), ...pick('p'), ...pick('s'), ...pick('t')];
  if (root.type === 'match') order.push(root);
  order.forEach((m, i) => { m.no = i + 1; });
  const round = new Map(main.map(m => [m, roundName(m.col)]));
  for (const e of extras) for (const m of e.matches) round.set(m, e.matches.length > 1 && m !== e.root ? '順位決定戦' : `${e.out}決定戦`);
  return { root, main, extras, order, cols, roundName, round, canThird, canFifth };
}

const entrant = n => (n.type === 'leaf' ? n.team : n.type === 'loser' ? n.match.loser : n.winner) ?? null;

// 各試合の対戦チームと勝ち負けを埋める。組み合わせが変わって合わなくなった結果は消す。
export function settle(st, tree = buildTree(st)) {
  const live = new Set();
  for (const m of tree.order) {
    live.add(m.id);
    m.pa = entrant(m.a); m.pb = entrant(m.b);
    const r = st.results[m.id];
    m.winner = m.loser = null;
    if (!r) continue;
    const known = m.pa != null && m.pb != null;
    const played = r.w != null || r.s.some(x => x !== '');
    if (played && (!known || r.p[0] !== m.pa || r.p[1] !== m.pb)) { r.w = null; r.s = ['', '']; }
    r.p = [m.pa, m.pb];
    if (r.w != null) { m.winner = r.w; m.loser = r.w === m.pa ? m.pb : m.pa; }
    if (r.w == null && !r.memo && r.s.every(x => x === '')) delete st.results[m.id];
  }
  for (const id of Object.keys(st.results)) if (!live.has(id)) delete st.results[id];
  return tree;
}

const asNum = s => (/^\d+(\.\d+)?$/.test(s) ? Number(s) : null);
// patch: {w: チームid|null, s: [左,右], memo}。点数が両方入ったら勝ちを自動で決める。
export function setResult(st, m, patch) {
  const r = st.results[m.id] ?? { w: null, s: ['', ''], memo: '', p: [m.pa, m.pb] };
  if (patch.memo != null) r.memo = patch.memo;
  if ('w' in patch) r.w = patch.w;
  if (patch.s) {
    r.s = patch.s.map(x => x.normalize('NFKC').trim());
    const [a, b] = r.s.map(asNum);
    if (a != null && b != null && a !== b) r.w = a > b ? m.pa : m.pb;
  }
  r.p = [m.pa, m.pb];
  st.results[m.id] = r;
}
export const hasResults = st => Object.values(st.results).some(r => r.w != null || r.s.some(x => x !== ''));

/* ---------- URL に入れる形 ---------- */

export function pack(st) {
  const idx = new Map(st.teams.map((t, i) => [t.id, i]));
  const res = {};
  for (const [id, r] of Object.entries(st.results)) {
    res[id] = [r.w == null ? 0 : r.w === r.p[0] ? 1 : 2, r.s[0], r.s[1], r.memo];
  }
  return {
    t: st.title, d: st.sub, n: st.teams.map(t => t.name),
    s: seededTeams(st).map(t => idx.get(t.id)),
    l: st.teams.filter(t => t.lock).map(t => idx.get(t.id)),
    b: st.islands.map(is => [is.id, is.name, is.slots.map(t => (t == null ? -1 : idx.get(t)))]),
    r: res,
    o: [+st.third, +st.fifth, +st.force, +st.custom, st.layout, st.font],
  };
}

const str = (x, n) => String(x ?? '').slice(0, n);
export function unpack(p) {
  const st = newState(2);
  if (!Array.isArray(p.n) || p.n.length < 2 || p.n.length > MAX_TEAMS) throw new Error('チームの数が正しくありません');
  st.title = str(p.t, 80); st.sub = str(p.d, 120);
  st.teams = p.n.map((name, i) => ({ id: i + 1, name: str(name, 40), seed: 0, lock: false }));
  st.nextId = st.teams.length + 1;
  (p.s ?? []).forEach((i, k) => { if (st.teams[i]) st.teams[i].seed = k + 1; });
  (p.l ?? []).forEach(i => { if (st.teams[i]) st.teams[i].lock = true; });
  const seen = new Set();
  st.islands = p.b.slice(0, MAX_ISLANDS).map(([id, name, slots]) => {
    if (!Number.isInteger(id) || nextPow2(slots.length) !== slots.length || slots.length > MAX_TEAMS * 2) throw new Error('島の形が正しくありません');
    return { id, name: str(name, 20), slots: slots.map(i => {
      if (i === -1) return null;
      if (!st.teams[i] || seen.has(i)) throw new Error('チームの場所が正しくありません');
      seen.add(i);
      return i + 1;
    }) };
  });
  if (seen.size !== st.teams.length || st.islands.some(is => !islandTeams(is).length)) throw new Error('チームの場所が正しくありません');
  const [third, fifth, force, custom, layout, font] = p.o ?? [];
  Object.assign(st, { third: !!third, fifth: !!fifth, force: !!force, custom: !!custom });
  st.layout = ['side', 'both', 'tall'].includes(layout) ? layout : 'both';
  st.font = font === 'mincho' ? 'mincho' : 'gothic';
  // 結果は1回戦から順に戻す（勝ち上がりが決まらないと次の対戦が分からないため）
  st.results = {};
  const tree = buildTree(st);
  for (const m of tree.order) {
    m.pa = entrant(m.a); m.pb = entrant(m.b); m.winner = m.loser = null;
    const r = p.r?.[m.id];
    if (!Array.isArray(r)) continue;
    const w = r[0] === 1 ? m.pa : r[0] === 2 ? m.pb : null;
    st.results[m.id] = { w, s: [str(r[1], 6), str(r[2], 6)], memo: str(r[3], 40), p: [m.pa, m.pb] };
    if (w != null) { m.winner = w; m.loser = w === m.pa ? m.pb : m.pa; }
  }
  settle(st);
  return st;
}

const b64 = bytes => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const pipe = async (bytes, tr) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(tr)).arrayBuffer());

export async function encode(st) {
  const bytes = new TextEncoder().encode(JSON.stringify(pack(st)));
  if (typeof CompressionStream === 'undefined') return `p.${b64(bytes)}`;
  return `z.${b64(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
}
export async function decode(code) {
  let bytes = unb64(code.slice(2));
  if (code.startsWith('z.')) bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  else if (!code.startsWith('p.')) throw new Error('URLの形が正しくありません');
  return unpack(JSON.parse(new TextDecoder().decode(bytes)));
}
