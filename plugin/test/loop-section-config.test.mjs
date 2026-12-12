// @test-group engine
// loop-section-config.test.mjs — the contract for plugin/scripts/loop-section-config.ts, the ONE
// `.quay/config.yml` `loop.<section>:` read envelope, plus the recurrence guard for the
// semantic-dedup-scan finding that made it necessary
// (`discovery-config-reader-template`, runId `semantic-dedup-scan-1793943196283`).
//
// WHAT THIS PINS, AND WHY EACH HALF IS SEPARATELY NECESSARY:
//   (a) 三态不同形（硬规则 3b）：「没写这一段」(`present:false`) 与「写了但读不了/写坏了」
//       (`present:true` + `error`) 必须是两个不同形的读数。⛔ 特别是 **文件存在但读不出来**
//       （EACCES/EISDIR…）不得退化成一个 `present:false`——那正是「我读不到」伪装成「它说没有」。
//   (b) 解析器只在**段真的被声明**时才被调用；读失败短路上抛，⛔ 不拿 `null` 去喂解析器。
//   (c) 段级判定归解析器，信封不重判；解析器的 `error` 原样透出（`present:true`）。
//   (d) **复发守卫**：全族读取器在「配置文件存在但读不出来」这一臂上必须给出**同一个**读数。
//       这一臂是判别力的来源——把信封复制回调用点的读者会走它自己的 `catch { return
//       {present:false,…} }`（或直接抛出），本文件立刻变红。⛔ 只断言「绿」的测试区分不了
//       「共享实现」与「十四份恰好都对的拷贝」。
//   (e) 位置判据：模板指纹在 plugin/scripts 里只剩**枚举出来的**那几处；新增一份拷贝 ⇒
//       文件集合变大 ⇒ 红（这是这条 finding 复发时的报警器）。

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  LOOP_CONFIG_REL,
  readLoopSectionRaw,
  readLoopSectionConfig,
} from "../scripts/loop-section-config.ts";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.join(SCRIPT_DIR, "..", "scripts");

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────
// 每个 mkdtemp 根登记在案、模块收尾统一删（`tmp-leak-pairing-check` 要求每个 mkdtemp 都有配对清理）。
const tmpRoots = [];
after(() => {
  for (const r of tmpRoots) {
    try {
      fs.rmSync(r, { recursive: true, force: true });
    } catch {
      /* best-effort：清理失败不该把一次绿的测试变红 */
    }
  }
});
function workspace(configText) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "loop-section-config-"));
  tmpRoots.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  if (configText !== null) fs.writeFileSync(path.join(root, LOOP_CONFIG_REL), configText, "utf8");
  return root;
}
/** A `.quay/config.yml` that EXISTS but cannot be READ (a directory, so `readFileSync` fails with
 *  EISDIR on every platform and for every user — ⛔ not a chmod, which root ignores). */
function unreadableWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "loop-section-config-unreadable-"));
  tmpRoots.push(root);
  fs.mkdirSync(path.join(root, LOOP_CONFIG_REL), { recursive: true });
  return root;
}

// ── (a)/(b)/(c) the envelope's own contract ─────────────────────────────────────────────────────────

test("raw — no config file / no `loop:` / no section are ALL `present:false`, and are NOT errors", () => {
  const noFile = workspace(null);
  assert.deepEqual(readLoopSectionRaw(noFile, "anything"), { present: false, section: null, error: null });

  const noLoop = workspace("providers: {native: {}}\n");
  assert.deepEqual(readLoopSectionRaw(noLoop, "anything"), { present: false, section: null, error: null });

  const noSection = workspace("loop:\n  board: native\n");
  assert.deepEqual(readLoopSectionRaw(noSection, "anything"), { present: false, section: null, error: null });

  // A `null` section body (`any:` with nothing after it) reads the same as an absent key.
  const emptySection = workspace("loop:\n  anything:\n");
  assert.deepEqual(readLoopSectionRaw(emptySection, "anything"), { present: false, section: null, error: null });
});

test("raw — a DECLARED section hands back its raw value, unparsed by this module", () => {
  const root = workspace("loop:\n  arch_discovery:\n    enabled: true\n    since_days: 7\n");
  const read = readLoopSectionRaw(root, "arch_discovery");
  assert.equal(read.present, true);
  assert.equal(read.error, null);
  assert.deepEqual(read.section, { enabled: true, since_days: 7 });
});

test("raw — malformed YAML and a non-mapping `loop:` are `present:true` + error, never `present:false`", () => {
  const bad = readLoopSectionRaw(workspace("loop: [\n"), "x");
  assert.equal(bad.present, true);
  assert.match(bad.error ?? "", /malformed YAML/);

  const badLoop = readLoopSectionRaw(workspace("loop: just-a-string\n"), "x");
  assert.equal(badLoop.present, true);
  assert.match(badLoop.error ?? "", /'loop:' must be a mapping/);
});

