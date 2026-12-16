// @test-group product
// gap-webui-long-range-timeline-window.test.mjs — the Web UI's long-range (24h/7d/30d) timeline window.
//
// task gap-webui-long-range-timeline-window-24h-7d-30d. The Web pages (/dashboard + /tests) used to
// offer four tiers (1h/3h/6h/12h) under a hard 24h `?hours=` ceiling, because a >24h bar needed a
// DATE axis. This task built the date axis, widened the ceiling to 720h (30d) and collapsed the two
// ceiling constants into ONE (`MAX_TIMELINE_HOURS`).
//
//   AC1  7-tier link chain on BOTH pages: exactly 7 anchors, hours set {1,3,6,12,24,168,720},
//        texts 1h/3h/6h/12h/24h/7d/30d, current tier bold.
//   AC2  echo: ?hours=720 → 720, ?hours=168 → 168, ?hours=25 → 25 (⛔ 25 used to fall back to 3 —
//        that reversal is this task's purpose and is pinned HERE).
//   AC3  out-of-range → default 3, never a clamp: 721/1000/0/abc/1.5/""/999.
//   AC4  timelineAxisLabel: pure, shared by the renderers, HH:MM ≤24h, M/D >24h, YYYY/M/D cross-year.
//   AC5  ONE ceiling: MAX_TIMELINE_HOURS === 720 is the only definition; the two retired constant
//        names have ZERO hits under packages/; parseTimelineHours' default argument IS the constant.
//   AC6  the auto-refresh poll carries the RESOLVED window (720), never the default 3.
//   AC7  production-density carrier: 200 + `<rect` count == in-window interval count, and the
//        per-lane pixel spacing is MEASURED (the "no density merge needed" claim is a reading, not an
//        assertion).
//   AC8  negative controls (two mutations + restore) are run as an evidence step in the task's
//        worktree, not from this file — a test that rewrites its own subject would be self-certifying.
//
// Run (scoped): node --test packages/quay/test/gap-webui-long-range-timeline-window.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import { startServer } from "../src/serve/serve.ts";
import { clearVerificationRoundCache } from "../src/observation.ts";
import { QUAY_NATIVE_CLI } from "./helpers/cli-entry.mjs";
import { timelineAxisLabel } from "../src/serve/view/serve-live-format.ts";
import {
  MAX_TIMELINE_HOURS,
  TIMELINE_HOUR_TIERS,
  parseTimelineHours,
  renderTimelineBarSvg,
  timelineTierLabel,
} from "../src/serve/view/serve-live-cell.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..", "..", "..");
const SERVE_LIVE_CELL_SRC = path.join(__dirname, "..", "src", "serve", "view", "serve-live-cell.ts");
const SERVE_LIVE_FORMAT_SRC = path.join(__dirname, "..", "src", "serve", "view", "serve-live-format.ts");
const SERVE_DASHBOARD_SRC = path.join(__dirname, "..", "src", "serve", "view", "serve-dashboard.ts");
const SERVE_TESTS_SRC = path.join(__dirname, "..", "src", "serve", "feat", "serve-tests.ts");
const LANES_SRC = path.join(__dirname, "..", "src", "cli", "lanes.ts");
const nativeBin = QUAY_NATIVE_CLI;
const nativeProviderDir = path.join(__dirname, "..", "..", "quay-native", "bin");

const TIER_HOURS = [1, 3, 6, 12, 24, 168, 720];
const TIER_TEXTS = ["1h", "3h", "6h", "12h", "24h", "7d", "30d"];

// ── fixture workspace (a bare tasks dir is NOT a legal workspace — config is a provider map) ──────

