// @test-group engine
// probe-primitives.test.mjs — pins the ONE `.quay/config.yml` ancestor walk the two host MCP path
// probes share (plugin/scripts/agy-mcp-path-probe.ts + codebuddy-mcp-path-probe.ts).
//
// Why this file exists: routine finding `dup-workspace-config-found-copied-into-two-host-probes`
// (routine `architecture-analysis`, runId `architecture-analysis-1797055551496`) reported the walk
// byte-identical in both probes. Extracting it is only half the fix — an extracted function that no
// test pins can be re-inlined or silently re-specified. So this file drives the SHARED implementation
// over the two branches the finding named:
//
//   • nested-workspace — an ancestor carries `.quay/config.yml`, and a cwd several levels below it
//     must read as "workspace config found" (the probes' nested-cwd arm);
//   • root-termination — a chain with NO config anywhere walks all the way up to `/` and returns
//     false. The recursion floor (`path.dirname(cur) === cur`) is the only thing that stops this
//     loop, so a broken floor hangs instead of failing: the test carries a timeout AND asserts the
//     false reading.
//
// Hermetic: every fixture is a fresh dir under os.tmpdir(). The root-termination arm needs the REAL
// ancestor chain of that fixture to be config-free — if this host happens to carry `/tmp/.quay/…`
// or `/.quay/…`, the arm is reported SKIPPED with the offending ancestor named (hard rule 3b: an
// input this test cannot construct must not read as "verified"), never silently asserted true.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { workspaceConfigFound } from "../scripts/probe-primitives.ts";

const created = [];
function fixture() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "quay-probe-primitives-")));
  created.push(dir);
  return dir;
}
after(() => {
  for (const dir of created) fs.rmSync(dir, { recursive: true, force: true });
});

function writeConfig(root) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "config.yml"), "providers: {}\n");
}

/** The ancestors of `dir` (exclusive) up to the filesystem root. */
function ancestors(dir) {
  const out = [];
  let cur = path.resolve(dir);
  for (;;) {
    const parent = path.dirname(cur);
    if (parent === cur) return out;
    out.push(parent);
    cur = parent;
  }
}

/** The first ancestor of `dir` that carries `.quay/config.yml`, or null. */
function ancestorWithConfig(dir) {
  return ancestors(dir).find((a) => fs.existsSync(path.join(a, ".quay", "config.yml"))) ?? null;
}

test("nested-workspace: a nested cwd finds the workspace config its ancestor carries", () => {
  const root = fixture();
  writeConfig(root);
  const nested = path.join(root, "a", "b", "c");
  fs.mkdirSync(nested, { recursive: true });

  assert.equal(workspaceConfigFound(root), true, "the directory carrying .quay/config.yml itself");
  assert.equal(workspaceConfigFound(nested), true, "a cwd three levels below the workspace root");
});

test("nested-workspace: the walk finds the NEAREST config, and a sibling subtree right below it", () => {
  const root = fixture();
  writeConfig(root);
  const sibling = path.join(root, "other-tree", "leaf");
  fs.mkdirSync(sibling, { recursive: true });

  // A sibling of the nested arm above: the walk must be ancestor-based, not path-shaped.
  assert.equal(workspaceConfigFound(sibling), true);
});

test("nested-workspace: only the literal .quay/config.yml counts", (t) => {
  const root = fixture();
  const offending = ancestorWithConfig(root);
  if (offending) {
    t.skip(`cannot construct a config-free ancestor chain: ${offending} carries .quay/config.yml`);
    return;
  }
  // A near-miss pair: `.quay/` holding a differently-named file, and a FILE named `.quay`.
  const other = path.join(root, "workspace");
  fs.mkdirSync(path.join(other, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(other, ".quay", "config.yaml"), "providers: {}\n");
  assert.equal(workspaceConfigFound(other), false, "config.yaml is not config.yml");

  const fileShaped = path.join(root, "file-shaped");
  fs.mkdirSync(fileShaped, { recursive: true });
  fs.writeFileSync(path.join(fileShaped, ".quay"), "not a directory\n");
  assert.equal(workspaceConfigFound(fileShaped), false, "a file named .quay is not the config dir");
});

test("root-termination: a config-free chain walks to / and returns false", { timeout: 10_000 }, (t) => {
  const root = fixture();
  const nested = path.join(root, "deep", "deeper", "deepest");
  fs.mkdirSync(nested, { recursive: true });

  const offending = ancestorWithConfig(root);
  if (offending) {
    t.skip(
      `cannot construct a config-free ancestor chain: ${offending} carries .quay/config.yml ` +
        `(the walk would correctly stop there, so the false reading is not evaluable on this host)`,
    );
    return;
  }

  // If the recursion floor were broken this call would not return at all — the test-level timeout
  // turns that hang into a reported failure rather than a stuck suite.
  assert.equal(workspaceConfigFound(nested), false);
  assert.equal(workspaceConfigFound(root), false);
});
