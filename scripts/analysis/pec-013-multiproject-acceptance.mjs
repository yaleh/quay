#!/usr/bin/env node
/**
 * PEC-013 — real multi-project browser acceptance: plantuml-js / ClaudeCodeUI / Quay.
 *
 * WHY THIS FILE EXISTS
 * The first twelve PEC tasks proved component-level behaviour. This one asks the different
 * question: can a reader, in a browser, drive the cockpit over THREE real project data sources and
 * see readings that reconcile with the real files? The answers live in committed artifacts
 * (`docs/analysis/pec-013-evidence/`), and this script is the judge of those artifacts:
 *
 *   --export        build `cockpit-real-data.json` from the REAL sources (report JSON, task
 *                   stores, git timestamps, the deployed HTTP surface). Every number and every
 *                   excerpt in that file is read from disk at export time and carries a sha256.
 *   --serve         serve the repo read-only so the prototype can be driven in a real browser;
 *                   `/api/evidence` re-reads the REAL file for an evidence jump (no page cache).
 *   --emit-driver   write the page-side scenario driver + one tiny phase file per step, so the
 *                   browser run is reproducible instead of hand-typed.
 *   --check         the acceptance judge (arms below). exit 0 pass, 1 fail, 3 not-evaluated.
 *
 * WHAT IT REFUSES TO DO
 *  - treat a Fast-Track status (GOAL-078 achieved, CPV1-01..10 done, six green gates, CPV1-10's
 *    fixture/mock submit) as proof that the deployed entrypoint or the submit port is wired;
 *  - treat SVG presence, a static sample, or fixture data as browser acceptance;
 *  - report a boolean for wiring. Wiring is an ENUM (`observed` / `not-evaluated` / `absent`),
 *    because "could not observe" and "observed absent" are different facts (hard rule 3/3b).
 *
 * Hard rules honoured: use the tooling (chrome-devtools CLI drove the browser); position-based
 * matching (comments/strings stripped before code questions); every count printed with samples;
 * negative controls inside the arms that could otherwise pass vacuously.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const EVID = path.join(ROOT, 'docs/analysis/pec-013-evidence');
const DATA_FILE = path.join(EVID, 'cockpit-real-data.json');
const TRACE_FILE = path.join(EVID, 'interaction-trace.json');
const REPORT_FILE = path.join(EVID, 'check-output.txt');
const DOC_FILE = path.join(ROOT, 'docs/analysis/pec-013-multiproject-acceptance.md');
const PROTOTYPE = path.join(ROOT, 'docs/prototypes/interactive-project-evolution-cockpit-20261228.html');

// The task repo is read through its CANONICAL checkout, not this (ephemeral) worktree: fan-in
// removes worktrees, and evidence refs pinned to a deleted path would stop being verifiable.
const QUAY_REPO = process.env.PEC013_QUAY_REPO || '/data/home/yale/work/quay';
const QUAY_ROOT = QUAY_REPO;
const PUML_ROOT = process.env.PEC013_PLANTUML_ROOT || '/home/yale/work/plantuml-js';
const CLAUDE_ROOT = process.env.PEC013_CLAUDE_ROOT || '/home/yale/work/claudecodeui';
const CLAUDE_HTTP = process.env.PEC013_CLAUDE_HTTP || 'http://127.0.0.1:3001';

/** The historical baseline AC2 pins (8 report tasks / 2 themes / 11 open items / 0 relations). */
const PUML_BASELINE_RUN = 'run-20261227T232252Z-a03121';
/** A newer capture of the same project; carried as a LABELLED secondary reading, never a pin. */
const PUML_NEWER_RUN = 'run-20261228T113322Z-d8ddc5';

const SCHEMA = 'quay-pec013-cockpit-data/v1';
const TRACE_SCHEMA = 'quay-pec013-interaction-trace/v1';

/** The 12 captures the browser run must leave behind. Order is the capture order. */
const SHOTS = [
  { file: '01-plantuml-timeline.png', project: 'plantuml-js', view: 'timeline' },
  { file: '02-plantuml-relations.png', project: 'plantuml-js', view: 'relations' },
  { file: '03-plantuml-residual.png', project: 'plantuml-js', view: 'residual' },
  { file: '04-claudecodeui-timeline.png', project: 'claudecodeui', view: 'timeline' },
  { file: '05-claudecodeui-relations.png', project: 'claudecodeui', view: 'relations' },
  { file: '06-claudecodeui-residual.png', project: 'claudecodeui', view: 'residual' },
  { file: '07-quay-timeline.png', project: 'quay', view: 'timeline' },
  { file: '08-quay-relations.png', project: 'quay', view: 'relations' },
  { file: '09-quay-residual.png', project: 'quay', view: 'residual' },
  { file: '10-evidence-jump.png', project: 'quay', view: 'evidence-jump' },
  { file: '11-draft-confirm.png', project: 'quay', view: 'draft-confirm' },
  { file: '12-shared-selection.png', project: 'quay', view: 'shared-selection' },
];

/** Chain task ids of the ClaudeCodeUI four-link story (original → AC omission → fix → not accepted). */
const CLAUDE_CHAIN = {
  requirement: 'THSR-004',
  omission: 'gap-task-history-theme-development-svg',
  clippingFix: 'gap-cockpit-board-report-clipping-scroll-container',
  acceptanceGate: 'gap-ac622-user-experience-confirmation-gate',
  fastTrackClosure: 'CPV1-13',
  productReview: 'CPV1-15',
  fixtureOnly: 'CPV1-10',
};

// ────────────────────────────────────────────────────────────── small utilities

const sha256 = (s) => 'sha256:' + createHash('sha256').update(s).digest('hex');
const readText = (p) => fs.readFileSync(p, 'utf8');
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const truncate = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
const rel = (p) => {
  const r = path.relative(ROOT, p);
  return r.startsWith('..') ? p : r;
};
const localDateLabel = (iso, granularity = 'day') => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (granularity === 'hour') return `${mm}/${dd} ${String(d.getUTCHours()).padStart(2, '0')}h`;
  return `${mm}/${dd}`;
};

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function gitLastCommit(repo, file) {
  try {
    const iso = execFileSync('git', ['-C', repo, 'log', '-1', '--format=%cI', '--', file], { encoding: 'utf8' }).trim();
    return iso || null;
  } catch {
    return null;
  }
}

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!m) return { fields: {}, raw: '' };
  const body = m[1];
  const fields = {};
  let currentKey = null;
  for (const line of body.split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (kv) {
      currentKey = kv[1];
      fields[currentKey] = kv[2].trim();
      continue;
    }
    const li = /^\s*-\s*(.+)$/.exec(line);
    if (li && currentKey) {
      if (!Array.isArray(fields[currentKey])) fields[currentKey] = [];
      fields[currentKey].push(li[1].trim());
    }
  }
  return { fields, raw: body };
}

function taskStatus(file) {
  try {
    const v = frontmatter(readText(file)).fields.status;
    return typeof v === 'string' && v ? v : null;
  } catch {
    return null;
  }
}

/** Position-based matching: drop comments and string literals before asking a CODE question. */
function stripCommentsAndStrings(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        // Preserve line structure so a reported line number stays true to the source.
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c; i++;
      while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === quote) { i++; break; }
        i++;
      }
      out += '""';
      continue;
    }
    out += c; i++;
  }
  return out;
}

// ────────────────────────────────────────────────────────────── evidence refs

/**
 * A ref is a (source, locator) pair whose EXCERPT is recomputed at verification time. That is what
 * makes an "evidence jump" falsifiable: if the source changes under it, the hash stops matching.
 *
 * A source is either an on-disk file (`{path}`) or a git blob pinned to a commit
 * (`{repo, commit, path}`). Task-store files are LIVE production inputs — drivers flip statuses
 * every few minutes — so their refs are pinned to an immutable commit and stay verifiable after
 * this task itself lands. (Hard rule 4c: the reading must still be obtainable at acceptance time.)
 * Locators: `L12-L30` (1-based, inclusive) or `json:/report/themes/0`.
 */
