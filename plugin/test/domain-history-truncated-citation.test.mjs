// @test-group engine
// plugin/test/domain-history-truncated-citation.test.mjs — A CITATION OF A SECTION WHOSE PREFIX IS
// ALL THE PROMPT SHOWED (task gap-domain-history-truncated-citation-must-declare-prefix; GOAL-932).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// The GLOBAL prompt prints at most `TASK_SECTION_EXCERPT_CHARS` (600) characters of any section
// (`task-prompts.ts`), while the report's citations attach the WHOLE frozen section. So a reply can
// cite a section and then make a claim only its PREFIX supports — the citation looks complete and the
// assertion reads as if the whole section was read. Three published instances, every validator green:
//
//   · plantuml `open:gap-compound-layout-proportion#0`: 「no AC/DoD line covers the flat degradation」
//     — the refuting clause begins at char 637 of 788;
//   · plantuml `open:gap-placement-strategy-encapsulation#0`: 「render comparison output not
//     reproduced」 — it is in the very section cited, from char 1087 of 1535;
//   · wesep `dev:wesep-web-runtime`: 「the Verification span is cut at 1855 chars … so the record never
//     states the AC4 exit code」 — a COMPLETE 1854-char section that states it.
//
// A prompt rule forbidding this already existed (v10) and measurably did not work. What ships here is
// a FACT THE REPLY MUST DECLARE AND THE VALIDATOR CAN CHECK: a citation of an over-window section
// carries `readPrefix: true` on that evidence entry, a citation without it is REFUSED by name, and the
// report PRINTS the boundary beside the claim. ⛔ The window is NOT raised — moving the wall does not
// fix 「asserting beyond your view」 — and ⛔ a citation at or under the window is untouched.
//
// Three arms, each of which can be FALSE:
//   1 ARM PREFIX-UNDECLARED-REFUSED  a citation of a genuinely over-window section, WITHOUT the
//                                    declaration, is refused `answer-truncated-citation-undeclared`,
//                                    and the refusal names the field path, the section and BOTH
//                                    lengths (the window AND the frozen section's own size).
//   2 ARM PREFIX-DECLARED-ACCEPTED   the SAME citation WITH `readPrefix: true` decodes, and the
//                                    decoded reference CARRIES the boundary the codec measured — the
//                                    negative control arm 1 must not be green without.
//   3 ARM SHORT-SECTION-UNCHANGED    a citation of an at-or-under-window section needs no declaration
//                                    and decodes; the SAME section WITH the declaration is refused
//                                    (`answer-prefix-declaration-unfounded`) — this design REFUSES a
//                                    declaration the material does not support, and says so here,
//                                    because accepting it silently would let the report print a
//                                    boundary the section does not have (硬规则 4).
//   4 ARM REPORT-PRINTS-THE-QUALIFIER the rendered `report query` boundary lines carry the qualifier
//                                    for the prefix-only claim, and carry NOTHING for the same claim
//                                    over a complete section.
//
// ⛔ No test spawns a model, invokes a build, or writes to the repository: the corpus is frozen into
// an isolated mkdtemp workspace, and every reading below is the shipping decoder's own.
//
// Run: bash scripts/test.sh plugin/test/domain-history-truncated-citation.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const Q = await import(mod("packages/quay/src/semantic/domain-history/query.ts"));

const NOW = () => new Date("2027-01-01T00:00:00.000Z");
const WINDOW = TP.TASK_SECTION_EXCERPT_CHARS;

/** The FROZEN long section: longer than the window, with a marker the WINDOW cannot reach. This is the
 *  shape of the defect reduced to a string a machine can check — 「the record never states X」 about a
 *  record whose X sits one window past where the reply stopped. */
