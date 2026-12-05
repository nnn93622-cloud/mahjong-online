'use strict';
// 美式換牌台灣麻將 Online v2 — 單一 Node 伺服器：靜態檔 + WebSocket，伺服器權威
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game, Aborted } = require('./engine');
const { Accounts, pub, validGid } = require('./store');
const COINS = require('./coins');
const { Verifier, configFromEnv, publicConfig } = require('./oauth');
const OAUTH = configFromEnv(); // GOOGLE_CLIENT_ID / APPLE_CLIENT_ID 沒設＝該登入方式「尚未開通」
const verifier = new Verifier(OAUTH, process.env.MJ_OAUTH_TEST_JWKS ? { fetchJson: async url => JSON.parse(fs.readFileSync(process.env.MJ_OAUTH_TEST_JWKS, 'utf8'))[/apple/.test(url) ? 'apple' : 'google'] } : {}); // MJ_OAUTH_TEST_JWKS 僅供自動化測試
let accounts = new Accounts();
const PORT = +process.env.PORT || 18780, SPEED = process.env.SPEED != null ? +process.env.SPEED : 1;
const PUB = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.md': 'text/plain; charset=utf-8' };
const cache = new Map();
let shuttingDown = false;
function serve(req, res) {
  let u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ ok: !shuttingDown, rooms: rooms.size, clients: wss.clients.size, uptime: Math.round(process.uptime()), store: accounts.kind })) }
  if (u === '/api/leaderboard') {
    accounts.top(50).then(top => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ store: accounts.kind, top })) })
      .catch(e => { console.error('leaderboard', e.message); res.writeHead(500); res.end('{"error":"db"}') }); return
  }
  if (u === '/api/config') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ oauth: publicConfig(OAUTH) })) }
  if (u === '/leaderboard' || u === '/leaderboard/') u = '/leaderboard.html';
  if (u === '/privacy' || u === '/privacy/') u = '/privacy.html';
  if (u === '/terms' || u === '/terms/') u = '/terms.html';
  if (u === '/' ) u = '/index.html';
  if (u === '/CREDITS.md') { const b = fs.readFileSync(path.join(__dirname, 'CREDITS.md')); res.writeHead(200, { 'Content-Type': TYPES['.md'] }); return res.end(b) }
  const f = path.normalize(path.join(PUB, u));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('not found') }
  let c = cache.get(f); const mt = fs.statSync(f).mtimeMs;
  if (!c || c.mt !== mt) { const raw = fs.readFileSync(f); c = { mt, raw, gz: zlib.gzipSync(raw) }; cache.set(f, c) }
  const ext = path.extname(f), gz = /gzip/.test(req.headers['accept-encoding'] || '') && ext !== '.png';
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': u.startsWith('/assets/') ? 'public, max-age=86400' : 'no-cache', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  res.end(gz ? c.gz : c.raw)
}
const srv = http.createServer(serve);
const wss = new WebSocketServer({ server: srv, path: '/ws', maxPayload: 8192 });

const sessions = new Map(); // token -> {token,name,av,ws,code}
const rooms = new Map();    // code -> room
const AUTO_MS = process.env.MJ_AUTO_MS != null ? +process.env.MJ_AUTO_MS : 10000; // 公開場館桌：等人配對的秒數，時間到空位由電腦補
const AIN = ['電腦・穩健', '電腦・進攻', '電腦・策略', '電腦・小黑'];
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)) };
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f<>&"'`]/g, '').trim().slice(0, n);
const TO = { pick: 45000, target: 20000, cat: 20000, discard: 30000, claim: 12000, kong: 15000, tsumo: 15000, next: 25000 };
// 計時規則：同一桌真人（在線）≥ 2 位時，每一步（打牌、吃碰槓胡／過、聽、換牌選牌、莊家第二階段）都只有 TURN_MS；超時由伺服器代做安全動作（engine.timeoutAct）。
// 只有 1 位真人（其餘是電腦）不計時；另有 AFK_MS 的長時間防呆（沒人理也不會永遠卡住房間），不顯示倒數。
const TURN_MS = process.env.MJ_TURN_MS != null ? +process.env.MJ_TURN_MS : 15000, AFK_MS = process.env.MJ_AFK_MS != null ? +process.env.MJ_AFK_MS : 180000;
const humansOn = r => r.seats.filter(x => x && x.tok && isOn(x.tok)).length;
const AID = { pick: 400, target: 600, cat: 400, discard: 650, claim: 0, kong: 300, tsumo: 300, next: 0 };

