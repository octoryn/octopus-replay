import { test } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../src/random.js";
import { sequenceClock, steppingClock } from "../src/clock.js";
import { fromEvents, fromJsonl } from "../src/sources/jsonl.js";
import { fromWebhookFixtures } from "../src/sources/webhook.js";
import { RecordingFormatError } from "../src/errors.js";

test("seededRandom is deterministic and stays in [0,1)", () => {
  const a = seededRandom(42);
  const b = seededRandom(42);
  const seqA = [a(), a(), a()];
  const seqB = [b(), b(), b()];
  assert.deepEqual(seqA, seqB);
  for (const n of seqA) assert.ok(n >= 0 && n < 1);
  assert.notDeepEqual(seqA, [seededRandom(43)(), seededRandom(43)(), seededRandom(43)()]);
});

test("steppingClock starts at start and steps each call", () => {
  const c = steppingClock(1000, 500);
  assert.deepEqual([c(), c(), c()], [1000, 1500, 2000]);
});

test("sequenceClock returns timestamps then throws when exhausted", () => {
  const c = sequenceClock([5, 6]);
  assert.equal(c(), 5);
  assert.equal(c(), 6);
  assert.throws(() => c(), RangeError);
});

test("fromJsonl parses NDJSON, skips blanks, assigns seq", () => {
  const scenario = fromJsonl('{"n":1}\n\n{"n":2}\n');
  assert.deepEqual(
    scenario.events.map((e) => e.seq),
    [0, 1],
  );
  assert.deepEqual(scenario.events[1]!.event, { n: 2 });
});

test("fromJsonl select can unwrap and it reports bad lines", () => {
  const scenario = fromJsonl('{"event":{"k":1}}', {
    select: (line) => (line as { event: unknown }).event as never,
  });
  assert.deepEqual(scenario.events[0]!.event, { k: 1 });
  assert.throws(() => fromJsonl("{bad}"), RecordingFormatError);
});

test("fromEvents wraps a plain array", () => {
  const scenario = fromEvents([{ a: 1 }, { a: 2 }]);
  assert.deepEqual(
    scenario.events.map((e) => e.event),
    [{ a: 1 }, { a: 2 }],
  );
});

test("fromWebhookFixtures orders by receivedAt and can wrap metadata", () => {
  const scenario = fromWebhookFixtures(
    [
      { payload: { id: "b" }, receivedAt: 200 },
      { payload: { id: "a" }, receivedAt: 100, id: "d1", headers: { "x-sig": "abc" } },
    ],
    { wrap: true },
  );
  assert.equal((scenario.events[0]!.event as { payload: { id: string } }).payload.id, "a");
  assert.equal((scenario.events[0]!.event as { id: string }).id, "d1");
  assert.equal((scenario.events[1]!.event as { payload: { id: string } }).payload.id, "b");
});
