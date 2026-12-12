# Host budget — who may draw how much from the shared fleet host

> **Scope.** This is the one place that declares the **host-level** budget: every process group that
> runs on the box the quay fleet lives on, and the number of concurrent test workers each is granted.
> It exists because the per-repo suite lock (`plugin/scripts/suite-lock-slots.ts`) is exactly that —
> **per repo**, keyed by a lock file inside one checkout. It is structurally blind to any consumer
> that runs from a *different* checkout, in a *different* cgroup, on the same machine.
> Filed by `tasks/gap-ci-self-hosted-runner-shares-fleet-host.md` (2026-11-06).
>
> ⚠️ **STATUS 2026-11-06 17:37 (+0800): the CI runner is DOWN and DISABLED.** A parallel
> host-remediation session ran `systemctl --user stop` + `disable gh-runner-quay.service` (fork rate
> ~12,000/s → ~1,500/s; the in-flight CI job died with it). `gh api repos/yaleh/quay/actions/runners`
> reads `tokyo-alpha-1 … "status":"offline","busy":true`, and develop pushes are queueing. The budget
> below is therefore **the precondition for safely re-enabling it** (`systemctl --user enable --now
> gh-runner-quay.service`), not a description of a live consumer. Re-enabling without it restores the
> 4th unbounded concurrency source on a host that had 88 cgroup OOM kills that afternoon.
>
> 🔴 **Read me as a declaration, not as an enforcer.** Only the CI row below is mechanically held
> (`.github/workflows/ci.yml` carries the literals; `plugin/test/ci-bounded-concurrency.test.mjs`
> reds if the workflow and this row disagree). The fleet rows are descriptive: they quote knobs that
> live in `.quay/config.yml` (gitignored, per-workspace) and in `plugin/scripts/runner-concurrency.ts`.

## The host

One 128 vCPU / 246 GB machine (`nproc` = 128). On 2026-11-06 it was carrying **25 anchors across 21
project roots and 8 users** — quay's fleet is one of many tenants, not the owner. The same-day
measurement is in `tasks/gap-suite-default-oversubscription-assumes-dedicated-host.md`
(loadavg 103 → 171 → 158; a single suite domain peaking at 65.7 cores / 1,093 processes; 88 cgroup
OOM kills between 14:02 and 16:53).

`nproc` is therefore **not** a budget. It is the size of a machine shared with 20 other project
roots. The human's 2026-11-06 ruling (quoted in `.quay/config.yml`'s `suite:` section): *「不要再用
nproc 当本项目的额度」* — quay's own share is `max_oversubscription: 0.1875` = 24/128.

## The four concurrency sources

| # | Source | Runs from | Sees the per-repo suite lock? |
|---|---|---|---|
| 1 | The workspace's own suite (`scripts/test.sh` invoked by a human/agent) | this checkout | yes (it *is* the lock's scope) |
| 2 | Other projects' roots on the same host | their own checkouts | no — different repo, different lock file |
| 3 | Driver tick spawns (`worker-driver.ts` children, fan-in, verification rounds) | task worktrees | yes, within repo; counted directly (`worker-driver` counts its own children) |
| 4 | **GitHub Actions self-hosted runner** (`gh-runner-quay.service`) | `/_work/quay/quay` inside a **docker container scope** | **no** — different checkout, different cgroup |

Source 4 is the one this document was created for. It is also the one that used to be invisible in a
second way: its budget was whatever `nproc` said, and nothing named it as a consumer of this host.

## The budget

| Source | Job / unit | Granted budget | Carrier (the value's single source) |
|---|---|---|---|
| CI (`gh-runner-quay.service`, runner `tokyo-alpha-1`, job `test`) | `.github/workflows/ci.yml` job `test` → step `Run tests` → `quay-ci-suite-<run-id>-<attempt>.scope` | **16** main + **4** serial + **4** lowconc = **24** concurrent `node --test` workers | literals in `.github/workflows/ci.yml`, guarded by `plugin/test/ci-bounded-concurrency.test.mjs` |

Local fleet (sources 1–3, for comparison — these are knobs, not literals):

| Knob | Where | Current value on this host | Derived |
|---|---|---|---|
| `suite.max_oversubscription` | `.quay/config.yml` (`suite:`) | `0.1875` | main ≈ `floor((128 − in_use) × 0.1875 / S)` ≈ **23** |
| `QUAY_SERIAL_CONCURRENCY` | `.quay/config.yml` (`suite:`) | `16` | serial phase ≤ 16 |
| `QUAY_LOWCONC_CONCURRENCY` | `.quay/config.yml` (`suite:`) | `16` | lowconc phase ≤ 16 |
| `plugin/scripts/process-budget.sh` | cross-layer authority | `total_budget=128`, `in_use` = live test processes | `available` feeds the derivation above |

**Why 24 for CI.** `docs/analysis/suite-perfile-duration-baseline.json` (949 files, Σ 10,658 s) gives
the LPT makespan at each bound: c=16 ⇒ **666 s**, c=24 ⇒ 444 s, c=123 ⇒ 283 s — and 283 s is the
**floor** set by the single longest file (`ready-pool-check`, 283 s). Past ~24 lanes the suite buys
nothing at all; the difference between CI's old unbounded reading (125 main + 64 + 64 on the example
config CI bootstraps) and 24 is 200+ workers competing with the fleet, bought for under 4 minutes.

