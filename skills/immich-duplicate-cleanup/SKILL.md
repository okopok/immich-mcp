---
name: immich-duplicate-cleanup
description: "Review Immich duplicate asset groups and resolve them safely, requiring explicit user approval and confirm: true before deleting anything."
license: MIT
compatibility: "Requires an immich-mcp server connected to Immich API 3.x."
metadata:
  author: okopok
  version: "1.0"
---

# Reviewing and resolving duplicates

Use this skill when the user asks to find or clean up duplicate photos/videos in Immich.

## Workflow

1. List duplicate groups with `immich_get_asset_duplicates`. An empty result means there is
   nothing to resolve.
2. Inspect each group with `immich_get_asset_info` for the members: capture dates, original file
   names, EXIF data, size/resolution (when present), favourite flag and album membership derived
   from the response.
3. Present a per-group summary: number of copies, asset IDs, dates and a recommendation for which
   copy to keep (usually the highest quality or the earliest original; keep favourites).
4. Ask the user which duplicates to remove. Never delete without explicit approval.
5. Resolve after approval:
   - `immich_resolve_duplicates` with `groups` resolves one or more groups (inspect the tool's
     input schema for the exact group shape).
   - `immich_delete_duplicates` with `ids` deletes the listed duplicate assets.
   - `immich_delete_duplicate` dismisses a single duplicate group.
   All of these are destructive and require `confirm: true` under the default safety mode.
6. If assets were moved to the trash, `immich_restore_assets` with `ids` can restore them — but do
   not rely on the trash as a safety net; duplicates deletion tools have no `dryRun` preview.
7. Re-run `immich_get_asset_duplicates` afterwards and report what changed.

## Rules

- Show the concrete IDs before any delete call; count them and confirm they match the approved
  list.
- Do not use `force: true` / permanent-deletion options to "clean faster".
- If the user is unsure, stop after the summary and leave the library untouched.
