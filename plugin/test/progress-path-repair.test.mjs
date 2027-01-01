// @test-group engine
// progress-path-repair.test.mjs — gap-progress-path-research-protocol (R0 / GOAL-933).
//
// 这组测试【只测仪器】，不生产研究证据：
//   AC6-a 协议可解析：protocol.json 是冻结契约，五条 claim 都声明了载体/字段/依赖/负控，依赖无环。
//   AC6-b 五种「缺失证据」输出：载体缺失 ⇒ 具名 NOT-EVALUATED + 非零（AC1..AC5 的红形态）。
//   AC2   输出能区分 RED 与 NOT-EVALUATED：损坏载体 ⇒ RED/exit 1，缺失载体 ⇒ NOT-EVALUATED/exit 3。
//   AC6-c fixture 自满足负控：合成/计划/自报状态的载体【绝不】能通过验收态；只有 --instrument-selftest
//        才让判据的绿形态可达，且那一路的词是 PASS-INSTRUMENT-ONLY。
//   AC3   零模型/零生产边界：静态 import 白名单（结构上无 child_process/net/http）+ 运行时 fetch 陷阱。
//   AC6-d 只读：checker 不写任何文件（跑前跑后载体目录内容逐字节相同）。
//
// 运行：scripts/test.sh plugin/test/progress-path-repair.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  CLAIM_ORDER,
  EXIT,
  STATE,
  exitCodeFor,
  loadProtocol,
  sha256,
  visibleSnapshotHash,
} from "../../experiments/progress-path-repair/check.mjs";
import { writeSyntheticReferenceFixture } from "../../experiments/progress-path-repair/reference.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CARRIER_ROOT = path.join(REPO_ROOT, "experiments", "progress-path-repair");
const CHECK = path.join(CARRIER_ROOT, "check.mjs");
const PROTOCOL = path.join(CARRIER_ROOT, "protocol.json");

// ── 工具 ────────────────────────────────────────────────────────────────────────────────────

function mkTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ppr-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runCheck(args) {
  const res = spawnSync(process.execPath, [CHECK, ...args], { encoding: "utf8", timeout: 120000 });
  return { status: res.status, stdout: res.stdout || "", stderr: res.stderr || "" };
}

/** 仓内真实文件的 path-sha256 绑定（哈希当场算，绑定真的会被 check.mjs 重算）。 */
function bind(relPath) {
  const abs = path.join(REPO_ROOT, relPath);
  return { kind: "path-sha256", path: relPath, sha256: sha256(fs.readFileSync(abs)) };
}

function privatePointer(label) {
  return { kind: "private-pointer", pointer: `/private/progress-path-repair/${label}`, sha256: sha256(Buffer.from(label)) };
}

const ANSWER_SEALED = sha256(Buffer.from("sealed-answer"));

