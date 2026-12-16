---
name: quay-task-to-plan
description: Proposal→plan pipeline for development-class milestones — N independent proposals, M13 adjudication, write-back via Provider ABI, milestone plan authoring, convergent plan-check. Invoke with /quay-task-to-plan <task-id>.
allowed-tools: Bash, Read, Write
---

# quay-task-to-plan

## Host mapping

This skill ships in all four host packages (`plugin/hosts.json` → `portableSkills`). The Method
below is host-neutral; only the harness spellings differ:

| Capability | Claude Code | Codex | agy | CodeBuddy |
|---|---|---|---|---|
| invoke | `/quay:quay-task-to-plan` (or `Skill(quay-task-to-plan)`) | `$quay-task-to-plan`, or read `SKILL.md` and follow it | `/quay-task-to-plan`, or read `SKILL.md` and follow it | `/quay-task-to-plan`, or read `SKILL.md` and follow it |
| subagent | `Agent` (`subagent_type: "general-purpose"`) — the DEFAULT for the N proposals and the plan/plan-check | `codex exec "<prompt>"` (a separate process per proposal), **or run the steps serially in this session** | no subagent dispatch — **run the steps serially in this session** (separate processes if the host offers them) | no subagent dispatch — **run the steps serially in this session** (separate processes if the host offers them) |
| cross-session | `ListAgents` → `SendMessage` | not available — no cross-session driving; do the work in this session | not available — do the work in this session | not available — do the work in this session |
| MCP | `mcp__plugin_quay_quay__<tool>` (plugin auto-registers) | the quay MCP tool `<tool>` (server registered as `quay`) | the quay MCP tool `<tool>` from the user-level server (`agy mcp add quay node ~/.local/share/quay/quay.js mcp`) | the quay MCP tool `<tool>` from the user-level server (`codebuddy mcp add-json -s user quay '<server-json>' (~/.codebuddy/.mcp.json)`) |
| plugin root | `${CLAUDE_PLUGIN_ROOT}/…` | the package root (sibling of `.codex-plugin/`) | the agy plugin dir, or the stable dist `~/.local/share/quay/quay.js` | the installed package dir, or the stable dist `~/.local/share/quay/quay.js` |

**No-subagent hosts must run the stages serially** — N proposal passes, then adjudication, then
the plan, then the plan-check — and **fail closed**: the Method's "N independent blank-slate
proposals" is a claim about *isolation*, which a single session cannot satisfy. If the host
offers no way to run a proposal pass without seeing the others' outputs (no `codex exec`, no
separate process), do **not** report N independent proposals: record the degradation, and stop
before adjudication with `needs-human` naming the unmet independence requirement. The same
applies to the plan-check (a same-session re-read is not an independent check) and to the
F_i = 0 stopping rule — never lower it to compensate for the degraded mode.

## Spec

    λ(taskId, N=2, highRisk=false) → {proposal: Proposal, plan: PlanRecord}
    -- DIR-117 (M191): standardized N=2 default / N=3 ONLY on an explicit SELECT-time
    -- high-risk flag — this header previously said N=3 unconditionally while the actual
    -- prompt/design (prompts/proposal-subagent.md, docs/plans/3-7-quay-task-to-plan-skill.md)
    -- already used N=2 default; this drift is now resolved in the design doc's favor.

    read     :: TaskId → task_get → TaskRecord                    -- Provider ABI, never backlog.md
    propose  :: TaskRecord × N → [Proposal]                       -- N independent subagents, blank-slate
    adjudicate :: [Proposal] → ReconciledProposal                  -- M13-style, explicit on divergence
    write_back :: ReconciledProposal → task_write → readback       -- body-portable, DIR-011
    plan     :: ReconciledProposal → DraftPlan                     -- milestone-level, kept out of task tree
    check    :: DraftPlan × Round → DraftPlan | Converged          -- ~2-3 rounds, Phase-5 stopping rule

## contracts:

