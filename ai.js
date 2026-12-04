'use strict';
// v4 電腦玩家：向聽數牌效 + 防守（讀聽、現物／筋／字牌見張）+ 吃碰槓評估
// 向聽數演算法：每個花色先列出所有「面子 m／搭子 t／將 h」組合（帕雷托表），再跨花色合併。
// 只使用公開資訊：自己的手牌、各家牌河、明牌副露、喊聽狀態；不偷看別人手牌或牌牆。
const ty = id => id >> 2;
const MAXM = 6;
const NEG = -99;
// 防守參數（經 tests/duel.js 調整）
const P = { W: [5, 15, 50, 100], th: [0, 0, 0.1, 0.4, 0.7, 0.9], gate: 0.2 };
if (process.env.AI_P) Object.assign(P, JSON.parse(process.env.AI_P));

// ===== 單一花色的表：T[h][m] = 在 h(0/1) 個將、m 個面子時，最多可再組成的搭子數 =====
const suitMemo = new Map(), honorMemo = new Map();
function emptyT() { return [Array(MAXM).fill(NEG), Array(MAXM).fill(NEG)] }
function mergeInto(T, U, dm, dt, dh) { // T <- max(T, U shifted)
  for (let h = 0; h + dh < 2; h++) for (let m = 0; m + dm < MAXM; m++) { const v = U[h][m]; if (v === NEG) continue; const nv = v + dt; if (nv > T[h + dh][m + dm]) T[h + dh][m + dm] = nv }
}
function suitTable(c, honor) {
  // c: 長度 9（數牌）或 7（字牌）的張數陣列；以 5 進位為 key 記憶
  let key = 0; for (let i = 0; i < c.length; i++) key = key * 5 + c[i];
  const memo = honor ? honorMemo : suitMemo; const hit = memo.get(key); if (hit) return hit;
  let i = 0; while (i < c.length && !c[i]) i++;
  let T;
  if (i >= c.length) { T = emptyT(); T[0][0] = 0 }
  else {
    T = emptyT();
    // 這張當孤張丟掉
    c[i]--; mergeInto(T, suitTable(c, honor), 0, 0, 0); c[i]++;
    if (c[i] >= 3) { c[i] -= 3; mergeInto(T, suitTable(c, honor), 1, 0, 0); c[i] += 3 }
    if (c[i] >= 2) { c[i] -= 2; const U = suitTable(c, honor); mergeInto(T, U, 0, 1, 0); mergeInto(T, U, 0, 0, 1); c[i] += 2 }
    if (!honor) {
      if (i + 2 < 9 && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; mergeInto(T, suitTable(c, honor), 1, 0, 0); c[i]++; c[i + 1]++; c[i + 2]++ }
      if (i + 1 < 9 && c[i + 1]) { c[i]--; c[i + 1]--; mergeInto(T, suitTable(c, honor), 0, 1, 0); c[i]++; c[i + 1]++ }
      if (i + 2 < 9 && c[i + 2]) { c[i]--; c[i + 2]--; mergeInto(T, suitTable(c, honor), 0, 1, 0); c[i]++; c[i + 2]++ }
    }
  }
  if (memo.size > 150000) memo.clear(); // 上限保護，避免長時間執行記憶體無限成長
  memo.set(key, T); return T
}
function combine(A, B) {
  const T = emptyT();
  for (let ha = 0; ha < 2; ha++) for (let ma = 0; ma < MAXM; ma++) {
    const va = A[ha][ma]; if (va === NEG) continue;
    for (let hb = 0; ha + hb < 2; hb++) for (let mb = 0; ma + mb < MAXM; mb++) {
      const vb = B[hb][mb]; if (vb === NEG) continue; const v = va + vb; if (v > T[ha + hb][ma + mb]) T[ha + hb][ma + mb] = v
    }
  }
  return T
}
// c34：34 種牌的張數；回傳一般型（K 面子 + 1 將）的向聽數。-1 = 已胡，0 = 聽牌
function shanten(c34) {
  let n = 0; for (let i = 0; i < 34; i++) n += c34[i];
  const K = Math.floor(n / 3);
  const T = combine(combine(suitTable(c34.slice(0, 9), false), suitTable(c34.slice(9, 18), false)), combine(suitTable(c34.slice(18, 27), false), suitTable(c34.slice(27, 34), true)));
  let best = 99;
  for (let h = 0; h < 2; h++) for (let m = 0; m < MAXM && m <= K; m++) {
    const t = T[h][m]; if (t === NEG) continue;
    const s = 2 * (K - m) - Math.min(t, K - m) - h; if (s < best) best = s
  }
  // 八小對（門清 17 張：7 對 + 1 刻）：U = 對子數 + (有 3 張以上的奇數張? 1 : 0)，胡牌需 U = 9
  if (n === 16 || n === 17) { let P = 0, o3 = 0; for (let i = 0; i < 34; i++) { P += c34[i] >> 1; if (c34[i] === 3) o3 = 1 } const s = 8 - Math.min(9, P + o3); if (s < best) best = s }
  return best
}
function counts34(ids) { const c = Array(34).fill(0); for (const i of ids) c[ty(i)]++; return c }

