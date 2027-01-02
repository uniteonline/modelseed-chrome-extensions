import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  checkRiskyAction,
  checkUrlPrivacy,
  STRICT_BLOCKED_DOMAINS,
} from '../packages/core/privacy-152fz.js';
import { buildCsv, escapeCsvCell } from '../packages/core/csv.js';
import {
  estimateCostRub,
  fetchBalance,
  formatRubCost,
  humanizeApiError,
  parseSseDataLine,
  streamChatCompletion,
} from '../packages/core/api-client.js';
import {
  buildExtensionLoginUrl,
  buildWalletUrl,
  createPendingExtensionOAuth,
  requestDeviceStatus,
  startExtensionOAuth,
} from '../packages/core/auth-flow.js';
import { classifyPageAccess, executeChatTurn } from '../packages/core/chat-flow.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT_SLUGS = [
  'hh-letter-ai',
  'wb-ozon-reviews-ai',
  'ru-leads-csv',
  'modelseed-ai-browser',
  'ru-study-ai',
  'ru-translate-ai',
];

test('152-FZ privacy shield blocks Russian banks, gov, 1C, seller consoles & subdomains', () => {
  assert.ok(STRICT_BLOCKED_DOMAINS.length >= 55);
  const mustBlock = [
    'https://online.sberbank.ru/CSAFront/index.do',
    'https://id.tbank.ru/auth',
    'https://online.vtb.ru/',
    'https://lk.gosuslugi.ru/profile',
    'https://lkfl2.nalog.ru/lkfl',
    'https://1cfresh.com/a/sbm',
    'https://seller.wildberries.ru/finance',
    'https://seller.ozon.ru/app/finances',
    'https://www.bybit.com/user/assets',
    'chrome://extensions/',
    'browser://settings/',
    'edge://extensions/',
  ];
  for (const url of mustBlock) {
    const v = checkUrlPrivacy(url);
    assert.equal(v.blocked, true, `expected blocked for ${url}`);
  }

  // Normal commercial pages remain allowed in strict mode
  for (const url of ['https://hh.ru/vacancy/12345', 'https://www.wildberries.ru/catalog/1/detail.aspx', 'https://www.avito.ru/moskva', 'https://2gis.ru/moscow']) {
    const v = checkUrlPrivacy(url, { mode: 'strict' });
    assert.equal(v.blocked, false, `expected allowed for ${url}`);
  }

  // Paranoid mode blocks personal webmail while strict allows it
  assert.equal(checkUrlPrivacy('https://mail.yandex.ru/', { mode: 'strict' }).blocked, false);
  assert.equal(checkUrlPrivacy('https://mail.yandex.ru/', { mode: 'paranoid' }).blocked, true);

  // Custom extra domains work
  assert.equal(
    checkUrlPrivacy('https://erp.mycorp.local/payroll', { extraDomains: ['mycorp.local'] }).blocked,
    true
  );
});

test('risky Russian and English actions always trigger agent confirmation', () => {
  assert.equal(checkRiskyAction('Кнопка «Оплатить заказ»').risky, true);
  assert.equal(checkRiskyAction('Отправить платёж по СБП').risky, true);
  assert.equal(checkRiskyAction('Откликнуться на вакансию').risky, true);
  assert.equal(checkRiskyAction('Confirm payment $20').risky, true);
  assert.equal(checkRiskyAction('Открыть вкладку Тарифы').risky, false);
});

