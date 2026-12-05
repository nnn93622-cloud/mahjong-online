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

function pub(u) { return { name: u.display, av: u.av, games: u.games, wins: u.wins, zimo: u.zimo, dealIns: u.dealIns, tai: u.tai, score: u.score, coins: u.coins ?? COINS.ACCT_START } }
const validGid = g => typeof g === 'string' && /^[a-f0-9]{16,40}$/.test(g);

class FileStore {
  constructor(dir) { this.kind = 'file'; this.f = path.join(dir, 'accounts.json'); this.dir = dir; this.d = { users: {}, tokens: {}, guests: {}, seq: 0 }; this.t = null }
  async init() {
    fs.mkdirSync(this.dir, { recursive: true }); try { this.d = JSON.parse(fs.readFileSync(this.f, 'utf8')) } catch (e) { }
    this.d.guests = this.d.guests || {};
    for (const u of Object.values(this.d.users)) if (u.coins == null) u.coins = COINS.ACCT_START; // 既有帳號升級：補 5000 幣
    const old = Date.now() - 90 * 86400000; for (const g in this.d.guests) if (this.d.guests[g].at < old) delete this.d.guests[g];
  }
  save() { if (this.t) return; this.t = setTimeout(() => { this.t = null; const tmp = this.f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.d)); fs.renameSync(tmp, this.f) }, 300) }
  flush() { if (this.t) { clearTimeout(this.t); this.t = null; fs.writeFileSync(this.f, JSON.stringify(this.d)) } }
  async getByName(key) { return Object.values(this.d.users).find(u => u.key === key) || null }
  async create(u) { u.id = ++this.d.seq; Object.assign(u, STAT0()); u.coins = COINS.ACCT_START; u.bonusAt = 0; this.d.users[u.id] = u; this.save(); return u }
  async addToken(h, uid) { this.d.tokens[h] = { uid, at: Date.now() }; this.save() }
  async delToken(h) { delete this.d.tokens[h]; this.save() }
  async byTokenHash(h) { const t = this.d.tokens[h]; return t ? this.d.users[t.uid] || null : null }
  async byId(id) { return this.d.users[id] || null }
  async add(id, s) { const u = this.d.users[id]; if (!u) return; for (const k in s) u[k] += s[k]; this.save() }
  async top(n) { return Object.values(this.d.users).filter(u => u.games > 0).sort((a, b) => b.score - a.score || b.wins - a.wins).slice(0, n) }
  async setAv(id, av) { const u = this.d.users[id]; if (u) { u.av = av; this.save() } }
  // ---- 遊戲幣：ref = {uid} 或 {gid}；回傳 {coins, bonusAt} ----
  rec(ref) { if (ref.uid) { const u = this.d.users[ref.uid]; return u ? { get c() { return u.coins }, set c(v) { u.coins = v }, get b() { return u.bonusAt || 0 }, set b(v) { u.bonusAt = v } } : null }
    let g = this.d.guests[ref.gid]; if (!g) g = this.d.guests[ref.gid] = { coins: COINS.GUEST_START, bonusAt: 0, at: Date.now() };
    g.at = Date.now(); return { get c() { return g.coins }, set c(v) { g.coins = v }, get b() { return g.bonusAt }, set b(v) { g.bonusAt = v } } }
  async getCoins(ref) { const r = this.rec(ref); return r ? { coins: r.c, bonusAt: r.b } : null }
  async addCoins(ref, delta) { const r = this.rec(ref); if (!r) return null; const before = r.c; r.c = Math.max(0, before + delta); this.save(); return { before, after: r.c } }
  async setCoins(ref, coins, bonusAt) { const r = this.rec(ref); if (!r) return; r.c = coins; if (bonusAt != null) r.b = bonusAt; this.save() }
}

