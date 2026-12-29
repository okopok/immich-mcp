import assert from "node:assert/strict";
import test from "node:test";
import {
  PRESETS,
  PRESET_NAMES,
  isOperationEnabled,
  loadConfig,
  resolvePreset,
} from "../../dist/config.js";

function baseEnv(overrides = {}) {
  return {
    IMMICH_BASE_URL: "http://localhost:2283",
    IMMICH_API_KEY: "test-key",
    ...overrides,
  };
}

test("loadConfig applies sensible defaults", () => {
  const config = loadConfig(baseEnv());
  assert.equal(config.baseUrl, "http://localhost:2283/api");
  assert.equal(config.transport, "stdio");
  assert.equal(config.confirmMode, "destructive");
  assert.equal(config.toolMode, "static");
  assert.equal(config.preset, undefined);
  assert.equal(config.filter.readOnly, false);
  assert.equal(config.filter.includeTags, undefined);
  assert.equal(config.maxResultChars, 200_000);
  assert.equal(config.http.host, "127.0.0.1");
  assert.equal(config.http.port, 3000);
  assert.equal(config.http.path, "/mcp");
  assert.ok(config.downloadDir.endsWith("downloads"));
});

test("loadConfig normalises the base URL", () => {
  assert.equal(
    loadConfig(baseEnv({ IMMICH_BASE_URL: "https://photos.example.com/api/" })).baseUrl,
    "https://photos.example.com/api",
  );
  assert.equal(
    loadConfig(baseEnv({ IMMICH_BASE_URL: "https://photos.example.com/immich/?x=1#frag" })).baseUrl,
    "https://photos.example.com/immich",
  );
});

test("loadConfig derives public URLs from IMMICH_BASE_URL by default", () => {
  const config = loadConfig(baseEnv());
  assert.deepEqual(config.publicUrls, {
    web: "http://localhost:2283",
    api: "http://localhost:2283/api",
  });

  const prefixed = loadConfig(baseEnv({ IMMICH_BASE_URL: "https://photos.example.com/immich/api/" }));
  assert.deepEqual(prefixed.publicUrls, {
    web: "https://photos.example.com/immich",
    api: "https://photos.example.com/immich/api",
  });
});

test("IMMICH_PUBLIC_URL overrides user-facing URLs", () => {
  const config = loadConfig(baseEnv({ IMMICH_PUBLIC_URL: "http://192.168.1.94:2283" }));
  assert.equal(config.baseUrl, "http://localhost:2283/api");
  assert.deepEqual(config.publicUrls, {
    web: "http://192.168.1.94:2283",
    api: "http://192.168.1.94:2283/api",
  });

  const withApi = loadConfig(baseEnv({ IMMICH_PUBLIC_URL: "https://photos.example.com/custom/api/" }));
  assert.deepEqual(withApi.publicUrls, {
    web: "https://photos.example.com/custom",
    api: "https://photos.example.com/custom/api",
  });

  assert.throws(
    () => loadConfig(baseEnv({ IMMICH_PUBLIC_URL: "not a url" })),
    /IMMICH_PUBLIC_URL is not a valid URL/,
  );
});

test("loadConfig supports access tokens and extra headers", () => {
  const config = loadConfig({
    IMMICH_BASE_URL: "http://localhost:2283/api",
    IMMICH_ACCESS_TOKEN: "token",
    IMMICH_HEADERS: '{"X-Custom":"value","X-Number":42}',
  });
  assert.equal(config.apiKey, undefined);
  assert.equal(config.accessToken, "token");
  assert.deepEqual(config.headers, { "X-Custom": "value", "X-Number": "42" });
});

test("loadConfig validates required values", () => {
  assert.throws(() => loadConfig({ IMMICH_API_KEY: "key" }), /IMMICH_BASE_URL is required/);
  assert.throws(() => loadConfig({ IMMICH_BASE_URL: "http://localhost:2283" }), /IMMICH_API_KEY or IMMICH_ACCESS_TOKEN/);
  assert.throws(() => loadConfig(baseEnv({ IMMICH_BASE_URL: "not a url" })), /not a valid URL/);
  assert.throws(() => loadConfig(baseEnv({ IMMICH_HEADERS: "not-json" })), /IMMICH_HEADERS must be a JSON object/);
});

