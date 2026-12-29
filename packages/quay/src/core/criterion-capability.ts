// QENG — criterion CAPABILITY judge: "is this criterion a READING, or an ACTION?"
// (tasks/gap-criterion-side-effect-unguarded-at-write-and-execution-surface, ADR-004 hardening)
//
// WHY THIS MODULE EXISTS. A goal `criterion` is free-text shell, and the goal paths re-execute
// criteria on a schedule with nobody watching: `check --stale-pass --sweep` rotates the frozen
// population forever, `check --achieved-failing` re-runs every achieved AC in scope. A criterion
// that WRITES is therefore not "a check that happens to have a side effect" — it is an unattended,
// open-ended writer. Measured on the incident that produced this file: one `achieved` AC was
// evaluated in **112 goal rounds**, its criterion really calling `session_create`/`session_send`
// against a live gateway (`quay-fleet` AC-020, 2026-10-12).
//
// The channel conflates 「读数」(a reading — re-running it forever is free) with 「动作」(an action
// — re-running it forever is a machine that keeps acting). This module is the executable form of
// 「criterion 必须是读数」 — the rule previously lived ONLY as prose in an incident document, which
// ADR-004 forbids for a load-bearing rule.
//
// ── ⛔ THE VERDICT COMES FROM CAPABILITY, NEVER FROM SPELLING ────────────────────────────────────
// A criterion string CANNOT be classified by how it is written. Measured on this repository's own
// 227 live criteria, each naive spelling axis fires on things that are plainly readings:
//
//   * 「写动词」(`create|send|commit|push|post|…` as a token)  → 87 hits, all of them DATA:
//     `store-writes-raw-commit`, `post_upgrade_task_count`, `commit_sha`, `merge-base`. A token
//     that happens to contain a write word is not a write.
//   * 「端点字面量」(any `scheme://…` or `host:port`)          → 21 hits, all of them READ-ONLY
//     live probes (`curl -sf … http://$a$ROUTE`) that this repo runs on purpose.
//   * 「按文件名/路径拼写」                                    → the incident proved this twice: the
//     first lock asked "does the file define a `callTool` method" and the offending file HAD one —
//     a forwarding shell straight to the real client; and moving the file out of `test/` "fixed"
//     nothing, because a criterion naming it by EXPLICIT path still executes it (that is how the
//     storm was re-armed 13 minutes after the first "fix").
//
// So the four axes that survive are the ones that judge a MECHANISM:
//   1. `declared-real-infra-artifact`  — the artifact the criterion EXECUTES declares, in its own
//      bytes, that it reaches real infrastructure (`@real-infra`). Same dialect as the workspace
//      static locks, so one declaration serves both readers.
//   2. `declared-write-capable-command` / `declared-real-endpoint` — the WORKSPACE declares the
//      capability in `.quay/criterion-capabilities.json` (an API surface + its proof, or a real
//      endpoint literal). ⛔ Core ships NO cross-project table: which verbs write is a fact about a
//      project, and only that project can declare it.
//   3. `uncertifiable-executed-artifact` — the criterion executes a literal path that does not
//      resolve in the tree it will run in, so its capability cannot be established at all ⇒ the
//      third state, NOT a guess (hard rule 3b). Respelling is irrelevant: `x/y.mjs`,
//      `./x/y.mjs` and `a/../x/y.mjs` resolve identically, which is the whole point of not keying
//      on the string.
//   4. `status-dependent-task-check` — the criterion's exit code is produced by `quay task check
//      <T>`, whose GATE IS SELECTED BY THE TARGET'S CURRENT STATUS (todo → author->ready, a SHAPE
//      gate; ready → execute->done). On a well-formed `todo` task it exits 0, so it can certify a
//      `active→achieved` flip BEFORE the deliverable lands (measured: AC-959, 2026-12-11). This is
//      still a MECHANISM axis, not a spelling one: it recognises THIS CLI's own subcommand (a fact
//      this module reads in its own tree) and then decides on a READING of the target's status.
//
// ── 三态 (hard rule 3b — a verdict machine must not return "looks fine" for "could not read the
//    input") ───────────────────────────────────────────────────────────────────────────────────
//   read-only      — nothing above fired; the criterion is re-runnable forever.
//   side-effecting — a capability was DECLARED (axes 1/2) ⇒ refuse.
//   not-evaluated  — the capability could not be established (axes 3/4) ⇒ refuse, with a DIFFERENT
//                    stable code per reason, because "declared dangerous", "unreadable artifact" and
//                    "the gate it invokes reads the target's status" are different facts and a
//                    caller must be able to tell them apart.
// ⛔ Both refusals are fail-closed and carry a stable `code`; a caller branches on the code, never
//   on the message text.
//
// ⛔ PURE READER — nothing here executes anything, and nothing here spawns. Text in, verdict out
//   (the same "pure judgment + injected seam" shape as `criterion-fidelity.ts`, the sibling axis).

