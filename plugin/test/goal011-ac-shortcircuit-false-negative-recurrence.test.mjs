// @test-group engine
// goal011-ac-shortcircuit-false-negative-recurrence.test.mjs — GOAL-011 退出条件③（AC-221）：
// 「2026-09-07 已实证的那类事故（ABI 勾满 AC，worktree 副本看不到，exited-not-landed 重派）在实现
// 落地后的窗口内实测发生次数为 0」。
//
// 读的是生产载体本身（.quay/worker-outcome.jsonl，经 mainCheckoutRoot() 定位）——⛔ 不用 fixture
// 冒充生产（硬规则「推论三」：只能被 fixture 满足的判据不是测量）。窗口下界同 AC-220：
// gap-store-commit-propagation-field-aware 落地提交 bdbdb368d（2026-09-09T11:28:11Z）。
//
// 重写版（人 2026-09-09 反馈「现有 AC 牵扯的因素太多」）：原版无法从 failure_reason 文本本身区分
// 「假阴性复发」与「worker 真没做完的正常拦截」，只能把两种情形都判 fail、要求人工逐条核对——这正是
// 需要拆掉的confound。新版自动消歧：对每一条落地后的 "AC 未全勾" 短路事件，用 git 历史回放 develop
// 分支在该事件时间戳当刻的 tasks/<id>.md blob，跑【与生产同一个判定函数】
// （flipAcGateVerdict，从 fan-in-ac-completion-gate.ts 直接 import，⛔ 不重新实现一遍解析逻辑——
// 硬规则 4c：判据引用的量必须是判定函数本身，不是另一套可能漂移的复刻）：
//   develop 历史态在该时刻已全勾  ⇒ 真·假阴性复发（本 AC 要防的事故）——判定失败，报具体任务+时间戳
//   develop 历史态在该时刻仍未全勾 ⇒ 真阴性（worker 真没做完）——不计入违规，不需要人工介入
// 唯一没有回放的是 worktree 侧（task/<id> 分支通常在 fan-in 后被清理，无法回放历史态）——但
// 2026-09-07 原始事故的形状恰恰是「develop 已全勾、worktree 陈旧」，回放 develop 侧已经直接覆盖
// 这个具体失败模式。
//
// 三态处理：node:test 退出码是唯一信号通道；样本不足/自动消歧发现真复发都 fail-closed。
//
// ⚠️ 回放方法已修（2026-09-18，gap-ac221-replay-anachronistic-develop-ref）：**「develop 在事件时刻
// 的历史态」一度是用 `git log develop --until=<ts> -1` 重放的，那是【时代错置】**——`--until` 对
// **当前 DAG** 按**提交日期**过滤，可以返回一个事件当时还没进 develop、之后才 merge/push 进来的提交。
// 实测：2026-09-18T11:12:40.533Z 那条短路事件，`--until` 取到 ca1a8276d（提交日期 11:11:34），而
// reflog 显示它 11:12:57 才 push 进 develop（事件之后 16.5 秒，其 parent b3d0ea5f3 = 事件当刻的真实
// tip）⇒ 6/6「已全勾」被误报为真复发，实为 0/6 真阴性。现改为 **reflog 忠实重建 ref**（见
// developTipAt：取时间戳 ≤ 事件 ts 的最新一条 reflog 条目 + 完备性自检 + 三态 fail-closed）。
//
// ⚠️ 回放方法再修（2026-10-12，gap-ac221-replay-same-second-post-decision-push）：reflog 忠实重建
// ref 之后仍剩一层**同秒错位**——`--date=unix` 是**秒级**粒度，而旧规则的 `entry.unix * 1000 <= t`
// 会把**事件同一秒内**发生的 ref 移动也当成「事件之前」。实测（生产载体读数，逐条可复跑）：
//   事件 `ts` = 2026-10-12T06:53:56.129Z（= .quay/worker-outcome.jsonl 该 task 的 exited-not-landed
//   行：failure_reason「AC 未全勾（checked 0/3，剩余未勾 3）」）。develop reflog 跨越它的两条：
//     4dcc37584 develop@{1791788036}  = 14:53:56+0800 = **与事件同一秒**（其下一条为 2a040c197）
//     2a040c197 develop@{1791787433}  = 14:43:53+0800 ← 事件当刻 develop 的真实 tip
//   `git show 4dcc37584:tasks/<id>.md | grep -c '^- \[x\]'` = **3**（被 `<=` 误选中的那条）
//   `git show 2a040c197:tasks/<id>.md | grep -c '^- \[x\]'` = **0**（事件当刻的真值）
// ⇒ 回放取到的是**决策之后**的状态。`4dcc37584` 正是 driver 自己那条「记录未落地原因（worker
// exited-not-landed）」提交，其父提交 `419f7697f` 是 worker 14:53:08 在 **author** 上写的 AC 勾选
// 提交——即回放读到的 3/3 是「worker 的勾选 + driver 的记账」一并进 develop 的那一次 push，与
// 「事件当刻 develop 已全勾」不是一回事。修法见 developTipAt / REPLAY_STRICT：只接受**严格早于事件
// 秒**的 ref 移动（`unix < floor(t/1000)`）。
//
// **为何「严格早于事件秒」不会掩盖真复发（本修法的取假能力论证；⛔ 前提见条目）**：
// 真复发的定义是「develop 在事件时刻已全勾却被短路」。事件 `ts` = worker 退出时刻（本文件读
// `ended_at`）；而生产的短路判定 `acShortCircuitVerdict`（worker-driver.ts，AC-218）在 `finishAsync`
// 里、**worker 退出之后**才跑，判的是 develop ref ∪ worktree 副本的**并集读**，任一源全勾即不短路。
// 若某一秒内的 ref 移动真的把 develop 变成全勾态、且该移动发生在并集读**之前**，则并集读必然看到
// 全勾 ⇒ `shortCircuit:false` ⇒ **不会产生本判据正在读的这条短路事件**，与「本次确实短路了」矛盾。
// ⇒ 任何「同秒移动到全勾态」的 ref 移动，都按构造发生在并集读**之后**，恰是被本修法排除掉的那一类；
// 排除它**不会漏掉任何真复发**（develop 只前进不后退 ⇒ 真复发蕴含「并集读时刻仍全勾」，与短路的
// 既成事实矛盾）。下面的「同秒错位（双向对照）」测试把这条论证变成**可执行**的正/负两臂。
// **⚠️ 该论证的前提是【并集读存在且未降级】**：`acShortCircuitVerdict` 必须仍是 develop ∪ worktree
// 的并集读。若将来该并集读被移除/降级为单一来源（例如只剩 worktree 侧），本条论证即失效，判据应
// **随之回到 fail-closed**（⛔ 不得在没有这条前提时沿用本修法）。
//
// ⛔ 本次事件的**代价是真实的、且不在本判据覆盖范围内**：worker 14:53:08 经 ABI 勾满 AC（`419f7697f`
// 落 **author**），而并集读只读 develop ref ∪ worktree 副本，**两者都不含 author** ⇒ 48 秒后仍被判
// 「checked 0/3」短路，烧掉一个 worker 轮次（14:55:01 重派，15:01:04 才落地）。这是上面已如实记录的
// 「勾选已提交、但尚未到达 develop」的**传播竞态**残留（另见 2026-09-18 那段：83 秒传播延迟）。
// 按人 2026-09-09 的裁定它**不得**塞进本判据（那会重新引入已拆掉的 confound）——本案只修**回放方法
// 的正确性**，⛔ 不动生产侧的并集读。
//
// ⚠️ 同轮实测到的**未证实观察项**（⛔ 机制未定、不属本次修法、**需要自己的 AC/裁定**）：修法落地后
// 同一命令 14 次实跑里 **1 次 FAIL**（≈7%），且失败**不在复发臂而在 unclassified 臂**——
//   `1 条事件回放不出历史态,无法消歧：gap-e2e-verify-pushes-dev-host-profile-model-to-target-host@2026-09-25T14:01:08.144Z(develop 在 … 之前无可读提交)`
// 其余 13 次 `pass 8 / fail 0`；事后对**同一条**事件按同一份 reflog/tip 逐条读，能正常回放到
// `d5cbc06c2`（其 unix 1790344733 < 事件秒 1790344868）⇒ 不是该事件本身回放不出来。
// **候选机制（未经对照检验，故只作假说，⛔ 不当作结论）**：`developTipAt` 的完备性自检 ③ 是**两次
// 非原子读**（先 `reflog show develop` 取 entries[0]，再 `rev-parse develop` 取 tip）；生产
// worker-driver 常驻、每隔数分钟 push 一次 develop，若某次 push 恰落在两次读之间，则 entries[0]
// （旧 tip）≠ tip（新 tip）⇒ 自检误报「reflog 被剪枝/不完整」⇒ 该事件落入 unclassified ⇒ fail-closed
// ⇒ **criterion 报 FAIL 而生产其实无复发**。与本文件已修的两条同族（都是「回放读数不可信」），但换了
// 一层：不是回放**取错** ref，而是**读数竞争**。⚠️ 支持度有限：按两次读的窗口（~20ms）与 push 频率
// （数分钟一次）粗算，该假说预测的单次运行命中率远低于实测 7%；而观测时点恰逢 1 分钟内两次 push
// （`10a157990`@08:27:23、`5f1b09fd9`@08:28:25），窗口密度异常高 ⇒ 不能排除、也**不足以确证**。
// ⛔ 未在本案修的理由：本任务 AC1 明确冻结「三态 fail-closed 行为不变」，且硬规则 12（一次观测 ⇒
// 降为观察项，⛔ 不凭空立前置/造机制）。**接线法**：先给出「自检③因并发 push 误报」的**发生率读数**
// （把 ③ 的两次读前后各取一次 tip、命中不等时留痕，跑够轮次），再决定是否把两次读做成原子（例如读
// 前读后各取一次 tip 并要求相等，不等则重试）——⛔ 不得仅凭本条注释就改判据本体。
//
// ⚠️ 本判据的 develop 侧口径**不覆盖**「AC 勾选已提交、但尚未到达 develop」的**传播竞态**
// （同上事件：勾选写在 11:11:34 提交，直到 11:12:57 才到达 develop——**83 秒传播延迟**，而 worker
// 在 11:12:40 被短路 ⇒ 烧掉一个 worker 轮次）。按本判据写下的口径（develop 侧）它**不算**复发；
// 但它与 2026-09-07 事故**共享代价形状**（勾完了却被短路）。⛔ 这是**如实记录的残留，不是已解决项**，
// 也**不得**塞进本判据（那会重新引入 AC-221 于 2026-09-09 由人明确要求拆掉的 confound）——
// 它需要自己的一条 AC/裁定。（该段所述口径当时用 `<=` 选取 reflog 条目——2026-10-12 已改为
// 「严格早于事件秒」，见下一段。）
//
// ⚠️ 事故记录 + 修法（2026-09-09T15:xx，本文件落地约 1h 后发现）：本文件在 plugin/test/*.test.mjs
// glob 下会被 scripts/test.sh 的全量 suite 无条件扫到；落地 1h 后生产真出现短路事件，判据据实 FAIL，
// 拖垮两个【与 GOAL-011 无关】的其它任务的 fan-in（gap-ac201-productization-*、
// gap-goal-gap-done-task-not-traction-respawns-every-round）——本判据的读者本该只是 goal-driver 的
// criterion spawn，⛔ 不该参与决定其它任务能不能落地。修法：照搬本仓库已有的 QUAY_TEST_LIVE_GITHUB
// 先例（packages/quay/test/cli.test.mjs），默认 SKIP、不断言、exit 0；只有显式设置
// QUAY_GOAL_CRITERION_LIVE=1（AC-221 的 criterion 字段自带这个前缀）才跑真判据。
//
// ⚠️ 回放方法第三次修（2026-12-11，gap-ac221-replay-reflog-retention-expiry）：**判据的回放源是 90 天
// 过期缓存**。`developTipAt` 唯一能回答「事件时刻 develop ref 真值」的源是 `git reflog show develop`，
// 而 git 默认 `gc.reflogExpire` = 90 天 ⇒ **每过一天就有更多事件跨出窗口**。本轮生产载体读数（逐条
// 可复跑）：
//   `git reflog show develop --date=iso | tail -1` 最早条目 = b47532452@{2026-09-12 08:43:49 +0000}
//   （7797 条；今天 2026-12-11 ⇒ 恰好是 90 天边界）；
//   `origin/develop` 的**本地** reflog 同样被剪到 2026-09-13 15:30:51；
//   `git log develop --reverse` 最早提交 = 2026-07-15T02:28:35（提交对象不随 reflog 过期）。
// 落地后（≥ LANDING_CUTOFF）"AC 未全勾" 短路事件 **129** 条，其中早于 reflog 最早条目 ⇒ **不可回放 30
// 条**（2026-09-09T14:26 → 2026-09-12T01:52）；其余 **99** 条可回放、其中真复发 **0** 条。⇒ 主判据报
// `30 !== 0`（unclassified），而**生产真复发是 0**——恒假读数与「有复发」同形（硬规则 4/3b）。
// 前两次修法都对、却都挡不住这一次：`--until` 时代错置修的是**取错 ref**，同秒错位修的是**取到决策
// 之后**的状态——两者都假定「reflog 里有可用的条目」。本次的形态是**源没了**（第三条）。
// 这 30 条的「事件时刻 ref 真值」**永久丢失**（远程 clone 不可达、origin reflog 同样被剪、
// goal-round/同步账本均无逐事件落痕）⇒ ⛔ 不得假装能精确回放，必须换一个**不依赖该缓存**的判定臂。
// 被否决的备选：`gc.reflogExpire never`（只影响未来、救不回已剪条目、repo-local 不可落地）；新建逐
// 事件判定账本（救不回丢失窗口，且新 `.quay` 载体成本高于收益）；生产侧多写一个 develop sha（方向对
// 但本条不需要——DAG 臂已使判据永不失效，按硬规则 12 不凭空加生产机制）。
//
// **新臂 = DAG 存在性下界**（与 reflog 精确臂串联：reflog 精确臂 → 回放不出 ⇒ DAG 下界臂）：
//   ① `git log develop --full-history --raw -- tasks/` 一次扫描，取**触碰该文件**的每个版本（`--full-history`
//      ⇒ 不因 merge 简化而漏版本——漏版本会让 `min_ct` 偏晚、把真复发误判成非复发，是**不安全方向**；
//      非 TREESAME merge 的合并结果会以 combined diff 出现在 `--raw` 里，TREESAME merge 的版本与其某个
//      父提交相同、已在集合中），跑**生产同一判定函数** `flipAcGateVerdict`；
//   ② 取其中 `ok===true` 版本的**最小 committer 时间** `min_ct`；
//   ③ 三态：`min_ct` 不存在（从未全勾）或 `min_ct > T`（最先全勾版本晚于事件 ⇒ 事件时刻不可能已全勾）
//      ⇒ **非复发**；否则 ⇒ **判不出**，fail-closed（与 AC 原文「判不出 ≠ 没复发」一致）。
//   **方向性（为何不掩盖真复发）**：该臂只能产出「非复发」或「判不出」，**永不产出「复发」**——复发仍
//   由 reflog 精确臂独占 ⇒ 它只在**能证明**「T 时刻不可能全勾」时松开 fail-closed，不存在把真复发误判成
//   非复发的路径。**前提（与上一条 strict 模式前提同格式）**：committer 时间不早于提交的实际创建顺序。
//   每条分类结果带**来源标记**（`reflog` / `dag` / `unclassified`）并进失败信息——仪器故障与生产失败
//   必须可区分（硬规则 3b）。
//   **跨源校验（本轮实测的关键教训，硬规则 4c）**：我最初的探针用「AC 段零未勾」的正则近似判定「全勾」，
//   得 28/30 可判、2 条 indeterminate；换成生产同一函数 `flipAcGateVerdict` 后那 2 条其实只有 3/6（正则
//   漏了 DoD 段），全部 30 条都判为非复发。两臂在重叠窗口上结论不矛盾，把这一点钉住（AC5）。
//
// ⚠️ **第三轴：判定函数本身是时变的**（本轮同批实测发现并已挡住，2026-12-11）。前两次修的都是「回放的
// **ref** 取错」。实测到的第三条是：ref 对、秒也对，但**判定函数 `flipAcGateVerdict` 的语义在事件之后
// 变过**，用今天这一版去判历史 body 会给出与【事件当时在跑的那一版】相反的结论。样本：
//   `gap-ac349-forwarding-clause-survived-shim-deletion@2026-12-07T06:01:21.896Z`，develop 当刻
//   tip = be3a8c028，其 AC(g) 文本以 `…verdict=pass（待外部）。` 结尾（句末带句号）。
//   `7ed13c1ff` 把 `isExternalVerificationItem` 从 `/（待外部）\s*$/` 放宽为 `/（待外部）\s*[。.]*\s*$/`
//   ⇒ 同一 body：旧版判 `ok=false`（**短路正确**），新版判 `pass-external`（**看着像复发**）。
//   时间线（逐条可复跑）：该修到达 develop = 05:38:52Z、到达主检出 = 05:39:19Z；当时的 driver（anchor）
//   进程 **05:32:16Z** 起（`.quay/anchor.log` `host pid=1512798`），到 08:05:15Z 才重启 ⇒ 它加载的是
//   **改动之前**的模块 ⇒ 那次短路在当时的语义下是正确判定，用今天的语义回放才成为「复发」。
// 修法：reflog 臂断言 `recurrence===true` 时，比较**事件时刻那棵树里的判定链**与**当前检出**（三个文件：
// `fan-in-ac-completion-gate.ts` / `ready-pool-check.ts` / `slot-refill.ts`）；任一不同 ⇒ 结论不可断言 ⇒
// 落到独立状态 `anachrony`（打印 + 计数，⛔ 不并入 unclassified、也**不**并入复发）。
// **边界（如实写明，⛔ 别当成全覆盖）**：非复发方向**不做**漂移检测——判定函数收紧时，旧事件可能被误判成
// 「非复发」。这是单方向的保守：本判据要防的正是「漏掉假阴性」，而漏掉时不出现红色。
// 本轮最终分母读数：**129 条落地后短路事件 = reflog 臂 98 + dag 臂 30 + 时代错置 1 + unclassified 0；
// 真复发 0**（`anachrony` 那条即上面 ac349 样本，逐条打印在输出里）。
//
// ⚠️ 同轮顺带做的一处**性能**改动（不是修法，⛔ 不声称修好上面那条「未证实观察项」）：一次判定遍历
// 内 develop reflog + tip **成对读一次**（`makePassContext`），整趟复用。既把 99 次 × 57ms 的 reflog
// 读降到 1 次，也顺手消掉自检③ 的撕裂读；它改变的是**读几次**，不是三态判定本身。DAG 臂同样是整趟
// 一次扫描、按 root 放在**显式传入的上下文**里（⛔ 不做全局缓存：AC3-③ 这类测试会在同一目录上改写 ref
// 后再读，共享缓存会把旧读数当成新读数）。
//
// Run: QUAY_GOAL_CRITERION_LIVE=1 node --no-warnings --experimental-strip-types --test plugin/test/goal011-ac-shortcircuit-false-negative-recurrence.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mainCheckoutRoot } from "../scripts/repo-root.ts";
import { flipAcGateVerdict } from "../scripts/fan-in-ac-completion-gate.ts";
import { countCompletionCheckboxes } from "../scripts/ready-pool-check.ts";

