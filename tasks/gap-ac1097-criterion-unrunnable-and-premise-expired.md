---
id: gap-ac1097-criterion-unrunnable-and-premise-expired
title: AC-1097 的判据在今天的 store 上两处结构上不可满足：它把 AC-1074 的判据当 JS 跑（永不具名 AC-1096），且其主体
  AC-1096 已修好（timeoutMs 120000 / 内部最大 20000ms）⇒ 修好执行方式判定器仍为绿；退役或重锚只能由人裁定
status: needs-human
labels:
  - gap
  - meta-human-call
parent: null
children: []
extra: {}
goal_ac: AC-1097
---
**PARKED**（2026-12-29，gap-filing 立案：AC-1097 的判据在今天的 store 上两处结构上不可满足，两处都只能由人裁定，worker 结构上做不到 → 见 ## Needs-Human）。行首标记是机械停放信号——`ready-pool-check.isParked` 据此把本任务排除出待派池。⛔ 本标记不表示任何人已作出裁定。

## Finding

**结论：AC-1097 as written 在任何可达的 store 状态下都不可能 exit 0。** 两个成因互相独立，下面是本轮在本检出的实测（⛔ 不是转述台账读数）。

**① 判据跑错执行层：它把 AC-1074 的判据当 JS 源码喂给 `node -e`，而 store 里的判据是 shell 命令。**
- 逐字跑 AC-1097 自己的 criterion（`goal show AC-1097 --json` 取出 criterion 后交给 `bash`）⇒ **exit 1**，stderr 末尾逐字：`UNMET: the detector failed but did not name AC-1096, so the folded record is still outside the population it judges: [eval]:1`，紧接着那一行是被当 JS 解析的 `node -e 'const fs=require("fs")…`。
- 同一段 AC-1074 判据文本、两种执行方式（这是本条的对照，⛔ 不是同一个量的另一种念法）：
  - `node -e "$(cat ac1074-crit.txt)"` ⇒ `[eval]:1` SyntaxError、**exit 1**（stderr 里没有 `AC-1096`）；
  - `sh -c "$(cat ac1074-crit.txt)"` ⇒ `{"judged":1,"misbudgeted":0}`、**exit 0**。
- 门执行判据走的是 shell：`packages/quay/src/core/acceptance-runner.ts` 用 `spawnSync(…, {shell:true})`（文件头 :14-16「runs a shell command」）。⇒ AC-1097 的载体比门少了一层 shell，**它从来没有真正运行过 AC-1074 的总体读取器**，所以它对自己的主体恒绿/恒红都与那条规则无关（硬规则 3b）。

**② 它的主体已经修好 ⇒ 即使①被修正，判定器在真 store 上仍然是绿的。**
- 解析后的总体（⛔ 不是 raw 文本匹配）：`goal list --json --store` ⇒ **487** 条记录；criterion 里内部 `timeout:` > 60000ms 的**只有 AC-1072 一条**（need=600000，own `timeoutMs: 660000` ⇒ 已正确标定）⇒ 一个「从解析后判据取总体」的读取器对今天的 store 只会 `exit 0`。
- AC-1096 现状：`timeoutMs: 120000`，criterion 内部最大 `timeout:` 取值 **20000**，`grep -c 180000` ⇒ **0**。
- 时间线（`git log -S180000`）：180000 在 create `bf4b27101`（2026-12-28 23:09）存在、`f99342acf` 仍在；在 `c681ef3e4`（2026-12-29 02:46）被移除并补上 `timeoutMs`。
- ⇒ AC-1097 的判据要求「AC-1074 的判据 exit 非零 **且** stderr 具名 AC-1096」；而今天这两件事同时成立的前提——AC-1096 那条被 YAML 行折叠拆开的 180000ms 内部声明——已经不存在。

**⇒ 两条闭合路径都要改写 goal 记录，只能由人裁定**：(1) 退役 AC-1097 并清掉它留下的单向 supersede 镜像；(2) 重锚 AC-1097（把 `node -e` 改成 `sh -c`，并把主体改到一条真的带 YAML 折叠内部 timeout 的记录上，或给它一个显式的「无主体」终态）。只做「把总体改成从解析后判据取」这一半**不足以**让 AC-1097 变绿（②的读数），所以本轮 ⛔ 没有把它另立成一个 worker 任务去空跑。

