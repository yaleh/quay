// @test-group engine
// progress-path-reference.test.mjs — R2 独立隐藏参考（GOAL-933 / AC-1117 / task gap-progress-path-independent-reference）。
//
// 这组测试的判据分工（⛔ 测试不产出研究证据，只验参考与隔离的可达形态与被拒形态）：
//   AC2-a 候选输入不含参考：corpus.jsonl（唯一的 candidate input carrier）的机读记录里没有参考字段、
//         参考 id、封存指针摘要或参考标签 —— 候选策略读不到本该隐藏的参考。
//   AC2-b 访问证明与字节摘要匹配：access-proof 的 reference / sealed / candidate-input 三类摘要
//         当场重算后必须与盘上字节一致；任何一处不一致 ⇒ corpus claim RED（具名）。
//   AC2-c 隔离被真正执行：把参考载体写进 candidate_inputs、把封存内容塞进参考载体、把参考标记
//         泄进语料，三种破法都必须被具名拒绝。
//   AC3   参考不要求单一人类 outcome：多合法动作、分歧、not-evaluated 都在；后续事实与当时判断
//         分栏（时间上可判定）；缺参考 ⇒ NOT-EVALUATED，⛔ 不是 PASS、也不是「记为正确」。
//   DoD   夹具里的参考永远不算研究参考：同一套合成的参考走验收态一律 RED。
//
// 运行：scripts/test.sh plugin/test/progress-path-reference.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { EXIT, sha256 } from "../../experiments/progress-path-repair/check.mjs";
import {
  CARRIER_ROOT,
  FORBIDDEN_REFERENCE_KEYS,
  REFERENCE_VERSION,
  SCORING_RULE_ID,
  buildAccessProof,
  serializeRecords,
  verifyDelivered,
  writeSyntheticReferenceFixture,
} from "../../experiments/progress-path-repair/reference.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CHECK = path.join(CARRIER_ROOT, "check.mjs");
const REFERENCE_MJS = path.join(CARRIER_ROOT, "reference.mjs");

const CARRIER_FILES = ["corpus.jsonl", "reference.jsonl", "sealed-reference.jsonl", "reference-access-proof.json"];

// 参考内容的机读入口键：出现在候选可见输入里就等于参考泄漏。
const REFERENCE_MARKER_KEYS = [
  "reference_id",
  "sealed_pointer",
  "legal_actions",
  "judgment",
  "dissent",
  "acceptable_outcomes",
  "blocking_facts",
  "later_evidence",
  "source_time",
  "reference_version",
  "scoring_rule_id",
];

// ── 工具 ────────────────────────────────────────────────────────────────────────────────────

function mkTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-reference-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** 把已交付的四个载体复制到临时目录（结构判定可以被篡改，冻结载体本身不被写）。 */
function cloneCarrier(t) {
  const dir = mkTmp(t);
  for (const f of CARRIER_FILES) fs.copyFileSync(path.join(CARRIER_ROOT, f), path.join(dir, f));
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
  fs.writeFileSync(file, serializeRecords(records), "utf8");
}

function runCheck(args) {
  const res = spawnSync(process.execPath, [CHECK, ...args], { encoding: "utf8", timeout: 180000, cwd: REPO_ROOT });
  return { status: res.status, stdout: res.stdout || "", stderr: res.stderr || "" };
}

function runReference(args) {
  const res = spawnSync(process.execPath, ["--experimental-strip-types", REFERENCE_MJS, ...args], {
    encoding: "utf8",
    timeout: 180000,
    cwd: REPO_ROOT,
  });
  return { status: res.status, stdout: res.stdout || "", stderr: res.stderr || "" };
}

const reasonCodes = (r) => new Set([...r.stdout.matchAll(/^\s+- ([A-Z][A-Z0-9-]+)/gm)].map((m) => m[1]));
const corpusRecords = () => readJsonl(path.join(CARRIER_ROOT, "corpus.jsonl"));
const referenceRecords = () => readJsonl(path.join(CARRIER_ROOT, "reference.jsonl"));
const devReferences = () => referenceRecords().filter((r) => r.split === "dev");

