import * as C from './core.js?v=3';
import { scene, toSVG, toPNG, TAPE } from './render.js?v=3';

const $ = id => document.getElementById(id);
const narrow = matchMedia('(max-width: 860px)');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let st, docId, viewing = false, mode = 'result', sel = null, zoom = null, scaleNow = 1;
let hist = [], lastKey = '', lastAt = 0, tree, drawn, busy = false;

/* ---------- 保存（このブラウザの中だけ） ---------- */
const KEY = 'tournament-maker';
function readAll() { try { return JSON.parse(localStorage.getItem(KEY)) ?? { cur: null, docs: {} }; } catch { return { cur: null, docs: {} }; } }
function writeAll(a) { try { localStorage.setItem(KEY, JSON.stringify(a)); return true; } catch { return false; } }
let saveTimer = 0, dirty = false;
function saveNow() {
  clearTimeout(saveTimer);
  if (viewing || !dirty) return;
  const a = readAll();
  a.docs[docId] = { at: Date.now(), p: C.pack(st) };
  a.cur = docId;
  if (writeAll(a)) dirty = false;
  else toast('このブラウザに保存できませんでした。URLを発行して控えてください');
}
function save() { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 300); }
addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
const newId = () => Math.random().toString(36).slice(2, 9);

function use(state, id) {
  st = state; docId = id; hist = []; sel = null; zoom = null; lastKey = '';
  C.settle(st); draw(); renderPanel();
}
function fresh() {
  const s = C.newState(8);
  if (narrow.matches) s.layout = 'side';
  use(s, newId());
}

/* ---------- 変更と「元に戻す」 ---------- */
const doneCount = () => Object.values(st.results).filter(r => r.w != null).length;
function commit(fn, { key = '', panel = true, warn = true } = {}) {
  const before = JSON.stringify(st), had = doneCount();
  if (fn() === false) return false;
  C.settle(st);
  if (JSON.stringify(st) === before) return false;
  hideToast(); // 前の「元に戻す」を残すと、別の操作が戻ってしまう
  const now = Date.now();
  if (!(key && key === lastKey && now - lastAt < 2500)) { hist.push(before); if (hist.length > 80) hist.shift(); }
  lastKey = key; lastAt = now;
  draw(); if (panel) renderPanel();
  save();
  const lost = had - doneCount();
  if (warn && lost > 0) toast(`組み合わせが変わったので、${lost}試合の結果を消しました`, '元に戻す', undo);
  return true;
}
function undo() {
  if (!hist.length) return;
  st = JSON.parse(hist.pop()); lastKey = ''; sel = null;
  draw(); renderPanel(); save(); hideToast();
}

/* ---------- 表 ---------- */
function draw(state = st) {
  tree = C.settle(state);
  drawn = scene(state, tree, { arrange: !viewing && mode === 'arrange', sel, titleLeft: narrow.matches });
  const wall = $('wall');
  const pad = narrow.matches ? 24 : 40;
  const cw = wall.clientWidth - pad, ch = wall.clientHeight - 42;
  const auto = Math.max(narrow.matches ? 0.62 : 0.5, Math.min(1.15, cw / drawn.W));
  scaleNow = zoom === 'fit' ? Math.max(0.15, Math.min(1.15, cw / drawn.W, ch / drawn.H)) : zoom ?? auto;
  $('paper').innerHTML = toSVG(drawn, scaleNow);
  $('undo').disabled = !hist.length;
  if (!viewing) drawHint();
  document.title = state.title ? `${state.title}｜トーナメント表` : 'トーナメント表メーカー';
}
addEventListener('resize', () => draw());
document.fonts?.addEventListener?.('loadingdone', () => { if (!busy) draw(); });

