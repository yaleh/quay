// @test-group serial
// profiles-role-coverage-check.test.mjs —
// gap-quay-init-profiles-template-omits-every-role-the-drivers-request.
//
// The carrier `.quay/profiles.yml` is what `launchArgv(role, …)` resolves a driver's sub-session
// from, and a role it cannot resolve is a hard throw (profile-policy.ts resolveRole, fail-closed,
// no fallback) — so a carrier missing a requested role means that driver can NEVER dispatch. This
// file asserts on what a REAL init run produces into a real temp workspace, never on a template
// file: the defect this closes was a "fixed" carrier the init path never used.
//
// THE ENGINE IS THE WORKING-TREE SOURCE, NOT THE VENDORED BUNDLE (gap-meta-requestedroleset,
// 2026-12-20). `plugin/scripts/quay-init.sh` → `plugin/bin/quay` → `plugin/vendor/quay/dist/quay.js`,
// a GENERATED mirror that only the real build step refreshes; a test that spawns it measures the
// last build, not the tree (hard rule 4b — read the direct quantity). Measured: the authoritative
// checkout carried a Dec-16 bundle while `packages/quay/src/init.ts` gained the GOAL-923 batch
// roles on Dec 20 ⇒ this file reported FOUR role-coverage failures that existed only in the stale
// artifact, and AC-1013 could never clear there. The checker this file guards already runs
// `packages/quay/bin/quay.ts` (source) for exactly this reason; the witness now does the same.
// The shim chain keeps its own coverage (plugin/test/cold-start-skill.test.mjs,
// plugin/test/worktree-root-fs-check.test.mjs) — it is not dropped, only not measured twice.
//
// Every assertion carries a reachable red — case 2 deletes a role from the produced carrier and
// proves `launchArgv` then throws, so case 1's green cannot be constant.
//
// KNOWN-LOAD-SENSITIVE (same family as plugin/test/quay-init.test.mjs): each case spawns a real
// init subprocess tree, so the file is pinned to the concurrency-1 serial phase
// (gap-install-family-tests-rotate-flakes-under-full-suite).
//
// Run: scripts/test.sh plugin/test/profiles-role-coverage-check.test.mjs
//      node --test plugin/test/profiles-role-coverage-check.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launchArgv } from "../scripts/driver-runtime.ts";
import {
  singleModelInvariantViolations,
  literalRequestedRoleSet,
  requestedRoleSet,
} from "../scripts/profiles-role-coverage-check.ts";
import { readProfilesConfig } from "../scripts/profile-policy.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PLUGIN_ROOT, "..");
const QUAY_CLI = path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts");
const CHECKER = path.join(PLUGIN_ROOT, "scripts", "profiles-role-coverage-check.ts");
const SHIPPED_CARRIER = path.join(PLUGIN_ROOT, ".quay", "profiles.yml");

/** The profile roles the drivers ask for through `launchArgv` (grep -rn 'launchArgv("' plugin/scripts),
 *  PLUS the batch job roles whose call sites name a CONSTANT (packages/quay/src/core/profile-roles.ts)
 *  — GOAL-923 S1. The constant arm is what makes the last two visible to coverage at all. */
const REQUESTED_ROLES = ["fix-worker", "task-worker", "pool-judge", "selector", "meta-driver", "semantic-extractor", "report-synthesizer"];

/** GOAL-923 S1: the two batch job roles, and the profile they both inherit. */
const BATCH_JOB_ROLES = ["semantic-extractor", "report-synthesizer"];
const BATCH_PROFILE = "llm-default";

const _tmp = [];
function makeTmp() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "qprc-"));
  _tmp.push(d);
  return d;
}
after(() => {
  for (const d of _tmp) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* best-effort */
    }
  }
});

/** A real git workspace named <base>, i.e. one a third-party project would actually be. */
function makeWorkspace(base) {
  const root = path.join(makeTmp(), base);
  fs.mkdirSync(root, { recursive: true });
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(git("init", "-q", ".").status, 0, "git init must succeed");
  git("config", "user.email", "t@example.invalid");
  git("config", "user.name", "t");
  assert.equal(git("commit", "-q", "--allow-empty", "-m", "init").status, 0, "seed commit must succeed");
  return root;
}

