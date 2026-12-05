# Reddit's Game of the Day Hackathon 2026

레딧 Devvit Web으로 만드는 데일리 게임 출품작.

## 대회 핵심 (공식 규정 기준, 2026-12-06 확인)
- 공식 페이지: https://redditgameofday2026.devpost.com/ (규정: `/rules`)
- **마감: 2026-12-09 (수) 11:00 KST** (= 12-08 18:00 PT). 이후 제출물 수정 불가.
- 과제: Devvit Interactive Posts로 만든 데일리 게임(한입 크기 일일 루프, 반복 플레이, 레딧 기능 연동 가산점).
- 심사 기준(동일 비중): Delightful UX / Polish(출시 수준, Devvit Rules 준수) / Reddity(커뮤니티성·고유 정체성) / Daily Content.
- 감점 요인: AI 티(뷰포트 안에 UI, 고유 정체성, 접근성), 흔한 아이디어(슈팅·클론·단순 플랫포머·협업 스토리·퀴즈), 레딧에서 실행 안 됨.
- 제출물: 영어 설명, `developers.reddit.com/apps/{app}` 링크, 앱 루트 README.md, 공개 테스트 서브레딧(200명 미만) + 게임 게시물 링크. 선택: 1분 이내 데모 영상, 공개 저장소.
- 심사위원은 직접 플레이하지 않고 설명·이미지·영상만 볼 수도 있다. 영상과 설명 품질이 중요.

## Agent skills

### Issue tracker

GitHub Issues(`gh`)로 관리한다. See `docs/agents/issue-tracker.md`.

### Triage labels

기본 5종(`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

single-context (`GLOSSARY.md` + `docs/adr/`, 필요할 때 생성). See `docs/agents/domain.md`.

## Devvit 템플릿 지침 (reddit/devvit-template-react)

You are writing a Devvit web application that will be executed on Reddit.com.

### Tech Stack

- **Frontend**: React 19, Tailwind CSS 4, Vite
- **Backend**: Node.js v22 serverless environment (Devvit), Hono, TRPC
- **Communication**: tRPC v11 for end-to-end type safety

### Layout & Architecture

- `/src/server`: **Backend Code**. This runs in a secure, serverless environment.
  - `trpc.ts`: Defines the API router and procedures.
  - `index.ts`: Main server entry point (Hono app).
  - Access `redis`, `reddit`, and `context` here via `@devvit/web/server`.
- `/src/client`: **Frontend Code**. This is executed inside of an iFrame on reddit.com
  - To add an entrypoint, create a HTML file and add to the mapping inside of `devvit.json`
  - Entrypoints:
    - `game.html`: The main React entry point (Expanded View).
    - `splash.html`: The initial React entry point (Inline View). This will be shown in the reddit.com feed. Please keep it fast and keep heavy dependencies inside of `game.html`
- `/src/shared`: **Shared Code**. Code to share between the client and server

### Frontend

### Rules

- Instead of `window.location` or `window.assign`, use `navigateTo` from `@devvit/web/client`

### Limitations

- `window.alert`: Use `showToast` or `showForm` from `@devvit/web/client`
- File downloads: Use clipboard API with `showToast` to confirm
- Geolocation, camera, microphone, and notifications web APIs: No alternatives
- Inline script tags inside of `html` files: Use a script tag and separate js/ts file

### Commands

- `npm run type-check`: Check typescript types
- `npm run lint`: Check the linter
- `npm run test -- my-file-name`: Run tests isolated to a file

### Code Style

- Prefer type aliases over interfaces when writing typescript
- Prefer named exports over default exports
- Never cast typescript types

### Global Rules

- You may find code that references blocks or `@devvit/public-api` while building a feature. Do NOT use this code as this project is configured to use Devvit web only.
- Whenever you add an endpoint for a new menu item action, ensure that you've added the corresponding mapping to `devvit.json` so that it is properly registered

Docs: https://developers.reddit.com/docs/llms.txt.
