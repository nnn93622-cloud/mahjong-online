// 新舊電腦對戰：同一副牌序（同種子）各跑兩次，座位互換（新 AI 坐 0/2 → 再坐 1/3），比較得分、胡牌率、放槍率
// 用法：node tests/duel.js [將數=300]
const { Game } = require('../engine');
const SETS = +process.argv[2] || 300;
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const agg = { 1: { score: 0, hands: 0, wins: 0, zimo: 0, dealIn: 0, tai: 0 }, 2: { score: 0, hands: 0, wins: 0, zimo: 0, dealIn: 0, tai: 0 } };
let draws = 0, total = 0;
async function one(seed, levels) {
  let g; const io = { isHuman: () => false, update() { }, event() { }, decide: (s, req) => Promise.resolve(g.ai(s, req)) };
  g = new Game({ names: ['A', 'B', 'C', 'D'], io, speed: 0, chi: true, rng: mulberry32(seed), aiLevels: levels });
  const orig = g.end.bind(g);
  g.end = async function (w, how, from) {
    const r = await orig(w, how, from), res = g.S.res; total++;
    if (w == null) draws++;
    for (let s = 0; s < 4; s++) {
      const a = agg[levels[s]]; a.hands++; a.score += res.delta[s];
      if (res.w === s) { a.wins++; a.tai += res.tai + (res.dealerTai || 0); if (how === '自摸') a.zimo++ }
      if (res.from === s && res.w >= 0 && res.w !== s) a.dealIn++;
    }
    if (res.setEnd) g.dead = true;
    return r
  };
  await g.run()
}
(async () => {
  const t0 = Date.now();
  for (let i = 0; i < SETS; i++) { const seed = 1000 + i; await one(seed, [2, 1, 2, 1]); await one(seed, [1, 2, 1, 2]) }
  const f = a => ({ avgScorePerHand: +(a.score / a.hands).toFixed(3), winRate: +(a.wins / a.hands * 100).toFixed(2) + '%', zimo: a.zimo, dealInRate: +(a.dealIn / a.hands * 100).toFixed(2) + '%', avgTaiPerWin: +(a.tai / Math.max(1, a.wins)).toFixed(2), totalScore: a.score });
  const out = { sets: SETS * 2, hands: total, drawGames: draws, newAI: f(agg[2]), oldAI: f(agg[1]), ms: Date.now() - t0 };
  console.log(JSON.stringify(out, null, 1));
})();
