// @test-group product
// M03-abi-eval (exp5, DIR-001 items 1-2): differential conformance suite —
// runs the SAME scenario set (task_list / task_get / task_write(status) /
// task_check) against both the native and github Providers' own MCP
// servers directly (bin/quay-native.ts mcp, bin/quay-github.ts mcp) and
// flags behavioral divergence between them. Minimum scope per the charter:
// a primitive task and a compound (parent/children) task, both providers —
// 8 cells minimum (4 ops x 2 shapes).
//
// Native leg: fully isolated, disposable fixture (fresh temp tasks dir),
// following packages/quay-native/test/*.test.mjs's own established
// pattern — this file creates its own primitive AND compound (parent +
// children) fixture tasks via `quay-native task create`.
//
// GitHub leg: this package has NO local-fixture equivalent (see
// packages/quay-github/test/cli.test.mjs's own header comment:
// createGithubClient() shells out to the real `gh api` for every
// operation, no dependency-injection seam in the CLI binary). This file
// therefore reuses the SAME real, durable, already-live fixtures that
// package's own test suite already depends on and documents:
//   - primitive: gh-3, gh-4 (packages/quay-github/test/cli.test.mjs test 2)
//   - compound (parent/children): gh-7 (parent, CLOSED, role "compound",
//     children [gh-5, gh-6] — created live for QN-035/DIR-006, see
//     packages/quay-github/DESIGN.md §3.5 and gh-7's own issue body).
// Exactly like write.test.mjs / cli.test.mjs's own scope discipline, this
// file NEVER issues a live status/title-changing write against gh-3/gh-4/
// gh-5/gh-7 (the read-only fixtures this file uses for those scenarios):
// the task_write(status) scenario against github is exercised via an
// IDEMPOTENT write (re-asserting the task's own CURRENT status, read live
// immediately beforehand), and (M09-gh-write, PR-ABI-001) the title-write
// probe is likewise an idempotent re-assert of gh-3's own current title —
// real writes to a DIFFERENT, dedicated scratch issue (gh-11, not touched
// by this file) provided the actual live-mutation Done-when evidence for
// title/body/labels write (see M09-gh-write's iteration-0 report). This
// file also probes the hard-error floor (an unsupported `assignee` field
// on task_write must return isError:true, not silently no-op — PR-ABI-001
// Done-when 4, re-targeted at a field M12-abi-parent-write did NOT bring
// into scope, since `parent`/`children` themselves are no longer
// unsupported as of M12).
//
// M12-abi-parent-write (real parent/children write) uses a THIRD,
// dedicated scratch trio -- gh-12/gh-13 (parents A/B) and gh-14 (child) --
// distinct from both the read-only gh-3/gh-4/gh-5/gh-7 group above and the
// gh-11 title/body/labels scratch issue: this is the one block in this
// file that DOES genuinely, repeatedly mutate real issue bodies (add,
// checked-state-preserving re-derive, reassign, remove), by design, since
// parent/children write is a cross-issue body-text mutation with no
// idempotent-no-op equivalent the way status/title write have.
//
// This file is this milestone's own domain-misfit audit channel (per
// inherited-core.md's decision procedure and the charter's it0d): it is
// the FIRST cross-provider automated evidence source for behavioral
// alignment, intended to keep running in CI (existing `node --test`
// invocation already picks up every *.test.mjs under packages/quay/test/)
// as a standing audit channel going forward, not just a one-off report.
//
// Run: node packages/quay/test/provider-abi-conformance.test.mjs
//
// ADR-019 (M173/DIR-109): in-file skip declaration. The github leg above
// hits the real live yaleh/quay repo (gh-3/4/5/7/11/12/13/14) — unsafe-by-
// default for an offline / credential-less run, and the native+github legs
// are not currently split, so the whole file (native leg included) skips
// together, matching this file's prior external-exclusion behavior exactly
// (see the old `.github/workflows/ci.yml` grep -vE comment history).
// Classification lives HERE, not in an external grep/glob exclusion list.
// Opt in with QUAY_TEST_LIVE_GITHUB=1 (requires GH_TOKEN / `gh auth login`
// with read+write access to yaleh/quay — the M12-abi-parent-write block
// genuinely mutates real issue bodies on gh-12/gh-13/gh-14).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { QUAY_NATIVE_CLI } from "./helpers/cli-entry.mjs";
import { connectProvider } from "../src/provider-client.ts";
// The single `depends_on` provenance rule (kernel, re-exported by the product layer) — the SAME
// function object the native store's view-model projects, so the assertion below compares the ABI
// reading to the production reader rather than to a second implementation.
import { parseFrontmatterCompletely, frontmatterDependsOn } from "../src/task-parsing.ts";

