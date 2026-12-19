// @test-group engine
// coldstart-warmup-carrier.test.mjs — the GOAL-920 cold-start carrier producer
// (task gap-meta-coldstart-warmup-carrier; AC-994 reads the carrier it writes).
//
// THE GAP THIS FILE GUARDS: AC-994 reads `.quay/report-goal-920-coldstart.json`, and before this
// change NOTHING wrote it. `plugin/scripts/coldstart-warmup-carrier.ts` now runs the landed S5
// mechanisms together (coordinated multi-workspace warmup → partial-safe preview → resumable
// journal → formal report) and projects the carrier from their readings. This file proves the
// projection is a READING, not a hand-written claim sheet.
//
// THE ARMS (each names the claim it settles):
//   A  THE WHOLE PROTOCOL RUNS AND ITS WARMUP/ACCESS READINGS HOLD — a real coordinated warmup over
//      two generated workspaces (every mechanism is the production one; only the MODEL is a
//      controlled drain, recorded as such) completes with all-workspace coverage, fairness, restart
//      and partial-access readings true.
//   B  THE REPORT ARM IS THE DISCRIMINATOR — with a replayed model seam the formal report SUCCEEDS
//      and its citations validate, yet `actualClaudeMapReduce` is FALSE (the production host is the
//      only thing that increments `modelSynthesis.modelCalls`), so the carrier is `evaluated:false`
//      with that reading NAMED. A replay can therefore never produce a passing carrier (硬规则 3b).
//   C  THE TASK'S OWN CRITERION IS SATISFIED BY THE SHAPE IT JUDGES — the runnable `node -e` is read
//      OUT of the task body (never retyped), fails on the seam-produced carrier, and passes once the
//      production reading holds. Each required key is then broken in turn and must red it; a
//      non-40-hex producer identity and an absent carrier are NOT-EVALUATED (exit 3), never pass.
//   D  THE GOAL RECORD'S AC-994 CRITERION agrees with C on the same carrier (it is the real judge
//      the goal store runs, so the carrier must satisfy BOTH), AND its producer guard makes a
//      stale / older-producer / no-cadence / unbound carrier NOT-EVALUATED or red — never pass.
//      Without that arm, a routine that stopped refreshing left AC-994 green forever (AC-1002).
//   E  PRODUCER IDENTITY IS CONTENT, NOT SELF-REPORT — `producerSha` is `git hash-object` of the
//      script, and one changed byte changes it.
//   F  A BROKEN RUN DOES NOT OVERWRITE THE LAST HONEST CARRIER — a protocol that throws writes
//      nothing, leaving the previous carrier byte-identical.
//   G  THE RUN LEAVES NO UNTRACKED PATH — both things a real run writes (the carrier and the fixture
//      tree) are gitignored, and the check that says so can also say NO. Without this, taking the
//      production measurement dirties the checkout and fan-in's clean-tree `ff` refuses every task.
//
// Run: scripts/test.sh plugin/test/coldstart-warmup-carrier.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;
const TASK_ID = "gap-meta-coldstart-warmup-carrier";
const AC994_REL = "goals/AC-994-goal-920-cold-start-warmup-carrier-multi-workspace-resumable.md";

const {
  runColdstartCarrier,
  readColdstartCarrier,
  readProducerSha,
  controlledDrainCallFn,
  COLDSTART_CARRIER_FILE,
  COLDSTART_CARRIER_SCHEMA,
  COLDSTART_PRODUCER_REL,
} = await import(mod("plugin/scripts/coldstart-warmup-carrier.ts"));

// ── the two criteria, both READ from their own carriers (never retyped here) ─────────────────
/** The task's runnable AC: ONE checkbox line under `## AC（draft）`, ticked or not. */
function taskCriterion() {
  const src = fs.readFileSync(path.join(REPO_ROOT, "tasks", `${TASK_ID}.md`), "utf8");
  const line = src.split("\n").find((l) => /^- \[[ x]\] `node -e /.test(l));
  assert.ok(line, `${TASK_ID} must carry its runnable AC as ONE checkbox line starting with \`node -e\``);
  return line.slice(line.indexOf("`") + 1, line.lastIndexOf("`"));
}

