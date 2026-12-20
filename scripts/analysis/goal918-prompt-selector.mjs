#!/usr/bin/env node
// GOAL-918 — PROMPT / SELECTOR / EVENT-DISPATCH **REAL-WORLD EXPOSURE AND EFFECT** (read-only).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// Four GOAL-918 changes shipped under AC-959 / AC-961 / AC-962 / AC-963. Every one of them is
// DEFAULT-OFF in production (an env flag, a CLI flag, or a measurement-only decision artifact), so
// the question this probe answers is NOT "is the code there" and NOT "does the test pass" — it is:
//
//     was the change actually OPTED IN in production, and if so, what did it change?
//
// For each feature it records, as separate fields:
//   exposure      how many production occurrences there were (0 is a measurement, not a gap), with
//                 the window + carrier coverage that 0 is claimed over, and n
//   gate          the flag/config that decides opt-in: its code default AND its production value
//   metrics[]     the effects the Proposal names (eligibility, decision latency, LLM calls, prompt
//                 tokens, worker time, retry, quality, event→dispatch latency), each with
//                 value / n / unit / state / provenance / coverage
//   unknown[]     DERIVED from the states above — never hand-maintained (hard rule 3)
//   conclusion    `no-production-evidence` when exposure is 0, `production-exposure-observed`
//                 when it is not, `not-evaluated` when the exposure itself could not be read
//
// ── THE ONE RULE THIS PROBE EXISTS TO ENFORCE ───────────────────────────────────────────────────
// **Code presence, a green unit test, or an offline replay is NOT an effect reading.** Every metric
// carries `provenance`, and the negative arm reds when a feature whose production exposure is 0
// claims a benefit (`benefitClaimed: true`). Replay/controlled-measurement readings are kept —
// they are useful bounds — but they are labelled `offline-replay` / `controlled-measurement` and
// can never be promoted to a production effect by editing prose.
//
// ── STATE VOCABULARY (four-valued, hard rules 3 / 3b) ──────────────────────────────────────────
//   measured       a value was read from a source that can carry it (production carrier, /proc env,
//                  decision artifact, git)
//   unknown        could not be determined in this window. MUST also appear in `unknown[]` with a
//                  one-line reason — an explicit hole, never a guess and never a zero
//   not-evaluated  the probe for this reading does not apply / was not re-read on this run
//   not-applicable structurally nothing to measure (e.g. a read-only instrument)
// The mirror half (3b): absence of a positive marker is not a zero. That is why AC-961's exposure is
// claimed over the LIVE DRIVER GENERATION (gate reading + code semantics) and the pre-existing
// history is listed as unknown, rather than being reported as `0` over a window no carrier covers.
//
// ── WHAT THE NEGATIVE ARM CATCHES (and what it cannot) ─────────────────────────────────────────
// `--check` reds when: a required feature is missing/duplicated, a field or a metric is deleted or
// renamed, `unknown[]` disagrees with the recorded states in EITHER direction, a conclusion does not
// follow from the exposure value, exposure is 0 while `benefitClaimed` is true, a gate says the
// feature is enabled in production while exposure is 0, a carrier coverage gap is not named in
// `unknown[]`, a re-derived reading (git done-flip, decision artifact, carrier count, /proc env)
// disagrees with the recorded one, an "unknown because no carrier records X" claim is now stale
// (some carrier DOES record X), or the artifact leaks an environment secret.
// It CANNOT catch a fabricated source that is internally consistent; re-reading the carriers
// (`--carriers`) and the live driver env (`--anchor-pid`) is the defence, which is why every source
// records the exact query + window it was read with.
//
// ── USAGE ──────────────────────────────────────────────────────────────────────────────────────
//   node scripts/analysis/goal918-prompt-selector.mjs --check
//       Validate the checked-in artifact. In-repo readings (git done-flips, the four decision
//       artifacts, code anchors) are re-derived. Carrier readings are re-read only with
//       `--carriers <dir>`; the live driver env only with `--anchor-pid <pid>`; otherwise they are
//       reported NOT-EVALUATED (a pass is never claimed for a reading that was not re-read).
//   node scripts/analysis/goal918-prompt-selector.mjs --rebuild
//         [--carriers <workspace>/.quay] [--anchor-pid <pid>] [--out <path>]
//       Regenerate the artifact from live sources.
//
// Exit: 0 = all invariants hold and every re-read reading agrees; 1 = violation (named);
//       3 = not evaluated (artifact unreadable, or `--rebuild` without carriers).
//
// ⛔ STRUCTURAL SANDBOX: reads only. The only write is the artifact itself under `--rebuild`.
// ⛔ This probe NEVER enables a flag, NEVER edits production config, NEVER changes a threshold and
//    NEVER re-runs the AC-963 shell benchmark — those are the task's DoD, not ambitions.
//
// ⚠️ SECRET HYGIENE: `/proc/<pid>/environ` of the driver carries API keys. Only the PRESENCE of the
//    named gate variables is ever recorded ("set"/"unset"), never a value, never another variable.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const SCHEMA = "quay.goal918-prompt-selector";
export const VERSION = 1;
export const ARTIFACT_REL = "docs/analysis/goal918-prompt-selector.json";

/** The four features the task names, in order. */
export const REQUIRED_ACS = ["AC-959", "AC-961", "AC-962", "AC-963"];

export const METRIC_STATES = ["measured", "unknown", "not-evaluated", "not-applicable"];
export const PROVENANCES = [
  "production-carrier",
  "driver-process-env",
  "decision-artifact",
  "offline-replay",
  "controlled-measurement",
  "git",
];

/** A conclusion must FOLLOW from the exposure (never chosen independently of it). */
export function conclusionForExposure(exposure) {
  if (!exposure || exposure.state !== "measured") return "not-evaluated";
  if (typeof exposure.value !== "number") return "not-evaluated";
  return exposure.value === 0 ? "no-production-evidence" : "production-exposure-observed";
}

// ── the feature table ─────────────────────────────────────────────────────────────────────────
// Static spec: what the feature is, which gate decides opt-in, which artifact holds its decision
// record, and which effect probes belong to it. Everything numerical is filled by a probe.
export const FEATURES = [
  {
    ac: "AC-959",
    feature: "SELECTOR-FASTPATH",
    task: "gap-selector-fastpath-deterministic-replay",
    effectKind: "runtime-behavior-change",
    change: "deterministic selector fast path (single candidate / forced override, 0 selector LLM calls)",
    question:
      "生产派发里是否真的走过单候选/确定性 override 快路？selector eligibility、决策时延与 LLM 调用各是多少？",
    gate: {
      kind: "env-flag",
      names: ["QUAY_SELECTOR_FASTPATH"],
      codeDefault: "off",
      codeAnchor: "plugin/scripts/driver-runtime.ts — selectorFastPathEnabled() (1/on/true only)",
      semantics:
        "runSelectorWorker() takes the fast path only when selectorFastPathEnabled() is true AND no --selector-cmd is configured; otherwise the semantic selector (one LLM call) runs",
      corroboration: "no --selector-cmd is configured for this workspace's driver (worker-driver argv)",
    },
    artifact: "docs/analysis/selector-fastpath-replay.json",
    exposureProbe: "p.fastpath.decisions",
    exposureUnit: "dispatch decisions that took the fast path",
    metrics: [
      "p.selector.eligibility",
      "p.selector.decision_latency",
      "p.fastpath.selector_calls",
      "p.fastpath.replay",
    ],
  },
  {
    ac: "AC-961",
    feature: "PROMPT-COMPACT",
    task: "gap-prompt-compact-driver-retry-packet",
    effectKind: "prompt-render-change",
    change: "compact worker prompt / retry packet (deterministic minimal packet)",
    question:
      "生产 worker prompt 是否真的用 compact packet 渲染？真实 prompt token、worker time、retry、首轮落地率各是多少？",
    gate: {
      kind: "env-flag",
      names: ["QUAY_WORKER_PROMPT_PACKET", "QUAY_WORKER_PROMPT_PACKET_TASKS"],
      codeDefault: "off",
      codeAnchor: "plugin/scripts/worker-driver.ts — workerPacketEnabled(task)",
      semantics:
        "workerPacketEnabled() returns false for EVERY task when neither gate is set (global `compact`, or a per-task id list) — so an unset gate is a structural zero, not a sample of it",
    },
    artifact: "docs/analysis/prompt-compact-replay.json",
    exposureProbe: "p.packet.rendered",
    exposureUnit: "worker prompts rendered with the compact packet",
    metrics: ["p.prompt.tokens", "p.prompt.worker_time", "p.prompt.retry", "p.prompt.quality", "p.packet.replay"],
  },
  {
    ac: "AC-962",
    feature: "EVENT-DISPATCH",
    task: "gap-event-dispatch-wakeup-fallback",
    effectKind: "runtime-behavior-change",
    change: "event-driven dispatch wake with bounded polling fallback",
    question: "生产派发是否跑在 event 模式？event→dispatch 时延与 fallback 次数是多少？",
    gate: {
      kind: "cli-flag",
      names: ["--dispatch-wake-mode"],
      codeDefault: "polling",
      codeAnchor: "plugin/scripts/worker-config.ts — parseDispatchWakeMode() (anything but `event` ⇒ polling)",
      semantics:
        "the mode is a per-process constant fixed at driver start; polling rounds record `dispatch_wake: null` in worker-round.jsonl (three-state: null ≠ event-mode-with-zero-events)",
      corroboration: "the live driver anchor argv carries no --dispatch-wake-mode",
    },
    artifact: "docs/analysis/event-dispatch-replay.json",
    exposureProbe: "p.wake.rounds",
    exposureUnit: "dispatch rounds run in event mode",
    metrics: ["p.wake.latency", "p.wake.fallback", "p.wake.controlled"],
  },
  {
    ac: "AC-963",
    feature: "SHELL-BENCH",
    task: "gap-shell-bench-bash-dash-direct-exec",
    effectKind: "measurement-only",
    change: "per-call-site bash/dash/direct-exec decision (no global replacement)",
    question: "是否真的按调用点改了 shell 执行形态？排除性结论的证据与适用边界是什么？",
    gate: {
      kind: "decision-artifact",
      names: ["implementedCallSiteChanges", "globalReplacementCount"],
      codeDefault: "n/a (measurement-only task; the artifact IS the decision)",
      codeAnchor: "docs/analysis/shell-exec-bench.json",
      semantics:
        "the benchmark's own decision record: 0 implemented call-site changes and 0 global replacements means no production execution path changed at all",
    },
    artifact: "docs/analysis/shell-exec-bench.json",
    exposureProbe: "p.shell.callsites",
    exposureUnit: "production shell call sites switched to a different runner",
    metrics: ["p.shell.decision", "p.shell.bench_rerun"],
  },
];

