// @test-group product
// serve-sessions-spawn.test.mjs — the ONE `POST body → spec → spawn → JSON` handler behind
// POST /sessions/new and POST /sessions/resume.
//
// Task: gap-routine-semantic-dedup-scan-serve-session-handlers.
// Routine `semantic-dedup-scan`, probe `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1797523841905`, ts 2026-12-17T16:10:41.905Z (kind `byte-identical-body`,
// verdict `real-duplication`): `handleNewSession` and `handleResumeSession` differed ONLY in which
// argv builder they called and which i18n row named their refusal — two copies of one HTTP decision
// table, so a future fix would have had to be applied twice and only one copy would have got it.
//
// WHAT THIS FILE PINS — and why the obvious test would have been the wrong one.
//
// "Both routes still 400 on invalid input" PASSED before the fix too, twice over, in two copies. It
// is the 硬规则 4 推论三 shape: a criterion the OLD arrangement satisfies measures nothing about
// the change. So the assertions are structural first and behavioral second:
//
//   ① SINGLE SOURCE — the spawn-and-answer body appears exactly ONCE in the production file, and
//      that one occurrence is the shared helper. A re-introduced local copy in either route leaves
//      ① red even if its body is byte-identical.
//   ② BOTH ROUTES DELEGATE — each exported handler is THIN (≤ 8 lines) and contains none of
//      `parsePostBody(` / `spawnSession(` / `writeJson(`; both call `handleSessionSpawn(`.
//      ① alone would also pass if a route had been deleted outright; ② pins that both routes still
//      REACH the one implementation rather than losing the capability.
//   ③ DIVERGENCE PRESERVED (behavior) — the two routes must still spawn their OWN argv:
//      /sessions/new `--session-id <uuid>` (mint), /sessions/resume `--resume <uuid>` (continue,
//      ⛔ never a fresh id — AC2's context-preservation contract), and each must 400 with ITS OWN
//      dictionary row. This is the arm a wiring swap inside the extraction would red.
//   ④ NEGATIVE CONTROL (硬规则 2's zero-count half) — the extraction probe must come back EMPTY for
//      a handler name that does not exist, so ②'s per-handler match cannot be passing vacuously;
//      and the 200 reading is only accepted once the mock launcher actually wrote its argv (a
//      missing file is a TIMEOUT, never an empty-argv "pass").
//
// Run: node --no-warnings --experimental-strip-types --test packages/quay/test/serve-sessions-spawn.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { handleNewSession, handleResumeSession } from "../src/serve/serve-handlers.ts";
import { SESSIONS_LABELS } from "../src/serve/view/serve-i18n.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");
const PRODUCTION_FILE = path.join(REPO_ROOT, "packages", "quay", "src", "serve", "io", "serve-sessions.ts");
const SRC = fs.readFileSync(PRODUCTION_FILE, "utf8");

/** The exact spawn+answer body — the thing that must exist ONCE. Both copies used to carry it
 *  verbatim; a re-inlined route brings the count back to 2. */
const SPAWN_AND_ANSWER = "const { pid } = spawnSession(spec.argv, cfg.workspaceRoot);";

/** Every top-level occurrence of `needle` in `haystack` (enumerated, not a boolean — 硬规则 3). */
function occurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

/** The full source of one exported handler, or null when no such handler is declared. Non-greedy up
 *  to the first COLUMN-0 `}`: these handlers are top-level functions whose bodies contain no
 *  column-0 brace, so that brace is their own closing one. */
function handlerBody(name) {
  const m = SRC.match(new RegExp(String.raw`export async function ${name}\([\s\S]*?\n\}`));
  return m ? m[0] : null;
}

