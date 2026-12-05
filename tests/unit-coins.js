// 遊戲幣：結算、場館門檻、補給、帳號升級、排行榜欄位（檔案版必測；有 pg-mem 時也測 Postgres 版）
const assert = require('assert'), os = require('os'), path = require('path'), fs = require('fs');
const C = require('../coins'), { Accounts } = require('../store');
let pass = 0, fail = 0;
const ok = async (tag, n, f) => { try { await f(); pass++; console.log('PASS', tag, n) } catch (e) { fail++; console.log('FAIL', tag, n, e.message) } };
const GID = 'a'.repeat(32), GID2 = 'b'.repeat(32);
(async () => {
  // ---- 純計算 ----
  await ok('pure', '四個場館：每點幣值與入場門檻遞增', () => { assert.strictEqual(C.TIERS.length, 4); for (let i = 1; i < 4; i++) { assert(C.TIERS[i].stake > C.TIERS[i - 1].stake && C.TIERS[i].min > C.TIERS[i - 1].min) } });
  await ok('pure', '訪客 1000 幣只能進第 1 級，其餘顯示「差 N」', () => {
    const e = C.TIERS.map(t => C.canEnter(C.GUEST_START, t)); assert.deepStrictEqual(e, [true, false, false, false]);
    assert.deepStrictEqual(C.TIERS.map(t => C.need(C.GUEST_START, t)), [0, 1000, 7000, 29000]) });
  await ok('pure', '新註冊 5000 幣可進第 1~2 級，第 3、4 級鎖住', () => {
    assert.deepStrictEqual(C.TIERS.map(t => C.canEnter(C.ACCT_START, t)), [true, true, false, false]);
    assert.deepStrictEqual(C.TIERS.map(t => C.need(C.ACCT_START, t)), [0, 0, 3000, 25000]) });
  await ok('pure', '結算＝既有點數 × 每點幣值', () => { const t = C.TIERS[1]; assert.strictEqual(C.settle(5000, 7, t).applied, 140); assert.strictEqual(C.settle(5000, -7, t).applied, -140); assert.strictEqual(C.settle(5000, 0, t).applied, 0) });
  await ok('pure', '輸家最多輸到餘額 0，不會變負數', () => { const s = C.settle(60, -40, C.TIERS[0]); assert.strictEqual(s.bal, 0); assert.strictEqual(s.applied, -60); assert(s.capped); assert.strictEqual(C.settle(0, -5, C.TIERS[0]).bal, 0) });
  await ok('pure', '餘額低於最低場門檻才能領補給', () => { assert(C.canRefill(0) && C.canRefill(99) && !C.canRefill(100) && !C.canRefill(1000)) });

  // ---- 儲存層 ----
  async function suite(tag, mk) {
    const A = await mk();
    await ok(tag, '訪客第一次出現＝1000 幣，同一個 gid 再讀取不重置', async () => { assert.strictEqual(await A.coins({ gid: GID }), 1000); await A.settleHand({ gid: GID }, 3, C.TIERS[0]); assert.strictEqual(await A.coins({ gid: GID }), 1015); assert.strictEqual(await A.coins({ gid: GID }), 1015) });
    await ok(tag, '不同訪客各自獨立；非法 gid 沒有錢包', async () => { assert.strictEqual(await A.coins({ gid: GID2 }), 1000); assert.strictEqual(await A.coins({ gid: 'x' }), null); assert.strictEqual(await A.coins({}), null) });
    const u = (await A.register('Coiner', 'secret1', 1)).user;
    await ok(tag, '新註冊帳號 5000 幣', async () => { assert.strictEqual(await A.coins({ uid: u.id }), 5000) });
    await ok(tag, '會員結算：贏加輸減，每點幣值依場館', async () => {
      let r = await A.settleHand({ uid: u.id }, 10, C.TIERS[1]); assert.strictEqual(r.applied, 200); assert.strictEqual(await A.coins({ uid: u.id }), 5200);
      r = await A.settleHand({ uid: u.id }, -4, C.TIERS[2]); assert.strictEqual(r.applied, -200); assert.strictEqual(await A.coins({ uid: u.id }), 5000) });
    await ok(tag, '損失封頂：餘額 60 的玩家輸 -40 點×5＝只扣 60', async () => {
      const g = { gid: 'c'.repeat(32) }; await A.settleHand(g, -188, C.TIERS[0]); assert.strictEqual(await A.coins(g), 60); // 1000-940
      const r = await A.settleHand(g, -40, C.TIERS[0]); assert.strictEqual(r.applied, -60); assert.strictEqual(r.capped, true); assert.strictEqual(await A.coins(g), 0);
      assert.strictEqual((await A.settleHand(g, -9, C.TIERS[0])).applied, 0); assert.strictEqual(await A.coins(g), 0) });
    await ok(tag, '訪客補給：餘額 ≥100 不能領；歸零後領回 1000', async () => {
      const g = { gid: 'c'.repeat(32) }; assert.strictEqual((await A.refill({ gid: GID })).ok, false);
      const r = await A.refill(g); assert.strictEqual(r.ok, true); assert.strictEqual(await A.coins(g), 1000) });
    await ok(tag, '會員救濟金：餘額低於 100 才能領，+1000，24 小時一次', async () => {
      assert.strictEqual((await A.refill({ uid: u.id })).ok, false); // 5000 幣不能領
      await A.settleHand({ uid: u.id }, -1000, C.TIERS[3]); assert.strictEqual(await A.coins({ uid: u.id }), 0);
      const t0 = Date.now(), r = await A.refill({ uid: u.id }, t0); assert.strictEqual(r.ok, true); assert.strictEqual(await A.coins({ uid: u.id }), 1000);
      await A.settleHand({ uid: u.id }, -1000, C.TIERS[3]); assert.strictEqual(await A.coins({ uid: u.id }), 0);
      const r2 = await A.refill({ uid: u.id }, t0 + 3600000); assert.strictEqual(r2.ok, false); assert(r2.wait > 0); assert.strictEqual(await A.coins({ uid: u.id }), 0);
      const r3 = await A.refill({ uid: u.id }, t0 + C.ACCT_BONUS_MS + 1000); assert.strictEqual(r3.ok, true); assert.strictEqual(await A.coins({ uid: u.id }), 1000) });
    await ok(tag, '排行榜帶幣餘額欄位、且不洩漏雜湊', async () => { await A.addResult(u.id, { games: 1, wins: 1, score: 5 }); const top = await A.top(5); assert(top.length && typeof top[0].coins === 'number' && !('hash' in top[0])) });
    if (A.flush) A.flush(); return A
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjcoin-'));
  await suite('file', () => new Accounts({ url: '', dir }).init());
  await ok('file', '既有帳號（沒有 coins 欄位的舊資料）升級後補 5000 幣；訪客錢包重啟後還在', async () => {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mjmig-'));
    fs.writeFileSync(path.join(d2, 'accounts.json'), JSON.stringify({ users: { 1: { id: 1, key: 'old', display: 'Old', salt: 's', hash: 'h', av: 0, games: 3, wins: 1, zimo: 0, dealIns: 0, tai: 4, score: 9 } }, tokens: {}, seq: 1 }));
    const A = await new Accounts({ url: '', dir: d2 }).init(); assert.strictEqual(await A.coins({ uid: 1 }), 5000); assert.strictEqual((await A.top(5))[0].coins, 5000);
    await A.settleHand({ gid: GID }, 2, C.TIERS[0]); A.flush(); await new Promise(r => setTimeout(r, 500));
    const B = await new Accounts({ url: '', dir: d2 }).init(); assert.strictEqual(await B.coins({ gid: GID }), 1010) });
  await new Promise(r => setTimeout(r, 400));
  let pgmem = null; try { pgmem = require(process.env.PG_MEM || 'pg-mem') } catch (e) { }
  if (pgmem) { const db = pgmem.newDb(); const { Pool } = db.adapters.createPg(); await suite('postgres(pg-mem)', () => new Accounts({ url: 'postgres://x@localhost/x', Pool }).init()) }
  if (pgmem) await ok('postgres(pg-mem)', '舊版資料表（沒有 coins 欄位）升級：既有帳號自動 5000 幣', async () => {
    const db = pgmem.newDb(); const { Pool } = db.adapters.createPg(), p = new Pool();
    await p.query(`CREATE TABLE mj_users (id SERIAL PRIMARY KEY, key TEXT UNIQUE NOT NULL, display TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, av INT NOT NULL DEFAULT 0, games INT NOT NULL DEFAULT 0, wins INT NOT NULL DEFAULT 0, zimo INT NOT NULL DEFAULT 0, deal_ins INT NOT NULL DEFAULT 0, tai INT NOT NULL DEFAULT 0, score INT NOT NULL DEFAULT 0, created TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await p.query(`INSERT INTO mj_users (key,display,salt,hash,games) VALUES ('old','Old','s','h',4)`);
    const A2 = new Accounts({ url: 'postgres://x@localhost/x', Pool: class { constructor() { return p } } }); await A2.db.migrate(); const row = (await p.query('SELECT * FROM mj_users')).rows[0]; assert.strictEqual(row.coins, 5000); assert.strictEqual(row.games, 4) }); // 註：pg-mem 對「只選 coins」的舊列回傳 null 是它自己的限制，真正 Postgres 會補預設值
  else console.log('SKIP postgres（沒有安裝 pg-mem）');
  console.log(`unit coins: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
})();
