// meta-goal-outcome-disposition.ts — meta 读数的【目标级处置臂】：把 goal driver 写进
// .quay/goal-round.jsonl 的 goalOutcomeDisposition 读进 meta 层，并用本轮 store 的状态重新核准
// 它的收件人。
//
// 从 plugin/scripts/meta-driver.ts 逐字切出（tasks/gap-routine-architecture-analysis-god-module-meta-driver-6071-lines，
// finding god-module-meta-driver-6071-lines / verdict CONFIRMED）。它的两个跨簇依赖都已在**同一轮**
// 搬成兄弟模块，故这里只需 import 它们（单向，⛔ 不 import meta-driver ⇒ 不闭合 SCC）：
//   · RoundCarrierRead —— ./meta-round-carrier.ts（轮载体三态读取）
//   · goalRingValue    —— ./meta-timeseries-signals.ts（一条轮记录的 goal-ring 取值）
//
// ⛔ 公开面不变：meta-driver.ts 原样再导出这里的每一个名字。

import { ts } from "./driver-runtime.ts";
import type { RoundCarrierRead } from "./meta-round-carrier.ts";
import { goalRingValue } from "./meta-timeseries-signals.ts";

// ── 目标级处置（gap-meta-readgoaloutcomedisposition）─────────────────────────────────────────────
// 缺陷：`goal-driver.ts` 的 ⑤c 每轮算一条目标级 `goalOutcomeDisposition`（`escalate-needs-human`
// 等）并写进 `.quay/goal-round.jsonl` 的 `goal-ring` fact，而本文件从不读它 ⇒ 那条「下一步归人」的
// 结论在 meta 层没有任何消费者——它自己那一层「Fact 有零个读者」的缺陷只是被挪到了外一层。实测
// `divergences[0].repeatCount = 7`（2026-12-17T15:51:27Z），status 一轮都没变。
//
// ⛔ 不新建并行判据（DoD）：action / verdict / 升级理由 / 窗口**原样**取自生产轮记录。本层只补两件
// 载体结构上不可能携带的事——①本轮 store 里该 goal 的 status（载体的 status 是**写它那一刻**的
// 快照）；②一条会进 digest 的读数（不进 digest ⇒ 语义半永不被唤醒 ⇒ 读数到了却到不了动作，
// 正是同族缺陷 `gap-meta-readingsdigestpartsforparking` 的形态）。

/** 本层**自己**的动作词表。它复用 goal driver 的五个取值（同一个结论、同一批词，⛔ 不为同一个
 *  意思造第二个名字），只新增一个**本层才会算出**的取值：
 *  `disposed-since` = 载体当时说了 `escalate-needs-human`，但**本轮 store 里该 goal 已不 active**
 *  ⇒ 人已经处置过它（重定义/退役/达成），再升级一次是假陈述。
 *  ⛔ `evaluated:false` 时 `action` 恒为 `not-evaluated`，`cause` 具名（硬规则 3b）。 */
export const META_GOAL_OUTCOME_ACTIONS = [
  "escalate-needs-human",
  "carry-on",
  "concluded",
  "goal-not-active",
  "disposed-since",
  "not-evaluated",
] as const;
export type MetaGoalOutcomeAction = (typeof META_GOAL_OUTCOME_ACTIONS)[number];

/** 升级对象：**人**要做什么、为什么、对应哪一窗结论。`null` ⇔ 本层现在不需要升级。 */
export interface GoalOutcomeMetaEscalation {
  target: "human";
  kind: "needs-human";
  goal: string | null;
  verdict: string | null;
  reason: string;
  carrierWindowEnd: string | null;
}

