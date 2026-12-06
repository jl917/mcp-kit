# 3. Project Architecture & Directory Roles

## Top-Level Directory Structure

```
mcp-kit/
├── src/
│   ├── index.ts        # Library entry point
│   ├── server.ts       # MCP server entry point (stdio)
│   ├── cli.ts          # CLI entry point
│   ├── agent.test.ts   # Real-LLM test (excluded from the default test run)
│   ├── tools/          # MCP tool definitions
│   ├── exchange/       # Exchange-rate scraping domain
│   ├── tmdb/           # TMDB movie lookup domain
│   ├── system/         # Host metrics domain (battery / memory / CPU / disk)
│   ├── slack/          # Slack Web API domain (messages, threads, channels, digests)
│   └── common/         # Shared kit (never published separately, inlined into the bundle)
├── docs/               # Rspress documentation site content
├── scripts/            # Rspress plugin
├── skills/             # Hand-written SKILL.md
├── .github/workflows/  # CI/CD pipelines
├── package.json        # Single package config (@julong/mcp-kit)
├── tsconfig.json       # TypeScript config (@/* → src/*)
├── tsup.config.ts      # Bundling config
├── rstest.config.ts    # Test config
├── rslint.config.ts    # Lint config
├── rspress.config.ts   # Documentation site config
├── netlify.toml        # Netlify deployment config
├── release-please-config.json      # release-please config (single package)
├── .release-please-manifest.json   # Tracks the current version
└── CLAUDE.md           # Project context for AI assistants
```

## Layer Responsibilities

### `src/common/` — Shared Kit (Internal Only, Never Published Separately)

Not a separate package — just a module in the same source tree. `tsup` inlines it via `noExternal`, so it only exists inside the build output.

```
src/common/
├── kit/
│   ├── tool.ts     # Tool definitions: toolDef(), defineTool(), AnyToolDef type, text() helper
│   ├── server.ts   # MCP server: createMcpServer(), startServer(), installProcessGuards()
│   └── cli.ts      # CLI execution: runCli(), handleCliError()
├── agent/
│   ├── llm.ts      # createChatModel() — OpenAI-compatible chat model from env vars
│   ├── log.ts      # FileLogCallback, appendLog() — one .log file per taskId
│   ├── runner.ts   # runMcpAgent(), nodeMcpServer() — spawn MCP servers, run a deep agent
│   └── index.ts    # Agent-kit entry point (imported as `@/common/agent`, NOT via `@/common`)
├── .log/           # Agent run logs, one file per taskId (gitignored)
├── types.ts        # Common types (Nullable, Optional, MaybePromise)
├── constants.ts    # Common constants (VERSION)
└── index.ts        # Public entry point (re-exports all kit/*)
```

> `agent/` is deliberately **not** re-exported from `index.ts`. The build inlines every dependency
> via `noExternal`, so re-exporting it would drag langchain and deepagents into the published MCP
> server bundle. Consumers reach it through the separate `@/common/agent` path, and it stays out
> of `dist/`.
>
> This keeps the layering one-way: `src/common/agent` is the only place that assembles an agent —
> everything else ships MCP tools and nothing else. Proving the tools work under an LLM happens
> from a test that hands `@/common/agent` an MCP server and a prompt (see `src/agent.test.ts`).

### `src/tools/` — MCP Tool Definitions

```
src/tools/
├── index.ts        # tools re-export + UTILS_ENV_KEYS (env block in the generated README)
├── exchange.ts     # exchangeRatesTool, exchangeRateTool definitions
├── exchange.test.ts
├── movie.ts        # nowPlayingMoviesTool, upcomingMoviesTool, movieRecommendationsTool definitions
├── movie.test.ts
├── system.ts       # systemBatteryTool, systemMemoryTool, systemCpuTool, systemDiskTool, systemInfoTool definitions
├── system.test.ts
├── slack-schema.ts   # Input schemas, fail()/json() helpers shared by every Slack tool
├── slack.ts          # slack_send_message, slack_reply_thread, slack_add_reaction
├── slack-read.ts     # slack_list_channels, slack_get_channel_history, slack_get_thread, slack_search_messages, slack_get_user_info
├── slack-digest.ts   # slack_summarize_channel, slack_summarize_thread, slack_daily_report
├── slack-insight.ts  # slack_extract_action_items, slack_find_decisions, slack_find_unanswered, slack_project_status
└── slack.test.ts     # Every Slack handler, against a mocked Slack Web API
```

