import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "./logger.js";

export type TransportMode = "stdio" | "http" | "both";
export type ConfirmMode = "none" | "destructive" | "all";
export type ToolMode = "static" | "gateway";
export type PresetName = "photos" | "readonly" | "admin" | "minimal";

export interface ToolFilter {
  /** Only expose operations whose tag is in this list (case-insensitive). */
  includeTags?: string[];
  excludeTags?: string[];
  /** Only expose these tool names. */
  includeTools?: string[];
  excludeTools?: string[];
  /** Only expose read-only (GET/HEAD) operations. */
  readOnly: boolean;
}

export interface PresetDefinition {
  readonly description: string;
  readonly includeTags?: readonly string[];
  readonly excludeTags?: readonly string[];
  readonly readOnly?: boolean;
}

export const PRESETS: Record<PresetName, PresetDefinition> = {
  minimal: {
    description: "Common photo management: Assets, Albums, Search, People",
    includeTags: ["Assets", "Albums", "Search", "People"],
  },
  photos: {
    description: "Photo library management without admin/maintenance groups",
    includeTags: [
      "Assets",
      "Albums",
      "Search",
      "People",
      "Tags",
      "Memories",
      "Shared links",
      "Activities",
      "Stacks",
      "Timeline",
      "Trash",
      "Download",
      "Map",
      "Views",
    ],
  },
  readonly: {
    description: "Read-only (GET/HEAD) operations across all groups",
    readOnly: true,
  },
  admin: {
    description: "Administration, jobs, users, backups and server maintenance",
    includeTags: [
      "Users (admin)",
      "Maintenance (admin)",
      "Config (admin)",
      "Authentication (admin)",
      "Database Backups (admin)",
      "Jobs",
      "Queues",
      "Libraries",
      "Server",
      "System config",
      "System metadata",
      "Sync",
      "API keys",
      "Sessions",
      "Users",
      "Trash",
    ],
  },
};

export const PRESET_NAMES = Object.keys(PRESETS) as PresetName[];

export function isPresetName(value: string): value is PresetName {
  return Object.hasOwn(PRESETS, value);
}

export function resolvePreset(name: string): PresetDefinition {
  const normalized = name.trim().toLowerCase();
  if (!isPresetName(normalized)) {
    throw new Error(`IMMICH_MCP_PRESET must be one of ${PRESET_NAMES.join("|")} (got "${name}")`);
  }
  return PRESETS[normalized];
}

export interface SkillsConfig {
  /** Serve Agent Skills via the io.modelcontextprotocol/skills extension. */
  enabled: boolean;
  /** Directory whose subfolders contain SKILL.md files. */
  dir: string;
}

/** Generated tools that run as background tasks when the client declares the tasks extension. */
export const DEFAULT_TASK_TOOLS = [
  "immich_download_archive",
  "immich_upload_asset",
  "immich_get_integrity_report_csv",
  "immich_run_queue_command_legacy",
  "immich_run_asset_jobs",
  "immich_create_job",
  "immich_update_assets",
  "immich_bulk_tag_assets",
  "immich_untag_assets",
  "immich_update_bulk_asset_metadata",
] as const;

export interface TasksConfig {
  /** Serve the io.modelcontextprotocol/tasks extension. */
  enabled: boolean;
  /** Tool names that become background tasks when the client declares the tasks extension. */
  tools: string[];
}

export interface PublicUrls {
  /** Immich base URL as reachable by users/clients (no `/api` suffix). */
  web: string;
  /** Immich API base URL as reachable by users/clients (with `/api`). */
  api: string;
}

export interface AppConfig {
  baseUrl: string;
  /** User-facing Immich URLs (from IMMICH_PUBLIC_URL, defaults to IMMICH_BASE_URL). */
  publicUrls: PublicUrls;
  apiKey?: string;
  accessToken?: string;
  headers: Record<string, string>;
  transport: TransportMode;
  http: {
    host: string;
    port: number;
    path: string;
    /** Optional bearer token required to call the HTTP endpoint. */
    authToken?: string;
  };
  downloadDir: string;
  maxResultChars: number;
  filter: ToolFilter;
  confirmMode: ConfirmMode;
  toolMode: ToolMode;
  preset?: PresetName;
  skills: SkillsConfig;
  tasks: TasksConfig;
}

