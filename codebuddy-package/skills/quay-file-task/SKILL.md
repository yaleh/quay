---
name: quay-file-task
description: "Record a NEW quay task (any shape: contract/finding/plan/proposal — not just directives) in THIS workspace's task store via task_write, from content already discussed/decided in the active conversation or handed over as an already-drafted spec (a director/manager instruction relayed verbatim, a bug report with a proposed fix). This is the step BEFORE `author`: creating the todo-status task object itself, not advancing an existing one. Validates shape-aware four-artifact completeness (MIN_SECTION_CHARS=40, ready-pool-check.ts SHAPE_REGISTRY), Touches discipline (specific files not bare directories, self-touch, test files), and dedup-by-mechanism (not by symptom keyword) before writing. Prefer already-drafted content verbatim over re-authoring it. Not for label:directive tasks (use quay-directive) or for editing an existing task (use author / quay-task-operator). Also checks for open tasks sharing Touches files (merge candidates) and carries granularity guidance. Invoke with a short title hint; Claude Code: /quay-file-task, Codex: $quay-file-task, agy: /quay-file-task."
allowed-tools: Bash, Read, Write, Edit
---

# quay-file-task

## Host mapping

This skill ships in all four host packages (`plugin/hosts.json` → `portableSkills`). The Method
below is host-neutral; only the harness spellings differ:

| Capability | Claude Code | Codex | agy | CodeBuddy |
|---|---|---|---|---|
| invoke | `/quay-file-task` (or `Skill(quay-file-task)`) | `$quay-file-task`, or read `SKILL.md` and follow it | `/quay-file-task`, or read `SKILL.md` and follow it | `/quay-file-task`, or read `SKILL.md` and follow it |
| subagent | not used by this skill (the task ABI is written from this session) | same — serial in-session | same — serial in-session | same — serial in-session |
| cross-session | `ListAgents` → `SendMessage` | not available — do the work in this session | not available — do the work in this session | not available — do the work in this session |
| MCP | `mcp__plugin_quay_quay__task_write` etc. (plugin auto-registers) | the quay MCP tool `<tool>` (server registered as `quay`) | the quay MCP tool `<tool>` from the user-level server (`agy mcp add quay node ~/.local/share/quay/quay.js mcp`) | the quay MCP tool `<tool>` from the user-level server (`codebuddy mcp add-json -s user quay '<server-json>' (~/.codebuddy/.mcp.json)`) |
| plugin root | `${CLAUDE_PLUGIN_ROOT}/…` | the package root (sibling of `.codex-plugin/`) | the agy plugin dir, or the stable dist `~/.local/share/quay/quay.js` | the installed package dir, or the stable dist `~/.local/share/quay/quay.js` |

    detect  :: Workspace → TaskStorePrefix                                        -- .quay/config.yml resolution, same as quay-directive
    dedup   :: MechanismKeyword × ExistingTasks → Duplicate?                       -- grep by MECHANISM, not symptom (dedup-tasks-by-mechanism-not-symptom)
    author  :: ConversationContext × DraftedSpec? → {shape, artifacts, Touches}     -- shape-aware; prefer already-drafted content verbatim
    id      :: Title × ExistingIds → TaskId                                        -- kebab-slug, collision-checked, `gap-<slug>` default family
    create  :: {...} → task_write(status: todo, labels, extra.schema) → CanonicalTask
    verify  :: CanonicalTask → task-schema-check.ts + artifactsComplete() readback  -- exit 0 / missing=[] required before commit
    land    :: CanonicalTask → git add tasks/<id>.md && commit (worktree hygiene as quay-directive step 8)

Generalizes `quay-directive`'s TASK-CANONICAL discipline (DIR-028 / Plan A: the task IS the
record, no side file, no projection) to non-directive tasks — the everyday case of filing a
`gap-*` defect, optimization, or execution task. Fills the step BEFORE `author`: `author`
advances an EXISTING `todo` task to `ready`; this skill creates the `todo` task object in the
first place. If the task already exists, do not use this skill — use `author` (still `todo`) or
`quay-task-operator` (any human-authorized edit to an existing task).

## When content is already fully drafted (the common case)

