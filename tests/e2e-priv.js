// 私人房：底台選擇會保留、入場門檻、計幣、1 將／2 將結束、總成績＝各局加總
'use strict';
const { spawn } = require('child_process'), WebSocket = require('ws'), os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const PORT = 19200 + (process.pid % 80), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjpriv-'));
let pass = 0, fail = 0;
const ok = async (n, f) => { try { await f(); pass++; console.log('PASS', n) } catch (e) { fail++; console.log('FAIL', n, e.message) } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function client(gid) {
  const c = { gid, msgs: [], last: {}, ws: new WebSocket(`ws://localhost:${PORT}/ws`) };
  c.ws.on('message', d => { const m = JSON.parse(d); c.msgs.push(m); c.last[m.k] = m; if (m.k === 'st' && m.prompt && m.prompt.req && m.prompt.req.t === 'next') c.ws.send(JSON.stringify({ k: 'ans', pid: m.prompt.pid, v: true })) });
  c.send = o => c.ws.send(JSON.stringify(o));
  c.wait = (k, ms = 8000, from = 0) => new Promise((res, rej) => {
    const t0 = Date.now(), f = () => { const m = c.msgs.slice(from).find(x => typeof k === 'function' ? k(x) : x.k === k); if (m) res(m); else if (Date.now() - t0 > ms) rej(new Error('timeout waiting ' + k)); else setTimeout(f, 25) }; f();
  });
  c.open = new Promise(r => c.ws.on('open', r));
  c.hello = async (name) => { await c.open; c.send({ k: 'hello', gid, name: name || '測', av: 1 }); await c.wait('wallet'); return c.last.wallet };
  return c;
}
function boot(extra = {}) {
  return spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA_DIR: dir, SPEED: 0, DATABASE_URL: '', AUTH_LIMIT: 1000, ...extra }, stdio: 'ignore' });
}

