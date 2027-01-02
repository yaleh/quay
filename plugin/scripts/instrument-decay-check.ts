#!/usr/bin/env node
// instrument-decay-check.ts — P5 仪器腐烂常驻检测器 (tasks/gap-archguard-p5-instrument-decay-standing-guard)
//
// 定义 (docs/proposals/archguard-generation-era-primitives.md §3 P5)：一个写入载体的写入速率归零，
// 而它的产生路径仍在运行。失败形态与「一切正常」同形：没有新记录，看起来就像没有新问题。
//
// 本检测器对仓库内【已知】的 jsonl 运行时载体逐个建时间序列（按 groupBy 字段分组的末次写入时刻），
// 当某个分组的写入速率 → 0 而同一份载体里的其它分组仍在写（伴生对照）时告警。**不用绝对速率阈值**
// —— 文档 P5 的反向判据：真正低频但仍在写的载体（如 message-receipts.jsonl）不得被误报，用绝对速率
// 阈值的实现必然踩这个。
//
// 两种腐烂形状都抓（本任务的 AC1 现场复核找到的精确根因是形状 A——写手分裂到另一文件）：
//   A. never-wrote   （写手分裂）expected 分组在载体里 0 条记录，而同一载体其它分组有记录。
//                    fan-in-step-trace.jsonl 的 ac-precheck/suite-start/suite-end/suite-skip 自
//                    a5a301e03 起被 trace() 改写到 per-run fan-in-<task>-<runId>.log，共享载体
//                    永久停写——正是「载体 A 停写，但同一批事件其实转移去了载体 B」的字面实例。
//   B. rate-stopped  （速率归零）分组有历史记录，但末次写入比该载体的最新写入（伴生分组仍在写）
//                    老超过 --stale-seconds。
//
// 伴生对照是结构性的防误报：一个单分组（或全分组同旧）的载体，其唯一分组就是它自己的「最新」，
// 结构上不可能满足「比某个伴生分组更旧」⇒ 永不误报（AC2 反向判据）。
//
// 形状 B 的**第三态**：载体级静默期（gap-instrument-decay-rate-stopped-blind-to-carrier-idle-window）。
//   Shape B 的参照量 `freshest` 由**同一个载体的写手**产生 ⇒ 整个管线停摆时它跟着一起停（硬规则 4b：
//   由被测对象自己产生的量不能用来判断被测对象是否活着）。于是恢复轮写下的第一条记录会把 `freshest`
//   一次推高整个静默时长，而**静默前仍是新鲜的**分组（前一次落地的收尾步）同时越线 ⇒ 五个写手看起来
//   同时腐烂，实则一个都没停。反过来静默期内读数干净（`freshest` 也停着），两个方向都不反映写手状态。
//   修法：先算载体的**记录时间轴**上 ≥staleSeconds 的间隔（`idleWindows`）；某分组的末次写入若落在
//   某间隔起点之前 staleSeconds 以内（静默开始时它还新鲜），且该间隔结束后经过的时间仍 <staleSeconds，
//   则该组的 `rate-stopped` **成因无法与「整个管线停摆」区分** ⇒ 进 `idleWindowExplained[]`：
//     • ⛔ 不计入 `decayedCount`（它没被证明是腐烂），
//     • ⛔ 也不计入 `healthyCount`（它也没被证明健康——第三态必须有自己的取值，硬规则 3b）。
//     • ⛔ **自过期**：静默结束后按**墙钟**（`nowMs`，不是载体自报的量）走过 staleSeconds，该组若仍未写
//       ⇒ 自动回到 `decayed[]`。不存在永久豁免：`nowMs` 是外部直接量，停摆冻不住它。
//     • 负控制：某组停写而载体时间轴上**没有** ≥staleSeconds 的间隔 ⇒ 照旧报 `rate-stopped`（不得弄瞎）。
//   与裁定的先后：先判静默期，再判裁定。裁定断言的是**某个具体成因**（罕见路径/输入不可达），而在静默
//   期里检测器还分不清成因是哪一类 ⇒ 先报「分不清」，静默期过后各条裁定照常生效（⛔ 两者互不冒充）。
//
// 形状 B 的裁定（adjudication，gap-fan-in-step-trace-rate-stopped-adjudication）：
//   Shape B 只能看见「末次写入太旧」，它无法区分【按设计罕见/条件性不可达】与【写手腐烂】——两者
//   在输出上同形（硬规则 3b）。描述符因此可以携带**机器可读**的裁定声明（`adjudicated`）：
//     • rare-by-design       —— 该分组只在罕见例外路径上写；触发未发生 ⇒ 缺席是正常的。
//     • conditional-on-input —— 该分组的输入条件当前恒假（例：持续基线红让 rerun 绿分支不可达）；
//                                条件命令 exit 0 ⇒ 缺席已解释，exit≠0 ⇒ 条件不再成立 ⇒ 仍报腐烂。
//   ⛔ 裁定**必须可过期**：`reviewAfter` 是必填项，过了就回到 decayed[]（不提供永久豁免开关）。
//   ⛔ 裁定不是豁免的隐身衣：被裁定的分组进独立的 `adjudicated[]`，**计数与读数照样输出**，
//      只是不计入 `decayedCount` —— 「不算腐烂」不得等于「从读数里消失」。
//
// 两种【照常写入】的暗形态（gap-instrument-decay-check-unwired-and-blind-to-content-dark）：
//   C. content-dark   带 `evaluated` 字段的载体，从首条起每条都是 false（≥2 条记录——1 条可能是冷启动
//                     时序，这是最小结构条件，不是调出来的阈值）。载体在写，但写的全是「没评估成」。
//   D. stale-evaluated 最新一条有 evaluated:true 作用域的记录，其产物时间戳早于【覆盖源路径的最新提交】。
//                     它与真正的健康状态从外部看完全相同（读数说「已评估、0 环」），比 C 更危险。
//                     ⚠️ 例外：描述符用 `artifactIndependentWhen` 声明的 live 读数（如
//                     `basis:"single-directory"`，结论来自 `git ls-files` 而非产物）不做这个比较，
//                     并**显式**记 `artifact-independent`（⛔ 不是静默跳过，硬规则 3b）。
//   两种形态都允许例外声明：描述符可注明 D 无输入（记录里没有产物时间戳/覆盖路径，或例程直接读 git）。
//
// 覆盖面诚实（硬规则 3b）：没有 `evaluated` 字段、也未登记描述符的载体列入 `uncovered`，
// ⛔ 不计入健康载体数——「没被检查」不得与「检查过且干净」同形。
//
// 扩展点：要检查一个新载体，只需在 MANIFEST（或调用方传入的 manifest）里登记一个描述符，
// ⛔ 不改本文件的判定逻辑（AC4 负控制测的就是这一点）。
//
// 用法:
//   instrument-decay-check.ts [--root <dir>] [--stale-seconds <n>] [--carrier <file>] [--now <iso>] [--no-block] [--json]
//     --root DIR          workspace root（默认：本脚本位置自动推导）。接 run_operational_checks 时传
//                         main_root——.quay/*.jsonl 是主检出 gitignored 运行时态，verify worktree 无。
//     --stale-seconds N   Shape B 伴生陈旧间隔秒（默认 86400 = 24h）。只影响形状 B。
//     --carrier FILE      只检一个载体（basename 或 .quay/ 下相对路径）。
//     --now ISO           判定时刻（默认墙钟）。受控重放用：第三态的自过期读的是「静默结束 → 判定时刻」
//                         的墙钟时长，钉住它才能让同一份载体在任何一天复现同一条读数。
//     --no-block          REPORT-ONLY：仍打印腐烂清单但 exit 0（接 run_operational_checks 的常驻路径）。
//                         默认（不带）fail-closed：有腐烂 exit 1。
//     --json              机器可读 JSON（与 --no-block 正交）。
//
// Exit 码（checker 机械脊柱契约：{0,1,2,3}）:
//   0  无腐烂（或 --no-block 时报告但不红）
//   1  发现 ≥1 腐烂（枚举清单，非布尔——硬规则 3）
//   2  usage/environment error（坏参数 / 不是 workspace：无 .quay/ 目录）
//   3  NOT-EVALUATED（输入读不懂/不可得：全部清单载体都缺文件——verify worktree 无主检出运行时态）

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { repoRoot } from "./repo-root.ts";
import { fileURLToPath } from "node:url";
import { isDirectEntry, parseArgs as baseParseArgs, printJsonCompact } from "./gate-script-base.ts";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

/** 分段读取器 `carrier-retention.ts` 的绝对模块路径（单源：段排序 / `segments.json` / gunzip 只在那里
 *  实现一份）。按**本检测器自身所在目录**解析——条件命令由 `sh -c` 在载体 root 下执行，相对路径会去
 *  找调用方的 `plugin/scripts/`，在读不到时静默退化成「只有活段」（正是本任务修的那个缺陷的隐身形态）。 */
const CARRIER_RETENTION_MODULE_PATH = path.join(SCRIPT_DIR, "carrier-retention.ts");

export const DEFAULT_STALE_SECONDS = 86400; // 24h 伴生陈旧间隔（只影响 Shape B）

// ── 已知载体清单（单一正源）─────────────────────────────────────────────────────────────────────────
// 每个载体声明：groupBy 分组字段、expected 期望分组词表（Shape A 判据：期望分组缺席 = 写手分裂）、
// shapeB 是否应用速率归零对照（Shape B）、note 写手溯源。词表是【人审查过的声明】，不是从代码推导——
// 它自己的腐烂（代码加了新步骤而清单没更新）归 P4 守卫谱系管，不是本检测器管。
export interface CarrierSpec {
  /** .quay/ 下的相对路径。 */
  file: string;
  /** 记录里哪个字段的值构成分组身份。缺省 ⇒ 本载体不做分组分析（形状 A/B 不适用）。 */
  groupBy?: string;
  /** 该载体应当出现的分组词表（Shape A：缺席 = 停写）。缺省 []。 */
  expected?: string[];
  /** 是否应用 Shape B（速率归零对照）。锁事件类（acquire 后 release 可合法滞后）关掉。 */
  shapeB?: boolean;
  /** 记录里 `kind` 取此值的行**整体不计入本载体的分析**（既不入分组、不计 totalRecords）。缺省不过滤。
   *
   *  为什么需要（gap-goal-merge-execution-writes-no-step-trace）：`fan-in-step-trace.jsonl` 现在同时
   *  承载 goal→develop 并入的步骤（写手 `worker-fan-in.ts` 的 `GOAL_MERGE_TRACE_KIND = "goal-merge"`），
   *  而本检测器的 `expected` 词表与 Shape B 都是按【任务 fan-in 步骤链】定的。不跳过的两个方向都坏：
   *  ① 并入的步若与任务步同名（ff/typecheck/suite…），它会把**任务侧写手已停写**的分组刷成「仍在写」
   *     ⇒ 真腐烂被掩盖（硬规则 4b：代理量与实际偏离）；② 若另起名，goal 并入低频（可能数周一次），
   *     Shape B 会把它判成 rate-stopped ⇒ 误报（本文件头注点名的「真正低频但仍在写」误报形态）。
   *  判据用**精确等于**（⛔ 不是「有 kind 就跳过」）：既有记录都没有 `kind` 字段，任何「有 kind 即跳过」
   *  的写法都会把全部历史记录一起过滤掉——那是把「读不懂」伪装成「零腐烂」（硬规则 3b）。 */
  skipKind?: string;
  /** 记录级 `evaluated` 字段名（形状 C 的输入）。缺省 ⇒ 形状 C 不适用。 */
  evaluatedField?: string;
  /** 形状 D 的输入：这份载体读的是【持久化产物】时，记录里产物时间戳与覆盖源路径的位置。
   *  缺省 ⇒ 形状 D 不适用；此时 `artifactNotApplicable` 必须写明为什么（⛔ 不静默跳过）。 */
  artifact?: ArtifactSpec;
  /** 形状 D 不适用的理由（与 `artifact` 二选一）。 */
  artifactNotApplicable?: string;
  /** 形状 B 的机器可读裁定声明（见头注「形状 B 的裁定」）。缺省 []。 */
  adjudicated?: Adjudication[];
  /** 写手溯源——为什么这些分组【应当】在这个载体里。 */
  note: string;
}

/** 裁定的两种形态。 */
export type AdjudicationKind = "rare-by-design" | "conditional-on-input";

/** 一条机器可读的裁定声明（描述符的一部分，人审查过；⛔ 不是自由文本 note 的替代品——
 *  note 从不被判定逻辑读取，这正是本任务修的缺陷）。 */
export interface Adjudication {
  /** 被裁定的分组名（与 Shape B 的分组键精确相等）。 */
  group: string;
  kind: AdjudicationKind;
  /** 为什么缺席是正常的（一句话；空串 ⇒ 声明无效，不产生豁免）。 */
  reason: string;
  /** 仅 `conditional-on-input`：可执行的条件读数命令（在载体 root 下 `sh -c` 执行）。
   *  exit 0 ⇒ 声明的条件仍成立（缺席已解释）；exit≠0 / 超时 / spawn 失败 ⇒ 条件不成立 ⇒ 仍报腐烂
   *  （fail-closed 到「报腐烂」，不是 fail-open 到「已解释」）。 */
  conditionCmd?: string;
  /** 裁定失效时刻（ISO，必填）。过了 ⇒ 分组回到 `decayed[]`。⛔ 留空/读不懂 ⇒ 不产生豁免。 */
  reviewAfter: string;
}

/** 形状 D 的读取位置：每个「作用域」一条（覆盖源路径 + 产物时间戳 + 该作用域是否已评估）。 */
export interface ArtifactSpec {
  /** 记录里承载作用域数组的字段（如 `scopes`）。 */
  scopesField: string;
  /** 每个作用域里覆盖的源路径字段（repo 相对路径，交给 `git log -- <path>`）。 */
  sourceField: string;
  /** 每个作用域里产物时间戳字段（ISO 字符串）。 */
  artifactTsField: string;
  /** 每个作用域里的 evaluated 字段。缺省 ⇒ 用记录级 evaluated。 */
  scopeEvaluatedField?: string;
  /** 作用域名字段（报告里点名用）。缺省 `scope`。 */
  scopeNameField?: string;
  /** 「该作用域的 cycle 结论不依赖产物」的机器可读判定（gap-arch-cycle-single-directory-basis-never-due）。
   *
   *  为什么需要：有些读数的 provenance 是 LIVE 输入（`single-directory` 的 `git ls-files`），
   *  `artifactTimestamp` 只是「我们看过哪份产物」，不承载结论。此前检测器看不到这个区别 ⇒ 一条
   *  **当前**的 live 读数只要挂着旧产物时间戳就被判 stale；而写手侧为了绕开它写了一个恒为 0 的
   *  `commitsSinceArtifact`（硬规则 4：恒真的量不是测量）。
   *  `field` 取到 `equals` ⇒ 该作用域记 `artifact-independent`，**显式跳过**产物 vs 提交比较
   *  （⛔ 不是静默跳过：跳过这件事本身进读数，硬规则 3b）。
   *  缺省 ⇒ 没有这种作用域，既有比较对所有作用域生效。 */
  artifactIndependentWhen?: {
    field: string;
    equals: string | boolean;
    /** 载体自己记录的直接量字段名（live file list 的读取时刻）。缺省 ⇒ 不读取时刻，
     *  读数里显式写 `readAt:null`（「没记」而不是「等于 0」）。 */
    readAtField?: string;
  };
}

/** suite-recovery / suite-recovery-blocked 共用的条件读数（两者由同一段恢复阶梯代码写，
 *  缺席的直接成因是同一个：阶梯有没有「降档」或「耗尽」）。
 *
 *  语义：取【最近一次降档(suite-recovery) 或 耗尽(blocked)】的时刻作为窗口起点；窗口内每一条
 *  suite-incomplete 都必须**从下列三条出口之一**离场（缺一 ⇒ exit 1）：
 *   (a) 同一 task 上等到一条 suite-recovery-accepted（或 baseline-exempt）
 *       ——「恢复轮自己定论了」= certifiedRun !== null ⇒ 这两个终端分支的触发不存在；
 *   (b) 其后 120s 内同一 task 上有一条 `suite-never-started`
 *       —— **确定性成因短路**：worker-fan-in.ts:5507 `if (zeroTerminal || staticGate.red)` 的
 *       incomplete 结构上**不进恢复梯**（它写 suite-never-started 后直接返回，既不写
 *       suite-recovery，也不会走到 accepted）。这条出口由 gap-suite-incomplete-zero-terminal-
 *       not-recovery（58baaf537，2026-12-14）引入；本条件此前只建模了出口 (a) ⇒ 那之后每一条
 *       确定性成因的 incomplete 都被误读成「等不到认证」⇒ 假阳性（硬规则 5b：
 *       改了写手路径却漏改建模同一条路径的条件命令）。
 *   (c) 同一 task 上其后有一条**结论性梯子终端** `suite-recovery-blocked` /
 *       `suite-recovery-exhausted` / `suite-recovery-unsupported`
 *       —— **梯子跑完了、给出了判词**，只是判词不是「认证」。最常命中的是 `-exhausted`：
 *       worker-fan-in.ts:5551 `if (steps.length === 0)` 在原轮并发已 ≤ 地板（`recoveryConcurrencySteps`
 *       没有更低档）时写它并 `return`——它在 :5782 的 `suite-recovery-blocked` **之前**，所以
 *       「原轮并发 ≤ 地板」的轮次结构上永远写不到 blocked。这条出口由
 *       gap-instrument-decay-recovery-ladder-condition-blind-to-exhausted-exit 引入：那之前条件只建模
 *       (a)(b)，于是 2026-12-28T11:34:38.152Z（PEC-008，`terminal=725`、`missing=5`、原轮并发 8 ≤ 地板
 *       16）这条**合法进梯且 11ms 后就有结论**的 incomplete 被读成「等不到认证」⇒ 两组同时误报
 *       rate-stopped。出口 (c) 是出口 (b) 的**兄弟实例**，同一条硬规则 5b：上一次只补了当时看到的那一条。
 *       ⚠️ `blocked` 那一臂**结构上恒不成立**（窗口起点本身就是「末次 blocked」，`after` 用严格 `>`）
 *       —— 留它在词表里是为了让出口 (c) 与写手的「结论性终端」集合逐字同形，读的人不必自己再推一遍
 *       哪三个是终端；真正会命中的是 `exhausted` 与 `unsupported`。
 *   出口 (b)/(c) 读的是**写手实际写下的记录**，不是重新推导 `terminal===0 || staticCheck` 或
 *   「并发 ≤ 地板」—— 前者是直接量，后者是把写手的判定逻辑抄第二份（两份必然漂移）。
 *   ⏱ 用 `>=`：实测 never-started 与它的 incomplete 落在同一毫秒（gap-fanin-suite-two-slot-canary
 *   的 ts 逐字相同），严格 `>` 会把真实分流读成缺失。
 *
 *  ⛔ 非空转（硬规则 3b）：窗口内 `suite-incomplete` 数为 0 ⇒ exit 1。没有触发输入不是「条件成立」——
 *     那是「本组多久没写」的二次包装，正是本条件刻意不读的量（loop 真死时它也会静默为真）。
 *  ⛔ 不是「本组多久没写」的二次包装：它读的是触发输入本身，输入一变条件立刻取假。
 *  ⛔ 与检测器同口径排除 kind=goal-merge（那不是任务 fan-in 的步骤链）。 */
export const RECOVERY_LADDER_CONDITION_CMD =
  `node -e 'const fs=require("fs");const R=[];` +
  `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
  `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
  `if(r.kind==="goal-merge")continue;R.push(r)}` +
  `let start=null;` +
  `for(const r of R)if((r.step==="suite-recovery"||r.step==="suite-recovery-blocked")&&r.ts&&(!start||r.ts>start))start=r.ts;` +
  `if(!start)process.exit(1);` +
  `const after=R.filter(r=>r.ts&&r.ts>start);` +
  `const cert=after.filter(r=>r.step==="suite-recovery-accepted"||r.step==="suite-recovery-baseline-exempt");` +
  `const inc=after.filter(r=>r.step==="suite-incomplete");` +
  `const ns=after.filter(r=>r.step==="suite-never-started"&&r.ts);` +
  `const term=after.filter(r=>r.step==="suite-recovery-blocked"||r.step==="suite-recovery-exhausted"||r.step==="suite-recovery-unsupported");` +
  `if(inc.length===0)process.exit(1);` +
  `let bad=0;` +
  `for(const r of inc){` +
  `const certified=cert.some(c=>c.ts>r.ts&&c.task===r.task);` +
  `const shortCircuited=ns.some(s=>s.task===r.task&&Date.parse(s.ts)>=Date.parse(r.ts)&&Date.parse(s.ts)<=Date.parse(r.ts)+120000);` +
  `const concluded=term.some(t=>t.task===r.task&&Date.parse(t.ts)>=Date.parse(r.ts));` +
  `if(!certified&&!shortCircuited&&!concluded)bad++}` +
  `process.exit(bad===0?0:1)'`;

