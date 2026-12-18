---
description: "Headless Playwright browser search provider for the Mice web capability (ctx.web): renders search result widgets, digests, and snippets without an API key."
kind: "package-reference"
---

# @deepseek-ai/dsh-web-search-playwright

English | [中文](README.zh.md)

## Summary

`dsh-web-search-playwright` renders a real search engine page in headless Playwright Chromium and returns cleaned result titles, snippets, visible context, widgets, and citeable links to `ctx.web`. It is the default Mice web search path: Startpage is the default engine for clean web results and snippets, Yahoo can be selected for live score widgets, Bing and Brave are automatic fallbacks when an engine presents a bot check, and Google can be selected when its bot check is not triggered. No API key or account is required.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The local Mice profile mounts this provider automatically. Configure another composition beside `dsh-web` and `dsh-tool-web`:

```yaml
- name: '@deepseek-ai/dsh-web'
  config:
    fetchProvider: http
    searchProvider: playwright
- name: '@deepseek-ai/dsh-web-fetch-http'
- name: '@deepseek-ai/dsh-web-search-playwright'
  config:
    engine: startpage
    timeoutMs: 20000
    settleMs: 1000
- name: '@deepseek-ai/dsh-tool-web'
```

| Field | Default | Meaning |
|---|---|---|
| `engine` | `startpage` | Search engine to render: `startpage`, `yahoo`, `google`, `brave`, or `bing` |
| `timeoutMs` | `20000` | Positive per-search navigation timeout in milliseconds |
| `settleMs` | `1000` | Non-negative render settle wait after DOM content loaded |
| `executablePath` | Playwright Chromium or `MICE_BROWSER_EXECUTABLE` | Explicit Chromium/Chrome executable |

`MICE_SEARCH_ENGINE` overrides `engine`; set `MICE_SEARXNG_URL` to switch the local profile to SearXNG. Playwright Chromium must be installed with `npx playwright-core install chromium` or pointed at with `MICE_BROWSER_EXECUTABLE`.

<a id="understand-the-implementation"></a>
## Understand the implementation

`apply` constructs `PlaywrightSearchProvider`, registers it with `ctx.web.registerSearchProvider()` under the `playwright` id, and closes the shared browser on plugin unload. The provider lazily launches one headless Chromium browser, creates an isolated context per search, navigates the selected engine URL, waits `settleMs`, and extracts page title, URL, visible text lines, and external links. `page.evaluate` extracts structured result cards for Startpage, Yahoo, and Bing with clean titles and snippets, then falls back to a generic visible-anchor scan for other engines. `parseRenderedSearchPage` detects bot checks (`captcha`, `unusual traffic`, `/sorry/` URLs) and falls back through Startpage, Yahoo, Bing, and Brave, puts leading visible context plus clean result digests into the search content, and maps host-diverse external links to `sources`. Provider searches are serialized so multi-query `web_search` calls do not race browser startup, queries are normalized before URL building, and empty or challenged pages fall through to the next engine instead of returning the search page itself as a source. When fallback is used, the rendered content starts with a visible note naming the primary engine and the engine that actually rendered results.

<a id="model-experience"></a>
## Model Experience

### Rendered search context

#### What the model sees

The provider adds no prompt or schema. [`dsh-tool-web`](../tool-web/README.md) renders `content` as search context before the source list; each source carries the title and nearby snippet from the rendered page. Content is capped at 2,200 characters and each source summary at 420 characters.

#### Token effect

Zero prompt tokens until `web_search` runs. A search adds up to 2,200 characters of rendered context plus up to five formatted sources within `dsh-tool-web`'s caps.

#### KV Cache effect

Independent of the model request prefix; search output appends to conversation history after the prior request and does not invalidate earlier reuse.

## Known Limitations and Deferred Work

- **Headless engines can present bot checks.** Google frequently returns a captcha to headless browsers from shared IPs, Brave may rate-limit repeated headless queries, and Startpage may occasionally challenge automated traffic; the provider falls back through the remaining engines, and result page structure may change without notice.
- **No authenticated browser profile.** Searches run in a fresh isolated context with no user cookies or logins.
- **Browser startup adds latency.** The first search launches Chromium; later searches reuse the process while the plugin remains mounted.

<a id="dev-note"></a>
### Dev Note

None.
