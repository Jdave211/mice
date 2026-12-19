---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-10-19-plugin-reference-source

[English](2026-10-19-plugin-reference-source.md) | 中文

## 概述

为 Host 注入的插件上下文新增 plugin-reference 用户消息 source kind。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-10-19-plugin-reference-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-10-28-im-message-source"
    after: "266d372bf6a9c05de26b7fcc291899c659eff2c4cf8c7af8eb14846a475a8c25"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-10-28-im-message-source"
    after: "1cf44e20b1b311c99d2dbba1674aa2bbf3ce57d297a1ae9073701eb645904d69"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-10-28-im-message-source"
    after: "335381774ff307b9d5af8dc20010369a050da4f3b95efcd2f97686d3ef06dee8"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-10-28-im-message-source"
    after: "d38fb4d3d7e1529c2216f39332a945756726f3af7b0413f8811b414b77fcd71a"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

已有记录仍然有效。消息 source 是开放映射；不认识 plugin-reference 的读取方按角色和内容处理该消息，不需要读取其元数据。写入方只在引用插件的用户消息后追加一条上下文消息，不改变任何已有记录的含义。

<a id="verification"></a>
## 验证

npx vitest run packages/boot/plugin-manager/tests/plugin-reference.spec.ts：12 个测试通过；npx vitest run packages/client/ui-plugin-manager/tests/plugin-reference.client.spec.tsx：10 个测试通过；pnpm run test:gui：10799 个测试通过；pnpm run typecheck：5 个 gate 通过。

<a id="dev-note"></a>
## 开发备注

无。
