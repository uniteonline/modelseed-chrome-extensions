import { checkRiskyAction, checkUrlPrivacy } from '../core/privacy-152fz.js';
import { classifyPageAccess, executeChatTurn } from '../core/chat-flow.js';
import {
  completeJsonChat,
  estimateCostRub,
  formatRubCost,
  streamChatCompletion,
} from '../core/api-client.js';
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
const EXT_SLUG = 'modelseed-ai-browser';

let settings = await loadSettings({ model: 'DeepSeek-V4.1-Flash-1214' });
applyTheme(settings.theme);
let mode = 'chat';
let abortCtrl = null;
let chatHistory = [];
let pendingConfirmResolve = null;

function injectedReadPageContext(maxChars = 14000) {
  const selection = (window.getSelection?.()?.toString() || '').trim();
  const title = (document.title || '').trim();
  const root = document.querySelector('main, article, [role="main"]') || document.body;
  const text = (root?.innerText || document.body?.innerText || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { url: location.href, title, selection: selection.slice(0, 6000), text: text.slice(0, maxChars) };
}

function injectedSnapshotForAgent() {
  const clean = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  document.querySelectorAll('[data-ms-ref]').forEach((el) => el.removeAttribute('data-ms-ref'));

  const selector = 'a[href], button, input:not([type="hidden"]), textarea, select, [role="button"], [role="tab"], [role="link"]';
  const elements = [];
  let refId = 1;

  for (const el of document.querySelectorAll(selector)) {
    if (refId > 80) break;
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
    if (rect.bottom < -400 || rect.top > window.innerHeight + 900) continue;

    el.setAttribute('data-ms-ref', String(refId));
    const tag = el.tagName.toLowerCase();
    const label = clean(
      el.innerText ||
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('title') ||
        el.getAttribute('name') ||
        el.value ||
        ''
    ).slice(0, 90);
    const entry = { ref: refId, tag, label };
    if (tag === 'input') entry.type = el.type || 'text';
    if (tag === 'a') entry.href = (el.getAttribute('href') || '').slice(0, 120);
    elements.push(entry);
    refId++;
  }

  const root = document.querySelector('main, article, [role="main"]') || document.body;
  const visibleText = (root?.innerText || document.body?.innerText || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 7000);

  return {
    url: location.href,
    title: clean(document.title),
    scrollY: Math.round(window.scrollY),
    maxScrollY: Math.max(0, Math.round(document.documentElement.scrollHeight - window.innerHeight)),
    elements,
    visibleText,
  };
}

function injectedExecuteAgentStep(step) {
  const highlight = (el) => {
    const prev = el.style.outline;
    el.style.outline = '2px solid #b4e348';
    setTimeout(() => { el.style.outline = prev; }, 1100);
  };

  if (step.action === 'scroll') {
    const delta = step.direction === 'up' ? -Math.round(window.innerHeight * 0.8) : Math.round(window.innerHeight * 0.8);
    window.scrollBy({ top: delta, behavior: 'smooth' });
    return { ok: true, detail: `Прокрутка ${step.direction === 'up' ? 'вверх' : 'вниз'}` };
  }

  const el = document.querySelector(`[data-ms-ref="${Number(step.ref)}"]`);
  if (!el) return { ok: false, detail: `Элемент [${step.ref}] не найден` };

  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  highlight(el);

  if (step.action === 'click') {
    el.focus?.();
    el.click();
    return { ok: true, detail: `Клик по [${step.ref}]` };
  }

  if (step.action === 'fill') {
    el.focus?.();
    const val = String(step.value ?? '');
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (step.pressEnter) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      el.closest('form')?.requestSubmit?.();
    }
    return { ok: true, detail: `Ввод в [${step.ref}]` };
  }

  return { ok: false, detail: `Неизвестное действие: ${step.action}` };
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
  compact: true,
  dropUp: true,
  getSettings: () => settings,
  onModelChange: (nextModel) => { settings.model = nextModel; },
});

