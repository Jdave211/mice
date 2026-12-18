---
description: "The self-hosted SearXNG search provider for ctx.web: how deployments wire a keyless local JSON search endpoint for small local models."
kind: "package-reference"
---

# @deepseek-ai/dsh-web-search-searxng

English | [中文](README.zh.md)

## Summary

With `dsh-web-search-searxng`, the harness searches the web through a self-hosted SearXNG instance's JSON API and needs no model API key. Choose it for local model profiles where search must stay on hardware the user controls. It registers the `searxng` search provider in `ctx.web`; one failed HTTP, timeout, or JSON response is a structured `WebError`, while valid responses yield deduplicated citeable sources and any SearXNG answers.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Run a SearXNG instance with the JSON format enabled, then mount this provider beside `dsh-web` and `dsh-tool-web` (or use the shipped `local`, `local-tui`, and `local-web` profiles). Configure the endpoint with `baseURL` or `DSH_SEARXNG_URL`.

```sh
# Enable `json` in SearXNG's search.formats setting, then:
export DSH_SEARXNG_URL=http://127.0.0.1:8080
dsh --profile local "search for recent releases of Node.js"
```

```yaml
- name: '@deepseek-ai/dsh-web'
  config:
    fetchProvider: http
    searchProvider: searxng
- name: '@deepseek-ai/dsh-web-fetch-http'
- name: '@deepseek-ai/dsh-web-search-searxng'
  config:
    baseURL: http://127.0.0.1:8080
    timeoutMs: 15000
    language: en
    safesearch: 0
- name: '@deepseek-ai/dsh-tool-web'
```

| Field | Default | Meaning |
|---|---|---|
| `baseURL` | `$DSH_SEARXNG_URL` or `http://127.0.0.1:8080` | SearXNG root, including any path prefix; `/search` is appended. Must be http or https |
| `timeoutMs` | `15000` | Positive per-search timeout in milliseconds |
| `language` | omitted | Optional SearXNG language filter, such as `en` or `en-US` |
| `safesearch` | omitted | Optional SearXNG safe-search level: `0` off, `1` moderate, `2` strict |

The generated configuration catalog documents every accepted field. Invalid base URLs or non-positive timeouts reject the plugin at load.

<a id="understand-the-implementation"></a>
## Understand the implementation

`apply` resolves the configured base URL and timeout, constructs one `SearxngSearchProvider`, and registers it with `ctx.web.registerSearchProvider()` under the `searxng` id with its English and Chinese picker descriptions. The provider's `available()` checks only the validated local configuration, so it makes no network call; `ready()` is omitted and therefore always true for any model route.

Each search builds `${baseURL}/search` with `q`, `format=json`, and the optional `language` and `safesearch` parameters, sends a plain GET with an explicit `User-Agent`, and fuses the caller signal with a per-search timeout. Results map each item's `url`, trimmed `title`, trimmed `content` as `snippet`, and a parseable `publishedDate` as `publishedAt`; duplicate URLs and unusable entries are skipped. Non-empty `answers` strings join into `content`. The service enforces `maxResults` and sets `truncated`, so the provider always returns `truncated: false`.

<a id="model-experience"></a>
## Model Experience

### SearXNG search outcome

#### What the model sees

This provider adds no prompt or schema. [`dsh-tool-web`](../tool-web/README.md) renders returned sources into `web_search` results; a provider failure becomes a `WebError` surfaced as a structured error tool result. The provider description appears only in provider-selection surfaces, not in model requests.

#### Token effect

Zero prompt tokens. A search adds only the formatted search result within `dsh-tool-web`'s configured source and summary caps.

#### KV Cache effect

Independent of the model request prefix; a search result appends to conversation history after the prior request and does not invalidate earlier reuse.

## Known Limitations and Deferred Work

- **SearXNG must enable JSON output.** A default SearXNG installation that disables `json` in `search.formats` returns a non-JSON response and fails the search with `WEB_PROVIDER_ERROR`.
- **No availability probe.** `available()` is configuration-only, so an unreachable instance surfaces at call time rather than hiding the tool.
- **Single query per request.** The provider executes one query per `search()` call; multi-query batching and de-duplication belong to `dsh-tool-web`.

<a id="dev-note"></a>
### Dev Note

None.
