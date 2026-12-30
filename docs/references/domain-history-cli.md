# The public domain-history CLI: query, evidence and the frozen-input join

> Reference for `quay report query` / `quay report evidence` (GOAL-932 / AC-1107, task
> `gap-domain-history-public-query-evidence`).
> Contract: `packages/quay/src/semantic/domain-history/contract.ts`
> (`docs/references/domain-history-contract.md`).
> Implementation: `packages/quay/src/semantic/domain-history/query.ts`,
> `packages/quay/src/report/report-readings.ts#readBoundDomainReport`,
> `packages/quay/src/cli/report.ts`.

## 1. What the surface is

Two READ commands over ONE published domain report. Neither resolves a provider, reads the task
store, generates a report, or calls a model.

| Command | Answers |
|---|---|
| `report query --kind domain-history --query <kind>` | one page of a typed selection out of an immutable report |
| `report evidence --kind domain-history --evidence <id>` | the FROZEN raw bytes a citation names, re-hashed |

The report itself is produced by the existing run family (`report run --kind domain-history
--domain-handoff <file>`), published to `.quay/reports/runs/<runId>/analyzer-report.json` and pointed
at by the kind-isolated `.quay/reports/analyzers/domain-history/latest.json`. `query` and `evidence`
add a READER; they do not add a generator, an engine, an HTTP route or a session API.

## 2. `--kind` is checked first, and three refusals stay apart

| `--kind` | Outcome | Exit |
|---|---|---|
| omitted | `kind-required` (usage) | 2 |
| not an analysis kind | `unknown-kind` | 1 |
| a real kind with no domain collections (`report-claims`) | `query-unsupported-kind` | 1 |
| `domain-history` | proceeds | — |

All three are decided **before** the workspace root is resolved and before any artifact is read, so
a bad root can never turn "you asked for the wrong kind" into a different error.

The declaration a consumer can read is `report capabilities --surface [--json]` — derived from the
shipping analyzer registry and from `query.ts`'s own constants (`describeQuerySurface`), never from a
retyped table. A kind registered without the domain report schema is declared as having **no** query
surface, with the reason.

## 3. The eight query kinds

| `--query` | Selection | Accepted `--filter` keys |
|---|---|---|
| `task` | `taskSemantics` | `taskId`, `status`, `label`, `slot`, `shape` |
| `theme` | `themes` | `themeId`, `label`, `subjectId` |
| `member` | the `members` of every theme | `themeId`, `label`, `subjectId` |
| `relation` | `relations` | `relationId`, `kind`, `direction`, `fromId`, `toId` |
| `development` | `developments` | `developmentId`, `subjectId`, `field`, `change` |
| `open-item` | `openItems` | `openItemId`, `subjectId`, `kind`, `status`, `closed` |
| `fact` | the FROZEN fact bundle bound to the report | `factId`, `source`, `taskId` |
| `evidence` | every evidence ref the report carries, keyed by `evidenceId` | `evidenceId`, `source`, `ref`, `taskId` |

`--filter <key>=<value>` may be repeated (one value per key). An unknown key is `unknown-filter` —
an ignored typo would otherwise read exactly like "this report holds none".

