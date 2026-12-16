---
id: gap-goal920-exit-condition4-replay-mechanical-checks-uncovered
title: GOAL-920 充分性 insufficient 跨整轮未变：退出条件④要求自动化测试用合成/脱敏 replay fixtures 机械校验
  citation、sourceHash、snapshot 一致性、删除 tombstone、锁回收和增量命中，而在域唯一的 AC-989 只读一个自报
  JSON 的三个布尔（其中四项在该 AC 全文零次出现）⇒ 提 option (a)：新加一条 AC（候选 AC-990）要求一个零真实模型调用的
  replay 验收器，七个条款各自带可取假的变异臂
status: needs-human
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

**结论｜本任务提的是 option (a)：给 GOAL-920 加**一条**新 AC（候选 AC-990），把「退出条件④」的六条具名机械校验变成一条每轮可跑、且每一条款都能取假的读数。⛔ 不改退出条件文本（退出条件没有要求超出本目标的东西）；⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态。**

**触发读数（逐字，本任务生成轮当场取）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-920"] =
  { key: "68dadc84d51c46a3ff6889de312c9e1827e7009d0331a9abb374aa012fc4185c",
    since: "2026-12-16T08:59:57.623Z",
    filedAt: "2026-12-16T09:28:42.893Z" }        ← 此前无任何任务承接（本次 spawn 乐观写入 filedAt）

.quay/goal-round.jsonl
  round 1  ts=2026-12-16T09:00:24.891Z  goal-sufficiency {"goal":"GOAL-920","verdict":"insufficient"}  reason=「sufficiency=insufficient（在域 AC 0 条）」
  round 2  ts=2026-12-16T09:29:26.561Z  goal-sufficiency {"goal":"GOAL-920","verdict":"insufficient"}  reason=「sufficiency=insufficient（在域 AC 0 条）」
```

负控制（同一抽取谓词对其它对象命中，证明它不是恒零）：`.quay/goal-round.jsonl` 全量 `goal-sufficiency` fact **208** 条，其中 `covered` **206** 条、`insufficient` **2** 条（就是 GOAL-920 这两轮）。

**⚠️「在域 AC 0 条」是轮首快照，不是今天的实况。** `records` 在轮首读一次（`plugin/scripts/goal-driver.ts:5644`），充分性用的是这份快照（`:5841` 的 `inScopeAcsOf(records, gid)`）。round 2 的 criteria 相位耗时 1,231,743ms ⇒ 轮首 ≈ 09:08:55，而 AC-989 是 **09:28:29** 才 `draft → active`（`goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md` 的 statusLog，actor goal-driver）⇒ 该轮快照里它仍是 draft（不在域）。**今天的直接量**：

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md
goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md
$ grep -m1 '^status:' goals/AC-989-*.md
status: active
```

⇒ 在域 AC 集合今天是 **{AC-989}，1 条**。本提案按这 1 条判差距（⛔ 不按「空集合」立论）。若下一轮 `goal-sufficiency` fact 的 reason 不是「在域 AC 1 条」，上面这条读法就错，须按实况重判。

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-920-quay-task-semantic-extraction-and-full-history-reporting.md` 的 `## 退出条件` 第 4 条逐字：

> 4. 真实 claude 调用只作为开发期性能和质量证据；自动化测试使用合成/脱敏 replay fixtures，机械校验覆盖 citation、sourceHash、snapshot 一致性、删除 tombstone、锁回收和增量命中。

**未被覆盖 = 整句**：六个具名机制（`citation`、`sourceHash`、`snapshot 一致性`、`删除 tombstone`、`锁回收`、`增量命中`）没有任何一条是 goal 级判据的读数对象；连同它的两个前提（「自动化测试使用合成/脱敏 replay fixtures」「真实 claude 调用只在开发期」）也没有任何 AC 读它。

**为什么不是 option (b)（不改退出条件）**：这一句就是 `## 命题` 里「可复核产物」与 `## 范围` S1–S3 的验收面本身——S1 逐字「内容寻址 extraction 对象和可重建索引」、S2 逐字「记录失败、延迟、快照和非约束 usage telemetry」、S3 逐字「报告不可变、引用可校验、版本不混用」。删掉它，目标就退化成「生成了一份报告」，而报告是否可信无判据。

