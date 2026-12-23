// quay-native mcp — the native Provider's formal ABI transport (proposal §5.1).
// Data-only (glossary.md "The ABI (over MCP)"): provider://manifest, task_list,
// task_get for v0 (required, `data.read`); task_write/task_check added since
// time permitted (design §6 symmetry — same store.js core as the CLI).

import fs from "node:fs";
import path from "node:path";
// The monotonic sub-millisecond clock behind `goal_gate`'s `payload.durationMs` reading
// (gap-meta-gate-event-payload) — see the comment at `verdictStartedMs`.
import { performance } from "node:perf_hooks";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { connectStdioServer } from "../../quay/src/mcp-server-bootstrap.ts";
import { z } from "zod";
import { createStore } from "./store.ts";
// ADR store is a generic filesystem-frontmatter store, now owned by `quay`
// (Core) — see bin/quay-native.js for the full rationale (ADR-013 / DIR-035-A).
import { createAdrStore } from "quay/adr-store";
import { readManifest } from "./manifest.ts";
// Goal store is PROVIDER-OWNED (SPEC-goal-mechanism-2026-09-06.md §5.2): the goal
// schema lives here in quay-native, NOT in Core (Core keeps only the view-model +
// a delegation shim). The generic frontmatter plumbing it reuses is Core's
// frontmatter-store-base, reached by relative path (see that file's header).
import { createGoalStore, readGoalConfig } from "./goal-store.ts";
// Meta store is PROVIDER-OWNED like the goal store (gap-meta-records-should-be-a-first-class-store-
// kind-not-a-task-label): the META record schema lives in Core, re-exported here, and the provider
// exposes meta_list/meta_get/meta_write over the ABI.
import { createMetaStore } from "./meta-store.ts";
// `goal_gate` runs a goal record's `criterion` through Core's acceptance runner —
// the SAME single runner every Core gate uses (no duplicated timeout/kill logic).
import { runAcceptance, verdictFromAcceptance } from "../../quay/src/core/acceptance-runner.ts";
// The record-aware deadline resolver family lives in Core's kernel leaf (gap-ac353-goal-store-deadline-
// resolver-not-kernel) — the single home of the whole "acceptance timeout resolution" family.
import { resolveAcceptanceTimeout, timeoutKnobHint } from "../../quay/src/domain/gate-run-options.ts";
// …and records the verdict in the SAME ledger `quay goal gate` appends to, so the two entry points
// for one criterion leave the same durable evidence (gap-goal-gate-verdict-single-mapping-not-evaluated).
import { appendGateEvent } from "../../quay/src/core/gate-event-store.ts";
// The "which tree was this evaluated on" payload fragment (SPEC-goal-branch-2026-10-03 §7 辛), shared
// with the `goal gate` CLI / sweep writers so all three entry points record the same shape (硬规则 5b).
import { evaluationContext } from "../../quay/src/core/goal-store.ts";
import { randomUUID } from "node:crypto";

// ── task_list's text/content budget ────────────────────────────────────────────────────────────
// The serialize/measure/summary split is the ONE shared definition in Core's
// task-list-content.ts (reached by relative path, the same direction
// search-index.ts / core/* run). See that file for the
// gap-abi-task-list-times-out-at-2000-tasks-head-of-line-blocks-mcp rationale
// and the gap-routine-semantic-dedup-scan-a1 drift history (this copy had grown
// a `scannedFiles` arm Core's copy lacked; the shared function carries it as an
// optional flag so both call sites keep their byte-identical text).
import { budgetedTaskListContent } from "../../quay/src/task-list-content.ts";
// CREATE dedup preflight (gap-task-create-dedup-preflight): the matcher itself is a PURE Core
// domain module (no fs, no store); the snapshot and the carrier live here in the provider. The
// incident — `gap-quay-suite-provider-home-isolation` filed and superseded 21 s later while its
// duplicate was in flight — is recorded in that module's header.
import { nearestTasks, type NearestTaskMatch } from "../../quay/src/domain/task-dedup.ts";
// Workspace-root resolution for the carrier. ⛔ NOT bare `path.dirname(tasksDir)`: that is only the
// workspace when tasks/ sits directly under it, and it turns a repo-less temp store into a shared
// `/tmp/.quay/` carrier. The goal stores resolve the same way (`resolveGitRoot(dir) ?? dirname`).
import { resolveGitRoot } from "../../quay/src/core/store-commit.ts";