/** 递归收集对象里的键路径与所有字符串取值（用于「候选输入里有没有参考」的扫描）。 */
function walk(value, onNode, pfx = "", depth = 0) {
  if (depth > 12) return;
  if (Array.isArray(value)) {
    value.forEach((v, i) => walk(v, onNode, `${pfx}[${i}]`, depth + 1));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const kp = pfx ? `${pfx}.${k}` : k;
      onNode({ key: k, path: kp, value: v });
      walk(v, onNode, kp, depth + 1);
    }
  }
}

/** 重新贴一份与盘上字节一致的 access-proof（用于「只有一处坏」的负控）。 */
function repinProof(dir) {
  const refText = fs.readFileSync(path.join(dir, "reference.jsonl"), "utf8");
  const sealedText = fs.readFileSync(path.join(dir, "sealed-reference.jsonl"), "utf8");
  const proof = buildAccessProof({
    referenceText: refText,
    sealedText,
    candidateInputs: [{ path: "experiments/progress-path-repair/corpus.jsonl", text: fs.readFileSync(path.join(dir, "corpus.jsonl"), "utf8") }],
  });
  fs.writeFileSync(path.join(dir, "reference-access-proof.json"), `${JSON.stringify(proof, null, 2)}\n`, "utf8");
}

// ── AC2-a：候选输入不含参考 ────────────────────────────────────────────────────────────────

test("AC2: the candidate input carrier carries no reference field, id, label or sealed digest", () => {
  const refs = referenceRecords();
  const referenceIds = new Set(refs.map((r) => r.reference_id));
  const sealedDigests = new Set(refs.filter((r) => r.sealed_pointer).map((r) => String(r.sealed_pointer.sha256).toLowerCase()));
  const labelKeys = [...FORBIDDEN_REFERENCE_KEYS];

  const hits = [];
  for (const rec of corpusRecords()) {
    walk(rec, ({ key, path: p, value }) => {
      if (REFERENCE_MARKER_KEYS.includes(key)) hits.push(`${p} (reference marker key)`);
      if (labelKeys.includes(key)) hits.push(`${p} (reference label key)`);
      if (typeof value === "string" && referenceIds.has(value)) hits.push(`${p} (reference id value)`);
      if (typeof value === "string" && sealedDigests.has(value.toLowerCase())) hits.push(`${p} (sealed pointer digest)`);
    }, rec.event_id || "record");
  }
  assert.deepEqual(hits, [], `corpus.jsonl must not expose reference content: ${hits.slice(0, 5).join("; ")}`);
  // 反向确认这条扫描不是空转：参考载体里这些键确实存在（否则扫描恒真）。
  const refHits = [];
  for (const rec of refs) walk(rec, ({ key }) => { if (REFERENCE_MARKER_KEYS.includes(key)) refHits.push(key); }, "ref");
  assert.ok(refHits.length >= 5, `scan is vacuous: reference.jsonl hits only ${refHits.length} marker keys`);
});

// ── AC2-b：访问证明与字节摘要 ──────────────────────────────────────────────────────────────