function splitList(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return /^(1|true|yes|on)$/i.test(value.trim());
}

function normalizeBaseUrl(raw: string): string {
  const url = new URL(raw);
  let pathname = url.pathname.replace(/\/+$/, "");
  if (pathname === "") pathname = "/api";
  url.pathname = pathname;
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}

function normalizePublicUrl(raw: string): PublicUrls {
  const url = new URL(raw);
  url.search = "";
  url.hash = "";
  let pathname = url.pathname.replace(/\/+$/, "");
  if (pathname.endsWith("/api")) pathname = pathname.slice(0, -4);
  url.pathname = pathname;
  const web = url.toString().replace(/\/$/, "");
  url.pathname = `${pathname}/api`;
  const api = url.toString().replace(/\/$/, "");
  return { web, api };
}

function publicUrlsFromApiBase(apiBaseUrl: string): PublicUrls {
  return normalizePublicUrl(apiBaseUrl);
}

function parseHeaders(raw: string | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (value !== undefined && value !== null) result[key] = String(value);
    }
    return result;
  } catch (error) {
    throw new Error(`IMMICH_HEADERS must be a JSON object: ${(error as Error).message}`);
  }
}

function parseConfirmMode(raw: string | undefined): ConfirmMode {
  const value = (raw ?? "destructive").trim().toLowerCase();
  if (value !== "none" && value !== "destructive" && value !== "all") {
    throw new Error(`IMMICH_MCP_CONFIRM_MODE must be one of none|destructive|all (got "${raw}")`);
  }
  return value;
}

