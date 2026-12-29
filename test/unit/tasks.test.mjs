import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_TASK_TOOLS, loadConfig } from "../../dist/config.js";
import { closeTasksRuntime, getTasksRuntime, isTaskCapable } from "../../dist/tasks.js";

function baseEnv(overrides = {}) {
  return {
    IMMICH_BASE_URL: "http://localhost:2283",
    IMMICH_API_KEY: "test-key",
    ...overrides,
  };
}

test("tasks are enabled by default with the curated tool list", () => {
  const config = loadConfig(baseEnv());
  assert.equal(config.tasks.enabled, true);
  assert.deepEqual(config.tasks.tools, [...DEFAULT_TASK_TOOLS]);
  assert.ok(config.tasks.tools.includes("immich_create_job"));
  assert.ok(config.tasks.tools.includes("immich_download_archive"));
});

test("IMMICH_MCP_TASKS toggles the extension", () => {
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_TASKS: "0" })).tasks.enabled, false);
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_TASKS: "false" })).tasks.enabled, false);
  assert.equal(loadConfig(baseEnv({ IMMICH_MCP_TASKS: "1" })).tasks.enabled, true);
});

test("IMMICH_MCP_TASKS_TOOLS overrides the task-capable tools", () => {
  const config = loadConfig(baseEnv({ IMMICH_MCP_TASKS_TOOLS: "immich_ping_server, immich_search_assets" }));
  assert.deepEqual(config.tasks.tools, ["immich_ping_server", "immich_search_assets"]);
});

test("getTasksRuntime is a process-wide singleton and can be closed", () => {
  closeTasksRuntime();
  const first = getTasksRuntime();
  const second = getTasksRuntime();
  assert.equal(first, second);
  assert.ok(first.store);
  assert.ok(first.extension);

  closeTasksRuntime();
  const third = getTasksRuntime();
  assert.notEqual(third, first);
  closeTasksRuntime();
});

test("isTaskCapable matches tool names case-insensitively", () => {
  const config = loadConfig(baseEnv({ IMMICH_MCP_TASKS_TOOLS: "immich_Create_Job" }));
  assert.equal(isTaskCapable(config, "immich_create_job"), true);
  assert.equal(isTaskCapable(config, "immich_ping_server"), false);
});