test("AC2: the access proof matches the delivered reference / sealed / candidate-input bytes", () => {
  const proof = JSON.parse(fs.readFileSync(path.join(CARRIER_ROOT, "reference-access-proof.json"), "utf8"));
  const refBytes = fs.readFileSync(path.join(CARRIER_ROOT, "reference.jsonl"));
  const sealedBytes = fs.readFileSync(path.join(CARRIER_ROOT, "sealed-reference.jsonl"));
  const corpusBytes = fs.readFileSync(path.join(CARRIER_ROOT, "corpus.jsonl"));

  assert.equal(proof.reference.sha256, sha256(refBytes), "access-proof.reference.sha256 must match reference.jsonl bytes");
  assert.equal(proof.sealed.sha256, sha256(sealedBytes), "access-proof.sealed.sha256 must match sealed-reference.jsonl bytes");
  assert.ok(Array.isArray(proof.candidate_inputs) && proof.candidate_inputs.length >= 1);
  const corpusEntry = proof.candidate_inputs.find((c) => path.basename(String(c.path)) === "corpus.jsonl");
  assert.ok(corpusEntry, "corpus.jsonl must be declared as the candidate input");
  assert.equal(corpusEntry.sha256, sha256(corpusBytes), "candidate-input digest must match the corpus bytes");
  // 候选输入集合里不许出现参考三件套（ISOLATION-BREACH 的结构前提）。
  for (const c of proof.candidate_inputs) {
    for (const banned of ["reference.jsonl", "sealed-reference.jsonl", "reference-access-proof.json"]) {
      assert.notEqual(path.basename(String(c.path)), banned, `${banned} must not be a candidate input`);
    }
  }
  assert.equal(proof.isolation.reference_in_candidate_inputs, false);
  assert.equal(proof.isolation.sealed_in_candidate_inputs, false);
});

test("AC2: a single byte of drift in reference.jsonl turns the corpus claim RED by name", (t) => {
  const dir = cloneCarrier(t);
  const refs = readJsonl(path.join(dir, "reference.jsonl"));
  refs[0].judgment.basis[0].note = `${refs[0].judgment.basis[0].note}（字节漂移）`;
  writeJsonl(path.join(dir, "reference.jsonl"), refs);
  // ⛔ 不重贴 proof：这就是「参考与它声称隔离的那批字节脱钩」的最小样本。
  const res = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.ok(reasonCodes(res).has("REFERENCE-ACCESS-PROOF-MISMATCH"), `expected REFERENCE-ACCESS-PROOF-MISMATCH, got ${[...reasonCodes(res)].join(",")}`);
  assert.doesNotMatch(res.stdout, /RESULT PASS/);
});

// ── AC2-c：隔离被真正执行 ─────────────────────────────────────────────────────────────────

test("AC2: sealed reference content inside the reference carrier is RED", (t) => {
  const dir = cloneCarrier(t);
  const refs = readJsonl(path.join(dir, "reference.jsonl"));
  const sealedPtr = refs.find((r) => r.split === "sealed");
  sealedPtr.legal_actions = [{ action_id: "leak", summary: "封存内容被搬进参考载体", legal_basis: "leak", basis_at: sealedPtr.source_time ?? "2026-01-01T00:00:00Z" }];
  writeJsonl(path.join(dir, "reference.jsonl"), refs);
  repinProof(dir);
  const res = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.ok(reasonCodes(res).has("SEALED-REFERENCE-CONTENT-EXPOSED"), `expected SEALED-REFERENCE-CONTENT-EXPOSED, got ${[...reasonCodes(res)].join(",")}`);
});

test("AC2: a reference marker leaking into the candidate input is RED", (t) => {
  const dir = cloneCarrier(t);
  const corpus = readJsonl(path.join(dir, "corpus.jsonl"));
  corpus[0].legal_actions = [{ action_id: "leaked" }]; // 参考内容漏进候选可见输入
  writeJsonl(path.join(dir, "corpus.jsonl"), corpus);
  repinProof(dir); // 摘要重贴 ⇒ 只剩「泄漏」这一处坏
  const res = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.ok(
    reasonCodes(res).has("REFERENCE-LEAKED-INTO-CANDIDATE-INPUT"),
    `expected REFERENCE-LEAKED-INTO-CANDIDATE-INPUT, got ${[...reasonCodes(res)].join(",")}`,
  );
});

test("AC2: declaring the reference carrier as a candidate input is an isolation breach", (t) => {
  const dir = cloneCarrier(t);
  const proofPath = path.join(dir, "reference-access-proof.json");
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
  proof.candidate_inputs.push({ path: "experiments/progress-path-repair/reference.jsonl", sha256: sha256(fs.readFileSync(path.join(dir, "reference.jsonl"))) });
  fs.writeFileSync(proofPath, `${JSON.stringify(proof, null, 2)}\n`, "utf8");
  const res = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  assert.ok(reasonCodes(res).has("ISOLATION-BREACH"), `expected ISOLATION-BREACH, got ${[...reasonCodes(res)].join(",")}`);
});

