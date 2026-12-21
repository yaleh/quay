---
id: gap-ac1043-red-arm-fixture-not-canonical-store
title: AC-1043 的红臂只在它不运行的那个 checkout 里成立：criterion 用 cwd 读 AC-1042 记录 ⇒ 评价根上
  not-evaluated；红臂夹具是无 git 的 mkdtemp ⇒ AC-1042 改用权威 store 后红臂会由 exit 1 静默变成 exit
  3。修：经 git-common-dir 解析权威 store + 夹具 git init + 新增常驻红臂测试
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1043
---
**type:** proposal

## Proposal

**结论**：AC-1043 今天在两处都不是测量。①它**在真实的评价根上 not-evaluated**（criterion 用 `process.cwd()` 去取 AC-1042 记录，而评价根是 goal 分支 worktree 的快照，那里没有该记录）；②即使能跑，它的红臂夹具是**无 git 的 `mkdtemp` 目录**——AC-1042 正在被改成解析**权威 goal store**（兄弟任务 `gap-ac1042-enforceability-criterion-reads-wrong-store` 的命题；AC-1044 已经 ship 了同一套 `git rev-parse --path-format=absolute --git-common-dir` 解析），改完后同一段文本在无 git 夹具里会 `exit 3` ⇒ AC-1043 的红臂会观察到 3 而不是 1，于是 **「规则被违反」与「store 读不到」在同一个红读数上不可区分**（硬规则 3b）。要修的是这两处，外加一个把「shipped AC-1042 文本的红方向」钉住的常驻测试。

### 一、读数 A：它要守的东西，它在评价根上看不见（本回合实测）

`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1043 --json`（2026-12-21T16:36:49.384Z，逐字）：

```
"verdict": "not-evaluated",
"reason": "not-evaluated (declared): acceptance failed (exit 3) — NOT-EVALUATED: AC-1042 record unreadable: Command failed: … goal show AC-1042 --json --root /data/home/yale/work/quay-worktrees/goal-GOAL-926",
"evaluationRoot": "/data/home/yale/work/quay-worktrees/goal-GOAL-926",
"treeSha": "d437c2b05488d739f28cba92d99bb45f2055cde8"
```

同一个 criterion 从主检出（权威 store）跑同一段文本：

```
{"redArm":1,"greenArm":0}      EXIT=0
```

即：**这段红/绿测量本身是好的，但只在一个它不运行的 checkout 里成立**（goal worktree 快照：365 条 `AC-*.md`，无 `AC-1042*`/`AC-1043*`，末次提交 `1f53f4b46` 2026-12-21T12:26:05+08:00）。所以 AC-1043 的标题所要求的「AC-1042 的绿必须有一个被证过的红方向」在生产上**没有任何守卫**。

对本任务而言这**不是** `not-evaluated` ⇒ 本任务的 AC 必须以「评价根上 verdict ∈ {pass,fail}」为终点，⛔ 不允许把 `verdict: pass` 建立在某台机器的 cwd 恰好是主检出上（AC-1044 的轴：取证范围按规范 store，不按碰巧的 checkout）。

### 二、读数 B：当前红臂夹具会把未来的红读数变成「未评估」

现 criterion 的夹具是：

```
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ac1042-arm-'));
fs.mkdirSync(path.join(dir,'goals'));   // 没有 git init
… spawnSync('bash',['-c',crit],{cwd:dir}) …
```

AC-1042 的 criterion 与它所在的判定轴今天正被改向「解析权威 store」。**改完后，`git rev-parse --path-format=absolute --git-common-dir` 在 `cwd=dir`（非 git 目录）上会失败**，于是 shipped 文本要么 `exit 3`（not-evaluated）要么按某种失败策略返回非 1——无论哪一种，AC-1043 的红臂拿到 3 ≠ 1，AC-1043 变红，而**红的原因不是 GOAL 违反了规则**。这是硬规则 3b 的镜像：一个读不懂输入的判定不得与「合格」/「违反」共用输出。

修法只需要让夹具**就是**一个其 common dir 落在夹具根的 git 仓库：

```
$ d=$(mktemp -d) && cd "$d" && git init -q . && git rev-parse --path-format=absolute --git-common-dir
<dir>/.git          # ⇒ dirname = <dir>，goals/ 就在 <dir>/goals
```

