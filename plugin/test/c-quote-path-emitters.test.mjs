// @test-group engine
// c-quote-path-emitters.test.mjs — gap-c-quote-sibling-path-emitters-unswept (hard rule 5b).
//
// git C-quotes non-ASCII pathnames by DEFAULT (`core.quotepath=true`): `git log --name-only` /
// `ls-tree` / `ls-files --others` / `diff --name-only` emit `"tasks/gap-\344\273\273..."` instead of
// the raw UTF-8 path. The principal instance was fixed in driver-filters.ts (gap-meta-
// discardedtouchedpaths); this file pins the six SIBLING judgment sites that still consumed the
// quoted form:
//   ① defect-shape-aggregate.landingTimes        — key must be the raw `tasks/<id>.md` basename
//   ② rework-predictors.readFilers               — key must be the raw task id
//   ③ discovery-path-classify.loadFilingTimes    — key must be the raw task id
//   ④ defect-latency-pair.listGapTaskIds / buildFilingIndex / findFixCommits
//   ⑤ checked-in-write-check.changedTestInputs   — the `--changed` input set
//   ⑥ check-set-after-change-check --diff        — the changed set the judged-object set derives from
//
// HERMETIC: every case runs against a real temp git repo whose own `core.quotepath` is TRUE, so the
// trap is induced by the fixture, not inherited from the host's git config.
//
// NEGATIVE CONTROL (same fixture, same assertions, one env var): `C_QUOTE_NEGATIVE_CONTROL=1`
// installs a `git` shim on PATH that strips every `-c core.quotepath=false` pair from the argv it
// receives — i.e. exactly "the six arguments are taken back out". All seven cases must then FAIL,
// each naming the reading the quoted form destroyed.
//
//   green:  node --experimental-strip-types --test plugin/test/c-quote-path-emitters.test.mjs
//   red:    C_QUOTE_NEGATIVE_CONTROL=1 node --experimental-strip-types --test plugin/test/c-quote-path-emitters.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, execFileSync } from "node:child_process";

import { landingTimes } from "../scripts/defect-shape-aggregate.ts";
import { readFilers } from "../scripts/rework-predictors.ts";
import { loadFilingTimes } from "../scripts/discovery-path-classify.ts";
import { listGapTaskIds, buildFilingIndex, findFixCommits, git } from "../scripts/defect-latency-pair.ts";
import { changedTestInputs } from "../scripts/checked-in-write-check.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHECK_SET = path.resolve(__dirname, "..", "scripts", "check-set-after-change-check.ts");

// R6 (gap-tests-never-clean-up-their-tmpdirs): every mkdtemp dir is tracked and removed at the end.
const tempDirs = [];
after(() => {
  for (const d of tempDirs) fs.rmSync(d, { recursive: true, force: true });
});
function makeTmp(tag) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `c-quote-${tag}-`));
  tempDirs.push(d);
  return d;
}

// ── the negative control: a `git` shim that DROPS the fix argument ─────────────────────────────
if (process.env.C_QUOTE_NEGATIVE_CONTROL === "1") {
  const realGit = execFileSync("bash", ["-lc", "command -v git"], { encoding: "utf8" }).trim();
  const shimDir = makeTmp("shim");
  const shim = path.join(shimDir, "git");
  fs.writeFileSync(
    shim,
    [
      "#!/bin/bash",
      "# negative control: remove every `-c core.quotepath=false` pair, then exec the real git.",
      `GIT=${JSON.stringify(realGit)}`,
      "out=()",
      "i=0",
      "n=$#",
      'while [ "$i" -lt "$n" ]; do',
      '  a=${@:$((i+1)):1}',
      '  if [ "$a" = "-c" ] && [ "${@:$((i+2)):1}" = "core.quotepath=false" ]; then',
      "    i=$((i+2)); continue",
      "  fi",
      '  out+=("$a"); i=$((i+1))',
      "done",
      'exec "$GIT" "${out[@]}"',
      "",
    ].join("\n"),
  );
  fs.chmodSync(shim, 0o755);
  process.env.PATH = `${shimDir}${path.delimiter}${process.env.PATH}`;
}

