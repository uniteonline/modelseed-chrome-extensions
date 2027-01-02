import { checkUrlPrivacy } from '../core/privacy-152fz.js';
import { classifyPageAccess } from '../core/chat-flow.js';
import { estimateCostRub, formatRubCost, streamChatCompletion } from '../core/api-client.js';
import { ensureHostPermission, getActiveTab, loadSettings, saveSettings } from '../core/chrome-helpers.js';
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
const EXT_SLUG = 'hh-letter-ai';

let settings = await loadSettings({ model: 'claude-sonnet-5-6' });
applyTheme(settings.theme);
let selectedTone = 'balanced';
let abortCtrl = null;
let lastFullOutput = '';
let lastCoverLetterOnly = '';

function injectedReadHhVacancy() {
  const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const title =
    clean(document.querySelector('[data-qa="vacancy-title"]')?.innerText) ||
    clean(document.querySelector('h1')?.innerText) ||
    clean(document.title);
  const salary = clean(
    document.querySelector('[data-qa="vacancy-salary"], [data-qa="vacancy-salary-compensation-type-net"]')?.innerText
  );
  const company = clean(document.querySelector('[data-qa="vacancy-company-name"]')?.innerText);
  const experience = clean(document.querySelector('[data-qa="vacancy-experience"]')?.innerText);
  const skills = [...document.querySelectorAll('[data-qa="bloko-tag__text"], [data-qa="skills-element"]')]
    .map((el) => clean(el.innerText))
    .filter(Boolean)
    .slice(0, 25);
  const descEl = document.querySelector('[data-qa="vacancy-description"]');
  const description = (descEl?.innerText || document.body?.innerText || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 10000);
  return { url: location.href, title, company, salary, experience, skills: [...new Set(skills)], description };
}

function injectedFillHhCoverLetter(text) {
  const selectors = [
    'textarea[data-qa="vacancy-response-popup-form-letter-input"]',
    'textarea[name="letter"]',
    'textarea[placeholder*="сопроводительн" i]',
    'textarea',
  ];
  let box = null;
  for (const sel of selectors) {
    const found = [...document.querySelectorAll(sel)].find((el) => el.offsetParent !== null);
    if (found) { box = found; break; }
  }
  if (!box) return { ok: false, reason: 'Откройте окно «Откликнуться» → «Добавить сопроводительное» на hh.ru и нажмите ещё раз.' };
  box.focus();
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
  if (setter) setter.call(box, text);
  else box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  box.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true };
}

function extractLetterPortion(fullText) {
  const marker = fullText.match(/---\s*ПИСЬМО\s*---([\s\S]*)/i);
  return marker ? marker[1].trim() : fullText.trim();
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
    inspectCurrentTab();
  },
});

