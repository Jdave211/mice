---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-10-28-im-message-source

English | [中文](2026-10-28-im-message-source.zh.md)

## Summary

Adds the attribution-only `im` message source that `@mice-ai/mice-im` writes on the user messages it delivers into a hosted session, so readers can tell external IM input apart from owner input.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-10-28-im-message-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-19-cua-input-notices"
    after: "ad335ceb70baf24e4e8bd5aaa408cc4dd5c79644e5ecfd4a6601ab1e81274f9c"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-19-cua-input-notices"
    after: "b063659ccc34af52a258890143e01c34d2c09e857ebfe41cbfa24c93de97e593"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-19-cua-input-notices"
    after: "1457c68f4f70bd646073af70447dc5d44af4bd749cf521c37be9bc2716d24fff"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-19-cua-input-notices"
    after: "b969e296f6e2161c7551830c1af5bcbe2449ce41805154fc10bc57d9f9b8aa77"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The source carries only its `kind` and the `relay` context form. New readers admit a durable message source by its non-empty producer-owned `kind`, and Session replay derives the message without loading the IM producer. Old readers preserve an unknown producer source kind with its JSON metadata. No reader infers authority from the source: access decisions remain in the live IM service, and logs without IM input are unchanged.

<a id="verification"></a>
## Verification

pnpm exec vitest run scripts/im-persistence.spec.ts: 2 tests passed. They encode and strictly decode released V4 rows, restore them through the current catalog, and derive messages without loading the IM producer, once with an `{kind: 'im', form: 'relay'}` source and once without any IM source.

<a id="dev-note"></a>
## Dev Note

None.
