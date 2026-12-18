// 크라임노트 관리자 (워드프레스형)
import YAML from 'yaml';
import './admin.css';
import { createBlockEditor } from './editor';
import { seoChecks } from '../lib/seo';
import { CATEGORIES } from '../consts';

type Post = { slug: string; sha: string; data: Record<string, any>; body: string };

const app = document.getElementById('app')!;
const SITE = location.origin;
const catName = (s: string) => CATEGORIES.find((c) => c.slug === s)?.name ?? s;
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const toDateStr = (v: unknown) => {
  if (!v) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};
const scoreClass = (n: number) => (n >= 80 ? 'good' : n >= 50 ? 'mid' : 'bad');
const SLUG_RE = /^[a-z0-9가-힣][a-z0-9가-힣-]{0,99}$/;

// ---------- 서버 요청 ----------
class ApiError extends Error {
  constructor(public status: number, public data: any) {
    super(data?.error || String(status));
  }
}
async function api(path: string, method = 'GET', body?: unknown) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'x-cn-admin': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/auth')) {
    session.loggedIn = false;
    location.hash = '#/login';
    throw new ApiError(401, data);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

const session = { configured: true, loggedIn: false, id: '', source: '' };
let postsCache: Post[] | null = null;
async function loadPosts(force = false): Promise<Post[]> {
  if (!postsCache || force) postsCache = (await api('/api/posts')).posts as Post[];
  return postsCache;
}

function toast(html: string, err = false, ms = 6000) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.innerHTML = html;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

function errText(e: unknown): string {
  if (e instanceof ApiError) {
    const d = e.data || {};
    if (d.error === 'invalid') return `필수 항목을 확인하세요: ${(d.fields || []).join(', ')}`;
    if (d.error === 'exists') return '같은 고유 주소의 글이 이미 있습니다. 주소를 바꿔 주세요.';
    if (d.error === 'conflict') return '다른 곳에서 이 글이 먼저 수정되었습니다. 새로고침 후 다시 시도하세요.';
    if (d.error === 'too_large') return '이미지가 너무 큽니다(3MB 이하).';
    if (d.error === 'not_configured') return '관리자가 아직 만들어지지 않았습니다. 새로고침하세요.';
    if (d.error === 'github') return `깃허브 저장 중 오류가 났습니다(코드 ${d.status}). 토큰 권한을 확인하세요.`;
    return `오류가 발생했습니다 (${e.status})`;
  }
  return '네트워크 오류가 발생했습니다. 잠시 후 다시 시도하세요.';
}

// ---------- 라우터 ----------
let leaveGuard: (() => boolean) | null = null;
window.addEventListener('hashchange', () => route());
window.addEventListener('beforeunload', (e) => {
  if (leaveGuard && !leaveGuard()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

async function route() {
  const h = location.hash || '#/';
  if (!session.configured) return viewSetup();
  if (!session.loggedIn && h !== '#/login') {
    location.hash = '#/login';
    return;
  }
  if (h === '#/login') return viewLogin();
  if (h === '#/profile') return viewProfile();
  if (h === '#/' || h === '#') return viewDashboard();
  if (h.startsWith('#/posts')) return viewList(new URLSearchParams(h.split('?')[1] || ''));
  if (h === '#/new') return viewEditor(null);
  if (h.startsWith('#/edit/')) return viewEditor(decodeURIComponent(h.slice(7)));
  location.hash = '#/';
}

// ---------- 로그인 ----------
function viewLogin(msg = '') {
  leaveGuard = null;
  document.title = '로그인 ‹ 크라임노트';
  const setup = '';
  app.innerHTML = `
    <div class="login">
      <div class="login-logo"><span>CN</span></div>
      ${setup}
      <div class="login-msg ${msg ? '' : 'hidden'}" id="lmsg">${msg}</div>
      <form class="login-box" id="lform">
        <label for="lid">사용자명</label>
        <input type="text" id="lid" autocomplete="username" autocapitalize="off" required>
        <label for="lpw">비밀번호</label>
        <input type="password" id="lpw" autocomplete="current-password" required>
        <div class="login-row">
          <label><input type="checkbox" id="lrem"> 로그인 상태 유지</label>
          <button class="btn btn-primary btn-lg" type="submit" id="lbtn" ${session.configured ? '' : 'disabled'}>로그인</button>
        </div>
      </form>
      <div class="login-back"><a href="/">← 크라임노트(으)로 이동</a></div>
    </div>`;
  const form = document.getElementById('lform') as HTMLFormElement;
  (document.getElementById('lid') as HTMLInputElement).focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('lbtn') as HTMLButtonElement;
    const box = document.getElementById('lmsg')!;
    btn.disabled = true;
    try {
      const r = await api('/api/auth', 'POST', {
        id: (document.getElementById('lid') as HTMLInputElement).value.trim(),
        password: (document.getElementById('lpw') as HTMLInputElement).value,
        remember: (document.getElementById('lrem') as HTMLInputElement).checked,
      });
      session.loggedIn = true;
      session.id = r.id;
      const st = await api('/api/auth').catch(() => ({}));
      session.source = st.source || '';
      location.hash = '#/';
    } catch (err) {
      const d = err instanceof ApiError ? err.data : {};
      box.innerHTML =
        d.error === 'locked'
          ? `<b>오류:</b> 로그인 시도가 너무 많습니다. ${d.minutes}분 뒤에 다시 시도하세요.`
          : d.error === 'invalid'
            ? `<b>오류:</b> 사용자명 또는 비밀번호가 올바르지 않습니다. (남은 시도 ${d.remaining}회)`
            : `<b>오류:</b> ${esc(errText(err))}`;
      box.classList.remove('hidden');
      btn.disabled = false;
    }
  });
}

// ---------- 최초 관리자 만들기 (워드프레스 설치 화면과 같은 역할) ----------
function viewSetup() {
  leaveGuard = null;
  document.title = '관리자 만들기 ‹ 크라임노트';
  app.innerHTML = `
    <div class="login">
      <div class="login-logo"><span>CN</span></div>
      <div class="login-msg info" style="width:420px"><b>크라임노트 관리자 만들기</b><br>
        처음 한 번만 하는 설정입니다. 관리자를 만들면 이 화면은 다시 열리지 않습니다.</div>
      <div class="login-msg hidden" id="smsg" style="width:420px"></div>
      <form class="login-box" id="sform" style="width:420px">
        <label for="sid">사용자명</label>
        <input type="text" id="sid" autocomplete="username" autocapitalize="off" required placeholder="영문·숫자 3~30자">
        <label for="spw">비밀번호</label>
        <input type="password" id="spw" autocomplete="new-password" required placeholder="10자 이상">
        <label for="spw2">비밀번호 확인</label>
        <input type="password" id="spw2" autocomplete="new-password" required>
        <label for="stok">깃허브 토큰</label>
        <input type="password" id="stok" autocomplete="off" required placeholder="github_pat_...">
        <p style="font-size:12px;color:var(--wp-muted);line-height:1.6;margin:-8px 0 16px">
          글을 깃허브에 저장할 때 쓰는 열쇠입니다. 이 토큰이 crimenote 저장소에 쓸 수 있는지 확인한 뒤에만 관리자가 만들어집니다(다른 사람이 먼저 가입하는 것을 막기 위함).<br>
          토큰이 없으면 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">여기서 만들기</a> — 저장소: crimenote만, 권한: Contents → Read and write
        </p>
        <button class="btn btn-primary btn-lg" type="submit" id="sbtn" style="width:100%;justify-content:center">관리자 만들기</button>
      </form>
    </div>`;
  (document.getElementById('sid') as HTMLInputElement).focus();
  document.getElementById('sform')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
    const box = document.getElementById('smsg')!;
    const show = (m: string) => {
      box.innerHTML = `<b>오류:</b> ${esc(m)}`;
      box.classList.remove('hidden');
    };
    if (val('spw') !== val('spw2')) return show('비밀번호 확인이 일치하지 않습니다.');
    const btn = document.getElementById('sbtn') as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = '토큰 확인 중…';
    try {
      const r = await api('/api/setup', 'POST', { id: val('sid').trim(), password: val('spw'), token: val('stok').trim() });
      session.configured = true;
      session.loggedIn = true;
      session.id = r.id;
      session.source = 'blob';
      toast('관리자를 만들었습니다. 환영합니다!');
      location.hash = '#/';
      route();
    } catch (err) {
      const d = err instanceof ApiError ? err.data : {};
      if (d.error === 'already_configured') {
        session.configured = true;
        location.hash = '#/login';
        return route();
      }
      show(d.message || (d.error === 'locked' ? `시도가 너무 많습니다. ${d.minutes}분 뒤 다시 시도하세요.` : errText(err)));
      btn.disabled = false;
      btn.textContent = '관리자 만들기';
    }
  });
}

