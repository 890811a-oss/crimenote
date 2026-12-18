// SEO 점검 규칙 (관리자 편집기와 /seo-check/ 페이지가 함께 사용)
// 기준은 구글 공식 규칙이 아니라 크라임노트가 정한 권장치입니다.
export type SeoInput = {
  title: string;
  description: string;
  category: string;
  body: string;
  sourcesCount: number;
  seo?: { title?: string; description?: string; keyword?: string };
};
export type SeoCheck = { label: string; ok: boolean | null; note?: string; tip?: string };

const strip = (md = '') => md.replace(/```[\s\S]*?```/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/[#>*_`\[\]()!|-]/g, ' ');
const has = (text: string | undefined, kw: string) => !!text && text.toLowerCase().includes(kw.toLowerCase());

export function seoChecks(p: SeoInput): { checks: SeoCheck[]; score: number } {
  const kw = p.seo?.keyword?.trim() ?? '';
  const title = p.seo?.title || p.title || '';
  const desc = p.seo?.description || p.description || '';
  const body = p.body || '';
  const firstPara = strip(body.split(/\n\s*\n/).find((b) => b.trim() && !b.trim().startsWith('#') && !b.trim().startsWith('!')) ?? '');
  const h2s = [...body.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1]);
  const chars = strip(body).replace(/\s+/g, '').length;
  const needsSources = ['documentary', 'film-drama', 'case-note'].includes(p.category);
  const checks: SeoCheck[] = [
    { label: '핵심 키워드 입력', ok: !!kw, note: kw || '없음', tip: 'SEO 칸에 노리는 검색어 1개를 넣으세요' },
    { label: '키워드 → 검색용 제목', ok: kw ? has(title, kw) : null, tip: '제목 앞쪽에 키워드를 넣으세요' },
    { label: '키워드 → 검색용 설명', ok: kw ? has(desc, kw) : null, tip: '설명에 키워드를 자연스럽게 넣으세요' },
    { label: '키워드 → 첫 문단', ok: kw ? has(firstPara, kw) : null, tip: '본문 첫 문단에 키워드를 넣으세요' },
    { label: '키워드 → 소제목', ok: kw ? h2s.some((h) => has(h, kw)) : null, tip: '소제목(제목 2) 하나에 키워드를 넣으세요' },
    { label: '제목 길이 15~40자', ok: title.length >= 15 && title.length <= 40, note: `${title.length}자` },
    { label: '설명 길이 70~130자', ok: desc.length >= 70 && desc.length <= 130, note: `${desc.length}자` },
    { label: '본문 1,500자 이상', ok: chars >= 1500, note: `${chars.toLocaleString()}자` },
    { label: '소제목 3개 이상', ok: h2s.length >= 3, note: `${h2s.length}개` },
    { label: '참고 자료 표기', ok: needsSources ? p.sourcesCount > 0 : null, note: needsSources ? `${p.sourcesCount}개` : '해당 없음' },
    { label: '본문에 제목 1 없음', ok: !/^#\s+/m.test(body) },
  ];
  const scored = checks.filter((c) => c.ok !== null);
  const score = scored.length ? Math.round((scored.filter((c) => c.ok).length / scored.length) * 100) : 0;
  return { checks, score };
}
