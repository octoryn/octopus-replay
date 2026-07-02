import { test } from "node:test";
import assert from "node:assert/strict";
import {
  diffTranscripts,
  record,
  verifyDeterminism,
  type Handler,
  type Transcript,
} from "../src/index.js";
import { handler, makeScenario, makeSources } from "./helpers.js";

const OPTS = () => ({ sources: makeSources(), createdAt: "2026-01-01T00:00:00.000Z", id: "r1" });

test("verifyDeterminism passes when the handler is unchanged", async () => {
  const rec = await record(makeScenario(), handler, OPTS());
  const result = await verifyDeterminism(rec, handler);
  assert.ok(result.ok);
  assert.equal(result.expectedHash, result.actualHash);
  assert.equal(result.divergence, undefined);
});

test("verifyDeterminism reports the first divergence when output changes", async () => {
  const rec = await record(makeScenario(), handler, OPTS());
  const changed: Handler = async (event, ctx) => {
    const at = ctx.now();
    const roll = ctx.random();
    const doubled = await ctx.respond("double", () => (event as { n: number }).n * 2);
    // Regression: tripled instead of the recorded shape.
    return { at, coin: roll < 0.5 ? "H" : "T", doubled, extra: true };
  };
  const result = await verifyDeterminism(rec, changed);
  assert.equal(result.ok, false);
  assert.equal(result.divergence?.kind, "output");
  assert.equal(result.divergence?.seq, 0);
});

test("verifyDeterminism surfaces over-reads as a divergence, not a throw", async () => {
  const rec = await record(makeScenario(), handler, OPTS());
  const greedy: Handler = (event, ctx) => {
    ctx.now();
    ctx.now(); // second read — the recording only captured one per event
    return { n: (event as { n: number }).n };
  };
  const result = await verifyDeterminism(rec, greedy);
  assert.equal(result.ok, false);
  assert.match(result.divergence?.detail ?? "", /exhausted/);
});

test("verifyDeterminism catches an under-read (a dropped IO call)", async () => {
  // Record a handler that reads the clock twice and does an 'audit' IO.
  const scenario = { events: [{ seq: 0, event: { n: 1 } }] };
  const recordHandler: Handler = async (event, ctx) => {
    const first = ctx.now();
    ctx.now();
    await ctx.respond("audit", () => ({ logged: (event as { n: number }).n }));
    return { first };
  };
  const rec = await record(scenario, recordHandler, {
    sources: makeSources(),
    createdAt: "2026-01-01T00:00:00.000Z",
    id: "u1",
  });
  // A changed handler drops the second now() and the audit IO, but returns the
  // same output. Output matches, yet behavior drifted — must be caught.
  const changed: Handler = (event, ctx) => {
    const first = ctx.now();
    return { first };
  };
  const result = await verifyDeterminism(rec, changed);
  assert.equal(result.ok, false);
  assert.match(result.divergence?.detail ?? "", /under-read/);
});

test("diffTranscripts classifies count mismatches", () => {
  const a: Transcript = { entries: [{ seq: 0, output: 1 }], hash: "x" };
  const b: Transcript = {
    entries: [
      { seq: 0, output: 1 },
      { seq: 1, output: 2 },
    ],
    hash: "y",
  };
  assert.equal(diffTranscripts(a, b)?.kind, "extra");
  assert.equal(diffTranscripts(b, a)?.kind, "missing");
  assert.equal(diffTranscripts(a, a), undefined);
});
