---
id: gap-meta-report-failed-run-repair-handoff
title: The failed-run repair handoff must not serve a projection it can no
  longer re-derive
status: needs-human
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`collectReportRepairReading` serves `.quay/reports/report-repair-reading.json` verbatim, and that projection was emitted under codec `compact/v3`; it now reports `repair-not-ready`/`land-repair-revision` for owner revision c23ca3a9, which is already an ancestor of both `develop` and `author` while this tree ships `compact/v7` — so the instruction it hands a human provably cannot change the reading, which the handoff's own `repair-not-ready` note says to check for before landing.

本轮读数（reportRepair.shippedCodecVersion）= `"quay-domain-history-task-codec/compact/v3"`，采于 2027-01-02T14:43:14Z，由 meta-driver 机械采集。
⚠️ 机制词 `report-failed-run-repair-handoff` 命中【已完成】任务：gap-meta-evaluatereportrepairlink.md[done]、gap-meta-readreportrepairreading.md[done]、gap-report-failed-run-obligation-repair-handoff.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

### 归因（查过那三个 done 任务之后）

前两个 done 任务补的是**另一半轴**，且都补对了：

- `gap-report-failed-run-obligation-repair-handoff` 造了这条链（生产者 `--emit`/`--check` + 投影载体 + meta 消费面）。
- `gap-meta-evaluatereportrepairlink` 把 readiness 拆成**两个测量**（ship 的 codec ＋ 声明修复是否已在本树），并使得「修复已在树里」读出 `repair-superseded`/`redeclare-link` 而不是 `land-repair-revision`。
- `gap-meta-readreportrepairreading` 让**消费者**在 `land-repair-revision` 这条指令的**前提**（`ownerRevision` 是否已是 HEAD 祖先）被树满足时，请生产者重算而不是原样端出。

⇒ 漏的是**第三条**：消费者只检查了「修复是否在树里」，**从未检查投影自己声明的 codec 是否还是本树 ship 的 codec**。而投影按定义是**关于一棵树的结论**，树 =（ship 的 codec，含有的修复提交）。codec 这一半移动时，投影就是关于**另一棵树**的结论；只要 instruction 不是 `land-repair-revision`（例如 `awaiting-human`/`rejudge-refused` 这类），旧消费者**没有任何检查**就原样端出，永远。

本轮在**生产载体**上实测（2027-01-02T15:36:21Z）：改前服务 `repair-not-ready`/`land-repair-revision`/`compact/v3`（`readingAt` 2027-01-01T16:02:43Z）；改后同一消费者给出 `repair-superseded`/`redeclare-link`/`compact/v7`，磁盘投影收敛为同一读数。

同一缺陷的**运行面**一半（不属本次代码改动，留给操作）：常驻 meta 锚定进程 pid 16716 起于 16:47（本地），早于消费者修复提交 `b1904134f4`（21:03 本地），所以那之后几轮仍端出 v3 —— 修复要在**重启锚定/driver**后才进内存；上面的载体已经重算过，故「读到的投影」此刻已正确。

## AC
- [x] `node -e 'const fs=require("fs");const P=".quay/reports/report-repair-reading.json";let d=null;try{d=JSON.parse(fs.readFileSync(P,"utf8"))}catch(e){}const m=fs.readFileSync("packages/quay/src/semantic/domain-history/compact-answer.ts","utf8").match(/COMPACT_CODEC_VERSION\s*=\s*"(quay-[^"]+)"/);if(!m){console.error("NOT-EVALUATED: shipped codec constant unreadable");process.exit(3)}const src=m[1];if(d&&d.reading&&d.reading.shippedCodecVersion!==src){console.error("STALE projection served: declares "+d.reading.shippedCodecVersion+", tree ships "+src);process.exit(1)}console.log("fresh: "+src)'` ⇒ A consumer is either served a projection re-derived against the codec this tree actually ships, or is refused with an explicit not-evaluated cause; it is never served `land-repair-revision` for a revision already in the tree. (Criterion verified failing today with exit 1 — served v3 / tree ships v7 — and verified to pass on a matching projection.)
  - 实测（cwd = 生产根 `/data/home/yale/work/quay`，投影已由修好的消费者重算）：exit 0，`fresh: quay-domain-history-task-codec/compact/v7`。
  - 实测（cwd = 任务工作树，无投影载体）：exit 0，同一行 —— 判据在「没有投影」这一态下也不假装验过（`d===null` 只跳过比较）。
  - 取假（同一命令、同一份载体副本，只把 `reading.shippedCodecVersion` 改回 `compact/v3`）：exit 1，`STALE projection served: declares quay-domain-history-task-codec/compact/v3, tree ships quay-domain-history-task-codec/compact/v7`。
  - 不可评估臂（`compact-answer.ts` 里读不出常量）：exit 3，`NOT-EVALUATED: shipped codec constant unreadable`，⛔ 不会被读成 pass。
  - 起点读数（改前，同一条链的机械读数）：`{"state":"repair-not-ready","nextAction":"land-repair-revision","shippedCodecVersion":"…/compact/v3","readingAt":"2027-01-01T16:02:43Z"}`。
  - 复核（2027-01-03，本轮 exited-not-landed 复跑 —— 上轮在 fan-in 处【一个测试都没跑】，原因是 single-flight 拒绝而非红）：四臂在临时树上逐条重跑，读数与上表逐字一致（生产根 exit 0 `fresh: …/compact/v7`；工作树 exit 0 同值；同一载体改回 v3 ⇒ exit 1 且消息逐字相同；常量读不出 ⇒ exit 3）；`--verify-run` ⇒ `classification:"green"`, `mustFix:[]`, `failures:[]`, `baselineAvailable:true`；scoped 门 `--for-task gap-meta-report-failed-run-repair-handoff --allow-thin` ⇒ exit 0（`tests 259 / pass 254 / fail 0 / skipped 5`，5 个 skip 全为 `cab602-carriers-absent`，与既有三臂同款），tmp-root `created=3 reaped=3 leaked=0`。

