// Days and tiers. A day is an integer; day 1 is the installation's launch date
// (UTC), passed in as "YYYY-MM-DD". Nothing here reads the clock.

import type { Tier } from '../../shared/rules.ts';

const DAY_MS = 86_400_000;

const launchMs = (launch: string): number => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(launch);
  const ms = match === null ? Number.NaN : Date.parse(`${launch}T00:00:00Z`);
  // Date.parse rolls "2026-02-31" over to March; reject anything that does
  // not print back as itself.
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== launch) {
    throw new RangeError(`launch must be a UTC date as YYYY-MM-DD: ${launch}`);
  }
  return ms;
};

const dayMs = (launch: string, day: number): number => {
  if (!Number.isInteger(day) || day < 1) {
    throw new RangeError(`day must be a positive integer: ${day}`);
  }
  return launchMs(launch) + (day - 1) * DAY_MS;
};

/** The day number at an instant (epoch ms). Day 1 is the launch date, UTC. */
export const dayNumber = (launch: string, atMs: number): number =>
  Math.floor((atMs - launchMs(launch)) / DAY_MS) + 1;

/** The UTC date of a day, "YYYY-MM-DD". */
export const dateOfDay = (launch: string, day: number): string =>
  new Date(dayMs(launch, day)).toISOString().slice(0, 10);

/** The UTC weekday of a day: 0 Sunday .. 6 Saturday. */
export const weekdayOfDay = (launch: string, day: number): number =>
  new Date(dayMs(launch, day)).getUTCDay();

/** The weekly ramp: Mon-Tue tier 1, Wed-Fri tier 2, Sat-Sun tier 3. */
export const baseTier = (weekday: number): Tier => {
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
    throw new RangeError(`weekday must be 0..6: ${weekday}`);
  }
  if (weekday === 1 || weekday === 2) return 1;
  if (weekday >= 3 && weekday <= 5) return 2;
  return 3;
};

/**
 * The tier of a flush: the day's base tier for flush 1, one harder for each
 * flush cracked since, capped at 3. flushNo starts at 1.
 */
export const flushTier = (
  launch: string,
  day: number,
  flushNo: number
): Tier => {
  if (!Number.isInteger(flushNo) || flushNo < 1) {
    throw new RangeError(`flush must be a positive integer: ${flushNo}`);
  }
  const level = baseTier(weekdayOfDay(launch, day)) + flushNo - 1;
  if (level >= 3) return 3;
  return level === 2 ? 2 : 1;
};
