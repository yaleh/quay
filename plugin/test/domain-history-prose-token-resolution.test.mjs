// @test-group engine
// plugin/test/domain-history-prose-token-resolution.test.mjs — a token written INSIDE PROSE is a
// reference too, and it is resolved (task gap-domain-history-prose-token-resolution; GOAL-932).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// The independent review of the PUBLISHED report `rep-20270101T061738Z-852dd9` (quay-cohort, prompt
// v11) sampled 32 items: 27 supported, 5 adverse. One of the five was NEW IN KIND and mechanically
// catchable: the relation `rel:15623fedbdf32181` carried the note
//
//   「task tbbd11d-02 consumes … that tbbd11d-01 establishes.」
//
// and `tbbd11d` occurs ZERO times in the frozen `snapshot.json` and `plan.json` — only in that one
// sentence. Every validator passed it, and the reason is structural, not a missed branch: tokens are
// resolved in the STRUCTURED slots (`evidence[]`, `from`/`to`, `taskRef`, `members[].taskRef`) and
// prose is the part of an answer no validator reads. So a reply could invent a token-shaped referent,
// say anything it liked about it, and publish it as a reading.
//
// The four arms below are each falsifiable:
//
//  1 PROSE-REF-RESOLVED            a reply whose prose refers back to a token THIS prompt's catalog
//                                  binds DECODES — the check must not refuse legitimate prose
//                                  references, and must not fire on text that is not token-shaped (a
//                                  near token, a date, a raw hash).
//  2 FABRICATED-PROSE-TOKEN-REFUSED the SAME reply, one sentence changed, is REFUSED with the new
//                                  code, naming the FIELD PATH, the TOKEN and the SHARD.
//  3 STRUCTURED-SLOTS-UNCHANGED    a bad token in `evidence[]` still produces ITS OWN code
//                                  (`answer-unknown-ref`) and ⛔ not the new one — the new check
//                                  neither replaces nor merges with the structured resolution.
//  4 REPAIR-NOTE                   the new code is REPAIRABLE and takes the `reference` note kind, so
//                                  a bounded corrective retry can be built for it.
//  5 SYNTHESIS-PROSE-REFUSED       the GLOBAL pass's own prose slots (`themes[].title`,
//                                  `themes[].summary`, `relations[].note`) are scanned by the SAME
//                                  rule — the second call site is not left dark.
//
// ⛔ No test spawns a model, invokes a build, or writes to the repository: the corpus is frozen into
// an isolated mkdtemp workspace and every reply is derived from the prompt it was given.
//
// Run: bash scripts/test.sh plugin/test/domain-history-prose-token-resolution.test.mjs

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
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const RR = await import(mod("packages/quay/src/semantic/domain-history/refusal-repair.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));

const NOW = () => new Date("2027-01-01T00:00:00.000Z");
const BATCH = 8;
const NEW_CODE = "answer-prose-ref-unresolved";

// ── the frozen corpus ───────────────────────────────────────────────────────────────────────────
//
// A REAL freeze through the shipping snapshot over two rows, so the catalog binds real tokens: the
// alpha row carries two citable sections, the beta row one. Nothing here is hand-built.

const ROWS = [
  {
    id: "prose-alpha",
    title: "the row whose token the prose refers back to",
    status: "done",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1104",
    body: [
      "## Proposal",
      "prose-alpha carries two frozen sections, so the catalog binds more than one token for it.",
      "",
      "## Plan",
      "The plan names no second mechanism; the frozen body is the only material.",
      "",
      "## Acceptance Criteria",
      "- [x] the row is frozen with two citable sections.",
      "",
    ].join("\n"),
  },
  {
    id: "prose-beta",
    title: "the peer the relation points at",
    status: "todo",
    labels: ["gap", "witness"],
    dependsOn: ["prose-alpha"],
    goalAc: "AC-1104",
    body: [
      "## Proposal",
      "prose-beta is the peer that makes the relation a real link between two frozen rows.",
      "",
      "## Plan",
      "The peer's own plan is frozen beside the first row's.",
      "",
    ].join("\n"),
  },
];

function makeWorkspace() {
  const root = makeTmpDir("prose-token");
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

/** The prompt's own header — everything above the INSTRUCTIONS block, parsed as the JSON the model
 *  is given. ⛔ Never a re-derivation: the arms read the bytes the prompt ACTUALLY prints. */
function headerOf(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  assert.notEqual(cut, -1, "the shipped prompt does not carry its INSTRUCTIONS block");
  return JSON.parse(prompt.slice(0, cut));
}

/** ONE real run of the shipping path up to the UNIT decode: freeze → plan a unit → build the unit
 *  prompt → hold its catalog. Memoized: the freeze is deterministic and every arm must read the
 *  SAME prompt bytes. */
let WITNESS = null;
function witness() {
  if (WITNESS !== null) return WITNESS;
  const root = makeWorkspace();
  const snapshot = freezeBound(root);
  const corpus = TP.buildTaskCorpus(snapshot, { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null });

  const built = TA.createTaskDomainAnalyzer({ snapshot, answerProtocol: "compact" });
  assert.equal(built.ok, true, `the compact analyzer refused to construct: ${JSON.stringify(built).slice(0, 600)}`);
  const frozenInput = built.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozenInput.ok, true, `the frozen input did not build: ${JSON.stringify(frozenInput).slice(0, 600)}`);
  const inputHash = frozenInput.value.inputHash;

  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
  assert.equal(units.length, 1, `the witness needs ONE unit over both rows, the plan made ${units.length}`);
  const unit = units[0];

  const catalog = CA.unitCatalogOf(corpus, unit, inputHash);
  const prompt = CA.compactUnitPrompt({ unit, corpus, inputHash });
  const header = headerOf(prompt);
  assert.equal(header.catalogDigest, catalog.digest, "the prompt printed another catalog than the decode will resolve against");

  const taskTokenOf = (taskId) => {
    const found = catalog.tasks.find((entry) => entry.taskId === taskId);
    assert.ok(found, `the catalog binds no task ${JSON.stringify(taskId)}`);
    return found.ref;
  };
  const sectionTokenOf = (taskId, index) => {
    const found = catalog.sections.filter((entry) => entry.taskId === taskId);
    assert.ok(found.length > index, `the catalog binds ${found.length} section(s) of ${JSON.stringify(taskId)}, not ${index + 1}`);
    return found[index].ref;
  };

  /** The reply the arms perturb. It is a COMPLETE, ACCEPTING answer (arm 1 asserts it decodes), so
   *  every arm below differs from a green reply in exactly the one field it names. */
  const reply = () => ({
    schema: header.answerSchema,
    shardId: header.shardId,
    unitId: header.unitId,
    corpusDigest: header.corpusDigest,
    catalogDigest: header.catalogDigest,
    tasks: [
      {
        taskRef: taskTokenOf("prose-alpha"),
        themeKeys: [],
        claimedStatus: "done",
        development: {
          expectation: "the frozen record expects this task to land its slice",
          interpretation: "the frozen record shows the slice is present",
          currentBoundary: "the record stops at the slice boundary",
          evidence: [sectionTokenOf("prose-alpha", 1)],
        },
        openItems: [],
      },
      {
        taskRef: taskTokenOf("prose-beta"),
        themeKeys: [],
        claimedStatus: "todo",
        development: {
          expectation: "the frozen record expects the peer to follow",
          interpretation: "the frozen record shows the peer is still open",
          currentBoundary: "the record stops at the peer's plan",
          evidence: [sectionTokenOf("prose-beta", 0)],
        },
        openItems: [],
      },
    ],
    relations: [{
      kind: "precedes",
      direction: "forward",
      from: taskTokenOf("prose-alpha"),
      to: taskTokenOf("prose-beta"),
      labels: ["witness"],
      note: "the alpha slice must land before the beta slice can read it",
      evidence: [sectionTokenOf("prose-alpha", 1), sectionTokenOf("prose-beta", 0)],
    }],
  });

  const decode = (payload) => CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog, text: JSON.stringify(payload) });

  WITNESS = { root, snapshot, corpus, unit, catalog, prompt, header, taskTokenOf, sectionTokenOf, reply, decode };
  return WITNESS;
}

