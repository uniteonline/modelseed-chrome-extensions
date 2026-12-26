/**
 * Shared Modelseed UI widgets for ALL 4 Chrome extensions:
 * 1) 1-Click Google (Gmail) & Yandex ID Auth Card (auto-creates Modelseed account + API key)
 * 2) Unified Live Balance Pill + External "+ Пополнить" Top-up Button
 * 3) Inline AI Model Selector synchronized with storage & Settings Drawer
 * 4) Insufficient-credits (402) / Error callout with direct external Modelseed Wallet CTA
 */
import { CURATED_MODELS, fetchBalance, humanizeApiError, PROVIDER_PRESETS } from './api-client.js';
import { buildWalletUrl, pollExtensionOAuth, startExtensionOAuth } from './auth-flow.js';
import { saveSettings } from './chrome-helpers.js';

export function isAuthConnected(settings) {
  return settings.provider === 'ollama' || Boolean(String(settings.apiKey || '').trim());
}

/**
 * Populates a <select> with Modelseed curated models + any custom model ID,
 * and binds change events to persist selection.
 */
export function bindModelSelect(selectEl, getSettings, onModelChange) {
  const render = () => {
    const s = getSettings();
    const current = s.model || CURATED_MODELS[0].id;
    selectEl.textContent = '';
    let found = false;
    for (const m of CURATED_MODELS) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.name} · ${m.tag}`;
      selectEl.appendChild(opt);
      if (m.id === current) found = true;
    }
    if (!found && current) {
      const opt = document.createElement('option');
      opt.value = current;
      opt.textContent = current;
      selectEl.appendChild(opt);
    }
    selectEl.value = current;
  };

  render();
  selectEl.addEventListener('change', async () => {
    const nextModel = selectEl.value;
    await saveSettings({ model: nextModel });
    onModelChange?.(nextModel);
  });

  return { sync: render };
}

/**
 * Manages the topbar live balance pill + external "+ Пополнить" link.
 */
export function createBalanceController({ balanceEl, topupEl, extSlug, getSettings }) {
  if (topupEl) {
    topupEl.href = buildWalletUrl(extSlug, 'topbar');
  }
  if (balanceEl && balanceEl.tagName === 'A') {
    balanceEl.href = buildWalletUrl(extSlug, 'balance_pill');
  }

  let lastBalance = null;

  async function refresh() {
    const s = getSettings();
    if (!balanceEl) return null;
    if (s.provider === 'ollama') {
      balanceEl.textContent = 'Ollama · локально';
      balanceEl.className = 'pill ok';
      balanceEl.classList.remove('hidden');
      return null;
    }
    if (!s.apiKey) {
      balanceEl.classList.add('hidden');
      lastBalance = null;
      return null;
    }
    const bal = await fetchBalance({ baseUrl: s.baseUrl, apiKey: s.apiKey });
    if (bal) {
      lastBalance = bal;
      balanceEl.textContent = `${bal.remainingCredits.toLocaleString('ru-RU')} кред.`;
      balanceEl.title = `Баланс Modelseed: ${bal.remainingCredits.toLocaleString('ru-RU')} кред. ($${bal.remainingUsd.toFixed(2)}) · Нажмите для пополнения`;
      balanceEl.className = `pill ${bal.remainingCredits > 50 ? 'ok' : bal.remainingCredits > 0 ? 'warn' : 'danger'}`;
      balanceEl.classList.remove('hidden');
      return bal;
    }
    return lastBalance;
  }

  return { refresh, getLastBalance: () => lastBalance };
}

/**
 * Renders the 1-click Google (Gmail) + Yandex ID login card inside `container`.
 * Automatically hides itself once connected and shows a live waiting/polling panel while OAuth runs.
 */
export function mountAuthCard({
  container,
  extSlug,
  extLabel,
  headline,
  subtitle,
  getSettings,
  onConnected,
  onOpenSettings,
}) {
  let pollAbort = null;
  let lastLoginUrl = '';

  container.textContent = '';
  container.className = 'card accent auth-card stack hidden';

  const topRow = document.createElement('div');
  topRow.className = 'row between';
  const giftBadge = document.createElement('span');
  giftBadge.className = 'pill ok';
  giftBadge.textContent = '🎁 +200 бесплатных кредитов';
  const brandHint = document.createElement('span');
  brandHint.className = 'meta-note';
  brandHint.textContent = 'Modelseed · без VPN';
  topRow.append(giftBadge, brandHint);

  const titleEl = document.createElement('div');
  titleEl.className = 'auth-title';
  titleEl.textContent = headline || 'Войдите за 1 клик через Google или Яндекс';

  const descEl = document.createElement('div');
  descEl.className = 'meta-note';
  descEl.textContent =
    subtitle ||
    'Аккаунт Modelseed и API-ключ создадутся автоматически. Можно выбирать любые модели (Claude, GPT, DeepSeek, Gemini) и пополнять через СБП от 100 ₽.';

  const btnGrid = document.createElement('div');
  btnGrid.className = 'auth-btn-grid';

  const makeOAuthBtn = (provider, badgeChar, badgeClass, labelText) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn oauth-btn oauth-${provider}`;
    btn.dataset.provider = provider;
    const badge = document.createElement('span');
    badge.className = `oauth-badge ${badgeClass}`;
    badge.textContent = badgeChar;
    const lbl = document.createElement('span');
    lbl.textContent = labelText;
    btn.append(badge, lbl);
    return btn;
  };

  const googleBtn = makeOAuthBtn('google', 'G', 'badge-google', 'Войти через Google (Gmail)');
  const yandexBtn = makeOAuthBtn('yandex', 'Я', 'badge-yandex', 'Войти через Яндекс ID');
  btnGrid.append(googleBtn, yandexBtn);

  // Live waiting banner during OAuth
  const waitBox = document.createElement('div');
  waitBox.className = 'auth-wait hidden stack';
  const waitMsg = document.createElement('div');
  waitMsg.className = 'auth-wait-msg';
  const waitActions = document.createElement('div');
  waitActions.className = 'row';
  const reopenBtn = document.createElement('a');
  reopenBtn.className = 'btn sm';
  reopenBtn.target = '_blank';
  reopenBtn.rel = 'noopener noreferrer';
  reopenBtn.textContent = '↗ Открыть вкладку входа';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn sm';
  cancelBtn.textContent = 'Отмена';
  waitActions.append(reopenBtn, cancelBtn);
  waitBox.append(waitMsg, waitActions);

  const errNote = document.createElement('div');
  errNote.className = 'auth-error hidden';

  const footerRow = document.createElement('div');
  footerRow.className = 'row between wrap auth-alt-row';
  const emailBtn = document.createElement('button');
  emailBtn.type = 'button';
  emailBtn.className = 'link-btn';
  emailBtn.textContent = 'Войти по email / Telegram';
  const manualBtn = document.createElement('button');
  manualBtn.type = 'button';
  manualBtn.className = 'link-btn';
  manualBtn.textContent = 'Ввести API-ключ / Ollama';
  footerRow.append(emailBtn, manualBtn);

  container.append(topRow, titleEl, descEl, btnGrid, waitBox, errNote, footerRow);

  function setLoadingState(loading, codeText = '') {
    googleBtn.disabled = loading;
    yandexBtn.disabled = loading;
    emailBtn.disabled = loading;
    waitBox.classList.toggle('hidden', !loading);
    if (loading) {
      waitMsg.textContent = codeText
        ? `⏳ Завершите вход в открытой вкладке браузера (код: ${codeText}). Расширение подключится автоматически…`
        : '⏳ Открываю страницу входа Modelseed…';
      reopenBtn.href = lastLoginUrl || '#';
    }
  }

  function showError(msg) {
    errNote.textContent = msg ? `⚠️ ${msg}` : '';
    errNote.classList.toggle('hidden', !msg);
  }

  async function launchProvider(provider) {
    pollAbort?.abort();
    pollAbort = new AbortController();
    showError('');
    setLoadingState(true, '');
    try {
      const started = await startExtensionOAuth({
        provider,
        extSlug,
        extLabel,
      });
      lastLoginUrl = started.loginUrl;
      setLoadingState(true, started.userCode);

      const done = await pollExtensionOAuth({
        deviceCode: started.deviceCode,
        intervalSec: started.intervalSec,
        signal: pollAbort.signal,
      });

      const nextPartial = {
        provider: 'modelseed-ru',
        baseUrl: PROVIDER_PRESETS['modelseed-ru'].baseUrl,
        apiKey: done.apiKey,
        accountName: done.account?.display_name || done.account?.username || '',
        accountEmail: done.account?.email || '',
      };
      await saveSettings(nextPartial);
      setLoadingState(false);
      container.classList.add('hidden');
      onConnected?.(nextPartial);
    } catch (err) {
      setLoadingState(false);
      if (err?.name !== 'AbortError') {
        showError(err?.message || 'Не удалось завершить вход');
      }
    } finally {
      pollAbort = null;
    }
  }

  googleBtn.addEventListener('click', () => launchProvider('google'));
  yandexBtn.addEventListener('click', () => launchProvider('yandex'));
  emailBtn.addEventListener('click', () => launchProvider('account'));
  manualBtn.addEventListener('click', () => onOpenSettings?.());
  cancelBtn.addEventListener('click', () => {
    pollAbort?.abort();
    pollAbort = null;
    setLoadingState(false);
  });

  function sync() {
    const connected = isAuthConnected(getSettings());
    container.classList.toggle('hidden', connected);
    if (connected && pollAbort) {
      pollAbort.abort();
      pollAbort = null;
      setLoadingState(false);
    }
  }

  sync();
  return {
    sync,
    focus() {
      container.classList.remove('hidden');
      container.scrollIntoView({ behavior: 'smooth', block: 'start' });
      googleBtn.focus();
    },
  };
}

/**
 * Renders an API error safely with a prominent external Modelseed Wallet top-up button
 * whenever credits are exhausted (HTTP 402 / insufficient quota / 0 balance).
 */
export function renderErrorBox(targetEl, err, extSlug) {
  const msg = humanizeApiError(err);
  const raw = String(err?.message || err || '');
  const isBalanceErr = err?.status === 402 || /insufficient|quota|balance|кредит/i.test(raw + ' ' + msg);
  targetEl.textContent = '';

  const p = document.createElement('p');
  p.className = 'ms-md-p';
  p.textContent = `⚠️ ${msg}`;
  targetEl.appendChild(p);

  if (isBalanceErr) {
    const cta = document.createElement('a');
    cta.className = 'btn primary sm block';
    cta.style.marginTop = '8px';
    cta.href = buildWalletUrl(extSlug, 'zero_balance');
    cta.target = '_blank';
    cta.rel = 'noopener noreferrer';
    cta.textContent = '💳 Пополнить баланс Modelseed (СБП / USDT) →';
    targetEl.appendChild(cta);
  }
}
