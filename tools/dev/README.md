# Local harness

Two dev tools for the client. Neither ships: nothing in `src/` imports them,
and the built client in `dist/client` is exactly what goes to Reddit.

## serve.ts: the game, locally

```sh
npm run build
node tools/dev/serve.ts            # http://localhost:5178/ (or --port N)
```

It runs the real game service (`src/server/game`) over the in-memory store
and the fake Reddit, behind the same `/api` routes the client calls, and
serves `dist/client`. Every served page gets a small `/__dev/context.js`
first, which sets `globalThis.devvit.context` the way Reddit would (the
post's `postData`, the subreddit). It sets no entrypoints, so
`src/client/platform.ts` knows it is not on Reddit and falls back: "Forage"
opens `game.html`, toasts go to the console.

On start (and on every `/__dev/reset`) it seeds the same lively world, from
a fixed salt:

- an installation launched on 2026-12-03; the clock stands at 2026-12-09
  14:20 UTC (day 7);
- yesterday (day 6) has its own post, a cracked first flush and an open
  second, for the "old post" views;
- today's first flush was cracked (its field-guide page); the second has 13
  lines in its Log: old-timers, a death, two wrong calls;
- `bramblewick` came back after his sitting was done (a bite and a wrong
  call); `latecomer` sat down to the first flush, ate one, and it was cracked
  under him; `quietbracken` (or any new name) has not sat down yet.

Who is looking and which post they opened come from the page's query, kept
in a cookie so the page's own `/api` calls carry it:

| query | meaning |
| --- | --- |
| `?as=quietbracken` | a logged-in player of that name (any name; a new name is a first visit) |
| `?as=guest` | a logged-out visitor |
| `?post=old` | the post of an earlier day (default `today`) |

Control routes:

| route | does |
| --- | --- |
| `/__dev/reset` | rebuild the seeded world |
| `/__dev/clock?advance=60000`, `?at=ISO` | move the clock |
| `/__dev/fail?n=2` | the next n `/api` requests answer 503 `unavailable` (the retry screen) |
| `/__dev/slow?ms=1500` | every `/api` request waits first (the loading screen) |
| `/__dev/crack` | fresh foragers crack today's open flush (the next one opens) |
| `/__dev/crack?by=name` | narrow today's open flush to two theories, then have `name` (already sat down) eat the bite of their hand that cracks it; `{ ok: false }` if their hand has none |
| `/__dev/share-as-app?on=1` | while on, Reddit posts share replies under the app's name, as it does before the app may post for players; the server takes the reply down and answers `not-as-you` (`?on=0` turns it off; `/__dev/reset` too) |
| `/__dev/share-mode?mode=off\|testers\|everyone&testers=a,u/b` | the app's share settings (`shareMode`, `shareTesters`), as `devvit settings set` would leave them. The harness starts at `everyone` (the fake Reddit's default, so the lively world can share); the installed app's default is `off`. `/__dev/reset` goes back to `everyone` |
| `/__dev/state` | the world, hidden rules included, and the share replies still up (dev only) |

To see the UTC day turn under an open page, open it, then
`/__dev/clock?advance=36000000` (ten hours on from 14:20) and tap something:
the next answer is of the next day.

The routes mirror `src/server/routes/api.ts` (eat and call take the day
and flush the page shows, share the day and the line it printed;
`/api/forget`; an empty body is absent, one
that is not JSON is a 400 before the game is asked); if that file changes
shape, change `serve.ts` with it.

Outside Reddit there is nobody to ask for the player's leave to post, so
`canPostAsYou` in `src/client/platform.ts` answers true, as Reddit's own
`canRunAsUser` does on a client that reports no permission state. A page
whose `devvit` global carries an `appPermissionState` with no requested
scopes gets false instead; `shoot.ts` sets that to show a refused leave.

## shoot.ts: every state, photographed

```sh
node tools/dev/serve.ts &          # after npm run build
node tools/dev/shoot.ts            # all shots into dist/shots/
node tools/dev/shoot.ts --only plate,died --out /tmp/shots
node tools/dev/shoot.ts --size 320x568      # every shot at one size instead of its own
```

At 320 wide, narrower than any phone the brief names, only `cracked` is in
the regular set. `--size 320x640` over everything still prints audit lines:
the four small figures beside the chewed one are 39px wide, and a crowded
end card scrolls inside itself by up to 70px.

