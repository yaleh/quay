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
//   H  THE SCHEDULING PROJECTION IS PRESENT AND RECONCILES (AC-1005) — a real run's carrier declares
//      `scheduling.workspaces[]` (drain / recentFirst / antiStarvation) for two workspaces, every
//      block EQUALS an independent recomputation from that workspace's own run.json/snapshot.json/
//      journal.jsonl, and AC-1005's OWN criterion — read out of the goal record, never retyped —
//      exits 0 on that carrier.
//   I  THE PROJECTION IS DERIVED, NOT A CONSTANT — two fixture sizes (80 / 120 sections at c=4) give
//      `drain.rounds` = 2 / 3, each equal to its own mechanism `run.json` `rounds.length`; both pass
//      AC-1005's criterion. A hard-coded projection cannot satisfy both.
//   J  THE SCHEDULING CLAUSES ARE FALSIFIABLE — on ONE real run: a mutated declaration (mechanism
//      untouched) reds; and with the mechanism mutated AND the declaration re-projected from it (so
//      「declared」 and 「recomputed」 AGREE), an idle round, a swapped frozen-order position and a
//      missing tail `attempt-start` each red the criterion; a deleted `scheduling` block is
//      NOT-EVALUATED (3), never a pass.
//   K  THE ISOLATION + PREVIEW PROJECTIONS RECONCILE (AC-1008) — a real run's carrier declares
//      `isolation.workspaces[]` (≥2, distinct scopes/roots, exactly one really broken with a named
//      reason, healthy rows completed+complete, `leakedCarriers` a scanned integer) and a `preview`
//      block that EQUALS the workspace's own `quay-report-preview/v1` revision file field by field;
//      AC-1008's OWN criterion — read out of the goal record, never retyped — exits 0 on it.
//   L  THE ISOLATION/PREVIEW PROJECTION IS DERIVED, NOT A CONSTANT — two fixture sizes give two
//      different `preview.coverage.eligible` / `covered`, each equal to its own revision file.
//   M  THE ISOLATION/PREVIEW CLAUSES ARE FALSIFIABLE — one mutation per arm, one named non-zero
//      exit: shared scope, no broken row, a healthy row that is not completed, a carrier under
//      another root, a broken reason inside a healthy record, a carrier/runDoc state mismatch,
//      `leakedCarriers:1`, `provisional:false`, `movedLatest:true`, a coverage that does not close
//      and a ratio that disagrees all exit 1; a deleted `isolation` / `preview` / revision file is
//      NOT-EVALUATED (3), never a pass.
//
// (K/L/M are AC-1008's arms; H/I/J above are AC-1005's — the two tasks share this producer.)
//
//   N  (AC-1020) A REAL PROJECT ROOT IS VERIFIED — `kind` is never derived from the argument count:
//      two real workspaces verify with the five evidence fields (configPresent / providerTasksDir /
//      tasksDirInsideRoot / taskCount / realRoot), each recomputable by a third party; a Provider
//      read of zero tasks fails.
//   N2 (AC-1020) an EMPTY `tasks/` store (the task's measured hole) fails by name.
//   N3 (AC-1020) a bare directory and a store pointing OUTSIDE the root fail by name.
//   N4 (AC-1020) a root inside the carrier's own `.quay/coldstart` scratch fails by name.
//   O  (AC-1020) THE PRODUCTION ARM WIRES IT — verified roots give `operator-supplied` rows whose
//      evidence equals a fresh verification; an empty / half-real / scratch group is refused AS A
//      WHOLE and falls back to the fixture twins with every bad root NAMED in `warmup.reasons`.
//      (The mutation control — forcing the P1 verdict true — turns N2/N3/N4 and O red.)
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
  projectSchedulingWorkspace,
  COLDSTART_CARRIER_FILE,
  COLDSTART_CARRIER_SCHEMA,
  COLDSTART_PRODUCER_REL,
  writeFixtureWorkspace,
  verifyRealWorkspaceRoot,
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

/** AC-1005's criterion from ITS goal record — the judge that reads `scheduling.workspaces[]` and
 *  re-opens each listed workspace's own mechanism carriers. ⛔ Never retyped here: the record is the
 *  single source of truth, so a change to the judge cannot leave this file judging something else. */
function ac1005Criterion() {
  const dir = path.join(REPO_ROOT, "goals");
  const name = fs.readdirSync(dir).find((n) => n.startsWith("AC-1005-"));
  assert.ok(name, "goals/ must carry the AC-1005 record");
  const src = fs.readFileSync(path.join(dir, name), "utf8");
  assert.ok(src.startsWith("---"), "the AC-1005 goal record must carry frontmatter");
  const raw = parseYaml(src.slice(3, src.indexOf("\n---", 3)));
  assert.equal(raw.id, "AC-1005");
  assert.equal(typeof raw.criterion, "string");
  return raw.criterion;
}

/** AC-1008's criterion from ITS goal record — the judge that reads `isolation` + `preview` and
 *  re-opens the coordinator run document and the preview revision file. ⛔ Never retyped here. */
