// @test-group engine
// plugin/test/domain-history-synthesis-units-print-tokens.test.mjs — the GLOBAL prompt's `units[]`
// block prints CITATIONS AS TOKENS (task
// gap-domain-history-synthesis-units-printed-in-v4-citation-form; GOAL-932 / AC-1104).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// The GLOBAL (synthesis) prompt prints each unit's DECODED answer so the reduce can carry the unit's
// relations unchanged. It used to print that answer VERBATIM — and a decoded answer's evidence is a
// v4 object (`{"locator":{…},"spans":[{"excerptHash":…}]}`) while the SAME prompt's rules demand
// `s…`/`f…` tokens. So 「carry it unchanged, including the evidence」 was UNSATISFIABLE as printed:
// Q8's round 10 (`rep-20261231T135329Z-4e0ce0`) had attempt 2 refused `answer-unknown-ref` on a
// `taskId#hash` the model COPYED out of this block. The ids were real; the prompt taught a spelling
// the codec forbids.
//
// Three arms, each of which can be FALSE:
//
//  1 ARM UNITS-PRINT-TOKENS      the prompt `compactSynthesisPrompt` ACTUALLY produces carries NO
//                                `locator`/`spans` object anywhere in `units[]`, every `evidence`
//                                value is a `<t|s|f><tag>-<nn>` token, and every one of them
//                                RESOLVES (and a SECTION re-derives its frozen span) against that
//                                prompt's OWN catalog — the digest the prompt itself printed.
//  2 ARM CARRY-UNCHANGED-IS-LEGAL  THE DECISIVE ARM. A relation copied out of the printed `units[]`
//                                block — the evidence array byte for byte, no lookup, no re-wording —
//                                is ACCEPTED by the REAL shipping decoder composition
//                                (`translateCompactSynthesisPayload` → `checkSynthesisPayload`, which
//                                runs `checkSynthesisReduce`: the drift/omission judge). ⛔ Not a
//                                string inspection: the verdict is the shipping judge's.
//  3 ARM V4-FORM-REFUSED         THE NEGATIVE CONTROL. The SAME reply with one evidence value
//                                written in the v4 form (`<taskId>#<excerptHash>`, both REAL values
//                                from this corpus) is REFUSED with `answer-unknown-ref` — so arm 2 is
//                                not vacuous and the repair did not relax the citation judge.
//  4 ARM NO-TOKEN-IS-NAMED        a unit answer citing an object this prompt's catalog binds NO token
//                                for (a fact family the corpus froze nothing of) does NOT fall back to
//                                the v4 form: the build refuses by NAME
//                                (`answer-unit-evidence-unprintable`), and the shipping string entry
//                                throws instead of printing a prompt.
//
// ⛔ No test spawns a model, invokes a build, or writes to the repository: the corpus is frozen into
// an isolated mkdtemp workspace and every reply is derived from the prompt it was given.
//
// Run: bash scripts/test.sh plugin/test/domain-history-synthesis-units-print-tokens.test.mjs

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
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const RC = await import(mod("packages/quay/src/semantic/domain-history/reference-catalog.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));

const NOW = () => new Date("2026-12-31T00:00:00.000Z");
/** ONE unit holding BOTH rows, stated explicitly: a relation whose endpoints sit in different units
 *  is the GLOBAL pass's business, so the unit relation this file carries has to live inside one. */
const BATCH = 8;

// ── the frozen corpus ───────────────────────────────────────────────────────────────────────────
//
// A REAL freeze through the shipping snapshot, over rows that give the catalog something to bind:
// three citable sections on the first row (so the tokens are not all ordinal 01) and a repeated
// heading on the second — the ordinary shape of this workspace's own task bodies.

const ROWS = [
  {
    id: "tokens-alpha",
    title: "the row the unit answer cites most",
    status: "done",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1104",
    body: [
      "## Proposal",
      "tokens-alpha carries three frozen sections, so the catalog binds more than one token per task.",
      "",
      "## Plan",
      "The plan names no second mechanism; the frozen body is the only material.",
      "",
      "## Acceptance Criteria",
      "- [x] the row is frozen with three citable sections.",
      "",
    ].join("\n"),
  },
  {
    id: "tokens-beta",
    title: "the peer the relation points at",
    status: "todo",
    labels: ["gap", "witness"],
    dependsOn: ["tokens-alpha"],
    goalAc: "AC-1104",
    body: [
      "## Proposal",
      "tokens-beta is the peer that makes the relation a real link between two frozen rows.",
      "",
      "## Needs-Human",
      "the first stop: an owner must choose which authority wins.",
      "",
      "## Plan",
      "The peer's own plan is frozen beside the first row's.",
      "",
    ].join("\n"),
  },
];

function makeWorkspace() {
  const root = makeTmpDir("units-tokens");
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

/** Every key that occurs anywhere under `value` (the 「no `locator` object survived」 reading). */
function keysOf(value, out = new Set()) {
  if (Array.isArray(value)) {
    for (const entry of value) keysOf(entry, out);
    return out;
  }
  if (value === null || typeof value !== "object") return out;
  for (const [key, entry] of Object.entries(value)) {
    out.add(key);
    keysOf(entry, out);
  }
  return out;
}

/** Every value of every `evidence` array under `value`, in document order. */
function evidenceValuesOf(value, out = []) {
  if (Array.isArray(value)) {
    for (const entry of value) evidenceValuesOf(entry, out);
    return out;
  }
  if (value === null || typeof value !== "object") return out;
  for (const [key, entry] of Object.entries(value)) {
    if (key === "evidence" && Array.isArray(entry)) out.push(...entry);
    else evidenceValuesOf(entry, out);
  }
  return out;
}

const TOKEN_SHAPE = /^[tsf][0-9a-f]{6}-\d{2}$/;

/** The catalog token the printed prompt binds for one frozen task id, read OUT OF THE PROMPT's own
 *  `catalog.refs` block. ⛔ Asserts rather than invents: the units block names a relation's endpoints
 *  by FROZEN ID, and the protocol's own spelling for an endpoint is the `t…` token the same prompt
 *  printed for that row. */
function taskTokenOf(header, taskId) {
  const refs = header.catalog?.refs ?? [];
  const hit = refs.find((entry) => entry.kind === "task" && entry.taskId === taskId);
  assert.ok(hit, `the printed catalog carries no task token for ${JSON.stringify(taskId)}`);
  assert.match(hit.ref, TOKEN_SHAPE, `the printed task token ${JSON.stringify(hit.ref)} is not a token`);
  return hit.ref;
}

/** ONE real run of the shipping path up to the GLOBAL prompt: freeze → plan a unit → build the unit
 *  prompt → decode a reply that cites TOKENS → build the synthesis prompt from the decoded answer.
 *  Memoized: the freeze is deterministic, and every arm must read the SAME prompt bytes. */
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

  // ── the UNIT pass, through the shipping prompt + the shipping decoder ─────────────────────────
  const unitCatalog = CA.unitCatalogOf(corpus, unit, inputHash);
  const unitPrompt = CA.compactUnitPrompt({ unit, corpus, inputHash });
  const unitHeader = headerOf(unitPrompt);
  const section = (taskId, index) => {
    const row = unitHeader.tasks.find((task) => task.ref === taskTokenOf(unitHeader, taskId));
    assert.ok(row, `the unit prompt prints no row for ${JSON.stringify(taskId)}`);
    assert.ok(row.sections.length > index, `the unit prompt prints ${row.sections.length} section(s) for ${JSON.stringify(taskId)}, not ${index + 1}`);
    return row.sections[index].ref;
  };
  const reply = {
    schema: unitHeader.answerSchema,
    shardId: unitHeader.shardId,
    unitId: unitHeader.unitId,
    corpusDigest: unitHeader.corpusDigest,
    catalogDigest: unitHeader.catalogDigest,
    tasks: unitHeader.tasks.map((task) => ({
      taskRef: task.ref,
      themeKeys: [],
      claimedStatus: task.status,
      development: {
        expectation: "the frozen record expects this task to land its slice",
        interpretation: "the frozen record shows the slice is present",
        currentBoundary: "the record stops at the slice boundary",
        evidence: [task.sections[0].ref],
      },
      openItems: [],
    })),
    // ONE relation INSIDE the unit, cited from BOTH sides — the shape the reduce must carry.
    relations: [{
      kind: "precedes",
      direction: "forward",
      from: taskTokenOf(unitHeader, "tokens-alpha"),
      to: taskTokenOf(unitHeader, "tokens-beta"),
      labels: ["witness"],
      note: "the alpha slice must land before the beta slice can read it",
      evidence: [section("tokens-alpha", 1), section("tokens-beta", 0)],
    }],
  };
  const decoded = CA.decodeCompactUnitAnswer({ shardId: unit.shardId, unit, corpus, catalog: unitCatalog, text: JSON.stringify(reply) });
  assert.equal(decoded.ok, true, `the unit reply did not decode: ${JSON.stringify(decoded).slice(0, 600)}`);
  const unitAnswers = [{ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: decoded.value }];

  // ── the GLOBAL prompt, built from the DECODED answer (exactly what the runtime does) ──────────
  const synthPrompt = CA.compactSynthesisPrompt({ corpus, inputHash, units: unitAnswers });
  const synthHeader = headerOf(synthPrompt);
  const synthCatalog = CA.synthesisCatalogOf(corpus, inputHash);

  WITNESS = { root, snapshot, corpus, inputHash, unit, unitPrompt, unitHeader, decoded, unitAnswers, synthPrompt, synthHeader, synthCatalog };
  return WITNESS;
}

// ══ 1. THE PRINTED BLOCK CARRIES TOKENS, AND THEY RESOLVE IN ITS OWN CATALOG ═══════════════════

test("1 ARM UNITS-PRINT-TOKENS: units[] prints citations as tokens that resolve in this prompt's own catalog", () => {
  const w = witness();
  const block = w.synthHeader.units;
  assert.equal(block.length, 1, `the synthesis prompt printed ${block.length} unit(s)`);

  // ── (a) NOTHING of the decoded evidence OBJECT survives ────────────────────────────────────────
  const keys = keysOf(block);
  assert.equal(keys.has("locator"), false, "the units block still prints a decoded evidence `locator` — the v4 spelling the rules forbid");
  assert.equal(keys.has("spans"), false, "the units block still prints a decoded evidence `spans` array — the v4 spelling the rules forbid");
  assert.equal(keys.has("excerptHash"), false, "the units block still prints an `excerptHash` — a hash the reply may not write");

  // ── (b) EVERY evidence value is a catalog token ───────────────────────────────────────────────
  const cited = evidenceValuesOf(block);
  assert.ok(cited.length >= 4, `the units block carries ${cited.length} evidence value(s); the witness answer cites 2 developments + 2 relation sides`);
  for (const value of cited) {
    assert.equal(typeof value, "string", `an evidence value is ${typeof value}, not a catalog token: ${JSON.stringify(value)}`);
    assert.match(value, TOKEN_SHAPE, `evidence value ${JSON.stringify(value)} is not a <t|s|f><tag>-<nn> token`);
  }

  // ── (c) …and each resolves against the catalog THIS prompt printed (not another derivation) ───
  assert.equal(w.synthHeader.catalogDigest, w.synthCatalog.digest, "the prompt's printed catalogDigest is not this corpus's synthesis catalog");
  for (const token of cited) {
    const resolved = RC.resolveReference(w.synthCatalog, token, {
      shardId: TP.TASK_SYNTHESIS_SHARD_ID,
      echoedDigest: w.synthHeader.catalogDigest,
      subject: "units[0].answer",
    });
    assert.equal(resolved.ok, true, `token ${JSON.stringify(token)} did not resolve in the prompt's own catalog: ${JSON.stringify(resolved)}`);
    assert.equal(resolved.value.kind, "section", `token ${JSON.stringify(token)} is a ${resolved.value.kind}; the witness cites sections`);
    const verified = RC.verifySectionEntry(resolved.value, w.corpus, "units[0].answer");
    assert.equal(verified.ok, true, `token ${JSON.stringify(token)} no longer re-derives its frozen span: ${JSON.stringify(verified)}`);
  }
  assert.ok(new Set(cited).size >= 2, "the witness cited one object twice — the arm would not distinguish a projection from a constant");

  // ── (d) ONLY the citations moved: the reading itself is the unit's own ────────────────────────
  const printed = block[0].answer.relations[0];
  const recorded = w.decoded.value.relations[0];
  assert.equal(printed.kind, recorded.kind);
  assert.equal(printed.direction, recorded.direction);
  assert.equal(printed.fromRef, recorded.fromRef, "the relation's frozen endpoint id was rewritten — the answer is not the unit's own reading any more");
  assert.equal(printed.toRef, recorded.toRef);
  assert.equal(printed.note, recorded.note, "the relation's note was rewritten — 「carry it unchanged」 would be judged against the wrong bytes");
  assert.deepEqual(printed.labels, recorded.labels);
});

// ══ 2. THE DECISIVE ARM: A MECHANICAL COPY OUT OF THE BLOCK IS ACCEPTED ════════════════════════

test("2 ARM CARRY-UNCHANGED-IS-LEGAL: a relation copied out of units[] is ACCEPTED by the shipping decoder", () => {
  const w = witness();
  const printed = w.synthHeader.units[0].answer.relations[0];
  // ⛔ The ONLY two values not copied verbatim are the endpoint keys: a unit answer names an endpoint
  // by its FROZEN ID (`fromRef`) and a synthesis relation names it by the `t…` token the same prompt
  // printed for that row — a shape difference the protocol already requires of every relation, in
  // every pass. The field this task repairs — `evidence` — is copied with NO transformation at all.
  const carried = {
    kind: printed.kind,
    direction: printed.direction,
    from: taskTokenOf(w.synthHeader, printed.fromRef),
    to: taskTokenOf(w.synthHeader, printed.toRef),
    labels: [...printed.labels],
    note: printed.note,
    evidence: [...printed.evidence],
  };
  assert.deepEqual(carried.evidence, printed.evidence, "the arm must copy the PRINTED evidence array, not a re-rendering of it");

  const reply = {
    schema: w.synthHeader.answerSchema,
    shardId: w.synthHeader.shardId,
    corpusDigest: w.synthHeader.corpusDigest,
    catalogDigest: w.synthHeader.catalogDigest,
    themes: [],
    relations: [carried],
  };

  // ── THE SHIPPING COMPOSITION: translate the compact reply, then the shipping judge ────────────
  const translated = CA.translateCompactSynthesisPayload(reply, {
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpus: w.corpus,
    catalog: w.synthCatalog,
  });
  assert.equal(translated.ok, true, `the carried relation was refused at translation: ${JSON.stringify(translated).slice(0, 600)}`);
  const judged = TC.checkSynthesisPayload({
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpus: w.corpus,
    units: w.unitAnswers,
    payload: translated.value,
  });
  assert.equal(judged.ok, true, `the carried relation was REFUSED by the shipping reduce judge: ${JSON.stringify(judged).slice(0, 900)}`);

  // ── and the composed entry the runtime actually calls agrees ─────────────────────────────────
  const decoded = CA.decodeCompactSynthesisAnswer({
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpus: w.corpus,
    catalog: w.synthCatalog,
    units: w.unitAnswers,
    text: JSON.stringify(reply),
  });
  assert.equal(decoded.ok, true, `the shipping synthesis decode refused the copy: ${JSON.stringify(decoded).slice(0, 900)}`);

  // ── the accepted relation IS the unit's own reading (⛔ not a look-alike) ─────────────────────
  const recorded = w.decoded.value.relations[0];
  assert.equal(decoded.value.relations.length, 1);
  assert.equal(decoded.value.relations[0].note, recorded.note);
  assert.equal(decoded.value.relations[0].fromRef, recorded.fromRef);
  assert.equal(decoded.value.relations[0].toRef, recorded.toRef);
  const addresses = (relation) => relation.evidence.map((ref) => `${ref.locator.source}\u0000${ref.locator.ref}\u0000${ref.locator.selector}`);
  assert.deepEqual(addresses(decoded.value.relations[0]), addresses(recorded), "the carried evidence did not resolve to the citations the unit recorded");
});

// ══ 3. THE NEGATIVE CONTROL: THE SAME REPLY SPELLED IN V4 IS REFUSED ══════════════════════════

test("3 ARM V4-FORM-REFUSED: the same reply citing one `taskId#hash` is refused with answer-unknown-ref", () => {
  const w = witness();
  const printed = w.synthHeader.units[0].answer.relations[0];
  const recorded = w.decoded.value.relations[0];

  // The v4 spelling, built from THIS corpus's REAL values — the exact shape `rep-20261231T135329Z-4e0ce0`
  // copied out of the old block and was refused for.
  const realTaskId = recorded.evidence[1].locator.ref;
  const realHash = recorded.evidence[1].spans[0].excerptHash;
  assert.equal(typeof realTaskId, "string");
  assert.equal(typeof realHash, "string");
  const v4 = `${realTaskId}#${realHash}`;
  const reply = {
    schema: w.synthHeader.answerSchema,
    shardId: w.synthHeader.shardId,
    corpusDigest: w.synthHeader.corpusDigest,
    catalogDigest: w.synthHeader.catalogDigest,
    themes: [],
    relations: [{
      kind: printed.kind,
      direction: printed.direction,
      from: taskTokenOf(w.synthHeader, printed.fromRef),
      to: taskTokenOf(w.synthHeader, printed.toRef),
      labels: [...printed.labels],
      note: printed.note,
      evidence: [printed.evidence[0], v4],
    }],
  };

  const translated = CA.translateCompactSynthesisPayload(reply, {
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpus: w.corpus,
    catalog: w.synthCatalog,
  });
  assert.equal(translated.ok, false, `the v4 spelling was ACCEPTED — the citation judge was relaxed: ${JSON.stringify(translated).slice(0, 400)}`);
  assert.equal(translated.code, "answer-unknown-ref", `the v4 spelling was refused as ${translated.code}, not answer-unknown-ref`);
  assert.equal(translated.subject, "synthesis.relations[0].evidence[1]");

  // …and the composed entry the runtime calls refuses it the SAME way (one verdict, one code).
  const decoded = CA.decodeCompactSynthesisAnswer({
    shardId: TP.TASK_SYNTHESIS_SHARD_ID,
    corpus: w.corpus,
    catalog: w.synthCatalog,
    units: w.unitAnswers,
    text: JSON.stringify(reply),
  });
  assert.equal(decoded.ok, false);
  assert.equal(decoded.code, "answer-unknown-ref");
});

// ══ 4. A CITATION THIS CATALOG CANNOT PRINT IS A NAMED REFUSAL, ⛔ NEVER A V4 FALLBACK ═════════

test("4 ARM NO-TOKEN-IS-NAMED: an unprintable citation fails the BUILD by name, it does not print the v4 form", () => {
  const w = witness();
  // A decoded-answer-shaped citation of a fact this corpus froze NOTHING of: the synthesis catalog
  // binds no token for it (the ordinary case in production is a fact the family print limit kept off
  // the page, which is the same reading — 「this prompt printed no token for it」).
  const unprintable = {
    evidenceId: "ev:goal:GOAL-000",
    locator: { workspaceScope: w.corpus.scope, source: "goal", ref: "GOAL-000", selector: null },
    spans: [{ start: 0, end: 7, rawHash: "0".repeat(64), excerpt: "GOAL-00", excerptHash: "0".repeat(64) }],
    observedAt: w.corpus.observedAt,
  };
  const answer = JSON.parse(JSON.stringify(w.decoded.value));
  answer.relations[0].evidence[1] = unprintable;
  const units = [{ unitId: w.unit.unitId, taskIds: [...w.unit.taskIds], answer }];

  const built = CA.compactSynthesisPromptResult({ corpus: w.corpus, inputHash: w.inputHash, units });
  assert.equal(built.ok, false, "a citation the catalog binds no token for was PRINTED anyway");
  assert.equal(built.code, "answer-unit-evidence-unprintable", `the refusal is ${built.code}, not the named one`);
  assert.match(built.subject, /^units\[.*\]\.answer\.relations\[0\]\.evidence\[1\]$/, `the refusal does not name the citation: ${built.subject}`);
  assert.match(built.reason, /binds NO token/);

  // THE STRING ENTRY THE ANALYZER CALLS: it refuses, it does not print a prompt carrying the v4 form.
  assert.throws(
    () => CA.compactSynthesisPrompt({ corpus: w.corpus, inputHash: w.inputHash, units }),
    (error) => error instanceof CA.CompactSynthesisPromptRefusal
      && error.refusal.code === "answer-unit-evidence-unprintable"
      && /^answer-unit-evidence-unprintable: /.test(error.message),
    "the shipping prompt builder neither refused by name nor threw the named refusal",
  );

  // THE CONTROL THAT MAKES ARM 4 NON-VACUOUS: the SAME answer with the citation printed as a token
  // builds — so the refusal above comes from the unprintable citation and not from the build.
  const printable = CA.compactSynthesisPromptResult({ corpus: w.corpus, inputHash: w.inputHash, units: w.unitAnswers });
  assert.equal(printable.ok, true, `the same answer built from the unit's own answer did not build: ${JSON.stringify(printable).slice(0, 400)}`);
});
