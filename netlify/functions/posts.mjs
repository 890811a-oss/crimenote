// 글 목록·불러오기·저장·삭제 (깃허브 저장소의 src/content/posts 폴더)
import YAML from 'yaml';
import { requireAuth, gh, json, b64e, b64d, encodePath, BRANCH } from '../lib/admin.mjs';

const DIR = 'src/content/posts';
export const SLUG_RE = /^[a-z0-9가-힣][a-z0-9가-힣-]{0,99}$/;
const CATS = ['documentary', 'film-drama', 'book', 'case-note', 'psychology'];
const LEVELS = ['낮음', '보통', '높음'];

export function splitFile(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: text };
  return { data: YAML.parse(m[1]) || {}, body: m[2] };
}

// 사이트 빌드가 깨지지 않도록, 저장 전에 필수 항목과 형식을 확인합니다.
export function validate(text) {
  let data;
  try {
    data = splitFile(text).data;
  } catch {
    return ['글 정보 형식'];
  }
  const errs = [];
  if (!data.title || typeof data.title !== 'string') errs.push('제목');
  if (!data.description || typeof data.description !== 'string') errs.push('요약');
  if (!CATS.includes(data.category)) errs.push('카테고리');
  if (!data.pubDate || Number.isNaN(new Date(data.pubDate).valueOf())) errs.push('발행일');
  if (data.updatedDate != null && Number.isNaN(new Date(data.updatedDate).valueOf())) errs.push('수정일');
  if (data.rating != null && !(typeof data.rating === 'number' && data.rating >= 0 && data.rating <= 5)) errs.push('별점');
  if (data.level != null && !LEVELS.includes(data.level)) errs.push('묘사 수위');
  if (data.tags != null && !(Array.isArray(data.tags) && data.tags.every((t) => typeof t === 'string'))) errs.push('태그');
  if (data.sources != null && !(Array.isArray(data.sources) && data.sources.every((s) => s && typeof s.title === 'string'))) errs.push('참고 자료');
  return errs;
}

async function readFile(path, T) {
  const r = await gh(`/contents/${encodePath(path)}?ref=${BRANCH}`, {}, T);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`github ${r.status}`);
  const j = await r.json();
  return { sha: j.sha, text: b64d(j.content || '') };
}

export default async (req, context) => {
  const { cfg, deny } = await requireAuth(req);
  if (deny) return deny;
  const T = cfg.token;
  const raw = context?.params?.slug;
  const slug = raw ? decodeURIComponent(raw) : null;

  try {
    if (!slug) {
      if (req.method !== 'GET') return json({ error: 'method' }, 405);
      const r = await gh(`/contents/${DIR}?ref=${BRANCH}`, {}, T);
      if (r.status === 404) return json({ posts: [] });
      if (!r.ok) return json({ error: 'github', status: r.status }, 502);
      const files = (await r.json()).filter((f) => f.type === 'file' && f.name.endsWith('.md'));
      const posts = [];
      for (let i = 0; i < files.length; i += 8) {
        const part = await Promise.all(
          files.slice(i, i + 8).map(async (f) => {
            const file = await readFile(f.path, T);
            const { data, body } = splitFile(file.text);
            return { slug: f.name.replace(/\.md$/, ''), sha: file.sha, data, body };
          }),
        );
        posts.push(...part);
      }
      return json({ posts });
    }

    if (!SLUG_RE.test(slug)) return json({ error: 'bad_slug' }, 400);
    const path = `${DIR}/${slug}.md`;

    if (req.method === 'GET') {
      const file = await readFile(path, T);
      if (!file) return json({ error: 'not_found' }, 404);
      return json({ slug, ...file });
    }

    if (req.method === 'PUT') {
      const { text, sha } = await req.json();
      if (typeof text !== 'string' || text.length > 400000) return json({ error: 'bad_request' }, 400);
      const errs = validate(text);
      if (errs.length) return json({ error: 'invalid', fields: errs }, 422);
      const r = await gh(`/contents/${encodePath(path)}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: sha ? `글 수정: ${slug}` : `글 추가: ${slug}`,
          content: b64e(text),
          branch: BRANCH,
          ...(sha ? { sha } : {}),
        }),
      }, T);
      const j = await r.json().catch(() => ({}));
      if (!sha && r.status === 422) return json({ error: 'exists' }, 409);
      if (r.status === 409 || (sha && r.status === 422)) return json({ error: 'conflict' }, 409);
      if (!r.ok) return json({ error: 'github', status: r.status, detail: j.message }, 502);
      return json({ ok: true, sha: j.content?.sha });
    }

    if (req.method === 'DELETE') {
      const { sha } = await req.json();
      if (!sha) return json({ error: 'bad_request' }, 400);
      const r = await gh(`/contents/${encodePath(path)}`, {
        method: 'DELETE',
        body: JSON.stringify({ message: `글 삭제: ${slug}`, sha, branch: BRANCH }),
      }, T);
      if (!r.ok) return json({ error: 'github', status: r.status }, 502);
      return json({ ok: true });
    }

    return json({ error: 'method' }, 405);
  } catch (e) {
    return json({ error: 'server', detail: String(e?.message || e) }, 500);
  }
};

export const config = { path: ['/api/posts', '/api/posts/:slug'] };