function setZoom(f) {
  const w = $('wall'), x = (w.scrollLeft + w.clientWidth / 2) / w.scrollWidth, y = (w.scrollTop + w.clientHeight / 2) / w.scrollHeight;
  zoom = f === 'fit' ? 'fit' : Math.max(0.15, Math.min(3, scaleNow * f));
  draw();
  w.scrollLeft = x * w.scrollWidth - w.clientWidth / 2; w.scrollTop = y * w.scrollHeight - w.clientHeight / 2;
}

function drawHint() {
  const h = $('hint');
  if (mode === 'result') {
    h.innerHTML = '<span>番号を押すと、勝ち負けや点数を入れられます。</span>';
    return;
  }
  const id = sel && st.islands[sel.i]?.slots[sel.k];
  if (!sel) {
    h.innerHTML = `<span>チームを押して、次に移したい場所を押すと入れかわります。</span>
      <button type="button" class="btn small" data-act="order">入力した順に戻す</button>
      ${st.custom ? '<button type="button" class="btn small" data-act="tidy">標準の形に整える</button>' : ''}`;
  } else if (id == null) {
    h.innerHTML = '<span><b>空き枠</b>に入れるチームを押してください。空き枠の相手は1回戦が休みになります。</span>';
  } else {
    const t = C.teamById(st, id);
    h.innerHTML = `<b>${esc(C.teamLabel(st, id))}</b>
      <button type="button" class="btn small" data-act="seed" aria-pressed="${!!t.seed}">シード</button>
      <button type="button" class="btn small" data-act="lock" aria-pressed="${t.lock}">ランダムで動かさない</button>
      <button type="button" class="btn small" data-act="split" ${C.canSplit(st, id) ? '' : 'disabled'}>ここから後ろを新しい島に</button>
      <button type="button" class="btn small" data-act="grow" ${st.islands[sel.i].slots.length < 128 ? '' : 'disabled'}>空き枠を増やす</button>`;
  }
}
$('hint').addEventListener('click', e => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'order') return commit(() => C.resetOrder(st));
  if (act === 'tidy') return commit(() => C.rebuild(st));
  const id = st.islands[sel.i].slots[sel.k];
  const follow = () => { // 組み直しで場所が動いても、同じチームを選んだままにする
    const i = st.islands.findIndex(x => x.slots.includes(id));
    sel = { i, k: st.islands[i].slots.indexOf(id) };
  };
  if (act === 'seed') toggleSeed(id, follow);
  if (act === 'lock') commit(() => { const t = C.teamById(st, id); t.lock = !t.lock; });
  if (act === 'split') commit(() => { C.splitIsland(st, id); follow(); });
  if (act === 'grow') commit(() => { const r = C.growIsland(st, sel.i); follow(); return r; });
});

function toggleSeed(id, after = () => {}) {
  const on = !C.teamById(st, id).seed;
  commit(() => { C.setSeed(st, id, on); after(); });
  if (on && st.custom) toast('シードにしました。場所はそのままです', '自動で置き直す', () => commit(() => C.rebuild(st)));
}

function tapSlot(to) {
  const at = p => st.islands[p.i].slots[p.k];
  if (!sel) sel = to;
  else if (sel.i === to.i && sel.k === to.k) sel = null;
  else if (at(sel) == null && at(to) == null) sel = to;
  else { const from = sel; sel = null; swap(from, to); return; }
  draw();
}
function swap(a, b) {
  const at = p => st.islands[p.i].slots[p.k];
  if (at(a) == null) [a, b] = [b, a];
  if (at(a) == null) return draw();
  if (!commit(() => C.swapSlots(st, a, b))) { draw(); toast('島には1チーム以上が必要です'); }
}
const slotOf = el => { const r = el?.closest?.('.hit-slot'); return r ? { i: +r.dataset.i, k: +r.dataset.k } : null; };

