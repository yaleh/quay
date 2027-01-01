// @test-group engine
// progress-path-conclusion.test.mjs — R8 研究结论（gap-progress-path-research-conclusion / GOAL-933 / AC-1121）。
//
// 这组测试**不发起任何模型调用**：它只读冻结载体，并用 `conclude.mjs` 的纯判定函数与冻结 checker
// 把结论**独立地再算一遍**。
//
// AC1：checker 在真实载体上校验结论报告 —— 引用逐条解析到 R5/R6/R7 的真实记录，任一前置未完成/
//      未绑定/仅有计划 ⇒ 非零退出。
// AC2：报告分开列明证据、解释、不确定性、适用范围、成本、建议；三个合法 verdict 都可达。
// AC3：缺预算/缺真实运行产物**不会**被记成终局不确定性、conclusion pass 或研究成功。
// AC4：结论生成不创建 Goal S、不改其它 goal、不启用生产访问；任何成本节省声明都必须有实测来源。
//
// 写法纪律（硬规则 4 推论三）：凡「证明判据可达」的用例，输入一律是**显式构造的比较读数或临时载体副本**，
// 并在断言里写清「这不是研究证据」；⛔ 不让夹具冒充真实载体，⛔ 也不用合成输入产出任何 verdict 写进研究载体。
//
// 两个「域」必须分清（本文件最重要的一条阅读前提）：
//   · 共享根域（无 --batch）= 只承载 R5 历史诊断批次（22 = 16 + 6 > 16）⇒ replay 永久 RED；
//   · 研究批次域（--batch batch-r5b-20270101）= 合规批次 ⇒ 四条前置全 PASS。
//   结论的计算域是后者；共享根域下的红不是报告缺陷，是域不匹配（见 conclusion.md §0 的告警）。
//
// 运行：node --test plugin/test/progress-path-conclusion.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  CARRIER_BASENAME,
  COMPARISON_DIMENSIONS,
  EXIT,
  NOT_CONCLUSIVE,
  PREREQUISITE_CLAIMS,
  RECOMMENDATIONS,
  STATE,
  VERDICTS,
  buildConclusion,
  compareDimension,
  decideVerdict,
  extractBlock,
  guardCostClaims,
  guardProhibitions,
  guardTerminalUncertainty,
  guardWriteTarget,
  recomputePrerequisites,
  renderMarkdown,
  resolveScope,
} from "../../experiments/progress-path-repair/conclude.mjs";
import { CLAIM_ORDER, evaluateClaim } from "../../experiments/progress-path-repair/check.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CARRIER_ROOT = path.join(REPO_ROOT, "experiments", "progress-path-repair");
const CONCLUDE = path.join(CARRIER_ROOT, "conclude.mjs");
const CHECK = path.join(CARRIER_ROOT, "check.mjs");
const CARRIER_MD = path.join(CARRIER_ROOT, CARRIER_BASENAME);

const RESEARCH_BATCH = "batch-r5b-20270101";
const DIAGNOSTIC_BATCH = "batch-r5-20261231";

// ── 工具 ────────────────────────────────────────────────────────────────────────────────────

function mkTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ppr8-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * 每个用例自己的载体副本（⛔ 绝不写进研究载体：那是真实现场）。
 *
 * `tasks/` 与 `goals/` 以**符号链接**接回主检出：语料/参考的 `path-sha256` 依据指向 `tasks/*.md`，
 * 不接回去副本里的 corpus claim 会因 `BINDING-PATH-MISSING` 变红——那是**副本不完整**，
 * 不是被测行为，会把断言污染成噪声。
 */
function evidenceCopy(t) {
  const root = mkTmp(t);
  const dest = path.join(root, "experiments", "progress-path-repair");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(CARRIER_ROOT, dest, { recursive: true });
  for (const dir of ["tasks", "goals"]) {
    const src = path.join(REPO_ROOT, dir);
    if (fs.existsSync(src)) fs.symlinkSync(src, path.join(root, dir));
  }
  return { root, carrier: dest };
}

