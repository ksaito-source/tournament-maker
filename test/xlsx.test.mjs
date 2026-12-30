import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../core.js';
import { sheets, toXLSX, colName } from '../xlsx.js';

const TAPE = ['#2c4a70', '#4f6650'];
function play(st, upto = Infinity) {
  for (let i = 0; i < upto; i++) {
    const m = C.settle(st).order.find(x => x.pa != null && x.pb != null && x.winner == null);
    if (!m) break;
    C.setResult(st, m, { s: i % 3 ? ['3', '1'] : ['0', '2'], memo: i % 2 ? '10:00 A' : '' });
  }
}

test('列の名前', () => assert.deepEqual([0, 25, 26, 701, 702].map(colName), ['A', 'Z', 'AA', 'ZZ', 'AAA']));

for (const layout of ['both', 'side', 'tall']) test(`結合の重なりや文字の上書きがない（${layout}）`, () => {
  for (let n = 2; n <= 36; n++) for (const k of [1, 2, 3, 5]) for (const played of [0, 3, 999]) {
    if (k > n) continue;
    const st = C.newState(n);
    Object.assign(st, { layout, title: n % 2 ? '大会' : '', sub: n % 3 ? '場所' : '', fifth: true });
    C.setIslandCount(st, k);
    if (n % 4 === 1) { C.setSeed(st, 1, true); C.setSeed(st, n, true); }
    if (n % 5 === 0) { C.growIsland(st, 0); C.shuffle(st); }
    play(st, played);
    const tree = C.settle(st);
    for (const sh of sheets(st, tree, TAPE)) {
      const where = `${sh.name} n=${n} k=${k} p=${played}`, used = new Map();
      for (const [r1, c1, r2, c2] of sh.merges) {
        assert.ok(r1 >= 0 && c1 >= 0 && r2 <= sh.rows + 1 && c2 <= sh.cols, `範囲外の結合 ${where} ${[r1, c1, r2, c2]} / ${sh.rows},${sh.cols}`);
        for (let r = r1; r < r2; r++) for (let c = c1; c < c2; c++) {
          assert.ok(!used.has(`${r},${c}`), `結合が重なる ${where} ${r},${c}`);
          used.set(`${r},${c}`, r === r1 && c === c1);
        }
      }
      const texts = [];
      for (const x of sh.cells.values()) {
        if (x.v == null) continue;
        assert.ok(used.get(`${x.r},${x.c}`) !== false, `結合の中に別の文字 ${where} ${x.v}`);
        texts.push(x.v);
      }
      if (sh.name === 'トーナメント表') {
        for (const t of st.teams) assert.ok(texts.includes(C.teamLabel(st, t.id)), `名前がない ${where}`);
        const scores = Object.values(st.results).flatMap(r => r.s).filter(Boolean).length;
        assert.equal(texts.filter(v => typeof v === 'number').length, scores, `点数の数 ${where}`);
        const marks = texts.filter(v => typeof v === 'string' && /^([①-⑳㉑-㉟㊱-㊿]|\(\d+\))/.test(v)).length;
        assert.equal(marks, tree.order.length, `試合番号の数 ${where}`);
      } else assert.equal(sh.rows, tree.order.length + 1);
    }
  }
});

test('ファイルになる。式に見える名前も文字のまま', () => {
  const st = C.newState(4);
  st.teams[0].name = '=1+1'; st.teams[1].name = 'A&B<"C">\u0001';
  const bytes = toXLSX(st, C.settle(st), TAPE), s = new TextDecoder().decode(bytes);
  assert.equal(s.slice(0, 2), 'PK');
  assert.ok(!s.includes('<f>') && s.includes('A&amp;B&lt;&quot;C&quot;&gt;</t>') && s.includes('>=1+1</t>'));
});