const LIVE_ENV = "QUAY_GOAL_CRITERION_LIVE";
const liveEnabled = process.env[LIVE_ENV] === "1";

const LANDING_SHA = "bdbdb368d";
const LANDING_CUTOFF = "2026-09-09T11:28:11Z";

const SHORTCIRCUIT_PATTERN = /^AC 未全勾/;

// 宿主若泄漏 GIT_* 环境变量（GIT_DIR/GIT_WORK_TREE/…），`git -C <dir>` 会去操作【另一个】仓库——
// 对本判据是**静默错误**（读到的 reflog/tip 全是别处的，而完备性自检照样通过）。显式清掉。
const GIT_ENV = (() => {
  const env = { ...process.env };
  for (const k of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_COMMON_DIR",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ]) {
    delete env[k];
  }
  return env;
})();

function readWorkerOutcomeLines() {
  const root = mainCheckoutRoot();
  const p = path.join(root, ".quay", "worker-outcome.jsonl");
  if (!fs.existsSync(p)) return [];
  const text = fs.readFileSync(p, "utf8");
  const out = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      // append-only 载体偶发半写行，跳过而非整体判失败。
    }
  }
  return out;
}

function isShortCircuit(rec) {
  return typeof rec.failure_reason === "string" && SHORTCIRCUIT_PATTERN.test(rec.failure_reason);
}