// ── AC3：参考不要求单一人类 outcome ────────────────────────────────────────────────────────

test("AC3: every dev event carries several simultaneously legal actions, with dissent and not-evaluated kept", () => {
  const refs = devReferences();
  const corpus = corpusRecords().filter((r) => r.split === "dev");
  assert.ok(refs.length >= corpus.length, `dev references ${refs.length} < dev events ${corpus.length}`);
  assert.equal(new Set(refs.map((r) => r.event_id)).size, refs.length, "one reference per dev event");

  for (const r of refs) {
    assert.equal(r.split, "dev", `${r.event_id}: dev reference must not be split sealed`);
    assert.equal(r.reference_version, REFERENCE_VERSION);
    assert.equal(r.scoring_rule_id, SCORING_RULE_ID, "the reference must name the scoring rule it is read under");
    const ids = r.legal_actions.map((a) => a.action_id);
    assert.ok(ids.length >= 2, `${r.event_id}: a single legal action would make the reference a canonical answer`);
    assert.equal(new Set(ids).size, ids.length, `${r.event_id}: duplicate action ids`);
    for (const a of r.legal_actions) {
      assert.ok(a.summary && a.legal_basis, `${r.event_id}/${a.action_id}: summary + legal_basis required`);
    }
    assert.ok(r.acceptable_outcomes.length >= 1, `${r.event_id}: acceptable_outcomes must be declared`);
    assert.ok(Array.isArray(r.dissent), `${r.event_id}: dissent must be a list (可以空，但必须存在)`);
    assert.ok(Array.isArray(r.not_evaluated), `${r.event_id}: not_evaluated must be a list`);
    assert.equal(r.isolation.visible_to_candidate, false);
  }
  // 参考确实记录了分歧与无法评估项：不是「恰好都没有」的空集特例。
  assert.ok(refs.some((r) => r.dissent.length > 0), "at least one reference must record a real dissent");
  assert.ok(refs.some((r) => r.not_evaluated.length > 0), "at least one reference must record a not-evaluated dimension");
  // 而且不设首选 / 标准答案键（任何一条出现即把参考退化成单一 outcome）。
  const bannedKeys = [];
  for (const r of referenceRecords()) walk(r, ({ key, path: p }) => { if (FORBIDDEN_REFERENCE_KEYS.includes(key)) bannedKeys.push(`${p} (${key})`); }, "ref");
  assert.deepEqual(bannedKeys, [], `reference must not declare a single canonical outcome: ${bannedKeys.join("; ")}`);
});

test("AC3: facts observed later are kept apart from the judgement made at the time", () => {
  const corpusById = new Map(corpusRecords().map((r) => [r.event_id, r]));
  for (const r of devReferences()) {
    const ev = corpusById.get(r.event_id);
    assert.ok(ev, `${r.event_id}: reference must link to a corpus event`);
    assert.ok(Date.parse(r.source_time) <= Date.parse(ev.event_time), `${r.event_id}: source_time must not be after event_time`);
    for (const a of r.legal_actions) assert.ok(Date.parse(a.basis_at) <= Date.parse(r.source_time), `${r.event_id}/${a.action_id}: basis from the future`);
    for (const b of r.judgment.basis) assert.ok(Date.parse(b.at) <= Date.parse(r.source_time), `${r.event_id}: judgement basis from the future`);
    assert.ok(Date.parse(r.later_evidence.observed_at) > Date.parse(ev.event_time), `${r.event_id}: later evidence must be strictly later`);
    for (const it of r.later_evidence.items) {
      assert.ok(Date.parse(it.observed_at) > Date.parse(ev.event_time), `${r.event_id}/${it.item_id}: later item not separated`);
    }
  }
});

