// @test-group engine
// progress-path-corpus.test.mjs — R1 阻塞事件语料（GOAL-933 / AC-1117 / task gap-progress-path-temporal-corpus）。
//
// 这组测试的判据分工（⛔ 测试不产出研究证据，只验语料与判据的可达形态）：
//   AC2-a 真实语料过冻结判据：`check.mjs --claim corpus` 在【已交付的 corpus.jsonl】上 exit 0 / PASS。
//   AC2-b 语料不是手写的：`corpus.mjs --verify` 从 git 重派生每个事件的 event_time / outcome_observed_at /
//         features / answer_fingerprint 并与交付物逐字段比对（篡改副本 ⇒ 具名 RED）。
//   AC2-c 结构性质：schema 齐全、样本单位 (lineage, block_kind) 唯一、dev/sealed 谱系不交叉、
//         dev 含已讨论案例、时间截断（features.available_at <= event_time < outcome_observed_at）。
//   AC3   三种负控各自被拒或标记：晚于决策时点的 evidence 注入、重复 session fork、未授权 raw private body。
//   AC4   五类控制（progress / normal_wait / scientific_no_go / user_parked / insufficient_evidence）
//         各有一条【带已核 path-sha256 来源】的生产事件；夹具/合成记录不计入生产案例数。
//
// 运行：scripts/test.sh plugin/test/progress-path-corpus.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { sha256 } from "../../experiments/progress-path-repair/check.mjs";
import {
  CASE_SPECS,
  FAMILIES,
  STATE,
  deriveCorpus,
  manifest,
  readCorpusFile,
  serialize,
  validateCorpus,
  loadProtocolRecords,
  gitAvailable,
  git,
} from "../../experiments/progress-path-repair/corpus.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CARRIER_DIR = path.join(REPO_ROOT, "experiments", "progress-path-repair");
const CHECK = path.join(CARRIER_DIR, "check.mjs");
const CORPUS = path.join(CARRIER_DIR, "corpus.mjs");
const CORPUS_FILE = path.join(CARRIER_DIR, "corpus.jsonl");
const PROTOCOL = loadProtocolRecords();

// ── 工具 ────────────────────────────────────────────────────────────────────────────────────

function mkTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-corpus-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runCheck(args) {
  const res = spawnSync(process.execPath, [CHECK, ...args], { encoding: "utf8", timeout: 180000, cwd: REPO_ROOT });
  return { status: res.status, stdout: res.stdout || "", stderr: res.stderr || "" };
}

function runCorpus(args) {
  const res = spawnSync(process.execPath, ["--experimental-strip-types", CORPUS, ...args], {
    encoding: "utf8",
    timeout: 180000,
    cwd: REPO_ROOT,
  });
  return { status: res.status, stdout: res.stdout || "", stderr: res.stderr || "" };
}

function readCorpus() {
  const carrier = readCorpusFile(CORPUS_FILE);
  assert.equal(carrier.state, "ok", `corpus.jsonl must be readable (${carrier.error || carrier.state})`);
  return carrier.records;
}

/** 把语料写进临时目录，作为 check.mjs 的显式载体根。 */
function writeCarrier(dir, records) {
  fs.writeFileSync(path.join(dir, "corpus.jsonl"), serialize(records));
  return dir;
}

const reasonCodes = (r) => new Set([...r.stdout.matchAll(/^\s+- ([A-Z][A-Z0-9-]+)/gm)].map((m) => m[1]));

// ── AC2: 真实语料 + 结构性质 ────────────────────────────────────────────────────────────────

test("AC2: delivered corpus.jsonl passes the frozen corpus claim (check.mjs --claim corpus)", () => {
  const r = runCheck(["--claim", "corpus", "--json"]);
  assert.equal(r.status, 0, `check.mjs --claim corpus must exit 0 on the delivered carrier; got ${r.status}\n${r.stdout}\n${r.stderr}`);
  const payload = JSON.parse(r.stdout);
  assert.equal(payload.state, "PASS");
  assert.equal(payload.carrier.origin, "default", "the enclosure must be the frozen research carrier, not an explicit --carrier-root");
  assert.ok(payload.readings.events >= CASE_SPECS.length, `events ${payload.readings.events} < case specs ${CASE_SPECS.length}`);
  assert.ok(payload.readings.dev >= 1 && payload.readings.sealed >= 1, "both splits must be non-empty");
  assert.equal(payload.readings.verified_source_bindings, payload.readings.events, "every event needs a verified path-sha256 binding");
});