/** `%gd` 的 --date=unix 形态 `develop@{1789738993}` ⇒ epoch 秒；读不懂返回 null。 */
function parseReflogUnix(gd) {
  const m = /@\{(\d+)\}/.exec(gd);
  return m ? Number(m[1]) : null;
}

/** develop 的 reflog 条目，reflog 顺序（新→旧）；reflog 不可读、或任一行读不懂（格式漂移）返回 null。
 *  ⛔ 读不懂时【不】跳过该行继续——那会让"最新一条"落到一个更旧的条目上，与"回放成功"同形（硬规则 3b）。 */
function readDevelopReflog(root) {
  let out;
  try {
    out = execFileSync(
      "git", ["-C", root, "reflog", "show", "develop", "--date=unix", "--format=%H%x09%gd"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: GIT_ENV, maxBuffer: 64 * 1024 * 1024 }
    );
  } catch {
    return null;
  }
  const entries = [];
  for (const line of out.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    const fields = t.split("\t");
    if (fields.length !== 2) return null;
    const [sha, gd] = fields;
    const unix = parseReflogUnix(gd);
    if (!/^[0-9a-f]{40}$/.test(sha) || unix === null || !Number.isFinite(unix)) return null;
    entries.push({ sha, unix });
  }
  return entries;
}

/** 当前 develop ref 的值（git 自己的读法）；读不到返回 null。 */
function currentDevelopTip(root) {
  try {
    return (
      execFileSync("git", ["-C", root, "rev-parse", "develop"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"], env: GIT_ENV,
      }).trim() || null
    );
  } catch {
    return null;
  }
}

/**
 * develop reflog + tip 的**一致快照**：两者成对读一次。
 * ⛔ 不做进程级全局缓存——AC3-③ 那类测试会在同一目录上**改写 ref 之后**再读，共享缓存会把旧读数
 *    当成新读数。快照只放进**显式传入**的 pass context（见 makePassContext）。
 * 性能：99 条事件各读一遍 7807 条 reflog ≈ 5.6s，一趟一次 ≈ 57ms。
 */
function readDevelopSnapshot(root) {
  const entries = readDevelopReflog(root);
  const tip = currentDevelopTip(root);
  return { entries, tip };
}

/**
 * 一次【判定遍历】的共享读数上下文。
 *   getSnapshot() —— reflog + tip 的成对快照，整趟复用；
 *   getDag()      —— DAG 下界臂的整仓库一次扫描（见 loadDagVersions），整趟复用。
 * 两者都是**同一次遍历内的一致读数**；⛔ 不跨测试/跨 root 复用（见 readDevelopSnapshot 的注释）。
 */
function makePassContext(root) {
  let snapshot = null;
  let dag = null;
  return {
    root,
    getSnapshot() {
      if (snapshot === null) snapshot = readDevelopSnapshot(root);
      return snapshot;
    },
    getDag() {
      if (dag === null) dag = loadDagVersions(root);
      return dag;
    },
  };
}

/**
 * 回放规则（gap-ac221-replay-same-second-post-decision-push）：
 *   "strict"    —— **生产默认**。只接受**严格早于事件秒**的 ref 移动（`unix < floor(t/1000)`）。
 *                  reflog `--date=unix` 是**秒级**粒度 ⇒ 与事件**同一秒**的条目无法与事件排序，
 *                  它可能发生在事件之后（本次实测：driver 的记账提交恰在事件同一秒被 push 进
 *                  develop——见文件头）。取严格早于事件秒 ⇒ 选中的条目整秒都早于事件，无歧义。
 *   "inclusive" —— 已退役的旧规则（`unix * 1000 <= t`）。**仅供下面的「同秒错位（双向对照）」测试
 *                  调用**，⛔ 生产路径不得使用。保留它，是为了让「本修法确实改变了判定」成为一条
 *                  **可执行**断言而不是注释里的说法（硬规则 4：把取假能力钉进判据本体）——若有人
 *                  把默认改回 `<=`，strict 臂立刻变红；对照臂则钉住旧规则本会判成什么。
 */
const REPLAY_STRICT = "strict";
const REPLAY_INCLUSIVE = "inclusive";

/** 某条 reflog 条目在该回放规则下是否「可用作事件时刻的 ref 值」。 */
function isReplayEligible(unix, t, mode) {
  return mode === REPLAY_INCLUSIVE ? unix * 1000 <= t : unix < Math.floor(t / 1000);
}

/**
 * develop 分支在时间戳 ts 当刻的 tip commit sha——**忠实重建 ref 的历史值**，读不出返回 null。
 *
 * ⛔ 不用 `git log develop --until=<ts>`：那是对【当前 DAG】按【提交日期】做的过滤，**不是**
 *    「该时刻 develop ref 的值」。它可以返回一个事件当时还没进 develop、之后才 merge/push 进来的
 *    提交。2026-09-18T11:12:40.533Z 那条事件的实测（时代错置）：
 *      `--until` 取到 ca1a8276d（提交日期 11:11:34），而它直到 11:12:57 才 push 进 develop
 *      —— 事件当刻 develop 真实 tip 是 b3d0ea5f3（11:00:28），ref 移动发生在事件之后 16.5 秒。
 *    两种读法在这一次上给出【相反】的结论（6/6 判复发 vs 0/6 判真阴性），把一条 16.5 秒的传播
 *    竞态误报成 2026-09-07 那类真复发。
 *
 * 三态 fail-closed（AC-221 原文「回放不出历史态时 fail-closed(判不出≠没复发)」）——任一条不成立
 * 即返回 null，调用方据此走 unclassified 分支判 FAIL：
 *   ① reflog 不可读 / 有条目读不懂（格式漂移）
 *   ② 没有任何【该规则下可用】的条目（最早条目晚于事件时刻 ⇒ 该时刻回放不出来）
 *   ③ reflog 最新一条 ≠ 当前 develop tip（reflog 被剪枝/不完整 ⇒ 回放不可信）
 *
 * mode 见上（REPLAY_STRICT 为生产默认；REPLAY_INCLUSIVE 仅供双向对照测试）。
 * snapshot 可选（makePassContext().getSnapshot()）：一趟遍历内复用同一对 reflog/tip 读数。
 * ⛔ 只传快照，**不**在这里做全局缓存——本函数必须对「同一目录上 ref 已被改写」如实返回新读数
 *    （AC3-③ 就靠这一点）。
 */
function developTipAt(root, ts, mode = REPLAY_STRICT, snapshot = null) {
  const t = Date.parse(ts);
  if (!Number.isFinite(t)) return null;
  const entries = snapshot ? snapshot.entries : readDevelopReflog(root);
  if (entries === null || entries.length === 0) return null; // ①
  const tip = snapshot ? snapshot.tip : currentDevelopTip(root);
  if (tip === null || entries[0].sha !== tip) return null; // ③（完备性自检，⛔ 不静默）
  const hit = entries.find((e) => isReplayEligible(e.unix, t, mode)); // reflog 新→旧 ⇒ 首命中即「可用的最新一条」
  return hit ? hit.sha : null; // ②
}

/** 某个历史 commit 上 tasks/<id>.md 的内容，读不到（文件当时不存在/commit 不存在）返回 null。 */
function taskBodyAtCommit(root, sha, taskId) {
  try {
    return execFileSync(
      "git", ["-C", root, "show", `${sha}:tasks/${taskId}.md`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: GIT_ENV }
    );
  } catch {
    return null;
  }
}

// ── DAG 存在性下界臂（gap-ac221-replay-reflog-retention-expiry）───────────────────────────────
// 为什么需要它：reflog 是 90 天过期缓存 ⇒ 窗口外的「事件时刻 ref 真值」**永久丢失**（见文件头）。本臂
// 不读 reflog，改读**提交对象本身**（不随 reflog 过期），只回答「T 时刻**不可能**已全勾」这一侧。
const SOURCE_REFLOG = "reflog";
const SOURCE_DAG = "dag";
const SOURCE_ANACHRONY = "anachrony";
const SOURCE_UNCLASSIFIED = "unclassified";

