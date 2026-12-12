---
id: AC-946
title: 例程型驱动（goal/quality/meta）整体停摆 23 天无读数转红：谁、用哪条【循环外】通道报出来 — 退出条件
status: draft
kind: criterion
goal: GOAL-916
criterion: "/data/home/yale/.nvm/versions/node/v24.21.0/bin/node --no-warnings
  --experimental-strip-types /data/home/yale/work/quay/packages/quay/bin/quay.ts
  goal get GOAL-916 --store --root /data/home/yale/work/quay | grep -Eq
  '\"status\": \"(active|superseded)\"' || { echo 'GOAL-916 仍未裁定（draft）—— 认可某选项
  ⇒ goal write GOAL-916 --status active；否决 ⇒ --status superseded' >&2; exit 1;
  }"
expect: 该决策已被裁定：GOAL-916 离开 draft（active = 认可某选项；superseded = 否决）。draft 期间判据为假并写出成因。
origin: >-
  【要裁定什么】当 goal/quality/meta 三类例程驱动由一个 anchor 承载、而该 anchor
  停摆时，谁是【不在这个循环里】的观测者？可选通道各自的代价是什么？

  【选项与代价】① systemd user unit 承载 anchor + OnFailure/PushNotification
  通告：成本=必须先有『有意停摆』标记，否则会把人刻意停掉的循环读成故障并自动重启（与『deliberately stopped service
  是运维决定』相抵）；② 在已独立常驻的 `quay serve` 进程里比对六类 kind
  的载体年龄，超阈值置红并推送：成本=仍要有人看/有人订阅，且多一处跨进程耦合（anchor 与 serve 同机失联时一起失效）；③ 不新增机制，由
  manager/人按周期核 `quay driver status`：成本=占人注意力，23 天这类静默停摆会重复。

  【实测依据】drivers.meta.staleSecs = 2003789（meta-driver 机械采集于 2026-12-04T01:35:32Z）

  【为什么不能机械决定】本轮读数：drivers.goal / quality / meta 的载体 staleSecs = 2,003,694 /
  2,003,544 / 2,003,789（约 23 天，lastTs 全停在 2026-11-10T21:0xZ），同一时刻 promotion /
  worker / outer 只有 22 / 9 / 28 秒 ⇒ 三个例程型 kind 整体停摆 23 天，而其间没有任何读数转红（AC-945
  在此期间仍判 pass）。`.quay/goal-control.json` 记 halted:false（mtime 2026-09-07 后未变）⇒
  这不是登记过的停摆。唯一观测者 meta-driver 自身就在停摆集合内（硬规则 4b：自产的量判不了自己是否活着）；独立通道一条已在 AC-147 被判
  superseded（『改由后续裁定由 driver 承接』）。发生次数：1 次 /
  本窗口（只能查到这一次载体级停顿；历史读数在停摆期间无人采集，无法给出更早的计数 ⇒ 不把它抬成阻塞前置）。

  【怎么关闭】认可某个选项 ⇒ goal-store write <id> --status active；否决 ⇒ 保持 draft 或标
  superseded。
---
