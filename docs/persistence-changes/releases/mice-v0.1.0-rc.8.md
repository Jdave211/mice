---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.1.0-rc.8."
kind: persistence-release
---

# Persistence release: mice-v0.1.0-rc.8

English | [中文](mice-v0.1.0-rc.8.zh.md)

## Summary

Four team/* events and the team-message user-message source variant are added; assistant/message gains optional interrupted. The writer format remains 0.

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
| Source tag | `mice-v0.1.0-rc.8` |
| Source date | 2026-08-19T15:11:50.000Z |
| Release record | Release object present. |
| Previous release | [mice-v0.1.0-rc.7](mice-v0.1.0-rc.7.md) |
| Session writer version | 0 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->51 roots / 403 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.1.0-rc.8.schema.json](mice-v0.1.0-rc.8.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.0-rc.8
previous: mice-v0.1.0-rc.7
sessionFormatVersion: 0
changes:
  - root: event:agent/inbox/spliced
    before: d6e023c821105238015f6efd2010f95aafb485cf40939ddfe88ed47d83357c25
    after: c27006051e678224f66135642ee0851a1835b4cd239e6af3bd49611c92a816f6
  - root: event:assistant/message
    before: a7ffbd39ef60aced7bb5a397204c84b610dac71605dd304ab43c7050ffff6d83
    after: 478cae24454e468c2394a53f36fe1d326239612d0f1ce5aa9ab9d6f5d7b72f75
  - root: event:session/title-llm-request
    before: adb62943fb79c1f5cf50eb578b1197ad33ffab485b7924c6cb03c2895ef27554
    after: 426c0aebd1284c5dce5744168edf81f49726b6756e0e2d4b2aa327b3a8faf5ed
  - root: event:team/member
    before: null
    after: 48b1eebaf32eec891d95d76025cf72b310bd736789b51469068857e4d3a6938c
  - root: event:team/message/delivered
    before: null
    after: 5aded4273970e9d37ce11a62aa43777b6240ceb549e1a0639c67159c34e8f37e
  - root: event:team/message/queued
    before: null
    after: 8e2f363d44a96b8b2e69cba903ba424820ab8c068ea3000d1f24c1e034a6a240
  - root: event:team/task
    before: null
    after: 69d74fddc13101f0c24c4448e78d2021ff4771d83b2bae69029224adaee87a36
  - root: event:user/message
    before: 43ce1a005ef8973aad9d1e553c2e6db6f0c4f448ad3e0467015964c2091ea287
    after: 556a4b68d357d66aba098c332f712195e816a5c4c769f20d94341c462876b3b5
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 8 changed roots and 8 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `event:agent/inbox/spliced.data.inserted[].source` | `union-variants-changed` | `review-required` |
| `event:assistant/message.data.interrupted` | `optional-property-added` | `not-required` |
| `event:session/title-llm-request.data.messages[].source` | `union-variants-changed` | `review-required` |
| `event:team/member` | `root-added` | `not-required` |
| `event:team/message/delivered` | `root-added` | `not-required` |
| `event:team/message/queued` | `root-added` | `not-required` |
| `event:team/task` | `root-added` | `not-required` |
| `event:user/message.data.source` | `union-variants-changed` | `review-required` |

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