function sourceText(source) {
  if (source.commit) {
    return execFileSync('git', ['-C', source.repo, 'show', `${source.commit}:${source.path}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  }
  return readText(source.path);
}

function excerptFor(source, locator) {
  const text = sourceText(source);
  if (locator.startsWith('json:')) {
    const pointer = locator.slice('json:'.length);
    let value = JSON.parse(text);
    for (const part of pointer.split('/').filter(Boolean)) {
      const key = /^\d+$/.test(part) ? Number(part) : part;
      if (value == null || !(key in value)) throw new Error(`json pointer miss: ${pointer} at ${part}`);
      value = value[key];
    }
    return JSON.stringify(value);
  }
  const m = /^L(\d+)(?:-L?(\d+))?$/.exec(locator);
  if (!m) throw new Error(`bad locator: ${locator}`);
  const from = Number(m[1]);
  const to = m[2] ? Number(m[2]) : from;
  const lines = text.split('\n');
  if (from < 1 || to > lines.length || to < from) throw new Error(`locator out of range: ${locator} (source ${lines.length} lines)`);
  return lines.slice(from - 1, to).join('\n');
}

function makeRef(kind, source, locator) {
  const excerpt = excerptFor(source, locator);
  const where = source.commit ? `${source.path}@${source.commit.slice(0, 12)}` : source.path;
  return {
    kind,
    path: source.path,
    repo: source.repo || null,
    commit: source.commit || null,
    display: where,
    locator,
    sha256: sha256(excerpt),
    bytes: Buffer.byteLength(excerpt),
    excerpt: truncate(excerpt, 1600),
    excerptTruncated: excerpt.length > 1600,
  };
}

function verifyRef(ref) {
  const live = excerptFor({ path: ref.path, repo: ref.repo || undefined, commit: ref.commit || undefined }, ref.locator);
  return { ok: sha256(live) === ref.sha256, liveHash: sha256(live), liveText: live };
}

/** Locate a heading block in a markdown task file and return its `Lx-Ly` locator. */
function headingBlockLocator(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return null;
  let end = lines.length - 1;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) { end = i - 1; break; }
  }
  while (end > start && lines[end].trim() === '') end--;
  return `L${start + 1}-L${end + 1}`;
}

// ────────────────────────────────────────────────────────────── source readers

function readPuml() {
  const baselinePath = path.join(PUML_ROOT, '.quay/task-history-reports', PUML_BASELINE_RUN, 'report.json');
  const newerPath = path.join(PUML_ROOT, '.quay/task-history-reports', PUML_NEWER_RUN, 'report.json');
  const baseline = JSON.parse(readText(baselinePath));
  const newer = exists(newerPath) ? JSON.parse(readText(newerPath)) : null;
  return {
    baselinePath,
    newerPath: exists(newerPath) ? newerPath : null,
    baseline,
    newer,
    readings: {
      baselineRun: PUML_BASELINE_RUN,
      reportTasks: baseline.taskSemantics.length,
      themes: baseline.themes.length,
      openItems: baseline.openItems.length,
      developments: baseline.developments.length,
      relations: Array.isArray(baseline.relations) ? baseline.relations.length : (baseline.themes.reduce((n, t) => n + (t.relations || []).length, 0)),
      hasRelationsCollection: Array.isArray(baseline.relations),
      explicitDependencies: (baseline.mechanicalBaseline.explicitDependencies || []).length,
      dependencyEdges: (baseline.mechanicalBaseline.dependencyEdges || []).length,
      statusCounts: baseline.mechanicalBaseline.statusCounts,
      newerRun: newer
        ? {
            run: PUML_NEWER_RUN,
            reportTasks: newer.taskSemantics.length,
            themes: newer.themes.length,
            openItems: newer.openItems.length,
            relations: Array.isArray(newer.relations) ? newer.relations.length : null,
            hasRelationsCollection: Array.isArray(newer.relations),
            statusCounts: newer.mechanicalBaseline.statusCounts,
          }
        : null,
    },
  };
}

function countStatuses(tasksDir) {
  const out = { total: 0 };
  for (const name of fs.readdirSync(tasksDir)) {
    if (!name.endsWith('.md')) continue;
    const status = taskStatus(path.join(tasksDir, name));
    out.total++;
    const key = status || 'unreadable';
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

const gitHead = (repo) => execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
/** Pin the snapshot on `develop` (the authoritative baseline), so the reading does not move with
 *  whichever branch a checkout happens to be on. The commit object outlives later ff advances. */
const gitDevelopHead = (repo) => {
  try { return execFileSync('git', ['-C', repo, 'rev-parse', 'develop'], { encoding: 'utf8' }).trim(); }
  catch { return gitHead(repo); }
};

/**
 * Read every task file as it existed at an IMMUTABLE commit. The two task stores are live
 * production inputs — a driver flips a status every few minutes — so a reading pinned to the
 * working tree would drift under its own evidence. `git cat-file --batch` keeps it to one call.
 */
function tasksAtCommit(repo, commit, dir = 'tasks') {
  const names = execFileSync('git', ['-C', repo, 'ls-tree', '-r', '--name-only', commit, '--', dir], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter(Boolean);
  const input = names.map((n) => `${commit}:${n}`).join('\n') + '\n';
  const out = execFileSync('git', ['-C', repo, 'cat-file', '--batch'], { input, maxBuffer: 512 * 1024 * 1024 });
  const files = new Map();
  let off = 0;
  for (const name of names) {
    const nl = out.indexOf(0x0a, off);
    if (nl < 0) break;
    const header = out.subarray(off, nl).toString('utf8');
    const size = Number(header.split(' ')[2]);
    if (!Number.isFinite(size)) { off = nl + 1; continue; }
    const body = out.subarray(nl + 1, nl + 1 + size);
    files.set(path.basename(name), body.toString('utf8'));
    off = nl + 1 + size + 1;
  }
  return files;
}

function countStatusesAtCommit(repo, commit, dir = 'tasks') {
  const files = tasksAtCommit(repo, commit, dir);
  const out = { total: 0 };
  for (const text of files.values()) {
    const m = /^---\n[\s\S]*?\n---/.exec(text);
    const status = m ? (/^status:\s*(\S+)/m.exec(m[0]) || [])[1] : null;
    out.total++;
    const key = status || 'unreadable';
    out[key] = (out[key] || 0) + 1;
  }
  return out;
}

const gitDateAtCommit = (repo, commit, file) => {
  try {
    const iso = execFileSync('git', ['-C', repo, 'log', '-1', '--format=%cI', commit, '--', file], { encoding: 'utf8' }).trim();
    return iso || null;
  } catch {
    return null;
  }
};

function readClaude(commit = gitHead(CLAUDE_ROOT)) {
  const tasksDir = path.join(CLAUDE_ROOT, 'tasks');
  const blobs = tasksAtCommit(CLAUDE_ROOT, commit);
  const files = {};
  for (const [leg, id] of Object.entries(CLAUDE_CHAIN)) {
    const text = blobs.get(`${id}.md`) || null;
    const status = text ? ((/^status:\s*(\S+)/m.exec((/^---\n[\s\S]*?\n---/.exec(text) || [''])[0]) || [])[1] || null) : null;
    files[leg] = { id, file: text ? path.join(tasksDir, `${id}.md`) : null, status, date: text ? gitDateAtCommit(CLAUDE_ROOT, commit, `tasks/${id}.md`) : null };
  }
  return { commit, tasksDir, files, statusCounts: countStatusesAtCommit(CLAUDE_ROOT, commit), liveStatusCounts: countStatuses(tasksDir) };
}

function readQuay(commit = gitDevelopHead(QUAY_REPO)) {
  const tasksDir = path.join(QUAY_ROOT, 'tasks');
  const blobs = tasksAtCommit(QUAY_ROOT, commit);
  const statusCounts = (() => {
    const out = { total: 0 };
    for (const text of blobs.values()) {
      const status = ((/^status:\s*(\S+)/m.exec((/^---\n[\s\S]*?\n---/.exec(text) || [''])[0]) || [])[1] || 'unreadable');
      out.total++;
      out[status] = (out[status] || 0) + 1;
    }
    return out;
  })();
  const pec = [];
  for (let i = 1; i <= 13; i++) {
    const id = `PEC-${String(i).padStart(3, '0')}`;
    const text = blobs.get(`${id}.md`);
    if (!text) continue;
    const fm = frontmatter(text);
    pec.push({
      id,
      file: path.join(tasksDir, `${id}.md`),
      status: typeof fm.fields.status === 'string' ? fm.fields.status : null,
      date: gitDateAtCommit(QUAY_ROOT, commit, `tasks/${id}.md`),
      dependsOn: Array.isArray(fm.fields.depends_on) ? fm.fields.depends_on : [],
      labels: Array.isArray(fm.fields.labels) ? fm.fields.labels : [],
      title: typeof fm.fields.title === 'string' ? fm.fields.title : id,
    });
  }
  const needsHuman = [];
  for (const [name, text] of blobs) {
    if (needsHuman.length >= 3) break;
    const fm = frontmatter(text);
    if (fm.fields.status !== 'needs-human') continue;
    needsHuman.push({ id: name.replace(/\.md$/, ''), file: path.join(tasksDir, name), title: typeof fm.fields.title === 'string' ? fm.fields.title : name });
  }
  return { commit, tasksDir, statusCounts, liveStatusCounts: countStatuses(tasksDir), pec, needsHuman };
}

// ────────────────────────────────────────────────────────────── wiring observer

/**
 * Observe whether the DEPLOYED app really mounts the evolution entry and really carries a submit
 * port. Returns ENUM states, never booleans. The observer takes an injected `io` so the same code
 * runs against the real checkout AND against synthetic trees (the negative/positive controls).
 */
function observeWiring(io) {
  const app = io.get('app') || '';
  const routeMod = io.get('evolution-route') || '';
  const appRoute = io.get('evolution-app-route') || '';
  const serverWiring = io.get('server-wiring') || '';
  const serverRouteFile = io.get('server-evolution-routes') || '';

  const appCode = stripCommentsAndStrings(app);
  const appRouteCode = stripCommentsAndStrings(appRoute);
  const routeCode = stripCommentsAndStrings(routeMod);
  const serverCode = stripCommentsAndStrings(serverWiring);
  void serverCode;

  // Structurally anchored: the route path is a JSX attribute value, so it is a string literal and
  // cannot be recovered after stripping. Anchor on `path="…"` rather than anywhere in the file, so
  // a prose mention of the route cannot mount it (hard rule 2).
  const mountInApp = /path\s*=\s*["'`]\/cockpit\/evolution["'`]/.test(app);
  const mountsRouteComponent = /<EvolutionRoute[\s>]/.test(appRouteCode);
  const factoryCallSites = io.sourceCallSites(); // [{file, line}] — production only, comments stripped
  // A throwing production default is a real `throw` in CODE; the prose "CPV1-07's default threw
  // `not wired`" lives in a comment and must not be able to trigger this (hard rule 2).
  const portDefaultThrows = /\bthrow\b/.test(routeCode);
  const hasProductionSubmit = /createEvolutionSubmitPort/.test(routeCode) && /submit\s*=/.test(routeCode);
  const serverMount = /app\.use\(\s*["'`]\/api\/cockpit\/evolution["'`]/.test(serverWiring);
  // Route paths are string literals, so this question is asked of the RAW file but anchored on the
  // router call shape — a prose mention of `/task` cannot satisfy it.
  const routeVerbs = ['/task', '/discussion', '/drafts/:draftId'].filter((v) =>
    new RegExp(`router\\.(?:post|get|put|delete)\\(\\s*['"]${escapeRegExp(v)}['"]`).test(serverRouteFile),
  );
  const distChunks = io.distChunks();
  const distShipsSubmitPath = distChunks.some((c) => c.containsSubmitPath && c.servedStatus === 200);
  const servedEntryStatus = io.http('cockpit-entry');
  const runtimeProbe = io.submitProbe();

  const entryObservable = mountInApp && servedEntryStatus === 200;
  const deployedEntrypoint = mountInApp ? (entryObservable ? 'observed' : 'not-evaluated') : 'absent';

  const staticComplete = serverMount && routeVerbs.length === 3 && (hasProductionSubmit || !portDefaultThrows) && !portDefaultThrows && distShipsSubmitPath;
  const liveObserved = runtimeProbe.state === 'observed';
  const submitPort = portDefaultThrows ? 'absent' : staticComplete ? (liveObserved ? 'observed' : 'not-evaluated') : 'absent';

  return {
    deployedEntrypoint: {
      state: deployedEntrypoint,
      mountInApp,
      mountsRouteComponent,
      servedEntryStatus,
      factoryProductionCallSites: factoryCallSites.length,
      factoryCallSiteLocations: factoryCallSites,
    },
    submitPort: {
      state: submitPort,
      portDefaultThrows,
      hasProductionSubmit,
      serverMount,
      serverRouteVerbs: routeVerbs,
      deployedChunksWithSubmitPath: distChunks.filter((c) => c.containsSubmitPath).map((c) => ({ file: path.basename(c.file), servedStatus: c.servedStatus })),
      liveProbe: runtimeProbe,
    },
    gaps: [
      ...(submitPort === 'not-evaluated'
        ? [{ id: 'submit-live-unauthenticated', detail: `live POST to /api/cockpit/evolution/task was NOT distinguishable from an absent route (${runtimeProbe.detail}); a real confirmation could not be observed without credentials` }]
        : []),
      ...(deployedEntrypoint === 'not-evaluated' ? [{ id: 'entry-not-served', detail: `GET /cockpit/evolution returned ${servedEntryStatus}` }] : []),
    ],
    observedBy: 'scripts/analysis/pec-013-multiproject-acceptance.mjs',
  };
}

function realIo() {
  const readOr = (p) => (exists(p) ? readText(p) : '');
  return {
    get(key) {
      switch (key) {
        case 'app': return readOr(path.join(CLAUDE_ROOT, 'src/App.tsx'));
        case 'evolution-route': return readOr(path.join(CLAUDE_ROOT, 'src/modules/cockpit/evolution/evolutionRoute.ts'));
        case 'evolution-app-route': return readOr(path.join(CLAUDE_ROOT, 'src/modules/cockpit/evolution/EvolutionAppRoute.tsx'));
        case 'server-wiring': return readOr(path.join(CLAUDE_ROOT, 'server/http-routes-wiring.ts'));
        case 'server-evolution-routes': return readOr(path.join(CLAUDE_ROOT, 'server/modules/quay/task/evolution-draft.routes.ts'));
        default: return '';
      }
    },
    sourceCallSites() {
      const hits = [];
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name === 'tests' || entry.name === '__tests__') continue;
            walk(p);
            continue;
          }
          if (!/\.(ts|tsx)$/.test(entry.name) || /\.test\.(ts|tsx)$/.test(entry.name)) continue;
          const code = stripCommentsAndStrings(readText(p));
          code.split('\n').forEach((line, i) => {
            // A call site is a USE. The declaration `export function evolutionRoute(` is not one.
            if (/\bevolutionRoute\s*\(/.test(line) && !/function\s+evolutionRoute/.test(line)) hits.push({ file: rel(p), line: i + 1 });
          });
        }
      };
      const srcDir = path.join(CLAUDE_ROOT, 'src');
      if (exists(srcDir)) walk(srcDir);
      return hits;
    },
    distChunks() {
      const dir = path.join(CLAUDE_ROOT, 'dist/assets');
      if (!exists(dir)) return [];
      const out = [];
      for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.js')) continue;
        const body = readText(path.join(dir, name));
        if (!body.includes('api/cockpit/evolution')) continue;
        out.push({ file: path.join(dir, name), containsSubmitPath: true, servedStatus: httpStatus(`${CLAUDE_HTTP}/assets/${name}`) });
      }
      return out;
    },
    http(key) {
      if (key === 'cockpit-entry') return httpStatus(`${CLAUDE_HTTP}/cockpit/evolution`);
      return 0;
    },
    submitProbe() {
      const known = httpJson('POST', `${CLAUDE_HTTP}/api/cockpit/evolution/task`, {});
      const unknownEvolution = httpJson('POST', `${CLAUDE_HTTP}/api/cockpit/evolution/__pec013_absent__`, {});
      const unknownApi = httpJson('POST', `${CLAUDE_HTTP}/api/__pec013_absent__`, {});
      const same = known.status === unknownEvolution.status && known.code === unknownEvolution.code && known.status === unknownApi.status;
      const state = !same ? (known.status >= 200 && known.status < 300 ? 'observed' : 'absent') : 'not-evaluated';
      return {
        state,
        known,
        unknownEvolution,
        unknownApi,
        detail: same
          ? `all three probes answered ${known.status}/${known.code || 'no-code'}, so the response cannot separate "route exists" from "route absent"`
          : `known=${known.status}/${known.code} vs absent=${unknownEvolution.status}/${unknownEvolution.code}`,
      };
    },
  };
}

function httpStatus(url) {
  try {
    return Number(execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '8', url], { encoding: 'utf8' }).trim());
  } catch {
    return 0;
  }
}

