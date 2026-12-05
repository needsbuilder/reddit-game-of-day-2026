# 기획 패널 결과 (2026-12-06)

## 추천

Probably Edible을 만드는 것을 추천합니다.

이유는 세 가지입니다. 첫째, 심사 기준 네 개 중 참가작 대부분이 떨어지는 Reddity에서 유일하게 구조로 답합니다. 다른 사람이 먹고 죽은 기록이 없으면 퍼즐 자체가 성립하지 않기 때문에, 커뮤니티가 장식이 아니라 게임 도구입니다. 둘째, 심사위원이 플레이하지 않고 영상만 봐도 '버섯을 먹는다, 죽는다, 묘비명이 뜬다'가 3초 안에 웃음과 함께 전달되고, 그 밑에는 매일 달라지는 진짜 추리가 있습니다. 셋째, 데모 서브가 텅 비어 있어도 고참 채집꾼 기록과 내 세 입만으로 완결된 퍼즐이 됩니다. Poser나 Scissor Cinema처럼 사람이 모여야만 살아나는 안과 다른 점입니다.

심사위원이 지적한 약점은 이렇게 고쳤습니다. 이미 다 풀린 밭에 도착하는 문제는 규칙이 밝혀지면 새 버섯이 돋고 새 규칙이 시작되는 '플러시' 구조로 없앴고, 덕분에 기록장도 한 번에 80줄을 넘지 않습니다. 동시 접속 때 상태가 꼬일 위험은 기록장 하나만 저장하고 나머지는 전부 거기서 계산하는 방식으로 줄였습니다. 죽으면 0점이라 허탈한 부분은 가설을 가장 많이 지운 죽음에 '카나리아' 칭호를 주는 것으로 보완했습니다. 플레어와 이름 짓기는 뒤로 미뤘습니다.

지켜야 할 관문은 하나입니다. 첫 6시간은 버섯 생성기만 만들고, 무작위 48개를 한 장에 뽑아 사람이 직접 보고 판단합니다. 손그림처럼 보이지 않으면 게임을 바꾸지 말고 화풍만 흑백 동판화로 바꿉니다. 묘비명과 생존 문구 50줄 정도는 사람이 직접 손봐야 사람 냄새가 납니다.

2순위 Staredown은 범위가 가장 작고 썸네일이 가장 강해서, 그림 관문 전에 방향을 바꾸고 싶을 때의 대안입니다. 다만 커뮤니티 깊이가 얕아 대상보다는 입선권에 가깝다고 봅니다. 3순위 Oxgall은 가장 아름답지만 난이도 조율을 사람이 20일 치 이상 직접 풀어 봐야 해서 남은 시간에 비해 위험합니다.

운영 주의 사항 두 가지입니다. 데모 서브는 자동 밴 사례가 많으니 제출 전까지 비공개 또는 제한 상태로 두고 devvit-dev-bot을 설치해 둡니다. 12월 7~11일 Redis 점검이 마감과 겹치므로 일일 글 생성은 중복 실행해도 안전하게 만들고, 첫 호출이 실패하면 다시 시도하는 화면을 넣습니다.

참고로 저장된 경쟁작 600개 목록을 읽기 전용으로 검색해 mushroom, forage, poison, edible, stare, goat, 종이 마블링 모두 겹치는 작품이 없음을 확인했습니다. 다만 공식 갤러리가 아직 비공개라 이 600개가 전체는 아닙니다.

## 전체 순위 (심사 2명 평균 합계, 60점 만점)

- Probably Edible: 49.5
  - The only concept where the crowd is the puzzle itself, and 'eat a mushroom, check who died' sells in one line with real Zendo-style depth underneath. The danger is a judge arriving at an already-solved patch where every mushroom pays 1 point and the top comment spoils the rule, plus uncertainty scoring, theory elimination and hand-drawn-looking procedural mushrooms are a lot to get exactly right in 38 hours.
  - Best overall: the crowd is the puzzle's instrument, and eat, chew, death stamp, epitaph sells itself. The 38h estimate hides a long feature list (rule engine, uncertainty scoring, Log filters, Call-it builder, Field Guide naming, flair), so cut naming and flair to stretch and spend the first hours making the mushroom generator look hand-drawn or the whole thing reads as generated.
- Staredown: 46.5
  - A goat named Deborah staring out of the feed is the most human piece of writing in the batch and it plays inline with taps. Underneath it is red-light-green-light with tells, three 60-second rounds of waiting is long for a daily, and the community layer is a tally and a hint thread rather than anything players build.
  - A goat making eye contact in the feed is the strongest thumbnail here, and Punch-Out style tell reading is proven fun that plays fully inline with taps. Cut to 5-6 excellent face rigs instead of 12, shorten rounds (three 60s stares is long for bite-sized), and accept that Reddity is hint-thread deep rather than structural.
- Oxgall: 46.5
  - The right version of the marbling idea: a discrete, provably fair ordering puzzle on visuals that cannot look AI-made, with player sheets becoming puzzles for free. Weak spots are that position ticks can turn it into five-chip Mastermind without reading the ink, every day looks like another marbled sheet to a non-expert, and an abstract gallery produces few funny comments.
  - The smart marbling entry: beauty is guaranteed by closed-form maths rather than agent art, and tap-order with pencil ticks is a clean Wordle-shaped loop with a comparable score. Risks are that Mastermind-style elimination can solve it without reading the ink, and the Reddit layer is a gallery bolted onto a solo puzzle, so cut image upload and volumes and spend the hours tuning perceptual difficulty.
