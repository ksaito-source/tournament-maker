import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../core.js';

const placed = st => st.islands.flatMap(C.islandTeams);
function check(st) {
  assert.deepEqual([...placed(st)].sort((a, b) => a - b), st.teams.map(t => t.id).sort((a, b) => a - b), '全チームが1回ずつ置かれている');
  const tr = C.settle(st);
  assert.equal(tr.main.length, st.teams.length - 1, '試合数はチーム数−1');
  assert.equal(new Set(tr.order.map(m => m.id)).size, tr.order.length, '試合のidが重ならない');
  for (const is of st.islands) assert.equal(C.nextPow2(is.slots.length), is.slots.length);
  return tr;
}
function playAll(st) {
  for (;;) {
    const m = C.settle(st).order.find(x => x.pa != null && x.pb != null && x.winner == null);
    if (!m) break;
    C.setResult(st, m, { s: Math.random() < .5 ? ['2', '1'] : ['0', '３'] });
  }
  return C.settle(st);
}
const leaves = n => (n.type === 'leaf' ? [n.team] : [...leaves(n.a), ...leaves(n.b)]);

test('シードの位置', () => {
  assert.deepEqual(C.seedOrder(8), [1, 8, 5, 4, 3, 6, 7, 2]);
  assert.deepEqual(C.shape(5), [1, 0, 5, 4, 3, 0, 0, 2]);
});

test('チーム数・島・シードの組み合わせを総当たり', () => {
  for (let n = 2; n <= 40; n++) for (const k of [1, 2, 3, 4, 5, 8]) {
    if (k > n) continue;
    for (const s of [0, 1, 2, 4, 7]) for (const force of [false, true]) {
      if (s > n) continue;
      const st = C.newState(n);
      st.force = force; st.third = st.fifth = true;
      C.setIslandCount(st, k);
      for (let i = 0; i < s; i++) C.setSeed(st, st.teams[n - 1 - i].id, true);
      const tr = check(st);
      const sizes = st.islands.map(is => C.islandTeams(is).length);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
      if (s >= 2 && tr.root.type === 'match') {
        const a = leaves(tr.root.a), [s1, s2] = C.seededTeams(st).map(t => t.id);
        assert.notEqual(a.includes(s1), a.includes(s2), `第1・第2シードは決勝まで当たらない n=${n} k=${k} s=${s} f=${force}`);
      }
      if (k === 1) {
        const first = new Set(tr.main.filter(m => m.col === 1).flatMap(m => [m.a, m.b]).filter(x => x.type === 'leaf').map(x => x.team));
        const seeds = C.seededTeams(st).map(t => t.id);
        const byes = C.nextPow2(n) - n;
        const off = seeds.filter(id => !first.has(id)).length;
        if (byes) assert.ok(off >= Math.min(s, byes), `休みは上位シードから n=${n} s=${s}`);
        if (force && n - s >= 2) assert.equal(off, s, `全シードが休み n=${n} s=${s}`);
      }
      const done = playAll(st);
      assert.ok(done.order.every(m => m.winner != null), '最後まで進む');
    }
  }
});

test('3位決定戦と5〜8位決定戦', () => {
  const st = C.newState(8);
  st.fifth = true;
  const tr = playAll(st);
  assert.deepEqual(tr.extras.map(e => e.title), ['3位決定戦', '5〜8位決定戦', '7位決定戦']);
  assert.equal(tr.order.length, 7 + 1 + 3 + 1);
  assert.equal(tr.order.at(-1), tr.root);
  const top = [tr.root.winner, tr.root.loser];
  for (const e of tr.extras) if (e.key !== 'p') top.push(e.root.winner, e.root.loser);
  top.push(tr.extras[1].root.winner, tr.extras[1].root.loser);
  assert.equal(new Set(top).size, 8, '1〜8位が全部ちがうチーム');
  const s3 = C.newState(3);
  assert.equal(C.buildTree(s3).canThird, false);
});

test('決勝へ直接上がる島の最後の試合は準決勝', () => {
  const st = C.newState(14);
  C.setIslandCount(st, 3); C.changeIslandSize(st, 1, 1);
  const tr = C.settle(st);
  for (const m of [tr.root.a, tr.root.b]) assert.equal(tr.round.get(m), '準決勝');
  for (const m of tr.main) for (const x of [m.a, m.b]) if (x.type === 'match') assert.equal(x.col, m.col - 1);
});

