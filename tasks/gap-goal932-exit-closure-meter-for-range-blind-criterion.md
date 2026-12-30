---
id: gap-goal932-exit-closure-meter-for-range-blind-criterion
title: GOAL-932 退出条件点名的九条 AC 今天只被读出 3 条、载体臂只做 existsSync：把 AC-1113 的内联判据换成只读
  exit-closure meter（区间展开 + 非 draft + 载体可解析），原子替换且只许收紧
status: todo
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/goal932-exit-closure.test.mjs &&
    node scripts/analysis/goal932-exit-closure.mjs
depends_on:
  - gap-domain-history-identity-legacy-report-compat
  - gap-domain-history-public-query-evidence
  - gap-domain-history-real-project-evaluation
  - gap-domain-history-release-standalone-verification
goal_ac: AC-1113
---
**type:** plan

## Proposal

### 一、触发读数（逐字，均可重跑；数据根 = `/data/home/yale/work/quay`）

1. **AC-1113 的判据今天 exit 1，但只命名 1 条 dark**（判据原文取自 `goal show AC-1113 --json` 的 `.criterion`，`sh -c` 跑，⛔ 不手抄）：

```
$ cd /data/home/yale/work/quay && sh <AC-1113.criterion>
UNMET: 1 GOAL-932 exit-condition AC(s) are not judgeable: AC-1109 still draft
EXIT=1
```

2. **它读出的集合是 3 条，不是 9 条**。判据对 `## 退出条件` 整节做 `/AC-[0-9]+/g` 再 `Set` 去重，而该节第 1 条逐字写的是一个**区间**：
   > 1. AC-1101..AC-1109逐项有可运行判据并由真实证据通过；不以任务合并代替AC/Goal达成。

   字面匹配不展开区间。实测集合逐字为 `["AC-1101","AC-1109","AC-1104"]`（AC-1104 只因退出条件②有一句「AC-1104通过绝不单独关闭本Goal」而被读到）⇒ **九条里六条（AC-1102/1103/1105/1106/1107/1108）今天不在任何判据的视野内**，其中 AC-1106/1107/1108 正是三条 draft。
3. **同一组谓词按九条跑**（逐字照抄判据的三抓手：记录存在 / `status !== draft` / `criterion:` 里的仓库路径 `fs.existsSync`）：

```
dark=4 judgeable=5
DARK: AC-1106 still draft | AC-1107 still draft | AC-1108 still draft | AC-1109 still draft
```

4. **九条明细**（同一根逐条取值）：

| AC | status | criterion 点名的仓库载体 | 在树中 |
|---|---|---|---|
| AC-1101 | achieved | scripts/analysis/domain-history-contract.mjs | EXISTS |
| AC-1102 | achieved | scripts/analysis/domain-history-snapshot.mjs | EXISTS |
| AC-1103 | achieved | scripts/analysis/domain-history-runtime.mjs | EXISTS |
| AC-1104 | achieved | scripts/analysis/domain-history-task-analysis.mjs | EXISTS |
| AC-1105 | achieved | scripts/analysis/domain-history-facts.mjs | EXISTS |
| AC-1106 | draft | scripts/analysis/domain-history-identity.mjs | MISSING |
| AC-1107 | draft | scripts/analysis/domain-history-query.mjs | MISSING |
| AC-1108 | draft | scripts/analysis/domain-history-real-evaluation.mjs | MISSING |
| AC-1109 | draft | scripts/analysis/domain-history-release.mjs | MISSING |

5. **负控制（硬规则 2 的零计数半边 + 硬规则 4b：把谓词对着已知为真的样本干跑）**：这不是「读到了过期副本」，也不是「仪器恒红」——
   - `author` 与 `develop` 两线上九条的 `status:` 与四个载体的存在性**逐条同值**（`git show develop:goals/AC-11xx-*.md`、`git show develop:scripts/analysis/...` 各测一遍）⇒ 没有 `AC-1110` 那种两线漂移；
   - 同一机制今天**确实会翻转**：AC-1105 今日 `active→achieved`（提交 `5ec2589b7`），其载体 `scripts/analysis/domain-history-facts.mjs` 在树中且 `--check` exit 0（`[pass] IMPORT …`）。
   ⇒ 四条 draft 是**没造**，不是**没读到**。
