'use strict';
// ===== 共用小工具 =====
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ty = id => id >> 2, cat = t => t < 9 ? 0 : t < 18 ? 1 : t < 27 ? 2 : 3;
const CATN = ['萬子', '筒子', '條子', '字牌'], WN = '東南西北';
const tname = t => t < 27 ? '一二三四五六七八九'[t % 9] + '萬筒條'[t / 9 | 0] : '東南西北中發白'[t - 27];
function counts(ids) { const c = Array(34).fill(0); ids.forEach(i => c[ty(i)]++); return c }
function mel(c, i) { while (i < 34 && !c[i]) i++; if (i >= 34) return true; if (c[i] >= 3) { c[i] -= 3; const r = mel(c, i); c[i] += 3; if (r) return true } if (i < 27 && i % 9 < 7 && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; const r = mel(c, i); c[i]++; c[i + 1]++; c[i + 2]++; if (r) return true } return false }
const pairs8 = c => { let o = 0; for (const n of c) { if (n === 1) return false; if (n & 1) o++ } return o === 1 };
function win(ids) { if (ids.length % 3 !== 2) return false; const c = counts(ids); if (ids.length === 17 && pairs8(c)) return true; for (let i = 0; i < 34; i++) if (c[i] >= 2) { c[i] -= 2; const r = mel(c, 0); c[i] += 2; if (r) return true } return false }
const tenp = h => h.length % 3 === 1 && [...Array(34).keys()].some(i => win([...h, i * 4]));
function okSel(hand, sel, c) { if (sel.length !== 4) return false; if (c == null) return true; const k = hand.filter(x => cat(ty(x)) === c).length; return sel.filter(x => cat(ty(x)) === c).length === Math.min(4, k) }
const tile = (id, cls = '') => id < 0 || id == null ? `<div class="tl bk ${cls}"></div>` : `<div class="tl ${cls}" data-i="${id}" style="--f:url(assets/tiles/${id >= 136 ? 'f' + (id - 136) : 't' + ty(id)}.svg)"></div>`;
const FN = '春夏秋冬梅蘭菊竹';
// 花牌：放在副露旁邊
const flw = s => { const f = (G && G.g.seats[s].fl) || []; return f.length ? `<span class="mld fl" title="花牌">${f.map(id => tile(id)).join('')}</span>` : '' };
const avImg = i => `assets/avatars/a${(i | 0) % 12}.svg`;
const LS = { get: k => { try { return localStorage.getItem(k) } catch (e) { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch (e) { } } };

// ===== 音效（WebAudio 即時合成，無外部音檔） =====
const SND = {
  ctx: null, on: LS.get('mj2_mute') !== '1',
  init() { if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)() } catch (e) { } } if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume() },
  tone(f, d, type = 'sine', vol = .2, dl = 0, f2) { if (!this.on || !this.ctx) return; const c = this.ctx, t = c.currentTime + dl, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0005, t + d); o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + .02) },
  noise(d, vol = .3, freq = 2500, dl = 0) { if (!this.on || !this.ctx) return; const c = this.ctx, t = c.currentTime + dl, n = c.sampleRate * d | 0, b = c.createBuffer(1, n, c.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4); const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2; g.gain.value = vol; s.connect(f).connect(g).connect(c.destination); s.start(t) },
  tile() { this.noise(.07, .55, 2600); this.tone(1250, .05, 'triangle', .12); this.tone(420, .06, 'sine', .1) },
  click() { this.tone(880, .05, 'triangle', .08) },
  deal() { for (let i = 0; i < 6; i++) { this.noise(.05, .35, 2200 + i * 80, i * .07) } },
  swap() { this.tone(520, .12, 'triangle', .1); this.tone(780, .14, 'triangle', .1, .08) },
  turn() { this.tone(988, .12, 'sine', .12); this.tone(1319, .18, 'sine', .1, .09); try { navigator.vibrate && navigator.vibrate(25) } catch (e) { } },
  claim(a) { const base = { chi: 523, pong: 587, kong: 440, ting: 659, hu: 523 }[a] || 523; this.noise(.12, .5, 1800); this.tone(base, .18, 'square', .07); this.tone(base * 1.5, .25, 'square', .07, .1); this.tone(base / 2, .35, 'sine', .2) },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, .5, 'triangle', .14, i * .11)); this.tone(130, 1.6, 'sine', .3, 0, 98); this.noise(1.2, .15, 5000, .1) },
  draw() { this.tone(330, .4, 'sine', .15); this.tone(247, .6, 'sine', .15, .3) },
  pickup(mine) { this.noise(.035, mine ? .4 : .18, 3200); if (mine) this.tone(1600, .03, 'triangle', .06) },
  kong() { this.noise(.25, .5, 900); this.tone(110, .45, 'sine', .35, 0, 70); this.tone(440, .2, 'square', .06, .05) },
  zimo() { [659, 784, 988, 1319, 1568].forEach((f, i) => this.tone(f, .45, 'triangle', .13, i * .09)); [523, 659, 784].forEach(f => this.tone(f, 1.2, 'sine', .07, .5)); this.tone(98, 1.8, 'sine', .3, 0, 65); this.noise(1.4, .18, 6000, .15) },
  ron() { [392, 523, 659, 784].forEach((f, i) => this.tone(f, .4, 'sawtooth', .05, i * .1)); [523, 659, 784, 1047].forEach((f, i) => this.tone(f, .5, 'triangle', .13, i * .1)); this.tone(130, 1.4, 'sine', .3, 0, 98); this.noise(1, .15, 5000, .1) },
  lose() { [392, 349, 311, 262].forEach((f, i) => this.tone(f, .35, 'triangle', .1, i * .16)) },
  chip(i) { this.tone(880 + i * 90, .09, 'triangle', .09) }
};

// ===== 狀態 =====
let acct = null, atok = LS.get('mj2_atok');
const GID = (() => { let g = LS.get('mj2_gid'); if (!/^[a-f0-9]{32}$/.test(g || '')) { g = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); LS.set('mj2_gid', g) } return g })();
let W = { coins: null, tiers: [], guest: true, minEntry: 200, dailyFloor: 1000 }; // 遊戲幣（虛擬點數；伺服器為準）
const fmt = n => Number(n).toLocaleString('en-US');
const INV = (() => { const q = new URLSearchParams(location.search); return (q.get('room') || q.get('r') || '').replace(/\D/g, '').slice(0, 6) })();
let invTried = false;
let ws = null, token = LS.get('mj2_token'), retry = 0, pending = null, wakeT = 0, everOpen = false;
let me = { name: LS.get('mj2_name') || '', av: +(LS.get('mj2_av') || (Math.random() * 8 | 0)) };
let R = null, G = null, STAND = null, screen = 'lobby';
let ui = { pid: -1, sel: new Set(), up: -1, ting: false, chi: false, answered: -1, deadline: 0, prevDisc: [0, 0, 0, 0], prevHand: null, got: new Set(), winFxUntil: 0, lastPhase: '' };

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); else pending = o }
function connect() {
  // 同網域同埠（Render 上自動走 wss://），不寫死埠號
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  // 免費主機休眠後第一次連線約需 1 分鐘：連線 3 秒還沒成功就顯示喚醒提示
  clearTimeout(wakeT); wakeT = setTimeout(() => { if (!ws || ws.readyState !== 1) toast('伺服器喚醒中，約 1 分鐘…', 0) }, 3000);
  ws.onopen = () => { retry = 0; everOpen = true; clearTimeout(wakeT); ws.send(JSON.stringify({ k: 'hello', token, gid: GID, name: me.name, av: me.av, atok })); hideToast() };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data) } catch (x) { return } onMsg(m) };
  ws.onclose = () => { if (retry >= 2) toast('伺服器喚醒中，約 1 分鐘…', 0); else if (screen !== 'lobby') toast('連線中斷，重新連線中…', 0); setTimeout(connect, Math.min(5000, 500 * 2 ** retry++)) };
}
setInterval(() => { if (ws && ws.readyState === 1) ws.send('{"k":"ping"}') }, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && ws && ws.readyState > 1) connect() });

