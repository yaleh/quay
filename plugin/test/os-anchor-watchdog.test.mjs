// @test-group engine
// os-anchor-watchdog.test.mjs — tasks/gap-loop-has-no-os-level-anchor-cannot-self-recover-after-crash, AC7.
//
// The watchdog (plugin/scripts/os-anchor-watchdog.sh) is the OS-level anchor that outlives any
// Claude session: a systemd user timer fires it, it checks each project's session liveness and
// re-spawns a dead session + drives the cold-start text. This file tests the pure decision seam
// (--decide) and the installer's idempotency seams — the trigger/re-spawn logic itself is
// exercised by the real-run AC2 verification (crash simulation in a throwaway tmux session).
//
// Coverage map (task ACs):
//   AC7 — node:test + // @test-group engine.
//   AC1 — install seam: OS_ANCHOR_SKIP_SYSTEMCTL=1 writes timer/service/config idempotently.
//   AC2/decide — the decision matrix that drives auto-recovery.
//
// gap-os-anchor-install-hardcoded-launcher-model (AC1-AC5) — the installer must not carry a
// launcher/model literal: the relaunch command delegates to the project's own
// plugin/scripts/quay-launch.sh (role `outer`), which resolves launcher/model from
// <project>/.quay/profiles.yml (the single source), and the behaviour params are preserved.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const WATCHDOG = path.join(REPO_ROOT, "plugin/scripts/os-anchor-watchdog.sh");
const INSTALLER = path.join(REPO_ROOT, "plugin/scripts/os-anchor-install.sh");

// installInTempHome — run the installer hermetically (temp HOME + temp install/systemd dirs,
// systemctl skipped) and return the generated paths. A temp HOME also means the sibling
// workspaces under $HOME/work do not exist, so only the invoking repo is configured.
function installInTempHome(extraEnv = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "oaw-home-"));
  const installDir = path.join(home, ".config/quay/os-anchor");
  const systemdDir = path.join(home, ".config/systemd/user");
  const env = {
    ...process.env,
    HOME: home,
    OS_ANCHOR_INSTALL_DIR: installDir,
    OS_ANCHOR_SYSTEMD_USER_DIR: systemdDir,
    OS_ANCHOR_SKIP_SYSTEMCTL: "1",
    ...extraEnv,
  };
  // the injection seam must never leak in from the ambient environment
  delete env.OS_ANCHOR_LAUNCH_CMD;
  delete env.QUAY_LAUNCH_PROFILES;
  Object.assign(env, extraEnv);
  const run = (args = ["install"]) =>
    spawnSync("bash", [INSTALLER, ...args], { env, encoding: "utf8" });
  return {
    home,
    installDir,
    systemdDir,
    config: path.join(installDir, "os-anchor-projects.conf"),
    service: path.join(systemdDir, "quay-os-anchor-watchdog.service"),
    timer: path.join(systemdDir, "quay-os-anchor-watchdog.timer"),
    run,
    cleanup: () => fs.rmSync(home, { recursive: true, force: true }),
  };
}

// launchColumn — the `launch-cmd` field of the config row for the invoking repo.
function launchColumn(configFile) {
  const row = fs
    .readFileSync(configFile, "utf8")
    .split("\n")
    .find((line) => line.startsWith(`${path.basename(REPO_ROOT)}|`));
  assert.ok(row, `config has no row for the invoking project (${path.basename(REPO_ROOT)})`);
  return row.split("|")[4];
}

function decide(alive, session, halted) {
  return execFileSync("bash", [WATCHDOG, "--decide", alive, String(session), String(halted)], {
    encoding: "utf8",
  }).trim();
}

test("AC2/decide — decision matrix drives auto-recovery (pure seam)", () => {
  // halted project (parked via .halt) — never fight it
  assert.equal(decide("1", 1, 1), "halted");
  assert.equal(decide("0", 0, 1), "halted");
  // alive → noop (healthy, nothing to do)
  assert.equal(decide("1", 1, 0), "noop");
  assert.equal(decide("1", 0, 0), "noop");
  // unverifiable measurement — NEVER double-spawn on a broken measurement
  assert.equal(decide("unknown", 1, 0), "skip-unverifiable");
  assert.equal(decide("unknown", 0, 0), "skip-unverifiable");
  // session up but outer claude dead → relaunch-outer
  assert.equal(decide("0", 1, 0), "relaunch-outer");
  // session itself gone → recreate-session
  assert.equal(decide("0", 0, 0), "recreate-session");
});

