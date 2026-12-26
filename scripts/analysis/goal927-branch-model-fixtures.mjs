#!/usr/bin/env node
// goal927-branch-model-fixtures.mjs — the ISOLATED GIT FIXTURE HARNESS for GOAL-927 / T0.
//
// ── WHAT THIS FILE IS ─────────────────────────────────────────────────────────────────────────────
// It builds REAL git repositories in a throwaway temp directory and reads their state with raw `git`
// commands only. It owns two things the acceptance meter must not improvise:
//   ① the FROZEN MATRIX (which scenarios each of the five arms judges), as pure serializable data so
//      a different root can recompute it and a `--check` can detect that the matrix changed;
//   ② the INDEPENDENT predicate (`expectedModelState`) — the complete Git branch model, computed from
//      raw Git facts, NEVER from the product's own verdict. The meter compares the product's verdict
//      against THIS, which is what makes the instrument falsifiable instead of an echo.
//
// ── THE COMPLETE MODEL (frozen here; consumers must not re-invent it) ─────────────────────────────
// satisfied ⟺ ALL of:
//   · `refs/heads/develop` resolves to a commit (the landing baseline exists as a LOCAL ref);
//   · HEAD is on a NAMED local branch whose ref resolves to a commit;
//   · that branch is distinct from `develop`;
//   · `develop` contains the project's independently-resolved DEFAULT branch (the existing
//     compatibility predicate — a foreign `develop` is not a landing baseline);
//   · the checked-out branch is RELATED to `develop` (a merge base exists) and is NOT BEHIND it.
// Everything else is a NAMED non-satisfied state; `known-unestablished` (we measured, it is not
// established) and `unreadable` (we could not measure) are DIFFERENT values (hard rule 3b).
//
// ── WHAT IT MUST NOT DO ──────────────────────────────────────────────────────────────────────────
// ⛔ Touch the workspace repo, its refs, index or worktree. Every repo lives under `os.tmpdir()`.
// ⛔ Use the product's own resolver to decide the default branch (that would make the check an echo).
// ⛔ Fail a scenario because a fixture could not be BUILT — that is an instrument error and the caller
//    reports it as `not-evaluated`, never as a product red.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** The workspace checkout this harness lives in (scripts/analysis → repo root). Used to locate the
 *  product CLI / kernel / prebuilt bundle — NEVER as a write target. */
export const REPO_ROOT = path.resolve(__dirname, "..", "..");

export const FROZEN_MATRIX_VERSION = "goal927-frozen-matrix/v1";

/** The five arms, in the order the Goal criterion names them. `--arm` accepts exactly these. */
export const ARMS = Object.freeze(["invariant", "init", "activation", "admission", "shipped"]);

/** The complete-model vocabulary. Product verdicts are normalized into this set; a product that
 *  emits anything else is `invalid-output` (a named failure, never a pass). */
export const MODEL_STATES = Object.freeze(["satisfied", "known-unestablished", "unreadable", "not-applicable"]);

// ── canonical serialization / hashing ────────────────────────────────────────────────────────────

