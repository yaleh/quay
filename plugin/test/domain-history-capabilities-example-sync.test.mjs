// @test-group engine
// plugin/test/domain-history-capabilities-example-sync.test.mjs — the SUITE-LEVEL FRESHNESS
// invariant for `docs/references/domain-history-contract.md`'s capability example.
// (GOAL-932 / AC-1101; task gap-domain-history-capabilities-example-generated.)
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// The doc's ```json domain-history-capabilities block is a PROJECTION of
// `buildCapabilitiesDocument()`, so 「capabilities changed but the doc was not re-stamped」 has to
// be RED AT COMMIT TIME. Measured 2026-12-30, without this file: the previous fix
// (`gap-meta-doc-capability-example-stale`, done) re-typed the copy, `7be52a09e` (AC-1107) then
// added `query`/`evidence` to the probe, and the drift stayed invisible for hours until the AC-1101
// criterion ran (`scripts/analysis/domain-history-contract.mjs` has no suite-level caller).
//
// Every arm below can be FALSE — that is the point of writing them as readings rather than as a
// restatement of the tool's own output:
//
//   1 REPOSITORY-DOC-IN-SYNC   `--check` on the REAL doc exits 0 and leaves the file byte-identical
//                              (a check that rewrote its input would 「pass」 by repairing it).
//   2 FIELD-LEVEL-DRIFT        one deleted operation is exit 1 (not 3, not 0) and the drift list
//                              NAMES the dotted path with both sides; `--write` then converges.
//   3 FOLLOWS-THE-SOURCE       an EXTRA implemented operation registered through the shipping
//                              injection seam (`registerAnalyzer` + `buildCapabilitiesDocument({
//                              analyzers })`) is named by the drift list, is stamped away by
//                              `--write`, and the stamped copy is STALE against the shipping
//                              document — so the arm is not satisfiable by agreeing with today's
//                              bytes (硬规则 4 推论三: a judgement only the fixture can move is an echo).
//   4 LOCATOR-AGREES           the tool's block locator is the SAME predicate the AC-1101 criterion's
//                              DOCS arm uses (read from that source here), matches exactly one block
//                              in the real doc, and does not match a near-miss info string.
//   5 THREE-STATES-STAY-THREE  doc absent / 0 blocks / >1 block exit 3 with their own named codes;
//                              only a real canonical equality is exit 0. 「读不到输入」 and 「读过了，
//                              相等」 must never share an output shape (硬规则 3b).
//   6 WRITE-SCOPE              `--write` changes the block BODY only: every byte before and after it
//                              is untouched (so the doc's diff is one hunk inside the fence).
//
// ⛔ It never runs `--write` against the repository document — only against temp copies, so a broken
//    tool cannot repair the very artifact it is graded on.
//
// Run: bash scripts/test.sh plugin/test/domain-history-capabilities-example-sync.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const DOC = path.join(REPO_ROOT, "docs", "references", "domain-history-contract.md");
const STAMP = path.join(REPO_ROOT, "scripts", "stamp-domain-history-capabilities-example.mjs");
const CRITERION = path.join(REPO_ROOT, "scripts", "analysis", "domain-history-contract.mjs");
const FENCE = "```json domain-history-capabilities";

const loadTs = (rel) => import(pathToFileURL(path.join(REPO_ROOT, rel)).href);
const STAMP_MODULE = await import(pathToFileURL(STAMP).href);
const CAPABILITIES = await loadTs("packages/quay/src/semantic/domain-history/capabilities.ts");
const REGISTRY = await loadTs("packages/quay/src/semantic/domain-history/registry.ts");

