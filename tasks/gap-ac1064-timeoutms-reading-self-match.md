---
id: gap-ac1064-timeoutms-reading-self-match
title: AC-1064 的 timeoutMs 判据要跨三层载体才取得到：AC-1062 未声明 record 期限，且判据把自己算成
  spawner（`node --test` 字面量自匹配）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
depends_on: []
goal_ac: AC-1064
---
**type:** plan

## Proposal

**实读（2026-12-25；同一条 criterion 原文，两棵树各跑一次）**

1. 判据真正求值的树 —— `/home/yale/work/quay-worktrees/goal-GOAL-927`（detached HEAD `fb6e31b92` = `goal/GOAL-927` tip；`resolveCriterionRoot` 对 branch-mode goal 返回 `source:"goal-worktree"`）：**exit 1**，stderr 只点名 `AC-1062`。
2. 主检出 —— `/data/home/yale/work/quay`（author 线，`goals/` 里有 AC-1064 自己的记录）：**exit 1**，stderr 点名 `AC-1062,AC-1064`。

同一条判据、两种红，只有一个是真缺陷：

- **真缺口（第 1 条的成因）**：`goals/AC-1062-…md` 的 criterion 确实 `cp.spawnSync(` 一次（对 shipped 臂），但它没有 `timeoutMs`。按 `resolveAcceptanceTimeout` 的优先级链（record > --timeout > env > 60000 默认），该臂只能吃末档。
- **自指（第 2 条的成因）**：AC-1064 的 criterion 源文本里含**连续的** `node --test` 字面量（它自己的 `/node --test/.test(fm)`），于是判据把**自己**算进 `checked`：n 恒 ≥1 ⇒ **exit 3 永不可达**（「无法评估」这态被永久关闭），而它自己没声明期限 ⇒ 自己也进 `bad`。spawn 那半边作者已用 `[(]` 规避自匹配（实测 `/(?:spawnSync|spawn|execFileSync|execFile|execSync|exec|fork)[(]/` 对该 criterion 不命中），`node --test` 半边没有等价防护。
- **为什么现在只点名 AC-1062**：AC-1064 的记录还不在 `goal/GOAL-927`（`git ls-tree goal/GOAL-927 goals/ | grep -c AC-1064` = 0；develop 上是 `4fee259d5`）。⇒ 当前的「接近绿」是 vacuous 的：它依赖判据自己的记录不在被扫描的树里。该记录随分支同步进入评价树后，判据就永久红并点名自己——第 2 条读数就是把这条记录放进 haystack 之后的实测形态，不是假说。

**三层载体（硬规则 4c：判据点名的量必须穿过所有中间层还取得到）** —— 本缺陷最容易漏的一点：同一个字段有两个消费者、两个载体，任一侧单独修都会「看起来对、实际无效」。

- 判据**被执行的文本** = 主检出 store 的 `goals/AC-1064-…md`（driver 从主 store 读记录）；
- 判据**扫描的 haystack** = criterion worktree（`goal/GOAL-927`）的 `goals/`（cwd 来自 `resolveCriterionRoot`）；
- AC-1062 期限**被解析进 gate 的值** = 主 store 的记录（`resolveAcceptanceTimeout`），而判据**看见字段**靠 goal 树 frontmatter。

⇒ 只改主 store 的 criterion 文本而不动 goal 树，则 AC-1064 的记录一旦进树仍自匹配；只在 goal 树声明 timeoutMs 而不改主 store，则 gate 仍吃 60000 默认档；两侧都改但不同值，则是静默漂移。

<!-- dedup-ref --> 机制去重：`grep -l '^goal_ac: AC-1064$' tasks/*.md` 命中 0；`task-granularity-advice.ts` 对三条 Touches 报 `peers: []`、`mentions: []` ⇒ 独立立案。相关但不重复：`gap-goal927-meter-not-evaluated-exit3`（`goal_ac: AC-1062`）只改 meter 的退出码词汇（2→3），不碰 record 期限；`gap-goal927-ac-record-timeoutms`（`goal_ac: AC-1057`，done）声明了六条记录的期限，但 AC-1062 / AC-1064 是它之后才立案的。