<!-- dedup-ref -->
既有载体 `gap-meta-call-ac-1097-s-premise-expired-after-the-reco`（needs-human，行首 PARKED，`## 人的裁定` 段尚未出现）已把同一裁定停在「等人工」；它顶层没有 `goal_ac: AC-1097`，所以缺口读取器看不见它对这条 AC 的牵引 —— 本任务就是那个缺失的 carrier，⛔ 不另立第二份「修判据」的工作。

## AC（draft）

- [ ] 人在 (1) 退役 AC-1097 / (2) 重锚 AC-1097 之间作出选择，并把选择写进本任务体的 `## 人的裁定` 段（只能由人 yale 写入）（待外部）
- [ ] 依该选择产生的 store 变更已落地，且逐字可核（只能由人 yale 应用）：选择 (1) ⇒ `grep -c '^status: superseded' goals/AC-1097-*.md` 为 0 **且** `goals/AC-1074-*.md` 的 `supersededBy` 不再点名 AC-1097；选择 (2) ⇒ `goal show AC-1097 --json` 取出的 criterion 含 `sh -c`（而不是 `node -e` 直跑），且 `sh -c "<该 criterion>"` 退出 0 或 3，退出 3 时 stderr 具名说明「无主体，为什么」（待外部）

## DoD（draft）

- [ ] 裁定落在可被后续读到的正本里、⛔ 不只活在对话里：`grep -q '^## 人的裁定' tasks/gap-ac1097-criterion-unrunnable-and-premise-expired.md && echo ruled` 输出 `ruled`（待外部）
- [ ] 「已退役/未满足的 AC 仍被 supersede 镜像当成在编」这类同形不再残留：`goals/AC-1074-*.md` 的 `status` + `supersededBy` 与 `goals/AC-1097-*.md` 的 `status` + `supersedes` 互相一致，落败一方已就地更正或标注（待外部）

## Touches
- `goals/AC-1097-判据总体的读取不得依赖原始-frontmatter-文本-被-yaml-行折叠拆开的内部-timeout-声明仍必须进入.md`
- `goals/AC-1074-an-ac-whose-criterion-waits-internally-longer-than-the-gate.md`
- `goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md`
- `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`
- `tasks/gap-ac1097-criterion-unrunnable-and-premise-expired.md`

## Needs-Human

- **阻碍原因**：AC-1097 的判据在任何可达 store 状态下都不可能 exit 0（①执行层跑错 + ②主体已修好），而两条闭合路径都改写 goal 记录（退役 / 重锚一个 active AC 的判据与 supersede 镜像），是 `## Finding` 里点名的人裁事项，⛔ 不是 worker 能单方改的定义（executor 不得放宽自己的验收判据）。
- **请人二选一（两选一，⛔ 不可都不选）**：
  - **(1) 退役**：把 AC-1097 置为退役态，并清掉 `goals/AC-1074-*.md` 的 `supersededBy` 单向镜像。代价：更严的「读整个总体、含 YAML 折叠的 timeout」规则被放弃，AC-1074 的读取器继续对它看不全的 store 报绿。
  - **(2) 重锚**：把 AC-1097 的 criterion 改成 `sh -c` 执行读取器、并把主体从「AC-1096 的折叠 180000」改到一条真的带 YAML 折叠内部 timeout 的记录上（或显式接受「无主体 ⇒ exit 3 具名 NOT-EVALUATED」为终态）。代价：主体要有人先立出来；在此之前它保持红。
- **本任务不是 done，也不该被 worker 派**：`## AC（draft）` 两条都带 `（待外部）`，行首 `**PARKED**` 是投放闸读的机械停放信号。

## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-ac1097-criterion-unrunnable-and-premise-expired.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉开头的 `**PARKED**` 行，并按裁定勾 `## AC`/`## DoD` 或关闭本任务。
