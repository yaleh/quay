#!/usr/bin/env node --experimental-strip-types
// recompute.mjs — independently recompute this task's AC1 / AC2 / AC4 / AC5 readings from the
// PRODUCTION carriers on disk. No fixture, no injected seam (硬规则 4 推论三): every number below is
// read out of `<root>/.quay/reports/...` as written by a real report run.
//
//   node --experimental-strip-types recompute.mjs [--root <production workspace>]
//
// Exit 0 = every readable assertion holds; exit 1 = at least one is UNMET; exit 3 = a carrier this
// reading depends on is absent/unreadable (NOT-EVALUATED — not a pass, 硬规则 3b).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

function arg(name, dflt) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
}
const ROOT = path.resolve(arg("root", "/data/home/yale/work/quay"));
const readJson = (p) => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};
const sha256 = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

const ne = [];
const bad = [];
const out = [];

// ── AC1 — the depends_on task's AC7 run, read from its own manifest ──────────────────────────────
const DEP_RUN = "rep-20261221T150526Z-9937f0"; // gap-report-map-call-output-reliability AC7
const depRunPath = path.join(ROOT, ".quay/reports/runs", DEP_RUN, "run.json");
const depRun = readJson(depRunPath);
if (!depRun) {
  ne.push(`AC1: dependency run manifest absent/unreadable: ${depRunPath}`);
} else {
  const ledger = Array.isArray(depRun.modelCalls) ? depRun.modelCalls : [];
  out.push(
    `AC1 dep run ${DEP_RUN}: phase=${JSON.stringify(depRun.phase)} ` +
      `synthesis.source=${JSON.stringify(depRun.synthesis && depRun.synthesis.source)} ` +
      `modelCalls[]=${ledger.length} ok=${ledger.filter((c) => c.status === "ok").length} ` +
      `usage.actual=${JSON.stringify(depRun.usage && depRun.usage.actual)}`,
  );
  if (depRun.phase !== "succeeded") bad.push(`AC1: dep run phase=${JSON.stringify(depRun.phase)}`);
  if (!depRun.synthesis || depRun.synthesis.source !== "model")
    bad.push(`AC1: dep run synthesis.source=${JSON.stringify(depRun.synthesis && depRun.synthesis.source)}`);
  if (!(ledger.length > 0)) bad.push(`AC1: dep run modelCalls[] length=${ledger.length}`);
}

// ── AC2 — the production latest pointer and the report it names ──────────────────────────────────
const latestPath = path.join(ROOT, ".quay/reports/latest.json");
const L = readJson(latestPath);
if (!L) {
  ne.push(`AC2: production latest.json absent/unreadable: ${latestPath}`);
} else {
  const D = readJson(path.join(ROOT, ".quay/reports/runs", String(L.runId), "report.json"));
  if (!D) ne.push(`AC2: report.json of latest run ${L.runId} absent/unreadable`);
  else {
    const ms = D.modelSynthesis || {};
    const us = D.usage || {};
    out.push(
      `AC2 latest.runId=${JSON.stringify(L.runId)} ` +
        `report.modelSynthesis.source=${JSON.stringify(ms.source)} ` +
        `modelSynthesis.modelCalls=${JSON.stringify(ms.modelCalls)} ` +
        `servedModel=${JSON.stringify(ms.servedModel)} ` +
        `usage.actual=${JSON.stringify(us.actual)} ` +
        `usage.unavailable=${JSON.stringify(us.unavailable)}`,
    );
    if (L.runId !== DEP_RUN) bad.push(`AC2: latest.runId=${JSON.stringify(L.runId)} != AC1 run ${DEP_RUN}`);
    if (ms.source !== "model") bad.push(`AC2: report.modelSynthesis.source=${JSON.stringify(ms.source)}`);
    if (!(Number.isInteger(ms.modelCalls) && ms.modelCalls > 0))
      bad.push(`AC2: modelSynthesis.modelCalls=${JSON.stringify(ms.modelCalls)}`);
    if (typeof ms.servedModel !== "string" || ms.servedModel.trim() === "")
      bad.push(`AC2: servedModel=${JSON.stringify(ms.servedModel)}`);
    if (us.unavailable === true || typeof us.actual !== "number" || !Number.isFinite(us.actual))
      bad.push(`AC2: usage.actual=${JSON.stringify(us.actual)} unavailable=${JSON.stringify(us.unavailable)}`);
  }
}

