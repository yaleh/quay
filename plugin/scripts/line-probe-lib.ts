// line-probe-lib.ts — the ONE "probe a line with N regexes, keep the first captured group" helper
// for plugin/scripts.
//
// WHY THIS MODULE EXISTS (routine finding
// `duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact`, routine `architecture-analysis`,
// runId `architecture-analysis-1798815247515`, concept_key
// `architecture-analysis|duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact`): the
// architecture-analysis probe and ArchGuard's own duplicate detector agreed on one Type-2 structural
// clone (identifiers and regex literals normalized; group hash ecc7ffbd7ed7df81, 56 tokens,
// 2 members, 7 savable lines) in two carriers —
//   plugin/scripts/oom-classify.ts            — private `lineTs`
//   plugin/scripts/worker-retry-exemption.ts  — private `staticBlockNamedArtifact`
// Both bodies were, verbatim in shape: `const m = /re/.exec(line); if (m) return m[1];` twice, then
// `return null`. The ONLY per-site content is the two regexes, and each call site's two patterns are
// genuinely different (a journal timestamp prefix vs. a violation-detail artifact token), so the
// duplication is the CONTROL FLOW, not the domain rule.
//
// ⛔ WHAT THIS IS *NOT*: there is no "one line-probe semantics" being imposed here. `oom-classify.ts`
// also has a `field()` probe (`if (!m) return null; return m[1] === "" ? "" : m[1];`) and
// `codebuddy-plugin-channel.ts` has a single-pattern `head` probe; those are deliberately NOT folded
// in — they are one-probe shapes with their own absent-match behaviour (a single probe has no
// ordering to name, and `field` distinguishes "" from null). Folding them would be a behavior change.
// This module only owns the TWO-probe,two-capture ordering, whose one non-obvious rule is that the
// FIRST pattern in the array wins.
//
// CONTRACT (pinned by both call sites AND by `plugin/test/line-probe-lib.test.mjs`):
//   · patterns are tried LEFT TO RIGHT; the first one that matches decides the result;
//   · the result is that match's capture group 1 — a pattern with no group, or whose group did not
//     participate, yields `null` rather than `undefined` (the return type is `string | null`, and an
//     `undefined` smuggled through it would be indistinguishable from "no pattern matched");
//   · `null` means NO pattern matched (never "matched but captured nothing to report" — see above);
//   · a `g`/`y` pattern is tolerated: `lastIndex` is cleared before each attempt, so a stateful
//     literal cannot make the SECOND line read differently from the first (硬规则 4b — a reading that
//     depends on call order is not a reading).
//
// The standing guard: `plugin/test/line-probe-lib.test.mjs` scans the probe's OWN surfaces
// (`plugin/scripts/*.ts|mjs|js` + `packages/*/src`, comment-masked so a mention cannot satisfy it) for
// the two-consecutive-probes-then-`return null` fingerprint and asserts the carrier set is EMPTY —
// every line-probe goes through this module, so a private copy reappearing anywhere reds that test.
// The routine therefore cannot simply re-find the same pair on its next pass.

/**
 * The capture group of the FIRST of `patterns` that matches `line`; `null` when none does.
 *
 * See the module header for the contract — in particular that a pattern which matches but captures
 * nothing reads as `null`, not `""`.
 */
export function firstCaptured(line: string, patterns: readonly RegExp[]): string | null {
  for (const re of patterns) {
    // A `g`/`y` literal carries `lastIndex` ACROSS calls; clearing it keeps this function a pure
    // function of (line, patterns) instead of a function of call history.
    re.lastIndex = 0;
    const m = re.exec(line);
    if (m) return m[1] ?? null;
  }
  return null;
}
