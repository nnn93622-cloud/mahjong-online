'use strict';
// 台灣16張「美式換牌」麻將 — 伺服器權威規則引擎
// 規則移植自原版 src/mahjong-server/public/index.html（三階段換牌、碰/槓/胡、聽牌鎖牌、台數表）
// 新增：吃牌（僅下家、可由房主關閉）。修正：碰/吃後不再誤判為自摸。
// v3 新增：8 張花牌（共144張，id 136-143 = 春夏秋冬梅蘭菊竹）、補花（含開局與連續補花，從牌尾補）、
//   正花／花槓／八仙過海／七搶一、三元牌（每組中發白刻/槓 1 台，大小三元不另計）、搶槓（加槓時可搶，+1台）。
const SKIP_SHANTEN = 2; // 電腦莊家第二階段：向聽數 ≤ 這個值就選「不換」
const CFG = { base: 1, ronMult: 2, seeWind: false };
const AI2 = require('./ai');
const CATN = ['萬子', '筒子', '條子', '字牌'];
const ty = id => id >> 2, cat = t => t < 9 ? 0 : t < 18 ? 1 : t < 27 ? 2 : 3;
const FN = '春夏秋冬梅蘭菊竹', isF = id => id >= 136, fname = id => FN[id - 136];
const tname = t => t < 27 ? '一二三四五六七八九'[t % 9] + '萬筒條'[t / 9 | 0] : '東南西北中發白'[t - 27];

function counts(ids) { const c = Array(34).fill(0); ids.forEach(i => c[ty(i)]++); return c }
function mel(c, i) {
  while (i < 34 && !c[i]) i++; if (i >= 34) return true;
  if (c[i] >= 3) { c[i] -= 3; const r = mel(c, i); c[i] += 3; if (r) return true }
  if (i < 27 && i % 9 < 7 && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; const r = mel(c, i); c[i]++; c[i + 1]++; c[i + 2]++; if (r) return true }
  return false
}
const pairs8 = c => { let o = 0; for (const n of c) { if (n === 1) return false; if (n & 1) o++ } return o === 1 };
function win(ids) {
  if (ids.length % 3 !== 2) return false; const c = counts(ids); if (ids.length === 17 && pairs8(c)) return true;
  for (let i = 0; i < 34; i++) if (c[i] >= 2) { c[i] -= 2; const r = mel(c, 0); c[i] += 2; if (r) return true } return false
}
function okSel(hand, sel, c) {
  if (!Array.isArray(sel) || sel.length !== 4 || new Set(sel).size !== 4 || !sel.every(x => hand.includes(x))) return false;
  if (c == null) return true; const k = hand.filter(x => cat(ty(x)) === c).length;
  return sel.filter(x => cat(ty(x)) === c).length === Math.min(4, k)
}
const tenp = h => h.length % 3 === 1 && [...Array(34).keys()].some(i => win([...h, i * 4]));
function decs(c) {
  const o = [], ss = []; const go = (i, p) => {
    while (i < 34 && !c[i]) i++;
    if (i >= 34) { if (p != null) o.push({ p, s: ss.map(x => x.slice()) }); return }
    if (c[i] >= 3) { c[i] -= 3; ss.push([i, 'k']); go(i, p); ss.pop(); c[i] += 3 }
    if (i < 27 && i % 9 < 7 && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; ss.push([i, 's']); go(i, p); ss.pop(); c[i]++; c[i + 1]++; c[i + 2]++ }
    if (p == null && c[i] >= 2) { c[i] -= 2; go(i, i); c[i] += 2 }
  };
  go(0, null); return o
}
// 吃：回傳可用的兩張組合 [[idA,idB],...]
function chiOpts(hand, tt) {
  if (tt >= 27) return [];
  const r = tt % 9, o = [], find = t => hand.find(x => ty(x) === t);
  for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
    if (r + a < 0 || r + b > 8) continue;
    const x = find(tt + a), y = find(tt + b); if (x != null && y != null) o.push([x, y])
  }
  return o
}

class Aborted extends Error { }