import fs from "node:fs";
import path from "node:path";

/** The capability pragma an artifact carries in its own head. ONE dialect, two consumers: this
 *  judge (execution surface) and a workspace's static lock over `goals/**` (commit surface). */
export const REAL_INFRA_PRAGMA = "@real-infra";

/** The file a workspace uses to declare capability it owns. Read from the goal store's `.quay/`. */
export const CAPABILITY_FILE = "criterion-capabilities.json";

/** The three-state capability verdict. */
export type CriterionCapability = "read-only" | "side-effecting" | "not-evaluated";

/** The stable refusal codes. ⛔ Callers branch on THESE, never on a message. */
export type CriterionCapabilityCode =
  | "criterion-side-effect"
  | "criterion-capability-unevaluable"
  | "criterion-status-dependent-gate";

/** The mechanism that produced a reason — enumerated so a red can be argued with, not just obeyed. */
export type CapabilityRule =
  | "declared-real-infra-artifact"
  | "declared-write-capable-command"
  | "declared-real-endpoint"
  | "uncertifiable-executed-artifact"
  | "status-dependent-task-check";

export interface CapabilityReason {
  rule: CapabilityRule;
  /** what fired (the artifact path / the command id / the endpoint literal) */
  detail: string;
  /** the MECHANISM behind the declaration — the evidence, so the red is arguable */
  proof?: string;
}

export interface CapabilityJudgment {
  capability: CriterionCapability;
  /** non-null exactly when `capability !== "read-only"` */
  code: CriterionCapabilityCode | null;
  /** empty ⟺ read-only. Never empty for a refusal (hard rule 3: enumerate, don't boolean). */
  reasons: CapabilityReason[];
}

/** A workspace's declared capability. `writeCapableCommands[].pattern` is a regex SOURCE string
 *  (data, not code — Core never imports workspace code). */
export interface CapabilityDeclaration {
  writeCapableCommands?: Array<{ id: string; pattern: string; capability?: string; proof?: string }>;
  realEndpoints?: string[];
}

const DECLARATION_EMPTY: CapabilityDeclaration = Object.freeze({ writeCapableCommands: [], realEndpoints: [] });

/**
 * Read the workspace's capability declaration. ⛔ Best-effort by design: an absent or unreadable
 * file means "this workspace declared nothing", which is a fact about the workspace — it is NOT
 * silently equal to "this workspace declared everything is safe" (that would be hard rule 3b's
 * failure mode). The axes that do not depend on a declaration (artifact pragma, uncertifiable
 * artifact) keep working either way.
 */
export function readCapabilityDeclaration(root: string): CapabilityDeclaration {
  const file = path.join(root, ".quay", CAPABILITY_FILE);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return DECLARATION_EMPTY;
  }
  try {
    const parsed = JSON.parse(raw) as CapabilityDeclaration;
    if (!parsed || typeof parsed !== "object") return DECLARATION_EMPTY;
    return {
      writeCapableCommands: Array.isArray(parsed.writeCapableCommands) ? parsed.writeCapableCommands.filter((c) => c && typeof c.pattern === "string") : [],
      realEndpoints: Array.isArray(parsed.realEndpoints) ? parsed.realEndpoints.filter((e) => typeof e === "string") : [],
    };
  } catch {
    return DECLARATION_EMPTY;
  }
}

// ── shell tokenization (quote-aware) ─────────────────────────────────────────────────────────────
// Only enough shell to find EXECUTED ARTIFACTS — ⛔ not a shell parser, and never a place where a
// verdict is decided (that is the declaration axes' job above).

/** A `#` in a command WORD position starts a comment to end of line (POSIX sh). ⛔ Must be handled
 *  or a commented-out line is read as if the shell would run it — measured: AC-294's criterion
 *  carries `# … /manager assertions were …`, and treating that as a command invented an
 *  unresolvable `/manager` "artifact" out of prose. */