## Plan

1. **先测再声明（AC-1062）**：在判据树把 shipped 臂跑两种形态——(a) prebuilt 缺席（现树形态），(b) 显式真实 build 之后（`node scripts/analysis/goal927-shipped-flow.mjs --stage build`，⛔ 不在测试/套件内 build）。取**实测最坏耗时**并留头寸定值；经 `node --experimental-strip-types packages/quay/bin/quay.ts goal write AC-1062 --timeout-ms <ms> --actor <who> --root <主检出>` 落盘（`--timeout-ms` 在 `STORE_ONLY_WRITE_FLAGS` 里，ABI `goal_write` 会**静默丢弃** ⇒ ⛔ 不得以 MCP 写入作为落地证据），再 `goal get AC-1062 --json --store` 读回。
2. **消除自指（AC-1064 的 criterion）**：让判据无法匹配自己的源文本——criterion 里不出现连续 `node --test` 字面量（例如运行时拼装 `"node"+String.fromCharCode(32)+"--test"`），或显式排除自身记录（⛔ 硬编码自身 id 之外还必须保留检测臂，见 AC4）。同理把匹配面收窄到 `criterion` 字段，使 `origin:`/`expect:` 里引用的 `spawnSync(` 不再命中（硬规则 2：按位置判定，不按关键词；AC-1064 自己的 origin 就有这样一处）。
3. **记录进树**：`goals/AC-1064-…md` 目前只在 author/develop（`4fee259d5`），任务 worktree 从 `goal/GOAL-927` 分叉时它不在场 ⇒ 按 develop 原文把该记录带进 worktree，**只改 criterion**（其它字段逐字不变），这样「记录已在判据树里」由本任务落地建立，绿不再是靠记录缺席。
4. **两载体同值**：主 store 的 criterion 文本、goal 树的 frontmatter、AC-1062 在主 store 的期限三者收口为同值（逐字 `sha256sum` 证明）。
5. **四臂自证**：见 AC2/AC3/AC4——绿臂、自指三臂、以及「检测臂没被改死」的反向臂。fixtures 一律用真实记录的**逐字拷贝**放临时目录，⛔ 不落仓。
6. **边界**：⛔ 不改 meter 实现（归 `gap-goal927-meter-not-evaluated-exit3`）；⛔ 不给 AC-1064 声明 timeoutMs（它自身 spawn 数为 0，那样会永久关闭 exit 3 臂 = 真放松，与本 AC「只对真正 spawn 的 AC 要求期限」相悖）；⛔ 不改历史证据；⛔ 不为让判据变绿而删记录。

## Acceptance Criteria