/** Run the init ENGINE the working tree carries (`packages/quay/bin/quay.ts`, source) — the same
 *  entry plugin/bin/quay bundles for release, and the same one the checker spawns. Spawning the
 *  shell shim instead would measure `plugin/vendor/quay/dist` (a generated mirror), see the header. */
function runInit(root) {
  return spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-strip-types",
      QUAY_CLI,
      "init",
      "--root", root,
      "--plugin-root", PLUGIN_ROOT,
      "--test-command", "true",
    ],
    { encoding: "utf8", timeout: 180_000 },
  );
}

/** Parse the role keys + session names of a carrier (python3+yaml, the same reader quay-launch.sh uses). */
function readCarrier(file) {
  const r = spawnSync(
    "python3",
    [
      "-c",
      "import sys,yaml,json;d=yaml.safe_load(open(sys.argv[1])) or {};" +
        "print(json.dumps({k:(v or {}).get('name') for k,v in (d.get('roles') or {}).items()}))",
      file,
    ],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 0, `carrier must parse as YAML: ${file}\n${r.stderr}`);
  return JSON.parse(r.stdout);
}

/** A workspace initialised by the real entry, with its carrier path. */
function initialised(name) {
  const root = makeWorkspace(name);
  const r = runInit(root);
  assert.equal(r.status, 0, `quay-init must succeed in ${root}\n${r.stdout}\n${r.stderr}`);
  const carrier = path.join(root, ".quay", "profiles.yml");
  assert.ok(fs.existsSync(carrier), `quay-init must lay down ${carrier}`);
  return { root, carrier, log: r.stdout };
}

/** Remove a role block from a carrier, preserving everything else (the reachable-red fixture). */
function dropRole(carrier, role) {
  const lines = fs.readFileSync(carrier, "utf8").split("\n");
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (line === `  ${role}:`) {
      skipping = true;
      continue;
    }
    if (skipping) {
      if (line.startsWith("  ") && line.endsWith(":") && !line.startsWith("    ")) skipping = false;
      else continue;
    }
    out.push(line);
  }
  fs.writeFileSync(carrier, out.join("\n"));
}

/**
 * Remove a role's three template lines from a COPY of the carrier SEAM
 * (`packages/quay/src/init/profiles-carrier.ts` — the shipped template's home since
 * gap-routine-architecture-analysis-init-ts-profiles-carrier-seam-3543-lines; it used to live in
 * `src/init.ts`). This is the reachable-red fixture for the OTHER template. Self-checking: the three
 * lines must sit exactly where the template shape says, so a template reshape makes this fixture
 * fail loudly instead of silently mutating nothing.
 */
function dropInitTemplateRole(file, role) {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const key = `  "  ${role}:",`;
  const i = lines.indexOf(key);
  assert.ok(i > 0, `fixture precondition: the init template must declare "${role}"`);
  assert.equal(lines[i + 1], `  "    profile: ${BATCH_PROFILE}",`, `fixture: ${role}'s template line 2`);
  assert.equal(lines[i + 2], `  "    name: quay-${role}",`, `fixture: ${role}'s template line 3`);
  lines.splice(i, 3);
  fs.writeFileSync(file, lines.join("\n"));
}

test("AC1 — a real quay-init covers every requested role, and launchArgv resolves each one", () => {
  const { root, carrier } = initialised("ac1-project");
  const roles = readCarrier(carrier);
  for (const role of REQUESTED_ROLES) {
    assert.ok(roles[role] !== undefined, `produced carrier must define the requested role "${role}" (has: ${Object.keys(roles).join(", ")})`);
  }
  for (const role of REQUESTED_ROLES) {
    let argv;
    assert.doesNotThrow(() => {
      argv = launchArgv(role, "", root);
    }, `launchArgv("${role}", "", <workspace>) must resolve`);
    const i = argv.indexOf("-n");
    assert.ok(i >= 0, `argv must carry -n for role "${role}": ${JSON.stringify(argv)}`);
    assert.ok(argv[i + 1] && argv[i + 1].length > 0, `the -n value for "${role}" must be non-empty`);
  }
});