class PgStore {
  constructor(url, PoolCls) { this.kind = 'postgres'; const Pool = PoolCls || require('pg').Pool; this.pool = new Pool({ connectionString: url, max: 4, ssl: /sslmode=|render\.com/.test(url) ? { rejectUnauthorized: false } : undefined }); this.pool.on && this.pool.on('error', e => console.error('pg pool', e.message)) }
  q(sql, a) { return this.pool.query(sql, a) }
  async init() {
    await this.q(`CREATE TABLE IF NOT EXISTS mj_users (id SERIAL PRIMARY KEY, key TEXT UNIQUE NOT NULL, display TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, av INT NOT NULL DEFAULT 0,
      games INT NOT NULL DEFAULT 0, wins INT NOT NULL DEFAULT 0, zimo INT NOT NULL DEFAULT 0, deal_ins INT NOT NULL DEFAULT 0, tai INT NOT NULL DEFAULT 0, score INT NOT NULL DEFAULT 0, created TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await this.migrate();
    await this.q(`CREATE TABLE IF NOT EXISTS mj_guests (gid TEXT PRIMARY KEY, coins INT NOT NULL DEFAULT 1000, bonus_at BIGINT NOT NULL DEFAULT 0, updated TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await this.q(`DELETE FROM mj_guests WHERE updated < now() - interval '90 days'`);
    await this.q(`CREATE TABLE IF NOT EXISTS mj_tokens (h TEXT PRIMARY KEY, uid INT NOT NULL REFERENCES mj_users(id) ON DELETE CASCADE, created TIMESTAMPTZ NOT NULL DEFAULT now())`);
  }
  async migrate() { // 舊版資料表升級：既有帳號自動補 5000 幣
    await this.q('ALTER TABLE mj_users ADD COLUMN IF NOT EXISTS coins INT NOT NULL DEFAULT 5000');
    await this.q('ALTER TABLE mj_users ADD COLUMN IF NOT EXISTS bonus_at BIGINT NOT NULL DEFAULT 0')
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
  // ---- 遊戲幣（樂觀鎖：UPDATE ... WHERE coins=舊值，失敗就重試）----
  async getCoins(ref) {
    if (ref.uid) { const r = (await this.q('SELECT coins, bonus_at FROM mj_users WHERE id=$1', [ref.uid])).rows[0]; return r ? { coins: r.coins, bonusAt: +r.bonus_at } : null }
    await this.q('INSERT INTO mj_guests (gid) VALUES ($1) ON CONFLICT (gid) DO NOTHING', [ref.gid]);
    const r = (await this.q('SELECT coins, bonus_at FROM mj_guests WHERE gid=$1', [ref.gid])).rows[0]; return { coins: r.coins, bonusAt: +r.bonus_at }
  }
  async addCoins(ref, delta) {
    for (let i = 0; i < 5; i++) {
      const cur = await this.getCoins(ref); if (!cur) return null; const after = Math.max(0, cur.coins + delta);
      const r = ref.uid ? await this.q('UPDATE mj_users SET coins=$2 WHERE id=$1 AND coins=$3', [ref.uid, after, cur.coins]) : await this.q('UPDATE mj_guests SET coins=$2, updated=now() WHERE gid=$1 AND coins=$3', [ref.gid, after, cur.coins]);
      if (r.rowCount === 1) return { before: cur.coins, after }
    }
    throw new Error('coins busy')
  }
  async setCoins(ref, coins, bonusAt) {
    if (ref.uid) await this.q('UPDATE mj_users SET coins=$2, bonus_at=COALESCE($3, bonus_at) WHERE id=$1', [ref.uid, coins, bonusAt ?? null]);
    else await this.q('UPDATE mj_guests SET coins=$2, bonus_at=COALESCE($3, bonus_at), updated=now() WHERE gid=$1', [ref.gid, coins, bonusAt ?? null])
  }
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
  // ---- 遊戲幣（虛擬點數）----
  ref(x) { return x && x.uid ? { uid: x.uid } : x && validGid(x.gid) ? { gid: x.gid } : null }
  async coins(x) { const r = this.ref(x); if (!r) return null; const w = await this.db.getCoins(r); return w ? w.coins : null }
  // 依既有計分 delta（點）× 場館每點幣值結算；輸家最多扣到 0。回傳 {raw, applied, bal, capped}
  async settleHand(x, delta, tier) {
    const r = this.ref(x); if (!r || !tier) return null; const w = await this.db.getCoins(r); if (!w) return null;
    const st = COINS.settle(w.coins, delta, tier); if (st.applied) await this.db.addCoins(r, st.applied); return st
  }
  // 餘額不足最低場時的免費補給：訪客補回 1000；會員每 24 小時一次 +1000
  async refill(x, now = Date.now()) {
    const r = this.ref(x); if (!r) return { ok: false, msg: '無法補給' }; const w = await this.db.getCoins(r); if (!w) return { ok: false, msg: '無法補給' };
    if (!COINS.canRefill(w.coins)) return { ok: false, coins: w.coins, msg: `餘額還夠玩，低於 ${COINS.REFILL_BELOW} 幣才能領補給` };
    if (r.gid) { await this.db.setCoins(r, COINS.GUEST_REFILL, now); return { ok: true, coins: COINS.GUEST_REFILL, msg: `已補給到 ${COINS.GUEST_REFILL} 幣` } }
    const left = w.bonusAt + COINS.ACCT_BONUS_MS - now;
    if (left > 0) return { ok: false, coins: w.coins, wait: left, msg: `今天的救濟金已領過，約 ${Math.ceil(left / 3600000)} 小時後可再領` };
    await this.db.setCoins(r, w.coins + COINS.ACCT_BONUS, now); return { ok: true, coins: w.coins + COINS.ACCT_BONUS, msg: `領取每日救濟金 +${COINS.ACCT_BONUS} 幣` }
  }
  flush() { this.db.flush() }
}
module.exports = { Accounts, pub, cleanName, validGid };
