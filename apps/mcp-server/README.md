# `@mcp-nexus/mcp-server`

MCP-сервер версии 2 предоставляет доступ на чтение к учётной базе Гедымина на Firebird 5. Инструменты счетов, проводок и документов используют таблицы платформы (`AC_*`, `GD_*`). Каталог может читать системные метаданные Firebird без подписей из `AT_*`. Запуск сохранённых отчётов (`run_report_config`) дополнительно требует воркер Гедымина.

SDK `@modelcontextprotocol/server` 2.4, протоколы 2026-07-28 и 2025 (stateless).

## Подключение к опубликованному серверу

MCP-клиент подключается к `https://nexus.gdmn.app/mcp` с заголовком `Authorization: Bearer <ключ>`. В [веб-чате](https://nexus.gdmn.app/chat) введите тот же ключ на странице входа. Для публичного домена используется общедоверенный TLS-сертификат. [Примеры подключения для IDE и расширений](../../README.md#ide-connection-examples)

## Запуск

Запустите из корня репозитория с настроенным `.env`.

```bash
pnpm --filter @mcp-nexus/mcp-server start:http   # http://127.0.0.1:4005/mcp
pnpm --filter @mcp-nexus/mcp-server start:stdio  # для Cursor / Claude Desktop
```

### Обязательные переменные

| Переменная | stdio | HTTP |
|---|---|---|
| `NODE_FB_HOST`, `NODE_FB_PORT`, `NODE_FB_DB` | да | да |
| `ISC_USER`, `ISC_PASSWORD` | да | да |
| `MCP_API_KEY` | нет | **да** (Bearer) |
| `GEDEMIN_WORKER_USER`, `GEDEMIN_WORKER_PASSWORD` | для отчётных тулов | то же |
| `GEDEMIN_WORKER_POOL_SIZE` / `GEDEMIN_WORKER_URLS` | пул 1–4 воркеров (2.4) | то же |

При старте сервер проверяет Firebird-конфиг и (если заданы) логин воркера через `GET /test` Гедымина. Пароль в логи не пишется. Если воркер недоступен — предупреждение в stderr, SQL-тулы продолжают работать.

HTTP без `MCP_API_KEY` не стартует. Неверный ключ → `401`; после серии неудач с одного IP → `429` (`MCP_AUTH_MAX_FAILURES` / `MCP_AUTH_WINDOW_MS` / `MCP_AUTH_LOCKOUT_MS`).

Встроенный HTTPS-шлюз слушает интерфейс `MCP_LAN_HOST` и принимает клиентов из любой доступной по сети подсети. Для запроса к `/mcp` без заголовка `Origin` достаточно ключа. Для веб-чата через реверс-прокси задайте `MCP_PUBLIC_ORIGIN=https://nexus.gdmn.app` в окружении MCP-сервера и передавайте исходный `Host`. Шлюз принимает браузерные запросы с этого HTTPS-адреса и с адреса локального шлюза. Пользователь вводит тот же ключ на странице входа. Ограничение неудачных попыток действует по IP непосредственного соединения, поэтому клиенты одного прокси делят лимит.

### Аудит вызовов

Каждый `tools/call` пишет строку JSONL: пользователь, тул, параметры (секреты → `[redacted]`), SQL для `run_sql`, `durationMs`, `rowCount`, `ok` / `errorCode`.

| Переменная | Смысл |
|---|---|
| `MCP_AUDIT_LOG` | Путь к файлу (по умолчанию `logs/mcp-audit.jsonl`) |
| `MCP_AUDIT=0` | Отключить аудит |
| `MCP_AUDIT_STDERR=1` | Дублировать запись в stderr |

## Cursor для локальной разработки (stdio)

В `.cursor/mcp.json` или настройках MCP:

```json
{
  "mcpServers": {
    "mcp-nexus": {
      "command": "node",
      "args": [
        "D:/Git/MCP-Nexus-v2/apps/mcp-server/node_modules/tsx/dist/cli.mjs",
        "D:/Git/MCP-Nexus-v2/apps/mcp-server/src/index.ts",
        "stdio"
      ],
      "cwd": "D:/Git/MCP-Nexus-v2",
      "envFile": "D:/Git/MCP-Nexus-v2/.env"
    }
  }
}
```

HTTP: URL `http://127.0.0.1:4005/mcp`, заголовок `Authorization: Bearer <MCP_API_KEY>`.  
Проверка: `GET /health`, готовность (без секретов): `GET /ready`.

## Тулы (MVP)

Поиск: `find_account`, `find_counterparty`, `find_document_type`, `find_item`, `find_analytics_value`.  
Учёт: `get_chart_of_accounts`, `get_trial_balance`, `get_balance` / `get_account_saldo`, `get_account_card`, `get_account_analysis`, `get_journal_order`.  
Конфиги: `list_report_configs`, `run_report_config`.  
Документы: `get_documents`, `get_document`. SQL: `run_sql` (только чтение).

## Docker (stack on WORKING)

The Gedemin accounting database runs on Firebird 5 on another LAN host. Gedemin runs on the Windows Docker host (:9080). Two containers: this MCP server and `apps/web` as BFF client.

```bash
# from repo root — copy .env.stack.example to .env and fill secrets
pnpm docker:stack:up
# MCP: http://127.0.0.1:4005/ready
# UI:  http://127.0.0.1:4004
pnpm docker:stack:down
```

Compose file: `docker-compose.stack.yaml`. Worker URL from the server container: `GEDEMIN_WORKER_URL=http://host.docker.internal:9080`.
