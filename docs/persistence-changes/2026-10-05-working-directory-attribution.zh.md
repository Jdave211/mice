---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-10-05-working-directory-attribution

[English](2026-10-05-working-directory-attribution.md) | 中文

## 概述

新增由工作目录组件拥有的通知来源标记。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-10-05-working-directory-attribution
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-09-21-user-question-reply"
    after: "3f49e900397a16522e47fd002bb64fbf344a2fa0d31f2d5b2da536f816f3ca82"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-09-21-user-question-reply"
    after: "527f4d174814bea3fba4ed1062495c69c96c7051e07dd34b878e72738c6d275a"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-09-21-user-question-reply"
    after: "b0c96577b283ed447fe4a749df433be6499cbe55b79018cc99041bb28778de69"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-09-21-user-question-reply"
    after: "a2913f1e697c4cb2137ff0ae2571383b98fd4a3c621ba3d027bbd0d9100e64d5"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

已有记录仍然有效。新增的 working-directory 来源种类只提供来源标记；已声明的来源策略保留未知标记而不解释其含义。Session 格式保持不变。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/session/working-directory/tests packages/shell/tool-bash/tests/tools.spec.ts packages/shell/tool-pwsh/tests/tools.spec.ts packages/subagent/subagent/tests/schedule-tools.spec.ts：5 个文件、207 个测试通过。

<a id="dev-note"></a>
## 开发备注

无。
