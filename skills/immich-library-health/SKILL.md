---
name: immich-library-health
description: "Produce a read-only health report for an Immich server: version, statistics, storage, queues, jobs, integrity reports and duplicates."
license: MIT
compatibility: "Requires an immich-mcp server connected to Immich API 3.x."
metadata:
  author: okopok
  version: "1.0"
---

# Immich library health report

Use this skill when the user asks for a health check, status report or audit of an Immich server.

## Workflow

1. Connectivity and version: `immich_ping_server`, `immich_get_server_version`,
   `immich_get_about_info`.
2. Library overview: `immich_get_server_statistics`, `immich_get_asset_statistics`,
   `immich_get_storage`, plus counts from `immich_get_all_albums` and `immich_get_all_people`.
   The MCP resources `immich://server/about`, `immich://server/statistics` and
   `immich://server/storage` expose the same data.
3. Processing health: `immich_get_queues` for queue counts/status, then `immich_get_queue_jobs`
   (`name`, optional `status`) for failing or stuck jobs. Use `immich_get_queues_legacy` if the
   modern queues tool is unavailable.
4. Admin checks — only call tools that are actually available (they may be hidden by a preset or
   `IMMICH_MCP_TAGS`): `immich_get_integrity_report_summary` and `immich_get_integrity_report`
   (`type`), `immich_get_version_check`.
5. Duplicate overview (read-only): `immich_get_asset_duplicates` — report group counts only; do not
   resolve them in this skill.
6. Summarise concisely: totals, storage usage, any failed/stuck queues or jobs, integrity
   findings and recommended next steps.

## Rules

- This skill is strictly read-only. Do not call any mutating tools.
- If a tool is missing because of the configured preset/gateway/filter, say so and continue with
  the remaining checks.
- See `references/health-checks.md` for the detailed checklist and warning signs.