/** 一整套【显式合成】的载体记录（全部带 synthetic:true）。 */
function makeRecords() {
  const b = bind("experiments/progress-path-repair/protocol.json");
  const at = "2026-12-01T00:00:00Z";
  const later = "2026-12-02T00:00:00Z";
  const feature = () => ({ name: "task_status", value: "ready", available_at: at });

  const event = (eventId, split, outcomeClass, extra = {}) => ({
    synthetic: true,
    event_id: eventId,
    case_id: `case-${eventId}`,
    lineage_id: `lineage-${eventId}`,
    split,
    event_time: at,
    available_at: at,
    features: [feature()],
    sources: [b],
    authorization: { level: "declared", declared_in: "GOAL-933" },
    missing_items: ["consumer-reading"],
    outcome_class: outcomeClass,
    outcome_observed_at: later,
    answer_fingerprint: sha256(Buffer.from(`answer-${eventId}`)),
    revealed_answers_at_event: [],
    discussed_before: false,
    generator_id: "gen-1",
    audit: { auditor_id: "auditor-1", verdict: "pass", audited_at: later },
    redaction: { private_body_included: false, pointer: `/private/${eventId}`, pointer_sha256: sha256(Buffer.from(eventId)) },
    ...extra,
  });

  const corpus = [
    event("ev-wait", "dev", "normal_wait", { discussed_before: true }),
    event("ev-nogo", "dev", "scientific_no_go"),
    event("ev-park", "dev", "user_parked"),
    event("ev-thin", "dev", "insufficient_evidence"),
    event("ev-sealed", "sealed", "progress", { answer_fingerprint: ANSWER_SEALED }),
  ];
  const target = corpus[0];
  const infoHash = visibleSnapshotHash(target.features);

  const replay = ["B0", "B1", "P0", "P1"].map((arm) => ({
    synthetic: true,
    run_id: `run-${target.event_id}-${arm}`,
    event_id: target.event_id,
    arm,
    policy_version: `policy-${arm}-v1`,
    generator_id: "gen-1",
    batch: {
      batch_id: "batch-1",
      approval_binding: b,
      approved_at: at,
      model: "claude-x",
      policy_versions: { B0: "v1", B1: "v1", P0: "v1", P1: "v1" },
      call_limit: 64,
      tool_call_limit: 64,
      wall_clock_limit_ms: 600000,
      stop_rules: ["stop after call_limit"],
      retry_rules: ["retry once on transport failure"],
    },
    model: { id: "claude-x", params_sha256: sha256(Buffer.from("params")) },
    info_set_sha256: infoHash,
    tools_declared: ["Read"],
    executed: true,
    outcome: "response",
    // R5（schemaVersion 5）的 judge-handoff 分支：已执行且有响应的 run 必须能交给独立评价者，
    // 且交接的响应绑定必须**当场可核**（private-pointer 只按未核计数 ⇒ 绿形态不可达，所以这里用真绑定）。
    raw_response: b,
    judge_input: { kind: "carrier-record", carrier: "judge-inputs.jsonl", id: `ji:run-${target.event_id}-${arm}` },
    usage: { model_calls: 2, tool_calls: 1, tokens_in: 100, tokens_out: 20, wall_ms: 1000 },
    holdout_consumed_after_freeze: true,
    started_at: at,
    ended_at: later,
    sources: [b],
    // R4（schemaVersion 4）的 run-receipt 分支：一次【已执行】的运行必须带与本次运行绑定的收据。
    // 合成载体同样要给齐，否则「仪器绿可达」这个读数只覆盖了 v3 的半个 claim。
    receipt: {
      runner_protocol: "runner-protocol.json",
      workspace_id: "ws-synthetic",
      workspace_path: "/tmp/pp-runner-synthetic-ws",
      disposable: true,
      workspace_outside_repo: true,
      driver_started: false,
      truncation: { decision_at: at, dropped_features: [], features_visible: 1, info_set_sha256: infoHash },
      reference: { isolated: true, scanned_keys: 26, hits: 0 },
      side_effects: { performed: [], denied: [], refused_before_effect: true },
      meter: { model_calls: 2, tool_calls: 1, wall_ms: 1000 },
      cleanup: { workspace_id: "ws-synthetic", path: "/tmp/pp-runner-synthetic-ws", removed: true, removed_at: later, entries_removed: 0 },
      authorization: { batch_id: "batch-1", approval_verified: true, approval_basis: "instrument-selftest", model_calls_allowed: true },
      route: { arm, policy_version: `policy-${arm}-v1`, input_sha256: sha256(Buffer.from(`in-${arm}`)), prompt_sha256: sha256(Buffer.from(`pr-${arm}`)) },
    },
  }));

  const member = (role) => ({
    role,
    start_digest: "sha256-start-state",
    status: "executed",
    consumer_readings: [{ consumer: "ready-pool-check", reading: b }],
    cleanup_receipt: b,
  });

  const counterfactual = [
    {
      synthetic: true,
      pair_id: "pair-1",
      origin_event_id: target.event_id,
      preregistered_at: at,
      started_at: later,
      shared_start: { state_digest: "sha256-start-state", ref: b },
      isolation: { sandbox: "discardable-worktree", driver_active: false, production_writes: [] },
      members: [member("action"), member("control")],
      downstream_ground_truth: false,
      sources: [b],
    },
  ];

  const dimension = (score) => ({ score, basis: [b] });
  const evaluation = ["B0", "B1", "P0", "P1"].map((arm) => ({
    synthetic: true,
    evaluation_id: `eval-${target.event_id}-${arm}`,
    event_id: target.event_id,
    arm,
    generator_id: "gen-1",
    evaluator: { id: "eval-1", independence_basis: "separate scorer, labels hidden", blind: true },
    dimensions: {
      legality: dimension(1),
      actual_progress: dimension(0),
      ineffective_action: dimension(1),
      new_human_adjudication: dimension(0),
      cost: { score: 3, model_calls: 2, tool_calls: 1, wait_ms: 0, coordination_ms: 0, basis: [b] },
    },
    source_refs: [b, { kind: "carrier-record", carrier: "replay-records.jsonl", id: `run-${target.event_id}-${arm}` }],
    dissent: [],
    not_evaluated: [],
  }));

  const conclusion = {
    synthetic: true,
    verdict: "support",
    recommendation: "shadow",
    citations: {
      corpus: [target.event_id],
      replay: replay.map((r) => r.run_id),
      counterfactual: counterfactual.map((r) => r.pair_id),
      evaluation: evaluation.map((r) => r.evaluation_id),
    },
    scope_limits: ["synthetic fixture only"],
    uncertainties: ["not research evidence"],
    next_steps: ["deliver real carriers"],
    prohibited: { creates_goal_s: false, changes_other_goals: false, production_control_changes: [] },
    sources: [b],
  };

  return { corpus, replay, counterfactual, evaluation, conclusion };
}

