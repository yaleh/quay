// @test-group engine

// driver-anchor-restart-policy.test.mjs — the anchor's LIFECYCLE (gap-anchor-transient-scope-has-no-restart-policy).
//
// WHY THIS FILE EXISTS (measured 2026-12-15T23:52Z): the anchor ran as
// `systemd-run --user --scope --unit=quay-anchor-*.scope`. A `.scope` is a **one-shot, policy-less**
// unit — `systemctl --user show <unit>.scope -p Restart` prints an EMPTY value, there is no default
// to configure (measured on this host). So when the anchor pid 4091261 died silently, nothing was
// left to start another one: `.quay/quality-round.jsonl` (the main-throughput carrier) went
// unwritten for 8h21m, and the next anchor came up **7h59m50s** later, started by a human.
// ⇒ the unit that REPRESENTS the anchor must be a transient **service**, the only unit type systemd
// supports a `Restart=` policy on.
//
// The four things this file pins (each independently falsifiable):
//   AC1① the launch argv is a transient service: `--unit=quay-anchor-…` present, `--scope` ABSENT.
//   AC1② the restart policy literal is `on-failure` (⛔ never `always`) with a non-empty `RestartSec`.
//   AC1③ the memory envelope survives the unit-type change: `MemoryMax=<envelope>`, `OOmpolicy=continue`
//         and `MemoryAccounting=yes` are all still on the SAME argv (SCOPE_PROPERTY_ARGS not bypassed).
//   AC2   a clean exit is NOT revived: the three exit paths (`graceful-stop` / `drain-complete` /
//         `self-refresh`) exit **0**, and `Restart=always` appears 0 times — `always` would restart
//         the anchor that just handed over, i.e. two anchors dispatching at once.
//   AC3   pid semantics: `--unit` FORKS, so `spawnAnchor` must report the unit's `MainPID`,
//         ⛔ never `systemd-run`'s pid (the launch-side pid that exits within milliseconds).
//
// ⛔ Nothing here starts a real systemd unit: the argv is pure data, the pid reading is driven by an
// injected `run`, and the exit codes come from real `runAnchor` processes inside a tmp workspace.
// (The host-level acceptance of these exact properties is recorded in the task body as a one-off
// reading — see the `systemd-run --property=Restart=on-failure` probe.)

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  ANCHOR_RESTART_POLICY,
  ANCHOR_RESTART_SEC,
  ANCHOR_UNIT_PREFIX,
  anchorLaunchArgv,
  parseSystemdMainPid,
  readAnchorEnvelope,
  readAnchorUnitMainPid,
  resolveAnchorEnvelope,
  resolveAnchorSpawnPid,
} from "../scripts/driver-runtime.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const ANCHOR_SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "driver-anchor.ts");

const GIB = 1024 ** 3;
const INNER = ["node", "--experimental-strip-types", "/w/driver-anchor.ts", "__anchor", "--root", "/w/x"];

/** The PRODUCTION call shape: no `unitType`, no `restart` injected — whatever `resolveAnchorEnvelope`
 *  decides for a real spawn is what these tests judge. */
function productionArgv(extraInner = []) {
  const res = resolveAnchorEnvelope({
    root: "/w/x",
    totalmemBytes: 64 * GIB,
    limitsRaw: undefined,
    systemdRun: true,
    nowMs: 3,
    siblingScopeCount: 0,
  });
  return { res, argv: anchorLaunchArgv([...INNER, ...extraInner], res) };
}

// ── AC1① — the unit TYPE ─────────────────────────────────────────────────────────────────────────
test("AC1① — anchor launch argv is a transient service: contains --unit=quay-anchor- and NOT --scope", () => {
  const { res, argv } = productionArgv();
  assert.equal(res.envelope, "service", `the anchor must resolve to the restart-protected unit type, got ${res.envelope}`);
  assert.equal(res.unitType, "service");
  assert.equal(res.unit.startsWith(ANCHOR_UNIT_PREFIX), true, `unit name: ${res.unit}`);
  assert.equal(res.unit.endsWith(".service"), true, `a scope suffix would mean no Restart= is possible: ${res.unit}`);
  assert.equal(argv[0], "systemd-run");
  assert.equal(argv.includes(`--unit=${res.unit}`), true, `argv carries the named unit: ${argv.join(" ")}`);
  assert.ok(
    argv.some((a) => a.startsWith(`--unit=${ANCHOR_UNIT_PREFIX}`)),
    `the unit name is greppable by the anchor prefix: ${argv.join(" ")}`,
  );
  // ⛔ THE load-bearing negative: `--scope` and a `Restart=` policy are mutually exclusive by unit type.
  assert.equal(argv.includes("--scope"), false, `a transient scope cannot carry a restart policy: ${argv.join(" ")}`);
  // The inner argv is still the TAIL (no shell in between) on both arms.
  assert.deepEqual(argv.slice(argv.length - INNER.length), INNER);
});