function sh(dir, args) {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
}
function rev(dir, ref) {
  return sh(dir, ["rev-parse", ref]).trim();
}
function write(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

const TASK_FILE = "tasks/gap-任务-甲.md";
const TASK_ID = "gap-任务-甲";
const GOAL_FILE = "goals/目标-乙.md";
const NON_ASCII_TEST = "plugin/test/测试-甲.test.mjs";

/**
 * One repo, two commits after `base`:
 *   base  — README + the real fix target + a non-ASCII goal
 *   +1    — adds the non-ASCII task file, subject deliberately NOT a bookkeeping subject
 *   +2    — the genuine fix commit (plugin/scripts/x.ts) = HEAD
 * plus an UNTRACKED non-ASCII test file (the `ls-files --others` delta source).
 */
function makeRepo(tag) {
  const dir = makeTmp(tag);
  sh(dir, ["init", "-q", "-b", "main"]);
  sh(dir, ["config", "user.email", "worker@example.com"]);
  sh(dir, ["config", "user.name", "worker"]);
  sh(dir, ["config", "core.quotepath", "true"]); // induce the trap, host-independently
  write(path.join(dir, "README.md"), "# fixture\n");
  write(path.join(dir, "plugin", "scripts", "x.ts"), "export const x = 1;\n");
  write(path.join(dir, GOAL_FILE), "# 目标乙\n");
  sh(dir, ["add", "-A"]);
  sh(dir, ["commit", "-q", "-m", "base: fixture skeleton"]);
  const base = rev(dir, "HEAD");

  write(path.join(dir, TASK_FILE), `---\nid: ${TASK_ID}\n---\n# 任务甲\n`);
  sh(dir, ["add", "-A"]);
  sh(dir, ["commit", "-q", "-m", "chore: add a task body (non-ASCII id)"]);
  const taskOnlySha = rev(dir, "HEAD");

  write(path.join(dir, "plugin", "scripts", "x.ts"), "export const x = 2;\n");
  sh(dir, ["add", "-A"]);
  sh(dir, ["commit", "-q", "-m", "fix: the real code change"]);
  const fixSha = rev(dir, "HEAD");

  write(path.join(dir, NON_ASCII_TEST), "// a non-ASCII test file, untracked on purpose\n");
  return { dir, base, taskOnlySha, fixSha };
}

/** A path read back through the fix must be the raw UTF-8 form — never `"`-wrapped / octal-escaped. */
function assertRawPath(p, where) {
  assert.ok(typeof p === "string" && p.length > 0, `${where}: expected a path`);
  assert.ok(!p.includes('"'), `${where}: path is C-quote wrapped: ${JSON.stringify(p)}`);
  assert.ok(!p.includes("\\346"), `${where}: path is octal-escaped: ${JSON.stringify(p)}`);
}

const fixture = makeRepo("main"); // ONE fixture shared by all six cases ("同一夹具")

// ① defect-shape-aggregate.landingTimes — quoted lines fail the `^tasks/` strip AND the `.md` suffix
//    test, so that task silently gets no landing time.
test("AC2-① landingTimes keys the raw non-ASCII task basename", () => {
  const map = landingTimes(fixture.dir);
  const key = `${TASK_ID}.md`;
  assert.ok(map.has(key), `landingTimes has no entry for ${key} (keys: ${[...map.keys()].join(", ")})`);
  for (const k of map.keys()) assertRawPath(k, "landingTimes key");
});

// ② rework-predictors.readFilers — quoted lines fail `startsWith("tasks/")` ⇒ filer/date unobservable.
test("AC2-② readFilers keys the raw non-ASCII task id", () => {
  const map = readFilers(fixture.dir);
  assert.ok(map.has(TASK_ID), `readFilers has no entry for ${TASK_ID} (keys: ${[...map.keys()].join(", ")})`);
  for (const k of map.keys()) assertRawPath(k, "readFilers key");
});

// ③ discovery-path-classify.loadFilingTimes — quoted lines fail `^tasks\/(.+)\.md$` ⇒ filing time absent.
test("AC2-③ loadFilingTimes keys the raw non-ASCII task id", () => {
  const map = loadFilingTimes(fixture.dir);
  assert.ok(map, "loadFilingTimes returned null (未查) on a readable repo");
  assert.ok(map.has(TASK_ID), `loadFilingTimes has no entry for ${TASK_ID} (keys: ${[...map.keys()].join(", ")})`);
  for (const k of map.keys()) assertRawPath(k, "loadFilingTimes key");
});

// ④ defect-latency-pair: the shared `git()` shell. Without the fix a quoted task path is not
//    recognised as a task path, so a pure bookkeeping commit is MIS-COUNTED as a fix commit.
test("AC2-④ listGapTaskIds / buildFilingIndex / findFixCommits see the raw path", () => {
  const ids = listGapTaskIds(fixture.dir, "HEAD");
  const filing = buildFilingIndex(fixture.dir, "HEAD");
  const fixes = findFixCommits(fixture.dir, "HEAD", fixture.base, TASK_ID);
  assert.ok(fixes, "findFixCommits returned null on a mechanically parseable history");
  assert.ok(ids.includes(TASK_ID), `listGapTaskIds missed ${TASK_ID} (got: ${ids.join(", ")})`);
  assert.ok(filing.has(TASK_ID), `buildFilingIndex missed ${TASK_ID} (keys: ${[...filing.keys()].join(", ")})`);
  assert.equal(
    fixes.length,
    1,
    `findFixCommits must return ONLY the real fix commit, got ${fixes.length}: ${fixes.map((f) => f.sha).join(", ")}`,
  );
  assert.equal(fixes[0].sha, fixture.fixSha, "the one fix commit is the plugin/scripts/x.ts commit");
  for (const id of ids) assertRawPath(id, "listGapTaskIds id");
  for (const k of filing.keys()) assertRawPath(k, "buildFilingIndex key");
});

// ⑤ checked-in-write-check.changedTestInputs — a quoted test path fails `.test.mjs`/`.test.ts` and
//    silently drops out of the `--changed` input set (a real test is then never run).
test("AC2-⑤ changedTestInputs selects the raw non-ASCII untracked test file", () => {
  const sel = changedTestInputs(fixture.dir, fixture.base);
  assert.ok(sel.base, `no delta base: ${sel.notEvaluated}`);
  assert.ok(
    sel.deltaPaths.includes(NON_ASCII_TEST),
    `deltaPaths missed ${NON_ASCII_TEST} (got: ${sel.deltaPaths.join(", ")})`,
  );
  assert.ok(
    sel.inputs.some((p) => path.basename(p) === path.basename(NON_ASCII_TEST)),
    `inputs missed ${NON_ASCII_TEST} (got: ${sel.inputs.join(", ")})`,
  );
  for (const p of sel.deltaPaths) assertRawPath(p, "deltaPaths entry");
});

// ⑥ check-set-after-change-check --diff: a quoted changed path matches no declared glob ⇒ the
//    "which checks must run" set under-counts. Runs the REAL CLI as a child (same PATH ⇒ the
//    negative-control shim reaches it too).
function runCheckSet(dir, base) {
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", CHECK_SET, "--root", dir, "--diff", base, "--json"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  assert.equal(r.status, 0, `check-set-after-change-check exited ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

test("AC2-⑥ check-set-after-change-check --diff keeps the raw non-ASCII changed path", () => {
  const out = runCheckSet(fixture.dir, fixture.base);
  const changedFiles = out.results.map((r) => r.changedFile);
  assert.ok(changedFiles.includes(TASK_FILE), `changed set missed ${TASK_FILE} (got: ${changedFiles.join(", ")})`);
  for (const f of changedFiles) assertRawPath(f, "check-set changedFile");
});

// ④b the shared shell itself: a path read back through `git()` is raw (guards the fix at its one place).
test("AC2-④b defect-latency-pair git() returns raw UTF-8 paths for --name-only", () => {
  const out = git(fixture.dir, ["log", "-1", "--name-only", "--format=", fixture.taskOnlySha]).stdout;
  const line = out.split("\n").map((s) => s.trim()).filter(Boolean)[0];
  assert.equal(line, TASK_FILE, `git() --name-only returned ${JSON.stringify(line)}`);
});
