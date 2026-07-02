**English** | [简体中文](SECURITY.zh-CN.md)

# Security Policy

## Reporting a vulnerability

Please **do not open a public issue** for security vulnerabilities.

Report privately via GitHub Security Advisories ("Report a vulnerability" on the
repository's Security tab) or email **security@octopusos.ai**. Include a
description, reproduction steps, and impact. We aim to acknowledge within a few
business days.

## Scope notes

Replay is a **determinism harness**: it runs a handler over recorded event
streams and proves the outputs are byte-for-byte reproducible. A few areas are
security-relevant by design:

- **The CLI loads and executes handler modules.** `--handler <mod>` dynamically
  imports a module and runs its default export; a handler executes with the
  process's full privileges. Point the CLI only at handler code you trust, just
  as with any code you `import`. The library API (`record` / `replay` /
  `verifyDeterminism`) runs whatever function you hand it — the trust boundary is
  yours to draw.
- **Recordings are untrusted input to the parser, not to execution.**
  `parseRecording` / `assertRecording` validate an on-disk recording's shape and
  throw a `RecordingFormatError` on anything malformed — they never `eval` or
  execute a recording. Report any recording JSON that makes the parser crash,
  hang, or pollute a prototype rather than returning a clean error.
- **Replay does not perform your IO — it returns a tape.** During `replay`,
  `ctx.respond`'s `produce` is never called; the recorded value is returned. So a
  network call, filesystem write, or side effect in a handler does **not** run on
  replay. Conversely, during `record`, `produce` *does* run against live sources —
  record only in an environment where performing that IO is acceptable.
- **Recordings may contain sensitive data.** A recording tapes real event
  payloads and real IO responses (e.g. an `account.balance`), so a committed
  recording is a plaintext surface that may hold PII/PHI or secrets. Treat
  recording fixtures like any other sensitive test data: scrub, access-control,
  and retain them per your compliance needs.
- **No network egress, no global patching.** Replay performs no outbound I/O of
  its own, patches no globals, and has zero runtime dependencies. It hashes with
  Node's built-in `node:crypto`. Getting events and recordings in, and protecting
  them at rest, is the operator's responsibility.

## Supported versions

This project is pre-1.0; only the latest version receives fixes.