const LATE_MARKER = "the AC4 exit code is 0 and browser-parity.json WAS written";
const LONG_PLAN = [
  "The verification transcript, in the order the commands ran.",
  ...Array.from(
    { length: 12 },
    (_, index) => `step ${index + 1}: a recorded line of the verification transcript, long enough that the printed window cannot reach the end of this section.`,
  ),
  LATE_MARKER,
].join("\n");

/** ⛔ Deliberately SHORTER than the window: the control for arm 3 (no declaration is legal here). */
const SHORT_PLAN = "The plan names one mechanism: the frozen body is the only material.";

const ROWS = [
  {
    id: "trunc-alpha",
    title: "the row whose section fits the window",
    status: "done",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1104",
    body: ["## Proposal", "trunc-alpha carries a Plan section that the prompt prints in full.", "", "## Plan", SHORT_PLAN, "", "## Acceptance Criteria", "- [x] the Plan section fits the window.", ""].join("\n"),
  },
  {
    id: "trunc-beta",
    title: "the row whose section overflows the window",
    status: "todo",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1104",
    body: ["## Proposal", "trunc-beta carries a Plan section longer than the window.", "", "## Plan", LONG_PLAN, "", "## Acceptance Criteria", "- [x] the Plan section is longer than the printed window.", ""].join("\n"),
  },
];

function makeWorkspace() {
  const root = makeTmpDir("truncated-citation");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, ""].join("\n"),
    "utf8",
  );
  return root;
}

function freezeBound(root) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root,
    provider: "native",
    tasks: ROWS.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      labels: [...row.labels],
      depends_on: [...row.dependsOn],
      goal_ac: row.goalAc,
      body: row.body,
    })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: NOW,
  });
  assert.equal(frozen.ok, true, `the snapshot freeze refused: ${JSON.stringify(frozen).slice(0, 600)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root, now: NOW });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the plan did not bind: ${JSON.stringify(bound).slice(0, 600)}`);
  return bound.snapshot;
}

/** ONE real run of the shipping path up to the corpus + unit the replies below answer. Memoized: the
 *  freeze is deterministic and every arm must read the SAME material. */
let WITNESS = null;
function witness() {
  if (WITNESS !== null) return WITNESS;
  const root = makeWorkspace();
  const snapshot = freezeBound(root);
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null };
  const corpus = TP.buildTaskCorpus(snapshot, observedAt);
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), 8);
  assert.equal(units.length, 1, `the witness needs ONE unit over both rows, the plan made ${units.length}`);
  const unit = units[0];
  const digest = TP.corpusDigestOf(
    unit.taskIds.map((taskId) => TP.promptTaskOf(corpus.byId.get(taskId))),
    true,
    undefined,
    TP.unitFactMaterial(corpus, unit.taskIds),
  );
  WITNESS = { root, snapshot, corpus, unit, digest };
  return WITNESS;
}

/** The FROZEN section a citation of `taskId`'s `## Plan` resolves to — read out of the corpus, ⛔ never
 *  re-derived here, so an arm cannot assert a length the decoder does not see. */
function planSectionOf(corpus, taskId) {
  const section = corpus.byId.get(taskId).sections.find((candidate) => candidate.heading === "Plan");
  assert.ok(section, `${taskId} carries no frozen \`## Plan\` section`);
  return section;
}

/** A v4 unit answer citing ONE section through `development.evidence`, with the declaration spelled
 *  exactly as `declared` says (a `null` means 「the reference omits the field entirely」). */
function unitAnswer({ corpus, unit, digest, taskId, section, declared }) {
  const ref = { taskId, section: section.heading, excerptHash: section.excerptHash };
  if (declared !== null) ref.readPrefix = declared;
  return {
    schema: TP.TASK_UNIT_ANSWER_SCHEMA,
    shardId: unit.shardId,
    unitId: unit.unitId,
    corpusDigest: digest,
    tasks: unit.taskIds.map((id) => ({
      taskId: id,
      themeKeys: [],
      claimedStatus: null,
      development:
        id === taskId
          ? { expectation: "the frozen plan to be the record", interpretation: "the plan is recorded", currentBoundary: "where the frozen record stops", evidence: [ref] }
          : null,
      openItems: [],
    })),
    relations: [],
  };
}

