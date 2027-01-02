import { checkUrlPrivacy } from '../core/privacy-152fz.js';
import { classifyPageAccess } from '../core/chat-flow.js';
import { buildCsv } from '../core/csv.js';
import { estimateCostRub, formatRubCost, streamChatCompletion } from '../core/api-client.js';
import { ensureHostPermission, getActiveTab, loadSettings, triggerCsvDownload } from '../core/chrome-helpers.js';
import { hydrateIcons, svgIcon } from '../core/icons.js';
import { renderMarkdownSafe } from '../core/markdown.js';
import {
  applyTheme,
  createBalanceController,
  isAuthConnected,
  mountAuthCard,
  mountModelPicker,
  mountThemeToggle,
  renderErrorBox,
} from '../core/modelseed-ui.js';
import { mountSettingsDrawer } from '../core/settings-drawer.js';

hydrateIcons();

const $ = (id) => document.getElementById(id);
const EXT_SLUG = 'ru-leads-csv';

let settings = await loadSettings({ model: 'DeepSeek-V4.1-Flash-1214' });
applyTheme(settings.theme);
let abortCtrl = null;
let tableState = { source: '', filename: 'leads', columns: [], rows: [] };

function injectedExtractRows() {
  const clean = (s) => String(s || '').replace(/\u00a0|\u2009/g, ' ').replace(/\s+/g, ' ').trim();
  const parseRub = (s) => {
    const m = String(s || '').replace(/\u00a0|\u2009|\s+/g, '').match(/(\d{2,10})₽|(\d{2,10})\s*руб/i);
    return m ? (m[1] || m[2]) : '';
  };
  const host = location.hostname.toLowerCase();
  const path = location.pathname.toLowerCase();
  const mockSource = (document.body?.dataset?.source || '').toLowerCase();

  if (host.includes('avito.ru') || mockSource === 'avito') {
    const rows = [];
    const seen = new Set();
    for (const card of document.querySelectorAll('[data-marker="item"]')) {
      const link = card.querySelector('a[data-marker="item-title"], a[itemprop="url"]');
      const url = link?.href?.split('?')[0] || '';
      const title = clean(link?.textContent || card.querySelector('[itemprop="name"]')?.textContent);
      if (!url || !title || seen.has(url)) continue;
      seen.add(url);
      const priceMeta = card.querySelector('meta[itemprop="price"]')?.getAttribute('content');
      const price = priceMeta && /^\d+$/.test(priceMeta) ? priceMeta : parseRub(card.innerText);
      const loc = clean(card.querySelector('[data-marker="item-address"], [class*="geo-root"]')?.textContent);
      const date = clean(card.querySelector('[data-marker="item-date"]')?.textContent);
      rows.push({ _k: url, title: title.slice(0, 180), price_rub: price, location: loc, date, url });
    }
    return {
      source: 'Avito',
      filename: 'avito-listings',
      columns: [
        { key: 'title', label: 'Название' },
        { key: 'price_rub', label: 'Цена (₽)' },
        { key: 'location', label: 'Город / Адрес' },
        { key: 'date', label: 'Дата' },
        { key: 'url', label: 'Ссылка' },
      ],
      rows,
    };
  }

  if (host.includes('2gis.') || mockSource === '2gis') {
    const rows = [];
    const seen = new Set();
    for (const a of document.querySelectorAll('a[href*="/firm/"]')) {
      const url = a.href.split('?')[0];
      const name = clean(a.textContent);
      if (!url || !name || name.length < 2 || seen.has(url)) continue;
      const card = a.closest('[data-firm-card]') || a.closest('div[class]')?.parentElement?.parentElement || a.parentElement?.parentElement;
      const raw = (card?.innerText || '').trim();
      const lines = raw.split(/\r?\n/).map(clean).filter(Boolean);
      const ratingM = raw.match(/\b([1-5][.,]\d)\b/);
      const revM = raw.match(/(\d[\d\s]*\s*оцен\S*|\d[\d\s]*\s*отзыв\S*)/i);
      const phoneM = raw.match(/(\+7|8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-()]*\d{2}[\s\-()]*\d{2}/);
      const category = lines[1] && lines[1] !== name ? lines[1] : '';
      const address = lines.find((l) => /ул\.|пр\.|просп|д\.|корп|этаж|шоссе|наб\.|бул\./i.test(l)) || lines[2] || '';
      seen.add(url);
      rows.push({
        _k: url,
        name: name.slice(0, 140),
        category: category.slice(0, 120),
        rating: ratingM ? ratingM[1].replace(',', '.') : '',
        reviews: revM ? revM[1] : '',
        phone: phoneM ? phoneM[0] : '',
        address: address.slice(0, 180),
        url,
      });
    }
    return {
      source: '2ГИС',
      filename: '2gis-leads',
      columns: [
        { key: 'name', label: 'Организация' },
        { key: 'category', label: 'Рубрика' },
        { key: 'rating', label: 'Рейтинг' },
        { key: 'reviews', label: 'Отзывы' },
        { key: 'phone', label: 'Телефон' },
        { key: 'address', label: 'Адрес' },
        { key: 'url', label: 'Ссылка' },
      ],
      rows,
    };
  }

  if ((host.includes('yandex.') && path.startsWith('/maps')) || mockSource === 'yandex-maps') {
    const rows = [];
    const seen = new Set();
    for (const card of document.querySelectorAll('.search-business-snippet-view, li.search-snippet-view')) {
      const titleEl = card.querySelector('.search-business-snippet-view__title, a[href*="/maps/org/"]');
      const link = card.querySelector('a[href*="/maps/org/"]');
      const name = clean(titleEl?.textContent);
      const url = link?.href?.split('?')[0] || '';
      const key = url || name;
      if (!name || seen.has(key)) continue;
      seen.add(key);
      const category = clean(card.querySelector('.search-business-snippet-view__category')?.textContent);
      const rating = clean(card.querySelector('.business-rating-badge-view__rating-text')?.textContent).replace(',', '.');
      const reviews = clean(card.querySelector('.business-rating-amount-view')?.textContent);
      const address = clean(card.querySelector('.search-business-snippet-view__address')?.textContent);
      const hours = clean(card.querySelector('.business-working-status-view')?.textContent);
      const phoneM = (card.innerText || '').match(/(\+7|8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-()]*\d{2}[\s\-()]*\d{2}/);
      rows.push({
        _k: key, name, category, rating, reviews, phone: phoneM ? phoneM[0] : '', address, hours, url,
      });
    }
    return {
      source: 'Яндекс Карты',
      filename: 'yandex-maps-leads',
      columns: [
        { key: 'name', label: 'Организация' },
        { key: 'category', label: 'Категория' },
        { key: 'rating', label: 'Рейтинг' },
        { key: 'reviews', label: 'Оценки' },
        { key: 'phone', label: 'Телефон' },
        { key: 'address', label: 'Адрес' },
        { key: 'hours', label: 'Часы' },
        { key: 'url', label: 'Ссылка' },
      ],
      rows,
    };
  }

  if (host.includes('wildberries.ru')) {
    const rows = [];
    const seen = new Set();
    for (const card of document.querySelectorAll('article.product-card, article[data-nm-id]')) {
      const link = card.querySelector('a.product-card__link, a[href*="/catalog/"]');
      const url = link?.href?.split('?')[0] || '';
      if (!url || seen.has(url)) continue;
      const brand = clean(card.querySelector('.product-card__brand')?.textContent);
      const title = clean(card.querySelector('.product-card__name')?.textContent).replace(/^\/\s*/, '') || clean(link?.getAttribute('aria-label'));
      if (!title) continue;
      seen.add(url);
      const price = parseRub(card.querySelector('.price__lower-price, ins')?.textContent || card.innerText);
      const rating = clean(card.querySelector('.address-rate-mini')?.textContent).replace(',', '.');
      rows.push({ _k: url, brand, title: title.slice(0, 180), price_rub: price, rating, url });
    }
    return {
      source: 'Wildberries',
      filename: 'wildberries-items',
      columns: [
        { key: 'brand', label: 'Бренд' },
        { key: 'title', label: 'Товар' },
        { key: 'price_rub', label: 'Цена (₽)' },
        { key: 'rating', label: 'Рейтинг' },
        { key: 'url', label: 'Ссылка' },
      ],
      rows,
    };
  }

  if (host.includes('ozon.ru')) {
    const rows = [];
    const seen = new Set();
    for (const a of document.querySelectorAll('a[href*="/product/"]')) {
      const url = a.href.split('?')[0];
      if (!url || seen.has(url)) continue;
      const tile = a.closest('[data-index], article') || a.parentElement?.parentElement;
      if (!tile) continue;
      const raw = (tile.innerText || '').trim();
      const lines = raw.split(/\r?\n/).map(clean).filter(Boolean);
      const title = lines.find((l) => l.length >= 10 && !/₽|отзыв|баллов|доставит|скидка/i.test(l)) || clean(a.textContent);
      if (!title) continue;
      seen.add(url);
      const price = parseRub(raw);
      const rm = raw.match(/\b([1-5][.,]\d)\b/);
      rows.push({ _k: url, title: title.slice(0, 180), price_rub: price, rating: rm ? rm[1].replace(',', '.') : '', url });
    }
    return {
      source: 'Ozon',
      filename: 'ozon-items',
      columns: [
        { key: 'title', label: 'Товар' },
        { key: 'price_rub', label: 'Цена (₽)' },
        { key: 'rating', label: 'Рейтинг' },
        { key: 'url', label: 'Ссылка' },
      ],
      rows,
    };
  }

  const tbl = [...document.querySelectorAll('table')].find((t) => t.offsetParent !== null && t.querySelectorAll('tr').length >= 2);
  if (tbl) {
    const trs = [...tbl.querySelectorAll('tr')];
    const columns = [...trs[0].children].map((c, idx) => ({ key: `c${idx}`, label: clean(c.innerText) || `Колонка ${idx + 1}` }));
    const rows = trs.slice(1, 201).map((tr, rIdx) => {
      const obj = { _k: `row-${rIdx}` };
      [...tr.children].forEach((td, idx) => { obj[`c${idx}`] = clean(td.innerText); });
      return obj;
    });
    return { source: host, filename: 'web-table', columns, rows };
  }
  return { source: host, filename: 'leads', columns: [], rows: [] };
}

