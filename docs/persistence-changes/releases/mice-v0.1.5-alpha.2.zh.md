---
description: "回溯 mice-v0.1.5-alpha.2 的已声明 Session 持久化类型及相邻版本变化。"
kind: persistence-release
---

# 持久化版本回溯: mice-v0.1.5-alpha.2

[English](mice-v0.1.5-alpha.2.md) | 中文

## 概述

新增 deliverables/presented 和 subagent/catalog。反馈记录新增可选字段 category，feedback/record 的 text 改为可选字段；写入格式仍为 3。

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
| 源码 tag | `mice-v0.1.5-alpha.2` |
| 源码日期 | 2026-09-09T14:13:03.000Z |
| 发行记录 | 有 release 对象。 |
| 前一版本 | [mice-v0.1.5-alpha.1](mice-v0.1.5-alpha.1.zh.md) |
| Session 写入版本 | 3 |
| 完整重建清单 | <!-- persistence-release-inventory:start -->59 个根类型 / 462 种类型<!-- persistence-release-inventory:end --> |
| 本条快照 | [mice-v0.1.5-alpha.2.schema.json](mice-v0.1.5-alpha.2.schema.json) |

写入版本常量在该 tag 中的源码证据：

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 3`

<a id="declaration"></a>
## 声明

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
## 结构变化

<!-- persistence-release-changes:start -->

检测到 4 个根类型变化、5 项结构差异。下表的审查要求按当前规则计算，只用于比较；不表示旧版本曾遵守这些规则，也不证明迁移或运行时兼容性。

| 路径 | 变化 | 审查要求 |
|---|---|---|
| `event:deliverables/presented` | `root-added` | `not-required` |
| `event:feedback/message-put.data.item.category` | `optional-property-added` | `not-required` |
| `event:feedback/record.data.text` | `property-made-optional` | `not-required` |
| `event:feedback/record.data.category` | `optional-property-added` | `not-required` |
| `event:subagent/catalog` | `root-added` | `not-required` |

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
