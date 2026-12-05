// v9：逾時自動動作、莊家第二階段「不換」（含第三階段一起略過）、胡牌具名台數清單（含屁胡）
const assert = require('assert');
const { Game, win, okSel, ty, cat } = require('../engine');
const AI2 = require('../ai');
const T = (t, k = 0) => t * 4 + k;
let pass = 0, fail = 0;
const ok = async (n, f) => { try { await f(); pass++; console.log('PASS', n) } catch (e) { fail++; console.log('FAIL', n, e.stack.split('\n').slice(0, 3).join(' | ')) } };
const mk = (o = {}, io0) => {
  const io = io0 || { decide: (s, r) => Promise.resolve(g.ai(s, r)), update() { }, event(e) { (g.evs = g.evs || []).push(e) }, isHuman: () => false };
  const g = new Game({ names: ['A', 'B', 'C', 'D'], io, speed: 0, ...o }); g.evs = g.evs || []; return g;
};
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
(async () => {
  // ---------- 逾時自動動作 ----------
  await ok('逾時：打牌 → 剛摸進的牌', () => { const g = mk(); const S = g.S; S.cur = 1; S.h[1] = [T(0), T(5), T(9), T(30)]; S.dw = T(5); assert.deepStrictEqual(g.timeoutAct(1, { t: 'discard' }), { id: T(5), ting: false }) });
  await ok('逾時：打牌（沒有剛摸進的牌，例如剛碰完）→ 最右邊的牌（排序後最大）；不會喊聽', () => { const g = mk(); const S = g.S; S.cur = 1; S.dw = -1; S.h[1] = [T(30), T(0), T(9), T(18)]; const r = g.timeoutAct(1, { t: 'discard', canTing: true }); assert.deepStrictEqual(r, { id: T(30), ting: false }) });
  await ok('逾時：未聽時吃碰槓胡 → 過（連胡也過）；暗槓／加槓 → 不槓；自摸 → 過', () => {
    const g = mk(); assert.deepStrictEqual(g.timeoutAct(1, { t: 'claim', id: 1, from: 0, hu: 1, pong: 1 }), { a: 'pass' });
    assert.deepStrictEqual(g.timeoutAct(1, { t: 'claim', id: 1, from: 0, chi: [[1, 2]] }), { a: 'pass' }); assert.strictEqual(g.timeoutAct(1, { t: 'kong', opts: [{}] }), -1); assert.strictEqual(g.timeoutAct(1, { t: 'tsumo' }), false);
    g.S.lk[1] = 1; assert.deepStrictEqual(g.timeoutAct(1, { t: 'claim', id: 1, from: 0, hu: 1 }), { a: 'hu' }); assert.strictEqual(g.timeoutAct(1, { t: 'tsumo' }), true) });
  await ok('逾時：換牌 → 交出最孤立的 4 張（合法、孤張優先、不拆對子／順子）', () => {
    const g = mk(); g.S.h[1] = [T(0), T(1), T(2), T(3, 0), T(3, 1), T(9), T(10), T(11), T(18), T(19), T(20), T(27), T(30), T(33), T(12, 0), T(12, 1)];
    const p = g.timeoutAct(1, { t: 'pick', c: null }); assert(okSel(g.S.h[1], p, null)); assert(p.map(ty).includes(27) && p.map(ty).includes(30) && p.map(ty).includes(33), '孤張字牌要先交'); assert(!p.map(ty).includes(12), '不拆對子') });
  await ok('逾時：莊家指定牌類時，該類牌（最多 4 張）一定先交出，仍合法', () => {
    const g = mk(); g.S.h[2] = [T(0), T(1), T(2), T(4), T(5), T(9), T(10), T(11), T(14), T(18), T(19), T(20), T(27), T(30), T(33), T(32)];
    for (const c of [0, 1, 2, 3]) { const p = g.timeoutAct(2, { t: 'pick', c }); assert(okSel(g.S.h[2], p, c), 'cat ' + c) }
    g.S.h[3] = [T(0), T(1), T(2), T(9), T(10), T(11), T(18), T(19), T(20), T(27), T(27, 1), T(30), T(31), T(33), T(32), T(5)]; const p = g.timeoutAct(3, { t: 'pick', c: 0 }); assert(okSel(g.S.h[3], p, 0)); assert.strictEqual(p.filter(x => cat(ty(x)) === 0).length, 4) });
  await ok('逾時：莊家第二階段（可不換）→ 不換（-1）', () => { const g = mk(); assert.strictEqual(g.timeoutAct(0, { t: 'target', opts: [1, 2, 3], canSkip: true }), -1); assert.strictEqual(g.timeoutAct(0, { t: 'target', opts: [1, 2, 3] }), 1) });
  await ok('逾時：任何牌局狀態下（隨機 300 手）自動動作永遠合法', async () => {
    let n = 0; const rng = mulberry(7); const io = { isHuman: () => false, update() { }, event() { }, decide: (s, req) => { const g = io.g; if (g.S.phase === 'play' || req.t === 'pick') { const a = g.timeoutAct(s, req); if (req.t === 'pick') assert(okSel(g.S.h[s], a, req.c)); if (req.t === 'discard') assert(g.S.h[s].includes(a.id)); n++ } return Promise.resolve(io.g.ai(s, req)) } };
    const g = io.g = new Game({ names: ['A', 'B', 'C', 'D'], io, speed: 0, rng }); const o = g.end.bind(g); let hands = 0; g.end = async (...a) => { if (++hands >= 3) g.dead = true; return o(...a) }; await g.run(); assert(n > 100, 'n=' + n) });

  // ---------- 莊家第二階段「不換」 ----------
  const GR = { g: null };
  const script = (_, plan, log) => ({ isHuman: s => s === 0, update() { }, event(e) { log.push(e.k) }, decide: (s, req) => { const g = GR.g; log.push('ask:' + s + ':' + req.t); if (s === 0 && req.t === 'target') return Promise.resolve(plan.target(req)); if (g.S.phase === 'play' || req.t === 'next') { g.dead = true; return Promise.resolve(true) } return Promise.resolve(g.ai(s, req)) } });
  await ok('莊家選「不換」：第二、三階段都略過（沒有第二階段選牌／選牌類、沒有第三階段互換），直接開打；總牌數不變', async () => {
    const log = []; let after1 = null, g; const io = script(null, { target: req => { assert.strictEqual(req.canSkip, true); after1 = g.S.h.map(h => [...h]); return -1 } }, log);
    g = GR.g = new Game({ names: ['A', 'B', 'C', 'D'], io, speed: 0, rng: mulberry(3) }); io.decide = ((orig) => (s, req) => { if (g.S.phase === 'play' && req.t === 'discard') { g.dead = true; return Promise.resolve(null) } return orig(s, req) })(io.decide); g.S.dealer = 0;
    await g.run(); assert(after1, '沒有問到莊家第二階段');
    assert(log.includes('skip2')); assert.strictEqual(log.filter(x => x === 'swap').length, 1, '只有第一階段換過牌');
    assert(!log.some(x => x === 'ask:0:cat'), '不該再問牌類'); assert.strictEqual(g.S.phase, 'play');
    assert.deepStrictEqual(g.S.h.map(h => [...h].sort((a, b) => a - b)), after1.map(h => [...h].sort((a, b) => a - b)), '略過後手牌不變');
    assert.strictEqual(g.S.h.flat().length + g.S.wall.length + g.S.f.flat().length + g.S.d.flat().length, 144) });
  await ok('莊家選對象：第二階段與第三階段照舊進行（共 3 次 swap）', async () => {
    const log = []; let g; const io = script(null, { target: req => req.opts[0] }, log);
    g = GR.g = new Game({ names: ['A', 'B', 'C', 'D'], io, speed: 0, rng: mulberry(3) }); io.decide = ((orig) => (s, req) => { if (s === 0 && req.t === 'cat') { log.push('cat'); return Promise.resolve(1) } if (g.S.phase === 'play' && req.t === 'discard') { g.dead = true; return Promise.resolve(null) } return orig(s, req) })(io.decide);
    await g.run(); assert.strictEqual(log.filter(x => x === 'swap').length, 3); assert(log.includes('cat')); assert(!log.includes('skip2')) });
  await ok('舊版相容（skip2:false）：不問「不換」，回 -1 視為無效答案、照舊選第一位', async () => {
    const log = []; let g, seen = null; const io = script(null, { target: req => { seen = req; return -1 } }, log);
    g = GR.g = new Game({ names: ['A', 'B', 'C', 'D'], io, speed: 0, rng: mulberry(3), skip2: false }); io.decide = ((orig) => (s, req) => { if (s === 0 && req.t === 'cat') return Promise.resolve(0); if (g.S.phase === 'play' && req.t === 'discard') { g.dead = true; return Promise.resolve(null) } return orig(s, req) })(io.decide);
    await g.run(); assert(!seen.canSkip); assert.strictEqual(log.filter(x => x === 'swap').length, 3) });
  await ok('電腦莊家：向聽數 ≤ 2 選不換，否則照常選對象；全電腦對局 200 手都跑得完', async () => {
    const g = mk(); g.S.dealer = 0; const good = [T(0), T(1), T(2), T(9), T(10), T(11), T(18), T(19), T(20), T(3), T(4), T(5), T(12), T(13), T(14), T(27), T(27, 1)];
    g.S.h[0] = good; assert(AI2.handShanten(good) <= 2); assert.strictEqual(g.ai(0, { t: 'target', opts: [1, 2, 3], canSkip: true }), -1);
    g.S.h[0] = [T(0), T(4), T(8), T(10), T(14), T(16), T(20), T(24), T(26), T(27), T(29), T(31), T(33), T(7), T(13), T(22), T(25)]; assert(AI2.handShanten(g.S.h[0]) > 2);
    assert([1, 2, 3].includes(g.ai(0, { t: 'target', opts: [1, 2, 3], canSkip: true }))); assert.notStrictEqual(g.ai(0, { t: 'target', opts: [1, 2, 3] }), -1);
    let skips = 0, swaps = 0, hands = 0; const io = { isHuman: () => false, update() { }, event(e) { if (e.k === 'skip2') skips++; if (e.k === 'swap') swaps++ }, decide: (s, r) => Promise.resolve(h.ai(s, r)) }; const h = new Game({ names: ['a', 'b', 'c', 'd'], io, speed: 0, rng: mulberry(11) });
    const o = h.end.bind(h); h.end = async (...a) => { if (++hands >= 200) h.dead = true; return o(...a) }; await h.run(); assert(skips > 10 && skips < 190, 'skips ' + skips); assert(swaps > 3 * 190 - 2 * skips - 50) });

  // ---------- 胡牌具名台數 ----------
  const endOf = async (g, w, how, from) => { await g.end(w, how, from); return g.S.res };
  const base = (o = {}) => { const g = mk(); Object.assign(g.S, { dealer: 0, nd: 5, call: 1, wall: [T(8, 3), T(17, 3), T(26, 3)], tn: [0, 0, 0, 0], run: 0, rw: 0 }, o); g.io.decide = () => Promise.resolve(true); return g };
  const sum = r => r.items.reduce((p, x) => p + x.t, 0);
  await ok('屁胡：沒有任何牌型台 → 「屁胡 0 台」，只收底（底 + 0×每台）', async () => {
    const g = base(); const S = g.S; S.m[1] = [0, 9, 18].map(t => ({ k: 'p', ids: [T(t, 0), T(t, 1), T(t, 2)], c: 0 })); S.h[1] = [T(2), T(3), T(4), T(15), T(16), T(17), T(27, 0), T(27, 1)]; S.ld = T(2); S.f[1] = [136 + 3];
    const r = await endOf(g, 1, '榮胡', 2); assert.deepStrictEqual(r.items, [{ n: '屁胡', t: 0 }], JSON.stringify(r)); assert.strictEqual(r.tai, 0); assert.strictEqual(r.total, 0); assert.strictEqual(sum(r), 0);
    const C = require('../coins'); const st = C.settleTable([null, 5000, null, null], r, C.TIERS[0]); assert.strictEqual(st.pay, 50); assert.strictEqual(st.tai, 0); assert.strictEqual(st.formula, '50 + 0×20 = 50') });
  await ok('屁胡但胡家是莊家：「屁胡 0 台」＋「莊家 1 台」，共 1 台', async () => {
    const g = base(); const S = g.S; S.m[0] = [0, 9, 18].map(t => ({ k: 'p', ids: [T(t, 0), T(t, 1), T(t, 2)], c: 0 })); S.h[0] = [T(2), T(3), T(4), T(15), T(16), T(17), T(27, 0), T(27, 1)]; S.ld = T(2); S.f[0] = [136 + 3];
    const r = await endOf(g, 0, '榮胡', 2); assert.deepStrictEqual(r.items, [{ n: '屁胡', t: 0 }, { n: '莊家', t: 1 }]); assert.strictEqual(r.total, 1); assert.strictEqual(sum(r), r.total) });
  await ok('八小對 8 台、自摸／門清、莊家 1 台、連莊 2N 台：逐項列出，總和＝總台數', async () => {
    const g = base({ run: 2 }); const S = g.S; S.h[0] = [0, 1, 2, 9, 10, 11, 18, 19].flatMap(t => [T(t, 0), T(t, 1)]); S.h[0].push(T(0, 2)); S.ld = T(0, 2); S.m[0] = [];
    const r = await endOf(g, 0, '自摸'); const f = n => r.items.find(x => x.n === n);
    assert.strictEqual(f('八小對').t, 8); assert(f('門清自摸') || f('自摸')); assert.strictEqual(f('莊家').t, 1); assert.strictEqual(f('連莊2').t, 4); assert.strictEqual(r.dealerTai, 5);
    assert.strictEqual(r.items.slice(-2).map(x => x.n).join(), '莊家,連莊2'); assert.strictEqual(sum(r), r.total); assert.strictEqual(r.total, r.tai + r.dealerTai); assert(!r.items.some(x => x.n === '屁胡')) });
  await ok('八仙過海：「八仙過海 8 台」＋莊家（若有）', async () => { const g = base(); g.S.f[1] = [...Array(8).keys()].map(i => 136 + i); const r = await endOf(g, 1, '八仙過海'); assert.strictEqual(r.items[0].n, '八仙過海'); assert.strictEqual(r.items[0].t, 8); assert.strictEqual(sum(r), r.total); assert.strictEqual(r.total, 9) });
  await ok('流局沒有清單；兩者相符：items 與既有 list／dealerTai 一一對應（隨機 400 手）', async () => {
    let hands = 0, zero = 0, named = 0; const io = { isHuman: () => false, update() { }, event() { }, decide: (s, r) => Promise.resolve(g.ai(s, r)) }; const g = new Game({ names: ['a', 'b', 'c', 'd'], io, speed: 0, rng: mulberry(21) });
    const o = g.end.bind(g); g.end = async (...a) => { const x = await o(...a); const r = g.S.res; hands++; if (r.w >= 0) { assert.strictEqual(sum(r), r.tai + r.dealerTai); assert.strictEqual(r.total, r.tai + r.dealerTai); const L = r.list.map(([t, n]) => n + t).join(); const I = r.items.filter(i => !/^(莊家|連莊\d+|屁胡)$/.test(i.n)).map(i => i.n + i.t).join(); assert.strictEqual(I, L); if (r.tai === 0) { zero++; assert(r.items[0].n === '屁胡' && r.items[0].t === 0) } else { assert(!r.items.some(i => i.n === '屁胡')); named++ } } else assert(!r.items); if (hands >= 400) g.dead = true; return x }; await g.run();
    assert(zero > 5 && named > 50, `zero ${zero} named ${named}`) });
  console.log(`unit v9: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
})();