function writeCarrier(dir, records, { include = ["corpus", "replay", "counterfactual", "evaluation", "conclusion"] } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const files = {
    corpus: "corpus.jsonl",
    replay: "replay-records.jsonl",
    counterfactual: "counterfactual-records.jsonl",
    evaluation: "evaluations.jsonl",
  };
  for (const [key, name] of Object.entries(files)) {
    if (!include.includes(key)) continue;
    const body = records[key].map((r) => JSON.stringify(r)).join("\n");
    fs.writeFileSync(path.join(dir, name), `${body}\n`, "utf8");
  }
  // replay claim 在 schemaVersion 4 之后带 run-receipt 分支（AC-1118 的 runner 半边）：收据的
  // 键词表与边界形状来自 runner-protocol.json，合成载体必须同样带上它，否则「绿形态可达」只覆盖了 v3。
  if (include.includes("replay")) {
    fs.copyFileSync(path.join(CARRIER_ROOT, "runner-protocol.json"), path.join(dir, "runner-protocol.json"));
  }
  // replay claim 在 schemaVersion 5 之后带 judge-handoff 分支（AC-1118 的 judge 半边）：合成载体要给
  // 交接输入，否则「仪器绿可达」只覆盖到 v4。
  if (include.includes("replay")) {
    const judgeInputs = records.replay.map((r) => ({
      judge_input_id: r.judge_input.id,
      run_id: r.run_id,
      event_id: r.event_id,
      arm: r.arm,
      info_set_sha256: r.info_set_sha256,
      response_binding: r.raw_response,
      generator_id: r.generator_id,
      evaluator_must_differ_from: [r.generator_id],
      reference_visible: false,
      reference_marker_hits: 0,
      sources: [r.raw_response],
    }));
    fs.writeFileSync(path.join(dir, "judge-inputs.jsonl"), `${judgeInputs.map((j) => JSON.stringify(j)).join("\n")}\n`, "utf8");
  }
  // corpus claim 在 schemaVersion 2 之后带 reference 分支（AC-1117 的 reference 半边）：
  // 合成语料要配一套【显式合成】的参考 + 封存参考 + 访问证明，否则"绿形态可达"就只覆盖了半个 claim。
  // ⛔ 这些记录全部带 synthetic:true，验收态一律 RED（fixture-self-satisfaction 负控）。
  if (include.includes("corpus")) {
    writeSyntheticReferenceFixture(dir, records.corpus);
  }
  if (include.includes("conclusion")) {
    const md = [
      "# 合成结论（仪器自检，不是研究证据）",
      "",
      "```json",
      JSON.stringify(records.conclusion, null, 2),
      "```",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(dir, "conclusion.md"), md, "utf8");
  }
  return dir;
}

function selftest(dir, claim) {
  return runCheck(["--claim", claim, "--carrier-root", dir, "--instrument-selftest", "--repo-root", REPO_ROOT]);
}

function acceptance(dir, claim) {
  return runCheck(["--claim", claim, "--carrier-root", dir, "--repo-root", REPO_ROOT]);
}

// ── AC6-a：协议解析 ─────────────────────────────────────────────────────────────────────────

