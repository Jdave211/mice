---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.0.1-rc.1."
kind: persistence-release
---

# Persistence release: mice-v0.0.1-rc.1

English | [中文](mice-v0.0.1-rc.1.zh.md)

## Summary

This is the earliest available MICE alpha/rc tag and establishes the historical baseline: 42 persistence roots and writer format 0.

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
| Source tag | `mice-v0.0.1-rc.1` |
| Source date | 2026-08-10T19:25:09.000Z |
| Release record | Tag only; no release object. |
| Previous release | Earliest available prerelease tag; no earlier comparison input. |
| Session writer version | 0 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->42 roots / 341 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.0.1-rc.1.schema.json](mice-v0.0.1-rc.1.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.0.1-rc.1
previous: null
sessionFormatVersion: 0
changes:
  - root: JsonlHeaderLine
    before: null
    after: ac0e674595c8895adbae439ac0747598dc00b018c409b89e83f4f63718696134
  - root: SessionEventEnvelope
    before: null
    after: 7859cb7dc781dff375ef3ed39175779c2f3cb5913aec6f416e3f35ade0382333
  - root: SessionHeader
    before: null
    after: a6126c18bf262035ffe092be048dc4e43ba2c9b04c962499eec1b345e600c922
  - root: event:agent-preset/selected
    before: null
    after: 7032782250fb879d3384667abab18b351865d6f25177cbd9b07a304406d89f77
  - root: event:agent/inbox/spliced
    before: null
    after: a3e81a4010e7e93f18d0749405a49e444b5f677ef467ab80a69d208ab44eb1dd
  - root: event:approval/asked
    before: null
    after: 4c9cd74fca88378235bc05b9686e2cf3635609217265092eff1881c53e0fd551
  - root: event:approval/decided
    before: null
    after: 4365d56fd82f8c26b7c23fcaef9c2ff8168a14a483cef6300a09cacc74391f1b
  - root: event:approval/policy
    before: null
    after: 63b540734108dc4b90aa47281f1fccfdbdf4c58931f936c6f1e0e70747a441fc
  - root: event:assistant/chunk
    before: null
    after: 3999178249d28e578b8eb0f57652742d257becd045ba200779691fc8f01af59a
  - root: event:assistant/message
    before: null
    after: 520254f529154bd3e67ae6a414d73bb75a2f79d9b485fce3e329a84e6158d5d8
  - root: event:command/done
    before: null
    after: 15bce0b220165cbcaaef07440672633235d93539baf54c7eabd0d44357f27f96
  - root: event:command/run
    before: null
    after: 6e071c8876c88dbc7ae0176d557adc2afa3eaa39fcb11c70bc81d9c864764202
  - root: event:compact/end
    before: null
    after: c6bec7117cb4edeae630629cf3046f8fe2a6a06d2296c41349310d5f6f50ca29
  - root: event:compact/prune
    before: null
    after: 52bfc9466199c15fd0b15e1312a41686d4527464ddec14732feb3f00aa757371
  - root: event:compact/start
    before: null
    after: f7161633f3a3db795190dc33be727f1bf26b512179adf30c6c489cfb92e9da5a
  - root: event:compact/summary
    before: null
    after: 953627d9816d4e520cc733ce8a51588b020594744bde9fd66580b43f36d8eb2f
  - root: event:feedback/record
    before: null
    after: 5cdbdebd013d1996ff4fe1b5d663c30b5ba708bca55aae986266a1a86688af2d
  - root: event:goal/change
    before: null
    after: c3da003bee927cd416acd35ea7edfc44b03bc4081d1ea81afb3c2dddf6ab5c82
  - root: event:hook/invoked
    before: null
    after: a326bb1f114bb8532b9bc988d9ba8f9d452dd55bbf3c1a8667abfbd6ac883603
  - root: event:hook/result
    before: null
    after: 854cf31daabd808f04f6202ec16b85dcef2e2ec96cdbe57f6e44b29e7c1f1060
  - root: event:llm/retry
    before: null
    after: d193d4f0b1aeca74734c1f3bdb3b0895f789ef22b0e5f1184f89aed5d5e671d2
  - root: event:llm/retry-started
    before: null
    after: 9d4e17eecdf4ea7582b894914135c86fadcc469682b36ebfc3e94c835a88d3d3
  - root: event:permission/preset
    before: null
    after: e31c6c84ec8c00ac8afcb9978ec9dc32e81876754fa252fe541a923de3b183aa
  - root: event:plan/mode
    before: null
    after: f1df4f63fb156e477541db5ddb148eddf598c10027da538ceeb881e451522dac
  - root: event:request/context
    before: null
    after: 180e3dd08913c3942f98ecd9750f613a498bc02dbda4589efe708895fcf7e685
  - root: event:request/header
    before: null
    after: 445bb8164a92785583560112284ff2e6a88c9e8772ba7b7797c3906f2b2e90f9
  - root: event:sandbox/mode
    before: null
    after: 7ca8cc27b23c2c18014bebac99bd31f3e9ce790f60e59243c10a61f3e1d744c0
  - root: event:session/end-seed
    before: null
    after: f9d0e638956d8105c683e720815a0aba3c0e0707d00f6b7b7b63de602db4650b
  - root: event:session/title
    before: null
    after: 2dd85c2ca76cf0f7c9e6ff898d9e4d96fc71de4034309cb0d761dd1830715a1d
  - root: event:session/title-llm-request
    before: null
    after: 555d0dbec15685d47e0392fc1ef7d2ec4a9559b1c8330b7f45c0ef251835e1cc
  - root: event:step/end
    before: null
    after: 856c2a8cfdd0f445935d02612f0702ce4333ee716f66799b3b9092086860167a
  - root: event:step/start
    before: null
    after: 2f11356e9e3d42e7346cf3f69a3b2354fe0708f96fc502527618886bf9fc5659
  - root: event:subagent/descriptor
    before: null
    after: 9cf198b8b01b46a1df3ea827bc1b1f3f5cb2766432439178299b5cfe99307661
  - root: event:todo/write
    before: null
    after: dd13e1e32d41af7b394d627c51c13831f582439081e53a9c271b8ec0cd12bc5d
  - root: event:tool/call
    before: null
    after: 8fdc8054e8af22a1a031fa3122fa2f1264ec52c115a8a7eb24c427ba319ae3e9
  - root: event:tool/code-dispatch
    before: null
    after: 9d11f5f2f9dd1fedb135781189ec603949517548deb0e5161472ab91a8588245
  - root: event:tool/code-dispatch-start
    before: null
    after: 3c102d8799c1812ea9e754f270880af407d4d13bbcb360b1243400dc91bc96db
  - root: event:tool/result
    before: null
    after: 69350796bfe0f5bf7f709ac14c22e4078689ac27678793756eab1c1c779cf6e0
  - root: event:turn/end
    before: null
    after: e048f21b6d0f76848d2f28541c43e61304224d37aa9110cf2e92984dcc355b81
  - root: event:turn/start
    before: null
    after: d6f9f2875afa8561d3d60111c9b328ee71d0943d8bbeb92598a079a24eea6450
  - root: event:user/message
    before: null
    after: 17b68eed3782cef682bde126a972ba20a62159218e90bac47ad40a77063cdf44
  - root: event:web/compat-search-llm-request
    before: null
    after: ffb7b46ae8387da15c7395a513d9b565e1fecb2fae7b9332f5c98ea792b411ad
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

This entry establishes the historical comparison starting point. Its declaration lists every extracted root; it makes no compatibility judgment about earlier versions.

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