test("AC1/install — idempotent installer writes timer/service/config (hermetic seam)", () => {
  const installDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaw-install-"));
  const systemdDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaw-systemd-"));
  const env = {
    ...process.env,
    OS_ANCHOR_INSTALL_DIR: installDir,
    OS_ANCHOR_SYSTEMD_USER_DIR: systemdDir,
    OS_ANCHOR_SKIP_SYSTEMCTL: "1",
  };
  try {
    // install twice — idempotent (no duplicates)
    execFileSync("bash", [INSTALLER, "install"], { env, encoding: "utf8" });
    execFileSync("bash", [INSTALLER, "install"], { env, encoding: "utf8" });

    const timer = path.join(systemdDir, "quay-os-anchor-watchdog.timer");
    const service = path.join(systemdDir, "quay-os-anchor-watchdog.service");
    const config = path.join(installDir, "os-anchor-projects.conf");
    const watchdogCopy = path.join(installDir, "os-anchor-watchdog.sh");

    assert.ok(fs.existsSync(timer), "timer unit written");
    assert.ok(fs.existsSync(service), "service unit written");
    assert.ok(fs.existsSync(config), "projects config written");
    assert.ok(fs.existsSync(watchdogCopy), "watchdog copied to install dir");

    // config has the invoking repo (whatever its basename — a git worktree's root differs from
    // the main checkout, so the name must be derived, never hardcoded to the checkout's basename)
    // with a session + drive text
    const conf = fs.readFileSync(config, "utf8");
    const repoName = path.basename(REPO_ROOT);
    assert.match(conf, new RegExp(`${repoName}\\|`), `config includes the invoking project (${repoName})`);
    assert.match(conf, /\|outer\|/, "config carries the outer-window column");

    // no duplicate timer/service files from the second install
    const files = fs.readdirSync(systemdDir).filter((f) => f.includes("os-anchor"));
    assert.equal(files.length, 2, "exactly one timer + one service unit");
  } finally {
    fs.rmSync(installDir, { recursive: true, force: true });
    fs.rmSync(systemdDir, { recursive: true, force: true });
  }
});

// ── gap-os-anchor-install-hardcoded-launcher-model ───────────────────────────────

test("AC1 — the installer carries ZERO launcher/model literal", () => {
  // A model name in the installer is a third copy of <project>/.quay/profiles.yml's
  // worker-default (and it goes STALE: the `deepseek-*` names it carried were rejected by
  // the local gateway, killing every watchdog-relaunched session with HTTP 400).
  const r = spawnSync(
    "grep",
    ["-nE", "claude-deepseek|deepseek-v4|claude-fjdac|v4\\.1flash|v4pro", INSTALLER],
    { encoding: "utf8" },
  );
  // grep: 0 = matched (RED), 1 = no match (GREEN), 2 = the check itself failed (also not green)
  assert.equal(r.status, 1, `os-anchor-install.sh must not hardcode a launcher/model:\n${r.stdout}${r.stderr}`);
  assert.equal(r.stdout.trim(), "");
});

test("AC2 — no launcher/model source ⇒ exit ≠ 0 naming the missing quantity; NO artifact generated", () => {
  const t = installInTempHome({ QUAY_LAUNCH_PROFILES: "/nonexistent/profiles.yml" });
  try {
    const r = t.run();
    assert.notEqual(r.status, 0, `installer must fail closed, got exit ${r.status}\n${r.stdout}`);
    assert.match(r.stderr, /no launcher\/model source/, "stderr names the missing quantity");
    assert.match(r.stderr, /profiles file not found: \/nonexistent\/profiles\.yml/, "stderr carries the resolver's own diagnosis");
    // fail-closed BEFORE any artifact: a half-installed watchdog with an empty launch column
    // is the silent-default trap this AC closes.
    for (const f of [t.config, t.service, t.timer]) {
      assert.ok(!fs.existsSync(f), `must not generate ${path.basename(f)}`);
    }
  } finally {
    t.cleanup();
  }

  // negative control: the same invocation with the real single source succeeds (a hardcoded
  // always-fail would also satisfy the assertions above — 硬规则 4).
  const ok = installInTempHome();
  try {
    assert.equal(ok.run().status, 0, "control install must succeed");
  } finally {
    ok.cleanup();
  }
});

