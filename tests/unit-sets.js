// 將數與風圈：1 將＝4 個風圈（16 次過莊），2 將＝8 個風圈；清單與結束條件
'use strict';
const assert = require('assert');
const { Game } = require('../engine');

let pass = 0, fail = 0;
const ok = async (n, f) => { try { await f(); pass++; console.log('PASS', n) } catch (e) { fail++; console.log('FAIL', n, e.message) } };

function play(sets) {
  const box = { g: null };
  const io = { isHuman: () => false, update() {}, event() {}, decide: (s, req) => Promise.resolve(req.t === 'next' ? true : box.g.ai(s, req)) };
  const g = new Game({ names: ['甲', '乙', '丙', '丁'], io, speed: 0, sets, quick: true });
  box.g = g;
  const log = [];
  const ask = g.ask.bind(g);
  g.ask = async (s, req) => {
    if (req.t === 'next' && s === 0) log.push({ hand: g.hands, rw: g.S.rw, hi: g.S.hi, dealer: g.S.dealer, setI: g.setI, setEnd: !!(g.S.res && g.S.res.setEnd), lastSet: !!(g.S.res && g.S.res.lastSet) });
    return ask(s, req);
  };
  return g.run().then(() => ({ g, log }));
}

(async () => {
  await ok('1 將：剛好 16 手（4 風圈 × 4 莊），第 16 手才 setEnd＋lastSet，然後結束', async () => {
    const { g, log } = await play(1);
    assert.strictEqual(g.hands, 16);
    assert.strictEqual(g.setI, 1);
    assert.strictEqual(g.done, true);
    assert.strictEqual(log.length, 16);
    const winds = [...new Set(log.map(x => x.rw))];
    assert.deepStrictEqual(winds, [0, 1, 2, 3]);
    assert.strictEqual(log.filter(x => x.rw === 0).length, 4);
    assert.strictEqual(log.filter(x => x.setEnd).length, 1);
    assert.strictEqual(log[15].setEnd, true);
    assert.strictEqual(log[15].lastSet, true);
    assert.ok(log.slice(0, 15).every(x => !x.setEnd && !x.lastSet));
  });
  await ok('2 將：剛好 32 手（8 個風圈），第 16 手 setEnd 但不是最後一將，第 32 手才結束', async () => {
    const { g, log } = await play(2);
    assert.strictEqual(g.hands, 32);
    assert.strictEqual(g.setI, 2);
    assert.strictEqual(g.done, true);
    assert.strictEqual(log.filter(x => x.setEnd).length, 2);
    assert.strictEqual(log[15].setEnd, true);
    assert.strictEqual(log[15].lastSet, false);
    assert.strictEqual(log[15].setI, 1);
    assert.strictEqual(log[16].setI, 2);
    assert.strictEqual(log[16].rw, 0);
    assert.strictEqual(log[31].setEnd, true);
    assert.strictEqual(log[31].lastSet, true);
    assert.strictEqual(log[31].setI, 2);
  });
  await ok('3 將：48 手後結束', async () => {
    const { g, log } = await play(3);
    assert.strictEqual(g.hands, 48);
    assert.strictEqual(g.setI, 3);
    assert.strictEqual(log.filter(x => x.setEnd).length, 3);
    assert.strictEqual(log[47].lastSet, true);
  });
  await ok('nextDeal：16 次非莊自摸會走過東南西北，第 16 次 rw 變成 4（一將結束）', () => {
    const box = { g: null };
    const io = { isHuman: () => false, update() {}, event() {}, decide: () => true };
    const g = new Game({ names: ['甲', '乙', '丙', '丁'], io, speed: 0, sets: 1 });
    box.g = g;
    const seen = [];
    for (let i = 0; i < 16; i++) {
      const w = (g.S.dealer + 1) % 4, nx = g.nextDeal(w);
      seen.push({ ...nx, before: { rw: g.S.rw, dealer: g.S.dealer } });
      Object.assign(g.S, nx);
    }
    assert.strictEqual(seen.filter(x => x.before.rw === 0).length, 4);
    assert.strictEqual(seen[15].rw, 4);
    const res = { setEnd: false }; g.markSet(res, seen[15]);
    assert.strictEqual(res.setEnd, true);
    assert.strictEqual(res.lastSet, true);
  });
  console.log(`unit sets: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL', e); process.exit(1) });