test("raw — an UNREADABLE config file is `present:true` + error (硬规则 3b negative control)", () => {
  // ⛔ The direction that matters: this used to read as `present:false` in several of the family's
  // copies, i.e. "nobody declared the section", which is the same face as "合格/未配置".
  const read = readLoopSectionRaw(unreadableWorkspace(), "x");
  assert.equal(read.present, true, "an unreadable file is NOT absence");
  assert.notEqual(read.error, null);
  assert.match(read.error ?? "", /could not be read/);
});

test("raw — an empty / non-string section key is a PROGRAMMING error and throws", () => {
  const root = workspace("loop:\n  x: 1\n");
  assert.throws(() => readLoopSectionRaw(root, ""), /non-empty string/);
  assert.throws(() => readLoopSectionRaw(root, "   "), /non-empty string/);
  assert.throws(() => readLoopSectionRaw(root, undefined), /non-empty string/);
});

test("join — the parser runs ONLY for a declared section, and its verdict is passed through", () => {
  const absent = workspace("loop:\n  board: native\n");
  let calls = 0;
  const spy = (raw) => {
    calls += 1;
    return { config: { saw: raw }, error: null };
  };
  assert.deepEqual(readLoopSectionConfig(absent, "s", spy), { present: false, config: null, error: null });
  assert.equal(calls, 0, "the parser must not be called for an absent section");

  const declared = workspace("loop:\n  s:\n    k: 1\n");
  const ok = readLoopSectionConfig(declared, "s", spy);
  assert.equal(calls, 1);
  assert.deepEqual(ok, { present: true, config: { saw: { k: 1 } }, error: null });

  // A read error SHORT-CIRCUITS: the parser is never handed `null` as though that were the section.
  const unreadable = unreadableWorkspace();
  calls = 0;
  const err = readLoopSectionConfig(unreadable, "s", spy);
  assert.equal(calls, 0, "the parser must not be called when the file could not be read");
  assert.equal(err.present, true);
  assert.match(err.error ?? "", /could not be read/);

  // A parser-level refusal keeps `present:true` and carries the parser's own message.
  const bad = workspace("loop:\n  s:\n    k: nope\n");
  const refused = readLoopSectionConfig(bad, "s", () => ({ config: null, error: "s.k must be a number" }));
  assert.deepEqual(refused, { present: true, config: null, error: "s.k must be a number" });
});

// ── (d) THE RECURRENCE GUARD: the whole family answers the unreadable arm identically ───────────────
//
// Every entry below used to carry its own copy of the 1154-char envelope. They differ only in their
// loop key and their parser — so on the SAME fixture (a workspace whose `.quay/config.yml` exists but
// cannot be read) they must now all answer `present:true` + a non-null `error`. A reader that goes
// back to owning the envelope by hand fails HERE: the old copies either threw or said `present:false`.
const FAMILY = [
  { file: "arch-discovery-routine.ts", exportName: "readArchDiscoveryConfig", key: "arch_discovery" },
  { file: "discovery-method-routine.ts", exportName: "readDiscoveryMethodConfig", key: "discovery_method" },
  { file: "open-semantic-discovery-routine.ts", exportName: "readOpenSemanticDiscoveryConfig", key: "open_semantic_discovery" },
  { file: "resource-anomaly-detector.ts", exportName: "readResourceDiagnosticConfig", key: "resource_diagnostic" },
  { file: "design-evolution-readings.ts", exportName: "readDesignEvolutionConfig", key: "design_evolution_readings" },
  { file: "touches-relax-config.ts", exportName: "readTouchesRelaxConfig", key: "touches_relax" },
  { file: "cross-project-dogfood-routine.ts", exportName: "readCrossProjectDogfoodConfig", key: "cross_project_dogfood" },
  { file: "quality-gate-driver.ts", exportName: "readArchitectureReviewConfig", key: "architecture_review" },
  { file: "quality-gate-driver.ts", exportName: "readArchCoverageConfig", key: "arch_coverage_report" },
  { file: "quality-gate-driver.ts", exportName: "readArchCycleConfig", key: "arch_cycle_report" },
  { file: "quality-gate-driver.ts", exportName: "readAdrEnforcementConfig", key: "adr_enforcement_report" },
  { file: "quality-gate-driver.ts", exportName: "readInstrumentDecayConfig", key: "instrument_decay" },
  // 2026-12-10 之后新增、仍带手抄信封的两个读取点（硬规则 5b：同族新拷贝必须一并收编）：
  { file: "host-readiness-probe.ts", exportName: "readHostReadinessConfig", key: "host_readiness" },
  { file: "throughput-ab-refresh-routine.ts", exportName: "readThroughputAbRefreshConfig", key: "throughput_ab_refresh" },
];