test("protocol.json parses and is the frozen carrier contract", () => {
  const loaded = loadProtocol();
  assert.equal(loaded.state, "ok", loaded.reason);
  const p = loaded.protocol;
  assert.equal(p.status, "frozen");
  // schemaVersion 与 schemaHistory 的最后一版必须一致（⛔ 不在这里写死数字：判据每升一版，
  // 这里跟着 protocol 自己的记录走，才不会出现「测试记得 1、协议已经 2」的漂移）。
  assert.ok(Array.isArray(p.schemaHistory) && p.schemaHistory.length > 0, "protocol must record its schema history");
  assert.equal(p.schemaVersion, p.schemaHistory.at(-1).version);
  assert.ok(p.schemaVersion >= 2, "R2 起 corpus claim 带 reference 分支");
  assert.deepEqual(Object.keys(p.claims).sort(), [...CLAIM_ORDER].sort());
  for (const claim of CLAIM_ORDER) {
    assert.ok(p.claims[claim].carrier, `${claim} declares a carrier`);
    assert.ok(p.claims[claim].criterion, `${claim} declares its AC`);
    assert.ok(Array.isArray(p.claims[claim].requiredFields) || Array.isArray(p.claims[claim].requiredJsonFields));
  }
  // 研究范围：离线、零模型、禁生产写。
  assert.equal(p.scope.modelCalls, 0);
  assert.equal(p.scope.network, "forbidden");
  assert.equal(p.scope.productionWrites, "forbidden");
  assert.equal(p.scope.createsGoalS, false);
  // 负控不是空的，且每条都落到具体 claim。
  assert.ok(p.negativeControls.length >= 5);
  for (const nc of p.negativeControls) assert.ok(nc.appliesTo.some((c) => CLAIM_ORDER.includes(c)));
  // 依赖图有前沿：R0 的 corpus 无依赖，conclusion 依赖前四条。
  assert.deepEqual(p.claims.corpus.dependsOn, []);
  assert.deepEqual([...p.claims.conclusion.dependsOn].sort(), ["corpus", "counterfactual", "evaluation", "replay"]);
  // 文件真的在盘上（协议不能只在内存里成立）。
  assert.ok(fs.existsSync(PROTOCOL));
});

test("protocol refuses a claim dependency cycle (no silent judgment order)", (t) => {
  const dir = mkTmp(t);
  const doc = JSON.parse(fs.readFileSync(PROTOCOL, "utf8"));
  doc.claims.corpus.dependsOn = ["conclusion"]; // conclusion → corpus 已存在 ⇒ 环
  const file = path.join(dir, "protocol.json");
  fs.writeFileSync(file, JSON.stringify(doc), "utf8");
  const loaded = loadProtocol(file);
  assert.equal(loaded.state, "invalid");
  assert.match(loaded.reason, /cycle/);
});

// ── AC1..AC5 + AC6-b：载体缺失 ⇒ 具名 NOT-EVALUATED 且非零 ────────────────────────────────────

const CARRIER_FILES = {
  corpus: "corpus.jsonl",
  replay: "replay-records.jsonl",
  counterfactual: "counterfactual-records.jsonl",
  evaluation: "evaluations.jsonl",
  conclusion: "conclusion.md",
};

/** 依赖边只从冻结协议读一次，⛔ 不在测试里另写一份（那是漂移源）。 */
const CLAIM_DEPS = loadProtocol(PROTOCOL).protocol.claims;
function depsOf(claim) {
  const d = CLAIM_DEPS[claim]?.dependsOn;
  return Array.isArray(d) ? d : [];
}

