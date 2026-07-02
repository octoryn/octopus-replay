/**
 * Verification and diffing.
 *
 * `verifyDeterminism` replays a recording through a (possibly changed) handler
 * and reports whether the transcript is byte-for-byte identical — and if not,
 * the first point of divergence. This is the harness's headline operation: run
 * it in CI and a change that alters governed behavior fails with an exact
 * pointer to what changed.
 */
import type {
  Divergence,
  Handler,
  JsonValue,
  Recording,
  Transcript,
  VerifyResult,
} from "./types.js";
import { canonicalEqual } from "./hash.js";
import { replay } from "./harness.js";
import { DeterminismError } from "./errors.js";

/** The first point at which two transcripts differ, or `undefined` if equal. */
export function diffTranscripts(expected: Transcript, actual: Transcript): Divergence | undefined {
  const min = Math.min(expected.entries.length, actual.entries.length);
  for (let i = 0; i < min; i++) {
    const e = expected.entries[i]!;
    const a = actual.entries[i]!;
    if (!canonicalEqual(e.output, a.output)) {
      return {
        seq: e.seq,
        kind: "output",
        expected: e.output,
        actual: a.output,
        detail: `output differs at event ${e.seq}`,
      };
    }
  }
  if (expected.entries.length > actual.entries.length) {
    const e = expected.entries[min]!;
    return {
      seq: e.seq,
      kind: "missing",
      expected: e.output,
      detail: `replay produced ${actual.entries.length} outputs, expected ${expected.entries.length}`,
    };
  }
  if (actual.entries.length > expected.entries.length) {
    const a = actual.entries[min]!;
    return {
      seq: a.seq,
      kind: "extra",
      actual: a.output,
      detail: `replay produced ${actual.entries.length} outputs, expected ${expected.entries.length}`,
    };
  }
  return undefined;
}

/**
 * Replay `recording` through `handler` and compare against the recorded golden
 * transcript. A handler that over-reads nondeterminism (a {@link DeterminismError})
 * is reported as a divergence rather than thrown, so a single call classifies
 * every kind of drift.
 */
export async function verifyDeterminism(
  recording: Recording,
  handler: Handler,
): Promise<VerifyResult> {
  let actual: Transcript;
  try {
    actual = await replay(recording, handler);
  } catch (cause) {
    if (cause instanceof DeterminismError) {
      return {
        ok: false,
        expectedHash: recording.transcript.hash,
        actualHash: "",
        divergence: { seq: -1, kind: "output", detail: cause.message },
      };
    }
    throw cause;
  }
  const divergence = diffTranscripts(recording.transcript, actual);
  return {
    ok: divergence === undefined,
    expectedHash: recording.transcript.hash,
    actualHash: actual.hash,
    ...(divergence !== undefined ? { divergence } : {}),
  };
}

/** Compare the golden transcripts of two recordings (e.g. before/after a fix). */
export function diffRecordings(a: Recording, b: Recording): Divergence | undefined {
  return diffTranscripts(a.transcript, b.transcript);
}

/** A short human-readable rendering of a divergence for CLI output. */
export function formatDivergence(d: Divergence): string {
  const lines = [`divergence at event ${d.seq} (${d.kind}): ${d.detail}`];
  if (d.expected !== undefined) lines.push(`  expected: ${preview(d.expected)}`);
  if (d.actual !== undefined) lines.push(`  actual:   ${preview(d.actual)}`);
  return lines.join("\n");
}

function preview(value: JsonValue): string {
  const s = JSON.stringify(value);
  return s.length > 200 ? `${s.slice(0, 197)}...` : s;
}