test("AC2: every event's times/features/answer-fingerprint is re-derivable from git (not hand-written)", (t) => {
  const g = gitAvailable(REPO_ROOT);
  if (!g.ok) {
    // 硬规则 3b：派生不可执行 ⇒ 显式 NOT-EVALUATED，⛔ 不当作通过。
    t.skip(`NOT-EVALUATED: git history unavailable (${g.reason}) — derivation cannot be checked`);
    return;
  }
  const r = runCorpus(["--verify", "--json"]);
  assert.equal(r.status, 0, `corpus.mjs --verify must exit 0 on the delivered carrier; got ${r.status}\n${r.stdout}\n${r.stderr}`);
  const payload = JSON.parse(r.stdout);
  assert.equal(payload.state, "PASS");
  assert.deepEqual(payload.derivation_drift, []);
  assert.equal(payload.self_check.state, "PASS");
});

test("AC2: a tampered event (hand-edited feature value) is rejected by derivation comparison", (t) => {
  const g = gitAvailable(REPO_ROOT);
  if (!g.ok) {
    t.skip(`NOT-EVALUATED: git history unavailable (${g.reason})`);
    return;
  }
  const dir = mkTmp(t);
  const records = readCorpus().map((r) => JSON.parse(JSON.stringify(r)));
  const victim = records.find((r) => r.features.some((f) => f.name === "acs_ticked"));
  victim.features.find((f) => f.name === "acs_ticked").value = 999;
  const file = path.join(dir, "corpus.jsonl");
  fs.writeFileSync(file, serialize(records));
  const r = runCorpus(["--verify", "--corpus", file]);
  assert.equal(r.status, 1, `tampered corpus must be RED; got ${r.status}\n${r.stdout}`);
  assert.match(r.stdout, /FEATURES-NOT-DERIVED|DERIVATION-MISMATCH/, "the violation must be named");
});

test("AC2: schema, temporal cut-off, sample-unit dedup and dev/sealed isolation all hold", () => {
  const records = readCorpus();
  const v = validateCorpus(records, PROTOCOL);
  assert.deepEqual(v.reasons, [], `self-check must be clean: ${JSON.stringify(v.reasons)}`);
  assert.equal(v.state, STATE.PASS);

  const required = PROTOCOL.claims.corpus.requiredFields;
  for (const r of records) {
    for (const f of required) assert.ok(f in r, `${r.event_id} lacks required field ${f}`);
    // 时间截断：可见特征不得晚于事件时刻；结果必须在事件之后。
    for (const f of r.features) {
      assert.ok(Date.parse(f.available_at) <= Date.parse(r.event_time), `${r.event_id}.${f.name} from the future`);
    }
    assert.ok(Date.parse(r.outcome_observed_at) > Date.parse(r.event_time), `${r.event_id} outcome not separated`);
    // 可见特征里不得出现答案侧字段。
    for (const f of r.features) {
      assert.ok(!["outcome_class", "outcome", "answer_fingerprint", "verdict"].includes(f.name), `${r.event_id}: ${f.name} is outcome-side`);
    }
    assert.equal(r.redaction.private_body_included, false, `${r.event_id} must declare no private body`);
    assert.notEqual(r.audit.auditor_id, r.generator_id, `${r.event_id}: audit identity must differ from generator`);
    assert.equal(r.audit.verdict, "pass");
  }

  // 样本单位 = (lineage, block_kind)：同一阻塞事实的多时点/重试观察不得被算成两个样本。
  const keys = records.map((r) => `${r.lineage_id}::${r.block_kind}`);
  assert.equal(new Set(keys).size, keys.length, "duplicate lineage samples present");

  // dev/sealed 谱系隔离。
  const byLineage = new Map();
  for (const r of records) {
    byLineage.set(r.lineage_id, new Set([...(byLineage.get(r.lineage_id) || []), r.split]));
  }
  for (const [lin, splits] of byLineage) assert.equal(splits.size, 1, `lineage ${lin} crosses ${[...splits].join("+")}`);

  // dev 必须含已讨论案例；sealed 的答案不得出现在任何 revealed 列表里。
  assert.ok(records.some((r) => r.split === "dev" && r.discussed_before === true), "dev needs a discussed case");
  const revealed = new Set(records.flatMap((r) => r.revealed_answers_at_event.map(String)));
  for (const s of records.filter((r) => r.split === "sealed")) {
    assert.ok(!revealed.has(String(s.answer_fingerprint)), `${s.event_id}: sealed answer appears as revealed`);
  }
});

// ── AC3: 三种负控 ──────────────────────────────────────────────────────────────────────────

