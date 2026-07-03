**English** | [简体中文](DESIGN.zh-CN.md)

# Replay — Architecture & Contracts

Status: **v0.1** · Owner: Replay · Last updated: 2026-07-03

This is the authoritative design document. Code is written *against* this spec.
When the two disagree, this document is wrong until updated — fix it here first,
then change the code.

---

## 1. What Replay is

**Replay makes every incident byte-for-byte reproducible.** It is a *determinism
harness* for governed event streams: it freezes every source of nondeterminism —
the clock, randomness, and external IO — so a handler that reads them only
through a `ReplayContext` replays to a byte-identical transcript, on any machine,
forever.

```
Scenario (logs / fixtures) → record → Recording ── replay ──▶ Transcript
                                          └────── verify ─────▶ pass / divergence
```

You capture a golden **recording** from a real incident — the input events plus
every value the handler consumed from the clock, the RNG, and the network. Later
you re-run that recording through the (possibly changed) handler; if the
transcript hash differs, verify reports the first output that diverged, with the
expected and actual values.

### 1.1 A determinism harness, not a JSONL reader

The single most important framing: **the value is the freezing, not the reading.**
`fromJsonl` is a convenience adapter for the most common input shape, and it is
maybe forty lines. If Replay were "a thing that reads a log and runs a function
over each line", it would be a `for` loop, and it would prove nothing — the second
run could differ from the first the moment the handler read `Date.now()`.

What makes Replay useful is that it captures and re-materializes *all three*
channels of nondeterminism — time, randomness, and IO — and then defines equality
over the outputs canonically. That is what turns "I ran the log twice" into "this
recording is a golden fixture whose hash any future run must reproduce, or fail
with a pointer." The harness is the substance; the reader is a detail.

### 1.2 What it is *not* (enforced boundaries)

Replay does not, and must never:

- **Patch globals or intercept IO.** It does not monkeypatch `Date`, `Math`,
  `fetch`, or timers. Determinism is achieved by the handler reading through the
  `ReplayContext`, not by trapping the runtime behind its back.
- **Sandbox user code.** A handler runs with full privileges (see `SECURITY.md`).
- **Judge correctness.** Replay answers "is this output *reproducible*?", never
  "is this output *right*?". It is a regression oracle, not a spec checker.
- **Depend on the systems it validates.** Zero dependency on Observe, Runtime,
  Blackboard, or any package it validates (its only dependency is the shared
  `octopus-evidence` primitive). The boundary is the `Handler` signature and the
  JSON event shape (see §7).

### 1.3 Independence

Zero third-party dependencies — its only runtime dependency is the first-party
`octopus-evidence` primitive (the shared canonical hashing), itself zero-dependency. The package builds, tests, and runs end-to-end with nothing else present;
hashing uses Node's built-in `node:crypto`. The boundary is the `Handler` /
`ReplayContext` contract, not any runtime SDK.

---

## 2. The pipeline

Each stage is a one-way boundary; data flows forward only.

```
logs / fixtures
   │  fromJsonl | fromEvents | fromWebhookFixtures
   ▼
Scenario  { events[], clock?, random?, responses?, meta? }      ── bare or frozen
   │  record(scenario, handler, opts?)     ── run handler, tape nondeterminism
   ▼
Recording { meta, events[], clock[], random[], responses{}, transcript{ entries[], hash } }
   │  replay(recording, handler)           ── re-run under frozen tapes (pure)
   ▼
Transcript { entries[], hash }
   │  verifyDeterminism(recording, handler) → diffTranscripts(recorded, replayed)
   ▼
VerifyResult { ok, expectedHash, actualHash, divergence? }
```

1. **Scenario.** The reproducible input: an ordered `events[]` plus optionally
   the frozen `clock` / `random` / `responses` tapes. The source adapters produce
   a *bare* scenario (events only); `toScenario(recording)` produces a *frozen*
   one.
2. **Record.** `record` runs the handler over the events, handing each a
   `ReplayContext`. A bare scenario runs against live sources (`Date.now` /
   `Math.random`, or injected `RecordSources`) and every consumed value is taped;
   a frozen scenario is re-materialized from its own tapes. The result is a
   `Recording` — a scenario plus the `Transcript` it produced.
3. **Replay.** `replay` re-runs the handler under a `FrozenSession` built from the
   recording's tapes. It touches no live clock, RNG, or network — the transcript
   is a pure function of `(recording, handler)`.
