# Oxgall (기획 패널 3위)

## 한 줄 설명

누군가 물 위에 잉크를 떨어뜨리고 빗으로 그어 마블링 종이 한 장을 만들었습니다. 완성된 종이와 뒤섞인 동작 다섯 개를 보고 어느 동작이 먼저였는지 순서를 맞히는 퍼즐입니다. 나중에 한 동작이 앞선 것을 전부 일그러뜨리기 때문에 순서가 그림에 그대로 남습니다. 완벽한 동그라미는 마지막에 떨어진 것이고, 깃털처럼 늘어난 무늬는 빗질 전에 떨어진 것입니다. 내가 만든 종이도 동작 목록 그대로 다른 사람이 풀 퍼즐이 됩니다.

## 하루 루프

1) 피드 카드에 오늘의 종이('23번째 장')와 빈 수조, 동작 칩 4~6개가 보입니다. 2) 일어났다고 생각하는 순서대로 칩을 탭합니다. 탭만 쓰므로 피드 안에서 됩니다. 3) '찍어 보기'를 누르면 3초 동안 내 순서대로 수조가 재현되고, 종이를 덮었다 떼면 내 종이가 정답 옆에 놓입니다. 연필로 '제자리 2개'라는 숫자만 적히고 어느 칩인지는 알려 주지 않습니다. 4) 다섯 장 안에 맞히면 끝. 보통 1~3분. 5) 결과 카드 한 장: 부채꼴로 펼친 내 종이들, '2장 만에 해결', 연속 일수, 서브 평균, 다음 행동 하나(오늘의 잉크로 내 종이 만들기).

## 레딧 연동

원안에서 '혼자 푸는 퍼즐에 갤러리를 붙였다'는 지적을 받은 부분을 바꿨습니다. 문양집에 걸린 모든 플레이어의 종이는 그대로 퍼즐이라 누구나 '되돌려 보기'로 도전할 수 있고, 만든 사람에게는 '제본사 31명을 속임'이라는 기록이 붙습니다. 가장 많이 '간직'된 종이는 다음 일요일의 손님 문제가 되어 글 제목에 만든 사람 이름이 실립니다. 추상 무늬라 댓글이 심심하다는 약점은 고정 댓글 '이건 무슨 책의 면지일까요?'로 풉니다. 추천을 가장 많이 받은 답글이 그날 책 제목이 되어 서브의 책장에 책등으로 꽂힙니다. 이미지 업로드 댓글과 월별 합본은 뺐습니다.

## 비주얼

위에서 내려다본 제본 작업대 하나뿐입니다. 회녹색 풀물이 담긴 양철 수조, 가장자리가 살짝 밝은 불투명 안료, 섬유결이 보이는 종이. 동작 칩은 잉크로 그린 작은 종이 라벨이고 글꼴은 IM Fell 하나, 틀은 제본 천 초록에 금박 제목 한 번입니다. 화면의 모든 픽셀이 마블링 수식의 결과라서 그림 솜씨에 기대지 않아도 아름답습니다. 요일마다 실제 무늬 계열(스톤, 겔깃, 논파렐, 셰브런, 피콕)이 달라서 매일 다르게 보이게 했습니다. 잉크 방울은 색마다 다른 음높이로 떨어져 한 번의 재현이 짧은 선율이 됩니다.

## 수상 근거

영상 첫 5초(잉크가 퍼지고, 빗이 지나가고, 종이를 떼는 장면)가 어떤 피드에서도 가장 예쁘고, 아름다움을 에이전트의 그림 실력이 아니라 수식이 보장합니다. 탭 다섯 번으로 시작하지만 잉크 읽는 눈이 몇 주에 걸쳐 느는 진짜 숙련 요소가 있습니다. 저장된 경쟁작 600개에 종이 마블링 게임은 없었습니다(marbl 검색 결과 3건은 전부 구슬 게임).

## 가장 큰 위험

순서를 눈으로 읽는 난이도가 맞는지는 사람이 20일 치 이상 직접 풀어 봐야 알 수 있는데, 55시간 안에 사람 한 명이 그 조율을 다 하기가 빠듯합니다. 너무 어려우면 찍기 게임이 되고, 너무 쉬우면 예쁜 장난감으로만 보입니다. 재미있는 댓글이 나오는지도 책 제목 짓기 하나에 기대고 있습니다.

## 접목한 아이디어

From the judges: position ticks replaced by a count-only pencil mark so the ink must be read, image upload and monthly volumes cut. From Endpaper: generated book titles per folio, the bookshelf of spines as the archive, and pentatonic drip pitches so a recipe has a tune. From Probably a Deer and Per My Last Note: the top-voted native reply names the day's book, which gives an abstract sheet a funny comment thread. From Twang and the past winner Guess By: every player sheet is a challenge with a maker-side stat ('fooled 31 binders'). From Gules: ranks named with the craft's real vocabulary (Stone, Gel-git, Nonpareil, Peacock, Bouquet) as opt-in flair.

## 범위·스택

- 예상 36시간
- Devvit Web 0.15.x, Vite, Preact or React + TypeScript. One raw WebGL2 fragment shader for the tray (uniform array of up to 16 moves) with a 256px Canvas 2D CPU fallback. One shared TypeScript marbling module (forward and inverse transforms) used by the shader generator, the server validator and the build-time puzzle generator, which brute-forces all orders and writes WebP targets. Hono server under /api and /internal. Redis hashes for puzzles, sheets and player state, sorted sets for keeps and for sheet difficulty, bitfield streaks, hSetNX guard for the daily post. Scheduler cron for the post, pinned comment and title pick. WebAudio synthesis. Bundled OFL fonts.

