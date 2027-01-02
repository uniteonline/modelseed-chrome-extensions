import { checkUrlPrivacy } from '../core/privacy-152fz.js';
import { classifyPageAccess } from '../core/chat-flow.js';
import { estimateCostRub, formatRubCost, streamChatCompletion } from '../core/api-client.js';
import { ensureHostPermission, getActiveTab, loadSettings } from '../core/chrome-helpers.js';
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
const EXT_SLUG = 'wb-ozon-reviews-ai';

let settings = await loadSettings({ model: 'DeepSeek-V4.1-Flash-1214' });
applyTheme(settings.theme);
let mode = 'buyer';
let abortCtrl = null;
let cachedProduct = null;
let lastOutput = '';

function injectedReadMarketplaceProduct() {
  const clean = (s) => String(s || '').replace(/\u00a0|\u2009/g, ' ').replace(/\s+/g, ' ').trim();
  const host = location.hostname.toLowerCase();
  const marketplace = host.includes('wildberries')
    ? 'Wildberries'
    : host.includes('ozon')
      ? 'Ozon'
      : document.body?.dataset?.marketplace || host;
  const title = clean(document.querySelector('h1')?.innerText) || clean(document.title);
  const body = (document.body?.innerText || '').replace(/\u00a0|\u2009/g, ' ');
  const priceMatch = body.match(/(\d[\d\s]{1,9})\s*₽/);
  const priceRub = priceMatch ? priceMatch[1].replace(/\s+/g, '') : '';
  const ratingMatch =
    body.match(/(?:рейтинг|оценка|★)\s*[:·]?\s*([1-5][.,]\d)(?![\dа-яА-Яa-zA-Z])/i) ||
    body.match(/(?<![\d.,])([1-5][.,]\d)(?![\dа-яА-Яa-zA-Z])/);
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

function showToast(text) {
  const el = $('auth-toast');
  el.textContent = '';
  el.append(svgIcon('check', 14), document.createTextNode(text));
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4500);
}

function setMode(next) {
  mode = next;
  $('mode-buyer').classList.toggle('active', mode === 'buyer');
  $('mode-seller').classList.toggle('active', mode === 'seller');
  $('btn-analyze-label').textContent =
    mode === 'buyer'
      ? 'Разобрать отзывы и брак'
      : 'Извлечь боли 1–3★ и SEO карточки';
}
$('mode-buyer').addEventListener('click', () => setMode('buyer'));
$('mode-seller').addEventListener('click', () => setMode('seller'));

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
  extLabel: 'Modelseed · WB & Ozon ИИ',
  headline: 'Честный разбор отзывов WB и Ozon',
  subtitle: '~0,08 ₽ за разбор.',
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
        ? 'Откройте товар WB / Ozon и нажмите Alt+W'
        : `Внутренняя страница (${privacy.host || 'browser'})`;
    $('mp-badge').textContent = isPrivacyBlock ? '152-ФЗ' : 'По клику';
    $('mp-badge').className = isPrivacyBlock ? 'badge danger' : 'badge warn';
    $('product-summary').textContent = isPrivacyBlock
      ? 'Кабинеты seller.wb / seller.ozon и банки защищены щитом 152-ФЗ.'
      : 'Откройте страницу товара на wildberries.ru или ozon.ru и нажмите Alt+W.';
    $('btn-analyze').disabled = true;
    return null;
  }

  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  const h = parsed.hostname.toLowerCase();
  const isWb = h === 'wildberries.ru' || h.endsWith('.wildberries.ru');
  const isOzon = h === 'ozon.ru' || h.endsWith('.ozon.ru');
  const isLocalMock = (h === '127.0.0.1' || h === 'localhost') && (parsed.pathname.includes('/catalog/') || parsed.pathname.includes('/product/'));
  $('tab-status').textContent = `${h}${parsed.pathname.slice(0, 26)}`;
  $('btn-analyze').disabled = !(isWb || isOzon || isLocalMock);

  if (isWb || isOzon || isLocalMock) {
    dot.className = 'context-dot ok';
    $('mp-badge').textContent = isWb ? 'Wildberries' : isOzon ? 'Ozon' : 'Маркетплейс';
    $('mp-badge').className = 'badge ok';
    $('product-summary').textContent = tab.title || 'Карточка готова к разбору.';
    return tab;
  }
  dot.className = 'context-dot warn';
  $('mp-badge').textContent = 'Нужен WB / Ozon';
  $('mp-badge').className = 'badge warn';
  $('product-summary').textContent = 'Откройте страницу товара на wildberries.ru или ozon.ru.';
  return null;
}