function onMsg(m) {
  if (m.k === 'session') {
    token = m.token; LS.set('mj2_token', token);
    if (!m.code) { if (screen !== 'lobby') { show('lobby'); toast('原本的房間已結束（伺服器曾重新啟動），請重新建立或加入房間', 5000) } R = null; G = null }
    if (pending) { const p = pending; pending = null; send(p) }
    // 邀請連結 ?room=代碼：已有暱稱就自動加入
    if (INV && !invTried && !m.code) { invTried = true; if (me.name || acct) send({ k: 'join', code: INV, name: me.name || undefined, av: me.av }) }
  } else if (m.k === 'room') {
    R = m.room; if (INV && R.code === INV) clearInv(); if (!R.started) { show('wait'); renderWait() } else if (!G) show('game');
  } else if (m.k === 'st') {
    const first = !G; G = m; ui.tmEnd = (m.tm || []).map(x => x ? Date.now() + x.left : 0); ui.tmLim = (m.tm || []).map(x => x ? x.limit : 0); if (m.prompt) ui.deadline = Date.now() + m.prompt.left; if (m.coin && m.coin.bal != null) { W.coins = m.coin.bal; renderWallet() } if (screen !== 'game') show('game');
    handleEvents(m.ev || [], first); render();
  } else if (m.k === 'err') { $('#lerr').textContent = m.m; toast(m.m); if (INV && /找不到房間|開始遊戲|已滿/.test(m.m)) clearInv() }
  else if (m.k === 'closed') { toast(m.m || '房間已關閉'); R = null; G = null; show('lobby') }
  else if (m.k === 'left') { R = null; G = null; show('lobby') }
  else if (m.k === 'acct') {
    acct = m.user; if (m.atok) { atok = m.atok; LS.set('mj2_atok', atok) }
    if (m.bad) { atok = null; LS.set('mj2_atok', '') }
    if (acct) { me.name = acct.name; me.av = acct.av; LS.set('mj2_av', String(acct.av)); if ($('#dlg').dataset.kind === 'auth') closeDlg() }
    renderAcct(); if (screen === 'lobby') initLobby()
  }
  else if (m.k === 'acctErr') { const e = $('#authErr'); if (e) e.textContent = m.m; else toast(m.m); if (m.retry && $('#social')) send({ k: 'authnonce' }) }
  else if (m.k === 'wallet') { W = { ...W, ...m, _at: Date.now() }; if (m.topped) toast(`🌙 每晚 12 點自動補足：${fmt(m.topped.before)} → ${fmt(m.topped.after)} 幣`, 4500); renderWallet(); if (INV && $('#invMeta')) peekInvite(INV) }
  else if (m.k === 'toast') toast(m.m, 4000)
  else if (m.k === 'profErr') { const e = $('#pErr'); if (e) { e.textContent = m.m; e.className = 'err' } else toast(m.m) }
  else if (m.k === 'profOk') { const e = $('#pErr'); if (e) { e.textContent = '✓ 已更新為「' + m.name + '」'; e.className = 'ok' } const w = $('#pShow'); if (w) w.textContent = m.name; me.name = m.name }
  else if (m.k === 'authnonce') { OA.nonce = m.nonce; OA.cfg = m.oauth; socialSetup() }
  else if (m.k === 'broke') toast(m.m, 6000)
  else if (m.k === 'standings') { STAND = m; renderStandings() }
  else if (m.k === 'restart') toast(m.m || '伺服器重新啟動中…', 0)
}
function show(s) { screen = s;['lobby', 'wait', 'game'].forEach(x => $('#' + x).classList.toggle('hide', x !== s)); if (s === 'game') layout(); if (s !== 'game') { $('#ovl').classList.add('hide'); ui = { ...ui, pid: -1, prevDisc: [0, 0, 0, 0], prevHand: null } } }
let toastT = 0;
function toast(t, ms = 2600) { const e = $('#toast'); e.textContent = t; e.classList.remove('hide'); clearTimeout(toastT); if (ms) toastT = setTimeout(hideToast, ms) }
function hideToast() { $('#toast').classList.add('hide') }