/** suite-incomplete 的触发输入读数（gap-instrument-decay-suite-recovery-groups-unadjudicated）。
 *
 *  触发 = 一次**原轮**的 suite 日志里带 SUITE-INCOMPLETE 标记（worker-fan-in.ts:2960 解析、:2961 判定、
 *  :2970 写本组）。同一个标记由 runner 按**同一谓词**同时落到轮次账本：`full-suite-runner.ts:4873-4878`
 *  把 `incomplete (missing/planned)` 或 `oom-killed (n)` 写进记录的 `notEvaluated`，`:5125` 的
 *  `if (incomplete || oomKilled)` 才是印标记行的条件 ⇒ `.quay/verification-round.jsonl` 是**独立于
 *  本组写手**的同源读数。本条件就数它：**有没有一轮真的没得出完整结论**。⛔ 不是「本组多久没写」的
 *  二次包装——窗口内一次 incomplete 都没有，与「本组 40h 没写」是两个量，后者由 Shape B 本身暴露。
 *
 *  ⚠️ 两个必须的结构判据（否则条件会在 OOM 风暴后恒红）：
 *  ① **恢复轮与原轮共用 runId**（worker-fan-in.ts 的 `recoverySuiteCommand` 复用同一条 suite 命令，
 *     只改 `--lane-count`/`--log-file`）⇒「同一 runId 的第一条 = 原轮，其余 = 恢复轮」是结构判据；
 *  ② 恢复轮自己即使又被 OOM 杀，也**不会**写 suite-incomplete（阶梯只写 suite-recovery）⇒ 必须排除。
 *     实测：170 条 incomplete/OOM 轮次里 105 条是恢复轮，不排除会把「修复后首次 OOM 风暴」误判成腐烂。
 *
 *  ⚠️ 时间窗 120s：实测「轮次记录落盘 → suite-incomplete 落盘」间隔 6.5–9.5s（65 个样本，p90 9.3s），
 *     12 倍余量。
 *
 * 🔴 **读取面：全历史，不是活段**（gap-instrument-decay-suite-incomplete-condition-reads-rotated-segment-only）。
 *     `.quay/verification-round.jsonl` 由 `retention:` 轮转（`carrier-retention.ts`）：一条被轮转进
 *     archive 段的原轮从活段里**消失**，而它并没有消失。旧条件 `readFileSync(".quay/verification-round.jsonl")`
 *     只读活段 ⇒ 轮转边界一旦越过末次 `suite-incomplete` 写入，活段里 `orig` 恒为 0 ⇒ `orig===0` guard 把
 *     「活段里没有触发输入」读成「声明成因已消失」⇒ 健康写手被报成 rate-stopped。**每次轮转越过末次触发
 *     都会复发**（2026-12-16 实测：活段首条 2026-12-14T19:20:09.192Z 晚于末次写入 2026-12-14T09:33:50.739Z，
 *     `orig=0` / `bad=0` / 活性臂为真 ⇒ 失败分支正是 `orig===0`，不是 `bad>0`）。
 *     ⇒ 记录一律经 `carrier-retention.ts` 导出的 `readAllRecords()`（archive 段按 `segments.json` 排序 +
 *     活段，gz 解压）。⛔ 不在本文件里再写一份段排序 / `segments.json` / gunzip 逻辑（单源纪律）。
 *     模块路径按**本检测器自身所在目录**解析：条件命令由 `sh -c` 在载体 root 下跑，相对路径会去读调用方的树。
 *
 * 窗口 = `end > 末次 suite-incomplete 写入时刻`（⛔ 不是全历史：全历史另有 2 条 2026-12-06 的历史遗留
 * 无记录原轮，早于本案的建立，恒红——它们在取证里被**打印出来并说明被窗口边界排除**，⛔ 不静默吞掉）。
 * 三条守卫，缺一即 exit 1：
 *   ① **覆盖**：可得记录的最早时刻 ≤ 末次写入；不覆盖（archive 缺失/读不懂）⇒ stderr 点名 `window not covered`
 *      （fail-closed，⛔ 不是静默放行）。
 *   ② **活性**：窗口内至少有一轮跑过——否则账本停写与写手腐烂在读数上同形。
 *   ③ **腐烂信号**：窗口内每条原轮（同 runId 的第一条）的触发，都必须等到同 task、120s 内的
 *      `suite-incomplete`；缺一条 ⇒ exit 1，并逐条点名（硬规则 3b：排除与缺失都进读数）。
 *
 * 🔴 **排除 kind=goal-merge 是【两侧】承重的，缺一侧就结构上恒 exit 1**
 *    （gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds）：
 *    **载体侧**（`inc` / `last` 的解析）排除 `kind==="goal-merge"` 记录，是历来就有的；**账本侧**（`V` / `win` / `bad`）
 *    此前**没有任何对应排除** ⇒ 条件对每一个 goal 实体在窗口内的原轮都去找一条 `task === v.taskId` 的
 *    `suite-incomplete`，而 goal-merge 的写手路径**从不写本组**（全历史 176 条里 `kind==="goal-merge"` 的是 0 条），
 *    「结构上永远找不到」⇒ 只要窗口里落进一条 goal 实体原轮，条件就恒 exit 1。2027-01-01 实测：5 条 `GOAL-927`
 *    原轮（`state:"red"` / `reason:"aborted"` / `single_phase_reason:"static-check-abort"`）把本组常驻报成 rate-stopped，
 *    而它们的 suite 失败**已经被记录**，只是记在 goal-merge 的 `step:"suite"` 名下（另一个载体，不是本组）。
 *    ⇒ 账本侧镜像同一条排除：同一趟载体解析里收集「被标为 `kind==="goal-merge"` 的实体集合」，窗口内 `taskId ∈ 集合`
 *    的原轮**不计入 `bad`**，但**逐条在 stderr 点名**（硬规则 3b：排除与缺失都进读数，⛔ 不静默吞掉）。
 *    ⛔ 判据读的是**写手写下的量**（`kind` 字段），不是 `taskId` 前缀 `GOAL-`——前缀是命名约定，换一个 goal 命名方案
 *    就静默失效（硬规则 4 推论二同族）。
 *    ⛔ 与检测器同口径排除 kind=goal-merge（那不是任务 fan-in 的步骤链）。 */
export const SUITE_INCOMPLETE_TRIGGER_CMD =
  `node --no-warnings --experimental-strip-types -e 'const fs=require("fs");const R=[];const G=new Set();` +
  `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
  `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
  `if(r.kind==="goal-merge"){if(r.task)G.add(r.task);continue}R.push(r)}` +
  `const inc=R.filter(r=>r.step==="suite-incomplete"&&r.ts);` +
  `let last=null;for(const r of inc)if(!last||r.ts>last)last=r.ts;` +
  `if(!last)process.exit(1);` +
  `const base=Date.parse(last);` +
  `const {readAllRecords}=require(${JSON.stringify(CARRIER_RETENTION_MODULE_PATH)});` +
  `const V=[];` +
  `for(const l of readAllRecords(".quay/verification-round.jsonl").lines){` +
  `let v;try{v=JSON.parse(l)}catch{continue}` +
  `if(v&&typeof v.startedAt==="string"&&Number.isFinite(Date.parse(v.startedAt)))V.push(v)}` +
  `if(V.length===0){console.error(` +
  `"window not covered: no readable round in the live segment or any archive segment");process.exit(1)}` +
  `const endMs=v=>Date.parse(v.startedAt)+(Number.isFinite(v.durationMs)?v.durationMs:0);` +
  `const earliest=Math.min(...V.map(v=>Date.parse(v.startedAt)));` +
  `if(earliest>base){console.error("window not covered: earliest readable round "+` +
  `new Date(earliest).toISOString()+" is after the last suite-incomplete write "+last+` +
  `" (archive segment missing or unreadable)");process.exit(1)}` +
  `const win=V.filter(v=>endMs(v)>base);` +
  `if(win.length===0){console.error("no round ran after the last suite-incomplete write` +
  ` — a stopped ledger and a rotted writer read the same");process.exit(1)}` +
  `const first=new Map();` +
  `for(const v of V){if(!v.runId)continue;const p=first.get(v.runId);if(!p||v.startedAt<p.startedAt)first.set(v.runId,v)}` +
  `const trig=v=>{const n=typeof v.notEvaluated==="string"?v.notEvaluated:"";` +
  `return n.indexOf("incomplete ")===0||n.indexOf("oom-killed ")===0};` +
  `let bad=0;` +
  `for(const v of win){if(first.get(v.runId)!==v)continue;if(!trig(v))continue;` +
  `const e=endMs(v);` +
  `if(G.has(v.taskId)){console.error("excluded window original round: task="+String(v.taskId)+` +
  `" startedAt="+v.startedAt+" end="+new Date(e).toISOString()+" notEvaluated="+String(v.notEvaluated)+` +
  `" (the carrier marks this entity kind=goal-merge, which structurally never writes this group - excluded, not missing)");continue}` +
  `if(!inc.some(r=>r.task===v.taskId&&Math.abs(Date.parse(r.ts)-e)<120000)){bad++;` +
  `console.error("unrecorded window original round: task="+String(v.taskId)+" startedAt="+v.startedAt+` +
  `" end="+new Date(e).toISOString()+" notEvaluated="+String(v.notEvaluated))}}` +
  `process.exit(bad===0?0:1)'`;

/** suite-recovery-accepted 的触发输入读数：**下游写手不变式**（2026-12-12 人裁定方案 A）。
 *
 *  认证有且只有两条来路——`suite-recovery-certified`（恢复轮本身就是绿的，worker-fan-in.ts:3063）与
 *  `suite-recovery-baseline-exempt`（恢复轮真红但红集与基线逐字等价，:3103）——且两者都在紧随其后的
 *  `suite-recovery-accepted`（:3150）**之前**落盘。所以本组的不变式是：
 *  「每一条 certified / baseline-exempt 记录，都必须被**同 task、时间不早于它**的
 *  `suite-recovery-accepted` 跟随」。任一前置记录没有下游 accepted ⇒ 认证写手腐烂 ⇒ 缺席无解释。
 *
 *  ⛔ 旧条件（2026-11-22 起）读的是「每一条 suite-incomplete 都必须等到 accepted / blocked」。
 *  它把「轮次被 OOM 杀、阶梯一次都没跑」误判成腐烂：2026-12-04T04:37Z 那条 `oom-killed (24)` 轮次
 *  之后 10 小时内没有任何阶梯记录，条件恒 exit 1 ⇒ 续期在结构上无效（AC2 与 AC5① 互斥的根因）。
 *  人 2026-12-12 裁定收窄为本条下游不变式（见任务体 `## Human Ruling`）。
 *  ⏱ 比较用 `>=` 不用 `>`：真实载体里两条记录会落在**同一毫秒**（66 条前置记录里只有 28 条严格晚于
 *  对应的 accepted），严格大于会把 38 条合法配对误判成缺失。
 *  ⛔ 不是「本组多久没写」的二次包装：读的是前置记录与下游 accepted 的配对关系，配不上就立刻取假。
 *  ⛔ 同时排除 kind=goal-merge。 */
export const RECOVERY_ACCEPTED_TRIGGER_CMD =
  `node -e 'const fs=require("fs");const R=[];` +
  `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
  `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
  `if(r.kind==="goal-merge")continue;R.push(r)}` +
  `const pre=R.filter(r=>r.ts&&(r.step==="suite-recovery-certified"||r.step==="suite-recovery-baseline-exempt"));` +
  `if(pre.length===0)process.exit(1);` +
  `const acc=R.filter(r=>r.step==="suite-recovery-accepted"&&r.ts);` +
  `let bad=0;` +
  `for(const p of pre)if(!acc.some(a=>a.task===p.task&&a.ts>=p.ts))bad++;` +
  `process.exit(bad===0?0:1)'`;

/** suite-recovery-baseline-exempt 的触发输入读数：**每一次认证走的是哪一条分支**。
 *
 *  本组的触发是「恢复轮完整跑完但真红、且红集与基线逐字等价、且候选自己的 Touches 测试干净」
 *  （worker-fan-in.ts:3103 在 `be.verdict.kind === "exempt"` 分支里写）。认证有且只有两条来路：
 *  `suite-recovery-certified`（恢复轮本身是绿的，:3063）或 `suite-recovery-baseline-exempt`（:3103）
 *  —— 二者必居其一，且都在紧随其后的 `suite-recovery-accepted`（:3150）**之前**落盘。
 *  因此「一条 accepted 在其前置 incomplete 之后找不到 certified 也找不到 exempt」= 认证发生在一个
 *  没有记录来路的出口上 ⇒ exempt 写手腐烂（那条 trace 被删/被改路径）。
 *  ⛔ 不是「本组多久没写」的二次包装：读的是每次认证**走的分支**；分支一变条件立刻取假。
 *  ⛔ 同时排除 kind=goal-merge。 */
export const RECOVERY_EXEMPT_TRIGGER_CMD =
  `node -e 'const fs=require("fs");const R=[];` +
  `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
  `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
  `if(r.kind==="goal-merge")continue;R.push(r)}` +
  `const acc=R.filter(r=>r.step==="suite-recovery-accepted"&&r.ts);` +
  `if(acc.length===0)process.exit(1);` +
  `let bad=0;` +
  `for(const a of acc){let prev=null;` +
  `for(const r of R)if(r.step==="suite-incomplete"&&r.task===a.task&&r.ts&&r.ts<a.ts&&(!prev||r.ts>prev))prev=r.ts;` +
  `if(prev===null){bad++;continue}` +
  `if(!R.some(r=>r.task===a.task&&r.ts&&r.ts>=prev&&r.ts<=a.ts&&` +
  `(r.step==="suite-recovery-certified"||r.step==="suite-recovery-baseline-exempt")))bad++}` +
  `process.exit(bad===0?0:1)'`;

/** baseline-red-exempt 的触发输入读数（gap-instrument-decay-baseline-red-exempt-unadjudicated；
 *  gap-instrument-decay-baseline-red-exempt-condition-stale-proxy 修正过期代理）。
 *
 *  写手 `worker-fan-in.ts:3482-3487`：主路径的既存红等价 A/B（`runBaselineEquivalence`，其 `traceVerdict`
 *  在 :2810-2820 写 `baseline-red` 步）判出 `exempt` 时，紧接着写本组。判据是纯函数
 *  `compareFailureSignatures`（:1420-1446）：**`exempt` ⇔ task 侧红签名集合 ⊆ baseline 侧红签名集合**。
 *  ⇒ 本组的真实触发是「窗口内至少一条 A/B 判 `exempt`」，与 baseline 红集**是否为空无关**：baseline 非空
 *  且 task 引入基线之外的新红（`added>0`）时，`exempt ⇔ task 红集 ⊆ baseline 红集` 同样不成立。
 *
 *  条件读的是【窗口内 A/B 判词的形态】，⛔ 不是「本组多久没写」的二次包装：
 *    ① 窗口 = 末次 `baseline-red-exempt` 之后；窗口内必须 **≥1 条 A/B**（⛔「一次 A/B 都没有」不得当作
 *       解释——那是空转真值）；
 *    ② `baselineFiles` 字段必须可读（⛔ 缺值/读不懂 ⇒ exit 1，硬规则 6/3b：没查 ≠ 合格）。⛔ 不得再检查
 *       `baselineFiles` 的取值——「baseline 为空 ⇒ exempt 不可达」是特例代理，baseline 非空 + added>0 时
 *       exempt 同样不可达（2026-10-30 实读：窗口内 4 条 A/B 全 hard-red、其中 2 条 baselineFiles=2，旧条件
 *       把「baseline 非空」误当成「exempt 可达」而恒误报 rate-stopped）；
 *    ③ 写手腐烂守卫：每条 `exempt` 的 `baseline-red` 都必须等到**同 task** 的一条收尾——主路径
 *       `baseline-red-exempt`（:3484）或恢复阶梯 `suite-recovery-baseline-exempt`（:3390）。两条都要认，
 *       因为两条路径调的是**同一个** `runBaselineEquivalence`、都会写一条 `baseline-red`；恢复阶梯的收尾
 *       不是本组 ⇒ ⛔ 不得把它读成「主路径豁免未落痕」（近名陷阱）。一条 exempt 在下一个同 task 的 A/B
 *       之前（或 EOF 前）没有收尾 ⇒ 写手腐烂 ⇒ exit 1。
 *  ⛔ 同时排除 kind=goal-merge（那不是任务 fan-in 的步骤链，与检测器同口径）。 */
export const BASELINE_RED_EXEMPT_TRIGGER_CMD =
  `node -e 'const fs=require("fs");const R=[];` +
  `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
  `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
  `if(r.kind==="goal-merge")continue;R.push(r)}` +
  `let last=null;` +
  `for(const r of R)if(r.step==="baseline-red-exempt"&&r.ts&&(!last||r.ts>last))last=r.ts;` +
  `if(!last)process.exit(1);` +
  `const W=R.filter(r=>r.step==="baseline-red"&&r.ts&&r.ts>last);` +
  `if(W.length===0)process.exit(1);` +
  `const nums=W.filter(r=>typeof r.baselineFiles==="number");` +
  `if(nums.length===0)process.exit(1);` +
  `const byTask=new Map();` +
  `for(const r of R)if(r.task&&r.ts){const a=byTask.get(r.task)||[];a.push(r);byTask.set(r.task,a)}` +
  `let bad=0;` +
  `for(const [t,recs] of byTask){` +
  `recs.sort((a,b)=>a.ts<b.ts?-1:a.ts>b.ts?1:0);` +
  `let pending=false;` +
  `for(const r of recs){` +
  `if(r.step==="baseline-red"){if(pending)bad++;pending=r.verdict==="exempt"}` +
  `else if((r.step==="baseline-red-exempt"||r.step==="suite-recovery-baseline-exempt")&&pending)pending=false}` +
  `if(pending)bad++}` +
  `process.exit(bad===0?0:1)'`;

/** 第一类「suite 绿之后的落地步骤」的条件读数（gap-instrument-decay-suite-red-blocks-landing-steps-
 *  unadjudicated）：anti-drift-land / ac-gate / ff / dark-axis / slice-readings-post 五步都位于
 *  runMechanicalFanIn 的 suite 绿块之后（suite 放行 → anti-drift-land → ac-gate → 钩子 dark-axis /
 *  slice-readings-post → ff）。它们的结构性触发是【suite 放行】；放行从未发生 ⇒ 缺席已解释。
 *
 *  条件读的是【窗口内的落地尝试与 suite 放行】，⛔ 不是「本组多久没写」的二次包装：
 *    ① 窗口 = 该组末次写入之后；窗口内必须 ≥1 次落地尝试（merge-develop / suite-start 在场，
 *       ⛔ 零尝试 = loop 死 = exit 1——空转真值不是测量，硬规则 4）；
 *    ② 窗口内不得出现一次 suite 放行（suite-end ok:true / suite-skip / suite-rerun-green /
 *       baseline-red-exempt / suite-recovery-accepted）；有放行而本组没写 ⇒ 写手腐烂 ⇒ exit 1。
 *  ⛔ 同时排除 kind=goal-merge（那不是任务 fan-in 的步骤链，与检测器同口径）。 */
export function landingStepConditionCmd(group: string): string {
  const G = JSON.stringify(group);
  return (
    `node -e 'const fs=require("fs");const R=[];` +
    `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
    `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
    `if(r.kind==="goal-merge")continue;R.push(r)}` +
    `const G=${G};` +
    `let last=null;` +
    `for(const r of R)if(r.step===G&&r.ts&&(!last||r.ts>last))last=r.ts;` +
    `if(!last)process.exit(1);` +
    `const after=R.filter(r=>r.ts&&r.ts>last);` +
    `let attempt=0;for(const r of after)if(r.step==="merge-develop"||r.step==="suite-start")attempt++;` +
    `if(attempt===0)process.exit(1);` +
    `for(const r of after)if((r.step==="suite-end"&&r.ok===true)||r.step==="suite-skip"||` +
    `r.step==="suite-rerun-green"||r.step==="baseline-red-exempt"||r.step==="suite-recovery-accepted")process.exit(1);` +
    `process.exit(0)'`
  );
}

/** rerun 的条件读数（gap-instrument-decay-suite-red-blocks-landing-steps-unadjudicated；行号与措辞
 *  于 2026-12-17 更正——旧文写「红若全是 OOM/incomplete …… rerun 结构上不可达」，该断言已为假：
 *  rerun 在最近 30 天写了 151 次，`worker-fan-in.ts:4566` 是活写手）。
 *
 *  rerun 只在 suite 红 + 非 inconclusive + 失败文件解析出 ≥1 个点名文件时写（`worker-fan-in.ts:4542`
 *  rerun-not-evaluated / `:4566` 正常路径）。
 *
 *  条件读的是【窗口内每一条 suite-end ok:false 是否都伴随 suite-incomplete】：
 *    ① 窗口 = 末次 rerun 写入之后（该组每次红都会写 ⇒ 已跑过的红自动移出窗口）；
 *    ② 每一条 suite-end ok:false 都必须等到同 task 的一条 suite-incomplete（ts 在其后）；
 *       ⛔ 出现一条没有 suite-incomplete 的普通红（本该走到 rerun）而 rerun 没写 ⇒ exit 1。
 *  ⛔ 同时排除 kind=goal-merge。 */
