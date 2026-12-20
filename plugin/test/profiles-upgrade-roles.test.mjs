// @test-group serial
// profiles-upgrade-roles.test.mjs — GOAL-923 S5 / AC-1018.
//
// THE DEFECT THIS PINS: `quay init` lays `.quay/profiles.yml` down CREATE-IF-ABSENT, so a workspace
// initialized before GOAL-923 never gains the batch-job roles. `launchArgv("semantic-extractor", …)`
// then throws (`profile-policy.ts#resolveRole`, fail-closed, no fallback to `worker-default`) and the
// batch jobs can never be dispatched there. The upgrade must add the missing role/profile WITHOUT
// touching the user's stack: the carrier is the operator's wiring (launcher wrapper, gateway model,
// env mapping) and every comment in it is the rationale that lets the next person change it safely.
//
// EACH ASSERTION HAS A REACHABLE RED — measured, not asserted:
//   ① a pre-upgrade `launchArgv` throws (so "it resolves after" is a real change);
//   ② dropping `llm-default` makes a re-parse lose the roles' profile (so the profile assertion
//      cannot pass on a role-only edit);
//   ③ a second upgrade run returning `wrote:true` would be a rewrite of an unchanged file;
//   ④ the A4 arm is exercised by making the checker go RED on a carrier that lacks a requested role
//      (a checker that could only ever pass would be the permanently-green instrument this repo's
//      hard rule 3b calls worse than no check).
//
// Run: node --test plugin/test/profiles-upgrade-roles.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import {
  upgradeProfilesContent,
  upgradeProfilesCarrier,
  deriveProfilesProjectName,
} from "../../packages/quay/src/init.ts";
import { launchArgv } from "../scripts/driver-runtime.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PLUGIN_ROOT, "..");
const CHECKER = path.join(PLUGIN_ROOT, "scripts", "profiles-role-coverage-check.ts");

const _tmp = [];
function makeTmp() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "profiles-upgrade-"));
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

/** A plausible PRE-GOAL-923 carrier: user comments + a non-default launcher/model/env, and NO
 *  `llm-default` / `semantic-extractor` / `report-synthesizer`. */
const OLD_CARRIER = `# MY PROJECT carrier — this comment must survive the upgrade byte-for-byte
# launcher rationale: the gateway wrapper pins the base URL and the token
version: 1

excludeDynamicSystemPromptSections: true
promptSuggestions: false

profiles:
  # worker stack: gateway wrapper + the model the gateway actually exports
  worker-default:
    launcher: claude-fjdac
    model: v4.1flash
    bare: false
    auth: token
    env:
      ANTHROPIC_DEFAULT_HAIKU_MODEL: v4.1flash
      ANTHROPIC_DEFAULT_SONNET_MODEL: v4.1flash
      ANTHROPIC_DEFAULT_OPUS_MODEL: v4.1flash
  manager-local:
    launcher: claude
    model: null
    bare: false
    auth: key

roles:
  manager:
    profile: manager-local
    name: acme-manager
  outer:
    profile: worker-default
    name: acme-outer
  task-worker:
    profile: worker-default
    name: acme-task-worker
  selector:
    profile: worker-default
    name: acme-selector
`;

/** A real workspace dir: `.quay/profiles.yml` + the launch settings `launchArgv` reads. */
function makeWorkspace(carrierText) {
  const root = path.join(makeTmp(), "acme");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "profiles.yml"), carrierText, "utf8");
  fs.writeFileSync(
    path.join(root, ".claude", "launch.settings.json"),
    JSON.stringify({ permissions: { defaultMode: "bypassPermissions" } }),
    "utf8",
  );
  return { root, carrier: path.join(root, ".quay", "profiles.yml") };
}

test("AC1 — the upgrade ADDS llm-default + both batch-job roles and KEEPS every existing value", () => {
  const before = parseYaml(OLD_CARRIER);
  const r = upgradeProfilesContent(OLD_CARRIER);
  assert.equal(r.state, "upgraded", `expected an upgrade; got ${r.state} (${r.reason ?? "no reason"})`);
  assert.deepEqual(r.addedRoles, ["semantic-extractor", "report-synthesizer"]);
  assert.deepEqual(r.addedProfiles, ["llm-default"]);

  const after = parseYaml(r.content);
  // ① user values, deep-equal: the launcher/model/env wiring is the operator's, not ours.
  assert.deepEqual(after.profiles["worker-default"], before.profiles["worker-default"]);
  assert.deepEqual(after.profiles["manager-local"], before.profiles["manager-local"]);
  for (const role of Object.keys(before.roles)) {
    assert.deepEqual(after.roles[role], before.roles[role], `existing role ${role} must be untouched`);
  }
  // ② the added profile is the worker stack (identity clone), never a bare-machine default.
  assert.deepEqual(after.profiles["llm-default"], before.profiles["worker-default"]);
  // ③ the added roles point AT that profile and carry the project's own name prefix.
  assert.deepEqual(after.roles["semantic-extractor"], { profile: "llm-default", name: "acme-semantic-extractor" });
  assert.deepEqual(after.roles["report-synthesizer"], { profile: "llm-default", name: "acme-report-synthesizer" });
  // ④ comments are preserved verbatim (the reason a YAML round-trip is not used).
  assert.ok(r.content.includes("# MY PROJECT carrier — this comment must survive the upgrade byte-for-byte"));
  assert.ok(r.content.includes("# worker stack: gateway wrapper + the model the gateway actually exports"));
  // ⑤ every original line still present, in order (nothing was re-serialized).
  const afterLines = r.content.split("\n");
  let cursor = 0;
  for (const line of OLD_CARRIER.split("\n")) {
    const at = afterLines.indexOf(line, cursor);
    assert.notEqual(at, -1, `original line disappeared or was re-ordered: ${JSON.stringify(line)}`);
    cursor = at;
  }
});

