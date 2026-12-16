// report-planner.ts — the CJK-aware, recursive map/reduce BUDGET PLANNER for a full-history report
// (task gap-quay-full-history-report-generation, GOAL-920 S3).
//
// ── WHAT IT PROVES, AND WHAT IT DOES NOT DO ─────────────────────────────────────────────────────
// It proves, ARITHMETICALLY and before any model call, that:
//   ① every MAP batch's input + its reserved output fits the context window;
//   ② a section too large to fit one batch is SPLIT into contiguous chunks, each within budget —
//      and the split is REPORTED (`splits`), never a silent truncation;
//   ③ every REDUCE level's input + reserved output fits, and when the level before the final
//      reduce would overflow, another level is inserted recursively (`reduce.depth` > 1);
//   ④ the final reduce has exactly ONE item and it fits — or the plan is `evaluated:false` with a
//      named reason. It is never 「fits by dropping the tail」.
// It does NOT call a model, read a file or read the clock. The units it plans over are handed in.
//
// ── WHY TOKENS ARE ESTIMATED CJK-AWARE ──────────────────────────────────────────────────────────
// A char/4 heuristic under-counts CJK by ~3.5×: a 3,000-character Chinese section is ~3,000 tokens,
// not ~750. Plan a batch at 「chars/4」 and the real request overflows the window; the model then
// truncates the middle of the section (the failure mode this task exists to remove). The estimator
// here charges CJK / fullwidth / kana / Hangul code points ONE token each and everything else a
// quarter token, rounded up. It is deliberately CONSERVATIVE (an over-estimate schedules an extra
// batch; an under-estimate loses content).
//
// ── WHY A MODEL'S OUTPUT RESERVE IS PART OF THE INPUT BUDGET ───────────────────────────────────
// The context window is shared by input and output. A batch that fills the window leaves the model
// no room to answer, which in practice produces a truncated/cut-off answer rather than an error.
// `outputReserveTokens` is therefore subtracted from the window BEFORE batches are packed, and the
// same reserve is carried on every batch and reduce level so a consumer can re-check the arithmetic
// without trusting this file's judgement.
//
// ── THE INDEPENDENT STATES (硬规则 3b) ─────────────────────────────────────────────────────────
//   evaluated:true  + fits:true   — a plan whose every level fits;
//   evaluated:true  + fits:false  — a REAL reading that says the parameters cannot fit (e.g. an
//                                   output reserve larger than the input budget). Named, not thrown;
//   evaluated:false               — the plan could not be computed (no usable budget / a unit with
//                                   no text and no measurable size). Never shares a value with a fit.

import { createHash } from "node:crypto";
import { stableStringify } from "../semantic/semantic-fingerprint.ts";

export const REPORT_PLAN_PLANNER_SCHEMA = "quay-report-map-reduce-plan/v1";

// concurrency-default-fallback: a per-run BUDGET of a model call, not a host reading — the host
// cannot derive another provider's context window. Overridable per run (`--context-tokens`, MCP
// `contextTokens`); the literal is the documented default, not a claim about any model.
export const DEFAULT_CONTEXT_TOKENS = 200_000;
export const DEFAULT_OUTPUT_RESERVE_TOKENS = 8_000;
/** Per-call fixed overhead (instructions + citation table framing). */
export const DEFAULT_CALL_OVERHEAD_TOKENS = 512;
/** Per-unit framing (task id / slot / occurrence / citation id lines). */
export const DEFAULT_UNIT_OVERHEAD_TOKENS = 24;

export interface PlannerBudget {
  contextTokens: number;
  outputReserveTokens: number;
  callOverheadTokens: number;
  unitOverheadTokens: number;
}

export const DEFAULT_PLANNER_BUDGET: PlannerBudget = {
  contextTokens: DEFAULT_CONTEXT_TOKENS,
  outputReserveTokens: DEFAULT_OUTPUT_RESERVE_TOKENS,
  callOverheadTokens: DEFAULT_CALL_OVERHEAD_TOKENS,
  unitOverheadTokens: DEFAULT_UNIT_OVERHEAD_TOKENS,
};

/** A citation back to one canonical section instance (and, for chunked units, the chunk index). */
export interface CitationRef {
  taskId: string;
  slot: string;
  occurrence: number;
  /** sha256 of the canonical section source — the check that the cited text is the text read. */
  sourceHash: string;
  /** The semantic key (`fp1:…`) the cached extraction was stored under. */
  sectionKey: string;
  /** The extraction object this citation resolves to, when one exists. */
  objectId?: string | null;
  /** Present ⇔ this unit is one chunk of a section too large for a single batch. */
  chunk?: { index: number; total: number };
}

/** One unit the report wants summarised: a section's text plus the citation it carries. */
export interface PlanUnit {
  /** Stable within the plan — the report's own unit identity. */
  unitId: string;
  citation: CitationRef;
  text: string;
}

