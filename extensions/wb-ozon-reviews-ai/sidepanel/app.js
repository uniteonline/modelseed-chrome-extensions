import { checkUrlPrivacy } from '../core/privacy-152fz.js';
import {
  estimateCostRub,
  fetchBalance,
  formatRubCost,
  humanizeApiError,
  streamChatCompletion,
} from '../core/api-client.js';
import { getActiveTab, loadSettings } from '../core/chrome-helpers.js';
import { renderMarkdownSafe } from '../core/markdown.js';
import { mountSettingsDrawer } from '../core/settings-drawer.js';

const $ = (id) => document.getElementById(id);

let settings = await loadSettings({ model: 'DeepSeek-V4.1-Flash-1214' });
let mode = 'buyer'; // 'buyer' | 'seller'
let abortCtrl = null;
let cachedProduct = null;
let lastOutput = '';

function injectedReadMarketplaceProduct() {
  const clean = (s) => String(s || '').replace(/\u00a0|\u2009/g, ' ').replace(/\s+/g, ' ').trim();
  const host = location.hostname.toLowerCase();
  const marketplace = host.includes('wildberries') ? 'Wildberries' : host.includes('ozon') ? 'Ozon' : host;
  const title = clean(document.querySelector('h1')?.innerText) || clean(document.title);
  const body = (document.body?.innerText || '').replace(/\u00a0|\u2009/g, ' ');
  const priceMatch = body.match(/(\d[\d\s]{1,9})\s*₽/);
  const priceRub = priceMatch ? priceMatch[1].replace(/\s+/g, '') : '';
  const ratingMatch = body.match(/\b([1-5][.,]\d)\b/);
  const rating = ratingMatch ? ratingMatch[1].replace(',', '.') : '';

  const reviewSelectors = [
    '.comments__item',
    '.feedback__item',
    '[data-widget="webListReviews"] [data-review-uuid]',
    '[class*="feedback__text"]',
    '[class*="review-item"]',
    '[class*="review"]',
  ];
  const reviews = new Set();
  for (const sel of reviewSelectors) {
    for (const el of document.querySelectorAll(sel)) {
      const txt = clean(el.innerText);
      if (txt.length >= 25 && txt.length <= 1200) reviews.add(txt);
      if (reviews.size >= 30) break;
    }
    if (reviews.size >= 30) break;
  }
  return {
    marketplace,
    url: location.href,
    title: title.slice(0, 260),
    priceRub,
    rating,
    reviews: [...reviews].slice(0, 30),
    snippet: body.replace(/\n{3,}/g, '\n\n').trim().slice(0, 9500),
  };
}

function setMode(next) {
  mode = next;
  $('mode-buyer').classList.toggle('active', mode === 'buyer');
  $('mode-seller').classList.toggle('active', mode === 'seller');
  $('btn-analyze').textContent =
    mode === 'buyer'
      ? '📊 Разобрать плюсы, минусы и брак'
      : '📦 Извлечь боли 1–3★ и улучшить SEO карточки';
}
$('mode-buyer').addEventListener('click', () => setMode('buyer'));
$('mode-seller').addEventListener('click', () => setMode('seller'));

async function refreshBalance() {
  const pill = $('balance-pill');
  if (!settings.apiKey || settings.provider === 'ollama') {
    pill.classList.add('hidden');
    return;
  }
  const bal = await fetchBalance({ baseUrl: settings.baseUrl, apiKey: settings.apiKey });
  if (bal) {
    pill.textContent = `${bal.remainingCredits.toLocaleString('ru-RU')} кред.`;
    pill.className = `pill ${bal.remainingCredits > 50 ? 'ok' : 'warn'}`;
    pill.classList.remove('hidden');
  }
}

function syncKeyBanner() {
  $('no-key-card').classList.toggle('hidden', !(settings.provider !== 'ollama' && !settings.apiKey));
}

async function inspectTab() {
  const tab = await getActiveTab();
  const url = tab?.url || '';
  const privacy = checkUrlPrivacy(url, { mode: settings.privacyMode });
  if (privacy.blocked) {
    $('tab-status').textContent = `⛔ 152-ФЗ: ${privacy.host || 'внутренняя вкладка'}`;
    $('mp-badge').textContent = 'Защищено';
    $('mp-badge').className = 'pill danger';
    $('product-summary').textContent = 'Кабинеты селлеров (seller.wb/ozon), банки и гос-порталы закрыты щитом 152-ФЗ.';
    $('btn-analyze').disabled = true;
    return null;
  }

  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  const h = parsed.hostname.toLowerCase();
  const isWb = h === 'wildberries.ru' || h.endsWith('.wildberries.ru');
  const isOzon = h === 'ozon.ru' || h.endsWith('.ozon.ru');
  $('tab-status').textContent = `${h}${parsed.pathname.slice(0, 30)}`;
  $('btn-analyze').disabled = !(isWb || isOzon);

  if (isWb || isOzon) {
    $('mp-badge').textContent = isWb ? 'Wildberries ✓' : 'Ozon ✓';
    $('mp-badge').className = 'pill ok';
    $('product-summary').textContent = tab.title || 'Готово к разбору карточки.';
    return tab;
  }
  $('mp-badge').textContent = 'Нужен WB / Ozon';
  $('mp-badge').className = 'pill warn';
  $('product-summary').textContent = 'Откройте страницу товара на wildberries.ru или ozon.ru.';
  return null;
}