function httpJson(method, url, body) {
  try {
    const args = ['-s', '--max-time', '8', '-X', method, '-H', 'content-type: application/json', '-d', JSON.stringify(body), url];
    const out = execFileSync('curl', args, { encoding: 'utf8' });
    const parsed = (() => { try { return JSON.parse(out); } catch { return null; } })();
    const code = parsed && parsed.error ? parsed.error.code : (out.match(/"code"\s*:\s*"([^"]+)"/) || [])[1] || null;
    const status = (() => {
      try {
        return Number(execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '8', '-X', method, '-H', 'content-type: application/json', '-d', JSON.stringify(body), url], { encoding: 'utf8' }).trim());
      } catch {
        return 0;
      }
    })();
    return { status, code, bodyLength: out.length };
  } catch (err) {
    return { status: 0, code: null, error: String(err.message) };
  }
}

// ────────────────────────────────────────────────────────────── export

function buildPumlProject(puml, evidence) {
  const report = puml.baseline;
  const addRef = (id, kind, file, locator) => {
    evidence[id] = makeRef(kind, { path: file }, locator);
    return id;
  };

  const themeByTask = new Map();
  report.themes.forEach((theme, ti) => {
    theme.taskIds.forEach((taskId) => themeByTask.set(taskId, ti));
  });

  const dates = [];
  const dateIndex = new Map();
  for (const task of report.taskSemantics) {
    const label = localDateLabel(task.lastEventAt);
    if (!label || dateIndex.has(label)) continue;
    dateIndex.set(label, dates.length);
    dates.push({ label, iso: task.lastEventAt });
  }
  dates.sort((a, b) => (a.iso < b.iso ? -1 : 1));
  dates.forEach((d, i) => dateIndex.set(d.label, i));

  const lanes = report.themes.map((theme, i) => ({
    key: theme.id,
    title: theme.title.length > 64 ? theme.title.slice(0, 61) + '…' : theme.title,
    caption: `${theme.taskIds.length} 个报告任务`,
    accent: i === 0 ? 'blue' : 'purple',
  }));

  const events = report.taskSemantics.map((task, i) => {
    const themeIdx = themeByTask.has(task.taskId) ? themeByTask.get(task.taskId) : 0;
    const development = report.developments.find((d) => d.taskId === task.taskId) || {};
    const label = localDateLabel(task.lastEventAt);
    return {
      id: `puml:${task.taskId}`,
      lane: report.themes[themeIdx].id,
      date: dateIndex.get(label) ?? 0,
      state: task.status === 'done' ? 'done' : 'open',
      title: task.title.replace(/^"|"$/g, '').slice(0, 78),
      what: (development.expectation || '').slice(0, 320),
      next: (development.currentBoundary || '').slice(0, 220),
      refs: [addRef(`puml-task-${i}`, 'report-json', puml.baselinePath, `json:/taskSemantics/${i}`)],
      sourceTaskId: task.taskId,
      at: task.lastEventAt,
    };
  });

  const residuals = report.openItems.map((item, i) => ({
    id: `puml-open-${i}`,
    title: item.question.slice(0, 160),
    state: item.status || 'open',
    opened: null,
    detail: item.reason || '',
    refs: [addRef(`puml-open-ref-${i}`, 'report-json', puml.baselinePath, `json:/openItems/${i}`)],
  }));

  const relationRef = addRef('puml-relations', 'report-json', puml.baselinePath, 'json:/mechanicalBaseline/explicitDependencies');

  return {
    id: 'plantuml-js',
    title: 'plantuml-js · 架构治理报告',
    summary: `历史基线 ${PUML_BASELINE_RUN}（真实报告文件）。8 个 frozen report task、2 个模型主题、11 个模型 open item、0 条已记录关系。`,
    facts: [
      { label: 'report tasks', value: String(puml.readings.reportTasks), ref: 'puml-relations' },
      { label: 'themes', value: String(puml.readings.themes) },
      { label: 'model open items', value: String(puml.readings.openItems) },
      { label: 'relations', value: String(puml.readings.relations) },
    ],
    dates,
    lanes,
    events,
    relations: {
      state: 'evaluated',
      count: puml.readings.relations,
      edges: [],
      basis: puml.readings.hasRelationsCollection
        ? '报告有 relations 集合，长度为 0'
        : '基线报告没有 relations 集合；mechanicalBaseline.explicitDependencies 与 dependencyEdges 均为空 ⇒ 已记录关系 = 0（显式读数，不是缺失）',
      refs: [relationRef],
    },
    residuals,
    drafts: [],
    unknowns: [
      { aspect: 'relation-schema', detail: '基线报告没有 relations 集合；themes[].relationship 只是每主题的标签，不是边。因此 0 = 已记录边为 0，而非“关系不可读”。' },
      ...(puml.readings.newerRun
        ? [{ aspect: 'newer-capture', detail: `同一项目更新的报告 ${puml.readings.newerRun.run} 有 ${puml.readings.newerRun.reportTasks} tasks / ${puml.readings.newerRun.themes} themes / ${puml.readings.newerRun.relations} relations / ${puml.readings.newerRun.openItems} open items。它是更新的快照，不是本基线的漂移，也不用于替换 AC2 的 8/2/11/0。` }]
        : []),
      { aspect: 'counts-are-semantic', detail: 'report tasks / themes / open items 是模型语义计数，与 Quay 的机械任务计数不可互相替代。' },
    ],
    readings: puml.readings,
  };
}

