import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

const HANDLER = `export default async (event, ctx) => {
  const at = ctx.now();
  const r = ctx.random();
  const doubled = await ctx.respond("double", () => event.n * 2);
  return { at, coin: r < 0.5 ? "H" : "T", doubled };
};
`;

const CHANGED_HANDLER = `export default async (event, ctx) => {
  const at = ctx.now();
  const r = ctx.random();
  const doubled = await ctx.respond("double", () => event.n * 2);
  return { at, coin: r < 0.5 ? "H" : "T", doubled, changed: true };
};
`;

function runCli(args: string[]): { code: number; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
    encoding: "utf8",
  });
  return { code: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

function scaffold(): {
  dir: string;
  handler: string;
  changed: string;
  scenario: string;
  recording: string;
} {
  const dir = mkdtempSync(join(tmpdir(), "octoreplay-"));
  const paths = {
    dir,
    handler: join(dir, "handler.mjs"),
    changed: join(dir, "changed.mjs"),
    scenario: join(dir, "scenario.jsonl"),
    recording: join(dir, "recording.json"),
  };
  writeFileSync(paths.handler, HANDLER);
  writeFileSync(paths.changed, CHANGED_HANDLER);
  writeFileSync(paths.scenario, '{"n":1}\n{"n":2}\n{"n":3}\n');
  return paths;
}

test("record → verify is the happy path (exit 0)", () => {
  const p = scaffold();
  try {
    const rec = runCli([
      "record",
      p.scenario,
      "--handler",
      p.handler,
      "-o",
      p.recording,
      "--seed",
      "7",
      "--clock-start",
      "1000",
    ]);
    assert.equal(rec.code, 0, rec.stderr);

    const verify = runCli(["verify", p.recording, "--handler", p.handler]);
    assert.equal(verify.code, 0, verify.stderr);
    assert.match(verify.stdout, /deterministic/);
  } finally {
    rmSync(p.dir, { recursive: true, force: true });
  }
});

test("verify fails (exit 1) when the handler changed", () => {
  const p = scaffold();
  try {
    runCli([
      "record",
      p.scenario,
      "--handler",
      p.handler,
      "-o",
      p.recording,
      "--seed",
      "7",
      "--clock-start",
      "1000",
    ]);
    const verify = runCli(["verify", p.recording, "--handler", p.changed]);
    assert.equal(verify.code, 1);
    assert.match(verify.stderr, /divergence/);
  } finally {
    rmSync(p.dir, { recursive: true, force: true });
  }
});

test("run prints a transcript and diff of a recording with itself is identical", () => {
  const p = scaffold();
  try {
    runCli([
      "record",
      p.scenario,
      "--handler",
      p.handler,
      "-o",
      p.recording,
      "--seed",
      "7",
      "--clock-start",
      "1000",
    ]);
    const run = runCli(["run", p.recording, "--handler", p.handler]);
    assert.equal(run.code, 0, run.stderr);
    const transcript = JSON.parse(run.stdout) as { entries: unknown[] };
    assert.equal(transcript.entries.length, 3);

    const diff = runCli(["diff", p.recording, p.recording]);
    assert.equal(diff.code, 0);
    assert.match(diff.stdout, /identical/);
  } finally {
    rmSync(p.dir, { recursive: true, force: true });
  }
});

test("--help exits 0; unknown command exits 2", () => {
  const help = runCli(["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /octopus-replay/);

  const bad = runCli(["frobnicate"]);
  assert.equal(bad.code, 2);
});

test("--version prints the version and exits 0 even with no subcommand", () => {
  const v = runCli(["--version"]);
  assert.equal(v.code, 0);
  assert.match(v.stdout, /^\d+\.\d+\.\d+/);
});

test("an empty numeric flag value is a usage error, not a silent 0", () => {
  const p = scaffold();
  try {
    const res = runCli([
      "record",
      p.scenario,
      "--handler",
      p.handler,
      "--clock-start=",
      "-o",
      p.recording,
    ]);
    assert.equal(res.code, 2);
    assert.match(res.stderr, /--clock-start requires a number/);
  } finally {
    rmSync(p.dir, { recursive: true, force: true });
  }
});