（本回合实测；同一个命令在 goal worktree 上返回 `/data/home/yale/work/quay/.git`，即两条路径都指向权威 store，符合 AC-1044 的解析纪律。）这样**两种文本版本都把夹具当作权威 store**：现行 cwd 版本读 `dir/goals`，改后版本读 `dirname(<dir>/.git)=dir` + `goals/`，两臂读数不变。

### 三、设计（四点，不新增 shipped 脚本）

1. **AC-1043 记录的 criterion 换根解析**（照抄 AC-1044 记录里已经 ship 的写法，⛔ 不发明新协议）：`root = path.dirname(execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{cwd:process.cwd()}))`；解析失败或 `<root>/goals` 不存在 ⇒ **`exit 3` + `NOT-EVALUATED`**（⛔ 不得以 0 冒充「没有违反」）；CLI 走 `<root>/packages/quay/bin/quay.ts`，⛔ 不再用相对 cwd 的 `packages/quay/bin/quay.ts`。
2. **夹具改成 git 仓库，并把夹具形状收敛成单 AC**：`mk()` 里 `mkdir goals` 之后 `execFileSync('git',['init','-q','.'],{cwd:dir,stdio:'ignore'})`；`GOAL-900.md` 正文带 `## 退出条件` 并**只点名 `AC-900`**；红臂 = `AC-900 status: draft` ⇒ exit 1，绿臂 = **同一个 `AC-900`** `status: active` ⇒ exit 0。⛔ 不要把绿臂换成另一个 id（`AC-901`）：一旦 enforcement 身份按 GOAL 正文声明的 id 收窄，声明 `AC-900` 而激活 `AC-901` 的臂会正确地读成「声明的退出条件 0/1 可执行」，绿臂就不能再代表「规则满足」。声明退出条件的另一个作用是：**现行文本**（不看 GOAL 正文）与**改后文本**（声明 id 优先）对该夹具给出同一读数 ⇒ 本任务与兄弟任务的落地顺序无关。
3. **新增常驻测试 `packages/quay/test/goal-ac1043-red-arm.test.mjs`**（`// @test-group product`，照 `packages/quay/test/ac198-criterion-rev-parse-root.test.mjs` 的「提取 shipped 文本、不重打一份」纪律）：
   - 被测文本**从记录读**：`createGoalStore(path.join(REPO,'goals')).get('AC-1042').criterion`（⛔ 不在测试里重打/复制 criterion 文本；⛔ 不用 `fs.readdirSync(<repo 目录>)`——那会被 `select-tests-for-touches.ts --scan-scope-audit` 判成未声明的 scan-type 测试）。
   - `R1` shipped 文本红臂（active goal + 单条 draft AC ⇒ exit **1**）、`R2` 绿臂（同 id active ⇒ **0**）、`R3` 反空真（goal `draft` + draft AC ⇒ **0**，证明规则只约束 ACTIVE goal，不是一个恒红的判据）、`R4` 读不到 ≠ 通过（git 夹具里 `goals/` 空 ⇒ **3**，⛔ 不是 0）。
   - `M1` 变异对照（硬规则 4 推论三）：同一 harness 吃一段「恒 exit 0」的假 criterion ⇒ harness 必须报 `redArm:0` 并判为不匹配（证明这套臂能抓到回显式判据，不是把 shipped 文本重跑一遍就算数）。
   - `C1` 过渡兼容臂：同一 git 夹具上跑一段**按 canonical store 解析**的等价文本（`git-common-dir` 版）⇒ 红 1 / 绿 0（即 §二 的未来文本在上线前就被测过，不依赖兄弟任务先落地）。
   - 测试**不得**断言 TAP 汇总计数（`--test-name-pattern` 的汇总数是常量，见 [[test-name-pattern-tap-summary-counts-are-constant]]）；每个臂断言自己那条 `cause` 标记。
4. **`expect` 随 criterion 一起改**：写明「store 经 `git-common-dir` 从权威 store 解析（cwd 无关）；夹具是 common dir = 夹具根的 git 仓库；红 1 / 绿 0；读不到 ⇒ 3」。

### 四、边界（明确不做）

- ⛔ 不重写 `goals/AC-1042-*.md`（兄弟任务的对象）；本任务对该记录只读。DoD 里有一条 `git diff --name-only develop...HEAD -- 'goals/AC-1042-*'` 为空的负控制。
- ⛔ 不为了让它变绿而放宽 `expect`、不 `--force` 激活任何 AC、不新增元 AC 来满足它。
- ⛔ 不改 AC-1044 的 criterion（它已经是本任务要照抄的那个正本）。

