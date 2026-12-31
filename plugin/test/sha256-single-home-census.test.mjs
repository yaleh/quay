// @test-group engine
// @load-sensitive child-spawn
// @load-sensitive-entry 2026-12-26 two `--experimental-strip-types` CLI spawns over temp fixtures (the census's own exit-code arms)
// sha256-single-home-census.test.mjs — the census that makes `plugin/scripts/sha256.ts`'s "the ONE sha256
// helper" claim mechanical, plus the conversion it governs.
//
// Task: gap-routine-architecture-analysis-sha256-hex-wrapper-five-live-copies-outside-the. Routine
// `architecture-analysis` finding `sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf`,
// runId `architecture-analysis-1798286092621`, ts 2026-12-26T11:54:52.621Z: the leaf declared itself
// the single home and had 7 importers, yet FIVE live same-digest `sha256Hex` definitions remained
// outside it (`outer-cron-registry`, `suite-scheduler`, `codex-stage1-live-proof-audit`,
// `dispatch-gap-profile`, `execution-throughput-profile`). `detect_duplicates` structurally cannot see
// them — each body is one statement, far below the duplicate floor — so NOTHING enforced the claim.
//
// WHAT THIS FILE PINS (硬规则 4 推论三 — a criterion the OLD arrangement also satisfied measures
// nothing, so every arm here is about the FIX or about the instrument's ability to take a false value):
//   ① THE CENSUS ON THE REAL TREE — zero pass-through wrappers outside the two leaves, a real number
//      of source files scanned, the leaves' own declarations still visible (the predicate can take a
//      TRUE value, otherwise a green reading is an echo), and the deliberately-excluded chains
//      (file hashing / composed keys) reported on the out-of-population arm instead of vanishing.
//   ② THE PLANTED SIXTH COPY MUST RED (硬规则 2's zero-count half + 3b) — a fixture carrying the
//      one-liner is judged by the SAME predicate and must produce exit 1 naming it; a clean fixture
//      must exit 0. Both arms run the real CLI, so the exit-code mapping is measured, not assumed.
//   ③ NO CONVERTED FILE RE-DECLARES THE WRAPPER and every one of them imports `./sha256.ts` — a
//      renamed copy (e.g. `sha256String`, `sha256Text`, `sha256Of` — the three the finding's by-name
//      census could NOT see) fails ③ just as a `sha256Hex` one would.
//   ④ THE ALIASES STILL HASH — the five modules that keep an exported name read back the SAME digest
//      as the leaf (the conversion must not change a single hash; callers key on-disk objects by it).
//   ⑤ THE SECOND CONVERSION (`sha256File`, finding `sha256file-inline-x3` /
//      `semantic-dedup-scan-1798717507069`, 2026-12-31): four declarations named `sha256File` existed
//      and only `stage-receipt.ts` delegated; the other three RE-INLINED the digest body. Now every
//      call site reads the leaf, all four return the same digest for the same bytes, and the
//      `string | null` arm survives ONLY at its caller (`codebuddy-probe-lib.ts`) as a thin
//      try/catch — the leaf itself still throws on an unreadable file.
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/sha256-single-home-census.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { census, verdictOf, scanSource, selftest, LEAF_PATHS } from "../scripts/sha256-single-home-census.ts";
import { sha256OfString, sha256OfBuffer, sha256Hex as leafSha256Hex, sha256File as leafSha256File } from "../scripts/sha256.ts";
// The module names below are the ACTUAL public surfaces the conversion kept alive.
import { sha256Hex as registrySha256Hex } from "../scripts/outer-cron-registry.ts";
import { sha256Hex as schedulerSha256Hex } from "../scripts/suite-scheduler.ts";
import { sha256Hex as dispatchProfileSha256Hex } from "../scripts/dispatch-gap-profile.ts";
import { sha256Hex as execProfileSha256Hex } from "../scripts/execution-throughput-profile.ts";
import { sha256String, sha256File as manifestSha256File } from "../scripts/build-evidence-manifest.ts";
import { sha256File as stageReceiptSha256File } from "../scripts/stage-receipt.ts";
import { sha256File as probeLibSha256File } from "../scripts/codebuddy-probe-lib.ts";
import { createHash } from "node:crypto";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const SCANNER = path.join(REPO_ROOT, "plugin", "scripts", "sha256-single-home-census.ts");
const NODE_FLAGS = ["--no-warnings", "--experimental-strip-types"];

