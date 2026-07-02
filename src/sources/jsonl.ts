/**
 * Build a {@link Scenario} from a JSONL / NDJSON event log — the most common
 * shape of a captured production stream. Each non-empty line is one event; blank
 * lines are skipped. The result is a *bare* scenario (events only): record it
 * once against your handler to capture a golden recording with frozen tapes.
 */
import type { JsonValue, Scenario, ScenarioMeta } from "../types.js";
import { RecordingFormatError } from "../errors.js";

export interface FromJsonlOptions {
  /**
   * Extract the event from each parsed line (e.g. unwrap `{ "event": … }`).
   * Defaults to the whole parsed line.
   */
  readonly select?: (line: JsonValue, index: number) => JsonValue;
  readonly meta?: ScenarioMeta;
}

/** Parse NDJSON text into a bare scenario. */
export function fromJsonl(text: string, options: FromJsonlOptions = {}): Scenario {
  const select = options.select ?? ((line: JsonValue): JsonValue => line);
  const events: { seq: number; event: JsonValue }[] = [];
  const lines = text.split("\n");
  let seq = 0;
  for (const [i, raw] of lines.entries()) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    let parsed: JsonValue;
    try {
      parsed = JSON.parse(trimmed) as JsonValue;
    } catch (cause) {
      throw new RecordingFormatError(`invalid JSON on line ${i + 1}: ${(cause as Error).message}`);
    }
    events.push({ seq: seq++, event: select(parsed, i) });
  }
  return { events, ...(options.meta !== undefined ? { meta: options.meta } : {}) };
}

/** Build a bare scenario directly from an array of events. */
export function fromEvents(events: readonly JsonValue[], meta?: ScenarioMeta): Scenario {
  return {
    events: events.map((event, seq) => ({ seq, event })),
    ...(meta !== undefined ? { meta } : {}),
  };
}