let drag = null, eatClick = false;
$('paper').addEventListener('click', e => {
  if (eatClick) { eatClick = false; return; }
  const s = slotOf(e.target);
  if (s) return tapSlot(s);
  const m = e.target.closest('.hit-match');
  if (m && !viewing) openMatch(m.dataset.m);
});
$('paper').addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const hit = e.target.closest('.hit');
  if (!hit) return;
  e.preventDefault();
  const sel1 = hit.dataset.m ? `[data-m="${CSS.escape(hit.dataset.m)}"]` : `[data-i="${hit.dataset.i}"][data-k="${hit.dataset.k}"]`;
  if (hit.dataset.m) { if (!viewing) openMatch(hit.dataset.m); } else { tapSlot(slotOf(hit)); $('paper').querySelector(sel1)?.focus(); }
});
$('paper').addEventListener('pointerdown', e => {
  eatClick = false;
  const s = slotOf(e.target);
  if (!s || e.pointerType === 'touch' || e.button || st.islands[s.i].slots[s.k] == null) return;
  e.preventDefault();
  drag = { from: s, x: e.clientX, y: e.clientY, el: null };
});
addEventListener('pointermove', e => {
  if (!drag) return;
  if (!drag.el) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.el = Object.assign(document.createElement('div'), { className: 'carry', textContent: C.teamLabel(st, st.islands[drag.from.i].slots[drag.from.k]) });
    document.body.append(drag.el); document.body.classList.add('dragging');
  }
  drag.el.style.left = `${e.clientX}px`; drag.el.style.top = `${e.clientY}px`;
});
const endDrag = e => {
  if (!drag) return;
  const { from, el } = drag;
  drag = null;
  if (!el) return;
  el.remove(); document.body.classList.remove('dragging');
  if (e.type !== 'pointerup') return;
  eatClick = true; setTimeout(() => { eatClick = false; }, 50);
  const to = slotOf(document.elementFromPoint(e.clientX, e.clientY));
  if (to && (to.i !== from.i || to.k !== from.k)) { sel = null; swap(from, to); }
};
addEventListener('pointerup', endDrag);
addEventListener('pointercancel', endDrag);

function setMode(m) {
  mode = m; sel = null;
  $('modeResult').setAttribute('aria-pressed', m === 'result');
  $('modeArrange').setAttribute('aria-pressed', m === 'arrange');
  draw();
}

/* 抽選: 名前がぱらぱら入れかわってから止まる */
function randomize() {
  if (busy) return;
  sel = null;
  if (st.teams.filter(t => !t.seed && !t.lock).length < 2) return toast('動かせるチームが2つ以上ありません');
  const go = () => commit(() => C.shuffle(st));
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return go();
  busy = true; $('random').disabled = true;
  const tmp = structuredClone(st), end = performance.now() + 900;
  tmp.results = {};
  const tick = () => {
    if (performance.now() >= end) { busy = false; $('random').disabled = false; if (!go()) draw(); return; }
    C.shuffle(tmp); draw(tmp); setTimeout(tick, 75);
  };
  tick();
}

