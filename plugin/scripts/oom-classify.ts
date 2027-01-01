#!/usr/bin/env node
// oom-classify.ts — split "deliberate OOM negative control" from "real OOM incident" in the KERNEL log.
// Task: gap-oom-fixture-unit-naming-and-classifier
//
// THE QUESTION IT MAKES ASKABLE:
//   Are the OOM kills in this window the ones the test suite CAUSED ON PURPOSE, or is one of them a
//   real runaway? Measured 2026-12-11 (`journalctl -k`, 7 days): ~2730 OOM kills, of which ~2700 were
//   three test-fixture limits (300 MB / 64 MB / 256 MB) and exactly one was real (a 8 GB python in
//   `claudecodeui-session-*`). In the kernel log the deliberate controls and the real incident had the
//   SAME SHAPE — an auto-named `run-uXXXX.scope` — so a reader had to reverse-engineer cgroup paths and
//   limits to tell them apart. That is 硬规则 3b on the log plane: 「expected control」 and 「real
//   incident」 shared one value.
//
// ── THE FIX THIS READS ────────────────────────────────────────────────────────────────────────
//   Every deliberate OOM fixture now names its transient scope with the prefix `quay-negctl-oom-`
//   (the kernel records it in `oom_memcg=`). This classifier reads that kernel-produced field:
//     `quay-negctl-oom-*`  ⇒ expected-control
//     any other cgroup     ⇒ incident
//     unreadable/incomplete ⇒ not-evaluated  (⛔ never shares a value with either of the two)
//
// ── 位置判定, NOT keyword presence (硬规则 2) ─────────────────────────────────────────────────
//   The verdict is read from the `oom_memcg=` FIELD of the `oom-kill:` line — the kernel's own
//   attribution — ⛔ not from any text that merely mentions a unit name (fixture stdout, comments,
//   test names). Likewise the limit comes from the `memory: usage … limit …` line that the kernel
//   prints as part of the SAME oom report.
//
// ── USAGE ────────────────────────────────────────────────────────────────────────────────────
//   node --experimental-strip-types plugin/scripts/oom-classify.ts --input <file|-> [--summary]
//   node --experimental-strip-types plugin/scripts/oom-classify.ts --since <ts> [--until <ts>]
//   node --experimental-strip-types plugin/scripts/oom-classify.ts --help
//
//     --input <file|->     Parse journal text (journalctl `short` or `short-iso` output). `-` = stdin
//                          (the default source when neither --input nor --since is given).
//     --since/--until <ts> Read straight from `journalctl -k` (kernel log). A journal this user cannot
//                          read reports NOT-EVALUATED (exit 3), ⛔ never "zero OOMs".
//     --cgroup-prefix <s>  Only events whose `oom_memcg` path CONTAINS <s> are in the window. Needed
//                          because the kernel log is host-wide: several projects/containers emit OOM
//                          kills into the same window. Events outside the prefix are counted as
//                          `outOfWindow` — reported, ⛔ never silently dropped.
//     --summary            Print ONE JSON object `{expectedControl, incident, notEvaluated,
//                          outOfWindow}` instead of the per-event JSONL stream.
//
//   Default output: one JSON object per line
//     {ts, scopePath, unitName, limitBytes, task, uid, verdict, reason}
//   `verdict ∈ {expected-control, incident, not-evaluated}`; `reason` is non-null IFF not-evaluated
//   and names the missing/unreadable piece (硬规则 3b).
//
// Exit: 0 = evaluated (even when nothing was found);
//       1 = at least one `incident` in the window (the call site must not treat this as a pass);
//       3 = NOT-EVALUATED — the journal text could not be read / the journal is invisible to this
//           user (⛔ never exit 0 with a silent zero).
//
// ⛔ This is a READING instrument, not a gate on its own: its exit 1 means "the window contains a
//    real OOM", which a caller may either fail on or record. Nothing here is wired into
//    runner-static-gate.ts; catalog cadence = 按需.

import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { isDirectEntry, parseArgs as baseParseArgs } from "./gate-script-base.ts";
// The ONE "first of N regexes wins, keep its capture group" two-probe helper (routine finding
// `duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact`): `lineTs` below was one of the
// two carriers of that body. ⛔ Do not re-inline the probe loop here.
import { firstCaptured } from "./line-probe-lib.ts";

