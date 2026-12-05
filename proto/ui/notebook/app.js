// The notebook mock-up: one function per component, one preset per #state.
// Plain strings into innerHTML. Everything a port needs is the markup these
// functions produce and the class names in style.css.

(() => {
  const M = window.MOCK;
  const SP = window.SPECIMENS;
  const root = document.getElementById('root');

  // --- rules and species, the little of them the mock needs ---------------------
  const RADIX = [5, 4, 4, 3, 2, 3];
  const traitIndices = (id) => {
    const out = [];
    let rest = id;
    for (let t = RADIX.length - 1; t >= 0; t--) {
      out[t] = rest % RADIX[t];
      rest = Math.floor(rest / RADIX[t]);
    }
    return out;
  };
  const slotOf = (trait) => M.TRAITS.findIndex((t) => t.key === trait);
  const holds = (lit, id) => (traitIndices(id)[slotOf(lit.trait)] === lit.value) === lit.has;
  const ruleKills = (rule, id) => holds(rule.a, id) && holds(rule.b, id);
  const chipLabel = (lit) => M.SAID[lit.trait][lit.value][lit.has ? 0 : 1];
  const sentence = (rule) => `Deadly if it ${chipLabel(rule.a)} ${M.patch.joiner} ${chipLabel(rule.b)}.`;
  const sameLit = (p, q) => p && q && p.trait === q.trait && p.value === q.value && p.has === q.has;

  /** "slate plain bell cap": colour, markings and cap, as on an epitaph. */
  const shortName = (id) => {
    const [cap, colour, marks] = traitIndices(id);
    return `${M.TRAITS[1].values[colour]} ${M.TRAITS[2].values[marks]} ${M.TRAITS[0].values[cap]} cap`;
  };

  /** log.ts traitStats: for each of this species' six values, eaten and dead. */
  const traitStats = (log, id) => {
    const mine = traitIndices(id);
    return M.TRAITS.map((t, slot) => {
      const stat = { trait: t.key, value: mine[slot], label: M.STAT[t.key][mine[slot]], eaten: 0, dead: 0 };
      for (const e of log) {
        if (e.kind !== 'eat' || traitIndices(e.species)[slot] !== stat.value) continue;
        stat.eaten += 1;
        if (e.fate === 'died') stat.dead += 1;
      }
      return stat;
    });
  };

  /** The first Log entry a guess cannot survive, or null. */
  const contradiction = (rule, log) => {
    for (const e of log) {
      if (e.kind === 'call') {
        if (!e.correct && ((sameLit(e.rule.a, rule.a) && sameLit(e.rule.b, rule.b)) ||
            (sameLit(e.rule.a, rule.b) && sameLit(e.rule.b, rule.a)))) {
          return { entry: e, why: `${e.who.name} already called that. It is struck out` };
        }
        continue;
      }
      const kills = ruleKills(rule, e.species);
      const who = e.who.you ? 'You' : e.who.name;
      if (kills && e.fate === 'lived') return { entry: e, why: `${who} ate one and lived` };
      if (!kills && e.fate === 'died') return { entry: e, why: `${who} died of one it would spare` };
    }
    return null;
  };

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // --- small marks ----------------------------------------------------------------
  const tick = (cls = '') => `<svg class="mark mark--tick ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#mark-tick"/></svg>`;
  const cross = (cls = '') => `<svg class="mark mark--cross ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#mark-cross"/></svg>`;
  const penLine = (cls = '') => `<svg class="penline ${cls}" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><use href="#pen-line"/></svg>`;

  /** Pencilled tally marks: four strokes and a slash for every five. */
  const tallyMarks = (n) => {
    let x = 2;
    let d = '';
    const lean = [0.6, -0.4, 0.9, -0.2, 0.5, -0.7, 0.3];
    for (let i = 0; i < n; i++) {
      const inGate = i % 5;
      if (inGate === 4) {
        d += `M${x - 24} 15.5 L${x - 1.5} 3.5 `;
        x += 5;
        continue;
      }
      const l = lean[i % lean.length];
      d += `M${x + l} ${2.5 + (i % 3) * 0.5} L${x - l} ${16.5 - (i % 2)} `;
      x += 5.5;
    }
    const width = Math.max(6, x);
    return `<svg class="tallymarks" width="${width}" height="19" viewBox="0 0 ${width} 19" aria-hidden="true"><path d="${d}"/></svg>`;
  };

  /** Five ink dots, `pay` of them filled. The number is in the accessible name. */
  const payDots = (pay) =>
    `<span class="dots" role="img" aria-label="pays ${pay} of 5">${[0, 1, 2, 3, 4]
      .map((i) => `<i class="dot${i < pay ? ' is-inked' : ''}"></i>`)
      .join('')}</span>`;

  // --- the specimen, tied on with string and tagged --------------------------------
  // One SVG over the drawing: the string round the stem, the string down to the
  // tag, and the tag with its pay dots. viewBox 200 x 340: the drawing takes the
  // top 240, the tag hangs in the bottom 100.
  const twine = (item, withDots) => {
    const { x, y, w } = item.tie;
    const kx = x + w / 2 + 3;
    const ky = y + 3;
    const ex = item.flip ? 178 : 22;
    const ey = 298;
    const dots = [0, 1, 2, 3, 4]
      .map((i) => {
        const inked = item.flip ? i >= 5 - item.pay : i < item.pay;
        return `<circle class="tag__dot${inked ? ' is-inked' : ''}" cx="${31 + i * 27}" cy="${(i % 2) * 1.2 - 0.6}" r="9.5"/>`;
      })
      .join('');
    return `
      <svg class="specimen__twine" viewBox="0 0 200 340" aria-hidden="true">
        <path class="twine" d="M${x - w / 2 - 4} ${y - 3} q${w / 2 + 4} 8 ${w + 8} 0 M${x - w / 2 - 4} ${y + 3} q${w / 2 + 4} 8 ${w + 8} 0"/>
        <path class="twine" d="M${kx} ${ky - 2} c7 -7 11 3 1 5"/>
        <g class="specimen__hang" style="transform-origin:${kx}px ${ky}px">
          <path class="twine" d="M${kx} ${ky} C${kx + (item.flip ? 10 : -6)} ${ky + 46} ${ex} ${ey - 52} ${ex} ${ey}"/>
          <g transform="translate(${ex} ${ey}) rotate(${item.tilt})${item.flip ? ' scale(-1 1)' : ''}">
            <path class="tag__paper" d="M-5 -27 L165 -27 L165 27 L-5 27 L-19 12 L-19 -12 Z"/>
            <circle class="tag__eyelet" cx="0" cy="0" r="5"/>
            ${withDots ? dots : ''}
            ${item.word ? `<text class="tag__word tag__word--${item.word}" x="${item.flip ? -76 : 76}" y="11" text-anchor="middle"${item.flip ? ' transform="scale(-1 1)"' : ''}>${item.word}</text>` : ''}
          </g>
        </g>
        <path class="specimen__underline" d="M34 236 C70 231 130 238 168 233 M40 243 C80 239 120 244 160 240"/>
      </svg>`;
  };

  /**
   * A specimen on the page. opts.as is 'button' on the plate and 'figure' where
   * nothing can be tapped (the feed card). item.fate marks one already eaten.
   */
  const specimen = (item, opts = {}) => {
    const s = SP[item.id];
    const chosen = opts.chosen === item.id;
    const classes = ['specimen'];
    if (chosen) classes.push('is-chosen');
    if (item.fate) classes.push(`is-${item.fate}`);
    const mark = item.fate === 'lived' ? tick('specimen__mark') : item.fate === 'died' ? cross('specimen__mark specimen__mark--stamp') : '';
    const body = `
      <img class="specimen__img" src="${s.uri}" alt="" draggable="false">
      ${twine(item, opts.dots !== false)}
      ${mark}`;
    const fateWord = item.fate === 'lived' ? ' Eaten: you lived.' : item.fate === 'died' ? ' Eaten: it killed you.' : '';
    const payWord = opts.dots === false ? '' : ` Pays ${item.pay} of 5.`;
    if (opts.as === 'figure') {
      const label = item.word ? `${s.name}. It was ${item.word}.` : `${s.name}.${payWord}`;
      return `<div class="${classes.join(' ')}" role="img" aria-label="${esc(label)}">${body}</div>`;
    }
    const disabled = item.fate || opts.locked ? ' disabled' : '';
    return `<button type="button" class="${classes.join(' ')}" data-action="choose" data-id="${item.id}"
      aria-pressed="${chosen}" aria-label="${esc(s.name)}.${payWord}${fateWord}"${disabled}>${body}</button>`;
  };

  // --- the printed head of the page ---------------------------------------------
  const masthead = (p, extra = '') => `
    <header class="masthead">
      <h1 class="masthead__title">Probably Edible</h1>
      <p class="masthead__patch">Patch No. <span class="written masthead__no">${p.no}</span></p>
      <p class="masthead__date">${p.date}</p>
      ${p.form ? `<p class="masthead__form">${p.form}</p>` : ''}
      ${extra}
    </header>`;

  // --- the tally, pencilled at the foot of the Log -------------------------------
  const tally = (t) => `
    <p class="tally" aria-label="${t.fed} fed, ${t.dead} dead, ${plural(t.standing, 'theory', 'theories')} left">
      <span class="tally__item">${tallyMarks(t.fed)}<span><b>${t.fed}</b> fed</span></span>
      <span class="tally__item tally__item--dead">${tallyMarks(t.dead)}<span><b>${t.dead}</b> dead</span></span>
      <span class="tally__item tally__item--theories">
        <span class="tally__was" aria-hidden="true">${t.was.map((n) => `<s>${n}</s>`).join(' ')}</span>
        <span><b>${t.standing}</b> ${t.standing === 1 ? 'theory' : 'theories'} left</span>
      </span>
    </p>`;

  // --- the Log: a ruled ledger, written by hand --------------------------------
  const filterValues = () =>
    M.TRAITS.flatMap((t) => t.values.map((_, value) => ({ trait: t.key, value, label: M.STAT[t.key][value] })));

  const entryRow = (e, filter, cited) => {
    const who = `<span class="entry__who${e.who.you ? ' is-you' : ''}">${e.who.you ? '<em class="entry__you">you</em> ' : ''}${esc(e.who.name)}</span>`;
    const citedClass = cited === e.seq ? ' is-cited' : '';
    if (e.kind === 'call') {
      if (e.correct) {
        return `
          <li class="entry entry--call is-right${citedClass}">
            <span class="entry__no">${e.seq}</span>
            ${who}
            <span class="entry__fate">${tick()} right</span>
            <span class="entry__pts">+${e.pay}</span>
            <span class="entry__what">called it with <span class="underlined">${e.standing} theories standing${penLine()}</span></span>
          </li>`;
      }
      return `
        <li class="entry entry--call is-wrong${citedClass}">
          <span class="entry__no">${e.seq}</span>
          ${who}
          <span class="entry__fate">wrong</span>
          <span class="entry__pts">−${e.lost}</span>
          <span class="entry__what">called it: <s class="struck">${sentence(e.rule)}</s></span>
        </li>`;
    }
    const s = SP[e.species];
    let what = esc(s.name);
    if (filter) {
      const word = M.TRAITS[slotOf(filter.trait)].values[filter.value];
      what = what.replace(word, `<mark class="entry__match">${word}</mark>`);
    }
    const fate = e.fate === 'lived' ? `${tick()} lived` : `${cross()} died`;
    return `
      <li class="entry entry--eat is-${e.fate}${citedClass}">
        <span class="entry__no">${e.seq}</span>
        <img class="entry__thumb" src="${s.uri}" alt="" loading="lazy">
        ${who}
        <span class="entry__fate">${fate}</span>
        <span class="entry__pts">${e.fate === 'lived' ? `+${e.pay}` : ''}</span>
        <span class="entry__what">${what}${e.nth ? ` <em class="entry__nth">${e.nth}</em>` : ''}</span>
      </li>`;
  };

  const ledger = (log, filter, cited) => {
    const shown = filter
      ? log.filter((e) => e.kind === 'eat' && traitIndices(e.species)[slotOf(filter.trait)] === filter.value)
      : log;
    const dead = shown.filter((e) => e.fate === 'died').length;
    const label = filter ? M.STAT[filter.trait][filter.value] : '';
    const summary = filter
      ? `<p class="ledger__summary"><span class="underlined">${label}: ${shown.length} eaten, ${dead === 0 ? 'none' : dead} dead${penLine()}</span>
           <button type="button" class="textbutton" data-action="filter-clear">show all ${log.length}</button></p>`
      : '';
    return `
      <section class="ledger" aria-label="The Log">
        <header class="ledger__head">
          <h2 class="ledger__title">The Log</h2>
          <p class="ledger__sub">who ate what, and what became of them</p>
        </header>
        <div class="ledger__filters" role="group" aria-label="Show only mushrooms that are">
          <span class="ledger__filters-label">only:</span>
          ${filterValues()
            .map((f, i, all) => {
              const on = filter && filter.trait === f.trait && filter.value === f.value;
              const gap = i > 0 && all[i - 1].trait !== f.trait ? ' filter--first' : '';
              return `<button type="button" class="filter${gap}${on ? ' is-on' : ''}" aria-pressed="${Boolean(on)}"
                data-action="filter" data-trait="${f.trait}" data-value="${f.value}">${f.label}</button>`;
            })
            .join('')}
        </div>
        ${summary}
        <div class="ledger__cols" aria-hidden="true">
          <span>No.</span><span>Forager, and what was eaten</span><span>Fate</span><span>Pts</span>
        </div>
        <ol class="ledger__rows" tabindex="0">
          ${shown.map((e) => entryRow(e, filter, cited)).join('')}
        </ol>
      </section>`;
  };

  // --- the action bar: one printed label, one pen-boxed second thought ---------------
  const bar = ({ quiet, note, primary }) => `
    <footer class="bar">
      ${quiet ? `<button type="button" class="penbutton" data-action="${quiet.action}">${quiet.label}</button>` : '<span></span>'}
      <p class="bar__note">${note || ''}</p>
      ${primary ? `<button type="button" class="labelbutton" data-action="${primary.action}"${primary.disabled ? ' disabled' : ''}>${primary.label}</button>` : '<span></span>'}
    </footer>`;

  // --- panels: what sits between the hand and the Log ------------------------------
  const panelNote = () => `
    <section class="panel panel--note">
      <p class="marginnote">
        <svg class="marginnote__arrow" viewBox="0 0 40 46" aria-hidden="true"><use href="#pen-arrow"/></svg>
        ${M.copy.firstVisit}
      </p>
    </section>`;

  const likeMarks = (stat) => {
    if (stat.eaten === 0) return '';
    if (stat.eaten > 9) return tallyMarks(stat.eaten);
    return tick().repeat(stat.eaten - stat.dead) + cross().repeat(stat.dead);
  };
  const likeCount = (stat) =>
    stat.eaten === 0 ? 'nobody has tried one' : `${stat.eaten} eaten, ${stat.dead === 0 ? 'none' : stat.dead} dead`;

  const panelTag = (item, log) => `
    <section class="panel panel--tag" aria-live="polite">
      <header class="tagcard__head">
        <h2 class="tagcard__name" aria-label="${esc(SP[item.id].name)}">${shortName(item.id)}</h2>
        <p class="tagcard__pay">${payDots(item.pay)} pays ${item.pay}<span class="tagcard__if"> if you live</span></p>
      </header>
      <ul class="likes" aria-label="What the Log says about others like it">
        ${traitStats(log, item.id)
          .map(
            (stat) => `
          <li class="like${stat.eaten > 0 && stat.dead === stat.eaten ? ' is-grim' : ''}">
            <span class="like__label">${stat.label}</span>
            <span class="like__marks" aria-hidden="true">${likeMarks(stat)}</span>
            <span class="like__count">${likeCount(stat)}</span>
          </li>`
          )
          .join('')}
      </ul>
    </section>`;

  const biteMask = (id, count) => {
    const spots = (M.bites[id] || M.bites.default).slice(0, count);
    if (spots.length === 0) return '';
    const layers = spots.map(([x, y, r]) => `radial-gradient(circle at ${x}% ${y}%, transparent ${r}%, #000 ${r + 0.6}%)`);
    return `-webkit-mask-image:${layers.join(',')};mask-image:${layers.join(',')};-webkit-mask-composite:source-in;mask-composite:intersect;`;
  };

  const panelChew = (item, bites) => `
    <section class="panel panel--chew" role="status">
      <div class="chew" data-bites="${bites}">
        <img class="chew__img" src="${SP[item.id].uri}" alt="" style="${biteMask(item.id, bites)}">
        <svg class="chew__crumbs" viewBox="0 0 100 40" aria-hidden="true">
          <path d="M22 8 l3 5 M38 18 l-2 5 M55 6 l1 6 M70 20 l3 4 M47 28 l-3 3 M82 9 l-1 5"/>
        </svg>
      </div>
      <div class="chew__words">
        <p class="chew__word">Chewing<span>.</span><span>.</span><span>.</span></p>
        <p class="chew__aside">${shortName(item.id)}. No taking it back now.</p>
      </div>
    </section>`;

  const panelLived = (entry, banked, left) => `
    <section class="panel panel--lived" role="status">
      <div class="verdict">
        ${tick('verdict__mark')}
        <h2 class="verdict__word">You lived.</h2>
        <p class="verdict__pts" aria-label="plus ${entry.pay} points">+${entry.pay}</p>
      </div>
      <p class="verdict__line">${M.copy.survival}</p>
      <p class="verdict__aside">${plural(banked, 'point', 'points')} banked. ${left > 0 ? `${plural(left, 'bite', 'bites')} left, if you dare.` : 'That was your last bite.'}</p>
    </section>`;

  const panelDied = (lost, ruledOut) => `
    <section class="panel panel--died" role="status">
      <div class="verdict verdict--died">
        ${cross('verdict__mark verdict__mark--stamp')}
        <h2 class="verdict__word">You died.</h2>
        <p class="verdict__pts" aria-label="${lost} points lost, none today"><s class="slashed">${lost}</s> 0</p>
      </div>
      <article class="epitaph">
        <i class="pin" aria-hidden="true"></i>
        <p class="epitaph__text">${M.copy.epitaph}</p>
        <p class="epitaph__date">Patch No. ${M.patch.no}, the 4th of December</p>
      </article>
      <p class="verdict__aside">Your death ruled out <span class="underlined">${ruledOut} theories${penLine()}</span>.</p>
    </section>`;

  const panelCall = (call, log, banked, standing) => {
    const ready = call.a && call.b;
    const rule = ready ? { a: call.a, b: call.b } : null;
    const no = rule ? contradiction(rule, log) : null;
    const pays = 5 + 3 * Math.ceil(Math.log2(standing));
    const slot = (key, lit) => `<button type="button" class="slot${call.slot === key ? ' is-active' : ''}${lit ? '' : ' is-empty'}"
      data-action="slot" data-slot="${key}" aria-label="${key === 'a' ? 'First' : 'Second'} part: ${lit ? chipLabel(lit) : 'empty'}">${lit ? chipLabel(lit) : 'pick one'}</button>`;
    const other = call.slot === 'a' ? call.b : call.a;
    const active = call[call.slot];
    const verdict = !ready
      ? `<p class="call__verdict">Pick one slip for each gap. A guess the Log already rules out is refused, free.</p>`
      : no
        ? `<p class="call__verdict is-refused" role="alert"><b class="call__stamp">Refused</b> <span class="underlined">${no.why}${penLine()}</span>${no.entry.kind === 'eat' ? `<img class="call__proof" src="${SP[no.entry.species].uri}" alt="${esc(SP[no.entry.species].name)}">` : ''} (line ${no.entry.seq}). It cost you nothing.</p>`
        : `<p class="call__verdict">The Log has nothing against it. Right pays <b>${pays}</b>. Wrong ${banked > 0 ? `halves your ${banked} and goes` : 'goes'} in the Log, struck through.</p>`;
    const struck = log.filter((e) => e.kind === 'call' && !e.correct);
    const rest = `
        <div class="call__rest">
          ${struck.length ? `<p class="call__struck">Struck out already: ${struck.map((e) => `<s class="struck">${sentence(e.rule)}</s> <span>${esc(e.who.name)}, line ${e.seq}</span>`).join(' ')}</p>` : ''}
        </div>`;
    const values = M.TRAITS[slotOf(call.trait)].values;
    const chips = values
      .flatMap((_, value) => (call.trait === 'ring' ? [{ trait: 'ring', value, has: true }] : [true, false].map((has) => ({ trait: call.trait, value, has }))))
      .map((lit) => {
        const on = sameLit(lit, active);
        return `<button type="button" class="slip${on ? ' is-on' : ''}" aria-pressed="${Boolean(on)}" data-action="chip"
          data-trait="${lit.trait}" data-value="${lit.value}" data-has="${lit.has}">${chipLabel(lit)}</button>`;
      })
      .join('');
    return {
      refused: Boolean(no),
      ready: Boolean(ready),
      cited: no ? no.entry.seq : null,
      html: `
      <section class="panel panel--call">
        <h2 class="call__title">Call it <span>name the rule</span></h2>
        <p class="call__sentence">Deadly if it ${slot('a', call.a)} <span class="call__joiner">${M.patch.joiner}</span> ${slot('b', call.b)}.</p>
        ${verdict}
        ${rest}
        <div class="call__tray">
        <div class="call__traits" role="group" aria-label="Which trait">
          ${M.TRAITS.map((t) => {
            const taken = other && other.trait === t.key;
            return `<button type="button" class="traittab${call.trait === t.key ? ' is-on' : ''}" data-action="trait" data-trait="${t.key}"
              aria-pressed="${call.trait === t.key}"${taken ? ' disabled' : ''}>${t.label}</button>`;
          }).join('')}
        </div>
        <div class="call__slips">${chips}</div>
        </div>
      </section>`,
    };
  };

  const panelEnd = (end) => `
    <section class="panel panel--end">
      <article class="return">
        <div class="verdict${end.dead ? ' verdict--died' : ''}">
          ${end.dead ? cross('verdict__mark verdict__mark--stamp') : tick('verdict__mark')}
          <h2 class="verdict__word">${end.dead ? 'You died.' : 'You lived.'}</h2>
        </div>
        ${end.dead ? `<p class="return__epitaph">${M.copy.epitaph}</p>` : ''}
        <dl class="return__rows">
          <div class="return__row"><dt>Points today</dt><dd>${end.dead ? `<s class="slashed">${end.lost}</s> 0` : end.points}</dd></div>
          <div class="return__row"><dt>Days foraged in a row</dt><dd>${M.viewer.streak}</dd></div>
          <div class="return__row"><dt>Days since your last death</dt><dd>${end.dead ? `<s class="slashed">${M.viewer.daysSinceDeath}</s> 0` : M.viewer.daysSinceDeath}</dd></div>
          <div class="return__row return__row--patch"><dt>The patch</dt><dd>${end.patch}</dd></div>
        </dl>
        <p class="return__share">
          <button type="button" class="textbutton" data-action="share">Share under the pinned comment</button>
        </p>
        <p class="smallprint">${M.copy.footer}</p>
      </article>
    </section>`;

  const panelCracked = () => {
    const c = M.cracked;
    return `
    <section class="panel panel--cracked">
      <article class="leaf">
        <p class="leaf__running"><span>The Field Guide</span><span>Patch No. ${M.patch.no}, first flush</span></p>
        <h2 class="leaf__rule">${c.rule}</h2>
        <div class="leaf__figs">
          ${c.figures
            .map(
              (id, i) => `
            <figure class="fig">
              <img src="${SP[id].uri}" alt="${esc(SP[id].name)}">
              <figcaption>${cross('fig__dagger')}Fig. ${i + 1}</figcaption>
            </figure>`
            )
            .join('')}
        </div>
        <p class="leaf__fignote">${c.figureNote}</p>
        <p class="leaf__record"><span class="underlined">${c.record}${penLine()}</span></p>
        <dl class="honours">
          <div class="honour"><dt>The Canary</dt><dd><span class="honour__who">${c.canary.who}</span>, ${c.canary.line}</dd></div>
          <div class="honour"><dt>Called it</dt><dd><span class="honour__who">${c.calledIt.who}</span>, ${c.calledIt.line}</dd></div>
        </dl>
      </article>
      <div class="sprouting">
        <div class="sprouting__row" aria-hidden="true">
          ${c.next.sprouts.map((id) => `<img class="sprout" src="${SP[id].uri}" alt="">`).join('')}
          <svg class="sprouting__ground" viewBox="0 0 100 8" preserveAspectRatio="none"><use href="#pen-line"/></svg>
        </div>
        <p class="sprouting__note">A new flush is coming up. ${c.next.form} <span class="sprouting__tally">${c.next.tally}.</span></p>
      </div>
    </section>`;
  };

  // --- the feed card ----------------------------------------------------------------
  const fateStrip = (log) => {
    const eats = log.filter((e) => e.kind === 'eat').slice(-8);
    const initial = (who) => (who.oldTimer ? who.name.split(' ').map((w) => w[0]).join('') : who.name.replace('u/', '')[0]);
    return `
      <ul class="fates" aria-label="The latest eight fates">
        ${eats
          .map(
            (e) => `
          <li class="fate fate--${e.fate}" aria-label="${esc(e.who.name)}, ${e.fate}">
            ${e.fate === 'lived' ? tick() : cross()}
            <span class="fate__who" aria-hidden="true">${initial(e.who)}</span>
          </li>`
          )
          .join('')}
      </ul>`;
  };

  const cardToday = () => `
    <main class="card" data-state="inline">
      ${masthead(M.patch)}
      <div class="card__plate">
        ${M.patch.plate.map((item) => specimen(item, { as: 'figure' })).join('')}
      </div>
      <div class="card__foot">
        <div class="card__lately">
          <p class="card__lately-label">lately:</p>
          ${fateStrip(M.logBase)}
        </div>
        ${tally(M.tallies.base)}
        <button type="button" class="labelbutton labelbutton--forage" data-action="forage">Forage</button>
      </div>
      <p class="smallprint card__smallprint">${M.copy.footer}</p>
    </main>`;

  const cardOld = () => {
    const o = M.oldPatch;
    return `
    <main class="card card--old" data-state="inline-old">
      ${masthead(o, '<p class="rubberstamp">Cracked</p>')}
      <div class="card__plate">
        ${o.plate.map((item) => specimen(item, { as: 'figure', dots: false })).join('')}
      </div>
      <div class="card__foot">
        <p class="card__result"><span class="underlined">${o.rule}${penLine()}</span> ${o.record}</p>
        <p class="card__today">Patch No. ${M.patch.no} is open today: ${M.tallies.base.fed} fed, ${M.tallies.base.dead} dead.</p>
        <button type="button" class="labelbutton labelbutton--forage" data-action="forage">Forage today’s patch</button>
      </div>
      <p class="smallprint card__smallprint">${M.copy.footer}</p>
    </main>`;
  };

  // --- states -------------------------------------------------------------------
  const INLINE = ['inline', 'inline-old'];
  const withFate = (fates) => M.hand.map((item) => ({ ...item, fate: fates[item.id] }));
  const itemOf = (id) => M.hand.find((item) => item.id === id);

  /** What the page holds in each #state. The click handlers below edit this. */
  const preset = (view) => {
    const base = { view, chosen: null, fates: {}, log: M.logBase, tally: M.tallies.base, filter: null, banked: 0, bitesLeft: 3,
      firstVisit: false, chewBites: 3, call: { slot: 'b', trait: 'stem', a: null, b: null }, end: null, scrollLog: 'top' };
    const afterFirst = { fates: { 1374: 'lived' }, log: [...M.logBase, M.mine1], tally: M.tallies.afterFirstBite, banked: 4, bitesLeft: 2 };
    switch (view) {
      case 'plate': return { ...base, firstVisit: true };
      case 'selected': return { ...base, chosen: 1374 };
      case 'chew': return { ...base, chosen: 1374 };
      case 'lived': return { ...base, ...afterFirst, scrollLog: 'end' };
      case 'died': return { ...base, fates: { 1374: 'lived', 1107: 'died' }, log: [...M.logBase, M.mine1, M.rightCall, M.mine2],
        tally: M.tallies.afterDeath, banked: 0, bitesLeft: 0, lost: 4, scrollLog: 'end' };
      case 'call': return { ...base, ...afterFirst,
        call: { slot: 'b', trait: 'stem', a: { trait: 'colour', value: 3, has: true }, b: { trait: 'stem', value: 1, has: true } } };
      case 'call-cap': return { ...base, ...afterFirst, view: 'call',
        call: { slot: 'a', trait: 'cap', a: { trait: 'cap', value: 3, has: true }, b: null } };
      case 'call-ok': return { ...base, ...afterFirst, view: 'call',
        call: { slot: 'b', trait: 'ring', a: { trait: 'colour', value: 3, has: true }, b: { trait: 'ring', value: 1, has: true } } };
      case 'end': return { ...base, ...afterFirst, end: { dead: false, points: 4, patch: '10 fed, 3 dead, 9 theories left' } };
      case 'end-dead': return { ...base, view: 'end', fates: { 1374: 'lived', 1107: 'died' }, log: [...M.logBase, M.mine1, M.rightCall, M.mine2],
        tally: M.tallies.afterDeath, bitesLeft: 0, end: { dead: true, lost: 4, patch: '10 fed, 4 dead, 2 theories left' } };
      case 'cracked': return { ...base, view: 'cracked', fates: { 1374: 'lived', 1107: 'died' }, log: [...M.logBase, M.mine1, M.rightCall, M.mine2],
        tally: { fed: 10, dead: 4, standing: 1, was: [9, 2] }, scrollLog: 'end' };
      case 'log': return { ...base, ...afterFirst, log: [...M.logBase, M.mine1, M.rightCall], filter: { trait: 'colour', value: 3 }, scrollLog: 'middle' };
      default: return { ...base, view: 'plate', firstVisit: true };
    }
  };

  let S = preset('plate');

  const renderBook = () => {
    const hand = withFate(S.fates);
    let panel = '';
    let barSpec = {};
    let cited = null;
    const left = `${plural(S.bitesLeft, 'bite', 'bites')}<br>left`;
    switch (S.view) {
      case 'plate':
      case 'log':
        panel = S.firstVisit ? panelNote() : '<section class="panel panel--empty"></section>';
        barSpec = { quiet: { label: 'Call it', action: 'call' }, note: left, primary: { label: 'Eat it', action: 'eat', disabled: true } };
        break;
      case 'selected':
        panel = panelTag(itemOf(S.chosen), S.log);
        barSpec = { quiet: { label: 'Call it', action: 'call' }, note: left, primary: { label: 'Eat it', action: 'eat' } };
        break;
      case 'chew':
        panel = panelChew(itemOf(S.chosen), S.chewBites);
        barSpec = { note: '' };
        break;
      case 'lived':
        panel = panelLived(S.log[S.log.length - 1], S.banked, S.bitesLeft);
        barSpec = { quiet: { label: `Stop, keep ${S.banked}`, action: 'stop' },
          primary: S.bitesLeft > 0 ? { label: 'Eat another', action: 'another' } : { label: 'Close the day', action: 'stop' } };
        break;
      case 'died':
        panel = panelDied(S.lost, 7);
        barSpec = { quiet: { label: 'Call it anyway', action: 'call' }, primary: { label: 'Close the day', action: 'stop' } };
        break;
      case 'call': {
        const built = panelCall(S.call, S.log, S.banked, S.tally.standing);
        panel = built.html;
        cited = built.cited;
        barSpec = { quiet: { label: 'Not yet', action: 'back' }, note: 'one guess<br>a day', primary: { label: 'Call it', action: 'call-submit', disabled: !built.ready || built.refused } };
        break;
      }
      case 'end':
        panel = panelEnd(S.end);
        barSpec = { quiet: { label: 'The Log', action: 'back' }, primary: { label: 'Read the theories', action: 'theories' } };
        break;
      case 'cracked':
        panel = panelCracked();
        barSpec = { quiet: { label: 'The Log', action: 'back' }, primary: { label: 'The new flush', action: 'newflush' } };
        break;
      default:
    }
    const locked = S.view === 'chew' || S.view === 'died' || S.view === 'end' || S.view === 'cracked' || S.bitesLeft === 0;
    root.innerHTML = `
      <main class="book" data-state="${S.view}">
        ${masthead(M.patch)}
        <div class="hand${S.chosen ? ' has-choice' : ''}" role="group" aria-label="Your plate: five mushrooms">
          ${hand.map((item) => specimen(item, { chosen: S.chosen, locked })).join('')}
        </div>
        ${panel}
        ${ledger(S.log, S.filter, cited)}
        ${tally(S.tally)}
        ${bar(barSpec)}
      </main>`;
    const rows = root.querySelector('.ledger__rows');
    if (S.scrollLog === 'end') rows.scrollTop = rows.scrollHeight;
    if (S.scrollLog === 'middle') rows.scrollTop = 96;
    if (cited) {
      const row = rows.querySelector('.is-cited');
      if (row) rows.scrollTop = Math.max(0, row.offsetTop - rows.offsetTop - 8);
    }
    const on = root.querySelector('.filter.is-on');
    if (on) on.parentElement.scrollLeft = Math.max(0, on.offsetLeft - 120);
  };

  const render = () => {
    document.body.dataset.surface = INLINE.includes(S.view) ? 'card' : 'book';
    if (S.view === 'inline') root.innerHTML = cardToday();
    else if (S.view === 'inline-old') root.innerHTML = cardOld();
    else renderBook();
  };

  // --- enough clicking to walk through a sitting ------------------------------------
  let chewTimers = [];
  const go = (view) => {
    chewTimers.forEach(clearTimeout);
    chewTimers = [];
    history.replaceState(null, '', `#${view}`);
    S = preset(view);
    render();
  };

  const startChew = () => {
    const id = S.chosen;
    S = { ...S, view: 'chew', chewBites: 0 };
    render();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    [1, 2, 3].forEach((n) => {
      chewTimers.push(setTimeout(() => {
        S.chewBites = n;
        const box = root.querySelector('.chew');
        const img = root.querySelector('.chew__img');
        if (!box || !img) return;
        box.dataset.bites = String(n);
        img.setAttribute('style', biteMask(id, n));
        if (!reduced) {
          box.classList.remove('is-biting');
          void box.offsetWidth;
          box.classList.add('is-biting');
        }
      }, 250 + (n - 1) * 600));
    });
    chewTimers.push(setTimeout(() => go(id === 1107 || id === 268 ? 'died' : 'lived'), 2000));
  };

  root.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const action = el.dataset.action;
    if (action === 'forage') return go('plate');
    if (action === 'choose') {
      const id = Number(el.dataset.id);
      S = { ...S, view: 'selected', chosen: S.chosen === id && S.view === 'selected' ? null : id, firstVisit: false };
      if (S.chosen === null) S.view = 'plate';
      return render();
    }
    if (action === 'eat') return startChew();
    if (action === 'another') { S = { ...S, view: 'plate', chosen: null }; return render(); }
    if (action === 'stop') return go(S.view === 'died' ? 'end-dead' : 'end');
    if (action === 'call') { S = { ...S, view: 'call', chosen: null, call: { slot: 'a', trait: 'colour', a: null, b: null } }; return render(); }
    if (action === 'back') return go(S.fates && S.fates[1107] ? 'died' : S.banked > 0 ? 'lived' : 'plate');
    if (action === 'call-submit') return go('cracked');
    if (action === 'newflush' || action === 'theories' || action === 'share') return undefined;
    if (action === 'filter') {
      const f = { trait: el.dataset.trait, value: Number(el.dataset.value) };
      const same = S.filter && S.filter.trait === f.trait && S.filter.value === f.value;
      S = { ...S, filter: same ? null : f, scrollLog: 'top' };
      return render();
    }
    if (action === 'filter-clear') { S = { ...S, filter: null, scrollLog: 'top' }; return render(); }
    if (action === 'slot') { const lit = S.call[el.dataset.slot]; S = { ...S, call: { ...S.call, slot: el.dataset.slot, trait: lit ? lit.trait : S.call.trait } }; return render(); }
    if (action === 'trait') { S = { ...S, call: { ...S.call, trait: el.dataset.trait } }; return render(); }
    if (action === 'chip') {
      const lit = { trait: el.dataset.trait, value: Number(el.dataset.value), has: el.dataset.has === 'true' };
      const call = { ...S.call, [S.call.slot]: lit };
      // After the first gap is filled, move on to the second.
      if (S.call.slot === 'a' && !call.b) {
        call.slot = 'b';
        call.trait = M.TRAITS.find((t) => t.key !== lit.trait).key;
      }
      S = { ...S, call };
      return render();
    }
    return undefined;
  });

  const fromHash = () => {
    S = preset(location.hash.replace('#', '') || 'plate');
    if (location.hash === '#inline' || location.hash === '#inline-old') S = { ...S, view: location.hash.slice(1) };
    render();
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