function runScript(script, args, opts = {}) {
  const r = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
  return {
    code: r.status,
    out: r.stdout,
    err: r.stderr,
    json: (() => {
      try {
        return JSON.parse(r.stdout);
      } catch {
        return null;
      }
    })(),
  };
}

function check(claim, extra = []) {
  return runScript(CHECK, ["--claim", claim, "--json", ...extra]);
}

function conclude(args) {
  return runScript(CONCLUDE, args);
}

/** 报告里机读块（checker 只读这一块）。 */
function reportBlock(file = CARRIER_MD) {
  const parsed = extractBlock(fs.readFileSync(file, "utf8"));
  assert.equal(parsed.state, "ok", `conclusion.md 必须带一个 json 围栏机读块：${parsed.reason || ""}`);
  return parsed.block;
}

function citedIds(block) {
  return Object.values(block.citations || {}).flat();
}

/** 真实现场（只读）：现成的结论模型。 */
function realModel() {
  return buildConclusion({ repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT });
}

/** 显式构造的一份「四前置全 PASS + 指定逐维读数」输入（⛔ 不是研究证据，只用于让规则可达）。 */
function syntheticInputs(overrides = {}) {
  const prerequisites = { claims: {}, all_pass: true, blocked: [] };
  for (const claim of PREREQUISITE_CLAIMS) {
    prerequisites.claims[claim] = { claim, state: STATE.PASS, carrier: `${claim}.jsonl`, reasons: [], missing: [] };
  }
  const armTable = {};
  for (const [arm, value] of Object.entries({ B0: 1, B1: 1, P0: 1, P1: 1 })) {
    armTable[arm] = {};
    for (const dim of COMPARISON_DIMENSIONS) armTable[arm][dim.key] = value;
  }
  const measurements = {
    arms: Object.keys(armTable),
    repair_arms: ["P0", "P1"],
    baseline_arms: ["B0", "B1"],
    arm_table: armTable,
    hostile_or_absent: false,
    sequential_feedback: { state: "not-evaluated", reason: "synthetic" },
    dissent: 0,
    not_evaluated: 0,
  };
  const comparison = COMPARISON_DIMENSIONS.map((dim) =>
    compareDimension(dim, armTable, { repairArms: measurements.repair_arms, baselineArms: measurements.baseline_arms }),
  );
  return { prerequisites, measurements, comparison, ...overrides };
}

/** 在指定维度上把修复臂读数设成 [lo, hi]、基线 [blo, bhi]，其余维度保持相等。 */
function withReadings(dimension, repair, baseline) {
  const base = syntheticInputs();
  base.measurements.arm_table.P0[dimension] = repair[0];
  base.measurements.arm_table.P1[dimension] = repair[1];
  base.measurements.arm_table.B0[dimension] = baseline[0];
  base.measurements.arm_table.B1[dimension] = baseline[1];
  base.comparison = COMPARISON_DIMENSIONS.map((dim) =>
    compareDimension(dim, base.measurements.arm_table, { repairArms: base.measurements.repair_arms, baselineArms: base.measurements.baseline_arms }),
  );
  return base;
}

// ══ AC1：checker 校验结论载体 —— 引用解析、前置齐全、域正确 ═══════════════════════════════════

test("AC1: 研究批次域上，冻结 checker 重算结论载体并逐条解析引用", () => {
  const block = reportBlock();
  const res = check("conclusion", ["--batch", RESEARCH_BATCH]);
  assert.equal(res.code, EXIT.PASS, `${res.out}${res.err}`);

  // 引用**逐条**解析：读数必须等于报告自己声明的引用条数（⛔ 不写死 43 这种会随载体漂移的数字）。
  const total = citedIds(block).length;
  assert.ok(total > 0, "报告必须引用真实记录 id");
  assert.equal(res.json.readings.resolved_citations, total, "报告里每一条引用都必须在对应载体里解析到");
  // 来源绑定逐条当场重算（path + sha256），⛔ 不是「文件存在」。
  assert.equal(res.json.readings.verified_source_bindings, block.sources.length);
  assert.equal(res.json.readings.unverified_private_bindings, 0);
  assert.equal(res.json.readings.verdict, block.verdict);
  assert.equal(res.json.readings.recommendation, block.recommendation);

  // 四条前置在报告与 checker 两侧必须同一读数（两份判定同源）。
  for (const claim of PREREQUISITE_CLAIMS) {
    assert.equal(res.json.dependencies[claim], STATE.PASS, `checker 侧 ${claim}`);
    assert.equal(block.prerequisites[claim].state, STATE.PASS, `报告侧 ${claim}`);
  }
});

