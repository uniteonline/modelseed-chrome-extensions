import { checkUrlPrivacy } from '../core/privacy-152fz.js';
import { classifyPageAccess } from '../core/chat-flow.js';
import { CURATED_MODELS, estimateCostRub, formatRubCost, streamChatCompletion } from '../core/api-client.js';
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
const EXT_SLUG = 'ru-study-ai';

let settings = await loadSettings({ model: 'gpt-6.3-astra' });
applyTheme(settings.theme);
let subject = 'general';
let abortCtrl = null;
let lastOutput = '';
let lastContextText = '';

function injectedReadStudyPage() {
  const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
  const selection = clean(window.getSelection?.()?.toString() || '');
  const title = clean(document.title);
  // Extract radio/checkbox quiz options if present
  const options = [];
  for (const inp of document.querySelectorAll('input[type="radio"], input[type="checkbox"]')) {
    const lbl = inp.closest('label') || (inp.id ? document.querySelector(`label[for="${CSS.escape(inp.id)}"]`) : null) || inp.parentElement;
    const txt = clean(lbl?.innerText || '');
    if (txt && txt.length <= 260 && !options.includes(txt)) options.push(txt);
    if (options.length >= 24) break;
  }
  const root = document.querySelector('main, article, .quiz, [class*="question"], [role="main"]') || document.body;
  const pageText = (root?.innerText || document.body?.innerText || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 9000);
  return { url: location.href, title, selection, options, pageText };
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
  extLabel: 'Modelseed · ИИ-репетитор',
  headline: 'Пошаговый разбор тестов, задач и фото',
  subtitle: 'Поддержка Vision-моделей.',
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

$('subject-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-subj]');
  if (!btn) return;
  subject = btn.dataset.subj;
  for (const el of $('subject-chips').querySelectorAll('[data-subj]')) {
    el.classList.toggle('active', el.dataset.subj === subject);
  }
});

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
        ? 'Нажмите Alt+S на нужной вкладке'
        : `Внутренняя страница (${privacy.host || 'browser'})`;
    $('tab-badge').textContent = isPrivacyBlock ? '152-ФЗ' : 'По клику';
    $('tab-badge').className = isPrivacyBlock ? 'badge danger' : 'badge warn';
    return { tab, access, privacy };
  }
  dot.className = 'context-dot ok';
  let parsed;
  try { parsed = new URL(url); } catch { return { tab, access, privacy }; }
  $('tab-status').textContent = `${parsed.hostname}${parsed.pathname.slice(0, 26)}`;
  $('tab-badge').textContent = 'Готово';
  $('tab-badge').className = 'badge ok';
  return { tab, access, privacy };
}

function getSystemPrompt() {
  const domainHint = {
    general: 'Ты — точный академический репетитор и эксперт по онлайн-тестам.',
    stem: 'Ты — сильный репетитор по математике, физике и программированию. Всегда проверяй вычисления шаг за шагом.',
    nmo: 'Ты — методист медицинского образования (тесты НМО / клинические рекомендации Минздрава РФ). Опирайся на актуальные протоколы.',
    lang: 'Ты — преподаватель английского и иностранных языков. Объясняй грамматику кратко и ясно.',
  }[subject] || '';

  return `${domainHint}
Структура ответа на русском:
## Точный ответ
(чётко выдели правильный вариант или итоговое значение)
## Пошаговое объяснение
(кратко и понятно: почему это верно и почему остальные варианты не подходят)
## Правило / формула для запоминания`;
}

