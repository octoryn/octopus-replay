/**
 * The record/replay core.
 *
 *   record(scenario, handler)  → run a handler, capture a golden Recording
 *   replay(recording, handler) → re-run under frozen nondeterminism → Transcript
 *
 * `replay` is pure: given a recording and a handler it touches no live clock,
 * RNG, or network, so its transcript is a deterministic function of its inputs.
 */
import type {
  Handler,
  JsonValue,
  Recording,
  RecordSources,
  Scenario,
  Transcript,
  TranscriptEntry,
} from "./types.js";
import { RECORDING_VERSION } from "./types.js";
import { canonicalHash, cloneJson } from "./hash.js";
import { CaptureSession, FrozenSession } from "./context.js";

interface Session {
  contextFor(seq: number): import("./types.js").ReplayContext;
}

async function runEvents(
  session: Session,
  events: readonly { seq: number; event: JsonValue }[],
  handler: Handler,
): Promise<TranscriptEntry[]> {
  const entries: TranscriptEntry[] = [];
  for (const { seq, event } of events) {
    const output = await handler(event, session.contextFor(seq));
    // Clone to assert the output is canonicalizable JSON and to isolate it.
    entries.push({ seq, output: cloneJson(output as JsonValue) });
  }
  return entries;
}

function toTranscript(entries: TranscriptEntry[]): Transcript {
  return { entries, hash: canonicalHash(entries as unknown as JsonValue) };
}

/** Is every nondeterminism channel already frozen on this scenario? */
function isFrozen(scenario: Scenario): boolean {
  return (
    scenario.clock !== undefined &&
    scenario.random !== undefined &&
    scenario.responses !== undefined
  );
}

export interface RecordOptions {
  /** Live sources for capture (ignored for a fully-frozen scenario). */
  readonly sources?: RecordSources;
  /** Stable id for the recording. Defaults to a hash of the events. */
  readonly id?: string;
  /** ISO timestamp for `meta.createdAt`. Defaults to now. */
  readonly createdAt?: string;
  readonly note?: string;
}

/**
 * Run `handler` over a scenario and capture a {@link Recording}. A bare scenario
 * (events only) is run against live sources — `Date.now`/`Math.random` by
 * default, or the injected {@link RecordSources} — and every consumed value is
 * taped. A fully-frozen scenario is re-materialized from its own tapes.
 */
export async function record(
  scenario: Scenario,
  handler: Handler,
  options: RecordOptions = {},
): Promise<Recording> {
  let entries: TranscriptEntry[];
  let clock: readonly number[];
  let random: readonly number[];
  let responses: Recording["responses"];

  if (isFrozen(scenario)) {
    const session = new FrozenSession(scenario.clock!, scenario.random!, scenario.responses!);
    entries = await runEvents(session, scenario.events, handler);
    clock = scenario.clock!;
    random = scenario.random!;
    responses = scenario.responses!;
  } else {
    const sources = {
      clock: options.sources?.clock ?? ((): number => Date.now()),
      random: options.sources?.random ?? ((): number => Math.random()),
    };
    const session = new CaptureSession(sources);
    entries = await runEvents(session, scenario.events, handler);
    clock = session.clock;
    random = session.random;
    responses = session.responseTape();
  }

  const events = scenario.events.map((e) => ({ seq: e.seq, event: cloneJson(e.event) }));
  const id =
    options.id ?? scenario.meta?.id ?? canonicalHash(events as unknown as JsonValue).slice(0, 16);
  const note = options.note ?? scenario.meta?.note;

  return {
    meta: {
      recordingVersion: RECORDING_VERSION,
      id,
      createdAt: options.createdAt ?? new Date().toISOString(),
      ...(note !== undefined ? { note } : {}),
    },
    events,
    clock,
    random,
    responses,
    transcript: toTranscript(entries),
  };
}

/**
 * Replay a recording through `handler` under frozen nondeterminism and return
 * the resulting transcript. Deterministic and side-effect-free: no live clock,
 * RNG, or IO is touched. Throws {@link DeterminismError} if the handler reads
 * more nondeterminism than the recording captured.
 */
export async function replay(recording: Recording, handler: Handler): Promise<Transcript> {
  const session = new FrozenSession(recording.clock, recording.random, recording.responses);
  const entries = await runEvents(session, recording.events, handler);
  // Under-reading captured nondeterminism (e.g. a dropped IO call) is drift too,
  // even when the surviving outputs match — so require the tapes be exhausted.
  session.assertFullyConsumed();
  return toTranscript(entries);
}

/** The scenario embedded in a recording (its inputs and frozen tapes). */
export function toScenario(recording: Recording): Scenario {
  return {
    events: recording.events,
    clock: recording.clock,
    random: recording.random,
    responses: recording.responses,
    meta: {
      id: recording.meta.id,
      ...(recording.meta.note !== undefined ? { note: recording.meta.note } : {}),
    },
  };
}