test("AC1 negative control — launchArgv THROWS once the carrier loses that role (the red is reachable)", () => {
  const { root, carrier } = initialised("ac1-negative");
  const before = readCarrier(carrier);
  assert.ok(before["fix-worker"], "fixture precondition: fix-worker must be present before the mutation");
  dropRole(carrier, "fix-worker");
  assert.equal(readCarrier(carrier)["fix-worker"], undefined, "fixture: the role must actually be gone");
  assert.throws(
    () => launchArgv("fix-worker", "", root),
    /role not found/,
    "a carrier without the role must make launchArgv throw — otherwise AC1's green proves nothing",
  );
});

test("AC3 — the produced carrier does not ship the retired role `inner`", () => {
  const { carrier } = initialised("ac3-retired");
  const roles = readCarrier(carrier);
  assert.equal(roles["inner"], undefined, `the retired role must not be laid down (SPEC-tmux-retirement-2026-09-03); got ${JSON.stringify(roles)}`);
});

test("AC4 — two differently-named projects get different, project-derived session names", () => {
  const a = initialised("proj-alpha");
  const b = initialised("proj-beta");
  const namesA = readCarrier(a.carrier);
  const namesB = readCarrier(b.carrier);
  for (const role of ["manager", "task-worker"]) {
    assert.ok(namesA[role].startsWith("proj-alpha-"), `proj-alpha's ${role} name must derive from the project: ${namesA[role]}`);
    assert.ok(namesB[role].startsWith("proj-beta-"), `proj-beta's ${role} name must derive from the project: ${namesB[role]}`);
    assert.notEqual(namesA[role], namesB[role], `two projects must not share the ${role} session name`);
  }
  // ⛔ The literal `quay-` prefix is what made every third-party project collide with quay's OWN
  // sessions (SendMessage addresses peers by name ⇒ misrouting).
  for (const names of [namesA, namesB]) {
    for (const n of Object.values(names)) {
      assert.ok(!n.startsWith("quay-"), `no project may inherit quay's hardcoded session prefix: ${n}`);
    }
  }
});

test("carrier upgrade — a carrier the user already had keeps every byte and only GAINS the missing roles", () => {
  // GOAL-923 S5 changed this contract deliberately: an existing carrier is still never REPLACED by
  // the template (the user's launcher/model/env/comments are theirs), but it IS extended in place
  // with the batch-job profile + roles this quay version dispatches — create-if-absent alone left
  // every pre-GOAL-923 workspace unable to run those jobs. Both halves are asserted here: every
  // original line survives, AND the missing declarations appear with the project's own prefix.
  const root = makeWorkspace("user-owned");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const carrier = path.join(root, ".quay", "profiles.yml");
  const mine = "# MINE, hand-written\nversion: 1\nprofiles:\n  worker-default:\n    launcher: claude\n    model: null\n    bare: false\n    auth: key\nroles:\n  manager:\n    profile: worker-default\n    name: my-own-manager\n";
  fs.writeFileSync(carrier, mine);
  const r = runInit(root);
  assert.equal(r.status, 0, `quay-init must succeed\n${r.stdout}\n${r.stderr}`);
  const after = fs.readFileSync(carrier, "utf8");
  let cursor = 0;
  for (const line of mine.split("\n")) {
    const at = after.split("\n").indexOf(line, cursor);
    assert.notEqual(at, -1, `a PRE-EXISTING carrier belongs to the user — this line must survive: ${JSON.stringify(line)}`);
    cursor = at;
  }
  const roles = readCarrier(carrier);
  assert.equal(roles.manager, "my-own-manager", "the user's own role must be byte-identical");
  assert.equal(roles["semantic-extractor"], "my-own-semantic-extractor", "the added role derives its prefix from the carrier's own role names");
  assert.equal(roles["report-synthesizer"], "my-own-report-synthesizer");
});

test("the produced carrier is the shipped template, differing only by the role-name prefix", () => {
  const { carrier } = initialised("prefix-swap");
  const shipped = fs.readFileSync(SHIPPED_CARRIER, "utf8");
  const produced = fs.readFileSync(carrier, "utf8");
  const swap = (text, prefix) => text.replace(/^(\s*name:\s*)quay-/gm, `$1${prefix}-`);
  assert.equal(produced, swap(shipped, "prefix-swap"), "init must lay the shipped carrier down verbatim, with the project-derived names");
});

