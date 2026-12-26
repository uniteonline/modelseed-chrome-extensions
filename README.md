# Modelseed Chrome Extensions (`v0.3.0`) — 6 бесплатных ИИ-расширений для Chrome, Яндекс Браузера и Edge

[![License: MIT](https://img.shields.io/badge/License-MIT-b4e348.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-111111.svg)](extensions/modelseed-ai-browser/manifest.json)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-56da77.svg)](package.json)
[![Release v0.3.0](https://img.shields.io/badge/Release-v0.3.0%20(6%20Extensions)-b4e348.svg)](https://github.com/uniteonline/modelseed-chrome-extensions/releases/tag/v0.3.0)

> **6 узкоспециализированных расширений с ИИ для Google Chrome, Яндекс Браузера, Microsoft Edge и Opera** в фирменном стиле **Modelseed Smoked Obsidian Liquid Glass** (тёмная и светлая темы, встроенный шрифт Inter, ноль фонового трекинга).
>
> - **Страница всех расширений и быстрая установка на русском:** [modelseed.dev/extensions/ →](https://modelseed.dev/extensions/?utm_source=github&utm_medium=readme&utm_campaign=modelseed-chrome-extensions)
> - **Старт за 1 клик (Google / Яндекс ID → +200 бесплатных кредитов Modelseed):** [Открыть консоль Modelseed →](https://console.modelseed.dev/sign-up?tool=chrome-extensions&utm_source=github&utm_medium=readme&utm_campaign=modelseed-chrome-extensions)
> - **Прямая работа в РФ без зарубежной карты:** СБП от 100 ₽ / USDT · `Claude 5.6`, `GPT-6.2 / 6.3`, `DeepSeek V4.1`, `Gemini 4` · плюс локальный `Ollama` и любой OpenAI API.

![Modelseed AI Browser Assistant & Page Agent](docs/screenshots/modelseed-ai-browser.png)

---

## Все 6 расширений (скачать ZIP для Chrome / Яндекс Браузера / Edge)

Каждое расширение решает ровно одну задачу, не запрашивает глобальный доступ `<all_urls>` и содержит локальный **152-ФЗ щит** (автоматически блокирует 58+ доменов банков РФ, Госуслуг, ФНС, 1С, `seller.wildberries.ru`, `seller.ozon.ru`, криптобирж и менеджеров паролей — **0 байт в ИИ**).

| # | Расширение | Решаемая задача (RU) | Клавиша | Microsoft Edge Add-ons | Офлайн-ZIP (Яндекс / Chrome) |
| :-: | :--- | :--- | :-: | :--- | :--- |
| **1** | **[`modelseed-ai-browser`](extensions/modelseed-ai-browser/)**<br>*Modelseed AI — ИИ-ассистент и Агент* | Аналог ChatGPT / Claude / DeepSeek в боковой панели браузера + **интерактивный Page Agent** (кликает, листает, находит цены/контакты с подтверждением опасных шагов) + правый клик по тексту | `Alt+M` | [Установить в Edge →](https://microsoftedge.microsoft.com/addons/detail/kfklfngedjemjhbekemckdfbjaemnmjc) | [modelseed-ai-browser-v0.3.0-offline.zip](https://github.com/uniteonline/modelseed-chrome-extensions/releases/download/v0.3.0/modelseed-ai-browser-v0.3.0-offline.zip) |
| **2** | **[`hh-letter-ai`](extensions/hh-letter-ai/)**<br>*Отклик ИИ для hh.ru* | Читает открытую вакансию `hh.ru/vacancy/*` и ваше локальное резюме → разбор совпадения навыков + живое сопроводительное письмо → вставка черновика в 1 клик (отправку подтверждает человек) | `Alt+H` | [Установить в Edge →](https://microsoftedge.microsoft.com/addons/detail/fkpeodocakbiajemmaolgobejgdhokjj) | [hh-letter-ai-v0.3.0-offline.zip](https://github.com/uniteonline/modelseed-chrome-extensions/releases/download/v0.3.0/hh-letter-ai-v0.3.0-offline.zip) |
| **3** | **[`wb-ozon-reviews-ai`](extensions/wb-ozon-reviews-ai/)**<br>*WB & Ozon · ИИ-отзывы* | **Покупателю:** реальные плюсы, скрытый брак и чек-лист проверки в ПВЗ. **Селлеру:** ТОП-5 болей 1–3★ + готовый SEO-заголовок и буллеты карточки | `Alt+W` | [Установить в Edge →](https://microsoftedge.microsoft.com/addons/detail/lcedblbapghbcclbpjfobingafkkflop) | [wb-ozon-reviews-ai-v0.3.0-offline.zip](https://github.com/uniteonline/modelseed-chrome-extensions/releases/download/v0.3.0/wb-ozon-reviews-ai-v0.3.0-offline.zip) |
| **4** | **[`ru-leads-csv`](extensions/ru-leads-csv/)**<br>*Лиды и ИИ · CSV (Авито / 2ГИС / Карты)* | Экспорт видимых организаций (2ГИС, Яндекс Карты) и объявлений (Авито, WB, Ozon) с накоплением без дублей в **Excel CSV (UTF-8 BOM)** + **ИИ-скоринг B2B-лидов, поиск лучших цен и оффер в TG/WA** | `Alt+L` | *На проверке (In review)* | [ru-leads-csv-v0.3.0-offline.zip](https://github.com/uniteonline/modelseed-chrome-extensions/releases/download/v0.3.0/ru-leads-csv-v0.3.0-offline.zip) |
| **5** | **[`ru-study-ai`](extensions/ru-study-ai/)**<br>*ИИ-репетитор: тесты, НМО и фото* | Пошаговый разбор онлайн-тестов, задач НМО, математики и **Vision-решение по скриншоту экрана** (формулы, графики, схемы, невыделяемые тесты) с объяснением и правилом | `Alt+S` | [Установить в Edge →](https://microsoftedge.microsoft.com/addons/detail/cinhbebodeahdbppibdknmcbfbeopaef) | [ru-study-ai-v0.3.0-offline.zip](https://github.com/uniteonline/modelseed-chrome-extensions/releases/download/v0.3.0/ru-study-ai-v0.3.0-offline.zip) |
| **6** | **[`ru-translate-ai`](extensions/ru-translate-ai/)**<br>*ИИ-переводчик сайтов и пересказ YouTube* | **Двуязычный встроенный ИИ-перевод сайтов** (под каждый абзац оригинала, замена DeepL) + перевод фрагментов/PDF + **пересказ видео YouTube и длинных статей с таймкодами** | `Alt+T` | [Установить в Edge →](https://microsoftedge.microsoft.com/addons/detail/lkgkihkagphlmiloelkakaghljjpomme) | [ru-translate-ai-v0.3.0-offline.zip](https://github.com/uniteonline/modelseed-chrome-extensions/releases/download/v0.3.0/ru-translate-ai-v0.3.0-offline.zip) |

---

## Галерея интерфейса (`v0.3.0` Obsidian Glass + Светлая тема)

| Отклик ИИ для hh.ru | ИИ-репетитор (тесты и Vision) |
| :---: | :---: |
| ![hh-letter-ai](docs/screenshots/hh-letter-ai.png) | ![ru-study-ai](docs/screenshots/ru-study-ai.png) |

| Двуязычный перевод сайта + YouTube | Тёмная Obsidian и светлая тема (WB & Ozon) |
| :---: | :---: |
| ![ru-translate-ai](docs/screenshots/bilingual-youtube.png) | ![wb-ozon-reviews-ai](docs/screenshots/dark-and-light-themes.png) |

| Экспорт Авито / 2ГИС / Карт в CSV + ИИ-скоринг |
| :---: |
| ![ru-leads-csv](docs/screenshots/ru-leads-csv.png) |

---

## Почему это удобнее обычных расширений с подпиской за $20/мес

1. **Вход в 1 клик через Google (Gmail) или Яндекс ID** — аккаунт Modelseed и API-ключ подключаются автоматически, без ручного копирования `sk-...`, с **+200 бесплатными кредитами** на старт.
2. **Выбор любой модели прямо на главном экране:**
   - `DeepSeek V4.1 Flash` (~6,8 ₽ / 1M токенов — ≈ 0,01–0,04 ₽ за запрос)
   - `GPT-6.2 Sol` (~5,3 ₽ / 1M токенов)
   - `GPT-6.3 Astra` (глубокий анализ + Vision)
   - `Claude Sonnet 5.6` (лучший русский язык для писем, SEO и перевода)
   - `Claude Opus 5.6 [Kiro]` (флагман −80% от официальной цены)
   - `Gemini 4 Carbon` (Vision + контекст 1M токенов)
   - `DeepSeek V4 Pro` + загрузка всех `/v1/models` и локальный **Ollama** (`http://localhost:11434/v1`).
3. **Живой баланс кредитов и прямая кнопка «+ Пополнить»** (СБП НСПК от 100 ₽, карты РФ или USDT без автосписаний).
4. **152-ФЗ Privacy Shield из коробки:** банковские и государственные домены (СберБанк, Т-Банк, ВТБ, Альфа-Банк, Госуслуги, ФНС, 1С, Контур, СБИС, `seller.wildberries.ru`, `seller.ozon.ru`) жёстко блокируются локально до любого скрипта.

---

## Установка за 30 секунд (Яндекс Браузер / Google Chrome / Microsoft Edge)

> **Иллюстрированная пошаговая инструкция с картинками для Яндекс Браузера:** [modelseed.dev/extensions/#install →](https://modelseed.dev/extensions/#install)
> Пользователи **Microsoft Edge** могут установить 5 из 6 расширений в 1 клик по ссылкам в таблице выше.

1. Скачайте нужный `*-v0.3.0-offline.zip` из [Releases v0.3.0](https://github.com/uniteonline/modelseed-chrome-extensions/releases/tag/v0.3.0) и распакуйте в постоянную папку.
2. Откройте страницу расширений:
   - **Яндекс Браузер:** `browser://extensions`
   - **Google Chrome:** `chrome://extensions`
   - **Microsoft Edge:** `edge://extensions`
3. Включите **«Режим разработчика»** → нажмите **«Загрузить распакованное расширение»** → выберите папку с `manifest.json`.
4. Нажмите на иконку расширения (или горячую клавишу `Alt+M / H / W / L / S / T`), войдите через **Google** или **Яндекс ID** — готово!

---

## Локальная сборка из исходников (Node.js 18+, 0 зависимостей)

```bash
git clone https://github.com/uniteonline/modelseed-chrome-extensions.git
cd modelseed-chrome-extensions
npm test          # 152-ФЗ, CSV, SSE API, OAuth flow, MV3 security checks
npm run build     # сборка dist/store/*.zip (6 шт) и dist/offline/*.zip (6 шт) + SHA256SUMS.txt
```

- **Страница расширений Modelseed:** https://modelseed.dev/extensions/
- **Политика конфиденциальности (RU / EN):** https://modelseed.dev/privacy-extension/ · [`PRIVACY.md`](PRIVACY.md)
- **Комплект для публикации в Chrome Web Store и Edge Add-ons:** [`STORE_LISTING_KIT.md`](STORE_LISTING_KIT.md)
- **Личный кабинет и бесплатные 200+ кредитов:** https://console.modelseed.dev/sign-up?tool=chrome-extensions