const drawer = mountSettingsDrawer({
  container: $('settings-root'),
  settings,
  showPrivacyOptions: true,
  showAgentOptions: true,
  utmCampaign: EXT_SLUG,
  onSave: (next, extraModels) => {
    settings = { ...settings, ...next };
    if (extraModels?.length) modelPicker.setExtraModels(extraModels);
    themeCtrl.sync();
    modelPicker.sync();
    authCard.sync();
    balanceCtrl.refresh();
    inspectActiveTabShield();
  },
});

const authCard = mountAuthCard({
  container: $('auth-card'),
  extSlug: EXT_SLUG,
  extLabel: 'Modelseed AI Браузер',
  headline: 'Claude, GPT-6, DeepSeek и Gemini без VPN',
  getSettings: () => settings,
  onConnected: async (partial) => {
    settings = { ...settings, ...partial };
    const bal = await balanceCtrl.refresh();
    const who = settings.accountEmail || settings.accountName || 'Modelseed';
    const balTxt = bal ? ` · ${bal.remainingCredits.toLocaleString('ru-RU')} кред.` : '';
    showToast(`Подключён аккаунт ${who}${balTxt}`);
    $('prompt-input').focus();
  },
  onOpenSettings: () => drawer.open(settings),
});

function getPrivacyOptions() {
  const extraDomains = String(settings.extraBlockedDomains || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return { mode: settings.privacyMode || 'strict', extraDomains };
}

function setMode(next) {
  mode = next;
  $('tab-chat').classList.toggle('active', mode === 'chat');
  $('tab-agent').classList.toggle('active', mode === 'agent');
  $('attach-wrap').classList.toggle('hidden', mode === 'agent');
  $('quick-chips').classList.toggle('hidden', mode === 'agent');
  $('agent-chips').classList.toggle('hidden', mode !== 'agent');
  $('prompt-input').placeholder =
    mode === 'chat'
      ? 'Спросите по странице или задайте любой вопрос…'
      : 'Задача агенту: например, «Открой раздел Тарифы и выпиши цены»…';
}
$('tab-chat').addEventListener('click', () => setMode('chat'));
$('tab-agent').addEventListener('click', () => setMode('agent'));

function scrollFeed() {
  const feed = $('chat-feed');
  feed.scrollTop = feed.scrollHeight;
}

function appendBubble(kind, text = '') {
  $('welcome-card').classList.add('hidden');
  const box = document.createElement('div');
  box.className = `msg ${kind}`;
  if (kind === 'agent-step') {
    const ic = svgIcon('bot', 14);
    ic.style.color = 'var(--lime)';
    ic.style.marginTop = '2px';
    box.appendChild(ic);
  }
  const body = document.createElement('div');
  body.style.minWidth = '0';
  renderMarkdownSafe(body, text);
  box.appendChild(body);
  $('chat-feed').appendChild(box);
  scrollFeed();
  return { box, body };
}

function addAssistantFooter(box, fullText, usage) {
  const footer = document.createElement('div');
  footer.className = 'msg-footer';
  const info = document.createElement('span');
  if (usage) {
    const rub = estimateCostRub(settings.model, usage.prompt_tokens, usage.completion_tokens);
    const c = formatRubCost(rub);
    const tok = (usage.prompt_tokens || 0) + (usage.completion_tokens || 0);
    info.textContent = c ? `${c} · ${tok} ток.` : `${tok} ток.`;
  } else {
    info.textContent = settings.model;
  }
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn xs ghost';
  copyBtn.append(svgIcon('copy', 12), document.createTextNode('Копировать'));
  copyBtn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(fullText);
    copyBtn.textContent = '';
    copyBtn.append(svgIcon('check', 12), document.createTextNode('Скопировано'));
    setTimeout(() => {
      copyBtn.textContent = '';
      copyBtn.append(svgIcon('copy', 12), document.createTextNode('Копировать'));
    }, 1400);
  });
  footer.append(info, copyBtn);
  box.appendChild(footer);
  scrollFeed();
}

let inspectSeq = 0;

