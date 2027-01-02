/**
 * OpenAI-compatible SSE streaming client + Modelseed RU/Global/Ollama presets,
 * balance check (/v1/dashboard/billing/subscription & /usage), and cost estimator.
 */

export const PROVIDER_PRESETS = Object.freeze({
  'modelseed-ru': {
    id: 'modelseed-ru',
    label: 'Modelseed RU (без VPN · СБП +8%)',
    baseUrl: 'https://ruapi.modelseed.dev/v1',
  },
  'modelseed-global': {
    id: 'modelseed-global',
    label: 'Modelseed Global (Bybit 0% / USDT)',
    baseUrl: 'https://api.modelseed.dev/v1',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (100% локально)',
    baseUrl: 'http://localhost:11434/v1',
  },
  custom: {
    id: 'custom',
    label: 'Свой OpenAI-совместимый API',
    baseUrl: '',
  },
});

export const CURATED_MODELS = Object.freeze([
  { id: 'DeepSeek-V4.1-Flash-1214', name: 'DeepSeek V4.1 Flash', tag: 'Быстрый · эконом', priceShort: '6,8 ₽', vision: false, inRubPer1M: 6.8, outRubPer1M: 27.1 },
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', tag: 'Универсальный баланс', priceShort: '5,3 ₽', vision: true, inRubPer1M: 5.3, outRubPer1M: 26.5 },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', tag: 'Лучшие тексты и код', priceShort: '48 ₽', vision: true, inRubPer1M: 48.1, outRubPer1M: 240.5 },
  { id: 'claude-opus-5-6-kiro', name: 'Claude Opus 5.6 [Kiro]', tag: 'Флагман −80%', priceShort: '57 ₽', vision: true, inRubPer1M: 56.7, outRubPer1M: 283.7 },
  { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', tag: 'Глубокий анализ · Vision', priceShort: '19 ₽', vision: true, inRubPer1M: 19.2, outRubPer1M: 96.2 },
  { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', tag: 'Vision · 1M контекст', priceShort: '45 ₽', vision: true, inRubPer1M: 44.9, outRubPer1M: 224.5 },
  { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', tag: 'Сложная логика', priceShort: '34 ₽', vision: false, inRubPer1M: 33.9, outRubPer1M: 101.6 },
]);

export function normalizeBaseUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

export function estimateCostRub(modelId, promptTokens = 0, completionTokens = 0) {
  const m = CURATED_MODELS.find((x) => x.id.toLowerCase() === String(modelId || '').toLowerCase());
  if (!m) return null;
  return (
    (Math.max(0, Number(promptTokens) || 0) * m.inRubPer1M +
      Math.max(0, Number(completionTokens) || 0) * m.outRubPer1M) /
    1_000_000
  );
}

export function formatRubCost(rub) {
  if (rub === null || !Number.isFinite(rub)) return '';
  if (rub < 0.01) return '< 0,01 ₽';
  return `≈ ${rub.toFixed(2).replace('.', ',')} ₽`;
}

export function parseSseDataLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed || !trimmed.startsWith('data:')) return null;
  const payload = trimmed.slice(5).trim();
  if (payload === '[DONE]') return { done: true };
  try {
    const parsed = JSON.parse(payload);
    return {
      done: false,
      delta: parsed?.choices?.[0]?.delta?.content ?? '',
      usage: parsed?.usage || null,
    };
  } catch {
    return null;
  }
}

export async function fetchBalance({ baseUrl, apiKey, fetcher = fetch }) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  if (!cleanBase || !apiKey) return null;
  const headers = { Authorization: `Bearer ${apiKey}` };
  try {
    const host = new URL(cleanBase).hostname.toLowerCase();
    const isModelseed = host === 'ruapi.modelseed.dev' || host === 'api.modelseed.dev';
    if (isModelseed) {
      const usageRes = await fetcher('https://console.modelseed.dev/api/usage/token/', { headers });
      if (usageRes.ok) {
        const payload = await usageRes.json();
        const data = payload?.code === true ? payload.data : null;
        const accountQuota = Number(data?.user_quota?.total_available);
        const tokenQuota = Number(data?.total_available);
        if (data && Number.isFinite(accountQuota) && accountQuota >= 0) {
          const unlimited = Boolean(data.unlimited_quota);
          const availableQuota = unlimited
            ? accountQuota
            : Number.isFinite(tokenQuota) && tokenQuota >= 0
              ? Math.min(accountQuota, tokenQuota)
              : accountQuota;
          return {
            remainingUsd: availableQuota / 500_000,
            remainingCredits: Math.round(availableQuota / 500),
            usedUsd: Math.max(0, Number(data.user_quota.total_used) || 0) / 500_000,
          };
        }
      }
    }

    const [subRes, usageRes] = await Promise.all([
      fetcher(`${cleanBase}/dashboard/billing/subscription`, { headers }),
      fetcher(`${cleanBase}/dashboard/billing/usage`, { headers }),
    ]);
    if (!subRes.ok || !usageRes.ok) return null;
    const sub = await subRes.json();
    const usage = await usageRes.json();
    const hardLimit = Number(sub?.hard_limit_usd);
    // Unlimited-token gateways expose this compatibility sentinel, not a wallet balance.
    if (hardLimit >= 50_000_000) return null;
    const usedUsd = Number(usage?.total_usage || 0) / 100;
    if (!Number.isFinite(hardLimit)) return null;
    const remainingUsd = Math.max(0, hardLimit - usedUsd);
    return { remainingUsd, remainingCredits: Math.round(remainingUsd * 1000), usedUsd };
  } catch {
    return null;
  }
}

