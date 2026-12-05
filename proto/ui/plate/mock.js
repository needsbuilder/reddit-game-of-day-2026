// Mock data for the "printed plate" mock-up. Plain data and a few pure helpers
// that mirror src/shared (species.ts, rules.ts, log.ts) closely enough for a
// static page. Nothing here talks to a server. In the real game the hidden
// rule never reaches the client; here it does, because this is a mock.

(() => {
  // --- species (mirrors src/shared/species.ts) -----------------------------
  const TRAITS = [
    { key: 'cap', label: 'cap', short: 'Cap', values: ['button', 'dome', 'flat', 'funnel', 'bell'] },
    { key: 'colour', label: 'colour', short: 'Colour', values: ['bone', 'ochre', 'madder', 'slate'] },
    { key: 'marks', label: 'markings', short: 'Marks', values: ['plain', 'spotted', 'striped', 'scaly'] },
    { key: 'stem', label: 'stem', short: 'Stem', values: ['slender', 'stout', 'crooked'] },
    { key: 'ring', label: 'ring', short: 'Ring', values: ['ringed', 'bare'] },
    { key: 'under', label: 'underside', short: 'Under', values: ['pale gills', 'dark gills', 'pores'] },
  ];
  const SLOT = { cap: 0, colour: 1, marks: 2, stem: 3, ring: 4, under: 5 };

  const traitIndices = (id) => [
    Math.floor(id / 288) % 5,
    Math.floor(id / 72) % 4,
    Math.floor(id / 18) % 4,
    Math.floor(id / 6) % 3,
    Math.floor(id / 3) % 2,
    id % 3,
  ];

  // --- wording (mirrors src/shared/rules.ts) -------------------------------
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
  const STAT = {
    cap: ['button cap', 'dome cap', 'flat cap', 'funnel cap', 'bell cap'],
    colour: ['bone', 'ochre', 'madder', 'slate'],
    marks: ['plain', 'spotted', 'striped', 'scaly'],
    stem: ['slender stem', 'stout stem', 'crooked stem'],
    ring: ['ringed', 'bare'],
    under: ['pale gills', 'dark gills', 'pores'],
  };

  const chipLabel = (lit) => SAID[lit.trait][lit.value][lit.has ? 0 : 1];
  const holds = (lit, idx) => (idx[SLOT[lit.trait]] === lit.value) === lit.has;
  const ruleKills = (rule, id) => {
    const idx = traitIndices(id);
    const a = holds(rule.a, idx);
    const b = holds(rule.b, idx);
    return rule.tier === 2 ? a && b : a || b;
  };
  const describeRule = (rule) =>
    `Deadly if it ${chipLabel(rule.a)} ${rule.tier === 2 ? 'and' : 'or'} ${chipLabel(rule.b)}.`;

  /** "ringed: 4 eaten, 0 dead" as data, for each trait value of a species. */
  const traitStats = (entries, id) => {
    const mine = traitIndices(id);
    const stats = TRAITS.map((t, slot) => ({
      trait: t.key,
      value: mine[slot],
      label: STAT[t.key][mine[slot]],
      eaten: 0,
      dead: 0,
    }));
    for (const e of entries) {
      if (e.kind !== 'eat') continue;
      const theirs = traitIndices(e.species);
      stats.forEach((s, slot) => {
        if (theirs[slot] !== s.value) return;
        s.eaten += 1;
        if (e.fate === 'died') s.dead += 1;
      });
    }
    return stats;
  };

  // --- people ---------------------------------------------------------------
  const OT = {
    ambrose: { uid: 'oldtimer:ambrose', name: 'Ambrose', oldTimer: true, deaths: 11 },
    hester: { uid: 'oldtimer:hester', name: 'Hester', oldTimer: true, deaths: 7 },
    oswin: { uid: 'oldtimer:oswin', name: 'Oswin', oldTimer: true, deaths: 9 },
    araminta: { uid: 'oldtimer:araminta', name: 'Araminta', oldTimer: true, deaths: 5 },
    thrupp: { uid: 'oldtimer:thrupp', name: 'Major Thrupp', oldTimer: true, deaths: 12 },
    wilf: { uid: 'oldtimer:wilf', name: 'Wilf', oldTimer: true, deaths: 10 },
  };
  const U = (name) => ({ uid: `t2_${name}`, name: `u/${name}` });
  const YOU = { uid: 't2_you', name: 'u/quietbracken', you: true };

  // --- today ------------------------------------------------------------------
  // The hidden rule of the first flush. Tier 2: two traits, both needed.
  const RULE = {
    tier: 2,
    a: { trait: 'colour', value: 3, has: true },
    b: { trait: 'ring', value: 1, has: true },
  };

  const PATCH = {
    no: 14,
    dateLong: 'Wednesday, 9th December',
    dateShort: '9th December',
    form: 'Today’s rule concerns two traits, and needs both.',
    joiner: 'and',
    cardFigs: [794, 162, 995],
    footer: 'None of these exist. Do not eat real mushrooms because of a Reddit game.',
  };

  // The viewer's hand of five, with the pay each tag shows (1..5).
  const HAND = [
    { species: 1118, pay: 4 },
    { species: 387, pay: 2 },
    { species: 1083, pay: 5 },
    { species: 1342, pay: 3 },
    { species: 57, pay: 2 },
  ];

  // The Log as it stands when the viewer sits down: 10 tastings by 9 foragers,
  // 3 dead, one wrong call. Every fate agrees with RULE.
  const LOG = [
    { seq: 1, kind: 'eat', who: OT.ambrose, species: 78, fate: 'lived', pay: 2 },
    { seq: 2, kind: 'eat', who: OT.hester, species: 511, fate: 'lived', pay: 4 },
    { seq: 3, kind: 'eat', who: OT.thrupp, species: 514, fate: 'died', pay: 0 },
    { seq: 4, kind: 'eat', who: OT.oswin, species: 599, fate: 'lived', pay: 3 },
    { seq: 5, kind: 'eat', who: OT.wilf, species: 78, fate: 'lived', pay: 1 },
    { seq: 6, kind: 'eat', who: OT.araminta, species: 1323, fate: 'lived', pay: 3 },
    { seq: 7, kind: 'eat', who: U('dampsocks'), species: 268, fate: 'died', pay: 0 },
    { seq: 8, kind: 'eat', who: U('hollyhock_june'), species: 713, fate: 'lived', pay: 3 },
    { seq: 9, kind: 'eat', who: U('hollyhock_june'), species: 451, fate: 'lived', pay: 2 },
    {
      seq: 10,
      kind: 'call',
      who: U('hollyhock_june'),
      correct: false,
      standing: 23,
      lost: 2,
      rule: {
        tier: 2,
        a: { trait: 'under', value: 1, has: true },
        b: { trait: 'ring', value: 1, has: true },
      },
    },
    { seq: 11, kind: 'eat', who: U('saltmarsh_ian'), species: 1439, fate: 'died', pay: 0 },
  ];

  // Somebody else's right call, for the states that show a later Log.
  const LATER_CALL = { kind: 'call', who: U('BogMyrtle'), correct: true, standing: 9, pay: 17 };

  // How many theories are left after the viewer's nth tasting (mock numbers).
  const THEORIES_START = 14;
  const THEORIES_AFTER = { lived: [9, 8, 6], died: [8, 4, 3] };

  const SURVIVAL = [
    'Tastes of damp cardboard. You live.',
    'Earthy. Nutty. Not fatal.',
    'You swallow. The afternoon goes on.',
  ];

  const VIEWER = { streak: 9, daysSinceDeath: 4 };

  // An earlier day's post, for the feed card that is a door to today.
  const OLD = {
    no: 11,
    dateLong: 'Sunday, 6th December',
    rule: 'Deadly if it is spotted or has a bell cap.',
    result: 'Cracked in 19 tastings, 6 dead.',
    figs: [
      { species: 383, fate: 'died' },
      { species: 655, fate: 'lived' },
      { species: 1374, fate: 'died' },
    ],
  };

  // The cracked first flush, as its field-guide page prints it.
  const CRACKED = {
    flush: 'first flush',
    rule: 'Deadly if it is slate and has no ring.',
    record: 'Cracked in 12 tastings, 4 dead.',
    examples: [
      { species: 514, fate: 'died', caption: 'slate, bare: deadly' },
      { species: 511, fate: 'lived', caption: 'slate, ringed: edible' },
    ],
    canary: { who: 'u/saltmarsh_ian', text: 'whose death ruled out 9 theories.' },
    calledIt: { who: 'u/BogMyrtle', text: 'with 9 theories still standing.' },
    errata: 'For Major Thrupp, u/dampsocks, u/saltmarsh_ian and u/marrowfat, read the late Major Thrupp, u/dampsocks, u/saltmarsh_ian and u/marrowfat.',
    next: {
      title: 'A second flush is coming up',
      form: 'Its rule concerns two traits, and either will do.',
      tally: '4 fed, 1 dead, 38 theories left',
      sprouts: [344, 769, 1400],
    },
  };

  window.MOCK = {
    TRAITS, SLOT, STAT, traitIndices, chipLabel, ruleKills, describeRule, traitStats,
    OT, YOU, RULE, PATCH, HAND, LOG, LATER_CALL, THEORIES_START, THEORIES_AFTER,
    SURVIVAL, VIEWER, OLD, CRACKED,
  };
})();
