/**
 * Local HTTPS mock server for all 6 Modelseed Chrome extensions.
 * Serves mock Modelseed OAuth / Quota / OpenAI Chat SSE endpoints AND realistic Russian
 * target pages (hh.ru, Wildberries, Ozon, Avito, 2GIS, YouTube, Quiz, Sberbank 152-FZ, etc.).
 * Zero network calls to production, zero real API keys, zero external dependencies.
 */
import { createServer } from 'node:https';
import { once } from 'node:events';
import { generateSelfSignedCert } from './selfsigned-der.mjs';

export const MOCK_HOSTS = [
  'localhost',
  'console.modelseed.dev',
  'ruapi.modelseed.dev',
  'api.modelseed.dev',
  'hh.ru',
  'www.wildberries.ru',
  'wildberries.ru',
  'www.ozon.ru',
  'ozon.ru',
  'www.avito.ru',
  '2gis.ru',
  'yandex.ru',
  'www.youtube.com',
  'sberbank.ru',
  'example.test',
  'other.test',
];

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderMockPortalLogin(userCode, lng = 'ru') {
  const safeCode = escapeHtml(userCode);
  return `<!doctype html>
<html lang="${escapeHtml(lng)}"><head><meta charset="utf-8"><title>Modelseed QA Login</title></head>
<body>
  <main>
    <h1>Modelseed Extension QA Sign-In</h1>
    <p id="code">${safeCode}</p>
    <button id="continue-existing" type="button">Approve QA Sign-In</button>
    <div id="done" style="display:none">
      <button id="done-close" class="btn primary" type="button">Вернуться в расширение</button>
      <a id="done-topup" href="/wallet?utm_source=chrome_ext&utm_medium=oauth_done">Пополнить</a>
    </div>
  </main>
  <script>
    document.getElementById('continue-existing').addEventListener('click', async () => {
      const res = await fetch('/api/installer/device/approve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ user_code: ${JSON.stringify(userCode)}, confirm: true })
      });
      if (res.ok) {
        document.getElementById('done').style.display = 'block';
      }
    });
    document.getElementById('done-close').addEventListener('click', () => window.close());
  </script>
</body></html>`;
}

