// mcp-handlers.ts — per-domain MCP tool handler registration functions,
// extracted from startMcpServer (ARCH-M93-002 decomposition).
//
// Each register* function receives only the bindings it needs. All 15
// server.tool() registrations remain; only their inlined bodies have moved
// here from mcp-server.ts, so startMcpServer becomes a thin registration
// wrapper with outDegree ≤ 2 (loadConfig + QUAY_VERSION are in mcp-server.ts;
// the gate/lifecycle/action/adr imports move here).

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadConfig, activeProvider } from "./config.ts";
// DIR-103-C: the per-provider `acceptance_env` resolver is Core-shared (one
// implementation for the CLI's 4 call sites and this MCP surface).
import { resolveAcceptanceEnvFile } from "./provider-env.ts";
import { type ProviderClient } from "./provider-client.ts";
import { composePayload, deliverTrigger } from "./action.ts";
import { QUAY_VERSION } from "./version.ts";
import { runGate } from "./gate/engine.ts";
import { resolveGateLogPath, runGateLogQuery } from "./gate/gate-log.ts";
import { listGates } from "./gate/registry.ts";
import { runComplete, runAdjudicate, runPromote, runRetreat, runCompleteOutOfBand } from "./gate/lifecycle.ts";
import { validateConfig } from "./config-validate.ts";
import { TASK_STATUS } from "./abi.ts";
// GOAL-920 (gap-quay-semantic-section-contract-cache): `report_plan` — the SAME zero-model-call
// document `quay report plan` prints, built by the SAME builder. The builder lives in `semantic/`
// (not in `cli/report.ts`) exactly so this surface does not import the CLI's provider plumbing to
// reuse a pure function.
import { buildReportPlanViaProvider, readTaskSnapshot } from "./semantic/report-plan.ts";
import { MODEL_NAMESPACE_UNASSIGNED } from "./semantic/semantic-fingerprint.ts";
import { parseCanonicalServedModel } from "./semantic/canonical-namespace.ts";
// gap-quay-full-history-report-generation (GOAL-920 S3): the report RUN face — the SAME service the
// CLI verb drives (`report/*`), so the two surfaces cannot answer differently.
import { executeReportRun, prepareReportRun } from "./report/report-service.ts";
import { resolveExtractionNamespace, type ExtractionNamespace } from "./report/report-namespace.ts";
import { latestReport, showReport, validateReport } from "./report/report-readings.ts";
import { buildReportPreview, resolvePreviewWorkspace, showReportPreview } from "./report/report-preview.ts";
import { buildRunStatus } from "./report/report-run-store.ts";
import { latestRunId } from "./report/run-store/run-manifest.ts";
import { requestCancel } from "./report/run-store/cancel-fact.ts";
import { DETERMINISTIC_SYNTHESIS, type SynthesisPlan } from "./report/run-store/types.ts";
import { DEFAULT_MODEL_LIMITS, REPORT_MODEL_ROLE } from "./report/report-model-call.ts";

export interface ConnectedProvider {
  id: string;
  client: ProviderClient;
}

/**
 * The MCP-side progress sink: STDERR.
 *
 * ⛔ Never `console.log` here. `process.stdout` is the JSON-RPC channel — `StdioServerTransport`
 * writes its frames there — so one human-readable line makes a STRICT client (agy's Go
 * `mcp_manager.go:2233`) treat the stream as malformed and drop the whole server; every later tool
 * call in that session then fails with `server name quay failed to load`. A LENIENT client (the
 * official SDK) only fires `onerror` and carries on, which is why the repo's own suites stayed green
 * over this defect (measured 2026-12-10, agy session 8ecd061d-196b-4f50-a6f7-7c1ee22c424e).
 * The line still reaches the operator — on stderr, next to the server's other diagnostics.
 * (gap-mcp-stdout-pollution-drops-strict-client)
 */
const mcpProgress = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

// stripHeadings (the heading-stripped search index) is the ONE shared
// product-layer leaf — see ./search-index.ts for the semantics and the drift
// history (QX-041/QX-044 chased the same inFence fix into two separate inline
// copies). Inlined here originally "by design"; it is imported now so a future
// fix cannot reach one search surface and miss another. Re-exported so any
// importer of this module keeps working.
import { stripHeadings } from "./search-index.ts";
export { stripHeadings };

// task_list's budgeted `content` block (the serialize/measure/summary split) is
// the ONE shared definition in ./task-list-content.ts — see that file for the
// gap-abi-task-list-times-out-at-2000-tasks-head-of-line-blocks-mcp rationale
// and the gap-routine-semantic-dedup-scan-a1 drift history (the native Provider
// had already grown a `scannedFiles` arm this copy lacked). Imported so a
// future budget change cannot reach one MCP surface and miss the other.
import { budgetedTaskListContent } from "./task-list-content.ts";

