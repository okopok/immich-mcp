# Immich search filters cheat sheet

## Choosing a tool

| Goal | Tool | Method |
| --- | --- | --- |
| Semantic / natural-language search | `immich_search_smart` | POST /search/smart |
| Structured metadata search | `immich_search_assets` | POST /search/metadata |
| Find a person by name | `immich_search_person` (`name`) | GET /search/person |
| Find a place by name | `immich_search_places` (`name`) | GET /search/places |
| Assets in a city | `immich_get_assets_by_city` | GET /search/cities |
| Random assets | `immich_search_random` | POST /search/random |

## Common fields (`immich_search_smart` / `immich_search_assets`)

| Field | Meaning |
| --- | --- |
| `query` | Natural-language query (`immich_search_smart` only) |
| `ocr` | Text that appears inside the image |
| `takenAfter` / `takenBefore` | Capture date range (ISO 8601) |
| `createdAfter` / `createdBefore` | Upload/creation date range (ISO 8601) |
| `city`, `country`, `state` | Location filters |
| `personIds` | Assets containing any of these person IDs |
| `albumIds` | Assets in any of these albums |
| `tagIds` | Assets with any of these tags |
| `isFavorite` | `true` for favourites only |
| `type` | `IMAGE` or `VIDEO` |
| `isNotInAlbum` | `true` for assets not in any album |
| `withExif` | Include EXIF data in results |
| `withPeople` | Include recognised people (`immich_search_assets`) |
| `page`, `size` | Pagination (page is 1-based) |
| `order`, `orderBy` | Sort direction and field (`immich_search_assets`) |

## Examples

Favourite images taken in 2025:

```json
{ "isFavorite": true, "type": "IMAGE", "takenAfter": "2025-01-01T00:00:00.000Z", "takenBefore": "2026-01-01T00:00:00.000Z", "size": 25 }
```

Natural-language smart search:

```json
{ "query": "sunset at the beach", "size": 20 }
```

Assets of a person (after `immich_search_person` returned an id):

```json
{ "personIds": ["<person-id>"], "size": 25, "withExif": true }
```

Images containing the word "ticket" (OCR):

```json
{ "ocr": "ticket", "type": "IMAGE", "size": 20 }
```

## Interpreting results

- `assets.items[]` entries carry `id`, `type`, `fileCreatedAt`, and often `people`, `exifInfo` and
  `originalFileName`.
- `assets.total` is the total match count; `assets.count` is the returned page size.
- `albums.items[]` may also be populated for album-level matches in `immich_search_assets`.
- To inspect one asset call `immich_get_asset_info` with `{ "id": "<asset-id>" }`.