export async function fetchModels({ baseUrl, apiKey, fetcher = fetch }) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  if (!cleanBase) return [];
  const headers = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetcher(`${cleanBase}/models`, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return (data?.data || []).map((m) => String(m?.id || '').trim()).filter(Boolean).sort();
}

export async function streamChatCompletion({
  baseUrl,
  apiKey,
  model,
  messages,
  temperature,
  signal,
  onDelta,
  fetcher = fetch,
}) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  if (!cleanBase) throw new Error('Не указан Base URL API');

  const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const body = { model, messages, stream: true, stream_options: { include_usage: true } };
  if (typeof temperature === 'number') body.temperature = temperature;

  let res = await fetcher(`${cleanBase}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (res.status === 400) {
    const errText = await res.text().catch(() => '');
    if (/stream_options/i.test(errText)) {
      delete body.stream_options;
      res = await fetcher(`${cleanBase}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });
    } else {
      throw makeApiError(res.status, errText);
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw makeApiError(res.status, errText);
  }

  const ct = res.headers?.get?.('content-type') || '';
  if (ct.includes('application/json')) {
    const json = await res.json();
    const fullText = json?.choices?.[0]?.message?.content || '';
    if (fullText) onDelta?.(fullText, fullText);
    return { text: fullText, usage: json?.usage || null };
  }

  const reader = res.body?.getReader?.();
  if (!reader) throw new Error('Потоковый ответ недоступен');

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';
  let usage = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      const evt = parseSseDataLine(line);
      if (!evt) continue;
      if (evt.usage) usage = evt.usage;
      if (evt.delta) {
        fullText += evt.delta;
        onDelta?.(evt.delta, fullText);
      }
    }
  }
  if (buffer.trim()) {
    const evt = parseSseDataLine(buffer);
    if (evt?.usage) usage = evt.usage;
    if (evt?.delta) {
      fullText += evt.delta;
      onDelta?.(evt.delta, fullText);
    }
  }
  return { text: fullText, usage };
}

export async function completeJsonChat({
  baseUrl,
  apiKey,
  model,
  messages,
  signal,
  fetcher = fetch,
}) {
  const cleanBase = normalizeBaseUrl(baseUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetcher(`${cleanBase}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, messages, stream: false, temperature: 0.1 }),
    signal,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw makeApiError(res.status, errText);
  }
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content || '';
  return { text, usage: json?.usage || null };
}

function makeApiError(status, rawText) {
  let msg = `HTTP ${status}`;
  let code;
  try {
    const parsed = JSON.parse(rawText);
    msg = parsed?.error?.message || parsed?.message || msg;
    code = parsed?.error?.code ?? parsed?.code;
  } catch {
    if (rawText) msg = rawText.slice(0, 220);
  }
  const err = new Error(msg);
  err.status = status;
  err.code = code;
  return err;
}

export function isBalanceError(err) {
  if (err?.status === 402 || ['insufficient_user_quota', 'insufficient_quota'].includes(err?.code)) return true;
  if (err?.status === 401 || err?.status === 403 && err.code) return false;
  return /insufficient (?:funds|credits|balance|quota)|quota exceeded|недостаточно (?:кредитов|средств)/i.test(err?.message || '');
}

export function humanizeApiError(err) {
  const status = err?.status || 0;
  const msg = String(err?.message || err || '');
  if (err?.name === 'AbortError') return 'Остановлено пользователем.';
  if (status === 401) return 'Неверный API-ключ. Проверьте ключ в Настройках или создайте новый в Modelseed.';
  if (isBalanceError(err)) {
    return 'Недостаточно кредитов на балансе. Пополните баланс через СБП от 100 ₽ в кабинете Modelseed.';
  }
  if (status === 429) return 'Слишком много запросов (429). Подождите 3–5 секунд и повторите.';
  if (/Failed to fetch|NetworkError/i.test(msg)) {
    return 'Не удалось подключиться к API. Проверьте сеть или разрешение на домен в Настройках.';
  }
  return msg || 'Неизвестная ошибка API';
}