// ===== 大廳 =====
function initLobby() {
  $('#nick').value = me.name;
  $('#avs').innerHTML = [...Array(12).keys()].map(i => `<img src="${avImg(i)}" data-av="${i}" class="${i === me.av ? 'on' : ''}" alt="">`).join('');
  $('#avs').onclick = e => { const i = e.target.dataset.av; if (i == null) return; me.av = +i; LS.set('mj2_av', i); SND.init(); SND.click(); initLobby() };
  if (INV && !$('#code').value) $('#code').value = INV;
  const iv = $('#invite'); iv.classList.toggle('hide', !INV || !location.search); if (INV) { iv.innerHTML = `🀄 好友邀請你加入房間 <b>${esc(INV)}</b><span id="invMeta"></span>${me.name || acct ? '' : '<br><small>輸入暱稱（或登入）後按「加入」</small>'}`; peekInvite(INV) }
  const locked = !!acct; $('#nick').disabled = locked; if (locked) $('#nick').value = acct.name; $('#nickL').textContent = locked ? '暱稱（帳號名稱）' : '暱稱';
  renderAcct(); renderWallet();
}
function clearInv() { try { history.replaceState(null, '', location.pathname) } catch (e) { } $('#invite').classList.add('hide') }
async function peekInvite(code) {
  try {
    const j = await (await fetch('/api/room/' + code, { cache: 'no-store' })).json();
    const e = $('#invMeta'); if (!e || !j || !j.tier) return;
    const t = j.tier, short = W.coins != null && W.coins < t.min, need = short ? t.min - W.coins : 0;
    e.innerHTML = `<br><small>${fmt(t.base)} 底／${fmt(t.tai)} 台 · ${j.sets} 將 · ${fmt(t.min)} 幣起${short ? ` · <b>差 ${fmt(need)} 幣</b>` : ''}</small>`
  } catch (e) { }
}
// ===== 帳號 =====
const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '-';
function renderAcct() {
  const e = $('#acct'); if (!e) return;
  if (acct) e.innerHTML = `<div class="ac-row"><img src="${avImg(acct.av)}" alt=""><div class="ac-n"><b>${esc(acct.name)}</b><small>${acct.games} 局・胡 ${acct.wins}（${pct(acct.wins, acct.games)}）・自摸 ${acct.zimo}・放槍 ${acct.dealIns}・累計 ${acct.tai} 台・積分 ${acct.score > 0 ? '+' : ''}${acct.score}</small></div><button class="btn ghost" id="bProfile" title="修改顯示名稱">✎ 姓名</button><button class="btn ghost" id="bOut">登出</button></div>`;
  else e.innerHTML = `<div class="ac-row guest"><span class="gt"><b>訪客玩家</b><small>註冊即得 5,000 幣</small></span><button class="btn green" id="bAuth">登入／註冊</button></div>`;
}
const VCOL = { 1: '#ffb347', 2: '#4fd1c5', 3: '#d9566b', 4: '#a78bfa' };
function renderWallet() {
  const w = $('#wallet'); if (w) { w.classList.toggle('hide', W.coins == null); $('#coinN').textContent = W.coins == null ? '' : fmt(W.coins) }
  const hc = $('#hCoin'); if (hc) hc.textContent = W.coins == null ? '' : '🪙 ' + fmt(W.coins);
  const v = $('#venues'); if (!v) return;
  const bal = W.coins, lockAll = bal == null;
  v.innerHTML = (W.tiers || []).map(t => {
    const need = lockAll ? t.min : Math.max(0, t.min - bal), lock = lockAll || need > 0;
    return `<button class="vn ${lock ? 'lock' : 'on'}" data-t="${t.id}" style="--ac:${VCOL[t.id]}" aria-label="${esc(t.name)}${lock ? '（未解鎖）' : ''}">
      <span class="vn-img" style="background-image:url(${t.img})"></span>
      ${lock ? `<span class="vn-lk"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M17 9V7a5 5 0 0 0-10 0v2H5v12h14V9h-2zm-8-2a3 3 0 0 1 6 0v2H9V7zm4 9.7V18h-2v-1.3a2 2 0 1 1 2 0z"/></svg></span><span class="vn-rb">再差 ${fmt(need)} 幣</span>` : ''}
      <span class="vn-body"><b class="vn-name">${esc(t.name)}</b><small class="vn-sub">${esc(t.sub)}</small>
        <span class="vn-stakes"><b>${fmt(t.base)}</b><i>底</i><em>/</em><b>${fmt(t.tai)}</b><i>台</i></span><span class="vn-min">${fmt(t.min)} 幣起</span></span>
      ${lock ? '' : `<span class="vn-go">入座 <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span>`}</button>`
  }).join('');
  const rf = $('#refillBox'); if (rf) {
    const floor = W.dailyFloor || 1000, low = bal != null && bal < (W.minEntry || 200);
    const left = Math.max(0, (W.nextRefillMs || 0) - (Date.now() - (W._at || Date.now()))), hh = Math.floor(left / 3600000), mm = Math.ceil((left % 3600000) / 60000);
    rf.classList.remove('hide'); rf.classList.toggle('low', low);
    rf.innerHTML = low ? `<span>🌙 餘額剩 <b>${fmt(bal)}</b> 幣，暫時進不了場。<b>每晚 12 點自動補足到 ${fmt(floor)} 幣</b>（還有約 ${hh ? hh + ' 小時 ' : ''}${mm} 分）</span>`
      : `<span>🌙 每晚 12 點（台北時間）自動補足到 <b>${fmt(floor)}</b> 幣；不足 ${fmt(floor)} 才補，超過不扣</span>`
  }
}
document.addEventListener('click', e => {
  if (e.target.closest('#bApple') && !e.target.closest('#bApple').disabled) { SND.init(); return appleSignIn() }
  const c = e.target.closest('.vn'); if (!c) return; SND.init(); SND.click();
  const t = (W.tiers || []).find(x => x.id === +c.dataset.t); if (!t) return;
  if (W.coins == null || W.coins < t.min) { toast(W.coins == null ? '遊戲幣讀取中，請稍候' : `「${t.name}」要 ${fmt(t.min)} 幣才能入座，你還差 ${fmt(t.min - W.coins)} 幣`); return }
  if (!getNick()) return; $('#lerr').textContent = ''; send({ k: 'play', tier: t.id, name: me.name, av: me.av })
});
function openDlg(kind, html) { const d = $('#dlg'); d.dataset.kind = kind; $('#dlgBody').innerHTML = html; d.classList.remove('hide') }
function closeDlg() { const d = $('#dlg'); d.classList.add('hide'); d.dataset.kind = '' }
// ===== Google／Apple 登入 =====
const OA = { nonce: null, cfg: null, apple: null };
const GLOGO = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const ALOGO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M16.37 12.6c-.03-2.9 2.37-4.3 2.48-4.37-1.35-1.97-3.45-2.24-4.2-2.27-1.78-.18-3.49 1.05-4.4 1.05-.9 0-2.3-1.03-3.79-1-1.95.03-3.75 1.13-4.75 2.88-2.02 3.51-.52 8.7 1.45 11.55.96 1.4 2.11 2.96 3.62 2.9 1.45-.06 2-.94 3.75-.94s2.25.94 3.78.91c1.56-.03 2.55-1.42 3.5-2.83 1.1-1.62 1.56-3.19 1.58-3.27-.03-.01-3.02-1.16-3.05-4.61zM13.5 4.1c.8-.97 1.34-2.3 1.19-3.64-1.15.05-2.54.77-3.37 1.73-.74.85-1.39 2.22-1.21 3.53 1.28.1 2.59-.65 3.39-1.62z"/></svg>';
const loaded = {};
const loadScript = src => loaded[src] || (loaded[src] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = ok; s.onerror = () => { delete loaded[src]; no(new Error('load')) }; document.head.appendChild(s) }));
const socBtn = (cls, id, logo, label, note) => `<button type="button" class="soc-btn ${cls}" id="${id}" disabled aria-disabled="true">${logo}<span>${label}</span>${note ? `<em>${note}</em>` : ''}</button>`;
function socialSetup() {
  const box = $('#social'); if (!box || !OA.nonce) return; const c = OA.cfg || {};
  box.innerHTML = `<div id="gSlot" class="soc-slot">${c.google ? '' : socBtn('google', 'bGoogleOff', GLOGO, '使用 Google 帳號登入', '尚未開通')}</div><div id="aSlot" class="soc-slot">${c.apple ? `<button type="button" class="soc-btn apple" id="bApple">${ALOGO}<span>使用 Apple 登入</span></button>` : socBtn('apple', 'bAppleOff', ALOGO, '使用 Apple 登入', '尚未開通')}</div>`;
  if (c.google) loadScript('https://accounts.google.com/gsi/client').then(() => {
    google.accounts.id.initialize({ client_id: c.google.clientId, nonce: OA.nonce, callback: r => r && r.credential && oauthSend('google', r.credential), use_fedcm_for_prompt: true });
    const g = $('#gSlot'); if (g) google.accounts.id.renderButton(g, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', logo_alignment: 'left', locale: 'zh_TW', width: Math.min(320, g.clientWidth || 300) })
  }).catch(() => { const g = $('#gSlot'); if (g) g.innerHTML = socBtn('google', 'bGoogleOff', GLOGO, '使用 Google 帳號登入', '載入失敗') });
  if (c.apple) loadScript('https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/zh_TW/appleid.auth.js').then(() => {
    AppleID.auth.init({ clientId: c.apple.clientId, scope: 'name email', redirectURI: c.apple.redirectURI || location.origin + '/', state: 'mj', nonce: OA.nonce, usePopup: true }); OA.apple = true
  }).catch(() => { const a = $('#aSlot'); if (a) a.innerHTML = socBtn('apple', 'bAppleOff', ALOGO, '使用 Apple 登入', '載入失敗') })
}
async function appleSignIn() {
  if (!OA.apple || !window.AppleID) return toast('Apple 登入還在載入，請稍候再試');
  try {
    const r = await AppleID.auth.signIn(); const nm = r.user && r.user.name ? [r.user.name.lastName, r.user.name.firstName].filter(Boolean).join('') : '';
    if (r && r.authorization && r.authorization.id_token) oauthSend('apple', r.authorization.id_token, nm)
  } catch (e) { if (e && e.error && !/popup_closed|user_cancelled/.test(e.error)) { const x = $('#authErr'); if (x) x.textContent = 'Apple 登入失敗，請再試一次' } send({ k: 'authnonce' }) }
}
function oauthSend(provider, token, name) { const x = $('#authErr'); if (x) x.textContent = '登入中…'; send({ k: 'oauth', provider, token, nonce: OA.nonce, name }) }
function profileDlg() {
  if (!acct) return;
  openDlg('profile', `<h3>我的帳號</h3><div class="prof-av"><img src="${avImg(acct.av)}" alt=""><div><b id="pShow">${esc(acct.name)}</b><small>${acct.games} 局・胡 ${acct.wins}・積分 ${acct.score > 0 ? '+' : ''}${acct.score}</small></div></div>
    <label for="pName">顯示名稱（1–12 字）</label><input id="pName" maxlength="12" autocomplete="nickname" value="${esc(acct.name)}">
    <small style="opacity:.7">顯示在牌桌、結算畫面和排行榜上；可以隨時修改，不同玩家可以同名。不影響登入方式（帳號密碼、Google、Apple 都一樣）。</small>
    <div id="pErr" class="err"></div><div class="row c"><button class="btn gold" id="bSaveName">儲存名稱</button><button class="btn ghost" data-x="close">關閉</button></div>`);
  const i = $('#pName'); i.focus(); i.select(); i.onkeydown = e => { if (e.key === 'Enter') $('#bSaveName').click() }
}
function authDlg() {
  OA.nonce = null; OA.apple = null;
  openDlg('auth', `<h3>登入／註冊</h3><div id="social" class="social"><div class="soc-load">載入登入選項…</div></div><div class="or"><i></i><span>或用帳號密碼</span><i></i></div><label>帳號名稱（2–10 字）</label><input id="aName" maxlength="10" autocomplete="username" value="${esc(me.name)}"><label>密碼（至少 6 字）</label><input id="aPw" type="password" maxlength="64" autocomplete="current-password">
    <div class="row c"><button class="btn gold" id="bLogin">登入</button><button class="btn green" id="bReg">註冊新帳號</button></div><div id="authErr" class="err"></div><small style="opacity:.7">新註冊（含 Google／Apple）送 5,000 幣。登入後會記錄局數、胡牌、自摸、放槍、台數，並上排行榜。密碼經加密雜湊儲存。</small><button class="btn ghost" data-x="close">取消</button>`);
  send({ k: 'authnonce' })
}
async function lbDlg() {
  openDlg('lb', `<h3>🏆 排行榜</h3><div id="lbBody" class="lb">載入中…</div><button class="btn ghost" data-x="close">關閉</button>`);
  try { const j = await (await fetch('/api/leaderboard', { cache: 'no-store' })).json(); $('#lbBody').innerHTML = lbTable(j.top) }
  catch (e) { const b = $('#lbBody'); if (b) b.textContent = '讀取失敗，請稍後再試' }
}
function lbTable(top) {
  if (!top || !top.length) return '<div style="opacity:.7;text-align:center">還沒有紀錄，登入後打一局就會上榜！</div>';
  return `<table><tr><th>#</th><th>玩家</th><th>積分</th><th>局</th><th>胡</th><th>自摸</th><th>放槍</th><th>台</th><th>幣</th></tr>${top.map((u, i) => `<tr class="${acct && u.name === acct.name ? 'me' : ''}"><td>${i + 1}</td><td><img src="${avImg(u.av)}" alt="">${esc(u.name)}</td><td>${u.score > 0 ? '+' : ''}${u.score}</td><td>${u.games}</td><td>${u.wins}<small>${pct(u.wins, u.games)}</small></td><td>${u.zimo}</td><td>${u.dealIns}</td><td>${u.tai}</td><td>${u.coins != null ? fmt(u.coins) : '-'}</td></tr>`).join('')}</table>`
}
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.x === 'close') return closeDlg();
  if (t.id === 'bAuth') { SND.init(); SND.click(); authDlg() }
  else if (t.id === 'bProfile') { SND.init(); SND.click(); profileDlg() }
  else if (t.id === 'bSaveName') { const v = $('#pName').value.trim(); if (!v) { $('#pErr').textContent = '名稱不可空白'; $('#pErr').className = 'err'; return } $('#pErr').textContent = '儲存中…'; $('#pErr').className = 'err'; send({ k: 'setname', name: v }) }
  else if (t.id === 'bOut') { send({ k: 'logout', atok }); atok = null; LS.set('mj2_atok', ''); acct = null; initLobby() }
  else if (t.id === 'bLb') { SND.init(); SND.click(); lbDlg() }
  else if (t.id === 'bLogin' || t.id === 'bReg') { const n = $('#aName').value.trim(), pw = $('#aPw').value; if (n.length < 2 || pw.length < 6) { $('#authErr').textContent = '名稱至少 2 字、密碼至少 6 字'; return } $('#authErr').textContent = '處理中…'; send({ k: t.id === 'bReg' ? 'register' : 'login', name: n, pw, av: me.av }) }
});
document.addEventListener('click', e => { const b = e.target.closest('#lbTabs button'); if (!b) return; const t = document.getElementById(b.dataset.go); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); document.querySelectorAll('#lbTabs button').forEach(x => x.classList.toggle('on', x === b)) });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'aPw') $('#bLogin').click() });
function getNick() { if (acct) { me.name = acct.name; return me.name } const n = $('#nick').value.trim().slice(0, 8); if (!n) { $('#lerr').textContent = '請先輸入暱稱'; $('#nick').focus(); return null } me.name = n; LS.set('mj2_name', n); return n }
function createDlg() {
  const tiers = W.tiers || [], bal = W.coins, pick = { t: 1, sets: 1 };
  const row = () => {
    const t = tiers.find(x => x.id === pick.t) || tiers[0]; if (!t) return;
    const short = bal == null || bal < t.min, need = t ? Math.max(0, t.min - (bal || 0)) : 0;
    $('#crTiers').innerHTML = tiers.map(x => `<button type="button" class="cr-t ${x.id === pick.t ? 'on' : ''}${bal != null && bal < x.min ? ' lock' : ''}" data-t="${x.id}"><b>${fmt(x.base)}/${fmt(x.tai)}</b><small>${esc(x.name)} · ${fmt(x.min)} 幣起${bal != null && bal < x.min ? ` · 差 ${fmt(x.min - bal)} 幣` : ''}</small></button>`).join('');
    $('#crSets').innerHTML = [1, 2, 3].map(n => `<button type="button" class="cr-s ${n === pick.sets ? 'on' : ''}" data-s="${n}">${n} 將</button>`).join('') + `<small class="cr-note">${pick.sets} 將＝${pick.sets * 4} 個風圈（東南西北）</small>`;
    $('#crNeed').innerHTML = bal == null ? '遊戲幣讀取中…' : short ? `這檔要 ${fmt(t.min)} 幣才能開房，你還差 <b>${fmt(need)}</b> 幣` : `你有 ${fmt(bal)} 幣，可以開這檔`;
    $('#crNeed').className = 'err ' + (short || bal == null ? '' : 'ok');
    const go = $('#bCreateGo'); if (go) go.disabled = short || bal == null
  };
  openDlg('create', `<h3>開私人房</h3><label>底／台（與場館相同）</label><div id="crTiers" class="cr-list"></div><label>打幾將（最少 1 將）</label><div id="crSets" class="cr-sets"></div><div id="crNeed" class="err"></div><div class="row c"><button class="btn gold" id="bCreateGo">建立房間</button><button class="btn ghost" data-x="close">取消</button></div>`);
  row();
  $('#crTiers').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; pick.t = +b.dataset.t; SND.click(); row() };
  $('#crSets').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; pick.sets = +b.dataset.s; SND.click(); row() };
  $('#bCreateGo').onclick = () => { if (!getNick()) return; const t = tiers.find(x => x.id === pick.t); if (!t) return; $('#lerr').textContent = ''; closeDlg(); send({ k: 'create', name: me.name, av: me.av, tier: t.id, sets: pick.sets }) }
}
$('#bCreate').onclick = () => { SND.init(); SND.click(); if (!getNick()) return; createDlg() };
$('#bJoin').onclick = () => { SND.init(); SND.click(); if (!getNick()) return; const c = $('#code').value.trim(); if (!/^\d{4,6}$/.test(c)) { $('#lerr').textContent = '請輸入4位數房號'; return } invTried = true; $('#lerr').textContent = ''; send({ k: 'join', code: c, name: me.name, av: me.av }) };
$('#code').onkeydown = e => { if (e.key === 'Enter') $('#bJoin').click() };