function ac1008Criterion() {
  const dir = path.join(REPO_ROOT, "goals");
  const name = fs.readdirSync(dir).find((n) => n.startsWith("AC-1008-"));
  assert.ok(name, "goals/ must carry the AC-1008 record");
  const src = fs.readFileSync(path.join(dir, name), "utf8");
  assert.ok(src.startsWith("---"), "the AC-1008 goal record must carry frontmatter");
  const raw = parseYaml(src.slice(3, src.indexOf("\n---", 3)));
  assert.equal(raw.id, "AC-1008");
  assert.equal(typeof raw.criterion, "string");
  return raw.criterion;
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

/** The SAME carrier with the readings a REPLAYED SEAM cannot produce switched to their production
 *  values — the shape the criteria judge when the production host really answered.
 *
 *  Since AC-1004 (the latest-promotion gate) there are TWO such readings, and the second FOLLOWS
 *  from the first: the injected `call:` seam records `modelSynthesis.modelCalls:0`, so
 *  `actualClaudeMapReduce` is false AND the formal report is therefore not allowed to hold
 *  `latest.json` (a zero-call report never moves the pointer). Flipping only the first would leave
 *  the carrier in a state no production run can produce (a real map/reduce that did not promote),
 *  so both are flipped here — and both are asserted as FALSE on the seam-produced carrier in arms A
 *  and B. */
function greenShape(carrier) {
  const copy = structuredClone(carrier);
  copy.report.actualClaudeMapReduce = true;
  copy.report.modelCalls = 2;
  copy.report.reasons = [];
  copy.partialAccess.promotedToLatestOnlyWhenComplete = true;
  copy.partialAccess.reasons = [];
  copy.partialAccess.latest = {
    duringWarmup: "absent",
    afterFormalReport: "ok",
    reportId: copy.report.reportId,
    runId: copy.report.runId,
  };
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
  // ── the FORMAL POINTER is a SECOND reading a replayed seam cannot produce (AC-1004) ─────────
  // The formal report in this protocol is produced through the injected `call:` seam, whose report
  // carries `modelSynthesis.modelCalls:0`. The promotion gate therefore WRITES the report but does
  // not repoint `latest` — and the carrier states that by name, instead of reading as 「promoted」.
  assert.equal(carrier.partialAccess.promotedToLatestOnlyWhenComplete, false, "a seam-produced (zero-model-call) formal report cannot hold the pointer (AC-1004)");
  assert.equal(carrier.partialAccess.latest.afterFormalReport, "absent", "no formal latest exists after a seam run");
  assert.equal(carrier.partialAccess.latest.reportId, null, "…so there is no report id to name");
  assert.ok(
    carrier.partialAccess.reasons.some((r) => /latest promotion not established/.test(r)),
    `the missing promotion is NAMED: ${JSON.stringify(carrier.partialAccess.reasons)}`,
  );

  // the reads come from the carriers on disk, not from memory: the preview revision and the report
  // really exist under the workspace's runtime tree, while the pointer (correctly) does not.
  const previewRoot = carrier.warmup.workspaces[0].root;
  assert.equal(fs.existsSync(path.join(previewRoot, ".quay", "reports", "latest.json")), false, "the seam run wrote no formal latest pointer (AC-1004)");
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

// ── H / I / J: AC-1005's scheduling projection ───────────────────────────────────────────────
// The producer projects `scheduling.workspaces[]` from the LOWEST-concurrency scale arm's own
// mechanism carriers. Every arm below reads the mechanism files directly (never the projection's own
// output) so the assertion is 「declared = the mechanism file」, not 「declared = declared」.

/** One run shaped for AC-1005: c=4 over a fixture big enough that the drain takes ≥2 rounds. */
async function schedulingCarrier({ scaleSections, concurrencies = [4], full = false }) {
  const tmp = makeTmpDir("coldstart-scheduling-");
  const tree = path.join(tmp, "tree");
  fs.mkdirSync(path.join(tree, ".quay"), { recursive: true });
  const carrierFile = path.join(tree, COLDSTART_CARRIER_FILE);
  const result = await runColdstartCarrier({
    root: REPO_ROOT,
    workDir: path.join(tmp, "run"),
    outFile: carrierFile,
    concurrencies,
    scaleSectionsPerWorkspace: scaleSections,
    // `full` = the production-shaped protocol (the one the routine runs); otherwise scale-only. Both
    // answer every model call from the controlled drain: zero model cost either way.
    ...(full ? { productionCallFn: () => controlledDrainCallFn(), reportCall } : { runProduction: false }),
    log: () => {},
  });
  return { tmp, tree, carrierFile, result };
}

function mechanismDir(ws) {
  return path.join(ws.root, ".quay", "semantic-cache", "warmup", ws.warmupRunId);
}

function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJsonFile(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

/** The readings the TEST takes from the mechanism carriers — written here, not imported, so it is
 *  an independent recomputation rather than a call to the producer's own projection. */
function readMechanism(ws) {
  const dir = mechanismDir(ws);
  return {
    dir,
    run: readJsonFile(path.join(dir, "run.json")),
    snapshot: readJsonFile(path.join(dir, "snapshot.json")),
    journal: fs.readFileSync(path.join(dir, "journal.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)),
  };
}

/** identity → the index of the round its FIRST `attempt-start` falls inside (the criterion's own
 *  window rule: inclusive bounds, and a boundary timestamp belongs to the EARLIER round). */
function firstAttemptRounds(snapshot, run, journal) {
  const ids = new Set(snapshot.order);
  const windows = run.rounds.map((round) => [Date.parse(round.startedAt), Date.parse(round.endedAt)]);
  const first = new Map();
  for (const record of journal) {
    if (record.t !== "attempt-start" || !ids.has(record.identity)) continue;
    const at = Date.parse(record.at);
    const index = windows.findIndex(([from, to]) => at >= from && at <= to);
    if (index < 0) continue;
    if (!first.has(record.identity) || index < first.get(record.identity)) first.set(record.identity, index);
  }
  return first;
}

test("H (AC-1005) the scheduling projection reconciles with each workspace's own mechanism carriers and its criterion passes", async () => {
  const { tree, carrierFile, result } = await schedulingCarrier({ scaleSections: 160, full: true });
  assert.equal(result.error, null, `the protocol must run to the end (${result.error ?? ""})`);
  assert.equal(result.written, true);
  const carrier = result.carrier;
  const scheduling = carrier.scheduling;
  assert.ok(scheduling && typeof scheduling === "object" && !Array.isArray(scheduling), "the carrier must declare a scheduling block");

  // WHICH coordination: the lowest-concurrency scale arm — the one whose drain is multi-round by
  // construction (a higher-concurrency arm legitimately drains the same fixture in one round, which
  // AC-1005 rejects; ⛔ that arm is never padded into the list to reach the count of 2).
  assert.equal(scheduling.arm, "scale");
  assert.equal(scheduling.concurrency, 4, "the projected arm is the lowest-concurrency scale arm");
  assert.equal(scheduling.batchSize, carrier.benchmark.batchSize);
  assert.equal(scheduling.batchSize, 10);
  assert.deepEqual(scheduling.reasons, [], `the projection must be fully evaluated: ${scheduling.reasons.join("; ")}`);
  assert.equal(scheduling.workspaces.length, 2, "a multi-workspace reading needs two workspaces");

  for (const ws of scheduling.workspaces) {
    const { run, snapshot, journal } = readMechanism(ws);
    // ① drain — every field against the mechanism carrier itself.
    assert.equal(ws.drain.rounds, run.rounds.length, `${ws.name}: declared rounds must equal run.json rounds`);
    assert.equal(ws.drain.rounds, 4, `${ws.name}: 160 sections / (batch 10 × concurrency 4) must take 4 rounds`);
    assert.equal(ws.drain.idleRounds, run.rounds.filter((round) => Number(round.completed) === 0).length);
    assert.equal(ws.drain.idleRounds, 0, `${ws.name}: a continuous drain has no idle round`);
    assert.equal(ws.drain.eligible, snapshot.counts.eligible);
    assert.equal(ws.drain.completed, run.totals.completed + (snapshot.counts.completedFromManifest || 0));
    assert.ok(ws.drain.completed >= ws.drain.eligible, `${ws.name}: completed ${ws.drain.completed} < eligible ${ws.drain.eligible}`);
    assert.equal(ws.drain.state, run.state);
    assert.equal(ws.drain.terminalReason, run.terminalReason);
    // ② recent-first — the frozen order against `taskUpdatedAt DESC, identity ASC`, POSITION BY POSITION.
    assert.equal(ws.recentFirst.orderLength, snapshot.order.length);
    assert.equal(ws.recentFirst.distinctUpdatedAt, new Set(snapshot.targets.map((target) => String(target.taskUpdatedAt))).size);
    assert.ok(ws.recentFirst.distinctUpdatedAt >= 2, `${ws.name}: the fixture must declare ≥2 distinct taskUpdatedAt values (an order check over one constant cannot fail)`);
    const expected = [...snapshot.targets]
      .sort((x, y) => (Number(y.taskUpdatedAt) - Number(x.taskUpdatedAt)) || (x.identity < y.identity ? -1 : x.identity > y.identity ? 1 : 0))
      .map((target) => target.identity);
    assert.equal(expected.length, snapshot.order.length);
    let inversions = 0;
    for (let i = 0; i < expected.length; i += 1) if (expected[i] !== snapshot.order[i]) inversions += 1;
    assert.equal(ws.recentFirst.inversions, inversions, `${ws.name}: declared inversions must equal the recomputed count`);
    assert.equal(ws.recentFirst.inversions, 0, `${ws.name}: the frozen order IS newest-first`);
    // ③ anti-starvation — per-identity attempts located inside a round window.
    const first = firstAttemptRounds(snapshot, run, journal);
    assert.equal(ws.antiStarvation.targets, snapshot.targets.length);
    assert.equal(ws.antiStarvation.attempted, first.size, `${ws.name}: attempted must be a per-identity count`);
    assert.equal(ws.antiStarvation.unattempted, snapshot.targets.length - first.size);
    assert.equal(ws.antiStarvation.unattempted, 0, `${ws.name}: every frozen target was attempted`);
    assert.equal(ws.antiStarvation.maxFirstAttemptRound, first.size > 0 ? Math.max(...first.values()) : -1);
    assert.equal(ws.antiStarvation.lastOrderAttempted, first.has(snapshot.order[snapshot.order.length - 1]));
    assert.equal(ws.antiStarvation.lastOrderAttempted, true, `${ws.name}: the tail of the frozen order was attempted`);
    assert.equal(ws.antiStarvation.deferredTotal, run.totals.deferred);
    assert.equal(ws.antiStarvation.deferredTotal, 0);
  }

  // …and AC-1005's OWN criterion — read out of the goal record, ⛔ never retyped — passes here.
  const verdict = runCriterion(ac1005Criterion(), tree);
  assert.equal(verdict.status, 0, `AC-1005's criterion must pass on the produced carrier:\n${verdict.stderr}\n${verdict.stdout}`);
  assert.match(verdict.stdout, /"workspaces":2/, `the criterion must report the two reconciled workspaces, got: ${verdict.stdout}`);
  assert.equal(fs.existsSync(carrierFile), true, "the carrier the criterion read is the one the producer wrote");
});

test("I (AC-1005) the projection is DERIVED: two fixture sizes give two different drain.rounds", async () => {
  const readings = [];
  for (const [scaleSections, expectedRounds] of [[80, 2], [120, 3]]) {
    const { tree, result } = await schedulingCarrier({ scaleSections });
    assert.equal(result.error, null, `the ${scaleSections}-section run must complete (${result.error ?? ""})`);
    const scheduling = result.carrier.scheduling;
    assert.equal(scheduling.workspaces.length, 2, `${scaleSections} sections: two workspaces are projected`);
    for (const ws of scheduling.workspaces) {
      const { run } = readMechanism(ws);
      assert.equal(ws.drain.rounds, expectedRounds, `${scaleSections} sections at c=4 must take ${expectedRounds} rounds (got ${ws.drain.rounds})`);
      assert.equal(ws.drain.rounds, run.rounds.length, `${scaleSections} sections: ${ws.name}'s block must equal its OWN run.json`);
    }
    const verdict = runCriterion(ac1005Criterion(), tree);
    assert.equal(verdict.status, 0, `the ${scaleSections}-section carrier must still satisfy AC-1005:\n${verdict.stderr}`);
    readings.push(scheduling.workspaces[0].drain.rounds);
  }
  // The two runs differ ONLY in the fixture size, so a projection that hard-codes (or rounds to a
  // constant) cannot produce both readings — this is the 「派生而非常量」 half of the DoD.
  assert.deepEqual(readings, [2, 3], "the same producer must report two different round counts for two different fixtures");
});

test("J (AC-1005) every scheduling clause is falsifiable: one mutation, one named non-zero exit", async () => {
  const base = await schedulingCarrier({ scaleSections: 80 });
  const carrier = base.result.carrier;
  const control = runCriterion(ac1005Criterion(), base.tree);
  assert.equal(control.status, 0, `the control carrier must pass before any mutation:\n${control.stderr}`);

  // ① THE DECLARATION ALONE MOVED, the mechanism untouched ⇒ the reconciliation is what fails.
  const declared = structuredClone(carrier);
  declared.scheduling.workspaces[0].drain.rounds += 1;
  const declaredTree = path.join(base.tmp, "declaration-only", "tree");
  writeCarrier(path.join(declaredTree, COLDSTART_CARRIER_FILE), declared);
  const mismatch = runCriterion(ac1005Criterion(), declaredTree);
  assert.equal(mismatch.status, 1, `a declaration that disagrees with its mechanism carrier must exit 1:\n${mismatch.stderr}`);
  assert.match(mismatch.stderr, /drain\.rounds/, `the disagreement must be NAMED, got: ${mismatch.stderr}`);

  // ②③④ THE MECHANISM MOVED and the declaration FOLLOWS it (re-projected through the producer's own
  // reading), so the reconciliation AGREES in every arm below: what fails is the scheduling property,
  // not the comparison. Each workspace's carriers are copied first — the control run stays intact.
  const mutateMechanism = (label, mutate) => {
    const scratch = path.join(base.tmp, "mutations", label);
    const copy = structuredClone(carrier);
    copy.scheduling.workspaces = copy.scheduling.workspaces.map((ws) => {
      const wsRoot = path.join(scratch, "ws", ws.name);
      fs.cpSync(ws.root, wsRoot, { recursive: true });
      mutate({ root: wsRoot, warmupRunId: ws.warmupRunId });
      const projected = projectSchedulingWorkspace({ name: ws.name, root: wsRoot, warmupRunId: ws.warmupRunId });
      assert.notEqual(projected.reading, null, `${label}: the mutated carriers must stay READABLE (${projected.reasons.join("; ")})`);
      assert.deepEqual(projected.reasons, [], `${label}: a red must come from the property, never from an unreadable carrier`);
      return projected.reading;
    });
    const tree = path.join(scratch, "tree");
    writeCarrier(path.join(tree, COLDSTART_CARRIER_FILE), copy);
    return { tree, carrier: copy };
  };

  // ② an idle round (one round completed nothing) — 「continuous drain」 is not merely 「it ended」.
  const idle = mutateMechanism("idle-round", ({ root, warmupRunId }) => {
    const file = path.join(root, ".quay", "semantic-cache", "warmup", warmupRunId, "run.json");
    const run = readJsonFile(file);
    run.rounds[0].completed = 0;
    writeJsonFile(file, run);
  });
  assert.equal(idle.carrier.scheduling.workspaces[0].drain.idleRounds, 1, "the declaration must FOLLOW the mutated mechanism");
  const idleVerdict = runCriterion(ac1005Criterion(), idle.tree);
  assert.equal(idleVerdict.status, 1, `an idle round with a FOLLOWING declaration must still exit 1:\n${idleVerdict.stderr}`);
  assert.match(idleVerdict.stderr, /idle round/, `the idle round must be NAMED, got: ${idleVerdict.stderr}`);

  // ③ two frozen-order positions swapped — 「newest-first」 becomes falsifiable because the fixture
  // declares ≥2 distinct taskUpdatedAt values (P3).
  const swapped = mutateMechanism("swapped-order", ({ root, warmupRunId }) => {
    const file = path.join(root, ".quay", "semantic-cache", "warmup", warmupRunId, "snapshot.json");
    const snapshot = readJsonFile(file);
    [snapshot.order[0], snapshot.order[1]] = [snapshot.order[1], snapshot.order[0]];
    writeJsonFile(file, snapshot);
  });
  assert.ok(swapped.carrier.scheduling.workspaces[0].recentFirst.inversions > 0, "a swap must show up as inversions in the declaration");
  const swapVerdict = runCriterion(ac1005Criterion(), swapped.tree);
  assert.equal(swapVerdict.status, 1, `a swapped frozen order must exit 1:\n${swapVerdict.stderr}`);
  assert.match(swapVerdict.stderr, /newest-first/, `the recent-first violation must be NAMED, got: ${swapVerdict.stderr}`);

  // ④ the tail of the frozen order never attempted — 「anti-starvation」 is about the LAST identity,
  // not about the attempt total (which stays one line shorter and is enough to hide it from a count).
  const starved = mutateMechanism("starved-tail", ({ root, warmupRunId }) => {
    const dir = path.join(root, ".quay", "semantic-cache", "warmup", warmupRunId);
    const tail = readJsonFile(path.join(dir, "snapshot.json")).order.at(-1);
    const kept = fs.readFileSync(path.join(dir, "journal.jsonl"), "utf8").trim().split("\n").filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((record) => !(record.t === "attempt-start" && record.identity === tail));
    fs.writeFileSync(path.join(dir, "journal.jsonl"), kept.map((record) => JSON.stringify(record)).join("\n") + "\n");
  });
  assert.equal(starved.carrier.scheduling.workspaces[0].antiStarvation.unattempted, 1, "the declaration must FOLLOW the missing attempt");
  assert.equal(starved.carrier.scheduling.workspaces[0].antiStarvation.lastOrderAttempted, false);
  const starvedVerdict = runCriterion(ac1005Criterion(), starved.tree);
  assert.equal(starvedVerdict.status, 1, `a never-attempted tail must exit 1:\n${starvedVerdict.stderr}`);
  assert.match(starvedVerdict.stderr, /never attempted|tail of the frozen order/, `the starvation must be NAMED, got: ${starvedVerdict.stderr}`);

  // ⑤ no scheduling block at all ⇒ NOT-EVALUATED (3): 「nothing was read」 is never 「it passed」.
  const missing = structuredClone(carrier);
  delete missing.scheduling;
  const missingTree = path.join(base.tmp, "no-scheduling", "tree");
  writeCarrier(path.join(missingTree, COLDSTART_CARRIER_FILE), missing);
  const missingVerdict = runCriterion(ac1005Criterion(), missingTree);
  assert.equal(missingVerdict.status, 3, `an absent scheduling block must be exit 3, never a pass:\n${missingVerdict.stderr}`);
  assert.match(missingVerdict.stderr, /no scheduling block/, `the not-evaluated state must be NAMED, got: ${missingVerdict.stderr}`);
});


// ── K / L / M: AC-1008's isolation + preview projections ────────────────────────────────────
// The producer projects `isolation` from ONE host-level coordinator run (two workspaces drain, one
// really fails) and `preview` from a healthy workspace's own `quay-report-preview/v1` revision.
// Every arm below re-opens those mechanism carriers DIRECTLY, so the assertion is
// 「declared = the mechanism file」, not 「declared = declared」.

/** One run shaped for AC-1008: scale arm only (so the run is cheap) with the isolation arm at the
 *  same fixture size. `scaleSectionsPerWorkspace` drives BOTH, which is what makes arm L a
 *  derivation rather than a constant. */
async function isolationCarrier({ scaleSections }) {
  const tmp = makeTmpDir("coldstart-isolation-");
  const tree = path.join(tmp, "tree");
  // The criterion re-hashes nothing here, but keeping the producer bytes identical to the repo's
  // means this tree can also be judged by AC-994/AC-1005 without a second copy.
  fs.mkdirSync(path.join(tree, "plugin", "scripts"), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, COLDSTART_PRODUCER_REL), path.join(tree, COLDSTART_PRODUCER_REL));
  const carrierFile = path.join(tree, COLDSTART_CARRIER_FILE);
  const result = await runColdstartCarrier({
    root: REPO_ROOT,
    workDir: path.join(tmp, "run"),
    outFile: carrierFile,
    concurrencies: [4],
    scaleSectionsPerWorkspace: scaleSections,
    runProduction: false,
    log: () => {},
  });
  return { tmp, tree, carrierFile, result };
}

/** The preview revision file the CARRIER's own `workspaceScope` locates — re-opened from disk. */
function previewRevisionOf(carrier) {
  const pv = carrier.preview;
  const owner = carrier.isolation.workspaces.find((ws) => ws.workspaceScope === pv.workspaceScope);
  assert.ok(owner, `preview.workspaceScope ${JSON.stringify(pv.workspaceScope)} must locate an owner workspace`);
  return { owner, file: path.join(owner.root, ".quay", "reports", "previews", `${pv.revisionId}.json`) };
}

const PREVIEW_COVERAGE_KEYS = ["eligible", "covered", "pending", "deferred", "failed", "tombstoned", "dangling", "ratio"];

test("K (AC-1008) the isolation + preview projections reconcile with the run document and the revision file", async () => {
  const { tree, carrierFile, result } = await produced();
  // Start from the PRISTINE carrier: arms C/D restore a mutated copy for their own reads.
  writeCarrier(carrierFile, result.carrier);
  const carrier = result.carrier;

  // ── isolation: the task/cache/FAILURE property, read back out of the coordinator run document ──
  const isolation = carrier.isolation;
  assert.ok(isolation && typeof isolation === "object" && !Array.isArray(isolation), "the carrier must declare an isolation block");
  assert.equal(typeof isolation.runDoc, "string", "the isolation reading must point at the coordinator run document");
  assert.deepEqual(isolation.reasons, [], `the isolation projection must be fully evaluated: ${isolation.reasons.join("; ")}`);
  assert.ok(isolation.workspaces.length >= 2, `a multi-workspace isolation reading needs ≥2 workspaces (got ${isolation.workspaces.length})`);
  assert.equal(new Set(isolation.workspaces.map((ws) => ws.workspaceScope)).size, isolation.workspaces.length, "no two workspaces may share one workspaceScope");
  assert.equal(new Set(isolation.workspaces.map((ws) => path.resolve(ws.root))).size, isolation.workspaces.length, "no two workspaces may share one root");

  const broken = isolation.workspaces.filter((ws) => ws.broken === true);
  assert.equal(broken.length, 1, "exactly one workspace must have been EXERCISED as broken — failure isolation is measured, never assumed");
  assert.ok(broken[0].reason && broken[0].reason.trim() !== "", "the broken workspace must carry the coordinator's own named reason");
  assert.notEqual(broken[0].state, "completed", "a broken workspace is not completed");
  for (const ws of isolation.workspaces.filter((w) => w.broken !== true)) {
    assert.equal(ws.state, "completed", `healthy workspace ${ws.name} must be completed`);
    assert.equal(ws.coverageComplete, true, `healthy workspace ${ws.name} must have completed its coverage`);
  }
  // ⛔ leakedCarriers is a SCAN result: the same predicate must be able to answer non-zero, so the
  // control below asserts the scan really saw carriers (an empty scan would make 0 vacuous).
  assert.equal(isolation.leakedCarriers, 0, "no carrier may resolve under another workspace's root");
  assert.ok(isolation.workspaces.every((ws) => Array.isArray(ws.carrierRoots) && ws.carrierRoots.length > 0), "every workspace must list the carriers that really exist under its own root");

  // …reconciled field by field against the run document the criterion itself re-opens.
  const runDocPath = path.join(tree, isolation.runDoc);
  const runDoc = readJsonFile(runDocPath);
  for (const ws of isolation.workspaces) {
    const row = runDoc.workspaces.find((r) => r.name === ws.name);
    assert.ok(row, `the run document must name workspace ${ws.name}`);
    assert.equal(ws.state, row.state, `${ws.name}: carrier state must equal the run document's`);
    assert.equal(String(ws.reason ?? null), String(row.reason ?? null), `${ws.name}: carrier reason must be the coordinator's own`);
    assert.equal(ws.workspaceScope, row.snapshot.workspaceScope, `${ws.name}: the scope must be the frozen snapshot's`);
    assert.equal(ws.coverageComplete, row.progress?.coverageComplete === true, `${ws.name}: coverageComplete must be the run document's reading`);
  }

  // ── preview: the warmup preview binding, read back out of the revision file ────────────────────
  const pv = carrier.preview;
  assert.ok(pv && typeof pv === "object" && !Array.isArray(pv), "the carrier must declare a preview block");
  assert.deepEqual(pv.reasons, [], `the preview projection must be fully evaluated: ${pv.reasons.join("; ")}`);
  assert.match(String(pv.revisionId), /^prev:[0-9a-f]{64}$/, "revisionId is a content address");
  assert.match(String(pv.warmupSnapshotId), /^warmup-snap:[0-9a-f]{64}$/, "warmupSnapshotId is a frozen snapshot id");
  assert.equal(pv.provisional, true, "a preview is provisional");
  assert.equal(pv.movedLatest, false, "building a preview must not move the formal latest pointer");
  assert.ok(Array.isArray(pv.formalPublication.requiredBeforeLatest) && pv.formalPublication.requiredBeforeLatest.length > 0, "formalPublication.requiredBeforeLatest must be non-empty");

  const { owner, file: revisionFile } = previewRevisionOf(carrier);
  const revision = readJsonFile(revisionFile);
  assert.equal(revision.schema, "quay-report-preview/v1");
  assert.equal(revision.revisionId, pv.revisionId, "the carrier names the revision the file holds");
  assert.equal(revision.warmupSnapshotId, pv.warmupSnapshotId, "the carrier binds the revision's own snapshot");
  assert.equal(revision.provisional, true);
  assert.equal(pv.workspaceScope, revision.workspaceScope, "the carrier's scope must be the revision's scope");
  for (const key of PREVIEW_COVERAGE_KEYS) assert.equal(pv.coverage[key], revision.coverage[key], `carrier coverage.${key} must equal the revision's`);
  const sum = ["covered", "pending", "deferred", "failed", "tombstoned", "dangling"].reduce((n, k) => n + revision.coverage[k], 0);
  assert.equal(sum, revision.coverage.eligible, "the seven-key coverage partition must close on the revision itself");
  assert.ok(fs.existsSync(revisionFile), `the revision file the criterion opens must exist: ${revisionFile}`);

  // …and AC-1008's OWN criterion — read out of the goal record, ⛔ never retyped — passes here.
  const verdict = runCriterion(ac1008Criterion(), tree);
  assert.equal(verdict.status, 0, `AC-1008's criterion must pass on the produced carrier:\n${verdict.stderr}\n${verdict.stdout}`);
  assert.match(verdict.stdout, new RegExp(`"workspaces":${isolation.workspaces.length}`), `the criterion must report the reconciled workspaces, got: ${verdict.stdout}`);
  assert.equal(fs.existsSync(carrierFile), true, "the carrier the criterion read is the one the producer wrote");
});

test("L (AC-1008) the isolation/preview projection is DERIVED: two fixture sizes give two different coverages", async () => {
  const readings = [];
  for (const [scaleSections, expectedEligible] of [[8, 8], [12, 12]]) {
    const { tree, result } = await isolationCarrier({ scaleSections });
    assert.equal(result.error, null, `the ${scaleSections}-section run must complete (${result.error ?? ""})`);
    assert.equal(result.written, true);
    const pv = result.carrier.preview;
    assert.ok(pv, `the ${scaleSections}-section run must project a preview block`);
    const { file } = previewRevisionOf(result.carrier);
    const revision = readJsonFile(file);
    // 「declared = the mechanism file」, per size.
    assert.equal(pv.coverage.eligible, revision.coverage.eligible, `${scaleSections} sections: eligible must equal the revision's own reading`);
    assert.equal(pv.coverage.covered, revision.coverage.covered, `${scaleSections} sections: covered must equal the revision's own reading`);
    assert.equal(pv.coverage.eligible, expectedEligible, `${scaleSections} sections: the frozen eligible set is the fixture size`);
    const verdict = runCriterion(ac1008Criterion(), tree);
    assert.equal(verdict.status, 0, `the ${scaleSections}-section carrier must still satisfy AC-1008:\n${verdict.stderr}`);
    readings.push([pv.coverage.eligible, pv.coverage.covered]);
  }
  // The two runs differ ONLY in the fixture size, so a projection that hard-codes (or rounds to a
  // constant) cannot produce both readings — this is the 「派生而非常量」 half of the DoD.
  assert.deepEqual(readings.map((r) => r[0]), [8, 12], "the same producer must report two different eligible sets for two different fixtures");
  assert.notDeepEqual(readings[0], readings[1], "the coverage reading must move with the fixture");
});

test("M (AC-1008) every isolation/preview clause is falsifiable: one mutation, one named non-zero exit", async () => {
  const base = await isolationCarrier({ scaleSections: 8 });
  assert.equal(base.result.error, null, `the control run must complete (${base.result.error ?? ""})`);
  const carrier = base.result.carrier;
  writeCarrier(base.carrierFile, carrier);
  const control = runCriterion(ac1008Criterion(), base.tree);
  assert.equal(control.status, 0, `the control carrier must pass before any mutation:\n${control.stderr}`);

  const healthy = carrier.isolation.workspaces.find((ws) => ws.broken !== true);
  const brokenRow = carrier.isolation.workspaces.find((ws) => ws.broken === true);
  const otherHealthy = carrier.isolation.workspaces.find((ws) => ws !== healthy && ws.broken !== true);
  assert.ok(healthy && otherHealthy && brokenRow, "the control carrier must carry two healthy workspaces and one broken one");

  // ①–⑨ THE DECLARATION ALONE MOVED, the mechanism untouched ⇒ the property is what fails.
  for (const [label, mutate, pattern] of [
    ["shared workspaceScope", (c) => { c.isolation.workspaces[1].workspaceScope = c.isolation.workspaces[0].workspaceScope; }, /share one workspaceScope/],
    ["no broken workspace", (c) => { for (const ws of c.isolation.workspaces) { ws.broken = false; ws.state = "completed"; ws.reason = null; } }, /no workspace was exercised as broken/],
    ["a healthy workspace that is not completed", (c) => { c.isolation.workspaces.find((ws) => ws.broken !== true).state = "incomplete"; }, /state=/],
    ["a carrier recorded under ANOTHER workspace root", (c) => { const w = c.isolation.workspaces.find((x) => x.broken !== true); const o = c.isolation.workspaces.find((x) => x !== w); w.carrierRoots = [path.join(o.root, ".quay", "reports", "previews", "leaked.json")]; }, /under ANOTHER root/],
    ["the broken reason inside a healthy record", (c) => { const b = c.isolation.workspaces.find((x) => x.broken === true); const h = c.isolation.workspaces.find((x) => x.broken !== true); h.reason = b.reason; }, /appears inside healthy workspace/],
    ["leakedCarriers:1", (c) => { c.isolation.leakedCarriers = 1; }, /leakedCarriers=1/],
    ["preview.provisional:false", (c) => { c.preview.provisional = false; }, /provisional != true/],
    ["preview.movedLatest:true", (c) => { c.preview.movedLatest = true; }, /movedLatest != false/],
    ["carrier coverage disagrees with the revision", (c) => { c.preview.coverage.covered = c.preview.coverage.covered - 1 < 0 ? c.preview.coverage.covered + 1 : c.preview.coverage.covered - 1; }, /carrier coverage\./],
  ]) {
    const mutated = structuredClone(carrier);
    mutate(mutated);
    writeCarrier(base.carrierFile, mutated);
    const verdict = runCriterion(ac1008Criterion(), base.tree);
    assert.equal(verdict.status, 1, `「${label}」 must FAIL AC-1008 (got ${verdict.status}):\n${verdict.stderr}`);
    assert.match(verdict.stderr, pattern, `「${label}」 must be NAMED, got: ${verdict.stderr}`);
  }

  // ⑩ the carrier's state disagrees with the RUN DOCUMENT it points at (only the run document moves).
  const runDocAbs = path.join(base.tree, carrier.isolation.runDoc);
  const runDocRaw = fs.readFileSync(runDocAbs, "utf8");
  try {
    const runDoc = JSON.parse(runDocRaw);
    const row = runDoc.workspaces.find((r) => r.name === healthy.name);
    row.state = "incomplete";
    writeJsonFile(runDocAbs, runDoc);
    writeCarrier(base.carrierFile, carrier);
    const verdict = runCriterion(ac1008Criterion(), base.tree);
    assert.equal(verdict.status, 1, `a carrier state that disagrees with its run document must exit 1:\n${verdict.stderr}`);
    assert.match(verdict.stderr, /!= runDoc/, `the disagreement must be NAMED, got: ${verdict.stderr}`);
  } finally {
    fs.writeFileSync(runDocAbs, runDocRaw);
  }

  // ⑪⑫ the REVISION FILE itself moves: the partition no longer closes, and the ratio disagrees.
  const { file: revisionFile } = previewRevisionOf(carrier);
  const revisionRaw = fs.readFileSync(revisionFile, "utf8");
  try {
    for (const [label, mutate, pattern] of [
      ["coverage that does not close", (rev) => { rev.coverage.covered = Math.max(0, rev.coverage.covered - 1); }, /does not close/],
      ["a ratio that disagrees with covered/eligible", (rev) => { rev.coverage.ratio = 0.5; }, /ratio disagrees/],
    ]) {
      fs.writeFileSync(revisionFile, revisionRaw);
      const rev = JSON.parse(revisionRaw);
      mutate(rev);
      writeJsonFile(revisionFile, rev);
      writeCarrier(base.carrierFile, carrier);
      const verdict = runCriterion(ac1008Criterion(), base.tree);
      assert.equal(verdict.status, 1, `「${label}」 must exit 1 (got ${verdict.status}):\n${verdict.stderr}`);
      assert.match(verdict.stderr, pattern, `「${label}」 must be NAMED, got: ${verdict.stderr}`);
    }
  } finally {
    fs.writeFileSync(revisionFile, revisionRaw);
  }

  // ⑬⑭⑮ NOTHING WAS READ ⇒ NOT-EVALUATED (3): 「no reading」 is never 「it passed」.
  for (const [label, mutate, pattern] of [
    ["no isolation block", (c) => { delete c.isolation; }, /carrier isolation block absent/],
    ["no preview block", (c) => { delete c.preview; }, /carrier preview block absent/],
  ]) {
    const mutated = structuredClone(carrier);
    mutate(mutated);
    writeCarrier(base.carrierFile, mutated);
    const verdict = runCriterion(ac1008Criterion(), base.tree);
    assert.equal(verdict.status, 3, `「${label}」 must be exit 3, never a pass (got ${verdict.status}):\n${verdict.stderr}`);
    assert.match(verdict.stderr, pattern, `「${label}」 must be NAMED, got: ${verdict.stderr}`);
  }
  fs.rmSync(revisionFile, { force: true });
  writeCarrier(base.carrierFile, carrier);
  const missingRevision = runCriterion(ac1008Criterion(), base.tree);
  assert.equal(missingRevision.status, 3, `an absent revision file must be exit 3, never a pass:\n${missingRevision.stderr}`);
  assert.match(missingRevision.stderr, /preview revision unreadable/, `the unreadable carrier must be NAMED, got: ${missingRevision.stderr}`);
});

// ── N (AC-1020) ────────────────────────────────────────────────────────────────────────────
// THE DEFECT: `kind` used to be `options.workspaces.length >= 2 ? "operator-supplied" : …` — a
// label derived from the ARGUMENT COUNT, so two directories with an empty `tasks/` were written as
// operator-supplied and AC-1020's criterion could not tell them apart from real workspaces. These
// arms settle the replacement: a root is VERIFIED field by field, and every failing clause is NAMED.
function writeEmptyStoreRoot(root, templateRoot) {
  fs.cpSync(path.join(templateRoot, ".quay"), path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  return root;
}

/** A workspace whose enabled provider points its store OUTSIDE the root (a different project). */
function writeForeignStoreRoot(root) {
  const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: ${JSON.stringify(nativeProviderDir)}`,
      '    tasks_dir: "../outside-tasks"',
      `    mcp_entry: ["node", ${JSON.stringify(path.join(nativeProviderDir, "quay-native.ts"))}, "mcp"]`,
      '    env: { QUAY_NATIVE_TASKS_DIR: "../outside-tasks" }',
      "",
    ].join("\n"),
    "utf8",
  );
  return root;
}

test("N (AC-1020) a real project root is VERIFIED: five measured fields a third party can recompute", async () => {
  const tmp = makeTmpDir("coldstart-verify-");
  const wsA = path.join(tmp, "ws-a");
  const wsB = path.join(tmp, "ws-b");
  const builtA = writeFixtureWorkspace({ root: wsA, sourceRoot: REPO_ROOT, sections: 24, label: "va", maxConcurrency: 4 });
  const builtB = writeFixtureWorkspace({ root: wsB, sourceRoot: REPO_ROOT, sections: 24, label: "vb", maxConcurrency: 4 });

  // (a) TWO roots that really are workspaces: both verify, and the evidence is a RECOMPUTABLE reading
  //     (config + tasks-file count + Provider ABI read), not a claim about the input's shape.
  const { loadConfig } = await import(mod("packages/quay/src/config.ts"));
  for (const [label, root, built] of [["A", wsA, builtA], ["B", wsB, builtB]]) {
    const verdict = await verifyRealWorkspaceRoot(root);
    assert.equal(verdict.ok, true, `${label}: a workspace with its own config and store must verify: ${verdict.reason ?? ""}`);
    assert.equal(verdict.kind, "operator-supplied");
    assert.equal(verdict.reason, null);
    assert.deepEqual(
      Object.keys(verdict.evidence).sort(),
      ["configPresent", "providerTasksDir", "realRoot", "taskCount", "tasksDirInsideRoot"],
      `${label}: the evidence is EXACTLY the five declared fields`,
    );
    // A THIRD PARTY re-derives the same five values — the criterion's own recomputation.
    const cfg = loadConfig(root);
    const provider = cfg.config.providers.native;
    const tasksDir = path.resolve(cfg.workspaceRoot, provider.tasks_dir);
    assert.equal(verdict.evidence.configPresent, true, `${label}: configPresent`);
    assert.equal(verdict.evidence.providerTasksDir, tasksDir, `${label}: providerTasksDir must be the resolved store`);
    assert.equal(verdict.evidence.tasksDirInsideRoot, true, `${label}: tasksDirInsideRoot`);
    assert.equal(verdict.evidence.realRoot, fs.realpathSync(root), `${label}: realRoot must be the realpath`);
    assert.equal(verdict.evidence.taskCount, fs.readdirSync(tasksDir).filter((n) => n.endsWith(".md")).length, `${label}: taskCount must be the counted files`);
    assert.equal(verdict.evidence.taskCount, built.tasks, `${label}: the store really holds the fixture's task files`);
  }

  // (e) the Provider ABI clause is itself falsifiable: a store the Provider reads ZERO tasks from
  //     is only shaped like one (the seam returns the empty read the real ABI would).
  const zeroRead = await verifyRealWorkspaceRoot(wsA, { readTasks: async () => [] });
  assert.equal(zeroRead.ok, false, "a Provider read of zero tasks must not verify");
  assert.match(zeroRead.reason, /Provider ABI read returned no tasks/, `zero read: ${zeroRead.reason}`);
  assert.equal(zeroRead.evidence.configPresent, true, "the earlier clauses really held — only the read failed");
});

// (b) THE EXACT HOLE from the task's proposal: a directory with `.quay/config.yml` and an EMPTY
//     `tasks/` — previously labelled `operator-supplied` because two such paths were passed.
test("N2 (AC-1020) an EMPTY tasks/ store does not verify (the argument-count label's exact hole)", async () => {
  const tmp = makeTmpDir("coldstart-verify-empty-");
  const wsA = path.join(tmp, "ws-a");
  writeFixtureWorkspace({ root: wsA, sourceRoot: REPO_ROOT, sections: 24, label: "ve", maxConcurrency: 4 });
  const emptyWs = writeEmptyStoreRoot(path.join(tmp, "empty"), wsA);

  const empty = await verifyRealWorkspaceRoot(emptyWs);
  assert.equal(empty.ok, false, "an empty tasks/ directory must NOT verify");
  assert.equal(empty.kind, "generated-fixture", "a refused root never receives the passing kind");
  assert.match(empty.reason, /holds no task files/, `the refusal must name the empty store: ${empty.reason}`);
  assert.equal(empty.evidence.taskCount, 0, "the zero count is the evidence, not an absent field");

  // The two-sided pair the caller uses: one verifies, one does not ⇒ the GROUP is not all-true.
  assert.equal((await verifyRealWorkspaceRoot(wsA)).ok, true);
});

// (c) a bare directory is not a workspace, and a store pointing OUTSIDE the root is another
//     project's material.
test("N3 (AC-1020) a bare directory or a store outside the root does not verify", async () => {
  const tmp = makeTmpDir("coldstart-verify-foreign-");
  const bare = path.join(tmp, "bare");
  fs.mkdirSync(bare, { recursive: true });
  const bareVerdict = await verifyRealWorkspaceRoot(bare);
  assert.equal(bareVerdict.ok, false);
  assert.match(bareVerdict.reason, /bare directory is not a workspace/, `bare: ${bareVerdict.reason}`);

  const foreign = writeForeignStoreRoot(path.join(tmp, "foreign"));
  const foreignVerdict = await verifyRealWorkspaceRoot(foreign);
  assert.equal(foreignVerdict.ok, false, "a store outside the root must not verify");
  assert.match(foreignVerdict.reason, /OUTSIDE the root/, `foreign: ${foreignVerdict.reason}`);
  assert.equal(foreignVerdict.evidence.tasksDirInsideRoot, false);
});

// (d) a root inside the carrier's OWN scratch is a fixture this producer wrote.
test("N4 (AC-1020) a root under the carrier's own .quay/coldstart scratch does not verify", async () => {
  const tmp = makeTmpDir("coldstart-verify-scratch-");
  const wsA = path.join(tmp, "ws-a");
  writeFixtureWorkspace({ root: wsA, sourceRoot: REPO_ROOT, sections: 24, label: "vs", maxConcurrency: 4 });
  const carrierRoot = path.join(tmp, "carrier-root");
  const scratchWorkDir = path.join(carrierRoot, ".quay", "coldstart");
  const scratchWs = path.join(scratchWorkDir, "production", "ws-a");
  writeFixtureWorkspace({ root: scratchWs, sourceRoot: REPO_ROOT, sections: 24, label: "sc", maxConcurrency: 4 });

  const scratchVerdict = await verifyRealWorkspaceRoot(scratchWs, { workDir: scratchWorkDir });
  assert.equal(scratchVerdict.ok, false, "a root under the carrier's own .quay/coldstart scratch must not verify");
  assert.match(scratchVerdict.reason, /own \.quay\/coldstart scratch/, `scratch: ${scratchVerdict.reason}`);
  // Positive control for the same clause: the SAME shape outside the scratch verifies.
  assert.equal((await verifyRealWorkspaceRoot(wsA, { workDir: scratchWorkDir })).ok, true);
});

// ── O (AC-1020) ────────────────────────────────────────────────────────────────────────────
// The production arm's rows must carry the VERIFICATION (kind + evidence), and a refused group must
// fall back to the fixture twins with every refusal NAMED — never a mixed 1-real-1-fake run.
test("O (AC-1020) the production arm writes verified roots with evidence, and refuses a bad group as a whole", async () => {
  const tmp = makeTmpDir("coldstart-supplied-");
  const wsA = path.join(tmp, "ws-a");
  const wsB = path.join(tmp, "ws-b");
  writeFixtureWorkspace({ root: wsA, sourceRoot: REPO_ROOT, sections: 24, label: "oa", maxConcurrency: 4 });
  writeFixtureWorkspace({ root: wsB, sourceRoot: REPO_ROOT, sections: 24, label: "ob", maxConcurrency: 4 });
  const emptyA = writeEmptyStoreRoot(path.join(tmp, "empty-a"), wsA);
  const emptyB = writeEmptyStoreRoot(path.join(tmp, "empty-b"), wsB);

  const run = (workspaces, name, extra = {}) =>
    runColdstartCarrier({
      root: REPO_ROOT,
      workDir: path.join(tmp, name),
      outFile: path.join(tmp, name, "carrier.json"),
      workspaces,
      concurrencies: [4],
      scaleSectionsPerWorkspace: 8,
      productionSectionsPerWorkspace: 24,
      productionCallFn: () => controlledDrainCallFn(),
      reportCall,
      runScale: false,
      runIsolation: false,
      intervalMinutes: 1440,
      log: () => {},
      ...extra,
    });

  // (a) two VERIFIED roots ⇒ both rows are `operator-supplied` and carry the five evidence fields,
  //     each equal to an independent re-verification of that same root.
  const verified = await run([wsA, wsB], "verified");
  assert.equal(verified.error, null, `the protocol must run: ${verified.error ?? ""}`);
  assert.equal(verified.written, true);
  const rows = verified.carrier.warmup.workspaces;
  assert.equal(rows.length, 2, "the production arm read across exactly the two supplied roots");
  for (const [i, root] of [[0, wsA], [1, wsB]]) {
    const verdict = await verifyRealWorkspaceRoot(root);
    assert.equal(rows[i].kind, "operator-supplied", `row ${i}: a verified root must be labelled from the measurement`);
    assert.equal(rows[i].root, fs.realpathSync(root), `row ${i}: the row names the resolved root`);
    assert.deepEqual(rows[i].evidence, verdict.evidence, `row ${i}: every evidence field is the measured value`);
    assert.equal(rows[i].coverageComplete, true, `row ${i}: the supplied root was really warmed`);
    assert.equal(rows[i].remainingEligible, 0);
  }
  assert.equal(verified.carrier.benchmark.production.sectionsPerWorkspace, null, "a supplied root has no fixture size");
  assert.equal(verified.carrier.warmup.reasons.some((r) => /no real project roots declared/.test(r)), false,
    "with verified roots the fixtures-only reason must be ABSENT");

  // (b) two EMPTY stores — the task's measured hole — ⇒ fixture twins, and BOTH roots named.
  const fallback = await run([emptyA, emptyB], "fallback");
  assert.equal(fallback.written, true);
  const fallbackRows = fallback.carrier.warmup.workspaces;
  assert.equal(fallbackRows.length >= 2, true, "the fixture twin still provides a multi-workspace run");
  for (const row of fallbackRows) {
    assert.equal(row.kind, "generated-fixture", `an unverified group must not read as operator-supplied: ${JSON.stringify(row)}`);
    assert.equal(row.evidence, null, "a fixture row carries no evidence — there is nothing to recompute");
  }
  for (const root of [emptyA, emptyB]) {
    assert.equal(
      fallback.carrier.warmup.reasons.some((r) => r.includes(path.resolve(root)) && /holds no task files/.test(r)),
      true,
      `the refused root ${root} must be NAMED in warmup.reasons: ${fallback.carrier.warmup.reasons.join(" | ")}`,
    );
  }

  // (c) HALF real / HALF fake ⇒ the WHOLE group is refused (no 1-real-1-fake mixed run).
  const mixed = await run([wsA, emptyB], "mixed");
  for (const row of mixed.carrier.warmup.workspaces) {
    assert.equal(row.kind, "generated-fixture", `mixed group: no row may be operator-supplied (got ${row.kind})`);
  }
  const named = mixed.carrier.warmup.reasons.filter((r) => /^supplied workspace root /.test(r));
  assert.equal(named.length, 1, `exactly the ONE bad root is named, got: ${named.join(" | ")}`);
  assert.match(named[0], /holds no task files/);
  assert.equal(named[0].includes(path.resolve(wsA)), false, "a verified root must not be blamed for the refusal");

  // (d) a root under the carrier's own scratch ⇒ refused, even though its store is otherwise real.
  const scratchRun = path.join(tmp, "scratch-run");
  const scratchWs = path.join(scratchRun, ".quay", "coldstart", "production", "ws-a");
  writeFixtureWorkspace({ root: scratchWs, sourceRoot: REPO_ROOT, sections: 24, label: "sc", maxConcurrency: 4 });
  const scratch = await run([scratchWs, wsB], "scratch", { workDir: scratchRun });
  for (const row of scratch.carrier.warmup.workspaces) assert.equal(row.kind, "generated-fixture");
  assert.equal(
    scratch.carrier.warmup.reasons.some((r) => /own \.quay\/coldstart scratch/.test(r)),
    true,
    `the scratch root must be named: ${scratch.carrier.warmup.reasons.join(" | ")}`,
  );
});