/** The ONE definition of the deliberate-OOM scope prefix. Fixtures import it (⛔ they do not re-type
 *  the literal), and the verdict rule below is the only reader of it. */
export const NEGCTL_OOM_UNIT_PREFIX = "quay-negctl-oom-";

export type OomVerdict = "expected-control" | "incident" | "not-evaluated";

export interface OomEvent {
  /** The kernel log line's own timestamp prefix (raw, as printed). `null` when the line had none. */
  ts: string | null;
  /** The `oom_memcg=` value: the cgroup path the kernel says was over its limit. */
  scopePath: string | null;
  /** Last path segment of `scopePath` (the transient unit name, e.g. `quay-negctl-oom-x.scope`). */
  unitName: string | null;
  /** The `limit` from the report's `memory: usage … limit …` line, in BYTES. */
  limitBytes: number | null;
  /** The `task=` field (the killed process's comm). */
  task: string | null;
  /** The `uid=` field. */
  uid: number | null;
  verdict: OomVerdict;
  /** Non-null IFF `verdict === "not-evaluated"`; the named missing/unreadable piece. */
  reason: string | null;
}

export interface ClassificationResult {
  events: OomEvent[];
  /** Events whose `oom_memcg` path did not contain the `--cgroup-prefix` window (only when set). */
  outOfWindow: number;
}

export interface ClassifyOptions {
  /** Restrict the window to OOM events whose `oom_memcg` contains this substring. */
  cgroupPrefix?: string | null;
}

/** The report's own limit line: `memory: usage 65536kB, limit 65536kB, failcnt 112`.
 *  `limit max` (v1 spelling for "no ceiling") is captured as `max` so the caller can name it. */
const LIMIT_RE = /memory:\s+usage\s+\d+\s*kB,\s+limit\s+(\d+|max)(?:\s*kB)?/;

/** A new OOM report starts here; any limit line seen before it belongs to an EARLIER report. */
const REPORT_START_RE = /\binvoked oom-killer\b/;

/** The kernel's machine-readable kill line (memcg and global OOM reports both print one). */
const OOM_KILL_RE = /\boom-kill:/;

/** Grab one `key=value` pair out of a comma-separated kernel field list. The value may itself be a
 *  path containing `/` (never a comma). */
function field(line: string, key: string): string | null {
  const m = new RegExp(`(?:^|[,\\s])${key}=([^,\\s]*)`).exec(line);
  if (!m) return null;
  return m[1] === "" ? "" : m[1];
}

/** The raw timestamp prefix of a journal line (`short` = `Dec 11 12:21:17`, `short-iso` =
 *  `2026-12-11T12:21:17+0800`). `null` when the line carries none (e.g. a captured dmesg fragment). */
function lineTs(line: string): string | null {
  // Order is the rule: the ISO stamp is tried before the `short` / `short-iso`-without-T stamp, and
  // the regexes stay HERE because they are this classifier's knowledge, not the helper's (see
  // line-probe-lib.ts: the duplication was the control flow, never the patterns).
  return firstCaptured(line, [
    /^(\d{4}-\d{2}-\d{2}T[0-9:.+-]+)/,
    /^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})/,
  ]);
}

/** Last non-empty path segment of an `oom_memcg` value. */
function lastSegment(path: string | null): string | null {
  if (path === null) return null;
  const segs = path.split("/").filter(Boolean);
  return segs.length === 0 ? null : segs[segs.length - 1];
}

/**
 * Classify every OOM kill in a kernel-log text. PURE (no I/O) so tests drive it directly with real
 * captured kernel lines.
 *
 * Grouping rule: an OOM report is `… invoked oom-killer:` → `memory: usage …, limit …` → `oom-kill:…`.
 * The limit is latched on the report's own usage line and CLEARED at the next report start and at each
 * emitted kill line, so a stale limit can never be attached to a later report (that would manufacture
 * a plausible-looking `limitBytes` out of a different event — 硬规则 4b).
 */