async function inspectActiveTabShield() {
  const seq = ++inspectSeq;
  let tab = null;
  try { tab = await getActiveTab(); } catch {}
  const verdict = checkUrlPrivacy(tab?.url || '', getPrivacyOptions());
  if (seq !== inspectSeq) return { tab, verdict };
  const privacyBlocked = verdict.reason === 'privacy_152fz';
  const pageUnavailable = !tab?.url || ['empty_url', 'browser_internal', 'unsupported_protocol'].includes(verdict.reason);
  const dot = $('context-dot');
  if (verdict.blocked) {
    dot.className = privacyBlocked ? 'context-dot danger' : 'context-dot warn';
    $('shield-status').textContent = privacyBlocked
      ? '152-ФЗ: ' + verdict.host + ' (доступ к странице заблокирован)'
      : pageUnavailable
        ? 'Откройте сайт и нажмите Alt+M, чтобы включить контекст страницы'
        : 'Страница недоступна для чтения (' + (verdict.host || 'browser') + ')';
    $('shield-pill').textContent = privacyBlocked ? '152-ФЗ БЛОК' : pageUnavailable ? 'Нет доступа' : 'Недоступна';
    $('shield-pill').className = privacyBlocked ? 'badge danger' : 'badge warn';
    if (privacyBlocked) {
      $('privacy-block-card').classList.remove('hidden');
      $('privacy-block-detail').textContent = 'Домен ' + verdict.host + ' закрыт правилом «' + verdict.matchedRule + '». Чтение вкладки и агент отключены; обычный чат без контекста страницы доступен.';
    } else {
      $('privacy-block-card').classList.add('hidden');
    }
    return { tab, verdict };
  }
  dot.className = 'context-dot ok';
  $('privacy-block-card').classList.add('hidden');
  $('shield-status').textContent = verdict.host + ' · доступ к странице по клику';
  $('shield-pill').textContent = '152-ФЗ';
  $('shield-pill').className = 'badge ok';
  return { tab, verdict };
}

function requestUserConfirm(detailText) {
  return new Promise((resolve) => {
    pendingConfirmResolve = resolve;
    $('confirm-detail').textContent = detailText;
    $('confirm-bar').classList.remove('hidden');
  });
}
$('btn-confirm-yes').addEventListener('click', () => {
  $('confirm-bar').classList.add('hidden');
  pendingConfirmResolve?.(true);
  pendingConfirmResolve = null;
});
$('btn-confirm-no').addEventListener('click', () => {
  $('confirm-bar').classList.add('hidden');
  pendingConfirmResolve?.(false);
  pendingConfirmResolve = null;
});

function setBusy(busy) {
  $('btn-send').classList.toggle('hidden', busy);
  $('btn-stop').classList.toggle('hidden', !busy);
  $('prompt-input').disabled = busy;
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
    if (/Cannot access contents of|permission/i.test(String(err?.message || ''))) {
      const granted = await ensureHostPermission(tab.url);
      if (granted) return await call();
    }
    throw err;
  }
}

