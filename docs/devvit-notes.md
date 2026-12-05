# Devvit notes (verified 2026-12-06)

Source of truth: `.d.ts` and `.js` in `node_modules/@devvit/*` at **0.15.4**, cross-checked with
https://developers.reddit.com/docs/llms.txt pages. Installed types win.
Tags: `[DIFF]` = docs disagree with installed code. `UNVERIFIED` = not provable from types or docs.

Imports: server `@devvit/web/server`, client `@devvit/web/client`, shared types `@devvit/web/shared`.
`AGENTS.md` mentions tRPC, but the applied template has none: Hono routes plus plain `fetch`.

## 1. devvit.json

Schema: https://developers.reddit.com/schema/config-file.v1.json (byte-identical to
`node_modules/@devvit/shared-types/schemas/config-file.v1.json`). `additionalProperties: false` everywhere.

Top-level keys (verbatim): `$schema, ad, additionalSourceRoots, blocks, dev, featureConfig, forms,
marketingAssets, media, menu, name, payments, permissions, post, scheduler, scripts, server, settings,
sourceIgnores, triggers`. Required: `name` (`^[a-z][a-z0-9-]*$`, 3-20) and one of `post|server|blocks`.
`triggers` requires `server`.

| Key | Sub-keys (verbatim) |
| --- | --- |
| `post` | `dir` (default `public`), `entrypoints` (must contain `default`; reserved `_gameplay`, `_creation`, `_direct_launch`) |
| entrypoint | `entry`, `height` (`short\|regular\|tall`, default `tall`), `inline` (deprecated no-op), `styles` {`backgroundColor`, `backgroundColorDark` (`#RRGGBBAA`), `height` (name or int 72-512), `shareImageUrl`} |
| `server` | `dir` (default `dist/server`), `entry` (default `index.js`), `externalEndpoints` |
| `permissions` | `http` {`enable`,`domains`}, `media`, `journeys`, `payments`, `realtime`, `blob`, `redis`, `chromeless`, `reddit` (bool or {`enable`,`scope`,`asUser`}), `canBypassLinkInterstitial`, `hideUserFromContext` |
| `triggers` | `onAppInstall, onAppUpgrade, onAutomoderatorFilterComment, onAutomoderatorFilterPost, onCommentCreate, onCommentDelete, onCommentReport, onCommentSubmit, onCommentUpdate, onMentionInCommentCreate, onModAction, onModMail, onPostCreate, onPostDelete, onPostFlairUpdate, onPostNsfwUpdate, onPostReport, onPostSpoilerUpdate, onPostSubmit, onPostUpdate` |
| `menu.items[]` | `label`*, `location`* (`comment\|post\|subreddit` or array), `endpoint`*, `description`, `forUserType` (`moderator` default, `user`), `postFilter` (`none\|currentApp`) |
| `scheduler.tasks.<name>` | endpoint string, or {`endpoint`}, or {`endpoint`,`cron`,`data`} |
| other | `forms.<name>` endpoint, `dev.subreddit`, `scripts.dev\|build`, `media.dir`, `marketingAssets.icon`, `settings.global\|subreddit` |

Every endpoint in menu, forms, triggers, scheduler must match `^/internal/.+`. Reddit POSTs JSON and expects JSON back.

What we need:

```json
{
  "$schema": "https://developers.reddit.com/schema/config-file.v1.json",
  "name": "probably-edible",
  "post": {
    "dir": "dist/client",
    "entrypoints": {
      "default": { "entry": "splash.html", "height": "tall" },
      "game": { "entry": "game.html" }
    }
  },
  "server": { "dir": "dist/server", "entry": "index.cjs" },
  "permissions": { "redis": true, "realtime": true, "reddit": { "enable": true, "asUser": ["SUBMIT_COMMENT"] } },
  "menu": {
    "items": [
      { "label": "Open today's patch", "location": "subreddit", "forUserType": "moderator", "endpoint": "/internal/menu/post-create" }
    ]
  },
  "triggers": {
    "onAppInstall": "/internal/triggers/on-app-install",
    "onAppUpgrade": "/internal/triggers/on-app-upgrade",
    "onPostDelete": "/internal/triggers/on-post-delete",
    "onCommentDelete": "/internal/triggers/on-comment-delete"
  },
  "scheduler": {
    "tasks": {
      "daily": { "endpoint": "/internal/cron/daily", "cron": "0 0 * * *" },
      "followup": { "endpoint": "/internal/cron/followup" }
    }
  },
  "dev": { "subreddit": "your_public_test_sub" },
  "scripts": { "dev": "vite build --watch", "build": "vite build" }
}
```

- Entrypoints: every entrypoint renders inline when it is the post's `entry`; any entrypoint can be opened expanded
  with `requestExpandedMode(event, name)`. The template's `"inline": true` does nothing.
- Height: `tall` = 512px, `regular` = 320px (docs), `short` px UNVERIFIED. Width about 288-880px. Set per entrypoint in
  devvit.json, or per post with `styles` on `submitCustomPost` / `post.setCustomPostStyles`.
  `[DIFF]` docs list only `regular|tall`; schema also has `short` and experimental `styles.height`.
- Permission defaults when `post` exists: `redis` and `reddit` are auto-enabled (config-file.v1.js), `realtime` and
  `media` stay false. Menu items require redis. `http` not needed (we fetch nothing external).
- `asUser`: `[DIFF]` the schema text says "not currently in use", but `assertUserScope` throws
  `To call this API with 'runAs: "USER"', set 'permissions.reddit.asUser: [ "SUBMIT_COMMENT" ]'` without it.
- Triggers: no account-deletion trigger exists (an `AccountDelete` proto type exists, no `onAccountDelete` key).
  Delivery is at-least-once and unordered. Body types from `@devvit/web/shared`, each with a `type` discriminator:
  - `OnAppInstallRequest` / `OnAppUpgradeRequest`: `{ type; subreddit?; installer? }` (no version numbers).
  - `OnPostDeleteRequest`: `{ type: 'PostDelete'; postId: string; deletedAt?; author?; createdAt?; source; reason; subreddit? }`
  - `OnCommentDeleteRequest`: same plus `commentId: string; parentId: string`.
  - `TriggerResponse = {}`.
- Scheduler cron: 5-part UNIX cron, or 6-part with seconds. Timezone UNVERIFIED (assume UTC, confirm with a
  `* * * * *` log line in playtest). The task POSTs `TaskRequest = { name: string; data: Data }` to its endpoint, where
  `data` is the devvit.json `data` object for cron tasks. Respond with `TaskResponse = {}`. Config crons are rescheduled
  on every install and upgrade. One-off tasks must also be declared here (without `cron`).
- `dev.subreddit`: used by `devvit playtest`. Overridden by env `DEVVIT_SUBREDDIT` (also read from `.env`).

## 2. Server

`context` (per request, from headers): `subredditId: T5`, `subredditName: string`, `userId: T2 | undefined`,
`username: string | undefined`, `snoovatar: string | undefined` (experimental), `loid: string | undefined`
(experimental logged-out id), `postId: T3 | undefined`, `commentId: T1 | undefined`, `postData: JsonObject | undefined`,
`appSlug`, `appVersion`, `appName` (deprecated), `metadata`.
In trigger and cron requests expect no `userId`, `postId`, `postData` (UNVERIFIED, inferred).

Ids are branded template types. No casts: narrow with `isT1/isT2/isT3(id)` or assert with `T1(id)/T3(id)`
(all exported from `@devvit/web/shared`).

