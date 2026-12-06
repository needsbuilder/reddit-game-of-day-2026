// The share switch: whether this viewer may share at all, from the app's
// global settings (devvit.json settings.global; records.ts, ShareSwitch).
// Read only when everything else about the Share button already says yes,
// so a poll that cannot share costs no call to Reddit.

import { describeError } from './errors.ts';
import type { Deps } from './patch.ts';
import { parseShareSwitch, shareSwitchedOn } from './records.ts';

/** May this player share, by the switch? Settings that cannot be read say no. */
export const shareSwitchOn = async (
  deps: Pick<Deps, 'reddit'>,
  name: string
): Promise<boolean> => {
  try {
    const sw = parseShareSwitch(await deps.reddit.appSettings());
    return shareSwitchedOn(sw, name);
  } catch (error) {
    console.error(
      `[share] the app settings could not be read, sharing is off: ${describeError(error)}`
    );
    return false;
  }
};
