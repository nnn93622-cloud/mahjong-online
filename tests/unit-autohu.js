// 聽牌後自動胡：自摸、榮胡、搶槓；未聽維持詢問／逾時過；逾時已聽則胡
'use strict';
const assert = require('assert');
const { Game, win: isWin, tenp, ty } = require('../engine');
const T = (t, k = 0) => t * 4 + k;
let pass = 0, fail = 0;
const ok = async (n, f) => { try { await f(); pass++; console.log('PASS', n) } catch (e) { fail++; console.log('FAIL', n, e.stack.split('\n').slice(0, 4).join(' | ')) } };

// 4 組 123 筒 + 5 萬對 + 8、9 萬（聽 7 萬）
function takeFactory() {
  const used = new Set();
  const take = (t, n = 1) => {
    const ids = [];
    for (let k = 0; k < 4 && ids.length < n; k++) { const id = T(t, k); if (!used.has(id)) { used.add(id); ids.push(id) } }
    if (ids.length < n) throw new Error('tiles ' + t); return ids;
  };
  return take;
}

function tenpai7(take) { return [...take(9, 4), ...take(10, 4), ...take(11, 4), ...take(4, 2), ...take(7, 1), ...take(8, 1)] }
function filler(take, n, avoid) {
  const ids = [];
  for (let t = 0; t < 34 && ids.length < n; t++) {
    if (avoid.has(t)) continue;
    for (let k = 0; k < 4 && ids.length < n; k++) {
      try { ids.push(take(t, 1)[0]) } catch (e) { break }
    }
  }
  if (ids.length < n) throw new Error('filler short ' + ids.length);
  return ids;
}

function mkHuman(humans, evs) {
  const asked = [];
  const box = { g: null };
  const io = {
    isHuman: s => humans.has(s),
    update() { },
    event(e) { evs.push(e) },
    decide: (s, req) => {
      asked.push({ s, t: req.t, hu: !!req.hu, rob: !!req.rob });
      if ((req.t === 'tsumo' || (req.t === 'claim' && req.hu)) && humans.has(s)) {
        return Promise.reject(new Error('不該再問已聽的玩家胡牌 s=' + s + ' t=' + req.t));
      }
      if (req.t === 'discard' && io.discard) return Promise.resolve(io.discard(s, req));
      if (req.t === 'claim') return Promise.resolve(io.claim ? io.claim(s, req) : { a: 'pass' });
      if (req.t === 'kong') return Promise.resolve(-1);
      if (req.t === 'tsumo') return Promise.resolve(false);
      if (req.t === 'next') return Promise.resolve(true);
      return Promise.resolve(box.g.ai(s, req));
    }
  };
  const g = new Game({ names: ['甲', '乙', '丙', '丁'], io, speed: 0, skip2: true });
  box.g = g; g.asked = asked; return g;
}

function bootPlay(g, seats, wall) {
  const S = g.S;
  S.phase = 'play'; S.dealer = 0; S.rw = 0; S.hi = 0; S.run = 0;
  S.wall = wall || []; S.m = [[], [], [], []]; S.d = [[], [], [], []]; S.f = [[], [], [], []];
  S.tn = [0, 0, 0, 0]; S.lk = [0, 0, 0, 0]; S.lkAt = [-1, -1, -1, -1];
  S.nd = 4; S.call = 1; S.kb = 0; S.dw = -1; S.ld = -1; S.lastD = -1; S.lastId = -1; S.cur = -1; S.rv = 0;
  for (let s = 0; s < 4; s++) S.h[s] = seats[s].slice();
}

