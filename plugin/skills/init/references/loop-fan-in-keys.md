# The `loop:` fan-in contract keys

**When to read this:** you are writing or debugging the project's `scripts/test.sh`, its scoped
entrypoint, or its doc-check entrypoint — or a fan-in round failed with "no scoped command declared"
/ a suite log that names no failing test file.

### The `loop:` fan-in contract keys

| key | values | meaning |
|---|---|---|
| `suite_runner` | `quay-buckets` or `delegated` | `quay-buckets` ⇒ the full suite runs through quay's bucket runner (`full-suite-runner.ts`), the only writer of `verification-round.jsonl` — **quay's own repo uses this**; `delegated` ⇒ run `loop.test_command` as the full suite (the `quay-init` default for a new project). Absent ⇒ `delegated` iff `loop.test_command` is declared, else a fail-closed "no test tooling" command (exit 2 — never exit 127, so "capability absent" stays distinguishable from "command not found"). |
| `scoped_command` | argv list; `{worktree}` and `{task}` are placeholders | The scoped gate's argv, e.g. `["bash", "{worktree}/scripts/test.sh", "--for-task", "{task}", "--allow-thin"]`. **Absent (or `null`) ⇒ this project has no scoped capability**: fan-in skips that step with its own distinguishable value, `no-scoped-command-declared`. A declared-but-malformed value (a bare string, an empty list) **fails closed** — it is never silently treated as "not provided". |
| `doc_check_command` | argv list; `{worktree}` is a placeholder | The doc-check argv, e.g. `["bash", "{worktree}/scripts/test.sh", "--static-checks-doc"]`. Same three-state rule as `scoped_command`; the absent state reads `no-doc-check-command-declared`. |

⛔ **These three are NOT written by init** — neither on a fresh install nor on an upgrade: the
engine's version-level table carries only the keys the validator REQUIRES (`board`, `gates`) plus
the doc/code declaration (`doc_surfaces`) and the fork baseline, and the config-preserving merge
only touches the values it owns. A project that has a scoped gate or a doc check writes its own
argv list; one that does not simply leaves the key absent, and the absent state is the honest
reading — it never declared that capability (fan-in then reports its own
`no-scoped-command-declared` / `no-doc-check-command-declared`, and `suite_runner` falls back to
`delegated` iff `loop.test_command` is declared). ⚠️ This changed with
`gap-quay-init-sh-becomes-a-shim-over-bin-quay-init-and-callers-switch`: the retired shell entry's
fresh-install heredoc used to emit all three, so a project initialised by it carries them and one
initialised by the engine does not. Both are valid configs — the keys are optional by design.

**Your tolerance obligations** (a violation is not harmless — it burns whole worker sessions):

1. **Consume a value-taking flag together with its value.** `case "$1" in --buckets|--root|…) shift 2 ;;`
   — shifting only the flag leaves the value behind, it falls through to your positional handling,
   and it is then read as a *test file name*: `--buckets <task-id>` produced
   `Could not find '<task-id>'` on every fan-in round in a real adopter project (quay-fleet,
   2026-09-13, three consecutive rounds with byte-identical logs).
2. **Never treat a flag's value as a positional test-file argument.** Anything you do not recognize
   as a flag must not be consumed as a path.
3. **A positional path that does not exist is an ERROR, not a skip.** Skipping it empties your file
   list, falls back to the full glob, and makes any criterion naming a missing file pass
   unconditionally — a green that cannot go red is not a measurement.

A defensive `scripts/test.sh` head (drop-in; `quay-init` writes the same note into the generated
`.quay/config.yml` next to `loop.test_command`):

```bash
while [ $# -gt 0 ]; do
  case "$1" in
    --for-task) SCOPED="${2:-}"; shift 2 ;;
    # quay's fan-in passes value-taking flags; drop flag AND value.
    --buckets|--root|--state-dir|--runner|--log-file|--run-id) shift 2 ;;
    --test-concurrency=*) shift ;;
    --allow-thin) shift ;;
    -*) shift ;;                       # ignore other unknown flags rather than failing the gate
    *) [ -e "$1" ] || { echo "error: test file not found: $1" >&2; exit 1; }
       FILES+=("$1"); shift ;;
  esac
done
```

**Why the driver stops instead of retrying**: a suite log that names *no* failing test file cannot
be fixed by a worker (there is nothing in it to fix — the cause is this contract, not the tested
code). quay therefore bounds unattributable suite-red retries to **one**, and stops earlier still
when two consecutive rounds produce byte-identical logs (a retry provably cannot change the
result), leaving the task in a human-readable `needs-human` terminal state. Keeping the obligations
above costs one `shift 2`; violating them costs a full agent session per round.


## The test-command contract in full (what quay appends to your entrypoint)

**Which command fan-in runs is decided ONLY by the `loop:` declarations in `.quay/config.yml`** —
never by a file's existence (GOAL-027 / AC-316). `quay-init` writes `suite_runner: delegated`, so a
fresh project runs `bash -c "cd <worktree> && <loop.test_command>"`; `loop.test_command` itself
never receives quay's flags in that mode. A project that ships a bucket-protocol `scripts/test.sh`
and declares `suite_runner: quay-buckets` has **that** script invoked with:

```
bash scripts/test.sh --buckets <task-id> --root <worktree> --state-dir <root>/.quay \
                     --runner inner --log-file <suite-log> --run-id <suite-run-id> \
                     --test-concurrency=<N>
```

`--buckets` / `--root` / `--state-dir` / `--runner` / `--log-file` / `--run-id` are the real flag
set passed to quay's suite runner, plus `--test-concurrency=<N>` which the runner splices into the
command it hands to `test.sh` (note the `=` form).

