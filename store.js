'use strict';
// 帳號／戰績儲存：有 DATABASE_URL 用 Postgres（重啟、休眠、重新部署都不會遺失），否則用本機 JSON 檔（data/）
// 密碼用 scrypt（隨機鹽）雜湊；登入憑證只存 SHA-256 雜湊
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const hashPw = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, SCRYPT, (e, k) => e ? no(e) : ok(k.toString('hex'))));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const COINS = require('./coins');
const STAT0 = () => ({ games: 0, wins: 0, zimo: 0, dealIns: 0, tai: 0, score: 0 });
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>&"'`\\\s]/g, '').slice(0, 10);
// 顯示名稱（牌桌／結算／排行榜）：去掉控制字元與會破壞 HTML 的符號，空白收成一個、去頭尾，最多 12 個字（以字元計）；可重複
const BAD_WORDS = ['幹你娘', '幹您娘', '幹林', '操你', '肏', '他媽的', '他媽', '你媽', '雞掰', '機掰', '雞巴', '靠北', '靠腰', '婊子', '王八蛋', 'fuck', 'shit', 'bitch', 'nigger', 'nigga', 'cunt', 'asshole', 'dick', 'pussy', 'porn'];
const cleanDisplay = s => Array.from(String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 12).join('').trim();
const badName = n => { const t = String(n).toLowerCase().replace(/[\s._\-*+~!@#$%^()=\[\]{}|:;,/?0-9]/g, ''); return BAD_WORDS.some(w => t.includes(w)) };
const DEFAULT_NAME = () => '玩家' + (1000 + crypto.randomInt(9000));

function pub(u) { return { name: u.display, av: u.av, games: u.games, wins: u.wins, zimo: u.zimo, dealIns: u.dealIns, tai: u.tai, score: u.score, coins: u.coins ?? COINS.ACCT_START } }
const validGid = g => typeof g === 'string' && /^[a-f0-9]{16,40}$/.test(g);

class FileStore {
  constructor(dir) { this.kind = 'file'; this.f = path.join(dir, 'accounts.json'); this.dir = dir; this.d = { users: {}, tokens: {}, guests: {}, idents: {}, seq: 0 }; this.t = null }
  async init() {
    fs.mkdirSync(this.dir, { recursive: true }); try { this.d = JSON.parse(fs.readFileSync(this.f, 'utf8')) } catch (e) { }
    this.d.guests = this.d.guests || {}; this.d.idents = this.d.idents || {};
    for (const u of Object.values(this.d.users)) if (u.coins == null) u.coins = COINS.ACCT_START; // 既有帳號升級：補 5000 幣
    const old = Date.now() - 90 * 86400000; for (const g in this.d.guests) if (this.d.guests[g].at < old) delete this.d.guests[g];
  }
  save() { if (this.t) return; this.t = setTimeout(() => { this.t = null; const tmp = this.f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.d)); fs.renameSync(tmp, this.f) }, 300) }
  flush() { if (this.t) { clearTimeout(this.t); this.t = null; fs.writeFileSync(this.f, JSON.stringify(this.d)) } }
  async getByName(key) { return Object.values(this.d.users).find(u => u.key === key) || null }
  async create(u) { u.id = ++this.d.seq; Object.assign(u, STAT0()); u.coins = COINS.ACCT_START; u.refillDay = ''; this.d.users[u.id] = u; this.save(); return u }
  async addToken(h, uid) { this.d.tokens[h] = { uid, at: Date.now() }; this.save() }
  async delToken(h) { delete this.d.tokens[h]; this.save() }
  async byTokenHash(h) { const t = this.d.tokens[h]; return t ? this.d.users[t.uid] || null : null }
  async byId(id) { return this.d.users[id] || null }
  async add(id, s) { const u = this.d.users[id]; if (!u) return; for (const k in s) u[k] += s[k]; this.save() }
  async top(n) { return Object.values(this.d.users).filter(u => u.games > 0).sort((a, b) => b.score - a.score || b.wins - a.wins).slice(0, n) }
  async setAv(id, av) { const u = this.d.users[id]; if (u) { u.av = av; this.save() } }
  async setDisplay(id, v) { const u = this.d.users[id]; if (u) { u.display = v; this.save() } }
  // ---- 遊戲幣：ref = {uid} 或 {gid}；回傳 {coins, bonusAt} ----
  rec(ref) { if (ref.uid) { const u = this.d.users[ref.uid]; return u ? { get c() { return u.coins }, set c(v) { u.coins = v }, get d() { return u.refillDay || '' }, set d(v) { u.refillDay = v } } : null }
    let g = this.d.guests[ref.gid]; if (!g) g = this.d.guests[ref.gid] = { coins: COINS.GUEST_START, refillDay: '', at: Date.now() };
    g.at = Date.now(); return { get c() { return g.coins }, set c(v) { g.coins = v }, get d() { return g.refillDay || '' }, set d(v) { g.refillDay = v } } }
  async getCoins(ref) { const r = this.rec(ref); return r ? { coins: r.c, day: r.d } : null }
  // 每晚 12 點補足：同一個台北日期只做一次；低於 1000 補到剛好 1000，高於 1000 不動
  async daily(ref, today) { const r = this.rec(ref); if (!r) return null; const before = r.c, x = COINS.dailyTopUp(r.c, r.d, today); if (r.d !== today || x.topped) { r.c = x.coins; r.d = today; this.save() } return { coins: x.coins, before, topped: x.topped } }
  async dailyAll(today) { let n = 0, tot = 0; const one = o => { tot++; const x = COINS.dailyTopUp(o.coins, o.refillDay || '', today); if (x.topped) { o.coins = x.coins; n++ } o.refillDay = today }; Object.values(this.d.users).forEach(one); Object.values(this.d.guests).forEach(one); this.save(); return { topped: n, total: tot } }
  // ---- 第三方登入身分（Google／Apple）----
  async identGet(provider, pid) { return this.d.idents[provider + ':' + pid] || null }
  async identAdd(provider, pid, uid, email) { const k = provider + ':' + pid; if (!this.d.idents[k]) { this.d.idents[k] = { uid, email: email || null }; this.save() } }
  async identByEmail(email) { const e = Object.values(this.d.idents).find(x => x.email && x.email === email); return e || null }
  async addCoins(ref, delta) { const r = this.rec(ref); if (!r) return null; const before = r.c; r.c = Math.max(0, before + delta); this.save(); return { before, after: r.c } }
  async setCoins(ref, coins) { const r = this.rec(ref); if (!r) return; r.c = coins; this.save() }
}

class PgStore {
  constructor(url, PoolCls) { this.kind = 'postgres'; const Pool = PoolCls || require('pg').Pool; this.pool = new Pool({ connectionString: url, max: 4, ssl: /sslmode=|render\.com/.test(url) ? { rejectUnauthorized: false } : undefined }); this.pool.on && this.pool.on('error', e => console.error('pg pool', e.message)) }
  q(sql, a) { return this.pool.query(sql, a) }
  async init() {
    await this.q(`CREATE TABLE IF NOT EXISTS mj_users (id SERIAL PRIMARY KEY, key TEXT UNIQUE NOT NULL, display TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, av INT NOT NULL DEFAULT 0,
      games INT NOT NULL DEFAULT 0, wins INT NOT NULL DEFAULT 0, zimo INT NOT NULL DEFAULT 0, deal_ins INT NOT NULL DEFAULT 0, tai INT NOT NULL DEFAULT 0, score INT NOT NULL DEFAULT 0, created TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await this.migrate();
    await this.q(`CREATE TABLE IF NOT EXISTS mj_guests (gid TEXT PRIMARY KEY, coins INT NOT NULL DEFAULT 1000, bonus_at BIGINT NOT NULL DEFAULT 0, updated TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await this.q(`ALTER TABLE mj_guests ADD COLUMN IF NOT EXISTS refill_day TEXT NOT NULL DEFAULT ''`);
    await this.q(`DELETE FROM mj_guests WHERE updated < now() - interval '90 days'`);
    await this.q(`CREATE TABLE IF NOT EXISTS mj_idents (provider TEXT NOT NULL, pid TEXT NOT NULL, uid INT NOT NULL REFERENCES mj_users(id) ON DELETE CASCADE, email TEXT, created TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (provider, pid))`);
    await this.q(`CREATE TABLE IF NOT EXISTS mj_tokens (h TEXT PRIMARY KEY, uid INT NOT NULL REFERENCES mj_users(id) ON DELETE CASCADE, created TIMESTAMPTZ NOT NULL DEFAULT now())`);
  }
  async migrate() { // 舊版資料表升級：既有帳號自動補 5000 幣
    await this.q('ALTER TABLE mj_users ADD COLUMN IF NOT EXISTS coins INT NOT NULL DEFAULT 5000');
    await this.q('ALTER TABLE mj_users ADD COLUMN IF NOT EXISTS bonus_at BIGINT NOT NULL DEFAULT 0');
    await this.q(`ALTER TABLE mj_users ADD COLUMN IF NOT EXISTS refill_day TEXT NOT NULL DEFAULT ''`)
  }
  row(r) { return r ? { id: r.id, key: r.key, display: r.display, salt: r.salt, hash: r.hash, av: r.av, games: r.games, wins: r.wins, zimo: r.zimo, dealIns: r.deal_ins, tai: r.tai, score: r.score, coins: r.coins } : null }
  async getByName(key) { return this.row((await this.q('SELECT * FROM mj_users WHERE key=$1', [key])).rows[0]) }
  async create(u) { const r = (await this.q('INSERT INTO mj_users (key,display,salt,hash,av) VALUES ($1,$2,$3,$4,$5) RETURNING *', [u.key, u.display, u.salt, u.hash, u.av])).rows[0]; return this.row(r) }
  async addToken(h, uid) { await this.q('INSERT INTO mj_tokens (h,uid) VALUES ($1,$2)', [h, uid]) }
  async delToken(h) { await this.q('DELETE FROM mj_tokens WHERE h=$1', [h]) }
  async byTokenHash(h) { return this.row((await this.q('SELECT u.* FROM mj_tokens t JOIN mj_users u ON u.id=t.uid WHERE t.h=$1', [h])).rows[0]) }
  async byId(id) { return this.row((await this.q('SELECT * FROM mj_users WHERE id=$1', [id])).rows[0]) }
  async add(id, s) { await this.q('UPDATE mj_users SET games=games+$2, wins=wins+$3, zimo=zimo+$4, deal_ins=deal_ins+$5, tai=tai+$6, score=score+$7 WHERE id=$1', [id, s.games, s.wins, s.zimo, s.dealIns, s.tai, s.score]) }
  async top(n) { return (await this.q('SELECT * FROM mj_users WHERE games>0 ORDER BY score DESC, wins DESC LIMIT $1', [n])).rows.map(r => this.row(r)) }
  async setAv(id, av) { await this.q('UPDATE mj_users SET av=$2 WHERE id=$1', [id, av]) }
  async setDisplay(id, v) { await this.q('UPDATE mj_users SET display=$2 WHERE id=$1', [id, v]) }
  // ---- 遊戲幣（樂觀鎖：UPDATE ... WHERE coins=舊值，失敗就重試）----
  async getCoins(ref) {
    if (ref.uid) { const r = (await this.q('SELECT coins, refill_day FROM mj_users WHERE id=$1', [ref.uid])).rows[0]; return r ? { coins: r.coins, day: r.refill_day || '' } : null }
    await this.q('INSERT INTO mj_guests (gid) VALUES ($1) ON CONFLICT (gid) DO NOTHING', [ref.gid]);
    const r = (await this.q('SELECT coins, refill_day FROM mj_guests WHERE gid=$1', [ref.gid])).rows[0]; return { coins: r.coins, day: r.refill_day || '' }
  }
  async addCoins(ref, delta) {
    for (let i = 0; i < 5; i++) {
      const cur = await this.getCoins(ref); if (!cur) return null; const after = Math.max(0, cur.coins + delta);
      const r = ref.uid ? await this.q('UPDATE mj_users SET coins=$2 WHERE id=$1 AND coins=$3', [ref.uid, after, cur.coins]) : await this.q('UPDATE mj_guests SET coins=$2, updated=now() WHERE gid=$1 AND coins=$3', [ref.gid, after, cur.coins]);
      if (r.rowCount === 1) return { before: cur.coins, after }
    }
    throw new Error('coins busy')
  }
  async setCoins(ref, coins) {
    if (ref.uid) await this.q('UPDATE mj_users SET coins=$2 WHERE id=$1', [ref.uid, coins]);
    else await this.q('UPDATE mj_guests SET coins=$2, updated=now() WHERE gid=$1', [ref.gid, coins])
  }
  // 每晚 12 點補足（樂觀鎖；同一個台北日期只做一次）
  async daily(ref, today) {
    for (let i = 0; i < 5; i++) {
      const cur = await this.getCoins(ref); if (!cur) return null;
      const x = COINS.dailyTopUp(cur.coins, cur.day, today); if (cur.day === today) return { coins: cur.coins, before: cur.coins, topped: false };
      const r = ref.uid ? await this.q('UPDATE mj_users SET coins=$2, refill_day=$3 WHERE id=$1 AND coins=$4 AND refill_day=$5', [ref.uid, x.coins, today, cur.coins, cur.day])
        : await this.q('UPDATE mj_guests SET coins=$2, refill_day=$3, updated=now() WHERE gid=$1 AND coins=$4 AND refill_day=$5', [ref.gid, x.coins, today, cur.coins, cur.day]);
      if (r.rowCount === 1) return { coins: x.coins, before: cur.coins, topped: x.topped }
    }
    throw new Error('daily busy')
  }
  async dailyAll(today) {
    const F = COINS.DAILY_FLOOR; let topped = 0, total = 0;
    for (const t of ['mj_users', 'mj_guests']) {
      const a = await this.q(`UPDATE ${t} SET coins=$2, refill_day=$1 WHERE refill_day<>$1 AND coins<$2`, [today, F]);
      const b = await this.q(`UPDATE ${t} SET refill_day=$1 WHERE refill_day<>$1`, [today]);
      topped += a.rowCount || 0; total += (a.rowCount || 0) + (b.rowCount || 0)
    }
    return { topped, total }
  }
  // ---- 第三方登入身分 ----
  async identGet(provider, pid) { const r = (await this.q('SELECT uid, email FROM mj_idents WHERE provider=$1 AND pid=$2', [provider, pid])).rows[0]; return r ? { uid: r.uid, email: r.email } : null }
  async identAdd(provider, pid, uid, email) { await this.q('INSERT INTO mj_idents (provider,pid,uid,email) VALUES ($1,$2,$3,$4) ON CONFLICT (provider,pid) DO NOTHING', [provider, pid, uid, email || null]) }
  async identByEmail(email) { const r = (await this.q('SELECT uid, email FROM mj_idents WHERE email=$1 LIMIT 1', [email])).rows[0]; return r ? { uid: r.uid, email: r.email } : null }
  flush() { }
}

class Accounts {
  constructor(opt = {}) { const url = opt.url ?? process.env.DATABASE_URL; this.db = url ? new PgStore(url, opt.Pool) : new FileStore(opt.dir || process.env.DATA_DIR || path.join(__dirname, 'data')); this.kind = this.db.kind }
  async init() { await this.db.init(); return this }
  async register(name, pw, av = 0) {
    const display = cleanName(name), key = display.toLowerCase();
    if (display.length < 2) throw new Error('帳號名稱至少 2 個字（不可有空白或特殊符號）');
    if (typeof pw !== 'string' || pw.length < 6 || pw.length > 64) throw new Error('密碼需 6–64 個字元');
    if (await this.db.getByName(key)) throw new Error('這個名稱已經有人註冊了');
    const salt = crypto.randomBytes(16).toString('hex'), hash = await hashPw(pw, salt);
    let u; try { u = await this.db.create({ key, display, salt, hash, av: Math.abs(av | 0) % 12 }) } catch (e) { if (/unique|duplicate/i.test(e.message)) throw new Error('這個名稱已經有人註冊了'); throw e }
    return { user: u, token: await this.newToken(u.id) }
  }
  async login(name, pw) {
    const key = cleanName(name).toLowerCase(), u = await this.db.getByName(key);
    const salt = u ? u.salt : '00', h = await hashPw(String(pw || ''), salt); // 不存在的帳號也算一次雜湊，避免用時間差猜帳號
    if (!u || !crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(u.hash, 'hex'))) throw new Error('帳號或密碼錯誤');
    return { user: u, token: await this.newToken(u.id) }
  }
  async newToken(uid) { const t = crypto.randomBytes(24).toString('hex'); await this.db.addToken(sha(t), uid); return t }
  async byToken(t) { if (typeof t !== 'string' || t.length < 20) return null; return this.db.byTokenHash(sha(t)) }
  async logout(t) { if (typeof t === 'string') await this.db.delToken(sha(t)) }
  async byId(id) { return this.db.byId(id) }
  async addResult(id, s) { return this.db.add(id, { ...STAT0(), ...s }) }
  async top(n = 50) { return (await this.db.top(n)).map(pub) }
  async setAv(id, av) { return this.db.setAv(id, Math.abs(av | 0) % 12) }
  // 每位註冊玩家（帳密／Google／Apple）都能改顯示名稱；只改顯示，不影響登入帳號與第三方綁定。回傳更新後的使用者
  async setDisplay(id, name) {
    if (typeof name !== 'string') throw new Error('名稱格式不正確');
    const d = cleanDisplay(name); if (!d) throw new Error('名稱不可空白');
    if (badName(d)) throw new Error('名稱含有不適當的字詞，請換一個');
    if (!(await this.db.byId(id))) throw new Error('找不到帳號');
    await this.db.setDisplay(id, d); return this.db.byId(id)
  }
  // ---- 遊戲幣（虛擬點數）----
  ref(x) { return x && x.uid ? { uid: x.uid } : x && validGid(x.gid) ? { gid: x.gid } : null }
  async coins(x) { const r = this.ref(x); if (!r) return null; const w = await this.db.getCoins(r); return w ? w.coins : null }
  // 把本局已算好的幣加減寫入錢包（損失已在 coins.settleTable 封頂）。回傳 {before, after}
  async applyCoins(x, delta) {
    const r = this.ref(x); if (!r || !delta) return null;
    return this.db.addCoins(r, delta)
  }
  // 每晚 12 點（台北）自動補足到 1000：第一次讀取錢包時依「上次補足的台北日期」懶補，醒著時另有定時工作（dailyAll）
  async daily(x, now = Date.now()) { const r = this.ref(x); if (!r) return null; return this.db.daily(r, COINS.taipeiDay(now)) }
  async wallet(x, now = Date.now()) { const d = await this.daily(x, now); return d ? d.coins : null }
  async dailyAll(now = Date.now()) { return this.db.dailyAll(COINS.taipeiDay(now)) }
  // ---- Google／Apple 登入：同一個 provider id（或同一個已驗證 email）回到同一個帳號；新人同樣 5000 幣 ----
  async oauthLogin({ provider, pid, email, emailVerified, name, av = 0 }) {
    if (!/^(google|apple)$/.test(provider) || typeof pid !== 'string' || !pid) throw new Error('登入資料不完整');
    const mail = emailVerified && typeof email === 'string' && email.includes('@') ? email.toLowerCase() : null;
    let u = null, isNew = false; const id = await this.db.identGet(provider, pid);
    if (id) u = await this.db.byId(id.uid);
    if (!u && mail) { const e = await this.db.identByEmail(mail); if (e) { u = await this.db.byId(e.uid); if (u) await this.db.identAdd(provider, pid, u.id, mail) } }
    if (!u) {
      // 預設名稱：Google／Apple 提供的姓名（清理後，不夠格或不雅就用「玩家xxxx」）。不拿 email 前綴當名字，避免把信箱暴露在排行榜上
      let base = cleanDisplay(name); if (!base || badName(base)) base = DEFAULT_NAME();
      let display = base; for (let i = 0; i < 30; i++) { if (!(await this.db.getByName(display.toLowerCase()))) break; display = Array.from(base).slice(0, 8).join('') + String(1000 + crypto.randomInt(9000)) }
      const salt = crypto.randomBytes(16).toString('hex'), hash = (await hashPw(crypto.randomBytes(32).toString('hex'), salt)); // 隨機密碼：這種帳號只能用 Google／Apple 登入
      u = await this.db.create({ key: display.toLowerCase(), display, salt, hash, av: Math.abs(av | 0) % 12 }); isNew = true;
      await this.db.identAdd(provider, pid, u.id, mail)
    }
    return { user: u, token: await this.newToken(u.id), isNew }
  }
  flush() { this.db.flush() }
}
module.exports = { Accounts, pub, cleanName, cleanDisplay, badName, validGid };
