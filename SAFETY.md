# Safety


## Experimental status

Mice is experimental developer-preview software. It has not undergone a security audit and must not be treated as secure or production-ready.

The project can execute model-generated code and commands, load third-party plugins, and access the network, processes, credentials, and files made available to it. Incorrect model output, defects, misconfiguration, malicious input, or untrusted plugins may damage the host computer, modify or delete files, disclose data or credentials, or cause other unintended effects.

## Sandbox limitations

Sandboxing, approval prompts, and permission controls can reduce risk, but they do not guarantee isolation or prevent damage. Even correctly enforced restrictions cannot protect resources that the project is allowed to access.

Do not rely on Mice as the sole security control for untrusted workloads.

## Local data and network access

With a loopback `MICE_OLLAMA_URL`, model inference stays on the local Ollama endpoint, and the local profile does not send telemetry. This is not a confidentiality boundary: sessions, memory, trace spans, profiles, and connector credentials are stored under `$MICE_HOME` (default `~/.mice`) as plaintext local files. The credential file and some state directories use owner-only permissions, but data is not encrypted at rest and other files follow your umask.

Enabled tools — shell, file reads and writes, web search and fetch, Playwright browser tools (on by default), MCP servers, and `/connect` connectors — can read local data and send it to external services. Web pages, documents, tool output, and MCP responses are untrusted input that can steer model actions through prompt injection. Pointing `MICE_OLLAMA_URL` at a non-loopback server, or composing a provider that calls a cloud model API, sends prompts and context to that endpoint. Avoid entering secrets or sensitive data unless you accept that they may be stored locally in plaintext or exposed through enabled tools.

## Responsible use

- Run the project with the least privileges and access required.
- Prefer a disposable virtual machine, container, or dedicated environment.
- Keep backups of files that the project can access.
- Do not expose sensitive credentials or data unless you accept the risk.
- Review plugins, configuration, and proposed commands before allowing them to run.

## No warranty or liability

Use Mice at your own risk. The software is provided without warranty under the [MIT License](LICENSE). To the maximum extent permitted by applicable law, the authors and copyright holders are not responsible for damage to computers, loss or disclosure of data, loss of files, or other harm arising from use of the project.