export function registerTaskHandlers(
  server: McpServer,
  getClient: (id: string | undefined) => Promise<ConnectedProvider>
): void {
  // task_list — aggregates/proxies task_list against one Provider, selected
  // via the optional `provider` argument (defaults to the default-enabled
  // Provider). Same shape as each Provider's own task_list tool, plus the
  // one added `provider` field.
  //
  // QX-003 (experiment 4, iteration 1): added optional `prefix` parameter —
  // closes CB-009 (no prefix filter on MCP task_list) and partially
  // addresses CB-010 (response size reduced when prefix is used). Same
  // client-side filter logic as bin/quay.js's QX-002 implementation.
  //
  // QX-029 (experiment 4, iteration 8): added optional `search` parameter —
  // closes CB-014 (partial: search parity). Title+body search with heading
  // exclusion via stripHeadings(). Same logic as bin/quay.js + serve.ts.
  //
  // QX-030 (experiment 4, iteration 8): added optional `page` / `pageSize`
  // pagination parameters — closes CB-010 and UQ-008 (MCP response size).
  // Default pageSize=50, max pageSize=200. Applied after all other filters.
  // Response structuredContent includes total/page/pageSize/totalPages
  // metadata alongside the tasks array.
  //
  // QX-032 (experiment 4, iteration 9): changed `label` parameter from
  // z.string().optional() to z.array(z.string()).optional() — closes CB-015
  // (MCP multi-label filter parity). Backward-compatible: a single string
  // passed as label is coerced to a one-element array. AND-join semantics
  // match CLI (`--label A --label B`) and Web UI (`?label=A&label=B`).
  server.registerTool(
    "task_list",
    {
      description:
        `Version: ${QUAY_VERSION}. ` +
        "List tasks from an enabled Provider (defaults to the default-enabled Provider if `provider` is omitted), " +
        "optionally filtered by status, label, prefix (task-id prefix), and/or full-text search. " +
        "Supports pagination via `page` (1-based, default 1) and `pageSize` (default 50, max 200). " +
        "Response includes `tasks` array plus pagination metadata: `total` (filtered count before paging), " +
        "`page`, `pageSize`, `totalPages`. " +
        "On partial success (a task file whose frontmatter fails to parse), the response also includes " +
        "`malformed`: an array of { file, error } naming each unparseable file and its parser error " +
        "(these entries are unfiltered/unpaginated and never counted in `total`). " +
        "Filter order: status → label → prefix → search → pagination. " +
        "The filter+pagination work is pushed DOWN to the Provider when it supports it, so the " +
        "response carries only the requested page rather than every task's body — pageSize is a " +
        "real bound on the payload, not a post-hoc slice of an already-fully-transferred list. " +
        "The `label` parameter accepts an array of label strings for AND-join filtering (all specified labels must be present on the task). " +
        "A single string is also accepted for backward compatibility (treated as a one-element array). " +
        "The `prefix` parameter filters by task-id prefix (e.g. prefix='QX' returns only QX-* tasks, case-insensitive). " +
        "The `search` parameter does case-insensitive substring match on task title + body text; " +
        "markdown heading lines (## Proposal, ## Plan, ## AC, ## DoD, etc.) are excluded from the body match " +
        "to avoid false positives on template boilerplate. " +
        "Proxies the Provider's own task_list tool via Core's MCP client fan-out.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to query (defaults to the first-enabled Provider in .quay/config.yml)."),
        status: z.string().optional().describe("Filter by task status (e.g. 'todo', 'ready', 'done', 'needs-human', 'superseded'). Omit to include all statuses."),
        label: z.union([z.array(z.string()), z.string()]).optional().describe("Array of label strings for AND-join filtering (all specified labels must be present). A single string is accepted for backward compatibility. Omit to include all tasks regardless of labels."),
        prefix: z.string().optional().describe("Filter by task-id prefix, case-insensitive (e.g. 'QX' returns QX-001, QX-002, ...). Reduces response size for large multi-experiment workspaces."),
        search: z.string().optional().describe("Full-text search: case-insensitive substring match on task title + body content. Markdown heading lines (e.g. ## Proposal, ## Plan) are excluded from the body match to avoid template boilerplate false positives."),
        page: z.number().int().optional().describe("1-based page number (default 1). Applied after all filters."),
        pageSize: z.number().int().optional().describe("Number of tasks per page (default 50, max 200). Applied after all filters."),
      },
    },
    async ({ provider, status, label, prefix, search, page, pageSize }) => {
      const { client } = await getClient(provider);
      // QX-032: normalize label to an array (backward-compatible — single string still works).
      const labelFilters: string[] = Array.isArray(label) ? label : (label ? [label] : []);
      // QX-030: pagination values resolved BEFORE the fetch now, because they are
      // pushed DOWN to the Provider (see the push-down note below) — the previous
      // code could only resolve them after holding the whole store.
      const pageNum = Math.max(1, parseInt(String(page)) || 1);
      const size = Math.min(200, Math.max(1, parseInt(String(pageSize)) || 50));

      // ── gap-abi-task-list-times-out-at-2000-tasks-head-of-line-blocks-mcp ──────────────
      // PUSH THE FILTERS AND THE PAGE DOWN. The previous shape here — `taskList({status})`
      // then filter and page in this process — forced the Provider to hand back EVERY
      // matching task WITH ITS BODY before any filter or page could be applied. On the
      // live store that is 2135 tasks / 14.4 MB, measured at 34-52 s on the ABI round
      // trip, and Core's MCP server is single-threaded: while that response was being
      // read and parsed, an unrelated `task_get` (2 ms of real work) sat in the queue and
      // the caller saw `-32001 Request timed out`. That is what made the ABI-only
      // `quay:quay-task` subagent — the documented task-CRUD main path, whose tool
      // allowlist has no CLI fallback — structurally unusable.
      //
      // The Provider's task_list applies status → label → prefix → search → page, the
      // SAME order and the SAME predicates this handler used to apply locally (the
      // native store shares one `matchesListFilter`, and its search clause is the same
      // title + heading-stripped-body substring match `stripHeadings` implements here).
      // So when it reports `paged: true` the answer IS the answer, and this handler
      // reports it without a second pass.
      //
      // Sentinel `paged: true` (not just "did the Provider return fewer rows"): a Provider
      // that ignores these optional args returns the whole unfiltered set and no `paged`
      // flag, which is exactly the case the client-side fallback below still serves.
      let listRes: Awaited<ReturnType<typeof client.taskList>>;
      try {
        listRes = await client.taskList({
          status,
          ...(labelFilters.length === 1 ? { label: labelFilters[0] } : {}),
          // >1 label: the array form is what the AND-join needs; the ABI's original
          // `label` is a single string, so a Provider whose schema rejects arrays
          // falls into the catch below rather than failing the read.
          ...(labelFilters.length > 1 ? { label: labelFilters } : {}),
          ...(prefix ? { prefix } : {}),
          ...(search ? { search } : {}),
          page: pageNum,
          pageSize: size,
        });
      } catch {
        // A Provider whose task_list schema rejects one of the pushed-down args (or an
        // older Provider build) fails the whole call. Re-issue the PRE-EXISTING call
        // shape — `{status}`, the one filter every Provider has always accepted — and
        // let the client-side fallback below do the filtering and paging. Either way the
        // caller gets a correct answer; only the cost differs. A genuine store failure
        // re-throws on this second call, so it is never masked.
        listRes = await client.taskList({ status });
      }
      const malformed = listRes.malformed;
      let tasks: typeof listRes.tasks;
      let total: number;
      let paged: typeof listRes.tasks;
      let totalPages: number;
      if (listRes.paged === true && typeof listRes.total === "number") {
        // The Provider applied every filter above and this is the requested window of
        // that filtered set — trust its count and its page.
        tasks = listRes.tasks;
        total = listRes.total;
        paged = tasks;
        totalPages = typeof listRes.totalPages === "number" ? listRes.totalPages : Math.ceil(total / size);
      } else {
        // ── client-side fallback (the pre-existing behaviour, kept for Providers that
        //    do not implement the optional filter/paging args) ──
        // QX-032: client-side AND-join label filter — matches CLI (--label A --label B) and
        // Web UI (?label=A&label=B) semantics. Empty labelFilters = no filter applied.
        let filtered = listRes.tasks;
        if (labelFilters.length > 0) {
          filtered = filtered.filter((t) =>
            labelFilters.every((l) => Array.isArray(t.labels) && t.labels.includes(l))
          );
        }
        // QX-003: client-side prefix filter.
        if (prefix) {
          filtered = filtered.filter((t) => t.id.toUpperCase().startsWith(prefix.toUpperCase()));
        }
        // QX-029: client-side search filter (title + stripped body, case-insensitive).
        if (search) {
          const sq = search.toLowerCase();
          filtered = filtered.filter((t) =>
            (t.title + " " + stripHeadings(t.body || "")).toLowerCase().includes(sq)
          );
        }
        // QX-030: pagination — applied after all filters so page/total reflect filtered set.
        total = filtered.length;
        const start = (pageNum - 1) * size;
        paged = filtered.slice(start, start + size);
        totalPages = Math.ceil(total / size);
      }
      // QX-035 (experiment 4, iteration 10): Mitigation A — _version field lets
      // AI agents detect MCP server staleness by comparing against expected version.
      // gap-one-unparseable-task-takes-down-the-whole-board: forward the
      // provider's malformed list verbatim (partial success — see above).
      const result = { tasks: paged, total, page: pageNum, pageSize: size, totalPages, _version: QUAY_VERSION, malformed };
      return {
        content: budgetedTaskListContent(result, { count: paged.length, total, page: pageNum, totalPages }),
        structuredContent: result,
      };
    }
  );

  // task_get
  // QX-031: description updated to reflect current field set (updatedAt added
  // by QX-018/store.js). No logic changes.
  server.registerTool(
    "task_get",
    {
      description:
        "Get one task by id from an enabled Provider (defaults to the default-enabled Provider if `provider` is omitted). " +
        "Returns full task details including id, title, status, labels, parent, children, role, body, updatedAt (ms since epoch), and extra fields. " +
        "Returns isError:true if the task id does not exist. " +
        "Proxies the Provider's own task_get tool.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to query (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to retrieve (e.g. 'QX-029')."),
      },
    },
    async ({ provider, id }) => {
      const { client } = await getClient(provider);
      const task = await client.taskGet(id);
      if (!task) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: `no such task: ${id} (provider: ${provider || "default"})` }],
        };
      }
      return {
        content: [{ type: "text" as const, text: JSON.stringify(task, null, 2) }],
        structuredContent: { task },
      };
    }
  );

  // task_write — generic passthrough (provider-client.ts's own taskWrite is
  // already provider-agnostic per QN-024's comment; whether the selected
  // Provider actually implements data.write is between the caller and that
  // Provider's own manifest, same discipline as bin/quay.js's `task edit`).
  // QX-031: description updated to document expectedStatus CAS semantics and
  // label array type. No logic changes.
  //
  // SILENT-COMPLETION GUARD (gap-silent-completion-path-writes-no-gate-event, 2026-09-30):
  // the generic passthrough above has ONE semantic arm — reaching `done`. The invariant
  // "landing ⇒ a `complete` GateEvent" is asserted after the fact by `gate-event-coverage-check`,
  // which is fail-closed and runs BEFORE the suite in the static gate chain. On 2026-09-30 a bare
  // `task_write` flipping `needs-human → done` wrote ZERO events, so that judge reddened the next
  // day and every code delta's fan-in aborted at the static gate — the suite never ran. A detector
  // whose cost is a day of stopped landings is not a harmless red reading: the invariant has to
  // hold on the WRITE side.
  //
  // So a patch whose `status` is `done` is REFUSED unless it carries the explicit out-of-band
  // channel (`completeReason`), which routes through `runCompleteOutOfBand` — the one primitive
  // that writes the status AND the `complete` event together. The guard lives HERE, in Core, and
  // not in a Provider: "reaching done is gated" is task-lifecycle semantics, and pushing it into
  // each backend would leak gate meaning into every Provider (the ABI stays provider-agnostic).
  //
  // FIELD-PATCH + COMPLETION IN ONE CALL (gap-task-write-done-branch-drops-body, 2026-12-10):
  // that arm used to forward ONLY `expectedStatus` into `runCompleteOutOfBand` — the rest of the
  // patch (body, title, labels, parent, children, depends_on, goal_ac, extra) was dropped on the
  // floor, while the response still said `ok`, `updatedAt` advanced, and a `complete` event was
  // appended for a revision that never landed. That is hard rule 3b's exact shape: "accepted"
  // and "applied" looked identical to a caller reading the response. The arm now performs TWO
  // legs under ONE CAS base:
  //   1. the Provider-field patch, written WITHOUT `status` (status stays put);
  //   2. `runCompleteOutOfBand` (the lifecycle write + its `complete` event).
  // Order matters: content FIRST, lifecycle SECOND. A failed content leg ⇒ the completion is
  // never attempted, so no `complete` event can describe an unlanded revision (the harm in the
  // 2026-12-10 finding). A failed completion leg after landed content is reported by NAME — the
  // response is `isError:true` and says which leg landed and which failed; "accepted but dropped"
  // has no arm left to hide in.
  server.registerTool(
    "task_write",
    {
      description:
        "Write/patch one task's frontmatter and/or body on an enabled Provider (defaults to the default-enabled Provider). " +
        "Only provided fields are updated; omitted fields are left unchanged. " +
        "Supply `expectedStatus` for optimistic-locking (CAS): if the task's current status does not match, returns isError:true without writing. " +
        "`labels` is an array of strings (replaces the full label set). " +
        "`status:'done'` is REFUSED unless `completeReason` is supplied: reaching done must carry a `complete` GateEvent, and a bare status write produces none. " +
        "`completeReason` (required with status=done, ≥8 non-whitespace chars) is the explicit out-of-band completion channel — it writes status=done AND appends the `complete` pass event in one step, recording your reason as its evidence. Use it for a task the normal gate cannot judge (e.g. `needs-human`, or no acceptance meter); use `lifecycle_complete` for a `ready` task with a meter. " +
        "With status='done', any OTHER fields supplied in the same call (body, title, labels, parent, children, depends_on, goal_ac, extra) are applied too — the field patch lands first, then the completion; a failure names which leg failed and never returns success for a dropped field. " +
        "Returns the updated task object on success, or isError:true on CAS conflict, refusal, or other failure. " +
        "Proxies the Provider's own task_write tool (except for the status=done arm, which Core gates).",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to write to (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to write/patch (e.g. 'QX-029')."),
        title: z.string().optional().describe("New title. Omit to leave unchanged."),
        status: z.string().optional().describe("New status ('todo', 'ready', 'needs-human', 'done', 'superseded'). Omit to leave unchanged. 'done' requires completeReason."),
        labels: z.array(z.string()).optional().describe("Replacement label array (replaces all existing labels). Omit to leave unchanged."),
        parent: z.string().nullable().optional().describe("Parent task id, or null to clear. Omit to leave unchanged."),
        children: z.array(z.string()).optional().describe("Replacement children array. Omit to leave unchanged."),
        depends_on: z.array(z.string()).optional().describe("Prerequisite task ids (relation edge, first-class top-level field). Omit to leave unchanged."),
        goal_ac: z.string().optional().describe("Owning goal AC id (task→AC linkage, top-level single scalar). Omit to leave unchanged."),
        body: z.string().optional().describe("Full replacement body (markdown). Omit to leave unchanged."),
        extra: z.record(z.string(), z.any()).optional().describe("Extra frontmatter fields as a key/value map."),
        expectedStatus: z.string().optional().describe("Optimistic-locking guard: if task's current status differs from this value, the write is refused with isError:true (no mutation). Omit to skip the check."),
        completeReason: z.string().optional().describe("The out-of-band completion channel, required when status='done': why this task reaches done without a gate verdict (≥8 non-whitespace chars). Written as the `complete` GateEvent's `verifiedBy` evidence. Never forwarded to the Provider — it is a Core-side lifecycle instruction, not a task field."),
        // gap-task-status-events-abi-writes-and-creation: the CALLER's own id for this operation,
        // carried into the Provider's status-event record (`cause.correlationId`). It is the one
        // provenance term this surface cannot supply itself — an agent session driving several
        // writes it means to read as one operation is the only party that knows the grouping.
        //   The `actor.kind` term is NOT a parameter: this handler IS the MCP surface, so it stamps
        // `mcp` itself (a caller must not be able to label its own write a `cli` one).
        correlationId: z.string().optional().describe("Optional caller-supplied id for this operation, recorded on the Provider's task-status event as `cause.correlationId` (lets several writes be read as one operation). Omitted => the key is absent from the event, never an empty value."),
      },
    },
    async ({ provider, id, completeReason, correlationId, ...patch }) => {
      const { client } = await getClient(provider);
      // Stamped on EVERY arm below (the status write, the out-of-band completion, and the
      // status=done refusal path's own re-read), so one MCP session's writes are one actor class.
      const provenance = { actorKind: "mcp", ...(correlationId !== undefined ? { correlationId } : {}) };
      try {
        if ((patch as { status?: string }).status === TASK_STATUS.DONE) {
          if (typeof completeReason !== "string" || completeReason.trim() === "") {
            return {
              isError: true,
              content: [
                {
                  type: "text" as const,
                  text:
                    `refused: task_write cannot set status=done without the completion channel (${id}).\n` +
                    `Reaching done must carry a \`complete\` GateEvent — a bare status write produces none, and ` +
                    `gate-event-coverage-check (fail-closed, ahead of the suite) then stalls every landing.\n` +
                    `Two sanctioned routes:\n` +
                    `  (a) lifecycle_complete — runs the acceptance gate; requires status=ready and a meter (the normal path).\n` +
                    `  (b) task_write with completeReason:"<why>" — the explicit out-of-band channel for a task that cannot ` +
                    `be gated (needs-human, no acceptance meter). It writes status=done AND the complete event itself, ` +
                    `recording your reason as evidence.`,
                },
              ],
            };
          }
          // Split the lifecycle instruction (`status`) from the Provider-field patch. Everything
          // in `fieldPatch` — body included — must LAND, not be accepted and dropped (hard rule
          // 3b: `ok:true` + advanced `updatedAt` + a `complete` event must not describe a
          // revision that never reached the file).
          const { status: _statusInstruction, expectedStatus, ...fieldPatch } = patch;
          const fieldNames = Object.keys(fieldPatch);
          const hasFieldPatch = fieldNames.length > 0;
          // ONE CAS base for BOTH legs: the caller's `expectedStatus` when supplied, else the
          // status read immediately before the field write. Pinning it here means the two legs
          // compare against the same expected state, so a concurrent status change between them
          // fails closed instead of re-basing the lifecycle write on a state the caller never saw.
          let casBase: string | undefined = expectedStatus;
          if (hasFieldPatch) {
            const current = await client.taskGet(id);
            if (!current) throw new Error(`no such task: ${id}`);
            casBase = expectedStatus ?? current.status;
            // LEG 1 — content. Deliberately does NOT carry `status`: the status flip belongs to
            // leg 2, where it is inseparable from its `complete` GateEvent. If this leg fails, the
            // completion is never attempted, so no `complete` event can describe unlanded content.
            try {
              await client.taskWrite({ id, ...fieldPatch, expectedStatus: casBase, ...provenance });
            } catch (err) {
              return {
                isError: true,
                content: [
                  {
                    type: "text" as const,
                    text:
                      `task_write failed on the FIELD-PATCH leg (${fieldNames.join(", ")}) for ${id}: ` +
                      `${(err as Error)?.message ?? String(err)}\n` +
                      `The COMPLETION leg was NOT attempted: status is unchanged and no \`complete\` GateEvent was appended.`,
                  },
                ],
              };
            }
          }
          const cfg = loadConfig();
          const logPath = resolveGateLogPath(cfg.workspaceRoot, {});
          let result: Awaited<ReturnType<typeof runCompleteOutOfBand>>;
          try {
            // LEG 2 — the lifecycle write + its `complete` event, still on the same CAS base.
            result = await runCompleteOutOfBand({
              client: client as unknown as Parameters<typeof runCompleteOutOfBand>[0]["client"],
              id,
              logPath,
              workspaceRoot: cfg.workspaceRoot,
              reason: completeReason,
              expectedStatus: casBase,
              ...provenance,
              log: mcpProgress,
            });
          } catch (err) {
            process.exitCode = 0; // MCP is long-running: never leak the lifecycle helper's exitCode
            // The status write may have landed before the throw (e.g. the event append failing
            // after it), so REPORT the observed status instead of asserting which way it went —
            // 硬规则 3b: "unreadable" must not be shaped like either verdict.
            let observed = "unreadable (the re-read also failed)";
            try {
              observed = (await client.taskGet(id))?.status ?? "unreadable (no task status)";
            } catch { /* keep the unreadable marker */ }
            return {
              isError: true,
              content: [
                {
                  type: "text" as const,
                  text:
                    `task_write failed on the COMPLETION leg for ${id}: ${(err as Error)?.message ?? String(err)}\n` +
                    (hasFieldPatch
                      ? `The FIELD-PATCH leg (${fieldNames.join(", ")}) ALREADY LANDED. `
                      : "") +
                    `Status observed after the failure: "${observed}". ` +
                    `A \`complete\` GateEvent may or may not have been appended — read ${logPath} before retrying.`,
                },
              ],
            };
          }
          process.exitCode = 0; // MCP is long-running: never leak the lifecycle helper's exitCode
          if (!result.ok) {
            return {
              isError: true,
              content: [
                {
                  type: "text" as const,
                  text:
                    (result.reason as string) +
                    (hasFieldPatch
                      ? `\n[task_write legs: the FIELD-PATCH leg (${fieldNames.join(", ")}) LANDED; the COMPLETION leg FAILED ⇒ status is NOT done and no \`complete\` GateEvent was appended.]`
                      : ""),
                },
              ],
            };
          }
          // Same response shape as every other task_write arm (`structuredContent.task`) — the
          // completion channel is a route for one field, not a differently-shaped verb.
          const completed = await client.taskGet(id);
          return {
            content: [{ type: "text" as const, text: JSON.stringify(completed, null, 2) }],
            structuredContent: { task: completed, complete: result },
          };
        }
        const task = await client.taskWrite({ id, ...patch, ...provenance });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(task, null, 2) }],
          structuredContent: { task },
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );

  // task_add_label — safe "append one label, keep the rest"
  // (gap-task-write-labels-replace-not-append-no-safe-add-action). `task_write.labels` REPLACES the
  // whole label set (see the task_write description above), so a caller that wants to ADD a single
  // label (e.g. delivery-critical) without wiping gap/defect/directive must first task_get + reassemble
  // the full array — an omission-prone round-trip with no mechanism as a backstop. This verb performs
  // that read-modify-write INTERNALLY (read current labels → append `label` when absent, dedupe →
  // write back the union), so the caller never hand-assembles a labels array. Provider-agnostic
  // (taskGet + taskWrite), matching the file's own "Core never special-cases a Provider id" discipline;
  // the driver-layer frontmatter-text counterpart is ensureLabel in plugin/scripts/task-ops.ts.
  server.registerTool(
    "task_add_label",
    {
      description:
        "Append a single label to one task WITHOUT disturbing its existing labels (safe label add). " +
        "`task_write.labels` REPLACES the whole label set, so adding one label by hand would wipe the " +
        "rest; this reads the current labels, appends `label` only when absent (no duplicates), and " +
        "writes back the union — no caller-side task_get + array reassembly. " +
        "Returns the updated task plus `added` (false when the label was already present). " +
        "Provider-agnostic (Core-side read-modify-write over task_get/task_write).",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to write to (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to add the label to (e.g. 'QX-029')."),
        label: z.string().min(1).describe("Label to append (e.g. 'delivery-critical'). Added only when absent; existing labels are preserved."),
      },
    },
    async ({ provider, id, label }) => {
      const { client } = await getClient(provider);
      try {
        const current = await client.taskGet(id);
        if (!current) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: `no such task: ${id} (provider: ${provider || "default"})` }],
          };
        }
        const existing = Array.isArray(current.labels) ? current.labels : [];
        // Idempotent: the label is already present — return the current task WITHOUT writing. A
        // no-op taskWrite of an unchanged labels array would reach the Provider, which rewrites
        // identical bytes and then "fails" its commit as nothing-to-commit (a spurious failure log,
        // not a real error) — skipping the write keeps the no-op silent, matching the verb's
        // "append without duplicating" contract.
        if (existing.includes(label)) {
          return {
            content: [{ type: "text" as const, text: JSON.stringify(current, null, 2) }],
            structuredContent: { task: current, added: false, label },
          };
        }
        const task = await client.taskWrite({ id, labels: [...existing, label] });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(task, null, 2) }],
          structuredContent: { task, added: true, label },
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );

  // task_delete — generic passthrough (gap-abi-missing-commit-delete-dependson-primitives), mirroring
  // taskWrite's provider-agnostic discipline: Core forwards the id and surfaces whatever the
  // Provider's own task_delete reports. A not-found id arrives as isError (the provider fails
  // closed), which taskDelete() throws → surfaced as isError:true here, never a silent no-op.
  server.registerTool(
    "task_delete",
    {
      description:
        "Delete one task by id on an enabled Provider (defaults to the default-enabled Provider). " +
        "Returns the deletion result ({ id, ok, reason, committed, propagated }); isError:true if the task id does not exist. " +
        "Proxies the Provider's own task_delete tool.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to delete from (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to delete (e.g. 'QX-029')."),
      },
    },
    async ({ provider, id }) => {
      const { client } = await getClient(provider);
      try {
        const result = await client.taskDelete(id);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );

  // task_check — generic passthrough, same pattern as task_write.
  // QX-031: description updated to document ok/acTotal/acChecked response
  // fields. No logic changes.
  server.registerTool(
    "task_check",
    {
      description:
        "Assert the ready/done gate for one task on an enabled Provider (defaults to the default-enabled Provider). " +
        "Returns { ok, acTotal, acChecked, ... } where ok:true means all AC checkboxes are checked and the task is in a gate-passing status. " +
        "ok:false means the gate is not yet satisfied (some ACs unchecked, or status not ready/done). " +
        "Proxies the Provider's own task_check tool.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to query (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to check the gate for (e.g. 'QX-029')."),
      },
    },
    async ({ provider, id }) => {
      const { client } = await getClient(provider);
      try {
        const result = await client.taskCheck(id);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as Record<string, unknown>,
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );
}