/* ---------- 左の設定 ---------- */
function renderPanel() {
  if (viewing) return;
  const p = $('panel'), y = p.scrollTop, f = document.activeElement?.closest?.('#panel [data-f]')?.dataset.f;
  const n = st.teams.length, k = st.islands.length;
  const early = C.seededTeams(st).filter(t => tree.main.some(m => m.col === 1 && [m.a, m.b].some(x => x.type === 'leaf' && x.team === t.id)));
  const seeds = C.seededTeams(st).length;
  const seg = (name, val, opts) => `<div class="seg" role="group" aria-label="${name}">${opts.map(([v, l]) => `<button type="button" data-f="${name}-${v}" data-set="${val}" data-v="${v}" aria-pressed="${st[val] === v}">${l}</button>`).join('')}</div>`;
  p.innerHTML = `
  <section class="sec">
    <h2><label for="fTitle">大会名</label></h2>
    <input class="field" type="text" id="fTitle" data-f="title" data-text="title" maxlength="80" value="${esc(st.title)}" placeholder="例: 春のフットサル大会">
    <input class="field" type="text" data-f="sub" data-text="sub" maxlength="120" value="${esc(st.sub)}" placeholder="日時・場所など（なくてもOK）" aria-label="日時・場所など">
  </section>
  <section class="sec">
    <h2>チーム
      <span class="step"><button type="button" data-f="n-" data-act="teamDec" aria-label="チームを減らす" ${n <= 2 ? 'disabled' : ''}>−</button><input type="text" inputmode="numeric" data-f="n" id="fCount" value="${n}" aria-label="チーム数"><button type="button" data-f="n+" data-act="teamInc" aria-label="チームを増やす" ${n >= C.MAX_TEAMS ? 'disabled' : ''}>＋</button></span>
    </h2>
    <ol class="teams">${st.teams.map((t, i) => `<li><span class="no">${i + 1}</span>
      <input type="text" data-f="t${t.id}" data-team="${t.id}" maxlength="40" value="${esc(t.name)}" placeholder="チーム${i + 1}" aria-label="${i + 1}番目のチーム名" enterkeyhint="next">
      <button type="button" class="seed" data-f="s${t.id}" data-seed="${t.id}" aria-pressed="${!!t.seed}">${t.seed ? `シード${t.seed}` : 'シード'}</button>
      <button type="button" class="x" data-f="x${t.id}" data-del="${t.id}" aria-label="${esc(C.teamLabel(st, t.id))}を消す" ${n <= 2 ? 'disabled' : ''}>×</button></li>`).join('')}</ol>
    ${seeds && (early.length || st.force) ? `<div class="note">${early.length ? `${early.map(t => `シード${t.seed}`).join('・')}は1回戦から出ます。` : 'シードは全員、1回戦が休みです。'}
      <label class="check"><input type="checkbox" data-f="force" data-flag="force" ${st.force ? 'checked' : ''}>シードは必ず1回戦を休みにする</label></div>` : ''}
    <button type="button" class="link" data-f="paste" data-act="paste">名前をまとめて貼りつける</button>
  </section>
  <section class="sec">
    <h2>島
      <span class="step"><button type="button" data-f="k-" data-act="isleDec" aria-label="島を減らす" ${k <= 1 ? 'disabled' : ''}>−</button><output>${k}</output><button type="button" data-f="k+" data-act="isleInc" aria-label="島を増やす" ${k >= Math.min(C.MAX_ISLANDS, n) ? 'disabled' : ''}>＋</button></span>
    </h2>
    <p>${k > 1 ? '島ごとのチーム数や順番を変えられます。島の優勝チームどうしが最後に当たります。' : '表をいくつかのまとまりに分けられます。好きな場所で分けたいときは、「並べかえる」でチームを選んでください。'}</p>
    ${k > 1 ? `<ul class="isles">${st.islands.map((is, i) => `<li><span class="chip" style="background:${TAPE[i % TAPE.length]}"></span>
      <input type="text" data-f="i${is.id}" data-isle="${is.id}" maxlength="20" value="${esc(is.name)}" aria-label="島の名前">
      <span class="step mini"><button type="button" data-f="id${is.id}" data-size="${i}" data-d="-1" aria-label="${esc(is.name)}のチームを減らす" ${C.islandTeams(is).length <= 1 ? 'disabled' : ''}>−</button><output>${C.islandTeams(is).length}</output><button type="button" data-f="iu${is.id}" data-size="${i}" data-d="1" aria-label="${esc(is.name)}のチームを増やす" ${C.islandTeams(is).length >= n - k + 1 ? 'disabled' : ''}>＋</button></span>
      <button type="button" class="x" data-f="im${is.id}" data-move="${i}" data-d="-1" aria-label="${esc(is.name)}を前へ" ${i ? '' : 'disabled'}>↑</button>
      <button type="button" class="x" data-f="in${is.id}" data-move="${i}" data-d="1" aria-label="${esc(is.name)}を後ろへ" ${i < k - 1 ? '' : 'disabled'}>↓</button>
      <button type="button" class="x" data-f="ix${is.id}" data-merge="${i}" aria-label="${esc(is.name)}をとなりの島にまとめる" title="となりの島にまとめる">×</button></li>`).join('')}</ul>` : ''}
  </section>
  <section class="sec">
    <h2>順位決定戦</h2>
    <label class="check"><input type="checkbox" data-f="third" data-flag="third" ${st.third ? 'checked' : ''} ${tree.canThird ? '' : 'disabled'}>3位決定戦 ${tree.canThird ? '' : '<small>準決勝が2試合あるときに使えます</small>'}</label>
    <label class="check"><input type="checkbox" data-f="fifth" data-flag="fifth" ${st.fifth ? 'checked' : ''} ${tree.canFifth ? '' : 'disabled'}>5位から下の順位決定戦 ${tree.canFifth ? '' : '<small>準々決勝が必要です</small>'}</label>
  </section>
  <section class="sec">
    <h2>見た目</h2>
    <div class="row"><span>向き</span>${seg('向き', 'layout', [['both', '左右'], ['side', '片側'], ['tall', 'たて']])}</div>
    <div class="row"><span>文字</span>${seg('文字', 'font', [['gothic', 'ゴシック'], ['mincho', '明朝']])}</div>
  </section>`;
  p.scrollTop = y;
  if (f) p.querySelector(`[data-f="${CSS.escape(f)}"]`)?.focus({ preventScroll: true });
}