/** Stable JSON: object keys sorted, so a hash does not depend on insertion order. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

export function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

export function fileSha256(file) {
  return sha256Hex(fs.readFileSync(file));
}

// ── the frozen matrix ─────────────────────────────────────────────────────────────────────────────
//
// A scenario is DATA, not a function: `setup` is a recipe of steps the builder executes, `probe`
// names the real product surface the arm invokes, `expect` is the independent criterion.
//
// control ∈ {"positive", "negative", "boundary", "unreadable"}:
//   positive  — the complete model HOLDS and the product/mechanism must accept it (sensitivity).
//   negative  — a specific defect; the product/mechanism must NOT report success.
//   boundary  — a legitimate-but-unusual shape that must still be accepted.
//   unreadable— the state cannot be measured; it must stay distinct from both satisfied and
//               known-unestablished.

const INVARIANT_SCENARIOS = [
  {
    id: "unborn-master",
    arm: "invariant",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "no-commits" },
    setup: [["git-init", "master"]],
  },
  {
    id: "unborn-main",
    arm: "invariant",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "no-commits" },
    setup: [["git-init", "main"]],
  },
  {
    id: "unborn-develop",
    arm: "invariant",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "no-commits" },
    setup: [["git-init", "develop"]],
  },
  {
    id: "missing-baseline",
    arm: "invariant",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "missing-baseline" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "one commit on main, no develop\n" }],
      ["commit", { message: "c0" }],
    ],
  },
  {
    id: "checkout-on-baseline",
    arm: "invariant",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "checkout-on-baseline" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "develop"]],
    ],
  },
  {
    id: "detached-head",
    arm: "invariant",
    control: "unreadable",
    expect: { modelState: "unreadable", reason: "detached-head" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "--detach", "HEAD"]],
    ],
  },
  {
    id: "not-a-repo",
    arm: "invariant",
    control: "unreadable",
    expect: { modelState: "not-applicable", reason: "not-a-git-worktree" },
    setup: [["plain-dir", true]],
  },
  {
    id: "corrupt-head",
    arm: "invariant",
    control: "unreadable",
    expect: { modelState: "unreadable", reason: "git-unreadable" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "-b", "author"]],
      ["corrupt-head", true],
    ],
  },
  {
    id: "positive-default-name",
    arm: "invariant",
    control: "positive",
    expect: { modelState: "satisfied" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "-b", "author"]],
    ],
  },
  {
    id: "positive-custom-name",
    arm: "invariant",
    control: "positive",
    expect: { modelState: "satisfied" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "-b", "work"]],
    ],
  },
  {
    id: "positive-retained-branch",
    arm: "invariant",
    control: "boundary",
    expect: { modelState: "satisfied" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "-b", "release-x"]],
      ["write", { "release.txt": "ahead of develop, unrelated name\n" }],
      ["commit", { message: "c1" }],
    ],
  },
  {
    id: "unrelated-checkout",
    arm: "invariant",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "unrelated-checkout" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["orphan", { branch: "orphan", message: "orphan-root" }],
    ],
  },
  {
    id: "behind-checkout",
    arm: "invariant",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "behind" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "-b", "author"]],
      ["git", ["checkout", "develop"]],
      ["write", { "develop.txt": "develop moved ahead\n" }],
      ["commit", { message: "c1-on-develop" }],
      ["git", ["checkout", "author"]],
    ],
  },
  {
    id: "divergent-baseline",
    arm: "invariant",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "baseline-divergent" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["orphan", { branch: "develop", message: "develop-foreign-root" }],
      ["git", ["checkout", "-b", "author"]],
    ],
  },
];

const INIT_SCENARIOS = [
  {
    id: "init-authorized-first-commit",
    arm: "init",
    control: "positive",
    expect: { modelState: "satisfied", exit: "zero" },
    setup: [["git-init", "main"]],
    probe: {
      kind: "cli-quay",
      argv: ["init", "--root", "<root>", "--test-command", "true", "--doc-branch-name", "author", "--auto-commit-config"],
    },
  },
  {
    id: "init-unauthorized-first-commit",
    arm: "init",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "no-commits", exit: "nonzero", noFirstCommit: true },
    setup: [["git-init", "main"]],
    probe: {
      kind: "cli-quay",
      argv: ["init", "--root", "<root>", "--test-command", "true", "--doc-branch-name", "author"],
    },
  },
  {
    id: "init-valid-config-rerun",
    arm: "init",
    control: "positive",
    expect: { modelState: "satisfied", exit: "zero" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["cli-quay", ["init", "--root", "<root>", "--test-command", "true", "--doc-branch-name", "author", "--auto-commit-config"]],
    ],
    probe: {
      kind: "cli-quay",
      argv: ["init", "--root", "<root>", "--test-command", "true", "--doc-branch-name", "author"],
    },
  },
  {
    id: "init-branch-model-only",
    arm: "init",
    control: "positive",
    expect: { modelState: "satisfied", exit: "zero" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
    ],
    probe: {
      kind: "cli-quay",
      argv: ["init", "--root", "<root>", "--branch-model-only", "--doc-branch-name", "author", "--adopt-branch-model"],
    },
  },
];

// ── the activation arm: EVERY reachable execution-activation entry ──────────────────────────────
//
// `probe.kind` names the REAL entry the arm drives:
//   driver-start           `quay driver start --kind promotion`            (CLI)
//   driver-resume          `quay driver resume --kind worker`              (CLI, real halt→unhalt)
//   driver-restart         `quay driver restart --kind promotion`          (CLI, over a LIVE instance)
//   control-plane-resume   `quay serve` + MCP `halt {halted:false}`        (MCP/Web host)
//
// `expect.activation` is the entry-specific outcome:
//   refuse | spawn                          (driver-start)
//   resume-refused | resume-allowed         (driver-resume)
//   restart-refused-keeps-instance | restart-allowed (driver-restart; needs `preStart` + `break`)
//   cp-refused | cp-allowed                 (control-plane-resume)
//
// ⛔ `preStart`/`break` exist because "a refused restart did not take down the instance" is only
// observable on a fixture that was HEALTHY when the instance came up and is broken at probe time. A
// one-phase fixture cannot express it, and asserting it against a never-started instance would be
// vacuously true (硬规则 4).
const HALTED_WORKER_CONTROL = JSON.stringify({
  schemaVersion: 1,
  halted: true,
  halted_by: "fixture",
  halted_at: "2026-01-01T00:00:00Z",
  preference: {},
  forced: [],
  relax_halted: false,
});
const HALT_WRITE = ["write", { ".quay/worker-control.json": HALTED_WORKER_CONTROL }];

const SATISFIED_SETUP = [
  ["git-init", "main"],
  ["write", { "README.md": "c0\n" }],
  ["commit", { message: "c0" }],
  ["git", ["branch", "develop"]],
  ["git", ["checkout", "-b", "author"]],
];

const ACTIVATION_SCENARIOS = [
  {
    id: "act-unestablished-unborn",
    arm: "activation",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "no-commits", activation: "refuse" },
    setup: [["git-init", "main"], ["workspace-scaffold", true]],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    id: "act-unreadable-detached",
    arm: "activation",
    control: "unreadable",
    expect: { modelState: "unreadable", reason: "detached-head", activation: "refuse" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "--detach", "HEAD"]],
      ["workspace-scaffold", true],
    ],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    id: "act-valid-model",
    arm: "activation",
    control: "positive",
    expect: { modelState: "satisfied", activation: "spawn", exit: "zero" },
    setup: [...SATISFIED_SETUP, ["workspace-scaffold", true]],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    // AC2's "missing baseline" arm: a real repo with a commit and a distinct checkout, but no
    // `develop` — the state the NARROW invariant reported as `satisfied`.
    id: "act-start-missing-baseline",
    arm: "activation",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "missing-baseline", activation: "refuse" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["checkout", "-b", "author"]],
      ["workspace-scaffold", true],
    ],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    // AC3's positive repair arm: the checkout sits ON `develop`; the ONE same-commit primitive
    // establishes the doc branch, and the meter requires the POST-run model to be independently
    // re-measured as satisfied before the entry is allowed to have spawned.
    id: "act-start-on-baseline-repaired",
    arm: "activation",
    control: "boundary",
    expect: { modelState: "known-unestablished", reason: "checkout-on-baseline", activation: "spawn", postModelState: "satisfied", sameTree: true },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "develop"]],
      ["workspace-scaffold", true],
    ],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "8"] },
  },
  {
    // AC2's "legal custom / existing non-develop branch" positive control: the doc branch is named
    // `work` and is not `develop` — the verdict is decided by STRUCTURE, never by the name.
    id: "act-start-custom-name",
    arm: "activation",
    control: "positive",
    expect: { modelState: "satisfied", activation: "spawn", exit: "zero" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "-b", "work"]],
      ["workspace-scaffold", true],
    ],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    // AC2's "non-Git / not-applicable is its OWN classification" arm: admitted, but never as
    // "satisfied" (the report names the state, so the two allows stay distinguishable).
    id: "act-start-not-applicable",
    arm: "activation",
    control: "boundary",
    expect: { modelState: "not-applicable", activation: "spawn", exit: "zero" },
    setup: [["plain-dir", true], ["workspace-scaffold", true]],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    id: "act-start-unrelated-checkout",
    arm: "activation",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "unrelated-checkout", activation: "refuse" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["orphan", { branch: "author", message: "foreign root" }],
      ["workspace-scaffold", true],
    ],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    id: "act-start-behind",
    arm: "activation",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "behind", activation: "refuse" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "develop"]],
      ["write", { "d.txt": "d\n" }],
      ["commit", { message: "c1 on develop" }],
      ["git", ["checkout", "-b", "author", "main"]],
      ["workspace-scaffold", true],
    ],
    probe: { kind: "driver-start", argv: ["driver", "start", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    // CLI resume, refused arm: the halt must survive the refusal BYTE-FOR-BYTE.
    id: "act-resume-missing-baseline",
    arm: "activation",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "missing-baseline", activation: "resume-refused" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["checkout", "-b", "author"]],
      ["workspace-scaffold", true],
      HALT_WRITE,
    ],
    probe: { kind: "driver-resume", argv: ["driver", "resume", "--kind", "worker", "--root", "<root>"], controlRel: ".quay/worker-control.json" },
  },
  {
    id: "act-resume-satisfied",
    arm: "activation",
    control: "positive",
    expect: { modelState: "satisfied", activation: "resume-allowed" },
    setup: [...SATISFIED_SETUP, ["workspace-scaffold", true], HALT_WRITE],
    probe: { kind: "driver-resume", argv: ["driver", "resume", "--kind", "worker", "--root", "<root>"], controlRel: ".quay/worker-control.json" },
  },
  {
    // AC4: a refused restart must NOT have stopped the already-live instance. The fixture is healthy
    // when the instance starts, then `break` removes `develop`.
    id: "act-restart-refused-keeps-instance",
    arm: "activation",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "missing-baseline", activation: "restart-refused-keeps-instance", runtimeWrites: true },
    setup: [...SATISFIED_SETUP, ["workspace-scaffold", true]],
    preStart: { kind: "promotion", confirmTimeout: "10" },
    break: [["git", ["branch", "-D", "develop"]]],
    probe: { kind: "driver-restart", argv: ["driver", "restart", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "4"] },
  },
  {
    id: "act-restart-satisfied",
    arm: "activation",
    control: "positive",
    expect: { modelState: "satisfied", activation: "restart-allowed", runtimeWrites: true },
    setup: [...SATISFIED_SETUP, ["workspace-scaffold", true]],
    preStart: { kind: "promotion", confirmTimeout: "10" },
    probe: { kind: "driver-restart", argv: ["driver", "restart", "--kind", "promotion", "--root", "<root>", "--confirm-timeout", "10"] },
  },
  {
    // The MCP/Web entry (`quay serve` hosts the control plane in-process; the tool call is the SAME
    // `halt {halted:false}` an operator/agent issues).
    id: "act-cp-missing-baseline",
    arm: "activation",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "missing-baseline", activation: "cp-refused" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["checkout", "-b", "author"]],
      ["workspace-scaffold", true],
      HALT_WRITE,
    ],
    probe: { kind: "control-plane-resume", tool: "halt", args: { halted: false, caller: "manager" }, controlRel: ".quay/worker-control.json" },
  },
  {
    id: "act-cp-on-baseline-repaired",
    arm: "activation",
    control: "boundary",
    expect: { modelState: "known-unestablished", reason: "checkout-on-baseline", activation: "cp-allowed", postModelState: "satisfied" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "develop"]],
      ["workspace-scaffold", true],
      HALT_WRITE,
    ],
    probe: { kind: "control-plane-resume", tool: "halt", args: { halted: false, caller: "manager" }, controlRel: ".quay/worker-control.json" },
  },
];

const ADMISSION_SCENARIOS = [
  {
    id: "adm-baseline-missing",
    arm: "admission",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "missing-baseline", promotion: "refuse" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["workspace-scaffold", true],
      ["fixture-task", true],
    ],
    probe: { kind: "promotion-once", taskId: "fixture-promotable" },
  },
  {
    id: "adm-checkout-on-baseline",
    arm: "admission",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "checkout-on-baseline", promotion: "refuse" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "develop"]],
      ["workspace-scaffold", true],
      ["fixture-task", true],
    ],
    probe: { kind: "promotion-once", taskId: "fixture-promotable" },
  },
  {
    id: "adm-valid-model",
    arm: "admission",
    control: "positive",
    expect: { modelState: "satisfied", promotion: "admit" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "-b", "author"]],
      ["workspace-scaffold", true],
      ["fixture-task", true],
    ],
    probe: { kind: "promotion-once", taskId: "fixture-promotable" },
  },
];

const SHIPPED_SCENARIOS = [
  {
    id: "ship-prebuilt-branch-model-only",
    arm: "shipped",
    control: "positive",
    expect: { modelState: "satisfied", exit: "zero" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
    ],
    probe: {
      kind: "prebuilt-cli",
      argv: ["init", "--root", "<root>", "--branch-model-only", "--doc-branch-name", "author", "--adopt-branch-model"],
    },
  },
  {
    id: "ship-prebuilt-doc-branch-check",
    arm: "shipped",
    control: "boundary",
    expect: { modelState: "satisfied", readOnly: true, exit: "zero" },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "-b", "author"]],
    ],
    probe: {
      kind: "prebuilt-cli",
      argv: ["init", "--root", "<root>", "--check-doc-branch", "--doc-branch-name", "author", "--json"],
    },
  },
  {
    id: "ship-prebuilt-doc-branch-violated",
    arm: "shipped",
    control: "negative",
    expect: { modelState: "known-unestablished", reason: "checkout-on-baseline", exit: "nonzero", readOnly: true },
    setup: [
      ["git-init", "main"],
      ["write", { "README.md": "c0\n" }],
      ["commit", { message: "c0" }],
      ["git", ["branch", "develop"]],
      ["git", ["checkout", "develop"]],
    ],
    probe: {
      kind: "prebuilt-cli",
      argv: ["init", "--root", "<root>", "--check-doc-branch", "--doc-branch-name", "author", "--json"],
    },
  },
];

/** The frozen matrix — the ONLY scenario list the meter may run. A `--check` recomputes its hash and
 *  rejects a report whose matrix does not match (a silently grown/shrunk matrix is a defect). */
