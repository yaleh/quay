// @test-group lowconc
// @load-sensitive child-spawn
// @load-sensitive-entry 2026-12-07 child-spawn (spawns real full-suite-runner.ts + a fake-suite child; same
//   wall-clock poll family as full-suite-runner-s02/s11 — see gap-full-suite-runner-test-poll-timeout-load-flake)
//
// gap-meta-writesuitestate — the ABORT-class terminal writers of full-suite-runner.ts (onSignal,
// writeCrashTerminal) previously discarded the inert-guard dimension outright, so a round that was
// aborted AFTER the static checks had already emitted `STATIC_CHECK_NOT_EVALUATED: <name>` lost those
// real readings; when nothing had been observed the carrier had no dimension at all and the reader
// could not tell "this round measured nothing" from "a writer dropped the dimension" (hard rule 5b's
// sibling half — gap-not-evaluated-checkers-never-persisted covered only the green/red main writer;
// gap-meta-abortdetected gave the missing-dimension case its own `suite-aborted` token but left the
// accumulated readings thrown away).
//
// The contract pinned here (both ends checked, not just one):
//   WRITER  — the signal/crash terminal carrier carries `notEvaluatedCheckers` when guards were
//             observed before the abort, and leaves the field ABSENT (⛔ never `[]`) when none were;
//   READER  — collectInertCheckers returns evaluated:true + the names for the former, and
//             `suite-aborted` (⛔ not the writer-regression token `dimension-missing`) for the latter;
//   NEGATIVE CONTROLS — a clean green terminal still reads evaluated:true (the dimension must not be
//             turned into a permanently-absent one), and a terminal red with reason=failed that lost
//             the dimension is STILL `dimension-missing` (a real writer regression is not silenced).
//
// Run: node --experimental-strip-types --test plugin/test/full-suite-runner-terminal-inert-dimension.test.mjs

import { test } from "node:test";
import { assert, fakeSuite, fs, os, path, poll, readState, runRunner, statePath, waitExit } from "./helpers/full-suite-runner-shards-harness.mjs";
import { collectInertCheckers } from "../scripts/meta-driver.ts";

const INERT_LINE = (name) => `STATIC_CHECK_NOT_EVALUATED: ${name}`;

function mkRoot(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `fsr-terminal-inert-${tag}-`));
}

function writeCarrier(root, obj) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(statePath(root), JSON.stringify(obj), "utf8");
}

/** The `...base` fields every runner state write carries (full-suite-runner.ts `base`), so the
 *  carriers below are the REAL shape a reader meets — including systemdRun, which is present when
 *  the round ran inside the cgroup scope. */
const ABORT_BASE = {
  runner: "inner",
  startedAt: "2026-12-04T19:00:00.000Z",
  laneCount: 8,
  scope: "main",
  runId: "gap-meta-writesuitestate-probe",
  pid: 4242,
  systemdRun: { applied: true, memoryMax: "26G", cpuQuota: "200%", tasksMax: 8192 },
};

/** The exact carrier shapes onSignal / writeCrashTerminal emit — terminal (finishedAt = epoch
 *  seconds) and, on the pre-fix writer, with NO notEvaluatedCheckers key at all. */
function abortCarrier(reason, extra = {}) {
  return {
    state: "red",
    reason,
    ...ABORT_BASE,
    finishedAt: 1796410855,
    durationMs: 1234,
    ...extra,
  };
}

/** A fake suite that signals the runner itself (the s02 flake fix: an EXTERNAL kill is delivered to
 *  the node --test harness only intermittently, so the child walks its own ancestor chain up to the
 *  nearest node process — the runner — and SIGTERMs it). The inert marker is emitted FIRST and the
 *  signal is delayed, so the runner's readline has already accumulated it when the handler runs. */
