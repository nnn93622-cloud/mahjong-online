'use strict';
// 帳號／戰績儲存：有 DATABASE_URL 用 Postgres（重啟、休眠、重新部署都不會遺失），否則用本機 JSON 檔（data/）
// 密碼用 scrypt（隨機鹽）雜湊；登入憑證只存 SHA-256 雜湊
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const hashPw = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, SCRYPT, (e, k) => e ? no(e) : ok(k.toString('hex'))));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const STAT0 = () => ({ games: 0, wins: 0, zimo: 0, dealIns: 0, tai: 0, score: 0 });
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>&"'`\\\s]/g, '').slice(0, 10);

function pub(u) { return { name: u.display, av: u.av, games: u.games, wins: u.wins, zimo: u.zimo, dealIns: u.dealIns, tai: u.tai, score: u.score } }

class FileStore {
  constructor(dir) { this.kind = 'file'; this.f = path.join(dir, 'accounts.json'); this.dir = dir; this.d = { users: {}, tokens: {}, seq: 0 }; this.t = null }
  async init() { fs.mkdirSync(this.dir, { recursive: true }); try { this.d = JSON.parse(fs.readFileSync(this.f, 'utf8')) } catch (e) { } }
  save() { if (this.t) return; this.t = setTimeout(() => { this.t = null; const tmp = this.f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.d)); fs.renameSync(tmp, this.f) }, 300) }
  flush() { if (this.t) { clearTimeout(this.t); this.t = null; fs.writeFileSync(this.f, JSON.stringify(this.d)) } }
  async getByName(key) { return Object.values(this.d.users).find(u => u.key === key) || null }
  async create(u) { u.id = ++this.d.seq; Object.assign(u, STAT0()); this.d.users[u.id] = u; this.save(); return u }
  async addToken(h, uid) { this.d.tokens[h] = { uid, at: Date.now() }; this.save() }
  async delToken(h) { delete this.d.tokens[h]; this.save() }
  async byTokenHash(h) { const t = this.d.tokens[h]; return t ? this.d.users[t.uid] || null : null }
  async byId(id) { return this.d.users[id] || null }
  async add(id, s) { const u = this.d.users[id]; if (!u) return; for (const k in s) u[k] += s[k]; this.save() }
  async top(n) { return Object.values(this.d.users).filter(u => u.games > 0).sort((a, b) => b.score - a.score || b.wins - a.wins).slice(0, n) }
  async setAv(id, av) { const u = this.d.users[id]; if (u) { u.av = av; this.save() } }
}

class PgStore {
  constructor(url, PoolCls) { this.kind = 'postgres'; const Pool = PoolCls || require('pg').Pool; this.pool = new Pool({ connectionString: url, max: 4, ssl: /sslmode=|render\.com/.test(url) ? { rejectUnauthorized: false } : undefined }); this.pool.on && this.pool.on('error', e => console.error('pg pool', e.message)) }
  q(sql, a) { return this.pool.query(sql, a) }
  async init() {
    await this.q(`CREATE TABLE IF NOT EXISTS mj_users (id SERIAL PRIMARY KEY, key TEXT UNIQUE NOT NULL, display TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, av INT NOT NULL DEFAULT 0,
      games INT NOT NULL DEFAULT 0, wins INT NOT NULL DEFAULT 0, zimo INT NOT NULL DEFAULT 0, deal_ins INT NOT NULL DEFAULT 0, tai INT NOT NULL DEFAULT 0, score INT NOT NULL DEFAULT 0, created TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await this.q(`CREATE TABLE IF NOT EXISTS mj_tokens (h TEXT PRIMARY KEY, uid INT NOT NULL REFERENCES mj_users(id) ON DELETE CASCADE, created TIMESTAMPTZ NOT NULL DEFAULT now())`);
  }
  row(r) { return r ? { id: r.id, key: r.key, display: r.display, salt: r.salt, hash: r.hash, av: r.av, games: r.games, wins: r.wins, zimo: r.zimo, dealIns: r.deal_ins, tai: r.tai, score: r.score } : null }
  async getByName(key) { return this.row((await this.q('SELECT * FROM mj_users WHERE key=$1', [key])).rows[0]) }
  async create(u) { const r = (await this.q('INSERT INTO mj_users (key,display,salt,hash,av) VALUES ($1,$2,$3,$4,$5) RETURNING *', [u.key, u.display, u.salt, u.hash, u.av])).rows[0]; return this.row(r) }
  async addToken(h, uid) { await this.q('INSERT INTO mj_tokens (h,uid) VALUES ($1,$2)', [h, uid]) }
  async delToken(h) { await this.q('DELETE FROM mj_tokens WHERE h=$1', [h]) }
  async byTokenHash(h) { return this.row((await this.q('SELECT u.* FROM mj_tokens t JOIN mj_users u ON u.id=t.uid WHERE t.h=$1', [h])).rows[0]) }
  async byId(id) { return this.row((await this.q('SELECT * FROM mj_users WHERE id=$1', [id])).rows[0]) }
  async add(id, s) { await this.q('UPDATE mj_users SET games=games+$2, wins=wins+$3, zimo=zimo+$4, deal_ins=deal_ins+$5, tai=tai+$6, score=score+$7 WHERE id=$1', [id, s.games, s.wins, s.zimo, s.dealIns, s.tai, s.score]) }
  async top(n) { return (await this.q('SELECT * FROM mj_users WHERE games>0 ORDER BY score DESC, wins DESC LIMIT $1', [n])).rows.map(r => this.row(r)) }
  async setAv(id, av) { await this.q('UPDATE mj_users SET av=$2 WHERE id=$1', [id, av]) }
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
  flush() { this.db.flush() }
}
module.exports = { Accounts, pub, cleanName };
