/**
 * Shared Modelseed Flagship UI widgets for ALL 6 Chrome extensions:
 * 1) Theme controller (Smoked Obsidian Dark / Crisp Alabaster Light)
 * 2) Bespoke Floating Glass Model Picker (zero ugly native OS <select>)
 * 3) HUD Live Tabular Balance Pill + Direct External Modelseed Top-Up Link
 * 4) Editorial 1-Click Google (Gmail) & Yandex ID OAuth Hero Card
 * 5) Zero-balance / 402 Error Box with 1-click Modelseed Wallet CTA
 */
import { CURATED_MODELS, fetchBalance, humanizeApiError, isBalanceError } from './api-client.js';
import { buildWalletUrl, PENDING_EXTENSION_OAUTH_KEY as PENDING } from './auth-flow.js';
import { saveSettings } from './chrome-helpers.js';
import { svgIcon } from './icons.js';

export function isAuthConnected(settings) {
  return settings.provider === 'ollama' || Boolean(String(settings.apiKey || '').trim());
}

export function applyTheme(theme = 'dark') {
  const mode = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', mode);
  return mode;
}

export function mountThemeToggle(buttonEl, getSettings, onChange) {
  if (!buttonEl) return { sync() {} };
  const sync = () => {
    const isLight = getSettings().theme === 'light';
    applyTheme(isLight ? 'light' : 'dark');
    buttonEl.textContent = '';
    buttonEl.appendChild(svgIcon(isLight ? 'moon' : 'sun', 15));
    buttonEl.title = isLight ? 'Тёмная тема Obsidian' : 'Светлая тема';
  };
  buttonEl.addEventListener('click', async () => {
    const next = getSettings().theme === 'light' ? 'dark' : 'light';
    await saveSettings({ theme: next });
    onChange?.(next);
    sync();
  });
  sync();
  return { sync };
}

/**
 * Bespoke floating Obsidian Glass Model Picker — replaces clunky OS <select>.
 */