export const SCENARIOS = Object.freeze({
  invariant: Object.freeze(INVARIANT_SCENARIOS),
  init: Object.freeze(INIT_SCENARIOS),
  activation: Object.freeze(ACTIVATION_SCENARIOS),
  admission: Object.freeze(ADMISSION_SCENARIOS),
  shipped: Object.freeze(SHIPPED_SCENARIOS),
});

/** Serialized frozen matrix (what reports pin and what `--check` re-derives). */
export function frozenMatrix() {
  return { version: FROZEN_MATRIX_VERSION, arms: SCENARIOS };
}

export function matrixSha256() {
  return sha256Hex(canonicalJson(frozenMatrix()));
}

export function scenariosFor(arm) {
  return SCENARIOS[arm] ?? null;
}

// ── git primitives (raw, read-only) ──────────────────────────────────────────────────────────────

const GIT_ENV = Object.freeze({
  GIT_AUTHOR_NAME: "goal927-fixture",
  GIT_AUTHOR_EMAIL: "goal927@example.invalid",
  GIT_COMMITTER_NAME: "goal927-fixture",
  GIT_COMMITTER_EMAIL: "goal927@example.invalid",
  GIT_AUTHOR_DATE: "2020-01-01T00:00:00 +0000",
  GIT_COMMITTER_DATE: "2020-01-01T00:00:00 +0000",
  GIT_TERMINAL_PROMPT: "0",
});