// ---------- 프로필 (비밀번호·토큰 변경) ----------
function viewProfile() {
  leaveGuard = null;
  document.title = '프로필 ‹ 크라임노트';
  const envNote = session.source === 'env'
    ? '<div class="notice warn">이 계정은 Netlify 환경 변수로 설정되어 있어 여기서 바꿀 수 없습니다. Netlify의 Environment variables에서 바꾸세요.</div>'
    : '';
  shell('profile', `
    <div class="page-title"><h1>프로필</h1></div>${envNote}
    <div class="dash" style="grid-template-columns:repeat(auto-fill,minmax(360px,1fr))">
      <form class="postbox" id="pwForm"><h2>비밀번호 변경</h2><div class="inside" style="display:grid;gap:10px">
        <div class="field"><label>현재 비밀번호</label><input type="password" id="pCur" autocomplete="current-password" required></div>
        <div class="field"><label>새 비밀번호 (10자 이상)</label><input type="password" id="pNew" autocomplete="new-password" required></div>
        <div class="field"><label>새 비밀번호 확인</label><input type="password" id="pNew2" autocomplete="new-password" required></div>
        <span class="help" style="font-size:12px;color:var(--wp-muted)">바꾸면 다른 기기에서의 로그인은 모두 해제됩니다.</span>
        <button class="btn btn-primary" style="justify-self:start">비밀번호 변경</button></div></form>
      <form class="postbox" id="tkForm"><h2>깃허브 토큰 교체</h2><div class="inside" style="display:grid;gap:10px">
        <div class="field"><label>현재 비밀번호</label><input type="password" id="tCur" autocomplete="current-password" required></div>
        <div class="field"><label>새 깃허브 토큰</label><input type="password" id="tNew" autocomplete="off" required placeholder="github_pat_..."></div>
        <span class="help" style="font-size:12px;color:var(--wp-muted)">토큰이 만료되면 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">새로 만들어</a> 여기서 바꾸세요.</span>
        <button class="btn btn-primary" style="justify-self:start">토큰 교체</button></div></form>
    </div>`);
  const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
  const submit = (formId: string, payload: () => Record<string, string> | string, ok: string) =>
    document.getElementById(formId)!.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p = payload();
      if (typeof p === 'string') return toast(esc(p), true);
      try {
        await api('/api/account', 'POST', p);
        toast(ok);
        (document.getElementById(formId) as HTMLFormElement).reset();
      } catch (err) {
        const d = err instanceof ApiError ? err.data : {};
        toast(esc(d.message || errText(err)), true);
      }
    });
  submit('pwForm', () => (v('pNew') !== v('pNew2') ? '새 비밀번호 확인이 일치하지 않습니다.' : { currentPassword: v('pCur'), newPassword: v('pNew') }), '비밀번호를 바꿨습니다.');
  submit('tkForm', () => ({ currentPassword: v('tCur'), token: v('tNew').trim() }), '깃허브 토큰을 교체했습니다.');
}

