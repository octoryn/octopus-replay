/**
 * Canonical serialization and hashing.
 *
 * "Byte-for-byte reproducible" is only meaningful against a canonical form:
 * object key order, whitespace, and number formatting must not affect the hash.
 * These live in `octopus-evidence` — the shared Evidence primitive the whole
 * stack agrees on — so Observe, Replay, and everyone else canonicalize and hash
 * identically. Re-exported here so Replay's internal imports stay stable.
 */
export { stableStringify, canonicalHash, canonicalEqual, cloneJson } from "octopus-evidence";
export type { JsonValue } from "octopus-evidence";