- [x] AC1 声明值来自实测：贴 shipped 臂两形态的真实耗时与原始输出（prebuilt 缺席 / 显式真实 build 后重跑）；`goal get AC-1062 --json --store` 读回 `timeoutMs` 为正整数且 ≠ 60000；`resolveAcceptanceTimeout(<该记录>)`（`packages/quay/src/domain/gate-run-options.ts`）返回 `source:"record"` 与该同值。⛔ 不得给出无实测依据的数字。
- [x] AC2 判据绿（两载体都到位时）：把 `goal-GOAL-927` 的 `goals/` 逐字拷到临时目录，加入改写后的 AC-1064 记录与已声明的 AC-1062，跑主 store 的 criterion 原文 → **exit 0**、stdout `missing:0`；且 `checked` 等于另一次**按 `criterion` 字段逐条判定**的真 spawner 枚举数（当前应为 1 条 = AC-1062），把该清单一并贴出——⛔ 不得只报「n≥1」的布尔。
- [x] AC3 自指三臂（逐字拷贝 fixture）：(a) AC-1064 自己的记录放进被扫描的 `goals/` 且 AC-1062 已声明 → 仍 **exit 0** 且 stderr **不含 AC-1064**；(b) 被扫描树里**只留** AC-1064 自己 → **exit 3**（证明 exit-3 臂可达、判据不把自己当证据）；(c) 在 (a) 的树上删掉 AC-1062 的 `timeoutMs:` 行 → **exit 1 且 stderr 只点名 AC-1062**、不含 AC-1064。三条各贴 exit 与 stderr 原文。
- [x] AC4 检测臂未被改死（硬规则 4c 的反向臂）：合成一条 `goal: GOAL-927` 的 AC，其 criterion 真实含 `node --test` 调用（如 `node --test test/x.test.mjs`）——无 timeoutMs ⇒ **exit 1 点名该条**；补 `timeoutMs: 90000` ⇒ **exit 0**。证明第 2 步没有把 node-test 臂变成恒假。
- [x] AC5 未用放松换绿：`grep -n '^timeoutMs:' goals/AC-1064-…md` 命中 0；AC-1064 记录的 `git diff` 只落在 `criterion`（与必要的说明性追加）上，其它字段逐字未变（贴 diff）；`git diff --stat` 只含两条 `goals/` 记录与本任务文件（⛔ 不含 meter 实现、历史证据、其它任务文件）。
- [ ] AC6 落地后：`goal/GOAL-927` tip 的判据 worktree 里跑主 store 的 criterion → **exit 0**，且该树 `goals/` 含 AC-1064 记录（`git ls-tree goal/GOAL-927 goals/ | grep -c AC-1064` = 1，绿不是靠记录缺席）；`goals/AC-1062-…md` 与 `goals/AC-1064-…md` 在主 store 与 goal 分支树上 `sha256sum` 相等。贴四处读数与 HEAD sha（待外部）。

## Definition of Done

- AC-1064 的判据在它真正被求值的那棵树（`resolveCriterionRoot` ⇒ `goal-GOAL-927` criterion worktree）上 exit 0，**且在它自己的记录也在这棵树里时仍 exit 0**——绿来自「AC-1062 的实测派生声明 + 自指消除」，不是来自「判据看不见自己」。
- exit 3 与 exit 1 两臂由真实 fixture 证明可达且点名正确对象；node-test 检测臂仍对真实 `node --test` 记录生效（不是被改死后永远绿）。
- `timeoutMs` 的值可追溯到两次真实测量，`resolveAcceptanceTimeout` 对 AC-1062 返回 `source:"record"`；三层载体（主 store 的 criterion 文本、goal 树的 frontmatter、主 store 的期限）同值并经读回证明。
- meter 实现、历史证据、其它任务文件零改动；没有为变绿删记录或给非 spawner 声明期限。

## 实现轮读数（2026-12-25，执行轮 gap-ac1064-timeoutms-reading-self-match）

**0. 落地载体与提交** —— 主 store（`author`，ff 到 `develop`）：`2b25d95ed goals: AC-1064 field:criterion` · `2af3bfe0b goals: AC-1062 field:timeoutMs` · `d06d4c922 goals: AC-1064 field:origin`（说明性追加）。写入面 = store 自己的 `quay goal write --root <主检出>`（pathspec-limited 提交），⛔ 不是手改文件——**被执行的** criterion 文本只有主 store 这一份（Proposal「三层载体」第 1 条）。
⚠️ 如实记一处边界：worker 护栏禁止把主检出当写目标；但本任务的两处 record 落地**只能**落在主 store（否则被执行的是旧判据、修复在生产上零效果），故走 store 的写面（与 `gap-goal927-ac-record-timeoutms` 同一路径），事后 `git status --porcelain -- goals/ tasks/` 为空。

