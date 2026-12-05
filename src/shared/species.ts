// The 1,440 invented species. A species id is a mixed-radix index over six
// visible traits, most significant first in the order of TRAITS below.

export const TRAITS = [
  {
    key: 'cap',
    label: 'cap',
    values: ['button', 'dome', 'flat', 'funnel', 'bell'],
  },
  {
    key: 'colour',
    label: 'colour',
    values: ['bone', 'ochre', 'madder', 'slate'],
  },
  {
    key: 'marks',
    label: 'markings',
    values: ['plain', 'spotted', 'striped', 'scaly'],
  },
  { key: 'stem', label: 'stem', values: ['slender', 'stout', 'crooked'] },
  { key: 'ring', label: 'ring', values: ['ringed', 'bare'] },
  {
    key: 'under',
    label: 'underside',
    values: ['pale gills', 'dark gills', 'pores'],
  },
] as const;

export type TraitKey = (typeof TRAITS)[number]['key'];

export type Species = {
  id: number;
  cap: 'button' | 'dome' | 'flat' | 'funnel' | 'bell';
  colour: 'bone' | 'ochre' | 'madder' | 'slate';
  marks: 'plain' | 'spotted' | 'striped' | 'scaly';
  stem: 'slender' | 'stout' | 'crooked';
  ring: 'ringed' | 'bare';
  under: 'pale gills' | 'dark gills' | 'pores';
};

export const SPECIES_COUNT = 1440;

const RADIX = [5, 4, 4, 3, 2, 3] as const;

/** Value indices for each trait, in TRAITS order. */
export const traitIndices = (
  id: number
): [number, number, number, number, number, number] => {
  if (!Number.isInteger(id) || id < 0 || id >= SPECIES_COUNT) {
    throw new RangeError(`species id out of range: ${id}`);
  }
  const under = id % 3;
  const ring = Math.floor(id / 3) % 2;
  const stem = Math.floor(id / 6) % 3;
  const marks = Math.floor(id / 18) % 4;
  const colour = Math.floor(id / 72) % 4;
  const cap = Math.floor(id / 288) % 5;
  return [cap, colour, marks, stem, ring, under];
};

export const speciesIdFromIndices = (indices: readonly number[]): number => {
  let id = 0;
  for (let t = 0; t < RADIX.length; t++) {
    const radix = RADIX[t] ?? 1;
    const v = indices[t] ?? 0;
    if (!Number.isInteger(v) || v < 0 || v >= radix) {
      throw new RangeError(`trait ${t} index out of range: ${v}`);
    }
    id = id * radix + v;
  }
  return id;
};

const pick = <T>(values: readonly T[], index: number): T => {
  const value = values[index];
  if (value === undefined) throw new RangeError(`no value at ${index}`);
  return value;
};

export const species = (id: number): Species => {
  const [cap, colour, marks, stem, ring, under] = traitIndices(id);
  return {
    id,
    cap: pick(TRAITS[0].values, cap),
    colour: pick(TRAITS[1].values, colour),
    marks: pick(TRAITS[2].values, marks),
    stem: pick(TRAITS[3].values, stem),
    ring: pick(TRAITS[4].values, ring),
    under: pick(TRAITS[5].values, under),
  };
};

/** "ochre striped funnel cap, crooked stem, ringed, pores" */
export const describeSpecies = (id: number): string => {
  const s = species(id);
  return `${s.colour} ${s.marks} ${s.cap} cap, ${s.stem} stem, ${s.ring}, ${s.under}`;
};