4. **Verify.** `verifyDeterminism` replays and compares the replayed transcript
   to the recorded golden one via `diffTranscripts`, returning the hashes and the
   first `Divergence` (if any).

---

## 3. The `ReplayContext` contract — the core discipline

This is the load-bearing rule, and the reason the harness works at all.

A handler is `(event, ctx: ReplayContext) => output`. Every nondeterministic
input it needs **must** come through `ctx`:

- **`ctx.now(): number`** — the wall-clock reading, in ms. On record it reads the
  live/injected clock and tapes the value; on replay it returns the next taped
  timestamp.
- **`ctx.random(): number`** — a value in `[0, 1)`. Same shape: taped on record,
  returned from the tape on replay.
- **`ctx.respond(key, produce): Promise<T>`** — an external IO call. On record,
  `produce()` runs and its result is taped under `key`. On replay, **the taped
  result is returned and `produce` is never called** — so a network call, a slow
  query, or a side effect does not happen during replay.
- **`ctx.seq`** — the 0-based index of the current event, for diagnostics.

**The discipline, stated plainly:** a handler that reads `Date.now()`,
`Math.random()`, or a live network directly instead of going through `ctx`
escapes the harness. That value was never taped, so on replay the handler sees a
*different* value than it saw on record, and the transcript diverges — for a
reason that has nothing to do with the change you were testing. Route all
nondeterminism through `ctx` and replay is exact; route some around it and replay
is meaningless. This is not a style preference; it is the precondition for
byte-for-byte reproducibility.

### 3.1 Over-reading is a signal, not a crash

Nondeterminism is consumed *across the whole run*, not per event — the cursors are
shared. The `FrozenSession` hands out a fresh context per event but advances one
set of tape cursors. If a handler reads *more* than was recorded — calls `now()`
or `random()` more times, or `respond`s with an exhausted (or unknown) key — the
frozen context throws a `DeterminismError`. That is not a bug in Replay: it means
the handler's behavior changed in a way the recording cannot reproduce. Verify
catches the `DeterminismError` and reports it as a divergence (see §6), so a
single `verifyDeterminism` call classifies *every* kind of drift — a changed
output, a changed number of outputs, and a changed nondeterminism footprint —
uniformly.

---

## 4. Canonical hashing — the equality foundation

"Byte-for-byte reproducible" is only meaningful against a **canonical** form.
Object key order, whitespace, and number formatting must not affect whether two
transcripts are "the same". `src/hash.ts` provides that foundation:

- **`stableStringify(value)`** — deterministic JSON: object keys emitted in sorted
  order at *every* depth, so logically-equal values always produce identical text.
  It **rejects** what JSON cannot faithfully round-trip — non-finite numbers,
  `undefined`, functions, and cycles — with a `TypeError`. A "successful" hash
  therefore never hides silent data loss.
- **`canonicalHash(value)`** — the SHA-256 (hex) of that encoding. The transcript
  hash is `canonicalHash(entries)`.
- **`canonicalEqual(a, b)`** — deep equality via the same encoding, so a diff can
  never disagree with a hash mismatch. `diffTranscripts` compares entries with
  `canonicalEqual`; the hashes are computed the same way.
- **`cloneJson(value)`** — a deep clone that *also* asserts the value is
  canonicalizable. `record`/`replay` clone every handler output and every taped
  IO value through it, so a handler that returns non-JSON fails at capture, not
  silently later.

Because equality, hashing, and cloning all route through one encoder, "equal",
"same hash", and "safely stored" are the same predicate. There is no second
notion of equality anywhere in the system.

---

## 5. The recording format

A `Recording` serializes to pretty-printed JSON with `RECORDING_VERSION = "1"`,
fit to commit as a fixture. Shape:

```jsonc
{
  "meta": {
    "recordingVersion": "1",              // must equal RECORDING_VERSION or parse fails
    "id": "incident-4211",                // stable id (default: hash of the events)
    "createdAt": "2026-07-03T00:00:00.000Z",
    "note": "three charges captured from production"   // optional
  },
  "events":  [ { "seq": 0, "event": { "amount": 300 } }, … ],   // the input stream
  "clock":   [ 1751500800000, 1751500801000, … ],               // ctx.now()   values, call order
  "random":  [ 0.63…, 0.11…, … ],                               // ctx.random() values, call order
  "responses": { "account.balance": [ 700, 0, 950 ] },          // ctx.respond() results, per key, order
  "transcript": {
    "entries": [ { "seq": 0, "output": { "approved": true, … } }, … ],
    "hash": "a1b2c3…"                     // SHA-256 over the canonical `entries`
  }
}
```