function showToast(text) {
  const el = $('auth-toast');
  el.textContent = '';
  el.append(svgIcon('check', 14), document.createTextNode(text));
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4500);
}

const themeCtrl = mountThemeToggle($('btn-theme'), () => settings, (t) => { settings.theme = t; });

const balanceCtrl = createBalanceController({
  balanceEl: $('balance-pill'),
  topupEl: $('btn-topup'),
  extSlug: EXT_SLUG,
  getSettings: () => settings,
});

const modelPicker = mountModelPicker({
  container: $('model-picker'),
  getSettings: () => settings,
  onModelChange: (nextModel) => { settings.model = nextModel; },
});

const drawer = mountSettingsDrawer({
  container: $('settings-root'),
  settings,
  utmCampaign: EXT_SLUG,
  onSave: (next, extraModels) => {
    settings = { ...settings, ...next };
    if (extraModels?.length) modelPicker.setExtraModels(extraModels);
    themeCtrl.sync();
    modelPicker.sync();
    authCard.sync();
    balanceCtrl.refresh();
    inspectTab();
  },
});

const authCard = mountAuthCard({
  container: $('auth-card'),
  extSlug: EXT_SLUG,
  extLabel: 'Modelseed · Лиды и ИИ CSV',
  headline: 'ИИ-скоринг лидов и выгрузка CSV',
  subtitle: 'Сбор CSV доступен сразу.',
  getSettings: () => settings,
  onConnected: async (partial) => {
    settings = { ...settings, ...partial };
    const bal = await balanceCtrl.refresh();
    const who = settings.accountEmail || settings.accountName || 'Modelseed';
    const balTxt = bal ? ` · ${bal.remainingCredits.toLocaleString('ru-RU')} кред.` : '';
    showToast(`Подключён аккаунт ${who}${balTxt}`);
  },
  onOpenSettings: () => drawer.open(settings),
});

