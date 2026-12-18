// 관리자 기능 공통 도구
// 관리자 계정·깃허브 토큰은 Netlify Blobs(사이트 전용 저장소)에 보관합니다.
// (Netlify 환경 변수 ADMIN_ID / ADMIN_PASSWORD / GITHUB_TOKEN 이 모두 있으면 그것을 우선 사용)
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

export const OWNER = '890811a-oss';
export const REPO = 'crimenote';
export const BRANCH = 'main';
export const COOKIE = 'cn_admin';

const env = (k) => (globalThis.Netlify?.env?.get?.(k) ?? process.env[k] ?? '').trim();

// ---------- 저장소 (Blobs, 안 되면 메모리) ----------
const memory = new Map();
const memStore = {
  async get(k) {
    return memory.has(k) ? structuredClone(memory.get(k)) : null;
  },
  async setJSON(k, v, opts = {}) {
    if (opts.onlyIfNew && memory.has(k)) return { modified: false };
    memory.set(k, structuredClone(v));
    return { modified: true };
  },
  async delete(k) {
    memory.delete(k);
  },
};
let cachedStore = null;
export async function store() {
  if (cachedStore) return cachedStore;
  try {
    const s = getStore({ name: 'crimenote-admin', consistency: 'strong' });
    await s.get('__probe__');
    cachedStore = s;
  } catch {
    cachedStore = memStore;
  }
  return cachedStore;
}

// ---------- 비밀번호 해시 ----------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function checkHash(pw, stored) {
  try {
    const [, s, h] = String(stored).split('$');
    const want = Buffer.from(h, 'base64');
    const got = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(want, got);
  } catch {
    return false;
  }
}
export const sameText = (a, b) =>
  crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());

// ---------- 설정 불러오기 ----------
// 반환: null(아직 관리자 없음) 또는 { source, id, token, secret, checkPassword }
export async function loadConfig() {
  const e = { id: env('ADMIN_ID'), pw: env('ADMIN_PASSWORD'), token: env('GITHUB_TOKEN') };
  if (e.id && e.pw && e.token) {
    return {
      source: 'env',
      id: e.id,
      token: e.token,
      secret: crypto.createHash('sha256').update(`crimenote|${e.id}|${e.pw}|${e.token}`).digest(),
      checkPassword: (p) => sameText(p, e.pw),
    };
  }
  const st = await store();
  let c = null;
  try {
    c = await st.get('config', { type: 'json' });
  } catch {}
  if (!c?.id) return null;
  return {
    source: 'blob',
    id: c.id,
    token: c.token,
    secret: Buffer.from(c.secret, 'base64'),
    checkPassword: (p) => checkHash(p, c.pwHash),
    raw: c,
  };
}

// ---------- 로그인 쿠키 ----------
export function sign(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}
export function verify(token, secret) {
  if (!token || !secret) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const a = Buffer.from(crypto.createHmac('sha256', secret).update(body).digest('base64url'));
  const b = Buffer.from(mac);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}
export function getCookie(req, name) {
  const raw = req.headers.get('cookie') || '';
  const hit = raw.split(/;\s*/).find((x) => x.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}
export const sessionCookie = (cfg, days) =>
  `${COOKIE}=${encodeURIComponent(sign({ id: cfg.id, exp: Date.now() + days * 86400000 }, cfg.secret))}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${days * 86400}`;
export const clearCookie = () => `${COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

// 로그인 확인 + 다른 사이트에서 몰래 보내는 요청(CSRF) 차단
export async function requireAuth(req) {
  const cfg = await loadConfig();
  if (!cfg) return { deny: json({ error: 'not_configured' }, 503) };
  if (req.method !== 'GET' && req.headers.get('x-cn-admin') !== '1') return { deny: json({ error: 'bad_request' }, 400) };
  if (!verify(getCookie(req, COOKIE), cfg.secret)) return { deny: json({ error: 'unauthorized' }, 401) };
  return { cfg };
}

// ---------- 깃허브 ----------
export const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
const ghHeaders = (token, extra = {}) => ({
  authorization: `Bearer ${token}`,
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
  'user-agent': 'crimenote-admin',
  ...extra,
});
export function gh(path, init = {}, token) {
  return fetch(`https://api.github.com/repos/${OWNER}/${REPO}${path}`, {
    ...init,
    headers: ghHeaders(token, { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) }),
  });
}

// 토큰이 crimenote 저장소에 실제로 쓸 수 있는지 확인합니다.
// 커밋을 만들지 않는 'blob 생성'으로 확인하므로 사이트에는 아무 변화가 없습니다.
export async function tokenCanWrite(token) {
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) return { ok: false, reason: 'format' };
  const r = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/git/blobs`, {
    method: 'POST',
    headers: ghHeaders(token, { 'content-type': 'application/json' }),
    body: JSON.stringify({ content: 'crimenote-admin-check', encoding: 'utf-8' }),
  });
  if (r.status === 201) return { ok: true };
  return { ok: false, reason: r.status === 401 ? 'invalid' : 'no_write', status: r.status };
}

export const b64e = (s) => Buffer.from(s, 'utf8').toString('base64');
export const b64d = (s) => Buffer.from(s, 'base64').toString('utf8');
