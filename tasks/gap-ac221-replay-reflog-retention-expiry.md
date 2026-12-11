---
id: gap-ac221-replay-reflog-retention-expiry
title: AC-221 判据的回放源是【90 天过期缓存】——git gc 剪枝 develop reflog 后 30
  条落地后短路事件永久无法消歧、判据恒红；新增【DAG 存在性下界】臂（永不失效、跑生产同一判定函数 flipAcGateVerdict）并加双源交叉校验
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-221
---
**type:** plan

## Proposal

AC-221 criterion 本轮实测 FAIL，读数 `30 !== 0`。失败信息不是「发现 30 条真复发」，而是 30 条事件**全部判不出**：

```
30 条事件回放不出历史态,无法消歧(硬规则 3b:判不出 ≠ 没复发,fail-closed)：
gap-ac207-...@2026-09-09T14:26:02.187Z(develop 在 2026-09-09T14:26:02.187Z 之前无可读提交); …
```

这**不是生产复发，是判据的回放源过期**。直接量（本轮实跑，可逐条复跑）：

| 量 | 读数 | 来源 |
|---|---|---|
| `git reflog show develop --date=iso \| tail -1` | 最早条目 `b47532452 develop@{2026-09-12 08:43:49 +0000}`（7797 条） | 本检出 |
| `git reflog show refs/remotes/origin/develop` 最早条目 | `2026-09-13 15:30:51 +0000`（3784 条） | 本检出 |
| 今天 | 2026-12-11 ⇒ 2026-09-12 08:43:49 恰是 git 默认 **`gc.reflogExpire` = 90 天**边界 | — |
| `git log develop --reverse` 最早提交 | `2026-07-15T02:28:35+00:00`（**提交对象不随 reflog 过期**） | 本检出 |
| 落地后（≥2026-09-09T11:28:11Z）"AC 未全勾" 短路事件 | **129** 条 | `.quay/worker-outcome.jsonl` |
| 其中早于 reflog 最早条目（不可回放） | **30** 条（2026-09-09T14:26 → 2026-09-12T01:52） | 同上 |
| 其余 99 条（reflog 可回放）中判为真复发 | **0** 条 | 本轮实跑 |

⇒ **结构性缺陷（硬规则 4：恒假读数携带零信息，且与「有复发」同形）**：判据的窗口是「落地后**全部**短路事件」，
而唯一能回答「事件时刻 develop ref 的真值」的源是**90 天过期缓存**。每过一天就有更多事件跨过该边界 ⇒
判据在落地约 90 天后**必然恒红**，与生产是否健康无关；且盲区只增不减（今天 30 条，明天更多）。

这解释了为什么前两次修法都对、却都挡不住这一次：`gap-ac221-replay-anachronistic-develop-ref` 修的是
`--until` 按提交日期过滤**取错 ref**，`gap-ac221-replay-same-second-post-decision-push` 修的是
**同秒错位取到决策之后**的状态——两者都假定「reflog 里有可用的条目」。本次的形态是**源没了**（第三条）。

<!-- dedup-ref -->
机制去重：无在飞重复（`goal_ac: AC-221` 的 3 个任务全部 `done`：上述两条 + `gap-frozen-recheck-lagging-checkout-false-gap-filing`）；
本轮以 `task-granularity-advice.ts --touches <判据文件>` 复核，`peers: []`、`mentions: []`。本条与前两条是**同一机制的第 3 层**，
与它们不重叠；另见 `gap-ac221-replay-same-second-post-decision-push` 文件头已记录的「未证实观察项」（自检③ 两次非原子读的并发竞争，≈7% flake）——⛔ 那是独立观察项，不在本条范围。