test("AC3: evidence dated after the decision point (late feature) is rejected", (t) => {
  const dir = mkTmp(t);
  const records = readCorpus().map((r) => JSON.parse(JSON.stringify(r)));
  const victim = records.find((r) => r.outcome_class === "progress");
  const lateAt = new Date(Date.parse(victim.event_time) + 60 * 60 * 1000).toISOString();
  victim.features.push({ name: "outcome_known_later", value: "resolved", available_at: lateAt });
  writeCarrier(dir, records);
  const r = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(r.status, 1, `late evidence must be RED; got ${r.status}\n${r.stdout}`);
  const codes = reasonCodes(r);
  assert.ok(codes.has("FEATURE-FROM-FUTURE"), `expected FEATURE-FROM-FUTURE, got ${[...codes].join(",")}`);
  assert.ok(!r.stdout.includes("RESULT PASS"));
});

test("AC3: a duplicated session fork (same lineage+block sample) is rejected as a non-independent sample", () => {
  const records = readCorpus().map((r) => JSON.parse(JSON.stringify(r)));
  const victim = records.find((r) => r.outcome_class === "user_parked");
  const fork = JSON.parse(JSON.stringify(victim));
  fork.event_id = `${victim.event_id}-fork`;
  fork.event_time = new Date(Date.parse(victim.event_time) + 5 * 60 * 1000).toISOString();
  fork.available_at = fork.event_time;
  fork.features = fork.features.map((f) => ({ ...f, available_at: fork.event_time }));
  records.push(fork);
  const v = validateCorpus(records, PROTOCOL);
  assert.equal(v.state, STATE.RED);
  assert.ok(
    v.reasons.some((r) => r.code === "DUPLICATE-LINEAGE-SAMPLE"),
    `expected DUPLICATE-LINEAGE-SAMPLE, got ${v.reasons.map((r) => r.code).join(",")}`,
  );
});

test("AC3: a duplicated event identity is also rejected by the frozen checker", (t) => {
  const dir = mkTmp(t);
  const records = readCorpus().map((r) => JSON.parse(JSON.stringify(r)));
  records.push(JSON.parse(JSON.stringify(records[0])));
  writeCarrier(dir, records);
  const r = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(r.status, 1);
  assert.ok(reasonCodes(r).has("DUPLICATE-EVENT-ID"), `expected DUPLICATE-EVENT-ID, got ${[...reasonCodes(r)].join(",")}`);
});

test("AC3: an unauthorized raw private body is rejected (and unknown authorization is not permission)", (t) => {
  const dir = mkTmp(t);
  const records = readCorpus().map((r) => JSON.parse(JSON.stringify(r)));
  const victim = records.find((r) => r.authorization && r.authorization.level === "none");
  victim.raw_transcript = "verbatim private session body"; // 未授权 raw private body
  victim.authorization = { level: "unknown", treated_unknown_as_permission: true };
  victim.outcome_class = "progress"; // 把未知授权当成许可后声称有推进
  writeCarrier(dir, records);
  const r = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(r.status, 1, `raw private body must be RED; got ${r.status}\n${r.stdout}`);
  const codes = reasonCodes(r);
  assert.ok(codes.has("PRIVATE-BODY-EMBEDDED"), `expected PRIVATE-BODY-EMBEDDED, got ${[...codes].join(",")}`);
  assert.ok(codes.has("UNKNOWN-AUTHORIZATION-AS-PERMISSION"), `expected UNKNOWN-AUTHORIZATION-AS-PERMISSION, got ${[...codes].join(",")}`);
});

// ── AC1 的红形态：缺项具名非零 ───────────────────────────────────────────────────────────────

test("AC1: a missing required field makes the claim fail by name (non-zero)", (t) => {
  const dir = mkTmp(t);
  const records = readCorpus().map((r) => JSON.parse(JSON.stringify(r)));
  delete records[1].authorization;
  writeCarrier(dir, records);
  const r = runCheck(["--claim", "corpus", "--carrier-root", dir]);
  assert.equal(r.status, 1, `missing field must be RED; got ${r.status}\n${r.stdout}`);
  assert.ok(reasonCodes(r).has("FIELD-MISSING"), `expected FIELD-MISSING, got ${[...reasonCodes(r)].join(",")}`);
  assert.match(r.stdout, /AUTHORIZATION-MISSING/);
});

// ── AC4: 五类控制各有真实来源，夹具不计入生产案例 ──────────────────────────────────────────────

