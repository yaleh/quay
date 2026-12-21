---
id: AC-1024
title: GOAL-923 的 role carrier 判据必须绑定生效模板的行为与当前地址：跑 generateProfilesContent +
  role-coverage checker，而不是 grep 已迁空的 packages/quay/src/init.ts
status: achieved
kind: criterion
goal: GOAL-923
criterion: node --experimental-strip-types --input-type=module -e 'import
  {generateProfilesContent} from
  "./packages/quay/src/init/profiles-carrier.ts";const
  t=generateProfilesContent("acme");const
  miss=["semantic-extractor","report-synthesizer"].filter(r=>!new
  RegExp("^  "+r+":","m").test(t));if(miss.length){console.error("init template
  lacks "+miss.join(","));process.exit(1)}console.log("roles-present")' && node
  --test plugin/test/profiles-role-coverage-check.test.mjs
expect: exit 0 means the init template that quay init actually emits declares
  both batch-job roles and the role-coverage checker (including its
  constant-role arm) is green; moving the template again breaks the behavior arm
  instead of a stale path literal.
origin: "divergences.AC-1013 verdict=fail: \"UNMET: role carrier/init generator
  missing packages/quay/src/init.ts:report-synthesizer\" — while the shipped
  template's current home packages/quay/src/init/profiles-carrier.ts declares
  both roles (generateProfilesContent + its comment: the template used to live
  in src/init.ts), and plugin/test/profiles-role-coverage-check.test.mjs itself
  documents that seam as the template's home. The capability holds; the
  criterion's file address is stale. This proposal only DECLARES the replacement
  — retiring/amending AC-1013 remains a human decision."
activatedAt: 2026-12-20T16:26:26.351Z
statusLog:
  - at: 2026-12-20T16:26:26.351Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-20T20:50:30.240Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-1013
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-20T16:26:26.351Z
---