function makeWorkspace(prefix) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}ws-`));
  const tasksDir = path.join(ws, "tasks");
  fs.mkdirSync(tasksDir, { recursive: true });
  fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(ws, ".quay", "config.yml"),
    `providers:\n  native:\n    enabled: true\n    path: "${nativeProviderDir.replaceAll("\\", "\\\\")}"\n    tasks_dir: "${tasksDir.replaceAll("\\", "\\\\")}"\n    mcp_entry: ["node", "${nativeBin.replaceAll("\\", "\\\\")}", "mcp"]\n    env:\n      QUAY_NATIVE_TASKS_DIR: "${tasksDir.replaceAll("\\", "\\\\")}"\n`,
  );
  execFileSync("git", ["init", "-q"], { cwd: ws });
  fs.writeFileSync(path.join(ws, "README.md"), "long-range timeline fixture workspace\n");
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "add", "."], { cwd: ws });
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "commit", "-q", "-m", "fixture"], { cwd: ws });
  return ws;
}

/** Seed `.quay/verification-round.jsonl` with `count` rounds spread ONE HOUR APART ending at
 *  `endMs` — so a 720h window holds all of them and a 3h window holds ~4. Returns the round list. */
function seedRounds(ws, count, endMs) {
  const lines = [];
  for (let i = count - 1; i >= 0; i--) {
    const startedAt = new Date(endMs - i * 3_600_000 - 30_000).toISOString();
    lines.push(JSON.stringify({
      round: count - i,
      startedAt,
      durationMs: 30_000,
      state: (count - i) % 5 === 0 ? "red" : "green",
      pass: (count - i) % 5 === 0 ? 0 : 40,
      fail: (count - i) % 5 === 0 ? 3 : 0,
      cancelled: 0,
      tests: 43,
    }));
  }
  fs.writeFileSync(path.join(ws, ".quay", "verification-round.jsonl"), lines.join("\n") + "\n");
  return count;
}

function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: urlPath }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    }).on("error", reject);
  });
}

/** Boot a server on a fresh fixture workspace; `fn(port, ws)` runs inside, teardown in `finally`.
 *  ⛔ port 0 + server.address().port — never probe-then-bind (a TOCTOU over the ephemeral range). */
async function withServer(prefix, rounds, fn) {
  const ws = makeWorkspace(prefix);
  const cwd0 = process.cwd();
  let server;
  try {
    if (rounds > 0) seedRounds(ws, rounds, Date.now());
    clearVerificationRoundCache();
    process.chdir(ws);
    server = await startServer({ port: 0 });
    return await fn(server.address().port, ws);
  } finally {
    process.chdir(cwd0);
    if (server) { server.close(); if (server.client) await server.client.close(); }
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

/** The tier-link anchors of ONE page, in document order: `{hours, style, text}`. */
function tierLinks(html, basePath) {
  const re = new RegExp(`<a href="${basePath}\\?hours=(\\d+)" style="([^"]*)"?>([^<]*)</a>`, "g");
  const out = [];
  for (const m of html.matchAll(re)) out.push({ hours: Number(m[1]), style: m[2], text: m[3] });
  return out;
}

/** The window echo the page prints (`Timeline window (the past <N>h): ` under the default `en`). */
function echoedHours(html) {
  const m = html.match(/Timeline window \(the past (\d+)h[,)]/);
  assert.ok(m, "the page must echo the resolved window (`Timeline window (the past <N>h, …)`)");
  return Number(m[1]);
}

/** All `<rect>`-bearing `<svg>` blocks carrying the shared timeline aria-label. */
function timelineSvgs(html, hours) {
  const re = new RegExp(`<svg[^>]*aria-label="Timeline: the past ${hours} hours"[^>]*>[\\s\\S]*?<\\/svg>`, "g");
  return html.match(re) ?? [];
}

const rectCount = (svg) => (svg.match(/<rect/g) || []).length;

// ── AC1: the 7-tier chain on BOTH pages ───────────────────────────────────────────────────────────

