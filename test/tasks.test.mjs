import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after, before } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createMockImmich } from "./mock-immich.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serverEntry = join(root, "dist/index.js");

const mock = createMockImmich();
let baseUrl;
let downloadDir;

before(async () => {
  baseUrl = await mock.start();
  downloadDir = await mkdtemp(join(tmpdir(), "immich-mcp-tasks-test-"));
});

after(async () => {
  await mock.stop();
  if (downloadDir) await rm(downloadDir, { recursive: true, force: true });
});

function baseEnv(overrides = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  return Object.assign(
    env,
    {
      IMMICH_BASE_URL: baseUrl,
      IMMICH_API_KEY: "test-api-key",
      IMMICH_MCP_LOG_LEVEL: "error",
      IMMICH_MCP_DOWNLOAD_DIR: downloadDir,
    },
    overrides,
  );
}

async function connectStdio(envOverrides = {}, { tasks = true } = {}) {
  const tasksExtension = new TasksClientExtension();
  const options = {
    versionNegotiation: { mode: "auto" },
    ...(tasks ? { extensions: [tasksExtension] } : {}),
  };
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    env: baseEnv(envOverrides),
    stderr: "pipe",
  });
  const client = new Client({ name: "immich-mcp-tasks-test", version: "1.0.0" }, options);
  await client.connect(transport);
  return { client, tasks: tasksExtension };
}

function waitForTask(tasks, taskId) {
  return tasks.waitFor(taskId, { pollIntervalMs: 20 });
}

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

test("advertises the tasks extension and runs task-capable tools as tasks", async () => {
  const { client, tasks } = await connectStdio();
  try {
    const capabilities = client.getServerCapabilities();
    assert.ok(capabilities?.extensions?.["io.modelcontextprotocol/tasks"]);
    assert.ok(capabilities?.extensions?.["io.modelcontextprotocol/skills"]);

    mock.requests.length = 0;
    const started = await tasks.callTool({
      name: "immich_create_job",
      arguments: { name: "person-cleanup" },
    });
    assert.equal(started.kind, "task");
    assert.ok(started.task.taskId);

    const done = await waitForTask(tasks, started.task.taskId);
    assert.equal(done.status, "completed");
    assert.equal(done.result.isError, undefined);
    assert.match(done.result.content[0].text, /job-1/);

    const job = mock.requests.find((request) => request.method === "POST" && request.url === "/api/jobs");
    assert.ok(job, "expected POST /api/jobs");
    assert.deepEqual(job.body, { name: "person-cleanup" });

    const snapshot = await tasks.get(started.task.taskId);
    assert.equal(snapshot.status, "completed");
  } finally {
    await client.close();
  }
});

test("falls back to synchronous results when the client does not declare tasks", async () => {
  const { client } = await connectStdio({}, { tasks: false });
  try {
    mock.requests.length = 0;
    const result = await client.callTool({ name: "immich_create_job", arguments: { name: "person-cleanup" } });
    assert.equal(result.isError, undefined);
    assert.match(result.content[0].text, /job-1/);
    assert.ok(mock.requests.some((request) => request.method === "POST" && request.url === "/api/jobs"));
  } finally {
    await client.close();
  }
});

test("safety preflight stays synchronous for task-capable tools", async () => {
  const { client, tasks } = await connectStdio();
  try {
    mock.requests.length = 0;
    const refused = await tasks.callTool({
      name: "immich_untag_assets",
      arguments: { id: "tag-1", ids: ["asset-1"] },
    });
    assert.equal(refused.kind, "result");
    assert.equal(refused.result.isError, true);
    assert.match(refused.result.content[0].text, /confirm: true/);
    assert.ok(!mock.requests.some((request) => request.method === "DELETE"));

    const started = await tasks.callTool({
      name: "immich_untag_assets",
      arguments: { id: "tag-1", ids: ["asset-1"], confirm: true },
    });
    assert.equal(started.kind, "task");
    const done = await waitForTask(tasks, started.task.taskId);
    assert.equal(done.status, "completed");

    const del = mock.requests.find((request) => request.method === "DELETE" && request.url === "/api/tags/tag-1/assets");
    assert.ok(del, "expected DELETE /api/tags/tag-1/assets");
    assert.deepEqual(del.body, { ids: ["asset-1"] });
  } finally {
    await client.close();
  }
});

