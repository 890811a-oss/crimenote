// 관리자 로그인: POST 로그인 / GET 상태 확인 / DELETE 로그아웃
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { cfg, configured, sign, verify, getCookie, COOKIE, json } from '../lib/admin.mjs';

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

const sameText = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

// 실패 기록은 Netlify Blobs에 저장합니다. 사용할 수 없으면 함수 메모리에 임시 보관합니다.
const memory = new Map();
const memStore = {
  get: async (k) => memory.get(k) ?? null,
  setJSON: async (k, v) => void memory.set(k, v),
  delete: async (k) => void memory.delete(k),
};
async function failStore() {
  try {
    const s = getStore('admin-login');
    await s.get('__probe__');
    return s;
  } catch {
    return memStore;
  }
}

export default async (req, context) => {
  if (req.method === 'GET') {
    if (!configured()) return json({ configured: false, loggedIn: false });
    const s = verify(getCookie(req, COOKIE));
    return json({ configured: true, loggedIn: Boolean(s), id: s?.id ?? null });
  }
  if (req.method === 'DELETE') return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (req.headers.get('x-cn-admin') !== '1') return json({ error: 'bad_request' }, 400);
  if (!configured()) return json({ error: 'not_configured' }, 503);

  const ip = context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown';
  const key = 'ip-' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32);
  const store = await failStore();
  let rec = null;
  if (store) {
    try {
      rec = await store.get(key, { type: 'json' });
    } catch {}
  }
  if (rec?.lockedUntil > Date.now()) {
    return json({ error: 'locked', minutes: Math.ceil((rec.lockedUntil - Date.now()) / 60000) }, 429);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const c = cfg();
  const idOk = sameText(body?.id ?? '', c.id);
  const pwOk = sameText(body?.password ?? '', c.pw);

  if (!(idOk && pwOk)) {
    const fails = (rec?.fails || 0) + 1;
    const next = fails >= MAX_FAILS ? { fails: 0, lockedUntil: Date.now() + LOCK_MS } : { fails, lockedUntil: 0 };
    if (store) {
      try {
        await store.setJSON(key, next);
      } catch {}
    }
    await new Promise((r) => setTimeout(r, 700));
    if (fails >= MAX_FAILS) return json({ error: 'locked', minutes: 15 }, 429);
    return json({ error: 'invalid', remaining: MAX_FAILS - fails }, 401);
  }

  if (store) {
    try {
      await store.delete(key);
    } catch {}
  }
  const days = body.remember ? 30 : 1;
  const token = sign({ id: c.id, exp: Date.now() + days * 86400000 });
  return json({ ok: true, id: c.id }, 200, { 'set-cookie': cookie(encodeURIComponent(token), days * 86400) });
};

export const config = { path: '/api/auth' };