// ══ 1. A PROSE REFERENCE THAT RESOLVES IS LEGAL — AND NON-TOKEN TEXT IS NOT TOUCHED ═══════════

test("1 ARM PROSE-REF-RESOLVED: prose that cites a catalog-bound token decodes", () => {
  const w = witness();
  const payload = w.reply();
  const alpha = w.taskTokenOf("prose-alpha");
  const beta = w.taskTokenOf("prose-beta");
  // The note REFERS BACK to two tokens this prompt printed — the legitimate prose reference the new
  // check must not refuse — and carries three strings that are NOT tokens of this contract's shape
  // (`s…` with five hex chars, a date, a raw hash). ⛔ A scan that refused any of the latter three
  // would be reading text instead of resolving references (硬规则 2).
  payload.relations[0].note = `the slice ${alpha} lands before ${beta} reads it (see s7f3a1-03, frozen 2027-01-01, digest 4f8ac1b0d2e394657a8190bcdef2347890abcdef0123456789abcdef01234567)`;
  const decoded = w.decode(payload);
  assert.equal(decoded.ok, true, `prose referring back to BOUND tokens was refused: ${JSON.stringify(decoded).slice(0, 800)}`);
  assert.equal(decoded.value.relations[0].note, payload.relations[0].note, "the note was rewritten — prose is carried, not interpreted");
  assert.equal(decoded.value.relations[0].fromRef, "prose-alpha");
  assert.equal(decoded.value.relations[0].toRef, "prose-beta");
});

