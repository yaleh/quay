// @test-group engine
// full-suite-runner-declared-memory-guard.test.mjs —
//   gap-suite-declared-memory-max-swallowed-by-shared-host-split.
//
// A DECLARED suite ceiling (`.quay/config.yml` `suite: memory_max:` / `QUAY_SUITE_MEMORY_MAX`) was
// SILENTLY SWALLOWED by the shared-host multi-scope split: on this host the split (`sharedHostCeilingBytes`,
// N=17 sibling scopes) is 26.00 GiB, which is BELOW what an operator may write down (人 2026-10-15 裁定:
// 32G is acceptable) — so the declaration never took effect (`bound: "host-guard"`).
//
// The fix (人 2026-10-15 裁定) selects the guardrail BY THE PROVENANCE OF THE DECLARATION — an explicit
// declaration is bounded by the PROJECT-BLIND fraction (`SCOPE_ENVELOPE_HOST_FRACTION` × effective host
// total), the project-blind DEFAULT keeps the multi-scope split. `sharedHostCeilingBytes` and the default
// `16G` are untouched. The canonical statement lives in `suiteHostGuard`'s block comment in
// plugin/scripts/full-suite-runner.ts — ⛔ not re-stated here (硬规则 5b).
//
// ⚠️ The fraction itself is NOT restated here (2026-10-27 raised it 0.25 → 0.5 for the 128-lane suite
// demand); the expected project-blind BYTES below are recomputed from the constant's new value, and the
// AC3 fixture declaration was moved above that new bound so the clamp case still exercises a clamp.
//
// WHY INJECTED READINGS: the three ACs are written against the 2026-10-15 read-only readings of THIS
// host (247.0 GiB total / 17 sibling scopes). They are INJECTED, not read from the running host, so the
// numbers hold on any machine — the same discipline as the anchor/suite envelope unit tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The shared-host split's ONE implementation lives in driver-runtime.ts (⛔ no second copy of the
// formula here — 硬规则 5b); the project-blind fraction's ONE implementation lives in Core's leaf.
import { sharedHostCeilingBytes, listSharedHostScopes, SHARED_HOST_MIN_CEILING_BYTES } from "../scripts/driver-runtime.ts";
import { defaultScopeMemoryMax, SCOPE_ENVELOPE_HOST_FRACTION } from "../../packages/quay/src/systemd-scope.ts";
import {
  suiteHostGuard,
  suiteMemoryMax,
  resolveSuiteMemoryMax,
  readEffectiveTotalMemBytes,
  parseSystemdBytesToBytes,
  SUITE_MEMORY_MAX_DEFAULT,
} from "../scripts/full-suite-runner.ts";

const GIB = 1024 ** 3;

/** The 2026-10-15 readings the ACs are written against: `os.totalmem()` = 247.0 GiB, 17 sibling scopes.
 *  ⛔ Injected — a reading taken from the host running the suite would make these ACs host-dependent. */
const AC_TOTAL_BYTES = 265_182_715_904; // 247.0 GiB
const AC_SIBLING_SCOPES = 17;
/** `defaultScopeMemoryMax(247.0 GiB, SCOPE_ENVELOPE_HOST_FRACTION)` = the project-blind guardrail
 *  (0.5 × 247.0 GiB ≈ 123.5 GiB; page-aligned). ⛔ The fraction is NOT re-spelled here — the value is
 *  asserted to BE this pure derivation in AC1 below (硬规则 5b). */
const AC_PROJECT_BLIND_BYTES = 132_591_357_952;
/** `sharedHostCeilingBytes(247.0 GiB, 17)` = the multi-scope fair share (26.00 GiB, floor-dominated). */
const AC_SPLIT_BYTES = 27_917_287_424;
/** `32G` in bytes — the declaration 人 2026-10-15 裁定 acceptable. */
const DECLARED_32G = 34_359_738_368;