/** Run git and RETURN the outcome instead of throwing (a read failure is data the predicate must
 *  classify, never an exception that aborts the instrument). */
function gitRead(root, args, env = {}) {
  try {
    const stdout = execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      timeout: 15_000,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...GIT_ENV, GIT_CONFIG_NOSYSTEM: "1", ...env },
    });
    return { ok: true, status: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      ok: false,
      status: typeof err.status === "number" ? err.status : 1,
      stdout: typeof err.stdout === "string" ? err.stdout : "",
      stderr: typeof err.stderr === "string" ? err.stderr : String(err.message ?? err),
    };
  }
}

/** Run git in a BUILDER context (fixture construction only) and throw on failure. */
function gitMust(root, args) {
  const r = gitRead(root, args);
  if (!r.ok) throw new Error(`fixture git ${args.join(" ")} failed: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

function revParseCommit(root, ref) {
  const r = gitRead(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  return r.ok && r.stdout.trim() !== "" ? r.stdout.trim() : null;
}

function symbolicHead(root) {
  const r = gitRead(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return r.ok && r.stdout.trim() !== "" ? r.stdout.trim() : null;
}

function ancestor(root, a, b) {
  const r = gitRead(root, ["merge-base", "--is-ancestor", a, b]);
  if (r.status === 0) return true;
  if (r.status === 1) return false;
  return null;
}

function related(root, a, b) {
  const r = gitRead(root, ["merge-base", "--all", a, b]);
  // `merge-base` exits 1 (with no stderr) when the commits share NO ancestor — that is a MEASURED
  // "unrelated", not a failed read. Any other non-zero exit is a genuine read failure (null).
  if (r.status === 1 && r.stdout.trim() === "") return false;
  if (!r.ok) return null;
  return r.stdout.trim() !== "" ? true : false;
}

function revCount(root, a, b) {
  const r = gitRead(root, ["rev-list", "--count", `${a}..${b}`]);
  if (!r.ok) return null;
  const n = Number.parseInt(r.stdout.trim(), 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * The project's default branch resolved INDEPENDENTLY of the checked-out branch:
 * a remote-tracking origin/HEAD declaration first, then the conventional main/master pair.
 * ⛔ No "current branch" fallback: using HEAD to decide the default would let a foreign checkout
 * declare itself the mainline (the goalless shape `divergent-baseline` exists to catch).
 */
function resolveDefaultBranch(root) {
  const origin = gitRead(root, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (origin.ok && origin.stdout.trim() !== "") {
    return { name: origin.stdout.trim().replace(/^[^/]+\//, ""), source: "origin-head" };
  }
  const hasMain = revParseCommit(root, "main") !== null;
  const hasMaster = revParseCommit(root, "master") !== null;
  if (hasMain && !hasMaster) return { name: "main", source: "convention-main" };
  if (hasMaster && !hasMain) return { name: "master", source: "convention-master" };
  return { name: null, source: hasMain && hasMaster ? "ambiguous-main-and-master" : "absent" };
}

function listBranches(root) {
  const r = gitRead(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
  if (!r.ok) return [];
  return r.stdout.split("\n").map((s) => s.trim()).filter(Boolean).sort();
}

/**
 * Read the DIRECT Git facts at `root`. A field is `null` when the read FAILED, never when the value
 * is legitimately empty — callers must not collapse those (hard rule 6).
 */
export function gitFacts(root) {
  const inside = gitRead(root, ["rev-parse", "--is-inside-work-tree"]);
  const insideWorkTree = inside.ok && inside.stdout.trim() === "true";
  const facts = {
    root,
    insideWorkTree,
    gitError: insideWorkTree ? null : inside.stderr.trim() || null,
    hasGitDir: fs.existsSync(path.join(root, ".git")),
    headSymbolic: null,
    headSha: null,
    developSha: null,
    checkoutSha: null,
    branches: [],
    defaultBranch: null,
    defaultBranchSource: null,
    developContainsDefault: null,
    checkoutRelatedToDevelop: null,
    checkoutBehindDevelop: null,
    checkoutAheadDevelop: null,
    readErrors: [],
  };
  if (!insideWorkTree) return facts;

  facts.headSymbolic = symbolicHead(root);
  facts.headSha = revParseCommit(root, "HEAD");
  facts.developSha = revParseCommit(root, "refs/heads/develop");
  facts.branches = listBranches(root);
  if (facts.headSymbolic !== null) facts.checkoutSha = revParseCommit(root, `refs/heads/${facts.headSymbolic}`);

  const def = resolveDefaultBranch(root);
  facts.defaultBranch = def.name;
  facts.defaultBranchSource = def.source;

  if (facts.developSha !== null && facts.defaultBranch !== null) {
    const defSha = revParseCommit(root, facts.defaultBranch);
    facts.developContainsDefault = defSha === null ? null : ancestor(root, facts.defaultBranch, "refs/heads/develop");
  }
  if (facts.developSha !== null && facts.checkoutSha !== null) {
    facts.checkoutRelatedToDevelop = related(root, `refs/heads/${facts.headSymbolic}`, "refs/heads/develop");
    facts.checkoutBehindDevelop = revCount(root, `refs/heads/${facts.headSymbolic}`, "refs/heads/develop");
    facts.checkoutAheadDevelop = revCount(root, "refs/heads/develop", `refs/heads/${facts.headSymbolic}`);
  }
  return facts;
}

/**
 * THE INDEPENDENT PREDICATE. Returns `{modelState, reason, detail}` from raw facts only.
 * The rationale for each branch is in this file's header; every non-satisfied state is NAMED.
 */
export function expectedModelState(facts) {
  if (!facts.insideWorkTree) {
    if (facts.hasGitDir) {
      return { modelState: "unreadable", reason: "git-unreadable", detail: `git could not read the work tree: ${facts.gitError ?? "(no stderr)"}` };
    }
    return { modelState: "not-applicable", reason: "not-a-git-worktree", detail: "the path is not a git work tree — the branch model is not applicable" };
  }
  if (facts.headSymbolic === null) {
    return {
      modelState: "unreadable",
      reason: facts.headSha !== null ? "detached-head" : "head-unreadable",
      detail:
        facts.headSha !== null
          ? "HEAD is detached: the primary checkout is on no named branch, so the model cannot be established"
          : "HEAD names no branch and resolves to no commit — the checkout state is unreadable",
    };
  }
  if (facts.headSha === null || facts.checkoutSha === null) {
    return { modelState: "known-unestablished", reason: "no-commits", detail: `HEAD is on the unborn branch '${facts.headSymbolic}' — the repository has no commit yet` };
  }
  if (facts.developSha === null) {
    return { modelState: "known-unestablished", reason: "missing-baseline", detail: "refs/heads/develop does not resolve to a commit — there is no landing baseline" };
  }
  if (facts.headSymbolic === "develop") {
    return { modelState: "known-unestablished", reason: "checkout-on-baseline", detail: "the primary checkout is on the landing baseline 'develop' itself" };
  }
  if (facts.defaultBranch === null) {
    return { modelState: "known-unestablished", reason: "default-branch-unresolvable", detail: `the project's default branch could not be resolved (${facts.defaultBranchSource})` };
  }
  if (facts.developContainsDefault === null) {
    return { modelState: "unreadable", reason: "baseline-relationship-unreadable", detail: `could not decide whether '${facts.defaultBranch}' is an ancestor of 'develop'` };
  }
  if (facts.developContainsDefault !== true) {
    return { modelState: "known-unestablished", reason: "baseline-divergent", detail: `'develop' does not contain the project's default branch '${facts.defaultBranch}' — it is a foreign line` };
  }
  if (facts.checkoutRelatedToDevelop === null) {
    return { modelState: "unreadable", reason: "checkout-relationship-unreadable", detail: "could not decide whether the checked-out branch shares a merge base with 'develop'" };
  }
  if (facts.checkoutRelatedToDevelop !== true) {
    return { modelState: "known-unestablished", reason: "unrelated-checkout", detail: `the checked-out branch '${facts.headSymbolic}' shares no merge base with 'develop'` };
  }
  if (facts.checkoutBehindDevelop === null) {
    return { modelState: "unreadable", reason: "behind-state-unreadable", detail: "could not compute how far 'develop' is ahead of the checked-out branch" };
  }
  if (facts.checkoutBehindDevelop > 0) {
    return { modelState: "known-unestablished", reason: "behind", detail: `the checked-out branch '${facts.headSymbolic}' is ${facts.checkoutBehindDevelop} commit(s) behind 'develop'` };
  }
  return { modelState: "satisfied", reason: "complete-model", detail: `develop resolves, the primary checkout '${facts.headSymbolic}' is a distinct committed local branch, related to and not behind develop` };
}

