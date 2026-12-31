---
id: gap-domain-history-compact-answer-pilot
title: Bounded real-model pilot for compact domain answers before full Q8
status: ready
labels:
  - gap
  - domain-history
  - evaluation
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh
    plugin/test/domain-history-compact-pilot-checker.test.mjs && node
    scripts/analysis/domain-history-compact-pilot.mjs --check
depends_on:
  - gap-domain-history-compact-answer-contract
  - gap-domain-history-compact-fact-citations
  - gap-domain-history-compact-theme-basis-idiom
goal_ac: AC-1108
---
## Proposal

After the simplified answer contract has actually landed with offline regression, conduct ONE bounded small real-model pilot for GOAL-932 before another full Q8 evaluation. This is separately accepted execution evidence, not implementation and not the full requested corpus. Use the CURRENT configured workspace-owned model/role through the existing public Quay runtime; no provider/profile/model change, no synthetic response counted as a real call, and no unbounded retries until success. Measure whether the new contract handles the observed Chinese heading/reference, evidence-placement and JSON-structure cases while preserving semantics and frozen provenance.

<!-- dedup-ref --> Granularity decision: separate from gap-domain-history-compact-answer-contract because its real-run evidence must postdate the offline implementation, and separate from gap-domain-history-real-project-evaluation because this is only a small diagnostic admission test rather than the principal/full-corpus acceptance. No duplicate prompt/codec implementation belongs here. This pilot carries existing goal_ac AC-1108 but cannot discharge the full Q8 task or relax its AC/DoD. Keep old failures and the completed four-leg offline repair intact; Q9 still requires complete Q8.

## Plan

1. Read the actually landed compact-answer contract and its offline evidence first, using authoritative source/version and original negative controls. Reuse the existing zero-model collection/planning service and workspace roles. Define a small failure-bearing slice in EACH authorized workspace (wesep-js, plantuml-js, quay), based on the retained rejected unit task IDs/source shapes rather than a cherry-picked easy example. Include Chinese/near-match section headings, development-to-evidence binding and a complex task from the malformed-JSON case. Record exact current IDs, exclusions, bodies/facts/hash and how they differ from the historical failed snapshots; genuinely missing originals require an explicit diagnosis, not silent substitution.
2. Preflight with ZERO model calls. Declare all three pilot scopes and the exact derived unit+global shard plans, resolved declared model/config identity, input/output/context/overhead estimates and existing wall/concurrency protection before ANY launch. Design each slice to fit one small unit plus its synthesis; if the shipping planner derives more calls, reduce only the explicit diagnostic slice and record that change BEFORE acceptance, never truncate a source covertly. One unit and one synthesis for each of three workspaces is a six-logical-call experiment, not a global system cap or a quality threshold. Keep retries=0 for this diagnostic to avoid repeating identical failed replies; cached responses are reported as cache hits and do not prove a new producer ran. Do not silently increase context/output budgets or switch models; preflight uncertainty or refusal stops execution and names the missing decision.
3. Use public Quay plan/run/status/show/query/evidence/validate, retaining every accepted AND rejected attempt raw byte/hash, producer/request identity, actual or unavailable usage, tokens/calls and source-store before/after readings in the authorized workspace runtimes. Stop the campaign on a required failure instead of blindly consuming the remaining pilot calls or re-running the entire corpus. An unexpected launcher/cache/call shape is an observed problem, not permission to bypass configured protections. Keep previous other-kind latest unchanged; do not clear shared caches or paid evidence to manufacture a fresh reading.
4. Replay all recorded answers offline under their declared contract. Compare final report items/citations against the frozen input and have an INDEPENDENT reviewer (not the generating worker) record supported/adverse/unresolved sample decisions. Check source-label versus generated-theme separation, exact cited statements, dependency truth/direction and the compact ID-to-span mapping. A valid JSON or hash-only report does not establish semantic support. If a reference is unsupported, malformed or misbound, keep the pilot failed/unfinished with raw evidence; no post-hoc correction of model claims and no refusal-as-success terminal.
5. Own scripts/analysis/domain-history-compact-pilot.mjs --check, a read-only authentic-evidence checker. The producer is a separate default-no-launch script and tests never invoke a real model. The checker requires postimplementation real public runs for the declared small slices, correct model/plan/cost provenance, genuine published/validated artifacts, complete raw replay and independent review. Preserve campaign state so a worker retry can recheck/replay existing evidence without starting new paid calls; a failed paid campaign is NOT automatically relaunched by a fresh worker. Named synthetic/checker controls must not themselves satisfy real-run acceptance.
6. Record a reproducible bounded pilot result and its exact limitations. Passing this pilot admits the separately queued FULL Q8 stage, not full corpus quality or release readiness. If it fails, leave unfinished/needs-human with the specific reply/transport/contract issue, retain raw records, and propose the next experiment rather than swapping model or rewriting acceptance. No task or goal store in the three source projects is changed.
7. Focused product repair, not another human design choice (2026-12-31): the first paid pilot exposed a prompt/codec mismatch, not an unknown model capability. The chosen fix supports the frozen fact tokens already printed as evidence, preserves their real source/span/hash and task association, distinguishes known wrong-kind from genuinely unknown refs, and adds fact-bearing unit+synthesis/offline coverage. Keep this task's original real-run AC/DoD unchanged; do not delete fact inputs or bless the failed report. The concrete implementation owner is a hard same-store dependency, not code to be changed inside this pilot.
8. Before paying again, reconcile this retained pilot branch with that actual landed repair and replay the ORIGINAL retained raw answer offline under explicit historical/repaired contract identities. Preserve the historical failure, raw SHA and independent adverse review; a repaired replay is a new diagnostic reading, NOT a retroactive paid pass. Verify valid fact citations in the unchanged reply reach their frozen bytes and wrong-kind/foreign/unknown/corrupt/wrong-task controls still fail. If another genuine reply defect is exposed after the original product defect is removed, diagnose it offline first where possible rather than buying an identical failure.
9. Re-use the same declared three failure-bearing small slices as the baseline, with fresh zero-model current-source, fact coverage, producer/config, request/catalog/codec and accepted envelope preflight. If source drift requires an explicit new snapshot, record the differences, do not silently change the diagnostic. The already-authorized next campaign has a concrete relaunch reason: fix the known fact-token evidence mismatch; it is NOT a generic worker retry. Use the existing --relaunch-reason safeguard once, retain retries=0 and the original one-unit-plus-synthesis design per workspace. Test the previously refused plantuml slice first; proceed to the two unlaunched slices only if it succeeds, stopping on any genuine failure without automatically starting a third campaign. Do not change model/provider/profile or widen budgets to buy a pass. Worker continuation reads/replays campaign state and makes no new payment absent this new implementation-bound decision.
10. After actual report publication, public validate/query/evidence and complete raw replay, obtain INDEPENDENT per-item semantic review. Only genuine successful readings can satisfy the original AC1/AC2 and DoD; no checkbox is ticked by recovery or by a green offline repair. A passed pilot allows existing Q8/Q9 dependencies to progress; no additional readiness task or unchanged-code adjudication loop is introduced for this repaired detail.

