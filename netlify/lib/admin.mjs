// 관리자 기능 공통 도구
import crypto from 'node:crypto';

export const OWNER = '890811a-oss';
export const REPO = 'crimenote';
export const BRANCH = 'main';
export const COOKIE = 'cn_admin';

const env = (k) => (globalThis.Netlify?.env?.get?.(k) ?? process.env[k] ?? '').trim();

export const cfg = () => ({ id: env('ADMIN_ID'), pw: env('ADMIN_PASSWORD'), token: env('GITHUB_TOKEN') });
export const configured = () => {
  const c = cfg();
  return Boolean(c.id && c.pw && c.token);
};

// 비밀번호나 토큰이 바뀌면 기존 로그인이 모두 풀리도록, 둘을 섞어 서명 키를 만듭니다.
const secret = () => {
  const c = cfg();
  return crypto.createHash('sha256').update(`crimenote|${c.id}|${c.pw}|${c.token}`).digest();
};

export function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${mac}`;
}

export function verify(token) {
  if (!token || !configured()) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expect = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(expect);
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

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

// 로그인 확인 + 다른 사이트에서 몰래 요청하는 것(CSRF) 차단
export function requireAuth(req) {
  if (!configured()) return json({ error: 'not_configured' }, 503);
  if (req.method !== 'GET' && req.headers.get('x-cn-admin') !== '1') return json({ error: 'bad_request' }, 400);
  if (!verify(getCookie(req, COOKIE))) return json({ error: 'unauthorized' }, 401);
  return null;
}

export const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

export function gh(path, init = {}) {
  return fetch(`https://api.github.com/repos/${OWNER}/${REPO}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${cfg().token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'crimenote-admin',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
}

export const b64e = (s) => Buffer.from(s, 'utf8').toString('base64');
export const b64d = (s) => Buffer.from(s, 'base64').toString('utf8');
