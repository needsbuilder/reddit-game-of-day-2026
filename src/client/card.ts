// The feed card, drawn as text without React: the inline view has to appear
// at once, so its bundle carries no framework. The markup is the same as the
// reference's (proto/ui/final/app.js, feedCard and feedCardOld); the data is
// worked out in view/model.ts like everything else.

import { imageOf, readyImageOf, subscribe, want } from './art/cache.ts';
import type { Size } from './art/key.ts';
import type { CardView, PastResult, Tally } from './view/model.ts';
import { IMPRINT, esc, gatesPath } from './ui/print.ts';
import { count, dateWords, patchName, plural, weekdayOf } from './words.ts';

const mark = (kind: 'stamp' | 'tick', cls = ''): string =>
  `<svg class="mark mark--${kind} ${cls}" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><use href="#mark-${kind}"/></svg>`;

const fateMark = (fate: 'lived' | 'died', cls = ''): string =>
  mark(fate === 'died' ? 'stamp' : 'tick', cls);

/** A drawing from the page's cache; its src is swapped when the raster lands. */
const specimen = (id: number, size: Size): string =>
  `<img class="specimen" data-sp="${id}" data-size="${size}" src="${esc(imageOf(id, size))}" alt="" draggable="false">`;

/** An empty image, for a drawing that is still being made. */
const BLANK =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * A drawing that may wait: blank until its raster is made in the background,
 * so a row of thumbnails never runs the generator in the middle of a draw.
 */
const lazySpecimen = (id: number, size: Size): string =>
  `<img class="specimen" data-sp="${id}" data-size="${size}" data-lazy src="${esc(readyImageOf(id, size) ?? BLANK)}" alt="" draggable="false">`;