### `src/exchange/` — Exchange-Rate Scraping Domain

Opens Naver, Google, and Daum with Playwright and reads the rates directly. `playwright` resolves browser drivers from its own package directory at runtime, so it is left in `dependencies` and kept out of the bundle (marked `external` in `tsup.config.ts`).

```
src/exchange/
├── index.ts        # Parallel portal orchestration + timeout handling
├── types.ts        # Provider / CurrencyCode / ExchangeQuote definitions
├── parse.ts        # Number parsing, quoted-unit normalization, ExchangeQuote construction
├── wait.ts         # Waits until placeholder text is replaced by a real rate
├── browser.ts      # Chromium launch and browser context creation
└── providers/      # naver.ts · google.ts · daum.ts scrapers
```

### `src/tmdb/` — TMDB Movie Lookup Domain

Calls the [TMDB v3 REST API](https://developer.themoviedb.org/reference/intro/getting-started) over `fetch`. No browser and no extra dependency, so the whole domain is bundled like the rest of the source.

```
src/tmdb/
├── index.ts        # Domain entry point (re-exports)
├── types.ts        # TmdbMovie / MovieSummary / MovieListResult definitions and constants
├── client.ts       # Auth resolution, URL building, GET with a timeout
├── genres.ts       # Genre id → name table (cached per language), genre name resolution
├── normalize.ts    # Raw TMDB movie → MovieSummary
└── movies.ts       # now playing / upcoming / recommendation orchestration
```

Authentication comes from the environment: `TMDB_API_KEY` (v3 API key, sent as a query parameter) or `TMDB_ACCESS_TOKEN` (read access token, sent as a bearer header). When both are set the token wins, so the secret never lands in a URL.

### `src/system/` — Host Metrics Domain

Reads the machine the server runs on through [`systeminformation`](https://systeminformation.io). No network, no credential, and no browser — the package shells out to platform commands (`ioreg`, `vm_stat`, `df`, …), so every read is wrapped in a timeout.

```
src/system/
├── index.ts        # Domain entry point (re-exports)
├── types.ts        # SECTIONS, BatteryInfo / MemoryInfo / CpuLoadInfo / DiskUsage / SystemSnapshot, defaults
├── normalize.ts    # Raw systeminformation payload → the types above, plus pickPrimaryDisk()
└── collect.ts      # readBattery / readMemory / readCpu / readDisks / readSnapshot, timeouts
```

Three decisions in this domain exist because the raw numbers answer the wrong question:

- **CPU load is sampled twice.** `currentLoad()` reports the delta since the previous call, so the first call in a process is the average since boot. `readCpu()` primes it, waits `sampleMs` (at least 200ms — below that `systeminformation` returns its cached reading), then reads again.
- **Memory counts `active`, not `used`.** On macOS and Linux `used` includes cache and buffers, which puts an idle machine in the 90s. The reclaimable part is reported separately as `cachedBytes`.
- **One disk is chosen, not all of them.** macOS splits a single APFS container into several volumes and mounts a read-only system snapshot at `/`, which reports about 3% usage. `pickPrimaryDisk()` prefers `/System/Volumes/Data` on darwin, the working directory's drive on Windows, and `/` elsewhere. `allDisks` returns every mount instead.

`readSnapshot()` reads the requested sections concurrently, so asking for all four costs about as much as asking for CPU alone. A section that fails becomes `null` and the reason lands in `errors`, which is what separates "could not read the battery" from "this machine has no battery".

### `src/slack/` — Slack Web API Domain

Calls the [Slack Web API](https://docs.slack.dev/reference/methods) at `https://slack.com/api` over `fetch`, the same way `src/tmdb/` does. No browser and no extra dependency, so the whole domain is bundled like the rest of the source.

```
src/slack/
├── index.ts        # Domain entry point (re-exports)
├── types.ts        # Base URL, env keys, limits, raw Slack shapes, MessageRecord / ChannelSummary / UserSummary
├── client.ts       # Credential resolution, URL building, GET / POST with a timeout and envelope checking
├── normalize.ts    # ts ↔ ISO, mention and link rendering, raw payload → the types above
├── query.ts        # Time window resolution (since / until / hours), limit clamping
├── team.ts         # auth.test (who the token is), permalink building
├── users.ts        # User lookup and name cache, directory search by display name
├── channels.ts     # Channel listing, name → id resolution, opening a direct message
├── messages.ts     # History, thread, search, post, reaction
├── analyze.ts      # Question detection, keyword candidates, unanswered detection, thread grouping
└── digest.ts       # Shared material collection for the automation tools
```

Authentication comes from the environment: `SLACK_BOT_TOKEN` (a bot token, `xoxb-`) or `SLACK_USER_TOKEN` (a user token, `xoxp-`). Both are sent as `Authorization: Bearer`. A caller states which kind it prefers; that only orders the choice, so a method that accepts just one kind still receives the other and Slack answers with `not_allowed_token_type` rather than the client guessing. `slack_search_messages` is the one tool that needs the user token — `search.messages` refuses bot tokens.

Unlike TMDB, **no Slack credential is embedded at build time.** The TMDB key is a read-only key issued for public use, but a Slack token carries a workspace's conversations and write access — anyone holding the bundle could use it to enter the workspace. Slack tokens are read at call time only.

Four decisions in this domain exist because the raw API answers the wrong question:

- **Failure arrives as HTTP 200.** Slack reports application-level errors in the body (`ok: false` with a code like `channel_not_found`), so checking the status alone misses them. `slackCall()` opens that envelope and turns a failed one into a thrown error carrying Slack's code. Rate limits arrive as HTTP 429 with `retry-after` in seconds, which is put in the message so the caller learns how long to hold off.
- **History comes back newest first.** A model summarizing a conversation needs to follow it forward, so `fetchHistory()` sorts ascending. System messages (`subtype` join / leave / rename) are dropped by default — they are not conversation.
- **Message bodies are not written for people.** Slack sends `<@U123>`, `<#C1|dev>` and `<https://x|label>`. Left as is, a summarizing model cannot tell that `U123` is a person, so `renderText()` resolves the ids it knows (cached per process through `users.ts`) and strips the brackets from the rest. Permalinks are assembled from the one cached `auth.test` response instead of calling `chat.getPermalink` per message.
- **The automation tools do not call an LLM.** `src/common/agent` is test-only and must stay out of `dist/`, so a server-side summarizer would drag langchain into the published bundle. Instead `digest.ts` and `analyze.ts` collect the transcript, participant counts, thread grouping and keyword-matched candidates, and the model that called the tool writes the prose. `analyze.ts` reports *why* each candidate was picked (`matchedKeywords`) so the model can discard a bad hit.

`findUnanswered()` is the one piece of real judgement in the domain: a top-level message that reads as a question, has no thread reply, and has no reaction. Reactions count as a lightweight acknowledgement by default. Because some teams answer in the channel rather than in a thread, each candidate also reports how many later channel messages from other people fell inside `followUpMinutes`, leaving the final call to the model.

### `docs/` + `rspress.config.ts` — Rspress Documentation Site

```
docs/                          # Static markdown docs (01-*.md ~ 10-*.md)
├── index.md                   # Home page (Rspress hero layout)
├── 01-project-overview.md
├── ...
├── 10-commands.md
└── ko/                        # Korean locale
scripts/readme-docs-plugin.ts  # README → /api page plugin
rspress.config.ts              # Rspress config (sidebar, nav, plugins)
netlify.toml                   # Netlify deployment config
```

`readme-docs-plugin` renders the hand-written root `README.md` at the `/api` (and `/ko/api`) routes.

## End-to-End Data Flow

```
Tool definitions (src/tools/*.ts)
  │
  ├──→ src/index.ts        ─→ tsup build ─→ dist/index.js   (library)
  ├──→ src/server.ts       ─→ tsup build ─→ dist/server.js  (MCP server)
  └──→ src/cli.ts          ─→ tsup build ─→ dist/cli.js     (CLI)

Documentation is not generated from the tools — README.md and
skills/<bin>/SKILL.md are hand-written and must be edited alongside src/tools/*.ts.
```

**tsconfig path alias**: `@/*` → `./src/*` (root `tsconfig.json`; `rstest.config.ts` mirrors the same alias)

## Architecture Diagrams

### Module & Dependency Structure

```mermaid
graph TD
    subgraph Repo["mcp-kit (single pnpm repository)"]
        Common["src/common — @/common (shared kit, SSOT)<br/>tool.ts · server.ts · cli.ts"]
        Agent["src/common/agent — @/common/agent<br/>llm · log · runner (test-only)"]
        Exchange["src/exchange<br/>Naver / Google / Daum scrapers"]
        Tmdb["src/tmdb<br/>TMDB v3 REST client"]
        System["src/system<br/>systeminformation collectors"]
        Slack["src/slack<br/>Slack Web API client · digests"]
        Tools["src/tools<br/>exchange_rates · exchange_rate<br/>movies_now_playing · movies_upcoming · movie_recommendations<br/>system_battery · system_memory · system_cpu · system_disk · system_info<br/>slack_send_message · slack_reply_thread · slack_add_reaction<br/>slack_list_channels · slack_get_channel_history · slack_get_thread · slack_search_messages · slack_get_user_info<br/>slack_summarize_channel · slack_summarize_thread · slack_daily_report<br/>slack_extract_action_items · slack_find_decisions · slack_find_unanswered · slack_project_status"]
        Entries["src/index.ts · server.ts · cli.ts"]
        Site["docs + rspress.config.ts<br/>Rspress documentation site"]
    end

    Common --> Tools
    Exchange --> Tools
    Tmdb --> Tools
    System --> Tools
    Slack --> Tools
    Tools --> Entries
    Agent -.->|"used only by agent.test.ts<br/>(not in dist)"| Entries
    Entries -.->|"README → /api page"| Site
```

> `src/common` is never published as its own package — it is inlined into the bundle at build time.

### Internal Source Structure

```mermaid
graph LR
    subgraph pkg["src"]
        Tools["tools/*.ts<br/>toolDef({ name, description,<br/>inputSchema (zod), handler })"]
        Idx["tools/index.ts<br/>(tool aggregation)"]
        SrvE["server.ts → createMcpServer"]
        CliE["cli.ts → runCli"]
        IndexE["index.ts<br/>(library entry)"]
    end

    Tools --> Idx
    Idx --> SrvE
    Idx --> CliE
    Idx --> IndexE

    SrvE -->|StdioServerTransport| MCP["MCP client (AI agent)"]
    CliE -->|"argv → zod validation"| Term["Terminal stdout"]
    IndexE -->|import| Lib["Library consumer"]
```

One `tools` definition is consumed three ways: the MCP server (stdio), the CLI runner, and the library entry. Documentation is a fourth consumer, written by hand.

### Build Flow

```mermaid
flowchart TD
    A["pnpm dev / build"] --> B["tsup (tsup.config.ts)"]
    B --> C["dist/index.js · server.js · cli.js<br/>(shebang added, empty chunks pruned)"]
    C --> D["README.md / SKILL.md<br/>(hand-written, not touched by the build)"]
```

### Release Pipeline (.github/workflows/release.yml)

```mermaid
flowchart LR
    Push["push → main"] --> RP["release-please<br/>version PR / release"]
    RP --> Pub{"releases_created?"}
    Pub -->|true| Build["pnpm build"]
    Build --> Npm["pnpm publish (npm)"]
    Npm --> Asset["Upload SKILL.md to the release"]
    Asset --> Docs["docs:build → Netlify deploy"]
    Pub -->|false| End["Done"]
```

## Separation of Concerns

1. **Tool definitions live in `src/tools/`** — the MCP-facing interface belongs only here
2. **Domain logic lives in `src/exchange/`, `src/tmdb/`, `src/system/`, `src/slack/`** — scraping, parsing, timeout handling
3. **Shared MCP server/CLI logic lives in `src/common/kit/`** — server creation, CLI parsing, error handling
4. **`src/server.ts`** only passes the tool objects to `createMcpServer()` (a very thin layer)
5. **`src/cli.ts`** only passes the tool objects to `runCli()` (a very thin layer)

## Where to Add New Features

- **New tool**: add a file under `src/tools/` (or extend an existing one) and aggregate it in `src/tools/index.ts`
- **New portal/currency**: add a scraper under `src/exchange/providers/` and the constant in `src/exchange/types.ts`
- **New TMDB endpoint**: add the call in `src/tmdb/movies.ts` and the response type in `src/tmdb/types.ts`
- **New host metric**: add the section name to `SECTIONS` in `src/system/types.ts`, the conversion in `src/system/normalize.ts`, and the reader in `src/system/collect.ts`
- **New Slack method**: call it through `slackGet()` / `slackPost()` in the matching `src/slack/*.ts`, put the response type in `src/slack/types.ts`, and expose it from the matching `src/tools/slack*.ts`
- **New shared capability**: add a module under `src/common/kit/`
- **Build config changes**: edit the root `tsup.config.ts`