function getFilteredRows() {
  const q = $('filter-input').value.trim().toLowerCase();
  if (!q) return tableState.rows;
  return tableState.rows.filter((row) =>
    tableState.columns.some((c) => String(row[c.key] || '').toLowerCase().includes(q))
  );
}

function renderTable() {
  const rows = getFilteredRows();
  const hasData = tableState.rows.length > 0;
  $('count-pill').textContent = `${tableState.rows.length} строк`;
  $('btn-export-csv').disabled = rows.length === 0;
  $('btn-copy-tsv').disabled = rows.length === 0;
  $('btn-ai-deals').disabled = rows.length === 0;
  $('btn-ai-leads').disabled = rows.length === 0;
  $('btn-ai-offer').disabled = rows.length === 0;
  $('btn-ai-custom').disabled = rows.length === 0;
  $('table-card').classList.toggle('hidden', !hasData);
  if (!hasData) return;

  $('visible-count').textContent = `${rows.length} из ${tableState.rows.length}`;
  const tbl = $('preview-table');
  tbl.textContent = '';

  const previewCols = tableState.columns.slice(0, 4);
  const thead = document.createElement('thead');
  const htr = document.createElement('tr');
  for (const col of previewCols) {
    const th = document.createElement('th');
    th.textContent = col.label;
    htr.appendChild(th);
  }
  thead.appendChild(htr);

  const tbody = document.createElement('tbody');
  for (const row of rows.slice(0, 80)) {
    const tr = document.createElement('tr');
    for (const col of previewCols) {
      const td = document.createElement('td');
      const val = String(row[col.key] || '');
      td.textContent = val.length > 55 ? `${val.slice(0, 52)}…` : val;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  tbl.append(thead, tbody);
}

async function execOnTab(tab, func, args = []) {
  const call = () =>
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func,
      ...(args.length ? { args } : {}),
    });
  try {
    return await call();
  } catch (err) {
    if (/Cannot access contents of|permission/i.test(String(err?.message || '')) && tab.url) {
      const ok = await ensureHostPermission(tab.url);
      if (ok) return await call();
    }
    throw err;
  }
}

