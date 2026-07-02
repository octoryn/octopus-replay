/** Shared fixtures: a deterministic scenario, sources, and handler. */
import {
  fromEvents,
  seededRandom,
  steppingClock,
  type Handler,
  type RecordSources,
  type Scenario,
} from "../src/index.js";

export function makeScenario(): Scenario {
  return fromEvents([{ n: 1 }, { n: 2 }, { n: 3 }], { id: "test-scenario" });
}

/** Fresh, deterministic sources (generators are stateful — never share them). */
export function makeSources(): RecordSources {
  return { clock: steppingClock(1000, 1000), random: seededRandom(7) };
}

/** A handler that reads clock, random, and one IO response per event. */
export const handler: Handler = async (event, ctx) => {
  const at = ctx.now();
  const roll = ctx.random();
  const doubled = await ctx.respond("double", () => (event as { n: number }).n * 2);
  return { at, coin: roll < 0.5 ? "H" : "T", doubled };
};
