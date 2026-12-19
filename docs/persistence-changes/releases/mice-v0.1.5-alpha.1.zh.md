---
description: "回溯 mice-v0.1.5-alpha.1 的已声明 Session 持久化类型及相邻版本变化。"
kind: persistence-release
---

# 持久化版本回溯: mice-v0.1.5-alpha.1

[English](mice-v0.1.5-alpha.1.md) | 中文

## 概述

写入格式从 2 升至 3：新增 system/message，EpochHeader 删除 system。SurfaceOp 替换操作的字段从 start/end 改为 startSeq/endSeq，tool/code-dispatch 事件键改为 tool/ptc-dispatch 事件键。

## 目录

- [发行来源](#evidence)
- [声明](#declaration)
- [结构变化](#changes)
- [校验](#verification)
- [开发备注](#dev-note)

-----

<a id="evidence"></a>
## 发行来源

这是供阅读和格式校验的近似回填，不是当时的兼容性确认。提取方法和覆盖限制见[归档说明](README.zh.md)。

| 项目 | 记录值 |
|---|---|
| 源码 tag | `mice-v0.1.5-alpha.1` |
| 源码日期 | 2026-09-08T15:25:45.000Z |
| 发行记录 | 有 release 对象。 |
| 前一版本 | [mice-v0.1.3-alpha.2](mice-v0.1.3-alpha.2.zh.md) |
| Session 写入版本 | 3 |
| 完整重建清单 | <!-- persistence-release-inventory:start -->57 个根类型 / 443 种类型<!-- persistence-release-inventory:end --> |
| 本条快照 | [mice-v0.1.5-alpha.1.schema.json](mice-v0.1.5-alpha.1.schema.json) |

写入版本常量在该 tag 中的源码证据：

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 3`

<a id="declaration"></a>
## 声明

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.5-alpha.1
previous: mice-v0.1.3-alpha.2
sessionFormatVersion: 3
changes:
  - root: SessionEventEnvelope
    before: e06375da2611da1cbb301743cf853d79b30ee7840bf5b3890297f0322fd1e7e9
    after: 28b6f382e5b7aa248c72ebf713b5e8c266e245691ea77ba98db52aa0a999fea6
  - root: SessionHeader
    before: 69e43889ec864d570effe884516603bdcf8c52b9359e580ea0355448b365d482
    after: 2b0210e8b47b358741e0a662fe8a4ab92e5b567f94efa7039b5e826a1de40cda
  - root: event:assistant/message
    before: 89799a056e2e2ee8a9c4521f1384983b36ae69fe2e7769b6f82f35f7b9992a17
    after: c7a9d082c7051869f5f91f21df71b06f9686642acb36e5a0a95434bb6e18a29f
  - root: event:request/context
    before: f19929e8dacfb741d5a10641cdf5ed7a4efab2871e8f112336b243c7df1abb0c
    after: 25afca458072c9fc61e52c4bc2aa237cad95f4c2722c4446574f3bf5e9d84342
  - root: event:request/header
    before: ec422d91d62e60dd6b7703ce25c0d14708ed7a641cc39038364d1d182b120525
    after: 0e875db7e0745b49a72ec2f404bb6a6666de85a20b4fb7c5088ff396c42c60d1
  - root: event:system/message
    before: null
    after: 6304a52305a4964465f06ee5a32f269686205e3f9c67e8c358869722d6bb3f37
  - root: event:tool/code-dispatch
    before: c70ff21f0e39a6649647d822ac11fbd80b67af0f866c425644fa5bc1e053085b
    after: null
  - root: event:tool/code-dispatch-start
    before: 1b0d87f86987110354061e89d2eb85ac1941096f095628012fb45d911ac39dc0
    after: null
  - root: event:tool/ptc-dispatch
    before: null
    after: 9ecc2594292549cc55d81f163a28cd03746bf1f756cf6b120a728f4d608e02de
  - root: event:tool/ptc-dispatch-start
    before: null
    after: a8ee0fcc1ce432776ba88b62771b1da79f7558a57d6142426fb3fb63ec6c3ecc
  - root: event:tool/result
    before: cc19e2438933deb871efbf017265ebb9e76591e082045a31ef6deb137b0b173b
    after: 9266f2cec96249aaceb3eb47ab85e5e4684ad5d1b918dcc23a0d276fa4296860
  - root: event:user/message
    before: 4d87128d2ff5d54fbc25ee9b8ad9ec241843324a0bd761a3e4a419cb45069095
    after: 4b14eb8822c1b4a04b252b639ea906d82de5dd072f3395a114e3ed0f2d05ad69
```

<a id="changes"></a>
## 结构变化

<!-- persistence-release-changes:start -->

检测到 12 个根类型变化、25 项结构差异。下表的审查要求按当前规则计算，只用于比较；不表示旧版本曾遵守这些规则，也不证明迁移或运行时兼容性。

| 路径 | 变化 | 审查要求 |
|---|---|---|
| `SessionEventEnvelope` | `union-variants-changed` | `review-required` |
| `SessionHeader.version` | `type-changed` | `review-required` |
| `event:assistant/message.sourceEventSeqs` | `property-removed` | `review-required` |
| `event:assistant/message.surfaceOp` | `property-made-required` | `review-required` |
| `event:assistant/message.surfaceOp.end` | `property-removed` | `review-required` |
| `event:assistant/message.surfaceOp.start` | `property-removed` | `review-required` |
| `event:assistant/message.surfaceOp.endSeq` | `required-property-added` | `review-required` |
| `event:assistant/message.surfaceOp.startSeq` | `required-property-added` | `review-required` |
| `event:request/context.data.systemPromptUpdate` | `optional-property-added` | `not-required` |
| `event:request/header.data.header.system` | `property-removed` | `review-required` |
| `event:system/message` | `root-added` | `review-required` |
| `event:tool/code-dispatch` | `root-removed` | `review-required` |
| `event:tool/code-dispatch-start` | `root-removed` | `review-required` |
| `event:tool/ptc-dispatch` | `root-added` | `not-required` |
| `event:tool/ptc-dispatch-start` | `root-added` | `not-required` |
| `event:tool/result.surfaceOp` | `property-made-required` | `review-required` |
| `event:tool/result.surfaceOp.end` | `property-removed` | `review-required` |
| `event:tool/result.surfaceOp.start` | `property-removed` | `review-required` |
| `event:tool/result.surfaceOp.endSeq` | `required-property-added` | `review-required` |
| `event:tool/result.surfaceOp.startSeq` | `required-property-added` | `review-required` |
| `event:user/message.surfaceOp` | `property-made-required` | `review-required` |
| `event:user/message.surfaceOp.end` | `property-removed` | `review-required` |
| `event:user/message.surfaceOp.start` | `property-removed` | `review-required` |
| `event:user/message.surfaceOp.endSeq` | `required-property-added` | `review-required` |
| `event:user/message.surfaceOp.startSeq` | `required-property-added` | `review-required` |

<!-- persistence-release-changes:end -->

<a id="verification"></a>
## 校验

提取结果已通过规范图、根摘要和全部可达类型摘要校验；仅对历史 surface 事件允许源码原有的可选 `surfaceOp`。仓库内检查从前驱重建每个 tag，核对 before/after、快照覆盖和双语机器声明。

```sh
pnpm run verify-persistence-releases
```

<a id="dev-note"></a>
## 开发备注

无。
