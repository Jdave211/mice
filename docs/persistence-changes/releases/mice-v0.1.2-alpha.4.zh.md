---
description: "回溯 mice-v0.1.2-alpha.4 的已声明 Session 持久化类型及相邻版本变化。"
kind: persistence-release
---

# 持久化版本回溯: mice-v0.1.2-alpha.4

[English](mice-v0.1.2-alpha.4.md) | 中文

## 概述

逻辑 SessionHeader 以必需字段 isSeeded 替代可选字段 seedLength，但物理 JSONL 头仍声明 seedLength。用户消息来源变体 subagent-report 和 coordinator 改为 agent-message。写入格式仍为 0。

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
| 源码 tag | `mice-v0.1.2-alpha.4` |
| 源码日期 | 2026-09-01T15:37:26.000Z |
| 发行记录 | 有 release 对象。 |
| 前一版本 | [mice-v0.1.2-alpha.3](mice-v0.1.2-alpha.3.zh.md) |
| Session 写入版本 | 0 |
| 完整重建清单 | <!-- persistence-release-inventory:start -->54 个根类型 / 415 种类型<!-- persistence-release-inventory:end --> |
| 本条快照 | [mice-v0.1.2-alpha.4.schema.json](mice-v0.1.2-alpha.4.schema.json) |

写入版本常量在该 tag 中的源码证据：

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## 声明

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.1.2-alpha.4
previous: mice-v0.1.2-alpha.3
sessionFormatVersion: 0
changes:
  - root: SessionHeader
    before: a6126c18bf262035ffe092be048dc4e43ba2c9b04c962499eec1b345e600c922
    after: 1800dbea5b23c71315c2abb71c56acc5a7ef025d145dfa289de32d7820b6aa98
  - root: event:agent/inbox/spliced
    before: ef24ca66491e8279789f5458d284e2d9bd96555019d80d16e1fbcc43a0f2af41
    after: d73c47909eacb7047574330045bac6717e6aed1d18a7a41534fd69a0c6440908
  - root: event:session/title-llm-request
    before: 4e2974b4bf6853bf2c06a7549a7e52fbcb0e91a9d6d064a9aab49b4ce582bac1
    after: 0c9503d10e7cf6a41e0e90673718765187a74ad0a53b5b2e67bd9ae628d64994
  - root: event:user/message
    before: 8c9f78a2be433baeebade9bfb3452b2c62ae64ddce9172426e65bd27eb32bce5
    after: d47223bd407bc5edc4bd2a2c29386b5354cb1fdc7398348d9e2825f61fa34d1f
```

<a id="changes"></a>
## 结构变化

<!-- persistence-release-changes:start -->

检测到 4 个根类型变化、5 项结构差异。下表的审查要求按当前规则计算，只用于比较；不表示旧版本曾遵守这些规则，也不证明迁移或运行时兼容性。

| 路径 | 变化 | 审查要求 |
|---|---|---|
| `SessionHeader.seedLength` | `property-removed` | `review-required` |
| `SessionHeader.isSeeded` | `required-property-added` | `review-required` |
| `event:agent/inbox/spliced.data.inserted[].source` | `union-variants-changed` | `review-required` |
| `event:session/title-llm-request.data.messages[].source` | `union-variants-changed` | `review-required` |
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
