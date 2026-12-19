---
kind: upgrade-guide
description: "Mice 模型路由和 Web 提供方要求挂载新的 mice-compat-auth 插件；移除 llm-compat 的凭据辅助函数、mice-llm 的 API 密钥检查、路由插件的配置导出和账号服务对 Agent 的检查。"
---

# Mice 消费方通过 ctx.compatAuth 鉴权

[English](guide.md) | 中文

## 变更

`@mice-ai/mice-compat-auth` 提供 `ctx.compatAuth`，为一次 Mice 请求释放 API 密钥或账号登录凭据。`@mice-ai/mice-llm-compat-api-key`、`@mice-ai/mice-llm-compat-account`、`@mice-ai/mice-web-compat-api` 和 `@mice-ai/mice-web-search-compat` 把它声明为对等依赖（peer dependency），并且只在挂载了它的组合中启动。`base` 与 `sdk-minimal` 两个组合包挂载它。

`@mice-ai/mice-llm-compat` 不再导出 `resolveMiceApiKey`、`miceApiKeyConfigured`、`resolveMiceAccountToken` 和 `rejectMiceAccountToken`。`MiceAdapterOptions.resolveAuth(connection, endpoint)` 返回 `MiceRequestAuth | undefined`，`MiceRequestAuth` 新增可选的 `revoked` 信号，新增的 `missingCredential` 选项命名凭据缺失的失败。`createModelListingCache` 的 `credential(url)` 返回请求头，其 `load` 变为可选。

`@mice-ai/mice-llm` 不再导出 `normalizeApiKey` 和 `assertUsableApiKey`。`@mice-ai/mice-credentials` 导出 `normalizeApiKey(raw)`、`resolveCredentialRef(ctx, ref)` 和 `credentialRefConfigured(ctx, ref)`。

`@mice-ai/mice-llm-compat-api-key` 不再导出 `plainOptions` 和 `resolveAdapterOptions`；`@mice-ai/mice-llm-compat-account` 不再导出 `plainAccountOptions` 和 `resolveAccountOptions`。账号路由插件在退登后取消其运行中的 Agent，并注册运行中任务报告。

`@mice-ai/mice-compat-account` 新增仅限 Host 的 `resolveRequestCredential(url)` 与 `registerRunningTaskReport(report)`，并将 `resolveToken(url)` 与 `rejectToken(token)` 改为私有；`hasRunningAccountTasks()` 根据注册的报告作答，不再读取 `ctx.agents`。退登会中止已释放凭据的 `revoked` 信号，从而结束在途的账号请求：回合之外的模型请求以 `ACCOUNT_SIGN_IN_REQUIRED` 失败，Search 与 Fetch 以 `WEB_PROVIDER_ERROR` 失败。该包移除 `mice-agent` 与 `mice-llm` 对等依赖，并以不变的名字从 `packages/credentials/` 移至 `packages/account/`。

没有账号路由时，Search 与 Fetch API 把账号凭据发往 `MICE_BASE_URL` 所指的 origin，并拒绝不是不含内嵌凭据的 HTTP(S) URL 的值。在 `auto` 计费下，`compat-account` 或 `compat-official` 上的会话在其路由插件未挂载时先尝试 API 密钥，再尝试账号凭据。`MiceSearchProviderOptions` 用 `authorize(endpoint, signal)` 替换 `resolveAccountToken`、`rejectAccountToken` 与 `resolveApiKey`。

## 迁移

1. 凡是不经 `base` 或 `sdk-minimal` 组合包而挂载上述四个插件之一的组合，都加入 `- name: '@mice-ai/mice-compat-auth'`。用 `ctx.plugin()` 挂载它们的代码先挂载该包的默认导出。
2. 用 `ctx.compatAuth.authorize({ consumer, accepts, destination })` 替换被移除的 `llm-compat` 辅助函数：发送返回的 `headers`，存在 `reject()` 时在 HTTP 401 之后调用它，并在 `revoked` 中止时结束请求。存在性检查使用 `candidates()`。
3. 用 `@mice-ai/mice-credentials` 的 `normalizeApiKey` 替换 `assertUsableApiKey`，并依据它的 `reason` 抛出自己的错误。
4. 在自定义的 `MiceAdapter` 或 `registerMiceProvider` 消费方中，没有凭据时让 `resolveAuth` 返回 `undefined`，并为路由专属的失败提供 `missingCredential`。向 `createModelListingCache` 传递凭据请求头而不是 token。
5. 用路由插件自身的 `Config` 替换对其配置导出的导入。
6. 让 `compatAccount` 替身实现 `resolveRequestCredential` 并返回 `revoked` 信号；为 `hasRunningAccountTasks()` 提供 `ctx.agents` 的替身改为注册报告。
7. 把工作区引用更新为 `packages/account/compat-account`；npm 包名、Remote 命名空间和配置键均不变。
8. 把 `MiceSearchProviderOptions` 中的 `resolveAccountToken`、`rejectAccountToken` 与 `resolveApiKey` 替换为 `authorize`。
9. 对调用方做类型检查，然后在每个改动过的组合里各发起一次 Mice 模型请求和一次 Web 搜索。
