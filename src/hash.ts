/**
 * Canonical serialization and hashing.
 *
 * "Byte-for-byte reproducible" is only meaningful against a canonical form:
 * object key order, whitespace, and number formatting must not affect the hash.
 * {@link stableStringify} produces a deterministic JSON encoding (keys sorted at
 * every level) and {@link canonicalHash} takes its SHA-256. Two transcripts hash
 * equal iff they are semantically identical JSON.
 */
import { createHash } from "node:crypto";

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/**
 * Deterministic JSON: object keys are emitted in sorted order at every depth so
 * that logically-equal values always produce identical text. Rejects values
 * that JSON cannot faithfully round-trip (undefined, functions, non-finite
 * numbers, cycles) so a "successful" hash never hides silent data loss.
 */
export function stableStringify(value: JsonValue): string {
  return encode(value, new Set());
}

function encode(value: JsonValue, seen: Set<object>): string {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "number") {
    if (!Number.isFinite(value))
      throw new TypeError(`cannot canonicalize non-finite number: ${String(value)}`);
    return JSON.stringify(value);
  }
  if (t === "boolean" || t === "string") return JSON.stringify(value);
  if (t !== "object") throw new TypeError(`cannot canonicalize value of type ${t}`);

  const obj = value as object;
  if (seen.has(obj)) throw new TypeError("cannot canonicalize a circular structure");
  seen.add(obj);
  try {
    if (Array.isArray(value)) {
      return `[${value.map((v) => encode(v, seen)).join(",")}]`;
    }
    const record = value as { [key: string]: JsonValue };
    const keys = Object.keys(record).sort();
    const parts = keys.map((k) => `${JSON.stringify(k)}:${encode(record[k]!, seen)}`);
    return `{${parts.join(",")}}`;
  } finally {
    seen.delete(obj);
  }
}

/** SHA-256 (hex) of the canonical encoding of `value`. */
export function canonicalHash(value: JsonValue): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

/**
 * Deep structural equality via canonical encoding — the same notion of "equal"
 * the hash uses, so a diff can never disagree with a hash mismatch.
 */
export function canonicalEqual(a: JsonValue, b: JsonValue): boolean {
  return stableStringify(a) === stableStringify(b);
}

/** A deep clone that also asserts the value is canonicalizable JSON. */
export function cloneJson<T extends JsonValue>(value: T): T {
  return JSON.parse(stableStringify(value)) as T;
}
