---
id: gap-goal927-exit-condition2-matrix-round-binding-uncovered
title: GOAL-927 充分性 insufficient（机械层：在域 AC 集合为空）：退出条件第二句「完整矩阵 + 同轮同身份绑定 +
  实现先于运行」无任何 AC 承接 ⇒ 提 option (a) 新增 AC-1057（draft，criterion `--bind`），⛔ 不写 goal
  store、⛔ 不翻任何 GOAL/AC 状态
status: superseded
labels:
  - gap
  - goal-sufficiency
  - claim-protocol
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
  superseded: true
  superseded_at: 2026-12-26
  superseded_reason: 已采纳：候选 AC-1057 现为 superseded，换 id 创建
    AC-1070（draft，GOAL-927，--bind 判据）。载体任务 =
    gap-goal927-branch-model-acceptance-carrier。
  superseded_by:
    - AC-1070
    - gap-goal927-branch-model-acceptance-carrier
---
**type:** proposal

## Proposal

GOAL-927 充分性 insufficient：在域 AC 集合为空

**结论｜本任务提 option (a)：为 GOAL-927 新增一条 draft AC（建议编号 AC-1057，现存最大为 AC-1056），把退出条件里唯一没有 AC 承接的那一句——「完整矩阵 + 同轮同身份绑定 + 实现先于运行的次序」——交给一条可执行的 `--bind` 判据。⛔ 本任务不写 goal store、⛔ 不创建 AC 记录、⛔ 不翻任何 GOAL/AC 状态、⛔ 不改 AC-1052..AC-1056 的 criterion/expect、⛔ 不降证据门槛。人裁定采纳后，AC-1057 与另五条同形：先 `draft`，等 `--bind` 由另一条载体任务实装进量具后才可激活评估。**

### 一、本轮读数（全部本轮重取，2026-12-24）

**R1｜`insufficient` 是机械短路，不是语义判决：在域 AC 集合 = 0 条。**

    $ grep -h '^status:' goals/GOAL-927-*.md
    status: active
    $ for i in 1052 1053 1054 1055 1056; do printf "AC-$i "; grep -h '^status:' goals/AC-$i-*.md; done
    AC-1052 status: draft
    AC-1053 status: draft
    AC-1054 status: draft
    AC-1055 status: draft
    AC-1056 status: draft

`plugin/scripts/goal-driver.ts:620-626` 的 `inScopeAcsOf` 只收 `status ∈ {active, achieved, needs-human}` ⇒ 五条 draft 一条都不入域。`plugin/scripts/goal-sufficiency-judge.ts:53-55`：`## 退出条件` 非空（本 GOAL 有）之后 **`inScopeAcs.length === 0 ⇒ return "insufficient"`**，在 `return "not-evaluated"` 之前返回 ⇒ **语义判官根本没有被咨询**。

**R2｜负控制：判官不是恒红，`inScopeAcsOf` 也不是恒零（硬规则 2 的两半）。**

- `.quay/goal-sufficiency-cache.json` 本轮 267 条，`covered: 219 / insufficient: 48` ⇒ 同一抽取器能读出两种取值（不是恒零仪器）。
- 本次实例 key `64d3f7512fdc57dda4c52c4ea76210025f9dce5a75e10dee812e5529916d2be1`（`.quay/goal-sufficiency-followup.json` ⇒ `entries["GOAL-927"].key`，`since 2026-12-24T08:32:34.329Z`）**不在缓存里**；缓存最新 `ts` = `2026-12-24T08:21:15.038Z`，早于本实例 ⇒ 语义判官从未被调用（机械短路的另一侧证据，与 R1 独立）。
- 同一 `inScopeAcsOf` 口径、同一读法对其它 active GOAL 得非零：GOAL-920 = 20 条、GOAL-926 = 14 条 ⇒ 「GOAL-927 得 0 条」是读数，不是谓词失效（零计数方向的对照）。

**R3｜那五条 draft AC 各自只判自己那一臂。**

五条 criterion 逐字：

    AC-1052  node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant
    AC-1053  node scripts/analysis/goal927-branch-model-acceptance.mjs --arm init
    AC-1054  node scripts/analysis/goal927-branch-model-acceptance.mjs --arm activation
    AC-1055  node scripts/analysis/goal927-branch-model-acceptance.mjs --arm admission
    AC-1056  node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped

五条 AC 文件里 `--baseline` / `--check` / `--bind` / `matrixSha256` / 「同一轮」的命中数逐条 = **0**。量具侧（`task/gap-branch-model-acceptance-carrier` 分支上的 `scripts/analysis/goal927-branch-model-acceptance.mjs`；本轮实测该文件在 canonical 检出、`goal/GOAL-927`、`author`、`develop` 上**都不存在**，只在载体任务分支上）：

- 模式只有 `--self-test | --matrix | --arm <one> | --baseline | --check`（meter 头注释 USAGE 节与 `main()` 分派一致）；
- `--check --report <path>` 只读**一份**报告（`validateReport`，meter:1222-1299）；该函数**从不跨报告比较**，也**从不断言** `implementationAncestorOfHead`——该字段在 meter 里只出现在「构造/打印」处（1324 / 1401 / 1485 / 1524），不在 1222-1299 的判定序列里；
- `--baseline` 是**旧实现的冻结历史控制**；`--check` 对它走 `historical` 模式，并在成功时明写 `live source may differ from the frozen record`——即它证明「这份记录没被篡改」，⛔ 不证明「五臂来自本轮、同一被测实现」。

**R4｜负控制（对 R3 的谓词本身）**：`--check` 的 baseline 分支**已经**能对缺臂给出具名 `missing-arm` ⇒「跨臂完整性」这条判定在本仪器里**可表达**，我提的不是凭空要求；它不可表达的是**活轮次的同身份相等 + 实现先于运行的次序**。

### 二、未被覆盖的到底是哪一句（逐字）

GOAL-927 正文 `## 退出条件` **第二句**，逐字：

> 完整矩阵和结果绑定被测源码/产物身份及本轮场景/运行，缺失、陈旧、未执行、篡改证据不得通过；真实机制运行须发生在对应实现之后。

未被覆盖的是这句的**跨臂面**：**没有任何 AC 判「五臂证据是否来自同一轮、同一被测实现身份、且每臂的运行晚于它所指的实现提交」**。五条 AC 各自只判自己那一臂的产品判决；没有任何一条（也没有量具的任何模式）把五份报告当成一个集合来判。

**已覆盖、⛔ 不要重复提案的部分（区分清楚，正是本提案只加一条 AC 的理由）**：

- 第三句「最终由独立派发审计者重读 Git 事实与运行载体，至少一条真实隔离任务完成 worktree→验证→fan-in，主检出保持 off-develop 且保留不冲突脏文件」⇒ AC-1056 的 `expect` 逐项承接（含「separately dispatched auditor」「primary checkout remains non-develop with nonconflicting dirty files preserved」）；
- 第四句「真实 build 只作为单独产物步骤，测试消费预构建产物、不嵌套 build」⇒ AC-1056 承接（「Build is an explicit real artifact-producing step outside automated tests; tests consume prebuilt artifacts without nested build」）；
- 第一句「不得以子任务 done 或分支已合并替代」⇒ **结构上已保证**：goal driver 只在 criterion exit 0 时把 AC 翻 achieved，所以「以 done/merge 替代」不是自由度（本提案不另立 AC 去重述它，只在 AC-1057 里加一条 anti-substitution 具名拒绝作为证据来源检查）；
- 第五句「Goal 分支是否合回 develop 与发布由用户后续决定」⇒ 延后声明，不是判据。

### 三、为什么提议的 AC-1057 覆盖这句——逐词对应

| 退出条件里的词 | AC-1057 的具名取值 |
|---|---|
| 缺失 | `missing-arm:<id>`（并对 `duplicate-arm:<id>` / `unknown-arm:<name>` 分态） |
| 陈旧 | `stale-producer` / `stale-fixtures` / `stale-source` / `ordering-violation:<arm>` |
| 未执行 | `substituted:<arm>`（报告没有执行过的场景、或判决来源是 task status / gate event / merged branch） |
| 篡改 | `tamper-body` / `tamper-implementation-binding` |
| 绑定被测源码/产物身份 | `identity-mismatch:<field>`（五份报告之间 `matrixSha256`、`source.identity`、`producer`/`fixtures`、`build` 任一不等即具名拒绝，并同时打印两个取值） |
| 本轮场景/运行 | `round-mismatch`（五臂必须落在同一声明轮窗口内，窗口起止与跨度写进 bind 输出） |
| 真实机制运行须发生在对应实现之后 | `ordering-violation:<arm>`（每个 arm 的 `run.startedAt..finishedAt` 必须严格晚于它所记 `implementationCommit` 的 committer 时间，且该提交必须是受测分支的祖先） |
| 不得通过（缺失/读不懂） | `not-evaluated` **自己一个态**：目录不存在／不可读／空、缺量具、缺 git object ⇒ **exit 2 + 具名理由**，⛔ 永不 exit 0，⛔ 永不与 pass 同形（硬规则 3b） |

