import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after, before } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createMockImmich } from "./mock-immich.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serverEntry = join(root, "dist/index.js");

const mock = createMockImmich();
let baseUrl;
const clients = [];

before(async () => {
  baseUrl = await mock.start();
});

after(async () => {
  for (const client of clients) {
    await client.close().catch(() => {});
  }
  await mock.stop();
});

async function connect(envOverrides) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  Object.assign(
    env,
    {
      IMMICH_BASE_URL: baseUrl,
      IMMICH_API_KEY: "test-api-key",
      IMMICH_MCP_LOG_LEVEL: "error",
    },
    envOverrides,
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    env,
    stderr: "pipe",
  });
  const client = new Client({ name: "immich-mcp-modes-test", version: "1.0.0" });
  await client.connect(transport);
  clients.push(client);
  return client;
}

test("gateway mode starts with meta-tools only and enables groups on demand", async () => {
  const client = await connect({ IMMICH_MCP_TOOL_MODE: "gateway" });

  const initial = await client.listTools();
  assert.deepEqual(
    initial.tools.map((tool) => tool.name).sort(),
    ["immich_tools_enable", "immich_tools_list", "immich_tools_search", "immich_upload_authorize"],
  );

  const listing = await client.callTool({ name: "immich_tools_list", arguments: { tag: "Albums" } });
  assert.equal(listing.isError, undefined);
  const albumGroup = JSON.parse(listing.content[0].text);
  assert.equal(albumGroup.count, 13);
  assert.ok(
    albumGroup.tools.some((tool) => tool.name === "immich_get_all_albums" && tool.enabled === false),
    "expected immich_get_all_albums to be listed as disabled",
  );

  const enable = await client.callTool({ name: "immich_tools_enable", arguments: { tags: ["Albums"] } });
  assert.equal(enable.isError, undefined);
  const enabled = JSON.parse(enable.content[0].text);
  assert.equal(enabled.ok, true);
  assert.ok(enabled.enabled_now.includes("immich_get_all_albums"));
  assert.ok(enabled.enabled_now.includes("immich_create_album"));

  const afterEnable = await client.listTools();
  const names = new Set(afterEnable.tools.map((tool) => tool.name));
  assert.ok(names.has("immich_get_all_albums"));
  assert.ok(names.has("immich_create_album"));
  assert.ok(!names.has("immich_delete_assets"));
  assert.ok(names.has("immich_tools_list"));

  const result = await client.callTool({ name: "immich_get_all_albums", arguments: {} });
  assert.equal(result.isError, undefined);
  assert.ok(Array.isArray(JSON.parse(result.content[0].text)));

  const missing = await client.callTool({ name: "immich_tools_enable", arguments: { tags: ["No Such Group"] } });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /No matching tools/);
});

test("gateway mode search finds tools by keyword with tag and limit filters", async () => {
  const client = await connect({ IMMICH_MCP_TOOL_MODE: "gateway" });

  const broad = await client.callTool({ name: "immich_tools_search", arguments: { query: "album" } });
  assert.equal(broad.isError, undefined, broad.content?.[0]?.text);
  const broadPayload = JSON.parse(broad.content[0].text);
  assert.equal(broadPayload.query, "album");
  assert.ok(broadPayload.total_matches >= broadPayload.count);
  assert.ok(broadPayload.count <= 20);
  assert.ok(broadPayload.results.some((tool) => tool.name === "immich_get_all_albums"));
  assert.ok(broadPayload.results.every((tool) => tool.enabled === false));

  const scoped = await client.callTool({
    name: "immich_tools_search",
    arguments: { query: "smart", tag: "search" },
  });
  assert.equal(scoped.isError, undefined);
  const scopedPayload = JSON.parse(scoped.content[0].text);
  assert.equal(scopedPayload.tag, "Search");
  assert.ok(scopedPayload.results.some((tool) => tool.name === "immich_search_smart"));
  assert.ok(scopedPayload.results.every((tool) => tool.tag === "Search"));

  const limited = await client.callTool({
    name: "immich_tools_search",
    arguments: { query: "album", limit: 2 },
  });
  assert.equal(limited.isError, undefined);
  const limitedPayload = JSON.parse(limited.content[0].text);
  assert.equal(limitedPayload.limit, 2);
  assert.equal(limitedPayload.count, 2);
  assert.equal(limitedPayload.results.length, 2);
  assert.ok(limitedPayload.total_matches >= 2);

  const enabled = await client.callTool({
    name: "immich_tools_enable",
    arguments: { tools: [limitedPayload.results[0].name] },
  });
  assert.equal(enabled.isError, undefined);
  const afterEnable = await client.callTool({ name: "immich_tools_search", arguments: { query: "album", limit: 2 } });
  const afterPayload = JSON.parse(afterEnable.content[0].text);
  assert.ok(afterPayload.results.some((tool) => tool.name === limitedPayload.results[0].name && tool.enabled === true));

  const noHits = await client.callTool({
    name: "immich_tools_search",
    arguments: { query: "zzzznotatool" },
  });
  assert.equal(noHits.isError, undefined);
  assert.equal(JSON.parse(noHits.content[0].text).count, 0);

  const unknownTag = await client.callTool({
    name: "immich_tools_search",
    arguments: { query: "album", tag: "No Such Group" },
  });
  assert.equal(unknownTag.isError, true);
  assert.match(unknownTag.content[0].text, /Unknown or disabled group/);
});

