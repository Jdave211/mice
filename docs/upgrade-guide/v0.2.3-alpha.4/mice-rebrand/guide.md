---
kind: upgrade-guide
description: "Published packages move to the @mice-ai scope, RemoteError uses isMiceRemoteError, and legacy DSH_* desktop settings are no longer read."
---

# Mice package and API rename

English | [中文](guide.zh.md)

## Change

In 0.2.3-alpha.4, the CLI and its packages shipped under the `@deepseek-ai/dsh*` names, `RemoteError` exposed the `isDSHRemoteError` marker, and Desktop packaging accepted `DSH_DESKTOP_*` variables.

After upgrading, the CLI is [`@mice-ai/mice`](../../../../apps/cli/README.md) with the `mice` bin, first-party packages use `@mice-ai/mice-*` and the other `@mice-ai/*` workspace names, `RemoteError` exposes `isMiceRemoteError`, and Desktop packaging reads only `MICE_DESKTOP_*` variables. Profile manifests store bundles under `mice.profile.bundles`, and `MICE_*` names are canonical. The upstream `@deepseek-ai/libreoffice-kit` dependency keeps its published name.

Affected: TypeScript SDK importers, Cordis profiles and patches, Desktop packaging environments, and callers that narrow `RemoteError` by its old marker.

## Migration

1. Replace `@deepseek-ai/dsh` and `@deepseek-ai/dsh-*` imports with `@mice-ai/mice` and the matching `@mice-ai/mice-*` packages, then reinstall dependencies.
2. In profiles, replace the `dsh` manifest key with `mice` and update bundle names to `@mice-ai/mice-*`.
3. Replace `isDSHRemoteError` checks with `isMiceRemoteError` and rebuild.
4. Rename `DSH_DESKTOP_*` packaging variables to `MICE_DESKTOP_*` while preserving `MICE_HOME` and existing sessions.
5. Confirm with `mice --version`, `mice models list`, and `mice --profile local-tui --help`; imports compile without the old names.