// ══ 2. THE FABRICATED PROSE TOKEN IS REFUSED, BY FIELD, TOKEN AND SHARD ═════════════════════

test("2 ARM FABRICATED-PROSE-TOKEN-REFUSED: a prose token the catalog does not bind is refused by name", () => {
  const w = witness();
  const payload = w.reply();
  // THE MEASURED DEFECT, verbatim in shape: a relation note naming two task tokens the frozen
  // snapshot never carried (`tbbd11d` occurs zero times in `rep-20270101T061738Z-852dd9`).
  payload.relations[0].note = "task tbbd11d-02 consumes the frozen material that tbbd11d-01 establishes";
  const refused = w.decode(payload);
  assert.equal(refused.ok, false, "a fabricated prose token was accepted");
  assert.equal(refused.code, NEW_CODE, `read as ${refused.code}, expected ${NEW_CODE}`);
  // ── the three things the refusal must NAME ──────────────────────────────────────────────────
  assert.equal(refused.subject, "unit.relations[0].note", `the refusal names ${JSON.stringify(refused.subject)} — ⛔ not the field path`);
  assert.match(refused.reason, /tbbd11d-02/, "the refusal does not name the token it refused");
  assert.ok(refused.reason.includes(w.unit.shardId), `the refusal does not name the shard ${JSON.stringify(w.unit.shardId)}`);
  assert.ok(refused.reason.includes(w.catalog.tag), "the refusal does not name the catalog tag the reply may cite");
  // ── and it is NOT a blanket 「prose is forbidden」: only the UNBOUND token is the defect ─────
  const mixed = w.reply();
  mixed.relations[0].note = `the slice ${w.taskTokenOf("prose-alpha")} precedes tbbd11d-01`;
  const mixedRefused = w.decode(mixed);
  assert.equal(mixedRefused.code, NEW_CODE, "a note mixing a bound token with an unbound one must still be refused");
  assert.match(mixedRefused.reason, /tbbd11d-01/, "the refusal named the BOUND token instead of the unbound one");

  // ── the WHOLE token is judged, ⛔ not its first two ordinal digits ───────────────────────────
  // Ordinals are zero-padded to two digits but not CAPPED at two: a ≥100th catalog entry is
  // `…-997`. A scan written with `\d{2}` would judge the `…-99` prefix — a token nobody wrote — so
  // the refusal must name the digits the reply actually carries.
  const longOrdinal = w.reply();
  longOrdinal.relations[0].note = `cited as f${w.catalog.tag}-997 in the note`;
  const longRefused = w.decode(longOrdinal);
  assert.equal(longRefused.code, NEW_CODE, "a long-ordinal prose token was accepted");
  assert.match(longRefused.reason, new RegExp(`f${w.catalog.tag}-997`), "the refusal truncated the ordinal instead of judging the token the reply wrote");

  // ── the SAME answer with an empty prose slot still decodes (the arm is not vacuous) ─────────
  const clean = w.reply();
  assert.equal(w.decode(clean).ok, true, "the unperturbed reply does not decode — arm 2 would pass for the wrong reason");

  // ── ORDER: the prose reading is resolved BEFORE the structural walk ────────────────────────
  // A reply carrying BOTH defects names the prose one. This is the decision the translator's call
  // site documents: the scan is a function of (prose, catalog) alone, so the verdict must not depend
  // on which structured slot the walk happens to reach first.
  const both = w.reply();
  both.tasks[0].development.evidence = [`s${w.catalog.tag}-97`];
  both.relations[0].note = "task tbbd11d-02 consumes the frozen material that tbbd11d-01 establishes";
  assert.equal(w.decode(both).code, NEW_CODE, "with BOTH defects the prose reading must come first");
});