function startsComment(text: string, i: number): boolean {
  if (text[i] !== "#") return false;
  if (i === 0) return true;
  const prev = text[i - 1];
  return /[\s;|&(]/.test(prev);
}

/**
 * If a here-doc operator (`<<`, `<<-`) starts at `at`, return the index of the LAST character of
 * its body (the newline that ends the delimiter line), else null.
 *
 * The delimiter is the next word, with any quoting removed (`<<'P'` and `<<P` both delimit on `P`);
 * the body runs to the first line that is exactly the delimiter (leading tabs stripped for `<<-`).
 */
function readHereDoc(text: string, at: number): { end: number } | null {
  let i = at + 2;
  let stripTabs = false;
  if (text[i] === "-") {
    stripTabs = true;
    i++;
  }
  while (text[i] === " " || text[i] === "\t") i++;
  let delim = "";
  let quote: string | null = null;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quote !== null) {
      if (c === quote) {
        quote = null;
        continue;
      }
      delim += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (/[\s;|&<>]/.test(c)) break;
    delim += c;
  }
  if (delim === "") return null;
  // skip to the end of the opening line
  let j = text.indexOf("\n", i);
  if (j === -1) return null;
  for (;;) {
    const lineEnd = text.indexOf("\n", j + 1);
    const rawLine = text.slice(j + 1, lineEnd === -1 ? text.length : lineEnd);
    const line = stripTabs ? rawLine.replace(/^\t+/, "") : rawLine;
    if (line === delim || (lineEnd === -1 && line === delim)) return { end: lineEnd === -1 ? text.length : lineEnd };
    if (lineEnd === -1) return null; // unterminated here-doc — treat the rest as the body
    j = lineEnd;
  }
}

/** Split a criterion into the command strings a shell would run (split on UNQUOTED `|`, `&`,
 *  `;`, newline). Quoted separators are preserved — that is what keeps `node -e "a | b"` one
 *  command and, later, keeps an inline program from being mistaken for a path. */
export function splitShellCommands(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote !== null) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (startsComment(text, i)) {
      while (i < text.length && text[i] !== "\n") i++;
      out.push(cur); // a comment runs to end-of-line ⇒ it always ends the command
      cur = "";
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === "\\") {
      cur += c + (text[i + 1] ?? "");
      i++;
      continue;
    }
    if (c === "<" && text[i + 1] === "<") {
      // A here-doc: everything up to the delimiter line is the PROGRAM BODY, not shell. ⛔ Skipping
      // it is not tidiness — the body of `python3 - <<'P' … P` is a Python program whose docstrings
      // are prose, and reading that prose as shell invented `/manager` out of a sentence in AC-294.
      const here = readHereDoc(text, i);
      if (here !== null) {
        out.push(cur);
        cur = "";
        i = here.end;
        continue;
      }
    }
    if (c === "\n" || c === ";") {
      out.push(cur);
      cur = "";
      continue;
    }
    if (c === "|" || c === "&") {
      // ⛔ `&` inside a REDIRECTION is not a command separator: `2>&1`, `>&2` and `&> file` are one
      // command, and splitting them truncated the command's LATER positionals (measured 2026-12-29:
      // `node --test > /tmp/log 2>&1 absent.test.mjs` lost the absent artifact entirely, so a
      // genuinely missing executed file bought no refusal). `&&` and a bare `&` still separate.
      const inRedirect = c === "&" && (text[i - 1] === ">" || text[i + 1] === ">");
      if (!inRedirect) {
        out.push(cur);
        cur = "";
        if (text[i + 1] === c) i++;
        continue;
      }
      cur += c;
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

interface Word {
  text: string;
  /** true when the word came from a quoted region — quoted words are never a script path */
  quoted: boolean;
}

/** Quote-aware word split: whitespace OUTSIDE quotes separates; a quoted region becomes ONE word
 *  with its quotes removed (so `'a b.mjs'` is a single word containing a space, which the
 *  path test below rejects as "not a single path token"). */
function splitWords(cmd: string): Word[] {
  const out: Word[] = [];
  let cur = "";
  let quote: string | null = null;
  let quoted = false;
  let started = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote !== null) {
      if (c === quote) {
        quote = null;
        continue;
      }
      cur += c;
      started = true;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      quoted = true;
      started = true;
      continue;
    }
    if (/\s/.test(c)) {
      if (started) out.push({ text: cur, quoted });
      cur = "";
      quoted = false;
      started = false;
      continue;
    }
    cur += c;
    started = true;
  }
  if (started) out.push({ text: cur, quoted });
  return out;
}

