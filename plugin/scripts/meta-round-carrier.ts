// meta-round-carrier.ts — meta 轮载体（.quay/meta-driver-round.jsonl）的【路径 + 三态流式读取
// + 偏离重复计数（机械算术）】。
//
// 从 plugin/scripts/meta-driver.ts 逐字切出（tasks/gap-routine-architecture-analysis-god-module-meta-driver-6071-lines，
// finding god-module-meta-driver-6071-lines / verdict CONFIRMED）。这一簇的闭包只有两个外部量：
// 载体的相对路径常量（ROUND_CARRIER_REL，本轮**随读取逻辑一起搬来**——路径与读它是同一件事，
// 在这里只有一份定义）和「一条偏离的身份」两字段（id/kind）。后者本模块用一个**本地结构类型**
// DivergenceIdentity 表达，⛔ 不 import meta-driver 的 Divergence —— 那会闭合一个 typeScc。
//
// ⛔ 公开面不变：meta-driver.ts 原样再导出这里的每一个名字。

import fs from "node:fs";
import path from "node:path";
import { streamLines } from "./prod-data-audit.ts";

/** 载体：每轮一条记录（与 quality-round.jsonl 同族，gitignored 运行时状态）。
 *  （2026-12-18 随本簇一起从 meta-driver.ts 搬来：路径常量与读它的读者同一份定义。） */
export const ROUND_CARRIER_REL = path.join(".quay", "meta-driver-round.jsonl");

/** 本模块要的「一条偏离」的全部：身份两字段。⛔ 不是 Divergence 的复制品——调用方传进来的
 *  结构只要带 id/kind 即可（TypeScript 结构化赋值），故这里不需要也不许 import meta-driver。 */
interface DivergenceIdentity {
  id: string;
  kind: string;
}

// ── 重复计数（从自己的载体机械算出）────────────────────────────────────────────────────────────
// gap-meta-divergence-recommendation-recurrence-invisible — divergences 是四条输出通道里唯一没有
// 执行器的一条，而 meta-driver 每轮全新上下文 ⇒ 结构上无法发现自己已把同一建议重复了 N 轮。
// ⛔ 修法不是给语义半塞历史（那会破坏 profiles.yml:77 的「每轮全新上下文」抗漂移设计），
// 而是把一个【机械可算的量】作为读数交给它：从它自己的载体算出「这条 (id, kind) 已连续
// 多少轮给出建议」。机械层算术、语义层判断，与 ADR-033 的切分一致。

/** 一条 (id, kind) 的重复历史（机械算术，⛔ 不含任何判断）。 */
export interface DivergenceRecurrence {
  repeatCount: number;
  lastRecommendation: string | null;
}

/** 稳定键：id + kind 联合定位一条偏离（⛔ 只按 id 会混掉同一 AC 的不同偏离类别）。 */
export function divergenceKey(id: string, kind: string): string {
  return `${id}::${kind}`;
}

/** 从载体记录里抽出【产生建议的轮】（judge round = 有 fact 的 value.interpretations 数组）。
 *  ⛔ 不是每条载体记录都判读过：两次复核之间是 routine 未到期的空心跳（facts=[]），
 *  变化检测闸还会跳过没变的轮（semantic=skipped-unchanged，无 interpretations 键）——
 *  这些都不产生建议，故既不计入、也不打断连续（「已连续 N 轮」数的是产生建议的轮）。 */
export function extractJudgeRounds(records: Array<Record<string, unknown>>): Array<Array<Record<string, unknown>>> {
  const out: Array<Array<Record<string, unknown>>> = [];
  for (const rec of records) {
    const facts = rec.facts;
    if (!Array.isArray(facts)) continue;
    for (const f of facts) {
      if (!f || typeof f !== "object") continue;
      const value = (f as Record<string, unknown>).value;
      if (!value || typeof value !== "object") continue;
      const interps = (value as Record<string, unknown>).interpretations;
      if (Array.isArray(interps)) { out.push(interps as Array<Record<string, unknown>>); break; }
    }
  }
  return out;
}

