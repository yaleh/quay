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

### 实现（本轮落地）

`tmux-leak-scan.sh` 新增 `namespaced_dirs()`：namespaced 目录枚举在【扫描根就是 runner 自己的命名空间】（`QUAY_RUN_ID` 派生）时，按【精确路径】剔除唯一一个 runner-owned child `${run_root}/home`；`--scope` 测试子根不剔除（observed ≠ owned），proc 半边完全不过滤（argv 引用 run root 的 tmux 仍是泄漏）。`scan_matches()` 与 absolute 分支共用该函数（单一真相源，无第二份枚举）。

判据不是「快照里有没有」而是「谁拥有」：rounds 108/109（2026-12-13）同为 `# tests 6507 / # pass 6507` 仅此门红并点名 `quay-run-…/home`，round 111 同代码绿 ⇒ 基线在那两轮未收录该路径（日志已剪枝，**成因未证实**，`<repo>/.quay/tmux-leak-scan.snapshot` 是共享且依赖写入时刻的嫌疑，但这是假说不是结论）。因此修法不依赖基线可复现性。

## AC

- [x] 在 `QUAY_RUN_ID` namespaced `--snapshot`/`--check` 下，run root 中只有 runner-owned `home/` 时判 clean；`node --test --test-reporter=tap plugin/test/tmux-leak-scan.test.mjs` 中有行为断言证明 home 被忽略而不是预先快照掩盖。（AC1：home 在【0-match 快照之后】创建仍判 clean；该测试对修前脚本 `not ok`、修后 `ok`，已作负控）
- [x] 同一 namespaced `--check` 对 snapshot 后新建的另一个直接子目录仍以 exit 1 失败并点名该目录；以上述 tmux leak-scan 测试命令验证。（AC2：`leakscan-residue-sibling` 被点名，同时断言 home 不出现在判定里）
- [x] 同一 namespaced `--check` 对 argv 引用该 run root 的 tmux 进程仍以 exit 1 失败并点名进程行；以上述 tmux leak-scan 测试命令验证。（AC3：真实 tmux server `-S <run_root>/probe-sock/…`，断言 stderr 含 `^\d+ tmux ` 且含 run root 的进程行）
- [x] 未设置 `QUAY_RUN_ID` 时，历史 prefix 扫描仍会对新建的匹配前缀目录报 exit 1；以上述 tmux leak-scan 测试命令验证，且不改变 legacy/un-namespaced 范围。（AC4：新建 `skv-…` 目录被点名；同测试断言 `quay-run-…/home` 不在 legacy 范围内）
- [ ] 在修复合入 develop 后的一条真实 full-suite-runner fan-in suite 日志中，suite-tail `tmux-leak-scan` 不再把该 run 的 `/home` 报为 NEW residual；保存该轮完整 tests/pass/fail 与扫描结尾（待外部）。

## DoD

真实落地须由 full-suite-runner 实际运行 suite 验证，而不只由隔离 fixture 证明：修复合入后，runner 自己建立并回收的 namespaced HOME 不触发 suite-tail 泄漏失败；同时 namespaced 真目录/进程负控和 legacy prefix 行为仍能触发失败。

## Dark axes (ADR-007)

- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 (files=735 edges=2184, gateLayerViolations=0, kernelViolations=0)

## Touches

- plugin/scripts/tmux-leak-scan.sh
- plugin/test/tmux-leak-scan.test.mjs
- tasks/gap-tmux-run-root-home-not-residual.md