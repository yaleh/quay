# execute — iteration history

Moved out of `SKILL.md` on 2026-12-07 (task `gap-execute-skill-24kb-compression`).

Why: `plugin/skills/execute/SKILL.md` was 29234 B and agy 1.5.22 loads only the first
24000 B of a skill body, so the skill was truncated there. The per-iteration Gaps
narrative (19496 B) and the two intro honesty notes were history, not execution
instruction; they were moved here verbatim. `SKILL.md` keeps the spec, the Method,
and a short list of currently-open gaps. Consult this file when you need the
iteration-by-iteration record (QN-017/QN-020/QN-022 and the rest).

## Intro honesty notes (iterations 1 and 18)

**Honesty note (iteration 1):** still **not yet used** to drive any task —
per the fixed per-Skill retirement order (protocol §10.2), iteration 1's
scope was authoring-side only (`quay:author` — see QN-001/QN-003/QN-004/
QN-005 in `experiments/quay-native-bootstrap/provenance.md`). QN-006 (iteration 0's one task-to-
`done`) and any task driven to `done` since remain seed-executed. This
Skill's own authoring task (QN-004) was driven to `ready` by `quay:author`
in iteration 1 — that only means the *plan* to retire this Skill's seed
dependency now exists; the Skill itself remains unexercised. σ for
`quay:execute` remains 0 until a later iteration actually dispatches it and
records `execute_by: native`. Iteration 1 also confirmed (via `quay:author`'s
own exercise) that **this environment has no subagent-dispatch primitive**
— the same finding applies here, and is reflected in the Method/Gaps below.

**Honesty note (iteration 18, QN-029) — provider-parameterized.** Same
change, same rationale, as `quay:author`'s iteration-18 honesty note: every
Method step below previously hardcoded `quay-native task <cmd>`; all such
invocations are replaced with Core's generic `quay task <cmd> --provider
<provider>` passthrough (default `native`, unchanged behavior — see
`experiments/quay-native-bootstrap/iterations/iteration-18.md` §Phase 3 for the byte-identical
regression proof). This is what makes `quay-github`'s `skill` capability
declaration (same task) actually correct rather than aspirational — see
`quay:author`'s own honesty note for the full reasoning, not repeated here.

## Iteration gap narrative — former `## Gaps (honestly declared)` section

- **No subagent-dispatch primitive exists in this environment** (same
  finding as `quay:author`'s QN-003 — confirmed via an explicit tool check,
  not assumed). The `self-audit-ac` step above therefore cannot achieve true
  reviewer independence on its own; this is exactly why the independent-audit
  requirement in step 2 is stated as mandatory, not advisory.
- No independent adjudicate-style audit is built into this Skill itself yet
  — design §5's "review independence (no self-certification)" contract for
  execution is not enforced by tooling; it currently relies on a separate,
  explicitly-invoked audit pass (as iteration 0's
  `experiments/quay-native-bootstrap/audits/iteration-0-adjudicate.md` and iteration 1's
  `experiments/quay-native-bootstrap/audits/iteration-1-adjudicate.md` do), not on anything this
  Skill enforces mechanically.
- The epic/compound branch (`executeEpic`) was exercised for the first time
  in iteration 5 (QN-008/009/010/011) — one favorable-case data point (all
  children's underlying implementation work already correct before their own
  AC/DoD were written). Iteration 6 (QN-013, children QN-014/QN-015)
  deliberately designed one child (QN-015, a compare-and-swap concurrency
  primitive) to be genuinely hard and NOT pre-verified before authoring, so
  that its own gate outcome would be honest rather than manufactured. The
  **actual, unplanned result**: QN-015 genuinely passed its own gate on the
  first implementation attempt (6/6 AC, confirmed red-before-fix via `git
  stash`) — it did **not** land on `needs-human`. `executeEpic`'s
  `needs-human` fallback branch therefore **remained unexercised in
  practice** as of iteration 6, despite a deliberately-adversarial attempt —
  see `experiments/quay-native-bootstrap/iterations/iteration-6.md` §5/§9 for the honest account of
  why the attempt still counted as a genuine (not rigged) test.
