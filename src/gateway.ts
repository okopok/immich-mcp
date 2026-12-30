import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppConfig } from "./config.js";
import { isDestructiveOperation } from "./safety.js";
import type { ToolDefinition } from "./tools.js";

/**
 * Gateway mode keeps a process-wide set of enabled generated tools.
 *
 * The stdio transport runs a single server, so in-memory state maps 1:1 to the
 * session. The HTTP transport is stateless (a fresh McpServer per request), so
 * the enabled set is shared by all clients of the process — documented in the
 * README.
 */
const enabledToolNames = new Set<string>();

export function isGatewayToolEnabled(toolName: string): boolean {
  return enabledToolNames.has(toolName);
}

/** Clears the process-wide gateway state (intended for tests). */
export function resetGatewayState(): void {
  enabledToolNames.clear();
}

export interface GatewayContext {
  server: McpServer;
  config: AppConfig;
  /** Definitions already filtered by `config.filter`. */
  definitions: ToolDefinition[];
  isRegistered(toolName: string): boolean;
  /** Registers a single generated tool on `server`; returns true when registered. */
  register(definition: ToolDefinition): boolean;
}

function textResult(text: string, isError = false): { content: Array<{ type: "text"; text: string }>; isError?: boolean } {
  return isError ? { isError: true, content: [{ type: "text", text }] } : { content: [{ type: "text", text }] };
}

