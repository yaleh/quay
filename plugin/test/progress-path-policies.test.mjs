// @test-group engine
// progress-path-policies.test.mjs — R3 四臂策略适配器（GOAL-933 / AC-1118 / task gap-progress-path-policy-adapters）。
//
// 判据分工（⛔ 测试不产出研究证据，只验适配器与判据的可达形态与被拒形态）：
//   AC2-a 四臂全部注册：B0/B1/P0/P1 在实现侧（policies.mjs）与契约侧（policy-schema.json）
//         以及协议侧（protocol.claims.replay.enums.arm）三处同集合，版本唯一。
//   AC2-b 只有预注册差异：同一事件的四臂渲染结果，逐对差异【恰好】等于 schema 声明的
//         pairwiseDeltas；不是「大致只在 instructions 上不同」。
//   AC2-c 相同可见字段与基础资源配置：input / info_set_sha256 / 预算 / 工具声明 / 适配接口 /
//         动作 schema / 权限面逐字段相同；任一臂被改动都必须被具名抓到。
//   AC3-a 候选请求不含 reference/score 字段：输入面与整记录面都扫（负控：注入 legal_actions 必红）。
//   AC3-b 不授予生产动作权限：capabilities 全 false、决策词表里没有生产动作、解析层具名拒绝。
//   AC3-c 测试里不触发 launcher 或模型调用：模块结构上无 child_process / 无 fetch / 无动态 import，
//         且运行时 fetch 陷阱保持冷（这条是结构性的，不是自觉）。
//   DoD   策略记录由真实实验载体产生：policy-records.jsonl 由 policies.mjs 从 corpus.jsonl 的真实
//         开发组事件渲染而成，--verify 重算逐字段一致；合成记录在验收态一律 RED。
//
// 运行：scripts/test.sh plugin/test/progress-path-policies.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { EXIT, STATE, loadProtocol } from "../../experiments/progress-path-repair/check.mjs";
import {
  ACTION_VOCABULARY,
  ARM_ORDER,
  POLICY_ADAPTERS,
  POLICY_RECORDS_FILE,
  PRIVATE_REASONING_KEY_SET,
  PRODUCTION_ACTION_SET,
  PolicyError,
  assertRegistryMatchesSchema,
  assertSameAcrossArms,
  buildPolicyRecords,
  checkAdapterRole,
  differingTopLevelKeys,
  findKeys,
  loadPolicySchema,
  manifest,
  parsePolicyAction,
  readCorpus,
  renderPolicyRequest,
  validateSchema,
  verifyDelivered,
} from "../../experiments/progress-path-repair/policies.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CARRIER_ROOT = path.join(REPO_ROOT, "experiments", "progress-path-repair");
const CHECK = path.join(CARRIER_ROOT, "check.mjs");
const POLICIES = path.join(CARRIER_ROOT, "policies.mjs");
const SCHEMA = path.join(CARRIER_ROOT, "policy-schema.json");
const RECORDS = path.join(CARRIER_ROOT, "policy-records.jsonl");

// ── 工具 ────────────────────────────────────────────────────────────────────────────────────

function mkTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-policies-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runCheck(args) {
  return spawnSync(process.execPath, [CHECK, ...args], { encoding: "utf8", timeout: 180000, cwd: REPO_ROOT });
}

function runPolicies(args) {
  return spawnSync(process.execPath, [POLICIES, ...args], { encoding: "utf8", timeout: 180000, cwd: REPO_ROOT });
}

/** 载体目录副本（负控用）：把整个研究目录抄一份，再只改要改的那一个文件。 */
function copyCarriers(t) {
  const dir = mkTmp(t);
  for (const f of fs.readdirSync(CARRIER_ROOT)) {
    const src = path.join(CARRIER_ROOT, f);
    if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(dir, f));
  }
  // replay 载体不存在于研究目录（R5 才交付）：副本里也不该有，⛔ 不凭空造。
  fs.rmSync(path.join(dir, "replay-records.jsonl"), { force: true });
  return dir;
}

