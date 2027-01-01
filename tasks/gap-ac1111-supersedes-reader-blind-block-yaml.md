---
id: gap-ac1111-supersedes-reader-blind-block-yaml
title: AC-1111 的判据看不见块式 supersedes 声明（443 条 AC 记录里 21 条块式声明、判据命中 0 条）⇒ 永远 exit
  3，且「读不到」与「无主体」同形；重锚判据读取层并让两态可分
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1111
---
## Proposal

**结论：AC-1111 的判据今天看不见任何一条 supersede 声明，所以它在结构上只能 exit 3（NOT-EVALUATED）；「声明了替代却没有执行者」这一违规形态从来没有被它点过名。** 以下是本轮在本检出的实测（⛔ 不是转述台账读数）。

**① 读取层：判据只认「值在同一行」，块式 YAML 列表对它不可见。**
- 判据用 `one(fm,"supersedes")` 取 `^supersedes:(.*)$` 那一行的值，而 canonical store 里的声明写成块式（`supersedes:` 换行接 `  - AC-XXXX`）。对 `goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md` 逐字跑判据那段正则 ⇒ `one(fm,"supersedes")` 返回 `""`，判据的 `list()` 在 `if(!v)return []` 处返回空数组。
- 总体实测（`/data/home/yale/work/quay/goals`，**443** 条 AC 记录）：**块式 supersedes 声明 21 条；判据的读取方式能看到 0 条。**
- 同一载体经 Provider 解析则一条不丢：`quay goal show AC-1110 --json` ⇒ `"supersedes":["AC-1059"]`；`AC-1097` ⇒ `"supersedes":["AC-1074"]`。⇒ 缺陷在判据的原始 frontmatter 正则，不在记录。（同族先例的标题即这条教训：AC-1097「判据总体的读取不得依赖原始 frontmatter 文本」。）

**② 于是 `judged` 恒为 0 ⇒ 两条根上都 exit 3：**
- 主检出 `/data/home/yale/work/quay` ⇒ stderr 逐字 `NOT-EVALUATED: no non-superseded AC declares supersedes on an achieved AC`，exit 3；
- 求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927`（`goal gate AC-1064 --dry-run` 自报的 `evaluationRoot`）⇒ 同一 stderr、同一 exit 3。
- 判据自己的主体（声明者非 achieved/superseded ∧ 目标仍 `achieved`）**今天确实为空**：全体 21 条声明里在编者只有 AC-1097（`status: active`），其目标 AC-1074 已 `superseded`。⇒ 「空主体」今天是真的，但判据**无法把「空主体」与「读不到」区分开**（硬规则 3b）：两者是同一条 stderr、同一个 exit 3，所以这条判据即使读瞎了，长相同「今天没有主体」一模一样。

**③ 为什么这要求修而不是退役。** 该总体不是恒空：声明者落盘到 store 把旧侧翻成 `superseded` 之间有一个窗口——`git log` 逐字：AC-1059 `status achieved→superseded` 于提交 `0403b4133`，而 AC-1110 create 于 `6150762ad`（`draft`，同时带 `supersedes: [AC-1059]`）。`tasks/gap-ac1098-mirror-criterion-vs-draft-declaration-boundary.md` 的 `## Finding` 记了 3 个这样的窗口（约 23–30 分钟）。AC-1111 要判的正是该窗口内「替代者有没有执行者」，而判据在窗口里同样一条也看不到。

**④ 本任务只修读取层与可辨识性，⛔ 不动主体定义与处置语义。** 主体仍是「声明者非 achieved/superseded ∧ 目标仍 `achieved` ∧ 无 todo/ready/needs-human 且 `goal_ac` 指向声明者的任务」。把主体放宽成「目标已 superseded 也算」会让已处置的替代关系继续被算在编（那是放宽判据）；把空主体判成 pass、或退役该 AC，是定义性裁定，属人（同 `gap-ac1097-criterion-unrunnable-and-premise-expired` 的边界）。

<!-- dedup-ref -->
机制查重：`tasks/` 内没有任何任务带 `goal_ac: AC-1111`（机制判据，不是症状词匹配）；相近但机制不同的既有载体是 `gap-ac1097-criterion-unrunnable-and-premise-expired`（AC-1097 的判据执行层跑错 + 主体已修好，人裁停放）与 `gap-ac1098-mirror-criterion-vs-draft-declaration-boundary`（镜像判据与 draft 边界冲突，人裁停放），两者都不覆盖本条机制（块式 YAML 声明对原始单行正则不可见），也都不是 AC-1111 的载体。Touches 与在飞任务无重叠（`task-granularity-advice.ts` 的 `peers[]` 为空），故独立立案、不合并。

## Plan

