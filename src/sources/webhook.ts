/**
 * Build a {@link Scenario} from captured webhook fixtures.
 *
 * Webhook deliveries are the classic "replay this incident" input: a pile of
 * captured payloads, sometimes out of order. This adapter orders them
 * deterministically (by `receivedAt` when present, else input order) and emits
 * one event per delivery. Pure data-in/data-out — reading the fixtures off disk
 * is the caller's (or the CLI's) job.
 */
import type { JsonValue, Scenario, ScenarioMeta } from "../types.js";

export interface WebhookFixture {
  /** The delivered payload (the event body). */
  readonly payload: JsonValue;
  /** Optional receipt time (ms) used to order deliveries. */
  readonly receivedAt?: number;
  /** Optional delivery id, preserved on the emitted event when `wrap` is set. */
  readonly id?: string;
  /** Optional headers, preserved on the emitted event when `wrap` is set. */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface FromWebhookOptions {
  /**
   * When true, each event is `{ id?, headers?, payload }` instead of the bare
   * payload — useful when the handler inspects delivery metadata.
   */
  readonly wrap?: boolean;
  readonly meta?: ScenarioMeta;
}

/** Order webhook fixtures deterministically and build a bare scenario. */
export function fromWebhookFixtures(
  fixtures: readonly WebhookFixture[],
  options: FromWebhookOptions = {},
): Scenario {
  // Stable sort: by receivedAt when both have it, otherwise preserve input order.
  const indexed = fixtures.map((fixture, index) => ({ fixture, index }));
  indexed.sort((a, b) => {
    const at = a.fixture.receivedAt;
    const bt = b.fixture.receivedAt;
    if (at !== undefined && bt !== undefined && at !== bt) return at - bt;
    return a.index - b.index;
  });

  const events = indexed.map(({ fixture }, seq) => ({
    seq,
    event: options.wrap ? wrap(fixture) : fixture.payload,
  }));

  return { events, ...(options.meta !== undefined ? { meta: options.meta } : {}) };
}

function wrap(fixture: WebhookFixture): JsonValue {
  const event: { [key: string]: JsonValue } = { payload: fixture.payload };
  if (fixture.id !== undefined) event["id"] = fixture.id;
  if (fixture.headers !== undefined) event["headers"] = fixture.headers as JsonValue;
  return event;
}