export const RERUN_UNREACHABLE_CONDITION_CMD =
  `node -e 'const fs=require("fs");const R=[];` +
  `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
  `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
  `if(r.kind==="goal-merge")continue;R.push(r)}` +
  `let last=null;` +
  `for(const r of R)if(r.step==="rerun"&&r.ts&&(!last||r.ts>last))last=r.ts;` +
  `if(!last)process.exit(1);` +
  `const after=R.filter(r=>r.ts&&r.ts>last);` +
  `for(const r of after)if(r.step==="suite-end"&&r.ok===false){` +
  `if(!after.some(c=>c.step==="suite-incomplete"&&c.task===r.task&&c.ts&&c.ts>r.ts))process.exit(1)}` +
  `process.exit(0)'`;

/** suite-rerun-green 的条件读数（gap-instrument-decay-suite-rerun-green-condition-misreads-not-evaluated
 *  + -file-pin-expired 之后再修，gap-instrument-decay-suite-red-blocks-landing-steps-unadjudicated）：
 *  读的是 rerun 的【可达性】，⛔ 不是「末次 green 之后 ≥1 条 rerun」的过期代理。
 *
 *  写手 worker-fan-in.ts:3590 只在 rerun 转绿时写。rerun 本身不可达（红全是 OOM/incomplete、恢复阶梯
 *  接管）⇒ 窗口内 rerun=0 ⇒ 绿分支同样不可达。条件：
 *    ① 窗口 = 末次 suite-rerun-green 写入之后；
 *    ② 窗口内 rerun 记录 0 条：证成红全是 OOM/incomplete——每一条 suite-end ok:false 都必须等到同 task
 *       的一条 suite-incomplete（⛔ 不再要求「≥1 条 rerun」：rerun 本身不可达时该代理恒 exit 1，把
 *       「声明成因消失」误报出来——本任务修的正是这个）；
 *    ③ 窗口内 rerun 记录非 0：沿用三态判据——出现 rerun-green 而没写本组 ⇒ exit 1；未知/缺失 state ⇒
 *       exit 1（不豁免，硬规则 3b）。
 *  ⛔ 不点名任何红文件实例（旧写法把实例钉进条件，该文件转绿后条件恒红，且「换了个红文件」与
 *     「写手真腐烂」在读数上同形）。
 *  ⛔ 同时排除 kind=goal-merge。 */
export const SUITE_RERUN_GREEN_CONDITION_CMD =
  `node -e 'const fs=require("fs");const R=[];` +
  `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
  `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
  `if(r.kind==="goal-merge")continue;R.push(r)}` +
  `let last=null;` +
  `for(const r of R)if(r.step==="suite-rerun-green"&&r.ts&&(!last||r.ts>last))last=r.ts;` +
  `if(!last)process.exit(1);` +
  `const after=R.filter(r=>r.ts&&r.ts>last);` +
  `const rerun=after.filter(r=>r.step==="rerun");` +
  `if(rerun.length===0){` +
  `for(const r of after)if(r.step==="suite-end"&&r.ok===false){` +
  `if(!after.some(c=>c.step==="suite-incomplete"&&c.task===r.task&&c.ts&&c.ts>r.ts))process.exit(1)}}` +
  `else{for(const r of rerun)if(r.state!=="rerun-red"&&r.state!=="rerun-not-evaluated")process.exit(1)}` +
  `process.exit(0)'`;

/** suite 红轮的 **A/B 可达性**条件读数（`baseline-red` / `develop-red-set` 共用）。
 *
 *  两个写手都在 `runBaselineEquivalence` 里（A/B 比较本身），而该函数只在**红轮没被本轮内重跑放行**
 *  时被调用。红轮离开 suite 闸的出口因此有**三条**，⛔ 不是两条：
 *    ① `SUITE-INCOMPLETE` 标记 ⇒ 走恢复阶梯（`worker-fan-in.ts:3823` 一带），不进 A/B；
 *    ② 无 incomplete、但 `runInRoundRerun` 判 `rerun-green` ⇒ 本轮按绿落地
 *      （`worker-fan-in.ts:5809 if (rerun.state === "rerun-green")`），**结构上不进入** else 分支里的
 *      `runBaselineEquivalence`（`worker-fan-in.ts:5826`）⇒ 同样不写 A/B 两组；
 *    ③ 无 incomplete、rerun 非绿 ⇒ 才真的走到 A/B（本组的触发面）。
 *  ⛔ 旧条件只数 ①②（其实只数了 ①）⇒ 把 ② 这一类**合法红轮**读成「声明成因已消失」= 仪器缺陷，
 *     不是写手腐烂（gap-instrument-decay-rate-stopped-four-groups-adjudications-expired：全载体 914
 *     条红轮里 ② 占 156 条，且最近一次的实例就在 2026-12-16T17:37Z）。
 *
 *  条件读的是【窗口内红轮的形态】，⛔ 不是「本组多久没写」的二次包装：
 *    ① 窗口 = 本组末次写入之后；窗口内必须 ≥1 条记录（⛔ 载体在本组之后一笔都没有 = loop 死，空转
 *       真值不是测量，exit 1）；
 *    ② 窗口内每一条 `suite-end ok:false` 都必须从 ①/② 之一离场：**同 task** 后续 `suite-incomplete`，
 *       或 **同 task** 后续 `rerun` 且 `state==="rerun-green"`。
 *       两者都没有（= 本该走到 A/B 却没有）⇒ exit 1 ⇒ 该组仍报腐烂（fail-closed 不变）。
 *  ⛔ 第三出口必须**按 task 关联**：⛔ 不得弱化为「窗口内存在过一条 rerun-green」——那样任一轮的
 *     rerun-green 会替所有红轮开脱，「写手真腐烂」重新变得不可见（硬规则 3b）。
 *  ⛔ 与检测器同口径排除 kind=goal-merge（那不是任务 fan-in 的步骤链）。 */
export function suiteRedGoesToRecoveryConditionCmd(group: string): string {
  const G = JSON.stringify(group);
  return (
    `node -e 'const fs=require("fs");const R=[];` +
    `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
    `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
    `if(r.kind==="goal-merge")continue;R.push(r)}` +
    `const G=${G};` +
    `let last=null;` +
    `for(const r of R)if(r.step===G&&r.ts&&(!last||r.ts>last))last=r.ts;` +
    `if(!last)process.exit(1);` +
    `const after=R.filter(r=>r.ts&&r.ts>last);` +
    `if(after.length===0)process.exit(1);` +
    `for(const r of after)if(r.step==="suite-end"&&r.ok===false){` +
    `const recovered=after.some(c=>c.step==="suite-incomplete"&&c.task===r.task&&c.ts&&c.ts>r.ts);` +
    `const landedGreen=after.some(c=>c.step==="rerun"&&c.task===r.task&&c.state==="rerun-green"&&c.ts&&c.ts>r.ts);` +
    `if(!recovered&&!landedGreen)process.exit(1)}` +
    `process.exit(0)'`
  );
}

/** `resolveTaskMergeTargetDetail` 的绝对模块 URL——条件命令 import 它，把「任务落点」这一问交回
 *  **单一解析函数**（worker-driver.ts），⛔ 不在本文件里重写 `goal_ac → AC → GOAL → ref` 的任何一环：
 *  第二份实现必然与派发侧漂移（本任务修的正是「用代理量代替那一问」的缺陷，用复制品代替同一个函数同形）。
 *  路径按**本检测器自身所在目录**解析，理由同 `CARRIER_RETENTION_MODULE_PATH`：条件命令由 `sh -c` 在载体
 *  root 下执行，相对 specifier 会去找调用方的树。 */
const MERGE_TARGET_RESOLVER_MODULE_URL = new URL("./worker-driver.ts", import.meta.url).href;

/** catch-up-develop 的条件读数（gap-cross-project-dogfood-quay-self-usage-c1-naaczr；
 *  2026-12-21 由「goal/* ref 存在性」改为**真实可达性**：gap-instrument-decay-catch-up-develop-
 *  condition-expired）。
 *
 *  写手 worker-fan-in.ts 只在 `mergeTarget !== "develop"`（任务落回 `goal/<GOAL>`）时进入这一步。
 *  `mergeTarget` 是 goal 分支当且仅当 `resolveTaskMergeTargetDetail` 的**整条链**成立：
 *      `tasks/<id>.md` 的 `goal_ac:` → `goals/<AC>.md` 的 `goal:` → `goals/<GOAL>.md` 的
 *      `status === "active"` ∧ `branch === true` → `goal/<GOAL>` ref 存在。
 *  任一环不成立 ⇒ 落 develop ⇒ 本步不可达。
 *
 *  🔴 **分支存在是必要非充分**——这正是本任务修掉的缺陷形态：`goal/*` ref 只是链的**最后一环**。
 *     2026-12-21T04:26:42Z GOAL-926 建出 `goal/GOAL-926` 之后，旧条件的第三条子句（本地 `goal/*` ref
 *     恰 0 个）当场为假 ⇒ 本组被报成 `rate-stopped`（腐烂），而当时**没有任何任务**能解析到那条分支
 *     （GOAL-926 的判据全 draft、`tasks/` 里 `goal_ac:` 指过去的 0 条）——「结构上不可达」的证明被换成了
 *     「有个 ref 在」这个代理量。反向的改法同样坏（「有分支就绿」会把写手腐烂弄瞎）。所以条件读的是
 *     **可达性本身**：窗口内是否有任务**解析到 goal 分支并已开始 fan-in**。
 *
 *  条件（全部成立才 exit 0 = 缺席已解释），读的都是活的、可重算的量：
 *    ① 载体可读 ∧ 本组有历史写入（`last`）——没有窗口就没有可解释的缺席；
 *    ② 窗口 = `last` 之后，窗口内 ≥1 条 `merge-develop`（loop 真在落地；⛔ 零尝试 = 空转真值，硬规则 4）；
 *    ③ 存储可读：`tasks/` 可列、`git rev-parse --git-dir` 成功，解析链需要时 `goals/` 可列
 *       （读不到 ≠ 零个候选，硬规则 3b/6 ⇒ exit 1）；
 *    ④ 窗口内每条 `merge-develop` 的 task 都用**同一个解析函数**判定；若有 task 解析为 `goal-branch`
 *       （= 该 task 已开始 fan-in 且落点是 goal 分支），它必须也有 `catch-up-develop` 记录（不早于它
 *       自己那条 `merge-develop`），否则 exit 1。**零个这样的 task ⇒ exit 0**。
 *
 *  ⛔ 旧第三条子句（`git branch --list 'goal/*'` 必须为空）已退役：它是可达性的代理量，且必要非充分。
 *  ⛔ 旧 reason 把「最后一次 goal 落地 … 之后 goal-merge 执行 0 次」冻结进文字：那个量不是本步的输入
 *     （`kind:"goal-merge"` 是 goal→develop 并入，任务落回 goal 分支不写它），且随载体增长变成假证据。
 *     冻结读数归 task 的 Evidence，不归常驻检测器：这里只放可重算的条件。
 *  ⛔ 与检测器同口径排除 kind=goal-merge。 */
export const CATCH_UP_DEVELOP_CONDITION_CMD =
  `node --no-warnings --experimental-strip-types --input-type=module -e '` +
  `import fs from "node:fs";import path from "node:path";import cp from "node:child_process";` +
  `import {resolveTaskMergeTargetDetail as resolve} from ${JSON.stringify(MERGE_TARGET_RESOLVER_MODULE_URL)};` +
  `const root=process.cwd();` +
  `const die=m=>{console.error(m);process.exit(1)};` +
  `let raw;try{raw=fs.readFileSync(path.join(root,".quay","fan-in-step-trace.jsonl"),"utf8")}` +
  `catch(e){die("carrier unreadable: "+e.message)}` +
  `const R=[];` +
  `for(const l of raw.split("\\n")){if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
  `if(r.kind==="goal-merge")continue;R.push(r)}` +
  `let last=null;` +
  `for(const r of R)if(r.step==="catch-up-develop"&&r.ts&&(!last||r.ts>last))last=r.ts;` +
  `if(!last)die("no catch-up-develop write: the window to explain does not exist");` +
  `const after=R.filter(r=>r.ts&&r.ts>last);` +
  `const md=after.filter(r=>r.step==="merge-develop"&&r.task);` +
  `if(md.length===0)die("no landing attempt in the window: an air-spinning window is not a measurement");` +
  `try{fs.readdirSync(path.join(root,"tasks"))}catch(e){die("task store unreadable: "+e.message)}` +
  `const g=cp.spawnSync("git",["rev-parse","--git-dir"],{cwd:root,encoding:"utf8"});` +
  `if(g.error||g.status!==0)die("git unreadable: "+String((g.error&&g.error.message)||g.stderr||"").trim());` +
  `let goalsReadable=null;` +
  `const needGoals=()=>{if(goalsReadable===null){try{fs.readdirSync(path.join(root,"goals"));` +
  `goalsReadable=true}catch(e){die("goal store unreadable: "+e.message)}}};` +
  `const started=[...new Set(md.map(r=>r.task))].sort();` +
  `const cands=[];` +
  `for(const t of started){const res=resolve(t,root);` +
  `if(res.reason==="goal-branch"){cands.push(t);continue}` +
  `if(res.reason==="task-unreadable"){` +
  `try{fs.statSync(path.join(root,"tasks",t+".md"))}` +
  `catch(e){if(e.code==="ENOENT")continue;die("task record unreadable: "+t+": "+e.message)}` +
  `die("task record exists but cannot be read: "+t)}` +
  `if(res.reason==="ac-unreadable"||res.reason==="goal-unreadable")needGoals()}` +
  `if(cands.length===0)process.exit(0);` +
  `let bad=0;` +
  `for(const t of cands){` +
  `const first=Math.min(...md.filter(r=>r.task===t).map(r=>Date.parse(r.ts)).filter(n=>Number.isFinite(n)));` +
  `const wrote=Number.isFinite(first)&&` +
  `R.some(r=>r.step==="catch-up-develop"&&r.task===t&&r.ts&&Date.parse(r.ts)>=first);` +
  `if(!wrote){bad++;console.error("goal-branch fan-in without its catch-up-develop write: task="+t)}}` +
  `process.exit(bad===0?0:1)'`;

