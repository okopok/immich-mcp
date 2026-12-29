import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AppConfig } from "./config.js";
import { logger } from "./logger.js";

export type CallOperation = (operationId: string, args?: Record<string, unknown>) => Promise<unknown>;

interface AlbumLike {
  id?: unknown;
  albumName?: unknown;
}

interface SharedLinkLike {
  key?: unknown;
  expiresAt?: unknown;
}

function textResult(text: string, isError = false): { content: Array<{ type: "text"; text: string }>; isError?: boolean } {
  return isError ? { isError: true, content: [{ type: "text", text }] } : { content: [{ type: "text", text }] };
}

function albumList(result: unknown): AlbumLike[] {
  if (Array.isArray(result)) return result as AlbumLike[];
  if (result && typeof result === "object" && Array.isArray((result as { albums?: unknown }).albums)) {
    return (result as { albums: AlbumLike[] }).albums;
  }
  return [];
}

function uploadRecipe(uploadUrl: string, expiresAt: string): string {
  return [
    `curl -X POST '${uploadUrl}' \\`,
    `  -F "assetData=@/path/to/photo.jpg" \\`,
    `  -F "fileCreatedAt=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" \\`,
    `  -F "fileModifiedAt=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" \\`,
    `  -F "filename=photo.jpg"`,
    "",
    `# Repeat for each file. The link expires at ${expiresAt}.`,
  ].join("\n");
}

/**
 * Registers the built-in `immich_upload_authorize` tool.
 *
 * The MCP server may run remotely where it cannot read the client's disk.
 * This tool creates (or reuses) an album, mints a short-lived upload-enabled
 * shared link, and returns a ready-to-run `curl` recipe so the client can POST
 * local files straight to Immich. The Immich API key stays on the MCP server.
 */
export function registerUploadAuthorizeTool(server: McpServer, config: AppConfig, callOperation: CallOperation): void {
  server.registerTool(
    "immich_upload_authorize",
    {
      title: "Authorize direct uploads to an album",
      description: [
        "Mint a short-lived, upload-only shared-link URL for an Immich album so a remote MCP client can upload local files directly to Immich (e.g. with curl) without exposing the Immich API key.",
        "Reuses an album with the exact `albumName` if it exists, otherwise creates it. Returns the share key, upload URL, expiry and a ready-to-run curl recipe.",
        "Multipart fields: assetData (required), fileCreatedAt (required), fileModifiedAt (required), plus optional filename/isFavorite/deviceAssetId. Immich deduplicates uploads by content, so retries are safe.",
      ].join(" "),
      inputSchema: z.object({
        albumName: z
          .string()
          .optional()
          .describe("Album name to upload into. Reused if an album with this exact name exists, otherwise created."),
        albumId: z
          .string()
          .optional()
          .describe("Existing album id (UUID). Takes precedence over albumName."),
        ttlMinutes: z
          .number()
          .int()
          .min(1)
          .max(1440)
          .optional()
          .describe("How long the upload link stays valid, in minutes (default 60, max 1440)."),
        allowDownload: z
          .boolean()
          .optional()
          .describe("Allow downloads through the link (default false, upload-only)."),
        password: z.string().optional().describe("Optional password for the shared link."),
      }),
      annotations: {
        title: "Authorize direct uploads to an album",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      const albumNameArg = typeof args.albumName === "string" ? args.albumName.trim() : "";
      const albumIdArg = typeof args.albumId === "string" ? args.albumId.trim() : "";
      if (!albumNameArg && !albumIdArg) {
        return textResult("Provide `albumName` (existing or new album) or `albumId` to authorize uploads.", true);
      }

      const ttlRaw = typeof args.ttlMinutes === "number" ? args.ttlMinutes : 60;
      const ttlMinutes = Math.min(1440, Math.max(1, Math.trunc(ttlRaw)));
      const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();

      try {
        let albumId = albumIdArg;
        let albumName = albumNameArg || undefined;

        if (!albumId) {
          const existing = albumList(await callOperation("getAllAlbums", { name: albumName }));
          const match = existing.find((album) => album.albumName === albumName);
          if (match && typeof match.id === "string") {
            albumId = match.id;
          } else {
            const created = (await callOperation("createAlbum", { createAlbumDto: { albumName } })) as AlbumLike;
            if (!created || typeof created.id !== "string") {
              throw new Error("Immich did not return an album id when creating the album");
            }
            albumId = created.id;
            if (typeof created.albumName === "string") albumName = created.albumName;
          }
        } else if (!albumName) {
          try {
            const info = (await callOperation("getAlbumInfo", { id: albumId })) as AlbumLike;
            if (info && typeof info.albumName === "string") albumName = info.albumName;
          } catch {
            // Album lookup is informational only; the id is enough to create the link.
          }
        }

        const link = (await callOperation("createSharedLink", {
          sharedLinkCreateDto: {
            type: "ALBUM",
            albumId,
            allowUpload: true,
            allowDownload: args.allowDownload === true,
            showMetadata: false,
            expiresAt,
            ...(typeof args.password === "string" && args.password.length > 0 ? { password: args.password } : {}),
          },
        })) as SharedLinkLike;

        const shareKey = typeof link?.key === "string" ? link.key : "";
        if (!shareKey) {
          throw new Error("Immich did not return a shared-link key");
        }
        const linkExpiresAt = typeof link.expiresAt === "string" ? link.expiresAt : expiresAt;
        const uploadUrl = `${config.publicUrls.api}/assets?key=${encodeURIComponent(shareKey)}`;

        const payload = {
          ok: true,
          album_id: albumId,
          album_name: albumName ?? null,
          share_key: shareKey,
          upload_url: uploadUrl,
          expires_at: linkExpiresAt,
          curl_recipe: uploadRecipe(uploadUrl, linkExpiresAt),
          notes: [
            "Upload-only by default; the link expires automatically.",
            "The Immich API key never leaves this MCP server.",
            "POST each file as multipart/form-data to upload_url with assetData, fileCreatedAt and fileModifiedAt (optional filename, isFavorite, deviceAssetId).",
            "Immich deduplicates by content, so re-running the recipe is safe.",
            "Call immich_upload_authorize again to mint a fresh link after it expires.",
          ],
        };
        logger.debug("Authorized upload", { albumId, expiresAt: linkExpiresAt });
        return textResult(JSON.stringify(payload, null, 2));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return textResult(`immich_upload_authorize failed: ${message}`, true);
      }
    },
  );
}
