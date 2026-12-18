#!/usr/bin/env node
// scripts/goal-criteria-parallel-ab.mjs — AC-998 的可独立重跑对照产生器。
//
// WHY THIS FILE EXISTS（tasks/gap-ac998-criteria-parallel-ab-rerunnable-carrier）：
// 判据并行的受控对照（N=1 串行 vs N=4 有序池）**本身**已经在 `plugin/scripts/goal-driver.ts` 的
// `runGoalCriteriaParallelAb` 里实现，但仓里没有任何**可独立重跑**的入口：载体
// `.quay/goal-criteria-parallel-ab.json` 曾只由一次手工提交产生，而两处引用点
// （`plugin/scripts/drivers.yml`、`plugin/scripts/goal-driver.ts` 的注释）写的毫秒数与载体里的
// `arms[]` 不是同一组数 ⇒「与载体一致」这句话在真实载体上恒假（GOAL-921 退出条件⑤）。
//
// 本脚本只做三件事，且**不复制第二份实现**（硬规则 5b）：
//   ① 解析 `--out/--root/--widths`；
//   ② 调 `runGoalCriteriaParallelAb`（同判据集、同 `gateCriterion`、同 `createOrderedGatePool`）
//      写出载体；
//   ③ `--check` 模式把两处引用点的读数与载体 `arms[]` 逐字对账（AC4 的正负两臂都跑它）。
//
// 用法：
//   node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs \
//     --out /tmp/x/.quay/goal-criteria-parallel-ab.json
//   node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --check
//
// 结论三态（adopt / reject / not-evaluated）由 `decideCriteriaAbVerdict` 产出；⛔ 本脚本不替它
// 挑一组好看的读数（「没测成」不得穿「测过了且更快」的衣服，硬规则 3b）。
//
// 退出码：0 = 载体写出（或 `--check` 通过）；1 = `--check` 发现不同源 / 运行抛错；2 = 用法错。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 本脚本所在检出（`<repo>/scripts` 的上一级）。⛔ 不从 cwd 猜——cwd 可能是判据的 tmpdir。 */
export const SCRIPT_REPO_ROOT = path.resolve(HERE, "..");
export const CARRIER_REL = path.join(".quay", "goal-criteria-parallel-ab.json");

/** 引用点（两处，缺一处就只是回声：只改一处会让另一处继续漂移）。 */
export const REFERENCE_FILES = ["plugin/scripts/drivers.yml", "plugin/scripts/goal-driver.ts"];

/** 两处引用点必须逐字包含的读数行格式。**唯一定义**——产生侧（`formatAbReading`）与核对侧
 *  （`extractAbReading`）共用它，⛔ 不各写一份正则。 */
const READING_RE =
  /N=1 criteria_phase_ms=(\d+) timeout_count=(\d+) criteria_count=(\d+)；N=4 criteria_phase_ms=(\d+) timeout_count=(\d+) criteria_count=(\d+)/;

const HELP = `goal-criteria-parallel-ab — AC-998 的判据并行受控对照（可独立重跑）

用法：
  node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs [--out <path>] [--root <dir>] [--widths 1,4]
  node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --check [--root <dir>] [--carrier <path>]

  --out <path>      载体落点（缺省 <root>/${CARRIER_REL}）
  --root <dir>      工作区根（缺省 = 本脚本所在检出；goals/ 从此处读）
  --widths 1,4      两臂宽度（必须是两个正整数，第一个是串行基线）
  --check           不跑判据，只把两处引用点的读数与载体 arms[] 逐字对账（AC4）
  --carrier <path>  --check 时读的载体（缺省 <root>/${CARRIER_REL}）
  -h, --help        本帮助

退出码：0 写出/通过；1 不同源或运行抛错；2 用法错。`;

