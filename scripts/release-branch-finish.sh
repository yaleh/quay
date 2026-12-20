#!/usr/bin/env bash
# release-branch-finish.sh — FINISH a release branch: the "合回后删除" half of the release
# protocol, as a command — AND the cut's landing face (`--cut`), so that the end of a release
# cut and the disappearance of its branch are ONE action instead of two remembered ones.
# SPEC: orchestration/SPEC-release-and-hotfix-branching-2026-09-15.md §4.1 — a `release/vX.Y.Z`
# is cut from develop → version bump → merged back to develop → tagged at the merge point →
# **the branch is DELETED**. This script is that last step (the SPEC wrote the protocol as prose;
# ADR-004: prose gets paraphrased away, so the rule ships with its execution face).
#
# It is NOT a general "delete a branch" tool. Four properties are load-bearing, and each is a
# distinct, non-silent failure:
#
#   1. ONLY release branch names. `<branch>` must match the DECLARED `release.globs` model in
#      `.quay/config.yml`; anything
#      else is refused (a generic deleter would get misused).
#   2. NO LICENSE TO DELETE ⇒ REFUSED. A branch may be deleted when ANY of THREE forms holds —
#      this is the SAME compliance definition the criterion uses, and it is the whole point of
#      this file (gap-ac271-release-branch-outlives-its-tag-again):
#        (a) it is merged back — `git rev-list --count <base>..<branch>` == 0; or
#        (b) its tip is contained in a tag — `git tag --contains <branch>` non-empty, i.e. the
#            tip is parked on (or is an ancestor of) its version tag, so the tag holds every
#            commit and deleting the branch loses nothing; or
#        (c) it is the ORPHAN PUBLISH ARTIFACT of `plugin/scripts/publish-dist-branch.sh`
#            (gap-ac271-dist-publish-scratch-branch-outlives-its-build). This is the THIRD
#            producer of release-named refs, and it is the one the first two forms can never
#            license: the publisher builds a ROOT commit and force-updates a free-named branch,
#            so its output has no parent (never "merged") and nothing tags it. Measured cost:
#            `release/hotfix-0301-reanchor-2463269` kept AC-271 red for 1537 consecutive readings
#            (2026-11-01 → 2026-12-04) because EVERY arm declined. The fourth form is deliberately
#            narrow — ALL FOUR properties are required, and each is its own read whose failure has
#            its own CAUSE (⛔ never read as "not an artifact", hard rule 3b):
#              (i)  the tip is a ROOT commit (`rev-list --parents -n 1` names no parent);
#              (ii) its message carries the publisher's provenance line (the literal
#                   `Built by plugin/scripts/publish-dist-branch.sh` the commit body really has);
#              (iii) no `refs/remotes/*` ref contains it (a published branch is someone else's);
#              (iv) its tree IS the shipped artifact root: `.claude-plugin/plugin.json` present
#                   and no `tasks/` (the source tree shape is ⛔ not this one).
#      None of the three ⇒ REFUSED, with its own exit code and CAUSE= (that is the only真 "would
#      lose work" shape, and it must stay refused — a looser rule would degrade into "everything
#      is acceptable"). A scan that cannot be PERFORMED is its own failure, never read as
#      "no license" (hard rule 3b).
#   3. A FAILED REMOTE DELETE IS NEVER SWALLOWED. After the local delete, if the same ref
#      exists on the remote (origin, or --remote), it is deleted too; a failure there leaves a
#      trace (its own CAUSE=) and exits non-zero. A remote that cannot be READ is also a
#      failure — "could not look" must not be reported as "nothing there" (hard rule 3b).
#   4. THE FINISH LEAVES A RECORD. Every decision (deleted / refused / instrument failure) is
#      appended to a local trace (.quay/release-branch-finish.jsonl by default), readable with
#      `--log`. Before this existed the command only wrote to stdout, so "was the finish step
#      run, and how?" was indistinguishable in the record from "it never ran" (hard rule 9) —
#      measured cost 2026-09-19: a release branch vanished with NO attributable trace at all.
#   5. THE RECORD LANDS IN THE **MAIN CHECKOUT**, NOT IN THE CHECKOUT THE COMMAND RAN FROM
#      (gap-release-cut-single-carrier-and-main-ledger-trace, AC-320, 2026-09-24). A linked
#      worktree and its main checkout SHARE one `.git`, so the ledger must live with the OWNER
#      of that git dir — otherwise "THE FINISH LEAVES A RECORD" is true of a file nobody reads.
#      Measured cost 2026-09-24: the v0.12.0 cut was run from an independent clone
#      (/data/scratch/yale/quay-release-cut-v0120) because `--cut` needs HEAD == base; the
#      record landed in THAT clone's `.quay/`, and the main checkout's ledger末行 stayed at
#      2026-09-20. So the default trace path is now `dirname(git-common-dir)/.quay/…`
#      (order-independent — never `git worktree list`'s first entry, see repo-root.ts), the
#      absolute path is printed to stderr on every write and by `--log`, and `--trace-path`
#      answers "where would the record land?" without writing anything.
#      ⚠️ A checkout that IS its own git-common-dir root (the main checkout, or a throwaway
#      clone) is indistinguishable from inside git — both get one WARN line naming the
#      absolute path. The WARN is a pointer at the DIRECT quantity (the path), not a verdict
#      about which checkout you are in.
#
# `--cut` — THE CUT'S LANDING FACE (AC4). SPEC §4.1's protocol ends with three steps (合回 →
# 在合并点打 tag → 删除). `--cut` performs all three in ONE invocation on the LOCAL side
# (release branches exist only locally — measured: `git ls-remote --heads origin release/v0.10.0`
# is empty, so any remote-side carrier structurally cannot reach them):
#     merge <branch> back into <base> (--no-ff, HEAD must already be <base>)  ← 合并点
#   → tag <tag> at that merge point (refused if <tag> already exists)
#   → finish: delete <branch> via property 2's own predicate, which the tag just licensed.
# ⇒ "this cut got all the way through" and "the branch is gone" are the same command's exit 0.
# ⛔ It does not make a MANUAL cut throw — AC-271's criterion still catches a leftover branch; but
# whoever runs the cut through this command cannot skip the finish step, because the finish step
# IS a stage of it.
#
# Usage:
#   release-branch-finish.sh <branch> [--root <repo>] [--remote <name>] [--no-remote]
#                            [--base <ref>] [--dry-run] [--trace <file>]
#   release-branch-finish.sh <branch> --cut --tag <vX.Y.Z> [--root <repo>] [--base <ref>]
#                            [--remote <name>] [--no-remote] [--dry-run] [--trace <file>]
#   release-branch-finish.sh --log [--trace <file>] [--root <repo>]
#   release-branch-finish.sh --trace-path [--trace <file>] [--root <repo>]
#   release-branch-finish.sh --assert-scratch-name <name> [--root <repo>]
#   <branch>     a release branch name matching the DECLARED release.globs patterns
#   --root       repo to operate on (default: the repo this script lives in)
#   --remote     remote to also delete the ref from (default: origin)
#   --no-remote  explicitly skip remote handling (local-only finish)
#   --base       the ref the branch must be merged into (default: develop, else origin/develop)
#   --cut        ALSO perform the cut's landing: merge <branch> into <base> + tag the merge
#                point (requires --tag) + finish. HEAD must already be <base>.
#   --tag        the version tag to create at the merge point (required by --cut; refused if it
#                already exists)
#   --dry-run    print what WOULD happen, exit 0, mutate nothing
#   --trace      the finish-record file (default: <main checkout>/.quay/release-branch-finish.jsonl
#                — the checkout that OWNS `<root>`'s shared git dir, so a linked worktree and its
#                main checkout share ONE ledger; ⛔ NOT `<root>/.quay/…`)
#   --trace-path PRINT the absolute record path (the same value stderr shows on every write) and
#                exit 0 — answers "where does the record land?" without writing anything
#   --log        READ the finish record: print one line per recorded decision (branch, time,
#                form, tag, result) + the record count. Absent trace file ⇒ exit 2 with its own
#                CAUSE (never ran is ⛔ not "ran with no records")
#   --assert-scratch-name <name>
#                THE PREVENTION FACE (gap-ac271-dist-publish-scratch-branch-outlives-its-build):
#                answer "may a THROWAWAY producer branch carry this name?" using the SAME DECLARED
#                release model as property 1. Exit 0 = admissible, ⛔ prints nothing (it is a guard,
#                not a report). Exit 2 with `CAUSE=publish-dist-branch-release-namespace-refused`
#                when the name is release-shaped but is NOT the one legal scratch form
#                `<declared-prefix>cut-preflight-artifact-<pid>` that `release-cut.mjs`'s shipped-set
#                preflight really uses. The model lives HERE so a producer cannot invent its own
#                idea of "release-shaped" (⛔ and cannot hardcode the globs); an unreadable
#                declaration refuses (exit 2, `CAUSE=release-model-unreadable`) rather than falling
#                back to a guess.
#
# Exit codes:
#   0  finished — the branch is gone locally (and remotely, when a remote was consulted);
#      also 0 when it was already gone (idempotent finish), and for `--log` on a readable trace,
#      and for `--trace-path`, and for an ADMITTED `--assert-scratch-name`
#   1  a delete actually failed, or the remote could not be read / deleted, or a --cut stage
#      after the merge failed — CAUSE= names which
#   2  usage error / the name is not a release branch / the check could not be performed /
#      a --cut precondition failed / the trace could not be read or written /
#      the record's landing root could not be derived / `--assert-scratch-name` REFUSED the name
#   3  no license to delete: the branch is neither merged into <base>, nor contained in any tag,
#      nor the orphan publish artifact of `plugin/scripts/publish-dist-branch.sh`
#      — refused, nothing deleted
# ── 统一 --help（gap-scripts-sprawl：用法在前、退出 0、无业务副作用）────────────────────
if [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  _gap_help_lib="$(dirname "${BASH_SOURCE[0]}")/gate-script-lib.sh"
  if [ -f "$_gap_help_lib" ]; then . "$_gap_help_lib"; tool_help "$0"; else echo "用法: bash $(basename "$0") [参数…]"; fi
  exit 0
fi
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(cd "$SCRIPT_DIR/../.." && pwd -P)"
remote="origin"
use_remote=1
base=""
dry_run=0
branch=""
do_cut=0
cut_tag=""
trace_file=""
log_mode=0
trace_path_mode=0
assert_scratch_name=""
assert_scratch_set=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --root) repo_root="$2"; shift 2 ;;
    --remote) remote="$2"; shift 2 ;;
    --no-remote) use_remote=0; shift ;;
    --base) base="$2"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    --cut) do_cut=1; shift ;;
    --tag) cut_tag="$2"; shift 2 ;;
    --trace) trace_file="$2"; shift 2 ;;
    --trace-path) trace_path_mode=1; shift ;;
    --log) log_mode=1; shift ;;
    --assert-scratch-name) assert_scratch_name="${2:-}"; assert_scratch_set=1; shift 2 ;;
    -*) echo "release-branch-finish: unknown option: $1" >&2; exit 2 ;;
    *) branch="$1"; shift ;;
  esac
