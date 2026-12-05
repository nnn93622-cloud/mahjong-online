// 伺服器層（真 WebSocket）：每晚補足（啟動補做＋連線時懶補）、Google／Apple 登入全流程（用測試金鑰，不連外網）
const { spawn } = require('child_process'), WebSocket = require('ws'), os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert'), crypto = require('crypto');
const C = require('../coins');
const PORT = 19000 + (process.pid % 90), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjoa-'));
let pass = 0, fail = 0;
const ok = async (n, f) => { try { await f(); pass++; console.log('PASS', n) } catch (e) { fail++; console.log('FAIL', n, e.message) } };
const b64u = b => Buffer.from(b).toString('base64url');
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
fs.writeFileSync(path.join(dir, 'jwks.json'), JSON.stringify({ google: { keys: [jwk] }, apple: { keys: [jwk] } }));
const sign = claims => { const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' })), p = b64u(JSON.stringify(claims)); return h + '.' + p + '.' + b64u(crypto.sign('RSA-SHA256', Buffer.from(h + '.' + p), privateKey)) };
const GCID = 'test-google.apps.googleusercontent.com';
function client(gid) {
  const c = { msgs: [], ws: new WebSocket(`ws://localhost:${PORT}/ws`) }; c.ws.on('message', d => c.msgs.push(JSON.parse(d)));
  c.send = o => c.ws.send(JSON.stringify(o)); c.open = new Promise(r => c.ws.on('open', r));
  c.wait = (k, ms = 6000, from = 0, f = () => true) => new Promise((res, rej) => { const t0 = Date.now(), t = () => { const m = c.msgs.slice(from).find(x => x.k === k && f(x)); if (m) res(m); else if (Date.now() - t0 > ms) rej(new Error('timeout waiting ' + k)); else setTimeout(t, 30) }; t() });
  c.hello = async () => { await c.open; c.send({ k: 'hello', gid, name: '測' }); return c.wait('wallet') };
  return c;
}
(async () => {
  const today = C.taipeiDay(Date.now()), yest = C.taipeiDay(Date.now() - 86400000);
  const G = { low: '10'.repeat(16), high: '20'.repeat(16), asleep: '30'.repeat(16), done: '40'.repeat(16) }, at = Date.now();
  fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ users: {}, tokens: {}, idents: {}, seq: 0, guests: {
    [G.low]: { coins: 300, refillDay: yest, at }, [G.high]: { coins: 7777, refillDay: yest, at }, [G.asleep]: { coins: 0, refillDay: yest, at }, [G.done]: { coins: 300, refillDay: today, at } } }));
  const srv = spawn('node', ['server.js'], { env: { ...process.env, PORT, DATA_DIR: dir, SPEED: 0, DATABASE_URL: '', AUTH_LIMIT: 1000, GOOGLE_CLIENT_ID: GCID, APPLE_CLIENT_ID: '', MJ_OAUTH_TEST_JWKS: path.join(dir, 'jwks.json') }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1800));
  await ok('伺服器啟動時補做昨晚漏掉的補足（模擬休眠）：存檔裡低於 1000 的變 1000、高於的不動、今天已補過的不動', async () => {
    await new Promise(r => setTimeout(r, 600)); const d = JSON.parse(fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8')).guests;
    assert.strictEqual(d[G.low].coins, 1000); assert.strictEqual(d[G.asleep].coins, 1000); assert.strictEqual(d[G.high].coins, 7777); assert.strictEqual(d[G.done].coins, 300); for (const g of Object.values(G)) assert.strictEqual(d[g].refillDay, today) });
  await ok('今天已補過的訪客連線：餘額維持 300（要等今晚 12 點）', async () => { const c = client(G.done), w = await c.hello(); assert.strictEqual(w.coins, 300); assert.strictEqual(w.topped, undefined); c.ws.close() });
  await ok('/api/config：只有 Google 設定了；Apple 尚未開通；沒有任何祕密', async () => {
    const r = await (await fetch(`http://localhost:${PORT}/api/config`)).json(); assert.deepStrictEqual(r, { oauth: { google: { clientId: GCID }, apple: null } }) });
  const c = client('50'.repeat(16)); await c.hello();
  const nonce = async () => { const n = c.msgs.length; c.send({ k: 'authnonce' }); return (await c.wait('authnonce', 4000, n)).nonce };
  const claims = (nonce, o = {}) => ({ iss: 'https://accounts.google.com', aud: GCID, sub: 'g-e2e-1', email: 'e2e@gmail.com', email_verified: true, name: '測試阿美', nonce, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 600, ...o });
  await ok('authnonce 回傳設定（google 有、apple 無）', async () => { const n = c.msgs.length; c.send({ k: 'authnonce' }); const m = await c.wait('authnonce', 4000, n); assert(/^[a-f0-9]{32}$/.test(m.nonce)); assert(m.oauth.google && m.oauth.apple === null) });
  let uid;
  await ok('Google 登入成功：新帳號 5000 幣、登入憑證、顯示名稱', async () => {
    const nn = await nonce(), n = c.msgs.length; c.send({ k: 'oauth', provider: 'google', token: sign(claims(nn)), nonce: nn });
    const a = await c.wait('acct', 6000, n, x => x.user); assert.strictEqual(a.user.name, '測試阿美'); assert(a.atok && a.atok.length > 20); assert.strictEqual(a.user.coins, 5000);
    const w = await c.wait('wallet', 4000, n, x => !x.guest); assert.strictEqual(w.coins, 5000); const t = await c.wait('toast', 3000, n); assert(/5000/.test(t.m)); uid = a.user.name });
  await ok('nonce 只能用一次：重放同一個 token 失敗', async () => {
    const nn = await nonce(), tok = sign(claims(nn)); let n = c.msgs.length; c.send({ k: 'oauth', provider: 'google', token: tok, nonce: nn }); await c.wait('acct', 6000, n);
    n = c.msgs.length; c.send({ k: 'oauth', provider: 'google', token: tok, nonce: nn }); const e = await c.wait('acctErr', 4000, n); assert(/逾時|重新/.test(e.m)) });
  await ok('伺服器沒發過的 nonce／nonce 與 token 不符／簽章錯／aud 錯 → 全部拒絕', async () => {
    let n = c.msgs.length; c.send({ k: 'oauth', provider: 'google', token: sign(claims('forged')), nonce: 'forged' }); assert(/逾時/.test((await c.wait('acctErr', 4000, n)).m));
    let nn = await nonce(); n = c.msgs.length; c.send({ k: 'oauth', provider: 'google', token: sign(claims('different')), nonce: nn }); assert(/nonce/.test((await c.wait('acctErr', 4000, n)).m));
    nn = await nonce(); n = c.msgs.length; const bad = sign(claims(nn)).split('.'); bad[2] = bad[2].slice(0, -4) + 'AAAA'; c.send({ k: 'oauth', provider: 'google', token: bad.join('.'), nonce: nn }); assert(/簽章/.test((await c.wait('acctErr', 4000, n)).m));
    nn = await nonce(); n = c.msgs.length; c.send({ k: 'oauth', provider: 'google', token: sign(claims(nn, { aud: 'x' })), nonce: nn }); assert(/用戶端/.test((await c.wait('acctErr', 4000, n)).m)) });
  await ok('Apple 沒開通：直接回「尚未開通」', async () => { const nn = await nonce(), n = c.msgs.length; c.send({ k: 'oauth', provider: 'apple', token: sign(claims(nn)), nonce: nn }); assert(/尚未開通/.test((await c.wait('acctErr', 4000, n)).m)) });
  await ok('另一個瀏覽器用同一個 Google 帳號登入：回到同一個帳號，不重送幣', async () => {
    const c2 = client('60'.repeat(16)); await c2.hello(); c2.send({ k: 'authnonce' }); const nn = (await c2.wait('authnonce')).nonce;
    c2.send({ k: 'oauth', provider: 'google', token: sign(claims(nn)), nonce: nn }); const a = await c2.wait('acct', 6000, 0, x => x.user); assert.strictEqual(a.user.name, uid); assert.strictEqual(c2.msgs.some(m => m.k === 'toast'), false); c2.ws.close() });
  await ok('Google 登入後可正常進場館（走原本的 5000 幣規則）', async () => { const n = c.msgs.length; c.send({ k: 'play', tier: 2, name: 'x', av: 1 }); const r = await c.wait('room', 4000, n); assert.strictEqual(r.room.tier.id, 2) });
  await ok('ws 改名：登入後可改，訪客不行；非法名稱被擋；改完 acct 帶新名稱並寫入檔案', async () => {
    let n = c.msgs.length; c.send({ k: 'setname', name: '  新 名字  ' }); const o = await c.wait('profOk', 4000, n); assert.strictEqual(o.name, '新 名字');
    const a = await c.wait('acct', 4000, n, x => x.user && x.user.name === '新 名字'); assert(a);
    n = c.msgs.length; c.send({ k: 'setname', name: '   ' }); assert(/空白/.test((await c.wait('profErr', 4000, n)).m));
    n = c.msgs.length; c.send({ k: 'setname', name: 'fuck' }); assert(/不適當/.test((await c.wait('profErr', 4000, n)).m));
    const gst = client('70'.repeat(16)); await gst.hello(); gst.send({ k: 'setname', name: '偷改' }); assert(/登入/.test((await gst.wait('profErr')).m)); gst.ws.close();
    await new Promise(r => setTimeout(r, 600)); assert(Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8')).users).some(u => u.display === '新 名字')) });
  c.ws.close(); srv.kill();
  console.log(`e2e oauth/daily: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
})().catch(e => { console.log('FAIL', e.message); process.exit(1) });
