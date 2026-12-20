#!/usr/bin/env node
// GOAL-918 / AC-960 — EARLY-GATE NET BENEFIT (read-only instrument).
//
// ── WHAT IT ANSWERS ──────────────────────────────────────────────────────────────────────────────
// AC-960 landed a mechanism (`run_early_gate`, tasks/gap-early-gate-ratchet-import-boundary) that
// moves ONE machine-determinable verdict (the import-graph ratchet) earlier. Its own artifact says
// `conclusion: maintain` — "the mechanism lands, the default does not change on this evidence".
// This task asks a different question, and it is NOT answered by "the gate got faster":
//
//     early-gate 的净收益 = (提前发现避免的成本) − (每次调用的固定开销) − (误判/重试成本)
//
// and it must be answered per LAYER, because "early" means a different thing in each one:
//
//   L1 worker-premerge   `bash <worktree>/scripts/test.sh --for-task <id>` run by the WORKER before
//                        it exits. A red here means the fan-in round never starts.
//   L2 fan-in-scoped     the same argv, spawned by the mechanical fan-in's scoped-gate step, AFTER
//                        merge-develop / doc-check / build-dist have already been paid.
//   L3 full-suite        `bash scripts/test.sh` (local, CI, or the fan-in suite): the early verdict vs
//                        the SAME checker's verdict in run_static_checks, in the same invocation.
//
// ⛔ "git faster" is not the objective: a ms ledger on the critical path is NOT landed tasks/h. The
// `landedPerHour` reading is carried separately and is `unknown` — see netBenefit.landedPerHour.
//
// ── THE VOCABULARY IS FOUR-VALUED, NOT BOOLEAN (hard rules 3 / 3b) ───────────────────────────────
// Every reading is {state, value, unit, n, sourceRefs[], …} with state ∈
//   measured               value present, witnessed by a carrier/source of the required kind
//   no-production-evidence value is a ZERO produced by a probe that covered the WHOLE window
//                          (`coverage` says what covered it) ⇒ "zero occurrences" is a measurement
//   not-applicable         structurally there is nothing to execute (no arm exists)
//   unknown                no carrier can answer ⇒ value null + `reason`. ⛔ never guessed, never 0.
// `unknowns[]` is DERIVED from those states, so an unknown cannot be hidden by omission.
//
// ── WHAT IS PINNED, AND WHY THE CHECK CANNOT BE A TAUTOLOGY ──────────────────────────────────────
// `--check` re-derives, from the tree and (with `--carriers`) from the production carriers:
//   · the enablement surface   — call sites of run_early_gate in scripts/test.sh (count + line text),
//                                skip conditions, registry-derived early set (the SAME awk run_early_gate
//                                itself runs), the absence of a config knob, the fan-in argv.
//   · the runtime identity     — source vs dist: the registry path run_early_gate reads, the file
//                                scripts/test.sh sources, and the vendored CLI bundle that must NOT
//                                contain run_early_gate (a negative control on "the runtime is source").
//   · the carrier readings     — early-* rows in .quay/checker-cost.jsonl and the fan-in round costs,
//                                re-counted INSIDE the frozen window so later carrier growth cannot
//                                red the check (and so an earlier row cannot silently disappear from
//                                the accounting).
//   · the AC-960 conflict      — each item carries a predicate that is re-evaluated, not quoted.
// A reading whose carrier is gone (task worktrees are removable) is printed NOT-EVALUATED and does
// not red — ⛔ it is not silently reported as agreeing either.
//
// ── MEASUREMENT LIMITS (carried in method.limits, not hidden here) ───────────────────────────────
//  · Task worktrees keep their OWN `.quay/checker-cost.jsonl`; those rows vanish with the worktree.
//    ⇒ the worktree layer is a SNAPSHOT (coverage: partial), the main checkout is the durable carrier.
//  · `checker-cost.jsonl` has no run id ⇒ an early row and the final row of the same run can only be
//    paired by time proximity, and a paired gap is a REORDERING saving, not avoided work.
//  · `.quay/fan-in-step-trace.jsonl` has no verdict content ⇒ "the round was red" says nothing about
//    WHICH checker red; attributing a round to the early set needs a second carrier.
//
// Usage:
//   node scripts/analysis/goal918-early-gate.mjs --rebuild [--root <repo>] [--carriers <dir>]
//                                                    [--worktrees-dir <dir>] [--out <file>]
//   node scripts/analysis/goal918-early-gate.mjs --check   [--root <repo>] [--carriers <dir>]
//                                                    [--worktrees-dir <dir>] [--file <file>]
// Exit: 0 = every re-derivable reading agrees (NOT-EVALUATED items are printed, never counted as
//           agreement); 1 = a reading is missing / contradictory / disagrees; 2 = usage error.
//
// Leaf instrument: node builtins only (no repo import), same shape as the sibling
// goal918-exposure-audit.mjs. ADR-007: it is a read-only leaf, so its L_D/L_G reading is declared
// still-dark in the task body rather than claimed.

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");

const STATES = ["measured", "no-production-evidence", "not-applicable", "unknown"];

// ── args ────────────────────────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--rebuild" || a === "--check") out.mode = a.slice(2);
    else if (a === "--help" || a === "-h") out.help = true;
    else if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) return { error: `--${k} needs a value` };
      out[k] = v;
      i++;
    } else out._.push(a);
  }
  return out;
}

// ── small helpers ──────────────────────────────────────────────────────────────────────────────
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const read = (p) => readFileSync(p, "utf8");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const T = (s) => {
  const v = Date.parse(s);
  if (Number.isNaN(v)) throw new Error(`unparseable timestamp: ${s}`);
  return v;
};
const inWindow = (at, lo, hi) => {
  const t = Date.parse(at);
  return !Number.isNaN(t) && t >= T(lo) && t <= T(hi);
};
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantile = (xs, q) => (xs.length ? xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] : null);
const rel = (root, p) => path.relative(root, p).split(path.sep).join("/");
// A sourceRef source must be readable as-is: a path OUTSIDE the root (the main checkout's .quay, the
// worktree root) is reported absolute rather than as a `../..` chain nobody can resolve.
const refPath = (root, p) => {
  const r = rel(root, p);
  return r.startsWith("..") ? p : r;
};

function git(root, args) {
  try {
    return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    return { error: (e.stderr || e.message || "").toString().trim() };
  }
}

function jsonl(file) {
  if (!existsSync(file)) return { rows: [], error: `absent: ${file}` };
  const rows = [];
  let bad = 0;
  for (const line of read(file).split("\n")) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      bad++;
    }
  }
  return { rows, bad };
}

// ── four-state reading constructors ────────────────────────────────────────────────────────────
const measured = (value, unit, n, sourceRefs, extra = {}) => ({ state: "measured", value, unit, n, sourceRefs, ...extra });
const zeroEvidence = (unit, n, sourceRefs, coverage, extra = {}) => ({
  state: "no-production-evidence",
  value: 0,
  unit,
  n,
  sourceRefs,
  coverage,
  ...extra,
});
const notApplicable = (reason, sourceRefs = []) => ({ state: "not-applicable", value: null, unit: null, n: null, reason, sourceRefs });
const unknown = (reason, sourceRefs = [], extra = {}) => ({ state: "unknown", value: null, unit: null, n: null, reason, sourceRefs, ...extra });

// ══════════════════════════════════════════════════════════════════════════════════════════════
// ENABLEMENT SURFACE — where the early gate is actually entered, and what gates it
// ══════════════════════════════════════════════════════════════════════════════════════════════
const CALL_SITE_PATTERNS = [
  {
    id: "full-suite-entry",
    // run_selected's entry: the fold-onto-an-existing-line call. Before the suite lock queue.
    re: /^\s*check_group_declarations;\s*run_early_gate\s*$/,
    mode: "default full suite / --group <g> (no explicit files)",
    precedes: "suite single-flight lock queue, resource gate, build, run_static_checks, node --test",
    layer: "L3",
  },
  {
    id: "for-task-scoped",
    // The --for-task branch. ⚠️ AFTER select-tests-for-touches.ts, i.e. test selection is already paid.
    re: /^\s*run_early_gate;\s*run_scoped_static_checks\s+"\$\{task_id\}"/,
    mode: "--for-task <id> / --scoped <id> (worker pre-merge AND fan-in scoped gate)",
    precedes: "run_scoped_static_checks, the selected test run",
    layer: "L1+L2",
  },
];

