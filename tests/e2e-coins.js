// 真瀏覽器：訪客從場館入座→打到結算→核對幣（底＋台×每台；放槍一人付、自摸三家各付，輸到 0 封頂）→低於門檻回大廳→每晚補足提示
// 用法：node tests/e2e-coins.js [desktop|mobile] [輸出資料夾]    （會自己啟動一個本機伺服器，不碰線上資料）
const { spawn } = require('child_process'), os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const { launch, step } = require('./lib');
const MODE = process.argv[2] || 'desktop', OUT = process.argv[3] || '/tmp', PORT = 18950 + (process.pid % 40), GID = 'f6'.repeat(16);
const VP = { desktop: [{ width: 1280, height: 800 }, {}], mobile: [{ width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }] }[MODE];
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjcoine2e-'));
  fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ users: {}, tokens: {}, seq: 0, guests: { [GID]: { coins: 250, refillDay: require('../coins').taipeiDay(Date.now()), at: Date.now() } } })); // 250 幣：進得了第 1 級（200），輸一兩把就低於門檻
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA_DIR: dir, SPEED: 0, MJ_AUTO_MS: 600, DATABASE_URL: '' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));
  const b = await launch(), ctx = await b.newContext({ viewport: VP[0], ...VP[1] }); await ctx.addInitScript(g => localStorage.setItem('mj2_gid', g), GID);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text()) });
  await p.goto(`http://localhost:${PORT}/`); await p.fill('#nick', '幣測試'); await p.waitForSelector('.vn.on');
  assert.strictEqual((await p.textContent('#coinN')).replace(/,/g, ''), '250');
  assert.strictEqual(await p.$$eval('.vn.on', e => e.length), 1, '250 幣只能進第 1 級');
  await p.screenshot({ path: `${OUT}/e2e-lobby-250-${MODE}.png` });
  let bal = 250, hands = 0, kicked = false, log = (...a) => console.log(...a);
  await p.click('.vn[data-t="1"]'); await p.waitForSelector('#game:not(.hide)', { timeout: 20000 });
  const t0 = Date.now(); let shot = false;
  while (Date.now() - t0 < 6 * 60000 && !kicked) {
    const info = await p.evaluate(() => G && G.g && G.g.phase === 'end' && G.g.res ? { d: G.g.res.delta[G.you], coin: G.coin, shown: !document.querySelector('#ovl').classList.contains('hide'), txt: (document.querySelector('.coinres') || {}).textContent || '' } : null).catch(() => null);
    if (info && info.shown && info.coin) {
      const c = info.coin;
      assert.strictEqual(c.pay, c.base + c.tai * c.perTai, '應付應為 底＋台×每台');
      assert.strictEqual(c.base, 50); assert.strictEqual(c.perTai, 20);
      if (c.howKind === 'draw') { assert.strictEqual(c.d, 0); assert.strictEqual(c.pay, 0) }
      else {
        assert(c.formula === `${c.base} + ${c.tai}×${c.perTai} = ${c.pay}`, c.formula); assert(/底/.test(info.txt) && /台/.test(info.txt), info.txt);
        const badge = (await p.textContent('#taiN') || '').trim();
        const expectTai = String(c.tai); // 與幣公式同一套：res.tai + res.dealerTai
        assert.strictEqual(badge, expectTai, `「共 N 台」應為 ${expectTai}（公式 ${c.formula}${c.dealerTai ? '，含莊家／連莊 ' + c.dealerTai + ' 台' : ''}），畫面是「共 ${badge} 台」`);
      }
      assert.strictEqual(c.bal, bal + c.d); assert(c.bal >= 0);
      assert.strictEqual((await p.textContent('#coinN')).replace(/,/g, ''), String(c.bal));
      // 放槍胡家應收最多應付額／自摸最多 3 倍；輸家付出不會超過應付或餘額
      if (c.howKind === 'ron' && c.d > 0) assert(c.d <= c.pay);
      if (c.howKind === 'tsumo' && c.d > 0) assert(c.d <= 3 * c.pay);
      if (c.d < 0) assert(c.d >= -c.pay && c.d >= -bal);
      bal = c.bal; hands++; log(`第 ${hands} 局：${c.how} ${c.tai}台 ${c.formula} → 幣 ${c.d >= 0 ? '+' : ''}${c.d}${c.capped ? '（封頂）' : ''}，餘額 ${bal}`);
      if (!shot || c.d !== 0) { await p.waitForTimeout(500); const pth = `${OUT}/e2e-settle-coins-${c.dealerTai ? 'fixed-' : ''}${MODE}.png`; await p.screenshot({ path: pth }); if (c.dealerTai) await p.screenshot({ path: `${OUT}/e2e-settle-coins-fixed-${MODE}.png` }); shot = true }
      await p.click('[data-a="next"]', { timeout: 5000 });
      if (bal >= 200) { await p.waitForFunction(() => !G.g || G.g.phase !== 'end', null, { timeout: 30000 }); continue }
      if (bal < 200) { // 低於第 1 級門檻 200：被請回大廳、出現補給
        await p.waitForSelector('#lobby:not(.hide)', { timeout: 8000 }); await p.waitForSelector('#refillBox.low'); log('餘額', bal, '→ 回大廳，顯示每晚補足提示'); kicked = true;
        assert(/每晚 12 點自動補足到 1,000/.test(await p.textContent('#refillBox'))); assert.strictEqual(await p.$$('#bRefill').then(a => a.length), 0, '不應再有手動領取按鈕');
        assert.strictEqual(await p.$$eval('.vn.on', e => e.length), 0); await p.screenshot({ path: `${OUT}/e2e-broke-lobby-${MODE}.png` });
        assert.strictEqual((await p.textContent('#coinN')).replace(/,/g, ''), String(bal)); // 今天已補過，餘額不變，要等今晚 12 點
      }
      continue
    }
    await step(p).catch(() => { }); await p.waitForTimeout(120)
  }
  assert(hands >= 1, '沒有打完任何一局'); assert.strictEqual(p.errs.length, 0, p.errs.join('|'));
  console.log(`e2e coins ${MODE}: OK（${hands} 局，趕出場＋每晚補足提示 ${kicked ? '已驗證' : '本次沒輸到門檻以下'}）`);
  await b.close(); srv.kill(); process.exit(0)
})().catch(e => { console.log('FAIL', e.message); process.exit(1) });
