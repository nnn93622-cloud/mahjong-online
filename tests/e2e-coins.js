// 真瀏覽器：訪客從場館入座→打到結算→核對幣的加減（= 既有點數 × 每點幣值，輸最多輸到 0）→餘額不足被請回大廳→免費補給
// 用法：node tests/e2e-coins.js [desktop|mobile] [輸出資料夾]    （會自己啟動一個本機伺服器，不碰線上資料）
const { spawn } = require('child_process'), os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert');
const { launch, step } = require('./lib');
const MODE = process.argv[2] || 'desktop', OUT = process.argv[3] || '/tmp', PORT = 18950 + (process.pid % 40), GID = 'f6'.repeat(16);
const VP = { desktop: [{ width: 1280, height: 800 }, {}], mobile: [{ width: 390, height: 844 }, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }] }[MODE];
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mjcoine2e-'));
  fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ users: {}, tokens: {}, seq: 0, guests: { [GID]: { coins: 130, bonusAt: 0, at: Date.now() } } })); // 130 幣：贏幾把或輸一把就看得到封頂／趕出場
  const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT, DATA_DIR: dir, SPEED: 0, MJ_AUTO_MS: 600, DATABASE_URL: '' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));
  const b = await launch(), ctx = await b.newContext({ viewport: VP[0], ...VP[1] }); await ctx.addInitScript(g => localStorage.setItem('mj2_gid', g), GID);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text()) });
  await p.goto(`http://localhost:${PORT}/`); await p.fill('#nick', '幣測試'); await p.waitForSelector('.vn.on');
  assert.strictEqual((await p.textContent('#coinN')).replace(/,/g, ''), '130');
  assert.strictEqual(await p.$$eval('.vn.on', e => e.length), 1, '130 幣只能進第 1 級');
  await p.screenshot({ path: `${OUT}/e2e-lobby-130-${MODE}.png` });
  let bal = 130, hands = 0, kicked = false, log = (...a) => console.log(...a);
  await p.click('.vn[data-t="1"]'); await p.waitForSelector('#game:not(.hide)', { timeout: 20000 });
  const t0 = Date.now(); let shot = false;
  while (Date.now() - t0 < 6 * 60000 && !kicked) {
    const info = await p.evaluate(() => G && G.g && G.g.phase === 'end' && G.g.res ? { d: G.g.res.delta[G.you], coin: G.coin, shown: !document.querySelector('#ovl').classList.contains('hide'), txt: (document.querySelector('.coinres') || {}).textContent || '' } : null).catch(() => null);
    if (info && info.shown && info.coin) {
      const exp = Math.max(0, bal + info.d * 5) - bal; // 預期實際加減
      assert.strictEqual(info.coin.d, exp, `幣結算不符：delta ${info.d} 餘額 ${bal} 預期 ${exp} 實際 ${info.coin.d}`); assert.strictEqual(info.coin.bal, bal + exp);
      assert(info.coin.bal >= 0); assert.strictEqual((await p.textContent('#coinN')).replace(/,/g, ''), String(bal + exp));
      assert(/每點 5 幣/.test(info.txt) && /餘額/.test(info.txt), info.txt);
      bal += exp; hands++; log(`第 ${hands} 局：點數 ${info.d >= 0 ? '+' : ''}${info.d} → 幣 ${exp >= 0 ? '+' : ''}${exp}${info.coin.capped ? '（封頂）' : ''}，餘額 ${bal}`);
      if (!shot || exp < 0) { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/e2e-settle-coins-${MODE}.png` }); shot = true }
      await p.click('[data-a="next"]', { timeout: 5000 });
      if (bal >= 100) { await p.waitForFunction(() => !G.g || G.g.phase !== 'end', null, { timeout: 30000 }); continue }
      if (bal < 100) { // 低於第 1 級門檻：被請回大廳、出現補給
        await p.waitForSelector('#lobby:not(.hide)', { timeout: 8000 }); await p.waitForSelector('#refillBox:not(.hide)'); log('餘額', bal, '→ 回大廳，顯示補給'); kicked = true;
        assert.strictEqual(await p.$$eval('.vn.on', e => e.length), 0); await p.screenshot({ path: `${OUT}/e2e-broke-lobby-${MODE}.png` });
        await p.click('#bRefill'); await p.waitForFunction(() => document.querySelector('#coinN').textContent === '1,000', null, { timeout: 5000 }); log('免費補給後 1,000 幣');
        assert.strictEqual(await p.$$eval('.vn.on', e => e.length), 1);
      }
      continue
    }
    await step(p).catch(() => { }); await p.waitForTimeout(120)
  }
  assert(hands >= 1, '沒有打完任何一局'); assert.strictEqual(p.errs.length, 0, p.errs.join('|'));
  console.log(`e2e coins ${MODE}: OK（${hands} 局，趕出場＋補給 ${kicked ? '已驗證' : '本次沒輸到門檻以下'}）`);
  await b.close(); srv.kill(); process.exit(0)
})().catch(e => { console.log('FAIL', e.message); process.exit(1) });
