// 同一組種子：改版前的引擎（tests/fixtures/engine-before-v9.js）vs 現在的引擎（關掉「莊家可不換」，其餘不變）
// 每一手的牌型清單、台數、莊家台、輸贏分數、結局都必須完全一樣；新增的具名清單（items）總和必須等於總台數
const assert = require("assert"); const N = +process.env.SEEDED_N || 60;
const Old = require('./fixtures/engine-before-v9'), New = require('../engine');
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
async function run(Eng, seed, N, extra) {
  const out = []; const io = { isHuman: () => false, update() { }, event() { }, decide: (s, r) => Promise.resolve(g.ai(s, r)) };
  const g = new Eng.Game({ names: ['a', 'b', 'c', 'd'], io, speed: 0, rng: mulberry(seed), ...extra });
  const o = g.end.bind(g); g.end = async (...a) => { const x = await o(...a), r = g.S.res; out.push({ w: r.w, how: r.how, from: r.from, tai: r.tai, dealerTai: r.dealerTai, list: JSON.stringify(r.list), delta: r.delta.join(), sc: g.S.sc.join(), items: r.items }); if (out.length >= N) g.dead = true; return x };
  await g.run(); return out
}
(async () => {
  let hands = 0, wins = 0, zero = 0; const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  for (const sd of seeds) {
    const A = await run(Old, sd, N), B = await run(New, sd, N, { skip2: false });
    assert.strictEqual(A.length, B.length);
    A.forEach((a, i) => {
      const b = B[i]; for (const k of ['w', 'how', 'from', 'tai', 'dealerTai', 'list', 'delta', 'sc']) assert.strictEqual(String(b[k]), String(a[k]), `seed ${sd} hand ${i} ${k}: ${a[k]} -> ${b[k]}`);
      hands++; if (a.w >= 0) { wins++; const sum = b.items.reduce((p, x) => p + x.t, 0); assert.strictEqual(sum, a.tai + a.dealerTai, `seed ${sd} hand ${i} items sum`); if (a.tai === 0) { zero++; assert.strictEqual(b.items[0].n, '屁胡') } }
    })
  }
  console.log(`seeded compare: ${hands} hands (${wins} wins, ${zero} 屁胡) over ${seeds.length} seeds — 牌型/台數/莊家台/輸贏分數 與改版前完全相同；具名清單總和＝總台數`); process.exit(0)
})().catch(e => { console.log('FAIL', e.message); process.exit(1) });
