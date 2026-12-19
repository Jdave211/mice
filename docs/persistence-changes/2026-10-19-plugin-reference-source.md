---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-10-19-plugin-reference-source

English | [中文](2026-10-19-plugin-reference-source.zh.md)

## Summary

Adds a plugin-reference user-message source kind for Host-injected plugin context.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-10-19-plugin-reference-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-10-28-im-message-source"
    after: "266d372bf6a9c05de26b7fcc291899c659eff2c4cf8c7af8eb14846a475a8c25"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-10-28-im-message-source"
    after: "1cf44e20b1b311c99d2dbba1674aa2bbf3ce57d297a1ae9073701eb645904d69"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-10-28-im-message-source"
    after: "335381774ff307b9d5af8dc20010369a050da4f3b95efcd2f97686d3ef06dee8"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-10-28-im-message-source"
    after: "d38fb4d3d7e1529c2216f39332a945756726f3af7b0413f8811b414b77fcd71a"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid. Message sources are an open map; readers that do not know plugin-reference treat the message by role and content and do not need its metadata. New writers emit it only for the one context message appended after a citing user message, and no existing record changes meaning.

<a id="verification"></a>
## Verification

npx vitest run packages/boot/plugin-manager/tests/plugin-reference.spec.ts: 12 tests passed; npx vitest run packages/client/ui-plugin-manager/tests/plugin-reference.client.spec.tsx: 10 tests passed; pnpm run test:gui: 10799 tests passed; pnpm run typecheck: 5 gates passed.

<a id="dev-note"></a>
## Dev Note

None.