/** AC-994's criterion from its goal record's frontmatter — the judge the goal store actually runs. */
function ac994Criterion() {
  const src = fs.readFileSync(path.join(REPO_ROOT, AC994_REL), "utf8");
  assert.ok(src.startsWith("---"), "the AC-994 goal record must carry frontmatter");
  const raw = parseYaml(src.slice(3, src.indexOf("\n---", 3)));
  assert.equal(raw.id, "AC-994");
  assert.equal(typeof raw.criterion, "string");
  return raw.criterion;
}

function runCriterion(command, cwd) {
  const res = spawnSync(command, { cwd, shell: true, encoding: "utf8", timeout: 120_000 });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

// ── the replayed model seam (map + reduce), the arm-B discriminator's other half ─────────────
const reportCall = async (request) => {
  if (request.kind === "map") {
    return { claims: request.units.map((u) => ({ text: `claim about ${u.unitId}`, unitId: u.unitId })), usage: { actualTokens: 12 }, invocations: 1 };
  }
  return { claims: request.claims.map((c) => ({ text: `reduced ${c.claimId}`, claimId: c.claimId })), usage: { actualTokens: 4 }, invocations: 1 };
};

// ── the one producer run every arm reads (a real coordinated protocol, model seam controlled) ─
let producedPromise = null;
function produced() {
  if (producedPromise === null) {
    producedPromise = (async () => {
      const tmp = makeTmpDir("coldstart-carrier-");
      // The criterion re-hashes `plugin/scripts/coldstart-warmup-carrier.ts` from ITS cwd, so the
      // produced carrier is evaluated in a tree that carries the very same bytes.
      const tree = path.join(tmp, "tree");
      fs.mkdirSync(path.join(tree, "plugin", "scripts"), { recursive: true });
      fs.copyFileSync(path.join(REPO_ROOT, COLDSTART_PRODUCER_REL), path.join(tree, COLDSTART_PRODUCER_REL));
      const carrierFile = path.join(tree, COLDSTART_CARRIER_FILE);
      const result = await runColdstartCarrier({
        root: REPO_ROOT,
        workDir: path.join(tmp, "run"),
        outFile: carrierFile,
        concurrencies: [4, 8, 16],
        scaleSectionsPerWorkspace: 8,
        productionSectionsPerWorkspace: 24,
        productionCallFn: () => controlledDrainCallFn(),
        reportCall,
        log: () => {},
      });
      return { tmp, tree, carrierFile, result };
    })();
  }
  return producedPromise;
}

/** The SAME carrier with the one reading a seam cannot produce switched to the production value —
 *  the shape the criteria judge when the production host really answered. */
function greenShape(carrier) {
  const copy = structuredClone(carrier);
  copy.report.actualClaudeMapReduce = true;
  copy.report.modelCalls = 2;
  copy.report.reasons = [];
  copy.reason = null;
  copy.evaluated = true;
  return copy;
}

function writeCarrier(file, carrier) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(carrier, null, 2) + "\n", "utf8");
}