### 四、提议的 AC-1057 全文（人裁定采纳后写入 goal store；⛔ 本任务不创建）

```yaml
---
id: AC-1057            # 编号由人定：现存最大 AC-1056（硬规则 8：编号不得复用）
title: 五臂证据矩阵的同轮同身份绑定与「实现先于运行」次序由单一判据判定
status: draft          # 与 AC-1052..AC-1056 同形：先 draft，⛔ 不强制激活
kind: criterion
goal: GOAL-927
criterion: node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round
expect: |
  Exit 0 only when the directory named by --reports holds exactly one live
  report for each of the five arms (invariant, init, activation, admission,
  shipped) produced in the same round and all bound to ONE identified
  implementation/product. A missing arm, a duplicate, an unregistered arm, a
  stale or tampered report, a cross-arm disagreement, an out-of-order run, or a
  substituted (task-status / gate-event / merged-branch) verdict never passes:

    - a missing arm => exit 2 with a named `missing-arm:<id>` and the complete
      list of arms actually present (never exit 0, never folded into pass);
    - two reports for one arm, or a report for an unregistered arm => named
      `duplicate-arm:<id>` / `unknown-arm:<name>`;
    - any report failing the existing per-report validation (tamper-body,
      stale-producer, stale-fixtures, stale-source, missing-scene, missing-wall,
      matrix-mismatch, result-state-inconsistent) => that arm's named reject;
    - any field on which the five reports disagree (matrixSha256,
      producer.scriptSha256, producer.fixturesSha256, source.identity's
      implementationModule / implementationSha256 / implementationCommit, or
      the build-artifact identity vs its explicit source-only marker) => named
      `identity-mismatch:<field>` printing both values.

  ORDERING: for every arm, that arm's run window (run.startedAt..run.finishedAt)
  must lie strictly after the committer timestamp of the implementationCommit it
  names; that commit must be an ancestor of the branch under test; and the five
  arms must fall inside one declared round window, whose start/finish/span is
  printed by the bind check. A report older than its implementation =>
  `ordering-violation:<arm>`; arms from different rounds => `round-mismatch`.

  ANTI-SUBSTITUTION: a pass must come from an executed scenario. Any arm whose
  verdict is not backed by executed scenarios, or whose report names a source
  other than an executed scenario (task status, gate event, merged branch), =>
  named `substituted:<arm>` and never a pass. The bind output also prints, per
  criterion AC-1052..AC-1056, which arm's report is the evidence for it, so a
  later reader must not have to infer the correspondence.

  NOT-EVALUATED IS ITS OWN STATE: an absent, unreadable or empty --reports
  directory, a missing meter, a missing git object or an unparseable report =>
  exit 2 with a named reason; never exit 0 and never shaped like pass.

  CONTROLS (non-vacuous, inside --self-test and re-derived by --bind): a
  well-formed same-round same-identity set must be ACCEPTED, and five mutations
  — one arm missing, one report tampered, one report from a different
  implementationCommit, one report whose run predates its implementation commit,
  one entry substituted from task status — must each be rejected BY NAME, with
  the accepted control proving a pass is reachable.

  READ-ONLY: the bind check reads only. `git for-each-ref` and
  `git status --porcelain` are byte-identical before and after; no worktree,
  ref, index entry or report file is created, rewritten or deleted. The frozen
  matrix, the five existing --arm criterion strings and --self-test stay
  unchanged — this AC adds no sixth arm and does not re-judge any arm's product
  verdict.
origin: GOAL-927 退出条件第二句（完整矩阵和结果绑定被测源码/产物身份及本轮场景/运行，缺失、陈旧、未执行、篡改证据不得通过；真实机制运行须发生在对应实现之后）在 AC-1052..AC-1056 中无承接：五条 criterion 都是单臂 --arm，量具 --check 只校验单份报告且从不跨报告比较、不断言 implementationAncestorOfHead，--baseline 是 historical 冻结旧实现控制。2026-12-24 由 goal-sufficiency follow-up 立案（本任务）提出；AC 先 draft，判据由单独载体任务实装，⛔ 不造恒红/恒绿 stub。
---
```

