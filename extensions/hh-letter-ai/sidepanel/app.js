import { checkUrlPrivacy } from '../core/privacy-152fz.js';
import {
  estimateCostRub,
  formatRubCost,
  streamChatCompletion,
} from '../core/api-client.js';
import { getActiveTab, loadSettings, saveSettings } from '../core/chrome-helpers.js';
import { renderMarkdownSafe } from '../core/markdown.js';
import {
  bindModelSelect,
  createBalanceController,
  isAuthConnected,
  mountAuthCard,
  renderErrorBox,
} from '../core/modelseed-ui.js';
import { mountSettingsDrawer } from '../core/settings-drawer.js';

const $ = (id) => document.getElementById(id);
const EXT_SLUG = 'hh-letter-ai';

let settings = await loadSettings({ model: 'claude-sonnet-5-6' });
let abortCtrl = null;
let lastFullOutput = '';
let lastCoverLetterOnly = '';

// Self-contained injected reader for hh.ru/vacancy/*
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
  if (marker) return marker[1].trim();
  return fullText.trim();
}

function showToast(text) {
  const el = $('auth-toast');
  el.textContent = text;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4500);
}

const balanceCtrl = createBalanceController({
  balanceEl: $('balance-pill'),
  topupEl: $('btn-topup'),
  extSlug: EXT_SLUG,
  getSettings: () => settings,
});

const modelCtrl = bindModelSelect(
  $('model-select'),
  () => settings,
  (nextModel) => { settings.model = nextModel; }
);

const drawer = mountSettingsDrawer({
  container: $('settings-root'),
  settings,
  utmCampaign: EXT_SLUG,
  onSave: (next) => {
    settings = { ...settings, ...next };
    modelCtrl.sync();
    authCard.sync();
    balanceCtrl.refresh();
    inspectCurrentTab();
  },
});

const authCard = mountAuthCard({
  container: $('auth-card'),
  extSlug: EXT_SLUG,
  extLabel: 'Modelseed · ИИ-письмо hh.ru',
  headline: 'Войдите через Google или Яндекс — и пишите письма для hh.ru',
  subtitle: 'Аккаунт Modelseed создастся автоматически (+200 бесплатных кредитов, ~0,10 ₽ за письмо). Выбирайте Claude, GPT, DeepSeek или Gemini.',
  getSettings: () => settings,
  onConnected: async (partial) => {
    settings = { ...settings, ...partial };
    const bal = await balanceCtrl.refresh();
    const who = settings.accountEmail || settings.accountName || 'Modelseed';
    const balTxt = bal ? ` · Баланс: ${bal.remainingCredits.toLocaleString('ru-RU')} кред.` : '';
    showToast(`✓ Подключён аккаунт ${who}${balTxt}`);
  },
  onOpenSettings: () => drawer.open(settings),
});

async function inspectCurrentTab() {
  const tab = await getActiveTab();
  const url = tab?.url || '';
  const privacy = checkUrlPrivacy(url, { mode: settings.privacyMode });
  if (privacy.blocked) {
    $('tab-status').textContent = `⛔ Защищено 152-ФЗ: ${privacy.host || 'внутренняя страница'}`;
    $('vacancy-badge').textContent = 'Заблокировано';
    $('vacancy-badge').className = 'pill danger';
    $('vacancy-summary').textContent = 'На защищённых и внутренних страницах доступ отключён (0 байт в ИИ).';
    $('btn-generate').disabled = true;
    return null;
  }

  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  const isHh = parsed.hostname === 'hh.ru' || parsed.hostname.endsWith('.hh.ru');
  const isLocalMock = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  const isVacancy = (isHh || isLocalMock) && parsed.pathname.includes('/vacancy/');

  $('tab-status').textContent = `${parsed.hostname}${parsed.pathname.slice(0, 32)}`;
  $('btn-generate').disabled = !(isHh || isVacancy);

  if (!isHh && !isVacancy) {
    $('vacancy-badge').textContent = 'Нужен hh.ru';
    $('vacancy-badge').className = 'pill warn';
    $('vacancy-summary').textContent = 'Перейдите на страницу вакансии hh.ru/vacancy/..., чтобы прочитать требования.';
    return null;
  }
  if (!isVacancy) {
    $('vacancy-badge').textContent = 'Список hh.ru';
    $('vacancy-badge').className = 'pill warn';
    $('vacancy-summary').textContent = 'Откройте карточку конкретной вакансии (hh.ru/vacancy/...), затем нажмите «Сгенерировать письмо».';
    return tab;
  }
  $('vacancy-badge').textContent = 'Вакансия hh.ru ✓';
  $('vacancy-badge').className = 'pill ok';
  $('vacancy-summary').textContent = tab.title || 'Готово к чтению вакансии по клику.';
  return tab;
}