function readEnablement(root) {
  const testSh = path.join(root, "scripts/test.sh");
  const gateTs = path.join(root, "plugin/scripts/runner-static-gate.ts");
  const costLib = path.join(root, "plugin/scripts/checker-cost-lib.sh");
  const cfg = path.join(root, ".quay/config.yml");
  const ci = path.join(root, ".github/workflows/ci.yml");
  for (const f of [testSh, gateTs, costLib]) if (!existsSync(f)) throw new Error(`missing ${f}`);

  const testShText = read(testSh);
  const gateText = read(gateTs);
  const lines = testShText.split("\n");

  const callSites = [];
  for (const p of CALL_SITE_PATTERNS) {
    const hits = [];
    lines.forEach((l, i) => {
      if (p.re.test(l)) hits.push({ line: i + 1, text: l.trim() });
    });
    callSites.push({
      id: p.id,
      file: rel(root, testSh),
      mode: p.mode,
      precedes: p.precedes,
      layer: p.layer,
      occurrences: hits.length,
      observedAt: hits.map((h) => h.line),
      lines: hits.map((h) => h.text),
      state: hits.length > 0 ? "measured" : "no-production-evidence",
      value: hits.length,
      unit: "call sites",
      n: hits.length,
      sourceRefs: [{ kind: "code", source: rel(root, testSh), query: `match ${p.re}`, observedAt: iso(Date.now()) }],
    });
  }

  // Skip conditions are the ONLY ways the early gate is bypassed from inside test.sh.
  // ⚠️ Match the VARIABLE NAME inside the branch, not a reconstruction of the whole test: the first
  // version of this predicate required `}` immediately before `= "1"` and silently reported 0 for a
  // branch that demonstrably exists (hard rule 2's zero-count discipline: a zero must be checked
  // against a sample known to be true — `${QUAY_TEST_NESTED:-}` has a `"` between `}` and `=`).
  const gateBody = gateText.split("\n").slice(gateText.split("\n").findIndex((l) => /^run_early_gate\(\)/.test(l)));
  const gateBodyText = gateBody.join("\n");
  const skipPatterns = [
    { id: "nested-same-root", re: /QUAY_TEST_NESTED\b/, text: "QUAY_TEST_NESTED=1 with QUAY_TEST_NESTED_ROOT == repo_root" },
    { id: "skip-static-checks", re: /QUAY_TEST_SKIP_STATIC_CHECKS\b/, text: "QUAY_TEST_SKIP_STATIC_CHECKS=1" },
  ];
  const skips = skipPatterns.map((s) => {
    const hit = s.re.test(gateBodyText);
    return {
      id: s.id,
      text: s.text,
      state: hit ? "measured" : "no-production-evidence",
      value: hit ? 1 : 0,
      unit: "skip conditions",
      n: hit ? 1 : 0,
      sourceRefs: [{ kind: "code", source: rel(root, gateTs), query: `run_early_gate body matches ${s.re}`, observedAt: iso(Date.now()) }],
    };
  });

  // The early SET: the SAME awk run_early_gate itself runs. ⛔ Not a hand list.
  const awk = `awk '/^[ \\t]*# @early-gate([ \\t]|$)/ { want = 1; next } /^[ \\t]*run_checker[ \\t]+"/ { if (want) { print; want = 0 } }' ${gateTs}`;
  let awkOut = "";
  try {
    awkOut = execFileSync("bash", ["-c", awk], { encoding: "utf8" });
  } catch (e) {
    awkOut = "";
  }
  const earlyNames = awkOut
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = /run_checker\s+"([^"]+)"/.exec(l);
      return m ? m[1] : null;
    })
    .filter(Boolean);
  const markerCount = gateText.split("\n").filter((l) => /^\s*# @early-gate(\s|$)/.test(l)).length;

  // Bypass modes: dispatch branches that reach `run_static_checks` WITHOUT passing the early gate.
  // The distinction is POSITIONAL (hard rule 2): the call site inside run_selected() is preceded by
  // the early gate at that function's entry; the ones in the dispatch branches are not.
  const rsStart = lines.findIndex((l) => /^run_selected\(\)\s*\{/.test(l));
  const rsEnd = rsStart >= 0 ? lines.findIndex((l, i) => i > rsStart && /^\}\s*$/.test(l)) : -1;
  const staticCallSites = lines
    .map((l, i) => ({ line: i + 1, text: l.trim() }))
    .filter((x) => /^\s*run_static_checks\s*$/.test(x.text))
    .map((x) => ({ ...x, insideRunSelected: rsStart >= 0 && rsEnd > rsStart && x.line > rsStart + 1 && x.line < rsEnd + 1 }));
  const bypassSites = staticCallSites.filter((x) => !x.insideRunSelected);

  // A config knob would be a `loop.*` key (or any key) naming the early gate.
  const cfgText = existsSync(cfg) ? read(cfg) : "";
  const cfgKnob = cfgText
    .split("\n")
    .map((l, i) => ({ line: i + 1, text: l.trim() }))
    .filter((x) => !/^\s*#/.test(x.text) && /early/i.test(x.text));

  const scopedCmd = /^\s*scoped_command\s*:\s*(.+)$/m.exec(cfgText);
  const suiteRunner = /^\s*suite_runner\s*:\s*(.+)$/m.exec(cfgText);

  const ciText = existsSync(ci) ? read(ci) : "";
  const ciCall = ciText.split("\n").findIndex((l) => /bash scripts\/test\.sh/.test(l) && !/^\s*#/.test(l));

  return {
    runtime: runtimeIdentity(root, { testSh, gateTs, gateText }),
    callSites,
    callSiteTotal: measured(
      callSites.reduce((a, c) => a + c.occurrences, 0),
      "call sites",
      callSites.length,
      [{ kind: "code", source: rel(root, testSh), query: "count of run_early_gate call sites", observedAt: iso(Date.now()) }],
    ),
    skipConditions: skips,
    skipConditionCount: measured(
      skips.reduce((a, s) => a + s.value, 0),
      "skip conditions",
      skips.length,
      [{ kind: "code", source: rel(root, gateTs), query: "run_early_gate early-return branches", observedAt: iso(Date.now()) }],
    ),
    earlySet: measured(earlyNames, "checker names", markerCount, [
      { kind: "code", source: rel(root, gateTs), query: awk, observedAt: iso(Date.now()) },
    ]),
    emptySetIsNotPass: (() => {
      const hit = /an empty early set is NOT a pass/.test(gateText);
      return measured(hit ? 1 : 0, "fail-closed branches", 1, [{ kind: "code", source: rel(root, gateTs), query: "EARLY_GATE_FAILED empty-set branch", observedAt: iso(Date.now()) }]);
    })(),
    bypassModes: measured(
      bypassSites.map((x) => `scripts/test.sh:${x.line} run_static_checks reached without passing run_early_gate`),
      "dispatch branches",
      bypassSites.length,
      [{ kind: "code", source: rel(root, testSh), query: "^\\s*run_static_checks\\s*$ outside run_selected()", observedAt: iso(Date.now()) }],
    ),
    fullGateInsideRunSelected: measured(
      staticCallSites.filter((x) => x.insideRunSelected).length,
      "call sites",
      staticCallSites.length,
      [{ kind: "code", source: rel(root, testSh), query: "^\\s*run_static_checks\\s*$ inside run_selected()", observedAt: iso(Date.now()) }],
    ),
    configKnob: zeroEvidence(
      "keys",
      cfgText ? 1 : 0,
      [{ kind: "config", source: rel(root, cfg), query: "non-comment line matching /early/i", observedAt: iso(Date.now()) }],
      cfgText ? "the whole .quay/config.yml was scanned; a key naming the early gate would have matched" : ".quay/config.yml absent — the probe could not run",
    ),
    configKnobDetail: measured(cfgKnob.length, "matching keys", cfgText ? 1 : 0, [{ kind: "config", source: rel(root, cfg), query: "non-comment /early/i lines", observedAt: iso(Date.now()) }]),
    fanInPath: measured(
      {
        scopedCommand: scopedCmd ? scopedCmd[1].trim() : null,
        suiteRunner: suiteRunner ? suiteRunner[1].trim() : null,
        note: "the fan-in scoped gate is the SAME argv as the worker pre-merge gate; {worktree} makes it run IN the task worktree, so its early-* cost rows land in <worktree>/.quay, not the main carrier",
      },
      null,
      scopedCmd ? 1 : 0,
      [{ kind: "config", source: rel(root, cfg), query: "loop.scoped_command / loop.suite_runner", observedAt: iso(Date.now()) }],
    ),
    ciPath: {
      state: ciCall >= 0 ? "measured" : "no-production-evidence",
      value: ciCall >= 0 ? ciText.split("\n")[ciCall].trim() : null,
      unit: null,
      n: ciCall >= 0 ? 1 : 0,
      sourceRefs: [{ kind: "code", source: rel(root, ci), query: "non-comment line matching /bash scripts\\/test\\.sh/", observedAt: iso(Date.now()) }],
    },
  };
}

// ── dist vs source: which ARTIFACT the early gate's logic is read from ─────────────────────────
function runtimeIdentity(root, { testSh, gateTs, gateText }) {
  const vendor = path.join(root, "plugin/vendor/quay/dist/quay.js");
  const vendorNative = path.join(root, "plugin/vendor/quay-native/dist/quay-native.js");
  const scriptsDist = path.join(root, "plugin/scripts/dist");

  // (a) the registry path run_early_gate reads
  const regLine = gateText.split("\n").find((l) => /_reg="\$\{repo_root\}\/plugin\/scripts\/runner-static-gate\.ts"/.test(l));
  // (b) test.sh sources the .ts (bash does not care about the extension)
  const sourced = read(testSh).split("\n").find((l) => /^\s*(source|\.)\s+.*runner-static-gate\.ts/.test(l));
  // (c) the vendored CLI bundles must NOT carry run_early_gate (negative control)
  const vendorHas = existsSync(vendor) ? /run_early_gate/.test(read(vendor)) : null;
  const vendorNativeHas = existsSync(vendorNative) ? /run_early_gate/.test(read(vendorNative)) : null;

  const readers = [
    { id: "run_early_gate.registry", hit: Boolean(regLine), text: regLine ? regLine.trim() : null },
    { id: "test.sh.sources", hit: Boolean(sourced), text: sourced ? sourced.trim() : null },
  ];
  const sourceChecksPass = readers.every((r) => r.hit);
  const vendorClean = vendorHas === false && vendorNativeHas !== true;
  const distDirAbsent = !existsSync(scriptsDist);

  const verdict = sourceChecksPass && vendorClean ? "source" : "unknown";

  return {
    state: verdict === "source" ? "measured" : "unknown",
    value: verdict,
    unit: "artifact kind",
    n: readers.length + 2,
    readers,
    sourceSha256: {
      "scripts/test.sh": sha256(read(testSh)),
      "plugin/scripts/runner-static-gate.ts": sha256(read(gateTs)),
      "plugin/scripts/checker-cost-lib.sh": existsSync(path.join(root, "plugin/scripts/checker-cost-lib.sh"))
        ? sha256(read(path.join(root, "plugin/scripts/checker-cost-lib.sh")))
        : null,
    },
    negativeControl: {
      vendoredBundle: existsSync(vendor) ? rel(root, vendor) : null,
      vendoredBundleSha256: existsSync(vendor) ? sha256(read(vendor)) : null,
      vendoredBundleContainsRunEarlyGate: vendorHas,
      vendoredNativeContainsRunEarlyGate: vendorNativeHas,
      pluginScriptsDistPresent: !distDirAbsent,
      why: "if the early gate were executed from a built bundle, run_early_gate would appear in one of the vendored dist files, or plugin/scripts/dist would hold a compiled runner; neither is true, so the runtime is the checked-in source",
    },
    reason: verdict === "source" ? undefined : "the source/dist determination could not be completed (a reader is absent)",
    sourceRefs: [
      { kind: "code", source: "scripts/test.sh", query: "source … runner-static-gate.ts", observedAt: iso(Date.now()) },
      { kind: "code", source: "plugin/scripts/runner-static-gate.ts", query: '_reg="${repo_root}/plugin/scripts/runner-static-gate.ts"', observedAt: iso(Date.now()) },
      { kind: "dist", source: rel(root, vendor), query: "/run_early_gate/ (must be absent)", observedAt: iso(Date.now()) },
    ],
  };
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// CARRIER READINGS
// ══════════════════════════════════════════════════════════════════════════════════════════════
function earlyRowsFromCost(costFile, lo, hi) {
  const { rows, error } = jsonl(costFile);
  const early = rows.filter((r) => typeof r.name === "string" && r.name.startsWith("early-") && inWindow(r.at || "", lo, hi));
  const final = rows.filter((r) => typeof r.name === "string" && !r.name.startsWith("early-") && inWindow(r.at || "", lo, hi));
  return { early, final, error };
}

function readMainCarrier(carriersDir, lo, hi) {
  const costFile = path.join(carriersDir, "checker-cost.jsonl");
  const { early, final, error } = earlyRowsFromCost(costFile, lo, hi);
  const importFinal = final.filter((r) => r.name === "import-graph-check");

  // Pair an early row with the SAME checker's final row in the same run by time proximity. Used ONLY
  // as the L3 reordering bracket — a pair gap is what the early verdict bought in wall time, not work.
  const pairs = [];
  for (const e of early) {
    const base = e.name.replace(/^early-/, "");
    const cand = importFinal
      .filter((f) => f.name === base && Date.parse(f.at) >= Date.parse(e.at))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
    if (cand) pairs.push({ checker: base, earlyAt: e.at, finalAt: cand.at, gapMs: Date.parse(cand.at) - Date.parse(e.at), earlyMs: e.ms, finalMs: cand.ms });
  }

  return {
    file: costFile,
    error,
    earlyRows: early.map((r) => ({ name: r.name, ms: r.ms, at: r.at, verdict: r.verdict })),
    earlyMs: early.map((r) => r.ms),
    verdicts: early.reduce((a, r) => ((a[r.verdict] = (a[r.verdict] || 0) + 1), a), {}),
    finalImportRows: importFinal.length,
    pairs,
  };
}

function readWorktreeSnapshot(worktreesDir, lo, hi, mainRowKeys = new Set()) {
  if (!existsSync(worktreesDir)) return { scannedDir: worktreesDir, dirs: 0, carriers: 0, rows: [], absent: true };
  const dirs = readdirSync(worktreesDir).filter((d) => {
    try {
      return statSync(path.join(worktreesDir, d)).isDirectory();
    } catch {
      return false;
    }
  });
  const rows = [];
  let carriers = 0;
  let copies = 0;
  for (const d of dirs) {
    const f = path.join(worktreesDir, d, ".quay/checker-cost.jsonl");
    if (!existsSync(f)) continue;
    carriers++;
    const { early } = earlyRowsFromCost(f, lo, hi);
    for (const r of early) {
      // A worktree's .quay is a COPY of the main one refreshed by the suite launcher
      // (refresh-worktree-quay.sh). A row that is byte-identical to a main-carrier row is that
      // copy, not an independent invocation — counting it would double every main-checkout run
      // and would make the artifact "grow" when a live worktree refreshes. ⛔ Not a guess: the
      // identity is (name, at, ms) exactly.
      const key = `${r.name}|${r.at}|${r.ms}`;
      if (mainRowKeys.has(key)) {
        copies++;
        continue;
      }
      rows.push({ task: d, name: r.name, ms: r.ms, at: r.at, verdict: r.verdict, carrier: f });
    }
  }
  rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { scannedDir: worktreesDir, dirs: dirs.length, carriers, rows, copiesFromMain: copies, absent: false };
}

function readFanInRounds(traceFile, lo, hi) {
  const { rows, error } = jsonl(traceFile);
  const rounds = [];
  let cur = null;
  for (const d of rows) {
    if (!inWindow(d.ts || "", lo, hi)) continue;
    if (d.event === "step-begin" && d.step === "merge-develop") {
      if (cur) rounds.push(cur);
      cur = { task: d.task, runId: d.runId, begin: d.ts, steps: [] };
    }
    if (cur && d.event === "step-end") cur.steps.push({ step: d.step, ok: d.ok, ms: d.durationMs || 0, ts: d.ts });
  }
  if (cur) rounds.push(cur);
  const cost = (r) => r.steps.reduce((a, s) => a + (s.ms || 0), 0);
  const red = rounds.filter((r) => r.steps.some((s) => s.ok === false));
  const redReal = red.filter((r) => cost(r) >= 1000);
  const costs = redReal.map(cost);
  // The suite portion of a red round = what a genuine red caught at the scoped gate would prevent
  // (the merge/doc-check/build before it are already paid in both arms).
  const suiteMs = redReal
    .map((r) => r.steps.filter((s) => s.step === "suite-end").reduce((a, s) => a + (s.ms || 0), 0))
    .filter((ms) => ms > 0);
  return {
    file: traceFile,
    error,
    rounds: rounds.length,
    roundTasks: rounds.map((r) => r.task),
    red: red.length,
    redAbortedBeforeWork: red.length - redReal.length,
    redReal: redReal.length,
    redCostsMs: costs,
    medianRedRoundMs: median(costs),
    p75RedRoundMs: quantile(costs, 0.75),
    medianRedSuiteMs: suiteMs.length ? median(suiteMs) : null,
    redSuiteSamples: suiteMs.length,
    allRoundTasks: rounds.map((r) => r.task),
    // A fan-in scoped-gate step-end is the only carrier event that identifies a worktree early-* row
    // as the fan-in's OWN scoped gate (L2) rather than the worker's pre-merge run (L1).
    scopedGateEnds: rounds
      .map((r) => ({ task: r.task, round: { task: r.task, begin: r.begin }, ts: r.steps.filter((s) => s.step === "scoped-gate").map((s) => s.ts).pop() || null }))
      .filter((x) => x.ts),
    rounds_red_detail: redReal.map((r) => ({ task: r.task, begin: r.begin, totalMs: cost(r), failedSteps: r.steps.filter((s) => s.ok === false).map((s) => s.step) })),
  };
}

// ── the scoped tier's selection for ONE task (the instrument itself, not a hand list) ──────────
//
// ⚠️ Which BODY? The red is a past event; the walking tree's task file may have been edited since
// (this task's WAS: the last edit is 2026-12-14T07:23Z, after the 02:45Z red). Reading today's body
// would answer a different question. So the Touches section is taken from the last commit that
// touched the file at/before the red, and fed to the selector's OWN `--touches` mode — ⛔ not a
// re-implementation of the selection rule.
function touchesAt(root, task, atIso) {
  const file = `tasks/${task}.md`;
  const hist = git(root, ["log", "-1", "--format=%H", `--before=${atIso}`, "--", file]);
  const sha = typeof hist === "string" ? hist.trim() : "";
  let body = null;
  let source = null;
  if (sha) {
    const b = git(root, ["show", `${sha}:${file}`]);
    if (typeof b === "string") {
      body = b;
      source = { commit: sha.slice(0, 9), ref: `${sha.slice(0, 9)}:${file}`, when: "as of the red" };
    }
  }
  if (body === null) {
    const p = path.join(root, file);
    if (!existsSync(p)) return null;
    body = read(p);
    source = { commit: null, ref: file, when: "working tree (no history found before the red)" };
  }
  const m = /^## Touches\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(body);
  if (!m) return { touches: [], source };
  const touches = m[1]
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+/.test(l))
    .map((l) => l.replace(/^[-*]\s+/, "").replace(/\s*\((new|modified)\)\s*$/i, "").trim())
    .filter((l) => l && !l.startsWith("(")); // a placeholder line is not a path
  return { touches, source };
}

function selectScopedCheckers(root, task, earlyNames, atIso) {
  const sel = path.join(root, "plugin/scripts/select-static-checks-for-touches.ts");
  if (!existsSync(sel)) return { result: "not-evaluable", reason: "selector absent from this tree", selected: null, beforeEarly: null };
  const t = touchesAt(root, task, atIso);
  if (!t) return { result: "not-evaluable", reason: "task file absent from this tree", selected: null, beforeEarly: null };
  if (!t.touches.length) return { result: "not-evaluable", reason: "no Touches entries in the body at the red", selected: null, beforeEarly: null };
  let out = "";
  try {
    out = execFileSync("node", ["--no-warnings", "--experimental-strip-types", sel, "--root", root, "--touches", t.touches.join(","), "--names"], {
      encoding: "utf8",
    });
  } catch (e) {
    out = (e.stdout || "").toString();
  }
  const selected = out
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("run_checker") && !l.includes(":"));
  const idx = selected.findIndex((n) => earlyNames.includes(n));
  return {
    result: idx >= 0 ? "selected" : "not-selected",
    selected,
    beforeEarly: idx >= 0 ? selected.slice(0, idx) : [],
    earlyIndex: idx,
    touches: t.touches,
    touchesSource: t.source,
    command: `node --experimental-strip-types plugin/scripts/select-static-checks-for-touches.ts --root . --touches "${t.touches.join(",")}" --names`,
  };
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// AC-960 CONFLICT — the maintain disposition vs what the code actually does
// ══════════════════════════════════════════════════════════════════════════════════════════════
const LANDING_COMMIT = "6cd92512838079612396cbf21057cb27e8966f23"; // earliest commit carrying '# @early-gate'
const FOLLOWUP_COMMIT = "6c798e16e"; // "a legal early-gate skip is not-evaluated, not Infinityms"

function readAc960Conflict(root, enablement) {
  const replay = path.join(root, "docs/analysis/early-gate-replay.json");
  const ac960Task = path.join(root, "tasks/gap-early-gate-ratchet-import-boundary.md");
  const replayJson = existsSync(replay) ? JSON.parse(read(replay)) : null;
  const taskText = existsSync(ac960Task) ? read(ac960Task) : "";

  const docConclusion = replayJson?.failureDetection?.conclusion ?? null;
  const docReason = replayJson?.failureDetection?.conclusionReason ?? null;

  const ac960Clause = /未达到则结论必须为 maintain 且不得切换生产默认/.test(taskText);
  const ac960SampleFloor = /无足够样本则 maintain/.test(taskText);

  const landingFiles = git(root, ["show", "--name-only", "--format=%H %cI", LANDING_COMMIT]);
  const landingWiredTestSh = typeof landingFiles === "string" && /(^|\n)scripts\/test\.sh(\n|$)/.test(landingFiles);
  const landingDate = typeof landingFiles === "string" ? (landingFiles.split("\n")[0] || "").split(" ")[1] || null : null;

  const cs = Object.fromEntries(enablement.callSites.map((c) => [c.id, c]));
  const defaultPathOn = cs["full-suite-entry"]?.occurrences > 0;
  const hasKnob = enablement.configKnobDetail.value > 0;

  const items = [
    {
      id: "C1-doc-conclusion",
      claim: "AC-960's artifact records conclusion=maintain",
      source: "docs/analysis/early-gate-replay.json",
      predicate: "failureDetection.conclusion === 'maintain'",
      reading: docConclusion,
      status: docConclusion === "maintain" ? "confirmed" : "contradicted",
      relation: docConclusion === "maintain" ? "agrees-with-doc" : "n-a",
      sourceRefs: [{ kind: "artifact", source: rel(root, replay), query: ".failureDetection.conclusion", observedAt: iso(Date.now()) }],
    },
    {
      id: "C2-doc-reason",
      claim: "the disposition names 'the mechanism lands, the default does not change'",
      source: "docs/analysis/early-gate-replay.json",
      predicate: "conclusionReason contains /the default does not change/",
      reading: docReason,
      status: typeof docReason === "string" && /the default does not change/.test(docReason) ? "confirmed" : "contradicted",
      relation: typeof docReason === "string" && /the default does not change/.test(docReason) ? "agrees-with-doc" : "n-a",
      sourceRefs: [{ kind: "artifact", source: rel(root, replay), query: ".failureDetection.conclusionReason", observedAt: iso(Date.now()) }],
    },
    {
      id: "C3-code-default-path",
      claim: "run_early_gate is entered unconditionally on the default full-suite path",
      source: "scripts/test.sh",
      predicate: "run_selected's entry calls run_early_gate with no condition",
      reading: cs["full-suite-entry"]?.occurrences > 0 ? `run_early_gate called at ${cs["full-suite-entry"].lines.join(" | ")}` : "absent",
      status: defaultPathOn ? "confirmed" : "contradicted",
      relation: defaultPathOn ? "contradicts-doc" : "agrees-with-doc",
      sourceRefs: [{ kind: "code", source: "scripts/test.sh", query: "^\\s*check_group_declarations;\\s*run_early_gate", observedAt: iso(Date.now()) }],
    },
    {
      id: "C4-no-switch",
      claim: "a configuration switch exists that could have left the default 'unchanged'",
      source: ".quay/config.yml",
      predicate: "a non-comment key matching /early/i exists",
      reading: hasKnob
        ? `${enablement.configKnobDetail.value} key(s)`
        : `0 config keys; the only in-code bypasses are ${enablement.skipConditions.map((s) => s.text).join(" and ")}`,
      status: hasKnob ? "contradicted" : "confirmed",
      relation: hasKnob ? "agrees-with-doc" : "contradicts-doc",
      sourceRefs: [
        { kind: "config", source: ".quay/config.yml", query: "non-comment /early/i", observedAt: iso(Date.now()) },
        { kind: "code", source: "plugin/scripts/runner-static-gate.ts", query: "run_early_gate early-return branches", observedAt: iso(Date.now()) },
      ],
    },
    {
      id: "C5-same-commit",
      claim: "the SAME commit that recorded maintain also wired the default",
      source: LANDING_COMMIT,
      predicate: `git show --name-only ${LANDING_COMMIT} lists scripts/test.sh`,
      reading: landingWiredTestSh ? "scripts/test.sh is in that commit" : "scripts/test.sh not in that commit",
      status: landingWiredTestSh ? "confirmed" : "contradicted",
      relation: landingWiredTestSh ? "contradicts-doc" : "agrees-with-doc",
      sourceRefs: [{ kind: "git", source: LANDING_COMMIT, query: "git show --name-only", observedAt: iso(Date.now()) }],
    },
    {
      id: "C6-ac960-clause",
      claim: "AC-960's own text forbids switching the production default under maintain",
      source: "tasks/gap-early-gate-ratchet-import-boundary.md",
      predicate: "body contains '未达到则结论必须为 maintain 且不得切换生产默认'",
      reading: ac960Clause ? "clause present" : "clause absent",
      status: ac960Clause ? "confirmed" : "contradicted",
      relation: "n-a",
      sourceRefs: [{ kind: "task", source: "tasks/gap-early-gate-ratchet-import-boundary.md", query: "verbatim clause", observedAt: iso(Date.now()) }],
    },
    {
      id: "C7-sample-floor",
      claim: "the maintain disposition rests on the task body's 'no enough samples ⇒ maintain' rule",
      source: "tasks/gap-early-gate-ratchet-import-boundary.md",
      predicate: "body contains '无足够样本则 maintain'",
      reading: ac960SampleFloor ? "clause present" : "clause absent",
      status: ac960SampleFloor ? "confirmed" : "contradicted",
      relation: "n-a",
      sourceRefs: [{ kind: "task", source: "tasks/gap-early-gate-ratchet-import-boundary.md", query: "verbatim clause", observedAt: iso(Date.now()) }],
    },
    {
      id: "C8-intent",
      claim: "whether 'maintain' was MEANT to cover the wiring decision (as opposed to only the metric claim)",
      source: "no carrier",
      predicate: "a recorded decision by a human/manager about the default",
      reading: null,
      status: "unknown",
      relation: "unknown",
      reason: "no carrier records who decided the default; the commit message and the artifact state contradictory things, and neither is a decision record",
      sourceRefs: [],
    },
  ];

  // ⛔ status says whether the PREDICATE holds; relation says what the item does to the doc claim.
  // Conflating the two is how the first version of this checker reported "no conflict found" while
  // every one of its own items pointed the other way.
  const contradictions = items.filter((i) => i.relation === "contradicts-doc").map((i) => i.id);
  const agrees = items.filter((i) => i.relation === "agrees-with-doc").map((i) => i.id);
  return {
    items,
    contradictionCount: measured(contradictions.length, "items that contradict the doc claim", items.length, [
      { kind: "derived", source: "this artifact", query: "items with relation=contradicts-doc", observedAt: iso(Date.now()) },
    ], { contradicts: contradictions, agrees: agrees }),
    contradictions,
    agrees,
    landing: { commit: LANDING_COMMIT, committedAt: landingDate, followupCommit: FOLLOWUP_COMMIT, wiredDefaultInSameCommit: landingWiredTestSh },
    verdict:
      contradictions.length > 0
        ? "CONFLICT CONFIRMED — the artifact records 'the mechanism lands, the default does not change', while the default DID change: run_early_gate is entered unconditionally on the default full-suite path, there is no config switch, and scripts/test.sh is in the very commit that recorded that sentence"
        : "no conflict found on the re-evaluable items",
  };
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// BUILD THE ARTIFACT
// ══════════════════════════════════════════════════════════════════════════════════════════════
function rebuild({ root, carriers, worktreesDir, to }) {
  const lo = iso(T("2026-12-11T00:34:27Z")); // landing instant of 6cd925128 (committer time, +08:00 → Z)
  const window = {
    from: lo,
    to,
    fromBasis: `committer time of ${LANDING_COMMIT} (earliest commit carrying '# @early-gate'), converted to UTC`,
    toBasis: "freeze instant of this artifact: every carrier reading is re-derived INSIDE [from, to], so later carrier growth cannot change (or red) a frozen reading",
  };

  const enablement = readEnablement(root);
  const main = readMainCarrier(carriers, lo, to);
  const mainRowKeys = new Set(main.earlyRows.map((r) => `${r.name}|${r.at}|${r.ms}`));
  const wt = readWorktreeSnapshot(worktreesDir, lo, to, mainRowKeys);
  const rounds = readFanInRounds(path.join(carriers, "fan-in-step-trace.jsonl"), lo, to);
  const conflict = readAc960Conflict(root, enablement);

  const wtRows = wt.rows.map((r) => ({ task: r.task, name: r.name, ms: r.ms, at: r.at, verdict: r.verdict }));
  const mainRowsAttributed = main.earlyRows.map((r) => ({ ...r, layer: "L3" }));

  // ── LAYER ATTRIBUTION (the only thing that makes "在哪些分层为正" answerable) ──────────────────
  // checker-cost.jsonl carries NO layer and NO run identity. Two attributions are nevertheless
  // decidable:
  //   · a row in the MAIN checkout's carrier belongs to an invocation of the main checkout itself
  //     (the fan-in runs the scoped gate inside the task WORKTREE, so it cannot be L1/L2) ⇒ L3.
  //   · a row in a task worktree whose timestamp coincides with a fan-in `scoped-gate` step-end for
  //     that same task is the fan-in's own scoped gate ⇒ L2.
  // Everything else in a worktree is L1-or-L2 and is carried as an UNATTRIBUTED bucket (⛔ not split
  // by guess).
  const scopedGateEnds = rounds.scopedGateEnds;
  const wtAttributed = wtRows.map((r) => {
    const hit = scopedGateEnds.find((s) => s.task === r.task && Math.abs(Date.parse(s.ts) - Date.parse(r.at)) <= 2000);
    return { ...r, layer: hit ? "L2" : "L1-or-L2", round: hit ? hit.round : null };
  });
  const sumOf = (rows) => rows.reduce((a, r) => a + r.ms, 0);
  const l3Rows = mainRowsAttributed;
  const l2Rows = wtAttributed.filter((r) => r.layer === "L2");
  const unattrRows = wtAttributed.filter((r) => r.layer === "L1-or-L2");
  const allMs = [...mainRowsAttributed, ...wtAttributed].map((r) => r.ms);
  const overheadTotal = allMs.reduce((a, b) => a + b, 0);

  // ── early detections ────────────────────────────────────────────────────────────────────────
  const redsMain = main.earlyRows.filter((r) => r.verdict === "fail").length;
  const redsWt = wtAttributed.filter((r) => r.verdict === "fail");
  const redsTotal = redsMain + redsWt.length;

  const theRed = redsWt[0] ?? null;
  const theRedRound = theRed?.round ? rounds.rounds_red_detail.find((r) => r.task === theRed.task && r.begin === theRed.round.begin) ?? null : null;

  // Does the SCOPED TIER select the early checker for the task whose red was caught? This is the
  // difference between "the early gate re-ordered a verdict the scoped tier would have produced"
  // and "the early gate red on a checker that the scoped tier would NOT have run" — in the second
  // case the red aborts a scoped gate that would otherwise have PASSED.
  const scopedSelectsEarly = theRed ? selectScopedCheckers(root, theRed.task, enablement.earlySet.value, theRed.at) : null;

  // ── overhead ────────────────────────────────────────────────────────────────────────────────
  const overhead = {
    mainCarrier: measured(sumOf(l3Rows), "ms", l3Rows.length, [
      { kind: "carrier", source: refPath(root, main.file), query: `name^=early- AND at ∈ [${lo}, ${to}]`, observedAt: iso(Date.now()) },
    ], { layer: "L3", rows: main.earlyRows, perRowMs: l3Rows.map((r) => r.ms) }),
    worktreeSnapshot: measured(sumOf(wtAttributed), "ms", wtAttributed.length, [
      { kind: "carrier", source: refPath(root, wt.scannedDir), query: `*/​.quay/checker-cost.jsonl name^=early- AND at ∈ [${lo}, ${to}]`, observedAt: iso(Date.now()) },
    ], {
      rows: wtRows,
      perRowMs: wtAttributed.map((r) => r.ms),
      attribution: { L2: l2Rows.length, "L1-or-L2": unattrRows.length },
      coverage: "partial — a task worktree's .quay vanishes with the worktree; only surviving carriers are counted",
      scanned: { dirs: wt.dirs, carriers: wt.carriers },
    }),
    totalObservedMs: measured(overheadTotal, "ms", allMs.length, [
      { kind: "derived", source: "this artifact", query: "mainCarrier + worktreeSnapshot", observedAt: iso(Date.now()) },
    ]),
    perInvocationMs: measured(median(allMs), "ms per invocation", allMs.length, [
      { kind: "derived", source: "this artifact", query: "median over every early-* row in window", observedAt: iso(Date.now()) },
    ], { p75: quantile(allMs, 0.75), min: Math.min(...allMs), max: Math.max(...allMs) }),
    runsAlsoInFullGate: measured(1, "checker", 1, [
      { kind: "code", source: "plugin/scripts/runner-static-gate.ts", query: "the '# @early-gate' marker precedes the KEPT run_checker line inside run_static_checks", observedAt: iso(Date.now()) },
      { kind: "carrier", source: refPath(root, main.file), query: "same-run pairs early-import-graph-check → import-graph-check", observedAt: iso(Date.now()) },
    ], { interpretation: "the early checker is still registered in the full gate, so on a GREEN tree the early run is an ADDITION (the full gate pays its own run seconds later), not a replacement" }),
  };

  // ── avoided cost ───────────────────────────────────────────────────────────────────────────
  const gaps = main.pairs.map((p) => p.gapMs);
  const avoided = {
    totalObservedMs: zeroEvidence(
      "ms",
      mainRowsAttributed.length + wtAttributed.length,
      [
        { kind: "carrier", source: refPath(root, main.file), query: "early-* rows with verdict=fail in window", observedAt: iso(Date.now()) },
        { kind: "carrier", source: refPath(root, wt.scannedDir), query: "*/​.quay/checker-cost.jsonl early-* rows with verdict=fail", observedAt: iso(Date.now()) },
      ],
      "every early-* row in the window was read and NONE produced a witnessed saving: the single red aborted work the scoped tier would not have run (see misjudgmentRetries.scopedSelection), so no work was avoided — ⛔ if that red was genuine, avoided work exists but is unmeasurable ⇒ perEventMs=unknown, not this 0",
    ),
    perEventMs: unknown(
      "no genuine early-caught red exists in the window ⇒ the per-event avoided cost has no production witness. ⛔ It is NOT substituted by the brackets below: a bracket is a bound, and using one as the value would be exactly the inflation this task is auditing.",
      [{ kind: "carrier", source: refPath(root, main.file), query: "verdict=fail early rows", observedAt: iso(Date.now()) }],
    ),
    brackets: {
      l3_sameRunPairGapMs: gaps.length
        ? measured(median(gaps), "ms", gaps.length, [
            { kind: "derived", source: refPath(root, main.file), query: "final import-graph-check row minus early row, same invocation", observedAt: iso(Date.now()) },
          ], {
            samples: main.pairs,
            resolutionMs: 1000,
            interpretation:
              "L3: what the early verdict bought is the gap to the SAME checker's run_static_checks verdict in the SAME invocation — a reordering, not avoided work. ⚠️ checker-cost timestamps are whole seconds, so every gap is quantised to 1 s",
          })
        : unknown("no same-run pair in this carrier (early and final rows of the same invocation could not be paired)", []),
      l2_suitePortionMs: rounds.medianRedSuiteMs !== null
        ? measured(rounds.medianRedSuiteMs, "ms", rounds.redSuiteSamples, [
            { kind: "carrier", source: refPath(root, path.join(carriers, "fan-in-step-trace.jsonl")), query: "suite-end duration inside a red round (total ≥ 1s)", observedAt: iso(Date.now()) },
          ], { interpretation: "L2: a genuine red caught at the fan-in scoped gate prevents the round's SUITE (the scoped tier already ran / was not going to red), but not the merge/doc-check/build already paid" })
        : unknown("no red round with a suite step in the window", []),
      l1_wholeRoundMs: rounds.redReal
        ? measured(rounds.medianRedRoundMs, "ms", rounds.redReal, [
            { kind: "carrier", source: refPath(root, path.join(carriers, "fan-in-step-trace.jsonl")), query: "sum of step durations in a red round (total ≥ 1s)", observedAt: iso(Date.now()) },
          ], {
            p75: rounds.p75RedRoundMs,
            rounds: rounds.rounds,
            red: rounds.red,
            redAbortedBeforeWork: rounds.redAbortedBeforeWork,
            interpretation: "L1 upper bracket: a red caught in the worker's PRE-MERGE scoped gate means the whole fan-in round never starts",
          })
        : unknown("no red fan-in round in the window", []),
    },
  };

  // ── misjudgment / retries ─────────────────────────────────────────────────────────────────
  const misjudgment = {
    redsBelowGenuineFloor: redsTotal
      ? measured(
          (() => {
            const genuineFloor = Math.min(...mainRowsAttributed.map((r) => r.ms)); // a genuine run parses the graph
            return redsWt.filter((r) => r.ms < genuineFloor).length;
          })(),
          "events",
          redsTotal,
          [
            { kind: "carrier", source: refPath(root, wt.scannedDir), query: "early-* rows verdict=fail with ms below the minimum observed PASS duration", observedAt: iso(Date.now()) },
            { kind: "control", source: "method.controls[no-git-tree]", query: "import-graph-check against a tree with no .git", observedAt: iso(Date.now()) },
          ],
          {
            detail: redsWt,
            genuineFloorMs: Math.min(...mainRowsAttributed.map((r) => r.ms)),
            genuineFloorBasis: "the smallest PASS duration of the same checker in the same window — a genuine run has to parse the graph, so it cannot be an order of magnitude faster",
          },
        )
      : zeroEvidence("events", mainRowsAttributed.length + wtAttributed.length, [
          { kind: "carrier", source: refPath(root, main.file), query: "verdict=fail early rows", observedAt: iso(Date.now()) },
        ], "all early rows read; none failed"),
    falseReds: unknown(
      "the cause of the single red is not witnessed by any carrier: checker-cost.jsonl records no exit code and no stderr. The tree it ran in has no .git NOW, and a no-.git control reproduces an exit-2 red in ~90 ms, but the tree may have had .git at run time ⇒ the CAUSE stays unknown (hard rule 4 corollary: an explanation is not a tested conclusion).",
      [{ kind: "carrier", source: refPath(root, wt.scannedDir), query: "git rev-parse in the same directory", observedAt: iso(Date.now()) }],
      { hypothesis: "environment error (git unreadable) rather than an import-graph violation", falsifiableBy: "a carrier that records the checker's exit code / stderr per row (none exists: checker-cost.jsonl records verdict + ms only)" },
    ),
    scopedSelection: theRed
      ? {
          state: scopedSelectsEarly ? "measured" : "measured",
          value: scopedSelectsEarly ? scopedSelectsEarly.result : "unreadable",
          unit: null,
          n: 1,
          task: theRed.task,
          at: theRed.at,
          checker: enablement.earlySet.value[0] ?? "import-graph-check",
          checkersBeforeEarlyIfSelected: scopedSelectsEarly ? scopedSelectsEarly.beforeEarly.length : null,
          selected: scopedSelectsEarly ? scopedSelectsEarly.selected : null,
          touches: scopedSelectsEarly ? scopedSelectsEarly.touches : null,
          touchesSource: scopedSelectsEarly ? scopedSelectsEarly.touchesSource : null,
          command: scopedSelectsEarly ? scopedSelectsEarly.command : null,
          why: "if the scoped tier does NOT select the early checker for this task, the early red aborted a scoped gate that would otherwise have PASSED ⇒ the round is a misjudgement cost, not a re-ordering. ⚠️ the selection is re-derived from the task body AS OF THE RED (the walking tree's body was edited after it) against TODAY's registry",
          sourceRefs: [
            { kind: "instrument", source: "plugin/scripts/select-static-checks-for-touches.ts", query: `--touches <the body's ## Touches at ${theRed.at}> --names`, observedAt: iso(Date.now()) },
            { kind: "carrier", source: refPath(root, path.join(carriers, "fan-in-step-trace.jsonl")), query: `scoped-gate step-end at ${theRed.at}`, observedAt: iso(Date.now()) },
          ],
        }
      : zeroEvidence("events", mainRowsAttributed.length + wtAttributed.length, [
          { kind: "carrier", source: refPath(root, main.file), query: "verdict=fail early rows", observedAt: iso(Date.now()) },
        ], "no red to attribute in the window"),
    abortedRoundCostMs: theRedRound
      ? measured(theRedRound.totalMs, "ms", 1, [
          { kind: "carrier", source: refPath(root, path.join(carriers, "fan-in-step-trace.jsonl")), query: `steps of the round terminating at the ${theRed.at} red`, observedAt: iso(Date.now()) },
        ], {
          round: theRedRound,
          what: "the fan-in round the red aborted: merge-develop + anti-drift + delta + typecheck + doc-check + build-dist + scoped-gate",
          attribution: "charged to the layer that produced the red (the fan-in scoped gate = L2) because the avoided-work question is decided there",
        })
      : unknown("the round that the only red aborted could not be located in the step trace", []),
    retriesCaused: redsTotal
      ? measured(
          (() => {
            const roundsForTask = theRedRound ? rounds.allRoundTasks.filter((t) => t === theRed.task).length : 0;
            return Math.max(0, roundsForTask - 1);
          })(),
          "events",
          redsTotal,
          [
            { kind: "carrier", source: refPath(root, path.join(carriers, "fan-in-step-trace.jsonl")), query: `rounds for ${theRed?.task} in the window`, observedAt: iso(Date.now()) },
          ],
          { roundsForTask: theRedRound ? rounds.allRoundTasks.filter((t) => t === theRed.task).length : 0 },
        )
      : zeroEvidence("events", mainRowsAttributed.length + wtAttributed.length, [
          { kind: "carrier", source: refPath(root, main.file), query: "verdict=fail early rows", observedAt: iso(Date.now()) },
        ], "no red ⇒ no early-gate-caused retry is possible; every early row in the window was read"),
  };

  // ── net benefit ───────────────────────────────────────────────────────────────────────────
  const aborted = misjudgment.abortedRoundCostMs.state === "measured" ? misjudgment.abortedRoundCostMs.value : 0;
  const perInv = overhead.perInvocationMs.value;
  const upperBracket = avoided.brackets.l1_wholeRoundMs.state === "measured" ? avoided.brackets.l1_wholeRoundMs.value : null;

  // Per-layer ledger. The rows are attributed above; the aborted round is charged to the layer that
  // produced the red. ⇒ the four nets MUST sum to observedNet — asserted by --check, so a hand edit
  // to any one of them cannot survive.
  const perLayer = [
    {
      layer: "L1",
      name: "worker pre-merge scoped gate (--for-task in the task worktree, before the worker exits)",
      sign: "positive only on a genuine red (a red here means the round never starts)",
      why: "the worker fixes in-session instead of exiting and handing a red branch to the fan-in",
      perEventMs: avoided.brackets.l1_wholeRoundMs.state === "measured" ? avoided.brackets.l1_wholeRoundMs.value : null,
      perEventBasis: "L1 whole-round bracket (the round that never starts)",
      eventsObserved: measured(0, "genuine early-caught reds", allMs.length, [
        { kind: "carrier", source: refPath(root, main.file), query: "verdict=fail early rows", observedAt: iso(Date.now()) },
      ]),
      overheadAttributedMs: 0,
      overheadBasis: "no worktree row could be tied to a worker pre-merge run (the carrier carries no run identity) — those rows are in the L1-or-L2 bucket",
      avoidedMs: 0,
      abortedRoundMs: 0,
      netMsObserved: 0,
    },
    {
      layer: "L2",
      name: "fan-in scoped gate (same argv, spawned by the mechanical fan-in after merge/doc-check/build)",
      sign: "positive only on a genuine red; ⛔ 0 or negative when the early checker is outside the scoped selection",
      why: "the early gate runs AFTER test selection inside the scoped gate, so what it can prevent is (a) the scoped static PHASE when the early checker is in the selection — a parallel phase, so its wall time is the slowest checker, not the sum — or (b) the round's SUITE when it is not. The observed event is case (b), and its red was not witnessed as genuine",
      perEventMs: avoided.brackets.l2_suitePortionMs.state === "measured" ? avoided.brackets.l2_suitePortionMs.value : null,
      perEventBasis: "L2 suite-portion bracket (the suite the genuine red prevents)",
      eventsObserved: measured(redsTotal, "reds (cause unknown)", allMs.length, [
        { kind: "carrier", source: refPath(root, path.join(carriers, "fan-in-step-trace.jsonl")), query: "scoped-gate step-end coincident with an early-* row", observedAt: iso(Date.now()) },
      ], { rows: redsWt }),
      overheadAttributedMs: sumOf(l2Rows),
      overheadBasis: "worktree rows whose timestamp coincides with a fan-in scoped-gate step-end for the same task",
      avoidedMs: 0,
      abortedRoundMs: aborted,
      netMsObserved: 0 - sumOf(l2Rows) - aborted,
    },
    {
      layer: "L3",
      name: "full suite (local / CI / fan-in suite)",
      sign: "≈ 0 / slightly negative on green; the bracket is a sub-second-to-few-second reordering",
      why: "run_static_checks runs the SAME checker in the SAME invocation, seconds later",
      perEventMs: gaps.length ? median(gaps) : null,
      perEventBasis: "L3 same-run pair gap (a reordering, not avoided work)",
      eventsObserved: measured(redsMain, "reds", allMs.length, [
        { kind: "carrier", source: refPath(root, main.file), query: "verdict=fail early rows", observedAt: iso(Date.now()) },
      ]),
      overheadAttributedMs: sumOf(l3Rows),
      overheadBasis: "main-checkout carrier rows (the fan-in scoped gate runs in the worktree, so these are main-checkout invocations)",
      avoidedMs: 0,
      abortedRoundMs: 0,
      netMsObserved: 0 - sumOf(l3Rows),
    },
    {
      layer: "L1-or-L2",
      name: "worktree rows that cannot be tied to a specific step",
      sign: "unknown attribution; carried whole so the ledger closes",
      why: "checker-cost.jsonl has no run identity; a worktree row with no coincident fan-in step-end could be either layer",
      perEventMs: null,
      perEventBasis: null,
      eventsObserved: measured(unattrRows.length, "invocations", unattrRows.length, [
        { kind: "carrier", source: refPath(root, wt.scannedDir), query: "worktree early-* rows with no coincident scoped-gate step-end", observedAt: iso(Date.now()) },
      ]),
      overheadAttributedMs: sumOf(unattrRows),
      overheadBasis: "worktree rows with no coincident fan-in step",
      avoidedMs: 0,
      abortedRoundMs: 0,
      netMsObserved: 0 - sumOf(unattrRows),
    },
  ];
  const observedNet = perLayer.reduce((a, l) => a + l.netMsObserved, 0);

  const netBenefit = {
    observedNetMs: measured(observedNet, "ms", allMs.length, [
      { kind: "derived", source: "this artifact", query: "Σ perLayer.netMsObserved", observedAt: iso(Date.now()) },
    ], {
      ledger: { avoided: 0, overhead: overheadTotal, abortedRound: aborted },
      identity: "observedNetMs = avoided.totalObservedMs − overhead.totalObservedMs − misjudgmentRetries.abortedRoundCostMs, and it is ALSO Σ perLayer.netMsObserved",
    }),
    perLayer,
    breakEven: {
      state: upperBracket && perInv ? "measured" : "unknown",
      value: upperBracket && perInv ? Math.ceil(upperBracket / perInv) : null,
      unit: "invocations per genuine catch",
      n: allMs.length,
      basis: "L1 whole-round bracket ÷ median per-invocation overhead: how many invocations one genuine early catch has to pay for",
      numeratorMs: upperBracket,
      denominatorMsPerInvocation: perInv,
      ...(upperBracket && perInv ? {} : { reason: "the L1 bracket or the per-invocation overhead is not measurable from the window" }),
      sourceRefs: [{ kind: "derived", source: "this artifact", query: "l1_wholeRoundMs / perInvocationMs", observedAt: iso(Date.now()) }],
    },
    landedPerHour: unknown(
      "the early gate's effect on landed tasks/h is NOT measured, and ⛔ a faster gate is not evidence of it: the window carries 0 genuine early-caught reds, so no before/after landed/h contrast exists. The ms ledger above is critical-path time, not throughput.",
      [{ kind: "carrier", source: ".quay/fan-in-step-trace.jsonl|.quay/per-task-suite-records.jsonl", query: "no carrier pairs the early gate with a landed/h reading", observedAt: iso(Date.now()) }],
      { substitutedBy: null, warning: "do not read netBenefit.observedNetMs as a throughput claim" },
    ),
  };

  // ── early detections block ───────────────────────────────────────────────────────────────
  const earlyDetections = {
    mainCarrierInvocations: measured(main.earlyRows.length, "invocations", main.earlyRows.length, [
      { kind: "carrier", source: refPath(root, main.file), query: `name=/^early-/ AND at ∈ [${lo}, ${to}]`, observedAt: iso(Date.now()) },
    ], { rows: main.earlyRows, verdicts: main.verdicts }),
    worktreeSnapshotInvocations: measured(wtRows.length, "invocations", wtRows.length, [
      { kind: "carrier", source: refPath(root, wt.scannedDir), query: "*/​.quay/checker-cost.jsonl name=/^early-/", observedAt: iso(Date.now()) },
    ], { rows: wtRows, scanned: { dirs: wt.dirs, carriers: wt.carriers }, coverage: "partial" }),
    totalObserved: measured(main.earlyRows.length + wtRows.length, "invocations", main.earlyRows.length + wtRows.length, [
      { kind: "derived", source: "this artifact", query: "main + worktree snapshot", observedAt: iso(Date.now()) },
    ]),
    redsTotal: measured(redsTotal, "reds", allMs.length, [
      { kind: "derived", source: "this artifact", query: "early rows with verdict=fail", observedAt: iso(Date.now()) },
    ], { rows: [...main.earlyRows.filter((r) => r.verdict === "fail"), ...redsWt] }),
    genuineReds: unknown(
      "the single red's cause is not carrier-witnessed (see misjudgmentRetries.falseReds): checker-cost.jsonl records verdict + ms only — no exit code, no stderr ⇒ a ratchet violation and an unreadable-tree error are the same row shape",
      [{ kind: "carrier", source: refPath(root, main.file), query: "no exit-code/stderr field on checker-cost rows", observedAt: iso(Date.now()) }],
    ),
    layerAttribution: {
      L3: l3Rows.length,
      L2: l2Rows.length,
      "L1-or-L2": unattrRows.length,
      rule: "main-checkout row ⇒ L3; worktree row whose `at` coincides (±2 s) with a fan-in scoped-gate step-end for the same task ⇒ L2; any other worktree row ⇒ L1-or-L2 (⛔ not split by guess)",
    },
    coverage: {
      mainCarrier: "complete for main-checkout invocations (durable carrier)",
      worktreeLayer: "partial — task worktrees keep their own .quay and it is deleted with the worktree; only SURVIVING worktrees could be counted",
    },
  };

  return {
    $schema: "goal918-early-gate/1",
    meta: {
      task: "gap-early-gate-net-benefit",
      goal: "GOAL-918",
      goalAc: "AC-960",
      generatedAt: to,
      root,
      window,
      units: {
        time: "ms of wall clock",
        rate: "per invocation",
        work: "wall-clock ms on the worker/fan-in critical path",
        n: "carrier rows counted inside [window.from, window.to]",
      },
    },
    enablement,
    earlyDetections,
    overhead,
    avoidedCost: avoided,
    misjudgmentRetries: misjudgment,
    netBenefit,
    distVsSource: enablement.runtime,
    ac960Conflict: conflict,
    initialFindings: [
      {
        id: "F1",
        status: "hypothesis",
        finding: "The early gate's real benefit layer is L1 (worker pre-merge) — it has almost nothing to buy in L2/L3, where the same checker's verdict exists in the same invocation seconds later.",
        needsVerification: "a window containing at least one genuine import-graph red caught pre-merge",
      },
      {
        id: "F2",
        status: "hypothesis",
        finding: "The only red the early gate caught in 9 days (2026-12-14T02:45:28Z, 42ms) was most likely an environment error, not a ratchet violation — so the gate's production record is 'no genuine catches' rather than 'one catch'.",
        needsVerification: "checker-cost rows carry no exit code; the .git-less control reproduces an exit-2 red in ~90ms but the tree's state at run time is not recorded",
      },
      {
        id: "F3",
        status: "hypothesis",
        finding: "AC-960's 'the default does not change' sentence and the code disagree: the same commit wired run_early_gate into the default full-suite path, and no config switch exists.",
        needsVerification: "whether 'maintain' was meant to cover only the metric claim (no decision record exists)",
      },
    ],
    unknowns: [], // filled below (derived)
    method: {
      definitions: {
        earlyRow: ".quay/checker-cost.jsonl row whose name starts with 'early-' (the recorder's DISTINCT name for an early-gate attempt — hard rule 3b: an early pass must not be readable as a full-gate pass)",
        sameRunPair: "an early-<checker> row and a <checker> row adjacent in time; the carrier has no run id, so pairing is by proximity and is used only as the L3 bracket",
        redRound: "a fan-in round (fan-in-step-trace, starting at step-begin merge-develop) containing at least one step-end ok=false",
      },
      controls: [
        {
          id: "no-git-tree",
          what: "run import-graph-check against an empty non-git directory",
          why: "tests the hypothesis behind the only observed early red: an unreadable tree produces exit 2 in ~90ms, vs 700–840ms for a genuine pass",
          rerun: "D=$(mktemp -d); node --experimental-strip-types plugin/scripts/import-graph-check.ts --root \"$D\"; echo $?",
        },
        {
          id: "vendored-dist-negative",
          what: "grep the vendored CLI bundles for run_early_gate",
          why: "if the early gate were executed from dist, it would be in a bundle; it is not ⇒ the runtime is the checked-in source",
        },
      ],
      limits: [
        "task worktrees keep their own .quay/checker-cost.jsonl ⇒ worktree-layer readings are a SNAPSHOT and vanish with the worktree",
        "checker-cost.jsonl has no run id and no exit code ⇒ early/final pairing is by time proximity, and a red's CAUSE cannot be read from the carrier",
        "fan-in-step-trace.jsonl has no verdict content ⇒ a red round cannot be attributed to a specific checker from that carrier alone",
        "the ms ledger is critical-path time; ⛔ it is not landed tasks/h",
      ],
      reproduce: {
        rebuild: "node scripts/analysis/goal918-early-gate.mjs --rebuild --carriers <workspace>/.quay",
        check: "node scripts/analysis/goal918-early-gate.mjs --check --carriers <workspace>/.quay",
      },
    },
  };
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// CHECK
// ══════════════════════════════════════════════════════════════════════════════════════════════
const REQUIRED_READINGS = [
  "enablement.runtime",
  "enablement.callSiteTotal",
  "enablement.skipConditionCount",
  "enablement.earlySet",
  "enablement.configKnob",
  "earlyDetections.mainCarrierInvocations",
  "earlyDetections.worktreeSnapshotInvocations",
  "earlyDetections.totalObserved",
  "earlyDetections.redsTotal",
  "earlyDetections.genuineReds",
  "overhead.mainCarrier",
  "overhead.worktreeSnapshot",
  "overhead.totalObservedMs",
  "overhead.perInvocationMs",
  "avoidedCost.totalObservedMs",
  "avoidedCost.perEventMs",
  "misjudgmentRetries.redsBelowGenuineFloor",
  "misjudgmentRetries.falseReds",
  "misjudgmentRetries.abortedRoundCostMs",
  "misjudgmentRetries.retriesCaused",
  "netBenefit.observedNetMs",
  "netBenefit.landedPerHour",
  "netBenefit.breakEven",
];

// The nine things AC1 of this task names, mapped to the paths that carry them. A missing one is a
// MISSING FIELD, never a silent pass (hard rule 3b).
const AC1_SURFACE = {
  "实际启用面": ["enablement.callSites", "enablement.skipConditions", "enablement.earlySet", "enablement.fanInPath", "enablement.ciPath"],
  "提前发现数": ["earlyDetections.redsTotal", "earlyDetections.totalObserved"],
  "避免成本": ["avoidedCost.totalObservedMs", "avoidedCost.perEventMs", "avoidedCost.brackets"],
  "gate 开销": ["overhead.perInvocationMs", "overhead.totalObservedMs"],
  "误判/重试": ["misjudgmentRetries.falseReds", "misjudgmentRetries.abortedRoundCostMs", "misjudgmentRetries.retriesCaused", "misjudgmentRetries.scopedSelection"],
  "净收益": ["netBenefit.observedNetMs", "netBenefit.perLayer", "netBenefit.breakEven"],
  n: ["overhead.mainCarrier.n", "overhead.worktreeSnapshot.n"],
  单位: ["meta.units.time", "meta.units.rate", "meta.units.n"],
  "dist/源码判定": ["distVsSource.state", "distVsSource.value", "distVsSource.negativeControl"],
};

function getPath(obj, dotted) {
  return dotted.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function checkStructure(doc, errors) {
  if (doc.$schema !== "goal918-early-gate/1") errors.push(`$schema: expected goal918-early-gate/1, got ${doc.$schema}`);

  // window + units
  const w = doc.meta?.window;
  if (!w?.from || !w?.to) errors.push("meta.window.from/to missing");
  else if (!(T(w.from) < T(w.to))) errors.push(`meta.window: from (${w.from}) is not before to (${w.to})`);
  for (const k of ["time", "rate", "work", "n"]) if (!doc.meta?.units?.[k]) errors.push(`meta.units.${k} missing`);

  // every required reading present and four-valued
  for (const p of REQUIRED_READINGS) {
    const r = getPath(doc, p);
    if (r === undefined || r === null) {
      errors.push(`missing reading: ${p}`);
      continue;
    }
    if (!STATES.includes(r.state)) {
      errors.push(`${p}.state = ${JSON.stringify(r.state)} not in ${STATES.join("|")}`);
      continue;
    }
    if (r.state === "measured") {
      if (r.value === null || r.value === undefined) errors.push(`${p}: state=measured but value is null`);
      if (!Array.isArray(r.sourceRefs) || r.sourceRefs.length === 0) errors.push(`${p}: state=measured but no sourceRefs`);
      if (r.unit === undefined) errors.push(`${p}: state=measured but no unit key`);
    }
    if (r.state === "unknown") {
      if (r.value !== null) errors.push(`${p}: state=unknown but value=${JSON.stringify(r.value)} — a guess in unknown clothing`);
      if (!r.reason) errors.push(`${p}: state=unknown but no reason`);
    }
    if (r.state === "no-production-evidence") {
      if (r.value !== 0) errors.push(`${p}: state=no-production-evidence but value=${JSON.stringify(r.value)} (must be 0)`);
      if (!r.coverage) errors.push(`${p}: state=no-production-evidence but no coverage (what probe covered the window?)`);
    }
  }

  // AC1 surface: each of the nine named things must be carried by at least one present path
  for (const [name, paths] of Object.entries(AC1_SURFACE)) {
    const missing = paths.filter((p) => getPath(doc, p) === undefined);
    if (missing.length) errors.push(`AC1 surface "${name}" missing: ${missing.join(", ")}`);
  }

  // dist/source verdict vocabulary + dist SHA when the runtime is dist
  const rt = doc.distVsSource;
  if (rt && !["source", "dist", "unknown"].includes(rt.value)) errors.push(`distVsSource.value = ${JSON.stringify(rt.value)} not in source|dist|unknown`);
  if (rt && rt.value === "dist" && !rt.distSha256) errors.push("distVsSource.value=dist but no distSha256");

  // arithmetic: the ledger must add up, so a hand-edited net cannot hide a changed component
  const nb = doc.netBenefit;
  const ov = doc.overhead;
  const av = doc.avoidedCost;
  const mr = doc.misjudgmentRetries;
  if (nb?.observedNetMs?.state === "measured") {
    const expect =
      (av?.totalObservedMs?.value || 0) -
      (ov?.totalObservedMs?.value || 0) -
      (mr?.abortedRoundCostMs?.state === "measured" ? mr.abortedRoundCostMs.value : 0);
    if (Math.round(nb.observedNetMs.value) !== Math.round(expect)) {
      errors.push(`netBenefit.observedNetMs=${nb.observedNetMs.value} ≠ avoided(${av?.totalObservedMs?.value}) − overhead(${ov?.totalObservedMs?.value}) − abortedRound(${mr?.abortedRoundCostMs?.value}) = ${expect}`);
    }
    if (ov?.totalObservedMs?.state === "measured" && ov?.mainCarrier?.state === "measured" && ov?.worktreeSnapshot?.state === "measured") {
      const s = ov.mainCarrier.value + ov.worktreeSnapshot.value;
      if (s !== ov.totalObservedMs.value) errors.push(`overhead.totalObservedMs=${ov.totalObservedMs.value} ≠ main(${ov.mainCarrier.value}) + worktree(${ov.worktreeSnapshot.value})`);
    }
    // per-layer nets must reconstruct the total: a layer cannot be quietly moved off the books
    if (Array.isArray(nb.perLayer) && nb.perLayer.every((l) => typeof l.netMsObserved === "number")) {
      const s = nb.perLayer.reduce((a, l) => a + l.netMsObserved, 0);
      if (Math.round(s) !== Math.round(nb.observedNetMs.value)) {
        errors.push(`Σ netBenefit.perLayer.netMsObserved=${s} ≠ netBenefit.observedNetMs=${nb.observedNetMs.value}`);
      }
      const oSum = nb.perLayer.reduce((a, l) => a + (l.overheadAttributedMs || 0), 0);
      if (oSum !== ov?.totalObservedMs?.value) errors.push(`Σ perLayer.overheadAttributedMs=${oSum} ≠ overhead.totalObservedMs=${ov?.totalObservedMs?.value}`);
    }
  }
  if (!Array.isArray(nb?.perLayer) || nb.perLayer.length < 3) errors.push("netBenefit.perLayer must enumerate at least L1/L2/L3");
  // ⛔ the throughput substitution this task forbids: a ms ledger may never be reported as landed/h
  if (nb?.landedPerHour?.state === "measured") errors.push("netBenefit.landedPerHour is measured — a gate-speed reading must not be reported as landed/h (DoD: 不以 gate 变快代替 landed/h)");

  // unknowns[] must be DERIVED from state, not hand-maintained
  const derived = [];
  const walk = (o, p) => {
    if (o && typeof o === "object") {
      if (typeof o.state === "string" && STATES.includes(o.state) && (o.state === "unknown" || o.state === "not-applicable")) {
        derived.push({ path: p, state: o.state });
      }
      for (const [k, v] of Object.entries(o)) if (k !== "unknowns") walk(v, p ? `${p}.${k}` : k);
    }
  };
  walk(doc, "");
  const listed = (doc.unknowns || []).map((u) => u.path).sort();
  const want = derived.map((d) => d.path).sort();
  const missingU = want.filter((p) => !listed.includes(p));
  const extraU = listed.filter((p) => !want.includes(p));
  if (missingU.length) errors.push(`unknowns[] omits state-unknown paths: ${missingU.join(", ")}`);
  if (extraU.length) errors.push(`unknowns[] lists paths that are not unknown/not-applicable: ${extraU.join(", ")}`);

  // AC-960 conflict must be itemized, and every item must carry a status AND a relation
  const items = doc.ac960Conflict?.items;
  if (!Array.isArray(items) || items.length < 5) errors.push("ac960Conflict.items must enumerate the conflict item by item (≥5)");
  else {
    for (const it of items) {
      if (!it.id || !it.claim || !it.predicate) errors.push(`ac960Conflict item ${it.id || "?"}: id/claim/predicate required`);
      if (!["confirmed", "contradicted", "unknown"].includes(it.status)) errors.push(`ac960Conflict item ${it.id}: status=${JSON.stringify(it.status)} not in confirmed|contradicted|unknown`);
      if (!["agrees-with-doc", "contradicts-doc", "n-a", "unknown"].includes(it.relation)) errors.push(`ac960Conflict item ${it.id}: relation=${JSON.stringify(it.relation)} not in agrees-with-doc|contradicts-doc|n-a|unknown`);
      if (it.status === "unknown" && !it.reason) errors.push(`ac960Conflict item ${it.id}: status=unknown but no reason (an unverified item must SAY it is unverified)`);
    }
    // the verdict must FOLLOW the items: "no conflict" while an item contradicts the doc is the
    // exact defect (status ≠ relation) this check exists to prevent
    const nContra = items.filter((i) => i.relation === "contradicts-doc").length;
    const verdict = doc.ac960Conflict?.verdict ?? "";
    if (nContra > 0 && /^no conflict/i.test(verdict)) errors.push(`ac960Conflict.verdict says "no conflict" but ${nContra} item(s) carry relation=contradicts-doc`);
    if (nContra === 0 && /^CONFLICT CONFIRMED/i.test(verdict)) errors.push(`ac960Conflict.verdict claims a conflict but no item carries relation=contradicts-doc`);
    if (doc.ac960Conflict?.contradictions?.length !== undefined && doc.ac960Conflict.contradictions.length !== nContra) {
      errors.push(`ac960Conflict.contradictions[] has ${doc.ac960Conflict.contradictions.length} entries but ${nContra} item(s) carry relation=contradicts-doc`);
    }
  }
}

// ── re-derivation: the reading must still be takeable from the tree/carriers ───────────────────
function checkRederive(doc, { root, carriers, worktreesDir }, report) {
  const lo = doc.meta.window.from;
  const hi = doc.meta.window.to;

  // (1) enablement surface — same predicates --rebuild used
  const en = readEnablement(root);
  const cmp = (label, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) report.red.push(`${label}: re-derived ${JSON.stringify(got)} ≠ recorded ${JSON.stringify(want)}`);
    else report.ok.push(label);
  };
  for (const cs of doc.enablement.callSites) {
    const now = en.callSites.find((x) => x.id === cs.id);
    cmp(`enablement.callSites[${cs.id}].occurrences`, now?.occurrences ?? null, cs.occurrences);
    // the recorded line TEXT must still be there (line numbers may drift after a merge; text may not)
    for (const text of cs.lines) {
      if (!en.callSites.find((x) => x.id === cs.id)?.lines.includes(text)) report.red.push(`enablement.callSites[${cs.id}]: recorded line no longer matches: ${text}`);
    }
  }
  cmp("enablement.earlySet", en.earlySet.value, doc.enablement.earlySet.value);
  cmp("enablement.skipConditionCount", en.skipConditionCount.value, doc.enablement.skipConditionCount.value);
  cmp("enablement.configKnobDetail", en.configKnobDetail.value, doc.enablement.configKnobDetail.value);
  cmp("enablement.fanInPath.value", en.fanInPath.value, doc.enablement.fanInPath.value);
  cmp("enablement.ciPath.n", en.ciPath.n, doc.enablement.ciPath.n);

  // (2) runtime identity — the structural verdict, not the hashes (hashes are provenance)
  cmp("distVsSource.value", en.runtime.value, doc.distVsSource.value);
  if (en.runtime.negativeControl.vendoredBundleContainsRunEarlyGate !== false) {
    report.red.push("distVsSource: the vendored bundle now carries run_early_gate — the runtime is no longer provably source");
  } else report.ok.push("distVsSource.negativeControl");

  // (3) AC-960 conflict — re-evaluate every predicate
  const conflictNow = readAc960Conflict(root, en);
  for (const it of doc.ac960Conflict.items) {
    const now = conflictNow.items.find((x) => x.id === it.id);
    if (!now) {
      report.red.push(`ac960Conflict item ${it.id} disappeared from the re-derived set`);
      continue;
    }
    if (now.status !== it.status) report.red.push(`ac960Conflict item ${it.id}: re-derived status ${now.status} ≠ recorded ${it.status}`);
    else if (now.relation !== it.relation) report.red.push(`ac960Conflict item ${it.id}: re-derived relation ${now.relation} ≠ recorded ${it.relation}`);
    else report.ok.push(`ac960Conflict.${it.id}`);
  }

  // (3b) the scoped tier's selection for the red's task — the instrument, re-run
  const ss = doc.misjudgmentRetries.scopedSelection;
  if (ss && ss.task && ss.value !== undefined && ss.value !== null) {
    const now = selectScopedCheckers(root, ss.task, en.earlySet.value, ss.at);
    if (now.result !== ss.value) report.red.push(`misjudgmentRetries.scopedSelection: re-derived ${now.result} ≠ recorded ${ss.value}`);
    else report.ok.push("misjudgmentRetries.scopedSelection");
  } else {
    report.notEvaluated.push("misjudgmentRetries.scopedSelection — no red to re-attribute");
  }

  // (4) carrier readings — only when the caller points at the production carriers
  if (!carriers) {
    report.notEvaluated.push("carrier readings (early-* rows, same-run pairs, fan-in rounds): pass --carriers <workspace>/.quay to re-derive");
    return;
  }
  const main = readMainCarrier(carriers, lo, hi);
  cmp("overhead.mainCarrier.rows", main.earlyRows, doc.overhead.mainCarrier.rows);
  cmp("overhead.mainCarrier.value", main.earlyMs.reduce((a, b) => a + b, 0), doc.overhead.mainCarrier.value);
  cmp("earlyDetections.mainCarrierInvocations.value", main.earlyRows.length, doc.earlyDetections.mainCarrierInvocations.value);
  const redsMain = main.earlyRows.filter((r) => r.verdict === "fail").length;

  const rounds = readFanInRounds(path.join(carriers, "fan-in-step-trace.jsonl"), lo, hi);
  if (doc.avoidedCost.brackets?.l1_wholeRoundMs?.state === "measured") {
    cmp("avoidedCost.brackets.l1_wholeRoundMs.value", rounds.medianRedRoundMs, doc.avoidedCost.brackets.l1_wholeRoundMs.value);
    cmp("avoidedCost.brackets.l1_wholeRoundMs.n", rounds.redReal, doc.avoidedCost.brackets.l1_wholeRoundMs.n);
  }
  if (doc.avoidedCost.brackets?.l3_sameRunPairGapMs?.state === "measured") {
    const gaps = main.pairs.map((p) => p.gapMs);
    cmp("avoidedCost.brackets.l3_sameRunPairGapMs.value", median(gaps), doc.avoidedCost.brackets.l3_sameRunPairGapMs.value);
  }
  if (doc.avoidedCost.brackets?.l2_suitePortionMs?.state === "measured") {
    cmp("avoidedCost.brackets.l2_suitePortionMs.value", rounds.medianRedSuiteMs, doc.avoidedCost.brackets.l2_suitePortionMs.value);
    cmp("avoidedCost.brackets.l2_suitePortionMs.n", rounds.redSuiteSamples, doc.avoidedCost.brackets.l2_suitePortionMs.n);
  }

  // (5) worktree snapshot — per-row, NOT-EVALUATED when the carrier is gone (never "agrees")
  const wt = readWorktreeSnapshot(worktreesDir, lo, hi, new Set(main.earlyRows.map((r) => `${r.name}|${r.at}|${r.ms}`)));
  const nowRows = wt.rows.map((r) => ({ task: r.task, name: r.name, ms: r.ms, at: r.at, verdict: r.verdict }));
  for (const row of doc.overhead.worktreeSnapshot.rows) {
    const idx = nowRows.findIndex((r) => r.task === row.task && r.at === row.at && r.name === row.name);
    if (idx < 0) {
      report.notEvaluated.push(`worktree row ${row.task}@${row.at} — carrier gone (removable worktree); not counted as agreement`);
      continue;
    }
    const now = nowRows[idx];
    if (now.ms !== row.ms || now.verdict !== row.verdict) report.red.push(`worktree row ${row.task}@${row.at}: re-derived ${JSON.stringify(now)} ≠ recorded ${JSON.stringify(row)}`);
    else report.ok.push(`worktree row ${row.task}@${row.at}`);
  }
  // a NEW row inside the frozen window would mean the window is not frozen — that is a red
  const recordedKeys = new Set(doc.overhead.worktreeSnapshot.rows.map((r) => `${r.task}@${r.at}`));
  for (const r of nowRows) {
    if (!recordedKeys.has(`${r.task}@${r.at}`)) report.red.push(`worktree carrier grew INSIDE the frozen window: ${r.task}@${r.at} (the window is not stable)`);
  }
  // the main carrier's red count is folded into the recorded total
  const redsRecorded = doc.earlyDetections.redsTotal.value;
  const redsNow = redsMain + nowRows.filter((r) => r.verdict === "fail").length;
  if (redsNow !== redsRecorded) report.red.push(`earlyDetections.redsTotal: re-derived ${redsNow} ≠ recorded ${redsRecorded}`);
  else report.ok.push("earlyDetections.redsTotal");
}

function runCheck({ root, carriers, worktreesDir, file }) {
  if (!existsSync(file)) {
    console.error(`goal918-early-gate: ${file} does not exist — run --rebuild first`);
    return 2;
  }
  let doc;
  try {
    doc = JSON.parse(read(file));
  } catch (e) {
    console.error(`goal918-early-gate: ${file} is not JSON: ${e.message}`);
    return 1;
  }
  const errors = [];
  checkStructure(doc, errors);

  const report = { ok: [], red: [], notEvaluated: [] };
  if (errors.length === 0) checkRederive(doc, { root, carriers, worktreesDir }, report);

  for (const o of report.ok) console.log(`  agree   ${o}`);
  for (const n of report.notEvaluated) console.log(`  NOT-EVALUATED ${n}`);
  for (const r of report.red) console.log(`  DISAGREE ${r}`);
  for (const e of errors) console.log(`  INVALID ${e}`);

  if (errors.length || report.red.length) {
    console.log(`\nFAIL — ${errors.length} invalid field(s), ${report.red.length} disagreement(s), ${report.notEvaluated.length} not-evaluated`);
    return 1;
  }
  console.log(`\nPASS — ${report.ok.length} reading(s) re-derived and agree, ${report.notEvaluated.length} not-evaluated (reported, never counted as agreement)`);
  return 0;
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.error) {
    console.error(`goal918-early-gate: ${args.error}`);
    return 2;
  }
  if (args.help || !args.mode) {
    console.log(
      [
        "goal918-early-gate.mjs — AC-960 / gap-early-gate-net-benefit: net benefit of the early gate",
        "",
        "usage:",
        "  --rebuild [--root <repo>] [--carriers <dir>] [--worktrees-dir <dir>] [--out <file>] [--to <iso>]",
        "  --check   [--root <repo>] [--carriers <dir>] [--worktrees-dir <dir>] [--file <file>]",
        "",
        "exit: 0 every re-derivable reading agrees (NOT-EVALUATED is printed, never counted as agreement)",
        "      1 a reading is missing / contradictory / disagrees",
        "      2 usage error",
      ].join("\n"),
    );
    return args.help ? 0 : 2;
  }

  const root = path.resolve(args.root || REPO);
  const carriers = args.carriers ? path.resolve(args.carriers) : path.join(root, ".quay");
  // Task worktrees live in `<parent>/quay-worktrees/<task>`; when the caller's --root IS such a
  // worktree, the directory is the worktree's OWN parent, not another `quay-worktrees` level below it.
  const defaultWorktreesDir = (() => {
    const parent = path.dirname(root);
    if (path.basename(parent) === "quay-worktrees") return parent;
    const sibling = path.join(parent, "quay-worktrees");
    if (existsSync(sibling)) return sibling;
    // fall back to the main checkout's sibling (root may be the main checkout itself)
    return path.join(path.dirname(path.resolve(root)), "quay-worktrees");
  })();
  const worktreesDir = args["worktrees-dir"] ? path.resolve(args["worktrees-dir"]) : defaultWorktreesDir;

  if (args.mode === "rebuild") {
    const out = path.resolve(args.out || path.join(root, "docs/analysis/goal918-early-gate.json"));
    const to = iso(T(args.to || new Date().toISOString()));
    const doc = rebuild({ root, carriers, worktreesDir, to });
    // derive unknowns[] from the states (never hand-maintained)
    const derived = [];
    const walk = (o, p) => {
      if (o && typeof o === "object") {
        if (typeof o.state === "string" && STATES.includes(o.state) && (o.state === "unknown" || o.state === "not-applicable")) {
          derived.push({ path: p, state: o.state, reason: o.reason ?? null });
        }
        for (const [k, v] of Object.entries(o)) if (k !== "unknowns") walk(v, p ? `${p}.${k}` : k);
      }
    };
    walk(doc, "");
    doc.unknowns = derived;
    writeFileSync(out, JSON.stringify(doc, null, 1) + "\n");
    console.log(`goal918-early-gate: wrote ${out} (${derived.length} unknown/not-applicable reading(s), window ${doc.meta.window.from} .. ${doc.meta.window.to})`);
    return 0;
  }

  const file = path.resolve(args.file || path.join(root, "docs/analysis/goal918-early-gate.json"));
  return runCheck({ root, carriers: args.carriers ? carriers : null, worktreesDir, file });
}

process.exit(main());
