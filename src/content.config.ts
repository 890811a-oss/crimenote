import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    category: z.enum(['documentary', 'film-drama', 'book', 'case-note', 'psychology']),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    // 리뷰 정보 (해설·노트 글은 비워도 됩니다)
    workTitle: z.string().optional(),
    rating: z.number().min(0).max(5).optional(),
    platform: z.string().optional(),
    runtime: z.string().optional(),
    year: z.string().optional(),
    level: z.enum(['낮음', '보통', '높음']).optional(),
    oneLine: z.string().optional(),
    tags: z.array(z.string()).default([]),
    sources: z.array(z.object({ title: z.string(), url: z.string().optional() })).default([]),
    featured: z.boolean().default(false),
    draft: z.boolean().default(false),
    example: z.boolean().default(false),
  }),
});

export const collections = { posts };
