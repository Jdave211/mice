---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.0.1-rc.2."
kind: persistence-release
---

# Persistence release: mice-v0.0.1-rc.2

English | [中文](mice-v0.0.1-rc.2.zh.md)

## Summary

The event envelope gains optional ignorable, and schedule/change plus four tool-workflow events are added. The writer format remains 0.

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
| Source tag | `mice-v0.0.1-rc.2` |
| Source date | 2026-08-11T15:04:55.000Z |
| Release record | Tag only; no release object. |
| Previous release | [mice-v0.0.1-rc.1](mice-v0.0.1-rc.1.md) |
| Session writer version | 0 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->47 roots / 374 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.0.1-rc.2.schema.json](mice-v0.0.1-rc.2.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.0.1-rc.2
previous: mice-v0.0.1-rc.1
sessionFormatVersion: 0
changes:
  - root: SessionEventEnvelope
    before: 7859cb7dc781dff375ef3ed39175779c2f3cb5913aec6f416e3f35ade0382333
    after: e06375da2611da1cbb301743cf853d79b30ee7840bf5b3890297f0322fd1e7e9
  - root: event:agent-preset/selected
    before: 7032782250fb879d3384667abab18b351865d6f25177cbd9b07a304406d89f77
    after: bbecec38a2e4a90141dd532dee60b9731d113a07909bfc5bb71d318a981c7764
  - root: event:agent/inbox/spliced
    before: a3e81a4010e7e93f18d0749405a49e444b5f677ef467ab80a69d208ab44eb1dd
    after: b660f0b628fd111f7022affde6a06556e63062bd41062d5e916b0250f7fbbbf0
  - root: event:approval/asked
    before: 4c9cd74fca88378235bc05b9686e2cf3635609217265092eff1881c53e0fd551
    after: f50af2b0562efd0679c441638b909595d03b1911584b6b94e27e568c37e68465
  - root: event:approval/decided
    before: 4365d56fd82f8c26b7c23fcaef9c2ff8168a14a483cef6300a09cacc74391f1b
    after: 74eecc640cd099efc906095537254649e49391eb345e32b0d083a558819b3b39
  - root: event:approval/policy
    before: 63b540734108dc4b90aa47281f1fccfdbdf4c58931f936c6f1e0e70747a441fc
    after: ba85e806c51f4547dc158018cb09dffb37eab8d7105d890e942bf6fa5721d193
  - root: event:assistant/chunk
    before: 3999178249d28e578b8eb0f57652742d257becd045ba200779691fc8f01af59a
    after: b1f7e855570589e61095b1cbe7a02b58f91794a13498ebbd88f1887d0b0d60cd
  - root: event:assistant/message
    before: 520254f529154bd3e67ae6a414d73bb75a2f79d9b485fce3e329a84e6158d5d8
    after: a7ffbd39ef60aced7bb5a397204c84b610dac71605dd304ab43c7050ffff6d83
  - root: event:command/done
    before: 15bce0b220165cbcaaef07440672633235d93539baf54c7eabd0d44357f27f96
    after: 88bb423389aab8f00260cbcf003b2854b725bdd3ca5b5031aa3294eee7e6b84b
  - root: event:command/run
    before: 6e071c8876c88dbc7ae0176d557adc2afa3eaa39fcb11c70bc81d9c864764202
    after: dd258cc3266bcfff27fdc716d33ed35a5e2e320dde3911f619dc19d5a4a582e7
  - root: event:compact/end
    before: c6bec7117cb4edeae630629cf3046f8fe2a6a06d2296c41349310d5f6f50ca29
    after: 3c4ee1ac5d84eff54ea7cf961310592cdd0460f1a54f61ebbd66b11c90b305bb
  - root: event:compact/prune
    before: 52bfc9466199c15fd0b15e1312a41686d4527464ddec14732feb3f00aa757371
    after: 9c8584a2218b4c40a23a612eb38bee5c0ff5b41d884ef3fc54acd38d51fb467e
  - root: event:compact/start
    before: f7161633f3a3db795190dc33be727f1bf26b512179adf30c6c489cfb92e9da5a
    after: b03a18fdf1ea0866f81fea3fad1b63aa20e95fa2d72276a5b227d0979c3dbfbf
  - root: event:compact/summary
    before: 953627d9816d4e520cc733ce8a51588b020594744bde9fd66580b43f36d8eb2f
    after: f75d837c3a1fccb1438b383d9d82aa67e6719cf7fd1fbdd3b1f268da60ba79ee
  - root: event:feedback/record
    before: 5cdbdebd013d1996ff4fe1b5d663c30b5ba708bca55aae986266a1a86688af2d
    after: f48dbaa9146d16d20b40ab33c2c0ae2b60a3dd254425dd81b4fbbe4207c94462
  - root: event:goal/change
    before: c3da003bee927cd416acd35ea7edfc44b03bc4081d1ea81afb3c2dddf6ab5c82
    after: 1f88e3c9430a5a137b579cffc38f837964ae3b10b20562daac0c4b7e54a92752
  - root: event:hook/invoked
    before: a326bb1f114bb8532b9bc988d9ba8f9d452dd55bbf3c1a8667abfbd6ac883603
    after: cb17a65c0030e4d43efb928d4f4f3b0db282d2851829cd42b27ac762490c2759
  - root: event:hook/result
    before: 854cf31daabd808f04f6202ec16b85dcef2e2ec96cdbe57f6e44b29e7c1f1060
    after: 6ba9a4cab8ed92f7b940723496d73b33c6d2278e316490f6805a3c920b72e23f
  - root: event:llm/retry
    before: d193d4f0b1aeca74734c1f3bdb3b0895f789ef22b0e5f1184f89aed5d5e671d2
    after: b0c9bd9e970ebd6232dfb41aee2feffa806060a6fbeecf5184c654db5c0b6a43
  - root: event:llm/retry-started
    before: 9d4e17eecdf4ea7582b894914135c86fadcc469682b36ebfc3e94c835a88d3d3
    after: f24eec659930ad98da9dbef964e8beb5fb687488ef2d770e1c2abafd02d35f80
  - root: event:permission/preset
    before: e31c6c84ec8c00ac8afcb9978ec9dc32e81876754fa252fe541a923de3b183aa
    after: 4d47a60ed3033203f8578586d45a3501d485d0cc10ecddc0377f08feb3cb8716
  - root: event:plan/mode
    before: f1df4f63fb156e477541db5ddb148eddf598c10027da538ceeb881e451522dac
    after: e18513b115716b6c09ce9191e0be88395f2ca51d13d92c03ccb31e15db3e6f05
  - root: event:request/context
    before: 180e3dd08913c3942f98ecd9750f613a498bc02dbda4589efe708895fcf7e685
    after: f19929e8dacfb741d5a10641cdf5ed7a4efab2871e8f112336b243c7df1abb0c
  - root: event:request/header
    before: 445bb8164a92785583560112284ff2e6a88c9e8772ba7b7797c3906f2b2e90f9
    after: b3935c317020b54768495ca2b9b33ff45c5f799422bbc3bf1d9a3956201f2b0b
  - root: event:sandbox/mode
    before: 7ca8cc27b23c2c18014bebac99bd31f3e9ce790f60e59243c10a61f3e1d744c0
    after: 4c7d8e3df004efd3a9c299846e8cdcd215d96d485b3289bdaaf1b0901b75dda6
  - root: event:schedule/change
    before: null
    after: 099b7291afa2eeddc2eeff7d6cdb29dbb15518095455a6dc045a430014f6f138
  - root: event:session/end-seed
    before: f9d0e638956d8105c683e720815a0aba3c0e0707d00f6b7b7b63de602db4650b
    after: aa97e681b31d637cea5fbb310d4edb7eb55462f814e2d9c1651a6592ea935e99
  - root: event:session/title
    before: 2dd85c2ca76cf0f7c9e6ff898d9e4d96fc71de4034309cb0d761dd1830715a1d
    after: a118ddf68ce3c7ff4f0894673a28656049b15bbe3b9501e6c67b887de5a94890
  - root: event:session/title-llm-request
    before: 555d0dbec15685d47e0392fc1ef7d2ec4a9559b1c8330b7f45c0ef251835e1cc
    after: 594806e9a06f1761defe431242783fa700df5df972e0c5d967fff739da6b6771
  - root: event:step/end
    before: 856c2a8cfdd0f445935d02612f0702ce4333ee716f66799b3b9092086860167a
    after: 05073e6159da8def695adb54f6c7f483fabcf838a75956d6236e51a777acfe46
  - root: event:step/start
    before: 2f11356e9e3d42e7346cf3f69a3b2354fe0708f96fc502527618886bf9fc5659
    after: 0fa72f0aef629794f0c301ed71c7dffbc8046384d30fb324bde0db2d7bd36469
  - root: event:subagent/descriptor
    before: 9cf198b8b01b46a1df3ea827bc1b1f3f5cb2766432439178299b5cfe99307661
    after: d4202722e28569b96ef580f11774384a171c31372d827601afb1e5438db023fd
  - root: event:todo/write
    before: dd13e1e32d41af7b394d627c51c13831f582439081e53a9c271b8ec0cd12bc5d
    after: 2ef9a971fc4af29a7449ed7502706a1cbb93b8191beb67c2e880cb8580615976
  - root: event:tool-workflow/agent-end
    before: null
    after: efc00bd3a1582bdf6ca986d18b828d51fe2a55abf43872adb4253917e8a1864c
  - root: event:tool-workflow/agent-start
    before: null
    after: 409e8bdd657e0e67cda35766aaec20ed39450de23ed929c357c31ac65fe6ff9f
  - root: event:tool-workflow/run-end
    before: null
    after: 302c0a2265deba6f1f06e1ebac869ee192e2e9cfbd17185fc705f3e4251eb553
  - root: event:tool-workflow/run-start
    before: null
    after: 74a60ebef455cc07b34a9dc400defa409c0c942863cce1e982f648f0adfa02c0
  - root: event:tool/call
    before: 8fdc8054e8af22a1a031fa3122fa2f1264ec52c115a8a7eb24c427ba319ae3e9
    after: f13b1894eede4b5a3f2f24eac12f2bc566a7ccd69dc28fa029b517b1b07c2ecd
  - root: event:tool/code-dispatch
    before: 9d11f5f2f9dd1fedb135781189ec603949517548deb0e5161472ab91a8588245
    after: 8d86ca9510bc9199e578ab0a704847116ed8d9b6b0deba07103c4c52d35d810f
  - root: event:tool/code-dispatch-start
    before: 3c102d8799c1812ea9e754f270880af407d4d13bbcb360b1243400dc91bc96db
    after: 1b0d87f86987110354061e89d2eb85ac1941096f095628012fb45d911ac39dc0
  - root: event:tool/result
    before: 69350796bfe0f5bf7f709ac14c22e4078689ac27678793756eab1c1c779cf6e0
    after: b45055f55f1517f70be33bfb5e2b6768cb60ce4e540cee847167a2e6808e3e19
  - root: event:turn/end
    before: e048f21b6d0f76848d2f28541c43e61304224d37aa9110cf2e92984dcc355b81
    after: 0ce76c49e0a94cc4e7593a22711abf2d97b66de17a0f7834fac70277a98ada03
  - root: event:turn/start
    before: d6f9f2875afa8561d3d60111c9b328ee71d0943d8bbeb92598a079a24eea6450
    after: 8e109854a3defe891e0248a56a353894d46025d235e1bdecbc7cd2bda26644db
  - root: event:user/message
    before: 17b68eed3782cef682bde126a972ba20a62159218e90bac47ad40a77063cdf44
    after: 29d24cffb29ea0a581d67aa4b2fa3fa4b87f42178c4251c261a1ddd2ecf50545
  - root: event:web/compat-search-llm-request
    before: ffb7b46ae8387da15c7395a513d9b565e1fecb2fae7b9332f5c98ea792b411ad
    after: ba45142ce01dd2af517bdea8ed54460999a04becbed7b0f792fac30019f70aec
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 45 changed roots and 48 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `SessionEventEnvelope` | `union-variants-changed` | `review-required` |
| `event:agent-preset/selected.ignorable` | `optional-property-added` | `review-required` |
| `event:agent/inbox/spliced.data.inserted[].source` | `union-variants-changed` | `review-required` |
| `event:agent/inbox/spliced.ignorable` | `optional-property-added` | `review-required` |
| `event:approval/asked.ignorable` | `optional-property-added` | `review-required` |
| `event:approval/decided.ignorable` | `optional-property-added` | `review-required` |
| `event:approval/policy.ignorable` | `optional-property-added` | `review-required` |
| `event:assistant/chunk.ignorable` | `optional-property-added` | `review-required` |
| `event:assistant/message.ignorable` | `optional-property-added` | `review-required` |
| `event:command/done.ignorable` | `optional-property-added` | `review-required` |
| `event:command/run.ignorable` | `optional-property-added` | `review-required` |
| `event:compact/end.ignorable` | `optional-property-added` | `review-required` |
| `event:compact/prune.ignorable` | `optional-property-added` | `review-required` |
| `event:compact/start.ignorable` | `optional-property-added` | `review-required` |
| `event:compact/summary.ignorable` | `optional-property-added` | `review-required` |
| `event:feedback/record.ignorable` | `optional-property-added` | `review-required` |
| `event:goal/change.ignorable` | `optional-property-added` | `review-required` |
| `event:hook/invoked.ignorable` | `optional-property-added` | `review-required` |
| `event:hook/result.ignorable` | `optional-property-added` | `review-required` |
| `event:llm/retry.ignorable` | `optional-property-added` | `review-required` |
| `event:llm/retry-started.ignorable` | `optional-property-added` | `review-required` |
| `event:permission/preset.ignorable` | `optional-property-added` | `review-required` |
| `event:plan/mode.ignorable` | `optional-property-added` | `review-required` |
| `event:request/context.ignorable` | `optional-property-added` | `review-required` |
| `event:request/header.ignorable` | `optional-property-added` | `review-required` |
| `event:sandbox/mode.ignorable` | `optional-property-added` | `review-required` |
| `event:schedule/change` | `root-added` | `not-required` |
| `event:session/end-seed.ignorable` | `optional-property-added` | `review-required` |
| `event:session/title.ignorable` | `optional-property-added` | `review-required` |
| `event:session/title-llm-request.data.messages[].source` | `union-variants-changed` | `review-required` |
| `event:session/title-llm-request.ignorable` | `optional-property-added` | `review-required` |
| `event:step/end.ignorable` | `optional-property-added` | `review-required` |
| `event:step/start.ignorable` | `optional-property-added` | `review-required` |
| `event:subagent/descriptor.ignorable` | `optional-property-added` | `review-required` |
| `event:todo/write.ignorable` | `optional-property-added` | `review-required` |
| `event:tool-workflow/agent-end` | `root-added` | `not-required` |
| `event:tool-workflow/agent-start` | `root-added` | `not-required` |
| `event:tool-workflow/run-end` | `root-added` | `not-required` |
| `event:tool-workflow/run-start` | `root-added` | `not-required` |
| `event:tool/call.ignorable` | `optional-property-added` | `review-required` |
| `event:tool/code-dispatch.ignorable` | `optional-property-added` | `review-required` |
| `event:tool/code-dispatch-start.ignorable` | `optional-property-added` | `review-required` |
| `event:tool/result.ignorable` | `optional-property-added` | `review-required` |
| `event:turn/end.ignorable` | `optional-property-added` | `review-required` |
| `event:turn/start.ignorable` | `optional-property-added` | `review-required` |
| `event:user/message.data.source` | `union-variants-changed` | `review-required` |
| `event:user/message.ignorable` | `optional-property-added` | `review-required` |
| `event:web/compat-search-llm-request.ignorable` | `optional-property-added` | `review-required` |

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
