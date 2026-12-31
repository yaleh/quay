---
id: gap-goal933-exit-closure-guard-counts-itself
title: GOAL-933「不得全暗」判据把自己算进 live 集 ⇒ 结构上恒绿（五条 AC 全 draft 且载体全不解析的夹具上仍 exit 0
  `judgeable:[AC-1122]`）：换成参数化只读 goal-exit-closure meter（git 派生数据根 / 枚举 live 状态
  / 载体非空 / 判据从 store 读而非折行首行），原子替换 AC-1122 的 criterion 且只许收紧
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  acceptance: bash scripts/test.sh plugin/test/goal-exit-closure.test.mjs && node
    scripts/analysis/goal-exit-closure.mjs --goal GOAL-933 --exclude AC-1122
goal_ac: AC-1122
---
**type:** plan

## Proposal

### 一、触发读数（逐字，均可重跑；数据根 = `/data/home/yale/work/quay`，`git rev-parse --short HEAD` = `c31c54056`，branch `author`）

判据原文取自 `node packages/quay/bin/quay.js goal show AC-1122 --json` 的 `.criterion`（1395 字节），⛔ 不手抄。

1. **它今天 exit 0，读数是六条 AC 全绿**：

```
$ cd /data/home/yale/work/quay && sh <AC-1122.criterion>
{"acs":6,"judgeable":["AC-1117","AC-1118","AC-1119","AC-1120","AC-1121","AC-1122"]}
EXIT=0
```

2. **D1（致命）：它把「自己」算进 live 集 ⇒ 结构上不可能取假。** 夹具 F1 = 复制 `goals/` 后把**其余五条** GOAL-933 AC 的 `status` 全改成 `draft`，且该根下**不存在** `experiments/progress-path-repair/check.mjs`（五条载体全不解析），AC-1122 记录原样：

```
$ cd <F1> && sh <AC-1122.criterion>
{"acs":6,"judgeable":["AC-1122"]}
EXIT=0
```

—— goal 五条退出条件全暗、连载体都不在该根，判据仍报绿；唯一原因是它把自己那一行也放进了 `rows`。

3. **对照（硬规则 4 推论四：若 Y 为假则结果会不同）**：同一夹具，只把 AC-1122 自己的记录改名移走（`DISABLED-AC-1122.md.bak`），其余一字未动：

```
UNMET: all 5 GOAL-933 AC(s) are unjudgeable — … AC-1117[draft,missing experiments/progress-path-repair/check.mjs] | AC-1118[…同…] | … | AC-1121[…]
EXIT=1
```

⇒ 两次读数只差「自我保护的那一行」，红绿翻转。这不是「读到了过期副本」，是判据的谓词把自己算进了被测量的集合。

4. **D2：`status !== "draft"` 把终态当 live。** 夹具 F3b = 五条全 draft、AC-1118 改 `retired`、其载体放一个 **0 字节**文件、AC-1122 记录移走：

```
{"acs":5,"judgeable":["AC-1118"]}
EXIT=0
```

⇒ `superseded` / `retired` / `needs-human` 这些**不是退出条件**的状态被判成「可测量」。

5. **D3：载体臂只有 `fs.existsSync`，且根是 cwd。** 夹具 F4 = AC-1117 `achieved`、其余 draft、AC-1122 移走、载体是 **0 字节**文件：

```
{"acs":5,"judgeable":["AC-1117"]}
EXIT=0
```

—— 一个空文件即可满足「载体在求值根可解析」。另一半：把健康仓库的 cwd 换到没有 `goals/` 的子目录（`/data/home/yale/work/quay/packages`），判据 exit 3 —— 结论随 **cwd 快照**变，而不是随 store 变（`git` 完全不参与，数据根没有派生）。