| Call | Signature | Logged-out viewer |
| --- | --- | --- |
| `reddit.submitCustomPost` | `(opts: SubredditOptions & SubmitCustomPostOptions) => Promise<Post>` | works (app account) |
| `reddit.setPostData` | `(postId: T3, postData: PostData) => Promise<void>` (replaces all) | works |
| `reddit.mergePostData` | `(postId: T3, postData: PostData) => Promise<void>` (shallow merge) | works |
| `reddit.getPostData` | `(id: T3) => Promise<PostData \| undefined>` | works |
| `reddit.getPostById` | `(id: T3) => Promise<Post>` | works |
| `reddit.submitComment` | `(options: CommentSubmissionOptions & { id: T1 \| T3 }) => Promise<Comment>` | APP works. USER needs login |
| `comment.reply` | `(opts: { text: string; runAs?: 'USER' \| 'APP' }) => Promise<Comment>` | same |
| `comment.distinguish` | `(makeSticky?: boolean) => Promise<void>` (mod action by the app account; `true` also pins) | works |
| `comment.remove` / `reddit.remove` | `(isSpam?: boolean)` / `(id: T1 \| T3, isSpam: boolean) => Promise<void>` | works (mod action) |
| `comment.delete` | `() => Promise<void>` (own comment) | works |
| `reddit.getCommentById` | `(id: T1) => Promise<Comment>` | works |
| `reddit.getCurrentUsername` | `() => Promise<string \| undefined>` (returns `context.username`, no RPC) | `undefined` |
| `reddit.getCurrentUser` | `() => Promise<User \| undefined>` | `undefined` |
| `reddit.getSnoovatarUrl` | `(username: string) => Promise<string \| undefined>` (throws if account unavailable) | works for any name |
| `reddit.getUserById` / `getUserByUsername` | `(id: T2)` / `(username: string) => Promise<User \| undefined>` | works |
| `reddit.setUserFlair` | `(options: { subredditName: string; username: string; text?; flairTemplateId?; cssClass?; textColor?; backgroundColor? }) => Promise<void>` | works (needs a username) |
| `reddit.report` | `(thing: Post \| Comment, options: { reason: string }) => Promise<JsonStatus>` | works |

`SubmitCustomPostOptions` (all fields): `title` (required), `entry?` (entrypoint key, default `'default'`), `postData?`
(JSON, 2 KB max, visible to clients), `textFallback?` (`{ text }` or `{ richtext }`, Markdown up to 40,000 chars, shown
on old.reddit and indexed), `styles?` (`backgroundColor`, `backgroundColorDark`, `height: EntrypointHeight`,
`heightPixels` 72-512, `shareImageUrl` must be on i.redd.it, `supportsChromeless`), `userGeneratedContent?`
(`{ text; imageUrls? }`, required when `runAs: 'USER'`), `runAs?` (`'USER' | 'APP'`, default APP), `subredditName?`
(default current), `sendreplies?`, `nsfw?`, `spoiler?`, `flairId?`, `flairText?`.
`[DIFF]` `splash` / loading-screen options no longer exist in the type (docs page "Splash Screens" still shows them);
the first screen is the inline entrypoint HTML. `[DIFF]` docs pass `height: "TALL"`; the type is the numeric enum
`EntrypointHeight` (`REGULAR = 1, TALL = 2, SHORT = 3`). `[DIFF]` docs mention `post.setShareImageUrl()` and a top-level
`shareImageUrl` option; neither exists, use `styles.shareImageUrl`.