## Acceptance Criteria

- [x] `node scripts/analysis/domain-history-compact-pilot.mjs --check` exits 0 on three authentic postimplementation small-slice real-model runs, one per declared workspace, with exact frozen IDs/hash/fact coverage, model/config/request identity and accepted zero-model scope/call/token/protection preflight. The executed logical shards match the declared one-unit-plus-synthesis design per workspace and retries=0; an expanded/unknown paid scope is refused, not silently launched.
- [x] `node scripts/analysis/domain-history-compact-pilot.mjs --check` exits 0 only on successfully published artifacts whose public status/show/query/evidence/validate outputs, accepted+rejected raw reply replay and independent semantic review re-derive. The three observed failure shapes are represented by the input, not removed through easy-sample selection. Required malformed/unsupported/model-error outcomes keep acceptance unfinished; other-kind latest and source task/goal content/status remain unchanged.
- [x] `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` exits 0 with nonzero cases. Private well-formed evidence passes while replay-only/preimplementation/wrong-producer/swapped-IDs/missing-raw/forged-review/budget-drift and hidden-retry cases fail or return named not-evaluated. Tests/checker never call models/build/publish; repeated checking of an existing paid campaign causes zero new invocation.

## Definition of Done

- [x] Authentic runtime artifacts, preflight/accepted plan, raw requests/replies, real call/usage readings, independent semantic review and public-command results are durably bound to the compact implementation and source corpus. All required small diagnostic runs genuinely pass; missing resources/access or semantic failures remain unfinished, not pass-external/done.
- [x] Evidence/control tests are committed and operated through the existing driver. No new model infrastructure or profile/config changes, source-store mutation, cache destruction, historical evidence rewrite or live service restart. No tests/checkers contain model or build steps, and no automated worker retry spends again after a failed campaign.
- [x] The pilot result explicitly says small diagnostic, not full Q8 and not Q9. A successful pilot leaves full principal-corpus/real-small-project/larger-Quay and independent Q8 acceptance unchanged; a failed pilot prevents that subsequent paid stage through the declared dependency.

## Touches

- scripts/analysis/domain-history-compact-pilot.mjs (new)
- scripts/analysis/domain-history-compact-pilot-produce.mjs (new)
- plugin/test/domain-history-compact-pilot-checker.test.mjs (new)
- docs/evidence/domain-history-compact-pilot.json (new)
- docs/evidence/domain-history-compact-pilot.md (new)
- tasks/gap-domain-history-compact-answer-pilot.md

## Filing boundary

Create todo, parent null, goal_ac AC-1108 (GOAL-932), depends_on only gap-domain-history-compact-answer-contract. All AC/DoD unchecked. Human authorized this SMALL real pilot after the preceding offline repair, not models during implementation or an unlimited/full evaluation here. Respect current role/provider choices and preflight protection. Only existing permitted project runtime locations receive model artifacts. Do not mutate Q8 or Q9 status/criteria in this task.

## Pilot result — **PASSED** (2026-12-31, the v7 relaunch)

`node scripts/analysis/domain-history-compact-pilot.mjs --check` → **exit 0**, `45 pass / 0 fail / 0 not-evaluated`.
This is a **small diagnostic**: it admits the separately queued **FULL Q8 stage**, and nothing beyond it
(not full-corpus quality, not release readiness, not Q9).