/** Run the stamp CLI and return its exit code + whole stdout (the drift list lives there). */
function runStamp(args) {
  const result = spawnSync(process.execPath, ["--no-warnings", STAMP, ...args], { cwd: REPO_ROOT, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** A fresh temp copy of the REAL document — the only thing this file ever stamps. */
function tempDoc(tag) {
  const file = path.join(makeTmpDir(tag), "domain-history-contract.md");
  fs.copyFileSync(DOC, file);
  return file;
}

/** Rewrite a temp copy's capability block through the tool's own locator (same bytes the tool
 *  would replace), so the fixtures below cannot disagree with it about where the block is. */
function replaceCapabilityBody(file, mutate) {
  const text = fs.readFileSync(file, "utf8");
  const blocks = STAMP_MODULE.findCapabilityBlocks(text);
  assert.equal(blocks.length, 1, `fixture setup expects exactly one capability block in ${file}`);
  const block = blocks[0];
  const nextBody = mutate(block.body);
  fs.writeFileSync(file, text.slice(0, block.bodyStart) + nextBody + text.slice(block.bodyEnd));
  return block;
}

const driftRows = (stdout) => stdout.split("\n").filter((line) => line.startsWith("DRIFT"));

// ── arm 1 ─────────────────────────────────────────────────────────────────────────────────────
test("arm 1: the repository document is in sync, and --check does not repair what it grades", () => {
  const before = sha(DOC);
  const result = runStamp(["--check"]);
  assert.equal(result.status, 0, `--check on the repo doc must be green; stdout:\n${result.stdout}`);
  assert.match(result.stdout, /PASS\s+DOC-CAPABILITY-EXAMPLE-IN-SYNC/);
  assert.equal(driftRows(result.stdout).length, 0, "a green check carries no drift rows");
  assert.equal(sha(DOC), before, "--check must be read-only: the document's bytes are unchanged by grading it");
});

// ── arm 2 ─────────────────────────────────────────────────────────────────────────────────────
test("arm 2: a deleted operation is field-level drift (exit 1), named on both sides, and --write converges", () => {
  const file = tempDoc("stamp-drift");
  replaceCapabilityBody(file, (body) => {
    const value = JSON.parse(body);
    assert.ok(value.kinds[1].operations.length >= 7, "the shipped domain kind carries the 7 operations this arm deletes from");
    value.kinds[1].operations.splice(6, 1); // drop `evidence`
    return JSON.stringify(value, null, 2) + "\n";
  });

  const before = sha(file);
  const check = runStamp(["--check", "--doc", file]);
  assert.equal(check.status, 1, `a field-level difference must exit 1, never 0 or 3; stdout:\n${check.stdout}`);
  assert.match(check.stdout, /FAIL\s+DOC-CAPABILITY-EXAMPLE-STALE/);
  const rows = driftRows(check.stdout);
  assert.ok(rows.length > 0, "a stale reading must print the field-level drift, not the word 「stale」");
  const named = rows.find((line) => /kinds\[1\]\.operations\[6\]\.operation/.test(line));
  assert.ok(named, `the drift list must name kinds[1].operations[6].operation; saw:\n${rows.join("\n")}`);
  assert.match(named, /doc=<absent>/, "the missing side is printed as an explicit <absent>, not as an empty string");
  assert.match(named, /shipping="evidence"/, "the shipping side's value is printed verbatim");
  assert.equal(sha(file), before, "a failing --check is read-only too");

  const write = runStamp(["--write", "--doc", file]);
  assert.equal(write.status, 0, `--write must converge; stdout:\n${write.stdout}`);
  assert.match(write.stdout, /PASS\s+DOC-CAPABILITY-EXAMPLE-STAMPED/);
  const recheck = runStamp(["--check", "--doc", file]);
  assert.equal(recheck.status, 0, `after --write the copy must be in sync; stdout:\n${recheck.stdout}`);
  assert.equal(driftRows(recheck.stdout).length, 0);

  const shipped = CAPABILITIES.buildCapabilitiesDocument();
  assert.equal(shipped.ok, true, `the shipping probe must answer: ${shipped.ok ? "" : shipped.reason}`);
  const stamped = STAMP_MODULE.findCapabilityBlocks(fs.readFileSync(file, "utf8"))[0];
  assert.equal(
    STAMP_MODULE.stableStringify(JSON.parse(stamped.body)),
    STAMP_MODULE.stableStringify(shipped.document),
    "the stamped block must be canonically equal field-for-field to buildCapabilitiesDocument()",
  );
});

// ── arm 3 ─────────────────────────────────────────────────────────────────────────────────────
test("arm 3: an operation that exists only in an INJECTED registry is named, then stamped away", async () => {
  const injection = path.join(makeTmpDir("stamp-injected-analyzers"), "analyzers.mjs");
  const registryUrl = pathToFileURL(path.join(REPO_ROOT, "packages", "quay", "src", "semantic", "domain-history", "registry.ts")).href;
  // A registry that differs from the shipping one by EXACTLY one implemented operation. Written as
  // a real module (not an in-process object) because the arm is graded through the CLI's exit code.
  fs.writeFileSync(injection, `// fixture: the shipping analyzer registry plus one extra implemented operation
import { createAnalyzerRegistry, registerAnalyzer, shippingAnalyzerRegistry } from ${JSON.stringify(registryUrl)};

export default function analyzersWithOneExtraOperation() {
  const registry = createAnalyzerRegistry();
  for (const descriptor of shippingAnalyzerRegistry().analyzers.values()) {
    if (descriptor.kind === "domain-history") continue;
    registerAnalyzer(registry, JSON.parse(JSON.stringify(descriptor)));
  }
  const domain = JSON.parse(JSON.stringify(shippingAnalyzerRegistry().analyzers.get("domain-history")));
  domain.operations.push({ operation: "witness-probe", state: "implemented", note: "exists only in this injected registry — if the stamp tool reads a literal instead of the registry, it cannot see this row" });
  const registered = registerAnalyzer(registry, domain);
  if (registered.ok === false) throw new Error("fixture registry refused its own registration: " + registered.reason);
  return registry;
}
`);

  // The fixture is real: the injected registry really does advertise one more operation.
  const injected = await import(pathToFileURL(injection).href);
  const injectedDoc = CAPABILITIES.buildCapabilitiesDocument({ analyzers: injected.default() });
  assert.equal(injectedDoc.ok, true, `the injected registry must build a document: ${injectedDoc.ok ? "" : injectedDoc.reason}`);
  const injectedOps = injectedDoc.document.kinds.find((k) => k.kind === "domain-history").operations.map((o) => o.operation);
  assert.ok(injectedOps.includes("witness-probe"), `the injection seam did not take effect; operations=${JSON.stringify(injectedOps)}`);

  const file = tempDoc("stamp-injected-doc");
  const check = runStamp(["--check", "--doc", file, "--analyzers-module", injection]);
  assert.equal(check.status, 1, `an extra source-side operation must make the copy stale; stdout:\n${check.stdout}`);
  assert.match(check.stdout, /DOC-CAPABILITY-EXAMPLE-STALE/);
  const rows = driftRows(check.stdout);
  // The row is an `.operation` leaf whose SHIPPING side is the injected name. (Its doc side is not
  // `<absent>`: the extra operation is inserted mid-list, so what it displaces is what the doc still
  // holds — which is exactly why the reading has to print BOTH sides.)
  const witness = rows.find((line) => /\.operation\s+doc=[^\n]*\s+shipping="witness-probe"/.test(line));
  assert.ok(witness, `the drift list must NAME the new operation; saw:\n${rows.join("\n")}`);
  // The index is READ off the injected document, never assumed: the read-surface operations
  // (`query`/`evidence`) are appended AFTER the analyzer's own, so a hardcoded position would be
  // exactly the kind of stale literal this whole task is about.
  const witnessIndex = injectedOps.indexOf("witness-probe");
  assert.match(witness, new RegExp(`kinds\\[1\\]\\.operations\\[${witnessIndex}\\]\\.operation`), "the drift row names the operation's real index, so a reader can locate it");

  assert.equal(runStamp(["--write", "--doc", file, "--analyzers-module", injection]).status, 0, "--write must stamp from the injected source");
  assert.equal(runStamp(["--check", "--doc", file, "--analyzers-module", injection]).status, 0, "the stamped copy is in sync with the injected source");

  // AND the same bytes are STALE against the shipping document: the arm follows the source in both
  // directions, so it cannot be satisfied by a tool that merely echoes what it was handed.
  const againstShipping = runStamp(["--check", "--doc", file]);
  assert.equal(againstShipping.status, 1, `the injected stamp must disagree with the shipping document; stdout:\n${againstShipping.stdout}`);
  assert.ok(
    driftRows(againstShipping.stdout).some((line) => /shipping=<absent>\s+doc="witness-probe"|doc="witness-probe"/.test(line)),
    "the reverse direction must name the extra operation as present in the doc and absent from shipping",
  );
});

// ── arm 4 ─────────────────────────────────────────────────────────────────────────────────────
test("arm 4: the block locator is the criterion's predicate, and matches exactly one block", () => {
  // The criterion's DOCS arm is this tool's JUDGE. If the two locators drifted apart, the tool could
  // keep a block green that the judge never reads (or vice versa) — so the predicate is read from
  // the judge's own source instead of being restated from memory.
  const criterionSource = fs.readFileSync(CRITERION, "utf8");
  assert.ok(
    criterionSource.includes('b.info === "domain-history-capabilities"'),
    "the AC-1101 criterion's DOCS arm must still locate the block by info string equality — if it changed, this tool's locator must change with it",
  );
  const repoBlocks = STAMP_MODULE.findCapabilityBlocks(fs.readFileSync(DOC, "utf8"));
  assert.equal(repoBlocks.length, 1, `the reference must carry exactly one generated capability block, found ${repoBlocks.length}`);

  // Near-miss info strings are NOT the block: the predicate is equality, not a prefix.
  const synthetic = [
    "```json domain-history-capabilities-v2\n{\"near\":\"miss\"}\n```",
    "```json domain-history-report\n{\"other\":\"example\"}\n```",
    "```json domain-history-capabilities\n{\"exact\":\"hit\"}\n```",
    "```text domain-history-capabilities\nnot a json fence\n```",
  ].join("\n\n");
  const found = STAMP_MODULE.findCapabilityBlocks(synthetic);
  assert.equal(found.length, 1, `the locator must match the exact info string only; found ${found.length}`);
  assert.equal(JSON.parse(found[0].body).exact, "hit");
});

// ── arm 5 ─────────────────────────────────────────────────────────────────────────────────────
test("arm 5: absent / no-block / ambiguous exit 3 by name — not-evaluated never shares a shape with in-sync", () => {
  const missing = path.join(makeTmpDir("stamp-absent"), "does-not-exist.md");
  const absent = runStamp(["--check", "--doc", missing]);
  assert.equal(absent.status, 3, `a missing document is NOT-EVALUATED (3), not a pass; stdout:\n${absent.stdout}`);
  assert.match(absent.stdout, /NOT-EVALUATED\s+DOC-ABSENT/);
  assert.doesNotMatch(absent.stdout, /DOC-CAPABILITY-EXAMPLE-IN-SYNC/);
  assert.equal(fs.existsSync(missing), false, "⛔ the tool never creates the document it was asked to grade");

  const none = tempDoc("stamp-no-block");
  const original = fs.readFileSync(none, "utf8");
  fs.writeFileSync(none, original.replaceAll(FENCE, "```json domain-history-capabilities-v0"));
  const noBlock = runStamp(["--check", "--doc", none]);
  assert.equal(noBlock.status, 3, `zero capability blocks is NOT-EVALUATED (3); stdout:\n${noBlock.stdout}`);
  assert.match(noBlock.stdout, /NOT-EVALUATED\s+DOC-CAPABILITY-BLOCK-ABSENT/);

  const two = tempDoc("stamp-two-blocks");
  fs.appendFileSync(two, `\n${FENCE}\n{"schema":"quay-report-capabilities/v2"}\n\`\`\`\n`);
  const ambiguous = runStamp(["--check", "--doc", two]);
  assert.equal(ambiguous.status, 3, `two capability blocks is a NAMED refusal (3), never 「replace the first」; stdout:\n${ambiguous.stdout}`);
  assert.match(ambiguous.stdout, /NOT-EVALUATED\s+DOC-CAPABILITY-BLOCK-AMBIGUOUS/);
  assert.match(ambiguous.stdout, /\b2\b/, "the refusal prints the count it actually saw");

  // An unparseable body is a DIFFERENCE (fixable by --write), which is exit 1 — a third distinct state.
  const broken = tempDoc("stamp-unparseable");
  replaceCapabilityBody(broken, () => "{ this is not json\n");
  const unparseable = runStamp(["--check", "--doc", broken]);
  assert.equal(unparseable.status, 1, `an unparseable body is fixable drift (1), not 「cannot evaluate」; stdout:\n${unparseable.stdout}`);
  assert.match(unparseable.stdout, /DOC-CAPABILITY-BLOCK-UNPARSEABLE/);
  assert.equal(runStamp(["--write", "--doc", broken]).status, 0, "--write recovers any old state, including an unparseable body");
  assert.equal(runStamp(["--check", "--doc", broken]).status, 0);
});

// ── arm 6 ─────────────────────────────────────────────────────────────────────────────────────
test("arm 6: --write replaces the block body only — every byte outside the fence is untouched", () => {
  const file = tempDoc("stamp-write-scope");
  replaceCapabilityBody(file, (body) => {
    const value = JSON.parse(body);
    value.kinds[1].operations.splice(5, 2); // drop `query` + `evidence`
    return JSON.stringify(value, null, 2) + "\n";
  });
  const before = fs.readFileSync(file, "utf8");
  // Offsets are re-located on the TAMPERED text: the fixture's splice changed the body's length, so
  // the pre-splice offsets would slice the suffix in the wrong place.
  const tampered = STAMP_MODULE.findCapabilityBlocks(before);
  assert.equal(tampered.length, 1);
  const prefix = before.slice(0, tampered[0].bodyStart);
  const suffix = before.slice(tampered[0].bodyEnd);

  assert.equal(runStamp(["--write", "--doc", file]).status, 0);
  const after = fs.readFileSync(file, "utf8");
  assert.ok(after.startsWith(prefix), "nothing before the block body may change");
  assert.ok(after.endsWith(suffix), "nothing after the block body may change (the closing fence included)");
  const written = after.slice(prefix.length, after.length - suffix.length);
  assert.equal(written.trimEnd().endsWith("}"), true, "the replaced body is the JSON document itself");
  assert.deepEqual(JSON.parse(written), CAPABILITIES.buildCapabilitiesDocument().document, "and it is the SHIPPING document, field for field");
  assert.equal(STAMP_MODULE.findCapabilityBlocks(after).length, 1, "--write does not add or remove fences");
});