class Game {
  // io: { decide(seat, req) -> Promise<answer>, update(), event(ev), isHuman(seat) }
  constructor(o) {
    this.io = o.io; this.speed = o.speed ?? 1; this.chi = o.chi !== false; this.skip2 = o.skip2 !== false; this.rng = o.rng || Math.random; this.aiLevels = o.aiLevels || [2, 2, 2, 2];
    this.dead = false; this.hands = 0;
    this.sets = Math.max(0, o.sets | 0); // 0＝不限將數（場館）；1–3＝打完指定將數後結束
    this.setI = 1; this.done = false; this.quick = !!o.quick; // quick 只給測試：每手直接讓下家自摸，用來數風圈
    this.S = {
      h: [[], [], [], []], m: [[], [], [], []], d: [[], [], [], []], wall: [], dealer: 0, rw: 0, hi: 0, run: 0, nd: 0, call: 0, ld: -1, kb: 0,
      tn: [0, 0, 0, 0], lk: [0, 0, 0, 0], dw: -1, sc: [0, 0, 0, 0], names: o.names.slice(), cur: -1, lastD: -1, lastId: -1, rv: 0,
      phase: 'idle', msg: '', res: null, sel: [0, 0, 0, 0], xinfo: null, f: [[], [], [], []], dh: [], lkAt: [-1, -1, -1, -1]
    };
  }
  chk() { if (this.dead) throw new Aborted('aborted') }
  async sleep(ms) { this.chk(); if (this.speed) await new Promise(r => setTimeout(r, ms * this.speed)); this.chk() }
  canAutoHu(seat, req) { return !!(this.S.lk[seat] && (req.t === 'tsumo' || (req.t === 'claim' && req.hu))) }
  autoHuAns(req) { return req.t === 'tsumo' ? true : { a: 'hu' } }
  async ask(seat, req) {
    this.chk();
    if (this.canAutoHu(seat, req)) { this.ev({ k: 'autohu', seat, t: req.t, rob: !!req.rob, id: req.id }); return this.autoHuAns(req) }
    const v = await this.io.decide(seat, req); this.chk(); return v
  }
  upd() { this.io.update && this.io.update() }
  ev(e) { this.io.event && this.io.event(e) }
  msg(m) { this.S.msg = m; this.upd() }
  hum(s) { return !!(this.io.isHuman && this.io.isHuman(s)) }

  // ===== AI =====
  persona(seat) { return seat === 0 ? 3 : seat }
  val(seat, hand, id) {
    const p = this.persona(seat), S = this.S, c = counts(hand), t = ty(id); let v = (c[t] - 1) * (p === 1 ? 4 : 3);
    if (t < 27) { const r = t % 9; for (const d of [-2, -1, 1, 2]) if (r + d >= 0 && r + d < 9) v += c[t + d] * (Math.abs(d) === 1 ? (p === 2 ? 2.6 : 2) : 1) }
    if (p === 3) v -= S.d.flat().filter(x => ty(x) === t).length * .7;
    return v + this.rng() * (p === 2 ? .4 : .8)
  }
  // v4：預設使用 ai.js（向聽數牌效＋防守）；aiLevels[seat] === 1 時使用舊版（供模擬對戰比較）
  aiPick(seat, c) { return this.aiLevels[seat] === 1 ? this.aiPickV1(seat, c) : AI2.pick4(this.S, seat, c) }
  aiDiscard(t) { return this.aiLevels[t] === 1 ? this.aiDiscardV1(t) : AI2.chooseDiscard(this.S, t, this.S.h[t], true) }
  ai(seat, req) {
    // 第二階段莊家可選「不換」（req.canSkip）。電腦莊家：手牌已經很好（向聽數 ≤ SKIP_SHANTEN）就不換，避免拆掉好牌；否則照原本的方式選對象
    if (req.t === 'target' && req.canSkip && this.aiSkip2(seat)) return -1;
    return this.aiLevels[seat] === 1 ? this.aiV1(seat, req) : AI2.decide(this, seat, req)
  }
  aiSkip2(seat) { return AI2.handShanten(this.S.h[seat]) <= SKIP_SHANTEN }
  // ===== 逾時自動出牌（真人 ≥ 2 位時每步 15 秒；超過就由伺服器代做「最安全」的動作）=====
  // 打牌：剛摸進的牌（沒有就打最右邊的牌）；吃碰槓胡：不要（pass），但已聽且可胡則自動胡；暗槓／加槓：不槓；自摸：不胡，已聽則自動胡；
  // 換牌：交出最孤立的 4 張；莊家第二階段：不換；選牌類：照電腦的建議。
  timeoutAct(seat, req) {
    const S = this.S, h = S.h[seat];
    switch (req.t) {
      case 'discard': {
        if (S.cur === seat && S.dw >= 0 && h.includes(S.dw)) return { id: S.dw, ting: false };
        const r = [...h].sort((a, b) => ty(a) - ty(b) || a - b); return { id: r[r.length - 1], ting: false }
      }
      case 'claim': return (req.hu && S.lk[seat]) ? { a: 'hu' } : { a: 'pass' };
      case 'kong': return -1;
      case 'tsumo': return !!S.lk[seat];
      case 'pick': return this.isolatedPick(seat, req.c);
      case 'target': return req.canSkip ? -1 : req.opts[0];
      default: return this.ai(seat, req)
    }
  }
  // 最孤立的 4 張：同牌／相鄰（±1、±2 同花色）越少越孤立；若莊家指定了牌類 c，該類牌（最多 4 張）必須先交出
  isolatedPick(seat, c) {
    const h = this.S.h[seat], cn = counts(h), sc = id => { const t = ty(id); let v = (cn[t] - 1) * 3; if (t < 27) { const k = t % 9; for (const [d, w] of [[-2, 1], [-1, 2], [1, 2], [2, 1]]) { const q = k + d; if (q >= 0 && q < 9) v += cn[t + d] * w } } return v };
    const a = [...h].sort((x, y) => sc(x) - sc(y) || x - y);
    let pick; if (c == null) pick = a.slice(0, 4); else { const must = a.filter(x => cat(ty(x)) === c).slice(0, 4); pick = [...must, ...a.filter(x => !must.includes(x)).slice(0, 4 - must.length)] }
    return okSel(h, pick, c) ? pick : this.aiPick(seat, c)
  }
  aiPickV1(seat, c) {
    const h = this.S.h[seat], s = [...h].sort((a, b) => this.val(seat, h, a) - this.val(seat, h, b));
    if (c == null) return s.slice(0, 4); const must = s.filter(x => cat(ty(x)) === c);
    if (must.length >= 4) return must.slice(0, 4);
    return [...must, ...s.filter(x => !must.includes(x)).slice(0, 4 - must.length)]
  }
  aiDiscardV1(t) {
    const h = this.S.h[t], seen = new Set(); let best = null, bw = 0, bv = 1e9;
    for (const x of h) {
      const k = ty(x); if (seen.has(k)) continue; seen.add(k); const rest = h.filter(y => y !== x);
      if (rest.length % 3 !== 1) continue; let w = 0; for (let i = 0; i < 34; i++) if (win([...rest, i * 4])) w++;
      if (w) { const v = this.val(t, h, x); if (w > bw || (w === bw && v < bv)) { best = x; bw = w; bv = v } }
    }
    return best != null ? best : h.reduce((m, x) => this.val(t, h, x) < this.val(t, h, m) ? x : m, h[0])
  }
  aiV1(seat, req) {
    const S = this.S;
    switch (req.t) {
      case 'pick': return this.aiPickV1(seat, req.c);
      case 'target': return req.opts[this.rng() * req.opts.length | 0];
      case 'cat': return this.rng() * 4 | 0;
      case 'tsumo': return true;
      case 'kong': return 0;
      case 'discard': return { id: this.aiDiscardV1(seat), ting: false };
      case 'claim': {
        if (req.hu) return { a: 'hu' };
        if (req.kong) return { a: 'kong' };
        if (req.pong && (ty(req.id) >= 27 || this.rng() < .35)) return { a: 'pong' };
        if (req.chi && req.chi.length && this.rng() < .25) return { a: 'chi', i: 0 };
        return { a: 'pass' };
      }
      case 'next': return true;
    }
    return null
  }