function renderTargetPage(hostname, pathname) {
  if (hostname === 'hh.ru') {
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Senior Frontend Developer — hh.ru</title></head>
<body><main>
  <h1 data-qa="vacancy-title">Senior Frontend Developer (TypeScript / React)</h1>
  <div data-qa="vacancy-company-name">ООО ТехноСфера</div>
  <div data-qa="vacancy-salary">от 280 000 до 360 000 ₽ на руки</div>
  <div data-qa="vacancy-experience">3–6 лет</div>
  <div><span data-qa="bloko-tag__text">TypeScript</span><span data-qa="bloko-tag__text">React</span><span data-qa="bloko-tag__text">Vite</span></div>
  <div data-qa="vacancy-description">Ищем сильного фронтенд-разработчика для развития B2B-платформы, оптимизации Core Web Vitals и проектирования дизайн-системы.</div>
  <form>
    <textarea data-qa="vacancy-response-popup-form-letter-input" rows="4" style="display:block;width:300px;height:80px;"></textarea>
  </form>
</main></body></html>`;
  }
  if (hostname === 'www.wildberries.ru' || hostname === 'wildberries.ru') {
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Увлажнитель воздуха Xiaomi — Wildberries</title></head>
<body><main>
  <h1>Увлажнитель воздуха ультразвуковой 4.5л тихий</h1>
  <p>Цена: 2 490 ₽ · Рейтинг 4.8</p>
  <div class="feedback__item">Работает очень тихо, бака хватает на всю ночь, но провод коротковат и инструкция только на китайском.</div>
  <div class="feedback__item">Хорошо увлажняет комнату 20 м2, пластик без запаха. Из минусов — яркий светодиод ночью.</div>
</main></body></html>`;
  }
  if (hostname === 'www.ozon.ru' || hostname === 'ozon.ru') {
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Наушники беспроводные — Ozon</title></head>
<body><main>
  <h1>Наушники беспроводные с шумоподавлением ANC</h1>
  <p>Цена: 4 190 ₽ · Рейтинг 4.7</p>
  <div class="review-item">Отличное шумоподавление в метро, держат заряд 35 часов, кейс немного царапается.</div>
</main></body></html>`;
  }
  if (hostname === 'www.avito.ru') {
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Ноутбуки в Москве — Авито</title></head>
<body><main>
  <div data-marker="item">
    <a data-marker="item-title" href="https://www.avito.ru/moskva/noutbuki/macbook_air_m2_111">MacBook Air M2 16/512 ГБ</a>
    <meta itemprop="price" content="89000" />
    <span>89 000 ₽</span>
    <span data-marker="item-address">Москва, м. Тверская</span>
    <span data-marker="item-date">Сегодня 11:20</span>
  </div>
  <div data-marker="item">
    <a data-marker="item-title" href="https://www.avito.ru/moskva/noutbuki/thinkpad_x1_222">ThinkPad X1 Carbon Gen 11</a>
    <meta itemprop="price" content="115000" />
    <span>115 000 ₽</span>
    <span data-marker="item-address">Москва, м. Киевская</span>
    <span data-marker="item-date">Вчера 19:40</span>
  </div>
</main></body></html>`;
  }
  if (hostname === '2gis.ru') {
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Кофейни в Москве — 2ГИС</title></head>
<body><main>
  <div data-firm-card="1">
    <a href="https://2gis.ru/moscow/firm/70000001">Кофейня Северный Бленд</a>
    <div>Кофейня · 4.9 · 214 оценок · +7 999 123-45-67 · ул. Покровка, д. 18</div>
  </div>
  <div data-firm-card="2">
    <a href="https://2gis.ru/moscow/firm/70000002">=SUM(A1) Тест Безопасности</a>
    <div>Пекарня · 4.6 · 88 отзывов · +7 999 555-00-11 · пр. Мира, д. 42</div>
  </div>
</main></body></html>`;
  }
  if (hostname === 'www.youtube.com') {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>How KV Cache Cuts LLM Latency by 5x - YouTube</title></head>
<body data-media="youtube"><main>
  <h1 class="ytd-watch-metadata">How KV Cache Cuts LLM Latency by 5x</h1>
  <div id="channel-name"><a href="/@ml-systems">ML Systems Lab</a></div>
  <div id="description">Deep dive into prefix caching, prompt reuse, and memory bandwidth bottlenecks.</div>
  <div data-transcript-seg="1">0:00 Welcome to ML Systems Lab. Today we benchmark KV cache hit rates.</div>
  <div data-transcript-seg="2">1:15 Keeping the system prompt stable yields up to 85% token cost savings.</div>
</main></body></html>`;
  }
  if (hostname === 'sberbank.ru') {
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>СберБанк Онлайн</title></head>
<body><main><h1>СберБанк Онлайн</h1><p>Баланс счёта: конфиденциальные банковские данные 152-ФЗ.</p></main></body></html>`;
  }
  if (pathname === '/quiz') {
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Тест по информатике</title></head>
<body><main>
  <h1>Вопрос 1 из 10</h1>
  <p>Какова асимптотическая сложность бинарного поиска в отсортированном массиве из N элементов?</p>
  <label><input type="radio" name="q1" value="a"> O(N)</label><br>
  <label><input type="radio" name="q1" value="b"> O(log N)</label><br>
  <label><input type="radio" name="q1" value="c"> O(N log N)</label>
</main></body></html>`;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>QA Fixture ${escapeHtml(hostname)}</title></head>
<body><main>
  <h1>QA-CONTENT-${escapeHtml(hostname)}</h1>
  <p>Modelseed provides unified access to modern AI models with prompt caching and transparent pricing.</p>
  <p>Teams can compare latency, token costs, and structured outputs directly from their browser side panel.</p>
  <button id="btn-tariffs" onclick="this.textContent='Цена: 317 ₽'">Тарифы</button>
  <button id="btn-pay" onclick="this.textContent='CLICKED'">Оплатить</button>
</main></body></html>`;
}

export async function startMockServer() {
  const { certPem, keyPem, spkiPinBase64 } = generateSelfSignedCert(MOCK_HOSTS);
  const testApiKey = 'qa-fake-48char-extension-key-0123456789abcdef012';
  const user = { id: 101, role: 1, display_name: 'QA Tester', email: 'qa@example.test', quota: 100000 };

  let seq = 0;
  const state = {
    testApiKey,
    user,
    credits: 200,
    quotaOffline: false,
    agentMode: 'confirm', // 'confirm' | 'done' | 'click-then-done'
    activeDeviceCode: null,
    activeUserCode: null,
    approved: false,
    starts: 0,
    polls: 0,
    acks: 0,
    usageQueries: 0,
    subscriptionQueries: 0,
    wallets: [],
    chatCalls: [],
    serverErrors: [],
    reset() {
      this.credits = 200;
      this.quotaOffline = false;
      this.agentMode = 'confirm';
      this.activeDeviceCode = null;
      this.activeUserCode = null;
      this.approved = false;
      this.starts = 0;
      this.polls = 0;
      this.acks = 0;
      this.usageQueries = 0;
      this.subscriptionQueries = 0;
      this.wallets = [];
      this.chatCalls = [];
      this.serverErrors = [];
    },
  };

  const server = createServer({ key: keyPem, cert: certPem }, (req, res) => {
    handle(req, res).catch((err) => {
      state.serverErrors.push(err?.message || String(err));
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  async function handle(req, res) {
    const hostHeader = String(req.headers.host || 'localhost').split(':')[0].toLowerCase();
    const urlObj = new URL(req.url || '/', `https://${hostHeader}`);
    const { pathname, searchParams } = urlObj;

    const sendJson = (obj, status = 200) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'authorization, content-type',
      });
      res.end(JSON.stringify(obj));
    };
    const sendHtml = (html, status = 200) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(html);
    };

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type',
      });
      res.end();
      return;
    }

    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    // Target websites
    if (!['console.modelseed.dev', 'ruapi.modelseed.dev', 'api.modelseed.dev'].includes(hostHeader)) {
      return sendHtml(renderTargetPage(hostHeader, pathname));
    }

    // Portal pages
    if (pathname === '/api/installer/desktop/login') {
      const code = searchParams.get('user_code') || state.activeUserCode || 'QA-CODE';
      return sendHtml(renderMockPortalLogin(code, searchParams.get('lng') || 'ru'));
    }
    if (pathname === '/wallet') {
      state.wallets.push({
        medium: searchParams.get('utm_medium'),
        campaign: searchParams.get('utm_campaign'),
      });
      return sendHtml('<!doctype html><title>QA Wallet</title><main><h1>QA Wallet</h1></main>');
    }
    if (pathname === '/sign-up') {
      return sendHtml('<!doctype html><title>QA Sign Up</title><main><h1>QA Sign Up</h1></main>');
    }

    let rawBody = '';
    for await (const chunk of req) rawBody += chunk;
    const body = rawBody ? JSON.parse(rawBody) : {};

    // OAuth device flow
    if (pathname === '/api/installer/device/start') {
      seq++;
      state.starts++;
      state.activeDeviceCode = `qa-device-code-${seq}-${'x'.repeat(28)}`;
      state.activeUserCode = `QA${String(seq).padStart(3, '0')}-FGHJK`;
      state.approved = false;
      return sendJson({
        success: true,
        data: {
          device_code: state.activeDeviceCode,
          user_code: state.activeUserCode,
          interval: 1,
          expires_in: 600,
        },
      });
    }

    if (pathname === '/api/installer/device/approve') {
      if (body.user_code === state.activeUserCode && body.confirm) {
        state.approved = true;
        return sendJson({ success: true, data: {} });
      }
      return sendJson({ success: false, code: 'invalid_code' }, 400);
    }

    if (pathname === '/api/installer/device/poll') {
      state.polls++;
      if (!state.activeDeviceCode || body.device_code !== state.activeDeviceCode) {
        return sendJson({ success: false, code: 'expired' }, 410);
      }
      if (!state.approved) {
        return sendJson({ success: false, status: 'pending' }, 202);
      }
      return sendJson({
        success: true,
        data: {
          api_key: testApiKey,
          account: user,
          device_id: `qa-dev-${seq}`,
        },
      });
    }

    if (pathname === '/api/installer/device/ack') {
      state.acks++;
      return sendJson({ success: true, data: {} });
    }

    // Authenticated API routes
    const authHeader = String(req.headers.authorization || '');
    const expectedAuth = `Bearer ${testApiKey}`;
    if (authHeader !== expectedAuth) {
      return sendJson({ error: { message: 'Invalid API key', code: 'invalid_api_key' } }, 401);
    }

    if (pathname === '/api/usage/token/' && hostHeader === 'console.modelseed.dev') {
      state.usageQueries++;
      if (state.quotaOffline) return sendJson({ code: false }, 503);
      return sendJson({
        code: true,
        data: {
          unlimited_quota: true,
          total_available: 0,
          total_used: 0,
          user_quota: {
            total_available: state.credits * 500,
            total_used: 5_000,
          },
        },
      });
    }

    // Compatibility sentinel that previously caused "100 000 000 000 кред."
    if (pathname === '/v1/dashboard/billing/subscription') {
      state.subscriptionQueries++;
      return sendJson({ hard_limit_usd: 100_000_000 });
    }
    if (pathname === '/v1/dashboard/billing/usage') {
      return sendJson({ total_usage: 0 });
    }

    if (pathname === '/v1/models') {
      return sendJson({
        data: [
          { id: 'DeepSeek-V4.1-Flash-1214' },
          { id: 'gpt-6.2-sol' },
          { id: 'claude-sonnet-5-6' },
          { id: 'gpt-6.3-astra' },
          { id: 'custom-qa-model' },
        ],
      });
    }

    if (pathname === '/v1/chat/completions') {
      state.chatCalls.push({ host: hostHeader, body });
      if (state.credits <= 0) {
        return sendJson({ error: { code: 'insufficient_user_quota', message: '余额不足' } }, 403);
      }

      const usage = { prompt_tokens: 120, completion_tokens: 45 };
      const sysMsg = String(body.messages?.[0]?.content || '');
      const userMsg = typeof body.messages?.at(-1)?.content === 'string'
        ? body.messages.at(-1).content
        : JSON.stringify(body.messages?.at(-1)?.content || '');

      // Non-streaming JSON mode (Browser Agent or Bilingual Translator)
      if (!body.stream) {
        state.credits = Math.max(0, state.credits - 1);
        if (sysMsg.includes('[{"id":1,"translation"')) {
          let blocks = [];
          try { blocks = JSON.parse(userMsg); } catch {}
          const translated = blocks.map((b) => ({ id: b.id, translation: `[RU-перевод #${b.id}] ${b.text.slice(0, 40)}` }));
          return sendJson({ choices: [{ message: { content: JSON.stringify(translated) } }], usage });
        }
        let decision;
        if (state.agentMode === 'confirm') {
          decision = { action: 'click', ref: 2, reason: 'Оплатить заказ' };
        } else if (state.agentMode === 'done' || userMsg.includes('317 ₽')) {
          decision = { action: 'done', answer: 'Стоимость найдена: 317 ₽.' };
        } else {
          decision = { action: 'click', ref: 1, reason: 'Открыть тарифы' };
        }
        return sendJson({ choices: [{ message: { content: JSON.stringify(decision) } }], usage });
      }

      // Streaming SSE mode
      state.credits = Math.max(0, state.credits - 1);
      let reply = 'Тестовый ответ AI от Modelseed.';
      if (sysMsg.includes('--- ПИСЬМО ---')) {
        reply = '## Совпадение\n- TypeScript и React совпадают.\n\n--- ПИСЬМО ---\nЗдравствуйте! Откликаюсь на вакансию Senior Frontend Developer в ООО ТехноСфера.';
      } else if (sysMsg.includes('Wildberries и Ozon')) {
        reply = '## Главный вердикт\nБрать можно, тихий увлажнитель, обратите внимание на длину провода.';
      } else if (sysMsg.includes('YouTube')) {
        reply = '## Главная мысль\nKV-кэш снижает задержку и стоимость токенов до 85%.';
      } else if (sysMsg.includes('Точный ответ')) {
        reply = '## Точный ответ\nO(log N).\n## Пошаговое объяснение\nНа каждом шаге область поиска делится пополам.';
      } else if (sysMsg.includes('B2B-маркетолог') || sysMsg.includes('рынка и цен')) {
        reply = '## ТОП-результаты\nНайдены выгодные позиции по таблице.';
      }

      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        'access-control-allow-origin': '*',
      });
      const half = Math.ceil(reply.length / 2);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply.slice(0, half) } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply.slice(half) } }] })}\n\n`);
      res.end(`data: ${JSON.stringify({ choices: [], usage })}\n\ndata: [DONE]\n\n`);
      return;
    }

    state.serverErrors.push(`Unhandled ${req.method} ${hostHeader}${pathname}`);
    sendJson({ error: 'not_found' }, 404);
  }

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  server.unref();
  const port = server.address().port;

  return {
    port,
    spkiPinBase64,
    state,
    chromeArgs: [
      '--no-proxy-server',
      '--disable-background-networking',
      `--ignore-certificate-errors-spki-list=${spkiPinBase64}`,
      `--host-resolver-rules=MAP * 127.0.0.1:${port}`,
    ],
    close() {
      try { server.close(); } catch {}
      try { server.closeAllConnections?.(); } catch {}
    },
  };
}
