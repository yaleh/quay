// @test-group engine
// text-checker-cli-template.test.mjs — the shared CLI shell for the TEXT-FILE checkers (routine
// `semantic-dedup-scan`, finding `dispatch-check-cli-shell`, runId
// `semantic-dedup-scan-1798198775097`, kind `same-symbol-multi-file`, verdict `real-duplication`,
// requested action `extract runTextCheckerCli({resolvePath, check, render, onAbsent})`).
//
// THE FINDING, verbatim: "The whole CLI shell is copy-paste - same --root/--file/--json/--help loop,
// same two-level repo-root default, same JSON-or-PASS/RED rendering, same exit mapping, same
// isDirectEntry guard - leaving only the absent-file policy genuinely different."
//
// THE FIX: gate-script-base.ts#runTextCheckerCli owns the shell ONCE. Each carrier keeps only its help
// text, its PASS/RED wording (`render`) and its absent-file policy (`onAbsent`).
//
// WHAT THIS FILE PINS — each half can take a false value, and the source predicates are run on
// FIXTURES FIRST (硬规则 2/3b: a predicate that only ever says "clean" is an echo, not a reading):
//   (1) THE EXTRACTION — neither carrier still carries a shell atom, and each calls the template
//       exactly once. The atom predicate is exercised on a synthetic PRE-FIX `main()` first.
//   (2) THE TEMPLATE'S CONTRACT — help wins anywhere; an unknown `--flag` AND a bare stray token both
//       exit 2 in the carriers' pre-extraction message shape; the file is read before `check`; the
//       `--json` arm prints the carrier's result while its EXIT CODE still comes from `render`; and
//       `onAbsent(filePath, json)` owns the missing-file answer including its own exit code per arm.
//   (3) THE ABSENT-FILE DIVERGENCE IS PRESERVED — the SAME missing file is RED for the preference
//       checker and PASS for the record checker. That is the one thing this template must NOT unify;
//       a future "cleanup" that folds `onAbsent` into a boolean reds here (硬规则 3b: "the file is not
//       there" is not one answer in this family).
//   (4) THE RATCHET — no module under plugin/scripts re-grows a private `--file` token walk. The
//       allowlist carries a reason per entry AND is checked in both directions (an entry whose file
//       converged, or was renamed away, must be removed — otherwise the list goes stale and silently
//       stops guarding anything).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
// The repo's ONE 按位置不按关键词 primitive. `maskComments` — NOT `buildNonCodeMask`: every atom this
// file judges lives INSIDE A STRING LITERAL (`a === "--file"`), and the non-code mask erases string
// literals along with comments, which would make the predicate blind to exactly the defect it names.
// Comments are still masked, so an atom quoted in prose does not count (硬规则 2).
import { maskComments } from "../scripts/source-text-lib.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(__dirname, "..", "scripts");
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const NODE_FLAGS = ["--no-warnings", "--experimental-strip-types"];

/** The two carriers the finding names, plus the file whose `main()` the finding says was copied. */
const CARRIERS = ["dispatch-preference-check.ts", "dispatch-record-fingerprint-reason-check.ts"];

/** Mask comments so the atom predicate judges CODE POSITIONS only (硬规则 2). String literals stay
 *  visible — the atoms are comparisons against a string literal, so masking strings would blind it. */
function codeText(src) {
  const mask = maskComments(src);
  let out = "";
  for (let i = 0; i < src.length; i++) out += mask[i] ? " " : src[i];
  return out;
}