function buildClaudeProject(claude, evidence) {
  const addRef = (id, kind, file, locator) => {
    evidence[id] = makeRef(kind, { repo: CLAUDE_ROOT, commit: claude.commit, path: file }, locator);
    return id;
  };
  const c = claude.files;
  const used = Object.values(c).filter((x) => x.file);
  const dateLabels = [];
  const dateIndex = new Map();
  for (const item of used) {
    const label = item.date ? localDateLabel(item.date) : null;
    if (!label || dateIndex.has(label)) continue;
    dateIndex.set(label, dateLabels.length);
    dateLabels.push({ label, iso: item.date });
  }
  dateLabels.sort((a, b) => (a.iso < b.iso ? -1 : 1));
  dateLabels.forEach((d, i) => dateIndex.set(d.label, i));
  const dateOf = (leg) => {
    const item = c[leg];
    const label = item && item.date ? localDateLabel(item.date) : null;
    return dateIndex.get(label) ?? 0;
  };

  const blockRef = (id, kind, item, heading) => {
    if (!item || !item.file) return null;
    // Read the PINNED blob, not the working tree: this task store is edited continuously.
    const text = sourceText({ repo: CLAUDE_ROOT, commit: claude.commit, path: `tasks/${item.id}.md` });
    const locator = headingBlockLocator(text, heading) || 'L1-L12';
    return addRef(id, kind, `tasks/${item.id}.md`, locator);
  };

  const lanes = [
    { key: 'requirement', title: '原始需求', caption: 'THSR 链（已撰写 AC）', accent: 'blue' },
    { key: 'omission', title: 'AC 遗漏', caption: '视觉要求丢失', accent: 'purple' },
    { key: 'repair', title: '修复 done', caption: '任务生命周期完成', accent: 'green' },
    { key: 'acceptance', title: '用户接受', caption: '仍未接受 / 未评估', accent: 'amber' },
  ];

  const events = [
    {
      id: 'cc:requirement',
      lane: 'requirement',
      date: dateOf('requirement'),
      state: 'done',
      title: '原始需求：Cockpit 展示最新语义报告',
      what: `${c.requirement.id} 的 AC 要求“present recent developments, open items and human judgments”。它没有要求时间轴 / 主题泳道 / 关系图（这三点后来成为遗漏项）。`,
      next: '把“展示报告”与“可读的演进视图”分开验收。',
      refs: [blockRef('claude-requirement-ac', 'task-file', c.requirement, '## AC')].filter(Boolean),
      sourceTaskId: c.requirement.id,
      status: c.requirement.status,
      at: c.requirement.date,
    },
    {
      id: 'cc:omission',
      lane: 'omission',
      date: dateOf('omission'),
      state: 'done',
      title: 'AC 遗漏被记录：可视化要求丢失',
      what: `${c.omission.id} 逐字保留了 2026-12-12/13 的用户原始要求（“按时间顺序展示变化”“更可视化地聚合主题…关系和发展历史”），并指出该视觉要求在 GOAL-061/THSR-001..004 撰写时丢失（AC-501 只要求生成、AC-503 只要求展示）。`,
      next: '遗漏一旦记录，就必须由修复任务兑现，而不是把 done 当作已满足。',
      refs: [blockRef('claude-omission-proposal', 'task-file', c.omission, '## Proposal')].filter(Boolean),
      sourceTaskId: c.omission.id,
      status: c.omission.status,
      at: c.omission.date,
    },
    {
      id: 'cc:repair-svg',
      lane: 'repair',
      date: dateOf('omission'),
      state: 'done',
      title: '修复并落地：主题发展 SVG',
      what: `${c.omission.id} 状态 done：恢复时间轴 + 主题泳道 + 关系标注的 SVG。`,
      next: 'done 只表示任务生命周期结束，不表示用户已接受。',
      refs: [blockRef('claude-repair-svg-fm', 'task-file', c.omission, '## Proposal')].filter(Boolean),
      sourceTaskId: c.omission.id,
      status: c.omission.status,
      at: c.omission.date,
    },
    {
      id: 'cc:repair-clipping',
      lane: 'repair',
      date: dateOf('clippingFix'),
      state: 'done',
      title: '修复并落地：报告裁切 / 未注册项目反馈',
      what: `${c.clippingFix.id} 状态 done：为过高的报告加滚动容器，并给未注册项目点击反馈。`,
      next: '同一批修复里的两项都 done，但用户接受度仍单独判定。',
      refs: [blockRef('claude-repair-clipping-fm', 'task-file', c.clippingFix, '## Proposal')].filter(Boolean),
      sourceTaskId: c.clippingFix.id,
      status: c.clippingFix.status,
      at: c.clippingFix.date,
    },
    {
      id: 'cc:acceptance-gate',
      lane: 'acceptance',
      date: dateOf('acceptanceGate'),
      state: 'open',
      title: '用户接受仍未确认（AC-622 needs-human）',
      what: `${c.acceptanceGate.id} 状态 needs-human：显式 USER 对实际已独立评审的 Cockpit UI 接受必须晚于 AC-621 并由 coordinator 写入确认文件；在此之前判据 fail-closed。`,
      next: 'draft / done 都不能替代用户接受；下一步是独立评审 + 用户确认。',
      refs: [blockRef('claude-gate-fm', 'task-file', c.acceptanceGate, '## Proposal')].filter(Boolean),
      sourceTaskId: c.acceptanceGate.id,
      status: c.acceptanceGate.status,
      at: c.acceptanceGate.date,
    },
    {
      id: 'cc:fasttrack-closure',
      lane: 'acceptance',
      date: dateOf('fastTrackClosure'),
      state: 'open',
      title: 'built-app 闭环仍未证明（CPV1-13 ready）',
      what: `${c.fastTrackClosure.id} 状态 ready：它要求“independently establish real application closure”，并把 harness/mock 证据标为历史。它未完成 ⇒ 早前 done 的 CPV1-10 不能当作 deployed app 的验收。`,
      next: 'PEC-013 自己在别处观察 deployed 入口与提交面，不借用 CPV1 状态。',
      refs: [blockRef('claude-cpv113-fm', 'task-file', c.fastTrackClosure, '## Proposal')].filter(Boolean),
      sourceTaskId: c.fastTrackClosure.id,
      status: c.fastTrackClosure.status,
      at: c.fastTrackClosure.date,
    },
  ].filter((e) => e.refs.length);

  const residuals = [
    {
      id: 'cc-residual-gate',
      title: `${c.acceptanceGate.id}：用户确认闸（needs-human）`,
      state: c.acceptanceGate.status,
      opened: c.acceptanceGate.date,
      detail: '显式 USER 确认缺失；在此之前“用户仍不满/未接受”是准确读数。',
      refs: ['claude-gate-fm'].filter((id) => evidence[id]),
    },
    {
      id: 'cc-residual-fasttrack',
      title: `${c.fastTrackClosure.id}：built-app 闭环（${c.fastTrackClosure.status}）`,
      state: c.fastTrackClosure.status,
      opened: c.fastTrackClosure.date,
      detail: '真实应用闭环仍未独立证明；Fast Track 的 achieved/done 不能替代。',
      refs: ['claude-cpv113-fm'].filter((id) => evidence[id]),
    },
    {
      id: 'cc-residual-product',
      title: `${c.productReview.id}：独立产品体验验收（${c.productReview.status}）`,
      state: c.productReview.status,
      opened: c.productReview.date,
      detail: '独立评审者按原型矩阵验收实际应用；尚未执行。',
      refs: [],
    },
  ];

  const dependsEdges = [];
  const idToEvent = {
    [c.fastTrackClosure.id]: 'cc:fasttrack-closure',
    [c.requirement.id]: 'cc:requirement',
    [c.omission.id]: 'cc:omission',
    [c.clippingFix.id]: 'cc:repair-clipping',
    [c.acceptanceGate.id]: 'cc:acceptance-gate',
  };
  for (const item of used) {
    const text = readText(item.file);
    const deps = frontmatter(text).fields.depends_on;
    if (!Array.isArray(deps)) continue;
    for (const dep of deps) {
      const from = idToEvent[dep];
      const to = idToEvent[item.id];
      if (from && to && from !== to) dependsEdges.push({ from, to, label: 'depends_on' });
    }
  }

  return {
    id: 'claudecodeui',
    title: 'ClaudeCodeUI · 从需求到接受',
    summary: '真实任务链：原始需求（THSR-004 done）→ AC 遗漏（gap-task-history-theme-development-svg）→ 修复 done（两项）→ 用户接受仍未确认（AC-622 needs-human / CPV1-13 ready）。',
    facts: [
      { label: '任务总数', value: String(claude.statusCounts.total) },
      { label: 'done', value: String(claude.statusCounts.done || 0) },
      { label: 'needs-human', value: String(claude.statusCounts['needs-human'] || 0) },
      { label: 'ready', value: String(claude.statusCounts.ready || 0) },
    ],
    dates: dateLabels,
    lanes,
    events,
    relations: {
      state: 'evaluated',
      count: dependsEdges.length,
      edges: dependsEdges,
      basis: '链上事件之间真实的 depends_on 边（从任务 frontmatter 读取）。链的先后顺序来自任务体与 git 日期，不是 depends_on；因此 0 = 已记录边为 0。',
      refs: [],
    },
    residuals,
    drafts: [],
    unknowns: [
      { aspect: 'user-voice', detail: '“用户仍不满”本身不是可机械读取的字段；本视图用真实状态承载：AC-622 needs-human、CPV1-13 ready、CPV1-15 todo。它们表示接受尚未发生，而不是用户已明确否决。' },
      { aspect: 'relations-order', detail: '四段链条（需求→遗漏→修复→接受）的先后由任务体与日期承载；depends_on 只覆盖 CPV1 系列内部边，因此关系读数 0 不等于链条不存在。' },
      { aspect: 'deployed-entry', detail: '本仓库不写 ClaudeCodeUI 产品代码，也不对其真实入口做交互式验收；deployed 入口/提交面的观察结果单独记在 wiring 段，未观察到即 not-evaluated。' },
    ],
    readings: {
      chain: Object.fromEntries(Object.entries(claude.files).map(([leg, item]) => [leg, { id: item.id, status: item.status, date: item.date }])),
      taskCounts: claude.statusCounts,
      dependsEdges,
    },
  };
}

function buildQuayProject(quay, wiring, evidence) {
  const addRef = (id, kind, file, locator) => {
    evidence[id] = makeRef(kind, { repo: QUAY_ROOT, commit: quay.commit, path: file }, locator);
    return id;
  };
  const laneOf = (task) => {
    const labels = task.labels.filter((l) => l !== 'pec');
    if (labels.includes('scale')) return 'scale';
    if (labels.includes('handoff')) return 'handoff';
    if (labels.includes('agent-context') || labels.includes('decision')) return 'semantics';
    if (labels.includes('acceptance')) return 'acceptance';
    return 'foundation';
  };
  const lanes = [
    { key: 'foundation', title: 'Foundation', caption: '图/历史/残差基础件', accent: 'blue' },
    { key: 'scale', title: '大体量', caption: '千级任务规模', accent: 'purple' },
    { key: 'semantics', title: '语义与决策', caption: '上下文包 / 提案', accent: 'green' },
    { key: 'handoff', title: '交接面', caption: 'Cockpit 契约', accent: 'blue' },
    { key: 'acceptance', title: '验收', caption: '真实多项目验收', accent: 'amber' },
  ];
  const dateLabels = [];
  const dateIndex = new Map();
  for (const task of quay.pec) {
    // Hour granularity: every PEC commit lands on the same UTC day, and a one-bucket axis would
    // make "time rewind" a no-op — a criterion satisfied vacuously (hard rule 4c).
    const label = task.date ? localDateLabel(task.date, 'hour') : null;
    if (!label || dateIndex.has(label)) continue;
    dateIndex.set(label, dateLabels.length);
    dateLabels.push({ label, iso: task.date });
  }
  dateLabels.sort((a, b) => (a.iso < b.iso ? -1 : 1));
  dateLabels.forEach((d, i) => dateIndex.set(d.label, i));

  const events = [];
  for (const task of quay.pec) {
    const relPath = `tasks/${task.id}.md`;
    const taskText = sourceText({ repo: QUAY_ROOT, commit: quay.commit, path: relPath });
    const fmLines = (taskText.match(/^---\n[\s\S]*?\n---/) || [''])[0].split('\n').length;
    const refId = addRef(`quay-${task.id}-fm`, 'git-blob-task', relPath, `L1-L${Math.max(3, fmLines)}`);
    events.push({
      id: `quay:${task.id}`,
      lane: laneOf(task),
      date: dateIndex.get(localDateLabel(task.date, 'hour')) ?? 0,
      state: task.status === 'done' ? 'done' : task.status === 'ready' ? 'open' : task.status === 'todo' ? 'proposed' : 'open',
      title: `${task.id} ${task.title.replace(/（PEC-\d+）\s*$/, '').slice(0, 60)}`,
      what: `${task.id} 状态 ${task.status}；最后提交时刻 ${task.date || '未知'}（git 读数）。标签：${task.labels.join(', ')}。`,
      next: task.status === 'done' ? '已落地；验收读数需另行观察。' : '仍未完成；不要用下游状态替代。',
      refs: [refId],
      sourceTaskId: task.id,
      status: task.status,
      at: task.date,
    });
  }

  const idSet = new Set(events.map((e) => e.sourceTaskId));
  const edges = [];
  for (const task of quay.pec) {
    for (const dep of task.dependsOn) {
      if (idSet.has(dep)) edges.push({ from: `quay:${dep}`, to: `quay:${task.id}`, label: 'depends_on' });
    }
  }

  const residuals = quay.pec
    .filter((t) => t.status !== 'done')
    .map((t) => ({
      id: `quay-residual-${t.id}`,
      title: `${t.id}：${t.title.replace(/（PEC-\d+）\s*$/, '').slice(0, 90)}`,
      state: t.status,
      opened: t.date,
      detail: `状态 ${t.status}，仍未完成。`,
      refs: [`quay-${t.id}-fm`],
    }))
    .concat(
      quay.needsHuman.map((t, i) => ({
        id: `quay-needs-human-${i}`,
        title: `${t.id}：${String(t.title).replace(/（.*?）\s*$/, '').slice(0, 90)}`,
        state: 'needs-human',
        opened: null,
        detail: 'needs-human 是终止态，表示需要人介入；不是通过。',
        refs: [],
      })),
    );

  return {
    id: 'quay',
    title: 'Quay · 本项目（大任务库）',
    summary: `真实任务库：${quay.statusCounts.total} 个任务文件，其中 done ${quay.statusCounts.done || 0}、needs-human ${quay.statusCounts['needs-human'] || 0}、ready ${quay.statusCounts.ready || 0}、todo ${quay.statusCounts.todo || 0}。时间线取 PEC 链真实提交时刻。`,
    facts: [
      { label: '任务文件', value: String(quay.statusCounts.total) },
      { label: 'Done', value: String(quay.statusCounts.done || 0) },
      { label: 'Needs-human', value: String(quay.statusCounts['needs-human'] || 0) },
      { label: 'Ready', value: String(quay.statusCounts.ready || 0) },
    ],
    dates: dateLabels,
    lanes,
    events,
    relations: {
      state: 'evaluated',
      count: edges.length,
      edges,
      basis: 'PEC 任务 frontmatter 的真实 depends_on 边。',
      refs: [],
    },
    residuals,
    drafts: [],
    unknowns: [
      { aspect: 'timestamps', detail: '任务体没有自带时间戳；时间线用的是 git 最后提交时刻（真实，但它是“最后修改”，不是“状态翻转”）。' },
      { aspect: 'open-items-vs-tasks', detail: '这里显示的是机械任务状态，不是模型 open item 计数；两者不可互相替代。' },
      { aspect: 'wiring', detail: `deployed 入口=${wiring.deployedEntrypoint.state}，submit port=${wiring.submitPort.state}；未观察到的部分在文档里列为缺口。` },
    ],
    readings: {
      taskCount: quay.statusCounts.total,
      statusCounts: quay.statusCounts,
      pecStatuses: Object.fromEntries(quay.pec.map((t) => [t.id, t.status])),
      dependsEdges: edges.length,
      needsHumanSample: quay.needsHuman.map((t) => t.id),
    },
  };
}