It drives headless Chrome (`/Applications/Google Chrome.app`, through
`puppeteer-core`, no browser download) through real flows: it taps the
figures, eats a mushroom it knows to be safe or deadly (it reads the hidden
rule from `/__dev/state`), fills the Form of Assertion, shares, opens the
life list and the Field Guide. Phone sizes are emulated with `setViewport`
(headless Chrome will not lay out a window under 500px wide, but an emulated
viewport is fine). Each shot gets a fresh browser context and a reset world.
It prints each page's console errors (every failed resource counts, except
the seeded avatars, see below) and exits non-zero if any shot failed or
logged one. After each shot it also audits the page, as the reference's
`audit.sh` did, and prints what it finds: sideways scroll, a visible button
under 44 by 44, a button whose whole 44px does not take a tap (probed with
`elementFromPoint` inside its top and bottom edge, where nothing clips it),
an end card or field-guide page that scrolls inside itself, a Log squeezed
under 75px, print under 15px or handwriting under 17px. The shots are only
done when it prints no audit line.

Avatars in the seed name `https://avatars.invalid/...` (the server keeps
only https URLs, and `.invalid` never resolves): the shooter answers those
requests from `/__dev/avatar`, so no shot reaches the internet. Opened by
hand, they fail to load and the client draws no face, as it does for a
forager without one. The harness answers `/favicon.ico` with 204.

Shots, as `<state>-<w>x<h>.png`: the feed card (`inline`, `inline-old`) at
288, 320, 390, 720 and 880 by 512; `cracked` also at 320x640 (its long
primary label must wrap there); `cracked`, `plate`, `selected`, `log`,
`chew`, `lived`, `died`, `call`, `call-ok`, `end`, `end-dead`, `done`,
`guest-end` at 360x640, 390x844, 430x932 and 900x640; `loading`, `retry`,
`call-empty`, `call-eat-first`, `end-called`, `lifelist`, `fieldguide`,
`chewing-cracked`, `chewing-cracked-end`, `guest`, `past` at 390x844 (some
also at 360x640 or 900x640). Then the states around the edges:

| shot | what it shows |
| --- | --- |
| `guest-end` | a guest's practice plate over: the practice rule told in print, and the invitation to log in |
| `share-not-as-you` | the share refused because Reddit posted it under the app's name (the line is worded to be true also when the server, cooling off, did not try) |
| `midnight` | the UTC day turned while the plate was open: the next tap lands on what a first visit to the (now earlier) post sees |
| `midnight-today` | ...and its Forage button deals the new day's hand |
| `midnight-guest` | a guest over midnight: the stale token is dropped (the shot fails if it is kept) and a new practice plate dealt |
| `end-right-cracked` | a right call, then the flush cracked by others: the account still says how many theories stood |
| `wrong-call` | a wrong call (on a fresh flush, so it cannot crack it) and the keeper's remark under it in the Log |
| `self-cracked`, `self-cracked-end` | the player's own bite cracked the flush, then a reload: the page still says whose tasting it was |
| `long-name`, `long-name-called` | Reddit's longest name (20 characters) in the Log and on the account |
| `share-preview` | before the tap: the exact line Share would post, its figures in a plain lining face, and "as u/name, under the pinned comment" |
| `share-hidden` | sharing switched off for this viewer: no Share and no line (the shot fails if either shows) |
| `share-off` | switched off between the page's read and the tap: the server answers `off`, nothing is posted |
| `share-no-consent` | Reddit has not given the game leave to post for the player: nothing is sent (the shot fails if a share request goes out), the line says leave can be given in the Reddit account settings, and Try again is offered with the line still printed |
| `share-failed` | the share could not reach the patch: Try again is offered, with the line and the name still printed above it (the shot fails if they are not) |
| `stale-share-line` | the page's share names a line the server no longer writes (the shooter changes `shown` on its way out, as when another window ate since): refused as stale, nothing posted, the account lands again with the line as it stands |
| `stale-share` | the account left open over midnight, then Share: refused as stale, nothing posted, and the page lands on what a first visit sees |
| `stale-eat` | the page's eat names a flush the sitting is not on (the shooter changes the request on its way out): refused as stale, the plate says the patch had moved on |
| `forget-ask`, `forget-done` | "Take my name out of the Log" under the life list: the one line that asks, then what was done; the Log signs "a forager" after (the shot fails if the name is still there) |
| `privacy` | "How your name is used", from the end card's row of links |

The reference to compare with is `proto/ui/final/shots/`.