/** Interpreters whose first non-flag argument is the program they execute. */
const INTERPRETERS = new Set(["node", "nodejs", "python", "python3", "bash", "sh", "dash", "zsh", "bun", "deno", "ruby", "perl"]);

/** Interpreter flags whose ARGUMENT is the program text itself (`node -e '<program>'`), so the
 *  next word is never an artifact. */
const INLINE_PROGRAM_FLAGS = new Set(["-e", "-c", "--eval", "-p", "--print", "-m"]);

/** Interpreter flags that turn the interpreter into a FILE-LIST RUNNER: every positional word
 *  after them is a program the runner EXECUTES (`node --test a.test.mjs b.test.mjs`), not one
 *  program plus its arguments. ⛔ Exactly the flags that take NO value — a `--test-*` option
 *  (`--test-reporter=tap`, `--test-concurrency=2`) configures the run and names no file. */
const FILE_LIST_RUNNER_FLAGS = new Set(["--test"]);

const SCRIPT_EXT = /\.(mjs|cjs|js|jsx|mts|cts|ts|tsx|sh|bash|py|rb|pl|zsh)$/;

/** Characters that make a token a NON-literal: a variable reference, a glob, a regex, a
 *  substitution, a URL query… None of them names a file we could read, so none is an artifact.
 *  ⛔ This is not a spelling rule — it is "the string does not denote one file at judge time". */
