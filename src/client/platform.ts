// Every use of @devvit/web/client lives here: the post's data, the mode the
// page is in, expanding, navigating, toasts and the login prompt.
//
// Outside Reddit (the local harness in tools/dev) there is no host frame to
// talk to: `globalThis.devvit` may be missing, or present with a context
// only. Each call then falls back to something harmless, so the client can be
// developed and screenshotted locally. Nothing here knows about the harness.

import {
  context,
  getWebViewMode,
  navigateTo,
  requestExpandedMode,
  showLoginPrompt,
  showToast,
} from '@devvit/web/client';

/** Reddit is hosting this page: the entrypoint map is only ever set there. */
const hosted = (): boolean => {
  const devvit: unknown = Reflect.get(globalThis, 'devvit');
  if (typeof devvit !== 'object' || devvit === null) return false;
  const entrypoints: unknown = Reflect.get(devvit, 'entrypoints');
  return typeof entrypoints === 'object' && entrypoints !== null;
};

/** The post's postData as Reddit handed it to the page, unparsed. */
export const postData = (): unknown => context?.postData;

/** The subreddit the post is in, for "The Field Guide of r/sub". */
export const subredditName = (): string | null =>
  context?.subredditName ?? null;

/** 'inline' in the feed, 'expanded' once opened. */
export const pageMode = (): 'inline' | 'expanded' => {
  if (!hosted()) {
    return document.documentElement.dataset['entry'] === 'game'
      ? 'expanded'
      : 'inline';
  }
  try {
    return getWebViewMode();
  } catch {
    return 'inline';
  }
};

/**
 * Open the game. Must be called synchronously inside a click handler with
 * the click's native event: Reddit refuses anything else.
 */
export const openGame = (event: MouseEvent): void => {
  if (hosted()) {
    requestExpandedMode(event, 'game');
    return;
  }
  // Outside Reddit the expanded entrypoint is just the other page.
  const next = new URL('game.html', document.baseURI);
  next.search = document.location.search;
  document.location.assign(next.href);
};

/** Go to a URL on Reddit (the post's comments, a login page). */
export const goTo = (url: string): void => {
  if (hosted()) {
    navigateTo(url);
    return;
  }
  say(`Would open ${url}`);
};

/** A short message from the host, never for anything the game must say. */
export const say = (text: string): void => {
  if (hosted()) {
    showToast(text);
    return;
  }
  console.info(`[toast] ${text}`);
};

/** Ask a logged-out visitor to log in. Reloads the page on Reddit. */
export const askToLogIn = (): void => {
  if (hosted()) {
    showLoginPrompt();
    return;
  }
  say('Would ask you to log in');
};