// ══ 3. THE STRUCTURED SLOTS KEEP THEIR OWN READING ═══════════════════════════════════════════

test("3 ARM STRUCTURED-SLOTS-UNCHANGED: a bad token in evidence[] still produces ITS OWN code", () => {
  const w = witness();
  const payload = w.reply();
  // A token SHAPED like this catalog's (right tag) but binding nothing: the structured-slot reading,
  // with the prose left clean so ⛔ the new check cannot be what answers.
  payload.tasks[0].development.evidence = [`s${w.catalog.tag}-97`];
  const refused = w.decode(payload);
  assert.equal(refused.ok, false, "an unbound evidence token was accepted");
  assert.equal(refused.code, "answer-unknown-ref", `a structured citation defect read as ${refused.code}, expected its own code answer-unknown-ref`);
  assert.notEqual(refused.code, NEW_CODE, "the prose check answered a STRUCTURED-slot defect");
  assert.equal(refused.subject, "unit.tasks[0].development.evidence[0]", `the structured refusal names ${JSON.stringify(refused.subject)}`);

  // ── and it is still the STRUCTURED reading when the prose is ALSO dirty: the new check answers
  //    the prose defect only when the reply's own prose is what carries it, and the sequencing that
  //    decides which of two defects is named is arm 2's, not this one's ──────────────────────────
  const mixed = w.reply();
  mixed.tasks[0].development.evidence = [`s${w.catalog.tag}-97`];
  mixed.relations[0].note = `the slice ${w.taskTokenOf("prose-alpha")} precedes the peer`;
  const mixedRefused = w.decode(mixed);
  assert.equal(mixedRefused.code, "answer-unknown-ref", `a BOUND prose token must not turn a structured defect into ${mixedRefused.code}`);
  assert.equal(mixedRefused.subject, "unit.tasks[0].development.evidence[0]");
});

// ══ 4. THE REFUSAL IS REPAIRABLE, WITH THE REFERENCE NOTE ════════════════════════════════════

