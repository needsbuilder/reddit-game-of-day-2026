// Mock data for the "counter and register" mock-up. Everything here would come
// from GET /api/patch in the real thing. One day, one flush, one viewer.
//
// The hidden rule of this flush is "Deadly if it is slate and has no ring."
// The real client never holds it; the mock keeps a `deadly` flag on the hand
// so that Eat it can go somewhere.

window.MOCK = {
  patch: {
    no: 14,
    date: 'Wednesday, 9th December',
    dateShort: '9 Dec.',
    tier: 2,
    form: 'Today’s rule concerns two traits, and needs both.',
    joiner: 'and',
  },

  viewer: { name: 'u/hobnail_kate', streak: 6, daysSinceDeath: 4 },

  // The six old-timers (src/shared/oldtimers.ts), with their running count of
  // deaths. Tapping a name in the Log opens the bio.
  oldTimers: {
    Ambrose: { deaths: 11, bio: 'Retired tax inspector. Has never once been wrong, by his own account, which he keeps in triplicate.' },
    Hester: { deaths: 7, bio: 'Widow of three foragers. Does not consider this a pattern.' },
    Oswin: { deaths: 9, bio: 'Curate. Says grace before each specimen and, to spare a second visit, the committal directly after.' },
    Araminta: { deaths: 6, bio: 'Botanical illustrator. Paints every mushroom before eating it, so that somebody will have learned something.' },
    'Major Thrupp': { deaths: 12, bio: 'Late of the commissariat. Maintains that a mushroom can smell hesitation and has never yet given one the chance.' },
    Wilf: { deaths: 10, bio: 'Somebody\u2019s nephew. Eats whatever Ambrose has pronounced safe, a quarter of an hour after Ambrose.' },
  },

  // The hand of five, left to right on the plate. pay = dots on the tag.
  // cap = where the cap sits in the drawing, in percent: centre x, centre y,
  // half width, half height. The bites of the chew are taken out of it; the
  // real generator knows this box for every species.
  hand: [
    { id: 383, pay: 2, deadly: false, cap: [50, 24, 30, 15] },
    { id: 1054, pay: 5, deadly: false, cap: [52, 24, 35, 11] },
    { id: 1404, pay: 3, deadly: false, cap: [50, 22, 18, 19] },
    { id: 268, pay: 4, deadly: true, cap: [47, 17, 14, 12] },
    { id: 918, pay: 3, deadly: false, cap: [52, 17, 31, 9] },
  ],

  // Three specimens printed on the feed card (from postData).
  feedSpecimens: [162, 840, 995],

  // The Log as it stands when the viewer sits down. `left` is the number of
  // theories still standing after the entry.
  log: [
    { seq: 1, kind: 'eat', who: 'Ambrose', oldTimer: true, species: 78, fate: 'lived', pay: 5, left: 148 },
    { seq: 2, kind: 'eat', who: 'Wilf', oldTimer: true, species: 78, fate: 'lived', pay: 1, left: 148 },
    { seq: 3, kind: 'eat', who: 'Hester', oldTimer: true, species: 1374, fate: 'lived', pay: 4, left: 96 },
    { seq: 4, kind: 'eat', who: 'Major Thrupp', oldTimer: true, species: 514, fate: 'died', pay: 0, left: 38,
      remark: 'Said it smelled fine. His twelfth.' },
    { seq: 5, kind: 'eat', who: 'Oswin', oldTimer: true, species: 651, fate: 'lived', pay: 3, left: 31 },
    { seq: 6, kind: 'eat', who: 'u/marrow_and_rye', species: 1083, fate: 'died', pay: 0, left: 20,
      remark: 'Read the Log and ate it anyway.' },
    { seq: 7, kind: 'call', who: 'u/marrow_and_rye', posthumous: true, correct: false, standing: 20, left: 19,
      rule: { a: { trait: 'colour', value: 3, has: true }, b: { trait: 'cap', value: 4, has: false } } },
    { seq: 8, kind: 'eat', who: 'Araminta', oldTimer: true, species: 506, fate: 'lived', pay: 2, left: 17 },
    { seq: 9, kind: 'eat', who: 'u/thistledown_gran', species: 1323, fate: 'lived', pay: 3, left: 15 },
    { seq: 10, kind: 'eat', who: 'u/notquitejam', species: 1107, fate: 'died', pay: 0, left: 14,
      remark: 'Cause of death: confidence.' },
  ],

  // What others write after the viewer has eaten (shown in #log).
  later: [
    { kind: 'eat', who: 'u/oldfenwick', species: 840, fate: 'lived', pay: 2, left: 9 },
    { kind: 'call', who: 'u/oldfenwick', correct: true, standing: 9, pay: 17, left: 9 },
  ],

  survivalLine: 'Earthy. Nutty. Not fatal.',

  // The field-guide page of this flush, once cracked.
  cracked: {
    flush: 'first',
    rule: 'Deadly if it is slate and has no ring.',
    tastings: 12,
    dead: 4,
    deadlyExample: 268,
    safeExample: 1404,
    canary: { who: 'u/marrow_and_rye', eliminated: 11 },
    calledIt: { who: 'u/oldfenwick', standing: 9 },
    sprouts: [1155, 173, 1436],
    // The flush that comes up next, one tier harder, already seeded.
    next: {
      form: 'The new rule concerns two traits, and either will do.',
      note: 'Its rule concerns two traits, and either will do.',
      log: [
        { seq: 1, kind: 'eat', who: 'Hester', oldTimer: true, species: 657, fate: 'lived', pay: 5, left: 140 },
        { seq: 2, kind: 'eat', who: 'Ambrose', oldTimer: true, species: 478, fate: 'died', pay: 0, left: 74,
          remark: 'Never once wrong, by his own account. His eleventh.' },
        { seq: 3, kind: 'eat', who: 'Oswin', oldTimer: true, species: 599, fate: 'lived', pay: 4, left: 46 },
        { seq: 4, kind: 'eat', who: 'Araminta', oldTimer: true, species: 86, fate: 'lived', pay: 3, left: 31 },
      ],
    },
  },

  // An earlier day's post, as its feed card shows it.
  oldPatch: {
    no: 11,
    date: 'Sunday, 6th December',
    result: 'Cracked in fourteen tastings, five dead.',
    rule: 'Deadly if it is spotted or has pores.',
    specimens: [
      { id: 451, fate: 'died' },
      { id: 1051, fate: 'lived' },
      { id: 344, fate: 'died' },
    ],
  },
};