(async () => {
  await ok('逾時：未聽 → 可胡也過、自摸也過', () => {
    const evs = []; const g = mkHuman(new Set([1]), evs);
    assert.deepStrictEqual(g.timeoutAct(1, { t: 'claim', id: 1, from: 0, hu: 1, pong: 1 }), { a: 'pass' });
    assert.strictEqual(g.timeoutAct(1, { t: 'tsumo' }), false);
  });
  await ok('逾時：已聽且可胡 → 榮胡／搶槓答胡；自摸答是', () => {
    const evs = []; const g = mkHuman(new Set([1]), evs); g.S.lk[1] = 1;
    assert.deepStrictEqual(g.timeoutAct(1, { t: 'claim', id: 1, from: 0, hu: 1 }), { a: 'hu' });
    assert.deepStrictEqual(g.timeoutAct(1, { t: 'claim', id: 1, from: 0, hu: 1, rob: 1 }), { a: 'hu' });
    assert.strictEqual(g.timeoutAct(1, { t: 'tsumo' }), true);
    assert.deepStrictEqual(g.timeoutAct(1, { t: 'claim', id: 1, from: 0, pong: 1 }), { a: 'pass' }, '已聽但不能胡（只有碰）仍過');
  });

  await ok('自摸：已聽摸進胡張，不必按按鈕，送出自動胡牌，局結束為自摸', async () => {
    const evs = []; const g = mkHuman(new Set([0]), evs);
    const take = takeFactory();
    const h0 = tenpai7(take); const win = take(6, 1)[0];
    assert(tenp(h0) && isWin(h0.concat([win])), '手牌應聽 7 萬');
    const avoid = new Set([6, 7, 8, 9, 10, 11, 4]);
    bootPlay(g, [h0.concat([win]), filler(take, 16, avoid), filler(take, 16, avoid), filler(take, 16, avoid)], take(27, 1));
    g.S.lk[0] = 1; g.S.dw = win; g.S.ld = win;
    await g.play(0);
    assert.strictEqual(g.S.phase, 'end');
    assert.strictEqual(g.S.res.how, '自摸');
    assert.strictEqual(g.S.res.w, 0);
    assert(evs.some(e => e.k === 'autohu' && e.seat === 0 && e.t === 'tsumo'), JSON.stringify(evs.map(e => e.k)));
    assert(!g.asked.some(a => a.t === 'tsumo'), '不該詢問自摸');
  });

  await ok('榮胡：已聽，上家打出胡張，自動胡，不必按按鈕；優先序仍由引擎決定', async () => {
    const evs = []; const g = mkHuman(new Set([0]), evs);
    const take = takeFactory();
    const h0 = tenpai7(take); const win = take(6, 1)[0];
    const avoid = new Set([6, 7, 8, 9, 10, 11, 4]);
    const h1 = filler(take, 16, avoid).concat([win]);
    bootPlay(g, [h0, h1, filler(take, 16, avoid), filler(take, 16, avoid)], take(27, 1));
    g.S.lk[0] = 1;
    g.io.discard = s => (s === 1 ? { id: win, ting: false } : { id: g.S.h[s][0], ting: false });
    await g.play(1);
    assert.strictEqual(g.S.res.how, '榮胡');
    assert.strictEqual(g.S.res.w, 0);
    assert.strictEqual(g.S.res.from, 1);
    assert(evs.some(e => e.k === 'autohu' && e.seat === 0 && e.t === 'claim' && !e.rob));
    assert(!g.asked.some(a => a.t === 'claim' && a.s === 0 && a.hu), '不該詢問已聽玩家的榮胡');
  });

  await ok('搶槓：已聽、別人加槓正好是胡張，自動搶槓胡', async () => {
    const evs = []; const g = mkHuman(new Set([0]), evs);
    const take = takeFactory();
    const h0 = tenpai7(take); const pung = take(6, 3); const add = take(6, 1)[0];
    const avoid = new Set([6, 7, 8, 9, 10, 11, 4]);
    bootPlay(g, [h0, filler(take, 16, avoid).concat([add]), filler(take, 16, avoid), filler(take, 16, avoid)]);
    g.S.lk[0] = 1;
    g.S.m[1] = [{ k: 'p', ids: pung, c: 0, from: 2 }];
    const robbed = await g.robKong(1, add);
    assert.strictEqual(robbed, true);
    assert.strictEqual(g.S.res.how, '搶槓');
    assert.strictEqual(g.S.res.w, 0);
    assert.strictEqual(g.S.res.from, 1);
    assert(evs.some(e => e.k === 'autohu' && e.seat === 0 && e.rob));
    assert(!g.asked.some(a => a.hu), '不該詢問搶槓');
  });

  await ok('未聽：可以胡時仍會詢問，不會自動胡', async () => {
    const evs = []; const g = mkHuman(new Set([0]), evs);
    const take = takeFactory();
    const h0 = tenpai7(take); const win = take(6, 1)[0];
    const avoid = new Set([6, 7, 8, 9, 10, 11, 4]);
    bootPlay(g, [h0, filler(take, 16, avoid).concat([win]), filler(take, 16, avoid), filler(take, 16, avoid)]);
    g.S.lk[0] = 0; // 未聽
    let asked = false;
    const orig = g.io.decide;
    g.io.decide = (s, req) => {
      if (s === 0 && req.t === 'claim' && req.hu) { asked = true; return Promise.resolve({ a: 'pass' }) }
      return orig(s, req);
    };
    g.io.discard = s => (s === 1 ? { id: win, ting: false } : { id: g.S.h[s][0], ting: false });
    await g.play(1);
    assert.strictEqual(asked, true, '未聽應詢問是否胡');
    assert(!evs.some(e => e.k === 'autohu'));
    assert.notStrictEqual(g.S.res && g.S.res.how, '榮胡');
  });

  await ok('優先序：兩家都能胡、只有較後家已聽時，仍先問前面可胡的未聽玩家；若他過，已聽的自動胡', async () => {
    const evs = []; const g = mkHuman(new Set([0, 2]), evs);
    const take = takeFactory();
    // 兩家都聽 7 萬：再做一套用剩餘的 123 索 + 對 + 89
    const h0 = tenpai7(take); const win = take(6, 1)[0];
    // 出牌者 1，詢問序 2,3,0：seat 2 未聽可胡，seat 0 已聽在後
    const h2ok = [...take(18, 4), ...take(19, 4), ...take(20, 4), ...take(30, 2), ...take(7, 1), ...take(8, 1)];
    assert(isWin(h2ok.concat([win])), 'seat2 should win on 7萬');
    const avoid = new Set([6, 7, 8, 9, 10, 11, 4, 18, 19, 20, 30]);
    bootPlay(g, [h0, filler(take, 16, avoid).concat([win]), h2ok, filler(take, 16, avoid)]);
    g.S.lk[0] = 1; g.S.lk[2] = 0;
    let asked2 = null;
    const orig = g.io.decide;
    g.io.decide = (s, req) => {
      if (s === 2 && req.t === 'claim' && req.hu) { asked2 = true; return Promise.resolve({ a: 'pass' }) }
      return orig(s, req);
    };
    g.io.discard = s => (s === 1 ? { id: win, ting: false } : { id: g.S.h[s][0], ting: false });
    await g.play(1);
    assert.strictEqual(asked2, true, '未聽的前手（順序在已聽者之前）仍應被問');
    assert.strictEqual(g.S.res.how, '榮胡');
    assert.strictEqual(g.S.res.w, 0, '前手過後由已聽者自動胡');
    assert(evs.some(e => e.k === 'autohu' && e.seat === 0));
  });

  console.log(`unit autohu: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL', e); process.exit(1) });