test("AC1: /dashboard and /tests each render EXACTLY the 7 tiers {1,3,6,12,24,168,720} as 1h·3h·6h·12h·24h·7d·30d, current one bold", async () => {
  // The pure half first: the tier list is one exported array, and its labels are the product words.
  assert.deepEqual([...TIMELINE_HOUR_TIERS], TIER_HOURS, "TIMELINE_HOUR_TIERS is exactly the 7 tiers");
  assert.deepEqual(TIMELINE_HOUR_TIERS.map(timelineTierLabel), TIER_TEXTS, "tier labels are 1h·3h·6h·12h·24h·7d·30d");
  assert.equal(timelineTierLabel(24), "24h", "24h keeps its HOURS label (a `1d` here would contradict the AC and the picker)");
  assert.equal(timelineTierLabel(720), "30d", "720h is labelled by its day count");

  // /dashboard always renders the picker; /tests renders it with its rounds timeline.
  await withServer("gap-lrtl-ac1-", 12, async (port) => {
    const dash = await get(port, "/dashboard");
    assert.equal(dash.status, 200, "GET /dashboard returns 200");
    const dLinks = tierLinks(dash.body, "/dashboard");
    assert.equal(dLinks.length, 7, `the dashboard picker has EXACTLY 7 links; got ${dLinks.length}`);
    assert.deepEqual(dLinks.map((l) => l.hours), TIER_HOURS, "dashboard href hours set is {1,3,6,12,24,168,720}");
    assert.deepEqual(dLinks.map((l) => l.text), TIER_TEXTS, "dashboard link texts are 1h/3h/6h/12h/24h/7d/30d");

    const tests_ = await get(port, "/tests");
    assert.equal(tests_.status, 200, "GET /tests returns 200");
    const tLinks = tierLinks(tests_.body, "/tests");
    assert.equal(tLinks.length, 7, `the /tests picker has EXACTLY 7 links; got ${tLinks.length}`);
    assert.deepEqual(tLinks.map((l) => l.hours), TIER_HOURS, "/tests href hours set is {1,3,6,12,24,168,720}");
    assert.deepEqual(tLinks.map((l) => l.text), TIER_TEXTS, "/tests link texts are 1h/3h/6h/12h/24h/7d/30d");

    // The CURRENT window is bold, and exactly one link is (a picker that bolds nothing, or
    // everything, is not a picker).
    for (const [name, body, base] of [["dashboard", dash.body, "/dashboard"], ["tests", tests_.body, "/tests"]]) {
      const long = tierLinks(body, base).filter((l) => l.style.includes("font-weight:700"));
      assert.equal(long.length, 1, `${name}: exactly one tier is bold; got ${long.length}`);
      assert.equal(long[0].hours, 3, `${name}: the default window (3h) is the bolded tier`);
      const at720 = tierLinks(body, base).filter((l) => l.hours === 720);
      assert.equal(at720.length, 1, `${name}: the 30d tier exists exactly once`);
      assert.ok(!at720[0].style.includes("font-weight:700"), `${name}: 30d is NOT bold at the default window`);
    }
  });

  // …and requesting the long window bolds THAT tier instead (the picker reflects the request).
  await withServer("gap-lrtl-ac1b-", 12, async (port) => {
    const res = await get(port, "/dashboard?hours=720");
    const bold = tierLinks(res.body, "/dashboard").filter((l) => l.style.includes("font-weight:700"));
    assert.deepEqual(bold.map((l) => l.hours), [720], "?hours=720 bolds the 30d tier and only it");
  });
});

// ── AC2: the echo ────────────────────────────────────────────────────────────────────────────────

test("AC2: ?hours=720 / 168 / 25 each echo their OWN value — 25 is no longer rewritten to 3", async () => {
  await withServer("gap-lrtl-ac2-", 12, async (port) => {
    for (const n of [720, 168, 25, 24, 1]) {
      const res = await get(port, `/dashboard?hours=${n}`);
      assert.equal(res.status, 200, `GET /dashboard?hours=${n} returns 200`);
      assert.equal(echoedHours(res.body), n, `?hours=${n} must echo ${n}`);
    }
    // ⛔ THE REVERSAL, stated as its own assertion so it cannot be "fixed" back silently:
    assert.equal(echoedHours((await get(port, "/dashboard?hours=25")).body), 25, "25 echoes 25 (before this task it echoed 3)");
    assert.equal(parseTimelineHours("25"), 25, "the parser agrees: 25 is inside [1,720]");
  });
});