/** 一条**已经被路由成 draft GOAL**的处置决策——决策通道自己的载体
 *  （`.quay/meta-driver-round.jsonl` 的 `value.decisions[]`）里的一条 accepted 记录。
 *
 *  为什么需要它（gap-meta-pendingadjudication）：`escalate-needs-human` 每轮都被重新提出，而
 *  决策通道的落地物（draft GOAL）在下一轮读数里**没有任何结构化的回链** ⇒ 本层无法区分
 *  「已经作为 draft 立过案（在等人）」与「还需要提一次」——实测同一条建议连续 43 轮、status 一轮未变。
 *  `subjectGoal` 是**被决策的那个 goal id**，由决策条目自己记录（`item.subjectGoal`）；⛔ 不从标题
 *  或散文里抽 id（那条路正是「同一个意思换个措辞就变新案」的缺陷）。 */
export interface RoutedDispositionDecision {
  /** 被路由到的 draft GOAL id（`decisions[].id`，accepted 才有值）。 */
  draftGoalId: string;
  /** 这次决策要裁的是哪个 goal。 */
  subjectGoal: string;
  /** 决策被路由的那一轮时刻（轮记录 `ts`/`at` 原样）；读不出 ⇒ null。 */
  routedAt: string | null;
}

/** 本读数「已作为 draft 裁定立案」的结构化指针：`null` ⇔ 两条取证路径都不成立——没有一条**处置路由的**
 *  决策在等裁定、**且**没有任何 draft GOAL 记录带着指向本 goal 的持久回链（或那些 draft 已离开 draft）。
 *  `routedAt:null` 是**一个真取值**（该 draft 是经记录自带的回链认出来的，它的路由时刻不在任何可读载体里）。 */
export interface PendingAdjudication {
  subjectGoal: string;
  draftGoalId: string;
  routedAt: string | null;
}

/** 一条目标级处置读数。⛔ 恒非 null（每轮都写）：`not-evaluated` 是一个**测量过的拒绝**，与
 *  「查过且无需动作」按 `action` 区分，⛔ 不共形。 */
export interface GoalOutcomeDispositionMetaReading {
  /** 本层的动作（词表见 `META_GOAL_OUTCOME_ACTIONS`）。 */
  action: MetaGoalOutcomeAction;
  /** true ⇔ 载体上确实读到了一条 goal driver **记录下的**处置（`recorded` 那一支）。 */
  evaluated: boolean;
  /** 具名拒因：`carrier-unreadable:<code>` / `no-round-record` / `disposition-absent` /
   *  `producer-not-evaluated:<cause>` / `unknown-carrier-action` / `unknown-verdict`。
   *  `null` ⇔ `evaluated:true`。⛔ 不折成布尔。 */
  cause: string | null;
  /** 载体**原样**的 action（goal driver 词表）——两个词表都留着，使「载体说什么」与「本层据此
   *  做什么」可分别核对（`disposed-since` 只可能出现在本层的 `action` 上）。 */
  carrierAction: string | null;
  goal: string | null;
  verdict: string | null;
  /** **本轮** store 里该 goal 的 status（`null` = 没有这条记录 / 读不出 status）——升级只对
   *  **仍 active** 的目标成立，这个字段就是那条判定的可核半边。 */
  goalStatus: string | null;
  /** 这条处置是在哪一轮写下的（轮记录的 `ts`/`at` 原样）——使「多久以前判的」可读，⛔ 不进 digest。 */
  carrierReadAt: string | null;
  carrierWindowEnd: string | null;
  escalation: GoalOutcomeMetaEscalation | null;
  /** 本读数**已经被作为一条 draft 裁定立案**时的结构化指针：那条 draft GOAL 仍 `status: draft` ⇒
   *  `{subjectGoal, draftGoalId, routedAt}`；否则 `null`。它让语义半能区分「已在人面前」与「还没提过」
   *  ——⛔ 不靠标题/散文里出现的 goal id 猜（匹配只按**记录下来的字段**：决策条目的 `subjectGoal`，
   *  或 draft GOAL 自己的 frontmatter `subjectGoal`）。
   *  这正是 `escalate-needs-human` 每轮重复提出却没有执行器的结构性缺口。 */
  pendingAdjudication: PendingAdjudication | null;
  /** `pendingAdjudication` 的**未评估半边**（硬规则 3b）：`null` ⇔ 决策通道读到了（无论有没有待裁项）；
   *  非空 ⇒ 决策通道读不懂（`decisions-channel-unreadable`），此时 `pendingAdjudication:null` **不得**
   *  被读成「查过、没有待裁」。
   *  ⚠️ 本字段只说**决策通道**；`pendingAdjudication` 另有记录自带的持久回链这条取证路径，故
   *  `pendingAdjudicationCause` 非空与 `pendingAdjudication` 非空可以同时成立（前者报通道状态，后者报
   *  记录里读到的事实）——⛔ 不要把它读成「pendingAdjudication 不可信」。 */
  pendingAdjudicationCause: string | null;
  /** 结论的三个旁证，原样带出（`null` = 载体没发布该列表；`[]` = 发布了一个**测量过**的空表）。 */
  notMet: string[] | null;
  guardrailViolations: string[] | null;
  contradictedAchieved: string[] | null;
}