// ---------- 관리자 틀 ----------
function shell(active: string, inner: string) {
  const m = (key: string, href: string, ico: string, txt: string) =>
    `<a href="${href}" class="${active === key ? 'on' : ''}"><span class="ico">${ico}</span><span class="txt">${txt}</span></a>`;
  app.innerHTML = `
    <div class="adminbar">
      <div><a class="ab-logo" href="#/">CN</a><a href="/" target="_blank">🏠 크라임노트</a><a href="#/new">＋ 새로 추가</a></div>
      <div><a href="#/profile">안녕하세요, ${esc(session.id)}님</a><button id="logout">로그아웃</button></div>
    </div>
    <div class="shell">
      <nav class="sidemenu">
        ${m('dash', '#/', '⌂', '대시보드')}
        ${m('posts', '#/posts', '✎', '글')}
        <div class="sub ${active === 'posts' || active === 'new' ? '' : 'hidden'}">
          <a href="#/posts" class="${active === 'posts' ? 'on' : ''}">모든 글</a>
          <a href="#/new" class="${active === 'new' ? 'on' : ''}">새 글 추가</a>
        </div>
        ${m('profile', '#/profile', '☺', '프로필')}
        ${m('seo', '/seo-check/', '◎', 'SEO 점검표')}
        ${m('site', '/', '↗', '사이트 보기')}
      </nav>
      <main class="main">${inner}</main>
    </div>`;
  document.getElementById('logout')!.addEventListener('click', async () => {
    await api('/api/auth', 'DELETE').catch(() => {});
    session.loggedIn = false;
    postsCache = null;
    location.hash = '#/login';
  });
}

// ---------- 대시보드 ----------
async function viewDashboard() {
  leaveGuard = null;
  document.title = '대시보드 ‹ 크라임노트';
  shell('dash', `<div class="page-title"><h1>대시보드</h1></div><div class="loading">불러오는 중…</div>`);
  let posts: Post[];
  try {
    posts = await loadPosts(true);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return;
    document.querySelector('.main')!.innerHTML += `<div class="notice err">${esc(errText(e))}</div>`;
    return;
  }
  const pub = posts.filter((p) => !p.data.draft);
  const draft = posts.filter((p) => p.data.draft);
  const recent = [...posts].sort((a, b) => toDateStr(b.data.pubDate).localeCompare(toDateStr(a.data.pubDate))).slice(0, 6);
  const ex = posts.filter((p) => p.data.example).length;
  document.querySelector('.main')!.innerHTML = `
    <div class="page-title"><h1>대시보드</h1><a class="btn" href="#/new">새 글 쓰기</a></div>
    ${ex ? `<div class="notice warn">예시 글이 ${ex}개 있습니다. 애드센스 신청 전에 <a href="#/posts">모든 글</a>에서 삭제하세요.</div>` : ''}
    <div class="dash">
      <div class="postbox"><h2>한눈에 보기</h2><div class="inside">
        <div class="glance"><div><b>${pub.length}</b>발행된 글</div><div><b>${draft.length}</b>임시글</div></div>
        <div style="margin-top:10px;color:var(--wp-muted)">${CATEGORIES.map((c) => `${c.name} ${pub.filter((p) => p.data.category === c.slug).length}`).join(' · ')}</div>
      </div></div>
      <div class="postbox"><h2>최근 글</h2><div class="inside">
        <ul class="recent">${recent.map((p) => `<li><a href="#/edit/${encodeURIComponent(p.slug)}">${esc(p.data.title)}</a><span style="color:var(--wp-muted)">${p.data.draft ? '임시글' : toDateStr(p.data.pubDate)}</span></li>`).join('') || '<li>아직 글이 없습니다.</li>'}</ul>
      </div></div>
      <div class="postbox"><h2>알아두기</h2><div class="inside">
        • 글을 저장하면 <b>1~2분 뒤</b> 사이트에 반영됩니다.<br>
        • 이미지도 업로드 후 1~2분 뒤부터 사이트에 보입니다.<br>
        • 키워드·글 길이 점검은 편집 화면 오른쪽 <b>SEO</b> 칸 또는 <a href="/seo-check/" target="_blank">SEO 점검표</a>에서 확인하세요.
      </div></div>
    </div>`;
}