function newCode() { for (; ;) { const c = String(1000 + crypto.randomInt(9000)); if (!rooms.has(c)) return c } }
function roomInfo(r, tok) {
  const T = r.tier ? COINS.tierOf(r.tier) : null;
  return { code: r.code, started: r.started, chi: r.chi, host: r.host === tok, fill: r.fill !== false, humans: r.seats.filter(x => x && x.tok).length, turnMs: TURN_MS, tier: T ? { id: T.id, name: T.name, base: T.base, tai: T.tai, min: T.min } : null, auto: r.autoAt ? Math.max(0, r.autoAt - Date.now()) : 0,
    seats: r.seats.map((x, i) => x ? { name: x.name, av: x.av, ai: !x.tok, acct: !!x.uid, on: x.tok ? isOn(x.tok) : true, you: x.tok === tok, host: x.tok === r.host, seat: i } : null) }
}
function isOn(tok) { const s = sessions.get(tok); return !!(s && s.ws && s.ws.readyState === 1) }
function roomBroadcast(r) { r.seats.forEach(x => { if (x && x.tok) { const s = sessions.get(x.tok); s && send(s.ws, { k: 'room', room: roomInfo(r, x.tok) }) } }) }
function seatOf(r, tok) { return r.seats.findIndex(x => x && x.tok === tok) }

function pushState(r) {
  if (r.flushQ) return; r.flushQ = true;
  setImmediate(() => {
    r.flushQ = false; if (!r.game) return; const ev = r.evq; r.evq = [];
    const names = r.seats.map(x => x.name);
    r.seats.forEach((x, i) => {
      if (!x.tok) return; const s = sessions.get(x.tok); if (!s || !s.ws) return;
      const p = r.prompts.get(i);
      send(s.ws, { k: 'st', you: i, tier: r.tier ? (({ id, name, base, tai }) => ({ id, name, base, tai }))(COINS.tierOf(r.tier)) : null, coin: r.coinRes ? r.coinRes[i] || null : null, g: r.game.view(i), names, avs: r.seats.map(y => y.av), ai: r.seats.map(y => !y.tok || !isOn(y.tok)), ev, tm: r.seats.map((_, j) => { const q = r.prompts.get(j); return q && q.timed && !q.fin ? { left: Math.max(0, q.deadline - Date.now()), limit: TURN_MS } : null }), prompt: p ? { pid: p.pid, req: p.req, left: Math.max(0, p.deadline - Date.now()), timed: !!p.timed, limit: p.timed ? TURN_MS : 0 } : null })
    })
  })
}

function startGame(r) {
  clearTimeout(r.autoTimer); r.autoAt = 0; r.started = true; r.coinRes = [null, null, null, null];
  let k = 0; for (let i = 0; i < 4; i++) if (!r.seats[i]) r.seats[i] = { tok: null, name: AIN[k++], av: 8 + i };
  r.prompts = new Map(); r.evq = []; r.pid = 0;
  const io = {
    isHuman: s => !!(r.seats[s].tok && isOn(r.seats[s].tok)),
    update: () => pushState(r),
    event: e => { if (e.k === 'deal') r.coinRes = [null, null, null, null]; r.evq.push(e); pushState(r); if (e.k === 'win' || e.k === 'drawgame') recordHand(r) },
    decide: (s, req) => new Promise(resolve => {
      const x = r.seats[s];
      if (!io.isHuman(s)) { const d = (AID[req.t] || 0) * SPEED; const f = () => resolve(r.game.dead ? null : r.game.ai(s, req)); return d ? setTimeout(f, d) : setImmediate(f) }
      const pid = ++r.pid, timed = req.t !== 'next' && humansOn(r) >= 2, to = req.t === 'next' ? TO.next : timed ? TURN_MS : AFK_MS;
      const p = { pid, req, deadline: Date.now() + to, resolve: null, timed };
      p.done = v => { if (p.fin) return; p.fin = true; clearTimeout(p.timer); if (r.prompts.get(s) === p) r.prompts.delete(s); resolve(v); pushState(r); if (req.t === 'next' && r.tier) setImmediate(() => checkBroke(r, s).catch(e => console.error('broke', e.message))) };
      p.ai = () => p.done(r.game.dead ? null : r.game.ai(s, req)); // 玩家離線／離開：電腦接手
      p.auto = () => p.done(r.game.dead ? null : r.game.timeoutAct(s, req)); // 逾時：做最安全的動作
      p.timer = setTimeout(p.auto, to);
      r.prompts.set(s, p); pushState(r)
    })
  };
  r.game = new Game({ names: r.seats.map(x => x.name), io, speed: SPEED, chi: r.chi });
  roomBroadcast(r); pushState(r);
  r.game.run().catch(e => { console.error('game crash', r.code, e); r.seats.forEach(x => { const s = x.tok && sessions.get(x.tok); s && send(s.ws, { k: 'err', m: '遊戲發生錯誤：' + e.message }) }) })
}

