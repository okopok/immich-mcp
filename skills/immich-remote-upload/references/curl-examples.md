# curl recipes for authorized uploads

After calling `immich_upload_authorize`, use the returned `upload_url` and `share_key` on the
machine that holds the files. The URL has the shape:

```text
https://immich.example.com/api/assets?key=<share_key>
```

## Single file

```bash
UPLOAD_URL='https://immich.example.com/api/assets?key=<share_key>'

curl -sS -X POST "$UPLOAD_URL" \
  -F "assetData=@/home/me/Pictures/photo.jpg" \
  -F "fileCreatedAt=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" \
  -F "fileModifiedAt=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" \
  -F "filename=photo.jpg"
```

- `assetData`, `fileCreatedAt` and `fileModifiedAt` are required.
- Optional fields: `filename`, `isFavorite`, `deviceAssetId`, `deviceId`, `duration` (videos).
- To preserve the real capture time from the file, pass its actual ISO timestamp instead of
  `$(date ...)`.

## Several files

```bash
UPLOAD_URL='https://immich.example.com/api/assets?key=<share_key>'

for f in /home/me/Pictures/Trip/*.{jpg,jpeg,png,heic,mp4}; do
  [ -e "$f" ] || continue
  name="$(basename "$f")"
  echo "Uploading $name"
  curl -sS -X POST "$UPLOAD_URL" \
    -F "assetData=@$f" \
    -F "fileCreatedAt=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" \
    -F "fileModifiedAt=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)" \
    -F "filename=$name"
  echo
done
```

## Handling responses

- `status: "created"` (with an asset `id`) — the file was uploaded.
- `status: "duplicate"` — the same content already exists in Immich; safe to ignore.
- HTTP 401/403/404 — the link expired or was revoked; call `immich_upload_authorize` again.
- HTTP 400/413 — check the file size, the required date fields, or Immich's upload limits.

Verify the result with the MCP tools `immich_get_album_info` or `immich_search_assets`.
