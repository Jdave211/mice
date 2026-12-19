---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.1.3-alpha.1."
kind: persistence-release
---

# Persistence release: mice-v0.1.3-alpha.1

English | [中文](mice-v0.1.3-alpha.1.zh.md)

## Summary

The writer format advances from 0 to 2 across these tags: the JSONL header replaces seedLength with required isSeeded, and session/end-seed gains optional inherited. assistant/chunk is removed, assistant/attempt is added, and assistant/message gains a required stream array. Team event payload versions advance from 1 to 2, alongside changes to shared content types and optional capturedFormatVersion/sessionFormatVersion metadata.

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
| Source tag | `mice-v0.1.3-alpha.1` |
| Source date | 2026-09-04T09:16:23.000Z |
| Release record | Release object present. |
| Previous release | [mice-v0.1.2-rc.1](mice-v0.1.2-rc.1.md) |
| Session writer version | 2 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->54 roots / 425 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.1.3-alpha.1.schema.json](mice-v0.1.3-alpha.1.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 2`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.3-alpha.1
previous: mice-v0.1.2-rc.1
sessionFormatVersion: 2
changes:
  - root: JsonlHeaderLine
    before: ac0e674595c8895adbae439ac0747598dc00b018c409b89e83f4f63718696134
    after: 3cfaeb197bfe461e36cee8e6c9578918c91255dd2da0cebce2f1a3b625505409
  - root: SessionHeader
    before: 1800dbea5b23c71315c2abb71c56acc5a7ef025d145dfa289de32d7820b6aa98
    after: 69e43889ec864d570effe884516603bdcf8c52b9359e580ea0355448b365d482
  - root: event:agent/inbox/spliced
    before: d73c47909eacb7047574330045bac6717e6aed1d18a7a41534fd69a0c6440908
    after: da3383334b493763894271120f674bb1d3b1efd92e180cbc0d795a9306dd510d
  - root: event:assistant/attempt
    before: null
    after: 7f6d0eed2cadd5d27659ea01b4261611d5a696c488474d80a6197f34ad26eb01
  - root: event:assistant/chunk
    before: 34a8849c4579987c123dcbd38cddbf957f9d0c8148731db20f89eeb3b5e6f6d8
    after: null
  - root: event:assistant/message
    before: 4a25cffed8bc29d49782149985378ec76ab77d8647373492ca686f56d9000122
    after: 89799a056e2e2ee8a9c4521f1384983b36ae69fe2e7769b6f82f35f7b9992a17
  - root: event:compaction/summary
    before: 15812b798c50f7dc554d21131359f603c7ed9bf0c1a351de826ad32ad5cf3b25
    after: edada6c896f185c7157b1007c874f9908286412f11ab2526b81d1789b3ec567c
  - root: event:session-log-compat/delivery-accepted
    before: b6cc5f1e3cd9f3c7a2af161d79069da454b88478d1342af79abd6d96023a623b
    after: 1bf83d9592cfdd81d9cf83d2149141e728bcd51aa16411b95b7d712670663ce8
  - root: event:session/end-seed
    before: aa97e681b31d637cea5fbb310d4edb7eb55462f814e2d9c1651a6592ea935e99
    after: 7ff329333ffef1babca0bfe078c936442aead7ab426ca03e473c2ddbd606eff4
  - root: event:session/title-llm-request
    before: 0c9503d10e7cf6a41e0e90673718765187a74ad0a53b5b2e67bd9ae628d64994
    after: a9c8a70d02986def0574459ab159bd42e301f546bcd835d72174892ac3a463fb
  - root: event:team/member
    before: 48b1eebaf32eec891d95d76025cf72b310bd736789b51469068857e4d3a6938c
    after: 2aad163f6be3efedecc8833136ad0b7f01e4a164601b021b1238f99177545efa
  - root: event:team/message/delivered
    before: 5aded4273970e9d37ce11a62aa43777b6240ceb549e1a0639c67159c34e8f37e
    after: 276cf49e413c85c97d33d693568fb9a896aa7c5ed41352a296c4fb8919b765c4
  - root: event:team/message/queued
    before: 31dda6c9cb4b52e5215b73a705f587603df557f5b890b6e27530ae03ab3bebce
    after: a9b3eb3e6989b033a8e4113a6fc43c0d311f05a0b251622847cd4464fae09a7e
  - root: event:team/task
    before: 69d74fddc13101f0c24c4448e78d2021ff4771d83b2bae69029224adaee87a36
    after: fe91759b256d49d8fae29b05ed5300443c47a2fc704f4e54847630be7588a1d4
  - root: event:tool/code-dispatch
    before: 3c62c1391eee6eaad8b80aa2f4e614513ef5008b0f5327122209c921970ae7a6
    after: c70ff21f0e39a6649647d822ac11fbd80b67af0f866c425644fa5bc1e053085b
  - root: event:tool/result
    before: b3c797fd94375f9b08f56c86bd1f8004f7869f84a360ac7b7de45961fc8dcc9b
    after: cc19e2438933deb871efbf017265ebb9e76591e082045a31ef6deb137b0b173b
  - root: event:user/message
    before: d47223bd407bc5edc4bd2a2c29386b5354cb1fdc7398348d9e2825f61fa34d1f
    after: 4d87128d2ff5d54fbc25ee9b8ad9ec241843324a0bd761a3e4a419cb45069095
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 17 changed roots and 25 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `JsonlHeaderLine.seedLength` | `property-removed` | `review-required` |
| `JsonlHeaderLine.isSeeded` | `required-property-added` | `review-required` |
| `SessionHeader.version` | `type-changed` | `review-required` |
| `event:agent/inbox/spliced.data.inserted[].content[]` | `union-variants-changed` | `review-required` |
| `event:agent/inbox/spliced.data.inserted[].source.references[].capturedFormatVersion` | `optional-property-added` | `not-required` |
| `event:assistant/attempt` | `root-added` | `not-required` |
| `event:assistant/chunk` | `root-removed` | `review-required` |
| `event:assistant/message.data.message.content[]` | `union-variants-changed` | `review-required` |
| `event:assistant/message.data.stream` | `required-property-added` | `review-required` |
| `event:compaction/summary.data` | `union-variants-changed` | `review-required` |
| `event:session-log-compat/delivery-accepted.data.sessionFormatVersion` | `optional-property-added` | `not-required` |
| `event:session/end-seed.data.inherited` | `optional-property-added` | `not-required` |
| `event:session/end-seed.data` | `index-signature-changed` | `review-required` |
| `event:session/title-llm-request.data.messages[].content[]` | `union-variants-changed` | `review-required` |
| `event:session/title-llm-request.data.messages[].source.references[].capturedFormatVersion` | `optional-property-added` | `not-required` |
| `event:team/member.data.version` | `type-changed` | `review-required` |
| `event:team/message/delivered.data.version` | `type-changed` | `review-required` |
| `event:team/message/queued.data.message.content[]` | `union-variants-changed` | `review-required` |
| `event:team/message/queued.data.message.delivery` | `property-removed` | `review-required` |
| `event:team/message/queued.data.version` | `type-changed` | `review-required` |
| `event:team/task.data.version` | `type-changed` | `review-required` |
| `event:tool/code-dispatch.data.content[]` | `union-variants-changed` | `review-required` |
| `event:tool/result.data.message.content[0].content[]` | `union-variants-changed` | `review-required` |
| `event:user/message.data.content[]` | `union-variants-changed` | `review-required` |
| `event:user/message.data.source.references[].capturedFormatVersion` | `optional-property-added` | `not-required` |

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
