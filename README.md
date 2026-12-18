# 크라임노트 (CrimeNote)

범죄실화 다큐·영화·드라마·책 리뷰 사이트입니다. [Astro](https://astro.build) 정적 사이트로 만들었고 Netlify에 배포합니다.

- 관리자(글쓰기) 화면: `/admin/` — 워드프레스형. 처음 접속 시 관리자 만들기 화면(운영안내서 4번)
- 운영 방법: [`docs/운영안내서.md`](docs/운영안내서.md)
- 새 글 템플릿: [`docs/글-템플릿.md`](docs/글-템플릿.md)
- 글 위치: `src/content/posts/`
- 기본 설정(주소·이메일·애드센스): `src/consts.ts`

```bash
npm install
npm run dev     # 미리 보기 http://localhost:4321
npm run build   # 배포용 빌드 (dist/)
```
