#!/usr/bin/env node
// direct-warmup-bench.mjs — validation harness for the DIRECT inference transport of the
// semantic-extraction batch job.
//
// WHAT IT PROVES (and what it does NOT change):
//   · The warmup batch prompt, per-item JSON parser/validation and single-item retry are REUSED;
//     only the transport (Anthropic HTTP vs Claude Code) differs.
//   · Direct HTTP calls are cold-startable at a requested concurrency, with exact token usage,
//     429/error counters, per-call p50/p95 and host-resource samples.
//   · `--transport claude-code` is kept as the fallback/comparison path.
//   · This file is a benchmark/validation entry point. It does NOT change the production default,
//     does NOT write semantic-cache objects, and does NOT touch task-worker/fix-worker.
//
// Usage:
//   node --experimental-strip-types scripts/analysis/direct-warmup-bench.mjs \
//     --root /data/home/yale/work/quay --tasks-dir /data/home/yale/work/quay/tasks \
//     --served-model v4.1flash --sections 1280 --offset 0 --concurrency 64 \
//     --transport direct --model deepseek-v4.1-flash --out /tmp/bench-64.json
//
// Environment: ANTHROPIC_BASE_URL (default https://api.deepseek.com/anthropic),
//              ANTHROPIC_AUTH_TOKEN (or FJDAC_API_KEY).
//
// The script only READS task files and the semantic index. It never calls applyExtraction.
//
// ── PROVENANCE / HOW IT IS CONSUMED (task gap-model-batch-concurrency-pilot) ─────────────────
// Ported verbatim (prompt / parser / validation / single-item retry untouched) from the
// `gap-direct-inference-bench` validation worktree into the task store, so the measurement has a
// committed owner. `goal929-concurrency-pilot.mjs` drives it via `runBenchmark(argv)` — one call per
// concurrency level over ONE frozen section slice — and validates the assembled report. Running
// this file directly is still supported and unchanged.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

import {
  EXTRACTION_CONTRACT_VERSION,
  CANONICALIZATION_VERSION,
} from "../../packages/quay/src/semantic/section-contract.ts";
import {
  TASK_SEMANTIC_PROMPT_SCHEMA,
  batchSectionId,
  buildBatchExtractionPrompt,
  parseBatchExtractionAnswer,
  selectWarmupTargets,
  validateExtractionPayload,
} from "../../packages/quay/src/semantic/task-semantic-service.ts";
import { createSemanticStore } from "../../packages/quay/src/semantic/semantic-store.ts";
import { buildExtractionArgv } from "../../plugin/scripts/task-semantic-routine.ts";
import { launchArgv } from "../../plugin/scripts/driver-runtime.ts";

const DEFAULT_ROOT = "/data/home/yale/work/quay";
const DEFAULT_MODEL = "deepseek-v4.1-flash";
const DEFAULT_BASE_URL = "https://api.deepseek.com/anthropic";
const DEFAULT_BATCH_SIZE = 10;
const DEFAULT_SECTIONS = 1280;
const DEFAULT_TIMEOUT_MS = 120000;
const DEFAULT_MAX_TOKENS = 8192;
const DEFAULT_MAX_CALL_ATTEMPTS = 3;

function usage() {
  return `usage: node --experimental-strip-types scripts/analysis/direct-warmup-bench.mjs [options]

  --root <dir>              workspace root (default ${DEFAULT_ROOT})
  --tasks-dir <dir>         task markdown directory (default <root>/tasks)
  --served-model <ns>       cache namespace used to select misses (default v4.1flash)
  --sections <n>            number of sections to benchmark (default ${DEFAULT_SECTIONS})
  --offset <n>              slice offset into the selected targets (default 0)
  --batch-size <n>          sections per request (default ${DEFAULT_BATCH_SIZE})
  --concurrency <n>         in-flight requests (default 16)
  --transport <direct|claude-code>  default direct
  --model <id>              direct model (default ${DEFAULT_MODEL})
  --base-url <url>          Anthropic-format base URL (default env or ${DEFAULT_BASE_URL})
  --max-tokens <n>          direct max output tokens (default ${DEFAULT_MAX_TOKENS})
  --timeout-ms <n>          per-call timeout (default ${DEFAULT_TIMEOUT_MS})
  --max-call-attempts <n>   whole-call attempts on HTTP error/429 (default ${DEFAULT_MAX_CALL_ATTEMPTS})
  --thinking <disabled|enabled>  direct thinking mode (default disabled)
  --nonce <text>            prepend a unique bench nonce to each prompt (busts prompt cache;
                            use the same section slice for a fair concurrency comparison)
  --system-prompt <text|@file>  optional system prompt (direct transport only)
  --prompt-prefix <text|@file>  prepend an instruction block to each user prompt
  --temperature <n>         direct sampling temperature (default 0)
  --identities <path>       JSON array of exact target identities to run (sample selection)
  --records <path>          write per-target payloads (JSON array) for sample selection
  --out <path>              write the JSON result (default stdout)
  --dry-run                 select targets and print the plan without any model call`;
}

function flagValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return null;
  const v = argv[i + 1];
  return v && !v.startsWith("--") ? v : null;
}

function boolFlag(argv, name) {
  return argv.includes(name);
}

function intFlag(argv, name, fallback, min = 1) {
  const raw = flagValue(argv, name);
  if (raw === null) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) throw new Error(`${name} requires an integer >= ${min} (got ${JSON.stringify(raw)})`);
  return n;
}

function readTasks(tasksDir) {
  const files = fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md")).sort();
  const tasks = [];
  for (const file of files) {
    const full = path.join(tasksDir, file);
    let text;
    try { text = fs.readFileSync(full, "utf8"); } catch { continue; }
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
    if (!m) continue;
    let fm;
    try { fm = parseYaml(m[1]); } catch { continue; }
    if (!fm || typeof fm !== "object" || typeof fm.id !== "string") continue;
    const extraDepends = fm.extra && typeof fm.extra === "object" ? fm.extra.depends_on : null;
    tasks.push({
      id: fm.id,
      title: typeof fm.title === "string" ? fm.title : null,
      status: typeof fm.status === "string" ? fm.status : null,
      labels: Array.isArray(fm.labels) ? fm.labels : null,
      depends_on: Array.isArray(fm.depends_on) ? fm.depends_on : (Array.isArray(extraDepends) ? extraDepends : null),
      body: m[2],
      updatedAt: fm.updatedAt ?? fm.updated_at ?? fs.statSync(full).mtimeMs,
    });
  }
  return tasks;
}

function pct(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeUsage(u) {
  const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  if (!u || typeof u !== "object") {
    return { input_tokens: null, output_tokens: null, cache_read_input_tokens: null, cache_creation_input_tokens: null, total_tokens: null };
  }
  const input = u.input_tokens;
  const output = u.output_tokens;
  const cacheRead = u.cache_read_input_tokens;
  const cacheCreate = u.cache_creation_input_tokens;
  return {
    input_tokens: typeof input === "number" ? input : null,
    output_tokens: typeof output === "number" ? output : null,
    cache_read_input_tokens: typeof cacheRead === "number" ? cacheRead : null,
    cache_creation_input_tokens: typeof cacheCreate === "number" ? cacheCreate : null,
    total_tokens: (typeof input === "number" ? input : 0) + (typeof output === "number" ? output : 0)
      + (typeof cacheRead === "number" ? cacheRead : 0) + (typeof cacheCreate === "number" ? cacheCreate : 0),
  };
}

function addUsage(target, usage) {
  for (const key of ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "total_tokens"]) {
    if (typeof usage[key] !== "number") continue;
    target[key] = (target[key] ?? 0) + usage[key];
  }
}

function directHeaders(apiKey) {
  return {
    "content-type": "application/json",
    "anthropic-version": "2023-06-01",
    "x-api-key": apiKey,
    "authorization": `Bearer ${apiKey}`,
  };
}

function textOrFile(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.startsWith("@")) {
    return fs.readFileSync(value.slice(1), "utf8");
  }
  return String(value);
}