// ===== 等待室 =====
function shareUrl() { return location.origin + '/?room=' + R.code }
function renderWait() {
  if (!R) return;
  const T = R.tier, pub = T && !R.priv; $('#wait').classList.toggle('tier', !!pub);
  $('#rcode').textContent = pub ? '公開桌' : R.code;
  $('#rmPill').innerHTML = T ? `<b>${esc(R.priv ? '好友房' : T.name)}</b><span>${fmt(T.base)} / ${fmt(T.tai)}　${R.priv ? (R.sets || 1) + ' 將　' : ''}${fmt(T.min)} 幣起</span>` : `<b>好友房</b><span>台灣16張 · 三階段換牌</span>`;
  $('#wAuto').classList.toggle('hide', !pub); if (pub) { waitAuto = Date.now() + R.auto; tickAuto() }
  $('#seats').innerHTML = R.seats.map((x, i) => x ? `<div class="seat full"><img src="${avImg(x.av)}" alt=""><b>${esc(x.name)}</b>${x.acct ? '<span class="tag" style="background:#9ccc65">會員</span>' : ''}${x.host ? '<span class="tag">房主</span>' : ''}${x.you ? '<span class="tag" style="background:#4fc3f7">你</span>' : ''}${!x.on ? '<span class="tag off">離線</span>' : ''}</div>` : `<div class="seat"><div class="ph">🤖</div><span>等待加入…</span><small style="opacity:.6">開始後由電腦補位</small></div>`).join('');
  $('#optChi').checked = R.chi; $('#optChi').disabled = !R.host; $('#optChiL').classList.toggle('hide', !!pub);
  $('#optFill').checked = R.fill; $('#optFill').disabled = !R.host; $('#optFillL').classList.toggle('hide', !!pub);
  $('#turnNote').textContent = `⏱ 真人 ≥ 2 位時每步限時 ${Math.round((R.turnMs || 15000) / 1000)} 秒（只有 1 位真人、其餘是電腦則不限時）`;
  $('#bStart').classList.toggle('hide', !R.host);
  const n = R.seats.filter(Boolean).length, hum = R.seats.filter(x => x && !x.ai).length, wait = R.priv && !R.fill && hum < 4;
  const short = T && W.coins != null && W.coins < T.min;
  $('#bStart').disabled = wait || (R.host && short);
  $('#bStart').textContent = pub ? '不等了・直接開打' : short ? `差 ${fmt(T.min - W.coins)} 幣，無法開始` : R.fill ? '開始遊戲（空位由電腦補上）' : wait ? `等待真人到齊（${hum}/4）` : '開始遊戲（4 位真人）';
  $('#wmsg').textContent = pub ? `目前 ${n}/4 位玩家，時間到空位由電腦補上` : R.host ? (short ? `這檔要 ${fmt(T.min)} 幣才能開打，你還差 ${fmt(T.min - W.coins)} 幣` : R.fill ? `目前 ${n}/4 位玩家，按開始後空位由電腦補上` : `電腦補位已關閉：要 4 位真人到齊才能開始（${hum}/4）`) : `等待房主開始…（目前 ${n}/4 位玩家，${R.fill ? '空位由電腦補上' : '需 4 位真人'}）`;
}
let waitAuto = 0;
function tickAuto() { const e = $('#wAutoN'); if (!e || !R || !R.tier || R.priv || R.started) return; e.textContent = Math.max(0, Math.ceil((waitAuto - Date.now()) / 1000)) }
setInterval(tickAuto, 500);
$('#optChi').onchange = () => send({ k: 'opt', chi: $('#optChi').checked });
$('#optFill').onchange = () => send({ k: 'opt', fill: $('#optFill').checked });
$('#bStart').onclick = () => { SND.init(); SND.click(); send({ k: 'start' }) };
$('#bLeave').onclick = () => { send({ k: 'leave' }) };
$('#bCopy').onclick = () => { copy(R.code); toast('已複製房號 ' + R.code) };
$('#bShare').onclick = async () => { const u = shareUrl(); try { if (navigator.share) { await navigator.share({ title: '來打麻將！', text: `房號 ${R.code}，點連結加入：`, url: u }); return } } catch (e) { } copy(u); toast('已複製邀請連結') };
function copy(t) { try { navigator.clipboard.writeText(t) } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove() } }