// ---------- 모든 글 ----------
async function viewList(q: URLSearchParams) {
  leaveGuard = null;
  document.title = '글 ‹ 크라임노트';
  shell('posts', `<div class="page-title"><h1>글</h1><a class="btn" href="#/new">새 글 추가</a></div><div class="loading">불러오는 중…</div>`);
  let posts: Post[];
  try {
    posts = await loadPosts(q.get('refresh') === '1' || !postsCache);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return;
    document.querySelector('.main')!.innerHTML += `<div class="notice err">${esc(errText(e))}</div>`;
    return;
  }
  const status = q.get('status') || 'all';
  const cat = q.get('cat') || '';
  const s = (q.get('s') || '').trim();
  const link = (k: string, v: string) => {
    const n = new URLSearchParams(q);
    if (v) n.set(k, v);
    else n.delete(k);
    n.delete('refresh');
    return '#/posts?' + n.toString();
  };
  let rows = [...posts].sort((a, b) => toDateStr(b.data.pubDate).localeCompare(toDateStr(a.data.pubDate)));
  const pubN = rows.filter((p) => !p.data.draft).length;
  if (status === 'publish') rows = rows.filter((p) => !p.data.draft);
  if (status === 'draft') rows = rows.filter((p) => p.data.draft);
  if (cat) rows = rows.filter((p) => p.data.category === cat);
  if (s) rows = rows.filter((p) => `${p.data.title} ${p.data.workTitle ?? ''} ${(p.data.tags || []).join(' ')}`.toLowerCase().includes(s.toLowerCase()));

  document.querySelector('.main')!.innerHTML = `
    <div class="page-title"><h1>글</h1><a class="btn" href="#/new">새 글 추가</a></div>
    <div class="subsubsub">
      <a href="${link('status', '')}" class="${status === 'all' ? 'on' : ''}">전체 (${posts.length})</a> |
      <a href="${link('status', 'publish')}" class="${status === 'publish' ? 'on' : ''}">발행됨 (${pubN})</a> |
      <a href="${link('status', 'draft')}" class="${status === 'draft' ? 'on' : ''}">임시글 (${posts.length - pubN})</a>
    </div>
    <div class="tablenav">
      <div style="display:flex;gap:6px">
        <select id="fcat"><option value="">모든 카테고리</option>${CATEGORIES.map((c) => `<option value="${c.slug}" ${cat === c.slug ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
        <a class="btn" href="#/posts?refresh=1">새로고침</a>
      </div>
      <form id="fsearch" style="display:flex;gap:6px"><input id="fs" type="search" value="${esc(s)}" placeholder="글 검색"><button class="btn" type="submit">글 검색</button></form>
    </div>
    <table class="list">
      <thead><tr><th>제목</th><th class="c-cat">카테고리</th><th class="c-tags">태그</th><th>SEO</th><th>날짜</th></tr></thead>
      <tbody>${
        rows
          .map((p) => {
            const sc = seoChecks({ title: p.data.title, description: p.data.description, category: p.data.category, body: p.body, sourcesCount: (p.data.sources || []).length, seo: p.data.seo }).score;
            const ed = `#/edit/${encodeURIComponent(p.slug)}`;
            return `<tr>
              <td><a class="row-title" href="${ed}">${esc(p.data.title)}</a>${p.data.draft ? ' <span class="state">— 임시글</span>' : ''}${p.data.example ? ' <span class="state">— 예시</span>' : ''}
                <div class="row-actions"><a href="${ed}">편집</a>|<button class="del" data-slug="${esc(p.slug)}">삭제</button>${p.data.draft ? '' : `|<a href="/review/${encodeURIComponent(p.slug)}/" target="_blank">보기</a>`}</div></td>
              <td class="c-cat">${esc(catName(p.data.category))}</td>
              <td class="c-tags">${esc((p.data.tags || []).join(', ')) || '—'}</td>
              <td><span class="score ${scoreClass(sc)}">${sc}</span></td>
              <td>${p.data.draft ? '마지막 수정' : '발행됨'}<br>${toDateStr(p.data.pubDate)}</td></tr>`;
          })
          .join('') || '<tr class="empty-row"><td colspan="5">글이 없습니다.</td></tr>'
      }</tbody>
    </table>`;
  document.getElementById('fcat')!.addEventListener('change', (e) => (location.hash = link('cat', (e.target as HTMLSelectElement).value)));
  document.getElementById('fsearch')!.addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = link('s', (document.getElementById('fs') as HTMLInputElement).value);
  });
  document.querySelectorAll<HTMLButtonElement>('.row-actions .del').forEach((b) =>
    b.addEventListener('click', async () => {
      const p = posts.find((x) => x.slug === b.dataset.slug)!;
      if (!confirm(`'${p.data.title}' 글을 삭제할까요?\n삭제하면 1~2분 뒤 사이트에서도 사라집니다.`)) return;
      try {
        await api(`/api/posts/${encodeURIComponent(p.slug)}`, 'DELETE', { sha: p.sha });
        postsCache = posts.filter((x) => x !== p);
        toast('글을 삭제했습니다.');
        viewList(q);
      } catch (e) {
        toast(esc(errText(e)), true);
      }
    }),
  );
}

// ---------- 이미지 처리 ----------
async function pickImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/jpeg,image/png,image/webp,image/gif';
    inp.onchange = () => resolve(inp.files?.[0] ?? null);
    inp.click();
  });
}
// 큰 사진은 가로 1600px로 줄이고 WebP로 변환해 용량을 줄입니다(GIF는 그대로).
async function shrink(file: File): Promise<{ type: string; data: string; preview: string }> {
  const readAsDataURL = (b: Blob) =>
    new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsDataURL(b);
    });
  if (file.type === 'image/gif') {
    const url = await readAsDataURL(file);
    return { type: file.type, data: url.split(',')[1], preview: url };
  }
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / img.width);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), 'image/webp', 0.85));
  const url = await readAsDataURL(blob);
  return { type: 'image/webp', data: url.split(',')[1], preview: url };
}
async function uploadImage(file: File) {
  const s = await shrink(file);
  if (s.data.length * 0.75 > 3 * 1024 * 1024) throw new ApiError(413, { error: 'too_large' });
  const r = await api('/api/media', 'POST', { name: file.name, type: s.type, data: s.data });
  return { url: r.url as string, preview: s.preview };
}

// ---------- 편집기 ----------
async function viewEditor(slug: string | null) {
  document.title = (slug ? '글 편집' : '새 글 추가') + ' ‹ 크라임노트';
  app.innerHTML = '<div class="loading">불러오는 중…</div>';
  let sha = '';
  let data: Record<string, any> = { pubDate: today() };
  let body = '';
  if (slug) {
    try {
      const r = await api(`/api/posts/${encodeURIComponent(slug)}`);
      sha = r.sha;
      const m = String(r.text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
      data = m ? YAML.parse(m[1]) || {} : {};
      body = m ? m[2] : r.text;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
      app.innerHTML = `<div class="notice err" style="margin:40px">${esc(errText(e))} <a href="#/posts">목록으로</a></div>`;
      return;
    }
  }
  const isNew = !slug;
  const previews = new Map<string, string>(); // 업로드 직후 미리보기용 (사이트 반영 전)
  let dirty = false;
  let saving = false;
  const seo = { ...(data.seo || {}) };
  let tags: string[] = Array.isArray(data.tags) ? [...data.tags] : [];
  let sources: { title: string; url?: string }[] = Array.isArray(data.sources) ? data.sources.map((s: any) => ({ ...s })) : [];
  let feat: string = seo.image || '';

  const v = (x: unknown) => esc(x ?? '');
  const ratingOpts = ['', ...Array.from({ length: 11 }, (_, i) => String(i / 2))]
    .map((r) => `<option value="${r}" ${String(data.rating ?? '') === r ? 'selected' : ''}>${r === '' ? '없음' : '★ ' + r}</option>`)
    .join('');

  app.innerHTML = `
  <div class="editor-shell">
    <div class="ed-top">
      <div class="left">
        <a class="ed-home" href="#/posts" title="모든 글로 돌아가기"><span>CN</span></a>
        <button class="icon-btn plus" id="tInsert" title="블록 삽입기">+</button>
        <button class="icon-btn" id="tUndo" title="실행 취소">↶</button>
        <button class="icon-btn" id="tRedo" title="다시 실행">↷</button>
      </div>
      <div class="right">
        <span class="ed-status" id="edStatus">${isNew ? '' : data.draft ? '임시글' : '발행됨'}</span>
        <button class="btn btn-link" id="bDraft">임시글로 저장</button>
        <a class="btn" id="bView" target="_blank" href="/review/${encodeURIComponent(slug || '')}/" ${isNew || data.draft ? 'style="display:none"' : ''}>글 보기</a>
        <button class="btn btn-primary" id="bPub">${isNew || data.draft ? '발행' : '업데이트'}</button>
        <button class="icon-btn on" id="tSide" title="설정">⚙</button>
      </div>
    </div>
    <div class="ed-body">
      <aside class="ed-inserter hidden" id="inserter">
        <h3>텍스트 · 미디어</h3>
        <div class="blockgrid" id="blockgrid"></div>
        <p style="color:#757575;font-size:12px;margin-top:16px;line-height:1.6">본문에서 <b>/</b> 를 입력하거나 빈 줄의 <b>+</b> 를 눌러도 블록을 넣을 수 있습니다.<br>글자를 드래그하면 굵게·링크 등 서식 도구가 나옵니다.</p>
      </aside>
      <div class="ed-canvas" id="canvas">
        <div class="ed-paper">
          <textarea class="ed-title" id="fTitle" rows="1" placeholder="제목 추가">${v(data.title)}</textarea>
          <div id="editor"></div>
        </div>
      </div>
      <aside class="ed-side" id="side">
        <div class="side-tabs"><span>글</span></div>

        <details class="panel" open><summary>요약</summary><div class="pbody">
          <div class="field"><span class="lbl">공개 상태</span>
            <div class="radios">
              <label class="check"><input type="radio" name="fStatus" value="publish" ${!data.draft ? 'checked' : ''}> 발행(공개)</label>
              <label class="check"><input type="radio" name="fStatus" value="draft" ${data.draft ? 'checked' : ''}> 임시글(비공개)</label>
            </div></div>
          <div class="field"><label for="fDate">발행일</label><input type="date" id="fDate" value="${v(toDateStr(data.pubDate) || today())}"></div>
          <div class="field"><label for="fUpd">수정일 (선택)</label><input type="date" id="fUpd" value="${v(toDateStr(data.updatedDate))}"><span class="help">내용을 크게 고쳤을 때만 입력하면 글에 "수정"으로 표시됩니다.</span></div>
          <div class="field"><label for="fSlug">고유 주소</label>
            <input type="text" id="fSlug" value="${v(slug || '')}" ${isNew ? '' : 'disabled'} placeholder="예) silent-witness-review">
            <span class="help" id="slugHelp">${isNew ? '영어 소문자·숫자·하이픈 권장 (한글도 가능). 발행 후에는 바꿀 수 없습니다.' : '발행된 글의 주소는 바꿀 수 없습니다.'}</span></div>
          <label class="check"><input type="checkbox" id="fFeat" ${data.featured ? 'checked' : ''}> 첫 화면 추천 글로 표시</label>
          ${isNew ? '' : '<button class="btn btn-danger" id="bDel" style="justify-self:start">휴지통으로 이동(삭제)</button>'}
        </div></details>

        <details class="panel" open><summary>카테고리</summary><div class="pbody"><div class="radios">
          ${CATEGORIES.map((c) => `<label class="check"><input type="radio" name="fCat" value="${c.slug}" ${data.category === c.slug ? 'checked' : ''}> ${c.name}</label>`).join('')}
        </div></div></details>

        <details class="panel" open><summary>태그</summary><div class="pbody">
          <div class="field"><input type="text" id="fTag" placeholder="태그 입력 후 Enter"><span class="help">쉼표나 Enter로 구분합니다.</span></div>
          <div class="chips" id="tagChips"></div>
        </div></details>

        <details class="panel" open><summary>대표 이미지</summary><div class="pbody">
          <div class="feat-box" id="featBox"></div>
          <button class="btn btn-link hidden" id="featDel" style="justify-self:start;color:var(--wp-red)">대표 이미지 삭제</button>
          <span class="help" style="font-size:12px;color:#757575">카드 썸네일·공유 이미지로 쓰입니다. 가로형 권장. 포스터·스틸컷은 저작권 때문에 쓰지 않습니다.</span>
        </div></details>

        <details class="panel" open><summary>요약 (발췌)</summary><div class="pbody">
          <div class="field"><textarea id="fDesc" placeholder="목록 카드와 검색 결과에 보이는 요약입니다 (필수)">${v(data.description)}</textarea><span class="count" id="descCount"></span></div>
        </div></details>

        <details class="panel" ${data.workTitle || data.rating != null ? 'open' : ''}><summary>작품 정보</summary><div class="pbody">
          <div class="field"><label for="fWork">작품명</label><input type="text" id="fWork" value="${v(data.workTitle)}"><span class="help">리뷰가 아니면 비워 두세요.</span></div>
          <div class="field"><label for="fYear">공개 연도</label><input type="text" id="fYear" value="${v(data.year)}" placeholder="2026"></div>
          <div class="field"><label for="fRate">별점</label><select id="fRate">${ratingOpts}</select></div>
          <div class="field"><label for="fPlat">볼 수 있는 곳</label><input type="text" id="fPlat" value="${v(data.platform)}" placeholder="넷플릭스, 서점 등"></div>
          <div class="field"><label for="fRun">분량</label><input type="text" id="fRun" value="${v(data.runtime)}" placeholder="4부작 · 각 50분 / 312쪽"></div>
          <div class="field"><label for="fLevel">묘사 수위</label><select id="fLevel">${['', '낮음', '보통', '높음'].map((l) => `<option value="${l}" ${(data.level ?? '') === l ? 'selected' : ''}>${l || '선택 안 함'}</option>`).join('')}</select></div>
          <div class="field"><label for="fOne">한 줄 평</label><input type="text" id="fOne" value="${v(data.oneLine)}"></div>
        </div></details>

        <details class="panel"><summary>참고 자료</summary><div class="pbody">
          <div id="srcList" style="display:grid;gap:6px"></div>
          <button class="btn" id="srcAdd" style="justify-self:start">+ 자료 추가</button>
          <span class="help" style="font-size:12px;color:#757575">판결문·공식 보도 등 사실 확인에 쓴 자료를 적으세요.</span>
        </div></details>

        <details class="panel" open><summary>SEO</summary><div class="pbody">
          <div class="seo-head"><div class="seo-ring" id="seoRing">0</div><div style="font-size:12px;color:#757575;line-height:1.5">글을 쓰는 동안 점수가 바뀝니다.<br>구글 공식 기준이 아닌 권장치입니다.</div></div>
          <div class="field"><label for="sKw">핵심 키워드</label><input type="text" id="sKw" value="${v(seo.keyword)}" placeholder="예) 침묵의 목격자 후기"></div>
          <div class="field"><label for="sTitle">검색용 제목</label><input type="text" id="sTitle" value="${v(seo.title)}" placeholder="비우면 글 제목 사용"><span class="count" id="sTitleCount"></span></div>
          <div class="field"><label for="sDesc">검색용 설명</label><textarea id="sDesc" placeholder="비우면 요약 사용">${v(seo.description)}</textarea><span class="count" id="sDescCount"></span></div>
          <div class="field"><span class="lbl">구글 검색 미리보기</span><div class="serp"><div class="u" id="serpU"></div><div class="t" id="serpT"></div><div class="d" id="serpD"></div></div></div>
          <ul class="seo-list" id="seoList"></ul>
          <label class="check"><input type="checkbox" id="sNo" ${seo.noindex ? 'checked' : ''}> 검색 결과에서 제외 (noindex)</label>
        </div></details>
      </aside>
    </div>
  </div>`;

  const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
  const canvas = $('canvas') as HTMLElement;
  const titleEl = $<HTMLTextAreaElement>('fTitle');
  const growTitle = () => {
    titleEl.style.height = 'auto';
    titleEl.style.height = titleEl.scrollHeight + 'px';
  };
  growTitle();

  const markDirty = () => {
    dirty = true;
    $('edStatus').textContent = '저장하지 않은 변경 사항';
    scheduleSeo();
  };
  leaveGuard = () => !dirty || saving;

  async function insertImage() {
    const f = await pickImage();
    if (!f) return;
    toast('이미지 업로드 중…', false, 20000);
    try {
      const { url, preview } = await uploadImage(f);
      previews.set(url, preview);
      const alt = window.prompt('이미지 설명(대체 텍스트)을 입력하세요. 검색과 접근성에 도움이 됩니다.', '') ?? '';
      editor.chain().focus().setImage({ src: preview, alt }).run();
      toast('이미지를 넣었습니다. 사이트에는 저장 후 1~2분 뒤 보입니다.');
    } catch (e) {
      toast(esc(errText(e)), true);
    }
  }

  const { editor, blocks, getMarkdown } = createBlockEditor({
    mount: $('editor') as HTMLElement,
    canvas,
    markdown: body.replace(/^\s+/, ''),
    onChange: markDirty,
    onImage: insertImage,
  });

  // 블록 삽입기
  $('blockgrid').innerHTML = blocks.map((b, i) => `<button type="button" data-i="${i}"><span class="bi">${b.icon}</span>${b.name.replace(' (소제목)', '')}</button>`).join('');
  $('blockgrid').addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (t) blocks[Number(t.dataset.i)].run(editor);
  });
  $('tInsert').addEventListener('click', () => {
    $('inserter').classList.toggle('hidden');
    $('tInsert').classList.toggle('on');
    $('tInsert').textContent = $('inserter').classList.contains('hidden') ? '+' : '×';
  });
  $('tSide').addEventListener('click', () => {
    $('side').classList.toggle('hidden');
    $('tSide').classList.toggle('on');
  });
  $('tUndo').addEventListener('click', () => editor.chain().focus().undo().run());
  $('tRedo').addEventListener('click', () => editor.chain().focus().redo().run());
  if (window.innerWidth < 960) {
    $('side').classList.add('hidden');
    $('tSide').classList.remove('on');
  }

  titleEl.addEventListener('input', () => {
    growTitle();
    markDirty();
  });
  titleEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      editor.commands.focus('start');
    }
  });

  // 일반 입력칸 변경 감지
  ['fDate', 'fUpd', 'fSlug', 'fFeat', 'fDesc', 'fWork', 'fYear', 'fRate', 'fPlat', 'fRun', 'fLevel', 'fOne', 'sKw', 'sTitle', 'sDesc', 'sNo'].forEach((id) =>
    $(id).addEventListener('input', markDirty),
  );
  document.querySelectorAll('input[name=fCat], input[name=fStatus]').forEach((el) => el.addEventListener('change', markDirty));
  $('fSlug').addEventListener('input', () => {
    const s = $('fSlug').value.trim();
    $('slugHelp').textContent = s && !SLUG_RE.test(s) ? '영어 소문자·숫자·한글·하이픈(-)만 쓸 수 있습니다.' : `주소: ${SITE}/review/${s || '…'}/`;
  });

  // 태그
  const renderTags = () => {
    $('tagChips').innerHTML = tags.map((t, i) => `<span class="chip">${esc(t)}<button type="button" data-i="${i}" aria-label="삭제">×</button></span>`).join('');
  };
  renderTags();
  $('tagChips').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    tags.splice(Number(b.dataset.i), 1);
    renderTags();
    markDirty();
  });
  const addTags = () => {
    const parts = $('fTag').value.split(',').map((x) => x.trim()).filter(Boolean);
    for (const p of parts) if (!tags.includes(p)) tags.push(p);
    $('fTag').value = '';
    renderTags();
    if (parts.length) markDirty();
  };
  $('fTag').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTags();
    }
  });
  $('fTag').addEventListener('blur', addTags);

  // 대표 이미지
  const renderFeat = () => {
    $('featBox').innerHTML = feat ? `<img src="${esc(previews.get(feat) || feat)}" alt="">` : '대표 이미지 설정';
    $('featDel').classList.toggle('hidden', !feat);
  };
  renderFeat();
  $('featBox').addEventListener('click', async () => {
    const f = await pickImage();
    if (!f) return;
    toast('이미지 업로드 중…', false, 20000);
    try {
      const { url, preview } = await uploadImage(f);
      previews.set(url, preview);
      feat = url;
      renderFeat();
      markDirty();
      toast('대표 이미지를 설정했습니다.');
    } catch (e) {
      toast(esc(errText(e)), true);
    }
  });
  $('featDel').addEventListener('click', () => {
    feat = '';
    renderFeat();
    markDirty();
  });

  // 참고 자료
  const renderSrc = () => {
    $('srcList').innerHTML = sources
      .map((s, i) => `<div class="src-row"><input data-i="${i}" data-k="title" value="${esc(s.title)}" placeholder="자료 제목"><button class="x" data-i="${i}" title="삭제">×</button><input data-i="${i}" data-k="url" value="${esc(s.url || '')}" placeholder="주소 (선택)"></div>`)
      .join('');
  };
  renderSrc();
  $('srcAdd').addEventListener('click', () => {
    sources.push({ title: '' });
    renderSrc();
    markDirty();
  });
  $('srcList').addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    (sources[Number(t.dataset.i)] as any)[t.dataset.k!] = t.value;
    markDirty();
  });
  $('srcList').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('.x') as HTMLElement | null;
    if (!b) return;
    sources.splice(Number(b.dataset.i), 1);
    renderSrc();
    markDirty();
  });

  // SEO 실시간 점수
  const currentBody = () => {
    let md = getMarkdown();
    for (const [url, prev] of previews) md = md.split(prev).join(url);
    return md;
  };
  const catVal = () => (document.querySelector('input[name=fCat]:checked') as HTMLInputElement | null)?.value || '';
  let seoTimer = 0;
  function scheduleSeo() {
    clearTimeout(seoTimer);
    seoTimer = window.setTimeout(updateSeo, 250);
  }
  function updateSeo() {
    const title = titleEl.value.trim();
    const desc = $<HTMLTextAreaElement>('fDesc').value.trim();
    const st = $('sTitle').value.trim();
    const sd = $<HTMLTextAreaElement>('sDesc').value.trim();
    const { checks, score } = seoChecks({
      title,
      description: desc,
      category: catVal(),
      body: currentBody(),
      sourcesCount: sources.filter((s) => s.title.trim()).length,
      seo: { title: st, description: sd, keyword: $('sKw').value.trim() },
    });
    const ring = $('seoRing');
    ring.textContent = String(score);
    ring.className = 'seo-ring ' + scoreClass(score);
    $('seoList').innerHTML = checks
      .map((c) => `<li class="${c.ok === null ? 'na' : c.ok ? 'ok' : 'no'}"><span class="i">${c.ok === null ? '–' : c.ok ? '✓' : '!'}</span><span>${c.label}</span><em>${esc(c.note ?? '')}</em>${c.ok === false && c.tip ? `<span class="tip">${c.tip}</span>` : ''}</li>`)
      .join('');
    const cnt = (id: string, n: number, min: number, max: number) => {
      const el = $(id);
      el.textContent = `${n}자 (권장 ${min}~${max}자)`;
      el.classList.toggle('over', n > 0 && (n < min || n > max));
    };
    cnt('descCount', desc.length, 70, 130);
    cnt('sTitleCount', (st || title).length, 15, 40);
    cnt('sDescCount', (sd || desc).length, 70, 130);
    const s = $('fSlug').value.trim() || slug || '';
    $('serpU').textContent = `${SITE.replace(/^https?:\/\//, '')} › review › ${s || '…'}`;
    $('serpT').textContent = `${st || title || '제목 없음'} | 크라임노트`;
    $('serpD').textContent = sd || desc || '요약을 입력하세요.';
  }
  updateSeo();

  // 저장
  function buildFile(draft: boolean): { text: string; errors: string[]; newSlug: string } {
    const errors: string[] = [];
    const title = titleEl.value.trim();
    const desc = $<HTMLTextAreaElement>('fDesc').value.trim();
    const cat = catVal();
    const date = $('fDate').value;
    const newSlug = isNew ? $('fSlug').value.trim() : slug!;
    if (!title) errors.push('제목');
    if (!desc) errors.push('요약');
    if (!cat) errors.push('카테고리');
    if (!date) errors.push('발행일');
    if (!newSlug || !SLUG_RE.test(newSlug)) errors.push('고유 주소');

    const out: Record<string, any> = { ...data };
    const setOrDel = (k: string, val: any) => {
      if (val === '' || val === undefined || val === null || (Array.isArray(val) && !val.length)) delete out[k];
      else out[k] = val;
    };
    out.title = title;
    out.description = desc;
    out.category = cat;
    out.pubDate = date;
    setOrDel('updatedDate', $('fUpd').value);
    setOrDel('workTitle', $('fWork').value.trim());
    setOrDel('year', $('fYear').value.trim());
    setOrDel('rating', $<HTMLSelectElement>('fRate').value === '' ? '' : Number($<HTMLSelectElement>('fRate').value));
    setOrDel('platform', $('fPlat').value.trim());
    setOrDel('runtime', $('fRun').value.trim());
    setOrDel('level', $<HTMLSelectElement>('fLevel').value);
    setOrDel('oneLine', $('fOne').value.trim());
    setOrDel('tags', tags);
    setOrDel('sources', sources.filter((s) => s.title.trim()).map((s) => (s.url?.trim() ? { title: s.title.trim(), url: s.url.trim() } : { title: s.title.trim() })));
    setOrDel('featured', $('fFeat').checked ? true : '');
    setOrDel('draft', draft ? true : '');
    const seoOut: Record<string, any> = {};
    if ($('sKw').value.trim()) seoOut.keyword = $('sKw').value.trim();
    if ($('sTitle').value.trim()) seoOut.title = $('sTitle').value.trim();
    if ($<HTMLTextAreaElement>('sDesc').value.trim()) seoOut.description = $<HTMLTextAreaElement>('sDesc').value.trim();
    if (feat) seoOut.image = feat;
    if ($('sNo').checked) seoOut.noindex = true;
    setOrDel('seo', Object.keys(seoOut).length ? seoOut : '');

    const md = currentBody().trim();
    if (/data:image\//.test(md)) errors.push('업로드되지 않은 이미지');
    const text = `---\n${YAML.stringify(out, { lineWidth: 0 })}---\n\n${md}\n`;
    return { text, errors, newSlug };
  }

  async function save(draft: boolean) {
    if (saving) return;
    const { text, errors, newSlug } = buildFile(draft);
    if (errors.length) {
      toast(`다음 항목을 확인하세요: ${errors.join(', ')}`, true);
      if (errors.includes('고유 주소') || errors.includes('요약')) {
        $('side').classList.remove('hidden');
        $('tSide').classList.add('on');
      }
      return;
    }
    saving = true;
    ($('bPub') as HTMLButtonElement).disabled = true;
    ($('bDraft') as HTMLButtonElement).disabled = true;
    $('edStatus').textContent = '저장 중…';
    try {
      const r = await api(`/api/posts/${encodeURIComponent(newSlug)}`, 'PUT', { text, sha: sha || undefined });
      sha = r.sha;
      data = YAML.parse(text.match(/^---\n([\s\S]*?)\n---/)![1]);
      dirty = false;
      postsCache = null;
      $('edStatus').textContent = draft ? '임시글로 저장됨' : '발행됨';
      const viewUrl = `/review/${encodeURIComponent(newSlug)}/`;
      toast(
        draft
          ? '임시글로 저장했습니다. 사이트에는 공개되지 않습니다.'
          : `${isNew ? '발행' : '업데이트'}했습니다. 1~2분 뒤 사이트에 반영됩니다.<a href="${viewUrl}" target="_blank">글 보기</a>`,
        false,
        8000,
      );
      if (isNew) {
        saving = false;
        location.hash = `#/edit/${encodeURIComponent(newSlug)}`;
        return;
      }
      $('bPub').textContent = draft ? '발행' : '업데이트';
      const bv = $('bView') as HTMLAnchorElement;
      bv.style.display = draft ? 'none' : '';
    } catch (e) {
      $('edStatus').textContent = '저장 실패';
      toast(esc(errText(e)), true, 10000);
    } finally {
      saving = false;
      ($('bPub') as HTMLButtonElement).disabled = false;
      ($('bDraft') as HTMLButtonElement).disabled = false;
    }
  }
  $('bPub').addEventListener('click', () => {
    (document.querySelector('input[name=fStatus][value=publish]') as HTMLInputElement).checked = true;
    save(false);
  });
  $('bDraft').addEventListener('click', () => {
    (document.querySelector('input[name=fStatus][value=draft]') as HTMLInputElement).checked = true;
    save(true);
  });
  document.addEventListener('keydown', function ks(e) {
    if (!document.body.contains(titleEl)) return document.removeEventListener('keydown', ks);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      const draftSel = (document.querySelector('input[name=fStatus]:checked') as HTMLInputElement).value === 'draft';
      save(draftSel);
    }
  });

  $('bDel')?.addEventListener('click', async () => {
    if (!confirm('이 글을 삭제할까요? 1~2분 뒤 사이트에서도 사라집니다.')) return;
    try {
      await api(`/api/posts/${encodeURIComponent(slug!)}`, 'DELETE', { sha });
      dirty = false;
      postsCache = null;
      toast('글을 삭제했습니다.');
      location.hash = '#/posts';
    } catch (e) {
      toast(esc(errText(e)), true);
    }
  });

  // 목록 이동 시 저장 안 한 내용 확인
  $('canvas').closest('.editor-shell')!.querySelector('.ed-home')!.addEventListener('click', (e) => {
    if (dirty && !confirm('저장하지 않은 변경 사항이 있습니다. 나가시겠습니까?')) e.preventDefault();
    else dirty = false;
  });

  if (isNew) titleEl.focus();
}

// ---------- 시작 ----------
(async function start() {
  try {
    const r = await api('/api/auth');
    session.configured = r.configured;
    session.loggedIn = r.loggedIn;
    session.id = r.id || '';
    session.source = r.source || '';
  } catch {
    session.configured = true;
  }
  if (session.configured && !session.loggedIn) location.hash = '#/login';
  route();
})();
