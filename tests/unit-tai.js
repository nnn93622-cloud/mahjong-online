// 新規則台數單元測試：手工組牌，直接呼叫引擎 taiOf / end / draw / robKong
const assert = require('assert');
const { Game } = require('../engine');
const T = (t, k = 0) => t * 4 + k;               // 牌型 t 的第 k 張
const F = i => 136 + i;                            // 花牌 i：0春1夏2秋3冬4梅5蘭6菊7竹
const mk = (o = {}) => {
  const io = { decide: (s, r) => Promise.resolve(g.ai(s, r)), update() { }, event(e) { (g.evs = g.evs || []).push(e) }, isHuman: () => false };
  const g = new Game({ names: ['A', 'B', 'C', 'D'], io, speed: 0 });
  Object.assign(g.S, { dealer: 0, nd: 5, call: 1, wall: Array(20).fill(0).map((_, i) => T(0, 0) + 0 * i), tn: [0, 0, 0, 0] }, o);
  g.S.wall = o.wall || [T(8, 3), T(17, 3), T(26, 3)];
  return g;
};
const names = r => r.l.map(x => x[1]);
const has = (r, n, v) => { const x = r.l.find(q => q[1] === n); assert(x, `missing ${n} in ${JSON.stringify(r.l)}`); if (v != null) assert.strictEqual(x[0], v, n) };
const not = (r, n) => assert(!r.l.some(q => q[1].startsWith(n)), `unexpected ${n} in ${JSON.stringify(r.l)}`);
let pass = 0; const ok = (name, f) => Promise.resolve().then(f).then(() => { pass++; console.log('PASS', name) });
(async () => {
  // 1) 三元牌：中刻（明碰）1台
  await ok('三元牌 中刻 1台', () => {
    const g = mk(); const S = g.S;
    S.h[1] = [T(0), T(1), T(2), T(3), T(4), T(5), T(9), T(10), T(11), T(12), T(13), T(14), T(18, 0), T(18, 1)];
    S.m[1] = [{ k: 'p', ids: [T(31, 0), T(31, 1), T(31, 2)], c: 0 }]; S.ld = T(18, 1);
    const r = g.taiOf(1, '自摸'); has(r, '三元牌【中】', 1); not(r, '小三元'); not(r, '大三元');
  });
  await ok('三元牌 中刻+發槓 各1台=2', () => {
    const g = mk(); const S = g.S;
    S.h[1] = [T(0), T(1), T(2), T(3), T(4), T(5), T(9), T(10), T(11), T(18, 0), T(18, 1)];
    S.m[1] = [{ k: 'p', ids: [T(31, 0), T(31, 1), T(31, 2)], c: 0 }, { k: 'k', ids: [T(32, 0), T(32, 1), T(32, 2), T(32, 3)], c: 0 }]; S.ld = T(18, 1);
    const r = g.taiOf(1, '自摸'); has(r, '三元牌【中】', 1); has(r, '三元牌【發】', 1);
  });
  await ok('小三元 4台，不另計三元牌', () => {
    const g = mk(); const S = g.S;
    S.h[1] = [T(0), T(1), T(2), T(3), T(4), T(5), T(9), T(10), T(11), T(33, 0), T(33, 1)];
    S.m[1] = [{ k: 'p', ids: [T(31, 0), T(31, 1), T(31, 2)], c: 0 }, { k: 'p', ids: [T(32, 0), T(32, 1), T(32, 2)], c: 0 }]; S.ld = T(33, 1);
    const r = g.taiOf(1, '自摸'); has(r, '小三元', 4); not(r, '三元牌'); not(r, '大三元');
  });
  await ok('大三元 8台，不另計三元牌', () => {
    const g = mk(); const S = g.S;
    S.h[1] = [T(0), T(1), T(2), T(3), T(4), T(5), T(18, 0), T(18, 1)];
    S.m[1] = [31, 32, 33].map(t => ({ k: 'p', ids: [T(t, 0), T(t, 1), T(t, 2)], c: 0 })); S.ld = T(18, 1);
    const r = g.taiOf(1, '自摸'); has(r, '大三元', 8); not(r, '三元牌'); not(r, '小三元');
  });
  // 2) 花牌台數
  const plain = g => { const S = g.S; S.h[2] = [T(0), T(1), T(2), T(3), T(4), T(5), T(9), T(10), T(11), T(12), T(13), T(14), T(19), T(20), T(21), T(18, 0), T(18, 1)]; S.m[2] = []; S.ld = T(21) };
  await ok('正花：西家(座位2,莊0) 秋+菊 各1台；非正花不計', () => {
    const g = mk(); plain(g); g.S.f[2] = [F(2), F(6), F(0)];
    const r = g.taiOf(2, '自摸'); has(r, '正花【秋】', 1); has(r, '正花【菊】', 1); not(r, '正花【春】'); not(r, '無字無花');
  });
  await ok('正花依莊家位置換算門風', () => {
    const g = mk({ dealer: 2 }); plain(g); g.S.f[2] = [F(0), F(2)];   // 莊家=東 → 春
    const r = g.taiOf(2, '自摸'); has(r, '正花【春】', 1); not(r, '正花【秋】');
  });
  await ok('花槓 春夏秋冬 2台（含正花不另計）', () => {
    const g = mk(); plain(g); g.S.f[2] = [F(0), F(1), F(2), F(3)];
    const r = g.taiOf(2, '自摸'); has(r, '花槓（春夏秋冬）', 2); not(r, '正花');
  });
  await ok('花槓 梅蘭菊竹 2台 + 另一組正花 1台', () => {
    const g = mk(); plain(g); g.S.f[2] = [F(4), F(5), F(6), F(7), F(2)];
    const r = g.taiOf(2, '自摸'); has(r, '花槓（梅蘭菊竹）', 2); has(r, '正花【秋】', 1);
  });
  await ok('無字無花：無花才算；有花不算', () => {
    const g = mk(); plain(g); assert(names(g.taiOf(2, '自摸')).includes('無字無花'));
    g.S.f[2] = [F(1)]; assert(!names(g.taiOf(2, '自摸')).includes('無字無花'));
  });
  await ok('平胡須無花', () => {
    const g = mk(); const S = g.S;
    S.h[2] = [T(0), T(1), T(2), T(3), T(4), T(5), T(9), T(10), T(11), T(12), T(13), T(14), T(19), T(20), T(21), T(18, 0), T(18, 1)]; S.ld = T(21);
    S.m[2] = []; assert(names(g.taiOf(2, '榮胡')).includes('平胡'), JSON.stringify(g.taiOf(2, '榮胡')));
    S.f[2] = [F(5)]; assert(!names(g.taiOf(2, '榮胡')).includes('平胡'));
  });
  // 八仙過海：摸到第 8 張花直接胡，8台，三家付
  await ok('八仙過海 8台 三家付', async () => {
    const g = mk(); const S = g.S; S.f[1] = [F(0), F(1), F(2), F(3), F(4), F(5), F(6)]; S.wall = [T(5), F(7)]; S.h[1] = [T(1)];
    const r = await g.draw(1, false); assert.strictEqual(r, -2);
    assert.strictEqual(S.res.how, '八仙過海'); assert.strictEqual(S.res.w, 1); assert.strictEqual(S.res.tai, 8);
    // 莊家(0) 付 base1+8+莊1=10，其他各 9
    assert.deepStrictEqual(S.res.delta, [-10, 28, -9, -9]); assert.strictEqual(S.res.delta.reduce((a, b) => a + b), 0);
  });
  await ok('七搶一 8台 由摸到第8張的人付（放槍倍數）', async () => {
    const g = mk(); const S = g.S; S.f[3] = [F(0), F(1), F(2), F(3), F(4), F(5), F(6)]; S.wall = [T(5), F(7)]; S.h[2] = [T(1)];
    const r = await g.draw(2, false); assert.strictEqual(r, -2);
    assert.strictEqual(S.res.how, '七搶一'); assert.strictEqual(S.res.w, 3); assert.strictEqual(S.res.from, 2); assert.strictEqual(S.res.tai, 8);
    assert.deepStrictEqual(S.res.delta, [0, 0, -18, 18]);
  });
  await ok('連續補花：補到的又是花繼續從牌尾補', async () => {
    const g = mk(); const S = g.S; S.wall = [F(1), F(2), T(7, 1), T(9, 0)]; S.h[0] = [];
    const r = await g.draw(0, false);     // 牌頭(pop)=T(9) 不是花
    assert.strictEqual(r, T(9, 0));
    const g2 = mk(); g2.S.wall = [F(1), T(7, 1), F(2)]; g2.S.h[0] = [];
    const r2 = await g2.draw(0, false);   // pop F(2) → 牌尾 shift F(1) → shift T(7,1)
    assert.strictEqual(r2, T(7, 1)); assert.deepStrictEqual(g2.S.f[0], [F(2), F(1)]); assert.strictEqual(g2.S.wall.length, 0);
  });
  // 3) 搶槓
  await ok('搶槓：加槓的牌被搶胡 +1台，槓取消，加槓者付', async () => {
    const g = mk(); const S = g.S;
    S.m[0] = [{ k: 'p', ids: [T(4, 0), T(4, 1), T(4, 2)], c: 0 }]; S.h[0] = [T(4, 3), T(20), T(21)];
    // 座位1 等 3-6萬 中的 5萬(t=4)：手牌 3萬4萬(t=2,3) + 其餘完成
    S.h[1] = [T(2), T(3), T(9), T(10), T(11), T(12), T(13), T(14), T(19, 0), T(20, 0), T(21, 0), T(27, 0), T(27, 1), T(27, 2), T(30, 0), T(30, 1)];
    const ok2 = await g.robKong(0, T(4, 3)); assert(ok2);
    assert.strictEqual(S.res.how, '搶槓'); assert.strictEqual(S.res.w, 1); assert.strictEqual(S.res.from, 0);
    has({ l: S.res.list }, '搶槓', 1);
    assert.strictEqual(S.m[0][0].k, 'p'); assert.strictEqual(S.m[0][0].ids.length, 3); assert(!S.h[0].includes(T(4, 3)));
    assert(S.res.delta[0] < 0 && S.res.delta[2] === 0 && S.res.delta[3] === 0);
  });
  await ok('搶槓：沒人能胡則不成立', async () => {
    const g = mk(); const S = g.S; S.h[1] = [T(0)]; S.h[2] = [T(9)]; S.h[3] = [T(18)];
    assert.strictEqual(await g.robKong(0, T(4, 3)), false); assert.strictEqual(S.res, null);
  });
  await ok('暗槓不可搶：play 中暗槓不呼叫 robKong', () => {
    const src = require('fs').readFileSync(require.resolve('../engine'), 'utf8');
    assert(/o\.k === 'j' && await this\.robKong/.test(src));
  });
  console.log(`unit tests: ${pass} passed, 0 failed`);
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1) });