export const MANIFEST: CarrierSpec[] = [
  {
    file: "fan-in-step-trace.jsonl",
    groupBy: "step",
    expected: [
      "merge-develop", "anti-drift", "typecheck", "scoped-gate", "doc-check",
      "anti-drift-land", "ac-gate", "ff",
      // 以下 4 个是 P5 已知案例的腐烂组：a5a301e03 把 suite 决策步骤的 trace 从共享载体改写到
      // per-run fan-in-<task>-<runId>.log，共享载体停写（writer-split），文档 §2.5 记「suite 步骤
      // 40 条，2026-08-30T01:47Z 之后停止写入」。expected 词表把它们列回来 ⇒ 缺席即报。
      "ac-precheck", "suite-start", "suite-end", "suite-skip",
    ],
    shapeB: true,
    // goal→develop 并入的步骤写进同一载体（worker-fan-in.ts GOAL_MERGE_TRACE_KIND），但它们不是任务
    // fan-in 的步骤链：本检测器的 expected 词表与 Shape B 都只对任务那批成立。⚠️ 该字面量与写手侧的
    // GOAL_MERGE_TRACE_KIND 是**两处**声明（本文件不 import 写手的模块——它是常驻检测器，不背负 fan-in
    // 子系统的加载面）；改判别键取值必须同时改这里，缺一即静默失效（本文件的词表一贯是人审查过的声明，
    // 见头注「词表是【人审查过的声明】，不是从代码推导」）。
    skipKind: "goal-merge",
    // 12 个 rate-stopped 分组的机器可读裁定：前 5 条来自 gap-fan-in-step-trace-rate-stopped-adjudication
    // （触发普查为 0 的三组、条件性不可达的一组、真回归信号一组）；接着 3 条（suite-skip /
    // suite-recovery / suite-recovery-blocked）来自 gap-instrument-decay-explained-absence-declarations
    // ——同一批分组此前已在 2026-10-22、2026-10-23 两次被**散文**裁定过，第三次才落成机制；
    // 最后 3 条（suite-incomplete / suite-recovery-accepted / suite-recovery-baseline-exempt）来自
    // gap-instrument-decay-suite-recovery-groups-unadjudicated——同一条 OOM→incomplete→恢复链的**下游**终端。
    // 再后 6 条（anti-drift-land / ac-gate / ff / dark-axis / slice-readings-post / rerun）+ suite-rerun-green
    // 的条件与 reason 重写，来自 gap-instrument-decay-suite-red-blocks-landing-steps-unadjudicated——2026-11-04T16:06
    // 起 task-introduced 红（full-suite-runner-cgroup）把每一轮 fan-in 挡死在 suite 闸，五个落地步骤与 rerun
    // 的结构性触发没有再发生。
    // catch-up-develop 由 rare-by-design 改为 conditional-on-input（gap-cross-project-dogfood-quay-self-usage-c1-naaczr）：
    // 旧 reason 冻结了一句会过期的读数（「goal-merge 执行 0 次」），且读的是与本步输入无关的量。
    // 2026-12-21 再改（gap-instrument-decay-catch-up-develop-condition-expired）：条件从「goal/* ref 存在性」
    // （可达性的**必要非充分**代理量）改为**真实可达性**——「有 task 解析到 goal 分支且已开始 fan-in」。
    // ⚠️ reviewAfter 一律是**必须重看的日期**，不是「永久白名单」——过期即回到 decayed[]。
    // ⚠️ conditional-on-input 的条件命令读的都是【载体里的触发输入】，不是「本组多久没写」：
    //    「原因仍然缺席」与「写手还活着」是两个量，条件只对前者负责；写手腐烂由 Shape B 本身暴露。
    adjudicated: [
      {
        group: "verification-round-record",
        kind: "rare-by-design",
        reason:
          "写手 worker-fan-in.ts:5341（recordDelegatedRound）只在 hungByWatchdog || spawnFailed 时补写。" +
          "2026-12-27 复核实读（源 = .quay/verification-round.jsonl 当前段 ∪ .quay/archive/verification-round.jsonl/*.gz，" +
          "经 readAllRecords 读全历史）：2026-12-14 当天共 6 条 watchdog-killed（13:51:37.860Z、13:51:39.851Z、" +
          "14:14:44.456Z、14:15:20.108Z、14:27:35.253Z、14:50:38.751Z，state=\"red\" / reason=\"watchdog-killed\"），" +
          "全部早于或等于本组末次写入 2026-12-14T15:05:42.497Z；此后（2026-12-15 → 2026-12-27）watchdog-killed " +
          "与 spawn-failed 均为 0 条。载体读数（同一时刻现读）：n=16、首条 2026-09-17T06:45:53.775Z、末次 " +
          "2026-12-14T15:05:42.497Z、静默 297.1h < 本组自身历史最大写入间隔 1227.49h（15 个间隔，中位 0.87h、" +
          "p90 188.22h、5 个 >24h）⇒ 触发确实发生过且被照写，写手活着、路径低频，不是腐烂。" +
          "⛔ 旧文的「全历史 10 轮 / 最后一次 2026-12-06T17:35:53.080Z / 末次写入 2026-12-06T17:53:44.231Z」" +
          "是 2026-12-12 的读数，已过期。",
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
      {
        group: "catch-up-develop",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts 只在 mergeTarget !== \"develop\"（任务落回 goal/<GOAL>）时进入；而 mergeTarget " +
          "是 goal 分支当且仅当 resolveTaskMergeTargetDetail（worker-driver.ts，单一解析函数）的整条链成立：" +
          "任务的 goal_ac → AC 记录的 goal → GOAL 为 active ∧ branch:true → goal/<GOAL> ref 存在。" +
          "条件命令读的是这条链的**可达性**（2026-12-21 起）：窗口内每条 merge-develop 的 task 都用同一解析" +
          "函数判定；有 task 解析为 goal-branch（已开始 fan-in 且落点就是 goal 分支）却没有本组写入 ⇒ 条件" +
          "失效、本组回到 decayed[]；零个这样的 task ⇒ 本步结构上不可达。⛔ 分支存在是**必要非充分**：" +
          "旧条件的第三条子句（本地 goal/* ref 恰 0 个）读的是可达性的代理量——一条 ref 建出来而没有任何任务" +
          "指过去时，它把健康写手报成腐烂（gap-instrument-decay-catch-up-develop-condition-expired 2026-12-21 " +
          "的实测缺陷）；反向也坏（有 ref 即绿会把写手腐烂弄瞎）。⛔ 解析链任一环的**存储**读不到（tasks/、" +
          "goals/、git）⇒ exit 1，不得与「零个候选」同值（硬规则 3b/6）。⛔ 本裁定不携带任何冻结读数：" +
          "旧文把一句「此后 goal-merge 一次也没执行」的计数写进 reason，而那个量本来就不是本步的输入" +
          "（goal-merge 是 goal→develop 并入，任务落回 goal 分支不写它），冻结之后又随载体增长变成假证据" +
          "（gap-cross-project-dogfood-quay-self-usage-c1-naaczr）。",
        conditionCmd: CATCH_UP_DEVELOP_CONDITION_CMD,
        // 分支 A（AC2 实读：goal-branch 解析数 = 0 ⇒ 真实触发仍为 0）的续期窗口：14–30 天后必须重看。
        reviewAfter: "2027-01-08T00:00:00.000Z",
      },
      {
        group: "suite-rerun-green",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:5934（2027-01-01 HEAD 实读；旧文写的 :5811 已随文件增长漂移）：" +
          "`traceSuiteEvent(\"suite-rerun-green\", …)` 在 :5934，只在 :5933 `if (rerun.state === \"rerun-green\")` " +
          "分支里、与 rerun 同一时刻写 ⇒ rerun 不转绿时本组必然静默。**这是节奏型写手，不是写手腐烂**——" +
          "判读只用两个量，复核当日都能原地重算（catch-up-develop / suite-recovery 先例）：① 末次写入时刻；" +
          "② 静默 vs **本组自身历史最大写入间隔**。2027-01-01T01:53Z 复核实读（源 .quay/fan-in-step-trace.jsonl，" +
          "与检测器同口径排除 kind=\"goal-merge\"）：末次写入 2026-12-30T18:07:02.604Z、最近 30 天 41 条、静默 " +
          "31.78h < 本组自身" +
          "历史最大写入间隔 737.62h ⇒ 静默落在它自己的节奏尾部，⛔ 不是停写（24h 只是 Shape B 的候选触发条件，" +
          "不是腐烂判据）。**窗口内的触发输入确实跑了，只是没转绿**（窗口 = 末次本组写入之后）：截至 " +
          "2027-01-01T01:53Z 现读，窗口内 step=\"rerun\" 8 条、state 逐条全为 \"rerun-red\"（0 条 rerun-green、" +
          "0 条缺失/未知），同窗口 suite-end 43 条其中 ok:false 9 条 ⇒ 「输入跑了 8 次都没转绿」与「输入一次都" +
          "没跑」在读数上不同形：前者证明绿分支在窗口内没有可达入口，只有后者才要怀疑写手。⛔ 上面这批绝对条数" +
          "（8 / 43 / 9 / 141 个间隔 / 中位 1.49h / p90 24.62h / 最大 737.62h / 15 个 >24h）各带自己的读取时刻 " +
          "2027-01-01T01:53Z，会随载体增长，复核当日必须重取，⛔ 不得照抄。条件读的是 rerun 的【可达性】：" +
          "窗口内 rerun 0 条时证成红全是 OOM/incomplete（每条 suite-end ok:false 都等到同 task 的 suite-incomplete）；" +
          "rerun 非 0 时沿用三态判据（出现 rerun-green 而没写本组、或未知/缺失 state，本裁定立即失效、回到 " +
          "decayed[]）。⛔ 不点名任何红文件实例——那会让裁定随「当前哪个文件红」翻转。" +
          "⛔ 旧文四句在 2027-01-01 实读下已为假，本版删除（留此对照，便于下次复核确认改写成立）：" +
          "（a）「截至 2026-12-17T18:20Z……全历史 126 条、最近 30 天 25 条、末次写入 2026-12-16T17:37:45.401Z、" +
          "与载体 freshest 差 24.64h」；（b）「60 天窗口内 57 个写入间隔：中位 3.16h / p90 30.68h」；" +
          "（c）「末次写入之后载体共 22 条 suite-end，其中 ok:false 仅 1 条……既没有 rerun 的触发面」；" +
          "（d）「2026-12-16T17:37:45Z 的 rerun-green 是本组最近一次写入本身，之后的窗口里没有新的 rerun-green " +
          "输入」。末次写入与窗口形态此后都已推进，这四句不再描述任何当前窗口。",
        // ⚠️ 只读、亚秒级、可证伪：窗口 = 末次 suite-rerun-green 写入之后。窗口内 rerun 0 条时读 OOM/
        //    incomplete 可达性（⛔ 不再要求「≥1 条 rerun」——rerun 本身不可达时该代理恒 exit 1，把「声明
        //    成因消失」误报出来，本任务修的正是这个）；rerun 非 0 时读三态（rerun-red / rerun-not-evaluated
        //    是合法态，rerun-green / 缺失 / 未知 fail-closed 到 exit 1）。
        // ⛔ 触发式而非实例式：⛔ 不点名任何文件（旧写法把「被声明为红的那一个文件」钉进正/负控制，
        //    于是该文件转绿后条件恒 exit 1 —— 声明的机制没变，声明的实例过期了；且「换了个红文件」与
        //    「写手真腐烂」在读数上同形，硬规则 3b）。
        // ⛔ 三态不得压成布尔（硬规则 3b）：rerun-not-evaluated 是写手明确保留的第三态，不得读成「原因消失」。
        // ⛔ 与检测器同口径排除 kind=goal-merge（那不是任务 fan-in 的步骤链）。
        conditionCmd: SUITE_RERUN_GREEN_CONDITION_CMD,
        // 2027-01-01 续期（gap-instrument-decay-suite-rerun-green-adjudication-expired-20270101）：落地日
        // + 15 天（在 14–16 天窗口内，⛔ 不是永久豁免、⛔ 不是哨兵远期）。前一次是 2026-12-17 续期的
        // 2027-01-01，已于判定时刻过期 ⇒ 本次按当日实读重新裁定后续期。到期后 Shape B 会把它打回
        // decayed[]（测试「墙钟走过 reviewAfter」负控制）。
        reviewAfter: "2027-01-16T00:00:00.000Z",
      },
      // ── 6 条新增（gap-instrument-decay-suite-red-blocks-landing-steps-unadjudicated）：2026-11-04T16:06
      //    起的 task-introduced 红（full-suite-runner-cgroup）把每一轮 fan-in 挡死在 suite 闸（suite-end
      //    ok:false → suite-incomplete → suite-recovery-blocked），没有一次 suite 放行 ⇒ 下面五个落地步骤
      //    与 rerun 的结构性触发没有再发生。⛔ 五个落地步骤共用同一条条件（落地尝试在场 + 无放行）；rerun
      //    读的是「红是否全是 OOM/incomplete」（恢复阶梯接管）。
      {
        group: "anti-drift-land",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:3674，位于 suite 绿块之后的落地步骤；只有 suite 放行（绿/skip/rerun-green/" +
          "baseline-red-exempt/recovery-accepted）后才可达。2026-11-04T16:06:54.996Z 之后每次落地尝试都在 " +
          "suite 闸被挡回（suite-end ok:false + suite-incomplete + suite-recovery-blocked），无一次放行 ⇒ " +
          "触发未发生。条件读的是窗口内【落地尝试在场 + 无 suite 放行】，不是「本组多久没写」。",
        conditionCmd: landingStepConditionCmd("anti-drift-land"),
        reviewAfter: "2026-11-22T00:00:00.000Z",
      },
      {
        group: "ac-gate",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:3676，位于 suite 绿块之后的落地步骤；只有 suite 放行后才可达。" +
          "2026-11-04T16:06:55.292Z 之后每次落地尝试都在 suite 闸被挡回（suite-end ok:false + suite-incomplete" +
          " + suite-recovery-blocked），无一次放行 ⇒ 触发未发生。条件读的是窗口内【落地尝试在场 + 无 suite 放行】。",
        conditionCmd: landingStepConditionCmd("ac-gate"),
        reviewAfter: "2026-11-22T00:00:00.000Z",
      },
      {
        group: "ff",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:3710/:3724，位于 suite 绿块之后的落地步骤；只有 suite 放行后才可达。" +
          "2026-11-04T16:06:55.458Z 之后每次落地尝试都在 suite 闸被挡回（suite-end ok:false + suite-incomplete" +
          " + suite-recovery-blocked），无一次放行 ⇒ 触发未发生。条件读的是窗口内【落地尝试在场 + 无 suite 放行】。",
        conditionCmd: landingStepConditionCmd("ff"),
        reviewAfter: "2026-11-22T00:00:00.000Z",
      },
      {
        group: "dark-axis",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in-hooks.ts:264–272（pre-flip 钩子），只有 suite 放行后 runFanInHooks 跑到 pre-flip " +
          "阶段才写。2026-11-04T16:06:55.303Z 之后每次落地尝试都在 suite 闸被挡回，钩子从未跑到 ⇒ 触发未发生。" +
          "条件读的是窗口内【落地尝试在场 + 无 suite 放行】。",
        conditionCmd: landingStepConditionCmd("dark-axis"),
        reviewAfter: "2026-11-22T00:00:00.000Z",
      },
      {
        group: "slice-readings-post",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in-hooks.ts:351（post-flip 钩子），只有 suite 放行后 flip 完成才写。2026-11-04T16:06:55.356Z" +
          " 之后每次落地尝试都在 suite 闸被挡回、从未 flip ⇒ 触发未发生。条件读的是窗口内【落地尝试在场 + 无 suite 放行】。",
        conditionCmd: landingStepConditionCmd("slice-readings-post"),
        reviewAfter: "2026-11-22T00:00:00.000Z",
      },
      {
        group: "rerun",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:4566（2026-12-17 HEAD 实读），只在 suite 红 + 非 inconclusive + 失败文件解析出 " +
          "≥1 个点名文件时写。**这是节奏型写手，不是结构上不可达**（截至 2026-12-17T18:20Z 的实读，可重算：取" +
          "同一载体上 adjudicated[].count / lastWrite 现读）：全历史 545 条、最近 30 天 151 条、末次写入 " +
          "2026-12-16T17:37:45.401Z，与载体 freshest（2026-12-17T18:16:19.503Z）差 24.64h——刚好越过 24h 伴生" +
          "阈值。60 天窗口内 344 个写入间隔：中位 0.41h / p90 5.61h / 最大 606.85h ⇒ 每轮红都写，静默跨过 24h " +
          "落在自身节奏尾部（历史最大间隔 606.85h），不是输入消失。窗口形态（同一截至时刻）：2026-12-16T17:38Z " +
          "之后载体共 22 条 suite-end，其中 ok:false 仅 1 条（2026-12-16T19:32:44.686Z task " +
          "gap-meta-report-refresh-routine），且该轮 4ms 内有同 task 的 suite-incomplete + suite-never-started" +
          "（确定性成因短路）⇒ 最近一次红轮没有进入 rerun 的触发面。条件读的是窗口内每一条 suite-end ok:false " +
          "是否都伴随同 task 的 suite-incomplete；出现无 suite-incomplete 的普通红而 rerun 没写 ⇒ 立即失效、" +
          "回到 decayed[]。⚠️ 本组缺席**不再**能由「红全是 OOM/incomplete 形态、恢复阶梯总在 rerun 之前接管」" +
          "解释：该断言在 2026-12-16T17:36Z 的普通红（task gap-routine-architecture-analysis-god-module-" +
          "goal-driver-7643-lines）上已为假——那一轮确实走到了 rerun（并判 rerun-green）。",
        conditionCmd: RERUN_UNREACHABLE_CONDITION_CMD,
        // 2026-12-17 续期：落地日 + 15 天（同 suite-rerun-green 一族：两者由同一段重跑代码写）。⛔ 不是永久豁免。
        reviewAfter: "2027-01-01T00:00:00.000Z",
      },
      {
        group: "suite-recovery-certified",
        kind: "rare-by-design",
        reason:
          "写手 worker-fan-in.ts:5684（2026-12-27 HEAD 实读）：恢复阶梯某一档干净跑完（无 incomplete 标记、" +
          "独立 exit 0）时写，是「恢复轮干净跑完」的终端分支。**今天的因果链**（2026-12-28 复核，旧文「此后每条 " +
          "suite-incomplete 都 terminal===0」已被 PEC-008 推翻）：自 2026-12-13T17:03:51.318Z 起梯子只进过" +
          "一次（2026-12-28T11:34:38.152Z 的 PEC-008，`terminal=725`），而那一轮的原轮并发 8 已 ≤ 地板 16 ⇒ " +
          "`recoveryConcurrencySteps` 返回空 ⇒ 写手在 :5551/:5561 直接写 suite-recovery-exhausted 并 return，" +
          "**一档都没跑**，certified 触发自然不发生；其余 incomplete 都是 `terminal===0` 或静态门红，被同 task 的 " +
          "suite-never-started 在 0–1ms 内短路（:5506 `zeroTerminal` / :5507 `staticGate.red` 分支）。" +
          "该上游缺席本身由 suite-recovery / suite-recovery-blocked " +
          "的未过期裁定（reviewAfter=2027-01-11）覆盖，两者的条件今天均 exit 0。复核读数" +
          "（**截至 2026-12-27T00:12Z** 现读，会随载体增长漂移）：n=40、末次写入 2026-11-10T03:18:09.876Z、" +
          "静默 1124.9h > 自身历史最大写入间隔 224.14h（39 个间隔，中位 1.66h、p90 25.73h）的 5.0 倍 " +
          "⇒ 触发未发生，不是写手腐烂。⛔ 旧文的「恢复阶梯仍发生 17 次」是 2026-12-12 的冻结计数，已为假" +
          "（2026-12-13 之后梯子只进过一次，且那一轮无档可跑）。",
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
      {
        group: "suite-recovery-new-regression",
        kind: "rare-by-design",
        reason:
          "写手 worker-fan-in.ts:5703（2026-12-27 HEAD 实读）：只在「原并发下通过的文件在更低并发下变红」时写" +
          "（suite-recovery 阶梯的 new-regression 分支，真回归信号）。**今天的因果链**（2026-12-28 复核，旧文" +
          "「此后每条 suite-incomplete 都 terminal===0」已被 PEC-008 推翻）：自 2026-12-13T17:03:51.318Z 起" +
          "梯子只进过一次（2026-12-28 的 PEC-008），那一轮因原轮并发 ≤ 地板直接 exhausted、**一档都没跑**，也就" +
          "没有「原轮通过 → 低并发红」可判；其余 incomplete 都是 `terminal===0` 或静态门红，被同 task 的 " +
          "suite-never-started 在 0–1ms 内短路。" +
          "该上游缺席本身由 suite-recovery / suite-recovery-blocked 的未过期裁定（reviewAfter=2027-01-11）覆盖，" +
          "两者的条件今天均 exit 0。复核读数（**截至 2026-12-27T00:12Z** 现读，会随载体增长漂移）：n=8、" +
          "首条 2026-10-22T01:41:45.734Z、末次写入 2026-11-07T05:00:15.230Z、静默 1195.2h > 自身历史最大" +
          "写入间隔 234.26h（7 个间隔，中位 20.62h、p90 85.60h）的 5.1 倍 ⇒ 触发未发生，不是腐烂。" +
          "⛔ 旧文的「末次之后又跑了 17 轮」是 2026-12-12 的冻结计数，已为假。",
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
      {
        group: "suite-skip",
        kind: "conditional-on-input",
        // 2026-12-30 复核续期（gap-instrument-decay-suite-skip-adjudication-expired-20261230）：旧 reviewAfter
        // 2026-12-29 已过期，且旧 reason 的**证据句**已为假（见下）。本次只换日期与理由，kind 与
        // conditionCmd 原样保留——条件今天仍 exit 0，它才是「真腐烂」的推翻器。
        reason:
          "写手 worker-fan-in.ts:6006（2026-12-30 HEAD 实读）只在 needSuite === false（codeDelta === \"\" 的 " +
          "doc-only 落地，或 reuseSkip 的 develop-advance-doc-only-reuse）时写本组，而且它一直在写。判读形态一律" +
          "【落地时刻可重算】（2026-12-30 复核实读，与检测器同口径排除 kind:\"goal-merge\"）：末次写入 " +
          "2026-12-28T19:19:54.416Z（task=gap-ac1087-calibration-red-owned-by-ac1096-undeclared-bound，" +
          "reason=doc-only-delta）；截至该次复核，安静期 ≈28.7h < 本组自身历史最大写入间隔 659.32h ⇒ 静默落在它" +
          "自己的正常节奏内（24h 伴生阈值只是 Shape B 的候选触发条件，不是腐烂证据）。⛔ 本 reason 不再冻结任何" +
          "会随载体增长的条数：旧文的全历史条数、最近 30 天条数、写入间隔中位 / p90 / >24h 间隔数、最近复核" +
          "实读的窗口内含 ff 任务数，全部是当次读数，载体一长就成了假证据；需要的量按 conditionCmd 与 " +
          ".quay/fan-in-step-trace.jsonl 现读重算。条件读的是【末次 suite-skip 之后的每一次落地】：窗口内必须" +
          "至少有一次含 ff 的落地（⛔ 零落地 = loop 死，不是解释），且任何一个含 ff 却没有 suite-start 的落地" +
          "（不是末次 suite-skip 自己那次）⇒ 本裁定立即失效、回到 decayed[]。2026-12-30 实读：conditionCmd 在" +
          "仓库根执行 exit 0（该次读数窗口内 22 个含 ff 的任务、0 个「含 ff 却无 suite-start」——这两个数属本次" +
          "读取时刻，当前值以 conditionCmd 重算为准）。",
        // ⚠️ 只读、亚秒级、可证伪：按 task 关联（runId 在生产载体里恒为 wk-prod-anchor，不能当作 run 键），
        //    并要求窗口内至少一次落地（⛔ 不用「零落地」这种空转真值换绿）。
        // ⛔ 与检测器同口径排除 kind=goal-merge：那不是任务 fan-in 的步骤链（见描述符 skipKind 注释）。
        conditionCmd:
          `node -e 'const fs=require("fs");const R=[];` +
          `for(const l of fs.readFileSync(".quay/fan-in-step-trace.jsonl","utf8").split("\\n")){` +
          `if(!l.trim())continue;let r;try{r=JSON.parse(l)}catch{continue}` +
          `if(r.kind==="goal-merge")continue;R.push(r)}` +
          `let last=null;` +
          `for(const r of R)if(r.step==="suite-skip"&&r.ts&&(!last||r.ts>last.ts))last=r;` +
          `if(!last)process.exit(1);` +
          `const seen=new Map();` +
          `for(const r of R){if(!r.ts||r.ts<=last.ts||!r.task)continue;` +
          `const e=seen.get(r.task)||{ff:false,start:false};` +
          `if(r.step==="ff")e.ff=true;if(r.step==="suite-start")e.start=true;seen.set(r.task,e)}` +
          `let ff=0,bad=0;` +
          `for(const [t,e] of seen){if(!e.ff)continue;ff++;if(t!==last.task&&!e.start)bad++}` +
          `process.exit(ff>0&&bad===0?0:1)'`,
        // 2026-12-30 续期：落地日 + 14 天（既有先例：2026-12-14 复核 → 2026-12-29；2026-12-28 复核 → 2027-01-11）。
        // ⛔ 不是永久豁免：到期后 Shape B 会把它打回 decayed[]（见测试「墙钟走过 reviewAfter」负控制）。
        reviewAfter: "2027-01-13T00:00:00.000Z",
      },
      {
        group: "suite-recovery",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:5615/:5628/:5644/:5663（2026-12-28 HEAD 实读）只在某个恢复档返回 " +
          "no-conclusion 或 not-run（**降档**）时写——即梯子真的往下走了一档。**窗口内每一条 suite-incomplete " +
          "必须从三条出口之一离场**（第三条 2026-12-28 补入，取代旧文只写 (a)(b) 的建模）：" +
          "(a) 同 task 后续的 suite-recovery-accepted / suite-recovery-baseline-exempt —— 恢复轮自己定论了；" +
          "(b) 其后 120s 内同 task 的 suite-never-started —— worker-fan-in.ts:5506-5507 " +
          "`const zeroTerminal = incompleteMarker.terminal === 0; if (zeroTerminal || staticGate.red)` 的" +
          "确定性成因短路，这类 incomplete 结构上进不了梯子（写 never-started 后直接 return）；" +
          "(c) 同 task 后续的**结论性梯子终端** suite-recovery-blocked / suite-recovery-exhausted / " +
          "suite-recovery-unsupported —— 梯子跑完了、给出了判词，只是判词不是认证。**分工**：原轮并发已 ≤ 地板" +
          "（`recoveryConcurrencySteps` 没有更低档）时，写手在 :5551 `if (steps.length === 0)` / :5561 写 " +
          "suite-recovery-exhausted 后 return " +
          "⇒ 这类轮次结构上永远走不到 :5782 的 suite-recovery-blocked。**本组今天的缺席**由「需要降档的轮次极少、" +
          "而那一次没有更低档可降」解释：窗口起点 2026-12-13T17:03:51.318Z 之后唯一进梯的 incomplete 是 " +
          "2026-12-28T11:34:38.152Z 的 PEC-008（terminal=725、missing=5、原轮并发 8、ladder=[64,48,32,16]），" +
          "它在 11ms 后被同 task 的 suite-recovery-exhausted 收尾（出口 (c)）；窗口内其余 incomplete（terminal=0 " +
          "或静态门红）全部被同 task 的 suite-never-started 在同一毫秒分流（出口 (b)）。判读形态（可复算：" +
          "末次写入时刻 + 静默 vs 本组历史最大写入间隔，⛔ 不写条数——它随载体增长漂移，catch-up-develop 先例）：" +
          "截至 2026-12-28T21:20Z 现读，本组末次写入 2026-12-13T17:03:51.318Z、静默 ≈364h 仍小于本组历史最大" +
          "写入间隔 616.9h ⇒ 静默未超出自身节奏。出口 (c) 与出口 (b) 是同一条原则的兄弟实例（硬规则 5b：" +
          "上一次只补了当时看到的那一条），由 gap-instrument-decay-recovery-ladder-condition-blind-to-" +
          "exhausted-exit 补入。任一出口都不满足、或窗口内一条 incomplete 都没有 ⇒ 本裁定立即失效、回到 decayed[]。",
        // ⚠️ 窗口起点 = 本组最近一次写入与 blocked 最近一次写入的**较大者**（两者由同一段阶梯代码写，
        //    任一发生都意味着阶梯确实动了 ⇒ 之前的 incomplete 已被那次动作解释）。窗口内只要有一条
        //    incomplete 三条出口都没走通，就说明恢复轮既没自己定论、也没给出结论性终端——那正是腐烂该露头的形状。
        conditionCmd: RECOVERY_LADDER_CONDITION_CMD,
        // 2026-12-28 续期：落地日 + 14 天（既有先例：2026-12-14 复核 → 2026-12-29/30）。⛔ 不是永久豁免：
        // 到期后 Shape B 会把它打回 decayed[]（AC6② 的负控制钉的就是这一臂）。
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
      {
        group: "suite-recovery-blocked",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:5782（2026-12-28 HEAD 实读）只在 certifiedRun === null（跑完所有档、" +
          "没有任何一档给出完整判词）时写。**缺席的直接成因与 suite-recovery 同一个**（2026-12-28 复核，" +
          "取代旧文「每条 incomplete 都等到了认证」的单出口建模）：窗口起点 2026-12-13T17:03:51.318Z 之后" +
          "**进过梯子的轮次只有一次**（PEC-008），而它因为原轮并发 8 已 ≤ 地板 16 没有更低档可降，" +
          "写手在 :5551/:5561 走 `steps.length === 0` 分支写 suite-recovery-exhausted 并 return —— " +
          "**结构上到不了本组的 :5782**。这不是「跑完而无判词」，是「根本没有档可跑」，两种结论由写手用" +
          "两条不同的记录区分，⛔ 不该把前者当成后者。窗口内其余 incomplete 都是 `terminal===0` 或静态门红，" +
          "被 worker-fan-in.ts:5506-5507 的 `zeroTerminal` 确定性成因短路写成同 task 的 suite-never-started" +
          "（梯子一次都没跑）。" +
          "判读形态（可复算：末次写入时刻 + 静默 vs 本组历史最大写入间隔，⛔ 不写条数——随载体增长漂移，" +
          "catch-up-develop 先例）：截至 2026-12-28T21:20Z 现读，本组末次写入 2026-12-13T17:03:51.318Z、" +
          "静默 ≈364h 仍小于本组历史最大写入间隔 616.1h ⇒ 未超出自身节奏。条件与 suite-recovery 同一条：" +
          "窗口内每条 suite-incomplete 必须走 (a) 同 task 后续的 suite-recovery-accepted / " +
          "suite-recovery-baseline-exempt 认证、(b) 120s 内同 task 的 suite-never-started " +
          "分流、或 (c) 同 task 后续的结论性梯子终端（suite-recovery-blocked / suite-recovery-exhausted / " +
          "suite-recovery-unsupported）；" +
          "否则 —— 或窗口内一条 incomplete 都没有 —— 本裁定立即失效、回到 decayed[]。",
        conditionCmd: RECOVERY_LADDER_CONDITION_CMD,
        // 2026-12-28 续期：落地日 + 14 天。
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
      // ── 后 3 条：OOM→incomplete→恢复阶梯那条因果链的**下游**（gap-instrument-decay-suite-recovery-
      //    groups-unadjudicated）。上游 4 组（suite-skip / suite-recovery / suite-recovery-blocked /
      //    suite-recovery-certified…）已由前两条任务裁定；这 3 组是同一个 `if (incompleteMarker !== null)`
      //    的终端分支，2026-10-23 / 2026-10-25 两次被**散文**裁定过、第三次才落成机制（硬规则 5b 的兄弟
      //    实例遗漏形态）。⛔ 三条条件读的都是【触发输入】，不是「本组多久没写」。
      {
        group: "suite-incomplete",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:5557（2027-01-01 HEAD 实读；旧文写的 :5476 / :5427 / :4748 已随文件增长漂移），" +
          "进入条件是 :5558 `if (incompleteMarker !== null)`，标记由 :5557 " +
          "`extractSuiteIncompleteMarker(suiteLogText)` 产出（判定函数本体 :902）——即本轮 suite 日志里带了" +
          " runner 印的 SUITE-INCOMPLETE 标记（`oom-killed (n)` / `incomplete (missing/planned files)`），:5567 写本组。" +
          "同一谓词由 runner 独立落进 .quay/verification-round.jsonl 的" +
          "`notEvaluated` 字段（full-suite-runner.ts 的 `notEvaluated` 表达式与 `if (incomplete || oomKilled)` " +
          "才印标记行 ⇒ 同源）" +
          "⇒ 条件读的是**轮次账本**：只要窗口（末次本组写入之后）内出现一条【原轮】（同 runId 的第一条——" +
          "恢复轮与它共用 runId）`notEvaluated` 以 `incomplete `/`oom-killed ` 开头、而载体里 120s 内没有对应的" +
          "suite-incomplete，就说明「一轮真的没得出完整结论」却没有被记录 ⇒ 本裁定立即失效、回到 decayed[]。" +
          "⚠️ 账本读数必须经 `readAllRecords()` 走 live ∪ archive：retention 会把末次触发轮移进 .gz 归档，" +
          "只读活段会让 `orig=0` 恒 exit 1（2026-12-16 已实测过这条缺陷）。" +
          "🔴 **读数人群：载体侧与账本侧同口径排除 `kind:\"goal-merge\"`，两侧都是承重的**" +
          "（gap-instrument-decay-suite-incomplete-condition-counts-goal-merge-rounds）。" +
          "goal-merge 的 suite 步骤**从不写本组**——可重算：.quay/fan-in-step-trace.jsonl 里 " +
          "`step===\"suite-incomplete\"` 且 `kind===\"goal-merge\"` 的记录数（2027-01-01 实读 = 0）——" +
          "所以账本侧若不做同一条排除，条件会对每个 goal 实体在窗口内的原轮去找一条**结构上不可能存在**的对应记录 ⇒ 恒 exit 1。" +
          "排除的轮次逐条进 stderr（判词 `excluded window original round:`），⛔ 不静默吞掉；" +
          "排除读的是载体自己写下的 `kind` 字段，⛔ 不是 `taskId` 前缀 `GOAL-`（那是命名约定，换命名方案就静默失效）。" +
          "判读形态（**可复算，⛔ 不写条数**——随载体增长漂移，catch-up-develop 先例）：" +
          "末次写入时刻 + 静默 vs 本组自身历史最大写入间隔。截至 2027-01-02T10:20Z 现读：" +
          "本组末次写入 2026-12-28T21:24:09.851Z、静默 ≈108.9h，本组自身历史最大写入间隔 574.98h" +
          "（可直接重算：本组相邻写入时刻之差的最大值）⇒ 未超出自身节奏；" +
          "同刻 conditionCmd 在生产载体上实跑 exit 0 ⇒ 窗口内没有未被记账的**任务链**原轮 incomplete，成因仍成立。",
        // ⚠️ 只读、可证伪、单趟；⛔ 恢复轮必须排除（它们自己也 OOM 时不写本组，留着会让条件在风暴后恒红）。
        // ⏱ 实测 ≈3.1s（14MB 载体 + 12MB 账本），与加排除前逐次对照无差；排除是同趟 Set 命中，无第二次文件读。
        conditionCmd: SUITE_INCOMPLETE_TRIGGER_CMD,
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
      {
        group: "suite-recovery-accepted",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:5812（2026-12-27 HEAD 实读；旧文写的 :3150 已随文件增长漂移），只在恢复阶梯" +
          "的某一档给出**完整判词**（certifiedRun !== null ⇒ 认证）时写；它与 :5724 的 baseline-exempt 同在 " +
          "`if (incompleteMarker !== null)` 阶梯内部（:5467），没有 incomplete 就结构上不可达。" +
          "条件读的是**下游写手不变式**（2026-12-12 人裁定方案 A 取代旧读数）：认证只有两条来路——" +
          "suite-recovery-certified（:5684）或 suite-recovery-baseline-exempt（:5724）——且都在紧随其后的 " +
          "suite-recovery-accepted（:5812）之前落盘 ⇒ 每一条前置记录都必须被**同 task、时间不早于它**的 accepted" +
          "跟随；任一前置缺下游 ⇒ 认证写手腐烂 ⇒ 本裁定立即失效、回到 decayed[]。" +
          "⏱ 用 `>=`：真实载体里前置记录与 accepted 常落在同一毫秒（严格晚于 accepted 的是少数），用 `>` 会把" +
          "健康写手报成腐烂。2026-12-27 复核：conditionCmd 在生产载体上实跑 exit 0 ⇒ 不变式成立。" +
          "⛔ 旧条件（每条 suite-incomplete 都必须等到 accepted/blocked）已按该裁定退役——它把「轮次被 OOM 杀、" +
          "阶梯一次都没跑」误判为腐烂（2026-12-04T04:37Z 那条 oom-killed 轮次之后 10 小时无阶梯记录，条件恒 exit 1）。",
        conditionCmd: RECOVERY_ACCEPTED_TRIGGER_CMD,
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
      {
        group: "suite-recovery-baseline-exempt",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:5724（2026-12-27 HEAD 实读；旧文写的 :3103 已随文件增长漂移），在 " +
          "`be.verdict.kind === \"exempt\"`（恢复轮红集与基线逐字等价）且候选自己的 Touches 测试干净时写；" +
          "同样只在 incomplete 阶梯内部可达（:5467）。条件读的是「每一次认证**走的哪条分支**」：认证只有两条" +
          "来路——suite-recovery-certified（:5684，恢复轮本身就是绿的）或 suite-recovery-baseline-exempt" +
          "（:5724，本组）——且都落盘在紧随其后的 suite-recovery-accepted（:5812）之前。任何一条 accepted 在其" +
          "前置 incomplete 之后两条来路都找不到 ⇒ 认证发生在一个没有记录的出口上 ⇒ 本组写手腐烂（那段 trace 被" +
          "删/改路径）⇒ 本裁定立即失效、回到 decayed[]。2026-12-27 复核：conditionCmd 在生产载体上实跑 exit 0 " +
          "⇒ 每条 accepted 的前置都能在两条来路中找到。",
        conditionCmd: RECOVERY_EXEMPT_TRIGGER_CMD,
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
      {
        group: "baseline-red-exempt",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:5828（2026-12-16 HEAD 实读；旧行号 :3482-3487 已漂移）：:5826 " +
          "`baselineEquivalence = await runBaselineEquivalence(suiteLogText, failedTestFiles, deltaList)` 之后，" +
          ":5827 `if (baselineEquivalence !== null && baselineEquivalence.verdict.kind === \"exempt\")` 成立即写" +
          "本组——**主路径**的既存红等价 A/B 出口。判据是纯函数 compareFailureSignatures（:1759），" +
          "exempt ⇔ task 红集 ⊆ baseline 红集 ⇒ 本组的真实触发是" +
          "「窗口内至少一条 A/B 判 exempt」，与 baseline 红集是否为空无关——baseline 非空且 task 引入基线之外" +
          "的新红（added>0）时 exempt 同样不可达。节奏读数（**截至 2026-12-16T13:10Z**，⛔ 不是冻结常量：" +
          "每个数都会随载体增长，需要现读时取同一载体上 adjudicated[].count 与检测器输出）：共 127 条、" +
          "首条 2026-10-13T00:53:58.455Z、末次写入 2026-12-13T22:46:48.320Z、最近 30 天 37 条，" +
          "126 个写入间隔中位 0.55h / p90 13.68h / 最大 782.36h（其中 8 个 >24h）= 主流终端分支，" +
          "不是 rare-by-design。条件读的是【窗口内 A/B 判词的形态】：" +
          "末次本组写入之后必须 ≥1 条 A/B（⛔ 零 A/B 不是解释）、baselineFiles 字段可读（⛔ 缺值/读不懂即" +
          "fail-closed，不检查其取值——baseline 是否为空不是 exempt 可达性的判据）、且每条 exempt 的" +
          "baseline-red 都必须等到同 task 的收尾（主路径 baseline-red-exempt 或恢复阶梯" +
          "suite-recovery-baseline-exempt——两条路径共用同一个 runBaselineEquivalence，恢复阶梯的收尾⛔ 不得被" +
          "读成主路径写手腐烂）。任何一条不成立 ⇒ 本裁定立即失效、回到 decayed[]。",
        conditionCmd: BASELINE_RED_EXEMPT_TRIGGER_CMD,
        reviewAfter: "2027-01-02T00:00:00.000Z",
      },
      {
        // gap-instrument-decay-rate-stopped-baseline-red-exempt-expired-and-suite-never-started-unregistered
        // ——同载体上由 gap-suite-incomplete-zero-terminal-not-recovery（58baaf537，2026-12-14）新增的写手组，
        //    此前**没有任何裁定**（grep 计数 0）⇒ 检测器每轮只能给出 detail:null 的裸 rate-stopped。
        //    本组不登记 conditionCmd：窗口内父输入（suite-incomplete）为 0 条，条件臂按「空转真值不是测量」
        //    必然 exit 1，不能用作 explained-absent（⛔ 不把 exit 1 的臂写成裁定）。
        group: "suite-never-started",
        kind: "rare-by-design",
        reason:
          "写手 worker-fan-in.ts:5484（2026-12-16 HEAD 实读；立案时记作 :5428-5448，此后文件增长已漂移）位于" +
          "确定性成因短路的**终端分支**：:5470 `const zeroTerminal = incompleteMarker.terminal === 0;`、" +
          ":5471 `if (zeroTerminal || staticGate.red) {` ⇒ 写 suite-never-started（:5484）后 :5497 " +
          "`return failSuite(...)` 直接返回 ⇒ `terminal===0` 或静态门红的 incomplete 结构上进不了恢复梯" +
          "（gap-suite-incomplete-zero-terminal-not-recovery，58baaf537 引入）⇒ 只在例外路径可达。" +
          "触发形态（**截至 2026-12-16T13:10Z** 的实读，共 2 条，都在 2026-12-14）：" +
          "① 2026-12-14T06:13:06.596Z task gap-worker-premerge-dead-set-check terminal=0 planned=718 " +
          "staticCheck=true（failed checker kernel-sibling-resolution-check exit=1）；" +
          "② 2026-12-14T09:33:50.739Z task gap-fanin-suite-two-slot-canary terminal=0 planned=1160。" +
          "两条都与同 task 的 suite-incomplete 落在 0–1ms 内（实测 +1ms / +0ms）——分流是同一段代码的同一轮。" +
          "父输入类节奏：suite-incomplete 自本组末次写入（2026-12-14T09:33:50.739Z）之后 **0 条**；" +
          "它自身的间隔（截至同一时刻，n=167 条记录 / 166 个间隔）中位 0.66h / p90 18.72h / 最大 574.98h，" +
          "其中 12 个 >24h ⇒ 51.6h 的静默 < 其历史最大间隔 574.98h，且 >24h 的间隔在历史上出现 12 次，" +
          "远未耗尽自身节奏、写手也未消失。**结论：rare-by-design，不是 writer rot**——写手路径在场，且触发在 " +
          "51.6h 前实际发生过两次。⛔ 本字段不写会随载体增长漂移的冻结计数；上面每个数字都带「截至」时刻。",
        reviewAfter: "2027-01-02T00:00:00.000Z",
      },
      // ── 3 条新增（gap-instrument-decay-rate-stopped-blind-to-carrier-idle-window）──────────────────
      //    `baseline-red` / `develop-red-set` 的写手都在 `runBaselineEquivalence` 内，而该函数只在红轮**没被
      //    前两条出口接管**时被调用：SUITE-INCOMPLETE 的红轮走恢复阶梯，本轮内 rerun-green 的红轮直接落绿块
      //    （`worker-fan-in.ts:5809` / A/B 调用点在 `:5826` 的 else 分支）。
      //    ⚠️ 2026-12-17 更正（gap-instrument-decay-rate-stopped-four-groups-adjudications-expired）：旧文写
      //    「输入不可达 / 结构性缺席」并引用 2026-11-08 的 6/6 读数——该断言已为假（四组最近 30 天分别写了
      //    151 / 25 / 126 / 91 次；且 rerun-green 这条**第三出口**当时没被条件数进去，把 156 条合法红轮判成
      //    腐烂）。现在这两条裁定只声明【节奏 + 窗口形态】，条件读的是三条出口中前两条的可达性。
      //    ⛔ 这与「静默期第三态」是两件事：第三态说「当下分不清」，裁定说「窗口内红轮都从前两条出口离场」。
      //    第三态先判，静默期过后这两条裁定才轮到（见头注）。
      {
        group: "baseline-red",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:4606（2026-12-17 HEAD 实读）在 runBaselineEquivalence 内（A/B 等效性比较），" +
          "该函数只在红轮**没被前两条出口接管**时被调用：带 SUITE-INCOMPLETE 标记的红轮走恢复阶梯；本轮内重跑" +
          "判 rerun-green 的红轮在 worker-fan-in.ts:5809 直接落绿块，`runBaselineEquivalence`（:5826）只在它的" +
          "else 分支里 ⇒ 两条出口都不写 A/B。**本组是节奏型写手，不是结构上不可达**（截至 2026-12-17T18:20Z 的" +
          "实读，可重算：取同一载体上 adjudicated[].count / lastWrite 现读）：全历史 363 条、最近 30 天 126 条、" +
          "末次写入 2026-12-16T16:38:13.189Z，与载体 freshest（2026-12-17T18:16:19.503Z）差 25.64h——刚好越过 " +
          "24h 伴生阈值。60 天窗口内 326 个写入间隔：中位 0.39h / p90 6.24h / 最大 606.84h ⇒ 每轮走到 A/B 的红" +
          "都写，静默跨过 24h 是自身节奏尾部，不是输入消失。窗口形态（同一截至时刻）：2026-12-16T17:38Z 之后 " +
          "22 条 suite-end 里 ok:false 仅 1 条（2026-12-16T19:32:44.686Z task gap-meta-report-refresh-routine，" +
          "4ms 内有同 task 的 suite-incomplete + suite-never-started）；而最近一次真正走到 A/B 之前的普通红 " +
          "（2026-12-16T17:36:45.151Z，task gap-routine-architecture-analysis-god-module-goal-driver-7643-" +
          "lines）被同 task 的 rerun-green 放行 ⇒ A/B 没有触发面。条件读的是【窗口内红轮的三条出口】：每条 " +
          "suite-end ok:false 必须等到同 task 的 suite-incomplete **或** 同 task 的 rerun-green；两者都没有 ⇒ " +
          "本裁定立即失效、回到 decayed[]。⛔ 不是「本组多久没写」的二次包装。",
        conditionCmd: suiteRedGoesToRecoveryConditionCmd("baseline-red"),
        // 2026-12-17 续期：落地日 + 18 天。⛔ 不是永久豁免：到期后回到 decayed[]（负控制见测试）。
        reviewAfter: "2027-01-04T00:00:00.000Z",
      },
      {
        group: "develop-red-set",
        kind: "conditional-on-input",
        reason:
          "写手 worker-fan-in.ts:4850（2026-12-17 HEAD 实读），与 baseline-red 在**同一个** " +
          "runBaselineEquivalence 里（:4606 写 baseline-red、:4850 写 develop-red-set）⇒ 同生同灭：红轮被恢复" +
          "阶梯（suite-incomplete）或本轮内 rerun-green 接管时，两组的触发一起不发生。" +
          "2026-12-17 复核：本组 146 条、最近 30 天 91 条、末次写入 2026-12-16T16:38:13.192Z，与载体 freshest " +
          "差 25.64h；60 天窗口内 145 个写入间隔中位 0.43h / p90 10.11h / 最大 756.79h ⇒ 节奏型，不是腐烂。" +
          "窗口形态同 baseline-red（2026-12-16T17:38Z 之后 22 条 suite-end、1 条红，且那一条有同 task " +
          "suite-incomplete 分流；之前的普通红由 rerun-green 放行）。条件与 baseline-red 同一条读数（窗口内" +
          "红轮是否都从前两条出口离场），⛔ 不是「本组多久没写」。",
        conditionCmd: suiteRedGoesToRecoveryConditionCmd("develop-red-set"),
        // 2026-12-17 续期：落地日 + 18 天（与 baseline-red 同一条件、同一写手 ⇒ 同一复核窗）。
        reviewAfter: "2027-01-04T00:00:00.000Z",
      },
      {
        group: "suite-recovery-exhausted",
        kind: "rare-by-design",
        reason:
          "写手 worker-fan-in.ts:5551 的 `if (steps.length === 0)` 分支（2026-12-27 HEAD 实读；写 " +
          "`suite-recovery-exhausted` 于 :5561）：原轮并发已在地板，`recoveryConcurrencySteps(originalConcurrency)` " +
          "返回空 ⇒ 梯子上没有更低的档可降。⚠️ **两条都叫 \"exhausted\" 的终端分支不是同一条**，复核时必须分开读：" +
          "① 本组（:5551，`steps.length === 0`）= 原轮并发**已经在地板**，无可降之档；" +
          "② `suite-recovery-blocked`（:5749，`certifiedRun === null`）= 整条梯子**跑完了**但没有任何一档给出" +
          "完整判词（判词逐字 \"no declared rung produced a complete verdict\"），它的 reason 里也会出现 " +
          "\"recovery exhausted at floor concurrency\"。2026-12-27 复核实读：本组末次写入 " +
          "2026-11-06T13:27:15.265Z 之后，载体里 reason 含该串的 12 条记录**全部**是 `suite-recovery-blocked`、" +
          "`steps` 非空（都是 `[16]`）且 `originalConcurrency` ∈ {18,22,23,24} > 16 ⇒ 它们属于 ②，不是本组 ①。" +
          "本组自身 n=1 ⇒ 不编造间隔分布，只做上游归因：恢复梯自 2026-12-13T17:03:51.318Z 起未被进入" +
          "（此后每条 suite-incomplete 都 `terminal===0` 且被同 task 的 suite-never-started 在 0–1ms 内短路），" +
          "该上游缺席本身由 suite-recovery / suite-recovery-blocked 的未过期裁定（reviewAfter=2026-12-30）覆盖。" +
          "⇒ 触发未发生，不是腐烂。",
        reviewAfter: "2027-01-11T00:00:00.000Z",
      },
    ],
    note:
      "worker-driver.ts 机械 fan-in 步骤链。前 8 个经 step()/appendFanInStepTrace 写共享载体；" +
      "后 4 个（ac-precheck/suite-*）自 a5a301e03 起被 trace() 改写到 per-run 日志，" +
      "共享载体停写而伴生步骤（merge-develop/typecheck/scoped-gate/ff）仍在写——P5 的字面实例。" +
      "【罕见但活着的例外路径，不是腐烂】verification-round-record：仅当本轮 suite 无结论" +
      "（看门狗 SIGKILL / 从未 spawn）时 force 写一条（worker-fan-in.ts recordDelegatedRound）；" +
      "quay 形态（suite_runner: quay-buckets）下普通红/绿轮由 full-suite-runner 入账、不走本组。" +
      "catch-up-develop：仅当 fan-in 的 mergeTarget ≠ develop（goal 分支落地）时才有这一步。" +
      "suite-recovery-blocked：仅当 suite 恢复阶梯耗尽（64/48/32 都无完整判词）时才写。" +
      "suite-incomplete / suite-recovery-accepted / suite-recovery-baseline-exempt：同一条 " +
      "incomplete 标记的下游终端（原始轮记录 / 阶梯认证 / 基线等价认证），触发未发生即结构性缺席。",
  },
  {
    file: "fan-in-lock-events.jsonl",
    groupBy: "event",
    expected: ["acquire", "release"],
    shapeB: false, // acquire 后 release 可合法滞后（当前持锁），Shape B 会把持锁误报为停写
    note:
      "fan-in 锁事件账本：acquire 与 release 应成对出现。只按 Shape A 判「两种事件都在写」；" +
      "不在 Shape B 上判速率——持锁时长可变，release 末次时刻落后 acquire 是正常态。",
  },
  {
    // gap-instrument-decay-check-unwired-and-blind-to-content-dark：形态 C 的实测载体——25/25 条
    // record-level evaluated:false（首条 2026-10-18T10:25Z），载体照常写入但写进去的全是「未评估」。
    // 形态 D 的实测载体——src scope 读「已评估、0 环」，读的是 2026-10-21T16:17Z 的产物，而目录环在
    // 16:26Z/16:27Z 才被提交引入 ⇒ 与真正的健康读数从外部看完全相同。
    file: "arch-cycle-history.jsonl",
    evaluatedField: "evaluated",
    artifact: {
      scopesField: "scopes",
      sourceField: "source",
      artifactTsField: "artifactTimestamp",
      scopeEvaluatedField: "evaluated",
      scopeNameField: "scope",
      // gap-arch-cycle-single-directory-basis-never-due: a `single-directory` scope's cycle count comes
      // from `git ls-files` at read time, NOT from the persisted artifact — so an old
      // `artifactTimestamp` is provenance, not evidence that the reading is stale. Without this the
      // detector reported `scripts` stale every round while the carrier simultaneously reported it as
      // a current reading (`commitsSinceArtifact:0`), i.e. the two readings disagreed by construction.
      artifactIndependentWhen: { field: "basis", equals: "single-directory", readAtField: "fileListReadAt" },
    },
    note:
      "arch-cycle-report 例程每轮追加一行。记录级 evaluated 是「全部作用域都可读」；作用域级 evaluated " +
      "是「这一作用域可读」。形态 D 取**最后一条含已评估作用域**的记录（记录级 false 只表示并非全部" +
      "作用域可读，不表示什么都没评估）。作用域 source 是 repo 相对路径 ⇒ D 的对照量是 git 提交时刻。" +
      "作用域 basis=single-directory 时读数是 live 文件列表派生的 ⇒ 标 artifact-independent，不做" +
      "「产物 vs 最新提交」比较（⛔ 跳过本身进读数）。",
  },
  {
    // AC1 的负对照：31/31 条 evaluated:true ⇒ 形状 C 必须不命中（而不是「样本刚好绿」）。
    file: "arch-coverage-history.jsonl",
    evaluatedField: "evaluated",
    artifactNotApplicable:
      "记录不含『产物时间戳 + 覆盖源路径』对（analyzedBy 是 archguard scope key，不是产物时间）⇒ 形状 D 无输入",
    note:
      "arch-coverage-report 例程每轮追加一行（语言 × 覆盖状态）。它有 record-level evaluated，因此形态 C " +
      "适用；它读的是分析器注册表而不是逐作用域的持久化产物，故形态 D 按声明不适用。",
  },
  {
    // 形态 C 的边界：只有 1 条记录 ⇒ 冷启动时序，不足以下结论。形态 D 显式不适用（读 git，不读产物）。
    file: "design-evolution-history.jsonl",
    evaluatedField: "evaluated",
    artifactNotApplicable:
      "例程直接读 git 历史（RM1/RM2），没有可取时间戳的持久化产物 ⇒ 形状 D 按定义不适用",
    note:
      "design-evolution-readings 例程每轮追加一行。它读 git 历史与 worker-outcome 账本，不读持久化" +
      "分析产物 ⇒ 形状 D 按声明不适用；record-level evaluated 存在 ⇒ 形态 C 适用。",
  },
];

/** 已知但**未登记描述符**的载体（覆盖面的诚实声明）。
 *
 *  为什么需要（Plan item 4）：`uncovered` 必须可见，否则「检测器没有检查这个载体」与「检查过且干净」
 *  在读数上同形（硬规则 3b）。这不是一份「所有 jsonl」的清单——`.quay/` 里绝大多数文件不是读数载体；
 *  这里只列**读数型**载体中已知的漏网者。`evaluated` 字段的存在与否由检测器自己读首条记录判定，
 *  ⛔ 不在这份声明里复制（声明只写它为什么没有描述符）。 */
export interface UncoveredCarrier {
  file: string;
  note: string;
}

export const DECLARED_UNCOVERED: UncoveredCarrier[] = [
  {
    file: "measure-history.jsonl",
    note:
      "suite 每文件耗时账本（127 万+ 行，无 evaluated 字段）：它记录的是测量时长，不是「评估结论」，" +
      "本检测器的四种形状都没有输入。列入 uncovered 是为了不把它算进健康载体数。",
  },
];

export interface GroupStat {
  count: number;
  lastWriteMs: number | null;
}

/** 四种腐烂形态。前两种是「写入停止」，后两种是「照常写入但内容是暗的」。 */
export type DecayKind = "never-wrote" | "rate-stopped" | "content-dark" | "stale-evaluated";

export interface DecayFinding {
  group: string;
  kind: DecayKind;
  count: number;
  lastWriteMs: number | null;
  /** 读数细节（D：产物时间戳 vs 覆盖路径最新提交；C：暗区间；B 的裁定被拒：拒绝理由）。 */
  detail: string | null;
}

/** 一条**生效中**的裁定（形状 B 命中 + 声明存在 + 未过期 + 条件成立）。
 *
 *  ⛔ 它不出现在 `decayed[]`、不计入 `decayedCount`，但**必须**出现在输出里（含 count / lastWrite）：
 *  「不算腐烂」不等于「从读数里消失」（AC5 / 硬规则 3b）。 */
export interface AdjudicatedFinding {
  group: string;
  /** 声明里的裁定种类。 */
  kind: AdjudicationKind;
  /** 生效后的读数态：按设计罕见 / 条件成立故缺席已解释。 */
  state: "rare-by-design" | "explained-absent";
  reason: string;
  reviewAfter: string;
  /** `conditional-on-input` 的条件读数（命令 + 退出码）；`rare-by-design` ⇒ null。 */
  condition: { cmd: string; exitCode: number | null; error: string | null } | null;
  /** 该分组此刻的真实读数——裁定不隐藏它。 */
  count: number;
  lastWriteMs: number | null;
}

/** 裁定求值结果：`exempt:false` 时 `denialReason` 写进 DecayFinding.detail（为什么豁免不成立）。 */
export interface AdjudicationVerdict {
  exempt: boolean;
  finding: AdjudicatedFinding | null;
  denialReason: string | null;
}

export interface Companion {
  group: string;
  count: number;
  lastWriteMs: number | null;
}

/** 载体记录时间轴上一段 ≥staleSeconds 的静默（两笔相邻记录之间的间隔）。
 *
 *  ⛔ 这是**成因读数**，不是腐烂：它回答「载体整体有没有停过」，而 Shape B 回答「某组比伴生组旧」。
 *  两者叠在一起时，后者无法区分「这一组停了」与「整个管线停了」。 */
export interface IdleWindow {
  /** 静默段起点 = 间隔前那一笔记录的时刻。 */
  fromMs: number;
  /** 静默段终点 = 间隔后那一笔记录的时刻（恢复轮的第一笔）。 */
  toMs: number;
  ms: number;
}

/** 第三态：`rate-stopped` 命中，但成因无法与「载体级静默」区分。
 *
 *  ⛔ 不计入 `decayedCount`，⛔ 也不计入 `healthyCount`（「没被证明腐烂」与「被证明健康」是两件事）。
 *  ⛔ 自过期：`recoveryMs`（静默结束至今的**墙钟**时间，不是载体自报的量）达到 staleSeconds 即失效，
 *  该组自动回到 `decayed[]`——不是永久豁免。 */
export interface IdleWindowExplainedFinding {
  group: string;
  count: number;
  lastWriteMs: number | null;
  /** 解释它的那段载体级静默（ISO 串便于人面阅读；`ms` 是原始间隔）。 */
  idleWindow: { from: string | null; to: string | null; ms: number };
  /** 静默结束 → 判定时刻的墙钟毫秒。≥ staleSeconds ⇒ 不再解释。 */
  recoveryMs: number;
  reason: string;
}

/** 形状 C 的四态（⛔ 不用布尔：读不懂/冷启动不得与「健康」同形——硬规则 3b）。 */
export type ShapeCState = "dark" | "healthy" | "not-applicable" | "not-evaluated";

/** 从首条记录起的暗区间（持续 false 的前导段）。
 *
 *  WHY AN INTERVAL AND NOT A BOOLEAN (AC1「检测器报告暗区间，而不只报告当前状态」): a repair task can
 *  land while this detector is in flight, turning the carrier's newest record true. A reader must still be
 *  able to see that the carrier was dark from 2026-10-18T10:25Z for 25 records — otherwise the repair
 *  erases the evidence of the rot it repaired, and 「曾经暗过」 becomes indistinguishable from 「一直健康」. */
export interface ContentDarkInterval {
  /** 前导 false 段第一条记录的 ts（原始字符串；读不出 ⇒ null）。 */
  startTs: string | null;
  /** 前导 false 段最后一条记录的 ts。 */
  endTs: string | null;
  /** 前导 false 段的记录数。 */
  records: number;
  /** 段后出现了 true ⇒ 区间已结束（载体当前不再判暗）。 */
  ended: boolean;
}

export interface ShapeCReading {
  state: ShapeCState;
  /** 参与判定的记录数（已按 skipKind 过滤）。 */
  records: number;
  /** 其中 evaluated === false 的条数。 */
  falseRecords: number;
  reason: string | null;
  /** 前导暗区间；无 false 前导段 ⇒ null。⛔ 已结束的区间仍然报告（见类型注释）。 */
  darkInterval: ContentDarkInterval | null;
}

/** 形状 D：一个作用域的产物时间戳 vs 覆盖源路径的最新提交。
 *
 *  `state:"artifact-independent"` 是一条**通过**的读数，不是「未评估」：该作用域的 cycle 结论来自
 *  live 输入，产物时间戳只承载 provenance ⇒ 「产物早于最新提交」对它不构成过期证据。它必须自成一态
 *  （⛔ 不与 `fresh` 合并、更不与 `stale` 合并：跳过比较这件事本身要可读）。 */
export interface StaleScopeReading {
  scope: string;
  source: string;
  artifactTs: string | null;
  artifactMs: number | null;
  commitMs: number | null;
  commitSha: string | null;
  state: "stale" | "fresh" | "not-evaluated" | "artifact-independent";
  reason: string | null;
  /** `state:"artifact-independent"` 时为判定依据（描述符字段/取值 + 载体自己记的 live 读取时刻）；
   *  其余为 null。 */
  independence: ArtifactIndependence | null;
}

/** 一条 artifact-independence 判定：**哪个字段**取到什么值，以及载体记录的 live 直接量。
 *  ⛔ `readAt` 取的是载体里的字段（判据能取假），不是描述符的回显。 */
export interface ArtifactIndependence {
  field: string;
  value: string | boolean;
  /** 载体里 live file list 的读取时刻；字段缺失/读不懂 ⇒ null（「没记」，⛔ 不是「刚读过」）。 */
  readAt: string | null;
}

/** 形状 D 的四态（同上：`not-evaluated` 与 `fresh` 必须可区分）。 */
export type ShapeDState = "stale" | "fresh" | "not-applicable" | "not-evaluated";

export interface ShapeDReading {
  state: ShapeDState;
  reason: string | null;
  /** 判定所用记录的 ts（点名证据用）。 */
  recordTs: string | null;
  /** 该记录自带的 record-level `stale` 信号（arch-cycle 的「产物年龄 > 调度间隔」）。
   *  ⛔ 只携带、不参与 D 的判定：D 判的是「产物早于覆盖源码的最新提交」，与「产物年龄 > 间隔」是
   *  两件不同的事（gap-arch-cycle-report-never-evaluated-aggregate-and-stale-artifacts 明确要求
   *  不复用这个名字做新语义）。它此前**没有任何下游**，现在至少随 Fact 一起被消费。 */
  recordStale: boolean | null;
  scopes: StaleScopeReading[];
  /** 被判定为 artifact-independent 的作用域名（`state:"artifact-independent"` 的同一批，记录级点名）。
   *  ⛔ 空数组 = 「比过了」；这一态与 `state:"fresh"` 同时出现是正常的（live 读数当前、产物不承载
   *  结论）——它把「为什么没做那个比较」留在读数面上（硬规则 3b）。 */
  artifactIndependentScopes: string[];
}

export interface CarrierResult {
  file: string;
  evaluated: boolean;
  reason: string | null;
  totalRecords: number;
  freshestMs: number | null;
  groupCount: number;
  decayed: DecayFinding[];
  /** 生效中的裁定（Shape B 命中但被解释）。⛔ 不计入 decayed，但必须可见。 */
  adjudicated: AdjudicatedFinding[];
  /** 载体级静默段（记录时间轴上 ≥staleSeconds 的间隔）。⛔ 不是腐烂，是第三态的成因读数。 */
  idleWindows: IdleWindow[];
  /** 第三态：成因无法与载体级静默区分的 `rate-stopped` 分组。⛔ 不计 decayed，⛔ 也不计 healthy。 */
  idleWindowExplained: IdleWindowExplainedFinding[];
  companions: Companion[];
  /** 形状 C（内容全暗）读数——`not-applicable` 是描述符的声明，不是「查不到」。 */
  contentDark: ShapeCReading;
  /** 形状 D（过期的已评估）读数。 */
  staleEvaluated: ShapeDReading;
}

/** uncovered 的两种成因：声明已知但未登记；或**发现**带 evaluated 却无描述符（登记表自身漂移）。 */
export type UncoveredReason = "declared-uncovered" | "evaluated-but-undescribed";

export interface UncoveredEntry {
  file: string;
  reason: UncoveredReason;
  /** 文件此刻是否存在——「声明了但盘上没有」与「在盘上但没描述符」不是同一件事。 */
  present: boolean;
  note: string | null;
}

/** 读一个载体的全部记录（坏行跳过；skipKind 精确等于过滤，见 CarrierSpec.skipKind）。 */
export function readCarrierRecords(root: string, spec: CarrierSpec): Record<string, unknown>[] | null {
  const filePath = path.join(root, ".quay", spec.file);
  if (!fs.existsSync(filePath)) return null;
  const out: Record<string, unknown>[] = [];
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    const rec = parseLine(line);
    if (!rec) continue;
    if (spec.skipKind !== undefined && rec["kind"] === spec.skipKind) continue;
    out.push(rec);
  }
  return out;
}

/** 形状 C：带 record-level `evaluated` 的载体，从首条起每条都是 false（≥2 条）。
 *
 *  ⛔ 四态：少于 2 条 ⇒ `not-evaluated`（冷启动时序，不是「健康」）；某条缺布尔字段 ⇒ `not-evaluated`
 *  （读不懂 ≠ 合格，硬规则 3b）。≥2 是**最小结构条件**，不是调出来的阈值。
 *
 *  ⛔ 报告的是**前导暗区间**，不只是「此刻是否暗」：修复落地后（首条 true 出现）仍要把
 *  「从哪条起、覆盖多少条、到哪条结束」说出来（AC1）。因此 `healthy` 可以**同时**带一个
 *  `ended:true` 的区间——那不是当前腐烂，是刚刚被修复的腐烂的证据。 */
export function analyzeContentDarkness(records: Record<string, unknown>[], spec: CarrierSpec): ShapeCReading {
  const field = spec.evaluatedField;
  if (field === undefined) {
    return { state: "not-applicable", records: records.length, falseRecords: 0, reason: "descriptor does not declare an evaluated field", darkInterval: null };
  }
  if (records.length < 2) {
    return { state: "not-evaluated", records: records.length, falseRecords: 0, reason: `only ${records.length} record(s) — fewer than 2 is a cold-start timing, not a verdict`, darkInterval: null };
  }
  let falseRecords = 0;
  for (let i = 0; i < records.length; i++) {
    const v = records[i][field];
    if (typeof v !== "boolean") {
      return { state: "not-evaluated", records: records.length, falseRecords, reason: `record #${i} has no boolean '${field}' (got ${JSON.stringify(v)}) — cannot conclude`, darkInterval: null };
    }
    if (v === false) falseRecords++;
  }
  // 前导 false 段（从首条起）。records[i] 已校验为布尔 ⇒ 段后第一条必为 true。
  let run = 0;
  while (run < records.length && records[run][field] === false) run++;
  if (run === 0) {
    return { state: "healthy", records: records.length, falseRecords, reason: null, darkInterval: null };
  }
  const tsOf = (rec: Record<string, unknown>): string | null => (typeof rec["ts"] === "string" ? (rec["ts"] as string) : null);
  const darkInterval: ContentDarkInterval = {
    startTs: tsOf(records[0]),
    endTs: tsOf(records[run - 1]),
    records: run,
    ended: run < records.length,
  };
  if (!darkInterval.ended) {
    return {
      state: "dark",
      records: records.length,
      falseRecords,
      reason: `all ${records.length} record(s) are ${field}:false since the first record (${darkInterval.startTs ?? "ts unreadable"})`,
      darkInterval,
    };
  }
  return { state: "healthy", records: records.length, falseRecords, reason: null, darkInterval };
}

export interface GitCommitTime {
  ms: number | null;
  sha: string | null;
  error: string | null;
}

/** 覆盖源路径的最新提交（committer date）。空输出（该路径无提交）与 git 失败都返回 error ⇒ 未评估。 */
export function gitLatestCommitForPath(root: string, source: string): GitCommitTime {
  const r = spawnSync("git", ["-C", root, "log", "-1", "--format=%ct%x09%H", "--", source], {
    encoding: "utf8",
    timeout: 30_000,
  });
  if (r.error) return { ms: null, sha: null, error: r.error.message };
  if (r.status !== 0) {
    return { ms: null, sha: null, error: (String(r.stderr ?? "").trim().slice(0, 200)) || `git exited ${r.status}` };
  }
  const line = String(r.stdout ?? "").trim().split("\n")[0];
  if (!line) return { ms: null, sha: null, error: `no commit touches '${source}'` };
  const [ct, sha] = line.split("\t");
  const sec = Number(ct);
  if (!Number.isFinite(sec)) return { ms: null, sha: sha ?? null, error: `unparseable commit time '${ct}'` };
  return { ms: sec * 1000, sha: sha ?? null, error: null };
}

/** 形状 D：最新一条「含已评估作用域」的记录，其产物时间戳早于覆盖源路径的最新提交 ⇒ stale。
 *
 *  为什么取「含已评估作用域」而不是「record-level evaluated:true」：arch-cycle-history 的记录级
 *  evaluated 表示「**全部**作用域都可读」——一条记录可以是记录级 false 而仍有若干作用域已评估
 *  （实测最后一条就是：2 个作用域不可读、4 个可读）。只认记录级 true 会让 D 对这个真实载体无输入。
 *
 *  ⛔ 四态：无描述符 ⇒ not-applicable（并带 descriptor 给出的理由）；无可用记录 / 任一作用域读不出
 *  ⇒ not-evaluated；有 stale ⇒ stale；否则 fresh。 */
export function analyzeStaleEvaluated(records: Record<string, unknown>[], spec: CarrierSpec, root: string): ShapeDReading {
  const na = (reason: string): ShapeDReading => ({ state: "not-applicable", reason, recordTs: null, recordStale: null, scopes: [], artifactIndependentScopes: [] });
  if (spec.evaluatedField === undefined || spec.artifact === undefined) {
    return na(spec.artifactNotApplicable ?? "descriptor declares no artifact (artifact timestamp + covered paths)");
  }
  const art = spec.artifact;
  const scopeEvaluated = (s: Record<string, unknown>, rec: Record<string, unknown>): boolean =>
    art.scopeEvaluatedField !== undefined
      ? s[art.scopeEvaluatedField] === true
      : rec[spec.evaluatedField as string] === true;

  let chosen: Record<string, unknown> | null = null;
  for (let i = records.length - 1; i >= 0; i--) {
    const arr = records[i][art.scopesField];
    if (!Array.isArray(arr)) continue;
    if (arr.some((s) => s !== null && typeof s === "object" && scopeEvaluated(s as Record<string, unknown>, records[i]))) {
      chosen = records[i];
      break;
    }
  }
  if (chosen === null) {
    return {
      state: "not-evaluated",
      reason: `no record carries an evaluated '${art.scopesField}' scope — cannot tell whether the artifact is stale`,
      recordTs: null,
      recordStale: null,
      scopes: [],
      artifactIndependentScopes: [],
    };
  }

  const recordTs = typeof chosen["ts"] === "string" ? (chosen["ts"] as string) : null;
  const recordStale = typeof chosen["stale"] === "boolean" ? (chosen["stale"] as boolean) : null;
  const scopes: StaleScopeReading[] = [];
  for (const raw of chosen[art.scopesField] as unknown[]) {
    if (raw === null || typeof raw !== "object") continue;
    const s = raw as Record<string, unknown>;
    if (!scopeEvaluated(s, chosen)) continue;
    const nameRaw = s[art.scopeNameField ?? "scope"];
    const scope = typeof nameRaw === "string" && nameRaw !== "" ? nameRaw : "<unset>";
    const sourceRaw = s[art.sourceField];
    const source = typeof sourceRaw === "string" ? sourceRaw : "";
    const artifactTsRaw = s[art.artifactTsField];
    const artifactTs = typeof artifactTsRaw === "string" && artifactTsRaw !== "" ? artifactTsRaw : null;
    const artifactMs = artifactTs === null ? null : (Number.isFinite(Date.parse(artifactTs)) ? Date.parse(artifactTs) : null);

    // ARTIFACT INDEPENDENCE first (gap-arch-cycle-single-directory-basis-never-due): if the descriptor
    // says this scope's field marks a live reading, the artifact timestamp is PROVENANCE ONLY. Compare
    // nothing and say so — an old artifact must not make a current live reading look stale, and ⛔ the
    // skip must not be silent (硬规则 3b: "skipped" and "checked and fresh" are different facts).
    const independenceSpec = art.artifactIndependentWhen;
    if (independenceSpec !== undefined && s[independenceSpec.field] === independenceSpec.equals) {
      const readAtRaw = independenceSpec.readAtField === undefined ? undefined : s[independenceSpec.readAtField];
      const readAt = typeof readAtRaw === "string" && readAtRaw !== "" ? readAtRaw : null;
      scopes.push({
        scope, source, artifactTs, artifactMs,
        commitMs: null, commitSha: null,
        state: "artifact-independent",
        reason:
          `'${independenceSpec.field}'='${String(independenceSpec.equals)}' ⇒ this reading comes from the live file list` +
          `${readAt === null ? " (no read timestamp recorded)" : ` read at ${readAt}`}, so ${art.artifactTsField} ${artifactTs ?? "(none)"} ` +
          `is provenance only and is NOT compared against the latest commit touching ${source || "(no source)"}`,
        independence: { field: independenceSpec.field, value: independenceSpec.equals, readAt },
      });
      continue;
    }

    if (source === "") {
      scopes.push({ scope, source, artifactTs, artifactMs, commitMs: null, commitSha: null, state: "not-evaluated", reason: `scope has no '${art.sourceField}' — no covered path to compare against`, independence: null });
      continue;
    }
    if (artifactMs === null) {
      scopes.push({ scope, source, artifactTs, artifactMs, commitMs: null, commitSha: null, state: "not-evaluated", reason: artifactTs === null ? `scope has no '${art.artifactTsField}'` : `unparseable artifact timestamp '${artifactTs}'`, independence: null });
      continue;
    }
    const commit = gitLatestCommitForPath(root, source);
    if (commit.ms === null) {
      scopes.push({ scope, source, artifactTs, artifactMs, commitMs: null, commitSha: commit.sha, state: "not-evaluated", reason: `git could not resolve the latest commit: ${commit.error}`, independence: null });
      continue;
    }
    // 严格小于：产物【早于】覆盖路径的最新提交才是过期。相等时无法区分先后 ⇒ 记 fresh（同一秒）。
    const stale = artifactMs < commit.ms;
    scopes.push({
      scope, source, artifactTs, artifactMs,
      commitMs: commit.ms, commitSha: commit.sha,
      state: stale ? "stale" : "fresh",
      reason: stale
        ? `artifact ${artifactTs} predates the latest commit touching ${source} (${new Date(commit.ms).toISOString()} ${commit.sha ?? ""})`.trim()
        : null,
      independence: null,
    });
  }

  const artifactIndependentScopes = scopes.filter((s) => s.state === "artifact-independent").map((s) => s.scope);
  if (scopes.length === 0) {
    return { state: "not-evaluated", reason: "the chosen record carries no evaluated scope with a comparable artifact", recordTs, recordStale, scopes, artifactIndependentScopes };
  }
  if (scopes.some((s) => s.state === "stale")) return { state: "stale", reason: null, recordTs, recordStale, scopes, artifactIndependentScopes };
  if (scopes.some((s) => s.state === "not-evaluated")) return { state: "not-evaluated", reason: "at least one scope could not be compared", recordTs, recordStale, scopes, artifactIndependentScopes };
  // No stale, nothing unevaluable ⇒ fresh. Scopes that were SKIPPED because they are artifact-
  // independent are named in `artifactIndependentScopes` — the verdict is "fresh" only for the
  // comparisons that actually happened.
  return { state: "fresh", reason: null, recordTs, recordStale, scopes, artifactIndependentScopes };
}

/** 首条可解析记录（uncovered 发现只看这一条——measure-history 有 127 万行，⛔ 不整份读）。 */
function firstRecordOf(root: string, file: string): Record<string, unknown> | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(path.join(root, ".quay", file), "r");
    const buf = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    for (const line of buf.subarray(0, n).toString("utf8").split("\n")) {
      const rec = parseLine(line);
      if (rec) return rec;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* best-effort */ } }
  }
}

/** 没有登记描述符的载体清单。
 *
 *  两个来源，缺一即不诚实：
 *   ① DECLARED_UNCOVERED —— 人审查过的「已知但没有描述符」；
 *   ② **发现**：`.quay/*.jsonl` 首条记录带布尔 `evaluated` 却既无描述符也未声明 ⇒ 登记表自身漂移
 *      （新载体已经带上了评估语义，而没人给它登记描述符）。这正是本任务的形态 C 从源头消失前的样子。
 *  ⛔ 不带 `evaluated` 的随手数据文件（测试残留、证据包、度量账本）不在此列——检测器不假装检查一切。 */
export function discoverUncovered(root: string, manifest: CarrierSpec[] = MANIFEST): UncoveredEntry[] {
  const described = new Set(manifest.map((m) => m.file));
  const entries = new Map<string, UncoveredEntry>();
  for (const d of DECLARED_UNCOVERED) {
    if (described.has(d.file)) continue;
    entries.set(d.file, {
      file: d.file,
      reason: "declared-uncovered",
      present: fs.existsSync(path.join(root, ".quay", d.file)),
      note: d.note,
    });
  }
  let names: string[] = [];
  try {
    names = fs.readdirSync(path.join(root, ".quay")).filter((n) => n.endsWith(".jsonl")).sort();
  } catch {
    return [...entries.values()];
  }
  for (const name of names) {
    if (described.has(name) || entries.has(name)) continue;
    const first = firstRecordOf(root, name);
    if (first !== null && typeof first["evaluated"] === "boolean") {
      entries.set(name, {
        file: name,
        reason: "evaluated-but-undescribed",
        present: true,
        note: "first record carries a boolean 'evaluated' but no descriptor is registered — shapes C/D cannot be applied; register a descriptor",
      });
    }
  }
  return [...entries.values()].sort((a, b) => a.file.localeCompare(b.file));
}

// ── 形状 B 的裁定求值 ──────────────────────────────────────────────────────────────────────────────
/** 条件命令的 wall-clock 上限（毫秒）。⛔ 这不是成本阈值，是**活性安全界**：条件命令由描述符声明，
 *  设计上只读、亚秒级；一个挂死的命令不得把常驻检测器一起挂住。 */
export const ADJUDICATION_CONDITION_TIMEOUT_MS = 60_000;

/** 求值一条裁定声明。
 *
 *  四态而非布尔（硬规则 3b）：**读不懂的声明不产生豁免**——缺 reason / reviewAfter 读不出 / 未知 kind /
 *  conditional-on-input 缺条件命令，全部走 `exempt:false` + 一个可读的 `denialReason`（该分组照常报腐烂）。
 *  失败方向必须偏向「报腐烂」：条件是「当前结构性不可达」，它一旦不成立就该重新看见腐烂。 */
export function evaluateAdjudication(
  root: string,
  decl: Adjudication,
  count: number,
  lastWriteMs: number | null,
  nowMs: number,
): AdjudicationVerdict {
  const deny = (why: string): AdjudicationVerdict => ({ exempt: false, finding: null, denialReason: why });
  const reason = typeof decl.reason === "string" ? decl.reason.trim() : "";
  if (reason === "") return deny("adjudication carries no reason — a bare exemption is not an adjudication");
  const reviewMs = typeof decl.reviewAfter === "string" ? Date.parse(decl.reviewAfter) : NaN;
  if (!Number.isFinite(reviewMs)) {
    return deny(
      `adjudication reviewAfter ${JSON.stringify(decl.reviewAfter)} is unreadable — an adjudication must be expirable`,
    );
  }
  if (reviewMs <= nowMs) {
    return deny(
      `adjudication expired at ${decl.reviewAfter} — re-review it (an adjudication is not a permanent exemption)`,
    );
  }
  if (decl.kind !== "rare-by-design" && decl.kind !== "conditional-on-input") {
    return deny(`unknown adjudication kind ${JSON.stringify(decl.kind)}`);
  }
  if (decl.kind === "rare-by-design") {
    return {
      exempt: true,
      finding: {
        group: decl.group, kind: decl.kind, state: "rare-by-design",
        reason, reviewAfter: decl.reviewAfter, condition: null, count, lastWriteMs,
      },
      denialReason: null,
    };
  }
  const cmd = typeof decl.conditionCmd === "string" ? decl.conditionCmd.trim() : "";
  if (cmd === "") return deny("conditional-on-input adjudication carries no conditionCmd — there is no reading to trust");
  const r = spawnSync("sh", ["-c", cmd], {
    cwd: root,
    encoding: "utf8",
    timeout: ADJUDICATION_CONDITION_TIMEOUT_MS,
  });
  if (r.error || r.status !== 0) {
    const why = r.error
      ? `spawn error: ${r.error.message}`
      : `exit ${r.status === null ? `signal ${String(r.signal)}` : r.status}`;
    return deny(`condition command did not hold (${why}) — the declared cause is gone; the absence is unexplained`);
  }
  return {
    exempt: true,
    finding: {
      group: decl.group, kind: decl.kind, state: "explained-absent",
      reason, reviewAfter: decl.reviewAfter,
      condition: { cmd, exitCode: r.status, error: String(r.stderr ?? "").trim().slice(0, 200) || null },
      count, lastWriteMs,
    },
    denialReason: null,
  };
}

// ── 单载体分析 ──────────────────────────────────────────────────────────────────────────────────────
/** 载体记录时间轴上 ≥staleSeconds 的静默段（成因读数，见头注「形状 B 的第三态」）。
 *
 *  ⛔ 只在 Shape B 开着时计算（`--stale-seconds 0` / `shapeB:false` 的载体不产生这个读数）：
 *  没有阈值就没有「静默」这个量，凭空给一个 0 会把「不适用」伪装成「没有静默」（硬规则 3b）。
 *  ⛔ 记录时刻读不出的行不参与（缺值 = 未查，硬规则 6）：它们既不算静默的起点，也不算终点。 */
export function computeIdleWindows(records: Record<string, unknown>[], staleSeconds: number): IdleWindow[] {
  if (staleSeconds <= 0) return [];
  const gapMs = staleSeconds * 1000;
  const ts: number[] = [];
  for (const r of records) {
    const t = extractTsMs(r);
    if (t !== null) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const out: IdleWindow[] = [];
  for (let i = 1; i < ts.length; i++) {
    const fromMs = ts[i - 1];
    const toMs = ts[i];
    if (toMs - fromMs >= gapMs) out.push({ fromMs, toMs, ms: toMs - fromMs });
  }
  return out;
}

/** 该分组的 `rate-stopped` 成因能否与载体级静默区分？给出解释它的那段静默 + 恢复期时长。
 *
 *  三个条件同时成立才算「分不清」（缺一即照常报腐烂，见头注）：
 *    ① 某段静默的起点 ≥ 该组末次写入（该组在静默开始那一刻已经不再写）；
 *    ② 静默起点 − 末次写入 ≤ staleSeconds（**静默开始时它还新鲜**——否则它在静默前就已经陈旧，
 *       静默不是它缺席的解释，那种情况必须照常报腐烂）；
 *    ③ 静默终点 → `nowMs` 的墙钟时间 < staleSeconds（恢复期还太短，不足以区分；过了就自过期）。
 *
 *  ⛔ 参照量是 `nowMs`（墙钟），**不是**载体的 `freshest`：后者由被测写手产生，停摆时它也停
 *  （硬规则 4b），用它做恢复期会让「恢复后立刻又死掉」变成永久豁免。
 *  ⛔ 多段静默都满足 ①② 时取**最近一段**（`toMs` 最大）：成因的最近一次发生才是当下读数的对手方。 */
export function findExplainingIdleWindow(
  lastWriteMs: number | null,
  windows: IdleWindow[],
  staleSeconds: number,
  nowMs: number,
): { window: IdleWindow; recoveryMs: number } | null {
  if (lastWriteMs === null || staleSeconds <= 0) return null;
  const gapMs = staleSeconds * 1000;
  let chosen: IdleWindow | null = null;
  for (const w of windows) {
    if (w.fromMs < lastWriteMs) continue;
    if (w.fromMs - lastWriteMs > gapMs) continue;
    if (chosen === null || w.toMs > chosen.toMs) chosen = w;
  }
  if (chosen === null) return null;
  const recoveryMs = nowMs - chosen.toMs;
  // 自过期。⛔ 负值同样不解释：判定时刻早于载体的最新记录（`--now` 落在数据之前的自相矛盾重放）时
  // 没有「恢复期」这个量可言 ⇒ fail-closed 报腐烂，而不是把它当成「恢复期 0」悄悄豁免。
  if (!(Number.isFinite(recoveryMs) && recoveryMs >= 0 && recoveryMs < gapMs)) return null;
  return { window: chosen, recoveryMs };
}

export function analyzeCarrier(
  root: string,
  spec: CarrierSpec,
  staleSeconds: number,
  nowMs: number = Date.now(),
): CarrierResult {
  const empty: CarrierResult = {
    file: spec.file, evaluated: false, reason: "carrier-missing",
    totalRecords: 0, freshestMs: null, groupCount: 0, decayed: [], adjudicated: [],
    idleWindows: [], idleWindowExplained: [], companions: [],
    contentDark: { state: "not-evaluated", records: 0, falseRecords: 0, reason: "carrier-missing", darkInterval: null },
    staleEvaluated: { state: "not-evaluated", reason: "carrier-missing", recordTs: null, recordStale: null, scopes: [], artifactIndependentScopes: [] },
  };
  const records = readCarrierRecords(root, spec);
  if (records === null) return empty;

  const totalRecords = records.length;
  const groups = new Map<string, GroupStat>();
  if (spec.groupBy !== undefined) {
    for (const rec of records) {
      const key = String(rec[spec.groupBy] ?? "<unset>");
      const ts = extractTsMs(rec);
      const g = groups.get(key) ?? { count: 0, lastWriteMs: null };
      g.count++;
      if (ts !== null && (g.lastWriteMs === null || ts > g.lastWriteMs)) g.lastWriteMs = ts;
      groups.set(key, g);
    }
  }

  let freshestMs: number | null = null;
  for (const g of groups.values()) {
    if (g.lastWriteMs !== null && (freshestMs === null || g.lastWriteMs > freshestMs)) freshestMs = g.lastWriteMs;
  }

  const decayed: DecayFinding[] = [];

  // Shape A：期望分组 0 条记录，而载体整体有记录（产生路径还在跑、只是这批事件转移去了别处）。
  if (totalRecords > 0 && spec.groupBy !== undefined) {
    for (const exp of spec.expected ?? []) {
      const g = groups.get(exp);
      if (!g || g.count === 0) {
        decayed.push({ group: exp, kind: "never-wrote", count: 0, lastWriteMs: null, detail: null });
      }
    }
  }

  // Shape B：有历史记录的分组，末次写入比载体最新（伴生分组仍在写）老超过 staleSeconds。
  // 命中后先问描述符有没有对它的裁定声明：未过期且条件成立 ⇒ 进 adjudicated[]（读数照出，不计腐烂）。
  const adjudications = new Map<string, Adjudication>();
  for (const a of spec.adjudicated ?? []) {
    if (typeof a.group === "string" && a.group !== "" && !adjudications.has(a.group)) adjudications.set(a.group, a);
  }
  const adjudicated: AdjudicatedFinding[] = [];
  // 载体级静默段 + 第三态读数（只在 Shape B 适用时有意义，见 computeIdleWindows）。
  const idleWindows = spec.shapeB !== false ? computeIdleWindows(records, staleSeconds) : [];
  const idleWindowExplained: IdleWindowExplainedFinding[] = [];
  if (spec.shapeB !== false && freshestMs !== null && staleSeconds > 0) {
    const gapMs = staleSeconds * 1000;
    for (const [k, g] of groups) {
      if (g.count === 0 || g.lastWriteMs === null) continue;
      if (freshestMs - g.lastWriteMs > gapMs) {
        // ① 先问「这一组的缺席是不是整个载体停过」——静默期内两种成因不可区分，先说分不清。
        const idle = findExplainingIdleWindow(g.lastWriteMs, idleWindows, staleSeconds, nowMs);
        if (idle !== null) {
          idleWindowExplained.push({
            group: k,
            count: g.count,
            lastWriteMs: g.lastWriteMs,
            idleWindow: { from: fmt(idle.window.fromMs), to: fmt(idle.window.toMs), ms: idle.window.ms },
            recoveryMs: idle.recoveryMs,
            reason:
              `carrier-level silence ${fmt(idle.window.fromMs)} → ${fmt(idle.window.toMs)} ` +
              `(${(idle.window.ms / 3_600_000).toFixed(2)}h ≥ ${staleSeconds}s) and this group was still fresh when it began ` +
              `(last=${fmt(g.lastWriteMs)}); only ${(idle.recoveryMs / 60_000).toFixed(1)}min of the recovery window have elapsed ` +
              `(< ${staleSeconds}s) ⇒ the stop cannot be distinguished from a whole-pipeline stall — NOT decay, and NOT healthy; ` +
              `it returns to decayed[] once the recovery window reaches ${staleSeconds}s`,
          });
          continue;
        }
        // ② 再问描述符有没有对这一组的机器可读裁定（具体成因，静默期过后才轮得到它）。
        const decl = adjudications.get(k);
        if (decl !== undefined) {
          const verdict = evaluateAdjudication(root, decl, g.count, g.lastWriteMs, nowMs);
          if (verdict.exempt && verdict.finding !== null) {
            adjudicated.push(verdict.finding);
            continue;
          }
          decayed.push({ group: k, kind: "rate-stopped", count: g.count, lastWriteMs: g.lastWriteMs, detail: verdict.denialReason });
          continue;
        }
        decayed.push({ group: k, kind: "rate-stopped", count: g.count, lastWriteMs: g.lastWriteMs, detail: null });
      }
    }
  }

  // Shape C：载体在写，但写进去的全是「没评估成」。
  const contentDark = analyzeContentDarkness(records, spec);
  if (contentDark.state === "dark") {
    const lastWriteMs = records.reduce<number | null>((acc, r) => {
      const ts = extractTsMs(r);
      return ts !== null && (acc === null || ts > acc) ? ts : acc;
    }, null);
    decayed.push({
      group: "(all records)",
      kind: "content-dark",
      count: records.length,
      lastWriteMs,
      detail: contentDark.darkInterval === null
        ? contentDark.reason
        : `${contentDark.reason}; darkInterval=[${contentDark.darkInterval.startTs ?? "?"} .. now], ${contentDark.darkInterval.records} record(s)`,
    });
  }

  // Shape D：已评估，但读到的产物早于它覆盖的源码的最新提交。
  const staleEvaluated = analyzeStaleEvaluated(records, spec, root);
  for (const s of staleEvaluated.scopes) {
    if (s.state !== "stale") continue;
    decayed.push({
      group: s.scope,
      kind: "stale-evaluated",
      count: 1,
      lastWriteMs: s.artifactMs,
      detail: s.reason,
    });
  }

  // 伴生分组（仍在写的对照证据）：末次写入距载体最新不超过 staleSeconds（或无 staleSeconds 时全部）。
  const gapMs = staleSeconds > 0 ? staleSeconds * 1000 : Infinity;
  const companions: Companion[] = [];
  for (const [k, g] of groups) {
    if (g.lastWriteMs === null) continue;
    if (freshestMs === null || freshestMs - g.lastWriteMs <= gapMs) {
      companions.push({ group: k, count: g.count, lastWriteMs: g.lastWriteMs });
    }
  }
  companions.sort((a, b) => (b.lastWriteMs ?? 0) - (a.lastWriteMs ?? 0));

  return {
    file: spec.file, evaluated: true, reason: null,
    totalRecords, freshestMs, groupCount: groups.size, decayed, adjudicated,
    idleWindows, idleWindowExplained, companions,
    contentDark, staleEvaluated,
  };
}

export interface AnalyzeOutcome {
  carriers: CarrierResult[];
  anyEvaluated: boolean;
  anyDecayed: boolean;
  decayedCount: number;
  /** 生效中的裁定总数。⛔ 与 decayedCount 分开计数——它们不是腐烂，但也不得消失。 */
  adjudicatedCount: number;
  /** 第三态总数（成因与载体级静默不可区分）。⛔ 既不进 decayedCount，也不进 healthyCount。 */
  idleWindowExplainedCount: number;
  /** 未覆盖的载体（⛔ 不计入 healthyCount）。 */
  uncovered: UncoveredEntry[];
  uncoveredCount: number;
  /** 已登记、可评估、没有任何腐烂读数、也**没有**第三态读数的载体数。
   *  ⛔ 带 `idleWindowExplained[]` 的载体不算健康：它没被证明腐烂，也没被证明健康（硬规则 3b）。 */
  healthyCount: number;
}

export function analyzeAll(
  root: string,
  opts: { staleSeconds: number; carrier?: string; nowMs?: number },
  manifest: CarrierSpec[] = MANIFEST,
): AnalyzeOutcome {
  const specs = opts.carrier
    ? manifest.filter((m) => m.file === opts.carrier || path.basename(m.file) === opts.carrier)
    : manifest;
  const nowMs = opts.nowMs ?? Date.now();
  const carriers = specs.map((spec) => analyzeCarrier(root, spec, opts.staleSeconds, nowMs));
  const anyEvaluated = carriers.some((c) => c.evaluated);
  const anyDecayed = carriers.some((c) => c.decayed.length > 0);
  const decayedCount = carriers.reduce((n, c) => n + c.decayed.length, 0);
  const adjudicatedCount = carriers.reduce((n, c) => n + c.adjudicated.length, 0);
  const idleWindowExplainedCount = carriers.reduce((n, c) => n + c.idleWindowExplained.length, 0);
  // --carrier 是聚焦查询：覆盖面对它不是读数（只报它自己），⛔ 不因此把整个 .quay 扫一遍。
  const uncovered = opts.carrier ? [] : discoverUncovered(root, manifest);
  // ⛔ 第三态既不是腐烂也不是健康（硬规则 3b）：带 idleWindowExplained[] 的载体不计入健康数。
  const healthyCount = carriers.filter(
    (c) => c.evaluated && c.decayed.length === 0 && c.idleWindowExplained.length === 0,
  ).length;
  return {
    carriers, anyEvaluated, anyDecayed, decayedCount, adjudicatedCount, idleWindowExplainedCount,
    uncovered, uncoveredCount: uncovered.length, healthyCount,
  };
}

// ── 时间戳抽取（通用：按字段优先级尝试，缺值 = 未查）───────────────────────────────────────────────
// fan-in 系载体带 ts(ISO) + epoch(秒)；checker-cost 带 at(ISO)；gate-events 带 timestamp(ISO)；
// message-receipts 带 sentAtMs(毫秒)；verification-round 带 startedAt(ISO)。一个 extractor 覆盖全部。
export function extractTsMs(rec: Record<string, unknown>): number | null {
  for (const key of ["ts", "at", "timestamp", "startedAt"]) {
    const v = rec[key];
    if (typeof v === "string" && v.length > 0) {
      const ms = Date.parse(v);
      if (Number.isFinite(ms)) return ms;
    }
    if (typeof v === "number" && Number.isFinite(v)) {
      // 这些键下的裸数字歧义：> 1e12 当毫秒，否则当秒。
      return v > 1e12 ? v : v * 1000;
    }
  }
  const epoch = rec["epoch"];
  if (typeof epoch === "number" && Number.isFinite(epoch)) return epoch * 1000; // fan-in 系 epoch 是秒
  const sentAtMs = rec["sentAtMs"];
  if (typeof sentAtMs === "number" && Number.isFinite(sentAtMs)) return sentAtMs;
  return null;
}

function parseLine(line: string): Record<string, unknown> | null {
  const t = line.trim();
  if (!t) return null;
  try {
    const v = JSON.parse(t);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null; // 追加式账本里一条坏行不得杀掉整个检测器
  }
}

// ── 单载体分析 ──────────────────────────────────────────────────────────────────────────────────────
function fmt(ms: number | null): string {
  if (ms === null) return "—";
  return new Date(ms).toISOString();
}

function describeFinding(d: DecayFinding): string {
  switch (d.kind) {
    case "never-wrote":
      return "never-wrote (0 records, expected — writer split to another file?)";
    case "rate-stopped":
      return `rate-stopped (last=${fmt(d.lastWriteMs)}, ${d.count} records)`;
    case "content-dark":
      return `content-dark (${d.count} record(s), every one evaluated:false — the carrier writes, but writes "not evaluated")`;
    case "stale-evaluated":
      return `stale-evaluated (artifact=${fmt(d.lastWriteMs)} predates the newest commit touching its source)`;
  }
}

function printHuman(outcome: AnalyzeOutcome): void {
  for (const c of outcome.carriers) {
    if (c.decayed.length === 0) continue;
    console.log(`INSTRUMENT-DECAY: .quay/${c.file} — ${c.decayed.length} finding(s)`);
    for (const d of c.decayed) {
      console.log(`  decayed: ${d.group} — ${describeFinding(d)}`);
      if (d.detail) console.log(`    detail: ${d.detail}`);
    }
    if (c.companions.length > 0) {
      const brief = c.companions
        .slice(0, 6)
        .map((cp) => `${cp.group} last=${fmt(cp.lastWriteMs)} (${cp.count})`)
        .join("; ");
      console.log(`  companion (still writing): ${brief}`);
    }
  }
  // 生效中的裁定：不在腐烂清单里，但**照样打印**（⛔ 「不算腐烂」≠「从读数里消失」）。
  for (const c of outcome.carriers) {
    if (c.adjudicated.length === 0) continue;
    console.log(`INSTRUMENT-ADJUDICATED: .quay/${c.file} — ${c.adjudicated.length} group(s) adjudicated (NOT counted as decay)`);
    for (const a of c.adjudicated) {
      const cond = a.condition === null
        ? ""
        : ` condition=${a.condition.cmd} exit=${a.condition.exitCode === null ? "?" : a.condition.exitCode}`;
      console.log(
        `  adjudicated: ${a.group} — ${a.state} (last=${fmt(a.lastWriteMs)}, ${a.count} records)${cond}; ` +
        `reviewAfter=${a.reviewAfter}; ${a.reason}`,
      );
    }
  }
  // 第三态：成因与载体级静默不可区分。⛔ 既不进腐烂清单，也不进健康数——但必须在读数面上。
  for (const c of outcome.carriers) {
    if (c.idleWindowExplained.length === 0) continue;
    console.log(
      `INSTRUMENT-IDLE-WINDOW: .quay/${c.file} — ${c.idleWindowExplained.length} group(s) with an ` +
      `undecidable cause (NOT counted as decay, NOT counted as healthy)`,
    );
    for (const w of c.idleWindows) {
      console.log(`  carrier idle window: ${fmt(w.fromMs)} → ${fmt(w.toMs)} (${(w.ms / 3_600_000).toFixed(2)}h)`);
    }
    for (const e of c.idleWindowExplained) {
      console.log(`  undecidable: ${e.group} (last=${fmt(e.lastWriteMs)}, ${e.count} records) — ${e.reason}`);
    }
  }
  // 已结束的暗区间（AC1）：修复落地后当前不再判暗，但「曾经从哪条起暗了多少条」必须仍然可见。
  for (const c of outcome.carriers) {
    const iv = c.contentDark.darkInterval;
    if (iv !== null && iv.ended) {
      console.log(`INSTRUMENT-HISTORY: .quay/${c.file} — content-dark interval ended: ${iv.startTs ?? "?"} .. ${iv.endTs ?? "?"} (${iv.records} record(s)); current reading is not dark`);
    }
  }
  // 覆盖面（⛔ 不与健康同形）：未覆盖的载体单独列出，且明说它们不在健康计数里。
  if (outcome.uncoveredCount > 0) {
    console.log(`UNCOVERED: ${outcome.uncoveredCount} carrier(s) have no descriptor — NOT counted as healthy:`);
    for (const u of outcome.uncovered) {
      console.log(`  ${u.file} (${u.reason}${u.present ? "" : ", absent"}${u.note ? `) — ${u.note}` : ")"}`);
    }
  }
  if (!outcome.anyDecayed) {
    const adj = outcome.adjudicatedCount > 0 ? `, ${outcome.adjudicatedCount} adjudicated (not decay)` : "";
    // ⛔ 第三态不得被折进「健康」的括号里（硬规则 3b）：它单独计数、单独命名。
    const idle = outcome.idleWindowExplainedCount > 0
      ? `, ${outcome.idleWindowExplainedCount} undecidable (carrier-level idle window — not decay, not healthy)`
      : "";
    console.log(`instrument-decay-check: ok — no instrument decay (${outcome.healthyCount} carrier(s) healthy${adj}${idle}, ${outcome.uncoveredCount} uncovered)`);
  }
}

// Renamed from `printJson` when its terminal write moved to the shared emitter: the local name is
// the payload BUILDER's, and `printJson` now names the imported emitter (gate-script-base.ts).
function printDecayReport(outcome: AnalyzeOutcome): void {
  const carriers = outcome.carriers.map((c) => ({
    file: c.file,
    evaluated: c.evaluated,
    reason: c.reason,
    totalRecords: c.totalRecords,
    freshest: fmt(c.freshestMs),
    groupCount: c.groupCount,
    contentDark: c.contentDark,
    staleEvaluated: {
      state: c.staleEvaluated.state,
      reason: c.staleEvaluated.reason,
      recordTs: c.staleEvaluated.recordTs,
      recordStale: c.staleEvaluated.recordStale,
      /** 未做「产物 vs 提交」比较的 live 读数（显式点名——跳过必须可读，硬规则 3b）。 */
      artifactIndependentScopes: c.staleEvaluated.artifactIndependentScopes,
      scopes: c.staleEvaluated.scopes.map((s) => ({
        scope: s.scope,
        source: s.source,
        artifactTs: s.artifactTs,
        commitTs: fmt(s.commitMs),
        commitSha: s.commitSha,
        state: s.state,
        reason: s.reason,
        independence: s.independence,
      })),
    },
    decayed: c.decayed.map((d) => ({
      group: d.group,
      kind: d.kind,
      count: d.count,
      lastWrite: fmt(d.lastWriteMs),
      detail: d.detail,
    })),
    // 生效中的裁定：独立读数面（⛔ 不计入 decayedCount，但**必须**在这里，否则「已裁定例外」
    // 就从读数里消失了——那正是本任务要修的缺陷的镜像）。
    adjudicated: c.adjudicated.map((a) => ({
      group: a.group,
      kind: a.kind,
      state: a.state,
      reason: a.reason,
      reviewAfter: a.reviewAfter,
      condition: a.condition,
      count: a.count,
      lastWrite: fmt(a.lastWriteMs),
    })),
    // 第三态：载体的静默段（成因读数）+ 因此无法判定的分组（⛔ 既不进 decayedCount，也不进 healthyCount）。
    idleWindows: c.idleWindows.map((w) => ({ from: fmt(w.fromMs), to: fmt(w.toMs), ms: w.ms })),
    idleWindowExplained: c.idleWindowExplained.map((e) => ({
      group: e.group,
      count: e.count,
      lastWrite: fmt(e.lastWriteMs),
      idleWindow: e.idleWindow,
      recoveryMs: e.recoveryMs,
      reason: e.reason,
    })),
    companions: c.companions.map((cp) => ({
      group: cp.group,
      count: cp.count,
      lastWrite: fmt(cp.lastWriteMs),
    })),
  }));
  // Compact shape from the shared emitter (gate-script-base.ts) — this file carried a local copy of
  // the same terminal write; semantic-dedup-scan finding `print-json-three-behaviours` (5b sweep).
  printJsonCompact({
    ok: !outcome.anyDecayed,
    evaluated: outcome.anyEvaluated,
    decayedCount: outcome.decayedCount,
    adjudicatedCount: outcome.adjudicatedCount,
    idleWindowExplainedCount: outcome.idleWindowExplainedCount,
    healthyCount: outcome.healthyCount,
    uncoveredCount: outcome.uncoveredCount,
    uncovered: outcome.uncovered,
    carriers,
  });
}

// Thin adapter over the ONE canonical parser (gate-script-base.ts `parseArgs`) — this file carried one
// of the six hand-rolled token loops filed by a `semantic-dedup-scan` pass as
// `parse-args-adoption-split` (routine `semantic-dedup-scan`, runId `semantic-dedup-scan-1791908616513`,
// verdict `divergent-implementation`). It keeps this command's flag set and its THROW-based usage
// model (`main` catches and prefixes the message). `argv` is the WHOLE `process.argv` (the retired
// loop started at index 2 precisely because of that) — the shared parser does the `slice(2)`.
function parseArgs(argv: string[]): {
  root?: string; staleSeconds: number; carrier?: string; noBlock: boolean; json: boolean; help: boolean; now?: string;
} {
  const parsed = baseParseArgs(argv, {
    minArgs: 0,
    usage: "[--root <dir>] [--stale-seconds <n>] [--carrier <file>] [--now <iso>] [--no-block] [--json]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      root: { type: "string" },
      "stale-seconds": { type: "string" },
      carrier: { type: "string" },
      now: { type: "string" },
      "no-block": { type: "boolean" },
      json: { type: "boolean" },
    },
  });
  if (parsed.error) throw new Error(parsed.error);
  if (parsed.args.length > 0) throw new Error(`unknown argument: ${parsed.args[0]}`);
  const str = (v: string | boolean | undefined): string | undefined => (typeof v === "string" ? v : undefined);
  let staleSeconds = DEFAULT_STALE_SECONDS;
  if (parsed.flags["stale-seconds"] !== undefined) {
    const raw = parsed.flags["stale-seconds"];
    // "" is the shared parser's spelling for a flag that carried NO value; the retired loop's
    // `Number(argv[++i])` read that as NaN and threw. Kept — laundering it into 0 would be a ceiling
    // the user never named (硬规则 3b).
    const v = raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(v) || v < 0) throw new Error("--stale-seconds must be a non-negative integer (seconds)");
    staleSeconds = v;
  }
  // `--now` 是**受控重放**的判定时刻（第三态的自过期依赖墙钟：静默结束至今是否已写满 staleSeconds）。
  // ⛔ 不给它一个静默默认值：读不懂 ⇒ usage error，绝不悄悄退回到 Date.now()。
  const now = str(parsed.flags.now);
  if (now !== undefined && !Number.isFinite(Date.parse(now))) {
    throw new Error(`--now must be an ISO timestamp (got ${JSON.stringify(now)})`);
  }
  return {
    root: str(parsed.flags.root),
    staleSeconds,
    carrier: str(parsed.flags.carrier),
    now,
    noBlock: parsed.flags["no-block"] === true,
    json: parsed.flags.json === true,
    help: parsed.help === true,
  };
}

export function main(argv: string[]): number {
  let opts: ReturnType<typeof parseArgs>;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`instrument-decay-check: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
  if (opts.help) {
    console.log(
      "instrument-decay-check.ts [--root <dir>] [--stale-seconds <n>] [--carrier <file>] [--now <iso>] [--no-block] [--json] — " +
      "instrument-decay detector: A never-wrote / B rate-stopped (companion contrast, not absolute rate), " +
      "C content-dark (every record evaluated:false, reported as a start/count/ended interval), " +
      "D stale-evaluated (artifact predates the newest commit touching its covered source), " +
      "plus an uncovered list that is never counted healthy. " +
      "Shape B honours machine-readable adjudications declared by the descriptor (rare-by-design / " +
      "conditional-on-input with an executable conditionCmd); an adjudication older than its reviewAfter, " +
      "or with no reason, exempts nothing — those groups come back as decay. Adjudicated groups are reported " +
      "in their own `adjudicated[]` and never counted in decayedCount. " +
      "Shape B ALSO reports a third state (`idleWindowExplained[]`): a group whose stop cannot be told apart " +
      "from a carrier-level silence ≥ staleSeconds (it was still fresh when the silence began and the " +
      "recovery window after it is shorter than staleSeconds). Those are counted as neither decay nor " +
      "healthy, and they self-expire back into decayed[] once the recovery window reaches staleSeconds. " +
      "--now <iso> pins the evaluation instant (deterministic replay; default: wall clock). " +
      "0 = no decay, 1 = decay, 2 = usage/env error, 3 = NOT-EVALUATED (no carrier evaluable)."
    );
    return 0;
  }

  const root = opts.root ?? repoRoot(SCRIPT_DIR);
  if (!fs.existsSync(path.join(root, ".quay"))) {
    if (opts.json) {
      console.log(JSON.stringify({ ok: false, evaluated: false, error: "not-a-workspace", root }));
    } else {
      console.error(`instrument-decay-check: not a workspace (no .quay/ dir): ${root}`);
    }
    return 2;
  }

  const outcome = analyzeAll(root, {
    staleSeconds: opts.staleSeconds,
    carrier: opts.carrier,
    ...(opts.now !== undefined ? { nowMs: Date.parse(opts.now) } : {}),
  });

  if (!outcome.anyEvaluated) {
    // 全部清单载体都缺文件（verify worktree 无主检出运行时态，或载体尚未产生）——无法评估 ≠ 无腐烂。
    if (opts.json) {
      console.log(JSON.stringify({ ok: false, evaluated: false, reason: "NOT-EVALUATED", carriers: outcome.carriers }));
    } else {
      console.log("instrument-decay-check: NOT-EVALUATED — no manifest carrier present under .quay/ (verify worktree has no main-checkout runtime state)");
    }
    return 3;
  }

  if (opts.json) {
    printDecayReport(outcome);
  } else {
    printHuman(outcome);
  }

  if (opts.noBlock) return 0; // REPORT-ONLY 常驻路径：打印腐烂但永不红当前套件
  return outcome.anyDecayed ? 1 : 0;
}

// Name-based guard, NOT a URL comparison: quality-gate-driver / meta-driver / goal-driver
// statically import this module as a library, so esbuild inlines it into their bundles. A URL-form
// guard would become TRUE inside the host bundle (the URL is the host's) and run this module's main()
// instead of the driver's — build-plugin-dist refuses such a bundle (findEntryGuardHijacks). The
// name form is inert when inlined and still runs main() when this file is executed directly.
if (isDirectEntry(import.meta, process.argv[1], "instrument-decay-check")) {
  process.exitCode = main(process.argv);
}
