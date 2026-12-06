// The printer's sorts and the keeper's gates as plain text: shared by the
// React page and the feed card, which is drawn without React to stay light.
// Pure: no DOM, no React.

/** Every mark the page uses, drawn once, as the inside of an SVG <defs>. */
export const SORTS_DEFS =
  '<symbol id="mark-stamp" viewBox="0 0 40 40"><path fill-rule="evenodd" d="M15.6 2.4 24.7 2 24.3 11.1 35.3 10.6 35.7 19.5 24.5 19 25 37.6 15.1 38 15.7 19.2 4.5 19.7 4.3 10.7 15.9 11.3Z M19.2 6.6a.7.7 0 1 0 .1 0Z M21.6 15.2a.9.9 0 1 0 .1 0Z M9.4 14.6a.6.6 0 1 0 .1 0Z M30.4 15.8a.7.7 0 1 0 .1 0Z M19.4 27.2a.8.8 0 1 0 .1 0Z M21.8 33.4a.5.5 0 1 0 .1 0Z"/></symbol>' +
  '<symbol id="mark-tick" viewBox="0 0 40 40"><circle cx="5.4" cy="21.6" r="1.5" stroke="none" fill="currentColor"/><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5.2 21.6C9.4 23.8 12.4 28.6 14.6 35 18.8 21.4 26.6 10.2 36.6 4.2"/></symbol>' +
  '<filter id="worn" x="-8%" y="-8%" width="116%" height="116%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".07" numOctaves="2" seed="11" result="wander"/><feDisplacementMap in="SourceGraphic" in2="wander" scale="4" xChannelSelector="R" yChannelSelector="G" result="rough"/><feTurbulence type="fractalNoise" baseFrequency=".16" numOctaves="1" seed="23" result="grain"/><feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -9 6.9" result="inked"/><feComposite in="rough" in2="inked" operator="in"/></filter>' +
  '<symbol id="pen-arrow" viewBox="0 0 40 50"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M31 46C12 41 6 24 15 7M7.5 14.5 15.2 6.5 21 16"/></symbol>';

/** The whole hidden SVG of sorts, for a page drawn as text. */
export const SORTS_SVG = `<svg class="sorts" width="0" height="0" aria-hidden="true" focusable="false"><defs>${SORTS_DEFS}</defs></svg>`;

/**
 * Pencilled tally marks: four strokes and a slash for every five, two gates
 * at most (past ten the figure written beside them says the rest).
 */
export const gatesPath = (n: number): { d: string; w: number } => {
  const lean = [0.6, -0.4, 0.8, -0.2, 0.5, -0.7, 0.3];
  let x = 2;
  let d = '';
  for (let i = 0; i < Math.min(n, 10); i++) {
    if (i % 5 === 4) {
      d += `M${(x - 21.5).toFixed(1)} 14.5L${(x - 2.5).toFixed(1)} 3.5`;
      x += 4.5;
      continue;
    }
    const l = lean[i % lean.length] ?? 0;
    d += `M${(x + l).toFixed(1)} ${2.5 + (i % 3) * 0.5}L${(x - l).toFixed(1)} ${15.5 - (i % 2)}`;
    x += 5;
  }
  return { d, w: Math.max(4, Math.ceil(x - 2)) };
};

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Text made safe to put in HTML (names come from Reddit). */
export const esc = (text: string): string =>
  text.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);

/** The imprint on the feed card and the end card. */
export const IMPRINT =
  'None of these exist. Do not eat real mushrooms because of a Reddit game.';
