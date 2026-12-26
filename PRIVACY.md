# Политика конфиденциальности / Privacy Policy — Modelseed Browser Extensions

_Последнее обновление / Last updated: 2026-12-26_

Настоящая политика распространяется на 6 браузерных расширений с открытым исходным кодом (MIT), публикуемых командой Modelseed:
1. **Отклик ИИ для hh.ru** (`hh-letter-ai`)
2. **WB & Ozon AI — разбор отзывов и карточек** (`wb-ozon-reviews-ai`)
3. **Лиды и ИИ · CSV (Авито, 2ГИС, Яндекс Карты)** (`ru-leads-csv`)
4. **Modelseed AI — ИИ-ассистент и агент в браузере** (`modelseed-ai-browser`)
5. **ИИ-репетитор — разбор тестов, задач и скриншотов** (`ru-study-ai`)
6. **ИИ-переводчик страниц и пересказ YouTube** (`ru-translate-ai`)

---

## 1. Принцип «ноль фонового сбора» (Zero Background Tracking)
- Расширения **не имеют глобального доступа `<all_urls>`** и **не запускаются в фоне** при просмотре сайтов.
- Чтение содержимого активной вкладки происходит **исключительно по явному клику пользователя** (нажатие кнопки в боковой панели или пункта контекстного меню).
- Встроенный **152-ФЗ Privacy Shield** локально блокирует чтение 58+ доменов банков РФ (`sberbank.ru`, `tbank.ru`, `vtb.ru`, `alfabank.ru`, `gazprombank.ru`, `raiffeisen.ru` и др.), государственных порталов (`gosuslugi.ru`, `nalog.gov.ru`, `mos.ru`), 1С/ЭДО (`1cfresh.com`, `kontur.ru`, `sbis.ru`), финансовых кабинетов селлеров (`seller.wildberries.ru`, `seller.ozon.ru`), менеджеров паролей и криптобирж. На этих страницах в ИИ отправляется ровно **0 байт**.

## 2. Какие данные обрабатываются и куда отправляются
- **Авторизация через Google / Яндекс ID (опционально)**: при нажатии кнопки входа в боковой панели расширение открывает официальную страницу входа `https://console.modelseed.dev`, где пользователь входит через Google или Яндекс ID. После подтверждения расширение получает персональный API-ключ (`sk-...`) и отображает текущий баланс кредитов. Пополнение баланса выполняется напрямую на внешнем сайте `https://console.modelseed.dev/wallet`.
- **Локальное хранилище (`chrome.storage.local`)**: выбранная модель, Base URL, API-ключ пользователя, отображаемое имя/email аккаунта Modelseed, список пользовательских запрещённых доменов и (в `hh-letter-ai`) текст резюме пользователя. Эти данные хранятся **только локально на устройстве пользователя** и никогда не передаются сторонним сетям аналитики.
- **Экспорт CSV (`ru-leads-csv`)**: извлечение видимых карточек и генерация файла `.csv` выполняются **полностью локально в браузере** без отправки данных в интернет (если пользователь сам не нажал кнопку ИИ-анализа таблицы).
- **Запросы к ИИ API**: когда пользователь нажимает кнопку запуска ИИ, текст промпта (и при включённом флажке — текст активной незащищённой вкладки) отправляется напрямую на выбранный пользователем OpenAI-совместимый API-эндпоинт (по умолчанию `https://ruapi.modelseed.dev/v1`, либо локальный `http://localhost:11434/v1` Ollama, либо иной сервер, указанный пользователем).

## 3. Что мы НЕ делаем
- Мы **не собираем** историю просмотров, куки, пароли, платёжные реквизиты и персональные данные пользователей.
- Мы **не продаём** и не передаём пользовательские данные рекламным сетям или брокерам данных.
- Мы **не используем** сторонние рекламные трекеры, Google Analytics или удалённо подгружаемый JavaScript.

---

## English Summary (Chrome Web Store / Microsoft Edge Add-ons)
- **Strict User-Initiated Access (`activeTab`):** These extensions never read web pages in the background. Page text or visible structured cards are accessed only when the user explicitly clicks an action button or context menu item.
- **Local-First Storage:** API keys, settings, and optional resume notes (`hh-letter-ai`) are stored strictly in local `chrome.storage.local`. CSV export (`ru-leads-csv`) runs 100% locally in the browser.
- **Built-in Financial & Gov Privacy Shield:** Access to banking, government, accounting, seller payout, and password manager domains is blocked locally before any script runs (0 bytes sent).
- **Direct API Transmission:** When the user invokes an AI action, the prompt and explicitly attached tab text are sent directly over HTTPS to the user's configured OpenAI-compatible API endpoint (Modelseed, local Ollama, or custom BYOK endpoint). No telemetry, ads, or data resale.

**Контакт / Contact:** `admin@modelseed.dev` · https://modelseed.dev/
