// 관리자 계정
//  GET    /api/auth     상태 확인 (관리자 존재 여부, 로그인 여부)
//  POST   /api/auth     로그인
//  DELETE /api/auth     로그아웃
//  POST   /api/setup    최초 관리자 만들기 (관리자가 없을 때만, 깃허브 토큰 확인 필수)
//  POST   /api/account  비밀번호·토큰 변경 (로그인 + 현재 비밀번호 필요)
import crypto from 'node:crypto';
import {
  loadConfig, store, hashPassword, verify, getCookie, COOKIE, json,
  sessionCookie, clearCookie, tokenCanWrite, requireAuth,
} from '../lib/admin.mjs';

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const ID_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const pwProblem = (pw) =>
  typeof pw !== 'string' || pw.length < 10 ? '비밀번호는 10자 이상이어야 합니다.' : pw.length > 200 ? '비밀번호가 너무 깁니다.' : null;
const tokenMsg = {
  format: '깃허브 토큰 형식이 아닙니다. github_pat_ 로 시작하는 토큰을 붙여넣으세요.',
  invalid: '깃허브 토큰이 올바르지 않거나 만료되었습니다.',
  no_write: '이 토큰으로는 crimenote 저장소에 쓸 수 없습니다. 저장소 선택(crimenote)과 Contents: Read and write 권한을 확인하세요.',
};

async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}
const ipKey = (req, context) =>
  'fail-' + crypto.createHash('sha256').update(context?.ip || req.headers.get('x-nf-client-connection-ip') || 'unknown').digest('hex').slice(0, 32);

async function getFails(st, key) {
  try {
    return (await st.get(key, { type: 'json' })) || null;
  } catch {
    return null;
  }
}
async function recordFail(st, key, rec) {
  const fails = (rec?.fails || 0) + 1;
  const next = fails >= MAX_FAILS ? { fails: 0, lockedUntil: Date.now() + LOCK_MS } : { fails, lockedUntil: 0 };
  try {
    await st.setJSON(key, next);
  } catch {}
  await new Promise((r) => setTimeout(r, 700));
  return fails >= MAX_FAILS ? null : MAX_FAILS - fails;
}

export default async (req, context) => {
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  const st = await store();

  // ----- 상태 확인 / 로그아웃 -----
  if (path === '/api/auth' && req.method === 'GET') {
    const cfg = await loadConfig();
    if (!cfg) return json({ configured: false, loggedIn: false });
    const s = verify(getCookie(req, COOKIE), cfg.secret);
    return json({ configured: true, loggedIn: Boolean(s), id: s ? cfg.id : null, source: s ? cfg.source : undefined });
  }
  if (path === '/api/auth' && req.method === 'DELETE') return json({ ok: true }, 200, { 'set-cookie': clearCookie() });

  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (req.headers.get('x-cn-admin') !== '1') return json({ error: 'bad_request' }, 400);
  const body = await readBody(req);
  if (!body) return json({ error: 'bad_request' }, 400);

  // ----- 최초 관리자 만들기 -----
  if (path === '/api/setup') {
    if (await loadConfig()) return json({ error: 'already_configured' }, 409);
    const key = ipKey(req, context);
    const rec = await getFails(st, key);
    if (rec?.lockedUntil > Date.now()) return json({ error: 'locked', minutes: Math.ceil((rec.lockedUntil - Date.now()) / 60000) }, 429);
    const id = String(body.id || '').trim();
    const token = String(body.token || '').trim();
    if (!ID_RE.test(id)) return json({ error: 'invalid_id', message: '사용자명은 영문·숫자·_ . - 로 3~30자입니다.' }, 400);
    const pp = pwProblem(body.password);
    if (pp) return json({ error: 'weak_password', message: pp }, 400);
    const check = await tokenCanWrite(token);
    if (!check.ok) {
      const remaining = await recordFail(st, key, rec);
      return json({ error: 'bad_token', message: tokenMsg[check.reason] || '토큰 확인에 실패했습니다.', remaining }, remaining === null ? 429 : 400);
    }
    const config = {
      id,
      pwHash: hashPassword(body.password),
      token,
      secret: crypto.randomBytes(32).toString('base64'),
      createdAt: new Date().toISOString(),
    };
    const w = await st.setJSON('config', config, { onlyIfNew: true });
    if (w && w.modified === false) return json({ error: 'already_configured' }, 409);
    const cfg = await loadConfig();
    return json({ ok: true, id }, 200, { 'set-cookie': sessionCookie(cfg, 1) });
  }

  // ----- 로그인 -----
  if (path === '/api/auth') {
    const cfg = await loadConfig();
    if (!cfg) return json({ error: 'not_configured' }, 503);
    const key = ipKey(req, context);
    const rec = await getFails(st, key);
    if (rec?.lockedUntil > Date.now()) return json({ error: 'locked', minutes: Math.ceil((rec.lockedUntil - Date.now()) / 60000) }, 429);
    const idOk = String(body.id ?? '').trim() === cfg.id;
    const pwOk = cfg.checkPassword(String(body.password ?? ''));
    if (!(idOk && pwOk)) {
      const remaining = await recordFail(st, key, rec);
      if (remaining === null) return json({ error: 'locked', minutes: 15 }, 429);
      return json({ error: 'invalid', remaining }, 401);
    }
    try {
      await st.delete(key);
    } catch {}
    return json({ ok: true, id: cfg.id }, 200, { 'set-cookie': sessionCookie(cfg, body.remember ? 30 : 1) });
  }

  // ----- 비밀번호·토큰 변경 -----
  if (path === '/api/account') {
    const { cfg, deny } = await requireAuth(req);
    if (deny) return deny;
    if (cfg.source === 'env') return json({ error: 'env_managed', message: 'Netlify 환경 변수로 설정된 계정이라 이 화면에서 바꿀 수 없습니다.' }, 400);
    if (!cfg.checkPassword(String(body.currentPassword ?? ''))) return json({ error: 'wrong_password', message: '현재 비밀번호가 맞지 않습니다.' }, 400);
    const next = { ...cfg.raw };
    if (body.newPassword) {
      const pp = pwProblem(body.newPassword);
      if (pp) return json({ error: 'weak_password', message: pp }, 400);
      next.pwHash = hashPassword(body.newPassword);
      next.secret = crypto.randomBytes(32).toString('base64'); // 다른 기기의 로그인은 모두 해제
    }
    if (body.token) {
      const t = String(body.token).trim();
      const check = await tokenCanWrite(t);
      if (!check.ok) return json({ error: 'bad_token', message: tokenMsg[check.reason] || '토큰 확인에 실패했습니다.' }, 400);
      next.token = t;
    }
    if (!body.newPassword && !body.token) return json({ error: 'nothing' }, 400);
    next.updatedAt = new Date().toISOString();
    await st.setJSON('config', next);
    const fresh = await loadConfig();
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(fresh, 1) });
  }

  return json({ error: 'not_found' }, 404);
};

export const config = { path: ['/api/auth', '/api/setup', '/api/account'] };