// ── (1) the extraction ───────────────────────────────────────────────────────────────────────────────
// One atom per copy the finding enumerates. The last group is the shell's TAIL (the JSON emit, the
// carriers' own read, the message shape); the two-level repo-root default now lives ONCE, in the
// shared home, which is why it is an atom a CARRIER must not carry.
const GLUE_ATOMS = [
  { what: "the --root token walk", re: /a\s*===\s*"--root"/ },
  { what: "the --file token walk", re: /a\s*===\s*"--file"/ },
  { what: "the --json token walk", re: /a\s*===\s*"--json"/ },
  { what: "the two-level repo-root default", re: /dirname\(\s*fileURLToPath\(\s*import\.meta\.url\s*\)\s*\)\s*,\s*"\.\."\s*,\s*"\.\."/ },
  { what: "the carriers' own file read", re: /fs\.readFileSync\(\s*filePath\s*,\s*"utf8"\s*\)/ },
  { what: "the JSON emit", re: /console\.log\(\s*JSON\.stringify\(\s*result,\s*null,\s*2\s*\)\s*\)/ },
  { what: "the unknown-argument exit", re: /unknown argument:\s*\$\{\s*a\s*\}/ },
];

function glueAtomsIn(src) {
  const code = codeText(src);
  return GLUE_ATOMS.filter((a) => a.re.test(code)).map((a) => a.what);
}

/** A faithful reconstruction of the shell BOTH carriers used to carry — the predicate's positive
 *  fixture. Its shape is the finding's, not a convenient one: token loop + read + JSON/verdict + exit. */
const PRE_FIX_MAIN = `
export function main(argv: string[]): number {
  let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  let fileOverride: string | undefined;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") {
      root = path.resolve(argv[++i] ?? ".");
    } else if (a === "--file") {
      fileOverride = argv[++i];
    } else if (a === "--json") {
      json = true;
    } else {
      console.error(\`sample-check: unknown argument: \${a}\`);
      return 2;
    }
  }
  const filePath = resolvePath(root, fileOverride);
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    return 1;
  }
  const result = check(text, filePath);
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log("PASS");
  }
  return result.ok ? 0 : 1;
}
`;

test("the atom predicate takes BOTH values: the pre-fix main reads dirty, a delegated main reads clean", () => {
  const before = glueAtomsIn(PRE_FIX_MAIN);
  // The fixture must trip EVERY atom — otherwise a carrier could keep that atom and read "clean".
  assert.deepEqual(before, GLUE_ATOMS.map((a) => a.what), `the pre-fix fixture must carry every atom, carried: ${before.join(" / ")}`);
  const after = `
export function main(argv: string[]): number {
  return runTextCheckerCli(argv, { name: "sample-check", helpText: "help", resolvePath, check, render, onAbsent });
}
`;
  assert.deepEqual(glueAtomsIn(after), [], "a delegated main must carry no glue atom");
});

test("the atom predicate is POSITIONAL — an atom quoted in a comment does not count", () => {
  const prose = `// the retired shell was: if (a === "--root") { ... } and console.log(JSON.stringify(result, null, 2))\n`;
  assert.deepEqual(glueAtomsIn(prose), [], "a comment mentioning the atoms must not read as carrying them");
});