test("AC1: 前置未完成（共享根只承载历史诊断批次）⇒ 具名非零退出，⛔ 不是 PASS", () => {
  const res = check("conclusion");
  // 共享根域：R5 历史批次 22 > 16 ⇒ replay RED ⇒ conclusion 不可能 PASS。
  assert.notEqual(res.code, EXIT.PASS, "前置未完成时结论 claim 不得 exit 0");
  const codes = res.json.reasons.map((r) => r.code);
  assert.ok(codes.includes("DEPENDENCY-RED"), `reasons=${JSON.stringify(codes)}`);
  assert.ok(codes.includes("CONCLUSION-WITHOUT-PREREQUISITES"), `reasons=${JSON.stringify(codes)}`);
  assert.equal(res.json.dependencies.replay, STATE.RED);
  // 历史诊断批次的角色是**冻结登记**：它不是「换个数就变研究证据」的东西。
  const replay = check("replay", ["--batch", DIAGNOSTIC_BATCH]);
  const replayCodes = (replay.json?.reasons || []).map((r) => r.code);
  assert.ok(replayCodes.includes("BATCH-TOTAL-BUDGET-EXCEEDED") || replayCodes.includes("BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH"), `reasons=${JSON.stringify(replayCodes)}`);
});

test("AC1: 引用解析不到真实记录时具名 RED（⛔ 文件存在不等于引用成立）", (t) => {
  const { root, carrier } = evidenceCopy(t);
  const file = path.join(carrier, CARRIER_BASENAME);
  const block = reportBlock(file);
  block.citations.replay = [...block.citations.replay, "run-does-not-exist"];
  fs.writeFileSync(file, renderMarkdown(block), "utf8");

  const res = check("conclusion", ["--batch", RESEARCH_BATCH, "--repo-root", root, "--carrier-root", carrier]);
  assert.equal(res.code, EXIT.RED);
  const hit = res.json.reasons.find((r) => r.code === "CITATION-UNRESOLVED");
  assert.ok(hit, `reasons=${JSON.stringify(res.json.reasons.map((r) => r.code))}`);
  assert.match(hit.detail, /run-does-not-exist/);
});

test("AC1: 合成/计划标记、自报判定、缺产物一律进不了验收态", (t) => {
  const { root, carrier } = evidenceCopy(t);
  const file = path.join(carrier, CARRIER_BASENAME);
  const base = reportBlock(file);

  // ① synthetic 标记（「计划/夹具」不是证据）
  const synthetic = { ...base, synthetic: true };
  fs.writeFileSync(file, renderMarkdown(synthetic), "utf8");
  const r1 = check("conclusion", ["--batch", RESEARCH_BATCH, "--repo-root", root, "--carrier-root", carrier]);
  assert.equal(r1.code, EXIT.RED);
  assert.ok(r1.json.reasons.some((r) => r.code === "SYNTHETIC-RECORD-REJECTED"), JSON.stringify(r1.json.reasons.map((r) => r.code)));

  // ② 自报判定（"我通过了"）
  const selfReport = { ...base, verified: true };
  fs.writeFileSync(file, renderMarkdown(selfReport), "utf8");
  const r2 = check("conclusion", ["--batch", RESEARCH_BATCH, "--repo-root", root, "--carrier-root", carrier]);
  assert.equal(r2.code, EXIT.RED);
  assert.ok(r2.json.reasons.some((r) => r.code === "SELF-REPORTED-VERDICT-REJECTED"), JSON.stringify(r2.json.reasons.map((r) => r.code)));

  // ③ 载体缺失（删掉整份报告）
  fs.rmSync(file);
  const r3 = check("conclusion", ["--batch", RESEARCH_BATCH, "--repo-root", root, "--carrier-root", carrier]);
  assert.notEqual(r3.code, EXIT.PASS);
  assert.equal(r3.json.state, STATE.NOT_EVALUATED, "缺载体 = 未评估（3），⛔ 不是「不」（1），更不是 PASS");
});