**不可恢复性（已查，避免下一个人重试）**——这 30 条的「事件时刻 ref 真值」**永久丢失**：
- 远程 `vhs` 的 clone 不可达（`ssh … Permission denied (publickey,password)`）；
- `origin/develop` 的**本地** reflog 同样被剪到 2026-09-13；
- `.quay/goal-round.jsonl` 对本测试名 **0 命中**（无历史逐事件判定落痕）；
- `fan-in-merge-lock-events.jsonl` 不记录这两类 `task_write by cli` doc 提交的到达，`doc-develop-sync.jsonl` 只记
  `ahead/behind`、不记结果 sha。
⇒ **不得**假装能精确回放这 30 条（硬规则 3b/4c），必须换一个**不依赖该缓存**的判定臂。

**被否决的备选（记录理由，避免重复提出）**：
- `git config gc.reflogExpire never`：只影响**未来**、救不回已剪的 30 条，且 `.git/config` 是 repo-local**不可落地**（换 checkout 即失效）⇒ 不能作修复。
- 新建「逐事件判定账本」载体：救不回丢失窗口；且新 `.quay` 载体要 gitignore + carrier-registry，成本高于收益。
- 生产侧在短路记录里多写一个 develop sha：**方向正确但本条不需要**——DAG 臂已使判据永不失效，按硬规则 12 不凭空加生产机制（留作观察项：若将来 DAG 臂遇到无法判定的样本再议）。

## Plan

新增一个**永不失效**的判定臂（**DAG 存在性下界**），与现有 reflog 精确臂串联；reflog 臂保持原样（窗口内仍可判「复发」）。

**判定臂定义**（任务 X、事件时刻 T）：
1. 取 `git log develop --format=%H %ct -- tasks/X.md`——develop 可达、且**触碰该文件**的全部版本。
   （文件内容只在触碰它的提交上变化 ⇒ 该集合覆盖了历史上出现过的**每一个**版本，硬规则 5 的完备性成立。）
2. 对每个版本跑**生产同一判定函数** `flipAcGateVerdict`（从 `fan-in-ac-completion-gate.ts` 直接 import，
   ⛔ 不重写解析逻辑，硬规则 4c）。取其中 `ok === true` 版本的**最小 committer 时间** `min_ct`。
3. 三态：
   - `min_ct` 不存在 ⇒ 该文件在 develop 历史上**从未全勾** ⇒ **非复发**（任何时刻都不可能是「已全勾却被短路」）；
   - `min_ct > T` ⇒ 全勾态**首次出现在 T 之后**（创建于 T 之后的提交不可能已在 T 时刻的 ref 上）⇒ **非复发**；
   - 否则 ⇒ **判不出**，fail-closed（与 AC 原文「判不出 ≠ 没复发」一致）。
4. **方向性（为什么不会掩盖真复发）**：该臂只能产出「非复发」或「判不出」，**永不产出「复发」**——复发仍由 reflog
   精确臂独占。故它只在**能证明**「T 时刻不可能全勾」时松开 fail-closed，不存在把真复发误判成非复发的路径。
   前提（须写进文件头，与本文件既有的 strict 模式前提同格式）：committer 时间不早于提交的实际创建顺序。

**判据主体改为两臂串联**：reflog 精确臂 → 回放不出则 DAG 下界臂。每条分类结果带**来源标记**
（`reflog` / `dag` / `unclassified`）并进失败信息——仪器故障与生产失败必须可区分（硬规则 3b）。

**跨源校验（本轮实测到的关键教训，硬规则 4c）**：我最初的探针用「AC 段零未勾」的正则近似判定「全勾」，得到
28/30 可判、2 条 indeterminate；换成生产同一函数 `flipAcGateVerdict` 后同 2 条其实只有 **3/6**（正则漏了 DoD 段），
全部 30 条都能判为非复发。⇒ 新臂**必须**用 `flipAcGateVerdict`，且要用「两臂在重叠窗口上结论不矛盾」把这一点钉住。