/** The eight modules the census's first red run named (5 × `sha256Hex` + 3 renamed copies), plus the
 *  four `sha256File` call sites of finding `sha256file-inline-x3` (2026-12-31); every one of them must
 *  read the leaf and re-declare no digest body. */
const CONVERTED = [
  "plugin/scripts/outer-cron-registry.ts",
  "plugin/scripts/suite-scheduler.ts",
  "plugin/scripts/codex-stage1-live-proof-audit.ts",
  "plugin/scripts/dispatch-gap-profile.ts",
  "plugin/scripts/execution-throughput-profile.ts",
  "plugin/scripts/build-evidence-manifest.ts",
  "plugin/scripts/codebuddy-skill-delivery-probe.ts",
  "plugin/scripts/open-semantic-discovery-routine.ts",
  "plugin/scripts/stage-receipt.ts",
  "plugin/scripts/codebuddy-probe-lib.ts",
  "plugin/scripts/worker-fan-in.ts",
];

const _tmpDirs = [];
after(() => {
  for (const dir of _tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});
function tmpDir(tag) {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), tag));
  _tmpDirs.push(dir);
  return dir;
}

function writeFixture(root, rel, text) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

/** A minimal tree with both leaves present, so the predicate has a live positive to read. */
function leafTree(tag) {
  const root = tmpDir(tag);
  writeFixture(
    root,
    "plugin/scripts/sha256.ts",
    fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "sha256.ts"), "utf8"),
  );
  writeFixture(
    root,
    "packages/quay/src/kernel/sha256.ts",
    fs.readFileSync(path.join(REPO_ROOT, "packages", "quay", "src", "kernel", "sha256.ts"), "utf8"),
  );
  return root;
}

const PLANTED_COPY = `import { createHash } from "node:crypto";
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
`;

function runCli(args) {
  return spawnSync(process.execPath, [...NODE_FLAGS, SCANNER, ...args], { encoding: "utf8" });
}

// ── ① the census on the real tree ───────────────────────────────────────────────────────────────

test("① the real tree has ZERO pass-through sha256 wrappers outside the two leaves", () => {
  const result = census(REPO_ROOT);
  const verdict = verdictOf(result);

  assert.equal(verdict.status, "pass", `census must be green on the tree it governs: ${verdict.message}`);
  assert.deepEqual(result.offenders, [], "no module may re-declare a pass-through sha256 hex wrapper");
  assert.equal(result.staleAllowlist.length, 0, "the allowlist must stay empty (nothing was declared away)");

  // A walker that reads nothing cannot report "clean" (硬规则 3b): the surface must be a real tree.
  assert.ok(
    result.scannedFiles > 300,
    `the census surface must be the real plugin/scripts + packages/*/src tree; scanned ${result.scannedFiles}`,
  );
  // The predicate must be able to take a TRUE value on this very tree — the leaves' own declarations.
  assert.equal(
    result.leafDeclarations.length,
    3,
    `the leaves must carry their 3 declarations (2 plugin + 1 kernel), saw ${JSON.stringify(result.leafDeclarations)}`,
  );
  assert.deepEqual(
    [...new Set(result.leafDeclarations.map((h) => h.file))].sort(),
    [...LEAF_PATHS].sort(),
    "the visible leaf declarations must come from exactly the two declared homes",
  );
});

test("①b the excluded chains are REPORTED, not silently dropped", () => {
  const result = census(REPO_ROOT);
  const names = result.outOfPopulation.map((h) => `${h.file}#${h.name}`).sort();
  // A file-content chain is a DIFFERENT responsibility from a pass-through wrapper, and it is listed
  // so the exclusion is auditable. (Until finding `sha256file-inline-x3` this arm used
  // `worker-fan-in.ts#sha256File` as its example; that declaration now delegates to the leaf, so the
  // example moved to a site the conversion did not touch — the arm still has to read a real row.)
  assert.ok(
    names.includes("plugin/scripts/suite-fs-trace.ts#contentHash"),
    `a file-content hash must be listed out-of-population; got ${JSON.stringify(names)}`,
  );
  // …and the conversion is visible from the SAME reading: no `sha256File` remains a chain of its own.
  assert.ok(
    !names.some((n) => n.endsWith("#sha256File")),
    `the converted sha256File declarations must no longer be reported as raw chains; got ${JSON.stringify(names)}`,
  );
  assert.ok(
    result.outOfPopulation.every((h) => h.reason.length > 10),
    "every out-of-population row must carry its reason (an unexplained exclusion is a mute switch)",
  );
});