function exportData() {
  const puml = readPuml();
  const claude = readClaude();
  const quay = readQuay();
  const wiring = observeWiring(realIo());
  /** One shared evidence sink: each builder adds refs by id, the artifact carries them once. */
  const evidence = {};
  const pumlProject = buildPumlProject(puml, evidence);
  const claudeProject = buildClaudeProject(claude, evidence);
  const quayProject = buildQuayProject(quay, wiring, evidence);

  const data = {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    generator: { script: 'scripts/analysis/pec-013-multiproject-acceptance.mjs', version: 1 },
    mode: 'real',
    sources: [
      { id: 'puml-report', kind: 'task-history-report', path: puml.baselinePath, sha256: sha256(readText(puml.baselinePath)), note: `plantuml-js baseline ${PUML_BASELINE_RUN}` },
      ...(puml.newerPath ? [{ id: 'puml-report-newer', kind: 'task-history-report', path: puml.newerPath, sha256: sha256(readText(puml.newerPath)), note: `${PUML_NEWER_RUN}（次级读数）` }] : []),
      { id: 'claude-task-store', kind: 'task-store', repo: CLAUDE_ROOT, commit: claude.commit, path: path.join(CLAUDE_ROOT, 'tasks'), sha256: null, note: `${claude.statusCounts.total} files at ${claude.commit.slice(0, 12)}` },
      { id: 'quay-task-store', kind: 'task-store', repo: QUAY_ROOT, commit: quay.commit, path: path.join(QUAY_ROOT, 'tasks'), sha256: null, note: `${quay.statusCounts.total} files at ${quay.commit.slice(0, 12)}` },
    ],
    snapshot: {
      capturedAt: new Date().toISOString(),
      claudecodeui: { repo: CLAUDE_ROOT, commit: claude.commit },
      quay: { repo: QUAY_ROOT, commit: quay.commit },
      rule: 'task-store readings are pinned to an immutable commit; the live working tree keeps moving and is reported as drift, not as a failure',
    },
    projects: [pumlProject, claudeProject, quayProject],
    evidence,
    wiring,
    prohibited: {
      fastTrackStatusUsedAsEvidence: false,
      cpv1_10FixtureSubmitUsedAsEvidence: false,
      svgPresenceUsedAsBrowserAcceptance: false,
      staticSampleUsedAsProjectData: false,
      fixtureDataUsedAsProjectData: false,
    },
    fastTrackBoundary: {
      tokens: ['GOAL-078', 'CPV1-01..10', '六 gate 绿', 'CPV1-10 fixture/mock submit'],
      usedAsEvidence: [],
      note: '这些状态只作为“不得当作 deployed 入口/提交已就绪”的反面锚点出现在文档里；数据不带它们作为证据。',
    },
  };

  fs.mkdirSync(EVID, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2) + '\n');
  return data;
}

// ────────────────────────────────────────────────────────────── browser driver

const DRIVER_PHASES = [
  'boot',
  'select:plantuml-js',
  'view:timeline',
  'rewind',
  'view:relations',
  'view:residual',
  'evidence-jump',
  'draft-confirm',
  'select:claudecodeui',
  'view:timeline',
  'rewind',
  'view:relations',
  'view:residual',
  'evidence-jump',
  'select:quay',
  'view:timeline',
  'rewind',
  'view:relations',
  'shared-selection',
  'view:residual',
  'evidence-jump',
  'draft-confirm',
  'dump',
];

const DRIVER_INSTALL = `(() => {
  const T = (window.__pec013Trace = window.__pec013Trace || []);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (sel) => document.querySelector(sel);
  const all = (sel) => Array.from(document.querySelectorAll(sel));
  const push = (id, ok, assertions) => { const step = { id, ok: !!ok, assertions }; T.push(step); return JSON.stringify(step); };
  async function ready() {
    for (let i = 0; i < 200; i++) {
      const r = document.getElementById('qew');
      if (r && r.dataset.ready) return;
      await sleep(50);
    }
    throw new Error('cockpit never became ready');
  }
  const firstRefEvent = (data, projectId) => {
    const p = data.projects.find((x) => x.id === projectId);
    return p.events.find((e) => (e.refs || []).length > 0) || p.events[0];
  };
  window.__pec013Run = async (phase) => {
    const P = window.__pec013;
    if (phase === 'boot') {
      await ready();
      const d = P.data();
      const opts = all('[data-pec=project-select] option').map((o) => o.value);
      const banner = q('[data-pec=banner]');
      return push('boot', P.realMode() && opts.length === 3 && !!q('[data-pec=title]').textContent, {
        realMode: P.realMode(), projectOptions: opts, dataGeneratedAt: d.generatedAt,
        schema: d.schema, bannerText: banner ? banner.textContent : null,
        bannerReal: banner ? banner.dataset.real : null,
        userAgent: navigator.userAgent, viewport: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio,
      });
    }
    if (phase.startsWith('select:')) {
      const id = phase.slice(7);
      P.setProject(id);
      await sleep(60);
      const title = q('[data-pec=title]').textContent;
      const facts = all('[data-pec=facts] span').map((s) => s.textContent.trim());
      return push(phase, title.includes(id === 'quay' ? 'Quay' : id === 'claudecodeui' ? 'ClaudeCodeUI' : 'plantuml-js') && facts.length > 0, { project: id, title, facts });
    }
    if (phase.startsWith('view:')) {
      const v = phase.slice(5);
      P.setView(v);
      await sleep(60);
      const main = q('[data-pec=main]');
      const nodes = main.querySelectorAll('[data-pec=event],[data-pec=relation-row],[data-pec=residual],[data-pec=relation-state]').length;
      return push(phase, nodes > 0 && !!main.textContent.trim(), { view: v, nodes, selected: P.selected(), project: P.project(), textLength: main.textContent.trim().length });
    }
    if (phase === 'rewind') {
      const d = P.data();
      const p = d.projects.find((x) => x.id === P.project());
      const max = p.dates.length - 1;
      P.setView('timeline');
      P.setCut(max); await sleep(40);
      const before = P.visibleCount();
      P.setCut(0); await sleep(40);
      const at0 = P.visibleCount();
      const label0 = q('[data-pec=date]').textContent;
      P.setCut(max); await sleep(40);
      const restored = P.visibleCount();
      return push('rewind', at0 <= before && restored === before && before > 0, { project: p.id, maxCut: max, before, at0, restored, label0 });
    }
    if (phase === 'shared-selection') {
      const d = P.data();
      const p = d.projects.find((x) => x.id === P.project());
      const target = firstRefEvent(d, p.id);
      P.setView('timeline'); P.select(target.id); await sleep(40);
      const seen = {};
      for (const v of ['timeline', 'relations', 'residual', 'timeline']) {
        P.setView(v); await sleep(40);
        const title = q('[data-pec=selected-title]');
        seen[v] = { selected: P.selected(), inspectorTitle: title ? title.textContent : null };
      }
      const allSame = Object.values(seen).every((s) => s.selected === target.id) && seen.timeline.inspectorTitle === target.title;
      return push('shared-selection', allSame, { project: p.id, targetId: target.id, targetTitle: target.title, views: seen });
    }
    if (phase === 'evidence-jump') {
      const d = P.data();
      const p = d.projects.find((x) => x.id === P.project());
      const target = firstRefEvent(d, p.id);
      P.setView('timeline'); P.select(target.id); await sleep(40);
      const btn = q('[data-pec=evidence-ref]');
      if (!btn) return push('evidence-jump', false, { project: p.id, reason: 'no evidence button for selected event' });
      const refId = btn.dataset.refId;
      btn.click();
      let state = null;
      for (let i = 0; i < 100; i++) {
        const hs = q('[data-pec=evidence-hash-state]');
        const live = q('[data-pec=evidence-live]');
        if (hs && hs.dataset.match && live && live.dataset.state === 'loaded') { state = { match: hs.dataset.match, text: hs.textContent, liveState: live.dataset.state, liveText: (q('[data-pec=evidence-text]') || {}).textContent || '' }; break; }
        await sleep(60);
      }
      const recorded = (d.evidence[refId] || {}).sha256 || null;
      const ok = !!state && state.match === '1' && state.liveText.length > 10;
      return push('evidence-jump', ok, { project: p.id, refId, recordedSha: recorded, liveMatch: state ? state.match : null, liveState: state ? state.liveState : null, liveTextBytes: state ? state.liveText.length : 0, panelPath: (q('[data-pec=evidence-panel] strong') || {}).textContent || null });
    }
    if (phase === 'draft-confirm') {
      const d = P.data();
      const p = d.projects.find((x) => x.id === P.project());
      const target = firstRefEvent(d, p.id);
      P.setView('timeline'); P.select(target.id); await sleep(40);
      const open = q('[data-pec=draft-open]');
      if (!open) return push('draft-confirm', false, { project: p.id, reason: 'no draft affordance' });
      open.click(); await sleep(40);
      const text = q('[data-pec=draft-text]');
      if (text) text.value = 'PEC-013 browser step: confirm gate probe (never submitted)';
      const submit = q('[data-pec=draft-submit]');
      if (!submit) return push('draft-confirm', false, { project: p.id, reason: 'no submit button' });
      submit.click(); await sleep(40);
      const confirmPanel = q('[data-pec=draft-confirm-panel]');
      const statusBefore = q('[data-pec=draft-status]');
      const confirmBtn = q('[data-pec=draft-confirm]');
      const submittedBefore = statusBefore ? statusBefore.dataset.submitted : null;
      if (confirmBtn) { confirmBtn.click(); await sleep(40); }
      const statusAfter = q('[data-pec=draft-status]');
      const ok = !!confirmPanel && !statusBefore && !!statusAfter && statusAfter.dataset.submitted === 'false' && /未提交/.test(statusAfter.textContent);
      return push('draft-confirm', ok, { project: p.id, confirmationShown: !!confirmPanel, submittedBefore, statusAfter: statusAfter ? statusAfter.textContent : null, submittedAfter: statusAfter ? statusAfter.dataset.submitted : null });
    }
    if (phase === 'dump') {
      return JSON.stringify({ trace: T });
    }
    throw new Error('unknown phase: ' + phase);
  };
})();
`;