/** 本层读它时**不需要重新解释**的载体 action 闭集（goal driver 的
 *  `GOAL_OUTCOME_DISPOSITION_ACTIONS`）。⛔ 不从 goal-driver.ts import：goal-driver **import 本文件**
 *  （`listGoalRecords` / `gateCriterion` / `goalStoreArgv`），反向 import 会造出模块环；取值按词表
 *  逐字声明，并由 `meta-driver-goal-outcome-disposition-reading.test.mjs` 对着 goal-driver 的
 *  生产轮记录形状断言（⛔ 不靠两份字面量「碰巧一致」）。 */
const CARRIER_GOAL_OUTCOME_ACTIONS: readonly string[] = [
  "escalate-needs-human",
  "carry-on",
  "concluded",
  "goal-not-active",
  "not-evaluated",
];

const strList = (v: unknown): string[] | null => {
  if (v === null) return null;
  if (!Array.isArray(v)) return null;
  return v.map((x) => String(x)).filter((s) => s !== "");
};

const nonEmptyStr = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/** 未评估读数的统一骨架（⛔ 不用 `{}`：`counts:null` 这类「没测」的取值必须显式在场，硬规则 3b）。 */
function unevaluatedGoalOutcome(cause: string, extra: Partial<GoalOutcomeDispositionMetaReading> = {}): GoalOutcomeDispositionMetaReading {
  return {
    action: "not-evaluated",
    evaluated: false,
    cause,
    carrierAction: null,
    goal: null,
    verdict: null,
    goalStatus: null,
    carrierReadAt: null,
    carrierWindowEnd: null,
    escalation: null,
    pendingAdjudication: null,
    pendingAdjudicationCause: null,
    notMet: null,
    guardrailViolations: null,
    contradictedAchieved: null,
    ...extra,
  };
}

/** GOAL id 的字面形状——`subjectGoal` 与 `draftGoalId` 都必须过这关，⛔ 空白/散文不参与身份。 */
const GOAL_ID_RE = /^GOAL-[0-9]+$/;

/** 决策通道里一条 accepted 记录的结构（`fileDecisions` 的 `DecisionResult` 原样落进轮载体）。 */
const isGoalId = (v: unknown): v is string => typeof v === "string" && GOAL_ID_RE.test(v);

/** 同一 fact 里那条读数的 `goalOutcomeDisposition.goal`——它是这条决策**结构上的**「被裁的 goal」
 *  （读数按构造只讲一个目标）。`null` ⇔ 该 fact 没发布 `goalOutcomeDisposition` / `goal` 不是
 *  GOAL-id 字面形状（⛔ 读不懂的输入不得凑成一条看起来合格的回链，硬规则 3b）。
 *
 *  为什么读取侧必须有这条：`item.subjectGoal` 的回填是 **2026-12-19T20:20Z（7e3ef2b24）修在写入侧的**
 *  规则；在那之前立案的轮记录（实测 GOAL-922 写于 11:50Z，早 8.5 小时）没有该字段，却**同一条 fact
 *  带着** `goalOutcomeDisposition.goal`。与 `meta-driver.ts` 的 `backfillDecisionSubjectGoal` 同一条
 *  规则、改在读取侧，使「回填修复之前立案的待裁项」不再被静默读成「从未立案」（两种状态同形）。 */
