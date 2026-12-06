// Small helpers the components share. Not components themselves, so they
// live apart from them.

import { drawingOf } from '../art/cache.ts';

export type MarkKind = 'stamp' | 'tick';

/** Set CSS custom properties on an element (React's style type has no --vars). */
export const varsRef =
  (vars: Record<string, string>) =>
  (el: HTMLElement | SVGElement | null): void => {
    if (el === null) return;
    for (const [name, value] of Object.entries(vars)) {
      el.style.setProperty(name, value);
    }
  };

export const fateMark = (fate: 'lived' | 'died'): MarkKind =>
  fate === 'died' ? 'stamp' : 'tick';

/** How much of each sprout's cap shows above the line, by place: three heights. */
const SPROUT_SHOW = [0.62, 0.45, 0.54];

/**
 * Where one of the next flush's three sprouts stands in the ground strip
 * (150 by 54 units): its crown centred in its third, the whole cap inside
 * the strip, about half the cap above the line (more of a thin flat cap, so
 * a tip still shows) and never any of the stem. From the cap's real
 * outline, as the generator drew it.
 */
export const sproutVars = (id: number, i: number): Record<string, string> => {
  const { cap } = drawingOf(id).shape;
  const capW = Math.max(1, cap.x1 - cap.x0);
  const capH = Math.max(1, cap.y1 - cap.y0);
  // Drawing units (200 by 240) to ground units: at most half size, smaller
  // still for a broad cap so three never pile onto each other.
  const scale = Math.min(0.5, 54 / capW);
  const centre = 25 + 50 * (i % 3);
  let left = centre - ((cap.x0 + cap.x1) / 2) * scale;
  left = Math.max(1 - cap.x0 * scale, Math.min(149 - cap.x1 * scale, left));
  const cap1 = capH * scale;
  const show = Math.min(
    0.9 * cap1,
    Math.max(16, (SPROUT_SHOW[i % 3] ?? 0.5) * cap1)
  );
  const top = 54 - show - cap.y0 * scale;
  const pct = (n: number) => `${n.toFixed(2)}%`;
  return {
    '--sprout-w': pct(((200 * scale) / 150) * 100),
    '--sprout-left': pct((left / 150) * 100),
    '--sprout-top': pct((top / 54) * 100),
  };
};