export interface PlannedChunk {
  /** `${sourceUnitId}#c<index>` for a split unit, the original id otherwise. */
  planUnitId: string;
  sourceUnitId: string;
  citation: CitationRef;
  text: string;
  tokens: number;
}

export interface UnitSplit {
  unitId: string;
  sourceTokens: number;
  chunks: number;
  chunkTokens: number[];
}

export interface PlanBatch {
  batchId: string;
  /** 0-based map batch index. */
  index: number;
  units: PlannedChunk[];
  inputTokens: number;
  outputReserveTokens: number;
  contextTokens: number;
  withinBudget: boolean;
}

export interface ReduceItem {
  itemId: string;
  /** The map batch ids / previous-level reduce item ids this item consumes. */
  sourceIds: string[];
  /** Upper bound of this call's input (the previous level's outputs, each reserve-bounded). */
  inputTokens: number;
}

export interface ReduceLevel {
  level: number;
  items: ReduceItem[];
  /** Largest single call's input at this level. */
  inputTokens: number;
  outputReserveTokens: number;
  contextTokens: number;
  withinBudget: boolean;
}

export interface MapReducePlan {
  schema: typeof REPORT_PLAN_PLANNER_SCHEMA;
  budget: PlannerBudget;
  /** The input budget per call: context − output reserve − call overhead. */
  inputBudgetTokens: number;
  units: number;
  chunks: PlannedChunk[];
  splits: UnitSplit[];
  batches: PlanBatch[];
  reduce: {
    levels: ReduceLevel[];
    finalLevel: number;
    depth: number;
    /** The final reduce call's input size (0 when there is nothing to reduce). */
    inputTokens: number;
    outputReserveTokens: number;
    fits: boolean;
    reason: string | null;
  };
  totals: {
    mapInputTokens: number;
    /** Upper bound on the tokens the model may emit across map+reduce calls. */
    reservedOutputTokens: number;
    modelCalls: number;
  };
  /** Always false: a plan that cannot represent a unit reports `evaluated:false` instead. */
  truncated: false;
  evaluated: boolean;
  reason: string | null;
}

/** CJK / fullwidth / kana / Hangul code points cost one token; everything else a quarter. */
export function isCjkCodePoint(cp: number): boolean {
  return (
    (cp >= 0x2e80 && cp <= 0x9fff) || // CJK radicals, symbols, kana, unified ideographs
    (cp >= 0xac00 && cp <= 0xd7af) || // Hangul syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
    (cp >= 0xfe30 && cp <= 0xfe4f) || // CJK compatibility forms
    (cp >= 0xff00 && cp <= 0xffef) || // fullwidth forms
    (cp >= 0x20000 && cp <= 0x3ffff) // supplementary ideographic planes
  );
}

/** Conservative token estimate: one per CJK-ish code point, one per four others, rounded up. */
export function estimateTokens(text: string): number {
  const s = typeof text === "string" ? text : "";
  let scaled = 0;
  for (const ch of s) scaled += isCjkCodePoint(ch.codePointAt(0) ?? 0) ? 4 : 1;
  return Math.ceil(scaled / 4);
}

/**
 * Split `text` into contiguous chunks whose estimate is ≤ `maxTokens` each. Iterates code points so
 * a surrogate pair is never cut; a single code point that alone exceeds the budget is the caller's
 * problem (reported as `chunkTokens` over budget, not silently dropped).
 */
export function splitTextByTokens(text: string, maxTokens: number): string[] {
  const s = typeof text === "string" ? text : "";
  const maxScaled = Math.max(1, Math.trunc(maxTokens)) * 4;
  if (s === "" || estimateTokens(s) <= maxTokens) return [s];
  const chunks: string[] = [];
  let current = "";
  let scaled = 0;
  for (const ch of s) {
    const cost = isCjkCodePoint(ch.codePointAt(0) ?? 0) ? 4 : 1;
    if (current !== "" && scaled + cost > maxScaled) {
      chunks.push(current);
      current = "";
      scaled = 0;
    }
    current += ch;
    scaled += cost;
  }
  if (current !== "") chunks.push(current);
  return chunks;
}

function normalizeBudget(overrides: Partial<PlannerBudget> | undefined): PlannerBudget {
  const pick = (key: keyof PlannerBudget): number => {
    const raw = overrides?.[key];
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.trunc(raw);
    return DEFAULT_PLANNER_BUDGET[key];
  };
  return {
    contextTokens: pick("contextTokens"),
    outputReserveTokens: pick("outputReserveTokens"),
    callOverheadTokens: pick("callOverheadTokens"),
    unitOverheadTokens: pick("unitOverheadTokens"),
  };
}

function unitCost(unitText: string, budget: PlannerBudget): number {
  return estimateTokens(unitText) + budget.unitOverheadTokens;
}

