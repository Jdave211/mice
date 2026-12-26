---
description: "Headless Playwright browser search provider for the Mice web capability (ctx.web): renders search result widgets, digests, and snippets without an API key."
kind: "package-reference"
---

# @mice-ai/mice-web-search-playwright

English | [中文](README.zh.md)

## Summary

`mice-web-search-playwright` renders a real search engine page in headless Playwright Chromium and returns cleaned result titles, snippets, visible context, widgets, and citeable links to `ctx.web`. It is the default Mice web search path: Google is tried first, then Brave, Yahoo, Startpage, and Bing when an engine presents a bot check. Brave is a search website rendered by Chromium, not a required browser app, and its rich results carry live scores, dates, and fixtures. Challenged engines are skipped for the rest of the process. No API key or account is required.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The local Mice profile mounts this provider automatically. Configure another composition beside `mice-web` and `mice-tool-web`:

```yaml
- name: '@mice-ai/mice-web'
  config:
    fetchProvider: http
    searchProvider: playwright
- name: '@mice-ai/mice-web-fetch-http'
- name: '@mice-ai/mice-web-search-playwright'
  config:
    engine: google
    timeoutMs: 20000
    settleMs: 1000
- name: '@mice-ai/mice-tool-web'
```

| Field | Default | Meaning |
|---|---|---|
| `engine` | `google` | First engine to render: `google`, `brave`, `yahoo`, `startpage`, or `bing` |
| `timeoutMs` | `20000` | Positive per-search navigation timeout in milliseconds |
| `settleMs` | `1000` | Non-negative render settle wait after DOM content loaded |
| `executablePath` | Playwright Chromium or `MICE_BROWSER_EXECUTABLE` | Explicit Chromium/Chrome executable |

`MICE_SEARCH_ENGINE` overrides `engine`; set `MICE_SEARXNG_URL` to switch the local profile to SearXNG. Browser lookup prefers `MICE_BROWSER_EXECUTABLE`, then Playwright's matching Chromium, then an installed Chrome/Chromium/Edge/Brave; when none exists, run `/browser install` in the Mice terminal or point `MICE_BROWSER_EXECUTABLE` at a browser executable.

<a id="understand-the-implementation"></a>
## Understand the implementation

`apply` constructs `PlaywrightSearchProvider`, registers it with `ctx.web.registerSearchProvider()` under the `playwright` id, and closes the shared browser on plugin unload. The provider lazily launches one headless Chromium browser, creates an isolated context per search, navigates the selected engine URL, waits `settleMs`, and extracts page title, URL, visible text lines, and external links. `page.evaluate` extracts structured result cards for Startpage, Yahoo, and Bing with clean titles and snippets, then falls back to a generic visible-anchor scan for other engines. `parseRenderedSearchPage` detects bot checks (`captcha`, `unusual traffic`, `/sorry/` URLs), falls back through the remaining engines in priority order, puts leading visible context plus clean result digests into the search content, and maps host-diverse external links to `sources`. Provider searches are serialized so multi-query `web_search` calls do not race browser startup, queries are normalized before URL building, and empty or challenged pages fall through to the next engine instead of returning the search page itself as a source. When fallback is used, the rendered content starts with a visible note naming the primary engine and the engine that actually rendered results.

<a id="model-experience"></a>
## Model Experience

### Rendered search context

#### What the model sees

The provider adds no prompt or schema. [`mice-tool-web`](../tool-web/README.md) renders `content` as search context before the source list; each source carries the title and nearby snippet from the rendered page. Content is capped at 2,200 characters and each source summary at 420 characters.

#### Token effect

Zero prompt tokens until `web_search` runs. A search adds up to 2,200 characters of rendered context plus up to five formatted sources within `mice-tool-web`'s caps.

#### KV Cache effect

Independent of the model request prefix; search output appends to conversation history after the prior request and does not invalidate earlier reuse.

## Known Limitations and Deferred Work

- **Headless engines can present bot checks.** Google frequently redirects headless browsers on shared IPs to an unusual-traffic challenge, so the provider falls back to Brave and the remaining engines and remembers the challenged engine for the rest of the process; Brave may rate-limit repeated headless queries, Startpage may occasionally challenge automated traffic, and result page structure may change without notice.
- **No authenticated browser profile.** Searches run in a fresh isolated context with no user cookies or logins.
- **Browser startup adds latency.** The first search launches Chromium; later searches reuse the process while the plugin remains mounted.

<a id="dev-note"></a>
### Dev Note

None.