test("family — every loop-section reader DELEGATES: same verdict on absent / unreadable", async () => {
  const mods = new Map();
  for (const { file } of FAMILY) {
    if (mods.has(file)) continue;
    mods.set(file, await import(path.join(SCRIPTS_DIR, file)));
  }
  const unreadable = unreadableWorkspace();
  const absent = workspace("providers: {}\n");
  for (const { file, exportName, key } of FAMILY) {
    const fn = mods.get(file)[exportName];
    assert.equal(typeof fn, "function", `${file} must export ${exportName}`);

    // absent ⇒ present:false, no error (the default-off posture, whatever the parser defaults are).
    const a = fn(absent);
    assert.equal(a.present, false, `${exportName}: an absent section must read present:false`);
    assert.equal(a.error, null, `${exportName}: absence is legal, never an error`);

    // UNREADABLE ⇒ present:true + error. This is the arm that only a shared implementation satisfies.
    const u = fn(unreadable);
    assert.equal(u.present, true, `${exportName} (loop.${key}) must not report an unreadable config as absent`);
    assert.notEqual(u.error, null, `${exportName} (loop.${key}) must carry a fail-closed error`);
    assert.match(u.error, /could not be read/);
  }
});

// ── (e) POSITION: the template lives in ONE place ────────────────────────────────────────────────────
//
// 按**位置**判定（硬规则 2），不按关键词：读的是 plugin/scripts/*.ts 的**源码文本里那一行**。
// 这份集合是【枚举】，不是布尔——新增一份拷贝会让集合变大而红，而不是被"存在性检查"吞掉。
// 残留三处，在案且不是本模板：
//   · probe-routine.ts         — `loop.routines` 是**抛错**契约（fail-closed throw），不返回三态；
//   · suite-params.ts          — 读的是**顶层 `suite:`**，不是 `loop.<section>`，且缺席返回 `{}`；
//   · fan-in-push-lag-check.ts — `loop.push_lag_threshold_ms` 是 `null | {ms} | {error}` 哨兵契约。
// 三者本任务未迁（契约不同），但它们的指纹留在集合里，所以它们**再加一份拷贝**也会红。
const LOOP_MAPPING_FINGERPRINT = "'loop:' must be a mapping";
const MALFORMED_FINGERPRINT = "config.yml is malformed YAML";
const EXPECTED_LOOP_MAPPING_FILES = ["loop-section-config.ts", "probe-routine.ts"];
const EXPECTED_MALFORMED_FILES = ["fan-in-push-lag-check.ts", "probe-routine.ts", "suite-params.ts"];

function filesContaining(fingerprint) {
  return fs
    .readdirSync(SCRIPTS_DIR)
    .filter((n) => n.endsWith(".ts"))
    .filter((n) => fs.readFileSync(path.join(SCRIPTS_DIR, n), "utf8").includes(fingerprint))
    .sort();
}

test("position — the loop-section envelope's fingerprints live in exactly the enumerated files", () => {
  const loopMapping = filesContaining(LOOP_MAPPING_FINGERPRINT);
  assert.deepEqual(
    loopMapping,
    EXPECTED_LOOP_MAPPING_FILES,
    `a NEW copy of the loop-section envelope appeared (or one left): ${loopMapping.join(", ")} — ` +
      `route it through loop-section-config.ts instead of copying the envelope`,
  );
  const malformed = filesContaining(MALFORMED_FINGERPRINT);
  assert.deepEqual(
    malformed,
    EXPECTED_MALFORMED_FILES,
    `a NEW .quay/config.yml parse site appeared (or one left): ${malformed.join(", ")}`,
  );
  // 零计数的配套动作（硬规则 2）：谓词对一个【已知为真】的样本必须命中——否则上面两个 deepEqual
  // 只是在比较两个空集。
  assert.ok(loopMapping.includes("loop-section-config.ts"), "the fingerprint predicate must match the module itself");
});

test("position — every family reader names the shared module and no longer owns the envelope", () => {
  for (const { file } of FAMILY) {
    const src = fs.readFileSync(path.join(SCRIPTS_DIR, file), "utf8");
    assert.ok(src.includes('from "./loop-section-config.ts"'), `${file} must import the shared envelope`);
    assert.ok(
      !src.includes(LOOP_MAPPING_FINGERPRINT),
      `${file} still carries a copy of the envelope's \`loop:\` walk`,
    );
  }
});