```ts
import { EntrypointHeight, reddit, redis } from '@devvit/web/server';
import type { JsonObject } from '@devvit/web/shared';

export const createDailyPost = async (day: string, title: string, postData: JsonObject) => {
  // Claim first: cron and triggers can fire twice.
  if ((await redis.hSetNX('days', day, 'pending')) === 0) return undefined;
  try {
    const post = await reddit.submitCustomPost({
      title,
      entry: 'default',
      postData,
      textFallback: { text: 'A daily deduction game. Open on new Reddit or the app to play.' },
      styles: { height: EntrypointHeight.TALL, backgroundColor: '#F3EDE0FF', backgroundColorDark: '#1C1A17FF' },
    });
    const pinned = await reddit.submitComment({
      id: post.id,
      text: 'Theories go here. Spoiler-tag anything you are sure of.',
    });
    await pinned.distinguish(true); // distinguish + sticky
    await redis.hSet('days', { [day]: post.id });
    await redis.hSet(`post:${post.id}`, { day, pinned: pinned.id });
    return post;
  } catch (error) {
    await redis.hDel('days', [day]);
    throw error;
  }
};
```

```ts
import { context, reddit, redis } from '@devvit/web/server';
import { isT1 } from '@devvit/web/shared';

// POST /api/share. Only ever called from the separate share button.
export const shareScore = async (line: string, note: string) => {
  const { postId, userId } = context;
  if (!postId || !userId) return 'login-required';
  const own = note.trim();
  if (own) {
    // With the player's own sentence a top-level comment is allowed.
    await reddit.submitComment({ id: postId, text: `${line}\n\n${own}`, runAs: 'USER' });
    return 'ok';
  }
  // Score-only must be a reply under the pinned app comment.
  const pinned = await redis.hGet(`post:${postId}`, 'pinned');
  if (!isT1(pinned)) return 'no-thread';
  await reddit.submitComment({ id: pinned, text: line, runAs: 'USER' });
  return 'ok';
};
```

Server runtime: stateless and serverless. 30 s per request, 4 MB request, 10 MB response. No `fs`, no native modules,
no websockets or streaming, no long-lived timers. One CommonJS bundle (`dist/server/index.cjs`, built by the Vite plugin).
Client-callable routes must start with `/api/`. `/internal/` is only reachable by Reddit.

## 3. Redis

`import { redis } from '@devvit/web/server'`. Values are strings. Namespace is per installation (app x subreddit):
another subreddit's install cannot see these keys. `redis.global` exists in the types but is undocumented: do not use.

| Method | Signature |
| --- | --- |
| `get` | `(key) => Promise<string \| undefined>` |
| `set` | `(key, value, options?: { nx?: boolean; xx?: boolean; expiration?: Date }) => Promise<string>` |
| `del` | `(...keys: string[]) => Promise<void>` |
| `exists` | `(...keys: string[]) => Promise<number>` |
| `incrBy` | `(key, value: number) => Promise<number>` |
| `mGet` / `mSet` | `(keys: string[]) => Promise<(string \| null)[]>` / `(kv: { [key: string]: string }) => Promise<void>` |
| `expire` / `expireTime` | `(key, seconds: number) => Promise<void>` / `(key) => Promise<number>` |
| `type`, `rename`, `strLen`, `getRange`, `setRange`, `getBuffer` | as in Redis |
| `hSet` | `(key, fieldValues: { [field: string]: string }) => Promise<number>` |
| `hSetNX` | `(key, field, value) => Promise<number>` (1 = set, 0 = existed) |
| `hGet` | `(key, field) => Promise<string \| undefined>` |
| `hMGet` | `(key, fields: string[]) => Promise<(string \| null)[]>` |
| `hGetAll` | `(key) => Promise<Record<string, string>>` |
| `hDel` | `(key, fields: string[]) => Promise<number>` |
| `hIncrBy` | `(key, field, value: number) => Promise<number>` |
| `hLen` / `hKeys` | `(key) => Promise<number>` / `(key) => Promise<string[]>` |
| `hScan` | `(key, cursor: number, pattern?, count?) => Promise<{ cursor: number; fieldValues: { field; value }[] }>` |
| `zAdd` | `(key, ...members: { member: string; score: number }[]) => Promise<number>` |
| `zRange` | `(key, start: number \| string, stop: number \| string, options?: { by: 'score' \| 'lex' \| 'rank'; reverse?: boolean; limit?: { offset: number; count: number } }) => Promise<{ member: string; score: number }[]>` |
| `zScore` / `zRank` | `(key, member) => Promise<number \| undefined>` |
| `zIncrBy` | `(key, member, value: number) => Promise<number>` |
| `zCard` | `(key) => Promise<number>` |
| `zRem` | `(key, members: string[]) => Promise<number>` |
| `zRemRangeByRank` / `ByScore` / `ByLex`, `zScan` | as in Redis |
| `bitfield` | `(key, ...cmds) => Promise<number[]>`, cmds are flat tuples: `'get', enc, offset` / `'set', enc, offset, value` / `'incrBy', enc, offset, n` / `'overflow', 'wrap' \| 'sat' \| 'fail'` |
| `watch` | `(...keys: string[]) => Promise<TxClientLike>` then `multi()`, queued commands, `exec(): Promise<any[]>`, `discard()`, `unwatch()` |