/** 轮载体读取的**三态**结果（硬规则 3b）。
 *
 *  缺陷本体（gap-meta-readmetacarrier）：旧实现整文件 `fs.readFileSync(rel,"utf8")`，而生产
 *  `.quay/meta-driver-round.jsonl` 已达 2.2 GB > V8 的最大字符串长度 0x1fffffe8 ⇒ `ERR_STRING_TOO_LONG`
 *  被 `catch { return [] }` 吞成「没有历史」⇒ `computeDivergenceRecurrence` 对每条 (id,kind) 恒报
 *  repeatCount=0（= 「本轮首次」），重复建议的自纠机制整条失效。**读不懂输入与「没有历史」同形**。
 *
 *  ⇒ 独立取值：`ok:true` 才是「读全了」（文件不存在 = 真的没有历史，也是 ok:true + 空数组）；
 *    `ok:false` = 载体【存在但读不懂】（I/O 错、单行超预算），调用方必须与「没有历史」分开处置。 */
export type RoundCarrierRead =
  | { ok: true; records: Array<Record<string, unknown>> }
  | { ok: false; code: string };

/** 通用轮载体读取：**流式**逐行解析 jsonl（坏行跳过，⛔ 一行坏 JSON 不使机制失明），
 *  ⛔ 从不把整个载体物化成一条字符串（峰值内存与文件大小无关）。单一真相源：meta 载体与 goal 载体
 *  共用这一条读取逻辑（⛔ 不各写一份解析，硬规则 5b）。
 *
 *  流式读取复用 `prod-data-audit.ts` 的 `streamLines`（gap-prod-data-audit-whole-file-read-crashes-on-
 *  carrier-over-v8-string-limit 建立的既有机制）——⛔ 不在这里再写一份逐行读取器（DoD：不新建并行机制）。
 *  单行超过 `MAX_LINE_CHARS` ⇒ 这一行读不懂 ⇒ 整次读取作废（`ok:false, code:"line-too-long"`），
 *  ⛔ 不给一个偏小的记录集冒充实历史。 */
export function readRoundCarrier(root: string, rel: string): RoundCarrierRead {
  const file = path.join(root, rel);
  // 不存在 = 「没有历史」（硬规则 3b 的合法一支），⛔ 不是读失败；其余 stat 错误 = 读不懂。
  try { fs.statSync(file); } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") return { ok: true, records: [] };
    return { ok: false, code: typeof code === "string" && code.length > 0 ? code : "stat-error" };
  }
  const records: Array<Record<string, unknown>> = [];
  let lineTooLong = false;
  try {
    streamLines(file, (line) => {
      // `null` = 这一行超出读取预算（⛔ 不是空行）⇒ 提前停：已不可能给出完整历史。
      if (line === null) { lineTooLong = true; return false; }
      const t = line.trim();
      if (!t) return undefined;
      try { records.push(JSON.parse(t) as Record<string, unknown>); } catch { /* 坏行跳过 */ }
      return undefined;
    });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    return { ok: false, code: typeof code === "string" && code.length > 0 ? code : "read-error" };
  }
  if (lineTooLong) return { ok: false, code: "line-too-long" };
  return { ok: true, records };
}

/** 读自己的载体（解析不了的行跳过，⛔ 不因一行坏 JSON 使机制失明）。
 *  ⛔ 返回**三态结果**而不是裸数组：旧签名在载体读不懂时返回 `[]`，与「没有历史」同形 ⇒
 *  调用侧算出的 repeatCount=0（「本轮首次」）是假的。 */
export function readMetaCarrier(root: string): RoundCarrierRead {
  return readRoundCarrier(root, ROUND_CARRIER_REL);
}

/** 对当前每条 divergence 算「已连续多少轮产生同一 (id, kind) 建议」。
 *  从最新一轮往旧走，只数【产生建议的轮】（extractJudgeRounds 已滤掉心跳/跳过轮），
 *  遇第一个不含该 (id, kind) 的判读轮即停（连续被打破）。lastRecommendation = 最近那次的原句。 */
export function computeDivergenceRecurrence(
  judgeRounds: Array<Array<Record<string, unknown>>>,
  divergences: DivergenceIdentity[],
): Map<string, DivergenceRecurrence> {
  const out = new Map<string, DivergenceRecurrence>();
  for (const d of divergences) {
    const k = divergenceKey(d.id, d.kind);
    let count = 0;
    let last: string | null = null;
    let captured = false;
    for (let i = judgeRounds.length - 1; i >= 0; i--) {
      const round = judgeRounds[i];
      const hit = round.find((it) => divergenceKey(String(it.id ?? ""), String(it.kind ?? "")) === k);
      if (!hit) break; // 连续被打断：这一判读轮没有此 (id, kind) 建议
      count++;
      if (!captured) { captured = true; last = typeof hit.recommendation === "string" ? (hit.recommendation as string) : null; }
    }
    out.set(k, { repeatCount: count, lastRecommendation: last });
  }
  return out;
}