test("AC3 — an injected launcher command lands VERBATIM in the generated config", () => {
  // The injection seam is the only way the installer learns a launcher without resolving one;
  // a hermetic test proves the value is copied through verbatim (nothing appended/rewritten).
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaw-inject-"));
  try {
    const stub = path.join(stubDir, "bin", "stub-launcher");
    fs.mkdirSync(path.dirname(stub), { recursive: true });
    fs.writeFileSync(stub, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const injected =
      `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false ${stub} --model stub-model ` +
      `--permission-mode bypassPermissions --prompt-suggestions false`;
    const t = installInTempHome({ OS_ANCHOR_LAUNCH_CMD: injected });
    try {
      assert.equal(t.run().status, 0, "install must succeed");
      assert.equal(launchColumn(t.config), injected, "launch column is the injected command, verbatim");
      // the unit's start command wires the watchdog to the config that carries it
      assert.match(
        fs.readFileSync(t.service, "utf8"),
        /ExecStart=.*os-anchor-watchdog\.sh --run --config .*os-anchor-projects\.conf/,
        "service ExecStart runs the watchdog against the generated config",
      );
    } finally {
      t.cleanup();
    }
  } finally {
    fs.rmSync(stubDir, { recursive: true, force: true });
  }
});

test("AC4 — the effective model IS .quay/profiles.yml worker-default.model (single source, no copy)", () => {
  const t = installInTempHome();
  try {
    assert.equal(t.run().status, 0, "install must succeed");
    const launch = launchColumn(t.config);
    // the generated command delegates to the project's own resolver — never a baked model
    assert.match(launch, /(^|\s)bash \S*plugin\/scripts\/quay-launch\.sh outer(\s|$)/, launch);

    // effective model = what that resolver emits (the command the watchdog will type)
    const entry = path.join(REPO_ROOT, "plugin/scripts/quay-launch.sh");
    const dry = execFileSync(
      "bash",
      [entry, "outer", "--dry-run", "--permission-mode", "bypassPermissions", "--prompt-suggestions", "false"],
      { encoding: "utf8" },
    );
    const effective = /--model (\S+)/.exec(dry)?.[1];
    assert.ok(effective, `resolver emitted no --model:\n${dry}`);

    // single source of truth for this project (byte-identical to `git show develop:.quay/profiles.yml`
    // at land time; the resolver reads THIS file)
    const declared = execFileSync(
      "python3",
      ["-c", "import sys,yaml; print(yaml.safe_load(open(sys.argv[1]))['profiles']['worker-default']['model'])", path.join(REPO_ROOT, ".quay/profiles.yml")],
      { encoding: "utf8" },
    ).trim();
    assert.equal(effective, declared, "effective model must equal profiles.yml worker-default.model");
  } finally {
    t.cleanup();
  }
});

test("AC5 — the generated command keeps all three behaviour params", () => {
  // Established by gap-os-anchor-watchdog-launch-missing-prompt-suggestions: a watchdog-relaunched
  // session must never regress to ghost-suggestion-on. Their absence is silent (the session just
  // behaves differently), so they are pinned here.
  const t = installInTempHome();
  try {
    assert.equal(t.run().status, 0, "install must succeed");
    const launch = launchColumn(t.config);
    assert.match(launch, /--permission-mode bypassPermissions/, "--permission-mode bypassPermissions");
    assert.match(launch, /--prompt-suggestions false/, "--prompt-suggestions false");
    assert.match(launch, /^CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false /, "CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false env prefix");
  } finally {
    t.cleanup();
  }
});
