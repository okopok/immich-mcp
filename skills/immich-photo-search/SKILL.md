---
name: immich-photo-search
description: "Find and present photos and videos in Immich using smart search, metadata filters, people, places, dates, tags and OCR text."
license: MIT
compatibility: "Requires an immich-mcp server connected to Immich API 3.x."
metadata:
  author: okopok
  version: "1.0"
---

# Searching the Immich library

Use this skill when the user asks to find, list, count or browse photos or videos in Immich.

## Workflow

1. Pick the search mode that fits the request:
   - Natural-language description ("sunset at the beach", "birthday cake") -> `immich_search_smart`.
   - Structured filters (dates, city/country, people, albums, tags, favourite, type, OCR text) -> `immich_search_assets`.
   - A person by name -> `immich_search_person` first, then `immich_search_assets` with `personIds`.
   - A place by name -> `immich_search_places` or `immich_get_assets_by_city`, then `immich_search_assets` with `city`/`country`.
   - Text visible inside a photo -> `immich_search_assets` with `ocr`.
2. Start with a small page (`size: 20` or `25`) and request `withExif: true` only when metadata is needed. Use `page` to paginate; the response contains `assets.total` and `assets.items`.
3. Present results with asset `id`, type, date/time and any people/city present in the response. Ask the user before acting on results (albums, tags, sharing, deletion).
4. For details about one asset use `immich_get_asset_info` (EXIF, people, albums) or `immich_get_asset_metadata`.
5. `immich_download_asset` saves the original file into the server's download directory and returns the path. Warn that the path is on the server, not on the user's computer.
6. When showing results to the user, link each asset with the public Immich URL announced in the server instructions: `<public-url>/photos/<assetId>`. Never build links from the server's internal `IMMICH_BASE_URL` (e.g. `127.0.0.1` or `localhost`) when the public URL differs — the user's browser may be on another machine.

## Rules

- Search endpoints are read-only in intent but use HTTP POST, so with `IMMICH_MCP_CONFIRM_MODE=all` they may require `confirm: true`.
- Never perform a destructive or mutating action based on search results without explicit user agreement.
- Filter values are exact: `type` is `IMAGE` or `VIDEO`; dates use ISO 8601; `personIds`, `albumIds` and `tagIds` take IDs, not names.
- See `references/search-filters.md` for a filter cheat sheet and argument examples.