// ── the witness measures the working tree (gap-meta-requestedroleset) ─────────────────────────────
// The arm above is only as good as the engine that produced it. Spawning the retired shell shim
// reaches `plugin/vendor/quay/dist/quay.js`, a generated mirror refreshed only by the real build, so
// in any checkout whose bundle lags the source this file reports role-coverage failures that live in
// the ARTIFACT — and AC-1013 pins this file, so that red is un-clearable code-independently.
// Reachable red: mutate the source template (init.ts) without rebuilding ⇒ this arm goes red while
// the stale engine still satisfies the assertions above.
test("the witness measures the working tree — a real init's output equals what the SOURCE template generates now", async () => {
  const { generateProfilesContent } = await import("../../packages/quay/src/init.ts");
  const { carrier } = initialised("source-pin");
  const produced = fs.readFileSync(carrier, "utf8");
  assert.equal(
    produced,
    generateProfilesContent("source-pin"),
    "the carrier a real init produced must equal the SOURCE template's output — a mismatch means this witness is measuring a stale artifact (e.g. plugin/vendor/quay/dist), not the tree",
  );
});

// ── gap-single-session-single-model-invariant ──────────────────────────────────────────────────────
// A session's model has TWO config sources that can disagree: profile.model (--model) and the env
// keys ANTHROPIC_DEFAULT_{HAIKU,SONNET,OPUS}_MODEL (what Claude Code feeds subagents / default
// models). Disagreement = a mid-session silent model switch = prompt-cache prefix invalidation.
// The two legal shapes: all three DEFAULT_* absent (launcher wrapper carries the mapping — the
// claudecodeui shipped shape), or all three present and equal to model (self-consistent — the quay
// dev-tree shape). A partial/mismatched declaration is the defect; each arm below has a reachable red.

test("single-model invariant — all three DEFAULT_* equal to model is legal (quay dev-tree shape)", () => {
  const v = singleModelInvariantViolations("dev-tree:worker-default", "v4pro-anthropic", {
    ANTHROPIC_DEFAULT_HAIKU_MODEL: "v4pro-anthropic",
    ANTHROPIC_DEFAULT_SONNET_MODEL: "v4pro-anthropic",
    ANTHROPIC_DEFAULT_OPUS_MODEL: "v4pro-anthropic",
  });
  assert.deepEqual(v, [], "all three equal to model must pass the invariant");
});

test("single-model invariant — all three DEFAULT_* absent with a non-null model is legal (claudecodeui shipped shape)", () => {
  const v = singleModelInvariantViolations("shipped:worker-default", "v4.1flash", {});
  assert.deepEqual(v, [], "all three absent must pass the invariant even when the wrapper carries the model mapping");
});

test("single-model invariant — negative control: one DEFAULT_* != model must be flagged", () => {
  const v = singleModelInvariantViolations("synthetic:worker-default", "v4.1flash", {
    ANTHROPIC_DEFAULT_HAIKU_MODEL: "v4.1flash",
    ANTHROPIC_DEFAULT_SONNET_MODEL: "v4.1flash",
    ANTHROPIC_DEFAULT_OPUS_MODEL: "deepseek-v4-pro",
  });
  assert.ok(v.length > 0, "a mismatched DEFAULT_* must be a violation");
  assert.match(v.join("\n"), /DEFAULT_\* != model/, "the mismatch must name the mismatched key and value");
});

test("single-model invariant — negative control: a partial declaration (only OPUS) must be flagged", () => {
  const v = singleModelInvariantViolations("synthetic:worker-default", "v4.1flash", {
    ANTHROPIC_DEFAULT_OPUS_MODEL: "deepseek-v4-pro",
  });
  assert.ok(v.length > 0, "declaring some but not all three must be a violation");
  assert.match(v.join("\n"), /partial ANTHROPIC_DEFAULT_\*_MODEL declaration/, "the partial state must be named as such");
});

// ── GOAL-923 S1 — the batch job roles (semantic-extractor / report-synthesizer) ────────────────────
// Their call sites spell a CONSTANT (packages/quay/src/core/profile-roles.ts), not a `launchArgv("…")`
// literal, so the checker's literal scan cannot see them. The requested set is the scan UNION that
// constant list. Every arm below has a reachable red: the positive arms fail if either carrier loses a
// role, and the constant-visibility arm fails if the union stops consulting the constants.

