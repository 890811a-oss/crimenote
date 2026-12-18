import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'posts'>;

export async function getPosts(): Promise<Post[]> {
  const all = await getCollection('posts', ({ data }) => !data.draft);
  return all.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export const postUrl = (p: Post) => `/review/${p.id}/`;

export function stars(rating?: number) {
  if (rating === undefined) return '';
  const full = Math.round(rating);
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

export function formatDate(d: Date) {
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

export function shortDate(d: Date) {
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// 본문 글자 수로 읽는 시간 계산 (한국어 기준 분당 약 500자로 가정)
export function readMinutes(body = '') {
  const chars = body.replace(/\s+/g, '').length;
  return Math.max(1, Math.round(chars / 500));
}
