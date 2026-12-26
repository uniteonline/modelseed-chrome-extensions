/**
 * 1-click Google (Gmail) & Yandex ID OAuth device flow for Modelseed Chrome Extensions.
 * Connects directly to https://console.modelseed.dev — automatically creates a Modelseed
 * account (with 200+ free welcome credits for new users) and provisions an API key (sk-...).
 */

export const CONSOLE_ORIGIN = 'https://console.modelseed.dev';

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
}) {
  const res = await fetcher(`${CONSOLE_ORIGIN}/api/installer/device/start`, {
    method: 'POST',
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

  if (typeof openTab === 'function') {
    await openTab(loginUrl);
  } else if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url: loginUrl });
  }

  return { deviceCode, userCode, loginUrl, intervalSec: Math.max(5, Number(interval) || 5), expiresIn };
}

export async function pollExtensionOAuth({
  deviceCode,
  intervalSec = 5,
  timeoutMs = 10 * 60_000,
  signal,
  onTick,
  fetcher = fetch,
  sleep = (ms, sig) =>
    new Promise((resolve, reject) => {
      if (sig?.aborted) return reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      const timer = setTimeout(resolve, ms);
      sig?.addEventListener?.(
        'abort',
        () => {
          clearTimeout(timer);
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        },
        { once: true }
      );
    }),
}) {
  const startedAt = Date.now();
  let delayMs = Math.max(5000, intervalSec * 1000);

  while (Date.now() - startedAt < timeoutMs) {
    await sleep(delayMs, signal);
    if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });

    let res;
    try {
      res = await fetcher(`${CONSOLE_ORIGIN}/api/installer/device/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_code: deviceCode }),
        signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      onTick?.({ status: 'network_retry' });
      continue;
    }

    if (res.status === 202) {
      onTick?.({ status: 'pending' });
      continue;
    }

    let payload = null;
    try {
      payload = await res.json();
    } catch {}

    if (res.status === 429) {
      delayMs = Math.min(10_000, delayMs + 1000);
      onTick?.({ status: 'slow_down' });
      continue;
    }
    if (res.status === 410) {
      throw new Error('Время входа истекло (10 мин). Нажмите кнопку входа ещё раз.');
    }
    if (res.status === 403) {
      throw new Error('Вход был отклонён. Попробуйте войти снова.');
    }
    if (res.status === 200 && payload?.success && payload?.data?.api_key) {
      // Acknowledge receipt so portal wipes temporary pending ciphertext
      fetcher(`${CONSOLE_ORIGIN}/api/installer/device/ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_code: deviceCode }),
      }).catch(() => {});
      return {
        apiKey: payload.data.api_key,
        account: payload.data.account || null,
        deviceId: payload.data.device_id || '',
      };
    }

    throw new Error(`Ошибка проверки входа (${payload?.code || res.status})`);
  }

  throw new Error('Время ожидания входа истекло. Попробуйте ещё раз.');
}
