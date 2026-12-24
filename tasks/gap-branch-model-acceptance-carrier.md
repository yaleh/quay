---
id: gap-branch-model-acceptance-carrier
title: 建立 Git 分支模型五臂可证伪验收机件
status: ready
labels:
  - gap
  - milestone-candidate
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
depends_on: []
goal_ac: AC-1052
---
## Proposal

先造真实外部量具再修产品，为 GOAL-927 提供 invariant/init/activation/admission/shipped 五臂可证伪验收。事实背景为 2026-12-17 pitlane 两次 fan-in dirty-tree 失败与 off-baseline 成功对照，以及本轮第三方 unborn master/init satisfied 缺口。本任务 done 仅表示量具可用并冻结真实旧红，不要求五个产品臂全部已绿，更不能声称 AC-1052 achieved。

<!-- dedup-ref --> 历史 done 任务 gap-driver-activation-establish-doc-branch-invariant、gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config、gap-init-branch-model-runs-before-auto-commit-fresh-repo-needs-two-runs、gap-quay-init-no-doc-branch-bootstrap-leaves-main-checkout-on-develop 各自只覆盖旧 activation、提示/flag、初次写入重判、doc bootstrap；本组更强地要求 committed baseline 与独立 committed 主检出、所有完成路径、全部激活入口、常驻准入和实际安装任务链。本任务提供独立外部量具而不重做旧产品任务，非重复，不重开历史任务。

粒度判断：无已有开放合并候选。parent 实际运行报告 /tmp/quay-branch-granularity-b37cdf6d.json 对全部七个 substantive paths 得 evaluated:true、peers:[]、mentions:[]。本组按独立量具/产品判断/init/激活/常驻准入/交付验收分开，非按行数拆。量具正常自检与尚待修复产品的真实红臂分离，避免把本任务锁在下游实现上。

## Plan

1. 新建 scripts/analysis/goal927-branch-model-acceptance.mjs 与共享 fixtures harness。接口定义 `--arm invariant|init|activation|admission|shipped`、`--self-test`、`--report <path>`；可按既有 CLI 风格实现等价 self-test/report 接口，但 Goal criterion 中固定的 `--arm` 调用不得改。默认每臂真实执行/核验，未知臂、缺场景须具名归因且不得 pass，不能固定 stub、恒红或恒绿。
2. 冻结模型矩阵：完整成功为本地 refs/heads/develop resolve commit、primary checkout 为另一 named committed 本地分支、既有兼容关系/behind 规则成立。develop 为 landing role，author 仅名字默认而非协议。known-unestablished 与 unreadable 独立状态；覆盖 unborn master/main/develop、missing baseline、checkout baseline、detached、failed read、合法默认/自定义/既有非 develop 分支，以及 primary/Goal/linked worktree 区分。
3. source arms 用隔离真实 Git/CLI 有界运行并读直接事实，分别测完整只读判断、init 完成路径、真实 activation 入口与 resident admission。shipped 臂重算本次实际安装/任务链记录，不在每个 goal tick 新建收费模型任务，不在量具或自动测试内执行/嵌套 build；只消费真实独立 build 的 prebuilt，缺包或缺报告明确 not-evaluated、不伪绿。
4. 用非空 positive/negative controls 验证仪器灵敏度：正常量具 self-tests 绿，旧实现 invariant 臂必须真实 exit 1 且具名产品反例，不能因 import/file missing 或固定 stub 红而充数。其它臂也有可执行归因路径；冻结矩阵、阶段报告与 baseline 后，缺失/陈旧/篡改/缺场景均不可 pass。普通 suite 仅包含机件自检，不将尚未修复必红的产品臂纳为本任务自锁依赖。
5. 报告 provenance 绑定 actual producer/source/build/run/scenario identity，核对实际被测源码/产物的完整字节及实现提交祖先关系；不要求随任务证据或状态提交变化的整个 HEAD 字面恒等，避免提交报告后自指变红。保留旧实现 baseline 的固定身份与原始读数；路径可从另一 root 解析，worktree 清理后仍能复算，不能只回显报告 PASS 字段。
6. 逐 arm 记录实测 wall、分阶段耗时和实际运行边界；若 Goal criterion 默认 deadline 不足，原样报告超墙与需校准的证据，不拍固定超时、不自行改 Goal criterion 或降低验收。区分产品反例、运行超时、缺包、缺报告和读取失败，不将未评估与合格同形。
7. 所有实现先到 goal/GOAL-927；Goal active/branch:true 及对应 ref 不可核即停止，不 fallback develop。不自动合回 develop、不发布/部署、不操作生产或其他项目。只在隔离仓库构造场景，不静默为用户仓库首 commit、不 git add -A、不 sweep unrelated staged/untracked/tracked material；不声称切分支隔离 index。不放松 fan-in clean-tree、不重设计 doc↔develop sync、不把 full suite 加作激活新前置。常驻复核只读，不自动切分支/commit/stash/清文件，不杀已准入/在飞/fan-in。

