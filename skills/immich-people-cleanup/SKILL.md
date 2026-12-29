---
name: immich-people-cleanup
description: "Review Immich face clusters: list people, find duplicates, rename, merge and clean up with explicit confirmation before mutating."
license: MIT
compatibility: "Requires an immich-mcp server connected to Immich API 3.x."
metadata:
  author: okopok
  version: "1.0"
---

# Cleaning up people (face clusters)

Use this skill when the user asks to fix, rename, merge or review people recognised in Immich.

## Workflow

1. Inventory: call `immich_get_all_people` (`page`, `size`, `withHidden`) and
   `immich_get_person_statistics` for counts. For a known person use `immich_get_person` with `id`.
2. Look for duplicates: compare names and stats, and use `immich_search_person` (`name`) to find
   candidates. Inspect each candidate with `immich_get_person` before proposing a merge.
3. To inspect a person's photos, use `immich_search_assets` with `personIds: ["<person-id>"]`.
4. Rename or annotate with `immich_update_person` (`id` plus `name`, `birthDate`, `isFavorite`,
   `isHidden`, `color`). Batch updates can use `immich_update_people` with `people`.
5. Merging duplicates with `immich_merge_people` is irreversible from the MCP tools. Show the
   proposed merge (names, IDs, asset counts) and get explicit user approval before calling it with
   `confirm: true`; afterwards verify with `immich_get_person`.
6. Deleting a person (`immich_delete_person`, `immich_delete_people`) removes the person/face
   cluster but not the photos. Prefer hiding (`isHidden: true`) when unsure; deletion still
   requires explicit approval and `confirm: true`.

## Rules

- Always confirm destructive or irreversible operations and state exactly what will happen.
- Report the before/after state (IDs, names, counts) for every change.
- Do not guess which of two people should survive a merge — ask the user.