(async () => {
  const srv = boot({ MJ_QUICK: '1' });
  await sleep(1500);
  const g1 = client('a1'.repeat(16)), g2 = client('b2'.repeat(16));

  await ok('預設開房：50/20、1 將、priv，邀請資訊 API 也看得到', async () => {
    const w = await g1.hello('房主'); assert.strictEqual(w.coins, 1000);
    g1.send({ k: 'create', name: '房主', av: 1 });
    const r = (await g1.wait('room')).room;
    assert.strictEqual(r.priv, true); assert.strictEqual(r.sets, 1);
    assert.strictEqual(r.tier.id, 1); assert.strictEqual(r.tier.base, 50); assert.strictEqual(r.tier.tai, 20); assert.strictEqual(r.tier.min, 200);
    const api = await (await fetch(`http://localhost:${PORT}/api/room/${r.code}`)).json();
    assert.strictEqual(api.tier.base, 50); assert.strictEqual(api.sets, 1); assert.strictEqual(api.priv, true);
    g1._code = r.code;
  });

  await ok('選擇 100/50、2 將會寫進房間並保留', async () => {
    const a = client('c3'.repeat(16)); await a.hello('選檔');
    a.send({ k: 'register', name: '選檔' + (Date.now() % 10000), pw: 'secret12', av: 1 });
    await a.wait(m => m.k === 'wallet' && m.coins === 5000, 6000);
    a.send({ k: 'create', name: '選檔', av: 1, tier: 2, sets: 2 });
    const r = (await a.wait('room')).room;
    assert.strictEqual(r.priv, true); assert.strictEqual(r.sets, 2);
    assert.strictEqual(r.tier.id, 2); assert.strictEqual(r.tier.base, 100); assert.strictEqual(r.tier.tai, 50); assert.strictEqual(r.tier.min, 2000);
    a.send({ k: 'leave' }); a.ws.close();
  });

  await ok('訪客 1000 幣開／加入 100/50（門檻 2000）被擋，訊息含「差 1000 幣」', async () => {
    const poor = client('d4'.repeat(16)); await poor.hello('不夠');
    let n = poor.msgs.length; poor.send({ k: 'create', name: '不夠', av: 1, tier: 2, sets: 1 });
    const e = await poor.wait('err', 4000, n); assert(e.m.includes('差 1000'), e.m);
    const host = client('e5'.repeat(16)); await host.hello('有錢');
    host.send({ k: 'register', name: '有錢' + (Date.now() % 10000), pw: 'secret12', av: 2 });
    await host.wait(m => m.k === 'wallet' && m.coins === 5000, 6000);
    host.send({ k: 'create', name: '有錢', av: 2, tier: 2, sets: 1 });
    const r = (await host.wait('room')).room; assert.strictEqual(r.tier.id, 2);
    n = poor.msgs.length; poor.send({ k: 'join', code: r.code, name: '不夠' });
    const e2 = await poor.wait('err', 4000, n); assert(e2.m.includes('差 1000'), e2.m);
    poor.ws.close(); host.send({ k: 'leave' }); host.ws.close();
  });

  await ok('私人房結算與場館相同：自摸三家各付底（屁胡 0 台仍收底）', async () => {
    const A = client('f6'.repeat(16)), B = client('17'.repeat(16));
    await A.hello('甲'); await B.hello('乙');
    A.send({ k: 'create', name: '甲', av: 1, tier: 1, sets: 1 });
    const code = (await A.wait('room')).room.code;
    B.send({ k: 'join', code, name: '乙' }); await B.wait('room');
    A.send({ k: 'start' });
    const st = await A.wait(m => m.k === 'st' && m.coin && m.g && m.g.phase === 'end', 8000);
    const c = st.coin;
    assert.strictEqual(c.base, 50); assert.strictEqual(c.perTai, 20); assert.strictEqual(c.tai, 0);
    assert.strictEqual(c.pay, 50); assert.strictEqual(c.howKind, 'tsumo');
    assert.strictEqual(c.formula, '50 + 0×20 = 50');
    // 莊家先被下家自摸：庄家付 50
    assert.strictEqual(c.d, -50);
    assert.strictEqual(c.bal, 950);
    A._code = code; A._A = A; // not needed
    A.ws.close(); B.ws.close();
  });

  await ok('1 將打完剛好 16 手就出總成績；各家總和＝各局結算加總，四人淨額合計為 0', async () => {
    const A = client('28'.repeat(16)), B = client('39'.repeat(16));
    await A.hello('主'); await B.hello('客');
    A.send({ k: 'create', name: '主', av: 1, tier: 1, sets: 1 });
    const code = (await A.wait('room')).room.code;
    B.send({ k: 'join', code, name: '客' }); await B.wait('room');
    A.send({ k: 'start' });
    const S = await A.wait('standings', 20000);
    assert.strictEqual(S.hands, 16, 'hands ' + S.hands);
    assert.strictEqual(S.sets, 1);
    assert.strictEqual(S.reason, 'complete');
    const deltas = [];
    const seen = new Set();
    for (const m of A.msgs) {
      if (m.k !== 'st' || !m.coin || !m.g || m.g.phase !== 'end') continue;
      const key = (m.g.res && m.g.res.setI) + ':' + m.g.rw + ':' + m.g.hi + ':' + m.g.dealer + ':' + m.g.run + ':' + (m.g.res && m.g.res.w);
      if (seen.has(key)) continue; seen.add(key);
      deltas.push(m.coin.d);
    }
    assert.strictEqual(deltas.length, 16, 'coin hands ' + deltas.length);
    const rowA = S.rows[A.last.st.you] || S.rows.find(x => x.name === '主');
    assert.ok(rowA);
    assert.strictEqual(rowA.d, deltas.reduce((p, x) => p + x, 0), 'standings should equal sum of hand settlements');
    assert.strictEqual(S.rows.reduce((p, x) => p + x.d, 0), 0);
    S.rows.forEach(x => assert.strictEqual(x.d, 0, x.name + ' ' + x.d));
    const room = await A.wait(m => m.k === 'room' && m.room && !m.room.started, 4000);
    assert.strictEqual(room.room.started, false);
    assert.strictEqual(room.room.sets, 1);
    A.ws.close(); B.ws.close();
  });

  await ok('2 將：32 手後出總成績', async () => {
    const A = client('4a'.repeat(16)); await A.hello('兩將');
    A.send({ k: 'register', name: '兩將' + (Date.now() % 10000), pw: 'secret12', av: 1 });
    await A.wait(m => m.k === 'wallet' && m.coins === 5000, 6000);
    A.send({ k: 'create', name: '兩將', av: 1, tier: 1, sets: 2 });
    const r = (await A.wait('room')).room; assert.strictEqual(r.sets, 2);
    A.send({ k: 'start' });
    const S = await A.wait('standings', 20000);
    assert.strictEqual(S.hands, 32);
    assert.strictEqual(S.sets, 2);
    assert.strictEqual(S.reason, 'complete');
    assert.strictEqual(S.rows.reduce((p, x) => p + x.d, 0), 0);
    A.ws.close();
  });

  // 公開場館 API 不應被 peek 到
  await ok('場館桌不能用 /api/room 或房號加入', async () => {
    const a = client('5b'.repeat(16)); await a.hello('場');
    a.send({ k: 'play', tier: 1, name: '場', av: 1 });
    const r = (await a.wait('room')).room; assert.ok(r.tier); assert.ok(!r.priv);
    const res = await fetch(`http://localhost:${PORT}/api/room/${r.code}`);
    assert.strictEqual(res.status, 404);
    a.ws.close();
  });

  g1.ws.close(); g2.ws.close(); srv.kill();
  console.log(`e2e priv: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL', e); process.exit(1) });