async function runAnalysis(customQuestion = '') {
  if (!isAuthConnected(settings)) {
    authCard.focus();
    return;
  }
  const tab = await inspectTab();
  if (!tab) {
    $('result-wrap').classList.remove('hidden');
    renderMarkdownSafe($('result-box'), 'Откройте карточку товара на Wildberries или Ozon (и нажмите Alt+W при смене вкладки), затем повторите запрос.');
    return;
  }

  let product = cachedProduct;
  if (!customQuestion || !product || product.url !== tab.url) {
    try {
      const [{ result }] = await execOnTab(tab, injectedReadMarketplaceProduct);
      product = result;
      cachedProduct = result;
    } catch (err) {
      $('result-wrap').classList.remove('hidden');
      renderMarkdownSafe($('result-box'), `Ошибка чтения карточки: ${err.message}`);
      return;
    }
  }

  $('product-summary').textContent = `${product.title}${product.priceRub ? ' · ' + product.priceRub + ' ₽' : ''} · отзывов на экране: ${product.reviews.length}`;

  const systemPrompt = customQuestion
    ? 'Ты — эксперт по товарам на Wildberries и Ozon. Отвечай строго на основе данных карточки и отзывов покупателей.'
    : mode === 'buyer'
      ? `Ты — независимый аналитик отзывов Wildberries и Ozon для покупателя.
Дай структурированный честный разбор на русском:
## Главный вердикт (брать / с оговорками / пропустить)
## Реальные плюсы
## Главные минусы и частый брак
## На что проверить в ПВЗ перед выкупом`
      : `Ты — e-commerce стратег и SEO-специалист по Wildberries и Ozon.
Дай разбор карточки для селлера:
## ТОП-5 болей покупателей из 1–3★ отзывов
## Что улучшить в товаре, инфографике и упаковке
## Улучшенный SEO-заголовок и 5 продающих буллетов`;

  const userPrompt = [
    `МАРКЕТПЛЕЙС: ${product.marketplace}`,
    `ТОВАР: ${product.title}`,
    product.priceRub ? `ЦЕНА: ${product.priceRub} ₽` : '',
    product.rating ? `РЕЙТИНГ: ${product.rating}` : '',
    product.reviews.length
      ? `\nВИДИМЫЕ ОТЗЫВЫ (${product.reviews.length}):\n${product.reviews.map((r, i) => `${i + 1}. ${r}`).join('\n')}`
      : '\n(Отзывы ещё не подгружены в DOM — используй текст карточки ниже.)',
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
  $('result-wrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });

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
    balanceCtrl.refresh();
  } catch (err) {
    renderErrorBox($('result-box'), err, EXT_SLUG);
  } finally {
    abortCtrl = null;
    $('btn-analyze').disabled = false;
    $('btn-ask').disabled = false;
    $('btn-stop').classList.add('hidden');
  }
}

$('btn-settings').addEventListener('click', () => drawer.open(settings));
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
  $('btn-copy').textContent = '';
  $('btn-copy').appendChild(svgIcon('check', 13));
  setTimeout(() => {
    $('btn-copy').textContent = '';
    $('btn-copy').appendChild(svgIcon('copy', 13));
  }, 1400);
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'REFRESH_TAB_ACCESS') inspectTab();
});

chrome.tabs.onActivated?.addListener(() => { cachedProduct = null; inspectTab(); });
chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.status === 'complete' || info.url) { cachedProduct = null; inspectTab(); } });

inspectTab();
balanceCtrl.refresh();