const authCard = mountAuthCard({
  container: $('auth-card'),
  extSlug: EXT_SLUG,
  extLabel: 'Modelseed · Отклик ИИ hh.ru',
  headline: 'Письма под вакансии hh.ru за 5 секунд',
  subtitle: '~0,10 ₽ за письмо.',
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

async function inspectCurrentTab() {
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
        ? 'Откройте вакансию hh.ru и нажмите Alt+H'
        : `Внутренняя страница (${privacy.host || 'browser'})`;
    $('vacancy-badge').textContent = isPrivacyBlock ? '152-ФЗ' : 'По клику';
    $('vacancy-badge').className = isPrivacyBlock ? 'badge danger' : 'badge warn';
    $('vacancy-summary').textContent = isPrivacyBlock
      ? 'На защищённых доменах 152-ФЗ чтение отключено (0 байт в ИИ).'
      : 'Откройте вакансию hh.ru/vacancy/... и нажмите Alt+H, чтобы прочитать требования.';
    $('btn-generate').disabled = true;
    return null;
  }

  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  const isHh = parsed.hostname === 'hh.ru' || parsed.hostname.endsWith('.hh.ru');
  const isLocalMock = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  const isVacancy = (isHh || isLocalMock) && parsed.pathname.includes('/vacancy/');

  $('tab-status').textContent = `${parsed.hostname}${parsed.pathname.slice(0, 28)}`;
  $('btn-generate').disabled = !(isHh || isVacancy);

  if (!isHh && !isVacancy) {
    dot.className = 'context-dot warn';
    $('vacancy-badge').textContent = 'Нужен hh.ru';
    $('vacancy-badge').className = 'badge warn';
    $('vacancy-summary').textContent = 'Откройте вакансию hh.ru/vacancy/..., чтобы разобрать требования.';
    return null;
  }
  if (!isVacancy) {
    dot.className = 'context-dot warn';
    $('vacancy-badge').textContent = 'Список hh.ru';
    $('vacancy-badge').className = 'badge warn';
    $('vacancy-summary').textContent = 'Откройте карточку конкретной вакансии (hh.ru/vacancy/...).';
    return tab;
  }
  dot.className = 'context-dot ok';
  $('vacancy-badge').textContent = 'Готово';
  $('vacancy-badge').className = 'badge ok';
  $('vacancy-summary').textContent = tab.title || 'Вакансия распознана и готова к анализу.';
  return tab;
}

// Resume & tone state
const savedResume = await chrome.storage.local.get(['hh_resume_text', 'hh_tone']);
if (savedResume.hh_resume_text) $('resume-input').value = savedResume.hh_resume_text;
if (savedResume.hh_tone) selectedTone = savedResume.hh_tone;

const syncToneChips = () => {
  for (const btn of $('tone-chips').querySelectorAll('[data-tone]')) {
    btn.classList.toggle('active', btn.dataset.tone === selectedTone);
  }
};
syncToneChips();

$('tone-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tone]');
  if (!btn) return;
  selectedTone = btn.dataset.tone;
  syncToneChips();
  saveSettings({ hh_tone: selectedTone });
});

const updateResumeCounter = () => {
  $('resume-chars').textContent = `${$('resume-input').value.trim().length} симв.`;
};
updateResumeCounter();
$('resume-input').addEventListener('input', () => {
  updateResumeCounter();
  saveSettings({ hh_resume_text: $('resume-input').value });
});

$('btn-settings').addEventListener('click', () => drawer.open(settings));
$('btn-refresh-tab').addEventListener('click', () => inspectCurrentTab());