const panel = $('panel');
let pressing = false;
addEventListener('pointerdown', () => { pressing = true; }, true);
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { pressing = false; }, true);
panel.addEventListener('input', e => {
  const d = e.target.dataset;
  if (d.text) commit(() => { st[d.text] = e.target.value; }, { key: d.f, panel: false });
  if (d.team) commit(() => { C.teamById(st, +d.team).name = e.target.value; }, { key: d.f, panel: false });
  if (d.isle) commit(() => { st.islands.find(x => x.id === +d.isle).name = e.target.value; }, { key: d.f, panel: false });
});
panel.addEventListener('change', e => {
  const d = e.target.dataset;
  if (e.target.id === 'fCount') {
    const v = parseInt(e.target.value.normalize('NFKC'), 10);
    const run = () => {
      if (Number.isFinite(v)) commit(() => C.setTeamCount(st, v));
      renderPanel();
      if (v > C.MAX_TEAMS) toast(`チームは${C.MAX_TEAMS}までです`);
    };
    // 数を打ってすぐほかの欄を押したとき、押し終わる前に作り直すと入力位置が外れる
    if (pressing) addEventListener('pointerup', () => setTimeout(run), { once: true }); else run();
  }
  if (d.flag) commit(() => { st[d.flag] = e.target.checked; if (d.flag === 'force') C.rebuild(st); });
});
panel.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.set) commit(() => { st[d.set] = d.v; });
  else if (d.seed) toggleSeed(+d.seed);
  else if (d.del) commit(() => C.removeTeam(st, +d.del));
  else if (d.size) commit(() => C.changeIslandSize(st, +d.size, +d.d));
  else if (d.move) commit(() => C.moveIsland(st, +d.move, +d.d));
  else if (d.merge) commit(() => C.mergeIsland(st, +d.merge));
  else if (d.act === 'teamInc') commit(() => C.setTeamCount(st, st.teams.length + 1));
  else if (d.act === 'teamDec') commit(() => C.setTeamCount(st, st.teams.length - 1));
  else if (d.act === 'isleInc') commit(() => C.setIslandCount(st, st.islands.length + 1));
  else if (d.act === 'isleDec') commit(() => C.setIslandCount(st, st.islands.length - 1));
  else if (d.act === 'paste') openPaste();
});
panel.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing) return;
  if (e.target.id === 'fCount') return e.target.blur();
  if (!e.target.dataset.team) return;
  e.preventDefault();
  const all = [...panel.querySelectorAll('[data-team]')];
  all[all.indexOf(e.target) + 1]?.focus();
});
// 表計算やLINEから何行か貼りつけたら、下の欄へ順に入れる
panel.addEventListener('paste', e => {
  const from = e.target.dataset?.team;
  const lines = (e.clipboardData?.getData('text') ?? '').split(/[\r\n\t]+/).map(s => s.trim()).filter(Boolean);
  if (!from || lines.length < 2) return;
  e.preventDefault();
  commit(() => {
    const i = st.teams.findIndex(t => t.id === +from);
    if (i + lines.length > st.teams.length) C.setTeamCount(st, i + lines.length);
    lines.forEach((s, j) => { if (st.teams[i + j]) st.teams[i + j].name = s.slice(0, 40); });
  });
});

