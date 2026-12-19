---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.1.1-rc.2."
kind: persistence-release
---

# Persistence release: mice-v0.1.1-rc.2

English | [中文](mice-v0.1.1-rc.2.zh.md)

## Summary

permission/preset removes origin, while attachment records gain optional originalDimensions across the message and tool payloads that reference them. The writer format remains 0.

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
| Source tag | `mice-v0.1.1-rc.2` |
| Source date | 2026-08-21T12:03:37.000Z |
| Release record | Release object present. |
| Previous release | [mice-v0.1.1-rc.1](mice-v0.1.1-rc.1.md) |
| Session writer version | 0 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->51 roots / 404 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.1.1-rc.2.schema.json](mice-v0.1.1-rc.2.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.1-rc.2
previous: mice-v0.1.1-rc.1
sessionFormatVersion: 0
changes:
  - root: event:agent/inbox/spliced
    before: c27006051e678224f66135642ee0851a1835b4cd239e6af3bd49611c92a816f6
    after: 52c8199d712377d5df0d97f73f77e9cd1907b8e88f3feeb9e49b4595e653b779
  - root: event:assistant/chunk
    before: 2f18950f445c69867eb25131c15ef3a876b0058ae57d7da7a418cafcf90bd8c7
    after: a68d754e9b12d1d006ce376f9b7a0b214ae5a07dca5c95959e328fa4e4a4e354
  - root: event:assistant/message
    before: 478cae24454e468c2394a53f36fe1d326239612d0f1ce5aa9ab9d6f5d7b72f75
    after: 74752bb7c5c4edc3ccf33cc57033fb2286075cd0f898efc699f05a83e1c1bb21
  - root: event:compaction/summary
    before: b3a06785b7ccefe4bdb857f6bb513eeeacebdee79b43bf5198bc5d936aec7594
    after: 16c86f0e1e289ae0381e4e0922834b30ef646842844365f73c851adccc98a5b4
  - root: event:permission/preset
    before: 454a53a966b13b5d3aecfe089966e480f52e09291312c6058ee8c692eafc1a3d
    after: 4d47a60ed3033203f8578586d45a3501d485d0cc10ecddc0377f08feb3cb8716
  - root: event:session/title-llm-request
    before: 426c0aebd1284c5dce5744168edf81f49726b6756e0e2d4b2aa327b3a8faf5ed
    after: 86ef1ad30f7f06f4d2fc237b273d3746e0b8b79a288545425252e211f2dea58a
  - root: event:team/message/queued
    before: 8e2f363d44a96b8b2e69cba903ba424820ab8c068ea3000d1f24c1e034a6a240
    after: 31dda6c9cb4b52e5215b73a705f587603df557f5b890b6e27530ae03ab3bebce
  - root: event:tool/code-dispatch
    before: 8d86ca9510bc9199e578ab0a704847116ed8d9b6b0deba07103c4c52d35d810f
    after: 3c62c1391eee6eaad8b80aa2f4e614513ef5008b0f5327122209c921970ae7a6
  - root: event:tool/result
    before: b45055f55f1517f70be33bfb5e2b6768cb60ce4e540cee847167a2e6808e3e19
    after: b3c797fd94375f9b08f56c86bd1f8004f7869f84a360ac7b7de45961fc8dcc9b
  - root: event:user/message
    before: 556a4b68d357d66aba098c332f712195e816a5c4c769f20d94341c462876b3b5
    after: 53e48f76fa78a4dbafe45a91b33fa9cf4071cd296a1439b9adbc7de2dd6b1b53
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 10 changed roots and 11 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `event:agent/inbox/spliced.data.inserted[].content[].attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:assistant/chunk.data.chunk.block.attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:assistant/message.data.message.content[].attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:compaction/summary.data.rawOutput[].attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:compaction/summary.data.summary[].attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:permission/preset.data.origin` | `property-removed` | `review-required` |
| `event:session/title-llm-request.data.messages[].content[].attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:team/message/queued.data.message.content[].attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:tool/code-dispatch.data.content[].attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:tool/result.data.message.content[0].content[].attachment.originalDimensions` | `optional-property-added` | `not-required` |
| `event:user/message.data.content[].attachment.originalDimensions` | `optional-property-added` | `not-required` |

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
