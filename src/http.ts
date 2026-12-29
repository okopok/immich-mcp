import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { AppConfig } from "./config.js";
import { logger } from "./logger.js";
import { createServer } from "./server.js";

function isAuthorized(req: IncomingMessage, config: AppConfig): boolean {
  if (!config.http.authToken) return true;
  const header = req.headers.authorization;
  if (!header) return false;
  const [scheme, token] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" && token === config.http.authToken;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(payload);
}

export interface HttpHandle {
  close(): Promise<void>;
  url: string;
}

export async function startHttpServer(config: AppConfig): Promise<HttpHandle> {
  const { host, port, path } = config.http;

  // Stateless streamable HTTP: the SDK's handler builds a fresh server from the
  // factory for every request and mounts the web-standard MCP endpoint.
  const mcpHandler = createMcpHandler(async () => (await createServer(config)).server);
  const nodeHandler = toNodeHandler(mcpHandler);

  const httpServer = createHttpServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

      if (url.pathname === "/health" || url.pathname === "/healthz") {
        send(res, 200, { status: "ok" });
        return;
      }
      if (url.pathname !== path) {
        send(res, 404, { error: "Not found" });
        return;
      }
      if (!isAuthorized(req, config)) {
        res.setHeader("www-authenticate", "Bearer");
        send(res, 401, { error: "Unauthorized" });
        return;
      }

      await nodeHandler(req, res);
    } catch (error) {
      logger.error("HTTP request failed", error);
      if (!res.headersSent) send(res, 500, { error: "Internal server error" });
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, () => {
      httpServer.off("error", reject);
      resolve();
    });
  });

  const url = `http://${host}:${port}${path}`;
  logger.info(`Streamable HTTP MCP endpoint listening on ${url}`);

  return {
    url,
    close: async () => {
      await mcpHandler.close();
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}
