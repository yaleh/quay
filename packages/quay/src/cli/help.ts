// cli/help.ts — structured help text for the Core CLI (moved verbatim from
// packages/quay/bin/quay.ts by gap-cli-import-command-migration-into-src).
// QX-005 (experiment 4, iteration 1): structured help text for --help / -h.
// Previously `quay --help` fell through to the generic usage error on stderr
// (UQ-001) and `quay task --help` / `quay task list --help` likewise showed
// nothing useful (UQ-002). This closes both gaps.
//
// QX-007 (experiment 4, iteration 1): `quay serve --help` and
// `quay action --help` previously exited 0 with no output (UQ-010). Fixed by
// adding a fallback stub for unrecognised subcommand names so callers always
// get at least minimal guidance.
//
// gap-driver-cli-help-hides-four-of-six-kinds: the `driver` block below DERIVES its verb/kind
// spellings from ../driver-vocab.ts's VERBS/KINDS (`${…join("|")}`) — ⛔ 不再手抄。这是用户与 agent
// 唯一看得到的那份驱动帮助（`quay driver --help` 由 bin/quay.ts 路由到这里，⛔ 不是 cli/driver.ts
// 里那份同名内联文本），修前它只列 2 个 kind 而真源有 6 个 ⇒ outer/quality/meta/goal 四个已实现的
// kind 在产品表层等于不存在。

import { ALL_SERVICE_NAMES, KINDS, LIVE_STATE_PHASES, LIVE_STATE_STALE_MS, VERBS } from "../driver-vocab.ts";
// The task-status-event actor-kind vocabulary the `task log` contract below prints. DERIVED, not
// re-typed — same rule as VERBS/KINDS above (⛔ this file must never become a second definition point
// for a vocabulary). The kernel module is a LEAF (node builtins only), so importing it costs the
// per-spawn floor nothing the way cli/shared.ts's provider machinery would.
import { TASK_STATUS_EVENT_ACTOR_KINDS } from "../domain/task-transition.ts";
// The web binding's ONE fallback (a leaf module, zero closure deps). Interpolated rather than
// re-typed: the help text is a DERIVED surface, so the default it prints is the same value the
// resolver uses — the two cannot drift (gap-serve-binding-defaults-three-copies-to-one-definition-point AC8).
import { SERVE_BINDING_FALLBACK } from "../serve/view/serve-binding.ts";
// The named `## Touches` rules (task gap-touches-parser-a-self-describing). The grammar section
// below is RENDERED from these tables — ⛔ never re-typed here (a hand-written second copy of a
// vocabulary is the drift shape this file's own header forbids for VERBS/KINDS/ACTOR_KINDS). The
// kernel leaf has zero imports, so this costs the per-spawn floor nothing.
import { TOUCHES_PROBLEM_CODES, TOUCHES_READING_CODES, TOUCHES_JUDGEMENT_CODES } from "../domain/touches-annotation.ts";

// ── the product-layer single naming point for the shipped init upgrade entry ─────────────────────
// (gap-quay-init-sh-no-single-naming-point; same shape as `RESOURCE_GATE_REL` + `scriptBasename` in
// observation.ts — ONE naming point PER LAYER.)
//
// The name used to be written out in FOUR independent product-layer places: two prose sites here
// (this file's init help) plus two byte-identical duplicates in cli/init.ts's own handler help. The
// duplicated sentences agreed only because nobody had edited one of them yet — the "one entity, N
// naming points" shape (硬规则 5b): a name spelled twice drifts, and the stale half keeps being
// shown/used. Now the name is written ONCE (below) and every prose surface derives it.
// ⛔ RE-POINTED (gap-quay-init-sh-becomes-a-shim-over-bin-quay-init-and-callers-switch): this names
// the SHIPPED upgrade entry — the thing a real user runs and that `/quay:init` drives — and that is
// now the CLI entry point. `plugin/scripts/quay-init.sh` still exists for one release, but it is a
// ≤40-line shim over THIS entry, so naming the shim here would advertise a front for a mechanism
// whose real home the help text is supposed to point at.
export const QUAY_INIT_REL = "plugin/bin/quay";

/** The version `quay driver log --since` first shipped in (gap-driver-log-since-and-tail-read AC5).
 *  ONE definition point: this file's driver help prints it, and cli/driver.ts's own inline usage
 *  interpolates the same constant (⛔ the version is never re-typed — 硬规则 5b). `--limit` shipped in
 *  0.22.0; `--since` and the bounded tail read in the version below. */
export const DRIVER_LOG_SINCE_FIRST_SHIPPED = "0.24.0-dev";

/** `quay init --help`, how the DOC-ONLY work branch's NAME is resolved. Shared VERBATIM by this
 *  file and `cli/init.ts` (both render it; the two copies used to be byte-identical duplicates).
 *
 *  ⛔ This says RESOLUTION ORDER, not "no default": since
 *  gap-init-pending-branch-model-invisible-and-branch-model-only-ignores-config the CLI resolves
 *  `loop.doc_branch` itself on BOTH entries — `--branch-model-only` used to pass the raw flag (empty
 *  when absent) while the full init resolved the config, so one command answered its own question two
 *  ways. `resolveDocBranchName` is the ONE spelling of that chain (the `author` convention
 *  included), and `plugin/bin/quay` delegates to this same CLI. */
export const INIT_DOC_BRANCH_NAME_RESOLUTION_PROSE =
  `The NAME is resolved the same way on every entry: --doc-branch-name, then\n` +
  `               the target's loop.doc_branch (.quay/config.yml), then the doc-branch naming\n` +
  `               convention — one resolver, so \`--branch-model-only\` and a full init land on the\n` +
  `               same branch. The shipped ${QUAY_INIT_REL} entry delegates to this CLI.`;

/** `quay init --help`, the `--branch-model-only` description. Shared VERBATIM by this file and
 *  `cli/init.ts` (same duplication as the constant above). */
export const INIT_BRANCH_MODEL_ONLY_PROSE =
  `Use --branch-model-only when the project is already initialized and you only\n` +
  `  need the branch model established (the shipped ${QUAY_INIT_REL}\n` +
  `  upgrade entry calls this): it never rewrites config, so an existing project's\n` +
  `  gates: / loop: / routines: survive, and it also establishes the doc-only work\n` +
  `  branch from the name resolved above.`;

/** The `Touches grammar` section of `quay task create --help`, DERIVED from the kernel's rule
 *  tables (`packages/quay/src/domain/touches-annotation.ts`) — one line per code, `code [problem|
 *  reading|judgement]  rule <id> — <meaning>`. `diagnoseTouches` (plugin/scripts/touches-parser.ts)
 *  emits exactly the problem/reading codes, so an agent that sees a code in a diagnostic can look it
 *  up here, and a code added to a table appears here without anyone editing this file (⛔ the list is
 *  never copied: a second hand-written copy is what the header's VERBS/KINDS note forbids).
 *
 *  The JUDGEMENT table (task gap-touches-judgement-codes-author-surface) is the answer to the DSI
 *  triage's Q2 ("what happens if I write `src/*` in Touches?"). Before it, `touches-overbroad` was
 *  emitted only by `task-schema-check` / `prepare-admission-check` and `touches-multi-path-bullet`
 *  only appeared as a promotion-rejection reason, so neither was nameable from any author-facing
 *  surface. They are NOT parser diagnostics — the parser read the declaration fine and the
 *  declaration is still BAD — hence their own `[judgement]` kind and their own kernel table. */
export function touchesGrammarLines() {
  const rows = [
    ...TOUCHES_PROBLEM_CODES.map((r) => ({ ...r, kind: "problem" })),
    ...TOUCHES_READING_CODES.map((r) => ({ ...r, kind: "reading" })),
    ...TOUCHES_JUDGEMENT_CODES.map((r) => ({ ...r, kind: "judgement" })),
  ];
  const width = Math.max(...rows.map((r) => r.code.length));
  return [
    "Touches grammar — the `## Touches` declaration (a bullet list of path/glob entries):",
    "  Each bullet is a path or glob. A trailing annotation is NOT part of the path: full-width",
    "  （…） or half-width (…), each spelling stripped to a fixed point (rule s3-7). A trailing",
    "  ASCII (new) / (delete) / (deleted) is instead a STRUCTURAL TAG — it exempts the entry from",
    "  the exists-on-disk check (rule sa5b-4). Exactly ONE heading of the body is the declaration:",
    "  an exact `Touches` first, else the highest-level heading starting with the word Touches,",
    "  earliest among ties (rule sa5b-3). The rules are NAMED; these are the codes that report",
    "  them, rendered from the kernel's rule tables (this help carries no second copy of the list).",
    "  A [problem]/[reading] code is about the PARSER; a [judgement] code is about a declaration it",
    "  read successfully and still rejects at the todo→ready promotion gate:",
    ...rows.map((r) => `    ${r.code.padEnd(width)}  [${r.kind}]  rule ${r.rule} — ${r.meaning}`),
  ].join("\n");
}

