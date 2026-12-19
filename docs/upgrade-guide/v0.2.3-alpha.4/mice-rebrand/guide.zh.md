---
kind: upgrade-guide
description: "发布的包迁移到 @mice-ai 作用域，RemoteError 改用 isMiceRemoteError，旧版 DSH_* 桌面端设置不再读取。"
---

# Mice 包与 API 重命名

[English](guide.md) | 中文

## 变更

在 0.2.3-alpha.4 中，CLI 及其包以 `@deepseek-ai/dsh*` 名称发布，`RemoteError` 暴露 `isDSHRemoteError` 标记，桌面端打包接受 `DSH_DESKTOP_*` 变量。

升级后，CLI 为带有 `mice` 可执行命令的 [`@mice-ai/mice`](../../../../apps/cli/README.zh.md)，第一方包使用 `@mice-ai/mice-*` 和其他 `@mice-ai/*` workspace 名称，`RemoteError` 暴露 `isMiceRemoteError`，桌面端打包只读取 `MICE_DESKTOP_*` 变量。profile manifest 在 `mice.profile.bundles` 下保存组合包，`MICE_*` 是规范名称。上游依赖 `@deepseek-ai/libreoffice-kit` 保留其已发布名称。

受影响：TypeScript SDK 导入方、Cordis profile 与 patch、桌面端打包环境，以及通过旧标记收窄 `RemoteError` 的调用方。

## 迁移

1. 将 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*` 导入替换为 `@mice-ai/mice` 和对应的 `@mice-ai/mice-*` 包，然后重新安装依赖。
2. 在 profile 中，将 manifest 的 `dsh` 键替换为 `mice`，并将组合包名称更新为 `@mice-ai/mice-*`。
3. 将 `isDSHRemoteError` 检查替换为 `isMiceRemoteError` 并重新构建。
4. 将 `DSH_DESKTOP_*` 打包变量重命名为 `MICE_DESKTOP_*`，同时保留 `MICE_HOME` 与现有会话。
5. 使用 `mice --version`、`mice models list` 和 `mice --profile local-tui --help` 确认；导入在移除旧名称后仍可编译。
