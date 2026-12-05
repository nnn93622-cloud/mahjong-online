// Google／Apple 登入：ID token 驗證（用測試用的 RSA 金鑰簽，不連外網）＋帳號串接（檔案版必測；有 pg-mem 時也測 Postgres 版）
const assert = require('assert'), crypto = require('crypto'), os = require('os'), path = require('path'), fs = require('fs');
const { Verifier, configFromEnv, publicConfig } = require('../oauth'), { Accounts } = require('../store');
let pass = 0, fail = 0;
const ok = async (tag, n, f) => { try { await f(); pass++; console.log('PASS', tag, n) } catch (e) { fail++; console.log('FAIL', tag, n, e.stack.split('\n').slice(0, 2).join(' ')) } };
const b64u = b => Buffer.from(b).toString('base64url');
const mkKey = kid => { const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }); return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } } };
const sign = (key, claims, head = {}) => { const h = b64u(JSON.stringify({ alg: 'RS256', kid: key.kid, typ: 'JWT', ...head })), p = b64u(JSON.stringify(claims)); return h + '.' + p + '.' + b64u(crypto.sign('RSA-SHA256', Buffer.from(h + '.' + p), key.privateKey)) };
const NOW = Date.parse('2026-12-06T10:00:00Z'), T = Math.floor(NOW / 1000);
const GID = 'google-client-id.apps.googleusercontent.com', AID = 'com.example.mahjong.web';
(async () => {
  const gk = mkKey('g1'), ak = mkKey('a1'), evil = mkKey('g1'); // evil：同 kid、不同金鑰（偽造簽章）
  let fetches = []; const jwks = { 'https://www.googleapis.com/oauth2/v3/certs': { keys: [gk.jwk] }, 'https://appleid.apple.com/auth/keys': { keys: [ak.jwk] } };
  const V = new Verifier({ google: { clientId: GID }, apple: { clientId: AID } }, { fetchJson: async u => { fetches.push(u); return jwks[u] } });
  const gc = (o = {}) => ({ iss: 'https://accounts.google.com', aud: GID, sub: 'g-111', email: 'Amy@Gmail.com', email_verified: true, name: '小美', nonce: 'N1', iat: T - 10, exp: T + 3000, ...o });
  const ac = (o = {}) => ({ iss: 'https://appleid.apple.com', aud: AID, sub: 'a.222.xyz', email: 'amy@gmail.com', email_verified: 'true', nonce: 'N2', iat: T - 10, exp: T + 3000, ...o });
  const bad = async (p, tok, nonce, re) => assert.rejects(V.verify(p, tok, nonce, NOW), re);

  await ok('verify', 'Google：合法 token 通過，取出 sub／email／驗證狀態／姓名', async () => {
    const r = await V.verify('google', sign(gk, gc()), 'N1', NOW); assert.deepStrictEqual(r, { provider: 'google', pid: 'g-111', email: 'Amy@Gmail.com', emailVerified: true, name: '小美' }) });
  await ok('verify', 'Google：iss 也接受不帶 https:// 的 accounts.google.com', async () => { await V.verify('google', sign(gk, gc({ iss: 'accounts.google.com' })), 'N1', NOW) });
  await ok('verify', 'Apple：合法 token 通過（email_verified 為字串 "true" 也認）', async () => { const r = await V.verify('apple', sign(ak, ac()), 'N2', NOW); assert.strictEqual(r.pid, 'a.222.xyz'); assert.strictEqual(r.emailVerified, true) });
  await ok('verify', 'Apple：nonce 為 SHA-256 雜湊值也接受', async () => { await V.verify('apple', sign(ak, ac({ nonce: crypto.createHash('sha256').update('N2').digest('hex') })), 'N2', NOW) });
  await ok('verify', '簽章被竄改／用別把金鑰簽 → 拒絕', async () => {
    await bad('google', sign(evil, gc()), 'N1', /簽章/);
    const t = sign(gk, gc()).split('.'); t[1] = b64u(JSON.stringify(gc({ sub: 'someone-else' }))); await bad('google', t.join('.'), 'N1', /簽章/) });
  await ok('verify', 'aud 不是我們的 client id → 拒絕（別家 App 的 token 不能拿來登入）', async () => { await bad('google', sign(gk, gc({ aud: 'other.apps.googleusercontent.com' })), 'N1', /用戶端 ID/); await bad('apple', sign(ak, ac({ aud: 'com.other' })), 'N2', /用戶端 ID/) });
  await ok('verify', 'iss 不對、過期、未來簽發 → 拒絕', async () => {
    await bad('google', sign(gk, gc({ iss: 'https://evil.example.com' })), 'N1', /發行者/); await bad('apple', sign(ak, ac({ iss: 'https://accounts.google.com' })), 'N2', /發行者/);
    await bad('google', sign(gk, gc({ exp: T - 100 })), 'N1', /過期/); await bad('google', sign(gk, gc({ iat: T + 9999 })), 'N1', /時間/) });
  await ok('verify', 'nonce 不符或缺少 → 拒絕（防重放）', async () => { await bad('google', sign(gk, gc()), 'OTHER', /nonce/); const c = gc(); delete c.nonce; await bad('google', sign(gk, c), 'N1', /nonce/) });
  await ok('verify', 'alg=none／HS256／亂格式／過長 → 拒絕', async () => {
    const h = b64u(JSON.stringify({ alg: 'none', kid: 'g1' })), p = b64u(JSON.stringify(gc())); await bad('google', h + '.' + p + '.', 'N1', /無效/);
    await bad('google', sign(gk, gc(), { alg: 'HS256' }), 'N1', /無效/); await bad('google', 'abc', 'N1', /無效/); await bad('google', 'a'.repeat(7000), 'N1', /無效/); await bad('google', null, 'N1', /無效/) });
  await ok('verify', '沒設 client id 的登入方式 → 「尚未開通」', async () => { const V2 = new Verifier({ google: null, apple: null }, { fetchJson: async () => ({ keys: [] }) }); await assert.rejects(V2.verify('google', sign(gk, gc()), 'N1', NOW), /尚未開通/) });
  await ok('verify', '金鑰輪替：未知 kid 先擋（60 秒內不重抓）；超過 60 秒後遇到新 kid 會重抓成功', async () => {
    let n = 0; const V4 = new Verifier({ google: { clientId: GID } }, { fetchJson: async () => ++n === 1 ? { keys: [mkKey('old').jwk] } : { keys: [gk.jwk] } });
    await assert.rejects(V4.verify('google', sign(gk, gc()), 'N1', NOW), /金鑰/); // 60 秒內不重抓
    const r = await V4.verify('google', sign(gk, gc()), 'N1', NOW + 61e3);
    assert.strictEqual(r.pid, 'g-111'); assert.strictEqual(n, 2) });
  await ok('config', '環境變數沒設＝兩個都「尚未開通」；設了才出現 client id，且不外洩其他變數', () => {
    assert.deepStrictEqual(publicConfig(configFromEnv({})), { google: null, apple: null });
    const c = publicConfig(configFromEnv({ GOOGLE_CLIENT_ID: ' abc ', APPLE_CLIENT_ID: 'svc.id', APPLE_REDIRECT_URI: 'https://x/', APPLE_PRIVATE_KEY: 'SECRET' }));
    assert.deepStrictEqual(c, { google: { clientId: 'abc' }, apple: { clientId: 'svc.id', redirectURI: 'https://x/' } }); assert(!JSON.stringify(c).includes('SECRET')) });

  // ---- 帳號串接 ----
  async function suite(tag, mk) {
    const A = await mk();
    const g = { provider: 'google', pid: 'g-111', email: 'amy@gmail.com', emailVerified: true, name: '小美' };
    let first;
    await ok(tag, '第一次 Google 登入＝建立新帳號、5000 幣、拿到登入憑證', async () => {
      first = await A.oauthLogin(g); assert.strictEqual(first.isNew, true); assert.strictEqual(first.user.display, '小美'); assert.strictEqual(await A.coins({ uid: first.user.id }), 5000);
      const u = await A.byToken(first.token); assert.strictEqual(u.id, first.user.id) });
    await ok(tag, '同一個 Google 帳號再登入＝同一個帳號（不重複建立、不重置幣）', async () => {
      await A.applyCoins({ uid: first.user.id }, -1234); const r = await A.oauthLogin({ ...g, name: '改過名' }); assert.strictEqual(r.isNew, false); assert.strictEqual(r.user.id, first.user.id); assert.strictEqual(await A.coins({ uid: first.user.id }), 3766) });
    await ok(tag, 'Apple 用同一個已驗證 email 登入＝進同一個帳號；之後只靠 Apple id 也進得去（email 可不再提供）', async () => {
      const r = await A.oauthLogin({ provider: 'apple', pid: 'a.222', email: 'AMY@gmail.com', emailVerified: true, name: '' }); assert.strictEqual(r.user.id, first.user.id); assert.strictEqual(r.isNew, false);
      const r2 = await A.oauthLogin({ provider: 'apple', pid: 'a.222', email: null, emailVerified: false, name: '' }); assert.strictEqual(r2.user.id, first.user.id) });
    await ok(tag, 'email 未驗證 → 不串接（避免冒用別人的 email 接管帳號），另開新帳號、新人 5000 幣', async () => {
      const r = await A.oauthLogin({ provider: 'apple', pid: 'a.evil', email: 'amy@gmail.com', emailVerified: false, name: '小美' }); assert.notStrictEqual(r.user.id, first.user.id); assert.strictEqual(r.isNew, true); assert.notStrictEqual(r.user.display, '小美'); assert.strictEqual(await A.coins({ uid: r.user.id }), 5000) });
    await ok(tag, '沒給姓名時預設「玩家xxxx」（不拿 email 當名字）；特殊符號被清掉；不雅姓名改用預設', async () => {
      const r = await A.oauthLogin({ provider: 'google', pid: 'g-2', email: 'bob.lin@x.com', emailVerified: true, name: '' }); assert(/^玩家\d{4}$/.test(r.user.display), r.user.display);
      const r2 = await A.oauthLogin({ provider: 'google', pid: 'g-3', email: null, emailVerified: false, name: '<b>X</b>' }); assert(!/[<>]/.test(r2.user.display) && r2.user.display.length >= 1);
      const r3 = await A.oauthLogin({ provider: 'apple', pid: 'a-9', email: null, emailVerified: false, name: 'FUCK you' }); assert(/^玩家\d{4}$/.test(r3.user.display), r3.user.display);
      const r4 = await A.oauthLogin({ provider: 'google', pid: 'g-5', email: null, emailVerified: false, name: '一二三四五六七八九十甲乙丙丁' }); assert.strictEqual(Array.from(r4.user.display).length, 12) });
    await ok(tag, '改顯示名稱：帳密／Google／Apple 玩家都可以；trim、1–12 字、可重複、登入不受影響', async () => {
      const pw = await A.register('Namer1', 'secret12', 0), gg = (await A.oauthLogin({ provider: 'google', pid: 'g-ren', email: null, emailVerified: false, name: '舊名' })).user, ap = (await A.oauthLogin({ provider: 'apple', pid: 'a-ren', email: null, emailVerified: false, name: '' })).user;
      let u = await A.setDisplay(pw.user.id, '  小明  同學 '); assert.strictEqual(u.display, '小明 同學');
      u = await A.setDisplay(gg.id, 'A'); assert.strictEqual(u.display, 'A'); // 最短 1 字
      u = await A.setDisplay(ap.id, 'A'); assert.strictEqual(u.display, 'A'); // 可以重複
      u = await A.setDisplay(gg.id, '一二三四五六七八九十甲乙丙丁'); assert.strictEqual(Array.from(u.display).length, 12);
      u = await A.setDisplay(ap.id, '<img src=x onerror=alert(1)>'); assert(!/[<>"'&]/.test(u.display) && u.display.length > 0, u.display);
      assert.strictEqual((await A.byId(pw.user.id)).display, '小明 同學'); // 真的存進去了
      assert.strictEqual((await A.login('Namer1', 'secret12')).user.id, pw.user.id); // 帳號密碼登入不受影響
      assert.strictEqual((await A.oauthLogin({ provider: 'google', pid: 'g-ren', email: null, emailVerified: false, name: '又換了' })).user.display, Array.from('一二三四五六七八九十甲乙丙丁').slice(0, 12).join('')); // 再登入不會蓋掉自訂名稱
      const top = await A.top(50); assert(Array.isArray(top)) });
    await ok(tag, '改名驗證：空白、純空白、不是字串、不雅字詞（含大小寫／夾符號）都拒絕；排行榜顯示新名稱', async () => {
      const u = (await A.register('Namer2', 'secret12', 0)).user;
      for (const bad of ['', '   ', '\n\t', null, 123, undefined]) await assert.rejects(A.setDisplay(u.id, bad), /名稱/);
      for (const bad of ['FuCk', 'f.u.c.k me', '幹你娘', '他 媽 的', 'SHIT123']) await assert.rejects(A.setDisplay(u.id, bad), /不適當/);
      await assert.rejects(A.setDisplay(999999, 'ok'), /找不到/);
      await A.addResult(u.id, { games: 1, wins: 1, score: 99 }); await A.setDisplay(u.id, '榜首');
      const top = await A.top(50); assert(top.some(x => x.name === '榜首')) });
    await ok(tag, 'OAuth 帳號沒有可用密碼（不能用帳密登入）；既有帳密帳號不受影響', async () => {
      await assert.rejects(A.login('小美', ''), /帳號或密碼錯誤/); await assert.rejects(A.login('小美', 'password1'), /帳號或密碼錯誤/);
      const p = await A.register('Plain1', 'secret12', 0); assert.strictEqual((await A.login('Plain1', 'secret12')).user.id, p.user.id) });
    await ok(tag, '不合法 provider／空 id 拒絕', async () => { await assert.rejects(A.oauthLogin({ provider: 'x', pid: '1' }), /不完整/); await assert.rejects(A.oauthLogin({ provider: 'google', pid: '' }), /不完整/) });
    await ok(tag, '新帳號第一次讀錢包：5000 幣不被每晚補足動到', async () => { assert.strictEqual(await A.wallet({ uid: first.user.id }, NOW), 3766) /* 3766 ≥ 1000 不補也不扣 */ });
    if (A.flush) A.flush(); return A
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjoauth-'));
  await suite('file', () => new Accounts({ url: '', dir }).init());
  await new Promise(r => setTimeout(r, 500));
  await ok('file', '重啟後身分還在：同一個 Google 帳號回到同一個帳號', async () => { const A = await new Accounts({ url: '', dir }).init(); const r = await A.oauthLogin({ provider: 'google', pid: 'g-111', email: null, emailVerified: false, name: '' }); assert.strictEqual(r.isNew, false); assert.strictEqual(r.user.display, '小美') });
  let pgmem = null; try { pgmem = require(process.env.PG_MEM || 'pg-mem') } catch (e) { }
  if (pgmem) { const db = pgmem.newDb(); const { Pool } = db.adapters.createPg(); await suite('postgres(pg-mem)', () => new Accounts({ url: 'postgres://x@localhost/x', Pool }).init()) } else console.log('SKIP postgres（沒有安裝 pg-mem）');
  console.log(`unit oauth: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
})();
