#!/usr/bin/env node --experimental-strip-types
// run-ac1004-criterion.mjs — AC3's command, extracted FROM THE GOAL RECORD each time.
//
// Why extract instead of pasting the criterion: a pasted copy is a second source of truth for the
// judge (the whole point of AC3 is that the criterion ITSELF is what ran). This reads
// `<root>/goals/AC-1004-*.md`, takes the `criterion: |-` block verbatim, runs it with bash in
// `<root>` (the criterion resolves `.quay/reports/...` relatively), and prints exit code + both
// streams. ⛔ It never rewrites or repairs the criterion (that record is owned by
// `gap-meta-ac-1004-goal-920`).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

function arg(name, dflt) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}

const ROOT = path.resolve(arg("root", "/data/home/yale/work/quay"));

const goalsDir = path.join(ROOT, "goals");
const file = fs
  .readdirSync(goalsDir)
  .filter((f) => f.startsWith("AC-1004-") && f.endsWith(".md"))
  .sort()[0];
if (!file) {
  console.error(`NOT-EVALUATED: no goals/AC-1004-*.md under ${goalsDir}`);
  process.exit(3);
}

const md = fs.readFileSync(path.join(goalsDir, file), "utf8");
const m = md.match(/^criterion: \|-\n([\s\S]*?)^expect:/m);
if (!m) {
  console.error(`NOT-EVALUATED: ${file} carries no criterion: |- block`);
  process.exit(3);
}
// YAML block scalar: strip the one leading space of the block indentation.
const criterion = m[1]
  .split("\n")
  .map((l) => (l.startsWith(" ") ? l.slice(1) : l))
  .join("\n")
  .replace(/\s+$/, "");

const r = spawnSync("bash", ["-c", criterion], {
  cwd: ROOT,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

console.log(`# goal record: goals/${file}`);
console.log(`# root: ${ROOT}`);
console.log(`# exit: ${r.status}`);
console.log("--- stdout ---");
process.stdout.write(r.stdout || "");
console.log("--- stderr ---");
process.stderr.write(r.stderr || "");
process.exit(r.status === null ? 3 : r.status);