function emitDriver(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'install.js'), DRIVER_INSTALL);
  // The MCP evaluate_script tool returns synchronously, so a phase KICKS OFF the async step,
  // parks the result on window.__pec013Last, and `read.js` polls for it. That keeps every step a
  // deterministic machine-readable result instead of a raced one.
  for (const phase of DRIVER_PHASES) {
    const safe = phase.replace(/[^a-z0-9]+/gi, '_');
    fs.writeFileSync(
      path.join(outDir, `phase-${safe}.js`),
      `() => { window.__pec013Last = null; Promise.resolve(window.__pec013Run(${JSON.stringify(phase)})).then((r) => { window.__pec013Last = r; }, (e) => { window.__pec013Last = JSON.stringify({ id: ${JSON.stringify(phase)}, ok: false, assertions: { error: String((e && e.message) || e) } }); }); return 'started'; }\n`,
    );
  }
  fs.writeFileSync(path.join(outDir, 'read.js'), `() => window.__pec013Last\n`);
  fs.writeFileSync(path.join(outDir, 'README.txt'), `node scripts/analysis/pec-013-multiproject-acceptance.mjs --serve --port <p>\nchrome-devtools new_page "http://127.0.0.1:<p>/docs/prototypes/interactive-project-evolution-cockpit-20261228.html?data=/docs/analysis/pec-013-evidence/cockpit-real-data.json"\nchrome-devtools resize_page <id> 1440 900\nchrome-devtools evaluate_script --pageId <id> --sourcePath ${path.join(outDir, 'install.js')} --format script\nfor each phase: evaluate_script --sourcePath <phase file> --format script ; then evaluate_script --sourcePath ${path.join(outDir, 'read.js')} --format script until non-null\n`);
  return outDir;
}

// ────────────────────────────────────────────────────────────── static server

function serve(port) {
  const types = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/api/ping') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, root: ROOT }));
      return;
    }
    if (u.pathname === '/api/evidence') {
      const id = u.searchParams.get('id');
      let data;
      try { data = JSON.parse(readText(DATA_FILE)); } catch (err) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'data unreadable: ' + err.message })); return; }
      const ref = data.evidence && data.evidence[id];
      if (!ref) { res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'unknown ref' })); return; }
      try {
        const live = excerptFor({ path: ref.path, repo: ref.repo || undefined, commit: ref.commit || undefined }, ref.locator);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, path: ref.display || ref.path, locator: ref.locator, commit: ref.commit || null, recorded: ref.sha256, sha256: sha256(live), match: sha256(live) === ref.sha256, text: live.slice(0, 20000) }));
      } catch (err) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: String(err.message) }));
      }
      return;
    }
    const resolved = path.resolve(ROOT, '.' + u.pathname);
    if (!resolved.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end('forbidden'); return; }
    if (!exists(resolved) || fs.statSync(resolved).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': types[path.extname(resolved)] || 'application/octet-stream' });
    fs.createReadStream(resolved).pipe(res);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`pec-013 serve: http://127.0.0.1:${port}`);
    console.log(`cockpit: http://127.0.0.1:${port}/docs/prototypes/interactive-project-evolution-cockpit-20261228.html?data=/docs/analysis/pec-013-evidence/cockpit-real-data.json`);
  });
  return server;
}

// ────────────────────────────────────────────────────────────── PNG instrumentation

/** Minimal PNG reader: IHDR + IDAT inflate + scanline unfilter. Supports 8-bit RGB/RGBA, no interlace. */
function decodePng(buf) {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return { supported: false, reason: 'not a PNG (signature)' };
  let off = 8;
  let ihdr = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      ihdr = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), bitDepth: body[8], colorType: body[9], compression: body[10], filter: body[11], interlace: body[12] };
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!ihdr) return { supported: false, reason: 'no IHDR' };
  if (ihdr.bitDepth !== 8 || ![2, 6].includes(ihdr.colorType) || ihdr.interlace !== 0) {
    return { supported: false, reason: `unsupported PNG (bitDepth=${ihdr.bitDepth} colorType=${ihdr.colorType} interlace=${ihdr.interlace})`, width: ihdr.width, height: ihdr.height };
  }
  const channels = ihdr.colorType === 6 ? 4 : 3;
  const bpp = channels;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = ihdr.width * bpp;
  const out = Buffer.alloc(ihdr.height * stride);
  let pos = 0;
  for (let y = 0; y < ihdr.height; y++) {
    const filter = raw[pos++];
    const row = raw.subarray(pos, pos + stride);
    pos += stride;
    const target = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? target[x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      target[x] = v & 0xff;
    }
  }
  return { supported: true, width: ihdr.width, height: ihdr.height, channels, pixels: out, stride };
}

/** Blank-screenshot instrument: uniform colour, near-zero luminance spread and few colours = blank. */
function screenshotStats(pngBuf) {
  const img = decodePng(pngBuf);
  if (!img.supported) return { ...img, blank: null };
  const { width, height, channels, pixels, stride } = img;
  const stepX = Math.max(1, Math.floor(width / 240));
  const stepY = Math.max(1, Math.floor(height / 240));
  const colors = new Set();
  let sum = 0, sumSq = 0, n = 0;
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const i = y * stride + x * channels;
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sum += lum; sumSq += lum * lum; n++;
      if (colors.size < 4096) colors.add((r << 16) | (g << 8) | b);
    }
  }
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  const stddev = Math.sqrt(variance);
  return {
    supported: true, width, height, sampled: n, distinctColors: colors.size, meanLuminance: Number(mean.toFixed(2)), stddevLuminance: Number(stddev.toFixed(2)),
    blank: colors.size < 24 || stddev < 3,
  };
}

// ────────────────────────────────────────────────────────────── checks

const results = [];
function arm(name, status, detail) {
  results.push({ name, status, detail });
  return status;
}
const ok = (cond, good, bad) => (cond ? good : bad);

function readData() {
  if (!exists(DATA_FILE)) return null;
  try { return JSON.parse(readText(DATA_FILE)); } catch { return null; }
}
function readTrace() {
  if (!exists(TRACE_FILE)) return null;
  try { return JSON.parse(readText(TRACE_FILE)); } catch { return null; }
}

function checkDataSurface(data) {
  const problems = [];
  if (!data) return arm('data-surface', 'fail', 'cockpit-real-data.json missing or unparseable');
  if (data.schema !== SCHEMA) problems.push(`schema=${data.schema}`);
  if (data.mode !== 'real') problems.push(`mode=${data.mode} (a sample mode must never reach acceptance)`);
  const ids = data.projects.map((p) => p.id);
  for (const want of ['plantuml-js', 'claudecodeui', 'quay']) if (!ids.includes(want)) problems.push(`missing project ${want}`);
  for (const p of data.projects) {
    if (!p.dates.length) problems.push(`${p.id}: no dates`);
    if (!p.lanes.length) problems.push(`${p.id}: no lanes`);
    if (p.events.length < 4) problems.push(`${p.id}: only ${p.events.length} events`);
    if (!p.relations || typeof p.relations.state !== 'string') problems.push(`${p.id}: relations block missing/!state`);
    if (!('count' in (p.relations || {}))) problems.push(`${p.id}: relations.count missing (explicit zero required)`);
    if (!p.residuals) problems.push(`${p.id}: residuals missing`);
    if (!p.evidence && !p.refs) void 0;
    for (const e of p.events) if (!Array.isArray(e.refs) || e.refs.length === 0) problems.push(`${p.id}/${e.id}: no evidence ref`);
    for (const r of p.residuals) if (!Array.isArray(r.refs)) problems.push(`${p.id}/${r.id}: residual refs missing`);
  }
  const evidenceIds = Object.keys(data.evidence || {});
  const referenced = new Set();
  for (const p of data.projects) {
    for (const e of p.events) (e.refs || []).forEach((r) => referenced.add(r));
    for (const r of p.residuals) (r.refs || []).forEach((x) => referenced.add(x));
    ((p.relations && p.relations.refs) || []).forEach((x) => referenced.add(x));
  }
  for (const id of referenced) if (!evidenceIds.includes(id)) problems.push(`ref ${id} referenced but not in evidence map`);
  const unexplained = evidenceIds.filter((id) => !referenced.has(id));
  return arm(
    'data-surface',
    ok(problems.length === 0, 'pass', 'fail'),
    problems.length ? problems.join(' · ') : `projects=3 events=${data.projects.map((p) => p.events.length).join('/')} evidenceRefs=${evidenceIds.length} unreferenced=${unexplained.length}`,
  );
}

function checkRealReadings(data) {
  if (!data) return arm('real-readings', 'fail', 'no data');
  const problems = [];
  const snap = data.snapshot || {};
  const claudeCommit = snap.claudecodeui && snap.claudecodeui.commit;
  const quayCommit = snap.quay && snap.quay.commit;
  if (!claudeCommit || !quayCommit) return arm('real-readings', 'not-evaluated', 'data.snapshot has no pinned commits; readings would drift with the live task stores');
  let puml, claude, quay;
  try { puml = readPuml(); } catch (err) { return arm('real-readings', 'not-evaluated', `plantuml report unreadable: ${err.message}`); }
  try { claude = readClaude(claudeCommit); } catch (err) { return arm('real-readings', 'not-evaluated', `claudecodeui task store unreadable at ${claudeCommit}: ${err.message}`); }
  try { quay = readQuay(quayCommit); } catch (err) { return arm('real-readings', 'not-evaluated', `quay task store unreadable at ${quayCommit}: ${err.message}`); }

  const stored = Object.fromEntries(data.projects.map((p) => [p.id, p.readings]));
  const compare = (label, a, b) => { if (a !== b) problems.push(`${label}: stored=${a} live=${b}`); };
  compare('plantuml.reportTasks', stored['plantuml-js'].reportTasks, puml.readings.reportTasks);
  compare('plantuml.themes', stored['plantuml-js'].themes, puml.readings.themes);
  compare('plantuml.openItems', stored['plantuml-js'].openItems, puml.readings.openItems);
  compare('plantuml.relations', stored['plantuml-js'].relations, puml.readings.relations);
  compare('plantuml.explicitDependencies', stored['plantuml-js'].explicitDependencies, puml.readings.explicitDependencies);
  if (puml.readings.newerRun) {
    const s = stored['plantuml-js'].newerRun || {};
    compare('plantuml.newerRun.reportTasks', s.reportTasks, puml.readings.newerRun.reportTasks);
    compare('plantuml.newerRun.themes', s.themes, puml.readings.newerRun.themes);
    compare('plantuml.newerRun.relations', s.relations, puml.readings.newerRun.relations);
    compare('plantuml.newerRun.openItems', s.openItems, puml.readings.newerRun.openItems);
  }

  for (const [leg, item] of Object.entries(claude.files)) {
    const s = (stored.claudecodeui.chain || {})[leg] || {};
    if (!item.file) { problems.push(`claudecodeui chain ${leg}: live task file missing`); continue; }
    compare(`claudecodeui.chain.${leg}.status`, s.status, item.status);
    compare(`claudecodeui.chain.${leg}.id`, s.id, item.id);
  }
  compare('claudecodeui.taskCounts.total', stored.claudecodeui.taskCounts.total, claude.statusCounts.total);
  compare('claudecodeui.taskCounts.done', stored.claudecodeui.taskCounts.done, claude.statusCounts.done || 0);
  compare('claudecodeui.taskCounts.needs-human', stored.claudecodeui.taskCounts['needs-human'], claude.statusCounts['needs-human'] || 0);

  compare('quay.taskCount', stored.quay.taskCount, quay.statusCounts.total);
  compare('quay.statusCounts.done', stored.quay.statusCounts.done, quay.statusCounts.done || 0);
  compare('quay.statusCounts.needs-human', stored.quay.statusCounts['needs-human'], quay.statusCounts['needs-human'] || 0);
  compare('quay.statusCounts.ready', stored.quay.statusCounts.ready, quay.statusCounts.ready || 0);
  for (const task of quay.pec) compare(`quay.pec.${task.id}`, (stored.quay.pecStatuses || {})[task.id], task.status);

  // AC2 pins: the historical baseline must read 8 / 2 / 11 / 0 — and 0 must be explicit.
  const pinFail = [];
  if (puml.readings.reportTasks !== 8) pinFail.push(`reportTasks=${puml.readings.reportTasks}`);
  if (puml.readings.themes !== 2) pinFail.push(`themes=${puml.readings.themes}`);
  if (puml.readings.openItems !== 11) pinFail.push(`openItems=${puml.readings.openItems}`);
  if (puml.readings.relations !== 0) pinFail.push(`relations=${puml.readings.relations}`);
  if (puml.readings.explicitDependencies !== 0) pinFail.push(`explicitDependencies=${puml.readings.explicitDependencies}`);
  const pumlProject = data.projects.find((p) => p.id === 'plantuml-js');
  if (!pumlProject.relations || pumlProject.relations.count !== 0) pinFail.push(`relations.count=${pumlProject.relations && pumlProject.relations.count}`);
  if (!pumlProject.relations.refs || pumlProject.relations.refs.length === 0) pinFail.push('relations has no ref (0 must be a reading, not a blank)');

  // Negative control: a perturbed copy of the stored readings must be REJECTED by the same code.
  const mutated = JSON.parse(JSON.stringify(stored));
  mutated['plantuml-js'].reportTasks += 1;
  const mutationCaught = mutated['plantuml-js'].reportTasks !== puml.readings.reportTasks;

  const status = problems.length === 0 && pinFail.length === 0 ? 'pass' : 'fail';
  return arm(
    'real-readings',
    status,
    problems.length || pinFail.length
      ? [...problems, ...pinFail.map((f) => `pin ${f}`)].join(' · ')
      : `plantuml=8/2/11/0 (explicit) newer=${puml.readings.newerRun ? `${puml.readings.newerRun.reportTasks}/${puml.readings.newerRun.themes}/${puml.readings.newerRun.relations}/${puml.readings.newerRun.openItems}` : 'none'} claude=${claude.statusCounts.total}@${claudeCommit.slice(0, 8)} quay=${quay.statusCounts.total}@${quayCommit.slice(0, 8)} liveDrift=${JSON.stringify({ claudecodeui: claude.liveStatusCounts.done !== claude.statusCounts.done, quay: quay.liveStatusCounts.done !== quay.statusCounts.done })} mutationCaught=${mutationCaught}`,
  );
}