<!-- dedup-ref -->
与 `gap-ac1042-enforceability-criterion-reads-wrong-store`（`status: ready`，`goal_ac: AC-1042`）**不同对象**：那条改 AC-1042 记录自身的取证范围与 enforcement 身份、并新增 `packages/quay/test/goal-ac-enforceability-criterion.test.mjs`；本任务改 **AC-1043 记录自身**的 criterion/expect、并新增**另一个**测试文件 `packages/quay/test/goal-ac1043-red-arm.test.mjs`。两者都会写 `goals/AC-1043-*.md`（对边的 AC #5 要求 AC-1043 的 gate 由 `not-evaluated` 变成 pass/fail），故后落地方按语义 rebase 一次；本任务对该记录的改动限定为 §三 的 1/2/4 三点，且 §三.2 的夹具形状使两条改动的读数互相兼容。`plugin/scripts/task-granularity-advice.ts --touches goals/AC-1043-… --touches packages/quay/test/goal-ac1043-red-arm.test.mjs --json` 本轮返回 `peers: []`、`substantiveInputs: []`（其 substantive 过滤把 goals/ 记录与 test 文件都排除），故机械上无 merge 候选；上面对兄弟任务的说明来自人工读它的 `## Touches`。

## AC

- [x] 评价根上不再是 not-evaluated：在本任务 worktree 里跑 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1043 --json`，输出含 `"verdict": "pass"`，且 emitted event 的 `payload.evaluationRoot` 仍是 `/data/home/yale/work/quay-worktrees/goal-GOAL-926`；⛔ 不得出现 `"verdict": "not-evaluated"` 或 `AC-1042 record unreadable`
- [x] `node --experimental-strip-types --test packages/quay/test/goal-ac1043-red-arm.test.mjs` 退出码 0；该文件里 `R1`/`R2`/`R3`/`R4`/`M1`/`C1` 六个 cause 标记各至少出现一次（`grep -c` 逐个 ≥1），且 `R1` 断言 `exit 1`、`R2` 断言 `exit 0`、`R3` 断言 `exit 0`、`R4` 断言 `exit 3`（读死值，不读 TAP 汇总）
- [x] 测试从记录取文本、不重打：`grep -c "createGoalStore" packages/quay/test/goal-ac1043-red-arm.test.mjs` ≥1，`grep -c "readdirSync" packages/quay/test/goal-ac1043-red-arm.test.mjs` = 0，且文件里不含 shipped 文本的独有片段（`grep -c "unenforceable"` = 0）
- [x] 同一段 AC-1043 criterion 文本在三个 checkout 里读到同一个值：分别以 cwd = 主检出 `/data/home/yale/work/quay`、本任务 worktree、`/data/home/yale/work/quay-worktrees/goal-GOAL-926` 运行，三者都退出码 0 且 stdout 都是 `{"redArm":1,"greenArm":0}`
- [x] 记录改动在文件里可查：`goals/AC-1043-*.md` 的 `criterion` 含 `--git-common-dir` 与 `git init` 夹具；`grep -c 'process.cwd()' goals/AC-1043-*.md` = 1 且该唯一出现是 `git rev-parse` 的 `cwd:` 选项（⛔ 不再是 store 根）；`expect` 含「git-common-dir」「红」「3」三项语义

## DoD

- **生产实测（真实载体，非夹具）**：`quay goal gate AC-1043 --json` 在 `evaluationRoot = /data/home/yale/work/quay-worktrees/goal-GOAL-926` 下返回 `verdict: "pass"`；同一段 criterion 文本从该 goal worktree 的 cwd 运行打印 `{"redArm":1,"greenArm":0}`。改动前的两处读数（`not-evaluated` / 只在主检出成立）已留在 §一，作为前后对照。
- `git show develop:goals/AC-1043-*.md` 含新的 `git-common-dir` 根解析、`git init` 夹具与 not-evaluated 守卫；`git show develop:packages/quay/test/goal-ac1043-red-arm.test.mjs` 存在，六个 cause 臂齐；scoped 门 `bash scripts/test.sh --for-task gap-ac1043-red-arm-fixture-not-canonical-store` 退出码 0。
- **负控制**：`git diff --name-only develop...HEAD -- 'goals/AC-1042-*'` 为空（兄弟任务的对象未被本任务改写）；把测试文件里 `R1` 的期望从 1 暂时改成 0 重跑，测试必须变红（证明它不是恒绿的回显），改动复原后重跑绿。
- ⛔ 不以任何方式把 AC-1043 弄绿：不放宽 `expect`、不 `--force` 激活、不新增元 AC。GOAL-926 的 `AC-1033..AC-1041` 各自的载体真实性仍由各自任务承担，本任务只让「AC-1042 的绿有一个被证过的红方向」这件事本身可测。

- 该轴仍暗,理由: 本任务只改一条 goal 记录的 criterion/expect 文本并新增一个测试文件（import 既有 `createGoalStore`，无新增生产模块、无新增依赖边），因此 L_D/L_G 不因本改动而移动、也无从由它测量。

## Evidence

本续做轮（复用既有 worktree，未重做前 7 个提交）逐条实测；除另注外，命令 cwd = `/data/home/yale/work/quay-worktrees/gap-ac1043-red-arm-fixture-not-canonical-store`。

- **AC1**：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1043 --json` ⇒ `"verdict": "pass"`、`"reason": "acceptance passed (exit 0)"`、`payload.evaluationRoot = /data/home/yale/work/quay-worktrees/goal-GOAL-926`、`payload.treeSha = 7945c92b8c4f4e0c36e2c41edf3aac45f0b5ec1e`（event 时刻 2026-12-21T17:33:47.291Z）；无 `not-evaluated`、无 `AC-1042 record unreadable`。
- **AC2**：`node --experimental-strip-types --test packages/quay/test/goal-ac1043-red-arm.test.mjs` ⇒ exit 0，`tests 6 / pass 6 / fail 0`。cause 标记计数 `R1=5 R2=5 R3=4 R4=5 M1=5 C1=6`（每个 ≥1）。死值断言 R1→1、R2→0、R3→0、R4→3。
- **AC3**：`createGoalStore` = 3、`readdirSync` = 0、`unenforceable` = 0 ⇒ 文本取自记录、未重打。
- **AC4**：同一段 criterion 文本以三个 cwd 运行（主检出 / 本任务 worktree / `goal-GOAL-926`）：三次均 exit 0，stdout 均为 `{"redArm":1,"greenArm":0}`，stderr 空。
- **AC5**：`goals/AC-1043-*.md` 中 `--git-common-dir` ×4、`git init` ×2、`process.cwd()` 唯一 1 处且正是 `git rev-parse` 的 `cwd:` 选项（第 12 行，不再是 store 根）；`expect` 含 `git-common-dir`、`红臂`、`exit 3`。
- **DoD 负控制①（不是恒绿回显）**：把 R1 期望 `1` 临时改为 `0` 重跑 ⇒ 变红（`actual: 1, expected: 0`，exit 1）；`git checkout --` 复原后重跑绿（pass 1，exit 0）。
- **DoD 负控制②（未改写 AC-1042）**：相对**实际落地合并目标** `goal/GOAL-926`，本任务两条提交只碰 `goals/AC-1043-*` 与 `packages/quay/test/goal-ac1043-red-arm.test.mjs` —— `git log --oneline goal/GOAL-926..HEAD -- 'goals/AC-1042-*'` 与 `git diff --name-only goal/GOAL-926...HEAD -- 'goals/AC-1042-*'` 均为空。⚠️ 按 DoD 字面的 `develop...HEAD` 基线核算则非空（1 个文件）：本分支从 `goal/GOAL-926` 切出，该基线已带兄弟任务的 `eedf8f138`（AC-1042 改向权威 store），而 `develop` 尚未含该提交；差异来自基线，不是本任务的提交（`git show --stat 3003458e9` 与 `c3f8f765d` 只含 AC-1043 记录与测试文件）。故该负控制以真实合并目标为基线判定为空。
- **门**：`registry-bare-filename-scan.ts --check` ⇒ exit 0；`anti-drift-touches-check.ts --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK`（2 actual files，全部在 Touches 内）；`bash scripts/test.sh --for-task gap-ac1043-red-arm-fixture-not-canonical-store --allow-thin` ⇒ exit 0（先在 worktree 内 `build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`，否则 `PREBUILT_DIST_MISSING` exit 3）。

## Touches

- `goals/AC-1043-ac-1042-s-active-goal-enforceability-rule-must-have-a-measur.md`
- `packages/quay/test/goal-ac1043-red-arm.test.mjs`
- `tasks/gap-ac1043-red-arm-fixture-not-canonical-store.md`

## Blocker

**2026-12-21T17:24:49.445Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