// 真人少於 2 位時（有人離線／離開）：還在倒數的步驟改成不計時
function retimePrompts(r) {
  if (!r.prompts || humansOn(r) >= 2) return;
  for (const p of r.prompts.values()) if (p.timed && !p.fin) { p.timed = false; clearTimeout(p.timer); p.deadline = Date.now() + AFK_MS; p.timer = setTimeout(p.auto, AFK_MS) }
  pushState(r)
}
function destroyRoom(r, why) {
  clearTimeout(r.autoTimer);
  if (r.game) { r.game.dead = true; for (const p of r.prompts.values()) p.done(null) }
  r.seats.forEach(x => { if (x && x.tok) { const s = sessions.get(x.tok); if (s && s.code === r.code) { s.code = null; send(s.ws, { k: 'closed', m: why }) } } });
  rooms.delete(r.code); console.log('room closed', r.code, why)
}
function leaveRoom(s) {
  const r = rooms.get(s.code); s.code = null; if (!r) return;
  const i = seatOf(r, s.token); if (i < 0) return;
  if (!r.started) r.seats[i] = null;
  else { r.seats[i].tok = null; r.seats[i].uid = null; r.seats[i].gid = null; r.seats[i].name += '(電腦代打)'; const p = r.prompts.get(i); p && p.ai(); pushState(r) }
  if (r.host === s.token) { const nx = r.seats.find(x => x && x.tok); r.host = nx ? nx.tok : null }
  if (!r.seats.some(x => x && x.tok)) return destroyRoom(r, '房間已無玩家');
  roomBroadcast(r); retimePrompts(r)
}
function bindSession(s, ws) {
  if (s.ws && s.ws !== ws) { try { s.ws.close(4000, 'replaced') } catch (e) { } }
  s.ws = ws; ws.sess = s; s.lastSeen = Date.now();
  send(ws, { k: 'session', token: s.token, name: s.name, av: s.av, code: s.code || null });
  const r = s.code && rooms.get(s.code);
  if (r) { r.emptySince = null; roomBroadcast(r); if (r.started) pushState(r) }
}

