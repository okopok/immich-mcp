# immich-mcp

[English](README.md) · [Русский](README.ru.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

A free and open-source [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server for
managing an [Immich](https://immich.app) instance.

It exposes **every operation of the official Immich API** (276 generated tools from the
OpenAPI specification, plus built-in helper tools such as `immich_upload_authorize` and, in
gateway mode, `immich_tools_search` / `immich_tools_list` / `immich_tools_enable`) to any MCP client such as Claude
Desktop, Claude Code, Cursor, Windsurf, OpenCode or the MCP Inspector. The runtime is built on
the official [`@immich/sdk`](https://www.npmjs.com/package/@immich/sdk), so requests are typed
and generated from the same source as the Immich web client.

> **Note:** This project is honestly *vibecoded* — built with heavy AI assistance for personal use.
> It is not affiliated with the Immich team. Read the [Safety](#safety) section and use it at your
> own risk (it can modify and delete data).

## Features

- **Complete coverage** — 276 generated tools across 41 API groups (Assets, Albums, People, Tags,
  Search, Memories, Shared links, Users, Jobs, Libraries, Trash, Stacks, Faces, Activities,
  Duplicates, Sessions, API keys, Queues, Backups, admin config, …), plus built-in tools
  (`immich_upload_authorize`, and gateway meta-tools `immich_tools_search` / `immich_tools_list` /
  `immich_tools_enable`).
- **Flattened request bodies** — DTO fields are exposed as first-class tool arguments, so an LLM
  does not have to nest everything under `body`.
- **File uploads & downloads** — multipart uploads accept a local file path (or a data URL);
  binary responses are written to the download directory and their path is returned. For remote
  HTTP clients, `immich_upload_authorize` returns a short-lived upload link and `curl` recipe.
- **Two transports** — `stdio` (local clients) and streamable `http` (remote/hosted), or both.
- **Filtering & safety** — tool surface presets, group/tool allow/deny lists, read-only mode, a
  confirmation gate for destructive/all mutations, and `dryRun` previews.
- **Gateway mode (lazy tool loading)** — expose only `immich_tools_search` / `immich_tools_list` /
  `immich_tools_enable` initially and enable tools on demand to keep client context small.
- **Resources & prompts** — server/user/library metadata as MCP resources plus ready-made prompts.
- **Skills over MCP (SEP-2640)** — uses the MCP SDK's official
  `io.modelcontextprotocol/skills` extension to serve 6 bundled Agent Skills (read-only/search,
  albums, people, duplicates, health, remote uploads) via `skills/list`, `skills/get`,
  `resources/directory/read` and `resources/read`.
- **Tasks (background jobs)** — implements the experimental MCP Tasks extension
  (`io.modelcontextprotocol/tasks`, SEP/Beta) via the SDK's `TasksExtension` +
  `InMemoryTaskStore`: long-running Immich operations return a task handle and run in the
  background when the client declares the extension, with cooperative cancellation and a
  synchronous fallback for all other clients.
- **Auto-generated & version-locked** — a code generator turns the OpenAPI spec into the tool
  manifest and cross-checks the derived SDK parameter names against `@immich/sdk` at build time.

## Requirements

- Node.js **20+** (required by the MCP TypeScript SDK v2 packages).
- Runtime dependencies: MCP TypeScript SDK v2 (`@modelcontextprotocol/server` ^2.6.0,
  `@modelcontextprotocol/node` ^2.1.3; `@modelcontextprotocol/client` ^2.6.0 in tests) and
  `zod` ^4.2.0.
- An Immich **API key** (Account Settings → API Keys) or an access token.

## Installation

```bash
git clone <this-repo> immich-mcp
cd immich-mcp
npm install
npm run build
```

## Configuration

All configuration is via environment variables:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `IMMICH_BASE_URL` | yes | — | Immich API base URL, e.g. `http://localhost:2283/api`. `/api` is appended automatically if missing. |
| `IMMICH_PUBLIC_URL` | no | `IMMICH_BASE_URL` | Immich base URL as reachable by users/clients, e.g. `http://192.168.1.94:2283`. Used for user-facing links (asset pages `<url>/photos/<assetId>`, announced in the server `instructions`) and for the `upload_url`/`curl_recipe` returned by `immich_upload_authorize`. `/api` is appended automatically if missing; API calls from the server still use `IMMICH_BASE_URL`. |
| `IMMICH_API_KEY` | one of | — | Immich API key. |
| `IMMICH_ACCESS_TOKEN` | one of | — | Bearer access token (used if no API key is set). |
| `IMMICH_HEADERS` | no | `{}` | Extra JSON headers sent with every request. |
| `IMMICH_MCP_TRANSPORT` | no | `stdio` | `stdio`, `http` or `both`. |
| `IMMICH_MCP_HTTP_HOST` | no | `127.0.0.1` | HTTP bind host (`0.0.0.0` in Docker). |
| `IMMICH_MCP_HTTP_PORT` | no | `3000` | HTTP port. |
| `IMMICH_MCP_HTTP_PATH` | no | `/mcp` | HTTP endpoint path. |
| `IMMICH_MCP_HTTP_AUTH_TOKEN` | no | — | If set, HTTP requests must send `Authorization: Bearer <token>`. |
| `IMMICH_MCP_DOWNLOAD_DIR` | no | `./downloads` | Where downloaded/binary files are written. |
| `IMMICH_MCP_MAX_RESULT_CHARS` | no | `200000` | Truncate large tool results. |
| `IMMICH_MCP_TAGS` | no | — | Comma-separated group allow-list (e.g. `Assets,Albums,Search`). Overrides `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_EXCLUDE_TAGS` | no | — | Comma-separated group deny-list. Overrides `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_TOOLS` | no | — | Comma-separated tool allow-list. Overrides `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_EXCLUDE_TOOLS` | no | — | Comma-separated tool deny-list. Overrides `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_READONLY` | no | `0` | Set to `1` to expose only `GET` operations. Overrides `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_PRESET` | no | — | Tool surface preset: `minimal`, `photos`, `readonly` or `admin`. Explicit filter env vars above override the preset. |
| `IMMICH_MCP_CONFIRM_MODE` | no | `destructive` | Mutation confirmation gate: `none` (never ask), `destructive` (HTTP `DELETE` plus `emptyQueue`/`emptyTrash` require `confirm: true`), `all` (every non-`GET` operation requires `confirm: true`). Refused calls return an MCP error with `isError: true` telling the model to re-run with `confirm: true`. |
| `IMMICH_MCP_TOOL_MODE` | no | `static` | `static` exposes all generated tools up front; `gateway` exposes only `immich_tools_search` / `immich_tools_list` / `immich_tools_enable` and enables tools on demand. |
| `IMMICH_MCP_SKILLS` | no | `1` | Set to `0`/`false` to disable the Skills over MCP extension completely (no capability declaration, `skills/*` methods, or `skill://` resources). |
| `IMMICH_MCP_SKILLS_DIR` | no | bundled `skills/` | Directory containing skill folders (`SKILL.md` plus optional supporting files). Loaded once at startup via the SDK Skills extension; invalid skills are skipped with a warning. |
| `IMMICH_MCP_TASKS` | no | `1` | Set to `0`/`false` to disable the MCP Tasks extension completely (no capability declaration, no task handles; all tools run synchronously). |
| `IMMICH_MCP_TASKS_TOOLS` | no | curated 10-tool list | Comma-separated list of generated tool names that become background tasks when the client declares the tasks extension. Overrides the default list; built-in `immich_upload_authorize` and gateway meta-tools are not task-capable. |
| `IMMICH_MCP_LOG_LEVEL` | no | `info` | `debug`, `info`, `warn`, `error` (logs go to stderr). |

See [`.env.example`](.env.example) for a copy-paste template.

## Usage

### stdio (Claude Desktop / Cursor / Windsurf)

Add an entry to your MCP client configuration, for example `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "immich": {
      "command": "node",
      "args": ["/absolute/path/to/immich-mcp/dist/index.js"],
      "env": {
        "IMMICH_BASE_URL": "http://localhost:2283/api",
        "IMMICH_API_KEY": "your-api-key"
      }
    }
  }
}
```

### OpenCode

OpenCode (V2) configures MCP servers under `mcp.servers`. Secrets are best referenced with
`{env:NAME}` substitution so they never live in the config file.

A ready-to-copy file is in [`examples/opencode.jsonc`](examples/opencode.jsonc).

**Local server (stdio)** — add to `opencode.jsonc` in your project, or to the global
`~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "immich": {
        "type": "local",
        "command": ["node", "/absolute/path/to/immich-mcp/dist/index.js"],
        "environment": {
          "IMMICH_BASE_URL": "http://localhost:2283/api",
          "IMMICH_API_KEY": "{env:IMMICH_API_KEY}"
        }
      }
    }
  }
}
```

**Remote server (streamable HTTP)** — first run this server with `IMMICH_MCP_TRANSPORT=http`
and an auth token (see [Streamable HTTP](#streamable-http)), then point OpenCode at it:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "immich": {
        "type": "remote",
        "url": "http://127.0.0.1:3000/mcp",
        "oauth": false,
        "headers": {
          "Authorization": "Bearer {env:IMMICH_MCP_HTTP_AUTH_TOKEN}"
        }
      }
    }
  }
}
```

**Add it from the CLI** instead of editing JSON:

```sh
# global (all projects) or omit --global for project-local
opencode mcp add immich --global -- node /absolute/path/to/immich-mcp/dist/index.js
opencode mcp add immich --url http://127.0.0.1:3000/mcp   # remote

opencode mcp list        # show connection state
```

Then open the MCP panel with `/mcps` to connect or inspect the server.

A few OpenCode-specific notes:

- OpenCode names tools `<server>_<tool>`. With the server named `immich`, `immich_search_assets`
  is exposed as `immich_immich_search_assets`; under the default Code Mode you call it as
  `tools.immich.immich_search_assets(...)`. Set `"codemode": false` to expose the native tool names.
- Immich exposes **276 generated tools (~300 KiB of schemas)** plus built-in tools, which consumes
  model context. Consider narrowing the surface with a preset or gateway mode, e.g. add to
  `environment`:
  `"IMMICH_MCP_PRESET": "photos"`, `"IMMICH_MCP_PRESET": "minimal"`, `"IMMICH_MCP_TOOL_MODE": "gateway"`,
  `"IMMICH_MCP_TAGS": "Assets,Albums,People,Search,Memories"` or `"IMMICH_MCP_READONLY": "1"`.
- Use `"disabled": true` to keep the server configured without connecting it.
- Timeouts can be tuned under `mcp.timeout` (e.g. `"execution"` for long uploads/downloads).

### Streamable HTTP

```bash
IMMICH_BASE_URL=http://localhost:2283/api \
IMMICH_API_KEY=your-api-key \
IMMICH_MCP_TRANSPORT=http \
IMMICH_MCP_HTTP_AUTH_TOKEN=secret \
node dist/index.js
# MCP endpoint: http://127.0.0.1:3000/mcp   (health: /health)
```

Point an HTTP-capable MCP client at `http://127.0.0.1:3000/mcp`.

### Tool surface presets

Set `IMMICH_MCP_PRESET` to shrink the exposed tool surface without listing groups by hand:

| Preset | Exposes |
| --- | --- |
| `minimal` | Groups Assets, Albums, Search, People. |
| `photos` | Groups Assets, Albums, Search, People, Tags, Memories, Shared links, Activities, Stacks, Timeline, Trash, Download, Map, Views. |
| `readonly` | Read-only (`GET`/`HEAD`) operations across all groups. |
| `admin` | Groups Users (admin), Maintenance (admin), Config (admin), Authentication (admin), Database Backups (admin), Jobs, Queues, Libraries, Server, System config, System metadata, Sync, API keys, Sessions, Users, Trash. |

Explicit filter variables (`IMMICH_MCP_TAGS`, `IMMICH_MCP_EXCLUDE_TAGS`, `IMMICH_MCP_TOOLS`,
`IMMICH_MCP_EXCLUDE_TOOLS`, `IMMICH_MCP_READONLY`) override the preset.

### Gateway mode (lazy tool loading)

With `IMMICH_MCP_TOOL_MODE=gateway` the server initially exposes only three meta-tools instead of
all generated tools (plus built-ins, resources and prompts):

- `immich_tools_search` — searches the available tools by keywords (`query`, required) across tool
  name, operation id, summary, tag, path and description; optional `tag` restricts to one group and
  `limit` (default 20, max 100) caps the number of results.
- `immich_tools_list` — returns groups and counts, or the tools of one group when passed `tag`.
- `immich_tools_enable` — enables matching tools via `tags?: string[]`, `tools?: string[]` and/or
  `all?: boolean`. It emits MCP `notifications/tools/list_changed` so clients refresh `tools/list`.

> **Note:** The HTTP transport is stateless, so in HTTP mode the enabled-tool set is shared
> process-wide across all clients of that server process.

### Mutation safety (`confirm` / `dryRun`)

`IMMICH_MCP_CONFIRM_MODE` controls a confirmation gate in the tool invocation path (default
`destructive`):

- `none` — no confirmation required.
- `destructive` — destructive operations (HTTP `DELETE` plus `emptyQueue`/`emptyTrash`) refuse to
  run unless the tool call includes `confirm: true`.
- `all` — every data-modifying (non-`GET`) operation requires `confirm: true`.

Refused calls return an MCP tool error (`isError: true`) telling the model to re-run with
`confirm: true`.

The four tools `immich_delete_assets`, `immich_delete_album`, `immich_remove_asset_from_album` and
`immich_delete_tag` also accept `dryRun: true`. With `dryRun: true` the server returns a preview of
what would be affected without calling Immich; `dryRun` does not require `confirm`.

### Remote uploads (HTTP)

`immich_upload_authorize` is a built-in tool registered in both `static` and `gateway` modes. It is
hidden in read-only mode (`IMMICH_MCP_READONLY=1` / `IMMICH_MCP_PRESET=readonly`) because it creates
an album and a shared link. It takes `albumName?`, `albumId?`, `ttlMinutes?` (default `60`, range `1..1440`),
`allowDownload?` (default `false`) and `password?`. It finds an existing album by exact name or
creates a new one (or uses `albumId`), creates a short-lived shared link with `allowUpload: true`
and an expiry, and returns JSON `{ album_id, album_name, share_key, upload_url, expires_at,
curl_recipe, notes }`. The MCP client (running on the user's machine) then POSTs local files
directly to Immich with the returned `curl_recipe` (multipart fields: `assetData`,
`fileCreatedAt`, `fileModifiedAt`), so the Immich API key never leaves the MCP server and the
server does not need access to the client's disk. Existing `data:` URL uploads over HTTP still
work for small files.

```json
{
  "name": "immich_upload_authorize",
  "arguments": { "albumName": "Holiday 2026", "ttlMinutes": 30 }
}
```

The returned recipe outline is JSON with the share key, expiry, and a ready-to-run `curl` command
that posts each local file to `upload_url` with the multipart fields above. `upload_url` and
`curl_recipe` are built from `IMMICH_PUBLIC_URL` (falling back to `IMMICH_BASE_URL`) so remote
clients receive a reachable host instead of `127.0.0.1`. The server `instructions` likewise
announce `<IMMICH_PUBLIC_URL>/photos/<assetId>` as the link format for asset pages shown to the
user; the `immich-photo-search` skill tells the model to use it.

### Skills over MCP (SEP-2640)

The server implements the official MCP **Skills over MCP** extension
([`io.modelcontextprotocol/skills`](https://github.com/modelcontextprotocol/ext-skills), SEP-2640,
Beta stage; see the
[overview](https://modelcontextprotocol.io/extensions/skills/overview)) using the MCP TypeScript
SDK's built-in Skills extension: `loadSkills(dir, { onWarning })` from
`@modelcontextprotocol/server/ext/skills/node` returns a `SkillCatalog`, which is passed to
`new McpServer(info, { extensions: [skillsCatalog] })`. Skills are static Agent Skills loaded from
a directory at server startup (no hot reload), by default the bundled `skills/` directory; the
catalog is loaded once per directory and cached. The SDK validates each skill and skips invalid
ones via the `onWarning` callback (logged to stderr), and computes manifests with SHA-256 digests
and byte sizes.

**Negotiation.** The SDK declares in the `initialize` response the `resources` capability and
`capabilities.extensions["io.modelcontextprotocol/skills"] = { "directoryRead": true }`, and the
`instructions` field mentions that skills are available (`skills/list`, `skills/get`,
`resources/read`), so hosts without the extension can still read `skill://` resources as ordinary
resources. Both SDK v2 entry points support legacy `2025-11-25` clients (which see
`capabilities.extensions` in the `initialize` result) and modern `2026-07-28` clients (which
negotiate via `server/discover` and receive the `resultType` / `ttlMs` / `cacheScope` fields from
the SDK).

**Methods.**

| Method | Params | Result |
| --- | --- | --- |
| `skills/list` | `{}` or `{ "cursor": "<opaque>" }` | `{ "skills": [ ... ], "nextCursor"?: "<opaque>" }` — paginated by the SDK (default page size 100). |
| `skills/get` | `{ "uri": "skill://<name>/SKILL.md" }` | `{ "skill": <entry> }`; works even if the skill was not listed. |
| `resources/directory/read` | `{ "uri": "skill://<name>" }` (no trailing slash) or a subdirectory URI, plus optional `cursor` | `{ "resources": [ { "uri", "name", "mimeType", "size"? } ], "nextCursor"?: "<opaque>" }`; direct children only, paginated by the SDK (default page size 100); subdirectories use `mimeType: "inode/directory"`. |
| `resources/read` | `{ "uri": "skill://<name>/SKILL.md" }` or a supporting file URI | Standard MCP resource contents (e.g. `mimeType: "text/markdown"`). |

The SDK serves all of these methods and computes the manifests. Each skill entry has the shape
`{ "uri": "skill://<name>/SKILL.md", "frontmatter": { ...verbatim YAML frontmatter... }, "resources": [ { "uri": "...", "digest": "sha256:<64 lowercase hex>", "size": <bytes> } ] }`.
Manifests include `SKILL.md` and all supporting files with SHA-256 digests and byte sizes computed
from the served bytes. Unknown skill, file or non-directory URIs return JSON-RPC error `-32602`
(Invalid params).

**URI layout.** A skill's entry point is `skill://<name>/SKILL.md`; supporting files are served
under the same prefix (for example `skill://immich-photo-search/references/search-filters.md`).

**Validation.** The SDK validates skills at load time: `SKILL.md` must begin with YAML frontmatter
containing `name` (1–64 lowercase letters, digits or single hyphens, matching the skill folder
name) and `description` (1–1024 chars), plus optional `compatibility` (≤500 chars) and `metadata`
(string→string map). Per-skill limits are 512 files / 16 MiB. Invalid skills are skipped with a
warning.

**Bundled skills.**

| Skill | What it helps with |
| --- | --- |
| `immich-photo-search` | Find and present photos/videos using smart search, metadata filters, people, places and dates (supporting file `references/search-filters.md`). |
| `immich-album-builder` | Create/organise albums from search criteria and share them safely. |
| `immich-people-cleanup` | Review face clusters, rename and merge duplicate people, with explicit confirmation. |
| `immich-duplicate-cleanup` | Review duplicate asset groups and resolve them safely (explicit user approval + `confirm: true`). |
| `immich-library-health` | Read-only health report across server stats, storage, queues/jobs and integrity reports (supporting file `references/health-checks.md`). |
| `immich-remote-upload` | Upload local files from a remote client via `immich_upload_authorize` + the returned `curl` recipe (supporting file `references/curl-examples.md`). |

**Configuration.** `IMMICH_MCP_SKILLS` (default `1`) disables the extension completely when set to
`0`/`false` — the SDK extension is not loaded, so there is no capability declaration, no
`skills/*` methods, and no `skill://` resources. `IMMICH_MCP_SKILLS_DIR` points to an alternative
directory of skill folders (a missing directory logs a warning and disables the extension). The
bundled `skills/` directory is shipped in the npm tarball and copied into the Docker runtime image
at `/app/skills`.

**Usage example.** A client that supports the extension typically discovers skills, asks the user
or model to approve a manifest, then reads the skill and its supporting files on demand:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "skills/list", "params": {} }
```

Then `skills/get` with `{ "uri": "skill://immich-photo-search/SKILL.md" }`, followed by
`resources/read` for `skill://immich-photo-search/SKILL.md` and, when needed,
`resources/read` for `skill://immich-photo-search/references/search-filters.md` (or list a skill
directory with `resources/directory/read` and `{ "uri": "skill://immich-photo-search" }`).

### Tasks (background jobs)

The server implements the experimental MCP **Tasks** extension
(`io.modelcontextprotocol/tasks`, SEP/Beta, experimental SDK API) so long-running Immich operations can return a task handle
immediately and finish in the background instead of blocking the tool call. It uses the official
MCP TypeScript SDK extension: `TasksExtension` + `InMemoryTaskStore` from
`@modelcontextprotocol/server/ext/tasks`. `src/tasks.ts` owns a process-wide singleton runtime
(`getTasksRuntime`, `closeTasksRuntime`) because tasks outlive both the request and the
per-request `McpServer` built by `createMcpHandler`; the store is **in-memory only**, so task
records/TTL live in the process, are lost on restart (not durable), and tasks require a
long-lived server process. `src/index.ts` closes the runtime on shutdown.

**Protocol.** Tasks require the modern protocol revision `2026-07-28` (served through
`serveStdio` and `createMcpHandler`, which the project already uses). The server advertises
`capabilities.extensions["io.modelcontextprotocol/tasks"]`, and the SDK serves `tasks/get`,
`tasks/update` and `tasks/cancel`.

**Flow.** When a client declares `io.modelcontextprotocol/tasks` in its request capabilities and
calls a task-capable tool, the server answers immediately with a task handle
(`resultType: "task"`) and runs the Immich call in the background; the SDK's
`TasksExtension.create()` creates the task. The suggested client polling interval is 1000 ms, and
task records are retained in memory for 60 minutes (`ttlMs` 1h).

**Task-capable tools (default).**

| Tool | Why it can be slow |
| --- | --- |
| `immich_download_archive` | Builds and downloads a potentially large archive. |
| `immich_upload_asset` | Uploads a local file to Immich. |
| `immich_get_integrity_report_csv` | Generates and downloads an integrity report CSV. |
| `immich_run_queue_command_legacy` | Runs a legacy queue command. |
| `immich_run_asset_jobs` | Kicks off asset jobs. |
| `immich_create_job` | Creates a background job. |
| `immich_update_assets` | Bulk-updates assets. |
| `immich_bulk_tag_assets` | Tags many assets. |
| `immich_untag_assets` | Removes a tag from many assets (HTTP `DELETE`). |
| `immich_update_bulk_asset_metadata` | Bulk-updates asset metadata. |

Only generated tools can be task-capable; built-in `immich_upload_authorize` and gateway
meta-tools (`immich_tools_search` / `immich_tools_list` / `immich_tools_enable`) are not. Override the list with
`IMMICH_MCP_TASKS_TOOLS` (comma-separated tool names), or disable the extension entirely with
`IMMICH_MCP_TASKS=0`/`false` (no capability declaration, no task handles, all tools synchronous).

**Cancellation.** Cancellation is cooperative: `tasks/cancel` aborts the task's signal and the
task settles as `cancelled`. An in-flight Immich HTTP request may still finish in the background,
but its result is ignored and the task stays cancelled.

**Fallback.** Clients that do not declare the tasks extension (including legacy `2025-11-25`
clients) and non-task-capable tools get the normal synchronous tool result.

**Safety.** The synchronous preflight (`dryRun` preview and `confirm: true` gate) runs **before**
task creation: refusals and previews are returned immediately as normal tool results
(`kind: "result"`), and only permitted/confirmed calls become tasks. `immich_untag_assets`
(HTTP `DELETE`) still requires `confirm: true` under the default `destructive` confirm mode even
though it is task-capable.

**Client usage.** Task-capable clients use `TasksClientExtension` from
`@modelcontextprotocol/client/ext/tasks` with `versionNegotiation: { mode: "auto" }`.
`tasks.callTool()` returns `{ kind: "task" }` or `{ kind: "result" }`; then poll/await with
`tasks.waitFor(taskId)`, inspect with `tasks.get(taskId)`, or stop with `tasks.cancel(taskId)`.
A plain `client.callTool` rejects `resultType: "task"`, so task-capable clients must use the
extension (the server still falls back to synchronous results for plain clients). Example:

```ts
import { Client } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";

const tasks = new TasksClientExtension();
const client = new Client(
  { name: "my-client", version: "1.0.0" },
  { versionNegotiation: { mode: "auto" }, extensions: [tasks] },
);

const started = await tasks.callTool({
  name: "immich_create_job",
  arguments: { name: "person-cleanup" },
});
if (started.kind === "task") {
  const done = await tasks.waitFor(started.task.taskId);
  // done.status: "completed" | "failed" | "cancelled"; done.result holds the tool result
} else {
  // synchronous result (non-task tool, preflight refusal, or fallback)
}
```

**Tests.** `test/tasks.test.mjs` exercises tasks end-to-end over stdio and stateless HTTP
(capability declaration, task completion, synchronous fallback, synchronous safety preflight,
cooperative cancellation, `IMMICH_MCP_TASKS=0`, `IMMICH_MCP_TASKS_TOOLS` override);
`test/unit/tasks.test.mjs` covers config defaults/overrides, the runtime singleton and
`isTaskCapable`.

### Docker

```bash
docker compose up --build
```

`docker-compose.yml` runs the server in HTTP mode on port `3000` and reads `IMMICH_BASE_URL`
and `IMMICH_API_KEY` from the environment/`.env`.

**Every `docker build` refreshes the Immich API definitions.** The build downloads the current
OpenAPI specification and `@immich/sdk` typings, regenerates the MCP tool manifest, and only then
compiles — so a rebuilt image never uses stale tools. To also bump the Immich SDK (and therefore
the API version) at build time, pass `IMMICH_SDK_VERSION`:

```bash
# Update to the newest published Immich SDK/spec:
IMMICH_SDK_VERSION=latest docker compose build

# Or pin a specific version:
docker build --build-arg IMMICH_SDK_VERSION=3.3.0 -t immich-mcp .
```

Docker caches layers, so the download only re-runs when an input changes. To force a fresh refresh
anyway (CI does this automatically via `github.run_id`), pass a changing `IMMICH_REFRESH` value:

```bash
IMMICH_REFRESH=$(date +%s) docker compose build
```

Published images are **multi-architecture** (`linux/amd64` and `linux/arm64`), so Apple Silicon
Macs pull a native `arm64` image. Locally, `docker build` / `docker compose build` produce an image
for the host architecture automatically. The bundled `skills/` directory is copied into the runtime
image at `/app/skills`, so Skills over MCP work out of the box in Docker too.

### CLI helpers

```bash
node dist/index.js --help         # usage
node dist/index.js --list-tools   # every tool: name, method/path, summary
node dist/index.js --list-groups  # tool counts per API group
```

## Tool naming

Tools are named `immich_<snake_case operationId>`, e.g.:

| Tool | Operation |
| --- | --- |
| `immich_search_assets` | `POST /search/metadata` — smart/metadata search |
| `immich_get_all_albums` | `GET /albums` |
| `immich_create_album` | `POST /albums` |
| `immich_upload_asset` | `POST /assets` — uploads a local file |
| `immich_download_asset` | `GET /assets/{id}/original` — saves the file locally |
| `immich_delete_assets` | `DELETE /assets` |
| `immich_run_queue_command` | queue/job control |

Generated tools = **276** plus built-in tools. Built-ins include `immich_upload_authorize` in both
tool modes (except read-only mode), and the gateway meta-tools `immich_tools_search` /
`immich_tools_list` / `immich_tools_enable` when `IMMICH_MCP_TOOL_MODE=gateway`. Agent Skills are not tools: they are
served as `skill://` resources and through the Skills extension methods (see
[Skills over MCP](#skills-over-mcp-sep-2640)).

Each tool carries MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`) so clients
can request confirmation for destructive actions. The server additionally enforces the
`IMMICH_MCP_CONFIRM_MODE` confirmation gate (`confirm: true`) and supports `dryRun: true` previews
on `immich_delete_assets`, `immich_delete_album`, `immich_remove_asset_from_album` and
`immich_delete_tag`.

### API groups

```
  4  Activities              8  Memories                6  Sessions
 13  Albums                 12  People                  9  Shared links
  7  API keys                4  Plugins                 7  Stacks
  4  Asset files             5  Queues                  4  Sync
 26  Assets                 10  Search                  4  System config
 17  Authentication         14  Server                  4  System metadata
  1  Authentication (admin)  5  Database Backups        9  Tags
 16  Users                  11  Users (admin)           2  Timeline
...                         ...                        3  Trash
                                                        8  Workflows
```

Run `--list-groups` for the exact, current list.

## Resources

| URI | Contents |
| --- | --- |
| `immich://server/about` | Version & build info |
| `immich://server/version` | Server version |
| `immich://server/storage` | Disk usage per storage location |
| `immich://server/statistics` | Aggregate statistics |
| `immich://user/me` | Authenticated user profile |
| `immich://albums` | All albums |
| `immich://people` | All people |
| `immich://tags` | All tags |
| `immich://memories` | Current memories |
| `skill://<name>/SKILL.md` | Bundled Agent Skills and supporting files when Skills over MCP is enabled (see [Skills over MCP](#skills-over-mcp-sep-2640)) |

When Skills are enabled, the SDK's Skills extension serves skill files with standard
`resources/read` even for clients that do not implement the extension, and exposes the skill
catalog and manifests through `skills/list`, `skills/get` and `resources/directory/read`; disable
everything with `IMMICH_MCP_SKILLS=0`.

## Prompts

- `search_media` — guided asset search.
- `organize_album` — create/update an album from search criteria.
- `library_report` — summarise library health.

## Safety

This server can **modify and delete** data. Recommendations:

- Create a dedicated Immich API key and restrict its permissions.
- Keep `IMMICH_MCP_CONFIRM_MODE` at its default `destructive` (or use `all` to require
  `confirm: true` on every non-`GET` call). Refused calls return an MCP tool error with
  `isError: true` telling the model to re-run with `confirm: true`.
- Use `IMMICH_MCP_PRESET` (e.g. `photos`, `minimal`), `IMMICH_MCP_TOOL_MODE=gateway`, or
  `IMMICH_MCP_EXCLUDE_TAGS` / `IMMICH_MCP_EXCLUDE_TOOLS` to hide destructive tools
  (e.g. `Maintenance (admin)`, `Database Backups (admin)`, `Users (admin)`).
- Set `IMMICH_MCP_READONLY=1` (or `IMMICH_MCP_PRESET=readonly`) for a strictly read-only server.
- Preview destructive calls with `dryRun: true` where available (`immich_delete_assets`,
  `immich_delete_album`, `immich_remove_asset_from_album`, `immich_delete_tag`); `dryRun` does not
  require `confirm`.
- Background tasks do not bypass safety: the `confirm`/`dryRun` preflight still runs
  synchronously before a task starts, so refusals and previews are returned immediately and only
  permitted/confirmed calls become tasks (e.g. `immich_untag_assets` still needs `confirm: true`
  under the default confirm mode).
- When using HTTP, always set `IMMICH_MCP_HTTP_AUTH_TOKEN` and terminate TLS in front of it.

## Updating

### Update immich-mcp itself

```bash
git pull
npm install
npm run build
```

Then restart the MCP client so it picks up the new code (see
[Reconnect clients](#reconnect-mcp-clients-after-an-update)).

### Move to a newer Immich release

Tools are generated from a version-pinned OpenAPI specification, so upgrading is three steps:

```bash
# 1. point the SDK at the new Immich version
npm install @immich/sdk@latest

# 2. re-download the matching spec + SDK typings and regenerate the manifest
npm run spec:fetch
npm run generate

# 3. rebuild and test
npm run build
npm test
```

What each step does:

- `npm run spec:fetch` downloads `spec/immich-openapi-specs.json` and `spec/sdk-client.d.ts` for the
  installed `@immich/sdk` version (falling back to the range in `package.json`). Pass an explicit
  version if needed: `node scripts/fetch-spec.mjs 3.3.0`.
- `npm run generate` rewrites `src/generated/manifest.ts` and prints a cross-check against the real
  SDK declarations. **Warnings mean the spec and the SDK disagree — do not ignore them**; they
  usually indicate a version mismatch between `@immich/sdk` and the downloaded spec.
- `npm test` rebuilds first (via `pretest`) and runs the unit and integration tests against a mock
  Immich.

Commit `package.json`, `package-lock.json`, `spec/` and `src/generated/manifest.ts` together so
the generated tools stay reproducible. Generation is deterministic (it records a hash of the spec,
not a timestamp), so CI can verify the committed manifest is current with
`git diff --exit-code -- src/generated/manifest.ts`. `src/generated/version.ts` is regenerated from
`package.json` by `scripts/gen-version.mjs` during `prebuild` (and `npm run version:sync`), so it
stays in sync automatically after rebuilding.

If a release renames an operation, the tool name follows automatically
(`immich_<snake_case operationId>`). Diff the tool list before and after:

```bash
node dist/index.js --list-tools > /tmp/tools-before.txt
# update...
node dist/index.js --list-tools > /tmp/tools-after.txt
diff /tmp/tools-before.txt /tmp/tools-after.txt
```

### Docker

The Docker build always refreshes the Immich API definitions (see
[Docker](#docker)), so a rebuild is enough to pick up the latest spec for the pinned SDK version.
To also update the SDK/API version:

```bash
git pull
IMMICH_SDK_VERSION=latest docker compose build
docker compose up -d
```

### Reconnect MCP clients after an update

The server binary changes on disk, so already-running clients keep the old code until restarted:

- **stdio clients** (Claude Desktop, Cursor, Windsurf): restart the client, or toggle the server
  off/on, so it respawns `dist/index.js`.
- **OpenCode**: reconnect the server from `/mcps` (or restart OpenCode). `opencode mcp list` shows
  the connection state.
- **Streamable HTTP**: restart the process/container. The server runs stateless, so no session
  migration is needed.

## Development

```bash
npm run spec:fetch   # download the OpenAPI spec + SDK typings for the pinned SDK version
npm run generate     # regenerate src/generated/manifest.ts
npm run version:sync # regenerate src/generated/version.ts from package.json
npm run build        # prebuild (generate + version sync) + compile
npm run dev          # run from source with tsx
npm test             # build + run unit and integration tests against a mock Immich
npm run test:live    # opt-in live tests against a real Immich instance
npm run typecheck    # type-check without emitting
```

Notes:

- **Versioning:** the server version comes from `package.json` and is generated into
  `src/generated/version.ts` by `scripts/gen-version.mjs`, which runs in `prebuild` (also available
  as `npm run version:sync`). Bump the version with `node scripts/bump-version.mjs <x.y.z>`.
- **Tests:** unit tests live under `test/unit` and run as part of `npm test`; `test/unit/skills.test.mjs`
  covers skills env parsing and `getSkillsCatalog` via the SDK loader, and `test/skills.test.mjs`
  exercises the SDK Skills extension end-to-end over stdio with `SkillsClient`.
  `test/unit/tasks.test.mjs` covers Tasks config defaults/overrides, the runtime singleton and
  `isTaskCapable`, and `test/tasks.test.mjs` exercises the Tasks extension end-to-end over stdio
  and stateless HTTP (capability declaration, task completion, synchronous fallback, safety
  preflight, cooperative cancellation, `IMMICH_MCP_TASKS=0`, `IMMICH_MCP_TASKS_TOOLS` override).
  All tests use the MCP v2 client packages. Opt-in live Immich
  tests live under `test/live` and run via `npm run test:live`, gated by `IMMICH_LIVE_TEST=1`
  (read-only checks) and `IMMICH_LIVE_MUTATION=1` (create/delete round-trip). Both require
  `IMMICH_BASE_URL` and `IMMICH_API_KEY` (or `IMMICH_ACCESS_TOKEN`). Live tests are not part of
  default CI.
- **Releases:** tags matching `v*` trigger a GitHub workflow that creates a GitHub Release with
  auto-generated notes and attaches the npm tarball; `docker.yml` still publishes the multi-arch
  image to GHCR on tags.

### How it works

1. `scripts/fetch-spec.mjs` downloads `immich-openapi-specs.json` and the `@immich/sdk`
   `fetch-client.d.ts` for the **installed SDK version** (falling back to the range in
   `package.json`) into `spec/`.
2. `scripts/generate.mjs` walks the spec and emits `src/generated/manifest.ts`. For every
   operation it records the parameters, the request body, and the exact parameter names the SDK
   expects (including its `$`-prefixed reserved words and camelCased header names). It cross-checks
   these against the real SDK declarations and fails loudly on drift.
3. At runtime `src/json-schema.ts` converts the OpenAPI/JSON schemas into Zod, `src/tools.ts`
   builds the MCP input schemas, and `src/invoke.ts` maps validated arguments back onto the
   `@immich/sdk` function and formats the result (JSON, text, or a downloaded file).
4. `src/safety.ts` enforces the `IMMICH_MCP_CONFIRM_MODE` gate and `dryRun` previews;
   `src/gateway.ts` manages lazy tool loading in gateway mode; `src/upload-authorize.ts` implements
   the `immich_upload_authorize` built-in tool.
5. `src/tasks.ts` wraps tool invocation with the SDK's `TasksExtension` + `InMemoryTaskStore`
   (`io.modelcontextprotocol/tasks`): it runs the synchronous preflight (`preflightOperation` from
   `src/invoke.ts`) first, then either returns a task handle and runs the Immich call in the
   background or invokes the tool synchronously. Its runtime is a process-wide singleton because
   tasks outlive per-request servers; `src/index.ts` closes it on shutdown.
6. `src/server.ts` loads Agent Skills at startup via `getSkillsCatalog` (cached per directory),
   which uses the SDK's `loadSkills` from `@modelcontextprotocol/server/ext/skills/node` on the
   bundled `skills/` directory (or `IMMICH_MCP_SKILLS_DIR`), and passes the resulting catalog to
   `new McpServer(info, { extensions: [skillsCatalog] })`. The SDK's official
   `io.modelcontextprotocol/skills` extension declares the capability and serves `skills/list`,
   `skills/get`, `resources/directory/read` and `skill://` files through `resources/read`,
   validating skills and computing manifests/digests/sizes. Set `IMMICH_MCP_SKILLS=0` to disable
   loading it.
7. Transports use the MCP TypeScript SDK v2 (`@modelcontextprotocol/server` and
   `@modelcontextprotocol/node`): stdio is served via `serveStdio(factory)`, and HTTP via
   `createMcpHandler(factory)` + `toNodeHandler` (stateless).

Because generation is pinned to a specific API version, tool names and DTO shapes stay in sync
with the SDK. To move to a newer Immich release, bump `@immich/sdk` in `package.json`, run
`npm run spec:fetch`, then `npm run build`.

## Build & CI

The repository ships GitHub Actions workflows:

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — on pushes and pull requests: type-check,
  generate + build (Node 20 and 22), verify the committed manifest is current, run tests, produce an
  npm tarball artifact, and build the Docker image (amd64 + arm64) without pushing.
- [`.github/workflows/docker.yml`](.github/workflows/docker.yml) — on pushes to `main` and `v*` tags,
  builds and publishes a **multi-architecture** image (`linux/amd64` and `linux/arm64`, so Apple
  Silicon Macs get a native arm64 image) to the GitHub Container Registry
  (`ghcr.io/<owner>/<repo>`). Every build refreshes the Immich API definitions; a manual run accepts
  an optional `immich_sdk_version` input to publish an image built against a specific Immich SDK/API
  version.
- **Release workflow** — on `v*` tags, creates a GitHub Release with auto-generated notes and
  attaches the npm tarball.

`npm test` runs unit tests (`test/unit`) plus integration tests against a mock Immich; opt-in live
tests (`test/live`) run only via `npm run test:live` and are not part of default CI.

The same checks locally:

```bash
npm ci
npm run typecheck
npm run build
git diff --exit-code -- src/generated/manifest.ts
npm test
```

## Contributing

Contributions are welcome — this is a community, open-source project. See
[CONTRIBUTING.md](CONTRIBUTING.md) for details.

1. Fork the repository and create a feature branch.
2. Make the change, keeping the docs in sync (see [AGENTS.md](AGENTS.md)).
3. Run the checks:

   ```bash
   npm install
   npm run typecheck
   npm run build
   git diff --exit-code -- src/generated/manifest.ts
   npm test
   ```

4. Open a pull request describing the change.

Please do not commit API keys or other secrets. If you find a security issue, report it privately
rather than opening a public issue.

## License

`immich-mcp` is open source, released under the [MIT License](LICENSE).

It is an independent community project and is **not affiliated with or endorsed by** the Immich
team. "Immich" is the property of its respective owners.