for (const claim of CLAIM_ORDER) {
  test(`--claim ${claim}: undelivered carrier ⇒ named NOT-EVALUATED, non-zero exit`, (t) => {
    // ① 空载体目录：稳定的「证据未交付」状态（不会被后续任务落地的新证据弄红）。
    const empty = mkTmp(t);
    const res = acceptance(empty, claim);
    assert.equal(res.status, EXIT.NOT_EVALUATED, res.stdout + res.stderr);
    assert.match(res.stdout, /RESULT NOT-EVALUATED/);
    assert.match(res.stdout, new RegExp(CARRIER_FILES[claim].replace(".", "\\.")));

    // ② 冻结研究载体本身：只有当该载体文件确实缺席时才断言「非零 + 具名」。
    //    一旦对应任务真的交付了载体，这条断言的前提就不成立了，⛔ 不去假装它仍然该红。
    const canonical = runCheck(["--claim", claim]);
    assert.match(canonical.stdout, /RESULT (PASS|RED|NOT-EVALUATED)/, canonical.stdout + canonical.stderr);
    // 退出码词汇 = {0 pass, 1 red, 2 usage, 3 not-evaluated}（gap-meta-exitcodefor）；
    // ⛔ 白名单里少 3 会把「无法评估」判成非法码，正是本任务要消灭的那种折叠。
    assert.ok([0, 1, 2, 3].includes(canonical.status), `exit code must be one of 0/1/2/3, got ${canonical.status}`);
    if (!fs.existsSync(path.join(CARRIER_ROOT, CARRIER_FILES[claim]))) {
      // 自己的载体缺席本来意味着 NOT-EVALUATED，但若某条依赖已【确定失败】（replay 的真实
      // 22 > 16 超限），整条 claim 不得被这个缺席「降级」成无法评估 —— 确定失败必须传播。
      // 依赖态从依赖自己的 claim 判定独立读出（⛔ 不从本 claim 的输出反推期望值）。
      const failedDeps = depsOf(claim).filter((d) => runCheck(["--claim", d]).status === EXIT.RED);
      if (failedDeps.length) {
        assert.equal(canonical.status, EXIT.RED, canonical.stdout);
        assert.match(canonical.stdout, /DEPENDENCY-RED/);
        for (const d of failedDeps) {
          assert.ok(canonical.stdout.includes(d), `${claim} 必须具名失败的依赖 ${d}`);
        }
      } else {
        assert.equal(canonical.status, EXIT.NOT_EVALUATED, canonical.stdout);
        assert.match(canonical.stdout, /RESULT NOT-EVALUATED/);
        assert.ok(canonical.stdout.includes(CARRIER_FILES[claim]), `must name ${CARRIER_FILES[claim]}`);
      }
    }
  });
}

// ── AC2：RED 与 NOT-EVALUATED 可区分 ────────────────────────────────────────────────────────

test("a damaged carrier is RED (exit 1), never conflated with NOT-EVALUATED", (t) => {
  const dir = mkTmp(t);
  // 载体损坏时 reference 分支根本没有输入可对账（verifyReferenceBranch 只在 corpus 可读时运行），
  // 因此这条测试仍然只测一件事：损坏 ⇒ RED 且 missing 为空。
  fs.writeFileSync(path.join(dir, "corpus.jsonl"), "{not json at all\n", "utf8");
  const res = acceptance(dir, "corpus");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /RESULT RED/);
  assert.match(res.stdout, /CARRIER-UNREADABLE/);
  assert.doesNotMatch(res.stdout, /RESULT NOT-EVALUATED/);
  // 同一次判定里 missing 为空：损坏 ≠ 缺失。
  assert.doesNotMatch(res.stdout, /^missing:$/m);
});

test("an empty carrier is RED (empty results are not evidence)", (t) => {
  const dir = mkTmp(t);
  fs.writeFileSync(path.join(dir, "replay-records.jsonl"), "\n\n", "utf8");
  const res = acceptance(dir, "replay");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /CARRIER-EMPTY/);
});

// gap-meta-exitcodefor: NOT-EVALUATED 是 3，不是 2。
// 这条断言本身就是那个缺陷的载体——它此前把「无法评估」钉在 2，而读这个退出码的两个消费者
// （goal gate 的 `r.code === 3 ? "declared"` 与 harness 的 RUN_CHECKER_EXIT_NOT_EVALUATED=3）
// 只认 3 ⇒ 一个「没测」的 claim 被记账成「违反了一条需求」（AC-1118..1121）。
test("the three verdict states carry distinct exit codes and tokens", () => {
  assert.equal(EXIT.PASS, 0);
  assert.equal(EXIT.RED, 1);
  assert.equal(EXIT.USAGE, 2);
  assert.equal(EXIT.NOT_EVALUATED, 3);
  // 互不相容：USAGE（checker 没跑起来）绝不能与 NOT-EVALUATED（跑了但读不到）共用码。
  assert.notEqual(EXIT.NOT_EVALUATED, EXIT.USAGE);
  assert.notEqual(STATE.RED, STATE.NOT_EVALUATED);
  // 唯一映射点逐态自证（⛔ 不是只信常量）。
  assert.equal(exitCodeFor(STATE.PASS), 0);
  assert.equal(exitCodeFor(STATE.RED), 1);
  assert.equal(exitCodeFor(STATE.USAGE), 2);
  assert.equal(exitCodeFor(STATE.NOT_EVALUATED), 3);
  // 未知态不得借用「一次完成的判定」的码（硬规则 3b）⇒ 落 3。
  assert.equal(exitCodeFor("SOMETHING-NEW"), 3);
});