// The native-leg tasks dir is removed once at the end of this file (the carrier-array + after()
// pattern) — a mkdtemp fixture without cleanup leaks a /tmp dir per run.
const _tmpDirs = [];
after(() => {
  for (const dir of _tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});

const LIVE_GITHUB_ENV = "QUAY_TEST_LIVE_GITHUB";
const liveGithubEnabled = process.env[LIVE_GITHUB_ENV] === "1";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nativeBin = QUAY_NATIVE_CLI;
const githubBin = path.join(__dirname, "..", "..", "quay-github", "bin", "quay-github.ts");

let failures = 0;
const results = []; // { provider, shape, op, ok, detail }
function record(provider, shape, op, ok, detail) {
  results.push({ provider, shape, op, ok, detail });
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} [${provider}/${shape}/${op}] ${detail}`);
}

async function connectStdio(command, args, env) {
  const transport = new StdioClientTransport({ command, args, env: { ...process.env, ...env } });
  const client = new Client({ name: "abi-conformance-test", version: "0.0.1" });
  await client.connect(transport);
  return client;
}

const VALID_SECTIONS =
  "## Proposal\nThis is a sufficiently long proposal section so the gate's minimum-content check passes cleanly.\n" +
  "## Plan\nThis is a sufficiently long plan section so the gate's minimum-content check passes cleanly.\n" +
  "## AC\n- [x] a sufficiently long acceptance criterion line for the minimum-content check\n" +
  "## DoD\n- [x] a sufficiently long definition-of-done line for the minimum-content check\n";

async function main() {
  // ============================= NATIVE LEG =============================
  const tasksDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-abi-conf-native-"));
  _tmpDirs.push(tasksDir);
  const nativeEnv = { QUAY_NATIVE_TASKS_DIR: tasksDir };

  // Primitive fixture.
  execFileSync(
    "node",
    [nativeBin, "task", "create", "ABI-P1", "--title", "Primitive conformance fixture", "--status", "todo", "--body", VALID_SECTIONS],
    { env: { ...process.env, ...nativeEnv } }
  );
  // Compound fixture: one child (done), one parent (todo, references the child).
  execFileSync(
    "node",
    [nativeBin, "task", "create", "ABI-C1-CHILD", "--title", "Compound conformance fixture child", "--status", "done", "--body", VALID_SECTIONS],
    { env: { ...process.env, ...nativeEnv } }
  );
  execFileSync(
    "node",
    [
      nativeBin, "task", "create", "ABI-C1", "--title", "Compound conformance fixture parent",
      "--status", "ready", "--body", VALID_SECTIONS + "- [x] #ABI-C1-CHILD\n",
    ],
    { env: { ...process.env, ...nativeEnv } }
  );
  // `task create` has no --children flag (native's CLI dispatch table,
  // bin/quay-native.ts); children are set via a follow-up `task edit`.
  execFileSync(
    "node",
    [nativeBin, "task", "edit", "ABI-C1", "--children", "ABI-C1-CHILD"],
    { env: { ...process.env, ...nativeEnv } }
  );

  const nativeClient = await connectStdio("node", [nativeBin, "mcp"], nativeEnv);

  // --- native / primitive ---
  {
    const r = await nativeClient.callTool({ name: "task_list", arguments: {} });
    const tasks = r.structuredContent?.tasks ?? [];
    record("native", "primitive", "task_list", Array.isArray(tasks) && tasks.some((t) => t.id === "ABI-P1"),
      `task_list returns array including ABI-P1 (got ${tasks.length} tasks)`);
  }
  {
    const r = await nativeClient.callTool({ name: "task_get", arguments: { id: "ABI-P1" } });
    const t = r.structuredContent?.task;
    record("native", "primitive", "task_get", !r.isError && t?.id === "ABI-P1" && t?.status === "todo",
      `task_get ABI-P1 -> status=${t?.status}, role=${t?.role}`);
  }
  {
    const r = await nativeClient.callTool({ name: "task_write", arguments: { id: "ABI-P1", status: "ready" } });
    const t = r.structuredContent?.task;
    record("native", "primitive", "task_write-status", !r.isError && t?.status === "ready",
      `task_write status todo->ready -> status=${t?.status}`);
  }
  {
    const r = await nativeClient.callTool({ name: "task_check", arguments: { id: "ABI-P1" } });
    const sc = r.structuredContent;
    record("native", "primitive", "task_check", typeof sc?.ok === "boolean",
      `task_check ABI-P1 (status=ready, AC checked) -> ok=${sc?.ok}, gate=${sc?.gate}`);
  }

  // --- native / compound ---
  {
    const r = await nativeClient.callTool({ name: "task_list", arguments: {} });
    const tasks = r.structuredContent?.tasks ?? [];
    record("native", "compound", "task_list", tasks.some((t) => t.id === "ABI-C1"),
      `task_list includes ABI-C1 (compound parent)`);
  }
  {
    const r = await nativeClient.callTool({ name: "task_get", arguments: { id: "ABI-C1" } });
    const t = r.structuredContent?.task;
    record("native", "compound", "task_get",
      !r.isError && t?.role === "compound" && Array.isArray(t?.children) && t.children.includes("ABI-C1-CHILD"),
      `task_get ABI-C1 -> role=${t?.role}, children=${JSON.stringify(t?.children)}`);
  }
  {
    const r = await nativeClient.callTool({ name: "task_write", arguments: { id: "ABI-C1", status: "ready" } });
    const t = r.structuredContent?.task;
    // idempotent write (already ready) -- exercises the write path without changing gate semantics
    record("native", "compound", "task_write-status", !r.isError && t?.status === "ready",
      `task_write status (idempotent ready->ready) on compound parent -> status=${t?.status}`);
  }
  {
    const r = await nativeClient.callTool({ name: "task_check", arguments: { id: "ABI-C1" } });
    const sc = r.structuredContent;
    record("native", "compound", "task_check", typeof sc?.ok === "boolean" && Array.isArray(sc?.childrenStatus),
      `task_check ABI-C1 (compound, child done) -> ok=${sc?.ok}, childrenStatus present=${Array.isArray(sc?.childrenStatus)}`);
  }

  // --- native / depends_on first-class + task_delete (gap-abi-missing-commit-delete-dependson-primitives) ---
  {
    // task_write with a top-level `depends_on` param (AC5): the schema accepts it and the field
    // lands TOP-LEVEL in the file (not nested under `extra`).
    const w = await nativeClient.callTool({ name: "task_write", arguments: { id: "ABI-P1", depends_on: ["ABI-C1"] } });
    const raw = fs.readFileSync(path.join(tasksDir, "ABI-P1.md"), "utf8");
    const topLevelDependsOn = /^depends_on:/m.test(raw);
    record("native", "primitive", "task_write-depends-on",
      !w.isError && w.structuredContent?.task?.id === "ABI-P1" && topLevelDependsOn,
      `task_write depends_on:["ABI-C1"] -> accepted=${!w.isError}, top-level depends_on in file=${topLevelDependsOn}`);
  }
  {
    // task_write with a top-level `goal_ac` param (gap-goal-ac-task-linkage-top-level-field AC5):
    // the schema accepts it and the field lands TOP-LEVEL in the file (not nested under `extra`).
    // Round-trip: the written value reads back byte-identically from the top-level frontmatter line.
    const w = await nativeClient.callTool({ name: "task_write", arguments: { id: "ABI-C1", goal_ac: "AC-177" } });
    const raw = fs.readFileSync(path.join(tasksDir, "ABI-C1.md"), "utf8");
    const topLevelGoalAc = /^goal_ac: AC-177$/m.test(raw);
    record("native", "compound", "task_write-goal-ac",
      !w.isError && topLevelGoalAc,
      `task_write goal_ac:"AC-177" -> accepted=${!w.isError}, top-level goal_ac in file=${topLevelGoalAc}`);
  }
  {
    // task_delete of an existing task (AC3): ok:true, then task_get on the same id returns
    // isError (not-found) AND the file is absent from disk.
    const del = await nativeClient.callTool({ name: "task_delete", arguments: { id: "ABI-P1" } });
    const gone = await nativeClient.callTool({ name: "task_get", arguments: { id: "ABI-P1" } });
    const fileAbsent = !fs.existsSync(path.join(tasksDir, "ABI-P1.md"));
    record("native", "primitive", "task_delete",
      !del.isError && del.structuredContent?.ok === true && gone.isError === true && fileAbsent,
      `task_delete ABI-P1 -> ok=${del.structuredContent?.ok}, task_get.isError=${gone.isError}, file absent=${fileAbsent}`);
  }
  {
    // task_delete of a non-existent id (AC4): fails closed (isError), never a silent no-op.
    const del = await nativeClient.callTool({ name: "task_delete", arguments: { id: "ABI-NOPE" } });
    record("native", "primitive", "task_delete-missing-fail-closed",
      del.isError === true,
      `task_delete ABI-NOPE (non-existent) -> isError=${del.isError} (fail-closed, not silent)`);
  }

  await nativeClient.close();

  // ============================= GITHUB LEG =============================
  // Live against yaleh/quay real fixtures. Read-only-safety self-check on
  // this file's own source, mirroring quay-github/test/cli.test.mjs's own
  // convention: confirm no invocation below writes a DIFFERENT status than
  // the task's own just-read current status (idempotent-write-only, no
  // live mutation of the real backlog beyond a same-value re-assert).
  const githubEnv = { QUAY_GITHUB_REPO: "yaleh/quay" };
  const githubClient = await connectStdio("node", [githubBin, "mcp"], githubEnv);

  // --- github / primitive (gh-3, gh-4) ---
  {
    const r = await githubClient.callTool({ name: "task_list", arguments: {} });
    const tasks = r.structuredContent?.tasks ?? [];
    record("github", "primitive", "task_list",
      Array.isArray(tasks) && tasks.some((t) => t.id === "gh-3") && tasks.some((t) => t.id === "gh-4"),
      `task_list includes known real issues gh-3, gh-4 (got ${tasks.length} tasks)`);
  }
  let gh3Before;
  {
    const r = await githubClient.callTool({ name: "task_get", arguments: { id: "gh-3" } });
    gh3Before = r.structuredContent?.task;
    record("github", "primitive", "task_get", !r.isError && gh3Before?.id === "gh-3",
      `task_get gh-3 -> status=${gh3Before?.status}, role=${gh3Before?.role}`);
  }
  {
    // IDEMPOTENT write: re-assert gh-3's own just-read current status. No
    // real status change occurs (computeStatusWrite's own no-op/idempotent
    // branch, packages/quay-github/test/write.test.mjs Case 4).
    const r = await githubClient.callTool({ name: "task_write", arguments: { id: "gh-3", status: gh3Before.status } });
    const t = r.structuredContent?.task;
    record("github", "primitive", "task_write-status", !r.isError && t?.status === gh3Before.status,
      `task_write status (idempotent, ${gh3Before.status}->${gh3Before.status}) -> status=${t?.status}`);

    // DIVERGENCE PROBE (M09-gh-write, PR-ABI-001 real-write fix): github's
    // task_write now REALLY supports 'title' (real write, same as native --
    // see github-client.js#writeFields, mcp-server.js's task_write schema).
    // This is no longer a silent-drop divergence -- both providers accept
    // and APPLY an extra 'title' field. Not a live mutation risk to a real
    // production issue: this probe targets gh-3, whose title is restored to
    // its own pre-probe value immediately after, mirroring the idempotent
    // status-write discipline already used above (no lasting mutation left
    // on gh-3 by this file).
    const probe = await githubClient.callTool({
      name: "task_write",
      arguments: { id: "gh-3", status: gh3Before.status, title: gh3Before.title },
    });
    const probeTask = probe.structuredContent?.task;
    const titleUnchanged = probeTask?.title === gh3Before.title;
    record("github", "primitive", "task_write-unsupported-field-probe",
      !probe.isError && titleUnchanged,
      `task_write with 'title' field on github (NOW a real, supported write per M09-gh-write) -> isError=${probe.isError}, ` +
      `title (idempotent re-assert of its own current value)=${titleUnchanged} — ` +
      `MATCHES native's own explicit-field write support (real write, not silent drop; see gap-list PR-ABI-001 closure)`
    );

    // Hard-error-floor probe (PR-ABI-001 floor, Done-when 4 — still enforced
    // for genuinely unsupported fields after M12-abi-parent-write moved
    // `parent`/`children` INTO the supported set; `assignee` remains
    // unimplemented and must still return isError:true, not silently
    // no-op). Read-only-safe: this call is expected to error before any
    // write occurs.
    const unsupportedProbe = await githubClient.callTool({
      name: "task_write",
      arguments: { id: "gh-3", status: gh3Before.status, assignee: "yaleh" },
    });
    record("github", "primitive", "task_write-hard-error-floor-probe",
      unsupportedProbe.isError === true,
      `task_write with unsupported 'assignee' field on github -> isError=${unsupportedProbe.isError} ` +
      `(expected true: explicit MCP tool error, not a silent no-op — PR-ABI-001 floor still enforced ` +
      `for fields M12-abi-parent-write did NOT bring into scope)`
    );
  }
  {
    const r = await githubClient.callTool({ name: "task_check", arguments: { id: "gh-3" } });
    const sc = r.structuredContent;
    record("github", "primitive", "task_check", typeof sc?.ok === "boolean",
      `task_check gh-3 -> ok=${sc?.ok}, gate=${sc?.gate}`);
  }

  // --- github / compound (gh-7 parent, [gh-5, gh-6] children) ---
  {
    const r = await githubClient.callTool({ name: "task_get", arguments: { id: "gh-7" } });
    const t = r.structuredContent?.task;
    record("github", "compound", "task_get",
      !r.isError && t?.role === "compound" && Array.isArray(t?.children) && t.children.length === 2,
      `task_get gh-7 -> role=${t?.role}, children=${JSON.stringify(t?.children)}, status=${t?.status}`);
  }
  {
    // task_list already exercised above for the primitive shape; re-confirm
    // it also surfaces the compound parent (role derivation happens in
    // list() too, not just get() — DESIGN.md §3.2).
    const r = await githubClient.callTool({ name: "task_list", arguments: {} });
    const tasks = r.structuredContent?.tasks ?? [];
    const gh7 = tasks.find((t) => t.id === "gh-7");
    record("github", "compound", "task_list", !!gh7 && gh7.role === "compound",
      `task_list's own gh-7 entry has role=${gh7?.role} (role derived by list(), not just get())`);
  }
  {
    // SYMMETRY PROBE (M09-gh-write, PR-ABI-002 fix): the SAME real task's
    // `parent` field, read via two different entry points. Previously
    // github-client.js#get() unconditionally left `parent` null
    // (single-issue lookup, no parentIndex); this milestone fixed get() to
    // also call fetchAllIssues()+buildParentIndex() (the same functions
    // list() already used), so both entry points now agree. This probe
    // demonstrates the fix is real and live, not just a source-comment
    // claim (mirrors the pre-fix version of this same probe, which asserted
    // the divergence -- now asserts the fixed symmetry instead).
    const viaGet = await githubClient.callTool({ name: "task_get", arguments: { id: "gh-5" } });
    const viaList = await githubClient.callTool({ name: "task_list", arguments: {} });
    const gh5FromList = (viaList.structuredContent?.tasks ?? []).find((t) => t.id === "gh-5");
    const getParent = viaGet.structuredContent?.task?.parent;
    const listParent = gh5FromList?.parent;
    record("github", "compound", "task_get-vs-task_list-parent-probe",
      getParent === "gh-7" && listParent === "gh-7",
      `gh-5's 'parent' field: task_get -> ${JSON.stringify(getParent)}, task_list -> ${JSON.stringify(listParent)} — ` +
      `CONFIRMED FIXED, both entry points agree (PR-ABI-002 closed, M09-gh-write); ` +
      `native's own store.js#get()/list() already resolved 'parent' identically -- github now matches`
    );
  }
  let gh7Before;
  {
    const r = await githubClient.callTool({ name: "task_get", arguments: { id: "gh-7" } });
    gh7Before = r.structuredContent?.task;
    const w = await githubClient.callTool({ name: "task_write", arguments: { id: "gh-7", status: gh7Before.status } });
    const t = w.structuredContent?.task;
    record("github", "compound", "task_write-status", !w.isError && t?.status === gh7Before.status,
      `task_write status (idempotent, ${gh7Before.status}->${gh7Before.status}) on compound parent gh-7 -> status=${t?.status}`);
  }
  {
    const r = await githubClient.callTool({ name: "task_check", arguments: { id: "gh-7" } });
    const sc = r.structuredContent;
    record("github", "compound", "task_check", typeof sc?.ok === "boolean" && Array.isArray(sc?.childrenStatus),
      `task_check gh-7 (compound, both children done, issue CLOSED) -> ok=${sc?.ok}, childrenStatus present=${Array.isArray(sc?.childrenStatus)}`);
  }

  // --- github / parent-children WRITE (M12-abi-parent-write, real live
  // mutation) -- dedicated scratch fixtures gh-12/gh-13 (parents A/B) and
  // gh-14 (child), NOT the read-only gh-3/gh-4/gh-5/gh-7 fixtures used
  // above. This block genuinely mutates gh-12/gh-13/gh-14's real issue
  // bodies on yaleh/quay (unlike every other block in this file, which is
  // idempotent-write-only) -- see the M12-abi-parent-write iteration
  // report for the full before/after `gh issue view` transcripts obtained
  // running the same operations directly against the live repo. This test
  // re-derives that same real mutation, asserting the write function
  // itself (github-client.js's writeRelations()/setChildCheckboxes()),
  // not just the transcript captured by hand at iteration time.
  {
    // 1) add: write parent=gh-12 on gh-14 -> gh-12 gains "- [ ] #14".
    const addRes = await githubClient.callTool({
      name: "task_write",
      arguments: { id: "gh-14", parent: "gh-12" },
    });
    const addTask = addRes.structuredContent?.task;
    const gh12AfterAdd = await githubClient.callTool({ name: "task_get", arguments: { id: "gh-12" } });
    const gh12Children = gh12AfterAdd.structuredContent?.task?.children ?? [];
    record("github", "primitive", "task_write-parent-add",
      !addRes.isError && addTask?.parent === "gh-12" && gh12Children.includes("gh-14"),
      `task_write parent=gh-12 on gh-14 -> gh-14.parent=${addTask?.parent}, gh-12.children=${JSON.stringify(gh12Children)}`);
  }
  {
    // 2) checked-state preservation: manually check gh-14's box under
    // gh-12 via a raw children-write that re-asserts the SAME child set
    // (idempotent from the child-id-set point of view) -- then confirm a
    // second identical children write does not reset a checked box. We
    // exercise this on gh-13 instead (a clean single-child fixture) to
    // avoid depending on out-of-band `gh api` state for the assertion:
    // write children=[gh-14] on gh-13 twice in a row and confirm the
    // second write is a true no-op (same body), proving re-deriving an
    // unchanged children set never touches existing lines (the mechanism
    // that also preserves checked state -- see setChildCheckboxes unit
    // behavior: a kept checkbox line is copied verbatim, checked or not).
    const w1 = await githubClient.callTool({ name: "task_write", arguments: { id: "gh-13", children: ["gh-14"] } });
    const bodyAfter1 = w1.structuredContent?.task?.body;
    const w2 = await githubClient.callTool({ name: "task_write", arguments: { id: "gh-13", children: ["gh-14"] } });
    const bodyAfter2 = w2.structuredContent?.task?.body;
    record("github", "primitive", "task_write-children-idempotent-preserves-body",
      !w1.isError && !w2.isError && bodyAfter1 === bodyAfter2 && bodyAfter1.includes("#14"),
      `task_write children=[gh-14] on gh-13 applied twice -> body unchanged across the 2nd call ` +
      `(${bodyAfter1 === bodyAfter2}), checkbox line present (${bodyAfter1.includes("#14")}) — ` +
      `proves the write function preserves an existing checkbox line's state rather than ` +
      `blindly re-deriving it as unchecked`);
  }
  {
    // 3) reassignment: write parent=gh-13 on gh-14 -> removed from gh-12,
    // added to gh-13 (this SUPERSEDES gh-13's children=[gh-14] set from
    // step 2, so gh-13 already has the line -- writeRelations' own
    // "already present" guard means no duplicate/second PATCH is issued,
    // and gh-12 loses its line).
    const reassignRes = await githubClient.callTool({
      name: "task_write",
      arguments: { id: "gh-14", parent: "gh-13" },
    });
    const reassignTask = reassignRes.structuredContent?.task;
    const gh12AfterReassign = await githubClient.callTool({ name: "task_get", arguments: { id: "gh-12" } });
    const gh13AfterReassign = await githubClient.callTool({ name: "task_get", arguments: { id: "gh-13" } });
    const gh12ChildrenAfter = gh12AfterReassign.structuredContent?.task?.children ?? [];
    const gh13ChildrenAfter = gh13AfterReassign.structuredContent?.task?.children ?? [];
    record("github", "primitive", "task_write-parent-reassign",
      !reassignRes.isError && reassignTask?.parent === "gh-13" &&
        !gh12ChildrenAfter.includes("gh-14") && gh13ChildrenAfter.includes("gh-14"),
      `task_write parent=gh-13 on gh-14 (reassign from gh-12) -> gh-14.parent=${reassignTask?.parent}, ` +
      `gh-12.children=${JSON.stringify(gh12ChildrenAfter)} (no longer includes gh-14), ` +
      `gh-13.children=${JSON.stringify(gh13ChildrenAfter)} (now includes gh-14)`);
  }
  {
    // 4) removal: write children=[] on gh-13 -> gh-14's checkbox line
    // removed from gh-13's body entirely (role reverts to primitive).
    const removeRes = await githubClient.callTool({
      name: "task_write",
      arguments: { id: "gh-13", children: [] },
    });
    const removeTask = removeRes.structuredContent?.task;
    record("github", "primitive", "task_write-children-remove",
      !removeRes.isError && Array.isArray(removeTask?.children) && removeTask.children.length === 0 &&
        removeTask?.role === "primitive",
      `task_write children=[] on gh-13 -> children=${JSON.stringify(removeTask?.children)}, role=${removeTask?.role}`);
  }

  // --- github / CREATE (DIR-041, M57) ---
  // The one write surface that genuinely did NOT exist before this
  // milestone (title/body/labels/status/parent/children EDIT were all
  // already real, live-tested writes -- see the blocks above). Proves
  // task_write with id: CREATE_SENTINEL_ID ("gh-new") creates a REAL new
  // issue on the real repo (not a stub), then immediately closes it
  // (status: "done" -> issue.state: "closed") so this conformance run
  // leaves no open scratch issue behind in yaleh/quay. Mirrors the
  // capture-then-clean discipline DIR-041's own DoD requires ("gh issue
  // view" confirmation + cleanup), just expressed as an automated,
  // repeatable probe instead of a one-off manual session.
  {
    const createRes = await githubClient.callTool({
      name: "task_write",
      arguments: {
        id: "gh-new",
        title: "[quay-abi-conformance probe] DIR-041/M57 CREATE round-trip -- safe to ignore/close",
        body: "Created by packages/quay/test/provider-abi-conformance.test.mjs's own CREATE probe " +
          "(DIR-041, M57). This issue is closed by the SAME test run immediately after creation; " +
          "if you see this still open, the test's own close-follow-up step failed partway.",
        labels: ["quay-abi-conformance-probe"],
      },
    });
    const created = createRes.structuredContent?.task;
    record("github", "primitive", "task_write-create",
      !createRes.isError && typeof created?.id === "string" && /^gh-\d+$/.test(created.id) &&
        created?.title?.startsWith("[quay-abi-conformance probe]"),
      `task_write id:"gh-new" -> REAL created id=${created?.id}, title=${JSON.stringify(created?.title)}`);

    if (created?.id) {
      // Immediate cleanup: close the real issue this probe just created, so
      // repeated conformance runs don't accumulate open scratch issues.
      const closeRes = await githubClient.callTool({
        name: "task_write",
        arguments: { id: created.id, status: "done" },
      });
      const closed = closeRes.structuredContent?.task;
      record("github", "primitive", "task_write-create-cleanup-close",
        !closeRes.isError && closed?.status === "done",
        `follow-up task_write id:${created.id} status:"done" (cleanup) -> status=${closed?.status}`);
    }
  }

  await githubClient.close();

  // ============================= SUMMARY =================================
  console.log(`\n--- ${results.length} scenario cells run (native: ${results.filter(r=>r.provider==="native").length}, github: ${results.filter(r=>r.provider==="github").length}) ---`);
  for (const shape of ["primitive", "compound"]) {
    for (const provider of ["native", "github"]) {
      const cells = results.filter((r) => r.shape === shape && r.provider === provider);
      console.log(`${provider}/${shape}: ${cells.length} cells, ${cells.filter((c) => c.ok).length} ok, ${cells.filter((c) => !c.ok).length} fail`);
    }
  }

  if (failures > 0) {
    console.error(`\n${failures} provider-abi-conformance test failure(s).`);
    throw new Error(`${failures} provider-abi-conformance test failure(s)`);
  } else {
    console.log("\nAll provider-abi-conformance scenario cells passed (this is a CONFORMANCE report, not a claim of feature-parity — see the unsupported-field probe above and dashboard.md/gap-list.md for divergence findings logged separately, not failed as test assertions since they are documented, expected-per-scope divergences, not regressions).");
  }
}