for (const carrier of CARRIERS) {
  test(`${carrier} — carries NO glue atom and calls runTextCheckerCli exactly once`, () => {
    const src = fs.readFileSync(path.join(SCRIPTS, carrier), "utf8");
    assert.deepEqual(glueAtomsIn(src), [], `${carrier} still carries the retired shell`);
    const calls = codeText(src).match(/\brunTextCheckerCli\s*(?:<[^>]*>)?\s*\(/g) ?? [];
    assert.equal(calls.length, 1, `${carrier} must call the shared template exactly once, found ${calls.length}`);
  });
}

test("the shell lives ONCE — the two-level repo-root default is in the shared home, not in either carrier", () => {
  const base = fs.readFileSync(path.join(SCRIPTS, "gate-script-base.ts"), "utf8");
  const occurrences = codeText(base).match(/dirname\(\s*fileURLToPath\(\s*import\.meta\.url\s*\)\s*\)/g) ?? [];
  assert.equal(occurrences.length, 1, "the two-level default must be computed in exactly one place");
  assert.match(codeText(base), /\brunTextCheckerCli\s*(?:<[^>]*>)?\s*\(/);
});

// ── (2) the template's contract ─────────────────────────────────────────────────────────────────────

/** A workspace + a probe module that drives gate-script-base#runTextCheckerCli with a spec the two
 *  real carriers do not have: it proves the TEMPLATE owns the arms, not the carriers. The probe's
 *  `onAbsent` returns a DIFFERENT exit code per arm (7 for --json, 9 for text) so "onAbsent owns the
 *  answer" is a reading, not a claim. */
function makeProbe(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `text-cli-${tag}-`));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, "root");
  fs.mkdirSync(root, { recursive: true });
  const moduleUrl = pathToFileURL(path.join(SCRIPTS, "gate-script-base.ts")).href;
  const probe = path.join(dir, "probe.mjs");
  fs.writeFileSync(
    probe,
    `import path from "node:path";
import { runTextCheckerCli } from ${JSON.stringify(moduleUrl)};
const code = runTextCheckerCli(process.argv.slice(2), {
  name: "probe-check",
  helpText: "probe-check help",
  resolvePath: (root, fileOverride) => (fileOverride ? path.resolve(root, fileOverride) : path.join(root, "default.txt")),
  check: (text, filePath) => ({ ok: text.trim() === "good", got: text.trim(), filePath }),
  render: (result) =>
    result.ok
      ? { exitCode: 0, stream: "stdout", lines: ["PASS: " + result.got + " @ " + result.filePath] }
      : { exitCode: 1, stream: "stderr", lines: ["RED: " + result.got, "  path: " + result.filePath] },
  onAbsent: (filePath, json) => ({
    exitCode: json ? 7 : 9,
    stream: "stdout",
    lines: ["ABSENT" + (json ? " json" : "") + ": " + filePath],
  }),
});
process.exitCode = code;
`,
    "utf8",
  );
  return { dir, root, probe, defaultFile: path.join(root, "default.txt") };
}

function runProbe(probePath, args, cwd) {
  return spawnSync("node", [...NODE_FLAGS, probePath, ...args], { encoding: "utf8", cwd });
}

test("template — --help wins anywhere and prints the CARRIER's help text (exit 0)", () => {
  const { probe } = makeProbe("help");
  for (const argv of [["--help"], ["-h"], ["--json", "--help"]]) {
    const r = runProbe(probe, argv, REPO_ROOT);
    assert.equal(r.status, 0, `${argv.join(" ")} must exit 0:\n${r.stdout}\n${r.stderr}`);
    assert.equal(r.stdout, "probe-check help\n", `--help must print the spec's helpText, got: ${JSON.stringify(r.stdout)}`);
    assert.equal(r.stderr, "", "--help must not write to stderr");
  }
});

test("template — an unknown --flag AND a bare stray token both exit 2 in the carriers' message shape", () => {
  const { probe } = makeProbe("usage");
  const flag = runProbe(probe, ["--bogus"], REPO_ROOT);
  assert.equal(flag.status, 2, `an unknown flag must exit 2:\n${flag.stdout}${flag.stderr}`);
  assert.equal(flag.stderr, "probe-check: unknown argument: --bogus\n", "the message keeps the carrier name prefix");

  // ⛔ A BARE token is not a `--flag`, so the shared parser alone would DROP it and run with defaults
  // (硬规则 3b: an unread argument must not read as "no arguments"). The template rejects it too.
  const bare = runProbe(probe, ["bogus"], REPO_ROOT);
  assert.equal(bare.status, 2, `a bare stray token must exit 2:\n${bare.stdout}${bare.stderr}`);
  assert.equal(bare.stderr, "probe-check: unknown argument: bogus\n");
});