// ── A ───────────────────────────────────────────────────────────────────────────────────────
test("A the producer runs the real protocol and its warmup / restart / partial-access readings hold", async () => {
  const { result } = await produced();
  assert.equal(result.error, null, `the protocol must run to the end (${result.error ?? ""})`);
  assert.equal(result.written, true, "a completed protocol writes the carrier");
  const carrier = result.carrier;
  assert.equal(carrier.schema, COLDSTART_CARRIER_SCHEMA);
  assert.equal(carrier.goal, "GOAL-920");
  assert.equal(carrier.benchmark.batchSize, 10, "the benchmark's fixed batch size is 10");
  assert.deepEqual([...carrier.benchmark.concurrencyTested].sort((a, b) => a - b), [4, 8, 16], "every declared concurrency was really run");
  assert.equal(carrier.runs.length >= 3, true, `at least three coordinated runs must be recorded (got ${carrier.runs.length})`);
  for (const run of carrier.runs) assert.equal(run.completed, true, `run ${run.runId} must have completed its frozen set`);

  // The carrier's own provenance: a stable handle + when it was produced, and a cadence that is
  // NULL because nothing schedules this producer yet (⛔ the producer must not invent one).
  assert.equal(carrier.producerBinding.producedBy, "coldstart-warmup-carrier");
  assert.equal(typeof carrier.producerBinding.producedAt, "string");
  assert.equal(carrier.producerBinding.intervalMinutes, null, "no scheduler declared a cadence — the producer records null, never a made-up interval");

  // warmup: every workspace of the coordinated run drained its OWN frozen set.
  assert.equal(carrier.warmup.allWorkspaces, true);
  assert.equal(carrier.warmup.complete, true);
  assert.equal(carrier.warmup.workspaces.length >= 2, true, "a multi-workspace reading needs at least two workspaces");
  for (const ws of carrier.warmup.workspaces) {
    assert.equal(ws.coverageComplete, true, `workspace ${ws.name} must be complete`);
    assert.equal(ws.remainingEligible, 0, `workspace ${ws.name} must have nothing left eligible`);
    assert.ok(ws.covered > 0 && ws.covered === ws.frozen, `workspace ${ws.name}: ${ws.covered}/${ws.frozen}`);
  }

  // fairness: DIRECT scheduler readings — every workspace got calls in flight, caps respected.
  assert.equal(carrier.warmup.fairnessVerified, true, `fairness reasons: ${carrier.warmup.fairness.reasons.join("; ")}`);
  assert.ok(carrier.warmup.fairness.peakGlobalInFlight >= 2, "the host really had more than one call in flight");
  for (const ws of carrier.warmup.workspaces) assert.ok((carrier.warmup.fairness.perWorkspacePeak[ws.name] ?? 0) >= 1, `workspace ${ws.name} was served, not starved`);

  // restart: the interruption left work, and the resume re-attempted NOTHING it had completed.
  assert.equal(carrier.warmup.restartVerified, true, `restart reasons: ${carrier.warmup.restart.reasons.join("; ")}`);
  assert.ok(carrier.warmup.restart.completedBeforeResume > 0, "sections were completed before the resume");
  assert.equal(carrier.warmup.restart.reattemptedAfterResume, 0, "no completed section was attempted again after the resume");
  assert.ok(carrier.warmup.restart.callsAfterResume > carrier.warmup.restart.callsBeforeResume, "the resumed invocation did real work");

  // partial access: an INCOMPLETE preview was readable, and the formal pointer never moved for it.
  assert.equal(carrier.partialAccess.availableDuringWarmup, true, `partial-access reasons: ${carrier.partialAccess.reasons.join("; ")}`);
  assert.equal(carrier.partialAccess.preview.complete, false, "the preview built mid-warmup must state it is incomplete");
  assert.ok(carrier.partialAccess.preview.covered < carrier.partialAccess.preview.eligible, "the preview covered strictly less than the frozen set");
  assert.equal(carrier.partialAccess.preview.movedLatest, false, "a preview never moves the formal latest pointer");
  assert.equal(carrier.partialAccess.latest.duringWarmup, "absent", "no formal report existed while warming");
  assert.equal(carrier.partialAccess.promotedToLatestOnlyWhenComplete, true);
  assert.equal(carrier.partialAccess.latest.afterFormalReport, "ok", "the formal report did move latest once coverage was complete");
  assert.equal(carrier.partialAccess.latest.reportId, carrier.report.reportId, "latest names THAT report");

  // the reads come from the carriers on disk, not from memory: the preview revision and the report
  // really exist under the workspace's runtime tree.
  const previewRoot = carrier.warmup.workspaces[0].root;
  assert.ok(fs.existsSync(path.join(previewRoot, ".quay", "reports", "latest.json")), "the workspace carries the formal latest pointer on disk");
  assert.ok(fs.existsSync(path.join(previewRoot, ".quay", "reports", "runs", carrier.report.runId, "report.json")), "the formal report is published on disk");
});

