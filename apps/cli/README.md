# `@mice-ai/mice`

English | [中文](README.zh.md)

The `mice` command is the sole supported Node application launcher: profiles are ordered stacks of plugin-bundle patch layers under the user's own overrides. SDK and ACP are profiles, not separate public bins. The Python runtime wheel packages this same command; the SDK defaults to `sdk`, and the minimal example selects `sdk-minimal`. [`src/args.ts`](src/args.ts) owns the command grammar, and [`src/bin.ts`](src/bin.ts) loads only the selected runner. Invalid commands, options from another mode, and fatal configuration or boot failures exit nonzero.

## Entry modes

| Command | Purpose |
|---|---|
| `mice <name>` / `mice --profile <name>` | Boot the named profile under `$MICE_HOME/profiles/<name>`. |
| `mice --profile <name> --from-default-profile <template>` | Replace a custom profile with a fresh copy of a shipped template, then boot it. |
| `mice --profile acp` | Serve automation clients over ACP stdio until disconnect. |
| `mice --profile headless "job"` | Run one fresh persisted session, print the final answer, and exit. |
| `mice --profile local "job"` | Run one fresh persisted session against a local small model with lean serial tools and tight context budgets. |
| `mice --profile local-models list|pull|use|delete` | Manage models on the local Ollama server; `use` downloads when missing and persists the default. |
| `mice --profile local-web` | Boot the browser application with the `local` small-model preset selected by default. |
| `mice` / `mice --profile local-tui` | Start the interactive terminal coding agent for local Ollama models, with `/help`, `/model`, `/resume`, and streaming tool trace. |
| `mice --profile sdk` | Serve SDK clients over JSON-RPC stdio until shutdown or disconnect. |
| `mice --profile sdk-minimal` | Serve SDK clients with the standalone minimal agent tree. |
| `mice web` | Boot the Web profile. |
| `mice plugin --profile <name> <pnpm args>` | Manage a profile's plugins by forwarding to pnpm in the profile directory. |

The local profiles (`local`, `local-tui`, `local-models`, `local-web`) install Ollama automatically when its executable is missing (`MICE_OLLAMA_AUTOINSTALL=0` disables this; `MICE_OLLAMA_INSTALL_TIMEOUT_MS` bounds it) and start a loopback `ollama serve` automatically when unreachable (`MICE_OLLAMA_AUTOSTART=0` disables startup; `MICE_OLLAMA_BIN` points to an existing executable). On an interactive TTY first run with no installed model, `mice` recommends a RAM-fit model and offers to download it through Mice; accepting persists the selection. Model downloads otherwise happen only through explicit commands such as `mice models use` or `/models use`.

