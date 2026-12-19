---
description: "回溯 mice-v0.1.1-rc.2 的已声明 Session 持久化类型及相邻版本变化。"
kind: persistence-release
---

# 持久化版本回溯: mice-v0.1.1-rc.2

[English](mice-v0.1.1-rc.2.md) | 中文

## 概述

permission/preset 删除 origin；附件记录新增可选字段 originalDimensions，影响引用附件的消息及工具载荷。写入格式仍为 0。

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
| 源码 tag | `mice-v0.1.1-rc.2` |
| 源码日期 | 2026-08-21T12:03:37.000Z |
| 发行记录 | 有 release 对象。 |
| 前一版本 | [mice-v0.1.1-rc.1](mice-v0.1.1-rc.1.zh.md) |
| Session 写入版本 | 0 |
| 完整重建清单 | <!-- persistence-release-inventory:start -->51 个根类型 / 404 种类型<!-- persistence-release-inventory:end --> |
| 本条快照 | [mice-v0.1.1-rc.2.schema.json](mice-v0.1.1-rc.2.schema.json) |

写入版本常量在该 tag 中的源码证据：

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## 声明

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
## 结构变化

<!-- persistence-release-changes:start -->

检测到 10 个根类型变化、11 项结构差异。下表的审查要求按当前规则计算，只用于比较；不表示旧版本曾遵守这些规则，也不证明迁移或运行时兼容性。

| 路径 | 变化 | 审查要求 |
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
## 校验

提取结果已通过规范图、根摘要和全部可达类型摘要校验；仅对历史 surface 事件允许源码原有的可选 `surfaceOp`。仓库内检查从前驱重建每个 tag，核对 before/after、快照覆盖和双语机器声明。

```sh
pnpm run verify-persistence-releases
```

<a id="dev-note"></a>
## 开发备注

无。