// ── B ───────────────────────────────────────────────────────────────────────────────────────
test("B a replayed model seam succeeds at the report yet cannot read as actual Claude map/reduce", async () => {
  const { result } = await produced();
  const carrier = result.carrier;
  assert.equal(carrier.report.source, "model", "the run's plan really asked for model synthesis");
  assert.equal(carrier.report.modelCalls, 0, "a seam answers zero production host calls — that is the discriminator");
  assert.equal(carrier.report.actualClaudeMapReduce, false);
  assert.equal(carrier.report.citationsValidated, true, "the citations of the seam-produced report DO validate — the false reading is not a blanket failure");
  assert.equal(carrier.evaluated, false, "the carrier states it is not a pass");
  assert.match(String(carrier.reason), /actual Claude map\/reduce not established/, "the false reading is NAMED, never silent");
});

// ── C ───────────────────────────────────────────────────────────────────────────────────────
test("C the task's own AC is satisfied by the production shape and reds on every required reading", async () => {
  const { tree, carrierFile, result } = await produced();
  const command = taskCriterion();
  const green = greenShape(result.carrier);

  writeCarrier(carrierFile, green);
  const pass = runCriterion(command, tree);
  assert.equal(pass.status, 0, `the production-shaped carrier must satisfy the task's AC:\n${pass.stderr}\n${pass.stdout}`);

  const reds = [
    ["warmup.complete", (c) => { c.warmup.complete = false; }],
    ["warmup.fairnessVerified", (c) => { c.warmup.fairnessVerified = false; }],
    ["warmup.restartVerified", (c) => { c.warmup.restartVerified = false; }],
    ["partialAccess.availableDuringWarmup", (c) => { c.partialAccess.availableDuringWarmup = false; }],
    ["partialAccess.promotedToLatestOnlyWhenComplete", (c) => { c.partialAccess.promotedToLatestOnlyWhenComplete = false; }],
    ["report.actualClaudeMapReduce", (c) => { c.report.actualClaudeMapReduce = false; }],
    ["report.citationsValidated", (c) => { c.report.citationsValidated = false; }],
    ["benchmark.batchSize", (c) => { c.benchmark.batchSize = 8; }],
    ["benchmark.concurrencyTested", (c) => { c.benchmark.concurrencyTested = [4, 8]; }],
    ["runs below three", (c) => { c.runs = c.runs.slice(0, 2); }],
    ["an incomplete run", (c) => { c.runs[0].completed = false; }],
    ["producerSha mismatch", (c) => { c.producerBinding.producerSha = "0".repeat(40); }],
  ];
  for (const [label, mutate] of reds) {
    const broken = structuredClone(green);
    mutate(broken);
    writeCarrier(carrierFile, broken);
    const verdict = runCriterion(command, tree);
    assert.equal(verdict.status, 1, `「${label}」 must FAIL the criterion (got ${verdict.status})`);
  }

  // A producer identity that is not a blob id is NOT-EVALUATED (3), never a red handed to a human
  // as if the mechanism had answered.
  const noIdentity = structuredClone(green);
  noIdentity.producerBinding.producerSha = "not-a-sha";
  writeCarrier(carrierFile, noIdentity);
  assert.equal(runCriterion(command, tree).status, 3, "an unreadable producer identity is exit 3");

  // No carrier at all is exit 3 — 「no reading yet」 is never 「pass」.
  fs.rmSync(carrierFile, { force: true });
  const absent = runCriterion(command, tree);
  assert.equal(absent.status, 3, `an absent carrier must be exit 3:\n${absent.stderr}`);
  assert.match(absent.stderr, /carrier not evaluated|carrier unavailable/);

  writeCarrier(carrierFile, green); // restore for the arms that follow
});

