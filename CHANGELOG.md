# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.2.0] - 2026-12-30

### Added

- Gateway meta-tool `immich_tools_search` for keyword search across tool name, operation id,
  summary, tag, path and description, with optional `tag` group filter and `limit`
  (default 20, max 100); results include enabled state and a hint for `immich_tools_enable`.

## [2.1.0] - 2026-12-29

### Added

- `IMMICH_PUBLIC_URL` setting for user-facing Immich URLs: server `instructions` announce the
  public web URL for asset links (`<url>/photos/<assetId>`), `immich_upload_authorize` builds
  `upload_url`/`curl_recipe` from the public API URL, and the `immich-photo-search` skill tells the
  model to link assets via the public URL. Defaults to `IMMICH_BASE_URL`; tests cover parsing and
  the public URL in instructions/upload links.

## [2.0.0] - 2026-12-29

### Added

- Mutation safety: a `confirm: true` gate controlled by `IMMICH_MCP_CONFIRM_MODE`
  (`none` | `destructive` default | `all`), plus `dryRun: true` previews for
  `immich_delete_assets`, `immich_delete_album`, `immich_remove_asset_from_album`, and
  `immich_delete_tag`.
- Tool surface presets via `IMMICH_MCP_PRESET` (`photos`, `readonly`, `admin`, `minimal`).
- Gateway mode via `IMMICH_MCP_TOOL_MODE=gateway`, exposing `immich_tools_list` and
  `immich_tools_enable` meta-tools with `notifications/tools/list_changed`.
- Built-in `immich_upload_authorize` tool for remote clients to upload local files directly to
  Immich via a short-lived upload-only shared link (the API key stays on the server).
- Skills over MCP support through the SDK's official `io.modelcontextprotocol/skills` extension
  (SEP-2640): `skills/list`, `skills/get`, `resources/directory/read`, and skill files via
  `resources/read` (`skill://<name>/SKILL.md`); bundles 6 Agent Skills (`immich-photo-search`,
  `immich-album-builder`, `immich-people-cleanup`, `immich-duplicate-cleanup`,
  `immich-library-health`, `immich-remote-upload`); configurable via `IMMICH_MCP_SKILLS` and
  `IMMICH_MCP_SKILLS_DIR`; covered by `test/skills.test.mjs` and `test/unit/skills.test.mjs`.
- MCP Tasks extension support (`io.modelcontextprotocol/tasks`, experimental/SEP-Beta) through the
  SDK's `TasksExtension` + `InMemoryTaskStore`: 10 curated long-running generated tools (override
  with `IMMICH_MCP_TASKS_TOOLS`, disable with `IMMICH_MCP_TASKS=0`/`false`) run as background tasks
  when the client declares the extension, with cooperative cancellation, a 1h in-memory task store,
  synchronous safety preflight (`confirm`/`dryRun`) before task creation, and synchronous fallback
  for clients without the extension; covered by `test/tasks.test.mjs` and
  `test/unit/tasks.test.mjs`.
- Unit test suite (`test/unit`), opt-in live Immich tests (`test/live`, `npm run test:live`),
  and version generation/release automation.

### Changed

- Migrated to the MCP TypeScript SDK v2: `@modelcontextprotocol/server` ^2.6.0 (runtime),
  `@modelcontextprotocol/client` ^2.6.0 (dev/tests), `@modelcontextprotocol/node` ^2.1.3 (HTTP
  adapter), and `zod` ^4.2.0; removed `@modelcontextprotocol/sdk` v1 and `yaml`. Node.js 20+ is
  now required (`engines: >=20`, CI matrix Node 20/22).
- Skills over MCP are now implemented with the SDK's official
  `io.modelcontextprotocol/skills` extension (`loadSkills` from
  `@modelcontextprotocol/server/ext/skills/node` + `extensions: [skillsCatalog]`), removing the
  hand-written loader and custom skill handlers. The SDK declares the extension
  (`directoryRead: true`), validates skills, computes manifests/digests/sizes, and supports
  pagination (default page size 100).
- stdio is served via `serveStdio` (`@modelcontextprotocol/server/stdio`) and HTTP via
  `createMcpHandler` + `toNodeHandler` (`@modelcontextprotocol/node`, stateless). Both support
  legacy `2025-11-25` clients (extension capabilities in the `initialize` result) and modern
  `2026-07-28` clients (negotiated via `server/discover`, with `resultType`/`ttlMs`/`cacheScope`
  supplied by the SDK).

## [0.1.0] - 2026-10-05

### Added

- Initial release of `immich-mcp`, an open-source Model Context Protocol server for managing an
  Immich instance.
- Full API coverage generated from the official Immich OpenAPI specification: 276 tools across
  41 API groups, built on the official `@immich/sdk` with flattened request body arguments.
- Support for both `stdio` and streamable HTTP transports (`stdio`, `http`, or `both`), with
  optional bearer-token authentication for HTTP.
- MCP resources (server, user, and library metadata) and ready-made prompts.
- File uploads via local paths or data URLs, and binary response downloads written to a
  configurable download directory.
- Tool filtering via group/tool allow and deny lists (`IMMICH_MCP_TAGS`, `IMMICH_MCP_EXCLUDE_TAGS`,
  `IMMICH_MCP_TOOLS`, `IMMICH_MCP_EXCLUDE_TOOLS`, `IMMICH_MCP_READONLY`).
- Multi-arch Docker image (linux/amd64 and linux/arm64) with Docker Compose example.
- OpenAPI spec fetch and manifest generation scripts with build-time drift checks against the
  `@immich/sdk` type declarations.

[Unreleased]: https://github.com/okopok/immich-mcp/compare/v2.2.0...HEAD
[2.2.0]: https://github.com/okopok/immich-mcp/releases/tag/v2.2.0
[2.1.0]: https://github.com/okopok/immich-mcp/releases/tag/v2.1.0
[2.0.0]: https://github.com/okopok/immich-mcp/releases/tag/v2.0.0
[0.1.0]: https://github.com/okopok/immich-mcp/releases/tag/v0.1.0