export function mountModelPicker({
  container,
  getSettings,
  onModelChange,
  compact = false,
  dropUp = false,
  extraModels = [],
}) {
  let dynamicModels = [...extraModels];
  let open = false;

  container.textContent = '';
  container.className = `model-picker${compact ? ' compact' : ''}${dropUp ? ' drop-up' : ''}`;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'mp-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  const triggerLeft = document.createElement('span');
  triggerLeft.className = 'mp-trigger-left';
  const dot = document.createElement('span');
  dot.className = 'mp-dot';
  const nameSpan = document.createElement('span');
  nameSpan.className = 'mp-name';
  const tagSpan = document.createElement('span');
  tagSpan.className = 'mp-tag-inline';
  triggerLeft.append(dot, nameSpan, tagSpan);

  const chev = svgIcon('chevronDown', 14, 'mp-chev');
  trigger.append(triggerLeft, chev);

  const menu = document.createElement('div');
  menu.className = 'mp-menu hidden';
  menu.setAttribute('role', 'listbox');

  container.append(trigger, menu);

  function getModelMeta(id) {
    return (
      CURATED_MODELS.find((m) => m.id === id) || {
        id,
        name: id,
        tag: 'Пользовательская модель',
        priceShort: '',
        vision: false,
      }
    );
  }

  function renderTrigger() {
    const current = getSettings().model || CURATED_MODELS[0].id;
    const meta = getModelMeta(current);
    nameSpan.textContent = meta.name;
    tagSpan.textContent = !compact && meta.priceShort ? `· ${meta.priceShort}/1M` : '';
  }

  function renderMenu() {
    const current = getSettings().model || CURATED_MODELS[0].id;
    menu.textContent = '';
    const seen = new Set();
    const items = [];
    for (const m of CURATED_MODELS) {
      seen.add(m.id);
      items.push(m);
    }
    for (const id of dynamicModels) {
      if (seen.has(id)) continue;
      seen.add(id);
      items.push({ id, name: id, tag: 'Из /v1/models', priceShort: '' });
    }
    if (current && !seen.has(current)) {
      items.unshift({ id: current, name: current, tag: 'Выбрана вручную', priceShort: '' });
    }

    for (const m of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mp-item${m.id === current ? ' selected' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(m.id === current));
      btn.dataset.modelId = m.id;

      const main = document.createElement('span');
      main.className = 'mp-item-main';
      const t = document.createElement('span');
      t.className = 'mp-item-title';
      t.textContent = m.name;
      const sub = document.createElement('span');
      sub.className = 'mp-item-sub';
      sub.textContent = m.tag || m.id;
      main.append(t, sub);

      const right = document.createElement('span');
      right.className = 'mp-item-right';
      if (m.priceShort) {
        const pr = document.createElement('span');
        pr.className = 'mp-price';
        pr.textContent = m.priceShort;
        right.appendChild(pr);
      }
      if (m.id === current) {
        right.appendChild(svgIcon('check', 14, 'mp-check'));
      }
      btn.append(main, right);

      btn.addEventListener('click', async () => {
        setOpen(false);
        await saveSettings({ model: m.id });
        onModelChange?.(m.id);
        renderTrigger();
        renderMenu();
      });
      menu.appendChild(btn);
    }
  }

  function setOpen(next) {
    open = next;
    menu.classList.toggle('hidden', !open);
    trigger.setAttribute('aria-expanded', String(open));
    if (open) renderMenu();
  }

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!open);
  });

  document.addEventListener('click', (e) => {
    if (open && !container.contains(e.target)) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (open && e.key === 'Escape') setOpen(false);
  });

  renderTrigger();

  return {
    sync() {
      renderTrigger();
      if (open) renderMenu();
    },
    setExtraModels(list) {
      dynamicModels = Array.isArray(list) ? list : [];
      if (open) renderMenu();
    },
    async select(modelId) {
      await saveSettings({ model: modelId });
      onModelChange?.(modelId);
      renderTrigger();
      if (open) renderMenu();
    },
  };
}

/**
 * Manages the HUD topbar live tabular credit balance + external "+ Пополнить" link.
 */
export function createBalanceController({ balanceEl, topupEl, extSlug, getSettings }) {
  if (topupEl) {
    topupEl.href = buildWalletUrl(extSlug, 'topbar');
  }
  if (balanceEl && balanceEl.tagName === 'A') {
    balanceEl.href = buildWalletUrl(extSlug, 'balance_pill');
  }

  let lastBalance = null;

  function renderChip(numText, unitText, stateClass = '') {
    balanceEl.textContent = '';
    balanceEl.className = `balance-chip${stateClass ? ' ' + stateClass : ''}`;
    const num = document.createElement('span');
    num.className = 'balance-num';
    num.textContent = numText;
    const unit = document.createElement('span');
    unit.className = 'balance-unit';
    unit.textContent = unitText;
    balanceEl.append(num, unit);
    balanceEl.classList.remove('hidden');
  }

  async function refresh() {
    const s = getSettings();
    if (!balanceEl) return null;
    if (s.provider === 'ollama') {
      renderChip('Ollama', 'лок.');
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
      const cls = bal.remainingCredits <= 0 ? 'zero' : bal.remainingCredits <= 50 ? 'low' : '';
      renderChip(bal.remainingCredits.toLocaleString('ru-RU'), 'кред.', cls);
      balanceEl.title = `Баланс Modelseed: ${bal.remainingCredits.toLocaleString('ru-RU')} кред. ($${bal.remainingUsd.toFixed(2)}) · Пополнить`;
      return bal;
    }
    lastBalance = null;
    balanceEl.classList.add('hidden');
    return null;
  }

  return { refresh, getLastBalance: () => lastBalance };
}