const NON_LITERAL = /[$`*?[\]{}()<>^~!]/;

/** Shell REDIRECTION operator whose operand is the NEXT word (`> /tmp/log`, `2> out.txt`, `< in`).
 *  ⛔ The operand is a file the SHELL opens — never an argument to the program — so it is not an
 *  artifact the criterion EXECUTES. Reading it as one made the gate's verdict a function of whether
 *  a leftover log happened to exist (measured 2026-12-29: a criterion ending
 *  `node --test "$T" > /tmp/ac333.out 2>&1` certified `/tmp/ac333.out` as an interpreter artifact,
 *  so the same tree judged `read-only` on a developer host that had the temp file and
 *  `not-evaluated` on a fresh CI checkout — the AC8 production-surface "zero false positives"
 *  assertion was red for nine days because of it). */
const REDIRECT_OP_WITH_OPERAND = /^(?:\d+|&)?(?:>>?|<)$/;

/** Shell redirection with the operand ATTACHED (`>/tmp/log`, `2>>log`, `2>&1`, `>&2`). Ignored
 *  whole: there is no separate word to skip, and an fd target (`&1`) is not a path at all. */
const REDIRECT_ATTACHED = /^(?:\d+|&)?(?:>>?|<)\S/;

/** Can this token denote a single file path? */
function isLiteralPathToken(text: string, quoted: boolean): boolean {
  if (quoted) return false;
  if (text.length < 3) return false;
  if (/\s/.test(text)) return false;
  if (text.startsWith("-")) return false;
  if (NON_LITERAL.test(text)) return false;
  return text.includes("/") || SCRIPT_EXT.test(text);
}

/** One program a criterion executes, and HOW the shell reaches it — the distinction decides whether
 *  a missing file is `not-runnable` (the shell says so, precisely) or a lie (the interpreter says
 *  "false" about a command that never ran). See `executedArtifacts`. */
export interface ExecutedArtifact {
  path: string;
  via: "interpreter" | "direct";
}

/**
 * The artifacts a criterion EXECUTES (as opposed to merely reads). ⛔ Deliberately narrow: only a
 * program POSITION counts — `node <path>`, `python3 <path>`, `bash <path>`, `--test <path>`, or a
 * directly-executed `./x` / `x.sh`. A path mentioned inside an inline program (`node -e "…import(
 * './x.ts')…"`), inside a grep pattern, or as a data file argument is NOT an execution.
 *
 * A FILE-LIST runner (`node --test a b`) contributes EVERY positional, because each one is
 * executed; a single-program interpreter contributes ONLY the first, because its later positionals
 * are that program's arguments. ⛔ The count is not the reading — the runner flag is.
 *
 * ⛔ This function produces CANDIDATES for the `uncertifiable` axis only. It never decides
 * "dangerous" — a name is not a capability.
 *
 * `via` is not bookkeeping. A MISSING directly-executed program (`./scripts/gone.sh`) makes the
 * SHELL exit 126/127, which `verdictFromAcceptance` already maps to `not-evaluated (not-runnable)`
 * — a precise, existing answer. A missing INTERPRETER argument (`node gone/x.mjs`) makes the
 * interpreter exit 1 ("Cannot find module"), which the runner maps to **`fail`** — it asserts "this
 * criterion is FALSE" about a command that never ran. Same class of defect as the one this module
 * exists for, so only the second arm is worth pre-empting (measured: taking both arms pre-empted
 * `goal-gate-verdict-mapping.test.mjs`'s own 127 case and made a precise verdict vaguer).
 */
export function executedArtifacts(criterion: string): ExecutedArtifact[] {
  const out: ExecutedArtifact[] = [];
  for (const cmd of splitShellCommands(String(criterion))) {
    const words = splitWords(cmd).filter((w) => w.text !== "");
    let i = 0;
    // leading `VAR=value` assignments (and an `env` prefix) are not the command word
    while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i].text)) i++;
    if (words[i]?.text === "env") {
      i++;
      while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i].text)) i++;
    }
    const head = words[i]?.text;
    if (!head) continue;
    if (!INTERPRETERS.has(path.basename(head))) {
      // A directly-executed program — but `./x.sh` / `x.sh` only. ⛔ A bare `/word` is NOT an
      // execution: a URL route (`/manager`, `/architecture`) reads as one, and "it starts with a
      // slash" is exactly the spelling-based judgment this judge refuses to make. An absolute path
      // to a compiler-less executable without a script extension is a MISS for the uncertifiable
      // axis — the axis is a backstop, and losing a backstop case is preferable to inventing one.
      if (head.startsWith("./") || (SCRIPT_EXT.test(head) && head.includes("/"))) {
        if (isLiteralPathToken(head, words[i].quoted)) out.push({ path: head, via: "direct" });
      }
      continue;
    }
    // The interpreter's own program argument — and, for a FILE-LIST runner (`node --test a b`),
    // EVERY positional the runner will execute. ⛔ Reading only the first one made the verdict a
    // function of ARGUMENT ORDER: `node --test <present> <absent>` certified nothing, while
    // `<absent> <present>` was refused (measured 2026-12-20 on AC-1025, whose criterion names
    // `plugin/test/claim-protocol-concurrency.test.mjs` — a file that never existed in git history,
    // yet the criterion was flipped `achieved` on a run that resolved the other argument).
    let skipNext = false;
    let fileList = false;
    for (let k = i + 1; k < words.length; k++) {
      const w = words[k];
      if (skipNext) {
        skipNext = false;
        continue;
      }
      if (w.text === "-") break; // stdin (a pipe or a here-doc) — no external artifact
      // ⛔ A REDIRECTION is neither a flag nor a positional: its operand is a file the shell opens
      // (a log, a capture) and the program is never handed it. Skipping it here is what keeps a
      // criterion's verdict from depending on a leftover temp file — see REDIRECT_OP_WITH_OPERAND.
      if (REDIRECT_OP_WITH_OPERAND.test(w.text)) {
        skipNext = true;
        continue;
      }
      if (REDIRECT_ATTACHED.test(w.text)) continue;
      if (w.text.startsWith("-")) {
        const flag = w.text.split("=")[0];
        if (INLINE_PROGRAM_FLAGS.has(flag) && !w.text.includes("=")) skipNext = true;
        else if (FILE_LIST_RUNNER_FLAGS.has(w.text)) fileList = true;
        continue;
      }
      if (isLiteralPathToken(w.text, w.quoted)) out.push({ path: w.text, via: "interpreter" });
      // ⛔ A single-program interpreter stops here: its second positional is an ARGUMENT
      // (`node script.mjs data.json`), so reading it as an executed artifact would invent a
      // refusal. The file-list reading is switched on by the runner flag, never by the count.
      if (!fileList) break;
    }
  }
  return out;
}