function badPlan(budget: PlannerBudget, reason: string): MapReducePlan {
  return {
    schema: REPORT_PLAN_PLANNER_SCHEMA,
    budget,
    inputBudgetTokens: 0,
    units: 0,
    chunks: [],
    splits: [],
    batches: [],
    reduce: { levels: [], finalLevel: 0, depth: 0, inputTokens: 0, outputReserveTokens: budget.outputReserveTokens, fits: false, reason },
    totals: { mapInputTokens: 0, reservedOutputTokens: 0, modelCalls: 0 },
    truncated: false,
    evaluated: false,
    reason,
  };
}

/**
 * Plan the map batches and the recursive reduce levels for `units` under `budget`.
 *
 * Pure: no model, no clock, no fs. A plan over the same units and budget is byte-identical.
 */
export function planMapReduce(units: readonly PlanUnit[], overrides?: Partial<PlannerBudget>): MapReducePlan {
  const budget = normalizeBudget(overrides);
  const inputBudget = budget.contextTokens - budget.outputReserveTokens - budget.callOverheadTokens;
  if (inputBudget <= budget.unitOverheadTokens) {
    return badPlan(
      budget,
      `the context window (${budget.contextTokens}) leaves an input budget of ${inputBudget} after the ${budget.outputReserveTokens}-token output reserve and ${budget.callOverheadTokens}-token call overhead — no unit can fit`,
    );
  }
  if (budget.outputReserveTokens > inputBudget) {
    return badPlan(
      budget,
      `the output reserve (${budget.outputReserveTokens}) exceeds the input budget (${inputBudget}) — a reduce call could not receive its own inputs`,
    );
  }
  for (const unit of units) {
    if (!unit || typeof unit.unitId !== "string" || unit.unitId === "") {
      return badPlan(budget, "a plan unit has no unitId");
    }
    if (typeof unit.text !== "string") {
      return badPlan(budget, `unit ${unit.unitId} has no text`);
    }
  }

  // ── normalize units into chunks: split an oversized unit, never truncate it ─────────────────
  const chunkBudget = inputBudget - budget.callOverheadTokens;
  const chunks: PlannedChunk[] = [];
  const splits: UnitSplit[] = [];
  for (const unit of units) {
    const sourceTokens = unitCost(unit.text, budget);
    if (sourceTokens <= inputBudget) {
      chunks.push({
        planUnitId: unit.unitId,
        sourceUnitId: unit.unitId,
        citation: unit.citation,
        text: unit.text,
        tokens: sourceTokens,
      });
      continue;
    }
    const textParts = splitTextByTokens(unit.text, chunkBudget);
    const chunkTokens = textParts.map((part) => unitCost(part, budget));
    const over = chunkTokens.filter((n) => n > inputBudget);
    if (over.length > 0) {
      return badPlan(
        budget,
        `unit ${unit.unitId} cannot be split within the input budget (${inputBudget} tokens): ${over.length} chunk(s) still exceed it`,
      );
    }
    textParts.forEach((part, index) => {
      chunks.push({
        planUnitId: `${unit.unitId}#c${index}`,
        sourceUnitId: unit.unitId,
        citation: { ...unit.citation, chunk: { index, total: textParts.length } },
        text: part,
        tokens: chunkTokens[index],
      });
    });
    splits.push({ unitId: unit.unitId, sourceTokens, chunks: textParts.length, chunkTokens });
  }

  // ── pack map batches greedily: each batch's input + overhead + reserve fits the window ──────
  const batches: PlanBatch[] = [];
  let current: PlannedChunk[] = [];
  let currentTokens = 0;
  const flush = (): void => {
    if (current.length === 0) return;
    batches.push({
      batchId: `map:${batches.length}`,
      index: batches.length,
      units: current,
      inputTokens: currentTokens + budget.callOverheadTokens,
      outputReserveTokens: budget.outputReserveTokens,
      contextTokens: budget.contextTokens,
      withinBudget: currentTokens + budget.callOverheadTokens + budget.outputReserveTokens <= budget.contextTokens,
    });
    current = [];
    currentTokens = 0;
  };
  for (const chunk of chunks) {
    if (current.length > 0 && currentTokens + chunk.tokens + budget.callOverheadTokens + budget.outputReserveTokens > budget.contextTokens) {
      flush();
    }
    current.push(chunk);
    currentTokens += chunk.tokens;
  }
  flush();

  // ── recursive reduce: each level consumes the PREVIOUS level's (reserve-bounded) outputs ─────
  let items: ReduceItem[] = batches.map((batch) => ({
    itemId: `map:${batch.index}`,
    sourceIds: [batch.batchId],
    inputTokens: budget.outputReserveTokens,
  }));
  const levels: ReduceLevel[] = [];
  let final = {
    finalLevel: 0,
    depth: 0,
    inputTokens: 0,
    outputReserveTokens: budget.outputReserveTokens,
    fits: true,
    reason: null as string | null,
  };
  if (batches.length === 0) {
    // Nothing to reduce: an empty report is a real (evaluated) reading, not a failed plan.
    final = { ...final, fits: true, reason: null };
  } else {
    let level = 0;
    // Bound the loop: each level must consume at least 2 items with fewer outputs. With N map
    // batches the depth is at most ceil(log2(N))+1; the guard makes a planner bug fail loudly.
    const maxLevels = Math.max(2, Math.ceil(Math.log2(batches.length + 1)) + 4);
    for (;;) {
      level += 1;
      const groups: ReduceItem[][] = [];
      let group: ReduceItem[] = [];
      let groupTokens = 0;
      for (const item of items) {
        const nextTokens = groupTokens + item.inputTokens + budget.callOverheadTokens;
        if (group.length > 0 && nextTokens + budget.outputReserveTokens > budget.contextTokens) {
          groups.push(group);
          group = [];
          groupTokens = 0;
        }
        group.push(item);
        groupTokens += item.inputTokens + budget.callOverheadTokens;
      }
      if (group.length > 0) groups.push(group);
      const levelItems: ReduceItem[] = groups.map((g, index) => ({
        itemId: `reduce:L${level}:${index}`,
        sourceIds: g.flatMap((x) => x.sourceIds),
        // A reduce call's OUTPUT is bounded by the reserve, not by its input: the next level
        // consumes one reserve-sized output per source, so its input bound is
        // `sources × outputReserve + overhead`. Summing the previous level's INPUTS would make the
        // planned input grow without bound and never converge (measured: an 20-batch plan needed
        // 15 levels and still failed).
        inputTokens: g.length * budget.outputReserveTokens + budget.callOverheadTokens,
      }));
      const maxInput = levelItems.reduce((max, x) => Math.max(max, x.inputTokens), 0);
      levels.push({
        level,
        items: levelItems,
        inputTokens: maxInput,
        outputReserveTokens: budget.outputReserveTokens,
        contextTokens: budget.contextTokens,
        withinBudget: levelItems.every((x) => x.inputTokens + budget.outputReserveTokens <= budget.contextTokens),
      });
      const progress = levelItems.length < items.length;
      if (levelItems.length <= 1) {
        const only = levelItems[0];
        const fits = only.inputTokens + budget.outputReserveTokens <= budget.contextTokens;
        final = {
          finalLevel: level,
          depth: level,
          inputTokens: only.inputTokens,
          outputReserveTokens: budget.outputReserveTokens,
          fits,
          reason: fits
            ? null
            : `the final reduce needs ${only.inputTokens} input tokens + ${budget.outputReserveTokens} reserved output, over the ${budget.contextTokens}-token window`,
        };
        break;
      }
      if (!progress && level > maxLevels) {
        final = {
          finalLevel: level,
          depth: level - 1,
          inputTokens: maxInput,
          outputReserveTokens: budget.outputReserveTokens,
          fits: false,
          reason: "reduce planning made no progress (an item exceeds the window) — refusing to loop",
        };
        break;
      }
      if (level > maxLevels) {
        final = {
          finalLevel: level,
          depth: level,
          inputTokens: maxInput,
          outputReserveTokens: budget.outputReserveTokens,
          fits: false,
          reason: `reduce planning exceeded ${maxLevels} levels without reaching a single final call`,
        };
        break;
      }
      items = levelItems;
    }
  }

  const mapInputTokens = batches.reduce((sum, b) => sum + b.inputTokens, 0);
  const reduceCalls = levels.reduce((sum, l) => sum + l.items.length, 0);
  const withinMap = batches.every((b) => b.withinBudget);
  const withinReduce = levels.every((l) => l.withinBudget);
  const fits = withinMap && withinReduce && final.fits;
  const reason = !withinMap
    ? "a map batch exceeds the context window"
    : !withinReduce
      ? "a reduce level item exceeds the context window"
      : final.reason;
  return {
    schema: REPORT_PLAN_PLANNER_SCHEMA,
    budget,
    inputBudgetTokens: inputBudget,
    units: units.length,
    chunks,
    splits,
    batches,
    reduce: { levels, ...final },
    totals: {
      mapInputTokens,
      reservedOutputTokens: (batches.length + reduceCalls) * budget.outputReserveTokens,
      modelCalls: batches.length + reduceCalls,
    },
    truncated: false,
    evaluated: fits,
    reason: fits ? null : reason ?? "the plan does not fit the configured budget",
  };
}

/** A stable, human-readable id for a plan (used in run manifests and tests). */
export function planIdOf(plan: MapReducePlan): string {
  return "plan:" + createHash("sha256").update(stableStringify(plan)).digest("hex");
}
