// oom-classify.test.mjs — the three-valued OOM verdict, with a positive arm AND a negative control
// for each value (task gap-oom-fixture-unit-naming-and-classifier, AC1).
//
// The defect this pins: in `journalctl -k` a deliberate OOM negative control and a real runaway had
// the SAME shape — an auto-named `run-uXXXX.scope`. The classifier reads the kernel's own `oom_memcg=`
// field: `quay-negctl-oom-*` ⇒ expected-control, any other cgroup ⇒ incident, and anything it cannot
// read ⇒ not-evaluated with a NAMED reason (硬规则 3b: 「读不懂」 must not share a value with either
// 「合格」 or 「不合格」).
//
// The negative controls here are as load-bearing as the positive arms: a fixture line that merely
// MENTIONS the prefix outside `oom_memcg` must stay `incident` (硬规则 2 — position, not keyword), and
// a real `quay-negctl-oom-*` unit with NO readable limit must be `not-evaluated`, ⛔ not
// `expected-control` (a named unit alone does not prove which ceiling was hit).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  NEGCTL_OOM_UNIT_PREFIX,
  classifyOomLog,
  summarize,
} from "../scripts/oom-classify.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const SCRIPT = path.join(REPO_ROOT, "plugin/scripts/oom-classify.ts");

// ── The kernel's REAL line shapes (captured 2026-12-11 from `journalctl -k` on this host) ───────────
// Kept verbatim (paths trimmed only where the middle is elided with `…`, which the classifier never
// parses as a field boundary — the fields it reads are all at the line's tail or clearly delimited).
const HOST = "VM-16-5-ubuntu";
const LINE = {
  invoked: (ts, comm) => `${ts} ${HOST} kernel: ${comm} invoked oom-killer: gfp_mask=0xcc0(GFP_KERNEL), order=0, oom_score_adj=200`,
  limit: (ts, kb) => `${ts} ${HOST} kernel: memory: usage ${kb}kB, limit ${kb}kB, failcnt 112`,
  limitMax: (ts) => `${ts} ${HOST} kernel: memory: usage 1024kB, limit max, failcnt 3`,
  kill: (ts, memcg, task, uid = 1004, pid = 3485733) => {
    const taskMemcg = memcg === null ? "" : `,task_memcg=${memcg}`;
    const memcgField = memcg === null ? "" : `oom_memcg=${memcg},`;
    return `${ts} ${HOST} kernel: oom-kill:constraint=CONSTRAINT_MEMCG,nodemask=(null),cpuset=user.slice,mems_allowed=0,${memcgField}${taskMemcg},task=${task},pid=${pid},uid=${uid}`;
  },
  killed: (ts, pid = 3485733, comm = "python3") =>
    `${ts} ${HOST} kernel: Memory cgroup out of memory: Killed process ${pid} (${comm}) total-vm:1671784kB, anon-rss:247808kB, file-rss:40004kB, shmem-rss:0kB, UID:1004 pgtables:1080kB oom_score_adj:200`,
};
const TS = "Dec 11 12:18:47";
const AUTO_SCOPE = "/user.slice/user-1004.slice/user@1004.service/app.slice/run-u68148.scope";
const NAMED_SCOPE = `/user.slice/user-1004.slice/user@1004.service/app.slice/${NEGCTL_OOM_UNIT_PREFIX}cgroup-1796962524295.scope`;

/** One complete, realistic OOM report. */
function report({ ts = TS, comm = "python3", memcg, limitKb = 65536, limitLine = true } = {}) {
  const lines = [LINE.invoked(ts, comm)];
  if (limitLine) lines.push(LINE.limit(ts, limitKb));
  lines.push(LINE.kill(ts, memcg, comm));
  lines.push(LINE.killed(ts, 3485733, comm));
  return lines.join("\n") + "\n";
}

function runCli(args, input) {
  const r = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", SCRIPT, ...args], {
    input: input ?? "",
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}

// ── the ONE prefix definition ──────────────────────────────────────────────────────────────────────

test("the deliberate-OOM prefix is the single exported constant (fixtures import it)", () => {
  assert.equal(NEGCTL_OOM_UNIT_PREFIX, "quay-negctl-oom-");
});

// ── verdict 1: incident ────────────────────────────────────────────────────────────────────────────

test("incident — an AUTO-NAMED cgroup OOM (the pre-fix fixture shape) is an incident", () => {
  const { events } = classifyOomLog(report({ memcg: AUTO_SCOPE }));
  assert.equal(events.length, 1);
  assert.equal(events[0].verdict, "incident");
  assert.notEqual(events[0].verdict, "expected-control", "an auto-named scope must NEVER be read as a deliberate control");
  assert.equal(events[0].unitName, "run-u68148.scope");
  assert.equal(events[0].limitBytes, 65536 * 1024, "the limit is read from the report's own `memory: usage …, limit …` line, in bytes");
  assert.equal(events[0].task, "python3");
  assert.equal(events[0].uid, 1004);
  assert.equal(events[0].reason, null);
});