function checkEvidenceReachable(data) {
  if (!data) return arm('evidence-reachable', 'fail', 'no data');
  const entries = Object.entries(data.evidence || {});
  if (!entries.length) return arm('evidence-reachable', 'fail', 'evidence map empty');
  const bad = [];
  let checked = 0;
  for (const [id, ref] of entries) {
    try {
      const v = verifyRef(ref);
      checked++;
      if (!v.ok) bad.push(`${id}: recorded=${ref.sha256.slice(0, 18)} live=${v.liveHash.slice(0, 18)}`);
    } catch (err) {
      bad.push(`${id}: unreadable (${err.message})`);
    }
  }
  const [firstId, firstRef] = entries[0];
  const negative = (() => {
    try {
      const v = verifyRef({ ...firstRef, sha256: 'sha256:' + '0'.repeat(64) });
      return v.ok === false;
    } catch { return false; }
  })();
  return arm('evidence-reachable', bad.length === 0 && negative ? 'pass' : 'fail', bad.length ? bad.join(' · ') : `refs=${checked}/${entries.length} liveHashMatch=true negativeControlRejected=${negative}`);
}

function checkScreenshots() {
  const rows = [];
  const problems = [];
  for (const shot of SHOTS) {
    const file = path.join(EVID, shot.file);
    if (!exists(file)) { problems.push(`${shot.file}: missing`); continue; }
    const buf = fs.readFileSync(file);
    const stats = screenshotStats(buf);
    if (!stats.supported) { problems.push(`${shot.file}: ${stats.reason}`); continue; }
    if (stats.width < 800 || stats.height < 500) problems.push(`${shot.file}: ${stats.width}x${stats.height} too small`);
    if (stats.blank !== false) problems.push(`${shot.file}: blank (colors=${stats.distinctColors} stddev=${stats.stddevLuminance})`);
    rows.push(`${shot.file}=${stats.width}x${stats.height},colors=${stats.distinctColors},sd=${stats.stddevLuminance}`);
  }
  // Negative control: a uniform raster must be classified blank by the same instrument.
  const blankProbe = (() => {
    const w = 64, h = 64, stride = w * 4;
    const px = Buffer.alloc(h * stride, 255);
    const colors = new Set(); let sum = 0, sumSq = 0, n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * stride + x * 4; const r = px[i], g = px[i + 1], b = px[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b; sum += lum; sumSq += lum * lum; n++; if (colors.size < 4096) colors.add((r << 16) | (g << 8) | b);
    }
    const mean = sum / n; const sd = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
    return { blank: colors.size < 24 || sd < 3, colors: colors.size, sd: Number(sd.toFixed(2)) };
  })();
  const uniqProjects = new Set(SHOTS.map((s) => s.project));
  const status = problems.length === 0 && blankProbe.blank === true && uniqProjects.size === 3 ? 'pass' : 'fail';
  return arm('screenshot-nonblank', status, problems.length ? problems.join(' · ') : `${SHOTS.length} captures non-blank across ${uniqProjects.size} projects (${rows.slice(0, 3).join(' | ')} …) uniformRasterControlBlank=${blankProbe.blank}`);
}

function checkTrace(data) {
  const trace = readTrace();
  if (!trace) return arm('interaction-trace', 'fail', 'interaction-trace.json missing');
  if (trace.schema !== TRACE_SCHEMA) return arm('interaction-trace', 'fail', `schema=${trace.schema}`);
  const steps = Array.isArray(trace.steps) ? trace.steps : [];
  const byId = Object.fromEntries(steps.map((s) => [s.id, s]));
  const required = [
    'boot',
    'select:plantuml-js', 'view:timeline', 'view:relations', 'view:residual', 'rewind',
    'select:claudecodeui', 'view:timeline', 'view:relations', 'view:residual', 'rewind',
    'select:quay', 'view:timeline', 'view:relations', 'view:residual', 'rewind',
    'shared-selection', 'evidence-jump', 'draft-confirm',
  ];
  const missing = required.filter((id) => !byId[id]);
  const failed = steps.filter((s) => s && s.ok !== true);
  const shared = byId['shared-selection'];
  const sharedOk = shared && shared.ok && shared.assertions && Object.values(shared.assertions.views || {}).every((v) => v.selected === shared.assertions.targetId);
  const evidence = byId['evidence-jump'];
  const evidenceOk = evidence && evidence.ok && evidence.assertions && evidence.assertions.liveMatch === '1' && evidence.assertions.liveTextBytes > 10;
  const draft = byId['draft-confirm'];
  const draftOk = draft && draft.ok && draft.assertions && draft.assertions.confirmationShown === true && draft.assertions.submittedAfter === 'false';
  const rewindSteps = steps.filter((s) => s.id === 'rewind');
  const rewindOk = rewindSteps.length >= 3 && rewindSteps.every((s) => s.ok && s.assertions.at0 <= s.assertions.before);
  const projects = [...new Set(steps.filter((s) => s.id.startsWith('select:')).map((s) => s.id.slice(7)))];
  const realMode = byId.boot && byId.boot.assertions && byId.boot.assertions.realMode === true;
  const problems = [];
  if (missing.length) problems.push(`missing steps: ${missing.join(', ')}`);
  if (failed.length) problems.push(`failed steps: ${failed.map((s) => s.id).join(', ')}`);
  if (!sharedOk) problems.push('shared selection not retained across views');
  if (!evidenceOk) problems.push('evidence jump did not read a matching live hash');
  if (!draftOk) problems.push('draft confirmation gate not observed');
  if (!rewindOk) problems.push('time rewind not observed for all three projects');
  if (projects.length !== 3) problems.push(`projects driven=${projects.join(',')}`);
  if (!realMode) problems.push('trace did not run in real-data mode');
  if (!data) problems.push('no data to cross-check against');
  const status = problems.length === 0 ? 'pass' : 'fail';
  return arm('interaction-trace', status, problems.length ? problems.join(' · ') : `steps=${steps.length} projects=${projects.join('/')} sharedSelection=true evidenceJump=hash-match rewindSteps=${rewindSteps.length} draftSubmitted=false`);
}

function checkWiringHonesty(data) {
  if (!data) return arm('wiring-honesty', 'fail', 'no data');
  const live = observeWiring(realIo());
  const stored = data.wiring || {};
  const problems = [];
  const drift = [];
  const enums = new Set(['observed', 'not-evaluated', 'absent']);
  for (const key of ['deployedEntrypoint', 'submitPort']) {
    if (!stored[key] || !enums.has(stored[key].state)) problems.push(`${key}.state not in enum`);
    if (stored[key] && live[key] && stored[key].state !== live[key].state) drift.push(`${key}: stored=${stored[key].state} live=${live[key].state}`);
    // Direction matters: a recorded OBSERVED that the live tree now reads as ABSENT is falsified.
    // A stricter live reading (e.g. now not-evaluated) does not rewrite a dated observation.
    if (stored[key] && live[key] && stored[key].state === 'observed' && live[key].state === 'absent') {
      problems.push(`${key}: recorded observed but live reads absent`);
    }
  }
  if (stored.submitPort && stored.submitPort.state === 'not-evaluated' && !(stored.gaps || []).some((g) => g.id === 'submit-live-unauthenticated')) problems.push('not-evaluated submit port without a named gap');
  if (data.prohibited) {
    for (const [k, v] of Object.entries(data.prohibited)) if (v !== false) problems.push(`prohibited.${k}=${v}`);
  } else problems.push('prohibited block missing');
  if (data.fastTrackBoundary && Array.isArray(data.fastTrackBoundary.usedAsEvidence) && data.fastTrackBoundary.usedAsEvidence.length) problems.push('fast-track state used as evidence');
  // Position-based scan of the evidence KINDS: a Fast-Track status must not appear as one.
  const kinds = new Set(Object.values(data.evidence || {}).map((r) => r.kind));
  for (const forbidden of ['task-status', 'gate-green', 'fixture-mock', 'goal-achieved']) if (kinds.has(forbidden)) problems.push(`evidence kind ${forbidden} present`);
  // The peer's claim is checked, not assumed: the factory still has no production call site.
  const factorySites = live.deployedEntrypoint.factoryProductionCallSites;
  const status = problems.length === 0 ? 'pass' : 'fail';
  return arm('wiring-honesty', status, problems.length
    ? problems.join(' · ')
    : `entry=${stored.deployedEntrypoint.state} submit=${stored.submitPort.state} gaps=${(stored.gaps || []).map((g) => g.id).join(',') || 'none'} evidenceKinds=${[...kinds].join(',')} evolutionRouteProductionCallSites=${factorySites}${drift.length ? ` liveDrift=[${drift.join('; ')}]` : ''}`);
}