let inspectSeq = 0;

async function inspectTab() {
  const seq = ++inspectSeq;
  const tab = await getActiveTab();
  if (seq !== inspectSeq) return tab?.url ? tab : null;
  const url = tab?.url || '';
  const privacy = checkUrlPrivacy(url, { mode: settings.privacyMode });
  const access = classifyPageAccess(tab, privacy);
  const dot = $('context-dot');
  if (!access.allowed) {
    const isPrivacyBlock = access.reason === 'privacy_152fz';
    dot.className = isPrivacyBlock ? 'context-dot danger' : 'context-dot warn';
    $('tab-status').textContent = isPrivacyBlock
      ? `152-ФЗ: ${privacy.host}`
      : access.reason === 'permission_required'
        ? 'Откройте сайт и нажмите Alt+L для доступа'
        : `Внутренняя страница (${privacy.host || 'browser'})`;
    $('source-badge').textContent = isPrivacyBlock ? '152-ФЗ' : 'По клику';
    $('source-badge').className = isPrivacyBlock ? 'badge danger' : 'badge warn';
    $('btn-collect').disabled = isPrivacyBlock;
    return null;
  }
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  const h = parsed.hostname.toLowerCase();
  $('tab-status').textContent = `${h}${parsed.pathname.slice(0, 26)}`;
  $('btn-collect').disabled = false;

  if (h.includes('avito.ru') || parsed.pathname.includes('/avito')) { dot.className = 'context-dot ok'; $('source-badge').textContent = 'Avito'; $('source-badge').className = 'badge ok'; }
  else if (h.includes('2gis.') || parsed.pathname.includes('/2gis')) { dot.className = 'context-dot ok'; $('source-badge').textContent = '2ГИС'; $('source-badge').className = 'badge ok'; }
  else if ((h.includes('yandex.') && parsed.pathname.startsWith('/maps')) || parsed.pathname.includes('/yandex-maps')) { dot.className = 'context-dot ok'; $('source-badge').textContent = 'Яндекс Карты'; $('source-badge').className = 'badge ok'; }
  else if (h.includes('wildberries') || h.includes('ozon')) { dot.className = 'context-dot ok'; $('source-badge').textContent = 'Маркетплейс'; $('source-badge').className = 'badge ok'; }
  else { dot.className = 'context-dot'; $('source-badge').textContent = 'Таблица'; $('source-badge').className = 'badge'; }
  return tab;
}