// ── verdict 2: expected-control ───────────────────────────────────────────────────────────────────

test("expected-control — a `quay-negctl-oom-*` scope is the deliberate control", () => {
  const { events } = classifyOomLog(report({ memcg: NAMED_SCOPE }));
  assert.equal(events.length, 1);
  assert.equal(events[0].verdict, "expected-control");
  assert.notEqual(events[0].verdict, "incident", "a named control must NEVER be counted as a real incident");
  assert.equal(events[0].unitName, `${NEGCTL_OOM_UNIT_PREFIX}cgroup-1796962524295.scope`);
  assert.equal(events[0].limitBytes, 65536 * 1024);
});

test("position, not keyword — the prefix mentioned OUTSIDE `oom_memcg` does not make a control", () => {
  // The task/comm happens to be named after the prefix (a fixture could print this); the kernel's
  // `oom_memcg=` field still points at an auto-named scope. Verdict must follow the FIELD (硬规则 2).
  const line = LINE.kill(TS, AUTO_SCOPE, `${NEGCTL_OOM_UNIT_PREFIX}mentioned-in-task`, 1004);
  assert.match(line, new RegExp(`task=${NEGCTL_OOM_UNIT_PREFIX}mentioned-in-task`), "the known-true control: the prefix IS present in the line");
  const { events } = classifyOomLog([LINE.invoked(TS, "python3"), LINE.limit(TS, 65536), line].join("\n"));
  assert.equal(events.length, 1);
  assert.equal(events[0].verdict, "incident");
  assert.equal(events[0].task, `${NEGCTL_OOM_UNIT_PREFIX}mentioned-in-task`);
});

// ── verdict 3: not-evaluated (⛔ neither of the other two) ─────────────────────────────────────────

test("not-evaluated — a kill line with NO oom_memcg (global CONSTRAINT_NONE OOM) is not an incident", () => {
  const { events } = classifyOomLog(report({ memcg: null }));
  assert.equal(events.length, 1);
  assert.equal(events[0].verdict, "not-evaluated");
  assert.notEqual(events[0].verdict, "incident", "「读不懂」 must not be reported as a real incident");
  assert.notEqual(events[0].verdict, "expected-control");
  assert.match(String(events[0].reason), /missing-oom_memcg/);
});

test("not-evaluated — a NAMED unit WITHOUT a readable limit is not-evaluated, ⛔ NOT expected-control", () => {
  const { events } = classifyOomLog(report({ memcg: NAMED_SCOPE, limitLine: false }));
  assert.equal(events.length, 1);
  assert.equal(events[0].verdict, "not-evaluated", "a named unit alone does not prove WHICH ceiling was hit");
  assert.notEqual(events[0].verdict, "expected-control");
  assert.match(String(events[0].reason), /missing-limit/);
});

test("not-evaluated — `limit max` is unbounded: a distinct named reason, ⛔ not a fabricated byte count", () => {
  const text = [LINE.invoked(TS, "python3"), LINE.limitMax(TS), LINE.kill(TS, AUTO_SCOPE, "python3")].join("\n");
  const { events } = classifyOomLog(text);
  assert.equal(events.length, 1);
  assert.equal(events[0].verdict, "not-evaluated");
  assert.equal(events[0].limitBytes, null, "「no ceiling」 is a missing value, never 0 and never a guess");
  assert.match(String(events[0].reason), /limit-unbounded/);
});

test("a limit from an EARLIER report is never attached to a later report (⛔ no manufactured reading)", () => {
  const text = [
    report({ ts: "Dec 11 12:00:00", memcg: AUTO_SCOPE, limitKb: 65536 }),
    // second report in the same text: new `invoked oom-killer` but NO usage/limit line of its own
    LINE.invoked("Dec 11 12:05:00", "python3"),
    LINE.kill("Dec 11 12:05:00", NAMED_SCOPE, "python3", 1004, 999),
  ].join("\n");
  const { events } = classifyOomLog(text);
  assert.equal(events.length, 2);
  assert.equal(events[0].verdict, "incident");
  assert.equal(events[1].verdict, "not-evaluated", "the 12:00 limit must NOT be inherited by the 12:05 report");
  assert.equal(events[1].limitBytes, null);
  assert.match(String(events[1].reason), /missing-limit/);
});

// ── the window filter (host-wide kernel log) ──────────────────────────────────────────────────────

