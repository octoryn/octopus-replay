import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRecording, record, serializeRecording } from "../src/index.js";
import { RecordingFormatError } from "../src/errors.js";
import { assertRecording } from "../src/recording.js";
import { handler, makeScenario, makeSources } from "./helpers.js";

test("serialize → parse round-trips a recording exactly", async () => {
  const rec = await record(makeScenario(), handler, {
    sources: makeSources(),
    createdAt: "2026-01-01T00:00:00.000Z",
    id: "r1",
    note: "golden",
  });
  const parsed = parseRecording(serializeRecording(rec));
  assert.deepEqual(parsed, rec);
});

test("parseRecording rejects invalid JSON and bad shapes", () => {
  assert.throws(() => parseRecording("{not json"), RecordingFormatError);
  assert.throws(() => assertRecording({}), RecordingFormatError);
  assert.throws(
    () => assertRecording({ meta: { recordingVersion: "1", id: "x" }, events: "nope" }),
    RecordingFormatError,
  );
});

test("parseRecording rejects an unsupported recordingVersion", () => {
  assert.throws(
    () =>
      assertRecording({
        meta: { recordingVersion: "999", id: "x" },
        events: [],
        clock: [],
        random: [],
        responses: {},
        transcript: { entries: [], hash: "h" },
      }),
    /unsupported recordingVersion/,
  );
});

test("assertRecording accepts a well-formed minimal recording", () => {
  const rec = assertRecording({
    meta: { recordingVersion: "1", id: "x", createdAt: "t" },
    events: [{ seq: 0, event: { a: 1 } }],
    clock: [1],
    random: [0.5],
    responses: { k: [true] },
    transcript: { entries: [{ seq: 0, output: 2 }], hash: "h" },
  });
  assert.equal(rec.meta.id, "x");
  assert.equal(rec.events.length, 1);
});