async function callDirect({ baseUrl, apiKey, model, prompt, maxTokens, timeoutMs, thinking, systemPrompt, temperature }) {
  const started = performance.now();
  const body = {
    model,
    max_tokens: maxTokens,
    temperature,
    thinking: thinking === "enabled" ? { type: "enabled", budget_tokens: 1024 } : { type: "disabled" },
    messages: [{ role: "user", content: prompt }],
  };
  if (systemPrompt) body.system = systemPrompt;
  let response;
  try {
    response = await fetch(`${baseUrl.replace(/\/$/, "")}/v1/messages`, {
      method: "POST",
      headers: directHeaders(apiKey),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const err = new Error(`HTTP_CALL_FAILED: ${e?.message ?? e}`);
    err.transport = "direct";
    throw err;
  }
  const text = await response.text();
  const latencyMs = performance.now() - started;
  if (!response.ok) {
    const err = new Error(`HTTP_${response.status}: ${text.slice(0, 240)}`);
    err.status = response.status;
    err.transport = "direct";
    err.latencyMs = latencyMs;
    throw err;
  }
  let json;
  try { json = JSON.parse(text); } catch (e) {
    const err = new Error(`HTTP_BODY_NOT_JSON: ${e.message}`);
    err.status = response.status;
    err.transport = "direct";
    err.latencyMs = latencyMs;
    throw err;
  }
  const content = Array.isArray(json.content)
    ? json.content.filter((c) => c && c.type === "text" && typeof c.text === "string").map((c) => c.text).join("")
    : (typeof json.content === "string" ? json.content : "");
  return {
    body: content,
    usage: normalizeUsage(json.usage),
    model: typeof json.model === "string" ? json.model : null,
    stopReason: typeof json.stop_reason === "string" ? json.stop_reason : null,
    httpStatus: response.status,
    latencyMs,
    transport: "http-anthropic",
  };
}

function parseClaudeStream(stdout) {
  let body = null;
  let usage = null;
  let isError = false;
  let model = null;
  let stopReason = null;
  for (const line of String(stdout ?? "").split("\n")) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === "result") {
      body = typeof e.result === "string" ? e.result : null;
      isError = e.is_error === true;
      usage = e.usage ?? null;
    }
    if (e.type === "assistant" && e.message?.model) model = e.message.model;
    if (e.type === "assistant" && e.message?.stop_reason) stopReason = e.message.stop_reason;
  }
  return { body, usage: normalizeUsage(usage), model, stopReason, isError };
}

async function callClaudeCode({ root, prompt, timeoutMs }) {
  const started = performance.now();
  const { argv, stdin } = buildExtractionArgv(launchArgv, prompt, root);
  const result = await new Promise((resolve) => {
    const child = spawn(argv[0], argv.slice(1), { cwd: root, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch { /* ignore */ }
    }, timeoutMs);
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
    child.stdin.end(stdin);
  });
  const parsed = parseClaudeStream(result.stdout);
  const latencyMs = performance.now() - started;
  if (result.code !== 0 || parsed.isError || parsed.body === null) {
    const err = new Error(`CLAUDE_CODE_${result.code ?? result.signal}: ${(parsed.body ?? result.stderr).slice(0, 240)}`);
    err.transport = "claude-code";
    err.latencyMs = latencyMs;
    throw err;
  }
  return {
    body: parsed.body,
    usage: parsed.usage,
    model: parsed.model,
    stopReason: parsed.stopReason,
    httpStatus: null,
    latencyMs,
    transport: "claude-code",
  };
}

function recordHostSample(samples) {
  const load = os.loadavg();
  const mem = process.memoryUsage();
  samples.push({
    at: new Date().toISOString(),
    load1: load[0],
    load5: load[1],
    freeMemBytes: os.freemem(),
    totalMemBytes: os.totalmem(),
    rssBytes: mem.rss,
  });
}

