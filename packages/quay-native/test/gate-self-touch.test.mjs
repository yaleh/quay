// @test-group product
// probe 2 (2026-12-12): task_check and ready-pool-check must read the SAME self-touch declaration.
//
// RED→GREEN regression for the split measured on a temp workspace:
//   · task_write accepted a body with no `## Touches`;
//   · task_check said `ok:true, eligible to move to ready`;
//   · ready-pool-check said `selfTouchOk:false` and intercepted `self-touch-missing-c8`.
//
// The fix lives in packages/quay/src/domain/task-self-touch.ts (ONE predicate). This file pins:
//   AC1  the native author->ready gate returns the promotion gate's `self-touch-missing-c8`;
//   AC2  the positive arm (self file without `(new)`) still passes;
//   AC3  compound aggregates and non-dispatchable labels stay exempt exactly as in the pool;
//   AC4  the plugin and product entries expose the SAME function objects (single source), not
//        merely equal behavior — a re-introduced local body fails here.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createStore } from "../src/store.ts";
import {
  selfTouchCheck as domainSelfTouchCheck,
  selfTouchEntry as domainSelfTouchEntry,
  extractTouchesSection as domainExtractTouchesSection,
} from "../../quay/src/domain/task-self-touch.ts";
import {
  selfTouchCheck as pluginSelfTouchCheck,
  selfTouchEntry as pluginSelfTouchEntry,
} from "../../../plugin/scripts/touches-orthogonality-check.ts";
import { extractTouchesSection as parserExtractTouchesSection } from "../../../plugin/scripts/touches-parser.ts";

const substantive = (label) =>
  `${label} — real, substantive prose describing the ${label.toLowerCase()} in enough detail to exceed the minimum content threshold for this section, well past forty characters.`;

function body(id, touches) {
  return (
    `## Proposal\n${substantive("Proposal")}\n` +
    `## AC\n- [ ] a real, checkable acceptance criterion that is long enough to clear the forty-character minimum-content floor\n` +
    `## DoD\n${substantive("DoD")}\n` +
    (touches ? `## Touches\n${touches}\n` : "")
  );
}

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-gate-self-touch-"));
  return { store: createStore(dir), dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("AC1 — missing ## Touches is RED at task_check with the promotion gate's code", () => {
  const { store, cleanup } = fresh();
  try {
    store.write("ST-MISSING", { title: "missing touches", status: "todo", body: body("ST-MISSING") });
    const r = store.check("ST-MISSING");
    assert.equal(r.gate, "author->ready");
    assert.equal(r.ok, false, "a task with no ## Touches must not be eligible");
    assert.match(String(r.reason), /^self-touch-missing-c8:/, `reason must carry the pool's code; got ${r.reason}`);
    assert.equal(r.selfTouch.ok, false);
    assert.equal(r.selfTouch.expected, "tasks/ST-MISSING.md");
  } finally {
    cleanup();
  }
});

test("AC1 — a Touches list without the task's own file is RED", () => {
  const { store, cleanup } = fresh();
  try {
    store.write("ST-NOSELF", {
      title: "no self file",
      status: "todo",
      body: body("ST-NOSELF", "- src/some-file.ts"),
    });
    const r = store.check("ST-NOSELF");
    assert.equal(r.ok, false);
    assert.match(String(r.reason), /^self-touch-missing-c8:/);
    assert.match(String(r.reason), /tasks\/ST-NOSELF\.md/);
    assert.equal(r.selfTouch.entry, null);
  } finally {
    cleanup();
  }
});

test("AC1 — a self file tagged (new) is RED (the (new) ban is load-bearing)", () => {
  const { store, cleanup } = fresh();
  try {
    store.write("ST-NEW", {
      title: "self tagged new",
      status: "todo",
      body: body("ST-NEW", "- tasks/ST-NEW.md (new)"),
    });
    const r = store.check("ST-NEW");
    assert.equal(r.ok, false);
    assert.match(String(r.reason), /^self-touch-missing-c8:/);
    assert.match(String(r.reason), /must not be tagged \(new\)/);
    assert.equal(r.selfTouch.entry.tag, "new");
  } finally {
    cleanup();
  }
});

test("AC2 — a self file without (new) is GREEN with the eligible-to-ready reason", () => {
  const { store, cleanup } = fresh();
  try {
    store.write("ST-OK", {
      title: "self file present",
      status: "todo",
      body: body("ST-OK", "- tasks/ST-OK.md"),
    });
    const r = store.check("ST-OK");
    assert.equal(r.ok, true);
    assert.match(String(r.reason), /eligible to move to ready/);
  } finally {
    cleanup();
  }
});

test("AC3 — role: compound is exempt (the pool never judges an aggregate's self-file)", () => {
  const { store, dir, cleanup } = fresh();
  try {
    // `role` is frontmatter-only (the store derives `Task.role` from children, not from this field),
    // so write the raw file the way a compound task exists in the real store.
    fs.writeFileSync(
      path.join(dir, "ST-COMPOUND.md"),
      `---\nid: ST-COMPOUND\ntitle: compound aggregate\nstatus: todo\nlabels: []\nparent: null\nchildren: []\nrole: compound\nextra: {}\n---\n${body("ST-COMPOUND")}`,
    );
    const r = store.check("ST-COMPOUND");
    assert.equal(r.ok, true, `compound must not be blocked; got ${JSON.stringify(r)}`);
    assert.match(String(r.reason), /eligible to move to ready/);
    assert.equal(domainSelfTouchCheck(`---\nrole: compound\n---\n${body("ST-COMPOUND")}`, "ST-COMPOUND").compound, true);
  } finally {
    cleanup();
  }
});

test("AC3 — fixture/ac labels are exempt (non-dispatchable, never judged by the pool)", () => {
  const { store, cleanup } = fresh();
  try {
    store.write("ST-FIXTURE", {
      title: "fixture",
      status: "todo",
      labels: ["fixture"],
      body: body("ST-FIXTURE"),
    });
    const r = store.check("ST-FIXTURE");
    assert.equal(r.ok, true, `fixture must not be blocked; got ${JSON.stringify(r)}`);
    assert.match(String(r.reason), /eligible to move to ready/);
  } finally {
    cleanup();
  }
});

test("AC4 — product and plugin expose the SAME function objects (single source, not equal bodies)", () => {
  assert.equal(pluginSelfTouchCheck, domainSelfTouchCheck, "ready-pool-check and task_check must call one selfTouchCheck");
  assert.equal(pluginSelfTouchEntry, domainSelfTouchEntry, "selfTouchEntry must be one object");
  assert.equal(parserExtractTouchesSection, domainExtractTouchesSection, "the ## Touches section reader must be one object");
});
