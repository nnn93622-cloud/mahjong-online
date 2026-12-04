// 帳號儲存單元測試：檔案版必測；有 pg-mem 時也測 Postgres 版（同一套 SQL）
const assert = require('assert'), os = require('os'), path = require('path'), fs = require('fs');
const { Accounts } = require('../store');
let pass = 0, fail = 0;
async function suite(tag, mk) {
  const ok = async (n, f) => { try { await f(); pass++; console.log('PASS', tag, n) } catch (e) { fail++; console.log('FAIL', tag, n, e.message) } };
  const A = await mk();
  let tok;
  await ok('註冊＋重複名稱（不分大小寫）', async () => { const r = await A.register('Alice', 'secret1', 3); tok = r.token; assert(r.user.id); await assert.rejects(A.register('alice', 'secret2'), /已經有人/) });
  await ok('密碼不存明文、雜湊含鹽', async () => { const u = await A.db.getByName('alice'); assert(u.hash && u.hash.length === 128 && u.salt && !JSON.stringify(u).includes('secret1')) });
  await ok('登入：錯密碼拒絕、對密碼成功', async () => { await assert.rejects(A.login('Alice', 'nope12'), /錯誤/); await assert.rejects(A.login('Nobody', 'secret1'), /錯誤/); const r = await A.login('ALICE', 'secret1'); assert.strictEqual(r.user.display, 'Alice') });
  await ok('憑證登入與登出', async () => { const u = await A.byToken(tok); assert.strictEqual(u.display, 'Alice'); await A.logout(tok); assert.strictEqual(await A.byToken(tok), null) });
  await ok('戰績累加與排行榜排序', async () => {
    const b = (await A.register('Bob', 'secret3')).user, a = await A.db.getByName('alice');
    await A.addResult(a.id, { games: 1, wins: 1, zimo: 1, tai: 5, score: 18 }); await A.addResult(b.id, { games: 1, dealIns: 1, score: -12 }); await A.addResult(a.id, { games: 1, score: -4 });
    const top = await A.top(10); assert.deepStrictEqual(top.map(u => u.name), ['Alice', 'Bob']);
    assert.deepStrictEqual([top[0].games, top[0].wins, top[0].zimo, top[0].tai, top[0].score], [2, 1, 1, 5, 14]); assert.strictEqual(top[1].dealIns, 1);
    assert(!('hash' in top[0]) && !('salt' in top[0]), 'leaderboard must not leak hash');
  });
  await ok('名稱／密碼驗證', async () => { await assert.rejects(A.register('a', 'secret1'), /至少 2/); await assert.rejects(A.register('Carol', '123'), /6–64/) });
  if (A.flush) A.flush();
  return A
}
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjstore-'));
  await suite('file', () => new Accounts({ url: '', dir }).init());
  await new Promise(r => setTimeout(r, 400));
  // 重新開啟（模擬伺服器重啟）資料還在
  const again = await new Accounts({ url: '', dir }).init(); const t = await again.top(5);
  if (t.length === 2) { pass++; console.log('PASS file 重啟後資料還在') } else { fail++; console.log('FAIL file 重啟後資料還在', t.length) }
  let pgmem = null; try { pgmem = require(process.env.PG_MEM || 'pg-mem') } catch (e) { }
  if (pgmem) { const db = pgmem.newDb(); const { Pool } = db.adapters.createPg(); await suite('postgres(pg-mem)', () => new Accounts({ url: 'postgres://x@localhost/x', Pool }).init()) }
  else console.log('SKIP postgres（沒有安裝 pg-mem）');
  console.log(`unit store: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
})();
