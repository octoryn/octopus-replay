/**
 * Deterministic clock sources for recording.
 *
 * These build the `clock` a handler reads through `ctx.now()`. Used as a
 * {@link RecordSources.clock} they make a recording reproducible without ever
 * touching the wall clock — essential for deterministic tests and examples.
 */

/** A clock that advances by `stepMs` on every call, starting at `startMs`. */
export function steppingClock(startMs: number, stepMs = 1000): () => number {
  let current = startMs;
  let first = true;
  return () => {
    if (first) {
      first = false;
      return current;
    }
    current += stepMs;
    return current;
  };
}

/**
 * A clock that returns each timestamp in `times` in turn. Throws once exhausted,
 * so a test that reads more times than it provided fails loudly rather than
 * silently reusing a value.
 */
export function sequenceClock(times: readonly number[]): () => number {
  let i = 0;
  return () => {
    if (i >= times.length) throw new RangeError("sequenceClock: no more timestamps");
    return times[i++]!;
  };
}
