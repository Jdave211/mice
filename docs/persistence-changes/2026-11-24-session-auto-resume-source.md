---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-24-session-auto-resume-source

English | [中文](2026-11-24-session-auto-resume-source.zh.md)

## Summary

Adds the `session-auto-resume` message source kind, which the optional Session auto-resume bundle writes on the continuation `user/message` it sends to a Session a Host restart interrupted.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-24-session-auto-resume-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-todo-reminder-source"
    after: "8c7da535cb6096ba2639fe27b60c04556bb205a63262751559e83fc3fd1b6718"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-todo-reminder-source"
    after: "a152e9630906e7d04fb44428e3facd23a9de76c623ee6010453dc1090fdfda35"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-todo-reminder-source"
    after: "5139d624dad2fb6c7bbb6490650cea74503fcf93944b4374c82b2a8c592a398d"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-todo-reminder-source"
    after: "ecbee3f0587c320c48158324c9e1c0c81cb166e4bfcaafa74f142761030e700a"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid; no existing variant changes. MessageSource is merge-extensible and every reader falls through an unknown kind: model request reconstruction keeps the message as user input, and the Web Chat shows it as a generic Turn-trigger row titled “Execution requested”. An older reader therefore interprets a newer log safely, and a newer reader reads every older log unchanged.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/experimental/session-auto-resume: the Loader composition test resumes an interrupted Session through the production agent loop, and the model request carries the continuation message with source kind session-auto-resume.

<a id="dev-note"></a>
## Dev Note

None.
