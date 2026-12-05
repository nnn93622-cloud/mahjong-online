// 伺服器層（真 WebSocket）：場館門檻、快速配對、電腦補位、私人房計幣
const { spawn } = require('child_process'), WebSocket = require('ws'), os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const PORT = 18900 + (process.pid % 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjtier-'));
let pass = 0, fail = 0;
const ok = async (n, f) => { try { await f(); pass++; console.log('PASS', n) } catch (e) { fail++; console.log('FAIL', n, e.message) } };
function client(gid) {
  const c = { gid, msgs: [], ws: new WebSocket(`ws://localhost:${PORT}/ws`) };
  c.ws.on('message', d => { const m = JSON.parse(d); c.msgs.push(m); c.last[m.k] = m }); c.last = {};
  c.send = o => c.ws.send(JSON.stringify(o));
  c.wait = (k, ms = 8000, from = 0) => new Promise((res, rej) => { const t0 = Date.now(), f = () => { const m = c.msgs.slice(from).find(x => x.k === k); if (m) res(m); else if (Date.now() - t0 > ms) rej(new Error('timeout waiting ' + k)); else setTimeout(f, 30) }; f() });
  c.open = new Promise(r => c.ws.on('open', r));
  c.hello = async () => { await c.open; c.send({ k: 'hello', gid, name: '測試' + gid.slice(0, 2), av: 1 }); await c.wait('wallet'); return c.last.wallet };
  return c;
}
(async () => {
  const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, DATA_DIR: dir, SPEED: 0, MJ_AUTO_MS: 700, DATABASE_URL: '' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));
  const G1 = 'a1'.repeat(16), G2 = 'b2'.repeat(16), G3 = 'c3'.repeat(16);
  const g1 = client(G1), g2 = client(G2);
  await ok('訪客起始 1000 幣，伺服器送 4 個場館', async () => { const w = await g1.hello(); assert.strictEqual(w.coins, 1000); assert.strictEqual(w.guest, true); assert.strictEqual(w.tiers.length, 4) });
  await ok('訪客進第 2/3/4 級被擋，並告知「還差 N 幣」', async () => {
    for (const [t, d] of [[2, 1000], [3, 9000], [4, 29000]]) { const n = g1.msgs.length; g1.send({ k: 'play', tier: t }); const e = await g1.wait('err', 4000, n); assert(e.m.includes('還差 ' + d), e.m) }
    assert(!g1.msgs.some(m => m.k === 'room')) });
  await ok('訪客可進第 1 級：進公開桌、有倒數、顯示場館', async () => { const n = g1.msgs.length; g1.send({ k: 'play', tier: 1, name: '甲', av: 2 }); const r = await g1.wait('room', 4000, n); assert.strictEqual(r.room.tier.id, 1); assert(r.room.tier.base === 50 && r.room.tier.tai === 20 && r.room.auto > 0 && !r.room.started) });
  await ok('第二位同級玩家快速配對進同一桌', async () => { await g2.hello(); const code = g1.last.room.room.code; g2.send({ k: 'play', tier: 1, name: '乙', av: 3 }); const r = await g2.wait('room'); assert.strictEqual(r.room.code, code); assert.strictEqual(r.room.seats.filter(Boolean).length, 2) });
  await ok('公開桌不能用房號硬闖', async () => { const g3 = client(G3); await g3.hello(); g3.send({ k: 'join', code: g1.last.room.room.code, name: '丙' }); const e = await g3.wait('err'); assert(/場館/.test(e.m)); g3.ws.close() });
  await ok('時間到自動開局，空位由電腦補上；牌局帶場館資訊', async () => { const st = await g1.wait('st', 8000); assert.strictEqual(st.tier.id, 1); assert.strictEqual(st.tier.base, 50); assert.strictEqual(st.tier.tai, 20); assert.strictEqual(st.names.filter(n => /電腦/.test(n)).length, 2); assert.strictEqual(st.coin, null) });
  await ok('手動補給已取消：refill 訊息不再有作用；錢包附每晚補足資訊', async () => { const n = g2.msgs.length; g2.send({ k: 'refill' }); g2.send({ k: 'me' }); const w = await g2.wait('wallet', 4000, n); assert.strictEqual(w.refill, undefined); assert.strictEqual(w.coins, 1000); assert.strictEqual(w.dailyFloor, 1000); assert.strictEqual(w.minEntry, 200); assert(w.nextRefillMs > 0 && w.nextRefillMs <= 86400000) });
  await ok('註冊帳號 5000 幣：可進第 2 級，第 3 級差 3000', async () => {
    const a = client('d4'.repeat(16)); await a.hello(); const n0 = a.msgs.length; a.send({ k: 'register', name: '會員' + (Date.now() % 10000), pw: 'secret12', av: 1 });
    const w = await (async () => { const t0 = Date.now(); for (; ;) { const m = a.msgs.slice(n0).find(x => x.k === 'wallet' && !x.guest); if (m) return m; if (Date.now() - t0 > 6000) throw new Error('no member wallet'); await new Promise(r => setTimeout(r, 30)) } })();
    assert.strictEqual(w.coins, 5000); let n = a.msgs.length; a.send({ k: 'play', tier: 3 }); const e = await a.wait('err', 4000, n); assert(e.m.includes('還差 5000'), e.m);
    n = a.msgs.length; a.send({ k: 'play', tier: 2, name: '會員', av: 1 }); const r = await a.wait('room', 4000, n); assert.strictEqual(r.room.tier.id, 2); assert.strictEqual(r.room.tier.base, 100); assert.strictEqual(r.room.tier.tai, 50); a.ws.close() });
  await ok('私人房預設 50/20、1 將，會計幣', async () => { const g4 = client('e5'.repeat(16)); await g4.hello(); g4.send({ k: 'create', name: '房主', av: 1 }); const r = await g4.wait('room'); assert.strictEqual(r.room.priv, true); assert.strictEqual(r.room.tier.base, 50); assert.strictEqual(r.room.sets, 1); g4.send({ k: 'start' }); const st = await g4.wait('st', 6000); assert.strictEqual(st.tier.base, 50); assert.strictEqual(st.g.sets, 1); g4.ws.close() });
  g1.ws.close(); g2.ws.close(); srv.kill();
  console.log(`e2e tiers: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
})().catch(e => { console.log('FAIL', e.message); process.exit(1) });