const SELF_SIGNAL_SUITE =
  `echo "${INERT_LINE("direct-to-develop-bypass-check")}" >&2\n` +
  "sleep 3\n" +
  "runner_pid=$PPID\n" +
  'while [ -n "$runner_pid" ] && [ "$runner_pid" != "1" ]; do\n' +
  '  exe=$(readlink "/proc/$runner_pid/exe" 2>/dev/null || true)\n' +
  '  case "$exe" in */node|*/nodejs) kill -TERM "$runner_pid"; break ;; esac\n' +
  '  runner_pid=$(ps -o ppid= -p "$runner_pid" 2>/dev/null | tr -d " ")\n' +
  "done\n" +
  "sleep 5\n" +
  'echo "# fail 0"\nexit 0';

/** A fake suite that emits the inert marker and then blocks until the RUNNER dies (the crash seam
 *  kills it) — bounded (~40s worst case) so a leaked child can never block the suite. */
const CRASH_WINDOW_SUITE =
  `echo "${INERT_LINE("threshold-scope-check")}" >&2\n` +
  "runner_pid=$PPID\n" +
  'while [ -n "$runner_pid" ] && [ "$runner_pid" != "1" ]; do\n' +
  '  exe=$(readlink "/proc/$runner_pid/exe" 2>/dev/null || true)\n' +
  '  case "$exe" in */node|*/nodejs) break ;; esac\n' +
  '  runner_pid=$(ps -o ppid= -p "$runner_pid" 2>/dev/null | tr -d " ")\n' +
  "done\n" +
  'for _i in $(seq 1 400); do [ -d "/proc/$runner_pid" ] || exit 0; sleep 0.1; done\n' +
  "exit 0";

function cleanup(root, dir) {
  // The runner spawns a DETACHED suite-load-sampler that writes <root>/.quay/suite-load-*.jsonl.pid
  // at startup and is never reaped on the signal/crash path (process.exit); under load that delayed
  // .pid write can land DURING teardown (ENOTEMPTY) — retry, same as full-suite-runner-s11.
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}

test("gap-meta-writesuitestate — the unmeasured abort/crash terminal carrier reads as suite-aborted, ⛔ never dimension-missing", () => {
  const root = mkRoot("reader");
  try {
    for (const reason of ["aborted", "crashed"]) {
      writeCarrier(root, abortCarrier(reason));
      const r = collectInertCheckers(root);
      assert.equal(r.evaluated, false, `${reason}: no dimension was observed ⇒ evaluated:false (⛔ a fabricated measured-zero)`);
      assert.deepEqual(r.names, [], `${reason}: no names to enumerate`);
      assert.equal(r.cause, "suite-aborted", `${reason}: a terminal round with no correctness conclusion ⇒ its own cause`);
      assert.notEqual(
        r.cause,
        "dimension-missing",
        `${reason}: ⛔ dimension-missing means "a writer dropped the dimension (mirror regression)" — a reader must not hunt a writer that never dropped anything`,
      );
    }
  } finally {
    cleanup(root);
  }
});

test("gap-meta-writesuitestate — a SIGNAL abort carries the inert guards it already observed, and the reader enumerates them", async () => {
  const root = mkRoot("signal");
  const { f, dir } = fakeSuite(SELF_SIGNAL_SUITE);
  try {
    const child = runRunner({ root, command: `bash ${f}`, laneCount: 8 });
    // Gap-meta-load-hardening: the runner bootstrap under 16-way contention needs the same wide poll
    // the sibling shard uses (a 10s poll flaked on a slow node bootstrap, not on the assertion).
    const s = await poll(
      () => {
        const cur = readState(root);
        return cur && cur.state === "red" && cur.reason === "aborted" && cur.finishedAt !== null ? cur : null;
      },
      { timeoutMs: 30000 },
    );
    await waitExit(child, { timeoutMs: 30000 });
    assert.ok(
      Array.isArray(s.notEvaluatedCheckers),
      `the signal terminal must carry the guards observed before the abort (keys: ${Object.keys(s).sort().join(",")})`,
    );
    assert.deepEqual(
      s.notEvaluatedCheckers.map((c) => c.name),
      ["direct-to-develop-bypass-check"],
      "the carrier names the inert guard it saw (hard rule 3: enumerate, ⛔ count)",
    );
    // Reader end: the same carrier now reads as MEASURED (the accumulated names survive the abort).
    assert.deepEqual(
      collectInertCheckers(root),
      { evaluated: true, names: ["direct-to-develop-bypass-check"], cause: null },
      "the reader enumerates the names instead of reporting the dimension as missing",
    );
  } finally {
    cleanup(root, dir);
  }
});