test("template — the file is read for the carrier: --root feeds resolvePath, the text feeds check", () => {
  const { root, probe, defaultFile } = makeProbe("read");
  fs.writeFileSync(defaultFile, "good\n", "utf8");
  const ok = runProbe(probe, ["--root", root], REPO_ROOT);
  assert.equal(ok.status, 0, `--root <dir> must read <dir>/default.txt:\n${ok.stdout}${ok.stderr}`);
  assert.equal(ok.stdout, `PASS: good @ ${defaultFile}\n`, "resolvePath(root, undefined) must name the default file");

  // The default root is the template's own two-level parent = the repo root (the carriers' convention).
  const absent = runProbe(probe, [], REPO_ROOT);
  assert.equal(absent.status, 9, `an absent default file must reach onAbsent:\n${absent.stdout}${absent.stderr}`);
  assert.equal(absent.stdout, `ABSENT: ${path.join(REPO_ROOT, "default.txt")}\n`, "no --root ⇒ the plugin/scripts two-level parent");
});

test("template — render owns the exit code; --json prints the carrier's result and still uses render's code", () => {
  const { dir, probe } = makeProbe("render");
  const bad = path.join(dir, "bad.txt");
  fs.writeFileSync(bad, "bad\n", "utf8");
  const red = runProbe(probe, ["--file", bad], REPO_ROOT);
  assert.equal(red.status, 1, `a failing check must exit 1:\n${red.stdout}${red.stderr}`);
  assert.equal(red.stderr, `RED: bad\n  path: ${bad}\n`, "render's lines go to render's stream, verbatim");

  const jsonRed = runProbe(probe, ["--file", bad, "--json"], REPO_ROOT);
  assert.equal(jsonRed.status, 1, "the --json arm's EXIT CODE must come from render, not from the body");
  assert.deepEqual(
    JSON.parse(jsonRed.stdout),
    { ok: false, got: "bad", filePath: bad },
    "the --json body is the carrier's judged result, printed verbatim",
  );
});

test("template — onAbsent(filePath, json) owns the missing-file answer INCLUDING its own exit code", () => {
  const { dir, probe } = makeProbe("absent");
  const gone = path.join(dir, "gone.txt");
  const text = runProbe(probe, ["--file", gone], REPO_ROOT);
  assert.equal(text.status, 9, "the text arm must return onAbsent's code untouched");
  assert.equal(text.stdout, `ABSENT: ${gone}\n`);

  const json = runProbe(probe, ["--file", gone, "--json"], REPO_ROOT);
  assert.equal(json.status, 7, "the --json arm must return onAbsent's code for that arm");
  assert.equal(json.stdout, `ABSENT json: ${gone}\n`, "onAbsent is told whether --json was given");
});

// ── (3) the absent-file divergence the template deliberately does NOT unify ─────────────────────────

function makeEmptyRoot(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `text-cli-${tag}-`));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runChecker(carrier, args) {
  return spawnSync("node", [...NODE_FLAGS, path.join(SCRIPTS, carrier), ...args], { encoding: "utf8", timeout: 120_000 });
}

test("ABSENT-FILE DIVERGENCE — the SAME missing file is RED for the preference checker and PASS for the record checker", () => {
  const empty = makeEmptyRoot("divergence");
  const pref = runChecker("dispatch-preference-check.ts", ["--root", empty]);
  assert.equal(pref.status, 1, `a missing preference file must be RED:\n${pref.stdout}${pref.stderr}`);
  assert.match(pref.stderr, /preference file not found/);

  const rec = runChecker("dispatch-record-fingerprint-reason-check.ts", ["--root", empty]);
  assert.equal(rec.status, 0, `a missing record file must be PASS (no dispatch ⇒ nothing to verify):\n${rec.stdout}${rec.stderr}`);
  assert.match(rec.stdout, /no dispatch-record file/);

  // The same split in the --json arm — the policy is not a text-mode-only accident.
  const prefJson = runChecker("dispatch-preference-check.ts", ["--root", empty, "--json"]);
  assert.equal(prefJson.status, 1);
  assert.equal(JSON.parse(prefJson.stdout).fileExists, false, "the preference --json body reports the absent file");
  const recJson = runChecker("dispatch-record-fingerprint-reason-check.ts", ["--root", empty, "--json"]);
  assert.equal(recJson.status, 0);
  assert.equal(JSON.parse(recJson.stdout).ok, true, "the record --json body reports PASS");
});