test("AC1 — a DECLARED 32G ceiling is not swallowed: the guardrail is the PROJECT-BLIND fraction", () => {
  const declared = { value: "32G", source: "env" };
  const guard = suiteHostGuard({ effectiveTotalMemBytes: AC_TOTAL_BYTES, declared, siblingScopeCount: AC_SIBLING_SCOPES });
  assert.equal(guard.rule, "project-blind", "a declaration (config/env) ⇒ the project-blind rule");
  assert.equal(guard.hostGuardBytes, AC_PROJECT_BLIND_BYTES, "the project-blind fraction × the effective host total, page-aligned");
  assert.equal(
    guard.hostGuardBytes,
    Number(defaultScopeMemoryMax(AC_TOTAL_BYTES, SCOPE_ENVELOPE_HOST_FRACTION)),
    "…and it IS the shared pure derivation (⛔ no second fraction in this file)",
  );
  assert.notEqual(guard.hostGuardBytes, AC_SPLIT_BYTES, "…and ⛔ NOT the multi-scope split");

  const decision = suiteMemoryMax({ effectiveTotalMemBytes: AC_TOTAL_BYTES, declared, hostGuard: guard });
  assert.equal(decision.memoryMax, String(DECLARED_32G), "the declared 32G is the applied ceiling");
  assert.equal(decision.bound, "declared", "⛔ not silently lowered to the 26 GiB split");
  assert.equal(decision.reason, null, "nothing clamped it ⇒ no clamp reason");
  // The pre-fix behaviour this pins: the split is BELOW the declaration, which is exactly why the
  // declaration used to vanish. If the split ever rose above 32G this AC's discriminating power
  // disappears — assert the premise, not just the conclusion (硬规则 4 推论四).
  assert.ok(AC_SPLIT_BYTES < DECLARED_32G, `the 26 GiB split is below the declared 32G (${AC_SPLIT_BYTES})`);
});

test("AC2 — the DEFAULT is UNCHANGED: the multi-scope split still bounds it and 16G still applies", () => {
  const declared = { value: SUITE_MEMORY_MAX_DEFAULT, source: "default" };
  assert.equal(declared.value, "16G", "the shipped default really is 16G (⛔ not restated as a literal below)");
  const guard = suiteHostGuard({ effectiveTotalMemBytes: AC_TOTAL_BYTES, declared, siblingScopeCount: AC_SIBLING_SCOPES });
  assert.equal(guard.rule, "shared-host-split", "the project-blind DEFAULT keeps the multi-scope split");
  assert.equal(guard.hostGuardBytes, AC_SPLIT_BYTES, "26.00 GiB — the value the host's 17 sibling scopes produce");
  assert.equal(
    guard.hostGuardBytes,
    sharedHostCeilingBytes(AC_TOTAL_BYTES, AC_SIBLING_SCOPES),
    "…byte-identical to the shared split (the default path is untouched by this fix)",
  );
  assert.equal(AC_SPLIT_BYTES, 26 * GIB, "the split really is 26 GiB, not a near-miss");
  assert.ok(AC_SPLIT_BYTES < AC_PROJECT_BLIND_BYTES, "the split is the TIGHTER of the two ⇒ choosing it is a real choice");

  const decision = suiteMemoryMax({ effectiveTotalMemBytes: AC_TOTAL_BYTES, declared, hostGuard: guard });
  assert.equal(decision.memoryMax, String(16 * GIB), "the default 16G still applies, in bytes");
  assert.equal(decision.bound, "declared", "16G < the 26 GiB guardrail, so the declared default is what binds");
});

test("AC3 — a declaration ABOVE the project-blind fraction is still clamped, with a NAMED reason", () => {
  // The fixture sits ABOVE the project-blind bound (200G > 123.5 GiB) — the premise is asserted, not
  // assumed (硬规则 4 推论四): if the bound ever rose past the declaration, this AC would go vacuous.
  const declared = { value: "200G", source: "env" };
  assert.ok(200 * GIB > AC_PROJECT_BLIND_BYTES, "the fixture declaration really is above the project-blind upper bound");
  const guard = suiteHostGuard({ effectiveTotalMemBytes: AC_TOTAL_BYTES, declared, siblingScopeCount: AC_SIBLING_SCOPES });
  assert.equal(guard.rule, "project-blind", "the guard is still selected by provenance — it did not become the split");

  const decision = suiteMemoryMax({ effectiveTotalMemBytes: AC_TOTAL_BYTES, declared, hostGuard: guard });
  assert.equal(decision.bound, "host-guard", "an above-host declaration is the host-guard case");
  assert.equal(decision.memoryMax, String(AC_PROJECT_BLIND_BYTES), "the PROJECT-BLIND bound applies (⛔ not the 26 GiB split)");
  assert.equal(Number(decision.memoryMax), decision.hostGuardBytes, "the applied ceiling IS the guardrail it was clamped to");
  assert.ok(typeof decision.reason === "string" && decision.reason.length > 0, "⛔ a bare clamp with no reason is not evidence");
  assert.match(decision.reason, /exceeds the host-relative guardrail/, "the clamp says what happened");
  assert.match(decision.reason, /guard rule: project-blind/, "…and NAMES the rule that produced the upper bound");
});

