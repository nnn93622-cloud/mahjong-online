'use strict';
// Google／Apple 登入：伺服器端驗證 ID token（JWT, RS256）。只用官方公開金鑰（JWKS），不需要任何私鑰或 client secret。
// 驗證項目：簽章、alg=RS256、iss、aud（＝我們的 client id）、exp／iat、nonce（伺服器發的一次性值，防重放）。
const crypto = require('crypto');
const PROVIDERS = {
  google: { jwks: 'https://www.googleapis.com/oauth2/v3/certs', iss: ['https://accounts.google.com', 'accounts.google.com'] },
  apple: { jwks: 'https://appleid.apple.com/auth/keys', iss: ['https://appleid.apple.com'] },
};
const b64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const sha256hex = s => crypto.createHash('sha256').update(s).digest('hex');
const truthy = v => v === true || v === 'true';

// 從環境變數讀設定：沒設就視為「尚未開通」（前端會顯示停用的按鈕，其他功能照常）
function configFromEnv(env = process.env) {
  const g = (env.GOOGLE_CLIENT_ID || '').trim(), a = (env.APPLE_CLIENT_ID || '').trim();
  return { google: g ? { clientId: g } : null, apple: a ? { clientId: a, redirectURI: (env.APPLE_REDIRECT_URI || '').trim() || null } : null };
}
function publicConfig(cfg) { return { google: cfg.google ? { clientId: cfg.google.clientId } : null, apple: cfg.apple ? { clientId: cfg.apple.clientId, redirectURI: cfg.apple.redirectURI } : null } }

class Verifier {
  // opts.fetchJson(url) → JWKS 物件（測試時可注入）；opts.ttl 快取毫秒
  constructor(cfg, opts = {}) {
    this.cfg = cfg; this.ttl = opts.ttl || 3600e3; this.cache = {};
    this.fetchJson = opts.fetchJson || (async url => { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('jwks ' + r.status); return r.json() });
  }
  async keys(provider, force, now) {
    const c = this.cache[provider];
    if (c && !force && now - c.at < this.ttl) return c.keys;
    if (c && force && now - c.at < 60e3) return c.keys; // 強制更新最快一分鐘一次，避免被亂打
    const j = await this.fetchJson(PROVIDERS[provider].jwks);
    this.cache[provider] = { at: now, keys: (j && j.keys) || [] }; return this.cache[provider].keys;
  }
  // 回傳 {provider, pid, email, emailVerified, name}；任何問題都丟出 Error（訊息為給玩家看的中文）
  async verify(provider, token, expectNonce, now = Date.now()) {
    const P = PROVIDERS[provider], conf = this.cfg[provider];
    if (!P || !conf) throw new Error('這個登入方式尚未開通');
    if (typeof token !== 'string' || token.length > 6000) throw new Error('登入資料無效');
    const parts = token.split('.'); if (parts.length !== 3) throw new Error('登入資料無效');
    let head, claims; try { head = JSON.parse(b64u(parts[0]).toString()); claims = JSON.parse(b64u(parts[1]).toString()) } catch (e) { throw new Error('登入資料無效') }
    if (!head || head.alg !== 'RS256' || !head.kid) throw new Error('登入資料無效');
    let jwk = (await this.keys(provider, false, now)).find(k => k.kid === head.kid);
    if (!jwk) jwk = (await this.keys(provider, true, now)).find(k => k.kid === head.kid); // 金鑰輪替：重抓一次
    if (!jwk) throw new Error('登入驗證失敗（找不到金鑰）');
    let okSig = false;
    try { okSig = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), b64u(parts[2])) } catch (e) { }
    if (!okSig) throw new Error('登入驗證失敗（簽章不符）');
    const t = Math.floor(now / 1000);
    if (!P.iss.includes(claims.iss)) throw new Error('登入驗證失敗（發行者不符）');
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(conf.clientId)) throw new Error('登入驗證失敗（用戶端 ID 不符）');
    if (typeof claims.exp !== 'number' || claims.exp < t - 30) throw new Error('登入已過期，請重試');
    if (typeof claims.iat === 'number' && claims.iat > t + 300) throw new Error('登入驗證失敗（時間不符）');
    if (expectNonce) { // Google 回原值；Apple 網頁版有的版本回原值、有的回 SHA-256，兩者都接受
      const n = claims.nonce; if (!n || (n !== expectNonce && n !== sha256hex(expectNonce))) throw new Error('登入驗證失敗（nonce 不符）');
    }
    if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('登入資料無效');
    return { provider, pid: claims.sub, email: typeof claims.email === 'string' ? claims.email : null, emailVerified: truthy(claims.email_verified), name: typeof claims.name === 'string' ? claims.name : '' };
  }
}
module.exports = { Verifier, configFromEnv, publicConfig, PROVIDERS };