done

# ── the DECLARED release-branch model (gap-release-branch-model-hardcoded-not-configurable) ──────
# `release.globs` decides which branch NAMES this command will finish, and `release.baseline` is the
# default merge base. Two sources, in order:
#
#   1. `RELEASE_BRANCH_GLOBS` / `RELEASE_BRANCH_BASELINE` — supplied by a caller that already read
#      the config (release-branch-janitor.ts does, when it delegates a branch to THIS carrier; that
#      is also what keeps working when the carrier is a COPY that cannot see this repo's config).
#   2. the `release:` section of `.quay/config.yml`, read HERE (upward from `--root`).
#   3. no config / no `release:` section ⇒ the historical model (a documented backward-compatible
#      fallback, mirroring RELEASE_CONFIG_DEFAULTS), so a project that declares nothing keeps the
#      behavior its release tooling always had. A PRESENT but unreadable section REFUSES.
#
# ⛔ WHY THE SECTION IS PARSED IN BASH, not by calling `release-model-check.ts`: this is a bash
# carrier and an embedded `node --experimental-strip-types …` would turn the WHOLE file into an
# embedded-interpreter program under plugin/scripts/sh-census-check.ts's ratchet (measured: +352
# charged lines). The TS reader remains the ONE judge for the meter and the TS carriers; this small
# reader exists only to answer "what did THIS project declare" for a glob/baseline lookup.
release_globs=()
release_baseline=""
_release_unquote() {
  local v="$1"
  v="${v#"${v%%[![:space:]]*}"}"
  v="${v%"${v##*[![:space:]]}"}"
  v="${v%\"}"; v="${v#\"}"; v="${v%\'}"; v="${v#\'}"
  printf '%s' "$v"
}
load_release_model() {
  local line g item key=""
  if [ -n "${RELEASE_BRANCH_GLOBS:-}" ]; then
    while IFS= read -r line; do
      [ -n "$line" ] && release_globs+=("$line")
    done <<< "$RELEASE_BRANCH_GLOBS"
    release_baseline="${RELEASE_BRANCH_BASELINE:-}"
    [ "${#release_globs[@]}" -gt 0 ] && [ -n "$release_baseline" ] || return 1
    return 0
  fi

  local dir="$repo_root" cfg=""
  while [ -n "$dir" ] && [ "$dir" != "/" ]; do
    if [ -f "$dir/.quay/config.yml" ]; then cfg="$dir/.quay/config.yml"; break; fi
    dir="$(dirname "$dir")"
  done

  if [ -z "$cfg" ] || ! grep -qE '^release:([[:space:]]|$)' "$cfg"; then
    # Nothing declared ⇒ the historical model. Built from a prefix variable rather than written as
    # literal patterns so the model has ONE readable definition point in this file.
    local prefix="release"
    release_globs=("${prefix}/*" "${prefix}-*")
    release_baseline="develop"
    return 0
  fi

  # Read the `release:` block only (top-level keys end it). Handles both the inline flow list the
  # init template writes and a block list.
  while IFS= read -r line; do
    local trimmed="${line#"${line%%[![:space:]]*}"}"
    local parts=()
    case "$trimmed" in
      ''|'#'*) continue ;;
      baseline:*) release_baseline="$(_release_unquote "${trimmed#baseline:}")" ; key="" ;;
      globs:*)
        g="$(_release_unquote "${trimmed#globs:}")"
        key="globs"
        if [ -n "$g" ]; then
          g="${g#[}"; g="${g%]}"
          IFS=',' read -r -a parts <<< "$g"
          for item in "${parts[@]}"; do
            item="$(_release_unquote "$item")"
            [ -n "$item" ] && release_globs+=("$item")
          done
          key=""
        fi
        ;;
      -*) if [ "$key" = "globs" ]; then
            item="$(_release_unquote "${trimmed#-}")"
            [ -n "$item" ] && release_globs+=("$item")
          fi ;;
      *) key="" ;;
    esac
  done < <(awk '/^release:[[:space:]]*$/ { inrel=1; next } inrel && /^[^[:space:]#]/ { inrel=0 } inrel { print }' "$cfg")

  [ "${#release_globs[@]}" -gt 0 ] && [ -n "$release_baseline" ] || return 1
  return 0
}