// ── AC3: out-of-range falls back, never clamps ───────────────────────────────────────────────────

test("AC3: ?hours=721/1000/0/abc/1.5/\"\"/999 each echo the default 3 (never a clamp to 720)", async () => {
  await withServer("gap-lrtl-ac3-", 12, async (port) => {
    for (const bad of ["721", "1000", "0", "abc", "1.5", "", "999"]) {
      const res = await get(port, `/dashboard?hours=${bad}`);
      assert.equal(res.status, 200, `GET /dashboard?hours=${JSON.stringify(bad)} returns 200 (never a 500)`);
      assert.equal(
        echoedHours(res.body),
        3,
        `?hours=${JSON.stringify(bad)} must fall back to 3 — ⛔ not clamp to ${MAX_TIMELINE_HOURS}`,
      );
    }
    // The negative control for the fallback itself: the value JUST inside the ceiling is echoed.
    assert.equal(echoedHours((await get(port, "/dashboard?hours=720")).body), 720, "720 is accepted (the bound is inclusive)");
  });
});

// ── AC4: the date axis ───────────────────────────────────────────────────────────────────────────

test("AC4: timelineAxisLabel — HH:MM at ≤24h, M/D above, YYYY/M/D across a year boundary", () => {
  // Constructed in LOCAL time so the expected strings hold in every timezone.
  const now = new Date(2026, 5, 15, 14, 5, 0).getTime(); // 2026-06-15 14:05 local
  const sameDay = new Date(2026, 5, 15, 9, 7, 0).getTime();

  assert.equal(timelineAxisLabel(sameDay, 3, now), "09:07", "≤24h keeps the HH:MM wall-clock tick");
  assert.match(timelineAxisLabel(sameDay, 24, now), /^\d{2}:\d{2}$/, "24h is still the time axis (the boundary is inclusive)");
  assert.equal(timelineAxisLabel(sameDay, 25, now), "6/15", ">24h switches to M/D");

  const week = new Date(2026, 5, 8, 14, 5, 0).getTime();
  assert.match(timelineAxisLabel(week, 720, now), /^\d{1,2}\/\d{1,2}$/, ">24h same-year → M/D");
  assert.equal(timelineAxisLabel(week, 720, now), "6/8", "…with the real month/day, not a padded or 0-based one");

  const lastYear = new Date(2025, 11, 28, 14, 5, 0).getTime();
  assert.match(timelineAxisLabel(lastYear, 720, now), /^\d{4}\/\d{1,2}\/\d{1,2}$/, "a cross-year tick carries the year");
  assert.equal(timelineAxisLabel(lastYear, 720, now), "2025/12/28", "…and it is the tick's OWN year");

  // Purity: same inputs → same output, and the year test follows the WINDOW END, not the wall clock.
  assert.equal(timelineAxisLabel(lastYear, 720, now), timelineAxisLabel(lastYear, 720, now), "pure: identical inputs agree");
  const nextYearTick = new Date(2027, 0, 1, 12, 0, 0).getTime();
  const in2026 = new Date(2026, 11, 31, 23, 0, 0).getTime();
  const in2027 = new Date(2027, 0, 2, 0, 0, 0).getTime();
  assert.equal(timelineAxisLabel(nextYearTick, 720, in2027), "1/1", "same year as the window end → no year prefix");
  assert.equal(
    timelineAxisLabel(nextYearTick, 720, in2026),
    "2027/1/1",
    "the year is judged against the WINDOW END passed in, not against Date.now()",
  );

  // The renderers actually USE it: a >24h bar's two tick labels are dates, not wall-clock times.
  const svg = renderTimelineBarSvg([{ startMs: week, endMs: now, colorVar: "--color-positive-700" }], 720, now);
  const ticks = [...svg.matchAll(/<text[^>]*font-size="9"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  assert.equal(ticks.length, 2, `the timeline bar carries exactly 2 axis ticks; got ${JSON.stringify(ticks)}`);
  for (const t of ticks) {
    assert.match(t, /^\d{1,2}\/\d{1,2}$/, `a 720h bar's tick must be a DATE (got ${JSON.stringify(t)} from ${JSON.stringify(ticks)})`);
  }
  // …and the same renderer at 3h still renders HH:MM (the change is window-dependent, not global).
  const shortTicks = [...renderTimelineBarSvg([{ startMs: sameDay, endMs: now, colorVar: "--color-positive-700" }], 3, now)
    .matchAll(/<text[^>]*font-size="9"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  for (const t of shortTicks) assert.match(t, /^\d{2}:\d{2}$/, `a 3h bar's tick stays HH:MM (got ${t})`);

  // Shared by BOTH render sites (no per-site copy of the format decision).
  const cellSrc = fs.readFileSync(SERVE_LIVE_CELL_SRC, "utf8");
  const calls = (cellSrc.match(/timelineAxisLabel\(/g) || []).length;
  assert.ok(calls >= 2, `timelineAxisLabel is called at ≥2 render sites in serve-live-cell.ts; got ${calls}`);
  assert.equal((cellSrc.match(/\bhhmm\(/g) || []).length, 0, "no render site formats a tick with bare hhmm() any more");
  assert.ok(fs.readFileSync(SERVE_LIVE_FORMAT_SRC, "utf8").includes("export function timelineAxisLabel("),
    "timelineAxisLabel is defined once, in the view leaf serve-live-format.ts");
});

// ── AC5: ONE ceiling ────────────────────────────────────────────────────────────────────────────

test("AC5: MAX_TIMELINE_HOURS === 720 is the ONLY definition point, the default argument IS it, and the two retired names have 0 hits", () => {
  assert.equal(MAX_TIMELINE_HOURS, 720, "the one ceiling is 720h = 30d");

  const cellSrc = fs.readFileSync(SERVE_LIVE_CELL_SRC, "utf8");
  const decls = (cellSrc.match(/(?:^|\n)\s*export const MAX_TIMELINE_HOURS\s*=/g) || []).length;
  assert.equal(decls, 1, `MAX_TIMELINE_HOURS is declared exactly once (in serve-live-cell.ts); got ${decls}`);
  assert.match(cellSrc, /export const MAX_TIMELINE_HOURS = 720;/, "…and it IS 720 (a numeric literal, not a computed value)");
  assert.match(
    cellSrc,
    /maxHours: number = MAX_TIMELINE_HOURS/,
    "parseTimelineHours' default argument is the constant itself — ⛔ not a re-typed 720",
  );

  // lanes.ts must IMPORT the ceiling, not re-declare one.
  const lanesSrc = fs.readFileSync(LANES_SRC, "utf8");
  assert.match(lanesSrc, /import \{[^}]*MAX_TIMELINE_HOURS[^}]*\} from "\.\.\/serve\/view\/serve-dashboard\.ts"/,
    "cli/lanes.ts imports MAX_TIMELINE_HOURS (the existing edge — no new dependency)");
  assert.match(lanesSrc, /parseTimelineHours\(rawWindow, MAX_TIMELINE_HOURS\)/, "…and passes it into the shared parser");
  assert.doesNotMatch(lanesSrc, /(?:^|\n)\s*export const \w*MAX\w*\s*=\s*\d+/, "cli/lanes.ts declares no ceiling of its own");

  // The two retired constant names must be GONE from packages/ — a comment mentioning them counts,
  // so this is a real zero-hit reading, not a declaration-only check.
  // The needles are ASSEMBLED, not spelled: a literal here would make this file its own hit and the
  // zero-hit reading would be unsatisfiable (the check would have to exclude its own subject).
  const retired = ["WEB_MAX_TIMELINE_" + "HOURS", "LANES_MAX_WINDOW_" + "HOURS"];
  let stdout = "";
  let status = 0;
  try {
    stdout = execFileSync(
      "grep",
      ["-rn", "-e", retired[0], "-e", retired[1], "packages/"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
  } catch (e) {
    status = e.status;
    stdout = e.stdout ?? "";
    // ② (硬规则 3b): grep exit 2 is an INSTRUMENT failure, never "no hits". Only 1 means "no match".
    if (status !== 1) throw new Error(`grep failed with status ${status} (not 1 = no-match): ${e.stderr ?? ""}`);
  }
  assert.equal(status, 1, `grep for the retired names must find NOTHING; hits:\n${stdout}`);
  assert.equal(stdout, "", "…and print nothing");
});

// ── AC6: the auto-refresh poll carries the resolved window ──────────────────────────────────────

test("AC6: /dashboard?hours=720 bakes 720 into the /dashboard/cards poll URL (and never 3)", async () => {
  await withServer("gap-lrtl-ac6-", 12, async (port) => {
    const res = await get(port, "/dashboard?hours=720");
    assert.equal(res.status, 200, "GET /dashboard?hours=720 returns 200");
    const cardsUrl = res.body.match(/fetch\("(\/dashboard\/cards[^"]*)"/);
    assert.ok(cardsUrl, "the page carries a fetch(\"/dashboard/cards…\") poll");
    assert.equal(cardsUrl[1], "/dashboard/cards?hours=720", `the poll URL carries the RESOLVED window; got ${cardsUrl[1]}`);
    assert.ok(!res.body.includes("/dashboard/cards?hours=3"), "…and never the default 3");

    // The negative control: the default page polls 3, so the assertion above is not satisfied by a
    // hard-coded 720 that ignores the request.
    const plain = await get(port, "/dashboard");
    const plainUrl = plain.body.match(/fetch\("(\/dashboard\/cards[^"]*)"/);
    assert.equal(plainUrl[1], "/dashboard/cards?hours=3", "the default page polls the default window");
  });
});

// ── AC7: production-density carrier ─────────────────────────────────────────────────────────────

test("AC7: a production-density 30d carrier renders 200 with `<rect` count == in-window intervals, and the per-lane spacing is MEASURED", async () => {
  // 520 rounds one hour apart == the real carrier's order of magnitude inside 30d (measured 519–521
  // on this workspace's .quay/verification-round.jsonl). The point is the DENSITY, so the fixture
  // reproduces it instead of asserting a claim about it.
  const ROUNDS = 520;
  const PLOT_PX = 592; // renderTimelineBarSvg: W(600) - 2*pad(4) — the plot width a bar actually has
  await withServer("gap-lrtl-ac7-", ROUNDS, async (port) => {
    const res = await get(port, "/dashboard?hours=720");
    assert.equal(res.status, 200, "GET /dashboard?hours=720 returns 200");

    const svgs = timelineSvgs(res.body, 720);
    assert.equal(svgs.length, 1, `exactly one 720h timeline svg renders (the tests card; no fan-in carrier seeded); got ${svgs.length}`);
    const rects = rectCount(svgs[0]);

    // The interval count is read from the CARRIER, not from the page: every seeded round is 1h apart
    // and 30s long, so all 520 intersect a window ending at the last one and spanning 720h.
    assert.equal(rects, ROUNDS, `the svg's <rect> count must equal the in-window interval count (${ROUNDS}); got ${rects}`);

    // The density reading the "no merge needed" decision rests on. 5 lanes split the bar's width.
    const perLane = rects / 5;
    const spacingPx = PLOT_PX / perLane;
    assert.ok(
      Number.isFinite(spacingPx) && spacingPx > 0,
      `the per-lane spacing must be a real number (got ${spacingPx})`,
    );
    // ⛔ This is a MEASURED threshold, not a claim: <2px means the decision flips to "merge by day".
    assert.ok(
      spacingPx >= 2,
      `per-lane spacing ${spacingPx.toFixed(2)}px < 2px ⇒ the task's non-goal ("no density merge") is WRONG for this density and the evidence must say so`,
    );
  });
});
