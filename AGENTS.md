# AGENTS.md

Guidance for AI coding agents (and humans) working in this repository.

## Project overview

`immich-mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server that
exposes **every operation of the Immich REST API** as an MCP tool. It is written in TypeScript
(ESM), built on the official [`@immich/sdk`](https://www.npmjs.com/package/@immich/sdk), and the
tool surface is **auto-generated** from the Immich OpenAPI specification.

- Runtime: Node.js 20+ (required by the MCP TypeScript SDK v2 packages).
- MCP TypeScript SDK v2: `@modelcontextprotocol/server` ^2.6.0 (runtime),
  `@modelcontextprotocol/client` ^2.6.0 (dev/tests), `@modelcontextprotocol/node` ^2.1.3 (HTTP
  adapter), `zod` ^4.2.0.
- Currently generated against Immich API **3.2.4** → **276 generated tools** across **41 groups**,
  plus built-in tools (`immich_upload_authorize`; gateway meta-tools `immich_tools_search` /
  `immich_tools_list` / `immich_tools_enable` in gateway mode).
- Transports: `stdio` (default), streamable `http`, or `both`.
- Tool modes: `static` (default) or `gateway` (lazy loading via meta-tools).
- Safety: `IMMICH_MCP_CONFIRM_MODE` (`none` | `destructive` default | `all`) confirmation gate in
  `invoke`, plus `dryRun` previews on four delete/remove tools.
- Tasks: experimental MCP Tasks extension (`io.modelcontextprotocol/tasks`) via the SDK's
  `TasksExtension` + `InMemoryTaskStore`, for a curated set of long-running generated tools
  (configurable with `IMMICH_MCP_TASKS` / `IMMICH_MCP_TASKS_TOOLS`).

> **Honesty note:** This project is *vibecoded* — written primarily with AI assistance, for personal
> use. It is not affiliated with or endorsed by the Immich team. Prefer correctness and the
> invariants below over cleverness, and be extra careful with destructive Immich operations.

It is **open source under the [MIT License](LICENSE)** and welcomes contributions — see
[`CONTRIBUTING.md`](CONTRIBUTING.md). The docs are bilingual: keep `README.md` and `README.ru.md`
in sync.

## Repository layout

```
scripts/
  fetch-spec.mjs      # downloads spec/immich-openapi-specs.json + spec/sdk-client.d.ts
  generate.mjs        # spec -> src/generated/manifest.ts (with SDK cross-check)
  gen-version.mjs     # package.json -> src/generated/version.ts (runs in prebuild)
  bump-version.mjs    # bump package.json version (node scripts/bump-version.mjs <x.y.z>)
  inspect-tools.mjs   # dev helper: print a tool's JSON input schema
spec/
  immich-openapi-specs.json   # committed OpenAPI spec (version-locked)
  sdk-client.d.ts             # committed @immich/sdk typings (used for cross-check)
src/
  index.ts            # entrypoint: CLI flags + transport selection (serveStdio) + shutdown
  config.ts           # env parsing/validation, presets, confirm/tool modes, tool filtering
  immich.ts           # initialises the shared @immich/sdk client
  json-schema.ts      # JSON Schema (OpenAPI) -> Zod converter
  tools.ts            # builds MCP input schemas from the manifest
  invoke.ts           # maps validated args onto SDK calls; results/uploads/downloads
  safety.ts           # confirm-mode gate + dryRun previews
  gateway.ts          # gateway mode: lazy tool loading + list_changed notifications
  upload-authorize.ts # built-in immich_upload_authorize (shared upload link + curl recipe)
  tasks.ts            # MCP Tasks extension: process-wide TasksExtension/InMemoryTaskStore runtime + task-capable tool wrapper
  server.ts           # registers tools, resources, prompts; loads Skills extension (getSkillsCatalog)
  http.ts             # streamable HTTP transport (stateless, createMcpHandler + toNodeHandler), /health, bearer auth
  logger.ts           # stderr-only logger
  types.ts            # shared types (Manifest, OperationManifest, ...)
  version.ts          # NAME / VERSION / SERVER_INFO
  generated/manifest.ts   # AUTO-GENERATED (~550 KB) - DO NOT EDIT BY HAND
  generated/version.ts    # AUTO-GENERATED from package.json - DO NOT EDIT BY HAND
