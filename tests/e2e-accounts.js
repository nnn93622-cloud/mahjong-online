// 帳號／戰績／排行榜／房號邀請 e2e（純 WebSocket 客戶端）
// 用法：node tests/e2e-accounts.js http://localhost:18780
const WebSocket = require('ws');
const BASE = (process.argv[2] || 'http://localhost:18780').replace(/\/$/, ''), WS = BASE.replace(/^http/, 'ws') + '/ws';
const ty = id => id >> 2, cat = t => t < 9 ? 0 : t < 18 ? 1 : t < 27 ? 2 : 3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++ };
function client(tag) {
  const ws = new WebSocket(WS), q = [], waiters = []; const c = { ws, msgs: q, last: {}, tag, auto: false };
  ws.on('message', d => { const m = JSON.parse(d); c.last[m.k] = m; if (m.k === 'st' && c.auto) autoplay(c, m); const w = waiters.find(w => w.f(m)); if (w) { waiters.splice(waiters.indexOf(w), 1); w.r(m) } else { q.push(m); if (q.length > 3000) q.shift() } });
  c.send = o => ws.send(JSON.stringify(o));
  c.wait = (f, ms = 15000) => new Promise((r, j) => { const hit = q.find(f); if (hit) { q.splice(q.indexOf(hit), 1); return r(hit) } const w = { f, r }; waiters.push(w); setTimeout(() => j(new Error(tag + ' timeout')), ms) });
  c.open = new Promise(r => ws.on('open', r)); return c
}
function autoplay(c, m) {
  const p = m.prompt; if (!p || c.answered === p.pid) return; c.answered = p.pid; const req = p.req, hand = m.g.seats[m.you].hand || [];
  let v;
  switch (req.t) {
    case 'pick': { const need = req.c == null ? [] : hand.filter(x => cat(ty(x)) === req.c).slice(0, 4); v = [...need, ...hand.filter(x => !need.includes(x) && (req.c == null || need.length >= 4 || cat(ty(x)) !== req.c))].slice(0, 4); break }
    case 'target': v = req.opts[0]; break; case 'cat': v = 0; break; case 'tsumo': v = true; break; case 'kong': v = -1; break;
    case 'discard': v = { id: hand[hand.length - 1], ting: false }; break;
    case 'claim': v = { a: req.hu ? 'hu' : 'pass' }; break; case 'next': v = true; c.nexts = (c.nexts || 0) + 1; break;
  }
  setTimeout(() => c.send({ k: 'ans', pid: p.pid, v }), 5)
}
(async () => {
  const hz = await (await fetch(BASE + '/healthz')).json(); ok(hz.ok === true, 'healthz ok, store=' + hz.store);
  const page = await fetch(BASE + '/'); const html = await page.text(); ok(page.status === 200 && html.includes('登入') === false && html.includes('id="acct"'), 'index loads with account panel');
  const lbp = await fetch(BASE + '/leaderboard'); ok(lbp.status === 200, 'leaderboard page 200');
  const nm = 'T' + Date.now().toString(36).slice(-6), pw = 'pw' + Math.random().toString(36).slice(2, 10);
  // 註冊
  const A = client('A'); await A.open; A.send({ k: 'hello', name: 'tmp', av: 3 }); await A.wait(m => m.k === 'session');
  A.send({ k: 'register', name: nm, pw: '123', av: 3 }); let e = await A.wait(m => m.k === 'acctErr'); ok(/密碼/.test(e.m), 'short password rejected: ' + e.m);
  A.send({ k: 'register', name: nm, pw, av: 3 }); let a = await A.wait(m => m.k === 'acct' && m.user); ok(a.user.name === nm && a.atok && a.user.games === 0, 'register ok, got token');
  const atok = a.atok;
  A.send({ k: 'register', name: nm.toLowerCase(), pw, av: 3 }); e = await A.wait(m => m.k === 'acctErr'); ok(/已經有人/.test(e.m), 'duplicate name rejected (case-insensitive)');
  // 錯誤密碼、正確登入
  const B = client('B'); await B.open; B.send({ k: 'hello', name: 'bb', av: 1 }); await B.wait(m => m.k === 'session');
  B.send({ k: 'login', name: nm, pw: pw + 'x' }); e = await B.wait(m => m.k === 'acctErr'); ok(/錯誤/.test(e.m), 'wrong password rejected');
  B.send({ k: 'login', name: nm, pw }); a = await B.wait(m => m.k === 'acct' && m.user); ok(a.user.name === nm && !!a.atok, 'login ok');
  B.send({ k: 'logout', atok: a.atok }); a = await B.wait(m => m.k === 'acct' && !m.user); ok(true, 'logout ok');
  // 用憑證自動登入（新連線）
  const C = client('C'); await C.open; C.send({ k: 'hello', name: 'zz', av: 0, atok }); a = await C.wait(m => m.k === 'acct' && m.user); ok(a.user.name === nm, 'token auto-login on new connection');
  C.ws.close(); A.ws.close();
  // 房間＋邀請碼：會員開房、訪客用房號加入
  const P = client('P'); await P.open; P.send({ k: 'hello', name: 'x', av: 2, atok }); await P.wait(m => m.k === 'acct' && m.user);
  P.send({ k: 'create' }); const room = await P.wait(m => m.k === 'room'); const code = room.room.code; ok(/^\d{4}$/.test(code) && room.room.seats[0].acct, 'room created by member: ' + code);
  const Q = client('Q'); await Q.open; Q.send({ k: 'hello', name: '訪客', av: 5 }); await Q.wait(m => m.k === 'session');
  Q.send({ k: 'join', code: '0000' === code ? '0001' : '0000', name: '訪客' }); e = await Q.wait(m => m.k === 'err'); ok(/找不到/.test(e.m), 'bad room code rejected');
  Q.send({ k: 'join', code, name: '訪客', av: 5 }); const jr = await Q.wait(m => m.k === 'room' && m.room.seats.filter(Boolean).length === 2); ok(jr.room.code === code, 'guest joined by code');
  const inv = await fetch(BASE + '/?room=' + code); ok(inv.status === 200, 'invite link ?room=CODE loads');
  // 開始：兩個空位由電腦補；兩個真人自動出牌，跑完至少一局
  P.auto = true; Q.auto = true; P.send({ k: 'start' });
  const st = await P.wait(m => m.k === 'st'); ok(st.ai.filter(Boolean).length === 2 && st.names.some(n => n.startsWith('電腦')), 'empty seats filled by bots');
  await P.wait(m => m.k === 'st' && m.g.phase === 'end' && m.g.res, 240000); const res = P.last.st.g.res;
  ok(true, 'hand finished: ' + (res.w >= 0 ? P.last.st.names[res.w] + ' ' + res.how + ' ' + res.tai + '台' : '流局'));
  await sleep(1500);
  P.send({ k: 'me' }); a = await P.wait(m => m.k === 'acct' && m.user && m.user.games >= 1, 8000).catch(() => null); ok(a && a.user.games >= 1, 'member stats recorded: ' + (a && JSON.stringify(a.user)));
  const lb = await (await fetch(BASE + '/api/leaderboard')).json(); ok(lb.top.some(u => u.name === nm), 'member appears on leaderboard (' + lb.top.length + ' rows)');
  ok(!lb.top.some(u => u.name === '訪客'), 'guest not on leaderboard');
  // 斷線：Q 斷線 → 電腦代打，遊戲繼續
  Q.ws.close(); await sleep(1500);
  const st2 = await P.wait(m => m.k === 'st' && m.ai[jr.room.seats.findIndex(x => x && x.name === '訪客')] === true, 20000).catch(() => null);
  ok(!!st2, 'disconnected guest seat taken over by bot');
  P.send({ k: 'leave' }); await sleep(300); P.ws.close(); B.ws.close();
  console.log(fails ? `FAILED ${fails}` : 'ALL PASS'); process.exit(fails ? 1 : 0)
})().catch(e => { console.log('FAIL exception', e.message); process.exit(1) });