// ===== 版面計算（手機直／橫向、桌機） =====
function layout() {
  const W = innerWidth, H = innerHeight, port = H > W * 1.05, root = document.documentElement, gm = $('#game');
  let hw = Math.min(58, (W - 28) / 18.4), S, ow, compact = false;
  const mw = Math.min(30, Math.max(18, hw * .62));
  if (port) {
    hw = Math.min(46, (W - 30) / 9.7);
    const handH = hw * 1.36 * 2 + hw * .9 + 22, infoH = mw * 1.36 + 14, oppH = 100, actH = 84;
    S = Math.min(W - 18, H - 36 - oppH - handH - infoH - actH - 22);
    ow = Math.min(15, Math.max(9, (W / 3 - 14) / 9));
  } else {
    compact = H < 600;
    hw = Math.min(hw, H / (compact ? 12.5 : 11));
    const handH = hw * 1.36 * 1.55 + 18, infoH = compact ? 0 : mw * 1.36 + 12, topH = compact ? 0 : 84, actH = compact ? 64 : 80;
    S = Math.min(H - (compact ? 30 : 36) - topH - handH - infoH - actH - 22, W - 300);
    const col = (W - S) / 2 - 16; ow = Math.min(20, Math.max(9, col / 17));
  }
  S = Math.max(200, Math.floor(S));
  gm.classList.toggle('port', port); gm.classList.toggle('land', !port); gm.classList.toggle('compact', compact);
  root.style.setProperty('--S', S + 'px'); root.style.setProperty('--hw', hw.toFixed(1) + 'px'); root.style.setProperty('--mw', mw.toFixed(1) + 'px');
  root.style.setProperty('--pw', (S * .62 / 9 - 1.4).toFixed(1) + 'px'); root.style.setProperty('--ow', ow.toFixed(1) + 'px');
}
addEventListener('resize', () => { if (screen === 'game') { layout(); render() } });

// ===== 牌局渲染 =====
const rel = s => (s - G.you + 4) % 4, seatAt = r => (G.you + r) % 4;
function oppHTML(s) {
  const g = G.g, p = g.seats[s], port = $('#game').classList.contains('port') || $('#game').classList.contains('compact');
  const badges = (g.lk[s] ? '<i class="bdg tg">聽</i>' : '') + (g.phase.startsWith('x') && g.sel[s] ? '<i class="bdg ok">已選</i>' : '') + (G.ai[s] ? '<i class="bdg ai">電腦</i>' : '');
  const backs = p.hand ? p.hand.map(id => tile(id)).join('') : port ? `${tile(-1)}<span class="cntb">×${p.n}</span>` : [...Array(p.n)].map(() => tile(-1, rel(s) % 2 ? 'lie' : '')).join('');
  return `<div class="oh">${avHTML(s)}<div class="ni"><b>${esc(G.names[s])}${badges}</b><span class="pt">${g.sc[s] > 0 ? '+' : ''}${g.sc[s]}</span></div></div>
   <div class="obk">${backs}</div><div class="mlds">${flw(s)}${p.melds.map(m => `<span class="mld">${m.ids.map(id => tile(id)).join('')}</span>`).join('')}</div>`;
}
function avHTML(s) { const g = G.g; return `<div class="av ${g.cur === s ? 'turn' : ''}" data-s="${s}"><i class="tbar"><b></b></i><span class="tnum"></span><img src="${avImg(G.avs[s])}" alt=""><span class="wn">${WN[(s - g.dealer + 4) % 4]}</span>${g.dealer === s ? `<span class="dl">莊${g.run ? g.run : ''}</span>` : ''}${G.ai[s] && R && R.seats[s] && !R.seats[s].ai ? '<span class="offl">離線</span>' : ''}</div>` }

