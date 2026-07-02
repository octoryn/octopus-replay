/**
 * octopus-replay — make every incident byte-for-byte reproducible.
 *
 * A determinism harness for governed event streams. It freezes every source of
 * nondeterminism — clock, randomness, and external IO — so a handler that reads
 * them only through the {@link ReplayContext} replays to a byte-identical
 * transcript. Capture a golden recording from a real incident; re-run it in CI
 * and any change that alters governed behavior fails with an exact pointer.
 *
 *   Scenario (logs/fixtures) → record → Recording ── replay ──▶ Transcript
 *                                          └────── verify ─────▶ pass / divergence
 */

// Harness.
export { record, replay, toScenario } from "./harness.js";
export type { RecordOptions } from "./harness.js";
export { verifyDeterminism, diffTranscripts, diffRecordings, formatDivergence } from "./verify.js";

// Core contracts.
export type {
  JsonValue,
  RecordedEvent,
  ResponseTape,
  Scenario,
  ScenarioMeta,
  Transcript,
  TranscriptEntry,
  Recording,
  RecordingMeta,
  ReplayContext,
  Handler,
  Divergence,
  VerifyResult,
  RecordSources,
} from "./types.js";
export { RECORDING_VERSION } from "./types.js";

// Canonical hashing (the byte-for-byte foundation).
export { stableStringify, canonicalHash, canonicalEqual, cloneJson } from "./hash.js";

// Deterministic sources.
export { seededRandom } from "./random.js";
export { steppingClock, sequenceClock } from "./clock.js";

// Recording format.
export { serializeRecording, parseRecording, assertRecording } from "./recording.js";

// Source adapters.
export { fromJsonl, fromEvents } from "./sources/jsonl.js";
export type { FromJsonlOptions } from "./sources/jsonl.js";
export { fromWebhookFixtures } from "./sources/webhook.js";
export type { WebhookFixture, FromWebhookOptions } from "./sources/webhook.js";

// Errors.
export { DeterminismError, RecordingFormatError } from "./errors.js";