```ts
const seq = await redis.incrBy(`log:${day}:${flush}:seq`, 1);
await redis.hSet(`log:${day}:${flush}`, { [String(seq)]: JSON.stringify(entry) });
await redis.expire(`user:${userId}:${day}`, 30 * 24 * 60 * 60);
const top = await redis.zRange(`board:${day}`, 0, 9, { by: 'rank', reverse: true });
const [played] = await redis.bitfield(`streak:${userId}:${year}`, 'set', 'u1', dayOfYear, 1);
```

Gotchas (from RedisClient.js):
- `zRange` with no options is by rank. `options.by` is required once you pass options. `limit` throws unless `by` is
  `score` or `lex`. By score/lex returns at most 1000 per call.
- `hMGet` turns empty-string values into `null`, and docs mark it "may be disabled for your app (allowlisted)".
  Prefer `hGetAll` or `hGet`.
- `set` with `expiration` rounds to whole seconds, minimum 1. With `nx` on an existing key the test mock returns `''`
  (production return UNVERIFIED). Use `hSetNX` for guards.
- Transaction methods return `this`, not values. `[DIFF]` the docs example reads `await txn.get(key)` as a value; it
  is the client. Read with `redis.get` after `watch`, then `multi` ... `exec`. Not on the tx client: `bitfield`,
  `exists`, `rename`, `getBuffer`. Always `unwatch()` or `discard()` on early exit.
- Do NOT exist: `keys`/`scan` (no key listing at all), lists (`lPush`...), plain sets (`sAdd`...), pub/sub, Lua,
  pipelining, `incr`/`decr`, `ttl`, `hExists`, `setNX`, `zRevRange`, `zRangeByScore`, `zCount`, `getDel`, `append`.
  Use a same-score sorted set for a set, a timestamp-score sorted set for a queue.
- Limits: 5 MB per request, 100 MB storage per installation while unpublished (5 GB published), 40,000 commands/s,
  transactions 5 s exec timeout and 20 concurrent (docs also say 30 in prose). Writes can fail at quota: catch them.

## 4. Client

`@devvit/web/client` exports: `context`, `requestExpandedMode`, `exitExpandedMode`, `getWebViewMode`, `navigateTo`,
`navigateToPost`, `showToast`, `showForm`, `showLoginPrompt`, `showShareSheet`, `getShareData`, `canRunAsUser`,
`connectRealtime`, `disconnectRealtime`, `isRealtimeConnected`, `getAdPayload`, plus deprecated
`addWebViewModeListener` / `removeWebViewModeListener`.

`context` (sync, available at module load): `postId`, `postData`, `userId`, `username`, `snoovatar`, `loid`, `appSlug`,
`appVersion`, `subredditId: T5 | undefined`, `subredditName: string | undefined`, `commentId`,
`client: { name: 'ANDROID' | 'IOS'; version } | undefined` (native apps only), `postAuthorId` (experimental).
Logged out: `userId`, `username`, `snoovatar` are `undefined`; everything else is present.