function decode(w, payload) {
  return TC.decodeUnitAnswer({ shardId: w.unit.shardId, unit: w.unit, corpus: w.corpus, text: JSON.stringify(payload) });
}

/** The evidence reference the accepted answer decoded to (arm 2/3 read it back). */
function decodedRef(decoded) {
  assert.equal(decoded.ok, true, `the answer was refused: ${JSON.stringify(decoded).slice(0, 600)}`);
  const task = decoded.value.tasks.find((candidate) => candidate.development !== null);
  assert.ok(task, "the decoded answer carries no development — the arm would assert nothing");
  assert.equal(task.development.evidence.length, 1, `the development carries ${task.development.evidence.length} evidence reference(s), not 1`);
  return task.development.evidence[0];
}

// ══ 0. THE MATERIAL IS WHAT THE ARMS ASSUME ═════════════════════════════════════════════════════

test("0 ARM FIXTURE-SHAPE: one frozen section over the window and one under it, and the late marker sits past the window", () => {
  const w = witness();
  const long = planSectionOf(w.corpus, "trunc-beta");
  const short = planSectionOf(w.corpus, "trunc-alpha");

  assert.ok(long.excerpt.length > WINDOW, `the long Plan is ${long.excerpt.length} chars — it does not exceed the ${WINDOW}-char window, so arm 1 would prove nothing`);
  assert.ok(short.excerpt.length <= WINDOW, `the short Plan is ${short.excerpt.length} chars — it exceeds the window, so arm 3 would prove nothing`);
  // (a) the truncated section's window hides what the record DOES state
  assert.ok(long.excerpt.includes(LATE_MARKER), "the fixture lost its own defect shape — the frozen section no longer states the late marker");
  assert.ok(long.excerpt.indexOf(LATE_MARKER) > WINDOW, `the late marker sits at char ${long.excerpt.indexOf(LATE_MARKER)}, inside the ${WINDOW}-char window — the arm would not test a truncation`);
  // (b) the SPAN the citation resolves to is the WHOLE section (what makes the citation look complete)
  assert.equal(long.end - long.start, long.excerpt.length, "the frozen span is not the section's own length — the citation would not attach the whole section");
  console.log(`# FIXTURE-SHAPE long=${long.excerpt.length} short=${short.excerpt.length} window=${WINDOW} late=${long.excerpt.indexOf(LATE_MARKER)}`);
});

// ══ 1. AN UNDECLARED PREFIX-ONLY CITATION IS REFUSED ═════════════════════════════════════════════