async function runChatTurn(userPrompt, { overrideSelection = '' } = {}) {
  if (!isAuthConnected(settings)) {
    authCard.focus();
    return false;
  }

  setBusy(true);
  abortCtrl = new AbortController();
  let turnUi = null;
  let requestStarted = false;
  try {
    const turn = await executeChatTurn({
      userPrompt,
      history: chatHistory,
      attachPage: $('chk-attach-page').checked,
      overrideSelection,
      systemPrompt: "You are Modelseed AI, a concise and accurate browser assistant. Answer in the user's language and keep the response useful.",
      readPageContext: async ({ overrideSelection: selectionOverride }) => {
        const active = await inspectActiveTabShield();
        const access = classifyPageAccess(active.tab, active.verdict);
        if (!access.allowed) return { ok: false, reason: access.reason };
        try {
          const [{ result }] = await execOnTab(active.tab, injectedReadPageContext);
          const selection = selectionOverride || result?.selection || '';
          const pageText = String(result?.text || '').trim();
          if (!pageText && !selection) return { ok: false, reason: 'page_context_unavailable' };
          const context = [
            'Page: ' + (result?.title || '') + ' (' + (result?.url || active.tab.url) + ')',
            selection ? 'Selected text:\n' + selection : '',
            pageText ? 'Page text:\n' + pageText : '',
          ].filter(Boolean).join('\n\n');
          return { ok: true, context };
        } catch {
          return { ok: false, reason: 'permission_required' };
        }
      },
      onReady: () => {
        requestStarted = true;
        chatHistory.push({ role: 'user', content: userPrompt });
        appendBubble('user', userPrompt);
        turnUi = appendBubble('assistant', 'Думаю…');
      },
      request: ({ messages }) => streamChatCompletion({
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
        model: settings.model,
        messages,
        signal: abortCtrl.signal,
        onDelta: (_delta, full) => {
          renderMarkdownSafe(turnUi.body, full);
          scrollFeed();
        },
      }),
    });

    if (!turn.sent) {
      const err = appendBubble('assistant', '');
      const message = turn.reason === 'privacy_152fz'
        ? 'Эта страница заблокирована правилом 152-ФЗ. Обычный чат без контекста страницы остаётся доступен.'
        : turn.reason === 'unsupported_page'
          ? 'Откройте обычный сайт: браузерные внутренние страницы нельзя читать расширением.'
          : 'Не удалось прочитать вкладку. Откройте нужный сайт и нажмите Alt+M, затем повторите запрос. Для обычного чата снимите флажок «Вкладка».';
      err.body.textContent = message;
      return false;
    }

    const fullAnswer = turn.response.text || '';
    renderMarkdownSafe(turnUi.body, fullAnswer);
    chatHistory.push({ role: 'assistant', content: fullAnswer });
    addAssistantFooter(turnUi.box, fullAnswer, turn.response.usage);
    balanceCtrl.refresh();
    return true;
  } catch (err) {
    if (!turnUi) turnUi = appendBubble('assistant', '');
    renderErrorBox(turnUi.body, err, EXT_SLUG);
    return requestStarted;
  } finally {
    abortCtrl = null;
    setBusy(false);
  }
}