// ===== 公開資訊：每種牌已現張數（從 seat 的視角） =====
function visible(S, seat) {
  const v = Array(34).fill(0);
  for (const d of S.d) for (const id of d) v[ty(id)]++;
  S.m.forEach((ms, s) => ms.forEach(m => { if (m.c && s !== seat) return; for (const id of m.ids) v[ty(id)]++ }));
  for (const id of S.h[seat]) v[ty(id)]++;
  return v
}
// 可能有用的進張：手上同花色 ±2，或字牌本身
function relevant(c) {
  const r = [];
  for (let t = 0; t < 34; t++) {
    if (t >= 27) { if (c[t]) r.push(t); continue }
    const lo = t - (t % 9), hi = lo + 8; let ok = false;
    for (let d = -2; d <= 2 && !ok; d++) { const u = t + d; if (u >= lo && u <= hi && c[u]) ok = true }
    if (ok) r.push(t)
  }
  return r
}
// 3n+1 張的手牌：進張數（以未現張數計）
function ukeire(c, vis, s0) {
  if (s0 == null) s0 = shanten(c); let n = 0;
  for (const t of relevant(c)) { const left = 4 - vis[t]; if (left <= 0) continue; c[t]++; if (shanten(c) < s0) n += left; c[t]-- }
  return n
}

// ===== 防守：估計各家威脅與每張牌的危險度 =====
function threat(S, o, me) {
  if (S.lk[o]) return 1;
  const open = S.m[o].filter(m => !m.c).length, wall = S.wall.length;
  let th = P.th[Math.min(5, S.m[o].length)];
  if (open === 0 && S.m[o].length === 0) th = 0;
  if (wall < 40) th += 0.12; if (wall < 20) th += 0.15;
  const nd = S.d[o].length; if (nd >= 10) th += 0.1;
  return Math.min(0.95, th)
}
function lockSafe(S, o) {
  // 喊聽（鎖牌）之後：之後被打出又沒人胡的牌，對他來說一定是安全牌（電腦聽牌必胡；真人可能放過，仍視為很安全）
  const safe = new Set(); const at = S.lkAt ? S.lkAt[o] : -1; if (!(at >= 0) || !S.dh) return safe;
  for (let i = at; i < S.dh.length; i++) safe.add(S.dh[i][1]);
  return safe
}
function dangerOf(S, t, o, vis, mine, safeSets) {
  if (safeSets[o].has(t)) return 0.02;
  const left = 4 - vis[t]; // 不在自己視野中的張數
  const own = S.d[o].some(id => ty(id) === t);
  if (left <= 0) return 0;
  let d;
  if (t >= 27) d = left === 1 ? 0.12 : left === 2 ? 0.35 : 0.5;
  else {
    const r = t % 9; d = (r === 0 || r === 8) ? 0.45 : (r === 1 || r === 7) ? 0.6 : 0.8;
    const dis = x => S.d[o].some(id => ty(id) === x);
    const lo = t - r; let suji = 0, need = 0;
    if (r >= 3) { need++; if (dis(t - 3)) suji++ } if (r <= 5) { need++; if (dis(t + 3)) suji++ }
    if (need && suji === need) d *= 0.4; else if (suji) d *= 0.7;
    if (left === 1) d *= 0.6;
    // 對手明牌全在一門（做一色）
    const ms = S.m[o].filter(m => !m.c); if (ms.length >= 2) {
      const cats = new Set(ms.map(m => { const u = ty(m.ids[0]); return u < 27 ? (u / 9 | 0) : 3 }));
      if (cats.size === 1 || (cats.size === 2 && cats.has(3))) { const cs = [...cats].find(x => x !== 3); if (cs != null) d *= ((t / 9 | 0) === cs ? 1.5 : 0.45) }
    }
  }
  if (own) d *= 0.5;
  return d
}
function dangerTable(S, seat, vis) {
  const opp = [1, 2, 3].map(k => (seat + k) % 4), th = opp.map(o => threat(S, o, seat));
  const safeSets = []; opp.forEach(o => safeSets[o] = lockSafe(S, o));
  const D = Array(34).fill(0); let maxTh = 0;
  opp.forEach((o, i) => { if (th[i] > maxTh) maxTh = th[i] });
  for (let t = 0; t < 34; t++) { let s = 0; opp.forEach((o, i) => { if (th[i] > 0) s += th[i] * dangerOf(S, t, o, vis, null, safeSets) }); D[t] = s }
  return { D, maxTh }
}