6. **D4（3b）：判据读的是 raw 文件的 `^criterion:` 首行，而长判据在 `goals/*.md` 里是被 YAML 折行的。** AC-1122 自己的记录：磁盘首行 **61 字节** / store 值 **1395 字节**（`grep -n -A2 '^criterion:'` 可见续行，行尾 `\` 续行折叠）。全库读数（同一根、同一组谓词）：**442 条 AC 里 379 条折行，303 条的「首行载体集」与「store 值载体集」不同** —— 即载体臂对约 69% 的 AC 实际在读一个前缀。判据没有「没读全」这一态 ⇒ 与「未点名任何载体」共用同一个绿。

7. **求值根**：`git worktree list` 无 `goal-GOAL-933`，该 AC 记录无 `branch:` ⇒ 判据 cwd = 主检出。本任务谈的不是「载体不在评据根」（AC-1110 那种），而是**判据把自身算进被测集合 + 载体臂与数据根不牢**。

### 二、缺陷（四条，逐条指向判据的哪一句）

- **W1 自证**：`rows.push({id,status,missing})` 无条件收 AC-1122 自己，而 `live = rows.filter(status!=="draft" && missing.length===0)` ⇒ `live` 恒非空（读数 2/3）。这正是硬规则 4：一个结构上不可能取假的量，不是测量。
- **W2 布尔化**：`r.status !== "draft"` 把「非 draft」当成「可测量」，终态（`superseded`/`retired`/`needs-human`）混入（读数 4）。应**枚举** `active|achieved` 为 live，其余逐条具名。
- **W3 存在性 + cwd**：`!fs.existsSync(p)` 既是存在性检查（0 字节桩可满足），又相对 cwd（不是 git 派生的数据根）（读数 5）。
- **W4 读不全却报合格**：`^criterion:[ \t]*(.*)$` 只取首行，折行判据的载体被截断，且没有独立的「未评估」态（读数 6）。

### 三、交付（三半，必须同一次落地）

**(a) 新增 `scripts/analysis/goal-exit-closure.mjs`** —— 参数化只读 meter：

- 入口：`--goal <GOAL-id>` / `--exclude <AC-id>...`（默认排除本次的守卫 AC 自身）/ `--json`；`--root <dir>` 只作 fixture 注入缝。
- **数据根**：`git rev-parse --path-format=absolute --git-common-dir` 的父目录（拥有 `goals/` 的主检出）；链接工作树自动解析到同一根；非 git cwd ⇒ exit 3。⛔ 不写死宿主路径。
- **判据从 store 读**：`node packages/quay/bin/quay.js goal list --json` 的 stdout（或真 YAML 解析 frontmatter —— 仓根**无** `js-yaml`，行正则不是解析）。⛔ 不用 `^criterion:` 切首行。
- **谓词**：① 每条 AC 记录可解析；② `status ∈ {active, achieved}` 才算 live，其余逐条具名 `not-live:<id>:<status>`；③ `criterion:` 点名的每个含 `/` 的 `.mjs|.cjs|.js|.ts` 路径在数据根**存在且非空**（`empty-carrier:<id>:<path>`）；④ `--exclude` 的 AC 不参与 `live` 判定，但在输出里如实列出 `excluded:[…]`。
- **三态（互斥）**：exit 0 `{"goal":…,"acs":n,"judgeable":[…],"excluded":[…]}`（live 非空）；exit 1 `UNMET: …` 逐条命名并带观测值；exit 3 `NOT-EVALUATED: …`（无 store / 无该 goal / 该 goal 零条 AC / 判据读不全 / 非 git 根）。
- ⛔ **只读**：不跑任何载体自己的判据、不翻 status、不写文件；**不判载体绿不红**（那是各 AC 自己的判据与 goal 正文的事）。

**(b) 新增 `plugin/test/goal-exit-closure.test.mjs`**（`node:test`，同目录既有命名惯例）—— 八个臂：正臂 / 自我计入（读数 2 形状）/ 终态（读数 4）/ 空载体（读数 5）/ 折行判据经 store 读（读数 6）/ 无该 goal（exit 3）/ 非 git 根（exit 3）/ 只读（跑两次后 `git status --porcelain goals/` 不变）。

**(c) 原子替换 AC-1122 的 `criterion:`** 为 `node scripts/analysis/goal-exit-closure.mjs --goal GOAL-933 --exclude AC-1122`，并在同一条记录里声明 `timeoutMs: 240000`（meter spawn `git`，同族判据都声明了 timeout）。

- ⛔ **必须与 (a) 同一次落地**：`packages/quay/src/core/criterion-capability.ts` 的 `uncertifiable-executed-artifact` 拒绝「executed path 不解析」的判据 —— 先换路径会让 AC-1122 变成永久 exit 3（AC-1106..1109 的成因）。
- ⛔ **只许收紧**：替换后的暗集必须是替换前的**超集**，同一夹具取两次读数证明。读数 2/3 那个夹具上：替换前 = `{}`（exit 0），替换后 = `{AC-1117,AC-1118,AC-1119,AC-1120,AC-1121}`（exit 1）。
- 写入经 goal store（`goal_write` / `quay goal`），⛔ 不手改 `goals/*.md`；写完 `goal show AC-1122 --json` 读回。

### 四、与既有任务的分工（按机制，不按症状）

<!-- dedup-ref -->
- `gap-goal932-exit-closure-meter-for-range-blind-criterion`（`todo`，`goal_ac: AC-1113`）是同族**前驱实例**：它为 GOAL-932 写 `scripts/analysis/goal932-exit-closure.mjs`（git 派生数据根 + 区间展开 + 三态）。两者 Touches **不相交**（不同文件名、不同 goal、不同判据）。本任务交付的是**参数化核心**（`--goal` / `--exclude`）；落地后那个前驱任务的 goal-932 谓词应改为对同一模块的薄调用，「⛔ 不造第三份变体」的纪律由此继承。⛔ 本任务不改那个任务一行，只在此登记。粒度仪器读数：`peers: []` / `mentions: []` / `substantiveInputs: ["scripts/analysis/goal-exit-closure.mjs"]` ⇒ **separate**（不同 goal、不同谓词、独立验收）。
- `gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind` 与 `gap-ac1110-achieved-ac-gitignored-carrier-undecidable-at-judging-root` 是**写入手法**先例（用仓内 meter 替换 AC 内联判据 / 数据根由 git 派生）：复用其脚手架，⛔ 不复制其谓词。
- 九条 `gap-progress-path-*`（`goal_ac: AC-1117..AC-1121`）**拥有** `experiments/progress-path-repair/check.mjs` 与那五条 AC 的判据。本任务 ⛔ 不实现它们、⛔ 不改它们的判据、⛔ 不造桩；只把它当作「载体是否可解析」的被观测对象。

### 五、边界（⛔ 本任务不做）

- ⛔ 不写任何 AC / GOAL 的 `status`；⛔ 不改 GOAL-933 正文；⛔ 不新增或退役 AC。
- ⛔ 不判「载体自己的判据绿不绿」—— 只判「载体在数据根可解析且非空」。
- ⛔ 不做全库 303 条折行判据的整改（读数 6 只用来证明「判据必须从 store 读」）；那是另案。
- ⛔ 不为让任何谓词变绿而造载体/桩文件（空文件、占位 mjs 一律禁止）。
- ⛔ 不在测试或 fan-in 里嵌 build。

## Plan

1. **起点读数**：逐字跑旧判据（exit 0 / 六条），再在四个夹具上各跑一次（读数 2/4/5 + 对照 3），贴 `git rev-parse HEAD`。
2. **写 meter**：git 派生数据根 → 从 store 读判据 → 枚举 live 状态 → 载体非空 + 自身排除 → 三态输出。
3. **写测试**八臂。
4. **只读自证**：meter 连跑两次，`git status --porcelain goals/ tasks/` 前后逐字相同。
5. **收紧读数**：同一夹具取「替换前 / 替换后」两次，证明暗集是超集。
6. **原子替换**：meter 与其测试先落；随后经 goal store 写 AC-1122 的 `criterion:` + `timeoutMs`，读回。
7. **求值根读数**：主检出与一个链接工作树各跑一次，证明数据根解析到 canonical store 而不是 cwd 快照。

## AC

- [ ] `node scripts/analysis/goal-exit-closure.mjs --goal GOAL-933 --exclude AC-1122` 在主检出 exit 0，`judgeable` 含 AC-1117..AC-1121 五条且**不含** AC-1122，`excluded:["AC-1122"]` 另行列出
- [ ] 暗夹具（其余五条全 draft + 载体不在该根）：新判据 exit 1 且逐条命名 `not-live:`/`absent-carrier:`；旧判据在同一夹具 exit 0 且 `judgeable:["AC-1122"]` —— 两次读数贴进交付
- [ ] 终态臂：`retired` / `superseded` / `needs-human` 三个夹具各 exit 1 且具名状态值（旧判据对同臂 exit 0，贴读数）
- [ ] 载体臂：0 字节载体夹具 exit 1（`empty-carrier:<id>:<path>`）；同臂换成非空文件后 exit 0
- [ ] store 读取臂：一条 `criterion:` 折行、载体只出现在续行的记录，meter 报 `absent-carrier:`（⛔ 不是「未点名载体」判绿）
- [ ] 不可评估臂：非 git 根 / 无 `goals` / 该 goal 零条 AC 三个臂各 exit 3，且与 exit 1、exit 0 互斥
- [ ] `bash scripts/test.sh plugin/test/goal-exit-closure.test.mjs` exit 0，输出显示 ≥8 个臂全过
- [ ] `node packages/quay/bin/quay.js goal show AC-1122 --json` 的 `.criterion` 逐字等于新 meter 命令、记录带 `timeoutMs`、不再含 `node -e`（读回贴进交付）
- [ ] 只读自证：meter 连跑两次后 `git status --porcelain goals/ tasks/` 与跑前逐字相同

## DoD

真实落地（DIR-026 Reading A）：AC-1122 记录里的判据**就是**那条 meter 命令（经 goal store 写入并读回），它在真实数据根给出正确读数、在四个缺陷夹具上给出正确的红/绿翻转；meter 与其测试在套件里；⛔ 无 0 字节桩、⛔ 无手改 `goals/*.md`、⛔ 无任何 status 写入。合入不等于完成：判据在 store 里有一个命令**不等于**它是一条测量 —— 真实根与夹具两处读数都要贴。

## Touches

- scripts/analysis/goal-exit-closure.mjs
- plugin/test/goal-exit-closure.test.mjs
- goals/AC-1122-goal-933-不得全暗-该-active-goal-至少一条-ac-必须已离开-draft-且其判据点名的仓库载体在.md
- tasks/gap-goal933-exit-closure-guard-counts-itself.md