export function classifyOomLog(text: string, opts: ClassifyOptions = {}): ClassificationResult {
  const prefix = opts.cgroupPrefix && opts.cgroupPrefix.length > 0 ? opts.cgroupPrefix : null;
  const events: OomEvent[] = [];
  let outOfWindow = 0;
  let pendingLimit: number | null = null;
  let pendingLimitReason: string | null = null;

  for (const line of text.split("\n")) {
    if (REPORT_START_RE.test(line)) {
      // A fresh report: anything latched before belongs to a previous one.
      pendingLimit = null;
      pendingLimitReason = null;
      continue;
    }
    const lm = LIMIT_RE.exec(line);
    if (lm) {
      if (lm[1] === "max") {
        pendingLimit = null;
        pendingLimitReason = "limit-unbounded (the report says `limit max`: no ceiling was set on the cgroup, so 「which limit was hit」 is not answerable from this line)";
      } else {
        pendingLimit = Number(lm[1]) * 1024; // kernel prints kB
        pendingLimitReason = null;
      }
      continue;
    }
    if (!OOM_KILL_RE.test(line)) continue;

    const ts = lineTs(line);
    const rawMemcg = field(line, "oom_memcg");
    const task = field(line, "task");
    const uidRaw = field(line, "uid");
    const uid = uidRaw !== null && /^\d+$/.test(uidRaw) ? Number(uidRaw) : null;
    const limitBytes = pendingLimit;
    const limitReason = pendingLimitReason;
    pendingLimit = null;
    pendingLimitReason = null;

    const scopePath = rawMemcg !== null && rawMemcg !== "" ? rawMemcg : null;
    const unitName = lastSegment(scopePath);

    // Window first: an event whose cgroup is outside the requested subtree is NOT this window's
    // business. It is counted (⛔ not dropped silently) and not classified against this window.
    if (prefix !== null && scopePath !== null && !scopePath.includes(prefix)) {
      outOfWindow += 1;
      continue;
    }

    const base = { ts, scopePath, unitName, limitBytes, task, uid };

    if (scopePath === null) {
      const why = rawMemcg === null
        ? "missing-oom_memcg (the kill line carries no oom_memcg field — e.g. a global CONSTRAINT_NONE OOM, so the kernel did not attribute it to a cgroup)"
        : "unparseable-oom_memcg (oom_memcg is present but empty)";
      events.push({ ...base, verdict: "not-evaluated", reason: why });
      continue;
    }
    if (limitBytes === null) {
      events.push({ ...base, verdict: "not-evaluated", reason: limitReason ?? "missing-limit (no `memory: usage …, limit …` line in this report — the ceiling that was hit is not in the text)" });
      continue;
    }
    if (unitName !== null && unitName.startsWith(NEGCTL_OOM_UNIT_PREFIX)) {
      events.push({ ...base, verdict: "expected-control", reason: null });
    } else {
      events.push({ ...base, verdict: "incident", reason: null });
    }
  }

  return { events, outOfWindow };
}

export interface OomSummary {
  expectedControl: number;
  incident: number;
  notEvaluated: number;
  outOfWindow: number;
}

export function summarize(result: ClassificationResult): OomSummary {
  let expectedControl = 0;
  let incident = 0;
  let notEvaluated = 0;
  for (const e of result.events) {
    if (e.verdict === "expected-control") expectedControl += 1;
    else if (e.verdict === "incident") incident += 1;
    else notEvaluated += 1;
  }
  return { expectedControl, incident, notEvaluated, outOfWindow: result.outOfWindow };
}

/** Read `journalctl -k` output. Returns `{ok:false, reason}` — a DISTINCT value — when the journal
 *  is not readable by this user or the command failed (⛔ never an empty text meaning "no OOMs"). */
