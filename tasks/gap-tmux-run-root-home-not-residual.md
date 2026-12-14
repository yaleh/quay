---
id: gap-tmux-run-root-home-not-residual
title: tmux-leak-scan 将 full-suite-runner 自有的 run_root/home 误报为新残留
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

最近 8 小时 review 的两条 fan-in suite 日志均以 tmux leak scan 失败收尾：`# tests 6507 / # pass 6507 / # fail 1`，尾部指向 `/tmp/.../quay-run-<id>/home`；对应 before-run snapshot 为 0 matches。该路径是 `full-suite-runner.ts` 在自己的 run namespace 下有意建立的隔离 HOME，并由 `sweepRunNamespace` 在收尾回收，不是测试泄漏。当前 `tmux-leak-scan.sh` 的 namespaced `scan_matches()` 对 `${run_root}/*` 无差别列举，故把 runner 自有的 `home` 目录当成新残留。修复只调整 namespaced directory 扫描对这一个 runner-owned child 的归属判断；不得屏蔽其它 run-root 子目录或引用该 run root 的 tmux 进程。与已完成的 `gap-leak-residue-per-run-namespace-isolation` 相关但不同：该任务建立 per-run namespace 与扫描范围，本任务修正该范围内 runner-owned HOME 的误报。

## AC

- [ ] 在 `QUAY_RUN_ID` namespaced `--snapshot`/`--check` 下，run root 中只有 runner-owned `home/` 时判 clean；`node --test --test-reporter=tap plugin/test/tmux-leak-scan.test.mjs` 中有行为断言证明 home 被忽略而不是预先快照掩盖。
- [ ] 同一 namespaced `--check` 对 snapshot 后新建的另一个直接子目录仍以 exit 1 失败并点名该目录；以上述 tmux leak-scan 测试命令验证。
- [ ] 同一 namespaced `--check` 对 argv 引用该 run root 的 tmux 进程仍以 exit 1 失败并点名进程行；以上述 tmux leak-scan 测试命令验证。
- [ ] 未设置 `QUAY_RUN_ID` 时，历史 prefix 扫描仍会对新建的匹配前缀目录报 exit 1；以上述 tmux leak-scan 测试命令验证，且不改变 legacy/un-namespaced 范围。
- [ ] 在修复合入 develop 后的一条真实 full-suite-runner fan-in suite 日志中，suite-tail `tmux-leak-scan` 不再把该 run 的 `/home` 报为 NEW residual；保存该轮完整 tests/pass/fail 与扫描结尾（待外部）。

## DoD

真实落地须由 full-suite-runner 实际运行 suite 验证，而不只由隔离 fixture 证明：修复合入后，runner 自己建立并回收的 namespaced HOME 不触发 suite-tail 泄漏失败；同时 namespaced 真目录/进程负控和 legacy prefix 行为仍能触发失败。

## Touches

- plugin/scripts/tmux-leak-scan.sh
- plugin/test/tmux-leak-scan.test.mjs
- tasks/gap-tmux-run-root-home-not-residual.md