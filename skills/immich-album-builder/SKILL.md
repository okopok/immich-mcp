---
name: immich-album-builder
description: "Create, populate, update and share Immich albums from search criteria or explicit asset ids, with safety checks for destructive steps."
license: MIT
compatibility: "Requires an immich-mcp server connected to Immich API 3.x."
metadata:
  author: okopok
  version: "1.0"
---

# Building and sharing albums

Use this skill when the user wants to create an album, add photos to it, or share it.

## Workflow

1. Clarify the album name and the selection criteria (or the asset IDs the user already has).
2. Gather candidate assets:
   - Criteria -> follow the `immich-photo-search` workflow (`immich_search_smart` or
     `immich_search_assets`).
   - Explicit IDs -> use them as given.
   - Summarise the candidates (count, IDs, dates) and confirm with the user before adding many
     assets.
3. Look for an existing album with the same name using `immich_get_all_albums` with
   `name: "<album name>"` (or by `id`). Reuse it if the user agrees; otherwise create it with
   `immich_create_album` (`albumName`, optional `description`).
4. Add assets with `immich_add_assets_to_album` (`id` = album id, `ids` = asset ids). Chunk very
   large lists if needed and report how many assets were added.
5. Optionally update metadata with `immich_update_album_info` (`albumName`, `description`,
   `albumThumbnailAssetId`) and verify the result with `immich_get_album_info`.
6. Share only when asked: `immich_create_shared_link` with `type: "ALBUM"`, `albumId`,
   `allowUpload`, `allowDownload`, `expiresAt`, `showMetadata` and an optional `password`. Report
   the returned `key`/`slug` and expiry.

## Safety

- `immich_remove_asset_from_album` supports `dryRun: true`: preview first, then call with
  `confirm: true` to execute. It only removes assets from the album; the assets stay in the
  library.
- `immich_delete_album` deletes the album only (assets remain in the library) but still requires
  `confirm: true` under the default safety mode. Preview with `dryRun: true` first.
- Never delete assets as part of album cleanup. If assets really must be deleted, use
  `immich_delete_assets` (moves to trash unless `force: true`) only after explicit approval, and
  preview with `dryRun: true` first.
- Verify the final album with `immich_get_album_info` and report the counts.
