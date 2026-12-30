// @test-group product
// gap-provider-client-list-masks-call-failure-as-empty — AC1..AC6.
//
// provider-client.ts's adrList/goalList/metaList used to do `if (r.isError)
// return []`, collapsing a GENUINE provider call failure into "there are no
// records" — the exact 硬规则 3b shape (a judge's "could not read the input"
// answer was byte-identical to its "clean, empty" answer). taskList was already
// fixed to THROW (gap-one-unparseable-task-takes-down-the-whole-board AC5);
// this task applies the SAME ruling to the three siblings. The three states,
// and what each MUST yield:
//
//   failure     — the provider's tool answered with isError   ⇒ throw, never []
//   empty       — the tool answered with zero records         ⇒ []
//   unsupported — the provider does not do this kind          ⇒ []
//
// These tests use REAL providers (the native provider and the github provider)
// — no fixture/injection seam stands in for the call — so the readings are of
// the actual fan-out behaviour (DoD1). The failure leg is produced by removing
// a carrier directory out from under the ALREADY-CONNECTED native provider,
// which makes that kind's store `readdirSync` throw (the stores deliberately do
// NOT catch ENOENT — see adr-store.ts / goal-store.ts / meta-store.ts), which
// the provider surfaces as isError:true.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { connectProvider } from "../src/provider-client.ts";
import { QUAY_NATIVE_CLI } from "./helpers/cli-entry.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nativeBin = QUAY_NATIVE_CLI;
const nativeProviderDir = path.join(__dirname, "..", "..", "quay-native");
const githubBin = path.join(__dirname, "..", "..", "quay-github", "bin", "quay-github.ts");
const githubProviderDir = path.join(__dirname, "..", "..", "quay-github");
const SRC_DIR = path.join(__dirname, "..", "src");