function freePort() {
  return new Promise((resolvePort) => {
    const server = createNetServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const chosen = address.port;
      server.close(() => resolvePort(chosen));
    });
  });
}

async function waitForHealth(url, attempts = 50) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not become healthy at ${url}`);
}

test("gateway mode persists enabled tools across stateless HTTP requests", async () => {
  const port = await freePort();
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  Object.assign(env, {
    IMMICH_BASE_URL: baseUrl,
    IMMICH_API_KEY: "test-api-key",
    IMMICH_MCP_TRANSPORT: "http",
    IMMICH_MCP_HTTP_HOST: "127.0.0.1",
    IMMICH_MCP_HTTP_PORT: String(port),
    IMMICH_MCP_HTTP_PATH: "/mcp",
    IMMICH_MCP_HTTP_AUTH_TOKEN: "secret-token",
    IMMICH_MCP_TOOL_MODE: "gateway",
    IMMICH_MCP_LOG_LEVEL: "error",
  });

  const child = spawn(process.execPath, [serverEntry], { env, stdio: ["ignore", "ignore", "pipe"] });
  child.stderr.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));
  const client = new Client({ name: "immich-mcp-gateway-http-test", version: "1.0.0" });
  try {
    await waitForHealth(`http://127.0.0.1:${port}/health`);
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: "Bearer secret-token" } },
    });
    await client.connect(transport);

    const initial = await client.listTools();
    assert.ok(initial.tools.some((tool) => tool.name === "immich_tools_enable"));
    assert.ok(!initial.tools.some((tool) => tool.name === "immich_get_all_albums"));

    const enable = await client.callTool({ name: "immich_tools_enable", arguments: { tags: ["Albums"] } });
    assert.equal(enable.isError, undefined, enable.content?.[0]?.text);

    const afterEnable = await client.listTools();
    assert.ok(afterEnable.tools.some((tool) => tool.name === "immich_get_all_albums"));
  } finally {
    await client.close().catch(() => {});
    child.kill("SIGTERM");
  }
});

test("gateway mode can enable a single tool by name", async () => {
  const client = await connect({ IMMICH_MCP_TOOL_MODE: "gateway" });
  const enable = await client.callTool({
    name: "immich_tools_enable",
    arguments: { tools: ["immich_search_assets"] },
  });
  assert.equal(enable.isError, undefined);
  const payload = JSON.parse(enable.content[0].text);
  assert.deepEqual(payload.enabled_now, ["immich_search_assets"]);

  const { tools } = await client.listTools();
  const names = new Set(tools.map((tool) => tool.name));
  assert.ok(names.has("immich_search_assets"));
  assert.ok(!names.has("immich_get_all_albums"));
});

test("confirm mode all requires confirm for non-destructive mutations", async () => {
  const client = await connect({ IMMICH_MCP_CONFIRM_MODE: "all" });

  const refused = await client.callTool({ name: "immich_create_album", arguments: { albumName: "With Confirm" } });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /confirm: true/);

  const ok = await client.callTool({
    name: "immich_create_album",
    arguments: { albumName: "With Confirm", confirm: true },
  });
  assert.equal(ok.isError, undefined);
});

test("confirm mode none allows destructive operations without confirm", async () => {
  const client = await connect({ IMMICH_MCP_CONFIRM_MODE: "none" });
  const result = await client.callTool({ name: "immich_delete_assets", arguments: { ids: ["asset-1"] } });
  assert.equal(result.isError, undefined);
});

test("preset minimal narrows the generated tool surface", async () => {
  const client = await connect({ IMMICH_MCP_PRESET: "minimal" });
  const { tools } = await client.listTools();
  const names = new Set(tools.map((tool) => tool.name));
  assert.ok(names.has("immich_get_all_albums"));
  assert.ok(names.has("immich_search_assets"));
  assert.ok(names.has("immich_upload_authorize"));
  assert.ok(!names.has("immich_delete_user_admin"));
  assert.ok(!names.has("immich_empty_queue"));
});

test("IMMICH_PUBLIC_URL is used for user-facing links and upload URLs", async () => {
  const client = await connect({ IMMICH_PUBLIC_URL: "https://photos.example.com" });
  try {
    const instructions = client.getInstructions() ?? "";
    assert.match(instructions, /https:\/\/photos\.example\.com\/photos\/<assetId>/);

    const result = await client.callTool({
      name: "immich_upload_authorize",
      arguments: { albumName: "Mock Album" },
    });
    assert.equal(result.isError, undefined);
    const payload = JSON.parse(result.content[0].text);
    assert.equal(payload.upload_url, "https://photos.example.com/api/assets?key=share-key-123");
    assert.match(payload.curl_recipe, /https:\/\/photos\.example\.com\/api\/assets\?key=share-key-123/);
  } finally {
    await client.close();
  }
});

test("preset readonly hides all mutations", async () => {
  const client = await connect({ IMMICH_MCP_PRESET: "readonly" });
  const { tools } = await client.listTools();
  const names = new Set(tools.map((tool) => tool.name));
  assert.ok(names.has("immich_get_all_albums"));
  assert.ok(!names.has("immich_create_album"));
  assert.ok(!names.has("immich_delete_assets"));
  assert.ok(!names.has("immich_upload_authorize"));
});