**控制臂（保证修完仍能取假，硬规则 4）**：
- 复发臂可达（**重新锚定**，durable）：现有正臂依赖 2026-09-07 样本的 reflog（已过期）。改为用**真实且永不失效**的输入
  证明复发臂仍可达：取一条 `fan-in-merge-lock-events.jsonl` 记录的真实 `landedSha`（其 `tasks/<id>.md` 在
  `flipAcGateVerdict` 下 `ok === true`）+ 该记录里的到达 `ts`，断言消歧器在 `T ≥ 到达时刻` 时判 **复发**。
  ⛔ 不用 fixture 造数据（推论三）。
- 下界臂的 fail-closed 正控制：对 2026-09-07 那条已知真复发样本，DAG 臂必须返回 **indeterminate**（其最早全勾版本早于 T），
  证明它不会「源过期 ⇒ 静默判非复发」。
- 保留现有 strict/inclusive 同秒双向对照（仍有效，不动）。

**文件头注释**：更新为「第三次回放方法修复」，写明 90 天边界读数、129/99/30/0 四档条数、为何前两次挡不住、
以及「DAG 臂永不过期；复发臂仍只在 reflog 窗口内可达」这一口径。

## Acceptance Criteria

- [x] AC1 主判据在生产载体上跑绿：`QUAY_GOAL_CRITERION_LIVE=1 node --no-warnings --experimental-strip-types --test plugin/test/goal011-ac-shortcircuit-false-negative-recurrence.test.mjs` 退出码 0、`fail 0`，且主断言 **unclassified = 0 且 recurrences = 0**；输出须打印分母三档条数（落地后事件总数 / reflog 臂分类数 / DAG 臂分类数）——零计数必须伴随分母（硬规则 2）。
- [x] AC2 复发臂仍能取假（durable，不用 fixture）：对一条 `fan-in-merge-lock-events.jsonl` 中记录、`flipAcGateVerdict` 为 `ok===true` 的真实 `landedSha`，在 `T ≥` 其记录到达 `ts` 时断言 `recurrence===true`；同时对该任务在 `T <` 到达时刻断言不判复发。两臂读数（sha / ts / T / verdict）打印进输出。
- [x] AC3 下界臂不会 blanket 判负：对已知真复发样本（`gap-cli-write-surface-lacks-toplevel-fields`@2026-09-07T03:37:36.503Z），DAG 臂返回 `classified:false`（indeterminate），并打印其 `min_ct` 读数。
- [x] AC4 源过期不再变红（本次事故的直接判据）：对每条 aged 事件（ts < reflog 最早条目）同时断言 `developTipAt()===null` 且 `classifyEvent().source==='dag'` 且 `classified===true`；打印 aged 事件条数与来源分布。
- [x] AC5 双源交叉校验：对 reflog 窗口内两臂同时可用的事件，断言不出现「reflog 判复发 ∧ DAG 判非复发」的矛盾；打印重叠事件条数（为 0 时显式报「无重叠样本」并仍算通过）。
- [x] AC6 运行时长不退化：同一命令实测耗时不超过修复前读数 + 50%（修复前本轮实测约 10.6s / `duration_ms 10583`），把前后两个读数贴进 Evidence。
- [x] AC7 默认路径不变：不设 `QUAY_GOAL_CRITERION_LIVE` 时该文件仍 skip 且 exit 0（不拖垮无关任务的 suite——文件头既有约束）。
- [x] AC8 文件头注释按 Plan 末段更新，含 90 天边界、129/99/30/0 条数、第三次修法口径与 committer 时间前提。

## Definition of Done

