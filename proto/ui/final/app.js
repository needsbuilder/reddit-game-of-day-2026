// The reference design. location.hash picks a state; a few taps work from
// there (choose a figure, show only its like, eat, call) so the flow can be
// felt. Each function below that returns markup is one component for the
// React port; NOTES.md lists them with their states.

(() => {
  // Headless Chrome will not lay a window out narrower than 500px, so a
  // screenshot asked for at 390 wide is a 500px layout with its right side cut
  // off. "#plate@390" asks this page to show the state in a frame exactly 390px
  // wide, which is what a phone would lay out. See NOTES.md.
  const narrow = location.hash.match(/^#([\w-]*)@(\d+)$/);
  if (narrow && window.top === window) {
    document.body.innerHTML =
      `<iframe title="Probably Edible at ${narrow[2]}px" src="${location.pathname}#${narrow[1]}"
        style="display:block;border:0;width:${narrow[2]}px;height:100vh"></iframe>`;
    return;
  }

  const M = window.MOCK;
  const SP = window.SPECIMENS;
  const app = document.getElementById('app');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { count, cap, patchName } = M;
  const Count = (n) => cap(count(n));
  const plural = (n, one, many) => (n === 1 ? one : many);

  // --- marks: everything drawn by a hand or a stamp ---------------------------

  // data-cap lets the stylesheet put the bite marks on the rim of the cap.
  const specimen = (id, cls = '') =>
    `<img class="specimen ${cls}" data-cap="${M.TRAITS[0].values[M.traitIndices(id)[0]]}" src="${SP[id].uri}" alt="" draggable="false">`;

  const mark = (kind, cls = '') =>
    `<svg class="mark mark--${kind} ${cls}" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><use href="#mark-${kind}"/></svg>`;

  // The tick that is written in front of the reader is inline, so its stroke
  // can be drawn; every other tick is a <use> of the sorts.
  const drawnTick = (cls = '') =>
    `<svg class="mark mark--tick ${cls}" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="5.4" cy="21.6" r="1.5" fill="currentColor"/><path class="tick-stroke" pathLength="100" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5.2 21.6C9.4 23.8 12.4 28.6 14.6 35 18.8 21.4 26.6 10.2 36.6 4.2"/></svg>`;

  // The one selection mark: a pen loop round the chosen words. It stretches to
  // whatever it rings; the stroke keeps its width.
  const penRing = () =>
    `<svg class="pen-ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path pathLength="100" fill="none" stroke="currentColor" stroke-linecap="round" vector-effect="non-scaling-stroke" d="M56 4.5C28 1.5 4 9 4.5 20.5 5 33 32 37.5 57 36 81 34.5 96.5 28 95.5 17.5 94.5 7.5 70 2.5 42 6"/></svg>`;

  // A pencil box round the Log line a refusal cites.
  const pencilBox = () =>
    `<svg class="pencil-box" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-linecap="round" vector-effect="non-scaling-stroke" d="M1.5 5C30 2.5 70 3.5 98.6 2 99.4 32 98.4 68 99 96.5 68 98.6 30 97.4 1.2 98.8 .4 68 2 34 1.2 3.2"/></svg>`;

  // Pay as five ink dots. On the plate they sit on a tag tied to the stem; in
  // running text they are bare. Either way the number is said in words nearby
  // and in the accessible name of the figure.
  const TAG_TILT = [-2, 1.6, -1, 2.4, -1.6];
  const payTag = (n, i) => `
    <svg class="tag" style="--tilt:${TAG_TILT[i % 5]}deg" viewBox="0 0 60 30" aria-hidden="true" focusable="false">
      <path class="tag-string" d="M5 20.3C-4 12 13 5.5 30 .5"/>
      <path class="tag-card" d="M6 11.5H59.5V29H6L.5 23.6V16.9Z"/>
      <circle class="tag-eye" cx="5" cy="20.3" r="1.2"/>
      ${[0, 1, 2, 3, 4].map((k) => `<circle class="tag-dot${k < n ? ' tag-dot--on' : ''}" cx="${(12.2 + k * 10.6).toFixed(1)}" cy="20.3" r="${k < n ? 4.3 : 3.8}"/>`).join('')}
    </svg>`;
  const payDots = (n) =>
    `<span class="dots" aria-hidden="true">${'<i class="dot dot--on"></i>'.repeat(n)}${'<i class="dot"></i>'.repeat(5 - n)}</span>`;

  // Pencilled tally marks: four strokes and a slash for every five.
  const gates = (n) => {
    const lean = [0.6, -0.4, 0.8, -0.2, 0.5, -0.7, 0.3];
    let x = 2;
    let d = '';
    for (let i = 0; i < n; i++) {
      if (i % 5 === 4) {
        d += `M${(x - 21.5).toFixed(1)} 14.5L${(x - 2.5).toFixed(1)} 3.5`;
        x += 4.5;
        continue;
      }
      const l = lean[i % lean.length];
      d += `M${(x + l).toFixed(1)} ${2.5 + (i % 3) * 0.5}L${(x - l).toFixed(1)} ${15.5 - (i % 2)}`;
      x += 5;
    }
    const w = Math.max(4, Math.ceil(x - 2));
    return `<svg class="gates" width="${w}" height="18" viewBox="0 0 ${w} 18" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
  };

  // --- words ------------------------------------------------------------------

  /** "slate striped funnel cap": the head of a tag. */
  const shortName = (id) => SP[id].name.split(',')[0];
  /** ", slender stem, ringed, pores": the rest of it. */
  const restOfName = (id) => SP[id].name.slice(shortName(id).length);

  /** "slate scaly bell, crooked, bare, pores": the Log's abbreviated tag. */
  const shortWords = (id, filter) => {
    const idx = M.traitIndices(id);
    const words = M.TRAITS.map((t, slot) => {
      const word = t.values[idx[slot]];
      const hit = filter && filter.trait === t.key && filter.value === idx[slot];
      return hit ? `<span class="hit">${word}</span>` : word;
    });
    // species order is cap, colour, marks...; read as "colour marks cap, stem, ring, under"
    return `${words[1]} ${words[2]} ${words[0]}, ${words[3]}, ${words[4]}, ${words[5]}`;
  };

  /** "a striped funnel cap" for epitaphs. */
  const aMushroom = (id) => {
    const idx = M.traitIndices(id);
    const marks = M.TRAITS[2].values[idx[2]];
    const lead = marks === 'plain' ? M.TRAITS[1].values[idx[1]] : marks;
    return `${/^[aeiou]/.test(lead) ? 'an' : 'a'} ${lead} ${M.TRAITS[0].values[idx[0]]} cap`;
  };

  const tallyOf = (S) => {
    const eats = S.log.filter((e) => e.kind === 'eat');
    return {
      fed: new Set(eats.map((e) => e.who.uid)).size,
      dead: eats.filter((e) => e.fate === 'died').length,
      left: S.theories,
      was: S.was.slice(-2),
    };
  };

  // The tally is the keeper's running count: printed words, pencilled gates,
  // figures written in, and the earlier counts of theories struck through.
  const tally = (t) => `
    <p class="tally">
      <span class="sr">${t.fed} fed, ${t.dead} dead, ${t.left} ${plural(t.left, 'theory', 'theories')} left.</span>
      <span class="tally-item" aria-hidden="true">${gates(t.fed)}<b class="num">${t.fed}</b> fed</span>
      <span class="tally-item tally-item--dead" aria-hidden="true">${gates(t.dead)}<b class="num">${t.dead}</b> dead</span>
      <span class="tally-item tally-item--left" aria-hidden="true">${t.was.map((n) => `<s class="num tally-was">${n}</s>`).join('')}<b class="num">${t.left}</b> ${plural(t.left, 'theory', 'theories')} left</span>
    </p>`;

  // --- state ------------------------------------------------------------------

  const base = () => ({
    view: 'plate', // card | card-old | plate | stage | call | end | cracked
    phase: null, // stage only: chew | lived | died
    frozen: false, // a state opened by its hash holds still for the screenshot
    log: M.LOG.map((e) => ({ ...e })),
    theories: M.THEORIES_START,
    was: M.THEORIES_WAS.slice(), // earlier counts of theories, oldest first
    sel: null, // index into the hand
    eaten: [], // [{ fig, fate, pay }]
    banked: 0,
    dead: false,
    called: null, // null | { correct, pay, lost, standing }
    filter: null, // null | { trait, value }
    bio: null, // uid of the old-timer whose bio is open
    firstVisit: false,
    logScroll: 0,
    guess: { a: null, b: null, active: 'a' },
    callTrait: 'cap', // which trait's words the Call it table shows
    last: null, // what the last tasting did: { ruledOut, forfeit }
    // What the reader has just done, so only that is drawn in front of them:
    // select | sift | trait | word | chew | verdict. A state opened by its hash
    // (or reopened later) arrives settled, with nothing replayed.
    fresh: null,
  });

  const nextSeq = (S) => S.log.reduce((m, e) => Math.max(m, e.seq), 0) + 1;

  /** Write the viewer's tasting of hand[fig] into the Log. */
  const recordBite = (S, fig) => {
    const { species, pay } = M.HAND[fig];
    const died = M.ruleKills(M.RULE, species);
    const n = S.eaten.length;
    const before = S.theories;
    S.was.push(before);
    S.theories = M.THEORIES_AFTER[died ? 'died' : 'lived'][n];
    S.last = { ruledOut: before - S.theories, forfeit: died ? S.banked : 0 };
    S.eaten.push({ fig, fate: died ? 'died' : 'lived', pay: died ? 0 : pay });
    S.log.push({
      seq: nextSeq(S), kind: 'eat', who: M.YOU, species,
      fate: died ? 'died' : 'lived', pay: died ? 0 : pay,
      remark: died ? (n ? 'Went back for seconds.' : `Trusted ${aMushroom(species)}.`) : undefined,
    });
    if (died) { S.dead = true; S.banked = 0; } else { S.banked += pay; }
    return died;
  };

  const PRESETS = {
    inline: (S) => { S.view = 'card'; },
    'inline-old': (S) => { S.view = 'card-old'; },
    plate: (S) => { S.firstVisit = true; },
    selected: (S) => { S.sel = 0; },
    chew: (S) => { S.sel = 0; S.view = 'stage'; S.phase = 'chew'; S.frozen = true; },
    lived: (S) => { S.sel = 0; recordBite(S, 0); S.view = 'stage'; S.phase = 'lived'; },
    died: (S) => {
      recordBite(S, 0); S.sel = 2; recordBite(S, 2); S.view = 'stage'; S.phase = 'died';
    },
    call: (S) => {
      recordBite(S, 0); S.view = 'call';
      S.guess = {
        a: { trait: 'colour', value: 3, has: true },
        b: { trait: 'under', value: 1, has: true },
        active: 'b',
      };
      S.callTrait = 'under';
    },
    'call-empty': (S) => { S.view = 'call'; },
    'call-ok': (S) => {
      recordBite(S, 0); S.view = 'call';
      S.guess = { a: { ...M.RULE.a }, b: { ...M.RULE.b }, active: 'b' };
      S.callTrait = 'ring';
    },
    end: (S) => {
      recordBite(S, 0);
      S.log.push({ ...M.LATER_CALL, seq: nextSeq(S) });
      recordBite(S, 1);
      S.view = 'end';
    },
    'end-dead': (S) => { recordBite(S, 0); recordBite(S, 2); S.view = 'end'; },
    cracked: (S) => {
      S.view = 'cracked';
      S.log.push(...M.CRACKED.logTail.map((e) => ({ ...e })));
      S.was = [14, 9]; S.theories = 1;
    },
    log: (S) => {
      recordBite(S, 0);
      S.log.push({ ...M.LATER_CALL, seq: nextSeq(S) });
      S.sel = 1; S.filter = { trait: 'ring', value: 1 }; S.bio = M.OT.araminta.uid; S.logScroll = 150;
    },
  };
  const ORDER = Object.keys(PRESETS);

  let S = base();

  // --- the feed card ---------------------------------------------------------

  /** The eight latest fates: what was eaten, with its mark in the corner. */
  const lately = (S) => {
    const latest = S.log.filter((e) => e.kind === 'eat').slice(-8).reverse();
    const last = latest[0];
    return `
      <div class="lately">
        <p class="lately-label">Lately</p>
        <ol class="fates" aria-label="The eight latest fates, newest first">${latest.map((e) => `
          <li class="fate fate--${e.fate}">
            ${specimen(e.species)}${mark(e.fate === 'died' ? 'stamp' : 'tick')}
            <span class="sr">${e.who.name} ${e.fate}</span>
          </li>`).join('')}</ol>
        <p class="lately-who">Last to eat: ${last.who.name}, who <span class="fate-word fate-word--${last.fate}">${last.fate}</span>.</p>
      </div>`;
  };

  const cardHead = (p) => `
    <header class="card-head">
      <p class="card-no">${patchName(p.no)}</p>
      <p class="card-date"><span class="card-weekday">${p.weekday} </span>${p.date}</p>
    </header>`;

  const feedCard = (S) => `
    <article class="card">
      <div class="card-plate">
        ${cardHead(M.PATCH)}
        <div class="card-titles">
          <h1 class="card-title">Probably Edible</h1>
          <p class="card-form">${M.PATCH.form}</p>
        </div>
        <div class="card-figs">
          ${M.PATCH.cardFigs.map((id, i) => `
            <figure class="card-fig"><span class="card-art">${specimen(id)}</span><figcaption>Fig. ${i + 1}.</figcaption></figure>`).join('')}
        </div>
        <div class="card-foot">
          ${lately(S)}
          ${tally(tallyOf(S))}
          <button class="btn btn--primary" data-act="forage">Forage</button>
        </div>
      </div>
      <p class="imprint">${M.PATCH.footer}</p>
    </article>`;

  const feedCardOld = (S) => `
    <article class="card card--old">
      <div class="card-plate">
        ${cardHead(M.OLD)}
        <div class="card-titles">
          <h1 class="card-title">Probably Edible</h1>
          <p class="card-form card-form--rule">${M.OLD.rule}</p>
          <p class="card-result">Cracked in ${count(M.OLD.tastings)} tastings, <span class="deadly">${count(M.OLD.dead)} dead</span>.</p>
        </div>
        <div class="card-figs">
          ${M.OLD.figs.map((f, i) => `
            <figure class="card-fig card-fig--${f.fate}">
              <span class="card-art">${specimen(f.species)}${mark(f.fate === 'died' ? 'stamp' : 'tick', f.fate === 'died' ? 'mark--worn' : '')}</span>
              <figcaption>Fig. ${i + 1}, <span class="fate-word fate-word--${f.fate}">${f.fate === 'died' ? 'deadly' : 'edible'}</span></figcaption>
            </figure>`).join('')}
        </div>
        <div class="card-foot">
          <p class="card-door">${patchName(M.PATCH.no)} is open today:</p>
          ${tally(tallyOf(S))}
          <button class="btn btn--primary" data-act="forage">Forage today’s patch</button>
        </div>
      </div>
      <p class="imprint">${M.PATCH.footer}</p>
    </article>`;

  // --- the expanded page -----------------------------------------------------

  const runningHead = () => `
    <header class="runhead">
      <h1 class="runhead-title">Probably Edible</h1>
      <p class="runhead-patch">${patchName(M.PATCH.no)}<span class="runhead-date">, ${M.PATCH.date}</span></p>
    </header>`;

  const eatenAt = (S, fig) => S.eaten.find((b) => b.fig === fig) || null;
  const bitesLeft = (S) => (S.dead ? 0 : 3 - S.eaten.length);

  const figure = (S, fig) => {
    const { species, pay } = M.HAND[fig];
    const bite = eatenAt(S, fig);
    const selected = S.sel === fig && !bite;
    const cls = ['fig'];
    if (selected) cls.push('is-selected');
    if (S.sel !== null && !selected) cls.push('is-aside');
    if (bite) cls.push('is-eaten', `is-${bite.fate}`);
    const spoken = bite
      ? `Figure ${fig + 1}: ${SP[species].name}. You ate it and ${bite.fate}.`
      : `Figure ${fig + 1}: ${SP[species].name}. Pays ${pay} of 5.`;
    return `
      <button class="${cls.join(' ')}" data-act="select" data-fig="${fig}"
        aria-pressed="${selected}" aria-label="${spoken}" ${bite ? 'disabled' : ''}>
        <span class="fig-art">${specimen(species, bite ? 'bitten bite-3' : '')}${bite ? mark(bite.fate === 'died' ? 'stamp' : 'tick') : ''}</span>
        ${bite
          ? `<span class="fig-result">${bite.fate === 'died' ? 'died' : `+${bite.pay}`}</span>`
          : payTag(pay, fig)}
        <span class="fig-no">Fig. ${fig + 1}.${selected ? penRing() : ''}</span>
      </button>`;
  };

  const plate = (S) => `
    <section class="plate" aria-label="Your hand of five">
      <div class="plate-frame">
        <div class="plate-figs">${M.HAND.map((_, i) => figure(S, i)).join('')}</div>
      </div>
      <p class="plate-caption">${M.PATCH.form}</p>
    </section>`;

  // What the dots mean and how many bites there are, printed once as the
  // explanation of the plate. It gives way to the figures of whatever is chosen.
  const plateKey = () => `
    <ul class="key" aria-label="Explanation of the plate">
      <li>${payDots(4)} The dots on a tag are what it pays if you live. The less the Log knows of its like, the more.</li>
      <li class="key-more">Three bites a day at most. Die, and the day’s points go with you.</li>
      <li class="key-more key-most">Call it, once a day: name the rule.</li>
    </ul>`;

  /** A run of small ticks and crosses, one per tasting. */
  const marksRun = (s) =>
    `<span class="stat-marks" aria-hidden="true">${mark('tick').repeat(s.eaten - s.dead)}${mark('stamp').repeat(s.dead)}</span>`;
  const statWords = (s) =>
    s.eaten === 0 ? 'none eaten' : `${count(s.eaten)} eaten, ${s.dead ? `<span class="deadly">${count(s.dead)} dead</span>` : 'none dead'}`;
  const statSpoken = (s) =>
    s.eaten === 0 ? 'none eaten' : `${s.eaten} eaten, ${s.dead} dead`;

  const explain = (S) => {
    if (S.sel === null || eatenAt(S, S.sel)) {
      const left = bitesLeft(S);
      const lead = S.firstVisit
        ? `<p class="margin-note"><svg class="pen-arrow" viewBox="0 0 40 50" aria-hidden="true"><use href="#pen-arrow"/></svg>Tap a mushroom. See what happened to others like it.</p>`
        : S.eaten.length
          ? `<p class="explain-idle">${Count(S.banked)} banked. ${Count(left)} ${plural(left, 'bite', 'bites')} left: choose another, or stop.</p>`
          : '';
      return `<section class="explain explain--empty" aria-live="polite">${lead}${S.eaten.length ? '' : plateKey()}</section>`;
    }
    const { species, pay } = M.HAND[S.sel];
    const stats = M.traitStats(S.log, species);
    return `
      <section class="explain${S.filter ? ' is-sifted' : ''}" aria-live="polite">
        <p class="explain-tag"><span class="fig-ref">Fig. ${S.sel + 1}.</span> ${cap(shortName(species))}<span class="explain-rest">${restOfName(species)}</span>.
          <span class="explain-pay">${payDots(pay)} pays ${count(pay)}<span class="explain-rest"> if you live</span></span></p>
        <div class="stats" role="group" aria-label="What the Log says of others like it">
          ${stats.map((s) => {
            const on = S.filter && S.filter.trait === s.trait && S.filter.value === s.value;
            return `<button class="stat" data-act="sift" data-trait="${s.trait}" data-value="${s.value}" aria-pressed="${!!on}"
              aria-label="${s.label}: ${statSpoken(s)}. Show only these in the Log.">
              <span class="stat-label">${s.label}${on ? penRing() : ''}</span>${marksRun(s)}
              <span class="stat-count">${statWords(s)}</span></button>`;
          }).join('')}
        </div>
      </section>`;
  };

  // --- the Log ----------------------------------------------------------------

  // The book prints its old-timers; everybody else signs. An old-timer's name
  // opens a line about them.
  const whoName = (S, who) => {
    if (who.oldTimer) {
      return `<button class="who who--old" data-act="bio" data-uid="${who.uid}" aria-expanded="${S.bio === who.uid}"><span class="who-name">${who.name}</span> <span class="who-rank">old-timer</span></button>`;
    }
    return `${who.you ? '<span class="who-you">you</span> ' : ''}<span class="who who--signed">${who.name}</span>`;
  };

  // No two lines of handwriting sit exactly alike: each row leans by its own
  // fraction of a degree, so a name signed twice is not the same stamp twice.
  const lean = (seq) => `--lean:${(((seq * 37) % 9) - 4) * 0.3}deg;--drop:${((seq * 53) % 5) - 2}px`;

  const logRow = (S, e, cited) => {
    const no = `<span class="obs-no">${e.seq}.</span>`;
    const remark = e.remark ? `<span class="obs-remark">${e.remark}</span>` : '';
    const box = cited === e.seq ? pencilBox() : '';
    const cls = (more) => `obs ${more}${e.who.you ? ' obs--you' : ''}${cited === e.seq ? ' is-cited' : ''}`;
    if (e.kind === 'eat') {
      const died = e.fate === 'died';
      const bio = e.who.oldTimer && S.bio === e.who.uid
        ? `<span class="obs-bio">${e.who.bio} Deceased ${count(e.who.deaths)} times.</span>` : '';
      return `
        <li class="${cls(`obs--${e.fate}`)}" data-seq="${e.seq}" style="${lean(e.seq)}">
          ${no}
          <span class="obs-thumb">${specimen(e.species)}</span>
          <span class="obs-who">${whoName(S, e.who)}</span>
          <span class="obs-fate">${mark(died ? 'stamp' : 'tick')}<span class="obs-fate-word">${died ? 'died' : 'lived'}</span>${died ? '' : `<span class="obs-pay">+${e.pay}</span>`}</span>
          <span class="obs-what">${shortWords(e.species, S.filter)}</span>
          ${remark}${bio}${box}
        </li>`;
    }
    if (e.correct) {
      return `
        <li class="${cls('obs--call obs--right')}" data-seq="${e.seq}" style="${lean(e.seq)}">
          ${no}
          <span class="obs-who">${whoName(S, e.who)} <span class="obs-said">called it,</span></span>
          <span class="obs-fate">${mark('tick')}<span class="obs-fate-word">right</span><span class="obs-pay">+${e.pay}</span></span>
          <span class="obs-what">with ${count(e.standing)} theories still standing.</span>
          ${remark}${box}
        </li>`;
    }
    return `
      <li class="${cls('obs--call obs--wrong')}" data-seq="${e.seq}" style="${lean(e.seq)}">
        ${no}
        <span class="obs-who">${whoName(S, e.who)} <span class="obs-said">called it:</span></span>
        <span class="obs-fate"><span class="obs-fate-word">wrong</span></span>
        <span class="obs-what"><s class="struck">${M.describeRule(e.rule)}</s></span>
        ${remark}${box}
      </li>`;
  };

  const theLog = (S, opts = {}) => {
    let rows = S.log.slice().reverse();
    let sift = '';
    if (S.filter) {
      const slot = M.SLOT[S.filter.trait];
      rows = rows.filter((e) => e.kind === 'eat' && M.traitIndices(e.species)[slot] === S.filter.value);
      const s = { eaten: rows.length, dead: rows.filter((e) => e.fate === 'died').length };
      sift = `
        <p class="log-sift"><span class="log-sift-words">Only <span class="hit">${M.STAT[S.filter.trait][S.filter.value]}</span>: ${statWords(s)}.</span>
          <button class="btn-text" data-act="unsift">Show all</button></p>`;
    }
    const sub = opts.closed
      ? `of the ${M.CRACKED.flush} flush, closed`
      : S.view === 'plate' && S.sel !== null && !eatenAt(S, S.sel) && !S.filter
        ? 'tap a trait above to see only its like'
        : 'who ate what, and what became of them';
    return `
      <section class="log" aria-label="The Log">
        <header class="log-head">
          <h2 class="log-title">The Log</h2>
          <p class="log-sub">${sub}</p>
          ${tally(tallyOf(S))}
        </header>
        ${sift}
        <ol class="log-rows" tabindex="0" aria-label="Entries, newest first">
          ${rows.map((e) => logRow(S, e, opts.cited)).join('')}
          <li class="log-end">${S.filter ? 'No more like it.' : 'The flush opened with the old-timers, as it always does.'}</li>
        </ol>
      </section>`;
  };

  // --- the action bar -----------------------------------------------------------
  // Quiet action on the left, a pencilled note in the middle, the one primary
  // on the right under the thumb. An action that cannot be taken yet is not
  // drawn as a button: its place says what is wanted first.

  const bar = (...parts) => `<footer class="bar">${parts.filter(Boolean).join('')}</footer>`;
  const pencilNote = (text) => `<p class="bar-pencil">${text}</p>`;
  const primary = (act, label, opts = {}) => opts.wanted
    ? `<button class="btn btn--primary" data-act="${act}" disabled aria-label="${label}: ${opts.wanted}">${opts.wanted}</button>`
    : `<button class="btn btn--primary" data-act="${act}">${label}</button>`;
  const plain = (act, label, opts = {}) => opts.wanted
    ? `<button class="btn btn--plain" data-act="${act}" disabled aria-label="${label}: ${opts.wanted}">${opts.wanted}</button>`
    : `<button class="btn btn--plain" data-act="${act}">${label}</button>`;

  const bitesNote = (S) => {
    const left = bitesLeft(S);
    return pencilNote(`${left} ${plural(left, 'bite', 'bites')} left`);
  };

  const pagePlate = (S) => {
    const canEat = S.sel !== null && !eatenAt(S, S.sel) && bitesLeft(S) > 0;
    return `
      <main class="page page--plate">
        ${runningHead()}
        ${plate(S)}
        ${explain(S)}
        ${theLog(S)}
        ${bar(
          plain('call', 'Call it', S.called ? { wanted: 'Called already' } : {}),
          S.eaten.length ? plain('stop', 'Stop here') : bitesNote(S),
          primary('eat', 'Eat it', canEat ? {} : { wanted: 'Choose one to eat' })
        )}
      </main>`;
  };

  // --- chewing, living, dying -------------------------------------------------
  // The plate is re-set: the figure in the mouth is drawn large as the principal
  // figure, and the other four stay beside it at a smaller scale.

  const restFig = (S, i) => {
    const { species, pay } = M.HAND[i];
    const bite = eatenAt(S, i);
    const can = S.phase === 'lived' && !bite && bitesLeft(S) > 0;
    const spoken = bite
      ? `Figure ${i + 1}: ${SP[species].name}. You ate it and ${bite.fate}.`
      : `Figure ${i + 1}: ${SP[species].name}. Pays ${pay} of 5.`;
    return `
      <button class="rest-fig${bite ? ` is-eaten is-${bite.fate}` : ''}" data-act="pick" data-fig="${i}" aria-label="${spoken}" ${can ? '' : 'disabled'}>
        <span class="rest-art">${specimen(species, bite ? 'bitten bite-3' : '')}${bite ? mark(bite.fate === 'died' ? 'stamp' : 'tick') : ''}</span>
        <span class="rest-no">Fig. ${i + 1}.</span>
      </button>`;
  };

  const stage = (S) => {
    const fig = S.sel;
    const { species, pay } = M.HAND[fig];
    const who = M.YOU.name;
    const bites = S.phase === 'chew' ? (S.frozen ? 'bite-2' : '') : 'bite-3';
    const crumbs = `<svg class="crumbs" viewBox="0 0 100 40" aria-hidden="true" focusable="false"><path d="M12 9l3 5M30 20l-2 5M49 5l1 6M66 22l3 4M41 30l-3 3M82 10l-1 5M58 34l2 3"/></svg>`;

    let hand;
    let below = '';
    if (S.phase === 'chew') {
      hand = `
        <p class="stage-word">Chewing<span class="chew-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></p>
        <p class="stage-aside">It pays ${count(pay)} if you are still here in two seconds.</p>`;
    } else if (S.phase === 'lived') {
      const n = S.eaten.length;
      hand = `
        <p class="stage-result">${drawnTick()}<span class="stage-points" aria-label="${pay} points">+${pay}</span></p>
        <p class="stage-fate">You lived.</p>`;
      below = `
        <div class="stage-text">
          <p class="stage-line">${M.SURVIVAL[n - 1]}</p>
          <p class="stage-note">${Count(S.banked)} banked today. Your tasting ruled out ${count(S.last.ruledOut)} ${plural(S.last.ruledOut, 'theory', 'theories')}.${bitesLeft(S) ? '' : ' That was your third and last bite.'}</p>
        </div>`;
    } else {
      const second = S.eaten.length > 1;
      const epitaph = second ? `${who} went back for seconds.` : `Here lies ${who}, who trusted ${aMushroom(species)}.`;
      hand = `
        <p class="stage-fate stage-fate--died">You died.</p>
        <p class="stage-forfeit" aria-label="Points today: ${S.last.forfeit ? `${S.last.forfeit}, struck out. ` : ''}None.">${S.last.forfeit ? `<s class="struck">${S.last.forfeit}</s> ` : ''}0 <span class="stage-forfeit-word">points today</span></p>`;
      below = `
        <aside class="erratum">
          <h2 class="erratum-head">Erratum</h2>
          <p class="erratum-fix">Fig. ${fig + 1}, for <i>probably edible</i> read <i class="deadly">deadly</i>.</p>
          <p class="epitaph">${epitaph}</p>
          <p class="erratum-small"><span class="erratum-of">Of ${/^[aeiou]/.test(shortName(species)) ? 'an' : 'a'} ${shortName(species)}, this ${M.PATCH.weekday}.</span>
            Your death ruled out ${count(S.last.ruledOut)} ${plural(S.last.ruledOut, 'theory', 'theories')}. The patch is obliged.</p>
        </aside>`;
    }

    return `
      <section class="stage stage--${S.phase}" aria-label="What you ate">
        <div class="stage-frame">
          <div class="stage-fig">
            ${specimen(species, `bitten ${bites}`)}${crumbs}
            ${S.phase === 'died' ? mark('stamp', 'stage-mark mark--worn') : ''}
          </div>
          <div class="stage-hand" role="status">${hand}</div>
          <div class="stage-rest" aria-label="The rest of your hand">${M.HAND.map((_, i) => (i === fig ? '' : restFig(S, i))).join('')}</div>
          <p class="stage-caption"><span class="fig-ref">Fig. ${fig + 1}.</span> ${cap(shortName(species))}<span class="stage-caption-rest">${restOfName(species)}</span>.</p>
        </div>
        ${below}
      </section>`;
  };

  const pageStage = (S) => {
    let parts;
    if (S.phase === 'chew') {
      parts = [`<p class="bar-note">No going back now.</p>`];
    } else if (S.phase === 'lived') {
      parts = [
        plain('stop', 'Stop here'),
        bitesLeft(S) ? bitesNote(S) : '',
        bitesLeft(S) ? primary('another', 'Eat another') : primary('stop', 'See your day'),
      ];
    } else {
      parts = [
        plain('call', 'Call it anyway', S.called ? { wanted: 'Called already' } : {}),
        primary('stop', 'See your day'),
      ];
    }
    return `
      <main class="page page--stage page--${S.phase}">
        ${runningHead()}
        ${stage(S)}
        ${theLog(S)}
        ${bar(...parts)}
      </main>`;
  };

  // --- Call it -------------------------------------------------------------------

  const sameLiteral = (x, y) => x.trait === y.trait && x.value === y.value && x.has === y.has;
  const guessRule = (g) => (g.a && g.b ? { tier: 2, a: g.a, b: g.b } : null);
  const sameRule = (r, q) =>
    (sameLiteral(r.a, q.a) && sameLiteral(r.b, q.b)) || (sameLiteral(r.a, q.b) && sameLiteral(r.b, q.a));
  const callPay = (S) => 5 + 3 * Math.ceil(Math.log2(S.theories));

  /** The first Log entry a guess cannot live with, or null. */
  const contradiction = (S, rule) => {
    const said = `one that ${M.chipLabel(rule.a)} ${M.PATCH.joiner} ${M.chipLabel(rule.b)}`;
    const struck = S.log.find((e) => e.kind === 'call' && !e.correct && sameRule(e.rule, rule));
    if (struck) {
      return { entry: struck, text: `${struck.who.name} has already been wrong about that` };
    }
    const eats = S.log.filter((e) => e.kind === 'eat');
    const survivor = eats.find((e) => e.fate === 'lived' && M.ruleKills(rule, e.species));
    if (survivor) {
      return { entry: survivor, text: `${survivor.who.you ? 'You' : survivor.who.name} ate ${said}, and lived` };
    }
    const victim = eats.find((e) => e.fate === 'died' && !M.ruleKills(rule, e.species));
    if (victim) {
      return { entry: victim, text: `${victim.who.you ? 'You' : victim.who.name} died of one this would call wholesome` };
    }
    return null;
  };

  const verdict = (S) => {
    const rule = guessRule(S.guess);
    if (!rule) {
      return { ok: false, wanted: 'Fill both blanks', html: `<p class="verdict"><span><span class="verdict-head">Two conditions are wanted.</span> Fill both blanks from the words below. ${Count(S.theories)} theories still stand.</span></p>` };
    }
    const no = contradiction(S, rule);
    if (no) {
      const e = no.entry;
      return {
        ok: false,
        wanted: 'Declined',
        cited: e.seq,
        html: `<p class="verdict verdict--refused" role="status">
          ${e.kind === 'eat' ? `<span class="verdict-thumb">${specimen(e.species)}${mark(e.fate === 'died' ? 'stamp' : 'tick')}</span>` : ''}
          <span><span class="verdict-head">The Log says no.</span> ${no.text} (line&nbsp;<b class="num">${e.seq}</b>).
          <span class="verdict-terms">Declined, at no charge: change a blank.</span></span></p>`,
      };
    }
    const lost = S.banked - Math.floor(S.banked / 2);
    const risk = S.banked > 1
      ? `Wrong forfeits ${count(lost)} of your ${count(S.banked)} points and goes in the Log, struck through.`
      : 'Wrong goes in the Log, struck through.';
    return {
      ok: true,
      html: `<p class="verdict verdict--open" role="status"><span>
        <span class="verdict-head">The Log has no objection.</span>
        ${Count(S.theories)} theories stand, so right pays ${count(callPay(S))}. ${risk} Either way your sitting ends.</span></p>`,
    };
  };

  /** The form: a printed sentence with two blanks, filled in by hand. */
  const callForm = (S, v) => {
    const g = S.guess;
    const blank = (slot) => {
      const lit = g[slot];
      const ordinal = slot === 'a' ? 'First' : 'Second';
      return `<button class="blank${g.active === slot ? ' is-active' : ''}${lit ? '' : ' is-empty'}" data-act="blank" data-slot="${slot}"
        aria-pressed="${g.active === slot}" aria-label="${ordinal} blank: ${lit ? M.chipLabel(lit) : 'empty'}">${lit ? M.chipLabel(lit) : '&nbsp;'}</button>`;
    };
    const struck = S.log.filter((e) => e.kind === 'call' && !e.correct);
    return `
      <section class="call" aria-label="Call it">
        <header class="call-head">
          <h2 class="call-title">Form of Assertion</h2>
          <p class="call-terms">One to a forager, per day.${S.dead ? ' The deceased may apply.' : ''}</p>
        </header>
        <p class="call-preamble">I, <span class="signed">${M.YOU.name}</span>, hereby assert that it is</p>
        <p class="sentence">
          <span class="sentence-print">deadly if it</span> ${blank('a')}
          <span class="sentence-print joiner">${M.PATCH.joiner}</span> ${blank('b')}
        </p>
        ${v.html}
        ${struck.length ? `<p class="call-struck">Struck out already: ${struck.map((e) => `<s class="struck">${M.describeRule(e.rule)}</s> <span class="call-struck-who">${e.who.name}, line <b class="num">${e.seq}</b>.</span>`).join(' ')}</p>` : ''}
      </section>`;
  };

  /**
   * The words: six traits, then the chosen trait's words with the polarity
   * written out, two to a row. All of it sits just above the bar.
   */
  const callWords = (S) => {
    const g = S.guess;
    const active = g[g.active];
    const other = g[g.active === 'a' ? 'b' : 'a'];
    const which = g.active === 'a' ? 'first' : 'second';
    return `
      <section class="words" aria-label="Words for the ${which} blank">
        <p class="words-for">For the ${which} blank, a word about its</p>
        <div class="words-traits" role="group" aria-label="Trait">
          ${M.TRAITS.map((t) => {
            const taken = !!other && other.trait === t.key;
            const open = S.callTrait === t.key;
            return `<button class="words-trait${taken ? ' is-taken' : ''}" data-act="trait" data-trait="${t.key}" aria-pressed="${open}"
              ${taken ? `disabled aria-label="${t.label}: used in the other blank"` : ''}><span class="words-trait-word">${t.label}${open ? penRing() : ''}</span></button>`;
          }).join('')}
        </div>
        <div class="words-values" role="group" aria-label="${M.TRAITS[M.SLOT[S.callTrait]].label}">
          ${M.traitWords(S.callTrait).map((row) => row.map((lit) => {
            const on = !!active && sameLiteral(active, lit);
            return `<button class="word" data-act="word" data-trait="${lit.trait}" data-value="${lit.value}" data-has="${lit.has ? 1 : 0}" aria-pressed="${on}"><span class="word-text">${M.chipLabel(lit)}${on ? penRing() : ''}</span></button>`;
          }).join('')).join('')}
        </div>
      </section>`;
  };

  const pageCall = (S) => {
    const v = verdict(S);
    return `
      <main class="page page--call">
        ${runningHead()}
        ${callForm(S, v)}
        ${theLog(S, { cited: v.cited })}
        ${callWords(S)}
        ${bar(
          plain('back', 'Not yet'),
          pencilNote('one call a day'),
          primary('commit', 'Sign and call it', v.ok ? {} : { wanted: v.wanted })
        )}
      </main>`;
  };

  // --- the end card: the account, rendered -----------------------------------------

  const endCard = (S) => {
    const points = S.banked + (S.called && S.called.correct ? S.called.pay : 0);
    const lostToDeath = S.eaten.filter((b) => b.fate === 'lived').reduce((n, b) => n + b.pay, 0);
    const written = (now, was) => (was ? `<s class="struck">${was}</s> ${now}` : `${now}`);
    const items = S.eaten.map((b) => {
      const id = M.HAND[b.fig].species;
      return `
        <li class="bill-item">
          <span class="bill-what">To one ${shortName(id)}</span>
          <span class="bill-amount${b.fate === 'died' ? ' bill-amount--died' : ''}">${b.fate === 'died' ? `${mark('stamp')}died` : `+${b.pay}`}</span>
        </li>`;
    });
    if (S.called) {
      items.push(S.called.correct
        ? `<li class="bill-item"><span class="bill-what">To calling it, with ${count(S.called.standing)} theories standing</span><span class="bill-amount">+${S.called.pay}</span></li>`
        : `<li class="bill-item"><span class="bill-what">To calling it wrongly, struck through in the Log</span><span class="bill-amount">${S.called.lost ? `−${S.called.lost}` : 'nil'}</span></li>`);
    }
    const n = S.eaten.length;
    return `
      <section class="endcard" aria-label="Your day">
        <div class="end-hand" aria-hidden="true">
          ${M.HAND.map((h, i) => {
            const bite = eatenAt(S, i);
            const note = !bite ? '' : bite.fate === 'died' ? '<span class="end-fig-note end-fig-note--died">died</span>' : `<span class="end-fig-note">+${bite.pay}</span>`;
            return `<span class="end-fig${bite ? ` is-${bite.fate}` : ''}"><span class="end-art">${specimen(h.species, bite ? 'bitten bite-3' : '')}${bite ? mark(bite.fate === 'died' ? 'stamp' : 'tick') : ''}</span><span class="end-fig-no">Fig. ${i + 1}.</span>${note}</span>`;
          }).join('')}
        </div>
        <header class="account-head">
          <h2 class="account-title">Account rendered</h2>
          <p class="account-to"><span class="signed">${M.YOU.name}</span>, in account with the Patch</p>
        </header>
        <p class="end-fate end-fate--${S.dead ? 'died' : 'lived'}">
          <span class="end-fate-words">You ${S.dead ? 'died' : 'lived'}.${mark(S.dead ? 'stamp' : 'tick')}</span>
          <span class="end-ate">${n ? `${Count(n)} ${plural(n, 'mushroom', 'mushrooms')} eaten${S.dead ? ', one too many' : ''}.` : 'Nothing eaten.'}</span>
        </p>
        <ul class="bill">${items.join('')}</ul>
        <dl class="ledger">
          <div class="leader"><dt>Points today</dt><dd>${written(points, S.dead && lostToDeath ? lostToDeath : 0)}</dd></div>
          <div class="leader"><dt>Days foraged in a row</dt><dd>${M.VIEWER.streak}</dd></div>
          <div class="leader"><dt>Days since your last death</dt><dd>${written(S.dead ? 0 : M.VIEWER.daysSinceDeath, S.dead ? M.VIEWER.daysSinceDeath : 0)}</dd></div>
        </dl>
        <div class="end-patch"><span class="end-patch-label">The patch stands at</span> ${tally(tallyOf(S))}</div>
        <p class="end-share"><button class="btn-text" data-act="noop">Share this under the pinned comment</button></p>
        <p class="imprint">${M.PATCH.footer}</p>
      </section>`;
  };

  const pageEnd = (S) => `
    <main class="page page--end">
      ${runningHead()}
      ${endCard(S)}
      ${theLog(S)}
      ${bar(
        pencilNote(`${patchName(M.PATCH.no + 1).replace('Patch the', 'the')} opens tomorrow`),
        primary('noop', 'Read the theories')
      )}
    </main>`;

  // --- the field-guide page of a cracked flush ---------------------------------

  const pageCracked = (S) => {
    const C = M.CRACKED;
    return `
      <main class="page page--cracked">
        <header class="runhead runhead--guide">
          <h1 class="runhead-title">The Field Guide of ${M.PATCH.sub}</h1>
          <p class="runhead-patch">${patchName(M.PATCH.no)}, ${C.flush} flush</p>
        </header>
        <section class="guide" aria-label="The ${C.flush} flush, cracked">
          <div class="guide-top">
            <p class="guide-over">The rule of the ${C.flush} flush was this:</p>
            <h2 class="guide-rule">${C.rule}</h2>
            <p class="guide-record">Cracked in ${count(C.tastings)} tastings, <span class="deadly">${count(C.dead)} dead</span>.</p>
          </div>
          <div class="guide-figs">
            ${C.examples.map((x, i) => `
              <figure class="guide-fig guide-fig--${x.fate}">
                <span class="guide-art">${specimen(x.species)}${mark(x.fate === 'died' ? 'stamp' : 'tick', x.fate === 'died' ? 'mark--worn' : '')}</span>
                <figcaption><span class="fig-ref">Fig. ${'AB'[i]}.</span> ${x.caption} <span class="fate-word fate-word--${x.fate}">${x.verdict}</span></figcaption>
              </figure>`).join('')}
          </div>
          <dl class="honours">
            <div class="honour"><dt>The Canary</dt><dd><span class="signed">${C.canary.who}</span>, whose death ruled out ${count(C.canary.eliminated)} theories.</dd></div>
            <div class="honour"><dt>Called it</dt><dd><span class="signed">${C.calledIt.who}</span>, with ${count(C.calledIt.standing)} theories still standing.</dd></div>
            <div class="honour honour--errata"><dt>Errata</dt><dd>For <i>Major Thrupp</i> read <i>the late Major Thrupp</i>; and so for ${C.late.slice(0, -1).join(', ')} and ${C.late[C.late.length - 1]}.</dd></div>
          </dl>
          <div class="sprout">
            <div class="sprout-ground" aria-hidden="true">
              ${C.next.sprouts.map((id, i) => `<span class="sprout-fig sprout-fig--${i + 1}">${specimen(id)}</span>`).join('')}
            </div>
            <p class="sprout-words"><span class="sprout-lead">A ${C.next.ordinal} flush has come up.</span> ${C.next.form}</p>
          </div>
        </section>
        ${theLog(S, { closed: true })}
        ${bar(
          plain('reset', 'Its Log'),
          primary('reset', `Forage the ${C.next.ordinal} flush`)
        )}
      </main>`;
  };

  // --- render and behave -----------------------------------------------------

  const VIEWS = {
    card: feedCard,
    'card-old': feedCardOld,
    plate: pagePlate,
    stage: pageStage,
    call: pageCall,
    end: pageEnd,
    cracked: pageCracked,
  };

  const render = () => {
    document.documentElement.dataset.view = S.view;
    app.dataset.fresh = S.fresh || '';
    S.fresh = null;
    app.innerHTML = VIEWS[S.view](S);
    const rows = app.querySelector('.log-rows');
    if (!rows) return;
    const cited = rows.querySelector('.is-cited');
    if (cited) {
      // The line a refusal cites is brought into view, one line of context above it.
      rows.scrollTop = Math.max(0, cited.offsetTop - rows.offsetTop - 30);
    } else if (S.logScroll) {
      rows.scrollTop = S.logScroll;
    }
  };

  let chewTimers = [];
  const chew = () => {
    S.view = 'stage'; S.phase = 'chew'; S.frozen = false; S.fresh = 'chew';
    render();
    const art = app.querySelector('.stage-fig .specimen');
    const total = reducedMotion ? 900 : 2000;
    if (reducedMotion) {
      // No jolts and no bites arriving: the figure is simply shown bitten, and held.
      if (art) art.classList.add('bite-3');
    } else {
      [1, 2, 3].forEach((n) => {
        chewTimers.push(setTimeout(() => art && art.classList.add(`bite-${n}`), 350 + (n - 1) * 520));
      });
    }
    chewTimers.push(setTimeout(() => {
      const died = recordBite(S, S.sel);
      S.phase = died ? 'died' : 'lived';
      S.filter = null; S.fresh = 'verdict';
      render();
    }, total));
  };

  /** The first trait the other blank has not used: the table opens on it. */
  const freeTrait = (S) => {
    const g = S.guess;
    const other = g[g.active === 'a' ? 'b' : 'a'];
    const mine = g[g.active];
    if (mine) return mine.trait;
    return M.TRAITS.find((t) => !other || other.trait !== t.key).key;
  };

  const ACTIONS = {
    forage: () => { location.hash = 'plate'; },
    select: (el) => {
      const fig = Number(el.dataset.fig);
      S.sel = S.sel === fig ? null : fig;
      S.filter = null; S.firstVisit = false; S.logScroll = 0; S.fresh = 'select';
      render();
    },
    pick: (el) => {
      S.view = 'plate'; S.phase = null; S.sel = Number(el.dataset.fig); S.filter = null; S.logScroll = 0; S.fresh = 'select';
      render();
    },
    sift: (el) => {
      const f = { trait: el.dataset.trait, value: Number(el.dataset.value) };
      S.filter = S.filter && S.filter.trait === f.trait && S.filter.value === f.value ? null : f;
      S.logScroll = 0; S.fresh = 'sift';
      render();
    },
    unsift: () => { S.filter = null; S.logScroll = 0; render(); },
    bio: (el) => {
      const rows = app.querySelector('.log-rows');
      S.logScroll = rows ? rows.scrollTop : 0;
      S.bio = S.bio === el.dataset.uid ? null : el.dataset.uid;
      render();
    },
    eat: () => chew(),
    another: () => { S.view = 'plate'; S.phase = null; S.sel = null; S.logScroll = 0; render(); },
    stop: () => { S.view = 'end'; S.logScroll = 0; render(); },
    call: () => { S.view = 'call'; S.filter = null; S.callTrait = freeTrait(S); render(); },
    back: () => {
      if (S.dead) { S.view = 'stage'; S.phase = 'died'; } else { S.view = 'plate'; S.sel = null; }
      render();
    },
    blank: (el) => { S.guess.active = el.dataset.slot; S.callTrait = freeTrait(S); render(); },
    trait: (el) => { S.callTrait = el.dataset.trait; S.fresh = 'trait'; render(); },
    word: (el) => {
      const g = S.guess;
      g[g.active] = { trait: el.dataset.trait, value: Number(el.dataset.value), has: el.dataset.has === '1' };
      const otherSlot = g.active === 'a' ? 'b' : 'a';
      if (!g[otherSlot]) { g.active = otherSlot; S.callTrait = freeTrait(S); } else { S.fresh = 'word'; }
      render();
    },
    commit: () => {
      const rule = guessRule(S.guess);
      if (!rule || contradiction(S, rule)) return;
      const standing = S.theories;
      if (sameRule(rule, M.RULE)) {
        S.called = { correct: true, pay: callPay(S), standing };
        S.log.push({ seq: nextSeq(S), kind: 'call', who: M.YOU, correct: true, standing, pay: S.called.pay });
      } else {
        const lost = S.banked - Math.floor(S.banked / 2);
        S.banked -= lost;
        S.was.push(S.theories);
        S.theories -= 1;
        S.called = { correct: false, lost, standing };
        S.log.push({ seq: nextSeq(S), kind: 'call', who: M.YOU, correct: false, standing, lost, rule,
          remark: lost ? `${Count(lost)} ${plural(lost, 'point', 'points')} the poorer.` : undefined });
      }
      S.view = 'end';
      render();
    },
    reset: () => { location.hash = 'plate'; },
    noop: () => {},
  };

  app.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el || el.disabled) return;
    ACTIONS[el.dataset.act](el);
  });

  const fromHash = () => {
    chewTimers.forEach(clearTimeout);
    chewTimers = [];
    const key = location.hash.slice(1);
    S = base();
    (PRESETS[key] || PRESETS.plate)(S);
    render();
  };

  // Left and right arrows walk through the states, for whoever reviews this.
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    if (ev.target.closest && ev.target.closest('.log-rows')) return;
    const at = Math.max(0, ORDER.indexOf(location.hash.slice(1)));
    const to = (at + (ev.key === 'ArrowRight' ? 1 : ORDER.length - 1)) % ORDER.length;
    location.hash = ORDER[to];
  });

  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