The invoking directory is the default workspace root. The `web`, `headless`, `local`, `local-models`, `local-tui`, `local-web`, `sdk`, `sdk-minimal`, and `acp` profiles auto-initialize on first use from shipped templates. Create or reset another profile at a non-shipped name with `--from-default-profile`, or initialize a base-backed profile through `mice plugin`. The `desktop` name is reserved for the Electron-owned profile, so the CLI rejects boot and config-dump requests for it. The npm CLI also rejects its plugin-management requests; the [Desktop-installed command](../desktop/README.md#bundled-command-runtime) can manage the initialized Desktop profile using that installation’s runtime.

## App arguments

The launcher parses only its own flags and hands everything after them to the booted profile, where any injected app plugin may parse the shared immutable snapshot ([`mice-cmdline`](../../packages/boot/cmdline/README.md)). The first token the launcher does not recognize starts the app's arguments:

```sh
mice --profile web --port 8080       # --port belongs to the web app
mice --profile tui --resume <id>     # example, assuming the tui profile is installed; --resume belongs to the terminal app
mice --profile headless "run the tests"
mice --profile web --help            # the web app's flags, not the launcher's
mice --help                          # the launcher's own help
```

<a id="profiles"></a>
## Profiles

A profile directory holds a `package.json` (out-of-tree plugin dependencies plus the profile manifest `mice.profile` with its ordered `bundles` list) and a `cordis.patch.yml` (the user's own patch layer). `mice-hmr`, when enabled in YAML, watches the profile manifest, the profile and home patch files, and every `--patch` overlay file, then recomposes all layers through one serialized reload. Without HMR, changes apply on restart, except that a Config Editor save applies the current contents of every patch and overlay file. Edits arriving during watcher registration use the same nonfatal reload reporting as later edits. [Plugin Manager](../../packages/boot/plugin-manager/README.md) shares package operations and the profile write lock with `mice plugin`; package updates retain disabled bundle selections. CLI package commands inherit authentication variables and terminal descriptors, including interactive build approval; service calls retain their scrubbed environment and captured diagnostics.

Installation and profile startup enforce the declared `engines.mice` range, or Mice peer ranges when it is absent, against the same runtime version shown by `mice --version`. Incompatible plugins require an explicitly acknowledged exact-version exemption. The [plugin manager's compatibility reference](../../packages/boot/plugin-manager/README.md#version-compatibility-and-exemptions) documents `version-exemptions`, `allow-version`, `revoke-version`, persistence, and risks.

The tree composes over an empty root:
- each bundle's patch in `mice.profile.bundles` order
- then the profile's `cordis.patch.yml`, then the home-level `$MICE_HOME/cordis.patch.yml`
- then `--patch` overlays

Bundles named in `mice.profile.bundles` resolve from the mice installation first (`@mice-ai/mice-base`, `@mice-ai/mice-web-app`, `@mice-ai/mice-headless`, `@mice-ai/mice-local`, `@mice-ai/mice-local-models`, `@mice-ai/mice-local-tui`, `@mice-ai/mice-local-web`, `@mice-ai/mice-sdk-app`, `@mice-ai/mice-sdk-minimal`, `@mice-ai/mice-acp-app`), then from the profile's own `node_modules`, where pnpm installs out-of-tree plugins.

Use `--dump-default-config` and `--dump-config` to inspect the composed tree without booting it. `--dump-config-schema` imports the composed tree's declared plugin schemas and prints JSON Schema for entries and patches instead of configuration values; read the [schema-dump safety and scope](reference/README.md#config-schema-dump) before inspecting untrusted plugins.

The [CLI behavior reference](reference/README.md) owns exact layer precedence, flags, shutdown behavior, deployment defaults, and source execution. The [startup and reload failure table](../../packages/boot/app-boot/README.md#startup-and-reload-failures) compares optional and required plugin failures with configuration HMR.

## Optional overlays

`config/examples/` ships opt-in overlays for GitHub review webhooks, memory MCP servers, [cross-Session messages](../../docs/user/session-control.md) in Web profiles, and runtime Cordis tools. They are never part of a default profile; the [user guides](../../docs/user/guide/index.md) and [developer practice guides](../../docs/user/develop/practice/index.md) own setup and safety instructions.

## Installed payload

The published tarball carries the bundled runtime under `lib/`, the TypeScript under `src/`, the declaration and JavaScript maps beside the files they describe, and the documentation under `docs/`. `docs/` is build output: a complete `pnpm run build` or `pnpm run build:official` stages it once as the last artifact step, and packing publishes that staged copy; the package declares no lifecycle script.

`docs/` holds the documentation website's pages plus every upgrade guide, with the assets those pages reference. `docs/upgrade-guide/README.md` is generated during staging: it groups the guides by the release each `v<T>` directory upgrades from and lists each guide's title, English and Chinese descriptions, and relative paths. The Desktop application carries the same `docs/` and `src/` inside its `app.asar`. The generated `persistence-changes/` records, the `i18n/` guidelines, and the `*.i18n.yaml` consistency records are not published. Its pages keep the repository's relative links, so a link into `../packages/**` or into the omitted `persistence-changes/` records resolves only in a checkout.

## Development

Production runs require built package and frontend artifacts. From the repository root, run `pnpm run build` separately, then use `pnpm mice <args...>` to run the TypeScript entry and forward every argument; the [source-execution reference](reference/README.md#source-execution) owns the module-resolution contract.

The `@mice-ai/mice/profile-boot` export provides the shared profile lifecycle to the Desktop host. A resolved application profile supplies its own installation anchor for runtime package resolution while retaining the Harness home patch, proxy environment, telemetry switch, patch reload, and bounded shutdown.

Packaged installations call the same `runCli()` entry with their package-manager executable. The Desktop carrier also enables plugin operations for its initialized profile; npm launches omit these options. Installation-owned package environments apply only to plugin package operations; the invoking directory, ordinary profile selection, and agent-shell PATH retain their CLI meanings.

The [Web failure matrix](tests/profiles/web/tests/web-failure-matrix.expected.e2e.ts) runs the built CLI through startup failures and native configuration HMR with `awaitWriteFinish` enabled in `test:expected`. It verifies authenticated HTTP responses, diagnostics, recovery, process exits, and disposal without model API calls; the [startup acceptance](tests/profiles/web/tests/web-best-effort-startup.expected.e2e.ts) also covers the shipped required Web dependencies and port conflicts.