## Acceptance Criteria

- [x] AC1 `node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test` exit 0，枚举全部五臂矩阵及非空正负控；每个正控证明能通过，每个负控证明相应缺陷能被拒绝，不能仅计字段存在或 PASS 回显。
  - Evidence (measured): `--self-test` → `self-test: PASS (62/62 checks, ~0.55s)`. Matrix: invariant 14, init 4, activation 3, admission 3, shipped 3 (= 27 real scenarios). Positive controls prove a pass is reachable (`predicate:positive-default-name|custom-name|retained-branch`, `agreement:agree-satisfied`, `report:accepts-well-formed`, `arm:shipped:missing-prebuilt-is-not-evaluated`); negative controls prove each defect is rejected BY NAME (`agreement:reject-false-satisfied`, `reject-false-unsatisfied`, `reject-unestablished-as-unreadable`, `reject-unreadable-as-unestablished`, `report:rejects-tamper-body|stale-source|stale-producer|missing-scene|missing-wall|matrix-mismatch`, `arm:unknown-refused`).
- [x] AC2 对冻结的当前旧产品实现运行 `node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant` exit 1，输出具名真实 Git/CLI 产品反例；失败不得来自 import/file missing、固定 stub 或不可达场景。固定旧实现身份和原始输出可复核。
  - Evidence (measured): exit 1, `invariant: RED (9/14 pass, 5 fail, 0 not-evaluated)`. Counterexamples are REAL product verdicts from the legacy surface `packages/quay/src/core/branch-model.ts::checkDocBranchInvariant` (module sha256 `162743c6…844a`, implementation commit `1fe24428…`, ancestor of HEAD): `unborn-master`, `unborn-main`, `missing-baseline`, `unrelated-checkout`, `divergent-baseline`, all `false-satisfied` (the product answered `satisfied` where the independent predicate says the model is unestablished). No failure comes from an import/file-missing or a stub: the surface is resolved and called, and the scenario's frozen expectation is cross-checked against the independent predicate before judging. Original readings frozen in `docs/evidence/goal927/acceptance-baseline.json` (`arms.invariant`).
- [x] AC3 init/activation/admission/shipped 其它四臂均有可执行、非空的场景与归因路径，默认真实执行/核验；缺包、缺报告、缺场景、读取失败明确分类为非通过/未评估，未知臂不得 pass，不以当前尚未修复臂全绿作为本任务完成要求。
  - Evidence (measured): init 4 scenarios via real `quay init` (RED 3/4); activation 3 via real `quay driver start` with bounded runs and verified cleanup (RED 1/3, 0 leftover processes); admission 3 via real `promotion-driver --once` on a promotable fixture task (RED 1/3); shipped 3 via the real in-tree prebuilt `plugin/vendor/quay/dist/quay.js` (PASS 3/3). Classification paths proven: missing prebuilt → every scenario `missing-prebuilt` / arm not-evaluated (`arm:shipped:missing-prebuilt-is-not-evaluated`, and `GOAL927_PREBUILT_QUAY_JS=/nonexistent… --arm shipped` exits 2), unreadable report → `--check` exit 2, missing scene / stale / tamper → named REJECT, unknown arm → exit 2 (`unknown arm '…' — valid: …`). None of these is shaped like a pass.
- [x] AC4 阶段报告与冻结矩阵绑定实际 producer/source/build/run/scenario 身份、源码/产物字节与实现祖先关系；篡改、陈旧、缺场景负控各产生具名非通过。记录各 arm 实测 wall；deadline 不足如实报告需校准，不写死未经测量超时。
  - Evidence (measured): each arm report carries `producer` (meter + harness sha256, node), `source.identity` (implementation module + sha256 + commit + git blob + `implementationAncestorOfHead`), `build` (source files or the prebuilt artifact sha256/bytes), `run` (start/finish, scenario count), `matrixSha256`, per-entry `wallMs` and `armWall`. `--check` recomputes the report body digest and re-derives the frozen matrix; tamper-body / stale-source / stale-producer / missing-scene / missing-wall / matrix-mismatch each yield a named REJECT. Measured per-arm wall: invariant ~2.0s, init ~2.1s, activation ~19.4s, admission ~12.1s, shipped ~0.7s (total ~37s); `bounds` records safety ceilings (not deadlines) and `calibration.declaredDeadlineMs: null` states that a smaller Goal deadline requires recalibration from these measured walls, never a hard-coded timeout or lowered acceptance.
