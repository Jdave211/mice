---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-24-todo-reminder-source

[English](2026-11-24-todo-reminder-source.md) | 中文

## 概述

新增使用 snapshot 形式与有界提醒文本的 todo-reminder 消息来源类型。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-11-24-todo-reminder-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-10-19-plugin-reference-source"
    after: "e3bd110a61778e1d6ff52848017d5ed8314d8ec7dbe61440de3121549b22c285"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-10-19-plugin-reference-source"
    after: "ebab75940e6a89b079c0d44b814dee8c0acf2bf56a694d44775baeea8561e661"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-10-19-plugin-reference-source"
    after: "9a3464742d35109d31c2d32cece4633459e3f4a089f8d930997902b4c1a34744"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-10-19-plugin-reference-source"
    after: "f57421b4393075cc6a5597322a8855e07b043c7ca34fae719f13386d31366d66"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

本变更仍保持 Session 格式 V4。当前读取器保留所有既有来源类型和事件字段。已发布的 V4 读取器接受用户消息和开发者消息中的非空未知生产者类型，保留其 snapshot 元数据与文本内容，并正常推导模型历史。相同的来源对象也可能出现在队列收件箱或标题请求消息中，不会改变事件判别字段、头部或既有来源语义。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/session/session-format-v3-to-v4/tests/attribution.spec.ts packages/session/session-format-v3-to-v4/tests/message-sources.spec.ts（12 项通过）；pnpm exec vitest run packages/todo/tool-todo/tests/（5 个文件、48 项通过，100% 覆盖率）；pnpm exec vitest run --config vitest.snapshot.config.ts -t todo-update-reminder（1 项通过）。

<a id="dev-note"></a>
## 开发备注

无。