// ── 时代错置（第三轴）：**判定函数本身是时变的** ───────────────────────────────────────────────
// 本判据前两次修的都是「回放的 **ref** 取错」（`--until` 时代错置、同秒错位）。2026-12-11 实测到第三
// 轴：ref 对、秒也对，但**判定函数 `flipAcGateVerdict` 的语义在事件之后变过**，用今天这一版去判历史
// body 会给出与【事件当时在跑的那一版】相反的结论。实测（逐条可复跑）：
//   事件 `gap-ac349-forwarding-clause-survived-shim-deletion@2026-12-07T06:01:21.896Z`（develop 当刻
//   tip = be3a8c028）；其 AC(g) 文本以 `…verdict=pass（待外部）。` 结尾——**句末带了句号**。
//   `7ed13c1ff`（"read a sentence terminator after （待外部） as punctuation, not text"）把
//   `isExternalVerificationItem` 的正则从 `/（待外部）\s*$/` 改成 `/（待外部）\s*[。.]*\s*$/`。
//   ⇒ 同一份 body：**旧版判 `ok=false`（短路正确）**，**新版判 `pass-external`（看着像复发）**。
//   该修到达 `develop` = 2026-12-07T05:38:52Z、到达主检出 `author` = 05:39:19Z；而当时的 driver（anchor）
//   进程是 **05:32:16Z** 起来的（`.quay/anchor.log` `host pid=1512798`）——**它加载的是改动之前的模块**，
//   到 08:05:15Z 才重启。⇒ 那次短路在**当时在跑的语义**下是正确判定，用今天的语义回放才成为「复发」。
// 修法（**方向**：宁可「判不出」，不可把时代错置的读数断言成复发；⛔ 同样不把它断言成「非复发」）：
//   reflog 臂断言 `recurrence===true` 时，比较**事件时刻那棵树里的判定链**与**当前检出的判定链**；
//   任一文件不同 ⇒ 结论不可断言 ⇒ 记为独立状态 `anachrony`（打印，⛔ 不并入 unclassified 也不并入复发）。
//   **边界（如实写明）**：非复发方向**不做**漂移检测——判定函数收紧时，旧事件可能被误判成「非复发」。
//   这是已知的、单方向的保守：本判据要防的正是「把假阴性漏掉」，而漏掉的代价是红色不出现；
//   ⛔ 不要把它读成「所有历史事件都已按当时的语义判过」。
const GATE_SOURCE_FILES = [
  "plugin/scripts/fan-in-ac-completion-gate.ts", // flipAcGateVerdict 本体
  "plugin/scripts/ready-pool-check.ts", // countCompletionCheckboxes / isExternalVerificationItem
  "plugin/scripts/slot-refill.ts", // isLandedCodeComplete
];

/**
 * `<sha>` 那棵树里的判定链 vs **当前检出**（= 本进程 import 进来的那一版）是否一致。
 * 返回 { readable, drifted: [file...], identical: [file...] }；任一侧读不到 ⇒ readable:false（按漂移处理）。
 */
function gateSourceDrift(root, sha) {
  const out = { readable: true, drifted: [], identical: [] };
  for (const f of GATE_SOURCE_FILES) {
    let at;
    try {
      at = execFileSync("git", ["-C", root, "show", `${sha}:${f}`], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: GIT_ENV,
      });
    } catch {
      at = null;
    }
    let now;
    try {
      now = fs.readFileSync(path.join(root, f), "utf8");
    } catch {
      now = null;
    }
    if (at === null || now === null) {
      out.readable = false;
      out.drifted.push(`${f}(读不到)`);
    } else if (at !== now) {
      out.drifted.push(f);
    } else {
      out.identical.push(f);
    }
  }
  return out;
}

const ZERO_BLOB = /^0{40}$/;

/**
 * DAG 读数的进程内复用（按 root）。
 * 为什么这里**可以**缓存、而 reflog **不可以**：本臂读的是**提交对象**（不可变，且 develop 只会追加）⇒
 * 在同一个进程内对同一 root，答案不会因为一次 push 而改变；而 reflog 会随 ref 移动增长、还会被 90 天
 * 边界剪掉，所以 reflog 只在**一趟遍历**内做成对快照（见 makePassContext / readDevelopSnapshot）。
 * ⛔ 若将来的测试要在**同一 root 上改写 develop** 后再读 DAG，先 `resetDagMemo(root)`——否则旧读数会被
 *    当成新读数（与硬规则 4b 的「代理量」同族）。当前只有 AC3-③ 改写 ref，它不读 DAG 臂。
 */
const DAG_MEMO = new Map();

/** 清掉 DAG 读数缓存（无参 = 全清）；仅供在同一个仓库上改写 ref 的测试使用。 */
function resetDagMemo(root) {
  if (root) DAG_MEMO.delete(root);
  else DAG_MEMO.clear();
}

/**
 * 整仓库一次扫描：develop 上**触碰过** `tasks/*.md` 的每个版本，跑生产同一判定函数，按任务汇总
 * 「最先全勾版本的 committer 时间」`minCt`（秒；从未全勾 ⇒ null）。
 *
 * 两段式（性能）：
 *   ① 一次 `git log develop --full-history --raw --no-abbrev --format=%x01%H %ct -- tasks/`：一次图遍历
 *      同时拿到「提交 committer 时间」与「该提交里这些文件的新 blob sha」（4.7s；逐文件单独 log 需
 *      1.5s/文件 × 69 个任务 ⇒ 100s+）；
 *   ② 一次 `git cat-file --batch` 批量取 blob 内容（686 个 blob / 12MB / 31ms），再逐个跑
 *      `flipAcGateVerdict`（53ms）。
 * ⛔ 不做「只扫 reflog 窗口内提交」的剪枝：早于事件 T 的全勾版本正是本臂判「判不出」的依据，剪掉它
 *    会把真复发误判成非复发（不安全方向）。
 *
 * 返回 { readable:true, byTask: Map<taskId, {minCt, minCtSha, versionCount, okCount, truncatedAt}, tasksVersionCount }
 *    | { readable:false, detail }   // 读不懂输入 ⇒ 调用方 fail-closed（硬规则 3b：不得与「合格」同形）
 */
function loadDagVersions(root) {
  if (DAG_MEMO.has(root)) return DAG_MEMO.get(root);
  const result = computeDagVersions(root);
  DAG_MEMO.set(root, result);
  return result;
}

function computeDagVersions(root) {
  let raw;
  try {
    raw = execFileSync(
      "git",
      ["-C", root, "log", "develop", "--full-history", "--raw", "--no-abbrev", "--format=%x01%H %ct", "--", "tasks/"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: GIT_ENV, maxBuffer: 512 * 1024 * 1024 }
    );
  } catch (e) {
    return { readable: false, detail: `git log develop --full-history -- tasks/ 读不到: ${e.message}` };
  }

  const versionsByTask = new Map(); // taskId -> [{ ct, blob }]
  let ct = null;
  for (const line of raw.split("\n")) {
    if (line.startsWith("\u0001")) {
      const parts = line.slice(1).split(" ");
      if (parts.length !== 2 || !Number.isFinite(Number(parts[1]))) {
        return { readable: false, detail: `git log 提交头行读不懂: ${line.slice(0, 80)}` };
      }
      ct = Number(parts[1]);
      continue;
    }
    if (!line.startsWith(":")) continue;
    // 状态位可以是 `M`/`A`/`D`，也可以是带相似度分数的 `R100`/`C75`（重命名/复制）——⛔ 只认单字母会
    // 把重命名行当成「格式漂移」而整臂不可读（本项目实测过：R100 行让全部 129 条事件退回 unclassified）。
    const m = /^:\d+ \d+ ([0-9a-f]{40}) ([0-9a-f]{40}) [A-Z][0-9]*\t(.*)$/.exec(line);
    if (!m) return { readable: false, detail: `git log --raw 行读不懂: ${line.slice(0, 120)}` };
    if (ct === null) return { readable: false, detail: "git log --raw 出现了无提交头的 diff 行" };
    const [, , newBlob, p] = m;
    if (!p.startsWith("tasks/") || !p.endsWith(".md")) continue;
    if (ZERO_BLOB.test(newBlob)) continue; // 删除提交：没有「新版本」
    const taskId = p.slice("tasks/".length, -".md".length);
    if (!versionsByTask.has(taskId)) versionsByTask.set(taskId, []);
    versionsByTask.get(taskId).push({ ct, blob: newBlob });
  }

  const blobShas = new Set();
  for (const vs of versionsByTask.values()) for (const v of vs) blobShas.add(v.blob);
  const bodyByBlob = new Map();
  if (blobShas.size > 0) {
    let out;
    try {
      out = execFileSync("git", ["-C", root, "cat-file", "--batch"], {
        input: [...blobShas].join("\n") + "\n",
        stdio: ["pipe", "pipe", "ignore"], env: GIT_ENV, maxBuffer: 1024 * 1024 * 1024,
      });
    } catch (e) {
      return { readable: false, detail: `git cat-file --batch 读不到 blob 内容: ${e.message}` };
    }
    let p = 0;
    while (p < out.length) {
      const nl = out.indexOf(10, p);
      if (nl < 0) return { readable: false, detail: "git cat-file --batch 输出被截断" };
      const header = out.toString("utf8", p, nl);
      p = nl + 1;
      const fields = header.split(" ");
      if (fields[1] === "missing") continue;
      if (fields.length !== 3 || !Number.isFinite(Number(fields[2]))) {
        return { readable: false, detail: `git cat-file --batch 头行读不懂: ${header.slice(0, 80)}` };
      }
      const size = Number(fields[2]);
      bodyByBlob.set(fields[0], out.toString("utf8", p, p + size));
      p += size + 1;
    }
  }

  const byTask = new Map();
  for (const [taskId, versions] of versionsByTask) {
    let minCt = null;
    let minCtSha = null;
    let okCount = 0;
    for (const v of versions) {
      const body = bodyByBlob.get(v.blob);
      if (body === undefined) {
        return { readable: false, detail: `blob ${v.blob.slice(0, 9)}（tasks/${taskId}.md 的版本）内容读不到` };
      }
      // ⛔ 用生产同一判定函数，不另写一套「零未勾」正则（本轮实测：正则漏掉 DoD 段 ⇒ 2/30 误判。
      //   硬规则 4c：判据引用的量必须就是判定函数本身）。
      if (flipAcGateVerdict(body).ok === true) {
        okCount += 1;
        if (minCt === null || v.ct < minCt) {
          minCt = v.ct;
          minCtSha = v.blob;
        }
      }
    }
    byTask.set(taskId, { minCt, minCtSha, versionCount: versions.length, okCount });
  }

  let tasksVersionCount = 0;
  for (const v of byTask.values()) tasksVersionCount += v.versionCount;
  return { readable: true, byTask, tasksVersionCount };
}

/**
 * reflog 精确臂：生产默认的回放（**唯一**能判「复发」的臂）。
 * 返回 { classified:true, recurrence:boolean, detail } | { classified:false, detail }。
 */