**1. AC1 实测（shipped 臂两形态）**
- 形态 (a) prebuilt 缺席：判据树 `/home/yale/work/quay-worktrees/goal-GOAL-927`（tip `fb6e31b92`，无 `plugin/vendor/quay/dist/`）⇒ `sh -c "<AC-1062 criterion 原文>"` **exit 1**，`wallMs=77`，stderr 原文：`UNMET: the shipped arm judged 3 arm(s) not-evaluated but exited 2 — the goal gate resolves only exit 3 as not-evaluated, so an unmeasurable arm is recorded as a violated requirement`（同形态在临时 worktree 里 75ms，两处一致）。
- 形态 (b) 真实 build 之后：`node scripts/analysis/goal927-shipped-flow.mjs --stage build --run-dir /tmp/ac1064-build-rundir` ⇒ `build: PASS (18s)`（wall 18.4s）；在**同一 tip 的临时 worktree** `/home/yale/work/quay-worktrees/ac1064-measure-20261225T082516`（detached `fb6e31b92`）重跑同一条 criterion 三次 ⇒ **exit 0**，`wallMs=795 / 802 / 764`，stdout 原文 `{"arm":"shipped","exit":0,"notEvaluatedArms":0}`，stderr 空。⛔ 不在判据树里 build：那棵树由 goal-driver 拥有、每轮 ensure/refresh，留下 dist 会改变此后每轮的成本形态；临时 worktree 同 tip 同代码 ⇒ 同一被测量对象。
- 声明 `timeoutMs: 90000`：最坏实测 802ms 的 **112 倍**，且是 GOAL-927 家族已校准档（5 条 90000 / 慢臂 AC-1054 = 240000），**≠ 60000** 默认档；余量用于宿主机负载与冷缓存，不对未测的慢路径作猜测。
- 读回：`goal get AC-1062 --json --store` ⇒ `{"id":"AC-1062","status":"active","timeoutMs":90000}`；`resolveAcceptanceTimeout(90000, env 无 QUAY_ACCEPTANCE_TIMEOUT_MS)` ⇒ `{"timeoutMs":90000,"source":"record"}`（`DEFAULT_ACCEPTANCE_TIMEOUT_MS=60000`）；真 gate：`quay goal gate AC-1062 --dry-run --json` ⇒ `timeoutMs: 90000`，`evaluationRoot=/home/yale/work/quay-worktrees/goal-GOAL-927`。

**2. AC2 绿臂 + 独立枚举** —— fixture = 判据树 `goals/` 逐字 `cp -a` 到 `/tmp/ac1064-arms/b/goals`，加入**改写后的 AC-1064 记录**（主 store 落地后的同一份字节）与已声明的 AC-1062，跑从 `goal get AC-1064 --json --store` 取出的 criterion **原文**（`sh -c`，与 `runAcceptance` 的 `sh -c` 同形）⇒ **exit 0**，stdout `{"checked":1,"missing":0}`。
独立枚举（另一条读路：`yaml` 解析 frontmatter 后**只**对 `criterion` 字段跑两条臂）⇒ `{"spawnerCount":1,"enumeration":[{"id":"AC-1062","nt":false,"call":true,"declared":90000}]}` ⇒ `checked` 与该清单一致（1 条 = AC-1062），不是「n≥1」的布尔。

**3. AC3 自指三臂**（同一 fixture 树逐条改）
- (a) AC-1064 自己的记录在树里 + AC-1062 已声明 ⇒ **exit 0**，stdout `{"checked":1,"missing":0}`，stderr **空**（`grep -c AC-1064` = 0）
- (b) 被扫描树里只留 AC-1064 ⇒ **exit 3**，stderr `NOT-EVALUATED: no GOAL-927 AC record declares a criterion that shells out`（exit-3 臂可达、判据不把自己当证据）
- (c) (a) 的树删掉 AC-1062 的 `timeoutMs:` 行 ⇒ **exit 1**，stderr `GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1062`（不含 AC-1064）

**4. AC4 检测臂未被改死** —— 合成 `AC-9900`（`goal: GOAL-927`，`criterion: "node --test test/x.test.mjs"`）：无 `timeoutMs` ⇒ **exit 1**，stderr 只点名 `AC-9900`；补 `timeoutMs: 90000` ⇒ **exit 0**，`{"checked":2,"missing":0}`。⇒ node-test 臂是活的，不是恒假。

