#!/usr/bin/env node
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/instrument-failure-check.ts
import fs from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/gate-script-base.ts
import path from "node:path";
function helpExit(usage2) {
  process.stdout.write(usage2.endsWith("\n") ? usage2 : usage2 + "\n");
  process.exit(0);
}
function flagValue(argv, name) {
  const idx = argv.indexOf(name);
  return idx === -1 ? void 0 : argv[idx + 1];
}
function resolveRoot(rootArg, defaultRoot = process.cwd()) {
  return path.resolve(rootArg ?? defaultRoot);
}
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}

// .tmp-dist-publish-worktrees/publish-YqHcxv/scripts/instrument-failure-check.ts
var __dirname = path2.dirname(fileURLToPath(import.meta.url));
var FAMILIES = [
  { id: 1, key: "self-match", name: "grep/pgrep \u81EA\u5339\u914D (self-match)", row: "pgrep -f \u6740\u6389\u81EA\u5DF1\u7684 shell" },
  { id: 2, key: "zero-hit-as-absent", name: "\u96F6\u547D\u4E2D\u5F53\u300C\u4E0D\u5B58\u5728\u300D (zero-hit-as-absent)", row: "\u96F6\u547D\u4E2D\u5F53\u300C\u6CA1\u53D1\u751F\u300D" },
  { id: 3, key: "pipe-then-dollar-q", name: "\u7BA1\u9053\u540E\u8BFB `$?` (pipe-then-$?)", row: "\u7BA1\u9053\u540E\u8BFB `$?`" },
  { id: 4, key: "fragment-as-process-name", name: "\u7247\u6BB5\u5F53\u8FDB\u7A0B\u540D (fragment-as-process-name)", row: "comm=node \u6C38\u4E0D\u5339\u914D" },
  { id: 5, key: "derived-view-as-real-time", name: "\u8BFB\u6D3E\u751F\u89C6\u56FE\u65AD\u8A00\u5B9E\u65F6 (derived-view-as-real-time)", row: "\u8BFB full-suite-state.json \u7684 state" }
];
var DEFAULT_SURFACE = [
  "orchestration/manager-loop-tick.md",
  "orchestration/orchestrator-loop-tick.md",
  "plugin/loop/fast-mode-loop-tick.md",
  "plugin/loop/manager-loop-tick.md",
  "plugin/loop/orchestrator-loop-tick.md",
  "orchestration/orchestrator-tick-core.md",
  "orchestration/fast-mode-tick-core.md",
  "orchestration/manager-tick-core.md"
];
function gateSurface(root) {
  const instrumentsDir = path2.join(root, "plugin", "scripts");
  let instruments = [];
  if (fs.existsSync(instrumentsDir)) {
    instruments = fs.readdirSync(instrumentsDir).filter((f) => f.endsWith(".ts") || f.endsWith(".sh")).map((f) => path2.join("plugin", "scripts", f)).sort();
  }
  return [...DEFAULT_SURFACE, ...instruments];
}
var FAMILY_BASELINE = { 1: 2, 2: 13, 3: 15, 4: 21, 5: 43 };
function detectFamily1(line) {
  return /pgrep\s+-f\s+['"][^'"]+['"]/.test(line) || /grep\s+-f\s+['"][^'"]+['"]/.test(line);
}
function detectFamily2(line) {
  if (/grep\s+-c/.test(line) && /(0\s*=|[-=]{1,2}\s*0\b|返回\s*0|永远返回\s*0|0\s*命中)/.test(line)) {
    return true;
  }
  if (/(零命中|0\s*命中)/.test(line) && /(没发生|不存在|无数据|nothing)/.test(line)) {
    return true;
  }
  return false;
}
function detectFamily3(line) {
  if (line.includes("PIPESTATUS")) return false;
  const qi = line.indexOf("$?");
  if (qi === -1) return false;
  const pi = line.indexOf("|");
  return pi !== -1 && pi < qi;
}
function detectFamily4(line) {
  const hasCmdlineCrossCheck = /cmdline|is_test_cmdline|双读|dual\.read|argv/.test(line);
  if (!hasCmdlineCrossCheck) {
    if (/(pgrep|grep)\s+-[cx]{1,2}\s+node(-MainThread)?\b/.test(line)) return true;
    if (/\bcomm=(node|MainThread)\b/.test(line)) return true;
    if (/(\.test\(comm\)|readFileSync\([^)]*["']comm["'])/.test(line) && /\bnode\b|MainThread/.test(line)) return true;
  }
  if (!line.includes("comm=")) return false;
  const grepTok = line.match(/grep\s+-[cx]{1,2}\s+([A-Za-z_][A-Za-z0-9_-]*)/);
  if (grepTok && !grepTok[1].includes("-")) return true;
  const commVal = line.match(/comm=([A-Za-z_][A-Za-z0-9_-]*)/);
  if (commVal && !commVal[1].includes("-")) return true;
  return false;
}
var FRESHNESS_TOKENS = /\b(stat\b|mtime|mmin|-nt\b|find\b|age\b|finishedAt|freshen|newer|freshness)\b|陈旧|滞后|新鲜度|距今/;
var SUITE_STATE_ASSERTION = /\bstate\s*(?:!==|===|==|!=|=|:)\s*(?:['"]?)(running|green|red)(?:['"]?)/;
var SUITE_MECHANISM = /full-suite-state|suite-state|--state-dir|state-dir|state-file|derived-view|聚合快照/;
function detectFamily5(line) {
  const fileRef = /(full-suite-state|state\.json|state-file|derived-view|聚合快照)/.test(line) || /\.json\b/.test(line) && !/\.jsonl/.test(line);
  const valueAssert = SUITE_STATE_ASSERTION.test(line) && SUITE_MECHANISM.test(line);
  if (!fileRef && !valueAssert) return false;
  if (!/(读|read|assert|断言|判断|判定)/.test(line) && !valueAssert) return false;
  if (/(写|write|append|>>)/.test(line)) return false;
  if (!/(state|状态|在跑|正在跑|green|red|当前|实时)/.test(line)) return false;
  if (FRESHNESS_TOKENS.test(line)) return false;
  return true;
}
var DETECTORS = {
  1: detectFamily1,
  2: detectFamily2,
  3: detectFamily3,
  4: detectFamily4,
  5: detectFamily5
};
function scanText(text, relFile = "<input>") {
  const byFamily = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const fam of FAMILIES) {
      if (DETECTORS[fam.id](line)) {
        byFamily[fam.id].push({ file: relFile, line: i + 1, text: line.trim() });
      }
    }
  }
  return byFamily;
}
function scanFiles(files) {
  const out = [];
  for (const f of files) {
    if (!fs.existsSync(f)) throw new Error(`scan file not found: ${f}`);
    out.push({ relFile: f, byFamily: scanText(fs.readFileSync(f, "utf8"), f) });
  }
  return out;
}
function aggregate(results) {
  const byFamily = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  for (const r of results) {
    for (const fam of FAMILIES) {
      byFamily[fam.id].push(...r.byFamily[fam.id]);
    }
  }
  for (const fam of FAMILIES) {
    byFamily[fam.id].sort((a, b) => a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1);
  }
  const counts = {};
  for (const fam of FAMILIES) counts[fam.id] = byFamily[fam.id].length;
  return { byFamily, counts };
}
var usage = `instrument-failure-check.ts \u2014 \u7BA1\u7406\u8005\u4EEA\u5668\u5931\u6548\u4E94\u65CF\u7684\u673A\u68B0\u68C0\u51FA\u5668
(gap-manager-instrument-failures-need-mechanical-detection-not-carefulness)

Usage:
  node --experimental-strip-types instrument-failure-check.ts --scan <file...> [--json]
      measure mode \u2014 print one FAMILY-<n> line per detected family + per-hit detail. Exit 0.
  node --experimental-strip-types instrument-failure-check.ts --gate [--root <dir>] [--json]
      static-tier gate \u2014 scan gateSurface(root) = DEFAULT_SURFACE \u222A plugin/scripts/*.{ts,sh}
      (AC3); require (a) all 5 families \u22651 hit (band), (b) each family \u2264 FAMILY_BASELINE[n]
      (shrink-only). Exit 1 on violation.

Exit codes: 0 PASS/measure \xB7 1 gate FAIL \xB7 2 usage/env error.`;
function main(argv) {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) helpExit(usage);
  const asJson = args.includes("--json");
  const root = resolveRoot(flagValue(args, "--root"));
  const scanIdx = args.indexOf("--scan");
  if (scanIdx !== -1) {
    const files = args.slice(scanIdx + 1).filter((a) => !a.startsWith("--"));
    if (files.length === 0) {
      console.error(usage);
      return 2;
    }
    const resolved = files.map((f) => path2.isAbsolute(f) ? f : path2.join(root, f));
    let results;
    try {
      results = scanFiles(resolved);
    } catch (e) {
      console.error(`instrument-failure-check: ${e.message}`);
      return 2;
    }
    const { byFamily, counts } = aggregate(results);
    const detected = FAMILIES.filter((f) => counts[f.id] > 0);
    if (asJson) {
      console.log(
        JSON.stringify(
          {
            mode: "scan",
            files,
            detectedFamilies: detected.map((f) => f.id),
            counts,
            hits: Object.fromEntries(
              FAMILIES.map((f) => [f.id, byFamily[f.id].map((h) => ({ file: h.file, line: h.line, text: h.text }))])
            )
          },
          null,
          2
        )
      );
    } else {
      for (const f of FAMILIES) {
        if (counts[f.id] > 0) {
          const first = byFamily[f.id][0];
          console.log(
            `FAMILY-${f.id}: ${f.name} \u2014 ${counts[f.id]} hit(s), first at ${first.file}:${first.line}`
          );
        }
      }
      for (const f of FAMILIES) {
        if (counts[f.id] === 0) continue;
        console.log(`  FAMILY-${f.id} hits:`);
        for (const h of byFamily[f.id]) console.log(`    ${h.file}:${h.line}: ${h.text.slice(0, 110)}`);
      }
    }
    return 0;
  }
  if (args.includes("--gate")) {
    const relSurface = gateSurface(root);
    const files = relSurface.map((f) => path2.join(root, f));
    const missing = files.filter((f) => !fs.existsSync(f));
    if (missing.length > 0) {
      console.error(`instrument-failure-check: --gate surface missing files under --root ${root}:`);
      for (const m of missing) console.error(`  ${m}`);
      return 2;
    }
    let results;
    try {
      results = scanFiles(files);
    } catch (e) {
      console.error(`instrument-failure-check: ${e.message}`);
      return 2;
    }
    const { byFamily, counts } = aggregate(results);
    const bandFailures = FAMILIES.filter((f) => counts[f.id] === 0);
    const shrinkFailures = FAMILIES.filter((f) => counts[f.id] > FAMILY_BASELINE[f.id]);
    const ok = bandFailures.length === 0 && shrinkFailures.length === 0;
    if (asJson) {
      console.log(
        JSON.stringify(
          {
            mode: "gate",
            ok,
            files: relSurface,
            counts,
            baselines: FAMILY_BASELINE,
            bandFailures: bandFailures.map((f) => f.id),
            shrinkFailures: shrinkFailures.map((f) => ({ family: f.id, detected: counts[f.id], baseline: FAMILY_BASELINE[f.id] })),
            hits: Object.fromEntries(
              FAMILIES.map((f) => [f.id, byFamily[f.id].map((h) => ({ file: h.file, line: h.line, text: h.text }))])
            )
          },
          null,
          2
        )
      );
    } else {
      for (const f of FAMILIES) {
        const c = counts[f.id];
        const b = FAMILY_BASELINE[f.id];
        const status = c === 0 ? "NO-DETECTION" : c > b ? "ABOVE-BASELINE" : "ok";
        console.log(`  FAMILY-${f.id}: detected=${c} baseline=${b}  ${status}`);
      }
      if (ok) {
        console.log("instrument-failure-check --gate: PASS \u2014 5/5 families mechanically detectable, no shrink-only violation");
      } else {
        console.log("instrument-failure-check --gate: FAIL \u2014 see FAMILY lines above");
        if (bandFailures.length) {
          console.log(`  band violation: family/ies ${bandFailures.map((f) => f.id).join(",")} have 0 mechanical detections (the \xA74 family is no longer detectable)`);
        }
        for (const f of shrinkFailures) {
          console.log(`  shrink-only violation: family ${f.id} detected ${counts[f.id]} > baseline ${FAMILY_BASELINE[f.id]} \u2014 a NEW failure-form instance entered the documented surface`);
        }
      }
    }
    return ok ? 0 : 1;
  }
  console.error(usage);
  return 2;
}
if (isDirectEntry(import.meta, void 0, "instrument-failure-check")) {
  process.exitCode = main(process.argv);
}
export {
  DEFAULT_SURFACE,
  DETECTORS,
  FAMILIES,
  FAMILY_BASELINE,
  FRESHNESS_TOKENS,
  aggregate,
  detectFamily1,
  detectFamily2,
  detectFamily3,
  detectFamily4,
  detectFamily5,
  gateSurface,
  main,
  scanFiles,
  scanText
};