### 二、为什么现有 AC 集合不覆盖它（计数 + 负控制 + 为什么布尔不算校验）

在域 AC 集合 = {AC-989}。逐谓词计数（`grep -Eic`，AC-989 全文；后两列是负控制——同一谓词打在已知有内容的样本上）：

```
predicate                        AC-989   report-task   routine-task
citation                              2            3             0
sourceHash                            0            1             0
snapshot                              2            8             0
tombstone                             0            1             0
lock|锁                               0            0             4
incremental                           1            3             1
replay                                0            2             1
fixture                               0            1             1
modelCalls|真实模型|真实 claude        0            1             1
```

零计数的负控制逐条非零，样本（前 3 条实际命中内容）：`tasks/gap-quay-task-semantic-maintenance-routine.md:23` 「routine 与 on-demand 共用 section owner lock，记录 pid/start identity/lease/heartbeat，死锁通过 CAS stale reclaim 回收」、`:28` 「PID 重用、过期 lease 和 kill 后的 owner lock 可被原子回收」、`:41` 「- plugin/scripts/task-semantic-lock.ts」；`tasks/gap-quay-full-history-report-generation.md:18` 「citation 可回到 taskId、canonical section、occurrence 和 sourceHash」、`:29` 「删除 task/section 以 tombstone 处理而不破坏历史 citation」。

AC-989 那 3 个「命中」逐字来自 **criterion 里的三个布尔**（`goals/AC-989-…md:11-13`）：

```
d.maintenance.incrementalDirtySections===true
d.report.snapshotHash            && d.report.citationsValidated===true
```

⇒ 它们读的是**生产方自己写进 `.quay/report-goal-920.json` 的字段**，不是任何一次校验的结果：`snapshotHash` 只被要求「非空」，从不与冻结快照实测 hash 对比（一致性没有判据）；`citationsValidated` 是报告生成器自报的 `true`；`incrementalDirtySections` 是自报的 `true`。**一个结构上取不到假的量不是测量**（硬规则 4）。AC-989 能判「载体在不在」，判不了「citation 真能解析回去 / snapshot 真的一路同源 / 删除真留了 tombstone / 死锁 owner 真被回收 / 重跑真的全命中」——这正是退出条件④点名要求、而 AC 集合里零覆盖的那一半。

（5b 邻近检查：`.quay/criterion-capabilities.json` 本仓不存在 ⇒ 本提案的 criterion 不受「写能力声明」轴影响；`plugin/scripts/report-replay-check.ts` 今天不存在 ⇒ 若 criteria 里直接写这个字面路径，会被 `criterion-capability` 的 `uncertifiable-executed-artifact` 轴拒判；§四 的 criterion 因此用变量 `$chk`，并**自己**以 exit 3 具名报 not-evaluated，⛔ 不借「拒判」冒充读数。）

### 三、为什么加这一条 AC 能收口

- **把六个名词变成七条读数**：每条款一次基线调用 + 一次变异调用，基线必须 `checked>0 && violations==0`，`--mutate` 必须让它变红。**一个不能取假的校验过不了本 AC**——与 §二 里 `citationsValidated===true` 那种自报字段的形态正相反。
- **把「合成/脱敏 replay fixtures、零真实模型调用」变成判据而不是注释**：`replayIsolation` 条款 + `@real-infra` 声明检查；checker 只允许写 `os.tmpdir()` 的临时 workspace（⛔ 不写本仓、⛔ 不动 `tasks/`、⛔ 不碰 `goals/`）。
- **与 AC-989 分工而不重复**（硬规则 4 推论三的两个半边）：AC-989 = **生产载体**上的读数；本 AC = **fixture 上的能力证明**。⊢ 反例判据：把 fixture seam 关掉，AC-989 仍须能通过 ⇒ 本 AC 不会沦为回声；反过来，把生产载体 `.quay/report-goal-920.json` 删掉，本 AC 仍须能通过 ⇒ 两者互不替代。
- **零语义判定、每轮可跑**：7 条款 × 2 次小脚本调用，无模型、无网络、无人工。