**Why a literal, when the repo normally forbids them** (硬规则 4 推论二): that rule exists because a
literal that happens to equal "no limit" on the author's box silently becomes a real limit elsewhere.
Here the direction is inverted — the *host-derived* value IS the "no limit" (125 lanes on a 128-core
box), and the literal is the deliberate share. The workflow comment says so at the point of use.

## The CI placement decision (the task's three options)

`tasks/gap-ci-self-hosted-runner-shares-fleet-host.md` offered three placements: (1) move CI off this
host, (2) pin a bounded concurrency **and** give CI its own cgroup/slice, (3) make CI queue inside the
fleet's lock scope. This document records **option 2**:

- **Bounded**: three literals (`--test-concurrency=16`, `QUAY_SERIAL_CONCURRENCY=4`,
  `QUAY_LOWCONC_CONCURRENCY=4`). Bounding only the main lane would have left 64 + 64 phase workers
  host-derived — i.e. a "bounded" suite that still opens 128.
- **Own cgroup**: the suite is wrapped in a **named transient scope**,
  `systemd-run --user --scope --unit=quay-ci-suite-<run-id>-<attempt>`. The step reads
  `/proc/self/cgroup` **inside** the scope and fails the job if the reading does not contain the
  declared unit name (硬规则 3b: an unestablished scope must not look like a green run).

Why not (1) or (3): the 7 CI jobs were moved *onto* this runner by
`tasks/gap-metered-hosted-runner-jobs-to-self-hosted.md` because GitHub-hosted runners are blocked by
the account's billing gate (`The job was not started because recent account payments have failed…`) —
so (1) is not available. (3) would require the CI container to participate in a lock file that lives
in a checkout it does not have; the container sees `/_work/quay/quay`, not this workspace.

### Reading the placement (the verification the doc promises)

From **inside** a CI job, the step prints the line; on the host, the same fact is readable from any
PID in the container:

```bash
# inside the job (the workflow does this itself):
$ cat /proc/self/cgroup
0::/user.slice/user-0.slice/user@0.service/app.slice/quay-ci-suite-<run-id>-<attempt>.scope

# on the fleet host, for any process in the CI container:
$ docker ps --filter name=gh-runner-quay --format '{{.ID}} {{.Status}}'
$ cat /proc/<pid>/cgroup
0::/system.slice/docker-<container-id>.scope          # the whole job's outer envelope
# ...and the suite's own scope inside it, as the CI step itself prints:
0::/user.slice/user-0.slice/user@0.service/app.slice/quay-ci-suite-<run-id>-<attempt>.scope
```

The **outer** (`docker-<id>.scope`) envelope is what the fleet's per-repo lock cannot see; the
**inner** (`quay-ci-suite-*.scope`) name is what makes a specific CI run's suite attributable when
several are on the box at once.

Probe run 2026-11-06 on this host's **user manager** (systemd 255 — the same version the runner
container runs, see `.github/runner/Dockerfile`), verbatim:

```text
$ systemd-run --user --scope --collect --quiet --unit=quay-ci-suite-probe-1 \
    -p MemoryAccounting=yes -p OOMPolicy=continue bash -c 'cat /proc/self/cgroup'
0::/user.slice/user-1004.slice/user@1004.service/app.slice/quay-ci-suite-probe-1.scope
```

⚠️ That is the **host** user manager (`user-1004`, this operator), not the runner container's
(`user@0`). It proves the wrapper's mechanics (unit naming, `--scope`, `OOMPolicy=continue` accepted
by systemd 255) but NOT that a real CI run took that path — the reading that proves the latter is the
job log line `CI_SCOPE_CGROUP:` from a real run of `.github/workflows/ci.yml`.

## Known gaps (not covered by this document)

- The fleet rows are **knobs in a gitignored file** (`.quay/config.yml`): this document quotes the
  values as of 2026-11-06 and cannot detect them changing. `plugin/scripts/suite-params.ts` remains
  the reader; the per-host values themselves are outside version control by design (DIR-050).
- Other tenants (sources 2) have no declaration here at all — they are other projects' budgets.
- This document does not bound **memory**, only concurrent test workers.