// ===== 戰績：每局結束記到有登入帳號的座位（電腦、訪客不記） =====
async function settleCoins(r, res, tier) {
  const bals = [0, 1, 2, 3].map(() => null);
  for (let s = 0; s < 4; s++) { const x = r.seats[s]; if (x && x.tok && (x.uid || x.gid)) bals[s] = await accounts.coins(x) }
  const st = COINS.settleTable(bals, res, tier);
  const pub = { tai: st.tai, dealerTai: st.dealerTai, pay: st.pay, base: st.base, perTai: st.perTai, howKind: st.howKind, how: st.how, from: st.from, w: st.w, formula: st.formula, payers: st.payers };
  for (let s = 0; s < 4; s++) {
    const x = r.seats[s];
    if (x && x.tok && (x.uid || x.gid) && st.applied[s]) await accounts.applyCoins(x, st.applied[s]).catch(e => console.error('applyCoins', e.message));
    if (r.coinRes) r.coinRes[s] = { ...pub, d: st.applied[s], raw: st.raw[s], bal: st.balsAfter[s], capped: st.capped[s] || st.payers.some(p => p.capped) };
    const ss = x && x.tok && sessions.get(x.tok); if (ss) sendWallet(ss);
  }
  pushState(r);
}
function recordHand(r) {
  const res = r.game && r.game.S.res; if (!res) return;
  const tier = r.tier ? COINS.tierOf(r.tier) : null;
  if (tier) settleCoins(r, res, tier).catch(e => console.error('coins', e.message));
  r.seats.forEach((x, s) => {
    if (!x || !x.uid) return;
    const win = res.w === s, how = res.how;
    const st = { games: 1, wins: win ? 1 : 0, zimo: win && (how === '自摸' || how === '八仙過海') ? 1 : 0, dealIns: res.w >= 0 && !win && res.from === s ? 1 : 0, tai: win ? res.tai + (res.dealerTai || 0) : 0, score: res.delta[s] | 0 };
    accounts.addResult(x.uid, st).then(() => { const ss = x.tok && sessions.get(x.tok); if (ss && ss.uid === x.uid) sendAcct(ss) }).catch(e => console.error('record', e.message))
  })
}
async function sendAcct(s, atok) {
  if (!s.uid) { send(s.ws, { k: 'acct', user: null }); return sendWallet(s) }
  const u = await accounts.byId(s.uid); if (!u) { s.uid = null; send(s.ws, { k: 'acct', user: null }); return sendWallet(s) }
  send(s.ws, { k: 'acct', user: pub(u), ...(atok ? { atok } : {}) }); sendWallet(s)
}
// ===== 遊戲幣（虛擬點數）=====
const coinRef = s => s.uid ? { uid: s.uid } : s.gid ? { gid: s.gid } : null;
async function sendWallet(s, extra) {
  try {
    const ref = coinRef(s); if (!ref) return send(s.ws, { k: 'wallet', coins: null, tiers: COINS.TIERS, ...extra });
    const d = await accounts.daily(ref), coins = d ? d.coins : null; // 讀取時順便做「每晚 12 點補足」（伺服器睡著時漏掉的也會補）
    send(s.ws, { k: 'wallet', coins, guest: !s.uid, tiers: COINS.TIERS, dailyFloor: COINS.DAILY_FLOOR, minEntry: COINS.MIN_ENTRY, nextRefillMs: COINS.msToNextMidnight(Date.now()), ...(d && d.topped ? { topped: { before: d.before, after: d.coins } } : {}), ...extra })
  } catch (e) { console.error('wallet', e.message) }
}
async function checkBroke(r, s) { // 每局結束按「下一局」後：餘額低於場館入場門檻 → 由電腦接手座位，回大廳
  const x = r.seats[s], t = COINS.tierOf(r.tier); if (!x || !x.tok || !t) return;
  const bal = await accounts.coins(x); if (bal == null || bal >= t.min) return;
  const ss = sessions.get(x.tok); if (!ss || ss.code !== r.code) return;
  send(ss.ws, { k: 'broke', bal, m: `餘額剩 ${bal} 幣，低於「${t.name}」的入場門檻 ${t.min} 幣，先回大廳吧` });
  leaveRoom(ss); send(ss.ws, { k: 'left' }); sendWallet(ss)
}
function makeRoom(s, tier) {
  const r = { code: newCode(), host: s.token, started: false, chi: true, fill: true, tier: tier || 0, seats: [{ tok: s.token, name: s.name, av: s.av, uid: s.uid || null, gid: s.gid || null }, null, null, null], created: Date.now() };
  if (tier) { r.autoAt = Date.now() + AUTO_MS; r.autoTimer = setTimeout(() => { if (!r.started && rooms.get(r.code) === r) startGame(r) }, AUTO_MS) }
  rooms.set(r.code, r); s.code = r.code; return r
}
const authTries = new Map(); // ip -> [時間...]，每分鐘最多 10 次登入／註冊
function authLimited(ip) { const now = Date.now(), a = (authTries.get(ip) || []).filter(t => now - t < 60000); a.push(now); authTries.set(ip, a); return a.length > (+process.env.AUTH_LIMIT || 10) }
function applyUser(s, u) {
  s.uid = u.id; s.name = Array.from(u.display).slice(0, 12).join(''); s.av = u.av;
  const r = s.code && rooms.get(s.code); if (r) { const i = seatOf(r, s.token); if (i >= 0 && !r.started) { r.seats[i].uid = u.id; r.seats[i].name = s.name; r.seats[i].av = s.av; roomBroadcast(r) } }
}