/** 解析 argv。`--key value` 与 `--key=value` 都接受；未知参数是用法错（⛔ 不静默忽略）。 */
export function parseAbArgv(argv) {
  const out = { out: null, root: null, widths: null, check: false, carrier: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${a}`);
      return v;
    };
    if (a === "-h" || a === "--help") out.help = true;
    else if (a === "--check") out.check = true;
    else if (a === "--out") out.out = take();
    else if (a.startsWith("--out=")) out.out = a.slice("--out=".length);
    else if (a === "--root") out.root = take();
    else if (a.startsWith("--root=")) out.root = a.slice("--root=".length);
    else if (a === "--carrier") out.carrier = take();
    else if (a.startsWith("--carrier=")) out.carrier = a.slice("--carrier=".length);
    else if (a === "--widths") out.widths = take();
    else if (a.startsWith("--widths=")) out.widths = a.slice("--widths=".length);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (out.widths !== null) {
    const widths = out.widths.split(",").map((s) => Number(s.trim()));
    if (widths.length !== 2 || widths.some((n) => !Number.isInteger(n) || n < 1)) {
      throw new Error("--widths must be two positive integers (e.g. 1,4)");
    }
    out.widths = widths;
  }
  return out;
}

/** 把载体 `arms[]` 折成两处引用点必须逐字携带的那一行（AC4 的「同源」定义）。
 *  ⛔ 只读 `criteria_phase_ms` / `timeout_count` / `criteria_count` 三个量：它们是采纳输入与
 *  形状读数，`host_load` 每次运行都会变，不属于「被引用的结论」。 */
export function formatAbReading(carrier) {
  const arms = Array.isArray(carrier?.arms) ? carrier.arms : [];
  const [a1, a4] = arms;
  if (arms.length !== 2 || a1?.n !== 1 || a4?.n !== 4) {
    throw new Error("carrier is not a two-arm (N=1, N=4) reading");
  }
  return (
    `N=1 criteria_phase_ms=${a1.criteria_phase_ms} timeout_count=${a1.timeout_count} criteria_count=${a1.criteria_count}` +
    `；N=4 criteria_phase_ms=${a4.criteria_phase_ms} timeout_count=${a4.timeout_count} criteria_count=${a4.criteria_count}`
  );
}

/** 从一段文本里取出读数行。⛔ 取不到返回 `null`（缺值 = 未查，不与「一致」同形，硬规则 6）。 */
export function extractAbReading(text) {
  const m = typeof text === "string" ? READING_RE.exec(text) : null;
  if (m === null) return null;
  const [, ms1, to1, c1, ms4, to4, c4] = m;
  return {
    raw: m[0],
    arms: [
      { n: 1, criteria_phase_ms: Number(ms1), timeout_count: Number(to1), criteria_count: Number(c1) },
      { n: 4, criteria_phase_ms: Number(ms4), timeout_count: Number(to4), criteria_count: Number(c4) },
    ],
  };
}

/** AC4 的正负两臂共用判定：两处引用点的读数必须与载体 `arms[]` **逐字**同源。
 *
 *  ⛔ 不抽「前三个数字」抽查：`raw` 整行比较，任一数字不同即红（这正是「改任一侧数字会红」）。
 *  返回 `{ok, failures[], expected}`——`expected` 让红的时候能直接看到载体记的是什么。 */
export function checkReferenceSameSource({ root = SCRIPT_REPO_ROOT, carrierPath } = {}) {
  const failures = [];
  const resolvedCarrier = carrierPath ?? path.join(root, CARRIER_REL);
  let carrier;
  try {
    carrier = JSON.parse(fs.readFileSync(resolvedCarrier, "utf8"));
  } catch (e) {
    return {
      ok: false,
      expected: null,
      failures: [`carrier unavailable: ${resolvedCarrier}: ${e.message}`],
    };
  }
  let expected;
  try {
    expected = formatAbReading(carrier);
  } catch (e) {
    return { ok: false, expected: null, failures: [`carrier is not a two-arm reading: ${e.message}`] };
  }
  // `runs[]` 必须存在，且两臂读数能在其中逐字定位（AC3 的同源面）。
  const runs = Array.isArray(carrier.runs) ? carrier.runs : [];
  if (runs.length < 2) failures.push(`carrier.runs[] must hold >= 2 runs, got ${runs.length}`);
  for (const arm of carrier.arms) {
    const hit = runs.some(
      (r) => r?.criteria_phase_ms === arm.criteria_phase_ms && r?.timeout_count === arm.timeout_count,
    );
    if (!hit) {
      failures.push(
        `arms[] N=${arm.n} (criteria_phase_ms=${arm.criteria_phase_ms}, timeout_count=${arm.timeout_count}) is not locatable in runs[]`,
      );
    }
  }
  for (const rel of REFERENCE_FILES) {
    const file = path.join(root, rel);
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (e) {
      failures.push(`${rel}: unreadable: ${e.message}`);
      continue;
    }
    const got = extractAbReading(text);
    if (got === null) {
      failures.push(`${rel}: carries no A/B reading line (expected \`${expected}\`)`);
    } else if (got.raw !== expected) {
      failures.push(`${rel}: A/B reading drifted from arms[]\n    file:   ${got.raw}\n    carrier:${expected}`);
    }
  }
  return { ok: failures.length === 0, expected, failures };
}

async function runAb({ root, out, widths }) {
  // 单一实现：直接复用 goal-driver 的受控对照（⛔ 不在这里复制一份判据集谓词）。
  const mod = await import(pathToFileURL(path.join(root, "plugin", "scripts", "goal-driver.ts")).href);
  const carrierPath = out ?? path.join(root, CARRIER_REL);
  fs.mkdirSync(path.dirname(carrierPath), { recursive: true });
  const { carrier, path: written } = await mod.runGoalCriteriaParallelAb(root, {
    scriptRoot: root,
    dataRoot: root,
    carrierPath,
    widths: widths ?? [...mod.CRITERIA_AB_DEFAULT_WIDTHS],
  });
  return { carrier, written };
}

async function main() {
  let args;
  try {
    args = parseAbArgv(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`goal-criteria-parallel-ab: ${e.message}\n${HELP}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  const root = args.root ? path.resolve(args.root) : SCRIPT_REPO_ROOT;

  if (args.check) {
    const r = checkReferenceSameSource({ root, carrierPath: args.carrier ? path.resolve(args.carrier) : undefined });
    if (!r.ok) {
      process.stderr.write(`goal-criteria-parallel-ab: reference points are NOT the same source as the carrier\n`);
      for (const f of r.failures) process.stderr.write(`  ✗ ${f}\n`);
      return 1;
    }
    process.stdout.write(JSON.stringify({ ok: true, reading: r.expected }) + "\n");
    return 0;
  }

  try {
    const { carrier, written } = await runAb({ root, out: args.out ? path.resolve(args.out) : null, widths: args.widths });
    const arms = carrier.arms.map((a) => ({
      n: a.n,
      criteria_phase_ms: a.criteria_phase_ms,
      timeout_count: a.timeout_count,
      criteria_count: a.criteria_count,
    }));
    process.stdout.write(
      JSON.stringify({ ok: true, carrier: written, verdict: carrier.verdict, reason: carrier.reason, arms }) + "\n",
    );
    if (carrier.verdict !== "adopt") {
      process.stderr.write(`goal-criteria-parallel-ab: verdict=${carrier.verdict} — ${carrier.reason}\n`);
    }
    return 0;
  } catch (e) {
    process.stderr.write(`goal-criteria-parallel-ab: run failed: ${e?.stack ?? e}\n`);
    return 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = await main();
  process.exitCode = code;
}