// Load locally saved resume
const savedResume = await chrome.storage.local.get(['hh_resume_text', 'hh_tone']);
if (savedResume.hh_resume_text) $('resume-input').value = savedResume.hh_resume_text;
if (savedResume.hh_tone) $('tone-select').value = savedResume.hh_tone;
const updateResumeCounter = () => {
  $('resume-chars').textContent = `${$('resume-input').value.trim().length} симв.`;
};
updateResumeCounter();

$('resume-input').addEventListener('input', () => {
  updateResumeCounter();
  saveSettings({ hh_resume_text: $('resume-input').value });
});
$('tone-select').addEventListener('change', () => {
  saveSettings({ hh_tone: $('tone-select').value });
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
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectedReadHhVacancy,
    });
    vacancy = result;
  } catch (err) {
    $('result-wrap').classList.remove('hidden');
    renderMarkdownSafe($('result-box'), `Не удалось прочитать страницу hh.ru: ${err.message}`);
    return;
  }

  $('vacancy-summary').textContent = `${vacancy.title}${vacancy.company ? ' · ' + vacancy.company : ''}${vacancy.salary ? ' · ' + vacancy.salary : ''}`;

  const resume = $('resume-input').value.trim();
  const tone = $('tone-select').value;
  const withFit = $('chk-fit').checked;

  const toneInstructions = {
    balanced: 'Уверенный, живой, деловой русский язык без канцелярита и клише ("стрессоустойчивость", "командный игрок"). 5–7 конкретных предложений.',
    short: 'Максимально лаконично для занятого HR: ровно 3–4 сильных предложения, сразу к сути и релевантному опыту.',
    senior: 'Уровень Senior/Lead: фокус на бизнес-метрики, архитектуру, ответственность и конкретные кейсы из резюме.',
    junior: 'Уровень Junior: честный акцент на мотивацию, быструю обучаемость, пет-проекты и смежные навыки.',
  }[tone];

  const systemPrompt = [
    'Ты — сильный карьерный редактор на рынке РФ (hh.ru).',
    'Пиши естественно, без воды, без выдуманного опыта (используй только факты из резюме пользователя).',
    toneInstructions,
    withFit
      ? 'Структура ответа строго из двух частей:\n1) Краткий разбор совпадения (3–4 буллета: сильные совпадения + чего не хватает).\n2) Разделитель ровно `--- ПИСЬМО ---` и далее чистый текст сопроводительного письма готовый к отправке (без кавычек и пояснений).'
      : 'Выведи сразу чистый текст сопроводительного письма без предисловий и кавычек.',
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
      : '\nМОЁ РЕЗЮМЕ НЕ ЗАПОЛНЕНО: составь сильный шаблон письма с пометками [укажите ваш проект/цифру] там, где нужно подставить факт.',
  ]
    .filter(Boolean)
    .join('\n');

  $('result-wrap').classList.remove('hidden');
  $('cost-pill').classList.add('hidden');
  $('insert-note').textContent = 'Кнопка вставляет только текст черновика — отправку вы всегда подтверждаете сами.';
  $('btn-generate').disabled = true;
  $('btn-stop').classList.remove('hidden');
  lastFullOutput = '';
  lastCoverLetterOnly = '';
  renderMarkdownSafe($('result-box'), 'Анализирую вакансию и пишу письмо…');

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
  $('btn-copy').textContent = '✓ Скопировано';
  setTimeout(() => { $('btn-copy').textContent = '📋 Копировать письмо'; }, 1500);
});

$('btn-insert').addEventListener('click', async () => {
  const txt = lastCoverLetterOnly || lastFullOutput;
  if (!txt) return;
  const tab = await getActiveTab();
  if (!tab) return;
  const privacy = checkUrlPrivacy(tab.url, { mode: settings.privacyMode });
  if (privacy.blocked) return;
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectedFillHhCoverLetter,
      args: [txt],
    });
    $('insert-note').textContent = result?.ok
      ? '✓ Черновик вставлен в поле отклика hh.ru. Проверьте текст и нажмите «Откликнуться» вручную.'
      : `ℹ️ ${result?.reason || 'Поле не найдено.'}`;
  } catch (err) {
    $('insert-note').textContent = `Ошибка вставки: ${err.message}`;
  }
});

chrome.tabs.onActivated?.addListener(() => inspectCurrentTab());
chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.status === 'complete') inspectCurrentTab(); });

inspectCurrentTab();
balanceCtrl.refresh();
