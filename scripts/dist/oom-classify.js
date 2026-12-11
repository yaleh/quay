#!/usr/bin/env node
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/oom-classify.ts
import fs from "node:fs";
import { spawnSync } from "node:child_process";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/gate-script-base.ts
import path from "node:path";
function helpExit(usage2) {
  process.stdout.write(usage2.endsWith("\n") ? usage2 : usage2 + "\n");
  process.exit(0);
}
function parseArgs(argv, spec) {
  const result = { args: [], flags: {} };
  const raw = argv.slice(2);
  const flagDefs = spec.flags || {};
  const unknownMode = spec.unknown ?? (spec.strict ? "reject" : "accept");
  const scriptName = path.basename(argv[1] || "script");
  if (raw.includes("--help") || raw.includes("-h")) {
    if (spec.help === "return") {
      result.help = true;
      return result;
    }
    helpExit(`usage: ${scriptName} ${spec.usage}`);
  }
  const usageError = (message) => {
    if (spec.errors === "return") {
      result.error = message;
      return result;
    }
    console.error(message);
    process.exit(2);
  };
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    if (a.startsWith("--")) {
      const eqIdx = a.indexOf("=");
      const name = eqIdx >= 0 ? a.slice(2, eqIdx) : a.slice(2);
      const def = flagDefs[name];
      if (!def && unknownMode === "reject") return usageError(`unknown argument: --${name}`);
      if (!def && unknownMode === "skip") continue;
      if (def?.type === "boolean") {
        result.flags[name] = true;
      } else if (def?.type === "string[]") {
        if (!result.lists) result.lists = {};
        const list = result.lists[name] ??= [];
        if (eqIdx >= 0) list.push(a.slice(eqIdx + 1));
        else if (def.greedy) {
          while (i + 1 < raw.length && !raw[i + 1].startsWith("--")) list.push(raw[++i]);
        } else if (i + 1 < raw.length) list.push(raw[++i]);
      } else if (eqIdx >= 0) {
        result.flags[name] = a.slice(eqIdx + 1);
      } else if (i + 1 < raw.length) {
        result.flags[name] = raw[++i];
      } else {
        result.flags[name] = "";
      }
    } else {
      result.args.push(a);
    }
  }
  const minArgs = spec.minArgs ?? 1;
  if (result.args.length < minArgs) {
    return usageError(`Usage: ${scriptName} ${spec.usage}`);
  }
  return result;
}
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/oom-classify.ts
var NEGCTL_OOM_UNIT_PREFIX = "quay-negctl-oom-";
var LIMIT_RE = /memory:\s+usage\s+\d+\s*kB,\s+limit\s+(\d+|max)(?:\s*kB)?/;
var REPORT_START_RE = /\binvoked oom-killer\b/;
var OOM_KILL_RE = /\boom-kill:/;
function field(line, key) {
  const m = new RegExp(`(?:^|[,\\s])${key}=([^,\\s]*)`).exec(line);
  if (!m) return null;
  return m[1] === "" ? "" : m[1];
}
function lineTs(line) {
  const iso = /^(\d{4}-\d{2}-\d{2}T[0-9:.+-]+)/.exec(line);
  if (iso) return iso[1];
  const short = /^([A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})/.exec(line);
  if (short) return short[1];
  return null;
}
function lastSegment(path2) {
  if (path2 === null) return null;
  const segs = path2.split("/").filter(Boolean);
  return segs.length === 0 ? null : segs[segs.length - 1];
}
function classifyOomLog(text, opts = {}) {
  const prefix = opts.cgroupPrefix && opts.cgroupPrefix.length > 0 ? opts.cgroupPrefix : null;
  const events = [];
  let outOfWindow = 0;
  let pendingLimit = null;
  let pendingLimitReason = null;
  for (const line of text.split("\n")) {
    if (REPORT_START_RE.test(line)) {
      pendingLimit = null;
      pendingLimitReason = null;
      continue;
    }
    const lm = LIMIT_RE.exec(line);
    if (lm) {
      if (lm[1] === "max") {
        pendingLimit = null;
        pendingLimitReason = "limit-unbounded (the report says `limit max`: no ceiling was set on the cgroup, so \u300Cwhich limit was hit\u300D is not answerable from this line)";
      } else {
        pendingLimit = Number(lm[1]) * 1024;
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
    if (prefix !== null && scopePath !== null && !scopePath.includes(prefix)) {
      outOfWindow += 1;
      continue;
    }
    const base = { ts, scopePath, unitName, limitBytes, task, uid };
    if (scopePath === null) {
      const why = rawMemcg === null ? "missing-oom_memcg (the kill line carries no oom_memcg field \u2014 e.g. a global CONSTRAINT_NONE OOM, so the kernel did not attribute it to a cgroup)" : "unparseable-oom_memcg (oom_memcg is present but empty)";
      events.push({ ...base, verdict: "not-evaluated", reason: why });
      continue;
    }
    if (limitBytes === null) {
      events.push({ ...base, verdict: "not-evaluated", reason: limitReason ?? "missing-limit (no `memory: usage \u2026, limit \u2026` line in this report \u2014 the ceiling that was hit is not in the text)" });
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
function summarize(result) {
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
function readKernelJournal(opts = {}) {
  const args = ["-k", "--no-pager", "-o", "short-iso"];
  if (opts.since) args.push("--since", opts.since);
  if (opts.until) args.push("--until", opts.until);
  const r = spawnSync("journalctl", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const err = r.stderr ?? "";
  if (r.error) return { ok: false, reason: `journal-read-failed: ${r.error.message}` };
  if (r.status !== 0) return { ok: false, reason: `journalctl exited ${String(r.status)}: ${err.trim().slice(0, 400)}` };
  if (/not seeing messages from other users/i.test(err)) {
    return { ok: false, reason: "journal-invisible-to-user: journalctl reports kernel messages are not visible to this user (needs adm/systemd-journal membership) \u2014 the window was not evaluated" };
  }
  const body = (r.stdout ?? "").replace(/^-- No entries --$/gm, "").trim();
  if (body === "" && err.trim() !== "") {
    return { ok: false, reason: `journal-empty-with-stderr: ${err.trim().slice(0, 400)}` };
  }
  return { ok: true, text: r.stdout ?? "" };
}
function usage(script) {
  return [
    `usage: ${script} [--input <file|->] [--since <ts>] [--until <ts>] [--cgroup-prefix <substr>] [--summary]`,
    "",
    "  --input <file|->        parse journal text ('-' = stdin; the default when no --since is given)",
    "  --since <ts>            read the kernel log directly (journalctl -k --since <ts>)",
    "  --until <ts>            with --since: bound the window's end",
    "  --cgroup-prefix <s>     only count OOM events whose oom_memcg contains <s> (others \u21D2 outOfWindow)",
    "  --summary               print one JSON summary instead of the per-event JSONL stream",
    "  --help                  this text",
    "",
    "verdicts: expected-control (oom_memcg last segment starts with `quay-negctl-oom-`) |",
    "          incident (any other attributed cgroup) | not-evaluated (missing/unreadable piece, named reason)",
    "exit: 0 evaluated | 1 incident found | 3 not-evaluated (journal unreadable)"
  ].join("\n");
}
function main(argv) {
  const parsed = parseArgs(argv, {
    flags: {
      input: { type: "string" },
      since: { type: "string" },
      until: { type: "string" },
      "cgroup-prefix": { type: "string" },
      summary: { type: "boolean" },
      help: { type: "boolean" }
    },
    usage: "[--input <file|->] [--since <ts>] [--until <ts>] [--cgroup-prefix <substr>] [--summary]",
    minArgs: 0,
    unknown: "reject",
    help: "return"
  });
  if (parsed.help) {
    process.stdout.write(usage("oom-classify.ts") + "\n");
    return 0;
  }
  const inputFlag = parsed.flags.input;
  const sinceFlag = parsed.flags.since;
  const untilFlag = parsed.flags.until;
  let text;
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
      until: typeof untilFlag === "string" ? untilFlag : null
    });
    if (!r.ok) {
      process.stdout.write(JSON.stringify({ evaluated: false, reason: r.reason }) + "\n");
      return 3;
    }
    text = r.text;
  } else {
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
if (isDirectEntry(import.meta, void 0, "oom-classify")) {
  process.exitCode = main(process.argv);
}
export {
  NEGCTL_OOM_UNIT_PREFIX,
  classifyOomLog,
  readKernelJournal,
  summarize
};