function parseToolMode(raw: string | undefined): ToolMode {
  const value = (raw ?? "static").trim().toLowerCase();
  if (value !== "static" && value !== "gateway") {
    throw new Error(`IMMICH_MCP_TOOL_MODE must be one of static|gateway (got "${raw}")`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const baseUrlRaw = env.IMMICH_BASE_URL?.trim();
  if (!baseUrlRaw) {
    throw new Error("IMMICH_BASE_URL is required (e.g. http://localhost:2283/api)");
  }

  const apiKey = env.IMMICH_API_KEY?.trim() || undefined;
  const accessToken = env.IMMICH_ACCESS_TOKEN?.trim() || undefined;
  if (!apiKey && !accessToken) {
    throw new Error("Either IMMICH_API_KEY or IMMICH_ACCESS_TOKEN is required");
  }

  let baseUrl: string;
  try {
    baseUrl = normalizeBaseUrl(baseUrlRaw);
  } catch {
    throw new Error(`IMMICH_BASE_URL is not a valid URL: ${baseUrlRaw}`);
  }

  const transportRaw = (env.IMMICH_MCP_TRANSPORT ?? "stdio").toLowerCase();
  if (!["stdio", "http", "both"].includes(transportRaw)) {
    throw new Error(`IMMICH_MCP_TRANSPORT must be one of stdio|http|both (got "${transportRaw}")`);
  }

  const presetRaw = env.IMMICH_MCP_PRESET?.trim();
  let presetName: PresetName | undefined;
  let preset: PresetDefinition | undefined;
  if (presetRaw) {
    const normalized = presetRaw.toLowerCase();
    if (!isPresetName(normalized)) {
      throw new Error(`IMMICH_MCP_PRESET must be one of ${PRESET_NAMES.join("|")} (got "${presetRaw}")`);
    }
    presetName = normalized;
    preset = PRESETS[normalized];
  }

  const downloadDirRaw = env.IMMICH_MCP_DOWNLOAD_DIR?.trim() || "./downloads";
  const downloadDir = isAbsolute(downloadDirRaw) ? downloadDirRaw : resolve(process.cwd(), downloadDirRaw);

  const maxResultCharsRaw = Number.parseInt(env.IMMICH_MCP_MAX_RESULT_CHARS ?? "", 10);
  const maxResultChars = Number.isFinite(maxResultCharsRaw) && maxResultCharsRaw > 0 ? maxResultCharsRaw : 200_000;

  const publicUrlRaw = env.IMMICH_PUBLIC_URL?.trim();
  let publicUrls: PublicUrls;
  try {
    publicUrls = publicUrlRaw ? normalizePublicUrl(publicUrlRaw) : publicUrlsFromApiBase(baseUrl);
  } catch {
    throw new Error(`IMMICH_PUBLIC_URL is not a valid URL: ${publicUrlRaw}`);
  }

  const portRaw = Number.parseInt(env.IMMICH_MCP_HTTP_PORT ?? "", 10);
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 3000;

  const bundledSkillsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "skills");
  const skillsDirRaw = env.IMMICH_MCP_SKILLS_DIR?.trim();
  const skillsDir = skillsDirRaw
    ? isAbsolute(skillsDirRaw)
      ? skillsDirRaw
      : resolve(process.cwd(), skillsDirRaw)
    : bundledSkillsDir;

  const config: AppConfig = {
    baseUrl,
    publicUrls,
    apiKey,
    accessToken,
    headers: parseHeaders(env.IMMICH_HEADERS),
    transport: transportRaw as TransportMode,
    http: {
      host: env.IMMICH_MCP_HTTP_HOST?.trim() || "127.0.0.1",
      port,
      path: env.IMMICH_MCP_HTTP_PATH?.trim() || "/mcp",
      authToken: env.IMMICH_MCP_HTTP_AUTH_TOKEN?.trim() || undefined,
    },
    downloadDir,
    maxResultChars,
    confirmMode: parseConfirmMode(env.IMMICH_MCP_CONFIRM_MODE),
    toolMode: parseToolMode(env.IMMICH_MCP_TOOL_MODE),
    preset: presetName,
    skills: {
      enabled: bool(env.IMMICH_MCP_SKILLS, true),
      dir: skillsDir,
    },
    tasks: {
      enabled: bool(env.IMMICH_MCP_TASKS, true),
      tools: splitList(env.IMMICH_MCP_TASKS_TOOLS) ?? [...DEFAULT_TASK_TOOLS],
    },
    filter: {
      includeTags: splitList(env.IMMICH_MCP_TAGS) ?? (preset?.includeTags ? [...preset.includeTags] : undefined),
      excludeTags: splitList(env.IMMICH_MCP_EXCLUDE_TAGS) ?? (preset?.excludeTags ? [...preset.excludeTags] : undefined),
      includeTools: splitList(env.IMMICH_MCP_TOOLS),
      excludeTools: splitList(env.IMMICH_MCP_EXCLUDE_TOOLS),
      readOnly:
        env.IMMICH_MCP_READONLY !== undefined ? bool(env.IMMICH_MCP_READONLY) : (preset?.readOnly ?? false),
    },
  };

  logger.debug("Loaded configuration", {
    baseUrl: config.baseUrl,
    publicUrls: config.publicUrls,
    transport: config.transport,
    downloadDir: config.downloadDir,
    confirmMode: config.confirmMode,
    toolMode: config.toolMode,
    preset: config.preset,
    skills: config.skills,
    tasks: config.tasks,
  });
  return config;
}

/** Returns true when the given operation should be exposed as a tool. */
export function isOperationEnabled(
  filter: ToolFilter,
  operation: { toolName: string; tag: string; readOnly: boolean },
): boolean {
  if (filter.readOnly && !operation.readOnly) return false;

  const tag = operation.tag.toLowerCase();
  if (filter.includeTags && !filter.includeTags.some((t) => t.toLowerCase() === tag)) return false;
  if (filter.excludeTags?.some((t) => t.toLowerCase() === tag)) return false;

  const tool = operation.toolName.toLowerCase();
  if (filter.includeTools && !filter.includeTools.some((t) => t.toLowerCase() === tool)) return false;
  if (filter.excludeTools?.some((t) => t.toLowerCase() === tool)) return false;

  return true;
}