export function printHelp(sub) {
  if (!sub || sub === "task") {
    process.stdout.write(`quay — task management for AI-assisted development

Usage:
  quay --version | -V
  quay init [--dry-run] [--json] [--project <name>] [--root <path>]   (scaffold an EMPTY task store; the loop install is the /quay:init skill, NOT this command)
  quay task list [--status <status>] [--label <label>] [--prefix <prefix>] [--sort id|status|updated] [--search <query>] [--page-size <n>] [--root <path>] [--json|--format json] [--no-body]
  quay task view <task-id> [--json]
  quay task create <task-id> --title <title> [--body <text>|--body-file <path>] [--status <status>] [--labels <a,b>] [--parent <id>] [--children <a,b>] [--depends-on <a,b>] [--goal-ac <AC-NNN>] [--extra <json>] [--json]
  quay task edit <task-id> [--title <title>] [--status <status>] [--body <text>|--body-file <path>] [--labels <a,b>] [--extra <json>] [--parent <id>] [--children <a,b>] [--depends-on <a,b>] [--goal-ac <AC-NNN>] [--expect-status <status>] [--acceptance <cmd>] [--append-notes <text>] [--enforce-gate] [--json]
  quay task check <task-id> [--json]
  quay task log [--since <ISO8601|cursor>] [--until <ISO8601>] [--limit <n≤500>] [--json] [--root <path>]
  quay task trace <task-id> [--json] [--root <path>]
  quay adr list [--status <status>] [--tag <tag>] [--json] [--root <path>]
  quay adr view <id> [--json] [--root <path>]
  quay adr new <id> --title <title> [--status <status>] [--body <text>|--body-file <path>] [--json] [--root <path>]
  quay adr accept|deprecate|reject <id> [--json] [--root <path>]
  quay adr supersede <id> --by <newId> [--json] [--root <path>]
  quay goal list [--status <status>] [--kind <kind>] [--goal <goal-id>] [--no-evidence] [--no-body [--with-status-log]] [--since <ISO8601|epoch-ms>] [--json] [--root <path>]
  quay goal log [--since <ISO8601|epoch-ms>] [--json] [--root <path>]
  quay goal show <id> [--json] [--root <path>]
  quay goal write <id> --origin <text> [--title <title>] [--status <status>] [--goal <goal-id>] [--criterion <cmd>] [--timeout-ms <ms>] [--json] [--root <path>]
  quay goal gate <id> [--dry-run] [--json] [--root <path>]
  quay goal check [--staleness|--achieved-failing|--stale-pass [--sweep]|--reverify-scope] [--json] [--root <path>]
  quay goal batch --json '<array>' [--root <path>]
  quay goal preview <GOAL-NNN> start|stop|status [--port <n>] [--host <h>] [--root <path>] [--json]
  quay meta list [--status <status>] [--json] [--root <path>]
  quay meta show <id> [--json] [--root <path>]
  quay meta write <id> --title <title> [--status <status>] [--handler <handler>] [--reply <text>] [--body <text>|--body-file <path>] [--json] [--root <path>]
  quay meta reply <id> --reply <text> [--json] [--root <path>]
  quay action list <task-id> [--json]
  quay action run <task-id> <action-id> [--json]
  quay gate <task-id> [--gate <name>] [--cwd <dir>] [--timeout <ms>] [--dry-run]
  quay gate --list [--verbose|-v] [--json]
  quay gate-log <task-id> [--gate <name>] [--json] [--file <log-path>]
  quay complete <task-id> [--file <log-path>] [--cwd <dir>] [--timeout <ms>]
  quay adjudicate <task-id> [--file <log-path>]
  quay promote <task-id> [--expected-status <status>] [--file <log-path>] [--cwd <dir>] [--timeout <ms>]
  quay retreat <task-id> --reason <reason> [--file <log-path>]
  quay run [--once] [--file <log-path>] [--cwd <dir>] [--timeout <ms>]
  quay migrate --from <providerId> --to <providerId> [--json]
  quay provider switch <name> [--json] [--root <path>]
  quay config validate [--json|--format json] [--check-files] [--root <path>]
  quay serve [--port <port>] [--host <host>]        (--host default ${SERVE_BINDING_FALLBACK.host}; --port default ${SERVE_BINDING_FALLBACK.port} = kernel-assigned; .quay/config.yml \`serve:\` overrides)
  quay server start [--only <svc,...>] [--without <svc,...>] [--port <port>] [--host <host>] [--json] [--root <path>]
  quay server add <svc,...> [--json] [--root <path>]
  quay server stop --only <svc,...> [--json] [--root <path>]
  quay server restart --only <svc,...> [--json] [--root <path>]
  quay server status [--json] [--root <path>]
  quay mcp
  quay manager start [--dry-run] [--json]
  quay manager arm [--dry-run] [--json] [--verify]
  quay driver <${VERBS.join("|")}> --kind <${KINDS.join("|")}> [--root <path>]
  quay lanes [--json] [--window-hours <n>] [--root <path>]
  quay live-state [--json] [--stale-ms <n>] [--root <path>]   (first shipped in 0.23.0)
  quay suite [--json] [--limit <n>] [--since <ISO8601>] [--root <path>]   (first shipped in 0.24.0-dev)
  quay report plan [--json] [--model <namespace>] [--summary] [--rebuild] [--root <path>] [--answer-protocol v4|compact]
  quay report run [--root <path>] [--provider <id>] [--model <ns>] [--prompt-schema <id>]
                  [--context-tokens N] [--output-reserve-tokens N] [--detach] [--json]
                  [--no-model-synthesis] [--model-timeout-ms N] [--model-max-wall-ms N]
                  [--model-concurrency N] [--model-retries N] [--model-max-turns N]
                  [--answer-protocol v4|compact]
  quay report status [--run <runId>] [--json] [--root <path>]
  quay report cancel [--run <runId>] [--reason <text>] [--json] [--root <path>]
  quay report show [--run <runId>] [--json] [--root <path>]
  quay report latest [--json] [--root <path>]
  quay report validate [--run <runId>] [--json] [--root <path>]
  quay report preview [--warmup-run <id>] [--workspace <name|path>] [--list] [--show]
                      [--revision <id>] [--no-write] [--root <path>] [--json]
  quay report capabilities [--kind <analysis-kind>] [--json] [--surface]
  quay report query --kind domain-history --query <query-kind> [--run <runId>] [--filter <k>=<v>]
                    [--order source|key] [--page-size <n>] [--cursor <token>] [--all] [--json]
  quay report evidence --kind domain-history --evidence <id> [--run <runId>] [--json]
  quay semantic warmup <plan|start|status|pause|resume|cancel> [--root <path>] [--batch-size <n>] [--max-concurrency <n>] [--transport <claude-code|http-anthropic>] [--json]
  quay semantic warmup projects <plan|start|status|pause|resume|cancel> --manifest <path> [--root <path>] [--json]

Options for task list:
  --status <status>   Filter by status (todo, ready, done, needs-human, superseded)
  --label <label>     Filter by label (repeatable: --label A --label B for AND-filter)
  --prefix <prefix>   Filter by task id prefix (e.g. QX for QX-* tasks)
  --sort id|status|updated  Sort by id, status, or last-updated time (default: insertion order)
  --search <query>    Filter by title/body content (case-insensitive)
  --page-size <n>     Limit output to the first <n> tasks (must be a positive integer)
  --root <path>       Scope the workspace to <path>: resolve .quay/config.yml from
                      <path> (not the process cwd). Fails closed when <path> has no
                      config (no silent cwd fallback). Workspace-scoped commands
                      (task/adr/action/gate/gate-log/complete/adjudicate/promote/
                      retreat/run/migrate/config validate) all accept --root.
  --json              Output as JSON
  --format json       Alias for --json (any other --format value is a usage error)
  --no-body           With --json: emit the complete task array (full count, no
                      page/slice) using the frontmatter-only projection — each
                      task keeps id/status/role/title/updatedAt but carries no
                      body field, so a caller that only counts or summarises
                      statuses does not pay for reading every body. Ignored
                      without --json (the table view already reads no bodies).

Options for task create:
  --title <title>      Title for the new task (REQUIRED — hard usage error, no provider call, if missing or empty)
  --body <text>        Initial body text (mutually exclusive with --body-file)
  --body-file <path>   Read initial body from a file ("-" for stdin; mutually exclusive with --body)
  --status <status>    Initial status (todo, ready, done, needs-human, superseded)
  --labels <a,b>       Comma-separated initial labels
  --parent <id>        Parent task id
  --children <a,b>     Comma-separated child task ids
  --depends-on <a,b>   Comma-separated prerequisite task ids (top-level depends_on)
  --goal-ac <AC-NNN>   Owning goal AC id (top-level goal_ac)
  --extra <json>       Extra metadata as a JSON object string
  --json                Output the created task as JSON

${touchesGrammarLines()}

Options for task edit:
  --title <title>       New title (see note below: required and non-empty if <task-id> does not yet exist)
  --status <status>     New status (todo, ready, done, needs-human, superseded)
  --body <text>         Replace body with this text (mutually exclusive with --body-file)
  --body-file <path>    Replace body with file contents ("-" for stdin; mutually exclusive with --body)
  --labels <a,b>        Comma-separated labels (replaces existing labels)
  --extra <json>        Extra metadata as a JSON object string (merged into existing extra)
  --parent <id>         New parent task id
  --children <a,b>      Comma-separated child task ids (replaces existing children)
  --depends-on <a,b>    Comma-separated prerequisite task ids (top-level depends_on; replaces existing)
  --goal-ac <AC-NNN>    Owning goal AC id (top-level goal_ac)
  --expect-status <status>  Compare-and-swap: fail if the task's current status is not this value
  --acceptance <cmd>        Set the runnable acceptance meter (stored in extra.acceptance; run by
                            'quay gate <id>', the default gate). Repeatable: multiple values are
                            joined with ' && '. Merged into existing extra without clobbering.
  --append-notes <text>     Append text to the existing body (read-then-write convenience)
  --enforce-gate         Opt-in: when a --status change is present, run the same gate check
                          'task check' performs BEFORE writing; refuses (exit 1, no write) if the
                          gate fails, printing the gate's reason. Without this flag (the default),
                          status transitions are UNGUARDED — no gate check is performed, matching
                          today's behavior — analogous to 'git commit --no-verify': a deliberate
                          low-level write path that does not enforce process gates unless asked to.
                          A no-op guard-check if --status is not also given (e.g. --labels alone).
  --json                 Output the edited task as JSON
  (at least one of the above patch-producing flags, or --append-notes, is required)
  Note: editing a task id that does NOT currently exist requires a non-empty --title (this is an
  upsert-as-create; a missing or empty --title is refused with a usage error instead of silently
  creating a titleless or empty-titled task — use 'quay task create' for a dedicated create path
  instead).

task log / task trace — the READ surface over the task-status transition carrier
(gap-quay-task-log-trace-read-surface; the WRITE side is the kernel's appendTaskStatusEvent):
  task log [--since <ISO8601|cursor>] [--until <ISO8601>] [--limit <n≤500>] [--json] [--root <path>]
                    Print a PAGE of the transition carrier <root>/.quay/task-status-events.jsonl,
                    oldest first. Read-only and zero model calls: it never writes a carrier and never
                    creates the epoch sidecar it reads. Exit 0 = a real reading (including an empty
                    page); 1 = usage error or no workspace.
  task trace <task-id> [--json] [--root <path>]
                    One task's transitions (same order) plus its CURRENT status, read through the
                    Provider ABI (the provider is the authority on a status — never the last carrier
                    event, which is exactly the quantity the coverage block warns may be incomplete).
                    Exit 0 = read; 1 = usage/no workspace; 3 = NO SUCH TASK — deliberately distinct
                    from 0, so "this task does not exist" can never read as "a task with no
                    transitions".

The published CONTRACT (task log --json; task trace --json is the same document minus
transitions/nextCursor/tailCursor/complete/rebase, plus its own taskId/status):
  {
    "transitions": [ { "order": 0, "schema": "v1", "seq": 0, "eventId": "<sha256[0:32]>",
                       "carrierEpoch": "<epoch>", "taskId": "<id>", "from": "todo", "to": "ready",
                       "kind": "promote", "at": "<ISO>", "recordedAt": "<ISO>",
                       "actor": { "kind": "${TASK_STATUS_EVENT_ACTOR_KINDS.join("|")}", "id": "<entry point>" },
                       "cause": { "runId?": "…", "dispatchId?": "…", "sessionId?": "…", "correlationId?": "…" },
                       "evidence": { "commit": "<sha|null>", "statusBlobSha": "<sha>", "commitAbsentReason?": "…" },
                       "reason": "…",
                       "source": "task-status-events|git", "inferred": false, "commit": "<sha|null>" } ],
    "nextCursor": { "v": 1, "carrierEpoch": "<epoch>", "seq": 3 },
    "tailCursor": { "v": 1, "carrierEpoch": "<epoch>", "seq": <last carrier position> },
    "complete": false,
    "coverage": { "carrier": { "path": "…", "exists": true, "epoch": "…", "lines": 0, "v0": 0, "v1": 0, "corrupt": 0 },
                  "writerClasses": [ { "id": "<class>", "wired": true, "inScope": true, "callSites": ["…"], "reason": "…" } ],
                  "unwiredInScope": [ "<class>" ],
                  "reconcile": { "ref": "develop", "watermark": { "commit": "<sha>", "at": "<ISO>" },
                                 "newestWrittenAt": "<ISO|null>", "state": "current|lagging|not-run|not-evaluated",
                                 "reason": "…" },
                  "reasons": [ "…" ] },
    "generatedAt": "<ISO>", "rebase": false, "rebaseReason": null
  }

  order       The CARRIER POSITION (0-based line index) and the sort key. On an append-only carrier a
              v1 record's position equals its \`seq\`; a v0 record has no \`seq\` at all (null) but still
              has exactly one position.
  source      "task-status-events" for an event a LIVE writer appended; "git" with inferred:true for
              one the reconcile pass derived from a commit's status-line diff. ⛔ A commit SUBJECT is
              never a source — a message is a claim, not a positional reading.
  cursor      OPAQUE: {v, carrierEpoch, seq}. Pass it back verbatim as --since to resume. Delivery is
              AT-LEAST-ONCE: nextCursor.seq names the LAST DELIVERED event and the resume is INCLUSIVE
              of it, so a consumer that crashes between "read a page" and "process it" re-receives
              that one boundary event instead of losing it. DEDUPE BY \`eventId\` — that is the
              documented, and only, dedup key.
  tailCursor  Available since quay 0.23.0 (ADDITIVE — no existing key changed; nextCursor keeps its
              definition and its value). The CARRIER'S TAIL: {v, carrierEpoch, seq}, where seq is the
              CARRIER POSITION of the carrier's LAST event (equal to that transition's \`order\`),
              computed from EVERY transition and ⛔ INDEPENDENT of \`--since\` / \`--until\` / \`--limit\`
              — so it is present even when the page is EMPTY, which is exactly the reading nextCursor
              cannot give. This is the token an external consumer takes after ONE full
              \`task list --json --no-body\` baseline and then passes back verbatim as --since for every
              increment: "what changed since my baseline" never depends on guessing a time window, and
              nextCursor is never overloaded to mean a position at which nothing was delivered.
              THREE STATES, never conflated: (i) the carrier is ABSENT ⇒ null, with
              coverage.carrier.exists false; (ii) the carrier EXISTS with zero events ⇒ {seq: 0} — the
              position the first event will occupy (⛔ never null); (iii) the carrier EXISTS but no line
              is readable ⇒ null, with coverage.carrier.corrupt > 0 named in coverage.reasons. ⛔ A
              fabricated seq:0 for (i) or (iii) is the defect this field exists to prevent.
              The resume is INCLUSIVE, so the FIRST increment read re-delivers the boundary event
              (order === seq) — dedupe by \`eventId\`, exactly as with nextCursor.
  rebase      true iff the supplied cursor's carrierEpoch does not match the carrier's current epoch
              (a rotation, or the first v1 append onto a legacy v0-only carrier, whose epoch literal is
              "pre-epoch"). The read then REPLAYS FROM THE BEGINNING of the current epoch and says so
              in rebaseReason — ⛔ never a silent skip.
  coverage    ENUMERATED, not boolean: which writer classes are wired (declared in the kernel and kept
              in sync with the real call sites by a test), which are NOT (with the reason), the
              carrier's epoch and line census, and the reconcile watermark. complete:true requires ALL
              of: the page reached the end of what it was reading, every IN-SCOPE writer class is
              wired, and reconcile is current. Otherwise false, with every unmet condition named in
              coverage.reasons — so "nothing happened" and "this class of change is invisible here"
              are never the same reading.

  RETENTION: the carrier is APPEND-ONLY — no truncation in v1. Any future rotation must bump
  \`carrierEpoch\` and keep the old file readable, which is exactly what turns a consumer's stale cursor
  into a reported \`rebase\` instead of a silent gap. The HELP contract above is the pin a cross-project
  consumer (e.g. ClaudeCodeUI's \`changes\` feed) can accept against; it is not a second implementation
  of the read — the shape is produced by packages/quay/src/cli/task-log.ts.

Gate engine commands (QENG-1/2) — evaluate a named check and append an immutable GateEvent:
  gate <task-id>    Run a named gate check against <task-id> (default gate: acceptance — runs
                    task.extra.acceptance as a shell command, fail-closed if unset). Exit 0 = PASS,
                    1 = FAIL. Appends a GateEvent to the log (see gate-log).
  gate --list       List every registered gate name (no task id required).
                    --verbose, -v     Show NAME, SOURCE, TYPE, DETAIL columns + diagnostics (DIR-104).
                    --json            Output as JSON (gates array + diagnostics array). Takes
                                      precedence over --verbose when both are present.
  gate-log <task-id>  Print the GateEvent history for <task-id> (human-readable by default).
  --gate <name>     Select a non-default named gate for 'gate'/'gate-log' (e.g. --gate dod).
  --list            With 'gate' (no task id): list registered gate names instead of running one.
  --json            With 'gate-log': output the GateEvent array as JSON instead of human-readable
                    text. With 'gate --list': output gate listing as JSON (DIR-104).
  --file <log-path>  Override the GateEvent log path for 'gate-log' (default
                    <workspaceRoot>/.quay/gate-events.jsonl).
  --cwd <dir>       DIR-046: run the acceptance command IN <dir> instead of the workspace root
                    (e.g. gate a milestone worktree BEFORE merge, not the main repo). Wins over
                    both the workspaceRoot default AND a pre-set QUAY_ACCEPTANCE_CWD env var.
                    Also honored by 'complete'/'promote'/'run'. A per-gate 'cwd' field in the
                    workspace's gates config (DIR-120: .quay/config.yml's own 'gates:' section
                    for a migrated workspace, or a legacy .quay/gates.yml — see
                    packages/quay/src/gate/config/loader.ts's own doc comment) is a
                    lower-precedence third option.
  --timeout <ms>    DIR-046: override the acceptance runner's kill deadline in milliseconds
                    (default 60000). Also honored by 'complete'/'promote'/'run', and by
                    'goal gate' (see "quay goal --help" — there it is the only per-invocation
                    knob, since a goal criterion has no per-gate entry to read a 'timeoutMs'
                    from). A per-gate 'timeoutMs' field in that same workspace gates config is a
                    lower-precedence workspace-data alternative — a TIMEOUT failure's reason
                    names both knobs ("raise the gates config's timeoutMs / --timeout").

// Environment contract — when the acceptance gate spawns a command:
  The runner spawns 'sh -c' (a clean shell — no .bashrc/.profile is sourced).
  PATH is inherited from the invoking process, not a fixed system default.
  Override the environment with a per-provider 'acceptance_env' file:
    acceptance_env  DIR-103-C: per-provider config key in .quay/config.yml's provider
                    block — a path to an env file that is dot-sourced before every
                    acceptance command dispatched through that provider. Relative paths
                    resolve against the workspace root. If the configured file does not
                    exist, the runner fails closed BEFORE executing the acceptance
                    command. The QUAY_ACCEPTANCE_ENV env var overrides the config key
                    when pre-set (mirrors the QUAY_ACCEPTANCE_CWD / QUAY_ACCEPTANCE_
                    TIMEOUT_MS explicit-override-wins precedence — a pre-set env var is
                    never clobbered).

  --dry-run         DIR-103-A: execute task.extra.acceptance with the same cwd/timeout/env as a
                    real gate run, print stdout/stderr + exit code, but do NOT append a GateEvent
                    or mutate task status. Short form: -n. Only valid with the default
                    'acceptance' gate (--dry-run --gate dod is a usage error).

Lifecycle commands (QENG-3) — status-writing verbs over the {todo,ready,done,needs-human} phases:
  complete <id>     Precondition status=ready; runs the acceptance gate; on pass writes status=done
                    (exit 0), on fail leaves status unchanged (exit 1). Not-ready → exit 1, no gate/write.
  adjudicate <id>   Independent read-only audit pass; records an audit GateEvent (see gate-log);
                    never writes status; exit 0 always.
  promote <id>      One legal forward step (todo->ready via the dod gate; ready->done via complete).
                    --expected-status <status> names WHICH step you mean: if the task is no longer in
                    that status (another actor advanced it since you read it), the call stops with
                    'already-advanced' — no gate runs, no status write — instead of walking the next
                    edge. Omitted ⇒ read-then-walk (the historical behaviour).
  retreat <id> --reason <r>   One legal backward step (done->ready, ready->todo, needs-human->todo);
                    --reason is required and recorded in the GateEvent. An illegal transition
                    exits nonzero with a message.
  --file <log-path>  Override the GateEvent log path (default <workspaceRoot>/.quay/gate-events.jsonl)

Driver command (QENG-4) — the autonomous loop AS CODE (scan -> gate -> complete):
  run [--once]      Scan the board for actionable 'ready' tasks (status=ready AND a non-empty
                    acceptance meter) and drive each through 'complete'. NO positional id — 'run'
                    scans the board itself, lowest actionable id first (deterministic).
                    --once  Process exactly ONE actionable task then stop (exit 0 always; a meter
                            fail leaves the task ready + records a GateEvent — a driver observation,
                            not an error). No actionable task -> prints "nothing to do", exit 0.
                    (no flag)  Bounded loop until a fixpoint (no actionable tasks left) or the stop
                            sentinel <workspaceRoot>/.quay/.stop (checked at each iteration boundary);
                            both exit 0. Only the runaway safety ceiling (maxIterations) exits 1.

Migration command (DIR-039) — generic ABI provider-to-provider task migration:
  migrate --from <providerId> --to <providerId>
                    Reads EVERY task from the --from provider via the Provider ABI (task_list) and
                    writes each one to the --to provider via the ABI (task_write) — provider-
                    agnostic, works for any pair declared in .quay/config.yml (e.g. --from github
                    --to native). Both providers connect simultaneously (does not require either
                    to be the config's 'enabled' default). Exit 0 if every task migrated cleanly;
                    exit 1 if any per-task write failed (errors are still reported, not fatal to the
                    whole run — a partial migration is visible, not silently swallowed).
  --from <providerId>  Source provider id (must exist in .quay/config.yml's providers map)
  --to <providerId>    Target provider id (must exist in .quay/config.yml's providers map, and
                        differ from --from)
  --json              Output a { total, migrated, errors } JSON summary instead of one line per task

Examples:
  quay task list --prefix QX          List only QX-* tasks
  quay task list --status todo        List todo tasks
  quay task list --search "bootstrap" List tasks with "bootstrap" in title or body
  quay task view QX-001               View task details
  quay task create QX-002 --title "New task"  Create a new task (--title required, non-empty)
  quay task edit QX-001 --status done Mark task done
`);
  } else if (sub === "init") {
    process.stdout.write(`quay init — scaffold a new quay workspace

Usage:
  quay init [--drop-incompatible] [--dry-run] [--json] [--project <name>] [--adopt-branch-model] [--root <path>]
  quay init --branch-model-only [--adopt-branch-model] [--dry-run] [--root <path>]
  quay init --branch-model-only --doc-branch-name <name> [--dry-run] [--root <path>]
  quay init --profiles-only [--dry-run] [--project <name>] [--json] [--root <path>]
  quay init --check-doc-branch [--doc-branch-name <name>] [--json] [--root <path>]
  quay init --require-branch-model [--doc-branch-name <name>] [--json] [--root <path>]

The STATE of the target decides what happens: an absent config is written, a parseable one is
upgraded in place (comment-preserving, validated before the write), an unreadable one is rebuilt
from this version's defaults with the broken bytes preserved beside it. There is no overwrite
flag and no reconcile selector — re-running on a current project changes nothing.

Flags:
  --drop-incompatible
               When the upgraded config does not validate, delete the user values the validator
               rejects and retry instead of failing. Nothing is deleted silently.
  --json       Print ONE machine-readable JSON report on stdout (the same document the MCP
               "init" tool returns); human-facing progress goes to stderr.
  --project <name>
               Project name for the .quay/profiles.yml role session prefixes (default: the
               basename of the target root).
  --doc-branch-name <name>
               (with --branch-model-only) Establish the DOC-ONLY work branch: when the main
               checkout is sitting on the landing baseline 'develop', create <name> at that
               tip and switch the main checkout to it, so human edits and driver commits stop
               sharing one branch and one git index. Already off 'develop' => no-op. <name>
               taken by a branch unrelated to 'develop' => REFUSED (exit 1, nothing moved).
               Head detached => NOT-EVALUATED (no verdict, nothing moved).
               ${INIT_DOC_BRANCH_NAME_RESOLUTION_PROSE}
  --dry-run    Print the generated config to stdout without writing to disk.
  --adopt-branch-model
               When the project already has a 'develop' (or 'author') that is NOT
               a continuation of its default branch, preserve the existing tip
               under '<branch>-pre-quay-init-<sha>' and re-point the branch at the
               default branch tip. Without this flag such a project is REFUSED
               (fail-closed) — reusing a foreign branch silently would make every
               task's anti-drift diff meaningless.
  --branch-model-only
               Establish ONLY the quay branch model and touch NOTHING else: no
               .quay/config.yml write, no tasks/ mkdir, no profiles / launch
               settings lay-down. This is the entry for an ALREADY-initialized
               project (an existing config is its normal input, so the
               config-exists refusal does not apply). Exits 1 when the landing
               baseline is divergent and no adoption was requested.
  --profiles-only
               Converge ONLY .quay/profiles.yml on this version's role set and touch nothing else
               (no config write, no tasks/, no launch settings, no branch model). An existing
               carrier keeps every comment, launcher, model and env value; the batch-job roles
               (semantic-extractor / report-synthesizer) and the profile they reference are ADDED
               only when absent, so a current carrier is not rewritten. Exits 1 when the carrier
               cannot be extended (the reason is printed; the file is left byte-identical) — this
               is the command a missing-role dispatch error names.
  --check-doc-branch
               READ-ONLY: judge the standing doc-branch invariant and exit. Prints one
               machine-readable line:
                   doc-branch-invariant: SATISFIED|VIOLATED|BEHIND|PENDING|NOT-EVALUATED (reason: ...)
               Exit 1 only when VIOLATED or BEHIND. PENDING (no commits yet, so no doc branch can
               be forked) and NOT-EVALUATED (detached HEAD, no name supplied) are their own states
               and exit 0 — a withheld verdict is not a violation. Nothing is created or moved.
  --require-branch-model
               Require the STANDING doc-branch invariant as a POST-CONDITION of this run: after it
               finishes, the state left on disk decides the exit code —
               SATISFIED => 0; PENDING / VIOLATED / BEHIND => 1; NOT-EVALUATED => 2 (a verdict that
               could not be reached must not read as success). It never establishes anything itself
               (use --branch-model-only), and never lowers an exit code the run already failed with.
               ⛔ Pass ONE of --check-doc-branch / --require-branch-model: they are two exit-code
               contracts over the same reading.
  --root <path>  Scaffold at <path> instead of the current working directory.

Description:
  Creates .quay/config.yml (with all 3 sections: providers, gates, loop) and
  a tasks/ directory at the project root. Auto-detects project type (Node.js /
  Go) to suggest appropriate gate defaults.

  It also ESTABLISHES the quay branch model: the landing baseline 'develop'
  (the ref the fan-in / anti-drift path diffs task branches against) is created
  at the default branch tip when absent. quay's fan-in reads 'develop'; without
  this step a project whose own 'develop' is an unrelated ancient fork makes
  every task structurally un-landable (anti-drift reports thousands of
  violations that are not the task's work).

  If .quay/config.yml already exists it is UPGRADED in place; an unreadable one is rebuilt from
  this version's defaults with the broken bytes preserved beside it. Nothing is overwritten
  wholesale, and a config that is already current is not rewritten at all.

  ${INIT_BRANCH_MODEL_ONLY_PROSE}

  Adding --doc-branch-name to that entry also ESTABLISHES the doc-only work
  branch, from the name resolved above. 'quay init' itself names no branch; the
  name is the caller's (a CLI parameter, or the project's loop.doc_branch) and
  the resolution is shared with the full init. A project whose main checkout
  stays on 'develop' has no buffer between human edits and the driver's own
  commits — they share one branch and one git index.

  This command only scaffolds a brand-new EMPTY task store. It does NOT lay
  down the loop mechanism (workflows, agents, gate scripts, tick docs) — the
  canonical path for onboarding an existing project onto quay-driven
  development is the /quay:init skill inside a Claude Code session:
  /quay:init --all --loop. CLI init has no --loop flag; passing it is an error.
`);
  } else if (sub === "provider") {
    process.stdout.write(`quay provider — which provider a workspace's tasks live in

Usage:
  quay provider switch <name> [--json] [--root <path>]

  switch <name>   Make <name> the ENABLED provider in .quay/config.yml: that provider's
                  \`enabled:\` becomes true and every OTHER provider entry that says \`enabled: true\`
                  becomes false. The rest of the file is untouched — a line-level edit, so every
                  comment and every other key survives verbatim.

                  Validated BEFORE the write, by the same pipeline \`quay config validate\` runs: the
                  candidate config (with <name> enabled) must have no error-severity issue, so a
                  provider that is missing its \`mcp_entry\` — or a github entry whose
                  QUAY_GITHUB_REPO is not \`owner/repo\` — is REFUSED with the reason printed, and
                  .quay/config.yml is left byte-for-byte unchanged. A name the config does not
                  declare is refused too; declaring the entry is the user's call, not this command's.

                  Idempotent: switching to the provider that is ALREADY enabled writes nothing.

                  \`quay migrate --from A --to B\` is a different axis — it MOVES task data between two
                  providers and never changes which one is enabled.

  --json   Machine-readable report (provider, previousEnabled, changed, added, warnings).
  --root   Workspace root (default: discovered via .quay/config.yml from cwd).

  Re-running \`quay init\` (or the /quay:init skill) afterwards is automatic and NEEDS NO FLAG: it
  upgrades .quay/config.yml in place and re-validates the newly enabled provider's binding.
`);
  } else if (sub === "config") {
    process.stdout.write(`quay config — validate workspace configuration

Usage:
  quay config validate [--json|--format json] [--check-files] [--root <path>]
  quay config check [--json|--format json] [--check-files] [--root <path>]

Description:
  Validates .quay/config.yml (or legacy .quay/gates.yml + .quay/loop.yml) for
  structural correctness: YAML syntax, provider fields, gate schemas, gate
  reference resolution, loop fields, and routine shapes. Exits 0 when the
  config is valid; exits 1 with diagnostics when errors are found.

  'check' is an alias for 'validate'.

  --root <path> resolves the workspace from <path> (not the process cwd),
  with the same semantics every workspace-scoped command uses — so
  "task list --root <path>" and "config validate --root <path>" agree on
  which config is in scope (no second semantics).

Options:
  --json          Output issues as a JSON array (empty on valid).
  --format json   Alias for --json.
  --check-files   Also verify that gate script/command paths reference files
                  that exist on disk.
  --root <path>   Scope the workspace to <path> (fail-closed when <path> has
                  no .quay/config.yml).
`);
  } else if (sub === "gate") {
    process.stdout.write(`quay gate — run a named gate check against a task

Usage:
  quay gate <task-id> [--gate <name>] [--cwd <dir>] [--timeout <ms>] [--dry-run]
  quay gate --list

  gate <task-id>    Run a named gate check against <task-id> (default gate: acceptance — runs
                    task.extra.acceptance as a shell command, fail-closed if unset). Exit 0 = PASS,
                    1 = FAIL. Appends a GateEvent to the gate-event log.
  gate --list       List every registered gate name (no task id required).

Flags:
  --gate <name>     Select a non-default named gate (e.g. --gate dod).
  --list            With 'gate' (no task id): list registered gate names.
  --cwd <dir>       Run the acceptance command in <dir> instead of the workspace root.
  --timeout <ms>    Override the acceptance runner's kill deadline in ms (default 60000).
                    'goal gate' accepts the same flag (same precedence: flag > env > default).
  --dry-run         Execute task.extra.acceptance with the same cwd/timeout/env as a real
                    gate run, print stdout/stderr + exit code, but do NOT append a GateEvent
                    or mutate task status. Short form: -n. Only valid with the default
                    'acceptance' gate.

Environment contract — when the default 'acceptance' gate spawns a command:
  The runner spawns 'sh -c' (a clean shell — no .bashrc/.profile is sourced).
  PATH is inherited from the invoking process, not a fixed system default.
  Override the environment with a per-provider 'acceptance_env' file:
    acceptance_env  DIR-103-C: per-provider config key in .quay/config.yml's provider
                    block — a path to an env file that is dot-sourced before every
                    acceptance command dispatched through that provider. Relative paths
                    resolve against the workspace root. If the configured file does not
                    exist, the runner fails closed BEFORE executing the acceptance
                    command. The QUAY_ACCEPTANCE_ENV env var overrides the config key
                    when pre-set (mirrors the QUAY_ACCEPTANCE_CWD / QUAY_ACCEPTANCE_
                    TIMEOUT_MS explicit-override-wins precedence — a pre-set env var is
                    never clobbered).
`);
  } else if (sub === "goal") {
    // ⚠️ This block — NOT any inline text in cli/goal.ts — is what `quay goal --help` prints
    // (bin/quay.ts routes sub === "--help" here). Adding a verb to cli/goal.ts without adding it
    // here means the verb does not exist on the surface a user can read
    // (gap-driver-cli-help-hides-four-of-six-kinds is the same defect one kind over).
    process.stdout.write(`quay goal — goal + AC records (GOAL-NNN / AC-NNN)

Usage:
  quay goal list [--status <status>] [--kind <kind>] [--goal <goal-id>] [--no-evidence] [--no-body [--with-status-log]] [--since <ISO8601|epoch-ms>] [--json] [--root <path>]
  quay goal log [--since <ISO8601|epoch-ms>] [--json] [--root <path>]
  quay goal next [--round-log <path>] [--json] [--root <path>]
  quay goal show <id> [--json] [--root <path>]
  quay goal write <id> --origin <text> [--title <title>] [--status <status>] [--goal <goal-id>] [--criterion <cmd>] [--branch true|false] [--timeout-ms <ms>] [--json] [--root <path>]
  quay goal gate <id> [--timeout <ms>] [--dry-run] [--json] [--root <path>]
  quay goal check [--staleness|--achieved-failing|--stale-pass [--sweep]|--reverify-scope] [--json] [--root <path>]
  quay goal batch --json '<array-of-records>' [--root <path>]
  quay goal merge <GOAL-NNN> --reason '<why now>' [--override '<why the unmet ACs are acceptable>'] [--actor <who>] [--root <path>] [--json]
  quay goal preview <GOAL-NNN> start|stop|status [--port <n>] [--host <h>] [--root <path>] [--json]
  quay goal request <GOAL-NNN> <AC-NNN> --reason '<why re-evaluate now>' [--root <path>] [--json]

  list / show / write   Read and write records through the Provider ABI (SPEC-goal-mechanism §5.2).
                        list --no-evidence  Skip the derived evidence projection (evidence /
                        staleness / lastProgressAt): the Provider does NOT scan
                        .quay/gate-events.jsonl, whose cost is ∝ ledger size and independent of the
                        goal count. The full record set is still returned — a summariser that only
                        needs frontmatter (id/status/kind/title) should pass this.
                        list --no-body  THIN PROJECTION: each row keeps ONLY id / title / status /
                        kind / goal / updatedAt — ⛔ no body / criterion / expect / origin /
                        statusLog. This is the surface for an external read-only panel: the full
                        record set costs 1.28MB/786ms for 397 rows, almost all of it long
                        fields the panel never renders. History is not lost — read it through
                        'goal log' below, or add --with-status-log to the list call.
                        --with-status-log  Opt the record's own statusLog back into the thin
                        projection (the ONE long field a history-aware list consumer needs).
                        No effect without --no-body (the full record already carries it).
                        --since <ISO8601|epoch-ms>  INCREMENTAL READ: keep only records whose
                        carrier mtime (updatedAt) is at/after the instant. updatedAt is a file
                        mtime, so a git checkout/merge only makes it NEWER — the filter can
                        OVER-report but never miss a change. A record whose mtime could not be
                        read has no place in time and is INCLUDED (same direction), ⛔ never
                        dropped as if unchanged.
                        ⛔ Three-state: if the goal carrier directory is missing or unreadable,
                        --no-body / --since / 'goal log' answer {evaluated:false, reason} and exit
                        3 (= NOT-EVALUATED, the same code 'goal check --stale-pass' uses). An
                        empty array therefore always means "read the carrier, nothing there".
                        write --branch true|false  Opt a GOAL into its own isolation branch
                        (SPEC-goal-branch §4.1). The branch NAME is DERIVED — 'goal/<GOAL-NNN>' —
                        ⛔ never a flag. It is created lazily from the develop tip when the goal
                        becomes active, and discarded (tip SHA recorded in statusLog) when the goal
                        is retired/superseded. The field is LOCKED once the branch exists.
  next                  The NEXT-STEP projection read (tasks/gap-goal-next-projection, AC-935):
                        prints ONE row per ACTIVE goal answering "what happens next, and whose is
                        it" — {goal, ac, gapState, rank, owner, action, evidenceRefs, blocker,
                        streakKey, unchangedRounds, unchangedRoundsEvaluated, escalated},
                        sorted by needs-human → stuck-wait → blocked-needs-human → blocked-promotion
                        → blocked-dispatch → stalled → workable → gap → world-gated → not-evaluated
                        (ties by AC id). owner ∈ {driver, worker, human, world}; action.kind ∈
                        {file-task, resume-task, fix-artifacts, fix-dispatch, ask-human, wait}.
                        A blocked-* row carries 'blocker': {cause, tasks:[{id, cause}]} — WHICH
                        linked task cannot advance and how (needs-human ⇒ ask a human;
                        promotion ⇒ fix the four artifacts; dispatch ⇒ fix dependencies/worktree).
                        'stalled' survives only as an input literal for carriers written before
                        the 2026-11-07 split; the driver no longer emits it.
                        PERSISTENCE (tasks/gap-goal-next-unchanged-rounds-escalation): every row
                        also says HOW LONG it has looked the same. 'unchangedRounds' counts the
                        consecutive rounds (this one included) with the same pre-escalation
                        signature 'streakKey'; a 'wait' row at ≥8 rounds is no longer presented as
                        "wait for the world" — rank becomes 'stuck-wait', owner 'human', action
                        'ask-human', while gapState keeps saying what is TRUE and 'escalated:true'
                        marks it. ⛔ 'unchangedRoundsEvaluated:false' means the round HISTORY could
                        not be read and 'unchangedRounds' is then 0-meaning-UNMEASURED (never
                        conflate it with "this is the first round").
                        It READS the newest 'goal-next' fact from the round carrier
                        (<root>/.quay/goal-round.jsonl, or --round-log) and ⛔ never re-computes the
                        projection — the driver and this surface share ONE implementation
                        (core/goal-analysis.ts).
                        ⛔ Three-state, never a false empty array: no round carries the fact ⇒
                        {evaluated:false, reason} + exit 3 (NOT-EVALUATED); the fact exists but an
                        ACTIVE goal has no row ⇒ {ok:false, cause:"missing-row", missing} + exit 1;
                        full coverage ⇒ the rows array + exit 0 (an empty array there genuinely
                        means "no active goals"). A row from a driver build that predates the
                        persistence fields is ALSO exit 3 — ⛔ the reader never fills in 0/false to
                        look like a measurement.
  log                   The CROSS-RECORD status-transition read: merges every record's own
                        append-only 'statusLog' into ONE stream, ascending by 'at', each row
                        {id, goal, kind, at, from, to, actor, reason}. 'goal' is the owning GOAL on
                        an AC row and null on a GOAL row. ⛔ No second carrier and no second parser:
                        the per-record statusLog stays the single source of truth. Exits 3 with
                        {evaluated:false} when the carrier cannot be read (see 'list' above).
  gate <id>             Run the record's 'criterion' via the acceptance runner and append ONE
                        GateEvent to <root>/.quay/gate-events.jsonl. Exit 0 = pass, 1 = fail,
                        2 = usage (no such record / bad args). An EMPTY criterion fails closed.
                        The kill deadline (resolveAcceptanceTimeout) is:
                          the RECORD's own 'timeoutMs'  >  --timeout <ms>  >
                          QUAY_ACCEPTANCE_TIMEOUT_MS  >  60000
                        — the record's 'timeoutMs' is the TOP of the chain, so a per-record deadline
                        is the deadline in force and --timeout only overrides the env/default
                        fallback. A per-gate 'timeoutMs' in the workspace gates config does NOT reach
                        a goal criterion — there is no goal-gate entry to carry it. ⛔ A criterion
                        that legitimately needs longer is KILLED at the deadline and recorded as
                        'not-evaluated' (a timeout is "we could not measure this", never "this is
                        false") — raise the record's 'timeoutMs' rather than accept the verdict. The
                        printed JSON carries the 'timeoutMs' that governed it.
                        ⚠️ The criterion runs in the GIT ROOT, not the cwd the task gates would use:
                        QUAY_ACCEPTANCE_CWD does not move it (it is a goal-criterion invariant).
  check                 Read the goal mechanism's own three-state readings, in the goal store's
                        single implementation:
                          --staleness         which GOALs' 'achieved' may be outdated (I3) + divergences (I4)
                          --achieved-failing  achieved ACs whose criterion is currently FAILING (I5);
                                              exit 0 = every in-scope criterion PASSED,
                                              1 = at least one FAILING (or nothing evaluated),
                                              4 = none failing, but at least one NOT-EVALUATED
                                              (timeout / spawn / not-runnable / declared exit 3)
                          --stale-pass        the frozen population's "currently false" reading (AC-242);
                                              exit 0 = clean, 1 = violated, 3 = NOT-EVALUATED
                          --stale-pass --sweep  run one BOUNDED rotation first (cost-bounded), then the same read
                          --reverify-scope    the I5 re-verify scope, enumerated
                        ⛔ Three-state on purpose: "looked and all clean" and "could not evaluate" are
                        DIFFERENT exit codes, never the same value.
  batch --json '<array>'  Write N records in ONE commit (each: id + the write fields).
  merge <GOAL-NNN>      Record a HUMAN merge request for a branch-mode goal so the worker-driver
                        executes 'goal/<GOAL-NNN>' → develop (SPEC-goal-branch §4.7). It ⛔ does NOT
                        merge: it appends ONE 'goal-merge-request' GateEvent (actor / reason / the
                        goal/<id> tip the human previewed) to .quay/gate-events.jsonl and returns.
                        Refusals (fail-closed, no event written): goal not 'active'; not branch-mode
                        ('branch: true'); 'goal/<id>' missing; already an ancestor of develop; a
                        pre-merge AC not achieved (pass --override '<why>' to wave it through — the
                        override reason and the unmet AC list are recorded). The sufficiency verdict
                        is PRINTED only, never a blocker here (it still gates 'achieved').
  preview <id> start|stop|status
                        The PREVIEW INSTANCE of a branch-mode goal (SPEC-goal-branch §4.10): the
                        goal's criterion worktree plus a 'quay serve' whose workspace root IS that
                        worktree. Try the goal's changes here BEFORE the merge; the pre-merge ACs are
                        evaluated on this same tree, so what you try and what the criterion verifies
                        are one object. The WORKTREE belongs to goal-driver (it creates/refreshes/
                        deletes it); the SERVE belongs to you — these three verbs are that half.
                          start  Run the preview worktree's OWN quay code ('node --watch … serve')
                                 with the worktree as workspace root. --port <n≥1> is REQUIRED and
                                 explicit: a preview on a kernel-assigned port cannot be addressed.
                          stop   Stop it by reading ITS OWN .quay/server.json (⛔ never a pattern
                                 kill — the supervisor's argv contains the pattern you searched for).
                          status Read that same carrier (running | stale | not-running | not-evaluated).
                        ⛔ A preview never reads or writes production data: it starts with a
                        read-only SNAPSHOT of the main checkout's .quay/ (instance-identity files —
                        server.lock / server.json / server-services.json — excluded), and its writes
                        are discarded on the next refresh. ⛔ No preview serve running ⇒ a live-probe
                        AC reads not-evaluated ⇒ 'quay goal merge' refuses (that IS the "the human
                        really tried it" precondition — there is no separate flag for it).
  request <GOAL-NNN> <AC-NNN> --reason '<why>'
                        Ask the goal-driver to RE-EVALUATE one AC: append ONE 'submitted' row to
                        <root>/.quay/goal-requests.jsonl; the driver re-runs that AC's criterion on
                        its next round and appends ONE terminal row (accepted / refused /
                        not-evaluated) carrying consumedAt. requestId is derived from
                        (goal, ac, reason) ⇒ an identical resubmission writes nothing, and one
                        requestId never gets a second terminal row. ⛔ It does NOT flip a status,
                        file a task, or change the gap classification — it only asks.
                        Refusals (named, ZERO writes): missing goal/ac; --reason under 8
                        non-whitespace chars; no such goal; no such AC under that goal; goals/
                        unreadable; the ledger exists but is unreadable; the ledger is unwritable.

Options:
  --store               Run the goal-store dialect instead of the Provider ABI for list/show/write.
                        Needed when <root> is NOT a quay workspace (no .quay/config.yml) — the store
                        needs only <root>/goals + <root>/.quay/gate-events.jsonl. The store-level
                        verbs (gate/check/batch) always run this way. The CLI never switches on its
                        own: a --root with no workspace fails closed on the ABI route.
  --actor <who>         write: the actor recorded in the status log (and handed to the staleness
                        signal on a transition back into 'active'). Implies the store dialect.
  --reason <why>        write: why. Implies the store dialect.
  --dry-run             write/gate: execute but persist nothing.
  --timeout <ms>        gate: override the criterion's kill deadline in milliseconds. Precedence:
                        the RECORD's 'timeoutMs' > --timeout > QUAY_ACCEPTANCE_TIMEOUT_MS > 60000
                        (the record's own declaration wins; --timeout pins the env var, which is the
                        FALLBACK). Same knob (and same semantics) as the task gate's own --timeout —
                        see the top-level section.
  --json                Machine-readable output (the store-level verbs always print JSON).
  --root <path>         The workspace root (ABI route) or the goal store's root (store dialect):
                        <root>/goals, <root>/.quay/gate-events.jsonl.
`);
  } else if (sub === "driver") {
    process.stdout.write(`quay driver — ${VERBS.join("/")} the resident quay drivers (AC139)

Usage:
  quay driver <${VERBS.join("|")}> --kind <${KINDS.join("|")}> [--root <path>] [flags]

  start      Start the resident driver under the single supervisor (respawn on exit/kill/crash).
             ⛔ Refuses (exit non-zero) if the driver is halted — clear the halt with \`resume\` first.
  stop       Hard stop: terminate the supervisor + driver. For worker, in-flight workers are NOT
             killed (they orphan and finish) — use drain for a graceful stop.
             ⚠️ For worker specifically this stop CANNOT confirm while ready work exists: the
             resident loop IS the thing being waited on, so it never returns to the anchor's
             stop-checkpoint and the wait always expires (measured 2026-10-13: two 60s attempts
             refused, then the loop kept dispatching for 90+ minutes). Retrying is structurally
             no-op — use \`quay driver drain --kind worker\` (halts new dispatch; in-flight finishes).
             To swap the anchor PROCESS itself without downtime, neither stop nor drain reaches it;
             use the takeoverPid recipe (⛔ not a CLI verb): start a taker with
             spawnAnchor(root, {takeoverPid: <old anchor pid>}) and SIGTERM the old anchor — the
             taker waits for the old pid to exit before it loops (⛔ never two loops at once).
  drain      Halt new dispatch WITHOUT killing in-flight workers (control-state halted=true).
             worker → worker-control.json; promotion → promotion-control.json (AC150).
  resume     drain's inverse: clear the halt (control-state halted=false) so new dispatch resumes.
             Surface recovery after drain+stop (⛔ no need to read driver-internal exports).
  status     Report {kind, supervisor_pid, driver_pid, alive, carrier_path, carrier_records,
             last_record_ts} — last_record_ts is the carrier's last-record timestamp (not just a
             record count, which cannot distinguish "growing" from "stalled"). --json also carries the
             drift readings: loaded_version / path_quay_version / pointer. \`pointer\` compares Core's
             own plugin root with the project guidance link \`.quay/plugin\`, and its state vocabulary is
             current | behind | ahead | retired | not-evaluated:
               retired        the link is ABSENT — retired (quay init no longer creates it), so absence
                              is the NORMAL state, ⛔ not an error and ⛔ not "unable to evaluate";
               not-evaluated  the path is there but cannot be read as a version relation (not a
                              symlink / dangling target / no plugin.json / unreadable Core version) —
                              ⛔ "cannot read" is NOT the same as "retired".
             \`--all\` (status only) aggregates EVERY kind + the serve carrier in ONE read-only
             process: {kinds: [{kind, alive, pid, carrier, last_record_ts, control: {halted,
             halted_by, halted_at}}], serve: {state, alive, pid, carrier, …}}. A kind with no
             reading appears as alive:false / evaluated:false (⛔ never omitted). ⛔ Mutually
             exclusive with --kind.
  restart    runs the shared fast activation safety check BEFORE stopping the current loop, then stops + starts.
             ⚠️ Inherits the worker caveat above: while ready work exists it aborts WITHOUT starting (exit 1)
             rather than risk two loops on one kind.
  Shared activation safety: start/resume/restart require the primary checkout and reject tracked edits,
             active merges, or conflicts; untracked evidence is ignored. The historical
             restart-readiness-check.sh remains an optional extended exp5 handoff audit, not a lifecycle prerequisite.
  log        READ-ONLY: print the driver's recorded per-attempt log (the RAW failure text of each
             attempt — never classified, never interpreted), through observation.readFanInAttempts
             (the same single reader the web /needs-human page uses). \`--task\`/\`--limit\`/\`--since\`
             scope it to the slice the caller asked for (see the flags below). ⛔ Does NOT spawn the
             kernel.
  live       READ-ONLY: print the CURRENT in-flight worker set as JSON — the machine-readable
             counterpart to the web dashboard's "Loop pulse" card. Reuses observation.readLive's ONE
             call chain (⛔ no second /proc scan); scoped to THIS workspace (each scanned process must
             declare its own \`Repo root:\` marker equal to --root). Always JSON. Reports
             workerSignal.evaluated so "NOT evaluated" (the driver is inactive ⇒ the /proc scan never
             ran) is DISTINCT from "zero in flight". ⛔ Needs no serve process.

  --kind <${KINDS.join("|")}>   Which driver the command targets. Required for the control verbs
             (start/stop/drain/resume/status/restart); optional for the read-only \`live\` (defaults to
             \`worker\`).
  --all                       (status only) Read EVERY kind + the serve carrier in one process.
                              ⛔ Mutually exclusive with --kind (exit 2); ⛔ takes no value (exit 2).
  --task <id>                 (log only) Restrict to one task's attempts.
  --limit <n>                 (log only) Keep the most recent n attempts (shipped in 0.22.0).
  --since <ISO8601>           (log only) Keep only attempts whose \`ts\` is at or after this instant
                              (first shipped in ${DRIVER_LOG_SINCE_FIRST_SHIPPED}). Combinable with
                              --limit: filter by --since FIRST, then keep the newest n.
                              EITHER bound makes the read bounded — the carrier is scanned TAIL-FIRST
                              in growing windows and is never read whole just to keep a tail.
                              ⚠️ CONSEQUENCE FOR \`totalLines\`: on a bounded read it is the number of
                              non-blank lines in the WINDOW that was read, NOT the carrier's total,
                              and \`malformedLines\` is window-scoped too. The appended \`window\` object
                              reports it explicitly: {fromByte, toByte, since, truncated, bytesRead} —
                              \`truncated: true\` ⇔ the counts are the window's. A malformed line
                              older than the window is UNKNOWN, never reported as zero.
  --root <path>               Workspace root (default: discovered via .quay/config.yml from cwd).
  --confirm-timeout <s>       (start/restart) Liveness-confirmation window (default 30). \`start\` reports
                              success ONLY after supervisor+driver are both confirmed alive; a supervisor
                              that exited with no driver ⇒ \`start-failed:\` + the supervisor log tail,
                              exit 1; a window that expires with the supervisor STILL alive ⇒
                              \`start-pending:\` (explicitly NOT a death verdict — slow starts and
                              crash-respawn loops look the same, so neither is called dead).

Starting from a git worktree (quay-worktrees/…) is REJECTED — the resident supervisor must be
carried from the workspace root (main checkout), not a short-lived worktree.
`);
  } else if (sub === "server") {
    process.stdout.write(`quay server — start / stop / inspect the unified server's services, one at a time
(SPEC-unified-quay-server-2026-09-13 §6.9: 服务是可独立起停的单元，进程只是宿主)

Usage:
  quay server start [--only <svc,...>] [--without <svc,...>] [--port <port>] [--host <host>] [--json] [--root <path>]
  quay server add   <svc,...> [--json] [--root <path>]
  quay server stop  --only <svc,...> [--json] [--root <path>]
  quay server restart --only <svc,...> [--json] [--root <path>]
  quay server status [--json] [--root <path>]

  services: ${ALL_SERVICE_NAMES.join(", ")}

  start    Bring services up. Unset \`--only\` means every service. \`--without a,b\` subtracts.
           ⛔ IDEMPOTENT: a service that is already running is a NO-OP (reported \`already-running\`)
           — never a restart, because restarting a driver interrupts its in-flight worker children
           (§6.9 不变式 1). \`web\`/\`control\` are opened INSIDE the existing host process; the six
           \`driver:<kind>\` services delegate to the existing \`quay driver start --kind <kind>\`.
  add      Start ONLY the named services, leaving every already-running service's process and
           heartbeat untouched (§6.9: 追加启动，⛔ 不影响已在跑的).
  stop     Stop ONLY the named services (\`--only\` is required). \`stop --only web\` releases the
           Web HTTP listener WITHOUT killing the host process: the host pid is unchanged and the
           same process's \`control\` face stays reachable — that is what distinguishes a partial
           stop from a whole-process restart (§6.9 不变式 2). \`driver:<kind>\` delegates to the
           existing \`quay driver stop --kind <kind>\`, which does NOT kill in-flight workers.
  restart  RESTART ONLY the named services (\`--only\` is required), leaving the other five
           \`driver:<kind>\` services and the host process untouched. \`restart\` is its OWN verb:
           \`start\` stays a no-op on a running service and ⛔ is never a silent restart (§6.9 不变式 1),
           so the REQUESTED restart needs its own name. \`driver:<kind>\` delegates to the existing
           \`quay driver restart --kind <kind>\` (= stop then start), which kills the supervisor and the
           driver itself but ⛔ does NOT scan in-flight worker children — they orphan and finish
           (§6.9 不变式 3). The reported outcome is \`restarted\` iff a NEW live driver pid is observed;
           a restart that left the old pid in place reports \`not-evaluated\`, never \`restarted\`.
  status   Read the workspace's \`.quay/server.json\` carrier and report, PER SERVICE, whether it is
           actually answering. The carrier is published by the \`quay serve\` process and records
           one entry per hosted service (name, pid, bind host, bound port); because stage A2 merged
           the Web UI and the MCP control plane into ONE process, a landed merge reports
           \`web.pid === control.pid\` (both = the serve process's own pid).

           Liveness is a DIRECT quantity per service, never "the process is alive, so its services
           must be" (\`web\` is probed via HTTP GET /health, \`control\` via a JSON-RPC \`initialize\`
           POST). A probe that could not be interpreted reports \`not-evaluated\`, which is NOT the
           same value as "down".

           Exit codes (the verdict is the exit code; --json always emits parseable JSON):
             0  running | degraded
                              the unified server IS there — the carrier's web and control entries
                              both carry the live host pid. \`degraded\` additionally means a service
                              is not answering (process alive, service stalled): a LIVENESS reading,
                              reported per service, which does NOT change the exit code. A
                              just-started \`quay serve\` reads \`degraded\` for its first seconds
                              while it warms its caches — a real reading, not a failure.
             1  not-running    no carrier, the carrier names a dead pid, or web/control is absent
                               or carries a pid other than the host's
             3  not-evaluated  the carrier exists but could not be read/parsed

  --json   Machine-readable output (start/add/stop/restart: one \`outcome\` per service —
           started | already-running | restarted | stopped | already-stopped | not-evaluated; the
           last one is NOT conflated with the others, 硬规则 3b. \`restarted\` is distinct from
           \`started\` because "brought up a service that was down" and "swapped a running service
           for a new process" are different facts).
  --root   Workspace root (default: discovered via .quay/config.yml from cwd).
`);
  } else if (sub === "serve") {
    process.stdout.write(`quay serve — start the web UI + MCP control plane in ONE process

Usage:
  quay serve [--port <port>] [--host <host>]

  Brings up the unified host: the Web HTTP listener and the MCP control plane
  (halt / setPreference / forceDispatch) answer under one pid.

  --host   Web bind host. Default: ${SERVE_BINDING_FALLBACK.host} (all interfaces).
  --port   Web port.   Default: ${SERVE_BINDING_FALLBACK.port} — the kernel picks an ephemeral port,
           read back from .quay/server.json. A collision on an EXPLICIT port fails loudly.

  BOTH defaults come from ONE definition point — .quay/config.yml's optional \`serve:\` section
  (\`serve.host\` / \`serve.port\`), else the fallback printed above; an explicit flag still wins.
  A malformed \`serve:\` value (a non-integer port, a blank host) REFUSES the start rather than
  silently binding something else, so 「配错了」 and 「没配」 are never the same reading.

  Identity/misconfiguration is a REFUSAL, not a silent second host: a live host already owning
  this workspace root makes this process exit 0 and print a machine-readable admission marker.
`);
  } else if (sub === "lanes") {
    process.stdout.write(`quay lanes — READ-ONLY: the packed lanes of the dashboard's "Loop pulse" gantt, as JSON

Usage:
  quay lanes [--window-hours <n>] [--root <path>]

  Prints \`{windowHours, nowMs, lanes[], overflow}\` — the SAME interval merge and greedy 5-lane
  packing the Web dashboard's live card renders, computed by the SAME kernel
  (packages/quay/src/dashboard-kernel.ts) over the SAME live telemetry + worker-outcome carriers.
  ⛔ There is no second packing implementation: a lane change in the kernel moves this output and
  the card together. The verb exists so an external consumer (claudecodeui's Quay tab) can render
  the identical gantt from a SUBPROCESS, taking no npm dependency on quay and importing nothing
  from the plugin bundle path.

  Always JSON (like \`quay driver live\`) — \`--json\` is accepted and is a no-op. Read-only: it never
  starts/stops/spawns anything and needs no serve process.

  lanes[]     ALWAYS exactly 5 entries (the fixed visual contract: 5 reference lanes are drawn even
              when the window is empty — ⛔ this is not "how many lanes are in use"). Every interval
              carries \`taskId/runId/startMs/endMs/phase/finalState/fanInOutcome\`, field-for-field the
              consumer's \`QuayGanttLanes\` interval shape.
  overflow    Concurrency beyond the 5 lanes. Counted, NEVER dropped
              (\`sum(lanes) + overflow\` === the number of in-window intervals).

  --window-hours <n>  The timeline window, in hours — an integer in [1,720] (720 = 30 days; the
              longest range an external consumer asks for). ⛔ 720 is the ONE ceiling for BOTH faces:
              the Web UI's \`?hours=\` on /dashboard and /tests accepts the same band (its picker is
              1h·3h·6h·12h·24h·7d·30d), and a window past 24h is drawn with a DATE axis there. Both
              resolve through \`parseTimelineHours(raw, maxHours)\`, whose default \`maxHours\` is
              \`MAX_TIMELINE_HOURS\`.
              It RE-FILTERS the two record sources — ⛔ it is not a visual zoom of an already-built
              timeline. ⚠️ Precisely: in-flight runs are filtered ONLY by \`startedAtMs <= nowMs\`
              (an in-flight run that started BEFORE the window is still kept — the bar is clipped by
              the render layer, not by the reader), and a history record is excluded when it ENDED
              before the window start or STARTED after now. So an interval's \`startMs\` may precede
              \`nowMs - n*3600000\`.
              Missing / illegal / out-of-range (\`abc\`, 0, 721, 999, 1000, 1.5) → the default, which
              is the same value and the same validator the card's \`?hours=\` param uses — 3 hours,
              whose ONE definition point is \`DEFAULT_TIMELINE_HOURS\` in
              src/serve/view/serve-live-cell.ts (⛔ not re-typed at this help site: this file is
              loaded by EVERY invocation, so it must not import the web render module just to
              interpolate one number; the 720 above is likewise locked to \`MAX_TIMELINE_HOURS\` —
              src/serve/view/serve-live-cell.ts, imported by cli/lanes.ts — by a consistency test,
              not by an import).
  --root <path>       Workspace root (default: discovered via .quay/config.yml from cwd).

  Exit codes: 0 = a real reading, INCLUDING an empty window (5 empty lanes); 1 = no workspace found,
  or the live telemetry carrier could not be read. ⛔ "could not read" and "no records in the window"
  are different states and never share an output (硬规则 3b) — a failed read exits non-zero and
  prints NO document, rather than 5 empty lanes that would read as "the loop is idle".
`);
  } else if (sub === "live-state") {
    process.stdout.write(`quay live-state — READ-ONLY: the in-flight/phase snapshot as ONE small file read
（first shipped in 0.23.0 · task gap-live-state-small-carrier-for-subsecond-inflight-read）

Usage:
  quay live-state [--json] [--stale-ms <n>] [--root <path>]

  Reads \`.quay/live-state.json\` — the worker driver's event-driven, atomically rewritten snapshot
  of the current in-flight tasks and their driver-known phase. No process spawn, no /proc scan, no
  task-store walk: an external read-only consumer can obtain it by reading one small file.

  ⛔ THE SNAPSHOT IS A PROJECTION, NOT THE TRUTH SOURCE. The authoritative in-flight set is still
  the worker driver's own state; this file is a snapshot of it. \`writtenAt\` decides whether the
  snapshot may be trusted.

  \`status\` is one of FOUR distinct values (⛔ none of the first two is "zero in flight"):
    ok           the file is readable and its writtenAt is within the staleness threshold;
                 \`inFlight\` holds the entries (an EMPTY array here is a real "nobody in flight").
    stale        the file is readable but writtenAt is older than the threshold — the driver has
                 stopped rewriting it; \`inFlight\` is returned but ⛔ MUST NOT be treated as current.
    missing      no such file — this workspace's worker driver never wrote a snapshot
                 (⛔ different from "zero in flight"; \`inFlight\` is null = not evaluated).
    unreadable   the file exists but cannot be read or does not validate against
                 quay-live-state/v1 (\`inFlight\` is null; exit code 1).

  Each entry: {taskId, runId, phase, startedAtMs, workerPid, lastHeartbeatMs}. \`phase\` is one of
  ${LIVE_STATE_PHASES.join(" | ")} — the instants the driver actually knows (spawn success /
  worker exit / outcome computed). ⛔ The driver does not know worker-internal sub-phases and this
  carrier must not invent them.

  --json             Accepted and is a no-op: the output is always JSON (like \`quay driver live\`).
  --stale-ms <n>     Override the staleness threshold (default ${LIVE_STATE_STALE_MS} ms — derived
                     from the driver's reconcile floor + one interval). ⛔ Changing it changes how
                     long a snapshot stays "ok"; it never makes a missing file look like an empty one.
  --root <path>      Workspace root (default: discovered via .quay/config.yml from cwd).

  Exit codes: 0 = an evaluated reading (ok / stale / missing all exit 0 — they are real readings);
  1 = no workspace found, or the carrier exists but is unreadable/invalid. ⛔ "could not read" and
  "nobody in flight" never share an output (硬规则 3b).
`);
  } else if (sub === "suite") {
    process.stdout.write(`quay suite — READ-ONLY: the workspace's suite state + most recent rounds, as bounded JSON
（first shipped in 0.24.0-dev · task gap-suite-read-verb-current-and-recent-rounds）

Usage:
  quay suite [--json] [--limit <n>] [--since <ISO8601>] [--root <path>]

  Reads the two suite carriers of the workspace — \`.quay/full-suite-state.json\` (the current run's
  state) and \`.quay/verification-round.jsonl\` (the append-only rounds ledger) — through the SAME
  readers the Web dashboard and the /tests page use. No serve process, no spawn, no second parser.

  Output (always JSON; \`--json\` is accepted and is a no-op):
    { current, rounds, carrier, evaluated }

    current    {state, reason, runner, scope, startedAt, finishedAt, durationMs, laneCount,
                commit, taskId, runId} | null.
               ⛔ TIMESTAMPS ARE NORMALIZED: the carrier mixes units — \`startedAt\` is an ISO 8601
               string while \`finishedAt\` is an epoch SECONDS integer (measured: startedAt
               "2026-10-25T22:14:20.100Z", finishedAt 1792967664). BOTH are published as ISO 8601 UTC
               here; a numeric epoch of either unit is accepted on input (a finite number < 1e11 is
               read as SECONDS, ≥ 1e11 as MILLISECONDS).
    rounds     [{round, startedAt, durationMs, pass, fail, state}] — NEWEST-FIRST, at most --limit
               entries. \`startedAt\` is the ledger's own ISO string.
    carrier    {state, reason, suiteState:{state,reason}, rounds:{state,reason,bytesRead,exhausted}}
               The two carriers are reported SEPARATELY and never collapsed into one boolean. The
               per-carrier state is one of: ok | absent | unreadable | empty-writer-zero-records
               (\`empty-writer-zero-records\` = the ledger exists but no line parses — a WRITER fact,
               not "no history yet"). The top-level \`state\` is the WORSE of the two
               (unreadable > absent > empty-writer-zero-records > ok).
               \`rounds.bytesRead\` is the number of bytes the reader actually pread from the ledger
               (the bounded-read evidence) and \`rounds.exhausted\` says whether it had to reach
               byte 0 — ⛔ the ledger is NEVER read whole unless the request's window forces it.
    evaluated  false ⇔ an EXISTING carrier could not be read. A merely ABSENT carrier is an
               evaluated reading ("nothing has been written"), never a failure.

  --limit <n>    Most recent rounds to return. Default 20 — whose ONE definition point is
                 \`SUITE_ROUNDS_DEFAULT_LIMIT\` in src/observation.ts (⛔ not imported here: this file is
                 loaded by EVERY invocation, so it must not drag the observation module in just to
                 interpolate one number). Positive integer.
  --since <ISO8601>
                 Only rounds whose \`startedAt\` is at or after this instant. Combinable with
                 --limit. The reader grows its EOF window until it crosses the cutoff (or reaches the
                 file head), so it reads only as much of the ledger as the cutoff requires.
  --root <path>  Workspace root (default: discovered via .quay/config.yml from cwd).

  Exit codes: 0 = an evaluated reading (absent carriers and an empty --since window INCLUDED);
  1 = no workspace found, an invalid --limit/--since value, or an existing carrier that could not be
  read. ⛔ "could not read" and "nothing written yet" never share an output (硬规则 3b).
`);
  } else if (sub === "report") {
    process.stdout.write(`quay report — the report service (GOAL-920). \`plan\` plus the full-history run family.
（plan first shipped in 0.24.0-dev · tasks gap-quay-semantic-section-contract-cache and
 gap-quay-full-history-report-generation）

Usage:
  quay report plan [--json] [--model <namespace>] [--summary] [--rebuild] [--root <path>]
  quay report run [...]      freeze the whole store ONCE and write an immutable report
  quay report status|cancel|show|latest|validate [...]
  quay report capabilities [--kind <analysis-kind>] [--json] [--surface]
  quay report query --kind domain-history --query <query-kind> [...]   (typed selection, paged)
  quay report evidence --kind domain-history --evidence <id> [...]     (FROZEN raw spans)

  \`report query\` / \`report evidence\` are the PUBLIC READ SURFACE of a published domain report.
  \`--kind\` is MANDATORY on both and is checked BEFORE anything is read, with three DIFFERENT
  refusals: omitted ⇒ usage (exit 2, \`kind-required\`); not an analysis kind ⇒ \`unknown-kind\`
  (exit 1); a real kind that publishes no domain collections (\`report-claims\`) ⇒
  \`query-unsupported-kind\` (exit 1) — ⛔ never an empty page and ⛔ never a silent re-route.
  The query kinds are task|theme|member|relation|development|open-item|fact|evidence; \`--filter
  <k>=<v>\` is per-kind (\`report capabilities --surface --json\` lists the accepted keys), \`--order\`
  is source|key, \`--page-size\` is 1..200 (default 25) and \`--all\` enumerates every page. A page
  states the EXACT selected count, the returned count, the offset, \`hasMore\` and the next cursor;
  \`state:"not-evaluated"\` with \`total:null\` is what a collection the report never collected reads
  (⛔ not \`total:0\`), and \`totalBasis:"lower-bound"\` marks a truncated source.
  The cursor binds the report's workspace scope / analysis / report hash AND the caller's own
  normalized query, so a cursor from another scope, run, report or query is refused by name
  (contract cursor states) and a cursor whose anchor item no longer resolves is \`position-drift\` —
  ⛔ never a silent restart at page 0.
  \`report evidence\` returns the FROZEN raw bytes a citation names, re-verified (rawHash,
  excerptHash) against the approved snapshot the run was accepted against. Changed or deleted live
  task files cannot affect it (⛔ the worktree is never read); a missing frozen byte, an unsafe
  locator (path/URL/traversal) or a SUBSTITUTED snapshot is a NAMED nonpass (exit 1), and nothing
  bound at all is \`not-evaluated\` (exit 3).
  Reference: docs/references/domain-history-cli.md

  \`report capabilities\` is the ZERO-MODEL, ZERO-WRITE capability probe (GOAL-932 / AC-1101): it
  answers 「this quay can do WHAT for each analysis kind, and which parts are still only a
  contract?」 as ONE machine-readable document, derived from the shipping analyzer and fact-source
  registries (\`semantic/domain-history/registry.ts\`) — ⛔ never from a second, retyped capability
  list. It resolves no provider, reads no store, initialises no run, spawns no launcher and writes
  no latest pointer. Every source family the contract defines but ships no collector for reads
  \`unimported\` (「存在但未接入」), which is deliberately DISTINCT from \`evaluated-zero\`
  (「采集了，零条」) and from \`unsupported\` (「永不采集」); the \`domain-history\` kind advertises its
  CONTRACT as implemented and its \`run\`/\`publish\` as \`unsupported\`, so a contract-valid document
  can never be read as an implemented generator. \`--kind <k>\` ADDRESSES a kind (the document still
  lists all of them); an unknown kind is a named nonzero refusal (\`unknown-kind\`), and a contract
  kind nothing implements is \`unregistered-kind\` — ⛔ never an empty, successful document.
  The analysis kinds are \`report-claims\` (the default: the legacy claims report) and
  \`domain-history\` (this contract). Contract reference: docs/references/domain-history-contract.md

  \`report plan\` is the ZERO-MODEL-CALL projection of the whole task store onto the canonical
  section contract: it reads every task through the Provider ABI, splits each body into canonical
  section instances (shape × slot × occurrence), computes each instance's semantic key, and reports
  how many the content-addressed extraction cache already answers. It generates no report, calls no
  model, and writes no task.

  ── JOB / ROLE / CONTROL PLANE (GOAL-923 S2/S3) ────────────────────────────────────────────────

  A report run's model calls are a batch JOB, not a task execution: the job is \`report-map-reduce\`
  ("what is being done") and the profile role it is launched as is \`report-synthesizer\` ("who is
  launched"), declared in .quay/profiles.yml (Phase 1: profile \`llm-default\`, an identity mirror of
  \`worker-default\` — the job's provenance changes; its behaviour, prompt and result do not). ⛔ The
  job is declared by the CALLER and never inferred from the role name, and both are recorded in the
  run manifest (\`job\`/\`role\`/\`declaredModel\`) so a ledger reader can tell a report synthesis call
  from a dispatched task worker.

  Control plane: \`report status\` is the AUTHORITATIVE reading for one run (runId, phase, provenance);
  \`report latest\` names the report that holds \`latest.json\`; \`driver status --all\` projects the SAME
  carrier READ-ONLY as its \`report\` row (⛔ not a driver kind — there is no supervisor and nothing
  to start/stop). The projection keeps five states apart — absent | not-evaluated | active |
  completed | failed — with \`carrierState\` preserving the carrier's own word (queued|running|
  succeeded|failed|cancelled), and a field it could not read is \`null\` WITH a reason, never 0/false.

  \`latest.json\` is promoted under ONE rule (AC-1004/AC-1017): only a report with a complete frozen
  snapshot, a real Claude map/reduce (source:"model", modelCalls>0, a served model) and every
  citation bound to a section row it carries may hold the pointer. A deterministic
  (\`--no-model-synthesis\`), partial, empty, failed or cancelled report writes its report WITHOUT
  moving latest — \`run.json\`'s \`latestPromotion\` names why. Phase 1 boundary: ⛔ no raw LLM / HTTP
  completion provider, ⛔ no new driver kind, ⛔ the two batch roles are NOT merged. Full reference:
  docs/references/semantic-report-planes.md.

  Output (always JSON; \`--json\` is accepted and is a no-op):
    { command, schema, generatedAt, root, workspaceScope, model, contract,
      snapshot, shapeStates, sections, cache, tasks, evaluated, reason }

    contract       The VERSIONED contract this plan was computed under — canonicalization,
                   extraction, prompt/schema and object/index schema ids, the min section content
                   floor, and the per-shape slot tables (GENERATED from kernel/shape-sections.ts).
    shapeStates    {recognized, unrecognized-shape, missing-shape, tasksWithoutShape[]}.
                   ⛔ \`unrecognized-shape\` (has ## headings, none is a registered shape carrier) and
                   \`missing-shape\` (no ## heading at all) are INDEPENDENT states — neither is
                   "recognized shape with 0 sections", and neither is counted in \`sections\`.
    sections       {total, hit, miss, deferred, tombstoned, dangling, partition, bySlot,
                   deferredSections[]}. \`total\` is every canonical section instance in the snapshot;
                   \`partition\` asserts total === hit+miss+deferred+tombstoned+dangling.
                   \`deferred\` = a real section whose content is below the extraction floor (nothing
                   to extract), NOT a miss; \`tombstoned\` = a deletion fact (never resurrected as a
                   hit); \`dangling\` = an index entry whose object is unreadable.
    cache          {scope, layout, objects, tombstones, index:{state,reason}, rebuildable, rebuild}.
                   \`rebuild\` is a DRY rebuild of the two fact dirs (objects/ + tombstones/), so
                   「可重建」 is computed. index.state is ok | absent | unreadable (never collapsed).
    evaluated      false ⇔ the reading could not be taken — e.g. the Provider returned tasks with no
                   body text (every task would falsely read \`missing-shape\`), or the index is
                   unreadable AND the fact dirs cannot repair it. Then \`reason\` names it and the
                   exit code is 1. ⛔ never read \`sections.total\` as coverage when this is false.

  --model <namespace>  The served-model namespace fingerprints are computed under. Default
                       \`unassigned\` — a real namespace no extraction is written under by accident, so
                       a plan cannot hit objects produced by a real model.
  --summary            Omit each task's per-section rows (counts are always kept). Bounds the output
                       for a large store; this is the MCP surface's default.
  --rebuild            WRITE the derived index while probing rebuildability (default: dry probe).
  --root <path>        Workspace root (default: discovered via .quay/config.yml from cwd).
  --answer-protocol <v4|compact>
                       WHICH ANSWER CONTRACT the plan is derived under, and (on \`run\`) which one the
                       run speaks. Default \`v4\`: absent, today's prompt bytes, codec and recorded
                       producer identity are EXACTLY unchanged. \`compact\` moves the prompt, the codec
                       and the producer identity TOGETHER — it is not a decode-time switch, because
                       the plan's shard hashes are built from the prompt bytes. The PLAN must be
                       built under the same contract as the run it feeds
                       (\`report plan --answer-protocol compact\` ⇒ \`report run --answer-protocol
                       compact\`); preparing a compact run over a v4-shaped plan is refused by name
                       (\`handoff-plan-mismatch\`), and an execution that names a contract other than
                       the one its accepted plan recorded is refused by name
                       (\`answer-protocol-mismatch\`) ⛔ never 「execute wins」. An unreadable value is a
                       usage error (\`answer-protocol-unknown\`) — ⛔ never a silent v4.

  \`report run\` freezes the WHOLE task store once (title/status/labels/depends_on/body), reuses the
  content-addressed extraction cache, plans a CJK-aware recursive map/reduce inside the context and
  output budget, and writes an IMMUTABLE report under .quay/reports/runs/<runId>/report.json plus
  its run.json. With \`--model <ns>\` the map/reduce phases run through the workspace's Quay Claude
  launcher (\`launchArgv\` → one host process per shard, prompt on stdin); the report then carries
  \`modelSynthesis\` (source/modelCalls/reusedShards/servedModel/actualTokens) and every attempt is in
  run.json's \`modelCalls\`. \`--no-model-synthesis\` pins the zero-model path while still choosing a
  namespace: sections without an extraction are carried as cited section items, never as invented
  claims, and \`usage.unavailable:true\` is that reading, not a failure. A model run whose launcher
  host cannot be resolved FAILS — it never silently degrades into a deterministic report. Per-call
  bounds: \`--model-timeout-ms\` (per shard), \`--model-max-wall-ms\` (whole map/reduce stage),
  \`--model-concurrency\` (shards in flight), \`--model-retries\` (bounded retries of a failed shard).
  A completed shard is cached under .quay/reports/model-shards/<snapshotId>/ so a retry run re-calls
  ONLY what failed. A task edit after the freeze makes the report \`stale\` — the old report is
  retained and \`validate\` says so; it is never overwritten. \`--detach\` freezes + queues and runs
  the executor in a detached child (log: runs/<runId>/execute.log; the synthesis plan is frozen into
  the run manifest, so the child executes what the caller asked for).

  Exit codes: 0 = an evaluated reading (a succeeded report, a readable status, or a validated
  report — \`stale\` included); 1 = a failed run / an unreadable carrier / a refused namespace;
  3 = NOT-EVALUATED (no such run/report, a queued run, or a cancelled run — nothing to read);
  2 = usage error.
`);
  } else if (sub === "semantic" || sub === "warmup") {
    process.stdout.write(`quay semantic warmup — the operator-controlled CONTINUOUS drain of the workspace's
dirty semantic sections (task gap-quay-semantic-warmup-continuous-drain, GOAL-920)

Usage:
  quay semantic warmup plan    [--root <path>] [--batch-size N] [--served-model <m>] [--transport <claude-code|http-anthropic>] [--prompt-variant <id>] [--json]
  quay semantic warmup start   [--root <path>] [--batch-size N] [--max-concurrency N] [--served-model <m>] [--transport <claude-code|http-anthropic>] [--prompt-variant <id>] [--json]
  quay semantic warmup status  <runId> [--root <path>] [--json]
  quay semantic warmup pause   <runId> [--root <path>] [--json]
  quay semantic warmup resume  <runId> [--root <path>] [--json] [--detach] [--transport <claude-code|http-anthropic>]
  quay semantic warmup cancel  <runId> [--root <path>] [--reason <text>] [--json]

  The periodic \`task-semantic\` routine drains at most max_sections per ROUND and waits a full
  interval (floor 60 minutes) between rounds. \`semantic warmup\` is the explicit cold-start drain:
  \`start\` freezes the workspace's eligible section set ONCE, then runs bounded rounds back-to-back
  (no interval wait) until the frozen set is drained or the run hits a NAMED terminal.

  plan     ZERO model calls. Reads the whole store through the Provider ABI, reports
           eligible/hit/miss/deferred/tombstoned/dangling counts, the cache namespace the run
           would write under, and the frozen order's head (task updatedAt newest-first, then the
           durable firstDirtyAt aging key). Writes nothing.
  start    Freezes the snapshot under .quay/semantic-cache/warmup/<runId>/ and returns the runId
           IMMEDIATELY, spawning the drain process (the plugin runner that owns the launcher).
           ⛔ The returned runId is the persistent carrier: \`status\` reads it.
  status   Reports snapshot counts, completed/total, dirty, failed (attempts exhausted), deferred,
           retryable, interrupted attempts, calls and the launcher's usage readings. Coverage is
           COMPLETE only when the run completed AND every frozen target has a cached object.
           Also reports the run's PROVENANCE — job/role/declaredModel/transport, read from the same
           run.json + journal the drain writes (\`null\` ⇔ no call has recorded it yet; that is not a
           default triple).
  pause    Idempotent. The drain stops between batches; in-flight sections finish and their
           attempts are recorded.
  resume   Continues a paused/interrupted run from its journal (completed objects are skipped, not
           re-called). Idempotent on a running run. ⛔ A CANCELLED run cannot be resumed under its
           old runId — start a new run instead.
  cancel   Idempotent and terminal. Completed cache objects stay reusable.

  Transport: \`--transport\` selects HOW a batch call is carried. The default, \`claude-code\`, is the
  hardened launcher (one \`claude -p\` process per call, prompt on stdin, stream-json answer).
  \`http-anthropic\` POSTs the SAME prompt straight to \`$ANTHROPIC_BASE_URL/v1/messages\` with
  \`$ANTHROPIC_AUTH_TOKEN\` / \`$ANTHROPIC_API_KEY\` and the extraction role's declared model — pure
  inference without a process per call. ⛔ It is OPT-IN ONLY and NOTHING about the ask changes:
  prompt, per-item parse/validation and the single-item retry are identical on both carriers, and a
  429/timeout is a NAMED failed call (HTTP_429_RATE_LIMITED / HTTP_TIMEOUT_AFTER_<n>MS), never a
  silent backoff loop. \`resume\` inherits the carrier the run was launched with unless re-specified.

  ── OPT-IN ROLLOUT CONFIG (task gap-model-batch-transport-rollout, GOAL-929 T6) ────────────────

  A workspace can declare the opt-in in .quay/config.yml instead of typing a flag per invocation.
  The carrier and the prompt are the SAME seam either way — the config is not a second code path:

    loop:
      semantic_warmup:
        transport: claude-code | http-anthropic | http-openai
        prompt_variant: default | conservative-granularity/v1 | conservative-granularity/v2
        prompt_variant_judge: <path of a quality-judge report>

  transport        Absent ⇒ \`claude-code\`, the PRODUCTION default (and the spawned runner argv then
                   carries no \`--transport\` token at all, exactly as before). \`--transport\` outranks
                   the declaration. \`http-openai\` is a DECLARED name with no carrier in this build:
                   it is refused by name (WARMUP_TRANSPORT_NOT_IMPLEMENTED), ⛔ never aliased onto
                   another wire format and never silently replaced by the default.
  prompt_variant   Absent / \`default\` ⇒ the production prompt, byte-for-byte. Any other value is
                   ENABLED ONLY BY THE QUALITY JUDGE: the report at \`prompt_variant_judge\` (default
                   \`docs/analysis/goal929-quality-judge.json\`) must carry \`decision.verdict: pass\`
                   AND name that exact variant as its rollout candidate — a pass is attributable to
                   the prompt text it measured and licenses no other. An ABSENT or unreadable report
                   keeps the production prompt and says so (\`evaluated: false\`); a FAILING one keeps
                   it too. The \`--prompt-variant\` flag goes through the same gate (a flag is not a
                   way around the judge) and applies to plan/start only: a run's variant and cache
                   namespace are FROZEN in its contract at \`start\`.
  Rollback         ONE config edit: delete the key(s) (or set transport: claude-code, prompt_variant:
                   default). An existing run keeps the carrier/variant it was started with; start a
                   new run. ⛔ A malformed declaration (typo, number, empty string, non-mapping
                   section) REFUSES plan/start by name — a valid flag does not repair it — because a
                   half-read config that quietly drains a cold workspace over the wrong carrier (or
                   under an unjudged prompt) is the failure this surface exists to prevent.

  Batching: one request carries up to \`--batch-size\` (default 10 — DEFAULT_WARMUP_BATCH_SIZE) sections;
  each answer is matched and validated PER ITEM, a valid item is cached immediately, and only the
  missing/malformed items are retried as single-section requests (2 attempts max —
  DEFAULT_WARMUP_MAX_ATTEMPTS). \`--max-concurrency\` (default 4 — DEFAULT_WARMUP_MAX_CONCURRENCY)
  bounds the batch calls in flight per round; one call's own bound is 120000 ms
  (WARMUP_CALL_TIMEOUT_MS) and a round's wall bound is 600000 ms (WARMUP_ROUND_WALL_MS): work not
  started is DEFERRED and named, never dropped. ⛔ The four values above are stated here as literals
  because this file is loaded by EVERY invocation (the lanes/suite precedent); their ONE definition
  point is packages/quay/src/cli/semantic-warmup.ts, and a change there must move these numbers.

  Carriers (gitignored, under .quay/semantic-cache/warmup/<runId>/):
    snapshot.json  frozen inputs (write-once)
    run.json       lifecycle + counters + round summaries (atomic rewrite)
    journal.jsonl  append-only attempt ledger (attempt-start BEFORE the call, attempt-end after)

  ── JOB / ROLE / CONTROL PLANE (GOAL-923 S2/S3/S4b) ───────────────────────────────────────────

  A warmup run's model calls are a batch JOB, not a task session: the job is
  \`semantic-extraction\` ("what is being done") and the profile role it is launched as is
  \`semantic-extractor\` ("who is launched"), declared in .quay/profiles.yml (Phase 1: profile
  \`llm-default\`, an identity mirror of \`worker-default\` — the job's provenance changes; its
  behaviour, prompt and result do not). The run head and every batch journal record carry
  {job, role, declaredModel, transport}; a call whose role is missing from the carrier FAILS CLOSED
  (it never falls back to a shared profile), and the cold start stays an operator batch.

  Control plane: \`semantic status\` — i.e. \`quay semantic warmup status <runId>\` — is the
  AUTHORITATIVE reading, including the provenance quadruple (null ⇔ no call has recorded it yet,
  ⛔ never a default triple). \`driver status --all\` projects the SAME carrier READ-ONLY as its
  \`semantic\` row (⛔ not a driver kind — no supervisor, nothing to start/stop) and keeps five
  states apart: absent | not-evaluated | active | completed | failed, with \`carrierState\`
  preserving the carrier's own word (running|paused|completed|failed|cancelled) and a field it
  could not read as \`null\` WITH a reason, never 0/false. Phase 1 boundary: ⛔ no role merge, ⛔ no
  raw LLM / HTTP completion provider, ⛔ no new driver kind. Full reference:
  docs/references/semantic-report-planes.md.

  ── MULTI-WORKSPACE COORDINATION (task gap-quay-multi-workspace-warmup-coordinator) ──────────

Usage:
  quay semantic warmup projects plan   --manifest <path> [--root <path>] [--json]
  quay semantic warmup projects start  --manifest <path> [--root <path>] [--batch-size N]
                                       [--max-rounds N] [--call-budget N] [--json]
  quay semantic warmup projects status [runId] [--root <path>] [--json]
  quay semantic warmup projects pause  [runId] [--root <path>] [--json]
  quay semantic warmup projects resume [runId] [--root <path>] [--json]
  quay semantic warmup projects cancel [runId] [--root <path>] [--reason <text>] [--json]

  A workspace-local cap does NOT multiply safely: four projects configured for concurrency 16 can
  launch 64 Claude subprocesses. \`projects\` takes an explicit manifest of workspace roots and runs
  ONE host-wide coordinated warmup over them.

  The manifest (JSON, or YAML) is a list, or an object with a \`workspaces\` list; each entry is a
  root string or {name, root, served_model, max_concurrency, enabled}. Top-level
  \`global_max_concurrency\` (default 16 — DEFAULT_PROJECTS_GLOBAL_MAX_CONCURRENCY),
  \`workspace_max_concurrency\` (default 8 — DEFAULT_PROJECTS_WORKSPACE_MAX_CONCURRENCY) and
  \`batch_size\` (default 10) may be set; \`--global-max-concurrency\` / \`--workspace-max-concurrency\`
  override them for one invocation.

  plan     ZERO model calls, ZERO writes. Canonicalises every root (realpath), refuses duplicate
           realpath / duplicate name roots, reports each workspace's task/section snapshot, cache
           coverage, requested / effective (guaranteed) / ceiling concurrency and the aggregate slot
           plan. Roots that cannot be read are INDEPENDENT not-evaluated rows — the readable ones
           are still planned.
  start    Freezes the host-level run under .quay/semantic-cache/warmup-projects/<runId>/ and returns
           the runId immediately, spawning the coordinator process (the plugin side that owns the
           launchers). Each workspace gets its OWN warmup run under ITS
           .quay/semantic-cache/warmup/<runId>/ — those carriers stay authoritative for progress.
  status   Folds each workspace's OWN carrier (completed/total, calls, coverage) and reports the
           host-wide peak in-flight, the per-workspace peaks and the fairness reading. A workspace
           is COMPLETE only when its coverage is complete AND its post-run eligible count is 0;
           an unmeasured count is never complete.
  resume   Re-verifies every frozen realpath first (a retargeted symlink is isolated by name), then
           continues from each workspace's own journal — completed sections are NOT re-called.
  cancel   Idempotent and terminal; a cancelled coordinated run cannot be resumed (start a new one).

  Exit codes: 0 = an evaluated reading; 1 = a refused manifest / failed operation; 2 = usage error;
  3 = NOT EVALUATED (no usable workspace, no such coordinated run).
`);
  } else {
    process.stdout.write(`Usage: quay ${sub} [...]\nRun \`quay --help\` for full usage documentation.\n`);
  }
}