export function readKernelJournal(opts: { since?: string | null; until?: string | null } = {}): { ok: true; text: string } | { ok: false; reason: string } {
  const args = ["-k", "--no-pager", "-o", "short-iso"];
  if (opts.since) args.push("--since", opts.since);
  if (opts.until) args.push("--until", opts.until);
  const r = spawnSync("journalctl", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const err = r.stderr ?? "";
  if (r.error) return { ok: false, reason: `journal-read-failed: ${r.error.message}` };
  if (r.status !== 0) return { ok: false, reason: `journalctl exited ${String(r.status)}: ${err.trim().slice(0, 400)}` };
  // journalctl's own permission notice: the user sees only their own messages, so an empty kernel
  // log from here means 「不能读」, NOT 「没有 OOM」 (硬规则 3b).
  if (/not seeing messages from other users/i.test(err)) {
    return { ok: false, reason: "journal-invisible-to-user: journalctl reports kernel messages are not visible to this user (needs adm/systemd-journal membership) — the window was not evaluated" };
  }
  const body = (r.stdout ?? "").replace(/^-- No entries --$/gm, "").trim();
  if (body === "" && err.trim() !== "") {
    return { ok: false, reason: `journal-empty-with-stderr: ${err.trim().slice(0, 400)}` };
  }
  return { ok: true, text: r.stdout ?? "" };
}

function usage(script: string): string {
  return [
    `usage: ${script} [--input <file|->] [--since <ts>] [--until <ts>] [--cgroup-prefix <substr>] [--summary]`,
    "",
    "  --input <file|->        parse journal text ('-' = stdin; the default when no --since is given)",
    "  --since <ts>            read the kernel log directly (journalctl -k --since <ts>)",
    "  --until <ts>            with --since: bound the window's end",
    "  --cgroup-prefix <s>     only count OOM events whose oom_memcg contains <s> (others ⇒ outOfWindow)",
    "  --summary               print one JSON summary instead of the per-event JSONL stream",
    "  --help                  this text",
    "",
    "verdicts: expected-control (oom_memcg last segment starts with `quay-negctl-oom-`) |",
    "          incident (any other attributed cgroup) | not-evaluated (missing/unreadable piece, named reason)",
    "exit: 0 evaluated | 1 incident found | 3 not-evaluated (journal unreadable)",
  ].join("\n");
}

function main(argv: string[]): number {
  // The spec must stay an INLINE object literal in the call: the family-wide
  // `gate-script-base-adoption` check reads the `unknown:` mode out of the literal argument
  // (a `const spec` indirection is unreadable to it ⇒ reported "unevaluatable").
  const parsed = baseParseArgs(argv, {
    flags: {
      input: { type: "string" },
      since: { type: "string" },
      until: { type: "string" },
      "cgroup-prefix": { type: "string" },
      summary: { type: "boolean" },
      help: { type: "boolean" },
    },
    usage: "[--input <file|->] [--since <ts>] [--until <ts>] [--cgroup-prefix <substr>] [--summary]",
    minArgs: 0,
    unknown: "reject",
    help: "return",
  });
  if (parsed.help) {
    process.stdout.write(usage("oom-classify.ts") + "\n");
    return 0;
  }
  const inputFlag = parsed.flags.input;
  const sinceFlag = parsed.flags.since;
  const untilFlag = parsed.flags.until;

  let text: string;
  if (typeof inputFlag === "string" && inputFlag !== "-") {
    try {
      text = fs.readFileSync(inputFlag, "utf8");
    } catch (e) {
      const reason = `input-unreadable: ${e instanceof Error ? e.message : String(e)}`;
      process.stdout.write(JSON.stringify({ evaluated: false, reason }) + "\n");
      return 3;
    }
  } else if (typeof sinceFlag === "string") {
    const r = readKernelJournal({
      since: sinceFlag,
      until: typeof untilFlag === "string" ? untilFlag : null,
    });
    if (!r.ok) {
      process.stdout.write(JSON.stringify({ evaluated: false, reason: r.reason }) + "\n");
      return 3;
    }
    text = r.text;
  } else {
    // stdin (explicit `--input -` or no source flag at all).
    text = fs.readFileSync(0, "utf8");
  }

  const prefix = typeof parsed.flags["cgroup-prefix"] === "string" ? parsed.flags["cgroup-prefix"] : null;
  const result = classifyOomLog(text, { cgroupPrefix: prefix });

  if (parsed.flags.summary) {
    process.stdout.write(JSON.stringify(summarize(result)) + "\n");
  } else {
    for (const e of result.events) process.stdout.write(JSON.stringify(e) + "\n");
  }
  const summary = summarize(result);
  return summary.incident > 0 ? 1 : 0;
}

if (isDirectEntry(import.meta, undefined, "oom-classify")) {
  // `process.exitCode`, not `process.exit()`: this script writes JSON to stdout, and a piped stdout is
  // flushed asynchronously — `process.exit()` truncates it (stdout-pipe-exit-guard axis B).
  process.exitCode = main(process.argv);
}