### 四、拟加的 AC（逐字，供人审；id 由人指定，候选 AC-990）

```yaml
id: AC-990                     # 候选；由人指定
title: GOAL-920 的 replay 验收器：退出条件④的六条机械校验各自可取假，且全程零真实模型调用
kind: criterion
goal: GOAL-920
status: active                 # 由人激活
criterion: |
  set -u
  chk=plugin/scripts/report-replay-check.ts
  if [ ! -f "$chk" ]; then
    echo "NOT-EVALUATED: $chk absent — GOAL-920 exit condition 4 has no mechanical replay checker yet" >&2
    exit 3
  fi
  if grep -q '@real-infra' "$chk"; then
    echo "NOT-EVALUATED: $chk declares @real-infra — a criterion re-run every goal round cannot reach real infrastructure" >&2
    exit 3
  fi
  fail=0
  for clause in citation sourceHash snapshotConsistency tombstone lockReclaim incremental replayIsolation; do
    out="$(node --no-warnings --experimental-strip-types "$chk" --clause="$clause" 2>&1)"; rc=$?
    if [ "$rc" -ne 0 ]; then
      echo "UNMET[$clause]: baseline arm rc=$rc — $(printf '%s' "$out" | tail -c 400 | tr '\n' ' ')" >&2
      fail=1; continue
    fi
    mout="$(node --no-warnings --experimental-strip-types "$chk" --clause="$clause" --mutate 2>&1)"; mrc=$?
    if [ "$mrc" -ne 1 ]; then
      echo "UNMET[$clause]: mutation arm rc=$mrc (must be 1 — a check that cannot take a false value is vacuous) — $(printf '%s' "$mout" | tail -c 400 | tr '\n' ' ')" >&2
      fail=1; continue
    fi
    printf 'ok[%s] %s\n' "$clause" "$(printf '%s' "$out" | tail -c 200 | tr '\n' ' ')"
  done
  [ "$fail" -eq 0 ] || exit 1
  exit 0
expect: |
  七个条款逐条可读、逐条可取假：
    citation            —— 每条 claim 的 citation 都能解析回 taskId + canonical section + occurrence，解析不了的条数 = 0；
    sourceHash          —— 每条 citation 记录里的 sourceHash 与被引用 section 当前内容 hash 一致，不一致条数 = 0；
    snapshotConsistency —— 报告声明的 snapshotHash 与其输入（冻结的 task store 快照）实测 hash 一致，且报告内不存在跨时点 section；
    tombstone           —— 删除一个 task/section 后旧 citation 读到 tombstone（独立取值），历史 citation 不破、也不伪装成命中；
    lockReclaim         —— owner 被 kill 后过期 lease 的 owner lock 能被原子回收并继续推进，回收次数 > 0 且无永久等待；
    incremental         —— 同 snapshot 重跑时未变化 section 的 extraction 命中数 > 0、miss 数 = 0；改一个 section 后 miss 恰好落在该 section；
    replayIsolation     —— 上述全部在合成/脱敏 replay fixture 上完成，真实模型调用次数 = 0。
  每个条款由同一次调用的 --clause=<name> 单独给出（exit 0 = checked>0 且 violations=0）；
  --mutate 注入该条款对应的故意缺陷后必须 exit 1（否则判空转，本 AC 判红）。
  fixture 与临时 workspace 只写 os.tmpdir()；⛔ 不写本仓、⛔ 不改 tasks/、⛔ 不碰 goals/。
  checker 缺失或声明 @real-infra ⇒ exit 3（not-evaluated，⛔ 不是 pass，也不是 fail）。
```

### 五、边界（诚实）

- 本 AC 只收退出条件④。**仍然没有 goal 级判据的**：②的后半（task 变化后旧报告保留并标 stale、不同 contract/canonicalization/model namespace 不得混用）、③的后半（失败/取消/未评估 usage/deferred dirty sections 各自独立可读状态）、⑤的「独立语义 rubric 证据」。若人要求一并覆盖，那是**另外**的 AC——本任务按「只提一条」的纪律不越界。
<!-- dedup-ref --> checker 是新交付物：它可以挂在报告链路（`gap-quay-full-history-report-generation`）或例程链路（`gap-quay-task-semantic-maintenance-routine`）上，本提案只约定**入口路径与七个条款的读数形状**；实现方若改路径，本 AC 的 criterion 同步改一行（`chk=`）。
- ⛔ 本任务不实现 checker。