- Poser: 44.5
  - A telephone game where the accumulated errors become a credited flipbook is a great feed thumbnail, and 'The Culprit' is a real comment driver. But it is the same act every day, a thin chain in a quiet demo sub is not a dance, and if limb dragging on a phone feels imprecise the whole thing collapses into a fiddly toy.
  - Great thumbnail and a real artifact, but it is the same 90-second act every day and a lone judge in an empty demo sub gets a six-frame film. Phone limb dragging is feel work agents cannot verify, and the payoff depends on traffic you will not have during judging.
- Gules: 44.5
  - Safest build, plays fully inline, and flair-as-your-own-blazon is the smartest flair use in the set with a real curriculum behind the daily. On screen it is a line of text above option tiles, so a skimming judge files it under vocabulary quiz, and it is the least exciting in motion.
  - Very buildable, fully inline, and blazon-as-flair is the cleverest flair use in the set, but a line of text above option tiles reads as a vocabulary quiz to a skimming judge, and trivia is on the organizers' warning list. Geometric-only charges also strip out the lions and eagles that make heraldry lovable.
- Clean Peel: 44
  - Best thumbnail and most universal premise here, and I have never seen the verb. Everything rides on drag feel that agents cannot tune, the tear model is the kind of physics that feels random when it is 90% done, and the Reddit layer (residue map, sticker wording) is decoration around a solo skill toy that may be a one-week novelty.
  - The best five-second video of the set and a genuinely unused verb, but everything rests on feel tuning that agents cannot do and on procedural canvas noise passing for macro product photography, which it will not without real photos. Page-curl plus tear propagation plus server re-simulation is a deep hole, and a mushy peel is worse than no entry.
- Twang: 44
  - Clean one-sentence rule and a physical toy that is fun before you understand it, and it will actually ship polished. But it is a solo optimization puzzle with a leaderboard and ghost overlay bolted on, which is the template half the field uses, and a geoboard is not a new object.
  - The safest build and a toy that is fun before you know the rule, but it has no joke, no character and a Reddit layer that is a leaderboard with ghost overlays. It tops out at honorable mention: records will be tied within an hour and plywood does not give judges anything to talk about.
- Probably a Deer: 43.5
  - The blurry cryptid photo is an instantly readable joke, and recurring unreliable witnesses plus comment-voted naming are good Reddit design. It is still a read-four-lines-then-fill-seven-pickers deduction form next to the saturated mystery cluster, and combinatorial creature art plus a blur that hides exactly the right things is high craft risk.
  - The funniest premise with a real unique-answer deduction, but it stacks three hard crafts at once: combinable creature parts, a blur that hides exactly the right information, and 280 lines of witness voice that must not read as AI-written. Any one slipping makes the score feel arbitrary, and 38h leaves no slack.
- Endpaper: 43
  - Gorgeous and technically smart, but matching continuous drop positions by eye for a fuzzy percentage is the frustrating version of this idea, and it is strictly dominated by its sibling Oxgall. A match-the-target score with a pretty sandbox is something I have seen in other skins.
  - Gorgeous and technically sound, but matching continuous drop positions by eye for a fuzzy percentage is the frustrating version of this idea. Oxgall (#9) uses the same shader with a cleaner discrete puzzle, so this is dominated.
- Scissor Cinema: 42
  - Lovely Reiniger-style look and the purest leave-your-mark loop, but it has no score, drifts toward the collaborative-storytelling bucket the organizers warned about, and is dead without a crowd. Leases, held-over reels, premieres and a touch pose editor make it the riskiest build, and Poser gets the same payoff with a skill number at lower scope.
  - A lovely film in the feed, but it is the heaviest engineering of the set (pose editor, arc limits, slot leases, held-over reels, premieres during the Redis maintenance window) with no score and no payoff for a lone judge. It overlaps Poser while costing more and risks the collaborative-storytelling label.
- Per My Last Note: 40.5
  - Magnet poetry plus pairwise voting is prompt-and-vote again, the same structure as past winners and Quipit, and judges will clock that regardless of the nice zine look. Quality is entirely player-dependent, so a quiet demo sub means judging seeded house notes.
  - Magnet poetry plus pairwise voting is the prompt-and-vote family judges have already rewarded, so the structure reads as a riff however good the zine look is. Quality depends entirely on seeded notes being funny, the 1,200-word lexicon is a safety and curation burden, and a lone judge only ever rates house notes.
- Good Breeding: 37
  - Bloodline credit is a nice idea, but I have seen plenty of creature-mixers and this sits right next to the cozy pet pile; random litters will feel like luck. Eleven-gene procedural animals that do not look like generator output in 40 hours is the least believable promise in the set.
  - Eleven-gene procedural animals that must look charming rather than broken, plus family trees and descendant accounting, already at the 40h ceiling: this is the one that ships ugly. It also needs the most explanation and sits next to the crowded pet cluster, with litter RNG deciding scores.