- **Resolved in iteration 7 (QN-017):** the `needs-human` fallback branch has
  now been genuinely exercised, via `executeLeaf`'s path (not `executeEpic`
  — the leaf path shares the same `gate.ok === false -> NeedsHuman` outcome).
  QN-017 was authored *deliberately unsatisfiable by construction*, not
  merely "hard": its AC required this environment's `review-proposal` step
  to have run in a genuinely separate, freshly-dispatched subagent — a real,
  re-confirmed-absent environmental precondition (no subagent-dispatch
  primitive has been found in 7 consecutive `ToolSearch` checks, iterations
  1-7), not a subjective difficulty estimate. `quay-native task check
  QN-017 --json` genuinely returned `{"ok": false, "acTotal": 2,
  "acChecked": 0, "reason": "0/2 AC checkboxes checked"}` at the
  `execute->done` gate, because AC item 1 could not honestly be checked
  true. Per this Skill's own Method step 3 ("route to `needs-human` if a
  genuine blocker... is found"), the task was flipped to status
  `needs-human` — a real, valid status (`store.js`'s `VALID_STATUSES`),
  producing `{"gate": "none", "ok": false, "reason": "soft stop; human
  action required"}` on subsequent checks. This is the first genuine,
  mechanically-produced (not narrated) exercise of this fallback path in
  the experiment's 7-iteration history. See
  `experiments/quay-native-bootstrap/iterations/iteration-7.md` §5 for the full account, including
  the honest correction that the initial attempt to trigger this via the
  *authoring* gate did not work (the `author->ready` gate only requires
  checkbox *presence*, not checked-state — a real, useful finding about
  gate design surfaced by this attempt) and the actual trigger point was
  the `execute->done` gate, as this Skill's own Method already documents.
- **Fixed in iteration 6 (QN-012):** `quay-native task check`'s mechanical
  gate is now compound-aware — a `done` compound task's gate check
  re-verifies that every child is itself `status: done` (returning `ok:
  false` and naming the offending/missing child otherwise), and a `ready`
  compound task's execute->done gate requires both AC-checkbox completion
  AND all-children-done. Previously the gate unconditionally rubber-stamped
  `ok: true, reason: "terminal"` for any `done` task regardless of role —
  this meant `executeEpic`'s "integrationAccept -> done" guarantee was
  enforced only by Skill-level process discipline, not by the gate itself.
  It is now enforced at the gate level too (see `store.js`'s `check()` and
  `childrenStatus()`), closing the gap iteration 5's independent audit
  named (`experiments/quay-native-bootstrap/audits/iteration-5-independent-adjudicate.md`, Claim 5).
  Primitive (leaf) task gate behavior is unchanged (verified by dedicated
  regression tests, `packages/quay-native/test/compound-gate.test.mjs`).
- **Fixed in iteration 7 (QN-016):** the QN-012 fix above only checked one
  level deep (`childrenStatus()` read `child.status` directly) — a `done`
  child whose own grandchild had reverted would still be reported `"done"`,
  so a 3-level epic could stay falsely `ok: true`. Found by iteration 6's
  independent, out-of-band audit (`experiments/quay-native-bootstrap/audits/
  iteration-6-independent-adjudicate.md`, Finding 1). `childrenStatus()` is
  now recursive: a compound child is only reported `"done"` if its own
  subtree is also fully done; otherwise it is reported as the distinct
  status `"stale-done"` (nameable, not silently collapsed into `"done"`).
  Cycle-safe (a cyclic children graph resolves to `"missing"`/`ok:false`
  rather than crashing or hanging). See
  `packages/quay-native/test/compound-gate-recursive.test.mjs`.
- **Resolved in iteration 8 (QN-020/QN-021):** the question left open above
  ("was `executeEpic`'s own branch adequately covered by the general
  leaf-level proof, or does it need a dedicated task?") is now answered:
  yes, it needed a dedicated task, and QN-020 (epic, one child QN-021) is
  it. `executeEpic`'s `needs-human` outcome has two structurally distinct
  triggers in the pseudocode (`executeEpic`'s Spec above): (1) a child
  cannot be driven to `done`, so `driveEach` cannot complete (`ok` never
  reached for that child) — the case this task exercises; and (2) all
  children reach `done`, but `integrationAccept` (`runEpicLevelACAndDoD`)
  itself fails — a narrower, still-**unexercised** sub-case this task does
  **not** resolve. QN-020's child QN-021 was authored with the same
  structurally-unsatisfiable AC item QN-017 used (no subagent-dispatch
  primitive found, 8th consecutive `ToolSearch` confirmation across
  iterations 1-8); QN-021 was actually driven — not narrated — and, because
  of QN-019's same-iteration `author->ready` gate tightening, failed one
  gate earlier than QN-017 did (`author->ready` itself, `1/2 AC checkboxes
  checked`, rather than `execute->done`). Either way QN-021 cannot reach
  `done`, so `driveEach` cannot complete; QN-020 was then actually flipped
  (`task edit QN-020 --status needs-human`), and `task check QN-020 --json`
  now genuinely returns `{"gate":"none","ok":false,"reason":"soft stop;
  human action required"}` — the first real, mechanically-produced exercise
  of `executeEpic`'s own distinct `needs-human` branch (not `executeLeaf`'s,
  which QN-017 already proved) in this experiment's 8-iteration history.
  See `experiments/quay-native-bootstrap/iterations/iteration-8.md` §5 for the full account. The
  "integration acceptance itself fails after all children complete"
  sub-case remains open for a future iteration.
- **Resolved in iteration 9 (QN-022/QN-023):** the narrower sub-case left
  open above is now exercised for real. Unlike QN-020/QN-021 (child cannot
  reach `done`), QN-023 (the child) genuinely reached `done` — confirmed
  via live `quay-native task check QN-023 --json` returning `{"gate":
  "none", "ok": true, "reason": "terminal"}`. QN-022's own AC was authored
  with 4 genuinely-satisfiable items at authoring time (so `author->ready`
  passed for real, `ok: true`), and only after QN-022 genuinely reached
  `ready` (and QN-023 was already `done`) was a 5th, honestly-unsatisfiable
  AC item added — the same structural precondition as QN-017/QN-020/
  QN-021 (no subagent-dispatch primitive found; 9th consecutive `ToolSearch`
  confirmation across iterations 1-9), but applied at the epic-integration
  sign-off level rather than a per-Skill-step level. `quay-native task check
  QN-022 --json` at that point genuinely returned `{"gate": "execute->done",
  "ok": false, "acTotal": 5, "acChecked": 4, "reason": "4/5 AC checkboxes
  checked", "childrenStatus": [{"id": "QN-023", "status": "done"}]}` —
  i.e. `acOk: false` while `childrenOk: true`, the one previously-untested
  boolean combination in `store.js`'s `ok = acOk && childrenOk` compound
  gate. QN-022 was then flipped to `needs-human`, producing the same
  soft-stop shape as the other two triggers. A genuine sequencing pitfall
  was caught and corrected mid-construction: an initial single-pass attempt
  to write all 5 AC items at once (while QN-022 was still `status: todo`)
  would have tripped the *wrong* gate (`author->ready`, not `execute->done`)
  for the wrong reason, since QN-019's checked-state fix made both gates
  inspect the same AC section — this was caught via a live `task check`
  call showing the mistaken `author->ready` failure, and the construction
  was redone in genuine temporal order before QN-022's status was ever
  advanced. See `experiments/quay-native-bootstrap/iterations/iteration-9.md` §5 for the full
  account. All three structurally distinct `needs-human` triggers named in
  `executeEpic`'s Spec/Gaps history are now genuinely, mechanically
  exercised: (1) `executeLeaf`'s own gate failure (QN-017), (2) a child
  that cannot reach `done` (QN-020/QN-021), (3) all children done but the
  epic's own integration acceptance fails (QN-022/QN-023). No further
  distinct branch in `executeEpic`'s own pseudocode is currently known to
  remain unexercised; if one is identified later it should be named here
  explicitly rather than assumed covered.
- **Resolved in iteration 27 (QN-037, gh-10/gh-8/gh-9):** iterations 25 and
  26 both named the same residual gap — every prior compound/epic live
  verification (native's QN-012/QN-016, GitHub's QN-035/DIR-006) exercised
  only the **gate's own** compound-recursion logic (`checkGate()`/
  `childrenStatus()`) via direct, manual `task check`/`task edit` commands
  standing in for this Skill, never `executeEpic`'s own **recursive
  orchestration** (`driveEach` over real children, followed by
  `integrationAccept`) as an actual Skill-level drive. Iteration 27 closes
  this: a fresh, real, two-child GitHub epic (issue #10, children #8/#9)
  was authored via `quay:author`'s own Method against the epic itself
  (decompose test genuinely satisfied — two independently mergeable
  DESIGN.md doc-comment deliverables), then driven via this Skill's own
  `executeEpic` pseudocode: `driveEach` recursively invoked `quay:author`
  then this Skill's own `executeLeaf` path (`implement-phase` — a real
  `packages/quay-github/DESIGN.md` diff per child; `self-audit-ac` — the
  full regression suite re-run after each child; `gate-check`) against
  each child in turn, in genuine temporal order (child A fully to `done`
  before child B was even authored), followed by `integrationAccept` — a
  live `quay task check gh-10 --provider github --json` re-run at the
  epic level. The intermediate proof was captured live, not narrated:
  with only child A done, the epic's own `execute->done` gate genuinely
  returned `{"ok":false,"reason":"AC checkboxes complete, but not all
  children are done: gh-9 (todo)","childrenStatus":[{"id":"gh-8",
  "status":"done"},{"id":"gh-9","status":"todo"}]}`; once both children
  reached `done`, the same gate call returned `{"ok":true,"reason":"all AC
  checkboxes checked; eligible to move to done","childrenStatus":
  [{"id":"gh-8","status":"done"},{"id":"gh-9","status":"done"}]}` — the
  epic was then flipped to `done` for real. This is still the same
  same-session degraded-fallback mode this experiment has used since
  iteration 1 (no subagent-dispatch primitive found, reconfirmed via
  `ToolSearch` this iteration) — what changed is that the *epic-level
  recursive orchestration itself* (not just leaf-level gate mechanics) was
  what was actually exercised and recorded. See
  `experiments/quay-native-bootstrap/iterations/iteration-27.md` §5 for the full transcript.
- **Iteration 28 finding (partial closure, real gap remains): `quay mcp`'s
  own stdio transport IS now registered as a real, mechanically-verified
  project-scoped MCP server** (`.mcp.json`, added via `claude mcp add
  --scope project quay -- node packages/quay/bin/quay.js mcp` — the actual
  Claude Code CLI mechanism, not a bespoke script). `claude mcp get quay`/
  `claude mcp list` both confirm the server is correctly configured and
  spawns (health-checked), but report its approval status as **"⏸ Pending
  approval (run `claude` to approve)"** — MCP servers named in a project's
  `.mcp.json` require per-project approval that is only prompted/resolved
  at a **fresh session's own startup**, not mid-session. This iteration
  additionally hand-drove the real MCP JSON-RPC protocol directly over the
  server's stdio (bypassing the Claude-session-registration boundary,
  as a diagnostic, not a substitute): a genuine `initialize` handshake,
  `notifications/initialized`, and `tools/list` all succeeded, returning
  the actual `task_list`/`task_get`/`task_write`/`task_check` tool schemas
  from the real running server process; a genuine `tools/call` for
  `task_list` with `{"status":"done"}` also succeeded, returning real task
  data matching this repo's own tasks (cross-checked in kind against `quay
  task list --status done --json`'s own output). This is materially
  stronger evidence than any prior iteration's manual-command-sequence
  proxy (it is the actual wire protocol, not a CLI stand-in) — but it is
  **still not** what remains the genuine residual gap: a real Claude Code
  session's own tool-use (its own `ToolSearch`/tool-call mechanism, inside
  its own already-initialized MCP client) discovering and invoking `quay`'s
  tools has never happened, and cannot be self-verified from within an
  already-running session (confirmed directly again this iteration:
  `ToolSearch` still surfaces zero `quay`-related deferred tools in this
  session, since `.mcp.json` was added after this session's own MCP client
  initialized). `.mcp.json` is now committed to the repository specifically
  so that the **next fresh session** started against this repo can check
  its own `ToolSearch` output as one of its first actions (after approving
  the pending server) and genuinely close this gap — see
  `experiments/quay-native-bootstrap/iterations/iteration-28.md` §5 for the full transcript and
  `experiments/quay-native-bootstrap/iterations/iteration-27.md`'s own problem #1 for the prior
  iteration's identical framing of what would constitute real closure.
- Not yet dispatched via manda in a background worker by this Skill itself
  (see quay:author's same gap note — dispatch binding is currently the
  host's job).
- **Update (experiment 2, iteration 4) — conditional manda-proxied Agent
  now demonstrated live:** same finding as `quay:author`'s iteration-4
  update above; applies equally to this Skill. `mcp__plugin_manda_manda__Agent`
  was successfully called with `to="cord"`, `timeout=90`, returning
  `{"output":"PONG"}` on first attempt (daemon live at `.manda/hub.addr`
  port 46215; live broker confirmed). DIR-020 hard rule applies: caller
  session must differ from broker session. The primitive is conditional
  (daemon live + non-self broker required), not unconditional — the
  completeness gap's specific wording ("reliable, unconditional native
  fresh-context spawn") is not yet closed. **Three-tier reliability envelope
  now confirmed (experiment 2, iterations 4-6):**
  - Trivial (PONG — single-word echo): SUCCESS 1/1, timeout=90s (iteration 4)
  - Medium (single file read + structured JSON verdict): SUCCESS 1/1,
    timeout=150s (iteration 5)
  - Complex (multi-file read + adversarial analysis + structured verdict):
    SUCCESS 1/1, timeout=150s (iteration 6)
  All three tiers confirmed at their respective timeout windows. The
  unconditional gap remains. See `quay:author`'s iteration-4/5/6 updates for
  full primary-source trial records.
  **Timing-recording note (experiment 2, iteration 7 — effectiveness gap):**
  The V_meta effectiveness factor requires a scope-matched native-execution
  timing comparison against stage-0 QN-006's baseline (author ~51s, execute
  ~2m59s — confirmed in `experiments/quay-native-bootstrap/timing/
  iteration-0.log`). Future Skill-driven executions of a scope-matched task
  (single source file, logic change, no network I/O) should record wall-clock
  timing in the iteration report to enable this comparison. No QC-* task has
  yet matched this shape (iterations 1-6 produced only documentation and
  browser-test tasks). When one arises organically, timing should be recorded
  explicitly — see `experiments/quay-core-bootstrap/iterations/iteration-7.md`
  §3 for the full stall analysis.
- **This Skill itself remains entirely unexercised as of iteration 1** — its
  own authoring task (QN-004) was driven to `ready`, but that is a plan for
  retiring its seed dependency, not the retirement itself. `execute_by` is
  `seed` for every task in `experiments/quay-native-bootstrap/provenance.md` as of iteration 1.
- **Fed back into the Method in iteration 61: the negative/error-path
  test-coverage discipline.** Iterations 58, 59, and 60 each independently
  found and closed a genuinely distinct instance of an untested failure
  mode at an external boundary (Provider-subprocess-connection failure;
  malformed/absent input shape; live mid-session upstream failure) — in
  each case, by first grepping this repo's own test files and
  `experiments/quay-native-bootstrap/provenance.md` to confirm the specific instance was
  genuinely open, not merely re-running or lightly varying prior coverage.
  This was real, repeated, independently-justified practice across three
  consecutive iterations, but until this iteration it existed only in
  `experiments/quay-native-bootstrap/provenance.md`'s own per-iteration narration — the Method
  above (step 1) was silent on it, so a future `implement-phase` pass had
  no standing instruction to consider this class of gap for a *new*
  feature's own boundary-touching code, only a historical record that
  three past *test-coverage-closure* tasks happened to find such gaps.
  This is now written into step 1 above as a standing sub-check (ask the
  question for any boundary-touching Plan phase; do not manufacture a
  test where no genuine gap exists, per G5). This closes a real,
  previously-unaddressed gap in this Skill's own self-containedness (the
  Method not reflecting real, established practice), not a cosmetic
  rewording — see `experiments/quay-native-bootstrap/iterations/iteration-61.md` for the full
  reasoning distinguishing this from iteration 18's "documenting
  newly-written capability" (which does not count) and iteration 29's
  reverted `completeness` credit (revising `ITERATION-PROMPTS.md`, an
  out-of-scope document, which also does not count).
