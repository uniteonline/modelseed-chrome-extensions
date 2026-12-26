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

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT_SLUGS = ['hh-letter-ai', 'wb-ozon-reviews-ai', 'ru-leads-csv', 'modelseed-ai-browser'];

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
});

test('all 4 extensions satisfy Chrome Web Store MV3, minimal permissions & zero-innerHTML security', () => {
  for (const slug of EXT_SLUGS) {
    const dir = join(ROOT, 'extensions', slug);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.manifest_version, 3, `${slug} must use MV3`);
    assert.ok(!manifest.host_permissions.includes('<all_urls>'), `${slug} must not request <all_urls>`);
    assert.ok(manifest.permissions.includes('activeTab'), `${slug} must use activeTab`);
    assert.ok(manifest.permissions.includes('sidePanel'), `${slug} must use sidePanel`);
    assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self'; object-src 'self';");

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