// ── AC1② — the restart policy ────────────────────────────────────────────────────────────────────
test("AC1② — the emitted restart policy is --property=Restart=on-failure (⛔ not always) with a non-empty RestartSec", () => {
  const { argv } = productionArgv();
  assert.equal(ANCHOR_RESTART_POLICY, "on-failure", "on-failure is the only policy this mechanism allows");
  const policyArgs = argv.filter((a) => a.startsWith("--property=Restart="));
  assert.deepEqual(policyArgs, ["--property=Restart=on-failure"], `exactly one restart policy, and it is on-failure: ${argv.join(" ")}`);
  const alwaysCount = argv.filter((a) => a === "--property=Restart=always").length;
  assert.equal(alwaysCount, 0, "`always` would revive the anchor that just handed over (self-refresh) ⇒ two dispatchers");
  const secArgs = argv.filter((a) => a.startsWith("--property=RestartSec="));
  assert.equal(secArgs.length, 1, `exactly one RestartSec: ${argv.join(" ")}`);
  const secValue = secArgs[0].slice("--property=RestartSec=".length);
  assert.ok(secValue.length > 0, `RestartSec must be non-empty, got ${JSON.stringify(secValue)}`);
  assert.equal(`--property=RestartSec=${ANCHOR_RESTART_SEC}`, secArgs[0]);
});

// ── AC1③ — the memory envelope is NOT bypassed by the new unit type ─────────────────────────────
test("AC1③ — the service arm still carries MemoryMax=<envelope> and OOmpolicy=continue (SCOPE_PROPERTY_ARGS not bypassed)", () => {
  const { res, argv } = productionArgv();
  assert.ok(res.memoryMax !== null, "the resolver must produce a ceiling for this assertion to be about anything");
  const maxIdx = argv.indexOf(`MemoryMax=${res.memoryMax}`);
  assert.ok(maxIdx > 0, `argv must carry -p MemoryMax=<envelope>: ${argv.join(" ")}`);
  assert.equal(argv[maxIdx - 1], "-p", "the ceiling is still passed as a -p pair");
  const oomIdx = argv.indexOf("OOMPolicy=continue");
  assert.ok(oomIdx > 0, `OOMPolicy=continue must survive the unit-type change: ${argv.join(" ")}`);
  assert.equal(argv[oomIdx - 1], "-p", "and as a -p pair");
  assert.equal(argv.includes("MemoryAccounting=yes"), true, "memory accounting (the MemoryPeak readback) stays on");
  // The env/log plumbing that a service needs (a scope got both for free): a service does NOT inherit
  // the launcher's environment (measured 2026-12-16: 19 manager vars, the caller's absent).
  const noEnv = anchorLaunchArgv(INNER, res, { logFile: "/w/anchor.log", env: { A: "1", "BAD NAME": "x", MULTI: "a\nb" }, sameDir: true });
  assert.equal(noEnv.includes("/w/anchor.log"), false, "the log target is passed as a property, not as a bare token");
  assert.ok(noEnv.includes("--property=StandardOutput=append:/w/anchor.log"), `service log target: ${noEnv.join(" ")}`);
  assert.ok(noEnv.includes("--property=StandardError=append:/w/anchor.log"));
  assert.ok(noEnv.includes("A=1"), "the launcher's environment is forwarded (-E) — a service does not inherit it");
  assert.equal(noEnv.some((a) => a.startsWith("BAD NAME=")), false, "an invalid name is not forwarded (systemd-run would reject the unit)");
  assert.equal(noEnv.includes("MULTI=a"), false, "a multi-line value cannot be carried verbatim (⛔ not silently truncated)");
  assert.equal(noEnv.includes("--same-dir"), true, "the caller's cwd is preserved (scripts fall back to process.cwd())");
});

