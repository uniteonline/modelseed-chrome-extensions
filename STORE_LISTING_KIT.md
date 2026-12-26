# Chrome Web Store & Microsoft Edge Add-ons — Комплект для публикации 6 расширений

Один аккаунт Chrome Web Store ($5 разово) позволяет опубликовать до 20 расширений (все 6 входят в этот разовый платёж); в Microsoft Edge Add-ons и Opera Add-ons публикация бесплатна ($0). Все 6 архивов в `dist/store/*-v0.3.0-store.zip` готовы к прямой загрузке без пересборки.

> **Готовый Privacy Policy URL (уже опубликован в продакшне):**
> - Основной (RU): `https://modelseed.dev/privacy-extension/`
> - Английский (EN): `https://en.modelseed.dev/privacy-extension/`
>
> **Готовые графические ассеты для магазина (24-bit RGB PNG, без альфа-канала):**
> В папке `dist/store-assets/<slug>/` для каждого из 6 расширений лежат:
> - `01-hero-1280x800.png` (главный баннер 1280×800)
> - `02-feature-1280x800.png` (второй скриншот 1280×800)
> - `promo-440x280.png` (малая промо-плитка 440×280)

---

## Общие ответы для анкеты Privacy Practices (для всех 4 расширений)
- **Does your extension use remote code?** → **No** (all JS/CSS bundled locally, strict MV3 CSP).
- **Justification for `activeTab`**: Reads the currently visible page content strictly when the user clicks the toolbar action or a button inside the side panel; never runs in background.
- **Justification for `sidePanel`**: Displays the extension UI cleanly alongside the active webpage without injecting intrusive popups.
- **Justification for `scripting`**: Runs read-only on-demand DOM extraction (and explicit user-triggered draft insertion / confirmed page agent actions) on the active tab after passing the local 152-FZ domain blocklist.
- **Justification for `storage`**: Saves user settings (API base URL, API key, selected model, privacy blocklist, and local resume text for hh-letter-ai) strictly locally in `chrome.storage.local`.
- **Justification for `contextMenus`** *(только для `modelseed-ai-browser`)*: Allows right-clicking selected text to explain, translate, rewrite, or summarize the current page in the Side Panel.
- **Host permissions (`https://console.modelseed.dev/*`, `https://ruapi.modelseed.dev/*`, `https://api.modelseed.dev/*` + single-purpose target site hosts for site-specific extensions)**: Used strictly for 1-click Google/Yandex OAuth device pairing on Modelseed, direct HTTPS LLM calls, and reading the open tab on the single target site (`hh.ru`, `wildberries.ru`/`ozon.ru`, or `avito.ru`/`2gis.ru`/`yandex.ru/maps`). No `<all_urls>` is requested; `seller.wildberries.ru`, `seller.ozon.ru`, banks, and gov portals are excluded and blocked locally.

---

## 1. `hh-letter-ai` — ИИ-письмо для hh.ru
- **ZIP для магазина:** `dist/store/hh-letter-ai-v0.3.0-store.zip`
- **ZIP офлайн (GitHub Release):** `dist/offline/hh-letter-ai-v0.3.0-offline.zip`
- **Категория:** Productivity
- **Single Purpose Description (EN for reviewer):**
  > Generates tailored cover letter drafts and skill-match summaries for an open hh.ru vacancy using the user's locally saved resume, and optionally inserts the draft text into the visible cover letter field for manual user review and submission.
- **Описание магазина (RU):**
  > Персонализированные сопроводительные письма для hh.ru за 5 секунд — без воды и шаблонных клише.
  >
  > Как работает:
  > 1. Сохраните свой опыт/резюме локально в боковой панели.
  > 2. Откройте любую вакансию на hh.ru и нажмите `Alt+H`.
  > 3. Получите краткий разбор совпадения навыков и готовое письмо под требования работодателя.
  > 4. Вставьте черновик в поле отклика в 1 клик — перед отправкой вы сами проверяете текст и нажимаете «Откликнуться».
  >
  > Работает в РФ без VPN через Modelseed (DeepSeek V4.1, Claude 5.6, GPT-6.2 — ~0,10 ₽ за письмо, 200+ кредитов при старте), либо через ваш API-ключ / локальный Ollama.

---

## 2. `wb-ozon-reviews-ai` — WB & Ozon: ИИ-разбор отзывов и карточек
- **ZIP для магазина:** `dist/store/wb-ozon-reviews-ai-v0.3.0-store.zip`
- **ZIP офлайн (GitHub Release):** `dist/offline/wb-ozon-reviews-ai-v0.3.0-offline.zip`
- **Категория:** Shopping
- **Single Purpose Description (EN for reviewer):**
  > Summarizes visible product details and customer reviews on an open Wildberries or Ozon product page into buyer pros/cons verdicts or seller pain-point and listing SEO recommendations on user click.
- **Описание магазина (RU):**
  > Хватит листать сотни отзывов на Wildberries и Ozon вручную — получите честную выжимку за 5 секунд.
  >
  > Два режима в одной панели:
  > • **Покупателю:** реальные плюсы, скрытые минусы и частый брак (маломерит, комплектация, упаковка), чек-лист проверки в ПВЗ и вердикт.
  > • **Селлеру:** ТОП-5 болей покупателей из 1–3★ отзывов, идеи доработки товара/упаковки и готовый SEO-заголовок + продающие буллеты.
  > • **Вопросы по товару:** спросите про размер, материал или совместимость прямо в панели.
  >
  > Щит 152-ФЗ автоматически блокирует финансовые кабинеты `seller.wildberries.ru` / `seller.ozon.ru` и банки РФ.

---

