# Modelseed Chrome Extensions (MV3) — 4 независимых расширения для Chrome, Яндекс Браузера и Edge

[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-38bdf8.svg)](extensions/modelseed-ai-browser/manifest.json)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-a78bfa.svg)](package.json)

Четыре узкоспециализированных расширения с открытым исходным кодом (MIT) для **Google Chrome**, **Яндекс Браузера**, **Microsoft Edge** и **Opera**. Каждое расширение решает ровно одну задачу, поддерживает **вход за 1 клик через Google (Gmail) или Яндекс ID** (аккаунт Modelseed и API-ключ создаются автоматически с **+200 бесплатными кредитами**), выбор любых ИИ-моделей прямо на главном экране, живой баланс кредитов, прямую кнопку пополнения и встроенный **152-ФЗ щит банков РФ и Госуслуг** (58+ доменов, **без `<all_urls>`**).

---

## Состав линейки (4 отдельных расширения)

| # | Расширение | Назначение | Горячая клавиша | Нужен ли API-ключ |
| :-: | :--- | :--- | :-: | :--- |
| **1** | **[`hh-letter-ai`](extensions/hh-letter-ai/)** — *ИИ-письмо для hh.ru* | Читает открытую вакансию `hh.ru/vacancy/*` + локальное резюме → разбор совпадения навыков + персонализированное сопроводительное письмо → вставка черновика в 1 клик (отправку подтверждает человек) | `Alt+H` | Modelseed (200 кред. бесплатно) / свой ключ / Ollama |
| **2** | **[`wb-ozon-reviews-ai`](extensions/wb-ozon-reviews-ai/)** — *WB & Ozon · ИИ-отзывы* | Читает видимую карточку и отзывы на Wildberries / Ozon → два режима: **«Покупателю»** (плюсы, минусы, брак, вердикт) и **«Селлеру»** (ТОП-5 болей 1–3★ + SEO-заголовок и буллеты) | `Alt+W` | Modelseed / свой ключ / Ollama |
| **3** | **[`ru-leads-csv`](extensions/ru-leads-csv/)** — *Лиды и ИИ-анализ (Авито / 2ГИС / Карты → CSV)* | Экспорт видимых объявлений и организаций (Авито, 2ГИС, Яндекс Карты, WB, Ozon) с дедупликацией в **Excel CSV (UTF-8 BOM, `;`)** + встроенный **ИИ-скоринг B2B-лидов, поиск лучших цен/сделок, генерация холодного оффера и свой ИИ-запрос по таблице** с выбором модели | `Alt+L` | Вход через Google / Яндекс (+200 кред. Modelseed) или Ollama; сбор CSV доступен сразу |
| **4** | **[`modelseed-ai-browser`](extensions/modelseed-ai-browser/)** — *Modelseed AI (Флагман)* | Тихая ИИ-боковая панель (Claude 5.6, GPT-6.2/6.3, DeepSeek V4.1, Gemini 4 без VPN) + **интерактивный Агент на странице** (кликает, заполняет формы, листает и отвечает с обязательным подтверждением опасных действий и 152-ФЗ щитом) | `Alt+M` | Modelseed (200 кред. бесплатно) / свой ключ / Ollama |

> **Бесплатный старт без VPN в РФ:** получите **200+ бесплатных тест-кредитов** на [console.modelseed.dev](https://console.modelseed.dev/sign-up?tool=chrome-extensions&utm_source=github&utm_medium=readme) (оплата по СБП от 100 ₽ или USDT, ~0,05–0,20 ₽ за запрос на DeepSeek V4.1 / GPT-6.2 Sol).

---

## Быстрая офлайн-установка из GitHub Releases (Chrome / Яндекс Браузер / Edge)

1. Скачайте нужный `*-offline.zip` из раздела **Releases** (или соберите локально: `npm run build`).
2. Распакуйте архив в постоянную папку.
3. Откройте страницу расширений:
   - **Chrome:** `chrome://extensions`
   - **Яндекс Браузер:** `browser://extensions`
   - **Microsoft Edge:** `edge://extensions`
4. Включите **«Режим разработчика»** → **«Загрузить распакованное расширение»** → выберите папку с `manifest.json`.

---

## Локальная сборка и проверка (Node.js 18+, 0 зависимостей)

```bash
npm run icons   # перегенерировать PNG-иконки 16/32/48/128 для всех 4 расширений
npm test        # прогнать все модульные тесты (152-ФЗ, CSV, SSE API, валидация MV3)
npm run build   # собрать dist/store/*-store.zip (для Chrome/Edge Store) и dist/offline/*-offline.zip (для GitHub Releases)
```

- Подробная политика конфиденциальности: [`PRIVACY.md`](PRIVACY.md)
- Материалы для публикации в Chrome Web Store и Microsoft Edge Add-ons: [`STORE_LISTING_KIT.md`](STORE_LISTING_KIT.md)
