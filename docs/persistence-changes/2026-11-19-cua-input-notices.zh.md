---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-19-cua-input-notices

[English](2026-11-19-cua-input-notices.md) | 中文

## 概述

新增 cua-held-inputs 和 cua-inputs-released 来源标识，使用现有 notice 形式和文本内容。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-11-19-cua-input-notices
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-18-cua-activity-context"
    after: "58d2288811ab39923a2865781e9f833668e5b637b9465e38c28d41ded72994dc"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-18-cua-activity-context"
    after: "60a34ec2c3cc40985d67dd19cf92b34d950b287fa4333f15ccf2557ea0e30855"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-18-cua-activity-context"
    after: "ea76e6147c33652dc8bb8e6f626c3555ea6aa38707e8b40bf3b40ae079846bc9"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-18-cua-activity-context"
    after: "e80692d94d47588f76ca80bb0be55be1733fc9200f70ae44476fece1bbfce65d"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

保持 Session 格式 V4。新读取器保留此前所有来源种类和事件字段。已发布的 V4 读取器允许用户或开发者消息使用非空的未知来源种类，保留其元数据和文本，并已支持 notice 摘要。收件箱排队消息和已记录的标题请求消息使用相同的来源对象。这两个种类描述输入状态；恢复或派生 Session 不会重放原生输入，也不会重新建立持有状态。事件判别字段、文件头、消息角色和既有来源含义均不改变。

<a id="verification"></a>
## 验证

pnpm run test packages/session/session-format-v3-to-v4/tests/attribution.spec.ts packages/session/session-format-v3-to-v4/tests/message-sources.spec.ts：12 项测试通过。7 个定向 headless/TypeScript SDK CUA 快照、发行配置 cua-mcp 的预期输出、Web CUA 回放及 Python SDK 回放通过。CUA 行为测试覆盖持有提醒入日志、暂停后确认的释放提醒，以及迟到旧提醒的移除。

<a id="dev-note"></a>
## 开发备注

无。
