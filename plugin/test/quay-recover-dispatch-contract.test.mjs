// @test-group engine
// quay-recover-dispatch-contract.test.mjs — pins the NEW `quay-recover-dispatch` skill and its
// three routing entries (tasks/gap-codex-recover-dispatch-skill-and-routing).
//
// WHY THIS FILE EXISTS: a skill is prose, and prose gets paraphrased away (ADR-004). The contract
// below is POSITIONAL (hard rule 2): it judges the skill by the SECTION it lives in and the STEP
// line it occupies, not by "the word appears somewhere in the file". The same checker is the
// negative control: a copy that instructs a driver start / a `done` write / an AC tick REDS and
// names the offending line.
//
// Modes:
//   node --experimental-strip-types plugin/test/quay-recover-dispatch-contract.test.mjs
//       → normal node:test run against the real repo (positive readings + negative controls)
//   node --experimental-strip-types plugin/test/quay-recover-dispatch-contract.test.mjs --skill <path>
//       → standalone judgment of ONE skill file (used by the negative controls, and by a human
//         checking a copy); exit 0 = contract holds, exit 1 = violations printed, naming each.
//
// AC coverage:
//   AC1  the seven required properties, each anchored to its section / step line
//   AC3  the negative control: a mutated copy reds and names the violation
//   AC4  the three routing entries exist (operator ## Routing + execute gate-check region +
//        drivers' "recovery dispatch does not need this skill" section) and the operator's
//        prohibited list is unchanged; scripts/agents-claude-drift-check.ts is green
//   AC5  the "not cron / not driver / not time / not attempt-count" statements are positional
//        (present in the ENTRY CONDITION section) and no `needs_human_cause` enum is introduced

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SKILL_REL = path.join("plugin", "skills", "quay-recover-dispatch", "SKILL.md");
const SKILL_PATH = path.join(REPO_ROOT, SKILL_REL);

// ── the checker (shared by the normal run and the standalone `--skill` mode) ─────────────────────

/** Split a markdown doc into `## <heading>` → body blocks (heading text lowercased, trimmed). */
export function sectionsOf(src) {
  const out = new Map();
  let cur = null;
  let buf = [];
  const flush = () => {
    if (cur !== null) out.set(cur, buf.join("\n"));
  };
  for (const line of src.split("\n")) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) {
      flush();
      cur = m[1].trim().toLowerCase();
      buf = [];
    } else if (cur !== null) {
      buf.push(line);
    }
  }
  flush();
  return out;
}

/** Look a section up by its LEADING name: headings carry detail suffixes
 *  ("Entry condition — human-triggered ONLY", "Triage (step 2 detail) — …"), and the contract
 *  names the section by its leading phrase. Exact match wins, else the prefix form. */
export function getSection(sections, name) {
  if (sections.has(name)) return sections.get(name);
  for (const [key, body] of sections) {
    if (key.startsWith(`${name} `) || key.startsWith(`${name}:`)) return body;
  }
  return undefined;
}

/** A line that says "do X" but also carries a negation is a prohibition, not an instruction.
 *  This keeps the boundaries section ("never start a driver") legal while a real instruction
 *  ("run `quay driver start`") reds. */