## DoD
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
  - 见 AC 下实跑四行：pass / 取假 / not-evaluated / 起点读数。
  - 见证者同步扩了一臂（`plugin/test/report-failed-run-repair-handoff.test.mjs`「…whose CODEC this tree no longer ships」）：① **负控制** —— 同一读数只把 codec 改成当前 ship 的值 ⇒ 原样服务（证明绿灯不是「消费者一律重算」）；② tmp 根（无法重算）⇒ `evaluated:false` + `cause` 前缀 `projection-stale-and-unrefreshable: ` 且 `state`/`nextAction` 均清空；③ 真载体夹具 ⇒ 重算后的读数 `shippedCodecVersion` = 本树 ship 的 codec 且磁盘投影收敛。
  - 取假实测（同一测试文件，只把 `driver-runtime.ts` 换回改前）：该臂红，`a projection from another codec must not be served as current: actual true, expected false`；换回改后：绿。
  - scoped 门：`bash scripts/test.sh --for-task gap-meta-report-failed-run-repair-handoff --allow-thin` ⇒ exit 0（254 pass / 0 fail / 5 skipped —— 5 个 skip 是「生产载体不在检出里」按名跳过，与既有三臂同款）；`worker-driver.ts --verify-run` ⇒ `classification:"green"`, `mustFix:[]`。
  - ⚠️ 该臂的 ③ 在本检出里走的是 `t.skip("cab602-carriers-absent")`（真载体不在任务工作树里），① 与 ② 在 skip 之前已执行 —— 即「拒绝旧 codec」这一半在本检出里是真跑的，「重算成功」这一半由生产载体上的实跑（AC 第 1 行）与生产投影收敛共同覆盖。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
  - 修的是**既有消费者的读取契约**（`plugin/scripts/driver-runtime.ts#readReportRepairReading`）：服务前测**两条轴**（投影声明的 codec 是否是本树 ship 的；`land-repair-revision` 的前提是否已被树满足），任一移动就退回唯一生产者 `--emit` 重算。
  - codec **不在读取层重新声明**：由唯一生产者用新增的 `--codec` 探针给出（一行、不碰任何载体、答不出就 exit 3），消费者只比两个字符串 —— 仍是「消费者，不是并列生产者」，`REPORT_REPAIR_STATES` 闭集与两处列表漂移检查一字未动。
  - 真载体上已收敛：生产 `.quay/reports/report-repair-reading.json` 现在是 `repair-superseded`/`redeclare-link`/`compact/v7`，即 `land-repair-revision` 这条无法改变读数的指令在生产上不再出现；后续「按 v7 重新声明 `extra.report_repair_links`」是生产者给出的下一步，属该义务的处置，⛔ 不在本任务范围。
  - 行为面收窄（有意）：探针答不出（如 dist-only 安装缺 `scripts/analysis/`）且载体存在时，读数为 `evaluated:false` + 具名 cause，⛔ 不再原样端出 —— 「无法担保的结论不得当结论端出」是硬规则 3b，不是回归。
  - 复核（2027-01-03）：`driverCodeRoot()` 与既有 `repairRevisionAlreadyInTree` 用的是同一个树基准（本次探针沿用它，未新增第二个「本树」定义）；scoped 选择器解析出 2 个测试文件，含 `plugin/test/report-failed-run-repair-handoff.test.mjs`（它 `import` 自 `../scripts/driver-runtime.ts`，即改动模块确实被选中并被跑）。

## Touches
- `scripts/analysis/report-failed-run-repair-handoff.mjs`
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/report-failed-run-repair-handoff.test.mjs`
- `tasks/gap-meta-report-failed-run-repair-handoff.md`

## ADR-007 暗轴记录

- L_G archguard: cycles=0, maxScc=1, evaluated=true — scope `plugin/scripts`（17 package 节点），读数取于 2027-01-02T15:36:51Z，HEAD bf30404379；本改动只改一个既有模块的读取契约 + 给既有生产者加一个探针子命令，未新增 import 边（新的进程边界不是依赖边）。

## Blocker

**2027-01-02T16:49:49.951Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T16:49:49.928Z reason="another runner is already in flight (state=running, pid=20226); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：9cd53833-82a2-453d-8054-ed56c6a3b094

## Needs-Human

**执行 2027-01-02T16:49:50.285Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：本轮失败已被独立证据确认为**基建事件**（subtype=refused），同一代内的基建重试预算已用尽（第二次已确认基建失败）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙。⛔ 未计入实现重试预算；人的 resolve（needs-human→ready）会开启新一代并恢复整份额度：infra budget: generation=genesis (this task has no needs-human→ready resolve event on the carrier); included=2 attempt(s); verdicts: infra-refused-exempt=2; confirmed-infra=2/1 [refused=2]; excluded-pre-reset=0; duplicate-records=0; remaining=0 — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget
- 失败步/判词：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T16:49:49.928Z reason="another runner is already in flight (state=running, pid=20226); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：9cd53833-82a2-453d-8054-ed56c6a3b094
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-meta-report-failed-run-repair-handoff~wk-prod-anchor~1798907493088-c4fd1f.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-meta-report-failed-run-repair-handoff-wk-prod-anchor.log
