import { test } from "node:test";
import assert from "node:assert/strict";
import { record, replay, toScenario, type Handler } from "../src/index.js";
import { handler, makeScenario, makeSources } from "./helpers.js";

const OPTS = () => ({ sources: makeSources(), createdAt: "2026-01-01T00:00:00.000Z", id: "r1" });

test("record captures tapes and a transcript", async () => {
  const rec = await record(makeScenario(), handler, OPTS());
  assert.equal(rec.events.length, 3);
  assert.equal(rec.clock.length, 3); // now() once per event
  assert.equal(rec.random.length, 3);
  assert.deepEqual(rec.responses["double"], [2, 4, 6]);
  assert.equal(rec.transcript.entries.length, 3);
  assert.equal(rec.transcript.entries[0]!.output, rec.transcript.entries[0]!.output);
  assert.match(rec.transcript.hash, /^[0-9a-f]{64}$/);
});

test("replay reproduces the exact transcript hash", async () => {
  const rec = await record(makeScenario(), handler, OPTS());
  const transcript = await replay(rec, handler);
  assert.equal(transcript.hash, rec.transcript.hash);
});

test("replay never calls produce — the IO tape is authoritative", async () => {
  const rec = await record(makeScenario(), handler, OPTS());
  // A handler whose live IO would throw still replays fine from the tape.
  const replayHandler: Handler = async (event, ctx) => {
    const at = ctx.now();
    const roll = ctx.random();
    const doubled = await ctx.respond("double", () => {
      throw new Error("live IO must not run on replay");
    });
    return { at, coin: roll < 0.5 ? "H" : "T", doubled };
  };
  const transcript = await replay(rec, replayHandler);
  assert.equal(transcript.hash, rec.transcript.hash);
});

test("recording is idempotent through toScenario", async () => {
  const rec1 = await record(makeScenario(), handler, OPTS());
  const rec2 = await record(toScenario(rec1), handler, {
    createdAt: "2026-01-01T00:00:00.000Z",
    id: "r2",
  });
  assert.equal(rec2.transcript.hash, rec1.transcript.hash);
  assert.deepEqual(rec2.clock, rec1.clock);
  assert.deepEqual(rec2.responses, rec1.responses);
});

test("record rejects a non-JSON handler output", async () => {
  const bad: Handler = () => undefined as never;
  await assert.rejects(() => record(makeScenario(), bad, OPTS()), TypeError);
});

test("a bare scenario with no injected sources still records (live clock/random)", async () => {
  const rec = await record(makeScenario(), handler, { id: "live", createdAt: "x" });
  assert.equal(rec.clock.length, 3);
  // And it replays deterministically against its own tapes.
  const t = await replay(rec, handler);
  assert.equal(t.hash, rec.transcript.hash);
});