test('CSV builder emits UTF-8 BOM, handles Cyrillic & neutralizes Excel formula injection', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+7 999 123-45-67'), `'+7 999 123-45-67`);
  assert.equal(escapeCsvCell('Кофейня; Центр'), '"Кофейня; Центр"');

  const csv = buildCsv(
    [
      { key: 'name', label: 'Организация' },
      { key: 'phone', label: 'Телефон' },
    ],
    [{ name: 'Кофейня «Уют»', phone: '+7 999 000-11-22' }]
  );
  assert.ok(csv.startsWith('\uFEFFОрганизация;Телефон\r\n'));
  assert.ok(csv.includes('"Кофейня «Уют»";\'+7 999 000-11-22') || csv.includes("Кофейня «Уют»;'+7 999 000-11-22"));
});

test('SSE parser, cost estimator, balance loader & streaming fallback work cleanly', async () => {
  assert.deepEqual(parseSseDataLine('data: [DONE]'), { done: true });
  const chunk = parseSseDataLine('data: {"choices":[{"delta":{"content":"Привет"}}]}');
  assert.equal(chunk.delta, 'Привет');

  const rub = estimateCostRub('DeepSeek-V4.1-Flash-1214', 2000, 500);
  assert.ok(rub > 0 && rub < 0.05);
  assert.equal(formatRubCost(0.004), '< 0,01 ₽');
  assert.equal(formatRubCost(0.14), '≈ 0,14 ₽');

  // Balance endpoint test (subscription hard_limit_usd - total_usage/100)
  const bal = await fetchBalance({
    baseUrl: 'https://ruapi.modelseed.dev/v1',
    apiKey: 'sk-test',
    fetcher: async (url) => ({
      ok: true,
      json: async () =>
        url.includes('subscription') ? { hard_limit_usd: 12.5 } : { total_usage: 250 },
    }),
  });
  assert.equal(bal.remainingUsd, 10);
  assert.equal(bal.remainingCredits, 10000);

  // Stream fallback when endpoint rejects stream_options with 400
  let calls = 0;
  const enc = new TextEncoder();
  const res = await streamChatCompletion({
    baseUrl: 'http://localhost:11434/v1',
    apiKey: '',
    model: 'qwen2.5:14b',
    messages: [{ role: 'user', content: 'hi' }],
    fetcher: async (_url, opts) => {
      calls++;
      if (calls === 1 && opts.body.includes('stream_options')) {
        return { ok: false, status: 400, text: async () => 'unknown field stream_options' };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'text/event-stream' },
        body: {
          getReader() {
            let i = 0;
            const chunks = [
              enc.encode('data: {"choices":[{"delta":{"content":"Ок "}}]}\n\n'),
              enc.encode('data: {"choices":[{"delta":{"content":"работает"}}],"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n'),
              enc.encode('data: [DONE]\n\n'),
            ];
            return { read: async () => (i < chunks.length ? { done: false, value: chunks[i++] } : { done: true }) };
          },
        },
      };
    },
  });
  assert.equal(calls, 2);
  assert.equal(res.text, 'Ок работает');
  assert.equal(res.usage.completion_tokens, 5);
  assert.match(humanizeApiError(Object.assign(new Error('quota'), { status: 402 })), /СБП/);
  assert.equal(humanizeApiError({status:403,code:'permission_denied',message:'Insufficient permissions'}),'Insufficient permissions');
  assert.match(humanizeApiError({status:403,code:'insufficient_user_quota',message:'余额不足'}),/Недостаточно кредитов/);
});

test('Modelseed balance uses available account quota for unlimited extension keys and rejects the gateway sentinel', async () => {
  const urls = [];
  const balance = await fetchBalance({
    baseUrl: 'https://ruapi.modelseed.dev/v1',
    apiKey: 'sk-extension',
    fetcher: async (url) => {
      urls.push(url);
      return {
        ok: true,
        json: async () => ({
          code: true,
          data: {
            total_available: 0,
            total_used: 0,
            unlimited_quota: true,
            user_quota: { total_available: 125_000, total_used: 25_000 },
          },
        }),
      };
    },
  });
  assert.deepEqual(urls, ['https://console.modelseed.dev/api/usage/token/']);
  assert.equal(balance.remainingCredits, 250);
  assert.equal(balance.remainingUsd, 0.25);
  assert.equal(balance.usedUsd, 0.05);

  const sentinel = await fetchBalance({
    baseUrl: 'https://custom.example/v1',
    apiKey: 'sk-extension',
    fetcher: async (url) => ({
      ok: true,
      json: async () => url.includes('subscription')
        ? { hard_limit_usd: 100_000_000 }
        : { total_usage: 0 },
    }),
  });
  assert.equal(sentinel, null, 'the unlimited hard-limit sentinel must never render as a balance');
});

test('browser assistant onboarding can send a first chat without page access and only summarizes readable pages', async () => {
  const html = readFileSync(join(ROOT, 'extensions', 'modelseed-ai-browser', 'sidepanel', 'index.html'), 'utf8');
  const uiCss = readFileSync(join(ROOT, 'packages', 'core', 'ui-base.css'), 'utf8');
  assert.match(html, /data-quick="try"/);
  assert.match(html, /id="chk-attach-page" type="checkbox"\s*\/>/);
  assert.doesNotMatch(html, /id="chk-attach-page" type="checkbox" checked/);
  assert.match(html, /body class="browser-assistant"/);
  assert.match(uiCss, /body\.browser-assistant #btn-topup\s*\{\s*display:\s*none;/);

  const requests = [];
  const firstChat = await executeChatTurn({
    userPrompt: 'Help me plan today',
    attachPage: false,
    systemPrompt: 'You are a helpful assistant.',
    readPageContext: async () => { throw new Error('must not inspect a page for plain chat'); },
    request: async ({ messages }) => {
      requests.push(messages);
      return { text: 'Here is a plan.', usage: null };
    },
  });
  assert.equal(firstChat.sent, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].at(-1).content, 'Help me plan today');
  assert.doesNotMatch(requests[0][0].content, /Web page context supplied/);

  const noTab = classifyPageAccess(null, checkUrlPrivacy(''));
  assert.deepEqual(noTab, { allowed: false, reason: 'permission_required' });
  const publicPage = { id: 17, url: 'https://example.com/' };
  const publicVerdict = checkUrlPrivacy(publicPage.url);
  assert.equal(classifyPageAccess(publicPage, publicVerdict).allowed, true);
  assert.equal(classifyPageAccess(publicPage, { blocked: true, reason: 'privacy_152fz' }).reason, 'privacy_152fz');

  const noContextTurn = await executeChatTurn({
    userPrompt: 'Summarize this page',
    attachPage: true,
    systemPrompt: 'You are a helpful assistant.',
    readPageContext: async () => ({ ok: false, reason: noTab.reason }),
    request: async ({ messages }) => { requests.push(messages); return { text: 'unexpected' }; },
  });
  assert.equal(noContextTurn.sent, false);
  assert.equal(noContextTurn.reason, 'permission_required');
  assert.equal(requests.length, 1, 'page-specific requests must not silently send without page text');

  const pageSummary = await executeChatTurn({
    userPrompt: 'Summarize this page',
    attachPage: true,
    systemPrompt: 'You are a helpful assistant.',
    readPageContext: async () => ({ ok: true, context: 'Example page title. Distinctive article body.' }),
    request: async ({ messages }) => {
      requests.push(messages);
      return { text: 'A short summary.' };
    },
  });
  assert.equal(pageSummary.sent, true);
  assert.match(requests[1][0].content, /Distinctive article body/);
  assert.equal(requests.length, 2);
});

test('all 6 extensions satisfy Chrome Web Store MV3, minimal permissions, Obsidian UI & zero-innerHTML security', () => {
  const pkgVersion = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
  for (const slug of EXT_SLUGS) {
    const dir = join(ROOT, 'extensions', slug);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.manifest_version, 3, `${slug} must use MV3`);
    assert.equal(manifest.version, pkgVersion, `${slug} version must match package.json (${pkgVersion})`);
    assert.ok(!manifest.host_permissions.includes('<all_urls>'), `${slug} must not request <all_urls>`);
    assert.ok(manifest.host_permissions.includes('https://console.modelseed.dev/*'), `${slug} must allow console.modelseed.dev for OAuth`);
    assert.ok(manifest.host_permissions.includes('https://ruapi.modelseed.dev/*'), `${slug} must allow ruapi.modelseed.dev`);
    assert.ok(manifest.permissions.includes('alarms'), slug);
    assert.ok(manifest.permissions.includes('activeTab'), `${slug} must use activeTab`);
    assert.ok(manifest.permissions.includes('sidePanel'), `${slug} must use sidePanel`);
    assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self'; object-src 'self';");

    // Verify all 6 extensions have Auth Card, Balance Pill, Top-Up Link, Theme Toggle, and Floating Glass Model Picker
    const html = readFileSync(join(dir, 'sidepanel', 'index.html'), 'utf8');
    assert.ok(html.includes('id="auth-card"'), `${slug} missing 1-click Google/Yandex auth card`);
    assert.ok(html.includes('id="balance-pill"'), `${slug} missing balance pill`);
    assert.ok(html.includes('id="btn-topup"'), `${slug} missing direct external top-up button`);
    assert.ok(html.includes('id="btn-theme"'), `${slug} missing theme toggle button`);
    assert.ok(html.includes('id="model-picker"'), `${slug} missing custom glass model picker`);

    for (const icon of Object.values(manifest.icons)) {
      assert.ok(existsSync(join(dir, icon)), `${slug} missing ${icon}`);
    }

    // Verify RU and EN locales contain all __MSG_*__ keys used in manifest
    const manifestStr = JSON.stringify(manifest);
    const msgKeys = [...manifestStr.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)].map((m) => m[1]);
    for (const loc of ['ru', 'en']) {
      const msgs = JSON.parse(readFileSync(join(dir, '_locales', loc, 'messages.json'), 'utf8'));
      for (const key of msgKeys) {
        assert.ok(msgs[key]?.message, `${slug} locale ${loc} missing key ${key}`);
      }
    }

    // Scan JS files in extension for unsafe eval / innerHTML
    const scanJs = (d) => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) scanJs(p);
        else if (name.endsWith('.js')) {
          const code = readFileSync(p, 'utf8');
          assert.ok(!/\beval\s*\(/.test(code), `${p} must not use eval()`);
          assert.ok(!/\.innerHTML\s*=/.test(code), `${p} must not assign innerHTML`);
        }
      }
    };
    scanJs(dir);
  }
});

test('1-click Google/Yandex OAuth device flow persists before opening and separates delivery from acknowledgement', async () => {
  const walletUrl = buildWalletUrl('hh-letter-ai', 'topbar');
  assert.match(walletUrl, /^https:\/\/console\.modelseed\.dev\/wallet\?.*utm_campaign=hh-letter-ai/);

  const opened = [];
  let persistedBeforeOpen = false;
  const started = await startExtensionOAuth({
    provider: 'yandex',
    extSlug: 'wb-ozon-reviews-ai',
    extLabel: 'Modelseed · WB & Ozon ИИ',
    onStarted: async (details) => { persistedBeforeOpen = details.deviceCode === 'd'.repeat(43); },
    openTab: async (url) => { assert.equal(persistedBeforeOpen, true); opened.push(url); },
    fetcher: async (url, init) => {
      assert.equal(url, 'https://console.modelseed.dev/api/installer/device/start');
      const body = JSON.parse(init.body);
      assert.equal(body.platform, 'chrome-extension');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: { device_code: 'd'.repeat(43), user_code: 'ABCDE-FGHIJ', interval: 5, expires_in: 600 },
        }),
      };
    },
  });
  assert.equal(started.userCode, 'ABCDE-FGHIJ');
  assert.equal(opened.length, 1);
  assert.match(opened[0], /^https:\/\/console\.modelseed\.dev\/api\/installer\/desktop\/login\?/);
  assert.match(opened[0], /provider=yandex/);
  assert.match(opened[0], /platform=chrome-extension/);
  assert.match(opened[0], /ext=wb-ozon-reviews-ai/);

  const pending = createPendingExtensionOAuth(started, 'yandex', 'wb-ozon-reviews-ai', 500);
  assert.equal(pending.expiresAt, 600500);
  const calls = [];
  const fetcher = async (url, init) => {
    assert.equal(JSON.parse(init.body).device_code, started.deviceCode);
    calls.push(new URL(url).pathname.split('/').pop());
    return Response.json({ success:true, data:{ api_key:'test-only', account:{display_name:'Ivan'} } });
  };
  const delivered = await requestDeviceStatus(pending, fetcher);
  assert.equal(delivered.apiKey, 'test-only');
  assert.equal(delivered.account.display_name, 'Ivan');
  assert.deepEqual(calls, ['poll']);
  assert.ok((await requestDeviceStatus({...pending,saved:true},fetcher)).acknowledged);
  assert.deepEqual(calls, ['poll','ack']);
  assert.match(buildExtensionLoginUrl({ provider: 'google', state: 's'.repeat(43), userCode: 'ABCDE-FGHIJ', extSlug: 'ru-leads-csv' }), /provider=google/);
});

test('OAuth pending, network errors and throttling retry, but denied, claimed or expired codes stop', async () => {
  const pending = {deviceCode:'test-device'};
  const status = code => requestDeviceStatus(pending, async()=>new Response(null,{status:code}));
  assert.equal((await status(202)).retry, true);
  assert.equal((await status(503)).retry, true);
  assert.equal((await requestDeviceStatus(pending, async()=>{throw Error('offline');})).retry, true);
  assert.equal((await status(429)).slowDown, true);
  for (const code of [403,409,410]) assert.ok((await status(code)).error);
});
