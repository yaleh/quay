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
    notMet: null,
    guardrailViolations: null,
    contradictedAchieved: null,
    ...extra,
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
 */
export function deriveGoalOutcomeDisposition(
  carrier: RoundCarrierRead,
  records: Array<Record<string, unknown>>,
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
 *  `goaloutcome:u[:cause]` = 未评估；`goaloutcome:escalate:<GOAL-id>` = 要人；其余动作逐字进。 */
export function readingsDigestPartsForGoalOutcomeDisposition(
  r: GoalOutcomeDispositionMetaReading | null | undefined,
): string[] {
  if (!r || typeof r !== "object") return ["goaloutcome:u"];
  if (r.action === "not-evaluated" || r.evaluated !== true) {
    return [`goaloutcome:u:${r.cause ?? "unknown"}`];
  }
  if (r.action === "escalate-needs-human") return [`goaloutcome:escalate:${r.goal ?? "?"}`];
  return [`goaloutcome:${r.action}`];
}

