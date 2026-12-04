// v4 電腦 AI 單元測試：向聽數、牌效、防守、吃碰槓判斷、換牌合法性
const assert = require('assert');
const AI = require('../ai'), E = require('../engine');
let pass = 0, fail = 0;
const ok = (n, f) => { try { f(); pass++; console.log('PASS', n) } catch (e) { fail++; console.log('FAIL', n, e.message) } };
const T = (t, k = 0) => t * 4 + k; // 牌種 → id
const H = ts => { const used = {}; return ts.map(t => { used[t] = (used[t] || 0); return T(t, used[t]++) }) };
const S0 = () => ({ h: [[], [], [], []], m: [[], [], [], []], d: [[], [], [], []], wall: Array(60).fill(0), dealer: 0, rw: 0, lk: [0, 0, 0, 0], dh: [], lkAt: [-1, -1, -1, -1] });

ok('向聽數：胡牌 -1、聽牌 0、一向聽 1', () => {
  assert.strictEqual(AI.shanten(AI.counts34(H([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 27, 27]))), -1);
  assert.strictEqual(AI.shanten(AI.counts34(H([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 27]))), 0);
  assert.strictEqual(AI.shanten(AI.counts34(H([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 20, 27]))), 1);
});
ok('向聽數：八小對聽牌', () => { assert.strictEqual(AI.shanten(AI.counts34(H([0, 0, 2, 2, 4, 4, 6, 6, 9, 9, 11, 11, 27, 27, 31, 31]))), 0) });
ok('向聽數與 engine.win / tenp 一致（隨機 20000 手）', () => {
  let bad = 0;
  for (let i = 0; i < 20000; i++) {
    const deck = [...Array(136).keys()].sort(() => Math.random() - .5), n = [16, 17, 13, 14, 10, 11][i % 6], h = deck.slice(0, n), s = AI.shanten(AI.counts34(h));
    if (n % 3 === 2 ? E.win(h) !== (s === -1) : E.tenp(h) !== (s === 0)) bad++;
  }
  // 隨機牌很少聽牌，另外用「胡牌拿掉一張」測聽牌
  for (let i = 0; i < 3000; i++) { const h = H([0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 5, 6, 7, 31, 31]); const x = h.splice(i % 17, 1); if (AI.shanten(AI.counts34(h)) !== 0) bad++ }
  assert.strictEqual(bad, 0);
});
ok('牌效：先打孤張字牌，不拆搭子', () => {
  const S = S0(); S.h[1] = H([0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 18, 19, 20, 21, 30, 23]);
  const id = AI.chooseDiscard(S, 1, S.h[1], false); assert.strictEqual(E.ty(id), 30, 'discarded ' + E.ty(id));
});
ok('聽牌時選進張最多的打法', () => {
  const S = S0(); // 打 8 萬 → 聽 3-6 萬（兩面）；打 3 萬 → 單吊/嵌張較差
  S.h[1] = H([0, 1, 2, 3, 4, 9, 10, 11, 12, 13, 14, 18, 19, 20, 27, 27, 7]);
  const id = AI.chooseDiscard(S, 1, S.h[1], true); assert.strictEqual(E.ty(id), 7);
});
ok('防守：對手喊聽後，一向聽以上改打安全牌（喊聽後打過的牌）', () => {
  const S = S0(); S.lk[2] = 1; S.lkAt[2] = 0; S.dh = [[3, 15], [0, 15]]; S.d[3] = [T(15, 0)]; S.d[0] = [T(15, 1)];
  // 自己兩向聽、手上有 15（五筒）一張：應該打 15（對聽牌者百分之百安全）
  S.h[1] = H([0, 1, 4, 5, 9, 13, 18, 22, 24, 15, 27, 28, 29, 31, 32, 33, 3]);
  const s0 = AI.shanten(AI.counts34(S.h[1])); assert(s0 >= 2, 'shanten ' + s0);
  const id = AI.chooseDiscard(S, 1, S.h[1], true); assert.strictEqual(E.ty(id), 15, 'discarded ' + E.ty(id));
});
ok('碰：能前進才碰；役牌對子直接碰', () => {
  const g = { S: S0(), rng: Math.random, aiLevels: [2, 2, 2, 2] }; const S = g.S;
  S.h[1] = H([31, 31, 0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 20, 25]);
  assert.strictEqual(AI.decide(g, 1, { t: 'claim', id: T(31, 2), from: 0, pong: 1 }).a, 'pong');
  // 碰了能從一向聽進到聽牌 → 碰
  S.h[1] = H([0, 0, 1, 2, 3, 4, 9, 10, 11, 12, 13, 14, 18, 19, 20, 33]);
  assert.strictEqual(AI.decide(g, 1, { t: 'claim', id: T(0, 3), from: 0, pong: 1 }).a, 'pong');
  // 已經兩面聽牌，碰 22（非役牌）不會更好 → 不碰
  S.h[1] = H([0, 1, 2, 9, 10, 11, 12, 13, 14, 18, 19, 20, 22, 22, 24, 25]);
  assert.strictEqual(AI.decide(g, 1, { t: 'claim', id: T(22, 3), from: 0, pong: 1 }).a, 'pass');
});
ok('胡一定胡、自摸一定摸', () => {
  const g = { S: S0(), rng: Math.random, aiLevels: [2, 2, 2, 2] };
  assert.strictEqual(AI.decide(g, 1, { t: 'claim', hu: 1, pong: 1, id: 0, from: 0 }).a, 'hu'); assert.strictEqual(AI.decide(g, 1, { t: 'tsumo' }), true);
});
ok('換牌：挑出的 4 張符合指定牌類規則（隨機 3000 次）', () => {
  for (let i = 0; i < 3000; i++) {
    const S = S0(), deck = [...Array(136).keys()].sort(() => Math.random() - .5); S.h[1] = deck.slice(0, 16);
    const c = i % 5 === 4 ? null : i % 4, sel = AI.pick4(S, 1, c);
    assert(E.okSel(S.h[1], sel, c), 'bad pick ' + c + ' ' + sel);
  }
});
console.log(`unit ai: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