// ===== 手牌價值小加分（同分時用）：留役牌對子、先丟孤張字牌／么九 =====
function keepBonus(S, seat, t, c) {
  let b = 0;
  if (t >= 27) {
    const D = S.dealer, sw = 27 + ((seat - D + 4) % 4), rw = 27 + S.rw, yak = t >= 31 || t === sw || t === rw;
    if (c[t] >= 2) b += yak ? 3 : 1; else b -= yak ? 0.2 : 1;
  } else { const r = t % 9; if (c[t] === 1) { if (r === 0 || r === 8) b -= 0.6; else if (r === 1 || r === 7) b -= 0.3 } }
  return b
}

// 從 hand 中選一張打出（考慮牌效與防守）；defense=false 時只看牌效（換牌階段用）
function chooseDiscard(S, seat, hand, defense = true) {
  const c = counts34(hand), vis = visible(S, seat);
  const types = []; for (let t = 0; t < 34; t++) if (c[t]) types.push(t);
  const ev = types.map(t => { c[t]--; const s = shanten(c), u = ukeire(c, vis, s); c[t]++; return { t, s, u } });
  const sMin = Math.min(...ev.map(e => e.s));
  let dt = null; if (defense) dt = dangerTable(S, seat, vis);
  // 防守權重：自己越接近聽牌越敢衝
  let W = 0;
  if (dt && dt.maxTh > P.gate) W = P.W[Math.max(0, Math.min(3, sMin))];
  let best = null, bs = -1e9;
  for (const e of ev) {
    let sc = -(e.s - sMin) * 45 + e.u - keepBonus(S, seat, e.t, c);
    if (W) sc -= W * dt.D[e.t];
    if (sc > bs) { bs = sc; best = e.t }
  }
  // 同種牌中挑一張實體牌
  return hand.find(x => ty(x) === best)
}

function handShanten(hand) { return shanten(counts34(hand)) }
// 吃／碰之後還要打一張：回傳打完後的最佳向聽
function afterCall(hand, remove) {
  const rest = hand.filter(x => !remove.includes(x)), c = counts34(rest); let b = 99;
  for (let t = 0; t < 34; t++) if (c[t]) { c[t]--; const s = shanten(c); if (s < b) b = s; c[t]++ }
  return b
}
function isYakuhai(S, seat, t) { return t >= 31 || t === 27 + S.rw || t === 27 + ((seat - S.dealer + 4) % 4) }

