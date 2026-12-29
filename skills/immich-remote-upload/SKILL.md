---
name: immich-remote-upload
description: "Upload local files from the user's machine to a remote Immich server using immich_upload_authorize and the returned short-lived curl recipe."
license: MIT
compatibility: "Requires an immich-mcp server connected to Immich API 3.x, and a shell with curl on the machine that holds the files."
metadata:
  author: okopok
  version: "1.0"
---

# Remote uploads without exposing the API key

Use this skill when the user wants to upload files from their own computer to an Immich server
while the MCP server runs elsewhere (HTTP transport, container, remote host).

## Workflow

1. Determine the target album: ask for `albumName` (created if no album with that exact name
   exists) or `albumId`. An album is required because uploads go through an album shared link.
2. Call `immich_upload_authorize` with:
   - `albumName` or `albumId`
   - optional `ttlMinutes` (default 60, range 1..1440)
   - optional `allowDownload` (default `false` — upload-only) and `password`.
3. The tool returns JSON with `upload_url`, `share_key`, `album_id`, `expires_at` and a ready
   `curl_recipe`. Run the recipe on the machine that has the files, not on the MCP server:
   - multipart fields: `assetData` (required file), `fileCreatedAt` and `fileModifiedAt` (required
     ISO 8601 timestamps), optional `filename`, `isFavorite`, `deviceAssetId`.
   - repeat the request for every file. A response containing `duplicate` means Immich already has
     the same content (deduplication by content) and is safe to ignore.
4. Verify the result: `immich_get_album_info` for the album, or `immich_search_assets` for the new
   files. Report how many files were uploaded and any failures.
5. If the link expired, call `immich_upload_authorize` again to mint a fresh link.

## Rules

- Do NOT call `immich_upload_asset` with a local file path when the MCP server is remote: the
  server reads its own filesystem, not the user's. `data:` URLs only make sense for tiny files.
- The share key is a short-lived credential scoped to uploads; do not share it publicly. The link
  expires automatically at `expires_at`.
- The Immich API key never leaves the MCP server.
- See `references/curl-examples.md` for ready-to-run commands and a multi-file loop.