  kongOpts(t) {
    const S = this.S, c = counts(S.h[t]), o = [];
    for (let i = 0; i < 34; i++) if (c[i] === 4) o.push({ k: 'a', t: i, l: '暗槓 ' + tname(i) });
    S.m[t].forEach(m => { if (m.k === 'p' && c[ty(m.ids[0])] >= 1) o.push({ k: 'j', t: ty(m.ids[0]), l: '加槓 ' + tname(ty(m.ids[0])) }) }); return o
  }
  exchange(pairs) {
    const S = this.S, all = S.h.flat().length;
    pairs.forEach(p => { S.h[p.f] = S.h[p.f].filter(x => !p.ids.includes(x)) });
    pairs.forEach(p => S.h[p.t].push(...p.ids));
    if (S.h.flat().length !== all || new Set(S.h.flat()).size !== all) throw new Error('牌數錯誤')
  }
  async pick(seat, c, title) {
    for (let i = 0; i < 3; i++) {
      const v = await this.ask(seat, { t: 'pick', c, title });
      if (okSel(this.S.h[seat], v, c)) { this.S.sel[seat] = 1; this.upd(); return v }
    }
    this.S.sel[seat] = 1; return this.aiPick(seat, c)
  }

  // ===== 花牌 =====
  // 亮出一張花；若因此成立八仙過海／七搶一則直接結束本局並回傳 true
  async reveal(s, id) {
    const S = this.S; S.f[s].push(id); this.ev({ k: 'flower', seat: s, id }); this.msg(`${S.names[s]} 補花【${fname(id)}】`); await this.sleep(300);
    if (S.f[s].length === 8) { await this.end(s, '八仙過海'); return true }
    const o = [0, 1, 2, 3].find(q => q !== s && S.f[q].length === 7);
    if (o != null) { await this.end(o, '七搶一', s); return true }
    return false
  }
  // 摸一張牌（back=true 從牌尾），遇花亮出並從牌尾補；回傳牌 id，-1 = 牌摸完，-2 = 花牌直接胡牌已結束
  async draw(t, back) {
    const S = this.S;
    for (; ;) {
      if (!S.wall.length) return -1;
      const id = back ? S.wall.shift() : S.wall.pop();
      if (!isF(id)) { S.h[t].push(id); S.ld = id; S.dw = id; return id }
      if (await this.reveal(t, id)) return -2;
      back = true
    }
  }
  async dealFlowers(D) {
    const S = this.S; let any = false;
    for (let k = 0; k < 4; k++) {
      const s = (D + k) % 4, fl = S.h[s].filter(isF); if (!fl.length) continue; any = true;
      S.h[s] = S.h[s].filter(x => !isF(x));
      for (const f of fl) if (await this.reveal(s, f)) return true;
      for (let i = 0; i < fl.length; i++) { const r = await this.draw(s, true); if (r === -2) return true; if (r === -1) throw new Error('牌牆不足') }
    }
    if (any) { this.msg('補花完成'); await this.sleep(400) }
    return false
  }
  // 搶槓：t 加槓 id 時，其他家可胡這張就可搶（暗槓不可搶）
  async robKong(t, id) {
    const S = this.S, order = [1, 2, 3].map(k => (t + k) % 4), cand = order.filter(s => win([...S.h[s], id]));
    if (!cand.length) return false;
    const req = { t: 'claim', id, from: t, hu: 1, rob: 1 };
    const ans = [];
    for (const s of cand) {
      if (!this.hum(s)) ans.push(this.ai(s, req));
      else if (this.canAutoHu(s, req)) ans.push(await this.ask(s, req)); // ask() 會自動胡並送 autohu，不必再問後面的人也能先記入
      else ans.push(null);
    }
    const firstHu = ans.findIndex(a => a && a.a === 'hu');
    const need = cand.map((s, i) => i).filter(i => ans[i] == null && this.hum(cand[i]) && (firstHu < 0 || i < firstHu));
    const got = await Promise.all(need.map(i => this.ask(cand[i], req)));
    need.forEach((i, j) => ans[i] = got[j]);
    const k = cand.findIndex((s, i) => ans[i] && ans[i].a === 'hu'); if (k < 0) return false;
    const s = cand[k]; S.h[t] = S.h[t].filter(x => x !== id); S.h[s].push(id); S.ld = id;
    this.ev({ k: 'claim', seat: s, a: 'hu', id }); await this.end(s, '搶槓', t); return true
  }

