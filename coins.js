'use strict';
// 遊戲幣（純虛擬點數，不能購買、不能兌現）— 只加在既有計分之上，不動任何麻將規則
//
// 台數：直接用本局引擎已經算出的台（res.tai + 莊家／連莊台 res.dealerTai），
// 不做換算、也不另定台型。見 TAI_FROM_ENGINE。
//
// 應付＝底 + 台數 × 每台。例：夜市小攤 50/20、糊 8 台 → 50 + 8×20 = 210。
// 放槍（榮胡、搶槓、七搶一）：放槍者（或被搶槓／補到第 8 張花的人）付這一筆給胡家。
// 自摸（自摸、槓上開花、八仙過海）：其餘三家各付同一筆給胡家。
// 流局：幣不動。輸家最多輸到餘額 0；胡家實收＝各家實際付得出的加總。
// 電腦沒有錢包，視為付得起（真人對電腦胡仍可拿到全額）。
const TAI_FROM_ENGINE = true;
const GUEST_START = 1000, ACCT_START = 5000;
const TIERS = [
  { id: 1, name: '夜市小攤', sub: '巷口加桌，輕鬆打', base: 50, tai: 20, min: 200, img: 'assets/venues/v1.jpg' },
  { id: 2, name: '河岸茶樓', sub: '泡茶看江，慢慢胡', base: 100, tai: 50, min: 2000, img: 'assets/venues/v2.jpg' },
  { id: 3, name: '老城會所', sub: '木牆銅燈，老手局', base: 500, tai: 100, min: 10000, img: 'assets/venues/v3.jpg' },
  { id: 4, name: '雲頂貴賓廳', sub: '高樓夜景，豪客局', base: 1000, tai: 200, min: 30000, img: 'assets/venues/v4.jpg' }
];
// 每晚 12 點（台北時間）自動補足：餘額低於 1000 的人補到剛好 1000；高於 1000 不動。
// 伺服器可能休眠，所以「第一次讀到錢包時」會依「上次補足的台北日期」補做（懶補），醒著時另有定時工作。
const DAILY_FLOOR = 1000, TZ_OFFSET_MS = 8 * 3600 * 1000;
const MIN_ENTRY = TIERS[0].min; // 低於這個數連最低場都進不去（要等補足）
const taipeiDay = ms => new Date(ms + TZ_OFFSET_MS).toISOString().slice(0, 10); // 'YYYY-MM-DD'（台北）
const msToNextMidnight = ms => { const d = new Date(ms + TZ_OFFSET_MS); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - (ms + TZ_OFFSET_MS) };
// 純計算：lastDay 為上次補足的台北日期（空＝從沒補過）。同一天只會補一次（冪等）。
function dailyTopUp(coins, lastDay, today) {
  if (lastDay === today) return { coins, day: today, topped: false };
  return coins < DAILY_FLOOR ? { coins: DAILY_FLOOR, day: today, topped: true } : { coins, day: today, topped: false };
}
const tierOf = id => TIERS.find(t => t.id === (id | 0)) || null;
const need = (bal, t) => Math.max(0, t.min - bal);
const canEnter = (bal, t) => !!t && bal >= t.min;
const taiOf = res => TAI_FROM_ENGINE ? (res.tai | 0) + (res.dealerTai | 0) : 0;
const payOf = (t, taiN) => t.base + (taiN | 0) * t.tai;
const isRon = how => how === '榮胡' || how === '搶槓' || how === '七搶一';

// bals[s] 為該座位目前餘額；電腦／無錢包傳 null（視為付得起、不記錢包）
// res 用引擎既有結算：{ w, how, from, tai, dealerTai }（w < 0 或 流局 → 幣不動）
function settleTable(bals, res, t) {
  const draw = res == null || res.w == null || res.w < 0 || res.how === '流局';
  const tai = draw ? 0 : taiOf(res);
  const pay = draw ? 0 : payOf(t, tai);
  const raw = [0, 0, 0, 0], applied = [0, 0, 0, 0], capped = [false, false, false, false];
  const howKind = draw ? 'draw' : isRon(res.how) ? 'ron' : 'tsumo';
  const payers = [];
  if (!draw) {
    const list = howKind === 'ron' ? [res.from] : [0, 1, 2, 3].filter(s => s !== res.w);
    for (const p of list) {
      raw[p] -= pay; raw[res.w] += pay;
      let act = pay;
      if (bals[p] != null && bals[p] < pay) { act = Math.max(0, bals[p]); capped[p] = act !== pay }
      applied[p] -= act; applied[res.w] += act;
      payers.push({ s: p, raw: -pay, applied: -act, capped: capped[p] });
    }
  }
  const balsAfter = bals.map((b, i) => b == null ? null : b + applied[i]);
  return { tai, dealerTai: draw ? 0 : (res.dealerTai | 0), pay, base: t.base, perTai: t.tai, howKind, how: draw ? '流局' : res.how, w: draw ? -1 : res.w, from: draw ? -1 : (res.from ?? -1), raw, applied, capped, balsAfter, payers, formula: `${t.base} + ${tai}×${t.tai} = ${pay}` };
}

module.exports = { TAI_FROM_ENGINE, GUEST_START, ACCT_START, TIERS, DAILY_FLOOR, MIN_ENTRY, taipeiDay, msToNextMidnight, dailyTopUp, tierOf, need, canEnter, taiOf, payOf, isRon, settleTable };