const readingGoalOf = (value: Record<string, unknown>): string | null => {
  const d = value.goalOutcomeDisposition;
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const g = (d as Record<string, unknown>).goal;
  return isGoalId(g) ? g : null;
};

/** 从**同一份** meta 轮载体记录里抽出「从目标级处置读数路由出去的、已接受的决策」。
 *
 *  身份两半都必须是**记录下来的字段**：`id`（draft GOAL，accepted 才有）+ 被裁的 goal——它优先取
 *  `item.subjectGoal`（条目自己记录的，权威）；缺失或形状不合格时取**同一 fact 里那条读数的
 *  `goalOutcomeDisposition.goal`**（见 `readingGoalOf`）。⛔ 两条路都不解析标题/散文（那会把
 *  「换个措辞重述」当成新事实，正是本任务要消灭的重复）。
 *  `item.evidenceKey` 必须落在本读数上（`goalOutcomeDisposition...`）：一条决策即使误填了
 *  `subjectGoal`，只要它不是从本读数路由的，就不算本读数的待裁项。
 *  ⛔ 不接受 `accepted:false` / `id:null`（没落地的建议不是「已立案」）。 */
export function extractRoutedDispositionDecisions(
  records: Array<Record<string, unknown>>,
): RoutedDispositionDecision[] {
  const out: RoutedDispositionDecision[] = [];
  const seen = new Set<string>();
  for (const round of records) {
    if (!round || typeof round !== "object") continue;
    const facts = round.facts;
    if (!Array.isArray(facts)) continue;
    const routedAt = nonEmptyStr(round.ts) ?? nonEmptyStr(round.at);
    for (const f of facts) {
      if (!f || typeof f !== "object") continue;
      const value = (f as Record<string, unknown>).value;
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const decisions = (value as Record<string, unknown>).decisions;
      if (!Array.isArray(decisions)) continue;
      const readingGoal = readingGoalOf(value as Record<string, unknown>);
      for (const raw of decisions) {
        if (!raw || typeof raw !== "object") continue;
        const d = raw as Record<string, unknown>;
        if (d.accepted !== true) continue;
        if (!isGoalId(d.id)) continue;
        const item = d.item;
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const it = item as Record<string, unknown>;
        // 条目自己记录的 subjectGoal 权威；缺失（回填修复之前写下）⇒ 用同一条读数的 goal 重建。
        const subjectGoal = isGoalId(it.subjectGoal) ? it.subjectGoal : readingGoal;
        if (subjectGoal === null) continue;
        const key = nonEmptyStr(it.evidenceKey);
        if (key === null || !key.startsWith("goalOutcomeDisposition")) continue;
        // 同一 (draftGoalId, subjectGoal) 只留一条（载体理论上每条只出现一次；重复时以最后一次为准）。
        const id = `${d.id}\u0000${subjectGoal}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ draftGoalId: d.id, subjectGoal, routedAt });
      }
    }
  }
  return out;
}

/** **draft GOAL 记录自己的**持久回链字段（frontmatter `subjectGoal` = 「我裁的是哪个 goal」）。
 *
 *  为什么需要它（gap-meta-derivependingadjudication）：决策通道的载体是
 *  `.quay/meta-driver-round.jsonl`，它**会被轮转**（实测保留窗口起点 2026-12-19T12:09Z，而 GOAL-919
 *  立案于 12-13、GOAL-922 于 12-19T11:31Z，两条都落在窗口之外，且 GOAL-918 在载体里一条 routing
 *  轮都没有）⇒ 只从载体推导的 `pendingAdjudication` 对这两个 draft **永远**是 null ⇒ 同一条 AC-968
 *  建议被连续重提 107 轮。链接一旦只存在于可轮转载体，「已立案」与「从未立案」就会在某个时间点之后
 *  永久同形（硬规则 3b）。故链接必须落在**记录自己**身上：git 可见、不随轮转消失。
 *  ⛔ 这仍是同一个机制（`pendingAdjudication` 的两条取证路径），⛔ 不是并行机制，⛔ 也不从标题/散文
 *  抽 id——写入侧由读数结构性地决定（`backfillDecisionSubjectGoal`），读取侧只认这个**记录下来的字段**。 */
export const GOAL_RECORD_SUBJECT_GOAL_FIELD = "subjectGoal";

/** 本读数是否**已经在等人裁定**。两条取证路径，缺一不可（硬规则 3b：两条都不成立才是「没有待裁」）：
 *
 *  ① **载体路由**（原有）：决策条目记录的 `item.subjectGoal` 命中本 goal，**且**那条 draft GOAL
 *     现在仍是 `status: draft`（`records` = 本轮 store 的同一批记录）。
 *  ② **记录自带的持久回链**（本任务）：draft GOAL 的 frontmatter `subjectGoal` 命中本 goal。这条路
 *     在载体轮转之后仍成立，且与载体的是否可读**无关**——`routedDecisions === null` 只让 ① 缺席，
 *     不让 ② 缺席（`pendingAdjudicationCause` 仍如实报告决策通道读不懂）。
 *
 *  匹配⛔ 不看标题/散文：两条路径都只认**记录下来的字段**（换个措辞重述同一裁定不算新案）。
 *  多条候选 ⇒ 取 `routedAt` 最近的那条（它就是「已经挂在我面前」的那一条；持久回链没有路由时刻
 *  ⇒ `routedAt:null`，排序上让位给带时刻的载体条目，同为 null 时取 id 最大的那条——确定性、不猜语义）。
 *  只剩非 draft 的 ⇒ `null`（人已处置 / 已离开待裁面）。 */
export function derivePendingAdjudication(
  subjectGoal: string | null,
  routedDecisions: readonly RoutedDispositionDecision[] | null,
  records: Array<Record<string, unknown>>,
): PendingAdjudication | null {
  if (subjectGoal === null) return null;
  const drafts: RoutedDispositionDecision[] = [];
  const seen = new Set<string>();
  const push = (d: RoutedDispositionDecision): void => {
    if (seen.has(d.draftGoalId)) return;
    seen.add(d.draftGoalId);
    drafts.push(d);
  };
  // ① 决策通道：只保留「仍然 draft」的那些（人已处置的那条不再进候选）。
  for (const d of routedDecisions ?? []) {
    if (d.subjectGoal !== subjectGoal) continue;
    const rec = records.find((r) => String(r.id ?? "") === d.draftGoalId);
    if (rec === undefined || String(rec.status ?? "") !== "draft") continue;
    push(d);
  }
  // ② 记录自带的持久回链（不依赖载体）：字段必须**是** GOAL id 且等于本 goal，记录必须是 draft。
  for (const rec of records) {
    const id = nonEmptyStr(rec.id);
    if (id === null || !isGoalId(id)) continue;
    const link = nonEmptyStr(rec[GOAL_RECORD_SUBJECT_GOAL_FIELD]);
    if (link === null || !isGoalId(link) || link !== subjectGoal) continue;
    if (String(rec.status ?? "") !== "draft") continue;
    push({ draftGoalId: id, subjectGoal, routedAt: null });
  }
  if (drafts.length === 0) return null;
  const latest = [...drafts].sort((a, b) => {
    const at = a.routedAt ?? "";
    const bt = b.routedAt ?? "";
    if (at !== bt) return at < bt ? -1 : 1;
    return a.draftGoalId < b.draftGoalId ? -1 : a.draftGoalId > b.draftGoalId ? 1 : 0;
  })[drafts.length - 1];
  return { subjectGoal, draftGoalId: latest.draftGoalId, routedAt: latest.routedAt };
}

/** **本轮 store 里全部**「有人正在裁定」的 goal ⇒ 待裁指针（每个被裁 goal 至多一条）。
 *
 *  为什么需要它（gap-meta-handlerkindfor-2）：`GoalOutcomeDispositionMetaReading.pendingAdjudication`
 *  只描述**轮载体最新那条处置**的 goal（`deriveGoalOutcomeDisposition` 从载体记录的 `goal` 出发），
 *  而 `divergences` 的 handler 是**按 AC** 逐条派生的 —— 一条 AC 的 goal 完全可以不是载体最新那条
 *  处置的 goal。于是「这个 AC 的目标正由人裁定」这件**同一份读数里已经有的事**在 handler 上不可见，
 *  该 AC 的 handler 仍报 `none/absent`（=「没人管」），probe 每轮重提同一建议（AC-968：149 轮）。
 *
 *  ⛔ 这不是第二个机制：每个候选 goal 的待裁判定都交给**已有的** `derivePendingAdjudication`
 *  （两条取证路径、去重、「仍是 draft」、latest 的规则只此一份）。本函数只做新的一步——把那条
 *  判定从「载体最新处置的那**一个** goal」扩到「本轮记录里**出现过的**每个被裁 goal」：
 *  候选 = ① 已接受的、从本读数路由出去的决策记录的 `subjectGoal`；② `status: draft` 且自带
 *  `subjectGoal` 持久回链的 GOAL 记录（载体轮转后仍成立的那条路）。
 *  候选只来自**记录下来的字段**，⛔ 不从标题/散文抽 id。
 *
 *  ⛔ 本函数不读盘、不重读 store（调用方已读过；第二次读会拼出一个不存在的状态组合）。
 *  ⚠️ 三态：`routedDecisions === null`（决策通道读不懂）**只**让路径①缺席——路径②仍会命中；
 *  而返回数组里没有 G 在这种情况下**不是**「查过、G 没有待裁」，只是「没读到」。
 *  该未评估半边不进本条读数（它已有既有载体：`pendingAdjudicationCause` / `recurrenceEvaluated`），
 *  且本函数只用于**把已读到的待裁事实交给 handler**（absent → parked 的升级），⛔ 不用它反过来
 *  断言「某 goal 没有待裁」。 */
export function draftGoalPendingAdjudications(
  records: readonly Record<string, unknown>[],
  routedDecisions: readonly RoutedDispositionDecision[] | null,
): PendingAdjudication[] {
  const subjects = new Set<string>();
  for (const d of routedDecisions ?? []) if (isGoalId(d.subjectGoal)) subjects.add(d.subjectGoal);
  for (const rec of records) {
    if (!rec || typeof rec !== "object") continue;
    if (!isGoalId(rec.id)) continue;
    if (String(rec.status ?? "") !== "draft") continue;
    const link = nonEmptyStr(rec[GOAL_RECORD_SUBJECT_GOAL_FIELD]);
    if (link !== null && isGoalId(link)) subjects.add(link);
  }
  const byGoal = records as Array<Record<string, unknown>>;
  return [...subjects]
    .sort()
    .map((goal) => derivePendingAdjudication(goal, routedDecisions, byGoal))
    .filter((p): p is PendingAdjudication => p !== null);
}

/** `goal` 已读出来时一并产出的待裁两字段（`routedDecisions:null` = 决策通道读不懂 ⇒ 具名拒因；
 *  ⛔ 它不让记录自带的持久回链那条取证路径缺席，见 `derivePendingAdjudication` 的 ②）。 */
function pendingFields(
  goal: string | null,
  routedDecisions: readonly RoutedDispositionDecision[] | null,
  records: Array<Record<string, unknown>>,
): Pick<GoalOutcomeDispositionMetaReading, "pendingAdjudication" | "pendingAdjudicationCause"> {
  return {
    pendingAdjudication: derivePendingAdjudication(goal, routedDecisions, records),
    pendingAdjudicationCause:
      goal !== null && routedDecisions === null ? "decisions-channel-unreadable" : null,
  };
}

/** 纯函数：从**已读出的**轮记录 + 本轮 store 记录派生处置读数。
 *
 *  - `carrier.ok:false` ⇒ `carrier-unreadable:<code>`（读不懂 ≠ 没有历史）
 *  - 没有任何一条带 `goal-ring` 读数的轮 ⇒ `no-round-record`
 *  - 最新那条 `goal-ring` 的 value 里没有 `goalOutcomeDisposition` ⇒ `disposition-absent`
 *    （⛔ 不往更旧的轮回溯：那是把上一轮的结论当成这一轮的——载体自己说了「这一轮没发布」）
 *  - 生产者的 `action:"not-evaluated"` ⇒ `producer-not-evaluated:<cause>`（原样保留它的拒因）
 *  - action 落在闭集外 ⇒ `unknown-carrier-action`（⛔ 猜成任一已知态）
 *  - verdict 落在闭集外（`achieved`/`continue`/`not-achieved`）⇒ `unknown-verdict`
 *
 *  `routedDecisions` = **同一次** meta 轮载体读里抽出的、从本读数路由出去且已接受的决策（见
 *  `extractRoutedDispositionDecisions`）。`null` = 决策通道读不懂 ⇒ `pendingAdjudicationCause` 具名，
 *  ⛔ 不要让 `pendingAdjudication:null` 冒充「查过、没有待裁」（硬规则 3b）。
 */
export function deriveGoalOutcomeDisposition(
  carrier: RoundCarrierRead,
  records: Array<Record<string, unknown>>,
  routedDecisions: readonly RoutedDispositionDecision[] | null = null,
): GoalOutcomeDispositionMetaReading {
  if (!carrier.ok) return unevaluatedGoalOutcome(`carrier-unreadable:${carrier.code}`);
  let round: Record<string, unknown> | null = null;
  let value: Record<string, unknown> | null = null;
  for (let i = carrier.records.length - 1; i >= 0; i -= 1) {
    const v = goalRingValue(carrier.records[i]);
    if (v !== null) {
      round = carrier.records[i];
      value = v;
      break;
    }
  }
  if (round === null || value === null) return unevaluatedGoalOutcome("no-round-record");
  const readAt = nonEmptyStr(round.ts) ?? nonEmptyStr(round.at);
  const d = value.goalOutcomeDisposition;
  if (!d || typeof d !== "object" || Array.isArray(d)) {
    return unevaluatedGoalOutcome("disposition-absent", { carrierReadAt: readAt });
  }
  const record = d as Record<string, unknown>;
  const carrierAction = nonEmptyStr(record.action);
  const goal = nonEmptyStr(record.goal);
  const verdict = nonEmptyStr(record.verdict);
  const goalRecord = goal === null ? undefined : records.find((r) => String(r.id ?? "") === goal);
  // status 缺失 ⇒ `null`（⛔ 不当成 "active"：读不出状态的目标不配得到一条升级，同 goal-driver 的
  // `readGoalOutcomeDisposition` —— 那里读不出就判 `goal-not-active`）。
  const goalStatus = goalRecord === undefined ? null : nonEmptyStr(goalRecord.status);
  const base = {
    carrierAction,
    goal,
    verdict,
    goalStatus,
    carrierReadAt: readAt,
    carrierWindowEnd: nonEmptyStr(record.carrierWindowEnd),
    notMet: strList(record.notMet),
    guardrailViolations: strList(record.guardrailViolations),
    contradictedAchieved: strList(record.contradictedAchieved),
    ...pendingFields(goal, routedDecisions, records),
  };
  if (carrierAction === null || !CARRIER_GOAL_OUTCOME_ACTIONS.includes(carrierAction)) {
    return unevaluatedGoalOutcome("unknown-carrier-action", base);
  }
  // 生产者自己没读成 ⇒ 原样接住它的拒因（⛔ 本层也不得给出一个「无需动作」的取值）。
  if (carrierAction === "not-evaluated") {
    return unevaluatedGoalOutcome(`producer-not-evaluated:${nonEmptyStr(record.cause) ?? "unknown"}`, base);
  }
  // verdict 闭集（生产者侧同源：achieved / continue / not-achieved）。⛔ 猜。
  if (verdict !== "achieved" && verdict !== "continue" && verdict !== "not-achieved") {
    return unevaluatedGoalOutcome("unknown-verdict", base);
  }
  if (carrierAction !== "escalate-needs-human") {
    // carry-on / concluded / goal-not-active：载体自己说无需升级 ⇒ 本层照抄它的动作，`escalation:null`。
    return { ...base, action: carrierAction as MetaGoalOutcomeAction, evaluated: true, cause: null, escalation: null };
  }
  // 载体当时说「归人」。**本层重新核一次收件人**：目标若已不在 active，人已经处置过它。
  if (goalStatus !== "active") {
    return { ...base, action: "disposed-since", evaluated: true, cause: null, escalation: null };
  }
  const carrierEscalation =
    record.escalation && typeof record.escalation === "object" && !Array.isArray(record.escalation)
      ? (record.escalation as Record<string, unknown>)
      : null;
  const reason =
    nonEmptyStr(carrierEscalation?.reason) ??
    `goal-level verdict "${verdict}" for ${goal ?? "an unnamed goal"} (carrier window ending ${base.carrierWindowEnd ?? "unknown"}): ` +
      "re-measuring the same carrier cannot turn a negative conclusion positive, so the next step belongs to a human" +
      " — re-scope the goal, retire it, or rule the measurement invalid";
  return {
    ...base,
    action: "escalate-needs-human",
    evaluated: true,
    cause: null,
    escalation: {
      target: "human",
      kind: "needs-human",
      goal,
      verdict,
      reason,
      carrierWindowEnd: base.carrierWindowEnd,
    },
  };
}

// ⛔ 不提供「自己再读一次载体」的便捷入口：`collectReadings` 与 `timeSeries` 共用**同一次**
//  `readRoundCarrier` 结果（第二次读会让两段读数落在不同时刻、拼出一个不存在的状态组合）。

/** 目标级处置对摘要的贡献：**必须进** digest——不进的话「一条升级出现了」不改变摘要 ⇒ 语义半不被
 *  唤醒 ⇒ 读数到了却到不了动作（同 `readingsDigestPartsForParking` 的教训）。
 *  ⛔ 只取会改变判读结论的位：动作 + 被点名的 goal id。⛔ `carrierReadAt`（时间）与三个旁证列表
 *  （每条 AC 失败都会让它们变）不进——它们会随测量波动，进了会让变化检测恒不相等（硬规则 4 推论一）。
 *  三态各一个独立 token（⛔「字段不在」不得与「查过、无需动作」同形，硬规则 3b）：
 *  `goaloutcome:u[:cause]` = 未评估；`goaloutcome:escalate:<GOAL-id>[:pending:<draft-id>]` = 要人
 *  （`pending` 半边只在**已在待裁面**时出现：一条升级「从没提过」与「已经立成 draft 在等」是两种
 *  状态，摘要必须能区分——⛔ 不把 `routedAt` 放进 token：那是时间，每轮不必变）；其余动作逐字进。 */
export function readingsDigestPartsForGoalOutcomeDisposition(
  r: GoalOutcomeDispositionMetaReading | null | undefined,
): string[] {
  if (!r || typeof r !== "object") return ["goaloutcome:u"];
  if (r.action === "not-evaluated" || r.evaluated !== true) {
    return [`goaloutcome:u:${r.cause ?? "unknown"}`];
  }
  if (r.action === "escalate-needs-human") {
    const p = r.pendingAdjudication;
    return [`goaloutcome:escalate:${r.goal ?? "?"}${p ? `:pending:${p.draftGoalId}` : ""}`];
  }
  return [`goaloutcome:${r.action}`];
}