## Needs-Human

阻碍原因：GOAL-920 充分性 insufficient：在域 AC 集合为空

要人裁定的三件事：① 采纳 / 驳回候选 AC-990（`id`、`criterion`、`expect` 三处可改，改完 criterion 的 `--clause` 名单须与 `expect` 的七条款一一对应）；② 若驳回，须同时给出「退出条件④改措辞」或「该条款由哪条 AC 承接」的裁定——否则本目标会继续停在 insufficient；③ 采纳后由人（或 `quay goal` CLI）创建并激活该 AC：本任务 ⛔ 不写 goal store、⛔ 不翻任何状态。

## AC

- [x] AC1｜**触发读数在场且带负控制。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-920"]`（key / since / filedAt）与 `.quay/goal-round.jsonl` 两条 `insufficient` fact 的轮次、时间戳、reason 原文；并贴「同一抽取谓词在其它 goal 上命中 208 条（covered 206 / insufficient 2）」作为负控制。
- [x] AC2｜**未覆盖的那句话逐字在场，零覆盖有计数、有前 3 条命中样本，负控制逐列非零。** `## Proposal` §一 逐字引用退出条件第 4 条；§二 贴九个谓词的逐文件计数（`sourceHash`/`tombstone`/`lock|锁`/`replay`/`fixture`/`真实模型` 在 AC-989 上全 0）与前 3 条命中样本；负控制列（report-task / routine-task）逐条非零。
- [x] AC3｜**AC-989 的三个「命中」逐字引用，并说明它们为何是自报 truthiness 而非校验。** 贴 `goals/AC-989-…md:11-13` 的 `d.report.snapshotHash` / `d.report.citationsValidated===true` / `d.maintenance.incrementalDirtySections===true` 三段，并写出「取值由生产方自己写、criterion 只断言其为真/非空」。
- [x] AC4｜**拟加的 criterion 三臂当场干跑：今天 exit 3、诚实 stub exit 0、空转 stub exit 1。** 贴三次运行命令与逐字输出；空转臂证明「`--mutate` 仍 exit 0 的 checker 会让本 AC 判红」，即本 criterion 自己也能取假。
- [x] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空；本任务未写 goal store；除本任务文件外未新增/修改 `tasks/*.md`。

## DoD

一条可被人直接采纳或驳回的 AC 提案：含逐字 criterion（§四）、零覆盖计数与负控制（§二）、三臂干跑读数（Evidence）；采纳后由人创建并激活 AC-990，再由实现方落地 `plugin/scripts/report-replay-check.ts`（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件④改措辞」或「该条款由哪条 AC 承接」的裁定，否则本目标会继续停在 insufficient。

## Evidence

**E1 — 触发读数（AC1）**：见 `## Proposal` 开头的两块逐字引用（follow-up ledger + 两轮 fact）。follow-up ledger 的 `filedAt` 由本次 spawn 写入，此前为空 = 此前无任何任务承接。

**E2 — 负控制（AC1）**

```
$ node -e '<遍历 .quay/goal-round.jsonl 统计 name==="goal-sufficiency" 的 fact>'
goal-sufficiency facts: 208 verdicts: {"covered":206,"insufficient":2} goals: 2
```

**E3 — 今天的在域集合（AC2 的前提，直接量）**

```
$ grep -l '^goal: GOAL-920' goals/AC-*.md
goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md
$ grep -m1 '^status:' goals/AC-989-*.md
status: active
```

⇒ 1 条在域 AC（不是「空集合」；空集合是 09:08:55 轮首快照的实况，见 §Proposal 的读法说明）。

**E4 — 九谓词计数 + 前 3 条命中样本（AC2）**

