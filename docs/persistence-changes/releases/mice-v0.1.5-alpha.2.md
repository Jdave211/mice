---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.1.5-alpha.2."
kind: persistence-release
---

# Persistence release: mice-v0.1.5-alpha.2

English | [中文](mice-v0.1.5-alpha.2.zh.md)

## Summary

deliverables/presented and subagent/catalog are added. Feedback records gain optional category, feedback/record text becomes optional, and the writer format remains 3.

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
| Source tag | `mice-v0.1.5-alpha.2` |
| Source date | 2026-09-09T14:13:03.000Z |
| Release record | Release object present. |
| Previous release | [mice-v0.1.5-alpha.1](mice-v0.1.5-alpha.1.md) |
| Session writer version | 3 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->59 roots / 462 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.1.5-alpha.2.schema.json](mice-v0.1.5-alpha.2.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 3`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.5-alpha.2
previous: mice-v0.1.5-alpha.1
sessionFormatVersion: 3
changes:
  - root: event:deliverables/presented
    before: null
    after: 038998efdbc520615d1d04f80b8e92cd30881b51d71d1bc0961f1d9af0b63538
  - root: event:feedback/message-put
    before: 3863dddb1adf6047a7e65a94d775e419a4bbdee66f00026e27a8ca61e48c5861
    after: 597f9caaed23c9346ce360850440655fc642595840d7685384b28de5ff1ce6e0
  - root: event:feedback/record
    before: f48dbaa9146d16d20b40ab33c2c0ae2b60a3dd254425dd81b4fbbe4207c94462
    after: 10f28be45af5fe263e49bac30451511c51bd73bbb4403e645f30ef17c99b6c15
  - root: event:subagent/catalog
    before: null
    after: e04ad05522306943554de27a7df28224d39d93837b547ddc25179df2b1d5808a
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 4 changed roots and 5 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `event:deliverables/presented` | `root-added` | `not-required` |
| `event:feedback/message-put.data.item.category` | `optional-property-added` | `not-required` |
| `event:feedback/record.data.text` | `property-made-optional` | `not-required` |
| `event:feedback/record.data.category` | `optional-property-added` | `not-required` |
| `event:subagent/catalog` | `root-added` | `not-required` |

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
