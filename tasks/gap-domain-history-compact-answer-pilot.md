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

- [ ] `node scripts/analysis/domain-history-compact-pilot.mjs --check` exits 0 on three authentic postimplementation small-slice real-model runs, one per declared workspace, with exact frozen IDs/hash/fact coverage, model/config/request identity and accepted zero-model scope/call/token/protection preflight. The executed logical shards match the declared one-unit-plus-synthesis design per workspace and retries=0; an expanded/unknown paid scope is refused, not silently launched.
- [ ] `node scripts/analysis/domain-history-compact-pilot.mjs --check` exits 0 only on successfully published artifacts whose public status/show/query/evidence/validate outputs, accepted+rejected raw reply replay and independent semantic review re-derive. The three observed failure shapes are represented by the input, not removed through easy-sample selection. Required malformed/unsupported/model-error outcomes keep acceptance unfinished; other-kind latest and source task/goal content/status remain unchanged.
- [x] `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` exits 0 with nonzero cases. Private well-formed evidence passes while replay-only/preimplementation/wrong-producer/swapped-IDs/missing-raw/forged-review/budget-drift and hidden-retry cases fail or return named not-evaluated. Tests/checker never call models/build/publish; repeated checking of an existing paid campaign causes zero new invocation.

## Definition of Done

- [ ] Authentic runtime artifacts, preflight/accepted plan, raw requests/replies, real call/usage readings, independent semantic review and public-command results are durably bound to the compact implementation and source corpus. All required small diagnostic runs genuinely pass; missing resources/access or semantic failures remain unfinished, not pass-external/done.
- [ ] Evidence/control tests are committed and operated through the existing driver. No new model infrastructure or profile/config changes, source-store mutation, cache destruction, historical evidence rewrite or live service restart. No tests/checkers contain model or build steps, and no automated worker retry spends again after a failed campaign.
- [ ] The pilot result explicitly says small diagnostic, not full Q8 and not Q9. A successful pilot leaves full principal-corpus/real-small-project/larger-Quay and independent Q8 acceptance unchanged; a failed pilot prevents that subsequent paid stage through the declared dependency.

## Touches

- scripts/analysis/domain-history-compact-pilot.mjs (new)
- scripts/analysis/domain-history-compact-pilot-produce.mjs (new)
- plugin/test/domain-history-compact-pilot-checker.test.mjs (new)
- docs/evidence/domain-history-compact-pilot.json (new)
- docs/evidence/domain-history-compact-pilot.md (new)
- tasks/gap-domain-history-compact-answer-pilot.md

## Filing boundary

Create todo, parent null, goal_ac AC-1108 (GOAL-932), depends_on only gap-domain-history-compact-answer-contract. All AC/DoD unchecked. Human authorized this SMALL real pilot after the preceding offline repair, not models during implementation or an unlimited/full evaluation here. Respect current role/provider choices and preflight protection. Only existing permitted project runtime locations receive model artifacts. Do not mutate Q8 or Q9 status/criteria in this task.

## Pilot result — **FAILED / unfinished** (2026-12-31)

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
- L_S goal-closure is NOT claimed: a failed diagnostic pilot is neither Q8 nor goal closure.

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
