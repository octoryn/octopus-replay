**English** | [简体中文](CHANGELOG.zh-CN.md)

# Changelog

All notable changes to Replay are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/), and the project aims to follow
semantic versioning once it reaches 1.0.

## [0.2.0] — 2026-07-03

### Changed

- Canonical hashing (`stableStringify` / `canonicalHash` / `canonicalEqual` /
  `cloneJson`) now comes from the shared **`octopus-evidence`** primitive instead
  of a private copy, so the whole Octopus stack canonicalizes and hashes
  identically. Replay's public API is unchanged (these are still exported from
  `octopus-replay`). Replay now has **zero third-party dependencies** — its only
  runtime dependency is the first-party `octopus-evidence` (itself zero-dep).

### Fixed

- Sparse-array holes now canonicalize as `null` (matching `JSON.stringify`)
  instead of producing malformed JSON — inherited from the `octopus-evidence`
  fix. Affects only degenerate sparse-array inputs; all normal transcript hashes
  are unchanged.

## [0.1.0] — 2026-07-03

First public release.

### Added
- **Record / replay / verify harness** — `record(scenario, handler, opts?)`
  runs a handler and captures a golden `Recording`; `replay(recording, handler)`
  re-runs it under frozen nondeterminism (pure — no live clock, RNG, or network)
  and returns a `Transcript`; `verifyDeterminism(recording, handler)` replays a
  (possibly changed) handler and returns
  `{ ok, expectedHash, actualHash, divergence? }`, pointing at the first output
  that differs. `toScenario`, `diffTranscripts`, `diffRecordings`, and
  `formatDivergence` round out the surface.
- **Canonical hashing** — `stableStringify` (object keys sorted at every depth),
  `canonicalHash` (SHA-256), `canonicalEqual`, and `cloneJson`. Non-finite
  numbers, `undefined`, functions, and cycles are rejected, so a "successful"
  hash never hides silent data loss. This is the byte-for-byte equality
  foundation.
- **Deterministic sources** — `steppingClock` and `sequenceClock` for
  `ctx.now()`, and a seeded mulberry32 PRNG `seededRandom` for `ctx.random()`,
  so a recording can be captured without ever touching the wall clock or platform
  RNG.
- **`ReplayContext` with a recorded IO tape** — handlers read all nondeterminism
  through `ctx.now()`, `ctx.random()`, and `ctx.respond(key, produce)`. On record
  `produce` runs and its result is taped; on replay the tape is returned and
  `produce` is never called. Over-reading a tape throws a `DeterminismError`,
  surfaced by verify as a divergence.
- **Recording format v1** (`RECORDING_VERSION = "1"`) — `serializeRecording`,
  `parseRecording`, and `assertRecording` write, read, and validate the on-disk
  shape (`meta`, `events`, `clock`, `random`, `responses`, and a `transcript`
  with `entries` + `hash`). A malformed file throws a `RecordingFormatError`.
- **Source adapters** — `fromJsonl` (NDJSON/JSONL logs, with an optional
  `select`), `fromEvents` (a plain event array), and `fromWebhookFixtures`
  (captured webhook deliveries, ordered deterministically by `receivedAt`).
- **CLI** (`octopus-replay`) — `record`, `verify`, `run`, and `diff` commands;
  `--handler` (default-exported handler module), `-o/--out`, `--seed`,
  `--clock-start`, `--clock-step`. Exit codes: `0` ok, `1` divergence / verify
  failed, `2` usage or IO error.
- **Zero runtime dependencies**, Node ≥ 22, Apache-2.0. Ships bilingual docs
  (English canonical + `*.zh-CN.md` siblings), README badges, a design doc, and
  `SECURITY.md` / `CONTRIBUTING.md` / `CODE_OF_CONDUCT.md`.
