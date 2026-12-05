// The six old-timers: recurring fictional foragers who seed every flush, die
// most days and are back at the patch next morning. Shown without a u/ prefix.
// Names and bios are drafts for a human to edit.

import type { Who } from './log.ts';

export type OldTimer = { uid: string; name: string; bio: string };

export const OLD_TIMERS: readonly OldTimer[] = [
  {
    uid: 'oldtimer:ambrose',
    name: 'Ambrose',
    bio: 'Retired tax inspector. Has never once been wrong, by his own account, which he keeps in triplicate.',
  },
  {
    uid: 'oldtimer:hester',
    name: 'Hester',
    bio: 'Widow of three foragers. Does not consider this a pattern.',
  },
  {
    uid: 'oldtimer:oswin',
    name: 'Oswin',
    bio: 'Curate. Says grace before each specimen and, to spare a second visit, the committal directly after.',
  },
  {
    uid: 'oldtimer:araminta',
    name: 'Araminta',
    bio: 'Botanical illustrator. Paints every mushroom before eating it, so that somebody will have learned something.',
  },
  {
    uid: 'oldtimer:thrupp',
    name: 'Major Thrupp',
    bio: 'Late of the commissariat. Maintains that a mushroom can smell hesitation and has never yet given one the chance.',
  },
  {
    uid: 'oldtimer:wilf',
    name: 'Wilf',
    bio: "Somebody's nephew. Eats whatever Ambrose has pronounced safe, a quarter of an hour after Ambrose.",
  },
];

/** The Log identity of an old-timer. */
export const oldTimerWho = (oldTimer: OldTimer): Who => ({
  uid: oldTimer.uid,
  name: oldTimer.name,
  oldTimer: true,
});

/** Look an old-timer up by Log uid, for the bio card. */
export const oldTimerByUid = (uid: string): OldTimer | null =>
  OLD_TIMERS.find((oldTimer) => oldTimer.uid === uid) ?? null;