6. **求值根**：`git worktree list` 中没有 `goal-GOAL-932`，GOAL-932 的 frontmatter 无 `branch:` ⇒ 判据 cwd = 主检出（不是 AC-1110 那种 goal worktree）。故本任务谈的不是「载体不在评据根」，而是「判据读不全集合、且载体臂只做存在性」。
7. **一条在被测谓词之外、本任务不修但必须登记的现状**：AC-1101 今天 `achieved`，而它的载体在**主检出 exit 1**：

```
$ node scripts/analysis/domain-history-contract.mjs --check
FAIL  DOCS  DOC-CAPABILITY-EXAMPLE-STALE: example #1: differs from the shipping capability document — the doc example is STALE
domain-history contract: 7 pass · 1 fail · 0 not-evaluated (exit 1)
```

   它**不是** AC-1113 的违规（载体可解析、status 非 draft ⇒ 可判定；红是它自己的判据给出的**读数**），而是「achieved 与自己的判据不同步」——AC-1110 那一类。两条曾承载 AC-1101 的任务（`gap-domain-history-contract-capabilities`、`gap-meta-doc-capability-example-stale`）均已 `done` ⇒ 这条红今天无承接者；按缺口另案处理，⛔ 不计入本任务交付。

### 二、缺陷（三条，逐条指向判据的哪一句）

- **W1 区间盲**：抽取只有字面 `/AC-[0-9]+/g`，没有区间展开 ⇒ `AC-1101..AC-1109` 被读成两条端点，九条里六条不可见（读数 2）。今天它仍为红是**碰巧**（AC-1109 恰在字面子集里），不是设计。
- **W2 读不懂输入时不给独立状态（硬规则 3b）**：当本节声明的是一个区间、而判据只解析出端点时，它没有任何可区分的输出——与「集合就是这几条且全部合格」共用同一个 `UNMET` / `{named:N,judgeable:N}` 形状。输出词表里没有「集合未完整读出」这一态。
- **W3 存在性 ≠ 可判定**：载体臂是 `fs.existsSync(p)` 且 cwd 相对——零字节桩文件即可满足，且结论随 cwd 的快照而变。AC-1110 为 GOAL-927 修的是同一形状（载体在评据根不可读 ⇒ 永久 exit 3），其手法是**数据根由 git 派生**；本任务复用该手法，⛔ 不复用其谓词。

### 三、交付（两半，必须同一次落地）

**(a) 只读 meter `scripts/analysis/goal932-exit-closure.mjs`** —— 逐字实现 AC-1113 的 `expect`，不增不减：

- **数据根**：`git rev-parse --path-format=absolute --git-common-dir` 的父目录（= 拥有 `goals/` 的主检出）；链接工作树自动解析到同一根；非 git cwd ⇒ exit 3。⛔ 不写死宿主路径。
- **谓词（与 `expect` 一一对应）**：① GOAL-932 记录可解析；② `## 退出条件` / `## Exit conditions` 节存在；③ 本节点名的 AC 集合**含区间展开**（`AC-N..AC-M`、`AC-N-AC-M`、`AC-N…AC-M` 三种写法），区间畸形 / 序号不连续 / 端点无记录 ⇒ **独立命名**，⛔ 不静默丢弃；④ 每条 AC：记录可解析 / `status` 非 draft / `criterion:` 里每个含 `/` 的 `.mjs|.cjs|.js|.ts` 路径在数据根可解析。
- **三态**：`exit 0` 全合格（stdout `{"named":N,"judgeable":N}`）；`exit 1` `UNMET: k of n …` 逐条命名并带观测值（`no-record:<id>` / `still-draft:<id>` / `absent-carrier:<id>:<path>` / `unexpandable-range:<text>`）；`exit 3` `NOT-EVALUATED: …`（无 store / 无 GOAL-932 / 无退出条件节 / 本节点名 0 条 / 非 git cwd）。三态互斥；3 不得报成 1 或 0。
- **只读**：`--store <dir>` / `--json` 只作 fixture 注入缝；⛔ 它不判 pass/fail、不跑载体、不翻任何 status、不造文件。读数 7 就是它不该越界的理由：AC-1101 achieved 而判据红，那是各 AC 自己的判据与退出条件①的事，不是**可判定性**的事。

**(b) 原子替换 AC-1113 自己的 `criterion:`** 为 `node scripts/analysis/goal932-exit-closure.mjs`，并**在同一条记录里**声明 `timeoutMs: 240000`（meter 会 spawn `git`；同族规则 AC-1112 要求带子进程的判据必须声明 timeoutMs，240000 与 Q1..Q9 的 AC 记录同值）。

