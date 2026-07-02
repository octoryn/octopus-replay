/**
 * Core contracts for octopus-replay.
 *
 * The harness freezes every source of nondeterminism — clock, randomness, and
 * external IO responses — so a handler that consumes them only through the
 * {@link ReplayContext} produces a byte-identical {@link Transcript} on every
 * replay. A {@link Scenario} is the reproducible input (events + optional frozen
 * nondeterminism) recovered from logs or fixtures; a {@link Recording} is a
 * scenario plus the transcript it produced, i.e. a golden incident you can
 * re-run and verify against forever.
 */
import type { JsonValue } from "./hash.js";

export type { JsonValue } from "./hash.js";

/** The recording format version, bumped when the on-disk shape changes. */
export const RECORDING_VERSION = "1";

/** A single input event with its position in the stream. */
export interface RecordedEvent {
  readonly seq: number;
  readonly event: JsonValue;
}

/** Captured IO responses, keyed by a canonical request key, consumed in order. */
export type ResponseTape = Readonly<Record<string, readonly JsonValue[]>>;

/**
 * Reproducible inputs: the event stream plus any frozen nondeterminism. Produced
 * by the source adapters (`fromJsonl`, `fromWebhookFixtures`) or restored from a
 * {@link Recording}. When `clock`/`random`/`responses` are absent, recording
 * captures them live; when present, they are replayed exactly.
 */
export interface Scenario {
  readonly events: readonly RecordedEvent[];
  /** Timestamps returned by `ctx.now()`, in call order. */
  readonly clock?: readonly number[];
  /** Values returned by `ctx.random()`, in call order. */
  readonly random?: readonly number[];
  /** Recorded IO responses for `ctx.respond(key, …)`. */
  readonly responses?: ResponseTape;
  readonly meta?: ScenarioMeta;
}

export interface ScenarioMeta {
  readonly id?: string;
  readonly note?: string;
}

/** One handler output in the transcript. */
export interface TranscriptEntry {
  readonly seq: number;
  readonly output: JsonValue;
}

/** The ordered handler outputs and their canonical hash. */
export interface Transcript {
  readonly entries: readonly TranscriptEntry[];
  /** SHA-256 over the canonical encoding of `entries`. */
  readonly hash: string;
}

/** A scenario together with the transcript it produced — a golden recording. */
export interface Recording {
  readonly meta: RecordingMeta;
  readonly events: readonly RecordedEvent[];
  readonly clock: readonly number[];
  readonly random: readonly number[];
  readonly responses: ResponseTape;
  readonly transcript: Transcript;
}

export interface RecordingMeta {
  readonly recordingVersion: string;
  readonly id: string;
  readonly createdAt: string;
  readonly note?: string;
}

/**
 * What a handler is given for each event. Every nondeterministic input a handler
 * needs must come through this context; anything it reads directly (Date.now,
 * Math.random, live network) escapes the harness and will diverge.
 *
 * Ordering contract: `now()` and `random()` are drawn from a single per-run tape
 * in call order. The handler must therefore consume them in a **deterministic
 * order** — do not let the interleaving of `now()`/`random()`/`respond()` calls
 * depend on wall-clock timing or concurrent scheduling (e.g. racing two branches
 * with `Promise.all` where which branch calls `now()` first is timing-dependent).
 * Such a handler is not a deterministic function of its inputs, so record and
 * replay may draw the tape in different orders and diverge. IO ordering is safe:
 * `respond()` tapes are keyed, so each `key` has its own independent FIFO.
 */
export interface ReplayContext {
  /** 0-based index of the event currently being handled. */
  readonly seq: number;
  /** Frozen wall-clock reading (ms since epoch), captured/replayed in order. */
  now(): number;
  /** Frozen pseudo-random value in [0, 1), captured/replayed in order. */
  random(): number;
  /**
   * Perform (record) or replay an external IO call. During recording `produce`
   * is invoked and its result taped under `key`; during replay the taped result
   * is returned and `produce` is never called.
   */
  respond<T extends JsonValue>(key: string, produce: () => T | Promise<T>): Promise<T>;
}

/** A deterministic function of an event and its context. */
export type Handler = (event: JsonValue, ctx: ReplayContext) => JsonValue | Promise<JsonValue>;

/** Where two transcripts first differ. */
export interface Divergence {
  readonly seq: number;
  readonly kind: "output" | "missing" | "extra" | "count";
  readonly expected?: JsonValue;
  readonly actual?: JsonValue;
  readonly detail: string;
}

/** The result of verifying a recording against a (possibly changed) handler. */
export interface VerifyResult {
  readonly ok: boolean;
  readonly expectedHash: string;
  readonly actualHash: string;
  /** Present iff `ok` is false: the first point of divergence. */
  readonly divergence?: Divergence;
}

/** Live sources used while recording; injectable for deterministic tests. */
export interface RecordSources {
  /** Returns the current time in ms. Defaults to `Date.now`. */
  readonly clock?: () => number;
  /** Returns a value in [0, 1). Defaults to `Math.random`. */
  readonly random?: () => number;
}