// ── ② the planted copy must red; the clean tree must pass ───────────────────────────────────────

test("② a PLANTED sixth copy reds the CLI (exit 1) and is named", () => {
  const planted = leafTree("sha256-census-planted-");
  writeFixture(planted, "plugin/scripts/planted-sixth-copy.ts", PLANTED_COPY);

  const run = runCli(["--root", planted]);
  assert.equal(run.status, 1, `a planted copy must red the gate; stdout=${run.stdout}\nstderr=${run.stderr}`);
  assert.match(run.stdout + run.stderr, /plugin\/scripts\/planted-sixth-copy\.ts/, "the offender must be named");
  assert.match(run.stdout + run.stderr, /sha256Hex/, "the offending declaration name must be named");

  // The same fixture WITHOUT the planted copy: the gate is not blanket-red.
  const clean = leafTree("sha256-census-clean-");
  const cleanRun = runCli(["--root", clean]);
  assert.equal(cleanRun.status, 0, `a clean tree must pass; stdout=${cleanRun.stdout}\nstderr=${cleanRun.stderr}`);
});

test("②a the predicate is NAME-INDEPENDENT: a renamed copy and an arrow copy both red", () => {
  // The finding's own root cause: a by-name census ("count `sha256Hex` exports") cannot see the SAME
  // one-liner under another name — `sha256String` / `sha256Text` / `sha256Of` were live in this tree
  // and invisible to it. An invented name here must be caught by the same gate.
  const planted = leafTree("sha256-census-renamed-");
  writeFixture(
    planted,
    "plugin/scripts/renamed.ts",
    "import { createHash } from \"node:crypto\";\n" +
      "export function hashOfThing(payload: string): string {\n" +
      "  return createHash(\"sha256\").update(payload, \"utf8\").digest(\"hex\");\n" +
      "}\n" +
      "export const hashArrow = (v: string): string => createHash(\"sha256\").update(v).digest(\"hex\");\n",
  );
  const result = census(planted);
  const names = result.offenders.map((o) => o.name).sort();
  assert.deepEqual(
    names,
    ["hashArrow", "hashOfThing"],
    `both spellings must be caught regardless of name; got ${JSON.stringify(result.offenders)}`,
  );
});

test("②b an empty / leaf-less root is NOT-EVALUATED (exit 3), never 'clean' (exit 0)", () => {
  const empty = tmpDir("sha256-census-empty-");
  const emptyRun = runCli(["--root", empty]);
  assert.equal(emptyRun.status, 3, `nothing scanned must read not-evaluated; got ${emptyRun.status}: ${emptyRun.stdout}`);

  const leafLess = tmpDir("sha256-census-leafless-");
  writeFixture(leafLess, "plugin/scripts/consumer.ts", "export const KEEP = 1;\n");
  const leafLessRun = runCli(["--root", leafLess]);
  assert.equal(
    leafLessRun.status,
    3,
    `a tree where the predicate sees no leaf declaration is not evaluated; got ${leafLessRun.status}`,
  );
});

test("②c the in-script arm battery passes (fixtures, not the live tree)", () => {
  const { ok, arms } = selftest();
  assert.ok(ok, `every selftest arm must behave: ${JSON.stringify(arms, null, 2)}`);
  assert.ok(arms.length >= 5, "the battery must cover clean / planted / out-of-population / empty / blind");
});

// ── ③ the conversion: no converted file re-declares the wrapper, all import the leaf ──────────

