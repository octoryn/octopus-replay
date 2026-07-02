/**
 * Deterministic pseudo-randomness.
 *
 * `seededRandom` is a small, fast, fully-deterministic PRNG (mulberry32): the
 * same seed always yields the same sequence, with no dependency on the platform
 * RNG. Use it to drive a handler under record so the captured `random` tape is
 * reproducible, or anywhere you need repeatable randomness in tests/examples.
 */

/** A mulberry32 generator seeded by `seed`, returning values in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
