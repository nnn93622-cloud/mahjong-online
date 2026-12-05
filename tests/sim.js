// 伺服器端大量模擬：4 家 AI + 「隨機真人」決策（含無效輸入），檢查 144 張牌數、花牌處理、胡牌合法性、分數守恆
const { Game, win, okSel, ty, tenp, isF } = require('../engine');
const N = +process.argv[2] || 5000;
const st = { hands: 0, zimo: 0, ron: 0, draw: 0, chi: 0, pong: 0, kong: 0, ting: 0, maxTai: 0, bad: [], sets: 0, taiNames: {} };
function check(g, tag) {
  const S = g.S, fl = S.f.flat(), all = [...S.h.flat(), ...S.m.flat().flatMap(m => m.ids), ...S.d.flat(), ...S.wall, ...fl];
  if (all.length !== 144 || new Set(all).size !== 144 || all.some(x => !(x >= 0 && x < 144))) st.bad.push(tag + ' tiles ' + all.length);
  // 花牌只能在牌牆或已亮出區，不可在手牌／副露／河
  if ([...S.h.flat(), ...S.m.flat().flatMap(m => m.ids), ...S.d.flat()].some(isF)) st.bad.push(tag + ' flower in hand/meld/discard');
  if (fl.some(x => !isF(x))) st.bad.push(tag + ' non-flower in flower area');
  if (fl.length + S.wall.filter(isF).length !== 8) st.bad.push(tag + ' flower count');
}
(async () => {
  const t0 = Date.now(); let g;
  const humanSeats = new Set([0, 2]);
  const rnd = Math.random;
  const io = {
    isHuman: s => humanSeats.has(s),
    update() { },
    event(e) { if (e.k === 'flower') { st.flowers = (st.flowers || 0) + 1; if (g.S.phase !== 'play') st.dealFlowers = (st.dealFlowers || 0) + 1 } if (e.k === 'swap' && g.S.phase === 'x1') check(g, 'swap1'); if (e.k === 'claim') st[e.a === 'hu' ? 'ronEv' : e.a] = (st[e.a === 'hu' ? 'ronEv' : e.a] || 0) + 1 },
    decide(s, req) {
      if (!humanSeats.has(s)) return Promise.resolve(g.ai(s, req));
      const S = g.S, r = rnd();
      // 隨機真人：偶爾給無效答案以測試驗證
      switch (req.t) {
        case 'pick': { if (r < .05) return Promise.resolve([1, 2, 3]); return Promise.resolve(r < .5 ? g.aiPick(s, req.c) : [...S.h[s]].sort(() => rnd() - .5).slice(0, 4)) }
        case 'target': return Promise.resolve(r < .05 ? 9 : r < .35 ? -1 : req.opts[rnd() * 3 | 0]); // -1＝莊家選「不換」
        case 'cat': return Promise.resolve(rnd() * 4 | 0);
        case 'tsumo': return Promise.resolve(r < .9);
        case 'kong': return Promise.resolve(r < .5 ? 0 : -1);
        case 'discard': { const h = S.h[s]; let id = r < .02 ? 999 : (r < .6 ? g.aiDiscard(s) : h[rnd() * h.length | 0]); let ting = false;
          if (req.canTing && rnd() < .5) { const c = h.find(x => tenp(h.filter(y => y !== x))); if (c != null) { id = c; ting = true } }
          return Promise.resolve({ id, ting }) }
        case 'claim': { if (req.hu && r < .9) return Promise.resolve({ a: 'hu' }); if (req.chi && r < .5) return Promise.resolve({ a: 'chi', i: rnd() * req.chi.length | 0 });
          if (req.pong && r < .7) return Promise.resolve({ a: 'pong' }); if (req.kong && r < .8) return Promise.resolve({ a: 'kong' }); return Promise.resolve({ a: r < .95 ? 'pass' : 'bogus' }) }
        case 'next': return Promise.resolve(true);
      }
    }
  };
  g = new Game({ names: ['A', 'B', 'C', 'D'], io, speed: 0, chi: true });
  const origEnd = g.end.bind(g);
  g.end = async function (w, how, from) {
    const S = g.S; check(g, 'end');
    const inst = how === '八仙過海' || how === '七搶一';
    if (inst) { st[how] = (st[how] || 0) + 1; const n = S.f[w].length; if (how === '八仙過海' ? n !== 8 : (n !== 7 || S.f[from].length !== 1)) st.bad.push('instant flowers ' + how + ' ' + n) }
    if (how === '搶槓') { st.rob = (st.rob || 0) + 1; if (from == null || from === w) st.bad.push('rob from') }
    if (w != null && inst) { if (S.h[w].length + 3 * S.m[w].length < 16) st.bad.push('inst size') } else
    if (w != null) {
      const h = S.h[w]; if (h.length + 3 * S.m[w].length !== 17) st.bad.push('size ' + h.length + '/' + S.m[w].length);
      if (!win(h)) st.bad.push('notwin');
      S.m[w].forEach(m => { if (m.k === 's') { const t = m.ids.map(ty).sort((a, b) => a - b); if (!(t[1] === t[0] + 1 && t[2] === t[1] + 1 && t[2] < 27 && (t[0] / 9 | 0) === (t[2] / 9 | 0))) st.bad.push('badchi ' + t) } else if (new Set(m.ids.map(ty)).size !== 1) st.bad.push('badmeld') });
      how === '自摸' ? st.zimo++ : st.ron++;
      // 無字無花／平胡在有花時不得出現
      if (S.f[w].length) { const l = []; g.taiOf(w, how).l.forEach(x => l.push(x[1])); if (l.includes('無字無花') || l.includes('平胡')) st.bad.push('flower+wuzi/pinghu') }
    } else st.draw++;
    S.m.flat().forEach(m => { if (m.k === 's') st.chi++; if (m.k === 'p') st.pong++; if (m.k === 'k') st.kong++ });
    st.ting += S.lk.reduce((a, b) => a + b, 0);
    const r = await origEnd(w, how, from);
    if (S.sc.reduce((a, b) => a + b, 0) !== 0) st.bad.push('score sum');
    if (S.res.delta.reduce((a, b) => a + b, 0) !== 0) st.bad.push('delta sum');
    if (w != null) { const ln = S.res.list.map(x => x[1]); if (ln.includes('大三元') || ln.includes('小三元')) { if (ln.some(x => x.startsWith('三元牌'))) st.bad.push('dragon double count') } }
    if (S.res.tai > st.maxTai) st.maxTai = S.res.tai; S.res.list.forEach(([n, x]) => st.taiNames[x] = (st.taiNames[x] || 0) + 1);
    if (S.res.setEnd) st.sets++;
    st.hands++; if (st.hands >= N) { g.dead = true }
    return r;
  };
  try { await g.run() } catch (e) { st.bad.push('EXC ' + e.stack) }
  st.ms = Date.now() - t0;
  console.log(JSON.stringify({ ...st, bad: st.bad.slice(0, 10), badCount: st.bad.length }, null, 1));
  process.exit(st.bad.length ? 1 : 0);
})();
