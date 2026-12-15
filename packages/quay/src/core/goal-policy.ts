// quay Core: goal POLICY scalars — the `goals:` section of `.quay/config.yml`
// (cap = I1′, stale = I3) and the duration grammar that parses them.
//
// WHY THIS IS ITS OWN MODULE (gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard,
// routine `semantic-dedup-scan` finding `parse-stale-ms-duplicated-goal-dashboard`, 2026-12-14):
// the store (`core/goal-store.ts`) and the dashboard (`serve/view/serve-dashboard.ts`) each carried a
// byte-identical `parseStaleMs` / `parseGoalStaleMs`, the same `DEFAULT_GOAL_CAP = 3` /
// `7 * 24 * 60 * 60 * 1000` scalars, and the same ~20-line config read — the dashboard's copy was
// forced by AC-179's AC3, which forbids the hot dashboard render path from importing the STORE.
// Copying was the wrong way out of that constraint: AC3 forbids importing the STORE, not sharing a
// leaf. One grammar, one default pair, one reader.
//
// ⛔ The DIRECTION of the dependency matters: this is a LEAF. It imports only `node:fs`,
// `node:path` and `yaml` — never the goal store, never the record mechanics. The store imports it
// and `core/goal-store.ts`'s `readGoalConfig` stays the historical NAME (a one-line forwarder, so
// quay-native's re-export shim and `mcp-server.ts` keep their import path). The dashboard imports it
// directly and re-exports `readGoalPolicy` from its own module, so its public surface is unchanged.
//
// ⛔ Both values are HUMAN-GIVEN initial strategy values with NO cost-structure backing (hard rule
// 4: no numeric threshold before the cost is measured). Re-estimate from `.quay/goal-round.jsonl`'s
// real distribution after the goal-driver runs 30 calendar days
// (SPEC-goal-mechanism-2026-09-06.md §4.2) — any "too tight/loose" claim before then is dataless.

import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

export const DEFAULT_GOAL_CAP = 3;
/** 7 days. */
export const DEFAULT_GOAL_STALE_MS = 7 * 24 * 60 * 60 * 1000;

/** Parse a `goals.stale` duration into milliseconds. Accepted forms: `"7d"` / `"12h"` / `"90m"`
 *  (suffixed) or a bare number = days. Returns null when unparseable — the caller falls back to
 *  `DEFAULT_GOAL_STALE_MS`, and ⛔ null is NOT `0` (an unreadable policy must not read as "always
 *  stale"; hard rule 3b). */
export function parseGoalStaleMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value * 86400_000;
  if (typeof value === "string") {
    const m = value.trim().match(/^(\d+(?:\.\d+)?)\s*(d|h|m)$/i);
    if (m) {
      const n = Number(m[1]);
      const unit = m[2].toLowerCase();
      const mult = unit === "d" ? 86400_000 : unit === "h" ? 3600_000 : 60_000;
      return n * mult;
    }
  }
  return null;
}

/** Read the goal mechanism's two policy scalars (I1′ cap, I3 stale window) from
 *  `.quay/config.yml`'s `goals:` section, falling back to the defaults above. Never throws: an
 *  absent/unparseable config or `goals:` section yields the defaults, so the store works and the
 *  dashboard renders in a bare checkout with no config.yml. `null`/`undefined` root ⇒ defaults
 *  (the dashboard may be rendered without a resolved workspace). */
export function readGoalPolicy(workspaceRoot: string | null | undefined): { cap: number; staleMs: number } {
  let cap = DEFAULT_GOAL_CAP;
  let staleMs = DEFAULT_GOAL_STALE_MS;
  if (workspaceRoot != null) {
    try {
      const cfgPath = path.join(workspaceRoot, ".quay", "config.yml");
      if (fs.existsSync(cfgPath)) {
        const parsed = YAML.parse(fs.readFileSync(cfgPath, "utf8"));
        const goals = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).goals : undefined;
        if (goals && typeof goals === "object") {
          const g = goals as Record<string, unknown>;
          if (typeof g.cap === "number" && Number.isFinite(g.cap) && g.cap >= 1) cap = g.cap;
          const sd = parseGoalStaleMs(g.stale);
          if (sd !== null) staleMs = sd;
        }
      }
    } catch { /* unparseable config.yml → defaults (never crash the store or the dashboard) */ }
  }
  return { cap, staleMs };
}