  // 胡家／流局之後的莊、圈、將：莊家胡或流局則連莊；否則過莊，同一圈 4 位莊家打完就進下一風圈；4 個風圈＝1 將
  nextDeal(w) {
    const S = this.S, nx = { run: S.run, dealer: S.dealer, hi: S.hi, rw: S.rw };
    if (w == null || w === S.dealer) nx.run++;
    else { nx.run = 0; nx.dealer = (S.dealer + 1) % 4; if (++nx.hi > 3) { nx.hi = 0; nx.rw++ } }
    return nx
  }
  markSet(res, nx) {
    res.setI = this.setI; res.sets = this.sets;
    if (nx.rw > 3) { res.setEnd = true; res.final = this.S.sc.slice(); res.champ = this.S.sc.indexOf(Math.max(...this.S.sc)); res.lastSet = !!(this.sets && this.setI >= this.sets) }
  }

  async run() {
    try { for (; ;) { await this.round(); if (this.done) break } }
    catch (e) { if (!(e instanceof Aborted)) throw e }
  }

  async round() {
    const S = this.S;
    if (this.done) return;
    if (S.rw > 3) { this.setI++; S.rw = 0; S.hi = 0; S.dealer = 0; S.run = 0; S.sc = [0, 0, 0, 0] }
    if (this.quick) { // 測試用：不發牌、不打牌，直接下家自摸過莊，16 手＝1 將
      const w = (S.dealer + 1) % 4, nx = this.nextDeal(w);
      this.hands++; S.phase = 'end'; S.rv = 1; S.cur = -1;
      S.res = { w, how: '自摸', from: -1, tai: 0, list: [], items: [{ n: '屁胡', t: 0 }], total: 0, dealerTai: 0, delta: [0, 0, 0, 0], setEnd: false, lastSet: false, winTile: -1 };
      this.markSet(S.res, nx); this.msg(`${S.names[w]} 自摸！`);
      this.ev({ k: 'win', seat: w, how: '自摸' });
      await Promise.all([0, 1, 2, 3].map(s => this.ask(s, { t: 'next' })));
      Object.assign(S, nx); if (S.res.lastSet) this.done = true; return
    }
    const deck = [...Array(144).keys()];
    for (let i = 143; i > 0; i--) { const j = this.rng() * (i + 1) | 0;[deck[i], deck[j]] = [deck[j], deck[i]] }
    for (let s = 0; s < 4; s++) { S.h[s] = deck.splice(0, s === S.dealer ? 17 : 16); S.m[s] = []; S.d[s] = [] }
    Object.assign(S, { wall: deck, nd: 0, call: 0, ld: -1, kb: 0, tn: [0, 0, 0, 0], lk: [0, 0, 0, 0], dw: -1, rv: 0, lastD: -1, lastId: -1, cur: -1, res: null, phase: 'x1', sel: [0, 0, 0, 0], xinfo: null, f: [[], [], [], []], dh: [], lkAt: [-1, -1, -1, -1] });
    this.ev({ k: 'deal' });
    // 開局補花（莊家起依序，補進的若又是花則繼續補）
    if (await this.dealFlowers(S.dealer)) return;
    S.ld = -1; S.dw = -1;
    // 階段一
    this.msg('【第一階段】每人選4張牌交給下家');
    const sel = await Promise.all([0, 1, 2, 3].map(s => this.pick(s, null, '【第一階段】選4張交給下家')));
    this.exchange(sel.map((ids, s) => ({ f: s, t: (s + 1) % 4, ids })));
    S.sel = [0, 0, 0, 0]; this.ev({ k: 'swap' }); this.msg('第一階段完成。'); await this.sleep(800);
    // 階段二
    const D = S.dealer; S.phase = 'x2';
    this.msg(`【第二階段】莊家（${S.names[D]}）選擇交換對象與牌類`);
    const others = [1, 2, 3].map(k => (D + k) % 4);
    let T = await this.ask(D, { t: 'target', opts: others, canSkip: this.skip2 });
    if (this.skip2 && T === -1) { // 莊家選「不換」：第二階段略過。第三階段是「另外兩家沿用第二階段指定的牌類互換」，沒有指定牌類就沒有第三階段，所以一併略過（只有第一階段是強制換牌）
      S.xinfo = null; S.sel = [0, 0, 0, 0]; this.ev({ k: 'skip2' });
      this.msg(`【第二階段】莊家（${S.names[D]}）選擇「不換牌」，第二、三階段略過`); await this.sleep(1400);
      S.phase = 'play'; this.msg('換牌完成，開始打牌！'); await this.sleep(800);
      return this.play(D)
    }
    if (!others.includes(T)) T = others[0];
    let C = await this.ask(D, { t: 'cat', tgt: T }); if (![0, 1, 2, 3].includes(C)) C = 0;
    S.xinfo = { T, C };
    this.msg(`【第二階段】莊家（${S.names[D]}）指定 ${S.names[T]}，牌類：${CATN[C]}`); await this.sleep(1000);
    const [a, b] = await Promise.all([this.pick(D, null, `【第二階段】你是莊家，選4張交給${S.names[T]}`), this.pick(T, C, `【第二階段】莊家指定你交出「${CATN[C]}」`)]);
    this.exchange([{ f: D, t: T, ids: a }, { f: T, t: D, ids: b }]); S.sel = [0, 0, 0, 0]; this.ev({ k: 'swap' }); this.upd(); await this.sleep(500);
    // 階段三
    S.phase = 'x3';
    const O = [0, 1, 2, 3].filter(s => s !== D && s !== T);
    this.msg(`【第三階段】${S.names[O[0]]} 與 ${S.names[O[1]]} 沿用「${CATN[C]}」互換`); await this.sleep(1000);
    const [x, y] = await Promise.all([this.pick(O[0], C, `【第三階段】與${S.names[O[1]]}互換，須交出「${CATN[C]}」`), this.pick(O[1], C, `【第三階段】與${S.names[O[0]]}互換，須交出「${CATN[C]}」`)]);
    this.exchange([{ f: O[0], t: O[1], ids: x }, { f: O[1], t: O[0], ids: y }]); S.sel = [0, 0, 0, 0]; S.xinfo = null; this.ev({ k: 'swap' });
    S.phase = 'play'; this.msg('換牌完成，開始打牌！'); await this.sleep(800);
    return this.play(D)
  }