test("--cgroup-prefix bounds the window; events outside it are COUNTED, ⛔ not silently dropped", () => {
  const text = [
    report({ ts: "Dec 11 12:00:00", memcg: AUTO_SCOPE }), // foreign: another project's runaway
    report({ ts: "Dec 11 12:00:10", memcg: NAMED_SCOPE }), // ours: the deliberate control
  ].join("\n");
  const scoped = classifyOomLog(text, { cgroupPrefix: "quay-negctl-oom-" });
  assert.equal(scoped.events.length, 1);
  assert.equal(scoped.events[0].verdict, "expected-control");
  assert.equal(scoped.outOfWindow, 1, "the foreign incident is reported as out-of-window, not hidden");
  // Control: with NO prefix the same text really does contain the foreign incident (the predicate is
  // not vacuous — 硬规则 2's zero/pairing discipline).
  const unscoped = classifyOomLog(text);
  assert.equal(unscoped.events.length, 2);
  assert.equal(summarize(unscoped).incident, 1);
});

// ── the CLI contract: JSONL / --summary / exit codes ─────────────────────────────────────────────

test("CLI — one incident ⇒ exit 1, and the summary keeps the three values apart", () => {
  const r = runCli(["--summary"], report({ memcg: AUTO_SCOPE }));
  assert.equal(r.code, 1, `an incident in the window must exit 1 (stderr=${r.err})`);
  const s = JSON.parse(r.out.trim());
  assert.deepEqual(s, { expectedControl: 0, incident: 1, notEvaluated: 0, outOfWindow: 0 });
});

test("CLI — expected controls only ⇒ exit 0 (a deliberate OOM is not a failure of this instrument)", () => {
  const text = [report({ memcg: NAMED_SCOPE }), report({ ts: "Dec 11 12:19:00", memcg: `${NAMED_SCOPE}-2` })].join("\n");
  const r = runCli(["--summary"], text);
  assert.equal(r.code, 0, `only expected controls ⇒ exit 0 (stderr=${r.err})`);
  const s = JSON.parse(r.out.trim());
  assert.equal(s.expectedControl, 2);
  assert.equal(s.incident, 0);
  assert.equal(s.notEvaluated, 0);
});

test("CLI — default output is one JSON object per event carrying every documented key", () => {
  const r = runCli([], report({ memcg: NAMED_SCOPE }));
  assert.equal(r.code, 0);
  const lines = r.out.trim().split("\n").filter(Boolean);
  assert.equal(lines.length, 1);
  const rec = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(rec).sort(), ["limitBytes", "reason", "scopePath", "task", "ts", "uid", "unitName", "verdict"]);
  assert.equal(rec.verdict, "expected-control");
  assert.equal(rec.ts, TS);
  assert.equal(rec.scopePath, NAMED_SCOPE);
});

test("CLI — an unreadable input is exit 3 with an explicit evaluated:false (⛔ never a zero-event exit 0)", () => {
  const r = runCli(["--summary", "--input", path.join(os.tmpdir(), `oom-classify-does-not-exist-${process.pid}.log`)]);
  assert.equal(r.code, 3);
  const body = JSON.parse(r.out.trim());
  assert.equal(body.evaluated, false);
  assert.match(String(body.reason), /input-unreadable/);
});

test("CLI — --help is exit 0 and names the three verdicts", () => {
  const r = runCli(["--help"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /expected-control/);
  assert.match(r.out, /incident/);
  assert.match(r.out, /not-evaluated/);
});

test("CLI — a real captured window fragment classifies every event it can attribute", () => {
  // Both reports from the SAME 2026-12-11 window that motivated the task: the 300 MB suite scope
  // (auto-named then ⇒ the noise) and the 256 MB anchor negative control (also auto-named then).
  const text = [
    report({ ts: "Dec 11 12:18:41", comm: "python3", memcg: "/user.slice/user-1004.slice/user@1004.service/app.slice/run-u68110.scope", limitKb: 307200 }),
    report({ ts: "Dec 11 12:21:17", comm: "MainThread", memcg: "/user.slice/user-1004.slice/user@1004.service/app.slice/quay-anchor-negctl-1796962877079.scope", limitKb: 262144 }),
  ].join("\n");
  const { events } = classifyOomLog(text);
  assert.deepEqual(events.map((e) => e.verdict), ["incident", "incident"], "pre-fix both shapes are indistinguishable ⇒ both incidents (that WAS the defect)");
  assert.deepEqual(events.map((e) => e.limitBytes), [307200 * 1024, 262144 * 1024]);
});

test("the temp-dir helper this file uses leaves nothing behind in the repo", () => {
  // Guard against a future edit that starts writing evidence into the tracked tree: every temp path
  // used above is under os.tmpdir().
  assert.equal(os.tmpdir().startsWith(REPO_ROOT), false);
  assert.ok(fs.existsSync(SCRIPT), "the classifier exists where the test imports it from");
});