// ── D ───────────────────────────────────────────────────────────────────────────────────────
test("D the goal record's AC-994 criterion agrees with the task's AC on the same carrier", async () => {
  const { tree, carrierFile, result } = await produced();
  const command = ac994Criterion();
  const green = greenShape(result.carrier);

  // AC-994 carries a CONSUMER-SIDE producer guard on top of the content check (AC-1002's gap): the
  // carrier only counts as current evidence when the producer identity matches the script on disk,
  // a cadence is declared, and it was produced within 2× that interval. A live routine sets both
  // (the routine's DEFAULT_INTERVAL_MINUTES=1440), so every pass/content arm must start from that
  // shape — ⛔ never the bare one-shot producer output, whose `intervalMinutes` is null by design.
  const current = (c) => {
    c.producerBinding.intervalMinutes = 1440;
    c.producerBinding.producedAt = new Date().toISOString();
    return c;
  };

  writeCarrier(carrierFile, current(structuredClone(green)));
  const pass = runCriterion(command, tree);
  assert.equal(pass.status, 0, `AC-994 must evaluate on the production-shaped carrier:\n${pass.stderr}\n${pass.stdout}`);

  for (const [label, mutate] of [
    ["warmup.allWorkspaces", (c) => { c.warmup.allWorkspaces = false; }],
    ["warmup.restartVerified", (c) => { c.warmup.restartVerified = false; }],
    ["partialAccess.promotedToLatestOnlyWhenComplete", (c) => { c.partialAccess.promotedToLatestOnlyWhenComplete = false; }],
    ["report.actualClaudeMapReduce", (c) => { c.report.actualClaudeMapReduce = false; }],
    ["benchmark.concurrencyTested", (c) => { c.benchmark.concurrencyTested = [4, 16]; }],
  ]) {
    const broken = current(structuredClone(green));
    mutate(broken);
    writeCarrier(carrierFile, broken);
    assert.equal(runCriterion(command, tree).status, 1, `「${label}」 must FAIL AC-994`);
  }

  // The freshness/binding guards — the consumer half AC-994 was missing (AC-1002's finding). A
  // carrier written by a producer that no longer matches, or not refreshed by a live routine, is
  // NOT-EVALUATED (3), never a verdict handed to a human as if the mechanism had answered; one that
  // IS bound but stopped being refreshed is a real red (1), because the reading did get taken and
  // is genuinely stale. Either way ⛔ never pass.
  for (const [label, mutate, expected] of [
    ["stale carrier beyond 2x its declared interval", (c) => { c.producerBinding.producedAt = new Date(Date.now() - (c.producerBinding.intervalMinutes * 2 + 120) * 60_000).toISOString(); }, 1],
    ["an older producer's sha", (c) => { c.producerBinding.producerSha = "0".repeat(40); }, 3],
    ["no declared interval", (c) => { c.producerBinding.intervalMinutes = null; }, 3],
    ["no producerBinding", (c) => { delete c.producerBinding; }, 3],
  ]) {
    const broken = current(structuredClone(green));
    mutate(broken);
    writeCarrier(carrierFile, broken);
    const verdict = runCriterion(command, tree);
    assert.equal(verdict.status, expected, `「${label}」 must exit ${expected} under AC-994 (got ${verdict.status}):\n${verdict.stderr}`);
  }

  fs.rmSync(carrierFile, { force: true });
  assert.equal(runCriterion(command, tree).status, 3, "an absent carrier must be NOT-EVALUATED for AC-994 too");
  writeCarrier(carrierFile, current(structuredClone(green)));
});