test("1 ARM PREFIX-UNDECLARED-REFUSED: citing an over-window section without declaring the prefix is refused by name, with the section and both lengths", () => {
  const w = witness();
  const section = planSectionOf(w.corpus, "trunc-beta");
  const refused = decode(w, unitAnswer({ ...w, taskId: "trunc-beta", section, declared: null }));

  assert.equal(refused.ok, false, `an undeclared prefix-only citation was ACCEPTED — the whole mechanism is absent (${JSON.stringify(refused).slice(0, 400)})`);
  assert.equal(refused.code, "answer-truncated-citation-undeclared", `the refusal code is ${JSON.stringify(refused.code)}, not the named truncated-citation code`);
  // the refusal must name WHERE the missing field goes — a path the model can act on
  assert.match(refused.subject, /\.evidence\[0\]\.readPrefix$/, `the refusal's subject ${JSON.stringify(refused.subject)} does not name the field path`);
  // …and BOTH lengths: the window that was shown AND the section it was cut from
  assert.ok(refused.reason.includes(String(WINDOW)), `the refusal does not state the ${WINDOW}-char window: ${refused.reason}`);
  assert.ok(refused.reason.includes(String(section.excerpt.length)), `the refusal does not state the frozen section's own ${section.excerpt.length} chars: ${refused.reason}`);
  assert.ok(refused.reason.includes("Plan"), `the refusal does not name the section it is about: ${refused.reason}`);
  assert.ok(refused.reason.includes("trunc-beta"), `the refusal does not name the task it is about: ${refused.reason}`);
  // the repair a model is given names the FIELD (the repair note carries this reason verbatim)
  assert.ok(refused.reason.includes("readPrefix"), `the refusal does not name the declaration it wants: ${refused.reason}`);

  // ── THE ONE SEAM, STATED AND MEASURED: a REPLAY of bytes an EARLIER contract produced ──────────
  // The vendored paid replies were produced before `readPrefix` existed. Re-judging them against a
  // contract that ASKED for the field would turn every retained answer into a refusal — so the seam is
  // an EXPLICIT caller decision (`citationMode: "historical"`), ⛔ never something a reply can claim
  // for itself. It decodes …, and it is NOT annotated: a replay must produce the answer its earlier
  // codec produced (the answer object is folded into the reduce's `corpusDigest`).
  const replayed = TC.decodeUnitAnswer({ shardId: w.unit.shardId, unit: w.unit, corpus: w.corpus, text: JSON.stringify(unitAnswer({ ...w, taskId: "trunc-beta", section, declared: null })), citationMode: "historical" });
  const replayedRef = decodedRef(replayed);
  assert.equal("readPrefix" in replayedRef, false, "a historical replay was ANNOTATED — it no longer decodes to the answer its earlier codec produced");
  // …and the LIVE mode is still the default: the same bytes, no explicit mode, still refuse.
  assert.equal(decode(w, unitAnswer({ ...w, taskId: "trunc-beta", section, declared: null })).code, "answer-truncated-citation-undeclared",
    "the historical seam leaked into the default path — a reply that omits the declaration would be accepted");
  console.log(`# PREFIX-UNDECLARED-REFUSED ${refused.code} at ${refused.subject}; historical replay → decodes, unannotated`);
});

// ══ 2. THE SAME CITATION, DECLARED, IS ACCEPTED (THE NEGATIVE CONTROL) ══════════════════════════