test("loadConfig validates transport, confirm mode, tool mode and preset", () => {
  assert.throws(() => loadConfig(baseEnv({ IMMICH_MCP_TRANSPORT: "sse" })), /IMMICH_MCP_TRANSPORT/);
  assert.throws(() => loadConfig(baseEnv({ IMMICH_MCP_CONFIRM_MODE: "sometimes" })), /IMMICH_MCP_CONFIRM_MODE/);
  assert.throws(() => loadConfig(baseEnv({ IMMICH_MCP_TOOL_MODE: "lazy" })), /IMMICH_MCP_TOOL_MODE/);
  assert.throws(() => loadConfig(baseEnv({ IMMICH_MCP_PRESET: "everything" })), /IMMICH_MCP_PRESET/);
});

test("loadConfig accepts the documented enum values", () => {
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_CONFIRM_MODE: "none" })).confirmMode, "none");
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_CONFIRM_MODE: "ALL" })).confirmMode, "all");
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_TOOL_MODE: "Gateway" })).toolMode, "gateway");
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_TRANSPORT: "both" })).transport, "both");
});

test("presets expand into filter defaults", () => {
  const minimal = loadConfig(baseEnv({ IMMICH_MCP_PRESET: "minimal" }));
  assert.equal(minimal.preset, "minimal");
  assert.deepEqual(minimal.filter.includeTags, ["Assets", "Albums", "Search", "People"]);

  const readonly = loadConfig(baseEnv({ IMMICH_MCP_PRESET: "readonly" }));
  assert.equal(readonly.filter.readOnly, true);

  const photos = loadConfig(baseEnv({ IMMICH_MCP_PRESET: "photos" }));
  assert.ok(photos.filter.includeTags.includes("Assets"));
  assert.ok(!photos.filter.includeTags.includes("Users (admin)"));

  const admin = loadConfig(baseEnv({ IMMICH_MCP_PRESET: "admin" }));
  assert.ok(admin.filter.includeTags.includes("Users (admin)"));
});

test("explicit env filters override preset values", () => {
  const config = loadConfig(
    baseEnv({
      IMMICH_MCP_PRESET: "readonly",
      IMMICH_MCP_READONLY: "0",
      IMMICH_MCP_TAGS: "Assets, Albums",
    }),
  );
  assert.equal(config.filter.readOnly, false);
  assert.deepEqual(config.filter.includeTags, ["Assets", "Albums"]);
});

test("resolvePreset is case-insensitive and rejects unknown names", () => {
  assert.deepEqual(resolvePreset("Minimal"), PRESETS.minimal);
  assert.throws(() => resolvePreset("nope"), /IMMICH_MCP_PRESET/);
  assert.deepEqual(
    [...PRESET_NAMES].sort(),
    ["admin", "minimal", "photos", "readonly"],
  );
});

test("isOperationEnabled applies tag, tool and read-only filters", () => {
  const op = { toolName: "immich_get_all_albums", tag: "Albums", readOnly: true };
  const mutation = { toolName: "immich_create_album", tag: "Albums", readOnly: false };

  assert.equal(isOperationEnabled({ readOnly: false }, op), true);
  assert.equal(isOperationEnabled({ readOnly: true }, mutation), false);
  assert.equal(isOperationEnabled({ readOnly: false, includeTags: ["albums"] }, op), true);
  assert.equal(isOperationEnabled({ readOnly: false, includeTags: ["Assets"] }, op), false);
  assert.equal(isOperationEnabled({ readOnly: false, excludeTags: ["ALBUMS"] }, op), false);
  assert.equal(isOperationEnabled({ readOnly: false, includeTools: ["IMMICH_GET_ALL_ALBUMS"] }, op), true);
  assert.equal(isOperationEnabled({ readOnly: false, excludeTools: ["immich_get_all_albums"] }, op), false);
});