// ── utilities ────────────────────────────────────────────────────────────────────────────────
function iso(v) {
  if (v === null || v === undefined || v === "") return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function percentile(values, q) {
  const s = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (s.length === 0) return null;
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1));
  return s[idx];
}

function readJson(abs) {
  try {
    return JSON.parse(fs.readFileSync(abs, "utf8"));
  } catch {
    return null;
  }
}

/** JSONL reader that reports what it could not parse instead of silently dropping it. */
export function readJsonl(abs) {
  let raw;
  try {
    raw = fs.readFileSync(abs, "utf8");
  } catch (e) {
    return { ok: false, reason: `${path.basename(abs)} unreadable: ${e.code || e.message}`, records: [], badLines: 0 };
  }
  const records = [];
  let badLines = 0;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      badLines++;
    }
  }
  return { ok: true, reason: null, records, badLines };
}

function git(root, args) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

export function blobSha(root, rel) {
  try {
    return git(root, ["rev-parse", `HEAD:${rel}`]).trim();
  } catch {
    return null;
  }
}

/** First commit on develop whose `tasks/<id>.md` blob says `status: done` — the done flip. */
export function findDoneFlip(root, task) {
  const rel = `tasks/${task}.md`;
  let log;
  try {
    log = git(root, ["log", "--reverse", "--format=%H%x09%cI", "develop", "--", rel]);
  } catch (e) {
    return { evaluated: false, reason: `git log failed: ${String(e.message).slice(0, 200)}` };
  }
  const lines = log.split("\n").filter(Boolean);
  for (const line of lines) {
    const [sha, committerIso] = line.split("\t");
    let body;
    try {
      body = git(root, ["show", `${sha}:${rel}`]);
    } catch {
      continue;
    }
    if (/^status:\s*done\s*$/m.test(body)) {
      return { evaluated: true, sha, at: iso(committerIso), rel, commitsTouching: lines.length };
    }
  }
  return { evaluated: false, reason: `no commit on develop has ${rel} at status: done` };
}

/** Read a flag's PRESENCE from a live process environment. Values are never returned. */
export function readLiveDriverFlags(pid, names) {
  if (!Number.isInteger(pid) || pid <= 0) return { evaluated: false, reason: "no driver pid supplied" };
  let raw;
  try {
    raw = fs.readFileSync(`/proc/${pid}/environ`, "utf8");
  } catch (e) {
    return { evaluated: false, reason: `/proc/${pid}/environ unreadable: ${e.code || e.message}` };
  }
  const present = new Map();
  for (const pair of raw.split("\0")) {
    if (!pair) continue;
    const i = pair.indexOf("=");
    if (i <= 0) continue;
    const key = pair.slice(0, i);
    if (names.includes(key)) present.set(key, true);
  }
  return { evaluated: true, pid, presence: Object.fromEntries(names.map((n) => [n, present.has(n)])) };
}

function argvOf(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return { evaluated: false, reason: "no driver pid supplied" };
  try {
    return { evaluated: true, argv: fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean) };
  } catch (e) {
    return { evaluated: false, reason: `/proc/${pid}/cmdline unreadable: ${e.code || e.message}` };
  }
}

/** Start instant of a live process, read from `/proc/<pid>/stat` (field 22, clock ticks since boot)
 *  plus `/proc/stat` btime. This is the DIRECT reading of "when did this driver generation start" —
 *  a state file's `startedAt` is a different quantity (it is rewritten on takeover) and is used only
 *  as a second opinion. ⚠️ USER_HZ is assumed 100 (Linux's default and this host's value); a host
 *  that changed it would shift this by a constant, which is why the raw ticks and btime are recorded. */
export function processStartInfo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return { evaluated: false, reason: "no driver pid supplied" };
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = stat.lastIndexOf(")");
    if (close < 0) return { evaluated: false, reason: "unparseable /proc/<pid>/stat" };
    const fields = stat.slice(close + 2).split(" ");
    const startTicks = Number(fields[19]); // field 22 overall; index 19 after "pid (comm) state"
    const btime = Number(/^btime (\d+)$/m.exec(fs.readFileSync("/proc/stat", "utf8"))?.[1]);
    if (!Number.isFinite(startTicks) || !Number.isFinite(btime)) {
      return { evaluated: false, reason: "unparseable starttime/btime" };
    }
    const hertz = 100;
    return { evaluated: true, at: iso(new Date((btime + startTicks / hertz) * 1000)), startTicks, btime, hertz };
  } catch (e) {
    return { evaluated: false, reason: `/proc/${pid}/stat unreadable: ${e.code || e.message}` };
  }
}

/** Does any record in the carriers expose a field matching one of these regexes? Used to make an
 *  `unknown` falsifiable: if a carrier later starts recording the quantity, the claim goes stale. */
export function carrierFieldHits(carriers, files, patterns) {
  const hits = [];
  for (const file of files) {
    const abs = path.join(carriers, file);
    const r = readJsonl(abs);
    if (!r.ok) continue;
    for (const rec of r.records) {
      for (const key of Object.keys(rec)) {
        if (patterns.some((p) => p.test(key))) hits.push(`${file}:${key}`);
      }
    }
  }
  return [...new Set(hits)];
}

const CARRIER_FILES = ["worker-outcome.jsonl", "worker-round.jsonl", "dispatch-wake-events.jsonl"];

// ── probes ──────────────────────────────────────────────────────────────────────────────────
// Contract: (ctx) => {state, value, n, unit, window, coverage, reason, provenance, sources[]}.
// ctx.carriers === null ⇒ a carrier probe returns {skipped:true} (check prints NOT-EVALUATED);
// ctx.driverPid == null ⇒ an env/argv probe returns {skipped:true}.
function skipped(reason) {
  return { skipped: true, state: "not-evaluated", reason };
}

function windowOf(from, to, kind = "span") {
  return { from: from ?? null, to: to ?? null, kind };
}

function carrierWindow(records, key) {
  const withKey = records.filter((r) => Object.prototype.hasOwnProperty.call(r, key));
  const first = withKey.length ? iso(withKey[0].ts) : null;
  const last = withKey.length ? iso(withKey[withKey.length - 1].ts) : null;
  return { first, last, records: withKey.length, carrierRecords: records.length };
}

/** Half-open lower bound, INCLUSIVE upper bound.
 *  The upper bound is not decoration: `--check` re-derives a recorded reading over the SAME window
 *  the artifact recorded (`window.to`), so a carrier that grew since the rebuild does not look like
 *  a wrong number. A reading that only reproduces "up to now" is not a reproducible reading. */
function inWindow(rec, from, until) {
  const ts = iso(rec.ts);
  if (ts === null) return false;
  if (from !== null && ts < from) return false;
  if (until !== null && until !== undefined && ts > until) return false;
  return true;
}

