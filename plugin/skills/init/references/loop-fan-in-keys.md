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