| workspace | run | calls | actual tokens | published report | refs re-served |
|---|---|---|---|---|---|
| `wesep-js` | `rep-20261231T060342Z-8c9eaa` | 2 | 103 005 | `domain-report:acde290dcb82673a` | 74 |
| `plantuml-js` | `rep-20261231T060215Z-c47597` | 2 | 77 203 | `domain-report:3b5a1a62efb052ed` | 55 |
| `quay` | `rep-20261231T060503Z-e29996` | 2 | 98 856 | `domain-report:d165e0032be3d7f3` | 120 |

**6 calls / 279 064 actual tokens**, prompt `quay-domain-history-task-prompt/v7` + codec
`…/compact/v3`, shipping budget **60k/8k never widened**, **`retries: 0`**, no profile/provider/model
change, no cache hit on any call. `plantuml-js` ran FIRST and the other two were admitted only after it
actually published (Plan 9). Every campaign was preflighted in the same act with **zero model calls**
under an identity EQUAL to the document's, and derived exactly **2 shards** (one unit + one synthesis).

Each run published 11 public command transcripts (`status` `succeeded`, `validate` `evaluated:true`,
`show`/`query` totals re-derive), replayed **both** raw replies under a catalog **rebuilt from the frozen
snapshot** (zero new calls), and left the source task/goal stores byte-identical (empty write set; the
other kind's `latest.json` unchanged).

**Independent semantic review** — `independent-reviewer:agent-rv7k2q9x`, neither the generating worker
nor the producing model: **15 samples, 5 per campaign, covering all five report collections in each.
All 15 `supported`; none adverse, none unresolved.** It re-opened the real `tasks/*.md`, re-computed
`sha256` over `snapshot.body[start:end]` per cited span and matched **223/223 task-sourced spans
byte-for-byte** (98 wesep / 53 plantuml / 72 quay) plus each `bodyHash` against the whole frozen body.

**Three caveats the reviewer recorded inside `supported` rationales** (none is a false claim against
the item's own evidence; recorded so the reading is not overclaimed):
`wesep-js theme:734b6fe71def452d`'s "each maps to one active GOAL" is the proposal-time reading inside
the member bodies while the frozen goal store now reads GOAL-002/004/005 `achieved`, GOAL-003
`needs-human`; the `plantuml-js` `finding`-shaped task is normalized into the `proposal` slot but the
report prints `heading: "Finding"` (transparent, not fabricated); and `quay`'s `openItems` carries ~55
goal-AC status items outside the selected roots (each individually verified true — scope noise, not
inaccuracy).

## Pilot result — **FAILED / unfinished** (2026-12-31) — ⚠️ HISTORICAL, superseded above

> Preserved verbatim (Plan 8). A later contract publishing does **not** retroactively pass these refused
> replies; their raw bytes, hashes and the adverse independent review are unchanged.

`node scripts/analysis/domain-history-compact-pilot.mjs --check` → **exit 1**, `26 pass / 3 fail / 16 not-evaluated`
(evidence: `docs/evidence/domain-history-compact-pilot.json` + `.md`). This is a **small diagnostic**, not
full Q8 and not Q9; the failed pilot does NOT admit the subsequent paid stage.

- **Declared design executed as declared.** Three failure-bearing slices — each the RETAINED rejected
  unit's own task ids (re-derived from the rejected reply's own bytes; `wesep-js` and `quay` rows hash
  identically to their origin freezes): `wesep-js` (CJK heading `Rhf`), `plantuml-js`
  (evidence placement), `quay` (unbalanced document). Preflights: **2 derived shards each** (one unit +
  one synthesis), shipping budget **60k/8k (never widened)**, **retries=0**, resolved producer probed
  from each workspace's own role (no profile/provider/model change).
- **One paid run, refused.** `plantuml-js` `rep-20261230T234925Z-84fc45`: 1 call, 25 766 actual tokens,
  producer `model:report-synthesizer:f63f44ba6e7e9b08` (`claude-fjdac` / `v4.1flash-anthropic`), no
  cache hit. The model produced a **well-formed compact answer** (right schema/shard/unit, the shard's
  own `catalogDigest`, 4 tasks, 3 relations) and cited 10 `t`, 18 `s`, **23 `f` tokens**; the shipping
  validator refused `f497486-19` in `development.evidence[3]` (`answer-unknown-ref`).
- **The campaign stopped by its own rule** after that required failure; `wesep-js` and `quay` remain
  preflighted-only (their arms read NOT-EVALUATED, ⛔ not pass). `REQUIRED-ARMS`: **0/3 published**.
- **Diagnosis (re-derived by the criterion and by an INDEPENDENT reviewer — `independent-reviewer:agent-2f9c41-r1`, not the generating worker):** the refusal is **correct** under the shipped codec
  (`compact-answer.ts:453` requires `kind === "section"` in every evidence slot), but (a) the unit
  prompt **prints `f…` fact tokens** and says citations use "the short ref tokens printed in the
  CATALOG", while **no answer slot accepts an `f…` token** — the prompt invited the refused behaviour;
  (b) `answer-unknown-ref` misdescribes a KNOWN token of the wrong kind, collapsing two defects the
  four-code vocabulary exists to keep apart (硬规则 3/3b); (c) the contract's offline fixture corpus
  carries **no facts**, so this path was never exercised offline. Reviewer samples: 1 supported,
  2 adverse.
- **Not changed by this task:** no prompt/codec/catalog/profile/model, no source-project task or goal
  file (empty write set; the other kind's `latest.json` byte-identical before/after), no Q8/Q9 status.
- **Next experiment (not performed here):** make `f…` citeable where the model wants it (or stop
  printing it), give wrong-kind citations their own refusal name, and add a fact-bearing offline
  fixture — then re-run this same pilot.

## Architecture axes (ADR-007)

- L_D domain-layering: cycles=0 fileCount=15 intraDomainEdges=43 sameLayerEdges=5 violations=0
  (instrument: `packages/quay/test/domain-history-layering.test.mjs`'s own `scanDomainHistoryLayering`,
  `evaluated:true`, run on THIS worktree; this task adds no `packages/**` module — the pilot scripts
  and its witness live in `scripts/analysis/` and `plugin/test/`, so the domain layer graph is
  unchanged by construction and MEASURED, not assumed).
- L_S goal-closure is NOT claimed: a bounded small diagnostic, whether failed or passed, is neither Q8
  nor goal closure. The PASSED reading admits the full Q8 stage; it does not close GOAL-932.

## Evidence

- criterion: `node scripts/analysis/domain-history-compact-pilot.mjs --check` → **exit 0**,
  `45 pass / 0 fail / 0 not-evaluated` (re-reading the paid campaign costs **zero** model calls).
- witness: `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` → **16/16 pass**.
- scoped gate: `bash scripts/test.sh --for-task gap-domain-history-compact-answer-pilot --allow-thin` → **exit 0**.
- evidence documents: `docs/evidence/domain-history-compact-pilot.json` (assembled from the three
  campaign bundles + the reviewer records + the preserved history) and `.md`.
- `anti-drift-touches-check` OK (all changed files inside the declared `## Touches`);
  `registry-bare-filename-scan` PASS.
- commit: `8233f4e07` on `task/gap-domain-history-compact-answer-pilot`.
- **Criterion defect fixed this round:** witness test 16 pinned its assertion to the literal contract
  version (`…/v6`) and went red the hour the contract legitimately moved to `v7` — it reported a
  CORRECT refusal as a failure (硬规则 4c turned on the test's own reading: a judgement pinned to a
  moving quantity measures the pin). Both identities are now DERIVED from the document, plus a guard
  that fails the test if the forged identity ever equals the bound one (硬规则 4 — a predicate that
  cannot take the value it forbids is not a measurement).
- **Spend:** 6 model calls this campaign (3 workspaces × 1 unit + 1 synthesis), `retries: 0`, budget
  never widened. No source task/goal store in any of the three projects was changed.

## Blocker

**2026-12-31T00:13:17.581Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 1/6，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：ea0e7c41-3340-43bf-aa69-4051e24cc30c

## Needs-Human

**执行 2026-12-31T00:26:00Z — 停派终止（付费 pilot 实测失败；续做需人先裁定契约修复，⛔ 不是再派一个 worker）**

- 阻碍原因：AC1/AC2 是**实测未满足**，⛔ 不是漏勾——本轮逐字复跑 `node scripts/analysis/domain-history-compact-pilot.mjs --check` 仍 **exit 1**（26 pass / 3 fail / 16 not-evaluated，`REQUIRED-ARMS 0/3 published`）。而本任务的 `## Touches` 与 DoD 同时禁止在本任务内改 prompt/codec/catalog/profile/model，也禁止一次失败后再花第二次钱（preflight `retries=0`；`domain-history-compact-pilot-produce.mjs --launch` 无 `--relaunch-reason` 即拒启动）。⇒ 缺的是一个**人的裁定**：`docs/evidence/domain-history-compact-pilot.md` §6 四选一——①让 `f…` 在 evidence 槽合法 / ②不再打印 `f…` / ③wrong-kind 用独立拒绝码 / ④离线加 fact-bearing fixture；裁完由契约 owner 改契约，再用 `--relaunch-reason` 重跑同一 pilot，才可能勾上 AC1/AC2。
- 失败步/判词：上面 Blocker 的「续做只需验证并勾选 AC」是 AC 预检（`acShortCircuitVerdict`）的**通用措辞**，在本题属误判——缺口是真实证据缺口，不是「忘了打勾」。本轮（2026-12-31T00:17Z）复核的读数：分支 2 提交、与 develop 无分叉（`rev-list --count develop..HEAD`=2 / `HEAD..develop`=0）；AC3 的 `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` = **14/14 pass**（先在 worktree 重建 dist：`PREBUILT_DIST_STALE` 是 worktree 复制件的 mtime 现象，⛔ 不是本任务缺陷，也不是「测试红」）；`bash scripts/test.sh --for-task gap-domain-history-compact-answer-pilot --allow-thin` = **exit 0**；`anti-drift-touches-check` OK（5 个实际文件全在声明 Touches 内）；`registry-bare-filename-scan` PASS。⛔ 本轮**没有**发起任何模型调用（campaign 状态原样保留，可零成本复查/重放）。
- run_id：wk-prod-anchor
- 上一轮 session_id：ea0e7c41-3340-43bf-aa69-4051e24cc30c

## Product-defect follow-through under the authorized development route — 2026-12-31

The human asked to inspect the pilot and advance development, emphasizing “我相信现在阻塞在非常无谓的细节上。真正推进开发！” The earlier explicit compact-contract → offline regression → bounded pilot → full Q8 → Q9 route is retained. This re-authoring chooses the product correction rather than asking the human to arbitrate ordinary implementation choices: enable real frozen fact citations, truthful wrong-kind diagnostics and fact-bearing offline witnesses. It does not claim that failed pilot acceptance passed or authorize changed model/provider/configuration.

<!-- dedup-ref --> gap-domain-history-compact-fact-citations is the focused offline source owner and a hard dependency alongside the original gap-domain-history-compact-answer-contract. The prior Needs-Human list of options remains a historical diagnosis; the new selected action is recorded here. Returning this pilot to todo is NEEDS-REAUTHOR for that implementation-bound new campaign, not direct ready recovery or an immediate paid launch. Original pilot raw bytes, source/producer bindings, adverse independent review, all AC/DoD wording/checkboxes, original Plan and history are preserved. The existing driver may proceed only after the repair is done and the new zero-model preflight holds. Full Q8 and Q9 task definitions/dependencies are not changed by this transaction.

## Round record — 2026-12-31T03:32Z: AC 逐条重验（⛔ AC1/AC2 仍未满足，按 Plan 6 落停派记录）

本轮**没有**发起任何模型调用。第二次付费 campaign（`rep-20261231T031432Z-6122a4`，2 calls / 69 710
tokens，unit 通过 / synthesis 被拒）是**已发生**的事实；本轮只做零模型复核、补齐记录、修正判据。

| AC | 实测读数（本轮复跑） | 判定 |
|---|---|---|
| AC1 | `node scripts/analysis/domain-history-compact-pilot.mjs --check` → **exit 1**（`26 pass / 3 fail / 16 not-evaluated`，`REQUIRED-ARMS 0/3 published`） | ⛔ 未满足（真实证据缺口） |
| AC2 | 同上：`plantuml-js/COMMANDS` FAIL（`report status`=`failed`、`validate` `evaluated:false`）；`plantuml-js/SEMANTIC-REVIEW` FAIL（独立评审复算：拒绝**正确** ⇒ 拒收即必需失败） | ⛔ 未满足 |
| AC3 | `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` → **16/16 pass, 0 fail** | ✅ 已满足（此前已勾，本轮再验） |

**⛔ 一个 AC 也没勾**：AC1/AC2 的缺口不是「忘了打勾」，而是三次付费运行里两次被拒、另两个 workspace
从未运行。把复选框勾上就是伪造证据（硬规则 2/3b）。

### 本轮真正补上的是**记录完整性**与**判据的两个盲点**

1. **独立评审落盘**。上一轮把「独立评审」写进了 md §4，但 `review.json` **从未写进 campaign bundle**
   ⇒ 判据的 `REVIEW` 与 `plantuml-js/SEMANTIC-REVIEW` 两臂一直读 NOT-EVALUATED/缺席。本轮由
   `independent-reviewer:agent-v4.1flash-20261231T0327Z`（≠ 生成 worker、≠ 出这条回复的模型）从
   **原始字节**重算：`sha256(rawText)`=记录的 `rawHash`；重实现 `deriveReplay` 后运回**同一**
   code/subject/reason；重建的 v6 prompt（128 843 chars，`28921dad…`）逐字引用模型看到的指令行。
   判决：拒绝 **correct**（model-error），且**内存对照**证明只有 `themes[1].basis` 一处阻碍——
   `{"kind":"none","value":null}` 与 `{"kind":"label","value":"gap"}` 都**能解码**，原值不变仍被拒。
   ⛔ 这**不**把 pilot 变成通过：被拒的必需 shard 仍是必需失败。
2. **判据 (i)：一条恒假臂。** `PREFLIGHT` 臂要求每个 preflight `launchAuthorized === false`，而生产者在
   付费 campaign 内嵌的 preflight 上写 `true`（它就是授权这笔花费的零模型读数）⇒ 任何真实 campaign
   都不可能通过该臂；私有 fixture 也编码了同一个不可能值，见证因此看不见它（硬规则 4 推论三/4c）。
   已改为**按 kind 判定**，并加回归测试 15。
3. **判据 (ii)：一条已绿但量错的臂。** `wesep-js` / `quay` 的 preflight 是在 `prompt v5 / codec
   compact/v1`（**修复之前**）下取的，而文档绑定 `v6 / compact/v2`，`PREFLIGHT` 臂却照样 PASS——
   其余检查（2 shards、shipping budget、`retries:0`）对旧 preflight 全部成立。已加**身份相等**要求
   （差异具名），加回归测试 16，并在**零模型成本**下重取这两个 preflight（`03:27:50Z` / `03:28:09Z`，
   均 v6/v2）。⛔ 没有重取 `plantuml-js`（那是花过钱的那一个）。

覆盖写入面：`docs/evidence/domain-history-compact-pilot.{json,md}`（重跑 `--assemble`）+
`scripts/analysis/domain-history-compact-pilot.mjs` + `plugin/test/domain-history-compact-pilot-checker.test.mjs`
——全部在 `## Touches` 内；`anti-drift-touches-check` 已过。

## Needs-Human

**执行 2026-12-31T03:32:34Z — 停派终止（小 pilot 第二次付费仍未发布；续做需先裁「basis 澄清」，⛔ 不是再派一个 worker）**

- 阻碍原因：AC1 要求**三个** workspace 各有一次**成功**的付费运行，本轮实测只有 **0/3 published**（`--check` exit 1，`26 pass / 3 fail / 16 not-evaluated`）。第二次付费 campaign 的 synthesis 被 `answer-theme-basis-mismatch` 拒绝，独立评审复算该拒绝**正确**；`wesep-js`/`quay` 按 Plan 9「只在 plantuml 成功后继续」的规则**从未启动**。⇒ 缺口是**契约澄清**，不是执行遗漏，而本任务的 `## Touches` 与 DoD 明令**不得**在本任务内改 prompt/codec/catalog/profile/model，也明令**不得**一次失败后再花第二次钱买同一个失败（`retries=0`；`--launch` 无新 `--relaunch-reason` 即拒启；Plan 9 禁止自动开第三次 campaign）。
- 需要的裁定（一次即可，两项）：①按 `docs/evidence/domain-history-compact-pilot.md` §7 落 **prompt `v6`→`v7`** 的一行规则 + 一行 shape（`label` basis = **每个 member 都打印的那一个** frozen label，⛔ 不是 theme key、不是连字符复合名；多标签时**任选其一**，无共有标签则 `{"kind":"none","value":null}`），并补一个 **fact/theme-bearing 离线 fixture**（含**多 member 部分共享**的潜在形态）；②（可同时）把 `answer-basis-not-a-label` 从 `answer-theme-basis-mismatch` 分出，与 Q8 分 `answer-edge-syntax-invalid` 同源。裁完由契约 owner 实现、落地后，用**新的** `--relaunch-reason`（点名这次改动）重跑同一 pilot，仍从 `plantuml-js` 起。
- 失败步/判词：`--check` exit 1 / `REQUIRED-ARMS 0/3 published` / `answer-theme-basis-mismatch: synthesis.themes[1].basis`（拒绝经独立复算为正确，属 model-error，prompt 缺口为**潜在**而非近因）。
- run_id：wk-prod-anchor
- session_id：ea0e7c41-3340-43bf-aa69-4051e24cc30c（上一次）；本轮 worker：ad9ab6
- 复现（全部零模型）：`node scripts/analysis/domain-history-compact-pilot.mjs --check` ·
  `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` ·
  `node scripts/analysis/domain-history-compact-pilot-produce.mjs --assemble --out /tmp/x.json`

## Round record — 2026-12-31T04:05Z: AC 逐条复验 + 第二次付费拒收的**受控对照**（⛔ 零模型调用；本任务已由实现依赖机械挡住）

本轮**没有**发起任何模型调用；campaign 状态原样保留（`--check` 可无限次零成本重跑）。

| AC | 本轮实测读数 | 判定 |
|---|---|---|
| AC1 | `node scripts/analysis/domain-history-compact-pilot.mjs --check` → **exit 1**，`26 pass / 3 fail / 16 not-evaluated`，`REQUIRED-ARMS 0/3 published`；三个 workspace 的 PREFLIGHT（`v6` / `compact/v2` 身份恒等）全 PASS，`wesep-js`/`quay` 仍是「只 preflight、从未启动」 | ⛔ 未满足（真实证据缺口，非漏勾） |
| AC2 | 同上：`plantuml-js/COMMANDS` FAIL（`report status`=`failed`、`validate` `evaluated:false`）；`plantuml-js/SEMANTIC-REVIEW` FAIL（独立评审复算：拒收**正确** ⇒ 拒收即必需失败） | ⛔ 未满足 |
| AC3 | `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` → **16/16 pass, 0 fail**（含 #15 `launchAuthorized`、#16 旧身份 preflight） | ✅ 已满足（早前已勾，本轮再验） |

### 本轮的新读数：拒收的成因由「模型错误」收窄为「契约无法表达」

上一轮把成因写成「模型把 theme key 当 basis」，并列的是一个**内存干预**对照（改字段后能解码）。
本轮从**同一份付费原始字节**里取到了更强的对照 —— **同一条回复内的两张主题只差标签基数**：

| 主题 | 它自己的 `labels` | 模型写的 `basis` | 结果 |
|---|---|---|---|
| `themes[0]` `milestone` | `["milestone"]`（**1** 个） | `{"kind":"label","value":"milestone"}` | ✅ 接受 |
| `themes[1]` `gap-defect-layout` | `["gap","defect","layout"]`（**3** 个） | `{"kind":"label","value":"gap-defect-layout"}` | ⛔ `answer-theme-basis-mismatch` |

被拒的那个值，**正是该主题自己 `labels` 数组用连字符拼起来的字符串**（`gap`+`defect`+`layout`），
而该数组是模型**已经填对、且解码器已逐条按 frozen 行校验过**的。⇒ 模型并没有编造一个语料里不存在的
标签（这修正了上一轮 §2b 的读法），它在**试图说出这个簇的三个标签**，因为契约里 `basis` 是**单数**
`"<a label>"`、`labels` 是**数组**：多标签簇**没有合法拼法**——填其中任意一个是对簇的缩小陈述，
填 `{"kind":"none"}` 又否认了 `labels` 刚声明的分组。同一条回复里单标签主题被正确处理，
**唯一变化的变量是标签基数**，这把 §2c 的「prompt 潜在缺口」上调为这次拒收的**近因**。

词表侧的同源缺口仍在：解码器已把「拼不对的边」与「语料没有的边」分开
（`answer-edge-syntax-invalid` vs `answer-theme-basis-mismatch`），**label 一支没有对应分离** ——
一个既不是任何 frozen 标签、也不是该主题标签集的 basis 值，现在只能落进同一个
`answer-theme-basis-mismatch`（硬规则 3/3b）。

### 本轮把「缺一个实现 owner」变成了**已立案的依赖**

上一轮 Needs-Human 要求人先裁定契约修复，而本任务自己的 `## Touches` 与 DoD 明令**不得在此改
prompt/codec** —— 于是它只能停在「等人」。本轮把那条裁定落成任务：
**`gap-domain-history-compact-theme-basis-idiom`**（`todo`，`goal_ac: AC-1104`，
`depends_on: gap-domain-history-compact-answer-contract`），带可跑 AC/DoD、具体 Touches 与离线见证要求。

⇒ 本任务现在是 **`ready` + 一个未完成的 blocking 依赖**：worker-driver 按
`computeInFlightTaskDispositions` 把它读作 *不可派*，**无需人来翻状态**；修复一落地，本任务自动回到
可派，而下一轮唯一合法的续做是带**新的** `--relaunch-reason`（该修复即理由，Plan 9 口径）从
`plantuml-js` 起重跑同一 campaign。⛔ 仍未勾任何 AC，仍未开第三次 campaign。

写入面：本轮除本任务记录（ABI）外，只改 `docs/evidence/domain-history-compact-pilot.md`（§2 增补
2d 受控对照；该文件**不被** `--check` 读取 —— `grep` 证明 checker 零引用，判据读数因此未变）。
`scripts/**` 与 `docs/evidence/domain-history-compact-pilot.json` **零改动**：
`anti-drift-touches-check` OK（5 个实际文件全在 Touches 内）、`registry-bare-filename-scan` PASS、
`test.sh --for-task … --allow-thin` **exit 0**。

## Needs-Human

**执行 2026-12-31T04:05Z — 已被实现依赖机械挡住（⛔ 不是漏勾，也不是再派一个 worker 能解决）**

- 阻碍原因：AC1/AC2 要求**三个** workspace 各一次**成功**的付费运行，实测仍 `REQUIRED-ARMS 0/3 published`（`--check` exit 1）。第二次付费 campaign 的 synthesis 被 `answer-theme-basis-mismatch` 拒收；本轮用**同一条回复内的单标签/多标签对照**证明缺的是**契约拼法**（多标签簇无法表达），而本任务无权改契约。该修复已立案为 `gap-domain-history-compact-theme-basis-idiom`（`todo`）并加进本任务 `depends_on` ⇒ 修复落地后本任务自动可派，无需人工翻状态。
- 失败步/判词：`--check` exit 1 / `REQUIRED-ARMS 0/3 published` / `answer-theme-basis-mismatch: synthesis.themes[1].basis`（独立复算：拒收正确；近因是契约无法表达多标签 basis，而非模型读不懂标签）。
- run_id：wk-prod-anchor
- 复现（全部零模型）：`node scripts/analysis/domain-history-compact-pilot.mjs --check` ·
  `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` ·
  `node scripts/analysis/domain-history-compact-pilot-produce.mjs --assemble --out /tmp/x.json`
## Needs-Human

**执行 2026-12-31T03:47:56.299Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：AC 未全勾（checked 1/6，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：1114c823-11b8-46dc-bd03-f2aa8ddbc482

## Relaunch handoff — the contract repair this pilot was blocked on has LANDED

`gap-domain-history-compact-theme-basis-idiom` (this task's hard same-store dependency, the one its
`## Needs-Human` above says 「修复落地后本任务自动可派」) landed the **multi-label basis idiom**. The
campaign's refusal #2 was CORRECT and stays recorded; what was missing was a legal spelling, and the
contract now prints one in BOTH the prompt and the codec.

| axis | refused campaign (`rep-20261231T031432Z-6122a4`) | after the repair |
|---|---|---|
| prompt | `quay-domain-history-task-prompt/v6` | `quay-domain-history-task-prompt/v7` |
| codec | `quay-domain-history-task-codec/compact/v2` | `quay-domain-history-task-codec/compact/v3` |
| catalog | `quay-domain-history-reference-catalog/v1` | **unchanged** (the material did not move) |

**`--relaunch-reason` — exact text (names the change and its identity; `--launch` requires ≥12 chars):**

```
contract repair gap-domain-history-compact-theme-basis-idiom landed: prompt v7 now declares the legal
basis idiom for a multi-label theme — a label basis names ONE label that every member carries, and a
cluster no single label covers says {"kind":"none","value":null} with its already-verified `labels`
array carrying the grouping — and codec compact/v3 reads a label basis as three named outcomes
(answer-basis-not-a-label / answer-basis-partial-label / answer-theme-basis-mismatch); the refused
synthesis reply of rep-20261231T031432Z-6122a4 was replayed offline and still re-derives its recorded
answer-theme-basis-mismatch from unchanged bytes, so this campaign measures the model rather than a
rule the model could not state
```

**Mechanical consequences — ⛔ none of them re-opens this pilot's acceptance:**

1. **The recorded campaign stays refused.** Its bytes, `rawHash`, the independent review and the
   `26 pass / 3 fail / 16 not-evaluated` reading are byte-unchanged (sha256 before/after quoted in the
   repair task's `## Evidence`). A replay is labelled a REPLAY and is ⛔ never a retroactive paid pass.
2. **A NEW zero-model preflight is MANDATORY**, and it must be taken under `v7` + `compact/v3`: the
   pilot's own PREFLIGHT arm rejects a preflight recorded under an older prompt/codec than the document
   binds, and every preflight currently in the bundle is `v6` / `compact/v2`. The shard cache cannot
   serve those either (identity is a cache axis: a v6 shard is absent under v7, not a hit).
3. `--launch` still refuses without *this* `--relaunch-reason` (an existing campaign bundle is named),
   and Plan 9 still forbids an automatic third campaign.
4. This handoff ticks, relaxes and completes **nothing** here. It changes no AC/DoD wording, no
   evidence, no verdict; it does not complete Q8, Q9 or GOAL-932.

## Authorized v7 relaunch — 2026-12-31

The human directly requested: “按建议推进。然后持续监测，发现阻塞立刻检查和推进。” This authorizes the implementation-bound next pilot campaign described in the existing Relaunch handoff, not unbounded repeated spending or any waiver. The pilot is NEEDS-REAUTHOR: its stopped run and retained worktree are still bound to prompt v6 / compact codec v2, while the theme-basis repair has actually landed on develop as afea042c4b40ac67fb1af4ad4b6675156d77aad4. The current source checker was independently run and reads 12/12 pass, including the fact and multi-label paths. The stopped failed v6 campaign remains failed historical evidence, not a new v7 evaluation.

Return this task to todo through fresh expectedStatus CAS, preserving all existing dependencies, Plan, AC/DoD wording/checkboxes and every prior paid/refusal/review record. Before any new paid invocation, the assigned existing worker must reconcile its retained worktree with current authoritative develop through the normal merge path (preserving its own commits and evidence), verify prompt v7 / compact codec v3 or a later explicitly compatible repaired identity, provision prebuilt artifacts separately if needed, and obtain a NEW zero-model preflight under that exact identity. Never execute the retained v6 producer just because the old checker still runs.

Use the exact concrete defect-fix relaunch reason already recorded in Relaunch handoff (theme-basis idiom, prompt v7/compact v3) for ONE bounded new campaign; no model/profile/provider change, no silently wider context/output/corpus or unknown estimate. Keep retries=0 and the same one-unit-plus-synthesis small-slice design per workspace. Run plantuml first; only its actual publication+validation success admits the two remaining preflighted small slices. Stop on a real required failure, retain all raw bytes/usage/refusal and diagnose it offline before proposing further spending. A new failure does not authorize an automatic fourth paid campaign, a new arbitrary contract or acceptance relaxation.

Obtain the original required independent semantic review on actual published items and preserve claims/other-kind pointers and source task/goal stores. Tick only evidence-backed AC/DoD through normal execution; no checkbox changes belong to this administrative recovery. No manual worker or driver start/restart is part of it. Driver preflight at this action: worker and promotion alive=1, halted=false, pid 304593; these are timestamped readings, not permanent liveness claims. Q8 remains downstream of this pilot and Q9 remains downstream of full Q8.

## Round record — 2026-12-31T06:02–06:13Z: the v7 relaunch **PUBLISHED**; AC1/AC2/DoD tick

Executed the `## Authorized v7 relaunch` block exactly as written. Zero shortcuts; the only judgement
call was that the test fix below was a *criterion* repair, not a pilot-relaxation.

| AC | 本轮实测读数 | 判定 |
|---|---|---|
| AC1 | `--check` → **exit 0**, `45 pass / 0 fail / 0 not-evaluated`；三个 workspace 各一次真实付费运行（6 calls / 279 064 tokens）、preflight 身份 `v7`/`compact/v3` 与文档恒等、每处 **2 derived shards**、`retries:0`、60k/8k 未放宽 | ✅ 已满足 |
| AC2 | 三个 report 全部 `published`（`status` `succeeded`、`validate` `evaluated:true`、11 条公开命令 transcript 每条重算哈希）、accepted+rejected 原始回复在**重建 catalog** 下重放一致、独立评审 15 samples 全 `supported`（0 adverse / 0 unresolved）、source store 前后字节相同、other-kind `latest` 未变 | ✅ 已满足 |
| AC3 | `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` → **16/16 pass** | ✅ 已满足（再验） |

**本轮没有放宽任何判据，也没有「追认」任何东西**：两次 v6 付费拒收原样保留（md 里被冠以 HISTORICAL
并明确写着「later pass does not retroactively pass a refused reply」），`## Pilot result — FAILED`
整段逐字保留。增加的记录是新的读数，不是对旧读数的改写。

**本轮唯一改动的判据产物是 witness 测试 16**：它把断言钉死在字面量 `…/v6` 上，而契约本轮合法升到
`v7` ⇒ 它把一条**正确**的拒绝报成失败。已改为**两端身份都从文档派生**，并加一条守卫：若伪造身份
恰好等于绑定身份，测试自身失败（硬规则 4 —— 一个取不到被禁值的谓词不是测量）。

⛔ 没有改 prompt/codec/catalog/profile/model（那是 `gap-domain-history-compact-theme-basis-idiom`
的落地，本轮只**消费**它）；没有重启任何服务；三个源项目的 task/goal store 零改动。