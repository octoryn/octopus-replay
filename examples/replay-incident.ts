/**
 * Runnable example: capture a golden recording of a small "incident" event
 * stream, then show that (a) replaying an unchanged handler reproduces it
 * byte-for-byte, and (b) a changed handler is caught with an exact divergence.
 *
 *   npm run example
 */
import {
  fromEvents,
  record,
  seededRandom,
  steppingClock,
  verifyDeterminism,
  type Handler,
} from "../src/index.js";

// A tiny governed handler: it stamps a time, makes a policy roll, and performs
// one external IO call (looked up through ctx.respond so it is captured).
const handler: Handler = async (event, ctx) => {
  const receivedAt = ctx.now();
  const sampled = ctx.random() < 0.2; // 20% sampled for audit
  const balance = await ctx.respond(
    "account.balance",
    () => 1000 - (event as { amount: number }).amount,
  );
  return { receivedAt, sampled, approved: balance >= 0, balance };
};

// A regression: someone flips the approval boundary to `> 0`.
const changedHandler: Handler = async (event, ctx) => {
  const receivedAt = ctx.now();
  const sampled = ctx.random() < 0.2;
  const balance = await ctx.respond(
    "account.balance",
    () => 1000 - (event as { amount: number }).amount,
  );
  return { receivedAt, sampled, approved: balance > 0, balance };
};

async function main(): Promise<void> {
  const scenario = fromEvents([{ amount: 300 }, { amount: 1000 }, { amount: 50 }], {
    id: "incident-4211",
    note: "three charges captured from production",
  });

  // Capture a golden recording under deterministic sources.
  const recording = await record(scenario, handler, {
    sources: {
      clock: steppingClock(Date.parse("2026-07-03T00:00:00Z"), 1000),
      random: seededRandom(99),
    },
    createdAt: "2026-07-03T00:00:00.000Z",
  });
  console.log(
    `recorded incident "${recording.meta.id}" — ${recording.transcript.entries.length} outputs`,
  );
  console.log(`transcript hash: ${recording.transcript.hash.slice(0, 16)}…`);

  // Same handler → byte-for-byte reproducible.
  const good = await verifyDeterminism(recording, handler);
  console.log(
    `\nunchanged handler → ${good.ok ? "✔ deterministic (reproduced exactly)" : "✖ diverged"}`,
  );

  // Changed handler → caught, with a pointer to the first divergence.
  const bad = await verifyDeterminism(recording, changedHandler);
  console.log(`changed handler   → ${bad.ok ? "✔ (unexpected!)" : "✖ divergence caught"}`);
  if (bad.divergence) {
    console.log(`  at event ${bad.divergence.seq}: ${bad.divergence.detail}`);
    console.log(`  expected ${JSON.stringify(bad.divergence.expected)}`);
    console.log(`  actual   ${JSON.stringify(bad.divergence.actual)}`);
  }
}

void main();
