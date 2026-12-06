// Verdicts: turning what a forager did into the Log entry that records it.
// Server-only; this is where the hidden rule is consulted. The same two
// functions judge players, old-timers and the simulator's bots.
//
// Neither function decides whether the action is allowed. Ask checkTasting or
// checkCall (sitting.ts) first; whatever slips past them in a race is voided
// by the fold when the Log is next read.

import type { CallEntry, EatEntry, Who } from '../../shared/log.ts';
import { copyRule, ruleKills } from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import type { Fold } from './fold.ts';
import { callPay, eatPay } from './scoring.ts';
import { sameKillSet } from './theories.ts';

// Only what a Log row may carry. A caller may hand in something wider (an
// OldTimer with its bio, a user record with an avatar); stored as given, the
// row would be rejected by parseLogEntry on the way back and drop out of
// every fold.
const cleanWho = (who: Who): Who =>
  who.oldTimer === true
    ? { uid: who.uid, name: who.name, oldTimer: true }
    : { uid: who.uid, name: who.name };

const refuseContradicted = (before: Fold): void => {
  if (before.contradicted) {
    throw new Error('this Log contradicts itself; nothing can be judged');
  }
};

/**
 * Judge a tasting. `before` is the fold of the Log as it stood before this
 * entry. The entry's pay is what the bite banks: the species' pay if the
 * forager lived, 0 if not. Throws on a contradicted fold.
 */
export const judgeTasting = (args: {
  rule: Rule;
  before: Fold;
  seq: number;
  who: Who;
  species: number;
  ts: number;
}): EatEntry => {
  refuseContradicted(args.before);
  const died = ruleKills(args.rule, args.species);
  return {
    seq: args.seq,
    kind: 'eat',
    who: cleanWho(args.who),
    species: args.species,
    fate: died ? 'died' : 'lived',
    pay: died ? 0 : eatPay(args.species, args.before.standing),
    ts: args.ts,
  };
};

/**
 * Judge a Call it. Correct means the guess kills exactly the species the
 * hidden rule kills, however it is phrased. A correct call's entry does not
 * carry the rule; a wrong call's entry carries a copy of the guess, to be
 * shown struck through. pay is 5 + 3 x ceil(log2(standing)) for a correct
 * call, else 0. What a wrong call costs (half the caller's bank) is not on
 * the row: the fold takes it, and sittingOf(fold, uid).lost says how much.
 *
 * Throws when `before` is cracked: the rule is on the field-guide page by
 * then, and a call would be five points for copying it out. Throws on a
 * contradicted fold too.
 */
export const judgeCall = (args: {
  rule: Rule;
  before: Fold;
  seq: number;
  who: Who;
  guess: Rule;
  ts: number;
}): { entry: CallEntry; pay: number } => {
  refuseContradicted(args.before);
  if (args.before.cracked) {
    throw new Error('this flush is cracked; it takes no more calls');
  }
  const standing = args.before.standing.count;
  const { seq, ts } = args;
  const who = cleanWho(args.who);
  if (
    args.guess.tier === args.rule.tier &&
    sameKillSet(args.guess, args.rule)
  ) {
    return {
      entry: { seq, kind: 'call', who, correct: true, standing, ts },
      pay: callPay(standing),
    };
  }
  return {
    entry: {
      seq,
      kind: 'call',
      who,
      correct: false,
      standing,
      rule: copyRule(args.guess),
      ts,
    },
    pay: 0,
  };
};