// ── axis 4 — STATUS-DEPENDENT GATES (`quay task check <T>`) ─────────────────────────────────────
//
// `quay task check <T>` is the ONE quay verb whose EXIT CODE is a function of the target's CURRENT
// status: `packages/quay-native/src/store.ts::check()` dispatches `todo → author->ready` (a SHAPE
// gate — the task's plan/AC/DoD artifacts are present and long enough) and only `ready →
// execute->done` reads the delivery evidence. So on a well-formed `todo` task the command exits 0,
// and a goal criterion ENDING in it can be flipped `achieved` before the deliverable lands.
// Measured 2026-12-11T00:31:46Z on AC-959 (`… quay.ts task check
// gap-selector-fastpath-deterministic-replay --json --root /data/home/yale/work/quay`): judged
// achieved while that task was `ready`, then red once it was promoted.
//
// ⛔ Recognising `quay task check` is NOT the forbidden spelling heuristic: it identifies THIS
//   CLI's own subcommand (a fact this module can read beside itself — `core/` and
//   `packages/quay-native/` ship together), and the VERDICT is then decided by a READING of the
//   target's status file, never by how the command is spelled.
// ⛔ A status that cannot be READ stays `not-evaluated` (hard rule 3b): a non-file provider
//   (`--provider github`) has no `tasks/<id>.md`, and silence there must not become a pass.

/** Quay's own CLI program names — `quay`, `quay-native`, or the source/built file of either. A
 *  criterion running one of these runs THIS repository's CLI. */
const QUAY_CLI_BASENAMES = new Set(["quay", "quay.js", "quay.ts", "quay-native", "quay-native.js", "quay-native.ts"]);

/** Package-manager launchers that sit between the shell and the program without changing WHICH
 *  program runs (`npx quay …` is `quay`). Their own flags are skipped; `--package`/`-p` take a
 *  package NAME, which is never the CLI. */
const LAUNCHERS = new Set(["npx", "pnpx", "bunx", "yarn", "pnpm"]);

/** `quay task check` flags that take a VALUE — the value must never be read as the task id.
 *  (`--format json` is a documented alias for `--json`; its value is `json`, not a task.) */
const TASK_CHECK_VALUE_FLAGS = new Set(["--root", "--provider", "--format"]);

/** A task id is a single path segment. Anything else is not a task id we can resolve a status for,
 *  so the axis does not fire (⛔ never a path traversal out of the store). */
const TASK_ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** One `quay task check` the criterion runs, and the store it is told to read (`--root`). */
export interface TaskCheckInvocation {
  taskId: string;
  /** the value of a literal `--root` on THIS command; `null` = the CLI's own cwd is the store. */
  rootFlag: string | null;
}

/** The words after a shell command's program, when that program is quay's own CLI; else `null`. */
function quayArgv(words: Word[]): string[] | null {
  let i = 0;
  while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i].text)) i++;
  if (words[i]?.text === "env") {
    i++;
    while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i].text)) i++;
  }
  while (i < words.length && LAUNCHERS.has(path.basename(words[i].text))) {
    i++;
    while (i < words.length && words[i].text.startsWith("-")) {
      i += words[i].text === "--package" || words[i].text === "-p" ? 2 : 1;
    }
  }
  if (i >= words.length) return null;
  if (INTERPRETERS.has(path.basename(words[i].text))) {
    // the interpreter's own program argument — the same position `executedArtifacts` reads
    let k = i + 1;
    let skipNext = false;
    for (; k < words.length; k++) {
      const w = words[k];
      if (skipNext) {
        skipNext = false;
        continue;
      }
      if (w.text === "-") return null; // stdin — the program is not a file we can name
      if (w.text.startsWith("-")) {
        if (INLINE_PROGRAM_FLAGS.has(w.text.split("=")[0]) && !w.text.includes("=")) skipNext = true;
        continue;
      }
      break;
    }
    if (k >= words.length) return null;
    if (!QUAY_CLI_BASENAMES.has(path.basename(words[k].text))) return null;
    i = k;
  }
  if (!QUAY_CLI_BASENAMES.has(path.basename(words[i].text))) return null;
  return words.slice(i + 1).map((w) => w.text);
}

/**
 * The `quay task check <T>` invocations a criterion performs. ⛔ Narrow on purpose: only a command
 * whose PROGRAM is quay's CLI, whose first two subcommand words are exactly `task check`, counts.
 * A path mentioned inside an inline program (`node -e "… task check …"`) is not an execution —
 * the same rule `executedArtifacts` follows, and the same reason: a string is not a verb.
 */