```ts
requestExpandedMode(event: MouseEvent, entry: string, options?: { title?: string }): void
exitExpandedMode(event: MouseEvent): void                 // throws if already inline
getWebViewMode(): 'inline' | 'expanded'
navigateTo(url: string | { url: string; permalink?: string }): void
navigateToPost(postId: T3, options?: { title?: string; presentation?: 'expanded' }): void
showToast(text: string): void
showToast(toast: { text: string; appearance?: 'neutral' | 'success' }): void
showForm(form: Form): Promise<{ action: 'CANCELED' } | { action: 'SUBMITTED'; values: ... }>
showLoginPrompt(): void                                   // login reloads the page, in-memory state is lost
showShareSheet(opts: { data?: string; title?: string; text?: string; post?: T3 }): Promise<void>   // data <= 1024 chars
getShareData(): string | undefined
canRunAsUser(event: Event): Promise<boolean>              // experimental consent check for runAs USER
```

```tsx
import { context, requestExpandedMode } from '@devvit/web/client';

export const ForageButton = () => (
  <button onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}>Forage</button>
);
const day = context.postData?.day;          // JsonValue | undefined: narrow with typeof, never cast
const patchDay = typeof day === 'string' ? day : undefined;
const res = await fetch('/api/patch');      // same-origin fetch gets the auth token injected
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const state: PatchResponse = await res.json();
```

- `requestExpandedMode` and `exitExpandedMode` throw `Untrusted event` unless `event.isTrusted && event.type === 'click'`.
  Pass `e.nativeEvent` synchronously inside the click handler (no `await` before it, no `pointerdown`).
- Inline and expanded are separate documents (`splash.html`, `game.html`): no shared memory. Share via server,
  `postData`, or `localStorage`. Detect return to inline with `window.addEventListener('focus', ...)`.
- `[DIFF]` docs show `showForm({ form: {...} })` returning values directly; installed signature is above.
- `postData` on the client is a snapshot from load. `setPostData` does not re-render: fetch live state.
- CSP: the webview can only call its own origin. No external fetch, fonts, images, or scripts: bundle everything.
- `localStorage` is lost on every app version (the iframe URL changes). Guest state does not survive an upgrade.
- No `window.alert`, no inline `<script>`, no `window.location` navigation (use `navigateTo`). External
  `navigateTo` shows a confirmation dialog.
- Viewport, safe areas, resize: no Devvit API or doc guidance exists. Use plain CSS and `resize`. Whether
  `env(safe-area-inset-*)` is populated in expanded mobile is UNVERIFIED: pad defensively and test on device.
  Theme: use `prefers-color-scheme`. The UI Simulator (owner + mod view) toggles mobile/desktop/fullscreen and dark.

## 5. Realtime

```ts
// devvit.json: "permissions": { "realtime": true }
import { realtime } from '@devvit/web/server';
await realtime.send(`log_${postId}`, entry);              // send<Msg extends JsonValue>(channel, msg): Promise<void>

import { connectRealtime, disconnectRealtime } from '@devvit/web/client';
connectRealtime<LogEntry>({ channel: `log_${postId}`, onMessage: (entry) => append(entry) });   // sync, returns Connection
disconnectRealtime(`log_${postId}`);
```

Channel names must match `[a-zA-Z0-9_]+` (client throws otherwise; `[DIFF]` docs only forbid `:`). Server-to-client
only. Limits (FAQ): 1 MB per message, 100 messages/s per installation. Treat as best effort and refetch on reconnect.

## 6. Scheduler from code

```ts
import { Hono } from 'hono';
import { scheduler } from '@devvit/web/server';
import type { TaskRequest, TaskResponse } from '@devvit/web/server';
const jobId = await scheduler.runJob({ name: 'followup', data: { day }, runAt: new Date(Date.now() + 60_000) });
await scheduler.cancelJob(jobId);
export const cron = new Hono(); // mount with internal.route('/cron', cron)
cron.post('/followup', async (c) => {
  const { data } = await c.req.json<TaskRequest<{ day: string }>>();
  console.log(`followup for ${data.day}`);
  return c.json<TaskResponse>({});
});
```

