import type { CallToolResult, ServerContext } from "@modelcontextprotocol/server";
import {
  InMemoryTaskStore,
  TasksExtension,
  declaresTasksExtension,
  type TaskHandle,
} from "@modelcontextprotocol/server/ext/tasks";
import type { AppConfig } from "./config.js";
import { invokeOperation, preflightOperation, type ToolResult } from "./invoke.js";
import { logger } from "./logger.js";
import type { ToolDefinition } from "./tools.js";

/** How long a finished/active task record is retained in memory. */
const TASK_TTL_MS = 60 * 60 * 1000;
/** Suggested client polling interval while a task is working. */
const TASK_POLL_INTERVAL_MS = 1_000;

export interface TasksRuntime {
  store: InMemoryTaskStore;
  extension: TasksExtension;
}

let runtime: TasksRuntime | undefined;

/**
 * Process-wide Tasks runtime. Tasks outlive the request (and, under
 * createMcpHandler, the per-request McpServer instance) that created them, so
 * the store and extension are created once and shared by every server
 * instance in this process.
 */
export function getTasksRuntime(): TasksRuntime {
  if (!runtime) {
    const store = new InMemoryTaskStore();
    runtime = {
      store,
      extension: new TasksExtension(store, {
        defaultTtlMs: TASK_TTL_MS,
        defaultPollIntervalMs: TASK_POLL_INTERVAL_MS,
      }),
    };
  }
  return runtime;
}

/** Clears every task timer and forgets all tasks (shutdown / tests). */
export function closeTasksRuntime(): void {
  runtime?.store.close();
  runtime = undefined;
}

/** True when the tool is configured to run as a background task. */
export function isTaskCapable(config: AppConfig, toolName: string): boolean {
  const wanted = toolName.toLowerCase();
  return config.tasks.tools.some((name) => name.trim().toLowerCase() === wanted);
}

/**
 * Tool invocation entry point: runs the synchronous safety checks first (so
 * dryRun previews and confirm refusals are returned immediately), then either
 * answers with a task handle (client declared `io.modelcontextprotocol/tasks`
 * and the tool is task-capable) or executes synchronously as before.
 */
export async function invokeToolWithTasks(
  tool: ToolDefinition,
  args: Record<string, unknown>,
  config: AppConfig,
  ctx: ServerContext,
): Promise<ToolResult | CallToolResult> {
  const preflight = preflightOperation(tool, args, config);
  if (preflight) return preflight;

  if (!config.tasks.enabled || !isTaskCapable(config, tool.operation.toolName) || !declaresTasksExtension(ctx)) {
    return invokeOperation(tool, args, config);
  }

  const tasks = getTasksRuntime();
  const task = await tasks.extension.create(ctx, { ttlMs: TASK_TTL_MS });
  const handle = tasks.store.handle(task.taskId);
  logger.info(`Task ${task.taskId}: started ${tool.operation.toolName}`);
  void runTask(tool, args, config, handle);
  return task;
}

async function runTask(
  tool: ToolDefinition,
  args: Record<string, unknown>,
  config: AppConfig,
  handle: TaskHandle,
): Promise<void> {
  const name = tool.operation.toolName;
  if (handle.signal.aborted) {
    logger.info(`Task ${handle.taskId}: cancelled before execution (${name})`);
    return;
  }

  try {
    // Progress messages are best-effort; a cancelled task may reject them.
    await handle.status(`Running ${tool.operation.operationId}`).catch(() => {});
    const result = await invokeOperation(tool, args, config);
    if (handle.signal.aborted) {
      logger.info(`Task ${handle.taskId}: cancelled while running (${name})`);
      return;
    }
    await handle.complete(result);
    logger.info(`Task ${handle.taskId}: completed ${name}${result.isError ? " (tool error)" : ""}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.warn(`Task ${handle.taskId}: failed ${name}: ${message}`);
    if (!handle.signal.aborted) {
      await handle
        .complete({ isError: true, content: [{ type: "text", text: `Task failed: ${message}` }] })
        .catch(() => {});
    }
  }
}