skills/                    # bundled Agent Skills (<name>/SKILL.md + optional references/)
test/
  mock-immich.mjs     # in-process fake Immich API
  mcp-stdio.test.mjs  # end-to-end over stdio (spawns dist/index.js)
  mcp-http.test.mjs   # end-to-end over streamable HTTP
  skills.test.mjs     # end-to-end Skills over MCP extension over stdio
  tasks.test.mjs      # end-to-end Tasks extension over stdio and stateless HTTP
  unit/               # unit tests (run as part of npm test)
  unit/skills.test.mjs # skills env parsing + getSkillsCatalog unit tests
  unit/tasks.test.mjs  # tasks config defaults/overrides, runtime singleton, isTaskCapable
  live/               # opt-in live Immich tests (npm run test:live only)
examples/             # ready-to-copy client configs (Claude Desktop, OpenCode, ...)
.github/workflows/    # ci.yml (build/test/package/docker), docker.yml (GHCR publish), release.yml (v* tags)
```

## Setup

```bash
npm install
npm run build        # runs prebuild (generate + version sync) then tsc
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run spec:fetch` | Download the OpenAPI spec + SDK typings for the installed `@immich/sdk` version. **Needs network.** |
| `npm run generate` | Regenerate `src/generated/manifest.ts` and run the SDK cross-check. |
| `npm run version:sync` | Regenerate `src/generated/version.ts` from `package.json` via `scripts/gen-version.mjs`. |
| `npm run build` | `prebuild` → `generate` + version sync, then `tsc -p tsconfig.build.json` into `dist/`. |
| `npm run dev` | Run from source with `tsx` (`src/index.ts`). |
| `npm test` | `pretest` → `build`, then runs unit (`test/unit`) and integration tests against the mock Immich. |
| `npm run test:live` | Opt-in live tests against a real Immich (`test/live`); gated by `IMMICH_LIVE_TEST=1` / `IMMICH_LIVE_MUTATION=1`. |
| `node scripts/bump-version.mjs <x.y.z>` | Bump the version in `package.json` (then `npm run version:sync` or `npm run build`). |
| `npm run typecheck` | `tsc --noEmit`. |
| `node dist/index.js --help` | CLI usage. |
| `node dist/index.js --list-tools` | All tools: name, method/path, summary (no credentials needed). |
| `node dist/index.js --list-groups` | Tool counts per API group. |
| `node scripts/inspect-tools.mjs immich_search_assets` | Print a tool's generated JSON schema. |

> `npm test` and any tool invocation against `dist/` require a prior build. `pretest` handles it,
> but if you run `node --test test/*.test.mjs` directly, build first.

## Architecture / data flow

1. `scripts/fetch-spec.mjs` downloads the OpenAPI spec and the SDK `.d.ts` for the **installed**
   `@immich/sdk` version (falls back to the range in `package.json`). Both are committed under
   `spec/`.
2. `scripts/generate.mjs` walks the spec and emits `src/generated/manifest.ts`. For each operation
   it records method/path/tag, path+query+header parameters, the request body, and the **exact
   parameter names `@immich/sdk` expects** (`$`-prefixed reserved words like `$type`/`$for`, and
   camelCased header names). It cross-checks derived names against `spec/sdk-client.d.ts` and prints
   warnings on drift.
3. At runtime:
   - `src/json-schema.ts` converts OpenAPI/JSON schemas (with `$ref`s, enums, `oneOf`/`allOf`,
     nullable) into Zod; `$ref`s are resolved lazily and cached (recursion-safe).
   - `src/tools.ts` builds each tool's input schema. Object request bodies are **flattened** into
     top-level arguments (unless a property name collides with a real parameter, in which case the
     body stays under a `body` key).
   - `src/invoke.ts` remaps validated arguments onto the SDK function, reads local files for binary
     multipart fields, calls the SDK, and formats the result (JSON, text, or a saved file for binary
     responses).
   - `src/safety.ts` enforces the `IMMICH_MCP_CONFIRM_MODE` gate in `invoke` (destructive = HTTP
     DELETE + `emptyQueue`/`emptyTrash`; all = every non-GET), returning an MCP tool error
     (`isError: true`) unless `confirm: true` is passed; `dryRun: true` on `immich_delete_assets`,
     `immich_delete_album`, `immich_remove_asset_from_album`, `immich_delete_tag` returns a preview
     without calling Immich and does not require `confirm`. `preflightOperation` in `src/invoke.ts`
     runs the safety preflight synchronously.
   - `src/tasks.ts` wraps tool invocation with `TasksExtension` + `InMemoryTaskStore` from
     `@modelcontextprotocol/server/ext/tasks`. It runs `preflightOperation` synchronously first,
     then—when tasks are enabled, the tool is task-capable and the client declares
     `io.modelcontextprotocol/tasks`—creates a task (`resultType: "task"`) and runs the Immich call
     in the background, otherwise invokes synchronously. The store/extension live in a process-wide
     singleton runtime (`getTasksRuntime`/`closeTasksRuntime`) created once per process because
     tasks outlive the per-request `McpServer` built by `createMcpHandler`; `src/index.ts` closes
     the runtime on shutdown. The store is in-memory only (1h TTL, 1000 ms poll hint) and not
     durable across restarts.
   - Gateway mode (`src/gateway.ts`): initially expose only `immich_tools_search` (`query`,
     optional `tag`, `limit`), `immich_tools_list` (groups/counts, or one group's tools via `tag`)
     and `immich_tools_enable` (`tags?`, `tools?`, `all?`); enabling tools emits
     `notifications/tools/list_changed`. Note: HTTP transport is stateless, so the enabled set is
     shared process-wide.
   - `src/upload-authorize.ts` implements the built-in `immich_upload_authorize` tool (find/create
     album, create short-lived upload shared link, return JSON with
     `share_key`/`upload_url`/`curl_recipe`). It is registered in both tool modes and hidden when
     the filter is read-only (it creates an album and a shared link). `upload_url`/`curl_recipe`
     use `config.publicUrls.api` (from `IMMICH_PUBLIC_URL`, defaulting to `IMMICH_BASE_URL`), never
     the internal `baseUrl` directly; `server.ts` also puts the public web URL and
     `<url>/photos/<assetId>` link format into the server `instructions`.
   - Skills over MCP are loaded at startup through the SDK's official Skills extension:
     `getSkillsCatalog` in `src/server.ts` calls `loadSkills(dir, { onWarning })` from
     `@modelcontextprotocol/server/ext/skills/node` once per resolved directory (cached); a missing
     or unloadable directory logs a warning and yields no skills extension. The returned
     `SkillCatalog` is passed to `new McpServer(info, { extensions: [skillsCatalog] })`. The SDK
     validates skills and skips invalid ones via the `onWarning` callback (logged to stderr), and
     computes manifests with SHA-256 digests and byte sizes. No hot reload.
4. `src/server.ts` registers the tools plus a handful of resources and prompts. For Skills over MCP
   (SEP-2640, official extension `io.modelcontextprotocol/skills`, Beta), the SDK declares
   `resources` and `capabilities.extensions["io.modelcontextprotocol/skills"] = { directoryRead: true }`,
   and serves `skills/list`, `skills/get`, `resources/directory/read` and `skill://` files through
   `resources/read`, with pagination (SDK default page size 100). `server.ts` contains no custom
   skill handlers or resource template. Both SDK v2 entry points support legacy `2025-11-25`
   clients (which see `capabilities.extensions` in the `initialize` result) and modern `2026-07-28`
   clients (negotiated via `server/discover`, with `resultType`/`ttlMs`/`cacheScope` supplied by
   the SDK).
5. `src/index.ts` picks the transport and wires graceful shutdown: stdio via `serveStdio(factory)`
   from `@modelcontextprotocol/server/stdio`, HTTP via `createMcpHandler(factory)` + `toNodeHandler`
   from `@modelcontextprotocol/node` (stateless, in `src/http.ts`); on shutdown it calls
   `closeTasksRuntime()`.
6. `src/config.ts` parses env vars including `IMMICH_PUBLIC_URL` (user-facing `publicUrls.web` /
   `publicUrls.api`), `IMMICH_MCP_CONFIRM_MODE`, `IMMICH_MCP_PRESET`
   (`minimal` | `photos` | `readonly` | `admin`), `IMMICH_MCP_TOOL_MODE` (`static` | `gateway`),
   `IMMICH_MCP_SKILLS`, `IMMICH_MCP_SKILLS_DIR`, `IMMICH_MCP_TASKS` and `IMMICH_MCP_TASKS_TOOLS`.
   Explicit filter env vars (`IMMICH_MCP_TAGS`, `IMMICH_MCP_EXCLUDE_TAGS`, `IMMICH_MCP_TOOLS`,
   `IMMICH_MCP_EXCLUDE_TOOLS`, `IMMICH_MCP_READONLY`) override the preset.

## Critical invariants

- **Never hand-edit `src/generated/manifest.ts`.** Change `scripts/generate.mjs` (or the spec) and
  regenerate. It starts with `// @ts-nocheck` and is intentionally huge.
- **Generation must stay deterministic.** Do not add timestamps/random values to the manifest; it
  records a `specHash` instead. CI enforces reproducibility with
  `git diff --exit-code -- src/generated/manifest.ts` after `npm run build`. If you change the
  generator, run `npm run build` and commit the regenerated manifest.
- **Never hand-edit `src/generated/version.ts`.** It is generated from `package.json` by
  `scripts/gen-version.mjs` (run in `prebuild`, also `npm run version:sync`); bump the version via
  `node scripts/bump-version.mjs <x.y.z>` and rebuild.
- **Keep the spec and the SDK in lockstep.** `@immich/sdk` in `package.json`, `spec/*`, and
  `src/generated/manifest.ts` must all correspond to the same Immich version. Cross-check warnings
  from `npm run generate` are errors in disguise — do not ignore them.
- **stdout is reserved for the stdio transport.** All logging goes to stderr via `src/logger.ts`.
  Never `console.log` in server code.
- **`zod` is pinned to `^4.2.0`** (required by the MCP TypeScript SDK v2 packages; `zod/v4`
  Standard Schema). If you bump it, verify `npm run typecheck`, `npm test`, and a `tools/list` call.
- **Use the MCP TypeScript SDK v2 packages.** Runtime imports come from
  `@modelcontextprotocol/server` and `@modelcontextprotocol/node`; tests use
  `@modelcontextprotocol/client`. Do not import `@modelcontextprotocol/sdk` (v1). Node.js 20+ is
  required. Register tools with `inputSchema: z.object({...})`; serve stdio via `serveStdio(factory)`
  and HTTP via `createMcpHandler(factory)` + `toNodeHandler` (stateless).
- **Secrets never enter config or logs.** Credentials come from environment variables only
  (`IMMICH_API_KEY` / `IMMICH_ACCESS_TOKEN`); documents use `{env:...}` substitutions.
- **Docs are bilingual.** `README.md` (English) and `README.ru.md` (Russian) must stay in sync, as
  must `.env.example` and the configuration section when env vars change.
- **Skills are served by the SDK's official Skills extension.** `loadSkills` +
  `extensions: [skillsCatalog]` implement `io.modelcontextprotocol/skills`
  (`capabilities.extensions["io.modelcontextprotocol/skills"] = { directoryRead: true }`, alongside
  `resources`); the SDK validates skills at load time, skips invalid ones via the `onWarning`
  callback, computes manifests/digests/sizes, and supports pagination (default page size 100).
  Do **not** register custom `skill://` resources or request handlers alongside it — the SDK docs
  warn that a resource registered at a skill file URI would shadow the extension. `skills/` is
  shipped in the npm tarball and copied into the Docker image at `/app/skills`; skills live in
  `skills/` or `IMMICH_MCP_SKILLS_DIR`, not in generated code. `IMMICH_MCP_SKILLS=0`/`false`
  disables loading the extension completely (no capability declaration, methods, or `skill://`
  resources).
- **Tasks use the SDK's official Tasks extension, with a process-wide runtime.**
  `TasksExtension` + `InMemoryTaskStore` from `@modelcontextprotocol/server/ext/tasks` implement
  `io.modelcontextprotocol/tasks` (experimental, SEP/Beta, experimental SDK API), which requires
  the modern `2026-07-28` protocol revision (`serveStdio`/`createMcpHandler`). Safety invariants:
  `preflightOperation` **must** run synchronously before task creation so `dryRun` previews and
  `confirm: true` refusals are returned immediately as normal results (only permitted/confirmed
  calls become tasks; `immich_untag_assets` still requires `confirm: true`). Do **not** create a
  task store/extension per server or per request — get it from the `getTasksRuntime()` singleton,
  because tasks outlive the per-request server; close it via `closeTasksRuntime()` on shutdown.
  `InMemoryTaskStore` is not durable (records/TTL live in the process and are lost on restart;
  requires a long-lived process). Only generated tools can be task-capable (`IMMICH_MCP_TASKS_TOOLS`
  overrides the default curated list; built-in `immich_upload_authorize` and gateway meta-tools are
  not). `IMMICH_MCP_TASKS=0`/`false` disables the extension completely (no capability declaration,
  no task handles); clients without the extension and non-task-capable tools get synchronous
  results.

## Updating to a newer Immich version

```bash
npm install @immich/sdk@latest   # or a specific version
npm run spec:fetch               # downloads the matching spec + typings
npm run generate                 # review warnings!
npm run build
npm test
```

Then commit `package.json`, `package-lock.json`, `spec/` and `src/generated/manifest.ts` together.
Tool names follow `immich_<snake_case operationId>`, so renames track the spec automatically — diff
`node dist/index.js --list-tools` before/after to see changes.

## Testing

- Framework: the built-in `node:test` runner.
- Unit tests live in `test/unit` and run as part of `npm test`; end-to-end integration suites run
  against the mock Immich (`test/*.test.mjs`).
- `test/mock-immich.mjs` is an in-process HTTP server that mimics the Immich API and records every
  request, so tests can assert exactly what the MCP server sent (params, flattened body, multipart
  upload, auth header).
- The stdio and HTTP suites **spawn `dist/index.js`**, so they exercise the real built server.
- Opt-in live Immich tests live in `test/live` and run via `npm run test:live`; they require
  `IMMICH_BASE_URL` and `IMMICH_API_KEY` (or `IMMICH_ACCESS_TOKEN`), with read-only checks gated by
  `IMMICH_LIVE_TEST=1` and create/delete round-trips gated by `IMMICH_LIVE_MUTATION=1`. Live tests
  are not part of default CI.
- All tests use the MCP v2 client (`@modelcontextprotocol/client`,
  `@modelcontextprotocol/client/stdio`, `@modelcontextprotocol/client/ext/skills`,
  `@modelcontextprotocol/client/ext/tasks`).
  `test/skills.test.mjs` exercises the SDK Skills extension end-to-end over stdio with
  `SkillsClient` (capabilities declaration, list, read+verify `SKILL.md` and supporting files,
  `skills/get`, `resources/directory/read`, `resources/list`, `-32602` errors,
  `IMMICH_MCP_SKILLS=0`, custom `IMMICH_MCP_SKILLS_DIR`); `test/unit/skills.test.mjs` covers config
  env parsing (`IMMICH_MCP_SKILLS`, `IMMICH_MCP_SKILLS_DIR`) and `getSkillsCatalog`
  (valid/invalid/missing directory caching) via the SDK loader. Both run as part of `npm test`.
- `test/tasks.test.mjs` exercises the Tasks extension end-to-end over stdio and stateless HTTP with
  `TasksClientExtension` (capability declaration, task completion, synchronous fallback for clients
  that do not declare tasks, synchronous safety preflight, cooperative cancellation,
  `IMMICH_MCP_TASKS=0`, `IMMICH_MCP_TASKS_TOOLS` override); `test/unit/tasks.test.mjs` covers Tasks
  config defaults/overrides, the `getTasksRuntime`/`closeTasksRuntime` singleton, and
  `isTaskCapable`. Both run as part of `npm test`.
- When adding a tool-related behavior (body flattening, binary handling, error formatting), extend
  the mock and add an assertion rather than testing internals.

## Coding conventions

- TypeScript strict mode with `noUncheckedIndexedAccess`; ESM with NodeNext resolution — **relative
  imports must include the `.js` extension** (e.g. `import { manifest } from "./generated/manifest.js"`).
- 2-space indentation, double quotes, semicolons, trailing commas in multiline literals.
- Prefer explicit types on exported functions and small, focused modules.
- Keep `scripts/*.mjs` dependency-free (Node built-ins + `fetch` only).
- Match the surrounding style; avoid new dependencies unless clearly necessary.

## CI / Docker

- `.github/workflows/ci.yml` on push/PR: typecheck → generate+build (Node 20 & 22) → verify the
  manifest is current → tests → npm tarball artifact → Docker build (amd64 + arm64, no push).
- `.github/workflows/docker.yml` publishes a multi-arch image (`linux/amd64`, `linux/arm64`) to GHCR
  (`ghcr.io/<owner>/<repo>`) on `main` and `v*` tags. Both Docker jobs use `setup-qemu-action` +
  `setup-buildx-action`; keep `platforms:` in sync when changing the Dockerfile.
- `.github/workflows/release.yml` runs on `v*` tags, creates a GitHub Release with auto-generated
  notes, and attaches the npm tarball.
- The `Dockerfile` **refreshes the Immich spec on every build** (`node scripts/fetch-spec.mjs &&
  npm run build`). Build args:
  - `IMMICH_SDK_VERSION` — bump the SDK/spec (`latest` or a version); also updates the runtime deps.
  - `IMMICH_REFRESH` — cache-buster so the download re-runs even when other inputs are unchanged
    (CI passes `github.run_id`; locally use `IMMICH_REFRESH=$(date +%s) docker compose build`).

## Gotchas

- Header/query parameter names in tool inputs use the **OpenAPI names** (`type`, `for`,
  `x-immich-hls-pos`), while the SDK expects renamed keys (`$type`, `$for`, `xImmichHlsPos`); the
  manifest stores both and `invoke.ts` maps between them. Don't "simplify" this mapping away.
- Binary request fields (e.g. `assetData`) are exposed as **file paths**; pass an absolute path or a
  `data:` URL. Binary responses are written under `IMMICH_MCP_DOWNLOAD_DIR` and their path is
  returned to the model.
- Flattened bodies collide with parameters only in rare cases (e.g. `reassignFacesById`); that
  operation intentionally uses a nested `body` argument instead.
- `--list-tools` works without credentials (config load failures are swallowed for that path).