test("4 ARM REPAIR-NOTE: the new code is repairable and takes the reference note", () => {
  const w = witness();
  assert.equal(RR.refusalFamily(NEW_CODE), "repairable", `${NEW_CODE} is not in the repairable family`);
  assert.equal(RR.isRepairableRefusal(NEW_CODE), true);
  assert.equal(RR.repairNoteKind(NEW_CODE), "reference", `${NEW_CODE} does not take the reference note`);
  // The note is BUILDABLE for it, and it states the one correction the defect needs — the tokens
  // this shard's prompt printed — ⛔ never what the corpus says (the repair may not supply a reading).
  const note = RR.repairNoteFor(
    { code: NEW_CODE, subject: "unit.relations[0].note", reason: "tbbd11d-02 binds nothing in this catalog" },
    w.catalog,
  );
  assert.ok(note.startsWith(RR.REPAIR_NOTE_MARKER), "the note does not open with the repair marker");
  assert.match(note, new RegExp(`REFUSAL: ${NEW_CODE}`), "the note does not name the refusal it repairs");
  assert.ok(note.includes(w.taskTokenOf("prose-alpha").split("-")[0]), "the note does not print the token range the prompt printed");
  // ⛔ And it may not silently become a blind re-ask: that axis is a separate allow-list.
  assert.equal(RR.isBlindRetryableRefusal(NEW_CODE), false, "a reference defect must not be blind-re-asked");
});

// ══ 5. THE GLOBAL PASS'S PROSE SLOTS ARE SCANNED BY THE SAME RULE ════════════════════════════

test("5 ARM SYNTHESIS-PROSE-REFUSED: themes[].title, themes[].summary and relations[].note are scanned too", () => {
  const w = witness();
  const synthesized = CA.synthesisCatalogOf(w.corpus, "prose-token-run");
  const payloadOf = (overrides) => ({
    schema: CA.COMPACT_SYNTHESIS_ANSWER_SCHEMA,
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpusDigest: "prose-token-corpus-digest",
    catalogDigest: synthesized.digest,
    themes: [{
      key: "prose-theme",
      title: "the theme the frozen rows carry",
      summary: "the frozen rows agree about the slice",
      labels: ["witness"],
      members: [],
      basis: { kind: "none", value: null },
      evidence: [],
      ...overrides,
    }],
    relations: [{
      kind: "precedes",
      direction: "forward",
      from: "prose-theme",
      to: "prose-theme",
      labels: [],
      note: "the theme summarises its own members",
      evidence: [],
    }],
  });
  const translate = (payload) => CA.translateCompactSynthesisPayload(payload, {
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpus: w.corpus,
    catalog: synthesized,
  });

  // The GLOBAL pass reaches the shipping reduce through this translator, so a fabricated theme
  // title/summary/note must be refused HERE — one code, one repair, both passes.
  for (const [field, overrides, path] of [
    ["title", { title: "the theme tbbd11d-02 names" }, "synthesis.themes[0].title"],
    ["summary", { summary: "carried by tbbd11d-01" }, "synthesis.themes[0].summary"],
  ]) {
    const refused = translate(payloadOf(overrides));
    assert.equal(refused.ok, false, `a fabricated token in themes[0].${field} was accepted by the GLOBAL translator`);
    assert.equal(refused.code, NEW_CODE, `themes[0].${field} read as ${refused.code}`);
    assert.equal(refused.subject, path, `the refusal names ${JSON.stringify(refused.subject)}, not ${JSON.stringify(path)}`);
  }
  const relationNote = payloadOf({});
  relationNote.relations[0].note = "tbbd11d-02 precedes tbbd11d-01";
  const refusedNote = translate(relationNote);
  assert.equal(refusedNote.code, NEW_CODE, "a fabricated token in a synthesis relation note was accepted");
  assert.equal(refusedNote.subject, "synthesis.relations[0].note");

  // ⛔ Control: the SAME payload with clean prose passes THIS layer (whatever the shipping reduce
  // then makes of its contents is that judge's reading, not this check's).
  const clean = translate(payloadOf({}));
  assert.equal(clean.ok, true, `clean prose was refused by the GLOBAL translator: ${JSON.stringify(clean).slice(0, 600)}`);
});