// Every mkdtemp fixture is removed once at the end of the file (the carrier-array
// + after() pattern) — a mkdtemp without cleanup leaks a /tmp dir per run.
const _tmpDirs = [];
after(() => {
  for (const dir of _tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function mkCarriers(tag) {
  const tasksDir = fs.mkdtempSync(path.join(os.tmpdir(), `pc-${tag}-tasks-`));
  const adrDir = fs.mkdtempSync(path.join(os.tmpdir(), `pc-${tag}-adr-`));
  const goalDir = fs.mkdtempSync(path.join(os.tmpdir(), `pc-${tag}-goals-`));
  const metaDir = fs.mkdtempSync(path.join(os.tmpdir(), `pc-${tag}-meta-`));
  // One-identifier pushes: tmp-leak-pairing's carrier matcher is `arr.push(<name>)`
  // — a multi-arg `push(a, b, c)` is NOT recognised, so each dir is pushed alone.
  _tmpDirs.push(tasksDir);
  _tmpDirs.push(adrDir);
  _tmpDirs.push(goalDir);
  _tmpDirs.push(metaDir);
  return { tasksDir, adrDir, goalDir, metaDir };
}

async function connectNative({ tasksDir, adrDir, goalDir, metaDir }) {
  return connectProvider({
    command: "node",
    args: [nativeBin, "mcp"],
    cwd: nativeProviderDir,
    env: {
      QUAY_NATIVE_TASKS_DIR: tasksDir,
      QUAY_NATIVE_ADR_DIR: adrDir,
      QUAY_NATIVE_GOAL_DIR: goalDir,
      QUAY_NATIVE_META_DIR: metaDir,
    },
  });
}

async function connectGithub() {
  return connectProvider({
    command: "node",
    args: [githubBin, "mcp"],
    cwd: githubProviderDir,
    env: { QUAY_GITHUB_REPO: "yaleh/quay" },
  });
}

/** One reading of a list call: "resolved:<json>" or "rejected:<message>". Two
 *  outcomes are distinguishable by program iff their strings differ (AC2). */
async function outcome(fn) {
  try {
    return `resolved:${JSON.stringify(await fn())}`;
  } catch (err) {
    return `rejected:${err instanceof Error ? err.message : String(err)}`;
  }
}

// ── AC1/AC2/AC3: empty vs failure, both directions, on the REAL native provider ─

test("AC2/AC3① — a healthy provider with zero records resolves [] for adr/goal/meta (the 'empty' state)", async () => {
  const c = mkCarriers("empty");
  const client = await connectNative(c);
  try {
    assert.deepEqual(await client.adrList(), [], "adrList: empty store → []");
    assert.deepEqual(await client.goalList(), [], "goalList: empty store → []");
    assert.deepEqual(await client.metaList(), [], "metaList: empty store → []");
  } finally {
    await client.close();
  }
});

test("AC1/AC3①/DoD1 — a genuine provider call failure makes adr/goal/meta REJECT, never a silent []", async () => {
  const c = mkCarriers("fail");
  const client = await connectNative(c);
  try {
    // Precondition: the SAME three calls resolve [] while the provider is healthy.
    assert.deepEqual(await client.adrList(), []);
    assert.deepEqual(await client.goalList(), []);
    assert.deepEqual(await client.metaList(), []);

    // Remove each carrier dir out from under the running provider → that kind's
    // store readdirSync throws ENOENT → provider isError:true → the list verb
    // must reject (this is the behaviour the old `return []` masked).
    fs.rmSync(c.adrDir, { recursive: true, force: true });
    await assert.rejects(() => client.adrList(), /ENOENT/, "adrList must throw on a genuine call failure");

    // The other two are untouched — proves the rejection is the failed carrier's,
    // not a client-wide breakage (a proper negative control).
    assert.deepEqual(await client.goalList(), [], "goalList is unaffected by the adr carrier failing");
    assert.deepEqual(await client.metaList(), [], "metaList is unaffected by the adr carrier failing");

    fs.rmSync(c.goalDir, { recursive: true, force: true });
    await assert.rejects(() => client.goalList(), /ENOENT/, "goalList must throw on a genuine call failure");

    fs.rmSync(c.metaDir, { recursive: true, force: true });
    await assert.rejects(() => client.metaList(), /ENOENT/, "metaList must throw on a genuine call failure");
  } finally {
    await client.close();
  }
});

test("AC2/AC3/DoD1 — 'failure' and 'zero records' are programmatically distinguishable (one reading, both arms)", async () => {
  const c = mkCarriers("distinct");
  const client = await connectNative(c);
  try {
    const emptyAdr = await outcome(() => client.adrList());
    fs.rmSync(c.adrDir, { recursive: true, force: true });
    const failedAdr = await outcome(() => client.adrList());

    assert.equal(emptyAdr, "resolved:[]", "zero records reads as a resolved []");
    assert.match(failedAdr, /^rejected:/, "a call failure reads as a rejection");
    assert.notEqual(emptyAdr, failedAdr, "the two states MUST NOT be the same value (硬规则 3b)");
    assert.ok(!failedAdr.endsWith("[]"), "a failure must never read as []");
  } finally {
    await client.close();
  }
});

// ── AC6/DoD3: unsupported ≠ failure — the REAL github provider ─────────────────

test("AC6/DoD3 — github's unsupported kinds resolve [] (NOT a failure), while a failing provider rejects", async () => {
  const gh = await connectGithub();
  try {
    // github declares ADRs/goals unsupported. adr_list/goal_list are registered
    // stubs returning a clean NON-error empty; meta_list is not registered at
    // all (the SDK's `Tool meta_list not found` isError is classified as
    // unsupported, not failure). All three must resolve [], never throw.
    const adr = await outcome(() => gh.adrList());
    const goal = await outcome(() => gh.goalList());
    const meta = await outcome(() => gh.metaList());
    assert.equal(adr, "resolved:[]", "github adrList (unsupported) → []");
    assert.equal(goal, "resolved:[]", "github goalList (unsupported) → []");
    assert.equal(meta, "resolved:[]", "github metaList (no such tool) → [] — unsupported, not failure");

    // The SAME three modes against a genuinely-failing provider reject (test
    // above) — so "unsupported" and "failure" are distinguishable by value:
    // here every kind resolves []; there every kind rejects.
  } finally {
    await gh.close();
  }
});

// ── AC4/DoD2: the old silent-[] shape is gone and the four kinds share one ruling ─

test("AC4/DoD2 — no `if (r.isError) return []` remains in packages/quay/src; adr/goal/meta route through the shared unwrap", () => {
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith(".ts")) {
        if (/isError\)\s*return\s*\[\]/.test(fs.readFileSync(p, "utf8"))) hits.push(path.relative(SRC_DIR, p));
      }
    }
  };
  walk(SRC_DIR);
  // The task was filed with a measured count of 3 (adrList/goalList/metaList);
  // after the fix the shape must be gone entirely.
  assert.deepEqual(hits, [], `the old silent-[] shape is gone (found in: ${hits.join(", ") || "none"})`);

  const pc = fs.readFileSync(path.join(SRC_DIR, "provider-client.ts"), "utf8");
  assert.match(pc, /function unwrapKindList</, "provider-client.ts carries the shared unwrap");
  assert.match(pc, /unwrapKindList<AdrRecord>\(r, "adr_list"/, "adrList uses the shared unwrap");
  assert.match(pc, /unwrapKindList<GoalRecord>\(r, "goal_list"/, "goalList uses the shared unwrap");
  assert.match(pc, /unwrapKindList<MetaRecord>\(r, "meta_list"/, "metaList uses the shared unwrap");
  // taskList is unchanged (AC "不做"): it still THROWS on isError — never a silent
  // []. Since semantic-dedup-scan `provider-client-get-write-wrappers` that throw is
  // the ONE shared one (throwToolFailure) instead of an inlined copy; its fallback
  // text is still `task_list failed` (produced by the helper's `${toolName} failed`).
  assert.match(pc, /throwToolFailure\(r, "task_list"\)/, "taskList keeps its throw-on-isError");
});

// ── semantic-dedup-scan `provider-client-get-write-wrappers` ──────────────────
// The four get wrappers (task/adr/goal/meta) and the four write wrappers were
// mechanical copies differing only in (tool name, payload key); the two gate
// verbs (task_check / goal_gate) were a third copy of the throw shape. They now
// route through ONE helper per outcome shape — unwrapKindGet / unwrapKindWrite /
// unwrapKindGate — over one shared throw (throwToolFailure), the same treatment
// the list verbs already had. This section pins BOTH halves of the ruling:
//   (a) the extraction is real (static: no wrapper keeps its own copy), and
//   (b) the three outcome shapes are UNCHANGED (behavioural, read off the REAL
//       native provider — no fixture stands in for the ABI call):
//         get   — isError ⇒ null (never a throw)
//         write — isError ⇒ throw
//         gate  — isError ⇒ throw; else the provider's verdict verbatim

test("dedup/AC — every record verb routes through the shared unwrap, and exactly one copy of each shape remains", () => {
  const pc = fs.readFileSync(path.join(SRC_DIR, "provider-client.ts"), "utf8");

  // One helper per outcome shape, all typed on the ONE ToolResult alias.
  assert.match(pc, /type ToolResult = \{ \[x: string\]: unknown; isError\?: boolean; content\?: unknown; structuredContent\?: unknown \};/,
    "the call-result shape is named once (ToolResult)");
  assert.match(pc, /function unwrapKindGet<T>\(r: ToolResult, key: string\): T \| null/);
  assert.match(pc, /function unwrapKindWrite<T>\(r: ToolResult, toolName: string, key: string\): T/);
  assert.match(pc, /function unwrapKindGate\(r: ToolResult, toolName: string\): unknown/);
  assert.match(pc, /function throwToolFailure\(r: ToolResult, toolName: string\): never/);

  // Every wrapper calls the helper WITH ITS OWN tool name / payload key — i.e. the
  // extraction kept the per-verb difference, it did not average it away.
  const routes = [
    'unwrapKindGet<Task>(r, "task")',
    'unwrapKindWrite<Task>(r, "task_write", "task")',
    'unwrapKindGate(r, "task_check")',
    'unwrapKindGet<AdrRecord>(r, "adr")',
    'unwrapKindWrite<AdrRecord>(r, "adr_write", "adr")',
    'unwrapKindGet<GoalRecord>(r, "goal")',
    'unwrapKindWrite<GoalRecord>(r, "goal_write", "goal")',
    'unwrapKindGate(r, "goal_gate")',
    'unwrapKindGet<MetaRecord>(r, "meta")',
    'unwrapKindWrite<MetaRecord>(r, "meta_write", "meta")',
  ];
  for (const route of routes) {
    assert.ok(pc.includes(`return ${route}`), `a wrapper routes through the shared unwrap: ${route}`);
  }

  // Nothing is left holding a private copy of a shape: exactly one isError→null
  // site (inside unwrapKindGet) and exactly one throw-text construction (inside
  // throwToolFailure). A count, not a keyword hit — the comments above the
  // helpers name both shapes, so a bare /if (r.isError) return null/ match would
  // pass on prose alone.
  assert.equal((pc.match(/if \(r\.isError\) return null/g) ?? []).length, 1,
    "exactly ONE isError→null site (unwrapKindGet)");
  assert.equal((pc.match(/throw new Error\(\(r\.content/g) ?? []).length, 1,
    "exactly ONE throw-text construction (throwToolFailure)");
});

test("dedup/AC — the get/write/gate outcome shapes are unchanged against the REAL native provider", async () => {
  const c = mkCarriers("verbs");
  const client = await connectNative(c);
  try {
    // ── success legs first, so a get that always answered null could never pass ──
    const adr = await client.adrWrite({ id: "ADR-901", title: "dedup extraction", status: "proposed" });
    assert.equal(adr.id, "ADR-901", "adrWrite yields the written record");
    assert.equal((await client.adrGet("ADR-901")).title, "dedup extraction", "adrGet yields the record");

    const meta = await client.metaWrite({ id: "META-901", title: "m" });
    assert.equal(meta.id, "META-901", "metaWrite yields the written record");
    assert.equal((await client.metaGet("META-901")).title, "m", "metaGet yields the record");

    // A criterion record (AC-NNN) is the goal-kind write leg: its completeness
    // contract does not need an AC pointing at it, unlike a GOAL's.
    const ac = await client.goalWrite({
      id: "AC-901",
      goal: "GOAL-901",
      criterion: "true",
      expect: "pass",
      origin: "semantic-dedup-scan test fixture (tmp store)",
    });
    assert.equal(ac.id, "AC-901", "goalWrite yields the written record");
    assert.equal((await client.goalGet("AC-901")).id, "AC-901", "goalGet yields the record");

    // ── get: isError ⇒ null (unchanged semantics — a get answers "absent") ──
    assert.equal(await client.taskGet("no-such-task"), null, "taskGet: isError → null");
    assert.equal(await client.adrGet("ADR-999"), null, "adrGet: isError → null");
    assert.equal(await client.goalGet("GOAL-999"), null, "goalGet: isError → null");
    assert.equal(await client.metaGet("META-999"), null, "metaGet: isError → null");

    // ── write: isError ⇒ throw (never a silent null) ──
    await assert.rejects(() => client.adrWrite({ id: "ADR-902", status: "done" }),
      /invalid ADR status/, "adrWrite throws on a provider-rejected patch");
    await assert.rejects(() => client.metaWrite({ id: "META-902", status: "done" }),
      /invalid meta status/, "metaWrite throws on a provider-rejected patch");
    await assert.rejects(() => client.goalWrite({ id: "AC-902", goal: "GOAL-901", criterion: "true", expect: "pass" }),
      /origin is required/, "goalWrite throws on a provider-rejected patch");
    await assert.rejects(() => client.taskWrite({}),
      /./, "taskWrite throws on a provider-rejected patch");

    // ── gate: isError ⇒ throw; else the provider's verdict VERBATIM ──
    await assert.rejects(() => client.goalGate("GOAL-999"), /no such goal/,
      "goalGate throws on a provider-rejected id");
    // task_check answers a NON-error verdict for an unknown id — the wrapper must
    // hand that verdict through unchanged rather than coerce it (null/throw).
    const verdict = await client.taskCheck("no-such-task");
    assert.equal(verdict?.ok, false, "taskCheck passes the provider's verdict through verbatim");
    assert.equal(verdict?.reason, "not found", "the verdict's own reason survives the unwrap");
  } finally {
    await client.close();
  }
});