  async play(D) {
    const S = this.S;
    let t = D, skip = true, noTsumo = false;
    for (; ;) {
      if (!skip) { S.kb = 0; S.cur = t; const r = await this.draw(t, false); if (r === -1) return this.end(null); if (r === -2) return; this.ev({ k: 'draw', seat: t }) }
      const chkT = !noTsumo; skip = false; noTsumo = false; S.cur = t; this.msg(`輪到 ${S.names[t]}`);
      if (chkT && win(S.h[t])) { if (await this.ask(t, { t: 'tsumo' })) return this.end(t, '自摸') }
      for (; ;) {
        const os = S.lk[t] ? [] : this.kongOpts(t); if (!os.length) break;
        const oi = await this.ask(t, { t: 'kong', opts: os.map(o => ({ k: o.k, t: o.t, l: o.l })) });
        const o = (typeof oi === 'number' && oi >= 0) ? os[oi] : null; if (!o) break;
        if (o.k === 'j' && await this.robKong(t, S.h[t].find(x => ty(x) === o.t))) return;
        if (o.k === 'a') { const four = S.h[t].filter(x => ty(x) === o.t); S.h[t] = S.h[t].filter(x => ty(x) !== o.t); S.m[t].push({ k: 'k', ids: four, c: 1 }) }
        else { const i = S.h[t].find(x => ty(x) === o.t); S.h[t] = S.h[t].filter(x => x !== i); const m = S.m[t].find(m => m.k === 'p' && ty(m.ids[0]) === o.t); m.ids.push(i); m.k = 'k' }
        this.ev({ k: 'claim', seat: t, a: 'kong' });
        S.kb = 1; S.call = 1; { const r = await this.draw(t, true); if (r === -1) return this.end(null); if (r === -2) return } this.upd();
        if (win(S.h[t]) && await this.ask(t, { t: 'tsumo', kb: 1 })) return this.end(t, '自摸')
      }
      let id, dec = false; const lk = S.lk[t] && S.ld >= 0 && S.h[t].includes(S.ld);
      if (lk) { this.msg(S.names[t] + '：聽牌中，自動打出摸進的牌'); await this.sleep(700); id = S.ld }
      else {
        const canT = !S.lk[t] && S.h[t].some(x => tenp(S.h[t].filter(y => y !== x)));
        const r = await this.ask(t, { t: 'discard', canTing: canT });
        id = r && r.id; dec = !!(r && r.ting) && canT;
        if (!S.h[t].includes(id) || (dec && !tenp(S.h[t].filter(y => y !== id)))) { id = this.aiDiscard(t); dec = false }
      }
      const wasHum = this.hum(t);
      const wasLk = S.lk[t]; S.h[t] = S.h[t].filter(x => x !== id); S.d[t].push(id); S.dh.push([t, ty(id)]); S.lastD = t; S.lastId = id; S.nd++; S.dw = -1; if (dec) S.lk[t] = 1;
      if ((!wasHum || dec) && !S.call && S.nd <= 8 && !S.tn[t] && tenp(S.h[t])) { S.tn[t] = S.nd === 1 && t === S.dealer ? 2 : 1; S.lk[t] = 1 }
      if (!wasLk && S.lk[t]) S.lkAt[t] = S.dh.length // 喊聽後才打出的牌（且沒人胡）對他是安全牌，給電腦防守用
      this.ev({ k: 'discard', seat: t, id, ting: !!S.lk[t] && (dec || S.tn[t] > 0) }); this.upd();
      // 吃碰槓胡（同時詢問，優先序：胡 > 碰/槓 > 吃；同級依出牌後順位）
      const tt = ty(id), order = [1, 2, 3].map(k => (t + k) % 4), reqs = {};
      for (const s of order) {
        const o = { t: 'claim', id, from: t };
        let any = false;
        if (win([...S.h[s], id])) { o.hu = 1; any = true }
        if (!S.lk[s]) {
          const same = S.h[s].filter(x => ty(x) === tt);
          if (same.length >= 2) { o.pong = 1; any = true } if (same.length >= 3) { o.kong = 1; any = true }
          if (this.chi && s === order[0]) { const c = chiOpts(S.h[s], tt); if (c.length) { o.chi = c; any = true } }
        }
        if (any) reqs[s] = o
      }
      const cand = order.filter(s => reqs[s]);
      if (cand.length) {
        const rank = a => !a ? 0 : a.a === 'hu' ? 3 : (a.a === 'pong' || a.a === 'kong') ? 2 : a.a === 'chi' ? 1 : 0;
        const maxR = r => r.hu ? 3 : (r.pong || r.kong) ? 2 : r.chi ? 1 : 0;
        const ans = {};
        for (const s of cand) {
          if (!this.hum(s)) ans[s] = this.ai(s, reqs[s]);
          else if (this.canAutoHu(s, reqs[s])) ans[s] = await this.ask(s, reqs[s]); // 已聽：自動胡，讓後面的 need 過濾能尊重優先序
        }
        // 只詢問有可能改變結果的真人
        const need = cand.filter(s => this.hum(s) && ans[s] == null && !cand.some(q => ans[q] && (rank(ans[q]) > maxR(reqs[s]) || (rank(ans[q]) === maxR(reqs[s]) && order.indexOf(q) < order.indexOf(s)))));
        const got = await Promise.all(need.map(s => this.ask(s, reqs[s])));
        need.forEach((s, i) => ans[s] = got[i]);
        let best = null;
        for (const s of cand) {
          const a = ans[s]; if (!a) continue; const r = reqs[s];
          const ok = (a.a === 'hu' && r.hu) || (a.a === 'pong' && r.pong) || (a.a === 'kong' && r.kong) || (a.a === 'chi' && r.chi && r.chi[a.i | 0]);
          if (!ok) continue;
          if (!best || rank(a) > rank(ans[best])) best = s;
        }
        if (best != null) {
          const s = best, a = ans[s];
          if (a.a === 'hu') { S.h[s].push(id); S.ld = id; S.d[t].pop(); this.ev({ k: 'claim', seat: s, a: 'hu', id }); return this.end(s, '榮胡', t) }
          S.d[t].pop(); S.call = 1;
          if (a.a === 'chi') {
            const two = reqs[s].chi[a.i | 0]; S.h[s] = S.h[s].filter(x => !two.includes(x));
            S.m[s].push({ k: 's', ids: [id, ...two].sort((p, q) => ty(p) - ty(q)), c: 0, from: t }); noTsumo = true
          } else {
            const same = S.h[s].filter(x => ty(x) === tt), two = same.slice(0, a.a === 'kong' ? 3 : 2);
            S.h[s] = S.h[s].filter(x => !two.includes(x)); S.m[s].push({ k: a.a === 'kong' ? 'k' : 'p', ids: [id, ...two], c: 0, from: t });
            if (a.a === 'kong') { this.ev({ k: 'claim', seat: s, a: 'kong', id }); S.cur = s; const r = await this.draw(s, true); if (r === -1) return this.end(null); if (r === -2) return; S.kb = 1 }
            else noTsumo = true
          }
          if (a.a !== 'kong') this.ev({ k: 'claim', seat: s, a: a.a, id });
          S.lastD = -1; t = s; skip = true; this.upd(); await this.sleep(400); continue
        }
      }
      t = (t + 1) % 4
    }
  }

