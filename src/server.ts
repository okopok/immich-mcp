import { resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import type { ReadResourceResult, ServerContext, ServerExtension } from "@modelcontextprotocol/server";
import type { SkillCatalog } from "@modelcontextprotocol/server/ext/skills";
import { loadSkills } from "@modelcontextprotocol/server/ext/skills/node";
import { z, type ZodTypeAny } from "zod";
import type { AppConfig } from "./config.js";
import { isOperationEnabled } from "./config.js";
import { isGatewayToolEnabled, registerGatewayMetaTools } from "./gateway.js";
import { manifest } from "./generated/manifest.js";
import { sdk } from "./immich.js";
import { invokeOperation } from "./invoke.js";
import { logger } from "./logger.js";
import { dryRunSupported, isDestructiveOperation, needsConfirm } from "./safety.js";
import { getTasksRuntime, invokeToolWithTasks } from "./tasks.js";
import type { OperationManifest } from "./types.js";
import { buildToolDefinitions, type ToolDefinition } from "./tools.js";
import { registerUploadAuthorizeTool } from "./upload-authorize.js";
import { SERVER_INFO } from "./version.js";

const IDEMPOTENT_METHODS = new Set(["GET", "PUT", "DELETE", "HEAD"]);

function buildDescription(operation: OperationManifest): string {
  const parts: string[] = [operation.summary];
  if (operation.description && operation.description.trim() !== operation.summary.trim()) {
    parts.push(operation.description.trim());
  }
  parts.push(`Immich operation: ${operation.method} ${operation.path} · tag: ${operation.tag}`);
  if (operation.deprecated) parts.push("DEPRECATED — prefer the replacement operation if one exists.");
  return parts.join("\n\n");
}

function buildToolDescription(operation: OperationManifest, config: AppConfig): string {
  const parts: string[] = [buildDescription(operation)];
  if (needsConfirm(operation, config.confirmMode)) {
    parts.push("Safety: this operation modifies Immich data. Requires `confirm: true` to execute.");
  }
  if (dryRunSupported(operation.operationId)) {
    parts.push("Supports `dryRun: true` to preview the effect without changing anything.");
  }
  return parts.join("\n\n");
}

function toolAnnotations(operation: OperationManifest) {
  return {
    title: operation.summary,
    readOnlyHint: operation.readOnly,
    destructiveHint: isDestructiveOperation(operation),
    idempotentHint: IDEMPOTENT_METHODS.has(operation.method),
    openWorldHint: true,
  };
}

/** Adds the `confirm` / `dryRun` control arguments required by the current safety policy. */
function safetyInputSchema(operation: OperationManifest, config: AppConfig): Record<string, ZodTypeAny> {
  const extra: Record<string, ZodTypeAny> = {};
  if (needsConfirm(operation, config.confirmMode)) {
    extra.confirm = z
      .boolean()
      .optional()
      .describe("Set to true to confirm this data-modifying operation. Without it the call is refused.");
  }
  if (dryRunSupported(operation.operationId)) {
    extra.dryRun = z
      .boolean()
      .optional()
      .describe("When true, return a preview of what would change without calling Immich. Does not require confirm.");
  }
  return extra;
}

function registerGeneratedTool(server: McpServer, config: AppConfig, definition: ToolDefinition): boolean {
  const operation = definition.operation;
  const inputSchema = z.object({ ...definition.inputSchema, ...safetyInputSchema(operation, config) });
  server.registerTool(
    operation.toolName,
    {
      title: operation.summary,
      description: buildToolDescription(operation, config),
      inputSchema: inputSchema as never,
      annotations: toolAnnotations(operation),
    },
    // The callback receives validated arguments matching `inputSchema` plus the
    // request context (used to check whether the client declared Tasks).
    (async (args: Record<string, unknown>, ctx: ServerContext) =>
      invokeToolWithTasks(definition, args, config, ctx)) as never,
  );
  return true;
}

async function callOperation(operationId: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const fn = (sdk as unknown as Record<string, (input: Record<string, unknown>) => Promise<unknown>>)[operationId];
  if (typeof fn !== "function") throw new Error(`Unknown SDK operation ${operationId}`);
  return fn(args);
}

interface ResourceDefinition {
  name: string;
  uri: string;
  title: string;
  description: string;
  call: () => Promise<unknown>;
}

function resourceDefinitions(): ResourceDefinition[] {
  return [
    {
      name: "immich-server-about",
      uri: "immich://server/about",
      title: "Immich server about",
      description: "Server version and build information.",
      call: () => callOperation("getAboutInfo"),
    },
    {
      name: "immich-server-version",
      uri: "immich://server/version",
      title: "Immich server version",
      description: "Current server version and release channel.",
      call: () => callOperation("getServerVersion"),
    },
    {
      name: "immich-server-storage",
      uri: "immich://server/storage",
      title: "Immich storage usage",
      description: "Disk usage per storage location.",
      call: () => callOperation("getStorage"),
    },
    {
      name: "immich-server-statistics",
      uri: "immich://server/statistics",
      title: "Immich server statistics",
      description: "Aggregate asset, user and album statistics.",
      call: () => callOperation("getServerStatistics"),
    },
    {
      name: "immich-user-me",
      uri: "immich://user/me",
      title: "Current Immich user",
      description: "Profile of the authenticated user.",
      call: () => callOperation("getMyUser"),
    },
    {
      name: "immich-albums",
      uri: "immich://albums",
      title: "Albums",
      description: "All albums with asset counts and cover images.",
      call: () => callOperation("getAllAlbums"),
    },
    {
      name: "immich-people",
      uri: "immich://people",
      title: "People",
      description: "All recognized people.",
      call: () => callOperation("getAllPeople"),
    },
    {
      name: "immich-tags",
      uri: "immich://tags",
      title: "Tags",
      description: "All tags in the library.",
      call: () => callOperation("getAllTags"),
    },
    {
      name: "immich-memories",
      uri: "immich://memories",
      title: "Memories",
      description: "Available memories for the current user.",
      call: () => callOperation("searchMemories", {}),
    },
  ];
}

function registerResources(server: McpServer, config: AppConfig): void {
  for (const resource of resourceDefinitions()) {
    server.registerResource(
      resource.name,
      resource.uri,
      { title: resource.title, description: resource.description, mimeType: "application/json" },
      async (): Promise<ReadResourceResult> => {
        const text = await readResourceText(resource, config);
        return { contents: [{ uri: resource.uri, mimeType: "application/json", text }] };
      },
    );
  }
}

async function readResourceText(resource: ResourceDefinition, config: AppConfig): Promise<string> {
  try {
    const result = await resource.call();
    const json = JSON.stringify(result ?? null, null, 2);
    return json.length > config.maxResultChars ? json.slice(0, config.maxResultChars) : json;
  } catch (error) {
    return JSON.stringify({ error: (error as Error).message }, null, 2);
  }
}

function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "search_media",
    {
      title: "Find media in Immich",
      description: "Guide the assistant to search for assets using the Immich search tools.",
      argsSchema: z.object({
        description: z.string().describe("What to search for, e.g. 'beach photos from 2023'"),
      }),
    },
    ({ description }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Find media matching: ${description}`,
              "",
              "Use the Immich MCP tools. Prefer immich_search_assets (smart/metadata search) and",
              "immich_search_smart or immich_search_metadata. Summarise the matches with ids,",
              "types, dates and, when relevant, the album or person they belong to.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "organize_album",
    {
      title: "Organise an album",
      description: "Create or update an album based on search criteria.",
      argsSchema: z.object({
        album: z.string().describe("Album name to create or update"),
        criteria: z.string().describe("Which assets should be added"),
      }),
    },
    ({ album, criteria }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Organise the Immich album "${album}" using assets matching: ${criteria}`,
              "",
              "1. Search for candidate assets with immich_search_assets.",
              "2. Find or create the album (immich_get_all_albums / immich_create_album).",
              "3. Add the assets with immich_add_assets_to_album.",
              "Report exactly what you changed.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "library_report",
    {
      title: "Immich library report",
      description: "Summarise the state of the Immich library.",
      argsSchema: z.object({}),
    },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Produce a short report about this Immich instance.",
              "Use immich_get_server_statistics, immich_get_storage, immich_get_all_albums and",
              "immich_get_all_people. Include total assets, storage usage, number of albums and people,",
              "and call out anything that looks unhealthy (e.g. failed jobs via immich_get_jobs).",
            ].join("\n"),
          },
        },
      ],
    }),
  );
}