export function registerGateHandlers(
  server: McpServer,
  getClient: (id: string | undefined) => Promise<ConnectedProvider>,
  cfg: ReturnType<typeof loadConfig>
): void {
  // ── QENG gate/lifecycle tools (DIR-007 MCP parity) ──
  // Every tool below delegates to the SAME src/gate/*.ts functions
  // bin/quay.js's own gate/gate-log/complete/adjudicate/promote/retreat
  // branches call -- zero duplicated gate/lifecycle logic. `run` (the
  // autonomous scan->complete loop) is deliberately NOT exposed here; see
  // docs/plans/14-mcp-gate-lifecycle-parity.md for the full decision.
  //
  // Convention shared by all 6 tools below: a gate/lifecycle FAIL (unmet
  // acceptance meter, illegal transition attempted, etc.) is a normal
  // SUCCESSFUL tool call reporting `ok:false` in structuredContent -- NOT
  // isError:true -- mirroring how the existing task_check tool already
  // treats a failing gate as a successful read, not a crash. isError:true is
  // reserved for genuine call failures (unknown task id, unknown gate name,
  // illegal transition attempted via promote/retreat, missing/empty
  // `retreat` reason).

  // DIR-103-C — the MCP side deliberately has NO local `acceptance_env`
  // resolver: `resolveAcceptanceEnvFile(cfg, provider)` comes from the shared
  // Core module (./provider-env.ts), the same function the CLI's 4 call sites
  // delegate to. The only per-surface step here is picking WHICH provider (an
  // explicit `providerId` rather than the implicit active id).

  // gate_run — mirrors `quay gate <task-id> [--gate <name>]`. Default gate
  // is "acceptance" at the MCP-tool layer only, matching the CLI's own
  // `vf.gate ?? "acceptance"` default (the engine's own `runGate` default,
  // "dod", is for direct programmatic callers and stays unchanged).
  server.registerTool(
    "gate_run",
    {
      description:
        "Run a named gate check against one task on an enabled Provider (defaults to the default-enabled Provider), appending one GateEvent to the gate-events log. " +
        "Defaults to the 'acceptance' gate (runs task.extra.acceptance as a shell command, fail-closed if unset) -- matching `quay gate <task-id>`'s own CLI default. " +
        "Pass `gate` to select a different registered gate (e.g. 'dod'). " +
        "Pass `dryRun: true` to execute the gate (running the acceptance command via the shared runner) WITHOUT appending a GateEvent or mutating status. " +
        "Returns { ok, reason, event } -- ok:false is a NORMAL result (gate not satisfied), not an error. " +
        "Mirrors `quay gate <task-id> [--gate <name>]`.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to query (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to run the gate against (e.g. 'QX-029')."),
        gate: z.string().optional().describe("Gate name to run (default: 'acceptance', matching the CLI's own default). Use `--gate dod`'s equivalent, e.g. gate: 'dod', to run the author gate instead."),
        timeoutMs: z.number().int().positive().optional().describe("Kill deadline in ms for the acceptance runner (MCP parity with the CLI's --timeout; DIR-049 B1). Highest precedence: overrides the gate's gates.yml timeoutMs and the 60000 default. Needed for long suites (e.g. a ~137s `npx vitest run` via an acceptance gate would otherwise time out at the 60s default)."),
        file: z.string().optional().describe("Override the GateEvent log path (default <workspaceRoot>/.quay/gate-events.jsonl)."),
        cwd: z.string().optional().describe("Override the acceptance runner's working directory (default: workspaceRoot). Mirrors `quay gate --cwd`. Highest precedence over workspaceRoot default."),
        dryRun: z.boolean().optional().describe("When true, execute the acceptance command via the shared runAcceptance() runner and return the verdict WITHOUT appending a GateEvent and WITHOUT mutating task status (DIR-103-B dry run)."),
      },
    },
    async ({ provider, id, gate, timeoutMs, file, cwd, dryRun }) => {
      const prevTimeout = process.env.QUAY_ACCEPTANCE_TIMEOUT_MS;
      const prevCwd = process.env.QUAY_ACCEPTANCE_CWD;
      const prevEnv = process.env.QUAY_ACCEPTANCE_ENV;
      try {
        const { client } = await getClient(provider);
        const logPath = resolveGateLogPath(cfg.workspaceRoot, { file });
        // mirrors pinAcceptanceEnv in bin/quay.js -- see DIR-046
        if (cwd) {
          process.env.QUAY_ACCEPTANCE_CWD = cwd;
        } else if (!process.env.QUAY_ACCEPTANCE_CWD) {
          process.env.QUAY_ACCEPTANCE_CWD = cfg.workspaceRoot;
        }
        // else: pre-set env var wins -- leave untouched (mirrors pinAcceptanceEnv in bin/quay.js:206)
        // DIR-049 B1: thread an explicit timeout into the acceptance runner (the MCP path previously
        // had NO way to raise it, so a long acceptance-gate command always hit the 60000 default —
        // the archguard DIR-048 friction). `resolveRunnerOptions` reads QUAY_ACCEPTANCE_TIMEOUT_MS at
        // highest precedence; set it here so gate_run reaches parity with the CLI `--timeout`.
        if (timeoutMs !== undefined) process.env.QUAY_ACCEPTANCE_TIMEOUT_MS = String(timeoutMs);
        // DIR-103-C: pin QUAY_ACCEPTANCE_ENV from the selected provider's
        // acceptance_env config key — the SAME shared resolver the CLI uses
        // (./provider-env.ts), with the cwd branch's explicit-override-wins:
        // a pre-set env var wins; never clobber. Falls through to
        // resolveRunnerOptions which reads this env var.
        const envFile = resolveAcceptanceEnvFile(cfg, activeProvider(cfg, provider));
        if (envFile && !process.env.QUAY_ACCEPTANCE_ENV) {
          process.env.QUAY_ACCEPTANCE_ENV = envFile;
        }
        // DIR-103-B: dryRun is a pure forward — the skip-append lives in the
        // engine (runGate), never here. The handler performs no local skip logic.
        const result = await runGate({ client: client as Parameters<typeof runGate>[0]['client'], id, gate: gate ?? "acceptance", logPath, workspaceRoot: cfg.workspaceRoot, dryRun });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      } finally {
        // restore so one gate_run's explicit timeout never leaks into later env-driven resolutions
        if (prevTimeout === undefined) delete process.env.QUAY_ACCEPTANCE_TIMEOUT_MS;
        else process.env.QUAY_ACCEPTANCE_TIMEOUT_MS = prevTimeout;
        // restore QUAY_ACCEPTANCE_CWD so one gate_run's cwd never leaks into subsequent calls
        if (prevCwd === undefined) delete process.env.QUAY_ACCEPTANCE_CWD;
        else process.env.QUAY_ACCEPTANCE_CWD = prevCwd;
        // restore QUAY_ACCEPTANCE_ENV so one gate_run's env file never leaks into subsequent calls
        if (prevEnv === undefined) delete process.env.QUAY_ACCEPTANCE_ENV;
        else process.env.QUAY_ACCEPTANCE_ENV = prevEnv;
      }
    }
  );

  // gate_log — read-only query, never appends. Mirrors `quay gate-log <task-id>`.
  server.registerTool(
    "gate_log",
    {
      description:
        "Read-only query of GateEvent history for one task on an enabled Provider (defaults to the default-enabled Provider). Never appends. " +
        "Returns the matching GateEvent array (newest last), optionally filtered by gate name / actor / time range / pagination. " +
        "Mirrors `quay gate-log <task-id> [--gate <name>] [--json]`.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id (only affects workspaceRoot resolution; the gate-event log is workspace-wide, not per-Provider)."),
        id: z.string().describe("Task id to filter GateEvents by (pipeline_id)."),
        gate: z.string().optional().describe("Filter by gate name (e.g. 'acceptance', 'dod')."),
        actor: z.string().optional().describe("Filter by actor."),
        since: z.string().optional().describe("ISO timestamp lower bound (inclusive)."),
        until: z.string().optional().describe("ISO timestamp upper bound (inclusive)."),
        limit: z.number().int().optional().describe("Max number of events to return."),
        offset: z.number().int().optional().describe("Number of matching events to skip before applying limit."),
        file: z.string().optional().describe("Override the GateEvent log path (default <workspaceRoot>/.quay/gate-events.jsonl)."),
      },
    },
    async ({ provider, id, gate, actor, since, until, limit, offset, file }) => {
      try {
        await getClient(provider); // validates provider id / resolves workspaceRoot use, same as other tools
        const events = runGateLogQuery(cfg.workspaceRoot, { pipelineId: id, gate, actor, since, until, limit, offset, file });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(events, null, 2) }],
          structuredContent: { events },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  // gate_list — mirrors `quay gate --list`. Exposes the registered gate names
  // (built-ins + workspace gates) over MCP so agents can discover available
  // gates without hardcoding names or inspecting files directly.
  server.registerTool(
    "gate_list",
    {
      description:
        "List registered gate names (built-ins + workspace gates). " +
        "Returns { gates: string[] } including dod, acceptance, and any workspace gates declared in .quay/gates.yml. " +
        "Mirrors `quay gate --list`.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id (only affects workspaceRoot resolution; gates are workspace-wide, not per-Provider)."),
      },
    },
    async ({ provider }) => {
      try {
        await getClient(provider); // validates provider id / resolves workspaceRoot use
        const gates = listGates(cfg.workspaceRoot);
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ gates }, null, 2) }],
          structuredContent: { gates },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );
}