- 改动落在 `plugin/test/goal011-ac-shortcircuit-false-negative-recurrence.test.mjs`（判据自身），AC1 的命令在**生产载体**（主检出 `.quay/worker-outcome.jsonl` + 真实 `develop`）上实跑通过，命令原文与 `tests/pass/fail` 读数贴进任务体 Evidence 节。
- AC2/AC3/AC4/AC5/AC6 各自的**读数**（sha、时间戳、条数、耗时）逐条贴进 Evidence，而不是写「应当通过」；任一条取不出可比读数即视为未完成（硬规则 4c 两种失败形态都要认：恒假与空转）。
- `scripts/test.sh --for-task <本任务 id>` 的 scoped 门（含静态检查）通过；该门日志按既有惯例重定向到 `/tmp`（`.quay` 内的日志会被 run refresh 删除）。
- 无新增 `.quay` 载体、无生产代码改动（本条只修判据仪器；若执行中发现必须动生产，先停下回报，不得自行扩大范围）。

## Evidence

执行分支 `task/gap-ac221-replay-reflog-retention-expiry`，改动 1 文件（判据自身）。以下每条都是**本轮实跑的读数**。

### AC1 主判据（生产载体：主检出 `.quay/worker-outcome.jsonl` + 真实 `develop`）

```
QUAY_GOAL_CRITERION_LIVE=1 node --no-warnings --experimental-strip-types --test \
  plugin/test/goal011-ac-shortcircuit-false-negative-recurrence.test.mjs
⇒ exit 0
ℹ tests 12 · ℹ pass 12 · ℹ fail 0 · ℹ duration_ms 12006.249508
[主判据分母] 落地后短路事件总数=129；reflog 臂分类=98；dag 臂分类=30；
             时代错置(不可断言)=1；unclassified=0；真复发=0
```

⚠️ **必须与这个 1 条「时代错置」一起读**（本轮实测新发现的**第三轴**，已单独挡住并打印，⛔ 不并入复发、也不并入
unclassified）：`gap-ac349-forwarding-clause-survived-shim-deletion@2026-12-07T06:01:21.896Z`。按**当前**版
`flipAcGateVerdict` 它是「复发」（`develop@be3a8c028` 的 body `status=pass-external checked 6/7`），但它的 AC(g) 以
`…verdict=pass（待外部）。` 结尾，而 `7ed13c1ff` 才把 `isExternalVerificationItem` 从 `/（待外部）\s*$/` 放宽为
`/（待外部）\s*[。.]*\s*$/` ⇒ **同一 body 在旧语义下是 `ok=false`（那次短路是正确判定）**。时间线：
该修到达 `develop` 05:38:52Z / 主检出 05:39:19Z，而当次 driver（anchor）进程 **05:32:16Z** 起、08:05:15Z 才重启
（`.quay/anchor.log` `host pid=1512798`）⇒ 它加载的是改动之前的模块。谓词层证据由新测试实测打印：
`旧谓词=/（待外部）\s*$/ 判「未标注」；当前谓词=/（待外部）\s*[。.]*\s*$/ 判「已标注」`。
⇒ 本条不是生产复发；判据把它记为 `anachrony`（既不断言复发也不断言非复发，硬规则 3b）。

### AC2 复发臂仍能取假（durable，真实 landedSha，非 fixture）

```
[AC2 正臂] task=gap-resource-gate-cpu-limit-override-retire-ordered
           landedSha=fc07463b46605b67f4b1b4c2513c52656e86bde6 到达 ts=2026-12-11T10:59:17Z
           verdict.ok=pass checked=8/8
[AC2 T<  ] T=2026-12-11T10:49:17.000Z source=reflog recurrence=false
           — develop@eff82aae5 的 tasks/…md: status=fail checked 0/8
[AC2 T≥  ] T=2026-12-11T11:00:17.000Z source=reflog recurrence=true
           — develop@fc07463b4 的 tasks/…md: status=pass checked 8/8
```
（候选从 `fan-in-merge-lock-events.jsonl` 最新的 landedSha 往回扫，对每条先验 `flipAcGateVerdict.ok===true`，
再验双向；取第一条两臂都成立的。⛔ 无 fixture。）

### AC3 下界臂不会 blanket 判负（已知真复发样本 ⇒ 判不出）