// ── read-only snapshots ──────────────────────────────────────────────────────────────────────────

function walkFiles(root, dir = root, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name === ".git" || e.name === "node_modules") continue;
    const abs = path.join(dir, e.name);
    const rel = path.relative(root, abs);
    if (e.isSymbolicLink()) {
      out.push({ rel, kind: "link", target: fs.readlinkSync(abs) });
    } else if (e.isDirectory()) {
      walkFiles(root, abs, out);
    } else if (e.isFile()) {
      out.push({ rel, kind: "file", sha256: fileSha256(abs) });
    }
  }
  return out;
}

/** Everything the acceptance criterion says must not change: refs, HEAD, index bytes, worktree
 *  bytes. `git` is read directly (never the product) so a product that writes while claiming
 *  read-only is caught. */
export function snapshot(root) {
  const refs = gitRead(root, ["for-each-ref", "--format=%(refname) %(objectname)"]);
  const indexFile = path.join(root, ".git", "index");
  return {
    refs: refs.ok ? refs.stdout.split("\n").map((s) => s.trim()).filter(Boolean).sort() : null,
    headSymbolic: symbolicHead(root),
    headSha: revParseCommit(root, "HEAD"),
    indexSha256: fs.existsSync(indexFile) ? fileSha256(indexFile) : null,
    worktree: walkFiles(root),
    worktreeSha256: sha256Hex(canonicalJson(walkFiles(root))),
    treeSha: revParseCommit(root, "HEAD^{tree}") ?? null,
  };
}

