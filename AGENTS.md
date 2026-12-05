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