test("① SINGLE SOURCE — the spawn-and-answer body exists exactly ONCE, inside the shared helper", () => {
  const count = occurrences(SRC, SPAWN_AND_ANSWER);
  // The non-zero half first: print what matched, so a needle that names nothing cannot read as
  // "clean" (硬规则 2: 零计数要对着已知为真的样本干跑).
  const matchingLines = SRC.split("\n").filter((l) => l.includes(SPAWN_AND_ANSWER)).map((l) => l.trim());
  assert.deepEqual(matchingLines, [SPAWN_AND_ANSWER], `exactly one copy of the spawn+answer body (found ${count}): ${JSON.stringify(matchingLines)}`);
  // …and that one copy is the shared helper's, not a route's.
  const helper = SRC.match(new RegExp(String.raw`async function handleSessionSpawn\([\s\S]*?\n\}`));
  assert.ok(helper, "the shared helper is declared");
  assert.ok(helper[0].includes(SPAWN_AND_ANSWER), "the single copy of the body lives in handleSessionSpawn");
  assert.equal(occurrences(SRC, "async function handleSessionSpawn("), 1, "the helper itself is declared once");
});

test("② BOTH ROUTES DELEGATE — each handler is thin and parses/spawns/answers nothing itself", () => {
  for (const [name, label] of [["handleNewSession", "newSessionInvalid"], ["handleResumeSession", "resumeSessionInvalid"]]) {
    const body = handlerBody(name);
    assert.ok(body, `${name} is declared (the probe's needle is real)`);
    assert.ok(body.includes("handleSessionSpawn("), `${name} delegates to the shared handler`);
    // The route keeps exactly its two legitimate differences: the builder it names and its row.
    assert.ok(body.includes(label), `${name} names its OWN refusal row (${label})`);
    for (const leaked of ["parsePostBody(", "spawnSession(", "writeJson("]) {
      assert.ok(!body.includes(leaked), `${name} does not carry its own ${leaked} copy`);
    }
    const lines = body.split("\n").length;
    assert.ok(lines <= 8, `${name} is a thin wrapper (${lines} lines ≤ 8) — a growing body means the extract was undone`);
  }
});

test("③ DIVERGENCE PRESERVED — each route 400s with ITS OWN dictionary row, in BOTH languages", async () => {
  // Distinctness of the two rows is load-bearing: if they were collapsed into one, a swapped wiring
  // would still satisfy the per-route assertion below.
  assert.notEqual(SESSIONS_LABELS.newSessionInvalid.en, SESSIONS_LABELS.resumeSessionInvalid.en,
    "the two refusal rows really are distinct (else a swapped wiring passes §③ vacuously)");
  for (const lang of ["en", "zh"]) {
    // An INVALID body ({} ⇒ no profile/permissionMode) exercises the 400 branch — no spawn.
    const newRes = fakeRes();
    await handleNewSession(fakeReq("{}"), newRes, { workspaceRoot: os.tmpdir(), lang });
    assert.equal(newRes.status, 400, `POST /sessions/new (${lang}) is the validation 400`);
    assert.equal(JSON.parse(newRes.body).reason, SESSIONS_LABELS.newSessionInvalid[lang],
      `POST /sessions/new (${lang}) answers with the NEW-session row`);

    const resumeRes = fakeRes();
    await handleResumeSession(fakeReq("{}"), resumeRes, { workspaceRoot: os.tmpdir(), lang });
    assert.equal(resumeRes.status, 400, `POST /sessions/resume (${lang}) is the validation 400`);
    assert.equal(JSON.parse(resumeRes.body).reason, SESSIONS_LABELS.resumeSessionInvalid[lang],
      `POST /sessions/resume (${lang}) answers with the RESUME row`);
  }
});