### 五、采纳后仍缺的另一半（不属本提案；已在别处立案，不重复）

在域集合为空这件事**不只是**覆盖缺口：AC-1052..AC-1056 全 `draft` ⇒ `inScopeAcsOf` 一条都不收。这条**状态面**冲突（AC-1044 的 `active/achieved` 谓词 vs GOAL-927 已授权的 draft-first 模型）**已由 `tasks/gap-ac1044-goal927-draft-acs-activation-conflict.md`（needs-human）立案**，本任务不重复、也不替人裁定。

⇒ 因此：**只加 AC-1057 不会改变机械 verdict**（它同样是 draft，仍在域外），除非人同时处置那条 draft-first 冲突、或在激活 AC-1057 时与另五条一并激活。本任务把这一点明写，是为了不把「加一条 AC」包装成「修好 insufficient」。

<!-- dedup-ref --> 相邻但不同机制（⛔ 不作为本任务的前置条件）：`gap-ac1044-goal927-draft-acs-activation-conflict` 判的是「AC-1044 的谓词 vs GOAL-927 的 draft-first 模型」；本任务判的是「退出条件第二句有没有 AC 承接」。粒度研判：`task-granularity-advice.ts --touches goals/AC-1057-goal927-five-arm-evidence-matrix-round-binding.md --touches tasks/gap-goal927-exit-condition2-matrix-round-binding-uncovered.md --json` ⇒ `evaluated: true`、`peers: []`、`mentions: []`，无已有合并候选。

### 六、可证伪预测（用它来检验本提案是否说中了）

- 若人只采纳 AC-1057 而不动 draft 面 ⇒ **下一周期同一 key 仍 `insufficient`**（机械短路在语义之前；`goal-sufficiency-cache.json` 里该 key 仍不出现）。
- 若六条 AC 一并激活（在域 6 条）⇒ 语义判官**首次**被咨询，缓存里会出现一个**新 key** 条目。若它仍给 `insufficient`，说明还有别的未覆盖句——届时按同一手法再提，⛔ 不得把它读成「AC-1057 没写对」。
- **可证伪点：新 key 出现 ≠ 自动 covered。** 任何把「有缓存条目」当成「充分性已解决」的读法都是硬规则 4 的恒真读数。

### 七、立案当轮冻结的只读读数（供裁定后复算，⛔ 本任务不改它们）

    # 五条 AC 记录（goals/AC-105[2-6]-*.md）的 sha256，2026-12-24 立案当轮
    AC-1052  1d25db2df52b179c774e17d56f689eadcf295a6344256d69bdaf21a310847bb2
    AC-1053  c9da781b5d722e1ce7f098f561aad0f884c3181f0e0db9408b71eb5af586bc2a
    AC-1054  17c31a23b432d5b903f13190c95a2bb6ee32e9136bf1512b62fd5d98a6e2b388
    AC-1055  95aea5876c7f1def7dc745752f54f3e65cc91b9f5320b3cbd4f36d4a3079d722
    AC-1056  d73a5ae7d421ce6766007afb46cb7b779521a35f26e02a46c1f7b3ade8b3e075
    $ git log --oneline -1 -- goals/
    7514e1b82 goals: GOAL-927 create by cli:1003404
    $ git status --porcelain goals/ | wc -l
    0

## 需要人裁定

1. **采纳 / 驳回 §四 的 AC-1057 文本。**（它只新增一条 `draft` AC，⛔ 不删改退出条件原文、⛔ 不改 AC-1052..AC-1056。）
2. **若驳回**，须给出可执行替代之一，否则 GOAL-927 会继续每轮停在 `insufficient`：① 认可「draft 期间 `insufficient` 是预期读数」并接受持续 follow-up 立案；② 裁定「五臂证据的同轮同身份绑定」应由哪条既有 AC 承接（并改其 `expect`，这需要人授权改 AC-1056 的措辞）；③ 裁定这件事不做（须写明理由与替代证据纪律）。
3. **若采纳**，是否同意**另立一条载体任务**把 `--bind` 实装进 `scripts/analysis/goal927-branch-model-acceptance.mjs`（仿 T0：先量具、后产品；AC-1057 在此之前保持 `draft`），并把 `docs/evidence/goal927/round/` 定为五臂本轮报告目录。

⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不创建载体、⛔ 不派发工作。

## AC

- [ ] AC1｜**决策句在且仅在一个位置（整行匹配口径）。** ① `awk 'f&&NF{print;exit} /^## Proposal$/{f=1}' tasks/gap-goal927-exit-condition2-matrix-round-binding-uncovered.md` 的输出逐字等于决策句；② 决策句**作为整行**出现恰好一次：`grep -cxF '<决策句>' tasks/…md` = 1（⛔ 用 `-x` 整行匹配，不数正文里对它的引用：本题 AC1 自身的文字引用了它，用 `grep -c` 会得 2，那是本行自身造成的、不是放置错误）；③ 没有任何一行**以** `阻碍原因：` 开头（`grep -c '^阻碍原因：'` = 0，说明未占用 Needs-Human 形态）。任一不符 ⇒ exit 1。（贴三条命令与输出；决策句取自本任务 `## Proposal` 首行，⛔ 不得在本 AC 里重打一遍以免自我干扰。）
- [ ] AC2｜**§四 的 AC-1057 文本结构可直接被 goal store 接收。** 把 §四 的 yaml 块整段用仓库既有 frontmatter 解析器解析成对象，断言八键齐备 `id` / `title` / `status`(=draft) / `kind`(=criterion) / `goal`(=GOAL-927) / `criterion` / `expect` / `origin`；`criterion` 是**单条**命令且含 `--bind --reports`；`expect` 至少含九个具名取值 `missing-arm` / `duplicate-arm` / `tamper-body` / `stale-source` / `identity-mismatch` / `ordering-violation` / `round-mismatch` / `substituted` / `not-evaluated`。任一缺 ⇒ exit 1。（贴解析出的八个键名与九次 `includes` 的实际布尔值。）
- [ ] AC3｜**⛔ 本任务没有动状态面（对 §七 冻结读数复算）。** 人裁定后重新取：五条 `goals/AC-105[2-6]-*.md` 的 sha256 与 §七 逐条相等；`git log --oneline -1 -- goals/` 仍为 `7514e1b82`；`git status --porcelain goals/` 仍为空。任一不等 ⇒ exit 1，并把差异写进任务体。（贴六条复算输出。）
- [ ] AC4｜**读数是真的重取，不是记忆。** 重新执行 R1/R2/R3 的四条命令，输出与 §一 所贴**逐字相等**（五条 `status: draft`；缓存里 `covered` 与 `insufficient` **两种取值都非零**且当前实例 key 不在缓存；五条 criterion 均为单臂 `--arm`；GOAL-920 / GOAL-926 的 `inScopeAcsOf` 计数均非零）。任一不等 ⇒ 把差异写进任务体并**保持未勾**。（⛔ 不把缓存条数字面量写成判据——它会漂移；判据是「两种取值都非零」。）

## DoD

**真实落地 = 人已经作出可留痕的裁定，且（若采纳）AC-1057 真的以 `draft` 进了权威 store 并有一条具名载体任务承接 `--bind` 实装** —— ⛔ 不是「任务体里写了一段待批的建议文本」就算完。

1. **裁定对象可核**：人对 §四 的 AC-1057 文本作了采纳 / 驳回并给替代 / 明确接受「draft 期间 `insufficient` 是预期读数」三者之一，裁定文字逐字记回本任务体。
2. **拟被裁定的文本可用**：AC2 的八键与九个具名取值读数为真——不接受「看起来像判据」的散文。
3. **若采纳**：`quay goal show AC-1057 --json`（或 `goal list`）可读回该记录且 `status: draft`；承接 `--bind` 实装的载体任务 id 记回本任务体。
4. **⛔ 不越权**：全程未写 goal store、未翻任何 GOAL/AC 状态、未创建载体、未派发工作；AC3 的复算读数与 `goals/` 空 diff 是这条的证据。

## Dark axis (ADR-007)

- L_G / L_D：该轴仍暗，理由：本任务只新增一条任务记录与一段提案文本，不新增/移动生产模块或依赖边，L_D / L_G 不因本提案而移动、也无从由它测量。

## Touches

- tasks/gap-goal927-exit-condition2-matrix-round-binding-uncovered.md
- goals/AC-1057-goal927-five-arm-evidence-matrix-round-binding.md (人裁定采纳后新建；本任务 ⛔ 不创建)