/** The CREATE-preflight carrier (docs/carrier-registry.json: `task-create-dedup.jsonl`). */
const TASK_CREATE_DEDUP_CARRIER = "task-create-dedup.jsonl";

/**
 * Append ONE create-preflight row to `<workspaceRoot>/.quay/task-create-dedup.jsonl`.
 *
 * Observation must never fail the write it observes (the same rule the store's status-event
 * writer follows): every failure — no writable workspace, a full disk, a bad path — is logged to
 * stderr and swallowed. Appending under O_APPEND keeps a single small line atomic against other
 * processes; the carrier is an audit trail, not a lock.
 */
function appendTaskCreateDedup(
  workspaceRoot: string,
  record: { ts: string; id: string; created: true; nearest: Array<{ id: string; score: number }> },
): void {
  try {
    const carrier = path.join(workspaceRoot, ".quay", TASK_CREATE_DEDUP_CARRIER);
    fs.mkdirSync(path.dirname(carrier), { recursive: true });
    fs.appendFileSync(carrier, `${JSON.stringify(record)}\n`, "utf8");
  } catch (err) {
    console.error(
      `quay-native task_write: dedup carrier append failed for "${record.id}" ` +
        `(${err instanceof Error ? err.message : String(err)}) — the task write is NOT affected`,
    );
  }
}