// ── E ───────────────────────────────────────────────────────────────────────────────────────
test("E producer identity is the file's content, not a self-report", async () => {
  const { tmp, result } = await produced();
  const copy = path.join(tmp, "producer-copy.ts");
  fs.copyFileSync(path.join(REPO_ROOT, COLDSTART_PRODUCER_REL), copy);
  const same = readProducerSha(copy);
  assert.equal(same.sha, result.carrier.producerBinding.producerSha, "the recorded id IS git hash-object of this script");
  const expected = spawnSync("git", ["hash-object", path.join(REPO_ROOT, COLDSTART_PRODUCER_REL)], { encoding: "utf8" }).stdout.trim();
  assert.equal(result.carrier.producerBinding.producerSha, expected, "the carrier binds the script the criterion re-hashes");

  fs.appendFileSync(copy, "\n// one changed byte\n");
  const changed = readProducerSha(copy);
  assert.notEqual(changed.sha, same.sha, "a changed producer is a DIFFERENT identity (the criterion then asks for a re-test)");

  const read = readColdstartCarrier(path.dirname(path.join(tmp, "x")));
  assert.equal(read.state, "absent", "a workspace with no carrier reads absent, not ok");
});

// ── F ───────────────────────────────────────────────────────────────────────────────────────
test("F a broken run leaves the last honest carrier untouched", async () => {
  const { tmp, carrierFile, result } = await produced();
  // Arms C/D restore a mutated copy for their own reads; start from the PRISTINE carrier so this
  // arm's baseline is the run's own artifact.
  writeCarrier(carrierFile, result.carrier);
  const before = fs.readFileSync(carrierFile, "utf8");
  assert.deepEqual(JSON.parse(before), result.carrier);

  const failed = await runColdstartCarrier({
    root: REPO_ROOT,
    workDir: path.join(tmp, "broken"),
    outFile: carrierFile,
    runScale: false,
    productionSectionsPerWorkspace: 8,
    // The formal report's task read fails: an infrastructure failure AFTER the warmup, which the
    // producer returns as an error instead of writing a red carrier over the honest one. (A model
    // call that simply fails is different — the drain records it as a reading and the run completes.)
    readWorkspaceTasks: async () => {
      throw new Error("injected workspace read failure (test)");
    },
    reportCall,
    log: () => {},
  });
  assert.equal(failed.written, false, "a protocol that could not run must not write a carrier");
  assert.notEqual(failed.error, null, "the failure is returned by name");
  assert.equal(fs.readFileSync(carrierFile, "utf8"), before, "the previous carrier is byte-identical after the broken run");
});

// ── G ───────────────────────────────────────────────────────────────────────────────────────
// A real `--run` writes TWO paths under the workspace: the carrier AC-994 reads, and the fixture
// tree. Both must be gitignored — measured 2026-12-19: one full protocol run left 1,344 fixture
// files (8.1 MB) plus the carrier as UNTRACKED, and this repo has no `.quay/` catch-all, so a taken
// measurement would dirty the checkout and make fan-in's clean-tree `ff` refuse every task. The
// rules live in the root `.gitignore` (ONE source of truth, ⛔ not retyped here — only the paths are).
test("G a real run writes nothing untracked: the carrier and the fixture tree are gitignored", () => {
  const ignoreVerdict = (rel) => spawnSync("git", ["check-ignore", "-q", rel], { cwd: REPO_ROOT }).status;
  const written = [
    COLDSTART_CARRIER_FILE,
    path.posix.join(path.posix.dirname(COLDSTART_CARRIER_FILE), "coldstart", "production", "ws-a", "tasks", "probe.md"),
  ];
  for (const rel of written) {
    assert.equal(ignoreVerdict(rel), 0, `${rel} is WRITTEN by a real run but NOT gitignored — the run would leave an untracked path (add a per-carrier rule to the root .gitignore)`);
  }
  // The other half of the reading (hard rule 2): the SAME predicate must be able to answer NO on a
  // path a run does not write, otherwise `0` above is not a measurement of anything.
  const control = path.posix.join("tasks", `${TASK_ID}.md`);
  assert.equal(ignoreVerdict(control), 1, `control ${control} must NOT be ignored — the check cannot distinguish "ignored" from "always 0"`);
});