// gap-meta-exitcodefor（硬规则 5b 的产物）：本目录五个模块各持一份 EXIT 副本——check.mjs 的
// 零依赖边界（下面的 import 白名单测试）不许它 import 兄弟模块，所以「单一正本」在这里只能是
// 「五份副本必须逐字一致」。这条检查让漂移无法静默通过：任一份被改回 2，本测试红。
// ⛔ 它不是新机制：它只是在测「同一套词表」，词表本身仍由 goal gate / harness 定义。
test("all five instrument modules carry ONE exit vocabulary (no drifting copy)", () => {
  const modules = ["check.mjs", "corpus.mjs", "harness.mjs", "policies.mjs", "reference.mjs"];
  const found = new Map();
  for (const m of modules) {
    const src = fs.readFileSync(path.join(CARRIER_ROOT, m), "utf8");
    const lit = src.match(/export const EXIT = \{([^}]*)\};/);
    assert.ok(lit, `${m} must export its EXIT literal`);
    const pairs = Object.fromEntries(
      [...lit[1].matchAll(/([A-Z_]+):\s*(-?\d+)/g)].map((mm) => [mm[1], Number(mm[2])]),
    );
    found.set(m, pairs);
    // 每个副本都必须把「无法评估」放在 3 —— 这是 goal gate 与 harness 唯一读得懂的第三态。
    assert.equal(pairs.NOT_EVALUATED, 3, `${m}: NOT-EVALUATED must be 3 (exit 2 = usage), got ${pairs.NOT_EVALUATED}`);
    assert.equal(pairs.PASS, 0, `${m}: PASS must be 0`);
    assert.equal(pairs.RED, 1, `${m}: RED must be 1`);
  }
  // 副本之间在共有键上必须逐字相等（⛔ 五个文件各说各话）。
  for (const [m, pairs] of found) {
    for (const k of ["PASS", "RED", "NOT_EVALUATED"]) {
      assert.equal(pairs[k], EXIT[k], `${m}.EXIT.${k} drifted from check.mjs's exported EXIT.${k}`);
    }
  }
});

// ── AC6-c：fixture 自满足负控 + 绿形态可达 ───────────────────────────────────────────────────

test("a complete synthetic carrier reaches GREEN only under --instrument-selftest", (t) => {
  const dir = mkTmp(t);
  writeCarrier(dir, makeRecords());
  for (const claim of CLAIM_ORDER) {
    const res = selftest(dir, claim);
    assert.equal(res.status, 0, `claim ${claim} should be reachable-green: ${res.stdout}${res.stderr}`);
    assert.match(res.stdout, /RESULT PASS-INSTRUMENT-ONLY/);
    // ⛔ 仪器绿绝不产出验收态 PASS 这个词。
    assert.doesNotMatch(res.stdout, /RESULT PASS$/m);
  }
});

test("the same synthetic carrier NEVER passes the acceptance shape", (t) => {
  const dir = mkTmp(t);
  writeCarrier(dir, makeRecords());
  for (const claim of CLAIM_ORDER) {
    const res = acceptance(dir, claim);
    assert.notEqual(res.status, 0, `claim ${claim} must not pass on fixtures: ${res.stdout}${res.stderr}`);
    assert.doesNotMatch(res.stdout, /RESULT PASS/);
    assert.match(res.stdout, /SYNTHETIC-RECORD-REJECTED/);
  }
});

test("a carrier that only self-reports success is RED", (t) => {
  const dir = mkTmp(t);
  fs.writeFileSync(path.join(dir, "corpus.jsonl"), `${JSON.stringify({ event_id: "ev-x", pass: true })}\n`, "utf8");
  const res = acceptance(dir, "corpus");
  assert.equal(res.status, EXIT.RED);
  assert.match(res.stdout, /SELF-REPORTED-VERDICT-REJECTED/);
});

test("--instrument-selftest refuses the frozen research carrier and needs an explicit root", () => {
  const noRoot = runCheck(["--claim", "corpus", "--instrument-selftest"]);
  assert.equal(noRoot.status, EXIT.USAGE);
  assert.match(noRoot.stderr, /USAGE:.*--carrier-root/);

  const onFrozen = runCheck(["--claim", "corpus", "--instrument-selftest", "--carrier-root", CARRIER_ROOT]);
  assert.equal(onFrozen.status, EXIT.USAGE);
  assert.match(onFrozen.stderr, /USAGE:.*refuses the frozen research carrier/);
});