$('btn-collect').addEventListener('click', async () => {
  const tab = await inspectTab();
  if (!tab) {
    $('collect-note').textContent = 'Нет доступа к текущей вкладке. Откройте Авито, 2ГИС, Яндекс Карты или таблицу и нажмите Alt+L.';
    return;
  }
  try {
    const [{ result }] = await execOnTab(tab, injectedExtractRows);
    if (!result || !result.rows.length) {
      $('collect-note').textContent = 'Карточки не найдены. Откройте выдачу поиска (Авито, 2ГИС, Яндекс Карты) и прокрутите список.';
      return;
    }
    if (tableState.source && tableState.source !== result.source) {
      tableState = { source: result.source, filename: result.filename, columns: result.columns, rows: [] };
    } else if (!tableState.source) {
      tableState = { source: result.source, filename: result.filename, columns: result.columns, rows: [] };
    }
    const existingKeys = new Set(tableState.rows.map((r) => r._k));
    let added = 0;
    for (const row of result.rows) {
      if (!existingKeys.has(row._k)) {
        existingKeys.add(row._k);
        tableState.rows.push(row);
        added++;
      }
    }
    $('collect-note').textContent = `${result.source}: добавлено ${added} строк (всего ${tableState.rows.length}). Можно скачать CSV или запустить ИИ ниже.`;
    renderTable();
  } catch (err) {
    $('collect-note').textContent = `Ошибка сбора: ${err.message}`;
  }
});

$('btn-clear').addEventListener('click', () => {
  tableState = { source: '', filename: 'leads', columns: [], rows: [] };
  $('collect-note').textContent = 'Таблица очищена.';
  $('ai-box').classList.add('hidden');
  renderTable();
});

$('filter-input').addEventListener('input', () => renderTable());

$('btn-export-csv').addEventListener('click', () => {
  const rows = getFilteredRows();
  if (!rows.length) return;
  const csv = buildCsv(tableState.columns, rows, { delimiter: ';', includeBom: true });
  triggerCsvDownload(csv, tableState.filename);
  $('collect-note').textContent = `Скачан CSV (${rows.length} строк, UTF-8 BOM для Excel).`;
});

$('btn-copy-tsv').addEventListener('click', async () => {
  const rows = getFilteredRows();
  if (!rows.length) return;
  const tsv = buildCsv(tableState.columns, rows, { delimiter: '\t', includeBom: false });
  await navigator.clipboard.writeText(tsv);
  $('btn-copy-tsv').textContent = '';
  $('btn-copy-tsv').appendChild(svgIcon('check', 13));
  setTimeout(() => {
    $('btn-copy-tsv').textContent = '';
    $('btn-copy-tsv').appendChild(svgIcon('copy', 13));
  }, 1400);
});