export function registerLifecycleHandlers(
  server: McpServer,
  getClient: (id: string | undefined) => Promise<ConnectedProvider>,
  cfg: ReturnType<typeof loadConfig>
): void {
  // lifecycle_complete — mirrors `quay complete <task-id>`.
  server.registerTool(
    "lifecycle_complete",
    {
      description:
        "Precondition: task status is 'ready'. Runs the acceptance gate; on pass writes status='done' and appends a 'complete' GateEvent (exit-0-equivalent); on fail, status is left unchanged (exit-1-equivalent). " +
        "Not-ready task -> ok:false, no gate run, no write. Returns { ok, reason }. Mirrors `quay complete <task-id>`.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to write to (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to complete (must currently be status='ready')."),
        file: z.string().optional().describe("Override the GateEvent log path (default <workspaceRoot>/.quay/gate-events.jsonl)."),
      },
    },
    async ({ provider, id, file }) => {
      const prevCwd = process.env.QUAY_ACCEPTANCE_CWD;
      try {
        const { client } = await getClient(provider);
        const logPath = resolveGateLogPath(cfg.workspaceRoot, { file });
        process.env.QUAY_ACCEPTANCE_CWD = cfg.workspaceRoot;
        // actorKind:"mcp" — same reason as task_write's own stamp: this handler IS the MCP surface
        // (gap-task-status-events-abi-writes-and-creation).
        const result = await runComplete({ client: client as unknown as Parameters<typeof runComplete>[0]['client'], id, logPath, workspaceRoot: cfg.workspaceRoot, actorKind: "mcp", log: mcpProgress });
        process.exitCode = 0; // DIR-086: reset stale exitCode from lifecycle function (MCP is long-running)
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      } finally {
        if (prevCwd === undefined) delete process.env.QUAY_ACCEPTANCE_CWD;
        else process.env.QUAY_ACCEPTANCE_CWD = prevCwd;
      }
    }
  );

  // lifecycle_adjudicate — read-only independent audit pass, never writes
  // status. Mirrors `quay adjudicate <task-id>`.
  server.registerTool(
    "lifecycle_adjudicate",
    {
      description:
        "Independent, read-only audit pass over one task: records the mechanical state observed via the task's own gate check as an 'audit' GateEvent, WITHOUT delegating verdict authority to it. Never writes status. " +
        "Returns { ok, reason }. Mirrors `quay adjudicate <task-id>`.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to query (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to adjudicate."),
        file: z.string().optional().describe("Override the GateEvent log path (default <workspaceRoot>/.quay/gate-events.jsonl)."),
      },
    },
    async ({ provider, id, file }) => {
      try {
        const { client } = await getClient(provider);
        const logPath = resolveGateLogPath(cfg.workspaceRoot, { file });
        const result = await runAdjudicate({ client: client as unknown as Parameters<typeof runAdjudicate>[0]['client'], id, logPath, log: mcpProgress });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  // lifecycle_promote — one legal forward step over the lifecycle
  // TRANSITIONS map (ready->done delegates to complete; todo->ready runs the
  // 'dod' author gate). Illegal forward edge -> isError:true (assertTransition
  // throws). Mirrors `quay promote <task-id>`.
  // `expectedStatus` (gap-lifecycle-promote-silently-walks-next-edge-after-concurrent-advance) lets a
  // caller name the edge it means to walk: without it the verb picks the edge from the status it
  // reads, so losing a race to the promotion-driver turns a `todo→ready` intent into `ready→done`.
  server.registerTool(
    "lifecycle_promote",
    {
      description:
        "Advance one task by exactly one legal forward lifecycle step (todo->ready via the 'dod' gate; ready->done via the same path as lifecycle_complete). " +
        "Returns { ok, reason, to }: on gate fail, ok:false and to:null (status unchanged). An ILLEGAL forward edge (e.g. task already 'done', or 'needs-human') returns isError:true. " +
        "Pass `expectedStatus` to declare WHICH step you mean: if the task is no longer in that status (e.g. another actor, like the promotion-driver, advanced it since you read it), the call returns { ok:false, to:null, outcome:\"already-advanced\" } WITHOUT running any gate and WITHOUT advancing the task — instead of silently walking the next edge. Omit it for the historical read-then-walk behaviour. " +
        "Mirrors `quay promote <task-id> [--expected-status <status>]`.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to write to (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to promote."),
        expectedStatus: z
          .string()
          .optional()
          .describe(
            "The status you believe the task is in — i.e. which forward edge you mean to walk (e.g. 'todo' for todo->ready). " +
              "A mismatch returns outcome:'already-advanced' with no gate run and no status change. Omit for read-then-walk."
          ),
        file: z.string().optional().describe("Override the GateEvent log path (default <workspaceRoot>/.quay/gate-events.jsonl)."),
      },
    },
    async ({ provider, id, expectedStatus, file }) => {
      const prevCwd = process.env.QUAY_ACCEPTANCE_CWD;
      try {
        const { client } = await getClient(provider);
        const logPath = resolveGateLogPath(cfg.workspaceRoot, { file });
        process.env.QUAY_ACCEPTANCE_CWD = cfg.workspaceRoot;
        const result = await runPromote({
          client: client as unknown as Parameters<typeof runPromote>[0]['client'],
          id,
          logPath,
          workspaceRoot: cfg.workspaceRoot,
          actorKind: "mcp",
          ...(expectedStatus !== undefined ? { expectStatus: expectedStatus } : {}),
          log: mcpProgress,
        });
        process.exitCode = 0; // DIR-086: reset stale exitCode from lifecycle function (MCP is long-running)
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      } finally {
        if (prevCwd === undefined) delete process.env.QUAY_ACCEPTANCE_CWD;
        else process.env.QUAY_ACCEPTANCE_CWD = prevCwd;
      }
    }
  );

  // lifecycle_retreat — one legal backward step; `reason` is REQUIRED (it IS
  // the deliverable of a retreat) -- enforced both at the zod-schema level
  // (missing argument rejected before the handler runs) and by runRetreat's
  // own internal guard. No gate runs. Mirrors `quay retreat <task-id> --reason <r>`.
  server.registerTool(
    "lifecycle_retreat",
    {
      description:
        "Roll one task back by exactly one legal backward lifecycle step (done->ready, ready->todo, needs-human->todo). `reason` is REQUIRED -- it is the deliverable of a retreat and is recorded in the GateEvent payload. " +
        "No gate runs (retreat always succeeds for a legal edge, regardless of gate state). An ILLEGAL backward edge (e.g. task is 'todo') returns isError:true. " +
        "Returns { ok, to }. Mirrors `quay retreat <task-id> --reason <r>`.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to write to (defaults to the first-enabled Provider in .quay/config.yml)."),
        id: z.string().describe("Task id to retreat."),
        reason: z.string().min(1).describe("Required: why this task is being rolled back. Recorded in the GateEvent payload."),
        file: z.string().optional().describe("Override the GateEvent log path (default <workspaceRoot>/.quay/gate-events.jsonl)."),
      },
    },
    async ({ provider, id, reason, file }) => {
      try {
        const { client } = await getClient(provider);
        const logPath = resolveGateLogPath(cfg.workspaceRoot, { file });
        const result = await runRetreat({ client: client as unknown as Parameters<typeof runRetreat>[0]['client'], id, reason, logPath, actorKind: "mcp", log: mcpProgress });
        process.exitCode = 0; // DIR-086: reset stale exitCode from lifecycle function (MCP is long-running)
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );
}

