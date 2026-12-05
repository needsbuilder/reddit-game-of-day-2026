// Probably Edible, "counter and register" mock-up.
// Plain functions that return HTML strings, one per component, and a small
// session object. location.hash picks the state; a direct load of a hash
// applies that state's preset so every screen can be opened on its own.

(function () {
  'use strict';

  if (window.FRAMED) return; // see frame.js

  const M = window.MOCK;
  const S = window.SPECIMENS;
  const app = document.getElementById('app');

  // --- species and rule wording (copied from src/shared, by hand) ------------

  const TRAITS = [
    { key: 'cap', label: 'cap', stat: ['button cap', 'dome cap', 'flat cap', 'funnel cap', 'bell cap'] },
    { key: 'colour', label: 'colour', stat: ['bone', 'ochre', 'madder', 'slate'] },
    { key: 'marks', label: 'markings', stat: ['plain', 'spotted', 'striped', 'scaly'] },
    { key: 'stem', label: 'stem', stat: ['slender stem', 'stout stem', 'crooked stem'] },
    { key: 'ring', label: 'ring', stat: ['ringed', 'bare'] },
    { key: 'under', label: 'underside', stat: ['pale gills', 'dark gills', 'pores'] },
  ];
  const SLOT = { cap: 0, colour: 1, marks: 2, stem: 3, ring: 4, under: 5 };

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

  const traitIndices = (id) => [
    Math.floor(id / 288) % 5,
    Math.floor(id / 72) % 4,
    Math.floor(id / 18) % 4,
    Math.floor(id / 6) % 3,
    Math.floor(id / 3) % 2,
    id % 3,
  ];

  // The Call it slips come in two rows: how it is put, then which value.
  const PUT = {
    cap: ['has a \u2026 cap', 'has no \u2026 cap'],
    colour: ['is', 'is not'],
    marks: ['is', 'is not'],
    stem: ['has a \u2026 stem', 'has no \u2026 stem'],
    under: ['has', 'has no'],
  };
  const VALUE_WORDS = {
    cap: ['button', 'dome', 'flat', 'funnel', 'bell'],
    colour: ['bone', 'ochre', 'madder red', 'slate'],
    marks: ['plain', 'spotted', 'striped', 'scaly'],
    stem: ['slender', 'stout', 'crooked'],
    under: ['pale gills', 'dark gills', 'pores'],
  };

  const chipLabel = (lit) => SAID[lit.trait][lit.value][lit.has ? 0 : 1];
  const holds = (lit, ix) => (ix[SLOT[lit.trait]] === lit.value) === lit.has;
  const ruleKills = (rule, id) => {
    const ix = traitIndices(id);
    return holds(rule.a, ix) && holds(rule.b, ix); // today's form: both
  };
  const sameLiteral = (x, y) => chipLabel(x) === chipLabel(y) && x.trait === y.trait;
  const sameRule = (r, q) =>
    (sameLiteral(r.a, q.a) && sameLiteral(r.b, q.b)) || (sameLiteral(r.a, q.b) && sameLiteral(r.b, q.a));
  const describeRule = (rule) => `Deadly if it ${chipLabel(rule.a)} ${M.patch.joiner} ${chipLabel(rule.b)}.`;

  const nameOf = (id) => S[id].name;
  const capitalised = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  /** "a striped funnel cap": the short name an epitaph uses. */
  const shortName = (id) => {
    const ix = traitIndices(id);
    return `${TRAITS[1].stat[ix[1]]} ${TRAITS[2].stat[ix[2]]} ${TRAITS[0].stat[ix[0]]}`;
  };

  // --- the session ------------------------------------------------------------

  const TRUE_RULE = {
    a: { trait: 'colour', value: 3, has: true },
    b: { trait: 'ring', value: 1, has: true },
  };

  const freshSession = () => ({
    chosen: null, // species id picked on the plate
    eaten: [], // species ids, in order
    dead: false,
    filter: null, // { trait, value } on the Log
    openTrait: null, // which trait's values the Log index shows
    bio: null, // seq of the old-timer entry whose bio is open
    later: false, // show what others wrote after the viewer
    call: { a: null, b: null, active: 'a', tab: 'colour', has: true },
    called: null, // { correct, pay, rule }
  });

  const slate = { trait: 'colour', value: 3, has: true };
  const PRESETS = {
    inline: {},
    'inline-old': {},
    plate: {},
    selected: { chosen: 1054 },
    chew: { chosen: 1054 },
    lived: { eaten: [1054] },
    died: { eaten: [1054, 268], dead: true },
    call: { call: { a: slate, b: { trait: 'ring', value: 0, has: true }, active: 'b', tab: 'ring', has: true } },
    'call-empty': { call: { a: null, b: null, active: 'a', tab: 'cap', has: true } },
    'call-ok': { call: { a: slate, b: { trait: 'ring', value: 1, has: true }, active: 'b', tab: 'ring', has: true } },
    end: { eaten: [1054] },
    'end-dead': { eaten: [1054, 268], dead: true },
    cracked: { eaten: [1054], later: true },
    log: { eaten: [1054], later: true, filter: { trait: 'ring', value: 1 }, openTrait: 'ring', bio: 5 },
  };

  let session = freshSession();
  let arrivedByTap = false;

  // --- the Log, folded (the server does this in the real thing) -----------------

  const DROP = { 383: 1, 1054: 3, 1404: 2, 268: 3, 918: 2 }; // theories a bite rules out

  const currentLog = () => {
    const log = M.log.slice();
    let left = log[log.length - 1].left;
    session.eaten.forEach((id, i) => {
      const inHand = M.hand.find((m) => m.id === id);
      const died = inHand.deadly;
      left -= DROP[id];
      log.push({
        seq: log.length + 1, kind: 'eat', who: M.viewer.name, you: true, species: id,
        fate: died ? 'died' : 'lived', pay: died ? 0 : inHand.pay, left,
        remark: died ? (i === 0 ? 'Survived by four uneaten mushrooms.' : 'Went back for seconds.') : undefined,
      });
    });
    if (session.later) {
      M.later.forEach((entry) => log.push({ ...entry, seq: log.length + 1 }));
    }
    if (session.called) {
      log.push({
        seq: log.length + 1, kind: 'call', who: M.viewer.name, you: true, posthumous: session.dead,
        correct: session.called.correct, standing: session.called.standing, pay: session.called.pay,
        rule: session.called.rule, left: log[log.length - 1].left - (session.called.correct ? 0 : 1),
      });
    }
    return log;
  };

  const eats = (log) => log.filter((e) => e.kind === 'eat');

  const tallyOf = (log) => ({
    fed: new Set(eats(log).map((e) => e.who)).size,
    dead: eats(log).filter((e) => e.fate === 'died').length,
    left: log[log.length - 1].left,
  });

  const statFor = (log, trait, value) => {
    const like = eats(log).filter((e) => traitIndices(e.species)[SLOT[trait]] === value);
    return { eaten: like.length, dead: like.filter((e) => e.fate === 'died').length, entries: like };
  };

  const countWords = (stat) => {
    if (stat.eaten === 0) return 'none eaten yet';
    const dead = stat.dead === 0 ? 'none dead' : `<span class="dead-word">${count(stat.dead)} dead</span>`;
    return `${count(stat.eaten)} eaten, ${dead}`;
  };

  const banked = () => {
    if (session.dead) return 0;
    const bites = session.eaten.reduce((sum, id) => sum + M.hand.find((m) => m.id === id).pay, 0);
    return session.called && !session.called.correct ? Math.floor(bites / 2) : bites;
  };
  const dayPoints = () => banked() + (session.called && session.called.correct ? session.called.pay : 0);
  const bitesLeft = () => (session.dead || session.called ? 0 : 3 - session.eaten.length);
  const callPay = (left) => 5 + 3 * Math.ceil(Math.log2(left));

  /** The first Log entry a guess cannot live with, or null. */
  const contradiction = (rule, log) => {
    for (const entry of log) {
      if (entry.kind === 'call') {
        if (!entry.correct && sameRule(entry.rule, rule)) return { entry, why: 'called' };
        continue;
      }
      const kills = ruleKills(rule, entry.species);
      if (kills && entry.fate === 'lived') return { entry, why: 'lived' };
      if (!kills && entry.fate === 'died') return { entry, why: 'died' };
    }
    return null;
  };

  // --- small parts --------------------------------------------------------------

  /** The tick or the cross. pressed: the large stamp, with a stamp pad's uneven ink. */
  // IM Fell's figures are old-style: 1 reads as I and 0 as o, so "11 theories
  // left" looks like a Roman two and "1 eaten" like "I eaten". Counts up to
  // twenty are therefore spelled out, as a book of the period would; larger
  // ones stay as figures, where the neighbouring digits make them plain.
  const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
    'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
  const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth',
    'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth',
    'eighteenth', 'nineteenth', 'twentieth'];
  const count = (n) => (n >= 0 && n < WORDS.length ? WORDS[n] : String(n));
  const entryRef = (seq) => (seq < ORDINALS.length ? `The ${ORDINALS[seq]} entry in the Log.` : `Entry No. ${seq} in the Log.`);

  const mark = (fate, extra = '', pressed = false) =>
    `<svg class="mark mark--${fate} ${extra}" viewBox="0 0 32 32" aria-hidden="true"><use href="#mark-${fate === 'lived' ? 'tick' : pressed ? 'stamp' : 'cross'}"/></svg>`;

  const drawing = (id, cls) => `<img class="${cls}" src="${S[id].uri}" alt="" draggable="false">`;

  const dots = (pay) => {
    let out = '';
    for (let i = 1; i <= 5; i++) out += `<i class="dots__dot${i <= pay ? ' dots__dot--inked' : ''}"></i>`;
    return `<span class="dots" role="img" aria-label="pays ${pay} of 5">${out}</span>`;
  };

  /** The loop a pen makes round whatever has been chosen. */
  const penRing = () =>
    `<svg class="pen-ring" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true"><path d="M38 7C68 2 97 11 96 30S73 57 46 56C20 55 4 46 4 29 4 12 30 3 64 9"/></svg>`;

  /** "nine fed, three dead, fourteen theories left" */
  const tallyWords = (t) =>
    `${count(t.fed)} fed, <span class="dead-word">${count(t.dead)} dead</span>, ${count(t.left)} ${t.left === 1 ? 'theory' : 'theories'} left`;
  const tally = (log) => `<p class="tally">${capitalised(tallyWords(tallyOf(log)))}</p>`;

  const button = (label, opts = {}) => {
    const cls = `button${opts.primary ? ' button--primary' : ''}${opts.cls ? ' ' + opts.cls : ''}`;
    const data = Object.entries(opts.data || {}).map(([k, v]) => ` data-${k}="${v}"`).join('');
    return `<button type="button" class="${cls}"${data}${opts.disabled ? ' disabled' : ''}>${label}</button>`;
  };

  // --- the feed card --------------------------------------------------------------

  const fatesStrip = (log) => {
    const latest = eats(log).slice(-8).reverse();
    return `<ul class="fates" aria-label="The eight latest fates, newest first">${latest
      .map((e) => `<li class="fates__one">${mark(e.fate)}<span class="visually-hidden">${e.who} ${e.fate}</span></li>`)
      .join('')}</ul>`;
  };

  const feedCard = () => `
    <article class="feed">
      <p class="feed__running"><span class="caps">Patch No. ${M.patch.no}</span><span>${M.patch.date}</span></p>
      <header class="feed__head">
        <h1 class="feed__title">Probably Edible</h1>
        <p class="feed__form">${M.patch.form}</p>
      </header>
      <ul class="feed__shelf" aria-label="Three of today&rsquo;s specimens">
        ${M.feedSpecimens.map((id) => `<li>${drawing(id, 'feed__specimen')}<span class="visually-hidden">${nameOf(id)}</span></li>`).join('')}
      </ul>
      <div class="feed__news">
        <div class="feed__lately"><span class="feed__lately-label">Lately</span>${fatesStrip(M.log)}</div>
        ${tally(M.log)}
      </div>
      ${button('Forage', { primary: true, cls: 'feed__forage', data: { go: 'plate' } })}
      <p class="feed__small">None of these exist. Do not eat real mushrooms because of a Reddit game.</p>
    </article>`;

  const feedCardOld = () => {
    const old = M.oldPatch;
    return `
    <article class="feed feed--old">
      <p class="feed__running"><span class="caps">Patch No. ${old.no}</span><span>${old.date}</span></p>
      <header class="feed__head">
        <h1 class="feed__title">Probably Edible</h1>
        <p class="feed__form">${old.result} ${old.rule}</p>
      </header>
      <ul class="feed__shelf" aria-label="Three specimens of that day, and what they were">
        ${old.specimens.map((s) => `<li>${drawing(s.id, 'feed__specimen')}${mark(s.fate, 'feed__verdict', true)}<span class="visually-hidden">${nameOf(s.id)}: ${s.fate === 'died' ? 'deadly' : 'wholesome'}</span></li>`).join('')}
      </ul>
      <div class="feed__news">
        <p class="feed__today"><span class="caps">Today is Patch No. ${M.patch.no}</span></p>
        ${tally(M.log)}
      </div>
      ${button('Forage today&rsquo;s patch', { primary: true, cls: 'feed__forage', data: { go: 'plate' } })}
      <p class="feed__small">None of these exist. Do not eat real mushrooms because of a Reddit game.</p>
    </article>`;
  };

  // --- the book: masthead, stage, register, counter --------------------------------

  const masthead = (log, state) => `
    <header class="masthead">
      <div class="masthead__running">
        <span class="caps">Patch No. ${M.patch.no}</span>
        <h1 class="masthead__title">Probably Edible</h1>
        <span>${M.patch.dateShort}</span>
      </div>
      <p class="masthead__form">${state === 'cracked' ? M.cracked.next.form : M.patch.form}</p>
      ${state === 'cracked' ? tally(M.cracked.next.log) : tally(log)}
    </header>`;

  // The china plate: a rim, a well, and the thickness of its near edge.
  const dish = () => `
    <svg class="dish" viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true">
      <g filter="url(#pen-wobble)">
        <path class="dish__edge" d="M5 30c6 17 90 27 195 27s189-10 195-27"/>
        <ellipse class="dish__rim" cx="200" cy="27" rx="196" ry="24"/>
        <ellipse class="dish__well" cx="200" cy="25.5" rx="156" ry="14.5"/>
      </g>
    </svg>`;

  const plate = (state) => {
    const sittingOver = session.dead || state === 'chew';
    const items = M.hand.map((m) => {
      const eatenAt = session.eaten.indexOf(m.id);
      const eaten = eatenAt >= 0;
      const chosen = session.chosen === m.id && !eaten;
      const died = eaten && m.deadly;
      const cls = ['specimen'];
      if (chosen) cls.push('specimen--chosen');
      if (eaten) cls.push(died ? 'specimen--killed' : 'specimen--eaten');
      if (state === 'chew' && chosen) cls.push('specimen--chewing');
      const label = `${capitalised(nameOf(m.id))}. Pays ${m.pay} of 5.${eaten ? (died ? ' You ate it and died.' : ' You ate it and lived.') : ''}`;
      return `
        <li class="plate__place">
          <button type="button" class="${cls.join(' ')}" data-pick="${m.id}" aria-pressed="${chosen}" aria-label="${label}"${eaten || sittingOver ? ' disabled' : ''}>
            <span class="specimen__figure" style="--cap-x:${m.cap[0]}%;--cap-y:${m.cap[1]}%;--cap-rx:${m.cap[2]}%;--cap-ry:${m.cap[3]}%">
              ${drawing(m.id, 'specimen__drawing')}
              ${eaten ? mark(died ? 'died' : 'lived', 'specimen__verdict', true) : ''}
            </span>
            <span class="specimen__string"></span>
            <span class="tag">${dots(m.pay)}${chosen ? penRing() : ''}</span>
          </button>
        </li>`;
    });
    return `<div class="plate">${dish()}<ul class="plate__hand" aria-label="Your hand of five">${items.join('')}</ul></div>`;
  };

  const marginNote = () => `
    <p class="margin-note">
      <svg class="margin-note__arrow" viewBox="0 0 60 56" aria-hidden="true"><path d="M8 52C24 48 40 36 46 8"/><path d="M37 16l9.5-9 4.5 12"/></svg>
      <span class="hand">Tap a mushroom. See what happened to others like it.</span>
    </p>`;

  /** Under the plate between bites: where the sitting stands. */
  const sittingNote = () => {
    const left = bitesLeft();
    const more = left === 0 ? 'No bites remain.' : left === 1 ? 'One bite remains.' : 'Two bites remain.';
    return `<p class="sitting-note">Banked today: ${count(banked())}. ${more}</p>`;
  };

  const docket = (log) => {
    const id = session.chosen;
    const inHand = M.hand.find((m) => m.id === id);
    const place = M.hand.indexOf(inHand);
    const ix = traitIndices(id);
    const stats = TRAITS.map((t, slot) => {
      const stat = statFor(log, t.key, ix[slot]);
      const active = session.filter && session.filter.trait === t.key && session.filter.value === ix[slot];
      const marks = stat.entries.map((e) => mark(e.fate, 'stat__mark')).join('');
      return `
        <li>
          <button type="button" class="stat" data-filter="${t.key}:${ix[slot]}" aria-pressed="${Boolean(active)}">
            <span class="stat__label">${t.stat[ix[slot]]}</span>
            <span class="stat__marks${stat.eaten > 5 ? ' stat__marks--many' : ''}" aria-hidden="true">${marks}</span>
            <span class="stat__count">${countWords(stat)}</span>
            ${active ? penRing() : ''}
          </button>
        </li>`;
    });
    return `
      <section class="docket" style="--place:${place}" aria-live="polite">
        <header class="docket__head">
          <h2 class="docket__name">${capitalised(nameOf(id))}</h2>
          <p class="docket__pay">${dots(inHand.pay)} <span class="docket__pay-words">pays ${count(inHand.pay)} if you live</span></p>
        </header>
        <p class="docket__ask">What the Log says of others like it</p>
        <ul class="docket__stats">${stats.join('')}</ul>
      </section>`;
  };

  const chewing = () => `
    <section class="chewing" aria-live="assertive">
      <p class="chewing__word">You chew<span class="chewing__dots"><i>.</i><i>.</i><i>.</i></span></p>
      <svg class="chewing__line" viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true"><path d="M2 7C40 3 70 10 110 6s80-3 120 1 50 1 66-1" pathLength="100"/></svg>
    </section>`;

  const verdictLived = () => {
    const last = session.eaten[session.eaten.length - 1];
    const pay = M.hand.find((m) => m.id === last).pay;
    const left = bitesLeft();
    const more = left === 0 ? 'That was your third and last.' : `${left === 2 ? 'Two bites remain' : 'One bite remains'}, should you care to.`;
    return `
      <section class="verdict verdict--lived" aria-live="assertive">
        <svg class="verdict__tick" viewBox="0 0 32 32" aria-hidden="true">
          <defs><mask id="tick-reveal"><path class="verdict__tick-stroke" d="M3.5 16.5C7 18 9.5 22.5 11.5 28 15 17 21 8.5 29 2.5" pathLength="100"/></mask></defs>
          <use href="#mark-tick" mask="url(#tick-reveal)"/>
        </svg>
        <div class="verdict__body">
          <p class="verdict__fate"><span class="caps">You lived</span> <span class="hand verdict__points">+${pay}</span></p>
          <p class="verdict__line">${M.survivalLine}</p>
          <p class="verdict__bank">Banked today: ${count(banked())}. ${more}</p>
        </div>
        <svg class="verdict__bell" viewBox="0 0 48 48" aria-hidden="true"><use href="#bell"/></svg>
      </section>`;
  };

  const mourningCard = (log) => {
    const mine = log.filter((e) => e.you && e.kind === 'eat');
    const last = mine[mine.length - 1];
    const before = log[log.indexOf(last) - 1].left;
    const ruledOut = before - last.left;
    const epitaph = mine.length > 1 ? 'went back for seconds.' : 'is survived by four uneaten mushrooms.';
    return `
      <section class="mourning" aria-live="assertive">
        <svg class="mourning__urn" viewBox="0 0 64 72" aria-hidden="true"><use href="#urn"/></svg>
        <p class="mourning__epitaph"><span class="mourning__who">${M.viewer.name}</span> ${epitaph}</p>
        <p class="mourning__cause">Of a ${shortName(last.species)}, this ${M.patch.date.split(',')[0]}. Points for the day: none.</p>
        <p class="mourning__thanks">Your death ruled out ${count(ruledOut)} ${ruledOut === 1 ? 'theory' : 'theories'}. The patch is obliged.</p>
      </section>`;
  };

  // The Call it form.
  const callForm = (log) => {
    const c = session.call;
    const rule = c.a && c.b ? { a: c.a, b: c.b } : null;
    const clash = rule ? contradiction(rule, log) : null;
    const left = log[log.length - 1].left;

    const blank = (slot) => {
      const lit = c[slot];
      const active = c.active === slot;
      return `<button type="button" class="blank${lit ? ' blank--filled' : ''}${active ? ' blank--active' : ''}" data-blank="${slot}" aria-pressed="${active}" aria-label="${slot === 'a' ? 'First' : 'Second'} condition: ${lit ? chipLabel(lit) : 'not yet filled in'}">${lit ? `<span class="hand">${chipLabel(lit)}</span>` : '<span class="blank__empty">&nbsp;</span>'}</button>`;
    };

    const other = c.active === 'a' ? c.b : c.a;
    const tabs = TRAITS.map((t) => {
      const taken = other && other.trait === t.key;
      return `<button type="button" role="tab" class="tray__trait${taken ? ' tray__trait--taken' : ''}" data-tab="${t.key}" aria-selected="${c.tab === t.key}"${taken ? ' disabled' : ''}>${t.label}</button>`;
    }).join('');

    // Two rows of slips: how it is put ("is" / "is not"), then which value.
    const current = c[c.active] && c[c.active].trait === c.tab ? c[c.active] : null;
    const slip = (label, data, on) =>
      `<button type="button" class="chip" ${data} aria-pressed="${Boolean(on)}">${label}${on ? penRing() : ''}</button>`;
    let slips;
    if (c.tab === 'ring') {
      slips = `<div class="tray__chips tray__chips--put">
        ${slip('has a ring', 'data-chip="ring:0:1"', current && current.value === 0)}
        ${slip('has no ring', 'data-chip="ring:1:1"', current && current.value === 1)}
      </div>`;
    } else {
      const has = current ? current.has : c.has;
      const [yes, no] = PUT[c.tab];
      slips = `<div class="tray__chips tray__chips--put" role="group" aria-label="How it is put">
        ${slip(yes, 'data-has="1"', has)}
        ${slip(no, 'data-has="0"', !has)}
      </div>
      <div class="tray__chips tray__chips--values" role="group" aria-label="Which ${TRAITS.find((t) => t.key === c.tab).label}">
        ${VALUE_WORDS[c.tab].map((word, value) => slip(word, `data-chip="${c.tab}:${value}:${has ? 1 : 0}"`, current && current.value === value)).join('')}
      </div>`;
    }

    let clerk;
    if (!rule) {
      clerk = `<p class="clerk"><span class="clerk__ruling">Two conditions are wanted.</span> Fill both blanks from the slips below.</p>`;
    } else if (clash) {
      const e = clash.entry;
      const said =
        clash.why === 'lived' ? `${e.who} ate one and lived.`
        : clash.why === 'died' ? `${e.who} died of one this would call wholesome.`
        : `${e.who} has already been wrong about that.`;
      clerk = `
        <p class="clerk clerk--refused">
          ${e.kind === 'eat' ? `<span class="clerk__exhibit">${drawing(e.species, 'clerk__drawing')}${mark(e.fate, 'clerk__mark')}</span>` : ''}
          <span><span class="clerk__ruling">Declined, at no charge.</span>
          <span class="hand clerk__said">${said}</span>
          <span class="clerk__ref">${entryRef(e.seq)}</span></span>
        </p>`;
    } else {
      const half = Math.floor(banked() / 2);
      clerk = `
        <p class="clerk clerk--accepted">
          <span><span class="clerk__ruling">The Log has no objection.</span>
          If right, ${count(callPay(left))} points. If wrong, ${banked() > 0 ? `you forfeit ${count(banked() - half)} of today&rsquo;s ${count(banked())}` : 'you have nothing to forfeit'}, and the guess goes in the Log struck through. Either way your sitting ends.</span>
        </p>`;
    }

    return `
      <section class="form">
        <header class="form__head">
          <h2 class="form__title">Form of Assertion</h2>
          <p class="form__terms">One to a forager, per day.${session.dead ? ' The deceased may apply.' : ''}</p>
        </header>
        <p class="form__sentence">
          I, <span class="hand form__signed">${M.viewer.name}</span>, hereby assert that it is deadly if it
          ${blank('a')} <span class="form__joiner">${M.patch.joiner}</span> ${blank('b')}.
        </p>
        ${clerk}
        <div class="tray">
          <p class="tray__label">Slips for the ${c.active === 'a' ? 'first' : 'second'} blank</p>
          <div class="tray__traits" role="tablist" aria-label="Trait">${tabs}</div>
          ${slips}
        </div>
      </section>`;
  };

  // The one end card: the account, rendered.
  const account = (log) => {
    const t = tallyOf(log);
    const dead = session.dead;
    const items = session.eaten.map((id) => {
      const m = M.hand.find((x) => x.id === id);
      return `
        <li class="account__item">
          ${drawing(id, 'account__drawing')}
          <span class="account__what">To one ${shortName(id)}</span>
          <span class="account__amount">${m.deadly ? mark('died', 'account__mark') + '<span class="dead-word">died</span>' : mark('lived', 'account__mark') + `<span class="hand">+${m.pay}</span>`}</span>
        </li>`;
    }).join('');
    const call = session.called
      ? `<li class="account__item account__item--call">
           <span class="account__what">${session.called.correct ? 'To calling it, correctly' : `To calling it, wrongly: <s>${describeRule(session.called.rule)}</s>`}</span>
           <span class="account__amount hand">${session.called.correct ? '+' + session.called.pay : 'halved'}</span>
         </li>`
      : '';
    const written = (text) => `<span class="hand ledger__written">${text}</span>`;
    const row = (label, value) => `<div class="ledger__row"><dt>${label}</dt><dd>${value}</dd></div>`;
    return `
      <section class="account${dead ? ' account--dead' : ''}">
        <header class="account__head">
          <p class="caps">Account rendered</p>
          <p class="account__to">${M.viewer.name}, in account with the Patch</p>
        </header>
        <h2 class="account__fate">${dead ? mark('died', 'account__stamp', true) + 'You died.' : mark('lived', 'account__stamp') + 'You lived.'}</h2>
        <ul class="account__items">${items}${call}</ul>
        <dl class="ledger">
          ${row('Points today', written(dayPoints() === 0 ? 'none' : count(dayPoints())))}
          ${row('Streak', written(`${count(M.viewer.streak)} days`))}
          ${row('Days since your last death', written(dead ? 'none' : count(M.viewer.daysSinceDeath)))}
        </dl>
        <p class="account__patch">The patch stands at ${tallyWords(t)}.</p>
        <p class="account__share">
          <button type="button" class="link-button" data-act="share">Share this under the pinned comment</button>
        </p>
      </section>
      <p class="colophon">None of these exist. Do not eat real mushrooms because of a Reddit game.</p>`;
  };

  // The field-guide page of a cracked flush.
  const guidePage = () => {
    const c = M.cracked;
    return `
      <section class="guide">
        <header class="guide__head">
          <p class="caps">The Field Guide of r/ProbablyEdible</p>
          <p class="guide__page">Patch No. ${M.patch.no}, ${c.flush} flush</p>
        </header>
        <h2 class="guide__rule">${c.rule}</h2>
        <p class="guide__record">Cracked in ${count(c.tastings)} tastings, <span class="dead-word">${count(c.dead)} dead</span>.</p>
        <div class="guide__plates">
          <figure class="guide__fig">
            <span class="guide__specimen">${drawing(c.deadlyExample, 'guide__drawing')}${mark('died', 'guide__mark', true)}</span>
            <figcaption>slate, bare<span class="guide__verdict dead-word">deadly</span></figcaption>
          </figure>
          <figure class="guide__fig">
            <span class="guide__specimen">${drawing(c.safeExample, 'guide__drawing')}${mark('lived', 'guide__mark')}</span>
            <figcaption>slate, ringed<span class="guide__verdict">wholesome</span></figcaption>
          </figure>
          <dl class="honours">
            <div class="honours__one">
              <dt class="caps">The Canary</dt>
              <dd><span class="hand">${c.canary.who}</span>, whose death ruled out ${count(c.canary.eliminated)} theories.</dd>
            </div>
            <div class="honours__one">
              <dt class="caps">Called it</dt>
              <dd><span class="hand">${c.calledIt.who}</span>, with ${count(c.calledIt.standing)} theories standing.</dd>
            </div>
          </dl>
        </div>
        <div class="sprouting">
          <div class="sprouting__ground" aria-hidden="true">
            ${c.sprouts.map((id, i) => `<span class="sprouting__sprout sprouting__sprout--${i + 1}">${drawing(id, 'sprouting__drawing')}</span>`).join('')}
          </div>
          <p class="sprouting__words"><span class="sprouting__lead">A second flush has come up.</span> ${c.next.note}</p>
        </div>
      </section>`;
  };

  // --- The Log, as a signed register ------------------------------------------------

  const entryRow = (entry) => {
    const open = entry.oldTimer && session.bio === entry.seq;
    const who = entry.oldTimer
      ? `<button type="button" class="entry__oldtimer" data-bio="${entry.seq}" aria-expanded="${open}"><span class="hand signature">${entry.who}</span> <span class="entry__rank">old-timer</span></button>`
      : `<span class="hand signature">${entry.who}</span>${entry.you ? ' <span class="entry__rank">you</span>' : ''}`;
    const bio = open ? `<p class="entry__bio">${M.oldTimers[entry.who].bio} <span class="entry__deaths">Deceased ${count(M.oldTimers[entry.who].deaths)} times.</span></p>` : '';
    if (entry.kind === 'call') {
      const rank = entry.posthumous ? ' <span class="entry__rank">posthumously</span>' : '';
      if (entry.correct) {
        return `
          <li class="entry entry--call">
            <p class="entry__who">${who}${rank}</p>
            <p class="entry__fate"><span class="fate-word">right</span> <span class="hand entry__pay">+${entry.pay}</span></p>
            <p class="entry__ate">Called it with ${count(entry.standing)} theories standing.</p>
          </li>`;
      }
      return `
        <li class="entry entry--call entry--wrong">
          <p class="entry__who">${who}${rank}</p>
          <p class="entry__fate"><span class="fate-word">wrong</span></p>
          <p class="entry__ate"><s class="struck">${describeRule(entry.rule)}</s></p>
        </li>`;
    }
    const f = session.filter;
    const ix = traitIndices(entry.species);
    // Underline the trait the Log is being searched for.
    let words = nameOf(entry.species);
    if (f) {
      const needle = { cap: TRAITS[0].stat[ix[0]].replace(' cap', ''), colour: TRAITS[1].stat[ix[1]], marks: TRAITS[2].stat[ix[2]], stem: TRAITS[3].stat[ix[3]], ring: TRAITS[4].stat[ix[4]], under: TRAITS[5].stat[ix[5]] }[f.trait];
      words = words.replace(needle, `<mark class="found">${needle}</mark>`);
    }
    const died = entry.fate === 'died';
    return `
      <li class="entry entry--${entry.fate}">
        ${drawing(entry.species, 'entry__drawing')}
        <p class="entry__who">${who}</p>
        <p class="entry__fate">${mark(entry.fate, 'entry__mark')}<span class="fate-word${died ? ' dead-word' : ''}">${entry.fate}</span>${died ? '' : ` <span class="hand entry__pay">+${entry.pay}</span>`}</p>
        <p class="entry__ate">${words}</p>
        ${entry.remark ? `<p class="entry__remark hand">${entry.remark}</p>` : ''}
        ${bio}
      </li>`;
  };

  const register = (log) => {
    const f = session.filter;
    const shown = log
      .filter((e) => !f || (e.kind === 'eat' && traitIndices(e.species)[SLOT[f.trait]] === f.value))
      .slice()
      .reverse();

    let index;
    if (session.openTrait) {
      const t = TRAITS.find((x) => x.key === session.openTrait);
      index = `
        <div class="index index--values" role="group" aria-label="Search the Log by ${t.label}">
          <button type="button" class="index__back" data-trait="" aria-label="All traits">all</button>
          <span class="index__trait">${t.label}:</span>
          ${t.stat.map((label, value) => {
            const on = f && f.trait === t.key && f.value === value;
            return `<button type="button" class="index__tab" data-filter="${t.key}:${value}" aria-pressed="${Boolean(on)}">${label.replace(/ (cap|stem)$/, '')}${on ? penRing() : ''}</button>`;
          }).join('')}
        </div>`;
    } else {
      index = `
        <div class="index" role="group" aria-label="Search the Log by trait">
          ${TRAITS.map((t) => `<button type="button" class="index__tab" data-trait="${t.key}">${t.label}</button>`).join('')}
        </div>`;
    }

    let summary = '<p class="register__sub">who ate what, and what became of them</p>';
    if (f) {
      const t = TRAITS.find((x) => x.key === f.trait);
      summary = `<p class="register__sub register__sub--found">${capitalised(t.stat[f.value])}: ${countWords(statFor(log, f.trait, f.value))}</p>`;
    }

    return `
      <section class="register" aria-label="The Log">
        <header class="register__head">
          <div class="register__title-row">
            <h2 class="register__title">The Log</h2>
            ${summary}
          </div>
          ${index}
          <p class="register__columns" aria-hidden="true"><span>Forager, and what was eaten</span><span>Fate</span></p>
        </header>
        <ol class="register__entries" tabindex="0">
          ${shown.map(entryRow).join('')}
          <li class="register__foot">${f ? `<button type="button" class="link-button" data-filter="">Show the whole Log</button>` : 'Here the Log begins.'}</li>
        </ol>
      </section>`;
  };

  const counter = (state) => {
    let buttons;
    if (state === 'lived') {
      const more = bitesLeft() > 0;
      buttons = `
        ${button(more ? 'Stop' : 'Settle up', { data: { go: 'end' }, primary: !more })}
        ${button('Call it', { data: { go: 'call' } })}
        ${more ? button('Eat another', { primary: true, data: { act: 'another' } }) : ''}`;
    } else if (state === 'died') {
      buttons = `
        ${button('Call it', { data: { go: 'call' } })}
        ${button('Settle up', { primary: true, data: { go: 'end-dead' } })}`;
    } else if (IS_CALL.has(state)) {
      const c = session.call;
      const rule = c.a && c.b ? { a: c.a, b: c.b } : null;
      const ok = rule && !contradiction(rule, currentLog());
      buttons = `
        ${button('Back', { data: { act: 'back' } })}
        ${button('Sign and call it', { primary: true, disabled: !ok, data: { act: 'sign' } })}`;
    } else if (state === 'end' || state === 'end-dead') {
      buttons = button('Read the theories', { primary: true, data: { go: 'log' } });
    } else if (state === 'cracked') {
      buttons = button('Forage the second flush', { primary: true, data: { go: 'plate' } });
    } else {
      const canEat = state === 'selected' && session.chosen !== null;
      buttons = `
        ${button('Call it', { data: { go: 'call' }, disabled: state === 'chew' || Boolean(session.called) })}
        ${button('Eat it', { primary: true, disabled: !canEat, data: { act: 'eat' } })}`;
    }
    return `<footer class="counter">${buttons}</footer>`;
  };

  const STAGE_ONLY = new Set(['call', 'call-ok', 'call-empty', 'end', 'end-dead', 'cracked']);
  const IS_CALL = new Set(['call', 'call-ok', 'call-empty']);

  const book = (state) => {
    const log = currentLog();
    let stage;
    if (state === 'plate' || state === 'log') stage = plate(state) + (state === 'log' ? '' : session.eaten.length === 0 ? marginNote() : sittingNote());
    else if (state === 'selected') stage = plate(state) + docket(log);
    else if (state === 'chew') stage = plate(state) + chewing();
    else if (state === 'lived') stage = plate(state) + verdictLived();
    else if (state === 'died') stage = plate(state) + mourningCard(log);
    else if (IS_CALL.has(state)) stage = callForm(log);
    else if (state === 'end' || state === 'end-dead') stage = account(log);
    else stage = guidePage();
    return `
      <div class="book book--${state}${STAGE_ONLY.has(state) ? ' book--stage-only' : ''}${IS_CALL.has(state) ? ' book--form' : ''}">
        ${masthead(log, state)}
        <main class="stage">${stage}</main>
        ${register(state === 'cracked' ? M.cracked.next.log : log)}
        ${counter(state)}
      </div>`;
  };

  // --- routing and taps ------------------------------------------------------------

  const stateFromHash = () => {
    const name = location.hash.replace('#', '');
    return name in PRESETS ? name : 'inline';
  };

  let chewTimer = null;

  const render = () => {
    const state = stateFromHash();
    if (!arrivedByTap) session = { ...freshSession(), ...structuredClone(PRESETS[state]) };
    arrivedByTap = false;
    document.body.dataset.state = state;
    document.body.classList.toggle('is-feed', state === 'inline' || state === 'inline-old');
    const keepScroll = app.querySelector('.register__entries');
    const scrollTop = keepScroll ? keepScroll.scrollTop : 0;
    app.innerHTML = state === 'inline' ? feedCard() : state === 'inline-old' ? feedCardOld() : book(state);
    const entries = app.querySelector('.register__entries');
    if (entries) entries.scrollTop = state === 'log' && scrollTop === 0 ? 46 : scrollTop;
  };

  const go = (state) => {
    arrivedByTap = true;
    if (location.hash === '#' + state) render();
    else location.hash = state;
  };

  app.addEventListener('click', (event) => {
    const el = event.target.closest('button');
    if (!el || el.disabled) return;
    const state = stateFromHash();
    const d = el.dataset;

    if (d.go) return go(d.go);

    if (d.pick) {
      if (session.chosen === Number(d.pick)) {
        session.chosen = null;
        session.filter = null;
        return go('plate');
      }
      session.chosen = Number(d.pick);
      session.filter = null;
      session.openTrait = null;
      return go('selected');
    }

    if ('filter' in d) {
      if (d.filter === '') {
        session.filter = null;
      } else {
        const [trait, value] = d.filter.split(':');
        const same = session.filter && session.filter.trait === trait && session.filter.value === Number(value);
        session.filter = same ? null : { trait, value: Number(value) };
        session.openTrait = same ? session.openTrait : trait;
      }
      return go(state);
    }

    if ('trait' in d) {
      session.openTrait = d.trait || null;
      if (!d.trait) session.filter = null;
      return go(state);
    }

    if (d.bio) {
      session.bio = session.bio === Number(d.bio) ? null : Number(d.bio);
      return go(state);
    }

    if (d.blank) {
      session.call.active = d.blank;
      const lit = session.call[d.blank];
      session.call.has = lit ? lit.has : true;
      if (lit) session.call.tab = lit.trait;
      else {
        const other = session.call[d.blank === 'a' ? 'b' : 'a'];
        if (other && other.trait === session.call.tab) session.call.tab = TRAITS.find((t) => t.key !== other.trait).key;
      }
      return go(state);
    }

    if (d.tab) {
      session.call.tab = d.tab;
      session.call.has = true;
      return go(state);
    }

    if (d.has) {
      const c = session.call;
      c.has = d.has === '1';
      const lit = c[c.active];
      if (lit && lit.trait === c.tab) lit.has = c.has;
      return go(state);
    }

    if (d.chip) {
      const [trait, value, has] = d.chip.split(':');
      const c = session.call;
      c[c.active] = { trait, value: Number(value), has: has === '1' };
      const otherSlot = c.active === 'a' ? 'b' : 'a';
      if (!c[otherSlot]) {
        // on to the other blank, and to a trait that is still free
        c.active = otherSlot;
        c.has = true;
        c.tab = TRAITS.find((t) => t.key !== trait).key;
      }
      return go(state);
    }

    if (d.act === 'eat') {
      go('chew');
      clearTimeout(chewTimer);
      chewTimer = setTimeout(() => {
        const m = M.hand.find((x) => x.id === session.chosen);
        session.eaten.push(m.id);
        session.chosen = null;
        session.dead = m.deadly;
        go(m.deadly ? 'died' : 'lived');
      }, 2000);
      return;
    }

    if (d.act === 'another') {
      session.chosen = null;
      return go('plate');
    }

    if (d.act === 'back') {
      return go(session.dead ? 'died' : session.eaten.length ? 'lived' : 'plate');
    }

    if (d.act === 'sign') {
      const rule = { a: session.call.a, b: session.call.b };
      const log = currentLog();
      const left = log[log.length - 1].left;
      const correct = sameRule(rule, TRUE_RULE);
      session.called = { correct, rule, standing: left, pay: correct ? callPay(left) : 0 };
      return go(session.dead ? 'end-dead' : 'end');
    }

    if (d.act === 'share') {
      el.textContent = 'Shared under the pinned comment.';
      el.disabled = true;
    }
  });

  window.addEventListener('hashchange', render);
  render();
})();
