/**
 * Shared reusable Settings Drawer UI controller across all 4 extensions.
 */
import { PROVIDER_PRESETS, CURATED_MODELS, fetchModels, normalizeBaseUrl } from './api-client.js';
import { buildWalletUrl } from './auth-flow.js';
import { ensureHostPermission, saveSettings } from './chrome-helpers.js';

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
  const title = document.createElement('span');
  title.textContent = '⚙️ Настройки API и приватности';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'icon-btn';
  closeBtn.type = 'button';
  closeBtn.textContent = '✕';
  header.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'drawer-body';

  // Connected Modelseed account card (top of settings)
  const accountCard = document.createElement('div');
  accountCard.className = 'account-box stack';
  const accountTitle = document.createElement('div');
  accountTitle.style.fontWeight = '700';
  accountTitle.style.fontSize = '12.5px';
  const accountMeta = document.createElement('div');
  accountMeta.className = 'meta-note';
  const accountActions = document.createElement('div');
  accountActions.className = 'row wrap';
  const walletBtn = document.createElement('a');
  walletBtn.className = 'btn primary sm';
  walletBtn.href = buildWalletUrl(utmCampaign, 'settings_drawer');
  walletBtn.target = '_blank';
  walletBtn.rel = 'noopener noreferrer';
  walletBtn.textContent = '💳 Пополнить баланс (СБП / USDT) →';
  const logoutBtn = document.createElement('button');
  logoutBtn.type = 'button';
  logoutBtn.className = 'btn sm';
  logoutBtn.textContent = 'Выйти';
  accountActions.append(walletBtn, logoutBtn);
  accountCard.append(accountTitle, accountMeta, accountActions);
  body.appendChild(accountCard);

  // Provider select
  const provGroup = document.createElement('div');
  const provLabel = document.createElement('label');
  provLabel.className = 'label';
  provLabel.textContent = 'Провайдер / шлюз';
  const provSelect = document.createElement('select');
  provSelect.className = 'select';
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
  keyLabel.textContent = 'API-ключ (хранится только локально на вашем ПК)';
  const keyInput = document.createElement('input');
  keyInput.className = 'input';
  keyInput.type = 'password';
  keyInput.placeholder = 'sk-... (для Ollama оставьте пустым)';
  const keyHint = document.createElement('div');
  keyHint.className = 'meta-note';
  keyHint.style.marginTop = '5px';
  const signupLink = document.createElement('a');
  signupLink.href = `https://console.modelseed.dev/sign-up?tool=${encodeURIComponent(utmCampaign)}&utm_source=chrome_ext&utm_medium=settings&utm_campaign=${encodeURIComponent(utmCampaign)}`;
  signupLink.target = '_blank';
  signupLink.rel = 'noopener noreferrer';
  signupLink.textContent = 'Получить 200+ бесплатных кредитов (СБП / без VPN) →';
  keyHint.appendChild(signupLink);
  keyGroup.append(keyLabel, keyInput, keyHint);

  // Model selector + refresh
  const modelGroup = document.createElement('div');
  const modelRow = document.createElement('div');
  modelRow.className = 'row between';
  const modelLabel = document.createElement('label');
  modelLabel.className = 'label';
  modelLabel.style.marginBottom = '0';
  modelLabel.textContent = 'Модель ИИ';
  const refreshModelsBtn = document.createElement('button');
  refreshModelsBtn.type = 'button';
  refreshModelsBtn.className = 'btn sm';
  refreshModelsBtn.textContent = '↻ /v1/models';
  modelRow.append(modelLabel, refreshModelsBtn);

  const modelSelect = document.createElement('select');
  modelSelect.className = 'select';
  modelSelect.style.marginTop = '4px';
  const populateModels = (extraIds = []) => {
    const currentVal = modelSelect.value || settings.model;
    modelSelect.textContent = '';
    const seen = new Set();
    for (const m of CURATED_MODELS) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.name} · ${m.tag}`;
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

  // Optional 152-FZ shield controls
  let privacySelect = null;
  let extraDomainsInput = null;
  if (showPrivacyOptions) {
    const privCard = document.createElement('div');
    privCard.className = 'card stack';
    const privTitle = document.createElement('div');
    privTitle.className = 'section-title';
    privTitle.textContent = '🛡️ 152-ФЗ щит банков и Госуслуг';
    privacySelect = document.createElement('select');
    privacySelect.className = 'select';
    [
      ['strict', 'Строгий (58+ банков РФ, Госуслуги, 1С, криптобиржи)'],
      ['paranoid', 'Максимальный (+ блокировать личную почту и мессенджеры)'],
    ].forEach(([val, lbl]) => {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = lbl;
      privacySelect.appendChild(o);
    });
    const extraLbl = document.createElement('label');
    extraLbl.className = 'label';
    extraLbl.textContent = 'Доп. запрещённые домены (через запятую)';
    extraDomainsInput = document.createElement('input');
    extraDomainsInput.className = 'input';
    extraDomainsInput.placeholder = 'my-erp.local, corp.ru';
    privCard.append(privTitle, privacySelect, extraLbl, extraDomainsInput);
    body.appendChild(privCard);
  }

  // Optional Agent confirmation policy
  let agentAutoCheck = null;
  if (showAgentOptions) {
    const agCard = document.createElement('div');
    agCard.className = 'card row';
    agentAutoCheck = document.createElement('input');
    agentAutoCheck.type = 'checkbox';
    agentAutoCheck.id = 'agent-auto-safe';
    const agLbl = document.createElement('label');
    agLbl.htmlFor = 'agent-auto-safe';
    agLbl.style.fontSize = '12px';
    agLbl.textContent = 'Выполнять безопасные шаги (скролл/чтение) автоматически; оплату, отправку и удаление всегда спрашивать';
    agCard.append(agentAutoCheck, agLbl);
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

  const syncFromState = (s) => {
    const hasKey = Boolean(String(s.apiKey || '').trim());
    if (s.provider === 'ollama') {
      accountTitle.textContent = '🖥️ Локальный режим Ollama';
      accountMeta.textContent = 'Запросы идут напрямую на ваш ПК (без облачного аккаунта).';
      logoutBtn.classList.add('hidden');
    } else if (hasKey) {
      accountTitle.textContent = s.accountName
        ? `✓ Аккаунт Modelseed: ${s.accountName}`
        : '✓ Аккаунт Modelseed подключён';
      accountMeta.textContent = s.accountEmail
        ? `${s.accountEmail} · API-ключ сохранён локально`
        : 'API-ключ активен (sk-•••). Пополняйте баланс в личном кабинете Modelseed.';
      logoutBtn.classList.remove('hidden');
    } else {
      accountTitle.textContent = 'Аккаунт Modelseed не подключён';
      accountMeta.textContent = 'Войдите через Google или Яндекс на главном экране или введите API-ключ ниже.';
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
    syncFromState({ ...settings, ...cleared });
    onSave?.(cleared);
    backdrop.classList.add('hidden');
  });

  provSelect.addEventListener('change', () => {
    const preset = PROVIDER_PRESETS[provSelect.value];
    if (preset && preset.baseUrl) urlInput.value = preset.baseUrl;
  });

  refreshModelsBtn.addEventListener('click', async () => {
    statusMsg.textContent = 'Загружаю список моделей...';
    try {
      const baseUrl = normalizeBaseUrl(urlInput.value);
      const granted = await ensureHostPermission(baseUrl);
      if (!granted) {
        statusMsg.textContent = 'Нет разрешения браузера на этот домен.';
        return;
      }
      const list = await fetchModels({ baseUrl, apiKey: keyInput.value.trim() });
      populateModels(list);
      statusMsg.textContent = `Загружено моделей: ${list.length}`;
    } catch (err) {
      statusMsg.textContent = `Ошибка загрузки моделей: ${err.message}`;
    }
  });

  saveBtn.addEventListener('click', async () => {
    const baseUrl = normalizeBaseUrl(urlInput.value) || PROVIDER_PRESETS['modelseed-ru'].baseUrl;
    const granted = await ensureHostPermission(baseUrl);
    if (!granted) {
      statusMsg.textContent = 'Разрешите доступ к выбранному API-домену, чтобы отправлять запросы.';
      return;
    }
    const next = {
      provider: provSelect.value,
      baseUrl,
      apiKey: keyInput.value.trim(),
      model: modelSelect.value,
      ...(privacySelect ? { privacyMode: privacySelect.value } : {}),
      ...(extraDomainsInput ? { extraBlockedDomains: extraDomainsInput.value.trim() } : {}),
      ...(agentAutoCheck ? { agentAutoSafe: agentAutoCheck.checked } : {}),
    };
    await saveSettings(next);
    statusMsg.textContent = '✓ Сохранено';
    onSave?.(next);
    setTimeout(() => backdrop.classList.add('hidden'), 260);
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