const NEGATED = /(\bnever\b|\bnot\b|\bno\b|\bdon't\b|\bdo not\b|\bdoes not\b|⛔|不|禁止|永不)/i;

/** Things this skill must never instruct. Each entry: [ruleName, regex, why]. */
const FORBIDDEN_INSTRUCTIONS = [
  ["starts-a-driver", /\bquay\s+driver\s+(?:start|restart)\b/i, "recovery must not start/restart a driver"],
  ["starts-drivers-script", /\bstart-drivers(?:\.(?:ts|sh|js))?\b/i, "recovery must not invoke start-drivers"],
  ["writes-done", /(?:--status\s+done\b|status\s*[:=]\s*done\b|\bstatus\s*→\s*done\b)/i, "recovery must never write status done"],
  ["ticks-ac", /(?:\btick(?:s|ing)?\s+(?:the\s+)?(?:AC|DoD)\b|\bcheck(?:ing)?\s+off\s+(?:the\s+)?AC\b|勾\s*(?:AC|选))|^\s*-\s*\[x\]/i, "recovery must never tick AC/DoD"],
];

/** The seven properties AC1 requires, each anchored to a section (positional). */
const REQUIRED_PROPERTIES = [
  ["human-trigger-only", "entry condition", /explicitly/i],
  ["cas-expectedstatus", "steps", /expectedstatus/i],
  ["does-not-start-worker", "hard boundaries", /never start a worker/i],
  ["never-writes-done", "hard boundaries", /never write\s+`?done`?/i],
  ["never-ticks-ac", "hard boundaries", /never tick\s+ac/i],
  ["gate-refusal-triage", "triage", /genuine unmet ac/i],
  ["stays-needs-human-lists-conditions", "stay needs-human", /missing external conditions/i],
];

/** Seven numbered steps, each with the token its step must carry. */
const REQUIRED_STEPS = [
  [1, "read-state", /task_get/i],
  [2, "triage-gate-refusal", /triage-gate-refusal/i],
  [3, "judge-readiness", /judge-readiness/i],
  [4, "cas-write", /expectedstatus/i],
  [5, "hand-off-to-existing-driver", /hand-off-to-existing-driver/i],
  [6, "stop-after-flip", /stop-after-flip/i],
  [7, "record", /^\s*7\.\s*\*\*record\*\*/im],
];

/**
 * Judge one SKILL.md source against the contract.
 * Returns { ok, violations: string[] } — a violation NAMES the rule and the offending line.
 */
export function checkRecoverDispatchSkill(src) {
  const violations = [];
  const sections = sectionsOf(src);

  // frontmatter identity
  if (!src.startsWith("---\n") || !/^name:\s*quay-recover-dispatch\s*$/m.test(src)) {
    violations.push("frontmatter: a YAML block with `name: quay-recover-dispatch` is required");
  }

  // required sections
  for (const [, section] of REQUIRED_PROPERTIES) {
    if (getSection(sections, section) === undefined) violations.push(`section: missing "## ${section}"`);
  }
  for (const name of ["steps", "routing"]) {
    if (getSection(sections, name) === undefined) violations.push(`section: missing "## ${name}"`);
  }

  // AC1: the seven properties, each in ITS section
  for (const [rule, section, re] of REQUIRED_PROPERTIES) {
    const body = getSection(sections, section);
    if (body === undefined) continue; // already reported
    if (!re.test(body)) violations.push(`${rule}: "## ${section}" does not carry ${re}`);
  }

  // the seven numbered steps
  const steps = getSection(sections, "steps") ?? "";
  for (const [n, name, re] of REQUIRED_STEPS) {
    const line = steps
      .split("\n")
      .find((l) => new RegExp(`^\\s*${n}\\.\\s`).test(l));
    if (!line) {
      violations.push(`step ${n} (${name}): no line starting "${n}." under "## Steps"`);
      continue;
    }
    if (!re.test(line) && !new RegExp(`^\\s*${n}\\.\\s*\\*\\*${name}\\*\\*`).test(line)) {
      violations.push(`step ${n} (${name}): line does not carry ${re}: ${line.trim()}`);
    }
  }

  // AC5 (positional): the four non-triggers live in the ENTRY CONDITION section
  const entry = getSection(sections, "entry condition") ?? "";
  for (const trigger of ["cron", "driver", "time", "attempt"]) {
    if (!new RegExp(`\\b${trigger}`, "i").test(entry)) {
      violations.push(`no-auto-requeue: "## Entry condition" does not name the ${trigger} trigger`);
    }
  }
  // AC5: no new enum / automatic re-enqueue mechanism
  if (/needs_human_cause/i.test(src)) {
    violations.push("no-auto-requeue: introduces a `needs_human_cause` enum (forbidden)");
  }

  // AC3: forbidden INSTRUCTIONS (a negation on the same line keeps a prohibition legal)
  src.split("\n").forEach((line, i) => {
    for (const [rule, re, why] of FORBIDDEN_INSTRUCTIONS) {
      if (re.test(line) && !NEGATED.test(line)) {
        violations.push(`${rule}: ${why} — line ${i + 1}: ${line.trim()}`);
      }
    }
  });

  return { ok: violations.length === 0, violations };
}

/** Parse the operator's canonical prohibited-actions block into a normalized set. */
export function prohibitedItems(src) {
  const m = src.match(/<!--\s*PROHIBITED-AUTONOMOUS-ACTIONS[\s\S]*?-->([\s\S]*?)<!--\s*\/PROHIBITED-AUTONOMOUS-ACTIONS\s*-->/);
  if (!m) return null;
  return new Set(
    m[1]
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("- "))
      .map((l) => l.replace(/^-\s*/, "").trim())
  );
}

const OPERATOR_PROHIBITED_UNCHANGED = [
  "no independent AC/DoD ticking",
  "no task close or completion",
  "no SELECT or execute milestone",
  "no worker launch",
  "no merge, ABSORB, or schedule continuation",
  "no treating transcript/session evidence as authoritative state",
];