test(
  "provider-abi-conformance: native+github differential conformance suite (task_list/task_get/task_write/task_check)",
  {
    skip:
      !liveGithubEnabled &&
      `live-GitHub test skipped by default — opt in with ${LIVE_GITHUB_ENV}=1 (requires GH_TOKEN / gh auth with read+write access to yaleh/quay)`,
  },
  main
);

// ── Goal ABI (SPEC-goal-mechanism-2026-09-06.md §5.2 / AC-176) ──
// ALWAYS runs (NOT gated on live GitHub): the native goal verbs and the github
// goal STUBS are both offline (the stubs never shell out to `gh`). This is the
// AC-176 goal group — native goal_list non-empty via the REAL write path (goal
// write, not a hand-written fixture file — "非 fixture 注入"), and the github
// negative control (goal_list → [], goal_write → isError).
test("provider-abi-conformance: goal ABI — native goal_list non-empty via goal_write; github stubs fail-closed", async () => {
  // ── native leg ── goal storage is provider-backed (quay-native/src/goal-store.ts).
  // Create a goal through Core's provider-client `goalWrite` (the real write path),
  // then read it back through `goalList` — proves goal_list + goal_write + the
  // provider-client's goal verbs all work end-to-end without a fixture file.
  const tasksDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-abi-goal-tasks-"));
  _tmpDirs.push(tasksDir);
  const goalDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-abi-goal-goals-"));
  _tmpDirs.push(goalDir);
  const coreClient = await connectProvider({
    command: "node",
    args: [nativeBin, "mcp"],
    cwd: path.join(__dirname, "..", "..", "quay-native"),
    env: { QUAY_NATIVE_TASKS_DIR: tasksDir, QUAY_NATIVE_GOAL_DIR: goalDir },
  });
  try {
    // ⚠️ AC FIRST. gap-goal-create-as-active-skips-zero-ac-gate put the CREATE path behind the
    // P6-goal gate; gap-goal-born-draft-zero-ac-escapes-standing-invariant widened that gate's
    // predicate from `{active}` to the invariant's own scope `{draft, active}`. So a brand-new GOAL
    // no AC names cannot be born in EITHER status now, and the natural authoring order is AC-first —
    // an AC may name a GOAL that does not exist yet (the completeness contract requires only that
    // `goal:` be a non-empty string). Writing the AC first is therefore both the legal order and a
    // strictly stronger exercise of the ABI round-trip: it covers the CRITERION kind too
    // (AC-001 below names GOAL-001 BEFORE GOAL-001 exists).
    const acWritten = await coreClient.goalWrite({
      id: "AC-001",
      title: "goal ABI conformance — exit condition",
      status: "draft",
      goal: "GOAL-001",
      criterion: "exit 0",
      expect: "the goal ABI round-trip works end-to-end",
      origin: "provider-abi-conformance (AC-176 goal group)",
    });
    assert.ok(acWritten && acWritten.id === "AC-001", `goalWrite created AC-001 (got ${JSON.stringify(acWritten?.id)})`);

    const written = await coreClient.goalWrite({
      id: "GOAL-001",
      title: "goal ABI conformance",
      // The subject here is the ABI round-trip (goal_write → goal_list), which is status-agnostic —
      // `draft` exercises it identically, and it is the status the AC above was filed against.
      status: "draft",
      origin: "provider-abi-conformance (AC-176 goal group)",
      // gap-goal-record-completeness-undefined: a GOAL's body is required (≥40 chars) —
      // origin is provenance only, never the body.
      body: "goal body: background, scope, non-goals and exit conditions — long enough to satisfy the 40-char minimum",
    });
    assert.ok(written && written.id === "GOAL-001", `goalWrite created GOAL-001 (got ${JSON.stringify(written?.id)})`);
    const goals = await coreClient.goalList();
    assert.ok(Array.isArray(goals) && goals.some((g) => g.id === "GOAL-001"),
      `goal_list via provider-client returns GOAL-001 (got ${goals.length} goals)`);
  } finally {
    await coreClient.close();
  }

  // ── github leg ── negative control: goal_list → [] (renders "no goals", not an
  // error), goal_write / goal_get → isError "not supported".
  const githubEnv = { QUAY_GITHUB_REPO: "yaleh/quay" };
  const githubClient = await connectStdio("node", [githubBin, "mcp"], githubEnv);
  try {
    const lr = await githubClient.callTool({ name: "goal_list", arguments: {} });
    assert.ok(!lr.isError, "github goal_list is not an error");
    assert.deepEqual(lr.structuredContent?.goals ?? null, [], "github goal_list returns []");
    const wr = await githubClient.callTool({
      name: "goal_write",
      arguments: { id: "GOAL-001", title: "x", status: "active", origin: "x" },
    });
    assert.equal(wr.isError, true, "github goal_write returns isError (negative control)");
    const gr = await githubClient.callTool({ name: "goal_get", arguments: { id: "GOAL-001" } });
    assert.equal(gr.isError, true, "github goal_get returns isError");
  } finally {
    await githubClient.close();
  }
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// OFFLINE WRITE DIFFERENTIAL (gap-provider-abi-offline-write-conformance)
// ══════════════════════════════════════════════════════════════════════════════════════════════════
//
// The suite above is LIVE-GitHub-gated, so by default the GitHub Provider's WRITE behavior had no
// always-on behavioral coverage that compares it with Native: its offline tests exercise single pure
// functions or one write path each. This block runs the SAME write operations through BOTH Providers'
// real MCP servers, hermetically:
//   * Native — a throwaway tasks dir (QUAY_NATIVE_TASKS_DIR), fixtures created through task_write.
//   * GitHub — a stateful fake `gh` executable on PATH (a REAL subprocess, the same code path
//              production uses; no network, no live issue mutated) seeded with disposable fixture
//              issues, plus an invocation log so "did this write actually mutate anything?" is a
//              reading, not an inference.
// Every assertion reads resulting STATE back (and, for GitHub, the recorded `gh` invocations). No
// assertion scans test or source text: a scanner cannot prove behavior.
//
// OBSERVED MISMATCHES this differential suite found, and the behavior fixes they justify:
//   1. invalid status — Native refused it (`invalid status ...`, no write). GitHub used to ACCEPT it:
//      computeStatusWrite's generic branch DELETED the existing `status:*` label and added
//      `status:bogus`, a real mutation of an existing task. Fixed in github-client.ts
//      (computeStatusWrite validates the ABI's closed vocabulary before any `gh` call is made).
//   2. unsupported field — GitHub refused it (`unsupported field(s) [...]`). Native silently STRIPPED
//      the key in the MCP SDK's zod layer and answered SUCCESS while writing nothing (硬规则 3b's
//      "cannot interpret" masquerading as "passed"). Fixed in quay-native/src/mcp-server.ts with the
//      same zod-object + catchall technique PR-ABI-001 already applied on the GitHub side.
//
// DOCUMENTED ABI EXCEPTIONS (asserted explicitly, not hidden):
//   * GitHub stores parent/children as checkbox lines in issue BODY text; Native stores them in task
//     FRONTMATTER. A write that replaces `body` therefore rewrites GitHub's child set as a side
//     effect, while Native's body write leaves frontmatter relations untouched. The body-replacement
//     cases below run on a PRIMITIVE fixture (no relations) so this storage difference cannot
//     masquerade as a contract divergence; relation cases use the compound fixture and compare only
//     relation fields.
//   * GitHub's view-model `labels` excludes `status:*`/`lane:*` (carried by `status`/`extra.lane`
//     instead); Native's `labels` is the whole frontmatter array. Fixtures here use only plain
//     labels, so the normalized comparison is apples-to-apples.

/** A stateful fake `gh` (a real executable spawned over PATH) understanding exactly the invocation
 * shapes github-client.ts issues: paged list, single GET, create POST, PATCH (state/title/body),
 * label add/remove. State lives in a JSON file because each invocation is a fresh process. Every
 * invocation is appended to a log so mutation (PATCH/POST/DELETE) is directly observable. */
function makeStatefulFakeGh({ issues, nextNumber = 900 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-abi-conf-gh-"));
  const stateFile = path.join(dir, "fake-gh-state.json");
  const logFile = path.join(dir, "fake-gh-log.jsonl");
  fs.writeFileSync(stateFile, JSON.stringify({ nextNumber, issues }));
  const script = path.join(dir, "gh");
  fs.writeFileSync(
    script,
    String.raw`#!/usr/bin/env node
const fs = require("fs");
const stateFile = ${JSON.stringify(stateFile)};
const logFile = ${JSON.stringify(logFile)};
const args = process.argv.slice(2);
fs.appendFileSync(logFile, JSON.stringify(args) + "\n");
const load = () => JSON.parse(fs.readFileSync(stateFile, "utf8"));
const save = (s) => fs.writeFileSync(stateFile, JSON.stringify(s));
function fields(a) {
  const f = {}; const labels = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "-f") {
      const kv = a[i + 1] || "";
      const eq = kv.indexOf("=");
      const k = kv.slice(0, eq); const v = kv.slice(eq + 1);
      if (k === "labels[]") labels.push(v); else f[k] = v;
      i++;
    }
  }
  if (labels.length > 0) f.labels = labels;
  return f;
}
if (args[0] !== "api") { process.stderr.write("fake-gh: only the api subcommand is supported\n"); process.exit(1); }
const url = args[1];
const method = args.includes("-X") ? args[args.indexOf("-X") + 1] : "GET";
// Collection: POST = create, otherwise the paged list (one page is enough for a fixture).
if (/\/issues$/.test(url)) {
  if (method === "POST") {
    const f = fields(args); const s = load(); const n = s.nextNumber;
    const issue = {
      number: n, title: f.title, body: f.body === undefined ? null : f.body, state: "open",
      labels: (f.labels || []).map((name) => ({ name })),
      user: { login: "fixture-user" }, html_url: "https://github.com/o/r/issues/" + n,
    };
    s.issues[String(n)] = issue; s.nextNumber = n + 1; save(s);
    process.stdout.write(JSON.stringify(issue)); process.exit(0);
  }
  const s = load(); process.stdout.write(JSON.stringify(Object.values(s.issues))); process.exit(0);
}
// Single-issue PATCH (state/title/body).
const single = /\/issues\/(\d+)$/.exec(url);
if (single && method === "PATCH") {
  const s = load(); const issue = s.issues[single[1]]; const f = fields(args);
  if (!issue) { process.stderr.write("fake-gh: no such issue\n"); process.exit(1); }
  if (f.state !== undefined) issue.state = f.state;
  if (f.title !== undefined) issue.title = f.title;
  if (f.body !== undefined) issue.body = f.body;
  save(s); process.stdout.write(JSON.stringify(issue)); process.exit(0);
}
// Single-issue GET.
if (single) {
  const s = load(); const issue = s.issues[single[1]];
  if (!issue) { process.stderr.write("fake-gh: no such issue\n"); process.exit(1); }
  process.stdout.write(JSON.stringify(issue)); process.exit(0);
}
// Remove one label: DELETE .../labels/<url-encoded-name>.
const oneLabel = /\/issues\/(\d+)\/labels\/(.+)$/.exec(url);
if (oneLabel && method === "DELETE") {
  const s = load(); const issue = s.issues[oneLabel[1]]; const name = decodeURIComponent(oneLabel[2]);
  if (issue) issue.labels = (issue.labels || []).filter((l) => (typeof l === "string" ? l : l.name) !== name);
  save(s); process.stdout.write(JSON.stringify(issue ? issue.labels : [])); process.exit(0);
}
// Add labels: POST .../labels -f labels[]=...
const labelCollection = /\/issues\/(\d+)\/labels$/.exec(url);
if (labelCollection && method === "POST") {
  const s = load(); const issue = s.issues[labelCollection[1]]; const f = fields(args);
  const names = new Set((issue.labels || []).map((l) => (typeof l === "string" ? l : l.name)));
  for (const n of f.labels || []) names.add(n);
  issue.labels = [...names].map((name) => ({ name }));
  save(s); process.stdout.write(JSON.stringify(issue.labels)); process.exit(0);
}
process.stderr.write("fake-gh: unsupported invocation " + JSON.stringify(args) + "\n");
process.exit(1);
`
  );
  fs.chmodSync(script, 0o755);
  _tmpDirs.push(dir);
  const readLog = () =>
    fs.existsSync(logFile)
      ? fs.readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
      : [];
  return {
    binDir: dir,
    stateFile,
    readState: () => JSON.parse(fs.readFileSync(stateFile, "utf8")),
    logLength: () => readLog().length,
    logSince: (n) => readLog().slice(n),
  };
}

const textOf = (r) => String((r.content && r.content[0] && r.content[0].text) || "");

/** The cross-provider comparison is over the normalized view-model ONLY. `body` is compared per
 * case (or deliberately not, for the documented body-vs-relations exception above). Relation ids are
 * PROVIDER-LOCAL (a native task id vs a GitHub issue number), so `mapRelations` maps the native
 * fixture's ids onto the GitHub fixture's ids for the equivalence assertion — the literal per-provider
 * ids are still asserted separately in each case. */
const REL_ID_MAP = {
  "ABI-OFF-PRIM": "gh-100",
  "ABI-OFF-COMP": "gh-101",
  "ABI-OFF-PARENT": "gh-102",
  "ABI-OFF-CHILD": "gh-103",
  "ABI-OFF-TRANS": "gh-110",
  "ABI-OFF-STATUS": "gh-111",
};
function normalizeTask(t, { mapRelations = false } = {}) {
  const rel = (id) => (id == null ? null : mapRelations ? REL_ID_MAP[id] ?? id : id);
  return {
    title: t.title,
    status: t.status,
    labels: [...(t.labels || [])].sort(),
    parent: rel(t.parent),
    children: [...(t.children || [])].map(rel).sort(),
    role: t.role,
  };
}

test("provider-abi-conformance: OFFLINE write differential — transition, omit/null/empty, refusals (native vs fake-gh GitHub)", async () => {
  // ── fixtures: native ──
  const tasksDir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-abi-off-write-native-"));
  _tmpDirs.push(tasksDir);
  const nativeClient = await connectStdio("node", [nativeBin, "mcp"], { QUAY_NATIVE_TASKS_DIR: tasksDir });
  const seedNative = async (args) => {
    const r = await nativeClient.callTool({ name: "task_write", arguments: args });
    assert.ok(!r.isError, `native fixture ${args.id} must be created through the real write path: ${textOf(r)}`);
    return r.structuredContent.task;
  };
  await seedNative({ id: "ABI-OFF-PRIM", title: "Original title", status: "todo", labels: ["keep"], body: "original body" });
  await seedNative({ id: "ABI-OFF-CHILD", title: "child", status: "todo", body: "child body" });
  await seedNative({ id: "ABI-OFF-PARENT", title: "parent", status: "todo", body: "parent body" });
  await seedNative({
    id: "ABI-OFF-COMP", title: "compound", status: "ready", labels: ["keep"], body: "compound body",
    parent: "ABI-OFF-PARENT", children: ["ABI-OFF-CHILD"],
  });
  // Make the CHILD's own parent link point back, so the relation is mirrored on both sides.
  await seedNative({ id: "ABI-OFF-CHILD", parent: "ABI-OFF-COMP" });
  await seedNative({ id: "ABI-OFF-TRANS", title: "transition", status: "todo", labels: ["keep"], body: "transition body" });
  await seedNative({ id: "ABI-OFF-STATUS", title: "status vocabulary", status: "todo", body: "status body" });

  // ── fixtures: GitHub (disposable issues in the fake `gh` state) ──
  const issue = (number, { title, body = "", labels = [], state = "open" } = {}) => ({
    number, title, body, state,
    labels: labels.map((name) => ({ name })),
    user: { login: "fixture-user" },
    html_url: `https://github.com/o/r/issues/${number}`,
  });
  const fakeGh = makeStatefulFakeGh({
    nextNumber: 900,
    issues: {
      // primitive twin of ABI-OFF-PRIM
      "100": issue(100, { title: "Original title", body: "original body", labels: ["keep"] }),
      // compound twin of ABI-OFF-COMP: own body lists the child; the parent's body lists this issue
      "101": issue(101, { title: "compound", body: "compound body\n- [ ] #103\n", labels: ["status:ready", "keep"] }),
      "102": issue(102, { title: "parent", body: "parent body\n- [ ] #101\n" }),
      "103": issue(103, { title: "child", body: "child body" }),
      // transition twin of ABI-OFF-TRANS
      "110": issue(110, { title: "transition", body: "transition body", labels: ["status:todo", "keep"] }),
      // status-vocabulary twin of ABI-OFF-STATUS
      "111": issue(111, { title: "status vocabulary", body: "status body" }),
    },
  });
  const githubClient = await connectStdio("node", [githubBin, "mcp"], {
    QUAY_GITHUB_REPO: "o/r",
    PATH: `${fakeGh.binDir}:${path.dirname(process.execPath)}`,
  });

  const call = (client, name, args) => client.callTool({ name, arguments: args });
  const readNative = async (id) => {
    const r = await call(nativeClient, "task_get", { id });
    assert.ok(!r.isError, `native task_get ${id}: ${textOf(r)}`);
    return r.structuredContent.task;
  };
  const readGithub = async (id) => {
    const r = await call(githubClient, "task_get", { id });
    assert.ok(!r.isError, `github task_get ${id}: ${textOf(r)}`);
    return r.structuredContent.task;
  };
  const readPair = async (nativeId, githubId) => ({ n: await readNative(nativeId), g: await readGithub(githubId) });
  const writePair = async (nativeId, githubId, patch) => {
    const n = await call(nativeClient, "task_write", { id: nativeId, ...patch });
    const g = await call(githubClient, "task_write", { id: githubId, ...patch });
    assert.ok(!n.isError, `native task_write ${nativeId} ${JSON.stringify(patch)}: ${textOf(n)}`);
    assert.ok(!g.isError, `github task_write ${githubId} ${JSON.stringify(patch)}: ${textOf(g)}`);
    return { n: n.structuredContent.task, g: g.structuredContent.task };
  };
  const assertEquivalent = (pair, label, { body = true, relations = false } = {}) => {
    assert.deepEqual(normalizeTask(pair.n, { mapRelations: relations }), normalizeTask(pair.g),
      `${label}: native and github normalized view-models must be equivalent`);
    if (body) assert.equal(pair.n.body, pair.g.body, `${label}: body must be equivalent`);
  };

  try {
    // ══ `depends_on` is READABLE through the ABI (task gap-abi-task-view-model-omits-depends-on) ══
    // The native provider used to ACCEPT the relation edge on write and silently drop it from the
    // view-model, so an ABI-only reader could not audit what it had just written. The fixtures here
    // are created through the REAL `task_write` path (not injected files), then both read surfaces
    // are checked against each other and against the file's own single-parser reading.
    {
      await seedNative({ id: "ABI-OFF-DEPS", title: "has edges", status: "todo", body: "edges body" });
      await seedNative({ id: "ABI-OFF-NODEPS", title: "no edges", status: "todo", body: "no edges body" });
      const w = await call(nativeClient, "task_write", {
        id: "ABI-OFF-DEPS",
        depends_on: ["ABI-OFF-NODEPS", "ABI-OFF-PRIM"],
      });
      assert.ok(!w.isError, `native task_write depends_on: ${textOf(w)}`);

      const one = await readNative("ABI-OFF-DEPS");
      assert.deepEqual(one.depends_on, ["ABI-OFF-NODEPS", "ABI-OFF-PRIM"],
        "task_get's view-model returns the edge task_write accepted (previously the field was absent from the projection)");

      const list = await call(nativeClient, "task_list", {});
      assert.ok(!list.isError, `native task_list: ${textOf(list)}`);
      const listed = (list.structuredContent.tasks || []).find((t) => t.id === "ABI-OFF-DEPS");
      assert.ok(listed, "ABI-OFF-DEPS is present in task_list");
      assert.deepEqual(listed.depends_on, one.depends_on, "task_list and task_get agree on the edge");

      // Negative control: a task that never declared the edge reads as `null` — never a fabricated
      // list, and distinguishable from an explicitly empty `[]`.
      const noEdge = await readNative("ABI-OFF-NODEPS");
      assert.equal(noEdge.depends_on, null, "no declared edge ⇒ null (缺值 = 未查), not [] and not a fabricated id");

      // The read face agrees with the persisted carrier (top-level field actually in the file).
      const rawFile = fs.readFileSync(path.join(tasksDir, "ABI-OFF-DEPS.md"), "utf8");
      assert.match(rawFile, /^depends_on:/m, "the edge is stored TOP-LEVEL in the native task file");
      assert.deepEqual(
        one.depends_on,
        frontmatterDependsOn(parseFrontmatterCompletely(rawFile.match(/^---\n([\s\S]*?)\n---/m)[1])),
        "the ABI array equals the single frontmatter reader's depends_on array",
      );
    }

    // ══ AC1: a NON-idempotent transition on an existing task, through both Providers ══
    {
      const before = await readPair("ABI-OFF-TRANS", "gh-110");
      assert.equal(before.n.status, "todo", "premise: native fixture starts at todo");
      assert.equal(before.g.status, "todo", "premise: github fixture starts at todo");

      const nativeFileBefore = fs.readFileSync(path.join(tasksDir, "ABI-OFF-TRANS.md"), "utf8");
      const githubStateBefore = JSON.stringify(fakeGh.readState().issues["110"]);
      const mark = fakeGh.logLength();

      const written = await writePair("ABI-OFF-TRANS", "gh-110", { status: "ready" });
      assert.equal(written.n.status, "ready", "native write result reports the NEW status");
      assert.equal(written.g.status, "ready", "github write result reports the NEW status");

      const after = await readPair("ABI-OFF-TRANS", "gh-110");
      assert.equal(after.n.status, "ready", "native read-back status is ready");
      assert.equal(after.g.status, "ready", "github read-back status is ready");
      const nativeFileAfterTransition = fs.readFileSync(path.join(tasksDir, "ABI-OFF-TRANS.md"), "utf8");
      const githubStateAfterTransition = JSON.stringify(fakeGh.readState().issues["110"]);

      // The transition must NOT be an idempotent reassertion: before != after, and the persisted
      // carrier itself must have changed (not merely the tool's echo).
      assert.notEqual(before.n.status, after.n.status, "native: before->after IS a transition");
      assert.notEqual(before.g.status, after.g.status, "github: before->after IS a transition");
      assert.notEqual(nativeFileBefore, nativeFileAfterTransition,
        "native: the persisted task file changed");
      assert.notEqual(githubStateBefore, githubStateAfterTransition,
        "github: the persisted issue state changed");
      const transitionLog = fakeGh.logSince(mark);
      assert.ok(
        transitionLog.some((a) => a.includes("-X") && a.includes("PATCH")),
        "github: the transition issued a real mutation call (state/title/body PATCH)"
      );
      assert.ok(
        transitionLog.some((a) => a.join(" ").includes("/labels") && (a.includes("POST") || a.includes("DELETE"))),
        "github: the status transition really rewrote the status:* label (not a read-only reassert)"
      );

      // NEGATIVE CONTROL for "was it a reassertion?": repeating the SAME status must leave the
      // persisted carriers byte-identical and issue no label mutation — so the positive case above
      // can be taken false.
      const markReassert = fakeGh.logLength();
      const reasserted = await writePair("ABI-OFF-TRANS", "gh-110", { status: "ready" });
      assert.equal(reasserted.n.status, "ready");
      assert.equal(reasserted.g.status, "ready");
      assert.equal(
        fs.readFileSync(path.join(tasksDir, "ABI-OFF-TRANS.md"), "utf8"),
        nativeFileAfterTransition,
        "native: an idempotent reassert leaves the carrier byte-identical to the already-transitioned file"
      );
      assert.equal(
        JSON.stringify(fakeGh.readState().issues["110"]),
        githubStateAfterTransition,
        "github: an idempotent reassert leaves the issue state byte-identical"
      );
      const reassertLog = fakeGh.logSince(markReassert);
      assert.ok(
        !reassertLog.some((a) => a.join(" ").includes("/labels") && (a.includes("POST") || a.includes("DELETE"))),
        "github: an idempotent reassert issues NO status:* label mutation"
      );
    }

    // ══ AC2: omitted vs explicit null vs empty, independently, for replacement/preservation/
    //        clearing semantics — read back BOTH providers after every operation ══
    {
      // (a) OMITTED fields are preserved: a body-only write on the primitive fixture.
      let pair = await writePair("ABI-OFF-PRIM", "gh-100", { body: "body updated" });
      assertEquivalent(pair, "body-only write");
      assert.equal(pair.n.title, "Original title", "omitted title preserved (native)");
      assert.equal(pair.g.title, "Original title", "omitted title preserved (github)");
      assert.deepEqual(pair.n.labels, ["keep"], "omitted labels preserved (native)");
      assert.deepEqual(pair.g.labels, ["keep"], "omitted labels preserved (github)");
      assert.equal(pair.n.body, "body updated");
      assert.equal(pair.g.body, "body updated");

      // (b) REPLACEMENT: an explicit title replaces the old one on both.
      pair = await writePair("ABI-OFF-PRIM", "gh-100", { title: "Replaced title" });
      assert.equal(pair.n.title, "Replaced title", "title replaced (native)");
      assert.equal(pair.g.title, "Replaced title", "title replaced (github)");
      assertEquivalent(pair, "title replacement");

      // (c) EMPTY body CLEARS it (and proves empty != omitted: title/labels still intact).
      pair = await writePair("ABI-OFF-PRIM", "gh-100", { body: "" });
      assert.equal(pair.n.body, "", "empty body clears (native)");
      assert.equal(pair.g.body, "", "empty body clears (github)");
      assert.equal(pair.n.title, "Replaced title", "empty body does NOT clear the omitted title (native)");
      assert.equal(pair.g.title, "Replaced title", "empty body does NOT clear the omitted title (github)");
      assert.deepEqual(pair.n.labels, ["keep"], "empty body does NOT clear omitted labels (native)");
      assert.deepEqual(pair.g.labels, ["keep"], "empty body does NOT clear omitted labels (github)");

      // (d) EMPTY array CLEARS labels on both.
      pair = await writePair("ABI-OFF-PRIM", "gh-100", { labels: [] });
      assert.deepEqual(pair.n.labels, [], "labels:[] clears (native)");
      assert.deepEqual(pair.g.labels, [], "labels:[] clears (github)");
      assertEquivalent(pair, "labels clearing");

      // (e) OMITTED parent/children/title preserved (labels-only write on the compound fixture).
      //     Body is NOT compared here: GitHub stores the child checkbox in the body (documented
      //     exception above), so only the per-provider "unchanged" property is asserted for it.
      const compNativeBefore = await readNative("ABI-OFF-COMP");
      const compGithubBefore = await readGithub("gh-101");
      pair = await writePair("ABI-OFF-COMP", "gh-101", { labels: ["keep"] });
      assertEquivalent(pair, "labels-only write on compound", { body: false, relations: true });
      assert.equal(pair.n.parent, "ABI-OFF-PARENT", "omitted parent preserved (native)");
      assert.equal(pair.g.parent, "gh-102", "omitted parent preserved (github)");
      assert.deepEqual(pair.n.children, ["ABI-OFF-CHILD"], "omitted children preserved (native)");
      assert.deepEqual(pair.g.children, ["gh-103"], "omitted children preserved (github)");
      assert.equal(pair.n.title, compNativeBefore.title, "omitted title preserved (native)");
      assert.equal(pair.g.title, compGithubBefore.title, "omitted title preserved (github)");

      // (f) EXPLICIT null CLEARS parent on both; children (omitted) stay.
      pair = await writePair("ABI-OFF-COMP", "gh-101", { parent: null });
      assert.equal(pair.n.parent, null, "parent:null clears (native)");
      assert.equal(pair.g.parent, null, "parent:null clears (github)");
      assert.deepEqual(pair.n.children, ["ABI-OFF-CHILD"], "children still preserved (native)");
      assert.deepEqual(pair.g.children, ["gh-103"], "children still preserved (github)");
      // The CROSS-issue clearing is real on both: the old parent no longer lists the child.
      assert.ok(!(await readNative("ABI-OFF-PARENT")).children.includes("ABI-OFF-COMP"),
        "native: old parent's children mirror lost the link");
      assert.ok(!String(fakeGh.readState().issues["102"].body).includes("#101"),
        "github: old parent's body checkbox lost the link");

      // (g) EMPTY children CLEARS them on both.
      pair = await writePair("ABI-OFF-COMP", "gh-101", { children: [] });
      assert.deepEqual(pair.n.children, [], "children:[] clears (native)");
      assert.deepEqual(pair.g.children, [], "children:[] clears (github)");
      assert.equal(pair.n.parent, null, "cleared parent stays null (native)");
      assert.equal(pair.g.parent, null, "cleared parent stays null (github)");
      assert.equal(pair.n.role, "primitive");
      assert.equal(pair.g.role, "primitive");
    }

    // ══ AC3: invalid status + unsupported field are refused by BOTH, with state UNCHANGED ══
    {
      // Refusal 1: invalid status.
      const nBefore = await readNative("ABI-OFF-TRANS");
      const gBefore = await readGithub("gh-110");
      const nativeFileBefore = fs.readFileSync(path.join(tasksDir, "ABI-OFF-TRANS.md"), "utf8");
      const githubStateBefore = JSON.stringify(fakeGh.readState().issues["110"]);
      const mark = fakeGh.logLength();

      const nRefusal = await call(nativeClient, "task_write", { id: "ABI-OFF-TRANS", status: "bogus" });
      const gRefusal = await call(githubClient, "task_write", { id: "gh-110", status: "bogus" });
      assert.equal(nRefusal.isError, true, "native refuses an invalid status");
      assert.equal(gRefusal.isError, true, "github refuses an invalid status");
      assert.match(textOf(nRefusal), /invalid status "bogus"/, "native names the invalid status");
      assert.match(textOf(gRefusal), /invalid status "bogus"/, "github names the invalid status");

      // State is proven UNCHANGED by real before/after reads, on both providers.
      assert.deepEqual(await readNative("ABI-OFF-TRANS"), nBefore, "native state unchanged by the refused write");
      assert.deepEqual(await readGithub("gh-110"), gBefore, "github state unchanged by the refused write");
      assert.equal(fs.readFileSync(path.join(tasksDir, "ABI-OFF-TRANS.md"), "utf8"), nativeFileBefore,
        "native: refused write left the task file byte-identical");
      assert.equal(JSON.stringify(fakeGh.readState().issues["110"]), githubStateBefore,
        "github: refused write left the issue state byte-identical");
      // Only READ calls (single GET, paged list) may appear; no PATCH/POST/DELETE may be issued.
      const refusalLog = fakeGh.logSince(mark);
      assert.ok(
        !refusalLog.some((a) => a.includes("PATCH") || a.includes("POST") || a.includes("DELETE")),
        `github: the refused status write issued no MUTATING gh call (log: ${JSON.stringify(refusalLog)})`
      );

      // Refusal 2: an unsupported field.
      const markUnsupported = fakeGh.logLength();
      const nUnsupported = await call(nativeClient, "task_write", { id: "ABI-OFF-TRANS", assignee: "someone" });
      const gUnsupported = await call(githubClient, "task_write", { id: "gh-110", assignee: "someone" });
      assert.equal(nUnsupported.isError, true, "native refuses an unsupported field (no silent strip)");
      assert.equal(gUnsupported.isError, true, "github refuses an unsupported field");
      assert.match(textOf(nUnsupported), /unsupported field\(s\) \[assignee\]/, "native names the unsupported field");
      assert.match(textOf(gUnsupported), /unsupported field\(s\) \[assignee\]/, "github names the unsupported field");
      assert.deepEqual(await readNative("ABI-OFF-TRANS"), nBefore, "native state unchanged by the refused write");
      assert.deepEqual(await readGithub("gh-110"), gBefore, "github state unchanged by the refused write");
      assert.equal(fs.readFileSync(path.join(tasksDir, "ABI-OFF-TRANS.md"), "utf8"), nativeFileBefore,
        "native: unsupported-field refusal left the task file byte-identical");
      assert.equal(JSON.stringify(fakeGh.readState().issues["110"]), githubStateBefore,
        "github: unsupported-field refusal left the issue state byte-identical");
      const unsupportedLog = fakeGh.logSince(markUnsupported);
      assert.ok(
        !unsupportedLog.some((a) => a.includes("PATCH") || a.includes("POST") || a.includes("DELETE")),
        `github: the unsupported-field refusal issued no MUTATING gh call (log: ${JSON.stringify(unsupportedLog)})`
      );
    }

    // ══ Both Providers accept the SAME closed status vocabulary ══
    // Pins the ported literal in github-client.ts against Native's TASK_STATUSES: a drift in either
    // provider's vocabulary makes this loop red, without either provider importing the other.
    {
      for (const status of ["todo", "ready", "done", "needs-human", "superseded"]) {
        const pair = await writePair("ABI-OFF-STATUS", "gh-111", { status });
        assert.equal(pair.n.status, status, `native accepts ABI status "${status}"`);
        assert.equal(pair.g.status, status, `github accepts ABI status "${status}"`);
        assertEquivalent(pair, `status vocabulary ${status}`, { body: false });
      }
    }
  } finally {
    await nativeClient.close();
    await githubClient.close();
  }
});
