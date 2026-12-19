---
description: "回溯 mice-v0.0.1-rc.3 的已声明 Session 持久化类型及相邻版本变化。"
kind: persistence-release
---

# 持久化版本回溯: mice-v0.0.1-rc.3

[English](mice-v0.0.1-rc.3.md) | 中文

## 概述

四个 compact/* 事件键改为 compaction/*；用户消息来源的 kind 从 workspace-instructions 改为 agent-instructions，hook 方言从 claude 改为 claude-code。这些字面量及事件键发生变化时，写入格式仍为 0。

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
| 源码 tag | `mice-v0.0.1-rc.3` |
| 源码日期 | 2026-08-12T20:18:26.000Z |
| 发行记录 | 只有 tag，没有 release 对象。 |
| 前一版本 | [mice-v0.0.1-rc.2](mice-v0.0.1-rc.2.zh.md) |
| Session 写入版本 | 0 |
| 完整重建清单 | <!-- persistence-release-inventory:start -->47 个根类型 / 374 种类型<!-- persistence-release-inventory:end --> |
| 本条快照 | [mice-v0.0.1-rc.3.schema.json](mice-v0.0.1-rc.3.schema.json) |

写入版本常量在该 tag 中的源码证据：

- `packages/core/session/src/types.ts`: `export const SESSION_FORMAT_VERSION = 0`

<a id="declaration"></a>
## 声明

```yaml persistence-release
schemaVersion: 1
tag: mice-v0.0.1-rc.3
previous: mice-v0.0.1-rc.2
sessionFormatVersion: 0
changes:
  - root: event:agent/inbox/spliced
    before: b660f0b628fd111f7022affde6a06556e63062bd41062d5e916b0250f7fbbbf0
    after: d6e023c821105238015f6efd2010f95aafb485cf40939ddfe88ed47d83357c25
  - root: event:compact/end
    before: 3c4ee1ac5d84eff54ea7cf961310592cdd0460f1a54f61ebbd66b11c90b305bb
    after: null
  - root: event:compact/prune
    before: 9c8584a2218b4c40a23a612eb38bee5c0ff5b41d884ef3fc54acd38d51fb467e
    after: null
  - root: event:compact/start
    before: b03a18fdf1ea0866f81fea3fad1b63aa20e95fa2d72276a5b227d0979c3dbfbf
    after: null
  - root: event:compact/summary
    before: f75d837c3a1fccb1438b383d9d82aa67e6719cf7fd1fbdd3b1f268da60ba79ee
    after: null
  - root: event:compaction/end
    before: null
    after: 1517791d2dd7e908211f4216c2a68ecfa8c4cbcca44ee4031581883806fda3e7
  - root: event:compaction/prune
    before: null
    after: 57638cbb01c9038bc4763a55ade8baa603cad1b23613365bc818e671e349960a
  - root: event:compaction/start
    before: null
    after: 7628ae135ed25b5cd739a514684c293f5d7426f112d7aa23bef5eeaf92167f64
  - root: event:compaction/summary
    before: null
    after: b3a06785b7ccefe4bdb857f6bb513eeeacebdee79b43bf5198bc5d936aec7594
  - root: event:hook/invoked
    before: cb17a65c0030e4d43efb928d4f4f3b0db282d2851829cd42b27ac762490c2759
    after: ab0379bcd1fa8210cef78c7406977cc379d681c8a99665fe6a58b404c50873a0
  - root: event:session/title-llm-request
    before: 594806e9a06f1761defe431242783fa700df5df972e0c5d967fff739da6b6771
    after: adb62943fb79c1f5cf50eb578b1197ad33ffab485b7924c6cb03c2895ef27554
  - root: event:user/message
    before: 29d24cffb29ea0a581d67aa4b2fa3fa4b87f42178c4251c261a1ddd2ecf50545
    after: 43ce1a005ef8973aad9d1e553c2e6db6f0c4f448ad3e0467015964c2091ea287
```

<a id="changes"></a>
## 结构变化

<!-- persistence-release-changes:start -->

检测到 12 个根类型变化、12 项结构差异。下表的审查要求按当前规则计算，只用于比较；不表示旧版本曾遵守这些规则，也不证明迁移或运行时兼容性。

| 路径 | 变化 | 审查要求 |
|---|---|---|
| `event:agent/inbox/spliced.data.inserted[].source.kind` | `type-changed` | `review-required` |
| `event:compact/end` | `root-removed` | `review-required` |
| `event:compact/prune` | `root-removed` | `review-required` |
| `event:compact/start` | `root-removed` | `review-required` |
| `event:compact/summary` | `root-removed` | `review-required` |
| `event:compaction/end` | `root-added` | `not-required` |
| `event:compaction/prune` | `root-added` | `not-required` |
| `event:compaction/start` | `root-added` | `not-required` |
| `event:compaction/summary` | `root-added` | `not-required` |
| `event:hook/invoked.data.dialect` | `type-changed` | `review-required` |
| `event:session/title-llm-request.data.messages[].source.kind` | `type-changed` | `review-required` |
| `event:user/message.data.source.kind` | `type-changed` | `review-required` |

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
