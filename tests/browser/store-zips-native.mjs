/**
 * Official Google Chrome Extension E2E Verifier (Puppeteer + Chrome for Testing + Real Native Side Panel)
 * Follows GoogleChrome/chrome-extensions-samples (`tutorial.puppeteer`):
 *  - Extracts the ACTUAL release Chrome Web Store ZIP (`dist/store/<slug>-v<ver>-store.zip`) — never source!
 *  - Loads via `puppeteer.launch({ enableExtensions: [extractedZipDir] })`
 *  - Opens Chrome's REAL native Side Panel via `ext.triggerAction(tab)` and verifies
 *    `chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }).length === 1`
 *  - Tests REAL `activeTab` grant, tab-switch `activeTab` loss (`tab.url === undefined`),
 *    toolbar re-invoke `REFRESH_TAB_ACCESS` while native Side Panel stays open,
 *    REAL `sberbank.ru` 152-FZ block (0 AI calls + explicit message),
 *    REAL `captureVisibleTab` screenshot solving (`ru-study-ai`),
 *    REAL apex domains (`wildberries.ru`, `avito.ru`) + `2gis.ru` + `ozon.ru` + `hh.ru` + `youtube.com`,
 *    and saves native Side Panel screenshots for visual review.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

import { startMockServer } from '../helpers/mock-server.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUTPUT = resolve(process.env.QA_OUTPUT || join(ROOT, 'dist', 'qa-official-store-zips'));
mkdirSync(OUTPUT, { recursive: true });

function resolvePuppeteer() {
  const roots = [
    process.env.MODELSEED_QA_TOOLS,
    join(tmpdir(), 'modelseed-chrome-qa-c70e0f10'),
    join(homedir(), '.modelseed-qa-tools'),
  ].filter(Boolean);

  for (const r of roots) {
    const pkg = join(r, 'package.json');
    if (existsSync(pkg)) {
      try {
        const req = createRequire(pkg);
        return req.resolve('puppeteer');
      } catch {}
    }
  }
  const localReq = createRequire(import.meta.url);
  return localReq.resolve('puppeteer');
}

const puppeteer = (await import(pathToFileURL(resolvePuppeteer()))).default;

const PKG_VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

function extractStoreZip(slug, version = PKG_VERSION) {
  const zipPath = join(ROOT, 'dist', 'store', `${slug}-v${version}-store.zip`);
  assert.ok(existsSync(zipPath), `Missing release store ZIP: ${zipPath} (run npm run build first)`);
  const tmpDir = mkdtempSync(join(tmpdir(), `ms-store-zip-${slug}-`));
  // Use pure Python zipfile or tar (bsdtar on Win10/11 extracts ZIP natively) — zero PowerShell!
  execFileSync('tar', ['-xf', zipPath, '-C', tmpDir], { stdio: 'ignore' });
  assert.ok(existsSync(join(tmpDir, 'manifest.json')), `Extracted ZIP missing manifest.json: ${zipPath}`);
  return tmpDir;
}

const isPanelTarget = (t) => t.url().endsWith('/sidepanel/index.html');
const isWorkerTarget = (t) => t.type() === 'service_worker' && t.url().endsWith('/background.js');

async function waitUntil(fn, label, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await delay(100);
  }
  throw new Error(`Timeout waiting for: ${label}`);
}

async function runExtensionNativeAudit(slug, scenario) {
  const extractedDir = extractStoreZip(slug);
  const mock = await startMockServer();
  const { state } = mock;
  const pageErrors = [];
  let browser;
  let panel;

  const click = async (sel, pg = panel) => {
    await pg.waitForSelector(sel, { visible: true, timeout: 8000 });
    await pg.$eval(sel, (el) => {
      el.scrollIntoView({ block: 'center' });
      el.click();
    });
  };
  const setVal = async (sel, val, pg = panel) => {
    await pg.waitForSelector(sel, { visible: true, timeout: 8000 });
    await pg.$eval(
      sel,
      (el, v) => {
        el.focus();
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      },
      val
    );
  };
  const shot = (name) => panel.screenshot({ path: join(OUTPUT, `${slug}_${name}.png`) });

  try {
    browser = await puppeteer.launch({
      headless: true,
      pipe: true,
      defaultViewport: null,
      enableExtensions: [extractedDir],
      args: [...mock.chromeArgs, '--window-size=1280,960'],
    });

    const workerTarget = await browser.waitForTarget(isWorkerTarget, { timeout: 10000 });
    const worker = await workerTarget.worker();
    const extId = await worker.evaluate(() => chrome.runtime.id);
    const ext = (await browser.extensions()).get(extId);
    assert.ok(ext, `${slug}: Puppeteer extension handle missing`);

    const openNativePanel = async (tab) => {
      await ext.triggerAction(tab);
      const tgt = await browser.waitForTarget(isPanelTarget, { timeout: 8000 });
      panel = await tgt.asPage();
      panel.setDefaultTimeout(9000);
      panel.on('pageerror', (e) => pageErrors.push(e.message));
      await panel.waitForFunction(() => innerWidth > 0 && Boolean(document.querySelector('.mp-trigger')));
      const sidePanelCount = await worker.evaluate(async () =>
        (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length
      );
      assert.equal(sidePanelCount, 1, `${slug}: must run inside Chrome real native SIDE_PANEL`);
      return panel;
    };

    const page = (await browser.pages())[0];
    await page.goto(scenario.initialUrl);

    // 1. Open real native Side Panel via toolbar action & sign in via real OAuth flow
    await openNativePanel(page);
    await panel.waitForSelector('.oauth-google', { visible: true });

    // Click Google OAuth -> approve in login tab -> verify real 200 credits in native panel
    await click('.oauth-google');
    await panel.waitForSelector('.auth-code', { visible: true });
    const loginTgt = await browser.waitForTarget((t) => t.url().includes('/api/installer/desktop/login?'), { timeout: 8000 });
    const loginPage = await loginTgt.page();
    await loginPage.waitForSelector('#continue-existing', { visible: true });
    await loginPage.click('#continue-existing');
    await loginPage.waitForSelector('#done-close', { visible: true });
    await waitUntil(() => state.acks === 1, `${slug}: OAuth ACK`);
    await loginPage.click('#done-close');
    await waitUntil(() => loginPage.isClosed(), `${slug}: login tab closes`);

    await panel.waitForFunction(() => document.querySelector('.balance-num')?.innerText === '200');
    const topbarText = await panel.$eval('.topbar', (el) => el.innerText);
    assert.doesNotMatch(topbarText, /100[\s\u00a0]*000[\s\u00a0]*000/, `${slug}: 100B sentinel must never render`);
    // Guard against visual text clipping/overflow inside Chrome's real native Side Panel!
    const overflows = await panel.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('.btn, .brand-title')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || el.closest('.hidden')) continue;
        if (el.scrollWidth > el.clientWidth + 2) {
          bad.push({ text: el.innerText.trim().slice(0, 50), cw: el.clientWidth, sw: el.scrollWidth });
        }
      }
      return bad;
    });
    assert.deepEqual(overflows, [], `${slug}: visible button/title overflow in real native Side Panel: ${JSON.stringify(overflows)}`);
    await shot('01_ready');

    // 2. Test REAL activeTab loss on an unprivileged tab (`other.test`) + REAL toolbar re-invoke REFRESH_TAB_ACCESS!
    const otherTab = await browser.newPage();
    await otherTab.goto('https://other.test/');
    await delay(350);

    const activeBefore = await worker.evaluate(async () => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return { id: t?.id, url: t?.url };
    });
    assert.equal(activeBefore.url, undefined, `${slug}: new unprivileged tab must genuinely have tab.url === undefined`);

    const ctxLost = await panel.$eval('.context-bar', (el) => el.innerText);
    const dotDangerLost = await panel.$eval('#context-dot', (el) => el.classList.contains('danger'));
    assert.doesNotMatch(ctxLost, /152-ФЗ\s*[:Б]|^152-ФЗ$/im, `${slug}: lost activeTab falsely labeled 152-FZ: ${ctxLost}`);
    assert.equal(dotDangerLost, false, `${slug}: lost activeTab must NOT show red 152-FZ dot`);
    await shot('02_lost_activetab');

    // Re-invoke toolbar action while native Side Panel is ALREADY OPEN!
    // If openPanelOnActionClick:true were still set, this would close the panel instead of granting activeTab + refreshing!
    await ext.triggerAction(otherTab);
    await delay(400);
    assert.equal(browser.targets().some(isPanelTarget), true, `${slug}: toolbar re-invoke MUST keep native Side Panel open (not auto-toggle closed)`);
    const activeAfter = await worker.evaluate(async () => {
      const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return { id: t?.id, url: t?.url };
    });
    assert.equal(activeAfter.url, 'https://other.test/', `${slug}: toolbar re-invoke must grant real activeTab URL`);
    await panel.waitForFunction(
      () => document.querySelector('.context-bar')?.innerText?.includes('other.test'),
      { timeout: 6000 }
    );
    await shot('03_restored_activetab');

    // 3. Test REAL 152-FZ banking block on sberbank.ru + explicit feedback when primary button clicked
    await otherTab.goto('https://sberbank.ru/');
    await ext.triggerAction(otherTab);
    await panel.waitForFunction(
      () => /152-ФЗ/.test(document.querySelector('.context-bar')?.innerText || '')
        && document.querySelector('#context-dot')?.classList.contains('danger'),
      { timeout: 6000 }
    );
    const callsBeforeBank = state.chatCalls.length;
    await scenario.verify152FzBlock({ panel, click, state });
    assert.equal(state.chatCalls.length, callsBeforeBank, `${slug}: 152-FZ banking page MUST produce 0 AI requests`);
    await shot('04_real_152fz_block');
    await otherTab.close();

    // 4. Switch back to target page & verify full extension-specific workflow inside real native Side Panel
    await page.bringToFront();
    await ext.triggerAction(page);
    await delay(350);
    await scenario.verifyWorkflow({ page, panel, worker, ext, state, click, setVal, shot, browser });

    assert.deepEqual(pageErrors, [], `${slug}: uncaught page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(state.serverErrors, [], `${slug}: mock server errors: ${state.serverErrors.join('; ')}`);
    console.log(`PASS [native-store-zip] ${slug} (chats=${state.chatCalls.length}, acks=${state.acks})`);
    return { slug, ok: true, chats: state.chatCalls.length, acks: state.acks };
  } finally {
    await browser?.close().catch(() => {});
    mock.close();
    rmSync(extractedDir, { recursive: true, force: true });
  }
}

const SCENARIOS = [
  {
    slug: 'modelseed-ai-browser',
    initialUrl: 'https://example.test/',
    async verify152FzBlock({ panel, click }) {
      await click('#tab-agent');
      await click('[data-agent]');
      await panel.waitForFunction(() =>
        [...document.querySelectorAll('.msg.assistant')].some((x) => /152-ФЗ/.test(x.innerText))
      );
      await click('#btn-clear-chat');
      await click('#tab-chat');
    },
    async verifyWorkflow({ page, panel, state, click, shot }) {
      // Zero-tab trial chip
      await click('[data-quick="try"]');
      await panel.waitForFunction(() => document.querySelector('.msg.assistant')?.innerText?.includes('Тестовый ответ AI'));
      assert.doesNotMatch(state.chatCalls.at(-1).body.messages[0].content, /QA-CONTENT-/);

      // Page-context summarize with real activeTab
      await click('#btn-clear-chat');
      await click('[data-quick="summarize"]');
      await panel.waitForFunction(() => document.querySelector('.msg.assistant')?.innerText?.includes('Тестовый ответ AI'));
      assert.match(state.chatCalls.at(-1).body.messages[0].content, /QA-CONTENT-example\.test/);

      // Agent safe step + risky payment confirmation gate
      await click('#btn-clear-chat');
      state.agentMode = 'confirm';
      await click('#tab-agent');
      await click('[data-agent]');
      await panel.waitForSelector('#confirm-bar', { visible: true });
      assert.match(await panel.$eval('#confirm-detail', (e) => e.innerText), /Оплатить/);
      assert.equal(await page.$eval('body', (e) => e.innerText.includes('CLICKED')), false);
      await click('#btn-confirm-no');
      await shot('05_workflow');
    },
  },
  {
    slug: 'hh-letter-ai',
    initialUrl: 'https://hh.ru/vacancy/98765432',
    async verify152FzBlock({ panel }) {
      assert.equal(await panel.$eval('#btn-generate', (b) => b.disabled), true);
    },
    async verifyWorkflow({ page, panel, click, setVal, shot }) {
      await panel.waitForFunction(() => document.querySelector('#vacancy-badge')?.innerText === 'Готово');
      await setVal('#resume-input', '6 лет TypeScript/React, ускорил Core Web Vitals на 45%.');
      await click('#tone-chips [data-tone="short"]');
      await click('#btn-generate');
      await panel.waitForFunction(() => document.querySelector('#result-box')?.innerText?.includes('ООО ТехноСфера'));
      await click('#btn-insert');
      await panel.waitForFunction(() => document.querySelector('#insert-note')?.innerText?.includes('Черновик вставлен'));
      const val = await page.$eval('textarea[data-qa="vacancy-response-popup-form-letter-input"]', (e) => e.value);
      assert.match(val, /Здравствуйте! Откликаюсь/);
      assert.doesNotMatch(val, /--- ПИСЬМО ---/);
      await shot('05_workflow');
    },
  },
  {
    slug: 'wb-ozon-reviews-ai',
    // Test APEX domain https://wildberries.ru (no www) directly to verify fixed host_permissions!
    initialUrl: 'https://wildberries.ru/catalog/123456/detail.aspx',
    async verify152FzBlock({ panel }) {
      assert.equal(await panel.$eval('#btn-analyze', (b) => b.disabled), true);
    },
    async verifyWorkflow({ page, panel, ext, state, click, setVal, shot }) {
      await panel.waitForFunction(() => document.querySelector('#mp-badge')?.innerText === 'Wildberries');
      await click('#btn-analyze');
      await panel.waitForFunction(() => document.querySelector('#result-box')?.innerText?.includes('Главный вердикт'));
      assert.match(state.chatCalls.at(-1).body.messages.at(-1).content, /РЕЙТИНГ:\s*4\.8/);

      // Also test Ozon detection + Seller mode
      await page.goto('https://www.ozon.ru/product/test-123/');
      await ext.triggerAction(page);
      await panel.waitForFunction(() => document.querySelector('#mp-badge')?.innerText === 'Ozon');
      await click('#mode-seller');
      const before = state.chatCalls.length;
      await setVal('#followup-input', 'Есть ли царапины на кейсе?');
      await click('#btn-ask');
      await waitUntil(() => state.chatCalls.length > before, 'wb-ozon follow-up');
      assert.match(state.chatCalls.at(-1).body.messages.at(-1).content, /царапины на кейсе/);
      await shot('05_workflow');
    },
  },
  {
    slug: 'ru-leads-csv',
    // Test APEX https://avito.ru (no www) + 2gis.ru formula-injection data!
    initialUrl: 'https://www.avito.ru/moskva/tovary',
    async verify152FzBlock({ panel }) {
      assert.equal(await panel.$eval('#btn-collect', (b) => b.disabled), true);
    },
    async verifyWorkflow({ page, panel, ext, click, setVal, shot }) {
      await panel.waitForFunction(() => document.querySelector('#source-badge')?.innerText === 'Avito');
      await click('#btn-collect');
      await panel.waitForFunction(() => document.querySelector('#count-pill')?.innerText === '2 строк');
      await setVal('#filter-input', 'ThinkPad');
      assert.equal(await panel.$eval('#visible-count', (e) => e.innerText), '1 из 2');
      await setVal('#filter-input', '');
      await click('#btn-ai-deals');
      await panel.waitForFunction(() => document.querySelector('#ai-box')?.innerText?.includes('ТОП-результаты'));

      // Switch to 2GIS and collect leads cleanly
      await page.goto('https://2gis.ru/moscow/search/coffee');
      await ext.triggerAction(page);
      await panel.waitForFunction(() => document.querySelector('#source-badge')?.innerText === '2ГИС');
      await click('#btn-collect');
      await panel.waitForFunction(() => document.querySelector('#collect-note')?.innerText?.includes('2ГИС: добавлено 2'));
      await shot('05_workflow');
    },
  },
  {
    slug: 'ru-study-ai',
    initialUrl: 'https://example.test/quiz',
    async verify152FzBlock({ panel, click }) {
      // Clicking Solve on 152-FZ banking page MUST NOT silently do nothing — must show Russian 152-FZ notice!
      await click('#btn-solve-page');
      await panel.waitForFunction(() => /152-ФЗ/.test(document.querySelector('#result-box')?.innerText || ''));
    },
    async verifyWorkflow({ panel, state, click, shot }) {
      await panel.waitForFunction(() => document.querySelector('#tab-badge')?.innerText === 'Готово');
      // 1) Real quiz page DOM extraction & solve
      await click('#btn-solve-page');
      await panel.waitForFunction(() => document.querySelector('#result-box')?.innerText?.includes('O(log N)'));
      assert.match(state.chatCalls.at(-1).body.messages.at(-1).content, /бинарного поиска/i);

      // 2) REAL chrome.tabs.captureVisibleTab screenshot solving inside native Side Panel!
      const beforeShot = state.chatCalls.length;
      await click('#btn-solve-shot');
      await waitUntil(() => state.chatCalls.length > beforeShot, 'ru-study-ai captureVisibleTab vision call');
      await panel.waitForFunction(() => !document.querySelector('#shot-wrap').classList.contains('hidden'));
      const shotSrc = await panel.$eval('#shot-img', (img) => img.src);
      assert.ok(shotSrc.startsWith('data:image/jpeg;base64,'), 'captureVisibleTab must produce real JPEG data URL');
      await shot('05_workflow');
    },
  },
  {
    slug: 'ru-translate-ai',
    initialUrl: 'https://www.youtube.com/watch?v=test123',
    async verify152FzBlock({ panel, click }) {
      // Clicking Bilingual Translate on 152-FZ page MUST explain 152-FZ block (never silent!)
      await click('#btn-bilingual');
      await panel.waitForFunction(() => /152-ФЗ/.test(document.querySelector('#bilingual-note')?.innerText || ''));
    },
    async verifyWorkflow({ page, panel, state, click, shot }) {
      await panel.waitForFunction(() => document.querySelector('#tab-badge')?.innerText === 'YouTube');
      // 1) YouTube transcript summary
      await click('#tab-summary');
      await click('#btn-summarize');
      await panel.waitForFunction(() => document.querySelector('#result-box')?.innerText?.includes('KV-кэш'));
      assert.match(state.chatCalls.at(-1).body.messages.at(-1).content, /Welcome to ML Systems Lab/);

      // 2) Bilingual in-page translation inject & clear on a standard English article via activeTab
      await click('#tab-translate');
      await click('#btn-bilingual');
      await panel.waitForFunction(() => document.querySelector('#bilingual-note')?.innerText?.includes('Встроен перевод'));
      const injected = await page.$$eval('.ms-bilingual-block', (els) => els.length);
      assert.ok(injected >= 1, 'Expected injected .ms-bilingual-block nodes');
      await click('#btn-clear-bilingual');
      await panel.waitForFunction(() => document.querySelector('#bilingual-note')?.innerText?.includes('Скрыто блоков'));
      assert.equal(await page.$$eval('.ms-bilingual-block', (els) => els.length), 0);
      await shot('05_workflow');
    },
  },
];

const results = [];
let failed = false;
for (const sc of SCENARIOS) {
  try {
    results.push(await runExtensionNativeAudit(sc.slug, sc));
  } catch (err) {
    failed = true;
    console.error(`FAIL [native-store-zip] ${sc.slug}:`, err);
    results.push({ slug: sc.slug, ok: false, error: err?.message || String(err) });
  }
}

writeFileSync(join(OUTPUT, 'report.json'), JSON.stringify({ success: !failed, results }, null, 2));
console.log(`\nStore-ZIP Native Side Panel Summary: ${results.filter((r) => r.ok).length}/${results.length} PASS`);
if (failed) process.exit(1);
