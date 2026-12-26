# Modelseed Chrome Extensions (MV3) — 6 специализированных ИИ-расширений для Chrome, Яндекс Браузера и Edge

[![License: MIT](https://img.shields.io/badge/License-MIT-b4e348.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-111111.svg)](extensions/modelseed-ai-browser/manifest.json)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-56da77.svg)](package.json)

Шесть узкоспециализированных расширений с открытым исходным кодом (MIT) в фирменном стиле **Modelseed Smoked Obsidian Liquid Glass** (с переключением на светлую тему) для **Google Chrome**, **Яндекс Браузера**, **Microsoft Edge** и **Opera**.

- **Вход за 1 клик через Google (Gmail) или Яндекс ID** — аккаунт Modelseed, API-ключ и **+200 бесплатных кредитов** создаются автоматически (0 ручного копирования ключей).
- **Выбор любых моделей прямо на главном экране** (DeepSeek V4.1 Flash, GPT-6.2 Sol, GPT-6.3 Astra, Claude Sonnet 5.6, Claude Opus 5.6 [Kiro], Gemini 4 Carbon, DeepSeek V4 Pro + `/v1/models` и локальный Ollama).
- **Живой баланс кредитов + прямая кнопка пополнения** (СБП от 100 ₽ / карты РФ / USDT) в шапке каждого расширения.
- **152-ФЗ щит банков РФ и Госуслуг** (58+ доменов, **без `<all_urls>`**).

---

## Состав линейки (6 отдельных расширений · v0.3.0)

| # | Расширение | Назначение | Горячая клавиша |
| :-: | :--- | :--- | :-: |
| **1** | **[`hh-letter-ai`](extensions/hh-letter-ai/)** — *Отклик ИИ для hh.ru* | Читает открытую вакансию `hh.ru/vacancy/*` + локальное резюме → разбор совпадения навыков + персонализированное сопроводительное письмо → вставка черновика в 1 клик | `Alt+H` |
| **2** | **[`wb-ozon-reviews-ai`](extensions/wb-ozon-reviews-ai/)** — *WB & Ozon · ИИ-отзывы* | Разбор видимых отзывов Wildberries и Ozon в двух режимах: **«Покупателю»** (плюсы, брак, проверка в ПВЗ) и **«Селлеру · SEO»** (боли 1–3★ + заголовок/буллеты) | `Alt+W` |
| **3** | **[`ru-leads-csv`](extensions/ru-leads-csv/)** — *Лиды и ИИ · CSV* | Экспорт карточек Авито, 2ГИС, Яндекс Карт, WB и Ozon в **Excel CSV (UTF-8 BOM)** без дублей + **ИИ-скоринг B2B-лидов, поиск лучших цен, оффер для касания и свой ИИ-запрос** | `Alt+L` |
| **4** | **[`modelseed-ai-browser`](extensions/modelseed-ai-browser/)** — *Modelseed AI (Флагман)* | Боковая ИИ-панель (все топ-модели без VPN) + **интерактивный Агент на странице** (кликает, листает, находит ответы с подтверждением опасных шагов) + контекстное меню | `Alt+M` |
| **5** | **[`ru-study-ai`](extensions/ru-study-ai/)** — *ИИ-репетитор: тесты и задачи* | Пошаговый разбор онлайн-тестов, задач НМО, математики и **решение по скриншоту экрана (Vision-модели)** с формулами и объяснением | `Alt+S` |
| **6** | **[`ru-translate-ai`](extensions/ru-translate-ai/)** — *ИИ-переводчик и пересказ YouTube* | **Двуязычный встроенный ИИ-перевод сайтов** (под каждый абзац оригинала, замена DeepL без VPN) + перевод фрагментов/PDF + **пересказ видео YouTube и длинных статей с таймкодами** | `Alt+T` |

---

## Быстрая офлайн-установка (Chrome / Яндекс Браузер / Edge)

1. Скачайте нужный `*-offline.zip` из **Releases** (или соберите локально: `npm run build`).
2. Распакуйте архив в постоянную папку.
3. Откройте `chrome://extensions` (или `browser://extensions` / `edge://extensions`).
4. Включите **«Режим разработчика»** → **«Загрузить распакованное расширение»** → выберите папку с `manifest.json`.

## Локальная сборка и проверка (Node.js 18+, 0 зависимостей)

```bash
npm run icons   # перегенерировать PNG-иконки 16/32/48/128 для всех 6 расширений
npm test        # прогнать модульные тесты (152-ФЗ, CSV, SSE API, OAuth, валидация MV3)
npm run build   # собрать 12 ZIP-архивов: dist/store/*.zip (6 шт) и dist/offline/*.zip (6 шт)
```

- Политика конфиденциальности: [`PRIVACY.md`](PRIVACY.md)
- Комплект материалов для публикации в Chrome Web Store / Edge Add-ons: [`STORE_LISTING_KIT.md`](STORE_LISTING_KIT.md)
