# Offline domain-history readiness (GOAL-932 / AC-1107)

Task: `gap-domain-history-q8-offline-readiness`
Criterion: `node scripts/analysis/domain-history-offline-readiness.mjs --check`
Witness: `bash scripts/test.sh plugin/test/domain-history-offline-readiness.test.mjs`
Machine-readable companion: `domain-history-offline-readiness.json` (this document explains and
quotes it; the JSON is the reading).

**Verdict: OFFLINE-READY.** All four repair legs pass on **actual offline mechanism executions**
over isolated workspaces. That is a statement about the *mechanism*, not about the literature:
**offline readiness is not a real evaluation, not Q8 semantic/model success, and not a release.**
Those three remain separate, unpaid, and unclaimed here.

## What "offline readiness" means here

Four gaps were measured by the retained Q8 evaluation (`domain-history-q8-baseline-refusals.*`,
pinned to *its own* implementation binding). Each is repaired and each is judged by an arm that can
be FALSE:

| arm | question | what would make it fail |
|---|---|---|
| `CODEC-GROUNDED` | does the shipping codec decode the REAL frozen dependency in both declared spellings, and refuse a malformed value as a FORMAT reading? | a codec that accepts a nonexistent or multi-endpoint edge, or reports a parse failure as a corpus fact |
| `REJECTED-RAW` | does a contract-invalid answer keep its exact bytes/hash/attempt/execution/producer/refusal on disk before the retry, and publish nothing? | a runtime that drops the bytes, caches them, publishes an artifact, or moves a pointer |
| `DOMAIN-VALIDATE` | is `report validate --kind domain-history` evaluated over the domain artifact + frozen source, with named nonpasses? | a validator that falls back to claims, or one nonpass that cannot tell absent from forged from corrupt |
| `FACTFUL-COVERAGE` | do all five non-task families plus tasks reach the frozen artifact and the prompts, with multi-page coverage? | a producer that freezes the rows alone, a page count passed off as a corpus, or a task-only mode that is not distinct |

The four **controls** (`--inject-control-failure <name>`) mutate the mechanism, ⛔ not the
expectation: `false-edge-acceptance`, `rejected-raw-loss`, `claims-fallback-validation`,
`fact-family-omission`. Each must redden **its own** arm — and only its own. A criterion that cannot
fail is not a measurement.

## The four legs, and what was actually measured

1. **Grounded codec.** `task-codec.ts` split a `dependency-edge` basis on the ASCII `->` only. The
   Q8 reduce wrote `A → B`; `to` stayed `undefined` and the refusal said 「the frozen corpus carries
   no dependency edge」 — blaming the data for the parser. `parseDependencyEdge` now accepts exactly
   the declared spellings (`->` and `→`, whitespace tolerated), requires **two non-empty endpoints**,
   and returns `answer-edge-syntax-invalid` (a parse reading). A syntactically valid edge the corpus
   does not carry is still `answer-theme-basis-mismatch` (a fact reading). The synthesis prompt now
   **declares** the spelling (`TASK_PROMPT_VERSION` → `…/v4`), so a reply is never judged on a format
   the prompt withheld. Invented member labels, nonexistent sections, wrong hashes, cross-scope
   references and rewritten relations keep their own named refusals.
2. **Durable rejected raw reply.** `run-store/analyzer-attempts.ts` writes one immutable file per
   `(execution, shard, attempt)` under `.quay/reports/runs/<runId>/analyzer-attempts/` **before** the
   retry decision. It carries the exact bytes, their sha256, the attempt and execution numbers, the
   producer identity (kind/schema/codec/prompt/model/plan), the named refusal and the attempt's own
   usage. The witness proves it survives a **real process death** between attempt 1 and its retry
   (child process, `process.exit`), and that a resumed execution writes a *different* address for its
   own attempt 1 instead of colliding with the dead execution's history. A rejected reply is never a
   shared-cache shard, an artifact, or a `latest` movement.
3. **Kind-correct public validation.** `report/domain-validation.ts` re-derives three things — the
   artifact's own address, the run-bound frozen input (re-derived from the approved snapshot on
   disk), and every evidence id against the frozen bytes — and names `unknown-kind`,
   `run-kind-mismatch`, `artifact-binding-mismatch`, `frozen-snapshot-absent`, `frozen-bytes-corrupt`
   and `forged-evidence` as **different** nonpasses. Legacy claims validation is byte-for-byte
   unchanged, and a domain run read through the legacy validator is a *different* reading (which the
   witness asserts).
4. **Full available facts.** `semantic/domain-history/collection-service.ts` is the one place that
   collects (`collectDomainFacts`), freezes (with the bundle inside the snapshot's content address),
   derives the accepted plan and binds the Q2 plan. `quay report plan --kind domain-history --out
   <file>` is the public zero-model entry; the Q8 producer goes through the **same** service, so the
   producer and the public path cannot carry two corpora. The frozen bundle covers `goal`, `commit`,
   `event`, `attempt`, `session-ref` plus the `task` family, the coverage re-derives over more than
   one page (counts are corpora, cursors chain), and `--no-facts` is an explicit, distinct artifact.

## The producer's no-launch preflight

The retained producer can now only spend money with an explicit `--launch`. With no flag (or with
`--preflight`) it records a **zero-model preflight**: the factful handoff, the accepted plan, the
declared roots/selection, and the identity of the launcher it *would* use (`--offline-launcher`,
recorded and **not executed**). `--preflight --launch` is a contradiction refused by name
(`preflight-cannot-launch`). The witness runs the preflight on an isolated workspace and asserts
that no run directory, no latest pointer and **no model call** appeared.

## What this evidence does not claim

- No live model was invoked. The codec arm uses the **real frozen dependency from this checkout's
  own task files**; the run arms use a *generated offline launcher* whose every reply is decoded by
  the shipping codec before it is recorded.
- Historical rejected bytes from the Q8 runs were never persisted and **cannot be reconstructed from
  a refusal reason**. The witnesses here are explicitly diagnostic-derived from frozen material.
- The public CLI path (`plan`/`validate`/`query`/`evidence`) is exercised by the witness file; the
  criterion exercises the same service entry points those commands call.
- Nothing here is Q8 semantic success, Q9 release evidence, or a substitute for either.

## Reproduce

```
node scripts/analysis/domain-history-offline-readiness.mjs --check
node scripts/analysis/domain-history-offline-readiness.mjs --check --json
node scripts/analysis/domain-history-offline-readiness.mjs --check --inject-control-failure <control>
bash scripts/test.sh plugin/test/domain-history-offline-readiness.test.mjs
```

Exit codes: `0` every arm passed · `1` an arm failed (or an injected control did not redden its arm)
· `2` usage · `3` not-evaluated (an input this criterion needs is absent, e.g. the real task files).