function decide(g, seat, req) {
  const S = g.S, h = S.h[seat];
  switch (req.t) {
    case 'pick': return pick4(S, seat, req.c);
    case 'target': {
      // 選手上牌最多的對象沒有意義（看不到），隨機即可；但牌類選自己最多的花色，換回來比較可能有用
      return req.opts[g.rng() * req.opts.length | 0];
    }
    case 'cat': {
      const c = [0, 0, 0, 0]; h.forEach(id => { const t = ty(id); c[t < 27 ? (t / 9 | 0) : 3]++ });
      let bi = 0; for (let i = 1; i < 3; i++) if (c[i] > c[bi]) bi = i; return bi
    }
    case 'tsumo': return true;
    case 'kong': {
      const s0 = handShanten(h);
      for (let i = 0; i < req.opts.length; i++) {
        const o = req.opts[i];
        if (o.k === 'a') { const rest = h.filter(x => ty(x) !== o.t); if (shanten(counts34(rest)) <= s0) return i }
        else { // 加槓：拿掉一張不會變差，且沒有明顯被搶槓風險
          const id = h.find(x => ty(x) === o.t), rest = h.filter(x => x !== id);
          if (shanten(counts34(rest)) <= s0) { const vis = visible(S, seat), dt = dangerTable(S, seat, vis); if (dt.D[o.t] < 0.25) return i }
        }
      }
      return -1
    }
    case 'discard': return { id: chooseDiscard(S, seat, h, !(g.aiLevels && g.aiLevels[seat] === 3)), ting: false };
    case 'claim': {
      if (req.hu) return { a: 'hu' };
      const tt = ty(req.id), s0 = handShanten(h), vis = visible(S, seat);
      const dt = dangerTable(S, seat, vis), scared = dt.maxTh >= 0.8 && s0 >= 2;
      if (req.kong) {
        const three = h.filter(x => ty(x) === tt).slice(0, 3), rest = h.filter(x => !three.includes(x));
        if (!scared && shanten(counts34(rest)) <= s0) return { a: 'kong' }
      }
      if (req.pong) {
        const two = h.filter(x => ty(x) === tt).slice(0, 2), s1 = afterCall(h, two);
        if (s1 < s0 && !scared) return { a: 'pong' };
        if (s1 <= s0 && isYakuhai(S, seat, tt)) return { a: 'pong' };
      }
      if (req.chi && req.chi.length && !scared) {
        let bi = -1, bsv = s0;
        req.chi.forEach((two, i) => { const s1 = afterCall(h, two); if (s1 < bsv) { bsv = s1; bi = i } });
        // 吃牌會失去門清：太早（還差很多）就不吃
        if (bi >= 0 && bsv <= 2) return { a: 'chi', i: bi };
      }
      return { a: 'pass' };
    }
    case 'next': return true;
  }
  return null
}
// 換牌：挑 4 張最不需要的；c 指定牌類時須先交出該類（min(4, 持有數)）
function pick4(S, seat, c) {
  const h = S.h[seat].slice(), out = [];
  const cat = id => { const t = ty(id); return t < 27 ? (t / 9 | 0) : 3 };
  const need = c == null ? 0 : Math.min(4, h.filter(x => cat(x) === c).length);
  let pool = h.slice();
  for (let k = 0; k < 4; k++) {
    const mustCat = k < need;
    const cand = mustCat ? pool.filter(x => cat(x) === c) : (c == null ? pool : pool.filter(x => cat(x) !== c || need >= 4));
    const use = cand.length ? cand : pool;
    // 在候選中選拿掉後牌效最好的
    const cc = counts34(pool); let best = null, bs = -1e9; const vis = Array(34).fill(0);
    pool.forEach(id => vis[ty(id)]++);
    const seen = new Set();
    for (const id of use) {
      const t = ty(id); if (seen.has(t)) continue; seen.add(t);
      cc[t]--; const s = shanten(cc); const sc = -s * 45 + (s <= 3 ? ukeire(cc, vis, s) : 0) - keepBonus(S, seat, t, cc); cc[t]++;
      if (sc > bs) { bs = sc; best = id }
    }
    out.push(best); pool = pool.filter(x => x !== best);
  }
  return out
}

module.exports = { shanten, counts34, ukeire, visible, dangerTable, dangerOf, chooseDiscard, decide, pick4, handShanten, suitTable };