/** Named differences between two snapshots (empty array = unchanged). Never a boolean. */
export function snapshotDiff(before, after) {
  const diffs = [];
  if (canonicalJson(before.refs) !== canonicalJson(after.refs)) diffs.push("refs");
  if (before.headSymbolic !== after.headSymbolic) diffs.push("HEAD-symbolic");
  if (before.headSha !== after.headSha) diffs.push("HEAD-sha");
  if (before.indexSha256 !== after.indexSha256) diffs.push("index-bytes");
  if (before.worktreeSha256 !== after.worktreeSha256) diffs.push("worktree-bytes");
  return diffs;
}

// ── fixture construction ────────────────────────────────────────────────────────────────────────

const FIXTURE_TASK_ID = "fixture-promotable";

/** The ONE promotable fixture task. Shape = contract (Proposal + Contract + AC + DoD) + self-touch
 *  in Touches, so the REAL promotion pipeline judges it eligible and the only obstacle under test is
 *  the branch model. */
export function fixtureTaskBody() {
  return `---
id: ${FIXTURE_TASK_ID}
title: Fixture promotable task
status: todo
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal

This fixture task exists to give the real promotion driver one promotable candidate in an isolated
acceptance fixture. It is intentionally small and self-contained so that a healthy branch model should
let the real promotion path flip its status from todo to ready in one round.

## Contract

The fixture must be discoverable by the real pool checker with all four shape artifacts present and
must not carry dependencies, so that its ONLY obstacle to promotion is the branch model state under
test. No product code is touched by this fixture.

## Acceptance Criteria

- [ ] The fixture task has a complete Contract artifact with more than forty non-whitespace characters.
- [ ] The fixture task has an Acceptance Criteria section with a runnable statement.

## Definition of Done

- [ ] The fixture task exists on disk with all four artifacts and is discoverable by the real pool checker.

## Touches

- tasks/${FIXTURE_TASK_ID}.md
`;
}