test('ランダムは形とシードと固定を保つ', () => {
  const st = C.newState(13);
  C.setIslandCount(st, 3);
  C.setSeed(st, 5, true); C.setSeed(st, 9, true);
  C.teamById(st, 2).lock = true;
  const before = structuredClone(st.islands);
  let moved = false;
  for (let i = 0; i < 50; i++) {
    C.shuffle(st); check(st);
    st.islands.forEach((is, a) => is.slots.forEach((t, k) => {
      const b = before[a].slots[k];
      assert.equal(t == null, b == null);
      if ([5, 9, 2].includes(b)) assert.equal(t, b);
      if (t !== b) moved = true;
    }));
  }
  assert.ok(moved);
});

test('ランダムの片寄り', () => {
  const hits = Array(8).fill(0);
  const st = C.newState(8);
  for (let i = 0; i < 16000; i++) { C.shuffle(st); hits[st.islands[0].slots.indexOf(1)]++; }
  for (const h of hits) assert.ok(Math.abs(h - 2000) < 250, hits.join());
});

test('島を分ける・まとめる・増減・入れかえ・空き枠', () => {
  const st = C.newState(10);
  assert.ok(C.splitIsland(st, C.islandTeams(st.islands[0])[3])); check(st);
  assert.deepEqual(st.islands.map(i => C.islandTeams(i).length), [3, 7]);
  assert.ok(C.changeIslandSize(st, 0, 1)); check(st);
  assert.deepEqual(st.islands.map(i => C.islandTeams(i).length), [4, 6]);
  assert.ok(C.moveIsland(st, 0, 1)); check(st);
  assert.ok(C.growIsland(st, 1)); check(st);
  assert.equal(C.buildTree(st).cols, 4);
  const e = st.islands[1].slots.indexOf(null);
  assert.ok(C.swapSlots(st, { i: 0, k: 0 }, { i: 1, k: e })); check(st);
  C.addTeam(st, 'x'); check(st);
  C.removeTeam(st, 3); check(st);
  assert.ok(C.mergeIsland(st, 0)); check(st);
  assert.equal(st.islands.length, 1);
  C.setTeamCount(st, 33); check(st);
  C.setTeamCount(st, 2); check(st);
});

test('でたらめな操作を続けても壊れない', async () => {
  for (let run = 0; run < 60; run++) {
    const st = C.newState(2 + run % 20);
    st.fifth = true;
    for (let i = 0; i < 60; i++) {
      const r = n => Math.floor(Math.random() * n);
      const isl = r(st.islands.length);
      const spot = () => { const a = r(st.islands.length); return { i: a, k: r(st.islands[a].slots.length) }; };
      const any = st.teams[r(st.teams.length)].id;
      [() => C.addTeam(st), () => C.removeTeam(st, any), () => C.setSeed(st, any, Math.random() < .5),
        () => C.setIslandCount(st, 1 + r(6)), () => C.changeIslandSize(st, isl, Math.random() < .5 ? 1 : -1),
        () => C.splitIsland(st, any), () => C.mergeIsland(st, isl), () => C.moveIsland(st, isl, 1),
        () => { const a = spot(), b = spot(); if (st.islands[a.i].slots[a.k] != null) C.swapSlots(st, a, b); },
        () => { if (st.islands[isl].slots.length < 64) C.growIsland(st, isl); },
        () => C.shuffle(st), () => playAll(st), () => { st.force = !st.force; C.rebuild(st); }][r(13)]();
      check(st);
    }
    const back = await C.decode(await C.encode(st));
    assert.deepEqual(C.pack(back), C.pack(st));
  }
});

test('前の試合の勝者が変わると、次の結果は消える', () => {
  const st = C.newState(4);
  let tr = playAll(st);
  const m1 = tr.order[0], memo = '10:00';
  C.setResult(st, tr.root, { memo });
  C.setResult(st, m1, { w: m1.loser, s: ['', ''] });
  tr = C.settle(st);
  assert.equal(tr.root.winner, null);
  assert.equal(st.results[tr.root.id].memo, memo);
});

test('URLの長さと、壊れたURL', async () => {
  const st = C.newState(32);
  st.teams.forEach((t, i) => { t.name = `第${i + 1}中学校バスケ部`; });
  playAll(st);
  const code = await C.encode(st);
  assert.ok(code.length < 1500, `${code.length}`);
  console.log('32チーム・全結果入りのURLの長さ', code.length);
  await assert.rejects(C.decode('z.abc'));
  await assert.rejects(C.decode('x.abc'));
  assert.throws(() => C.unpack({ n: ['a', 'b'], b: [[1, 'A', [0, 0]]] }));
});