function render() {
  if (!G) return; const g = G.g, you = G.you, p = G.prompt;
  if (p && p.pid !== ui.pid) { ui.pid = p.pid; ui.sel = new Set(); ui.up = -1; ui.ting = false; ui.chi = false; ui.deadline = Date.now() + p.left; if (p.req.t !== 'next') SND.turn() }
  if (!p) ui.pid = -1;
  const myP = p && ui.answered !== p.pid ? p : null;
  const sets = g.sets || (R && R.priv ? R.sets : 0), setI = g.setI || (R && R.setI) || 1;
  $('#hRound').textContent = sets ? `${WN[g.rw]}風圈 · 第 ${setI} 將 / 共 ${sets} 將` : `${WN[g.rw]}風${WN[g.hi]}局`;
  $('#hInfo').textContent = `莊：${G.names[g.dealer]}${g.run ? ' 連' + g.run : ''}`;
  $('#hCode').textContent = G.tier ? (R && R.priv ? '房號 ' + R.code + '・' : '') + (G.tier.name ? G.tier.name + '・' : '') + fmt(G.tier.base) + ' / ' + fmt(G.tier.tai) : R ? '房號 ' + R.code : '';
  if (G.tier && W.coins != null) $('#hCoin').textContent = '🪙 ' + fmt(W.coins); else $('#hCoin').textContent = '';
  for (let r = 1; r < 4; r++) $('#o' + r).innerHTML = oppHTML(seatAt(r));
  for (let r = 0; r < 4; r++) {
    const s = seatAt(r), d = g.seats[s].disc, prev = ui.prevDisc[s];
    $('#p' + r).innerHTML = d.map((id, i) => tile(id, (i >= prev && i === d.length - 1 && d.length > prev ? 'fly ' : '') + (g.lastD === s && i === d.length - 1 ? 'last' : ''))).join('');
    ui.prevDisc[s] = d.length;
  }
  const cur = g.cur >= 0 ? rel(g.cur) : -1;
  $("#cmp").innerHTML = `<div class="wl">${g.wall}</div><div>剩餘</div><div class="tm" id="tmr"></div>` +
    [0, 1, 2, 3].map(r => `<span class="wd w${r} ${cur === r ? 'on' : ''}">${WN[(seatAt(r) - g.dealer + 4) % 4]}</span>`).join('') + (cur >= 0 ? `<span class="bar b${cur}"></span>` : '');
  // 我的資訊
  const mp = g.seats[you];
  $('#myinfo').innerHTML = `<div class="oh">${avHTML(you)}<div class="ni"><b>${esc(G.names[you])}（你）${g.lk[you] ? '<i class="bdg tg">聽</i>' : ''}</b><span class="pt">${g.sc[you] > 0 ? '+' : ''}${g.sc[you]}</span></div></div><div class="mlds">${flw(you)}${mp.melds.map(m => `<span class="mld">${m.ids.map(id => tile(id)).join('')}</span>`).join('')}</div>`;
  tick();
  // 手牌
  const hand = mp.hand || [];
  if (ui.prevHand && g.phase.startsWith('x')) { /* 換牌後標示新牌 */ }
  const req = myP && myP.req, mode = req ? req.t : null;
  const dw = g.dw >= 0 && hand.includes(g.dw) ? g.dw : -1;
  const ordered = dw >= 0 ? [...hand.filter(x => x !== dw), dw] : hand;
  const tingOK = id => tenp(hand.filter(y => y !== id));
  $('#hand').innerHTML = ordered.map(id => {
    let c = [];
    if (id === dw) c.push('drw');
    if (ui.got.has(id)) c.push('got');
    if (mode === 'pick') { if (ui.sel.has(id)) c.push('sel'); if (req.c != null && cat(ty(id)) === req.c) c.push('need') }
    if (mode === 'discard') { if (ui.up === id) c.push('up'); if (ui.ting && !tingOK(id)) c.push('dim') }
    return tile(id, c.join(' '))
  }).join('');
  // 動作按鈕 + 提示
  let acts = '', ban = g.msg || '';
  if (req) {
    if (mode === 'pick') {
      const ok = okSel(hand, [...ui.sel], req.c);
      ban = req.title + (req.c != null ? `\n須優先交出「${CATN[req.c]}」（持有 ${hand.filter(x => cat(ty(x)) === req.c).length} 張，黃線標示）` : '') + `\n已選 ${ui.sel.size}/4`;
      acts = `<button class="btn gold pbtn" data-a="pick" ${ok ? '' : 'disabled'}>確認交出 ${ui.sel.size}/4</button>`;
    } else if (mode === 'target') {
      ban = req.canSkip ? '【第二階段】你是莊家：選擇交換對象，或選「不換牌」\n（不換＝第二、三階段都略過，直接開打）' : '【第二階段】你是莊家：選擇交換對象';
      acts = `<div class="tgts">${req.opts.map(s => `<button class="btn gold" data-a="target" data-v="${s}"><img src="${avImg(G.avs[s])}" alt="">${esc(G.names[s])}</button>`).join('')}${req.canSkip ? `<button class="btn skip2" data-a="target" data-v="-1">不換牌</button>` : ''}</div>`;
    } else if (mode === 'cat') {
      ban = `指定 ${esc(G.names[req.tgt])} 交出的牌類：`;
      acts = `<div class="tgts">${CATN.map((n, i) => `<button class="btn gold" data-a="cat" data-v="${i}">${n}</button>`).join('')}</div>`;
    } else if (mode === 'tsumo') {
      ban = req.kb ? '槓上開花！可以自摸' : '可以自摸胡牌！';
      const tw = g.dw >= 0 ? tile(g.dw, 'mini') : '';
      acts = `<button class="ab hu" data-a="tsumo" data-v="1">胡<small>自摸</small>${tw}</button><button class="ab guo" data-a="tsumo" data-v="0">過</button>`;
    } else if (mode === 'kong') {
      ban = '可以槓牌！';
      acts = req.opts.map((o, i) => `<button class="ab gang" data-a="kong" data-v="${i}">槓<small>${esc(tname(o.t))}</small></button>`).join('') + `<button class="ab guo" data-a="kong" data-v="-1">過</button>`;
    } else if (mode === 'discard') {
      ban = ui.ting ? '聽牌模式：選一張打出後會聽牌的牌（暗色的牌不可打）' : '輪到你出牌：點一張牌升起，再點一次打出';
      if (req.canTing) acts = `<button class="ab ting ${ui.ting ? 'on' : ''}" data-a="ting">聽</button>`;
    } else if (mode === 'claim') {
      ban = req.rob ? `${esc(G.names[req.from])} 加槓【${tname(ty(req.id))}】，可以搶槓胡！` : `${esc(G.names[req.from])} 打出【${tname(ty(req.id))}】`;
      const ct = tile(req.id, 'mini');
      if (ui.chi && req.chi) acts = req.chi.map((c, i) => `<button class="chiopt" data-a="chi" data-v="${i}">${[req.id, ...c].sort((a, b) => ty(a) - ty(b)).map(id => tile(id)).join('')}</button>`).join('') + `<button class="ab guo" data-a="chiback">返回</button>`;
      else {
        const lab = (v, cls, name) => `<button class="ab ${cls}" data-a="claim" data-v="${v}">${name}${ct}</button>`;
        acts = `<span class="claim-src">${req.rob ? '加槓' : '打出'}${ct}</span>` +
          (req.hu ? lab('hu', 'hu', '胡') : '') + (req.kong ? lab('kong', 'gang', '槓') : '') + (req.pong ? lab('pong', 'peng', '碰') : '') +
          (req.chi ? `<button class="ab chi" data-a="chi0">吃${ct}</button>` : '') +
          `<button class="ab guo" data-a="claim" data-v="pass">過</button>`;
      }
    }
  } else if (p && ui.answered === p.pid) ban = '等待其他玩家…';
  else if (g.phase.startsWith('x')) { const w = [0, 1, 2, 3].filter(s => !g.sel[s]).length; if (g.msg) ban = g.msg }
  const tm = p && p.timed && ui.answered !== p.pid && p.req.t !== 'next'; // 真人 ≥ 2 位：輪到我的每一步都有倒數
  $('#acts').innerHTML = acts; $('#banner').innerHTML = esc(ban.replace(/&amp;/g, '&')) + (tm ? '<span class="tcd">⏱ <b id="tcdN"></b></span><i class="tline"><b></b></i>' : ''); $('#banner').classList.toggle('timed', !!tm); $('#mine').classList.toggle('claiming', mode === 'claim');
  renderSettle();
  tick();
}
// 每步倒數（真人 ≥ 2 位時，伺服器計時）：我自己顯示牌桌中央「⏱ 秒數」＋頭像下方進度條；其他真人頭像下方也有進度條
function tick() {
  if (!G) return; const p = G.prompt, e = $('#tmr');
  if (e) e.textContent = '';
  const bn = $('#banner'), lb = bn && bn.querySelector('.tline b'), nn = $('#tcdN');
  if (lb && p && p.timed) { const left = Math.max(0, ui.deadline - Date.now()), lim = p.limit || 15000, f = Math.min(1, left / lim); lb.style.width = (f * 100).toFixed(1) + '%'; bn.style.setProperty('--tc', f > .5 ? '#6fe39a' : f > .25 ? '#f2c14e' : '#ff6b5e'); bn.classList.toggle('hot', left <= 5000); if (nn) nn.textContent = Math.ceil(left / 1000) }
  document.querySelectorAll('.av[data-s]').forEach(a => {
    const s = +a.dataset.s, end = ui.tmEnd && ui.tmEnd[s], lim = (ui.tmLim && ui.tmLim[s]) || 15000;
    const on = !!end && (s !== G.you || !G.prompt || ui.answered !== G.prompt.pid);
    a.classList.toggle('timed', on); if (!on) return;
    const left = Math.max(0, end - Date.now()), f = Math.min(1, left / lim), b = a.querySelector('.tbar b'), n = a.querySelector('.tnum');
    b.style.width = (f * 100).toFixed(1) + '%'; a.style.setProperty('--tc', f > .5 ? '#6fe39a' : f > .25 ? '#f2c14e' : '#ff6b5e'); n.textContent = Math.ceil(left / 1000); a.classList.toggle('hot', left <= 5000)
  })
}
setInterval(tick, 100);

