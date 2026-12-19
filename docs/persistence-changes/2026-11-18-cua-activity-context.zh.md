---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-18-cua-activity-context

[English](2026-11-18-cua-activity-context.md) | 中文

## 概述

记录模型请求前收到的 macOS 窗口活动提醒。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-11-18-cua-activity-context
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-10-21-system-section-admissions"
    after: "79db0ccd968794e6b8aa67d5f2d76e662009443512e635461954e06d4867eeea"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-10-21-system-section-admissions"
    after: "1a6d59219f493871de720a6a06b8910b0df169e9a411a71ef9635199a11cc7da"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-10-21-system-section-admissions"
    after: "18fb0969e37fec1b13d67e94aa5573538bacc847cfac11833bfd02b9694cd1d2"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-10-21-system-section-admissions"
    after: "68cdd144a5c968d3f1d86d1d6108acbab63fc2a2257f281d3d4bc842468e614f"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

cua-activity 增加来源判别值，不修改已有消息载荷。已发布的 V4 读取器保留未知来源的元数据和消息正文，当前读取器继续接受已有来源。活动提示属于 user 角色的参考上下文，不增加控制事件，因此 Session 格式版本保持不变。

<a id="verification"></a>
## 验证

已发布的 V4 来源测试覆盖 user 和 developer 消息。cua-native 和 cua-ptc 回放覆盖模型请求前记录的活动提醒。

<a id="dev-note"></a>
## 开发备注

无。