1. 取基线：`node packages/quay/bin/quay.js goal show AC-1111 --json --root /data/home/yale/work/quay` 存下重锚前的 `criterion`/`origin` 原文，并跑一次现行判据留 exit code 与 stderr（两条根各一次）。
2. 重写读取层：新判据按 YAML 的**两种形态**读 `supersedes`——块式（`^supersedes:\s*$` 后跟 `  - X` 行）与行内（`[A, B]` / 空格分隔）；⛔ 不再依赖「值在同一行」。可自写最小解析（零依赖），或读 `quay goal list --json` 的解析结果——**若选后者（会 spawn 子进程），同一次写入必须声明 `timeoutMs`**，因为 AC-1064 的闸要求「会 spawn 子进程的判据必须声明 record timeoutMs」，该闸今天 `goal gate AC-1064 --dry-run` 为 exit 0，本任务不得把它弄红。
3. 让「空主体」与「读不到」不同形（硬规则 3b）：重锚后的 criterion 在 stderr 逐字报两个计数——`parsed=<解析到的声明条数>` 与 `pending=<其中目标仍 achieved 的条数>`；`pending=0` 的消息必须与「解析到 0 条 / 解析失败」的消息**逐字不同**，且前者带 `parsed` 实测值（今天应为 21），后者不得伪装成「无主体」。
4. 三臂实测：在 `.quay/ac1111-arms/` 下复制一份 store 的 `goals/` + `tasks/` 作 scratch 根（⛔ 不在 canonical store 上造数据）：
   - **正臂**：把某条在编声明的目标状态改回 `achieved`，并放一个 `status: todo` 且 `goal_ac` 指向该声明者的任务 ⇒ 期望 exit 0、stdout `judged`≥1、`executorless`=0；
   - **负臂**：同一副本撤掉那个 carrier ⇒ 期望 exit 1、stderr 具名该 AC；
   - **泄漏臂**：副本里把该声明改写成行内 `supersedes: [AC-XXXX]` ⇒ 仍被读到（两种 YAML 形态都覆盖）。
5. 生产线读数（⛔ 非 fixture）：在 canonical store 上跑重锚后的 criterion ⇒ exit 3 且 stderr 含 `parsed=21`（与独立读取器一致）；再在求值根跑 `goal gate AC-1111 --dry-run --root /home/yale/work/quay-worktrees/goal-GOAL-927`，记录的必须是同一条 criterion 在该根上的读数。
6. 若测量期间在 canonical store 上发现**真的**存在缺 carrier 的 pending 声明 ⇒ 按 AC-1111 的定义为那个声明者立一个 carrier（`goal_ac` 指向声明者）并在本任务体贴其 id；今天实测 `pending=0`，若无发现则把该读数贴出来。
7. 写面：`node packages/quay/bin/quay.js goal write AC-1111 --criterion '<新判据>' --origin '<点名本缺陷>' [--timeout-ms N] --root /data/home/yale/work/quay`，⛔ 不手改 `goals/AC-1111-*.md`；提交主题沿用 store 写面自带的 `goals: AC-1111 field:criterion …`，`git show --stat` 应只有该记录文件。

## AC

- [ ] 读取层不再依赖「值在同一行」：新 criterion 在 canonical store 上自报 `parsed` ≥ **21**，且与独立读取器（`goal list --json` 或等价块式解析）逐条一致——两条读数都贴进任务体
- [ ] 两态可辨（硬规则 3b）：`pending=0` 的 stderr 与「解析到 0 条 / 解析失败」的 stderr 逐字不同，前者带 `parsed=<实测值>`；在 scratch 副本里把全部 supersedes 删掉跑一次，得到的消息不同于今天那条 `no non-superseded AC declares supersedes on an achieved AC`
- [ ] 负臂取假：scratch 副本里「声明者非 achieved/superseded ∧ 目标 achieved ∧ 无 carrier」⇒ exit 1 且 stderr 具名该 AC id
- [ ] 正臂取真：同副本放一个 `status: todo` 且 `goal_ac` 指向该声明者的任务 ⇒ exit 0、stdout `judged` ≥ 1、`executorless` = 0
- [ ] 行内形态不泄漏：副本里声明写成 `supersedes: [AC-XXXX]` 仍被读到（`parsed` 计数不变）
- [ ] 主体未放宽（红线）：`git show <重锚提交>` 的 diff 只含 `criterion` / `origin`（必要时加 `timeoutMs`）两类字段，其余逐字不变；新 criterion 里 pending 的判定仍以目标 `status: achieved` 为准，`superseded` 只出现在声明者的排除条件中（贴 `grep -c` 输出）
- [ ] AC-1064 的闸仍绿：重锚后 `node packages/quay/bin/quay.js goal gate AC-1064 --dry-run --root /data/home/yale/work/quay` exit 0；若新 criterion 会 spawn，则同一次写入已声明 `timeoutMs` 并贴 ≥3 次实测墙钟
- [ ] 生产读数（⛔ 非 fixture）：`goal gate AC-1111 --dry-run --root /home/yale/work/quay-worktrees/goal-GOAL-927` 的 stderr 带 `parsed=21` / `pending=0` 实测值
- [ ] `node packages/quay/bin/quay.js task check gap-ac1111-supersedes-reader-blind-block-yaml --json` 的 `missing` 为 `[]`

## DoD

「判据从读瞎变成可判」必须在**生产载体**上可读：canonical store 与求值根两条根上都跑重锚后的 criterion，自行报出的 `parsed` 计数与独立读取器一致（今天 21），且 `pending=0` 被逐字报成「无主体」而非与「读不到」同形；负臂 / 正臂 / 行内形态三条在 scratch 副本上实跑并贴输出。仅改字符串而 `parsed` 仍为 0、或只在 fixture 上成立、或把主体放宽到「目标已 superseded」让读数变绿 ⇒ 不算完成。若测量发现 canonical store 上真的存在缺 carrier 的 pending 声明，必须点名并为其立 carrier，否则本 DoD 不算达成。

## Touches

- goals/AC-1111-a-declared-replacement-must-have-an-executor-a-non-supersede.md（criterion/origin 重锚，经 `quay goal write` 写面）
- tasks/gap-ac1111-supersedes-reader-blind-block-yaml.md（自身）

注：本任务不改任何 `packages/` / `plugin/` 产品代码路径（判据是记录里的自包含命令），因此没有产品测试文件可列；验收载体就是判据本身加 scratch store 三臂，见 ## Plan 第 4 步。