  taiOf(w, how) {
    const S = this.S, h = S.h[w], ms = S.m[w], wt = S.ld >= 0 ? ty(S.ld) : -1, ron = how !== '自摸', ts = !ron, D = S.dealer, F = S.f[w].map(x => x - 136), sw = (w - D + 4) % 4;
    const T = [...h, ...ms.flatMap(m => m.ids)].map(ty), hon = T.some(t => t >= 27), su = new Set(T.filter(t => t < 27).map(cat)).size, cl = ms.every(m => m.c), L = [], A = (n, x) => L.push([n, x]);
    if (cl && ts) A(3, '門清自摸'); else { if (ts) A(1, '自摸'); if (cl) A(1, '門清') }
    if (S.kb && ts) A(1, '槓上開花');
    if (!S.wall.length && how !== '搶槓') A(1, ts ? '海底撈月' : '河底撈魚');
    if (how === '搶槓') A(1, '搶槓');
    // 花牌：正花每張 1 台；同一組四張齊全為花槓 2 台（該組正花已含在內，不另計）
    for (const g of [0, 4]) { const n = [0, 1, 2, 3].filter(k => F.includes(g + k)).length; if (n === 4) A(2, g ? '花槓（梅蘭菊竹）' : '花槓（春夏秋冬）'); else if (F.includes(g + sw)) A(1, '正花【' + FN[g + sw] + '】') }
    if (ron && h.length === 2 && ms.every(m => !m.c)) A(2, '全求人');
    if (!hon && !F.length) A(2, '無字無花'); if (h.length === 17 && pairs8(counts(h))) A(8, '八小對'); if (!S.call && S.tn[w]) A(S.tn[w] === 2 ? 8 : 4, S.tn[w] === 2 ? '天聽' : '地聽');
    if (su === 0) A(16, '字一色'); else if (su === 1) hon ? A(4, '混一色') : A(8, '清一色');
    if (!S.call) { if (ts && w === D && S.nd === 0) A(24, '天胡'); else if (w !== D && ((ts && S.nd < 4) || (how === '榮胡' && S.nd === 1))) A(16, '地胡') }
    let best = [0, []]; const pre = h.filter(x => x !== S.ld); let nw = 0; if (S.ld >= 0) for (let t = 0; t < 34; t++) if (win([...pre, t * 4])) nw++;
    for (const d of decs(counts(h))) {
      const l = [], a = (n, x) => l.push([n, x]),
        s = [...d.s.map(x => [x[0], x[1], ron && x[1] === 'k' && x[0] === wt ? 0 : 1]), ...ms.map(m => m.k === 's' ? [Math.min(...m.ids.map(ty)), 's', 0] : [ty(m.ids[0]), 'k', m.c ? 1 : 0])],
        ks = s.filter(x => x[1] === 'k'), bk = ks.filter(x => x[2]).length, wi = ks.map(x => x[0]).filter(t => t >= 27 && t < 31), dr = ks.filter(x => x[0] > 30).length;
      if (nw !== 1) { } else if (d.p === wt) a(1, '單吊');
      else if (d.s.some(x => x[1] === 's' && ((x[0] % 9 === 0 && wt === x[0] + 2) || (x[0] % 9 === 6 && wt === x[0])))) a(1, '邊張');
      else if (d.s.some(x => x[1] === 's' && wt === x[0] + 1)) a(1, '中洞');
      if (!ts && !ms.length && d.s.every(x => x[1] === 's') && d.p < 27 && nw > 1 && !F.length) a(2, '平胡');
      if (ks.length === 5) a(4, '碰碰胡');
      if (bk >= 5) a(8, '五暗刻'); else if (bk === 4) a(5, '四暗刻'); else if (bk === 3) a(2, '三暗刻');
      // 三元牌：每組中/發/白刻子或槓 1 台；成立大三元(8)／小三元(4)時已含三元台，不另計
      if (dr === 3) a(8, '大三元'); else if (dr === 2 && d.p > 30) a(4, '小三元'); else ks.filter(x => x[0] > 30).forEach(x => a(1, '三元牌【' + tname(x[0]) + '】'));
      if (wi.length === 4) a(16, '大四喜'); else if (wi.length === 3 && d.p >= 27 && d.p < 31) a(8, '小四喜');
      if (CFG.seeWind) { if (wi.length) a(wi.length, '見風見台') }
      else { if (wi.includes(27 + S.rw)) a(1, '圈風'); if (wi.includes(27 + ((w - D + 4) % 4))) a(1, '門風') }
      const tot = l.reduce((p, q) => p + q[0], 0); if (tot > best[0]) best = [tot, l]
    }
    return { t: L.reduce((p, q) => p + q[0], 0) + best[0], l: [...L, ...best[1]] }
  }

