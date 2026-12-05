// The "printed plate" mock-up. location.hash picks a state; a few taps work
// from there (choose a figure, sift the Log, eat, call) so the flow can be felt.
// Each function below that returns markup is one component for the React port.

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

  // --- small pieces ---------------------------------------------------------

  // data-cap lets the stylesheet put the bite marks on the rim of the cap.
  const specimen = (id, cls = '') =>
    `<img class="specimen ${cls}" data-cap="${M.TRAITS[0].values[M.traitIndices(id)[0]]}" src="${SP[id].uri}" alt="" draggable="false">`;

  const mark = (kind, cls = '') =>
    `<svg class="mark mark--${kind} ${cls}" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><use href="#mark-${kind}"/></svg>`;

  // The two marks that are drawn in front of the reader are inline, so their
  // strokes can be animated; everything else is a <use> of the sorts.
  const drawnTick = (cls = '') =>
    `<svg class="mark mark--tick ${cls}" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="5.4" cy="21.6" r="1.5" fill="currentColor"/><path class="tick-stroke" pathLength="100" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5.2 21.6C9.4 23.8 12.4 28.6 14.6 35 18.8 21.4 26.6 10.2 36.6 4.2"/></svg>`;

  const penRing = () =>
    `<svg class="pen-ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path pathLength="100" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" vector-effect="non-scaling-stroke" d="M56 4.5C28 1.5 4 9 4.5 20.5 5 33 32 37.5 57 36 81 34.5 96.5 28 95.5 17.5 94.5 7.5 70 2.5 42 6"/></svg>`;

  const ornRule = () =>
    `<svg class="orn-rule" viewBox="0 0 120 8" aria-hidden="true" focusable="false"><use href="#orn-rule"/></svg>`;

  const payDots = (n) =>
    `<span class="dots" role="img" aria-label="pays ${n} of 5">${'<i class="dot dot--on"></i>'.repeat(n)}${'<i class="dot"></i>'.repeat(5 - n)}</span>`;

  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const tagWords = (id) => `${cap(SP[id].name)}.`;
  const NUMBER_WORDS = ['No', 'One', 'Two', 'Three'];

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

  /** "a slate funnel cap" for epitaphs. */
  const aMushroom = (id) => {
    const idx = M.traitIndices(id);
    const marks = M.TRAITS[2].values[idx[2]];
    const lead = marks === 'plain' ? M.TRAITS[1].values[idx[1]] : marks;
    return `${/^[aeiou]/.test(lead) ? 'an' : 'a'} ${lead} ${M.TRAITS[0].values[idx[0]]} cap`;
  };

  const whoName = (who) => {
    if (who.oldTimer) return `<span class="who who--old">${who.name}</span>`;
    if (who.you) return `<span class="who who--you">${who.name}</span>`;
    return `<span class="who">${who.name}</span>`;
  };

  const tallyOf = (S) => {
    const eats = S.log.filter((e) => e.kind === 'eat');
    const fed = new Set(eats.map((e) => e.who.uid)).size;
    const dead = eats.filter((e) => e.fate === 'died').length;
    return `${fed} fed, ${dead} dead, ${S.theories} theories left`;
  };

  // --- state ------------------------------------------------------------------

  const base = () => ({
    view: 'plate', // card | card-old | plate | stage | call | end | cracked
    phase: null, // stage only: chew | lived | died
    frozen: false, // a state opened by its hash holds still for the screenshot
    log: M.LOG.map((e) => ({ ...e })),
    theories: M.THEORIES_START,
    sel: null, // index into the hand
    eaten: [], // [{ fig, fate, pay }]
    banked: 0,
    dead: false,
    called: null, // null | { correct, pay, lost, standing }
    filter: null, // null | { trait, value }
    firstVisit: false,
    logScroll: 0,
    guess: { a: null, b: null, active: 'a' },
    last: null, // what the last tasting did: { ruledOut }
  });

  const nextSeq = (S) => S.log.reduce((m, e) => Math.max(m, e.seq), 0) + 1;

  /** Write the viewer's tasting of hand[fig] into the Log. */
  const recordBite = (S, fig) => {
    const { species, pay } = M.HAND[fig];
    const died = M.ruleKills(M.RULE, species);
    const n = S.eaten.length;
    const before = S.theories;
    S.theories = M.THEORIES_AFTER[died ? 'died' : 'lived'][n];
    S.last = { ruledOut: before - S.theories, forfeit: died ? S.banked : 0 };
    S.eaten.push({ fig, fate: died ? 'died' : 'lived', pay: died ? 0 : pay });
    S.log.push({
      seq: nextSeq(S), kind: 'eat', who: M.YOU, species,
      fate: died ? 'died' : 'lived', pay: died ? 0 : pay,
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
    },
    'call-ok': (S) => {
      recordBite(S, 0); S.view = 'call';
      S.guess = { a: { ...M.RULE.a }, b: { ...M.RULE.b }, active: 'b' };
    },
    end: (S) => {
      recordBite(S, 0);
      S.log.push({ ...M.LATER_CALL, seq: nextSeq(S) });
      recordBite(S, 1);
      S.view = 'end';
    },
    'end-dead': (S) => { recordBite(S, 0); recordBite(S, 2); S.view = 'end'; },
    cracked: (S) => { S.view = 'cracked'; },
    log: (S) => {
      recordBite(S, 0);
      S.log.push({ ...M.LATER_CALL, seq: nextSeq(S) });
      S.sel = 1; S.filter = { trait: 'ring', value: 1 }; S.logScroll = 64;
    },
  };
  const ORDER = Object.keys(PRESETS);

  let S = base();

  // --- the feed card ---------------------------------------------------------

  const fatesStrip = (S) => {
    const latest = S.log.filter((e) => e.kind === 'eat').slice(-8).reverse();
    return `<ol class="fates" aria-label="The eight latest fates">${latest.map((e) => `
      <li class="fate fate--${e.fate}">
        ${specimen(e.species)}${mark(e.fate === 'died' ? 'stamp' : 'tick')}
        <span class="sr">${e.who.name} ${e.fate}</span>
      </li>`).join('')}</ol>`;
  };

  const feedCard = (S) => `
    <article class="card">
      <div class="card-plate">
        <header class="card-head">
          <p class="card-no">Patch No. ${M.PATCH.no}</p>
          <p class="card-date">${M.PATCH.dateLong}</p>
          <h1 class="card-title">Probably Edible</h1>
          ${ornRule()}
        </header>
        <div class="card-figs">
          ${M.PATCH.cardFigs.map((id, i) => `
            <figure class="card-fig"><span class="card-art">${specimen(id)}</span><figcaption>Fig. ${i + 1}.</figcaption></figure>`).join('')}
        </div>
        <div class="card-foot">
          <p class="card-form">${M.PATCH.form}</p>
          ${fatesStrip(S)}
          <p class="tally">${tallyOf(S)}</p>
          <button class="btn btn--primary" data-act="forage">Forage</button>
        </div>
      </div>
      <p class="imprint">${M.PATCH.footer}</p>
    </article>`;

  const feedCardOld = (S) => `
    <article class="card card--old">
      <div class="card-plate">
        <header class="card-head">
          <p class="card-no">Patch No. ${M.OLD.no}</p>
          <p class="card-date">${M.OLD.dateLong}</p>
          <h1 class="card-title">Probably Edible</h1>
          ${ornRule()}
        </header>
        <div class="card-figs">
          ${M.OLD.figs.map((f, i) => `
            <figure class="card-fig card-fig--${f.fate}">
              <span class="card-art">${specimen(f.species)}${mark(f.fate === 'died' ? 'stamp' : 'tick')}</span>
              <figcaption>Fig. ${i + 1}, <span class="fate-word fate-word--${f.fate}">${f.fate === 'died' ? 'deadly' : 'edible'}</span></figcaption>
            </figure>`).join('')}
        </div>
        <div class="card-foot">
          <p class="card-form card-form--rule">${M.OLD.rule}</p>
          <p class="tally">${M.OLD.result}</p>
          <p class="card-door">Patch No. ${M.PATCH.no} is open today: ${tallyOf(S)}.</p>
          <button class="btn btn--primary" data-act="forage">Forage today’s patch</button>
        </div>
      </div>
      <p class="imprint">${M.PATCH.footer}</p>
    </article>`;

  // --- the expanded page -----------------------------------------------------

  const runningHead = (middle = 'Probably Edible') => `
    <header class="runhead">
      <p class="runhead-no">Patch No. ${M.PATCH.no}</p>
      <h1 class="runhead-title">${middle}</h1>
      <p class="runhead-date">${M.PATCH.dateShort}</p>
    </header>`;

  const eatenAt = (S, fig) => S.eaten.find((b) => b.fig === fig) || null;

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
        <span class="fig-no">Fig. ${fig + 1}.${selected ? penRing() : ''}</span>
        ${bite
          ? `<span class="fig-result">${bite.fate === 'died' ? 'died' : `+${bite.pay}`}</span>`
          : `<span class="dots" aria-hidden="true">${'<i class="dot dot--on"></i>'.repeat(pay)}${'<i class="dot"></i>'.repeat(5 - pay)}</span>`}
      </button>`;
  };

  const plate = (S) => `
    <section class="plate" aria-label="Your hand of five">
      <div class="plate-frame">
        <div class="plate-figs">${M.HAND.map((_, i) => figure(S, i)).join('')}</div>
      </div>
      <p class="plate-caption">${M.PATCH.form}</p>
    </section>`;

  const explain = (S) => {
    if (S.sel === null || eatenAt(S, S.sel)) {
      const note = S.firstVisit
        ? `<p class="margin-note"><svg class="pen-arrow" viewBox="0 0 40 50" aria-hidden="true"><use href="#pen-arrow"/></svg>Tap a mushroom. See what happened to others like it.</p>`
        : `<p class="explain-idle">${S.eaten.length
            ? `${S.banked} banked. ${NUMBER_WORDS[3 - S.eaten.length]} ${3 - S.eaten.length === 1 ? 'bite' : 'bites'} left: choose another, or stop.`
            : 'Choose a figure to see what the Log says of others like it.'}</p>`;
      return `<section class="explain explain--empty" aria-live="polite">${note}</section>`;
    }
    const { species, pay } = M.HAND[S.sel];
    const stats = M.traitStats(S.log, species);
    return `
      <section class="explain" aria-live="polite">
        <p class="explain-tag"><span class="fig-ref">Fig. ${S.sel + 1}.</span> ${tagWords(species)}
          <span class="explain-pay">${payDots(pay)} Pays ${pay} if you live.</span></p>
        <p class="explain-lead">Others like it, in the Log. Tap one to sift:</p>
        <div class="stats" role="group" aria-label="What the Log says of others like it">
          ${stats.map((s) => {
            const on = S.filter && S.filter.trait === s.trait && S.filter.value === s.value;
            const count = s.eaten === 0
              ? 'none eaten'
              : `${s.eaten} eaten, <span class="${s.dead ? 'stat-dead' : ''}">${s.dead || 'none'} dead</span>`;
            return `<button class="stat" data-act="sift" data-trait="${s.trait}" data-value="${s.value}" aria-pressed="${!!on}">
              <span class="stat-label">${s.label}</span><span class="stat-count">${count}</span></button>`;
          }).join('')}
        </div>
      </section>`;
  };

  const logRow = (e, filter) => {
    if (e.kind === 'eat') {
      const died = e.fate === 'died';
      return `
        <li class="obs obs--${e.fate}${e.who.you ? ' obs--you' : ''}">
          <span class="obs-no">${e.seq}.</span>
          <span class="obs-thumb">${specimen(e.species)}</span>
          <span class="obs-who">${whoName(e.who)}</span>
          <span class="obs-fate">${mark(died ? 'stamp' : 'tick')}<span class="obs-fate-word">${died ? 'died' : 'lived'}</span>${died ? '' : `<span class="obs-pay">+${e.pay}</span>`}</span>
          <span class="obs-what">${shortWords(e.species, filter)}${died && e.who.oldTimer ? `. <span class="obs-aside">Deceased ${e.who.deaths} times.</span>` : ''}</span>
        </li>`;
    }
    if (e.correct) {
      return `
        <li class="obs obs--call obs--right${e.who.you ? ' obs--you' : ''}">
          <span class="obs-no">${e.seq}.</span>
          <span class="obs-who">${whoName(e.who)} <span class="obs-said">called it with ${e.standing} theories standing.</span></span>
          <span class="obs-fate"><span class="obs-pay">+${e.pay}</span></span>
        </li>`;
    }
    return `
      <li class="obs obs--call obs--wrong${e.who.you ? ' obs--you' : ''}">
        <span class="obs-no">${e.seq}.</span>
        <span class="obs-who">${whoName(e.who)} <span class="obs-said">called it:</span></span>
        <span class="obs-fate"><span class="obs-fate-word">wrong</span></span>
        <span class="obs-what"><s class="struck">${M.describeRule(e.rule)}</s>${e.lost ? ` <span class="obs-aside">Lost ${e.lost} ${e.lost === 1 ? 'point' : 'points'}.</span>` : ''}</span>
      </li>`;
  };

  const theLog = (S) => {
    let rows = S.log.slice().reverse();
    let sift = '';
    if (S.filter) {
      const slot = M.SLOT[S.filter.trait];
      rows = rows.filter((e) => e.kind === 'eat' && M.traitIndices(e.species)[slot] === S.filter.value);
      const dead = rows.filter((e) => e.fate === 'died').length;
      sift = `
        <p class="log-sift"><span>Sifted for <span class="hit">${M.STAT[S.filter.trait][S.filter.value]}</span>: ${rows.length} eaten, ${dead || 'none'} dead.</span>
          <button class="btn-text" data-act="unsift">Show all</button></p>`;
    }
    return `
      <section class="log" aria-label="The Log">
        <header class="log-head">
          <h2 class="log-title">The Log</h2>
          <p class="tally" aria-live="polite">${tallyOf(S)}</p>
        </header>
        ${sift}
        <ol class="log-rows" tabindex="0" aria-label="Observations, newest first">
          ${rows.map((e) => logRow(e, S.filter)).join('')}
          <li class="log-end">${S.filter ? 'No more like it.' : 'The flush opened with the old-timers, as it always does.'}</li>
        </ol>
      </section>`;
  };

  const bar = (...buttons) => `<footer class="bar">${buttons.join('')}</footer>`;

  const pagePlate = (S) => {
    const canEat = S.sel !== null && !eatenAt(S, S.sel) && !S.dead && S.eaten.length < 3;
    const quiet = S.eaten.length && !S.dead
      ? `<button class="btn btn--plain" data-act="stop">Stop here</button>`
      : '';
    return `
      <main class="page page--plate">
        ${runningHead()}
        ${plate(S)}
        ${explain(S)}
        ${theLog(S)}
        ${bar(
          `<button class="btn btn--plain" data-act="call" ${S.called ? 'disabled' : ''}>Call it</button>`,
          quiet,
          `<button class="btn btn--primary" data-act="eat" ${canEat ? '' : 'disabled'}>Eat it</button>`
        )}
      </main>`;
  };

  // --- chewing, living, dying -------------------------------------------------

  const stage = (S) => {
    const fig = S.sel;
    const { species, pay } = M.HAND[fig];
    const who = M.YOU.name;
    const caption = `<p class="stage-caption"><span class="fig-ref">Fig. ${fig + 1}.</span> ${tagWords(species)}</p>`;

    if (S.phase === 'chew') {
      return `
        <section class="stage stage--chew" aria-live="polite">
          <div class="stage-frame">
            <div class="stage-fig">${specimen(species, `bitten ${S.frozen ? 'bite-2' : ''}`)}</div>
            ${caption}
          </div>
          <div class="stage-text">
            <p class="stage-line">Chewing<span class="chew-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></p>
            <p class="stage-note">It pays ${pay} if you are still here in two seconds.</p>
          </div>
        </section>`;
    }

    if (S.phase === 'lived') {
      const n = S.eaten.length;
      const left = 3 - n;
      return `
        <section class="stage stage--lived" aria-live="polite">
          <div class="stage-frame">
            <div class="stage-fig">
              ${specimen(species, 'bitten bite-3')}
              <span class="stage-result">${drawnTick()}<span class="stage-points" aria-label="${pay} points">+${pay}</span></span>
            </div>
            ${caption}
          </div>
          <div class="stage-text">
            <p class="stage-line">${M.SURVIVAL[n - 1]}</p>
            <p class="stage-note">${S.banked} banked today. Your tasting ruled out ${S.last.ruledOut} theories.
              ${left ? `${NUMBER_WORDS[left]} ${left === 1 ? 'bite' : 'bites'} left.` : 'That was your third and last bite.'}</p>
          </div>
        </section>`;
    }

    const second = S.eaten.length > 1;
    const epitaph = second ? `${who} went back for seconds.` : `Here lies ${who}, who trusted ${aMushroom(species)}.`;
    const forfeit = S.last.forfeit
      ? `Your ${S.last.forfeit} ${S.last.forfeit === 1 ? 'point is' : 'points are'} forfeit.`
      : 'Nothing banked, nothing lost.';
    return `
      <section class="stage stage--died" aria-live="polite">
        <div class="stage-frame">
          <div class="stage-fig">
            ${specimen(species, 'bitten bite-3')}
            ${mark('stamp', 'stage-mark mark--worn')}
          </div>
          ${caption}
        </div>
        <aside class="erratum">
          <h2 class="erratum-head">Erratum</h2>
          <p class="erratum-fix">Fig. ${fig + 1}, for <i>probably edible</i> read <i class="deadly">deadly</i>.</p>
          <p class="epitaph">${epitaph}</p>
          <p class="erratum-small">${forfeit} Your death is in the Log, and rules out ${S.last.ruledOut} theories.</p>
        </aside>
      </section>`;
  };

  const pageStage = (S) => {
    let buttons;
    if (S.phase === 'chew') {
      buttons = [`<p class="bar-note">No going back now.</p>`];
    } else if (S.phase === 'lived') {
      buttons = [
        `<button class="btn btn--plain" data-act="stop">Stop here, keep ${S.banked}</button>`,
        S.eaten.length < 3
          ? `<button class="btn btn--primary" data-act="another">Eat another</button>`
          : `<button class="btn btn--primary" data-act="stop">See your day</button>`,
      ];
    } else {
      buttons = [
        `<button class="btn btn--plain" data-act="call" ${S.called ? 'disabled' : ''}>Call it anyway</button>`,
        `<button class="btn btn--primary" data-act="stop">See your day</button>`,
      ];
    }
    return `
      <main class="page page--stage page--${S.phase}">
        ${runningHead()}
        ${stage(S)}
        ${theLog(S)}
        ${bar(...buttons)}
      </main>`;
  };

  // --- Call it -------------------------------------------------------------------

  /** The first Log entry a guess cannot live with, or null. */
  const contradiction = (S, rule) => {
    const eats = S.log.filter((e) => e.kind === 'eat');
    const survivor = eats.find((e) => e.fate === 'lived' && M.ruleKills(rule, e.species));
    if (survivor) {
      return { entry: survivor, text: `${survivor.who.you ? 'You' : survivor.who.name} ate one and lived` };
    }
    const victim = eats.find((e) => e.fate === 'died' && !M.ruleKills(rule, e.species));
    if (victim) {
      return { entry: victim, text: `${victim.who.you ? 'You' : victim.who.name} died of one this calls safe` };
    }
    return null;
  };

  const sameLiteral = (x, y) => x.trait === y.trait && x.value === y.value && x.has === y.has;
  const guessRule = (g) => (g.a && g.b ? { tier: 2, a: g.a, b: g.b } : null);
  const isTrueRule = (r) =>
    (sameLiteral(r.a, M.RULE.a) && sameLiteral(r.b, M.RULE.b)) ||
    (sameLiteral(r.a, M.RULE.b) && sameLiteral(r.b, M.RULE.a));
  const callPay = (S) => 5 + 3 * Math.ceil(Math.log2(S.theories));
  const opposite = (lit) =>
    lit.trait === 'ring' ? { ...lit, value: 1 - lit.value } : { ...lit, has: !lit.has };

  const verdict = (S) => {
    const rule = guessRule(S.guess);
    if (!rule) {
      return { ok: false, html: `<p class="verdict">Fill both blanks from the table. ${S.theories} theories still stand.</p>` };
    }
    const no = contradiction(S, rule);
    if (no) {
      return {
        ok: false,
        html: `<p class="verdict verdict--refused" role="status">
          <span class="verdict-thumb">${specimen(no.entry.species)}${mark(no.entry.fate === 'died' ? 'stamp' : 'tick')}</span>
          <span><span class="verdict-head">The Log says no.</span> ${no.text} (No.&nbsp;${no.entry.seq}).
          Nothing spent: change a blank.</span></p>`,
      };
    }
    const risk = S.banked > 1
      ? `Wrong halves your ${S.banked} points and is printed, struck through.`
      : 'Wrong is printed in the Log, struck through.';
    return {
      ok: true,
      html: `<p class="verdict verdict--open" role="status"><span>
        <span class="verdict-head">Nothing in the Log says no.</span>
        ${S.theories} theories stand, so right pays ${callPay(S)}. ${risk}</span></p>`,
    };
  };

  const callBuilder = (S) => {
    const g = S.guess;
    const blank = (slot) => {
      const lit = g[slot];
      const ordinal = slot === 'a' ? 'First' : 'Second';
      return `<button class="blank${g.active === slot ? ' is-active' : ''}${lit ? '' : ' is-empty'}" data-act="blank" data-slot="${slot}"
        aria-pressed="${g.active === slot}" aria-label="${ordinal} blank: ${lit ? M.chipLabel(lit) : 'empty'}">${lit ? M.chipLabel(lit) : '&nbsp;'}</button>`;
    };
    const active = g[g.active];
    const other = g[g.active === 'a' ? 'b' : 'a'];
    const v = verdict(S);
    return {
      ok: v.ok,
      html: `
      <section class="call" aria-label="Call it">
        <h2 class="call-title">Call it</h2>
        <p class="call-lead">${S.dead ? 'The dead may still call, once.' : 'Once a day, and it ends your sitting.'} Fill the blanks.</p>
        <p class="sentence">
          <span class="sentence-print">Deadly if it</span> ${blank('a')}
          <span class="sentence-print joiner">${M.PATCH.joiner}</span> ${blank('b')}
        </p>
        <button class="btn-text call-flip" data-act="flip" ${active ? '' : 'disabled'}>${active
          ? `Turn the ${g.active === 'a' ? 'first' : 'second'} blank round: “${M.chipLabel(opposite(active))}”`
          : 'Pick a word for the blank below'}</button>
        ${v.html}
        <div class="chips" role="group" aria-label="Words for the ${g.active === 'a' ? 'first' : 'second'} blank">
          ${M.TRAITS.map((t) => {
            const taken = other && other.trait === t.key;
            return `<div class="chip-row${taken ? ' is-taken' : ''}" style="--n:${t.values.length}">
              <span class="chip-trait">${t.short}</span>
              ${t.values.map((word, value) => {
                const on = active && active.trait === t.key && active.value === value;
                const inOther = other && other.trait === t.key && other.value === value;
                return `<button class="chip${inOther ? ' is-used' : ''}" data-act="chip" data-trait="${t.key}" data-value="${value}"
                  aria-pressed="${!!on}" ${taken ? 'disabled' : ''}>${word}</button>`;
              }).join('')}
            </div>`;
          }).join('')}
        </div>
      </section>`,
    };
  };

  const pageCall = (S) => {
    const built = callBuilder(S);
    return `
      <main class="page page--call">
        ${runningHead()}
        ${built.html}
        ${theLog(S)}
        ${bar(
          `<button class="btn btn--plain" data-act="back">Back to the plate</button>`,
          `<button class="btn btn--primary" data-act="commit" ${built.ok ? '' : 'disabled'}>Call it</button>`
        )}
      </main>`;
  };

  // --- the end card ------------------------------------------------------------

  const endCard = (S) => {
    const points = S.banked + (S.called && S.called.correct ? S.called.pay : 0);
    const lostToDeath = S.eaten.filter((b) => b.fate === 'lived').reduce((n, b) => n + b.pay, 0);
    const leaders = [
      ['Points today', S.dead && lostToDeath ? `<s class="struck">${lostToDeath}</s> ${points}` : `${points}`],
      ['Days foraged in a row', `${M.VIEWER.streak}`],
      ['Days since your last death', `${S.dead ? 0 : M.VIEWER.daysSinceDeath}`],
    ];
    let callLine = '';
    if (S.called) {
      callLine = S.called.correct
        ? `<p class="end-call">You called it with ${S.called.standing} theories standing: ${S.called.pay} of those points.</p>`
        : `<p class="end-call">You called it wrong${S.called.lost ? `, and lost ${S.called.lost}` : ''}. It is in the Log, struck through.</p>`;
    }
    return `
      <section class="endcard" aria-label="Your day">
        <div class="end-hand" aria-hidden="true">
          ${M.HAND.map((h, i) => {
            const bite = eatenAt(S, i);
            const note = !bite ? '' : bite.fate === 'died' ? '<span class="end-fig-note end-fig-note--died">died</span>' : `<span class="end-fig-note">+${bite.pay}</span>`;
            return `<span class="end-fig${bite ? ` is-${bite.fate}` : ''}"><span class="end-art">${specimen(h.species, bite ? 'bitten bite-3' : '')}${bite ? mark(bite.fate === 'died' ? 'stamp' : 'tick') : ''}</span><span class="end-fig-no">Fig. ${i + 1}.</span>${note}</span>`;
          }).join('')}
        </div>
        <h2 class="end-fate end-fate--${S.dead ? 'died' : 'lived'}">You ${S.dead ? 'died' : 'lived'}.${mark(S.dead ? 'stamp' : 'tick')}</h2>
        <p class="end-ate">${S.eaten.length
          ? `${NUMBER_WORDS[S.eaten.length]} ${S.eaten.length === 1 ? 'mushroom' : 'mushrooms'} eaten${S.dead ? ', one too many' : ''}.`
          : 'Nothing eaten.'}</p>
        ${ornRule()}
        <dl class="leaders">
          ${leaders.map(([k, v]) => `<div class="leader"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
        </dl>
        ${callLine}
        <p class="end-patch">The patch: ${tallyOf(S)}.</p>
        <div class="end-acts">
          <button class="btn btn--primary" data-act="noop">Read the theories</button>
          <button class="btn-text" data-act="noop">Share under the pinned comment</button>
        </div>
        <p class="imprint">${M.PATCH.footer}</p>
      </section>`;
  };

  const pageEnd = (S) => `
    <main class="page page--end">
      ${runningHead()}
      ${endCard(S)}
      ${theLog(S)}
    </main>`;

  // --- the field-guide page of a cracked flush ---------------------------------

  const pageCracked = () => {
    const C = M.CRACKED;
    return `
      <main class="page page--cracked">
        ${runningHead('The Field Guide')}
        <section class="guide" aria-label="The first flush, cracked">
          <p class="guide-over">Patch No. ${M.PATCH.no}, the ${C.flush}. The rule was this:</p>
          <h2 class="guide-rule">${C.rule}</h2>
          ${ornRule()}
          <div class="guide-figs">
            ${C.examples.map((x, i) => `
              <figure class="guide-fig guide-fig--${x.fate}">
                <span class="guide-art">${specimen(x.species)}${mark(x.fate === 'died' ? 'stamp' : 'tick', x.fate === 'died' ? 'mark--worn' : '')}</span>
                <figcaption>Fig. ${'AB'[i]}. <span class="fate-word fate-word--${x.fate}">${x.caption}</span></figcaption>
              </figure>`).join('')}
          </div>
          <p class="guide-record">${C.record}</p>
        </section>
        <section class="guide-notes">
          <dl class="honours">
            <div class="honour"><dt>The Canary</dt><dd>${C.canary.who}, ${C.canary.text}</dd></div>
            <div class="honour"><dt>Called it</dt><dd>${C.calledIt.who}, ${C.calledIt.text}</dd></div>
            <div class="honour honour--errata"><dt>Errata</dt><dd>For <i>Major Thrupp</i> read <i>the late Major Thrupp</i>; and so for u/dampsocks, u/saltmarsh_ian and u/marrowfat.</dd></div>
          </dl>
          <div class="sprout">
            <h3 class="sprout-title">${C.next.title}</h3>
            <div class="sprout-row" aria-hidden="true">
              ${C.next.sprouts.map((id, i) => `<span class="sprout-fig sprout-fig--${i + 1}">${specimen(id)}</span>`).join('')}
            </div>
            <p class="sprout-form">${C.next.form}</p>
          </div>
        </section>
        ${bar(
          `<button class="btn btn--plain" data-act="reset">Back to the Log</button>`,
          `<button class="btn btn--primary" data-act="reset">The second flush</button>`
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
    app.innerHTML = VIEWS[S.view](S);
    const rows = app.querySelector('.log-rows');
    if (rows && S.logScroll) rows.scrollTop = S.logScroll;
  };

  let chewTimers = [];
  const chew = () => {
    S.view = 'stage'; S.phase = 'chew'; S.frozen = false;
    render();
    const art = app.querySelector('.stage-fig .specimen');
    const total = reducedMotion ? 900 : 2000;
    if (!reducedMotion) {
      [1, 2, 3].forEach((n) => {
        chewTimers.push(setTimeout(() => art && art.classList.add(`bite-${n}`), 350 + (n - 1) * 520));
      });
    }
    chewTimers.push(setTimeout(() => {
      const died = recordBite(S, S.sel);
      S.phase = died ? 'died' : 'lived';
      S.filter = null;
      render();
    }, total));
  };

  const ACTIONS = {
    forage: () => { location.hash = 'plate'; },
    select: (el) => {
      const fig = Number(el.dataset.fig);
      S.sel = S.sel === fig ? null : fig;
      S.filter = null; S.firstVisit = false; S.logScroll = 0;
      render();
    },
    sift: (el) => {
      const f = { trait: el.dataset.trait, value: Number(el.dataset.value) };
      S.filter = S.filter && S.filter.trait === f.trait && S.filter.value === f.value ? null : f;
      S.logScroll = 0;
      render();
    },
    unsift: () => { S.filter = null; S.logScroll = 0; render(); },
    eat: () => chew(),
    another: () => { S.view = 'plate'; S.phase = null; S.sel = null; render(); },
    stop: () => { S.view = 'end'; render(); },
    call: () => { S.view = 'call'; S.filter = null; render(); },
    back: () => {
      if (S.dead) { S.view = 'stage'; S.phase = 'died'; } else { S.view = 'plate'; S.sel = null; }
      render();
    },
    blank: (el) => { S.guess.active = el.dataset.slot; render(); },
    chip: (el) => {
      const g = S.guess;
      g[g.active] = { trait: el.dataset.trait, value: Number(el.dataset.value), has: true };
      const otherSlot = g.active === 'a' ? 'b' : 'a';
      if (!g[otherSlot]) g.active = otherSlot;
      render();
    },
    flip: () => {
      const g = S.guess;
      if (g[g.active]) g[g.active] = opposite(g[g.active]);
      render();
    },
    commit: () => {
      const rule = guessRule(S.guess);
      if (!rule || contradiction(S, rule)) return;
      const standing = S.theories;
      if (isTrueRule(rule)) {
        S.called = { correct: true, pay: callPay(S), standing };
        S.log.push({ seq: nextSeq(S), kind: 'call', who: M.YOU, correct: true, standing, pay: S.called.pay });
      } else {
        const lost = S.banked - Math.floor(S.banked / 2);
        S.banked -= lost;
        S.theories -= 1;
        S.called = { correct: false, lost, standing };
        S.log.push({ seq: nextSeq(S), kind: 'call', who: M.YOU, correct: false, standing, lost, rule });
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
