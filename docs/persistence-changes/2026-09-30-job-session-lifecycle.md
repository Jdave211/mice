---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-09-30-job-session-lifecycle

English | [中文](2026-09-30-job-session-lifecycle.zh.md)

## Summary

Records owned job registration and settlement with one unique JobId, original timestamps, creating tool calls, and producer completion reports.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-09-30-job-session-lifecycle
baseline: false
changes:
  - root: "event:job/registered"
    previous: null
    after: "999b23e9be2684f2bd1d1baa29429ab510389769b9cd46f806d39d7f51f42c45"
    decision: same-version
  - root: "event:job/settled"
    previous: null
    after: "a412d9d2d0c8dd5df177da885e90828747d8e24d50fd0db3b6a541127d3d32f5"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Adds required job event kinds without changing the Session envelope. New JobIds use a kind-prefixed UUID for both live controls and durable pairing; historical sessions receive no fabricated job history. Older builds reject unknown required events. producerReported describes completion-promise fulfillment, not verified resource release.

<a id="verification"></a>
## Verification

Registry and snapshot-normalizer tests cover causal order and unique JobIds. CLI and SDK snapshots verify registration, settlement, and notices during execution; the [job lifecycle contract](../subsystems/jobs.md#session-lifecycle-records) allows incomplete terminal history during application teardown.

<a id="dev-note"></a>
## Dev Note

None.