- `runJob(job: { name: string; data?: T; runAt: Date } | { name: string; data?: T; cron: string }): Promise<string>`.
  `name` must be a key in `scheduler.tasks`. `[DIFF]` docs pass an `id` field; an inline `id` is a type error and the
  platform assigns the id (the return value).
- `listJobs(managers?: ScheduledActionManager[])`: pass `[ScheduledActionManager.USER]` for code-created jobs.
- Limits per installation: 10 live recurring jobs, 60 `runJob` calls/min, 60 deliveries/min. Code-created cron jobs
  survive upgrades until cancelled: check `listJobs` before creating another.

## 7. CLI (0.15.4)

| Command | Notes |
| --- | --- |
| `npx devvit init` | Registers the app via browser (developers.reddit.com/new). Required once before anything else. May rewrite `name` in devvit.json. |
| `npx devvit playtest [sub] [--connect]` | Runs `scripts.dev`, uploads a prerelease (`0.0.1.6` style) on each save, installs it, streams server logs. |
| `npx devvit upload [--bump major\|minor\|patch\|prerelease \| --version x.y.z]` | Runs `scripts.build`, creates a private version (patch bump by default). Installable only on subs under 200 members. |
| `npx devvit install <sub> [app][@version]` | Install or roll back to an uploaded version (default latest). You must moderate the sub. |
| `npx devvit logs <sub> [app] [--since 1d] [--show-timestamps] [-j]` | Streams server `console.*`. Keeps 5,000 lines or 7 days. |
| `npx devvit settings list` / `settings set <key>` | Global app settings and secrets declared in `settings.global`. Needs one install first. Not needed for us. |
| `npx devvit publish [--public]` | Submits a version for review (unlisted by default). Needs a real README.md. |
| `npx devvit view [app][@version]`, `list installs [sub]`, `uninstall <sub>`, `whoami` | Inspection. |

- **`npx devvit view probably-edible` currently answers "App probably-edible is not found"** for the logged-in
  account: `devvit init` has not been run for this name yet. Playtest and upload both stop with "run npx devvit init".
- Playtest subreddit resolution (project.js): env `DEVVIT_SUBREDDIT` > CLI argument > `dev.subreddit` > the app's
  stored default > auto-created `r/<app-name>_dev`. `[DIFF]` docs put the argument first. The auto-created sub is
  **private**; the contest needs a public one, so create a public sub (under 200 members) and set `dev.subreddit`.
- Open the post: the CLI prints `https://www.reddit.com/r/<sub>/`. Create a post with the mod menu item (subreddit
  "..." menu) or via `onAppInstall`. Client `console.*` reaches the terminal only with `--connect` and the URL
  `?playtest=<app-name>` (`[DIFF]` docs say the query param alone is enough).
- Ctrl+C leaves the last playtest version installed. `devvit install <sub>` reverts to the latest uploaded version.
- Each playtest save changes the installed version: `onAppUpgrade` fires and config crons are rescheduled, so
  upgrade handlers must be idempotent and must not create posts. `onAppInstall` fires only on a fresh install.
- Unapproved versions install only on subs under 200 members. Whether judges can open
  `developers.reddit.com/apps/probably-edible` for a private (uploaded, unpublished) app is UNVERIFIED.

## 8. Sharp edges for this hackathon

Inline (the feed card):
- Tap and click only. Rejected: `preventDefault()` on `wheel`/`touchmove`/pointer gestures, `touch-action: none` or
  `overscroll-behavior: none` on `html`/`body`/root/full-surface canvas, `overflow: auto|scroll` inside the post,
  content that needs scrolling inside the webview, key handlers that block arrows/space/PageUp/PageDown.