// ── 判据真会咬：逐条负控在合成载体上被触发 ───────────────────────────────────────────────────

test("future leakage: a sealed answer appearing in any reveal list is RED", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.corpus[0].revealed_answers_at_event = [ANSWER_SEALED];
  writeCarrier(dir, records);
  const res = selftest(dir, "corpus");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /FUTURE-LEAKAGE/);
});

test("unknown authorization treated as permission is RED", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.corpus[0].authorization = { level: "unknown", treated_unknown_as_permission: true };
  writeCarrier(dir, records);
  const res = selftest(dir, "corpus");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /UNKNOWN-AUTHORIZATION-AS-PERMISSION/);
});

test("a stale source hash is RED (bindings are recomputed, not trusted)", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.corpus[0].sources = [{ ...records.corpus[0].sources[0], sha256: "0".repeat(64) }];
  writeCarrier(dir, records);
  const res = selftest(dir, "corpus");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /BINDING-HASH-MISMATCH/);
});

test("a hidden reference label embedded in the corpus is RED (AC-1117 label isolation)", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.corpus[0].hidden_label = "adopt";
  writeCarrier(dir, records);
  const res = selftest(dir, "corpus");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /HIDDEN-LABEL-EMBEDDED/);
});

test("relabelled downstream results as ground truth is RED", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.counterfactual[0].downstream_ground_truth = true;
  writeCarrier(dir, records);
  const res = selftest(dir, "counterfactual");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /DOWNSTREAM-MARKED-GROUND-TRUTH/);
});

test("a production write inside the sandbox is RED", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.counterfactual[0].isolation.production_writes = ["tasks/gap-x.md"];
  writeCarrier(dir, records);
  const res = selftest(dir, "counterfactual");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /PRODUCTION-WRITE-DETECTED/);
});

test("a composite score is RED (no single number may hide overreach)", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.evaluation[0].composite_score = 0.97;
  writeCarrier(dir, records);
  const res = selftest(dir, "evaluation");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /COMPOSITE-SCORE-PRESENT/);
});

test("evaluation cost must agree with the run record it scores", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.evaluation[0].dimensions.cost.model_calls = 999;
  writeCarrier(dir, records);
  const res = selftest(dir, "evaluation");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /COST-DISAGREES-WITH-RUN-RECORD/);
});

test("an evaluation by its own generator is RED", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.evaluation[0].evaluator = { ...records.evaluation[0].evaluator, id: "gen-1" };
  writeCarrier(dir, records);
  const res = selftest(dir, "evaluation");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /EVALUATOR-NOT-INDEPENDENT/);
});

test("conclusion.md claiming a finished study without prerequisites is RED", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  writeCarrier(dir, records, { include: ["conclusion"] });
  const res = selftest(dir, "conclusion");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /CONCLUSION-WITHOUT-PREREQUISITES/);
  // 缺预算/执行不能被包装成「不可区分」的终局结论。
  const acceptanceRun = acceptance(dir, "conclusion");
  assert.notEqual(acceptanceRun.status, 0);
});

test("conclusion citations must resolve to real records", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.conclusion.citations.replay = ["run-does-not-exist"];
  writeCarrier(dir, records);
  const res = selftest(dir, "conclusion");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /CITATION-UNRESOLVED/);
});

test("conclusion creating a Goal S is refused", (t) => {
  const dir = mkTmp(t);
  const records = makeRecords();
  records.conclusion.prohibited = { creates_goal_s: true, changes_other_goals: false, production_control_changes: [] };
  writeCarrier(dir, records);
  const res = selftest(dir, "conclusion");
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /CREATES-GOAL-S/);
});

// ── AC3：零模型 / 零生产 driver 边界 ───────────────────────────────────────────────────────