/* ---------- 小さな画面 ---------- */
const dlg = $('dlg');
function openDialog(html, onClick, onClose) {
  dlg.innerHTML = html;
  dlg.onclick = e => {
    if (e.target === dlg) return dlg.close();
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'close') dlg.close(); else onClick?.(b.dataset.act, b);
  };
  dlg.onclose = () => { dlg.oninput = null; onClose?.(); };
  if (!dlg.open) dlg.showModal();
}

function openMatch(id) {
  const m = tree.order.find(x => x.id === id);
  if (!m) return;
  const known = m.pa != null && m.pb != null;
  const name = t => (t == null ? 'まだ決まっていません' : esc(C.teamLabel(st, t)));
  const r = st.results[id] ?? { w: null, s: ['', ''], memo: '' };
  const cur = () => tree.order.find(x => x.id === id);
  const side = (t, j) => `<div class="side"><button type="button" class="pickwin" data-act="win" data-j="${j}" aria-pressed="${t != null && r.w === t}" ${known ? '' : 'disabled'}>${name(t)}</button>
    <input type="text" inputmode="numeric" maxlength="6" data-score="${j}" value="${esc(r.s[j])}" placeholder="点" aria-label="${name(t)}の点数" ${known ? '' : 'disabled'}></div>`;
  openDialog(`<h2>第${m.no}試合（${tree.round.get(m)}）</h2>
    <p>${known ? '勝ったチームを押してください。点数を入れると、勝ちは自動で決まります。' : '前の試合の結果を入れると、ここにチームが入ります。'}</p>
    <div class="vs">${side(m.pa, 0)}${side(m.pb, 1)}</div>
    <label for="fMemo">時間・コートなど</label>
    <input class="field" type="text" id="fMemo" maxlength="40" value="${esc(r.memo)}" placeholder="例: 10:00 Aコート">
    <div class="acts">${known ? '<button type="button" class="btn left" data-act="clear">結果を消す</button>' : ''}<button type="button" class="btn main" data-act="close">閉じる</button></div>`,
  (act, b) => {
    const q = cur();
    if (act === 'win') { const t = +b.dataset.j ? q.pb : q.pa; put({ w: st.results[id]?.w === t ? null : t }); }
    if (act === 'clear') { dlg.querySelectorAll('[data-score]').forEach(i => { i.value = ''; }); put({ w: null, s: ['', ''] }); }
  }, renderPanel);
  const put = patch => {
    commit(() => C.setResult(st, cur(), patch), { key: `m${id}`, panel: false, warn: false });
    const w = st.results[id]?.w ?? null, q = cur();
    dlg.querySelectorAll('.pickwin').forEach(b => b.setAttribute('aria-pressed', w != null && w === (+b.dataset.j ? q.pb : q.pa)));
  };
  dlg.oninput = e => {
    if (e.target.id === 'fMemo') put({ memo: e.target.value });
    else put({ s: [...dlg.querySelectorAll('[data-score]')].map(i => i.value) });
  };
  dlg.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && e.target.matches('input')) { e.preventDefault(); dlg.close(); } };
}

