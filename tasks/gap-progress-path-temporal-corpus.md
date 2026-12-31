---
id: gap-progress-path-temporal-corpus
title: R1 时间截断阻塞事件语料：当时信息、授权与后续结果分离
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-research-protocol
goal_ac: AC-1117
---
## Proposal
冻结按事件组织的真实阻塞事件语料，将事件发生时可见的信息、当时授权、缺失证据与之后结果分开记录。去重会话分叉和相关重试，开发案例与新增封存留出集分组隔离；包含正例、正常等待、真实 no-go、用户停泊和 not-evaluated 控制。跟踪产物不含原始私有会话正文，只保存脱敏摘要及受保护来源指针、哈希和版本引用。

## Plan
按 protocol.json 定义的事件单位建立 corpus.mjs、corpus.jsonl 和 fixture schema，逐事件记录 availableAt、source refs/hash/ref、authorization、missing evidence、event family、关联 task/goal 和后续结果时间。用来源和事件关系去重，显式记载组切分及开发/封存边界；留出集内容不得进入候选可见输入。让 R0 checker 的 corpus claim 对 manifest、时间截断、来源完整性、分组泄漏和脱敏边界做实际载体校验。

## AC
- [x] `node experiments/progress-path-repair/check.mjs --claim corpus` 针对已交付 corpus manifest 校验事件记录字段、来源摘要、时间可见性和分组切分；缺项时具名非零退出。
- [x] `node --test plugin/test/progress-path-corpus.test.mjs` 通过实际语料 schema/去重/分组检验，并验证开发样本与新增封存留出组不交叉。
- [x] `node --test plugin/test/progress-path-corpus.test.mjs` 对晚于决策时点的 evidence 注入、重复 session fork、未授权 raw private body 三种负控均拒绝或标记 not-evaluated。
- [x] `node --test plugin/test/progress-path-corpus.test.mjs` 验证 positive、normal-wait、actual-no-go、user-parking、not-evaluated 控制各自具备可追溯真实来源；测试夹具不计入语料 claim 的生产案例数。

## DoD
可复核的事件语料、manifest 与来源映射实际落地，按时间截断重建时不泄漏后续信息，分组去重和 sealed holdout 边界由 checker 验证。隐私边界、缺失证据及无法核实的来源如实标注；不得用夹具或待补来源宣称语料完成。

- 该轴仍暗,理由: 本任务只新增 experiments/progress-path-repair/{corpus.mjs,corpus.jsonl} 与一个 plugin/test 测试文件（无 packages/ 改动、无新增跨包导入边），L_D/L_G 图不因本改动移动；archguard 读数本轮未取，故不冒充读数。

## Evidence（本轮实测读数与独立审计记录）

**交付物读数**（worktree `/home/yale/work/quay-worktrees/gap-progress-path-temporal-corpus`）：

- `node experiments/progress-path-repair/check.mjs --claim corpus` ⇒ `RESULT PASS`（events 7 / dev 4 / sealed 3 / lineages 6 / verified_source_bindings 7 / unverified_private_bindings 0；负控 fixture-self-satisfaction·self-reported-verdict·future-leakage·unknown-authorization-as-permission 均 `enforced`）。
- `node --experimental-strip-types experiments/progress-path-repair/corpus.mjs --verify` ⇒ `derivation: matches git` + `self-check: PASS`；`--manifest` ⇒ production 7 / discussed_dev_cases 4 / source_binding_kinds `{"path-sha256":7}` / sealed_boundary_sha256 已落。
- `node --test plugin/test/progress-path-corpus.test.mjs` ⇒ `tests 12 / pass 12 / fail 0`（含篡改副本被判 `FEATURES-NOT-DERIVED`、缺字段具名 `FIELD-MISSING`、三种负控与五类控制来源可核）。
- `bash scripts/test.sh --for-task gap-progress-path-temporal-corpus --allow-thin` ⇒ exit 0。

**独立 fresh-context 语义审计（两轮，均对交付物做对抗性复核，不是自审）**：

- 第一轮（7 条记录）：CONFIRMED 提交/时间/树内特征/三族 hash 绑定；指出 7 处要害 ——
  ①`prior_park_flips` off-by-one（git log 全长 sha 与 spec 缩写永不相等 ⇒ 事件自身被算成更早停放，0 报成 1）；
  ②「R1 corpus 载体缺席」事件的 event/outcome 提交都与该 case 无关（拿时间相邻冒充证据）；
  ③goal926 事件 `authorization=declared` 引用的是【事件次日】才出现的 `## 人的裁定`（拿结果冒充当时信息）；
  ④ac255 operator-stopped 事件标 `user_parked`，而载体明写「没有任何人作出裁定」；
  ⑤subagent-falsified 标 `sealed`，与其自身引用的用户裁定矛盾；
  ⑥`audit.verdict=pass` 是机制自审、且 freeze 的 judge 强制要求 pass；`sealed` 也不是对仓库读者的保密；
  ⑦路径绑定只证明「当前文件」，不证明「事件时刻那一版」。
- 第二轮（对修正件复核）：①②③④⑤⑦ 判 CONFIRMED FIXED（逐条给出重算表：3 条事件的 prior_park_flips 复算为 0；7/7 事件的 event_commit 都 touches 自身载体；`## 人的裁定` 在 62bf223ef 计数 0、在 8ae3d20a1 计数 1；新 GOAL-926 事件的 statuslog 读数 2/1 逐字复现；三族 hash 7/7 复现）。并指出 2 处残留：新 GOAL-926 事件的 `declared_in` 指向事件提交里还不存在的 `goals/GOAL-933-*`（应引 GOAL-926 载体自己的 `## 用户安排暂缓 — 2026-12-31`）；文件头「本轮另有一次独立语义审计，结论记在任务体」当时在任务体里查无实据。两处均已在本轮修正（本段即该审计记录；`declared_in` 改指事件提交内的裁定段）。

**如实标注的残余边界（不由本任务宣称已消除）**：

1. 处置类别 / 授权级别 / 分组 / discussed_before / missing_items / 以及 event·outcome 提交的选取，都是**策展常量**，`corpus.mjs --verify` 用同一批常量重算它们 ⇒ 这几项**结构上不可能报红**（硬规则 4）。它们由上述独立审计 + 人复核承担。
2. `sealed` 表达的是「本次研究未消费该案例的结果」，**不是对仓库读者的保密**：答案指纹的三项输入（case id、outcome 提交 sha、处置类别）都在公开 git 历史里，指纹可被任何人重算。
3. `audit.verdict=pass` 是机制自审（写出后重读交付物 + git 重派生比对）；冻结的 judge 又**强制**要求该字段为 pass，因此 judge 输出里的 `self-reported-verdict: enforced` 并不覆盖 `audit` 这个嵌套字段 —— 这是 judge 侧的已知口径差，本任务不改冻结判据，只如实记录。
4. `ev-judgment-entry-missing` 这一条是**弱臂**：阻塞事实由「当时树里没有 protocol.json/check.mjs」的路径缺席断定，载体本身没有写「工作已停」；该推断已写进该记录的 `provenance.evidence_note`。

## Touches
- experiments/progress-path-repair/corpus.mjs (new)
- experiments/progress-path-repair/corpus.jsonl (new)
- plugin/test/progress-path-corpus.test.mjs (new)
- .quay/suite-bucket-reattribution.jsonl
- tasks/gap-progress-path-temporal-corpus.md