- ⛔ **必须与 (a) 同一次落地**：判据能力闸（`packages/quay/src/core/criterion-capability.ts` 的 `uncertifiable-executed-artifact`）拒绝「executed path 不解析」的判据 —— 先把判据换成不存在的路径会让 AC-1113 变成**永久 exit 3**，正是 AC-1106..1109 今天的成因。
- ⛔ **只准收紧，不准放宽**：替换后的 dark 集合必须是替换前的**超集**，在同一根上取两次读数证明。今天 前 = `{AC-1109}`（1 条），后 = `{AC-1106,AC-1107,AC-1108,AC-1109}`（4 条）。
- 写入经 goal store（`goal_write` / `quay goal`），⛔ 不手改 `goals/*.md`；写完用 `goal show AC-1113 --json` 读回。

### 四、与既有任务的分工（按机制，不按症状）

<!-- dedup-ref -->
- `gap-goal932-empty-in-scope-set-makes-insufficient-mechanical`（`needs-human`，`**type:** proposal`）要改的是 **GOAL-932 正文的 `## 退出条件` 文字**（给①补「必须进入在域集合」+ 追加「可判定性前置」段），产品是**待人的裁定 + 一段正文**。本任务 ⛔ 不改 GOAL-932 一行正文、⛔ 不改任何 AC 的 expect/status，产品是**只读 meter + AC-1113 自己那一条 `criterion:`**。Touches 不相交 ⇒ **separate**。附带读数：该任务 §三.1 写的「九条载体今日树中全不解析、在域 AC 0 条」今天已过期（5/9 解析、5 条 achieved）；这不构成它被本任务取代的理由——它要的是正文义务，本任务要的是判据形状。
- 四条 Q6..Q9 任务（`gap-domain-history-{identity-legacy-report-compat,public-query-evidence,real-project-evaluation,release-standalone-verification}`）**拥有**那四个载体（各自 `extra.acceptance` 已点名同名脚本）⇒ 本任务 ⛔ 不实现、⛔ 不造桩；它们已写入本任务的 `depends_on`，是本任务取实测读数的时点。
- `scripts/analysis/goal927-exit-closure.mjs` 是同类仪器的**前一个实例**（只存在于 `goal/GOAL-927`，author/develop/master 均无；716 行）：其谓词是 AC-1069 的四条（在域 / achieved / activatedAt / goal-gate pass 事件），与本任务的谓词（非 draft + 载体可解析 + 区间展开）**不同**；其诞生提交 `5f68b91a4 AC-1069 criterion: runnable read-only meter instead of a bare-JS shell body` 是「用仓内 meter 替换 AC 内联判据」这一**写入手法**的先例。⇒ 复用其数据根派生与三态脚手架，⛔ 不造第三份变体；两文件互不 import。
- 粒度仪器（本文 Touches）：`peers: []` / `mentions: []` / `substantiveInputs: ["scripts/analysis/goal932-exit-closure.mjs"]` ⇒ **none found**，无合并候选。

### 五、边界（⛔ 本任务不做）

- ⛔ 不改 GOAL-932 任何正文 / 退出条件文字；⛔ 不新增或退役任何 AC；⛔ 不写任何 AC/GOAL 的 `status`。
- ⛔ 不为让 `existsSync` 为真而造载体（空文件 / 桩）；⛔ 不把 fixture 注入的绿当生产读数。
- ⛔ 不实现 Q6..Q9 的载体；⛔ 不在测试或 fan-in 里嵌 build。
- ⛔ 不把 AC-1113 的谓词扩成「载体判据必须 exit 0」——那是退出条件①与各 AC 自己判据的事，越界会把别的 AC 的红算到可判定性头上（读数 7）。

## Plan

1. **起点读数**：取 `.criterion` 逐字在数据根跑一次（记 exit / 首行）；按九条跑同一组谓词（记 dark 集合）；贴 `git rev-parse HEAD`。
2. **写 meter**：数据根派生 → 节切片 → 区间展开 → 逐条三谓词 → 三态输出；`--store` / `--json` 只作 fixture 缝。
3. **写测试** `plugin/test/goal932-exit-closure.test.mjs`（`node:test`，同目录既有命名惯例）：八个臂——正臂 / 区间展开 / draft / 无载体 / 无节 / 无 store / 畸形区间 / 只读。
4. **只读自证**：跑两次 meter，`git status --porcelain goals/` 与 `git for-each-ref` 摘要前后相同。
5. **收紧读数**：同一根取「替换前判据」与「替换后判据」两次读数，证明 dark 集合是超集（不是换了一套谓词各自为政）。
6. **原子替换**：meter 文件与其测试先落；随后经 goal store 写 AC-1113 的 `criterion:` + `timeoutMs`，读回。
7. **评据根读数**：主检出与一个链接工作树各跑一次，证明数据根解析到 canonical store 而不是 cwd 快照。
8. **收口**：四条载体各自 `--check` 跑一次并贴 exit code（存在 ≠ 通过）；`bash scripts/test.sh --for-task gap-goal932-exit-closure-meter-for-range-blind-criterion` 贴摘要；`bash scripts/test.sh plugin/test/goal932-exit-closure.test.mjs` 贴尾行。