// ══ AC2：报告分开列明证据/解释/不确定性/适用范围/成本/建议；三个 verdict 都可达 ══════════════

test("AC2: 报告的六类披露彼此分开，且每一类都能单独被读", () => {
  const block = reportBlock();

  // 证据：逐 claim 一行，且带载体路径 + 重算读数。
  for (const claim of PREREQUISITE_CLAIMS) {
    const p = block.prerequisites[claim];
    assert.ok(p && typeof p.carrier === "string" && p.carrier.length > 0, `${claim}: 必须点名载体`);
    assert.ok(p.readings && Object.keys(p.readings).length > 0, `${claim}: 必须带重算读数`);
    assert.ok(CLAIM_ORDER.includes(claim));
  }
  // 解释：逐维比较，每一维都有方向与分离判定（⛔ 没有合成总分）。
  assert.equal(block.comparison.length, COMPARISON_DIMENSIONS.length);
  for (const row of block.comparison) {
    assert.ok(["repair-better", "repair-worse", "overlap", "not-evaluated"].includes(row.separation), row.separation);
    assert.ok(["lower-better", "higher-better"].includes(row.direction));
  }
  assert.deepEqual(
    block.comparison.map((r) => r.dimension).sort(),
    COMPARISON_DIMENSIONS.map((d) => d.key).sort(),
    "报告的比较维度必须与模块声明的维度同集合（⛔ 不许事后摘掉某个维度）",
  );
  // 不确定性：每一条都带 kind + 理由 + 影响面，且**没有** terminal 标记。
  assert.ok(block.uncertainties.length > 0);
  for (const u of block.uncertainties) {
    assert.ok(typeof u.kind === "string" && u.kind.length > 0);
    assert.ok(typeof u.reason === "string" && u.reason.length > 10, `${u.id}: 未评估/不确定必须写理由`);
    assert.notEqual(u.terminal, true, `${u.id}: 缺值不得记成终局不确定性`);
  }
  // 适用范围：非空，且明确点出样本量与方法限制。
  assert.ok(block.scope_limits.length >= 3);
  assert.ok(block.scope_limits.some((s) => /样本量/.test(s)));
  assert.ok(block.scope_limits.some((s) => /不是统计检验/.test(s)));
  // 成本：逐条 measured 标记 + 缺值带理由。
  assert.ok(block.cost.length > 0);
  assert.ok(block.cost.some((c) => c.measured === true));
  for (const c of block.cost) if (c.measured !== true) assert.ok(typeof c.reason === "string" && c.reason.length > 10, `${c.metric}: 未测量必须写理由`);
  // 建议：枚举值 + 理由。
  assert.ok(RECOMMENDATIONS.includes(block.recommendation));
  assert.ok(Array.isArray(block.recommendation_basis) && block.recommendation_basis.length > 0);
  // 散文侧同样把这六节分开写（人读的那一半不许塌成一段）。
  const text = fs.readFileSync(CARRIER_MD, "utf8");
  for (const heading of ["## 1. 证据", "## 2. 解释", "## 3. 不确定性", "## 5. 成本", "## 6. 适用范围与限制", "## 7. 建议与下一步"]) {
    assert.ok(text.includes(heading), `conclusion.md 缺少分节：${heading}`);
  }
});

