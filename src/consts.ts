// ===== 사이트 기본 설정 =====
// 도메인을 구매하면 SITE_URL만 실제 주소로 바꾸면 됩니다. (www 포함 권장)
export const SITE_URL = 'https://www.crimenote.co.kr';
export const SITE_NAME = '크라임노트';
export const SITE_NAME_EN = 'CrimeNote';
export const SITE_TAGLINE = '범죄실화 콘텐츠 리뷰 아카이브';
export const SITE_DESCRIPTION =
  '범죄실화 다큐·영화·드라마·책을 보고, 읽고, 정리합니다. 볼 수 있는 곳, 별점, 수위, 실제 사건 배경까지 한 번에 확인하세요.';

// 문의용 이메일 (실제 사용하는 주소로 바꾸세요)
export const CONTACT_EMAIL = 'contact@crimenote.co.kr';

// 개인정보 보호책임자 표기 (개인정보처리방침에 표시됩니다)
export const PRIVACY_OFFICER = '크라임노트 운영자';

// ===== 애드센스 =====
// 애드센스 가입 후 받은 게시자 ID를 넣으세요. 예: 'ca-pub-1234567890123456'
// 비어 있으면 광고 코드가 사이트에 들어가지 않습니다.
export const ADSENSE_CLIENT = '';

// ===== 카테고리 =====
export const CATEGORIES = [
  {
    slug: 'documentary',
    name: '다큐 리뷰',
    label: 'DOCUMENTARY',
    description:
      '실제 사건을 다룬 다큐멘터리를 직접 보고 정리한 리뷰입니다. 볼 수 있는 플랫폼, 분량, 수위, 별점과 함께 다큐가 새로 보여준 사실이 무엇인지 짚습니다.',
  },
  {
    slug: 'film-drama',
    name: '영화·드라마 리뷰',
    label: 'FILM & SERIES',
    description:
      '실화를 바탕으로 만든 영화와 드라마 리뷰입니다. 작품의 완성도와 함께, 실제 기록과 비교해 어디까지가 사실이고 어디부터가 각색인지 정리합니다.',
  },
  {
    slug: 'book',
    name: '책 리뷰',
    label: 'BOOK',
    description:
      '범죄 논픽션, 수사·법정 기록, 프로파일러와 기자의 취재기를 읽고 남긴 리뷰입니다. 어떤 독자에게 맞는 책인지 함께 안내합니다.',
  },
  {
    slug: 'case-note',
    name: '사건 해설',
    label: 'CASE NOTE',
    description:
      '작품의 배경이 된 사건을 판결문과 공식 보도를 근거로 정리합니다. 추측이나 확인되지 않은 정보는 다루지 않습니다.',
  },
  {
    slug: 'psychology',
    name: '범죄심리 노트',
    label: 'PSYCHOLOGY',
    description:
      '범죄 다큐와 작품을 볼 때 도움이 되는 범죄심리학·수사 개념을 쉽게 풀어 씁니다.',
  },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]['slug'];

export const getCategory = (slug: string) => CATEGORIES.find((c) => c.slug === slug)!;

export const POSTS_PER_PAGE = 9;

// ===== 검색엔진 소유 확인 (선택) =====
// 서치콘솔·네이버 서치어드바이저에서 'HTML 태그' 방식을 고르면 content="..." 안의 값만 넣으세요.
export const GOOGLE_SITE_VERIFICATION = '';
export const NAVER_SITE_VERIFICATION = '';