function answer(v) { const p = G.prompt; if (!p) return; ui.answered = p.pid; send({ k: 'ans', pid: p.pid, v }); SND.click(); render() }
$('#hand').addEventListener('click', e => {
  const t = e.target.closest('[data-i]'); if (!t || !G) return; const id = +t.dataset.i, p = G.prompt; if (!p || ui.answered === p.pid) return;
  SND.init();
  if (p.req.t === 'pick') { if (ui.sel.has(id)) ui.sel.delete(id); else if (ui.sel.size < 4) ui.sel.add(id); SND.click(); render() }
  else if (p.req.t === 'discard') {
    const hand = G.g.seats[G.you].hand; if (ui.ting && !tenp(hand.filter(y => y !== id))) { toast('打這張不會聽牌'); return }
    if (ui.up === id) answer({ id, ting: ui.ting }); else { ui.up = id; SND.click(); render() }
  }
});
$('#hand').addEventListener('dblclick', e => { const t = e.target.closest('[data-i]'); const p = G && G.prompt; if (t && p && p.req.t === 'discard' && ui.answered !== p.pid) { const id = +t.dataset.i; if (!ui.ting || tenp(G.g.seats[G.you].hand.filter(y => y !== id))) answer({ id, ting: ui.ting }) } });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || !G) return; SND.init(); const a = b.dataset.a, v = b.dataset.v;
  if (a === 'pick') answer([...ui.sel]);
  else if (a === 'target' || a === 'cat') answer(+v);
  else if (a === 'tsumo') answer(v === '1');
  else if (a === 'kong') answer(+v);
  else if (a === 'ting') { ui.ting = !ui.ting; ui.up = -1; SND.click(); render() }
  else if (a === 'claim') answer({ a: v });
  else if (a === 'chi0') { const c = G.prompt.req.chi; if (c.length === 1) answer({ a: 'chi', i: 0 }); else { ui.chi = true; render() } }
  else if (a === 'chi') answer({ a: 'chi', i: +v });
  else if (a === 'chiback') { ui.chi = false; render() }
  else if (a === 'next') answer(true);
});