test("AC1 — the upgrade is IDEMPOTENT: a second pass reports unchanged and returns the SAME text", () => {
  const first = upgradeProfilesContent(OLD_CARRIER);
  const second = upgradeProfilesContent(first.content);
  assert.equal(second.state, "unchanged", "a carrier that already declares the roles must not be rewritten");
  assert.equal(second.content, first.content, "the second pass must return the input byte-for-byte");
  assert.deepEqual(second.addedRoles, []);
  assert.deepEqual(second.addedProfiles, []);
});

test("AC1 negative control — a carrier with no `worker-default`/`roles:` FAILS CLOSED with a named reason", () => {
  const noWorker = `version: 1\nprofiles:\n  manager-local:\n    launcher: claude\nroles:\n  manager:\n    profile: manager-local\n    name: acme-manager\n`;
  const r1 = upgradeProfilesContent(noWorker);
  assert.equal(r1.state, "refused");
  assert.match(r1.reason ?? "", /worker-default/);
  assert.equal(r1.content, noWorker, "a refusal must leave the carrier byte-identical");

  const noRoles = `version: 1\nprofiles:\n  worker-default:\n    launcher: claude\n`;
  const r2 = upgradeProfilesContent(noRoles);
  assert.equal(r2.state, "refused");
  assert.match(r2.reason ?? "", /roles/);
  assert.equal(r2.content, noRoles);

  // A role KEY that exists with an EMPTY body (`semantic-extractor:` → null) is not a usable
  // declaration; reporting `unchanged` would be a success-shaped answer to a broken carrier.
  const emptyRole = OLD_CARRIER + "  semantic-extractor:\n";
  const r4 = upgradeProfilesContent(emptyRole);
  assert.equal(r4.state, "refused");
  assert.match(r4.reason ?? "", /semantic-extractor/);
  assert.equal(r4.content, emptyRole);

  // A role name cannot be invented from nothing when no explicit project name is supplied either.
  const r3 = upgradeProfilesContent(OLD_CARRIER.replace(/^\s+name: acme-(manager|outer|task-worker)$/gm, ""), {});
  assert.equal(r3.state, "refused");
  assert.match(r3.reason ?? "", /project name/);
});

test("AC1 — the project prefix comes from the carrier's OWN role names (new sessions match the old ones)", () => {
  assert.equal(
    deriveProfilesProjectName({ manager: { name: "plantuml-js-manager" } }),
    "plantuml-js",
  );
  assert.equal(
    deriveProfilesProjectName({ "task-worker": { name: "quay-task-worker" } }),
    "quay",
  );
  assert.equal(deriveProfilesProjectName({}), null);
});

test("AC1 — upgradeProfilesCarrier: creates when absent, upgrades on disk, and a rerun writes nothing", () => {
  // (a) absent ⇒ the full template is created.
  const empty = { root: path.join(makeTmp(), "fresh") };
  const created = upgradeProfilesCarrier(empty.root, { projectName: "fresh" });
  assert.equal(created.state, "created");
  assert.equal(created.wrote, true);
  assert.ok(fs.existsSync(created.path));
  const createdDoc = parseYaml(fs.readFileSync(created.path, "utf8"));
  assert.ok(createdDoc.roles["semantic-extractor"], "the created carrier declares the requested roles");
  assert.equal(createdDoc.roles["semantic-extractor"].name, "fresh-semantic-extractor");

  // (b) an OLD carrier on disk ⇒ upgraded, user values kept.
  const ws = makeWorkspace(OLD_CARRIER);
  const up = upgradeProfilesCarrier(ws.root);
  assert.equal(up.state, "upgraded");
  assert.equal(up.wrote, true);
  const onDisk = fs.readFileSync(ws.carrier, "utf8");
  assert.equal(onDisk, up.content, "the file on disk must be exactly what the reading reports");
  assert.ok(onDisk.includes("# launcher rationale: the gateway wrapper pins the base URL and the token"));
  const doc = parseYaml(onDisk);
  assert.equal(doc.profiles["worker-default"].launcher, "claude-fjdac", "the user's launcher must not be replaced");
  assert.equal(doc.profiles["llm-default"].launcher, "claude-fjdac", "the new profile inherits the user's launcher");

  // (c) rerun ⇒ no write, byte-identical file (idempotence on the real carrier, not just the string).
  const bytes = fs.readFileSync(ws.carrier);
  const again = upgradeProfilesCarrier(ws.root);
  assert.equal(again.state, "unchanged");
  assert.equal(again.wrote, false, "a second run must not rewrite an unchanged carrier");
  assert.deepEqual(fs.readFileSync(ws.carrier), bytes);
});