function reflogArm(root, rec, mode = REPLAY_STRICT, snapshot = null) {
  const sha = developTipAt(root, rec.ts, mode, snapshot);
  if (!sha) return { classified: false, detail: `reflog 臂：develop 在 ${rec.ts} 之前无可读提交` };
  const body = taskBodyAtCommit(root, sha, rec.task);
  if (body === null) {
    return { classified: false, detail: `reflog 臂：${sha.slice(0, 9)}:tasks/${rec.task}.md 读不到` };
  }
  const verdict = flipAcGateVerdict(body);
  // verdict.ok === true 就是「本可以翻 done」的判定——跟生产 acShortCircuitVerdict 用来判「develop
  // 侧是否全勾」的字段完全同一个（worker-driver.ts:2558 devV.ok），⛔ 不用 verdict.status 这个多态
  // 字符串（"pass"/"pass-no-boxes"/"pass-external"/"fail"/"not-evaluated"）自己再判一次真假。
  return {
    classified: true,
    recurrence: verdict.ok === true,
    sha,
    detail: `develop@${sha.slice(0, 9)}(${rec.ts} 前最近提交) 的 tasks/${rec.task}.md: ` +
      `status=${verdict.status} checked ${verdict.checked}/${verdict.total}`,
  };
}

/**
 * DAG 存在性下界臂：**只能**产出「非复发」或「判不出」，**永不**产出「复发」（复发由 reflog 臂独占）。
 *   minCt 不存在（从未全勾）/ minCt > T（最先全勾版本晚于事件）⇒ 非复发；
 *   否则 ⇒ 判不出，fail-closed。
 */
function dagArm(root, rec, ctx = null) {
  const t = Date.parse(rec.ts);
  if (!Number.isFinite(t)) return { classified: false, detail: `dag 臂：事件 ts 读不懂: ${rec.ts}` };
  const dag = (ctx ? ctx.getDag() : null) || loadDagVersions(root);
  if (!dag.readable) return { classified: false, detail: `dag 臂：${dag.detail}` };
  const entry = dag.byTask.get(rec.task);
  if (!entry || entry.versionCount === 0) {
    return {
      classified: true,
      recurrence: false,
      versionCount: 0,
      minCt: null,
      detail: `dag 臂：develop 历史上从未触碰 tasks/${rec.task}.md ⇒ 任何时刻都不可能是「已全勾」`,
    };
  }
  if (entry.minCt === null) {
    return {
      classified: true,
      recurrence: false,
      versionCount: entry.versionCount,
      minCt: null,
      detail: `dag 臂：develop 历史上 ${entry.versionCount} 个版本全都不满足 flipAcGateVerdict.ok ⇒ 从来不是全勾态`,
    };
  }
  const minCtIso = new Date(entry.minCt * 1000).toISOString();
  const base = {
    versionCount: entry.versionCount,
    okCount: entry.okCount,
    minCt: entry.minCt,
    minCtIso,
    minCtSha: entry.minCtSha,
  };
  // minCt*1000 === t（同一毫秒）也 fail-closed：提交时间的秒级粒度无法与事件毫秒排序。
  if (entry.minCt * 1000 > t) {
    return {
      ...base,
      classified: true,
      recurrence: false,
      detail: `dag 臂：最先全勾版本 ${minCtIso} 晚于事件 ${rec.ts} ⇒ 事件时刻不可能已全勾`,
    };
  }
  return {
    ...base,
    classified: false,
    detail: `dag 臂：最先全勾版本 ${minCtIso} 不晚于事件 ${rec.ts} ⇒ 下界臂判不出（fail-closed）`,
  };
}

/** 自动消歧一条历史短路事件：reflog 精确臂 → 回放不出则 DAG 下界臂。
 *  返回 { classified, recurrence, source, detail, ... }；source ∈ reflog/dag/unclassified
 *  （仪器故障与生产失败必须可区分——硬规则 3b）。 */
function classifyEvent(root, rec, mode = REPLAY_STRICT, ctx = null) {
  const viaReflog = reflogArm(root, rec, mode, ctx ? ctx.getSnapshot() : null);
  if (viaReflog.classified && viaReflog.recurrence === false) {
    return { ...viaReflog, source: SOURCE_REFLOG };
  }
  if (viaReflog.classified && viaReflog.recurrence === true) {
    // 时代错置守卫（第三轴）：断言「复发」之前，先证明**当时的判定链**与**当前这一版**是同一版。
    const drift = gateSourceDrift(root, viaReflog.sha);
    if (drift.readable && drift.drifted.length === 0) {
      return { ...viaReflog, source: SOURCE_REFLOG };
    }
    return {
      classified: false,
      recurrence: null,
      source: SOURCE_ANACHRONY,
      sha: viaReflog.sha,
      detail:
        `reflog 臂按【当前】判定函数判复发（${viaReflog.detail}），但事件时刻的判定链与当前检出不` +
        `同一版（${drift.readable ? drift.drifted.join(", ") : "判定链源码读不到"}）⇒ 时代错置，` +
        `既不断言复发也不断言非复发（硬规则 3b）`,
    };
  }
  const viaDag = dagArm(root, rec, ctx);
  if (viaDag.classified) return { ...viaDag, source: SOURCE_DAG };
  return {
    classified: false,
    recurrence: null,
    source: SOURCE_UNCLASSIFIED,
    detail: `${viaReflog.detail} / ${viaDag.detail}`,
  };
}

/** 自动消歧一条历史短路事件：develop 在事件时刻的历史态是否其实已经全勾（真复发）。
 *  返回 { classified: true, recurrence: boolean, detail } 或 { classified: false, detail }
 *  （回放不出来——develop 分支/该 commit/该文件路径任一环节读不到，判定不出，⛔ 不当作"没复发"）。
 *  mode 透传给 developTipAt（生产默认 REPLAY_STRICT；REPLAY_INCLUSIVE 仅供双向对照测试）。 */

// ── 负控制（硬规则②：先证明正则认得出真实发生过的短路事件）─────────────────────────────

test("负控制：SHORTCIRCUIT_PATTERN 命中至少一条落地前的历史短路样本（判据本身没坏）", () => {
  if (!liveEnabled) {
    console.log(`SKIP: 未设置 ${LIVE_ENV}=1——见文件头注的事故记录,默认在全量 suite 里不断言。`);
    return;
  }
  const records = readWorkerOutcomeLines();
  const preLanding = records.filter((r) => r.ts && r.ts < LANDING_CUTOFF && isShortCircuit(r));
  assert.ok(
    preLanding.length > 0,
    `期望在 ${LANDING_CUTOFF} 之前的生产记录里能找到至少一条 "AC 未全勾" 短路样本,实际 0 条——` +
      "先确认字段名/正则是否仍匹配 worker-driver.ts 当前写法,而不是直接相信『事故是 0 次』"
  );
});

// ── 负控制二（消歧器本身没坏）：对一条已知真阴性的落地后样本回放,必须分类为「非复发」──────
// （2026-09-09 三次 gap-ac207 事件之一：develop 历史态本来就是 2/5，早已核实——见对话记录）
// 2026-12-11 起该事件已跨出 90 天 reflog 窗口 ⇒ 由 DAG 下界臂分类（source='dag'）。

test("负控制：消歧器对已知真阴性样本（gap-ac207 2026-09-09T14:26:02.187Z）判定为「非复发」", () => {
  if (!liveEnabled) {
    console.log(`SKIP: 未设置 ${LIVE_ENV}=1——见文件头注的事故记录,默认在全量 suite 里不断言。`);
    return;
  }
  const root = mainCheckoutRoot();
  const known = classifyEvent(root, { ts: "2026-09-09T14:26:02.187Z", task: "gap-ac207-e2e-target-driver-driven-real-commit-task-done" });
  console.log(`[负控制] source=${known.source} recurrence=${known.recurrence} — ${known.detail}`);
  assert.ok(known.classified, `消歧器应能回放这条已知样本,实际: ${known.detail}`);
  assert.equal(known.recurrence, false, `已知真阴性样本被误判为复发: ${known.detail}`);
});

// ── AC2 正控制（硬规则 4：把「本方法仍能取假」钉进判据本体，⛔ 不靠注释）────────────────────
// 只留主判据那条「复发数 = 0」的断言时，任何**恒判非复发**的实现（例如回放永远返回 null 但被当成
// 「没复发」、或判定函数被改成永远 ok=false）都能让判据变绿——那是一个结构上不可能取假的量。
//
// ⚠️ 正臂**重新锚定**（2026-12-11，durable）：原正臂用 2026-09-07 那条原始事故的**reflog 回放**，而
// 该样本已跨出 90 天窗口（`developTipAt` 返回 null）⇒ 正臂不可达。改用**提交对象**这条永不失效的
// 输入（一致性由 DAG 臂反过来担保，见 AC3）：取一条 `fan-in-merge-lock-events.jsonl` 真实记录的
// `landedSha`（其 `tasks/<id>.md` 在 `flipAcGateVerdict` 下 `ok===true`）+ 该记录的到达 `ts`，
// 断言消歧器在 `T ≥ 到达时刻` 判**复发**、在 `T < 到达时刻` 判**非复发**。
// ⛔ 不用 fixture 造数据（硬规则 4 推论三：只能被 fixture 满足的判据不是测量）。

/** `fan-in-merge-lock-events.jsonl` 里带 `landedSha` 的 release 记录（新→旧）。 */
function readFanInLandedRecords(root) {
  const p = path.join(root, ".quay", "fan-in-merge-lock-events.jsonl");
  if (!fs.existsSync(p)) return [];
  const out = [];
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    const t = line.trim();
    if (!t) continue;
    let rec;
    try {
      rec = JSON.parse(t);
    } catch {
      continue; // append-only 载体偶发半写行
    }
    if (typeof rec.landedSha !== "string" || !/^[0-9a-f]{40}$/.test(rec.landedSha)) continue;
    if (typeof rec.taskId !== "string" || !rec.taskId) continue;
    if (!Number.isFinite(Date.parse(rec.ts))) continue;
    out.push(rec);
  }
  return out.reverse(); // 新→旧
}