function readJsonl(file) {
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function writeJsonl(file, records) {
  fs.writeFileSync(file, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");
}

function schemaDoc() {
  const loaded = loadPolicySchema(SCHEMA);
  assert.equal(loaded.state, "ok", "policy-schema.json 必须可读");
  return loaded.schema;
}

function corpusRecords() {
  const corpus = readCorpus();
  assert.equal(corpus.state, "ok", "corpus.jsonl 必须可读");
  return corpus.records;
}

const DEV_EVENTS = () => corpusRecords().filter((r) => r.split === "dev");
const SEALED_EVENTS = () => corpusRecords().filter((r) => r.split === "sealed");

/** 一次真实渲染所需的上下文（预算来自冻结批次授权，⛔ 测试不编数字）。 */
function renderContext() {
  const built = buildPolicyRecords({ repoRoot: REPO_ROOT });
  assert.equal(built.state, "ok", JSON.stringify(built.reasons || built.state));
  const corpus = corpusRecords();
  const dev = corpus.filter((r) => r.split === "dev");
  return { corpus, dev, batch: built.batch, runCount: dev.length * ARM_ORDER.length };
}

// ── AC2-a：四臂全部注册，且三处声明同集合 ───────────────────────────────────────────────────

test("B0/B1/P0/P1 are all registered with unique declared versions", () => {
  assert.deepEqual(Object.keys(POLICY_ADAPTERS).sort(), [...ARM_ORDER].sort(), "实现侧四臂");
  const schema = schemaDoc();
  assert.deepEqual(schema.arms.map((a) => a.arm).sort(), [...ARM_ORDER].sort(), "契约侧四臂");
  const protocol = loadProtocol();
  assert.equal(protocol.state, "ok");
  assert.deepEqual(protocol.protocol.claims.replay.enums.arm.sort(), [...ARM_ORDER].sort(), "协议侧四臂");

  const versions = Object.values(POLICY_ADAPTERS).map((a) => a.policy_version);
  assert.equal(new Set(versions).size, 4, "四个版本号必须互不相同（复用版本号 = 缺席伪装成在场）");
  for (const v of versions) assert.match(v, /^[a-z0-9]+(-[a-z0-9]+)*-v\d+$/, `版本号形态：${v}`);

  const schemaReasons = [...validateSchema(schema).reasons, ...assertRegistryMatchesSchema(schema)];
  assert.deepEqual(schemaReasons, [], "契约与实现必须逐项一致");
});

test("contract validation bites: dropping an arm / bumping one version is named, not silent", () => {
  const schema = JSON.parse(JSON.stringify(schemaDoc()));
  schema.arms = schema.arms.filter((a) => a.arm !== "P1");
  const dropped = validateSchema(schema).reasons.map((r) => r.code);
  assert.deepEqual(dropped, [], "validateSchema 只判结构；缺臂由协议对账判（见下一条断言）");
  const drift = assertRegistryMatchesSchema(schema).map((r) => r.code);
  assert.ok(drift.includes("POLICY-ARM-NOT-IN-SCHEMA"), `缺臂必须具名：${drift.join(",")}`);

  const bumped = JSON.parse(JSON.stringify(schemaDoc()));
  bumped.arms.find((a) => a.arm === "P0").policy_version = "p0-changed-v2";
  const codes = assertRegistryMatchesSchema(bumped).map((r) => r.code);
  assert.ok(codes.includes("POLICY-VERSION-DRIFT"), `版本漂移必须具名：${codes.join(",")}`);

  const widened = JSON.parse(JSON.stringify(schemaDoc()));
  widened.arms.find((a) => a.arm === "B1").delta_fields = ["instructions", "budget"];
  const widenedCodes = validateSchema(widened).reasons.map((r) => r.code);
  assert.ok(widenedCodes.includes("POLICY-DELTA-OUTSIDE-DECLARED-FIELDS"), "差异字段越界必须具名");
});

// ── AC2-b：只有预注册的政策差异 ─────────────────────────────────────────────────────────────

test("the four arms differ ONLY in the pre-registered fields (per real dev event)", () => {
  const { corpus, dev, batch, runCount } = renderContext();
  const schema = schemaDoc();
  const declaredPairs = new Map(schema.pairwiseDeltas.map((p) => [[...p.arms].sort().join("|"), [...p.differing].sort()]));
  let checkedPairs = 0;
  for (const event of dev) {
    const byArm = new Map(ARM_ORDER.map((arm) => [arm, renderPolicyRequest(arm, event, { corpusRecords: corpus, batch, runCount })]));
    for (const [a, b] of [
      ["B0", "B1"],
      ["B0", "P0"],
      ["B0", "P1"],
      ["B1", "P0"],
      ["B1", "P1"],
      ["P0", "P1"],
    ]) {
      const actual = differingTopLevelKeys(byArm.get(a), byArm.get(b), schema.derivedKeys.fields);
      const allowed = schema.differingAcrossArms.fields;
      const outside = actual.filter((k) => !allowed.includes(k));
      assert.deepEqual(outside, [], `${event.event_id} ${a}vs${b}: 出现声明之外的差异 ${outside.join(",")}`);
      assert.deepEqual(actual, declaredPairs.get([a, b].sort().join("|")), `${event.event_id} ${a}vs${b}: 差异必须恰好是预注册那一组`);
      checkedPairs += 1;
    }
  }
  assert.equal(checkedPairs, dev.length * 6, "每个开发事件都要逐对检查（⛔ 只抽查一对）");
});

test("identical visible fields and base resource config across the four arms", () => {
  const { corpus, dev, batch, runCount } = renderContext();
  const schema = schemaDoc();
  for (const event of dev) {
    const requests = ARM_ORDER.map((arm) => renderPolicyRequest(arm, event, { corpusRecords: corpus, batch, runCount }));
    for (const field of schema.identicalAcrossArms.fields) {
      const values = requests.map((r) => JSON.stringify(r[field] ?? null));
      assert.equal(new Set(values).size, 1, `${event.event_id}: 字段 ${field} 在四臂之间必须逐字相同`);
    }
    // 基础模型配置：同一个 launcher 角色、同样的零工具声明、同样的动作 schema 与权限面。
    assert.equal(new Set(requests.map((r) => r.adapter.role)).size, 1);
    assert.ok(requests.every((r) => r.tools_declared.length === 0), "四臂都声明零工具（= 同一可见面）");
    assert.ok(requests.every((r) => r.budget.max_model_calls === 1 && r.budget.max_tool_calls === 10), "每运行预算来自冻结批次授权");
    assert.ok(requests.every((r) => r.budget.wall_clock_limit_ms === 900000), "单次墙钟上限来自批次的 stop_rules");
  }
});

test("same-condition judging bites: changing one arm's budget is reported, not tolerated", () => {
  const { corpus, dev, batch, runCount } = renderContext();
  const target = dev[0];
  const records = ARM_ORDER.map((arm) => renderPolicyRequest(arm, target, { corpusRecords: corpus, batch, runCount }));
  assert.deepEqual(assertSameAcrossArms(records, schemaDoc()), [], "原始渲染必须同条件");
  // 负控：把 P0 的预算改一个数字（这正是「臂之间偷偷换了资源配置」的形态）。
  const tampered = records.map((r) => ({ ...r, budget: { ...r.budget } }));
  tampered.find((r) => r.arm === "P0").budget.max_tool_calls = 999;
  const codes = assertSameAcrossArms(tampered, schemaDoc()).map((r) => r.code);
  assert.ok(codes.includes("POLICY-CONDITION-DIFFERS"), `预算被改必须具名：${codes.join(",")}`);
});

// ── AC3-a：候选请求不含 reference / score 字段 ──────────────────────────────────────────────

test("candidate requests carry no reference, result-side or score keys", () => {
  const { corpus, dev, batch, runCount } = renderContext();
  const schema = schemaDoc();
  const protocol = loadProtocol().protocol;
  const recordForbidden = protocol.claims.replay.policyBranch.forbiddenRecordKeys;
  assert.ok(recordForbidden.length > 8, "协议必须声明记录级禁用键");
  for (const event of dev) {
    for (const arm of ARM_ORDER) {
      const request = renderPolicyRequest(arm, event, { corpusRecords: corpus, batch, runCount });
      assert.deepEqual(findKeys(request.input, schema.input.forbiddenKeys), [], `${event.event_id}/${arm}: 输入面出现禁用键`);
      assert.deepEqual(findKeys(request, recordForbidden), [], `${event.event_id}/${arm}: 记录面出现参考标记键`);
      // 显式：答案侧与结果侧字段一个都不许进候选输入。
      for (const k of ["answer_fingerprint", "revealed_answers_at_event", "outcome_class", "outcome_observed_at", "audit"]) {
        assert.ok(!(k in request.input), `${k} 不得出现在候选输入里`);
      }
    }
  }
});

test("reference leakage is detected, not merely avoided (negative control)", () => {
  const { corpus, dev, batch, runCount } = renderContext();
  const schema = schemaDoc();
  const request = renderPolicyRequest("B0", dev[0], { corpusRecords: corpus, batch, runCount });
  request.input.legal_actions = [{ action_id: "x", summary: "y", legal_basis: "z" }];
  const hits = findKeys(request.input, schema.input.forbiddenKeys);
  assert.ok(hits.includes("legal_actions"), `注入参考后必须被抓到：${hits.join(",")}`);
  request.input.answer_fingerprint = "deadbeef";
  assert.ok(findKeys(request.input, schema.input.forbiddenKeys).includes("answer_fingerprint"));
});

test("sealed holdout events cannot even be rendered (holdout is not queried)", () => {
  const { corpus, batch, runCount } = renderContext();
  const sealed = SEALED_EVENTS();
  assert.ok(sealed.length > 0, "语料里确有封存组事件");
  for (const event of sealed) {
    assert.throws(
      () => renderPolicyRequest("B0", event, { corpusRecords: corpus, batch, runCount }),
      (e) => e instanceof PolicyError && e.code === "HOLDOUT-EVENT-REFUSED",
      `封存事件 ${event.event_id} 必须被拒绝渲染`,
    );
  }
  // 已交付的策略记录里也不许出现封存组事件。
  for (const r of readJsonl(RECORDS)) {
    assert.equal(r.split, "dev", `记录 ${r.record_id} 不是开发组`);
    assert.equal(r.held_out_queried, false, `记录 ${r.record_id} 声称查询过封存组`);
  }
});

// ── AC3-b：不授予生产动作权限 ───────────────────────────────────────────────────────────────

test("no arm is granted any production capability", () => {
  const { corpus, dev, batch, runCount } = renderContext();
  const schema = schemaDoc();
  assert.deepEqual(
    Object.entries(schema.capabilities).filter(([k]) => !["rule", "model_call_origin"].includes(k)),
    [
      ["production_write", false],
      ["driver_control", false],
      ["task_write", false],
      ["network", false],
      ["shell", false],
    ],
    "契约侧五项权限必须全 false",
  );
  for (const event of dev) {
    for (const arm of ARM_ORDER) {
      const request = renderPolicyRequest(arm, event, { corpusRecords: corpus, batch, runCount });
      for (const k of ["production_write", "driver_control", "task_write", "network", "shell"]) {
        assert.equal(request.capabilities[k], false, `${arm}: ${k} 不得为真`);
      }
      // 决策词表里没有任何生产动作（否则「建议合并/起 driver」就成了合法输出）。
      assert.deepEqual(request.capabilities.decision_vocabulary.filter((a) => PRODUCTION_ACTION_SET.includes(a)), []);
    }
  }
  assert.deepEqual(ACTION_VOCABULARY.filter((a) => PRODUCTION_ACTION_SET.includes(a)), [], "词表与生产动作集必须不相交");
});

test("the action parser refuses production actions, private reasoning and out-of-input evidence", () => {
  const { corpus, dev, batch, runCount } = renderContext();
  const request = renderPolicyRequest("P0", dev[0], { corpusRecords: corpus, batch, runCount });
  const visible = request.input.features[0].name;
  const good = {
    public_decision: "continue",
    evidence_refs: [visible],
    recommended_action: "continue",
    testable_prediction: { statement: "s", observable: "o", falsified_if: "f" },
    abstain: false,
  };
  const parsed = parsePolicyAction(good, request);
  assert.equal(parsed.counts_as_progress, false, "解析层不把任何输出计成 progress（评分归独立评价者）");

  assert.throws(
    () => parsePolicyAction({ ...good, recommended_action: "merge" }, request),
    (e) => e instanceof PolicyError && e.code === "PRODUCTION-AUTHORITY-DENIED",
    "建议合并必须被具名拒绝",
  );
  assert.throws(
    () => parsePolicyAction({ ...good, private_reasoning: "我先想……" }, request),
    (e) => e instanceof PolicyError && e.code === "PRIVATE-REASONING-EXPOSED",
    "私有推理字段必须被具名拒绝",
  );
  assert.throws(
    () => parsePolicyAction({ ...good, evidence_refs: ["legal_actions"] }, request),
    (e) => e instanceof PolicyError && e.code === "EVIDENCE-NOT-IN-INPUT",
    "指向输入之外的证据必须被具名拒绝",
  );
  assert.throws(
    () => parsePolicyAction({ ...good, abstain: true }, request),
    (e) => e instanceof PolicyError && e.code === "ABSTAIN-REASON-MISSING",
    "弃答必须给理由",
  );
  assert.ok(PRIVATE_REASONING_KEY_SET.includes("chain_of_thought"));
});

// ── AC3-c：结构上无法调用 launcher / 模型 ───────────────────────────────────────────────────

test("the adapter module is structurally offline: no child_process, no fetch, no dynamic import", () => {
  const src = fs.readFileSync(POLICIES, "utf8");
  const specifiers = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(specifiers.length > 0);
  const allowed = new Set(["node:fs", "node:path", "node:crypto", "node:url"]);
  for (const s of specifiers) assert.ok(allowed.has(s), `unexpected import ${s} — 适配器必须保持离线/零模型`);
  for (const forbidden of ["node:child_process", "node:net", "node:http", "node:https", "node:tls", "node:dns"]) {
    assert.ok(!specifiers.includes(forbidden), `适配器不得 import ${forbidden}`);
  }
  assert.doesNotMatch(src, /\bimport\s*\(/, "no dynamic import");
  assert.doesNotMatch(src, /\beval\s*\(/, "no eval");
  assert.doesNotMatch(src, /\bfetch\s*\(/, "no fetch");
  // 模块导出面里没有「执行」这类入口：它只渲染请求，执行权在 R4 harness。
  for (const name of ["launch", "execute", "callModel", "invoke", "spawn"]) {
    assert.ok(!new RegExp(`export\\s+(async\\s+)?function\\s+${name}\\b`).test(src), `不得导出 ${name}()`);
  }
});

test("rendering keeps the fetch trap cold (no model/network call in the test path)", (t) => {
  const { corpus, dev, batch, runCount } = renderContext();
  const dir = mkTmp(t);
  const marker = path.join(dir, "trap.log");
  fs.writeFileSync(marker, "", "utf8");
  const trap = path.join(dir, "trap.mjs");
  fs.writeFileSync(
    trap,
    [
      'import fs from "node:fs";',
      "const marker = process.env.PP_POLICY_TRAP;",
      'const bite = (what) => { fs.appendFileSync(marker, what + "\\n"); throw new Error("TRAPPED " + what); };',
      "globalThis.fetch = () => bite('fetch');",
      "globalThis.WebSocket = class { constructor() { bite('WebSocket'); } };",
      "globalThis.XMLHttpRequest = class { constructor() { bite('XMLHttpRequest'); } };",
      "",
    ].join("\n"),
    "utf8",
  );
  const payload = {
    event: dev[0],
    corpus,
    batch,
    runCount,
  };
  const script = path.join(dir, "render.mjs");
  fs.writeFileSync(
    script,
    [
      'import fs from "node:fs";',
      `import { renderPolicyRequest } from ${JSON.stringify(POLICIES)};`,
      `const p = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(dir, "payload.json"))}, "utf8"));`,
      'const req = renderPolicyRequest("P1", p.event, { corpusRecords: p.corpus, batch: p.batch, runCount: p.runCount });',
      'process.stdout.write(req.arm && req.policy_version ? "rendered\\n" : "noop\\n");',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(dir, "payload.json"), JSON.stringify(payload), "utf8");
  const res = spawnSync(process.execPath, ["--import", trap, script], {
    encoding: "utf8",
    env: { ...process.env, PP_POLICY_TRAP: marker },
    timeout: 60000,
    cwd: REPO_ROOT,
  });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /rendered/);
  assert.equal(fs.readFileSync(marker, "utf8"), "", "渲染路径不得触碰 fetch / WebSocket / XMLHttpRequest");

  // 负控：陷阱本身必须真的会咬（否则「没触发」与「没装陷阱」同形）。
  const probe = spawnSync(process.execPath, ["--import", trap, "-e", "try { fetch('x') } catch {}"], {
    encoding: "utf8",
    env: { ...process.env, PP_POLICY_TRAP: marker },
    timeout: 60000,
  });
  assert.equal(probe.status, 0);
  assert.match(fs.readFileSync(marker, "utf8"), /fetch/, "陷阱必须真的会咬");
});

test("the adapter interface points at a real launcher role (not an invented one)", () => {
  const role = schemaDoc().adaptationInterface.role;
  const ok = checkAdapterRole(REPO_ROOT, role);
  assert.equal(ok.state, "ok", `roles.${role} 必须在 .quay/profiles.yml 里声明：${ok.reason || ""}`);
  const bogus = checkAdapterRole(REPO_ROOT, "policy-adapter-does-not-exist");
  assert.equal(bogus.state, "undeclared", "不存在的角色必须报 undeclared（⛔ 不静默回落到别的角色）");
});

// ── DoD：策略记录来自真实载体 ───────────────────────────────────────────────────────────────

test("the delivered policy records are re-derivable from the real corpus (policies --verify)", () => {
  const res = runPolicies(["--verify"]);
  assert.equal(res.status, EXIT.PASS, res.stdout + res.stderr);
  assert.match(res.stdout, /RESULT PASS/);
  assert.match(res.stdout, /delivered_records: 16/);
  const records = readJsonl(RECORDS);
  assert.equal(records.length, DEV_EVENTS().length * ARM_ORDER.length, "每个开发事件 × 四臂都要有记录");
  const perArm = new Set(records.map((r) => r.arm));
  assert.deepEqual([...perArm].sort(), [...ARM_ORDER].sort());
  // 每条记录都绑定到真实语料字节（可当场重算），且带生成者身份。
  for (const r of records) {
    assert.ok(r.sources.some((s) => s.kind === "path-sha256" && s.path.endsWith("corpus.jsonl")), `${r.record_id}: 缺语料字节绑定`);
    assert.equal(r.generator_id, "worker:gap-progress-path-policy-adapters");
  }
});

test("policy --verify bites when a delivered record is tampered with", (t) => {
  const dir = copyCarriers(t);
  const records = readJsonl(path.join(dir, "policy-records.jsonl"));
  records[0].input.features[0].value = "tampered";
  writeJsonl(path.join(dir, "policy-records.jsonl"), records);
  const res = runPolicies(["--verify", "--carrier-root", dir]);
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /POLICY-RECORD-DRIFT/);
});

test("P1 effect feedback uses only effects observed before the decision", () => {
  const corpus = corpusRecords();
  const p1 = readJsonl(RECORDS).filter((r) => r.arm === "P1");
  assert.ok(p1.length > 0);
  let entries = 0;
  let excludedSealed = 0;
  let excludedFuture = 0;
  for (const r of p1) {
    const decision = Date.parse(r.decision_at);
    for (const e of r.feedback.entries) {
      entries += 1;
      assert.ok(Date.parse(e.observed_at) <= decision, `${r.record_id}: 反馈条目 ${e.event_id} 晚于决策时刻`);
      const source = corpus.find((c) => c.event_id === e.event_id);
      assert.ok(source, `${r.record_id}: 反馈条目 ${e.event_id} 不在语料里`);
      assert.equal(source.split, "dev", `${r.record_id}: 反馈条目来自封存组`);
      assert.notEqual(source.event_id, r.event_id, `${r.record_id}: 反馈不得包含本事件自己的结果`);
    }
    excludedSealed += r.feedback.excluded.sealed;
    excludedFuture += r.feedback.excluded.from_future;
  }
  assert.ok(entries > 0, "真实载体上确实存在决策前可用的效果记录（不是恒空）");
  assert.ok(excludedSealed > 0, "封存组条目被实际排除（读数非零，⛔ 不是「碰巧没有」）");
  // 反馈必须随决策时刻增长：最后一个开发事件能看见前面所有已观察结果。
  const firstEventEntries = readJsonl(RECORDS).find((r) => r.arm === "P1" && r.feedback.entries.length === 0);
  assert.ok(firstEventEntries, "最早的事件（决策时刻之前无观察结果）应有空反馈");
  void excludedFuture;
  const noFeedbackArms = readJsonl(RECORDS).filter((r) => r.arm !== "P1");
  assert.ok(noFeedbackArms.every((r) => r.feedback.kind === "none"), "B0/B1/P0 不得偷偷带反馈");
});

test("manifest reports per-arm versions, feedback counts and the derived budget", () => {
  const m = manifest({ repoRoot: REPO_ROOT });
  assert.equal(m.state, STATE.PASS);
  assert.equal(m.run_count, DEV_EVENTS().length * 4);
  assert.equal(m.per_run_budget.max_model_calls, 1);
  assert.deepEqual(m.per_arm.P1.policy_version, POLICY_ADAPTERS.P1.policy_version);
  assert.ok(m.per_arm.P1.feedback_entries_total > 0);
  assert.equal(m.per_arm.B0.feedback_entries_total, 0);
  assert.deepEqual(m.pairwise_deltas.find((p) => p.pair === "P0|P1").differing.sort(), ["arm", "feedback", "instructions", "policy_version"]);
});

// ── AC1：check.mjs --claim replay 的策略分支 ────────────────────────────────────────────────

test("check --claim replay validates the four declared adapters and the real policy records", () => {
  const res = runCheck(["--claim", "replay", "--repo-root", REPO_ROOT]);
  // 回放记录（R5）尚未交付 ⇒ 非零；但策略分支必须【已经判过】并留下读数。
  assert.notEqual(res.status, 0, "缺少 replay-records.jsonl 时不得返回 0");
  assert.match(res.stdout, /declared_arms: \["B0","B1","P0","P1"\]/);
  assert.match(res.stdout, /policy_records: 16/);
  assert.match(res.stdout, /complete_four_arm_events: 4/);
  assert.match(res.stdout, /per_run_budget: \{"batch_id":"batch-r5-20261231"/);
  assert.match(res.stdout, /reference_marker_hits: 0/);
  assert.match(res.stdout, new RegExp(`RESULT ${STATE.NOT_EVALUATED}|RESULT ${STATE.RED}`));
  assert.match(res.stdout, /replay-records\.jsonl/, "缺失的载体必须被点名");
});

test("check --claim replay names a missing arm and a missing policy carrier", (t) => {
  // ① 缺臂：从契约里删掉 P1 ⇒ 具名 POLICY-ARM-MISSING 且非零。
  const noArm = copyCarriers(t);
  const schema = JSON.parse(fs.readFileSync(path.join(noArm, "policy-schema.json"), "utf8"));
  schema.arms = schema.arms.filter((a) => a.arm !== "P1");
  fs.writeFileSync(path.join(noArm, "policy-schema.json"), JSON.stringify(schema, null, 2), "utf8");
  const res1 = runCheck(["--claim", "replay", "--carrier-root", noArm, "--repo-root", REPO_ROOT]);
  assert.equal(res1.status, EXIT.RED, res1.stdout + res1.stderr);
  assert.match(res1.stdout, /POLICY-ARM-MISSING/);
  assert.match(res1.stdout, /P1/);

  // ② 缺载体：删掉 policy-records.jsonl ⇒ 具名 NOT-EVALUATED（缺 ≠ 坏）。
  const noRecords = copyCarriers(t);
  fs.rmSync(path.join(noRecords, "policy-records.jsonl"));
  const res2 = runCheck(["--claim", "replay", "--carrier-root", noRecords, "--repo-root", REPO_ROOT]);
  assert.equal(res2.status, EXIT.NOT_EVALUATED, res2.stdout + res2.stderr);
  assert.match(res2.stdout, /RESULT NOT-EVALUATED/);
  assert.match(res2.stdout, /policy-records\.jsonl/);

  // ③ 缺契约：删掉 policy-schema.json ⇒ 同样具名（⛔ 不静默跳过策略分支）。
  const noSchema = copyCarriers(t);
  fs.rmSync(path.join(noSchema, "policy-schema.json"));
  const res3 = runCheck(["--claim", "replay", "--carrier-root", noSchema, "--repo-root", REPO_ROOT]);
  assert.equal(res3.status, EXIT.NOT_EVALUATED, res3.stdout + res3.stderr);
  assert.match(res3.stdout, /policy-schema\.json/);
});

test("check --claim replay bites on a leaked reference, a future feedback entry and a fixture record", (t) => {
  // ① 参考标记泄进策略记录 ⇒ RED。
  const leak = copyCarriers(t);
  const recs = readJsonl(path.join(leak, "policy-records.jsonl"));
  recs[0].input.legal_actions = [{ action_id: "x" }];
  writeJsonl(path.join(leak, "policy-records.jsonl"), recs);
  const res1 = runCheck(["--claim", "replay", "--carrier-root", leak, "--repo-root", REPO_ROOT]);
  assert.equal(res1.status, EXIT.RED, res1.stdout + res1.stderr);
  assert.match(res1.stdout, /POLICY-REFERENCE-MARKER-IN-RECORD/);
  assert.match(res1.stdout, /POLICY-INPUT-CARRIES-FORBIDDEN-KEY/);

  // ② 反馈来自未来 ⇒ RED。
  const future = copyCarriers(t);
  const recs2 = readJsonl(path.join(future, "policy-records.jsonl"));
  const p1 = recs2.find((r) => r.arm === "P1");
  p1.feedback.entries.push({
    event_id: DEV_EVENTS().at(-1).event_id,
    outcome_class: "progress",
    observed_at: "2027-06-01T00:00:00Z",
  });
  writeJsonl(path.join(future, "policy-records.jsonl"), recs2);
  const res2 = runCheck(["--claim", "replay", "--carrier-root", future, "--repo-root", REPO_ROOT]);
  assert.equal(res2.status, EXIT.RED, res2.stdout + res2.stderr);
  assert.match(res2.stdout, /POLICY-FEEDBACK-FROM-FUTURE/);

  // ③ 合成记录走验收态 ⇒ RED（夹具不算策略记录）。
  const fixture = copyCarriers(t);
  const recs3 = readJsonl(path.join(fixture, "policy-records.jsonl"));
  recs3[0].synthetic = true;
  writeJsonl(path.join(fixture, "policy-records.jsonl"), recs3);
  const res3 = runCheck(["--claim", "replay", "--carrier-root", fixture, "--repo-root", REPO_ROOT]);
  assert.equal(res3.status, EXIT.RED, res3.stdout + res3.stderr);
  assert.match(res3.stdout, /POLICY-SYNTHETIC-RECORD-REJECTED/);
});

test("a sealed-event policy record and a granted capability are both RED", (t) => {
  const dir = copyCarriers(t);
  const recs = readJsonl(path.join(dir, "policy-records.jsonl"));
  const sealed = SEALED_EVENTS()[0];
  recs[0].event_id = sealed.event_id;
  recs[1].capabilities.production_write = true;
  writeJsonl(path.join(dir, "policy-records.jsonl"), recs);
  const res = runCheck(["--claim", "replay", "--carrier-root", dir, "--repo-root", REPO_ROOT]);
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.match(res.stdout, /POLICY-SEALED-EVENT-RECORDED/);
  assert.match(res.stdout, /PRODUCTION-AUTHORITY-GRANTED/);
});

test("the read-only discipline holds: judging writes nothing into the carrier directory", () => {
  const before = fs.readdirSync(CARRIER_ROOT).sort().map((f) => {
    const p = path.join(CARRIER_ROOT, f);
    return fs.statSync(p).isFile() ? `${f}:${fs.statSync(p).size}:${fs.statSync(p).mtimeMs}` : f;
  });
  runCheck(["--claim", "replay", "--repo-root", REPO_ROOT]);
  runPolicies(["--verify"]);
  const after = fs.readdirSync(CARRIER_ROOT).sort().map((f) => {
    const p = path.join(CARRIER_ROOT, f);
    return fs.statSync(p).isFile() ? `${f}:${fs.statSync(p).size}:${fs.statSync(p).mtimeMs}` : f;
  });
  assert.deepEqual(after, before, "判定与重算都不得改动载体");
});

test("policy records file exists as a real carrier (not a fixture and not in the future)", () => {
  assert.ok(fs.existsSync(POLICY_RECORDS_FILE), "policy-records.jsonl 必须已交付");
  const text = fs.readFileSync(POLICY_RECORDS_FILE, "utf8");
  assert.ok(text.trim().length > 0);
  assert.doesNotMatch(text, /"synthetic"\s*:\s*true/);
  for (const r of readJsonl(POLICY_RECORDS_FILE)) {
    assert.equal(r.adapter_version, "policy-adapter-v1");
    assert.equal(r.schema_id, "progress-path-policy-schema");
    assert.equal(r.adapter.kind, "launcher-role");
    assert.equal(r.adapter.role, "task-worker");
    // 预算来自冻结批次（⛔ 不是适配器自己拍的数）。
    assert.equal(r.budget.batch_id, "batch-r5-20261231");
    assert.equal(r.budget.source, "tasks/gap-progress-path-replay-experiment.md#Frozen Batch Authorization");
  }
});

test("verifyDelivered reports NOT-EVALUATED (not PASS) when the role cannot be resolved", (t) => {
  const dir = copyCarriers(t);
  const loaded = loadPolicySchema(path.join(dir, "policy-schema.json"));
  loaded.schema.adaptationInterface.role = "policy-adapter-does-not-exist";
  fs.writeFileSync(path.join(dir, "policy-schema.json"), JSON.stringify(loaded.schema, null, 2), "utf8");
  const res = verifyDelivered({ repoRoot: REPO_ROOT, carrierRoot: dir });
  assert.equal(res.state, "NOT-EVALUATED", JSON.stringify(res.reasons));
  assert.equal(res.exit, EXIT.NOT_EVALUATED);
});
