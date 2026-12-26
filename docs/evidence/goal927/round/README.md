# GOAL-927 — the declared acceptance ROUND (AC-1070's `--bind` carrier)

This directory is the carrier `node scripts/analysis/goal927-branch-model-acceptance.mjs --bind
--reports docs/evidence/goal927/round` reads. `--bind` judges the **set**; the five `--arm`
criteria judge each arm on its own.

```
docs/evidence/goal927/round/
  round.json        the DECLARED round window (required)
  invariant.json    one live report, written by  --arm invariant  --report <this dir>/invariant.json
  init.json                                        --arm init       --report …
  activation.json                                  --arm activation --report …
  admission.json                                   --arm admission  --report …
  shipped.json                                     --arm shipped    --report …
```

⛔ This directory currently holds **no arm reports and no `round.json`**, so `--bind` exits **3**
(not-evaluated): an empty round is not a passed round. Nothing here may be hand-written to make it
green — the reports are produced by running the meter's arms, and the round is declared by the
process that runs them.

## `round.json` — the declared window (never inferred)

```json
{
  "schema": "goal927-branch-model-round/v1",
  "roundId": "<stable id for this round>",
  "declaredAt": "<ISO-8601 timestamp>",
  "window": { "startedAt": "<ISO-8601>", "finishedAt": "<ISO-8601>" },
  "note": "<optional one line: what this round is>"
}
```

The window is **declared**, never derived from the reports it is supposed to bound: a window
computed from the five reports would make "all five in one round" true by construction. `schema`
must be exactly `goal927-branch-model-round/v1`, and `window.startedAt < window.finishedAt` must
both parse.

## What `--bind` requires for exit 0

1. **Exactly one** report per arm for `invariant`, `init`, `activation`, `admission`, `shipped`
   (`missing-arm:<id>`, `duplicate-arm:<id>`, `unknown-arm:<name>`).
2. Every report passes the **same per-report validator** `--check` uses, read live:
   `tamper-body`, `stale-producer`, `stale-fixtures`, `stale-source`, `missing-scene`,
   `missing-wall`, `matrix-mismatch`, `result-state-inconsistent` — each named, prefixed by arm.
3. The five reports agree on **one identity** — `matrixSha256`, `producer.scriptSha256`,
   `producer.fixturesSha256`, `source.identity.implementationModule`,
   `source.identity.implementationSha256`, `source.identity.implementationCommit` — and on the build
   marker (`source` for the four source arms, `prebuilt-in-tree` for `shipped`). A disagreement is
   `identity-mismatch:<field>` with **both** values printed.
4. **Ordering**: every arm's `run.startedAt..run.finishedAt` is strictly **later than the committer
   timestamp of the `implementationCommit` it names**, and that commit is an ancestor of `HEAD`
   (`ordering-violation:<arm>`; a commit this checkout does not have is `missing-git-object`).
5. Every arm's run window lies **inside** the declared round window (`round-mismatch:<arm>`). The
   printed round span tells a reader how long the round took.
6. **Anti-substitution**: a verdict must be backed by executed scenarios — every entry carries a
   code and a numeric `wallMs`, the entry count equals the frozen matrix for that arm,
   `run.scenarioCount` equals the entry count, and the report names no `substitutedFrom` carrier
   (`substituted:<arm>`). A task status, a gate event or a merged branch is never a substitute.
7. The bind itself writes nothing: `git for-each-ref` and `git --no-optional-locks status
   --porcelain` are read before and after; a changed byte is `write-detected`.

`--bind` **does not re-judge any arm's product verdict** — a red arm inside a correctly bound round
is reported as `verdict=fail` and the round can still bind (the arm's own criterion decides it).

## Exit vocabulary

The goal gate resolves only exit **3** as not-evaluated (`verdictFromAcceptance`; AC-1062). A
rejected requirement is any other non-zero.

| exit | state | meaning |
|---|---|---|
| 0 | pass | the five reports are one live, same-round, same-identity matrix whose runs postdate their implementation |
| 1 | red | a **decided** rejection: a missing/duplicate/unknown arm in a round that does hold reports, a report that fails per-report validation, a cross-arm identity disagreement, an out-of-order run, a substituted verdict, or a write |
| 3 | not-evaluated | an input could not be read at all: absent/unreadable reports directory, **no reports at all** (a round directory holding only this README), absent/unparseable round declaration, an unparseable report, a git object this checkout does not have |

`--bind` prints, per criterion, which arm's report is its evidence
(`AC-1052<-invariant`, `AC-1053<-init`, `AC-1054<-activation`, `AC-1055<-admission`,
`AC-1056<-shipped`) so a later reader never has to infer the correspondence.

## Producing a round (the honest way)

```sh
R=docs/evidence/goal927/round
for arm in invariant init activation admission shipped; do
  node scripts/analysis/goal927-branch-model-acceptance.mjs --arm "$arm" --report "$R/$arm.json"
done
# declare a window that CONTAINS those five runs (startedAt ≤ first run, finishedAt ≥ last run)
$EDITOR "$R/round.json"
node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports "$R"
```

⛔ Never run a build here and never inside a test or the automated suite: the `shipped` arm consumes
the prebuilt bundle that a separate, explicit build step produced. ⛔ Never edit a report to change a
verdict — `--bind` recomputes the body digest and the per-report validator names the tamper.

⛔ A report is evidence only when the implementation it names was committed **before** the run, and
the run belongs to this checkout's history. A frozen historical reading (like
`docs/evidence/goal927/acceptance-baseline.json` on the goal branch) is graded by `--check
--producer-head <sha>` against its own era; it is **not** a live round report.