async function runSolve({ userContent, modelOverride = null }) {
  if (!isAuthConnected(settings)) {
    authCard.focus();
    return;
  }
  const activeModel = modelOverride || settings.model;
  $('result-wrap').classList.remove('hidden');
  $('cost-pill').classList.add('hidden');
  $('btn-solve-page').disabled = true;
  $('btn-solve-shot').disabled = true;
  $('btn-ask').disabled = true;
  $('btn-stop').classList.remove('hidden');
  lastOutput = '';
  renderMarkdownSafe($('result-box'), 'Анализирую задачу и проверяю ответ…');
  $('result-wrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  abortCtrl = new AbortController();
  try {
    const res = await streamChatCompletion({
      baseUrl: settings.baseUrl,
      apiKey: settings.apiKey,
      model: activeModel,
      messages: [
        { role: 'system', content: getSystemPrompt() },
        { role: 'user', content: userContent },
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
      const rub = estimateCostRub(activeModel, res.usage.prompt_tokens, res.usage.completion_tokens);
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
    $('btn-solve-page').disabled = false;
    $('btn-solve-shot').disabled = false;
    $('btn-ask').disabled = false;
    $('btn-stop').classList.add('hidden');
  }
}

function explainTabUnavailable(access) {
  $('result-wrap').classList.remove('hidden');
  const msg = access.reason === 'privacy_152fz'
    ? 'Эта страница защищена правилом 152-ФЗ — чтение вкладки и скриншоты отключены. Вы можете вставить текст вопроса вручную ниже.'
    : access.reason === 'unsupported_page'
      ? 'Откройте учебный сайт: внутренние страницы браузера нельзя читать расширением.'
      : 'Нет доступа к текущей вкладке. Откройте страницу с задачей и нажмите Alt+S (или вставьте текст вопроса вручную ниже).';
  renderMarkdownSafe($('result-box'), msg);
}

$('btn-solve-page').addEventListener('click', async () => {
  if (!isAuthConnected(settings)) { authCard.focus(); return; }
  const { tab, access } = await inspectTab();
  if (!access.allowed || !tab) {
    explainTabUnavailable(access);
    return;
  }

  let data;
  try {
    const call = () => chrome.scripting.executeScript({ target: { tabId: tab.id }, func: injectedReadStudyPage });
    let res;
    try { res = await call(); }
    catch (err) {
      if (/Cannot access contents of|permission/i.test(String(err?.message || '')) && tab.url) {
        const ok = await ensureHostPermission(tab.url);
        if (ok) res = await call();
        else throw err;
      } else throw err;
    }
    data = res[0].result;
  } catch (err) {
    $('result-wrap').classList.remove('hidden');
    renderMarkdownSafe($('result-box'), `Не удалось прочитать вкладку (${err.message}). Нажмите Alt+S на вкладке или используйте кнопку «Решить по скриншоту».`);
    return;
  }

  $('shot-wrap').classList.add('hidden');
  const prompt = [
    `СТРАНИЦА: ${data.title}`,
    data.selection ? `\nВЫДЕЛЕННЫЙ ВОПРОС:\n${data.selection}` : '',
    data.options.length ? `\nВАРИАНТЫ ОТВЕТА НА СТРАНИЦЕ:\n${data.options.map((o, i) => `${i + 1}) ${o}`).join('\n')}` : '',
    `\nТЕКСТ СТРАНИЦЫ:\n${data.pageText}`,
  ]
    .filter(Boolean)
    .join('\n');
  lastContextText = prompt;
  await runSolve({ userContent: prompt });
});

$('btn-solve-shot').addEventListener('click', async () => {
  if (!isAuthConnected(settings)) { authCard.focus(); return; }
  const { tab, access } = await inspectTab();
  if (!access.allowed || !tab) {
    explainTabUnavailable(access);
    return;
  }

  let dataUrl;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(tab?.windowId, { format: 'jpeg', quality: 82 });
  } catch (err) {
    $('result-wrap').classList.remove('hidden');
    renderMarkdownSafe($('result-box'), `Не удалось сделать снимок экрана: ${err.message}. Нажмите Alt+S на активной вкладке и повторите.`);
    return;
  }

  $('shot-img').src = dataUrl;
  $('shot-wrap').classList.remove('hidden');

  // Ensure vision-capable model for screenshot analysis
  const curMeta = CURATED_MODELS.find((m) => m.id === settings.model);
  const visionModel = curMeta && curMeta.vision === false ? 'gpt-6.3-astra' : settings.model;

  await runSolve({
    modelOverride: visionModel,
    userContent: [
      { type: 'text', text: 'Внимательно прочитай задачу, формулу или тест на этом скриншоте и дай точный ответ с пошаговым объяснением.' },
      { type: 'image_url', image_url: { url: dataUrl } },
    ],
  });
});

async function submitManual() {
  const q = $('manual-input').value.trim();
  if (!q) return;
  $('manual-input').value = '';
  const combined = lastContextText
    ? `КОНТЕКСТ ЗАДАЧИ:\n${lastContextText.slice(0, 4000)}\n\nУТОЧНЕНИЕ ПОЛЬЗОВАТЕЛЯ:\n${q}`
    : q;
  await runSolve({ userContent: combined });
}

$('btn-ask').addEventListener('click', submitManual);
$('manual-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); submitManual(); }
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
