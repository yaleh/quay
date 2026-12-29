// shell-pipe-producer.mjs — run a producer CLI through a REAL SHELL PIPE and report what the
// CONSUMER on the far side actually received (bytes read + whether JSON.parse succeeded).
//
// WHY THIS HELPER EXISTS AT ALL — the carrier is not interchangeable
// ---------------------------------------------------------------------------------------------
// gap-ac305-sh-census-json-pipe-exit-truncation: `plugin/scripts/sh-census-check.ts` ended with
// `process.exit(main(process.argv))`. Node writes stdout ASYNCHRONOUSLY when it is a pipe, so the
// exit killed the process before libuv flushed; AC-305's third arm (`--json | node -e …JSON.parse…`)
// then read only the first completed chunk and the predicate took FALSE while the checker itself was
// healthy (硬规则 4c: the quantity did not survive a layer between producer and consumer).
//
// ⛔ THE OBVIOUS TEST DOES NOT REPRODUCE IT. `spawn(cmd, args, {stdio:"pipe"})` does NOT give the
// child a PIPE: Node hands it a SOCKETPAIR (verified — `/proc/<child>/fd/1` reads `socket:[…]`, not
// `pipe:[…]`), whose send buffer swallows a payload far larger than a pipe's, so the same
// `process.exit()` producer arrives COMPLETE through it. Measured 2026-12-11 on an 86,187-byte
// reading of the same script/fixture:
//
//     shell pipe  (`… | wc -c`)            →  8,192   (truncated every run)
//     spawn stdio pipe (socketpair)        → 86,187   (complete every run — arm proves NOTHING)
//     file redirect                        → 86,187   (complete: file writes are synchronous)
//
// So a test that means "the consumer gets the whole payload" MUST put the payload through a shell
// pipe — which is, not by coincidence, literally the carrier AC-305's third arm uses.
//
// The consumer below is a SEPARATE PROCESS (`node -e …`) reading stdin to EOF, exactly the shape of
// AC-305's arm: it JSON.parses and reports `bytes`. A producer that dies mid-flush makes THIS exit
// non-zero, so the test's status assertion is the defect, not a timeout.

import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { spawnAsync } from "./async-spawn.mjs";

/** POSIX single-quote a token for `bash -c`. */
export function shellQuote(token) {
  return `'${String(token).replaceAll("'", "'\\''")}'`;
}

/** The consumer half. Reads ALL of stdin (to EOF), then reports what arrived. On a parse failure it
 *  still prints the report (so the byte count is visible) but exits 1. */
const CONSUMER_SRC =
  "const s=require('node:fs').readFileSync(0,'utf8');" +
  "const bytes=Buffer.byteLength(s,'utf8');" +
  "try{const j=JSON.parse(s);process.stdout.write(JSON.stringify({bytes,parseOk:true," +
  "evaluated:j.evaluated===undefined?null:j.evaluated," +
  "scripts:(j.totals&&typeof j.totals.scripts==='number')?j.totals.scripts:null," +
  "filesIsArray:Array.isArray(j.files)}))}" +
  "catch(e){process.stdout.write(JSON.stringify({bytes,parseOk:false,error:String(e&&e.message)}));process.exit(1)}";

/** `{cmd, args}` → `'<cmd>' '<arg>'…`. */
function producerCmd({ cmd, args }) {
  return [cmd, ...args].map(shellQuote).join(" ");
}

/**
 * Run `producer` with its stdout on a REAL SHELL PIPE, consumed by a separate `node -e` process.
 * Returns `{ status, report, stderr }` where `report` is the consumer's `{bytes, parseOk, …}` (null
 * if even that was unreadable — deliberately distinguishable from a zero-byte report, 硬规则 3b).
 *
 * ── `holdStdinMs` — the CARRIER-LIVENESS arm's determinism knob (measured 2026-12-29) ────────────
 * "a shell pipe truncates a `process.exit()` producer" is only TRUE while the pipe is still full when
 * the producer exits. A FAST reader drains as the producer writes, each write finds space, and the
 * whole payload lands — so the liveness arm (AC-305's premise) went red on 4 of 10 CI runs while the
 * carrier was in fact intact, i.e. the arm was measuring reader scheduling, not the carrier.
 * `holdStdinMs` makes the premise follow from the CONSTRUCTION instead of from luck: the consumer
 * busy-waits before touching stdin, so the 64 KiB pipe buffer is full when the producer calls
 * `exit()`, and the tail is dropped every run. ⛔ The assertion it guards is unchanged — the arm
 * still fails if the carrier ever stops truncating the exit() form.
 */
export async function runThroughShellPipe(producer, opts = {}) {
  const hold = Number.isFinite(opts.holdStdinMs) && opts.holdStdinMs > 0 ? Math.floor(opts.holdStdinMs) : 0;
  const consumer = hold === 0
    ? CONSUMER_SRC
    : `const until=Date.now()+${hold};while(Date.now()<until){}` + CONSUMER_SRC;
  const line = `${producerCmd(producer)} 2>/dev/null | ${shellQuote(process.execPath)} -e ${shellQuote(consumer)}`;
  const r = await spawnAsync("bash", ["-c", line], { encoding: "utf8" });
  let report = null;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    /* left null: "the consumer's own report is unreadable" is its own state, never a 0-byte reading */
  }
  return { status: r.status, report, stderr: r.stderr };
}

/**
 * Run the SAME producer with stdout REDIRECTED TO A FILE — the carrier that cannot lose bytes, and
 * therefore the reference the pipe arm is compared against. Returns `{ status, bytes, stderr }`.
 */
export function runToFile(producer, filePath) {
  const fd = fs.openSync(filePath, "w");
  try {
    const r = spawnSync(producer.cmd, producer.args, { stdio: ["ignore", fd, "pipe"], encoding: "utf8" });
    return { status: r.status, bytes: fs.statSync(filePath).size, stderr: r.stderr };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * A fixture producer that emits `bytes` of valid JSON and then exits via the OLD `process.exit()`
 * form. Used as the CARRIER-LIVENESS arm: it proves the shell pipe in this test run still truncates
 * such a producer, so the neighbouring "pipe == file" assertion is a measurement and not an echo
 * (硬规则 3b / 4 推论三). Returns the file path to run with `process.execPath`.
 */
export function writeExitingProducer(dir, bytes) {
  const file = `${dir}/exiting-producer.mjs`;
  fs.writeFileSync(
    file,
    'const n=Number(process.argv[2]);\n' +
      'const payload=JSON.stringify({pad:"x".repeat(n),tail:"SENTINEL"});\n' +
      "process.stdout.write(payload);\n" +
      "process.exit(0);\n",
  );
  return file;
}

/** The same producer with the FIXED form — `process.exitCode` — so the drain happens. */
export function writeExitCodeProducer(dir, bytes) {
  const file = `${dir}/exitcode-producer.mjs`;
  fs.writeFileSync(
    file,
    'const n=Number(process.argv[2]);\n' +
      'const payload=JSON.stringify({pad:"x".repeat(n),tail:"SENTINEL"});\n' +
      "process.stdout.write(payload);\n" +
      "process.exitCode=0;\n",
  );
  return file;
}
