// @test-group engine
// writestate-single-implementation.test.mjs — pins the "ONE atomic JSON state write" invariant
// (tasks/gap-routine-semantic-dedup-scan-write-state-atomic-split; finding `write-state-atomic-split`
// in `.quay/routine-findings.jsonl`, routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1792940684375`).
//
// ── WHAT WAS WRONG, AND WHY A STATIC PIN ─────────────────────────────────────────────────────────────
// Five `writeState` helpers implemented one behaviour with THREE implementations:
//   · kernel  `packages/quay/src/kernel/write-json-atomic.ts` — the single implementation (tmp + rename);
//   · inline  `ci-runs-collect.ts` / `driver-anchor.ts` — the SAME tmp+rename idiom copied out;
//   · plain   `meta-driver.ts` — a bare `writeFileSync` (O_TRUNC): a concurrent reader can see a
//             zero-length/half-written `.quay/meta-driver-state.json` and read it as "never judged".
// `red-window-triage.ts` / `runner-state-write.ts` already delegated, which is what made the split
// visible as a split. The merge (2026-10-25) made all five delegate. There is no mechanical checker
// for "the atomic idiom was copied again" — that is what this file is.
//
// ⚠️ 2026-12-14 (finding `write-state-unguarded-on-full-suite-state`): red-window-triage stopped
// calling `writeJsonAtomic` DIRECTLY — both of its write paths now route through
// `writeStateGuarded` (runner-state-write.ts), whose runId GENERATION GUARD refuses a write from a
// superseded suite round. That is a STRICTER delegation, not an exception: this file's per-entry
// `delegate` pattern names the entry point each module must funnel through, and the rename/plain
// readings still pin the two shapes that would re-create a second atomic write HERE.
//
// ── THE PREDICATE, AND ITS TWO CONTROLS (hard rule 2: a mention is not a hit, and a zero needs a
//    positive control) ─────────────────────────────────────────────────────────────────────────────
// Judgment is POSITIONAL, not keyword-based: the shipped `codeOnlyText` (source-text-lib.ts — the
// shared comment-mask primitive, imported here and never re-implemented) blanks every COMMENT position
// while leaving string/template literals intact, so the prose in these files that discusses
// "tmp + rename" cannot make the check fire. ⛔ Not reusing `unencapsulated-state-clue.ts`'s
// `stripCommentsAndLiterals` here: that scanner is lossy by design (`//` comments are DELETED, and it
// keeps going when it loses track of a quote) — used as a measuring instrument on these files it
// blanked ~370 lines of meta-driver, which would have made the reading under-count for a reason that
// has nothing to do with the invariant (hard rule 4c: the quantity must survive every intermediate layer).
//   · positive control — the kernel's own source MUST still contain `renameSync(`: if the predicate
//     stopped seeing the real token, every sibling's zero would be zero for the wrong reason
//     (hard rule 4: an always-zero reading is indistinguishable from "nothing wrong").
//   · negative control — the SAME predicate run against a synthetic pre-fix source MUST report both
//     violations, and against a comment that merely MENTIONS the idiom it must report none. It proves
//     the assertions below can take the false value, and that they are not keyword hits.
//
// ⛔ The per-file allowance table is a LITERAL, deliberately not derived from the sources (deriving it
// would let one edit move both the code and the expectation green together). A non-zero `renameAllowance`
// (ci-runs-collect) is its JSONL *text* carrier re-write — read text → patch lines → tmp + rename — which
// is not a JSON state write and which `writeJsonAtomic` (it serializes a VALUE) cannot express. A
// non-zero `plainJsonAllowance` (task-semantic-lock) is a CREATE-EXCLUSIVE `open(…, "wx")` write,
// whose O_EXCL is the mutual exclusion itself. Both are named so a future reader can tell an allowance
// from an oversight; every other entry is 0 on both readings, so a newly copied idiom still reds.
//
// Run: node --test plugin/test/writestate-single-implementation.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { codeOnlyText } from "../scripts/source-text-lib.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");

const KERNEL_REL = "packages/quay/src/kernel/write-json-atomic.ts";

/** Every helper that writes a JSON state file, from the three findings this table pins. Each must
 *  funnel through the kernel — there is no second implementation of the tmp+rename idiom. */
