// @test-group engine
// plugin/test/init-skill-size.test.mjs — gap-init-skill-24kb-compression.
//
// PROBLEM: `plugin/skills/init/SKILL.md` was 36227 B, over agy's 24000 B skill-body loader limit
// (`plugin/hosts.json` → `agy.skillBodyLimitBytes`; `host-parity-check.ts` judgment
// `agy.skillBodyLimit` lists every portable skill over it). agy truncates the body at that byte
// count, so the tail of the file — the SPEC declaration point among it — silently stops loading.
//
// THE COMPRESSION: the three one-shot reference blocks (host install/upgrade/retirement, the
// `loop:` fan-in contract keys, the SPEC declaration list) moved into `references/`, and the body
// keeps a summary plus an explicit "when you must read it" pointer for each. Nothing was deleted —
// the content lives one directory down.
//
// This test is the INVARIANT, not a snapshot of the prose:
//   AC1 — the body is under the loader limit (read from hosts.json, so the test and the parity
//         checker cannot disagree about what "too big" means).
//   AC4 — all three references exist AND the body names each one together with its trigger
//         ("**Read `references/<name>` when**"). A reference nobody is told to read is dead weight;
//         a pointer whose trigger was dropped is a pointer an agent will skip.
//
// FALSIFIABILITY (AC5): append >24 KB to SKILL.md, or delete/rename any reference, or drop a
// trigger clause → this test goes RED. It is a reading of the real files, not of a fixture.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(__dirname, "..");
const skillPath = path.join(pluginDir, "skills", "init", "SKILL.md");
const referencesDir = path.join(pluginDir, "skills", "init", "references");
const hostsPath = path.join(pluginDir, "hosts.json");

/** The references the body must keep pointing at, each with the trigger phrase the body must carry. */
const REFERENCES = [
  {
    file: "host-install.md",
    why: "install / upgrade / retirement recipes + the retired .quay/plugin link",
  },
  {
    file: "spec-declaration.md",
    why: "the SPEC declaration list (declaration point for every orchestration/SPEC-*.md)",
  },
  {
    file: "loop-fan-in-keys.md",
    why: "the loop: fan-in contract keys + the suite entrypoint's tolerance obligations",
  },
];

/** The agy skill-body loader limit, read from the host declaration (single source of truth).
 *  A MISSING or ill-typed declaration FAILS the test — hard rule 3b: "could not evaluate" must
 *  not share an output shape with "within limits". */
function skillBodyLimit() {
  let hosts;
  try {
    hosts = JSON.parse(fs.readFileSync(hostsPath, "utf8"));
  } catch (err) {
    assert.fail(`cannot read the host declaration ${hostsPath}: ${err.message}`);
  }
  const limit = hosts?.hosts?.agy?.skillBodyLimitBytes;
  assert.equal(
    typeof limit === "number" && Number.isFinite(limit) && limit > 0,
    true,
    `plugin/hosts.json must declare a positive numeric agy.skillBodyLimitBytes (got ${JSON.stringify(limit)})`,
  );
  return limit;
}

test("AC1: plugin/skills/init/SKILL.md is under agy's skill-body loader limit", () => {
  const limit = skillBodyLimit();
  const bytes = Buffer.byteLength(fs.readFileSync(skillPath, "utf8"), "utf8");
  assert.ok(
    bytes < limit,
    `init/SKILL.md is ${bytes} B — over agy's ${limit} B skill-body limit by ${bytes - limit} B. ` +
      `Move a self-contained block into plugin/skills/init/references/ and leave a pointer + trigger ` +
      `(the pattern this task established), rather than raising the limit.`,
  );
});

test("AC4: all three init references exist and are non-empty", () => {
  for (const ref of REFERENCES) {
    const p = path.join(referencesDir, ref.file);
    assert.ok(fs.existsSync(p), `missing reference ${path.relative(pluginDir, p)} (${ref.why})`);
    const bytes = Buffer.byteLength(fs.readFileSync(p, "utf8"), "utf8");
    assert.ok(bytes > 0, `reference ${path.relative(pluginDir, p)} is EMPTY (${ref.why})`);
  }
});

test("AC4: the body names each reference WITH its 'when to read' trigger", () => {
  const body = fs.readFileSync(skillPath, "utf8");
  for (const ref of REFERENCES) {
    const rel = `references/${ref.file}`;
    assert.ok(
      body.includes(rel),
      `init/SKILL.md does not point at ${rel} — an unlinked reference is never read (${ref.why})`,
    );
    // The trigger is the load-bearing half: a pointer without a condition is a pointer an agent
    // skips. Pinned as the exact phrase so a rewrite that drops it goes red, not just a mention.
    assert.ok(
      body.includes(`**Read \`${rel}\` when**`),
      `init/SKILL.md mentions ${rel} but not its trigger — expected the line ` +
        `"**Read \`${rel}\` when** …" naming when the reference MUST be read (${ref.why})`,
    );
  }
});