test("gap-meta-writesuitestate — a CRASHED (uncaughtException) runner carries the inert guards it already observed", async () => {
  const root = mkRoot("crash");
  const { f, dir } = fakeSuite(CRASH_WINDOW_SUITE);
  try {
    const child = runRunner({
      root,
      command: `bash ${f}`,
      laneCount: 8,
      // The seam throws 800ms after the `running` write — AFTER the fake suite has emitted (and the
      // runner's readline has parsed) the inert marker, and while the suite is still in flight (the
      // same window full-suite-runner-phases uses at 500ms for its phase records).
      env: { QUAY_TEST_CRASH_AFTER_RUNNING: "800" },
    });
    const { code } = await waitExit(child, { timeoutMs: 60000 });
    assert.equal(code, 1, "a crashed runner exits 1");
    const s = readState(root);
    assert.equal(s.state, "red");
    assert.equal(s.reason, "crashed");
    assert.ok(
      Array.isArray(s.notEvaluatedCheckers),
      `the crash terminal must carry the guards observed before it died (keys: ${Object.keys(s).sort().join(",")})`,
    );
    assert.deepEqual(
      s.notEvaluatedCheckers.map((c) => c.name),
      ["threshold-scope-check"],
      "the crashed carrier names the inert guard it saw",
    );
    assert.deepEqual(
      collectInertCheckers(root),
      { evaluated: true, names: ["threshold-scope-check"], cause: null },
      "the reader enumerates the names instead of reporting the dimension as missing",
    );
  } finally {
    cleanup(root, dir);
  }
});

test("gap-meta-writesuitestate — a clean GREEN terminal still reads evaluated:true (the dimension is not turned into a permanently-absent one)", async () => {
  const root = mkRoot("green");
  const { f, dir } = fakeSuite('echo "# tests 5"\necho "# pass 5"\necho "# fail 0"\necho "# cancelled 0"\nexit 0');
  try {
    const child = runRunner({ root, command: `bash ${f}`, laneCount: 8 });
    const { code } = await waitExit(child, { timeoutMs: 60000 });
    assert.equal(code, 0, "a plain green round exits 0");
    const s = readState(root);
    assert.equal(s.state, "green");
    assert.deepEqual(s.notEvaluatedCheckers, [], "green terminal: measured zero is an EMPTY ARRAY, ⛔ not an absent field");
    assert.deepEqual(
      collectInertCheckers(root),
      { evaluated: true, names: [], cause: null },
      "negative control: 'checked, none inert' must stay distinguishable from 'not measured'",
    );
  } finally {
    cleanup(root, dir);
  }
});

test("gap-meta-writesuitestate — negative control: a terminal red with reason=failed that lost the dimension is STILL dimension-missing", () => {
  const root = mkRoot("regression");
  try {
    // A round WITH a correctness conclusion (reason=failed) that lacks the dimension is exactly the
    // writer regression `dimension-missing` exists to name — the new suite-aborted branch must not
    // swallow it (hard rule 3b: an over-broad "not measured" token silences a real regression).
    writeCarrier(root, abortCarrier("failed"));
    assert.deepEqual(
      collectInertCheckers(root),
      { evaluated: false, names: [], cause: "dimension-missing" },
      "a failed terminal without the dimension keeps the writer-regression token",
    );
  } finally {
    cleanup(root);
  }
});