$('btn-generate').addEventListener('click', async () => {
  if (!isAuthConnected(settings)) {
    authCard.focus();
    return;
  }
  const tab = await inspectCurrentTab();
  if (!tab) return;

  let vacancy;
  try {
    const [{ result }] = await execOnTab(tab, injectedReadHhVacancy);
    vacancy = result;
  } catch (err) {
    $('result-wrap').classList.remove('hidden');
    renderMarkdownSafe($('result-box'), `Не удалось прочитать страницу hh.ru: ${err.message}`);
    return;
  }

  $('vacancy-summary').textContent = `${vacancy.title}${vacancy.company ? ' · ' + vacancy.company : ''}${vacancy.salary ? ' · ' + vacancy.salary : ''}`;

  const resume = $('resume-input').value.trim();
  const withFit = $('chk-fit').checked;

  const toneInstructions = {
    balanced: 'Уверенный, живой, деловой русский язык без канцелярита и клише. 5–7 конкретных предложений.',
    short: 'Максимально лаконично для занятого HR: ровно 3–4 сильных предложения, сразу к сути и релевантному опыту.',
    senior: 'Уровень Senior/Lead: фокус на бизнес-метрики, архитектуру, ответственность и конкретные кейсы из резюме.',
    junior: 'Уровень Junior: честный акцент на мотивацию, быструю обучаемость, пет-проекты и смежные навыки.',
  }[selectedTone] || '';

  const systemPrompt = [
    'Ты — сильный карьерный редактор на рынке РФ (hh.ru).',
    'Пиши естественно, без воды и без выдуманного опыта (используй только факты из резюме).',
    toneInstructions,
    withFit
      ? 'Структура ответа строго из двух частей:\n1) Краткий разбор совпадения (3–4 буллета: сильные совпадения + чего не хватает).\n2) Разделитель ровно `--- ПИСЬМО ---` и далее чистый текст сопроводительного письма.'
      : 'Выведи сразу чистый текст сопроводительного письма без предисловий.',
  ].join('\n');

  const userPrompt = [
    `ВАКАНСИЯ: ${vacancy.title}`,
    vacancy.company ? `КОМПАНИЯ: ${vacancy.company}` : '',
    vacancy.salary ? `ЗАРПЛАТА: ${vacancy.salary}` : '',
    vacancy.experience ? `ОПЫТ: ${vacancy.experience}` : '',
    vacancy.skills.length ? `НАВЫКИ: ${vacancy.skills.join(', ')}` : '',
    `\nОПИСАНИЕ ВАКАНСИИ:\n${vacancy.description}`,
    resume
      ? `\nМОЁ РЕЗЮМЕ / ОПЫТ:\n${resume}`
      : '\nМОЁ РЕЗЮМЕ НЕ ЗАПОЛНЕНО: составь сильный шаблон письма с пометками [укажите факт/цифру].',
  ]
    .filter(Boolean)
    .join('\n');

  $('result-wrap').classList.remove('hidden');
  $('cost-pill').classList.add('hidden');
  $('insert-note').textContent = 'Вставляется только черновик — отправку отклика вы подтверждаете вручную.';
  $('btn-generate').disabled = true;
  $('btn-stop').classList.remove('hidden');
  lastFullOutput = '';
  lastCoverLetterOnly = '';
  renderMarkdownSafe($('result-box'), 'Анализирую вакансию и составляю письмо…');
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
        lastFullOutput = full;
        renderMarkdownSafe($('result-box'), full);
      },
    });
    lastFullOutput = res.text || lastFullOutput;
    lastCoverLetterOnly = extractLetterPortion(lastFullOutput);
    renderMarkdownSafe($('result-box'), lastFullOutput);

    if (res.usage) {
      const rub = estimateCostRub(settings.model, res.usage.prompt_tokens, res.usage.completion_tokens);
      const costStr = formatRubCost(rub);
      const totalTok = (res.usage.prompt_tokens || 0) + (res.usage.completion_tokens || 0);
      $('cost-pill').textContent = costStr ? `${costStr} · ${totalTok} ток.` : `${totalTok} ток.`;
      $('cost-pill').classList.remove('hidden');
    }
    balanceCtrl.refresh();
  } catch (err) {
    renderErrorBox($('result-box'), err, EXT_SLUG);
  } finally {
    abortCtrl = null;
    $('btn-generate').disabled = false;
    $('btn-stop').classList.add('hidden');
  }
});

$('btn-stop').addEventListener('click', () => abortCtrl?.abort());

$('btn-copy').addEventListener('click', async () => {
  const txt = lastCoverLetterOnly || lastFullOutput;
  if (!txt) return;
  await navigator.clipboard.writeText(txt);
  const lbl = $('btn-copy').querySelector('span');
  if (lbl) {
    lbl.textContent = 'Скопировано';
    setTimeout(() => { lbl.textContent = 'Копировать'; }, 1500);
  }
});

$('btn-insert').addEventListener('click', async () => {
  const txt = lastCoverLetterOnly || lastFullOutput;
  if (!txt) return;
  const tab = await getActiveTab();
  if (!tab) return;
  const privacy = checkUrlPrivacy(tab.url, { mode: settings.privacyMode });
  if (privacy.blocked) return;
  try {
    const [{ result }] = await execOnTab(tab, injectedFillHhCoverLetter, [txt]);
    $('insert-note').textContent = result?.ok
      ? 'Черновик вставлен в поле отклика hh.ru. Проверьте текст и нажмите «Откликнуться».'
      : result?.reason || 'Поле отклика не найдено.';
  } catch (err) {
    $('insert-note').textContent = `Ошибка вставки: ${err.message}`;
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'REFRESH_TAB_ACCESS') inspectCurrentTab();
});

chrome.tabs.onActivated?.addListener(() => inspectCurrentTab());
chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.status === 'complete' || info.url) inspectCurrentTab(); });

inspectCurrentTab();
balanceCtrl.refresh();