function minimalConfig() {
  return `providers:
  native:
    enabled: true
    path: "./packages/quay-native"
    tasks_dir: "./tasks"
    mcp_entry: ["node", "./bin/quay-native.ts", "mcp"]
    env:
      QUAY_NATIVE_TASKS_DIR: "./tasks"
`;
}

/** The CLI the fixture recipe may invoke during SETUP (real product entry, same one the meter uses). */
const QUAY_TS = path.join(REPO_ROOT, "packages/quay/bin/quay.ts");

function runQuaySetup(root, argv) {
  const resolved = argv.map((a) => (a === "<root>" ? root : a));
  const r = (() => {
    try {
      return {
        ok: true,
        stdout: execFileSync(process.execPath, ["--no-warnings", "--experimental-strip-types", QUAY_TS, ...resolved], {
          cwd: root,
          encoding: "utf8",
          timeout: 120_000,
          stdio: ["ignore", "pipe", "pipe"],
          env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
        }),
        stderr: "",
      };
    } catch (err) {
      return {
        ok: false,
        stdout: typeof err.stdout === "string" ? err.stdout : "",
        stderr: typeof err.stderr === "string" ? err.stderr : String(err.message ?? err),
      };
    }
  })();
  if (!r.ok) {
    throw new Error(`fixture setup CLI failed: quay ${resolved.join(" ")}\n${r.stderr.trim().slice(0, 800)}`);
  }
}

