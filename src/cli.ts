#!/usr/bin/env node
/**
 * octopus-replay CLI.
 *
 *   octopus-replay record <scenario> --handler <mod> [-o out.json]
 *   octopus-replay verify <recording.json> --handler <mod>
 *   octopus-replay run    <recording.json> --handler <mod>
 *   octopus-replay diff   <a.json> <b.json>
 *
 * A handler module default-exports `(event, ctx) => output`. Exit codes:
 * 0 ok, 1 divergence / verify failed, 2 usage or IO error.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { record, replay } from "./harness.js";
import { diffRecordings, formatDivergence, verifyDeterminism } from "./verify.js";
import { parseRecording, serializeRecording } from "./recording.js";
import { fromJsonl } from "./sources/jsonl.js";
import { seededRandom } from "./random.js";
import { steppingClock } from "./clock.js";
import type { Handler, RecordSources, Scenario } from "./types.js";

const USAGE = `octopus-replay — make every incident byte-for-byte reproducible

Usage:
  octopus-replay record <scenario> --handler <mod> [-o <out>]  Capture a golden recording
  octopus-replay verify <recording> --handler <mod>            Replay and check it still matches
  octopus-replay run    <recording> --handler <mod>            Replay and print the transcript
  octopus-replay diff   <a> <b>                                Compare two recordings' transcripts

Scenario input: a .jsonl event log, or a .json array of events / scenario object.

Options:
  --handler <mod>    Module default-exporting (event, ctx) => output
  -o, --out <file>   Write output to a file instead of stdout (record)
  --seed <n>         Seed ctx.random() deterministically while recording
  --clock-start <ms> Start ctx.now() at <ms> and step each call (record)
  --clock-step <ms>  Clock step in ms (default 1000; with --clock-start)
  --version          Print version and exit
  --help             Show this help`;

interface Args {
  command?: string | undefined;
  positional: string[];
  handler?: string | undefined;
  out?: string | undefined;
  seed?: number | undefined;
  clockStart?: number | undefined;
  clockStep?: number | undefined;
  help: boolean;
  version: boolean;
  error?: string | undefined;
}

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { positional: [], help: false, version: false };
  const tokens = [...argv];
  while (tokens.length > 0) {
    const raw = tokens.shift()!;
    let flag = raw;
    let inline: string | undefined;
    const eq = raw.indexOf("=");
    if (raw.startsWith("--") && eq !== -1) {
      flag = raw.slice(0, eq);
      inline = raw.slice(eq + 1);
    }
    const value = (): string | undefined => inline ?? tokens.shift();
    const num = (name: string): number | undefined => {
      const v = value();
      // Treat an absent or empty/whitespace value (e.g. `--seed=`) as missing —
      // `Number("")` is 0, which would otherwise silently accept a bogus value.
      if (v === undefined || v.trim() === "") {
        args.error = `${name} requires a number`;
        return undefined;
      }
      const n = Number(v);
      if (!Number.isFinite(n)) {
        args.error = `${name} requires a number`;
        return undefined;
      }
      return n;
    };
    switch (flag) {
      case "--help":
      case "-h":
        args.help = true;
        break;
      case "--version":
      case "-v":
        args.version = true;
        break;
      case "--handler":
        args.handler = value();
        break;
      case "-o":
      case "--out":
        args.out = value();
        break;
      case "--seed":
        args.seed = num("--seed");
        break;
      case "--clock-start":
        args.clockStart = num("--clock-start");
        break;
      case "--clock-step":
        args.clockStep = num("--clock-step");
        break;
      default:
        if (flag.startsWith("-")) args.error = `unknown option "${flag}"`;
        else if (args.command === undefined) args.command = raw;
        else args.positional.push(raw);
    }
  }
  return args;
}

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version?: string;
    };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

async function loadHandler(spec: string): Promise<Handler> {
  const target =
    spec.startsWith(".") || isAbsolute(spec) ? pathToFileURL(resolve(spec)).href : spec;
  const mod = (await import(target)) as Record<string, unknown>;
  const candidate = mod["default"] ?? mod["handler"];
  if (typeof candidate !== "function") {
    throw new Error(`handler "${spec}" must default-export a function (event, ctx) => output`);
  }
  return candidate as Handler;
}

function loadScenario(file: string): Scenario {
  const text = readFileSync(file, "utf8");
  if (file.endsWith(".jsonl") || file.endsWith(".ndjson")) return fromJsonl(text);
  const parsed: unknown = JSON.parse(text);
  if (Array.isArray(parsed)) {
    return {
      events: parsed.map((event, seq) => ({
        seq,
        event: event as Scenario["events"][number]["event"],
      })),
    };
  }
  if (parsed !== null && typeof parsed === "object" && Array.isArray((parsed as Scenario).events)) {
    return parsed as Scenario;
  }
  throw new Error(
    `scenario "${file}" must be a .jsonl log, a JSON array of events, or a scenario object`,
  );
}

function recordSources(args: Args): RecordSources {
  const sources: { clock?: () => number; random?: () => number } = {};
  if (args.seed !== undefined) sources.random = seededRandom(args.seed);
  if (args.clockStart !== undefined)
    sources.clock = steppingClock(args.clockStart, args.clockStep ?? 1000);
  return sources;
}

async function cmdRecord(args: Args): Promise<number> {
  const scenarioFile = args.positional[0];
  if (scenarioFile === undefined) return usageError("record requires a <scenario> file");
  if (args.handler === undefined) return usageError("record requires --handler");
  const scenario = loadScenario(scenarioFile);
  const handler = await loadHandler(args.handler);
  const recording = await record(scenario, handler, {
    sources: recordSources(args),
    ...(args.clockStart !== undefined ? { createdAt: new Date(0).toISOString() } : {}),
  });
  const out = serializeRecording(recording);
  if (args.out !== undefined) {
    writeFileSync(args.out, `${out}\n`);
    process.stdout.write(`wrote ${recording.transcript.entries.length} outputs to ${args.out}\n`);
  } else {
    process.stdout.write(`${out}\n`);
  }
  return 0;
}

async function cmdVerify(args: Args): Promise<number> {
  const file = args.positional[0];
  if (file === undefined) return usageError("verify requires a <recording> file");
  if (args.handler === undefined) return usageError("verify requires --handler");
  const recording = parseRecording(readFileSync(file, "utf8"));
  const handler = await loadHandler(args.handler);
  const result = await verifyDeterminism(recording, handler);
  if (result.ok) {
    process.stdout.write(
      `✔ deterministic — ${recording.transcript.entries.length} outputs match (${result.actualHash.slice(0, 12)})\n`,
    );
    return 0;
  }
  process.stderr.write(`✖ divergence — recording ${recording.meta.id}\n`);
  if (result.divergence) process.stderr.write(`${formatDivergence(result.divergence)}\n`);
  return 1;
}

async function cmdRun(args: Args): Promise<number> {
  const file = args.positional[0];
  if (file === undefined) return usageError("run requires a <recording> file");
  if (args.handler === undefined) return usageError("run requires --handler");
  const recording = parseRecording(readFileSync(file, "utf8"));
  const handler = await loadHandler(args.handler);
  const transcript = await replay(recording, handler);
  process.stdout.write(`${JSON.stringify(transcript, null, 2)}\n`);
  return 0;
}

function cmdDiff(args: Args): number {
  const [a, b] = args.positional;
  if (a === undefined || b === undefined) return usageError("diff requires two <recording> files");
  const ra = parseRecording(readFileSync(a, "utf8"));
  const rb = parseRecording(readFileSync(b, "utf8"));
  const divergence = diffRecordings(ra, rb);
  if (divergence === undefined) {
    process.stdout.write(`✔ identical transcripts (${ra.transcript.hash.slice(0, 12)})\n`);
    return 0;
  }
  process.stdout.write(`${formatDivergence(divergence)}\n`);
  return 1;
}

function usageError(message: string): number {
  process.stderr.write(`error: ${message}\n\n${USAGE}\n`);
  return 2;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  // `--version` and `--help` are honored even with no subcommand.
  if (args.version) {
    process.stdout.write(`${readVersion()}\n`);
    return 0;
  }
  if (args.help || args.command === undefined) {
    process.stdout.write(`${USAGE}\n`);
    return args.command === undefined && !args.help ? 2 : 0;
  }
  if (args.error !== undefined) return usageError(args.error);

  switch (args.command) {
    case "record":
      return cmdRecord(args);
    case "verify":
      return cmdVerify(args);
    case "run":
      return cmdRun(args);
    case "diff":
      return cmdDiff(args);
    default:
      return usageError(`unknown command "${args.command}"`);
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`fatal: ${(err as Error).message}\n`);
    process.exit(2);
  },
);