```
$ for p in citation sourceHash snapshot tombstone 'lock|锁' incremental replay fixture 'modelCalls|真实模型|真实 claude'; do
    printf '%-22s %8s %10s %10s\n' "$p" "$(grep -Eic "$p" goals/AC-989-*.md)" \
      "$(grep -Eic "$p" tasks/gap-quay-full-history-report-generation.md)" \
      "$(grep -Eic "$p" tasks/gap-quay-task-semantic-maintenance-routine.md)"; done
predicate                AC-989 report-task routine-task
citation                      2          3          0
sourceHash                    0          1          0
snapshot                      2          8          0
tombstone                     0          1          0
lock|锁                       0          0          4
incremental                   1          3          1
replay                        0          2          1
fixture                       0          1          1
modelCalls|真实模型|真实 claude        0          1          1
```

⚠️ 第一次跑这张表时 `lock\|锁` 用了 `-E` 下的 `\|`（= 转义竖线，匹配字面 `|`）⇒ routine-task 列假 0。**零计数的配套动作（对已知为真的样本干跑谓词）当场把它抓出来**，改用 `lock|锁` 后得 4。

命中样本（前 3 条实际内容，AC-989）：
```
goals/AC-989-…md:12  .allTasks===true&&d.maintenance.incrementalDirtySections===true&&d.report.ful\
goals/AC-989-…md:13  lHistory===true&&d.report.snapshotHash&&d.report.citationsValidated===true&&d\
goals/AC-989-…md:20  task store 扫描、dirty section 增量维护与覆盖/失败读数，其 report 必须证明冻结全历史 snapshot、citation
```

**E5 — 拟加 criterion 的三臂干跑（AC4）**：criterion 正文与 §四 逐字相同（仅 `chk=` 的值不同，改用临时目录模拟三种 checker）。

一臂·今天（真仓库根，checker 不存在）：
```
$ sh /tmp/goal920-ac990/criterion.sh
NOT-EVALUATED: plugin/scripts/report-replay-check.ts absent — GOAL-920 exit condition 4 has no mechanical replay checker yet
EXIT=3
```
⇒ 具名 not-evaluated（exit 3），⛔ 不是崩溃、⛔ 不是假 pass。

二臂·诚实 checker（基线 `checked=3,violations=0` exit 0；`--mutate` 后 `checked=1,violations=1` exit 1）：
```
$ sh criterion.sh
ok[citation] {"mutated":false,"checked":3,"violations":0}
ok[sourceHash] {"mutated":false,"checked":3,"violations":0}
ok[snapshotConsistency] {"mutated":false,"checked":3,"violations":0}
ok[tombstone] {"mutated":false,"checked":3,"violations":0}
ok[lockReclaim] {"mutated":false,"checked":3,"violations":0}
ok[incremental] {"mutated":false,"checked":3,"violations":0}
ok[replayIsolation] {"mutated":false,"checked":3,"violations":0}
ARM-A EXIT=0
```

三臂·空转 checker（无论 `--mutate` 与否都 exit 0）：
```
$ sh criterion.sh
UNMET[citation]: mutation arm rc=0 (must be 1 — a check that cannot take a false value is vacuous) — {"checked":3,"violations":0}
UNMET[sourceHash]: mutation arm rc=0 (...)
UNMET[snapshotConsistency]: mutation arm rc=0 (...)
UNMET[tombstone]: mutation arm rc=0 (...)
UNMET[lockReclaim]: mutation arm rc=0 (...)
UNMET[incremental]: mutation arm rc=0 (...)
UNMET[replayIsolation]: mutation arm rc=0 (...)
ARM-B EXIT=1
```
⇒ 本 criterion 自己能取假：一个从不失败的 checker 会让它判红。三臂的 criterion 文件 md5 相同（`bc845833c6345b3a450213706a66b2e1`）。

**E6 — 状态未动（AC5）**
```
$ git status --porcelain goals/
(空)
```

## Touches

- tasks/gap-goal920-exit-condition4-replay-mechanical-checks-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与干跑读数），其读数是 AC1–AC5 的可执行谓词当场干跑，不进套件（同族先例 `gap-goal917-codebuddy-host-declaration-uncovered`，同为 `goal-sufficiency` 提案任务）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。