wss.on('connection', (ws, req) => {
  ws.ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  ws.isAlive = true; ws.on('pong', () => ws.isAlive = true);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw) } catch (e) { return }
    if (!m || typeof m.k !== 'string') return;
    if (m.k === 'hello') {
      let s = typeof m.token === 'string' && sessions.get(m.token);
      if (!s) { s = { token: crypto.randomBytes(16).toString('hex'), name: clean(m.name, 8) || '玩家', av: Math.abs(m.av | 0) % 12, ws: null, code: null, uid: null }; sessions.set(s.token, s) }
      if (validGid(m.gid)) s.gid = m.gid;
      bindSession(s, ws);
      // 帶著帳號憑證回來：自動登入
      if (m.atok && !s.uid) accounts.byToken(m.atok).then(u => { if (u) applyUser(s, u); else { send(ws, { k: 'acct', user: null, bad: 1 }); sendWallet(s) } if (u) sendAcct(s) }).catch(e => console.error('auth', e.message));
      else if (s.uid) sendAcct(s);
      else sendWallet(s);
      return
    }
    const s = ws.sess; if (!s) return;
    s.lastSeen = Date.now();
    if (m.k === 'ping') return send(ws, { k: 'pong' });
    if (m.k === 'register' || m.k === 'login') {
      if (authLimited(ws.ip)) return send(ws, { k: 'acctErr', m: '嘗試太多次，請一分鐘後再試' });
      const p = m.k === 'register' ? accounts.register(m.name, m.pw, m.av ?? s.av) : accounts.login(m.name, m.pw);
      p.then(({ user, token }) => { applyUser(s, user); sendAcct(s, token) }).catch(e => send(ws, { k: 'acctErr', m: /帳號|密碼|名稱/.test(e.message) ? e.message : '伺服器忙碌，請稍後再試' }));
      return
    }
    if (m.k === 'logout') { accounts.logout(m.atok).catch(() => { }); s.uid = null; const r = s.code && rooms.get(s.code); if (r && !r.started) { const i = seatOf(r, s.token); if (i >= 0) r.seats[i].uid = null; roomBroadcast(r) } send(ws, { k: 'acct', user: null }); return sendWallet(s) }
    if (m.k === 'me') return sendAcct(s);
    if (m.k === 'setname') { // 修改顯示名稱（所有註冊玩家；訪客用大廳的暱稱欄）
      if (!s.uid) return send(ws, { k: 'profErr', m: '登入後才能修改姓名' });
      if (authLimited(ws.ip)) return send(ws, { k: 'profErr', m: '操作太頻繁，請一分鐘後再試' });
      accounts.setDisplay(s.uid, m.name).then(u => { applyUser(s, u); sendAcct(s); send(ws, { k: 'profOk', name: u.display }) })
        .catch(e => send(ws, { k: 'profErr', m: /名稱|姓名|帳號/.test(e.message) ? e.message : '伺服器忙碌，請稍後再試' }));
      return
    }
    if (m.k === 'authnonce') { // Google／Apple 登入用的一次性 nonce（10 分鐘內有效、只能用一次）
      if (authLimited(ws.ip)) return send(ws, { k: 'acctErr', m: '嘗試太多次，請一分鐘後再試' });
      s.nonces = (s.nonces || []).filter(n => n.exp > Date.now()).slice(-4); const n = crypto.randomBytes(16).toString('hex'); s.nonces.push({ n, exp: Date.now() + 600000 });
      return send(ws, { k: 'authnonce', nonce: n, oauth: publicConfig(OAUTH) })
    }
    if (m.k === 'oauth') {
      if (authLimited(ws.ip)) return send(ws, { k: 'acctErr', m: '嘗試太多次，請一分鐘後再試' });
      const prov = m.provider === 'google' || m.provider === 'apple' ? m.provider : null, nn = typeof m.nonce === 'string' ? (s.nonces || []).find(x => x.n === m.nonce && x.exp > Date.now()) : null;
      if (!prov || !nn) return send(ws, { k: 'acctErr', m: '登入逾時，請重新點一次登入按鈕', retry: 1 });
      s.nonces = s.nonces.filter(x => x !== nn); // 一次性
      verifier.verify(prov, m.token, nn.n).then(id => accounts.oauthLogin({ ...id, name: id.name || (prov === 'apple' ? String(m.name || '') : ''), av: s.av }))
        .then(({ user, token, isNew }) => { applyUser(s, user); sendAcct(s, token); if (isNew) send(ws, { k: 'toast', m: `歡迎加入！已送你 ${COINS.ACCT_START} 枚遊戲幣` }) })
        .catch(e => { console.error('oauth', prov, e.message); send(ws, { k: 'acctErr', m: /登入|驗證|開通|過期/.test(e.message) ? e.message : '伺服器忙碌，請稍後再試', retry: 1 }) });
      return
    }
    if (m.k === 'profile' || m.k === 'create' || m.k === 'join' || m.k === 'play') { if (m.name != null && !s.uid) s.name = clean(m.name, 8) || s.name; if (m.av != null) { s.av = Math.abs(m.av | 0) % 12; if (s.uid) accounts.setAv(s.uid, s.av).catch(() => { }) } }
    if (m.k === 'create') {
      if (s.code && rooms.has(s.code)) leaveRoom(s);
      const r = makeRoom(s, 0); console.log('room created', r.code); return roomBroadcast(r)
    }
    if (m.k === 'play') { // 場館快速配對：進同級的公開桌，等不到人就由電腦補位
      const t = COINS.tierOf(m.tier); if (!t) return;
      const ref = coinRef(s); if (!ref) return send(ws, { k: 'err', m: '請重新整理頁面後再試' });
      accounts.wallet(ref).then(bal => {
        if (bal == null) return send(ws, { k: 'err', m: '讀不到遊戲幣，請稍後再試' });
        if (!COINS.canEnter(bal, t)) { sendWallet(s); return send(ws, { k: 'err', m: `「${t.name}」需要 ${t.min} 幣才能入場，你還差 ${COINS.need(bal, t)} 幣` }) }
        if (!s.ws || s.ws.readyState !== 1) return;
        if (s.code && rooms.has(s.code)) leaveRoom(s);
        let r = [...rooms.values()].find(q => q.tier === t.id && !q.started && q.seats.some(x => !x));
        if (!r) { r = makeRoom(s, t.id); console.log('tier room created', t.id, r.code) }
        else { const i = r.seats.findIndex(x => !x); r.seats[i] = { tok: s.token, name: s.name, av: s.av, uid: s.uid || null, gid: s.gid || null }; s.code = r.code }
        if (r.seats.every(Boolean)) return startGame(r);
        roomBroadcast(r)
      }).catch(e => { console.error('play', e.message); send(ws, { k: 'err', m: '伺服器忙碌，請稍後再試' }) });
      return
    }
    if (m.k === 'join') {
      const code = clean(m.code, 6).toUpperCase(), r = rooms.get(code);
      if (!r) return send(ws, { k: 'err', m: '找不到房間 ' + code });
      if (s.code === code && seatOf(r, s.token) >= 0) return roomBroadcast(r);
      if (r.started) return send(ws, { k: 'err', m: '這個房間已經開始遊戲了' });
      if (r.tier) return send(ws, { k: 'err', m: '這是公開場館的桌，請從大廳點場館入座' });
      const i = r.seats.findIndex(x => !x); if (i < 0) return send(ws, { k: 'err', m: '房間已滿（4人）' });
      if (s.code && rooms.has(s.code)) leaveRoom(s);
      r.seats[i] = { tok: s.token, name: s.name, av: s.av, uid: s.uid || null, gid: s.gid || null }; s.code = code; return roomBroadcast(r)
    }
    const r = s.code && rooms.get(s.code); if (!r) return;
    if (m.k === 'leave') { leaveRoom(s); return send(ws, { k: 'left' }) }
    if (m.k === 'opt' && r.host === s.token && !r.started) { if (m.chi != null) r.chi = !!m.chi; if (m.fill != null && !r.tier) r.fill = !!m.fill; return roomBroadcast(r) }
    if (m.k === 'start' && r.host === s.token && !r.started) {
      if (r.fill === false && !r.tier && r.seats.filter(x => x && x.tok).length < 4) return send(ws, { k: 'err', m: '已關閉電腦補位，要 4 位真人到齊才能開始（或打開「空位由電腦補上」）' });
      return startGame(r)
    }
    if (m.k === 'ans' && r.started) { const i = seatOf(r, s.token), p = r.prompts.get(i); if (p && p.pid === m.pid) p.done(m.v); return }
  });
  ws.on('close', () => {
    const s = ws.sess; if (!s || s.ws !== ws) return; s.ws = null; s.lastSeen = Date.now();
    const r = s.code && rooms.get(s.code); if (!r) return;
    if (r.started) { const i = seatOf(r, s.token), p = r.prompts.get(i); if (p) setTimeout(() => p.ai(), 300); retimePrompts(r); pushState(r) }
    roomBroadcast(r)
  })
});
// 心跳與清理
setInterval(() => { wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; try { ws.ping() } catch (e) { } }) }, 25000);
setInterval(() => {
  const now = Date.now();
  for (const r of [...rooms.values()]) {
    if (!r.started) { // 大廳：斷線超過 90 秒的人移出
      r.seats.forEach((x, i) => { if (x && x.tok && !isOn(x.tok)) { const s = sessions.get(x.tok); if (s && now - (s.lastSeen || 0) > 90000) { s.code = null; r.seats[i] = null; if (r.host === x.tok) { const nx = r.seats.find(y => y && y.tok); r.host = nx ? nx.tok : null } roomBroadcast(r) } } });
    }
    const anyOn = r.seats.some(x => x && x.tok && isOn(x.tok)), anyTok = r.seats.some(x => x && x.tok);
    if (!anyTok) { destroyRoom(r, '房間已無玩家'); continue }
    if (!anyOn) { r.emptySince = r.emptySince || now; if (now - r.emptySince > (r.started ? 10 * 60000 : 3 * 60000)) destroyRoom(r, '所有玩家離線過久') } else r.emptySince = null;
  }
  for (const [t, s] of sessions) if (!s.ws && !s.code && now - (s.lastSeen || 0) > 3600000) sessions.delete(t);
}, 15000);
srv.on('error', e => { console.error('server error', e); process.exit(1) });
const HOST = process.env.HOST || '0.0.0.0';
// 每晚 12 點（台北）自動補足：醒著時每 20 秒看一次日期有沒有換；啟動時也補做一次（Render 免費版會休眠）
let lastDailyDay = null;
async function dailyJob() {
  const day = COINS.taipeiDay(Date.now()); if (day === lastDailyDay) return; lastDailyDay = day;
  try {
    const r = await accounts.dailyAll(); console.log('daily refill', day, JSON.stringify(r));
    for (const s of sessions.values()) if (s.ws && s.ws.readyState === 1 && !s.code) sendWallet(s) // 在大廳的人立刻看到餘額更新
  } catch (e) { lastDailyDay = null; console.error('daily refill failed', e.message) }
}
setInterval(dailyJob, 20000);
accounts.init().catch(e => { console.error('account store init failed, falling back to file store:', e.message); accounts = new Accounts({ url: '' }); return accounts.init() })
  .then(() => dailyJob()).then(() => srv.listen(PORT, HOST, () => console.log(new Date().toISOString(), `listening http://${HOST}:${PORT}`, 'speed', SPEED, 'store', accounts.kind)));
// 優雅關機：Render 重新部署／休眠前會送 SIGTERM（預設 30 秒後才 SIGKILL）
function shutdown(sig) {
  if (shuttingDown) return; shuttingDown = true;
  console.log(new Date().toISOString(), sig, 'received, shutting down');
  wss.clients.forEach(ws => { send(ws, { k: 'restart', m: '伺服器重新啟動中，稍後會自動重新連線…' }); try { ws.close(1012, 'server restart') } catch (e) { } });
  for (const r of rooms.values()) if (r.game) r.game.dead = true;
  try { accounts.flush() } catch (e) { }
  srv.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('uncaughtException', e => console.error('uncaught', e));