test("GOAL-923 — a real init lays down both batch job roles, in BOTH carriers", () => {
  const { root, carrier } = initialised("batch-roles");
  const produced = readCarrier(carrier);
  const shipped = readCarrier(SHIPPED_CARRIER);
  for (const role of BATCH_JOB_ROLES) {
    assert.ok(
      produced[role] !== undefined,
      `the init-produced carrier must declare "${role}" (has: ${Object.keys(produced).join(", ")})`,
    );
    assert.equal(produced[role], `batch-roles-${role}`, `the produced session name must derive from the project, not a literal quay- prefix`);
    assert.ok(
      shipped[role] !== undefined,
      `the shipped carrier must declare "${role}" (has: ${Object.keys(shipped).join(", ")})`,
    );
  }
  // The produced carrier's role BODIES declare profile+name only — Phase 1 separates identity, it does
  // not widen what a batch job may do (no env / permissionMode / mcpBlacklist of its own).
  const cfg = readProfilesConfig(root);
  for (const role of BATCH_JOB_ROLES) {
    assert.deepEqual(Object.keys(cfg.roles[role]).sort(), ["name", "profile"], `role "${role}" must declare ONLY profile/name`);
    assert.equal(cfg.roles[role].profile, BATCH_PROFILE, `role "${role}" must inherit ${BATCH_PROFILE}`);
  }
  assert.ok(cfg.profiles[BATCH_PROFILE] !== undefined, `the produced carrier must define the ${BATCH_PROFILE} profile`);
});

test("GOAL-923 — llm-default mirrors worker-default in all three carriers (Phase 1 changes identity, not behaviour)", () => {
  // Phase 1's whole claim is "the model does not change". The three carriers a session can resolve
  // from are: the shipped template, the dev-tree root carrier (this workspace's runtime one), and a
  // real init's output. Pin the mirror in each — when the batch lane deliberately gets its own model,
  // update this assertion in the same commit, so the divergence is a decision rather than a drift.
  const carriers = [
    ["shipped", PLUGIN_ROOT],
    ["dev-tree", REPO_ROOT],
    ["init", null], // filled from a real init below
  ];
  const initRoot = initialised("batch-mirror").root;
  for (const [label, root] of carriers) {
    const cfg = readProfilesConfig(root ?? initRoot);
    assert.ok(cfg.profiles[BATCH_PROFILE] !== undefined, `${label}: carrier must define the ${BATCH_PROFILE} profile`);
    assert.ok(cfg.profiles["worker-default"] !== undefined, `${label}: carrier must define worker-default`);
    assert.deepEqual(
      cfg.profiles[BATCH_PROFILE],
      cfg.profiles["worker-default"],
      `${label}: ${BATCH_PROFILE} must mirror worker-default verbatim in Phase 1 (launcher/model/auth/env)`,
    );
  }
});

