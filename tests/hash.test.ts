import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonicalEqual,
  canonicalHash,
  cloneJson,
  stableStringify,
  type JsonValue,
} from "../src/hash.js";

test("stableStringify sorts object keys at every depth", () => {
  assert.equal(stableStringify({ b: 1, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"b":1}');
});

test("canonicalEqual and canonicalHash ignore key order", () => {
  const a: JsonValue = { x: 1, y: [1, { p: 2, q: 3 }] };
  const b: JsonValue = { y: [1, { q: 3, p: 2 }], x: 1 };
  assert.ok(canonicalEqual(a, b));
  assert.equal(canonicalHash(a), canonicalHash(b));
});

test("canonicalHash distinguishes different values", () => {
  assert.notEqual(canonicalHash({ a: 1 }), canonicalHash({ a: 2 }));
});

test("cloneJson produces an independent deep copy", () => {
  const original: JsonValue = { nested: { list: [1, 2] } };
  const copy = cloneJson(original);
  (copy["nested"] as { list: number[] }).list.push(3);
  assert.deepEqual(original, { nested: { list: [1, 2] } });
});

test("stableStringify rejects non-finite numbers", () => {
  assert.throws(() => stableStringify(Number.NaN as unknown as JsonValue), TypeError);
  assert.throws(() => stableStringify(Number.POSITIVE_INFINITY as unknown as JsonValue), TypeError);
});

test("stableStringify rejects undefined and circular structures", () => {
  assert.throws(() => stableStringify(undefined as unknown as JsonValue), TypeError);
  const cyclic: Record<string, unknown> = {};
  cyclic["self"] = cyclic;
  assert.throws(() => stableStringify(cyclic as JsonValue), TypeError);
});
