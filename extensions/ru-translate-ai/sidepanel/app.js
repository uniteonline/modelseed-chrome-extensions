import { checkUrlPrivacy } from '../core/privacy-152fz.js';
import { classifyPageAccess } from '../core/chat-flow.js';
import { completeJsonChat, estimateCostRub, formatRubCost, streamChatCompletion } from '../core/api-client.js';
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
const EXT_SLUG = 'ru-translate-ai';

let settings = await loadSettings({ model: 'DeepSeek-V4.1-Flash-1214' });
applyTheme(settings.theme);
let activeTabMode = 'translate'; // 'translate' | 'summary'
let targetLang = 'ru';
let abortCtrl = null;
let lastOutput = '';

const LANG_NAMES = {
  ru: 'естественный русский',
  en: 'natural English',
  zh: '简体中文',
  kk: 'табиғи қазақ тілі',
};

// Injected DOM helpers (self-contained for MV3 executeScript)
function injectedCollectBlocks() {
  document.querySelectorAll('[data-ms-tr-id]').forEach((el) => el.removeAttribute('data-ms-tr-id'));
  const root = document.querySelector('main, article, [role="main"]') || document.body;
  const blocks = [];
  let idx = 1;
  for (const el of root.querySelectorAll('h1, h2, h3, p, li')) {
    if (idx > 24) break;
    if (el.closest('.ms-bilingual-block, nav, header, footer, script, style')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 10) continue;
    const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (text.length < 18 || text.length > 900) continue;
    el.setAttribute('data-ms-tr-id', String(idx));
    blocks.push({ id: idx, text });
    idx++;
  }
  return { title: document.title, url: location.href, blocks };
}

function injectedApplyBilingualTranslations(items) {
  document.querySelectorAll('.ms-bilingual-block').forEach((n) => n.remove());
  let applied = 0;
  for (const item of items) {
    const host = document.querySelector(`[data-ms-tr-id="${Number(item.id)}"]`);
    if (!host || !item.translation) continue;
    const div = document.createElement('div');
    div.className = 'ms-bilingual-block';
    div.textContent = item.translation;
    div.style.cssText =
      'margin:5px 0 8px 0;padding:6px 10px;border-left:2.5px solid #b4e348;background:rgba(180,227,72,0.09);border-radius:0 8px 8px 0;font-size:0.94em;line-height:1.5;color:inherit;opacity:0.92;';
    host.insertAdjacentElement('afterend', div);
    applied++;
  }
  return applied;
}

function injectedClearBilingual() {
  const nodes = document.querySelectorAll('.ms-bilingual-block');
  nodes.forEach((n) => n.remove());
  return nodes.length;
}

function injectedReadSelectionOrArticle() {
  const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
  const selection = clean(window.getSelection?.()?.toString() || '');
  const host = location.hostname.toLowerCase();
  const isYoutube = host.includes('youtube.com') || document.body?.dataset?.media === 'youtube';
  const title =
    clean(document.querySelector('h1.ytd-watch-metadata, h1 yt-formatted-string, h1')?.innerText) ||
    clean(document.title);
  const channel = clean(document.querySelector('#channel-name a, ytd-channel-name a, [data-channel]')?.innerText);
  const description = clean(document.querySelector('#description-inline-expander, #description, [data-description]')?.innerText).slice(0, 4000);

  // Collect visible transcript segments if transcript panel is open or mocked
  const segs = [...document.querySelectorAll('ytd-transcript-segment-renderer, [data-transcript-seg]')]
    .map((el) => clean(el.innerText))
    .filter(Boolean)
    .slice(0, 120);

  const root = document.querySelector('main, article, [role="main"]') || document.body;
  const text = (root?.innerText || document.body?.innerText || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 12000);

  return { isYoutube, url: location.href, title, channel, description, transcript: segs.join('\n').slice(0, 10000), selection, text };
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
  extLabel: 'Modelseed · ИИ-переводчик',
  headline: 'ИИ-перевод сайтов и пересказ YouTube',
  subtitle: 'Без VPN, ~0,04 ₽ за страницу.',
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

function setTabMode(next) {
  activeTabMode = next;
  $('tab-translate').classList.toggle('active', activeTabMode === 'translate');
  $('tab-summary').classList.toggle('active', activeTabMode === 'summary');
  $('panel-translate').classList.toggle('hidden', activeTabMode !== 'translate');
  $('panel-summary').classList.toggle('hidden', activeTabMode !== 'summary');
  $('fragment-card').classList.toggle('hidden', activeTabMode !== 'translate');
}
$('tab-translate').addEventListener('click', () => setTabMode('translate'));
$('tab-summary').addEventListener('click', () => setTabMode('summary'));

$('lang-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-lang]');
  if (!btn) return;
  targetLang = btn.dataset.lang;
  for (const el of $('lang-chips').querySelectorAll('[data-lang]')) {
    el.classList.toggle('active', el.dataset.lang === targetLang);
  }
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
  const url = tab?.url || '';
  const privacy = checkUrlPrivacy(url, { mode: settings.privacyMode });
  const access = classifyPageAccess(tab, privacy);
  if (seq !== inspectSeq) return { tab, access, privacy };
  const dot = $('context-dot');
  if (!access.allowed) {
    const isPrivacyBlock = access.reason === 'privacy_152fz';
    dot.className = isPrivacyBlock ? 'context-dot danger' : 'context-dot warn';
    $('tab-status').textContent = isPrivacyBlock
      ? `152-ФЗ: ${privacy.host}`
      : access.reason === 'permission_required'
        ? 'Нажмите Alt+T на вкладке для доступа'
        : `Внутренняя страница (${privacy.host || 'browser'})`;
    $('tab-badge').textContent = isPrivacyBlock ? '152-ФЗ' : 'По клику';
    $('tab-badge').className = isPrivacyBlock ? 'badge danger' : 'badge warn';
    return { tab, access, privacy };
  }
  dot.className = 'context-dot ok';
  let parsed;
  try { parsed = new URL(url); } catch { return { tab, access, privacy }; }
  const isYt = parsed.hostname.includes('youtube.com');
  $('tab-status').textContent = `${parsed.hostname}${parsed.pathname.slice(0, 26)}`;
  $('tab-badge').textContent = isYt ? 'YouTube' : 'Страница';
  $('tab-badge').className = 'badge ok';
  return { tab, access, privacy };
}