- **`serializeRecording`** pretty-prints it (2-space indent).
- **`parseRecording`** parses and validates, throwing a `RecordingFormatError` on
  invalid JSON or any shape error.
- **`assertRecording`** validates an already-parsed value. It checks: `meta` has a
  string `recordingVersion` (equal to `"1"`) and `id`; `events` is an array of
  `{ seq: number, event }`; `clock` and `random` are arrays of *finite* numbers;
  `responses` is an object of arrays; `transcript` has an `entries` array of
  `{ seq: number, output }` and a string `hash`.

The tapes are *positional*: `clock[i]` is the i-th `now()` call across the whole
run, `responses[key][j]` is the j-th `respond(key, …)` call. This is why
over-reading is detectable — the cursor simply runs off the end of a known-length
array. Any change to this on-disk shape bumps `RECORDING_VERSION` and updates
`assertRecording` and this document together.

---

## 6. Verification & divergence

`verifyDeterminism(recording, handler)` is the harness's headline operation:

1. `replay` the recording through the handler. If it throws a `DeterminismError`
   (the handler over-read a tape), return `{ ok: false, expectedHash, actualHash:
   "", divergence: { seq: -1, kind: "output", detail: <message> } }` — the
   over-read is classified as a divergence rather than propagated.
2. Otherwise `diffTranscripts(recorded, replayed)` finds the first difference and
   the result is `{ ok, expectedHash, actualHash, divergence? }`.

A `Divergence` has a `kind`:

- **`output`** — the outputs at some `seq` differ (`expected` vs `actual`).
- **`missing`** — replay produced fewer outputs than recorded (an event stopped
  emitting).
- **`extra`** — replay produced more outputs than recorded.
- **`count`** — reserved for count-level mismatches surfaced by other callers.

`diffTranscripts` scans in order and returns the *first* point of divergence, so
verify always points at the earliest observable change. `diffRecordings(a, b)`
compares two recordings' transcripts directly (e.g. before/after a fix), and
`formatDivergence` renders a short, previewed line for CLI output.

---

## 7. How Replay validates the governed cores without depending on them

Replay exists to prove that Observe, Runtime, and Blackboard behave the same way
on the same incident across a change. Yet it takes **no dependency** on any of
them. How both hold at once:

- **The boundary is the `Handler` + JSON event shape.** You validate a governed
  core by writing a thin handler that *wraps* it — `(event, ctx) => runCore(event,
  ctx)` — where the core reads its clock/RNG/IO through the `ctx` Replay provides.
  Replay never imports the core; it only calls the handler you gave it and hashes
  the outputs. The core depends on nothing from Replay either; it just needs its
  nondeterminism to arrive through an injected seam that the wrapper connects to
  `ctx`.
- **That inversion is the whole design.** If Replay imported Observe to "replay
  observations", it would fork into a second, drifting copy of Observe's
  semantics, and its "safe" would eventually disagree with the real one. Instead,
  Replay stays a pure harness over an opaque function: it knows how to freeze
  time/RNG/IO and how to hash JSON, and nothing about what any particular handler
  computes. The single source of truth for a core's behavior stays in that core;
  Replay only proves the behavior didn't *change*.
- **This makes it testing/proof infrastructure, not a runtime component.**
  Recordings are fixtures; `verifyDeterminism` is an assertion. It runs in CI and
  in test files, off the production path entirely.

The direction of dependency matters: cores (or their tests) depend on Replay, not
the other way around. Replay is downstream of nothing and upstream of nothing at
runtime — it is a lens you point at a handler.

---

## 8. Sources, determinism helpers, and the CLI

### 8.1 Source adapters (`src/sources/`)

- **`fromJsonl(text, { select?, meta? })`** — NDJSON/JSONL, one event per
  non-empty line; `select(line, i)` unwraps the event (default: the whole line).
  A malformed line throws a `RecordingFormatError` naming the line number.