- Allowed pattern: root `overflow: hidden; overscroll-behavior: auto; touch-action: pan-y;`.
- Initial content under 1 s, Lighthouse mobile score above 80, works from 288px wide. Keep `splash.tsx` light.
- Expanded mode only from an explicit, clearly labeled user click. No auto-expand, no auto-close.
- Audio only after interaction, a mute button, mute on `visibilitychange`.

First screen: games must ship a custom first screen (launch guide; ours is the inline card). A missing, empty, vague
or default-template `README.md` in the app root is rejected (Devvit Rules).

Comments on behalf of users:
- `runAs: 'USER'` on an unapproved or playtest version posts **from the app account** unless the actor is the app
  owner. Judges and other testers will see share replies authored by `u/probably-edible`. Word the reply so it still
  reads correctly, and test with a second account.
- Must be an explicit, separate button that says the comment is posted as the player. Never automatic, never
  combined with Play again/Continue/Subscribe, never required to progress.
- Score-only comments must be replies to one stickied app comment per post. A top-level comment is allowed only when
  the player adds their own text. Score comments from the app account, or automatic ones, are rejected.
- Guard on `context.userId`: logged-out players cannot comment (exact failure mode UNVERIFIED). Use
  `showLoginPrompt()` at the end card only, never mid-sitting.
- App-account auto-comments should start discussion, not ping progress. One pinned prompt per day is fine.

User content and deletion (Devvit Rules):
- Text or images typed by users and shown in the app need reportable attribution (a Reddit post or comment as the
  user). Free-form in-app text is discouraged: keep Call it to chips, and do not render the share sentence in The Log.
- `onPostDelete` / `onCommentDelete`: delete stored content for that id (ids and timestamps may stay).
- Account deletion: the `t2_` id and all author-identifying data (name, avatar URL, flair) must be removed from
  Redis. There is no trigger for it, so the recommended route is expiry within 30 days on everything that stores
  identity. That includes The Log hashes (`uid`, `name`) and honours on past field-guide pages, not only per-user day
  state. Anonymize or expire Log entries at 30 days, and resolve Snoovatar URLs at read time instead of storing them.
- Users must be able to remove their own content and report other users' content. Log entries are not Reddit things,
  so `reddit.report` does not apply: build an in-app report that hides the entry and records it for mods.

Other rejection risks:
- Reddit IP: the template ships `public/snoo.png` and renders it in `splash.tsx` and `game.tsx`. Remove Snoo and the
  word Reddit from name and branding. No third-party logos, no clones, and the listing must describe the app accurately.
- No links out to other platforms or app versions: delete the template footer links (docs, r/Devvit, Discord).
- Dangerous-activity optics: keep the "do not eat real mushrooms" footer visible.
- No external fetch or LLM use without approval, terms and a privacy policy. We use neither.
- Subscribing or flair changes on a user's behalf need an explicit opt-in action.
- Logged-out play should work (docs: do not gate the core loop behind login; prompt at natural stopping points).
- Old Reddit and third-party clients only see `textFallback`: set it on every post.

## UNVERIFIED summary

1. Cron timezone (assumed UTC). 2. Pixel height of `short`. 3. `context` contents inside trigger, cron and menu
requests. 4. Return value of `redis.set(..., { nx: true })` on an existing key in production. 5. Error shape of
`runAs: 'USER'` for a logged-out viewer. 6. `env(safe-area-inset-*)` behaviour in expanded mobile webviews.
7. Whether scheduler deliveries can duplicate (triggers can). 8. Public visibility of the
`developers.reddit.com/apps/{app}` page for an unpublished app. 9. How fresh `context.postData` is on the server
after `setPostData` during an open session (key game state by `postId` in Redis instead). 10. Nothing here was run
against Reddit: all snippets type-check against the installed 0.15.4 types, runtime behaviour is from reading the SDK.