The request handed to you frequently already contains the complete task body — a director/human
instruction relayed verbatim ("请立案，任务体全文如下…"), or a diagnosis you or a peer already
wrote out in full. **Prefer that content verbatim over re-deriving it** — do not paraphrase or
re-author a spec someone already wrote carefully; your job in that case is validation +
mechanical filing (steps 2-7 below), not authorship. Only fall back to drafting fresh content
(part of step 3) when you were asked to file something from a bare finding/gist with no
ready-made body.

## Steps

1. **Locate the task store.** Same resolution as `quay-directive`: find `.quay/config.yml`
   upward from cwd; if none, STOP and say so. This workspace's own `tasks_dir` (from the enabled
   provider's config) is the target — never a hardcoded path.

2. **Dedup check — by MECHANISM, not by symptom keyword.** Before drafting/accepting content,
   search existing tasks (`task_list --json`, or grep `tasks/*.md`) for one naming the SAME
   underlying mechanism — e.g. "doc-check 结果未缓存" and "doc-check 每轮重跑" are the same
   mechanism under different symptom wording; grep the *mechanism* term, not the reporter's
   symptom phrasing. A real duplicate → STOP, point to the existing task id, do not file a
   second one. A related-but-distinct task (different mechanism, same area) → proceed, and note
   the related id in the new task's Proposal/Finding for traceability — **and when that backlink
   paragraph also carries a gating word (`阻塞` / `前置` / `depends_on` / `先落地` / `先完成` …),
   open the paragraph with the marker `<!-- dedup-ref -->`** (its own first thing on the line, no
   leading prose). The two conventions otherwise fight: `ready-pool-check.ts`'s `prosePrereqGap`
   fail-closed gate reads a gating word as a prerequisite DECLARATION, so a traceability backlink
   written to satisfy THIS step could silently make your new task promotion-ineligible — it stays
   at `todo` while `quay task check` reports `ok:true`. The marker makes the paragraph read as
   traceability only, so no id in it is taken as a prereq. It is paragraph-scoped and anchored at
   the paragraph start, so keep the marker outside any quoted text (quoting it mid-sentence
   exempts nothing). Verify before landing: `node --experimental-strip-types
   ${CLAUDE_PLUGIN_ROOT}/scripts/dist/ready-pool-check.js --json` must show your id with an empty `prosePrereqGap`
   (or absent from `candidates[]`) — if it shows refs you did not mean as prerequisites, either
   add the marker or rewrite the sentence as a denial.

2a. **A `done`/`superseded` claim of a REGRESSED criterion is NOT a duplicate — and a dedup stop
    is never silent.** When the request hands you a duty keyed to an existing goal criterion (it
    names `goal_ac: <AC>` and says the criterion is FALSE RIGHT NOW while the work that claimed it
    is already finished — the driver's regressed arms `workable` / `standing-violated` /
    `active-goal-violated` / `frozen-violated`), step 2's "same mechanism ⇒ duplicate" test does
    NOT apply to a `done`/`superseded` claim of that same AC. `done` means "merged", not "the
    defect is gone from the current source" — for a criterion that is false now, that finished
    task is evidence the earlier fix did not hold, so file the new task (say in its body why the
    earlier fix did not hold) instead of stopping. Two legitimate alternatives, and **both must
    be reported, never silently taken**:
    - an **in-flight** claim (`todo`/`ready`/`needs-human`) of the same `goal_ac` — a real
      duplicate: report its id and stop;
    - the red is something no worker can change (a measurement waiting on the world or on a human
      ruling) — file the task carrying `goal_ac:` anyway and move it to `status: needs-human`
      with a body saying what only a human can decide. Filing NOTHING is not this branch: a
      needs-human CARRIER must exist.
    **Never terminate a filing request with a bare "duplicate".** Name the mechanism AND the
    existing task id in what you report back. A silent stop leaves the criterion with no executor
    and the caller re-sends the request (the driver records it as a dead end and escalates to a
    human after a second one), so an unstated dedup is never the cheap option it looks like.