async function runTableAi(kind, customQuery = '') {
  if (!isAuthConnected(settings)) {
    authCard.focus();
    return;
  }
  const rows = getFilteredRows().slice(0, 60);
  if (!rows.length) return;

  const compactCsv = buildCsv(tableState.columns, rows, { delimiter: ' | ', includeBom: false });
  const systemPrompt = customQuery
    ? 'Ты — аналитик таблиц, цен и B2B-лидов на рынке РФ. Отвечай строго по таблице, кратко и структурированно на русском.'
    : kind === 'deals'
      ? 'Ты — аналитик рынка и цен (Авито / маркетплейсы РФ). Выдели:\n## Медианная цена и разброс\n## ТОП-5 самых выгодных вариантов\n## Подозрительные / риски'
      : kind === 'offer'
        ? 'Ты — B2B-продажник. По списку компаний напиши:\n## 2 коротких неспамных сообщения для Telegram / WhatsApp\n## Персонализация для ТОП-3 компаний'
        : 'Ты — B2B-маркетолог и SDR. По таблице компаний из 2ГИС / Яндекс Карт:\n## Приоритет A / B (по рейтингу, отзывам, телефону)\n## ТОП-5 перспективных компаний\n## Короткий оффер для первого касания';

  const box = $('ai-box');
  box.classList.remove('hidden');
  $('ai-cost-pill').classList.add('hidden');
  $('btn-ai-stop').classList.remove('hidden');
  renderMarkdownSafe(box, 'Анализирую собранную таблицу…');
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  abortCtrl = new AbortController();
  try {
    const res = await streamChatCompletion({
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
      model: settings.model,
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            `ИСТОЧНИК: ${tableState.source} (строк: ${rows.length})`,
            customQuery ? `ЗАДАЧА: ${customQuery}` : '',
            `\n${compactCsv}`,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ],
      signal: abortCtrl.signal,
      onDelta: (_d, full) => renderMarkdownSafe(box, full),
    });
    renderMarkdownSafe(box, res.text);
    if (res.usage) {
      const rub = estimateCostRub(settings.model, res.usage.prompt_tokens, res.usage.completion_tokens);
      const c = formatRubCost(rub);
      const tok = (res.usage.prompt_tokens || 0) + (res.usage.completion_tokens || 0);
      $('ai-cost-pill').textContent = c ? `${c} · ${tok} ток.` : `${tok} ток.`;
      $('ai-cost-pill').classList.remove('hidden');
    }
    balanceCtrl.refresh();
  } catch (err) {
    renderErrorBox(box, err, EXT_SLUG);
  } finally {
    abortCtrl = null;
    $('btn-ai-stop').classList.add('hidden');
  }
}

$('btn-ai-deals').addEventListener('click', () => runTableAi('deals'));
$('btn-ai-leads').addEventListener('click', () => runTableAi('leads'));
$('btn-ai-offer').addEventListener('click', () => runTableAi('offer'));
$('btn-ai-custom').addEventListener('click', () => {
  const q = $('ai-custom-input').value.trim();
  if (q) runTableAi('custom', q);
});
$('ai-custom-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const q = $('ai-custom-input').value.trim();
    if (q) runTableAi('custom', q);
  }
});
$('btn-ai-stop').addEventListener('click', () => abortCtrl?.abort());
$('btn-settings').addEventListener('click', () => drawer.open(settings));

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'REFRESH_TAB_ACCESS') inspectTab();
});

chrome.tabs.onActivated?.addListener(() => inspectTab());
chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.status === 'complete' || info.url) inspectTab(); });

inspectTab();
balanceCtrl.refresh();