// ── AC2 — the negative control: clean exits are NOT revived ─────────────────────────────────────
// The harness runs the REAL `runAnchor` in its own process and prints the exit code. `kinds:["outer"]`
// + `invokeKind` is the same shape driver-anchor-stop.test.mjs uses (one kind loop that returns
// immediately ⇒ the anchor reaches its resident loop and can be stopped).
function writeHarness(root) {
  const file = path.join(root, "anchor-restart-harness.mjs");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { runAnchor } from ${JSON.stringify(ANCHOR_SCRIPT)};

const root = process.argv[2];
const mode = process.argv[3];
const opts = {
  root,
  kinds: ["outer"],
  reconcileMs: 30,
  restartDelaySecs: 1,
  logFile: path.join(root, ".quay", "anchor.log"),
  invokeKind: async () => 0,
};
if (mode === "drain-complete") opts.maxReconcilePasses = 3;
if (mode === "self-refresh") {
  opts.selfRefresh = {
    stale: () => true,
    spawnReplacement: () => {
      const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: "ignore" });
      child.unref();
      fs.writeFileSync(path.join(root, ".quay", "replacement.pid"), String(child.pid), "utf8");
      return { pid: child.pid ?? null, error: child.pid ? null : "no pid" };
    },
  };
}
const code = await runAnchor(opts);
process.stdout.write(JSON.stringify({ mode, code }) + "\\n");
process.exit(code);
`,
    "utf8",
  );
  return file;
}

function startHarness(root, file, mode) {
  return spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", file, root, mode], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      QUAY_PLUGIN_ROOT: path.join(root, "plugin"),
      QUAY_ANCHOR_SHUTDOWN_GRACE_MS: "2000",
    },
  });
}

function waitExit(child) {
  return new Promise((res) => {
    if (child.exitCode !== null || child.signalCode !== null) return res();
    child.once("exit", () => res());
  });
}

async function waitFor(predicate, timeoutMs, what) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (predicate()) return;
    if (Date.now() >= deadline) assert.fail(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

test("AC2 — clean exits are not revived: graceful-stop / drain-complete / self-refresh all exit 0 and the policy is on-failure (always: 0)", async (t) => {
  // ① the literal the mechanism emits — `always` must never appear (it would restart the anchor that
  //    just handed over in `self-refresh`, producing two dispatchers).
  const { argv } = productionArgv();
  assert.equal(argv.filter((a) => a === "--property=Restart=always").length, 0);
  assert.deepEqual(argv.filter((a) => a.startsWith("--property=Restart=")), ["--property=Restart=on-failure"]);
  // ② the scope arm cannot carry a restart policy AT ALL (this is why the unit type had to change):
  //    a `.scope` has no `Restart=` property, so the argv must not advertise one there.
  const scopeRes = resolveAnchorEnvelope({ root: "/w/x", totalmemBytes: 64 * GIB, systemdRun: true, nowMs: 3, siblingScopeCount: 0, unitType: "scope" });
  const scopeArgv = anchorLaunchArgv(INNER, scopeRes);
  assert.equal(scopeRes.restart, null, "a scope resolves with NO restart policy (the property does not exist on it)");
  assert.equal(scopeArgv.some((a) => a.startsWith("--property=Restart")), false);

  // ③ the three clean exit paths, measured on REAL anchor processes: 0 / 0 / 0.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "anchor-restart-policy-"));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  const file = writeHarness(root);
  const codes = {};
  t.after(() => {
    const repl = path.join(root, ".quay", "replacement.pid");
    if (fs.existsSync(repl)) {
      try { process.kill(Number(fs.readFileSync(repl, "utf8").trim()), "SIGKILL"); } catch { /* gone */ }
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  // self-refresh — the anchor hands over and exits; `Restart=always` here would resurrect it.
  {
    const child = startHarness(root, file, "self-refresh");
    const out = [];
    child.stdout.on("data", (d) => out.push(String(d)));
    await waitExit(child);
    const line = out.join("").trim().split("\n").filter((l) => l.startsWith("{")).pop();
    assert.ok(line, `harness printed no reading (self-refresh): ${out.join("")}`);
    const reading = JSON.parse(line);
    assert.match(fs.readFileSync(path.join(root, ".quay", "anchor.log"), "utf8"), /exitKind=self-refresh/, "this really was the self-refresh path");
    codes["self-refresh"] = reading.code;
  }
  // drain-complete — the anchor stops itself; `Restart=on-failure` must not fire on success.
  {
    fs.rmSync(path.join(root, ".quay", "anchor.log"), { force: true });
    const child = startHarness(root, file, "drain-complete");
    const out = [];
    child.stdout.on("data", (d) => out.push(String(d)));
    await waitExit(child);
    const line = out.join("").trim().split("\n").filter((l) => l.startsWith("{")).pop();
    assert.ok(line, `harness printed no reading (drain-complete): ${out.join("")}`);
    codes["drain-complete"] = JSON.parse(line).code;
  }
  // graceful-stop — SIGTERM after the signal handler is registered (the "event-loop respawn #1" line).
  {
    fs.rmSync(path.join(root, ".quay", "anchor.log"), { force: true });
    const child = startHarness(root, file, "graceful-stop");
    const out = [];
    child.stdout.on("data", (d) => out.push(String(d)));
    await waitFor(
      () => fs.existsSync(path.join(root, ".quay", "anchor.log")) && /event-loop respawn #1/.test(fs.readFileSync(path.join(root, ".quay", "anchor.log"), "utf8")),
      20_000,
      "the anchor to reach its resident loop (signal handler registered)",
    );
    child.kill("SIGTERM");
    await waitExit(child);
    const line = out.join("").trim().split("\n").filter((l) => l.startsWith("{")).pop();
    assert.ok(line, `harness printed no reading (graceful-stop): ${out.join("")}`);
    codes["graceful-stop"] = JSON.parse(line).code;
  }

  // A visible reading (the task's AC2 quotes it): the three exit codes measured on REAL anchor processes.
  console.log(`[anchor-restart-policy] clean-exit codes: ${JSON.stringify(codes)}`);
  assert.deepEqual(codes, { "self-refresh": 0, "drain-complete": 0, "graceful-stop": 0 }, `the three clean exits must all be exit 0: ${JSON.stringify(codes)}`);
});

// ── AC3 — pid semantics ─────────────────────────────────────────────────────────────────────────
test("AC3 — spawnAnchor reports the unit's MainPID, not systemd-run's pid (a service unit forks)", () => {
  // The parser: `systemctl show -p MainPID` output, three-valued (0 / absent ⇒ null, ⛔ not a pid).
  assert.equal(parseSystemdMainPid("MainPID=4242\n"), 4242);
  assert.equal(parseSystemdMainPid("MainPID=0\n"), null, "0 = the unit has no main process — ⛔ not a pid");
  assert.equal(parseSystemdMainPid(""), null);
  assert.equal(parseSystemdMainPid("LoadState=not-found\n"), null);
  assert.equal(parseSystemdMainPid("MainPID=abc\n"), null);

  // The bounded wait: the unit shows 0 first, then its MainPID.
  const replies = ["MainPID=0\n", "MainPID=4242\n"];
  const waited = readAnchorUnitMainPid("quay-anchor-probe.service", {
    attempts: 5,
    intervalMs: 0,
    run: () => replies.shift() ?? "MainPID=0\n",
  });
  assert.deepEqual(waited, { pid: 4242, reason: null });

  // Never-readable ⇒ an INDEPENDENT value with a named reason (⛔ not `{pid: 0}` / not `childPid`).
  const never = readAnchorUnitMainPid("quay-anchor-gone.service", { attempts: 3, intervalMs: 0, run: () => "MainPID=0\n" });
  assert.equal(never.pid, null);
  assert.equal(typeof never.reason, "string");
  assert.match(never.reason, /MainPID/);

  // THE decision: on the service arm the reported pid is MainPID, ⛔ never the launcher pid. A
  // mutation control that swaps `lookupMainPid(unit).pid` for `childPid` must turn THIS red.
  const launcherPid = 111;
  const mainPid = 222;
  const service = resolveAnchorSpawnPid({
    envelope: "service",
    unit: "quay-anchor-probe.service",
    childPid: launcherPid,
    lookupMainPid: () => ({ pid: mainPid, reason: null }),
  });
  assert.deepEqual(service, { pid: mainPid, error: null }, "the anchor is the unit's MainPID");
  assert.notEqual(service.pid, launcherPid, "the launcher pid exits within milliseconds — it is NOT the anchor");

  // The scope arm (in-place exec) keeps the old semantics: child.pid IS the anchor.
  const scope = resolveAnchorSpawnPid({ envelope: "scope", unit: "quay-anchor-probe.scope", childPid: launcherPid });
  assert.deepEqual(scope, { pid: launcherPid, error: null });

  // A service whose MainPID cannot be read must NOT fall back to a pid-shaped value: a dead anchor
  // reported alive is exactly the form that hides a crash (硬规则 3b).
  const unreadable = resolveAnchorSpawnPid({
    envelope: "service",
    unit: "quay-anchor-probe.service",
    childPid: launcherPid,
    lookupMainPid: () => ({ pid: null, reason: "not found" }),
  });
  assert.equal(unreadable.pid, null);
  assert.notEqual(unreadable.pid, launcherPid);
  assert.match(unreadable.error, /MainPID/);
});

// ── the read side must accept BOTH unit types (a rolling restart has an old anchor in flight) ────
test("readAnchorEnvelope — unit TYPE is read from the kernel and both types are still this mechanism's envelope", () => {
  const reading = readAnchorEnvelope();
  // Whatever this process is in, the answer must never be a bare/malformed value.
  assert.ok(reading.envelope === "none" || reading.envelope === "scope" || reading.envelope === "service", JSON.stringify(reading));
  if (reading.envelope === "none") {
    assert.equal(typeof reading.reason, "string");
    assert.ok(reading.reason.length > 0, "「无包络」必须带具名原因");
  }
});