test("2 ARM PREFIX-DECLARED-ACCEPTED: the SAME citation carrying readPrefix:true decodes, and the reference records the boundary the codec measured", () => {
  const w = witness();
  const section = planSectionOf(w.corpus, "trunc-beta");
  const accepted = decode(w, unitAnswer({ ...w, taskId: "trunc-beta", section, declared: true }));
  const ref = decodedRef(accepted);

  // ── (a) the frozen numbers, ⛔ not the reply's word for it ────────────────────────────────────
  assert.deepEqual(
    ref.readPrefix,
    { shownChars: WINDOW, sectionChars: section.excerpt.length },
    `the decoded reference records ${JSON.stringify(ref.readPrefix)}, not the boundary the codec measured (${WINDOW} of ${section.excerpt.length})`,
  );
  // ── (b) the citation still resolves to the WHOLE frozen span (the declaration narrows the CLAIM,
  //        ⛔ not the evidence): its hashes are the frozen ones.
  assert.equal(ref.spans.length, 1, `the reference carries ${ref.spans.length} span(s), not 1`);
  assert.equal(ref.spans[0].excerptHash, section.excerptHash, "the declared reference no longer carries the frozen excerpt hash");
  assert.equal(ref.spans[0].excerpt, section.excerpt, "the declared reference no longer carries the frozen excerpt");
  assert.equal(ref.spans[0].end - ref.spans[0].start, section.excerpt.length, "the declared reference's span is not the frozen section");

  // ── (c) the COMPACT protocol carries the same declaration through its own spelling ────────────
  // (this is the protocol the shipped runs use; ⛔ the arm would be about a path nobody takes)
  const catalog = CA.unitCatalogOf(w.corpus, w.unit, "input-hash-witness");
  const betaToken = catalog.tasks.find((entry) => entry.taskId === "trunc-beta").ref;
  const planToken = catalog.sections.find((entry) => entry.taskId === "trunc-beta" && entry.heading === "Plan").ref;
  const compactPayload = {
    schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: w.unit.shardId,
    unitId: w.unit.unitId,
    corpusDigest: w.digest,
    catalogDigest: catalog.digest,
    tasks: w.unit.taskIds.map((taskId) => ({
      taskRef: catalog.tasks.find((entry) => entry.taskId === taskId).ref,
      themeKeys: [],
      claimedStatus: null,
      development:
        taskId === "trunc-beta"
          ? { expectation: "the frozen plan to be the record", interpretation: "the plan is recorded", currentBoundary: "where the frozen record stops", evidence: [{ ref: planToken, readPrefix: true }] }
          : null,
      openItems: [],
    })),
    relations: [],
  };
  const compactDecoded = CA.decodeCompactUnitAnswer({ shardId: w.unit.shardId, unit: w.unit, corpus: w.corpus, catalog, text: JSON.stringify(compactPayload) });
  const compactRef = decodedRef(compactDecoded);
  assert.deepEqual(compactRef.readPrefix, ref.readPrefix, "the compact path decoded a DIFFERENT boundary than the v4 path for the same frozen section");
  assert.equal(compactRef.evidenceId, ref.evidenceId, "the two protocols built different evidence ids for one frozen section");
  // and the UNDECLARED compact spelling is refused by the same judge (not a second opinion)
  const undeclaredCompact = structuredClone(compactPayload);
  undeclaredCompact.tasks.find((task) => task.taskRef === betaToken).development.evidence = [planToken];
  const compactRefused = CA.decodeCompactUnitAnswer({ shardId: w.unit.shardId, unit: w.unit, corpus: w.corpus, catalog, text: JSON.stringify(undeclaredCompact) });
  assert.equal(compactRefused.ok, false, "a bare section token for an over-window section was accepted by the compact path");
  assert.equal(compactRefused.code, "answer-truncated-citation-undeclared", `the compact path refused with ${JSON.stringify(compactRefused.code)} instead of the named code`);
  console.log(`# PREFIX-DECLARED-ACCEPTED ${ref.evidenceId} ${JSON.stringify(ref.readPrefix)}; compact ${compactRef.evidenceId}`);
});

// ══ 3. A SECTION AT OR UNDER THE WINDOW IS UNCHANGED ════════════════════════════════════════════

test("3 ARM SHORT-SECTION-UNCHANGED: a section within the window needs no declaration, and a declaration on it is REFUSED (not silently accepted)", () => {
  const w = witness();
  const section = planSectionOf(w.corpus, "trunc-alpha");
  assert.ok(section.excerpt.length <= WINDOW, "the control section is over the window — this arm would not test the unchanged case");

  // ── (a) no declaration required, and none recorded ───────────────────────────────────────────
  const plain = decodedRef(decode(w, unitAnswer({ ...w, taskId: "trunc-alpha", section, declared: null })));
  assert.equal("readPrefix" in plain, false, `a within-window citation recorded a boundary (${JSON.stringify(plain.readPrefix)}) — a complete read must carry no qualifier`);
  assert.equal(plain.spans[0].excerptHash, section.excerptHash, "the within-window citation no longer carries the frozen excerpt hash");

  // ── (b) THE DESIGN DECISION, STATED: a declaration here is a FALSE statement about the material,
  //        so it is refused rather than ignored. Accepting it would let the report print a boundary
  //        the section does not have — and would make the field unfalsifiable (硬规则 4).
  const unfounded = decode(w, unitAnswer({ ...w, taskId: "trunc-alpha", section, declared: true }));
  assert.equal(unfounded.ok, false, `a readPrefix declaration on a ${section.excerpt.length}-char section (window ${WINDOW}) was ACCEPTED — the field would be unfalsifiable`);
  assert.equal(unfounded.code, "answer-prefix-declaration-unfounded", `the refusal code is ${JSON.stringify(unfounded.code)}, not the named unfounded-declaration code`);
  assert.match(unfounded.subject, /\.evidence\[0\]\.readPrefix$/, `the refusal's subject ${JSON.stringify(unfounded.subject)} does not name the false field`);
  assert.ok(unfounded.reason.includes(String(section.excerpt.length)) && unfounded.reason.includes(String(WINDOW)), `the refusal does not state both lengths: ${unfounded.reason}`);

  // ── (c) a NON-BOOLEAN declaration is a shape error, ⛔ not an accepted truthy value ────────────
  const truthy = decode(w, unitAnswer({ ...w, taskId: "trunc-alpha", section, declared: "yes" }));
  assert.equal(truthy.ok, false, "a string `readPrefix` was accepted — the declaration is not a truthy test");
  assert.equal(truthy.code, "answer-shape-invalid", `the refusal code is ${JSON.stringify(truthy.code)}, not the shape code`);
  console.log(`# SHORT-SECTION-UNCHANGED ${section.excerpt.length}/${WINDOW}: undeclared ok, declared ${unfounded.code}`);
});