  async end(w, how, from) {
    const S = this.S; S.rv = 1; S.cur = -1; this.hands++; const D = S.dealer; const d = [0, 0, 0, 0];
    const inst = how === '八仙過海' || how === '七搶一';
    const res = { w: w ?? -1, how: how || '流局', from: from ?? -1, tai: 0, list: [], dealerTai: 0, delta: d, setEnd: false, winTile: w != null && !inst ? S.ld : -1 };
    if (w != null) {
      // 八仙過海＝三家各付（同自摸）；七搶一＝補到第8張花的人付（同放槍）；兩者皆 8 台
      const { t, l } = inst ? { t: 8, l: [[8, how]] } : this.taiOf(w, how), ron = how === '榮胡' || how === '搶槓' || how === '七搶一', x = S.run > 0 ? 2 * S.run + 1 : 1, ps = ron ? [from] : [0, 1, 2, 3].filter(s => s !== w);
      ps.forEach(p => { const v = (CFG.base + t + ((w === D || p === D) ? x : 0)) * (ron ? CFG.ronMult : 1); d[p] -= v; d[w] += v });
      d.forEach((v, i) => S.sc[i] += v);
      res.tai = t; res.list = l; if (w === D || ps.includes(D)) { res.dealerTai = x; res.dealerLbl = S.run > 0 ? '連莊' + S.run : '莊家' }
      // 具名台數清單（只是把既有的台依序列出來，總台數不變）：胡牌牌型 → 莊家 1 台 → 連莊 N（2N 台）；沒有任何牌型台＝「屁胡 0 台」
      res.items = l.map(([n, nm]) => ({ n: nm, t: n })); if (!res.items.length) res.items.push({ n: '屁胡', t: 0 });
      if (res.dealerTai) { res.items.push({ n: '莊家', t: 1 }); if (S.run > 0) res.items.push({ n: '連莊' + S.run, t: 2 * S.run }) }
      res.total = res.tai + (res.dealerTai || 0)
    }
    // 換莊／圈數先算好，等大家按「下一局」後才套用，結算畫面才會顯示本局的門風與莊家
    const nx = this.nextDeal(w);
    this.markSet(res, nx);
    S.res = res; S.phase = 'end';
    this.ev({ k: w != null ? 'win' : 'drawgame', seat: w ?? -1, how: res.how });
    this.msg(w != null ? `${S.names[w]} ${how}！` : '流局');
    await this.sleep(600);
    await Promise.all([0, 1, 2, 3].map(s => this.ask(s, { t: 'next' })));
    Object.assign(S, nx);
    if (res.lastSet) this.done = true
  }

  view(seat) {
    const S = this.S, me = seat >= 0 && seat < 4;
    return {
      phase: S.phase, msg: S.msg, wall: S.wall.length, dealer: S.dealer, rw: Math.min(S.rw, 3), hi: S.hi, run: S.run, cur: S.cur,
      setI: this.setI, sets: this.sets,
      lastD: S.lastD, lastId: S.lastId, sc: S.sc, tn: S.tn, lk: S.lk, sel: S.sel, xinfo: S.xinfo, chi: this.chi,
      seats: [0, 1, 2, 3].map(s => ({
        n: S.h[s].length,
        hand: (S.rv || (me && s === seat)) ? [...S.h[s]].sort((a, b) => ty(a) - ty(b) || a - b) : null,
        melds: S.m[s].map(m => ({ k: m.k, c: m.c, ids: (m.c && !S.rv && s !== seat) ? m.ids.map(() => -1) : m.ids })),
        disc: S.d[s], fl: S.f[s]
      })),
      dw: me && S.cur === seat ? S.dw : -1,
      res: S.res
    }
  }
}

module.exports = { Game, Aborted, win, tenp, okSel, counts, chiOpts, ty, cat, tname, CATN, FN, isF, fname };