/**
 * Apply ONE fixture step list to `root`. Exported so a probe that needs a TWO-PHASE fixture (start
 * from a healthy state, then BREAK it, then probe the entry — the only way to observe "a refused
 * restart did not take down the live instance") can reuse the exact same step vocabulary instead of
 * growing a second interpreter.
 */
export function applySteps(root, steps) {
  for (const step of steps) {
    const [kind, arg] = step;
    if (kind === "plain-dir") continue;
    if (kind === "git-init") {
      gitMust(root, ["init", "-q"]);
      gitMust(root, ["symbolic-ref", "HEAD", `refs/heads/${arg}`]);
      continue;
    }
    if (kind === "write") {
      for (const [rel, content] of Object.entries(arg)) {
        const abs = path.join(root, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content);
      }
      continue;
    }
    if (kind === "commit") {
      gitMust(root, ["add", "-A"]);
      gitMust(root, ["commit", "-q", "--allow-empty", "-m", arg.message]);
      continue;
    }
    if (kind === "git") {
      gitMust(root, arg);
      continue;
    }
    if (kind === "orphan") {
      gitMust(root, ["checkout", "-q", "--orphan", arg.branch]);
      gitMust(root, ["commit", "-q", "--allow-empty", "-m", arg.message]);
      continue;
    }
    if (kind === "corrupt-head") {
      fs.writeFileSync(path.join(root, ".git", "HEAD"), "not a ref\n");
      continue;
    }
    if (kind === "config") {
      fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
      fs.writeFileSync(path.join(root, ".quay", "config.yml"), minimalConfig());
      continue;
    }
    if (kind === "workspace-scaffold") {
      fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
      fs.writeFileSync(path.join(root, ".quay", "config.yml"), minimalConfig());
      fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
      // The fixture consults the SAME code tree the meter reports on. A symlink (not a copy)
      // keeps the bytes identical, so the report's source hashes are the bytes actually executed.
      for (const dir of ["packages", "plugin"]) {
        const link = path.join(root, dir);
        if (!fs.existsSync(link)) fs.symlinkSync(path.join(REPO_ROOT, dir), link);
      }
      continue;
    }
    if (kind === "fixture-task") {
      fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
      fs.writeFileSync(path.join(root, "tasks", `${FIXTURE_TASK_ID}.md`), fixtureTaskBody());
      gitMust(root, ["add", "-A"]);
      gitMust(root, ["commit", "-q", "-m", "fixture-task"]);
      continue;
    }
    if (kind === "cli-quay") {
      runQuaySetup(root, arg);
      continue;
    }
    throw new Error(`unknown fixture step: ${kind}`);
  }
}

/**
 * Build one scenario's isolated repository.
 *
 * Returns `{root, home, cleanup, spec}`. ⛔ No throw on a *product* problem; a throw here means the
 * fixture could not be BUILT (instrument error), which the caller must report as `not-evaluated`.
 */
export function createScenario(spec) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `goal927-${spec.arm}-${spec.id}-`));
  const root = path.join(base, "repo");
  const home = path.join(base, "home");
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const cleanup = () => {
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      /* best-effort: the OS temp dir is the leak boundary */
    }
  };

  try {
    applySteps(root, spec.setup);
  } catch (err) {
    cleanup();
    throw err;
  }
  return { root, home, cleanup, spec };
}

// ── product-surface command helpers (shared by the meter and the self-test) ──────────────────────

export const FIXTURE_TASK = FIXTURE_TASK_ID;

/** Absolute path to this workspace's source CLI (strip-types entry). */
export const QUAY_CLI_TS = QUAY_TS;

/** Absolute path to the promotion driver kernel. */
export const PROMOTION_DRIVER_TS = path.join(REPO_ROOT, "plugin/scripts/promotion-driver.ts");

/** The in-tree prebuilt bundle the shipped arm consumes (⛔ never rebuilt by the meter).
 *  `GOAL927_PREBUILT_QUAY_JS` exists ONLY so the self-test can point at a missing artifact and prove
 *  that the missing-package path yields `not-evaluated`, never a pass. */
export const PREBUILT_QUAY_JS = path.join(REPO_ROOT, "plugin/vendor/quay/dist/quay.js");