// ── AC4 — the negative control: a deterministic refresh did NOT move the pointer ──────────────────
const DET_RUN = arg("det-run", "rep-20261221T174022Z-1e449d");
const detRun = readJson(path.join(ROOT, ".quay/reports/runs", DET_RUN, "run.json"));
const beforeTxt = path.join(path.dirname(process.argv[1]), "ac4-before-latest.txt");
if (!detRun) ne.push(`AC4: deterministic refresh manifest absent: runs/${DET_RUN}/run.json`);
if (!fs.existsSync(beforeTxt)) ne.push(`AC4: before-image absent: ${beforeTxt}`);
if (detRun && fs.existsSync(beforeTxt)) {
  const beforeSha = (fs.readFileSync(beforeTxt, "utf8").match(/^sha256=([0-9a-f]{64})$/m) || [])[1] || null;
  const beforeBytes = Number(
    ((fs.readFileSync(beforeTxt, "utf8").match(/^bytes=(\d+)$/m) || [])[1] || NaN),
  );
  const lp = detRun.latestPromotion || {};
  const reasons = Array.isArray(lp.reasons) ? lp.reasons : [];
  let afterSha = null;
  let afterBytes = null;
  if (fs.existsSync(latestPath)) {
    afterSha = sha256(latestPath);
    afterBytes = fs.statSync(latestPath).size;
  }
  out.push(
    `AC4 deterministic run ${DET_RUN}: phase=${JSON.stringify(detRun.phase)} ` +
      `latestPromotion.moved=${JSON.stringify(lp.moved)} reasons=${reasons.length} ` +
      `latest.json sha256 before=${beforeSha} after=${afterSha} bytes before=${beforeBytes} after=${afterBytes}`,
  );
  for (const r of reasons) out.push(`AC4   reason: ${r}`);
  if (!beforeSha) bad.push("AC4: before-image carries no sha256 line");
  if (afterSha !== beforeSha) bad.push(`AC4: latest.json MOVED: ${beforeSha} -> ${afterSha}`);
  if (afterBytes !== beforeBytes) bad.push(`AC4: latest.json bytes changed: ${beforeBytes} -> ${afterBytes}`);
  if (lp.moved !== false) bad.push(`AC4: run.latestPromotion.moved=${JSON.stringify(lp.moved)}`);
  if (!(reasons.length > 0)) bad.push("AC4: run.latestPromotion.reasons is empty (unnamed refusal)");
  if (reasons.some((r) => typeof r !== "string" || r.trim() === "")) bad.push("AC4: a reason is blank");
}

// ── AC5 — the AC-989 carrier, BOTH directions ───────────────────────────────────────────────────
const here = path.dirname(process.argv[1]);
const modelArm = readJson(path.join(here, "ac989-carrier-model-arm.json"));
const detArm = readJson(path.join(here, "ac989-carrier-deterministic-arm.json"));
if (!modelArm) ne.push("AC5: model-arm carrier snapshot absent");
if (!detArm) ne.push("AC5: deterministic-arm carrier snapshot absent");
if (modelArm && detArm) {
  const mp = modelArm.delivery && modelArm.delivery.latestPointer;
  const dp = detArm.delivery && detArm.delivery.latestPointer;
  out.push(
    `AC5 carrier: model run ${JSON.stringify(modelArm.runId)} evaluated=${JSON.stringify(modelArm.evaluated)} ` +
      `delivery.latestPointer=${JSON.stringify(mp)} | deterministic run ${JSON.stringify(detArm.runId)} ` +
      `evaluated=${JSON.stringify(detArm.evaluated)} delivery.latestPointer=${JSON.stringify(dp)}`,
  );
  if (modelArm.evaluated !== true) bad.push(`AC5: model arm evaluated=${JSON.stringify(modelArm.evaluated)}`);
  if (mp !== true) bad.push(`AC5: model arm delivery.latestPointer=${JSON.stringify(mp)}`);
  if (detArm.evaluated !== true) bad.push(`AC5: deterministic arm evaluated=${JSON.stringify(detArm.evaluated)}`);
  if (dp !== false) bad.push(`AC5: deterministic arm delivery.latestPointer=${JSON.stringify(dp)}`);
  if (detArm.runId !== DET_RUN) bad.push(`AC5: deterministic arm runId=${JSON.stringify(detArm.runId)} != ${DET_RUN}`);
}

for (const l of out) console.log(l);
if (ne.length > 0) {
  console.error("NOT-EVALUATED: " + ne.join(" | "));
  process.exit(3);
}
if (bad.length > 0) {
  console.error("UNMET: " + bad.join(" | "));
  process.exit(1);
}
console.log("RECOMPUTE OK — AC1/AC2/AC4/AC5 reproduced from the production carriers.");