// ===== 事件動畫 =====
const POS = [[50, 80], [82, 50], [50, 20], [18, 50]];
function callout(s, txt, cls) {
  const r = rel(s), d = document.createElement('div'); d.className = 'co c-' + cls; d.textContent = txt; d.style.left = POS[r][0] + '%'; d.style.top = POS[r][1] + '%';
  $('#callouts').appendChild(d); setTimeout(() => d.remove(), 1200)
}
function handleEvents(evs, first) {
  const hand = (G.g.seats[G.you].hand || []);
  for (const e of evs) {
    if (first) continue;
    if (e.k === 'deal') { SND.deal(); ui.prevDisc = [0, 0, 0, 0]; ui.got = new Set(); ui.prevHand = hand.slice(); $('#ovl').classList.add('hide') }
    else if (e.k === 'draw') { SND.pickup(e.seat === G.you); if (e.seat !== G.you) bump(e.seat) }
    else if (e.k === 'discard') { SND.tile(); if (e.ting) setTimeout(() => { callout(e.seat, '聽', 'ting'); SND.claim('ting') }, 250) }
    else if (e.k === 'autohu') { toast('自動胡牌', 2200); callout(e.seat, '自動胡牌', 'hu'); SND.claim('hu') }
    else if (e.k === 'claim') { const m = { chi: ['吃', 'chi'], pong: ['碰', 'peng'], kong: ['槓', 'gang'], hu: ['胡', 'hu'] }[e.a]; if (m) { callout(e.seat, m[0], m[1]); if (e.a === 'kong') { SND.kong(); shake() } else if (e.a !== 'hu') SND.claim(e.a) } }
    else if (e.k === 'flower') { SND.tile(); callout(e.seat, '補花', 'ting') }
    else if (e.k === 'swap') { SND.swap(); const prev = new Set(ui.prevHand || []); ui.got = new Set(hand.filter(x => !prev.has(x))); setTimeout(() => { ui.got = new Set(); }, 1700) }
    else if (e.k === 'win') { winFx(e.seat, e.how); }
    else if (e.k === 'drawgame') { SND.draw() }
  }
  ui.prevHand = hand.slice();
}
function bump(s) { const r = rel(s); const el = r ? $('#o' + r + ' .obk') : null; if (el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump') } }
function shake() { const b = $('#board'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake') }
function winFx(s, how) {
  const r = G.g.res, iLost = r && r.from === G.you && s !== G.you;
  if (iLost) SND.lose(); else if (how === '自摸' || how === '八仙過海') SND.zimo(); else SND.ron();
  ui.winFxUntil = Date.now() + 2200; ui.settleAnim = true;
  const tot = r ? r.tai + (r.dealerTai || 0) : 0, big = tot >= 8;
  const f = document.createElement('div'); f.className = 'winfx' + (big ? ' huge' : ''); f.innerHTML = `<div class="rays"></div><div class="big">${how === '自摸' ? '自摸' : how === '榮胡' ? '胡' : esc(how)}<small>${esc(G.names[s])}${tot ? `・${tot} 台` : ''}</small>${big ? '<em>大牌！</em>' : ''}</div>`;
  document.body.appendChild(f); setTimeout(() => f.remove(), 2200);
  confetti(big ? 320 : 160); if (big) setTimeout(() => confetti(200), 700); setTimeout(render, 2250)
}
function confetti(nP = 160) {
  const c = document.createElement('canvas'); c.width = innerWidth; c.height = innerHeight; $('#fx').appendChild(c); const x = c.getContext('2d');
  const cols = ['#ffd54f', '#ff5252', '#69f0ae', '#40c4ff', '#fff', '#ffab40'];
  const P = [...Array(nP)].map(() => ({ x: c.width / 2, y: c.height * .45, vx: (Math.random() - .5) * 18, vy: -Math.random() * 16 - 4, r: Math.random() * 6 + 3, c: cols[Math.random() * cols.length | 0], a: Math.random() * 6, va: (Math.random() - .5) * .4 }));
  const t0 = performance.now();
  (function fr(t) { x.clearRect(0, 0, c.width, c.height); P.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .45; p.vx *= .99; p.a += p.va; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); x.restore() }); if (t - t0 < 2600) requestAnimationFrame(fr); else c.remove() })(t0)
}
function renderSettle() {
  const g = G.g, o = $('#ovl');
  if (g.phase !== 'end' || !g.res) { o.classList.add('hide'); return }
  if (Date.now() < ui.winFxUntil) return;
  const r = g.res, p = G.prompt, canNext = p && p.req.t === 'next' && ui.answered !== p.pid;
  let h = `<div class="settle">`;
  if (r.w >= 0) {
    const ws = g.seats[r.w];
    h += `<h2>${esc(G.names[r.w])}　${r.how}！</h2>`;
    h += `<div class="whand">${(ws.hand || []).map(id => tile(id, id === r.winTile ? 'wt' : '')).join('')}${ws.melds.map(m => `<span class="mld">${m.ids.map(id => tile(id)).join('')}</span>`).join('')}${flw(r.w)}</div>`;
    const an = ui.settleAnim, totTai = (r.tai | 0) + (r.dealerTai | 0), items = (r.items || [...r.list.map(([t, n]) => ({ n, t })), ...(r.dealerTai ? [{ n: r.dealerLbl, t: r.dealerTai }] : [])]).map(x => [x.t, x.n]);
    h += `<div class="chips ${an ? 'anim' : ''}">${items.map(([n, x], i) => `<span class="chip ${n === 0 ? 'zero' : ''}" style="--d:${i * .18}s">${esc(x)} ${n} 台</span>`).join('')}<span class="chip tot" style="--d:${items.length * .18}s">共 <b id="taiN" data-n="${totTai}">${totTai}</b> 台${r.from >= 0 ? `・${r.how === '榮胡' ? '放槍' : '付台'}：${esc(G.names[r.from])}` : ''}</span></div>`;
  } else h += `<h2>流局</h2><div style="text-align:center;opacity:.85">牌摸完了，莊家連莊</div>`;
  h += `<div class="scores">${[0, 1, 2, 3].map(s => `<div class="sc1 ${s === r.w ? 'w' : ''}"><img src="${avImg(G.avs[s])}" alt=""><b>${esc(G.names[s])}</b><span class="d ${r.delta[s] > 0 ? 'p' : r.delta[s] < 0 ? 'n' : ''}">${r.delta[s] > 0 ? '+' : ''}${r.delta[s]}</span><span>總分 ${g.sc[s]}</span></div>`).join('')}</div>`;
  if (G.tier) {
    const c = G.coin;
    if (!c) h += `<div class="coinres"><small>幣結算中…</small></div>`;
    else {
      const who = c.howKind === 'draw' ? '流局，幣不動' : c.howKind === 'ron' ? `放槍：${esc(G.names[c.from] || '')} 付 ${fmt(c.pay)}` : `自摸：其餘三家各付 ${fmt(c.pay)}`;
      const cap = (c.payers || []).filter(p => p.capped).map(p => `${esc(G.names[p.s])}只付了 ${fmt(-p.applied)}`).join('、');
      h += `<div class="coinres ${c.d > 0 ? 'p' : c.d < 0 ? 'n' : ''}">
        <div class="cr-eq">${c.howKind === 'draw' ? '流局' : `底 ${fmt(c.base)} + ${fmt(c.tai)} 台 × ${fmt(c.perTai)} = <b>${fmt(c.pay)}</b>`}${c.dealerTai ? `<small>（含莊家／連莊 ${c.dealerTai} 台）</small>` : ''}</div>
        <div class="cr-who">${who}${cap ? `・${cap}，餘額見底` : (c.capped && c.d < 0 ? '・餘額見底，最多輸到 0' : '')}</div>
        <div class="cr-me">本局 <b>${c.d > 0 ? '+' : ''}${fmt(c.d)}</b> 幣　餘額 <b>${c.bal == null ? '—' : fmt(c.bal)}</b></div>
      </div>`
    }
  }
  h += `<details><summary style="font-size:13px">查看各家手牌</summary><div class="ohands">${[0, 1, 2, 3].filter(s => s !== r.w).map(s => `<div><b style="width:70px">${esc(G.names[s])}</b>${(g.seats[s].hand || []).map(id => tile(id)).join('')}</div>`).join('')}</div></details>`;
  if (r.setEnd && r.lastSet) h += `<div style="text-align:center;font-size:18px;color:var(--gold)">🏁 本場結束，查看總成績</div>`;
  else if (r.setEnd) h += `<div style="text-align:center;font-size:18px;color:var(--gold)">🏁 第 ${r.setI || 1} 將結束！冠軍：${esc(G.names[r.champ])}</div>`;
  const nxt = r.lastSet ? '查看總成績' : r.setEnd ? '下一將' : '下一局';
  h += canNext ? `<button class="btn gold big" data-a="next">${nxt} <span id="ncd"></span></button>` : `<div style="text-align:center;opacity:.8">等待其他玩家…</div>`;
  h += `</div>`;
  o.innerHTML = h; o.classList.remove('hide');
  if (ui.settleAnim) {
    ui.settleAnim = false; const cnt = $$('.chips.anim .chip').length;
    for (let i = 0; i < cnt; i++) setTimeout(() => SND.chip(i), i * 180);
    // 「共 N 台」一開始就顯示胡牌台＋莊家／連莊台，不再從 0 往上跳（避免停在中間值）
  }
}
setInterval(() => { const e = $('#ncd'); if (e && G && G.prompt) e.textContent = '(' + Math.max(0, Math.ceil((ui.deadline - Date.now()) / 1000)) + ')' }, 500);

// ===== 選單 =====
$('#bMute').onclick = () => { SND.on = !SND.on; LS.set('mj2_mute', SND.on ? '0' : '1'); $('#bMute').textContent = SND.on ? '🔊' : '🔇'; SND.init(); SND.click() };
$('#bMute').textContent = SND.on ? '🔊' : '🔇';
$('#bMenu').onclick = () => $('#menu').classList.remove('hide');
$('#mResume').onclick = () => $('#menu').classList.add('hide');
$('#mRules').onclick = () => { $('#menu').classList.add('hide'); alert($('.rules p').textContent) };
$('#mLeave').onclick = () => { if (confirm('確定離開牌局？你的位置會由電腦接手。')) { $('#menu').classList.add('hide'); send({ k: 'leave' }) } };
document.addEventListener('pointerdown', () => SND.init(), { once: true });

function renderStandings() {
  const m = STAND, box = $('#stand'); if (!m || !box) return;
  const rows = (m.rows || []).slice().sort((a, b) => a.rank - b.rank || b.d - a.d);
  const T = m.tier, title = m.early ? '本場提早結束' : '本場總成績';
  let h = `<div class="card stand"><h3>${title}</h3>`;
  if (T) h += `<p class="st-sub">${esc(T.name || '好友房')} · ${fmt(T.base)} / ${fmt(T.tai)} · ${m.sets || 1} 將 · 共 ${m.hands || 0} 局${m.early ? '（有人餘額見底）' : ''}</p>`;
  h += `<ol class="st-list">${rows.map(x => `<li class="st-row r${x.rank}${x.ai ? ' ai' : ''}"><span class="rk">${x.rank}</span><img src="${avImg(x.av)}" alt=""><b>${esc(x.name)}${x.ai ? '<small>電腦</small>' : ''}${x.bust ? '<small>破產</small>' : ''}</b><span class="d ${x.d > 0 ? 'p' : x.d < 0 ? 'n' : ''}">${x.d > 0 ? '+' : ''}${fmt(x.d)}</span></li>`).join('')}</ol>`;
  h += `<button class="btn gold big" id="bStandOk">回到房間</button></div>`;
  box.innerHTML = h; box.classList.remove('hide');
  const go = () => { STAND = null; box.classList.add('hide'); box.innerHTML = ''; if (R && !R.started) { show('wait'); renderWait() } else if (!R) show('lobby') };
  $('#bStandOk').onclick = go
}

initLobby(); connect();
