/**
 * 1-click Google (Gmail) & Yandex ID OAuth device flow for Modelseed Chrome Extensions.
 * Connects directly to https://console.modelseed.dev — automatically creates a Modelseed
 * account (welcome credits for eligible new users) and provisions an API key (sk-...).
 */

export const CONSOLE_ORIGIN = 'https://console.modelseed.dev';
export const PENDING_EXTENSION_OAUTH_KEY = 'pendingExtensionOAuth';

export function buildWalletUrl(extSlug, medium = 'sidebar') {
  const params = new URLSearchParams({
    utm_source: 'chrome_ext',
    utm_medium: medium,
    utm_campaign: extSlug || 'modelseed-ext',
  });
  return `${CONSOLE_ORIGIN}/wallet?${params.toString()}`;
}

export function buildSignupUrl(extSlug, medium = 'sidebar') {
  const params = new URLSearchParams({
    tool: extSlug || 'modelseed-ext',
    utm_source: 'chrome_ext',
    utm_medium: medium,
    utm_campaign: extSlug || 'modelseed-ext',
  });
  return `${CONSOLE_ORIGIN}/sign-up?${params.toString()}`;
}

export function generateOAuthState() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildExtensionLoginUrl({ provider, state, userCode, extSlug, lng = 'ru' }) {
  const params = new URLSearchParams({
    provider,
    state,
    user_code: userCode,
    platform: 'chrome-extension',
    ext: extSlug,
    lng,
  });
  return `${CONSOLE_ORIGIN}/api/installer/desktop/login?${params.toString()}`;
}

export async function startExtensionOAuth({
  provider,
  extSlug,
  extLabel,
  lng = 'ru',
  fetcher = fetch,
  openTab = null,
  onStarted = null,
  signal,
}) {
  const res = await fetcher(`${CONSOLE_ORIGIN}/api/installer/device/start`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      label: String(extLabel || `Modelseed · ${extSlug}`).slice(0, 60),
      platform: 'chrome-extension',
    }),
  });
  let payload;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`Сервер Modelseed вернул HTTP ${res.status}`);
  }
  if (!res.ok || !payload?.success || !payload?.data?.device_code || !payload?.data?.user_code) {
    const code = payload?.code || `HTTP ${res.status}`;
    if (code === 'rate_limited') {
      throw new Error('Слишком много попыток входа. Подождите пару минут и повторите.');
    }
    throw new Error(`Не удалось начать вход (${code})`);
  }

  const { device_code: deviceCode, user_code: userCode, interval = 5, expires_in: expiresIn = 600 } = payload.data;
  const state = generateOAuthState();
  const loginUrl = buildExtensionLoginUrl({ provider, state, userCode, extSlug, lng });
  const started = {
    deviceCode,
    userCode,
    loginUrl,
    intervalSec: Math.max(5, Number(interval) || 5),
    expiresIn,
  };

  // Persist the device code before opening the login tab. Closing the side panel
  // must not discard the only handle that can finish this authorization.
  await onStarted?.(started);

  if (typeof openTab === 'function') {
    await openTab(loginUrl);
  } else if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url: loginUrl });
  }

  return started;
}

export function createPendingExtensionOAuth(started, provider, extSlug, now = Date.now()) {
  return {
    deviceCode: started.deviceCode,
    userCode: started.userCode,
    loginUrl: started.loginUrl,
    intervalSec: started.intervalSec,
    provider,
    extSlug,
    expiresAt: now + Number(started.expiresIn || 600) * 1000,
  };
}

export const OAUTH_EXPIRED = 'Время входа истекло. Нажмите кнопку входа ещё раз.';

// One attempt only. The worker schedules each retry, including after eviction.
// Never acknowledge delivery here: the caller must durably save the key first.
export async function requestDeviceStatus(pending, fetcher = fetch) {
  const action = pending.saved ? 'ack' : 'poll';
  let res;
  try {
    res = await fetcher(`${CONSOLE_ORIGIN}/api/installer/device/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_code: pending.deviceCode }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { retry: true };
  }
  if (res.status === 202 || res.status >= 500) return { retry: true };
  if (res.status === 429) return { retry: true, slowDown: true };
  if (pending.saved) return { acknowledged: res.ok };
  if (res.status === 410) return { error: OAUTH_EXPIRED };
  if (res.status === 403) return { error: 'Вход был отклонён. Попробуйте войти снова.' };
  if (res.status === 409) return { error: 'Этот код уже использован. Войдите снова.' };
  if (res.status !== 200) return { error: `Ошибка проверки входа (${res.status})` };
  const payload = await res.json().catch(() => null);
  if (!payload?.success || !payload.data?.api_key) return { retry: true };
  return { apiKey: payload.data.api_key, account: payload.data.account };
}