export function quayTaskCheckInvocations(criterion: string): TaskCheckInvocation[] {
  const out: TaskCheckInvocation[] = [];
  for (const cmd of splitShellCommands(String(criterion))) {
    const argv = quayArgv(splitWords(cmd).filter((w) => w.text !== ""));
    if (argv === null || argv[0] !== "task" || argv[1] !== "check") continue;
    let taskId: string | null = null;
    let rootFlag: string | null = null;
    for (let k = 2; k < argv.length; k++) {
      const a = argv[k];
      if (a.startsWith("--")) {
        const eq = a.indexOf("=");
        const name = eq === -1 ? a : a.slice(0, eq);
        if (!TASK_CHECK_VALUE_FLAGS.has(name)) continue;
        let value: string | null = eq === -1 ? null : a.slice(eq + 1);
        if (value === null && argv[k + 1] !== undefined && !argv[k + 1].startsWith("-")) {
          value = argv[k + 1];
          k++;
        }
        if (name === "--root" && value !== null) rootFlag = value;
        continue;
      }
      if (taskId === null) taskId = a;
    }
    if (taskId === null || !TASK_ID_SHAPE.test(taskId)) continue;
    out.push({ taskId, rootFlag });
  }
  return out;
}

/** The `status:` a task file declares. `null` = the file carries no readable status (⛔ never
 *  "not done", never "done" — the caller must treat it as unreadable, hard rule 3b). */