# ── the model's NAME predicates (ONE definition; property 1 and --assert-scratch-name both use them)
# These are extracted rather than re-written at each call site: a second copy of "which names are
# release-shaped" is the drift this script exists to prevent, and the publisher's guard is only
# worth anything if it asks the SAME question the finisher asks.
release_model_matches() { # <name> → 0 when the name matches a DECLARED release.globs pattern
  local g
  for g in "${release_globs[@]}"; do
    # shellcheck disable=SC2254  # the pattern is DATA from the declared model, not a literal here
    case "$1" in $g) return 0 ;; esac
  done
  return 1
}
release_model_prefix() { # → the literal prefix a NEW release-named branch starts with
  local g head
  for g in "${release_globs[@]}"; do
    head="${g%%\**}"
    if [ "$head" != "$g" ] && [ -n "$head" ]; then printf '%s' "$head"; return 0; fi
    if [ "$head" = "$g" ]; then
      case "$g" in */) printf '%s' "$g" ;; *) printf '%s/' "$g" ;; esac
      return 0
    fi
  done
  return 1
}

# ── --assert-scratch-name: the PREVENTION face (gap-ac271-dist-publish-scratch-branch-outlives-its-build) ─
# WHY THIS LIVES HERE AND NOT IN THE PUBLISHER: the release model (`release.globs`) is what defines
# the namespace AC-271 enumerates, and this file already owns it (`load_release_model`, below) and
# the "is this name release-shaped?" predicate (property 1). A producer that re-derived the model
# would be a second definition that can drift — or, worse, a hardcoded pair of globs (the exact
# defect `gap-release-branch-model-hardcoded-not-configurable` closed). So the publisher asks THIS
# file, and the answer is the same one a `--cut` or a janitor delegation would get.
#
# The one ADMITTED release-shaped form is the cut's own throwaway artifact branch,
# `<declared-prefix>cut-preflight-artifact-<pid>` — `release-cut.mjs` creates exactly that name and
# deletes it in its `finally`. Refusing it would break the release cut itself. Everything else that
# matches a DECLARED release glob is refused: a throwaway producer must not write into the
# namespace whose whole invariant is "no untagged branch lives here".
if [ "$assert_scratch_set" -eq 1 ]; then
  if [ -z "$assert_scratch_name" ]; then
    echo "release-branch-finish: --assert-scratch-name needs a name" >&2
    exit 2
  fi
  if ! load_release_model; then
    echo "CAUSE=release-model-unreadable — a \`release:\` section exists for '$repo_root' but yields no usable release.globs / release.baseline, so whether '$assert_scratch_name' may enter the release namespace is UNKNOWN — refusing to fall back to a guess (硬规则 3b)" >&2
    exit 2
  fi
  if release_model_matches "$assert_scratch_name"; then
    scratch_prefix="$(release_model_prefix)" || scratch_prefix=""
    scratch_suffix="${assert_scratch_name#"${scratch_prefix}"cut-preflight-artifact-}"
    scratch_legal=0
    if [ "$scratch_suffix" != "$assert_scratch_name" ] && [ -n "$scratch_suffix" ]; then
      case "$scratch_suffix" in *[!0-9]*) : ;; *) scratch_legal=1 ;; esac
    fi
    if [ "$scratch_legal" -eq 0 ]; then
      echo "CAUSE=publish-dist-branch-release-namespace-refused — '$assert_scratch_name' is release-shaped under the DECLARED release.globs [${release_globs[*]}], and it is not the one admitted scratch form '${scratch_prefix}cut-preflight-artifact-<pid>' that the release cut's own preflight uses. A dist/thumbnail/reading producer must build on a name OUTSIDE the release namespace: an orphan commit written there has no tag and no merge base, so NOTHING can license its removal and AC-271 stays red until a human notices (measured: release/hotfix-0301-reanchor-2463269, 1537 consecutive fail readings)" >&2
      exit 2
    fi
  fi
  exit 0