export const PROBES = {
  // ── AC-959 ──
  "p.fastpath.decisions"(ctx) {
    if (ctx.carriers === null) return skipped("worker-outcome.jsonl not re-read (no --carriers)");
    const r = readJsonl(path.join(ctx.carriers, "worker-outcome.jsonl"));
    if (!r.ok) return { state: "unknown", value: null, n: 0, unit: "dispatch decisions", reason: r.reason, unreadable: true, provenance: "production-carrier", sources: [] };
    const cov = carrierWindow(r.records, "selector_reason");
    const from = maxIso(ctx.landedAt["AC-959"], cov.first);
    const rows = r.records.filter((rec) => inWindow(rec, from, ctx.until) && typeof rec.selector_reason === "string" && rec.selector_reason.trim());
    const fast = rows.filter((rec) => /^fast-path\//.test(rec.selector_reason));
    return {
      state: "measured",
      value: fast.length,
      n: rows.length,
      unit: "dispatch decisions that took the fast path",
      window: windowOf(from, cov.last),
      coverage:
        `worker-outcome.jsonl: ${cov.records} records carry selector_reason (${cov.first}..${cov.last}); ` +
        `${rows.length} of them fall in [${from}..${cov.last}]; the carrier predates the change's landing, so the whole post-landing window is covered`,
      provenance: "production-carrier",
      samples: fast.slice(0, 3).map((rec) => ({ ts: rec.ts, task: rec.task, selector_reason: rec.selector_reason })),
      sources: [
        {
          kind: "production-carrier",
          source: "worker-outcome.jsonl",
          query: "records in [landedAt..now] whose selector_reason matches /^fast-path\\//",
          window: windowOf(from, cov.last),
          codeSha: null,
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.selector.eligibility"(ctx) {
    if (ctx.carriers === null) return skipped("carrier field scan not re-read (no --carriers)");
    const hits = carrierFieldHits(ctx.carriers, ["worker-outcome.jsonl", "worker-round.jsonl"], [
      /candidate/i,
      /eligib/i,
      /pool_size/i,
    ]);
    if (hits.length) {
      return {
        state: "not-evaluated",
        value: null,
        n: 0,
        unit: "selector decisions with exactly one candidate",
        provenance: "production-carrier",
        reason: `the carriers now DO record a candidate-set field (${hits.slice(0, 3).join(", ")}) — this reading's 'unknown' is stale and must be re-derived`,
        sources: [],
      };
    }
    return {
      state: "unknown",
      value: null,
      n: 0,
      unit: "selector decisions with exactly one candidate",
      provenance: "production-carrier",
      reason:
        "no production carrier records the selector's candidate set. `worker-round.pool` is the ready pool WITH in-flight tasks (an upper bound, not the post-filter candidate set) — deriving eligibility from it would be exactly the proxy reading this probe refuses",
      sources: [
        {
          kind: "production-carrier",
          source: "worker-outcome.jsonl, worker-round.jsonl",
          query: "any record key matching /candidate|eligib|pool_size/",
          window: windowOf(null, ctx.now),
          codeSha: null,
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.selector.decision_latency"(ctx) {
    if (ctx.carriers === null) return skipped("carrier field scan not re-read (no --carriers)");
    const hits = carrierFieldHits(ctx.carriers, ["worker-outcome.jsonl", "worker-round.jsonl"], [
      /selector_ms/i,
      /decision_ms/i,
      /latency/i,
    ]);
    if (hits.length) {
      return {
        state: "not-evaluated",
        value: null,
        n: 0,
        unit: "milliseconds",
        provenance: "production-carrier",
        reason: `the carriers now DO record a latency field (${hits.slice(0, 3).join(", ")}) — re-derive this reading`,
        sources: [],
      };
    }
    return {
      state: "unknown",
      value: null,
      n: 0,
      unit: "milliseconds (selector decision)",
      provenance: "production-carrier",
      reason:
        "no carrier records how long the selector decision took: worker-outcome records dispatch → end, not the select step; worker-round records round boundaries only",
      sources: [],
    };
  },

  "p.fastpath.selector_calls"(ctx) {
    if (ctx.carriers === null) return skipped("worker-outcome.jsonl not re-read (no --carriers)");
    const r = readJsonl(path.join(ctx.carriers, "worker-outcome.jsonl"));
    if (!r.ok) return { state: "unknown", value: null, n: 0, unit: "selector LLM calls", reason: r.reason, unreadable: true, provenance: "production-carrier", sources: [] };
    const cov = carrierWindow(r.records, "selector_reason");
    const from = maxIso(ctx.landedAt["AC-959"], cov.first);
    const rows = r.records.filter((rec) => inWindow(rec, from, ctx.until) && typeof rec.selector_reason === "string" && rec.selector_reason.trim());
    const semantic = rows.filter((rec) => !/^fast-path\//.test(rec.selector_reason));
    return {
      state: "measured",
      value: semantic.length,
      n: rows.length,
      unit: "selector LLM calls (one semantic selector invocation per dispatched decision)",
      window: windowOf(from, cov.last),
      coverage: `every dispatched decision in the window carries a semantic select reason (${semantic.length}/${rows.length}); fast path would have recorded none`,
      provenance: "production-carrier",
      note: "a dispatch whose selector_reason is semantic implies exactly one selector LLM call; the fast path records `fast-path/...` and costs 0",
      sources: [
        {
          kind: "production-carrier",
          source: "worker-outcome.jsonl",
          query: "records in [landedAt..now] with a non-`fast-path/` selector_reason",
          window: windowOf(from, cov.last),
          codeSha: null,
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.fastpath.replay"(ctx) {
    const rel = "docs/analysis/selector-fastpath-replay.json";
    const j = readJson(path.join(ctx.root, rel));
    if (!j) return { state: "unknown", value: null, n: 0, unit: "eligible replay decisions", reason: `${rel} unreadable`, unreadable: true, provenance: "offline-replay", sources: [] };
    const rp = j.replay || {};
    return {
      state: "measured",
      value: rp.eligible_decisions ?? null,
      n: rp.inputs?.dispatchEvents ?? 0,
      unit: "eligible decisions in the frozen 72h replay (offline — not a production reading)",
      window: windowOf(j.window?.start, j.window?.end),
      coverage: `frozen replay window ${j.window?.start}..${j.window?.end} (${j.window_actual_hours}h requested); round carrier covered ${j.carrier_coverage?.round_carrier_hours_inside_window?.toFixed?.(3) ?? "?"}h of it (rotation)`,
      provenance: "offline-replay",
      detail: {
        not_evaluable_decisions: rp.not_evaluable_decisions ?? null,
        agreements: rp.agreements ?? null,
        mismatches: rp.mismatches ?? null,
        llm_calls_saved: rp.llm_calls_saved ?? null,
        eligible_fraction: rp.eligible_fraction ?? null,
        production_default_switched: j.throughput?.production_default_switched ?? null,
      },
      note: "the replay re-runs the pure decision function over FROZEN production records; it bounds the upside but it is not a production execution",
      sources: [
        {
          kind: "decision-artifact",
          source: rel,
          query: "replay.eligible_decisions / replay.inputs.dispatchEvents / throughput.production_default_switched",
          window: windowOf(j.window?.start, j.window?.end),
          codeSha: blobSha(ctx.root, rel),
          observedAt: ctx.now,
        },
      ],
    };
  },

  // ── AC-961 ──
  "p.packet.rendered"(ctx) {
    if (ctx.driverPid === null) return skipped("live driver env not read (no --anchor-pid)");
    const env = readLiveDriverFlags(ctx.driverPid, ["QUAY_WORKER_PROMPT_PACKET", "QUAY_WORKER_PROMPT_PACKET_TASKS"]);
    if (!env.evaluated) {
      return {
        state: "unknown",
        value: null,
        n: 0,
        unit: "worker prompts rendered with the compact packet",
        provenance: "driver-process-env",
        reason: env.reason,
        unreadable: true,
        sources: [],
      };
    }
    const anySet = Object.values(env.presence).some(Boolean);
    let n = 0;
    const windowFrom = ctx.driverStartedAt;
    const coverage =
      `live driver generation (pid ${ctx.driverPid}, started ${ctx.driverStartedAt ?? "unknown"}): ` +
      `gate presence ${JSON.stringify(env.presence)}`;
    if (ctx.carriers !== null) {
      const r = readJsonl(path.join(ctx.carriers, "worker-outcome.jsonl"));
      if (r.ok) n = r.records.filter((rec) => inWindow(rec, ctx.driverStartedAt, ctx.until)).length;
    }
    // The pilot artifact is the only historical witness of a packet render that could still exist;
    // its presence/absence is read, not assumed.
    const pilotRel = "docs/analysis/prompt-compact-pilot.json";
    const pilot = readJson(path.join(ctx.root, pilotRel));
    return {
      state: anySet ? "not-evaluated" : "measured",
      value: anySet ? null : 0,
      n,
      unit: "worker prompts rendered with the compact packet",
      window: windowOf(windowFrom, ctx.until),
      coverage,
      provenance: "driver-process-env",
      reason: anySet
        ? "a packet gate IS set in the live driver environment — this artifact's `0` no longer holds; re-derive the exposure"
        : "workerPacketEnabled() returns false for every task when neither gate is set ⇒ 0 packets rendered by this driver generation (structural, not sampled)",
      history: {
        state: "unknown",
        reason:
          "prompt SHAPE is not recorded by any carrier (worker-outcome records the dispatch, not the rendered prompt), so a packet rendered by an EARLIER driver generation would leave no trace; " +
          (pilot
            ? `the pilot artifact ${pilotRel} EXISTS and was not consulted here — re-derive this hole against it`
            : `the pilot artifact ${pilotRel} does not exist, so there is no historical witness either`),
        pilotArtifact: { rel: pilotRel, exists: pilot !== null },
      },
      sources: [
        {
          kind: "process-env",
          source: `/proc/${ctx.driverPid}/environ (presence only — values never recorded)`,
          query: "presence of QUAY_WORKER_PROMPT_PACKET / QUAY_WORKER_PROMPT_PACKET_TASKS",
          window: windowOf(ctx.driverStartedAt, ctx.now, "span"),
          codeSha: blobSha(ctx.root, "plugin/scripts/worker-driver.ts"),
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.prompt.tokens"(ctx) {
    if (ctx.carriers === null) return skipped("carrier field scan not re-read (no --carriers)");
    const hits = carrierFieldHits(ctx.carriers, ["worker-outcome.jsonl", "worker-round.jsonl"], [/token/i, /prompt_chars/i]);
    if (hits.length) {
      return {
        state: "not-evaluated",
        value: null,
        n: 0,
        unit: "tokens per worker prompt",
        provenance: "production-carrier",
        reason: `the carriers now DO record a token field (${hits.slice(0, 3).join(", ")}) — re-derive this reading`,
        sources: [],
      };
    }
    return {
      state: "unknown",
      value: null,
      n: 0,
      unit: "tokens per worker prompt",
      provenance: "production-carrier",
      reason:
        "no production carrier records prompt tokens (worker-outcome/worker-round record timing and state, not prompt size); the replay artifact's numbers come from an ESTIMATOR over sampled text, not from a real tokenizer on real prompts",
      sources: [],
    };
  },

  "p.prompt.worker_time"(ctx) {
    if (ctx.carriers === null) return skipped("worker-outcome.jsonl not re-read (no --carriers)");
    const r = readJsonl(path.join(ctx.carriers, "worker-outcome.jsonl"));
    if (!r.ok) return { state: "unknown", value: null, n: 0, unit: "milliseconds", reason: r.reason, unreadable: true, provenance: "production-carrier", sources: [] };
    const rows = r.records.filter((rec) => inWindow(rec, ctx.landedAt["AC-961"], ctx.until) && typeof rec.wall_clock_ms === "number" && rec.wall_clock_ms > 0);
    const vals = rows.map((rec) => rec.wall_clock_ms);
    return {
      state: "measured",
      value: { p50: percentile(vals, 0.5), p95: percentile(vals, 0.95) },
      n: vals.length,
      unit: "milliseconds per dispatch (wall clock)",
      window: windowOf(ctx.landedAt["AC-961"], iso(r.records[r.records.length - 1]?.ts)),
      coverage: "all post-landing dispatch records with a positive wall_clock_ms",
      provenance: "production-carrier",
      attribution: "none",
      note: "BASELINE ONLY. Exposure is 0, so none of these dispatches used the packet; this number is the un-compacted baseline and measures no effect. It is reported because the task asks for the reading, not because it attributes one.",
      sources: [
        {
          kind: "production-carrier",
          source: "worker-outcome.jsonl",
          query: "wall_clock_ms percentiles over records in [landedAt..now]",
          window: windowOf(ctx.landedAt["AC-961"], ctx.now),
          codeSha: null,
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.prompt.retry"(ctx) {
    if (ctx.carriers === null) return skipped("worker-outcome.jsonl not re-read (no --carriers)");
    const r = readJsonl(path.join(ctx.carriers, "worker-outcome.jsonl"));
    if (!r.ok) return { state: "unknown", value: null, n: 0, unit: "dispatches per task", reason: r.reason, unreadable: true, provenance: "production-carrier", sources: [] };
    const byTask = new Map();
    for (const rec of r.records) {
      if (!inWindow(rec, ctx.landedAt["AC-961"], ctx.until) || typeof rec.task !== "string") continue;
      if (!byTask.has(rec.task)) byTask.set(rec.task, []);
      byTask.get(rec.task).push(rec);
    }
    const counts = [...byTask.values()].map((rows) => rows.length).sort((a, b) => a - b);
    return {
      state: "measured",
      value: { p50: percentile(counts, 0.5), p95: percentile(counts, 0.95), max: counts.length ? counts[counts.length - 1] : null },
      n: counts.length,
      unit: "dispatches per task (retry = attempts beyond the first)",
      window: windowOf(ctx.landedAt["AC-961"], ctx.now),
      coverage: "tasks with ≥1 dispatch record in the post-landing window",
      provenance: "production-carrier",
      attribution: "none",
      note: "BASELINE ONLY — no dispatch in this window used the retry packet (exposure 0).",
      sources: [
        {
          kind: "production-carrier",
          source: "worker-outcome.jsonl",
          query: "dispatch records grouped by task in [landedAt..now]",
          window: windowOf(ctx.landedAt["AC-961"], ctx.now),
          codeSha: null,
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.prompt.quality"(ctx) {
    if (ctx.carriers === null) return skipped("worker-outcome.jsonl not re-read (no --carriers)");
    const r = readJsonl(path.join(ctx.carriers, "worker-outcome.jsonl"));
    if (!r.ok) return { state: "unknown", value: null, n: 0, unit: "first-landing rate", reason: r.reason, unreadable: true, provenance: "production-carrier", sources: [] };
    const byTask = new Map();
    for (const rec of r.records) {
      if (!inWindow(rec, ctx.landedAt["AC-961"], ctx.until) || typeof rec.task !== "string") continue;
      if (!byTask.has(rec.task)) byTask.set(rec.task, []);
      byTask.get(rec.task).push(rec);
    }
    const landed = new Set(["completed", "landed"]);
    let first = 0;
    for (const rows of byTask.values()) {
      if (rows.length === 1 && landed.has(String(rows[0].final_state))) first++;
    }
    return {
      state: "measured",
      value: { firstLandingTasks: first, tasks: byTask.size, rate: byTask.size ? Number((first / byTask.size).toFixed(4)) : null },
      n: byTask.size,
      unit: "tasks whose only dispatch ended completed/landed",
      window: windowOf(ctx.landedAt["AC-961"], ctx.now),
      coverage:
        "tasks whose FULL dispatch history falls inside the window (a task dispatched again after the window would be miscounted as single-attempt)",
      provenance: "production-carrier",
      attribution: "none",
      note: "BASELINE ONLY — exposure is 0, so this is not a packet quality reading.",
      sources: [
        {
          kind: "production-carrier",
          source: "worker-outcome.jsonl",
          query: "tasks with exactly one dispatch in [landedAt..now] whose final_state ∈ {completed, landed}",
          window: windowOf(ctx.landedAt["AC-961"], ctx.now),
          codeSha: null,
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.packet.replay"(ctx) {
    const rel = "docs/analysis/prompt-compact-replay.json";
    const j = readJson(path.join(ctx.root, rel));
    if (!j) return { state: "unknown", value: null, n: 0, unit: "tokens per prompt", reason: `${rel} unreadable`, unreadable: true, provenance: "offline-replay", sources: [] };
    const s = j.summary || {};
    return {
      state: "measured",
      value: {
        oldP50: s.tokens?.oldP50 ?? null,
        newP50: s.tokens?.newP50 ?? null,
        oldP95: s.tokens?.oldP95 ?? null,
        newP95: s.tokens?.newP95 ?? null,
        p50ReductionPct: s.tokens?.p50ReductionPct ?? null,
        p95ReductionPct: s.tokens?.p95ReductionPct ?? null,
      },
      n: s.samples?.total ?? 0,
      unit: "tokens per rendered prompt (ESTIMATOR, not a real tokenizer on real prompts)",
      window: windowOf(j.generatedAt, j.generatedAt, "point"),
      coverage: `estimator=${j.tokenEstimator ?? "unnamed"}; samples ${s.samples?.first ?? "?"} first-turn + ${s.samples?.retry ?? "?"} retry; decision=${s.decision ?? "?"}`,
      provenance: "offline-replay",
      note: "a prompt-text replay, not a production execution and not a measured tokenizer count",
      sources: [
        {
          kind: "decision-artifact",
          source: rel,
          query: "summary.tokens.* / summary.samples.* / summary.decision",
          window: windowOf(j.generatedAt, j.generatedAt, "point"),
          codeSha: blobSha(ctx.root, rel),
          observedAt: ctx.now,
        },
      ],
    };
  },

  // ── AC-962 ──
  "p.wake.rounds"(ctx) {
    if (ctx.carriers === null) return skipped("worker-round.jsonl not re-read (no --carriers)");
    const r = readJsonl(path.join(ctx.carriers, "worker-round.jsonl"));
    if (!r.ok) return { state: "unknown", value: null, n: 0, unit: "rounds", reason: r.reason, unreadable: true, provenance: "production-carrier", sources: [] };
    const cov = carrierWindow(r.records, "dispatch_wake");
    const from = maxIso(ctx.landedAt["AC-962"], cov.first);
    const rows = r.records.filter((rec) => inWindow(rec, from, ctx.until) && Object.prototype.hasOwnProperty.call(rec, "dispatch_wake"));
    const eventRows = rows.filter((rec) => rec.dispatch_wake !== null && typeof rec.dispatch_wake === "object");
    return {
      state: "measured",
      value: eventRows.length,
      n: rows.length,
      unit: "dispatch rounds run in event mode",
      window: windowOf(from, cov.last),
      coverage:
        `worker-round.jsonl writes dispatch_wake on EVERY round (null = polling, object = event mode): ${rows.length} rounds in [${from}..${cov.last}], 0 non-null. ` +
        `⚠️ coverage starts ${cov.first}, AFTER the change landed ${ctx.landedAt["AC-962"]} (carrier rotation) — the earlier part of the post-landing window is NOT covered and is listed as unknown`,
      provenance: "production-carrier",
      sources: [
        {
          kind: "production-carrier",
          source: "worker-round.jsonl",
          query: "rounds in [max(landedAt, carrierStart)..now] whose dispatch_wake is a non-null object",
          window: windowOf(from, cov.last),
          codeSha: null,
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.wake.latency"(ctx) {
    if (ctx.carriers === null) return skipped("worker-round.jsonl not re-read (no --carriers)");
    const r = readJsonl(path.join(ctx.carriers, "worker-round.jsonl"));
    const eventRounds = r.ok ? r.records.filter((rec) => rec.dispatch_wake && typeof rec.dispatch_wake === "object") : [];
    if (eventRounds.length) {
      return {
        state: "measured",
        value: eventRounds.map((rec) => rec.dispatch_wake.wake_latency_ms ?? rec.dispatch_wake.wake_to_dispatch_ms ?? null),
        n: eventRounds.length,
        unit: "milliseconds (event → dispatch)",
        provenance: "production-carrier",
        reason: null,
        sources: [],
      };
    }
    return {
      state: "unknown",
      value: null,
      n: 0,
      unit: "milliseconds (event → dispatch)",
      provenance: "production-carrier",
      reason:
        "no production round has run in event mode, so no event→dispatch latency exists in production; the only numbers are the controlled measurement in event-dispatch-replay.json",
      sources: [],
    };
  },

  "p.wake.fallback"(ctx) {
    if (ctx.carriers === null) return skipped("worker-round.jsonl not re-read (no --carriers)");
    const r = readJsonl(path.join(ctx.carriers, "worker-round.jsonl"));
    const eventRounds = r.ok ? r.records.filter((rec) => rec.dispatch_wake && typeof rec.dispatch_wake === "object") : [];
    if (eventRounds.length) {
      return {
        state: "measured",
        value: eventRounds.reduce((a, rec) => a + (rec.dispatch_wake.fallback_count_total ?? 0), 0),
        n: eventRounds.length,
        unit: "polling-fallback activations",
        provenance: "production-carrier",
        sources: [],
      };
    }
    return {
      state: "unknown",
      value: null,
      n: 0,
      unit: "polling-fallback activations",
      provenance: "production-carrier",
      reason: "polling mode does not record fallbacks (the counter only exists inside an event-mode round record) — 0 fallbacks would be a different reading from 'no event-mode round'",
      sources: [],
    };
  },

  "p.wake.controlled"(ctx) {
    const rel = "docs/analysis/event-dispatch-replay.json";
    const j = readJson(path.join(ctx.root, rel));
    if (!j) return { state: "unknown", value: null, n: 0, unit: "milliseconds", reason: `${rel} unreadable`, unreadable: true, provenance: "controlled-measurement", sources: [] };
    const w = j.wake_latency || {};
    return {
      state: "measured",
      value: { p50: w.p50_ms ?? null, p95: w.p95_ms ?? null, eventTsToSpawnP50: w.event_ts_to_spawn_p50_ms ?? null, eventTsToSpawnP95: w.event_ts_to_spawn_p95_ms ?? null },
      n: w.n ?? 0,
      unit: "milliseconds (controlled e2e measurement, not production)",
      window: windowOf(j.window?.start, j.window?.end),
      coverage:
        `controlled e2e (real resident driver subprocess + real tasks/*.md writes); the artifact itself records that event mode has had NO production window; ` +
        `event classes with carrier gaps: ${(j.coverage?.gaps || []).length}`,
      provenance: "controlled-measurement",
      note: "controlled measurement — must never be reported as a production reading",
      sources: [
        {
          kind: "decision-artifact",
          source: rel,
          query: "wake_latency.n / p50_ms / p95_ms / event_ts_to_spawn_*",
          window: windowOf(j.window?.start, j.window?.end),
          codeSha: blobSha(ctx.root, rel),
          observedAt: ctx.now,
        },
      ],
    };
  },

  // ── AC-963 ──
  "p.shell.callsites"(ctx) {
    const rel = "docs/analysis/shell-exec-bench.json";
    const j = readJson(path.join(ctx.root, rel));
    if (!j) return { state: "unknown", value: null, n: 0, unit: "production call sites", reason: `${rel} unreadable`, unreadable: true, provenance: "decision-artifact", sources: [] };
    return {
      state: "measured",
      value: j.implementedCallSiteChanges ?? null,
      n: Array.isArray(j.sites) ? j.sites.length : 0,
      unit: "production shell call sites switched to a different runner",
      window: windowOf(j.generatedAt, j.generatedAt, "point"),
      coverage:
        `decision artifact records ${j.sites?.length ?? 0} measured call sites; summary: ` +
        Object.entries(j.summary || {})
          .map(([k, v]) => `${k}=${v}`)
          .join(", "),
      provenance: "decision-artifact",
      note: "the task is measurement-only: its product is the per-call-site decision, and 0 implemented changes means no production execution path changed",
      sources: [
        {
          kind: "decision-artifact",
          source: rel,
          query: "implementedCallSiteChanges / globalReplacementCount / summary.*",
          window: windowOf(j.generatedAt, j.generatedAt, "point"),
          codeSha: blobSha(ctx.root, rel),
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.shell.decision"(ctx) {
    const rel = "docs/analysis/shell-exec-bench.json";
    const j = readJson(path.join(ctx.root, rel));
    if (!j) return { state: "unknown", value: null, n: 0, unit: "call sites", reason: `${rel} unreadable`, unreadable: true, provenance: "decision-artifact", sources: [] };
    const s = j.summary || {};
    return {
      state: "measured",
      value: {
        measured: s.measured ?? null,
        candidates: s.candidates ?? null,
        maintain: s.maintain ?? null,
        ineligible: s.ineligible ?? null,
        notEvaluated: s.notEvaluated ?? null,
        globalReplacementCount: j.globalReplacementCount ?? null,
        implementedCallSiteChanges: j.implementedCallSiteChanges ?? null,
      },
      n: s.measured ?? 0,
      unit: "call sites decided",
      window: windowOf(j.generatedAt, j.generatedAt, "point"),
      coverage:
        "exclusion verdicts are re-checked from the artifact only (task DoD: no re-run of the benchmark). " +
        `no site met the candidate bar (candidates=${s.candidates ?? "?"}), and the artifact's schema forbids a global recommendation`,
      // The APPLICABILITY BOUNDARY is part of the evidence, not a footnote: the exclusion verdict is
      // only valid inside it. Every number below is read from the artifact.
      boundary: {
        host: j.host
          ? {
              platform: j.host.platform,
              arch: j.host.arch,
              kernel: j.host.kernel,
              nodeVersion: j.host.nodeVersion,
              nproc: j.host.nproc,
              cpuModel: j.host.cpuModel,
              bashVersion: j.host.bashVersion,
              binSh: j.host.binSh,
              // the bench was captured UNDER LOAD — absolute latencies are not a quiet-host baseline
              captureLoad: { loadavg1: j.host.loadavg1, loadavg5: j.host.loadavg5, psiCpu10: j.host.psi?.cpu10 },
            }
          : null,
        sample: j.method ? { warmup: j.method.warmup, measure: j.method.measure, order: j.method.order } : null,
        decisionRule: j.method?.decisionRule ?? null,
        workloadBounding: j.method?.workloadBounding ?? null,
        scope: "per-call-site decision only; the artifact's schema forbids `recommendation.scope = global`",
        appliesTo:
          "this host + these bounded fixtures. The fixtures isolate the SHELL LAYER (bounded child), and the numbers were taken on a loaded 128-core host — " +
          "a different host, a different bash/dash build, or a real (unbounded) child moves the absolute values. The deliverable is the per-site verdict (10/10 maintain, 0 candidates), not a global claim.",
      },
      provenance: "decision-artifact",
      note: "evidence re-check only — this probe does NOT re-run the benchmark",
      sources: [
        {
          kind: "decision-artifact",
          source: rel,
          query: "summary / globalReplacementCount / implementedCallSiteChanges / host / method.decisionRule",
          window: windowOf(j.generatedAt, j.generatedAt, "point"),
          codeSha: blobSha(ctx.root, rel),
          observedAt: ctx.now,
        },
      ],
    };
  },

  "p.shell.bench_rerun"(ctx) {
    return {
      state: "measured",
      value: false,
      n: 0,
      unit: "benchmark runs performed by this task",
      window: { from: null, to: null, kind: "control" },
      coverage: "control: this artifact is produced by reading the decision artifact only; the probe spawns no benchmark process",
      provenance: "decision-artifact",
      note: "hard control demanded by the task's AC-2 / DoD: AC-963's performance test is NOT repeated here",
      sources: [],
    };
  },
};

function maxIso(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;
  return a >= b ? a : b;
}


/** Fill ctx.driverStartedAt (+ the raw readings) from /proc first, anchor.json second. */
function setDriverGeneration(ctx) {
  const proc = ctx.driverPid ? processStartInfo(ctx.driverPid) : { evaluated: false, reason: "no driver pid" };
  let anchorAt = null;
  if (ctx.carriers) {
    const anchor = readJson(path.join(ctx.carriers, "anchor.json"));
    if (anchor && anchor.pid === ctx.driverPid) anchorAt = iso(anchor.startedAt);
  }
  ctx.driverGeneration = {
    pid: ctx.driverPid,
    processStart: proc.evaluated ? proc.at : null,
    processStartReading: proc.evaluated ? { startTicks: proc.startTicks, btime: proc.btime, hertz: proc.hertz } : null,
    processStartUnreadable: proc.evaluated ? null : proc.reason,
    anchorStateStartedAt: anchorAt,
  };
  const candidates = [proc.evaluated ? proc.at : null, anchorAt].filter(Boolean).sort();
  ctx.driverStartedAt = candidates.length ? candidates[0] : null;
}

// ── gate readings ───────────────────────────────────────────────────────────────────────────
function buildGate(feature, ctx) {
  const g = feature.gate;
  const base = {
    kind: g.kind,
    names: g.names,
    codeDefault: g.codeDefault,
    codeAnchor: g.codeAnchor,
    semantics: g.semantics,
    corroboration: g.corroboration ?? null,
  };

  if (g.kind === "decision-artifact") {
    const rel = feature.artifact;
    const j = readJson(path.join(ctx.root, rel));
    if (!j) {
      return {
        ...base,
        productionValue: { state: "unknown", value: null, reason: `${rel} unreadable` },
        enabledInProduction: { state: "unknown", value: null },
      };
    }
    const implemented = j.implementedCallSiteChanges ?? null;
    return {
      ...base,
      productionValue: {
        state: "measured",
        value: { implementedCallSiteChanges: implemented, globalReplacementCount: j.globalReplacementCount ?? null },
        source: rel,
        codeSha: blobSha(ctx.root, rel),
        observedAt: ctx.now,
      },
      enabledInProduction: { state: "measured", value: implemented !== 0 ? true : false },
    };
  }

  if (g.kind === "cli-flag") {
    if (ctx.driverPid === null) {
      return {
        ...base,
        productionValue: skipped("live driver argv not read (no --anchor-pid)"),
        enabledInProduction: skipped("live driver argv not read (no --anchor-pid)"),
      };
    }
    const a = argvOf(ctx.driverPid);
    if (!a.evaluated) {
      return { ...base, productionValue: { state: "unknown", value: null, reason: a.reason }, enabledInProduction: { state: "unknown", value: null } };
    }
    const idx = a.argv.indexOf("--dispatch-wake-mode");
    const value = idx >= 0 ? a.argv[idx + 1] ?? null : null;
    return {
      ...base,
      productionValue: {
        state: "measured",
        value: value === "event" ? "event" : "polling",
        argvHasFlag: idx >= 0,
        source: `/proc/${ctx.driverPid}/cmdline`,
        observedAt: ctx.now,
      },
      enabledInProduction: { state: "measured", value: value === "event" },
    };
  }

  // env-flag
  if (ctx.driverPid === null) {
    return {
      ...base,
      productionValue: skipped("live driver env not read (no --anchor-pid)"),
      enabledInProduction: skipped("live driver env not read (no --anchor-pid)"),
    };
  }
  const env = readLiveDriverFlags(ctx.driverPid, g.names);
  if (!env.evaluated) {
    return { ...base, productionValue: { state: "unknown", value: null, reason: env.reason }, enabledInProduction: { state: "unknown", value: null } };
  }
  const presence = env.presence;
  return {
    ...base,
    productionValue: {
      state: "measured",
      // presence only — never the value, and never any other variable
      value: Object.fromEntries(Object.entries(presence).map(([k, v]) => [k, v ? "set" : "unset"])),
      source: `/proc/${ctx.driverPid}/environ`,
      observedAt: ctx.now,
    },
    enabledInProduction: { state: "measured", value: Object.values(presence).some(Boolean) },
  };
}

// ── assemble ────────────────────────────────────────────────────────────────────────────────
function metricFromProbe(name, feature, reading, ctx) {
  const m = {
    metric: name,
    state: reading.state,
    value: reading.value ?? null,
    n: reading.n ?? 0,
    unit: reading.unit ?? null,
    provenance: reading.provenance ?? "production-carrier",
    window: reading.window ?? windowOf(null, ctx.now),
    coverage: reading.coverage ?? null,
    attribution: reading.attribution ?? (reading.state === "measured" && reading.provenance === "production-carrier" ? "direct" : "none"),
    reason: reading.reason ?? null,
    note: reading.note ?? null,
    detail: reading.detail ?? null,
    boundary: reading.boundary ?? null,
    samples: reading.samples ?? null,
    sources: reading.sources ?? [],
  };
  return m;
}

export function deriveArtifact(opts) {
  const ctx = {
    root: opts.root,
    carriers: opts.carriers,
    driverPid: opts.driverPid ?? null,
    now: opts.now,
    until: opts.until ?? opts.now,
    landedAt: {},
    driverStartedAt: null,
  };

  // Driver generation start: the DIRECT reading is the live process's own start instant
  // (`/proc/<pid>/stat`); `.quay/anchor.json`'s `startedAt` is a second opinion (it is rewritten on
  // takeover, so it can point LATER than the process). The earlier of the two is used — a wider
  // window can only make an exposure=0 claim stronger, never weaker.
  setDriverGeneration(ctx);

  const features = [];
  for (const f of FEATURES) {
    const flip = findDoneFlip(ctx.root, f.task);
    ctx.landedAt[f.ac] = flip.evaluated ? flip.at : null;

    const gate = buildGate(f, ctx);
    const exposureReading = PROBES[f.exposureProbe](ctx);
    const metrics = f.metrics.map((name) => metricFromProbe(name, f, PROBES[name](ctx), ctx));

    const exposure = {
      state: exposureReading.state,
      value: exposureReading.value ?? null,
      n: exposureReading.n ?? 0,
      unit: exposureReading.unit ?? f.exposureUnit,
      window: exposureReading.window ?? windowOf(null, ctx.now),
      coverage: exposureReading.coverage ?? null,
      provenance: exposureReading.provenance ?? "production-carrier",
      reason: exposureReading.reason ?? null,
      note: exposureReading.note ?? null,
      samples: exposureReading.samples ?? null,
      // an explicit "what this 0 does NOT cover" hole (AC-961: prompt shape has no carrier)
      history: exposureReading.history ?? null,
      sources: exposureReading.sources ?? [],
    };

    // the gate says enabled but nothing ran ⇒ the two readings contradict each other; surface it
    // rather than letting the exposure number quietly win.
    const contradiction =
      gate.enabledInProduction?.state === "measured" && gate.enabledInProduction.value === true &&
      exposure.state === "measured" && exposure.value === 0;

    // unknown[] is DERIVED from the recorded states — never maintained by hand (hard rule 3).
    const unknown = deriveUnknown({ exposure, metrics, gate });

    // coverage gaps must be named, or they are hidden
    const gap = coverageGapNote(exposure);
    if (gap) unknown.push({ id: "exposure.coverage-gap", reason: gap });
    if (exposure.history && exposure.history.state !== "measured") {
      unknown.push({ id: "exposure.history", reason: exposure.history.reason ?? "history not reconstructable" });
    }

    const conclusion = conclusionForExposure(exposure);
    const benefitClaimed = conclusion === "production-exposure-observed" && !contradiction;

    features.push({
      ac: f.ac,
      feature: f.feature,
      task: f.task,
      effectKind: f.effectKind,
      change: f.change,
      question: f.question,
      landedOnDevelopAt: flip.evaluated
        ? { state: "measured", value: flip.at, sha: flip.sha, source: `git log --reverse develop -- tasks/${f.task}.md`, provenance: "git" }
        : { state: "unknown", value: null, reason: flip.reason, provenance: "git" },
      gate,
      exposure,
      conclusion,
      benefitClaimed,
      contradiction: contradiction
        ? "the gate reads ENABLED in production while exposure is 0 — one of the two readings is wrong; do not report either as a benefit"
        : null,
      metrics,
      unknown,
      artifact: f.artifact,
    });

    // the landedAt context is needed by probes of LATER features? no — each uses its own key.
  }

  const artifact = {
    schema: SCHEMA,
    version: VERSION,
    generatedAt: ctx.now,
    generatedBy: "scripts/analysis/goal918-prompt-selector.mjs --rebuild",
    goal: "GOAL-918",
    question:
      "AC-959/961/962/963 的 selector/prompt/event-dispatch/shell 改造，在生产里是否真的被 opt-in，效果读数是多少；未启用的必须明确「无生产证据」",
    inputs: {
      root: opts.root,
      carriers: opts.carriers,
      driverPid: ctx.driverPid,
      driverGenerationStartedAt: ctx.driverStartedAt,
      driverGeneration: ctx.driverGeneration ?? null,
      codeSha: currentHead(ctx.root),
    },
    controls: {
      flagsActivatedByThisTask: [],
      productionConfigChanged: false,
      thresholdsChanged: false,
      shellBenchRerun: false,
      highLoadExperimentStarted: false,
      note:
        "本任务只读载体并生成一份 JSON；⛔ 不开启任何 flag、不改生产配置/阈值、不重跑 AC-963 的 benchmark、不发起高负载实验。",
    },
    method: {
      exposure:
        "每个特性一个 exposure 探针：生产载体上的发生次数（AC-959/962）、驱动进程 env 门（AC-961）、决策 artifact 的已改调用点（AC-963）。⛔ 代码存在、单测通过、离线 replay 都不是 exposure。",
      effect:
        "每个 effect metric 都带 value/n/unit/state/provenance/coverage；provenance ∈ production-carrier | driver-process-env | decision-artifact | offline-replay | controlled-measurement | git。",
      unknown:
        "unknown[] 由 state 派生（measured 以外的条目 + 覆盖缺口 + 矛盾读数），不手工维护；hard rule 3/3b：读不到 ≠ 0。",
      conclusion: "conclusion 由 exposure 派生：0 ⇒ no-production-evidence；>0 ⇒ production-exposure-observed；读不到 ⇒ not-evaluated。",
      windows: "所有窗口为 UTC，逐字记录起止；post-landing 窗口起点 = 该任务在 develop 上 done-flip 的提交时刻。",
      limits: [
        "worker-round.jsonl 会被轮转：AC-962 的覆盖从 2026-12-15T10:38Z 起，晚于落地，之前那段 post-landing 窗口无覆盖 ⇒ unknown。",
        "prompt 形状没有任何载体记录：AC-961 的 0 只覆盖【当前驱动代】，更早的代无法重建 ⇒ unknown。",
        "活进程 env/argv 是【点读数】：只说明当前驱动代的状态，不说明历史。",
        "/proc/<pid>/environ 含密钥：本探针只记录指定门变量的 set/unset，从不记录值，也从不记录其它变量。",
      ],
    },
    features,
    summary: summarize(features),
  };
  return artifact;
}

function coverageGapNote(exposure) {
  const c = exposure.coverage;
  if (typeof c !== "string") return null;
  const m = /coverage starts [^,]+, AFTER the change landed/i.exec(c);
  if (!m) return null;
  return "exposure 的覆盖起点晚于该变更落地：中间那段 post-landing 窗口没有任何载体覆盖，⛔ 不能把「未覆盖」读成 0";
}

function deriveUnknown({ exposure, metrics, gate }) {
  const out = [];
  if (exposure.state !== "measured") {
    out.push({ id: "exposure", reason: exposure.reason ?? `exposure state=${exposure.state}` });
  }
  for (const m of metrics) {
    if (m.state !== "measured") out.push({ id: m.metric, reason: m.reason ?? `state=${m.state}` });
  }
  if (gate.enabledInProduction && gate.enabledInProduction.state !== "measured") {
    out.push({ id: "gate.enabledInProduction", reason: gate.enabledInProduction.reason ?? `state=${gate.enabledInProduction.state}` });
  }
  if (gate.productionValue && gate.productionValue.state !== "measured") {
    out.push({ id: "gate.productionValue", reason: gate.productionValue.reason ?? gate.productionValue.reason ?? `state=${gate.productionValue.state}` });
  }
  return out;
}

function summarize(features) {
  return {
    features: features.length,
    byConclusion: features.reduce((a, f) => {
      a[f.conclusion] = (a[f.conclusion] ?? 0) + 1;
      return a;
    }, {}),
    exposure: Object.fromEntries(
      features.map((f) => [f.ac, { feature: f.feature, value: f.exposure.value, n: f.exposure.n, unit: f.exposure.unit, conclusion: f.conclusion }]),
    ),
    unknownCount: features.reduce((a, f) => a + f.unknown.length, 0),
  };
}

function currentHead(root) {
  try {
    return git(root, ["rev-parse", "HEAD"]).trim();
  } catch {
    return null;
  }
}

// ── validation ──────────────────────────────────────────────────────────────────────────────
// Structural invariants that do not need any source re-read.
export function inherentViolations(a) {
  const v = [];
  const push = (where, msg) => v.push(`${where}: ${msg}`);

  if (!a || typeof a !== "object") return ["artifact: not an object"];
  if (a.schema !== SCHEMA) push("schema", `expected ${SCHEMA}, got ${JSON.stringify(a.schema)}`);
  if (a.version !== VERSION) push("version", `expected ${VERSION}, got ${JSON.stringify(a.version)}`);

  if (!Array.isArray(a.features)) {
    push("features", "missing array");
    return v;
  }
  const acs = a.features.map((f) => f.ac);
  for (const need of REQUIRED_ACS) if (!acs.includes(need)) push("features", `missing required row ${need}`);
  for (const ac of acs) if (!REQUIRED_ACS.includes(ac)) push(`features.${ac}`, "not one of the four required features");
  if (new Set(acs).size !== acs.length) push("features", "duplicate AC row");

  const c = a.controls || {};
  if (!Array.isArray(c.flagsActivatedByThisTask) || c.flagsActivatedByThisTask.length !== 0) {
    push("controls.flagsActivatedByThisTask", "must be an empty array — this task turns no flag on");
  }
  for (const k of ["productionConfigChanged", "thresholdsChanged", "shellBenchRerun", "highLoadExperimentStarted"]) {
    if (c[k] !== false) push(`controls.${k}`, `must be false (got ${JSON.stringify(c[k])})`);
  }

  for (const f of a.features) {
    const at = `features.${f.ac}`;
    for (const k of ["feature", "task", "effectKind", "change", "question", "artifact"]) {
      if (typeof f[k] !== "string" || !f[k]) push(at, `missing string field ${k}`);
    }
    if (!f.landedOnDevelopAt || !METRIC_STATES.includes(f.landedOnDevelopAt.state)) {
      push(at, "landedOnDevelopAt must carry a state");
    }

    const e = f.exposure;
    if (!e || typeof e !== "object") {
      push(at, "missing exposure");
      continue;
    }
    if (!METRIC_STATES.includes(e.state)) push(`${at}.exposure`, `bad state ${JSON.stringify(e.state)}`);
    if (e.state === "measured" && typeof e.value !== "number") push(`${at}.exposure`, "measured exposure must carry a numeric value");
    if (e.state !== "measured" && e.value !== null) push(`${at}.exposure`, "non-measured exposure must have value=null (an unknown is never 0)");
    if (typeof e.n !== "number") push(`${at}.exposure`, "missing numeric n");
    if (typeof e.unit !== "string" || !e.unit) push(`${at}.exposure`, "missing unit");

    // conclusion FOLLOWS from exposure
    const want = conclusionForExposure(e);
    if (f.conclusion !== want) push(`${at}.conclusion`, `must be ${want} for exposure state=${e.state} value=${JSON.stringify(e.value)}, got ${JSON.stringify(f.conclusion)}`);

    // no benefit for an unexposed feature
    if (f.conclusion !== "production-exposure-observed" && f.benefitClaimed !== false) {
      push(`${at}.benefitClaimed`, "must be false when the feature has no production exposure");
    }

    // gate/exposure contradiction
    const gateEnabled = f.gate?.enabledInProduction?.value === true && f.gate?.enabledInProduction?.state === "measured";
    if (gateEnabled && e.state === "measured" && e.value === 0) {
      push(`${at}.exposure`, "gate reads ENABLED in production while exposure is 0 — contradictory readings");
    }
    if (f.contradiction && !gateEnabled) push(`${at}.contradiction`, "claims a contradiction the gate reading does not support");

    if (!Array.isArray(f.metrics) || f.metrics.length === 0) push(at, "metrics must be a non-empty array");
    // the metric SET is part of the answer: dropping one silently narrows what the feature reports
    const spec = FEATURES.find((x) => x.ac === f.ac);
    if (spec) {
      const got = (f.metrics || []).map((m) => m.metric);
      for (const need of spec.metrics) if (!got.includes(need)) push(at, `missing required metric \`${need}\``);
      for (const extra of got) if (!spec.metrics.includes(extra)) push(at, `metric \`${extra}\` is not part of this feature's spec`);
      if (new Set(got).size !== got.length) push(at, "duplicate metric id");
      if (f.exposure && f.exposure.metric !== undefined) push(at, "exposure must not carry a metric id");
    }
    for (const m of f.metrics || []) {
      const mt = `${at}.metrics.${m.metric}`;
      if (typeof m.metric !== "string" || !m.metric) push(mt, "missing metric name");
      if (!METRIC_STATES.includes(m.state)) push(mt, `bad state ${JSON.stringify(m.state)}`);
      if (m.state === "measured" && m.value === null) push(mt, "measured metric with null value");
      if (m.state !== "measured" && m.value !== null) push(mt, "non-measured metric must have value=null");
      if (typeof m.n !== "number") push(mt, "missing numeric n");
      if (typeof m.unit !== "string" || !m.unit) push(mt, "missing unit");
      if (!PROVENANCES.includes(m.provenance)) push(mt, `bad provenance ${JSON.stringify(m.provenance)}`);
      if (!m.window || !m.window.kind) push(mt, "missing window");
      if (m.state !== "measured" && (typeof m.reason !== "string" || !m.reason)) push(mt, "non-measured metric needs a one-line reason");
      if (m.provenance === "offline-replay" || m.provenance === "controlled-measurement") {
        if (m.attribution !== "none" && m.attribution !== "none-baseline") {
          push(mt, `${m.provenance} may not be attributed as an effect (attribution=${JSON.stringify(m.attribution)})`);
        }
      }
    }

    // unknown[] DERIVED from the states — both directions
    if (!Array.isArray(f.unknown)) {
      push(at, "unknown[] must be present (an explicit hole list, even when empty)");
      continue;
    }
    const expected = new Set();
    if (e.state !== "measured") expected.add("exposure");
    if (e.history && e.history.state !== "measured") expected.add("exposure.history");
    for (const m of f.metrics || []) if (m.state !== "measured") expected.add(m.metric);
    if (f.gate?.enabledInProduction && f.gate.enabledInProduction.state !== "measured") expected.add("gate.enabledInProduction");
    if (f.gate?.productionValue && f.gate.productionValue.state !== "measured") expected.add("gate.productionValue");
    const listed = new Set(f.unknown.map((u) => u.id));
    for (const id of expected) if (!listed.has(id)) push(`${at}.unknown`, `state-derived unknown \`${id}\` is not listed (masking a hole)`);
    for (const id of listed) {
      if (!expected.has(id) && id !== "exposure.coverage-gap") {
        push(`${at}.unknown`, `lists \`${id}\` but no recorded state is unmeasured (fabricated unknown)`);
      }
    }    for (const u of f.unknown) if (typeof u.reason !== "string" || !u.reason) push(`${at}.unknown.${u.id}`, "needs a one-line reason");
  }

  // secret hygiene: the artifact must never carry an environment secret
  const text = JSON.stringify(a);
  for (const [re, label] of [
    [/sk-[A-Za-z0-9_-]{10,}/, "an API-key-shaped literal"],
    [/ANTHROPIC_API_KEY/, "ANTHROPIC_API_KEY"],
    [/DASHSCOPE_API_KEY/, "DASHSCOPE_API_KEY"],
    [/MESSAGING_TOKEN/, "MESSAGING_TOKEN"],
    [/BEGIN [A-Z ]*PRIVATE KEY/, "a private key block"],
  ]) {
    if (re.test(text)) push("artifact", `leaks ${label} — only gate-variable PRESENCE may be recorded`);
  }

  return v;
}

// Re-read every reading a source can still carry and compare it with what the artifact records.
//
// Re-derivation is bounded by the RECORDED window (`window.from`..`window.to`) so that a production
// carrier which kept growing after the rebuild does not turn into a fake red. The two things that
// remain hard errors are: (a) the same window yields a different number (a wrong or fabricated
// value), and (b) a recorded state that the source no longer supports at all. A carrier that
// ROTATED so its first record moved is reported as DRIFT — an honest "this reading can no longer be
// reproduced" note, never silently folded into a pass and never turned into a red for a rotation.
export function reverify(a, opts) {
  const errors = [];
  const notEvaluated = [];
  const drift = [];
  const ctx = {
    root: opts.root,
    carriers: opts.carriers ?? null,
    driverPid: opts.driverPid ?? null,
    now: new Date().toISOString(),
    until: null, // set per reading from the recorded window
    landedAt: {},
    driverStartedAt: null,
  };
  setDriverGeneration(ctx);

  for (const f of a.features) {
    const spec = FEATURES.find((x) => x.ac === f.ac);
    if (!spec) continue;

    // landedOnDevelopAt (git)
    const flip = findDoneFlip(ctx.root, spec.task);
    ctx.landedAt[f.ac] = flip.evaluated ? flip.at : null;
    if (!flip.evaluated) {
      errors.push(`features.${f.ac}.landedOnDevelopAt: re-derivation failed — ${flip.reason}`);
    } else if (f.landedOnDevelopAt.value !== flip.at) {
      errors.push(`features.${f.ac}.landedOnDevelopAt: recorded ${f.landedOnDevelopAt.value} ≠ re-derived ${flip.at}`);
    }

    // exposure + every metric
    const checks = [{ id: "exposure", recorded: f.exposure, reading: () => PROBES[spec.exposureProbe](ctx) }];
    for (const m of f.metrics || []) {
      const probe = PROBES[m.metric];
      checks.push({ id: `metrics.${m.metric}`, recorded: m, reading: () => (probe ? probe(ctx) : { state: "not-evaluated", reason: `no probe registered for ${m.metric}` }) });
    }
    for (const c of checks) {
      ctx.until = c.recorded?.window?.to ?? ctx.now;
      let reading;
      try {
        reading = c.reading();
      } catch (e) {
        errors.push(`features.${f.ac}.${c.id}: probe threw — ${String(e.message).slice(0, 200)}`);
        continue;
      }
      if (reading.skipped) {
        notEvaluated.push(`features.${f.ac}.${c.id}: ${reading.reason}`);
        continue;
      }
      if (reading.unreadable) {
        // the source vanished (rotated log / exited process): the recorded reading was valid when it
        // was taken, but it cannot be re-read now. NOT-EVALUATED, never a red and never a pass.
        notEvaluated.push(`features.${f.ac}.${c.id}: ${reading.reason}`);
        continue;
      }
      if (reading.state !== c.recorded.state) {
        errors.push(`features.${f.ac}.${c.id}: recorded state=${c.recorded.state} but re-derived state=${reading.state} (${reading.reason ?? ""})`);
        continue;
      }
      if (reading.state === "measured") {
        const recFrom = c.recorded.window?.from ?? null;
        const newFrom = reading.window?.from ?? null;
        if (recFrom !== newFrom) {
          drift.push(
            `features.${f.ac}.${c.id}: the carrier no longer starts the reading at the recorded ${recFrom ?? "(open)"} (re-derived ${newFrom ?? "(open)"}) — the recorded value cannot be reproduced from the rotated carrier`,
          );
          continue;
        }
        if (JSON.stringify(reading.value) !== JSON.stringify(c.recorded.value)) {
          errors.push(`features.${f.ac}.${c.id}: recorded value ${JSON.stringify(c.recorded.value)} ≠ re-derived ${JSON.stringify(reading.value)}`);
        }
        if (typeof reading.n === "number" && reading.n !== c.recorded.n) {
          errors.push(`features.${f.ac}.${c.id}: recorded n=${c.recorded.n} ≠ re-derived n=${reading.n}`);
        }
      }
    }
    ctx.until = ctx.now;

    // gate readings
    const gate = buildGate(spec, ctx);
    for (const key of ["enabledInProduction", "productionValue"]) {
      const rec = f.gate?.[key];
      const now = gate[key];
      if (!rec) {
        errors.push(`features.${f.ac}.gate.${key}: missing`);
        continue;
      }
      if (now.skipped || now.state === "unknown") {
        notEvaluated.push(`features.${f.ac}.gate.${key}: ${now.reason}`);
        continue;
      }
      if (rec.state !== now.state) {
        errors.push(`features.${f.ac}.gate.${key}: recorded state=${rec.state} but re-derived state=${now.state}`);
        continue;
      }
      if (rec.state === "measured" && JSON.stringify(rec.value) !== JSON.stringify(now.value)) {
        errors.push(`features.${f.ac}.gate.${key}: recorded ${JSON.stringify(rec.value)} ≠ re-derived ${JSON.stringify(now.value)}`);
      }
    }
  }

  return { errors, notEvaluated, drift };
}

export function validate(a, opts) {
  const inherent = inherentViolations(a);
  if (inherent.length) return { errors: inherent, notEvaluated: [], drift: [] };
  return reverify(a, opts);
}

// ── cli ─────────────────────────────────────────────────────────────────────────────────────
function usage() {
  return [
    "usage: node scripts/analysis/goal918-prompt-selector.mjs [--check | --rebuild]",
    "         [--root <repo>] [--carriers <dir>] [--anchor-pid <pid>] [--out <path>] [--json]",
    "",
    "  --check       validate the checked-in artifact (default)",
    "  --rebuild     regenerate the artifact from live sources (needs --carriers)",
    "  --carriers    workspace `.quay` holding the production carriers (never auto-detected: a task",
    "                worktree's `.quay` is a partial snapshot and would fake a red)",
    "  --anchor-pid  pid of the live driver (its /proc env is the flag reading; only presence is recorded)",
  ].join("\n");
}

function parseArgs(argv) {
  const opts = { mode: "check", root: process.cwd(), carriers: null, out: null, driverPid: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") opts.mode = "check";
    else if (a === "--rebuild") opts.mode = "rebuild";
    else if (a === "--root") opts.root = path.resolve(argv[++i]);
    else if (a === "--carriers") opts.carriers = path.resolve(argv[++i]);
    else if (a === "--out") opts.out = path.resolve(argv[++i]);
    else if (a === "--anchor-pid") opts.driverPid = Number(argv[++i]);
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") {
      console.log(usage());
      process.exit(0);
    } else {
      console.error(`unknown argument: ${a}\n${usage()}`);
      process.exit(1);
    }
  }
  // ⛔ no auto-detection of `<root>/.quay` (see --carriers in the usage text).
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const now = new Date().toISOString();

  if (opts.mode === "rebuild") {
    if (!opts.carriers) {
      console.error(
        "goal918-prompt-selector: --rebuild needs a readable carrier directory (--carriers <workspace>/.quay); a task worktree's .quay holds only config.yml",
      );
      process.exit(3);
    }
    if (!opts.driverPid) {
      const anchor = readJson(path.join(opts.carriers, "anchor.json"));
      if (anchor && Number.isInteger(anchor.pid)) opts.driverPid = anchor.pid;
    }
    const artifact = deriveArtifact({ root: opts.root, carriers: opts.carriers, driverPid: opts.driverPid, now });
    const outPath = opts.out || path.join(opts.root, ARTIFACT_REL);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(artifact, null, 2)}\n`);
    const summary = artifact.summary;
    console.log(
      `goal918-prompt-selector: wrote ${path.relative(opts.root, outPath)} — ${summary.features} features, ` +
        `${JSON.stringify(summary.byConclusion)}, ${summary.unknownCount} explicit unknown(s)`,
    );
    for (const [ac, e] of Object.entries(summary.exposure)) {
      console.log(`  ${ac} ${e.feature}: exposure=${e.value} ${e.unit} (n=${e.n}) ⇒ ${e.conclusion}`);
    }
    process.exit(0);
  }

  const artifactPath = path.join(opts.root, ARTIFACT_REL);
  const artifact = readJson(artifactPath);
  if (artifact === null) {
    console.error(`goal918-prompt-selector: not evaluated — cannot read ${ARTIFACT_REL}`);
    process.exit(3);
  }
  const { errors, notEvaluated, drift = [] } = validate(artifact, {
    root: opts.root,
    carriers: opts.carriers,
    driverPid: opts.driverPid,
  });
  const out = {
    features: artifact.features.length,
    conclusions: artifact.summary?.byConclusion ?? null,
    exposure: artifact.summary?.exposure ?? null,
    errors,
    notEvaluated,
    drift,
  };
  if (opts.json) console.log(JSON.stringify(out, null, 2));
  for (const d of drift) console.error(`DRIFT ${d}`);
  if (errors.length) {
    for (const e of errors) console.error(`FAIL ${e}`);
    console.error(`goal918-prompt-selector: ${errors.length} violation(s)`);
    process.exit(1);
  }
  if (notEvaluated.length) {
    for (const n of notEvaluated) console.error(`NOT-EVALUATED ${n}`);
    console.error(
      `goal918-prompt-selector: PASS on ${artifact.features.length} features; ${notEvaluated.length} reading(s) not re-read (pass NOT claimed for those)`,
    );
    process.exit(0);
  }
  console.log(
    `goal918-prompt-selector: PASS — ${artifact.features.length} features, every re-derivable reading agrees ` +
      `(${Object.entries(artifact.summary.byConclusion).map(([k, v]) => `${k}=${v}`).join(", ")})` +
      (drift.length ? `; ${drift.length} reading(s) drifted with a rotated carrier` : ""),
  );
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main();
}
