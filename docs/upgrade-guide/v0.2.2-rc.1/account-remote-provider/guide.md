---
kind: upgrade-guide
description: "Move account plugin composition and Remote imports to the concrete compat-account service."
---

# Account service and Remote imports

English | [中文](guide.zh.md)

## Change

`@mice-ai/mice-compat-account` is a concrete `MiceAccount` service owning browser login, stored credentials, and the `account` Remote namespace. The abstract account class, `@mice-ai/mice-compat-account-platform`, and `@mice-ai/mice-api-account-controller` are removed. Existing `ctx.compatAccount` and `ctx.remote.account` operations retain their names and arguments. Host-only credential methods are not Remote operations. The `/types` entry remains available without loading the service implementation.

Stored credentials keep the `compat-account-platform/default` and `compat-account-platform/device` keys; this package change does not require signing in again.

## Migration

1. Replace `@mice-ai/mice-compat-account-platform` with `@mice-ai/mice-compat-account` in custom plugin rows and dependencies. Keep the existing `compat-account` row id and configuration. Remove any `account-controller` row and its package dependency.
2. Import `MiceAccount` instead of `PlatformAccount`. The class is concrete; custom subclasses of the former abstract account definition must be updated. Existing imports of shared types from `@mice-ai/mice-compat-account/types` remain valid.
3. Replace old provider or controller `/remote` and `/typert` imports with `@mice-ai/mice-compat-account/remote` and `@mice-ai/mice-compat-account/typert`.
4. Import Platform header and cookie helpers from `@mice-ai/mice-compat-account/client-metadata`. Read the configuration schema from `MiceAccount.Config`. Stop calling `installAccountTaskCancellation` directly: mounting the service installs it. `isRunningAccountTask` is internal.
5. Rebuild custom compositions and verify login, notification queries, sign-out, and cancellation of account state subscriptions. Confirm that Remote exports omit `resolveToken`, `rejectToken`, `getPlatformSession`, and `getDeviceIdentity`.