test("AC1 (production wiring) — resolveSuiteMemoryMax routes a DECLARED ceiling through the project-blind guard", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-declared-guard-"));
  const saved = process.env.QUAY_SUITE_MEMORY_MAX;
  process.env.QUAY_SUITE_MEMORY_MAX = "32G";
  try {
    const resolved = resolveSuiteMemoryMax(dir);
    assert.equal(resolved.declared, "32G", "the declaration reached the resolver (the knob is the mechanism)");
    assert.equal(resolved.declaredSource, "env", "…and is labelled as a declaration, not as the default");
    // N-INDEPENDENT oracle: the project-blind value does not depend on the sibling-scope count, so this
    // assertion is stable even if a scope appears/disappears between the resolver's read and this one.
    const projectBlind = Number(defaultScopeMemoryMax(readEffectiveTotalMemBytes(), SCOPE_ENVELOPE_HOST_FRACTION));
    assert.equal(resolved.hostGuardBytes, projectBlind, "the guardrail IS the project-blind value ⇒ the wiring is real");
    const split = sharedHostCeilingBytes(readEffectiveTotalMemBytes(), listSharedHostScopes().count);
    if (split !== projectBlind) {
      assert.notEqual(resolved.hostGuardBytes, split, "⛔ and NOT the multi-scope split (this host can tell them apart)");
    }
    // The applied ceiling follows the declaration, bounded by whichever guard THIS host derives.
    assert.equal(Number(resolved.memoryMax), Math.min(DECLARED_32G, projectBlind));
    assert.equal(resolved.bound, DECLARED_32G <= projectBlind ? "declared" : "host-guard");
  } finally {
    if (saved === undefined) delete process.env.QUAY_SUITE_MEMORY_MAX;
    else process.env.QUAY_SUITE_MEMORY_MAX = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AC2 (production wiring, negative control) — an UNDECLARED ceiling still goes through the multi-scope split", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-default-guard-"));
  const saved = process.env.QUAY_SUITE_MEMORY_MAX;
  delete process.env.QUAY_SUITE_MEMORY_MAX;
  try {
    const total = readEffectiveTotalMemBytes();
    const nBefore = listSharedHostScopes().count;
    const resolved = resolveSuiteMemoryMax(dir);
    const nAfter = listSharedHostScopes().count;
    assert.equal(resolved.declaredSource, "default", "no declaration ⇒ the default is in play");
    assert.equal(resolved.declared, SUITE_MEMORY_MAX_DEFAULT);
    const declaredBytes = parseSystemdBytesToBytes(resolved.declared);
    assert.notEqual(declaredBytes, null, "the default declaration must parse before applying a host guard");
    const expectedMemoryMax = Math.min(declaredBytes, resolved.hostGuardBytes);
    assert.equal(resolved.memoryMax, String(expectedMemoryMax), "the default applies unless this host's guardrail is tighter");
    assert.equal(resolved.bound, declaredBytes <= resolved.hostGuardBytes ? "declared" : "host-guard");
    assert.ok(
      resolved.hostGuardBytes <= Number(defaultScopeMemoryMax(total, SCOPE_ENVELOPE_HOST_FRACTION)),
      "a non-declared ceiling is never guarded more loosely than the project-blind fraction",
    );
    if (nBefore !== null && nBefore === nAfter) {
      // The split is stable across the resolver's read ⇒ assert the exact rule that produced the guard.
      assert.equal(resolved.hostGuardBytes, sharedHostCeilingBytes(total, nBefore), "the DEFAULT path still goes through the split");
    }
  } finally {
    if (saved === undefined) delete process.env.QUAY_SUITE_MEMORY_MAX;
    else process.env.QUAY_SUITE_MEMORY_MAX = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── gap-suite-memory-policy-provenance-0-5-comment-drift ────────────────────────────────────────
// The three PROVENANCE paths the guardrail can take, each pinned separately (硬规则 3b — 「按规则不适用」
// 与「读不出来」与「算出来就是它」不得共用一个取值):
//   (a) EXPLICIT declaration  ⇒ rule=project-blind, the split was NOT applied (splitBytes null by rule)
//   (b) DEFAULT declaration   ⇒ rule=shared-host-split, the split WAS evaluated
//   (c) sibling count null    ⇒ rule=shared-host-split, the count was NOT evaluated (⛔ not 0)
// Boundary readings: 8 GiB and 32 GiB effective totals with 25 siblings, deterministic on any host.

const PROV_GIB = 1024 ** 3;

test("PROVENANCE (a) — an EXPLICIT declaration names the project-blind rule and records the split as NOT APPLIED", () => {
  const effective = 32 * PROV_GIB;
  const declared = { value: "32G", source: "env" };
  const guard = suiteHostGuard({ effectiveTotalMemBytes: effective, declared, siblingScopeCount: 25 });
  assert.equal(guard.rule, "project-blind");
  assert.equal(guard.provenance.effectiveTotalMemBytes, effective, "the effective total that entered the derivation");
  assert.equal(guard.provenance.projectBlindBytes, 16 * PROV_GIB, "0.5 × 32 GiB");
  assert.equal(guard.provenance.siblingScopeCount, 25, "the count is still RECORDED (it is a reading), even though this rule ignores it");
  assert.equal(guard.provenance.splitBytes, null, "the split was NOT applied ⇒ its own null, ⛔ not 0 and ⛔ not a computed number");
  assert.equal(guard.provenance.candidateBytes, null, "no candidate was formed");
  assert.equal(guard.provenance.chosenBytes, 16 * PROV_GIB, "the chosen guardrail IS the project-blind value");
  assert.equal(guard.provenance.bindingTerm, "project-blind");
  assert.match(guard.provenance.reason, /not applied/, "the null split says WHY it is null (rule, not a failed reading)");
  assert.equal(guard.hostGuardBytes, guard.provenance.chosenBytes, "the guardrail and its provenance cannot disagree");
});

test("PROVENANCE (b) — the DEFAULT declaration (8 GiB × 25 siblings) evaluates the split and still names project-blind as the binder", () => {
  const effective = 8 * PROV_GIB;
  const declared = { value: SUITE_MEMORY_MAX_DEFAULT, source: "default" };
  const guard = suiteHostGuard({ effectiveTotalMemBytes: effective, declared, siblingScopeCount: 25 });
  assert.equal(guard.rule, "shared-host-split", "the project-blind default keeps the split rule");
  assert.equal(guard.provenance.siblingScopeCount, 25);
  assert.equal(guard.provenance.splitBytes, Math.floor(effective / 26), "≈315 MiB — a real split value was computed");
  assert.equal(guard.provenance.floorBytes, SHARED_HOST_MIN_CEILING_BYTES, "the absolute floor is recorded next to it");
  assert.equal(guard.provenance.candidateBytes, SHARED_HOST_MIN_CEILING_BYTES, "max(split, floor) = the floor");
  assert.equal(guard.provenance.chosenBytes, 4 * PROV_GIB, "min(project-blind 4 GiB, 26 GiB) = 4 GiB");
  assert.equal(guard.provenance.bindingTerm, "project-blind", "⇒ the ancestor-derived project-blind value is the binder, ⛔ not the split");
  assert.equal(guard.hostGuardBytes, 4 * PROV_GIB);
  // The applied ceiling: the 16G default is ABOVE this host's guardrail, so the guard binds (named).
  const decision = suiteMemoryMax({ effectiveTotalMemBytes: effective, declared, hostGuard: guard });
  assert.equal(decision.memoryMax, String(4 * PROV_GIB));
  assert.equal(decision.bound, "host-guard");
  assert.match(decision.reason, /guard rule: shared-host-split/, "the clamp NAMES the rule that produced the bound");
});

test("PROVENANCE (c) — a NULL sibling count is not-evaluated, and the evidence keeps it distinct from 0 siblings", () => {
  const effective = 8 * PROV_GIB;
  const declared = { value: SUITE_MEMORY_MAX_DEFAULT, source: "default" };
  const unknown = suiteHostGuard({ effectiveTotalMemBytes: effective, declared, siblingScopeCount: null });
  const zero = suiteHostGuard({ effectiveTotalMemBytes: effective, declared, siblingScopeCount: 0 });
  assert.equal(unknown.provenance.siblingScopeCount, null, "null stays null (⛔ 缺值 ≠ 0)");
  assert.equal(unknown.provenance.splitBytes, null);
  assert.equal(unknown.provenance.candidateBytes, null);
  assert.match(unknown.provenance.reason, /NOT evaluated/, "a NAMED unknown, ⛔ not a silent fallback");
  assert.equal(unknown.provenance.chosenBytes, unknown.provenance.projectBlindBytes, "the fallback ceiling is the project-blind value");
  // …and the zero-sibling arm is a REAL derivation with real addends.
  assert.equal(zero.provenance.siblingScopeCount, 0);
  assert.equal(zero.provenance.splitBytes, effective, "host/(0+1) = the whole effective total");
  assert.equal(zero.provenance.bindingTerm, "project-blind");
  // The two arms are byte-identical here — precisely why the record must not be a bare byte count.
  assert.equal(unknown.provenance.chosenBytes, zero.provenance.chosenBytes, "same ceiling, different provenance");
  assert.notEqual(unknown.provenance.splitBytes, zero.provenance.splitBytes, "…and the provenance tells them apart");
});

test("PROVENANCE (production wiring) — resolveSuiteMemoryMax carries hostGuardRule + guardProvenance from the REAL resolution", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fsr-policy-provenance-"));
  const saved = process.env.QUAY_SUITE_MEMORY_MAX;
  delete process.env.QUAY_SUITE_MEMORY_MAX;
  try {
    const total = readEffectiveTotalMemBytes();
    const nBefore = listSharedHostScopes().count;
    const policy = resolveSuiteMemoryMax(dir);
    const nAfter = listSharedHostScopes().count;
    assert.equal(policy.hostGuardRule, "shared-host-split", "no declaration ⇒ the split rule selected the guardrail");
    assert.equal(policy.guardProvenance.effectiveTotalMemBytes, total, "the recorded effective total is the direct reading");
    assert.equal(
      policy.guardProvenance.projectBlindBytes,
      Number(defaultScopeMemoryMax(total, SCOPE_ENVELOPE_HOST_FRACTION)),
      "the recorded project-blind addend IS the shared pure derivation",
    );
    assert.equal(policy.guardProvenance.floorBytes, SHARED_HOST_MIN_CEILING_BYTES, "the absolute floor rides along");
    assert.equal(policy.guardProvenance.chosenBytes, policy.hostGuardBytes, "the provenance's chosen value is the policy's guardrail (⛔ no second number)");
    if (nBefore !== null && nBefore === nAfter) {
      // Stable across the resolver's own read ⇒ pin the exact addends it must have used.
      assert.equal(policy.guardProvenance.siblingScopeCount, nBefore);
      assert.equal(policy.guardProvenance.splitBytes, Math.floor(total / (nBefore + 1)));
      assert.equal(policy.guardProvenance.candidateBytes, Math.max(Math.floor(total / (nBefore + 1)), SHARED_HOST_MIN_CEILING_BYTES));
    } else {
      // The count moved between the two reads ⇒ only the "not fabricated" contract is assertable.
      assert.equal(
        policy.guardProvenance.siblingScopeCount === null || typeof policy.guardProvenance.siblingScopeCount === "number",
        true,
        "the count is a real reading or the explicit null",
      );
    }
    assert.equal(typeof policy.guardProvenance.reason === "string" || policy.guardProvenance.reason === null, true);
  } finally {
    if (saved === undefined) delete process.env.QUAY_SUITE_MEMORY_MAX;
    else process.env.QUAY_SUITE_MEMORY_MAX = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
