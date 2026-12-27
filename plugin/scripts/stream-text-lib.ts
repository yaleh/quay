// stream-text-lib.ts — the ONE home of the bounded-TEXT recorder pair (`boundedTail` / `boundedHead`)
// for the captured stdout/stderr of a spawned model call.
//
// WHY THIS MODULE EXISTS. The semantic-dedup-scan routine (.quay/routine-findings.jsonl, finding
// `tail-truncation-pair`, routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1798371646316`,
// ts 2026-12-27T11:40:46.316Z, concept_key `semantic-dedup-scan|tail-truncation-pair`, observed
// symbols `boundedTail` / `tail`, kind `byte-identical-body`, verdict `real-duplication`) found ONE
// seven-line recorder written twice — byte-identical apart from its name and `export`:
//   plugin/scripts/open-semantic-discovery-routine.ts:1039  `export function boundedTail(…)`
//   plugin/scripts/report-model-host.ts:454                 `function tail(…)`   (private)
// and no format-or-stream helper module anywhere in either carrier's surface to hold it. The task's
// requested action is exact: `extract`. Both carriers now import this module; the private copy is
// gone, and `open-semantic-discovery-routine.ts` re-exports the pair so its own consumers
// (`cross-project-dogfood-routine.ts`, `plugin/test/open-semantic-discovery-routine.test.mjs`) keep
// the import path they always had — an extraction must not move a public export face.
//
// ⛔ WHY A NEW MODULE AND NOT ONE OF THE EXISTING LIBS (硬规则 5b cuts both ways — "reuse" is not
// "dump it in the nearest shared file"):
//   · `source-text-lib.ts` is about SCANNING SOURCE TEXT for comment/position semantics (which byte
//     is code, which is a comment, which span is an argument). This module is about the TEXT OF A
//     STREAM that a child process produced. Different question, different surface.
//   · `gate-script-base.ts` is the CLI framework prelude shared by gate scripts (argv table, direct-entry
//     judgement). A truncation recorder is not a framework primitive; filing it there would make that
//     module's declared question dishonest.
//
// CONTRACT (pinned by the carriers' call sites AND by
// `plugin/test/gap-routine-semantic-dedup-scan-tail-truncation-pair.test.mjs`):
//   · the truncation is RECORDED, never implied — every answer carries `truncated` and `chars`, so a
//     short reading and a complete one can never read identically (硬规则 3b). ⛔ Do NOT "simplify"
//     this into a bare `string`: the `truncated` bit is the whole point of the recorder.
//   · `s` is `unknown` on purpose — a missing stream (`undefined`/`null`) or a non-string is `""`, not
//     a crash. A spawn that produced no stderr is a real, common input.
//   · `chars` is the length of the INPUT text (how much there was), not of the returned span.
//   · `boundedTail` returns the END (where a cause that arrived late lives), `boundedHead` the START
//     (where the launcher's startup framing lives). ⛔ The pair is kept because a reader cannot know
//     in advance WHICH end holds the answer — and the two are NOT folded into one dynamic-key helper:
//     that would trade a named, typed return (`{tail,…}` / `{head,…}`) for a computed key, weakening
//     both carriers' types for a two-line saving.
//
// ⛔ WHAT IS DELIBERATELY *NOT* FOLDED IN (they are a DIFFERENT class, not a missed copy — the same
// discrimination `argv-record-lib.ts` makes for its four domain dispatchers): a truncation that
// returns a STRING with a marker appended (plugin/scripts/quality-gate-driver.ts's
// `oneLine.slice(0, max) + "…(truncated)"`, plugin/scripts/codebuddy-probe-lib.ts's `t.slice(0, max)`
// + byte count) carries no `truncated`/`chars` reading, and packages/quay/src/core/acceptance-runner.ts
// keeps both ends with a `…` marker — each is a different contract on a different surface (the Core
// package must not import `plugin/**`: `plugin/scripts/import-graph-check.ts`, reverseEdges: 0).
// Merging them would change what their callers receive.
//
// The standing guard: the test named above sweeps `plugin/scripts` (comment-masked — a mention in a
// comment cannot satisfy it, 硬规则 2) for a function body carrying this recorder's fingerprint and
// asserts the offender set is EXACTLY this file, in both directions (the retired bodies must still
// read as copies; an unrelated `slice` must not). The routine therefore cannot simply re-find the
// same pair on its next pass.

/** A bounded TAIL of a text stream, with the truncation itself RECORDED rather than implied.
 *  Truncating silently would make a short tail and a complete one read identically (硬规则 3b), so a
 *  reader gets `truncated` alongside the tail and never has to infer whether the cause was cut off. */
export function boundedTail(s: unknown, max: number): { tail: string; truncated: boolean; chars: number } {
  const text = typeof s === "string" ? s : "";
  return text.length <= max
    ? { tail: text, truncated: false, chars: text.length }
    : { tail: text.slice(text.length - max), truncated: true, chars: text.length };
}

/** The HEAD half of `boundedTail`, with the same recorded truncation. A stream's head is where the
 *  launcher's startup framing lives (the init event, the connectors notice); the tail is where a cause
 *  that arrived late lives. ⛔ Both are kept because a reader cannot know in advance which end holds the
 *  answer, and the pair is what makes "the stream started and then stopped" legible. */
export function boundedHead(s: unknown, max: number): { head: string; truncated: boolean; chars: number } {
  const text = typeof s === "string" ? s : "";
  return text.length <= max
    ? { head: text, truncated: false, chars: text.length }
    : { head: text.slice(0, max), truncated: true, chars: text.length };
}