The three tolerance obligations above are the whole contract. Their measured cost: quay-fleet,
2026-09-13 — three consecutive fan-in rounds with byte-identical logs, caused by obligation 1;
`--buckets <task-id>` was read as a test file name and produced `Could not find '<task-id>'`.

## The scoped gate's output contract (`SCOPED-THIN`)

Fan-in runs the declared `loop.scoped_command` before the full suite so a per-task regression is
caught in seconds instead of after a full suite; a project that declares none is recorded
`not-evaluated` — quay does not invent a scoped run for you.

**The contract (one line, and it is the whole point):** when the scoped entrypoint resolves **no
test files to evaluate** for the task (= nothing was measured), it MUST print one line on stdout

```
SCOPED-THIN selected=0
```

and still exit **0**. The marker is matched **at the start of a line** (after trimming) — a
sentence that merely *mentions* `SCOPED-THIN` in its middle is not a match.

**Why this is required, not a nicety.** Exit-code-only signalling cannot tell "I ran your tests and
they passed" apart from "I ran nothing": both exit 0. quay records the two as *different values* —
`green` vs `not-evaluated` — and the only witness to "nothing was measured" is the entrypoint
itself. Without the marker, a scoped gate that measured nothing is recorded as a pass, which is a
green that can never go red. Two consequences you will otherwise hit:

- Tasks whose deliverable is shell/script/config files list no test files in `## Touches`, so a
  "select the test files named in Touches" entrypoint selects **zero** and, without the marker,
  silently reports success on every round.
- A human reading a `scoped-gate: ok` record cannot tell whether the gate worked at all.

**Adopt it like this:**

1. **Touches names test files ⇒ the scoped run MUST really run them.** If your selector finds the
   files the task declares but runs none of them, that is a defect in your selector, not something
   to report as success. Do **not** print the marker in this case.
2. **Touches names no test files ⇒ run the check you do have** (your own linter/contract
   checker/build) and print the marker only if that check measured nothing either. A
   project-delivered checker that genuinely ran is a real scoped run: exit 0 with no marker, and it
   will be recorded `green`.
3. **Never print the marker to make a red run green.** A non-zero exit is recorded `red` regardless
   of the marker; the marker is only read when the command exited 0.

**What quay records** (`.quay/fan-in-step-trace.jsonl`, one `scoped-gate` `step-end` record per
fan-in; `ok` is the control-flow field, `verdict` is the value):

| scoped run | `verdict` | `reason` |
|---|---|---|
| ran ≥1 test file, all green | `green` | — |
| ran ≥1 test file, some red | `red` | the failure summary (and the step fails the fan-in) |
| exit 0 + `SCOPED-THIN …` | `not-evaluated` | `scoped-thin(selected=0)` |
| no scoped command declared | `not-evaluated` | `no-scoped-command-declared` |

`not-evaluated` does **not** fail the fan-in (the full suite still runs, and it is the only thing
that actually measured the change) — it is there so that "nothing was measured" is never written
down as a pass.

## `loop.doc_surfaces` — what quay is allowed to skip the full suite for

Before running the full suite, quay's mechanical fan-in classifies the task branch's delta
(`git diff --name-only <fork> HEAD`) as **doc** (the scoped + doc phases already verified it ⇒ the
full suite is skipped) or **code** (the full suite must re-run). Which paths count as doc is decided
in three states, never a bare yes/no:

| state | when | doc = |
|---|---|---|
| `registry` | the tree carries quay's own checker registry (`runner-static-gate.ts`, under the plugin's `scripts/` directory) | the paths no change/full-tier checker's `@static-object` glob matches, among quay's own surfaces |
| `declared` | no registry, and `.quay/config.yml` declares `loop.doc_surfaces` | those path prefixes, plus `tasks/` |
| `conservative-default` | neither | only `tasks/`, `goals/`, `.quay/` — the surfaces quay itself writes |

**Why you should declare it.** `quay-init` writes the conservative default so that a project is
never left without a judgment, but that default names only quay's own directories: in **your**
project a delta under `docs/`, `website/`, `notes/` — or whatever your documentation and telemetry
live in — counts as **code**, and every such task pays a full suite. Add them:

```yaml
loop:
  doc_surfaces: ["tasks/", "goals/", ".quay/", "docs/", "website/docs/"]
```

Rules of the declaration:

1. **A listed entry is a path PREFIX, matched segment-wise** — `docs` covers `docs/a/b.md` but not
   `docs-old/a.md`. A trailing slash, a leading `./` and a doubled slash are all normalised away, so
   write it the way your tree reads.
2. **Anything not listed is CODE** (fail-closed): an unrecognized path may break a suite quay cannot
   see, so it is never assumed harmless. Declaring a path quay has no checker for costs a suite run;
   failing to declare a path a checker reads loses a verification. Only one of those is recoverable.
3. **`tasks/` is always doc**, declared or not — it is the fan-in's own task file, already covered
   by the scoped and doc phases.
4. **The declaration is yours.** `quay-init` writes it only when the key is absent; a value you set
   is preserved verbatim by every upgrade.
5. **It only applies where there is no registry.** A tree carrying quay's checker registry (i.e.
   quay itself) is judged by that registry — so **do not commit a copy of that registry into your
   project** to make classification "work": it does not fix the judgment, it makes quay's checker
   list decide your project's doc/code split.

Run the judgment yourself, on any set of paths:

```bash
node --experimental-strip-types <plugin-root>/scripts/select-static-checks-for-touches.ts \
     --classify-delta --root . docs/a.md server/x.ts
```

It prints the CODE paths (one per line, empty = the whole delta is doc) and always exits 0 for
well-formed input — no registry required.