// ══ 4. THE REPORT PRINTS THE QUALIFIER BESIDE THE CLAIM ═════════════════════════════════════════

test("4 ARM REPORT-PRINTS-THE-QUALIFIER: the rendered claim carries the boundary for a prefix-only citation and nothing for a complete one", () => {
  const w = witness();
  const long = planSectionOf(w.corpus, "trunc-beta");
  const short = planSectionOf(w.corpus, "trunc-alpha");
  const prefixRef = decodedRef(decode(w, unitAnswer({ ...w, taskId: "trunc-beta", section: long, declared: true })));
  const completeRef = decodedRef(decode(w, unitAnswer({ ...w, taskId: "trunc-alpha", section: short, declared: null })));

  // the items are the ones `report query` pages over: a claim key plus the claim object carrying its
  // citations — the SAME shape `query.claimCitationBoundaries` reads.
  const prefixItems = [{ key: "open:trunc-beta#0", value: { question: "does the record state the AC4 exit code?", evidence: [prefixRef] } }];
  const completeItems = [{ key: "open:trunc-alpha#0", value: { question: "does the record state the AC4 exit code?", evidence: [completeRef] } }];

  const qualifier = Q.prefixQualifierOf(prefixRef);
  assert.equal(qualifier, `（仅前 ${WINDOW} / ${long.excerpt.length} 字符）`, `the qualifier is ${JSON.stringify(qualifier)}, not the boundary the reference carries`);

  const prefixText = Q.renderClaimBoundaryLines(prefixItems);
  assert.ok(prefixText.includes(qualifier), `the report text does not carry the qualifier: ${JSON.stringify(prefixText)}`);
  assert.ok(prefixText.includes("open:trunc-beta#0"), `the report text does not name the claim that carries the citation: ${JSON.stringify(prefixText)}`);
  assert.ok(prefixText.includes(prefixRef.evidenceId), `the report text does not name the citation: ${JSON.stringify(prefixText)}`);

  // ── the NEGATIVE half: the same claim over a COMPLETE section prints NO boundary ─────────────
  assert.equal(Q.prefixQualifierOf(completeRef), null, "a complete read produced a qualifier — the boundary would be printed where there is none");
  assert.equal(Q.renderClaimBoundaryLines(completeItems), "", `the report text printed a boundary for a complete read: ${JSON.stringify(Q.renderClaimBoundaryLines(completeItems))}`);

  console.log(`# REPORT-PRINTS-THE-QUALIFIER ${JSON.stringify(prefixText.trim())} | complete → ${JSON.stringify(Q.renderClaimBoundaryLines(completeItems))}`);
});
