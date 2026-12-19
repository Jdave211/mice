---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.0.1-rc.3."
kind: persistence-release
---

# Persistence release: mice-v0.0.1-rc.3

English | [中文](mice-v0.0.1-rc.3.zh.md)

## Summary

The four compact/* event keys become compaction/*; user-message source kind workspace-instructions becomes agent-instructions, and hook dialect claude becomes claude-code. These literal and event-key changes occur while the writer format remains 0.

## Table of Contents

- [Release evidence](#evidence)
- [Declaration](#declaration)
- [Structural changes](#changes)
- [Verification](#verification)
- [Dev Note](#dev-note)

-----

<a id="evidence"></a>
## Release evidence

This approximate backfill supports reading and format validation; it is not a contemporaneous compatibility acknowledgement. See the [archive reference](README.md) for extraction and coverage limits.

| Item | Recorded value |
|---|---|
| Source tag | `mice-v0.0.1-rc.3` |
| Source date | 2026-08-12T20:18:26.000Z |
| Release record | Tag only; no release object. |
| Previous release | [mice-v0.0.1-rc.2](mice-v0.0.1-rc.2.md) |
| Session writer version | 0 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->47 roots / 374 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.0.1-rc.3.schema.json](mice-v0.0.1-rc.3.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.0.1-rc.3
previous: mice-v0.0.1-rc.2
sessionFormatVersion: 0
changes:
  - root: event:agent/inbox/spliced
    before: b660f0b628fd111f7022affde6a06556e63062bd41062d5e916b0250f7fbbbf0
    after: d6e023c821105238015f6efd2010f95aafb485cf40939ddfe88ed47d83357c25
  - root: event:compact/end
    before: 3c4ee1ac5d84eff54ea7cf961310592cdd0460f1a54f61ebbd66b11c90b305bb
    after: null
  - root: event:compact/prune
    before: 9c8584a2218b4c40a23a612eb38bee5c0ff5b41d884ef3fc54acd38d51fb467e
    after: null
  - root: event:compact/start
    before: b03a18fdf1ea0866f81fea3fad1b63aa20e95fa2d72276a5b227d0979c3dbfbf
    after: null
  - root: event:compact/summary
    before: f75d837c3a1fccb1438b383d9d82aa67e6719cf7fd1fbdd3b1f268da60ba79ee
    after: null
  - root: event:compaction/end
    before: null
    after: 1517791d2dd7e908211f4216c2a68ecfa8c4cbcca44ee4031581883806fda3e7
  - root: event:compaction/prune
    before: null
    after: 57638cbb01c9038bc4763a55ade8baa603cad1b23613365bc818e671e349960a
  - root: event:compaction/start
    before: null
    after: 7628ae135ed25b5cd739a514684c293f5d7426f112d7aa23bef5eeaf92167f64
  - root: event:compaction/summary
    before: null
    after: b3a06785b7ccefe4bdb857f6bb513eeeacebdee79b43bf5198bc5d936aec7594
  - root: event:hook/invoked
    before: cb17a65c0030e4d43efb928d4f4f3b0db282d2851829cd42b27ac762490c2759
    after: ab0379bcd1fa8210cef78c7406977cc379d681c8a99665fe6a58b404c50873a0
  - root: event:session/title-llm-request
    before: 594806e9a06f1761defe431242783fa700df5df972e0c5d967fff739da6b6771
    after: adb62943fb79c1f5cf50eb578b1197ad33ffab485b7924c6cb03c2895ef27554
  - root: event:user/message
    before: 29d24cffb29ea0a581d67aa4b2fa3fa4b87f42178c4251c261a1ddd2ecf50545
    after: 43ce1a005ef8973aad9d1e553c2e6db6f0c4f448ad3e0467015964c2091ea287
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 12 changed roots and 12 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `event:agent/inbox/spliced.data.inserted[].source.kind` | `type-changed` | `review-required` |
| `event:compact/end` | `root-removed` | `review-required` |
| `event:compact/prune` | `root-removed` | `review-required` |
| `event:compact/start` | `root-removed` | `review-required` |
| `event:compact/summary` | `root-removed` | `review-required` |
| `event:compaction/end` | `root-added` | `not-required` |
| `event:compaction/prune` | `root-added` | `not-required` |
| `event:compaction/start` | `root-added` | `not-required` |
| `event:compaction/summary` | `root-added` | `not-required` |
| `event:hook/invoked.data.dialect` | `type-changed` | `review-required` |
| `event:session/title-llm-request.data.messages[].source.kind` | `type-changed` | `review-required` |
| `event:user/message.data.source.kind` | `type-changed` | `review-required` |

<!-- persistence-release-changes:end -->

<a id="verification"></a>
## Verification

Extraction passed canonical-graph, root-digest, and reachable-type-digest validation, permitting the original optional `surfaceOp` only for historical surface events. The in-tree check reconstructs each tag from its predecessor and verifies before/after values, snapshot coverage, and bilingual machine declarations.

```sh
pnpm run verify-persistence-releases
```

<a id="dev-note"></a>
## Dev Note

None.