test("AC1 — a pre-upgrade workspace FAILS CLOSED at dispatch; after the upgrade launchArgv resolves", () => {
  const ws = makeWorkspace(OLD_CARRIER);

  // ① the DEFECT, measured before the fix: the role is absent, so dispatch throws (no fallback).
  assert.throws(
    () => launchArgv("semantic-extractor", "", ws.root),
    /role not found/,
    "an un-upgraded carrier must make launchArgv throw — otherwise the assertions below prove nothing",
  );
  // ② the error NAMES the remedy (an operator must not have to reverse-engineer the flag).
  assert.throws(
    () => launchArgv("semantic-extractor", "", ws.root),
    /quay init --profiles-only/,
    "the fail-closed error must name the comment-preserving upgrade command",
  );

  // ③ after the upgrade both batch roles resolve, with the project's session names.
  assert.equal(upgradeProfilesCarrier(ws.root).state, "upgraded");
  for (const [role, name] of [
    ["semantic-extractor", "acme-semantic-extractor"],
    ["report-synthesizer", "acme-report-synthesizer"],
  ]) {
    const argv = launchArgv(role, "prompt", ws.root);
    const i = argv.indexOf("-n");
    assert.ok(i >= 0, `argv for ${role} must carry -n: ${JSON.stringify(argv)}`);
    assert.equal(argv[i + 1], name);
    assert.ok(argv.includes("--model"), "the inherited worker model must still be passed");
    assert.equal(argv[argv.indexOf("--model") + 1], "v4.1flash");
  }
});

test("AC2 — the coverage checker's --carrier arm goes RED on a carrier that predates the roles", () => {
  // A fixture root with the ONE input that arm reads before the carrier: the shipped template.
  // (No packages/ CLI ⇒ the init-artifact arm would be NOT-EVALUATED, which must NOT mask a named
  // carrier's missing roles — the assertion below is exactly that precedence.)
  const root = makeTmp();
  fs.mkdirSync(path.join(root, "plugin", ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  // ⛔ READ the shipped carrier and WRITE the copy into this test's own tmp root. `copyFileSync` with
  // the live carrier as its first argument is reported by test-isolation R7 (it treats a copy's
  // source as a write target) — and rightly so as a class: a test must never route a live `.quay/`
  // path into a write call. A read + a tmp-dest write states the same fixture unambiguously.
  fs.writeFileSync(
    path.join(root, "plugin", ".quay", "profiles.yml"),
    fs.readFileSync(path.join(PLUGIN_ROOT, ".quay", "profiles.yml"), "utf8"),
    "utf8",
  );
  const old = path.join(makeTmp(), "old-profiles.yml");
  fs.writeFileSync(old, OLD_CARRIER, "utf8");

  const red = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CHECKER, "--check", "--root", root, "--carrier", old, "--json"],
    { encoding: "utf8", timeout: 120_000 },
  );
  assert.equal(red.status, 1, `the checker must FAIL a carrier missing requested roles; got ${red.status}: ${red.stderr}`);
  assert.match(red.stdout + red.stderr, /semantic-extractor/);

  // And the SAME carrier after the upgrade no longer reds that arm (it falls through to
  // NOT-EVALUATED here only because this fixture deliberately has no Core CLI to produce an init).
  const upgraded = path.join(makeTmp(), "upgraded-profiles.yml");
  fs.writeFileSync(upgraded, upgradeProfilesContent(OLD_CARRIER).content, "utf8");
  const after = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CHECKER, "--check", "--root", root, "--carrier", upgraded, "--json"],
    { encoding: "utf8", timeout: 120_000 },
  );
  assert.equal(after.status, 3, `the upgraded carrier must not be reported as missing roles; got ${after.status}: ${after.stderr}`);
  assert.doesNotMatch(after.stdout + after.stderr, /lacks requested role/);
});

test("the shipped template and the dev-tree carrier already satisfy the upgrade (no-op on quay itself)", () => {
  for (const carrier of [path.join(PLUGIN_ROOT, ".quay", "profiles.yml"), path.join(REPO_ROOT, ".quay", "profiles.yml")]) {
    const raw = fs.readFileSync(carrier, "utf8");
    const r = upgradeProfilesContent(raw);
    assert.equal(r.state, "unchanged", `${carrier} must already declare the requested roles: ${r.reason ?? ""}`);
    assert.equal(r.content, raw, `${carrier} must not be rewritten`);
  }
});
