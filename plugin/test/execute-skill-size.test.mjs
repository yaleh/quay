// @test-group engine
// plugin/test/execute-skill-size.test.mjs — gap-execute-skill-24kb-compression.
//
// Why this file exists: agy 1.5.22 loads only the FIRST 24000 BYTES of a skill body
// (hosts.json `hosts.agy.skillBodyLimitBytes`). plugin/skills/execute/SKILL.md was 29234 B —
// 67% of it the per-iteration Gaps narrative — so on agy the skill was silently truncated.
// The history now lives in `skills/execute/references/iteration-history.md`; SKILL.md keeps the
// spec, the Method, and only the currently-open gaps.
//
// What this pins (every arm can fail):
//   AC1 — the shipped execute body is <= agy's declared skill-body limit.
//   AC2 — the plugin mirror is byte-identical to the canonical package source, for SKILL.md AND
//         every references/*.md (i.e. what `sync-vendor.sh --check` verifies).
//   AC3 — host-parity-check's agy.skillBodyLimit reading does NOT name execute as oversized.
//   AC4 — the reference exists, is non-empty, and carries the key QN numbers.
//   AC5 — the body links to the reference, so the moved history stays discoverable.
//
// Run:
//   scripts/test.sh plugin/test/execute-skill-size.test.mjs
//   node --test plugin/test/execute-skill-size.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(pluginDir, "..");

const CANON_SKILL_DIR = path.join(repoRoot, "packages", "quay-native", "skills", "execute");
const CANON_SKILL = path.join(CANON_SKILL_DIR, "SKILL.md");
const CANON_REFS_DIR = path.join(CANON_SKILL_DIR, "references");
const SHIPPED_SKILL_DIR = path.join(pluginDir, "skills", "execute");
const SHIPPED_SKILL = path.join(SHIPPED_SKILL_DIR, "SKILL.md");
const SHIPPED_REFS_DIR = path.join(SHIPPED_SKILL_DIR, "references");
const SHIPPED_REF = path.join(SHIPPED_REFS_DIR, "iteration-history.md");

const hosts = JSON.parse(fs.readFileSync(path.join(pluginDir, "hosts.json"), "utf8"));
// The limit is READ from the host contract, never duplicated as a local constant: if agy's
// measured limit moves, this assertion follows it (single source of truth).
const LIMIT = Number(hosts?.hosts?.agy?.skillBodyLimitBytes || 24000);

const refFiles = (dir) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort() : [];

// ── AC1 — body within agy's loader limit ─────────────────────────────────────────────────────────
test("AC1 — plugin/skills/execute/SKILL.md is within agy's declared skill-body limit", () => {
  assert.ok(fs.existsSync(SHIPPED_SKILL), `missing shipped skill body: ${SHIPPED_SKILL}`);
  const bytes = fs.statSync(SHIPPED_SKILL).size;
  assert.ok(
    bytes > 0 && bytes <= LIMIT,
    `plugin/skills/execute/SKILL.md is ${bytes} B; agy loads only ${LIMIT} B and would truncate it`
  );
});

// ── AC2 — canonical source and plugin mirror agree (SKILL.md + references/) ──────────────────────
test("AC2 — the plugin mirror is byte-identical to the canonical package source", () => {
  assert.ok(fs.existsSync(CANON_SKILL), `missing canonical skill body: ${CANON_SKILL}`);
  const pairs = [[CANON_SKILL, SHIPPED_SKILL]];

  const canonicalRefs = refFiles(CANON_REFS_DIR);
  const shippedRefs = refFiles(SHIPPED_REFS_DIR);
  assert.deepEqual(
    shippedRefs,
    canonicalRefs,
    `plugin/skills/execute/references/ must mirror the canonical references/ exactly (ships ${JSON.stringify(shippedRefs)} vs source ${JSON.stringify(canonicalRefs)})`
  );
  for (const name of canonicalRefs) {
    pairs.push([path.join(CANON_REFS_DIR, name), path.join(SHIPPED_REFS_DIR, name)]);
  }

  for (const [src, dst] of pairs) {
    assert.ok(fs.existsSync(dst), `missing mirror: ${dst}`);
    assert.equal(
      fs.readFileSync(dst, "utf8"),
      fs.readFileSync(src, "utf8"),
      `drift: ${dst} is not byte-identical to ${src} (run sync-vendor.sh)`
    );
  }
});

// ── AC3 — host parity no longer flags execute as oversized ──────────────────────────────────────
test("AC3 — host-parity-check's agy.skillBodyLimit reading does not list execute", () => {
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", path.join(pluginDir, "scripts", "host-parity-check.ts")],
    { encoding: "utf8" }
  );
  const out = `${r.stdout || ""}\n${r.stderr || ""}`;
  const line = out.split("\n").find((l) => l.includes("agy.skillBodyLimit"));
  assert.ok(
    line,
    `host-parity-check emitted no agy.skillBodyLimit reading (exit ${r.status}) — cannot evaluate; output:\n${out}`
  );
  assert.ok(
    !/\bexecute\(\d+\)/.test(line),
    `agy.skillBodyLimit still lists execute as oversized: ${line.trim()}`
  );
});

// ── AC4 — the moved history exists and keeps the key numbers ────────────────────────────────────
test("AC4 — references/iteration-history.md exists and carries the key QN numbers", () => {
  assert.ok(fs.existsSync(SHIPPED_REF), `missing moved history: ${SHIPPED_REF}`);
  const ref = fs.readFileSync(SHIPPED_REF, "utf8");
  assert.ok(ref.trim().length > 0, "the iteration history must not be empty");
  for (const qn of ["QN-017", "QN-020", "QN-022"]) {
    assert.ok(ref.includes(qn), `iteration history must retain ${qn} (queryable, not dropped)`);
  }
});

// ── AC5 — the body points at the reference ──────────────────────────────────────────────────────
test("AC5 — SKILL.md links to references/iteration-history.md", () => {
  const body = fs.readFileSync(SHIPPED_SKILL, "utf8");
  assert.match(
    body,
    /references\/iteration-history\.md/,
    "the shrunken body must point at the moved history, or readers cannot find it"
  );
});
