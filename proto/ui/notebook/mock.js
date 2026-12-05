// Mock data for the notebook mock-up. Nothing here talks to a server.
// The shapes follow src/shared (species.ts, rules.ts, log.ts) closely enough
// that a port can swap these objects for the real viewer state.

window.MOCK = (() => {
  // --- the trait space, as in src/shared/species.ts ---------------------------
  const TRAITS = [
    { key: 'cap', label: 'cap', values: ['button', 'dome', 'flat', 'funnel', 'bell'] },
    { key: 'colour', label: 'colour', values: ['bone', 'ochre', 'madder', 'slate'] },
    { key: 'marks', label: 'markings', values: ['plain', 'spotted', 'striped', 'scaly'] },
    { key: 'stem', label: 'stem', values: ['slender', 'stout', 'crooked'] },
    { key: 'ring', label: 'ring', values: ['ringed', 'bare'] },
    { key: 'under', label: 'underside', values: ['pale gills', 'dark gills', 'pores'] },
  ];

  // rules.ts STAT: the label of a trait value in statistics and filters.
  const STAT = {
    cap: ['button cap', 'dome cap', 'flat cap', 'funnel cap', 'bell cap'],
    colour: ['bone', 'ochre', 'madder', 'slate'],
    marks: ['plain', 'spotted', 'striped', 'scaly'],
    stem: ['slender stem', 'stout stem', 'crooked stem'],
    ring: ['ringed', 'bare'],
    under: ['pale gills', 'dark gills', 'pores'],
  };

  // rules.ts SAID: what a chip says, [it is so, it is not so].
  const SAID = {
    cap: [
      ['has a button cap', 'has no button cap'],
      ['has a dome cap', 'has no dome cap'],
      ['has a flat cap', 'has no flat cap'],
      ['has a funnel cap', 'has no funnel cap'],
      ['has a bell cap', 'has no bell cap'],
    ],
    colour: [
      ['is bone', 'is not bone'],
      ['is ochre', 'is not ochre'],
      ['is madder red', 'is not madder red'],
      ['is slate', 'is not slate'],
    ],
    marks: [
      ['is plain', 'is not plain'],
      ['is spotted', 'is not spotted'],
      ['is striped', 'is not striped'],
      ['is scaly', 'is not scaly'],
    ],
    stem: [
      ['has a slender stem', 'has no slender stem'],
      ['has a stout stem', 'has no stout stem'],
      ['has a crooked stem', 'has no crooked stem'],
    ],
    ring: [
      ['has a ring', 'has no ring'],
      ['has no ring', 'has a ring'],
    ],
    under: [
      ['has pale gills', 'has no pale gills'],
      ['has dark gills', 'has no dark gills'],
      ['has pores', 'has no pores'],
    ],
  };

  // --- today ------------------------------------------------------------------
  const patch = {
    no: 14,
    date: 'Friday, 4 December',
    flush: 1,
    tier: 2,
    form: 'Today’s rule concerns two traits, and needs both.',
    joiner: 'and',
    // The three specimens printed on the feed card (postData).
    plate: [
      { id: 1323, pay: 2, tie: { x: 100, y: 196, w: 52 }, tilt: -5 },
      { id: 840, pay: 4, tie: { x: 99, y: 163, w: 16 }, tilt: 4, flip: true },
      { id: 918, pay: 3, tie: { x: 83, y: 178, w: 14 }, tilt: -3 },
    ],
  };

  const viewer = {
    name: 'u/sorrel_and_rue',
    streak: 6,
    daysSinceDeath: 4,
  };

  // The viewer's hand of five. `tie` is where the string goes round the stem,
  // in the drawing's own 200 x 240 box (the art generator should export it).
  const hand = [
    { id: 1374, pay: 4, tie: { x: 93, y: 205, w: 56 }, tilt: -6 },
    { id: 676, pay: 1, tie: { x: 95, y: 190, w: 44 }, tilt: 5, flip: true },
    { id: 1107, pay: 3, tie: { x: 104, y: 186, w: 46 }, tilt: -3 },
    { id: 451, pay: 2, tie: { x: 93, y: 186, w: 14 }, tilt: 6, flip: true },
    { id: 1147, pay: 5, tie: { x: 113, y: 180, w: 18 }, tilt: -4 },
  ];

  // --- the Log ----------------------------------------------------------------
  // Old-timers carry no u/ prefix. `nth` is the old-timer's running death count.
  const OT = (name) => ({ name, oldTimer: true });
  const U = (name) => ({ name });

  const logBase = [
    { seq: 1, kind: 'eat', who: OT('Hester'), species: 511, fate: 'lived', pay: 4 },
    { seq: 2, kind: 'eat', who: OT('Ambrose'), species: 1083, fate: 'died', pay: 0, nth: 'his 12th death' },
    { seq: 3, kind: 'eat', who: OT('Wilf'), species: 657, fate: 'lived', pay: 3 },
    { seq: 4, kind: 'eat', who: OT('Major Thrupp'), species: 1439, fate: 'died', pay: 0, nth: 'his 9th death' },
    { seq: 5, kind: 'eat', who: OT('Araminta'), species: 1404, fate: 'lived', pay: 4 },
    { seq: 6, kind: 'eat', who: U('u/pondweed_anne'), species: 1323, fate: 'lived', pay: 3 },
    { seq: 7, kind: 'eat', who: U('u/mossy_gable'), species: 86, fate: 'lived', pay: 2 },
    {
      seq: 8, kind: 'call', who: U('u/mossy_gable'), correct: false, standing: 26, lost: 1,
      rule: { a: { trait: 'ring', value: 1, has: true }, b: { trait: 'stem', value: 1, has: false } },
    },
    { seq: 9, kind: 'eat', who: OT('Oswin'), species: 149, fate: 'lived', pay: 3 },
    { seq: 10, kind: 'eat', who: U('u/third_kettle'), species: 514, fate: 'died', pay: 0 },
    { seq: 11, kind: 'eat', who: U('u/pondweed_anne'), species: 840, fate: 'lived', pay: 2 },
  ];

  const mine1 = { seq: 12, kind: 'eat', who: { name: viewer.name, you: true }, species: 1374, fate: 'lived', pay: 4 };
  const rightCall = { seq: 13, kind: 'call', who: U('u/pondweed_anne'), correct: true, standing: 9, pay: 17 };
  const mine2 = { seq: 14, kind: 'eat', who: { name: viewer.name, you: true }, species: 1107, fate: 'died', pay: 0 };

  // The public fold at three moments of the day.
  const tallies = {
    base: { fed: 9, dead: 3, standing: 14, was: [34, 23] },
    afterFirstBite: { fed: 10, dead: 3, standing: 9, was: [23, 14] },
    afterDeath: { fed: 10, dead: 4, standing: 2, was: [14, 9] },
  };

  // Where the bites come out of a drawing while chewing: [x%, y%, radius%].
  const bites = {
    1374: [[70, 44, 13], [62, 27, 11], [36, 46, 12]],
    1107: [[84, 26, 14], [66, 14, 12], [22, 30, 13]],
    default: [[72, 30, 13], [58, 16, 11], [30, 30, 12]],
  };

  // --- an earlier day's post (#inline-old) --------------------------------------
  const oldPatch = {
    no: 11,
    date: 'Tuesday, 1 December',
    rule: 'Deadly if it is spotted.',
    record: '9 tastings, 2 dead.',
    plate: [
      { id: 162, pay: 0, tie: { x: 96, y: 186, w: 18 }, tilt: -4, word: 'deadly' },
      { id: 478, pay: 0, tie: { x: 96, y: 186, w: 50 }, tilt: 5, flip: true, word: 'harmless' },
      { id: 599, pay: 0, tie: { x: 95, y: 170, w: 14 }, tilt: -3, word: 'deadly' },
    ],
  };

  // --- the cracked flush (#cracked) -----------------------------------------------
  const cracked = {
    rule: 'Deadly if it is slate and has no ring.',
    record: 'cracked in 12 tastings, 4 dead',
    figures: [1083, 514, 268],
    figureNote: 'Figs. 1 to 3. All slate, none ringed.',
    canary: { who: 'u/third_kettle', line: 'whose death ruled out 9 theories.' },
    calledIt: { who: 'u/pondweed_anne', line: 'with 9 theories standing.' },
    next: {
      form: 'Its rule concerns two traits, and either will do.',
      tally: '6 fed, 2 dead, 38 theories left',
      sprouts: [1155, 387, 1342],
    },
  };

  const copy = {
    firstVisit: 'Tap a mushroom. See what happened to others like it.',
    survival: 'Earthy. Nutty. Not fatal.',
    epitaph: 'Here lies u/sorrel_and_rue, who trusted a spotted funnel cap.',
    footer: 'None of these exist. Do not eat real mushrooms because of a Reddit game.',
  };

  return {
    TRAITS, STAT, SAID, patch, viewer, hand, logBase, mine1, rightCall, mine2,
    tallies, bites, oldPatch, cracked, copy,
  };
})();