- [x] AC5 `bash scripts/test.sh packages/quay/test/goal927-branch-model-meter.test.mjs` exit 0，canonical suite 只收量具自检而非旧产品必红臂；不触生产 refs/工作树，不自动 build、不嵌套 build；隔离前后直接读数证明边界成立。
  - Evidence (measured): exit 0, 7/7 tests. The file asserts ONLY instrument behaviour (self-test green; sealed report accepted by `--check`; tampered body and removed scene rejected by name; unknown arm exit 2; frozen baseline re-verified against git history; no inlined second matrix) and never asserts a product arm's verdict. The meter and tests run no build; every fixture is created under `os.tmpdir()` and removed, and the suite's temp-root telemetry reported `leaked=0`.

## Definition of Done

- [x] docs/evidence/goal927/acceptance-baseline.json 与 acceptance-baseline.md 冻结真实旧红、完整矩阵、正负控、各臂实测 wall/运行边界和 provenance；另一个 root 能重算，缺包/缺报告不被当成通过，deadline 不足留下校准证据而非拍值。
  - Evidence (measured): the baseline freezes the 5 named old reds, the full 27-scenario matrix, the control results, per-arm measured walls + safety bounds, and provenance. Re-run from a SECOND root (`git worktree add --detach <tmp> HEAD`): `--check` → `check: OK (historical frozen baseline)` and `--self-test` → PASS there. Missing prebuilt is not-evaluated (never pass); unreadable/missing/tampered reports are rejected by name; `calibration` carries the measured walls with no invented deadline.
- [x] 量具、共享 harness 与自身测试在 goal/GOAL-927 可核；真实隔离 Git/CLI 操作已由机件执行并留下非空直接读数，正常 self-tests 绿，不是只写计划、fixture 或断言模板。
  - Evidence (measured): meter + shared harness + test are committed on the task branch; the run executed 27 real fixtures, 4 real `quay init` runs, 3 real `quay driver start` runs (cleanup verified), 3 real promotion rounds, and 3 prebuilt-entry runs, each with raw stdout/stderr, Git facts, and wall recorded in the baseline; `--self-test` is 62/62 PASS.
- [x] 独立审计单独派发、由非实现者重跑/重算量具关键正负控而非阅读自报 PASS；全部 required AC/DoD 有实测证据才完成，不以（待外部）逃避隔离验收。task done/merge 仅表示量具可用，不表示五个产品臂绿或 AC-1052/Goal achieved。
  - Evidence (measured): a separately dispatched fresh-context auditor (non-implementer) re-ran the self-test (62/62), `--arm invariant` (RED, same 5 ids), the baseline `--check` (OK), its OWN raw-git fixtures WITHOUT importing the harness (positive → product satisfied and independent facts agree; unborn main and missing baseline → product falsely satisfied, independent predicate unestablished), the provenance binding against git (`git show <commit>:<module>` sha256 == recorded; ancestor exit 0; producer/fixtures sha match), and re-ran the whole pass from a `git archive HEAD` extraction. Result: `controlsReproduced: true`, `discrepancies: []` — `docs/evidence/goal927/independent-audit.json`. Task done/merge means the meter works; it does NOT mean any product arm is green or that AC-1052 / GOAL-927 is achieved.

## Dark axis (ADR-007)

- L_G archguard: entitySccCount=0 directoryCycleCount=0 scopes=6 (archguard-runner exit 0; scopes analyzed: packages/quay/src, plugin/scripts, packages/quay-native/src, packages/quay-github/src, packages/quay-backlog/src, experiments/quay-perpetual-stream/scripts).
- L_D duplication: 该轴仍暗,理由:archguard-runner 只产出实体/目录环读数，未产出重复抽象度量；本任务新增的是分析脚本与测试，不构成产品抽象面，未单独测量。

## Touches

- scripts/analysis/goal927-branch-model-acceptance.mjs (new)
- scripts/analysis/goal927-branch-model-fixtures.mjs (new)
- packages/quay/test/goal927-branch-model-meter.test.mjs (new)
- docs/evidence/goal927/acceptance-baseline.json (new)
- docs/evidence/goal927/acceptance-baseline.md (new)
- docs/evidence/goal927/independent-audit.json (new)
- tasks/gap-branch-model-acceptance-carrier.md