2b. **Merge-candidate check (granularity).** Step 2 asks "is this the same mechanism?". This
    step asks a different question: "is an open task already going to run on the same files?"
    Answer it with the shipped instrument, not by hand — it takes the draft Touches and returns
    the open (`todo`/`ready`) tasks whose **`## Touches`** declare at least one of the same
    substantive source files, plus, per file, the history of already-landed tasks that touched it:

        node ${CLAUDE_PLUGIN_ROOT}/scripts/dist/task-granularity-advice.js \
          --touches <path> [--touches <path> ...] --json

    (`--task <id>` reads an existing task's own `## Touches` instead.) Read `peers[]` — that is the
    decision input. `mentions[]` is a separate list of open tasks that merely *name* a file in
    prose without declaring it; they are NOT merge candidates (the scheduler serializes on
    Touches), but they are shown so the two are never confused. `perFile[]` gives each file's
    landed-task count, median changed lines and median worker rounds — the history reference for
    "has this file been a rework magnet?". Non-substantive paths (`tasks/`, test files, and generic
    registries such as `capability-catalog-declarations.json`, `sh-census-baseline.json`,
    `freshness-producers.json`, other baselines) are excluded from the overlap test by the tool, so
    you do not have to remember to skip them. ⛔ From inside a task worktree pass
    `--root <main checkout>`: the task store, the git landing history and
    `.quay/worker-outcome.jsonl` all live in the main checkout, not in your worktree.

    **Fallback (only if the script cannot run):** the raw recipe, one source file at a time —

        grep -lF -- "<path>" tasks/*.md | xargs grep -lE '^status: (todo|ready)$'

    (`xargs` exits 123 when nothing matches; that means "no peer", not a failure. The grep also
    matches prose mentions — the script's `mentions[]` is that same set, split out for you.)

    Tasks whose Touches overlap are serialized by the scheduler, so merging them costs no
    parallelism and saves one per-task fixed cost (see "Granularity" below). Decide, and write ONE
    line in the Proposal/Finding naming the decision — open that paragraph with
    `<!-- dedup-ref -->` (step 2) if it names the peer's id:
      - **merge** — fold this work into the peer (edit the peer via `quay-task-operator`; do not
        file a second task);
      - **separate** — file it, with a reason ("kept separate: independent acceptance / peer is
        already `ready` and about to dispatch / …");
      - **none found**.
    If the content was handed to you already fully drafted, do not rewrite it to merge — report
    the peer to the requester and let them decide.

3. **Pick the shape and draft/accept content accordingly.** This workspace's todo→ready gate is
   shape-aware (`${CLAUDE_PLUGIN_ROOT}/scripts/dist/ready-pool-check.js`'s `SHAPE_REGISTRY`, mirroring quay-native's
   `store.ts`): a task's four artifacts are its OWN shape's registered sections, not always a
   literal `## Contract`. Pick the shape that matches what's actually being filed — do not
   force-fit one shape onto content that is naturally another:
   - **`finding`** — a diagnosis/observation with no prescribed implementation:
     `## Finding` (the evidence) + `## AC` + `## DoD`. No plan dimension.
   - **`proposal`** — an approach with no separate staged plan (the common case for a
     single-leaf `gap-*` execution task): `## Proposal` + `## AC` + `## DoD`.
   - **`plan`** — an approach that needs a distinct staged plan:
     `## Proposal` + `## Plan` + `## AC` + `## DoD`.
   - **`contract`** — a directive-flavored task carrying a human ruling as its proposal-slot:
     `## Proposal` (or `## 人的裁定`) + `## Contract` + `## AC` + `## DoD`.
   Every section must clear **40 non-whitespace characters** (`MIN_SECTION_CHARS`,
   `ready-pool-check.ts`) — a heading followed by a placeholder word is not an artifact and fails
   the gate silently (`missing: [...]`) at the next promotion check, not at filing time. `## AC`
   MUST be a checklist of `- [ ]` items, each mechanically checkable (a command + exit code, or an
   equivalently mechanical grep/query — never a bare prose claim). `## DoD` states the
   real-landing bar (an object actually operated through the mechanism — artifacts/fixtures are
   necessary-not-sufficient, DIR-026 Reading A), not "tests exist."
   - **An AC the executor structurally CANNOT satisfy must carry the `（待外部）` annotation, at the
     item's first-line end.** If the item's own text says a human must supply/write it (`人工关卡` /
     `只能由人写入` / `执行者不得代写`), or it can only be satisfied after this task lands
     (`合入 develop 之后` / `落地后实测`), then leaving it unannotated makes the task
     promotion-INELIGIBLE and burns rounds: the todo→ready gate (`ready-pool-check.ts`
     `judgeUnsatisfiableUnannotatedAc`) now blocks it, and even if it reached `ready` a worker would
     finish everything else and every round would end「AC 未全勾」with the whole round discarded
     (gap-executor-unsatisfiable-ac-unannotated-burns-rounds). Write the annotation yourself:
     `- [ ] …该行只能由人 yale 写入（待外部）`. ⛔ Never let a worker add the annotation to an AC it
     was given — self-annotating is a self-exemption, not a fix.

4. **Write `## Touches`.** List the SPECIFIC files this task will touch — never a bare directory
   (a directory-level Touches asymmetrically locks concurrent work and fails the narrowness
   check downstream). Include:
   - the concrete source/script files the implementation will change,
   - the test file(s) that will cover it (a Touches list with no test file is incomplete),
   - **the task's own file** (`tasks/<id>.md`) — self-touch, otherwise the task's own status
     flip can't be attributed to itself.
   If the task adds a new shipped `plugin/scripts/*.ts`, also touch its capability-catalog entry
   and outline registration — a new script file trips three registration gates
   (outline + capability-catalog + laydown; the declaration entry goes in
   `plugin/scripts/capability-catalog-declarations.json` — the catalog's DATA half, which is what
   `select-static-checks-for-touches.ts` requires in Touches — and the entry form is documented in
   the `plugin/scripts/capability-catalog.sh` header) —
   name all three in Touches, not just the script itself.

5. **Compute the id.** Default family is `gap-<kebab-slug>` (defect/optimization/execution
   tasks); use a different family ONLY when the workspace's own convention calls for one (e.g.
   `DIR-NNN` belongs to `quay-directive` — do not invent a directive under this skill). The slug
   is a short, mechanism-naming kebab-case phrase, not a generic restatement of the symptom
   (mirrors step 2's dedup discipline — a well-named id makes the NEXT dedup check cheaper).
   Confirm the candidate id doesn't already exist (`task_get <id>` → not-found, or
   `tasks/<id>.md` absent) before using it — id collision silently overwrites.

6. **Create the task.** `task_write` (MCP, preferred) with `id`, `title`, `status: todo`,
   `labels: [gap]` (add `defect` when it's a bug/regression; omit for pure optimization/spec
   work — match the label pattern of comparable recent tasks in this store), `extra: {schema:
   "execution"}` (the marker most `gap-*` tasks in this store carry; use `schema: "v1"` only when
   this task is itself a directive-flavored `contract`-shape task, matching `quay-directive`'s own
   marker), `body` = the shape-appropriate content from steps 3-4. Read it back (`task_get`) and
   show the result.

7. **Self-check BEFORE landing.** Run the shipped schema check and require exit 0:
   `node ${CLAUDE_PLUGIN_ROOT}/scripts/dist/task-schema-check.js tasks/<id>.md` (or, when installed as a plugin,
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/dist/task-schema-check.js" ...`). A FAIL means fix the task
   body, not the script. Then independently confirm shape-aware completeness the same way the
   promotion gate will — `"$QUAY_CLI" task check <id> --json` — the CLI-surfaced equivalent of
   `artifactsComplete()`/`detectShape()` in `${CLAUDE_PLUGIN_ROOT}/scripts/dist/ready-pool-check.js` — its `missing`
   must be `[]`. Do not commit on a non-empty `missing`.

   Resolve `QUAY_CLI` from the host table above, exactly as `quay-task-operator`'s
   "MCP-first, CLI-fallback" section does: Claude Code → the plugin's
   `scripts/resolve-quay-cli.ts --project "$PWD" --field cli`; agy/Codex → the stable dist
   `~/.local/share/quay/quay.js`; neither ⇒ report `not-evaluated` and stop. ⛔ NEVER the author's
   `packages/` checkout of the CLI — a consumer workspace has no `packages/` tree (it fails with
   `Cannot find module`).

8. **Land it — no worktree needed, on either kind of host; commit directly.** Every mutation
   this skill makes goes through `task_write` (MCP) — never a raw `Edit`/`Write` on the task
   file — and that is what settles where things land, not which kind of session is calling.
   `task_write` reaches the workspace's task store through the running quay MCP server, which is
   bound to a fixed root at server-launch time (this workspace's `.mcp.json` — the shared
   checkout). **It does not follow the calling session's cwd or an isolated worktree.** This was
   verified empirically, twice, not assumed: from an unconstrained session with no isolation in
   effect, and separately from a spawned subagent that had `EnterWorktree`-isolated itself into a
   private worktree — in BOTH cases the file `task_write` created landed in the shared checkout's
   `tasks/`, never inside the isolated worktree's own copy (`ls`/`git status` confirmed empty in
   the worktree, present and untracked in the shared checkout, in both runs).
   So: whether or not the invoking session is subject to a worktree-isolation guard for raw file
   edits (a spawned subagent commonly is; a persistent interactive session commonly is not) —
   **that guard does not gate this skill's own mutation path, because this skill never calls
   `Edit`/`Write` on the task file.** After `task_write` succeeds, commit directly against the
   shared checkout's own current branch: `git add tasks/<id>.md ... && git commit -m "tasks: 立案
   <id>（<one-line why>）"`. This also does not require isolating first — a plain Bash `git commit`
   against the shared checkout was confirmed to succeed even from a session whose `Edit`/`Write`
   tool calls to that same checkout were refused (the guard is scoped to the edit tools, not to
   Bash/git). No `EnterWorktree`, no manual `git worktree add`, no merge-back — that machinery is
   for CODE changes (`Edit`/`Write` against `plugin/*`, `packages/*`, etc.), which this skill never
   performs. (One tool-level wrinkle worth knowing if you ever DO need to isolate for something
   else in the same session: `EnterWorktree` refuses to run from a subagent that was spawned with
   a pinned/overridden cwd — "it would mutate the parent session's process-wide working directory"
   — the fallback in that case is a manual `git worktree add`, not a reason to force one here.)

   Scope the commit to ONLY the task file(s) this step authored (plus any capability-catalog/
   outline registration named in step 4) — never `git add -A`. If the checkout has unrelated dirty
   files, leave them untouched.

   *Do not treat today's binding as eternal.* If some future host wires `task_write` to actually
   follow the caller's cwd, this guidance would be wrong for that host. Re-verify with the same
   test before trusting either claim: write a task, then check with `ls`/`git status` in BOTH the
   shared checkout and any worktree you happen to be in — whichever one actually has the file
   tells you the real answer for that host, not this paragraph.

## Granularity

Make a task as large as one coherent mechanism or deliverable (below ~300 changed lines, prefer
merging into a related open task — step 2b); there is no size-based upper limit. Split only for a
reason other than size: an AC that can only be satisfied after another part lands, or genuinely
separate deliverables (different mechanisms, independent acceptance). Splitting to run parts in
parallel adds total worker time and is not a throughput gain. Do not use the number of Touches
entries, ACs, or AC types as a split trigger — none predicted rework.

**Read `references/granularity.md` when** you are deciding whether to split or merge a task — it
carries the dated cost measurements (landing-round cost, failed-round rate, worker-hours per 1000
changed lines by size bin), the caveats, and the `--report` command that regenerates every figure.
The numbers there are a dated reading, not a rule.

## Notes

- **Not for directives.** A `label:directive` task (a recorded human ruling with a `DIR-NNN` id)
  goes through `quay-directive`, not this skill — that skill's id scheme, `extra.dirStatus`
  lifecycle, and Resolution-append convention are directive-specific and don't apply here.
- **Not for advancing an existing task.** If the task already exists at `todo`, use `author`
  (write/complete its artifacts) instead of re-filing. If it exists at any status and needs an
  authorized edit, use `quay-task-operator`.
- **Prefer verbatim over re-authoring.** When the requester already wrote the full task body,
  copy their content through steps 3-4's validation rather than rewriting it in your own words;
  only fix genuine gaps (a missing Touches self-touch, a section under the 40-char floor, an
  unresolved dedup hit) — do not editorialize content someone already approved upstream.
- **Do not invent content.** A bare title hint does not authorize fabricated Proposal/Finding
  text — if nothing substantive was discussed or handed to you, stop and say so (same rule as
  `quay-directive`).
