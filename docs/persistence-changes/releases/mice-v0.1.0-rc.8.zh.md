---
description: "回溯 mice-v0.1.0-rc.8 的已声明 Session 持久化类型及相邻版本变化。"
kind: persistence-release
---

# 持久化版本回溯: mice-v0.1.0-rc.8

[English](mice-v0.1.0-rc.8.md) | 中文

## 概述

新增四种 team/* 事件及用户消息来源变体 team-message；assistant/message 新增可选字段 interrupted。写入格式仍为 0。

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
| 源码 tag | `mice-v0.1.0-rc.8` |
| 源码日期 | 2026-08-19T15:11:50.000Z |
| 发行记录 | 有 release 对象。 |
| 前一版本 | [mice-v0.1.0-rc.7](mice-v0.1.0-rc.7.zh.md) |
| Session 写入版本 | 0 |
| 完整重建清单 | <!-- persistence-release-inventory:start -->51 个根类型 / 403 种类型<!-- persistence-release-inventory:end --> |
| 本条快照 | [mice-v0.1.0-rc.8.schema.json](mice-v0.1.0-rc.8.schema.json) |

写入版本常量在该 tag 中的源码证据：

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## 声明

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.0-rc.8
previous: mice-v0.1.0-rc.7
sessionFormatVersion: 0
changes:
  - root: event:agent/inbox/spliced
    before: d6e023c821105238015f6efd2010f95aafb485cf40939ddfe88ed47d83357c25
    after: c27006051e678224f66135642ee0851a1835b4cd239e6af3bd49611c92a816f6
  - root: event:assistant/message
    before: a7ffbd39ef60aced7bb5a397204c84b610dac71605dd304ab43c7050ffff6d83
    after: 478cae24454e468c2394a53f36fe1d326239612d0f1ce5aa9ab9d6f5d7b72f75
  - root: event:session/title-llm-request
    before: adb62943fb79c1f5cf50eb578b1197ad33ffab485b7924c6cb03c2895ef27554
    after: 426c0aebd1284c5dce5744168edf81f49726b6756e0e2d4b2aa327b3a8faf5ed
  - root: event:team/member
    before: null
    after: 48b1eebaf32eec891d95d76025cf72b310bd736789b51469068857e4d3a6938c
  - root: event:team/message/delivered
    before: null
    after: 5aded4273970e9d37ce11a62aa43777b6240ceb549e1a0639c67159c34e8f37e
  - root: event:team/message/queued
    before: null
    after: 8e2f363d44a96b8b2e69cba903ba424820ab8c068ea3000d1f24c1e034a6a240
  - root: event:team/task
    before: null
    after: 69d74fddc13101f0c24c4448e78d2021ff4771d83b2bae69029224adaee87a36
  - root: event:user/message
    before: 43ce1a005ef8973aad9d1e553c2e6db6f0c4f448ad3e0467015964c2091ea287
    after: 556a4b68d357d66aba098c332f712195e816a5c4c769f20d94341c462876b3b5
```

<a id="changes"></a>
## 结构变化

<!-- persistence-release-changes:start -->

检测到 8 个根类型变化、8 项结构差异。下表的审查要求按当前规则计算，只用于比较；不表示旧版本曾遵守这些规则，也不证明迁移或运行时兼容性。

| 路径 | 变化 | 审查要求 |
|---|---|---|
| `event:agent/inbox/spliced.data.inserted[].source` | `union-variants-changed` | `review-required` |
| `event:assistant/message.data.interrupted` | `optional-property-added` | `not-required` |
| `event:session/title-llm-request.data.messages[].source` | `union-variants-changed` | `review-required` |
| `event:team/member` | `root-added` | `not-required` |
| `event:team/message/delivered` | `root-added` | `not-required` |
| `event:team/message/queued` | `root-added` | `not-required` |
| `event:team/task` | `root-added` | `not-required` |
| `event:user/message.data.source` | `union-variants-changed` | `review-required` |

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