/**
 * Editorial Obsidian Glass 1-click Google (Gmail) & Yandex ID Auth Hero Card.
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
  let refreshing = Promise.resolve();
  let lastLoginUrl = '';

  container.textContent = '';
  container.className = 'auth-hero hidden';

  const head = document.createElement('div');
  head.className = 'auth-head';
  const brandRow = document.createElement('div');
  brandRow.className = 'auth-brand-row';
  brandRow.appendChild(svgIcon('modelseed', 22));
  const brandLbl = document.createElement('span');
  brandLbl.style.fontWeight = '650';
  brandLbl.style.fontSize = '12.5px';
  brandLbl.textContent = 'Modelseed';
  brandRow.appendChild(brandLbl);

  const giftBadge = document.createElement('span');
  giftBadge.className = 'badge lime';
  giftBadge.textContent = 'Бонус до 300 кредитов';
  head.append(brandRow, giftBadge);

  const titleEl = document.createElement('div');
  titleEl.className = 'auth-title';
  titleEl.textContent = headline || 'Войдите за 1 клик, чтобы запустить ИИ';

  const descEl = document.createElement('div');
  descEl.className = 'auth-desc';
  descEl.textContent = [
    'При первой регистрации через Google или Яндекс можно получить 200–300 кредитов. Один бонус на сеть.',
    subtitle,
  ].filter(Boolean).join(' ');

  const btns = document.createElement('div');
  btns.className = 'auth-buttons';

  const makeOAuthBtn = (provider, iconName, labelText) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `oauth-btn oauth-${provider}`;
    btn.dataset.provider = provider;
    btn.appendChild(svgIcon(iconName, 18));
    const lbl = document.createElement('span');
    lbl.textContent = labelText;
    btn.appendChild(lbl);
    return btn;
  };

  const googleBtn = makeOAuthBtn('google', 'google', 'Продолжить с Google (Gmail)');
  const yandexBtn = makeOAuthBtn('yandex', 'yandex', 'Продолжить с Яндекс ID');
  btns.append(googleBtn, yandexBtn);

  const waitBox = document.createElement('div');
  waitBox.className = 'auth-wait hidden stack-sm';
  const waitMsg = document.createElement('div');
  waitMsg.className = 'auth-wait-msg';
  const waitActions = document.createElement('div');
  waitActions.className = 'row';
  const reopenBtn = document.createElement('a');
  reopenBtn.className = 'btn xs';
  reopenBtn.target = '_blank';
  reopenBtn.rel = 'noopener noreferrer';
  reopenBtn.append(svgIcon('arrowUpRight', 13), document.createTextNode('Открыть вкладку входа'));
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn xs ghost';
  cancelBtn.textContent = 'Отмена';
  waitActions.append(reopenBtn, cancelBtn);
  waitBox.append(waitMsg, waitActions);

  const errNote = document.createElement('div');
  errNote.className = 'auth-error hidden';

  const footerRow = document.createElement('div');
  footerRow.className = 'auth-alt-row';
  const emailBtn = document.createElement('button');
  emailBtn.type = 'button';
  emailBtn.className = 'link-btn';
  emailBtn.textContent = 'Войти по email / Telegram';
  const manualBtn = document.createElement('button');
  manualBtn.type = 'button';
  manualBtn.className = 'link-btn';
  manualBtn.textContent = 'Свой API-ключ / Ollama';
  footerRow.append(emailBtn, manualBtn);

  container.append(head, titleEl, descEl, btns, waitBox, errNote, footerRow);

  function setLoadingState(loading, codeText = '') {
    googleBtn.disabled = loading;
    yandexBtn.disabled = loading;
    emailBtn.disabled = loading;
    manualBtn.disabled = loading;
    reopenBtn.classList.toggle('hidden', !codeText);
    waitBox.classList.toggle('hidden', !loading);
    if (loading) {
      waitMsg.textContent = '';
      if (codeText) {
        waitMsg.append(
          document.createTextNode('Завершите вход в открытой вкладке · код '),
          Object.assign(document.createElement('span'), { className: 'auth-code', textContent: codeText }),
          document.createTextNode(' — расширение подключится автоматически.')
        );
      } else {
        waitMsg.textContent = 'Открываю страницу входа Modelseed…';
      }
      reopenBtn.href = lastLoginUrl || '#';
    }
  }

  function showError(msg) {
    errNote.textContent = msg || '';
    errNote.classList.toggle('hidden', !msg);
  }

  // The worker is the only poller. Read the state on mount as well as on change:
  // approval can finish while the panel is closed, or during its initial load.
  async function refreshOAuth() {
    const session = chrome.storage.session;
    const { [PENDING]: pending, oauthError, oauthConnected } =
      await session.get([PENDING, 'oauthError', 'oauthConnected']);
    lastLoginUrl = pending?.loginUrl || '';
    setLoadingState(Boolean(pending && !pending.saved), pending?.userCode);
    showError(oauthError || '');
    if (oauthConnected) {
      // Do not replace this extension's model or UI preferences with shared defaults.
      const latest = await chrome.storage.local.get(['apiKey','provider','baseUrl','accountName','accountEmail']);
      await session.remove('oauthConnected');
      if (latest.apiKey && latest.provider === 'modelseed-ru') {
        container.classList.add('hidden');
        await onConnected?.(latest);
      }
    }
  }

  function refresh() {
    refreshing = refreshing.then(refreshOAuth).catch(err => showError(err.message));
  }

  async function send(type, provider) {
    if (type === 'OAUTH_START') {
      showError('');
      setLoadingState(true);
    }
    try {
      const reply = await chrome.runtime.sendMessage({ type, provider, extSlug, extLabel });
      if (!reply?.ok) throw Error('Не удалось связаться с расширением. Повторите вход.');
      refresh();
    } catch (err) {
      setLoadingState(false);
      showError(err.message);
    }
  }

  googleBtn.addEventListener('click', () => send('OAUTH_START', 'google'));
  yandexBtn.addEventListener('click', () => send('OAUTH_START', 'yandex'));
  emailBtn.addEventListener('click', () => send('OAUTH_START', 'account'));
  manualBtn.addEventListener('click', () => onOpenSettings?.());
  cancelBtn.addEventListener('click', () => send('OAUTH_CANCEL'));
  chrome.storage.session.onChanged.addListener(changes => {
    if (changes.oauthConnected?.newValue || changes.oauthError ||
        (changes[PENDING] && changes[PENDING].oldValue?.deviceCode !== changes[PENDING].newValue?.deviceCode)) {
      refresh();
    }
  });

  function sync() {
    container.classList.toggle('hidden', isAuthConnected(getSettings()));
  }

  sync();
  refresh();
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
 * Renders API errors cleanly; for 402 / zero balance shows a crisp Modelseed Lime top-up CTA.
 */
export function renderErrorBox(targetEl, err, extSlug) {
  const msg = humanizeApiError(err);
  const isBalanceErr = isBalanceError(err);
  targetEl.textContent = '';

  const p = document.createElement('p');
  p.className = 'ms-md-p';
  p.style.color = isBalanceErr ? 'var(--fg)' : 'var(--danger)';
  p.textContent = msg;
  targetEl.appendChild(p);

  if (isBalanceErr) {
    const cta = document.createElement('a');
    cta.className = 'btn primary sm block';
    cta.style.marginTop = '10px';
    cta.href = buildWalletUrl(extSlug, 'zero_balance');
    cta.target = '_blank';
    cta.rel = 'noopener noreferrer';
    cta.append(
      svgIcon('wallet', 14),
      document.createTextNode('Пополнить баланс Modelseed (СБП / USDT)'),
      svgIcon('arrowUpRight', 13)
    );
    targetEl.appendChild(cta);
  }
}