// ── (4) the ratchet — no NEW private `--file` token walk ────────────────────────────────────────────

/** A token walk that reads `--file` itself. Positional: an exact string literal compared against the
 *  loop variable (or a `case`/`startsWith` arm) at a CODE position. */
const PRIVATE_FILE_SHELL = /(?:===|!==)\s*"--file"|"--file"\s*(?:===|!==)|case\s+"--file"|startsWith\(\s*"--file"\s*\)/;

/** Carriers allowed to keep a private `--file` walk, each with the reason it is not this template's
 *  shape. Checked in BOTH directions below: an entry that no longer carries the shell must go. */
const PRIVATE_SHELL_ALLOWED = [
  {
    file: "preference-notification-check.ts",
    why:
      "three input MODES (--text inline sample / --file sample / default real-log): the real-log verdict " +
      "is built from TWO reads (log + preference baseline) and its unreadable-sample answer is exit 2 (a " +
      "usage error), not PASS/RED — so it is not the 'read one text, judge it' face this template owns",
  },
];

function privateFileShellIn(src) {
  return PRIVATE_FILE_SHELL.test(codeText(src));
}

test("the ratchet predicate takes BOTH values on fixtures", () => {
  assert.equal(privateFileShellIn(PRE_FIX_MAIN), true, "the pre-fix main must read as a private shell");
  assert.equal(privateFileShellIn("// retired: a === \"--file\"\n"), false, "a prose mention must not read as a shell");
  assert.equal(
    privateFileShellIn('for (;;) { if (a === "--file") fileOverride = argv[++i]; }'),
    true,
    "any spelling of the walk (=== / case / startsWith) must be caught",
  );
  assert.equal(privateFileShellIn('for (;;) { switch (a) { case "--file": break; } }'), true);
});

test("RATCHET — every hand-rolled --file shell under plugin/scripts is either gone or on the reasoned allowlist", () => {
  const offenders = [];
  for (const file of fs.readdirSync(SCRIPTS).filter((f) => f.endsWith(".ts"))) {
    if (!privateFileShellIn(fs.readFileSync(path.join(SCRIPTS, file), "utf8"))) continue;
    if (PRIVATE_SHELL_ALLOWED.some((a) => a.file === file)) continue;
    offenders.push(file);
  }
  assert.deepEqual(
    offenders,
    [],
    `these modules re-grew the private --file shell: ${offenders.join(", ")} — delegate to ` +
      `gate-script-base#runTextCheckerCli, or add an entry to PRIVATE_SHELL_ALLOWED with a reason`,
  );

  // The two converged carriers must NOT be on the allowlist (a stale exemption hides a regression).
  for (const carrier of CARRIERS) {
    assert.ok(
      !PRIVATE_SHELL_ALLOWED.some((a) => a.file === carrier),
      `${carrier} converged — it must not sit on the allowlist`,
    );
  }
});

test("RATCHET — the allowlist is not stale in EITHER direction", () => {
  for (const entry of PRIVATE_SHELL_ALLOWED) {
    const file = path.join(SCRIPTS, entry.file);
    assert.ok(fs.existsSync(file), `allowlisted file ${entry.file} no longer exists — remove or repoint the entry`);
    assert.equal(
      privateFileShellIn(fs.readFileSync(file, "utf8")),
      true,
      `${entry.file} no longer carries a private --file shell — remove its allowlist entry`,
    );
    assert.ok(entry.why.length > 40, `the allowance for ${entry.file} must state a real reason`);
  }
});