## 3. `ru-leads-csv` — Экспорт Авито, 2ГИС и Яндекс Карт → CSV
- **ZIP для магазина:** `dist/store/ru-leads-csv-v0.3.0-store.zip`
- **ZIP офлайн (GitHub Release):** `dist/offline/ru-leads-csv-v0.3.0-offline.zip`
- **Категория:** Productivity / Workflow & Planning
- **Single Purpose Description (EN for reviewer):**
  > Extracts visible listings or business directory cards from the user's currently open tab (Avito, 2GIS, Yandex Maps, marketplaces, or HTML tables) into a deduplicated Excel-compatible UTF-8 CSV file locally, with optional user-triggered AI scoring.
- **Описание магазина (RU):**
  > Бесплатный экспорт видимых карточек организаций (2ГИС, Яндекс Карты) и объявлений (Авито, WB, Ozon) в таблицу Excel CSV за 1 клик.
  >
  > • **100% бесплатно и локально для экспорта** — API-ключ не нужен.
  > • **Накопление без дублей:** прокрутите выдачу или откройте 2-ю страницу и снова нажмите «Собрать» — новые строки добавятся автоматически.
  > • **Корректный Excel (UTF-8 BOM + `;`)** без кракозябр в кириллице и с защитой от Excel formula injection.
  > • **Опционально — ИИ-анализ таблицы:** поиск самых выгодных объявлений на Авито или скоринг B2B-лидов + черновик первого сообщения.

---

## 4. `modelseed-ai-browser` — Modelseed AI (Флагман)
- **ZIP для магазина:** `dist/store/modelseed-ai-browser-v0.3.0-store.zip`
- **ZIP офлайн (GitHub Release):** `dist/offline/modelseed-ai-browser-v0.3.0-offline.zip`
- **Категория:** Productivity
- **Single Purpose Description (EN for reviewer):**
  > Provides an opt-in browser AI sidebar assistant and user-supervised active-tab page agent powered by the user's configured OpenAI-compatible API (Modelseed, BYOK, or local Ollama), with a built-in financial/government domain privacy shield.
- **Описание магазина (RU):**
  > Тихая и быстрая ИИ-панель для Chrome, Яндекс Браузера и Edge без навязчивых всплывающих окон и без VPN.
  >
  > • **Топовые модели в 1 клик:** DeepSeek V4.1 Flash, GPT-6.2 Sol / 6.3 Astra, Claude Sonnet 5.6 / Opus 5.6, Gemini 4 Carbon — либо локальный Ollama и любой OpenAI API.
  > • **Два режима:**
  >   1) **Чат + Страница:** мгновенное резюме, перевод RU↔EN, разбор выделенного текста (через правый клик), извлечение цен и фактов.
  >   2) **Агент на странице:** ИИ видит интерактивные элементы открытой вкладки, помогает найти нужный раздел, заполнить поиск или собрать ответ. Все чувствительные действия (оплата, отправка, удаление) всегда требуют явного подтверждения пользователя.
  > • **152-ФЗ Щит приватности:** 58+ доменов банков РФ, Госуслуг, ФНС, 1С и криптобирж жёстко заблокированы (0 байт в ИИ).
  > • **Прозрачная цена:** баланс кредитов и точная стоимость каждого ответа в рублях видны прямо в панели (без дорогих подписок, СБП от 100 ₽).

---

## 5. `ru-study-ai` — ИИ-репетитор: разбор тестов, задач и скриншотов
- **ZIP для магазина:** `dist/store/ru-study-ai-v0.3.0-store.zip`
- **ZIP офлайн (GitHub Release):** `dist/offline/ru-study-ai-v0.3.0-offline.zip`
- **Категория:** Education
- **Single Purpose Description (EN for reviewer):**
  > Helps students and professionals understand online quizzes, math/IT problems, and visible screen captures by generating step-by-step explanations and study notes in the browser side panel upon explicit user click.
- **Описание магазина (RU):**
  > Пошаговый ИИ-репетитор прямо в боковой панели Chrome, Яндекс Браузера и Edge.
  > • Читает вопрос и варианты ответа с открытой учебной страницы или по **скриншоту экрана (Vision-модели для формул, графиков и схем)**.
  > • Режимы: Общий / Математика и IT / Медицина НМО / Английский язык.
  > • Вход в 1 клик через Google или Яндекс (+200 бесплатных кредитов Modelseed), выбор любых моделей (GPT-6.3 Astra, Claude Opus 5.6, Gemini 4 Carbon, DeepSeek V4 Pro).

---

## 6. `ru-translate-ai` — ИИ-переводчик страниц и пересказ YouTube
- **ZIP для магазина:** `dist/store/ru-translate-ai-v0.3.0-store.zip`
- **ZIP офлайн (GitHub Release):** `dist/offline/ru-translate-ai-v0.3.0-offline.zip`
- **Категория:** Productivity
- **Single Purpose Description (EN for reviewer):**
  > Translates visible webpage paragraphs inline (bilingual mode), translates selected text fragments, and summarizes open YouTube videos or long articles in the browser side panel on explicit user click.
- **Описание магазина (RU):**
  > Двуязычный ИИ-переводчик сайтов (замена DeepL без VPN) + мгновенный пересказ видео YouTube и длинных статей.
  > • **Встроенный перевод на странице:** добавляет естественный русский перевод под каждый абзац оригинала в 1 клик (и так же в 1 клик скрывает).
  > • **Перевод выделений и PDF-фрагментов** на русский, английский, китайский и казахский.
  > • **Пересказ YouTube и статей:** главная суть, тезисы и таймкоды за 5 секунд.
  > • Вход через Google / Яндекс (+200 кредитов Modelseed) и выбор любой модели прямо на главном экране.