`--order source|key` (default `source` = the report's own frozen order). `--page-size` is `1..200`
(default 25); `--all` walks every page and prints the whole selection.

## 4. A page is a reading, not a prefix

```json
{ "state": "evaluated", "evaluated": true, "total": 3, "returned": 1, "offset": 0,
  "totalBasis": "exact", "hasMore": true,
  "cursor": { "requested": null, "state": "absent", "next": "<cursor JSON>" },
  "coverage": { "state": "evaluated", "reason": null, "omitted": null, "readings": [ … ] },
  "items": [ { "key": "quay-001", "value": { … the report's own item … } } ] }
```

* `total` is the number of items the **selection** holds (filter applied), not the page size.
  `returned` and `offset` describe the page; `hasMore` is true exactly when another page exists,
  and `cursor.next` is issued only then.
* Items are the report's OWN objects: typed fields, original relation semantics and unknown states
  survive pagination untouched. A page-size-1 enumeration of every kind reconstructs the report's
  collections item-for-item (this is asserted in the test and in the criterion).

### Three states that never collapse

| The report's collection | Page |
|---|---|
| `evaluated-zero` | `state:"evaluated"`, `total:0`, exit **0** |
| `evaluated-nonzero` / `truncated` | `state:"evaluated"` (or `truncated` with `totalBasis:"lower-bound"`), exit **0** |
| `absent` / `unimported` / `supported`-less / `read-failed` / `rotation` | `state:"not-evaluated"`, `total:null`, exit **3** |

`total: null` is the point: a family nobody collected carries **no count**, so it can never be read
as "we counted zero". `coverage.readings[]` quotes the source's own state word beside the query's
three-valued state.

## 5. Cursors bind the report AND the query

Two checks, deliberately separate:

1. **identity** — `contract.ts#verifyCursor` / `verifyCursorQuery`, over the cursor's
   `workspaceScope`, `analysisId`, `reportHash` and `querySnapshot` (sha256 of the normalized
   query: kind + sorted filters + order + page size). Refusals: `cross-scope`,
   `foreign-analysis`, `foreign-report`, `foreign-query`, `malformed`.
2. **position** — this surface's own check: the cursor's anchor item must still resolve INSIDE the
   selection. If it does not, the answer is `position-drift`, never a silent restart at page 0 (a
   silent restart makes an incomplete enumeration indistinguishable from a complete one).

The cursor is a JSON object; pass it verbatim via `--cursor '<json>'`. A page's continuation is the
**key** of its last item, so an insertion or removal between pages can never shift the window
silently.

## 6. Evidence is FROZEN, or it is a named nonpass

`report evidence` resolves the run's manifest → its approved snapshot
(`.quay/reports/snapshots/domain/<snapshotId>.json`) and serves the bytes stored THERE.

**The join is by content address, not by trust** (`report-readings.ts#readBoundDomainReport`):

1. the manifest's `analyzer.frozenInput.inputHash` must equal the report's `identity.sourceHash`
   (otherwise: `report/run binding mismatch`);
2. the installed snapshot must **re-derive** that same address from its own rows
   (`buildDomainFrozenInput`), accepting either of the two derivations an adapter may have used
   (rows only, or rows + frozen fact families);
3. only then is a frozen source handed to the evidence reader.

⛔ The live tasks directory is never read. That is the whole contract: "the source has changed since"
is a **freshness** fact about the worktree, while the report's evidence is a fact about the frozen
input.

| Situation | Reading | Exit |
|---|---|---|
| every cited span re-hashes to `rawHash` (and `excerptHash`) | `state:"verified"` | 0 |
| nothing frozen is bound (no snapshot yet) | `not-evaluated`, `frozen-source-missing` | 3 |
| the snapshot was substituted / re-frozen from today's worktree | `refused`, `frozen-source-mismatch` | 1 |
| the snapshot file is unreadable/corrupt | `refused` (named) | 1 |
| the frozen bytes no longer hash to the cited span / the frozen row's own hash | `refused`, `corrupt-frozen-bytes` | 1 |
| span offsets outside the frozen subject | `refused`, `span-out-of-bounds` | 1 |
| locator is a path, URL, `..`, `~` or NUL | `refused`, `locator-refused` (checked BEFORE any lookup) | 1 |
| the id is not in this report, or two refs share it with different content | `refused`, `unknown-evidence` | 1 |

## 7. Exit codes (both commands)

| Exit | Meaning |
|---|---|
| 0 | an evaluated reading (a page whose selection was evaluated; a verified evidence read) |
| 1 | a named REFUSAL (bad cursor, unknown kind/filter, binding mismatch, corrupt or unsafe evidence, absent artifact) |
| 2 | usage (omitted `--kind`, malformed `--filter`, out-of-range `--page-size`) |
| 3 | NOT-EVALUATED (no run/artifact at all; a collection the report never collected) |

`3` is not a pass. **`0` on a `not-evaluated` page would be the `读不懂 ⇒ 合格` shape (硬规则 3b).**

## 8. Anti-rollback (what this surface must NOT have changed)

* the claims report still publishes `quay-report/v1` through the same run service, and `report show`
  /`latest`/`validate` without `--kind` still read it;
* the claims `.quay/reports/latest.json` is byte-identical across domain runs (kind isolation is
  structural: the kind is a directory segment of both the domain pointer and its shard cache);
* `quay lanes` still reports exactly five lanes plus `overflow` — its contract is a loop pulse, not a
  domain-theme view;
* no consumer/session route and no Atlas packing is introduced: the surface is two CLI commands.

## 9. Verification

* `bash scripts/test.sh plugin/test/domain-history-cli.test.mjs` — the witness (one service/eight
  verbs, enumeration equality, cursor refusals, frozen evidence, anti-rollback, the criterion).
* `node scripts/analysis/domain-history-query.mjs --check` — the criterion. It drives the REAL
  public CLI over an isolated configured workspace with recorded shard answers (zero model calls),
  compares the query/whole-report/evidence readings and the capability/help declarations, runs the
  forgery controls, and accepts `--inject-control-failure <arm>` to prove each control is
  load-bearing (`cursor-scope`, `evidence-substitution`, `antirollback`, `no-implementation`).
  Exit 0 = every arm passed; 1 = an arm failed; 3 = not evaluated.