function openPaste() {
  openDialog(`<h2>名前をまとめて貼りつける</h2><p>1行に1チームずつ入れてください。チーム数も行の数に合わせます。</p>
    <textarea id="fNames" aria-label="チーム名">${esc(st.teams.map(t => t.name).join('\n').trim())}</textarea>
    <div class="acts"><button type="button" class="btn" data-act="close">やめる</button><button type="button" class="btn main" data-act="ok">この名前にする</button></div>`,
  () => {
    const names = $('fNames').value.split(/[\r\n\t]+/).map(s => s.trim().slice(0, 40)).filter(Boolean);
    if (names.length < 2) return toast('2チーム以上入れてください');
    dlg.close();
    commit(() => C.setNames(st, names));
    if (names.length > C.MAX_TEAMS) toast(`チームは${C.MAX_TEAMS}までなので、残りは入れていません`);
  });
  $('fNames').focus();
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
async function openShare() {
  saveNow();
  const url = `${location.origin}${location.pathname}#${await C.encode(st)}`;
  openDialog(`<h2>URLを発行しました</h2><p>このURLを知っている人は、だれでも表を見られます。見る人がこの表を書きかえることはできません。</p>
    <input class="field" type="text" id="fUrl" readonly value="${esc(url)}" aria-label="表のURL">
    <p>URLには今の表がそのまま入っています。あとで結果を入れたら、もう一度発行して新しいURLを送ってください。</p>
    <div class="acts"><button type="button" class="btn left" data-act="close">閉じる</button>${navigator.share ? '<button type="button" class="btn" data-act="send">LINEなどで送る</button>' : ''}<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">開いてみる</a><button type="button" class="btn main" data-act="copy">コピー</button></div>`,
  async (act, b) => {
    if (act === 'send') { try { await navigator.share({ title: st.title || 'トーナメント表', url }); } catch { /* 送るのをやめた */ } }
    if (act === 'copy') {
      if (await copy(url)) b.textContent = 'コピーしました';
      else { $('fUrl').select(); b.textContent = '選択しました'; }
    }
  });
  $('fUrl').onfocus = e => e.target.select();
}

function openDocs() {
  saveNow();
  const a = readAll();
  const list = Object.entries(a.docs).sort((x, y) => y[1].at - x[1].at);
  const when = t => new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  openDialog(`<h2>保存した表</h2><p>表は、このブラウザの中に自動で保存されます。</p>
    <ul class="docs">${list.map(([id, d]) => `<li><button type="button" class="open" data-act="open" data-id="${esc(id)}">${esc(d.p.t || '名前のない大会')}${id === docId ? '（いま開いている表）' : ''}<small>${d.p.n.length}チーム・${when(d.at)}</small></button>
      <button type="button" class="x" data-act="del" data-id="${esc(id)}" aria-label="${esc(d.p.t || '名前のない大会')}を消す" ${id === docId ? 'disabled' : ''}>×</button></li>`).join('') || '<li>まだありません</li>'}</ul>
    <div class="acts"><button type="button" class="btn left" data-act="close">閉じる</button><button type="button" class="btn main" data-act="new">新しく作る</button></div>`,
  (act, b) => {
    const id = b.dataset.id;
    if (act === 'new') { dlg.close(); fresh(); }
    if (act === 'open') { dlg.close(); try { use(C.unpack(readAll().docs[id].p), id); dirty = true; saveNow(); } catch { toast('この表は開けませんでした'); } }
    if (act === 'del') {
      const all = readAll(), gone = all.docs[id];
      delete all.docs[id]; writeAll(all); openDocs();
      toast('表を消しました', '元に戻す', () => { const x = readAll(); x.docs[id] = gone; writeAll(x); if (dlg.open) openDocs(); });
    }
  });
}

let toastTimer = 0;
function hideToast() { $('toast').classList.remove('on'); }
function toast(msg, action, fn) {
  const t = $('toast');
  t.textContent = msg;
  if (action) { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: action, onclick: () => { hideToast(); fn(); } }); t.append(b); }
  (dlg.open ? dlg : document.body).append(t); // 開いている画面より手前に出す
  t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, action ? 7000 : 3500);
}
dlg.addEventListener('close', () => document.body.append($('toast')));

