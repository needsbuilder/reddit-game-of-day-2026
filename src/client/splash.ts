// The feed card (the post's inline view). It draws from the post's own
// postData at once, before any fetch, then reads the live patch for the
// tally and the latest fates. One button, "Forage", opens the game. Kept
// light: no React, nothing of the expanded page.

import './styles/base.css';
import './styles/card.css';

import { parsePostCard } from '../shared/api.ts';
import type { PatchState } from '../shared/api.ts';
import { dayGuide, getPatch } from './api.ts';
import { bareCardHtml, cardHtml, followCache, mountCard } from './card.ts';
import { openGame, postData } from './platform.ts';
import { SORTS_SVG } from './ui/print.ts';
import { cardFromPost, cardWithState, pastResultOf } from './view/model.ts';
import type { PastResult } from './view/model.ts';

const card = parsePostCard(postData());
const todayUtc = new Date().toISOString().slice(0, 10);

let state: PatchState | null = null;
let past: PastResult | null = null;
let asked = false;
/** The live patch could not be read, even after trying again. */
let unread = false;

const sorts = document.createElement('div');
sorts.innerHTML = SORTS_SVG;
document.body.prepend(sorts);

const root = document.getElementById('root');

// Synchronous in the click: Reddit refuses an expanded view asked for later.
const forage = (event: MouseEvent): void => openGame(event);

const draw = (): void => {
  if (root === null) return;
  if (card === null && state === null) {
    mountCard(root, bareCardHtml(), forage);
    return;
  }
  const base = card === null ? null : { ...cardFromPost(card), unread };
  const view = state === null ? base : cardWithState(base, state);
  if (view === null) return;
  const isOld =
    card !== null &&
    (state === null ? card.date < todayUtc : card.day !== state.today.day);
  mountCard(root, cardHtml(view, past, isOld), forage);
};

// An earlier day's result: asked for at once when the post's date says it
// is old, or as soon as the live patch says so.
const askPast = (): void => {
  if (asked || card === null) return;
  asked = true;
  void dayGuide(card.day).then((answer) => {
    if (!answer.ok) return;
    past = pastResultOf(card.plate, answer.guide);
    draw();
  });
};

draw();
if (root !== null) followCache(root);
if (card !== null && card.date < todayUtc) askPast();
// The live tally, tried three times in all before the card says it could
// not be read. The Forage button works without it. One read at a time.
let reading = false;
const readPatch = async (): Promise<void> => {
  if (reading) return;
  reading = true;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => {
          setTimeout(resolve, 1500 * attempt);
        });
      }
      const answer = await getPatch();
      if (answer.ok) {
        state = answer.state;
        unread = false;
        if (card !== null && card.day !== answer.state.today.day) askPast();
        draw();
        return;
      }
    }
    // A card that has shown the live patch keeps it rather than say it
    // could not be read: it is only a little behind.
    if (state === null) {
      unread = true;
      draw();
    }
  } finally {
    reading = false;
  }
};
void readPatch();

// Back from the game, another tab or the app in the background: the patch
// has likely moved on, so the card reads it again.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void readPatch();
});
