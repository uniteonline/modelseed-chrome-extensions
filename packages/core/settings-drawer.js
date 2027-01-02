/**
 * Shared Obsidian Glass Settings Drawer across all 6 Modelseed extensions (zero emojis).
 */
import { PROVIDER_PRESETS, CURATED_MODELS, fetchModels, normalizeBaseUrl } from './api-client.js';
import { buildWalletUrl, buildSignupUrl } from './auth-flow.js';
import { ensureHostPermission, saveSettings } from './chrome-helpers.js';
import { svgIcon } from './icons.js';
import { applyTheme } from './modelseed-ui.js';

export function mountSettingsDrawer({
  container,
  settings,
  onSave,
  showPrivacyOptions = true,
  showAgentOptions = false,
  utmCampaign = 'chrome-ext',
}) {
  container.textContent = '';

  const backdrop = document.createElement('div');
  backdrop.className = 'drawer-backdrop hidden';

  const drawer = document.createElement('div');
  drawer.className = 'drawer';

  const header = document.createElement('div');
  header.className = 'drawer-header';
  const titleWrap = document.createElement('span');
  titleWrap.className = 'row';
  titleWrap.append(svgIcon('settings', 15), document.createTextNode('Настройки'));
  const closeBtn = document.createElement('button');
  closeBtn.className = 'icon-btn';
  closeBtn.type = 'button';
  closeBtn.appendChild(svgIcon('x', 15));
  header.append(titleWrap, closeBtn);

  const body = document.createElement('div');
  body.className = 'drawer-body';

  // Connected Modelseed account summary
  const accountCard = document.createElement('div');
  accountCard.className = 'account-box stack-sm';
  const accountTitle = document.createElement('div');
  accountTitle.style.fontWeight = '650';
  accountTitle.style.fontSize = '12.5px';
  const accountMeta = document.createElement('div');
  accountMeta.className = 'meta-note';
  const accountActions = document.createElement('div');
  accountActions.className = 'row wrap';
  accountActions.style.marginTop = '4px';

  const walletBtn = document.createElement('a');
  walletBtn.className = 'btn primary sm';
  walletBtn.href = buildWalletUrl(utmCampaign, 'settings_drawer');
  walletBtn.target = '_blank';
  walletBtn.rel = 'noopener noreferrer';
  walletBtn.append(svgIcon('wallet', 14), document.createTextNode('Пополнить баланс'), svgIcon('arrowUpRight', 13));

  const logoutBtn = document.createElement('button');
  logoutBtn.type = 'button';
  logoutBtn.className = 'btn sm';
  logoutBtn.append(svgIcon('logout', 13), document.createTextNode('Выйти'));

  accountActions.append(walletBtn, logoutBtn);
  accountCard.append(accountTitle, accountMeta, accountActions);
  body.appendChild(accountCard);

  // Theme segmented control
  const themeGroup = document.createElement('div');
  const themeLabel = document.createElement('span');
  themeLabel.className = 'label';
  themeLabel.textContent = 'Тема оформления';
  const themeSeg = document.createElement('div');
  themeSeg.className = 'segmented';
  const darkBtn = document.createElement('button');
  darkBtn.type = 'button';
  darkBtn.className = 'seg-btn';
  darkBtn.append(svgIcon('moon', 13), document.createTextNode('Obsidian'));
  const lightBtn = document.createElement('button');
  lightBtn.type = 'button';
  lightBtn.className = 'seg-btn';
  lightBtn.append(svgIcon('sun', 13), document.createTextNode('Светлая'));
  themeSeg.append(darkBtn, lightBtn);
  themeGroup.append(themeLabel, themeSeg);
  body.appendChild(themeGroup);

  let selectedTheme = settings.theme || 'dark';
  const syncThemeUi = () => {
    darkBtn.classList.toggle('active', selectedTheme !== 'light');
    lightBtn.classList.toggle('active', selectedTheme === 'light');
  };
  darkBtn.addEventListener('click', () => { selectedTheme = 'dark'; applyTheme('dark'); syncThemeUi(); });
  lightBtn.addEventListener('click', () => { selectedTheme = 'light'; applyTheme('light'); syncThemeUi(); });

  // Provider
  const provGroup = document.createElement('div');
  const provLabel = document.createElement('label');
  provLabel.className = 'label';
  provLabel.textContent = 'Провайдер API';
  const provSelect = document.createElement('select');
  provSelect.className = 'native-select';
  for (const preset of Object.values(PROVIDER_PRESETS)) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    provSelect.appendChild(opt);
  }
  provGroup.append(provLabel, provSelect);

  // Base URL
  const urlGroup = document.createElement('div');
  const urlLabel = document.createElement('label');
  urlLabel.className = 'label';
  urlLabel.textContent = 'Base URL (OpenAI-совместимый)';
  const urlInput = document.createElement('input');
  urlInput.className = 'input';
  urlInput.type = 'url';
  urlInput.placeholder = 'https://ruapi.modelseed.dev/v1';
  urlGroup.append(urlLabel, urlInput);

  // API Key
  const keyGroup = document.createElement('div');
  const keyLabel = document.createElement('label');
  keyLabel.className = 'label';
  keyLabel.textContent = 'API-ключ (хранится только локально)';
  const keyInput = document.createElement('input');
  keyInput.className = 'input';
  keyInput.type = 'password';
  keyInput.placeholder = 'sk-... (для Ollama оставьте пустым)';
  const keyHint = document.createElement('div');
  keyHint.className = 'meta-note';
  keyHint.style.marginTop = '5px';
  const signupLink = document.createElement('a');
  signupLink.href = buildSignupUrl(utmCampaign, 'settings');
  signupLink.target = '_blank';
  signupLink.rel = 'noopener noreferrer';
  signupLink.style.color = 'var(--lime)';
  signupLink.textContent = 'Получить 200+ бесплатных кредитов Modelseed →';
  keyHint.appendChild(signupLink);
  keyGroup.append(keyLabel, keyInput, keyHint);

  // Model + /v1/models refresh
  const modelGroup = document.createElement('div');
  const modelRow = document.createElement('div');
  modelRow.className = 'row between';
  modelRow.style.marginBottom = '5px';
  const modelLabel = document.createElement('label');
  modelLabel.className = 'label';
  modelLabel.style.marginBottom = '0';
  modelLabel.textContent = 'Модель по умолчанию';
  const refreshModelsBtn = document.createElement('button');
  refreshModelsBtn.type = 'button';
  refreshModelsBtn.className = 'btn xs';
  refreshModelsBtn.append(svgIcon('refresh', 12), document.createTextNode('/v1/models'));
  modelRow.append(modelLabel, refreshModelsBtn);

  const modelSelect = document.createElement('select');
  modelSelect.className = 'native-select';
  const populateModels = (extraIds = []) => {
    const currentVal = modelSelect.value || settings.model;
    modelSelect.textContent = '';
    const seen = new Set();
    for (const m of CURATED_MODELS) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.name} — ${m.tag}`;
      modelSelect.appendChild(opt);
      seen.add(m.id);
    }
    for (const id of extraIds) {
      if (seen.has(id)) continue;
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id;
      modelSelect.appendChild(opt);
      seen.add(id);
    }
    if (currentVal && !seen.has(currentVal)) {
      const opt = document.createElement('option');
      opt.value = currentVal;
      opt.textContent = currentVal;
      modelSelect.appendChild(opt);
    }
    modelSelect.value = currentVal || CURATED_MODELS[0].id;
  };
  populateModels();
  modelGroup.append(modelRow, modelSelect);

  body.append(provGroup, urlGroup, keyGroup, modelGroup);

  // 152-FZ Shield
  let privacySelect = null;
  let extraDomainsInput = null;
  if (showPrivacyOptions) {
    const privCard = document.createElement('div');
    privCard.className = 'account-box stack-sm';
    const privHead = document.createElement('div');
    privHead.className = 'row';
    privHead.style.marginBottom = '2px';
    const shieldSvg = svgIcon('shield', 14);
    shieldSvg.style.color = 'var(--lime)';
    const privTitle = document.createElement('span');
    privTitle.className = 'eyebrow';
    privTitle.textContent = '152-ФЗ щит банков и Госуслуг';
    privHead.append(shieldSvg, privTitle);

    privacySelect = document.createElement('select');
    privacySelect.className = 'native-select';
    [
      ['strict', 'Строгий (58+ банков РФ, Госуслуги, 1С, криптобиржи)'],
      ['paranoid', 'Максимальный (+ личная почта и мессенджеры)'],
    ].forEach(([val, lbl]) => {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = lbl;
      privacySelect.appendChild(o);
    });
    const extraLbl = document.createElement('label');
    extraLbl.className = 'label';
    extraLbl.style.marginTop = '4px';
    extraLbl.textContent = 'Дополнительные запрещённые домены';
    extraDomainsInput = document.createElement('input');
    extraDomainsInput.className = 'input';
    extraDomainsInput.placeholder = 'my-erp.local, corp.ru';
    privCard.append(privHead, privacySelect, extraLbl, extraDomainsInput);
    body.appendChild(privCard);
  }

  let agentAutoCheck = null;
  if (showAgentOptions) {
    const agCard = document.createElement('div');
    agCard.className = 'account-box';
    const lbl = document.createElement('label');
    lbl.className = 'check-row';
    agentAutoCheck = document.createElement('input');
    agentAutoCheck.type = 'checkbox';
    const span = document.createElement('span');
    span.textContent = 'Выполнять чтение/скролл автоматически; оплату, отправку и удаление всегда подтверждать';
    lbl.append(agentAutoCheck, span);
    agCard.appendChild(lbl);
    body.appendChild(agCard);
  }

  const statusMsg = document.createElement('div');
  statusMsg.className = 'meta-note';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn primary block';
  saveBtn.textContent = 'Сохранить настройки';
  body.append(statusMsg, saveBtn);

  drawer.append(header, body);
  backdrop.appendChild(drawer);
  container.appendChild(backdrop);

  let currentSettings = { ...settings };

  const syncFromState = (s) => {
    currentSettings = { ...s };
    selectedTheme = s.theme || 'dark';
    syncThemeUi();
    const hasKey = Boolean(String(s.apiKey || '').trim());
    if (s.provider === 'ollama') {
      accountTitle.textContent = 'Локальный режим Ollama';
      accountMeta.textContent = 'Запросы выполняются напрямую на вашем компьютере.';
      logoutBtn.classList.add('hidden');
    } else if (hasKey) {
      accountTitle.textContent = s.accountName ? s.accountName : 'Аккаунт Modelseed подключён';
      accountMeta.textContent = s.accountEmail
        ? `${s.accountEmail} · API-ключ сохранён локально`
        : 'API-ключ активен (sk-•••). Пополняйте баланс на console.modelseed.dev.';
      logoutBtn.classList.remove('hidden');
    } else {
      accountTitle.textContent = 'Аккаунт Modelseed не подключён';
      accountMeta.textContent = 'Войдите через Google / Яндекс на главном экране или укажите ключ ниже.';
      logoutBtn.classList.add('hidden');
    }
    provSelect.value = s.provider || 'modelseed-ru';
    urlInput.value = s.baseUrl || PROVIDER_PRESETS['modelseed-ru'].baseUrl;
    keyInput.value = s.apiKey || '';
    populateModels();
    modelSelect.value = s.model || CURATED_MODELS[0].id;
    if (privacySelect) privacySelect.value = s.privacyMode || 'strict';
    if (extraDomainsInput) extraDomainsInput.value = s.extraBlockedDomains || '';
    if (agentAutoCheck) agentAutoCheck.checked = s.agentAutoSafe !== false;
  };
  syncFromState(settings);

  logoutBtn.addEventListener('click', async () => {
    const cleared = {
      provider: 'modelseed-ru',
      baseUrl: PROVIDER_PRESETS['modelseed-ru'].baseUrl,
      apiKey: '',
      accountName: '',
      accountEmail: '',
    };
    await saveSettings(cleared);
    try {
      await chrome.runtime?.sendMessage?.({ type: 'OAUTH_CANCEL' });
    } catch {}
    try {
      await chrome.storage?.session?.remove?.(['pendingExtensionOAuth', 'oauthError', 'oauthConnected']);
    } catch {}
    syncFromState({ ...currentSettings, ...cleared });
    onSave?.(cleared);
    backdrop.classList.add('hidden');
  });

  provSelect.addEventListener('change', () => {
    const preset = PROVIDER_PRESETS[provSelect.value];
    if (preset && preset.baseUrl) urlInput.value = preset.baseUrl;
  });

  let fetchedExtraModels = [];
  refreshModelsBtn.addEventListener('click', async () => {
    statusMsg.textContent = 'Загружаю список моделей…';
    try {
      const baseUrl = normalizeBaseUrl(urlInput.value);
      const granted = await ensureHostPermission(baseUrl);
      if (!granted) {
        statusMsg.textContent = 'Нет разрешения браузера на этот домен.';
        return;
      }
      const list = await fetchModels({ baseUrl, apiKey: keyInput.value.trim() });
      fetchedExtraModels = list;
      populateModels(list);
      statusMsg.textContent = `Загружено моделей: ${list.length}`;
    } catch (err) {
      statusMsg.textContent = `Ошибка загрузки: ${err.message}`;
    }
  });

  saveBtn.addEventListener('click', async () => {
    const baseUrl = normalizeBaseUrl(urlInput.value) || PROVIDER_PRESETS['modelseed-ru'].baseUrl;
    const granted = await ensureHostPermission(baseUrl);
    if (!granted) {
      statusMsg.textContent = 'Разрешите доступ к выбранному API-домену.';
      return;
    }
    const nextKey = keyInput.value.trim();
    const keyOrProviderChanged =
      nextKey !== String(currentSettings.apiKey || '').trim() ||
      provSelect.value !== (currentSettings.provider || 'modelseed-ru');
    const next = {
      provider: provSelect.value,
      baseUrl,
      apiKey: nextKey,
      model: modelSelect.value,
      theme: selectedTheme,
      ...(keyOrProviderChanged ? { accountName: '', accountEmail: '' } : {}),
      ...(privacySelect ? { privacyMode: privacySelect.value } : {}),
      ...(extraDomainsInput ? { extraBlockedDomains: extraDomainsInput.value.trim() } : {}),
      ...(agentAutoCheck ? { agentAutoSafe: agentAutoCheck.checked } : {}),
    };
    await saveSettings(next);
    currentSettings = { ...currentSettings, ...next };
    statusMsg.textContent = 'Сохранено';
    onSave?.(next, fetchedExtraModels);
    setTimeout(() => backdrop.classList.add('hidden'), 220);
  });

  closeBtn.addEventListener('click', () => backdrop.classList.add('hidden'));
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  });

  return {
    open(currentSettings) {
      syncFromState(currentSettings);
      statusMsg.textContent = '';
      backdrop.classList.remove('hidden');
    },
    close() {
      backdrop.classList.add('hidden');
    },
  };
}
