/**
 * The two session kinds behind {@link ReplayContext}.
 *
 * A `CaptureSession` runs a handler against live sources and tapes every
 * nondeterministic value it consumes. A `FrozenSession` replays those tapes back
 * in the exact same order, throwing (via {@link DeterminismError}) the moment a
 * handler asks for more than was captured — the signal that behavior drifted.
 * Both hand out a fresh {@link ReplayContext} per event but share their cursors,
 * because nondeterminism is consumed across the whole run, not per event.
 */
import type { JsonValue, ReplayContext, ResponseTape } from "./types.js";
import { cloneJson } from "./hash.js";
import { DeterminismError } from "./errors.js";

/** Captures clock/random/IO from live sources while a handler runs. */
export class CaptureSession {
  readonly clock: number[] = [];
  readonly random: number[] = [];
  readonly responses: Record<string, JsonValue[]> = {};

  constructor(private readonly sources: { clock: () => number; random: () => number }) {}

  contextFor(seq: number): ReplayContext {
    return {
      seq,
      now: (): number => {
        const t = this.sources.clock();
        this.clock.push(t);
        return t;
      },
      random: (): number => {
        const r = this.sources.random();
        this.random.push(r);
        return r;
      },
      respond: async <T extends JsonValue>(
        key: string,
        produce: () => T | Promise<T>,
      ): Promise<T> => {
        const value = await produce();
        const tape = (this.responses[key] ??= []);
        tape.push(cloneJson(value));
        return value;
      },
    };
  }

  /** The captured tapes as an immutable {@link ResponseTape}. */
  responseTape(): ResponseTape {
    return this.responses;
  }
}

/** Replays previously-captured tapes; throws when a handler over-reads. */
export class FrozenSession {
  private clockCursor = 0;
  private randomCursor = 0;
  private readonly responseCursor: Record<string, number> = {};

  constructor(
    private readonly clock: readonly number[],
    private readonly random: readonly number[],
    private readonly responses: ResponseTape,
  ) {}

  contextFor(seq: number): ReplayContext {
    return {
      seq,
      now: (): number => {
        if (this.clockCursor >= this.clock.length) {
          throw new DeterminismError(
            `handler called now() more times than recorded (event ${seq}); clock tape exhausted`,
          );
        }
        return this.clock[this.clockCursor++]!;
      },
      random: (): number => {
        if (this.randomCursor >= this.random.length) {
          throw new DeterminismError(
            `handler called random() more times than recorded (event ${seq}); random tape exhausted`,
          );
        }
        return this.random[this.randomCursor++]!;
      },
      respond: async <T extends JsonValue>(
        key: string,
        _produce: () => T | Promise<T>,
      ): Promise<T> => {
        const tape = this.responses[key];
        const index = this.responseCursor[key] ?? 0;
        if (tape === undefined || index >= tape.length) {
          throw new DeterminismError(
            `no recorded response for key "${key}" (event ${seq}); IO tape exhausted`,
          );
        }
        this.responseCursor[key] = index + 1;
        return cloneJson(tape[index]!) as T;
      },
    };
  }

  /**
   * Assert the handler consumed *all* recorded nondeterminism. An under-read
   * (fewer now()/random()/respond() calls than were captured) means behavior
   * drifted — e.g. a code change dropped an IO call — even if the surviving
   * outputs happen to match. Called after a replay so that counts as drift too,
   * not just over-reads and output diffs.
   */
  assertFullyConsumed(): void {
    if (this.clockCursor < this.clock.length) {
      throw new DeterminismError(
        `handler read ${this.clockCursor} of ${this.clock.length} recorded now() values; ` +
          `${this.clock.length - this.clockCursor} unconsumed (under-read)`,
      );
    }
    if (this.randomCursor < this.random.length) {
      throw new DeterminismError(
        `handler read ${this.randomCursor} of ${this.random.length} recorded random() values; ` +
          `${this.random.length - this.randomCursor} unconsumed (under-read)`,
      );
    }
    for (const [key, tape] of Object.entries(this.responses)) {
      const used = this.responseCursor[key] ?? 0;
      if (used < tape.length) {
        throw new DeterminismError(
          `handler consumed ${used} of ${tape.length} recorded responses for key "${key}"; ` +
            `${tape.length - used} unconsumed (under-read)`,
        );
      }
    }
  }
}