async function runAnalysis(customQuestion = '') {
  if (settings.provider !== 'ollama' && !settings.apiKey) {
    drawer.open(settings);
    return;
  }
  const tab = await inspectTab();
  if (!tab) return;

  let product = cachedProduct;
  if (!customQuestion || !product || product.url !== tab.url) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: injectedReadMarketplaceProduct,
      });
      product = result;
      cachedProduct = result;
    } catch (err) {
      $('result-wrap').classList.remove('hidden');
      renderMarkdownSafe($('result-box'), `Ошибка чтения карточки: ${err.message}`);
      return;
    }
  }

  $('product-summary').textContent = `${product.title}${product.priceRub ? ' · ' + product.priceRub + ' ₽' : ''} (найдено отзывов на экране: ${product.reviews.length})`;

  const systemPrompt = customQuestion
    ? 'Ты — эксперт по товарам на Wildberries и Ozon. Отвечай строго на основе данных карточки и отзывов покупателей. Если факта нет в тексте — честно скажи об этом.'
    : mode === 'buyer'
      ? `Ты — независимый аналитик отзывов Wildberries и Ozon для покупателя.
Дай структурированный честный разбор на русском:
## Главный вердикт (брать / с оговорками / пропустить)
## Реальные плюсы (по отзывам)
## Главные минусы и частый брак (маломерит, комплектация, упаковка, поломки)
## На что проверить в ПВЗ перед выкупом
Пиши кратко, без воды, только по фактам со страницы.`
      : `Ты — сильный e-commerce стратег и SEO-специалист по Wildberries и Ozon.
Дай разбор карточки конкурента / товара для селлера:
## ТОП-5 болей покупателей из негативных отзывов (1–3★)
## Что улучшить в товаре, инфографике и упаковке
## Улучшенный SEO-заголовок и 5 продающих буллетов
## Готовые ответы на главные возражения клиентов`;

  const userPrompt = [
    `МАРКЕТПЛЕЙС: ${product.marketplace}`,
    `ТОВАР: ${product.title}`,
    product.priceRub ? `ЦЕНА: ${product.priceRub} ₽` : '',
    product.rating ? `РЕЙТИНГ: ${product.rating}` : '',
    product.reviews.length
      ? `\nВИДИМЫЕ ОТЗЫВЫ (${product.reviews.length}):\n${product.reviews.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
      : '\n(Отзывы ещё не подгружены в DOM — используй текст карточки ниже и напомни пользователю прокрутить до блока отзывов, если нужен более глубокий срез.)',
    `\nТЕКСТ КАРТОЧКИ:\n${product.snippet}`,
    customQuestion ? `\nВОПРОС ПОЛЬЗОВАТЕЛЯ: ${customQuestion}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  $('result-wrap').classList.remove('hidden');
  $('cost-pill').classList.add('hidden');
  $('btn-analyze').disabled = true;
  $('btn-ask').disabled = true;
  $('btn-stop').classList.remove('hidden');
  lastOutput = '';
  renderMarkdownSafe($('result-box'), 'Анализирую карточку и отзывы…');

  abortCtrl = new AbortController();
  try {
    const res = await streamChatCompletion({
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
      model: settings.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      signal: abortCtrl.signal,
      onDelta: (_d, full) => {
        lastOutput = full;
        renderMarkdownSafe($('result-box'), full);
      },
    });
    lastOutput = res.text || lastOutput;
    renderMarkdownSafe($('result-box'), lastOutput);
    if (res.usage) {
      const rub = estimateCostRub(settings.model, res.usage.prompt_tokens, res.usage.completion_tokens);
      const c = formatRubCost(rub);
      const tok = (res.usage.prompt_tokens || 0) + (res.usage.completion_tokens || 0);
      $('cost-pill').textContent = c ? `${c} · ${tok} ток.` : `${tok} ток.`;
      $('cost-pill').classList.remove('hidden');
    }
    refreshBalance();
  } catch (err) {
    renderMarkdownSafe($('result-box'), `⚠️ ${humanizeApiError(err)}`);
  } finally {
    abortCtrl = null;
    $('btn-analyze').disabled = false;
    $('btn-ask').disabled = false;
    $('btn-stop').classList.add('hidden');
  }
}

const drawer = mountSettingsDrawer({
  container: $('settings-root'),
  settings,
  utmCampaign: 'wb-ozon-reviews-ai',
  onSave: (next) => {
    settings = { ...settings, ...next };
    syncKeyBanner();
    refreshBalance();
    inspectTab();
  },
});

$('btn-settings').addEventListener('click', () => drawer.open(settings));
$('btn-open-settings-cta').addEventListener('click', () => drawer.open(settings));
$('btn-refresh-tab').addEventListener('click', () => inspectTab());
$('btn-analyze').addEventListener('click', () => runAnalysis());
$('btn-ask').addEventListener('click', () => {
  const q = $('followup-input').value.trim();
  if (q) runAnalysis(q);
});
$('followup-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const q = $('followup-input').value.trim();
    if (q) runAnalysis(q);
  }
});
$('btn-stop').addEventListener('click', () => abortCtrl?.abort());
$('btn-copy').addEventListener('click', async () => {
  if (!lastOutput) return;
  await navigator.clipboard.writeText(lastOutput);
  $('btn-copy').textContent = '✓';
  setTimeout(() => { $('btn-copy').textContent = '📋'; }, 1400);
});

chrome.tabs.onActivated?.addListener(() => { cachedProduct = null; inspectTab(); });
chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.status === 'complete') { cachedProduct = null; inspectTab(); } });

syncKeyBanner();
inspectTab();
refreshBalance();
