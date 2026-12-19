---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-09-14-image-offload

[English](2026-09-14-image-offload.md) | 中文

## 概述

用 image/offload 事件记录选中的图片出现位置，通过所属插件的消息投影派生 offloaded 标记。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-09-14-image-offload
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-09-11-initial"
    after: "9b4a47675a7ee8a92075ba3b81274f165dbe61273089264bf217dff610d13a9d"
    decision: same-version
  - root: "event:assistant/attempt"
    previous: "2026-09-11-initial"
    after: "4365b4bdd3f1b210285d9da8fc7127226de464baf5b9e7c596680f40eeec7e35"
    decision: same-version
  - root: "event:assistant/message"
    previous: "2026-09-11-initial"
    after: "f56c78056f7fe49b62f67c80cec4317db95752b25d3015d9bf497210de760270"
    decision: same-version
  - root: "event:compaction/summary"
    previous: "2026-09-11-initial"
    after: "9314cbdf7428515b21097e513608f097c09c39c7d6d42f94873d9477645e0c6e"
    decision: same-version
  - root: "event:image/offload"
    previous: null
    after: "67a48d235306ec9c95b207366a0c7b2d84086d9856f289b7737833ccbe2e20e8"
    decision: same-version
  - root: "event:llm/retry"
    previous: "2026-09-11-initial"
    after: "d2f25c62776db4b198c84a01ae7190c5826e40e9b48e2850436bc89db2dde73d"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-09-11-initial"
    after: "99938821bf4cfd5e89dc1ed168d8974ed4bb35241d599698cac22c2a4a77bac4"
    decision: same-version
  - root: "event:system/message"
    previous: "2026-09-11-initial"
    after: "52f077602e6a8bc89dd2e172f60a4b2740d9af06c9f354dd3b303d94c45b2acf"
    decision: same-version
  - root: "event:team/message/queued"
    previous: "2026-09-11-initial"
    after: "89d901443382ff71c00db8975bf1a1c6b41594478e32b6c5deaafd514ff9e109"
    decision: same-version
  - root: "event:tool/ptc-dispatch"
    previous: "2026-09-12-auto-review-error-metadata"
    after: "0e0ef117c12f48d29302706338b1e9da7c4b64635e57b3657b5d4f74c36c5366"
    decision: same-version
  - root: "event:tool/result"
    previous: "2026-09-12-auto-review-error-metadata"
    after: "cd968ad8ecadddcab5d6d6b92f2c6ae2918bee337f8b5835c19327b9691749e5"
    decision: same-version
  - root: "event:turn/end"
    previous: "2026-09-11-initial"
    after: "1ad2454991d63f859353cd7678137349366d76e3fa7e2852310c8552cf92eec4"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-09-11-initial"
    after: "bb112ae4cd1ad8296bacbd38244c381d82d962626b1988d94891125dbb30f4d7"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

现有日志仍可读取。可选的图片字段 offloaded 使未标记的出现位置保持保留状态。新事件在读取时必须被识别：不认识 image/offload 的旧版本拒绝读取这些日志，当前读取器需要对应的消息投影。事件信封和结构性的 Session 格式版本不变。

<a id="verification"></a>
## 验证

Session 和图片省略测试覆盖事件校验、不可变消息投影、缺少处理器、恢复和重试。所选的 1,144 项测试和两项 TypeScript 图片快照通过。Python advanced SDK 录制已通过构建后的 mice profile 刷新，包含独立的 image/offload 事件。

<a id="dev-note"></a>
## 开发备注

无。