function openSave() {
  import('./xlsx.js?v=3').catch(() => {}); // 先に読んでおき、押したらすぐ保存できるようにする
  openDialog(`<h2>ダウンロード</h2><div class="choices">
    <button type="button" class="choice" data-act="xlsx"><b>Excel（.xlsx）</b><small>名前や点数をExcelでそのまま直せます。試合一覧のシートも付きます。</small></button>
    <button type="button" class="choice" data-act="png"><b>画像（PNG）</b><small>LINEで送ったり、資料に貼ったりするときに。</small></button></div>
    <div class="acts"><button type="button" class="btn" data-act="close">閉じる</button></div>`,
  act => { dlg.close(); if (act === 'xlsx') saveXLSX(); else savePNG(); });
}
async function saveXLSX() {
  try {
    const { toXLSX } = await import('./xlsx.js?v=3');
    await saveFile(toXLSX(st, C.settle(st), TAPE), 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } catch { toast('Excelファイルを作れませんでした。もう一度押してください'); }
}
async function savePNG() {
  try { await saveFile(await toPNG(scene(st, C.settle(st))), 'png', 'image/png'); } catch { toast('画像を作れませんでした'); }
}
async function saveFile(data, ext, type) {
  const name = `${(st.title || 'トーナメント表').replace(/[\\/:*?"<>|]/g, '_')}.${ext}`;
  const file = new File([data], name, { type });
  if (narrow.matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/* ---------- ボタン ---------- */
$('modeResult').onclick = () => setMode('result');
$('modeArrange').onclick = () => setMode('arrange');
$('random').onclick = randomize;
$('undo').onclick = undo;
$('zoomOut').onclick = () => setZoom(1 / 1.25);
$('zoomIn').onclick = () => setZoom(1.25);
$('zoomFit').onclick = () => setZoom('fit');
$('save').onclick = openSave;
$('print').onclick = () => print();
$('share').onclick = openShare;
$('openDocs').onclick = openDocs;
$('fork').onclick = () => {
  viewing = false; document.body.classList.remove('viewing');
  history.replaceState(null, '', location.pathname);
  use(st, newId()); save();
  toast('コピーを作りました。元の表はそのままです');
};
function setTab(t) {
  document.body.dataset.tab = t;
  $('tabPanel').setAttribute('aria-pressed', t === 'panel');
  $('tabStage').setAttribute('aria-pressed', t === 'stage');
  if (t === 'stage') draw();
}
$('tabPanel').onclick = () => setTab('panel');
$('tabStage').onclick = () => setTab('stage');
addEventListener('keydown', e => {
  if (viewing || dlg.open || e.target.matches?.('input,textarea')) return;
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  if (e.key === 'Escape' && sel) { sel = null; draw(); }
});

/* ---------- はじまり ---------- */
async function start() {
  if (dlg.open) dlg.close();
  const code = location.hash.slice(1);
  viewing = false;
  document.body.classList.remove('viewing');
  setTabQuiet('stage');
  if (code) {
    try {
      const s = await C.decode(code);
      saveNow();
      viewing = true; document.body.classList.add('viewing');
      return use(s, null);
    } catch {
      history.replaceState(null, '', location.pathname);
      setTimeout(() => toast('このURLの表は開けませんでした。URLが途中で切れていないか確かめてください'), 50);
    }
  }
  const a = readAll();
  if (a.cur && a.docs[a.cur]) { try { return use(C.unpack(a.docs[a.cur].p), a.cur); } catch { /* こわれていたら新しく作る */ } }
  fresh();
  if (narrow.matches) setTab('panel');
}
function setTabQuiet(t) { document.body.dataset.tab = t; $('tabPanel').setAttribute('aria-pressed', t === 'panel'); $('tabStage').setAttribute('aria-pressed', t === 'stage'); }
addEventListener('hashchange', start);
start();