- **`fromEvents(events, meta?)`** — a bare scenario straight from an array.
- **`fromWebhookFixtures(fixtures, { wrap?, meta? })`** — orders deliveries
  deterministically (by `receivedAt` when both compared fixtures have it, else
  stable input order) and emits one event each; `wrap` keeps `{ id?, headers?,
  payload }` when the handler inspects delivery metadata. Reading the fixtures off
  disk is the caller's job — the adapter is pure data-in/data-out.

All three return *bare* scenarios: record them once to capture frozen tapes.

### 8.2 Determinism helpers

- **`seededRandom(seed)`** — a mulberry32 PRNG; the same seed yields the same
  sequence, independent of the platform RNG.
- **`steppingClock(start, step = 1000)`** — starts at `start`, advances `step` ms
  per call.
- **`sequenceClock(times)`** — returns each timestamp in turn, throwing when
  exhausted so an over-reading test fails loudly.

These drive `record` as `RecordSources`, so a recording can be captured without
touching the wall clock or platform RNG — essential for hermetic tests and
examples.

### 8.3 CLI (`src/cli.ts`)

```
octopus-replay record <scenario> --handler <mod> [-o out] [--seed N] [--clock-start MS] [--clock-step MS]
octopus-replay verify <recording> --handler <mod>
octopus-replay run    <recording> --handler <mod>
octopus-replay diff   <a> <b>
```

The handler module **default-exports** `(event, ctx) => output` (a `handler`
named export is also accepted). Scenario input is a `.jsonl`/`.ndjson` log, a
`.json` array of events, or a scenario object. `record` writes with a
newline-terminated pretty JSON; `--seed` / `--clock-start` / `--clock-step`
inject deterministic sources (and pin `createdAt` to the epoch when a clock is
fixed, so the output is reproducible). **Exit codes:** `0` ok · `1` divergence /
verify failed · `2` usage or IO error. A thrown error at top level is `fatal:` on
stderr with exit `2`.

---

## 9. Module layout (`src/`)

| Module              | Responsibility |
| ------------------- | -------------- |
| `types.ts`          | Core contracts: `Scenario`, `Recording`, `Transcript`, `ReplayContext`, `Handler`, `Divergence`, `VerifyResult`, `RECORDING_VERSION`. |
| `harness.ts`        | `record`, `replay`, `toScenario`, `RecordOptions`. |
| `verify.ts`         | `verifyDeterminism`, `diffTranscripts`, `diffRecordings`, `formatDivergence`. |
| `context.ts`        | `CaptureSession` (tapes live sources) and `FrozenSession` (replays tapes, throws on over-read). |
| `hash.ts`           | `stableStringify`, `canonicalHash`, `canonicalEqual`, `cloneJson`, and the `JsonValue` type. |
| `random.ts`         | `seededRandom` (mulberry32). |
| `clock.ts`          | `steppingClock`, `sequenceClock`. |
| `recording.ts`      | `serializeRecording`, `parseRecording`, `assertRecording`. |
| `sources/jsonl.ts`  | `fromJsonl`, `fromEvents`. |
| `sources/webhook.ts`| `fromWebhookFixtures`. |
| `errors.ts`         | `DeterminismError`, `RecordingFormatError`. |
| `cli.ts`            | Arg parsing, handler/scenario loading, command dispatch, exit codes. |

---

## 10. Deliberate limitations

- **Reproducibility, not correctness.** A passing verify proves the outputs did
  not *change*, not that they are *right*. Replay is a regression oracle; the spec
  of what a handler *should* do lives elsewhere.
- **Handler-side discipline is required.** Replay cannot force a handler to route
  nondeterminism through `ctx` — a handler that reads `Date.now()` directly will
  simply diverge. The harness surfaces the drift; it does not prevent the
  mistake. (This is a deliberate boundary: no global patching, §1.2.)
- **JSON-only I/O.** Events, outputs, and taped IO values must be canonicalizable
  JSON. Non-finite numbers, `undefined`, functions, and cycles are rejected at
  capture, by design (§4).
- **IO keys are the handler's contract.** `ctx.respond` is keyed by a string the
  handler chooses; a key that isn't stable across runs (e.g. embeds a live
  timestamp) will fail to line up on replay. Keys should be deterministic
  functions of the event.
- **Positional tapes assume a stable call order.** Determinism is defined by the
  *order* in which a handler consumes nondeterminism. A handler that reorders its
  `now()`/`random()`/`respond` calls between record and replay is, correctly,
  treated as a change.
