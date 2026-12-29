import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const serverEntry = join(root, "dist/index.js");

const liveEnabled = process.env.IMMICH_LIVE_TEST === "1";
const mutationEnabled = liveEnabled && process.env.IMMICH_LIVE_MUTATION === "1";
const skipLive = liveEnabled
  ? false
  : "Set IMMICH_LIVE_TEST=1 (plus IMMICH_BASE_URL and IMMICH_API_KEY/IMMICH_ACCESS_TOKEN) to run live tests.";
const skipMutation = mutationEnabled
  ? false
  : "Set IMMICH_LIVE_TEST=1 and IMMICH_LIVE_MUTATION=1 to run mutating live tests.";

async function withClient(fn) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  Object.assign(env, { IMMICH_MCP_LOG_LEVEL: "error" });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    env,
    stderr: "pipe",
  });
  const client = new Client({ name: "immich-mcp-live-test", version: "1.0.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
  }
}

test("live: lists tools and pings the Immich server", { skip: skipLive }, async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === "immich_ping_server"));
    assert.ok(tools.some((tool) => tool.name === "immich_upload_authorize"));
    const ping = await client.callTool({ name: "immich_ping_server", arguments: {} });
    assert.equal(ping.isError, undefined, ping.content?.[0]?.text);
  });
});

test("live: reads server statistics and albums", { skip: skipLive }, async () => {
  await withClient(async (client) => {
    const stats = await client.callTool({ name: "immich_get_server_statistics", arguments: {} });
    assert.equal(stats.isError, undefined, stats.content?.[0]?.text);
    const albums = await client.callTool({ name: "immich_get_all_albums", arguments: {} });
    assert.equal(albums.isError, undefined, albums.content?.[0]?.text);
  });
});

test("live: searches assets read-only", { skip: skipLive }, async () => {
  await withClient(async (client) => {
    const result = await client.callTool({ name: "immich_search_assets", arguments: { size: 1 } });
    assert.equal(result.isError, undefined, result.content?.[0]?.text);
    const parsed = JSON.parse(result.content[0].text);
    assert.ok(parsed && typeof parsed === "object");
  });
});

test("live: creates and deletes a throwaway album", { skip: skipMutation }, async () => {
  await withClient(async (client) => {
    const name = `immich-mcp-live-test-${Date.now()}`;
    const created = await client.callTool({ name: "immich_create_album", arguments: { albumName: name } });
    assert.equal(created.isError, undefined, created.content?.[0]?.text);
    const album = JSON.parse(created.content[0].text);
    assert.ok(album.id, "expected album id");
    try {
      const preview = await client.callTool({
        name: "immich_delete_album",
        arguments: { id: album.id, dryRun: true },
      });
      assert.equal(preview.isError, undefined, preview.content?.[0]?.text);
      assert.match(preview.content[0].text, /Dry run/);

      const deleted = await client.callTool({
        name: "immich_delete_album",
        arguments: { id: album.id, confirm: true },
      });
      assert.equal(deleted.isError, undefined, deleted.content?.[0]?.text);
    } finally {
      // Best-effort cleanup in case an assertion above failed.
      await client
        .callTool({ name: "immich_delete_album", arguments: { id: album.id, confirm: true } })
        .catch(() => {});
    }
  });
});
