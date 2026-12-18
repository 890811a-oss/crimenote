import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import fs from 'node:fs';
import path from 'node:path';
import { SITE_URL } from './src/consts.ts';

// 검색 제외(noindex)로 설정한 글은 사이트맵에서도 뺍니다.
const postsDir = './src/content/posts';
const hiddenPaths = fs.existsSync(postsDir)
  ? fs
      .readdirSync(postsDir)
      .filter((f) => f.endsWith('.md'))
      .filter((f) => /^\s*noindex:\s*true\s*$/m.test(fs.readFileSync(path.join(postsDir, f), 'utf8')))
      .map((f) => `/review/${encodeURI(f.replace(/\.md$/, ''))}/`)
  : [];

export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'always',
  integrations: [
    sitemap({
      filter: (page) =>
        !page.includes('/search/') && !page.includes('/seo-check/') && !page.includes('/admin/') && !hiddenPaths.some((p) => page.endsWith(p)),
    }),
  ],
});
