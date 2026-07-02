/** Serialize, parse, and validate the on-disk recording format. */
import type { JsonValue, Recording, ResponseTape, TranscriptEntry } from "./types.js";
import { RECORDING_VERSION } from "./types.js";
import { RecordingFormatError } from "./errors.js";

/** Pretty-printed JSON of a recording, suitable for committing as a fixture. */
export function serializeRecording(recording: Recording): string {
  return JSON.stringify(recording, null, 2);
}

/** Parse and validate a recording from JSON text. Throws on any shape error. */
export function parseRecording(text: string): Recording {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new RecordingFormatError(`recording is not valid JSON: ${(cause as Error).message}`);
  }
  return assertRecording(parsed);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function numberArray(v: unknown, field: string): number[] {
  if (!Array.isArray(v) || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new RecordingFormatError(`"${field}" must be an array of finite numbers`);
  }
  return v as number[];
}

/** Validate an untrusted value as a {@link Recording}, or throw. */
export function assertRecording(value: unknown): Recording {
  if (!isObject(value)) throw new RecordingFormatError("recording must be an object");

  const meta = value["meta"];
  if (
    !isObject(meta) ||
    typeof meta["recordingVersion"] !== "string" ||
    typeof meta["id"] !== "string"
  ) {
    throw new RecordingFormatError('recording "meta" must have string "recordingVersion" and "id"');
  }
  if (meta["recordingVersion"] !== RECORDING_VERSION) {
    throw new RecordingFormatError(
      `unsupported recordingVersion "${meta["recordingVersion"]}" (expected "${RECORDING_VERSION}")`,
    );
  }

  const events = value["events"];
  if (!Array.isArray(events)) throw new RecordingFormatError('"events" must be an array');
  for (const [i, e] of events.entries()) {
    if (!isObject(e) || typeof e["seq"] !== "number" || !("event" in e)) {
      throw new RecordingFormatError(`events[${i}] must have a numeric "seq" and an "event"`);
    }
  }

  const clock = numberArray(value["clock"], "clock");
  const random = numberArray(value["random"], "random");

  const responsesRaw = value["responses"];
  if (!isObject(responsesRaw)) throw new RecordingFormatError('"responses" must be an object');
  for (const [key, tape] of Object.entries(responsesRaw)) {
    if (!Array.isArray(tape))
      throw new RecordingFormatError(`responses["${key}"] must be an array`);
  }

  const transcript = value["transcript"];
  if (
    !isObject(transcript) ||
    !Array.isArray(transcript["entries"]) ||
    typeof transcript["hash"] !== "string"
  ) {
    throw new RecordingFormatError('"transcript" must have an "entries" array and a string "hash"');
  }
  for (const [i, entry] of (transcript["entries"] as unknown[]).entries()) {
    if (!isObject(entry) || typeof entry["seq"] !== "number" || !("output" in entry)) {
      throw new RecordingFormatError(
        `transcript.entries[${i}] must have a numeric "seq" and an "output"`,
      );
    }
  }

  // Shape is validated; the structural casts below are now sound.
  return {
    meta: {
      recordingVersion: RECORDING_VERSION,
      id: meta["id"],
      createdAt: typeof meta["createdAt"] === "string" ? meta["createdAt"] : "",
      ...(typeof meta["note"] === "string" ? { note: meta["note"] } : {}),
    },
    events: events as { seq: number; event: JsonValue }[],
    clock,
    random,
    responses: responsesRaw as ResponseTape,
    transcript: {
      entries: transcript["entries"] as TranscriptEntry[],
      hash: transcript["hash"],
    },
  };
}