function parseAgentJson(rawText) {
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : rawText).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function runPageAgent(goal) {
  if (!isAuthConnected(settings)) {
    authCard.focus();
    return false;
  }
  const { tab, verdict } = await inspectActiveTabShield();
  const access = classifyPageAccess(tab, verdict);
  if (!access.allowed) {
    const message = access.reason === 'privacy_152fz'
      ? 'Агент остановлен: вкладка заблокирована правилом 152-ФЗ.'
      : access.reason === 'unsupported_page'
        ? 'Агенту нужна обычная веб-страница. Внутренние страницы браузера недоступны.'
        : 'Агент не видит активную вкладку. Откройте обычный сайт и нажмите Alt+M, затем повторите запрос.';
    appendBubble('assistant', message);
    return false;
  }

  appendBubble('user', goal);
  setBusy(true);
  abortCtrl = new AbortController();

  const stepTranscript = [];
  let totalPromptTok = 0;
  let totalCompletionTok = 0;

  try {
    for (let stepIdx = 1; stepIdx <= 6; stepIdx++) {
      if (abortCtrl.signal.aborted) break;

      const liveTab = await chrome.tabs.get(tab.id);
      const livePrivacy = checkUrlPrivacy(liveTab?.url || '', getPrivacyOptions());
      const liveAccess = classifyPageAccess(liveTab, livePrivacy);
      if (!liveAccess.allowed) {
        const message = liveAccess.reason === 'privacy_152fz'
          ? '152-ФЗ: переход на защищённый домен ' + livePrivacy.host + ' (' + livePrivacy.matchedRule + '). Агент остановлен.'
          : 'Агент потерял доступ к вкладке. Откройте нужный сайт и нажмите Alt+M, затем повторите запрос.';
        appendBubble('assistant', message);
        return true;
      }

      const [{ result: snap }] = await execOnTab(tab, injectedSnapshotForAgent);

      const sysPrompt = `Ты — безопасный браузерный ИИ-агент Modelseed. Ты видишь пронумерованные интерактивные элементы [ref] и текст активной вкладки.
Отвечай СТРОГО одним JSON-объектом в одном из форматов:
1) {"action":"click","ref":12,"reason":"зачем кликаем"}
2) {"action":"fill","ref":5,"value":"текст","pressEnter":true,"reason":"что ищем/вводим"}
3) {"action":"scroll","direction":"down","reason":"зачем листаем"}
4) {"action":"done","answer":"подробный структурированный ответ пользователю на русском"}

Правила:
- Если ответ уже виден в тексте страницы, сразу верни action="done".
- Никогда не обходи капчи и не вводи пароли/платёжные реквизиты.`;

      const userState = [
        `ЦЕЛЬ ПОЛЬЗОВАТЕЛЯ: ${goal}`,
        `ШАГ: ${stepIdx} из 6`,
        `URL: ${snap.url}`,
        `ЗАГОЛОВОК: ${snap.title}`,
        `ПРОКРУТКА: ${snap.scrollY} / ${snap.maxScrollY} px`,
        stepTranscript.length ? `УЖЕ ВЫПОЛНЕНО:\n${stepTranscript.join('\n')}` : '',
        `ИНТЕРАКТИВНЫЕ ЭЛЕМЕНТЫ:\n${snap.elements.map((e) => `[${e.ref}] <${e.tag}${e.type ? ` type=${e.type}` : ''}> ${e.label}${e.href ? ` (${e.href})` : ''}`).join('\n')}`,
        `ВИДИМЫЙ ТЕКСТ СТРАНИЦЫ:\n${snap.visibleText}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const stepUi = appendBubble('agent-step', `Шаг ${stepIdx}: анализирую страницу (${snap.elements.length} элементов)…`);
      const res = await completeJsonChat({
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
        model: settings.model,
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: userState },
        ],
        signal: abortCtrl.signal,
      });
      totalPromptTok += res.usage?.prompt_tokens || 0;
      totalCompletionTok += res.usage?.completion_tokens || 0;

      const decision = parseAgentJson(res.text);
      if (!decision || !decision.action) {
        stepUi.box.remove();
        const finalUi = appendBubble('assistant', res.text || 'Агент не смог разобрать ответ модели.');
        addAssistantFooter(finalUi.box, res.text, { prompt_tokens: totalPromptTok, completion_tokens: totalCompletionTok });
        return true;
      }

      if (decision.action === 'done') {
        stepUi.box.remove();
        const finalUi = appendBubble('assistant', decision.answer || 'Готово.');
        addAssistantFooter(finalUi.box, decision.answer || 'Готово.', {
          prompt_tokens: totalPromptTok,
          completion_tokens: totalCompletionTok,
        });
        balanceCtrl.refresh();
        return true;
      }

      const targetEl = snap.elements.find((e) => e.ref === Number(decision.ref));
      const targetDesc = targetEl ? `[${targetEl.ref}] «${targetEl.label || targetEl.tag}»` : decision.action;
      const riskCheck = checkRiskyAction(`${targetEl?.label || ''} ${decision.reason || ''} ${decision.value || ''}`);
      const needConfirm = riskCheck.risky || settings.agentAutoSafe === false;

      renderMarkdownSafe(
        stepUi.body,
        `Шаг ${stepIdx}: **${decision.action}** → ${targetDesc}${decision.reason ? ` — ${decision.reason}` : ''}`
      );

      if (needConfirm) {
        const reasonTag = riskCheck.risky ? `Обнаружено чувствительное действие («${riskCheck.matchedKeyword}»). ` : '';
        const allowed = await requestUserConfirm(
          `${reasonTag}Разрешить: ${decision.action} → ${targetDesc}${decision.value ? ` («${decision.value}»)` : ''}?`
        );
        if (!allowed) {
          appendBubble('assistant', 'Действие отменено пользователем.');
          return true;
        }
      }

      const [{ result: execRes }] = await execOnTab(tab, injectedExecuteAgentStep, [decision]);
      stepTranscript.push(`Шаг ${stepIdx}: ${decision.action} ${targetDesc} -> ${execRes?.ok ? 'OK' : 'ERR'} (${execRes?.detail || ''})`);
      renderMarkdownSafe(
        stepUi.body,
        `Шаг ${stepIdx}: **${decision.action}** → ${targetDesc} · ${execRes?.detail || 'выполнено'}`
      );
      await new Promise((r) => setTimeout(r, 950));
    }

    appendBubble('assistant', 'Достигнут лимит 6 шагов за запуск. Уточните задачу, чтобы продолжить.');
    return true;
  } catch (err) {
    const errBubble = appendBubble('assistant', '');
    renderErrorBox(errBubble.body, err, EXT_SLUG);
    return true;
  } finally {
    abortCtrl = null;
    setBusy(false);
    $('confirm-bar').classList.add('hidden');
  }
}

async function submitCurrentInput() {
  const prompt = $('prompt-input').value.trim();
  if (!prompt || abortCtrl) return;
  if (mode === 'agent') {
    const started = await runPageAgent(prompt);
    if (started) $('prompt-input').value = '';
  } else {
    const sent = await runChatTurn(prompt);
    if (sent) $('prompt-input').value = '';
  }
}

$('btn-send').addEventListener('click', submitCurrentInput);
$('btn-stop').addEventListener('click', () => {
  abortCtrl?.abort();
  if (pendingConfirmResolve) {
    $('confirm-bar').classList.add('hidden');
    pendingConfirmResolve(false);
    pendingConfirmResolve = null;
  }
});
$('prompt-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    submitCurrentInput();
  }
});

$('quick-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-quick]');
  if (!btn || abortCtrl) return;
  if (btn.dataset.quick === 'try') {
    setMode('chat');
    $('chk-attach-page').checked = false;
    runChatTurn('Помоги составить простой план на сегодня из трёх важных дел.');
    return;
  }
  const map = {
    summarize: 'Сделай чёткое структурированное резюме этой страницы: главная суть в 1 абзаце + 5–7 ключевых тезисов.',
    translate: 'Переведи выделенный фрагмент (или основное содержание страницы): с английского на естественный русский, либо с русского на английский.',
    facts: 'Извлеки с этой страницы все конкретные цифры, цены, условия, даты и контакты в виде аккуратного списка.',
    explain: 'Объясни выделенный фрагмент или главную тему этой страницы простыми словами на понятном примере.',
  };
  setMode('chat');
  $('chk-attach-page').checked = true;
  runChatTurn(map[btn.dataset.quick]);
});

$('agent-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-agent]');
  if (!btn || abortCtrl) return;
  setMode('agent');
  runPageAgent(btn.dataset.agent);
});

$('btn-clear-chat').addEventListener('click', () => {
  chatHistory = [];
  const feed = $('chat-feed');
  [...feed.querySelectorAll('.msg')].forEach((m) => m.remove());
  $('welcome-card').classList.remove('hidden');
});

async function handleContextAction(payload) {
  if (!payload || Date.now() - payload.createdAt > 15000) return;
  await chrome.storage.session.remove('pendingContextAction');
  setMode('chat');
  const hasSelection = Boolean(String(payload.selectionText || '').trim());
  // If Chrome already captured the user's selected text, send it directly without
  // requiring activeTab script injection (which fails on restricted or switched tabs).
  $('chk-attach-page').checked = !hasSelection;
  const prompts = {
    'ms-explain': 'Объясни простыми словами выделенный фрагмент:',
    'ms-translate': 'Переведи выделенный фрагмент (RU ↔ EN) максимально естественно:',
    'ms-rewrite': 'Улучши стиль, убери воду и сделай текст яснее:',
    'ms-summarize': 'Сделай краткое структурированное резюме текущей страницы (суть + ключевые пункты).',
  };
  const base = prompts[payload.action] || 'Разбери выделенный фрагмент:';
  const full = hasSelection ? `${base}\n\n«${payload.selectionText}»` : base;
  await runChatTurn(full, { overrideSelection: payload.selectionText });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'REFRESH_TAB_ACCESS') inspectActiveTabShield();
  if (msg?.type === 'CONTEXT_ACTION') handleContextAction(msg.payload);
});

$('btn-settings').addEventListener('click', () => drawer.open(settings));

chrome.tabs.onActivated?.addListener(() => inspectActiveTabShield());
chrome.tabs.onUpdated?.addListener((_id, info) => { if (info.status === 'complete' || info.url) inspectActiveTabShield(); });

await inspectActiveTabShield();
balanceCtrl.refresh();

const { pendingContextAction } = await chrome.storage.session.get('pendingContextAction');
if (pendingContextAction) handleContextAction(pendingContextAction);