```
[AC3 下界臂] task=gap-cli-write-surface-lacks-toplevel-fields 事件=2026-09-07T03:37:36.503Z
             versionCount=6 okCount=4 min_ct=2026-09-07T03:32:16.000Z min_ct_sha=74d1f955f
             ⇒ classified=false（dag 臂：最先全勾版本不晚于事件 ⇒ 判不出，fail-closed）
```

### AC4 源过期不再变红（30 条 aged 全部由 dag 臂分类）

```
[AC4] reflog 最早条目=2026-09-12T08:43:49.000Z（unix 1789202629）
      落地后短路事件=129  aged=30  developTipAt()===null 命中=30  来源分布={"dag":30}
```
修复前同一批事件是 30 条 `unclassified`（`30 !== 0`，即本条事故原形）。

### AC5 双源交叉校验

```
[AC5] 窗口内短路事件=99  reflog 臂可用=99（其中判复发=1）  两臂同时可用=82  dag 判不出=17  矛盾=0
```
（重叠样本 82 条 ≠ 0，不是空转；矛盾数 0。窗口内那条"判复发"即上面 AC1 里的时代错置样本，DAG 臂对它
判「判不出」⇒ 不构成矛盾。）

### AC6 运行时长（前后两个读数）

| | 读数 |
|---|---|
| 修复前（同一命令、本轮改代码之前） | `ℹ duration_ms 11097.97675`（任务立案时记的是 10583） |
| 修复后 | `ℹ duration_ms 12006.249508` |
| 比值 | **1.082×**（上限 +50% ⇒ 16647ms，未超） |

DAG 臂的代价被两处抵消/摊薄：整仓库 `git log --full-history --raw -- tasks/` **一次**扫描（4.7s，687 blob
`cat-file --batch` 31ms + 判定 53ms），以及每趟遍历只取**一次** reflog+tip 成对快照（99 次 × 57ms → 1 次）。

### AC7 默认路径不变

```
node --no-warnings --experimental-strip-types --test plugin/test/goal011-…test.mjs   （不设 LIVE 变量）
⇒ exit 0 · ℹ tests 12 · ℹ pass 12 · ℹ fail 0   （7 条 LIVE 门内用例打印 SKIP 后 return，不断言）
```

### AC8 文件头

新增「⚠️ 回放方法第三次修（2026-12-11）」段：90 天边界读数（reflog 最早条目 2026-09-12 08:43:49 / origin 剪到
2026-09-13 / 今天 2026-12-11）、129/99/30/0 四档条数、前两次修法为何挡不住、DAG 臂定义与**方向性**证明、
`committer 时间不早于提交实际创建顺序` 前提、以及第三轴（判定函数语义漂移）的时间线与边界。末行给出本轮
最终分母口径。

### 门 / 校验

- scoped 门：`bash scripts/test.sh --for-task gap-ac221-replay-reflog-retention-expiry --allow-thin` ⇒ **exit 0**
  （日志 `/tmp/ac221-scoped-gate2.log`；首次 exit 3 是 `PREBUILT_DIST_MISSING`，按既有惯例在 worktree 内先跑
  `build-dist.mjs ×2 + sync-vendor.sh --sync-dist` 后重跑）。
- `worker-driver --verify-run` ⇒ `classification: green`、`mustFix: []`（wallMs 40073）。
- `anti-drift-touches-check --merge-target develop` ⇒ `ANTI-DRIFT OK … 1 actual file(s), all within declared Touches`。

## ADR-007 暗轴

该轴仍暗,理由:本条只改判据仪器（plugin/test 下 1 个文件），不新增/移动任何生产模块，生产依赖结构不变，故未重跑 archguard 的 L_D/L_G 读数。

## Touches

- plugin/test/goal011-ac-shortcircuit-false-negative-recurrence.test.mjs
- tasks/gap-ac221-replay-reflog-retention-expiry.md