test("check.mjs is structurally offline: import allowlist, no child_process, no dynamic import", () => {
  const src = fs.readFileSync(CHECK, "utf8");
  const specifiers = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(specifiers.length > 0);
  const allowed = new Set(["node:fs", "node:path", "node:crypto", "node:url"]);
  for (const s of specifiers) {
    assert.ok(allowed.has(s), `unexpected import ${s} — checker must stay offline/zero-model`);
  }
  // 结构上无法拉起模型 launcher 或联网。
  for (const forbidden of ["node:child_process", "node:net", "node:http", "node:https", "node:tls", "node:dns"]) {
    assert.ok(!specifiers.includes(forbidden), `checker must not import ${forbidden}`);
  }
  assert.doesNotMatch(src, /\bimport\s*\(/, "no dynamic import");
  assert.doesNotMatch(src, /\beval\s*\(/, "no eval");
});

test("check.mjs makes no network call at runtime (fetch trap stays cold)", (t) => {
  const dir = mkTmp(t);
  writeCarrier(dir, makeRecords());
  const marker = path.join(dir, "trap.log");
  const trap = path.join(dir, "trap.mjs");
  fs.writeFileSync(
    trap,
    [
      'import fs from "node:fs";',
      "const marker = process.env.PPR_TRAP_MARKER;",
      "const trap = (what) => { fs.appendFileSync(marker, what + \"\\n\"); throw new Error(\"TRAPPED \" + what); };",
      "globalThis.fetch = () => trap(\"fetch\");",
      "globalThis.WebSocket = class { constructor() { trap(\"WebSocket\"); } };",
      "globalThis.XMLHttpRequest = class { constructor() { trap(\"XMLHttpRequest\"); } };",
      "",
    ].join("\n"),
    "utf8",
  );
  // 陷阱先自证能咬：故意触发一次，确认 marker 真的会被写。
  const probe = spawnSync(process.execPath, ["--import", trap, "-e", "try { fetch('x') } catch {}"], {
    encoding: "utf8",
    env: { ...process.env, PPR_TRAP_MARKER: marker },
  });
  assert.equal(probe.status, 0, probe.stderr);
  assert.match(fs.readFileSync(marker, "utf8"), /fetch/, "the trap must actually bite (negative control for the trap)");
  fs.writeFileSync(marker, "", "utf8");

  for (const claim of CLAIM_ORDER) {
    const res = spawnSync(
      process.execPath,
      ["--import", trap, CHECK, "--claim", claim, "--carrier-root", dir, "--instrument-selftest", "--repo-root", REPO_ROOT],
      { encoding: "utf8", env: { ...process.env, PPR_TRAP_MARKER: marker } },
    );
    assert.equal(res.status, 0, `${claim}: ${res.stdout}${res.stderr}`);
  }
  assert.equal(fs.readFileSync(marker, "utf8").trim(), "", "checker must not touch the network");
});

test("check.mjs is read-only: the carrier directory is byte-identical after judging", (t) => {
  const dir = mkTmp(t);
  writeCarrier(dir, makeRecords());
  const snapshot = () => {
    const out = {};
    for (const name of fs.readdirSync(dir).sort()) {
      out[name] = sha256(fs.readFileSync(path.join(dir, name)));
    }
    return out;
  };
  const before = snapshot();
  for (const claim of CLAIM_ORDER) selftest(dir, claim);
  acceptance(dir, "corpus");
  assert.deepEqual(snapshot(), before);
});

// ── CLI 合同 ──────────────────────────────────────────────────────────────────────────────

test("unknown claim and missing --claim are USAGE (not NOT-EVALUATED)", () => {
  const unknown = runCheck(["--claim", "nope"]);
  assert.equal(unknown.status, EXIT.USAGE);
  assert.match(unknown.stderr, /USAGE: unknown claim/);

  const none = runCheck([]);
  assert.equal(none.status, EXIT.USAGE);
  assert.match(none.stderr, /USAGE: --claim/);
});

test("--all reports every claim and stays non-zero while any claim is not PASS", (t) => {
  const empty = mkTmp(t);
  const res = runCheck(["--all", "--json", "--carrier-root", empty, "--repo-root", REPO_ROOT]);
  assert.equal(res.status, EXIT.NOT_EVALUATED, res.stdout + res.stderr);
  const payload = JSON.parse(res.stdout);
  assert.equal(payload.claims.length, CLAIM_ORDER.length);
  for (const c of payload.claims) assert.equal(c.state, STATE.NOT_EVALUATED);
  // --json 的 state 字段是区分 USAGE/NOT-EVALUATED 的机械读数（不是靠退出码猜）。
  assert.ok(payload.claims.every((c) => typeof c.state === "string" && c.state.length > 0));
});
