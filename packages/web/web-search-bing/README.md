---
description: "The keyless Bing HTML search provider for ctx.web: a zero-configuration default search endpoint for local small-model profiles."
kind: "package-reference"
---

# @mice-ai/mice-web-search-bing

English | [中文](README.zh.md)

## Summary

With `mice-web-search-bing`, the harness searches the web through Bing's public HTML results page and needs no API key or account. It registers the `bing` search provider in `ctx.web` and is the default search path for the shipped `local`, `local-tui`, and `local-web` profiles when no SearXNG URL is configured. One failed HTTP, transport, or timeout response becomes a structured `WebError`; valid pages yield citeable source links and snippets.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The local profiles mount this provider automatically. To mount it in another composition, place it beside `mice-web` and `mice-tool-web` and select `bing` as the search provider.

```yaml
- name: '@mice-ai/mice-web'
  config:
    fetchProvider: http
    searchProvider: bing
- name: '@mice-ai/mice-web-fetch-http'
- name: '@mice-ai/mice-web-search-bing'
  config:
    timeoutMs: 15000
- name: '@mice-ai/mice-tool-web'
```

| Field | Default | Meaning |
|---|---|---|
| `endpoint` | `$MICE_BING_URL` or `https://www.bing.com/search` | HTML search endpoint URL; must use http or https |
| `timeoutMs` | `15000` | Positive per-search timeout in milliseconds |
| `market` | omitted | Optional Bing market parameter, such as `en-US` |

Set `MICE_SEARXNG_URL` on the local profiles to switch from this provider to the self-hosted SearXNG provider. Invalid endpoints or non-positive timeouts reject the plugin at load.

<a id="understand-the-implementation"></a>
## Understand the implementation

`apply` resolves the endpoint and timeout, constructs one `BingSearchProvider`, and registers it with `ctx.web.registerSearchProvider()` under the `bing` id. The provider's `available()` checks only validated configuration and makes no network call. Each search sends a GET with a browser-like `User-Agent` and `Accept-Language`, fuses the caller signal with a per-search timeout, and parses `<li>` blocks carrying the `b_algo` class. Result headings supply the title and link; Bing redirect links unwrap the base64url `u=a1...` target, direct HTTP(S) links pass through, duplicate URLs are skipped, and the first paragraph supplies the snippet. The web seam enforces `maxResults` and sets `truncated`, so the provider always returns `truncated: false`.

<a id="model-experience"></a>
## Model Experience

### Bing search outcome

#### What the model sees

This provider adds no prompt or schema. [`mice-tool-web`](../tool-web/README.md) renders returned sources into `web_search` results; a provider failure becomes a `WebError` surfaced as a structured error tool result. The provider description appears only in provider-selection surfaces, not in model requests.

#### Token effect

Zero prompt tokens. A search adds only the formatted search result within `mice-tool-web`'s configured source and summary caps.

#### KV Cache effect

Independent of the model request prefix; a search result appends to conversation history after the prior request and does not invalidate earlier reuse.

## Known Limitations and Deferred Work

- **HTML result page dependency.** Bing can change its markup or return bot/challenge pages without notice; in that case the provider returns no sources or a structured error. Point `endpoint` at a compatible mirror or switch to SearXNG when this matters.
- **No availability probe.** `available()` is configuration-only, so network failures surface at call time rather than hiding the tool.
- **Single query per request.** The provider executes one query per `search()` call; multi-query batching and de-duplication belong to `mice-tool-web`.

<a id="dev-note"></a>
### Dev Note

None.
