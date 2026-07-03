**English** | [简体中文](CONTRIBUTING.zh-CN.md)

# Contributing to Replay

Thanks for your interest in contributing. This guide covers the basics.

## Development setup

```bash
npm install
npm test        # node --test
npm run example # capture a recording and verify it
```

Requires Node ≥ 22.

## Before opening a PR

Run the full local gate — CI runs the same checks:

```bash
npm run typecheck      # tsc --noEmit under full strict flags, must be clean
npm run format:check   # prettier
npm run lint           # eslint
npm test               # node --test
npm run build          # emits dist/
```

- **Type safety:** the project is `strict` (with `exactOptionalPropertyTypes`,
  `verbatimModuleSyntax`, `noUncheckedIndexedAccess`). No `any` escapes unless
  unavoidable and commented.
- **Zero third-party dependencies:** the only runtime dependency is the
  first-party `octopus-evidence` primitive (canonical hashing); otherwise the
  harness uses Node built-ins only. Do not add a third-party dependency without a very
  strong reason.
- **Boundaries are the point.** Replay is a determinism harness, not a log reader
  and not the handler's dependency. It must never patch globals, intercept the
  network, sandbox user code, or take a dependency on Observe / Runtime /
  Blackboard — the boundary is the `Handler` signature and the JSON event shape.
  A PR that crosses those lines will be declined regardless of quality.
- **Determinism.** `replay` must stay pure: a transcript is a function of the
  recording and the handler alone — no wall-clock, no randomness, no live IO.
  Every nondeterministic input flows through the `ReplayContext`; canonical
  hashing (not `JSON.stringify` order) defines equality.
- **Tests:** new behavior needs tests, and they must be hermetic (no network,
  unique temp dirs, cleaned up). Drive recordings with `steppingClock` /
  `sequenceClock` / `seededRandom` — never wall-clock time or `Math.random` in
  assertions.

## Working with the harness

- A handler is `(event, ctx) => output` and must read all nondeterminism through
  `ctx.now()`, `ctx.random()`, and `ctx.respond(key, produce)`. A test handler
  that reaches for `Date.now()` or `Math.random()` is a bug in the test, not the
  harness.
- Outputs must be canonicalizable JSON — `record`/`replay` clone through
  `stableStringify`, so a non-finite number, `undefined`, or a cycle throws.
- The recording format is versioned (`RECORDING_VERSION`). Any change to the
  on-disk shape bumps the version and updates `assertRecording` and
  [`docs/DESIGN.md`](docs/DESIGN.md) together.

## Project layout

See [docs/DESIGN.md](docs/DESIGN.md) for the authoritative architecture, the
pipeline, and the boundaries. Code is written against that spec; update it first
when contracts change.

## Commit / PR

- Keep PRs focused. Describe what changed and why.
- Update `CHANGELOG.md` for user-facing changes.
- Update the relevant docs (`README.md`, `docs/`) when you change the public API
  or CLI surface. Docs are bilingual (English canonical + `*.zh-CN.md` sibling);
  update both when practical.

## Reporting bugs / security issues

File a normal issue for bugs. For security vulnerabilities, follow
[SECURITY.md](SECURITY.md) instead of opening a public issue.
