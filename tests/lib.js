// 以「真實點擊 UI」方式自動打牌的測試工具
const { chromium } = require('playwright-core');
const launch = () => chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
async function newClient(browser, url, name, vp = { width: 1280, height: 800 }, extra = {}) {
  const ctx = await browser.newContext({ viewport: vp, ...extra });
  const page = await ctx.newPage(); page.errs = [];
  page.on('pageerror', e => page.errs.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') page.errs.push(m.text()) });
  await page.goto(url); await page.fill('#nick', name);
  return { ctx, page, name };
}
// 讀取目前狀態並決定動作；回傳做了什麼
async function step(page, opt = {}) {
  const info = await page.evaluate(() => {
    if (typeof G === 'undefined' || !G) return { none: 1 };
    const p = G.prompt, g = G.g;
    return { phase: g.phase, pid: p && p.pid, answered: ui.answered, req: p && p.req, hand: g.seats[G.you].hand, res: g.res, wall: g.wall, you: G.you, settleShown: !document.querySelector('#ovl').classList.contains('hide') };
  });
  if (info.none || !info.req || info.answered === info.pid) return { info, did: null };
  const r = info.req, rnd = Math.random, h = info.hand || [];
  const ty = id => id >> 2, cat = t => t < 9 ? 0 : t < 18 ? 1 : t < 27 ? 2 : 3;
  const clickTile = async id => page.click(`#hand .tl[data-i="${id}"]`, { timeout: 4000 });
  if (r.t === 'pick') {
    let need = r.c == null ? [] : h.filter(x => cat(ty(x)) === r.c).slice(0, 4);
    const sel = [...need, ...h.filter(x => !need.includes(x)).slice(0, 4 - need.length)];
    for (const id of sel) await clickTile(id);
    await page.click('[data-a="pick"]:not([disabled])', { timeout: 4000 }); return { info, did: 'pick' };
  }
  if (r.t === 'target') { await page.click('[data-a="target"]'); return { info, did: 'target' } }
  if (r.t === 'cat') { await page.click(`[data-a="cat"][data-v="${rnd() * 4 | 0}"]`); return { info, did: 'cat' } }
  if (r.t === 'tsumo') { if (opt.onAction) await opt.onAction('tsumo', page); await page.click('[data-a="tsumo"][data-v="1"]'); return { info, did: 'tsumo' } }
  if (r.t === 'kong') { if (opt.onAction) await opt.onAction('kong', page); await page.click('[data-a="kong"][data-v="0"]'); return { info, did: 'kong' } }
  if (r.t === 'discard') {
    // 簡單策略：打出最孤立的牌（讓測試較常胡牌），偶爾隨機
    const cnt = Array(34).fill(0); h.forEach(x => cnt[ty(x)]++);
    const val = x => { const t = ty(x); let v = (cnt[t] - 1) * 3; if (t < 27) { const r = t % 9; for (const d of [-2, -1, 1, 2]) if (r + d >= 0 && r + d < 9) v += cnt[t + d] * (Math.abs(d) === 1 ? 2 : 1) } return v + rnd() * .5 };
    let id = h.reduce((m, x) => val(x) < val(m) ? x : m, h[0]); if (rnd() < .1) id = h[rnd() * h.length | 0];
    if (r.canTing && rnd() < .6) {
      await page.click('[data-a="ting"]');
      const ok = await page.evaluate(() => [...document.querySelectorAll('#hand .tl:not(.dim)')].map(e => +e.dataset.i));
      if (ok.length) id = ok[0]; else await page.click('[data-a="ting"]');
    }
    await clickTile(id); await clickTile(id); return { info, did: 'discard' };
  }
  if (r.t === 'claim') {
    if (opt.onAction) await opt.onAction('claim', page);
    let a = 'pass'; if (r.hu) a = 'hu'; else if (r.kong && rnd() < .7) a = 'kong'; else if (r.pong && rnd() < .5) a = 'pong'; else if (r.chi && rnd() < .3) a = 'chi';
    if (a === 'chi') { await page.click('[data-a="chi0"]'); if (r.chi.length > 1) await page.click('[data-a="chi"][data-v="0"]') }
    else await page.click(`[data-a="claim"][data-v="${a}"]`);
    return { info, did: 'claim-' + a };
  }
  if (r.t === 'next') {
    if (!info.settleShown) return { info, did: null };
    if (opt.onSettle) { await page.waitForTimeout(700); await opt.onSettle(page, info) }
    if (opt.noNext) return { info, did: 'settle-wait' };
    await page.click('[data-a="next"]', { timeout: 4000 }); return { info, did: 'next' };
  }
  return { info, did: null };
}
module.exports = { launch, newClient, step };