1. **Provider ABI for all reads/writes.** Use `mcp__quay__task_get`/`task_list`/`task_write` exclusively — never read/write backlog.md or any generated view as data source. CLI fallback: `quay task get <id> --json`.
2. **N independent blank-slate proposals.** N=2 by default; N=3 ONLY on an explicit SELECT-time high-risk flag (DIR-117) — never a per-invocation ad hoc choice. Dispatch N agents (`Agent` tool, `subagent_type: "general-purpose"`), each receiving the task record + context but NO access to other agents' outputs. Feed the `proposal-subagent` prompt (see prompts/). Collect all N proposals.
3. **M13-style adjudication.** Compare proposals on: approach divergence, scope overlap, risk coverage. Explicitly record where they agree (converge) vs disagree (diverge). Pick the best elements from each — never default to the first. Feed the `adjudicate-proposal` prompt.
4. **Write-back + readback.** `task_write(body=<reconciled proposal>)` then `task_get(readback)` — assert the write landed. Write to the task's `## Proposal` body section.
   - **DIR-125 (M193) bounded ProposalReview — RETIRED orchestration, retained stopping rule.** The classic `prepare-milestone.js` workflow that once ran this Phase-6 review is **retired (ADR-022 / gap-retire-the-prepare-execute-pipeline-cluster, 2026-08-03)**. Its stopping-rule SHAPE (ONE full review per generation, then up to 2 (3 if `highRisk`) focused-revise + independent-delta-review rounds against a typed, disposition-tracked finding ledger, gated by a 45m/75m soft budget and a split checkpoint) is retained and enforced by `proposal-convergence.ts`'s `validateConvergenceCounters`/`capsFor` (fast-mode live). A caller MUST NOT restart Phase 6 from scratch (re-dispatch N new authors + a new adjudicator) just because a review found something. This note exists so the two documents never re-diverge on the stopping rule the way ProposalReview and PlanCheck once did (DIR-120/M192).
   - **M197 (`gap-prepare-milestone-cross-generation-no-incremental-reuse`) cross-generation resume — RETIRED caller, retained semantics.** The bound above is WITHIN one prepare-milestone generation only — it says nothing about a fresh dispatch after a PRIOR generation ended `needs-human`/crashed. `prepare-milestone.js` is retired (ADR-022), but the resume semantics survive in the fast-mode: when a dispatch returns `needs-human`/crashes and a human (or an agent under human-steered discipline) manually repairs the on-disk `## Proposal`, the NEXT dispatch for that task MUST pass `resumeFromAdjudicatedProposal: true` rather than a bare fresh call — this skips re-running the author/adjudicate steps and enters directly at the ProposalReview step above using the CURRENT (repaired) Proposal as-is, recording `fullSynthesisCount: 0` on the receipt (vs `1` for a cold dispatch) without weakening `validateConvergenceCounters`'s existing `fullSynthesisCount > 1` fail-closed check.
5. **Milestone plan authoring.** One subagent authors `docs/plans/<slug>.md` — kept OUT of the task tree. Plan references task ID(s) and reconciled proposal.
6. **Grounded convergent plan-check.** One subagent checks the plan against the proposal + known constraints. ONE stopping rule everywhere (DIR-117): at most 3 rounds; success requires F_i=0 (zero findings), not merely "no NEW substantive issues" — a nonzero-but-unchanged finding count is still a failure. Feed the `plan-check-subagent` prompt.

## Steps

### Phase 6 — Proposal

1. **Read.** `task_get <id>` via Provider ABI. Extract `body`, `labels`, `title`, `parent`/`children`.
2. **Dispatch N proposals.** N=2 independent agents by default (N=3 only on an explicit SELECT-time high-risk flag, DIR-117) with `subagent_type: "general-purpose"`, each fed the task + charter context. Prompt: `prompts/proposal-subagent.md`.
3. **Adjudicate.** One agent compares all N proposals. Prompt: `prompts/adjudicate-proposal.md`. Output: reconciled proposal with explicit convergence/divergence notes.
4. **Write back.** `task_write(id, body=<reconciled>)` → `task_get(readback)` → verify. Pasted evidence.

### Phase 7 — Plan

5. **Author plan.** One proposal agent writes `docs/plans/<slug>.md` referencing the reconciled proposal. Kept OUT of the task tree (DIR-011 portable).
6. **Convergent check.** One agent checks the plan. At most 3 rounds; success requires F_i=0 (DIR-117 standardized stopping rule — same rule everywhere, not a size-dependent convention).
7. **Commit.** `git add docs/plans/<slug>.md tasks/<id>.md && git commit -m "... "`.

**Reference:** `prompts/proposal-subagent.md` (agent prompt template for step 2); `prompts/adjudicate-proposal.md` (adjudication prompt for step 3); `prompts/plan-check-subagent.md` (plan-check prompt for step 6); `docs/plans/3-7-quay-task-to-plan-skill.md` (full Phase-6/7 design); `tasks/DIR-011.md` (portable proposal write-back).