## Implementation spec (EN)

OXGALL - implementation spec

1. Premise
Each day shows one finished marbled sheet ('Folio 23') and the 4 to 6 moves that made it, shuffled. Put the moves in the order they happened. Later moves deform everything beneath them, so the order is legible in the ink.

2. Simulation
Closed-form mathematical marbling. Ink drop at C with radius r maps existing points P to C + (P-C) x sqrt(1 + r^2/|P-C|^2). Comb (tine line) shifts points parallel to the line by z x lambda/(d + lambda), d = distance to the nearest tine. Stir rotates by an angle that decays with radius. Each transform has an exact inverse, so each pixel walks the move list backwards to find its ink: one fragment shader, resolution independent. The newest move's parameter eases in for the bloom animation. The same maths lives in one TypeScript module for client, server and generator.

3. Puzzle rules
Tap chips in the order you think they happened, then 'Pull the print': the tray replays your order in about 3s, paper is laid and peeled, your sheet lands beside the target. Feedback is the print itself plus one pencilled number, 'in place: 2 of 5'. No per-position ticks, so elimination alone cannot solve it within the limit and the ink has to be read. A hold-to-compare control flickers your print against the target. Max 5 pulls. Score = sheets used; a first-sheet solve is 'read cold'. First-run margin note in context: 'A perfect circle went in late.'

4. Move vocabulary
Drops at 5 anchor points x 3 sizes x 4 inks; combs in 4 directions x 2 tine spacings; stirs at 3 spots; a wavy comb on weekends only. Chips are paper labels with inked diagrams (dot with size ring, row of teeth with arrow).

5. Daily content engine
Seeded generator picks k moves (4 Monday up to 6 Saturday), brute-forces all k! orders on a 48x48 ink-index grid, and keeps the puzzle only if the true order differs from every other order by a clear margin (start at 6% of cells) or records equivalent orders as also correct, and only if every adjacent swap changes at least 4% of cells. Weekday pattern families so days look different: Monday stone (drops only), Tuesday gel-git, Wednesday nonpareil, Thursday chevron, Friday peacock, Saturday stir and curl, Sunday guest folio. About 24 four-ink palettes named after historical pigments. A build script pre-generates 60 days with pre-rendered WebP targets; true orders stay server-side. A human must play at least 20 generated days and tune the margins before content is frozen.

6. Pattern Book (player sheets are puzzles)
After solving, 'Marble your own' opens a free tray in expanded mode with today's inks: tap to drop (snapped to the anchor grid), drag to comb (snapped to 4 directions), up to 6 moves. The sheet is stored as its move list (about 300 bytes). On submit the server brute-forces its orders; if the order is deducible the sheet becomes a puzzle. Other players can 'keep' a sheet or 'un-make it' (same rules, same count feedback). Each sheet shows its maker, edition number and 'fooled 31 binders'. The most-kept deducible sheet of the week becomes Sunday's guest folio, credited in the post title. Report control and mod removal; sheets deleted with the account.

7. Comments and the shelf
One pinned app comment per day: 'What book is this the endpaper of?' At rollover the top-voted native reply (word filter, mod veto by menu action, removed on comment delete) becomes the book title stamped in gold on that folio's spine. The archive view is a shelf of spines, each bound in that day's sheet. A separate optional button replies with the player's result plus their own sentence. Opt-in flair ranks by folios solved: Stone, Gel-git, Nonpareil, Peacock, Bouquet.

8. Screens
Inline (tall, tap only): finished sheet on the left, empty tray and chips on the right, gold title stamp, folio number and date, 'Pull the print'. The daily puzzle is fully playable inline. Expanded: free tray, Pattern Book, shelf. One end card: fanned stack of pulled sheets, 'Solved in 2 sheets', streak, how the sub did, one next step.

9. Art and sound
A bookbinder's bench from above: tin tray of grey-green size, flat opaque pigments with a pale rim, off-white laid paper with fibre grain and deckled edge, bookcloth green chrome, IM Fell English. No gradients, rounded cards or emoji. Sound synthesized: a plink per drop pitched by ink on a pentatonic scale, a panned swish for the comb, a paper peel, a pencil tick. Mute button, no audio before a tap.

10. Technical notes
WebGL2 with a 256px CPU canvas fallback and context-loss handling; the inline entry shows the pre-rendered target image first and starts the shader only on first tap to hit the sub-1s load. Server validates every pull by recomputing with the shared module. Redis: puzzle hash, per-user day hash, sheets hash, keeps and fooled-count sorted sets, bitfield streaks. Endpoints: GET /api/folio, POST /api/pull, POST /api/sheet, POST /api/keep, POST /api/unmake, GET /api/shelf. /internal/cron/daily creates the post idempotently and pins the comment; /internal/cron/title reads reply scores for yesterday.

11. Build order (36h)
Shared marbling module and shader 6; generator, brute-force validator, 60 days 5; puzzle loop with replay and print animation 6; human playtest and margin tuning 4; free tray and sheet-as-puzzle 5; Pattern Book, keeps, guest folio 3; naming comment and shelf 2; server, scheduler, streaks 2; QA, README, video, seeded days 3. Cut first if late: un-make on player sheets, then the shelf.

12. Video
0-5s close-up: three drops plink and spread, a comb drags through and rings snap into chevrons, paper is laid and peeled. 5-10s the sheet beside five shuffled chips, 'Which move came first?'. 10-25s a wrong pull, 'in place: 2 of 5', the compare flicker, the fix. 25-45s the Pattern Book, 'fooled 31 binders', the shelf of named spines.