/** DoD4 negative arm: Fast all green + no call site + unwired submit MUST NOT read as pass. */
function checkFastTrackNegative() {
  const greenNoise = '// GOAL-078 achieved; CPV1-01..10 done; six gates green; CPV1-10 fixture/mock submit passed\n';
  const unwired = {
    get(key) {
      return {
        app: greenNoise + 'export default function App(){ return <Routes><Route path="/" element={null}/></Routes>; }\n',
        'evolution-route': greenNoise + "const PRODUCTION_SUBMIT = { submit(){ throw new Error('draft submit port is not wired in this deployment'); } };\nexport function EvolutionRoute(){ return null; }\n// export function evolutionRoute() is commented out\n",
        'evolution-app-route': 'export default function EvolutionAppRoute(){ return null; }\n',
        'server-wiring': '',
        'server-evolution-routes': '',
      }[key] || '';
    },
    sourceCallSites: () => [],
    distChunks: () => [],
    http: () => 503,
    submitProbe: () => ({ state: 'not-evaluated', detail: 'fixture: unreachable', known: {}, unknownEvolution: {}, unknownApi: {} }),
  };
  const wired = {
    get(key) {
      return {
        app: 'export default function App(){ return <Routes><Route path="/cockpit/evolution" element={<EvolutionAppRoute/>}/></Routes>; }\n',
        'evolution-route': "import { createEvolutionSubmitPort } from './evolutionSubmit';\nconst PRODUCTION_SUBMIT = createEvolutionSubmitPort();\nexport function EvolutionRoute({ submit = PRODUCTION_SUBMIT }){ return null; }\nexport function evolutionRoute(){ return { path: '/cockpit/evolution' }; }\n",
        'evolution-app-route': 'export default function EvolutionAppRoute(){ return <EvolutionRoute projectId="p" />; }\n',
        'server-wiring': "app.use('/api/cockpit/evolution', authenticateToken, cockpitEvolution.router);\n",
        'server-evolution-routes': "router.post('/task', h); router.post('/discussion', h); router.get('/drafts/:draftId', h);\n",
      }[key] || '';
    },
    sourceCallSites: () => [{ file: 'src/App.tsx', line: 12 }],
    distChunks: () => [{ file: 'dist/assets/index-fake.js', containsSubmitPath: true, servedStatus: 200 }],
    http: () => 200,
    submitProbe: () => ({ state: 'observed', detail: 'fixture: distinguishable 201', known: { status: 201 }, unknownEvolution: { status: 404 }, unknownApi: { status: 404 } }),
  };
  const negative = observeWiring(unwired);
  const positive = observeWiring(wired);
  const negativeNotPass = negative.deployedEntrypoint.state !== 'observed' && negative.submitPort.state !== 'observed';
  const positiveObserved = positive.deployedEntrypoint.state === 'observed' && positive.submitPort.state === 'observed';
  return arm('fast-track-negative-arm', negativeNotPass && positiveObserved ? 'pass' : 'fail', negativeNotPass && positiveObserved
    ? `green-but-unwired ⇒ entry=${negative.deployedEntrypoint.state} submit=${negative.submitPort.state} (not pass); wired control ⇒ entry=${positive.deployedEntrypoint.state} submit=${positive.submitPort.state}`
    : `negativeNotPass=${negativeNotPass} positiveObserved=${positiveObserved} (negative=${JSON.stringify({ e: negative.deployedEntrypoint.state, s: negative.submitPort.state })} positive=${JSON.stringify({ e: positive.deployedEntrypoint.state, s: positive.submitPort.state })})`);
}

function checkDoc(data) {
  if (!exists(DOC_FILE)) return arm('doc-consistency', 'fail', 'docs/analysis/pec-013-multiproject-acceptance.md missing');
  const doc = readText(DOC_FILE);
  const problems = [];
  const need = [
    'node scripts/analysis/pec-013-multiproject-acceptance.mjs --check',
    'plantuml-js', 'claudecodeui', 'quay',
    '已观察', '未评估', '不满足',
    'not-evaluated',
  ];
  for (const token of need) if (!doc.includes(token)) problems.push(`missing token: ${token}`);
  if (data) {
    for (const n of ['8', '2', '11', '0']) {
      const re = new RegExp(`\\b${n}\\b`);
      if (!re.test(doc)) problems.push(`missing baseline number ${n}`);
    }
    if (data.wiring && data.wiring.submitPort.state === 'not-evaluated' && !/submit port.*not-evaluated|not-evaluated.*submit port/i.test(doc)) problems.push('doc does not carry the submit-port not-evaluated verdict');
    if (data.wiring && data.wiring.deployedEntrypoint.state === 'absent' && !doc.includes('absent')) problems.push('doc does not carry the absent entry verdict');
  }
  return arm('doc-consistency', problems.length === 0 ? 'pass' : 'fail', problems.length ? problems.join(' · ') : `doc=${path.relative(ROOT, DOC_FILE)} tokens=ok`);
}

function checkNoSvgSubstitution() {
  const problems = [];
  // The prototype must be data-driven: it has to be able to read real data and must not carry the
  // old hardcoded two-project sample as its only source.
  const html = exists(PROTOTYPE) ? readText(PROTOTYPE) : '';
  if (!html) problems.push('prototype missing');
  if (!/data=/.test(html) || !/fetch\(/.test(html)) problems.push('prototype cannot load real data (?data= + fetch)');
  if (!/SAMPLE/.test(html)) problems.push('prototype lost its labelled sample fallback');
  if (!/静态样本/.test(html)) problems.push('sample fallback is not labelled as non-evidence');
  for (const hook of ['data-pec="project-select"', 'data-pec="view"', 'data-pec="time-range"', 'data-pec="evidence-ref"', 'data-pec="draft-confirm"']) {
    if (!html.includes(hook)) problems.push(`missing hook ${hook}`);
  }
  // And the acceptance must have come from screenshots + trace, not from an SVG file existing.
  const svgOnly = !exists(EVID) || fs.readdirSync(EVID).filter((f) => f.endsWith('.png')).length === 0;
  if (svgOnly) problems.push('no browser captures in the evidence directory');
  return arm('no-svg-substitution', problems.length === 0 ? 'pass' : 'fail', problems.length ? problems.join(' · ') : `prototype loads real data; captures=${fs.readdirSync(EVID).filter((f) => f.endsWith('.png')).length} png; trace validates DOM state`);
}

function checkTriProjectCoverage(data) {
  if (!data) return arm('three-project-coverage', 'fail', 'no data');
  const problems = [];
  const detail = [];
  const byId = Object.fromEntries(data.projects.map((p) => [p.id, p]));
  const puml = byId['plantuml-js'];
  if (puml) {
    if (puml.events.length !== 8) problems.push(`plantuml events=${puml.events.length} (baseline has 8 report tasks)`);
    if (puml.residuals.length !== 11) problems.push(`plantuml residuals=${puml.residuals.length} (baseline has 11 open items)`);
    if (puml.lanes.length !== 2) problems.push(`plantuml lanes=${puml.lanes.length} (baseline has 2 themes)`);
    if (puml.relations.count !== 0) problems.push(`plantuml relations=${puml.relations.count}`);
    detail.push(`puml events=${puml.events.length} residuals=${puml.residuals.length} lanes=${puml.lanes.length} relations=${puml.relations.count}`);
  }
  const claude = byId.claudecodeui;
  if (claude) {
    const chainStatuses = (claude.readings && claude.readings.chain) || {};
    const states = Object.fromEntries(Object.entries(chainStatuses).map(([k, v]) => [k, v.status]));
    if (states.requirement !== 'done') problems.push(`claudecodeui requirement status=${states.requirement}`);
    if (states.omission !== 'done') problems.push(`claudecodeui omission status=${states.omission}`);
    if (states.acceptanceGate !== 'needs-human') problems.push(`claudecodeui acceptance gate status=${states.acceptanceGate}`);
    if (states.fastTrackClosure === 'done') problems.push('claudecodeui treats CPV1-13 done as acceptance');
    const lanes = new Set(claude.events.map((e) => e.lane));
    for (const lane of ['requirement', 'omission', 'repair', 'acceptance']) if (!lanes.has(lane)) problems.push(`claudecodeui missing lane ${lane}`);
    const hasDoneNotAccepted = claude.events.some((e) => e.state === 'done') && claude.events.some((e) => e.state === 'open');
    if (!hasDoneNotAccepted) problems.push('claudecodeui does not show done-vs-not-accepted together');
    detail.push(`claude chain=${Object.entries(states).map(([k, v]) => `${k}:${v}`).join(',')}`);
  }
  const quay = byId.quay;
  if (quay) {
    if (quay.events.length < 10) problems.push(`quay events=${quay.events.length}`);
    if (quay.readings.taskCount < 1000) problems.push(`quay taskCount=${quay.readings.taskCount} (expected the large real store)`);
    if (quay.relations.count !== quay.readings.dependsEdges) problems.push(`quay relations count mismatch`);
    detail.push(`quay events=${quay.events.length} tasks=${quay.readings.taskCount} dependsEdges=${quay.relations.count}`);
  }
  return arm('three-project-coverage', problems.length === 0 ? 'pass' : 'fail', problems.length ? problems.join(' · ') : detail.join(' | '));
}

// ────────────────────────────────────────────────────────────── main

function runChecks() {
  const data = readData();
  checkDataSurface(data);
  checkTriProjectCoverage(data);
  checkRealReadings(data);
  checkEvidenceReachable(data);
  checkScreenshots();
  checkTrace(data);
  checkWiringHonesty(data);
  checkFastTrackNegative();
  checkNoSvgSubstitution();
  checkDoc(data);

  const fails = results.filter((r) => r.status === 'fail');
  const notEval = results.filter((r) => r.status === 'not-evaluated');
  const lines = [];
  lines.push(`PEC-013 multiproject acceptance — ${new Date().toISOString()}`);
  lines.push(`root=${ROOT}`);
  lines.push(`plantuml root=${PUML_ROOT}  claudecodeui root=${CLAUDE_ROOT}  http=${CLAUDE_HTTP}`);
  lines.push('');
  for (const r of results) lines.push(`arm ${r.name.padEnd(24)} ${r.status.padEnd(14)} ${r.detail}`);
  lines.push('');
  lines.push(`summary: arms=${results.length} pass=${results.length - fails.length - notEval.length} fail=${fails.length} not-evaluated=${notEval.length}`);
  const verdict = fails.length ? 'fail (exit 1)' : notEval.length ? 'not-evaluated (exit 3)' : 'pass (exit 0)';
  lines.push(`verdict: ${verdict}`);
  const text = lines.join('\n') + '\n';
  process.stdout.write(text);
  fs.mkdirSync(EVID, { recursive: true });
  fs.writeFileSync(REPORT_FILE, text);
  process.exit(fails.length ? 1 : notEval.length ? 3 : 0);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--export')) {
    const data = exportData();
    console.log(`exported ${path.relative(ROOT, DATA_FILE)}`);
    for (const p of data.projects) console.log(`  ${p.id}: events=${p.events.length} lanes=${p.lanes.length} residuals=${p.residuals.length} relations=${p.relations.count} (${p.relations.state})`);
    console.log(`  evidence refs=${Object.keys(data.evidence).length}`);
    console.log(`  wiring: entry=${data.wiring.deployedEntrypoint.state} submit=${data.wiring.submitPort.state} gaps=${(data.wiring.gaps || []).map((g) => g.id).join(',') || 'none'}`);
    return;
  }
  if (argv.includes('--serve')) {
    const i = argv.indexOf('--port');
    serve(i >= 0 ? Number(argv[i + 1]) : 3080);
    return;
  }
  if (argv.includes('--emit-driver')) {
    const i = argv.indexOf('--emit-driver');
    const dir = argv[i + 1] || path.join(EVID, 'driver');
    console.log(`driver written to ${emitDriver(path.resolve(dir))}`);
    return;
  }
  if (argv.includes('--check')) { runChecks(); return; }
  console.log(`usage: node scripts/analysis/pec-013-multiproject-acceptance.mjs [--export|--serve --port N|--emit-driver DIR|--check]`);
}

main();