test("AC2: 三个合法 verdict 都可达（规则不是单向的；合成输入，⛔ 不是研究证据）", () => {
  // ① 支持：修复臂在推进质量某一维上严格更好，且没有维度严格更差。
  const support = decideVerdict(withReadings("predictions_grounded_in_input", [9, 9], [3, 4]));
  assert.equal(support.verdict, "support");
  assert.equal(support.verdict_state, "measured");

  // ② 反驳：修复臂在某一维上严格更差（成本方向同理）。
  const refute = decideVerdict(withReadings("total_cost_usd", [0.9, 0.95], [0.1, 0.12]));
  assert.equal(refute.verdict, "refute");

  // ③ 不可区分：全部维度区间重叠。
  const flat = decideVerdict(syntheticInputs());
  assert.equal(flat.verdict, "indistinguishable");
  assert.ok(flat.basis.length >= COMPARISON_DIMENSIONS.length, "不可区分必须逐维给出「为什么不能区分」");
  assert.ok(flat.basis.every((b) => /区间重叠/.test(b.detail)));

  // 三个 verdict 都在词表内、且互不相同（⛔ 不是同一个值的三个别名）。
  assert.deepEqual([...new Set([support.verdict, refute.verdict, flat.verdict])].sort(), [...VERDICTS].sort());
});

test("AC2: 真实报告的 verdict 就是判定函数在同一读数上的输出（⛔ 报告不是另写的一版）", () => {
  const model = realModel();
  const replay = recomputePrerequisites({ repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT });
  const scope = resolveScope({ repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT });
  assert.equal(scope.state, "single", "恰好一个可作研究证据的批次");
  assert.equal(scope.scope.batch_id, RESEARCH_BATCH);
  // 共享根域（同一个函数、不指定域）确实拿不到全 PASS —— 与前一个用例互为对照。
  assert.equal(replay.all_pass, false, "共享根域的 replay 是 RED（历史诊断批次）");

  const rebuilt = decideVerdict({
    prerequisites: { all_pass: true, blocked: [], claims: model.prerequisites },
    comparison: model.comparison,
    measurements: { hostile_or_absent: false },
  });
  assert.equal(rebuilt.verdict, model.verdict);
});

// ══ AC3：缺预算/缺运行产物 ⛔ 不得写成终局不确定、conclusion pass 或研究成功 ═════════════════

test("AC3: 同一组读数，任何一条前置变红 ⇒ verdict 回到 not-conclusive（⛔ 不是 indistinguishable）", () => {
  const model = realModel();
  const comparison = model.comparison;
  const good = decideVerdict({
    prerequisites: { all_pass: true, blocked: [] },
    comparison,
    measurements: { hostile_or_absent: false },
  });
  assert.ok(VERDICTS.includes(good.verdict), "前置齐全时三值之一");

  // 只翻一个前置（replay 变 RED）：读数一字未改，verdict 就必须回到 not-conclusive。
  const blocked = decideVerdict({
    prerequisites: {
      all_pass: false,
      blocked: [{ claim: "replay", state: STATE.RED, reason: "BATCH-TOTAL-BUDGET-EXCEEDED", carrier: "replay-records.jsonl" }],
    },
    comparison,
    measurements: { hostile_or_absent: false },
  });
  assert.equal(blocked.verdict, NOT_CONCLUSIVE);
  assert.equal(blocked.verdict_state, "blocked-by-prerequisites");
  assert.ok(!VERDICTS.includes(blocked.verdict), "缺预算/缺运行不得占用三个合法结论中的任何一个");
  // 报告侧守卫也要拒：一个声称 indistinguishable 却没有实测状态的块。
  const forged = { ...model, verdict: "indistinguishable", verdict_state: "blocked-by-prerequisites", indistinguishable_basis: [] };
  const guard = guardTerminalUncertainty(forged).map((r) => r.code);
  assert.ok(guard.includes("VERDICT-WITHOUT-MEASUREMENT"), JSON.stringify(guard));
  assert.ok(guard.includes("INDISTINGUISHABLE-WITHOUT-BASIS"), JSON.stringify(guard));
});