## AC

- [ ] AC1 新 meter 落地且三态可区分：`bash scripts/test.sh plugin/test/goal932-exit-closure.test.mjs` 全绿，八个臂逐条贴输出——正臂 exit 0 `{"named":9,"judgeable":9}`；draft 臂 exit 1 命名 `still-draft:<id>`；无载体臂 exit 1 命名 `absent-carrier:<id>:<path>`；区间臂 named=9；无节臂 exit 3；无 store 臂 exit 3；畸形区间臂给**独立命名**而非 0/1；只读臂前后 store 逐字节相同。
- [ ] AC2 判据已原子替换：`goal show AC-1113 --json` 的 `.criterion` 逐字为 `node scripts/analysis/goal932-exit-closure.mjs` 且 `.timeoutMs` = 240000；该记录其余字段未动（贴前后 diff）；贴该判据在数据根的 exit code 与首行。
- [ ] AC3 只收紧不放宽：同一根上「替换前判据」与「替换后判据」各一次读数——前 = exit 1 命名 `{AC-1109}`（1 条），后 = exit 1 命名 `{AC-1106,AC-1107,AC-1108,AC-1109}`（4 条）；集合关系 `前 ⊆ 后` 且 `|后| > |前|`，逐字贴两次 stderr 与 exit code。
- [ ] AC4 评据根读数（canonical，非 cwd 快照）：主检出与一个链接工作树各跑一次，两次 exit code 与 named 集合相同；贴 `git rev-parse --path-format=absolute --git-common-dir` 输出，证明两边解析到同一数据根。
- [ ] AC5 四条载体在闭合时点**跑得通**（存在 ≠ 可判定）：对 `scripts/analysis/domain-history-{identity,query,real-evaluation,release}.mjs` 各跑一次其 AC 的判据原文（`node <path> --check`），四条 exit 0 逐条贴；任一条非 0 ⇒ 本 AC 未达成（本任务不修它们，退回其承接者）。
- [ ] AC6 闭合读数：`node scripts/analysis/goal932-exit-closure.mjs` 在数据根 exit 0，stdout `{"named":9,"judgeable":9}`；贴 `git rev-parse HEAD` 与九条 judgeable 名单（逐条列出，⛔ 不只贴总数）。
- [ ] AC7 只读且不越界：meter 运行前后 `git status --porcelain goals/` 为空、`git for-each-ref` 摘要不变；`--json` 输出的键集合只含 `state/named/judgeable/root/items`（逐字贴 key 列表），⛔ 不含任何 AC 的 pass/fail 判决 ⇒ 可判定性没有被扩成通过性。

## DoD

真实落地 = AC-1113 记录里的 `criterion:` **就是**这只只读 meter，且它在 canonical 数据根上按九条点名并返回 `{"named":9,"judgeable":9}` exit 0；同时四条 Q6..Q9 载体**各自跑得通**（AC5），因为「文件在」不等于「可判定」。⛔ 任一情形视为未落地：靠桩载体让 `existsSync` 为真；靠把 AC 的 status 写绿；靠删掉 GOAL-932 退出条件里的条目；靠把判据换成不解析的路径（会让 AC-1113 变成永久 exit 3）。收紧必须可核（AC3 的集合关系），且替换与 meter 在同一次落地里到达。`--for-task` scoped 检查贴摘要；新测试带正负两臂；⛔ 本任务不写任何 AC/GOAL 的 status。

## Touches

- scripts/analysis/goal932-exit-closure.mjs
- plugin/test/goal932-exit-closure.test.mjs
- goals/AC-1113-goal-932-的每条退出条件-ac-必须可判定-判据点名的仓库载体须在本求值根解析-且-ac-不得停留在-draft.md
- tasks/gap-goal932-exit-closure-meter-for-range-blind-criterion.md