// ── importable entry ─────────────────────────────────────────────────────────────────────────
// `runBenchmark(argv)` takes the SAME argv-shaped options as the CLI and returns
// `{ doc, identities, promptSha256, exitCode }` instead of exiting. That is what makes this file
// reusable by `goal929-concurrency-pilot.mjs` (one concurrency level per call) without
// re-implementing the batch prompt / parser / retry: the prompt, parser and single-item retry
// below are the production ones, unchanged. The CLI wrapper at the bottom of the file is the only
// thing that calls process.exit, and only when this file is executed directly.
export async function runBenchmark(argv) {
  const root = path.resolve(flagValue(argv, "--root") ?? DEFAULT_ROOT);
  const tasksDir = path.resolve(flagValue(argv, "--tasks-dir") ?? path.join(root, "tasks"));
  const servedModel = flagValue(argv, "--served-model") ?? "v4.1flash";
  const sections = intFlag(argv, "--sections", DEFAULT_SECTIONS);
  const offset = intFlag(argv, "--offset", 0, 0);
  const batchSize = intFlag(argv, "--batch-size", DEFAULT_BATCH_SIZE);
  const concurrency = intFlag(argv, "--concurrency", 16);
  const transport = flagValue(argv, "--transport") ?? "direct";
  const model = flagValue(argv, "--model") ?? DEFAULT_MODEL;
  const baseUrl = flagValue(argv, "--base-url") ?? process.env.ANTHROPIC_BASE_URL ?? DEFAULT_BASE_URL;
  const maxTokens = intFlag(argv, "--max-tokens", DEFAULT_MAX_TOKENS);
  const timeoutMs = intFlag(argv, "--timeout-ms", DEFAULT_TIMEOUT_MS);
  const maxCallAttempts = intFlag(argv, "--max-call-attempts", DEFAULT_MAX_CALL_ATTEMPTS);
  const thinking = flagValue(argv, "--thinking") ?? "disabled";
  const nonce = flagValue(argv, "--nonce");
  const systemPrompt = textOrFile(flagValue(argv, "--system-prompt"));
  const promptPrefix = textOrFile(flagValue(argv, "--prompt-prefix"));
  const temperature = Number(flagValue(argv, "--temperature") ?? 0);
  const identitiesPath = flagValue(argv, "--identities");
  const recordsPath = flagValue(argv, "--records");
  const outPath = flagValue(argv, "--out");
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new Error(`--temperature must be between 0 and 2 (got ${temperature})`);
  const dryRun = boolFlag(argv, "--dry-run");
  if (!["direct", "claude-code"].includes(transport)) throw new Error(`--transport must be direct or claude-code (got ${transport})`);
  if (!["disabled", "enabled"].includes(thinking)) throw new Error(`--thinking must be disabled or enabled (got ${thinking})`);
  const apiKey = process.env.ANTHROPIC_AUTH_TOKEN ?? process.env.FJDAC_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? "";
  if (transport === "direct" && !dryRun && !apiKey) throw new Error("direct transport requires ANTHROPIC_AUTH_TOKEN (or FJDAC_API_KEY)");

  const tasks = readTasks(tasksDir);
  const store = createSemanticStore({ root });
  const selected = selectWarmupTargets({
    root,
    tasks,
    store,
    backlog: null,
    servedModel,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
    now: () => new Date(),
  });
  const all = selected.targets;
  let chosen = all;
  if (identitiesPath) {
    const wanted = JSON.parse(fs.readFileSync(identitiesPath, "utf8"));
    if (!Array.isArray(wanted)) throw new Error(`${identitiesPath} must hold a JSON array of identities`);
    // PINNED REPLAY: the requested identities are run IN THE REQUESTED ORDER, so a replay builds the
    // same batches and therefore sends byte-identical prompts. An identity that can no longer be
    // selected (the store changed under the pin) is a LOUD failure — silently filtering it would run
    // a DIFFERENT slice than the one the caller pinned, which is the whole thing a pin exists to stop.
    const byIdentity = new Map(all.map((t) => [t.identity, t]));
    const missing = wanted.filter((id) => !byIdentity.has(id));
    if (missing.length > 0) {
      throw new Error(
        `--identities: ${missing.length}/${wanted.length} pinned identities are no longer selectable in the current store ` +
        `(e.g. ${missing.slice(0, 3).join(", ")}) — refusing to run a different slice than the one pinned`,
      );
    }
    chosen = wanted.map((id) => byIdentity.get(id));
  }
  const targets = chosen.slice(offset, offset + sections);
  if (targets.length === 0) throw new Error(`no targets in slice offset=${offset} sections=${sections} (selected ${all.length})`);

  const plan = {
    schema: "quay.direct-warmup-bench/v1",
    generatedAt: new Date().toISOString(),
    root,
    tasksDir,
    servedModel,
    workspaceScope: selected.scope,
    selectedTargets: all.length,
    offset,
    requestedSections: sections,
    sections: targets.length,
    batchSize,
    batches: Math.ceil(targets.length / batchSize),
    concurrency,
    transport,
    model,
    baseUrlHost: (() => { try { return new URL(baseUrl).host; } catch { return null; } })(),
    thinking,
    nonce,
    systemPromptPresent: Boolean(systemPrompt),
    promptPrefixPresent: Boolean(promptPrefix),
    temperature,
    dryRun,
  };
  const batches = [];
  for (let i = 0; i < targets.length; i += batchSize) batches.push(targets.slice(i, i + batchSize));
  // The batch prompts are built ONCE, before any call, for two reasons: (a) `promptSha256` below is
  // a real comparability reading (two rows that ran different section text are not comparable);
  // (b) the prompt text itself is never mutated by a run. Also computed on `--dry-run`, so a caller
  // can prove that a PINNED identity list reproduces the same batches + the same prompt text without
  // calling the model at all.
  const basePrompts = batches.map((batch) => buildBatchExtractionPrompt(batch));
  const promptSha256 = createHash("sha256").update(basePrompts.join("\u0000"), "utf8").digest("hex");

  if (dryRun) {
    const doc = { ...plan, evaluated: true, reason: null, promptSha256 };
    if (outPath) fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n");
    else process.stdout.write(JSON.stringify(doc, null, 2) + "\n");
    return { doc, identities: targets.map((t) => t.identity), promptSha256, exitCode: 0 };
  }

  const hostSamples = [];
  recordHostSample(hostSamples);
  const hostTimer = setInterval(() => recordHostSample(hostSamples), 500);
  const latencies = [];
  const usage = { input_tokens: null, output_tokens: null, cache_read_input_tokens: null, cache_creation_input_tokens: null, total_tokens: null };
  const counters = {
    calls: 0,
    batchCalls: 0,
    singleCalls: 0,
    completed: 0,
    failed: 0,
    retried: 0,
    http429: 0,
    callFailures: 0,
    itemFailures: 0,
    stopReasons: {},
    errors: [],
  };
  const quality = { summaries: 0, claims: 0, entities: 0, openQuestions: 0, emptyClaims: 0, payloads: 0 };
  const startedAt = Date.now();
  let next = 0;

  async function callWithRetry(prompt, kind) {
    let lastErr = null;
    for (let attempt = 1; attempt <= maxCallAttempts; attempt += 1) {
      try {
        const res = transport === "direct"
          ? await callDirect({ baseUrl, apiKey, model, prompt, maxTokens, timeoutMs, thinking, systemPrompt, temperature })
          : await callClaudeCode({ root, prompt, timeoutMs });
        counters.calls += 1;
        if (kind === "batch") counters.batchCalls += 1; else counters.singleCalls += 1;
        latencies.push(res.latencyMs);
        addUsage(usage, res.usage);
        const sr = res.stopReason ?? "unknown";
        counters.stopReasons[sr] = (counters.stopReasons[sr] ?? 0) + 1;
        return res;
      } catch (e) {
        lastErr = e;
        if (e.status === 429) counters.http429 += 1;
        counters.errors.push({ kind, attempt, transport, status: e.status ?? null, message: String(e.message ?? e).slice(0, 240) });
        if (attempt < maxCallAttempts) await sleep(500 * attempt);
      }
    }
    counters.callFailures += 1;
    throw lastErr;
  }

  const withNonce = (prompt) => {
    const parts = [];
    if (nonce) parts.push(`BENCH_RUN_NONCE: ${nonce}`);
    if (promptPrefix) parts.push(promptPrefix);
    parts.push(prompt);
    return parts.join("\n");
  };
  const records = [];
  const recordPayload = (target, payload) => {
    records.push({
      identity: target.identity,
      taskId: target.taskId,
      slot: target.slot,
      occurrence: target.occurrence,
      summary: payload.summary,
      claims: payload.claims,
      entities: payload.entities,
      openQuestions: payload.openQuestions,
    });
  };

  async function runBatch(batch, index) {
    const aliases = batch.map((_, i) => batchSectionId(i));
    const prompt = withNonce(basePrompts[index]);
    let res;
    try {
      res = await callWithRetry(prompt, "batch");
    } catch (e) {
      counters.failed += batch.length;
      counters.itemFailures += batch.length;
      return;
    }
    const answer = parseBatchExtractionAnswer(res.body, aliases);
    const retry = [];
    for (const verdict of answer.items) {
      const m = /^s(\d+)$/.exec(verdict.identity);
      const idx = m ? Number(m[1]) - 1 : -1;
      const target = idx >= 0 && idx < batch.length ? batch[idx] : null;
      if (!target) continue;
      if (verdict.ok) {
        const check = validateExtractionPayload(verdict.payload);
        if (check.ok) {
          counters.completed += 1;
          quality.payloads += 1;
          const p = check.payload;
          recordPayload(target, p);
          quality.summaries += typeof p.summary === "string" ? 1 : 0;
          quality.claims += Array.isArray(p.claims) ? p.claims.length : 0;
          quality.entities += Array.isArray(p.entities) ? p.entities.length : 0;
          quality.openQuestions += Array.isArray(p.openQuestions) ? p.openQuestions.length : 0;
          if (!Array.isArray(p.claims) || p.claims.length === 0) quality.emptyClaims += 1;
          continue;
        }
      }
      retry.push({ target, reason: verdict.reason ?? validateExtractionPayload(verdict.payload).reason ?? "ITEM_REJECTED" });
    }
    for (const { target, reason } of retry) {
      counters.retried += 1;
      const singlePrompt = withNonce(buildBatchExtractionPrompt([target]));
      let single;
      try {
        single = await callWithRetry(singlePrompt, "single");
      } catch (e) {
        counters.failed += 1;
        counters.itemFailures += 1;
        continue;
      }
      const parsed = parseBatchExtractionAnswer(single.body, ["s1"]);
      const v = parsed.items[0];
      const check = v && v.ok ? validateExtractionPayload(v.payload) : { ok: false, reason: v?.reason ?? parsed.reason ?? reason };
      if (check.ok) {
        counters.completed += 1;
        quality.payloads += 1;
        const p = check.payload;
        recordPayload(target, p);
        quality.summaries += typeof p.summary === "string" ? 1 : 0;
        quality.claims += Array.isArray(p.claims) ? p.claims.length : 0;
        quality.entities += Array.isArray(p.entities) ? p.entities.length : 0;
        quality.openQuestions += Array.isArray(p.openQuestions) ? p.openQuestions.length : 0;
        if (!Array.isArray(p.claims) || p.claims.length === 0) quality.emptyClaims += 1;
      } else {
        counters.failed += 1;
        counters.itemFailures += 1;
        counters.errors.push({ kind: "single", target: target.identity, message: String(check.reason ?? reason).slice(0, 240) });
      }
    }
  }

  async function worker() {
    while (true) {
      const i = next;
      next += 1;
      if (i >= batches.length) return;
      await runBatch(batches[i], i);
    }
  }

  const workers = Math.max(1, Math.min(concurrency, batches.length));
  await Promise.all(Array.from({ length: workers }, () => worker()));
  clearInterval(hostTimer);
  recordHostSample(hostSamples);
  const wallMs = Date.now() - startedAt;

  const maxLoad = Math.max(...hostSamples.map((s) => s.load1));
  const minFree = Math.min(...hostSamples.map((s) => s.freeMemBytes));
  const maxRss = Math.max(...hostSamples.map((s) => s.rssBytes));
  const doc = {
    ...plan,
    evaluated: true,
    reason: null,
    wallMs,
    calls: counters.calls,
    batchCalls: counters.batchCalls,
    singleCalls: counters.singleCalls,
    sectionsCompleted: counters.completed,
    failed: counters.failed,
    retried: counters.retried,
    http429: counters.http429,
    callFailures: counters.callFailures,
    itemFailures: counters.itemFailures,
    stopReasons: counters.stopReasons,
    latencyMs: {
      p50: pct(latencies, 50),
      p95: pct(latencies, 95),
      max: latencies.length ? Math.max(...latencies) : null,
      n: latencies.length,
    },
    tokens: usage,
    quality,
    records: records.length,
    host: {
      samples: hostSamples.length,
      maxLoad1: maxLoad,
      minFreeMemBytes: minFree,
      maxRssBytes: maxRss,
      processMaxRssKb: process.resourceUsage().maxRSS ?? null,
      cpus: os.cpus().length,
    },
    errors: counters.errors.slice(0, 100),
    promptSha256,
  };
  if (recordsPath) fs.writeFileSync(recordsPath, JSON.stringify(records, null, 2) + "\n");
  if (outPath) fs.writeFileSync(outPath, JSON.stringify(doc, null, 2) + "\n");
  else process.stdout.write(JSON.stringify(doc, null, 2) + "\n");
  return {
    doc,
    identities: targets.map((t) => t.identity),
    promptSha256,
    exitCode: counters.failed === 0 && counters.callFailures === 0 ? 0 : 1,
  };
}

// ── CLI wrapper (direct execution only) ────────────────────────────────────────────────────
const invokedDirectly = process.argv[1]
  ? path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
  : false;
if (invokedDirectly) {
  const argv = process.argv.slice(2);
  if (boolFlag(argv, "--help") || boolFlag(argv, "-h")) {
    process.stdout.write(usage() + "\n");
    process.exit(0);
  }
  runBenchmark(argv).then((r) => process.exit(r.exitCode)).catch((e) => {
    process.stderr.write(`FATAL: ${e?.stack ?? e}\n`);
    process.exit(2);
  });
}
