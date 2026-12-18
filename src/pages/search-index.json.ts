import type { APIRoute } from 'astro';
import { getCategory } from '../consts';
import { getPosts, postUrl } from '../utils';

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const data = posts.map((p) => ({
    t: p.data.title,
    d: p.data.description,
    w: p.data.workTitle ?? '',
    c: getCategory(p.data.category).name,
    g: p.data.tags.join(' '),
    u: postUrl(p),
  }));
  return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
