---
description: "Retrospective Session persistence types and adjacent-release changes for mice-v0.1.2-alpha.2."
kind: persistence-release
---

# Persistence release: mice-v0.1.2-alpha.2

English | [中文](mice-v0.1.2-alpha.2.zh.md)

## Summary

The envelope restores optional ignorable. The writer format remains 0.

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
| Source tag | `mice-v0.1.2-alpha.2` |
| Source date | 2026-08-30T13:37:53.000Z |
| Release record | Release object present. |
| Previous release | [mice-v0.1.2-alpha.1](mice-v0.1.2-alpha.1.md) |
| Session writer version | 0 |
| Reconstructed inventory | <!-- persistence-release-inventory:start -->54 roots / 417 types<!-- persistence-release-inventory:end --> |
| This snapshot | [mice-v0.1.2-alpha.2.schema.json](mice-v0.1.2-alpha.2.schema.json) |

Source evidence for the writer version constant at this tag:

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## Declaration

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.2-alpha.2
previous: mice-v0.1.2-alpha.1
sessionFormatVersion: 0
changes:
  - root: SessionEventEnvelope
    before: 7859cb7dc781dff375ef3ed39175779c2f3cb5913aec6f416e3f35ade0382333
    after: e06375da2611da1cbb301743cf853d79b30ee7840bf5b3890297f0322fd1e7e9
  - root: event:agent-preset/selected
    before: 7032782250fb879d3384667abab18b351865d6f25177cbd9b07a304406d89f77
    after: bbecec38a2e4a90141dd532dee60b9731d113a07909bfc5bb71d318a981c7764
  - root: event:agent/inbox/spliced
    before: 42df0749994c13b35409a7a5fde23fbb8ce882ecccd4771e078988f8bf406c0e
    after: ef24ca66491e8279789f5458d284e2d9bd96555019d80d16e1fbcc43a0f2af41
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
    before: 1e38def0ef45212900bc407453e4018cc6bfb2169fb589d987c2794bec06e322
    after: 34a8849c4579987c123dcbd38cddbf957f9d0c8148731db20f89eeb3b5e6f6d8
  - root: event:assistant/message
    before: 368d294ebb16e55e7acf417c7df2508cbecdb4ff5374a8ebef72df0c67a775c0
    after: 4a25cffed8bc29d49782149985378ec76ab77d8647373492ca686f56d9000122
  - root: event:command/done
    before: 15bce0b220165cbcaaef07440672633235d93539baf54c7eabd0d44357f27f96
    after: 88bb423389aab8f00260cbcf003b2854b725bdd3ca5b5031aa3294eee7e6b84b
  - root: event:command/run
    before: 6e071c8876c88dbc7ae0176d557adc2afa3eaa39fcb11c70bc81d9c864764202
    after: dd258cc3266bcfff27fdc716d33ed35a5e2e320dde3911f619dc19d5a4a582e7
  - root: event:compaction/end
    before: 2bfe4f43e61fd9dcde7250f0e0c51188dac189e4ffb2c54d588bfd202f3f2424
    after: 1517791d2dd7e908211f4216c2a68ecfa8c4cbcca44ee4031581883806fda3e7
  - root: event:compaction/prune
    before: 0ad20e2caee7abc0a6c4fc97119a84ca89c0719bfdf634030a7e1e6730bc4ef7
    after: 57638cbb01c9038bc4763a55ade8baa603cad1b23613365bc818e671e349960a
  - root: event:compaction/start
    before: 974224fdba1270a5f664c1345a88f9924d0961264afa7970b38c6772b217563d
    after: 7628ae135ed25b5cd739a514684c293f5d7426f112d7aa23bef5eeaf92167f64
  - root: event:compaction/summary
    before: 9527e67af3e9ff6c13bfe3faf422733772e66f167e0d6eb747710f8ad67177d5
    after: 15812b798c50f7dc554d21131359f603c7ed9bf0c1a351de826ad32ad5cf3b25
  - root: event:feedback/record
    before: 5cdbdebd013d1996ff4fe1b5d663c30b5ba708bca55aae986266a1a86688af2d
    after: f48dbaa9146d16d20b40ab33c2c0ae2b60a3dd254425dd81b4fbbe4207c94462
  - root: event:goal/change
    before: c3da003bee927cd416acd35ea7edfc44b03bc4081d1ea81afb3c2dddf6ab5c82
    after: 1f88e3c9430a5a137b579cffc38f837964ae3b10b20562daac0c4b7e54a92752
  - root: event:hook/invoked
    before: 9f78620ec2e7a4665e1c24adf149df98384fc0a98750ebc602d98376ca16cf43
    after: ab0379bcd1fa8210cef78c7406977cc379d681c8a99665fe6a58b404c50873a0
  - root: event:hook/result
    before: 854cf31daabd808f04f6202ec16b85dcef2e2ec96cdbe57f6e44b29e7c1f1060
    after: 6ba9a4cab8ed92f7b940723496d73b33c6d2278e316490f6805a3c920b72e23f
  - root: event:llm/retry
    before: d193d4f0b1aeca74734c1f3bdb3b0895f789ef22b0e5f1184f89aed5d5e671d2
    after: b0c9bd9e970ebd6232dfb41aee2feffa806060a6fbeecf5184c654db5c0b6a43
  - root: event:llm/retry-started
    before: 9d4e17eecdf4ea7582b894914135c86fadcc469682b36ebfc3e94c835a88d3d3
    after: f24eec659930ad98da9dbef964e8beb5fb687488ef2d770e1c2abafd02d35f80
  - root: event:model/selection
    before: 1a524c40216f5af8c68869724aed49162af5d64b99757f89f61da570ef4056dd
    after: e850a6391360617a7655117cc687c887c968ad1f220338266f3ea0930d6563fe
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
    before: b2bca36ecfc06ac7d8c9d343014d519965fef8768d83b192d4073196b1e333ec
    after: ec422d91d62e60dd6b7703ce25c0d14708ed7a641cc39038364d1d182b120525
  - root: event:sandbox/mode
    before: 7ca8cc27b23c2c18014bebac99bd31f3e9ce790f60e59243c10a61f3e1d744c0
    after: 4c7d8e3df004efd3a9c299846e8cdcd215d96d485b3289bdaaf1b0901b75dda6
  - root: event:schedule/change
    before: ad67002a075ab0b9e7b86cda5041ecd9800281b7ae269ff371d4a3b919b7541c
    after: 099b7291afa2eeddc2eeff7d6cdb29dbb15518095455a6dc045a430014f6f138
  - root: event:session-log-compat/delivery-accepted
    before: d466d495850b83ad180e831a73c8df7632818effb189344d38d7d2234100bb56
    after: b6cc5f1e3cd9f3c7a2af161d79069da454b88478d1342af79abd6d96023a623b
  - root: event:session/end-seed
    before: f9d0e638956d8105c683e720815a0aba3c0e0707d00f6b7b7b63de602db4650b
    after: aa97e681b31d637cea5fbb310d4edb7eb55462f814e2d9c1651a6592ea935e99
  - root: event:session/title
    before: 2dd85c2ca76cf0f7c9e6ff898d9e4d96fc71de4034309cb0d761dd1830715a1d
    after: a118ddf68ce3c7ff4f0894673a28656049b15bbe3b9501e6c67b887de5a94890
  - root: event:session/title-llm-request
    before: 3325a188aa0a506c9f1ac22959f6e8ddcce42f11a14ab146864f947501fdcc53
    after: 4e2974b4bf6853bf2c06a7549a7e52fbcb0e91a9d6d064a9aab49b4ce582bac1
  - root: event:step/end
    before: 856c2a8cfdd0f445935d02612f0702ce4333ee716f66799b3b9092086860167a
    after: 05073e6159da8def695adb54f6c7f483fabcf838a75956d6236e51a777acfe46
  - root: event:step/start
    before: 2f11356e9e3d42e7346cf3f69a3b2354fe0708f96fc502527618886bf9fc5659
    after: 0fa72f0aef629794f0c301ed71c7dffbc8046384d30fb324bde0db2d7bd36469
  - root: event:subagent/descriptor
    before: 62e19ac1a559ac74b465dd0b4a884921d0238d6bfeaf5a1200c88b48aa08ffc1
    after: e1880b276c03e58cb0fbe2cda087da44f14f18ba7a305765ef19aeec6cd9781a
  - root: event:subagent/model-selection-policy
    before: 2c941a991002871e38e6f304c6800f9db1b9658c97dafc34b4516195389bc4d7
    after: 153278def73cbf68d79656900c1a06679728a26a27ffe3e1058f7a51ac672d72
  - root: event:team/member
    before: 2915ea8575cef35e2e3cf3b3dbe3ce5762858d283b6dd4c03b99282c7d1a9d61
    after: 48b1eebaf32eec891d95d76025cf72b310bd736789b51469068857e4d3a6938c
  - root: event:team/message/delivered
    before: 075fd42dbb4741feb15c10b34224f9fc010b5efae0d1770777aa4254ca466e89
    after: 5aded4273970e9d37ce11a62aa43777b6240ceb549e1a0639c67159c34e8f37e
  - root: event:team/message/queued
    before: 14520d28e13669d1e6cec5dd65b4c687af8b150f701c7071b9749262f2029a40
    after: 31dda6c9cb4b52e5215b73a705f587603df557f5b890b6e27530ae03ab3bebce
  - root: event:team/task
    before: 698038fb32252c053db62c74a6af0acbf425e05aaeca434c30ebfe3fe526751f
    after: 69d74fddc13101f0c24c4448e78d2021ff4771d83b2bae69029224adaee87a36
  - root: event:todo/write
    before: dd13e1e32d41af7b394d627c51c13831f582439081e53a9c271b8ec0cd12bc5d
    after: 2ef9a971fc4af29a7449ed7502706a1cbb93b8191beb67c2e880cb8580615976
  - root: event:tool-workflow/agent-end
    before: 912db7633f2c38b0dce8f2a415c8f404040574f5884b2a0eb3a2c593d945fb74
    after: efc00bd3a1582bdf6ca986d18b828d51fe2a55abf43872adb4253917e8a1864c
  - root: event:tool-workflow/agent-start
    before: 1331078da8916e0a1a6170c1a4501fbb7b33894159c30c67b3a45daaca6be070
    after: 409e8bdd657e0e67cda35766aaec20ed39450de23ed929c357c31ac65fe6ff9f
  - root: event:tool-workflow/run-end
    before: c9e9ff885aff8338864d8fa03fbc30f25a5fb44ac2c3905e50220085585a8d9d
    after: 302c0a2265deba6f1f06e1ebac869ee192e2e9cfbd17185fc705f3e4251eb553
  - root: event:tool-workflow/run-start
    before: cdf043c186f2fe6c6818b1c4edc85f69d3472c8bfef0fa377cfaf406dd6475b8
    after: 74a60ebef455cc07b34a9dc400defa409c0c942863cce1e982f648f0adfa02c0
  - root: event:tool/call
    before: 8fdc8054e8af22a1a031fa3122fa2f1264ec52c115a8a7eb24c427ba319ae3e9
    after: f13b1894eede4b5a3f2f24eac12f2bc566a7ccd69dc28fa029b517b1b07c2ecd
  - root: event:tool/code-dispatch
    before: 20cc32d97929ca9cbf43e36a13c84ab84fd39c0a7204a06bd0a3ce12ad5bb1cc
    after: 3c62c1391eee6eaad8b80aa2f4e614513ef5008b0f5327122209c921970ae7a6
  - root: event:tool/code-dispatch-start
    before: 3c102d8799c1812ea9e754f270880af407d4d13bbcb360b1243400dc91bc96db
    after: 1b0d87f86987110354061e89d2eb85ac1941096f095628012fb45d911ac39dc0
  - root: event:tool/result
    before: c7ab21021556318e7dc33754679ba5b03e34e6ed460c2c10e9f1018076115cef
    after: b3c797fd94375f9b08f56c86bd1f8004f7869f84a360ac7b7de45961fc8dcc9b
  - root: event:turn/end
    before: e048f21b6d0f76848d2f28541c43e61304224d37aa9110cf2e92984dcc355b81
    after: 0ce76c49e0a94cc4e7593a22711abf2d97b66de17a0f7834fac70277a98ada03
  - root: event:turn/start
    before: d6f9f2875afa8561d3d60111c9b328ee71d0943d8bbeb92598a079a24eea6450
    after: 8e109854a3defe891e0248a56a353894d46025d235e1bdecbc7cd2bda26644db
  - root: event:user/message
    before: 9492b51c89c366341e1b569f19b2cff0f6c20788caccf3c927867dd348f89253
    after: 8c9f78a2be433baeebade9bfb3452b2c62ae64ddce9172426e65bd27eb32bce5
  - root: event:web/compat-search-llm-request
    before: ffb7b46ae8387da15c7395a513d9b565e1fecb2fae7b9332f5c98ea792b411ad
    after: ba45142ce01dd2af517bdea8ed54460999a04becbed7b0f792fac30019f70aec