function taskFileStatus(text: string): string | null {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (fm === null) return null;
  for (const line of fm[1].split(/\r?\n/)) {
    const kv = /^status\s*:\s*(.*)$/.exec(line);
    if (kv === null) continue;
    const value = kv[1].trim().replace(/^["']|["']$/g, "");
    return value === "" ? null : value;
  }
  return null;
}

/** Does the file carry the artifact's own capability declaration in its head? A read failure is
 *  NOT a claim either way (⛔ it is not "safe") — the `uncertifiable` axis handles the absence. */
function artifactDeclaresRealInfra(abs: string): boolean {
  try {
    return fs.readFileSync(abs, "utf8").slice(0, 4096).includes(REAL_INFRA_PRAGMA);
  } catch {
    return false;
  }
}

/**
 * Judge ONE criterion string. Pure: `root` is the tree the criterion will run in (the criterion's
 * cwd — a branch-mode goal's criterion worktree when that is what the caller resolved), and every
 * path is resolved against it, so the verdict survives being respelled.
 */
export function judgeCriterionCapability(
  criterion: string,
  opts: { root: string; declaration?: CapabilityDeclaration },
): CapabilityJudgment {
  const source = typeof criterion === "string" ? criterion : "";
  const declaration = opts.declaration ?? readCapabilityDeclaration(opts.root);
  const sideEffecting: CapabilityReason[] = [];

  // axis 2a — the workspace declares a write-capable API surface
  for (const cmd of declaration.writeCapableCommands ?? []) {
    let re: RegExp;
    try {
      re = new RegExp(cmd.pattern);
    } catch {
      continue; // an unparseable pattern declares nothing — ⛔ never a silent "safe" either way
    }
    if (re.test(source)) {
      sideEffecting.push({ rule: "declared-write-capable-command", detail: cmd.id, ...(cmd.proof ? { proof: cmd.proof } : {}) });
    }
  }
  // axis 2b — the workspace declares a real endpoint
  for (const endpoint of declaration.realEndpoints ?? []) {
    if (endpoint !== "" && source.includes(endpoint)) {
      sideEffecting.push({ rule: "declared-real-endpoint", detail: endpoint });
    }
  }

  // axis 1 + axis 3 — the artifacts the criterion executes
  const uncertifiable: CapabilityReason[] = [];
  for (const artifact of executedArtifacts(source)) {
    const abs = path.isAbsolute(artifact.path) ? artifact.path : path.join(opts.root, artifact.path);
    if (!fs.existsSync(abs)) {
      // ⛔ ONLY the interpreter arm — see `ExecutedArtifacts`' own note: a missing direct-exec makes
      // the shell say 126/127 (already `not-runnable`, precise), while a missing interpreter argument
      // would be reported as a plain `fail`, i.e. as "this criterion is false". Pre-empting the first
      // would trade a precise verdict for a vaguer one and protect nothing (the file is not there to
      // run); pre-empting the second replaces a lie with the truth.
      if (artifact.via === "interpreter") {
        uncertifiable.push({ rule: "uncertifiable-executed-artifact", detail: artifact.path, proof: "does not resolve under the criterion's cwd, so its capability cannot be established (and the interpreter would report its absence as a plain failure, ⛔ not as not-evaluated)" });
      }
      continue;
    }
    if (artifactDeclaresRealInfra(abs)) {
      sideEffecting.push({ rule: "declared-real-infra-artifact", detail: artifact.path, proof: `${path.basename(abs)} carries ${REAL_INFRA_PRAGMA} in its own head` });
    }
  }

  // axis 4 — the criterion's verdict is produced by a gate that reads the TARGET'S STATUS.
  const statusDependent: CapabilityReason[] = [];
  for (const invocation of quayTaskCheckInvocations(source)) {
    // The store the command itself will read: a literal `--root` wins, else the criterion's cwd.
    const storeRoot = invocation.rootFlag === null
      ? opts.root
      : path.isAbsolute(invocation.rootFlag) ? invocation.rootFlag : path.join(opts.root, invocation.rootFlag);
    const file = path.join(storeRoot, "tasks", `${invocation.taskId}.md`);
    let raw: string;
    try {
      raw = fs.readFileSync(file, "utf8");
    } catch {
      statusDependent.push({
        rule: "status-dependent-task-check",
        detail: invocation.taskId,
        proof: `no readable ${file}, so the status that selects the gate cannot be established (a non-file provider has no status file at all)`,
      });
      continue;
    }
    const status = taskFileStatus(raw);
    if (status === "done") continue;
    statusDependent.push({
      rule: "status-dependent-task-check",
      detail: invocation.taskId,
      proof: `${file} declares status=${status === null ? "(unreadable)" : status}, and \`quay task check\` selects its gate from that status: a non-done task is judged by the author->ready SHAPE gate, which exits 0 without any delivery evidence`,
    });
  }

  // A DECLARED capability outranks an uncertifiable one: "this is known to write" is a stronger
  // and more actionable statement than "this could not be read", and both refuse anyway.
  if (sideEffecting.length > 0) return { capability: "side-effecting", code: "criterion-side-effect", reasons: sideEffecting };
  // Both remaining axes are `not-evaluated`, but they are DIFFERENT facts (hard rule 3b): a missing
  // artifact vs. a gate that reads the target's status. The status axis is the more specific and
  // more actionable one, so it names the code while the reasons still enumerate EVERY axis that
  // fired (hard rule 3 — never collapse to a boolean).
  const unevaluable = [...statusDependent, ...uncertifiable];
  if (unevaluable.length > 0) {
    return {
      capability: "not-evaluated",
      code: statusDependent.length > 0 ? "criterion-status-dependent-gate" : "criterion-capability-unevaluable",
      reasons: unevaluable,
    };
  }
  return { capability: "read-only", code: null, reasons: [] };
}

/** One-line, log-shaped rendering of a refusal — ⛔ the `code` is what callers branch on; this is
 *  for a human reading a ledger. */
export function capabilityRefusalReason(j: CapabilityJudgment): string {
  const why = j.reasons.map((r) => `${r.rule}: ${r.detail}${r.proof ? ` (${r.proof})` : ""}`).join("; ");
  return `${j.code}: criterion refused BEFORE execution — it is not a reading. ${why}. Fix: make it a zero-side-effect reading (assert on a file/log/state); if a real one-shot proof is needed, run it explicitly with --allow-side-effects.`;
}

/**
 * The execution-surface GATE, as a function of (criterion, the tree it will run in, the workspace
 * that owns it). Returns `null` when the criterion is a reading — a non-null judgment is a REFUSAL.
 *
 * MOVED HERE from `core/goal-store.ts` (tasks/gap-routine-architecture-analysis-god-function-
 * creategoalstore): the predicate belongs beside the judge it composes, and the store's four
 * `runAcceptance` sites now live in three composed modules (`goal-store-checks`, `goal-store-sweep`)
 * plus the CLI — all of which would otherwise import it back from the store's host file. ⛔ One
 * definition, never one per consumer (hard rule 5b).
 *
 * ⛔ The DECLARATION is read from `workspaceRoot` (the workspace that owns the goal), never from
 * `criterionCwd`: a branch-mode criterion runs on a worktree that need not carry the declaration.
 * The ARTIFACTS, by contrast, resolve against `criterionCwd` — the tree the command will actually
 * run in.
 */
export function capabilityRefusalAt(
  criterion: string,
  criterionCwd: string,
  workspaceRoot: string,
): CapabilityJudgment | null {
  const j = judgeCriterionCapability(criterion, {
    root: criterionCwd,
    declaration: readCapabilityDeclaration(workspaceRoot),
  });
  return j.capability === "read-only" ? null : j;
}
