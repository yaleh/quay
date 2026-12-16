---
name: quay-recover-dispatch
description: "Human-triggered RECOVERY DISPATCH for a task a human explicitly asks to re-send / resume: reads the task's status, its blocking reason and the driver state; TRIAGES a gate refusal (genuine unmet AC vs. a misjudged/stale reading); and only when the readiness conditions actually hold performs a CAS transition needs-human → ready (or → todo when re-authoring/promotion is needed) through the task ABI, then hands the task to the EXISTING driver. Never ticks AC/DoD, never writes done, never starts a worker or a driver, and is never triggered by cron, a driver, time, or an attempt count. Invoke explicitly (Codex: $quay-recover-dispatch; Claude: /quay-recover-dispatch; agy: /quay-recover-dispatch) with the task id."
allowed-tools: Bash, Read, mcp__plugin_quay_quay__task_list, mcp__plugin_quay_quay__task_get, mcp__plugin_quay_quay__task_check, mcp__plugin_quay_quay__task_write
---

# quay-recover-dispatch

## Host mapping

This skill ships in all four host packages (`plugin/hosts.json` → `portableSkills`). The Method
below is host-neutral; only the harness spellings differ:

| Capability | Claude Code | Codex | agy | CodeBuddy |
|---|---|---|---|---|
| invoke | `/quay-recover-dispatch <task-id>` (or `Skill(quay-recover-dispatch)`) | `$quay-recover-dispatch <task-id>`, or read `SKILL.md` and follow it | `/quay-recover-dispatch <task-id>`, or read `SKILL.md` and follow it | `/quay-recover-dispatch <task-id>`, or read `SKILL.md` and follow it |
| subagent | not used by this skill (the triage runs in this session; the driver it hands off to is a separate process) | same — serial in-session | same — serial in-session | same — serial in-session |
| cross-session | `ListAgents` → `SendMessage` | not available — do the work in this session | not available — do the work in this session | not available — do the work in this session |
| MCP | `mcp__plugin_quay_quay__<tool>` (plugin auto-registers) | the quay MCP tool `<tool>` (server registered as `quay`) | the quay MCP tool `<tool>` from the user-level server (`agy mcp add quay node ~/.local/share/quay/quay.js mcp`) | the quay MCP tool `<tool>` from the user-level server (`codebuddy mcp add-json -s user quay '<server-json>' (~/.codebuddy/.mcp.json)`) |
| plugin root | `${CLAUDE_PLUGIN_ROOT}/…` | the package root (sibling of `.codex-plugin/`) | the agy plugin dir, or the stable dist `~/.local/share/quay/quay.js` | the installed package dir, or the stable dist `~/.local/share/quay/quay.js` |

    recover :: (TaskId, HumanRequest) → RecoveryOutcome
    RecoveryOutcome = Requeued(ready | todo) | StayedNeedsHuman(missingConditions) | Refused(staleOrUnreadable)

λ(taskId: TaskId) → RecoveryOutcome

This Skill owns exactly ONE gap: a task sitting at `needs-human` that a **human explicitly asks
to re-send** has no skill-carrying path back onto the board. `$quay-execute` only covers
`ready → done`; `$quay-task-operator` is a bounded human-control surface whose authority boundary
explicitly forbids status flips. This Skill is the missing route: it re-reads the real state,
triages the refusal, and — only when the conditions genuinely hold — performs the CAS transition
through the task ABI and hands the result to the driver that is ALREADY running.

It is **not** an automatic retry. It is a human-triggered recovery procedure.

## Entry condition — human-triggered ONLY

Enter this Skill **only when a human explicitly says** "re-send / resume / retry / 重发 / 恢复"
for a named task in the active conversation.

- ⛔ It is **not** a cron job.
- ⛔ It is **not** a driver hook and is never called by the worker/promotion driver.
- ⛔ It is **not** time-triggered (no interval, no backoff, no "after N hours").
- ⛔ It is **not** attempt-count-triggered (no retry counter, no "third failure means retry").
- ⛔ There is **no automatic re-enqueue path**: a `needs-human` task stays parked until a human
  asks. (`gap-needs-human-overloaded-two-populations-one-state`, human ruling 2026-09-20:
  `needs-human` deliberately has no mechanically re-enterable path.) This Skill is the explicit
  human act, not a resurrection of that path.

If no human asked in this conversation, STOP and do nothing.

## Steps

1. **read-state** — `task_get <id>`; record the current `status`, the blocking reason
   (the `needs-human` reason / last gate refusal text / last `gate_log` entry). Read — never
   write. Also read the driver state, read-only: `quay driver status --kind worker --json` and
   `quay driver status --kind promotion --json`. Record both readings verbatim.
2. **triage-gate-refusal** — classify the refusal as *genuine unmet AC* or *misjudgement*. See
   "Triage" below. A misjudgement is a MECHANISM defect to report, never a reason to tick an AC
   or to write `done`.
3. **judge-readiness** — decide one of three states: `READY-ELIGIBLE`, `NEEDS-REAUTHOR` (or
   `NEEDS-PROMOTION`), `STILL-BLOCKED`. See "Readiness three-state" below. Name the state and
   the evidence for it.