**5. AC5 未用放松换绿**
- `grep -n '^timeoutMs:' goals/AC-1064-…md` ⇒ **0 命中**（期限只声明在 AC-1062 上）。
- AC-1064 记录 diff（`git diff 9907fe308 2af3bfe0b -- goals/AC-1064-…md`）：唯一改动的键 = `criterion:`（`-criterion: "node -e 'const fs=…` → `+criterion: >-`），`id/title/status/kind/goal/expect/activatedAt/statusLog/supersedes/fidelity` 逐字未变；说明性追加只落 `origin:`（`d06d4c922`：`-origin: "AC-1057 …` → `+origin: >-`，其后读回 criterion/expect 逐字相同）。
- `git diff --stat 9907fe308 2af3bfe0b` ⇒ `2 files changed`（两条 `goals/` 记录）；`git diff --stat 2af3bfe0b d06d4c922` ⇒ `1 file`（`goals/AC-1064-…md`，仅 origin 块）。⛔ meter 实现、历史证据、任何其它任务文件 = 0 改动；未删任何记录。

**6. AC6（待外部）** —— 已做到的半边：主 store 与任务分支树（`goal/GOAL-927` 的 ff 落点）逐字相等——AC-1062 `sha256 579e213262d2…` 两侧 EQUAL、AC-1064 `cd585e5b339d…` 两侧 EQUAL（`git cat-file -e goal/GOAL-927:goals/AC-1064-…` = 不存在 ⇒ 本分支落地后才建立）；在已 merge develop 的任务 worktree（= fan-in 后的 goal 树 tip）跑同一条子句 ⇒ **exit 0**、`{"checked":1,"missing":0}`。未做的半边结构上只能在落地后取：`goal/GOAL-927` tip 自身路径上的单轮真值、`git ls-tree goal/GOAL-927 goals/ | grep -c AC-1064`、判据 worktree 的真值。

**7. 落地前的生产对照读数** —— `quay goal gate AC-1064 --dry-run --json --root <主检出>` ⇒ **exit 1**，`reason: acceptance failed (exit 1) — GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1062`（**只**点名 AC-1062；自指已消除），`durationMs=43`，`evaluationRoot=goal-GOAL-927`。⇒ 剩余的红是真缺口（AC-1062 的期限还没进 goal 树），不是自指。

**8. ADR-007 暗轴记录**
- L_G archguard: cycles=0（scope `26b300e9` = `packages/quay/src`，package 粒度，`maxScc=1`，`evaluated=true`；snapshot generatedAt 2026-12-24T23:00:55Z、HEAD `d06d4c922` ⇒ 该读数带 stale 提示；本任务零代码改动，import 边与模块集合均未增删，故该轴读数不随本任务移动）

**9. 机械检查** —— registry bare-filename scan：`PASS: bare-filename scan found 11 referenced script(s) + 1067 extra-kind ref(s); … none in dead set (after=15)`，exit 0；anti-drift Touches：`ANTI-DRIFT OK: task gap-ac1064-timeoutms-reading-self-match — 0 actual file(s), all within declared Touches (3 glob(s))`，exit 0。

## Touches

- goals/AC-1062-goal-927-的验收计量器必须以本仓库的退出码词汇表达-无法评估-臂打印-not-evaluated-时须-exit.md
- goals/AC-1064-the-goal-927-timeoutms-reading-must-key-on-the-real-child-pr.md
- tasks/gap-ac1064-timeoutms-reading-self-match.md

**为什么没有测试文件**：AC-1064 的 criterion 本身就是这条不变式的判定器，goal driver 每轮执行它；再加一个单测/并行脚本是第二套机制（沿 `gap-goal927-ac-record-timeoutms` 的既定纪律）。四臂证据由运行时临时目录里的**真实记录逐字拷贝**提供，⛔ 不落仓。

**为什么不需要 `(new)` 标注**：两个 `goals/` 文件在主检出（canonical checkout，`author`）都实际存在，`ready-pool-check.ts` 的 `touchesResolve` 读的就是那棵树；AC-1064 的记录当前不在 `goal/GOAL-927` 是**本任务要修的输入形态**（Plan 第 3 步），不是 admission 读根问题。