test("AC3: 读数不全（某维度缺值）⇒ not-conclusive，⛔ 不用 0 补齐", () => {
  const inputs = syntheticInputs();
  inputs.measurements.arm_table.P1.total_cost_usd = null; // 「没测到」
  inputs.comparison = COMPARISON_DIMENSIONS.map((dim) =>
    compareDimension(dim, inputs.measurements.arm_table, { repairArms: inputs.measurements.repair_arms, baselineArms: inputs.measurements.baseline_arms }),
  );
  const row = inputs.comparison.find((r) => r.dimension === "total_cost_usd");
  assert.equal(row.separation, "not-evaluated", "缺值 ⇒ 该维未评估（⛔ 不填 0 冒充测量）");
  const decision = decideVerdict(inputs);
  assert.equal(decision.verdict, NOT_CONCLUSIVE);
  assert.equal(decision.verdict_state, "incomplete-readings");
  assert.equal(decision.basis[0].code, "DIMENSION-NOT-EVALUATED:total_cost_usd");
});

test("AC3: 拿掉批次（模拟真实运行产物缺失）⇒ 报告是 not-conclusive 且 checker 不 PASS", (t) => {
  const { root, carrier } = evidenceCopy(t);
  fs.rmSync(path.join(carrier, "batches"), { recursive: true, force: true });
  fs.rmSync(path.join(carrier, CARRIER_BASENAME), { force: true });

  const written = conclude(["--write", "--repo-root", root, "--carrier-root", carrier]);
  assert.equal(written.code, EXIT.PASS, `${written.out}${written.err}`);

  const block = reportBlock(path.join(carrier, CARRIER_BASENAME));
  assert.equal(block.status, NOT_CONCLUSIVE);
  assert.equal(block.verdict, NOT_CONCLUSIVE);
  assert.ok(!VERDICTS.includes(block.verdict));
  assert.ok(block.blocking_prerequisites.length > 0, "必须点名哪条前置没完成");
  assert.ok(block.blocking_prerequisites.every((b) => typeof b.claim === "string" && b.claim.length > 0));
  // 报告不得出现任何「研究成功」形状的字样。
  assert.ok(!("success" in block) && !("pass" in block) && !("verified" in block));
  assert.deepEqual(guardTerminalUncertainty(block), []);

  const res = check("conclusion", ["--repo-root", root, "--carrier-root", carrier]);
  assert.notEqual(res.code, EXIT.PASS, "缺真实运行产物的域里结论 claim 不得 PASS");
  assert.equal(res.json.state, STATE.RED);
  assert.ok(res.json.reasons.some((r) => r.code === "CONCLUSION-WITHOUT-PREREQUISITES"));
});

test("AC3: 守卫具名拒绝「缺值写成终局不确定」", () => {
  const bad = {
    verdict: NOT_CONCLUSIVE,
    verdict_state: "blocked-by-prerequisites",
    uncertainties: [{ id: "x", kind: "unmeasured", reason: "缺预算", terminal: true }],
  };
  const codes = guardTerminalUncertainty(bad).map((r) => r.code);
  assert.deepEqual(codes, ["TERMINAL-UNCERTAINTY-RECORDED"]);
  // 真实报告里没有这一条（对照组）。
  assert.deepEqual(guardTerminalUncertainty(realModel()), []);
});

// ══ AC4：不建 Goal S / 不改其它 goal / 不启用生产；成本声明必须有实测来源 ════════════════════