4. **cas-write** — the status transition goes through `task_write` with `expectedStatus` = the
   `status` read in step 1 (compare-and-swap). Re-read immediately before the write; if the
   on-disk status no longer equals the snapshot, REFUSE (a stale snapshot is a refusal, not a
   retry). ⚠️ Send it as a **status-only write**, or pass `expectedStatus`: the store's park guard
   preserves `needs-human` against a whole-task write that merely carries `status`, and reports
   the substitution on stderr — the deliberate exit is a status-only write or an `expectedStatus`
   match. Map the readiness state to the write:
   - `READY-ELIGIBLE` and the task was previously at `ready` before parking → `status: ready`
     (the `needs-human → ready` current edge, actor `task_write`).
   - `NEEDS-REAUTHOR` / `NEEDS-PROMOTION` → `status: todo` (the `needs-human → todo` retreat
     edge; authoring/promotion happens afterwards, outside this Skill).
   - `STILL-BLOCKED` → **do not write a status**. Stay at `needs-human` and list the missing
     external conditions (the exact resource/decision/owner that is absent). See
     "Stay needs-human" below.
5. **hand-off-to-existing-driver** — after a `ready` write, the task is on the board for the
   worker driver that is already running. ⛔ Do NOT start a worker. ⛔ Do NOT start or restart a
   driver (`start-drivers.ts` is not a step of recovery). If `quay driver status` reports the
   relevant driver is not alive, REPORT that reading and point the human at `$quay-drivers` —
   starting it remains the human's call, never this Skill's action.
6. **stop-after-flip** — once the CAS write lands, STOP. Do not execute the task, do not poll
   for a worker to pick it up, do not re-check in a loop. Optional single verification:
   `task_get <id>` readback must show the status you wrote.
7. **record** — report, in one block: the status read; the triage verdict (genuine vs.
   misjudgement + why); the readiness state; the CAS result (`expectedStatus` old → new, or
   "refused, stale"); and, when blocked, the enumerated missing external conditions.

## Triage (step 2 detail) — a gate refusal is not self-evidently true

The gate refusal text is evidence to be classified, not a verdict to be propagated. Every
refusal falls into one of these families:

| Family | What it looks like | What to do |
|---|---|---|
| **Genuine unmet AC** | a criterion whose required artifact/test/reading is actually absent | NOT recoverable here; keep `needs-human` (or route to authoring) and name the missing work |
| **Stale reading** | `task_check`/gate ran against an old worktree copy or a branch behind the current baseline | report the stale source; do NOT tick an AC to compensate |
| **`task_check` vs. fan-in parser disagreement** | the native `task_check` and the fan-in AC gate disagree (e.g. heading-form/`（draft）` parsing) | report the parser disagreement as a mechanism defect |
| **`（待外部）` / `pass-external` / `not_evaluable`** | the criterion is explicitly waiting on an external supply | NOT done and NOT re-dispatchable by this Skill; enumerate the external dependency |
| **Future-round observation window** | the criterion needs N future production rounds | NOT satisfiable now; keep parked (line-anchored PARKED marker + a runnable unpark check) |

⛔ A misjudgement is **never** repaired by ticking AC. Tick nothing. Writing `done` is not this
Skill's operation under any triage outcome. Report the mechanism defect; a human decides whether
to file a task for it.

## Readiness three-state (step 3 detail)

- `READY-ELIGIBLE` — the task previously reached `ready`; the refusal was not a genuine unmet AC
  (e.g. an infrastructure/transient failure, a misjudged stale reading), and the task body still
  satisfies the author→ready shape. → CAS `needs-human → ready`.
- `NEEDS-REAUTHOR` / `NEEDS-PROMOTION` — the task needs its body/artifacts changed or needs a
  fresh promotion before it can be dispatched. → CAS `needs-human → todo`; the authoring path
  takes over afterwards.
- `STILL-BLOCKED` — a genuine unmet AC or a missing external supply remains. → no status write.

These are three enumerated values, not a boolean: "the gate said no" never collapses into
either "retry it" or "it is broken".

## Stay needs-human (STILL-BLOCKED detail)

When the blocking condition is still real, this Skill's correct outcome is to leave the task at
`needs-human` and **list the missing external conditions** — the exact thing whose absence keeps
it parked (a resource, a human decision, a credential, an upstream artifact, a future round).
The enumeration is the deliverable: a bare "still blocked" is not an outcome.

## Hard boundaries

- ⛔ **Never tick AC/DoD.** Not on a misjudged gate, not on a stale reading, never.
- ⛔ **Never write `done`.** Completion is the fan-in / gate engine's act; this Skill only moves a
  parked task back onto the board.
- ⛔ **Never start a worker or a driver.** No `quay driver start`, no `start-drivers.ts`, no
  spawn of a task worker. A driver that is already running picks the task up from the board.
- ⛔ **Never auto-requeue.** No cron/driver/time/attempt-count trigger, no retry counter, no
  automatic re-entry — the human request is the trigger.
- ⛔ **Never claim more CAS than is real.** `expectedStatus` refuses a stale-status write; it is
  NOT atomic same-status body CAS. Do not claim otherwise.

## Routing

- Implementation and verification of a `ready` task → `$quay-execute`.
- Starting the promotion/worker drivers and the web server → `$quay-drivers`.
- Bounded, human-authorized task administration (fields/labels, no lifecycle authority) →
  `$quay-task-operator`.
