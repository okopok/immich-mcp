# immich-mcp

[English](README.md) · **Русский**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

Свободный сервер с открытым исходным кодом [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) для управления инсталляцией [Immich](https://immich.app).

Он публикует **все операции официального API Immich** (276 сгенерированных инструментов из
OpenAPI-спецификации плюс встроенные вспомогательные инструменты, такие как
`immich_upload_authorize`, а в gateway-режиме — `immich_tools_search` / `immich_tools_list` /
`immich_tools_enable`) для
любого MCP-клиента: Claude Desktop, Claude Code, Cursor, Windsurf, OpenCode или MCP Inspector.
Рантайм построен на официальном [`@immich/sdk`](https://www.npmjs.com/package/@immich/sdk),
поэтому запросы типизированы и генерируются из того же источника, что и веб-клиент Immich.

> **Примечание:** проект честно *вайбкоден* :-) — собран с активным использованием ИИ, для личных
> нужд. Он не связан с командой Immich. Прочитайте раздел [«Безопасность»](#безопасность) и
> используйте на свой страх и риск (сервер умеет изменять и удалять данные).

## Возможности

- **Полное покрытие** — 276 сгенерированных инструментов в 41 группе API (Assets, Albums, People,
  Tags, Search, Memories, Shared links, Users, Jobs, Libraries, Trash, Stacks, Faces, Activities,
  Duplicates, Sessions, API keys, Queues, Backups, admin config и т.д.) плюс встроенные
  инструменты (`immich_upload_authorize`, а в gateway-режиме — мета-инструменты
  `immich_tools_search` / `immich_tools_list` / `immich_tools_enable`).
- **«Расплющенные» тела запросов** — поля DTO вынесены в аргументы инструмента, поэтому LLM не
  нужно вкладывать всё в объект `body`.
- **Загрузка и скачивание файлов** — multipart-загрузка принимает путь к локальному файлу (или
  data URL); бинарные ответы сохраняются в каталог загрузок, а их путь возвращается. Для удалённых
  HTTP-клиентов `immich_upload_authorize` возвращает краткосрочную ссылку для загрузки и рецепт
  `curl`.
- **Два транспорта** — `stdio` (локальные клиенты) и streamable `http` (удалённый/хостинг), либо оба.
- **Фильтрация и безопасность** — пресеты набора инструментов, списки разрешённых/запрещённых
  групп и инструментов, режим «только чтение», подтверждение для разрушающих/всех изменений и
  превью `dryRun`.
- **Gateway-режим (ленивая загрузка инструментов)** — изначально открываются только
  `immich_tools_search` / `immich_tools_list` / `immich_tools_enable`, а инструменты включаются по
  мере необходимости, чтобы экономить контекст клиента.
- **Ресурсы и промпты** — метаданные сервера/пользователя/библиотеки как MCP-ресурсы плюс готовые
  промпты.
- **Skills over MCP (SEP-2640)** — использует официальное расширение
  `io.modelcontextprotocol/skills` из MCP SDK для отдачи 6 встроенных Agent Skills (поиск, альбомы,
  люди, дубликаты, здоровье библиотеки, удалённая загрузка) через `skills/list`, `skills/get`,
  `resources/directory/read` и `resources/read`.
- **Задачи (фоновые задания)** — реализует экспериментальное расширение MCP Tasks
  (`io.modelcontextprotocol/tasks`, SEP/Beta) через `TasksExtension` + `InMemoryTaskStore` из SDK:
  долгие операции Immich возвращают дескриптор задачи и выполняются в фоне, если клиент объявил
  расширение, с кооперативной отменой и синхронным откатом для всех остальных клиентов.
- **Автогенерация и привязка к версии** — генератор превращает OpenAPI-спеку в манифест инструментов
  и сверяет выведенные имена параметров SDK с `@immich/sdk` во время сборки.

## Требования

- Node.js **20+** (требуется пакетами MCP TypeScript SDK v2).
- Runtime-зависимости: MCP TypeScript SDK v2 (`@modelcontextprotocol/server` ^2.6.0,
  `@modelcontextprotocol/node` ^2.1.3; `@modelcontextprotocol/client` ^2.6.0 в тестах) и
  `zod` ^4.2.0.
- **API-ключ** Immich (Account Settings → API Keys) или access-токен.

## Установка

```bash
git clone <this-repo> immich-mcp
cd immich-mcp
npm install
npm run build
```

## Конфигурация

Вся конфигурация задаётся переменными окружения:

| Переменная | Обязательна | По умолчанию | Описание |
| --- | --- | --- | --- |
| `IMMICH_BASE_URL` | да | — | Базовый URL API Immich, например `http://localhost:2283/api`. `/api` добавляется автоматически, если его нет. |
| `IMMICH_PUBLIC_URL` | нет | `IMMICH_BASE_URL` | Базовый URL Immich, доступный пользователям/клиентам, например `http://192.168.1.94:2283`. Используется для ссылок пользователю (страница ассета `<url>/photos/<assetId>`, объявляется в `instructions` сервера) и для `upload_url`/`curl_recipe` из `immich_upload_authorize`. `/api` добавляется автоматически, если его нет; сами запросы к API идут через `IMMICH_BASE_URL`. |
| `IMMICH_API_KEY` | одно из | — | API-ключ Immich. |
| `IMMICH_ACCESS_TOKEN` | одно из | — | Bearer access-токен (используется, если не задан API-ключ). |
| `IMMICH_HEADERS` | нет | `{}` | Дополнительные JSON-заголовки, отправляемые с каждым запросом. |
| `IMMICH_MCP_TRANSPORT` | нет | `stdio` | `stdio`, `http` или `both`. |
| `IMMICH_MCP_HTTP_HOST` | нет | `127.0.0.1` | Хост для HTTP (в Docker — `0.0.0.0`). |
| `IMMICH_MCP_HTTP_PORT` | нет | `3000` | HTTP-порт. |
| `IMMICH_MCP_HTTP_PATH` | нет | `/mcp` | Путь HTTP-эндпоинта. |
| `IMMICH_MCP_HTTP_AUTH_TOKEN` | нет | — | Если задан, HTTP-запросы должны присылать `Authorization: Bearer <token>`. |
| `IMMICH_MCP_DOWNLOAD_DIR` | нет | `./downloads` | Куда сохраняются скачанные/бинарные файлы. |
| `IMMICH_MCP_MAX_RESULT_CHARS` | нет | `200000` | Обрезка больших результатов инструментов. |
| `IMMICH_MCP_TAGS` | нет | — | Белый список групп через запятую (например `Assets,Albums,Search`). Перекрывает `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_EXCLUDE_TAGS` | нет | — | Чёрный список групп через запятую. Перекрывает `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_TOOLS` | нет | — | Белый список инструментов через запятую. Перекрывает `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_EXCLUDE_TOOLS` | нет | — | Чёрный список инструментов через запятую. Перекрывает `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_READONLY` | нет | `0` | `1` — открыть только операции `GET`. Перекрывает `IMMICH_MCP_PRESET`. |
| `IMMICH_MCP_PRESET` | нет | — | Пресет набора инструментов: `minimal`, `photos`, `readonly` или `admin`. Явные переменные фильтрации выше перекрывают пресет. |
| `IMMICH_MCP_CONFIRM_MODE` | нет | `destructive` | Гейт подтверждения изменений: `none` (не спрашивать), `destructive` (HTTP `DELETE`, а также `emptyQueue`/`emptyTrash` требуют `confirm: true`), `all` (каждая не-`GET` операция требует `confirm: true`). Отклонённый вызов возвращает MCP-ошибку с `isError: true` и просьбой повторить вызов с `confirm: true`. |
| `IMMICH_MCP_TOOL_MODE` | нет | `static` | `static` — сразу открыть все сгенерированные инструменты; `gateway` — открыть только `immich_tools_search` / `immich_tools_list` / `immich_tools_enable` и включать инструменты по запросу. |
| `IMMICH_MCP_SKILLS` | нет | `1` | `0`/`false` полностью отключает расширение Skills over MCP (без объявления capability, методов `skills/*` и ресурсов `skill://`). |
| `IMMICH_MCP_SKILLS_DIR` | нет | встроенный `skills/` | Каталог с папками навыков (`SKILL.md` и дополнительные файлы). Читается один раз при старте через расширение Skills из SDK; невалидные навыки пропускаются с предупреждением в логе. |
| `IMMICH_MCP_TASKS` | нет | `1` | `0`/`false` полностью отключает расширение MCP Tasks (без объявления capability и дескрипторов задач; все инструменты выполняются синхронно). |
| `IMMICH_MCP_TASKS_TOOLS` | нет | курируемый список из 10 инструментов | Список сгенерированных инструментов через запятую, которые становятся фоновыми задачами, когда клиент объявил расширение Tasks. Перекрывает список по умолчанию; встроенный `immich_upload_authorize` и gateway-мета-инструменты не поддерживают задачи. |
| `IMMICH_MCP_LOG_LEVEL` | нет | `info` | `debug`, `info`, `warn`, `error` (логи идут в stderr). |

Шаблон для копирования — в [`.env.example`](.env.example).

## Использование

### stdio (Claude Desktop / Cursor / Windsurf)

Добавьте запись в конфигурацию MCP-клиента, например в `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "immich": {
      "command": "node",
      "args": ["/absolute/path/to/immich-mcp/dist/index.js"],
      "env": {
        "IMMICH_BASE_URL": "http://localhost:2283/api",
        "IMMICH_API_KEY": "your-api-key"
      }
    }
  }
}
```

### OpenCode

OpenCode (V2) настраивает MCP-серверы в секции `mcp.servers`. Секреты лучше подставлять через
`{env:NAME}`, чтобы они не хранились в файле конфигурации.

Готовый файл для копирования — [`examples/opencode.jsonc`](examples/opencode.jsonc).

**Локальный сервер (stdio)** — добавьте в `opencode.jsonc` в проекте либо в глобальный
`~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "immich": {
        "type": "local",
        "command": ["node", "/absolute/path/to/immich-mcp/dist/index.js"],
        "environment": {
          "IMMICH_BASE_URL": "http://localhost:2283/api",
          "IMMICH_API_KEY": "{env:IMMICH_API_KEY}"
        }
      }
    }
  }
}
```

**Удалённый сервер (streamable HTTP)** — сначала запустите этот сервер с
`IMMICH_MCP_TRANSPORT=http` и токеном авторизации (см. [Streamable HTTP](#streamable-http)), затем
укажите его в OpenCode:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "immich": {
        "type": "remote",
        "url": "http://127.0.0.1:3000/mcp",
        "oauth": false,
        "headers": {
          "Authorization": "Bearer {env:IMMICH_MCP_HTTP_AUTH_TOKEN}"
        }
      }
    }
  }
}
```

**Добавление через CLI** вместо ручного редактирования JSON:

```sh
# глобально (во всех проектах) или без --global — только для текущего проекта
opencode mcp add immich --global -- node /absolute/path/to/immich-mcp/dist/index.js
opencode mcp add immich --url http://127.0.0.1:3000/mcp   # удалённый

opencode mcp list        # показать состояние подключения
```

Затем откройте панель MCP командой `/mcps`, чтобы подключить или проверить сервер.

Несколько замечаний по OpenCode:

- OpenCode называет инструменты `<server>_<tool>`. С именем сервера `immich` инструмент
  `immich_search_assets` будет виден как `immich_immich_search_assets`; в режиме Code Mode (по
  умолчанию) вызов выглядит как `tools.immich.immich_search_assets(...)`. Установите
  `"codemode": false`, чтобы использовать «нативные» имена инструментов.
- Immich даёт **276 сгенерированных инструментов (~300 КиБ схем)** плюс встроенные инструменты,
  что заметно расходует контекст модели. Имеет смысл сузить набор с помощью пресета или
  gateway-режима, добавив в `environment`:
  `"IMMICH_MCP_PRESET": "photos"`, `"IMMICH_MCP_PRESET": "minimal"`, `"IMMICH_MCP_TOOL_MODE": "gateway"`,
  `"IMMICH_MCP_TAGS": "Assets,Albums,People,Search,Memories"` или `"IMMICH_MCP_READONLY": "1"`.
- `"disabled": true` оставляет сервер в конфиге, но не подключает его.
- Таймауты настраиваются в `mcp.timeout` (например, `"execution"` для длинных загрузок/скачиваний).

### Streamable HTTP

```bash
IMMICH_BASE_URL=http://localhost:2283/api \
IMMICH_API_KEY=your-api-key \
IMMICH_MCP_TRANSPORT=http \
IMMICH_MCP_HTTP_AUTH_TOKEN=secret \
node dist/index.js
# MCP-эндпоинт: http://127.0.0.1:3000/mcp   (health: /health)
```

Укажите в MCP-клиенте с поддержкой HTTP адрес `http://127.0.0.1:3000/mcp`.

### Пресеты набора инструментов

Задайте `IMMICH_MCP_PRESET`, чтобы сузить набор инструментов без ручного перечисления групп:

| Пресет | Что открывает |
| --- | --- |
| `minimal` | Группы Assets, Albums, Search, People. |
| `photos` | Группы Assets, Albums, Search, People, Tags, Memories, Shared links, Activities, Stacks, Timeline, Trash, Download, Map, Views. |
| `readonly` | Операции только чтения (`GET`/`HEAD`) во всех группах. |
| `admin` | Группы Users (admin), Maintenance (admin), Config (admin), Authentication (admin), Database Backups (admin), Jobs, Queues, Libraries, Server, System config, System metadata, Sync, API keys, Sessions, Users, Trash. |

Явные переменные фильтрации (`IMMICH_MCP_TAGS`, `IMMICH_MCP_EXCLUDE_TAGS`, `IMMICH_MCP_TOOLS`,
`IMMICH_MCP_EXCLUDE_TOOLS`, `IMMICH_MCP_READONLY`) перекрывают пресет.

### Gateway-режим (ленивая загрузка инструментов)

С `IMMICH_MCP_TOOL_MODE=gateway` сервер изначально открывает только три мета-инструмента вместо
всех сгенерированных инструментов (плюс встроенные инструменты, ресурсы и промпты):

- `immich_tools_search` — ищет доступные инструменты по ключевым словам (`query`, обязательный)
  в имени инструмента, operation id, summary, теге, path и описании; необязательный `tag`
  ограничивает поиск одной группой, а `limit` (по умолчанию 20, максимум 100) — числом
  результатов.
- `immich_tools_list` — возвращает группы и количество инструментов либо инструменты одной группы,
  если передан `tag`.
- `immich_tools_enable` — включает подходящие инструменты через `tags?: string[]`,
  `tools?: string[]` и/или `all?: boolean`. Он отправляет MCP-уведомление
  `notifications/tools/list_changed`, чтобы клиенты обновили `tools/list`.

> **Примечание:** HTTP-транспорт не хранит состояние (stateless), поэтому в HTTP-режиме набор
> включённых инструментов общий для всего процесса — его видят все клиенты этого сервера.

### Безопасность изменений (`confirm` / `dryRun`)

`IMMICH_MCP_CONFIRM_MODE` управляет гейтом подтверждения при вызове инструментов (по умолчанию
`destructive`):

- `none` — подтверждение не требуется.
- `destructive` — разрушающие операции (HTTP `DELETE`, а также `emptyQueue`/`emptyTrash`) не
  выполняются, пока в вызове не указано `confirm: true`.
- `all` — каждая изменяющая данные (не-`GET`) операция требует `confirm: true`.

Отклонённые вызовы возвращают MCP-ошибку инструмента (`isError: true`) с просьбой к модели
повторить вызов с `confirm: true`.

Четыре инструмента — `immich_delete_assets`, `immich_delete_album`, `immich_remove_asset_from_album`
и `immich_delete_tag` — также принимают `dryRun: true`. С `dryRun: true` сервер возвращает превью
того, что будет затронуто, не обращаясь к Immich; `dryRun` не требует `confirm`.

### Удалённая загрузка (HTTP)

`immich_upload_authorize` — встроенный инструмент, который регистрируется и в `static`, и в
`gateway` режимах. В read-only режиме (`IMMICH_MCP_READONLY=1` / `IMMICH_MCP_PRESET=readonly`) он
скрыт, так как создаёт альбом и общую ссылку. Он принимает `albumName?`, `albumId?`, `ttlMinutes?`
(по умолчанию `60`, диапазон `1..1440`), `allowDownload?` (по умолчанию `false`) и `password?`. Инструмент находит
существующий альбом по точному имени или создаёт новый (либо использует `albumId`), создаёт
краткосрочную общую ссылку с `allowUpload: true` и сроком действия и возвращает JSON
`{ album_id, album_name, share_key, upload_url, expires_at, curl_recipe, notes }`. После этого
MCP-клиент (запущенный на машине пользователя) сам загружает локальные файлы напрямую в Immich по
возвращённому `curl_recipe` (multipart-поля: `assetData`, `fileCreatedAt`, `fileModifiedAt`), так
что API-ключ Immich не покидает MCP-сервер, а серверу не нужен доступ к диску клиента.
Существующая загрузка через `data:` URL по HTTP по-прежнему работает для небольших файлов.

```json
{
  "name": "immich_upload_authorize",
  "arguments": { "albumName": "Holiday 2026", "ttlMinutes": 30 }
}
```

Краткая структура ответа: JSON с share key, сроком действия и готовой командой `curl`, которая
отправляет каждый локальный файл на `upload_url` с multipart-полями выше. `upload_url` и
`curl_recipe` строятся из `IMMICH_PUBLIC_URL` (иначе из `IMMICH_BASE_URL`), чтобы удалённые клиенты
получали доступный хост, а не `127.0.0.1`. `instructions` сервера также объявляют формат ссылки
на страницу ассета `<IMMICH_PUBLIC_URL>/photos/<assetId>`, а скил `immich-photo-search` велит
модели использовать именно его.

### Skills over MCP (SEP-2640)

Сервер реализует официальное расширение MCP **Skills over MCP**
([`io.modelcontextprotocol/skills`](https://github.com/modelcontextprotocol/ext-skills), SEP-2640,
стадия Beta; см.
[обзор](https://modelcontextprotocol.io/extensions/skills/overview)) с помощью встроенного
расширения Skills из MCP TypeScript SDK: `loadSkills(dir, { onWarning })` из
`@modelcontextprotocol/server/ext/skills/node` возвращает `SkillCatalog`, который передаётся в
`new McpServer(info, { extensions: [skillsCatalog] })`. Навыки — это статические Agent Skills,
загружаемые из каталога при старте сервера (без горячей перезагрузки), по умолчанию из
встроенного каталога `skills/`; каталог загружается один раз на директорию и кэшируется. SDK
валидирует каждый навык и пропускает невалидные через callback `onWarning` (пишется в stderr), а
также вычисляет манифесты с SHA-256 дайджестами и размерами в байтах.

**Согласование.** SDK объявляет в ответе `initialize` capability `resources` и
`capabilities.extensions["io.modelcontextprotocol/skills"] = { "directoryRead": true }`, а поле
`instructions` упоминает, что навыки доступны (`skills/list`, `skills/get`, `resources/read`),
поэтому хосты без расширения всё равно могут читать ресурсы `skill://` как обычные ресурсы. Обе
точки входа SDK v2 поддерживают как legacy-клиентов `2025-11-25` (они видят
`capabilities.extensions` в результате `initialize`), так и современных клиентов `2026-07-28`
(согласуют через `server/discover` и получают поля `resultType` / `ttlMs` / `cacheScope` от SDK).

**Методы.**

| Метод | Параметры | Результат |
| --- | --- | --- |
| `skills/list` | `{}` или `{ "cursor": "<opaque>" }` | `{ "skills": [ ... ], "nextCursor"?: "<opaque>" }` — пагинация средствами SDK (размер страницы по умолчанию 100). |
| `skills/get` | `{ "uri": "skill://<name>/SKILL.md" }` | `{ "skill": <entry> }`; работает, даже если навык не был в списке. |
| `resources/directory/read` | `{ "uri": "skill://<name>" }` (без завершающего слэша) или URI подкаталога, плюс опциональный `cursor` | `{ "resources": [ { "uri", "name", "mimeType", "size"? } ], "nextCursor"?: "<opaque>" }`; только прямые дочерние элементы, пагинация средствами SDK (размер страницы по умолчанию 100); у подкаталогов `mimeType: "inode/directory"`. |
| `resources/read` | `{ "uri": "skill://<name>/SKILL.md" }` или URI вспомогательного файла | Стандартное содержимое MCP-ресурса (например, `mimeType: "text/markdown"`). |

Все эти методы и манифесты обслуживает SDK. Запись навыка имеет вид
`{ "uri": "skill://<name>/SKILL.md", "frontmatter": { ...дословный YAML frontmatter... }, "resources": [ { "uri": "...", "digest": "sha256:<64 lowercase hex>", "size": <bytes> } ] }`.
Манифест включает `SKILL.md` и все вспомогательные файлы с SHA-256 дайджестами и размерами в
байтах, вычисленными по отдаваемым байтам. Неизвестные URI навыка, файла или URI, не являющийся
каталогом, возвращают JSON-RPC ошибку `-32602` (Invalid params).

**Схема URI.** Точка входа навыка — `skill://<name>/SKILL.md`; вспомогательные файлы отдаются под
тем же префиксом (например `skill://immich-photo-search/references/search-filters.md`).

**Валидация.** SDK валидирует навыки при загрузке: `SKILL.md` должен начинаться с YAML
frontmatter с полями `name` (1–64 строчных буквы, цифры или одиночные дефисы, совпадает с именем
папки навыка) и `description` (1–1024 символа), а также опциональными `compatibility` (≤500
символов) и `metadata` (карта string→string). Лимиты на навык — 512 файлов / 16 МиБ. Невалидные
навыки пропускаются с предупреждением.

**Встроенные навыки.**

| Навык | Для чего нужен |
| --- | --- |
| `immich-photo-search` | Поиск и показ фото/видео через умный поиск, фильтры метаданных, людей, места и даты (файл `references/search-filters.md`). |
| `immich-album-builder` | Создание/организация альбомов по критериям поиска и безопасная публикация. |
| `immich-people-cleanup` | Просмотр кластеров лиц, переименование и слияние дублирующихся людей с явным подтверждением. |
| `immich-duplicate-cleanup` | Просмотр групп дубликатов и безопасное разрешение (явное согласие пользователя + `confirm: true`). |
| `immich-library-health` | Read-only отчёт о здоровье по статистике сервера, хранилищу, очередям/задачам и отчётам целостности (файл `references/health-checks.md`). |
| `immich-remote-upload` | Загрузка локальных файлов с удалённого клиента через `immich_upload_authorize` и возвращённый рецепт `curl` (файл `references/curl-examples.md`). |

**Конфигурация.** `IMMICH_MCP_SKILLS` (по умолчанию `1`) при значении `0`/`false` полностью
отключает расширение — расширение SDK не загружается, поэтому нет ни объявления capability, ни
методов `skills/*`, ни ресурсов `skill://`. `IMMICH_MCP_SKILLS_DIR` задаёт альтернативный каталог
с папками навыков (отсутствующий каталог пишет предупреждение и отключает расширение). Встроенный
каталог `skills/` попадает в npm-тарбол и копируется в Docker-образ в `/app/skills`.

**Пример использования.** Клиент с поддержкой расширения обычно получает список навыков, даёт
пользователю или модели подтвердить манифест, а затем читает навык и вспомогательные файлы по мере
необходимости:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "skills/list", "params": {} }
```

Затем `skills/get` с `{ "uri": "skill://immich-photo-search/SKILL.md" }`, после чего
`resources/read` для `skill://immich-photo-search/SKILL.md` и при необходимости `resources/read`
для `skill://immich-photo-search/references/search-filters.md` (либо список каталога навыка через
`resources/directory/read` с `{ "uri": "skill://immich-photo-search" }`).

### Задачи (фоновые задания)

Сервер реализует экспериментальное расширение MCP **Tasks** (`io.modelcontextprotocol/tasks`,
SEP/Beta, экспериментальный API SDK), чтобы долгие операции Immich могли сразу вернуть дескриптор
задачи и завершиться в фоне, не блокируя вызов инструмента. Используется официальное расширение
MCP TypeScript SDK: `TasksExtension` + `InMemoryTaskStore` из
`@modelcontextprotocol/server/ext/tasks`. `src/tasks.ts` владеет процессным синглтон-рантаймом
(`getTasksRuntime`, `closeTasksRuntime`), потому что задачи переживают и запрос, и созданный
`createMcpHandler` экземпляр `McpServer` на запрос; хранилище **только в памяти**, поэтому записи
задач/TTL живут в процессе, теряются при перезапуске (не являются долговечными), а задачи требуют
долгоживущего процесса сервера. `src/index.ts` закрывает рантайм при завершении работы.

**Протокол.** Задачи требуют современной ревизии протокола `2026-07-28` (обслуживается через
`serveStdio` и `createMcpHandler`, которые проект уже использует). Сервер объявляет
`capabilities.extensions["io.modelcontextprotocol/tasks"]`, а SDK обслуживает методы `tasks/get`,
`tasks/update` и `tasks/cancel`.

**Как это работает.** Когда клиент объявляет `io.modelcontextprotocol/tasks` в capability запроса и
вызывает инструмент, поддерживающий задачи, сервер сразу отвечает дескриптором задачи
(`resultType: "task"`) и выполняет запрос к Immich в фоне; задачу создаёт `TasksExtension.create()`
из SDK. Рекомендуемый интервал опроса — 1000 мс, а записи задач хранятся в памяти 60 минут
(`ttlMs` 1 ч).

**Инструменты с поддержкой задач (по умолчанию).**

| Инструмент | Почему может быть долгим |
| --- | --- |
| `immich_download_archive` | Собирает и скачивает потенциально большой архив. |
| `immich_upload_asset` | Загружает локальный файл в Immich. |
| `immich_get_integrity_report_csv` | Генерирует и скачивает CSV-отчёт целостности. |
| `immich_run_queue_command_legacy` | Выполняет legacy-команду очереди. |
| `immich_run_asset_jobs` | Запускает задания по ассетам. |
| `immich_create_job` | Создаёт фоновое задание. |
| `immich_update_assets` | Массово обновляет ассеты. |
| `immich_bulk_tag_assets` | Назначает тег многим ассетам. |
| `immich_untag_assets` | Снимает тег со многих ассетов (HTTP `DELETE`). |
| `immich_update_bulk_asset_metadata` | Массово обновляет метаданные ассетов. |

Только сгенерированные инструменты могут поддерживать задачи; встроенный `immich_upload_authorize`
и gateway-мета-инструменты (`immich_tools_search` / `immich_tools_list` / `immich_tools_enable`) — нет. Список можно
переопределить через `IMMICH_MCP_TASKS_TOOLS` (имена инструментов через запятую) или полностью
отключить расширение через `IMMICH_MCP_TASKS=0`/`false` (без объявления capability, без
дескрипторов задач, все инструменты синхронные).

**Отмена.** Отмена кооперативная: `tasks/cancel` прерывает сигнал задачи, и задача переходит в
статус `cancelled`. Уже отправленный HTTP-запрос к Immich может завершиться в фоне, но его
результат игнорируется, и задача остаётся отменённой.

**Откат.** Клиенты, не объявившие расширение Tasks (включая legacy-клиентов `2025-11-25`), и
инструменты без поддержки задач получают обычный синхронный результат.

**Безопасность.** Синхронная предпроверка (превью `dryRun` и гейт `confirm: true`) выполняется
**до** создания задачи: отказы и превью сразу возвращаются как обычные результаты инструмента
(`kind: "result"`), и только разрешённые/подтверждённые вызовы становятся задачами.
`immich_untag_assets` (HTTP `DELETE`) по-прежнему требует `confirm: true` в режиме подтверждения
`destructive` по умолчанию, хотя и поддерживает задачи.

**Использование на клиенте.** Клиенты с поддержкой задач используют `TasksClientExtension` из
`@modelcontextprotocol/client/ext/tasks` с `versionNegotiation: { mode: "auto" }`.
`tasks.callTool()` возвращает `{ kind: "task" }` или `{ kind: "result" }`; затем можно ждать
`tasks.waitFor(taskId)`, проверять состояние через `tasks.get(taskId)` или отменять через
`tasks.cancel(taskId)`. Обычный `client.callTool` отклоняет `resultType: "task"`, поэтому клиенты
с поддержкой задач должны использовать расширение (для обычных клиентов сервер всё равно
откатывается к синхронным результатам). Пример:

```ts
import { Client } from "@modelcontextprotocol/client";
import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";

const tasks = new TasksClientExtension();
const client = new Client(
  { name: "my-client", version: "1.0.0" },
  { versionNegotiation: { mode: "auto" }, extensions: [tasks] },
);

const started = await tasks.callTool({
  name: "immich_create_job",
  arguments: { name: "person-cleanup" },
});
if (started.kind === "task") {
  const done = await tasks.waitFor(started.task.taskId);
  // done.status: "completed" | "failed" | "cancelled"; done.result хранит результат инструмента
} else {
  // синхронный результат (инструмент без задач, отказ предпроверки или откат)
}
```

**Тесты.** `test/tasks.test.mjs` проверяет задачи end-to-end через stdio и stateless HTTP
(объявление capability, завершение задачи, синхронный откат, синхронную предпроверку безопасности,
кооперативную отмену, `IMMICH_MCP_TASKS=0`, переопределение `IMMICH_MCP_TASKS_TOOLS`);
`test/unit/tasks.test.mjs` покрывает значения/переопределения конфига, синглтон рантайма и
`isTaskCapable`.

### Docker

```bash
docker compose up --build
```

`docker-compose.yml` запускает сервер в HTTP-режиме на порту `3000` и читает `IMMICH_BASE_URL`
и `IMMICH_API_KEY` из окружения/`.env`.

**Каждая сборка `docker build` обновляет определения API Immich.** На этапе сборки скачивается
актуальная OpenAPI-спецификация и типы `@immich/sdk`, заново генерируется манифест MCP-инструментов
и только затем идёт компиляция — то есть пересобранный образ никогда не содержит устаревших
инструментов. Чтобы вместе со спекой подтянуть и сам Immich SDK (и, соответственно, версию API),
передайте `IMMICH_SDK_VERSION`:

```bash
# Обновиться до самой свежей опубликованной версии Immich SDK/спеки:
IMMICH_SDK_VERSION=latest docker compose build

# Или зафиксировать конкретную версию:
docker build --build-arg IMMICH_SDK_VERSION=3.3.0 -t immich-mcp .
```

Docker кэширует слои, поэтому скачивание повторяется только при изменении входных данных. Чтобы
принудительно обновляться при каждой сборке (в CI это делается автоматически через `github.run_id`),
передайте меняющееся значение `IMMICH_REFRESH`:

```bash
IMMICH_REFRESH=$(date +%s) docker compose build
```

Публикуемые образы **мультиархитектурные** (`linux/amd64` и `linux/arm64`), поэтому на Apple
Silicon Mac скачивается нативный `arm64`-образ. Локально `docker build` / `docker compose build`
автоматически собирают образ под архитектуру хоста. Встроенный каталог `skills/` копируется в
runtime-образ в `/app/skills`, поэтому Skills over MCP работают в Docker из коробки.

### CLI-помощники

```bash
node dist/index.js --help         # справка
node dist/index.js --list-tools   # все инструменты: имя, метод/путь, описание
node dist/index.js --list-groups  # количество инструментов по группам API
```

## Именование инструментов

Инструменты называются `immich_<snake_case operationId>`, например:

| Инструмент | Операция |
| --- | --- |
| `immich_search_assets` | `POST /search/metadata` — умный/метаданные-поиск |
| `immich_get_all_albums` | `GET /albums` |
| `immich_create_album` | `POST /albums` |
| `immich_upload_asset` | `POST /assets` — загружает локальный файл |
| `immich_download_asset` | `GET /assets/{id}/original` — сохраняет файл локально |
| `immich_delete_assets` | `DELETE /assets` |
| `immich_run_queue_command` | управление очередями/задачами |

Сгенерированных инструментов — **276**, плюс встроенные инструменты. Встроенные включают
`immich_upload_authorize` в обоих режимах (кроме read-only) и мета-инструменты gateway
`immich_tools_search` / `immich_tools_list` / `immich_tools_enable` при `IMMICH_MCP_TOOL_MODE=gateway`. Agent Skills — не
инструменты: они отдаются как ресурсы `skill://` и через методы расширения Skills (см.
[Skills over MCP](#skills-over-mcp-sep-2640)).

Каждый инструмент несёт MCP-аннотации (`readOnlyHint`, `destructiveHint`, `idempotentHint`),
поэтому клиенты могут запрашивать подтверждение для разрушающих действий. Сервер дополнительно
применяет гейт подтверждения `IMMICH_MCP_CONFIRM_MODE` (`confirm: true`) и поддерживает превью
`dryRun: true` для `immich_delete_assets`, `immich_delete_album`,
`immich_remove_asset_from_album` и `immich_delete_tag`.

### Группы API

```
  4  Activities              8  Memories                6  Sessions
 13  Albums                 12  People                  9  Shared links
  7  API keys                4  Plugins                 7  Stacks
  4  Asset files             5  Queues                  4  Sync
 26  Assets                 10  Search                  4  System config
 17  Authentication         14  Server                  4  System metadata
  1  Authentication (admin)  5  Database Backups        9  Tags
 16  Users                  11  Users (admin)           2  Timeline
...                         ...                        3  Trash
                                                        8  Workflows
```

Актуальный список — командой `--list-groups`.

## Ресурсы

| URI | Содержимое |
| --- | --- |
| `immich://server/about` | Версия и информация о сборке |
| `immich://server/version` | Версия сервера |
| `immich://server/storage` | Использование диска по хранилищам |
| `immich://server/statistics` | Сводная статистика |
| `immich://user/me` | Профиль авторизованного пользователя |
| `immich://albums` | Все альбомы |
| `immich://people` | Все распознанные люди |
| `immich://tags` | Все теги |
| `immich://memories` | Текущие воспоминания |
| `skill://<name>/SKILL.md` | Встроенные Agent Skills и вспомогательные файлы при включённом Skills over MCP (см. [Skills over MCP](#skills-over-mcp-sep-2640)) |

Когда навыки включены, расширение Skills из SDK отдаёт файлы навыков стандартным
`resources/read` даже клиентам без поддержки расширения, а каталог навыков и манифесты — через
`skills/list`, `skills/get` и `resources/directory/read`; полностью отключить всё можно через
`IMMICH_MCP_SKILLS=0`.

## Промпты

- `search_media` — пошаговый поиск медиа.
- `organize_album` — создание/обновление альбома по критериям поиска.
- `library_report` — краткий отчёт о состоянии библиотеки.

## Безопасность

Сервер может **изменять и удалять** данные. Рекомендации:

- Создайте отдельный API-ключ Immich и ограничьте его права.
- Оставляйте `IMMICH_MCP_CONFIRM_MODE` по умолчанию (`destructive`) либо используйте `all`, чтобы
  требовать `confirm: true` для каждого не-`GET` вызова. Отклонённый вызов возвращает MCP-ошибку
  инструмента с `isError: true` и просьбой повторить его с `confirm: true`.
- Используйте `IMMICH_MCP_PRESET` (например, `photos`, `minimal`), `IMMICH_MCP_TOOL_MODE=gateway`
  или `IMMICH_MCP_EXCLUDE_TAGS` / `IMMICH_MCP_EXCLUDE_TOOLS`, чтобы скрыть разрушающие инструменты
  (например, `Maintenance (admin)`, `Database Backups (admin)`, `Users (admin)`).
- Установите `IMMICH_MCP_READONLY=1` (или `IMMICH_MCP_PRESET=readonly`) для строго read-only
  сервера.
- Предварительно проверяйте разрушающие вызовы через `dryRun: true`, где он доступен
  (`immich_delete_assets`, `immich_delete_album`, `immich_remove_asset_from_album`,
  `immich_delete_tag`); `dryRun` не требует `confirm`.
- Фоновые задачи не обходят безопасность: предпроверка `confirm`/`dryRun` по-прежнему выполняется
  синхронно до старта задачи, поэтому отказы и превью возвращаются сразу, а задачами становятся
  только разрешённые/подтверждённые вызовы (например, `immich_untag_assets` всё так же требует
  `confirm: true` в режиме подтверждения по умолчанию).
- При работе по HTTP всегда задавайте `IMMICH_MCP_HTTP_AUTH_TOKEN` и терминируйте TLS перед ним.

## Обновление

### Обновление самого immich-mcp

```bash
git pull
npm install
npm run build
```

Затем перезапустите MCP-клиент, чтобы он подхватил новый код (см.
[Переподключение клиентов](#переподключение-mcp-клиентов-после-обновления)).

### Переход на новую версию Immich

Инструменты генерируются из спецификации OpenAPI с фиксированной версией, поэтому обновление
состоит из трёх шагов:

```bash
# 1. переключить SDK на новую версию Immich
npm install @immich/sdk@latest

# 2. заново скачать подходящую спеку + типы SDK и перегенерировать манифест
npm run spec:fetch
npm run generate

# 3. пересобрать и протестировать
npm run build
npm test
```

Что делает каждый шаг:

- `npm run spec:fetch` скачивает `spec/immich-openapi-specs.json` и `spec/sdk-client.d.ts` для
  установленной версии `@immich/sdk` (с откатом на диапазон в `package.json`). Можно указать
  версию явно: `node scripts/fetch-spec.mjs 3.3.0`.
- `npm run generate` перезаписывает `src/generated/manifest.ts` и печатает сверку с реальными
  объявлениями SDK. **Предупреждения означают расхождение спеки и SDK — не игнорируйте их**;
  обычно это признак несовпадения версий `@immich/sdk` и скачанной спеки.
- `npm test` сначала пересобирает проект (через `pretest`) и прогоняет unit- и интеграционные
  тесты против mock-Immich.

Коммитьте `package.json`, `package-lock.json`, `spec/` и `src/generated/manifest.ts` вместе, чтобы
генерация оставалась воспроизводимой. Генерация детерминирована (пишется хеш спеки, а не время),
поэтому CI может проверять актуальность закоммиченного манифеста командой
`git diff --exit-code -- src/generated/manifest.ts`. `src/generated/version.ts` перегенерируется из
`package.json` скриптом `scripts/gen-version.mjs` во время `prebuild` (и `npm run version:sync`),
поэтому после пересборки он остаётся синхронным автоматически.

Если в новой версии операция переименована, имя инструмента меняется автоматически
(`immich_<snake_case operationId>`). Сравните список инструментов до и после:

```bash
node dist/index.js --list-tools > /tmp/tools-before.txt
# обновление...
node dist/index.js --list-tools > /tmp/tools-after.txt
diff /tmp/tools-before.txt /tmp/tools-after.txt
```

### Docker

Сборка Docker всегда обновляет определения API Immich (см. [Docker](#docker)), поэтому для
подхвата свежей спеки под зафиксированную версию SDK достаточно пересобрать образ. Чтобы обновить
и сам SDK/версию API:

```bash
git pull
IMMICH_SDK_VERSION=latest docker compose build
docker compose up -d
```

### Переподключение MCP-клиентов после обновления

Бинарник сервера меняется на диске, поэтому уже запущенные клиенты используют старый код, пока их
не перезапустить:

- **stdio-клиенты** (Claude Desktop, Cursor, Windsurf): перезапустите клиент или выключите и
  включите сервер, чтобы он заново запустил `dist/index.js`.
- **OpenCode**: переподключите сервер через `/mcps` (или перезапустите OpenCode).
  `opencode mcp list` показывает состояние подключения.
- **Streamable HTTP**: перезапустите процесс/контейнер. Сервер работает без сохранения состояния
  (stateless), поэтому миграция сессий не нужна.

## Разработка

```bash
npm run spec:fetch   # скачать OpenAPI-спеку + типы SDK для зафиксированной версии SDK
npm run generate     # перегенерировать src/generated/manifest.ts
npm run version:sync # перегенерировать src/generated/version.ts из package.json
npm run build        # prebuild (generate + version sync) + компиляция
npm run dev          # запуск из исходников через tsx
npm test             # сборка + unit- и интеграционные тесты против mock-Immich
npm run test:live    # опциональные live-тесты против реального Immich
npm run typecheck    # проверка типов без эмита
```

Примечания:

- **Версионирование:** версия сервера берётся из `package.json` и генерируется в
  `src/generated/version.ts` скриптом `scripts/gen-version.mjs`, который запускается в `prebuild`
  (также доступен как `npm run version:sync`). Поднять версию: `node scripts/bump-version.mjs <x.y.z>`.
- **Тесты:** unit-тесты лежат в `test/unit` и входят в `npm test`; `test/unit/skills.test.mjs`
  проверяет разбор env-переменных навыков и `getSkillsCatalog` через загрузчик SDK, а
  `test/skills.test.mjs` — расширение Skills end-to-end через stdio с `SkillsClient`.
  `test/unit/tasks.test.mjs` покрывает значения/переопределения конфига Tasks, синглтон рантайма и
  `isTaskCapable`, а `test/tasks.test.mjs` проверяет расширение Tasks end-to-end через stdio и
  stateless HTTP (объявление capability, завершение задачи, синхронный откат, предпроверку
  безопасности, кооперативную отмену, `IMMICH_MCP_TASKS=0`, переопределение
  `IMMICH_MCP_TASKS_TOOLS`). Все тесты
  используют клиентские пакеты MCP v2. Опциональные live-тесты против
  реального Immich лежат в `test/live` и запускаются через `npm run test:live` с гейтами
  `IMMICH_LIVE_TEST=1` (только чтение) и `IMMICH_LIVE_MUTATION=1` (цикл создание/удаление). Обоим
  нужны `IMMICH_BASE_URL` и `IMMICH_API_KEY` (или `IMMICH_ACCESS_TOKEN`). Live-тесты не входят в
  обычный CI.
- **Релизы:** теги `v*` запускают GitHub-воркфлоу, который создаёт GitHub Release с
  автогенерируемыми заметками и прикрепляет npm-тарбол; `docker.yml` по-прежнему публикует
  мультиархитектурный образ в GHCR по тегам.

### Как это работает

1. `scripts/fetch-spec.mjs` скачивает `immich-openapi-specs.json` и `fetch-client.d.ts` из
   `@immich/sdk` для **установленной версии SDK** (с откатом на диапазон в `package.json`) в
   каталог `spec/`.
2. `scripts/generate.mjs` обходит спеку и генерирует `src/generated/manifest.ts`. Для каждой
   операции он записывает параметры, тело запроса и точные имена параметров, которые ожидает SDK
   (включая `$`-префиксы для зарезервированных слов и camelCase для заголовков). Эти имена
   сверяются с реальными объявлениями SDK, и при расхождении сборка громко падает.
3. В рантайме `src/json-schema.ts` преобразует OpenAPI/JSON-схемы в Zod, `src/tools.ts` строит
   входные схемы MCP-инструментов, а `src/invoke.ts` отображает провалидированные аргументы обратно
   на функцию `@immich/sdk` и форматирует результат (JSON, текст или скачанный файл).
4. `src/safety.ts` применяет гейт `IMMICH_MCP_CONFIRM_MODE` и превью `dryRun`; `src/gateway.ts`
   управляет ленивой загрузкой инструментов в gateway-режиме; `src/upload-authorize.ts` реализует
   встроенный инструмент `immich_upload_authorize`.
5. `src/tasks.ts` оборачивает вызов инструмента расширением SDK `TasksExtension` +
   `InMemoryTaskStore` (`io.modelcontextprotocol/tasks`): сначала синхронно выполняется
   предпроверка (`preflightOperation` из `src/invoke.ts`), затем сервер либо возвращает дескриптор
   задачи и выполняет запрос к Immich в фоне, либо вызывает инструмент синхронно. Рантайм —
   процессный синглтон, потому что задачи переживают серверы, создаваемые на запрос;
   `src/index.ts` закрывает его при завершении работы.
6. `src/server.ts` загружает Agent Skills при старте через `getSkillsCatalog` (кэшируется на
   директорию), который использует `loadSkills` из
   `@modelcontextprotocol/server/ext/skills/node` для встроенного `skills/` (или
   `IMMICH_MCP_SKILLS_DIR`), и передаёт полученный каталог в
   `new McpServer(info, { extensions: [skillsCatalog] })`. Официальное расширение SDK
   `io.modelcontextprotocol/skills` объявляет capability и обслуживает `skills/list`, `skills/get`,
   `resources/directory/read` и файлы `skill://` через `resources/read`, валидируя навыки и
   вычисляя манифесты/дайджесты/размеры. Отключается загрузка через `IMMICH_MCP_SKILLS=0`.
7. Транспорты используют MCP TypeScript SDK v2 (`@modelcontextprotocol/server` и
   `@modelcontextprotocol/node`): stdio обслуживается через `serveStdio(factory)`, HTTP — через
   `createMcpHandler(factory)` + `toNodeHandler` (stateless).

Поскольку генерация привязана к конкретной версии API, имена инструментов и формы DTO остаются
синхронными с SDK. Чтобы перейти на более новую версию Immich, поднимите `@immich/sdk` в
`package.json`, выполните `npm run spec:fetch`, затем `npm run build`.

## Сборка и CI

В репозитории есть GitHub Actions:

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — на push/PR: проверка типов, генерация и
  сборка (Node 20 и 22), проверка актуальности манифеста, тесты, сборка npm-тарбола (артефакт) и
  сборка Docker-образа (amd64 + arm64) без публикации.
- [`.github/workflows/docker.yml`](.github/workflows/docker.yml) — при push в `main` и по тегам
  `v*` собирает и публикует **мультиархитектурный** образ (`linux/amd64` и `linux/arm64`, поэтому на
  Apple Silicon Mac скачивается нативный arm64-образ) в GitHub Container Registry
  (`ghcr.io/<owner>/<repo>`). Каждая сборка обновляет определения API Immich; при ручном запуске
  можно задать вход `immich_sdk_version`, чтобы опубликовать образ под конкретную версию Immich
  SDK/API.
- **Релизный воркфлоу** — по тегам `v*` создаёт GitHub Release с автогенерируемыми заметками и
  прикрепляет npm-тарбол.

`npm test` запускает unit-тесты (`test/unit`) и интеграционные тесты против mock-Immich;
опциональные live-тесты (`test/live`) запускаются только через `npm run test:live` и не входят в
обычный CI.

Локально те же проверки:

```bash
npm ci
npm run typecheck
npm run build
git diff --exit-code -- src/generated/manifest.ts
npm test
```

## Участие в разработке

Вклад приветствуется — это community-проект с открытым исходным кодом. Подробности — в
[CONTRIBUTING.md](CONTRIBUTING.md).

1. Сделайте форк репозитория и создайте ветку.
2. Внесите изменения, поддерживая документацию в актуальном состоянии (см. [AGENTS.md](AGENTS.md)).
3. Прогоните проверки:

   ```bash
   npm install
   npm run typecheck
   npm run build
   git diff --exit-code -- src/generated/manifest.ts
   npm test
   ```

4. Откройте pull request с описанием изменений.

Не коммитьте API-ключи и прочие секреты. Если нашли проблему безопасности — сообщите приватно, а не
через публичный issue.

## Лицензия

`immich-mcp` — проект с открытым исходным кодом под [лицензией MIT](LICENSE).

Это независимый community-проект, **не связанный с командой Immich и не одобренный ею**. «Immich» —
собственность соответствующих правообладателей.
