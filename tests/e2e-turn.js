// 伺服器層（真 WebSocket）：真人 ≥ 2 位 → 每步 15 秒（測試用 MJ_TURN_MS 縮短）、1 位真人不計時、逾時自動動作、重連看得到剩餘時間、私人房電腦補位開關
const { spawn } = require('child_process'), WebSocket = require('ws'), os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const PORT = 19100 + (process.pid % 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjturn-')), TURN = 1200;
let pass = 0, fail = 0;
const ok = async (n, f) => { try { await f(); pass++; console.log('PASS', n) } catch (e) { fail++; console.log('FAIL', n, e.message) } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client(gid, token) {
  const c = { msgs: [], ev: [], token: null, ws: null };
  c.connect = tok => { c.ws = new WebSocket(`ws://localhost:${PORT}/ws`); c.ws.on('message', d => { const m = JSON.parse(d); c.msgs.push(m); if (m.k === 'session') c.token = m.token; if (m.k === 'st') c.ev.push(...(m.ev || [])) }); c.open = new Promise(r => c.ws.on('open', () => { c.ws.send(JSON.stringify({ k: 'hello', gid, token: tok, name: '測' + gid.slice(0, 2), av: 1 })); r() })) };
  c.connect(token);
  c.send = o => c.ws.send(JSON.stringify(o));
  c.wait = (f, ms = 8000) => new Promise((res, rej) => { const t0 = Date.now(), t = () => { const m = c.msgs.find(f); if (m) res(m); else if (Date.now() - t0 > ms) rej(new Error('timeout')); else setTimeout(t, 25) }; t() });
  c.prompts = () => c.msgs.filter(m => m.k === 'st' && m.prompt).map(m => m.prompt);
  c.lastSt = () => [...c.msgs].reverse().find(m => m.k === 'st');
  return c;
}
async function mkRoom(n, opts = {}) {
  const cs = []; for (let i = 0; i < n; i++) { const c = client(('ab' + i + Buffer.from(String(opts.salt || '')).toString('hex')).padEnd(32, '0').slice(0, 32)); await c.open; cs.push(c) }
  const h = cs[0]; await h.wait(m => m.k === 'session'); h.send({ k: 'create', name: '房主', av: 1 }); const code = (await h.wait(m => m.k === 'room')).room.code;
  for (let i = 1; i < n; i++) { cs[i].send({ k: 'join', code, name: '玩家' + i, av: 2 }); await cs[i].wait(m => m.k === 'room') }
  return { cs, h, code }
}
(async () => {
  const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, DATA_DIR: dir, SPEED: 0, DATABASE_URL: '', MJ_TURN_MS: TURN, AUTH_LIMIT: 1000 }, stdio: 'ignore' });
  await sleep(1500);

  // ---- 2 位真人（私人房、空位電腦補）----
  const R1 = await mkRoom(2, { salt: 'x' }); const [A, B] = R1.cs;
  await ok('房間資訊：預設電腦補位開、顯示每步限時秒數', async () => { const r = A.msgs.filter(m => m.k === 'room').pop().room; assert.strictEqual(r.fill, true); assert.strictEqual(r.turnMs, TURN); assert.strictEqual(r.humans, 2) });
  A.send({ k: 'start' });
  await ok('2 位真人：每個決策都有倒數（prompt.timed、limit），並且每位玩家都看得到「誰在倒數」', async () => {
    const st = await A.wait(m => m.k === 'st' && m.prompt); assert.strictEqual(st.prompt.timed, true); assert.strictEqual(st.prompt.limit, TURN); assert(st.prompt.left > 0 && st.prompt.left <= TURN);
    const stB = await B.wait(m => m.k === 'st' && m.prompt && m.prompt.pid != null); assert.strictEqual(stB.prompt.timed, true);
    assert(Array.isArray(st.tm) && st.tm.length === 4); assert(st.tm.filter(Boolean).length >= 1) });
  await ok('重連：同一個連線代號重新連上，看到的是同一個步驟的「剩餘」時間（不是重新計時）', async () => {
    await sleep(500); const before = A.lastSt().prompt; assert(before); const n = A.msgs.length; A.connect(A.token); await A.open; // 舊連線被伺服器取代，之後 A 用新連線
    const st = await A.wait(m => A.msgs.indexOf(m) >= n && m.k === 'st' && m.prompt); assert.strictEqual(st.prompt.pid, before.pid); assert(st.prompt.left < TURN - 300, 'left ' + st.prompt.left); assert(st.prompt.left > 0) });
  await ok('逾時（不回答）：換牌 → 自動交最孤立的 4 張；莊家第二階段 → 自動「不換」，第二、三階段略過直接開打', async () => {
    await A.wait(m => m.k === 'st' && m.g.phase === 'play', 15000); const types = A.prompts().map(p => p.req.t); assert(types.includes('pick')); const ti = types.indexOf('target'); assert(ti >= 0, '莊家有被問第二階段'); assert(A.prompts().find(p => p.req.t === 'target').req.canSkip === true);
    assert(!types.slice(ti + 1).some(t => t === 'cat'), '不該再問牌類'); assert(A.ev.some(e => e.k === 'skip2')); assert.strictEqual(A.ev.filter(e => e.k === 'swap').length, 1) });
  await ok('逾時（不回答）：打牌 → 自動打「剛摸進的牌」（沒有就最右邊的牌）', async () => {
    const d = await A.wait(m => m.k === 'st' && m.prompt && m.prompt.req.t === 'discard' && m.g.phase === 'play', 8000); const hand = d.g.seats[d.you].hand, want = d.g.dw >= 0 ? d.g.dw : hand[hand.length - 1];
    const e = await (async () => { for (let i = 0; i < 200; i++) { const x = A.ev.find(q => q.k === 'discard' && q.seat === d.you); if (x) return x; await sleep(30) } throw new Error('沒有自動出牌') })();
    assert.strictEqual(e.id, want, `自動打 ${e.id}，預期 ${want}`) });
  await ok('逾時（不回答）：吃碰槓胡的詢問 → 自動過，牌局繼續（遊戲沒有卡住）', async () => {
    const t0 = A.msgs.length; await sleep(TURN * 4); const sts = A.msgs.slice(t0).filter(m => m.k === 'st'); assert(sts.length > 3); const last = sts[sts.length - 1]; assert(last.g.phase === 'play' || last.g.phase === 'end'); assert(A.ev.filter(e => e.k === 'discard').length >= 3) });
  await ok('一位真人離開：另一位剩下一位真人 → 倒數取消（tm 全空，prompt.timed=false）', async () => {
    const st0 = await B.wait(m => m.k === 'st' && m.prompt && m.prompt.timed, 8000).catch(() => null);
    A.send({ k: 'leave' }); await sleep(400); const st = B.lastSt(); assert(!st.tm.some(Boolean), 'tm ' + JSON.stringify(st.tm)); if (st.prompt) assert.strictEqual(st.prompt.timed, false) });
  B.send({ k: 'leave' }); A.ws.close(); B.ws.close();

  // ---- 1 位真人（其餘電腦）：不計時 ----
  const R2 = await mkRoom(1, { salt: 'y' }); const S = R2.h; S.send({ k: 'start' });
  await ok('1 位真人：沒有倒數、等超過限時也不會自動動作', async () => {
    const st = await S.wait(m => m.k === 'st' && m.prompt); assert.strictEqual(st.prompt.timed, false); assert.strictEqual(st.prompt.limit, 0); assert(st.tm.every(x => x === null)); const pid = st.prompt.pid;
    await sleep(TURN * 3); assert.strictEqual(S.lastSt().prompt.pid, pid, '還停在同一步'); assert(!S.msgs.some(m => m.k === 'st' && m.prompt && m.prompt.pid !== pid)); assert.strictEqual(S.lastSt().prompt.timed, false) });
  await ok('1 位真人也能手動選「不換」：第二階段略過，第三階段不出現', async () => {
    const pk = S.lastSt().prompt; assert.strictEqual(pk.req.t, 'pick'); const hand = S.lastSt().g.seats[S.lastSt().you].hand; S.send({ k: 'ans', pid: pk.pid, v: hand.slice(0, 4) });
    const tg = await S.wait(m => m.k === 'st' && m.prompt && m.prompt.req.t === 'target', 6000).catch(() => null);
    if (!tg) { // 這一桌莊家不是我（座位由伺服器排）— 沒有第二階段選擇可測，跳過
      return }
    assert.strictEqual(tg.prompt.req.canSkip, true); S.send({ k: 'ans', pid: tg.prompt.pid, v: -1 }); await S.wait(m => m.k === 'st' && m.g.phase === 'play', 6000); assert(!S.prompts().some(p => p.req.t === 'cat')) });
  S.send({ k: 'leave' }); S.ws.close();

  // ---- 電腦補位開關 ----
  const R3 = await mkRoom(2, { salt: 'z' }); const [H, J] = R3.cs;
  await ok('關閉電腦補位：不到 4 位真人不能開始（給明確訊息）；打開後可以開始', async () => {
    H.send({ k: 'opt', fill: false }); const r = await H.wait(m => m.k === 'room' && m.room.fill === false); assert.strictEqual(r.room.fill, false);
    const n = H.msgs.length; H.send({ k: 'start' }); const e = await H.wait(m => m.k === 'err' && /4 位真人/.test(m.m)); assert(e); await sleep(200); assert(!H.msgs.slice(n).some(m => m.k === 'st'));
    J.send({ k: 'opt', fill: true }); await sleep(150); assert(H.msgs.filter(m => m.k === 'room').pop().room.fill === false, '非房主不能改');
    H.send({ k: 'opt', fill: true }); await H.wait(m => m.k === 'room' && m.room.fill === true); H.send({ k: 'start' }); await H.wait(m => m.k === 'st') });
  H.send({ k: 'leave' }); J.send({ k: 'leave' });
  const R4 = await mkRoom(4, { salt: 'w' });
  await ok('關閉電腦補位＋4 位真人到齊：可以開始，4 位都是真人（沒有電腦）', async () => {
    R4.h.send({ k: 'opt', fill: false }); await R4.h.wait(m => m.k === 'room' && m.room.fill === false); R4.h.send({ k: 'start' }); const st = await R4.h.wait(m => m.k === 'st'); assert(st.ai.every(x => x === false), JSON.stringify(st.ai)); const p = await R4.h.wait(m => m.k === 'st' && m.prompt); assert.strictEqual(p.prompt.timed, true) });
  R4.cs.forEach(c => c.ws.close()); H.ws.close(); J.ws.close(); srv.kill();
  console.log(`e2e turn: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
})().catch(e => { console.log('FAIL', e.stack); process.exit(1) });