const WRITERS = Object.freeze([
  {
    rel: "plugin/scripts/ci-runs-collect.ts",
    renameAllowance: 1,
    allowWhy: "its JSONL text-carrier ENRICHMENT rewrite (read text → patch lines → tmp + rename) — a line-oriented TEXT carrier, not a JSON state write, so writeJsonAtomic cannot express it",
  },
  {
    // ⚠️ 2026-12-29 (task `gap-meta-claimanchorstartlock`): this file gained ONE `renameSync` — the
    // stale start-lock RECLAIM. It is a LOCK CAS, not a state write: `rename(file, privateTomb)` is
    // the exclusive move that IS the compare-and-swap, followed by an inode+pid comparison of what
    // was actually moved and a `link` restore when a racing starter had rotated the lock between our
    // read and our move. Routing it through `writeJsonAtomic` would re-create the very bug it fixes:
    // a value-write over the lock NAME would clobber a lock a racing starter created in the gap (same
    // reasoning as `task-semantic-lock`'s stale-lock reclaim below). Its JSON state write
    // (`anchor-state.json`) still funnels through the kernel — the `delegates` reading pins that.
    rel: "plugin/scripts/driver-anchor.ts",
    renameAllowance: 1,
    allowWhy: "its stale start-lock RECLAIM is a rename-based compare-and-swap (rename to a private tombstone + inode/pid compare + link restore) — a lock CAS, not a tmp+rename atomic write of a JSON value; a writeJsonAtomic there would clobber a lock a racing starter had just created",
  },
  { rel: "plugin/scripts/meta-driver.ts", renameAllowance: 0 },
  {
    // NOT `writeJsonAtomic` directly any more: the triage routes its write through
    // `writeStateGuarded` (runner-state-write.ts) so it respects the state file's runId GENERATION
    // GUARD — a `--partition` / `--record-verdict` run racing a live suite round must be REFUSED
    // rather than clobber the runner's state (finding `write-state-unguarded-on-full-suite-state`,
    // routine `semantic-dedup-scan`). Transitive delegation still satisfies this test's invariant
    // (ONE atomic JSON write); the rename/plain-write readings below still catch a re-implemented
    // tmp+rename or a bare writeFileSync appearing HERE.
    rel: "plugin/scripts/red-window-triage.ts",
    delegate: /writeStateGuarded\s*\(/,
    delegateWhy: "it writes the single-state file through the generation-guarded writer (runner-state-write.ts), which itself funnels into the kernel",
    renameAllowance: 0,
  },
  { rel: "plugin/scripts/runner-state-write.ts", renameAllowance: 0 },
  // ── finding `semantic-dedup-scan|packages-writejsonatomic-x3` (runId
  //    `semantic-dedup-scan-1797853071560`, verdict `real-duplication`) ─────────────────────────
  // The kernel called itself "the ONE atomic write" while three `packages/quay` writers still
  // re-implemented it, with DIVERGENT cleanup semantics (two left a `.tmp-…` file behind on
  // failure, one unlinked it). All three now delegate; the kernel keeps the cleanup. `writeFileAtomic`
  // (init/atomic-write.ts) is deliberately NOT listed: it writes raw TEXT, which a value-serializing
  // `writeJsonAtomic` cannot express (same reasoning as ci-runs-collect's JSONL allowance above).
  {
    rel: "packages/quay/src/core/semantic-warmup-carriers.ts",
    renameAllowance: 0,
    allowWhy: "re-exports the kernel's writeJsonAtomic; its snapshot/run documents ARE JSON state",
  },
  { rel: "packages/quay/src/semantic/semantic-store.ts", renameAllowance: 0 },
  { rel: "packages/quay/src/semantic/task-semantic-service.ts", renameAllowance: 0 },
  // ── finding `semantic-dedup-scan|task-semantic-lock-private-writejsonatomic` (runId
  //    `semantic-dedup-scan-1798458080879`, verdict `divergent-implementation`) ──────────────────
  // The section lock kept the SECOND copy of the idiom — a `Math.random()` suffix beside the kernel's
  // `randomBytes`, and a `{ok, reason}` return instead of a throw — and its byte-identical sibling in
  // the same `task-semantic-*` family (which ADDITIONALLY left a failed write's temp file on disk,
  // where the lock's copy did clean up) was found by grepping the concept rather than trusting the one
  // line the finding named (hard rule 5b: fixing only the lock would have left the invariant false
  // while this table read green).
  //
  // ⚠️ The LOCK is the reason this table needed a second allowance dimension: its two
  // `openSync(file, "wx")` + `writeFileSync(fd, JSON.stringify(…))` creates are the lock's
  // SINGLE-FLIGHT primitive, not the plain O_TRUNC state write the `plainJsonWrite` reading hunts —
  // and they must NOT be routed through the kernel, because a tmp+rename there would clobber a lock
  // a racing caller had just created (the create-exclusive `wx` open IS the mutual exclusion). Both
  // are named so a future reader can tell an allowance from an oversight; the default stays 0 for
  // every other entry, so a bare `writeFileSync(JSON.stringify)` reappearing anywhere else still reds.
  // ⚠️ On the PRE-FIX sources the same predicate reads the lock `{delegates:true, inlineAtomic:2,
  // plainJsonWrite:3}` and the manifest `{delegates:false, inlineAtomic:1, plainJsonWrite:1}` — i.e.
  // the `delegates` reading alone was a KEYWORD hit on the lock's private function's own NAME (it was
  // called `writeJsonAtomic`), and the two counting readings are what actually caught it. That is why
  // the allowances are per-reading and why both are counted rather than replaced by `delegates`.
  {
    rel: "plugin/scripts/task-semantic-lock.ts",
    renameAllowance: 1,
    allowWhy: "its stale-lock RECLAIM is a rename-based compare-and-swap (renameSync(file, privateName) + token compare) — a lock CAS, not a tmp+rename atomic write of a JSON value; routing it through writeJsonAtomic would destroy the CAS",
    plainJsonAllowance: 2,
    plainWhy: "its two `openSync(file, \"wx\")` + `writeFileSync(fd, …)` creates are the CREATE-EXCLUSIVE single-flight primitive (O_EXCL is the mutual exclusion); a tmp+rename would silently clobber a lock a racing caller just created",
  },
  { rel: "plugin/scripts/task-semantic-manifest.ts", renameAllowance: 0 },
]);

/** Read a repo-relative file as CODE positions (comments blanked by the shared primitive). */
function codeOf(rel) {
  return codeOnlyText(fs.readFileSync(path.join(REPO, rel), "utf8"));
}

/** The three positional readings the assertions use. Pure — both controls reuse it verbatim. */
function inspect(code, delegatePattern = /writeJsonAtomic\s*\(/) {
  return {
    delegates: delegatePattern.test(code),
    inlineAtomic: (code.match(/renameSync\s*\(/g) ?? []).length,
    // A `writeFileSync` whose argument list mentions `JSON.stringify` — the pre-fix `meta-driver`
    // shape. A pid-file write (`writeFileSync(f, \`${pid}\n\`)`) does not land here.
    plainJsonWrite: (code.match(/writeFileSync\s*\([^)]*JSON\.stringify/g) ?? []).length,
  };
}

test("every writeState helper delegates to the kernel's single atomic writer", () => {
  for (const w of WRITERS) {
    const readings = inspect(codeOf(w.rel), w.delegate);
    assert.equal(
      readings.delegates,
      true,
      `${w.rel}: its state write must delegate (${w.delegate}) to the kernel's single atomic JSON ` +
        `write — a re-implemented tmp+rename or a plain writeFileSync is exactly the split this task merged` +
        (w.delegateWhy ? ` (delegation: ${w.delegateWhy})` : ""),
    );
    assert.equal(
      readings.inlineAtomic,
      w.renameAllowance,
      `${w.rel}: renameSync count ${readings.inlineAtomic} ≠ allowance ${w.renameAllowance}` +
        (w.allowWhy ? ` (allowance = ${w.allowWhy})` : "") +
        ` — an inline tmp+rename appearing here is a SECOND implementation of writeJsonAtomic`,
    );
    assert.equal(
      readings.plainJsonWrite,
      w.plainJsonAllowance ?? 0,
      `${w.rel}: plain writeFileSync-of-JSON.stringify count ${readings.plainJsonWrite} ≠ allowance ` +
        `${w.plainJsonAllowance ?? 0}` +
        (w.plainWhy ? ` (allowance = ${w.plainWhy})` : "") +
        ` — that is the non-atomic shape (O_TRUNC ⇒ a concurrent reader observes zero-length/half-written ` +
        `state); route it through writeJsonAtomic`,
    );
  }
});

test("positive control: the predicate SEES the real atomic idiom in the kernel source", () => {
  // If the token count ever reads 0, the sibling zeros above are vacuous (hard rule 4): the predicate
  // would be looking for a token that no longer exists, not finding a clean tree.
  const readings = inspect(codeOf(KERNEL_REL));
  assert.ok(
    readings.inlineAtomic >= 1,
    `the kernel (${KERNEL_REL}) must still contain the tmp+rename idiom this predicate counts`,
  );
  assert.equal(
    readings.plainJsonWrite,
    readings.inlineAtomic,
    "the kernel's own JSON write must be PAIRED with a rename (tmp write + renameSync); " +
      "an unpaired one is an in-place write wearing the atomic file's name",
  );
});

test("negative control: the same predicate DOES report the pre-fix shapes, and stays silent on prose", () => {
  const preFixInline = `
    function writeState(p, state) {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const tmp = \`\${p}.tmp-\${process.pid}\`;
      fs.writeFileSync(tmp, JSON.stringify(state) + "\\n");
      fs.renameSync(tmp, p);
    }`;
  const preFixPlain = `
    function writeState(root, s) {
      const f = path.join(root, STATE_REL);
      fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\\n", "utf8");
    }`;
  assert.deepEqual(inspect(codeOnlyText(preFixInline)), { delegates: false, inlineAtomic: 1, plainJsonWrite: 1 }, "inline pre-fix shape");
  assert.deepEqual(inspect(codeOnlyText(preFixPlain)), { delegates: false, inlineAtomic: 0, plainJsonWrite: 1 }, "plain pre-fix shape");
  // …and a comment merely MENTIONING the idiom must not fire (hard rule 2's other half).
  const prose = `// we used to call fs.renameSync(tmp, p) and fs.writeFileSync(p, JSON.stringify(x)) here\nconst keep = 1;`;
  assert.deepEqual(inspect(codeOnlyText(prose)), { delegates: false, inlineAtomic: 0, plainJsonWrite: 0 }, "a comment mention must not fire");
});
