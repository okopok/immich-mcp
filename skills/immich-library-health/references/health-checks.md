# Immich health checks

Run these checks in order and keep the skill read-only.

| Area | Tool | What to look for |
| --- | --- | --- |
| Connectivity | `immich_ping_server` | Must return `pong`; otherwise stop and report the server as unreachable. |
| Version | `immich_get_server_version`, `immich_get_about_info` | Version/channel; note outdated versions if `immich_get_version_check` is available. |
| Library totals | `immich_get_server_statistics`, `immich_get_asset_statistics` | Photos, videos, albums, users, usage. |
| Storage | `immich_get_storage` | Free space per storage location; flag low availability or large usage. |
| Queues | `immich_get_queues` | Active/paused queues and waiting counts; flag large backlogs. |
| Jobs | `immich_get_queue_jobs` (`name`, `status`) | Failed jobs (`status: "failed"`); list job names and counts. |
| Legacy queues | `immich_get_queues_legacy` | Use when `immich_get_queues` is missing. |
| Integrity | `immich_get_integrity_report_summary`, `immich_get_integrity_report` (`type`) | Non-zero findings: missing files, checksum mismatches, untracked/offline files. |
| Duplicates | `immich_get_asset_duplicates` | Count of duplicate groups; report only, do not modify. |

## Admin-only tools

`immich_get_integrity_report_summary`, `immich_get_integrity_report` and
`immich_get_version_check` live in admin/maintenance groups. They are hidden when the server uses
`IMMICH_MCP_PRESET=minimal`/`photos`, a restrictive `IMMICH_MCP_TAGS` list, or gateway mode
without enabling those groups. If a tool call fails because the tool is not present, skip it and
note that admin checks were unavailable.

## Reporting template

- Server: `name` / version / channel / reachable: yes/no
- Library: N assets (photos/videos), N albums, N people
- Storage: free/total per mount; warnings
- Queues & jobs: failed jobs, waiting counts; warnings
- Integrity: summary counts per report type (if available)
- Duplicates: N groups (read-only overview)
- Recommended next steps