function explainTabUnavailable(access, target = 'result') {
  const msg = access.reason === 'privacy_152fz'
    ? 'Страница защищена правилом 152-ФЗ — чтение вкладки отключено. Вы можете вставить текст для перевода вручную.'
    : access.reason === 'unsupported_page'
      ? 'Откройте обычный сайт или видео YouTube: внутренние страницы браузера недоступны.'
      : 'Нет доступа к вкладке. Откройте сайт и нажмите Alt+T (или вставьте фрагмент текста вручную).';
  if (target === 'bilingual') {
    $('bilingual-note').textContent = msg;
  } else {
    $('result-wrap').classList.remove('hidden');
    renderMarkdownSafe($('result-box'), msg);
  }
}

function parseTranslationsJson(raw) {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const s = (fenced ? fenced[1] : raw).trim();
  const a = s.indexOf('[');
  const b = s.lastIndexOf(']');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

// 1-Click Bilingual In-Page Translation
$('btn-bilingual').addEventListener('click', async () => {
  if (!isAuthConnected(settings)) { authCard.focus(); return; }
  const { tab, access } = await inspectTab();
  if (!access.allowed || !tab) {
    explainTabUnavailable(access, 'bilingual');
    return;
  }

  let collected;
  try {
    const [{ result }] = await execOnTab(tab, injectedCollectBlocks);
    collected = result;
  } catch (err) {
    $('bilingual-note').textContent = `Нет доступа к вкладке: ${err.message}. Нажмите Alt+T на странице.`;
    return;
  }

  if (!collected.blocks.length) {
    $('bilingual-note').textContent = 'На странице не найдено текстовых абзацев для перевода.';
    return;
  }

  $('btn-bilingual').disabled = true;
  $('bilingual-note').textContent = `Перевожу ${collected.blocks.length} абзацев на странице…`;

  abortCtrl = new AbortController();
  try {
    const res = await completeJsonChat({
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
      model: settings.model,
      messages: [
        {
          role: 'system',
          content: `Ты — профессиональный редактор-переводчик (уровень DeepL Pro). Переведи каждый абзац на ${LANG_NAMES[targetLang]}. Верни СТРОГО JSON-массив вида [{"id":1,"translation":"..."}] с сохранением всех id, без комментариев.`,
        },
        {
          role: 'user',
          content: JSON.stringify(collected.blocks),
        },
      ],
      signal: abortCtrl.signal,
    });
    const parsed = parseTranslationsJson(res.text);
    if (!parsed || !parsed.length) throw new Error('Не удалось разобрать JSON-перевод модели.');

    const [{ result: appliedCount }] = await execOnTab(tab, injectedApplyBilingualTranslations, [parsed]);
    const rub = res.usage ? formatRubCost(estimateCostRub(settings.model, res.usage.prompt_tokens, res.usage.completion_tokens)) : '';
    $('bilingual-note').textContent = `Встроен перевод ${appliedCount} абзацев прямо на страницу${rub ? ` (${rub})` : ''}. Нажмите иконку скрытия, чтобы убрать.`;

    // Also display compact bilingual preview in side panel
    $('result-wrap').classList.remove('hidden');
    $('result-title').textContent = `Встроено на страницу (${appliedCount} абз.)`;
    const previewMd = parsed.slice(0, 6).map((x, i) => `**${i + 1}.** ${x.translation}`).join('\n\n');
    lastOutput = parsed.map((x) => x.translation).join('\n\n');
    renderMarkdownSafe($('result-box'), previewMd);
    if (res.usage) {
      const tok = (res.usage.prompt_tokens || 0) + (res.usage.completion_tokens || 0);
      $('cost-pill').textContent = rub ? `${rub} · ${tok} ток.` : `${tok} ток.`;
      $('cost-pill').classList.remove('hidden');
    }
    balanceCtrl.refresh();
  } catch (err) {
    $('result-wrap').classList.remove('hidden');
    renderErrorBox($('result-box'), err, EXT_SLUG);
    $('bilingual-note').textContent = 'Не удалось выполнить перевод.';
  } finally {
    abortCtrl = null;
    $('btn-bilingual').disabled = false;
  }
});

$('btn-clear-bilingual').addEventListener('click', async () => {
  const { tab, access } = await inspectTab();
  if (!access.allowed || !tab) {
    explainTabUnavailable(access, 'bilingual');
    return;
  }
  try {
    const [{ result: count }] = await execOnTab(tab, injectedClearBilingual);
    $('bilingual-note').textContent = count > 0 ? `Скрыто блоков перевода: ${count}.` : 'На странице нет встроенного перевода.';
  } catch {}
});

// Stream helper for Fragment translation or YouTube/Article summary
async function streamIntoResult({ title, systemPrompt, userPrompt }) {
  if (!isAuthConnected(settings)) { authCard.focus(); return; }
  $('result-wrap').classList.remove('hidden');
  $('result-title').textContent = title;
  $('cost-pill').classList.add('hidden');
  $('btn-summarize').disabled = true;
  $('btn-translate-fragment').disabled = true;
  $('btn-stop').classList.remove('hidden');
  lastOutput = '';
  renderMarkdownSafe($('result-box'), 'Обрабатываю запрос…');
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
    $('btn-summarize').disabled = false;
    $('btn-translate-fragment').disabled = false;
    $('btn-stop').classList.add('hidden');
  }
}