export async function startMcpServer({ tasksDir, adrDir, goalDir, metaDir, defaultStatus }: { tasksDir: string; adrDir?: string; goalDir?: string; metaDir?: string; defaultStatus?: string }): Promise<void> {
  // DIR-047: pass the per-provider default_task_status through to the store
  // (already validated by the caller — see bin/quay-native.js loadDefaultStatus()).
  // ADR-004 single-source: the store is the one place the creation default is
  // resolved; the MCP server merely forwards the configured value.
  const store = createStore(tasksDir, { defaultStatus });
  // ADRs are a SEPARATE kind (adr-store.js), stored in a sibling directory of
  // tasks/ — default to `<parent-of-tasksDir>/adr` when adrDir is not supplied.
  const resolvedAdrDir = adrDir ?? path.join(path.dirname(tasksDir), "adr");
  const adrStore = createAdrStore(resolvedAdrDir);
  // Goals are a SEPARATE kind (goal-store.ts), stored in a sibling directory of
  // tasks/ — default to `<parent-of-tasksDir>/goals` when goalDir is not supplied
  // (the same repo-root-sibling resolution shape as adr/). cap/stale (I1′/I3 policy
  // values) are read from `.quay/config.yml`'s `goals:` section at the workspace root
  // (goalDir's parent), honoring the configurable-value discipline of SPEC §4.2.
  const resolvedGoalDir = goalDir ?? path.join(path.dirname(tasksDir), "goals");
  const goalCfg = readGoalConfig(path.dirname(resolvedGoalDir));
  const goalStore = createGoalStore(resolvedGoalDir, { cap: goalCfg.cap, staleMs: goalCfg.staleMs });
  // Meta records are a SEPARATE kind (meta-store.ts), stored in a sibling directory of tasks/ —
  // default to `<parent-of-tasksDir>/meta` when metaDir is not supplied (same repo-root-sibling
  // resolution shape as adr/ and goals/).
  const resolvedMetaDir = metaDir ?? path.join(path.dirname(tasksDir), "meta");
  const metaStore = createMetaStore(resolvedMetaDir);

  const server = new McpServer({
    name: "quay-native",
    version: "0.0.1",
  });

  // provider://manifest — static declaration resource (proposal §7, required).
  server.registerResource(
    "manifest",
    "provider://manifest",
    { description: "quay-native's static self-declaration (provider.yml)" },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(readManifest(), null, 2),
        },
      ],
    })
  );

  // task_list — data.read (required)
  // gap-task-list-route-is-linear-in-task-count: the list route (web board,
  // CLI `--summary`-style consumers) only needs frontmatter fields
  // (id/title/status/labels/role/children/updatedAt) — NOT the full body
  // markdown. This tool accepts an OPTIONAL `includeBody` (default true =
  // full tasks, byte-for-byte backward compatible with every existing
  // caller). Passing `includeBody: false` strips `body` from each returned
  // task, shrinking the MCP round-trip payload from ~5.7MB (all task bodies)
  // to ~0.3MB (frontmatter only) — the dominant cost in the
  // "MCP round-trip + rendering" half of the task-list route. The param is
  // additive and opt-in: providers/callers that never pass it are unaffected.
  //
  // gap-serve-search-timeout-all-body-fetch: an OPTIONAL `search` param does
  // server-side title+body filtering (heading lines stripped, case-insensitive)
  // BEFORE the response is built, so the MCP round-trip carries only the
  // matching tasks instead of every task's body. The web UI's `/tasks?q=`
  // search uses this to avoid the 1572-body payload that timed out the MCP
  // round-trip (-32001). Search is applied in the store walk (status → label →
  // search), independent of `includeBody` (which only shapes the response).
  // gap-abi-task-list-times-out-at-2000-tasks-head-of-line-blocks-mcp: OPTIONAL
  // `prefix`/`page`/`pageSize` complete the server-side filter+page surface, so a
  // caller that wants one screen of tasks no longer has to receive every body in
  // the store to get it. Measured on the live store (2135 tasks): the whole-store
  // payload is 14.4 MB and the ABI round-trip of it is ~34-52 s, which on Core's
  // single-threaded MCP server queue-blocks every concurrent read (-32001). With
  // `pageSize` the response carries at most `pageSize` bodies whatever the store
  // size, and the filter/index phase reads no bodies at all (store.queryPage).
  //
  // BACKWARD COMPATIBLE BY CONSTRUCTION: `prefix`/`page`/`pageSize` are optional
  // and their absence reproduces the previous whole-filtered-set answer exactly
  // (pageSize undefined ⇒ no paging), so every existing caller — the web board's
  // `includeBody:false`, `serve-task`'s `search`, the ABI conformance suite — is
  // untouched. The response's `total`/`page`/`pageSize`/`totalPages`/`paged`/
  // `scannedFiles` fields are additive: a caller that ignores them sees the same
  // `tasks` + `malformed` it always did.
  server.registerTool(
    "task_list",
    {
      description: "List tasks in the native Provider's task store, optionally filtered by status/label/prefix/search and paginated by page/pageSize.",
      inputSchema: {
        status: z.string().optional(),
        label: z.union([z.string(), z.array(z.string())]).optional(),
        includeBody: z.boolean().optional(),
        search: z.string().optional(),
        prefix: z.string().optional(),
        page: z.number().int().optional(),
        pageSize: z.number().int().optional(),
      },
    },
    async ({ status, label, includeBody, search, prefix, page, pageSize }) => {
      // gap-one-unparseable-task-takes-down-the-whole-board: partial success.
      // One task file whose frontmatter fails to parse must not take down the
      // whole task_list call (that was the "all-or-nothing" defect) — return
      // the parseable tasks PLUS a machine-readable malformed list ({file,
      // error}) so the Core can surface the bad file visibly instead of 500ing
      // the board. isError stays reserved for genuine call-level failures
      // (store itself unreachable, etc.), which still throw.
      const { tasks, malformed, total, page: resolvedPage, pageSize: resolvedSize, totalPages, scannedFiles } =
        store.queryPage(
          { status, label, search, prefix },
          { page, pageSize, includeBody: includeBody !== false },
        );
      const outTasks = includeBody === false
        ? tasks.map((t) => { const { body: _omit, ...rest } = t; return rest; })
        : tasks;
      // `paged` is the caller's own signal that this response is a WINDOW of the
      // filtered set (and therefore that every filter it sent was applied by the
      // store, not silently dropped) — Core's MCP `task_list` reads it to decide
      // whether it may use `total` as the filtered count instead of re-fetching
      // everything and re-filtering client-side. It is false when `pageSize` was
      // absent, which is exactly the pre-existing whole-set contract.
      const result = {
        tasks: outTasks,
        malformed,
        total,
        page: resolvedPage,
        pageSize: resolvedSize,
        totalPages,
        paged: pageSize !== undefined && pageSize !== null,
        scannedFiles,
      };
      return {
        content: budgetedTaskListContent(result, {
          count: outTasks.length,
          total,
          page: resolvedPage,
          totalPages,
          scannedFiles,
        }),
        structuredContent: result,
      };
    }
  );

  // task_get — data.read (required)
  server.registerTool(
    "task_get",
    {
      description: "Get one task by id from the native Provider's task store.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      const task = store.get(id);
      if (!task) {
        return {
          isError: true,
          content: [{ type: "text", text: `no such task: ${id}` }],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(task, null, 2) }],
        structuredContent: { task },
      };
    }
  );

  // task_write — data.write (optional capability; implemented for v0 since
  // time permitted, per the task prompt's "if time permits").
  //
  // gap-provider-abi-offline-write-conformance (observed mismatch, not speculative): the MCP SDK
  // validates `arguments` against this raw input shape and SILENTLY STRIPS every key the shape does
  // not declare, BEFORE the handler runs. Native therefore used to report SUCCESS for
  // `task_write { id, assignee: "x" }` while writing nothing — a success-shaped answer to an input it
  // could not interpret (硬规则 3b). The GitHub Provider already fixed exactly this class
  // (PR-ABI-001: a real zod object + `.catchall(z.unknown())` disables the stripping so the handler
  // can SEE and explicitly reject the extra key). This is the same fix on Native, so both Providers
  // return an explicit `unsupported field(s) [...]` error and leave the task untouched — verified
  // side-by-side by packages/quay/test/provider-abi-conformance.test.mjs's offline differential suite.
  const TASK_WRITE_SUPPORTED_FIELDS = new Set([
    "id",
    "title",
    "status",
    "labels",
    "parent",
    "children",
    "depends_on",
    "goal_ac",
    "body",
    "extra",
    "expectedStatus",
    "actorKind",
    "correlationId",
  ]);
  server.registerTool(
    "task_write",
    {
      description: "Write/patch one task's frontmatter and/or body in the native Provider's task store.",
      inputSchema: z
        .object({
          id: z.string(),
        title: z.string().optional(),
        status: z.string().optional(),
        labels: z.array(z.string()).optional(),
        parent: z.string().nullable().optional(),
        children: z.array(z.string()).optional(),
        // gap-unified-frontmatter-parser: `depends_on` is a first-class relation edge (prerequisite
        // task ids), explicitly listed here so users can discover it WITHOUT the `extra` escape hatch.
        // It is stored top-level (mirroring `children`), and read back by readDependsOn()/parseTask()/
        // store.parse() through the single frontmatter parser. Legacy `extra: { depends_on: [...] }`
        // remains readable for backward compatibility.
        //   canonical (new writes):   depends_on: ["dep1", "dep2"]
        //   legacy (still readable):  extra: { depends_on: [dep1, dep2], schema: "v1" }
        depends_on: z.array(z.string()).optional(),
        // gap-goal-ac-task-linkage-top-level-field: `goal_ac` is the owning goal AC id (task→AC
        // linkage, G7). Like `depends_on`, it is stored TOP-LEVEL (a single scalar, not an array —
        // a task declares at most one owning AC), and read back by readGoalAc()/parseTask() through
        // the single frontmatter parser. It is optional (gap-* defect tasks carry none).
        goal_ac: z.string().optional(),
        body: z.string().optional(),
        // QN-007: `extra` (design §7.1's "escape hatch for backend-specific
        // fields") was missing from this schema entirely — the MCP SDK's
        // zod-based input validation silently stripped it before it ever
        // reached store.write(), even though store.write() itself has always
        // handled `extra` correctly (the CLI's `edit --extra` path proves
        // this). z.record(z.string(), z.any()) accepts an arbitrary JSON object, matching
        // the CLI's own `JSON.parse(flags.extra)` looseness (no schema
        // validation beyond "is it an object" — G5, do not gold-plate).
        extra: z.record(z.string(), z.any()).optional(),
        // QN-015: CAS option, symmetric with the CLI's --expect-status flag
        // (design §6). Omitted entirely => store.write()'s existing,
        // unaffected behavior (no CAS check performed).
        expectedStatus: z.string().optional(),
        // ── PROVENANCE, not task fields (gap-task-status-events-abi-writes-and-creation) ─────────
        // These three say WHO is writing and why; they are never persisted (store.write() builds the
        // frontmatter from explicit field assignments, so an unknown input key can only be dropped).
        // They must be DECLARED here to cross the ABI at all: the MCP SDK validates `arguments`
        // against this schema and strips every undeclared key BEFORE the handler runs (measured —
        // an undeclared key never reaches store.write), so an undeclared provenance field would
        // silently vanish and every ABI status event would record `actor.kind:"unknown"`.
        //   actorKind      the writer CLASS the front door declares: `cli` (a CLI invocation), `mcp`
        //                  (the Core MCP server). Omitted => the event records `unknown`, never a guess.
        //   correlationId  the caller's own id for the operation, copied into the event's `cause`.
        // The session id is deliberately NOT here: it is what the environment already knows
        // (`CLAUDE_CODE_SESSION_ID`, inherited by this provider process from the front door's shell),
        // so store.write() reads it directly rather than adding a fourth field every caller must
        // thread by hand.
        actorKind: z.string().optional(),
        correlationId: z.string().optional(),
        })
        // PR-ABI-001's stripping fix (see this block's header): an ACTUAL zod object with a
        // catchall is used AS GIVEN by the SDK, so undeclared keys survive into the handler where
        // they are rejected below instead of vanishing silently.
        .catchall(z.unknown()),
    },
    async (rawArgs) => {
      const unsupported = Object.keys(rawArgs as Record<string, unknown>).filter(
        (k) => !TASK_WRITE_SUPPORTED_FIELDS.has(k)
      );
      if (unsupported.length > 0) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text:
                `task_write: unsupported field(s) [${unsupported.join(", ")}] — this Provider ` +
                `does not implement writing ${unsupported.join("/")}. Supported fields: ` +
                `${[...TASK_WRITE_SUPPORTED_FIELDS].join(", ")}.`,
            },
          ],
        };
      }
      const { id, ...patch } = rawArgs;
      try {
        // ── CREATE dedup preflight (gap-task-create-dedup-preflight) ───────────────────────────
        // CREATE is judged from the store BEFORE the write: `write()` is an upsert, so "this id
        // was absent" is only answerable here. The snapshot is taken NOW for the same reason — a
        // fixture must be able to prove the matcher scores the PRE-WRITE store and does not simply
        // find the task being created in it (the negative control's whole point).
        // The preflight NEVER blocks: it adds `warnings` (which the create path already carried)
        // and one carrier line. A non-CREATE write takes neither branch — its response is
        // byte-for-byte what it was before this change.
        const isCreate = store.get(id) === null;
        let nearest: NearestTaskMatch[] = [];
        if (isCreate) {
          try {
            const { tasks: snapshot } = store.listWithMalformed();
            nearest = nearestTasks(
              { id, title: patch.title, body: patch.body, labels: patch.labels },
              snapshot,
            );
          } catch {
            // Fail-open: an unreadable snapshot can never turn a legal create into a failure.
            nearest = [];
          }
        }
        const task = store.write(id, patch);
        // probe 2 (2026-12-12): `task_write` used to accept a body with no `## Touches` silently.
        // It still commits the draft (staged authoring is legal), but a write that the author->ready
        // gate now rejects carries the SAME reason as `task_check`/`ready-pool-check` in `warnings`.
        // The task object and the success path are unchanged; this is an additive reading.
        const gate = task ? store.check(id) : null;
        const warnings: string[] = [];
        if (isCreate) {
          // The carrier row is written for EVERY create (an empty `nearest` is the honest "nothing
          // close" reading); the WARNING only when the matcher actually named a neighbour.
          const workspaceRoot = resolveGitRoot(tasksDir) ?? path.dirname(tasksDir);
          appendTaskCreateDedup(workspaceRoot, {
            ts: new Date().toISOString(),
            id,
            created: true,
            nearest: nearest.map(({ id: nearestId, score }) => ({ id: nearestId, score })),
          });
          if (nearest.length > 0) {
            warnings.push(
              `task-create-dedup: ${nearest.length} nearest existing task(s) — ` +
                `${nearest
                  .map((m) => `${m.id} (score ${m.score.toFixed(3)}; ${m.reason})`)
                  .join(", ")} — warning only, this create is NOT blocked`,
            );
          }
        }
        if (
          gate &&
          gate.gate === "author->ready" &&
          gate.ok === false &&
          typeof gate.reason === "string" &&
          gate.reason.startsWith("self-touch-missing-c8")
        ) {
          warnings.push(gate.reason);
        }
        const structuredContent = warnings.length > 0 ? { task, warnings } : { task };
        const textPayload = warnings.length > 0 ? { task, warnings } : task;
        return {
          content: [{ type: "text", text: JSON.stringify(textPayload, null, 2) }],
          structuredContent,
        };
      } catch (err) {
        if (err && err.name === "ConflictError") {
          return {
            content: [{ type: "text", text: `CAS conflict: ${err.message}` }],
            structuredContent: {
              error: "ConflictError",
              message: err.message,
              id: err.id,
              expectedStatus: err.expectedStatus,
              actualStatus: err.actualStatus,
            },
            isError: true,
          };
        }
        throw err;
      }
    }
  );

  // task_delete — data.write (gap-abi-missing-commit-delete-dependson-primitives): the ABI verb the
  // native Provider was missing. Unlinks the task file + branch-aware commit (same primitive as
  // task_write). Fail-closed: a not-found id returns isError:true, never a silent no-op.
  server.registerTool(
    "task_delete",
    {
      description: "Delete one task by id from the native Provider's task store (unlink + branch-aware commit). Fails closed (isError) on a non-existent id.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      const result = store.delete(id);
      if (!result.ok) {
        return {
          isError: true,
          content: [{ type: "text", text: result.reason === "missing" ? `no such task: ${id}` : result.reason }],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    }
  );

  // task_check — gate (optional capability; native provides it, design §6).
  server.registerTool(
    "task_check",
    {
      description: "Assert the ready/done gates for one task (design §3): author->ready or execute->done.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      const result = store.check(id);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    }
  );

  // ── ADR tools (separate object kind — decision lifecycle, not task lifecycle) ──
  // adr_list — data.read
  server.registerTool(
    "adr_list",
    {
      description: "List ADRs (Architecture Decision Records) in the native store, optionally filtered by status/tag.",
      inputSchema: { status: z.string().optional(), tag: z.string().optional() },
    },
    async ({ status, tag }) => {
      const adrs = adrStore.list({ status, tag });
      return {
        content: [{ type: "text", text: JSON.stringify(adrs, null, 2) }],
        structuredContent: { adrs },
      };
    }
  );

  // adr_get — data.read
  server.registerTool(
    "adr_get",
    {
      description: "Get one ADR by id (ADR-NNN) from the native store.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      let adr = null;
      try {
        adr = adrStore.get(id);
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err.message }] };
      }
      if (!adr) return { isError: true, content: [{ type: "text", text: `no such ADR: ${id}` }] };
      return {
        content: [{ type: "text", text: JSON.stringify(adr, null, 2) }],
        structuredContent: { adr },
      };
    }
  );

  // adr_write — data.write. Status is the DECISION lifecycle (never "done").
  server.registerTool(
    "adr_write",
    {
      description: "Write/patch one ADR (frontmatter + body) in the native store. status ∈ proposed|accepted|superseded|deprecated|rejected.",
      inputSchema: {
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
    async ({ id, superseded_by, ...rest }) => {
      try {
        const adr = adrStore.write(id, { ...rest, supersededBy: superseded_by });
        return {
          content: [{ type: "text", text: JSON.stringify(adr, null, 2) }],
          structuredContent: { adr },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err.message }] };
      }
    }
  );

  // ── Goal tools (separate object kind — provider-backed storage, SPEC §5.2) ──
  // goal_list — data.read
  server.registerTool(
    "goal_list",
    {
      description: "List goal records (GOAL-NNN + AC-NNN) in the native store, optionally filtered by status/kind/goal. Pass includeEvidence:false to skip the derived evidence/staleness/progress projection (no .quay/gate-events.jsonl scan).",
      inputSchema: { status: z.string().optional(), kind: z.string().optional(), goal: z.string().optional(), includeEvidence: z.boolean().optional() },
    },
    async ({ status, kind, goal, includeEvidence }) => {
      const goals = goalStore.list({ status, kind, goal, includeEvidence });
      return {
        content: [{ type: "text", text: JSON.stringify(goals, null, 2) }],
        structuredContent: { goals },
      };
    }
  );

  // goal_get — data.read
  server.registerTool(
    "goal_get",
    {
      description: "Get one goal record by id (GOAL-NNN or AC-NNN) from the native store.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      let goal = null;
      try {
        goal = goalStore.get(id);
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err.message }] };
      }
      if (!goal) return { isError: true, content: [{ type: "text", text: `no such goal: ${id}` }] };
      return {
        content: [{ type: "text", text: JSON.stringify(goal, null, 2) }],
        structuredContent: { goal },
      };
    }
  );

  // goal_write — data.write. I1′ (hard cap) is enforced by the provider's write
  // path (SPEC §5.2: the invariant lives in the provider so a future provider
  // cannot bypass it). `origin` is required; AC records must declare `goal:`.
  server.registerTool(
    "goal_write",
    {
      description: "Write/patch one goal record (GOAL-NNN or AC-NNN) in the native store. status ∈ draft|active|achieved|superseded|retired|needs-human. Completeness is kind-split: a GOAL record requires a non-empty `body` (≥40 non-whitespace chars — background / scope & non-goals / exit conditions; `origin` is only a provenance citation, never the body) plus `origin`; an AC record requires `criterion` + `expect` + `goal: GOAL-NNN` (its content lives in those fields, `body` optional) plus `origin`. Empty `origin` writes nothing. Activating past the active-GOAL cap (default 3) is rejected unless the same call disposes an active goal.",
      inputSchema: {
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
        // The record's OWN acceptance deadline (ms) — the top rung of the goal gate's deadline ladder.
        // Declared on BOTH MCP faces (this one and Core's aggregator) because zod STRIPS unknown keys:
        // a field declared on only one of them disappears on the other route, silently
        // (tasks/gap-ac908-postmerge-criterion-stale-carrier-and-deadline AC1(d)).
        timeoutMs: z.number().int().positive().optional(),
      },
    },
    async ({ id, superseded_by, disposeOld, ...rest }) => {
      try {
        const goal = goalStore.write(id, { ...rest, supersededBy: superseded_by, disposeOld: disposeOld as { id: string; to: "achieved" | "superseded" } | undefined });
        return {
          content: [{ type: "text", text: JSON.stringify(goal, null, 2) }],
          structuredContent: { goal },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err.message }] };
      }
    }
  );

  // goal_gate — run the record's `criterion` via Core's acceptance runner and
  // return the verdict. Empty criterion fails closed (never a silent PASS).
  server.registerTool(
    "goal_gate",
    {
      description: "Run one goal record's `criterion` via the acceptance runner and return the verdict (empty criterion fails closed).",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      let goal = null;
      try {
        goal = goalStore.get(id);
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err.message }] };
      }
      if (!goal) return { isError: true, content: [{ type: "text", text: `no such goal: ${id}` }] };
      const criterion = (goal as unknown as Record<string, unknown>).criterion;
      // The criterion cwd (the workspace root) — the SAME path names the gate event's evaluation
      // root, so a reader can tell WHICH tree this verdict was obtained on (SPEC §7 辛).
      const evalRoot = path.dirname(resolvedGoalDir);
      let verdict: string;
      let reason: string;
      let cause: string | null = null;
      // THE COST CLOCK — started before the verdict is produced, so EVERY branch below (run,
      // fail-closed empty criterion) yields a measured `payload.durationMs` on the ledger event
      // (gap-meta-gate-event-payload). ⛔ This entry point is a real writer of `gate:"goal"` events
      // (actor `goal-mcp`, 34 of them in this workspace's ledger), so omitting the field here would
      // have left AC-1050's calibration satisfiable on the CLI path and unsatisfiable on this one
      // (hard rule 5b: the cluster, not the reported site).
      // ⛔ Monotonic + sub-ms: `Date.now()` rounds a sub-millisecond evaluation to 0, which a reader
      // cannot distinguish from "measured, and it was free".
      const verdictStartedMs = performance.now();
      if (typeof criterion !== "string" || criterion.trim() === "") {
        verdict = "fail";
        reason = `${id} has no criterion defined (fail-closed — an unenforceable AC must never silently pass)`;
      } else {
        // ⛔ The ONE mapping, shared with `quay goal gate` and the sweep
        // (gap-goal-gate-verdict-single-mapping-not-evaluated). Before it, this entry recorded a
        // criterion that TIMED OUT, failed to spawn, or could not be run at all (exit 126/127) as
        // `fail` — i.e. asserted "this criterion is false" about one that never stated anything
        // (hard rule 3b).
        // The deadline comes from the RECORD's `timeoutMs` (or QUAY_ACCEPTANCE_TIMEOUT_MS), ⛔ not a
        // hard-wired 60000: a `timeoutMs` on the record was previously unreadable on this path, and
        // the timeout reason named a gates.yml key the goal path never consults.
        const t = resolveAcceptanceTimeout((goal as unknown as { timeoutMs?: unknown }).timeoutMs);
        const result = runAcceptance({
          command: criterion,
          cwd: evalRoot,
          timeoutMs: t.timeoutMs,
          timeoutKnob: timeoutKnobHint(t),
        });
        const v = verdictFromAcceptance(result);
        verdict = v.verdict;
        reason = v.reason;
        cause = v.cause;
      }
      // The ledger is the DURABLE record of the verdict — the same carrier `quay goal gate` appends
      // to (same derivation `<workspaceRoot>/.quay/gate-events.jsonl`, same `gate:"goal"` shape, same
      // `payload.cause`). ⛔ Without this the MCP entry point's verdict existed only in a transient
      // tool response: a criterion that could not be evaluated left NO evidence, while the CLI
      // entry point for the same criterion did (hard rule 5b — the cluster, not the reported site).
      // The measured cost of the verdict above — the criterion's run, or the fail-closed answer's own
      // (sub-millisecond) cost. Same field, same meaning as `quay goal gate` and the frozen rotation.
      const durationMs = performance.now() - verdictStartedMs;
      const timestamp = new Date().toISOString();
      appendGateEvent(path.join(evalRoot, ".quay", "gate-events.jsonl"), {
        id: randomUUID(),
        item_id: id,
        pipeline_id: id,
        gate: "goal",
        actor: "goal-mcp",
        verdict,
        timestamp,
        // `evaluationRoot`/`treeSha` name WHICH tree this verdict was obtained on (SPEC §7 辛) — the
        // same cwd the criterion ran in above, so the preview worktree stays distinguishable from the
        // main checkout (硬规则 5b: this is the CLUSTER, not just the `goal gate` CLI site).
        payload: { reason, ...(cause ? { cause } : {}), durationMs, ...evaluationContext(evalRoot) },
      });
      const out = { id, verdict, cause, reason, timestamp };
      return {
        content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
        structuredContent: out,
      };
    }
  );

  // ── Meta tools (separate object kind — message SENT TO the meta-driver, answered on the same
  // record; proposed→answered lifecycle, never "done") ──
  // meta_list — data.read
  server.registerTool(
    "meta_list",
    {
      description: "List META records (META-NNN) in the native store, optionally filtered by status. META records are a separate kind from tasks (message→meta-driver lifecycle: proposed→answered).",
      inputSchema: { status: z.string().optional() },
    },
    async ({ status }) => {
      const metas = metaStore.list({ status });
      return {
        content: [{ type: "text", text: JSON.stringify(metas, null, 2) }],
        structuredContent: { metas },
      };
    }
  );

  // meta_get — data.read
  server.registerTool(
    "meta_get",
    {
      description: "Get one META record by id (META-NNN) from the native store.",
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      let meta = null;
      try {
        meta = metaStore.get(id);
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err.message }] };
      }
      if (!meta) return { isError: true, content: [{ type: "text", text: `no such META: ${id}` }] };
      return {
        content: [{ type: "text", text: JSON.stringify(meta, null, 2) }],
        structuredContent: { meta },
      };
    }
  );

  // meta_write — data.write. status ∈ proposed|answered (never "done"); `handler` defaults to
  // "meta-driver" (the only kind semi-processed by a driver's semantics).
  server.registerTool(
    "meta_write",
    {
      description: "Write/patch one META record (META-NNN) in the native store. status ∈ proposed|answered; `handler` defaults to meta-driver; `reply` embeds the meta-driver's answer on the same record.",
      inputSchema: {
        id: z.string(),
        title: z.string().optional(),
        status: z.string().optional(),
        handler: z.string().optional(),
        reply: z.string().optional(),
        body: z.string().optional(),
      },
    },
    async ({ id, ...rest }) => {
      try {
        const meta = metaStore.write(id, rest);
        return {
          content: [{ type: "text", text: JSON.stringify(meta, null, 2) }],
          structuredContent: { meta },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err.message }] };
      }
    }
  );

  // Connect + stdin-EOF shutdown live in the ONE shared bootstrap (also used by Core,
  // quay-github and quay-backlog) so no Provider can silently drift out of it.
  await connectStdioServer(server);
  // Server now runs until stdin closes; log to stderr (stdout is the MCP channel).
  console.error(`quay-native mcp: serving tasks from ${tasksDir}, ADRs from ${resolvedAdrDir}, meta from ${resolvedMetaDir}`);
}
