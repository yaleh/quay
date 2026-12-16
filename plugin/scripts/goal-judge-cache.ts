// goal-judge-cache.ts — 两个判官共用的裁决缓存载体读写（`.quay/*-cache.json` 的同一份实现）。
//
// MIGRATED OUT of goal-driver.ts (tasks/gap-routine-architecture-analysis-god-module-goal-driver-7643-lines):
// 第一层（充分性）与第二层（业务目标）的缓存各有一份 state，但**载体读写只有一份实现**——搬成一片
// 叶子后两个判官模块都 import 它，⛔ 不各自抄一份（硬规则 5b）。
//
// ⛔ 读写语义逐字未改（纯搬移）：单条读不懂 ⇒ 丢弃该条、整份读不到 ⇒ 空 Map（fail-closed）、
//    写失败 ⇒ 静默退化到进程内持久。

import fs from "node:fs";
import path from "node:path";

/** 缓存载体的通用读（JSON：`{version, entries:{k:{...}}}`）。`keep` 把一条原始条目映射成内部形态；
 *  返回 null ⇒ 丢弃该条（⛔ 读不懂的单条不得冒充命中）。整份读不到/解析失败 ⇒ 空 Map（fail-closed）。 */
export function readCacheMap<T>(dir: string, basename: string, keep: (v: Record<string, unknown>) => T | null): Map<string, T> {
  const out = new Map<string, T>();
  let raw: string;
  try {
    raw = fs.readFileSync(path.join(dir, basename), "utf8");
  } catch {
    return out;
  }
  try {
    const parsed = JSON.parse(raw) as { entries?: unknown } | null;
    const entries = parsed && typeof parsed === "object" ? parsed.entries : null;
    if (entries && typeof entries === "object") {
      for (const [k, v] of Object.entries(entries as Record<string, unknown>)) {
        if (v && typeof v === "object") {
          const kept = keep(v as Record<string, unknown>);
          if (kept !== null) out.set(k, kept);
        }
      }
    }
  } catch {
    /* 读不懂 ⇒ 空缓存开始（重新判，⛔ 不冒充命中） */
  }
  return out;
}

/** 缓存载体的通用写（整份覆盖；写失败 ⇒ 静默退化到进程内持久，观测性退化而非正确性破坏）。 */
export function writeCacheMap<T>(dir: string, basename: string, entries: Map<string, T>): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const obj: Record<string, T> = {};
    for (const [k, v] of entries) obj[k] = v;
    fs.writeFileSync(path.join(dir, basename), JSON.stringify({ version: 1, entries: obj }, null, 2) + "\n");
  } catch {
    /* 写失败 ⇒ 不抛 */
  }
}
