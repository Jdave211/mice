---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.1.2-alpha.4."
kind: persistence-release
---

# Persistence release: mice-v0.1.2-alpha.4

English | [中文](mice-v0.1.2-alpha.4.zh.md)

## Summary

The logical SessionHeader replaces optional seedLength with required isSeeded, while the physical JSONL header still declares seedLength. The subagent-report and coordinator user-message source variants become agent-message. The writer format remains 0.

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
| Source tag | `mice-v0.1.2-alpha.4` |
| Source date | 2026-09-01T15:37:26.000Z |
| Release record | Release object present. |
| Previous release | [mice-v0.1.2-alpha.3](mice-v0.1.2-alpha.3.md) |
| Session writer version | 0 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->54 roots / 415 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.1.2-alpha.4.schema.json](mice-v0.1.2-alpha.4.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.2-alpha.4
previous: mice-v0.1.2-alpha.3
sessionFormatVersion: 0
changes:
  - root: SessionHeader
    before: a6126c18bf262035ffe092be048dc4e43ba2c9b04c962499eec1b345e600c922
    after: 1800dbea5b23c71315c2abb71c56acc5a7ef025d145dfa289de32d7820b6aa98
  - root: event:agent/inbox/spliced
    before: ef24ca66491e8279789f5458d284e2d9bd96555019d80d16e1fbcc43a0f2af41
    after: d73c47909eacb7047574330045bac6717e6aed1d18a7a41534fd69a0c6440908
  - root: event:session/title-llm-request
    before: 4e2974b4bf6853bf2c06a7549a7e52fbcb0e91a9d6d064a9aab49b4ce582bac1
    after: 0c9503d10e7cf6a41e0e90673718765187a74ad0a53b5b2e67bd9ae628d64994
  - root: event:user/message
    before: 8c9f78a2be433baeebade9bfb3452b2c62ae64ddce9172426e65bd27eb32bce5
    after: d47223bd407bc5edc4bd2a2c29386b5354cb1fdc7398348d9e2825f61fa34d1f
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 4 changed roots and 5 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `SessionHeader.seedLength` | `property-removed` | `review-required` |
| `SessionHeader.isSeeded` | `required-property-added` | `review-required` |
| `event:agent/inbox/spliced.data.inserted[].source` | `union-variants-changed` | `review-required` |
| `event:session/title-llm-request.data.messages[].source` | `union-variants-changed` | `review-required` |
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