```

<a id="changes"></a>
## Structural changes

<!-- persistence-release-changes:start -->

Detected 52 changed roots and 52 structural differences. The review requirement below is calculated using current rules for comparison only; it does not assert historical compliance, migration correctness, or runtime compatibility.

| Path | Change | Review requirement |
|---|---|---|
| `SessionEventEnvelope` | `union-variants-changed` | `review-required` |
| `event:agent-preset/selected.ignorable` | `optional-property-added` | `review-required` |
| `event:agent/inbox/spliced.ignorable` | `optional-property-added` | `review-required` |
| `event:approval/asked.ignorable` | `optional-property-added` | `review-required` |
| `event:approval/decided.ignorable` | `optional-property-added` | `review-required` |
| `event:approval/policy.ignorable` | `optional-property-added` | `review-required` |
| `event:assistant/chunk.ignorable` | `optional-property-added` | `review-required` |
| `event:assistant/message.ignorable` | `optional-property-added` | `review-required` |
| `event:command/done.ignorable` | `optional-property-added` | `review-required` |
| `event:command/run.ignorable` | `optional-property-added` | `review-required` |
| `event:compaction/end.ignorable` | `optional-property-added` | `review-required` |
| `event:compaction/prune.ignorable` | `optional-property-added` | `review-required` |
| `event:compaction/start.ignorable` | `optional-property-added` | `review-required` |
| `event:compaction/summary.ignorable` | `optional-property-added` | `review-required` |
| `event:feedback/record.ignorable` | `optional-property-added` | `review-required` |
| `event:goal/change.ignorable` | `optional-property-added` | `review-required` |
| `event:hook/invoked.ignorable` | `optional-property-added` | `review-required` |
| `event:hook/result.ignorable` | `optional-property-added` | `review-required` |
| `event:llm/retry.ignorable` | `optional-property-added` | `review-required` |
| `event:llm/retry-started.ignorable` | `optional-property-added` | `review-required` |
| `event:model/selection.ignorable` | `optional-property-added` | `review-required` |
| `event:permission/preset.ignorable` | `optional-property-added` | `review-required` |
| `event:plan/mode.ignorable` | `optional-property-added` | `review-required` |
| `event:request/context.ignorable` | `optional-property-added` | `review-required` |
| `event:request/header.ignorable` | `optional-property-added` | `review-required` |
| `event:sandbox/mode.ignorable` | `optional-property-added` | `review-required` |
| `event:schedule/change.ignorable` | `optional-property-added` | `review-required` |
| `event:session-log-compat/delivery-accepted.ignorable` | `optional-property-added` | `review-required` |
| `event:session/end-seed.ignorable` | `optional-property-added` | `review-required` |
| `event:session/title.ignorable` | `optional-property-added` | `review-required` |
| `event:session/title-llm-request.ignorable` | `optional-property-added` | `review-required` |
| `event:step/end.ignorable` | `optional-property-added` | `review-required` |
| `event:step/start.ignorable` | `optional-property-added` | `review-required` |
| `event:subagent/descriptor.ignorable` | `optional-property-added` | `review-required` |
| `event:subagent/model-selection-policy.ignorable` | `optional-property-added` | `review-required` |
| `event:team/member.ignorable` | `optional-property-added` | `review-required` |
| `event:team/message/delivered.ignorable` | `optional-property-added` | `review-required` |
| `event:team/message/queued.ignorable` | `optional-property-added` | `review-required` |
| `event:team/task.ignorable` | `optional-property-added` | `review-required` |
| `event:todo/write.ignorable` | `optional-property-added` | `review-required` |
| `event:tool-workflow/agent-end.ignorable` | `optional-property-added` | `review-required` |
| `event:tool-workflow/agent-start.ignorable` | `optional-property-added` | `review-required` |
| `event:tool-workflow/run-end.ignorable` | `optional-property-added` | `review-required` |
| `event:tool-workflow/run-start.ignorable` | `optional-property-added` | `review-required` |
| `event:tool/call.ignorable` | `optional-property-added` | `review-required` |
| `event:tool/code-dispatch.ignorable` | `optional-property-added` | `review-required` |
| `event:tool/code-dispatch-start.ignorable` | `optional-property-added` | `review-required` |
| `event:tool/result.ignorable` | `optional-property-added` | `review-required` |
| `event:turn/end.ignorable` | `optional-property-added` | `review-required` |
| `event:turn/start.ignorable` | `optional-property-added` | `review-required` |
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