/** AC4: the three routing entries + the unchanged operator prohibition list. */
export function checkRouting(root) {
  const violations = [];
  const read = (rel) => {
    try {
      return fs.readFileSync(path.join(root, rel), "utf8");
    } catch {
      violations.push(`routing: cannot read ${rel}`);
      return null;
    }
  };

  const operator = read(path.join("plugin", "skills", "quay-task-operator", "SKILL.md"));
  if (operator !== null) {
    const routingHeading = operator.split("\n").findIndex((l) => /^##\s+Routing\b/.test(l));
    if (routingHeading === -1) {
      violations.push("routing/operator: no `## Routing` section");
    } else {
      const after = operator.split("\n").slice(routingHeading).join("\n");
      if (!/\$quay-execute/.test(after)) violations.push("routing/operator: ## Routing does not route implementation to $quay-execute");
      if (!/\$quay-recover-dispatch/.test(after)) violations.push("routing/operator: ## Routing does not route recovery to $quay-recover-dispatch");
    }
    const items = prohibitedItems(operator);
    if (items === null) {
      violations.push("routing/operator: PROHIBITED-AUTONOMOUS-ACTIONS block is missing");
    } else {
      const missing = OPERATOR_PROHIBITED_UNCHANGED.filter((x) => !items.has(x));
      const extra = [...items].filter((x) => !OPERATOR_PROHIBITED_UNCHANGED.includes(x));
      if (missing.length || extra.length) {
        violations.push(
          `routing/operator: prohibited list CHANGED (missing: ${missing.join("; ") || "none"} | extra: ${extra.join("; ") || "none"})`
        );
      }
    }
  }

  const execute = read(path.join("plugin", "skills", "execute", "SKILL.md"));
  if (execute !== null) {
    const lines = execute.split("\n");
    const gateIdx = lines.findIndex((l) => /\*\*`gate-check`\*\*/.test(l));
    if (gateIdx === -1) {
      violations.push("routing/execute: no `gate-check` step to anchor the routing to");
    } else {
      const near = lines.slice(gateIdx, gateIdx + 30);
      const routeLine = near.findIndex((l) => /\$quay-recover-dispatch/.test(l));
      if (routeLine === -1) {
        violations.push("routing/execute: $quay-recover-dispatch is not stated within the gate-check step");
      }
      const region = near.join("\n");
      if (!/never force\s+`?done`?/i.test(region)) violations.push("routing/execute: gate refusal does not forbid forcing done");
      if (!/never tick an ac/i.test(region)) violations.push("routing/execute: gate refusal does not forbid ticking an AC");
    }
  }

  const drivers = read(path.join("plugin", "skills", "drivers", "SKILL.md"));
  if (drivers !== null) {
    const headingIdx = drivers.split("\n").findIndex((l) => /^##\s+Recovery dispatch does not need this skill/i.test(l));
    if (headingIdx === -1) {
      violations.push("routing/drivers: no `## Recovery dispatch does not need this skill` section");
    } else {
      const endIdx = drivers.split("\n").findIndex((l, i) => i > headingIdx && /^##\s/.test(l));
      const section = drivers.split("\n").slice(headingIdx, endIdx === -1 ? undefined : endIdx).join("\n");
      if (!/\$quay-recover-dispatch/.test(section)) violations.push("routing/drivers: section does not name $quay-recover-dispatch");
      if (!/already running/i.test(section)) violations.push("routing/drivers: section does not say an already-running driver picks the task up");
    }
  }

  return { ok: violations.length === 0, violations };
}

// ── standalone mode: judge ONE skill file and exit (the negative-control entry point) ────────────
// Must run BEFORE the node:test registrations below so the subprocess never enters the runner.
const skillArgIdx = process.argv.indexOf("--skill");
if (skillArgIdx !== -1) {
  const target = process.argv[skillArgIdx + 1];
  if (!target) {
    console.error("usage: <this file> --skill <path-to-SKILL.md>");
    process.exit(2);
  }
  let src;
  try {
    src = fs.readFileSync(target, "utf8");
  } catch (e) {
    console.error(`CANNOT-READ: ${target}: ${e.message}`);
    process.exit(2);
  }
  const r = checkRecoverDispatchSkill(src);
  if (!r.ok) {
    for (const v of r.violations) console.error(`VIOLATION: ${v}`);
    console.error(`RED: ${r.violations.length} contract violation(s) in ${target}`);
    process.exit(1);
  }
  console.log(`GREEN: ${target} satisfies the quay-recover-dispatch contract`);
  process.exit(0);
}

// ── normal node:test mode ────────────────────────────────────────────────────────────────────────

const realSkill = fs.readFileSync(SKILL_PATH, "utf8");

test("AC1: the skill exists and the seven required properties are in their named sections", () => {
  const r = checkRecoverDispatchSkill(realSkill);
  assert.deepEqual(r.violations, [], `contract violations:\n${r.violations.join("\n")}`);
  // Report each property individually so the evidence is per-item, not one opaque PASS.
  const sections = sectionsOf(realSkill);
  for (const [rule, section] of REQUIRED_PROPERTIES) {
    assert.ok(getSection(sections, section) !== undefined, `${rule}: section "## ${section}" must exist`);
  }
});

test("AC1: the seven numbered steps are positional (line starts with N. and carries its token)", () => {
  const steps = getSection(sectionsOf(realSkill), "steps");
  assert.ok(steps, "## Steps must exist");
  for (const [n, name, re] of REQUIRED_STEPS) {
    const line = steps.split("\n").find((l) => new RegExp(`^\\s*${n}\\.\\s`).test(l));
    assert.ok(line, `step ${n} (${name}) must be a line starting "${n}." under ## Steps`);
    assert.ok(
      re.test(line) || new RegExp(`^\\s*${n}\\.\\s*\\*\\*${name}\\*\\*`).test(line),
      `step ${n} (${name}) must carry ${re}: ${line}`
    );
  }
});

test("AC5: 'not cron / driver / time / attempt-count' lives in the Entry condition section; no needs_human_cause enum", () => {
  const entry = getSection(sectionsOf(realSkill), "entry condition");
  assert.ok(entry, "## Entry condition must exist");
  for (const trigger of ["cron", "driver", "time", "attempt"]) {
    assert.match(entry, new RegExp(`\\b${trigger}`, "i"), `entry condition must name the ${trigger} non-trigger`);
  }
  assert.equal(/needs_human_cause/i.test(realSkill), false, "must not introduce a needs_human_cause enum / automatic re-enqueue path");
});

test("AC3: negative control — a copy instructing a driver start REDS and names the violation", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recover-dispatch-neg-"));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const mutations = [
    ["driver-start", "\n\nTo recover, run `quay driver start --kind worker`.\n", /starts-a-driver/],
    ["start-drivers", "\n\nInvoke start-drivers.ts after the flip.\n", /starts-drivers-script/],
    ["writes-done", "\n\nAfter the gate passes, set status: done.\n", /writes-done/],
    ["ticks-ac", "\n\nTick the AC boxes that already passed.\n", /ticks-ac/],
  ];
  for (const [tag, injected, rule] of mutations) {
    const copy = path.join(dir, `${tag}.md`);
    fs.writeFileSync(copy, realSkill + injected);
    const res = spawnSync(process.execPath, ["--experimental-strip-types", fileURLToPath(import.meta.url), "--skill", copy], {
      encoding: "utf8",
      timeout: 120_000,
    });
    assert.equal(res.status, 1, `${tag}: a mutated copy must RED (stdout=${res.stdout}, stderr=${res.stderr})`);
    assert.match(res.stderr, rule, `${tag}: the checker must NAME the violated rule; got: ${res.stderr}`);
    assert.match(res.stderr, /VIOLATION:/, `${tag}: the violation must be printed`);
  }

  // positive control for the same mechanism: the UNMUTATED copy is green
  const pristine = path.join(dir, "pristine.md");
  fs.writeFileSync(pristine, realSkill);
  const ok = spawnSync(process.execPath, ["--experimental-strip-types", fileURLToPath(import.meta.url), "--skill", pristine], {
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(ok.status, 0, `the unmutated copy must be GREEN: ${ok.stderr}`);
});

test("AC4: the three routing entries exist and the operator's prohibited list is unchanged", () => {
  const r = checkRouting(REPO_ROOT);
  assert.deepEqual(r.violations, [], `routing violations:\n${r.violations.join("\n")}`);
});

test("AC4: scripts/agents-claude-drift-check.ts is green", () => {
  const res = spawnSync(
    process.execPath,
    ["--experimental-strip-types", path.join(REPO_ROOT, "scripts", "agents-claude-drift-check.ts")],
    { encoding: "utf8", timeout: 120_000 }
  );
  assert.equal(res.status, 0, `drift check must be green:\n${res.stdout}\n${res.stderr}`);
});

test("AC6 (source half): the Codex package's single declaration carries quay-recover-dispatch", () => {
  // The Codex package include/exclude lists live in plugin/hosts.json (task gap-host-skills-single-source);
  // plugin/codex-skills.json is gone.
  const hosts = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "plugin", "hosts.json"), "utf8"));
  const include = (hosts.portableSkills || []).map((e) => e.packageName || e.name);
  assert.ok(include.includes("quay-recover-dispatch"), `plugin/hosts.json portableSkills[] must carry quay-recover-dispatch (got ${include.join(", ")})`);
  const exclude = Object.keys(hosts.hostOnlySkills || {});
  assert.equal(exclude.includes("quay-recover-dispatch"), false, "the skill must not be simultaneously excluded");
});