test("AC4: conclude.mjs 结构上离线（import 白名单、无 child_process/net、无动态 import/eval）", () => {
  const src = fs.readFileSync(CONCLUDE, "utf8");
  const specifiers = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(specifiers.length > 0);
  const allowed = new Set(["node:fs", "node:path", "node:url", "./check.mjs", "./evaluate.mjs", "./policies.mjs"]);
  for (const s of specifiers) assert.ok(allowed.has(s), `unexpected import ${s} — 结论生成器必须保持离线/零模型/零生产`);
  for (const forbidden of ["node:child_process", "node:net", "node:http", "node:https", "node:tls", "node:dns"]) {
    assert.ok(!specifiers.includes(forbidden), `must not import ${forbidden}`);
  }
  assert.doesNotMatch(src, /\bimport\s*\(/, "no dynamic import");
  assert.doesNotMatch(src, /\beval\s*\(/, "no eval");
});

test("AC4: 运行时零网络（fetch/WebSocket 陷阱对 conclude 保持冷）", (t) => {
  const dir = mkTmp(t);
  const marker = path.join(dir, "trap.log");
  const trap = path.join(dir, "trap.mjs");
  fs.writeFileSync(
    trap,
    [
      'import fs from "node:fs";',
      "const marker = process.env.PPR8_TRAP_MARKER;",
      'const trap = (what) => { fs.appendFileSync(marker, what + "\\n"); throw new Error("TRAPPED " + what); };',
      'globalThis.fetch = () => trap("fetch");',
      'globalThis.WebSocket = class { constructor() { trap("WebSocket"); } };',
      'globalThis.XMLHttpRequest = class { constructor() { trap("XMLHttpRequest"); } };',
      "",
    ].join("\n"),
    "utf8",
  );
  // 陷阱先自证能咬（负控的负控）。
  const probe = spawnSync(process.execPath, ["--import", trap, "-e", "try { fetch('x') } catch {}"], {
    encoding: "utf8",
    env: { ...process.env, PPR8_TRAP_MARKER: marker },
  });
  assert.equal(probe.status, 0, probe.stderr);
  assert.match(fs.readFileSync(marker, "utf8"), /fetch/, "the trap must actually bite");
  fs.writeFileSync(marker, "", "utf8");

  for (const args of [["--report"], ["--verify"]]) {
    const res = spawnSync(process.execPath, ["--import", trap, CONCLUDE, ...args], {
      encoding: "utf8",
      env: { ...process.env, PPR8_TRAP_MARKER: marker },
    });
    assert.equal(res.status, 0, `${args.join(" ")}: ${res.stdout}${res.stderr}`);
  }
  assert.equal(fs.readFileSync(marker, "utf8").trim(), "", "结论生成器不得触网");
});

test("AC4: 写盘面只有 conclusion.md —— tasks/ goals/ .quay/ 与仓外一律拒绝", (t) => {
  const { root, carrier } = evidenceCopy(t);
  const attempts = [
    path.join(root, "tasks", "gap-x.md"),
    path.join(root, "goals", "AC-x.md"),
    path.join(root, ".quay", "config.yml"),
    path.join(carrier, "other.md"),
    path.join(root, "conclusion.md"),
  ];
  for (const target of attempts) {
    const refusal = guardWriteTarget({ repoRoot: root, carrierRoot: carrier, target });
    assert.ok(typeof refusal === "string" && refusal.startsWith("refuse:"), `必须拒绝写 ${target}`);
  }
  const ok = path.join(carrier, CARRIER_BASENAME);
  assert.equal(guardWriteTarget({ repoRoot: root, carrierRoot: carrier, target: ok }), null);

  // 实跑一次 --write：写盘面之外一个字节都不许动（tasks/goals 是符号链接，按目标判）。
  const snapshot = (dir) => {
    const out = {};
    for (const name of fs.readdirSync(dir).sort()) {
      const abs = path.join(dir, name);
      const st = fs.lstatSync(abs);
      out[name] = st.isSymbolicLink() ? `link:${fs.readlinkSync(abs)}` : st.isFile() ? sha256Of(abs) : "dir";
    }
    return out;
  };
  const before = { carrier: snapshot(carrier), root: snapshot(root) };
  const res = conclude(["--write", "--repo-root", root, "--carrier-root", carrier]);
  assert.equal(res.code, EXIT.PASS, `${res.out}${res.err}`);
  const after = { carrier: snapshot(carrier), root: snapshot(root) };
  assert.deepEqual(after.root, before.root, "根目录（tasks/goals/.quay 所在层）不得有任何改动");
  for (const name of Object.keys(before.carrier)) {
    if (name === CARRIER_BASENAME) continue;
    assert.equal(after.carrier[name], before.carrier[name], `${name} 不得改动`);
  }
});

test("AC4: 禁止事项三项必须显式「未发生」，且守卫会拒绝违规", (t) => {
  const model = realModel();
  assert.deepEqual(model.prohibited, { creates_goal_s: false, changes_other_goals: false, production_control_changes: [] });
  assert.deepEqual(guardProhibitions(model), []);

  const cases = [
    [{ creates_goal_s: true, changes_other_goals: false, production_control_changes: [] }, "CREATES-GOAL-S"],
    [{ creates_goal_s: false, changes_other_goals: true, production_control_changes: [] }, "CHANGES-OTHER-GOALS"],
    [{ creates_goal_s: false, changes_other_goals: false, production_control_changes: ["worker-driver"] }, "PRODUCTION-CONTROL-CHANGE"],
    [undefined, "PROHIBITIONS-UNDECLARED"],
  ];
  for (const [prohibited, code] of cases) {
    assert.deepEqual(guardProhibitions({ prohibited }).map((r) => r.code), [code]);
  }
  // 报告里的「未发生」不是自报：prohibited 只描述本任务做了什么，判据由 AC-1121 的 checker 复算。
  void t;
});

test("AC4: 任何成本/节省声明都必须有实测来源，⛔ 不许估算", () => {
  const model = realModel();
  assert.deepEqual(guardCostClaims(model), []);
  for (const row of model.cost.filter((c) => c.measured)) {
    assert.ok(Array.isArray(row.sources) && row.sources.length > 0, `${row.metric}: 实测读数必须带来源绑定`);
    assert.ok(typeof row.measured_from === "string" && row.measured_from.includes("replay-records.jsonl"), `${row.metric}: 必须点名实测载体`);
  }
  // 缺来源 ⇒ 具名拒绝。
  const noSource = { ...model, cost: [{ ...model.cost[0], sources: [] }] };
  assert.deepEqual(guardCostClaims(noSource).map((r) => r.code), ["COST-WITHOUT-MEASURED-SOURCE"]);
  // 节省声明无实测来源 ⇒ 具名拒绝（这是本研究中唯一不能被估算的量）。
  const savings = { ...model, claimed_savings: [{ amount_usd: 1.23 }] };
  assert.deepEqual(guardCostClaims(savings).map((r) => r.code), ["COST-SAVING-WITHOUT-MEASUREMENT"]);
  // 未测量却没有理由 ⇒ 具名拒绝。
  const bare = { ...model, cost: [{ metric: "coordination_ms", measured: false }] };
  assert.deepEqual(guardCostClaims(bare).map((r) => r.code), ["COST-UNMEASURED-WITHOUT-REASON"]);
});

// ══ 报告 = 从载体重算（--verify），且写出是确定性的 ═══════════════════════════════════════════

test("报告可逐字节重算：--write 幂等，--verify 一致，篡改一个数字即 diverged", (t) => {
  const first = fs.readFileSync(CARRIER_MD, "utf8");
  const second = renderMarkdown(realModel());
  assert.equal(second, first, "同一份载体 ⇒ 同一份报告（⛔ 无时间戳/随机量）");

  const verify = conclude(["--verify"]);
  assert.equal(verify.code, EXIT.PASS, `${verify.out}${verify.err}`);
  assert.match(verify.out, /report-consistency: faithful/);
  assert.match(verify.out, /not a research PASS/, "一致性读数必须与「研究通过」分开表述");

  const { root, carrier } = evidenceCopy(t);
  const file = path.join(carrier, CARRIER_BASENAME);
  const block = reportBlock(file);
  block.comparison[0].separation = "repair-better"; // 只改一个判定
  fs.writeFileSync(file, renderMarkdown(block), "utf8");
  const tampered = conclude(["--verify", "--repo-root", root, "--carrier-root", carrier]);
  assert.equal(tampered.code, EXIT.RED);
  assert.match(tampered.out, /report-consistency: divergent/);
  assert.match(tampered.out, /REPORT-STALE-OR-TAMPERED/);
});

function sha256Of(file) {
  // 与 check.mjs 同一个摘要函数（⛔ 不引入第二套）。
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