$('btn-translate-fragment').addEventListener('click', async () => {
  if (!isAuthConnected(settings)) { authCard.focus(); return; }
  let text = $('fragment-input').value.trim();
  if (!text) {
    const { tab, access } = await inspectTab();
    if (!access.allowed || !tab) {
      explainTabUnavailable(access, 'result');
      return;
    }
    try {
      const [{ result }] = await execOnTab(tab, injectedReadSelectionOrArticle);
      text = result.selection || result.text.slice(0, 3500);
    } catch {
      explainTabUnavailable({ allowed: false, reason: 'permission_required' }, 'result');
      return;
    }
  }
  if (!text) {
    $('result-wrap').classList.remove('hidden');
    renderMarkdownSafe($('result-box'), 'Вставьте текст в поле выше или выделите фрагмент на странице.');
    return;
  }
  await streamIntoResult({
    title: 'Перевод фрагмента',
    systemPrompt: `Ты — точный переводчик (уровень DeepL Pro). Переведи текст на ${LANG_NAMES[targetLang]}, сохраняя термины, смысл и живой стиль. Выводи только перевод.`,
    userPrompt: text,
  });
});

$('btn-summarize').addEventListener('click', async () => {
  if (!isAuthConnected(settings)) { authCard.focus(); return; }
  const { tab, access } = await inspectTab();
  if (!access.allowed || !tab) {
    explainTabUnavailable(access, 'result');
    return;
  }

  let data;
  try {
    const [{ result }] = await execOnTab(tab, injectedReadSelectionOrArticle);
    data = result;
  } catch (err) {
    $('result-wrap').classList.remove('hidden');
    renderMarkdownSafe($('result-box'), `Не удалось прочитать страницу: ${err.message}. Нажмите Alt+T на вкладке.`);
    return;
  }

  const systemPrompt = data.isYoutube
    ? `Ты — аналитик видео YouTube. Составь чёткий конспект на языке (${LANG_NAMES[targetLang]}):
## Главная мысль (2–3 предложения)
## Ключевые тезисы и таймкоды
## Практические выводы`
    : `Ты — сильный редактор. Сделай структурированный пересказ статьи на языке (${LANG_NAMES[targetLang]}):
## Главный вывод
## 5–7 ключевых тезисов
## Цифры, факты и термины`;

  const userPrompt = [
    data.isYoutube ? `ВИДЕО YOUTUBE: ${data.title}` : `СТАТЬЯ: ${data.title}`,
    data.channel ? `КАНАЛ: ${data.channel}` : '',
    data.description ? `\nОПИСАНИЕ:\n${data.description}` : '',
    data.transcript ? `\nСУБТИТРЫ / ТРАНСКРИПТ:\n${data.transcript}` : `\nТЕКСТ СТРАНИЦЫ:\n${data.text}`,
  ]
    .filter(Boolean)
    .join('\n');

  await streamIntoResult({
    title: data.isYoutube ? 'Пересказ видео YouTube' : 'Пересказ статьи',
    systemPrompt,
    userPrompt,
  });
});

$('btn-stop').addEventListener('click', () => abortCtrl?.abort());
$('btn-settings').addEventListener('click', () => drawer.open(settings));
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

chrome.tabs.onActivated?.addListener(() => inspectTab());
chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.status === 'complete' || info.url) inspectTab(); });

inspectTab();
balanceCtrl.refresh();
