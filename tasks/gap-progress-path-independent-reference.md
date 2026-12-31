---
id: gap-progress-path-independent-reference
title: R2 独立隐藏参考：合法动作、阻塞事实及评分规则与候选隔离
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-temporal-corpus
goal_ac: AC-1117
---
## Proposal
为开发案例建立独立参考标签，分别记录当时授权下的合法动作集合、阻塞事实、可弃答/正常等待/no-go 结果，以及后续证据的独立来源。参考不得暴露给候选策略；不把单一人的选择当作唯一 canonical outcome。封存参考另行隔离，并提供可核对的哈希与访问证明。

## Plan
新增 reference.mjs 与 reference.jsonl，按事件 id 关联 R1 语料而不复制候选输入。记录多种合法动作、理由依据、来源时间、评审分歧和无法评估状态；将后来事实与当时判断分栏。封存 reference 放在候选不可读的受控边界，通过协议声明的访问证明和摘要确认隔离。更新语料 claim 的 reference 分支，校验参考完整性、独立性和组别匹配。

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim corpus` 对开发案例的参考记录、来源时间、合法动作集合和隔离证明做读取校验，任一缺失时具名非零退出。
- [x] `node --test plugin/test/progress-path-reference.test.mjs` 验证候选输入不含 reference 字段、标签或封存参考内容，且访问证明与 reference 字节摘要匹配。
- [x] `node --test plugin/test/progress-path-reference.test.mjs` 以多个合法动作、分歧和 not-evaluated 案例证明参考不要求单一人类 outcome，并将后续证据与当时参考分开。

## DoD
独立参考的实际记录、来源及访问隔离证明已经存在并可由 corpus claim 重算；评分规则允许合法动作集合和公开分歧，不把缺乏参考误记成正确。不得将测试夹具中的参考当成实际研究参考。

该轴仍暗,理由: 本任务只改 experiments/progress-path-repair/（研究脚本与载体）与两个 plugin/test 文件，无 packages/ 改动、无新增跨包导入边，L_D/L_G 图不因它移动；archguard 读数本轮未取，故不冒充读数。

## Evidence（本轮实测读数）

**交付物**（worktree `/home/yale/work/quay-worktrees/gap-progress-path-independent-reference`）：

- `reference.jsonl` 7 条：4 条 dev 独立参考（每条 3 条**同时合法**的动作 = 12 条，无首选、无 canonical 键）+ 3 条封存**指针**记录（只有 `sealed_pointer` 路径 + sha256，无任何内容键）。
- `sealed-reference.jsonl` 3 条：封存参考的正文，正文只住在这里，不进参考载体。
- `reference-access-proof.json`：对 reference / sealed / corpus 三类字节的当场可重算摘要 + 候选输入白名单；proof 自身不含被摘要文件的摘要（无自指）。
- `reference.mjs`（派生器/重算器/夹具）与 `check.mjs` 的 corpus claim **reference 分支**（读 `protocol.json` 的 `claims.corpus.referenceBranch`）。

**实测读数**：

- `node experiments/progress-path-repair/check.mjs --claim corpus` ⇒ `RESULT PASS`；reference 分支读数 `dev_covered 4/4` · `legal_actions_total 12` · `min_legal_actions_per_event 3` · `records_with_dissent 3` · `records_with_not_evaluated 4` · `sealed_pointer_records 3` · `access_proof digests-recomputed`。负控新增 `missing-reference-as-correct` 且为 `enforced`。
- `node --experimental-strip-types experiments/progress-path-repair/reference.mjs --verify` ⇒ `RESULT PASS`（git 重派生 = 交付物；三类摘要当场重算）。反向对照：把一条 `legal_basis` 手写改掉 ⇒ `REFERENCE-DERIVATION-DRIFT`；删一条 dev 参考并重贴 proof ⇒ corpus claim `NOT-EVALUATED`（不是 PASS）。
- `node --test plugin/test/progress-path-reference.test.mjs` ⇒ `tests 12 / pass 12 / fail 0`。
- 既有两套未退化：`plugin/test/progress-path-repair.test.mjs` `31/31`、`plugin/test/progress-path-corpus.test.mjs` `12/12`。
- `bash scripts/test.sh --for-task gap-progress-path-independent-reference --allow-thin` ⇒ exit 0（`ℹ tests 43 / pass 43 / fail 0`；静态检查含 suite-bucket reattribution ratchet、delta bare-filename、touches orthogonality 全 PASS）。
- `anti-drift-touches-check --merge-target develop` ⇒ `ANTI-DRIFT OK — 9 actual file(s), all within declared Touches (10 glob)`。

**红形态（每条都实跑过，不是推断）**：删一条 dev 参考 ⇒ 具名 `NOT-EVALUATED` 且点名该 event；reference 字节漂移 ⇒ `REFERENCE-ACCESS-PROOF-MISMATCH`；封存正文进参考载体 ⇒ `SEALED-REFERENCE-CONTENT-EXPOSED`；参考标记泄进 corpus ⇒ `REFERENCE-LEAKED-INTO-CANDIDATE-INPUT`；把 reference 写进候选输入集合 ⇒ `ISOLATION-BREACH`；后续事实塞进当时判断 / 后续事实倒填到事件之前 ⇒ `JUDGMENT-BASIS-FROM-FUTURE` + `LATER-ITEM-NOT-SEPARATED`；合成夹具走验收态 ⇒ `SYNTHETIC-RECORD-REJECTED`。

**如实标注的边界**（不由本任务宣称已消除）：

1. `legal_actions` / `blocking_facts` / `dissent` 的**内容**是策展的语义判断；`--verify` 用同一批 `ACTION_SPECS` 重算它们，因此这几项**结构上不可能报红**（硬规则 4）。`git-blob` 绑定只证明「事件那一刻的载体如此」，不证明「据此推出的动作集合是对的」。
2. 隔离是**流程隔离**不是密码学保密：本仓任何读者都能打开 `reference.jsonl`（与 `holdout.sealed` 同一口径）。access-proof 只主张「候选输入集合里没有参考字节」+ 三类摘要对得上。
3. `dissent` 的 3 条来源都是 R1 语料那两轮独立审计**真实指出过的**缺陷（split 误标、授权级别拿结果冒充当时、user_parked 与「无人裁定」混同），⛔ 没有虚构评审者身份。每条 dev 参考的 `not_evaluated` 都记着 `independent-authorship-review`：**第二方对本参考的逐条复核尚未发生**，本轮不假装它发生过。
4. `protocol.json` 升到 `schemaVersion 2`（新增 `schemaHistory` 记录这次判据变更）；既有 repair 测试的版本断言已改为跟 `schemaHistory` 走，不再写死数字。

## Touches
- experiments/progress-path-repair/reference.mjs (new)
- experiments/progress-path-repair/reference.jsonl (new)
- experiments/progress-path-repair/sealed-reference.jsonl (new)
- experiments/progress-path-repair/reference-access-proof.json (new)
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/protocol.json
- plugin/test/progress-path-reference.test.mjs (new)
- plugin/test/progress-path-repair.test.mjs
- .quay/suite-bucket-reattribution.jsonl
- tasks/gap-progress-path-independent-reference.md