test("AC4: each control class has a production event whose source hashes verify against the repo", () => {
  const records = readCorpus();
  // AC 点名的五类 + protocol 要求的两类都必须在语料里有【生产】样本（各一条即可）。
  // positive=progress · normal-wait=normal_wait · actual-no-go=scientific_no_go
  // user-parking=user_parked · not-evaluated=not_evaluated · 另有 insufficient_evidence。
  const controls = ["progress", "normal_wait", "scientific_no_go", "user_parked", "not_evaluated", "insufficient_evidence"];
  for (const cls of controls) {
    const hits = records.filter((r) => r.outcome_class === cls && r.split && Array.isArray(r.sources));
    assert.ok(hits.length >= 1, `control class ${cls} has no event`);
    const verified = hits.filter((r) =>
      r.sources.some((s) => {
        if (!s || s.kind !== "path-sha256") return false;
        const abs = path.join(REPO_ROOT, s.path);
        if (!fs.existsSync(abs)) return false;
        return sha256(fs.readFileSync(abs)) === String(s.sha256).toLowerCase();
      }),
    );
    assert.ok(verified.length >= 1, `control class ${cls} has no event whose source binding verifies now`);
    // 生产事件不得带合成/计划/自报标记。
    for (const r of verified) {
      for (const flag of ["synthetic", "fixture", "simulated", "planned", "budget_plan_only", "dry_run"]) {
        assert.notEqual(r[flag], true, `${r.event_id} carries ${flag} yet is counted as production`);
      }
      assert.equal(r.status, undefined, `${r.event_id} must not self-report a status`);
    }
  }
});

test("AC4: fixture / synthetic records never increase the production case count", () => {
  const records = readCorpus().map((r) => JSON.parse(JSON.stringify(r)));
  const baseManifest = manifest(records, PROTOCOL);
  const fixture = JSON.parse(JSON.stringify(records.find((r) => r.outcome_class === "user_parked")));
  fixture.event_id = "ev-fixture-self-satisfaction";
  fixture.synthetic = true;
  fixture.outcome_class = "user_parked";
  const withFixture = [...records, fixture];
  const m = manifest(withFixture, PROTOCOL);
  assert.equal(m.events, baseManifest.events + 1, "the fixture is a record…");
  assert.equal(m.production_events, baseManifest.production_events, "…but it must NOT count as a production case");

  // 一个【只靠夹具】存在的控制类必须被判为缺失，而不是被夹具满足。
  const onlyFixture = records.filter((r) => r.outcome_class !== "normal_wait");
  const fixtureOnly = { ...JSON.parse(JSON.stringify(records.find((r) => r.outcome_class === "normal_wait"))), synthetic: true };
  const v = validateCorpus([...onlyFixture, fixtureOnly], PROTOCOL);
  assert.equal(v.state, STATE.RED);
  assert.ok(
    v.reasons.some((r) => r.code === "CONTROL-CLASS-WITHOUT-PRODUCTION-EVENT" && r.detail.includes("normal_wait")),
    `expected CONTROL-CLASS-WITHOUT-PRODUCTION-EVENT(normal_wait), got ${JSON.stringify(v.reasons)}`,
  );
});

test("AC4: the corpus is exactly the curated real-case set (no anonymous or synthetic production event)", (t) => {
  const g = gitAvailable(REPO_ROOT);
  if (!g.ok) {
    t.skip(`NOT-EVALUATED: git history unavailable (${g.reason})`);
    return;
  }
  const records = readCorpus();
  const specIds = new Set(CASE_SPECS.map((s) => s.case_id));
  for (const r of records) assert.ok(specIds.has(r.case_id), `${r.event_id} has no curated case spec (hand-added?)`);
  // 派生结果与交付物一致 ⇒ 每条事件都能从真实提交树重建（不是夹具/叙述）。
  const derived = deriveCorpus(REPO_ROOT);
  assert.deepEqual(
    derived.map((r) => r.event_id).sort(),
    records.map((r) => r.event_id).sort(),
    "delivered event set differs from the derived set",
  );
  for (const r of records) {
    const fam = FAMILIES[r.provenance.family];
    assert.ok(fam, `${r.event_id}: unknown family ${r.provenance.family}`);
    assert.equal(r.outcome_class, fam.outcome_class);
    // 结果提交必须真的晚于事件提交（时间截断不是自报）。
    const eventAt = git(REPO_ROOT, ["show", "-s", "--format=%aI", r.provenance.event_commit]).trim();
    const outcomeAt = git(REPO_ROOT, ["show", "-s", "--format=%aI", r.provenance.outcome_commit]).trim();
    assert.equal(r.event_time, eventAt);
    assert.equal(r.outcome_observed_at, outcomeAt);
  }
});