test("supports cooperative cancellation of a running task", async () => {
  const { client, tasks } = await connectStdio();
  try {
    const started = await tasks.callTool({ name: "immich_create_job", arguments: { name: "backup-database" } });
    assert.equal(started.kind, "task");

    await tasks.cancel(started.task.taskId);
    const done = await waitForTask(tasks, started.task.taskId);
    assert.equal(done.status, "cancelled");

    // The in-flight request still finishes in the background, but the task stays cancelled.
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
    const snapshot = await tasks.get(started.task.taskId);
    assert.equal(snapshot.status, "cancelled");
  } finally {
    await client.close();
  }
});

test("IMMICH_MCP_TASKS=0 disables the tasks extension", async () => {
  const { client, tasks } = await connectStdio({ IMMICH_MCP_TASKS: "0" });
  try {
    const capabilities = client.getServerCapabilities();
    assert.equal(capabilities?.extensions?.["io.modelcontextprotocol/tasks"], undefined);

    const outcome = await tasks.callTool({
      name: "immich_create_job",
      arguments: { name: "person-cleanup" },
    });
    assert.equal(outcome.kind, "result");
    assert.equal(outcome.result.isError, undefined);
    assert.match(outcome.result.content[0].text, /job-1/);
  } finally {
    await client.close();
  }
});

test("IMMICH_MCP_TASKS_TOOLS restricts which tools become tasks", async () => {
  const { client, tasks } = await connectStdio({ IMMICH_MCP_TASKS_TOOLS: "immich_ping_server" });
  try {
    const ping = await tasks.callTool({ name: "immich_ping_server", arguments: {} });
    assert.equal(ping.kind, "task");
    const done = await waitForTask(tasks, ping.task.taskId);
    assert.equal(done.status, "completed");
    assert.deepEqual(JSON.parse(done.result.content[0].text), { res: "pong" });

    const job = await tasks.callTool({ name: "immich_create_job", arguments: { name: "person-cleanup" } });
    assert.equal(job.kind, "result");
    assert.match(job.result.content[0].text, /job-1/);
  } finally {
    await client.close();
  }
});

test("runs tasks over stateless HTTP", async () => {
  const port = await freePort();
  const child = spawn(process.execPath, [serverEntry], {
    env: baseEnv({
      IMMICH_MCP_TRANSPORT: "http",
      IMMICH_MCP_HTTP_HOST: "127.0.0.1",
      IMMICH_MCP_HTTP_PORT: String(port),
      IMMICH_MCP_HTTP_PATH: "/mcp",
      IMMICH_MCP_HTTP_AUTH_TOKEN: "secret-token",
    }),
    stdio: ["ignore", "ignore", "pipe"],
  });
  child.stderr.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));

  const tasksExtension = new TasksClientExtension();
  const client = new Client(
    { name: "immich-mcp-tasks-http-test", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" }, extensions: [tasksExtension] },
  );
  try {
    await waitForHealth(`http://127.0.0.1:${port}/health`);
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { Authorization: "Bearer secret-token" } },
    });
    await client.connect(transport);

    const capabilities = client.getServerCapabilities();
    assert.ok(capabilities?.extensions?.["io.modelcontextprotocol/tasks"]);

    const started = await tasksExtension.callTool({
      name: "immich_create_job",
      arguments: { name: "person-cleanup" },
    });
    assert.equal(started.kind, "task");
    const done = await waitForTask(tasksExtension, started.task.taskId);
    assert.equal(done.status, "completed");
    assert.match(done.result.content[0].text, /job-1/);
  } finally {
    await client.close().catch(() => {});
    child.kill("SIGTERM");
  }
});
