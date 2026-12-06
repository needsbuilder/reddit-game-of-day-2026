// Fixed-size bitsets on Uint32Array. Internal to the engine.

export const wordsFor = (bits: number): number => Math.ceil(bits / 32);

/** Set bits in one 32-bit word. */
export const popcount32 = (word: number): number => {
  let v = word - ((word >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
};

export const popcount = (bits: Uint32Array): number => {
  let n = 0;
  for (const word of bits) n += popcount32(word);
  return n;
};

/** popcount(a AND b) without allocating. */
export const andCount = (a: Uint32Array, b: Uint32Array): number => {
  let n = 0;
  for (let w = 0; w < a.length; w++) {
    n += popcount32(((a[w] ?? 0) & (b[w] ?? 0)) >>> 0);
  }
  return n;
};

export const setBit = (bits: Uint32Array, index: number): void => {
  const w = index >>> 5;
  bits[w] = (bits[w] ?? 0) | (1 << (index & 31));
};

export const testBit = (bits: Uint32Array, index: number): boolean =>
  (((bits[index >>> 5] ?? 0) >>> (index & 31)) & 1) === 1;
