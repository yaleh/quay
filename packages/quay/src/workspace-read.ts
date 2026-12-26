// workspace-read.ts — the ONE provider-ABI workspace reader, shared by BOTH warmup surfaces.
//
// WHY THIS LEAF EXISTS (`.quay/routine-findings.jsonl` finding
// `dup-semantic-warmup-coordinator-forked-helpers`, routine `architecture-analysis`, runId
// `architecture-analysis-1797940243705`, 2026-12-22): the drain
// (`packages/quay/src/cli/semantic-warmup.ts`) and the host-level coordinator
// (`plugin/scripts/semantic-warmup-coordinator.ts`) each carried their own copy — identical apart
// from the dynamic-import specifiers (`../config.ts` vs `../../packages/quay/src/config.ts`), which
// the duplicate detector normalizes. The coordinator already imports this product layer, so the
// reader belongs in the product layer: one body, two importers (硬规则 5b — the same rule at every
// site).
//
// ── WHY THE SRC ROOT, NOT `semantic/` OR `core/` (measured, not preferred) ──────────────────────
// The first cut of this extraction lived at `semantic/workspace-read.ts` and closed a DIRECTORY
// SCC: its three dynamic imports are `→ "" (src root)` edges, and `"" → semantic` already exists
// (`mcp-handlers.ts`), so `archguard-runner.ts` went from `directoryCycleCount=0` (develop
// baseline, exit 0) to `directoryCycleCount=1` over `["observation","report","init","gate/config",
// "gate/factories","gate/shared","gate","semantic","core",""]` (exit 1). At the SRC ROOT the same
// imports are INTRA-bucket (`"" → ""`) plus the pre-existing `"" → semantic`, so the extraction
// adds no cross-directory edge at all. ⛔ Moving this file into a subdirectory re-closes that SCC;
// if it ever has to move, measure `archguard-runner.ts` first, not the intent.
//
// The provider ABI is the point: ⛔ neither surface reads another workspace's `tasks/*.md`
// directly — a GitHub-backed project would then read as 「zero sections」 (硬规则 3b: a read failure
// must not look like an empty backlog). `ok:false` is a NAMED failure carrying the provider's own
// message; the empty `tasks` of that branch is only meaningful together with `ok:false`.
//
// The three product modules are imported DYNAMICALLY on purpose: this module is imported by the
// coordinator at process start, and pulling the config/provider/report-plan closures in eagerly
// would load them even for the `--plan` paths that never read a workspace.

import type { TaskLike } from "./semantic/semantic-fingerprint.ts";

export interface ProjectsWorkspaceRead {
  ok: boolean;
  tasks: TaskLike[];
  provider: string | null;
  reason: string | null;
}

export type ProjectsWorkspaceReader = (ws: { name: string; rootGiven: string; realRoot: string }) => Promise<ProjectsWorkspaceRead>;

/**
 * The PRODUCTION reader: each workspace's OWN provider, through the Provider ABI this product is
 * written against.
 */
export async function readWorkspaceViaProvider(ws: { name: string; rootGiven: string; realRoot: string }): Promise<ProjectsWorkspaceRead> {
  const { loadConfig } = await import("./config.ts");
  const { connectResolvedProvider } = await import("./provider-connect.ts");
  const { readTaskSnapshot } = await import("./semantic/report-plan.ts");
  let client: { close: () => Promise<void> } | null = null;
  try {
    const cfg = loadConfig(ws.realRoot);
    const conn = await connectResolvedProvider(cfg, undefined);
    client = conn.client as unknown as { close: () => Promise<void> };
    const snapshot = await readTaskSnapshot(conn.client);
    return { ok: true, tasks: snapshot.tasks as TaskLike[], provider: (conn.provider as { id?: string } | null)?.id ?? null, reason: null };
  } catch (e) {
    return { ok: false, tasks: [], provider: null, reason: (e as Error).message };
  } finally {
    try { await client?.close(); } catch { /* already closed / never opened */ }
  }
}
