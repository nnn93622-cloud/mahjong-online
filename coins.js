'use strict';
// 遊戲幣（純虛擬點數，不能購買、不能兌現）— 只加在既有計分之上，不動任何麻將規則
// 每局結算：既有的每家得失點數 delta（和為 0）× 場館每點幣值；損失最多扣到餘額為 0。
const GUEST_START = 1000, ACCT_START = 5000;
const TIERS = [
  { id: 1, name: '夜市小攤', sub: '巷口加桌，輕鬆打', stake: 5, min: 100, img: 'assets/venues/v1.jpg' },
  { id: 2, name: '河岸茶樓', sub: '泡茶看江，慢慢胡', stake: 20, min: 2000, img: 'assets/venues/v2.jpg' },
  { id: 3, name: '老城會所', sub: '木牆銅燈，老手局', stake: 50, min: 8000, img: 'assets/venues/v3.jpg' },
  { id: 4, name: '雲頂貴賓廳', sub: '高樓夜景，豪客局', stake: 200, min: 30000, img: 'assets/venues/v4.jpg' }
];
const REFILL_BELOW = TIERS[0].min;      // 餘額低於第一級入場門檻（連最低場都進不去）才可領補給
const GUEST_REFILL = GUEST_START;        // 訪客：補回 1000
const ACCT_BONUS = 1000, ACCT_BONUS_MS = 24 * 3600 * 1000; // 會員：每 24 小時可領一次 +1000
const tierOf = id => TIERS.find(t => t.id === (id | 0)) || null;
const need = (bal, t) => Math.max(0, t.min - bal);            // 「差 N」
const canEnter = (bal, t) => !!t && bal >= t.min;
// 單一玩家本局結算：delta 為既有計分（點），回傳實際加減的幣（輸家最多輸到餘額 0）
function settle(bal, delta, t) {
  const raw = (delta | 0) * t.stake, nb = Math.max(0, bal + raw);
  return { raw, applied: nb - bal, bal: nb, capped: raw < 0 && nb - bal !== raw };
}
const canRefill = (bal) => bal < REFILL_BELOW;
module.exports = { GUEST_START, ACCT_START, TIERS, REFILL_BELOW, GUEST_REFILL, ACCT_BONUS, ACCT_BONUS_MS, tierOf, need, canEnter, settle, canRefill };