test("AC2（durable 正控制，双向）：真实 landedSha 在 T≥到达时刻判「复发」、T<到达时刻判「非复发」", () => {
  if (!liveEnabled) {
    console.log(`SKIP: 未设置 ${LIVE_ENV}=1——见文件头注的事故记录,默认在全量 suite 里不断言。`);
    return;
  }
  const root = mainCheckoutRoot();
  const ctx = makePassContext(root);
  const landed = readFanInLandedRecords(root);
  assert.ok(landed.length > 0, "fan-in-merge-lock-events.jsonl 里应至少有一条带 landedSha 的记录");

  const BEFORE_MS = 10 * 60 * 1000; // 到达前 10 分钟
  const AFTER_MS = 60 * 1000; // 到达后 1 分钟
  const rejected = [];
  let chosen = null;
  let scanned = 0;
  for (const rec of landed) {
    scanned += 1;
    if (scanned > 40) break; // 只扫最近的若干条，避免把整个载体读一遍
    const body = taskBodyAtCommit(root, rec.landedSha, rec.taskId);
    if (body === null) {
      rejected.push(`${rec.taskId}@${rec.landedSha.slice(0, 9)}: 该 commit 上无 tasks/${rec.taskId}.md`);
      continue;
    }
    const v = flipAcGateVerdict(body);
    if (v.ok !== true) {
      rejected.push(`${rec.taskId}@${rec.landedSha.slice(0, 9)}: flipAcGateVerdict.ok=false(status=${v.status})`);
      continue;
    }
    const beforeTs = new Date(Date.parse(rec.ts) - BEFORE_MS).toISOString();
    const afterTs = new Date(Date.parse(rec.ts) + AFTER_MS).toISOString();
    const before = classifyEvent(root, { ts: beforeTs, task: rec.taskId }, REPLAY_STRICT, ctx);
    const after = classifyEvent(root, { ts: afterTs, task: rec.taskId }, REPLAY_STRICT, ctx);
    if (!before.classified || before.recurrence !== false) {
      rejected.push(`${rec.taskId}: 到达前 ${beforeTs} 未判「非复发」(classified=${before.classified} rec=${before.recurrence})`);
      continue;
    }
    if (!after.classified || after.recurrence !== true) {
      rejected.push(`${rec.taskId}: 到达后 ${afterTs} 未判「复发」(classified=${after.classified} rec=${after.recurrence})`);
      continue;
    }
    chosen = { rec, beforeTs, afterTs, before, after, status: v.status, checked: v.checked, total: v.total };
    break;
  }

  assert.ok(
    chosen,
    `AC2 正臂：未能在真实 landedSha 上取到双向对照（查了 ${scanned} 条，全部被排除）：\n  ` +
      rejected.slice(0, 10).join("\n  ")
  );

  const { rec, beforeTs, afterTs, before, after } = chosen;
  console.log(
    `[AC2 正臂] task=${rec.taskId} landedSha=${rec.landedSha} 到达 ts=${rec.ts} ` +
      `verdict.ok=${chosen.status} checked=${chosen.checked}/${chosen.total}`
  );
  console.log(`[AC2 T<     ] T=${beforeTs} source=${before.source} recurrence=${before.recurrence} — ${before.detail}`);
  console.log(`[AC2 T≥     ] T=${afterTs} source=${after.source} recurrence=${after.recurrence} — ${after.detail}`);

  // 复发只能由 reflog 精确臂产出（DAG 臂的设计方向：永不判复发）——把这一点也钉住。
  assert.equal(after.source, SOURCE_REFLOG, `T≥到达时刻的复发必须来自 reflog 精确臂,实际 source=${after.source}`);
  assert.equal(after.recurrence, true, `AC2 正臂：T=${afterTs} 应判复发（真实 landedSha 已全勾）: ${after.detail}`);
  assert.equal(before.recurrence, false, `AC2 负臂：T=${beforeTs} 在落地之前，应判非复发: ${before.detail}`);
});

// ── AC3（本任务：下界臂）⛔ 不得 blanket 判负：对已知真复发样本必须回「判不出」────────────────
// 2026-09-07 原始事故样本的最先全勾版本**早于**事件时刻 ⇒ DAG 下界臂**不能**证明「T 时刻不可能已全勾」
// ⇒ 必须 fail-closed。若这条变绿（判非复发），说明新臂会把「源/证据不足」静默当成「没复发」——正是
// 硬规则 3b 禁止的形状。

test("AC3（下界臂）：对已知真复发样本（gap-cli-write-surface…@2026-09-07T03:37:36.503Z）返回「判不出」并打印 min_ct", () => {
  if (!liveEnabled) {
    console.log(`SKIP: 未设置 ${LIVE_ENV}=1——见文件头注的事故记录,默认在全量 suite 里不断言。`);
    return;
  }
  const root = mainCheckoutRoot();
  const rec = { ts: "2026-09-07T03:37:36.503Z", task: "gap-cli-write-surface-lacks-toplevel-fields" };
  const d = dagArm(root, rec);
  console.log(
    `[AC3 下界臂] task=${rec.task} 事件=${rec.ts} versionCount=${d.versionCount} okCount=${d.okCount ?? "-"} ` +
      `min_ct=${d.minCtIso ?? "null"} min_ct_sha=${d.minCtSha ? d.minCtSha.slice(0, 9) : "null"} ` +
      `⇒ classified=${d.classified} — ${d.detail}`
  );
  assert.equal(
    d.classified,
    false,
    `下界臂对已知真复发样本必须返回「判不出」(fail-closed)，实际 classified=${d.classified} ` +
      `recurrence=${d.recurrence}（若为 false，说明它把「证据不足」静默判成了「没复发」）: ${d.detail}`
  );
  assert.ok(Number.isFinite(d.minCt), `应先打印出可比读数 min_ct（本次为 ${d.minCtIso}）`);
});

// ── AC4（本次事故的直接判据）：源过期不再变红 ────────────────────────────────────────────────
// 每条 aged 事件（ts < reflog 最早条目）的「事件时刻 ref 真值」已被 90 天边界剪掉 ⇒ reflog 臂必然 null，
// 必须由 DAG 下界臂**判出**（classified=true）且来源标记为 dag。⛔ 不得退回 unclassified（那正是本次事故）。

/** 落地后（≥ LANDING_CUTOFF）的 "AC 未全勾" 短路事件（生产载体 .quay/worker-outcome.jsonl）。 */
function readPostLandingShortCircuits() {
  return readWorkerOutcomeLines().filter(
    (r) => typeof r.ts === "string" && r.ts >= LANDING_CUTOFF && isShortCircuit(r)
  );
}

test("AC4（源过期不再变红）：每条 aged 事件 developTipAt()===null 且 source='dag' 且 classified=true", () => {
  if (!liveEnabled) {
    console.log(`SKIP: 未设置 ${LIVE_ENV}=1——见文件头注的事故记录,默认在全量 suite 里不断言。`);
    return;
  }
  const root = mainCheckoutRoot();
  const ctx = makePassContext(root);
  const snap = ctx.getSnapshot();
  assert.ok(snap.entries && snap.entries.length > 0, "develop reflog 应可读");
  assert.equal(
    snap.entries[0].sha,
    snap.tip,
    "快照完备性正控制：reflog 最新条目必须等于当前 develop tip（否则全部回放都不可信）"
  );
  const oldest = snap.entries[snap.entries.length - 1].unix;
  const oldestIso = new Date(oldest * 1000).toISOString();

  const postLanding = readPostLandingShortCircuits();
  const aged = postLanding.filter((r) => Date.parse(r.ts) / 1000 < oldest);
  assert.ok(
    aged.length > 0,
    `本 AC 需要至少一条 aged 事件（ts < reflog 最早条目 ${oldestIso}）来证明下界臂救场；实际 0 条` +
      "——若你确实延长了 reflog 保留期（例如 gc.reflogExpire never），本判据的前提已变，请按事件条数重述这条断言"
  );

  const sources = {};
  let nulls = 0;
  for (const rec of aged) {
    assert.equal(
      developTipAt(root, rec.ts, REPLAY_STRICT, snap),
      null,
      `aged 事件 ${rec.task}@${rec.ts} 应回放不出（否则它不是 aged，本条分类的样本定义就错了）`
    );
    nulls += 1;
    const c = classifyEvent(root, rec, REPLAY_STRICT, ctx);
    sources[c.source] = (sources[c.source] || 0) + 1;
    assert.equal(
      c.source,
      SOURCE_DAG,
      `aged 事件 ${rec.task}@${rec.ts} 应由 DAG 下界臂分类，实际 source=${c.source}: ${c.detail}`
    );
    assert.equal(c.classified, true, `aged 事件 ${rec.task}@${rec.ts} 仍未分类（= 本次事故原形）: ${c.detail}`);
  }
  console.log(
    `[AC4] reflog 最早条目=${oldestIso}（unix ${oldest}）落地后短路事件=${postLanding.length} ` +
      `aged=${aged.length} developTipAt()===null 命中=${nulls} 来源分布=${JSON.stringify(sources)}`
  );
});

// ── AC5：双源交叉校验（两臂在重叠窗口上不得互相矛盾）──────────────────────────────────────────
// 「reflog 判复发」蕴含「事件时刻 develop 已全勾」⇒ 必然存在一个 ct ≤ T 的全勾版本 ⇒ DAG 臂不可能同时
// 说「最先全勾版本晚于 T / 从未全勾」。两者同时成立 = 某个臂的读数坏了（硬规则 4c 的两种失败形态）。