export interface CreatedServer {
  server: McpServer;
  toolCount: number;
  totalOperations: number;
}

let cachedDefinitions: ToolDefinition[] | undefined;

/** Tool definitions are expensive to build, so they are computed once per process. */
export function getToolDefinitions(): ToolDefinition[] {
  cachedDefinitions ??= buildToolDefinitions(manifest);
  return cachedDefinitions;
}

const skillsCatalogCache = new Map<string, Promise<SkillCatalog | undefined>>();

/** Loads the skill catalog once per directory using the SDK's Skills extension. */
export function getSkillsCatalog(dir: string): Promise<SkillCatalog | undefined> {
  const key = resolve(dir);
  let cached = skillsCatalogCache.get(key);
  if (!cached) {
    cached = loadSkills(key, {
      onWarning: ({ path, message }) => logger.warn(`skills: ${path}: ${message}`),
    })
      .then((catalog) => {
        logger.info(`Loaded ${catalog.entries.length} skill(s) from ${key}`);
        return catalog;
      })
      .catch((error: unknown) => {
        logger.warn(`skills: cannot load from ${key}: ${(error as Error).message}`);
        return undefined;
      });
    skillsCatalogCache.set(key, cached);
  }
  return cached;
}

/** Clears cached skill catalogs (intended for tests). */
export function clearSkillsCatalogCache(): void {
  skillsCatalogCache.clear();
}