function groupSummary(definitions: ToolDefinition[]) {
  const map = new Map<string, { tag: string; count: number; enabled: number }>();
  for (const definition of definitions) {
    const tag = definition.operation.tag;
    const entry = map.get(tag) ?? { tag, count: 0, enabled: 0 };
    entry.count++;
    if (enabledToolNames.has(definition.operation.toolName)) entry.enabled++;
    map.set(tag, entry);
  }
  return [...map.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}

function matchTags(definitions: ToolDefinition[], tags: string[]): { matched: ToolDefinition[]; unknown: string[] } {
  const matched: ToolDefinition[] = [];
  const unknown: string[] = [];
  for (const tag of tags) {
    const wanted = tag.trim().toLowerCase();
    const hits = definitions.filter((definition) => definition.operation.tag.toLowerCase() === wanted);
    if (hits.length === 0) unknown.push(tag);
    else matched.push(...hits);
  }
  return { matched, unknown };
}

function matchTools(definitions: ToolDefinition[], tools: string[]): { matched: ToolDefinition[]; unknown: string[] } {
  const matched: ToolDefinition[] = [];
  const unknown: string[] = [];
  for (const tool of tools) {
    const wanted = tool.trim().toLowerCase();
    const hits = definitions.filter(
      (definition) =>
        definition.operation.toolName.toLowerCase() === wanted ||
        definition.operation.operationId.toLowerCase() === wanted,
    );
    if (hits.length === 0) unknown.push(tool);
    else matched.push(...hits);
  }
  return { matched, unknown };
}

interface ToolSearchHit {
  definition: ToolDefinition;
  score: number;
}

const DEFAULT_SEARCH_LIMIT = 20;

/**
 * Finds tools whose searchable fields contain every query token. Matches in the
 * tool name and operation id rank above summary/tag/path/description matches;
 * ties are broken alphabetically for deterministic output.
 */
function searchDefinitions(definitions: ToolDefinition[], query: string): ToolSearchHit[] {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const hits: ToolSearchHit[] = [];
  for (const definition of definitions) {
    const operation = definition.operation;
    const fields: Array<{ value: string; weight: number }> = [
      { value: operation.toolName.toLowerCase(), weight: 6 },
      { value: operation.operationId.toLowerCase(), weight: 5 },
      { value: operation.summary.toLowerCase(), weight: 3 },
      { value: operation.tag.toLowerCase(), weight: 2 },
      { value: operation.path.toLowerCase(), weight: 1 },
      { value: (operation.description ?? "").toLowerCase(), weight: 1 },
    ];
    let score = 0;
    let matchedAll = true;
    for (const token of tokens) {
      let tokenScore = 0;
      for (const field of fields) {
        if (!field.value.includes(token)) continue;
        tokenScore = Math.max(tokenScore, field.value === token ? field.weight * 2 : field.weight);
      }
      if (tokenScore === 0) {
        matchedAll = false;
        break;
      }
      score += tokenScore;
    }
    if (matchedAll) hits.push({ definition, score });
  }
  return hits.sort(
    (a, b) => b.score - a.score || a.definition.operation.toolName.localeCompare(b.definition.operation.toolName),
  );
}

/** Registers the gateway meta-tools (search, list, enable). Returns the number of tools registered (3). */
export function registerGatewayMetaTools(ctx: GatewayContext): number {
  const { server, definitions } = ctx;

  server.registerTool(
    "immich_tools_list",
    {
      title: "List Immich tool groups",
      description:
        "List the available Immich API tool groups (and how many are enabled), or pass `tag` to list the tools in one group. " +
        "In gateway mode, enable tools with immich_tools_enable before calling them.",
      inputSchema: z.object({
        tag: z.string().optional().describe("List the tools in this API group (tag), case-insensitive."),
      }),
      annotations: {
        title: "List Immich tool groups",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const tag = typeof args.tag === "string" ? args.tag.trim() : "";
      if (tag) {
        const wanted = tag.toLowerCase();
        const matching = definitions.filter((definition) => definition.operation.tag.toLowerCase() === wanted);
        if (matching.length === 0) {
          return textResult(
            JSON.stringify(
              {
                error: `Unknown or disabled group "${tag}".`,
                groups: groupSummary(definitions),
              },
              null,
              2,
            ),
            true,
          );
        }
        const payload = {
          tag: matching[0]!.operation.tag,
          count: matching.length,
          tools: matching.map((definition) => ({
            name: definition.operation.toolName,
            summary: definition.operation.summary,
            method: definition.operation.method,
            path: definition.operation.path,
            readOnly: definition.operation.readOnly,
            destructive: isDestructiveOperation(definition.operation),
            enabled: enabledToolNames.has(definition.operation.toolName),
          })),
        };
        return textResult(JSON.stringify(payload, null, 2));
      }

      const enabled = definitions.filter((definition) => enabledToolNames.has(definition.operation.toolName)).length;
      const payload = {
        total: definitions.length,
        enabled,
        groups: groupSummary(definitions),
        hint: 'Find tools with immich_tools_search, or call immich_tools_enable with {"tags": ["Albums"]}, {"tools": ["immich_search_assets"]} or {"all": true}.',
      };
      return textResult(JSON.stringify(payload, null, 2));
    },
  );

  server.registerTool(
    "immich_tools_search",
    {
      title: "Search Immich tools",
      description:
        "Search the available Immich API tools by keywords across tool name, operation id, summary, tag, path and description. " +
        "Optionally restrict results to one API group with `tag` and cap the number of results with `limit`. " +
        "In gateway mode, enable tools with immich_tools_enable before calling them.",
      inputSchema: z.object({
        query: z
          .string()
          .trim()
          .min(1)
          .describe('Keywords to search for, e.g. "album" or "smart search".'),
        tag: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Restrict results to this API group (tag), case-insensitive."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe(`Maximum number of results to return (default ${DEFAULT_SEARCH_LIMIT}, max 100).`),
      }),
      annotations: {
        title: "Search Immich tools",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const query = typeof args.query === "string" ? args.query.trim() : "";
      const tag = typeof args.tag === "string" ? args.tag.trim() : "";
      const limit = typeof args.limit === "number" ? args.limit : DEFAULT_SEARCH_LIMIT;
      if (!query) return textResult("Query must not be empty.", true);

      let pool = definitions;
      if (tag) {
        const wanted = tag.toLowerCase();
        const matching = definitions.filter((definition) => definition.operation.tag.toLowerCase() === wanted);
        if (matching.length === 0) {
          return textResult(
            JSON.stringify(
              { error: `Unknown or disabled group "${tag}".`, groups: groupSummary(definitions) },
              null,
              2,
            ),
            true,
          );
        }
        pool = matching;
      }

      const hits = searchDefinitions(pool, query);
      const results = hits.slice(0, limit).map(({ definition, score }) => ({
        name: definition.operation.toolName,
        tag: definition.operation.tag,
        summary: definition.operation.summary,
        method: definition.operation.method,
        path: definition.operation.path,
        readOnly: definition.operation.readOnly,
        destructive: isDestructiveOperation(definition.operation),
        enabled: enabledToolNames.has(definition.operation.toolName),
        score,
      }));
      const payload = {
        query,
        ...(tag ? { tag: pool[0]!.operation.tag } : {}),
        count: results.length,
        total_matches: hits.length,
        limit,
        results,
        hint:
          results.length > 0
            ? `Enable tools with immich_tools_enable, e.g. {"tools": ["${results[0]!.name}"]}.`
            : "Try different keywords or omit `tag`.",
      };
      return textResult(JSON.stringify(payload, null, 2));
    },
  );

  server.registerTool(
    "immich_tools_enable",
    {
      title: "Enable Immich tools",
      description:
        "Enable generated Immich tools in gateway mode. Pass `tags` (API groups), `tools` (tool names or operation ids), " +
        "and/or `all: true`. Newly enabled tools become available immediately and the client is notified via tools/list_changed.",
      inputSchema: z.object({
        tags: z.array(z.string()).optional().describe("API groups to enable, e.g. [\"Albums\", \"Photos\"]."),
        tools: z.array(z.string()).optional().describe("Tool names (immich_*) or operation ids to enable."),
        all: z.boolean().optional().describe("Enable every available tool."),
      }),
      annotations: {
        title: "Enable Immich tools",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const tags = Array.isArray(args.tags) ? args.tags.map(String) : [];
      const tools = Array.isArray(args.tools) ? args.tools.map(String) : [];
      if (args.all !== true && tags.length === 0 && tools.length === 0) {
        return textResult(
          'Nothing to enable. Pass `tags`, `tools`, or `all: true`. Call immich_tools_list to see available groups.',
          true,
        );
      }

      const selected = new Map<string, ToolDefinition>();
      const unknownTags: string[] = [];
      const unknownTools: string[] = [];

      if (args.all === true) {
        for (const definition of definitions) selected.set(definition.operation.toolName, definition);
      }
      if (tags.length > 0) {
        const { matched, unknown } = matchTags(definitions, tags);
        for (const definition of matched) selected.set(definition.operation.toolName, definition);
        unknownTags.push(...unknown);
      }
      if (tools.length > 0) {
        const { matched, unknown } = matchTools(definitions, tools);
        for (const definition of matched) selected.set(definition.operation.toolName, definition);
        unknownTools.push(...unknown);
      }

      if (selected.size === 0) {
        return textResult(
          JSON.stringify(
            {
              error: "No matching tools found.",
              unknown_tags: unknownTags,
              unknown_tools: unknownTools,
              groups: groupSummary(definitions),
            },
            null,
            2,
          ),
          true,
        );
      }

      const enabledNow: string[] = [];
      const newlyRegistered: string[] = [];
      for (const definition of selected.values()) {
        const name = definition.operation.toolName;
        if (!enabledToolNames.has(name)) {
          enabledToolNames.add(name);
          enabledNow.push(name);
        }
        if (!ctx.isRegistered(name) && ctx.register(definition)) {
          newlyRegistered.push(name);
        }
      }

      try {
        ctx.server.sendToolListChanged();
      } catch {
        // Stateless HTTP transports may not have an open notification stream; clients
        // still see the new tools on their next tools/list request.
      }

      const totalEnabled = definitions.filter((definition) =>
        enabledToolNames.has(definition.operation.toolName),
      ).length;
      const payload = {
        ok: true,
        enabled_now: enabledNow,
        newly_registered: newlyRegistered,
        total_enabled: totalEnabled,
        ...(unknownTags.length > 0 ? { unknown_tags: unknownTags } : {}),
        ...(unknownTools.length > 0 ? { unknown_tools: unknownTools } : {}),
        note: "Call tools/list again if your client did not refresh automatically.",
      };
      return textResult(JSON.stringify(payload, null, 2));
    },
  );

  return 3;
}