test("③ no converted module re-declares a pass-through wrapper — including under a NEW name", () => {
  for (const rel of CONVERTED) {
    const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    // The instrument's OWN predicate (not a keyword grep): the census must see nothing to report.
    const passThrough = scanSource(src).filter((d) => d.verdict.kind === "pass-through");
    assert.deepEqual(
      passThrough,
      [],
      `${rel} still declares a pass-through sha256 wrapper: ${JSON.stringify(passThrough)}`,
    );
    // The name-agnostic blind spot the finding calls out (a by-name census saw 5 `sha256Hex` and
    // missed the three renamed copies) is closed by the instrument's OWN body predicate — which the
    // planted-copy arm below proves can take a false value, including under a name this test invents.
    assert.deepEqual(
      passThrough,
      [],
      `${rel} still declares a pass-through sha256 wrapper: ${JSON.stringify(passThrough)}`,
    );
    assert.ok(
      src.includes('"./sha256.ts"') || src.includes("'./sha256.ts'"),
      `${rel} must import the ONE leaf (./sha256.ts) — the digest's single home`,
    );
  }
});

// ── ④ the aliases still hash (the conversion changes no digest) ────────────────────────────────

test("④ the kept export names read the SAME digest as the leaf", () => {
  const s = "quay-sha256-single-home";
  const expected = sha256OfString(s);
  assert.match(expected, /^[0-9a-f]{64}$/);

  // FIPS 180-4 vectors — an external truth, not a recomputation with the same code path.
  assert.equal(sha256OfString(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256OfString("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

  for (const [name, fn] of [
    ["outer-cron-registry#sha256Hex", registrySha256Hex],
    ["suite-scheduler#sha256Hex", schedulerSha256Hex],
    ["dispatch-gap-profile#sha256Hex", dispatchProfileSha256Hex],
    ["execution-throughput-profile#sha256Hex", execProfileSha256Hex],
    ["build-evidence-manifest#sha256String", sha256String],
  ]) {
    assert.equal(fn(s), expected, `${name} must return the leaf's digest (the conversion must not re-key anything)`);
  }

  // The union dispatcher agrees with BOTH implementations — the reason the 4 union-typed call sites
  // could drop their private dispatchers without changing a digest.
  assert.equal(leafSha256Hex(s), expected, "leaf sha256Hex(string) = sha256OfString");
  assert.equal(leafSha256Hex(Buffer.from(s, "utf8")), sha256OfBuffer(Buffer.from(s, "utf8")));
  assert.equal(
    leafSha256Hex(Buffer.from(s, "utf8")),
    expected,
    "a Buffer of the same UTF-8 bytes hashes identically — the arms the conversion merged",
  );
});

// ── ⑤ the sha256File conversion (finding `sha256file-inline-x3`, 2026-12-31) ────────────────────

test("⑤ every sha256File call site reads the leaf, and the digests are unchanged", () => {
  const dir = tmpDir("sha256file-conversion-");
  const file = path.join(dir, "material.bin");
  const bytes = Buffer.from([0x00, 0x01, 0xfe, 0xff, 0x0a, 0x41]); // non-UTF-8 bytes: a byte-wise hash
  fs.writeFileSync(file, bytes);

  // EXTERNAL TRUTH, not a recomputation through the code under test: the digest of those bytes,
  // computed here from the file the OS actually returns.
  const external = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  assert.match(external, /^[0-9a-f]{64}$/);

  for (const [name, fn] of [
    ["sha256.ts#sha256File", leafSha256File],
    ["stage-receipt.ts#sha256File", stageReceiptSha256File],
    ["build-evidence-manifest.ts#sha256File", manifestSha256File],
    ["codebuddy-probe-lib.ts#sha256File", probeLibSha256File],
  ]) {
    assert.equal(fn(file), external, `${name} must read the leaf's digest (the conversion must not re-key anything)`);
  }

  // The NULL ARM stays at the caller (the finding's own `Requested action`): the leaf THROWS on an
  // unreadable file, while `codebuddy-probe-lib` folds that into `null` — three-valued, not a pass.
  const missing = path.join(dir, "absent.bin");
  assert.throws(() => leafSha256File(missing), /ENOENT/, "the leaf is a plain file hash — it must not swallow a missing file");
  assert.equal(probeLibSha256File(missing), null, "the probe lib's null arm is the caller-side try/catch, and it must still hold");
  assert.equal(probeLibSha256File(file), external, "…while a readable file still reads the same digest");
});