export async function createServer(config: AppConfig): Promise<CreatedServer> {
  const skillsCatalog = config.skills.enabled ? await getSkillsCatalog(config.skills.dir) : undefined;

  const extensions: ServerExtension[] = [];
  if (skillsCatalog) extensions.push(skillsCatalog);
  if (config.tasks.enabled) extensions.push(getTasksRuntime().extension);

  const instructions: string[] = [];
  if (skillsCatalog) {
    instructions.push(
      "This Immich MCP server publishes Agent Skills via the io.modelcontextprotocol/skills extension. " +
        "Call skills/list to discover them, skills/get to fetch an entry by URI, and resources/read on " +
        "skill://<name>/SKILL.md (plus supporting files) to load a skill.",
    );
  }
  instructions.push(
    `Public Immich web URL for links shown to the user: ${config.publicUrls.web}. ` +
      `Asset page format: ${config.publicUrls.web}/photos/<assetId>. ` +
      "Use this URL (not the server's internal API address) for user-facing links.",
  );

  const server = new McpServer(SERVER_INFO, {
    capabilities: { tools: {}, resources: {}, prompts: {} },
    ...(extensions.length > 0 ? { extensions } : {}),
    instructions: instructions.join(" "),
  });

  const definitions = getToolDefinitions();
  const eligible = definitions.filter((definition) => isOperationEnabled(config.filter, definition.operation));

  const registeredNames = new Set<string>();
  const registerDefinition = (definition: ToolDefinition): boolean => {
    const name = definition.operation.toolName;
    if (registeredNames.has(name)) return false;
    registerGeneratedTool(server, config, definition);
    registeredNames.add(name);
    return true;
  };

  let toolCount = 0;
  if (config.toolMode === "gateway") {
    toolCount += registerGatewayMetaTools({
      server,
      config,
      definitions: eligible,
      isRegistered: (name) => registeredNames.has(name),
      register: registerDefinition,
    });
    for (const definition of eligible) {
      if (isGatewayToolEnabled(definition.operation.toolName) && registerDefinition(definition)) {
        toolCount++;
      }
    }
  } else {
    for (const definition of eligible) {
      if (registerDefinition(definition)) toolCount++;
    }
  }

  // Built-in helper tools are not part of the generated surface. The upload helper
  // creates an album and a shared link, so it is hidden in read-only mode.
  const uploadHelper = !config.filter.readOnly;
  if (uploadHelper) registerUploadAuthorizeTool(server, config, callOperation);
  registerResources(server, config);
  registerPrompts(server);

  logger.info(
    `Registered ${toolCount} generated tool(s) from ${eligible.length} eligible/${definitions.length} total` +
      ` (mode=${config.toolMode}, ${config.filter.readOnly ? "read-only" : "read-write"}, confirm=${config.confirmMode})` +
      `${uploadHelper ? ", plus immich_upload_authorize" : ""}, resources and prompts` +
      `${skillsCatalog ? `, ${skillsCatalog.entries.length} skill(s)` : ""}` +
      `${config.tasks.enabled ? `, tasks extension (${config.tasks.tools.length} task-capable tool(s))` : ""}`,
  );

  return { server, toolCount, totalOperations: definitions.length };
}
