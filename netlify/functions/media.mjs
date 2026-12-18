// 이미지 업로드: public/images/uploads/연/월/ 에 저장
import { requireAuth, gh, json, encodePath, BRANCH } from '../lib/admin.mjs';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_BYTES = 3 * 1024 * 1024;

export default async (req) => {
  const { cfg, deny } = await requireAuth(req);
  if (deny) return deny;
  const T = cfg.token;
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  try {
    const { name = 'image', type, data } = await req.json();
    const ext = EXT[type];
    if (!ext || typeof data !== 'string') return json({ error: 'bad_type' }, 400);
    const bytes = Math.floor((data.length * 3) / 4);
    if (bytes > MAX_BYTES) return json({ error: 'too_large' }, 413);
    const base =
      String(name)
        .replace(/\.[^.]+$/, '')
        .toLowerCase()
        .replace(/[^a-z0-9가-힣]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'image';
    const now = new Date();
    const dir = `public/images/uploads/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
    const file = `${Date.now().toString(36)}-${base}.${ext}`;
    const path = `${dir}/${file}`;
    const r = await gh(`/contents/${encodePath(path)}`, {
      method: 'PUT',
      body: JSON.stringify({ message: `이미지 업로드: ${file}`, content: data, branch: BRANCH }),
    }, T);
    if (!r.ok) return json({ error: 'github', status: r.status }, 502);
    return json({ ok: true, url: '/' + path.replace(/^public\//, '') });
  } catch (e) {
    return json({ error: 'server', detail: String(e?.message || e) }, 500);
  }
};

export const config = { path: '/api/media' };
