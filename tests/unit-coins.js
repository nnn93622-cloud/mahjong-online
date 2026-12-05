// 遊戲幣：結算、場館門檻、每晚 12 點自動補足、帳號升級、排行榜欄位（檔案版必測；有 pg-mem 時也測 Postgres 版）
const assert = require('assert'), os = require('os'), path = require('path'), fs = require('fs');
const C = require('../coins'), { Accounts } = require('../store');
let pass = 0, fail = 0;
const ok = async (tag, n, f) => { try { await f(); pass++; console.log('PASS', tag, n) } catch (e) { fail++; console.log('FAIL', tag, n, e.message) } };
const GID = 'a'.repeat(32), GID2 = 'b'.repeat(32);
(async () => {
  // ---- 純計算 ----
  await ok('pure', '四個場館：底／台與入場門檻遞增，標示為 50/20、100/50、500/100、1000/200', () => {
    assert.strictEqual(C.TIERS.length, 4);
    assert.deepStrictEqual(C.TIERS.map(t => [t.base, t.tai]), [[50, 20], [100, 50], [500, 100], [1000, 200]]);
    for (let i = 1; i < 4; i++) assert(C.TIERS[i].base > C.TIERS[i - 1].base && C.TIERS[i].tai > C.TIERS[i - 1].tai && C.TIERS[i].min > C.TIERS[i - 1].min) });
  await ok('pure', '訪客 1000 幣只能進第 1 級，其餘顯示「差 N」', () => {
    assert.deepStrictEqual(C.TIERS.map(t => C.canEnter(C.GUEST_START, t)), [true, false, false, false]);
    assert.deepStrictEqual(C.TIERS.map(t => C.need(C.GUEST_START, t)), [0, 1000, 9000, 29000]) });
  await ok('pure', '新註冊 5000 幣可進第 1~2 級，第 3、4 級鎖住', () => {
    assert.deepStrictEqual(C.TIERS.map(t => C.canEnter(C.ACCT_START, t)), [true, true, false, false]);
    assert.deepStrictEqual(C.TIERS.map(t => C.need(C.ACCT_START, t)), [0, 0, 5000, 25000]) });
  await ok('pure', '補足到 1000 後仍進得了第 1 級', () => { assert(C.canEnter(C.DAILY_FLOOR, C.TIERS[0])); assert.strictEqual(C.DAILY_FLOOR, 1000) });
  await ok('pure', '台北日期邊界：23:59:59 還是前一天，00:00:00 換日（UTC+8，不受伺服器時區影響）', () => {
    assert.strictEqual(C.taipeiDay(Date.parse('2026-12-05T15:59:59Z')), '2026-12-05'); assert.strictEqual(C.taipeiDay(Date.parse('2026-12-05T16:00:00Z')), '2026-12-06');
    assert.strictEqual(C.taipeiDay(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01'); assert.strictEqual(C.taipeiDay(Date.parse('2026-12-05T00:00:00+08:00')), '2026-12-05');
    assert.strictEqual(C.msToNextMidnight(Date.parse('2026-12-05T15:59:59Z')), 1000); assert.strictEqual(C.msToNextMidnight(Date.parse('2026-12-05T16:00:00Z')), 86400000) });
  await ok('pure', 'dailyTopUp：不足 1000 補到剛好 1000、1000 以上不動、同一天不重複補', () => {
    const T = '2026-12-06', Y = '2026-12-05';
    for (const c of [0, 1, 199, 999]) assert.deepStrictEqual(C.dailyTopUp(c, Y, T), { coins: 1000, day: T, topped: true });
    for (const c of [1000, 1001, 5000, 123456]) assert.deepStrictEqual(C.dailyTopUp(c, Y, T), { coins: c, day: T, topped: false });
    assert.deepStrictEqual(C.dailyTopUp(300, T, T), { coins: 300, day: T, topped: false }); // 今天已補過：就算又輸光也等明天
    assert.strictEqual(C.dailyTopUp(300, '', T).coins, 1000) });
  await ok('pure', '例：50/20 糊 8 台，應付 210；放槍只由放槍者付 210', () => {
    const t = C.TIERS[0]; assert.strictEqual(C.payOf(t, 8), 210);
    const st = C.settleTable([1000, 1000, 1000, 1000], { w: 0, how: '榮胡', from: 1, tai: 8, dealerTai: 0 }, t);
    assert.strictEqual(st.howKind, 'ron'); assert.strictEqual(st.pay, 210); assert.strictEqual(st.formula, '50 + 8×20 = 210');
    assert.deepStrictEqual(st.applied, [210, -210, 0, 0]); assert.deepStrictEqual(st.balsAfter, [1210, 790, 1000, 1000]) });
  await ok('pure', '自摸：其餘三家各付同一筆，胡家收 3 倍', () => {
    const st = C.settleTable([1000, 1000, 1000, 1000], { w: 0, how: '自摸', from: -1, tai: 8, dealerTai: 0 }, C.TIERS[0]);
    assert.strictEqual(st.howKind, 'tsumo'); assert.deepStrictEqual(st.applied, [630, -210, -210, -210]); assert.strictEqual(st.applied[0], 3 * 210) });
  await ok('pure', '搶槓視同放槍、八仙過海視同自摸；流局幣不動', () => {
    const t = C.TIERS[0];
    assert.deepStrictEqual(C.settleTable([900, 900, 900, 900], { w: 0, how: '搶槓', from: 2, tai: 8, dealerTai: 0 }, t).applied, [210, 0, -210, 0]);
    assert.deepStrictEqual(C.settleTable([900, 900, 900, 900], { w: 0, how: '八仙過海', from: -1, tai: 8, dealerTai: 0 }, t).applied, [630, -210, -210, -210]);
    const d = C.settleTable([900, 900, 900, 900], { w: -1, how: '流局', from: -1, tai: 0, dealerTai: 0 }, t);
    assert.strictEqual(d.howKind, 'draw'); assert.deepStrictEqual(d.applied, [0, 0, 0, 0]) });
  await ok('pure', '台數用引擎既有的台，並加上莊家／連莊台', () => {
    assert.strictEqual(C.TAI_FROM_ENGINE, true);
    assert.strictEqual(C.taiOf({ tai: 8, dealerTai: 1 }), 9);
    const st = C.settleTable([2000, 2000, 2000, 2000], { w: 0, how: '榮胡', from: 1, tai: 8, dealerTai: 1 }, C.TIERS[0]);
    assert.strictEqual(st.tai, 9); assert.strictEqual(st.pay, 50 + 9 * 20); assert.strictEqual(st.applied[1], -(50 + 180)) });
  await ok('pure', '輸家最多輸到餘額 0；胡家實收為實際付出的加總', () => {
    const t = C.TIERS[0], res = { w: 0, how: '榮胡', from: 1, tai: 8, dealerTai: 0 };
    const ron = C.settleTable([1000, 80, 1000, 1000], res, t);
    assert.deepStrictEqual(ron.applied, [80, -80, 0, 0]); assert(ron.capped[1]); assert.strictEqual(ron.balsAfter[1], 0);
    const zm = C.settleTable([1000, 80, 1000, 1000], { w: 0, how: '自摸', from: -1, tai: 8, dealerTai: 0 }, t);
    assert.deepStrictEqual(zm.applied, [500, -80, -210, -210]); assert(zm.capped[1]); assert.strictEqual(zm.balsAfter[1], 0);
    const broke = C.settleTable([0, 0, 0, 0], res, t); assert.deepStrictEqual(broke.applied, [0, 0, 0, 0]);
    const vsBot = C.settleTable([1000, null, null, null], { w: 0, how: '自摸', from: -1, tai: 8, dealerTai: 0 }, t);
    assert.deepStrictEqual(vsBot.applied, [630, -210, -210, -210]) }); // 電腦視為付得起

  // ---- 儲存層 ----
  async function suite(tag, mk) {
    const A = await mk();
    await ok(tag, '訪客第一次出現＝1000 幣，同一個 gid 再讀取不重置', async () => { assert.strictEqual(await A.coins({ gid: GID }), 1000); await A.applyCoins({ gid: GID }, 210); assert.strictEqual(await A.coins({ gid: GID }), 1210); assert.strictEqual(await A.coins({ gid: GID }), 1210) });
    await ok(tag, '不同訪客各自獨立；非法 gid 沒有錢包', async () => { assert.strictEqual(await A.coins({ gid: GID2 }), 1000); assert.strictEqual(await A.coins({ gid: 'x' }), null); assert.strictEqual(await A.coins({}), null) });
    const u = (await A.register('Coiner', 'secret1', 1)).user;
    await ok(tag, '新註冊帳號 5000 幣', async () => { assert.strictEqual(await A.coins({ uid: u.id }), 5000) });
    await ok(tag, '會員結算：寫入贏加輸減（放槍收 210／再付出 210）', async () => {
      let r = await A.applyCoins({ uid: u.id }, 210); assert.strictEqual(r.after, 5210); assert.strictEqual(await A.coins({ uid: u.id }), 5210);
      r = await A.applyCoins({ uid: u.id }, -210); assert.strictEqual(r.after, 5000); assert.strictEqual(await A.coins({ uid: u.id }), 5000) });
    await ok(tag, '損失封頂寫入錢包：餘額 80 應付 210，只扣 80 到 0', async () => {
      const g = { gid: 'c'.repeat(32) }; const st = C.settleTable([null, 80, null, null], { w: 0, how: '榮胡', from: 1, tai: 8, dealerTai: 0 }, C.TIERS[0]);
      assert.strictEqual(st.applied[1], -80);
      await A.applyCoins(g, -920); assert.strictEqual(await A.coins(g), 80);
      const r = await A.applyCoins(g, st.applied[1]); assert.strictEqual(r.after, 0); assert.strictEqual(await A.coins(g), 0);
      const r2 = await A.applyCoins(g, -9); assert.strictEqual(r2.after, 0); assert.strictEqual(await A.coins(g), 0) });
    await ok(tag, '每晚 12 點補足（訪客）：23:59 不補、00:00 補到 1000、同日冪等、隔天再補', async () => {
      const g = { gid: 'c'.repeat(32) }, d0 = Date.parse('2026-12-05T10:00:00Z'); assert.strictEqual(await A.wallet(g, d0), 1000);
      await A.applyCoins(g, -700); assert.strictEqual(await A.coins(g), 300);
      assert.strictEqual(await A.wallet(g, Date.parse('2026-12-05T15:59:59Z')), 300); // 台北 12/05 23:59:59
      assert.strictEqual(await A.wallet(g, Date.parse('2026-12-05T16:00:00Z')), 1000); // 台北 12/06 00:00:00
      await A.applyCoins(g, -500); assert.strictEqual(await A.wallet(g, Date.parse('2026-12-06T05:00:00Z')), 500); // 同一天不再補
      assert.strictEqual(await A.wallet(g, Date.parse('2026-12-06T15:59:59Z')), 500);
      assert.strictEqual(await A.wallet(g, Date.parse('2026-12-06T16:00:00Z')), 1000) }); // 隔天補
    await ok(tag, '每晚補足（會員）：低於 1000 補、高於 1000（含 5000）不動不扣', async () => {
      const d0 = Date.parse('2026-12-05T10:00:00Z'), nx = Date.parse('2026-12-05T16:00:01Z');
      assert.strictEqual(await A.wallet({ uid: u.id }, d0), 5000); assert.strictEqual(await A.wallet({ uid: u.id }, nx), 5000);
      await A.applyCoins({ uid: u.id }, -4900); assert.strictEqual(await A.coins({ uid: u.id }), 100);
      assert.strictEqual(await A.wallet({ uid: u.id }, nx + 1000), 100); // 今天（12/06）已經登記過，不補
      assert.strictEqual(await A.wallet({ uid: u.id }, Date.parse('2026-12-06T16:00:00Z')), 1000);
      await A.applyCoins({ uid: u.id }, 4000); assert.strictEqual(await A.wallet({ uid: u.id }, Date.parse('2026-12-07T16:00:00Z')), 5000) });
    await ok(tag, '定時工作 dailyAll：全體（訪客＋會員）補足、高於 1000 不動、重跑不會再補', async () => {
      const day1 = Date.parse('2026-12-10T10:00:00Z'), day2 = Date.parse('2026-12-10T16:00:00Z');
      const gs = ['1', '2', '3'].map(c => ({ gid: c.repeat(32) })), m2 = (await A.register('Daily' + tag.length, 'secret1', 1)).user;
      for (const g of gs) await A.wallet(g, day1); await A.wallet({ uid: m2.id }, day1);
      await A.applyCoins(gs[0], -1000); await A.applyCoins(gs[1], -400); await A.applyCoins(gs[2], 500); await A.applyCoins({ uid: m2.id }, -4500);
      const r = await A.dailyAll(day2); assert(r.topped >= 3, JSON.stringify(r));
      assert.strictEqual(await A.coins(gs[0]), 1000); assert.strictEqual(await A.coins(gs[1]), 1000); assert.strictEqual(await A.coins(gs[2]), 1500); assert.strictEqual(await A.coins({ uid: m2.id }), 1000);
      await A.applyCoins(gs[0], -999); const r2 = await A.dailyAll(day2 + 3600e3); assert.strictEqual(r2.topped, 0); assert.strictEqual(await A.coins(gs[0]), 1); // 同一天重跑不再補
      assert.strictEqual(await A.wallet(gs[0], day2 + 7200e3), 1); // 懶補也不會重複
      const r3 = await A.dailyAll(Date.parse('2026-12-11T16:00:00Z')); assert(r3.topped >= 1); assert.strictEqual(await A.coins(gs[0]), 1000) });
    await ok(tag, '排行榜帶幣餘額欄位、且不洩漏雜湊', async () => { await A.addResult(u.id, { games: 1, wins: 1, score: 5 }); const top = await A.top(5); assert(top.length && typeof top[0].coins === 'number' && !('hash' in top[0])) });
    if (A.flush) A.flush(); return A
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjcoin-'));
  await suite('file', () => new Accounts({ url: '', dir }).init());
  await ok('file', '既有帳號（沒有 coins 欄位的舊資料）升級後補 5000 幣；訪客錢包重啟後還在', async () => {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mjmig-'));
    fs.writeFileSync(path.join(d2, 'accounts.json'), JSON.stringify({ users: { 1: { id: 1, key: 'old', display: 'Old', salt: 's', hash: 'h', av: 0, games: 3, wins: 1, zimo: 0, dealIns: 0, tai: 4, score: 9 } }, tokens: {}, seq: 1 }));
    const A = await new Accounts({ url: '', dir: d2 }).init(); assert.strictEqual(await A.coins({ uid: 1 }), 5000); assert.strictEqual((await A.top(5))[0].coins, 5000);
    await A.applyCoins({ gid: GID }, 10); A.flush(); await new Promise(r => setTimeout(r, 500));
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
