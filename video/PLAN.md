# Demo video plan

Under one minute, 1920x1080 (Devpost embeds YouTube), built with HyperFrames. The phone screen sits on the game's own paper, with one printed caption per beat in IM Fell. No voiceover. Music: `music/parlour-a.mp3` (sunoapi.org V6 instrumental, 61 s, fades out by itself); `parlour-b.mp3` is the spare.

Judges may watch only this and read only the description, so every beat shows the real game, recorded from the local harness (`tools/dev`) at 390x844, DPR 3, plus two real screenshots of the game running on Reddit (`footage/reddit/`).

| t (s) | Caption | Picture |
|---|---|---|
| 0-4 | Probably Edible. A daily deduction game for Reddit. | Title on paper, three specimens drawn in. |
| 4-11 | Every day, five invented mushrooms. A hidden rule decides which are deadly. | The plate. A finger taps one; its tag opens with six traits. |
| 11-19 | The only evidence is the Log: what everyone else ate today, and whether they lived. | The Log, a few lines, the old-timers, a death with its epitaph. |
| 19-28 | Eat one. Live, and bank the points. Die, and your epitaph helps the next forager. | Eat, chew, lived line; then a death, the erratum slip. |
| 28-37 | When you think you know it, call it. Early is worth more. Wrong calls are struck through for all to see. | The Form of Assertion: chips build "Deadly if it is slate and has no ring." Signed. |
| 37-45 | When one rule is left, the flush is cracked. It goes in the subreddit's Field Guide, and a harder one sprouts. | The cracked page with its honours, then the Field Guide. |
| 48-54 | It lives in the subreddit's feed. Theories go in the comments. | Real Reddit screenshots, 1:1: the post in r/ProbablyEdible's feed (banner, icon, card), a fade to Reddit's white, then the opened post at y 0 with the stickied theories comment and a Share reply. Note: "Theories go here." / "ate 1 and lived, 1 point." Both are 1x moderator-view captures; a 2x recapture from a member account, once the subreddit is public, would drop the "Get ready for visitors" box and let the beat end on the comments at 1:1. |
| 54-59 | r/ProbablyEdible. Do not eat real mushrooms because of a Reddit game. | End card: account rendered, then the name. |

Recapture for 48-54 once r/ProbablyEdible is public: `node tools/video/reddit-capture.ts --sub ProbablyEdible --post /r/ProbablyEdible/comments/<id>/<slug>/` writes logged-out, English, 390x844 at 3x captures to `footage/reddit-public/` (feed.png, post.png, thread.png and a 7 s feed-to-thread.mp4 at 30 fps). Logged out there is no moderator box. Add `--hide-ads` if Reddit puts a promoted post between the card and the comments.

Outcome (2026-12-07, r/ProbablyEdible public): logged out on the phone web, Reddit draws an "Unreviewed Content" sheet ("View in the Reddit app to continue") over every page of the new community, so the phone captures are not usable. Logged out on desktop there is no sheet and no moderator tools. The second-cut film keeps its tight crops of the desktop captures (post card and the comment pair only, no moderator controls in frame), and the gallery's Reddit slide uses `node tools/brand/reddit-desktop.ts --sub ProbablyEdible --post <permalink>`, which writes `desk-feed.png` and `desk-thread.png` (logged out, 1440x900 at 2x, cut to the post column) into `footage/reddit-public/`.

Rules: plain sentences, no em dashes, no app-style overlays (no rounded cards, no emoji, no glows). Captions stay inside the 1080p safe area and are readable on a phone.
