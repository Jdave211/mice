---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.1.2-alpha.1."
kind: persistence-release
---

# Persistence release: mice-v0.1.2-alpha.1

English | [中文](mice-v0.1.2-alpha.1.zh.md)

## Summary

The envelope removes ignorable, request/header gains optional startsSeries and the series reason, and model-selection, subagent model-policy, and delivery-acceptance events are added. The writer format remains 0 despite these structural changes.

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
| Source tag | `mice-v0.1.2-alpha.1` |
| Source date | 2026-08-27T16:57:43.000Z |
| Release record | Release object present. |
| Previous release | [mice-v0.1.1-rc.2](mice-v0.1.1-rc.2.md) |
| Session writer version | 0 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->54 roots / 417 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.1.2-alpha.1.schema.json](mice-v0.1.2-alpha.1.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.2-alpha.1
previous: mice-v0.1.1-rc.2
sessionFormatVersion: 0
changes:
  - root: SessionEventEnvelope
    before: e06375da2611da1cbb301743cf853d79b30ee7840bf5b3890297f0322fd1e7e9
    after: 7859cb7dc781dff375ef3ed39175779c2f3cb5913aec6f416e3f35ade0382333
  - root: event:agent-preset/selected
    before: bbecec38a2e4a90141dd532dee60b9731d113a07909bfc5bb71d318a981c7764
    after: 7032782250fb879d3384667abab18b351865d6f25177cbd9b07a304406d89f77
  - root: event:agent/inbox/spliced
    before: 52c8199d712377d5df0d97f73f77e9cd1907b8e88f3feeb9e49b4595e653b779
    after: 42df0749994c13b35409a7a5fde23fbb8ce882ecccd4771e078988f8bf406c0e
  - root: event:approval/asked
    before: f50af2b0562efd0679c441638b909595d03b1911584b6b94e27e568c37e68465
    after: 4c9cd74fca88378235bc05b9686e2cf3635609217265092eff1881c53e0fd551
  - root: event:approval/decided
    before: 74eecc640cd099efc906095537254649e49391eb345e32b0d083a558819b3b39
    after: 4365d56fd82f8c26b7c23fcaef9c2ff8168a14a483cef6300a09cacc74391f1b
  - root: event:approval/policy
    before: ba85e806c51f4547dc158018cb09dffb37eab8d7105d890e942bf6fa5721d193
    after: 63b540734108dc4b90aa47281f1fccfdbdf4c58931f936c6f1e0e70747a441fc
  - root: event:assistant/chunk
    before: a68d754e9b12d1d006ce376f9b7a0b214ae5a07dca5c95959e328fa4e4a4e354
    after: 1e38def0ef45212900bc407453e4018cc6bfb2169fb589d987c2794bec06e322
  - root: event:assistant/message
    before: 74752bb7c5c4edc3ccf33cc57033fb2286075cd0f898efc699f05a83e1c1bb21
    after: 368d294ebb16e55e7acf417c7df2508cbecdb4ff5374a8ebef72df0c67a775c0
  - root: event:command/done
    before: 88bb423389aab8f00260cbcf003b2854b725bdd3ca5b5031aa3294eee7e6b84b
    after: 15bce0b220165cbcaaef07440672633235d93539baf54c7eabd0d44357f27f96
  - root: event:command/run
    before: dd258cc3266bcfff27fdc716d33ed35a5e2e320dde3911f619dc19d5a4a582e7
    after: 6e071c8876c88dbc7ae0176d557adc2afa3eaa39fcb11c70bc81d9c864764202
  - root: event:compaction/end
    before: 1517791d2dd7e908211f4216c2a68ecfa8c4cbcca44ee4031581883806fda3e7
    after: 2bfe4f43e61fd9dcde7250f0e0c51188dac189e4ffb2c54d588bfd202f3f2424
  - root: event:compaction/prune
    before: 57638cbb01c9038bc4763a55ade8baa603cad1b23613365bc818e671e349960a
    after: 0ad20e2caee7abc0a6c4fc97119a84ca89c0719bfdf634030a7e1e6730bc4ef7
  - root: event:compaction/start
    before: 7628ae135ed25b5cd739a514684c293f5d7426f112d7aa23bef5eeaf92167f64
    after: 974224fdba1270a5f664c1345a88f9924d0961264afa7970b38c6772b217563d
  - root: event:compaction/summary
    before: 16c86f0e1e289ae0381e4e0922834b30ef646842844365f73c851adccc98a5b4
    after: 9527e67af3e9ff6c13bfe3faf422733772e66f167e0d6eb747710f8ad67177d5
  - root: event:feedback/record
    before: f48dbaa9146d16d20b40ab33c2c0ae2b60a3dd254425dd81b4fbbe4207c94462
    after: 5cdbdebd013d1996ff4fe1b5d663c30b5ba708bca55aae986266a1a86688af2d
  - root: event:goal/change
    before: 1f88e3c9430a5a137b579cffc38f837964ae3b10b20562daac0c4b7e54a92752
    after: c3da003bee927cd416acd35ea7edfc44b03bc4081d1ea81afb3c2dddf6ab5c82
  - root: event:hook/invoked
    before: ab0379bcd1fa8210cef78c7406977cc379d681c8a99665fe6a58b404c50873a0
    after: 9f78620ec2e7a4665e1c24adf149df98384fc0a98750ebc602d98376ca16cf43
  - root: event:hook/result
    before: 6ba9a4cab8ed92f7b940723496d73b33c6d2278e316490f6805a3c920b72e23f
    after: 854cf31daabd808f04f6202ec16b85dcef2e2ec96cdbe57f6e44b29e7c1f1060
  - root: event:llm/retry
    before: b0c9bd9e970ebd6232dfb41aee2feffa806060a6fbeecf5184c654db5c0b6a43
    after: d193d4f0b1aeca74734c1f3bdb3b0895f789ef22b0e5f1184f89aed5d5e671d2
  - root: event:llm/retry-started
    before: f24eec659930ad98da9dbef964e8beb5fb687488ef2d770e1c2abafd02d35f80
    after: 9d4e17eecdf4ea7582b894914135c86fadcc469682b36ebfc3e94c835a88d3d3
  - root: event:model/selection
    before: null
    after: 1a524c40216f5af8c68869724aed49162af5d64b99757f89f61da570ef4056dd
  - root: event:permission/preset
    before: 4d47a60ed3033203f8578586d45a3501d485d0cc10ecddc0377f08feb3cb8716
    after: e31c6c84ec8c00ac8afcb9978ec9dc32e81876754fa252fe541a923de3b183aa
  - root: event:plan/mode
    before: e18513b115716b6c09ce9191e0be88395f2ca51d13d92c03ccb31e15db3e6f05
    after: f1df4f63fb156e477541db5ddb148eddf598c10027da538ceeb881e451522dac
  - root: event:request/context
    before: f19929e8dacfb741d5a10641cdf5ed7a4efab2871e8f112336b243c7df1abb0c
    after: 180e3dd08913c3942f98ecd9750f613a498bc02dbda4589efe708895fcf7e685
  - root: event:request/header
    before: b3935c317020b54768495ca2b9b33ff45c5f799422bbc3bf1d9a3956201f2b0b
    after: b2bca36ecfc06ac7d8c9d343014d519965fef8768d83b192d4073196b1e333ec
  - root: event:sandbox/mode
    before: 4c7d8e3df004efd3a9c299846e8cdcd215d96d485b3289bdaaf1b0901b75dda6
    after: 7ca8cc27b23c2c18014bebac99bd31f3e9ce790f60e59243c10a61f3e1d744c0
  - root: event:schedule/change
    before: 099b7291afa2eeddc2eeff7d6cdb29dbb15518095455a6dc045a430014f6f138
    after: ad67002a075ab0b9e7b86cda5041ecd9800281b7ae269ff371d4a3b919b7541c
  - root: event:session-log-compat/delivery-accepted
    before: null
    after: d466d495850b83ad180e831a73c8df7632818effb189344d38d7d2234100bb56
  - root: event:session/end-seed
    before: aa97e681b31d637cea5fbb310d4edb7eb55462f814e2d9c1651a6592ea935e99
    after: f9d0e638956d8105c683e720815a0aba3c0e0707d00f6b7b7b63de602db4650b
  - root: event:session/title
    before: a118ddf68ce3c7ff4f0894673a28656049b15bbe3b9501e6c67b887de5a94890
    after: 2dd85c2ca76cf0f7c9e6ff898d9e4d96fc71de4034309cb0d761dd1830715a1d
  - root: event:session/title-llm-request
    before: 86ef1ad30f7f06f4d2fc237b273d3746e0b8b79a288545425252e211f2dea58a
    after: 3325a188aa0a506c9f1ac22959f6e8ddcce42f11a14ab146864f947501fdcc53
  - root: event:step/end
    before: 05073e6159da8def695adb54f6c7f483fabcf838a75956d6236e51a777acfe46
    after: 856c2a8cfdd0f445935d02612f0702ce4333ee716f66799b3b9092086860167a
  - root: event:step/start
    before: 0fa72f0aef629794f0c301ed71c7dffbc8046384d30fb324bde0db2d7bd36469
    after: 2f11356e9e3d42e7346cf3f69a3b2354fe0708f96fc502527618886bf9fc5659
  - root: event:subagent/descriptor
    before: d4202722e28569b96ef580f11774384a171c31372d827601afb1e5438db023fd
    after: 62e19ac1a559ac74b465dd0b4a884921d0238d6bfeaf5a1200c88b48aa08ffc1
  - root: event:subagent/model-selection-policy
    before: null
    after: 2c941a991002871e38e6f304c6800f9db1b9658c97dafc34b4516195389bc4d7
  - root: event:team/member
    before: 48b1eebaf32eec891d95d76025cf72b310bd736789b51469068857e4d3a6938c
    after: 2915ea8575cef35e2e3cf3b3dbe3ce5762858d283b6dd4c03b99282c7d1a9d61
  - root: event:team/message/delivered
    before: 5aded4273970e9d37ce11a62aa43777b6240ceb549e1a0639c67159c34e8f37e
    after: 075fd42dbb4741feb15c10b34224f9fc010b5efae0d1770777aa4254ca466e89
  - root: event:team/message/queued
    before: 31dda6c9cb4b52e5215b73a705f587603df557f5b890b6e27530ae03ab3bebce
    after: 14520d28e13669d1e6cec5dd65b4c687af8b150f701c7071b9749262f2029a40
  - root: event:team/task
    before: 69d74fddc13101f0c24c4448e78d2021ff4771d83b2bae69029224adaee87a36
    after: 698038fb32252c053db62c74a6af0acbf425e05aaeca434c30ebfe3fe526751f
  - root: event:todo/write
    before: 2ef9a971fc4af29a7449ed7502706a1cbb93b8191beb67c2e880cb8580615976
    after: dd13e1e32d41af7b394d627c51c13831f582439081e53a9c271b8ec0cd12bc5d
  - root: event:tool-workflow/agent-end
    before: efc00bd3a1582bdf6ca986d18b828d51fe2a55abf43872adb4253917e8a1864c
    after: 912db7633f2c38b0dce8f2a415c8f404040574f5884b2a0eb3a2c593d945fb74
  - root: event:tool-workflow/agent-start
    before: 409e8bdd657e0e67cda35766aaec20ed39450de23ed929c357c31ac65fe6ff9f
    after: 1331078da8916e0a1a6170c1a4501fbb7b33894159c30c67b3a45daaca6be070
  - root: event:tool-workflow/run-end
    before: 302c0a2265deba6f1f06e1ebac869ee192e2e9cfbd17185fc705f3e4251eb553
    after: c9e9ff885aff8338864d8fa03fbc30f25a5fb44ac2c3905e50220085585a8d9d
  - root: event:tool-workflow/run-start
    before: 74a60ebef455cc07b34a9dc400defa409c0c942863cce1e982f648f0adfa02c0
    after: cdf043c186f2fe6c6818b1c4edc85f69d3472c8bfef0fa377cfaf406dd6475b8
  - root: event:tool/call
    before: f13b1894eede4b5a3f2f24eac12f2bc566a7ccd69dc28fa029b517b1b07c2ecd
    after: 8fdc8054e8af22a1a031fa3122fa2f1264ec52c115a8a7eb24c427ba319ae3e9
  - root: event:tool/code-dispatch
    before: 3c62c1391eee6eaad8b80aa2f4e614513ef5008b0f5327122209c921970ae7a6
    after: 20cc32d97929ca9cbf43e36a13c84ab84fd39c0a7204a06bd0a3ce12ad5bb1cc
  - root: event:tool/code-dispatch-start
    before: 1b0d87f86987110354061e89d2eb85ac1941096f095628012fb45d911ac39dc0
    after: 3c102d8799c1812ea9e754f270880af407d4d13bbcb360b1243400dc91bc96db
  - root: event:tool/result
    before: b3c797fd94375f9b08f56c86bd1f8004f7869f84a360ac7b7de45961fc8dcc9b
    after: c7ab21021556318e7dc33754679ba5b03e34e6ed460c2c10e9f1018076115cef
  - root: event:turn/end
    before: 0ce76c49e0a94cc4e7593a22711abf2d97b66de17a0f7834fac70277a98ada03
    after: e048f21b6d0f76848d2f28541c43e61304224d37aa9110cf2e92984dcc355b81
  - root: event:turn/start
    before: 8e109854a3defe891e0248a56a353894d46025d235e1bdecbc7cd2bda26644db
    after: d6f9f2875afa8561d3d60111c9b328ee71d0943d8bbeb92598a079a24eea6450
  - root: event:user/message
    before: 53e48f76fa78a4dbafe45a91b33fa9cf4071cd296a1439b9adbc7de2dd6b1b53
    after: 9492b51c89c366341e1b569f19b2cff0f6c20788caccf3c927867dd348f89253
  - root: event:web/compat-search-llm-request
    before: ba45142ce01dd2af517bdea8ed54460999a04becbed7b0f792fac30019f70aec
    after: ffb7b46ae8387da15c7395a513d9b565e1fecb2fae7b9332f5c98ea792b411ad
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 52 changed roots and 61 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `SessionEventEnvelope` | `union-variants-changed` | `review-required` |
| `event:agent-preset/selected.ignorable` | `property-removed` | `review-required` |
| `event:agent/inbox/spliced.data.inserted[].source` | `union-variants-changed` | `review-required` |
| `event:agent/inbox/spliced.ignorable` | `property-removed` | `review-required` |
| `event:approval/asked.ignorable` | `property-removed` | `review-required` |
| `event:approval/decided.ignorable` | `property-removed` | `review-required` |
| `event:approval/policy.ignorable` | `property-removed` | `review-required` |
| `event:assistant/chunk.data.chunk.usage.totalTokens` | `optional-property-added` | `not-required` |
| `event:assistant/chunk.ignorable` | `property-removed` | `review-required` |
| `event:assistant/message.data.usage.totalTokens` | `optional-property-added` | `not-required` |
| `event:assistant/message.ignorable` | `property-removed` | `review-required` |
| `event:command/done.ignorable` | `property-removed` | `review-required` |
| `event:command/run.ignorable` | `property-removed` | `review-required` |
| `event:compaction/end.ignorable` | `property-removed` | `review-required` |
| `event:compaction/prune.ignorable` | `property-removed` | `review-required` |
| `event:compaction/start.ignorable` | `property-removed` | `review-required` |
| `event:compaction/summary.data.usage.totalTokens` | `optional-property-added` | `not-required` |
| `event:compaction/summary.ignorable` | `property-removed` | `review-required` |
| `event:feedback/record.ignorable` | `property-removed` | `review-required` |
| `event:goal/change.ignorable` | `property-removed` | `review-required` |
| `event:hook/invoked.ignorable` | `property-removed` | `review-required` |
| `event:hook/result.ignorable` | `property-removed` | `review-required` |
| `event:llm/retry.ignorable` | `property-removed` | `review-required` |
| `event:llm/retry-started.ignorable` | `property-removed` | `review-required` |
| `event:model/selection` | `root-added` | `not-required` |
| `event:permission/preset.ignorable` | `property-removed` | `review-required` |
| `event:plan/mode.ignorable` | `property-removed` | `review-required` |
| `event:request/context.ignorable` | `property-removed` | `review-required` |
| `event:request/header.data.reason` | `union-variants-changed` | `review-required` |
| `event:request/header.data.startsSeries` | `optional-property-added` | `not-required` |
| `event:request/header.ignorable` | `property-removed` | `review-required` |
| `event:sandbox/mode.ignorable` | `property-removed` | `review-required` |
| `event:schedule/change.ignorable` | `property-removed` | `review-required` |
| `event:session-log-compat/delivery-accepted` | `root-added` | `not-required` |
| `event:session/end-seed.ignorable` | `property-removed` | `review-required` |
| `event:session/title.ignorable` | `property-removed` | `review-required` |
| `event:session/title-llm-request.data.messages[].source` | `union-variants-changed` | `review-required` |
| `event:session/title-llm-request.ignorable` | `property-removed` | `review-required` |
| `event:step/end.ignorable` | `property-removed` | `review-required` |
| `event:step/start.ignorable` | `property-removed` | `review-required` |
| `event:subagent/descriptor.data.agentReasoningEffort` | `optional-property-added` | `not-required` |
| `event:subagent/descriptor.ignorable` | `property-removed` | `review-required` |
| `event:subagent/model-selection-policy` | `root-added` | `not-required` |
| `event:team/member.ignorable` | `property-removed` | `review-required` |
| `event:team/message/delivered.ignorable` | `property-removed` | `review-required` |
| `event:team/message/queued.ignorable` | `property-removed` | `review-required` |
| `event:team/task.ignorable` | `property-removed` | `review-required` |
| `event:todo/write.ignorable` | `property-removed` | `review-required` |
| `event:tool-workflow/agent-end.ignorable` | `property-removed` | `review-required` |
| `event:tool-workflow/agent-start.ignorable` | `property-removed` | `review-required` |
| `event:tool-workflow/run-end.ignorable` | `property-removed` | `review-required` |
| `event:tool-workflow/run-start.ignorable` | `property-removed` | `review-required` |
| `event:tool/call.ignorable` | `property-removed` | `review-required` |
| `event:tool/code-dispatch.ignorable` | `property-removed` | `review-required` |
| `event:tool/code-dispatch-start.ignorable` | `property-removed` | `review-required` |
| `event:tool/result.ignorable` | `property-removed` | `review-required` |
| `event:turn/end.ignorable` | `property-removed` | `review-required` |
| `event:turn/start.ignorable` | `property-removed` | `review-required` |
| `event:user/message.data.source` | `union-variants-changed` | `review-required` |
| `event:user/message.ignorable` | `property-removed` | `review-required` |
| `event:web/compat-search-llm-request.ignorable` | `property-removed` | `review-required` |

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