const gates = (n: number): string => {
  const { d, w } = gatesPath(n);
  return `<svg class="gates" width="${w}" height="18" viewBox="0 0 ${w} 18" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
};

export const tallyHtml = (t: Tally | null): string => {
  if (t === null) return '<p class="tally tally--wait" aria-hidden="true"></p>';
  const theories = plural(t.left, 'theory', 'theories');
  return (
    `<p class="tally"><span class="sr">${t.fed} fed, ${t.dead} dead, ${t.left} ${theories} left.</span>` +
    `<span class="tally-item" aria-hidden="true">${gates(t.fed)}<b class="num">${t.fed}</b> fed</span>` +
    `<span class="tally-item tally-item--dead" aria-hidden="true">${gates(t.dead)}<b class="num">${t.dead}</b> dead</span>` +
    `<span class="tally-item tally-item--left" aria-hidden="true">${t.was
      .map((n) => `<s class="num tally-was">${n}</s>`)
      .join('')}<b class="num">${t.left}</b> ${theories} left</span></p>`
  );
};

const head = (no: number, date: string): string =>
  `<header class="card-head"><p class="card-no">${patchName(no)}</p>` +
  `<p class="card-date"><span class="card-weekday">${weekdayOf(date)} </span>${dateWords(date)}</p></header>`;

const lately = (view: CardView): string => {
  const latest = view.lately;
  const last = latest?.[0];
  const who =
    latest === null
      ? `<span class="lately-wait">${view.unread ? 'The Log could not be read just now.' : 'The Log is being read.'}</span>`
      : last === undefined
        ? 'Nobody has eaten yet.'
        : `Last to eat: ${esc(last.who)}, who <span class="fate-word fate-word--${last.fate}">${last.fate}</span>.`;
  return (
    '<div class="lately"><p class="lately-label">Lately</p>' +
    '<ol class="fates" aria-label="The eight latest fates, newest first">' +
    (latest ?? [])
      .map(
        (e) =>
          `<li class="fate fate--${e.fate}">${lazySpecimen(e.species, 'thumb')}${fateMark(e.fate)}<span class="sr">${esc(e.who)} ${e.fate}</span></li>`
      )
      .join('') +
    `</ol><p class="lately-who">${who}</p></div>`
  );
};

const FORAGE = 'data-forage';

/** The card as markup: today's door, or an earlier day's with its result. */
export const cardHtml = (
  view: CardView,
  past: PastResult | null,
  isOld: boolean
): string => {
  if (!isOld) {
    const figs = view.plate
      .map(
        (id, i) =>
          `<figure class="card-fig"><span class="card-art">${specimen(id, 'card')}</span><figcaption>Fig. ${i + 1}.</figcaption></figure>`
      )
      .join('');
    return (
      `<article class="card"><div class="card-plate">${head(view.no, view.date)}` +
      `<div class="card-titles"><h1 class="card-title">Probably Edible</h1><p class="card-form">${esc(view.form)}</p></div>` +
      `<div class="card-figs">${figs}</div>` +
      `<div class="card-foot">${lately(view)}${tallyHtml(view.tally)}` +
      `<button type="button" class="btn btn--primary" ${FORAGE}>Forage</button></div>` +
      `</div><p class="imprint">${IMPRINT}</p></article>`
    );
  }
  const titles =
    past === null
      ? `<p class="card-form">${esc(view.form)}</p>`
      : `<p class="card-form card-form--rule">${esc(past.rule)}</p><p class="card-result">${
          past.record === null
            ? 'Nobody cracked it. The rule was told afterwards.'
            : `Cracked in ${count(past.record.tastings)} tastings, <span class="deadly">${count(past.record.dead)} dead</span>.`
        }</p>`;
  const figs = view.plate
    .map((id, i) => {
      const fate = past?.fates[i] ?? null;
      const caption =
        fate === null
          ? `Fig. ${i + 1}.`
          : `Fig. ${i + 1}, <span class="fate-word fate-word--${fate}">${fate === 'died' ? 'deadly' : 'edible'}</span>`;
      return (
        `<figure class="card-fig${fate === null ? '' : ` card-fig--${fate}`}"><span class="card-art">${specimen(id, 'card')}` +
        `${fate === null ? '' : fateMark(fate, fate === 'died' ? 'mark--worn' : '')}</span><figcaption>${caption}</figcaption></figure>`
      );
    })
    .join('');
  const todayNo = view.old?.todayNo ?? null;
  return (
    `<article class="card card--old"><div class="card-plate">${head(view.no, view.date)}` +
    `<div class="card-titles"><h1 class="card-title">Probably Edible</h1>${titles}</div>` +
    `<div class="card-figs">${figs}</div>` +
    `<div class="card-foot"><p class="card-door">${todayNo === null ? 'Today’s patch' : patchName(todayNo)} is open today:</p>` +
    `${tallyHtml(view.tally)}<button type="button" class="btn btn--primary" ${FORAGE}>Forage today’s patch</button></div>` +
    `</div><p class="imprint">${IMPRINT}</p></article>`
  );
};

/** A card with no post data at all (a preview, say): the title and the door. */
export const bareCardHtml = (): string =>
  '<article class="card card--bare"><div class="card-plate"><div class="card-titles"><h1 class="card-title">Probably Edible</h1>' +
  `<p class="card-form">Gathering the patch.</p></div><div class="card-foot"><button type="button" class="btn btn--primary" ${FORAGE}>Forage</button></div></div>` +
  `<p class="imprint">${IMPRINT}</p></article>`;

const sameKind = (a: Node, b: Node): boolean =>
  a.nodeType === b.nodeType && a.nodeName === b.nodeName;

/** Make `from` read like `to`, keeping every node that is still there. */
const morph = (from: Node, to: Node): void => {
  if (from instanceof Element && to instanceof Element) {
    for (const attr of [...from.attributes]) {
      if (!to.hasAttribute(attr.name)) from.removeAttribute(attr.name);
    }
    for (const attr of [...to.attributes]) {
      if (from.getAttribute(attr.name) !== attr.value) {
        from.setAttribute(attr.name, attr.value);
      }
    }
    const was = [...from.childNodes];
    const now = [...to.childNodes];
    now.forEach((node, i) => {
      const old = was[i];
      if (old === undefined) from.appendChild(node);
      else if (sameKind(old, node)) morph(old, node);
      else from.replaceChild(node, old);
    });
    for (const old of was.slice(now.length)) old.remove();
    return;
  }
  if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
};

const bound = new WeakSet<Element>();

/**
 * Put the card on the page and keep its drawings current. A later draw
 * changes only what changed: the Forage button stays the same node, so a
 * tap that began before the live tally arrived still lands, and focus on it
 * is kept. The button's handler is the caller's, and runs synchronously in
 * the click.
 */
export const mountCard = (
  root: HTMLElement,
  html: string,
  onForage: (event: MouseEvent) => void
): void => {
  const next = document.createElement('div');
  next.innerHTML = html;
  if (root.firstElementChild === null) {
    root.replaceChildren(...next.childNodes);
  } else {
    morph(root, next);
  }
  const button = root.querySelector<HTMLButtonElement>(`[${FORAGE}]`);
  if (button !== null && !bound.has(button)) {
    bound.add(button);
    button.addEventListener('click', onForage);
  }
  const imgs = [...root.querySelectorAll<HTMLImageElement>('img[data-sp]')];
  const bySize = new Map<Size, number[]>();
  for (const img of imgs) {
    const size = sizeOf(img.dataset['size']);
    bySize.set(size, [...(bySize.get(size) ?? []), Number(img.dataset['sp'])]);
  }
  for (const [size, ids] of bySize) want(ids, size);
};

const sizeOf = (text: string | undefined): Size =>
  text === 'thumb' || text === 'fig' || text === 'large' ? text : 'card';

/** Swap in each raster as it is made. */
export const followCache = (root: HTMLElement): (() => void) =>
  subscribe(() => {
    for (const img of root.querySelectorAll<HTMLImageElement>('img[data-sp]')) {
      const id = Number(img.dataset['sp']);
      const size = sizeOf(img.dataset['size']);
      const next =
        img.dataset['lazy'] === undefined
          ? imageOf(id, size)
          : readyImageOf(id, size);
      if (next !== null && img.getAttribute('src') !== next) img.src = next;
    }
  });