test("AC5（双源交叉校验）：reflog 窗口内两臂同时可用的事件不出现「reflog 判复发 ∧ DAG 判非复发」", () => {
  if (!liveEnabled) {
    console.log(`SKIP: 未设置 ${LIVE_ENV}=1——见文件头注的事故记录,默认在全量 suite 里不断言。`);
    return;
  }
  const root = mainCheckoutRoot();
  const ctx = makePassContext(root);
  const snap = ctx.getSnapshot();
  assert.ok(snap.entries && snap.entries.length > 0, "develop reflog 应可读");
  const oldest = snap.entries[snap.entries.length - 1].unix;

  const window = readPostLandingShortCircuits().filter((r) => Date.parse(r.ts) / 1000 >= oldest);
  let reflogUsable = 0;
  let reflogRecurrences = 0;
  let bothUsable = 0;
  let dagIndeterminate = 0;
  const contradictions = [];
  for (const rec of window) {
    const r = reflogArm(root, rec, REPLAY_STRICT, snap);
    if (!r.classified) continue;
    reflogUsable += 1;
    if (r.recurrence === true) reflogRecurrences += 1;
    const d = dagArm(root, rec, ctx);
    if (!d.classified) {
      dagIndeterminate += 1;
      continue;
    }
    bothUsable += 1;
    if (r.recurrence === true && d.recurrence === false) {
      contradictions.push(`${rec.task}@${rec.ts}｜reflog=${r.detail}｜dag=${d.detail}`);
    }
  }
  console.log(
    `[AC5] 窗口内短路事件=${window.length} reflog 臂可用=${reflogUsable}（其中判复发=${reflogRecurrences}）` +
      ` 两臂同时可用=${bothUsable} dag 判不出=${dagIndeterminate} 矛盾=${contradictions.length}`
  );
  if (bothUsable === 0) {
    console.log("[AC5] 无重叠样本（窗口内没有两臂同时可分类的事件）——本条按 AC 原文仍算通过，但结论强度为零");
  }
  assert.equal(
    contradictions.length,
    0,
    `两臂在重叠窗口上互相矛盾（说明至少一个臂的读数坏了）：\n  ${contradictions.join("\n  ")}`
  );
});


// ── 时代错置（第三轴）的取假正控制，⛔ 不靠注释 ────────────────────────────────────────────────
// 两半，缺一不可：
//   ① 谓词层（**durable**，只用提交对象，不读 reflog）：同一个 unchecked 项的文本，**事件时刻那棵树里的**
//      标注谓词判「未标注」，而**当前**谓词判「已标注」⇒ 同一 body 在旧/新语义下结论相反（旧语义下短路
//      是正确判定，新语义下才「看着像复发」）。⛔ 若某天谓词写法变了导致提取失败，本条应"读不懂"而**不是**
//      假装通过。
//   ② 守卫层（依赖 reflog）：reflog 臂在**当前**语义下判复发，`classifyEvent` 必须把它落到 anachrony 而
//      **不是**复发。⛔ 该事件跨过 90 天 reflog 边界后②不可达——此时打印「不可达」，只保留 durable 的①。

/** develop 上触碰 `tasks/<id>.md` 的版本（`--full-history`，按 committer 时间升序）。 */
function taskVersionsInDevelop(root, taskId) {
  const out = execFileSync(
    "git", ["-C", root, "log", "develop", "--full-history", "--format=%H %ct", "--", `tasks/${taskId}.md`],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: GIT_ENV, maxBuffer: 64 * 1024 * 1024 }
  );
  const vs = [];
  for (const line of out.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    const [sha, ct] = t.split(" ");
    if (!/^[0-9a-f]{40}$/.test(sha) || !Number.isFinite(Number(ct))) return [];
    vs.push({ sha, ct: Number(ct) });
  }
  return vs.sort((a, b) => a.ct - b.ct);
}

/** 从一份 `ready-pool-check.ts` 源码里提取 `（待外部）` 标注谓词的字面量；提取不到返回 null。 */
function extractAnnotationPredicate(src) {
  const oldForm = /return \/(（待外部）[^/\n]*)\/\.test\(text\)/.exec(src ?? "");
  if (oldForm) return oldForm[1];
  const newForm = /EXTERNAL_ANNOTATION_SENTENCE_END\s*=\s*\/(（待外部）[^/\n]*)\/;/.exec(src ?? "");
  return newForm ? newForm[1] : null;
}

test("时代错置守卫（正控制）：同一 body 在事件时刻谓词下「未标注」、在当前谓词下「已标注」，且守卫判 anachrony", () => {
  if (!liveEnabled) {
    console.log(`SKIP: 未设置 ${LIVE_ENV}=1——见文件头注的事故记录,默认在全量 suite 里不断言。`);
    return;
  }
  const root = mainCheckoutRoot();
  const TASK = "gap-ac349-forwarding-clause-survived-shim-deletion";
  const EVENT_TS = "2026-12-07T06:01:21.896Z";

  const currentSrc = fs.readFileSync(path.join(root, "plugin/scripts/ready-pool-check.ts"), "utf8");
  const currentLit = extractAnnotationPredicate(currentSrc);
  assert.ok(
    currentLit,
    "谓词层控制读不懂当前标注谓词（写法变了）——⛔ 不得当作通过：请同步 extractAnnotationPredicate"
  );
  const currentRe = new RegExp(currentLit);

  // ① 谓词层：找一条历史 body —— 它那一棵树里的谓词判「未标注」，当前谓词判「已标注」。
  let proven = null;
  for (const v of taskVersionsInDevelop(root, TASK)) {
    let histSrc;
    try {
      histSrc = execFileSync("git", ["-C", root, "show", `${v.sha}:plugin/scripts/ready-pool-check.ts`], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: GIT_ENV,
      });
    } catch {
      continue;
    }
    const histLit = extractAnnotationPredicate(histSrc);
    if (!histLit || histLit === currentLit) continue; // 该版本的树里没有「旧写法」⇒ 不是本控制要找的样本
    const body = taskBodyAtCommit(root, v.sha, TASK);
    if (body === null) continue;
    const { uncheckedItems } = countCompletionCheckboxes(body);
    const histRe = new RegExp(histLit);
    const flipped = uncheckedItems.find((t) => histRe.test(t) === false && currentRe.test(t) === true);
    if (flipped) {
      proven = { sha: v.sha, ct: v.ct, histLit, currentLit, item: flipped };
      break;
    }
  }
  assert.ok(
    proven,
    `谓词层控制未能在 ${TASK} 的 develop 历史上找到「旧谓词判未标注、当前谓词判已标注」的 unchecked 项——` +
      "若标注谓词再次改写法，本条应显式读不懂，而不是静默通过"
  );
  console.log(
    `[时代错置①谓词层] ${TASK}@${new Date(proven.ct * 1000).toISOString()} (${proven.sha.slice(0, 9)}) ` +
      `旧谓词=/${proven.histLit}/ 判「未标注」；当前谓词=/${proven.currentLit}/ 判「已标注」；` +
      `项=${JSON.stringify(proven.item.slice(-40))}`
  );

  // ② 守卫层（依赖 reflog；过了 90 天边界就不可达）
  const ctx = makePassContext(root);
  const sha = developTipAt(root, EVENT_TS, REPLAY_STRICT, ctx.getSnapshot());
  if (sha === null) {
    console.log(`[时代错置②守卫层] reflog 已跨过 90 天边界（${EVENT_TS} 回放不出）⇒ 守卫层不可达，只保留谓词层证据`);
    return;
  }
  const rec = { ts: EVENT_TS, task: TASK };
  const raw = reflogArm(root, rec, REPLAY_STRICT, ctx.getSnapshot());
  assert.equal(
    raw.classified,
    true,
    `原始臂应能回放这条样本（否则守卫层测不到东西）: ${raw.detail}`
  );
  assert.equal(
    raw.recurrence,
    true,
    `原始臂在【当前】判定函数下应判「复发」（这正是要挡掉的时代错置读数）: ${raw.detail}`
  );
  const guarded = classifyEvent(root, rec, REPLAY_STRICT, ctx);
  console.log(`[时代错置②守卫层] raw=${raw.detail} ⇒ guarded source=${guarded.source}`);
  assert.equal(
    guarded.source,
    SOURCE_ANACHRONY,
    `同一 body 在事件时刻的语义下短路是正确判定，守卫必须判 anachrony 而非复发: ${guarded.detail}`
  );
  assert.equal(guarded.recurrence, null, "anachrony 既不断言复发也不断言非复发（⛔ 不得退化成 false）");
});



// ── AC3-①/②/③（reflog 臂的三态 fail-closed，临时仓库/构造输入实测，⛔ 判不出不得当作「没复发」）──

/** 建一个自带 develop reflog 的临时仓库：两次提交，返回 { dir, first, second }。 */
function makeTempRepoWithDevelopReflog(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac221-reflog-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: GIT_ENV }).trim();
  git("init", "-q", "-b", "develop");
  // 显式钉死身份/签名/钩子，避免宿主的全局 git 配置把临时仓库的行为改掉。
  git("config", "user.email", "ac221@example.invalid");
  git("config", "user.name", "ac221");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", path.join(dir, ".git", "hooks"));
  const commit = (text, msg) => {
    fs.writeFileSync(path.join(dir, "f.txt"), text);
    git("add", "f.txt");
    git("commit", "-q", "-m", msg);
    return git("rev-parse", "HEAD");
  };
  const first = commit("one\n", "c1");
  const second = commit("two\n", "c2");
  return { dir, first, second, git };
}

test("AC3-①：reflog 不可读（非 git 目录）⇒ developTipAt 返回 null（fail-closed）", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac221-nogit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(
    developTipAt(dir, new Date().toISOString()),
    null,
    "reflog 读不到时必须 fail-closed（⛔ 不得返回一个看似可用的 sha / 不得静默当作「没复发」）"
  );
});

test("AC3-②：reflog 最早条目晚于事件 ts ⇒ developTipAt 返回 null（fail-closed）", (t) => {
  const { dir, second } = makeTempRepoWithDevelopReflog(t);
  // 「事件在全部提交之后」必须表达为**严格晚于最新提交的那一秒**——本修法（REPLAY_STRICT）下，
  // 与最新提交**同秒**的 ref 移动不算「早于事件」。（用 now+2s 而不是 now：后者跨秒时会飘。）
  const afterAll = new Date(Date.now() + 2000).toISOString();
  assert.equal(developTipAt(dir, afterAll), second, "构造前的正控制：完备 reflog 应能解析出 tip");
  // 2000 年早于该仓库最早一条 reflog 条目 ⇒ 该时刻回放不出来。
  assert.equal(
    developTipAt(dir, "2000-01-01T00:00:00.000Z"),
    null,
    "事件时刻早于最早 reflog 条目时必须 fail-closed，⛔ 不得回退到一个「之后」的提交"
  );
});

