// Mock data for the reference design. Plain data and a few pure helpers that
// mirror src/shared (species.ts, rules.ts, log.ts, oldtimers.ts) closely enough
// for a static page. Nothing here talks to a server. In the real game the
// hidden rule never reaches the client; here it does, because this is a mock.

(() => {
  // --- species (mirrors src/shared/species.ts) -----------------------------
  const TRAITS = [
    { key: 'cap', label: 'cap', values: ['button', 'dome', 'flat', 'funnel', 'bell'] },
    { key: 'colour', label: 'colour', values: ['bone', 'ochre', 'madder', 'slate'] },
    { key: 'marks', label: 'markings', values: ['plain', 'spotted', 'striped', 'scaly'] },
    { key: 'stem', label: 'stem', values: ['slender', 'stout', 'crooked'] },
    { key: 'ring', label: 'ring', values: ['ringed', 'bare'] },
    { key: 'under', label: 'underside', values: ['pale gills', 'dark gills', 'pores'] },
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

  /**
   * The Call it words for one trait, as rows of [it is so, it is not so]
   * (mirrors traitChips in rules.ts). The ring has two values, so it is one
   * row and both of its cells are "yes" literals.
   */
  const traitWords = (trait) => {
    if (trait === 'ring') {
      return [[{ trait, value: 0, has: true }, { trait, value: 1, has: true }]];
    }
    return TRAITS[SLOT[trait]].values.map((_, value) => [
      { trait, value, has: true },
      { trait, value, has: false },
    ]);
  };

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

  // --- numbers in print -------------------------------------------------------
  // IM Fell has old-style figures only: its 1 is a small-cap I and its 0 a
  // small o, so "11" reads "II" and "10 fed" reads "Io fed". Nothing that is
  // printed therefore carries a figure under twenty-one: counts are words,
  // patches and dates are ordinals. Numbers that are still moving (the tally,
  // points, line numbers) are written in by hand, and the hand has plain figures.
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
    'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
  const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth',
    'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth',
    'eighteenth', 'nineteenth', 'twentieth'];
  const TENS = ['', '', 'twent', 'thirt', 'fort', 'fift', 'sixt', 'sevent', 'eight', 'ninet'];

  /** "four", "twelve", "23": a printed count. */
  const count = (n) => (n >= 0 && n < WORDS.length ? WORDS[n] : String(n));
  /** "fourteenth", "twenty-first", "thirtieth": a printed ordinal, to 99. */
  const ordinal = (n) => {
    if (n < ORDINALS.length) return ORDINALS[n];
    if (n > 99) return `${n}th`;
    const unit = n % 10;
    const tens = TENS[Math.floor(n / 10)];
    return unit ? `${tens}y-${ORDINALS[unit]}` : `${tens}ieth`;
  };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  /** "Patch the Fourteenth": how a patch number is printed. */
  const patchName = (no) => `Patch the ${cap(ordinal(no))}`;

  // --- people ---------------------------------------------------------------
  // The six old-timers (src/shared/oldtimers.ts) with their running count of
  // deaths. The book prints their names; everybody else signs.
  const OT = {
    ambrose: { uid: 'oldtimer:ambrose', name: 'Ambrose', oldTimer: true, deaths: 11, his: 'His',
      bio: 'Retired tax inspector. Has never once been wrong, by his own account, which he keeps in triplicate.' },
    hester: { uid: 'oldtimer:hester', name: 'Hester', oldTimer: true, deaths: 7, his: 'Her',
      bio: 'Widow of three foragers. Does not consider this a pattern.' },
    oswin: { uid: 'oldtimer:oswin', name: 'Oswin', oldTimer: true, deaths: 9, his: 'His',
      bio: 'Curate. Says grace before each specimen and, to spare a second visit, the committal directly after.' },
    araminta: { uid: 'oldtimer:araminta', name: 'Araminta', oldTimer: true, deaths: 5, his: 'Her',
      bio: 'Botanical illustrator. Paints every mushroom before eating it, so that somebody will have learned something.' },
    thrupp: { uid: 'oldtimer:thrupp', name: 'Major Thrupp', oldTimer: true, deaths: 12, his: 'His',
      bio: 'Late of the commissariat. Maintains that a mushroom can smell hesitation and has never yet given one the chance.' },
    wilf: { uid: 'oldtimer:wilf', name: 'Wilf', oldTimer: true, deaths: 10, his: 'His',
      bio: 'Somebody’s nephew. Eats whatever Ambrose has pronounced safe, a quarter of an hour after Ambrose.' },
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
    sub: 'r/ProbablyEdible',
    weekday: 'Wednesday',
    date: 'the ninth of December',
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

  // The Log as it stands when the viewer sits down: ten tastings by nine
  // foragers, three dead, one wrong call. Every fate agrees with RULE. A
  // remark is the one handwritten line the keeper adds under a death or a
  // call (the epitaph, without the name).
  const LOG = [
    { seq: 1, kind: 'eat', who: OT.ambrose, species: 78, fate: 'lived', pay: 2 },
    { seq: 2, kind: 'eat', who: OT.hester, species: 511, fate: 'lived', pay: 4 },
    { seq: 3, kind: 'eat', who: OT.thrupp, species: 514, fate: 'died', pay: 0,
      remark: 'Said it smelled fine. His twelfth.' },
    { seq: 4, kind: 'eat', who: OT.oswin, species: 599, fate: 'lived', pay: 3 },
    { seq: 5, kind: 'eat', who: OT.wilf, species: 78, fate: 'lived', pay: 1 },
    { seq: 6, kind: 'eat', who: OT.araminta, species: 1323, fate: 'lived', pay: 3 },
    { seq: 7, kind: 'eat', who: U('dampsocks'), species: 268, fate: 'died', pay: 0,
      remark: 'Read the Log and ate it anyway.' },
    { seq: 8, kind: 'eat', who: U('hollyhock_june'), species: 713, fate: 'lived', pay: 3 },
    { seq: 9, kind: 'eat', who: U('hollyhock_june'), species: 451, fate: 'lived', pay: 2 },
    {
      seq: 10,
      kind: 'call',
      who: U('hollyhock_june'),
      correct: false,
      standing: 24,
      lost: 2,
      remark: 'Two points the poorer.',
      rule: {
        tier: 2,
        a: { trait: 'under', value: 1, has: true },
        b: { trait: 'ring', value: 1, has: true },
      },
    },
    { seq: 11, kind: 'eat', who: U('saltmarsh_ian'), species: 1439, fate: 'died', pay: 0,
      remark: 'Cause of death: confidence.' },
  ];

  // Somebody else's right call, for the states that show a later Log.
  const LATER_CALL = { kind: 'call', who: U('BogMyrtle'), correct: true, standing: 9, pay: 17,
    remark: 'And is not saying what it is.' };

  // How many theories were standing earlier today (the keeper strikes each
  // count out as it falls), and how many are left after the viewer's nth
  // tasting (mock numbers).
  const THEORIES_WAS = [34, 23];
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
    weekday: 'Sunday',
    date: 'the sixth of December',
    rule: 'Deadly if it is spotted or has a bell cap.',
    tastings: 19,
    dead: 6,
    figs: [
      { species: 383, fate: 'died' },
      { species: 655, fate: 'lived' },
      { species: 1374, fate: 'died' },
    ],
  };

  // The cracked first flush, as its field-guide page prints it. Only this
  // flush's own numbers appear on the page.
  const CRACKED = {
    flush: 'first',
    rule: 'Deadly if it is slate and has no ring.',
    tastings: 12,
    dead: 4,
    examples: [
      { species: 514, fate: 'died', caption: 'slate, bare:', verdict: 'deadly' },
      { species: 511, fate: 'lived', caption: 'slate, ringed:', verdict: 'wholesome' },
    ],
    canary: { who: 'u/saltmarsh_ian', eliminated: 9 },
    calledIt: { who: 'u/BogMyrtle', standing: 9 },
    late: ['u/dampsocks', 'u/saltmarsh_ian', 'u/marrowfat'],
    // What was written in the Log after the viewer sat down, up to the crack.
    logTail: [
      { seq: 12, kind: 'eat', who: U('BogMyrtle'), species: 840, fate: 'lived', pay: 3 },
      { seq: 13, kind: 'call', who: U('BogMyrtle'), correct: true, standing: 9, pay: 17,
        remark: 'And is not saying what it is.' },
      { seq: 14, kind: 'eat', who: U('marrowfat'), species: 1084, fate: 'died', pay: 0,
        remark: 'Wanted to know. Now everyone does.' },
    ],
    next: {
      ordinal: 'second',
      form: 'Its rule concerns two traits, and either will do.',
      sprouts: [353, 173, 506],
    },
  };

  window.MOCK = {
    TRAITS, SLOT, STAT, traitIndices, chipLabel, ruleKills, describeRule, traitWords, traitStats,
    count, ordinal, cap, patchName,
    OT, YOU, RULE, PATCH, HAND, LOG, LATER_CALL, THEORIES_WAS, THEORIES_START, THEORIES_AFTER,
    SURVIVAL, VIEWER, OLD, CRACKED,
  };
})();