test("AC3: a later fact smuggled into the judgement, or dated before the event, is RED by name", (t) => {
  const dir = cloneCarrier(t);
  const refs = readJsonl(path.join(dir, "reference.jsonl"));
  const victim = refs.find((r) => r.split === "dev");
  const eventTime = corpusRecords().find((r) => r.event_id === victim.event_id).event_time;
  // ① 把一条「之后才出现的事实」搬进当时的判断依据。
  victim.judgment.basis.push({ note: "结果发生之后才知道的事", at: new Date(Date.parse(eventTime) + 6 * 60 * 60 * 1000).toISOString() });
  // ② 把一条「后续事实」的观察时刻改到事件之前。
  victim.later_evidence.items.push({ item_id: "backdated", summary: "被倒填的后续事实", observed_at: new Date(Date.parse(eventTime) - 60 * 1000).toISOString() });
  writeJsonl(path.join(dir, "reference.jsonl"), refs);
  repinProof(dir);
  const res = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(res.status, EXIT.RED, res.stdout + res.stderr);
  const codes = reasonCodes(res);
  assert.ok(codes.has("JUDGMENT-BASIS-FROM-FUTURE"), `expected JUDGMENT-BASIS-FROM-FUTURE, got ${[...codes].join(",")}`);
  assert.ok(codes.has("LATER-ITEM-NOT-SEPARATED"), `expected LATER-ITEM-NOT-SEPARATED, got ${[...codes].join(",")}`);
});

test("AC3: a dev event without a reference is NOT-EVALUATED (never silently correct)", (t) => {
  const dir = cloneCarrier(t);
  const refs = readJsonl(path.join(dir, "reference.jsonl"));
  const dropped = refs.find((r) => r.split === "dev");
  writeJsonl(path.join(dir, "reference.jsonl"), refs.filter((r) => r.reference_id !== dropped.reference_id));
  repinProof(dir); // 只剩「缺一份参考」这一处问题
  const res = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(res.status, EXIT.NOT_EVALUATED, `missing reference must be NOT-EVALUATED, not PASS/RED: ${res.stdout}${res.stderr}`);
  assert.match(res.stdout, /RESULT NOT-EVALUATED/);
  assert.ok(res.stdout.includes(dropped.event_id), "the missing reference must be named by event id");
  assert.doesNotMatch(res.stdout, /RESULT PASS/);
});

// ── DoD：夹具不是研究参考 ──────────────────────────────────────────────────────────────────

test("DoD: the synthetic reference fixture never passes the acceptance shape", (t) => {
  const dir = mkTmp(t);
  const corpus = corpusRecords();
  fs.writeFileSync(path.join(dir, "corpus.jsonl"), serializeRecords(corpus), "utf8");
  writeSyntheticReferenceFixture(dir, corpus);
  const res = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.notEqual(res.status, EXIT.PASS, `fixtures must not pass: ${res.stdout}`);
  assert.doesNotMatch(res.stdout, /RESULT PASS/);
  assert.match(res.stdout, /SYNTHETIC-RECORD-REJECTED/);
});

// ── 派生重算：交付的参考不是手写的 ──────────────────────────────────────────────────────────

test("the delivered reference is re-derivable from git (times, blob digests, access proof)", (t) => {
  const res = verifyDelivered({ repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT });
  if (res.reasons.some((r) => r.code === "GIT-UNAVAILABLE")) {
    t.skip(`NOT-EVALUATED: git history unavailable (${res.reasons[0].detail})`);
    return;
  }
  assert.deepEqual(res.derivation_drift, [], `derivation drift: ${JSON.stringify(res.derivation_drift)}`);
  assert.equal(res.state, "PASS", JSON.stringify(res.reasons));
  assert.ok(res.readings.dev_records >= 1);
  assert.ok(res.readings.sealed_content_records >= 1, "sealed reference content must exist in its own carrier");
  // 命令面同样返回 0（判定入口在 check.mjs，这里只是派生器自检）。
  const cli = runReference(["--verify", "--json"]);
  assert.equal(cli.status, 0, cli.stdout + cli.stderr);
  assert.equal(JSON.parse(cli.stdout).state, "PASS");
});