export function registerAdrHandlers(
  server: McpServer,
  getClient: (id: string | undefined) => Promise<ConnectedProvider>
): void {
  // ── ADR tools — proxy the Provider's adr_list/adr_get/adr_write (separate
  // object kind; a Provider MAY not support ADRs, in which case adrList returns
  // [] and adr_get/adr_write surface isError, per provider-client.ts).
  server.registerTool(
    "adr_list",
    {
      description: "List ADRs (Architecture Decision Records) on an enabled Provider, optionally filtered by status/tag. ADRs are a separate kind from tasks (decision lifecycle: proposed/accepted/superseded/deprecated/rejected).",
      inputSchema: {
        provider: z.string().optional(),
        status: z.string().optional(),
        tag: z.string().optional(),
      },
    },
    async ({ provider, status, tag }) => {
      const { client } = await getClient(provider);
      const adrs = await client.adrList({ status, tag });
      return { content: [{ type: "text" as const, text: JSON.stringify(adrs, null, 2) }], structuredContent: { adrs } };
    }
  );

  server.registerTool(
    "adr_get",
    {
      description: "Get one ADR by id (ADR-NNN) from an enabled Provider. Returns isError:true if not found or the Provider does not support ADRs.",
      inputSchema: { provider: z.string().optional(), id: z.string() },
    },
    async ({ provider, id }) => {
      const { client } = await getClient(provider);
      const adr = await client.adrGet(id);
      if (!adr) return { isError: true, content: [{ type: "text" as const, text: `no such ADR: ${id}` }] };
      return { content: [{ type: "text" as const, text: JSON.stringify(adr, null, 2) }], structuredContent: { adr } };
    }
  );

  server.registerTool(
    "adr_write",
    {
      description: "Write/patch one ADR on an enabled Provider. status ∈ proposed|accepted|superseded|deprecated|rejected (never 'done'). Returns isError:true on validation failure or if the Provider does not support ADRs.",
      inputSchema: {
        provider: z.string().optional(),
        id: z.string(),
        title: z.string().optional(),
        status: z.string().optional(),
        date: z.string().optional(),
        supersedes: z.array(z.string()).optional(),
        superseded_by: z.array(z.string()).optional(),
        tags: z.array(z.string()).optional(),
        body: z.string().optional(),
      },
    },
    async ({ provider, id, ...patch }) => {
      const { client } = await getClient(provider);
      try {
        const adr = await client.adrWrite({ id, ...patch });
        return { content: [{ type: "text" as const, text: JSON.stringify(adr, null, 2) }], structuredContent: { adr } };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );
}

export function registerGoalHandlers(
  server: McpServer,
  getClient: (id: string | undefined) => Promise<ConnectedProvider>
): void {
  // ── Goal tools — proxy the Provider's goal_list/goal_get/goal_write/goal_gate (separate object
  // kind: GOAL-NNN + AC-NNN records; a Provider MAY not support goals, in which case goalList
  // returns [] and goal_get/goal_write surface isError, per provider-client.ts).
  //
  // gap-goal-get-meta-get-mcp-name-collision: these four tools were registered ONLY on the native
  // provider's own standalone MCP server (quay-native/src/mcp-server.ts:411-554), never re-exposed
  // by the Core aggregator a normal Claude Code session connects to as `mcp__plugin_quay_quay__*`.
  // goal-driver's gap-worker dispatch prompts instruct the agent to "Read the AC record (goal_get
  // MCP)" — a tool that, on the aggregator, did not exist. The observed failure (2026-10-03): an
  // agent dispatched under that prompt called the nearest-sounding `meta_get` by mistake, got back
  // `no such META: AC-326`, and fell back to grep over `tasks/`. Re-exposing the goal_* family here
  // makes the prompts' claim true so that exact fallback cannot recur (the ToolSearch-name-miss
  // half of the collision; the `meta_*` family itself is left intact — see the task body).
  server.registerTool(
    "goal_list",
    {
      description: "List goal records (GOAL-NNN + AC-NNN) on an enabled Provider, optionally filtered by status/kind/goal. Goal records are a separate kind from tasks (goal→AC lifecycle: draft|active|achieved|superseded|retired|needs-human). Pass includeEvidence:false to skip the derived evidence/staleness/progress projection (no .quay/gate-events.jsonl scan — the cost is ∝ ledger size, independent of goal count).",
      inputSchema: {
        provider: z.string().optional(),
        status: z.string().optional(),
        kind: z.string().optional(),
        goal: z.string().optional(),
        includeEvidence: z.boolean().optional(),
      },
    },
    async ({ provider, ...filter }) => {
      const { client } = await getClient(provider);
      const goals = await client.goalList(filter);
      return { content: [{ type: "text" as const, text: JSON.stringify(goals, null, 2) }], structuredContent: { goals } };
    }
  );

  server.registerTool(
    "goal_get",
    {
      description: "Get one goal record by id (GOAL-NNN or AC-NNN) from an enabled Provider. Returns isError:true if not found or the Provider does not support goals.",
      inputSchema: { provider: z.string().optional(), id: z.string() },
    },
    async ({ provider, id }) => {
      const { client } = await getClient(provider);
      const goal = await client.goalGet(id);
      if (!goal) return { isError: true, content: [{ type: "text" as const, text: `no such goal: ${id}` }] };
      return { content: [{ type: "text" as const, text: JSON.stringify(goal, null, 2) }], structuredContent: { goal } };
    }
  );

  server.registerTool(
    "goal_write",
    {
      description: "Write/patch one goal record (GOAL-NNN or AC-NNN) on an enabled Provider. status ∈ draft|active|achieved|superseded|retired|needs-human. A GOAL record requires a non-empty body + origin; an AC record requires criterion + expect + goal: GOAL-NNN + origin. Returns isError:true on validation failure or if the Provider does not support goals.",
      inputSchema: {
        provider: z.string().optional(),
        id: z.string(),
        title: z.string().optional(),
        status: z.string().optional(),
        goal: z.string().optional(),
        criterion: z.string().optional(),
        expect: z.string().optional(),
        origin: z.string().optional(),
        evidence: z.object({ at: z.string().optional(), verdict: z.string().optional(), reading: z.string().optional() }).optional(),
        supersedes: z.array(z.string()).optional(),
        superseded_by: z.array(z.string()).optional(),
        body: z.string().optional(),
        disposeOld: z.object({ id: z.string(), to: z.enum(["achieved", "superseded"]) }).optional(),
        // The record's OWN acceptance deadline (ms) — the top rung of `resolveAcceptanceTimeout`.
        // Declared here because zod STRIPS unknown keys: without it the field would be dropped on the
        // aggregator and never reach the provider, silently (tasks/gap-ac908-…).
        timeoutMs: z.number().int().positive().optional(),
      },
    },
    async ({ provider, id, ...patch }) => {
      const { client } = await getClient(provider);
      try {
        const goal = await client.goalWrite({ id, ...patch });
        return { content: [{ type: "text" as const, text: JSON.stringify(goal, null, 2) }], structuredContent: { goal } };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  server.registerTool(
    "goal_gate",
    {
      description: "Run one goal record's `criterion` via the acceptance runner and return the verdict (empty criterion fails closed). Returns isError:true if not found or the Provider does not support goals.",
      inputSchema: { provider: z.string().optional(), id: z.string() },
    },
    async ({ provider, id }) => {
      const { client } = await getClient(provider);
      try {
        const verdict = await client.goalGate(id);
        return { content: [{ type: "text" as const, text: JSON.stringify(verdict, null, 2) }], structuredContent: verdict as Record<string, unknown> };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );
}

export function registerMetaHandlers(
  server: McpServer,
  getClient: (id: string | undefined) => Promise<ConnectedProvider>
): void {
  // ── Meta tools — proxy the Provider's meta_list/meta_get/meta_write (separate object kind:
  // message SENT TO the meta-driver, answered on the same record; proposed→answered lifecycle).
  server.registerTool(
    "meta_list",
    {
      description: "List META records (META-NNN) on an enabled Provider, optionally filtered by status. META records are a separate kind from tasks (message→meta-driver lifecycle: proposed→answered, the reply embedded on the same record).",
      inputSchema: {
        provider: z.string().optional(),
        status: z.string().optional(),
      },
    },
    async ({ provider, status }) => {
      const { client } = await getClient(provider);
      const metas = await client.metaList({ status });
      return { content: [{ type: "text" as const, text: JSON.stringify(metas, null, 2) }], structuredContent: { metas } };
    }
  );

  server.registerTool(
    "meta_get",
    {
      description: "Get one META record by id (META-NNN) from an enabled Provider. Returns isError:true if not found or the Provider does not support META records.",
      inputSchema: { provider: z.string().optional(), id: z.string() },
    },
    async ({ provider, id }) => {
      const { client } = await getClient(provider);
      const meta = await client.metaGet(id);
      if (!meta) return { isError: true, content: [{ type: "text" as const, text: `no such META: ${id}` }] };
      return { content: [{ type: "text" as const, text: JSON.stringify(meta, null, 2) }], structuredContent: { meta } };
    }
  );

  server.registerTool(
    "meta_write",
    {
      description: "Write/patch one META record on an enabled Provider. status ∈ proposed|answered (never 'done'); `handler` defaults to meta-driver; `reply` embeds the answer on the same record. Returns isError:true on validation failure or if the Provider does not support META records.",
      inputSchema: {
        provider: z.string().optional(),
        id: z.string(),
        title: z.string().optional(),
        status: z.string().optional(),
        handler: z.string().optional(),
        reply: z.string().optional(),
        body: z.string().optional(),
      },
    },
    async ({ provider, id, ...patch }) => {
      const { client } = await getClient(provider);
      try {
        const meta = await client.metaWrite({ id, ...patch });
        return { content: [{ type: "text" as const, text: JSON.stringify(meta, null, 2) }], structuredContent: { meta } };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );
}

export function registerConfigHandlers(
  server: McpServer,
  cfg: ReturnType<typeof loadConfig>
): void {
  // config_validate — workspace-scoped config validation (DIR-099-C).
  // This is a diagnostic tool, not a gate — it is read-only and does not
  // append to gate-events.jsonl. No `provider` argument because config
  // validation is workspace-scoped, not Provider-scoped (the config DEFINES
  // providers — routing through a provider to validate it is circular).
  // The handler is a thin passthrough to the shared validateConfig module
  // (DIR-099-A) — zero duplicated validation logic.
  //
  // omitted checkFiles defaults to false (byte-parity with CLI no-flag).
  // structuredContent is the machine-readable output channel.
  server.registerTool(
    "config_validate",
    {
      description:
        "Validate workspace configuration (.quay/config.yml) for structural correctness: " +
        "YAML syntax, provider fields, gate schemas, gate reference resolution, loop fields, and routine shapes. " +
        "Returns { ok, issues[] } in structuredContent. " +
        "Pass checkFiles:true to also verify that gate script/command paths reference files that exist on disk. " +
        "This tool is workspace-scoped — it does not take a provider argument (the config defines providers). " +
        "A malformed config returns ok:false with issues (not isError:true); " +
        "an absent/unreadable config file or internal crash returns isError:true.",
      inputSchema: {
        checkFiles: z.boolean().optional().describe(
          "If true, also check that gate script/command paths exist on disk. Default: false (CLI parity — --check-files is opt-in)."
        ),
      },
    },
    async ({ checkFiles }) => {
      try {
        const result = validateConfig({ workspaceRoot: cfg.workspaceRoot, checkFiles: checkFiles ?? false });
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );
}

export function registerAllHandlers(
  server: McpServer,
  getClient: (providerId: string | undefined) => Promise<ConnectedProvider>,
  cfg: ReturnType<typeof loadConfig>
): void {
  registerTaskHandlers(server, getClient);
  registerGateHandlers(server, getClient, cfg);
  registerLifecycleHandlers(server, getClient, cfg);
  registerAdrHandlers(server, getClient);
  registerGoalHandlers(server, getClient);
  registerMetaHandlers(server, getClient);
  registerActionHandlers(server, getClient, cfg);
  registerConfigHandlers(server, cfg);
  registerReportHandlers(server, getClient, cfg);
}

export function registerActionHandlers(
  server: McpServer,
  getClient: (id: string | undefined) => Promise<ConnectedProvider>,
  cfg: ReturnType<typeof loadConfig>
): void {
  // action_list / action_run (DIR-010): mirror bin/quay.js's own `action
  // list`/`action run` subcommands (proposal §9's own "one capability set,
  // three bindings" list), so an Agent connected only via `quay mcp` can
  // enumerate and trigger action buttons, not merely list/get/write/check
  // tasks. Same generic, provider-agnostic passthrough shape as the four
  // existing tools above (optional `provider` argument, same
  // getClient()/error-handling convention) -- zero Provider-specific
  // branching, matching the standing "Core never special-cases a Provider
  // id" discipline (design §6.3, this file's own header comment).

  // action_list — same filtering logic as bin/quay.js's `action list`:
  // manifest.action_buttons filtered by whenStatus against the task's
  // current status.
  server.registerTool(
    "action_list",
    {
      description:
        "List the action buttons applicable to one task's current status, on an enabled Provider (defaults to the default-enabled Provider). Proxies the Provider's own manifest/task_get and applies the same whenStatus filter as `quay action list`.",
      inputSchema: {
        provider: z.string().optional(),
        id: z.string(),
      },
    },
    async ({ provider, id }) => {
      const { client } = await getClient(provider);
      const manifest = await client.manifest();
      const task = await client.taskGet(id);
      if (!task) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: `no such task: ${id} (provider: ${provider || "default"})` }],
        };
      }
      const buttons = ((manifest.action_buttons ?? []) as Array<{ id: string; label: string; whenStatus?: string[] }>).filter(
        (b) => !b.whenStatus || b.whenStatus.includes(task.status)
      );
      return {
        content: [{ type: "text" as const, text: JSON.stringify(buttons, null, 2) }],
        structuredContent: { buttons },
      };
    }
  );

  // action_run — same compose+deliver logic as bin/quay.js's `action run`.
  // Supports the DIR-009 mock/file-log delivery mode via an explicit
  // `mockLogPath` argument (rather than only the QUAY_ACTION_MOCK_LOG env
  // var bin/quay.js/serve.ts read), so this tool's own regression test can
  // select deterministic delivery per-call without relying on process-wide
  // env state -- the same underlying deliverTrigger() contract, just wired
  // through an explicit MCP tool argument instead of an env var, since MCP
  // tool calls are the natural place for a caller-supplied argument rather
  // than ambient environment state.
  server.registerTool(
    "action_run",
    {
      description:
        "Compose and deliver one action-button trigger for a task, on an enabled Provider (defaults to the default-enabled Provider). Mirrors `quay action run`. Pass `mockLogPath` to select the deterministic mock/file-log delivery mode (DIR-009) instead of live manda/print delivery -- the same contract QUAY_ACTION_MOCK_LOG selects for the CLI and Web UI.",
      inputSchema: {
        provider: z.string().optional(),
        id: z.string(),
        actionId: z.string(),
        mockLogPath: z.string().optional(),
      },
    },
    async ({ provider, id, actionId, mockLogPath }) => {
      const { client } = await getClient(provider);
      const manifest = await client.manifest();
      const task = await client.taskGet(id);
      if (!task) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: `no such task: ${id} (provider: ${provider || "default"})` }],
        };
      }
      let payloadObj;
      try {
        payloadObj = composePayload({ providerManifest: manifest, task, actionId });
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
      const channel = `task-${id}`;
      const envMockLogPath = mockLogPath || process.env.QUAY_ACTION_MOCK_LOG || undefined;
      const result = await deliverTrigger({
        root: cfg.workspaceRoot,
        channel,
        payloadObj,
        mockLogPath: envMockLogPath,
        log: mcpProgress,
      });
      const combined = { ...payloadObj, channel, ...result };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(combined, null, 2) }],
        structuredContent: combined,
      };
    }
  );
}

export function registerReportHandlers(
  server: McpServer,
  getClient: (id: string | undefined) => Promise<ConnectedProvider>,
  cfg: ReturnType<typeof loadConfig>
): void {
  // report_plan (GOAL-920 / gap-quay-semantic-section-contract-cache S1): the MCP face of
  // `quay report plan`. SAME builder, SAME document schema (`quay-report-plan/v1`) — the CLI verb
  // and this tool cannot answer differently, because there is only one implementation
  // (`semantic/report-plan.ts`).
  //
  // ZERO MODEL CALLS: this path reads the task store through the Provider ABI and the cache dirs
  // under `.quay/semantic-cache/`; it never invokes a model and never writes a task. The
  // rebuildability probe is a DRY rebuild (no file written).
  //
  // ⛔ Defaults chosen for a single MCP response's size, NOT to hide work: `summary:true` omits the
  // per-task per-section rows and `taskLimit` bounds the task rows — while every COUNT in the
  // document is still computed over the WHOLE store and `tasksOmitted` says how many rows were held
  // back. Collapsing those two (a truncated read that looks complete) is exactly what 硬规则 3b
  // forbids.
  server.registerTool(
    "report_plan",
    {
      description:
        "Plan a full-history report WITHOUT calling any model: projects the workspace's whole task store onto the " +
        "versioned canonical section contract (generated from kernel/shape-sections.ts) and reports, per task, its " +
        "shape state (`recognized` | `unrecognized-shape` | `missing-shape` — independent states, never 'recognized " +
        "with 0 sections'), and per canonical section instance (shape × slot × occurrence) its semantic fingerprint " +
        "plus the extraction cache verdict: hit / miss / deferred (content below the extraction floor — nothing to " +
        "extract) / tombstoned (a deletion fact) / dangling (index entry whose object is unreadable). Also reports " +
        "the cache scope and a DRY rebuild of the content-addressed object + tombstone dirs, so 'rebuildable' is a " +
        "computed reading. `evaluated:false` means the reading could NOT be taken (e.g. the Provider returned no " +
        "bodies) — do not read the counts as coverage then. Mirrors `quay report plan`.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to read the task store from (defaults to the first-enabled Provider in .quay/config.yml)."),
        model: z.string().optional().describe(`Served-model namespace the fingerprints are computed under. Omitted => the workspace's canonical declaration (loop.semantic_warmup.served_model in .quay/config.yml), else "${MODEL_NAMESPACE_UNASSIGNED}".`),
        summary: z.boolean().optional().describe("Omit each task's per-section rows (counts are always computed over the WHOLE store). Default: true."),
        taskLimit: z.number().int().min(0).optional().describe("Maximum task ROWS to return. Default 200. Rows held back are counted in `tasksOmitted`; the section counts are unaffected."),
      },
    },
    async ({ provider, model, summary, taskLimit }) => {
      try {
        const canonical = parseCanonicalServedModel(cfg.config, cfg.configPath);
        if (canonical.error !== null && model === undefined) throw new Error(`report_plan: ${canonical.error}`);
        const { client } = await getClient(provider);
        const document = await buildReportPlanViaProvider(client, provider ?? null, {
          root: cfg.workspaceRoot,
          servedModel: model ?? canonical.servedModel,
          summary: summary !== false,
          taskRowLimit: typeof taskLimit === "number" ? taskLimit : 200,
        });
        const isError = document.evaluated === false;
        return {
          isError,
          content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }],
          structuredContent: document as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }],
        };
      }
    }
  );

  // ── gap-quay-full-history-report-generation (GOAL-920 S3): the RUN family ──────────────────
  // These tools are THIN wrappers over `report/report-service.ts` — the same functions the CLI
  // verbs call. Both surfaces therefore read the SAME carriers and can never return two different
  // answers to 「what did the run do」.
  //
  // ⛔ A tool call makes NO model call unless the caller passes `modelSynthesis:true`. The default
  // is the deterministic map over the extraction cache (bounded, replayable, zero cost); asking for
  // synthesis routes through the SAME production adapter the CLI uses (`report-model-host.ts` ⇒
  // `launchArgv`), and the report records `modelSynthesis.source` either way so a deterministic
  // report can never be read as Claude synthesis.
  server.registerTool(
    "report_run",
    {
      description:
        "Freeze the WHOLE task store ONCE and generate an immutable full-history report over that snapshot: " +
        "scan every canonical section, reuse the content-addressed extraction cache, plan a CJK-aware recursive " +
        "map/reduce within the context/output budget, and write `.quay/reports/runs/<runId>/{run.json,report.json}`. " +
        "With `modelSynthesis:true` the map/reduce phases run through the workspace's Quay Claude launcher " +
        "(served model + usage recorded on the report); without it the run makes ZERO model calls and carries " +
        "sections without an extraction as cited section items (never invented claims). Returns the run " +
        "status — `phase:\"succeeded\"` and `reportReady:true` mean the report exists; a failure or cancellation " +
        "writes NO report. `usage.actual:null` with `usage.unavailable:true` is a real reading, " +
        "not a failure and not a fabricated zero.",
      inputSchema: {
        provider: z.string().optional().describe("Provider id to read the task store from."),
        model: z.string().optional().describe("Served-model namespace the extraction cache was written under. Omitted => the workspace's canonical declaration (loop.semantic_warmup.served_model), else detected from the cache when unambiguous, else \"unassigned\"."),
        promptSchema: z.string().optional().describe("Prompt/schema namespace the extraction cache was written under."),
        extractionContract: z.string().optional().describe("Extraction-contract version (defaults to this build's)."),
        contextTokens: z.number().int().positive().optional().describe("Context window the map/reduce plan must fit (default 200000)."),
        outputReserveTokens: z.number().int().positive().optional().describe("Per-call output reserve subtracted from the context window (default 8000)."),
        modelSynthesis: z.boolean().optional().describe("Run the map/reduce phases through the Claude launcher (default false = zero model calls). A run whose launcher host cannot be resolved FAILS; it never silently degrades to a deterministic report."),
        modelTimeoutMs: z.number().int().positive().optional().describe("Per-call wall bound for a synthesis call (default 300000)."),
        modelConcurrency: z.number().int().positive().optional().describe("Shards in flight at once (default 4)."),
        modelRetries: z.number().int().nonnegative().optional().describe("Retries per failed shard (default 1)."),
        modelMaxWallMs: z.number().int().nonnegative().optional().describe("Wall budget for the whole map/reduce stage (default 1800000; 0 = unbounded)."),
      },
    },
    async ({ provider, model, promptSchema, extractionContract, contextTokens, outputReserveTokens, modelSynthesis, modelTimeoutMs, modelConcurrency, modelRetries, modelMaxWallMs }) => {
      try {
        const root = cfg.workspaceRoot;
        const canonical = parseCanonicalServedModel(cfg.config, cfg.configPath);
        if (canonical.error !== null && model === undefined) {
          const document = { command: "report run", schema: "quay-report-run-start/v1", evaluated: false, runId: null, reason: `report run: ${canonical.error}`, namespace: [] };
          return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
        }
        const resolution = resolveExtractionNamespace(root, {
          ...(model !== undefined ? { servedModel: model } : canonical.source === "declared" ? { servedModel: canonical.servedModel } : {}),
          ...(promptSchema !== undefined ? { promptSchema } : {}),
          ...(extractionContract !== undefined ? { extractionContract } : {}),
        });
        if (resolution.state === "ambiguous" || resolution.state === "unreadable") {
          const document = { command: "report run", schema: "quay-report-run-start/v1", evaluated: false, runId: null, reason: resolution.reason, namespace: resolution.pairs };
          return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
        }
        const { client } = await getClient(provider);
        const snapshot = await readTaskSnapshot(client);
        // The SAME plan shape the CLI builds (`parseSynthesisFlags`): omitted limits keep the
        // production defaults, and `modelSynthesis` is the only switch that enables model calls.
        const limits = { ...DEFAULT_MODEL_LIMITS, ...(modelTimeoutMs !== undefined ? { timeoutMs: modelTimeoutMs } : {}), ...(modelConcurrency !== undefined ? { concurrency: modelConcurrency } : {}), ...(modelRetries !== undefined ? { retries: modelRetries } : {}), ...(modelMaxWallMs !== undefined ? { maxWallMs: modelMaxWallMs } : {}) };
        const synthesis: SynthesisPlan = modelSynthesis === true ? { source: "model", role: REPORT_MODEL_ROLE, limits } : DETERMINISTIC_SYNTHESIS;
        const prepared = prepareReportRun({
          root,
          tasks: snapshot.tasks,
          malformed: snapshot.malformed,
          provider: provider ?? null,
          namespace: resolution.namespace,
          execution: "inline",
          synthesis,
        });
        const budget: Record<string, number> = {};
        if (typeof contextTokens === "number") budget.contextTokens = contextTokens;
        if (typeof outputReserveTokens === "number") budget.outputReserveTokens = outputReserveTokens;
        const result = await executeReportRun({ root, runId: prepared.runId, budget });
        const status = buildRunStatus(root, prepared.runId);
        const document = { command: "report run", schema: "quay-report-run-start/v1", evaluated: status?.phase === "succeeded", runId: prepared.runId, snapshotId: prepared.snapshot.snapshotId, namespace: resolution, status };
        return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  server.registerTool(
    "report_status",
    {
      description:
        "Read one persisted report run: phase (queued/running/succeeded/failed/cancelled), per-phase wall/tokens, progress, and the INDEPENDENT carrier states (run/report/cancel/latest). Succeeded + reportReady:true is the only state that names a report. Omit runId for the newest run.",
      inputSchema: { runId: z.string().optional().describe("Run id (e.g. rep-20261216T…); omit for the newest run.") },
    },
    async ({ runId }) => {
      try {
        const id = runId ?? latestRunId(cfg.workspaceRoot);
        const document = id ? buildRunStatus(cfg.workspaceRoot, id) : null;
        if (!document) {
          const missing = { command: "report status", schema: "quay-report-status/v1", evaluated: false, runId: id ?? null, reason: "no report run exists in this workspace" };
          return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(missing, null, 2) }], structuredContent: missing as unknown as Record<string, unknown> };
        }
        return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  server.registerTool(
    "report_cancel",
    {
      description:
        "Append a cancellation FACT (`runs/<runId>/cancel.json`, write-once) that a matching report run observes at its next phase/model-call boundary. A cancelled run writes NO report; a run already terminal reports that, and no state is rewritten.",
      inputSchema: { runId: z.string().optional().describe("Run id; omit for the newest run."), reason: z.string().optional().describe("Why the run is being cancelled.") },
    },
    async ({ runId, reason }) => {
      try {
        const id = runId ?? latestRunId(cfg.workspaceRoot);
        if (!id) {
          const document = { command: "report cancel", schema: "quay-report-cancel-result/v1", evaluated: false, runId: null, reason: "no report run exists in this workspace" };
          return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
        }
        const result = requestCancel(cfg.workspaceRoot, id, reason ?? "cancelled via MCP report_cancel");
        const status = buildRunStatus(cfg.workspaceRoot, id);
        const document = { command: "report cancel", schema: "quay-report-cancel-result/v1", evaluated: true, runId: id, written: result.written, cancel: result.record, status };
        return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  server.registerTool(
    "report_show",
    {
      description:
        "Read one run's IMMUTABLE report document (content-addressed `reportId`): every task/section row, every covered item/claim with a citation, coverage counts and usage. Distinguishes 「absent」 (no run) from 「not-ready」 (the run failed / is still running — no report was written) from 「unreadable」.",
      inputSchema: { runId: z.string().optional().describe("Run id; omit for the latest SUCCEEDED report.") },
    },
    async ({ runId }) => {
      try {
        const document = showReport(cfg.workspaceRoot, runId ?? null);
        return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  server.registerTool(
    "report_latest",
    {
      description:
        "The most recent SUCCEEDED full-history report plus its freshness against the LIVE store: `current` (every frozen task row still matches), `stale` (task(s) changed/added/removed since the freeze — the report is retained, not rewritten) or `unknown` (the store could not be read).",
      inputSchema: { provider: z.string().optional().describe("Provider id to read the live store from for the freshness reading.") },
    },
    async ({ provider }) => {
      try {
        const { client } = await getClient(provider);
        const snapshot = await readTaskSnapshot(client);
        const document = latestReport(cfg.workspaceRoot, snapshot.tasks);
        return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  // ── gap-quay-partial-report-during-warmup: PROVISIONAL previews ──────────────────────────────
  // Same builder as `quay report preview` and the Web UI's `/reports/api/preview`: a preview covers
  // only the warmup snapshot's already-extracted sections, names every omission with its cause, and
  // ⛔ can never move `latest` (the document has no latest field; the formal run's write phase is
  // the pointer's only writer).
  server.registerTool(
    "report_preview",
    {
      description:
        "Build or read a PROVISIONAL preview of a semantic warmup run's FROZEN snapshot: every eligible section that already has a verified extraction is mapped/reduced and cited, every other section is listed with its cause (pending/deferred/failed/tombstoned/dangling). The document carries `provisional:true`, `complete:false|true`, coverage covered/eligible and an immutable `revisionId` (content-addressed; a predecessor link records coverage growth). It makes ZERO model calls and NEVER publishes `latest` — the formal report run (`report_run` with modelSynthesis) is the only pointer writer. Omit `warmupRun` to read the newest stored revision; pass `revision` to read one revision.",
      inputSchema: {
        warmupRun: z.string().optional().describe("Warmup run id (`quay semantic warmup status` lists them). Omit for the newest stored revision."),
        revision: z.string().optional().describe("Read one stored preview revision by id instead of building."),
        workspace: z.string().optional().describe("Multi-workspace warmup: the workspace name (or root) whose warmup run to preview."),
        write: z.boolean().optional().describe("Persist the revision (default true). A revision is immutable: an unchanged coverage returns the same id and writes nothing."),
      },
    },
    async ({ warmupRun, revision, workspace, write }) => {
      try {
        let root = cfg.workspaceRoot;
        let runId = warmupRun ?? null;
        if (workspace) {
          const resolution = resolvePreviewWorkspace(root, workspace);
          const doc = resolution.ok
            ? (resolution.root ? buildReportPreview({ root: resolution.root, warmupRunId: runId ?? resolution.warmupRunId ?? "", write: write !== false }) : null)
            : { command: "report preview", schema: "quay-report-preview-result/v1", evaluated: false, state: "absent", warmupRunId: null, workspace, reason: resolution.reason };
          const payload = doc ?? { command: "report preview", schema: "quay-report-preview-result/v1", evaluated: false, state: "absent", warmupRunId: runId, workspace, reason: resolution.reason };
          return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }], structuredContent: payload as unknown as Record<string, unknown> };
        }
        if (revision || !runId) {
          const shown = showReportPreview(root, { revisionId: revision ?? null, warmupRunId: runId });
          return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(shown, null, 2) }], structuredContent: shown as unknown as Record<string, unknown> };
        }
        const built = buildReportPreview({ root, warmupRunId: runId, write: write !== false });
        return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(built, null, 2) }], structuredContent: built as unknown as Record<string, unknown> };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );

  server.registerTool(
    "report_validate",
    {
      description:
        "Validate a written report INDEPENDENTLY: recompute its content address, re-derive every citation from the frozen snapshot (task/slot/occurrence/sourceHash/sectionKey/objectId), compare the contract versions it was built under with this build's, and report freshness (current/stale/unknown) against the live store. A `stale` report is VALID — it is a retained historical product, not a failure.",
      inputSchema: { runId: z.string().optional().describe("Run id; omit for the latest succeeded report."), provider: z.string().optional().describe("Provider id to read the live store from for the freshness reading.") },
    },
    async ({ runId, provider }) => {
      try {
        const { client } = await getClient(provider);
        const snapshot = await readTaskSnapshot(client);
        const document = validateReport(cfg.workspaceRoot, { runId: runId ?? null, currentTasks: snapshot.tasks });
        return { isError: false, content: [{ type: "text" as const, text: JSON.stringify(document, null, 2) }], structuredContent: document as unknown as Record<string, unknown> };
      } catch (err) {
        return { isError: true, content: [{ type: "text" as const, text: (err as Error)?.message ?? String(err) }] };
      }
    }
  );
}