test("AC3-③：reflog 最新条目 ≠ 当前 develop tip（不完整）⇒ developTipAt 返回 null（fail-closed）", (t) => {
  const { dir, first, second, git } = makeTempRepoWithDevelopReflog(t);
  // 同 AC3-②：严格晚于最新提交的那一秒（REPLAY_STRICT 下同秒的 ref 移动不算「早于事件」）。
  const afterAll = new Date(Date.now() + 2000).toISOString();
  assert.equal(developTipAt(dir, afterAll), second, "构造前的正控制：完备 reflog 应能解析出 tip");
  // 绕开 git 的 ref API 直接改写 loose ref ⇒ ref 移动了但 reflog 没有对应条目
  // （模拟 reflog 被 gc 剪枝 / 不完整——此时「最新条目」不再等于 ref 的真值，回放不可信）。
  fs.writeFileSync(path.join(dir, ".git", "refs", "heads", "develop"), first + "\n");
  assert.equal(git("rev-parse", "develop"), first, "负控制：ref 确实已被改写");
  assert.equal(
    developTipAt(dir, afterAll),
    null,
    "reflog 最新条目与当前 develop tip 不一致时必须 fail-closed"
  );
});

// ── AC1/AC2：同秒错位（双向对照，⛔ 把它改回旧规则就必须变红）─────────────────────────────
// 硬规则 4：只留「复发数 = 0」这条断言时，任何**恒判非复发**的实现都能让判据变绿。所以这里构造一条
// 「ref 在事件**同一秒**移动到全勾态」的历史，对**同一个断言**做双向对照、两臂都实跑：
//   生产臂（REPLAY_STRICT，默认）⇒ 该事件判**非复发**（同秒移动不算「早于事件」）
//   对照臂（REPLAY_INCLUSIVE，已退役旧规则）⇒ 同一构造判**复发**
// 两臂结论相反 ⇒ 这条 fixture 确实在测修法本体，而不是恒真空转。（构造用 GIT_COMMITTER_DATE 把
// reflog 条目的 unix 秒钉死在事件同一秒，见 makeTempRepoWithTimedDevelop。）

/** 建一个 reflog 时间戳可精确控制的临时仓库：每个 sample 一个提交，committer date 由 sample.iso
 *  给定（GIT_COMMITTER_DATE 决定 reflog 条目的 unix 时间戳 ⇒ 可造出「事件同秒」的 ref 移动）。 */
function makeTempRepoWithTimedDevelop(t, samples) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ac221-samesec-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env: GIT_ENV }).trim();
  git("init", "-q", "-b", "develop");
  // 同 makeTempRepoWithDevelopReflog：钉死身份/签名/钩子，避免宿主全局 git 配置改掉临时仓库行为。
  git("config", "user.email", "ac221@example.invalid");
  git("config", "user.name", "ac221");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", path.join(dir, ".git", "hooks"));
  const shas = [];
  for (const s of samples) {
    fs.mkdirSync(path.join(dir, "tasks"), { recursive: true });
    fs.writeFileSync(path.join(dir, "tasks", `${s.taskId}.md`), s.body);
    git("add", "-A");
    execFileSync("git", ["-C", dir, "commit", "-q", "-m", s.msg], {
      encoding: "utf8",
      env: { ...GIT_ENV, GIT_COMMITTER_DATE: s.iso, GIT_AUTHOR_DATE: s.iso },
    });
    shas.push(git("rev-parse", "HEAD"));
  }
  return { dir, shas, git };
}

test("AC1/AC2 同秒错位（双向对照）：ref 在事件同一秒移动到全勾态 ⇒ 判【非复发】；旧规则 ⇒ 判【复发】", (t) => {
  const TASK = "ac221-samesec-demo";
  const EVENT_TS = "2026-10-12T06:53:56.129Z"; // 事件秒 = 1791788036（真实事故的那一秒）
  // 任务体必须是 flipAcGateVerdict 认得的形状：AC **与** DoD 两段都在（countCompletionCheckboxes 的
  // sectionFound = ac.sectionFound && dod.sectionFound，缺一段即 not-evaluated ⇒ ok:false）。
  const body = (checked) =>
    [
      "## Acceptance Criteria",
      "",
      `- [${checked ? "x" : " "}] 甲`,
      `- [${checked ? "x" : " "}] 乙`,
      "",
      "## Definition of Done",
      "",
      `- [${checked ? "x" : " "}] 丙`,
      "",
    ].join("\n");
  const { dir, shas } = makeTempRepoWithTimedDevelop(t, [
    // 事件前 10 分钟：AC 一条没勾。
    { taskId: TASK, iso: "2026-10-12T06:43:53Z", msg: "pre", body: body(false) },
    // ⚠️ 与事件**同一秒**：AC 全勾——就是生产里 driver 那条「记录未落地原因」提交的形状。
    { taskId: TASK, iso: "2026-10-12T06:53:56Z", msg: "same-second", body: body(true) },
  ]);
  const [pre, sameSec] = shas;

  // 构造自检（硬规则②：先证明构造出来的确实是「同秒 + 全勾」，否则这条 fixture 什么也没测到）：
  assert.notEqual(pre, sameSec);
  const sameSecEntry = readDevelopReflog(dir).find((e) => e.sha === sameSec);
  assert.equal(
    sameSecEntry.unix,
    Math.floor(Date.parse(EVENT_TS) / 1000),
    "构造自检：该 ref 移动的 reflog 秒必须**等于**事件的秒（否则测的不是同秒错位）"
  );
  assert.equal(
    flipAcGateVerdict(taskBodyAtCommit(dir, sameSec, TASK)).ok,
    true,
    "构造自检：同秒那条 commit 上确实是 AC 全勾态（否则即使选中也不会判复发，对照臂会假绿）"
  );
  assert.equal(
    flipAcGateVerdict(taskBodyAtCommit(dir, pre, TASK)).ok,
    false,
    "构造自检：事件前那条 commit 上不是全勾态"
  );

  // 生产臂（默认 REPLAY_STRICT）：回放到同秒移动**之前**的那条 ⇒ 非复发。
  // ⚠️ 本测试测的是**回放规则**（developTipAt 取哪条条目），所以直接用 `reflogArm`——不经
  //    `classifyEvent` 的时代错置守卫：这个临时仓库里没有 `plugin/scripts/*.ts` 判定链，漂移比较必然
  //    「读不到」⇒ 守卫会把对照臂也判成 anachrony，让这条 fixture 什么也测不到（守卫有自己的控制）。
  assert.equal(developTipAt(dir, EVENT_TS), pre, "严格规则下应回放到【同秒移动之前】的那一条");
  const strict = reflogArm(dir, { ts: EVENT_TS, task: TASK });
  assert.ok(strict.classified, `生产臂应能分类,实际: ${strict.detail}`);
  assert.equal(
    strict.recurrence,
    false,
    `生产臂：事件同秒的 ref 移动被误计入真复发 ⇒ 本修法失效: ${strict.detail}`
  );

  // 对照臂（已退役的旧规则 REPLAY_INCLUSIVE）：必须判复发——证明上面那臂不是恒真空转。
  const inclusive = reflogArm(dir, { ts: EVENT_TS, task: TASK }, REPLAY_INCLUSIVE);
  assert.ok(inclusive.classified, `对照臂应能分类,实际: ${inclusive.detail}`);
  assert.equal(
    inclusive.recurrence,
    true,
    `对照臂：旧规则本应把这条事件判为真复发（说明 fixture 有效、修法确实改变了判定），实际: ${inclusive.detail}`
  );
});

// ── 主判据：落地后窗口内，自动消歧为「真复发」的短路事件数为 0 ────────────────────────────

test(
  `落地(${LANDING_SHA} / ${LANDING_CUTOFF})后自动消歧为真复发的 "AC 未全勾" 短路事件数为 0`,
  () => {
    if (!liveEnabled) {
      console.log(`SKIP: 未设置 ${LIVE_ENV}=1——见文件头注的事故记录,默认在全量 suite 里不断言。`);
      return;
    }
    const root = mainCheckoutRoot();
    const ctx = makePassContext(root);
    const postLanding = readPostLandingShortCircuits();
    const unclassified = [];
    const recurrences = [];
    const anachronies = [];
    const bySource = { [SOURCE_REFLOG]: 0, [SOURCE_DAG]: 0, [SOURCE_ANACHRONY]: 0, [SOURCE_UNCLASSIFIED]: 0 };
    for (const rec of postLanding) {
      const c = classifyEvent(root, rec, REPLAY_STRICT, ctx);
      bySource[c.source] = (bySource[c.source] || 0) + 1;
      if (c.source === SOURCE_UNCLASSIFIED) unclassified.push({ rec, detail: c.detail, source: c.source });
      else if (c.source === SOURCE_ANACHRONY) anachronies.push({ rec, detail: c.detail, source: c.source });
      else if (c.recurrence) recurrences.push({ rec, detail: c.detail, source: c.source });
    }

    // 零计数必须伴随分母（硬规则 2）：把各档条数打印出来，「0 条复发」才有意义。
    console.log(
      `[主判据分母] 落地后短路事件总数=${postLanding.length}；` +
        `reflog 臂分类=${bySource[SOURCE_REFLOG]}；dag 臂分类=${bySource[SOURCE_DAG]}；` +
        `时代错置(不可断言)=${bySource[SOURCE_ANACHRONY]}；unclassified=${bySource[SOURCE_UNCLASSIFIED]}；` +
        `真复发=${recurrences.length}`
    );
    for (const a of anachronies) {
      console.log(`[时代错置] ${a.rec.task}@${a.rec.ts} — ${a.detail}`);
    }

    assert.equal(
      unclassified.length,
      0,
      `${unclassified.length} 条事件回放不出历史态,无法消歧(硬规则 3b:判不出 ≠ 没复发,fail-closed)：` +
        unclassified
          .map((u) => `[source=${u.source}] ${u.rec.task}@${u.rec.ts}(${u.detail})`)
          .join("; ")
    );
    assert.equal(
      recurrences.length,
      0,
      `发现 ${recurrences.length} 条真复发(2026-09-07 那类假阴性,develop 历史态其实已全勾却被短路)：` +
        recurrences
          .map((r) => `[source=${r.source}] ${r.rec.task}@${r.rec.ts}(${r.detail})`)
          .join("; ")
    );
  }
);