fi

# ── property 5: the record's LANDING ROOT (the checkout that OWNS the shared git dir) ─────────
# A linked worktree and its main checkout share ONE `.git`; the record must live with its owner,
# so "THE FINISH LEAVES A RECORD" is true of the file a reader of the main ledger opens. This is
# the order-independent derivation (parent of `--git-common-dir`), never `git worktree list`'s
# first entry — that list's order is not guaranteed (see ${CLAUDE_PLUGIN_ROOT}/scripts/dist/repo-root.js).
ledger_root_of() { # <dir> → absolute checkout path, or "" when it cannot be derived
  local d="$1" gd=""
  gd="$(git -C "$d" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" || gd=""
  if [ -z "$gd" ]; then
    # Older git has no --path-format: --git-common-dir may come back RELATIVE to <dir>.
    gd="$(git -C "$d" rev-parse --git-common-dir 2>/dev/null)" || gd=""
    [ -n "$gd" ] || return 1
    case "$gd" in /*) : ;; *) gd="$d/$gd" ;; esac
  fi
  [ -n "$gd" ] || return 1
  ( cd "$(dirname "$gd")" 2>/dev/null && pwd -P ) || return 1
}

# The invocation is "self-rooted" when the checkout it operates on IS the owner of its own git
# dir — i.e. no *other* checkout shares this ledger. The real main checkout and a throwaway clone
# are indistinguishable from inside git (both are self-rooted), so this is deliberately a
# POINTER, not a verdict: it names the absolute path so the reader can judge. A linked-worktree
# invocation can never set it, because there the ledger root is a DIFFERENT directory — which is
# exactly the sharing this property provides.
self_rooted=0
toplevel_of_root="$(git -C "$repo_root" rev-parse --show-toplevel 2>/dev/null)" || toplevel_of_root=""

[ -n "$trace_file" ] || {
  ledger_root="$(ledger_root_of "$repo_root")" || ledger_root=""
  if [ -z "$ledger_root" ]; then
    echo "CAUSE=release-branch-ledger-root-unresolvable — could not derive the checkout that owns '$repo_root''s shared git dir (git rev-parse --git-common-dir failed), so where the record would land is UNKNOWN; refusing to write it to a guess (hard rule 3b)" >&2
    exit 2
  fi
  trace_file="$ledger_root/.quay/release-branch-finish.jsonl"
  # Spelled as an `if` on purpose: the `[ A ] || [ B ] && c=1` shorthand reads as
  # "(A || B) && c=1" to the shell, which sets c when the toplevel is EMPTY (an
  # undeterminable read) — the "could not look ⇒ looks like a hit" shape (hard rule 3b).
  if [ -n "$toplevel_of_root" ] && [ "$ledger_root" = "$toplevel_of_root" ]; then
    self_rooted=1
  fi
}

abs_path() { # <path> → absolute path of the LEAF (which need not exist yet)
  local p="$1" d b d2
  case "$p" in /*) : ;; *) p="$PWD/$p" ;; esac
  d="$(dirname "$p")"; b="$(basename "$p")"
  if d2="$(cd "$d" 2>/dev/null && pwd -P)"; then :; else d2="$d"; fi
  printf '%s/%s\n' "${d2%/}" "$b"
}

# ── --trace-path: answer "where does the record land?" without writing anything ───────────────
if [ "$trace_path_mode" -eq 1 ]; then
  abs_path "$trace_file"
  exit 0
fi

# ── the finish record (property 4): one JSONL line per decision ───────────────────────────────
# Keys are written in a FIXED order (ts, branch, sha, form, tag, base, result, remote_result,
# exit) so `--log`'s reader can pull them back with a positional awk split (no jq dependency,
# and no second parser shape to drift). Values are JSON-escaped: a backslash or a double quote
# in a ref name would otherwise forge a key.
json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

# ── property 5's disclosure face: name the DIRECT quantity (the absolute path) every time ─────
# The WARN is a pointer at that path, not a verdict about which checkout this is (see the header:
# the main checkout and a throwaway clone are indistinguishable from inside git). It is emitted on
# the write path only — `--log` prints the plain `reading:` line instead, and `--trace-path` IS the
# path. A reader who sees a path that is not their main checkout has the whole finding.
trace_landing_note() {
  local abs
  abs="$(abs_path "$trace_file")"
  echo "release-branch-finish: trace=$abs" >&2
  if [ "$self_rooted" -eq 1 ]; then
    echo "WARN: trace lands in an independent clone, not a linked worktree of the main checkout — $abs (this invocation's git dir IS its own root, so NO other main checkout shares this ledger; if '$repo_root' is a scratch clone or a copy, the record is invisible to whoever reads the main checkout's ledger)" >&2
  fi
}

trace_append() { # <result> <form> <tag> <sha> <remote_result> <exit>
  local ts line dir
  ts="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  dir="$(dirname "$trace_file")"
  if [ ! -d "$dir" ]; then
    mkdir -p "$dir" 2>/dev/null || true
  fi
  trace_landing_note
  line="$(printf '{"ts":"%s","branch":"%s","sha":"%s","form":"%s","tag":"%s","base":"%s","result":"%s","remote_result":"%s","exit":%s}' \
    "$ts" "$(json_escape "$branch")" "$(json_escape "$4")" "$(json_escape "$2")" \
    "$(json_escape "$3")" "$(json_escape "$base")" "$(json_escape "$1")" "$(json_escape "$5")" "$6")"
  if ! printf '%s\n' "$line" >> "$trace_file" 2>/dev/null; then
    echo "CAUSE=release-branch-trace-write-failed — the finish record could not be appended to '$trace_file'; the decision above DID take effect, but it left no trace (hard rule 9)" >&2
    return 1
  fi
  return 0
}

# ── --log: read the record back (property 4's read face) ──────────────────────────────────────
if [ "$log_mode" -eq 1 ]; then
  if [ -n "$branch" ]; then
    echo "release-branch-finish: --log takes no branch name (got '$branch')" >&2
    exit 2
  fi
  # Name the file being read BEFORE judging it: "which ledger did I just read?" is otherwise
  # unanswerable from the transcript, and it is the whole question property 5 turns on.
  echo "release-branch-finish: reading=$(abs_path "$trace_file")" >&2
  if [ ! -e "$trace_file" ]; then
    echo "CAUSE=release-branch-trace-missing — no finish record at '$trace_file': the finish step has never been recorded here. This is 'never ran' — ⛔ NOT the same as 'ran and recorded nothing' (hard rule 3b)" >&2
    exit 2
  fi
  if [ ! -r "$trace_file" ]; then
    echo "CAUSE=release-branch-trace-unreadable — '$trace_file' exists but cannot be read; refusing to report 'no finish recorded' for a record that could not be looked at (hard rule 3b)" >&2
    exit 2
  fi
  awk -F'"' '
    {
      ts=""; br=""; sha=""; form=""; tg=""; result=""; rem="";
      for (i = 1; i <= NF; i++) {
        if ($i == "ts") ts = $(i + 2);
        else if ($i == "branch") br = $(i + 2);
        else if ($i == "sha") sha = $(i + 2);
        else if ($i == "form") form = $(i + 2);
        else if ($i == "tag") tg = $(i + 2);
        else if ($i == "result") result = $(i + 2);
        else if ($i == "remote_result") rem = $(i + 2);
      }
      if (tg == "") tg = "-";
      if (rem == "") rem = "-";
      if (sha == "") sha = "-"; else sha = substr(sha, 1, 12);
      printf "%s  %s  form=%s  tag=%s  result=%s  sha=%s  remote=%s\n", ts, br, form, tg, result, sha, rem;
      n++;
    }
    END { printf "trace: %d record(s) in %s\n", n + 0, FILENAME }
  ' "$trace_file"
  exit 0
fi

if [ -z "$branch" ]; then
  echo "release-branch-finish: missing branch name" >&2
  echo "用法: bash $(basename "$0") <release-branch> [--cut --tag <vX.Y.Z>] [--root <repo>] [--remote <name>] [--no-remote] [--base <ref>] [--dry-run] [--trace <file>]" >&2
  echo "     bash $(basename "$0") --log [--trace <file>]" >&2
  exit 2
fi
if [ "$do_cut" -eq 0 ] && [ -n "$cut_tag" ]; then
  echo "release-branch-finish: --tag is only meaningful with --cut (refusing to accept a flag that would do nothing)" >&2
  exit 2
fi

# ── property 1: release names only ────────────────────────────────────────────────────────────
# Refuse anything the DECLARED model (`release.globs`) does not name as a release branch. This is
# what keeps the command from being a generic branch deleter: `develop`, the release line, and
# `task/<id>` are all refused by NAME, before any ref is looked at — on quay's own model, as on any
# project's. A name with whitespace, a leading dash, or a double quote is a usage error, not a
# branch (the quote is also what keeps the finish record unforgeable).
if ! load_release_model; then
  echo "CAUSE=release-model-unreadable — a \`release:\` section exists for '$repo_root' but yields no usable release.globs / release.baseline, so which names this command may finish is UNKNOWN — refusing to fall back to a guess (硬规则 3b)" >&2
  exit 2
fi
if ! release_model_matches "$branch"; then
  echo "CAUSE=not-a-release-branch — refusing to finish '$branch': it matches none of the DECLARED release.globs patterns [${release_globs[*]}] (this is not a general branch deleter)" >&2
  exit 2
fi
case "$branch" in
  *' '*|*$'\t'*|*..*|*'"'*) echo "CAUSE=invalid-branch-name — '$branch' contains whitespace, '..' or a double quote" >&2; exit 2 ;;
esac

# ── resolve the merge base (fail-closed: 'cannot check' is not 'merged') ──────────────────────
if [ -z "$base" ]; then
  if git -C "$repo_root" rev-parse --verify --quiet "refs/heads/${release_baseline}" >/dev/null; then
    base="$release_baseline"
  elif git -C "$repo_root" rev-parse --verify --quiet "refs/remotes/origin/${release_baseline}" >/dev/null; then
    base="origin/${release_baseline}"
  else
    echo "CAUSE=release-branch-base-unresolvable — neither '$release_baseline' nor 'origin/$release_baseline' (the DECLARED release.baseline) resolves in $repo_root, so 'is it merged back?' cannot be answered; refusing to delete anything" >&2
    exit 2
  fi
fi
if ! git -C "$repo_root" rev-parse --verify --quiet "$base^{commit}" >/dev/null; then
  echo "CAUSE=release-branch-base-unresolvable — --base '$base' does not resolve to a commit in $repo_root" >&2
  exit 2
fi

local_ref="refs/heads/$branch"
local_exists=0
tip_sha=""
if git -C "$repo_root" rev-parse --verify --quiet "$local_ref" >/dev/null; then
  local_exists=1
  tip_sha="$(git -C "$repo_root" rev-parse --verify "$local_ref" 2>/dev/null)"
fi

# ── --cut: the cut's landing face (merge back → tag the merge point → finish) ─────────────────
cut_form=""
if [ "$do_cut" -eq 1 ]; then
  if [ -z "$cut_tag" ]; then
    echo "CAUSE=release-branch-cut-needs-tag — --cut needs --tag <vX.Y.Z>: the merge point must be tagged, and the command will not guess a version out of the branch name" >&2
    exit 2
  fi
  case "$cut_tag" in
    *' '*|*$'\t'*|*'"'*) echo "CAUSE=release-branch-cut-invalid-tag — '$cut_tag' contains whitespace or a double quote" >&2; exit 2 ;;
  esac
  if [ "$local_exists" -eq 0 ]; then
    echo "CAUSE=release-branch-cut-no-branch — '$branch' does not exist in $repo_root; there is nothing to land" >&2
    exit 2
  fi
  if git -C "$repo_root" rev-parse --verify --quiet "refs/tags/$cut_tag" >/dev/null; then
    echo "CAUSE=release-branch-cut-tag-exists — tag '$cut_tag' already exists in $repo_root; refusing to re-point an existing version tag (delete it deliberately first if that is really what you mean)" >&2
    exit 2
  fi
  head_ref="$(git -C "$repo_root" symbolic-ref --quiet --short HEAD 2>/dev/null)"
  if [ "$head_ref" != "$base" ]; then
    echo "CAUSE=release-branch-cut-head-not-base — --cut merges INTO '$base', so HEAD must already be '$base' (it is '${head_ref:-detached}'); check out '$base' first (this command does not move your checkout for you)" >&2
    exit 2
  fi
  if [ -n "$(git -C "$repo_root" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
    echo "CAUSE=release-branch-cut-dirty-tree — tracked files are modified in $repo_root; a merge needs a clean tree (untracked files do not block it)" >&2
    exit 2
  fi
  if [ "$dry_run" -eq 1 ]; then
    echo "would-cut: merge '$branch' into '$base' (--no-ff) -> tag '$cut_tag' at the merge point -> finish (delete) '$branch'"
    echo "dry-run: no ref was touched"
    exit 0
  fi
  cut_ahead="$(git -C "$repo_root" rev-list --count "$base..$branch" 2>/dev/null)"
  if [ -z "$cut_ahead" ]; then
    echo "CAUSE=release-branch-cut-merge-check-failed — could not count $base..$branch in $repo_root; refusing to merge (an unanswerable check must not read as 'nothing to merge')" >&2
    exit 2
  fi
  if [ "$cut_ahead" -ne 0 ]; then
    # git-merge(1) runs pre-merge-commit for a --no-ff merge; a rejecting hook aborts it here,
    # and that abort is reported (never a silent merge-missing landing).
    if ! git -C "$repo_root" merge --no-ff --no-edit "$branch" >/dev/null 2>&1; then
      echo "CAUSE=release-branch-cut-merge-failed — merging '$branch' into '$base' failed in $repo_root; the tag was NOT created and the branch was NOT deleted (if the merge is left in progress, resolve or \`git merge --abort\` before retrying)" >&2
      exit 1
    fi
  fi
  merge_point="$(git -C "$repo_root" rev-parse --verify HEAD 2>/dev/null)"
  if [ -z "$merge_point" ]; then
    echo "CAUSE=release-branch-cut-merge-point-unresolvable — could not resolve HEAD after merging '$branch'" >&2
    exit 1
  fi
  if ! git -C "$repo_root" tag -a "$cut_tag" -m "release $cut_tag (SPEC §4.1 release cut)" "$merge_point" >/dev/null 2>&1; then
    echo "CAUSE=release-branch-cut-tag-failed — the merge into '$base' DID land at $merge_point, but creating tag '$cut_tag' failed; the branch is still present, so re-running the tag + finish by hand is safe" >&2
    exit 1
  fi
  echo "cut-merged: '$branch' -> '$base' at $merge_point"
  echo "cut-tagged: '$cut_tag' at $merge_point"
  cut_form="cut"
fi

# ── property 2's THIRD licence: the orphan dist-publish artifact ──────────────────────────────
# Prints ONE word: `eligible` | `no` | `instrument:<what>`.
# ⛔ Four properties, ALL required (see the header). Each read reports its OWN failure instead of
# collapsing into `no` — "could not look" must never be read as "not an artifact" (hard rule 3b),
# and a wrong `no` is silent (the branch simply survives red forever), which is precisely the
# 1537-reading failure this licence exists to end.
publish_artifact_state() { # <ref> → eligible | no | instrument:<which>
  local ref="$1" out rc
  out="$(git -C "$repo_root" rev-list --parents -n 1 "$ref" 2>&1)"
  rc=$?
  [ "$rc" -eq 0 ] || { printf 'instrument:root-commit-read (rev-list exited %s: %s)' "$rc" "$(printf '%s' "$out" | head -1)"; return 0; }
  set -- $out
  [ "$#" -eq 1 ] || { printf 'no'; return 0; }
  out="$(git -C "$repo_root" log -1 --format=%B "$ref" 2>&1)"
  rc=$?
  [ "$rc" -eq 0 ] || { printf 'instrument:publisher-provenance (log exited %s: %s)' "$rc" "$(printf '%s' "$out" | head -1)"; return 0; }
  case "$out" in *"Built by plugin/scripts/publish-dist-branch.sh"*) : ;; *) printf 'no'; return 0 ;; esac
  out="$(git -C "$repo_root" for-each-ref --contains="$tip_sha" --format='%(refname)' refs/remotes/ 2>&1)"
  rc=$?
  [ "$rc" -eq 0 ] || { printf 'instrument:remote-ref-table (for-each-ref exited %s: %s)' "$rc" "$(printf '%s' "$out" | head -1)"; return 0; }
  [ -z "$out" ] || { printf 'no'; return 0; }
  # -c core.quotepath=false: the listing is tested for a literal path and for a `^tasks/` prefix.
  # git C-quotes non-ASCII pathnames by default ⇒ a branch whose tasks are non-ASCII names would
  # read as having NO tasks and be judged deletion-eligible (the destructive direction).
  out="$(git -C "$repo_root" -c core.quotepath=false ls-tree -r --name-only "$ref" 2>&1)"
  rc=$?
  [ "$rc" -eq 0 ] || { printf 'instrument:publisher-tree (ls-tree exited %s: %s)' "$rc" "$(printf '%s' "$out" | head -1)"; return 0; }
  printf '%s\n' "$out" | grep -qxF '.claude-plugin/plugin.json' || { printf 'no'; return 0; }
  printf '%s\n' "$out" | grep -q '^tasks/' && { printf 'no'; return 0; }
  printf 'eligible'
}

# ── property 2: the SHARED compliance definition — merged into <base>, contained in a tag, OR ──
#    (third producer) the orphan publish artifact of plugin/scripts/publish-dist-branch.sh
# ⛔ Fail-closed: none ⇒ refuse. That is the only shape where deleting loses work.
finish_form=""
finish_tag=""
if [ "$local_exists" -eq 1 ]; then
  ahead="$(git -C "$repo_root" rev-list --count "$base..$branch" 2>/dev/null)"
  if [ -z "$ahead" ]; then
    echo "CAUSE=release-branch-merge-check-failed — could not count $base..$branch in $repo_root; refusing to delete (an unanswerable check must not read as 'merged')" >&2
    trace_append "refused-merge-check-failed" "none" "" "" "skipped" 2
    exit 2
  fi
  if [ "$ahead" -eq 0 ]; then
    finish_form="merged"
  else
    # AC-271's second compliant form, spelled the same way the criterion spells it: the tip is
    # held by a tag ⇒ the tag (not the branch) carries those commits ⇒ deleting loses nothing.
    # Read the status on its own line (see the remote-read note below): the "cmd OR rc=status"
    # shorthand reads as a status-read after a pipe to instrument-failure-check's FAMILY-3.
    tags_out="$(git -C "$repo_root" tag --contains "$branch" 2>&1)"
    tag_rc=$?
    if [ "$tag_rc" -ne 0 ]; then
      echo "CAUSE=release-branch-tag-scan-failed — could not enumerate tags containing '$branch' in $repo_root (git tag --contains exited $tag_rc): $tags_out => 'could not look' must not be read as 'no tag holds it' (hard rule 3b)" >&2
      trace_append "refused-tag-scan-failed" "none" "" "" "skipped" 2
      exit 2
    fi
    finish_tag="$(printf '%s\n' "$tags_out" | awk 'NF { print; exit }')"
    if [ -n "$finish_tag" ]; then
      finish_form="tagged"
      echo "tag-license: '$finish_tag' contains '$branch' — its commits are held by the tag"
    else
      artifact_state="$(publish_artifact_state "refs/heads/$branch")"
      case "$artifact_state" in
        eligible) finish_form="orphan-artifact"; echo "artifact-license: '$branch' is the orphan publish artifact of plugin/scripts/publish-dist-branch.sh (root commit + its provenance line + not on any remote + the shipped artifact tree) — nothing outside that commit holds its content" ;;
        instrument:*)
          echo "CAUSE=release-branch-publish-artifact-unreadable — could not read the ${artifact_state#instrument:} for '$branch' in $repo_root; 'could not look' must not be read as 'not a publish artifact' (hard rule 3b)" >&2
          trace_append "refused-publish-artifact-unreadable" "none" "" "$tip_sha" "skipped" 2
          exit 2 ;;
        *)
          echo "CAUSE=release-branch-not-merged — '$branch' carries $ahead commit(s) not in $base, its tip is contained in NO tag, and it is NOT an orphan publish artifact of plugin/scripts/publish-dist-branch.sh; deleting it would lose work. Merge it back first, or run the cut's landing (--cut --tag <vX.Y.Z>) so its version tag holds the tip (AC-271 accepts either form)" >&2
          trace_append "refused-no-license" "none" "" "$tip_sha" "skipped" 3
          exit 3 ;;
      esac
    fi
  fi
fi

# ── property 3: the remote is consulted and never fails silently ──────────────────────────────
remote_has=0
if [ "$use_remote" -eq 1 ]; then
  # Read the exit status on its own line. Writing the "cmd OR rc=status" shorthand inline would be
  # read by instrument-failure-check's FAMILY-3 detector as a status-read that follows a pipe
  # character (it does not distinguish the OR operator from a pipe), which is a shrink-only
  # baseline violation and blocks the commit. There is no `set -e` here, so a failing assignment
  # simply falls through to the status read on the following line.
  remote_out="$(git -C "$repo_root" ls-remote --heads "$remote" "$local_ref" 2>&1)"
  rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "CAUSE=release-branch-remote-unreadable — could not read remote '$remote' in $repo_root (ls-remote exited $rc): $remote_out => 'could not look' is not 'nothing there'; refusing to report a finish" >&2
    trace_append "refused-remote-unreadable" "${finish_form:-none}" "" "$tip_sha" "remote-unreadable" 1
    exit 1
  fi
  if printf '%s\n' "$remote_out" | awk -v ref="$local_ref" '$2 == ref {found=1} END {exit !found}'; then
    remote_has=1
  fi
fi

if [ "$dry_run" -eq 1 ]; then
  if [ "$local_exists" -eq 1 ]; then
    echo "would-delete-local: $branch (license: $finish_form${finish_tag:+ via tag $finish_tag})"
  else
    echo "local-already-gone: $branch"
  fi
  if [ "$use_remote" -eq 1 ]; then
    if [ "$remote_has" -eq 1 ]; then
      echo "would-delete-remote: $remote/$branch"
    else
      echo "remote-already-clean: $remote/$branch"
    fi
  else
    echo "remote-skipped: --no-remote"
  fi
  echo "dry-run: no ref was touched"
  exit 0
fi

[ -n "$cut_form" ] && finish_form="$cut_form" && finish_tag="$cut_tag"

# ── local delete ──────────────────────────────────────────────────────────────────────────────
if [ "$local_exists" -eq 1 ]; then
  # -D (not -d): the license test above is against $base / the tag set, not against HEAD, so
  # `git branch -d` would refuse a legitimately-finished release branch whose tip is not an
  # ancestor of HEAD.
  if ! git -C "$repo_root" branch -D "$branch" >/dev/null 2>&1; then
    echo "CAUSE=release-branch-local-delete-failed — git branch -D '$branch' failed in $repo_root" >&2
    trace_append "delete-failed" "$finish_form" "$finish_tag" "$tip_sha" "skipped" 1
    exit 1
  fi
  echo "deleted-local: $branch (license: $finish_form${finish_tag:+ via tag $finish_tag})"
else
  echo "local-already-gone: $branch"
fi

# ── remote delete ─────────────────────────────────────────────────────────────────────────────
remote_result="skipped"
if [ "$use_remote" -eq 1 ]; then
  if [ "$remote_has" -eq 1 ]; then
    if ! git -C "$repo_root" push -q "$remote" --delete "$local_ref" 2>/dev/null; then
      echo "CAUSE=release-branch-remote-delete-failed — the local branch is gone but '$remote/$branch' was NOT deleted (the push --delete was rejected); re-run to retry the remote half" >&2
      trace_append "remote-delete-failed" "$finish_form" "$finish_tag" "$tip_sha" "remote-delete-failed" 1
      exit 1
    fi
    echo "deleted-remote: $remote/$branch"
    remote_result="deleted-remote"
  else
    echo "remote-already-clean: $remote/$branch"
    remote_result="remote-already-clean"
  fi
else
  echo "remote-skipped: --no-remote"
fi

trace_append "deleted-local" "$finish_form" "$finish_tag" "$tip_sha" "$remote_result" 0 || exit 1

echo "finished: $branch"
exit 0