test("③ DIVERGENCE PRESERVED — new mints --session-id, resume continues --resume (real spawn)", async () => {
  // A real `bash <plugin>/scripts/quay-launch.sh` spawn against a mock launcher that writes its own
  // argv. QUAY_PLUGIN_ROOT is the documented hermetic seam (plugin-root.ts reading ①).
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "quay-session-spawn-"));
  const pluginRoot = path.join(tmp, "plugin");
  fs.mkdirSync(path.join(pluginRoot, "scripts"), { recursive: true });
  const argvOut = path.join(tmp, "argv.txt");
  fs.writeFileSync(path.join(pluginRoot, "scripts", "quay-launch.sh"),
    '#!/usr/bin/env bash\nprintf \'%s\\n\' "$@" > "$QUAY_SESSION_ARGV_OUT"\n', { mode: 0o755 });

  const prevRoot = process.env.QUAY_PLUGIN_ROOT;
  const prevOut = process.env.QUAY_SESSION_ARGV_OUT;
  process.env.QUAY_PLUGIN_ROOT = pluginRoot;
  process.env.QUAY_SESSION_ARGV_OUT = argvOut;
  try {
    const sid = "066a1382-fde0-410b-bee1-78a4b5886132";

    const newRes = fakeRes();
    await handleNewSession(fakeReq(JSON.stringify({ profile: "task-worker", permissionMode: "bypassPermissions", sessionId: sid })), newRes, { workspaceRoot: tmp, lang: "en" });
    assert.equal(newRes.status, 200, "valid /sessions/new is a 200");
    const newBody = JSON.parse(newRes.body);
    assert.equal(newBody.ok, true);
    assert.equal(newBody.sessionId, sid, "the pinned id is echoed back");
    const newArgv = await readArgv(argvOut);
    assert.ok(newArgv.includes("--session-id"), "new mints via --session-id");
    assert.ok(newArgv.includes(sid), "…with the requested id");
    assert.ok(!newArgv.includes("--resume"), "new does NOT resume");
    fs.rmSync(argvOut, { force: true });

    const resumeRes = fakeRes();
    await handleResumeSession(fakeReq(JSON.stringify({ sessionId: sid, profile: "task-worker", permissionMode: "bypassPermissions" })), resumeRes, { workspaceRoot: tmp, lang: "en" });
    assert.equal(resumeRes.status, 200, "valid /sessions/resume is a 200");
    assert.equal(JSON.parse(resumeRes.body).sessionId, sid, "the SAME session id comes back (context preserved)");
    const resumeArgv = await readArgv(argvOut);
    assert.ok(resumeArgv.includes("--resume"), "resume continues via --resume");
    assert.ok(resumeArgv.includes(sid), "…on the exact id");
    assert.ok(!resumeArgv.includes("--session-id"), "⛔ resume never mints a fresh id (a fresh id ⇒ context lost ⇒ 假)");
  } finally {
    if (prevRoot === undefined) delete process.env.QUAY_PLUGIN_ROOT; else process.env.QUAY_PLUGIN_ROOT = prevRoot;
    if (prevOut === undefined) delete process.env.QUAY_SESSION_ARGV_OUT; else process.env.QUAY_SESSION_ARGV_OUT = prevOut;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("④ NEGATIVE CONTROL — the extraction probe is empty for a handler that does not exist", () => {
  // If `handlerBody` matched anything (or the file were unreadable), ② would be a vacuously-green
  // check. One real name and one absent name pin both directions.
  assert.equal(handlerBody("handleNoSuchSessionRoute"), null, "an absent handler yields NO body (the probe is not always-truthy)");
  assert.ok(handlerBody("handleNewSession"), "a real handler yields its body (the probe is not always-null)");
});

// ── fakes: the handler's HTTP boundary, driven directly (no server, no port) ─────────────────────

/** A minimal IncomingMessage: `readBody` only reads `headers["content-type"]` and attaches
 *  `data`/`end`/`error` listeners, so the events are emitted on the next turn — AFTER the handler
 *  has attached them. */
function fakeReq(body, contentType = "application/json") {
  const listeners = new Map();
  const req = {
    headers: { "content-type": contentType },
    on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(cb);
      return req;
    },
    destroy() {},
  };
  setImmediate(() => {
    for (const cb of listeners.get("data") ?? []) cb(Buffer.from(body));
    for (const cb of listeners.get("end") ?? []) cb();
  });
  return req;
}

/** A minimal ServerResponse: `writeJson` calls `writeHead(status, headers)` then `end(body)`. */
function fakeRes() {
  const out = { status: 0, body: "" };
  return {
    writeHead(status) { out.status = status; },
    end(b) { out.body = String(b); },
    get status() { return out.status; },
    get body() { return out.body; },
  };
}

/** Poll for the mock launcher's argv file. A missing file is a real failure (the 200 path never
 *  spawned) — ⛔ never fold it into an "empty argv" pass. */
async function readArgv(file) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`the mock launcher never wrote ${file} — the 200 branch did not spawn a session`);
}
