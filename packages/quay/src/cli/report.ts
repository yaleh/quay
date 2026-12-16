// cli/report.ts — the `quay report` verb family. THIS task owns `report plan` (zero model calls);
// `run`/`status`/`cancel`/`show`/`latest`/`validate` belong to
// tasks/gap-quay-full-history-report-generation and land in this same file when they do.
//
// ── WHAT THIS FILE IS, AND IS NOT ──────────────────────────────────────────────────────────────
// A THIN surface. The document is built by `semantic/report-plan.ts` (which the MCP `report_plan`
// tool calls with the same builder), and this file adds only what a CLI verb owns: flag parsing,
// provider connection through the ONE `withProvider` path, stream writes and the exit code. ⛔ No
// second implementation of the plan exists here — a drift between `quay report plan` and the MCP
// tool would be a drift between two answers to the same question.
//
// `report plan` invokes NO model: there is no model-call site in this file or in the `semantic/`
// modules it drives. It writes no task and (by default) no cache file either — the rebuildability
// probe is a dry rebuild.
//
// Exit codes: 0 = an evaluated reading; 1 = no workspace / unreadable store / the plan's own
// read-failure arm (`evaluated:false`, e.g. a Provider that returned no bodies). 硬规则 3b: those
// two never share an output.

import type { CliCtx } from "./context.ts";
import { withProvider } from "./shared.ts";
import { MODEL_NAMESPACE_UNASSIGNED } from "../semantic/semantic-fingerprint.ts";
import { buildReportPlanDocument, readTaskSnapshot, type ReportPlanDocument } from "../semantic/report-plan.ts";

export type {
  ReportPlanDocument,
  PlanTaskRow,
  PlanSectionRow,
  PlanSectionState,
} from "../semantic/report-plan.ts";
export { REPORT_PLAN_SCHEMA, buildReportPlanDocument, readTaskSnapshot } from "../semantic/report-plan.ts";

/** `quay report plan` body — the capture-callable form (returns instead of writing to streams). */
export async function runReportPlan(
  flags: Record<string, any>,
): Promise<{ document: ReportPlanDocument | null; stdout: string; reason: string | null; exitCode: number }> {
  const summary = flags.summary === true;
  const servedModel =
    typeof flags.model === "string" && flags.model.trim() !== "" ? flags.model : MODEL_NAMESPACE_UNASSIGNED;
  const root = typeof flags.root === "string" ? flags.root : undefined;
  let document: ReportPlanDocument | null = null;
  let failure: string | null = null;
  await withProvider(
    async (client, cfg, provider) => {
      const snapshot = await readTaskSnapshot(client);
      const workspaceRoot = cfg.workspaceRoot;
      if (!workspaceRoot) {
        failure = "report plan: the resolved workspace has no root path";
        return;
      }
      document = buildReportPlanDocument(
        { ...snapshot, provider: provider?.id ?? null },
        { root: workspaceRoot, servedModel, summary, writeRebuiltIndex: flags.rebuild === true },
      );
    },
    { providerId: flags.provider, root },
  );
  if (!document) {
    return {
      document: null,
      stdout: "",
      reason: failure ?? "report plan: could not read the task store from this workspace",
      exitCode: 1,
    };
  }
  const doc: ReportPlanDocument = document;
  return {
    document: doc,
    stdout: JSON.stringify(doc, null, 2) + "\n",
    reason: doc.evaluated ? null : `report plan: ${doc.reason ?? "the reading could not be taken"}`,
    exitCode: doc.evaluated ? 0 : 1,
  };
}

export async function handleReport({ sub, flags }: CliCtx) {
  if (sub !== "plan") {
    process.stderr.write(
      "usage: quay report plan [--root <workspace>] [--provider <id>] [--model <namespace>] [--summary] [--rebuild] [--json]\n" +
        "  (report run|status|cancel|show|latest|validate belong to gap-quay-full-history-report-generation)\n",
    );
    process.exitCode = 1;
    return;
  }
  const r = await runReportPlan(flags);
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.reason) process.stderr.write(r.reason + "\n");
  process.exitCode = r.exitCode;
}