test("GOAL-923 — a constant-named role is requested even though no launchArgv literal names it", () => {
  const pluginRoot = path.join(makeTmp(), "constant-only-plugin");
  fs.mkdirSync(path.join(pluginRoot, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(pluginRoot, "scripts", "no-launch-site.ts"), "export const noop = 1;\n");
  const literal = literalRequestedRoleSet(pluginRoot);
  const union = requestedRoleSet(pluginRoot);
  for (const role of BATCH_JOB_ROLES) {
    // Negative control: if the literal scan already saw it, the union arm below would prove nothing.
    assert.equal(literal.has(role), false, `the literal scan alone must NOT see "${role}" (no launchArgv literal names it)`);
    assert.equal(union.has(role), true, `"${role}" must be in the requested set via packages/quay/src/core/profile-roles.ts`);
  }
});

// ── the INIT ENTRY's BEHAVIOR names the two batch job roles it guarantees,
//    gap-init-ts-names-both-batch-roles / gap-ac1024-role-carrier-criterion-address-binding ───────
// ORIGINAL (gap-init-ts-names-both-batch-roles): `const INIT_ENTRY = path.join(REPO_ROOT, …,
// "init.ts"); const entry = fs.readFileSync(INIT_ENTRY, "utf8"); entry.includes(role)` — a
// PATH-LITERAL read of the template's old home, which is precisely the form AC-1024 supersedes and
// `role-carrier-criterion-address-check.ts` reports. This arm now calls the ACCESSOR
// (`generateProfilesContent`) through the FACADE and asserts on its emitted template: the seam's
// location is no longer part of the reading, so moving the template again cannot red this arm while
// the capability holds (hard rule 4: the reading must survive the next seam move). Reachable red:
// delete either role from the template `generateProfilesContent` emits.
test("GOAL-923 — the init entry's emitted template names both batch job roles it guarantees", async () => {
  const { generateProfilesContent } = await import("../../packages/quay/src/init.ts");
  const emitted = generateProfilesContent("acme");
  for (const role of BATCH_JOB_ROLES) {
    assert.ok(
      emitted.includes(role),
      `the template generateProfilesContent emits must name "${role}": the entry guarantees it via upgradeProfilesCarrier`,
    );
  }
});

test("GOAL-923 — dropping either batch role's declaration reds the coverage checker", () => {
  // The checker asserts on a REAL init's output, so the fixture carries a copy of the Core CLI (the
  // init template must be mutable, which a symlink to `packages/` cannot offer) beside the shipped
  // carrier. The scratch root is a per-run mkdtemp (the file's existing `makeTmp` convention) and is
  // handed to the checker's children as TMPDIR, so their init workspace lands under it.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "qprc-scratch-"));
  _tmp.push(scratch);
  const fixture = path.join(scratch, "fixture");
  // The CARRIER SEAM holds the shipped template (moved out of `src/init.ts` by
  // gap-routine-architecture-analysis-init-ts-profiles-carrier-seam-3543-lines; `src/init.ts` now
  // re-exports it, so the fixture must mutate the module that DECLARES it).
  const SEAM_REL = path.join("packages", "quay", "src", "init", "profiles-carrier.ts");
  const initFile = path.join(fixture, SEAM_REL);
  fs.mkdirSync(path.join(fixture, "plugin", "scripts"), { recursive: true });
  fs.mkdirSync(path.join(fixture, "plugin", ".quay"), { recursive: true });
  fs.mkdirSync(path.join(fixture, "packages", "quay"), { recursive: true });
  for (const part of ["src", "bin"]) {
    fs.cpSync(path.join(REPO_ROOT, "packages", "quay", part), path.join(fixture, "packages", "quay", part), { recursive: true });
  }
  fs.copyFileSync(path.join(REPO_ROOT, "packages", "quay", "package.json"), path.join(fixture, "packages", "quay", "package.json"));
  fs.symlinkSync(fs.realpathSync(path.join(REPO_ROOT, "node_modules")), path.join(fixture, "node_modules"));
  const fixtureCarrier = path.join(fixture, "plugin", ".quay", "profiles.yml");
  // Read the two pristine sources ONCE, then write the fixture copies. (copyFileSync treats its FIRST
  // argument as the target in test-isolation-check's write detector, so naming a live `.quay/` source
  // there would be judged as a write into the live tree.)
  const shippedText = fs.readFileSync(SHIPPED_CARRIER, "utf8");
  const pristineInit = fs.readFileSync(path.join(REPO_ROOT, SEAM_REL), "utf8");
  const restore = () => {
    fs.writeFileSync(fixtureCarrier, shippedText);
    fs.writeFileSync(initFile, pristineInit);
  };
  const check = () =>
    spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", CHECKER, "--check", "--root", fixture], {
      encoding: "utf8",
      timeout: 300_000,
      env: { ...process.env, TMPDIR: scratch },
    }).status;

  restore();
  assert.equal(check(), 0, "positive control: the unmutated fixture must be GREEN, or the red arms below prove nothing");

  // arm 1 — the INIT TEMPLATE loses `semantic-extractor`: a real init no longer produces it.
  dropInitTemplateRole(initFile, "semantic-extractor");
  assert.equal(check(), 1, "an init template without semantic-extractor must go RED (the role is requested via the constant)");
  restore();

  // arm 2 — the SHIPPED CARRIER loses `report-synthesizer`: the two templates now disagree.
  dropRole(fixtureCarrier, "report-synthesizer");
  assert.equal(check(), 1, "a shipped carrier without report-synthesizer must go RED");
  restore();

  assert.equal(check(), 0, "restored fixture must be GREEN again — the reds above are caused by the mutation");
});

